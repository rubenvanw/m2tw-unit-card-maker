import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeTga, decodeTga } from '../src/core/tga.js';

function sample(width, height, noisy = true) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i++) data[i] = noisy && (i >> 6) % 2 ? (i * 7919) % 251 : 40;
  return { width, height, data };
}

test('writes the header the game uses', () => {
  const h = [...encodeTga(sample(191, 280)).slice(0, 18)];
  assert.deepEqual(h, [0, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 191, 0, 24, 1, 32, 0x28]);
});

test('a card is the same after writing and reading', () => {
  for (const [w, h] of [[191, 280], [48, 64], [1, 1], [129, 3], [300, 2]]) {
    for (const noisy of [true, false]) {
      const img = sample(w, h, noisy);
      const back = decodeTga(encodeTga(img));
      assert.equal(back.width, w);
      assert.equal(back.height, h);
      assert.deepEqual(back.data, img.data);
    }
  }
});

test('flat rows are compressed', () => {
  assert.ok(encodeTga(sample(191, 280, false)).length < 280 * 2 * 5 + 19);
});

test('reads uncompressed bottom-up 24-bit files', () => {
  const file = new Uint8Array(18 + 6);
  file[2] = 2; file[12] = 1; file[14] = 2; file[16] = 24;
  file.set([1, 2, 3, 4, 5, 6], 18); // bottom pixel first, as blue green red
  assert.deepEqual([...decodeTga(file).data], [6, 5, 4, 255, 3, 2, 1, 255]);
});

test('ignores the fourth byte when a 32-bit file declares no alpha', () => {
  const file = new Uint8Array(18 + 4);
  file[2] = 2; file[12] = 1; file[14] = 1; file[16] = 32;
  file.set([1, 2, 3, 0], 18);
  assert.deepEqual([...decodeTga(file).data], [3, 2, 1, 255]);
});

test('explains damaged and unknown files', () => {
  assert.throws(() => decodeTga(encodeTga(sample(20, 20)).slice(0, 60)), /ends too early/);
  assert.throws(() => decodeTga(new Uint8Array(18)), /not supported/);
  assert.throws(() => decodeTga(new Uint8Array(3)), /too short/);
});
