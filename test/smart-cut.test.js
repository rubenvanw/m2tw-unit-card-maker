import test from 'node:test';
import assert from 'node:assert/strict';
import { minCut, DIRECTIONS } from '../src/core/min-cut.js';
import { smartCut, fillOutline, tidy } from '../src/core/smart-cut.js';

let seed = 5;
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };

/** What a division costs: broken links plus pixels on the side they do not prefer. */
function price(kept, w, h, terminal, links) {
  let sum = 0;
  for (let p = 0; p < w * h; p++) {
    if (kept[p] ? terminal[p] < 0 : terminal[p] > 0) sum += Math.abs(terminal[p]);
    DIRECTIONS.forEach(([dx, dy], d) => {
      const x = (p % w) + dx, y = Math.floor(p / w) + dy;
      if (x >= 0 && y >= 0 && x < w && y < h && kept[p] && !kept[y * w + x]) sum += links[p * 8 + d];
    });
  }
  return sum;
}

test('finds the cheapest cut: compared with every possible division of small grids', () => {
  for (let round = 0; round < 150; round++) {
    const [w, h] = [[3, 3], [4, 3], [2, 5], [5, 2]][round % 4];
    const n = w * h;
    const terminal = Int32Array.from({ length: n }, () => Math.floor(random() * 41) - 20);
    const links = new Int32Array(n * 8);
    for (let p = 0; p < n; p++) {
      DIRECTIONS.forEach(([dx, dy], d) => {
        const x = (p % w) + dx, y = Math.floor(p / w) + dy;
        if (x >= 0 && y >= 0 && x < w && y < h) links[p * 8 + d] = Math.floor(random() * 12);
      });
    }
    let best = Infinity;
    for (let bits = 0; bits < 1 << n; bits++) {
      best = Math.min(best, price(Array.from({ length: n }, (_, p) => (bits >> p) & 1), w, h, terminal, links));
    }
    assert.equal(price(minCut(w, h, terminal.slice(), links.slice()), w, h, terminal, links), best, `round ${round}`);
  }
});

test('fills an outline', () => {
  const inside = fillOutline([{ x: 2, y: 1 }, { x: 6, y: 1 }, { x: 6, y: 4 }, { x: 2, y: 4 }], 8, 6);
  assert.equal(inside.reduce((a, b) => a + b), 12);
  assert.equal(inside[1 * 8 + 2], 1);
  assert.equal(inside[4 * 8 + 2], 0);
});

test('tidy removes loose bits and fills small holes', () => {
  const kept = new Uint8Array(400);
  for (let y = 4; y < 16; y++) kept.fill(1, y * 20 + 4, y * 20 + 16);
  kept[10 * 20 + 10] = 0;
  kept[0] = 1;
  tidy(kept, 20, 20, 0.05, 0.05);
  assert.equal(kept[0], 0);
  assert.equal(kept[210], 1);
  assert.equal(kept[19], 0);
  const open = new Uint8Array(400), wanted = new Uint8Array(400);
  kept[210] = 0; open[210] = 1; kept[0] = 1; wanted[0] = 1;
  tidy(kept, 20, 20, Infinity, 0.05, wanted, open);
  assert.equal(kept[210], 0); // marked to remove
  assert.equal(kept[0], 1); // marked to keep
  assert.equal(kept[84], 0); // not marked
});

test('finds a figure on a noisy background inside a loose outline', () => {
  const width = 500, height = 400;
  const data = new Uint8ClampedArray(width * height * 4);
  const figure = (x, y) => Math.hypot((x - 250) / 60, (y - 200) / 120) < 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const grain = (random() - 0.5) * 70;
      const colour = figure(x, y) ? (y < 180 ? [190, 190, 205] : [150, 40, 40]) : [80, 100, 40];
      data.set([...colour.map((c) => c + grain), 255], (y * width + x) * 4);
    }
  }
  const image = { width, height, data };
  const outline = Array.from({ length: 40 }, (_, i) => ({
    x: 250 + 100 * Math.cos((i * Math.PI) / 20), y: 200 + 155 * Math.sin((i * Math.PI) / 20),
  }));
  const mask = smartCut(image, outline);
  let wrong = 0, size = 0;
  for (let p = 0; p < mask.length; p++) {
    const f = figure(p % width, Math.floor(p / width));
    size += f;
    if ((mask[p] > 127) !== f) wrong++;
  }
  assert.ok(wrong / size < 0.02, `${((100 * wrong) / size).toFixed(1)}% wrong`);
  // Marks: remove part of the lower half, and keep the top.
  const marks = [
    { keep: false, radius: 14, points: [{ x: 200, y: 240 }, { x: 300, y: 240 }, { x: 200, y: 270 }, { x: 300, y: 270 }, { x: 220, y: 300 }, { x: 280, y: 300 }] },
    { keep: true, radius: 8, points: [{ x: 250, y: 120 }, { x: 250, y: 190 }] },
  ];
  const less = smartCut(image, outline, marks.slice(0, 1), mask);
  assert.equal(less[270 * width + 250], 0);
  const more = smartCut(image, outline, marks, less);
  assert.equal(more[270 * width + 250], 0);
  assert.equal(more[150 * width + 250], 255);
  // A mark to remove never adds, and a mark to keep never takes away (apart from the soft rim).
  let added = 0, lost = 0;
  for (let p = 0; p < mask.length; p++) { added += less[p] > 200 && mask[p] < 50; lost += less[p] > 200 && more[p] < 50; }
  assert.deepEqual([added, lost], [0, 0]);
  assert.equal(smartCut(image, [{ x: 5, y: 5 }, { x: 6, y: 5 }, { x: 6, y: 6 }]), null);
});
