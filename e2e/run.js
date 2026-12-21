// End-to-end check of the real app: npm run test:app, or with the path of a built .exe:
// node e2e/run.js "dist/Unit Card Maker.exe". Everything it writes goes to tmp/.

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './driver.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const tmp = path.join(root, 'tmp');
const repo = process.env.SUBMOD_REPO ?? path.join(root, '../jlmp_vanilla_kingdoms_unit_submod_github_repo');
const shot = path.join(repo, 'screenshots/unit_info/fianna.jpg');
assert.ok(existsSync(shot), `This check needs ${shot}`);

const exe = process.argv[2];
await rm(path.join(tmp, 'profile'), { recursive: true, force: true });
await mkdir(tmp, { recursive: true });
const app = await launch({
  command: exe ? path.resolve(exe) : createRequire(import.meta.url)('electron'),
  args: exe ? [] : [root],
  profile: path.join(tmp, 'profile'),
  shots: path.join(tmp, 'shots'),
});

let failed = false;
async function check(name, action) {
  try {
    await action();
    assert.deepEqual(app.problems.splice(0), []);
    console.log(`ok    ${name}`);
  } catch (err) {
    failed = true;
    console.log(`FAIL  ${name}\n${err.stack}`);
    await app.shot(`fail-${name.replace(/\W+/g, '-')}`).catch(() => {});
  }
}
const sameColour = (a, b, d = 3) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= d), `${a} is not ${b}`);

try {
  const stage = await app.centre('#stage');

  await check('starts empty', async () => {
    await app.shot('1-empty');
    assert.equal(await app.run('document.querySelector("#undo").disabled'), true);
  });

  await check('opens a dropped screenshot', async () => {
    await app.drop(shot);
    assert.match(await app.run('document.querySelector("#picture-name").textContent'), /1920 x 1080/);
    assert.equal((await app.pixel('#preview', 95, 140))[3], 255);
    assert.equal((await app.pixel('#preview', 0, 0))[3], 0);
    await app.shot('2-opened');
  });

  await check('dragging moves the picture', async () => {
    const before = await app.print('#preview');
    await app.drag(stage, { x: stage.x + 250, y: stage.y });
    assert.notEqual(await app.print('#preview'), before);
  });

  await check('scrolling zooms, and undo and redo work', async () => {
    const before = await app.print('#preview');
    await app.wheel(stage, -400);
    const zoomed = await app.print('#preview');
    assert.notEqual(zoomed, before);
    await app.key('z', 2);
    assert.equal(await app.print('#preview'), before);
    await app.key('y', 2);
    assert.equal(await app.print('#preview'), zoomed);
  });

  await check('arrow keys move by one card pixel', async () => {
    const p = await app.pixel('#preview', 60, 140);
    await app.run('document.activeElement.blur()');
    await app.key('ArrowRight');
    sameColour(await app.pixel('#preview', 61, 140), p);
    await app.key('ArrowLeft');
  });

  await check('auto tone brings the picture into range', async () => {
    await app.click('#auto-tone');
    const [, mean] = /Brightness (\d+)/.exec(await app.run('document.querySelector("#stats").textContent'));
    assert.ok(mean >= 78 && mean <= 107, `brightness is ${mean}`);
    await app.shot('3-frame');
  });

  await check('plain black border and bars', async () => {
    await app.click('input[value="plain"] + span');
    await app.set('#s-border-thickness', 8);
    assert.deepEqual(await app.pixel('#preview', 7, 140), [0, 0, 0, 255]);
    await app.set('#s-bars-top', 30);
    assert.deepEqual(await app.pixel('#preview', 95, 29), [0, 0, 0, 255]);
    await app.set('#border-colour', '#803010');
    assert.deepEqual(await app.pixel('#preview', 2, 140), [128, 48, 16, 255]);
    await app.shot('4-plain-border');
    await app.set('#border-colour', '#000000');
    await app.set('#s-bars-top', 0);
  });

  await check('flip and straighten', async () => {
    const before = await app.print('#preview');
    await app.click('#flip');
    assert.notEqual(await app.print('#preview'), before);
    await app.click('#flip');
    assert.equal(await app.print('#preview'), before);
    await app.set('#s-view-angle', 8);
    await app.shot('5-turned');
    await app.set('#s-view-angle', 0);
    assert.equal(await app.print('#preview'), before);
    await app.click('input[value="frame"] + span');
  });
  await check('unit cards: magic wand, brush and undo', async () => {
    await app.click('input[value="unit-large"] + span');
    assert.equal((await app.pixel('#preview', 0, 0))[3], 255);
    await app.click('input[value="wand"] + span');
    const whole = await app.print('#preview');
    await app.click({ x: stage.x, y: 110 });
    assert.notEqual(await app.print('#preview'), whole);
    await app.shot('6-wand');

    await app.click('#erase-all');
    assert.equal((await app.pixel('#preview', 95, 140))[3], 0);
    await app.click('input[value="restore"] + span');
    await app.drag({ x: stage.x - 60, y: stage.y }, { x: stage.x + 60, y: stage.y });
    assert.equal((await app.pixel('#preview', 95, 145))[3], 255);
    assert.equal((await app.pixel('#preview', 95, 10))[3], 0);
    await app.shot('7-restored');

    const before = await app.print('#preview');
    await app.click('input[value="erase"] + span');
    await app.drag({ x: stage.x - 60, y: stage.y }, { x: stage.x + 60, y: stage.y });
    assert.equal((await app.pixel('#preview', 95, 145))[3], 0);
    await app.key('z', 2);
    assert.equal(await app.print('#preview'), before);
  });

  await check('the work area zooms and moves without changing the card', async () => {
    const before = await app.print('#preview');
    await app.wheel(stage, -600);
    await app.drag(stage, { x: stage.x + 80, y: stage.y + 40 }, 'right');
    assert.equal(await app.print('#preview'), before);
    await app.shot('8-zoomed-in');
  });

  await check('small unit card, and back to an info card', async () => {
    await app.click('input[value="unit-small"] + span');
    assert.equal(await app.run('document.querySelector("#preview").width'), 48);
    await app.click('#restore-all');
    await app.shot('9-small');
    await app.click('input[value="info"] + span');
    assert.equal(await app.run('document.querySelector("#preview").width'), 191);
    assert.equal(await app.run('document.body.dataset.tool'), 'move');
  });
} finally {
  await app.close();
}
console.log(failed ? 'Some checks failed.' : 'All checks passed.');
process.exitCode = failed ? 1 : 0;
