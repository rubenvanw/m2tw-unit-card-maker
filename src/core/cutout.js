// Cut-out mask for unit cards: one byte per source pixel, 255 = keep and 0 = removed.

export const newMask = (image) => new Uint8Array(image.width * image.height).fill(255);

/**
 * Magic wand: set every pixel that looks like the clicked one to `value`.
 * With `connected`, only pixels joined to the clicked one change. Returns how many were selected.
 */
export function magicWand(image, mask, x, y, { tolerance = 30, connected = true, value = 0 } = {}) {
  const { width, height, data } = image;
  x = Math.floor(x); y = Math.floor(y);
  if (x < 0 || y < 0 || x >= width || y >= height) return 0;
  const start = y * width + x;
  const r = data[start * 4], g = data[start * 4 + 1], b = data[start * 4 + 2];
  const limit = tolerance * tolerance * 3;
  const like = (at) => {
    const p = at * 4;
    return (data[p] - r) ** 2 + (data[p + 1] - g) ** 2 + (data[p + 2] - b) ** 2 <= limit;
  };
  let count = 0;
  if (!connected) {
    for (let at = 0; at < mask.length; at++) if (like(at)) { mask[at] = value; count++; }
    return count;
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
    count++;
    const px = at % width;
    if (px > 0) visit(at - 1);
    if (px < width - 1) visit(at + 1);
    if (at >= width) visit(at - width);
    if (at < mask.length - width) visit(at + width);
  }
  return count;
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
