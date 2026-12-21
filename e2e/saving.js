// Saving to a mod, backups, files and projects. Works on a small copy of the mod in tmp/.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { decodeTga } from '../src/core/tga.js';

const run = promisify(execFile);
const text = (app, selector) => app.run(`document.querySelector(${JSON.stringify(selector)}).textContent`);

/** Make the copy of the mod. Returns its data folder. */
export async function prepareMod(work, repo) {
  const data = path.join(work, 'mod', 'data');
  const cards = path.join('ui', 'unit_info', 'ireland');
  await mkdir(path.join(data, cards), { recursive: true });
  await copyFile(path.join(repo, 'data/export_descr_unit.txt'), path.join(data, 'export_descr_unit.txt'));
  await copyFile(path.join(repo, 'data', cards, 'fianna_info.tga'), path.join(data, cards, 'fianna_info.tga'));
  return data;
}

/** ImageMagick, a second reader, must see the same picture as this app. */
async function sameInImageMagick(file, width, height) {
  const mine = decodeTga(await readFile(file));
  assert.deepEqual([mine.width, mine.height], [width, height]);
  const { stdout } = await run('magick', [file, '-depth', '8', 'rgba:-'], { encoding: 'buffer', maxBuffer: 1 << 26 });
  assert.equal(Buffer.compare(stdout, Buffer.from(mine.data)), 0);
  return mine;
}

const helpers = (app, answers) => {
  const starts = (selector) => (start) =>
    app.until(`document.querySelector('${selector}').textContent.startsWith(${JSON.stringify(start)})`, `"${start}"`);
  return { place: starts('#place'), said: starts('#message'), answer: (a) => writeFile(answers, JSON.stringify(a)) };
};

export async function saving(app, check, { shot, data, work, profile, answers, dialogs }) {
  const { place, said, answer } = helpers(app, answers);
  const stage = await app.centre('#stage');
  const card = path.join(data, 'ui/unit_info/ireland/fianna_info.tga');
  const original = await readFile(card);

  await check('lists the factions and units of the mod', async () => {
    if (dialogs) {
      await place('Choose the folder');
      await answer({ open: path.join(work, 'mod') });
      await app.click('#choose-folder');
    }
    await place('Choose a faction');
    await app.set('#faction', 'ireland');
    const units = await app.run('[...document.querySelectorAll("#units option")].map((o) => o.value)');
    assert.ok(units.includes('fianna') && units.length < 100, `${units.length} units`);
    await app.set('#unit', 'Fianna');
    await place('Replaces ui/unit_info/ireland/fianna_info.tga');
    assert.equal(await app.run('document.querySelector("#compare-box").hidden'), false);
    assert.equal(await app.run('document.querySelector("#save").disabled'), true);
  });

  await check('replaces a card only after asking, and keeps a backup', async () => {
    await app.drop(shot);
    await app.drag(stage, { x: stage.x + 200, y: stage.y });
    await app.until('!document.querySelector("#save").disabled', 'the save button');
    await app.click('#save');
    await app.until('document.querySelector("#ask").open', 'the question');
    await app.shot('10-replace');
    await app.click('#ask button[value="no"]');
    assert.deepEqual(await readFile(card), original);

    await app.click('#save');
    await app.until('document.querySelector("#ask").open', 'the question');
    await app.click('#ask-yes');
    await said('Saved');
    const saved = await sameInImageMagick(card, 191, 280);
    for (const [x, y] of [[95, 140], [30, 60], [160, 250], [4, 100]]) {
      const i = (y * 191 + x) * 4;
      assert.deepEqual([...saved.data.slice(i, i + 4)], await app.pixel('#preview', x, y));
    }
    assert.equal(saved.data[3], 0);
    const backups = path.join(profile, 'card-backups/ui/unit_info/ireland');
    const names = await readdir(backups);
    assert.equal(names.length, 1);
    assert.deepEqual(await readFile(path.join(backups, names[0])), original);
  });

  await check('saves both sizes of unit cards with transparency', async () => {
    await app.click('input[value="unit-large"] + span');
    await place('New file: ui/units/ireland/#fianna.tga');
    await app.click('input[value="wand"] + span');
    await app.click({ x: stage.x, y: 110 });
    await app.click('#save');
    await said('Saved');
    const file = path.join(data, 'ui/units/ireland/#fianna.tga');
    const large = await sameInImageMagick(file, 191, 280);
    const alphas = new Set();
    for (let i = 3; i < large.data.length; i += 4) alphas.add(large.data[i]);
    assert.ok(alphas.has(0) && alphas.has(255));

    await app.click('input[value="unit-small"] + span');
    await place('Replaces');
    await app.set('#unit', 'fianna_small');
    await place('New file');
    await app.click('#save');
    await app.until('document.querySelector("#message").textContent.includes("fianna_small")', 'the message');
    await sameInImageMagick(path.join(data, 'ui/units/ireland/#fianna_small.tga'), 48, 64);
  });

  await check('refuses names that are not a card', async () => {
    await app.set('#unit', '../../evil');
    await place('Enter a unit name');
    assert.equal(await app.run('document.querySelector("#save").disabled'), true);
  });
}

export async function projects(app, check, { shot, work, answers }) {
  const { said, answer } = helpers(app, answers);
  const stage = await app.centre('#stage');
  await app.drop(shot);
  await app.set('#unit', 'fianna');

  await check('saves as TGA and PNG files', async () => {
    for (const type of ['tga', 'png']) {
      const file = path.join(work, `card.${type}`);
      await answer({ save: file });
      await app.click('#save-as');
      await said(`Saved ${file}`);
      const { stdout } = await run('magick', ['identify', '-format', '%m %wx%h', file]);
      assert.equal(stdout, `${type.toUpperCase()} 191x280`);
    }
  });

  await check('a project brings everything back, also when the picture was moved', async () => {
    await app.click('input[value="unit-large"] + span');
    await app.click('input[value="wand"] + span');
    await app.click({ x: stage.x, y: 110 });
    await app.set('#s-feather', 1.5);
    const before = await app.print('#preview');
    const file = path.join(work, 'test.unitcard');
    await answer({ save: file, open: file });
    await app.click('#save-project');
    await said(`Saved ${file}`);

    await app.click('#restore-all');
    await app.set('#unit', 'other');
    assert.notEqual(await app.print('#preview'), before);
    await app.click('#open-project');
    await app.until('document.querySelector("#ask").open', 'the warning about unsaved work');
    await app.click('#ask-yes');
    await said('Project opened');
    await app.settle();
    assert.equal(await app.print('#preview'), before);
    assert.equal(await app.run('document.querySelector("#unit").value'), 'fianna');

    const project = JSON.parse(await readFile(file, 'utf8'));
    project.picture.path = path.join(work, 'gone.jpg');
    await writeFile(file, JSON.stringify(project));
    await app.click('#restore-all');
    await app.click('#open-project');
    await app.until('document.querySelector("#ask").open', 'the warning about unsaved work');
    await app.click('#ask-yes');
    await app.until('document.querySelector("#ask-title").textContent.startsWith("Where")', 'the question');
    await answer({ open: shot });
    await app.click('#ask-yes');
    await app.until('document.querySelector("#picture-name").textContent.startsWith("fianna.jpg")', 'the picture');
    await app.settle();
    assert.equal(await app.print('#preview'), before);
  });

  await check('a pasted picture is stored in its project', async () => {
    await app.run(`(async () => {
      const c = new OffscreenCanvas(300, 400); const x = c.getContext('2d');
      x.fillStyle = '#c03020'; x.fillRect(0, 0, 300, 400); x.fillStyle = '#2040a0'; x.fillRect(0, 0, 150, 400);
      const data = new DataTransfer();
      data.items.add(new File([await c.convertToBlob()], 'image.png', { type: 'image/png' }));
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
    })()`);
    await app.until('document.querySelector("#picture-name").textContent.startsWith("pasted")', 'the pasted picture');
    await app.settle();
    const before = await app.print('#preview');
    const file = path.join(work, 'pasted.unitcard');
    await answer({ save: file, open: file });
    await app.click('#save-project');
    await said(`Saved ${file}`);
    await app.drop(shot);
    await app.click('#open-project');
    await app.until('document.querySelector("#picture-name").textContent.startsWith("pasted")', 'the project');
    await app.settle();
    assert.equal(await app.print('#preview'), before);
  });

  await check('files that are not pictures give a clear message', async () => {
    const file = path.join(work, 'not a picture.jpg');
    await writeFile(file, 'hello');
    await app.drop(file, { opens: false });
    await said('not a picture.jpg could not be opened');
    app.problems.length = 0; // the app also logs this error
    assert.match(await text(app, '#picture-name'), /^pasted/);
  });
}
