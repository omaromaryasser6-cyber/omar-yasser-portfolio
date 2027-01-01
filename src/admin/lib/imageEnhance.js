/**
 * Automatic screenshot enhancement for testimonial images.
 *
 * Testimonial screenshots are uploaded straight from phones / desktops and are often small
 * (messenger-compressed or low-resolution captures). Because the public “What Clients Say”
 * cards show them in full, at full card width, we improve them in the browser BEFORE upload:
 *
 *   1. Low-resolution screenshots are upscaled (up to 2×, never below ~2000 px on the long
 *      side) with high-quality stepwise resampling so text edges stay smooth.
 *   2. A mild unsharp mask is applied to the upscaled copy so text looks crisp, not blurry.
 *   3. The result is saved as a high-quality WebP (0.95) — small enough for the web, sharp
 *      enough for reading chat messages.
 *
 * Nothing here touches the original file on disk. Any failure (unsupported format, canvas
 * error, decode error) resolves to the untouched original so uploading never breaks.
 */

const TARGET_LONG_SIDE = 2000;
const MAX_UPSCALE = 2;
const WEBP_QUALITY = 0.95;
const SHARPEN_AMOUNT = 0.32;
const MAX_SHARPEN_PIXELS = 6_000_000;

const unchanged = (file) => ({ file, enhanced: false, width: 0, height: 0, scale: 1, originalSize: file?.size || 0 });

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read this image.'));
    img.src = url;
  });
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Draw `img` at dw×dh, upscaling in 2× steps (smoother than one large jump). */
function drawForOutput(img, sw, sh, dw, dh) {
  let canvas = makeCanvas(dw, dh);
  let ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (dw <= sw && dh <= sh) {
    ctx.drawImage(img, 0, 0, sw, sh, 0, 0, dw, dh);
    return canvas;
  }

  // Start from the source pixels, then double in steps until the target size is reached.
  let current = makeCanvas(sw, sh);
  let currentCtx = current.getContext('2d');
  if (!currentCtx) return null;
  currentCtx.imageSmoothingEnabled = true;
  currentCtx.imageSmoothingQuality = 'high';
  currentCtx.drawImage(img, 0, 0, sw, sh);
  let cw = sw;
  let ch = sh;
  while (cw < dw || ch < dh) {
    const nw = Math.min(dw, cw * 2);
    const nh = Math.min(dh, ch * 2);
    const next = makeCanvas(nw, nh);
    const nextCtx = next.getContext('2d');
    if (!nextCtx) break;
    nextCtx.imageSmoothingEnabled = true;
    nextCtx.imageSmoothingQuality = 'high';
    nextCtx.drawImage(current, 0, 0, cw, ch, 0, 0, nw, nh);
    current = next;
    cw = nw;
    ch = nh;
  }
  if (cw !== dw || ch !== dh) {
    const finalCanvas = makeCanvas(dw, dh);
    const finalCtx = finalCanvas.getContext('2d');
    if (!finalCtx) return current;
    finalCtx.imageSmoothingEnabled = true;
    finalCtx.imageSmoothingQuality = 'high';
    finalCtx.drawImage(current, 0, 0, cw, ch, 0, 0, dw, dh);
    return finalCanvas;
  }
  return current;
}

/** Mild 3×3 unsharp mask on RGB channels — makes screenshot text noticeably crisper. */
function sharpenCanvas(canvas, amount) {
  if (canvas.width * canvas.height > MAX_SHARPEN_PIXELS) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  let image;
  try {
    image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  } catch {
    return;
  }
  const { width: w, height: h } = canvas;
  const src = image.data;
  const out = new Uint8ClampedArray(src);
  const center = 1 + 4 * amount;
  const stride = w * 4;
  for (let y = 1; y < h - 1; y += 1) {
    const row = y * stride;
    for (let x = 1; x < w - 1; x += 1) {
      const i = row + x * 4;
      for (let c = 0; c < 3; c += 1) {
        const p = i + c;
        out[p] = src[p] * center - amount * (src[p - 4] + src[p + 4] + src[p - stride] + src[p + stride]);
      }
    }
  }
  image.data.set(out);
  ctx.putImageData(image, 0, 0);
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob || null), type, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Enhance one testimonial screenshot before upload.
 *
 * @param {File} file
 * @returns {Promise<{file: File, enhanced: boolean, width: number, height: number, scale: number, originalSize: number}>}
 */
export async function enhanceScreenshot(file) {
  if (!file || typeof document === 'undefined' || typeof URL === 'undefined') return unchanged(file);
  let url = '';
  try {
    url = URL.createObjectURL(file);
    const img = await loadImage(url);
    const sw = img.naturalWidth || img.width || 0;
    const sh = img.naturalHeight || img.height || 0;
    if (!sw || !sh) return unchanged(file);

    const longSide = Math.max(sw, sh);
    let scale = 1;
    if (longSide < TARGET_LONG_SIDE) scale = Math.min(MAX_UPSCALE, TARGET_LONG_SIDE / longSide);
    if (scale < 1.05) scale = 1;
    const dw = Math.round(sw * scale);
    const dh = Math.round(sh * scale);

    const canvas = drawForOutput(img, sw, sh, dw, dh);
    if (!canvas) return unchanged(file);
    if (scale > 1) sharpenCanvas(canvas, SHARPEN_AMOUNT);

    const blob = (await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY)) || (await canvasToBlob(canvas, 'image/png', 1));
    if (!blob || !blob.size) return unchanged(file);
    // A same-size re-encode must not bloat the file; in that case the original is already crisp.
    if (scale === 1 && blob.size > file.size * 1.05) return unchanged(file);

    const base = String(file.name || 'screenshot').replace(/\.[^.]+$/, '') || 'screenshot';
    const type = blob.type || 'image/webp';
    const name = `${base}.${type === 'image/png' ? 'png' : 'webp'}`;
    return {
      file: new File([blob], name, { type, lastModified: Date.now() }),
      enhanced: true,
      width: dw,
      height: dh,
      scale,
      originalSize: file.size,
    };
  } catch {
    return unchanged(file);
  } finally {
    if (url) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        /* noop */
      }
    }
  }
}

export default enhanceScreenshot;
