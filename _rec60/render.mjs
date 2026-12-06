#!/usr/bin/env node
/**
 * render.mjs — 把 chartplay.html 渲染成恒定 60fps 的高画质视频
 * ---------------------------------------------------------------------------
 * 原理：
 *   1. headless Chrome 打开 chartplay.html（本地静态服务器，避免 file:// 限制）；
 *   2. 预置 localStorage（谱面 / 起始小节），点「开始」，然后开启 Chrome 虚拟时间；
 *   3. 每帧推进 1000/60 ms —— rAF、Date.now、setTimeout、CSS 动画全部同步推进；
 *   4. 截图 → 管道送进 ffmpeg 编码 H.264（帧序列严格等间隔）；
 *   5. 谱面播完（running=false）自动收尾。
 *
 * 不修改任何项目文件；画面是浏览器真实渲染结果（模糊、遮罩、字体、光影都保留）。
 *
 * 用法：
 *   node render.mjs --chart fixchart.json --from 10
 *   node render.mjs --chart outputcharts/xxx.json --size 1920x1080
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { stat, readFile, writeFile, mkdtemp, rm, mkdir, access, rename } from 'node:fs/promises';
import { join, resolve, extname, sep, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

/* ------------------------------------------------------------------ *
 * 参数
 * ------------------------------------------------------------------ */
const argv = process.argv.slice(2);
function arg(name, fallback = undefined) {
  const i = argv.indexOf('--' + name);
  if (i === -1) return fallback;
  const v = argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}

/* ------------------------------------------------------------------ *
 * 配置文件：默认 _rec60/config.json，命令行参数优先
 * 键名同时接受中文和英文
 * ------------------------------------------------------------------ */
const DEFAULT_CONFIG = join(HERE, 'config.json');
let CONFIG_PATH = '';
let CFG = {};
{
  const explicit = arg('config');
  const path = explicit ? resolve(String(explicit)) : DEFAULT_CONFIG;
  if (explicit || existsSync(path)) {
    try {
      CFG = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')); // 兼容记事本写出的 BOM
      CONFIG_PATH = path;
      if (!CFG || typeof CFG !== 'object' || Array.isArray(CFG)) throw new Error('顶层必须是对象');
    } catch (e) {
      console.error(`[render] 配置文件读取失败：${path}\n         ${e.message}`);
      process.exit(1);
    }
  }
}

/** 命令行 > 配置（多个别名） > 默认值 */
function opt(cliName, cfgKeys, fallback) {
  const v = arg(cliName);
  if (v !== undefined) return v;
  for (const k of cfgKeys) {
    if (CFG && CFG[k] !== undefined && CFG[k] !== null && CFG[k] !== '') return CFG[k];
  }
  return fallback;
}
const asBool = (v) => v === true || v === 1 || /^(1|true|yes|on|开|是)$/i.test(String(v).trim());

const PROJECT = resolve(String(opt('project', ['project', '项目目录'], process.cwd())));
const CHART = String(opt('chart', ['chart', '谱面', '谱面路径'], 'fixchart.json'));
const FROM = Math.max(1, Number(opt('from', ['from', '起始小节'], 1)) || 1);
const TO_RAW = opt('to', ['to', '结束小节'], null);
const TO = TO_RAW === null || TO_RAW === '' ? null : Number(TO_RAW);
const FPS = Math.max(1, Math.min(120, Number(opt('fps', ['fps', '帧率'], 60)) || 60));
const [VP_W, VP_H] = String(opt('size', ['size', '分辨率', '画面尺寸'], '1600x900'))
  .toLowerCase()
  .split('x')
  .map((n) => Math.max(16, Number(n) || 0));
/* 最终输出像素（偶数，yuv420p 要求） */
const OUT_W = Math.max(2, VP_W & ~1);
const OUT_H = Math.max(2, VP_H & ~1);
const CRF = Number(opt('crf', ['crf', 'CRF', '质量'], 14)) || 14;
const PRESET = String(opt('preset', ['preset', '编码预设'], 'slow'));
const MODE_RAW = String(opt('mode', ['mode', '编码模式'], 'crf')).toLowerCase(); // crf | cbr | intra
const MODE = ['crf', 'cbr', 'intra'].includes(MODE_RAW) ? MODE_RAW : 'crf';
const GOP = Math.max(1, Math.round(Number(opt('gop', ['gop', '关键帧间隔'], 60)) || 60));
const BFRAMES = Math.max(0, Math.round(Number(opt('bframes', ['bframes', 'B帧'], 3)) || 0));
const MAX_SEC = Number(opt('max', ['max', '最长秒数'], 900)) || 900;
const TAIL_SEC = Number(opt('tail', ['tail', '收尾秒数'], 0.6));
const VERBOSE = Boolean(arg('verbose', false));
const PREVIEW = Boolean(arg('preview', false));
const PREVIEW_OUT = resolve(
  String(arg('preview-out', join(PROJECT, 'Videos', '_预览.png')))
);

/* ------------------------------------------------------------------ *
 * 给前端/接口用的机器可读输出
 *   --json-progress   每行输出 ##REC60##{"type":...}
 *   --cancel-file     外部写这个文件即可让本次渲染体面收尾（保存已渲染部分）
 * ------------------------------------------------------------------ */
const JSON_PROGRESS = Boolean(arg('json-progress', false));
const CANCEL_FILE = String(arg('cancel-file', ''));
const emit = (obj) => {
  if (JSON_PROGRESS) process.stdout.write('##REC60##' + JSON.stringify(obj) + '\n');
};
const isCancelled = () => Boolean(CANCEL_FILE) && existsSync(CANCEL_FILE);

/* 画面缩放（等价浏览器 Ctrl+加号：CSS 视口缩小、按 DPR 放大渲染） */
const ZOOM = Math.max(0.5, Math.min(2, Number(opt('zoom', ['zoom', '页面缩放'], 1.1)) || 1.1));
/* 下方横条（#mainbg）的位置：对应 #mainheight（px）与 #mainhorizon（0-1000 → left %） */
const PANEL_HEIGHT = Number(opt('panel-height', ['panelHeight', '面板高度'], 200));
const PANEL_HORIZON = Number(opt('panel-horizon', ['panelHorizon', '面板水平'], 500));
/* BPM 背景块（#BPMbg）的位置：对应 #BPMhorizon（0-1000 → left %）与 #BPMheight（0-1000 → top = 1000 - v px） */
const BPMBG_H = Math.max(0, Math.min(1000, Number(opt('bpmbg-h', ['bpmbgH', 'BPM背景水平'], 50)) || 0));
const BPMBG_V = Math.max(0, Math.min(1000, Number(opt('bpmbg-v', ['bpmbgV', 'BPM背景高度'], 200)) || 0));

/* J / P 面板开关 → 渲染前执行的面板脚本 */
const PANEL_JUBEAT = asBool(opt('jubeat', ['jubeat', 'Jubeat面板', 'jubeat面板'], false));
const PANEL_PHI = asBool(opt('phi', ['phi', 'Phigros面板', 'phigros面板', 'phigros'], false));
/* 是否把打击音效混成音轨 */
const AUDIO = asBool(opt('audio', ['audio', '打击音效'], true));
/* 打击音整体延迟/提前（毫秒，可为负） */
const AUDIO_DELAY_RAW = opt('audio-delay', ['audioDelay', '打击音延迟'], 0);
const AUDIO_DELAY = AUDIO_DELAY_RAW === true ? 0 : Number(AUDIO_DELAY_RAW) || 0;
const PANEL_JS =
  PANEL_JUBEAT && PANEL_PHI
    ? 'jubeatchartopen(false); phichartopen(false);'
    : PANEL_JUBEAT
      ? 'jubeatchartopen();'
      : PANEL_PHI
        ? 'phichartopen();'
        : '';

/* ------------------------------------------------------------------ *
 * 环境
 * ------------------------------------------------------------------ */
function firstExisting(list) {
  return list.filter(Boolean).find((p) => {
    try {
      return existsSync(p);
    } catch {
      return false;
    }
  });
}

function findChrome() {
  return (
    firstExisting([
      process.env.CHROME_PATH,
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ]) || ''
  );
}

function findFfmpeg() {
  return (
    firstExisting([
      process.env.FFMPEG_PATH,
      join(HERE, 'ffmpeg.exe'),
      'D:/我的/wujinDL/ffmpeg.exe',
      'C:/ffmpeg/bin/ffmpeg.exe',
      'C:/Program Files/ffmpeg/bin/ffmpeg.exe',
      process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Microsoft/WinGet/Links/ffmpeg.exe'),
    ]) || 'ffmpeg'
  );
}

const CHROME_PATH = String(arg('chrome', findChrome()));
const FFMPEG_PATH = String(arg('ffmpeg', findFfmpeg()));

/* 码率：CBR 模式下没指定就按 0.1 bit/像素 估一个 */
const BITRATE_BPS = (() => {
  const raw = arg('bitrate', '');
  if (MODE !== 'cbr') return 0;
  if (typeof raw === 'string' && raw.trim()) {
    const m = /^([\d.]+)\s*([kKmM]?)$/.exec(raw.trim());
    if (m) {
      const unit = m[2].toLowerCase();
      return Math.round(Number(m[1]) * (unit === 'm' ? 1e6 : unit === 'k' ? 1e3 : 1));
    }
  }
  return Math.round(VP_W * VP_H * FPS * 0.1);
})();

if (!CHROME_PATH) {
  console.error('[render] 找不到 Chrome / Edge。请用 --chrome "路径" 指定。');
  process.exit(1);
}

const chartAbs = resolve(PROJECT, CHART);
try {
  await access(chartAbs);
} catch {
  console.error(`[render] 找不到谱面文件：${chartAbs}`);
  process.exit(1);
}

const outFile = join(PROJECT, 'Videos', `${basename(chartAbs, '.json')}-${stamp()}.mp4`);
await mkdir(dirname(outFile), { recursive: true });

/* 打击音素材在启动时一次读进内存：渲染途中替换 sound/*.wav 不会影响本次输出 */
let SOUNDS = null;
if (AUDIO) {
  try {
    SOUNDS = {
      hit: readWavFile(join(PROJECT, 'sound', 'hit.wav')),
      drag: readWavFile(join(PROJECT, 'sound', 'drag.wav')),
    };
  } catch (e) {
    console.warn('  ⚠ 读取打击音素材失败，本次输出无声视频：' + e.message);
  }
}

log('rec60 · 谱面视频渲染');
log('  配置文件  ' + (CONFIG_PATH || '（未使用，走默认值）'));
log('  项目目录  ' + PROJECT);
log('  谱面文件  ' + chartAbs);
log(
  `  面板      J ${PANEL_JUBEAT ? '开' : '关'} · P ${PANEL_PHI ? '开' : '关'}` +
    `   打击音效 ${AUDIO ? '开' : '关'}   起始小节 ${FROM}`
);
const MODE_DESC =
  MODE === 'cbr'
    ? `CBR ${(BITRATE_BPS / 1e6).toFixed(1)} Mbps`
    : MODE === 'intra'
      ? `全 I 帧 CRF ${CRF}`
      : `CRF ${CRF}`;
log(`  输出规格  ${OUT_W}×${OUT_H} @ ${FPS}fps  ${MODE_DESC}`);
log(
  `  画面      缩放 ${(ZOOM * 100).toFixed(0)}%（CSS 视口 ${Math.round(VP_W / ZOOM)}×${Math.round(VP_H / ZOOM)}）` +
    `  横条 ${PANEL_HEIGHT}px / ${PANEL_HORIZON}  BPMbg ${BPMBG_H} / ${BPMBG_V}`
);
{
  const cssW = Math.round(VP_W / ZOOM);
  const cssH = Math.round(VP_H / ZOOM);
  if (cssW < 1400) log(`  ⚠ CSS 视口宽 ${cssW} < 1400：新版 UI 右侧会被裁，建议 分辨率÷缩放 ≥ 1400`);
}
log(
  `  剪辑参数  GOP ${MODE === 'intra' ? 1 : GOP} 帧` +
    `（${((MODE === 'intra' ? 1 : GOP) / FPS).toFixed(2)}s）` +
    `  B 帧 ${MODE === 'intra' ? 0 : BFRAMES}  色彩 bt709/tv  faststart`
);
log('  输出文件  ' + outFile);
log('');
emit({
  type: 'start',
  chart: chartAbs,
  from: FROM,
  to: TO,
  width: OUT_W,
  height: OUT_H,
  fps: FPS,
  mode: MODE,
  zoom: ZOOM,
  jubeat: PANEL_JUBEAT,
  phi: PANEL_PHI,
  audio: AUDIO,
  out: outFile,
});

/* ------------------------------------------------------------------ *
 * 静态服务器（只读）
 * ------------------------------------------------------------------ */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
};

function startServer(root) {
  const server = createServer(async (req, res) => {
    try {
      const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const file = resolve(root, '.' + pathname);
      if (file !== root && !file.startsWith(root + sep)) {
        res.writeHead(403).end('403');
        return;
      }
      const info = await stat(file);
      if (info.isDirectory()) {
        res.writeHead(404).end('404');
        return;
      }
      res.writeHead(200, {
        'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
        'content-length': info.size,
        'cache-control': 'no-store',
      });
      if (req.method === 'HEAD') return res.end();
      createReadStream(file).pipe(res);
    } catch {
      res.writeHead(404).end('404');
    }
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => done({ server, port: server.address().port }));
  });
}

/* ------------------------------------------------------------------ *
 * CDP
 * ------------------------------------------------------------------ */
class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.seq = 0;
    this.pending = new Map();
    this.events = new Map();
    this.open = new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = () => rej(new Error('CDP 连接失败'));
    });
    this.ws.addEventListener('close', () => {
      const err = new Error('CDP 连接断开（Chrome/页面可能已崩溃）');
      for (const { reject } of this.pending.values()) reject(err);
      this.pending.clear();
    });
    this.ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: ok, reject: no } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        msg.error ? no(new Error(msg.error.message)) : ok(msg.result);
      } else if (msg.method) {
        const list = this.events.get(msg.method);
        if (list) for (const fn of [...list]) fn(msg.params);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolveP, reject) => {
      this.pending.set(id, { resolve: resolveP, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.events.has(method)) this.events.set(method, []);
    this.events.get(method).push(fn);
  }
  once(method, timeout = 10000) {
    return new Promise((resolveP) => {
      const fn = (p) => {
        const list = this.events.get(method);
        if (list) list.splice(list.indexOf(fn), 1);
        resolveP(p);
      };
      this.on(method, fn);
      setTimeout(() => {
        const list = this.events.get(method);
        if (list) list.splice(list.indexOf(fn), 1);
        resolveP(null);
      }, timeout).unref?.();
    });
  }
  async eval(expression, awaitPromise = false) {
    const r = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
      userGesture: true,
    });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    }
    return r.result.value;
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

/* ------------------------------------------------------------------ *
 * 启动
 * ------------------------------------------------------------------ */
const { server, port } = await startServer(PROJECT);
const profileDir = await mkdtemp(join(tmpdir(), 'rec60-chrome-'));
const chromeArgs = [
  '--remote-debugging-port=0',
  `--user-data-dir=${profileDir}`,
  '--remote-allow-origins=*',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--hide-scrollbars',
  '--mute-audio',
  '--force-device-scale-factor=1',
  '--force-color-profile=srgb',
  `--window-size=${VP_W},${VP_H}`,
  // 关键：每帧强制把合成器所有阶段跑完，暂停虚拟时间时截图才不会拿到旧帧
  '--run-all-compositor-stages-before-draw',
  '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--disable-features=CalculateNativeWinOcclusion',
  '--autoplay-policy=no-user-gesture-required',
  'about:blank',
];
chromeArgs.unshift('--headless=new');

const chrome = spawn(CHROME_PATH, chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', (d) => {
  chromeErr = (chromeErr + d.toString()).slice(-4000);
  if (VERBOSE) process.stderr.write('[chrome] ' + d.toString().slice(0, 300));
});
chrome.on('error', (e) => {
  console.error('\n[render] Chrome 启动失败：' + e.message);
  process.exit(1);
});
chrome.on('exit', (code, sig) => {
  if (VERBOSE) process.stderr.write(`[chrome] 退出 code=${code} sig=${sig}\n`);
});

let cdp = null;
let ffmpeg = null;
let frames = 0;
let exiting = false;

process.on('SIGINT', () => {
  console.log('\n已中断，清理中…');
  shutdown(1);
});

async function shutdown(code) {
  if (exiting) return;
  exiting = true;
  try {
    ffmpeg?.stdin?.destroy();
  } catch {}
  try {
    ffmpeg?.kill();
  } catch {}
  cdp?.close();
  try {
    chrome.kill();
  } catch {}
  server.close();
  await sleep(150);
  await rm(profileDir, { recursive: true, force: true }).catch(() => {});
  process.exit(code);
}

try {
  /* 1. 等 Chrome 起来 */
  const portFile = join(profileDir, 'DevToolsActivePort');
  let debugPort = 0;
  for (let i = 0; i < 120; i++) {
    try {
      const txt = await readFile(portFile, 'utf8');
      debugPort = Number(txt.split('\n')[0]);
      if (debugPort) break;
    } catch {}
    await sleep(100);
  }
  if (!debugPort) throw new Error('Chrome 启动超时');

  let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
      target = list.find((t) => t.type === 'page');
    } catch {}
    if (!target) await sleep(100);
  }
  if (!target) throw new Error('找不到页面目标');

  cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.open;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  // 输出像素 = CSS 视口 × DPR = (VP/ZOOM) × ZOOM = VP
  // 缩放到 110% 时 CSS 视口约 1455×818，截图仍是 ~1600×900，但内容更大更清晰
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: Math.max(320, Math.round(VP_W / ZOOM)),
    height: Math.max(240, Math.round(VP_H / ZOOM)),
    deviceScaleFactor: ZOOM,
    mobile: false,
  });
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  let pageError = null;
  cdp.on('Runtime.exceptionThrown', (p) => {
    const detail = p.exceptionDetails;
    const text = detail?.exception?.description || detail?.text || '未知异常';
    if (!pageError) {
      pageError = text;
      console.log('\n  ⚠ 页面 JS 异常：' + (VERBOSE ? text : String(text).split('\n')[0]));
    } else if (VERBOSE) {
      console.log('  ⚠ 页面 JS 异常：' + text);
    }
  });

  /* 2. 建立同源存储并写入谱面 */
  const loaded1 = cdp.once('Page.loadEventFired', 30000);
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/chartplay.html` });
  await loaded1;
  await sleep(400);

  const chartText = await readFile(chartAbs, 'utf8');
  JSON.parse(chartText);
  await cdp.eval(`(() => {
    localStorage.clear();
    localStorage.setItem('chart', ${JSON.stringify(chartText)});
    localStorage.setItem('filename', ${JSON.stringify(basename(chartAbs))});
    localStorage.setItem('chartname', ${JSON.stringify(basename(chartAbs))});
    localStorage.setItem('beat', ${JSON.stringify(String(FROM))});
 localStorage.setItem('page', ${JSON.stringify(String(FROM))});
    localStorage.setItem('mode', 'null');
    localStorage.setItem('approximate', '0');
    localStorage.setItem('video_offset', '0');
    localStorage.setItem('audio_offset', '0');
    return true;
  })()`);

  /* 3. 重载，等资源就绪 */
  const loaded2 = cdp.once('Page.loadEventFired', 30000);
  await cdp.send('Page.reload', { ignoreCache: true });
  await loaded2;

  await cdp.eval(
    `(async () => {
       try { await document.fonts.ready; } catch (e) {}
       const imgs = [];
       for (const bag of [colorurls, multiplecolorurls, dragcolorurls, flickcolorurls, mulflickcolorurls]) {
         try { for (const k in bag) imgs.push(bag[k]); } catch (e) {}
       }
       await Promise.all(imgs.map((i) => (i && i.decode ? i.decode().catch(() => {}) : null)));
       return true;
     })()`,
    true
  );

  /* 3.1 J / P 面板开关 */
  if (PANEL_JS) {
    await cdp.eval(PANEL_JS).catch(() => {});
    await sleep(150);
  }

  /* 3.2 横条位置
     新版 UI：#mainheight（0-1000，单位 px）→ #mainbg.style.top
              #mainhorizon（0-1000）→ #mainbg.style.left = value/10 %
     旧版 UI：#mainbg 的 bottom(vh) + mainbgheightslider，保留兼容 */
  await cdp
    .eval(`(() => {
      const bar = document.getElementById('mainbg');
      const h = document.getElementById('mainheight');
      const hz = document.getElementById('mainhorizon');
      // 新版 UI 直接写 style（页面自己的监听在 Monitor.js 里，可能没绑上）
      if (h && bar) {
        bar.style.top = ${Number(PANEL_HEIGHT)} + 'px';
        bar.style.left = ${Number(PANEL_HORIZON) / 10} + '%';
      } else if (bar) {
        // 旧版 UI
        bar.style.bottom = ${Number(PANEL_HEIGHT)} + 'vh';
        const s = document.getElementById('mainbgheightslider');
        if (s) s.value = String(${Number(PANEL_HEIGHT)});
      }
      if (h) h.value = String(${Number(PANEL_HEIGHT)});
      if (hz) hz.value = String(${Number(PANEL_HORIZON)});
      return true;
    })()`)
    .catch(() => {});

  /* 3.3 BPM 背景块位置（对应页面 #BPMhorizon / #BPMheight 两个滑块） */
  await cdp
    .eval(`(() => {
      const bg = document.getElementById('BPMbg');
      if (bg) {
        bg.style.left = ${BPMBG_H / 10.3} + '%';
        bg.style.top = ${1000 - BPMBG_V} + 'px';
      }
      const hz = document.getElementById('BPMhorizon');
      const vt = document.getElementById('BPMheight');
      if (hz) hz.value = String(${BPMBG_H});
      if (vt) vt.value = String(${BPMBG_V});
      return true;
    })()`)
    .catch(() => {});

  /* 3.4 底部控制条和左侧设置栏一律隐藏（录制画面更干净） */
  await cdp
    .eval(`(() => {
      try {
        const style = document.createElement('style');
        style.textContent =
          '.panelwindow_main{display:none !important}' +
          '.upwindow{flex:1 1 100% !important;height:100% !important}' +
          '#settingwindow{width:0 !important;padding:0 !important;margin-right:0 !important;opacity:0 !important;overflow:hidden !important}';
        document.head.appendChild(style);
      } catch (e) {}
      return true;
    })()`)
    .catch(() => {});

  // 先让这些开关的 CSS 过渡在真实时间里走完，再把动画时钟交给虚拟时间
  await sleep(500);

  /* 3.4 把 CSS 动画/过渡挂到虚拟时钟上
     实测：不处理时动画时钟走真实时间，30 帧（0.51s 虚拟）能跑完 1.49s 的动画，
     表现为 transform 过渡“快 3 倍”。这里每帧把 currentTime 拉回虚拟时间。 */
  await cdp.eval(`(() => {
    if (window.__rec60AnimSync) return true;
    window.__rec60AnimSync = true;
    window.__rec60AnimLog = [];
    const offsets = new WeakMap();
    const tick = () => {
      const now = performance.now();
      let list = [];
      try { list = document.getAnimations(); } catch (e) {}
      for (const anim of list) {
        let off = offsets.get(anim);
        if (off === undefined) {
          let ct = 0;
          try { ct = Number(anim.currentTime) || 0; } catch (e) {}
          try {
            if (window.__rec60AnimLog.length < 400) {
              window.__rec60AnimLog.push({
                n: String(anim.animationName || ''),
                ct: Math.round(ct),
                now: Math.round(now),
              });
            }
          } catch (e) {}
          off = now - ct;
          offsets.set(anim, off);
          try { anim.pause(); } catch (e) {}
        }
        try {
          const t = now - off;
          if (t >= 0) anim.currentTime = t;
        } catch (e) {}
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return true;
  })()`);

  await sleep(200);

  const info = JSON.parse(
    await cdp.eval(
      `JSON.stringify({ chartlength, page: (typeof page !== 'undefined' ? page : (typeof beat !== 'undefined' ? beat : 0)), running, title: document.title, size: innerWidth + 'x' + innerHeight })`
    )
  );
  log(`  页面就绪  小节 ${info.page}/${info.chartlength}  视口 ${info.size}`);

  /* 3.1 结束小节：0 / 空 / ≥ 总节数 都按“最后一节”处理 */
  let END_BEAT = Number.isFinite(TO) && TO > 0 ? Math.round(TO) : null;
  if (END_BEAT !== null && info.chartlength && END_BEAT >= info.chartlength) END_BEAT = null;
  if (END_BEAT !== null && END_BEAT <= FROM) {
    log(`  ⚠ 结束小节 ${END_BEAT} 不大于起始小节 ${FROM}，改为录到最后一节`);
    END_BEAT = null;
  }
  log(
    `  结束位置  ` +
      (END_BEAT !== null
        ? `第 ${END_BEAT} 节（录完该节自动停）`
        : `最后一节（第 ${info.chartlength} 节，随谱面自然结束）`)
  );

  const END_TOTAL = END_BEAT ?? info.chartlength;
  const TOTAL_BEATS = Math.max(1, END_TOTAL - FROM + 1);
  emit({
    type: 'ready',
    chartlength: info.chartlength,
    endBeat: END_TOTAL,
    from: FROM,
    totalBeats: TOTAL_BEATS,
    viewport: info.size,
    width: OUT_W,
    height: OUT_H,
  });

  /* 3.5 J 面板自查：index 不是 0–15 时页面会自己抛异常 */
  if (PANEL_JUBEAT) {
    try {
      const chk = JSON.parse(
        await cdp.eval(`(() => {
          let total = 0, bad = 0;
          for (const k in chart) {
            const p = chart[k];
            if (!p || !p.notelist) continue;
            for (const n of p.notelist) {
              if (!n.index) continue;
              for (const raw of n.index) {
                total++;
                const v = String(raw).split('f')[0];
                if (!/^\\d+$/.test(v) || Number(v) > 15) bad++;
              }
            }
          }
          return JSON.stringify({ total, bad });
        })()`)
      );
      if (chk.bad > 0) {
        log(
          `  ⚠ Jubeat面板 已开启，但该谱面有 ${chk.bad}/${chk.total} 个 index 不在 0–15。\n` +
            '    播放到这些音符时页面自身会抛异常（Jubeatplay 拿到 null），画面会停住，建议关闭 Jubeat面板。'
        );
      }
    } catch {}
  }

  /* 4. 暂停虚拟时间 → 点「开始」 */
  await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'pause' });
  await sleep(120);

  /* 4.1 打击音效：接管页面里的两个发声函数，只记录“什么时候该响”，不真的播 */
  if (AUDIO) {
    await cdp
      .eval(`(() => {
        const R = (window.__rec60Audio = {
          t0: performance.now(),
          // prevtime 是 Date.now() 口径，t0 是 performance.now() 口径，先记下两者的固定差
          dateOffset: Date.now() - performance.now(),
          events: [],
        });
        // 以页面自己的小节起点 prevtime 为基准：视觉上音符命中也是从 prevtime 起算的，
        // 用 performance.now() 会把本帧的调度延迟（0~16.7ms）算进去。
        const base = () => {
          const pv = typeof prevtime === 'number' ? prevtime : 0;
          const startPerf = pv ? pv - R.dateOffset : performance.now();
          return startPerf - R.t0;
        };
        /* 两种页面写法都要兼容：
           - 旧写法：page 开始时 hitsoundplay(count, hit_delay) 预排 → 用 prevtime + delay
           - 新写法：命中时 setTimeout 里 hitsoundplay(count, 0) → 用当前虚拟时间
           取两者较大值，既不会把事件放到过去，也不会提前。 */
        const at = (d) => {
          const pageStart = base() / 1000 + d;
          const nowSec = (performance.now() - R.t0) / 1000;
          return Math.max(pageStart, nowSec) + ${AUDIO_DELAY} / 1000;
        };
        window.hitsoundplay = function (gain, delay) {
          const d = Number(delay);
          if (!Number.isFinite(d)) return;
          R.events.push({ k: 'hit', g: Number(gain) || 1, at: at(d) });
        };
        window.dragsoundplay = function (delay) {
          const d = Number(delay);
          if (!Number.isFinite(d)) return;
          R.events.push({ k: 'drag', g: 1, at: at(d) });
        };
        return true;
      })()`)
      .catch(() => log('  ⚠ 打击音效接管失败，将输出无声视频'));
  }

  /* 4.2 P 面板音符对齐：
     页面的 start() 每帧只检查一次到期音符，所以生成时刻被量化到 16.7ms 网格；
     而音符的下落动画从“生成那一刻”起算，于是相邻音符的纵向间距会忽大忽小。
     这里在 phiplay 外面包一层：用 note_array[delay_pos].delay + prevtime 算出该音符
     真正的计划时刻，把动画起点用负 animation-delay 拨回去，间距就恢复均匀。 */
  if (PANEL_PHI) {
    const ok = await cdp
      .eval(`(() => {
        if (window.__rec60NoteAlign) return true;
        const orig = window.phiplay;
        if (typeof orig !== 'function') return false;
        const dateOffset = Date.now() - performance.now();
        window.phiplay = function (nc, count, index, delay, bpm) {
          let duePerf = null;
          try {
            const item = typeof note_array !== 'undefined' ? note_array[delay_pos] : null;
            if (item && typeof prevtime === 'number') duePerf = prevtime + item.delay * 1000 - dateOffset;
          } catch (e) {}
          const before = new Set();
          for (const el of document.querySelectorAll('#phichart > div')) if (el.id) before.add(el.id);
          orig.call(this, nc, count, index, delay, bpm);
          if (!Number.isFinite(duePerf)) return;
          const late = Math.max(0, performance.now() - duePerf);
          for (const el of document.querySelectorAll('#phichart > div')) {
            if (!el.id || before.has(el.id) || el.id === 'judgeline') continue;
            // 清掉页面写的 animation-delay：否则 600ms 后切到淡出动画时会继承这个延迟，
            // 表现就是“音符落到线上以后迟迟不淡出”。下落相位下面用 currentTime 精确设置。
            el.style.animationDelay = '0s';
            const a = el.getAnimations()[0];
            if (a) {
              try {
                a.pause();
                a.currentTime = late;
              } catch (e) {}
            }
          }
        };
        window.__rec60NoteAlign = true;
        return true;
      })()`)
      .catch(() => false);
    log('  音符对齐  ' + (ok ? '开（按计划时刻补偿生成延迟）' : '未启用（没找到 phiplay）'));
  }

  /* 4.3 页面加固：
     页面自己的定时器里会写 document.getElementById(id).style...，而 notepool 回收时
     会把 id 清空，于是抛 TypeError，并让那个定时器里排在后面的逻辑（生成 note）中断。
     这里在页面内：定时器回调包 try/catch；音符池“过早回收”（<300ms）延后到 900ms。 */
  await cdp
    .eval(`(() => {
      if (window.__rec60Patched) return true;
      window.__rec60Patched = true;
      window.__rec60PageErrors = 0;
      window.__rec60EarlyRelease = 0;
      const st = window.setTimeout;
      window.setTimeout = function (fn, ms, ...args) {
        if (typeof fn !== 'function') return st.call(window, fn, ms, ...args);
        return st.call(window, function (...a) {
          try { return fn.apply(this, a); } catch (e) { window.__rec60PageErrors++; }
        }, ms, ...args);
      };
      // 页面在变 BPM 的边界上可能把全局 BPM 算成 NaN，导致长条音符的回收计时变成 0
      if (typeof phiplay === 'function') {
        const prevPhi = phiplay;
        window.phiplay = function (nc, count, index, delay, bpm) {
          let b = bpm;
          if (!(Number.isFinite(b) && b > 0)) {
            try { b = chart[page]['BPM'][0]; } catch (e) { b = 200; }
          }
          return prevPhi.call(this, nc, count, index, delay, b);
        };
      }
      const pool = typeof phinotes !== 'undefined' ? phinotes : null;
      if (pool && pool.acquire && pool.release && !pool.__rec60Patched) {
        pool.__rec60Patched = true;
        const acq = pool.acquire.bind(pool);
        const rel = pool.release.bind(pool);
        pool.acquire = function () {
          const el = acq();
          if (el && el.style) el.__rec60acq = performance.now();
          return el;
        };
        pool.release = function (el) {
          if (!el || !el.style) return;
          const age = performance.now() - (el.__rec60acq || 0);
          if (age < 300) {
            window.__rec60EarlyRelease++;
            st.call(window, () => rel(el), 900 - age);
            return;
          }
          rel(el);
        };
      }
      return true;
    })()`)
    .catch(() => {});

  const clicked = await cdp.eval(
    `(() => { const el = document.querySelector('#pause'); if (el) { el.click(); return true; } return false; })()`
  );
  if (!clicked) log('  ⚠ 没找到开始按钮 #pause，将按静态页录制');

  /* 截图：默认 PNG 快速压缩；老版本 Chrome 不认这个参数就自动回退 */
  let fastShot = true;
  const captureShot = async () => {
    const params = { format: 'png', fromSurface: true, captureBeyondViewport: false };
    if (fastShot) params.optimizeForSpeed = true;
    try {
      return await cdp.send('Page.captureScreenshot', params);
    } catch (e) {
      if (!fastShot) throw e;
      fastShot = false;
      delete params.optimizeForSpeed;
      return await cdp.send('Page.captureScreenshot', params);
    }
  };

  /* 4.5 预览模式：只渲染第一帧，供人工确认 */
  if (PREVIEW) {
    // 预览就是视频第 0 帧：点开始后的状态，不再推进时间
    const shot = await captureShot();
    await mkdir(dirname(PREVIEW_OUT), { recursive: true });
    let previewFile = PREVIEW_OUT;
    try {
      await writeFile(previewFile, Buffer.from(shot.data, 'base64'));
    } catch (e) {
      // 目标文件被看图软件占用时，另存一份带时间戳的，避免整个预览失败
      previewFile = PREVIEW_OUT.replace(/\.png$/i, `-${stamp()}.png`);
      await writeFile(previewFile, Buffer.from(shot.data, 'base64'));
      log(`  预览图原文件被占用（${e.code || e.message}），已另存：${previewFile}`);
    }
    log('  预览帧已保存  ' + previewFile);
    emit({ type: 'preview', file: previewFile });
    await shutdown(0);
  }

  /* 5. ffmpeg 编码管道 */
  /* 视频参数：剪辑友好 = 固定 GOP + 明确的 bt709 标记；CBR / CRF / 全 I 可选 */
  const ffArgs = [
    '-y',
    '-f', 'image2pipe',
    '-framerate', String(FPS),
    '-i', '-',
    // 截图是 sRGB(全范围 RGB)，显式转成有限范围 bt709，并写进容器，剪辑软件才不会再猜。
    // 缩放后截图尺寸会因取整差 1px（如 2560 → 2559），这里强制缩放到配置的分辨率。
    '-vf', `scale=${OUT_W}:${OUT_H}:out_color_matrix=bt709:out_range=tv:flags=lanczos,format=yuv420p`,
    '-c:v', 'libx264',
    '-preset', PRESET,
    '-profile:v', 'high',
    '-colorspace', 'bt709',
    '-color_primaries', 'bt709',
    '-color_trc', 'bt709',
    '-color_range', 'tv',
    '-g', String(MODE === 'intra' ? 1 : GOP),
    '-keyint_min', String(MODE === 'intra' ? 1 : GOP),
    '-sc_threshold', '0',
    '-bf', String(MODE === 'intra' ? 0 : BFRAMES),
    '-movflags', '+faststart',
    '-r', String(FPS),
  ];
  if (MODE === 'cbr') {
    const br = String(BITRATE_BPS);
    ffArgs.push(
      '-b:v', br,
      '-minrate', br,
      '-maxrate', br,
      '-bufsize', String(BITRATE_BPS * 2),
      '-x264-params', 'nal-hrd=cbr:force-cfr=1'
    );
  } else if (MODE === 'intra') {
    ffArgs.push('-crf', String(CRF));
  } else {
    ffArgs.push('-crf', String(CRF));
  }
  // 要混音时先写临时视频，渲染完再和音轨合流
  const videoTarget = AUDIO ? outFile + '.video.mp4' : outFile;
  ffArgs.push(videoTarget);

  ffmpeg = spawn(FFMPEG_PATH, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  let ffErr = '';
  ffmpeg.stderr.on('data', (d) => {
    ffErr = (ffErr + d.toString()).slice(-20000);
  });
  ffmpeg.on('error', (e) => {
    console.error(`\n[render] ffmpeg 启动失败（${FFMPEG_PATH}）：${e.message}`);
    console.error('  请用 --ffmpeg "路径" 指定，或把 ffmpeg.exe 放到 _rec60 目录下。');
    shutdown(1);
  });
  const ffClosed = new Promise((r) => ffmpeg.once('close', r));
  ffmpeg.stdin.on('error', () => {});

  /* 6. 逐帧渲染 */
  const t0 = Date.now();
  const maxFrames = Math.round(MAX_SEC * FPS);
  const tailFrames = Math.max(0, Math.round(TAIL_SEC * FPS));
  let tail = 0;
  let ended = false;
  let hardStop = false;
  let lastPos = null;
  let stall = 0;
  let tAdv = 0;
  let tShot = 0;

  /* 闭环时钟：Chrome 会把 budget 取整（16.6667 → 17ms），直接按 budget 走
     会让画面/音频比视频时间轴快 2%，几分钟后音画就错位。
     这里每帧读回 performance.now()，把下一帧的 budget 修正到 i/60 的绝对目标。 */
  const clockStart = Number(
    await cdp.eval(
      `(() => { const t = performance.now(); if (window.__rec60Audio) window.__rec60Audio.t0 = t; return t; })()`
    )
  );
  let clockNow = clockStart;

  for (let i = 0; i < maxFrames; i++) {
    const target = clockStart + (i * 1000) / FPS;
    let budget = target - clockNow;
    if (!(budget > 0.02)) budget = 0.02;

    const tStart = Date.now();
    const expired = cdp.once('Emulation.virtualTimeBudgetExpired', 15000);
    await cdp.send('Emulation.setVirtualTimePolicy', {
      policy: 'advance',
      budget,
      maxVirtualTimeTaskStarvationCount: 100,
    });
    await expired;
    tAdv += Date.now() - tStart;

    const st = JSON.parse(
      await cdp.eval(
        `JSON.stringify({ now: performance.now(), running, page: (typeof page !== 'undefined' ? page : (typeof beat !== 'undefined' ? beat : 0)), combo: document.getElementById('combo').innerText, pos: pos.style.transform })`
      )
    );
    clockNow = Number(st.now) || clockNow + budget;

    // 指定结束小节：在截图前判断，别把下一节的第一帧录进来
    if (END_BEAT !== null && st.page > END_BEAT) {
      ended = true;
      hardStop = true;
      break;
    }

    // 外部取消：留一次收尾，把已渲染部分正常封装
    if (i % 3 === 0 && isCancelled()) {
      console.log('\n  收到取消信号，保存已渲染部分…');
      emit({ type: 'cancelling' });
      ended = true;
      hardStop = true;
      break;
    }

    const tShotStart = Date.now();
    const shot = await captureShot();
    tShot += Date.now() - tShotStart;
    if (!ffmpeg.stdin.write(Buffer.from(shot.data, 'base64'))) {
      await Promise.race([once(ffmpeg.stdin, 'drain'), ffClosed]);
    }
    frames++;

    if (i % 6 === 0 || i === maxFrames - 1) {
      const fpsNow = speed(frames, t0);
      process.stdout.write(
        `\r  渲染中 ${(frames / FPS).toFixed(1)}s  小节 ${st.page}/${END_BEAT ?? info.chartlength}  ` +
          `combo ${st.combo}   ${fpsNow} fps   `
      );
      emit({
        type: 'progress',
        frame: frames,
        seconds: +(frames / FPS).toFixed(2),
        beat: st.page,
        from: FROM,
        endBeat: END_TOTAL,
        totalBeats: TOTAL_BEATS,
        percent: Math.max(0, Math.min(1, (st.page - FROM) / Math.max(1, END_TOTAL - FROM))),
        combo: st.combo,
        fps: Number(fpsNow) || 0,
        phase: 'rendering',
      });
    }

    // 播放进度条不再移动 = 页面的 rAF 循环已经停了（通常是页面自身 JS 异常）
    if (st.running) {
      if (st.pos === lastPos) stall += 1;
      else stall = 0;
      lastPos = st.pos;
      if (stall > FPS * 2) {
        console.log('\n  ⚠ 动画已停止更新（页面异常或谱面结束），提前收尾');
        ended = true;
      }
    } else {
      stall = 0;
      ended = true;
    }

    if (ended) {
      if (hardStop) break;
      tail++;
      if (tail > tailFrames) break;
    }
  }

  process.stdout.write('\n');
  ffmpeg.stdin.end();
  await Promise.race([ffClosed, sleep(20000)]);

  emit({ type: 'phase', phase: AUDIO ? 'muxing' : 'finalizing', percent: 0.99 });

  /* 6.5 打击音效：收集排程 → 离线混音 → 与视频合流 */
  if (AUDIO) {
    let events = [];
    try {
      events = JSON.parse(
        await cdp.eval('JSON.stringify((window.__rec60Audio && window.__rec60Audio.events) || [])')
      );
    } catch {}
    if (!Array.isArray(events)) events = [];

    if (events.length) {
      const wavPath = outFile + '.audio.wav';
      try {
        if (VERBOSE) {
          log(
            '  音效事件  ' +
              events
                .slice(0, 6)
                .map((e) => `${e.k}@${Number(e.at).toFixed(3)}`)
                .join('  ')
          );
        }
        const track = await buildSoundTrack({ events, seconds: frames / FPS, outWav: wavPath });
        await muxAudio(videoTarget, wavPath, outFile);
        await rm(videoTarget, { force: true }).catch(() => {});
        await rm(wavPath, { force: true }).catch(() => {});
        const hits = events.filter((e) => e.k !== 'drag').length;
        log(
          `  打击音效    ${events.length} 个（hit ${hits} / drag ${events.length - hits}）` +
            `，已混入音轨  峰值 ${(20 * Math.log10(track.peak)).toFixed(1)} dB` +
            (track.skipped ? `  跳过 ${track.skipped} 个越界事件` : '')
        );
      } catch (e) {
        log('  ⚠ 混音失败，保留无声视频：' + (e && e.message));
        await rm(outFile, { force: true }).catch(() => {});
        await rename(videoTarget, outFile).catch(() => {});
      }
    } else {
      await rm(outFile, { force: true }).catch(() => {});
      await rename(videoTarget, outFile).catch(() => {});
      log('  打击音效    没有捕获到（页面“打击开”关掉了？），输出无声视频');
    }
  }

  const size = (await stat(outFile).catch(() => ({ size: 0 }))).size;
  if (!size) {
    console.error('\n[render] ffmpeg 没有产出文件：\n' + ffErr.slice(-3000));
    await shutdown(1);
  }
  // 第 i 帧对应页面时间 i/FPS，所以拿最后一帧（frames-1）比
  const clockErr = clockNow - clockStart - ((frames - 1) * 1000) / FPS;
  log(
    `\n完成：${frames} 帧 · ${(frames / FPS).toFixed(2)}s · ${(size / 1048576).toFixed(1)} MB` +
      `  （推进 ${(tAdv / frames).toFixed(1)}ms/帧，截图 ${(tShot / frames).toFixed(1)}ms/帧）`
  );
  log(`  时间轴    虚拟时钟误差 ${clockErr.toFixed(1)}ms（越小越好，>100ms 说明时钟没锁住）`);
  try {
    const dbg = JSON.parse(
      await cdp.eval(
        `JSON.stringify({ e: window.__rec60PageErrors || 0, r: window.__rec60EarlyRelease || 0 })`
      )
    );
    if (dbg.e || dbg.r) log(`  页面加固    定时器异常 ${dbg.e} 次 · 过早回收 ${dbg.r} 次`);
    if (VERBOSE) {
      try {
        const al = JSON.parse(
          await cdp.eval(
            `JSON.stringify((window.__rec60AnimLog || []).filter((a) => a.n).slice(0, 100))`
          )
        );
        log('  动画首次  ' + al.map((a) => `${a.n}@${a.now}ct${a.ct}`).join(' '));
      } catch {}
    }
  } catch {}
  log('  ' + outFile);
  emit({
    type: 'done',
    file: outFile,
    bytes: size,
    frames,
    seconds: +(frames / FPS).toFixed(2),
    clockErrorMs: +clockErr.toFixed(1),
    cancelled: isCancelled(),
    percent: 1,
  });
  await shutdown(0);
} catch (err) {
  console.error('\n[render] 失败：' + (err && err.message));
  emit({ type: 'error', message: String((err && err.message) || err) });
  await shutdown(1);
}

/* ------------------------------------------------------------------ *
 * 音效：读 WAV → 按记录的时间点混音 → 写成 16bit WAV
 * ------------------------------------------------------------------ */
function readWavFile(path) {
  const b = readFileSync(path);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('不是 WAV：' + path);
  }
  let pos = 12;
  let fmt = null;
  let data = null;
  while (pos + 8 <= b.length) {
    const id = b.toString('ascii', pos, pos + 4);
    const size = b.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === 'fmt ') {
      fmt = {
        format: b.readUInt16LE(body),
        channels: b.readUInt16LE(body + 2),
        rate: b.readUInt32LE(body + 4),
        bits: b.readUInt16LE(body + 14),
      };
    } else if (id === 'data') {
      data = { start: body, size: Math.min(size, b.length - body) };
    }
    pos = body + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV 结构不完整：' + path);
  if (fmt.format !== 1 || fmt.bits !== 16) throw new Error('只支持 16bit PCM：' + path);

  const bytesPerFrame = fmt.channels * 2;
  const framesTotal = Math.floor(data.size / bytesPerFrame);
  const left = new Float32Array(framesTotal);
  const right = new Float32Array(framesTotal);
  for (let i = 0; i < framesTotal; i++) {
    const base = data.start + i * bytesPerFrame;
    left[i] = b.readInt16LE(base) / 32768;
    right[i] = fmt.channels > 1 ? b.readInt16LE(base + 2) / 32768 : left[i];
  }
  return { rate: fmt.rate, left, right };
}

async function buildSoundTrack({ events, seconds, outWav }) {
  if (!SOUNDS) throw new Error('打击音素材未加载');
  const hit = SOUNDS.hit;
  const drag = SOUNDS.drag;
  const rate = hit.rate;
  const total = Math.max(1, Math.ceil(seconds * rate));
  const L = new Float32Array(total);
  const R = new Float32Array(total);
  let used = 0;
  let skipped = 0;
  let peak = 0;

  for (const ev of events) {
    const at = Number(ev.at);
    if (!Number.isFinite(at) || at < 0 || at > seconds + 5) {
      skipped++;
      continue;
    }
    used++;
    const src = ev.k === 'drag' ? drag : hit;
    const gain = ev.k === 'drag' ? 0.6 : 1 + Math.sqrt(Math.max(0, (ev.g || 1) - 1)) * 0.6;
    // 页面里 hit.start(when, 0.16) / drag.start(when, 0.22)：从素材的 0.16s / 0.22s 开始播
    const offset = Math.round((ev.k === 'drag' ? 0.22 : 0.16) * rate);
    const start = Math.round(at * rate);
    for (let i = offset; i < src.left.length; i++) {
      const j = start + i - offset;
      if (j >= total) break;
      if (j < 0) continue;
      L[j] += src.left[i] * gain;
      R[j] += src.right[i] * gain;
    }
  }

  for (let i = 0; i < total; i++) {
    const a = L[i];
    const b = R[i];
    if (a > peak) peak = a;
    if (-a > peak) peak = -a;
    if (b > peak) peak = b;
    if (-b > peak) peak = -b;
  }
  if (peak === 0) throw new Error('混音结果是静音（音效时间点异常）');

  // 多个音符叠在同一时刻时增益会超过 1，直接写 int16 会削波失真。
  // 先按峰值归一到 -1.5 dBFS，再写文件。
  const CEIL = 0.841;
  if (peak > CEIL) {
    const k = CEIL / peak;
    for (let i = 0; i < total; i++) {
      L[i] *= k;
      R[i] *= k;
    }
    peak = CEIL;
  }

  const buf = Buffer.alloc(44 + total * 4);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + total * 4, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(total * 4, 40);
  for (let i = 0; i < total; i++) {
    const l = Math.max(-1, Math.min(1, L[i]));
    const r = Math.max(-1, Math.min(1, R[i]));
    buf.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(r * 32767), 46 + i * 4);
  }
  await writeFile(outWav, buf);
  return { rate, seconds: total / rate, used, skipped, peak };
}

function muxAudio(video, wav, out) {
  return new Promise((resolveP, reject) => {
    const p = spawn(
      FFMPEG_PATH,
      [
        '-y',
        '-i', video,
        '-i', wav,
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-c:v', 'copy',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-shortest',
        '-movflags', '+faststart',
        out,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
    let err = '';
    p.stderr.on('data', (d) => {
      err = (err + d.toString()).slice(-4000);
    });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolveP() : reject(new Error(err || 'ffmpeg 退出码 ' + code))));
  });
}

/* ------------------------------------------------------------------ *
 * 小工具
 * ------------------------------------------------------------------ */
function speed(n, t0) {
  const dt = (Date.now() - t0) / 1000;
  return dt > 0 ? (n / dt).toFixed(1) : '-';
}

function stamp() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  // 带毫秒，两个终端同时开渲也不会撞名
  return (
    `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-` +
    `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${p(d.getMilliseconds(), 3)}`
  );
}
