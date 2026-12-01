// Zero-Permission Local Preview Glasses Viewport Recorder & Screenshot Engine
// Works inside embedded webviews (Antigravity browser pane) as well as Chrome/Edge
// without requiring getDisplayMedia screen-sharing permissions.
// Renders #app DOM via SVG <foreignObject> (with inlined CSS & data-URI images)
// plus live 30fps compositing of all inner <canvas> layers (bridgeConsole, cutscenes, gazeCanvas)
// at crisp 2x resolution (960x704 landscape / 720x960 portrait), saving directly to F:\Github\AGnet\output.

const appEl = document.querySelector('#app');
const wrapEl = document.querySelector('.preview-wrap');
const recordBtn = document.querySelector('#capture-record-btn');
const snapBtn = document.querySelector('#capture-snap-btn');
const cleanBtn = document.querySelector('#capture-clean-btn');
const statusEl = document.querySelector('#capture-status');

const imgDataUrlCache = new Map();
const xmlSerializer = new XMLSerializer();

const PRELOAD_ASSETS = [
  '/assets/hud/cockpit-frame.png',
  '/assets/hud/starfield-disc-inner.png',
  '/assets/hud/starfield-disc-outer.png',
  '/assets/icons/iso-population.png',
  '/assets/icons/iso-energy.png',
  '/assets/icons/iso-alloy.png',
  '/assets/icons/iso-ships.png',
  '/assets/icons/iso-mail.png',
  '/assets/icons/iso-star.png',
  '/assets/icons/iso-planet-owned.png',
  '/assets/icons/iso-planet-unowned.png',
  '/assets/icons/iso-planet-ring.png',
  '/assets/icons/iso-planet-prism.png',
  '/assets/tutorial/slide-01.png',
  '/assets/tutorial/slide-02.png',
  '/assets/tutorial/slide-03.png',
  '/assets/tutorial/slide-04.png',
  '/assets/tutorial/slide-05.png',
  '/assets/tutorial/slide-06.png',
  '/assets/tutorial/slide-07.png',
];

let preloadPromise = null;

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function preloadAssetsToCache() {
  if (preloadPromise) return preloadPromise;
  preloadPromise = Promise.all(
    PRELOAD_ASSETS.map(async (assetPath) => {
      try {
        const absUrl = new URL(assetPath, window.location.origin).href;
        if (imgDataUrlCache.has(assetPath) && imgDataUrlCache.has(absUrl)) return;
        const res = await fetch(assetPath, { cache: 'force-cache' });
        if (!res.ok) return;
        const dataUrl = await blobToDataUrl(await res.blob());
        if (dataUrl) {
          imgDataUrlCache.set(assetPath, dataUrl);
          imgDataUrlCache.set(absUrl, dataUrl);
        }
      } catch {
        // ignore missing optional asset
      }
    }),
  );
  return preloadPromise;
}

const state = {
  cssText: '',
  cssReadyPromise: null,
  recording: false,
  busy: false,
  canvas: null,
  ctx: null,
  recorder: null,
  chunks: [],
  rafId: 0,
  timerId: 0,
  startedAt: 0,
  mimeType: '',
  ext: 'mp4',
  outputDir: 'F:\\Github\\AGnet\\output',
  domDirty: true,
  domRendering: false,
  domImage: null,
  lastDomRenderAt: 0,
  observer: null,
};

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatStamp(date = new Date()) {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-` +
    `${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
  );
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  return `${pad2(Math.floor(totalSec / 60))}:${pad2(totalSec % 60)}`;
}

function setStatus(text, isError = false) {
  if (!statusEl) return;
  statusEl.textContent = text;
  statusEl.classList.toggle('capture-status-error', Boolean(isError));
}

function pickRecorderFormat() {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mimeType: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const candidate of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(candidate.mimeType)) {
        return candidate;
      }
    } catch {
      // ignore
    }
  }
  return { mimeType: '', ext: 'webm' };
}

async function ensureCssLoaded() {
  if (state.cssText) return state.cssText;
  if (!state.cssReadyPromise) {
    state.cssReadyPromise = (async () => {
      const parts = [];
      for (const href of ['../styles/app.css', './preview.css']) {
        try {
          const res = await fetch(href, { cache: 'no-store' });
          if (res.ok) {
            parts.push(await res.text());
          }
        } catch {
          // ignore
        }
      }
      // Ensure foreignObject root fills exact viewport with no outer border/shadow
      // and disable CSS entry animations so elements never freeze at t=0 (opacity: 0.2)
      parts.push(`
        html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000000; overflow: hidden; }
        .preview-wrap { margin: 0; padding: 0; gap: 0; }
        .preview-wrap .app-shell { outline: none !important; border-radius: 0 !important; box-shadow: none !important; }
        .preview-wrap .app-shell, .preview-wrap .app-shell * { animation: none !important; transition: none !important; }
      `);
      state.cssText = parts.join('\n').replace(/\]\]>/g, ']]&gt;');
      return state.cssText;
    })();
  }
  return state.cssReadyPromise;
}

function imageToDataUrlSync(imgEl) {
  const attrSrc = imgEl.getAttribute('src') || '';
  const currentSrc = imgEl.currentSrc || '';
  const absSrc = attrSrc ? new URL(attrSrc, window.location.origin).href : '';

  for (const candidate of [currentSrc, attrSrc, absSrc]) {
    if (!candidate) continue;
    if (candidate.startsWith('data:')) return candidate;
    if (imgDataUrlCache.has(candidate)) return imgDataUrlCache.get(candidate);
  }

  const key = currentSrc || absSrc || attrSrc;
  if (!key) return '';
  if (!imgEl.complete || !imgEl.naturalWidth || !imgEl.naturalHeight) return '';
  try {
    const tmp = document.createElement('canvas');
    tmp.width = imgEl.naturalWidth;
    tmp.height = imgEl.naturalHeight;
    const tctx = tmp.getContext('2d');
    if (!tctx) return '';
    tctx.drawImage(imgEl, 0, 0);
    const dataUrl = tmp.toDataURL('image/png');
    imgDataUrlCache.set(key, dataUrl);
    if (attrSrc) imgDataUrlCache.set(attrSrc, dataUrl);
    if (absSrc) imgDataUrlCache.set(absSrc, dataUrl);
    return dataUrl;
  } catch {
    return '';
  }
}

function getAppLogicalSize() {
  const w = Math.max(1, Math.round(appEl.offsetWidth || 480));
  const h = Math.max(1, Math.round(appEl.offsetHeight || 352));
  return { width: w, height: h };
}

function buildDomSvgDataUrl(cssText) {
  const { width, height } = getAppLogicalSize();
  const wrapper = document.createElement('div');
  wrapper.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  wrapper.className = wrapEl ? wrapEl.className : 'preview-wrap';
  wrapper.style.width = `${width}px`;
  wrapper.style.height = `${height}px`;
  wrapper.style.margin = '0';
  wrapper.style.padding = '0';

  const clone = appEl.cloneNode(true);
  clone.style.width = `${width}px`;
  clone.style.height = `${height}px`;
  clone.style.outline = 'none';
  clone.style.borderRadius = '0';
  clone.style.boxShadow = 'none';

  // Sync live scroll position on .viewport if scrolled
  const liveViewport = appEl.querySelector('#viewport');
  const cloneViewport = clone.querySelector('#viewport');
  if (liveViewport && cloneViewport && liveViewport.scrollTop > 0) {
    cloneViewport.style.overflow = 'hidden';
    const firstChild = cloneViewport.firstElementChild;
    if (firstChild) {
      firstChild.style.transform = `translateY(-${liveViewport.scrollTop}px)`;
    }
  }

  // Inline all same-origin <img> sources as data URLs so SVG stays completely self-contained
  const liveImgs = appEl.querySelectorAll('img');
  const cloneImgs = clone.querySelectorAll('img');
  for (let i = 0; i < cloneImgs.length; i += 1) {
    const liveImg = liveImgs[i];
    const cloneImg = cloneImgs[i];
    const dataUrl = liveImg ? imageToDataUrlSync(liveImg) : '';
    if (dataUrl) {
      cloneImg.setAttribute('src', dataUrl);
    } else {
      cloneImg.style.visibility = 'hidden';
      cloneImg.removeAttribute('src');
    }
  }

  // Hide <canvas> placeholders in the DOM snapshot; live canvases are composited directly at 30fps
  const cloneCanvases = clone.querySelectorAll('canvas');
  for (const c of cloneCanvases) {
    c.style.visibility = 'hidden';
  }

  wrapper.appendChild(clone);
  const serializedHtml = xmlSerializer.serializeToString(wrapper);

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<style><![CDATA[${cssText}]]></style>` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">${serializedHtml}</foreignObject>` +
    `</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function loadSvgImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'sync';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = dataUrl;
  });
}

async function refreshDomLayer(force = false) {
  if (!force && (state.domRendering || !state.domDirty)) return;
  const now = performance.now();
  if (!force && now - state.lastDomRenderAt < 80) return;

  state.domRendering = true;
  state.domDirty = false;
  state.lastDomRenderAt = now;
  try {
    const cssText = await ensureCssLoaded();
    const dataUrl = buildDomSvgDataUrl(cssText);
    const img = await loadSvgImage(dataUrl);
    state.domImage = img;
  } catch {
    // Keep previous valid DOM frame if an intermediate transition fails
  } finally {
    state.domRendering = false;
  }
}

function compositeFrame(ctx, canvas) {
  if (!ctx || !canvas) return;
  const { width: logicalW, height: logicalH } = getAppLogicalSize();
  const scaleX = canvas.width / logicalW;
  const scaleY = canvas.height / logicalH;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // 1. Base DOM + HUD layer
  if (state.domImage) {
    ctx.drawImage(state.domImage, 0, 0, canvas.width, canvas.height);
  }

  // 2. Live inner canvases (3D bridgeConsoleCanvas, travelCanvas, battleCanvas) then top gazeCanvas
  const appRect = appEl.getBoundingClientRect();
  const canvases = Array.from(appEl.querySelectorAll('canvas'));
  const gazeCanvas = appEl.querySelector('#gazeCanvas');

  const drawLiveCanvas = (c) => {
    if (!c || c.width === 0 || c.height === 0) return;
    const style = window.getComputedStyle(c);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
      return;
    }
    const rect = c.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dx = (rect.left - appRect.left) * scaleX;
    const dy = (rect.top - appRect.top) * scaleY;
    const dw = rect.width * scaleX;
    const dh = rect.height * scaleY;
    ctx.drawImage(c, 0, 0, c.width, c.height, dx, dy, dw, dh);
  };

  for (const c of canvases) {
    if (c !== gazeCanvas) {
      drawLiveCanvas(c);
    }
  }
  if (gazeCanvas) {
    drawLiveCanvas(gazeCanvas);
  }
}

function createOutputCanvas() {
  const { width, height } = getAppLogicalSize();
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
  }
  return { canvas, ctx };
}

function startDomObserver() {
  if (state.observer) return;
  state.observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.target && m.target.id === 'gazeCanvas') continue;
      state.domDirty = true;
      break;
    }
  });
  state.observer.observe(appEl, {
    childList: true,
    subtree: true,
    attributes: true,
    characterData: true,
  });
}

function stopDomObserver() {
  if (state.observer) {
    state.observer.disconnect();
    state.observer = null;
  }
}

async function uploadCapture(filename, blob) {
  const response = await fetch(`/__capture/save?name=${encodeURIComponent(filename)}`, {
    method: 'POST',
    headers: {
      'Content-Type': blob.type || 'application/octet-stream',
    },
    body: blob,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) {
    throw new Error(data.error || `HTTP ${response.status}`);
  }
  return data;
}

function cleanupRecordingState() {
  if (state.rafId) {
    cancelAnimationFrame(state.rafId);
    state.rafId = 0;
  }
  if (state.timerId) {
    clearInterval(state.timerId);
    state.timerId = 0;
  }
  stopDomObserver();
  state.canvas = null;
  state.ctx = null;
  state.recorder = null;
  state.chunks = [];
  state.recording = false;
  if (recordBtn) {
    recordBtn.textContent = '开始录制视口';
    recordBtn.classList.remove('capture-btn-active');
  }
}

async function startRecording() {
  if (state.busy || state.recording) return;
  if (typeof MediaRecorder === 'undefined') {
    setStatus('当前浏览器不支持 MediaRecorder 视频编码。', true);
    return;
  }

  state.busy = true;
  setStatus('正在初始化内置视口录制画布…');
  try {
    await Promise.all([ensureCssLoaded(), preloadAssetsToCache()]);
    const { canvas, ctx } = createOutputCanvas();
    const { mimeType, ext } = pickRecorderFormat();

    state.canvas = canvas;
    state.ctx = ctx;
    state.mimeType = mimeType;
    state.ext = ext;
    state.chunks = [];
    state.domDirty = true;

    await refreshDomLayer(true);
    compositeFrame(ctx, canvas);
    startDomObserver();

    const stream = canvas.captureStream(30);
    const recorderOptions = mimeType
      ? { mimeType, videoBitsPerSecond: 4_000_000 }
      : { videoBitsPerSecond: 4_000_000 };
    const recorder = new MediaRecorder(stream, recorderOptions);
    state.recorder = recorder;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        state.chunks.push(event.data);
      }
    };

    recorder.onstop = async () => {
      const chunksCopy = state.chunks.slice();
      const finalMime = state.mimeType || 'video/webm';
      const finalExt = state.ext || 'webm';
      cleanupRecordingState();

      if (!chunksCopy.length) {
        setStatus('未录到有效视频帧，已取消保存。', true);
        return;
      }

      const blob = new Blob(chunksCopy, { type: finalMime });
      const filename = `英仙座远航-录屏-${formatStamp()}.${finalExt}`;
      setStatus(`正在保存到 ${state.outputDir}\\${filename} …`);
      try {
        const result = await uploadCapture(filename, blob);
        const kb = Math.max(1, Math.round((result.bytes || blob.size) / 1024));
        setStatus(`已保存视频：${result.filename}（${kb} KB）→ ${state.outputDir}`);
      } catch (err) {
        setStatus(`保存失败：${err.message}`, true);
      }
    };

    state.recording = true;
    state.startedAt = Date.now();
    recorder.start(250);

    const loop = () => {
      if (!state.recording) return;
      if (state.domDirty && !state.domRendering) {
        refreshDomLayer(false);
      }
      compositeFrame(state.ctx, state.canvas);
      state.rafId = requestAnimationFrame(loop);
    };
    state.rafId = requestAnimationFrame(loop);

    if (recordBtn) {
      recordBtn.textContent = '停止并保存视频';
      recordBtn.classList.add('capture-btn-active');
    }

    const updateTimer = () => {
      if (!state.recording) return;
      const elapsed = formatDuration(Date.now() - state.startedAt);
      setStatus(`录制中 ${elapsed} · 纯净眼镜视口 (${canvas.width}×${canvas.height} ${ext.toUpperCase()})`);
    };
    updateTimer();
    state.timerId = setInterval(updateTimer, 500);
  } catch (err) {
    cleanupRecordingState();
    setStatus(`无法启动录制：${err.message || err}`, true);
  } finally {
    state.busy = false;
  }
}

function stopRecording() {
  if (!state.recording || !state.recorder) return;
  state.recording = false;
  if (state.rafId) {
    cancelAnimationFrame(state.rafId);
    state.rafId = 0;
  }
  if (state.timerId) {
    clearInterval(state.timerId);
    state.timerId = 0;
  }
  try {
    if (state.recorder.state !== 'inactive') {
      state.recorder.stop();
    }
  } catch {
    cleanupRecordingState();
  }
}

async function captureScreenshot() {
  if (state.busy) return;
  state.busy = true;
  try {
    await Promise.all([ensureCssLoaded(), preloadAssetsToCache()]);
    await refreshDomLayer(true);

    const canvas = state.canvas || createOutputCanvas().canvas;
    const ctx = state.ctx || canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    }
    compositeFrame(ctx, canvas);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG 编码失败');

    const filename = `英仙座远航-截图-${formatStamp()}.png`;
    const result = await uploadCapture(filename, blob);
    const kb = Math.max(1, Math.round((result.bytes || blob.size) / 1024));
    const suffix = state.recording ? '（录屏继续中）' : '';
    setStatus(`已保存截图：${result.filename}（${kb} KB）→ ${state.outputDir}${suffix}`);
  } catch (err) {
    setStatus(`截图失败：${err.message || err}`, true);
  } finally {
    state.busy = false;
  }
}

function setCleanMode(enabled) {
  if (!wrapEl) return;
  wrapEl.classList.toggle('record-clean', Boolean(enabled));
  if (cleanBtn) {
    cleanBtn.textContent = enabled ? '恢复完整面板' : '纯净录制视图';
  }
}

function init() {
  if (!appEl || !recordBtn) return;

  const params = new URLSearchParams(window.location.search);
  if (params.get('record') === '1') {
    setCleanMode(true);
  }

  ensureCssLoaded().catch(() => {});
  preloadAssetsToCache().catch(() => {});
  appEl.addEventListener('load', () => {
    state.domDirty = true;
  }, true);

  fetch('/__capture/status')
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data && data.ok && data.outputDir) {
        state.outputDir = data.outputDir;
        const { ext } = pickRecorderFormat();
        setStatus(`直存目录：${state.outputDir}（内置直采 · ${ext.toUpperCase()}）`);
      }
    })
    .catch(() => {
      setStatus('未检测到本地保存接口，请通过 npm run preview 启动服务。', true);
    });

  recordBtn.addEventListener('click', () => {
    if (state.recording) {
      stopRecording();
    } else {
      startRecording();
    }
  });

  if (snapBtn) {
    snapBtn.addEventListener('click', () => {
      captureScreenshot();
    });
  }

  if (cleanBtn) {
    cleanBtn.addEventListener('click', () => {
      const next = !wrapEl.classList.contains('record-clean');
      setCleanMode(next);
    });
  }
}

init();
