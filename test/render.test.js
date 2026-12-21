import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, cleanState, windowOf, FRAME_WINDOW } from '../src/core/card.js';
import { renderCard, renderPicture } from '../src/core/render-card.js';
import { fillView, fitView, panView, zoomView, toSource, cropWidth } from '../src/core/view.js';
import { toneTable, measure, autoTone, TARGET } from '../src/core/tone.js';

function picture(width, height, colourAt) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = colourAt(x, y);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}
const at = (img, x, y) => [...img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
const near = (a, b, d = 1e-6) => assert.ok(Math.abs(a - b) <= d, `${a} is not close to ${b}`);
const grey = picture(400, 600, () => [100, 100, 100]);
const clear = picture(191, 280, () => [0, 0, 0, 0]);

function info(image, change = {}) {
  const state = cleanState({ ...newState('info'), ...change });
  state.view = { ...fillView(image, state), ...(change.view ?? {}) };
  return state;
}

test('fill leaves no empty edges and fit shows everything', () => {
  for (const image of [picture(1920, 1080, () => [1, 1, 1]), picture(300, 900, () => [1, 1, 1])]) {
    const state = newState('info');
    const win = windowOf(state);
    const fill = fillView(image, state), fit = fitView(image, state);
    assert.ok(fill.height <= image.height + 1e-9 && cropWidth(fill, win) <= image.width + 1e-9);
    assert.ok(fit.height >= image.height - 1e-9 && cropWidth(fit, win) >= image.width - 1e-9);
  }
});

test('zoom keeps the point under the mouse in place, also when turned and mirrored', () => {
  const win = FRAME_WINDOW;
  for (const view of [
    { cx: 200, cy: 300, height: 257, angle: 0, flip: false },
    { cx: 200, cy: 300, height: 257, angle: 17, flip: true },
  ]) {
    const next = zoomView(view, win, grey, 1.5, 30, -20);
    const a = toSource(view, win, 30, -20), b = toSource(next, win, 30, -20);
    near(a.x, b.x); near(a.y, b.y);
    near(next.height, 257 / 1.5);
  }
});

test('dragging moves the picture with the mouse', () => {
  const view = { cx: 200, cy: 300, height: 257, angle: 0, flip: false };
  const next = panView(view, FRAME_WINDOW, grey, 10, -5);
  near(next.cx, 190); near(next.cy, 305);
  near(panView({ ...view, flip: true }, FRAME_WINDOW, grey, 10, 0).cx, 210);
});

test('plain border has the chosen thickness and colour', () => {
  const card = renderCard({ image: grey, state: info(grey, { border: { mode: 'plain', thickness: 5, colour: '#102030' } }) });
  assert.deepEqual(at(card, 4, 100), [16, 32, 48, 255]);
  assert.deepEqual(at(card, 186, 279), [16, 32, 48, 255]);
  assert.deepEqual(at(card, 5, 100), [100, 100, 100, 255]);
  assert.deepEqual(at(card, 185, 274), [100, 100, 100, 255]);
});

test('with a frame, the area outside the picture stays transparent', () => {
  const card = renderCard({ image: grey, state: info(grey), frame: clear });
  assert.deepEqual(at(card, 10, 100), [0, 0, 0, 0]);
  assert.deepEqual(at(card, 11, 11), [100, 100, 100, 255]);
  assert.deepEqual(at(card, 179, 267), [100, 100, 100, 255]);
  assert.deepEqual(at(card, 180, 100), [0, 0, 0, 0]);
});

test('black bars and vignette darken the right places', () => {
  const none = { mode: 'none', thickness: 0, colour: '#000000' };
  const bars = renderCard({ image: grey, state: info(grey, { border: none, bars: { top: 20, bottom: 0, left: 0, right: 0 } }) });
  assert.deepEqual(at(bars, 90, 19), [0, 0, 0, 255]);
  assert.deepEqual(at(bars, 90, 20), [100, 100, 100, 255]);
  const dark = renderCard({ image: grey, state: info(grey, { border: none, vignette: 100 }) });
  assert.equal(at(dark, 95, 140)[0], 100);
  assert.ok(at(dark, 0, 0)[0] < 5);
});

test('mirroring and turning by 180 degrees', () => {
  const half = picture(191, 280, (x, y) => [x < 95 ? 200 : 20, y < 140 ? 200 : 20, 0]);
  const border = { mode: 'none' };
  const plain = info(half, { border });
  const flip = info(half, { border, view: { flip: true } });
  const turn = info(half, { border, view: { angle: 180 } });
  assert.deepEqual(at(renderCard({ image: half, state: plain }), 10, 10), [200, 200, 0, 255]);
  assert.deepEqual(at(renderCard({ image: half, state: flip }), 10, 10), [20, 200, 0, 255]);
  const turned = at(renderCard({ image: half, state: turn }), 10, 10);
  assert.ok(turned[0] < 25 && turned[1] < 25);
});

test('turning clockwise moves the top of the picture to the right', () => {
  const dot = picture(300, 300, (x, y) => (Math.hypot(x - 150, y - 90) < 12 ? [255, 255, 255] : [0, 0, 0]));
  const state = info(dot, { border: { mode: 'none' }, view: { height: 280, angle: 90 } });
  assert.ok(at(renderCard({ image: dot, state }), 155, 140)[0] > 200);
});

test('unit cards are transparent where the mask or the image is', () => {
  const state = newState('unit-small');
  const image = picture(48, 64, (x) => [90, 80, 70, x < 10 ? 0 : 255]);
  state.view = fillView(image, state);
  const mask = new Uint8Array(48 * 64).fill(255);
  mask.fill(0, 48 * 40);
  const card = renderCard({ image, mask, state });
  assert.equal(card.width, 48);
  assert.equal(at(card, 3, 10)[3], 0);
  assert.equal(at(card, 30, 60)[3], 0);
  assert.deepEqual(at(card, 30, 20), [90, 80, 70, 255]);
  const soft = renderCard({ image, mask, state: { ...state, feather: 2 } });
  assert.equal(at(soft, 9, 20)[3], 0);
  assert.ok(at(soft, 11, 20)[3] < 255);
  assert.equal(at(soft, 30, 20)[3], 255);
});

test('info cards ignore the cut-out and fill empty space with the background', () => {
  const state = info(grey, { border: { mode: 'none' }, background: '#0a141e' });
  state.view.height = 1200;
  const card = renderCard({ image: grey, mask: new Uint8Array(400 * 600), state });
  assert.deepEqual(at(card, 2, 2), [10, 20, 30, 255]);
  assert.deepEqual(at(card, 95, 140), [100, 100, 100, 255]);
});

test('tone: neutral changes nothing, and lower contrast undoes higher contrast', () => {
  toneTable({}).forEach((v, i) => near(v, i / 255, 1e-6));
  const up = toneTable({ contrast: 4 }), down = toneTable({ contrast: -4 });
  for (const i of [20, 100, 180, 240]) near(down[Math.round(up[i] * 255)], i / 255, 0.02);
  near(toneTable({ gamma: 2 })[64], Math.sqrt(64 / 255), 1e-6);
});

test('auto tone brings dark pictures into the range of the base cards', () => {
  const dark = picture(169, 257, (x, y) => { const v = 5 + 140 * (((x * 13 + y * 7) % 100) / 100) ** 2; return [v, v, v]; });
  const tone = autoTone(dark);
  const m = measure(dark, toneTable(tone));
  assert.ok(m.mean >= TARGET.meanRange[0] && m.mean <= TARGET.meanRange[1], `mean ${m.mean}`);
  assert.ok(m.sd >= TARGET.sdRange[0] && m.sd <= TARGET.sdRange[1], `sd ${m.sd}`);
  assert.ok(tone.contrast <= 6);
  const state = info(dark, { border: { mode: 'frame' }, tone });
  near(measure(renderPicture({ image: dark, state, toned: true })).mean, m.mean, 3);
});

test('settings from a file are made valid', () => {
  const s = cleanState({ kind: 'hack', view: { height: -5, angle: 'x' }, border: { colour: 'red', mode: 'odd' }, bars: { top: 1e9 } });
  assert.equal(s.kind, 'info');
  assert.equal(s.view.height, 16);
  assert.equal(s.view.angle, 0);
  assert.deepEqual(s.border, { mode: 'frame', thickness: 4, colour: '#000000' });
  assert.equal(s.bars.top, 140);
  assert.deepEqual(cleanState(JSON.parse(JSON.stringify(newState('unit-small')))), newState('unit-small'));
});
