// Smart cut: find the soldier inside a loosely drawn outline.
// This is the GrabCut method (Rother, Kolmogorov and Blake, 2004): learn the colours outside and inside
// the outline, find the cheapest border between them, and repeat with the better guess.

import { minCut, DIRECTIONS } from './min-cut.js';
import { brushStroke } from './cutout.js';
import { resample } from './resample.js';
import { toneTable } from './tone.js';

const WORK_SIZE = 380; // longest side of the picture that is worked on
const COLOURS = 5; // colour groups per side
const ROUNDS = 6;
const SMOOTH = 50; // higher gives smoother borders
const SCALE = 200; // the cut needs whole numbers

/** Fill a closed outline: 1 for pixels whose middle is inside. */
export function fillOutline(points, width, height) {
  const inside = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const cuts = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      if ((a.y <= y + 0.5) === (b.y <= y + 0.5)) continue;
      cuts.push(a.x + ((y + 0.5 - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const from = Math.max(0, Math.ceil(cuts[i] - 0.5)), to = Math.min(width, Math.ceil(cuts[i + 1] - 0.5));
      if (to > from) inside.fill(1, y * width + from, y * width + to);
    }
  }
  return inside;
}

/** Divide pixels into colour groups (k-means, with starting colours spread far apart). */
function groupColours(rgb, members) {
  const centres = [];
  const near = new Float64Array(members.length).fill(Infinity);
  let next = members[0];
  for (let k = 0; k < COLOURS; k++) {
    const c = [rgb[next * 3], rgb[next * 3 + 1], rgb[next * 3 + 2]];
    centres.push(c);
    let far = -1;
    members.forEach((p, i) => {
      const d = (rgb[p * 3] - c[0]) ** 2 + (rgb[p * 3 + 1] - c[1]) ** 2 + (rgb[p * 3 + 2] - c[2]) ** 2;
      near[i] = Math.min(near[i], d);
      if (near[i] > far) { far = near[i]; next = p; }
    });
  }
  const group = new Uint8Array(members.length);
  for (let round = 0; round < 8; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    members.forEach((p, i) => {
      let best = Infinity;
      for (let k = 0; k < COLOURS; k++) {
        const c = centres[k];
        const d = (rgb[p * 3] - c[0]) ** 2 + (rgb[p * 3 + 1] - c[1]) ** 2 + (rgb[p * 3 + 2] - c[2]) ** 2;
        if (d < best) { best = d; group[i] = k; }
      }
      const s = sums[group[i]];
      s[0] += rgb[p * 3]; s[1] += rgb[p * 3 + 1]; s[2] += rgb[p * 3 + 2]; s[3]++;
    });
    sums.forEach((s, k) => { if (s[3]) centres[k] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  return group;
}

/** Describe each colour group by its average, spread and size. */
function learn(rgb, members, group) {
  const models = [];
  for (let k = 0; k < COLOURS; k++) {
    let n = 0;
    const m = [0, 0, 0], c = [0, 0, 0, 0, 0, 0];
    members.forEach((p, i) => {
      if (group[i] !== k) return;
      const r = rgb[p * 3], g = rgb[p * 3 + 1], b = rgb[p * 3 + 2];
      n++;
      m[0] += r; m[1] += g; m[2] += b;
      c[0] += r * r; c[1] += r * g; c[2] += r * b; c[3] += g * g; c[4] += g * b; c[5] += b * b;
    });
    if (n < 4) continue;
    const [mr, mg, mb] = m.map((v) => v / n);
    // A little extra spread keeps flat colours from becoming infinitely certain.
    const a = c[0] / n - mr * mr + 4, d = c[3] / n - mg * mg + 4, f = c[5] / n - mb * mb + 4;
    const b = c[1] / n - mr * mg, e = c[2] / n - mr * mb, g = c[4] / n - mg * mb;
    const det = a * (d * f - g * g) - b * (b * f - g * e) + e * (b * g - d * e);
    models.push({
      mr, mg, mb,
      base: -Math.log(n / members.length) + 0.5 * Math.log(det),
      i: [d * f - g * g, e * g - b * f, b * g - e * d, a * f - e * e, b * e - a * g, a * d - b * b].map((v) => v / det),
    });
  }
  return models;
}

const misfit = (m, r, g, b) => {
  const x = r - m.mr, y = g - m.mg, z = b - m.mb, i = m.i;
  return m.base + 0.5 * (x * x * i[0] + y * y * i[3] + z * z * i[5] + 2 * (x * y * i[1] + x * z * i[2] + y * z * i[4]));
};

/** How badly a colour fits a side: low means it belongs there. */
function cost(models, r, g, b) {
  let low = Infinity, sum = 0;
  for (const m of models) {
    const v = misfit(m, r, g, b);
    // Add up exp(-v) relative to the best group so far, to stay clear of numbers that are too small.
    if (v < low) { sum = sum * Math.exp(v - low) + 1; low = v; } else sum += Math.exp(low - v);
  }
  return low - Math.log(sum);
}

/**
 * Change small separate areas: loose bits that are kept, and small holes. Parts with a pixel in `wanted`
 * are kept whatever their size, and holes with a pixel in `open` stay open.
 */
export function tidy(kept, width, height, smallestPart, largestHole, wanted = null, open = null) {
  const seen = new Uint8Array(kept.length);
  const parts = [];
  for (let s = 0; s < kept.length; s++) {
    if (seen[s]) continue;
    const value = kept[s];
    const list = [s];
    seen[s] = 1;
    for (let i = 0; i < list.length; i++) {
      const p = list[i], x = p % width;
      for (const [q, ok] of [[p - 1, x > 0], [p + 1, x < width - 1], [p - width, p >= width], [p + width, p < kept.length - width]]) {
        if (ok && !seen[q] && kept[q] === value) { seen[q] = 1; list.push(q); }
      }
    }
    parts.push({ value, list });
  }
  const largest = parts.reduce((m, part) => (part.value ? Math.max(m, part.list.length) : m), 0);
  for (const { value, list } of parts) {
    const special = value ? wanted : open;
    const change = !(special && list.some((p) => special[p]))
      && list.length < (value ? smallestPart : largestHole) * largest;
    if (change) for (const p of list) kept[p] = value ? 0 : 1;
  }
}

/**
 * Cut out what is inside the outline (points in source pixels). `marks` are lines drawn as a hint:
 * { keep: true or false, radius, points }. `previous` is the mask from before the last mark: a mark to
 * keep only ever adds to it, and a mark to remove only ever takes away. Returns a mask for the whole image, or null when nothing
 * could be found.
 */
export function smartCut(image, outline, marks = [], previous = null) {
  const all = [...outline, ...marks.filter((m) => m.keep).flatMap((m) => m.points)];
  const xs = all.map((p) => p.x), ys = all.map((p) => p.y);
  const lowX = Math.min(...xs), highX = Math.max(...xs), lowY = Math.min(...ys), highY = Math.max(...ys);
  const margin = Math.max(8, 0.15 * Math.max(highX - lowX, highY - lowY)); // background to learn from
  const x = Math.max(0, Math.floor(lowX - margin)), y = Math.max(0, Math.floor(lowY - margin));
  const rect = {
    x, y,
    width: Math.min(image.width, Math.ceil(highX + margin)) - x,
    height: Math.min(image.height, Math.ceil(highY + margin)) - y,
  };
  if (rect.width < 8 || rect.height < 8) return null;
  const shrink = Math.max(1, Math.max(rect.width, rect.height) / WORK_SIZE);
  const w = Math.max(4, Math.round(rect.width / shrink)), h = Math.max(4, Math.round(rect.height / shrink));
  const n = w * h;
  const small = resample(image, rect, w, h, toneTable({}));
  const rgb = new Float32Array(n * 3);
  const toSmall = (p) => ({ x: ((p.x - rect.x) * w) / rect.width, y: ((p.y - rect.y) * h) / rect.height });
  const maybe = fillOutline(outline.map(toSmall), w, h);
  // 255 where the person marked something to keep or to remove; the last mark wins.
  const keepMarks = new Uint8Array(n), awayMarks = new Uint8Array(n);
  for (const { keep, radius, points } of marks) {
    const line = points.map(toSmall);
    const r = Math.max(1, (radius * w) / rect.width);
    line.forEach((p, i) => {
      const from = line[Math.max(0, i - 1)];
      brushStroke({ width: w, height: h }, keepMarks, from, p, r, keep ? 255 : 0);
      brushStroke({ width: w, height: h }, awayMarks, from, p, r, keep ? 0 : 255);
    });
  }
  for (let p = 0; p < n; p++) {
    keepMarks[p] = keepMarks[p] > 127 ? 1 : 0;
    if (keepMarks[p]) maybe[p] = 1;
    awayMarks[p] = awayMarks[p] > 127 ? 1 : 0;
    if (awayMarks[p]) maybe[p] = 0;
  }
  const marked = keepMarks.includes(1);
  for (let p = 0; p < n; p++) {
    const a = small[p * 4 + 3];
    if (a < 0.5) maybe[p] = keepMarks[p] = 0; // already transparent
    else for (let c = 0; c < 3; c++) rgb[p * 3 + c] = Math.min(255, Math.max(0, (small[p * 4 + c] / a) * 255));
  }

  // Separating two pixels is cheap where the colour changes a lot and expensive in even areas.
  const contrast = (p, q) => (rgb[p * 3] - rgb[q * 3]) ** 2 + (rgb[p * 3 + 1] - rgb[q * 3 + 1]) ** 2 + (rgb[p * 3 + 2] - rgb[q * 3 + 2]) ** 2;
  const neighbours = (p, visit) => {
    const px = p % w, py = (p - px) / w;
    DIRECTIONS.forEach(([dx, dy], d) => {
      if (px + dx >= 0 && px + dx < w && py + dy >= 0 && py + dy < h) visit(p + dy * w + dx, d);
    });
  };
  let total = 0, count = 0;
  for (let p = 0; p < n; p++) neighbours(p, (q) => { total += contrast(p, q); count++; });
  const beta = 1 / Math.max(1e-6, (2 * total) / count);
  const links = new Int32Array(n * 8);
  for (let p = 0; p < n; p++) {
    neighbours(p, (q, d) => {
      links[p * 8 + d] = (SCALE * SMOOTH * Math.exp(-beta * contrast(p, q))) / (d < 4 ? 1 : Math.SQRT2);
    });
  }

  // Pixels that must be kept: the marks, and after a mark to keep also everything that was there.
  const must = keepMarks.slice();
  let kept = maybe.slice();
  if (previous) {
    const adding = marks.at(-1)?.keep ?? false;
    for (let p = 0; p < n; p++) {
      const sx = Math.floor(rect.x + (((p % w) + 0.5) * rect.width) / w);
      const sy = Math.floor(rect.y + ((Math.floor(p / w) + 0.5) * rect.height) / h);
      const had = previous[sy * image.width + sx] > 127;
      if (had && adding && maybe[p]) must[p] = 1;
      if (had || keepMarks[p]) continue;
      kept[p] = 0;
      if (!adding) maybe[p] = 0;
    }
  }
  for (let round = 0; round < (previous ? 3 : ROUNDS); round++) {
    const sides = [[], []];
    for (let p = 0; p < n; p++) sides[kept[p]].push(p);
    if (sides[0].length < 20 || sides[1].length < 20) return null;
    if (round === 0 && marked && !previous) {
      // Marks say more about the soldier's colours than everything inside the outline.
      const sure = sides[1].filter((p) => keepMarks[p]);
      if (sure.length >= 20) sides[1] = sure;
    }
    const [away, keep] = sides.map((members) => learn(rgb, members, groupColours(rgb, members)));
    if (!away.length || !keep.length) return null;
    const terminal = new Int32Array(n);
    for (let p = 0; p < n; p++) {
      const r = rgb[p * 3], g = rgb[p * 3 + 1], b = rgb[p * 3 + 2];
      if (must[p]) terminal[p] = 1e8;
      else terminal[p] = maybe[p]
        ? Math.max(-1e6, Math.min(1e6, SCALE * (cost(away, r, g, b) - cost(keep, r, g, b))))
        : -1e8; // outside the outline, or marked to remove
    }
    const next = minCut(w, h, terminal, links.slice());
    const same = next.every((v, p) => v === kept[p]);
    kept = next;
    if (same) break;
  }
  // When only marks could help, everything without a mark is probably another soldier.
  tidy(kept, w, h, marked && !previous ? Infinity : 0.03, 0.015, must, awayMarks);
  if (!kept.includes(1)) return null;
  return enlarge(kept, w, h, rect, image);
}

/** Bring the small result back to the size of the picture, with a smooth border. */
function enlarge(kept, w, h, rect, image) {
  const soft = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, weight = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h) continue;
          const k = (2 - Math.abs(dx)) * (2 - Math.abs(dy));
          sum += k * kept[(y + dy) * w + x + dx];
          weight += k;
        }
      }
      soft[y * w + x] = sum / weight;
    }
  }
  const mask = new Uint8Array(image.width * image.height);
  const sharp = Math.max(1.5, rect.width / w);
  for (let y = 0; y < rect.height; y++) {
    const v = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / rect.height - 0.5));
    const y0 = Math.floor(v), y1 = Math.min(h - 1, y0 + 1), fy = v - y0;
    for (let x = 0; x < rect.width; x++) {
      const u = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / rect.width - 0.5));
      const x0 = Math.floor(u), x1 = Math.min(w - 1, x0 + 1), fx = u - x0;
      const value = (soft[y0 * w + x0] * (1 - fx) + soft[y0 * w + x1] * fx) * (1 - fy)
        + (soft[y1 * w + x0] * (1 - fx) + soft[y1 * w + x1] * fx) * fy;
      mask[(rect.y + y) * image.width + rect.x + x] = Math.round(255 * Math.min(1, Math.max(0, (value - 0.5) * sharp + 0.5)));
    }
  }
  return mask;
}
