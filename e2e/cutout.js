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
