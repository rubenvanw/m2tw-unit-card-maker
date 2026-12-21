// Draw the finished card. The preview and the export both use this, so they are always the same.
// Pixels are premultiplied RGBA floats (0-1) until the last step.

import { SIZES, windowOf, isUnit } from './card.js';
import { cropWidth } from './view.js';
import { NEUTRAL_TONE, toneTable } from './tone.js';
import { resample, extractTurned } from './resample.js';

const parseColour = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** The picture inside the window. `crop` overrides the view with an exact source rectangle. */
function drawPicture(image, mask, view, tone, win, crop) {
  const table = toneTable(tone);
  const { width, height } = win;
  const w = cropWidth(view, win);
  if (!crop && view.angle % 360 !== 0) {
    const turned = extractTurned(image, mask, { ...view, width: w });
    return resample(turned, { x: 0, y: 0, width: turned.width, height: turned.height }, width, height, table);
  }
  const rect = crop ?? { x: view.cx - w / 2, y: view.cy - view.height / 2, width: w, height: view.height };
  const px = resample(image, rect, width, height, table, mask);
  if (view.flip) mirror(px, width, height);
  return px;
}

function mirror(px, width, height) {
  for (let y = 0; y < height; y++) {
    for (let a = 0, b = width - 1; a < b; a++, b--) {
      for (let c = 0; c < 4; c++) {
        const i = (y * width + a) * 4 + c, j = (y * width + b) * 4 + c;
        [px[i], px[j]] = [px[j], px[i]];
      }
    }
  }
}

function blur(px, width, height, radius) {
  const reach = Math.max(1, Math.ceil(radius * 2));
  const kernel = [];
  for (let k = -reach; k <= reach; k++) kernel.push(Math.exp(-(k * k) / (2 * radius * radius)));
  const pass = (src, stepX, stepY) => {
    const out = new Float32Array(src.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const d = (y * width + x) * 4;
        let sum = 0;
        for (let k = -reach; k <= reach; k++) {
          const sx = x + k * stepX, sy = y + k * stepY;
          if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
          const w = kernel[k + reach];
          const s = (sy * width + sx) * 4;
          sum += w;
          for (let c = 0; c < 4; c++) out[d + c] += w * src[s + c];
        }
        for (let c = 0; c < 4; c++) out[d + c] /= sum;
      }
    }
    return out;
  };
  return pass(pass(px, 1, 0), 0, 1);
}

/** Lanczos and sharpening can go slightly out of range. */
function clampRange(px) {
  for (let i = 0; i < px.length; i += 4) {
    const a = Math.min(1, Math.max(0, px[i + 3]));
    px[i + 3] = a;
    for (let c = 0; c < 3; c++) px[i + c] = Math.min(a, Math.max(0, px[i + c]));
  }
}

function saturate(px, amount) {
  if (amount === 1) return;
  for (let i = 0; i < px.length; i += 4) {
    const l = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    for (let c = 0; c < 3; c++) px[i + c] = l + (px[i + c] - l) * amount;
  }
}

function sharpen(px, width, height, amount) {
  if (!amount) return;
  const soft = blur(px, width, height, 0.8);
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3], sa = soft[i + 3];
    if (a <= 0 || sa <= 0) continue;
    for (let c = 0; c < 3; c++) px[i + c] += amount * (px[i + c] - (soft[i + c] / sa) * a);
  }
}

/** Fade the edge of a cut-out inwards, so none of the removed background comes back. */
function feather(px, width, height, radius) {
  if (!radius) return;
  const soft = blur(px, width, height, radius);
  for (let i = 0; i < px.length; i += 4) {
    const keep = Math.min(1, Math.max(0, soft[i + 3] * 2 - 1));
    for (let c = 0; c < 4; c++) px[i + c] *= keep;
  }
}

function vignette(px, width, height, amount) {
  if (!amount) return;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = ((x + 0.5) / width) * 2 - 1, dy = ((y + 0.5) / height) * 2 - 1;
      const t = Math.min(1, Math.max(0, (Math.hypot(dx, dy) - 0.55) / 0.8));
      const k = 1 - (amount / 100) * t * t * (3 - 2 * t);
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) px[i + c] *= k;
    }
  }
}

/** Solid strips along the edges of the picture window. */
function drawEdges(card, size, win, { top, bottom, left, right }, rgb) {
  const x0 = win.x + Math.round(left), x1 = win.x + win.width - Math.round(right);
  const y0 = win.y + Math.round(top), y1 = win.y + win.height - Math.round(bottom);
  for (let y = win.y; y < win.y + win.height; y++) {
    for (let x = win.x; x < win.x + win.width; x++) {
      if (x >= x0 && x < x1 && y >= y0 && y < y1) continue;
      card.set([...rgb, 1], (y * size.width + x) * 4);
    }
  }
}

function toBytes(px, { width, height }) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    const a = px[i + 3];
    if (a <= 0) continue;
    for (let c = 0; c < 3; c++) data[i + c] = (px[i + c] / a) * 255;
    data[i + 3] = a * 255;
  }
  return { width, height, data };
}

/** Only the picture, untoned unless `toned` is set and without borders: used to measure brightness. */
export function renderPicture({ image, mask = null, state, toned = false }) {
  const win = windowOf(state);
  const px = drawPicture(image, isUnit(state) ? mask : null, state.view, toned ? state.tone : NEUTRAL_TONE, win);
  clampRange(px);
  return toBytes(px, win);
}

/** The finished card as { width, height, data }. `frame` is the 191x280 base game frame. */
export function renderCard({ image, mask = null, state, frame = null, crop = null }) {
  const size = SIZES[state.kind];
  const win = windowOf(state);
  const unit = isUnit(state);
  const px = drawPicture(image, unit ? mask : null, state.view, state.tone, win, crop);
  clampRange(px);
  saturate(px, state.tone.saturation);
  sharpen(px, win.width, win.height, state.tone.sharpen);
  if (unit) feather(px, win.width, win.height, state.feather);
  clampRange(px);
  if (unit) return toBytes(px, size);

  vignette(px, win.width, win.height, state.vignette);
  const card = new Float32Array(size.width * size.height * 4);
  const back = parseColour(state.background);
  for (let y = 0; y < win.height; y++) {
    for (let x = 0; x < win.width; x++) {
      const s = (y * win.width + x) * 4;
      const d = ((y + win.y) * size.width + x + win.x) * 4;
      for (let c = 0; c < 3; c++) card[d + c] = px[s + c] + back[c] * (1 - px[s + 3]);
      card[d + 3] = 1;
    }
  }
  drawEdges(card, size, win, state.bars, [0, 0, 0]);
  const { mode, thickness: t, colour } = state.border;
  if (mode === 'plain' || mode === 'both') {
    drawEdges(card, size, win, { top: t, bottom: t, left: t, right: t }, parseColour(colour));
  }
  if (mode === 'frame' || mode === 'both') {
    if (!frame) throw new Error('The frame picture is missing.');
    for (let i = 0; i < card.length; i += 4) {
      const a = frame.data[i + 3] / 255;
      for (let c = 0; c < 3; c++) card[i + c] = (frame.data[i + c] / 255) * a + card[i + c] * (1 - a);
      card[i + 3] = a + card[i + 3] * (1 - a);
    }
  }
  return toBytes(card, size);
}
