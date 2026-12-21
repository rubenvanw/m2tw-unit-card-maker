import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { findDataFolder, readMod, readExisting, saveCard } from '../src/mod-folder.js';

let root, data, backups;
test.beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'unit-card-maker-'));
  data = path.join(root, 'mod', 'data');
  backups = path.join(root, 'backups');
  await mkdir(path.join(data, 'ui', 'unit_info', 'merc'), { recursive: true });
  await writeFile(path.join(data, 'export_descr_unit.txt'), 'type A\r\ndictionary fianna\r\nownership ireland, all\r\n');
});
test.afterEach(() => rm(root, { recursive: true, force: true }));

const target = { kind: 'info', faction: 'ireland', name: 'fianna' };

test('finds the data folder from the mod folder too', async () => {
  assert.equal(await findDataFolder(data), data);
  assert.equal(await findDataFolder(path.join(root, 'mod')), data);
  await assert.rejects(findDataFolder(root), /not a mod folder/);
});

test('lists units and faction folders', async () => {
  const mod = await readMod(data);
  assert.deepEqual(mod.factions, ['ireland', 'merc']);
  assert.equal(mod.units[0].dictionary, 'fianna');
});

test('saves a new card, asks before replacing, and backs up the old one', async () => {
  assert.equal(await readExisting(data, target), null);
  const first = await saveCard(data, backups, target, Buffer.from('one'));
  assert.equal(first.path, path.join(data, 'ui', 'unit_info', 'ireland', 'fianna_info.tga'));
  assert.equal(first.backup, null);

  assert.equal((await saveCard(data, backups, target, Buffer.from('two'))).exists, true);
  assert.equal(String(await readFile(first.path)), 'one');

  const now = new Date(2026, 0, 2, 3, 4, 5);
  const second = await saveCard(data, backups, target, Buffer.from('two'), { overwrite: true, now });
  const third = await saveCard(data, backups, target, Buffer.from('three'), { overwrite: true, now });
  assert.equal(String(await readFile(first.path)), 'three');
  assert.equal(String(await readFile(second.backup)), 'one');
  assert.equal(String(await readFile(third.backup)), 'two');
  assert.deepEqual(await readdir(path.dirname(first.path)), ['fianna_info.tga']);
});

test('refuses to save outside the card folders', async () => {
  await assert.rejects(saveCard(data, backups, { ...target, faction: '..' }, Buffer.from('x')));
  await assert.rejects(saveCard(data, backups, { ...target, name: '../../evil' }, Buffer.from('x')));
});
