/**
 * bridge-client.js — 页面侧调用离线渲染的接口
 * ---------------------------------------------------------------------------
 * 由 bridge-server.mjs 提供（页面里直接引它的地址即可）：
 *
 *   <script src="http://127.0.0.1:7788/bridge-client.js"></script>
 *   <script>
 *     const job = RecorderBridge.start(
 *       { chart: 'fixchart.json', from: 1, to: 40, size: '1920x1080' },
 *       { onProgress(p) { bar.value = p.percent; } }
 *     );
 *     const r = await job;   // { file, url, downloadUrl, bytes, frames, seconds, cancelled }
 *     job.cancel();          // 可选
 *   </script>
 */
(function (global) {
  'use strict';

  const base =
    (document.currentScript && document.currentScript.src
      ? new URL(document.currentScript.src).origin
      : '') || 'http://127.0.0.1:7788';

  function urlFor(jobId, sub) {
    return `${base}/api/jobs/${jobId}${sub || ''}`;
  }

  async function health() {
    const r = await fetch(`${base}/api/health`, { cache: 'no-store' });
    return r.json();
  }

  async function config() {
    const r = await fetch(`${base}/api/config`, { cache: 'no-store' });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || '读取配置失败');
    return j.config;
  }

  /**
   * 开始渲染。
   * @param {object} options 覆盖 config.json 的参数
   * @param {{onProgress?:Function,onPhase?:Function}} handlers
   * @returns {Promise<{file:string,url:string,downloadUrl:string,bytes:number,frames:number,seconds:number,cancelled:boolean}>}
   */
  function start(options, handlers) {
    const onProgress = (handlers && handlers.onProgress) || null;
    const onPhase = (handlers && handlers.onPhase) || null;

    let jobId = null;
    let settled = false;
    let es = null;
    const startedAt = Date.now();

    const promise = (async () => {
      const res = await fetch(`${base}/api/render`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(options || {}),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
      jobId = j.jobId;

      return await new Promise((resolve, reject) => {
        const finish = (fn) => {
          if (settled) return;
          settled = true;
          try { es && es.close(); } catch {}
          fn();
        };

        es = new EventSource(urlFor(jobId, '/events'));

        es.onmessage = (ev) => {
          let msg;
          try { msg = JSON.parse(ev.data); } catch { return; }
          const t = msg.type;

          if (t === 'progress' || t === 'ready' || t === 'phase') {
            const percent = typeof msg.percent === 'number' ? msg.percent : 0;
            const elapsed = Date.now() - startedAt;
            const info = {
              phase: msg.phase || 'rendering',
              percent,
              frame: msg.frame || 0,
              seconds: msg.seconds || 0,
              beat: msg.beat ?? null,
              from: msg.from ?? null,
              endBeat: msg.endBeat ?? null,
              combo: msg.combo ?? 0,
              fps: msg.fps || 0,
              elapsedMs: elapsed,
              etaMs: percent > 0.02 ? Math.round((elapsed / percent) * (1 - percent)) : null,
            };
            if (t === 'phase' && onPhase) { try { onPhase(info); } catch {} }
            if (onProgress) { try { onProgress(info); } catch {} }
          } else if (t === 'done') {
            finish(() =>
              resolve({
                file: msg.file,
                url: urlFor(jobId, '/file'),
                downloadUrl: urlFor(jobId, '/file') + '?download=1',
                bytes: msg.bytes || 0,
                frames: msg.frames || 0,
                seconds: msg.seconds || 0,
                cancelled: Boolean(msg.cancelled),
              })
            );
          } else if (t === 'preview') {
            finish(() =>
              resolve({
                file: msg.file,
                url: urlFor(jobId, '/file'),
                downloadUrl: urlFor(jobId, '/file') + '?download=1',
                preview: true,
              })
            );
          } else if (t === 'error') {
            finish(() => reject(new Error(msg.message || '渲染失败')));
          } else if (t === 'end') {
            // 兜底：没收到 done 就按任务状态收尾
            if (settled) return;
            fetch(urlFor(jobId), { cache: 'no-store' })
              .then((r) => r.json())
              .then((s) => {
                const job = s.job || {};
                if (job.status === 'error') finish(() => reject(new Error(job.error || '渲染失败')));
                else if (job.result && job.result.file) {
                  finish(() =>
                    resolve({
                      file: job.result.file,
                      url: urlFor(jobId, '/file'),
                      downloadUrl: urlFor(jobId, '/file') + '?download=1',
                      bytes: job.result.bytes || 0,
                      frames: job.result.frames || 0,
                      seconds: job.result.seconds || 0,
                      cancelled: Boolean(job.result.cancelled),
                    })
                  );
                } else finish(() => reject(new Error('任务结束但没有结果')));
              })
              .catch((e) => finish(() => reject(e)));
          }
        };

        es.onerror = () => {
          if (settled) return;
          if (es && es.readyState === EventSource.CLOSED) {
            finish(() => reject(new Error('与本地渲染服务的连接中断（bridge 是否还在运行？）')));
          }
        };
      });
    })();

    promise.cancel = () => {
      if (!jobId || settled) return;
      fetch(urlFor(jobId, '/cancel'), { method: 'POST' }).catch(() => {});
    };

    return promise;
  }

  /** 只渲染第一帧，返回 { url } 可直接给 <img src>。 */
  function preview(options, handlers) {
    return start(Object.assign({}, options || {}, { preview: true }), handlers);
  }

  global.RecorderBridge = { base, start, preview, health, config };
})(window);
