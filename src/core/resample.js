// Lanczos resize that works like ImageMagick's "-filter Lanczos -resize".

const LOBES = 3;
const sinc = (x) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));
const lanczos = (x) => (Math.abs(x) >= LOBES ? 0 : sinc(x) * sinc(x / LOBES));

/** For each output pixel: the first source pixel it uses and the weights from there on. */
function weightsFor(start, length, outSize) {
  const step = length / outSize;
  const stretch = Math.max(1, step);
  const support = LOBES * stretch;
  const first = Math.floor(start + 1e-6);
  const last = Math.ceil(start + length - 1e-6);
  const list = [];
  for (let i = 0; i < outSize; i++) {
    const centre = start + (i + 0.5) * step;
    const from = Math.max(first, Math.floor(centre - support + 0.5));
    const to = Math.max(from + 1, Math.min(last, Math.floor(centre + support + 0.5)));
    const w = new Float32Array(to - from);
    let sum = 0;
    for (let n = from; n < to; n++) {
      w[n - from] = lanczos((n + 0.5 - centre) / stretch);
      sum += w[n - from];
    }
    for (let k = 0; k < w.length; k++) w[k] /= sum;
    list.push({ from, w });
  }
  return list;
}

/**
 * Resize part of an image to outW x outH. Areas outside the image come out transparent.
 * `table` maps input bytes to 0-1 values and `mask` (one byte per pixel) hides pixels.
 * Returns premultiplied RGBA floats.
 */
export function resample(image, rect, outW, outH, table, mask = null) {
  const { width, height, data } = image;
  const cols = weightsFor(rect.x, rect.width, outW);
  const rows = weightsFor(rect.y, rect.height, outH);
  let top = height, bottom = 0;
  for (const { from, w } of rows) {
    top = Math.min(top, from);
    bottom = Math.max(bottom, from + w.length);
  }
  top = Math.max(0, top);
  bottom = Math.min(height, bottom);
  const out = new Float32Array(outW * outH * 4);
  if (bottom <= top) return out;

  const mid = new Float32Array(outW * (bottom - top) * 4);
  for (let y = top; y < bottom; y++) {
    for (let x = 0; x < outW; x++) {
      const { from, w } = cols[x];
      const begin = Math.max(0, -from);
      const end = Math.min(w.length, width - from);
      let at = y * width + from + begin;
      let p = at * 4;
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = begin; k < end; k++, at++, p += 4) {
        const alpha = data[p + 3] * (mask ? mask[at] : 255);
        if (alpha === 0) continue;
        const weight = (w[k] * alpha) / 65025;
        r += weight * table[data[p]];
        g += weight * table[data[p + 1]];
        b += weight * table[data[p + 2]];
        a += weight;
      }
      const d = ((y - top) * outW + x) * 4;
      mid[d] = r; mid[d + 1] = g; mid[d + 2] = b; mid[d + 3] = a;
    }
  }
  for (let y = 0; y < outH; y++) {
    const { from, w } = rows[y];
    const end = Math.min(w.length, bottom - from);
    for (let k = Math.max(0, top - from); k < end; k++) {
      const weight = w[k];
      let s = (from + k - top) * outW * 4;
      let d = y * outW * 4;
      for (let n = outW * 4; n > 0; n--) out[d++] += weight * mid[s++];
    }
  }
  return out;
}

/** Cut a turned and possibly mirrored rectangle out of an image, as a new upright image. */
export function extractTurned(image, mask, { cx, cy, width, height, angle, flip }) {
  const shrink = Math.max(1, height / 2400);
  const w = Math.max(1, Math.round(width / shrink));
  const h = Math.max(1, Math.round(height / shrink));
  const data = new Uint8ClampedArray(w * h * 4);
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const src = image.data;
  for (let v = 0; v < h; v++) {
    const dy = ((v + 0.5) / h - 0.5) * height;
    for (let u = 0; u < w; u++) {
      const dx = ((u + 0.5) / w - 0.5) * width;
      const sx = cx + (flip ? -1 : 1) * (cos * dx + sin * dy) - 0.5;
      const sy = cy - sin * dx + cos * dy - 0.5;
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      if (x0 < -1 || y0 < -1 || x0 >= image.width || y0 >= image.height) continue;
      const fx = sx - x0, fy = sy - y0;
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = 0; k < 4; k++) {
        const px = x0 + (k & 1), py = y0 + (k >> 1);
        if (px < 0 || py < 0 || px >= image.width || py >= image.height) continue;
        const at = py * image.width + px;
        const p = at * 4;
        const weight = (k & 1 ? fx : 1 - fx) * (k >> 1 ? fy : 1 - fy)
          * (mask ? (src[p + 3] * mask[at]) / 255 : src[p + 3]);
        r += weight * src[p]; g += weight * src[p + 1]; b += weight * src[p + 2]; a += weight;
      }
      if (a <= 0) continue;
      const d = (v * w + u) * 4;
      data[d] = r / a; data[d + 1] = g / a; data[d + 2] = b / a; data[d + 3] = a;
    }
  }
  return { width: w, height: h, data };
}
