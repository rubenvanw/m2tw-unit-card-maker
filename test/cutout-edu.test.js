import test from 'node:test';
import assert from 'node:assert/strict';
import { newMask, magicWand, brushStroke, packMask, unpackMask } from '../src/core/cutout.js';
import { parseUnits, cardPath } from '../src/core/edu.js';

// Blue background with a red wall in the middle column: the wall splits the background in two.
const image = { width: 9, height: 5, data: new Uint8ClampedArray(9 * 5 * 4) };
for (let i = 0; i < 45; i++) image.data.set(i % 9 === 4 ? [200, 0, 0, 255] : [10, 10, 200 + (i % 3), 255], i * 4);

test('magic wand stops at other colours unless told to go everywhere', () => {
  const mask = newMask(image);
  assert.equal(magicWand(image, mask, 0, 0, { tolerance: 5 }), 20);
  assert.equal(mask[4], 255);
  assert.equal(mask[5], 255);
  assert.equal(magicWand(image, mask, 0, 0, { tolerance: 5, connected: false }), 40);
  assert.equal(mask[5], 0);
  magicWand(image, mask, 8, 4, { tolerance: 5, value: 255 });
  assert.equal(mask[5], 255);
  assert.equal(mask[0], 0);
  assert.equal(magicWand(image, mask, -1, 0), 0);
});

test('magic wand removes loose specks but keeps larger parts', () => {
  const field = { width: 60, height: 40, data: new Uint8ClampedArray(60 * 40 * 4) };
  const part = (x, y) => (x > 30 && x < 45 && y > 10 && y < 30) || (x > 8 && x < 12 && y > 8 && y < 12);
  for (let i = 0; i < 2400; i++) field.data.set(part(i % 60, Math.floor(i / 60)) ? [220, 220, 220, 255] : [40, 60, 20, 255], i * 4);
  const mask = newMask(field);
  magicWand(field, mask, 1, 1, { tolerance: 20, specks: 50 });
  assert.equal(mask[10 * 60 + 10], 0);
  assert.equal(mask[20 * 60 + 38], 255);
  assert.equal(mask[11 * 60 + 31], 255); // the corner stays sharp
  const all = newMask(field);
  magicWand(field, all, 1, 1, { tolerance: 20 });
  assert.equal(all[10 * 60 + 10], 255);
});

test('magic wand handles a full screenshot', () => {
  const big = { width: 1920, height: 1080, data: new Uint8ClampedArray(1920 * 1080 * 4) };
  assert.equal(magicWand(big, newMask(big), 5, 5), 1920 * 1080);
});

test('brush erases a stroke and restores it', () => {
  const big = { width: 60, height: 40 };
  const mask = newMask(big);
  brushStroke(big, mask, { x: 10, y: 20 }, { x: 50, y: 20 }, 5, 0);
  assert.equal(mask[20 * 60 + 30], 0);
  assert.equal(mask[10 * 60 + 30], 255);
  brushStroke(big, mask, { x: 30, y: 20 }, { x: 30, y: 20 }, 3, 255);
  assert.equal(mask[20 * 60 + 30], 255);
  assert.equal(mask[20 * 60 + 12], 0);
  brushStroke(big, mask, { x: -50, y: -50 }, { x: -40, y: -50 }, 5, 0);
});

test('masks survive packing, and a wrong size is refused', () => {
  const mask = Uint8Array.from([255, 255, 0, 0, 0, 128, 255]);
  assert.deepEqual(unpackMask(packMask(mask), 7), mask);
  assert.throws(() => unpackMask(packMask(mask), 8), /does not match/);
  assert.throws(() => unpackMask([0, 1e9], 8), /does not match/);
});

test('reads units from export_descr_unit.txt', () => {
  const units = parseUnits([
    'type             NE Bodyguard',
    "dictionary       NE_Bodyguard      ; General's Bodyguard",
    'attributes       sea_faring, mercenary_unit, can_withdraw',
    'ownership        england, scotland,France ; comment',
    ';type            Old Unit',
    'type             No Dictionary',
  ].join('\r\n'));
  assert.deepEqual(units, [
    { type: 'NE Bodyguard', dictionary: 'NE_Bodyguard', factions: ['england', 'scotland', 'france'], mercenary: true },
  ]);
});

test('card paths follow the game, and unsafe names are refused', () => {
  assert.equal(cardPath('info', 'Ireland', 'Fianna'), 'ui/unit_info/ireland/fianna_info.tga');
  assert.equal(cardPath('unit-large', 'ireland', 'fianna'), 'ui/units/ireland/#fianna.tga');
  assert.equal(cardPath('unit-small', 'ireland', 'fianna'), 'ui/units/ireland/#fianna.tga');
  for (const bad of ['', '../x', 'a/b', 'a\\b', 'c:x', '..']) {
    assert.throws(() => cardPath('info', 'ireland', bad));
    assert.throws(() => cardPath('info', bad, 'fianna'));
  }
});
