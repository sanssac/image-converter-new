/**
 * Interactive Visual & Touch Crop Preview Module
 */

export function computePresetCropRect(baseW, baseH, ratioStr, customInputs = {}) {
  let cX = 0;
  let cY = 0;
  let cW = baseW;
  let cH = baseH;

  if (ratioStr === '1:1') {
    const dim = Math.min(baseW, baseH);
    cX = Math.round((baseW - dim) / 2);
    cY = Math.round((baseH - dim) / 2);
    cW = dim;
    cH = dim;
  } else if (ratioStr === '16:9') {
    if (baseW / baseH > 16 / 9) {
      cW = Math.round(baseH * (16 / 9));
      cX = Math.round((baseW - cW) / 2);
    } else {
      cH = Math.round(baseW * (9 / 16));
      cY = Math.round((baseH - cH) / 2);
    }
  } else if (ratioStr === '4:3') {
    if (baseW / baseH > 4 / 3) {
      cW = Math.round(baseH * (4 / 3));
      cX = Math.round((baseW - cW) / 2);
    } else {
      cH = Math.round(baseW * (3 / 4));
      cY = Math.round((baseH - cH) / 2);
    }
  } else if (ratioStr === '9:16') {
    if (baseW / baseH > 9 / 16) {
      cW = Math.round(baseH * (9 / 16));
      cX = Math.round((baseW - cW) / 2);
    } else {
      cH = Math.round(baseW * (16 / 9));
      cY = Math.round((baseH - cH) / 2);
    }
  } else if (ratioStr === '3:2') {
    if (baseW / baseH > 3 / 2) {
      cW = Math.round(baseH * (3 / 2));
      cX = Math.round((baseW - cW) / 2);
    } else {
      cH = Math.round(baseW * (2 / 3));
      cY = Math.round((baseH - cH) / 2);
    }
  } else if (ratioStr === 'custom') {
    const rawX = parseInt(customInputs.x, 10) || 0;
    const rawY = parseInt(customInputs.y, 10) || 0;
    const rawW = parseInt(customInputs.w, 10) || baseW;
    const rawH = parseInt(customInputs.h, 10) || baseH;
    cX = Math.max(0, Math.min(baseW - 1, rawX));
    cY = Math.max(0, Math.min(baseH - 1, rawY));
    cW = Math.max(1, Math.min(baseW - cX, rawW));
    cH = Math.max(1, Math.min(baseH - cY, rawH));
  }

  return { sx: cX, sy: cY, sw: cW, sh: cH };
}

export function createCropPreview({ onCropChange } = {}) {
  const controlsEl = document.getElementById('cropControls');
  const ratioSelect = document.getElementById('cropRatio');
  const customInputsWrap = document.getElementById('customCropInputs');
  const cropXEl = document.getElementById('cropX');
  const cropYEl = document.getElementById('cropY');
  const cropWEl = document.getElementById('cropW');
  const cropHEl = document.getElementById('cropH');

  if (!controlsEl || !ratioSelect) {
    return { setFile: () => {}, clear: () => {}, refresh: () => {} };
  }

  let container = document.getElementById('cropPreviewContainer');
  let canvas = document.getElementById('cropPreviewCanvas');
  if (!container) {
    container = document.createElement('div');
    container.id = 'cropPreviewContainer';
    container.className = 'crop-preview-container';
    container.hidden = true;
    controlsEl.appendChild(container);
  }
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'cropPreviewCanvas';
    canvas.className = 'crop-preview-canvas';
    container.appendChild(canvas);
  }
  canvas.style.touchAction = 'none';

  let currentImg = null;
  let currentUrl = '';
  let natW = 0;
  let natH = 0;
  let rect = { sx: 0, sy: 0, sw: 0, sh: 0 };
  let dragMode = null; // 'move' | 'nw' | 'ne' | 'sw' | 'se'
  let dragStart = null;
  let displayScale = 1;

  const getCustomValues = () => ({
    x: cropXEl ? cropXEl.value : '0',
    y: cropYEl ? cropYEl.value : '0',
    w: cropWEl ? cropWEl.value : '',
    h: cropHEl ? cropHEl.value : '',
  });

  const syncCustomVisibility = () => {
    if (customInputsWrap) {
      customInputsWrap.style.display = ratioSelect.value === 'custom' ? 'grid' : 'none';
    }
  };

  const syncInputsFromRect = () => {
    if (cropXEl) cropXEl.value = String(Math.round(rect.sx));
    if (cropYEl) cropYEl.value = String(Math.round(rect.sy));
    if (cropWEl) cropWEl.value = String(Math.round(rect.sw));
    if (cropHEl) cropHEl.value = String(Math.round(rect.sh));
  };

  const render = () => {
    if (!currentImg || natW <= 0 || natH <= 0) {
      container.hidden = true;
      canvas.width = 0;
      canvas.height = 0;
      return;
    }
    container.hidden = false;
    const maxW = Math.min(540, Math.max(260, container.clientWidth ? container.clientWidth - 16 : 500));
    const maxH = 300;
    displayScale = Math.min(maxW / natW, maxH / natH, 1);
    const drawW = Math.max(1, Math.round(natW * displayScale));
    const drawH = Math.max(1, Math.round(natH * displayScale));

    if (canvas.width !== drawW || canvas.height !== drawH) {
      canvas.width = drawW;
      canvas.height = drawH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, drawW, drawH);
    ctx.drawImage(currentImg, 0, 0, drawW, drawH);

    const rx = rect.sx * displayScale;
    const ry = rect.sy * displayScale;
    const rw = Math.max(2, rect.sw * displayScale);
    const rh = Math.max(2, rect.sh * displayScale);

    // Dim outside crop rectangle
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(0, 0, drawW, ry);
    ctx.fillRect(0, ry + rh, drawW, drawH - (ry + rh));
    ctx.fillRect(0, ry, rx, rh);
    ctx.fillRect(rx + rw, ry, drawW - (rx + rw), rh);

    // Crop border & thirds grid
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 2;
    ctx.strokeRect(rx, ry, rw, rh);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rx + rw / 3, ry);
    ctx.lineTo(rx + rw / 3, ry + rh);
    ctx.moveTo(rx + (2 * rw) / 3, ry);
    ctx.lineTo(rx + (2 * rw) / 3, ry + rh);
    ctx.moveTo(rx, ry + rh / 3);
    ctx.lineTo(rx + rw, ry + rh / 3);
    ctx.moveTo(rx, ry + (2 * rh) / 3);
    ctx.lineTo(rx + rw, ry + (2 * rh) / 3);
    ctx.stroke();

    // Corner handles
    const handleSize = 10;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 2;
    [
      [rx, ry],
      [rx + rw, ry],
      [rx, ry + rh],
      [rx + rw, ry + rh],
    ].forEach(([hx, hy]) => {
      ctx.fillRect(hx - handleSize / 2, hy - handleSize / 2, handleSize, handleSize);
      ctx.strokeRect(hx - handleSize / 2, hy - handleSize / 2, handleSize, handleSize);
    });
  };

  const recomputeFromControls = () => {
    syncCustomVisibility();
    if (natW > 0 && natH > 0) {
      rect = computePresetCropRect(natW, natH, ratioSelect.value, getCustomValues());
      render();
    }
  };

  const getCanvasPoint = (ev) => {
    const b = canvas.getBoundingClientRect();
    const x = ((ev.clientX - b.left) / Math.max(1, b.width)) * canvas.width;
    const y = ((ev.clientY - b.top) / Math.max(1, b.height)) * canvas.height;
    return { x, y };
  };

  canvas.addEventListener('pointerdown', (ev) => {
    if (!currentImg || natW <= 0 || natH <= 0) return;
    const pt = getCanvasPoint(ev);
    const rx = rect.sx * displayScale;
    const ry = rect.sy * displayScale;
    const rw = rect.sw * displayScale;
    const rh = rect.sh * displayScale;
    const tol = 16;

    if (Math.abs(pt.x - rx) <= tol && Math.abs(pt.y - ry) <= tol) dragMode = 'nw';
    else if (Math.abs(pt.x - (rx + rw)) <= tol && Math.abs(pt.y - ry) <= tol) dragMode = 'ne';
    else if (Math.abs(pt.x - rx) <= tol && Math.abs(pt.y - (ry + rh)) <= tol) dragMode = 'sw';
    else if (Math.abs(pt.x - (rx + rw)) <= tol && Math.abs(pt.y - (ry + rh)) <= tol) dragMode = 'se';
    else if (pt.x >= rx && pt.x <= rx + rw && pt.y >= ry && pt.y <= ry + rh) dragMode = 'move';
    else return;

    dragStart = {
      px: pt.x / displayScale,
      py: pt.y / displayScale,
      origRect: { ...rect },
    };
    canvas.setPointerCapture(ev.pointerId);
  });

  canvas.addEventListener('pointermove', (ev) => {
    if (!dragMode || !dragStart) return;
    const pt = getCanvasPoint(ev);
    const ix = pt.x / displayScale;
    const iy = pt.y / displayScale;
    const dx = ix - dragStart.px;
    const dy = iy - dragStart.py;
    const o = dragStart.origRect;

    if (dragMode === 'move') {
      rect.sx = Math.max(0, Math.min(natW - o.sw, Math.round(o.sx + dx)));
      rect.sy = Math.max(0, Math.min(natH - o.sh, Math.round(o.sy + dy)));
    } else {
      let nx = o.sx;
      let ny = o.sy;
      let nw = o.sw;
      let nh = o.sh;
      if (dragMode.includes('e')) {
        nw = Math.max(10, Math.min(natW - nx, Math.round(o.sw + dx)));
      }
      if (dragMode.includes('s')) {
        nh = Math.max(10, Math.min(natH - ny, Math.round(o.sh + dy)));
      }
      if (dragMode.includes('w')) {
        const maxDx = o.sw - 10;
        const clampedDx = Math.max(-o.sx, Math.min(maxDx, Math.round(dx)));
        nx = o.sx + clampedDx;
        nw = o.sw - clampedDx;
      }
      if (dragMode.includes('n')) {
        const maxDy = o.sh - 10;
        const clampedDy = Math.max(-o.sy, Math.min(maxDy, Math.round(dy)));
        ny = o.sy + clampedDy;
        nh = o.sh - clampedDy;
      }
      rect = { sx: nx, sy: ny, sw: nw, sh: nh };
    }

    if (ratioSelect.value !== 'custom') {
      ratioSelect.value = 'custom';
      syncCustomVisibility();
    }
    syncInputsFromRect();
    render();
    if (typeof onCropChange === 'function') onCropChange();
  });

  const endDrag = (ev) => {
    if (dragMode) {
      dragMode = null;
      dragStart = null;
      try {
        canvas.releasePointerCapture(ev.pointerId);
      } catch {}
    }
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  ratioSelect.addEventListener('change', recomputeFromControls);
  [cropXEl, cropYEl, cropWEl, cropHEl].forEach((el) => {
    if (el) el.addEventListener('input', recomputeFromControls);
  });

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
      recomputeFromControls();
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

  syncCustomVisibility();
  return { setFile, clear, refresh: recomputeFromControls };
}
