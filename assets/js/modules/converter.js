/**
 * Core Image Lab Converter Module
 * Handles queue state, thumbnail generation, canvas bounds/teardown,
 * Web Worker orchestration, target-KB search, PDF/ZIP/TIFF/ICO/SVG/HEIC, and UI bindings.
 */
import {
  getLang,
  i18nStrings,
  formatFilesSelected,
  formatFilesProcessed,
  formatPageCount,
  formatTiffMultiPageNotice,
  fmtBytes,
} from './i18n.js?v=20261219';
import { loadVendorScript } from './vendor-loader.js?v=20261219';
import { createCropPreview, computePresetCropRect } from './crop-preview.js?v=20261219';
import { createWatermarkPreview, drawWatermarkOnContext } from './watermark-preview.js?v=20261219';

const ASSET_VER = '20261219';
const MAX_DIM = 8192;
const MAX_PIXELS = 16777216;
const DOWNLOAD_REVOKE_MS = 30000;

const LOSSY_MIMES = new Set(['image/jpeg', 'image/webp', 'image/avif']);
const QUALITY_DEFAULTS = {
  'image/jpeg': 92,
  'image/webp': 88,
  'image/avif': 80,
};

const PLACEHOLDER_THUMB_SVG =
  `<svg class="thumb-placeholder-svg" aria-hidden="true" width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">` +
  `<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>` +
  `<circle cx="8.5" cy="8.5" r="1.5"/>` +
  `<polyline points="21 15 16 10 5 21"/>` +
  `</svg>`;

const PLACEHOLDER_THUMB_DATA_URI =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>'
  );

export function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const span = document.createElement('span');
  span.textContent = message;
  el.appendChild(span);
  container.appendChild(el);
  setTimeout(() => {
    el.style.animation = 'toastFadeOut 0.3s forwards';
    setTimeout(() => el.remove(), 300);
  }, 3000);
}

export function clampCanvasDimensions(w, h) {
  let targetW = Math.max(1, Math.floor(w));
  let targetH = Math.max(1, Math.floor(h));
  let downscaled = false;

  if (targetW > MAX_DIM || targetH > MAX_DIM || targetW * targetH > MAX_PIXELS) {
    const ratio = Math.min(
      MAX_DIM / targetW,
      MAX_DIM / targetH,
      Math.sqrt(MAX_PIXELS / (targetW * targetH))
    );
    targetW = Math.max(1, Math.floor(targetW * ratio));
    targetH = Math.max(1, Math.floor(targetH * ratio));
    while (targetW * targetH > MAX_PIXELS && targetW > 1 && targetH > 1) {
      if (targetW >= targetH) targetW -= 1;
      else targetH -= 1;
    }
    downscaled = true;
  }

  return { width: targetW, height: targetH, downscaled };
}

function parseCssLengthToPx(raw) {
  if (!raw) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s) return null;
  if (s.endsWith('%') || s.endsWith('vw') || s.endsWith('vh') || s.endsWith('vmin') || s.endsWith('vmax')) {
    return null;
  }
  const match = s.match(/^([+-]?\d*\.?\d+(?:e[+-]?\d+)?)\s*(px|pt|pc|cm|mm|in|em|rem)?$/);
  if (!match) return null;
  const val = parseFloat(match[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = match[2] || 'px';
  switch (unit) {
    case 'px':
      return val;
    case 'in':
      return val * 96;
    case 'pt':
      return val * (96 / 72);
    case 'pc':
      return val * 16;
    case 'cm':
      return val * (96 / 2.54);
    case 'mm':
      return val * (96 / 25.4);
    case 'em':
    case 'rem':
      return val * 16;
    default:
      return val;
  }
}

export async function normalizeSvgFile(file) {
  try {
    const svgText = await file.text();
    const parser = new DOMParser();
    const svgDoc = parser.parseFromString(svgText, 'image/svg+xml');
    const svgEl = svgDoc.querySelector('svg');
    if (!svgEl) return file;

    const widthAttr = (svgEl.getAttribute('width') || '').trim();
    const heightAttr = (svgEl.getAttribute('height') || '').trim();
    let wPx = parseCssLengthToPx(widthAttr);
    let hPx = parseCssLengthToPx(heightAttr);

    const vb = svgEl.getAttribute('viewBox');
    let vbW = 0;
    let vbH = 0;
    let hasValidVb = false;
    if (vb) {
      const parts = vb.trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3]) && parts[2] > 0 && parts[3] > 0) {
        vbW = parts[2];
        vbH = parts[3];
        hasValidVb = true;
      }
    }

    const hadExplicitW = wPx !== null;
    const hadExplicitH = hPx !== null;

    if (hadExplicitW && !hadExplicitH && hasValidVb) {
      hPx = wPx * (vbH / vbW);
    } else if (hadExplicitH && !hadExplicitW && hasValidVb) {
      wPx = hPx * (vbW / vbH);
    } else if (!hadExplicitW && !hadExplicitH && hasValidVb) {
      const maxVb = Math.max(vbW, vbH);
      const scale = maxVb < 512 ? 512 / maxVb : 1;
      wPx = vbW * scale;
      hPx = vbH * scale;
    }

    if (wPx && hPx && wPx > 0 && hPx > 0) {
      svgEl.setAttribute('width', String(Math.max(1, Math.round(wPx))));
      svgEl.setAttribute('height', String(Math.max(1, Math.round(hPx))));
      const serializer = new XMLSerializer();
      const fixedSvg = serializer.serializeToString(svgDoc);
      return new File([fixedSvg], file.name, { type: 'image/svg+xml' });
    }
  } catch (err) {
    console.warn('SVG dimension normalization bypassed:', err);
  }
  return file;
}

function scrollIntoViewIfNeeded(el, margin = 24) {
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const viewH = window.innerHeight || document.documentElement.clientHeight;
  const headerOffset = 80;
  if (rect.top < headerOffset) {
    window.scrollBy({ top: rect.top - headerOffset - margin, behavior: 'smooth' });
  } else if (rect.bottom > viewH - margin) {
    window.scrollBy({ top: rect.bottom - viewH + margin, behavior: 'smooth' });
  }
}

export function initConverter() {
  const dropZone = document.getElementById('dropZone');
  const fileInput = document.getElementById('fileInput');
  const fileGallery = document.getElementById('fileGallery');
  const convertBtn = document.getElementById('convertBtn');
  const convertBtnText = document.getElementById('convertBtnText');
  const resultCard = document.getElementById('resultCard');
  const downloadBtn = document.getElementById('downloadBtn');
  const copyBtn = document.getElementById('copyBtn');
  const downloadText = document.getElementById('downloadText');

  if (!dropZone || !convertBtn) return;
  if (dropZone.dataset.converterInit === '1') return;
  dropZone.dataset.converterInit = '1';

  let canvas = document.getElementById('canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'canvas';
    canvas.style.display = 'none';
    document.body.appendChild(canvas);
  }

  const lang = getLang();
  const t = i18nStrings[lang] || i18nStrings.en;
  const mode = document.body.dataset.mode || 'convert';
  const isCompression = mode === 'compress' || document.body.dataset.compressMode === 'true';

  const domConvertLabel = convertBtnText ? convertBtnText.textContent.trim() : '';
  const initialConvertLabel = isCompression
    ? domConvertLabel || t.compressImages
    : mode === 'pdf'
      ? t.compilePdf || domConvertLabel || 'Compile PDF'
      : domConvertLabel || t.convertImages;

  // Resolve selectedMime BEFORE setupReverseToolCapsule()
  let selectedMime =
    document.body.dataset.targetMime ||
    document.querySelector('.format-tabs .tab.active')?.getAttribute('data-target') ||
    'image/jpeg';

  if (mode === 'pdf' || selectedMime === 'application/pdf') {
    selectedMime = 'image/jpeg';
  }

  // Track download object URLs for safe deferred revocation
  const activeDownloadUrls = new Set();
  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    activeDownloadUrls.add(url);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => {
      if (activeDownloadUrls.has(url)) {
        URL.revokeObjectURL(url);
        activeDownloadUrls.delete(url);
      }
    }, DOWNLOAD_REVOKE_MS);
  }

  window.addEventListener('pagehide', () => {
    activeDownloadUrls.forEach((url) => URL.revokeObjectURL(url));
    activeDownloadUrls.clear();
  });

  // ── Web Worker Manager ─────────────────────────
  let worker = null;
  let workerReqSeq = 0;
  const pendingWorkerJobs = new Map();

  function rejectAllWorkerJobs(err) {
    pendingWorkerJobs.forEach((job) => {
      try {
        job.reject(err);
      } catch {}
    });
    pendingWorkerJobs.clear();
  }

  function terminateAndRespawnWorker() {
    if (worker) {
      rejectAllWorkerJobs(new DOMException('Cancelled', 'AbortError'));
      try {
        worker.terminate();
      } catch {}
      worker = null;
    }
  }

  function getWorker() {
    if (worker) return worker;
    if (typeof Worker === 'undefined') return null;
    worker = new Worker(`/assets/js/workers/image-worker.js?v=${ASSET_VER}`);
    worker.onmessage = (ev) => {
      const data = ev.data || {};
      const job = pendingWorkerJobs.get(data.id);
      if (!job) return;
      if (data.type === 'PROGRESS') {
        if (typeof job.onProgress === 'function') {
          job.onProgress(data.percent);
        }
        return;
      }
      pendingWorkerJobs.delete(data.id);
      if (typeof job.cleanupAbort === 'function') job.cleanupAbort();
      if (data.ok) {
        job.resolve(data.result);
      } else {
        job.reject(new Error(data.error || 'Worker task failed'));
      }
    };
    worker.onerror = (err) => {
      console.warn('Worker error:', err);
      rejectAllWorkerJobs(new Error('Image worker encountered an error'));
      try {
        worker.terminate();
      } catch {}
      worker = null;
    };
    return worker;
  }

  function runWorkerTask(type, payload, transferables = [], { signal, onProgress } = {}) {
    if (signal && signal.aborted) {
      return Promise.reject(new DOMException('Cancelled', 'AbortError'));
    }
    const w = getWorker();
    if (!w) {
      return Promise.reject(new Error('WORKER_UNSUPPORTED'));
    }
    const id = `req_${++workerReqSeq}`;
    return new Promise((resolve, reject) => {
      let cleanupAbort = null;
      if (signal) {
        const onAbort = () => {
          if (pendingWorkerJobs.has(id)) {
            pendingWorkerJobs.delete(id);
            reject(new DOMException('Cancelled', 'AbortError'));
          }
          terminateAndRespawnWorker();
        };
        signal.addEventListener('abort', onAbort, { once: true });
        cleanupAbort = () => signal.removeEventListener('abort', onAbort);
      }
      pendingWorkerJobs.set(id, { resolve, reject, onProgress, cleanupAbort });
      try {
        w.postMessage({ id, type, payload }, transferables);
      } catch (postErr) {
        pendingWorkerJobs.delete(id);
        if (cleanupAbort) cleanupAbort();
        reject(postErr);
      }
    });
  }

  // ── Dropzone Setup ─────────────────────────────
  const dropZoneH2 = dropZone.querySelector('h2');
  let defaultDropText = dropZoneH2 ? dropZoneH2.textContent : 'Drop images here';

  if (document.body.hasAttribute('data-target-size')) {
    const targetSizeVal = document.body.getAttribute('data-target-size');
    const template = t.dropZoneCompressSize || 'Drop bloated images here (Compress under {size}KB)';
    defaultDropText = template.replace('{size}', targetSizeVal);
    if (dropZoneH2) {
      dropZoneH2.textContent = defaultDropText;
    }
  }

  if (!dropZone.getAttribute('role')) dropZone.setAttribute('role', 'button');
  if (!dropZone.hasAttribute('tabindex')) dropZone.setAttribute('tabindex', '0');
  if (!dropZone.getAttribute('aria-label')) dropZone.setAttribute('aria-label', defaultDropText);

  dropZone.addEventListener('keydown', (e) => {
    if (e.target !== dropZone) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (fileInput) fileInput.click();
    }
  });

  dropZone.addEventListener('click', (e) => {
    if (e.target.closest('button, a, input, select')) return;
    if (fileInput) fileInput.click();
  });

  const btnLocal = document.getElementById('btnLocal');
  if (btnLocal) {
    btnLocal.addEventListener('click', (e) => {
      e.stopPropagation();
      if (fileInput) fileInput.click();
    });
  }

  // ── Progress & Cancel Controls ─────────────────
  const progressContainer = document.getElementById('progressContainer');
  const progressFill = document.getElementById('progressFill');
  if (progressContainer) {
    if (!progressContainer.getAttribute('role')) progressContainer.setAttribute('role', 'progressbar');
    progressContainer.setAttribute('aria-valuemin', '0');
    progressContainer.setAttribute('aria-valuemax', '100');
    progressContainer.setAttribute('aria-valuenow', '0');
  }

  let progressLabel = document.getElementById('progressLabel');
  if (!progressLabel && progressContainer) {
    progressLabel = document.createElement('div');
    progressLabel.id = 'progressLabel';
    progressLabel.className = 'progress-label';
    progressLabel.setAttribute('role', 'status');
    progressLabel.setAttribute('aria-live', 'polite');
    progressLabel.hidden = true;
    progressContainer.insertAdjacentElement('afterend', progressLabel);
  }

  let cancelBtn = document.getElementById('cancelBtn');
  if (!cancelBtn) {
    cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.id = 'cancelBtn';
    cancelBtn.className = 'btn-cancel';
    cancelBtn.hidden = true;
    cancelBtn.textContent = t.cancel || 'Cancel';

    let actionRow = convertBtn.closest('.convert-action-row');
    if (!actionRow && convertBtn.parentNode) {
      actionRow = document.createElement('div');
      actionRow.className = 'convert-action-row';
      convertBtn.parentNode.insertBefore(actionRow, convertBtn);
      actionRow.appendChild(convertBtn);
    }
    if (actionRow) {
      actionRow.appendChild(cancelBtn);
    }
  } else if (!cancelBtn.textContent.trim()) {
    cancelBtn.textContent = t.cancel || 'Cancel';
  }

  function setProgress(percent, labelText = null) {
    const pct = Math.max(0, Math.min(100, Math.round(percent)));
    if (progressFill) progressFill.style.width = `${pct}%`;
    if (progressContainer) progressContainer.setAttribute('aria-valuenow', String(pct));
    if (progressLabel && labelText !== null) {
      progressLabel.textContent = labelText;
      progressLabel.hidden = !labelText;
    }
  }

  // ── Runtime i18n for Result Header & Copy Button ─
  const resultHeader = document.querySelector('.result-header');
  if (resultHeader) {
    const svgIcon = resultHeader.querySelector('svg');
    let textSpan = resultHeader.querySelector('.result-header-text');
    if (!textSpan) {
      textSpan = document.createElement('span');
      textSpan.className = 'result-header-text';
      resultHeader.textContent = '';
      if (svgIcon) {
        resultHeader.appendChild(svgIcon);
        resultHeader.appendChild(document.createTextNode(' '));
      }
      resultHeader.appendChild(textSpan);
    }
    textSpan.textContent = t.success;
  }

  const trustBadge = document.querySelector('.trust-badge');
  if (trustBadge && t.trustText) {
    const svgIcon = trustBadge.querySelector('svg');
    if (svgIcon) {
      trustBadge.textContent = '';
      trustBadge.appendChild(svgIcon);
      trustBadge.appendChild(document.createTextNode(' ' + t.trustText));
    }
  }

  if (copyBtn) {
    copyBtn.setAttribute('aria-label', t.copyToClipboard);
    copyBtn.setAttribute('title', t.copyToClipboard);
  }

  // ── Queue & State ──────────────────────────────
  // Each queued item: { id, file, processing, thumbUrl, results: Array<{ name, blob, size, width?, height? }> | null, error: boolean }
  let queuedFiles = [];
  let convertedFiles = [];
  let activeAbortController = null;
  let activeNaturalW = 0;
  let activeNaturalH = 0;
  let userModifiedQuality = false;

  // ── Before/After Cleanup ───────────────────────
  function clearBeforeAfterComparison() {
    const baContainer = document.getElementById('beforeAfterContainer');
    if (baContainer) {
      baContainer.querySelectorAll('img').forEach((img) => {
        if (img.src && img.src.startsWith('blob:')) {
          URL.revokeObjectURL(img.src);
        }
      });
      baContainer.remove();
    }
  }

  // ── Interactive Previews (Crop & Watermark) ────
  const cropPreview =
    mode === 'crop'
      ? createCropPreview({
          onCropChange: () => invalidateResults(),
        })
      : null;

  const watermarkPreview = mode === 'watermark' ? createWatermarkPreview() : null;

  function updateActivePreview() {
    const firstValid = queuedFiles.find((q) => q && q.file && !/\.(heic|heif|tiff?)$/i.test(q.file.name));
    if (cropPreview) {
      if (firstValid) cropPreview.setFile(firstValid.file);
      else cropPreview.clear();
    }
    if (watermarkPreview) {
      if (firstValid) watermarkPreview.setFile(firstValid.file);
      else watermarkPreview.clear();
    }
  }

  // ── Clear Button in Result Card ────────────────
  let clearBtn = document.getElementById('clearBtn');
  if (!clearBtn && resultCard) {
    clearBtn = document.createElement('button');
    clearBtn.id = 'clearBtn';
    clearBtn.type = 'button';
    clearBtn.className = 'btn-clear';
    clearBtn.innerHTML = `<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.5"/></svg>`;
    clearBtn.appendChild(document.createTextNode(' ' + t.convertMore));
    resultCard.appendChild(clearBtn);
  }
  if (clearBtn && clearBtn.dataset.clearBound !== '1') {
    clearBtn.dataset.clearBound = '1';
    clearBtn.addEventListener('click', () => resetConverterState());
  }

  function invalidateResults() {
    const hasResults = queuedFiles.some((q) => (q.results && q.results.length > 0) || q.error);
    if (hasResults) {
      queuedFiles.forEach((q) => {
        q.results = null;
        q.error = false;
      });
      convertedFiles = [];
      clearBeforeAfterComparison();
      if (resultCard) {
        resultCard.classList.remove('visible');
        resultCard.classList.remove('success-anim');
      }
      if (progressContainer) progressContainer.classList.remove('visible');
      setProgress(0, '');
      convertBtn.disabled = false;
      if (convertBtnText) convertBtnText.textContent = initialConvertLabel;
      renderGallery();
    }
  }

  function resetConverterState() {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
      terminateAndRespawnWorker();
    }
    queuedFiles.forEach((q) => {
      if (q.thumbUrl) URL.revokeObjectURL(q.thumbUrl);
    });
    queuedFiles = [];
    convertedFiles = [];
    activeNaturalW = 0;
    activeNaturalH = 0;

    if (fileInput) fileInput.value = '';
    clearBeforeAfterComparison();

    if (cropPreview) cropPreview.clear();
    if (watermarkPreview) watermarkPreview.clear();

    if (mode === 'resize') {
      const rf = document.getElementById('resizeFeedback');
      if (rf) {
        rf.style.display = 'none';
        rf.textContent = '';
      }
      document.querySelectorAll('.resize-preset-btn').forEach((b) => b.classList.remove('active'));
    }

    if (resultCard) {
      resultCard.classList.remove('visible');
      resultCard.classList.remove('success-anim');
    }
    if (progressContainer) progressContainer.classList.remove('visible');
    setProgress(0, '');
    if (cancelBtn) cancelBtn.hidden = true;
    convertBtn.disabled = false;
    if (convertBtnText) convertBtnText.textContent = initialConvertLabel;

    renderGallery();
    if (dropZone) {
      dropZone.classList.remove('has-files');
      scrollIntoViewIfNeeded(dropZone);
    }
  }

  // ── Custom Dropdown WITHOUT HTMLSelectElement.prototype Monkeypatch ──
  function setupCustomDropdown(selectId) {
    const nativeSelect = document.getElementById(selectId);
    if (!nativeSelect) return () => {};

    if (nativeSelect.closest('.custom-select-container')) {
      return () => {};
    }

    const container = document.createElement('div');
    container.className = 'custom-select-container tab';

    const trigger = document.createElement('button');
    trigger.className = 'custom-select-trigger';
    trigger.type = 'button';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');

    const labelSpan = document.createElement('span');
    labelSpan.className = 'custom-select-label';
    const placeholderOpt = nativeSelect.options[0];
    labelSpan.textContent = placeholderOpt ? placeholderOpt.textContent : 'More...';
    trigger.appendChild(labelSpan);
    trigger.insertAdjacentHTML(
      'beforeend',
      `<svg class="custom-select-arrow" aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`
    );
    container.appendChild(trigger);

    const menu = document.createElement('div');
    menu.className = 'custom-select-menu';
    menu.setAttribute('role', 'listbox');

    const options = Array.from(nativeSelect.options).filter((opt) => !opt.disabled && opt.value !== '');
    options.forEach((opt) => {
      const optDiv = document.createElement('div');
      optDiv.className = 'custom-select-option';
      optDiv.setAttribute('role', 'option');
      optDiv.setAttribute('tabindex', '-1');
      optDiv.setAttribute('data-value', opt.value);
      optDiv.textContent = opt.textContent;

      optDiv.addEventListener('click', (e) => {
        e.stopPropagation();
        container.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        nativeSelect.value = opt.value;
        nativeSelect.dispatchEvent(new Event('change', { bubbles: true }));
      });
      menu.appendChild(optDiv);
    });

    container.appendChild(menu);

    const syncCustomSelect = () => {
      const val = nativeSelect.value;
      if (!val) {
        labelSpan.textContent = placeholderOpt ? placeholderOpt.textContent : 'More...';
        menu.querySelectorAll('.custom-select-option').forEach((o) => o.classList.remove('selected'));
        container.classList.toggle('active', nativeSelect.classList.contains('active'));
      } else {
        const matchingOpt = menu.querySelector(`[data-value="${CSS.escape(val)}"]`);
        if (matchingOpt) {
          labelSpan.textContent = matchingOpt.textContent;
          menu.querySelectorAll('.custom-select-option').forEach((o) => o.classList.remove('selected'));
          matchingOpt.classList.add('selected');
          container.classList.add('active');
        }
      }
    };

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = container.classList.contains('open');
      document.querySelectorAll('.custom-select-container').forEach((c) => {
        if (c !== container) {
          c.classList.remove('open');
          const tr = c.querySelector('.custom-select-trigger');
          if (tr) tr.setAttribute('aria-expanded', 'false');
        }
      });
      container.classList.toggle('open', !isOpen);
      trigger.setAttribute('aria-expanded', String(!isOpen));
    });

    document.addEventListener('click', (e) => {
      if (!container.contains(e.target)) {
        container.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
      }
    });

    container.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        container.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.focus();
        return;
      }
      const isOpen = container.classList.contains('open');
      const optEls = Array.from(menu.querySelectorAll('.custom-select-option'));
      if (!optEls.length) return;
      const activeIdx = optEls.findIndex((o) => o.classList.contains('selected') || o === document.activeElement);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!isOpen) {
          container.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
        }
        const nextIdx = activeIdx === -1 ? 0 : (activeIdx + 1) % optEls.length;
        optEls[nextIdx].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!isOpen) {
          container.classList.add('open');
          trigger.setAttribute('aria-expanded', 'true');
        }
        const prevIdx = activeIdx === -1 ? optEls.length - 1 : (activeIdx - 1 + optEls.length) % optEls.length;
        optEls[prevIdx].focus();
      } else if ((e.key === 'Enter' || e.key === ' ') && isOpen && activeIdx !== -1) {
        e.preventDefault();
        optEls[activeIdx].click();
        trigger.focus();
      }
    });

    nativeSelect.addEventListener('change', syncCustomSelect);
    nativeSelect.parentNode.insertBefore(container, nativeSelect);
    nativeSelect.style.display = 'none';
    container.appendChild(nativeSelect);
    syncCustomSelect();

    return syncCustomSelect;
  }

  const syncMoreFormatsUI = setupCustomDropdown('moreFormatsSelect');

  // ── Reverse Tool Capsule (Idempotent) ──────────
  function setupReverseToolCapsule() {
    const formatTabsEl = document.getElementById('formatTabs');
    if (!formatTabsEl) return;
    if (document.getElementById('moreFormatsSelect')) return;
    if (formatTabsEl.classList.contains('reverse-capsule-bar') || formatTabsEl.querySelector('.btn-reverse-swap')) {
      return;
    }

    const pathname = window.location.pathname.replace(/\/+$/, '');
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length === 0) return;

    let langPrefix = '';
    let toolSlug = segments[0];
    if (['de', 'es', 'fr', 'zh', 'hi'].includes(segments[0])) {
      langPrefix = '/' + segments[0];
      toolSlug = segments[1] || '';
    }

    const reverseMap = {
      'jpg-to-png': { target: 'png-to-jpg', from: 'JPG', to: 'PNG', revText: 'PNG → JPG' },
      'png-to-jpg': { target: 'jpg-to-png', from: 'PNG', to: 'JPG', revText: 'JPG → PNG' },
      'webp-to-jpg': { target: 'jpeg-to-webp', from: 'WebP', to: 'JPG', revText: 'JPEG → WebP' },
      'jpeg-to-webp': { target: 'webp-to-jpg', from: 'JPEG', to: 'WebP', revText: 'WebP → JPG' },
      'webp-to-png': { target: 'png-to-webp', from: 'WebP', to: 'PNG', revText: 'PNG → WebP' },
      'png-to-webp': { target: 'webp-to-png', from: 'PNG', to: 'WebP', revText: 'WebP → PNG' },
      'svg-to-png': { target: 'svg-to-jpg', from: 'SVG', to: 'PNG', revText: 'SVG → JPG' },
      'svg-to-jpg': { target: 'svg-to-png', from: 'SVG', to: 'JPG', revText: 'SVG → PNG' },
      'tiff-to-jpg': { target: 'jpg-to-tiff', from: 'TIFF', to: 'JPG', revText: 'JPG → TIFF' },
      'jpg-to-tiff': { target: 'tiff-to-jpg', from: 'JPG', to: 'TIFF', revText: 'TIFF → JPG' },
      'jpg-to-avif': { target: 'avif-to-jpg', from: 'JPG', to: 'AVIF', revText: 'AVIF → JPG' },
      'avif-to-jpg': { target: 'jpg-to-avif', from: 'AVIF', to: 'JPG', revText: 'JPG → AVIF' },
      'png-to-avif': { target: 'avif-to-png', from: 'PNG', to: 'AVIF', revText: 'AVIF → PNG' },
      'avif-to-png': { target: 'png-to-avif', from: 'AVIF', to: 'PNG', revText: 'PNG → AVIF' },
    };

    const pair = reverseMap[toolSlug];
    if (!pair) return;

    const buttonText = (t.switchTo || 'Switch to {target}').replace('{target}', pair.revText);
    const targetUrl = `${langPrefix}/${pair.target}`;

    formatTabsEl.classList.add('reverse-capsule-bar');
    formatTabsEl.innerHTML = `
      <div class="flow-indicator">
        <span class="fmt-pill from-fmt">${escapeHtml(pair.from)}</span>
        <span class="fmt-arrow">→</span>
        <span class="fmt-pill to-fmt active">${escapeHtml(pair.to)}</span>
      </div>
      <a href="${escapeHtml(targetUrl)}" class="btn-reverse-swap" aria-label="${escapeHtml(buttonText)}" title="${escapeHtml(buttonText)}">
        <svg class="swap-icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M7 16V4M7 4L3 8M7 4l4 4M17 8v12M17 20l4-4M17 20l-4-4"/>
        </svg>
        <span class="swap-text">${escapeHtml(buttonText)}</span>
      </a>
    `;
  }

  setupReverseToolCapsule();

  // ── Quality Slider Setup ───────────────────────
  let qualityControl = document.getElementById('qualityControl');
  let qualitySlider = document.getElementById('qualitySlider');
  let qualityValue = document.getElementById('qualityValue');

  const hideQualityControl = true;
  // Quality slider UI intentionally removed across converter pages; conversions use QUALITY_DEFAULTS.

  function syncQualityForMime(mime) {
    const isLossy = LOSSY_MIMES.has(mime);
    if (qualityControl) {
      qualityControl.hidden = !isLossy || hideQualityControl;
    }
    if (isLossy && qualitySlider) {
      if (!userModifiedQuality) {
        const def = QUALITY_DEFAULTS[mime] ?? 92;
        qualitySlider.value = String(def);
      }
      if (qualityValue) {
        qualityValue.textContent = `${qualitySlider.value}%`;
      }
    }
  }

  if (qualitySlider) {
    qualitySlider.addEventListener('input', () => {
      userModifiedQuality = true;
      if (qualityValue) qualityValue.textContent = `${qualitySlider.value}%`;
      invalidateResults();
    });
  }
  syncQualityForMime(selectedMime);

  // ── PDF Orientation Control Setup ──────────────
  let pdfOrientationSelect = document.getElementById('pdfOrientation');
  if (mode === 'pdf' && !pdfOrientationSelect) {
    const formatTabsEl = document.getElementById('formatTabs');
    if (formatTabsEl && formatTabsEl.parentNode) {
      const panel = document.createElement('div');
      panel.className = 'pdf-options-panel glass-panel';
      panel.innerHTML = `
        <label for="pdfOrientation" style="font-size:13px;font-weight:600;color:var(--text-main);">PDF Orientation</label>
        <select id="pdfOrientation" aria-label="PDF Page Orientation">
          <option value="auto" selected>${escapeHtml(t.orientationAuto || 'Auto (Match image)')}</option>
          <option value="portrait">${escapeHtml(t.orientationPortrait || 'Portrait')}</option>
          <option value="landscape">${escapeHtml(t.orientationLandscape || 'Landscape')}</option>
        </select>
      `;
      formatTabsEl.insertAdjacentElement('afterend', panel);
      pdfOrientationSelect = document.getElementById('pdfOrientation');
    }
  }
  if (pdfOrientationSelect) {
    pdfOrientationSelect.addEventListener('change', invalidateResults);
  }
  function getOrientationMode() {
    const val = pdfOrientationSelect ? pdfOrientationSelect.value : 'auto';
    if (val === 'portrait' || val === 'landscape') return val;
    return 'auto';
  }

  // ── Format Tabs & More Select Wiring ───────────
  const tabs = document.querySelectorAll('.format-tabs .tab:not(select):not(.custom-select-container)');
  const selectTab = document.getElementById('moreFormatsSelect');

  if (tabs.length > 0 && mode !== 'pdf') {
    tabs.forEach((tab) => {
      if (tab.getAttribute('data-target') === selectedMime) {
        tabs.forEach((tb) => tb.classList.remove('active'));
        tab.classList.add('active');
        if (selectTab) {
          selectTab.classList.remove('active');
          selectTab.value = '';
          syncMoreFormatsUI();
        }
      }
      tab.addEventListener('click', (e) => {
        const clickedTab = e.currentTarget;
        const target = clickedTab.getAttribute('data-target');
        if (!target || mode === 'pdf' || target === 'application/pdf') {
          return;
        }
        tabs.forEach((tb) => tb.classList.remove('active'));
        if (selectTab) {
          selectTab.classList.remove('active');
          selectTab.value = '';
          syncMoreFormatsUI();
        }
        clickedTab.classList.add('active');
        selectedMime = target;
        syncQualityForMime(selectedMime);
        invalidateResults();
      });
    });
  } else if (tabs.length > 0 && mode === 'pdf') {
    tabs.forEach((tab) => {
      tab.addEventListener('click', (e) => {
        if (tab.getAttribute('data-target') === 'application/pdf') {
          e.preventDefault();
          selectedMime = 'image/jpeg';
        }
      });
    });
  }

  if (selectTab) {
    selectTab.addEventListener('change', (e) => {
      const val = e.target.value;
      if (val && mode !== 'pdf') {
        tabs.forEach((tb) => tb.classList.remove('active'));
        selectTab.classList.add('active');
        selectedMime = val;
        syncMoreFormatsUI();
        syncQualityForMime(selectedMime);
        invalidateResults();
      }
    });
    const options = Array.from(selectTab.options);
    if (options.some((opt) => opt.value === selectedMime)) {
      tabs.forEach((tb) => tb.classList.remove('active'));
      selectTab.classList.add('active');
      selectTab.value = selectedMime;
      syncMoreFormatsUI();
    }
  }

  // ── Compression Target Size Controls ───────────
  const sizePresets = document.querySelectorAll('.preset-pill, .preset');
  const customSizeWrapper = document.getElementById('customSizeWrapper');
  const customSizeInput = document.getElementById('customSizeInput');
  const customSizeUnit = document.getElementById('customSizeUnit');
  let targetSizeValue = 500;

  if (sizePresets.length > 0) {
    const activePill = document.querySelector('.preset-pill.active, .preset.active');
    if (activePill) {
      const initialVal = activePill.getAttribute('data-size');
      targetSizeValue = initialVal === 'custom' ? 'custom' : parseInt(initialVal, 10) || 500;
    }
    sizePresets.forEach((pill) => {
      pill.addEventListener('click', (e) => {
        sizePresets.forEach((p) => p.classList.remove('active'));
        const pillElem = e.currentTarget;
        pillElem.classList.add('active');
        const val = pillElem.getAttribute('data-size');
        if (val === 'custom') {
          if (customSizeWrapper) customSizeWrapper.style.display = 'block';
          targetSizeValue = 'custom';
        } else {
          if (customSizeWrapper) customSizeWrapper.style.display = 'none';
          targetSizeValue = parseInt(val, 10) || 500;
        }
        invalidateResults();
      });
    });
  } else if (document.body.hasAttribute('data-target-size')) {
    targetSizeValue = parseInt(document.body.getAttribute('data-target-size'), 10) || 500;
  }

  if (customSizeInput) {
    customSizeInput.addEventListener('input', () => {
      targetSizeValue = 'custom';
      invalidateResults();
    });
  }
  if (customSizeUnit) customSizeUnit.addEventListener('change', invalidateResults);

  // ── Crop & Watermark Control Listeners ─────────
  ['watermarkText', 'watermarkSize', 'watermarkPos', 'cropRatio', 'cropX', 'cropY', 'cropW', 'cropH'].forEach(
    (id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', invalidateResults);
        if (el.tagName === 'SELECT' || el.type === 'checkbox') {
          el.addEventListener('change', invalidateResults);
        }
      }
    }
  );

  // ── Resize Controls, Presets & Feedback ────────
  const rWidthInput = document.getElementById('resizeWidth');
  const rHeightInput = document.getElementById('resizeHeight');
  const maintainCheckbox = document.getElementById('maintainRatio');
  let resizeFeedback = document.getElementById('resizeFeedback');

  function getPresetScale(btn) {
    if (!btn) return 0;
    const rawScale = btn.getAttribute('data-scale');
    if (rawScale !== null && rawScale !== '') {
      const s = parseFloat(rawScale);
      return Number.isFinite(s) && s > 0 ? s : 0;
    }
    const rawPct = btn.getAttribute('data-pct');
    if (rawPct !== null && rawPct !== '') {
      const p = parseFloat(rawPct) / 100;
      return Number.isFinite(p) && p > 0 ? p : 0;
    }
    return 0;
  }

  if (mode === 'resize' && rWidthInput && rHeightInput) {
    const resizeControlsEl = document.getElementById('resizeControls');
    if (resizeControlsEl) {
      if (!document.querySelector('.resize-preset-btn')) {
        const presetsDiv = document.createElement('div');
        presetsDiv.className = 'resize-presets';
        presetsDiv.innerHTML = [0.25, 0.5, 0.75, 1, 1.5, 2]
          .map((scale) => `<button type="button" class="resize-preset-btn" data-scale="${scale}">${Math.round(scale * 100)}%</button>`)
          .join('');
        const firstHeading = resizeControlsEl.querySelector('h2, h4, .resize-header');
        if (firstHeading) firstHeading.insertAdjacentElement('afterend', presetsDiv);
        else resizeControlsEl.insertBefore(presetsDiv, resizeControlsEl.firstChild);
      }
      if (!resizeFeedback) {
        resizeFeedback = document.createElement('div');
        resizeFeedback.id = 'resizeFeedback';
        resizeFeedback.className = 'resize-feedback';
        resizeControlsEl.appendChild(resizeFeedback);
      }
    }
  }

  function updateResizeFeedback() {
    if (!resizeFeedback || !rWidthInput || !rHeightInput) return;
    const w = parseInt(rWidthInput.value, 10) || 0;
    const h = parseInt(rHeightInput.value, 10) || 0;
    if (activeNaturalW > 0 && activeNaturalH > 0) {
      resizeFeedback.style.display = 'block';
      if (w > 0 && h > 0) {
        const pctW = Math.round((w / activeNaturalW) * 100);
        const pctH = Math.round((h / activeNaturalH) * 100);
        const pctStr = pctW === pctH ? `${pctW}%` : `${pctW}% × ${pctH}%`;
        resizeFeedback.innerHTML = `${escapeHtml(t.original)}: <strong>${activeNaturalW} &times; ${activeNaturalH} px</strong> &rarr; ${escapeHtml(t.target)}: <strong>${w} &times; ${h} px</strong> <span class="badge" style="background:rgba(99,102,241,0.25); color:#a78bfa; padding:2px 7px; border-radius:4px; font-size:10px; font-weight:700; margin-left:6px;">${escapeHtml(pctStr)}</span>`;
      } else {
        resizeFeedback.innerHTML = `${escapeHtml(t.original)}: <strong>${activeNaturalW} &times; ${activeNaturalH} px</strong>`;
      }
    } else {
      resizeFeedback.style.display = 'none';
    }
  }

  if (rWidthInput && rHeightInput) {
    rWidthInput.addEventListener('input', () => {
      document.querySelectorAll('.resize-preset-btn').forEach((b) => b.classList.remove('active'));
      const w = parseFloat(rWidthInput.value);
      if (maintainCheckbox && maintainCheckbox.checked && activeNaturalW > 0 && activeNaturalH > 0 && w > 0) {
        rHeightInput.value = String(Math.max(1, Math.round(w * (activeNaturalH / activeNaturalW))));
      }
      updateResizeFeedback();
      invalidateResults();
    });

    rHeightInput.addEventListener('input', () => {
      document.querySelectorAll('.resize-preset-btn').forEach((b) => b.classList.remove('active'));
      const h = parseFloat(rHeightInput.value);
      if (maintainCheckbox && maintainCheckbox.checked && activeNaturalW > 0 && activeNaturalH > 0 && h > 0) {
        rWidthInput.value = String(Math.max(1, Math.round(h * (activeNaturalW / activeNaturalH))));
      }
      updateResizeFeedback();
      invalidateResults();
    });

    if (maintainCheckbox) {
      maintainCheckbox.addEventListener('change', () => {
        if (maintainCheckbox.checked && activeNaturalW > 0 && activeNaturalH > 0) {
          const w = parseFloat(rWidthInput.value);
          if (w > 0) {
            rHeightInput.value = String(Math.max(1, Math.round(w * (activeNaturalH / activeNaturalW))));
          }
        }
        updateResizeFeedback();
        invalidateResults();
      });
    }

    document.querySelectorAll('.resize-preset-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        document.querySelectorAll('.resize-preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const pct = getPresetScale(btn);
        if (pct <= 0) return;
        const baseW = activeNaturalW > 0 ? activeNaturalW : parseFloat(rWidthInput.value) || 1920;
        const baseH = activeNaturalH > 0 ? activeNaturalH : parseFloat(rHeightInput.value) || 1080;
        rWidthInput.value = String(Math.max(1, Math.round(baseW * pct)));
        rHeightInput.value = String(Math.max(1, Math.round(baseH * pct)));
        updateResizeFeedback();
        invalidateResults();
      });
    });
  }

  // ── Drag, Drop, File Input, Paste, Escape ──────
  document.body.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (dropZone) {
      dropZone.classList.add('dragging');
      dropZone.classList.add('drag-over');
    }
  });
  document.body.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget && dropZone) {
      dropZone.classList.remove('dragging');
      dropZone.classList.remove('drag-over');
    }
  });
  document.body.addEventListener('drop', (e) => {
    e.preventDefault();
    if (dropZone) {
      dropZone.classList.remove('dragging');
      dropZone.classList.remove('drag-over');
    }

    let hasDirectory = false;
    const droppedFiles = [];
    if (e.dataTransfer?.items && e.dataTransfer.items.length > 0) {
      for (const item of e.dataTransfer.items) {
        const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
        if (entry && entry.isDirectory) {
          hasDirectory = true;
          continue;
        }
        if (item.kind === 'file') {
          const file = item.getAsFile();
          if (file) droppedFiles.push(file);
        }
      }
    }
    if (!hasDirectory && droppedFiles.length === 0 && e.dataTransfer?.files?.length) {
      droppedFiles.push(...Array.from(e.dataTransfer.files));
    }

    if (hasDirectory) {
      showToast(t.foldersNotSupported, 'error');
    }
    if (droppedFiles.length > 0) {
      handleFiles(droppedFiles);
    }
  });

  if (fileInput) {
    fileInput.addEventListener('change', (e) => {
      const pickedFiles = Array.from(e.target.files || []);
      e.target.value = '';
      if (pickedFiles.length) {
        handleFiles(pickedFiles);
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    const activeEl = document.activeElement;
    const isInteractive =
      activeEl &&
      (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(activeEl.tagName) || activeEl.isContentEditable);

    if (
      e.key === 'Enter' &&
      !isInteractive &&
      !convertBtn.disabled &&
      queuedFiles.length > 0 &&
      !queuedFiles.some((q) => q.processing) &&
      !queuedFiles.every((q) => (q.results && q.results.length > 0) || q.error)
    ) {
      convertBtn.click();
    }

    const drawerOpen = document.getElementById('mobileDrawer')?.classList.contains('open');
    if (e.key === 'Escape' && !drawerOpen && queuedFiles.length > 0) {
      resetConverterState();
    }
  });

  document.addEventListener('paste', (e) => {
    const activeEl = document.activeElement;
    if (activeEl) {
      const tag = activeEl.tagName;
      if (tag === 'TEXTAREA' || activeEl.isContentEditable) return;
      if (tag === 'INPUT' && !['button', 'submit', 'reset', 'file', 'checkbox', 'radio'].includes(activeEl.type)) {
        return;
      }
    }
    if (!e.clipboardData) return;

    const pastedFiles = [];
    const items = e.clipboardData.items;
    if (items && items.length > 0) {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind === 'file' && item.type && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            const now = new Date();
            const timeStr = `${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
            const subType = blob.type ? blob.type.split('/')[1] : 'png';
            const ext = subType === 'jpeg' ? 'jpg' : subType;
            const fileName =
              !blob.name || blob.name === 'image.png' || blob.name === 'blob'
                ? `screenshot-${timeStr}.${ext}`
                : blob.name;
            pastedFiles.push(new File([blob], fileName, { type: blob.type || 'image/png' }));
          }
        }
      }
    }

    if (pastedFiles.length === 0 && e.clipboardData.files && e.clipboardData.files.length > 0) {
      for (let i = 0; i < e.clipboardData.files.length; i++) {
        const f = e.clipboardData.files[i];
        if (f.type && (f.type.startsWith('image/') || /\.(png|jpe?g|webp|avif|heic|heif|tiff?|svg|ico)$/i.test(f.name))) {
          pastedFiles.push(f);
        }
      }
    }

    if (pastedFiles.length > 0) {
      e.preventDefault();
      if (dropZone) {
        dropZone.classList.remove('paste-flash');
        void dropZone.offsetWidth;
        dropZone.classList.add('paste-flash');
        setTimeout(() => dropZone.classList.remove('paste-flash'), 900);
        dropZone.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      showToast(t.pastedSuccess, 'info');
      handleFiles(pastedFiles);
    }
  });

  // ── Thumbnail Generator (<= 160x160) ───────────
  async function generateThumbnailUrl(file) {
    if (typeof createImageBitmap === 'function') {
      let bmp = null;
      const tmpCanvas = document.createElement('canvas');
      try {
        try {
          bmp = await createImageBitmap(file, { resizeWidth: 160, resizeQuality: 'low' });
        } catch {
          bmp = await createImageBitmap(file);
        }
        const scale = Math.min(160 / Math.max(1, bmp.width), 160 / Math.max(1, bmp.height), 1);
        const tw = Math.max(1, Math.round(bmp.width * scale));
        const th = Math.max(1, Math.round(bmp.height * scale));
        tmpCanvas.width = tw;
        tmpCanvas.height = th;
        const ctx = tmpCanvas.getContext('2d');
        if (!ctx) return '';
        ctx.drawImage(bmp, 0, 0, tw, th);
        const thumbBlob = await new Promise((res) => {
          tmpCanvas.toBlob(
            (b) => {
              if (b) res(b);
              else tmpCanvas.toBlob((jb) => res(jb), 'image/jpeg', 0.7);
            },
            'image/webp',
            0.7
          );
        });
        return thumbBlob ? URL.createObjectURL(thumbBlob) : '';
      } catch {
        // Fallback below for formats like SVG where createImageBitmap may fail
      } finally {
        if (bmp && typeof bmp.close === 'function') bmp.close();
        tmpCanvas.width = 0;
        tmpCanvas.height = 0;
      }
    }

    const rawUrl = URL.createObjectURL(file);
    const tmpCanvas = document.createElement('canvas');
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = rawUrl;
      });
      const nw = img.naturalWidth || img.width || 160;
      const nh = img.naturalHeight || img.height || 160;
      const scale = Math.min(160 / Math.max(1, nw), 160 / Math.max(1, nh), 1);
      const tw = Math.max(1, Math.round(nw * scale));
      const th = Math.max(1, Math.round(nh * scale));
      tmpCanvas.width = tw;
      tmpCanvas.height = th;
      const ctx = tmpCanvas.getContext('2d');
      if (!ctx) return '';
      ctx.drawImage(img, 0, 0, tw, th);
      const thumbBlob = await new Promise((res) => {
        tmpCanvas.toBlob(
          (b) => {
            if (b) res(b);
            else tmpCanvas.toBlob((jb) => res(jb), 'image/jpeg', 0.7);
          },
          'image/webp',
          0.7
        );
      });
      return thumbBlob ? URL.createObjectURL(thumbBlob) : '';
    } catch {
      return '';
    } finally {
      URL.revokeObjectURL(rawUrl);
      tmpCanvas.width = 0;
      tmpCanvas.height = 0;
    }
  }

  function probeResizeDimensions(file) {
    if (mode !== 'resize' || !rWidthInput || !rHeightInput || activeNaturalW > 0) return;
    const probeUrl = URL.createObjectURL(file);
    const probeImg = new Image();
    probeImg.onload = () => {
      URL.revokeObjectURL(probeUrl);
      if (!activeNaturalW && probeImg.naturalWidth > 0 && probeImg.naturalHeight > 0) {
        activeNaturalW = probeImg.naturalWidth;
        activeNaturalH = probeImg.naturalHeight;
        const activePreset = document.querySelector('.resize-preset-btn.active');
        if (activePreset) {
          const pct = getPresetScale(activePreset);
          if (pct > 0) {
            rWidthInput.value = String(Math.max(1, Math.round(activeNaturalW * pct)));
            rHeightInput.value = String(Math.max(1, Math.round(activeNaturalH * pct)));
          }
        } else if (!rWidthInput.value || rWidthInput.value === '1080') {
          rWidthInput.value = String(activeNaturalW);
          rHeightInput.value = String(activeNaturalH);
          const p100 = document.querySelector('.resize-preset-btn[data-scale="1"], .resize-preset-btn[data-pct="100"]');
          if (p100) {
            document.querySelectorAll('.resize-preset-btn').forEach((b) => b.classList.remove('active'));
            p100.classList.add('active');
          }
        }
        updateResizeFeedback();
      }
    };
    probeImg.onerror = () => {
      URL.revokeObjectURL(probeUrl);
    };
    probeImg.src = probeUrl;
  }

  // ── Handle Files (Zero Eager HEIC/TIFF Decode) ─
  async function handleFiles(files) {
    const incomingFiles = Array.from(files || []);
    const wasEmpty = queuedFiles.length === 0;
    if (progressContainer) progressContainer.classList.remove('visible');
    if (resultCard) {
      resultCard.classList.remove('visible');
      resultCard.classList.remove('success-anim');
    }
    clearBeforeAfterComparison();

    for (const f of incomingFiles) {
      if (f.size === 0) {
        showToast((t.emptyFile || 'Empty file skipped: {name}').replace('{name}', f.name), 'error');
        continue;
      }

      const ext = (f.name.split('.').pop() || '').toLowerCase();
      const isSvg = ext === 'svg' || f.type === 'image/svg+xml';
      const isHeic = ext === 'heic' || ext === 'heif' || f.type === 'image/heic' || f.type === 'image/heif';
      const isTiff = ext === 'tiff' || ext === 'tif' || f.type === 'image/tiff';
      const isSupported = f.type.startsWith('image/') || ['heic', 'heif', 'ico', 'svg', 'tiff', 'tif'].includes(ext);

      if (!isSupported) {
        showToast((t.error || 'Invalid file type: ') + f.name, 'error');
        continue;
      }

      let fileToQueue = f;
      if (isSvg) {
        fileToQueue = await normalizeSvgFile(f);
      }

      const queueId = Math.random().toString(36).slice(2, 11);
      // Zero eager HEIC/TIFF decoding on ingestion: use lightweight SVG placeholder until conversion
      const thumbUrl = isHeic || isTiff ? '' : await generateThumbnailUrl(fileToQueue);

      queuedFiles.push({
        id: queueId,
        file: fileToQueue,
        processing: false,
        thumbUrl,
        results: null,
        error: false,
      });

      if (!isHeic && !isTiff) {
        probeResizeDimensions(fileToQueue);
      }
    }

    renderGallery();
    updateActivePreview();

    if (wasEmpty && queuedFiles.length > 0) {
      setTimeout(() => scrollIntoViewIfNeeded(convertBtn), 420);
    }
  }

  function updateResultSummaryUI(totalOrigSize, totalNewSize, singleExtHint = '') {
    const batchCountText = document.getElementById('batchCountText');
    const batchSizeOrig = document.getElementById('batchSizeOrig');
    const batchSizeNew = document.getElementById('batchSizeNew');

    if (batchCountText) {
      const fp = formatFilesProcessed(lang, convertedFiles.length);
      batchCountText.innerHTML = `<strong>${escapeHtml(fp.countText)}</strong> ${escapeHtml(fp.suffix)}`;
    }
    if (batchSizeOrig) {
      batchSizeOrig.innerHTML = `${escapeHtml(t.original)}: <strong>${escapeHtml(fmtBytes(totalOrigSize, lang))}</strong>`;
    }
    if (batchSizeNew) {
      if (totalOrigSize > 0) {
        const savingsPct = Math.round((1 - totalNewSize / totalOrigSize) * 100);
        const pillClass = savingsPct >= 0 ? 'savings-pill' : 'savings-pill worse';
        const pillText =
          savingsPct >= 0
            ? `↓ ${savingsPct}% ${t.smaller}`
            : `↑ ${Math.abs(savingsPct)}% ${t.larger}`;
        batchSizeNew.innerHTML = `${escapeHtml(t.processed)}: <strong style="color:#d8b4fe">${escapeHtml(fmtBytes(totalNewSize, lang))}</strong> <span class="${pillClass}">${escapeHtml(pillText)}</span>`;
      } else {
        batchSizeNew.innerHTML = `${escapeHtml(t.processed)}: <strong style="color:#d8b4fe">${escapeHtml(fmtBytes(totalNewSize, lang))}</strong> <span class="savings-pill">—</span>`;
      }
    }

    if (downloadText) {
      if (mode === 'pdf') {
        downloadText.textContent = t.downloadPdf || 'Download PDF Document';
      } else if (convertedFiles.length > 1) {
        downloadText.textContent = t.downloadZip;
      } else {
        const firstName = convertedFiles[0]?.name || '';
        const derivedExt =
          singleExtHint ||
          (firstName.includes('.') ? firstName.slice(firstName.lastIndexOf('.') + 1) : 'jpg');
        downloadText.textContent = `${t.download} ${derivedExt.toUpperCase()}`;
      }
    }
    if (copyBtn) {
      copyBtn.style.display = mode !== 'pdf' && convertedFiles.length === 1 ? '' : 'none';
    }
  }

  function removeFile(id) {
    const qItem = queuedFiles.find((q) => q.id === id);
    if (qItem && qItem.thumbUrl) URL.revokeObjectURL(qItem.thumbUrl);
    queuedFiles = queuedFiles.filter((q) => q.id !== id);
    clearBeforeAfterComparison();

    if (queuedFiles.length === 0) {
      convertedFiles = [];
      activeNaturalW = 0;
      activeNaturalH = 0;
      if (mode === 'resize') {
        if (resizeFeedback) {
          resizeFeedback.style.display = 'none';
          resizeFeedback.textContent = '';
        }
        document.querySelectorAll('.resize-preset-btn').forEach((b) => b.classList.remove('active'));
      }
      if (resultCard) {
        resultCard.classList.remove('visible');
        resultCard.classList.remove('success-anim');
      }
      if (copyBtn) copyBtn.style.display = 'none';
      if (downloadBtn) downloadBtn.disabled = false;
      if (progressContainer) progressContainer.classList.remove('visible');
      setProgress(0, '');
      convertBtn.disabled = true;
    } else {
      convertedFiles = [];
      let totalOrigSize = 0;
      let totalNewSize = 0;
      for (const q of queuedFiles) {
        if (!q.error && Array.isArray(q.results) && q.results.length > 0) {
          totalOrigSize += q.file.size;
          for (const r of q.results) {
            convertedFiles.push({ id: q.id, queueId: q.id, ...r });
            totalNewSize += r.size;
          }
        }
      }

      if (convertedFiles.length === 0) {
        if (resultCard) {
          resultCard.classList.remove('visible');
          resultCard.classList.remove('success-anim');
        }
        if (copyBtn) copyBtn.style.display = 'none';
        if (downloadBtn) downloadBtn.disabled = false;
      } else if (resultCard && resultCard.classList.contains('visible')) {
        updateResultSummaryUI(totalOrigSize, totalNewSize);
      }
    }

    renderGallery();
    updateActivePreview();
  }

  // ── Incremental Gallery Renderer ───────────────
  function renderGallery() {
    if (!fileGallery) return;

    if (queuedFiles.length === 0) {
      fileGallery.classList.remove('visible');
      fileGallery.innerHTML = '';
      convertBtn.classList.remove('visible');
      if (dropZone) dropZone.classList.remove('has-files');
      if (dropZoneH2) dropZoneH2.textContent = defaultDropText;
      return;
    }

    const selectedLabel = formatFilesSelected(lang, queuedFiles.length);
    if (dropZone) dropZone.classList.add('has-files');
    if (dropZoneH2) dropZoneH2.textContent = selectedLabel;

    let headerDiv = fileGallery.querySelector('.gallery-header');
    if (!headerDiv) {
      headerDiv = document.createElement('div');
      headerDiv.className = 'gallery-header';

      const countSpan = document.createElement('span');
      countSpan.className = 'gallery-title';
      headerDiv.appendChild(countSpan);

      const clearAllBtn = document.createElement('button');
      clearAllBtn.className = 'btn-clear-all';
      clearAllBtn.id = 'clearAllBtn';
      clearAllBtn.type = 'button';
      clearAllBtn.textContent = t.clearAll || 'Clear All';
      clearAllBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        resetConverterState();
      });
      headerDiv.appendChild(clearAllBtn);
      fileGallery.appendChild(headerDiv);
    }

    const titleSpan = headerDiv.querySelector('.gallery-title');
    if (titleSpan) titleSpan.textContent = selectedLabel;

    const activeIds = new Set(queuedFiles.map((q) => q.id));
    fileGallery.querySelectorAll('.file-item[data-id]').forEach((node) => {
      if (!activeIds.has(node.dataset.id)) {
        node.remove();
      }
    });

    queuedFiles.forEach((q, index) => {
      let card = fileGallery.querySelector(`.file-item[data-id="${CSS.escape(q.id)}"]`);
      if (!card) {
        card = document.createElement('div');
        card.className = 'file-item';
        card.id = `item-${q.id}`;
        card.dataset.id = q.id;
        card.style.animationDelay = `${Math.min(index, 12) * 0.04}s`;
        card.innerHTML = `
          <div class="thumb"></div>
          <div class="info">
            <div class="name"></div>
            <div class="meta"></div>
          </div>
          <div class="status"></div>
          <button class="btn-retry" type="button" data-retry-id="${escapeHtml(q.id)}" hidden>${escapeHtml(t.retry || 'Retry')}</button>
          <button class="btn-item-download" type="button" data-download-id="${escapeHtml(q.id)}" hidden>
            <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
          </button>
          <button class="btn-remove remove" type="button" data-file-id="${escapeHtml(q.id)}">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        `;
        fileGallery.appendChild(card);
      }

      const hasSuccess = Boolean(q.results && q.results.length > 0 && !q.error);
      card.classList.toggle('done', hasSuccess || Boolean(q.error));

      // Patch thumbnail only when state changes
      const thumbBox = card.querySelector('.thumb');
      const nextThumbKey = q.processing ? 'skeleton' : q.thumbUrl ? `img:${q.thumbUrl}` : 'placeholder';
      if (thumbBox && card.dataset.thumbKey !== nextThumbKey) {
        card.dataset.thumbKey = nextThumbKey;
        if (q.processing) {
          thumbBox.innerHTML = '<div class="skeleton-loader"></div>';
        } else if (q.thumbUrl) {
          const img = document.createElement('img');
          img.src = q.thumbUrl;
          img.alt = `Preview of ${q.file.name}`;
          img.decoding = 'async';
          img.loading = 'lazy';
          img.onerror = () => {
            img.onerror = null;
            img.src = PLACEHOLDER_THUMB_DATA_URI;
          };
          thumbBox.textContent = '';
          thumbBox.appendChild(img);
        } else {
          thumbBox.innerHTML = PLACEHOLDER_THUMB_SVG;
        }
      }

      const nameEl = card.querySelector('.name');
      if (nameEl) {
        nameEl.textContent = q.file.name;
        nameEl.title = q.file.name;
      }

      const metaEl = card.querySelector('.meta');
      const statusEl = card.querySelector('.status');
      const retryBtn = card.querySelector('.btn-retry');
      const dlBtn = card.querySelector('.btn-item-download');
      const removeBtn = card.querySelector('.btn-remove');

      const baseMeta = q.processing ? t.decodingHeic : fmtBytes(q.file.size, lang);

      if (q.error) {
        if (metaEl) metaEl.innerHTML = `${escapeHtml(baseMeta)} → <span style="color:#fca5a5">${escapeHtml(t.failed)}</span>`;
        if (statusEl) {
          statusEl.className = 'status error';
          statusEl.textContent = t.failed;
        }
        if (retryBtn) {
          retryBtn.hidden = false;
          retryBtn.textContent = t.retry || 'Retry';
        }
        if (dlBtn) dlBtn.hidden = true;
      } else if (hasSuccess) {
        const totalOutSize = q.results.reduce((sum, r) => sum + r.size, 0);
        if (metaEl) metaEl.innerHTML = `${escapeHtml(baseMeta)} → <strong>${escapeHtml(fmtBytes(totalOutSize, lang))}</strong>`;

        if (statusEl) {
          if (q.results.length > 1) {
            statusEl.className = 'status ready';
            statusEl.textContent = formatPageCount(lang, q.results.length);
          } else if (mode === 'pdf') {
            statusEl.className = 'status ready';
            statusEl.textContent = '✓ PDF';
          } else if (q.file.size > 0) {
            const diff = q.file.size - totalOutSize;
            const pct = Math.round((diff / q.file.size) * 100);
            if (pct > 0) {
              statusEl.className = 'status saved';
              statusEl.textContent = `-${pct}%`;
            } else if (pct < 0) {
              statusEl.className = 'status worse';
              statusEl.textContent = `+${Math.abs(pct)}%`;
            } else {
              statusEl.className = 'status ready';
              statusEl.textContent = `✓ ${t.done || 'Done'}`;
            }
          } else {
            statusEl.className = 'status ready';
            statusEl.textContent = `✓ ${t.done || 'Done'}`;
          }
        }
        if (retryBtn) retryBtn.hidden = true;
        if (dlBtn) {
          dlBtn.hidden = false;
          const dlLabel = q.results.length > 1 ? t.downloadPagesZip || 'Download pages ZIP' : t.downloadSingle || 'Download file';
          dlBtn.setAttribute('aria-label', `${dlLabel} - ${q.file.name}`);
          dlBtn.setAttribute('title', dlLabel);
        }
      } else {
        if (metaEl) metaEl.textContent = baseMeta;
        if (statusEl) {
          statusEl.className = 'status';
          statusEl.textContent = t.done || 'Done';
        }
        if (retryBtn) retryBtn.hidden = true;
        if (dlBtn) dlBtn.hidden = true;
      }

      if (removeBtn) {
        removeBtn.disabled = Boolean(q.processing);
        removeBtn.setAttribute('aria-label', `${t.removeFile || 'Remove file'} - ${q.file.name}`);
      }
    });

    fileGallery.classList.add('visible');
    convertBtn.classList.add('visible');

    const isProcessing = queuedFiles.some((q) => q.processing);
    const allFinished = queuedFiles.every((q) => (q.results && q.results.length > 0) || q.error);
    convertBtn.disabled = isProcessing || allFinished;
  }

  // ── Browser AVIF Support Check ─────────────────
  let isAvifSupported = null;
  function checkAvifSupport() {
    if (isAvifSupported !== null) return isAvifSupported;
    const c = document.createElement('canvas');
    try {
      c.width = 1;
      c.height = 1;
      isAvifSupported = c.toDataURL('image/avif').startsWith('data:image/avif');
    } catch {
      isAvifSupported = false;
    } finally {
      c.width = 0;
      c.height = 0;
    }
    return isAvifSupported;
  }

  // ── Multi-Size ICO Generator (Direct from imgObj) ──
  async function generateMultiSizeIco(imgObj) {
    const sizes = [16, 32, 48, 256];
    const naturalW = imgObj.naturalWidth || imgObj.width;
    const naturalH = imgObj.naturalHeight || imgObj.height;
    const minDim = Math.min(naturalW, naturalH);
    const sx = (naturalW - minDim) / 2;
    const sy = (naturalH - minDim) / 2;

    const pngBlobs = [];
    for (const size of sizes) {
      const c = document.createElement('canvas');
      try {
        c.width = size;
        c.height = size;
        const ctx = c.getContext('2d');
        if (!ctx) continue;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(imgObj, sx, sy, minDim, minDim, 0, 0, size, size);
        const pngBlob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
        if (pngBlob) {
          const buffer = await pngBlob.arrayBuffer();
          pngBlobs.push({ size, bytes: new Uint8Array(buffer) });
        }
      } finally {
        c.width = 0;
        c.height = 0;
      }
    }

    if (pngBlobs.length === 0) return null;

    const count = pngBlobs.length;
    const headerSize = 6;
    const dirEntrySize = 16;
    const dataOffset = headerSize + count * dirEntrySize;

    let totalFileSize = dataOffset;
    for (const item of pngBlobs) totalFileSize += item.bytes.length;

    const icoBuffer = new ArrayBuffer(totalFileSize);
    const view = new DataView(icoBuffer);
    view.setUint16(0, 0, true);
    view.setUint16(2, 1, true);
    view.setUint16(4, count, true);

    const icoBytes = new Uint8Array(icoBuffer);
    let currentDataOffset = dataOffset;
    for (let i = 0; i < count; i++) {
      const item = pngBlobs[i];
      const entryOffset = headerSize + i * dirEntrySize;
      const w = item.size >= 256 ? 0 : item.size;
      const h = item.size >= 256 ? 0 : item.size;
      view.setUint8(entryOffset + 0, w);
      view.setUint8(entryOffset + 1, h);
      view.setUint8(entryOffset + 2, 0);
      view.setUint8(entryOffset + 3, 0);
      view.setUint16(entryOffset + 4, 1, true);
      view.setUint16(entryOffset + 6, 32, true);
      view.setUint32(entryOffset + 8, item.bytes.length, true);
      view.setUint32(entryOffset + 12, currentDataOffset, true);
      icoBytes.set(item.bytes, currentDataOffset);
      currentDataOffset += item.bytes.length;
    }

    return new Blob([icoBytes], { type: 'image/x-icon' });
  }

  // ── Alpha Detection Helper (for jpg-to-pdf) ────
  function hasAlphaPixels(imgObj, w, h) {
    const sampleClamped = clampCanvasDimensions(Math.min(w, 512), Math.min(h, 512));
    const c = document.createElement('canvas');
    try {
      c.width = sampleClamped.width;
      c.height = sampleClamped.height;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return false;
      ctx.drawImage(imgObj, 0, 0, sampleClamped.width, sampleClamped.height);
      const data = ctx.getImageData(0, 0, sampleClamped.width, sampleClamped.height).data;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 255) return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      c.width = 0;
      c.height = 0;
    }
  }

  // ── ZIP Builder (Worker + Main-Thread Fallback) ─
  async function buildZipBlob(items, signal, onProgress) {
    const filesPayload = [];
    const transferables = [];
    for (const item of items) {
      const buf = await item.blob.arrayBuffer();
      filesPayload.push({ name: item.name, buffer: buf });
      transferables.push(buf);
    }

    try {
      const res = await runWorkerTask('BUILD_ZIP', { files: filesPayload }, transferables, { signal, onProgress });
      return new Blob([res.zipBuffer], { type: 'application/zip' });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      // Fallback to main-thread JSZip if worker unavailable
      await loadVendorScript(`/assets/vendor/jszip.min.js?v=${ASSET_VER}`, () => typeof window.JSZip !== 'undefined');
      const zip = new window.JSZip();
      const usedNames = new Set();
      for (const item of items) {
        let name = item.name;
        if (usedNames.has(name)) {
          const dotIdx = name.lastIndexOf('.');
          const base = dotIdx !== -1 ? name.slice(0, dotIdx) : name;
          const ext = dotIdx !== -1 ? name.slice(dotIdx) : '';
          let counter = 1;
          while (usedNames.has(`${base} (${counter})${ext}`)) counter++;
          name = `${base} (${counter})${ext}`;
        }
        usedNames.add(name);
        const isTiff = /\.tiff?$/i.test(name);
        zip.file(name, item.blob, { compression: isTiff ? 'DEFLATE' : 'STORE' });
      }
      return zip.generateAsync({ type: 'blob' }, (metadata) => {
        if (typeof onProgress === 'function') onProgress(Math.round(metadata.percent));
      });
    }
  }

  async function getJpegExifOrientation(blob) {
    try {
      const buf = await blob.slice(0, 131072).arrayBuffer();
      const view = new DataView(buf);
      if (view.byteLength < 4 || view.getUint16(0, false) !== 0xffd8) {
        return 1;
      }
      let offset = 2;
      while (offset + 2 <= view.byteLength) {
        if (view.getUint8(offset) !== 0xff) break;
        while (offset + 1 < view.byteLength && view.getUint8(offset + 1) === 0xff) {
          offset++;
        }
        if (offset + 2 > view.byteLength) break;
        const marker = view.getUint16(offset, false);
        offset += 2;
        if (marker === 0xffda || marker === 0xffd9) break;
        if (marker === 0xff01 || marker === 0xff00 || (marker >= 0xffd0 && marker <= 0xffd7)) {
          continue;
        }
        if (offset + 2 > view.byteLength) break;
        const segLen = view.getUint16(offset, false);
        if (segLen < 2) break;
        const segEnd = offset + segLen;
        if (marker === 0xffe1 && offset + 8 <= view.byteLength && offset + 8 <= segEnd) {
          if (view.getUint32(offset + 2, false) === 0x45786966 && view.getUint16(offset + 6, false) === 0x0000) {
            const tiffStart = offset + 8;
            if (tiffStart + 8 > view.byteLength) return 1;
            const byteOrder = view.getUint16(tiffStart, false);
            if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return 1;
            const le = byteOrder === 0x4949;
            if (view.getUint16(tiffStart + 2, le) !== 0x002a) return 1;
            const ifdOffset = view.getUint32(tiffStart + 4, le);
            const ifdStart = tiffStart + ifdOffset;
            if (ifdStart < tiffStart || ifdStart + 2 > view.byteLength) return 1;
            const entryCount = view.getUint16(ifdStart, le);
            for (let i = 0; i < entryCount; i++) {
              const entryOffset = ifdStart + 2 + i * 12;
              if (entryOffset + 12 > view.byteLength) break;
              const tag = view.getUint16(entryOffset, le);
              if (tag === 0x0112) {
                const type = view.getUint16(entryOffset + 2, le);
                const count = view.getUint32(entryOffset + 4, le);
                if (type === 3 && count >= 1) {
                  const val = view.getUint16(entryOffset + 8, le);
                  return val >= 1 && val <= 8 ? val : 1;
                }
                return 1;
              }
            }
            return 1;
          }
        }
        offset = segEnd;
      }
    } catch {
      return 1;
    }
    return 1;
  }

  function getEffectiveMime(file) {
    if (file.type) return file.type;
    const dotIdx = file.name.lastIndexOf('.');
    const ext = dotIdx !== -1 ? file.name.slice(dotIdx + 1).toLowerCase() : '';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'png') return 'image/png';
    if (ext === 'webp') return 'image/webp';
    return '';
  }

  // ── PDF Builder (Worker + Uint8Array Main-Thread Fallback, Zero Base64 FileReader) ──
  async function getImageDimensionsFromBlob(blob) {
    if (typeof createImageBitmap === 'function') {
      let bmp = null;
      try {
        bmp = await createImageBitmap(blob);
        return { width: bmp.width || 1, height: bmp.height || 1 };
      } catch {
        // Fallback below
      } finally {
        if (bmp && typeof bmp.close === 'function') bmp.close();
      }
    }
    const url = URL.createObjectURL(blob);
    try {
      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
        img.onerror = reject;
        img.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function buildPdfBlob(items, orientationMode, signal, onProgress) {
    const pages = [];
    const transferables = [];
    for (const item of items) {
      const dims =
        item.width > 0 && item.height > 0 ? { width: item.width, height: item.height } : await getImageDimensionsFromBlob(item.blob);
      const buf = await item.blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      pages.push({
        bytes,
        mime: item.blob.type || 'image/jpeg',
        width: dims.width,
        height: dims.height,
      });
      transferables.push(buf);
    }

    try {
      const res = await runWorkerTask(
        'BUILD_PDF',
        { pages, orientationMode },
        transferables,
        { signal, onProgress }
      );
      return new Blob([res.pdfBuffer], { type: 'application/pdf' });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      // Fallback: main-thread jsPDF using Uint8Array directly (zero FileReader.readAsDataURL)
      await loadVendorScript(
        `/assets/vendor/jspdf.umd.min.js?v=${ASSET_VER}`,
        () => typeof window.jspdf !== 'undefined' && typeof window.jspdf.jsPDF === 'function'
      );
      const { jsPDF } = window.jspdf;
      const getOrient = (page) => {
        if (orientationMode === 'portrait') return 'p';
        if (orientationMode === 'landscape') return 'l';
        return page.width > page.height ? 'l' : 'p';
      };

      let doc = null;
      const margin = 10;
      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        // Re-wrap if worker detached the original buffer
        const pageBytes =
          page.bytes.byteLength > 0 ? page.bytes : new Uint8Array(await items[i].blob.arrayBuffer());
        const orient = getOrient(page);
        if (i === 0) {
          doc = new jsPDF({ orientation: orient, format: 'a4', unit: 'mm' });
        } else {
          doc.addPage('a4', orient);
        }
        const pdfWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();
        const maxW = pdfWidth - margin * 2;
        const maxH = pageHeight - margin * 2;
        const imgW = Math.max(1, page.width);
        const imgH = Math.max(1, page.height);
        let finalW = maxW;
        let finalH = (imgH * maxW) / imgW;
        if (finalH > maxH) {
          finalH = maxH;
          finalW = (imgW * maxH) / imgH;
        }
        const x = margin + (maxW - finalW) / 2;
        const y = margin + (maxH - finalH) / 2;
        const imgFormat = page.mime === 'image/png' ? 'PNG' : page.mime === 'image/webp' ? 'WEBP' : 'JPEG';
        doc.addImage(pageBytes, imgFormat, x, y, finalW, finalH);
        if (typeof onProgress === 'function') {
          onProgress(Math.round(((i + 1) / pages.length) * 100));
        }
      }
      return new Blob([doc.output('arraybuffer')], { type: 'application/pdf' });
    }
  }

  // ── Gallery Event Delegation (Remove, Retry, Item Download) ──
  if (fileGallery) {
    fileGallery.addEventListener('click', async (e) => {
      const removeBtn = e.target.closest('.btn-remove');
      if (removeBtn && removeBtn.dataset.fileId) {
        removeFile(removeBtn.dataset.fileId);
        return;
      }

      const retryBtn = e.target.closest('.btn-retry');
      if (retryBtn && retryBtn.dataset.retryId) {
        const qItem = queuedFiles.find((q) => q.id === retryBtn.dataset.retryId);
        if (qItem && !qItem.processing) {
          qItem.error = false;
          qItem.results = null;
          renderGallery();
          await runConversionBatch();
        }
        return;
      }

      const dlBtn = e.target.closest('.btn-item-download');
      if (dlBtn && dlBtn.dataset.downloadId) {
        const qItem = queuedFiles.find((q) => q.id === dlBtn.dataset.downloadId);
        if (!qItem || !qItem.results || qItem.results.length === 0 || qItem.error) return;

        if (mode === 'pdf') {
          dlBtn.disabled = true;
          try {
            const pdfBlob = await buildPdfBlob([qItem.results[0]], getOrientationMode(), null, null);
            const pdfName = `${qItem.file.name.replace(/\.[^.]+$/, '')}.pdf`;
            triggerBlobDownload(pdfBlob, pdfName);
          } catch (err) {
            console.error('Single-item PDF build failed:', err);
            showToast(t.pdfNotLoaded || 'Failed to load PDF library.', 'error');
          } finally {
            dlBtn.disabled = false;
          }
          return;
        }

        if (qItem.results.length > 1) {
          dlBtn.disabled = true;
          try {
            const zipBlob = await buildZipBlob(qItem.results, null, null);
            const baseName = qItem.file.name.replace(/\.[^.]+$/, '');
            triggerBlobDownload(zipBlob, `${baseName}_pages.zip`);
          } catch (err) {
            console.error('Multi-page TIFF ZIP failed:', err);
            showToast(t.zipNotLoaded || 'Failed to build ZIP.', 'error');
          } finally {
            dlBtn.disabled = false;
          }
          return;
        }

        const singleOut = qItem.results[0];
        triggerBlobDownload(singleOut.blob, singleOut.name);
      }
    });
  }

  // ── Decode TIFF Pages (Worker + Main-Thread Fallback) ──
  function applyOrientationOnMainThread(ctx, orientation, targetW, targetH) {
    switch (orientation) {
      case 2:
        ctx.transform(-1, 0, 0, 1, targetW, 0);
        break;
      case 3:
        ctx.transform(-1, 0, 0, -1, targetW, targetH);
        break;
      case 4:
        ctx.transform(1, 0, 0, -1, 0, targetH);
        break;
      case 5:
        ctx.transform(0, 1, 1, 0, 0, 0);
        break;
      case 6:
        ctx.transform(0, 1, -1, 0, targetW, 0);
        break;
      case 7:
        ctx.transform(0, -1, -1, 0, targetW, targetH);
        break;
      case 8:
        ctx.transform(0, -1, 1, 0, 0, targetH);
        break;
      default:
        break;
    }
  }

  async function decodeTiffPages(file, signal, onProgress) {
    const buffer = await file.arrayBuffer();
    try {
      const res = await runWorkerTask('DECODE_TIFF', { buffer }, [buffer], { signal, onProgress });
      return res.pages;
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      await loadVendorScript(`/assets/vendor/utif.min.js?v=${ASSET_VER}`, () => typeof window.UTIF !== 'undefined');
      const fallbackBuf = await file.arrayBuffer();
      const ifds = window.UTIF.decode(fallbackBuf);
      if (!ifds || ifds.length === 0) throw new Error('Invalid TIFF file: no IFDs found');
      const fullRes = ifds.filter((ifd) => !(ifd.t254 && (ifd.t254[0] & 1) === 1));
      const candidates = fullRes.length > 0 ? fullRes : ifds;
      const pages = [];

      for (const ifd of candidates) {
        window.UTIF.decodeImage(fallbackBuf, ifd);
        const srcW = ifd.width;
        const srcH = ifd.height;
        if (!srcW || !srcH || srcW <= 0 || srcH <= 0) continue;

        const rawOrient = ifd.t274 && ifd.t274[0] ? ifd.t274[0] : 1;
        const orientation = rawOrient >= 1 && rawOrient <= 8 ? rawOrient : 1;
        const rgba = window.UTIF.toRGBA8(ifd);
        const swapDims = orientation >= 5 && orientation <= 8;
        const orientW = swapDims ? srcH : srcW;
        const orientH = swapDims ? srcW : srcH;
        const clamped = clampCanvasDimensions(orientW, orientH);

        const clampedView = new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength);
        const imgData = new ImageData(clampedView, srcW, srcH);

        if (typeof createImageBitmap === 'function') {
          const srcBmp = await createImageBitmap(imgData);
          const tmpCanvas = document.createElement('canvas');
          try {
            tmpCanvas.width = clamped.width;
            tmpCanvas.height = clamped.height;
            const ctx = tmpCanvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) throw new Error('Could not acquire 2D context for TIFF fallback');
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            applyOrientationOnMainThread(ctx, orientation, clamped.width, clamped.height);
            const drawW = swapDims ? clamped.height : clamped.width;
            const drawH = swapDims ? clamped.width : clamped.height;
            ctx.drawImage(srcBmp, 0, 0, drawW, drawH);
            const bmp = await createImageBitmap(tmpCanvas);
            pages.push({
              width: clamped.width,
              height: clamped.height,
              orientation,
              downscaled: clamped.downscaled,
              bitmap: bmp,
            });
          } finally {
            srcBmp.close();
            tmpCanvas.width = 0;
            tmpCanvas.height = 0;
          }
        } else {
          pages.push({
            width: srcW,
            height: srcH,
            orientation: 1,
            downscaled: false,
            rgbaBuffer: rgba.slice().buffer,
          });
        }
      }
      if (pages.length === 0) throw new Error('Invalid TIFF file: no valid image pages');
      return pages;
    }
  }

  // ── Batch Conversion Engine ────────────────────
  async function runConversionBatch() {
    if (queuedFiles.length === 0) return;

    activeAbortController = new AbortController();
    const { signal } = activeAbortController;
    let batchDownscaledNotified = false;

    const notifyDownscaledOnce = () => {
      if (!batchDownscaledNotified) {
        batchDownscaledNotified = true;
        showToast(t.downscaledNotice, 'info');
      }
    };

    convertBtn.disabled = true;
    if (convertBtnText) {
      convertBtnText.innerHTML = `<span class="spinner" style="margin-right:6px; vertical-align:middle;"></span>${escapeHtml(t.converting)}...`;
    }
    if (cancelBtn) cancelBtn.hidden = false;
    if (progressContainer) progressContainer.classList.add('visible');
    setProgress(0, `${t.converting} 0 ${t.of} ${queuedFiles.length}...`);

    const getBlob = async (imgObj, w, h, outMime, outQuality, cropRect = null) => {
      if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');

      if (outMime === 'image/x-icon' && !cropRect && mode !== 'bw' && mode !== 'watermark') {
        try {
          return await generateMultiSizeIco(imgObj);
        } catch (icoErr) {
          console.error('Multi-size ICO conversion error:', icoErr);
          return null;
        }
      }

      const clamped = clampCanvasDimensions(w, h);
      if (clamped.downscaled) notifyDownscaledOnce();
      const targetW = clamped.width;
      const targetH = clamped.height;

      const isBw = mode === 'bw';
      const needsReadback = isBw || outMime === 'image/tiff';

      try {
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d', needsReadback ? { willReadFrequently: true } : undefined);
        if (!ctx) throw new Error('Could not acquire 2D canvas context.');

        const supportsFilter = typeof ctx.filter === 'string';
        if (isBw && supportsFilter) {
          ctx.filter = 'grayscale(100%)';
        }
        if (outMime === 'image/jpeg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        if (cropRect) {
          ctx.drawImage(imgObj, cropRect.sx, cropRect.sy, cropRect.sw, cropRect.sh, 0, 0, targetW, targetH);
        } else {
          ctx.drawImage(imgObj, 0, 0, targetW, targetH);
        }

        if (supportsFilter) {
          ctx.filter = 'none';
        }

        if (isBw && !supportsFilter) {
          const imgData = ctx.getImageData(0, 0, targetW, targetH);
          let outBuffer = null;
          try {
            const wRes = await runWorkerTask(
              'GRAYSCALE_RGBA',
              { rgbaBuffer: imgData.data.buffer },
              [imgData.data.buffer],
              { signal }
            );
            outBuffer = wRes.rgbaBuffer;
          } catch (err) {
            if (err?.name === 'AbortError') throw err;
            const d = imgData.data;
            for (let k = 0; k < d.length; k += 4) {
              const g = Math.round(0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]);
              d[k] = g;
              d[k + 1] = g;
              d[k + 2] = g;
            }
          }
          if (outBuffer) {
            const processed = new ImageData(new Uint8ClampedArray(outBuffer), targetW, targetH);
            ctx.putImageData(processed, 0, 0);
          } else {
            ctx.putImageData(imgData, 0, 0);
          }
        }

        if (mode === 'watermark') {
          const wText = document.getElementById('watermarkText')?.value || '';
          const rawWSize = Math.max(1, parseInt(document.getElementById('watermarkSize')?.value, 10) || 32);
          const wPos = document.getElementById('watermarkPos')?.value || 'bottom-right';
          drawWatermarkOnContext(ctx, targetW, targetH, wText, rawWSize, wPos);
        }

        if (outMime === 'image/x-icon') {
          const tmpPng = await new Promise((res) => canvas.toBlob(res, 'image/png'));
          if (!tmpPng) return null;
          const tmpUrl = URL.createObjectURL(tmpPng);
          try {
            const tmpImg = await new Promise((res, rej) => {
              const el = new Image();
              el.onload = () => res(el);
              el.onerror = rej;
              el.src = tmpUrl;
            });
            return await generateMultiSizeIco(tmpImg);
          } finally {
            URL.revokeObjectURL(tmpUrl);
          }
        }

        if (outMime === 'image/tiff') {
          const imgData = ctx.getImageData(0, 0, targetW, targetH);
          try {
            const res = await runWorkerTask(
              'ENCODE_TIFF',
              { rgbaBuffer: imgData.data.buffer, width: targetW, height: targetH },
              [imgData.data.buffer],
              { signal }
            );
            return new Blob([res.tiffBuffer], { type: 'image/tiff' });
          } catch (err) {
            if (err?.name === 'AbortError') throw err;
            await loadVendorScript(`/assets/vendor/utif.min.js?v=${ASSET_VER}`, () => typeof window.UTIF !== 'undefined');
            const freshData = ctx.getImageData(0, 0, targetW, targetH);
            const tiffBuffer = window.UTIF.encodeImage(freshData.data, targetW, targetH);
            return new Blob([tiffBuffer], { type: 'image/tiff' });
          }
        }

        let effectiveMime = outMime;
        if (effectiveMime === 'image/avif' && !checkAvifSupport()) {
          effectiveMime = 'image/webp';
        }
        return await new Promise((res) => {
          canvas.toBlob(
            (b) => {
              if (!b && effectiveMime === 'image/avif') {
                canvas.toBlob((fallbackB) => res(fallbackB), 'image/webp', outQuality);
              } else {
                res(b);
              }
            },
            effectiveMime,
            effectiveMime !== 'image/png' ? outQuality : undefined
          );
        });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    };

    const compressToTargetBytes = async (imgObj, baseW, baseH, targetMime, targetBytes, itemIndex, totalItems) => {
      let unreachable = false;
      const onStepProgress = (subPct) => {
        const overall = ((itemIndex + subPct / 100) / Math.max(1, totalItems)) * 100;
        setProgress(overall, `${t.converting} ${itemIndex + 1} ${t.of} ${totalItems}...`);
      };

      // Try OffscreenCanvas worker COMPRESS_SEARCH first
      if (
        typeof OffscreenCanvas !== 'undefined' &&
        typeof createImageBitmap === 'function' &&
        targetMime !== 'image/x-icon' &&
        targetMime !== 'image/tiff' &&
        mode !== 'watermark' &&
        mode !== 'crop'
      ) {
        let bmp = null;
        try {
          bmp = await createImageBitmap(imgObj);
          const res = await runWorkerTask(
            'COMPRESS_SEARCH',
            {
              bitmap: bmp,
              width: baseW,
              height: baseH,
              mime: targetMime,
              targetBytes,
              initialQuality: 0.9,
              isBw: mode === 'bw',
            },
            [bmp],
            { signal, onProgress: onStepProgress }
          );
          bmp = null; // transferred
          if (res && res.blob) {
            if (res.downscaled) notifyDownscaledOnce();
            if (res.unreachable) showToast(t.targetSizeUnreachable, 'warning');
            return res.blob;
          }
        } catch (err) {
          if (err?.name === 'AbortError') throw err;
          // Fall back to main-thread search if OffscreenCanvas or codec is unsupported in worker
        } finally {
          if (bmp && typeof bmp.close === 'function') bmp.close();
        }
      }

      // Main-thread fallback with null guards & 4-step quality search at reduced scale
      let bestBlob = null;
      let smallestBlob = null;
      const trackSmallest = (b) => {
        if (b && (!smallestBlob || b.size < smallestBlob.size)) {
          smallestBlob = b;
        }
      };

      if (targetMime === 'image/png') {
        let scale = 1.0;
        let step = 0;
        while (scale >= 0.1) {
          if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
          step++;
          await new Promise((r) => setTimeout(r, 0));
          const b = await getBlob(
            imgObj,
            Math.max(1, Math.round(baseW * scale)),
            Math.max(1, Math.round(baseH * scale)),
            targetMime,
            1
          );
          if (!b) break;
          trackSmallest(b);
          onStepProgress(Math.min(95, step * 8));
          if (b.size <= targetBytes) {
            bestBlob = b;
            break;
          }
          scale *= 0.8;
        }
      } else {
        const firstBlob = await getBlob(imgObj, baseW, baseH, targetMime, 0.9);
        if (firstBlob) {
          trackSmallest(firstBlob);
          if (firstBlob.size <= targetBytes) {
            bestBlob = firstBlob;
          } else {
            let minQ = 0.01;
            let maxQ = 0.9;
            let q = 0.455;
            for (let attempt = 0; attempt < 6; attempt++) {
              if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
              await new Promise((r) => setTimeout(r, 0));
              const tempBlob = await getBlob(imgObj, baseW, baseH, targetMime, q);
              if (!tempBlob) break;
              trackSmallest(tempBlob);
              if (tempBlob.size <= targetBytes) {
                bestBlob = tempBlob;
                minQ = q;
              } else {
                maxQ = q;
              }
              q = (minQ + maxQ) / 2;
              onStepProgress(((attempt + 1) / 10) * 100);
            }

            if (!bestBlob) {
              let scale = 0.85;
              let scaleStep = 0;
              while (scale >= 0.1 && !bestBlob) {
                scaleStep++;
                const sw = Math.max(1, Math.round(baseW * scale));
                const sh = Math.max(1, Math.round(baseH * scale));
                let sMinQ = 0.05;
                let sMaxQ = 0.85;
                let sq = (sMinQ + sMaxQ) / 2;
                for (let iter = 0; iter < 4; iter++) {
                  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
                  await new Promise((r) => setTimeout(r, 0));
                  const scaledBlob = await getBlob(imgObj, sw, sh, targetMime, sq);
                  if (!scaledBlob) break;
                  trackSmallest(scaledBlob);
                  if (scaledBlob.size <= targetBytes) {
                    bestBlob = scaledBlob;
                    sMinQ = sq;
                  } else {
                    sMaxQ = sq;
                  }
                  sq = (sMinQ + sMaxQ) / 2;
                }
                onStepProgress(Math.min(98, 60 + scaleStep * 4));
                scale *= 0.8;
              }
            }
          }
        }
      }

      if (!bestBlob && smallestBlob) {
        bestBlob = smallestBlob;
        if (smallestBlob.size > targetBytes) unreachable = true;
      }
      if (unreachable) {
        showToast(t.targetSizeUnreachable, 'warning');
      }
      return bestBlob;
    };

    const processImageObject = async (imgObj, q, targetMime, targetExt, itemIndex, totalItems) => {
      const baseW = Math.max(1, imgObj.naturalWidth || imgObj.width || 800);
      const baseH = Math.max(1, imgObj.naturalHeight || imgObj.height || 800);

      if (mode === 'pdf') {
        const usePng = hasAlphaPixels(imgObj, baseW, baseH);
        const pdfImgMime = usePng ? 'image/png' : 'image/jpeg';
        const pdfImgExt = usePng ? 'png' : 'jpg';
        const outBlob = await getBlob(imgObj, baseW, baseH, pdfImgMime, 0.92);
        if (!outBlob) throw new Error('Failed to encode PDF page image');
        const clamped = clampCanvasDimensions(baseW, baseH);
        return {
          name: `${q.file.name.replace(/\.[^.]+$/, '')}.${pdfImgExt}`,
          blob: outBlob,
          size: outBlob.size,
          width: clamped.width,
          height: clamped.height,
        };
      }

      if (mode === 'resize') {
        const rWInput = document.getElementById('resizeWidth');
        const rHInput = document.getElementById('resizeHeight');
        const maintain = document.getElementById('maintainRatio') ? document.getElementById('maintainRatio').checked : true;
        const activePresetBtn = document.querySelector('.resize-preset-btn.active');
        const activePct = getPresetScale(activePresetBtn);

        let newW = parseFloat(rWInput?.value) || 0;
        let newH = parseFloat(rHInput?.value) || 0;

        if (maintain && queuedFiles.length > 1 && activePct > 0) {
          newW = Math.max(1, Math.round(baseW * activePct));
          newH = Math.max(1, Math.round(baseH * activePct));
        } else if (!newW && !newH) {
          newW = baseW;
          newH = baseH;
        } else if (maintain) {
          if (newW && !newH) {
            newH = Math.max(1, Math.round(baseH * (newW / baseW)));
          } else if (newH && !newW) {
            newW = Math.max(1, Math.round(baseW * (newH / baseH)));
          } else {
            const ratio = Math.min(newW / baseW, newH / baseH);
            newW = Math.max(1, Math.round(baseW * ratio));
            newH = Math.max(1, Math.round(baseH * ratio));
          }
        } else {
          if (!newW) newW = baseW;
          if (!newH) newH = baseH;
        }

        const qVal = LOSSY_MIMES.has(targetMime) && qualitySlider ? (parseInt(qualitySlider.value, 10) || 92) / 100 : 0.95;
        const outBlob = await getBlob(imgObj, newW, newH, targetMime, qVal);
        if (!outBlob) throw new Error('Resize output failed');
        const actualExt = outBlob.type === 'image/webp' && targetExt === 'avif' ? 'webp' : targetExt;
        return {
          name: `${q.file.name.replace(/\.[^.]+$/, '')}.${actualExt}`,
          blob: outBlob,
          size: outBlob.size,
        };
      }

      if (mode === 'crop') {
        const cropRatio = document.getElementById('cropRatio')?.value || '1:1';
        const cropRect = computePresetCropRect(baseW, baseH, cropRatio, {
          x: document.getElementById('cropX')?.value,
          y: document.getElementById('cropY')?.value,
          w: document.getElementById('cropW')?.value,
          h: document.getElementById('cropH')?.value,
        });
        const qVal = LOSSY_MIMES.has(targetMime) && qualitySlider ? (parseInt(qualitySlider.value, 10) || 92) / 100 : 0.95;
        const outBlob = await getBlob(imgObj, cropRect.sw, cropRect.sh, targetMime, qVal, cropRect);
        if (!outBlob) throw new Error('Crop output failed');
        const actualExt = outBlob.type === 'image/webp' && targetExt === 'avif' ? 'webp' : targetExt;
        return {
          name: `${q.file.name.replace(/\.[^.]+$/, '')}.${actualExt}`,
          blob: outBlob,
          size: outBlob.size,
        };
      }

      const hasSizePresets = document.querySelector('.size-presets, .preset-pill, .preset') !== null;
      const hasBodyTargetSize = document.body.hasAttribute('data-target-size');

      if (isCompression && (hasSizePresets || hasBodyTargetSize)) {
        let targetBytes;
        if (targetSizeValue === 'custom') {
          const rawStr = customSizeInput ? customSizeInput.value.trim() : '';
          let customVal = parseFloat(rawStr);
          if (rawStr !== '' && (!Number.isFinite(customVal) || customVal < 1)) {
            customVal = 1;
            if (customSizeInput) customSizeInput.value = '1';
            showToast(t.invalidTargetSize, 'warning');
          } else if (rawStr === '' || !Number.isFinite(customVal)) {
            customVal = 500;
          }
          targetBytes = customSizeUnit && customSizeUnit.value === 'MB' ? customVal * 1024 * 1024 : customVal * 1024;
        } else {
          targetBytes = (parseFloat(targetSizeValue) || 500) * 1024;
        }

        // Zero-inflation short-circuit
        const origMime = getEffectiveMime(q.file);
        if (mode === 'compress' && q.file.size <= targetBytes && origMime === targetMime) {
          return {
            name: q.file.name,
            blob: q.file,
            size: q.file.size,
          };
        }

        const outBlob = await compressToTargetBytes(imgObj, baseW, baseH, targetMime, targetBytes, itemIndex, totalItems);
        if (!outBlob) throw new Error('Compression produced null blob');
        const actualExt = outBlob.type === 'image/webp' && targetExt === 'avif' ? 'webp' : targetExt;
        return {
          name: `${q.file.name.replace(/\.[^.]+$/, '')}.${actualExt}`,
          blob: outBlob,
          size: outBlob.size,
        };
      }

      const defaultQ = QUALITY_DEFAULTS[targetMime] ?? 92;
      const selectedQ =
        LOSSY_MIMES.has(targetMime) && qualitySlider ? (parseInt(qualitySlider.value, 10) || defaultQ) / 100 : defaultQ / 100;
      const outBlob = await getBlob(imgObj, baseW, baseH, targetMime, selectedQ);
      if (!outBlob) throw new Error('Conversion produced null blob');
      const actualExt = outBlob.type === 'image/webp' && targetExt === 'avif' ? 'webp' : targetExt;
      return {
        name: `${q.file.name.replace(/\.[^.]+$/, '')}.${actualExt}`,
        blob: outBlob,
        size: outBlob.size,
      };
    };

    const loadImageFromBlob = (blob) =>
      new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(url);
          resolve(img);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('Failed to decode image'));
        };
        img.src = url;
      });

    const targetExtMap = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/avif': 'avif',
      'image/x-icon': 'ico',
      'image/tiff': 'tiff',
    };

    let lastTargetExt = 'jpg';
    let avifToastShown = false;
    let totalOrigSize = 0;
    let totalNewSize = 0;
    let failedCount = 0;
    let attemptedCount = queuedFiles.length;
    convertedFiles = [];

    try {
      for (let i = 0; i < queuedFiles.length; i++) {
        if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
        const q = queuedFiles[i];

        let targetMime = selectedMime;
        if (isCompression) {
          if (document.body.dataset.targetMime) {
            targetMime = document.body.dataset.targetMime;
          } else {
            const origType = getEffectiveMime(q.file);
            if (origType === 'image/png') targetMime = 'image/png';
            else if (origType === 'image/webp') targetMime = 'image/webp';
            else targetMime = 'image/jpeg';
          }
        }
        if (mode === 'pdf') {
          targetMime = 'image/jpeg';
        }

        if (targetMime === 'image/avif' && !checkAvifSupport()) {
          if (!avifToastShown) {
            avifToastShown = true;
            showToast(t.avifNotSupported, 'info');
          }
          targetMime = 'image/webp';
        }

        const targetExt = targetExtMap[targetMime] || 'jpg';
        lastTargetExt = targetExt;

        // Skip already-succeeded items (e.g. during single-item Retry)
        if (q.results && q.results.length > 0 && !q.error) {
          totalOrigSize += q.file.size;
          q.results.forEach((r) => {
            convertedFiles.push({ id: q.id, queueId: q.id, ...r });
            totalNewSize += r.size;
          });
          setProgress(((i + 1) / queuedFiles.length) * 100, `${t.converting} ${i + 1} ${t.of} ${queuedFiles.length}...`);
          continue;
        }

        // If previously failed and not explicitly retried, keep failed state
        if (q.error) {
          failedCount++;
          setProgress(((i + 1) / queuedFiles.length) * 100, `${t.converting} ${i + 1} ${t.of} ${queuedFiles.length}...`);
          continue;
        }

        q.processing = true;
        renderGallery();

        try {
          await new Promise((r) => setTimeout(r, 10));
          if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');

          const ext = (q.file.name.split('.').pop() || '').toLowerCase();
          const isHeic = ext === 'heic' || ext === 'heif' || q.file.type === 'image/heic' || q.file.type === 'image/heif';
          const isTiff = ext === 'tiff' || ext === 'tif' || q.file.type === 'image/tiff';

          // Direct zero-re-encode JPEG passthrough in jpg-to-pdf mode (only when EXIF orientation === 1)
          if (
            mode === 'pdf' &&
            (q.file.type === 'image/jpeg' || ext === 'jpg' || ext === 'jpeg') &&
            !isHeic &&
            !isTiff &&
            (await getJpegExifOrientation(q.file)) === 1
          ) {
            const dims = await getImageDimensionsFromBlob(q.file);
            q.results = [
              {
                name: q.file.name,
                blob: q.file,
                size: q.file.size,
                width: dims.width,
                height: dims.height,
              },
            ];
            q.error = false;
            q.processing = false;
            totalOrigSize += q.file.size;
            convertedFiles.push({ id: q.id, queueId: q.id, ...q.results[0] });
            totalNewSize += q.file.size;
            renderGallery();
            setProgress(((i + 1) / queuedFiles.length) * 100, `${t.converting} ${i + 1} ${t.of} ${queuedFiles.length}...`);
            continue;
          }

          if (isTiff) {
            setProgress(((i + 0.1) / queuedFiles.length) * 100, t.decodingTiff || 'Decoding TIFF...');
            const pages = await decodeTiffPages(q.file, signal, (p) => {
              const overall = ((i + p / 100) / queuedFiles.length) * 100;
              setProgress(overall, `${t.converting} ${i + 1} ${t.of} ${queuedFiles.length}...`);
            });
            if (pages.some((p) => p.downscaled)) notifyDownscaledOnce();
            if (pages.length > 1) {
              showToast(formatTiffMultiPageNotice(lang, pages.length), 'info');
            }

            const baseName = q.file.name.replace(/\.[^.]+$/, '');
            const pageResults = [];
            for (let pIdx = 0; pIdx < pages.length; pIdx++) {
              if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
              const page = pages[pIdx];
              let imgObj = null;
              let createdBmp = null;
              const tmpC = document.createElement('canvas');
              try {
                if (page.bitmap) {
                  imgObj = page.bitmap;
                  createdBmp = page.bitmap;
                } else if (page.rgbaBuffer) {
                  const imgData = new ImageData(new Uint8ClampedArray(page.rgbaBuffer), page.width, page.height);
                  if (typeof createImageBitmap === 'function') {
                    createdBmp = await createImageBitmap(imgData);
                    imgObj = createdBmp;
                  } else {
                    tmpC.width = page.width;
                    tmpC.height = page.height;
                    const tctx = tmpC.getContext('2d');
                    if (!tctx) throw new Error('Canvas context unavailable');
                    tctx.putImageData(imgData, 0, 0);
                    imgObj = tmpC;
                  }
                }
                const outItem = await processImageObject(imgObj, q, targetMime, targetExt, i, queuedFiles.length);
                const extPart = outItem.name.includes('.') ? outItem.name.slice(outItem.name.lastIndexOf('.')) : `.${targetExt}`;
                outItem.name = pages.length === 1 ? `${baseName}${extPart}` : `${baseName}_page_${pIdx + 1}${extPart}`;
                pageResults.push(outItem);
              } finally {
                if (createdBmp && typeof createdBmp.close === 'function') createdBmp.close();
                tmpC.width = 0;
                tmpC.height = 0;
              }
            }

            q.results = pageResults;
            q.error = false;
            q.processing = false;
            totalOrigSize += q.file.size;
            pageResults.forEach((r) => {
              convertedFiles.push({ id: q.id, queueId: q.id, ...r });
              totalNewSize += r.size;
            });
          } else {
            let sourceBlob = q.file;
            if (isHeic) {
              setProgress(((i + 0.1) / queuedFiles.length) * 100, t.decodingHeic || 'Decoding HEIC...');
              await loadVendorScript(
                `/assets/vendor/heic2any.min.js?v=${ASSET_VER}`,
                () => typeof window.heic2any !== 'undefined'
              );
              if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
              const losslessTarget = ['image/png', 'image/webp', 'image/tiff', 'image/x-icon'].includes(targetMime);
              const conversionResult = await window.heic2any({
                blob: q.file,
                toType: losslessTarget ? 'image/png' : 'image/jpeg',
                quality: 0.92,
              });
              sourceBlob = Array.isArray(conversionResult) ? conversionResult[0] : conversionResult;
            }

            const imgObj = await loadImageFromBlob(sourceBlob);
            const outItem = await processImageObject(imgObj, q, targetMime, targetExt, i, queuedFiles.length);
            q.results = [outItem];
            q.error = false;
            q.processing = false;
            totalOrigSize += q.file.size;
            convertedFiles.push({ id: q.id, queueId: q.id, ...outItem });
            totalNewSize += outItem.size;
          }
        } catch (err) {
          if (err?.name === 'AbortError') {
            q.processing = false;
            renderGallery();
            throw err;
          }
          console.error(`Failed to convert image ${q.file.name}:`, err);
          q.processing = false;
          q.results = null;
          q.error = true;
          failedCount++;
        }

        renderGallery();
        setProgress(((i + 1) / queuedFiles.length) * 100, `${t.converting} ${i + 1} ${t.of} ${queuedFiles.length}...`);
      }
    } catch (batchErr) {
      if (batchErr?.name === 'AbortError') {
        activeAbortController = null;
        if (cancelBtn) cancelBtn.hidden = true;
        convertBtn.disabled = false;
        if (convertBtnText) convertBtnText.textContent = initialConvertLabel;
        if (progressContainer) progressContainer.classList.remove('visible');
        setProgress(0, '');

        convertedFiles = [];
        let rebuiltOrigSize = 0;
        let rebuiltNewSize = 0;
        for (const q of queuedFiles) {
          if (!q.error && Array.isArray(q.results) && q.results.length > 0) {
            rebuiltOrigSize += q.file.size;
            for (const r of q.results) {
              convertedFiles.push({ id: q.id, queueId: q.id, ...r });
              rebuiltNewSize += r.size;
            }
          }
        }

        if (convertedFiles.length === 0) {
          clearBeforeAfterComparison();
          if (resultCard) {
            resultCard.classList.remove('visible');
            resultCard.classList.remove('success-anim');
          }
          if (copyBtn) copyBtn.style.display = 'none';
        } else {
          if (!(isCompression && convertedFiles.length === 1 && queuedFiles.length === 1 && !queuedFiles[0].error)) {
            clearBeforeAfterComparison();
          }
          updateResultSummaryUI(rebuiltOrigSize, rebuiltNewSize);
          if (resultCard) {
            resultCard.classList.add('visible');
          }
        }

        renderGallery();
        return;
      }
      console.error('Unexpected batch error:', batchErr);
    } finally {
      activeAbortController = null;
      if (cancelBtn) cancelBtn.hidden = true;
      canvas.width = 0;
      canvas.height = 0;
    }

    if (convertBtnText) convertBtnText.textContent = initialConvertLabel;
    setProgress(100, '');

    // ── Batch Summary Gate ─────────────────────────
    if (convertedFiles.length === 0) {
      clearBeforeAfterComparison();
      if (resultCard) {
        resultCard.classList.remove('visible');
        resultCard.classList.remove('success-anim');
      }
      if (progressContainer) progressContainer.classList.remove('visible');
      showToast(t.allFailed, 'error');
      const firstRetry = fileGallery?.querySelector('.btn-retry:not([hidden])') || fileGallery?.querySelector('.file-item');
      if (firstRetry && typeof firstRetry.focus === 'function') firstRetry.focus();
      return;
    }

    updateResultSummaryUI(totalOrigSize, totalNewSize, lastTargetExt);

    // Before/After visual comparison ONLY for single-file compress mode
    if (isCompression && convertedFiles.length === 1 && queuedFiles.length === 1 && !queuedFiles[0].error) {
      let baContainer = document.getElementById('beforeAfterContainer');
      if (!baContainer && resultCard) {
        baContainer = document.createElement('div');
        baContainer.id = 'beforeAfterContainer';
        baContainer.className = 'ba-container';
        resultCard.insertBefore(baContainer, resultCard.querySelector('.action-row'));
      }
      if (baContainer) {
        baContainer.querySelectorAll('img').forEach((img) => {
          if (img.src && img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
        });
        const origUrl = URL.createObjectURL(queuedFiles[0].file);
        const newUrl = URL.createObjectURL(convertedFiles[0].blob);
        baContainer.innerHTML = `
          <img src="${origUrl}" class="ba-img ba-img-orig" alt="Original image preview before compression" />
          <div class="ba-label ba-label-orig">${escapeHtml(t.original || 'Original')}</div>
          <img id="afterImg" src="${newUrl}" class="ba-img ba-img-new" alt="Optimized image preview after compression" />
          <div class="ba-label ba-label-new">${escapeHtml(t.processed || 'Optimized')}</div>
          <div id="baLine" class="ba-line">
            <div class="ba-slider-thumb">
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6366f1" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
            </div>
          </div>
          <input type="range" class="ba-slider" id="baSlider" min="0" max="100" value="50" aria-label="Comparison slider">
        `;
        const slider = baContainer.querySelector('.ba-slider');
        const afterImg = baContainer.querySelector('#afterImg');
        const baLine = baContainer.querySelector('#baLine');
        if (slider && afterImg && baLine) {
          slider.addEventListener('input', (ev) => {
            const val = ev.target.value;
            afterImg.style.clipPath = `inset(0 0 0 ${val}%)`;
            baLine.style.left = `${val}%`;
          });
        }
      }
    } else {
      clearBeforeAfterComparison();
    }

    if (resultCard) {
      resultCard.classList.add('visible');
      resultCard.classList.add('success-anim');
    }

    if (failedCount > 0) {
      showToast(
        (t.partialFailed || '{failed} of {total} files failed to process.')
          .replace('{failed}', String(failedCount))
          .replace('{total}', String(attemptedCount)),
        'warning'
      );
    } else {
      showToast(t.success, 'success');
    }

    setTimeout(() => {
      if (progressContainer) progressContainer.classList.remove('visible');
    }, 1000);

    setTimeout(() => {
      scrollIntoViewIfNeeded(downloadBtn || resultCard);
    }, 250);
  }

  convertBtn.addEventListener('click', runConversionBatch);

  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      if (activeAbortController) {
        activeAbortController.abort();
        terminateAndRespawnWorker();
        showToast(t.cancelled || 'Conversion cancelled.', 'info');
      }
    });
  }

  // ── Clipboard Copy (with Clamping & Zero-Teardown) ──
  const getPngBlobForClipboard = async (blob) => {
    if (blob.type === 'image/png') return blob;
    const url = URL.createObjectURL(blob);
    const c = document.createElement('canvas');
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      const nw = img.naturalWidth || img.width || 1;
      const nh = img.naturalHeight || img.height || 1;
      const clamped = clampCanvasDimensions(nw, nh);
      c.width = clamped.width;
      c.height = clamped.height;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('Could not acquire 2D canvas context.');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, clamped.width, clamped.height);
      const pngBlob = await new Promise((res) => c.toBlob(res, 'image/png'));
      if (!pngBlob) throw new Error('Canvas PNG export failed');
      return pngBlob;
    } finally {
      URL.revokeObjectURL(url);
      c.width = 0;
      c.height = 0;
    }
  };

  if (copyBtn) {
    copyBtn.addEventListener('click', async () => {
      if (convertedFiles.length !== 1) return;
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        showToast(t.copyNotSupported, 'error');
        return;
      }
      try {
        const pngBlob = await getPngBlobForClipboard(convertedFiles[0].blob);
        const item = new ClipboardItem({ 'image/png': pngBlob });
        await navigator.clipboard.write([item]);
        copyBtn.classList.add('success');
        const origIcon = copyBtn.innerHTML;
        copyBtn.innerHTML =
          '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>';
        showToast(t.copiedClipboard, 'success');
        setTimeout(() => {
          copyBtn.classList.remove('success');
          copyBtn.innerHTML = origIcon;
        }, 2000);
      } catch (err) {
        console.warn('Clipboard write failed:', err);
        showToast(t.copyBlocked, 'error');
      }
    });
  }

  // ── Download All (Single / ZIP / PDF with Error Recovery) ──
  if (downloadBtn) {
    downloadBtn.addEventListener('click', async () => {
      if (convertedFiles.length === 0) return;

      const defaultDlText = downloadText ? downloadText.textContent : t.download;

      if (mode === 'pdf') {
        downloadBtn.disabled = true;
        try {
          if (downloadText) downloadText.textContent = t.buildingPdf || 'Building PDF...';
          if (progressContainer) progressContainer.classList.add('visible');
          setProgress(5, t.buildingPdf || 'Building PDF...');
          const pdfBlob = await buildPdfBlob(convertedFiles, getOrientationMode(), null, (pct) => {
            setProgress(pct, t.buildingPdf || 'Building PDF...');
          });
          const pdfFileName =
            convertedFiles.length === 1
              ? `${convertedFiles[0].name.replace(/\.[^.]+$/, '')}.pdf`
              : t.pdfFilename || 'ImgLab_Converted_Documents.pdf';
          triggerBlobDownload(pdfBlob, pdfFileName);
        } catch (err) {
          console.error('PDF generation failed:', err);
          showToast(t.pdfNotLoaded || 'Failed to load PDF library.', 'error');
        } finally {
          downloadBtn.disabled = false;
          if (downloadText) downloadText.textContent = defaultDlText;
          if (progressContainer) progressContainer.classList.remove('visible');
          setProgress(0, '');
        }
        return;
      }

      if (convertedFiles.length === 1) {
        triggerBlobDownload(convertedFiles[0].blob, convertedFiles[0].name);
        return;
      }

      downloadBtn.disabled = true;
      try {
        if (downloadText) downloadText.textContent = `${t.zipping} 0%...`;
        if (progressContainer) progressContainer.classList.add('visible');
        setProgress(0, `${t.zipping} 0%...`);
        const zipBlob = await buildZipBlob(convertedFiles, null, (pct) => {
          if (downloadText) downloadText.textContent = `${t.zipping} ${pct}%...`;
          setProgress(pct, `${t.zipping} ${pct}%...`);
        });
        const zipName = isCompression
          ? t.zipCompressedFilename || 'Compressed_Images.zip'
          : t.zipConvertedFilename || 'Converted_Images.zip';
        triggerBlobDownload(zipBlob, zipName);
      } catch (err) {
        console.error('ZIP generation failed:', err);
        showToast(t.zipNotLoaded || 'Failed to load ZIP library.', 'error');
      } finally {
        downloadBtn.disabled = false;
        if (downloadText) downloadText.textContent = defaultDlText;
        if (progressContainer) progressContainer.classList.remove('visible');
        setProgress(0, '');
      }
    });
  }
}
