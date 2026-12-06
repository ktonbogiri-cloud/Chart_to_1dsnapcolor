#!/usr/bin/env node
/**
 * bridge-server.mjs — 给 HTML 页面调用的本地桥接服务
 * ---------------------------------------------------------------------------
 *   node bridge-server.mjs [--port 7788]
 *
 * 页面侧引入 http://127.0.0.1:7788/bridge-client.js 后即可：
 *   RecorderBridge.start({...}, { onProgress })
 *
 * 实际渲染仍由 render.mjs 完成（隐藏窗口子进程），成片质量与双击 bat 完全一致。
 */
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, rmSync, appendFileSync } from 'node:fs';
import { stat, readFile } from 'node:fs/promises';
import { join, resolve, extname, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = resolve(HERE, '..');
const RENDER = join(HERE, 'render.mjs');
const CONFIG = join(HERE, 'config.json');
const CLIENT = join(HERE, 'bridge-client.js');
const LOG = join(HERE, 'bridge.log');

const argv = process.argv.slice(2);
const argOf = (name, def) => {
  const i = argv.indexOf('--' + name);
  return i === -1 ? def : argv[i + 1] ?? def;
};
const PORT = Number(argOf('port', process.env.REC60_PORT || 7788));
const HOST = '127.0.0.1';

const logLine = (msg) => {
  const line = `[${new Date().toLocaleString('zh-CN', { hour12: false })}] ${msg}`;
  console.log(line);
  try {
    appendFileSync(LOG, line + '\n');
  } catch {}
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Max-Age': '600',
};

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', ...CORS });
  res.end(JSON.stringify(body));
};

/* ------------------------------------------------------------------ */
const jobs = new Map();
const clients = new Map();
let activeId = null;

const VALUE_MAP = {
  chart: 'chart', from: 'from', to: 'to', size: 'size', fps: 'fps', mode: 'mode',
  crf: 'crf', bitrate: 'bitrate', gop: 'gop', bframes: 'bframes', zoom: 'zoom',
  panelHeight: 'panel-height', panelHorizon: 'panel-horizon',
  bpmbgH: 'bpmbg-h', bpmbgV: 'bpmbg-v', audioDelay: 'audio-delay',
  preset: 'preset', max: 'max', tail: 'tail',
};
const FLAG_MAP = {
  jubeat: 'jubeat', phi: 'phi', audio: 'audio',
};

function buildArgs(id, body, cancelFile, previewOut) {
  const args = [RENDER, '--project', PROJECT, '--config', CONFIG, '--json-progress', '--cancel-file', cancelFile];
  for (const [key, flag] of Object.entries(VALUE_MAP)) {
    const v = body[key];
    if (v === undefined || v === null || v === '') continue;
    args.push('--' + flag, String(v));
  }
  for (const [key, flag] of Object.entries(FLAG_MAP)) {
    if (body[key] === undefined) continue;
    args.push('--' + flag, body[key] ? '1' : '0');
  }
  if (previewOut) args.push('--preview', '--preview-out', previewOut);
  return args;
}

function publicJob(job) {
  const elapsed = (job.endedAt || Date.now()) - job.startedAt;
  const p = job.progress || {};
  const percent = typeof p.percent === 'number' ? p.percent : 0;
  return {
    id: job.id,
    status: job.status,
    preview: job.preview,
    percent,
    elapsedMs: elapsed,
    etaMs: job.status === 'running' && percent > 0.02 ? Math.round((elapsed / percent) * (1 - percent)) : null,
    progress: {
      phase: p.phase || 'starting',
      percent,
      frame: p.frame ?? 0,
      seconds: p.seconds ?? 0,
      beat: p.beat ?? null,
      from: p.from ?? null,
      endBeat: p.endBeat ?? null,
      combo: p.combo ?? 0,
      fps: p.fps ?? 0,
    },
    result: job.result || null,
    error: job.error || null,
  };
}

function broadcast(job, ev) {
  const set = clients.get(job.id);
  if (!set) return;
  const data = `data: ${JSON.stringify(ev)}\n\n`;
  for (const r of set) {
    try {
      r.write(data);
    } catch {}
  }
}

function endActive(job) {
  if (activeId === job.id) activeId = null;
}

function handleEvent(job, ev) {
  if (ev.type === 'progress' || ev.type === 'phase') job.progress = { ...job.progress, ...ev };
  else if (ev.type === 'ready') job.progress = { ...job.progress, ...ev, phase: 'rendering' };
  else if (ev.type === 'done') {
    job.result = { file: ev.file, bytes: ev.bytes, frames: ev.frames, seconds: ev.seconds, cancelled: Boolean(ev.cancelled) };
    job.status = ev.cancelled ? 'cancelled' : 'done';
    endActive(job); // 子进程还要几毫秒才退出，先把“忙”释放掉
    job.progress.percent = 1;
    job.progress.phase = 'done';
  } else if (ev.type === 'preview') {
    job.result = { file: ev.file };
    job.status = 'done';
    endActive(job);
    job.progress.percent = 1;
    job.progress.phase = 'preview';
  } else if (ev.type === 'error') {
    job.error = ev.message;
    job.status = 'error';
    endActive(job);
  }
  broadcast(job, ev);
}

function startJob(body) {
  if (activeId) return { error: 'busy', jobId: activeId };
  const id = randomUUID().slice(0, 8);
  const cancelFile = join(tmpdir(), `rec60-cancel-${id}.flag`);
  try { rmSync(cancelFile, { force: true }); } catch {}

  const preview = Boolean(body.preview);
  const previewOut = preview ? join(PROJECT, 'Videos', `_预览-${id}.png`) : null;
  const job = {
    id, status: 'running', preview, startedAt: Date.now(), endedAt: null,
    progress: { phase: 'starting', percent: 0 }, result: null, error: null,
    child: null, cancelFile,
  };
  jobs.set(id, job);
  activeId = id;

  const child = spawn(process.execPath, buildArgs(id, body, cancelFile, previewOut), {
    cwd: PROJECT,
    windowsHide: true, // 页面调用时不弹终端
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  job.child = child;

  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (!line) continue;
      const mark = line.indexOf('##REC60##');
      if (mark < 0) continue;
      try { handleEvent(job, JSON.parse(line.slice(mark + 9))); } catch {}
    }
  });
  child.stderr.on('data', () => {});
  child.on('close', (code) => {
    job.endedAt = Date.now();
    if (job.status === 'running') {
      job.status = code === 0 ? 'done' : 'error';
      if (code !== 0) job.error = job.error || `render.mjs 退出码 ${code}`;
      if (code === 0) job.progress.percent = 1;
    }
    if (activeId === id) activeId = null;
    try { rmSync(cancelFile, { force: true }); } catch {}
    logLine(`job ${id} ${job.status}`);
    broadcast(job, { type: 'end', job: publicJob(job) });
    const set = clients.get(id);
    if (set) {
      for (const r of set) { try { r.end(); } catch {} }
      clients.delete(id);
    }
  });

  logLine(`job ${id} 启动`);
  return { ok: true, id };
}

const readBody = (req, limit = 2 * 1024 * 1024) =>
  new Promise((resolveP, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolveP(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const path = url.pathname;

  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); res.end(); return; }

  try {
    if (path === '/bridge-client.js') {
      const buf = await readFile(CLIENT);
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store', ...CORS });
      res.end(buf);
      return;
    }

    if (path === '/api/health') {
      return json(res, 200, { ok: true, busy: Boolean(activeId), project: PROJECT });
    }

    if (path === '/api/config') {
      try {
        const raw = await readFile(CONFIG, 'utf8');
        return json(res, 200, { ok: true, config: JSON.parse(raw.replace(/^\uFEFF/, '')) });
      } catch (e) {
        return json(res, 500, { ok: false, error: String(e.message) });
      }
    }

    if (path === '/api/render' && req.method === 'POST') {
      const text = await readBody(req);
      let body = {};
      if (text.trim()) {
        try { body = JSON.parse(text); } catch { return json(res, 400, { ok: false, error: 'body 必须是 JSON' }); }
      }
      const r = startJob(body || {});
      if (r.error === 'busy') return json(res, 409, { ok: false, error: '已有任务在渲染', jobId: r.jobId });
      return json(res, 200, {
        ok: true,
        jobId: r.id,
        eventsUrl: `/api/jobs/${r.id}/events`,
        statusUrl: `/api/jobs/${r.id}`,
        fileUrl: `/api/jobs/${r.id}/file`,
      });
    }

    const m = path.match(/^\/api\/jobs\/([a-z0-9-]+)(\/events|\/cancel|\/file)?$/i);
    if (m) {
      const job = jobs.get(m[1]);
      if (!job) return json(res, 404, { ok: false, error: '没有这个任务' });
      const sub = m[2] || '';

      if (!sub && req.method === 'GET') return json(res, 200, { ok: true, job: publicJob(job) });

      if (sub === '/events') {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
          ...CORS,
        });
        res.write(`data: ${JSON.stringify({ type: 'hello', job: publicJob(job) })}\n\n`);
        if (!clients.has(job.id)) clients.set(job.id, new Set());
        clients.get(job.id).add(res);
        const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 15000);
        req.on('close', () => {
          clearInterval(ping);
          const set = clients.get(job.id);
          if (set) { set.delete(res); if (!set.size) clients.delete(job.id); }
        });
        return;
      }

      if (sub === '/cancel' && req.method === 'POST') {
        if (job.status === 'running') {
          try { appendFileSync(job.cancelFile, '1'); } catch {}
          job.progress.phase = 'cancelling';
          setTimeout(() => {
            if (job.child && job.status === 'running') { try { job.child.kill(); } catch {} }
          }, 5000);
        }
        return json(res, 200, { ok: true, job: publicJob(job) });
      }

      if (sub === '/file' && req.method === 'GET') {
        const file = job.result && job.result.file;
        if (!file || !existsSync(file)) return json(res, 404, { ok: false, error: '还没有产出文件' });
        const info = await stat(file);
        const ext = extname(file).toLowerCase();
        const type = ext === '.png' ? 'image/png' : ext === '.mp4' ? 'video/mp4' : 'application/octet-stream';
        const dl = url.searchParams.get('download');
        res.writeHead(200, {
          'content-type': type,
          'content-length': info.size,
          'content-disposition': `${dl ? 'attachment' : 'inline'}; filename="${encodeURIComponent(file.split(/[\\/]/).pop())}"`,
          ...CORS,
        });
        createReadStream(file).pipe(res);
        return;
      }

      return json(res, 404, { ok: false, error: '未知接口' });
    }

    return json(res, 404, { ok: false, error: '未知接口' });
  } catch (e) {
    logLine('请求异常：' + (e && e.message));
    return json(res, 500, { ok: false, error: String((e && e.message) || e) });
  }
});

server.on('error', (e) => {
  logLine(e.code === 'EADDRINUSE' ? `端口 ${PORT} 被占用：--port 7789` : '服务启动失败：' + e.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  logLine(`bridge 已启动：http://${HOST}:${PORT}`);
  logLine('页面里引入 http://127.0.0.1:7788/bridge-client.js 即可调用');
});
