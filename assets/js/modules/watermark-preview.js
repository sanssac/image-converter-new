/**
 * Live Watermark Preview Canvas Module
 */

export function drawWatermarkOnContext(ctx, targetW, targetH, text, rawSize, pos) {
  const wText = (text || '').trim();
  if (!wText) return;

  const clampedRawSize = Math.max(1, parseInt(rawSize, 10) || 32);
  const scaleFactor = Math.max(1, Math.min(targetW, targetH) / 800);
  const wSize = Math.max(1, Math.round(clampedRawSize * scaleFactor));
  const padding = Math.round(20 * scaleFactor);
  const maxTextW = Math.max(20, targetW - padding * 2);

  ctx.save();
  ctx.font = `bold ${wSize}px sans-serif`;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';

  const metrics = ctx.measureText(wText);
  const drawTextW = Math.min(metrics.width, maxTextW);

  let wx = padding;
  let wy = padding + wSize;
  if (pos === 'bottom-right') {
    wx = targetW - drawTextW - padding;
    wy = targetH - padding;
  } else if (pos === 'bottom-left') {
    wx = padding;
    wy = targetH - padding;
  } else if (pos === 'top-right') {
    wx = targetW - drawTextW - padding;
    wy = padding + wSize;
  } else if (pos === 'top-left') {
    wx = padding;
    wy = padding + wSize;
  } else if (pos === 'center') {
    wx = (targetW - drawTextW) / 2;
    wy = (targetH + wSize) / 2;
  }

  wx = Math.max(padding, Math.min(Math.max(padding, targetW - padding), wx));
  wy = Math.max(wSize, Math.min(targetH - Math.round(padding / 2), wy));

  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = Math.round(6 * scaleFactor);
  ctx.shadowOffsetX = Math.round(2 * scaleFactor);
  ctx.shadowOffsetY = Math.round(2 * scaleFactor);

  ctx.fillText(wText, wx, wy, maxTextW);
  ctx.restore();
}

export function createWatermarkPreview() {
  const controlsEl = document.getElementById('watermarkControls');
  const textEl = document.getElementById('watermarkText');
  const sizeEl = document.getElementById('watermarkSize');
  const posEl = document.getElementById('watermarkPos');

  if (!controlsEl || !textEl || !sizeEl || !posEl) {
    return { setFile: () => {}, clear: () => {}, refresh: () => {} };
  }

  if (!sizeEl.getAttribute('min')) {
    sizeEl.setAttribute('min', '1');
  }

  let container = document.getElementById('watermarkPreviewContainer');
  let canvas = document.getElementById('watermarkPreviewCanvas');
  if (!container) {
    container = document.createElement('div');
    container.id = 'watermarkPreviewContainer';
    container.className = 'watermark-preview-container';
    container.hidden = true;
    controlsEl.appendChild(container);
  }
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'watermarkPreviewCanvas';
    canvas.className = 'watermark-preview-canvas';
    container.appendChild(canvas);
  }

  let currentImg = null;
  let currentUrl = '';
  let natW = 0;
  let natH = 0;

  const render = () => {
    if (!currentImg || natW <= 0 || natH <= 0) {
      container.hidden = true;
      canvas.width = 0;
      canvas.height = 0;
      return;
    }
    container.hidden = false;
    const maxW = Math.min(540, Math.max(260, container.clientWidth ? container.clientWidth - 16 : 500));
    const maxH = 280;
    const scale = Math.min(maxW / natW, maxH / natH, 1);
    const drawW = Math.max(1, Math.round(natW * scale));
    const drawH = Math.max(1, Math.round(natH * scale));

    if (canvas.width !== drawW || canvas.height !== drawH) {
      canvas.width = drawW;
      canvas.height = drawH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, drawW, drawH);
    ctx.drawImage(currentImg, 0, 0, drawW, drawH);

    // Scale rawSize proportionally for preview so preview matches output proportions
    const rawSize = Math.max(1, parseInt(sizeEl.value, 10) || 32);
    const outScale = Math.max(1, Math.min(natW, natH) / 800);
    const previewSize = Math.max(1, Math.round(rawSize * outScale * (Math.min(drawW, drawH) / Math.min(natW, natH))));
    drawWatermarkOnContext(ctx, drawW, drawH, textEl.value, previewSize, posEl.value);
  };

  sizeEl.addEventListener('input', () => {
    const parsed = parseInt(sizeEl.value, 10);
    if (sizeEl.value !== '' && Number.isFinite(parsed) && parsed < 1) {
      sizeEl.value = '1';
    }
    render();
  });
  textEl.addEventListener('input', render);
  posEl.addEventListener('change', render);

  const clear = () => {
    if (currentUrl) {
      URL.revokeObjectURL(currentUrl);
      currentUrl = '';
    }
    currentImg = null;
    natW = 0;
    natH = 0;
    container.hidden = true;
    canvas.width = 0;
    canvas.height = 0;
  };

  const setFile = (file) => {
    if (!file || /\.(heic|heif|tiff?)$/i.test(file.name)) {
      clear();
      return;
    }
    if (currentUrl) {
      URL.revokeObjectURL(currentUrl);
      currentUrl = '';
    }
    const url = URL.createObjectURL(file);
    currentUrl = url;
    const img = new Image();
    img.onload = () => {
      if (currentUrl !== url) return;
      URL.revokeObjectURL(url);
      currentUrl = '';
      currentImg = img;
      natW = img.naturalWidth || img.width || 0;
      natH = img.naturalHeight || img.height || 0;
      render();
    };
    img.onerror = () => {
      if (currentUrl === url) {
        URL.revokeObjectURL(url);
        currentUrl = '';
      }
      clear();
    };
    img.src = url;
  };

  return { setFile, clear, refresh: render };
}
