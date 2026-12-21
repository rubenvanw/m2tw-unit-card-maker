// Which part of the source image is shown on the card.
// A view is { cx, cy, height, angle, flip }: centre and height of the crop in source pixels.

import { windowOf } from './card.js';

export const MIN_HEIGHT = 16;

export const cropWidth = (view, win) => (view.height * win.width) / win.height;

const between = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clampHeight = (h, image) => between(h, MIN_HEIGHT, 4 * Math.max(image.width, image.height, MIN_HEIGHT));

/** Largest crop without empty edges. */
export function fillView(image, state) {
  const win = windowOf(state);
  const height = Math.min(image.height, (image.width * win.height) / win.width);
  return { ...state.view, cx: image.width / 2, cy: image.height / 2, height: clampHeight(height, image) };
}

/** Whole image visible, with empty edges where the shape differs. */
export function fitView(image, state) {
  const win = windowOf(state);
  const height = Math.max(image.height, (image.width * win.height) / win.width);
  return { ...state.view, cx: image.width / 2, cy: image.height / 2, height: clampHeight(height, image) };
}

/** Source position under a point on the card; (0, 0) is the middle of the picture window. */
export function toSource(view, win, x, y) {
  const s = view.height / win.height;
  const rad = (view.angle * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return {
    x: view.cx + (view.flip ? -1 : 1) * (cos * x + sin * y) * s,
    y: view.cy + (-sin * x + cos * y) * s,
  };
}

/** Move the picture by a distance in card pixels. The centre always stays on the image. */
export function panView(view, win, image, dx, dy) {
  const p = toSource(view, win, -dx, -dy);
  return { ...view, cx: between(p.x, 0, image.width), cy: between(p.y, 0, image.height) };
}

/** Zoom by a factor (above 1 is closer) while the source point under (x, y) stays in place. */
export function zoomView(view, win, image, factor, x = 0, y = 0) {
  const height = clampHeight(view.height / factor, image);
  const before = toSource(view, win, x, y);
  const after = toSource({ ...view, height }, win, x, y);
  return {
    ...view,
    height,
    cx: between(view.cx + before.x - after.x, 0, image.width),
    cy: between(view.cy + before.y - after.y, 0, image.height),
  };
}
