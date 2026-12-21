// Cut-out mask for unit cards: one byte per source pixel, 255 = keep and 0 = removed.

export const newMask = (image) => new Uint8Array(image.width * image.height).fill(255);

const softened = new WeakMap();

/** The picture with every pixel averaged with its neighbours, which evens out grass. Kept per image. */
function soften(image) {
  let out = softened.get(image);
  if (out) return out;
  const { width, height, data } = image;
  out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1), y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - 1), x1 = Math.min(width - 1, x + 1);
      let r = 0, g = 0, b = 0;
      for (let v = y0; v <= y1; v++) {
        for (let p = (v * width + x0) * 4, end = (v * width + x1) * 4; p <= end; p += 4) {
          r += data[p]; g += data[p + 1]; b += data[p + 2];
        }
      }
      const n = (y1 - y0 + 1) * (x1 - x0 + 1), d = (y * width + x) * 4;
      out[d] = r / n; out[d + 1] = g / n; out[d + 2] = b / n;
    }
  }
  softened.set(image, out);
  return out;
}

/**
 * Magic wand: set every pixel that looks like the clicked one to `value`.
 * With `connected`, only pixels joined to the clicked one change. Loose bits of up to `specks` pixels
 * that are left standing in the removed area go too. Returns how many pixels were selected.
 */
export function magicWand(image, mask, x, y, { tolerance = 30, connected = true, value = 0, specks = 0 } = {}) {
  const { width, height, data } = image;
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= width || y >= height) return 0;
  const start = y * width + x;
  const soft = soften(image);
  const r = soft[start * 4], g = soft[start * 4 + 1], b = soft[start * 4 + 2];
  const limit = tolerance * tolerance * 3;
  const like = (at) => {
    const p = at * 4;
    // Either the pixel itself or its surroundings may match: that catches grass but keeps edges sharp.
    return (data[p] - r) ** 2 + (data[p + 1] - g) ** 2 + (data[p + 2] - b) ** 2 <= limit
      || (soft[p] - r) ** 2 + (soft[p + 1] - g) ** 2 + (soft[p + 2] - b) ** 2 <= limit;
  };
  const chosen = new Uint8Array(mask.length);
  const finish = () => {
    if (!value && specks) removeSpecks(mask, chosen, width, specks);
    return count;
  };
  let count = 0;
  if (!connected) {
    for (let at = 0; at < mask.length; at++) if (like(at)) { mask[at] = value; chosen[at] = 1; count++; }
    return finish();
  }
  const seen = new Uint8Array(mask.length);
  const stack = [start];
  seen[start] = 1;
  const visit = (at) => {
    if (seen[at]) return;
    seen[at] = 1;
    if (like(at)) stack.push(at);
  };
  while (stack.length) {
    const at = stack.pop();
    mask[at] = value;
    chosen[at] = 1;
    count++;
    const px = at % width;
    if (px > 0) visit(at - 1);
    if (px < width - 1) visit(at + 1);
    if (at >= width) visit(at - width);
    if (at < mask.length - width) visit(at + width);
  }
  return finish();
}

/** Remove small kept areas that touch the removed pixels in `chosen`. */
function removeSpecks(mask, chosen, width, largest) {
  const state = new Uint8Array(mask.length); // 1 = looked at, 2 = part of something large
  const around = (at, visit) => {
    const x = at % width;
    if (x > 0) visit(at - 1);
    if (x < width - 1) visit(at + 1);
    if (at >= width) visit(at - width);
    if (at < mask.length - width) visit(at + width);
  };
  const look = (start) => {
    if (!mask[start] || state[start]) return;
    const list = [start];
    state[start] = 1;
    let large = false;
    for (let i = 0; i < list.length && !large; i++) {
      around(list[i], (at) => {
        if (!mask[at]) return;
        if (state[at] === 2) large = true;
        else if (!state[at]) { state[at] = 1; list.push(at); }
      });
      if (list.length > largest) large = true;
    }
    for (const at of list) if (large) state[at] = 2; else mask[at] = 0;
  };
  for (let at = 0; at < mask.length; at++) if (chosen[at]) around(at, look);
}

/** Paint a round brush stroke from one point to another, with a one pixel soft rim. */
export function brushStroke(image, mask, from, to, radius, value) {
  const { width, height } = image;
  const x0 = Math.max(0, Math.floor(Math.min(from.x, to.x) - radius - 1));
  const x1 = Math.min(width - 1, Math.ceil(Math.max(from.x, to.x) + radius + 1));
  const y0 = Math.max(0, Math.floor(Math.min(from.y, to.y) - radius - 1));
  const y1 = Math.min(height - 1, Math.ceil(Math.max(from.y, to.y) + radius + 1));
  const dx = to.x - from.x, dy = to.y - from.y;
  const len = dx * dx + dy * dy;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5 - from.x, py = y + 0.5 - from.y;
      const t = len ? Math.min(1, Math.max(0, (px * dx + py * dy) / len)) : 0;
      const k = Math.min(1, Math.max(0, radius + 0.5 - Math.hypot(px - t * dx, py - t * dy)));
      if (!k) continue;
      const at = y * width + x;
      // Only ever move towards the value, so overlapping strokes leave no seams.
      const next = Math.round(value * k + (255 - value) * (1 - k));
      mask[at] = value ? Math.max(mask[at], next) : Math.min(mask[at], next);
    }
  }
}

/** Pack a mask as [value, count, value, count, ...] for the project file. */
export function packMask(mask) {
  const runs = [];
  for (let i = 0; i < mask.length;) {
    let n = 1;
    while (i + n < mask.length && mask[i + n] === mask[i]) n++;
    runs.push(mask[i], n);
    i += n;
  }
  return runs;
}

export function unpackMask(runs, length) {
  const wrong = () => new Error('The cut-out in this project does not match the picture.');
  const mask = new Uint8Array(length);
  let at = 0;
  for (let i = 0; i + 1 < runs.length; i += 2) {
    const n = runs[i + 1];
    if (!Number.isInteger(n) || n < 0 || at + n > length) throw wrong();
    mask.fill(runs[i], at, at + n);
    at += n;
  }
  if (at !== length) throw wrong();
  return mask;
}
