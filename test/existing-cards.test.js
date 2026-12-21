// Rebuild finished cards of the submod from its screenshots and compare them with the shipped files.
// Needs the submod folder and ImageMagick (only to read the JPG files); skipped when they are missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { newState, FRAME_WINDOW } from '../src/core/card.js';
import { renderCard } from '../src/core/render-card.js';
import { encodeTga, decodeTga } from '../src/core/tga.js';

const run = promisify(execFile);
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const repo = process.env.SUBMOD_REPO ?? here('../../jlmp_vanilla_kingdoms_unit_submod_github_repo');
const shots = `${repo}/screenshots/unit_info`;

async function rgba(file, width, height) {
  const { stdout } = await run('magick', [file, '-depth', '8', 'rgba:-'], { encoding: 'buffer', maxBuffer: 1 << 28 });
  assert.equal(stdout.length, width * height * 4);
  return { width, height, data: new Uint8ClampedArray(stdout) };
}

const cards = [
  // screenshot, shipped card, crop, tone: the same values as in crops.txt
  ['fianna', 'ireland/fianna', [309, 470, 250, 215], { gamma: 1.3, contrast: 4 }],
  ['gwynedd_swordsmen (2)', 'wales/gwynedd_swordsmen', [395, 600, 735, 270], {}],
  ['dismounted_templar_knights', 'jerusalem/dismounted_templar_knights', [309, 470, 1175, 185], { gamma: 0.78 }],
  ['hungarian_swordsmen (2)', 'hungary/hungarian_swordsmen', [400, 610, 510, 430], { gamma: 1.15, contrast: 5, midpoint: 50 }],
];

const skip = existsSync(shots) ? false : 'the submod folder is not on this computer';
let frame;
test.before(async () => { if (!skip) frame = await rgba(here('../assets/frame_template.png'), 191, 280); });

for (const [shot, card, [width, height, x, y], tone] of cards) {
  test(`rebuilds ${card}`, { skip }, async () => {
    const image = await rgba(`${shots}/${shot}.jpg`, 1920, 1080);
    const state = newState('info');
    Object.assign(state.tone, tone);
    const mine = decodeTga(encodeTga(renderCard({ image, state, frame, crop: { x, y, width, height } })));
    const shipped = decodeTga(await readFile(`${repo}/data/ui/unit_info/${card}_info.tga`));
    let worstFrame = 0, worst = 0, sum = 0, count = 0;
    for (let i = 0; i < mine.data.length; i += 4) {
      const px = (i / 4) % 191, py = Math.floor(i / 4 / 191);
      const inside = px >= FRAME_WINDOW.x && px < 180 && py >= FRAME_WINDOW.y && py < 268;
      for (let c = 0; c < 4; c++) {
        if (c < 3 && shipped.data[i + 3] === 0 && mine.data[i + 3] === 0) continue;
        const diff = Math.abs(mine.data[i + c] - shipped.data[i + c]);
        if (inside) { worst = Math.max(worst, diff); sum += diff; count++; } else worstFrame = Math.max(worstFrame, diff);
      }
    }
    console.log(`${card}: frame max ${worstFrame}, picture max ${worst}, average ${(sum / count).toFixed(3)}`);
    assert.equal(worstFrame, 0);
    assert.ok(worst <= 2, `largest difference in the picture is ${worst}`);
  });
}
