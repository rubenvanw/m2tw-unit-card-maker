// The cut-out tools of unit cards.

import assert from 'node:assert/strict';

export async function cutout(app, check, { shot }) {
  const stage = await app.centre('#stage');
  await app.drop(shot);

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

  await check('the tolerance changes the last wand click', async () => {
    await app.click('#restore-all');
    await app.click('input[value="wand"] + span');
    await app.set('#tolerance', 10);
    await app.click({ x: stage.x, y: 110 });
    const low = await app.print('#preview');
    await app.set('#tolerance', 45);
    assert.notEqual(await app.print('#preview'), low);
    await app.shot('wand');
    await app.set('#tolerance', 10);
    assert.equal(await app.print('#preview'), low);
    await app.click('#restore-all');
    await app.click('input[value="erase"] + span');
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
}

export async function smart(app, check, { shot }) {
  await app.drop(shot);

  await check('smart cut: outline, marks, brush and undo', async () => {
    await app.click('input[value="unit-large"] + span');
    await app.click('input[value="smart"] + span');
    // Card pixels to screen: the outline goes loosely around the soldier in the middle.
    const at = ([x, y]) => app.run(`(() => { const s = document.querySelector('#stage').getBoundingClientRect();
      const k = Math.min((s.width - 64) / 191, (s.height - 88) / 280);
      return { x: s.x + s.width / 2 + (${x} - 95.5) * k, y: s.y + 32 + (s.height - 88) / 2 + (${y} - 140) * k }; })()`);
    const trace = async (points, modifiers = 0) => {
      const path = [];
      for (const p of points) path.push(await at(p));
      await app.mouse('mousePressed', path[0], { button: 'left', buttons: 1, clickCount: 1, modifiers });
      for (const p of path) await app.mouse('mouseMoved', p, { button: 'left', buttons: 1, modifiers });
      await app.mouse('mouseReleased', path.at(-1), { button: 'left', clickCount: 1, modifiers });
      await app.until('!/^Finding/.test(document.querySelector("#message").textContent)', 'the search');
      await app.settle();
    };
    await trace([[70, 70], [95, 68], [115, 85], [118, 110], [112, 150], [112, 185], [92, 190], [80, 170], [60, 150], [58, 110]]);
    await app.shot('smart-1-outline');
    assert.equal((await app.pixel('#preview', 10, 10))[3], 0);
    assert.equal((await app.pixel('#preview', 84, 127))[3], 255); // the middle of the shield
    const first = await app.print('#preview');

    await trace([[103, 165], [103, 178]]);
    assert.equal((await app.pixel('#preview', 103, 172))[3], 255);
    assert.equal((await app.pixel('#preview', 84, 127))[3], 255); // what was found stays
    await app.shot('smart-2-keep');
    await trace([[72, 127], [96, 127]], 8);
    assert.equal((await app.pixel('#preview', 84, 127))[3], 0);
    await app.key('z', 2);
    assert.equal((await app.pixel('#preview', 84, 127))[3], 255);
    await app.key('z', 2);
    assert.equal(await app.print('#preview'), first);
  });
}
