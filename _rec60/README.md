# rec60 · 谱面视频渲染器

把你的 `chartplay.html` 渲染成**恒定 60fps、高画质**的 MP4。
不需要改动任何一行项目代码，也不用在浏览器里手动录屏。

```
双击  录制视频.bat  →  输入起始小节  →  等几分钟  →  Videos\xxx.mp4
```

---

## 1. 为什么不是"浏览器内录屏"

你的页面是**纯 DOM / SVG** 渲染：

* 音符是 128 个 `<svg>` 容器 + `<image href="NoteTexture/*.png">`；
* 位置由 `Date.now()` / `requestAnimationFrame` 驱动；
* 大量 CSS 关键帧（`fadeIn` / `notedrop` / `notefade`…）、`filter: blur`、`mask`、`backdrop-filter`。

这类页面**没有 canvas 可以 `captureStream`**，浏览器内 `MediaRecorder` 的时间戳又来自真实时钟——
机器一忙就掉帧、变速，做不到"稳定 60 帧"。

所以这里换了一条确定性的路：

1. 用无头 Chrome 打开 `chartplay.html`（本地静态服务器，避免 `file://` 限制）；
2. 预置 `localStorage`（谱面 + 起始小节），点一次「开始」；
3. 打开 Chrome 的**虚拟时间**，每帧推进 `1000/60` 毫秒——
   `requestAnimationFrame`、`Date.now()`、`setTimeout`、CSS 动画、WAAPI 全部同步前进；
4. 每帧截一张图，直接管道送进 ffmpeg 编码 H.264。

时间戳是"算"出来的，不是"测"出来的：**机器再慢也不会掉帧、不会变速**，
画面就是浏览器真实合成结果（模糊、遮罩、字体、光影原样保留）。

---

## 2. 环境

| 依赖 | 说明 |
|---|---|
| Chrome / Edge | 自动查找（`Program Files` → `LOCALAPPDATA`）。也可 `--chrome "路径"` |
| Node.js 18+ | 运行 `render.mjs` |
| ffmpeg | 自动查找 PATH、脚本同目录 `ffmpeg.exe`、`D:\我的\wujinDL\ffmpeg.exe`；也可 `--ffmpeg "路径"` |

都用系统里现成的，不需要 `npm install`。

---

## 3. 快速开始

**所有可调项都在 `_rec60\config.json` 里**，用记事本 / VSCode 改完直接保存即可。

1. 打开 `_rec60\config.json`，改这几项：
   `谱面`、`起始小节`、`分辨率`、`Jubeat面板` / `Phigros面板`、编码参数
2. 双击 `_rec60\录制视频.bat`
3. 它先渲染**第一帧**，自动用看图软件打开 `Videos\_预览.png`
4. 确认画面没问题 → 输入 `Y` 开始录制；不想要就回车退出，改完配置再来
5. 录完自动保存到 `Videos\`，并打开该文件夹

```
双击 bat
   │
   ├─ 读 config.json
   ├─ 渲染第一帧 → Videos\_预览.png → 打开预览
   ├─ 你输入 Y
   └─ 按同一份配置完整渲染 → Videos\谱面名-时间.mp4
```

> 预览和正式录制走的是**完全相同**的初始化（谱面、面板开关、分辨率、起始小节），
> 所以预览看到什么，视频第一帧就是什么。

命令行方式（跳过预览，直接录）：

```powershell
cd "C:\Users\22800\Desktop\MyProject\Chart_to_1dsnapcolor\_rec60"

node render.mjs --config config.json                      # 按配置录
node render.mjs --config config.json --preview            # 只出第一帧
node render.mjs --chart fixchart.json --from 18 --size 1920x1080   # 临时覆盖配置
```

## 4. config.json

```json
{
  "谱面": "fixchart.json",
  "起始小节": 1,
  "结束小节": 0,
  "分辨率": "1600x900",
  "页面缩放": 1.1,
  "面板高度": 200,
  "面板水平": 500,
  "BPM背景水平": 50,
  "BPM背景高度": 200,
  "帧率": 60,

  "编码模式": "crf",
  "质量": 14,
  "CBR码率": "8M",
  "关键帧间隔": 60,

  "Jubeat面板": false,
  "Phigros面板": false,
  "打击音效": true,
  "打击音延迟": 0
}
```

| 键 | 默认 | 说明 |
|---|---|---|
| `谱面` | `fixchart.json` | 相对项目根，或绝对路径 |
| `起始小节` | `1` | 前几页没音符时填大一点，比如 `10` |
| `结束小节` | `0` | 录到第几节结束；`0` = 自动（录到最后一节），填 `30` 就录完第 30 节立刻停 |
| `分辨率` | `1600x900` | 也支持 `1920x1080`、`2400x1350` |
| `页面缩放` | `1.1` | 浏览器内部缩放：`1.1` = 110%，`1` = 100% |
| `面板高度` | `200` | 横条纵向位置。新版 UI 单位 px（0–1000，对应 `#mainheight`）；旧版 UI 是 vh |
| `面板水平` | `500` | 横条水平位置（0–1000，对应 `#mainhorizon`），`500` = 居中 |
| `BPM背景水平` | `50` | BPM 背景块 `#BPMbg` 水平位置（0–1000，对应 `#BPMhorizon`） |
| `BPM背景高度` | `200` | BPM 背景块 `#BPMbg` 垂直位置（0–1000，对应 `#BPMheight`，越大越靠上） |
| `帧率` | `60` | 一般不用改 |
| `编码模式` | `crf` | `crf` 画质优先 / `cbr` 恒定码率 / `intra` 全 I 帧 |
| `质量` | `14` | CRF 值，越小越清晰 |
| `CBR码率` | `8M` | 只在 `cbr` 模式生效 |
| `关键帧间隔` | `60` | 60 帧 = 每秒一个关键帧 |
| `Jubeat面板` | `false` | 打开 4×4 面板（要求音符 `index` 是 0–15） |
| `Phigros面板` | `false` | 打开 Phigros 纵向面板 |
| `打击音效` | `true` | 是否把打击音效混成音轨 |
| `打击音延迟` | `0` | 打击音整体延迟（毫秒，可为负）：正数更晚、负数更早 |

> 配置文件里有个 `_说明` 块，写的是每个字段的含义，程序会忽略它。
> 用记事本保存成「UTF-8」或「UTF-8 带 BOM」都能读。

### 为什么以前 transform 过渡偏快

这个渲染方式里，CSS 动画的时钟默认跟**真实时间**走：渲染一帧真实耗时约 60ms，
虚拟时间却只前进 16.7ms。实测 30 帧（虚拟 0.51s）里，动画时钟跑了 **1.49s**——
所以 `transform` 过渡看起来快约 3 倍。

现在每帧都会把 `document.getAnimations()` 里所有动画/过渡暂停并 seek 回虚拟时间，
过渡速度就恢复成 CSS 里写的值。

### 缩放是怎么实现的

`页面缩放: 1.1` 等价于浏览器 Ctrl+加号：CSS 视口从 1600×900 缩到 1455×818，
再按 DPR 1.1 渲染，输出仍是 1600×900，但内容大 10%、文字更清晰。

日志里的「视口 1347x842」就是这里的 **CSS 布局尺寸**，它等于
`分辨率 ÷ 页面缩放`（四舍五入）。例如 `2560x1600 ÷ 1.9 ≈ 1347x842`。
页面里的 `vw / vh / %` 都按这个尺寸计算，而视频文件仍然是 `分辨率` 那么大。

> **新版 UI 注意**：播放区（`.chartshowwindow` / `.main`）是固定 **1380px** 宽，
> 所以 `分辨率 ÷ 页面缩放` 必须 ≥ 1400，否则左右会被裁掉。
> 2560×1600 建议 `页面缩放: 1.6`（视口 1600×1000）；用 1.9 只有 1347 宽，会裁边。

因为取整，截图可能是 `2559×1600` 这种差 1px 的尺寸，编码前会强制缩放到
配置的分辨率（`--size`），所以成片尺寸永远精确。

---

## 5. 参数

> 优先级：**命令行参数 > config.json > 默认值**。所以平时只改 config.json 就够了，
> 临时试验时再用命令行覆盖。

| 参数 | 默认 | 说明 |
|---|---|---|
| `--config` | `_rec60/config.json` | 配置文件路径 |
| `--preview` | 关 | 只渲染第一帧，输出 PNG 后退出 |
| `--preview-out` | `Videos\_预览.png` | 预览图保存位置 |
| `--chart` | `fixchart.json` | 谱面路径（相对项目根，或绝对路径） |
| `--jubeat` | `false` | 等价于配置里的 `Jubeat面板` |
| `--phi` | `false` | 等价于配置里的 `Phigros面板` |
| `--audio` | `true` | 混入打击音效 |
| `--audio-delay` | `0` | 打击音延迟，单位毫秒，可为负 |
| `--from` | `1` | 从第几小节开始 |
| `--to` | `0` | 到第几小节停止；`0` = 自动录到最后一节 |
| `--size` | `1600x900` | 视口尺寸 = 输出分辨率 |
| `--zoom` | `1.1` | 页面缩放（等价浏览器缩放） |
| `--panel-height` | `200` | 横条纵坐标：新版 UI 为 px（0–1000），旧版为 vh |
| `--panel-horizon` | `500` | 横条水平坐标（0–1000，500 = 居中） |
| `--bpmbg-h` | `50` | BPM 背景块水平位置（0–1000） |
| `--bpmbg-v` | `200` | BPM 背景块垂直位置（0–1000，越大越靠上） |
| `--fps` | `60` | 帧率 |
| `--crf` | `14` | x264 质量，越小越好（10 ≈ 近乎无损，18 ≈ 普通） |
| `--preset` | `slow` | x264 preset |
| `--mode` | `crf` | `crf`（恒定质量）/ `cbr`（恒定码率）/ `intra`（全 I 帧） |
| `--bitrate` | 自动 | CBR 码率，如 `8M` / `12000k`；不给就按 0.1 bit/像素 估算 |
| `--gop` | `60` | 关键帧间隔（帧）。60 = 每秒一个关键帧，方便剪辑拖动 |
| `--bframes` | `3` | B 帧数量；`0` = 解码/拖动最快，文件略大 |
| `--max` | `900` | 最长秒数保护 |
| `--tail` | `0.6` | 播完后再录多少秒（让收尾动画走完） |
| `--verbose` | 关 | 打印页面 JS 异常 |

---

## 6. 画质与速度

| 输出分辨率 | 截图耗时 | 渲染速度 | 1 分钟视频 |
|---|---|---|---|
| 2560×1600 | ≈ 80 ms/帧 | ≈ 8.5 帧/秒 | ≈ 7 分钟 |
| 1920×1080 | ≈ 46 ms/帧 | ≈ 13 帧/秒 | ≈ 4.6 分钟 |
| 1600×900 | ≈ 38 ms/帧 | ≈ 15 帧/秒 | ≈ 4 分钟 |

**瓶颈几乎全在"每帧截图"**，不在编码：同一段 2 秒素材，`CRF 10 + preset slow` 和
`CRF 14 + preset medium` 渲染耗时完全一样（都是 14.2s @ 2560×1600）。
所以提速度最有效的是**降像素**，压 CRF/预设基本没用。

提速手段（按效果排序）：

1. **降输出分辨率**：2560→1920 约 1.55 倍，2560→1600 约 1.8 倍；
2. **只渲染需要的区段**：`--from` / `--to`；
3. **多终端分段并行**：2 路大约 2 倍（注意每段起始 combo 会从头计）；
4. 快速截图已默认开启（`optimizeForSpeed`，2K 下 105ms → 70ms，无损）。

进度是实时打印的：`渲染中 42.3s 小节 23/77 combo 12 9.8 fps`。

**整首谱面**（`fixchart.json`，77 小节，1600×900）：约 8400 帧 / 140 秒，渲染约 15 分钟。

默认 `CRF 14 + preset slow`，对这种大面积纯色 + 渐变的画面基本是视觉无损。
`CRF 10` 只会让文件更大，**不会更快**；要更小体积用 `--crf 18`。

---

## 7. 送后期：CBR / 关键帧 / 色彩

先明确两点：

1. **旧版是 CRF（恒定质量 VBR），不是 CBR**。但它是**严格 CFR 60.000 fps**
   （每帧 1/60s，`tbn 15360`，不会像 VFR 录屏那样在剪辑里音画错位）。
2. CBR 只决定"码率怎么分配"，不影响帧率。剪辑软件真正在意的是
   **CFR、关键帧密度、色彩标记、faststart**——这几项现在都默认配好了：

| 项目 | 现在 |
|---|---|
| 帧率 | CFR 60，帧间隔精确 16.667ms |
| 关键帧 | 每 60 帧（1 秒）一个，`-sc_threshold 0` 固定 GOP |
| 色彩 | 显式 sRGB→`bt709 / tv`，容器里带标记，NLE 不会乱猜 |
| 容器 | MP4 + faststart（moov 在头部，导入快） |
| B 帧 | 默认 3，可 `--bframes 0` 关掉 |

三种模式实测（同一段 10 秒画面）：

| 模式 | 命令 | 体积 | 码率 | 特点 |
|---|---|---|---|---|
| CRF（默认） | `--mode crf --crf 14` | 0.5 MB | 395 kb/s | 画质恒定，码率随画面变；这段画面简单所以很小 |
| CBR | `--mode cbr --bitrate 8M` | 9.4 MB | 7841 kb/s | 码率恒定（nal-hrd=cbr），符合录制规范 |
| 全 I 帧 | `--mode intra --crf 16` | 5.1 MB | 8554 kb/s | 每帧都能独立解码，逐帧对位最顺 |

怎么选：

* 只是剪辑、调色、加字幕 → **默认 CRF 14** 足够，画质更好、文件更小；
* 你的流程/硬件就是按 CBR 归档、或平台要求恒定码率 → `--mode cbr --bitrate 8M`；
* 要逐帧对齐、频繁倒放 → `--mode intra`，或转 ProRes：

```powershell
ffmpeg -i Videos\xxx.mp4 -c:v prores_ks -profile:v 3 -pix_fmt yuv422p10le -an out.mov
```

> 注意：CBR 是"每帧都按目标码率填充"，这段简单画面会从 0.5 MB 涨到 9.4 MB/10 秒，
> 整首 138 秒约 140 MB。除非流程强制要求，否则没必要。

### 打击音效（音轨）

你的页面里打击音是 `hitsoundplay()` / `dragsoundplay()` 用 Web Audio 现排的，
渲染时我把这两个函数接管了：**只记录"什么时间该响哪个音"，不实际播放**。
渲染结束后用 `sound/hit.wav`、`sound/drag.wav` 离线混一条 44.1kHz 立体声轨道，
再用 ffmpeg 跟视频合流（视频流 `-c:v copy`，不会二次压缩）。

* `打击音效: true`（默认）→ 输出带音轨的 MP4（AAC 192k）
* `打击音效: false` → 纯视频
* `打击音延迟: 120` → 整条音轨晚 120ms（负数提前），用来对齐你的播放器/耳机延迟

混音规则与页面一致：hit 按连击数放大（`1+√(n-1)×0.6`）、drag 固定 0.6，
素材起点分别是 0.16s / 0.22s；混音后按峰值归一到 **-1.5 dBFS**，不会削波。

> 注意：页面本身只在"翻到下一页"时给那一页的音符排音效，
> 所以**点开始时已经显示的那一页没有打击音**——视频里也一样（和你在浏览器里听到的一致）。

渲染结束会打印混音峰值，例如：

```
打击音效    67 个（hit 67 / drag 0），已混入音轨  峰值 -0.9 dB
```

如果打印的是“混音失败，保留无声视频”，说明音效时间点异常（通常是版本/配置问题），
把完整日志发我即可定位。

## 8. 输出校验

```powershell
ffmpeg -hide_banner -i Videos\xxx.mp4 -f null -
```

应看到 `60 fps`、`time=00:0x:xx`、帧数为 `秒数×60`。

---

## 9. 限制

1. **没有音轨**。你的页面本身不播放 `music.wav`（只有 `sound/hit.wav` 打击音效），
   所以视频是纯画面。需要配乐时用 ffmpeg 合一条音轨：
   ```powershell
   ffmpeg -i Videos\xxx.mp4 -i Charts\xxx\music.wav -c:v copy -c:a aac -shortest out.mp4
   ```
2. 页面里的 `<video>` 元素、`AudioContext` 不受虚拟时间控制（本谱面用不到）。
3. 谱面 JSON 会写进 `localStorage`，超过 ~5 MB 的谱面会超配额（本项目的谱面都远小于此）。
4. 只能渲染"自动播放"的时间线，不能录你的鼠标操作。
5. 渲染时那个隐藏的 Chrome 窗口不要手动关闭。
6. **慎开 `Jubeat面板`**。J 面板的 `Jubeatplay()` 会执行
   `document.getElementById('note' + i)`，而 `fixchart.json` 里某些音符的 `index` 是
   `[540, 540]` 这种（Phigros 坐标系，不是 0–15），于是拿到 `null` 并抛
   `TypeError: Cannot read properties of null (reading 'style')`，
   `start()` 的 rAF 循环当场中断，之后画面就定住了。
   这是页面原有逻辑（默认不开 J 时不会执行到），不是渲染器的问题。
   渲染器检测到"进度条 2 秒不动"会自动收尾，不会白跑一整首。

---

### 多开并行

可以同时开多个终端跑。每个进程都会自己起：

* 独立的 Chrome 临时 profile（`mkdtemp`）
* 独立的调试端口（`--remote-debugging-port=0`）
* 独立的静态服务器端口（`listen(0)`）
* 默认输出名带毫秒时间戳，不会撞名

实测两路并行（同一台机、同一谱面不同区段）：

```
A: 326 帧 · 5.43s     B: 259 帧 · 4.32s     都正常
```

注意：

* 并行数别超过 CPU 核数——每路都要跑 Chrome + x264，超过就会按比例变慢（**视频仍是 60fps**，只是渲染耗时变长）；
* 多路如果参数不同，给每路 `--config` 指不同的 json，或直接用命令行覆盖；
* 预览图默认都写 `Videos\_预览.png`，并行跑 bat 会互相覆盖——用 `--preview-out` 分开；
* 同一时刻只跑一个任务（桥接服务会返回 busy）。

### 渲染途中改文件

**不会影响正在跑的那一轮**：

* 谱面 JSON：启动时读一次并写进页面 `localStorage`，之后页面只用内存副本；
* `config.json`：启动时解析一次；
* `sound/*.wav`：启动时也读进内存了。

实测：渲到第 2 页（3.0s）时把 5 页的谱面文件替换成 2 页版本，输出仍然是完整的 `475 帧 · 7.92s`。
新数据从**下一次**启动开始生效。

唯一风险是「启动那一瞬间正好在覆盖文件」——可能读到半个 JSON，启动即报错（不会产出坏视频）。

## 10. 常见问题

**找不到 ffmpeg**
→ 用 `--ffmpeg "D:\...\ffmpeg.exe"`，或把 `ffmpeg.exe` 放到本目录。

**视频只有零点几秒 / 停在第一帧**
→ 多半是「开始」按钮没点到：加 `--verbose` 看页面报错。

**画面全黑**
→ 通常是谱面没加载（`--chart` 路径不对），或 `分辨率÷页面缩放` 小于 1400 被裁。

**中文在 bat 里乱码**
→ 右键 bat →「以 UTF-8 编码保存」不是必须的；本 bat 已 `chcp 65001`。若仍乱码，
   请把系统区域设置里的「Beta: 使用 Unicode UTF-8」打开，或直接用命令行方式运行。

**想录 4K**
→ `--size 3840x2160`（很慢）。

**有些音符没录上 / 页面报 `null (reading 'style')`**
→ 页面在变 BPM 的边界上偶尔会把全局 `BPM` 算成 `NaN`，长条音符的回收定时器
变成 0ms，元素被立刻回收；600ms 的淡出定时器再取 `getElementById(id)` 就是 null，
既报错又让那个定时器后面的逻辑中断。
录制器现在会在页面里做保护：定时器回调包 try/catch、过早回收（<300ms）延后到 900ms、
`phiplay` 的 BPM 非法时回退到 `chart[page].BPM[0]`。
正常不用管，日志里的「页面加固」行会显示触发次数。

---

## 11. 原理（一页看懂）

```
chrome --headless=new --remote-debugging-port=0
   │
   ├─ 本地静态服务器  http://127.0.0.1:<随机端口>/chartplay.html
   ├─ Emulation.setDeviceMetricsOverride(1600×900)
   ├─ localStorage.setItem('chart', 谱面) ; setItem('beat', from)
   ├─ 点击 #pause  →  prevtime = Date.now() ; requestAnimationFrame(start)
   ├─ Emulation.setVirtualTimePolicy(pause)
   └─ 循环 N 次:
        setVirtualTimePolicy(advance, budget = 16.6667ms)
        ← Emulation.virtualTimeBudgetExpired
        Page.captureScreenshot(png)
        → ffmpeg -f image2pipe -framerate 60 → libx264 -crf 14
```

虚拟时间让整个渲染与真实时钟解耦，所以**渲染 1 帧 ≠ 等待 16ms**：
本机 1600×900 一帧约 47ms，但视频时间轴仍然是精确的 1/60 秒。

### 为什么不会音画漂移

Chrome 会把 `budget: 16.6667` 取整成 **17ms**（实测），直接按 budget 走，页面时钟会比视频时间轴快 2%，
两分钟后就差出 2 秒多——音轨整体后移，听起来就是"音效对不上"。

所以每帧都会读回 `performance.now()`，用闭环把时钟锁到 `i/60` 的绝对目标上。跑完会打印：

```
时间轴    虚拟时钟误差 0.1ms
```

超过 100ms 说明时钟没锁住（一般只在机器极度卡顿时出现）。

### 为什么 P 面板音符的纵向间距是均匀的

页面的 `start()` 每帧只检查一次“有没有音符到期”，所以音符的**生成时刻被量化到 16.7ms 网格**；
而音符下落是 CSS 动画，从“生成那一刻”起算。计划间隔 72.5ms（不是 16.7 的整数倍）时，
相邻音符会落在 4 帧 / 5 帧交替的位置，纵向间距就在 77px / 98px 之间来回跳。

渲染器在 `phiplay` 外面包了一层：用 `note_array[delay_pos].delay + prevtime`
算出这个音符**真正的计划时刻**，生成后立刻 `pause()` 并把动画 `currentTime`
设成“计划时刻到现在”的精确时长。于是纵坐标只取决于计划时间：

* 输入间隔均匀 → 输出间距均匀；
* 输入间隔是 8 分/16 分混排 → 输出也会如实呈现 2 倍间距（那是谱面内容）。

实测：补偿前动画时间与计划时刻差 ±8～17ms，补偿后 0～1ms。

> 它只消除“生成被量化”的误差。如果页面自己的 `position_to_offset()` 把时间算错了
> （例如变 BPM 时用了错误的 BPM 下标），输出会跟着那个错误排程走——那需要改页面代码。

---

## 12. HTML 调用（桥接服务）

浏览器页面不能直接启动 Node 进程，所以这里用一个本地桥接进程：

1. 双击 `_rec60\启动桥接(隐藏窗口).vbs`（后台运行、没有终端窗口；调试时可双击 `启动桥接.bat` 看日志）；
2. 你的页面里加一行 script（直接引本地地址，不用拷贝文件）：

```html
<script src="http://127.0.0.1:7788/bridge-client.js"></script>
```

3. 调用：

```js
const job = RecorderBridge.start(
  { chart: 'fixchart.json', from: 1, to: 40, size: '1920x1080', mode: 'crf', crf: 14 },
  {
    onProgress(p) {
      bar.value = p.percent;
      status.textContent = `第 ${p.beat} 节 · ${p.fps} fps`;
    },
  }
);

const r = await job;
// { file, url, downloadUrl, bytes, frames, seconds, cancelled }
video.src = r.url;   // 直接播放
job.cancel();        // 取消（已渲染部分会正常保存）
```

只出第一帧：

```js
const p = await RecorderBridge.preview({ chart: 'fixchart.json', from: 20 });
img.src = p.url;
```

返回的进度字段：

| 字段 | 说明 |
|---|---|
| `percent` | 0~1，按小节推进 |
| `phase` | `rendering` / `muxing` / `finalizing` |
| `frame` `seconds` `fps` `combo` | 已渲染帧数 / 秒数 / 速度 / 连击 |
| `beat` `from` `endBeat` | 当前小节 / 起始 / 结束 |
| `etaMs` `elapsedMs` | 预计剩余 / 已用时间 |

说明：

* 渲染仍由 `render.mjs` 完成（隐藏窗口子进程），**成片质量和双击 bat 完全一致**；
* 一次只能跑一个任务，并发会返回 `409 busy`；
* 端口被占用时：`node bridge-server.mjs --port 7789`，页面里的 script 地址也要改成 7789；
* 页面加载后可以先用 `await RecorderBridge.health()` 检查桥接是否在运行；
* `bridge.log` 在 `_rec60` 里，出问题看它。
