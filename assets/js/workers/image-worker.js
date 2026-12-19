/* Classic Web Worker for Image Lab Converter (v=20261219) */

const MAX_DIM = 8192;
const MAX_PIXELS = 16777216;
const ASSET_VER = '20261219';

function clampCanvasDimensions(w, h) {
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

function ensureUtif() {
  if (typeof self.UTIF === 'undefined') {
    importScripts(`/assets/vendor/utif.min.js?v=${ASSET_VER}`);
  }
  if (typeof self.UTIF === 'undefined') {
    throw new Error('Failed to load UTIF in worker');
  }
}

function ensureJsZip() {
  if (typeof self.JSZip === 'undefined') {
    importScripts(`/assets/vendor/jszip.min.js?v=${ASSET_VER}`);
  }
  if (typeof self.JSZip === 'undefined') {
    throw new Error('Failed to load JSZip in worker');
  }
}

function ensureJsPdf() {
  if (typeof self.jspdf === 'undefined') {
    if (typeof self.window === 'undefined') {
      self.window = self;
    }
    importScripts(`/assets/vendor/jspdf.umd.min.js?v=${ASSET_VER}`);
  }
  if (typeof self.jspdf === 'undefined' || !self.jspdf.jsPDF) {
    throw new Error('Failed to load jsPDF in worker');
  }
}

function applyOrientationTransform(ctx, orientation, targetW, targetH) {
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

async function handleDecodeTiff(id, payload) {
  ensureUtif();
  const buffer = payload.buffer;
  const ifds = self.UTIF.decode(buffer);
  if (!ifds || ifds.length === 0) {
    throw new Error('Invalid TIFF file: no IFDs found');
  }

  // Filter out reduced-resolution/thumbnail subfiles (NewSubfileType t254 bit 0 = 1) when full-res IFDs exist
  const fullResCandidates = ifds.filter((ifd) => !(ifd.t254 && (ifd.t254[0] & 1) === 1));
  const candidates = fullResCandidates.length > 0 ? fullResCandidates : ifds;

  const pages = [];
  const transferables = [];

  for (let i = 0; i < candidates.length; i++) {
    const ifd = candidates[i];
    self.UTIF.decodeImage(buffer, ifd);
    const srcW = ifd.width;
    const srcH = ifd.height;
    if (!srcW || !srcH || srcW <= 0 || srcH <= 0) {
      continue;
    }

    const rawOrientation = ifd.t274 && ifd.t274[0] ? ifd.t274[0] : 1;
    const orientation = rawOrientation >= 1 && rawOrientation <= 8 ? rawOrientation : 1;
    const rgba = self.UTIF.toRGBA8(ifd);
    const swapDims = orientation >= 5 && orientation <= 8;
    const orientW = swapDims ? srcH : srcW;
    const orientH = swapDims ? srcW : srcH;

    const { width: targetW, height: targetH, downscaled } = clampCanvasDimensions(orientW, orientH);

    if (orientation === 1 && !downscaled) {
      let rgbaBuffer;
      if (rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength) {
        rgbaBuffer = rgba.buffer;
      } else {
        rgbaBuffer = rgba.slice().buffer;
      }
      pages.push({ width: targetW, height: targetH, orientation, downscaled: false, rgbaBuffer });
      transferables.push(rgbaBuffer);
    } else if (typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function') {
      const clampedView = new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength);
      const srcImgData = new ImageData(clampedView, srcW, srcH);
      const srcBmp = await createImageBitmap(srcImgData);
      const oc = new OffscreenCanvas(targetW, targetH);
      try {
        const ctx = oc.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Could not acquire OffscreenCanvas 2D context');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        applyOrientationTransform(ctx, orientation, targetW, targetH);
        const drawW = swapDims ? targetH : targetW;
        const drawH = swapDims ? targetW : targetH;
        ctx.drawImage(srcBmp, 0, 0, drawW, drawH);
        const outData = ctx.getImageData(0, 0, targetW, targetH);
        const rgbaBuffer = outData.data.buffer;
        pages.push({ width: targetW, height: targetH, orientation, downscaled, rgbaBuffer });
        transferables.push(rgbaBuffer);
      } finally {
        srcBmp.close();
        oc.width = 0;
        oc.height = 0;
      }
    } else if (typeof createImageBitmap === 'function' && orientation === 1) {
      const clampedView = new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength);
      const srcImgData = new ImageData(clampedView, srcW, srcH);
      const bmp = await createImageBitmap(srcImgData, { resizeWidth: targetW, resizeHeight: targetH, resizeQuality: 'high' });
      pages.push({ width: targetW, height: targetH, orientation, downscaled, bitmap: bmp });
      transferables.push(bmp);
    } else {
      throw new Error('OffscreenCanvas is required in worker to transform oversized or oriented TIFF');
    }

    self.postMessage({
      id,
      type: 'PROGRESS',
      percent: Math.round(((i + 1) / candidates.length) * 100),
    });
  }

  if (pages.length === 0) {
    throw new Error('Invalid TIFF file: no valid image pages with positive dimensions');
  }

  return { result: { pages }, transferables };
}

function handleEncodeTiff(payload) {
  ensureUtif();
  const rgba = new Uint8Array(payload.rgbaBuffer);
  const encoded = self.UTIF.encodeImage(rgba, payload.width, payload.height);
  const tiffBuffer =
    encoded.byteOffset === 0 && encoded.byteLength === encoded.buffer.byteLength
      ? encoded.buffer
      : encoded.slice().buffer;
  return { result: { tiffBuffer }, transferables: [tiffBuffer] };
}

function handleGrayscaleRgba(payload) {
  const d = new Uint8ClampedArray(payload.rgbaBuffer);
  for (let i = 0; i < d.length; i += 4) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    d[i] = g;
    d[i + 1] = g;
    d[i + 2] = g;
  }
  return { result: { rgbaBuffer: d.buffer }, transferables: [d.buffer] };
}

async function renderScaledBlob(bitmap, w, h, mime, quality, isBw) {
  const clamped = clampCanvasDimensions(w, h);
  const oc = new OffscreenCanvas(clamped.width, clamped.height);
  try {
    const ctx = oc.getContext('2d');
    if (!ctx) return null;
    if (isBw && typeof ctx.filter === 'string') {
      ctx.filter = 'grayscale(100%)';
    }
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, clamped.width, clamped.height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, clamped.width, clamped.height);
    if (typeof ctx.filter === 'string') {
      ctx.filter = 'none';
    }
    if (isBw && typeof ctx.filter !== 'string') {
      const imgData = ctx.getImageData(0, 0, clamped.width, clamped.height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        d[i] = g;
        d[i + 1] = g;
        d[i + 2] = g;
      }
      ctx.putImageData(imgData, 0, 0);
    }
    const opts = mime === 'image/png' ? { type: mime } : { type: mime, quality };
    const blob = await oc.convertToBlob(opts);
    if (!blob || (mime !== 'image/png' && blob.type !== mime)) {
      return null;
    }
    return { blob, downscaled: clamped.downscaled };
  } finally {
    oc.width = 0;
    oc.height = 0;
  }
}

async function handleCompressSearch(id, payload) {
  if (typeof OffscreenCanvas === 'undefined' || !OffscreenCanvas.prototype.convertToBlob) {
    throw new Error('OFFSCREEN_UNSUPPORTED');
  }
  const { bitmap, width, height, mime, targetBytes, initialQuality = 0.9, isBw = false } = payload;

  try {
    let bestBlob = null;
    let smallestBlob = null;
    let downscaled = false;

    const trackSmallest = (b) => {
      if (b && (!smallestBlob || b.size < smallestBlob.size)) {
        smallestBlob = b;
      }
    };

    if (mime === 'image/png') {
      let scale = 1.0;
      let step = 0;
      while (scale >= 0.1) {
        step++;
        const sw = Math.max(1, Math.round(width * scale));
        const sh = Math.max(1, Math.round(height * scale));
        const rendered = await renderScaledBlob(bitmap, sw, sh, mime, 1, isBw);
        if (!rendered) break;
        if (rendered.downscaled) downscaled = true;
        const b = rendered.blob;
        trackSmallest(b);
        self.postMessage({ id, type: 'PROGRESS', percent: Math.min(95, step * 8) });
        if (b.size <= targetBytes) {
          bestBlob = b;
          break;
        }
        scale *= 0.8;
      }
      if (!bestBlob && smallestBlob) {
        return {
          result: { blob: smallestBlob, unreachable: smallestBlob.size > targetBytes, downscaled },
          transferables: [],
        };
      }
      if (!bestBlob) throw new Error('PNG compression produced null blob');
      return { result: { blob: bestBlob, unreachable: false, downscaled }, transferables: [] };
    }

    const firstRendered = await renderScaledBlob(bitmap, width, height, mime, initialQuality, isBw);
    if (!firstRendered) throw new Error('OFFSCREEN_UNSUPPORTED');
    if (firstRendered.downscaled) downscaled = true;
    const firstBlob = firstRendered.blob;
    trackSmallest(firstBlob);
    if (firstBlob.size <= targetBytes) {
      self.postMessage({ id, type: 'PROGRESS', percent: 100 });
      return { result: { blob: firstBlob, unreachable: false, downscaled }, transferables: [] };
    }

    let minQ = 0.01;
    let maxQ = initialQuality;
    let q = (minQ + maxQ) / 2;
    for (let attempt = 0; attempt < 6; attempt++) {
      const tempRendered = await renderScaledBlob(bitmap, width, height, mime, q, isBw);
      if (!tempRendered) break;
      if (tempRendered.downscaled) downscaled = true;
      const tempBlob = tempRendered.blob;
      trackSmallest(tempBlob);
      if (tempBlob.size <= targetBytes) {
        bestBlob = tempBlob;
        minQ = q;
      } else {
        maxQ = q;
      }
      q = (minQ + maxQ) / 2;
      self.postMessage({ id, type: 'PROGRESS', percent: Math.round(((attempt + 1) / 10) * 100) });
    }

    if (!bestBlob) {
      let scale = 0.85;
      let scaleStep = 0;
      while (scale >= 0.1 && !bestBlob) {
        scaleStep++;
        const sw = Math.max(1, Math.round(width * scale));
        const sh = Math.max(1, Math.round(height * scale));
        let sMinQ = 0.05;
        let sMaxQ = 0.85;
        let sq = (sMinQ + sMaxQ) / 2;
        for (let iter = 0; iter < 4; iter++) {
          const scaledRendered = await renderScaledBlob(bitmap, sw, sh, mime, sq, isBw);
          if (!scaledRendered) break;
          if (scaledRendered.downscaled) downscaled = true;
          const scaledBlob = scaledRendered.blob;
          trackSmallest(scaledBlob);
          if (scaledBlob.size <= targetBytes) {
            bestBlob = scaledBlob;
            sMinQ = sq;
          } else {
            sMaxQ = sq;
          }
          sq = (sMinQ + sMaxQ) / 2;
        }
        self.postMessage({ id, type: 'PROGRESS', percent: Math.min(98, 60 + scaleStep * 4) });
        scale *= 0.8;
      }
    }

    if (bestBlob) {
      return { result: { blob: bestBlob, unreachable: false, downscaled }, transferables: [] };
    }
    if (smallestBlob) {
      return {
        result: { blob: smallestBlob, unreachable: smallestBlob.size > targetBytes, downscaled },
        transferables: [],
      };
    }
    throw new Error('Compression failed to generate output blob');
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}

async function handleBuildZip(id, payload) {
  ensureJsZip();
  const zip = new self.JSZip();
  const usedNames = new Set();

  for (const item of payload.files) {
    let name = item.name;
    if (usedNames.has(name)) {
      const dotIdx = name.lastIndexOf('.');
      const base = dotIdx !== -1 ? name.slice(0, dotIdx) : name;
      const ext = dotIdx !== -1 ? name.slice(dotIdx) : '';
      let counter = 1;
      while (usedNames.has(`${base} (${counter})${ext}`)) {
        counter++;
      }
      name = `${base} (${counter})${ext}`;
    }
    usedNames.add(name);

    const isTiff = /\.tiff?$/i.test(name);
    zip.file(name, item.buffer, {
      compression: isTiff ? 'DEFLATE' : 'STORE',
    });
  }

  const zipBuffer = await zip.generateAsync({ type: 'arraybuffer' }, (metadata) => {
    self.postMessage({ id, type: 'PROGRESS', percent: Math.round(metadata.percent) });
  });

  return { result: { zipBuffer }, transferables: [zipBuffer] };
}

function handleBuildPdf(id, payload) {
  ensureJsPdf();
  const { jsPDF } = self.jspdf;
  const pages = payload.pages || [];
  const orientationMode = payload.orientationMode || 'auto';
  if (pages.length === 0) {
    throw new Error('No pages provided for PDF compilation');
  }

  const getOrient = (page) => {
    if (orientationMode === 'portrait') return 'p';
    if (orientationMode === 'landscape') return 'l';
    return page.width > page.height ? 'l' : 'p';
  };

  let doc = null;
  const margin = 10;

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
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
    const imgFormat =
      page.mime === 'image/png' ? 'PNG' : page.mime === 'image/webp' ? 'WEBP' : 'JPEG';

    doc.addImage(new Uint8Array(page.bytes), imgFormat, x, y, finalW, finalH);
    self.postMessage({
      id,
      type: 'PROGRESS',
      percent: Math.round(((i + 1) / pages.length) * 100),
    });
  }

  const pdfBuffer = doc.output('arraybuffer');
  return { result: { pdfBuffer }, transferables: [pdfBuffer] };
}

self.addEventListener('message', async (event) => {
  const { id, type, payload } = event.data || {};
  if (!id || !type) return;

  try {
    let out;
    if (type === 'DECODE_TIFF') {
      out = await handleDecodeTiff(id, payload);
    } else if (type === 'ENCODE_TIFF') {
      out = handleEncodeTiff(payload);
    } else if (type === 'GRAYSCALE_RGBA') {
      out = handleGrayscaleRgba(payload);
    } else if (type === 'COMPRESS_SEARCH') {
      out = await handleCompressSearch(id, payload);
    } else if (type === 'BUILD_ZIP') {
      out = await handleBuildZip(id, payload);
    } else if (type === 'BUILD_PDF') {
      out = handleBuildPdf(id, payload);
    } else {
      throw new Error(`Unknown worker message type: ${type}`);
    }

    self.postMessage({ id, ok: true, result: out.result }, out.transferables || []);
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
});
