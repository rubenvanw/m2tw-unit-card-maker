// Reading from and saving to a mod's data folder.

import { access, copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseUnits, cardPath } from './core/edu.js';

const exists = (file) => access(file).then(() => true, () => false);

/** Accept a data folder, or a mod folder with a data folder in it. */
export async function findDataFolder(picked) {
  for (const folder of [picked, path.join(picked, 'data')]) {
    if (await exists(path.join(folder, 'export_descr_unit.txt')) || await exists(path.join(folder, 'ui'))) return folder;
  }
  throw new Error('This is not a mod folder: it has no "ui" folder and no "export_descr_unit.txt".');
}

/** The units of a mod, and all faction folders that have cards or units. */
export async function readMod(folder) {
  const text = await readFile(path.join(folder, 'export_descr_unit.txt'), 'latin1').catch(() => '');
  const units = parseUnits(text);
  const factions = new Set(units.flatMap((u) => u.factions).filter((f) => f !== 'all'));
  for (const kind of ['unit_info', 'units']) {
    const entries = await readdir(path.join(folder, 'ui', kind), { withFileTypes: true }).catch(() => []);
    for (const entry of entries) if (entry.isDirectory()) factions.add(entry.name.toLowerCase());
  }
  return { units, factions: [...factions].sort() };
}

const fileOf = (folder, { kind, faction, name }) => path.join(folder, ...cardPath(kind, faction, name).split('/'));

export async function readExisting(folder, target) {
  const file = fileOf(folder, target);
  return (await exists(file)) ? { path: file, bytes: await readFile(file) } : null;
}

const stamp = (now) => {
  const two = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}_${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`;
};

/** Write a file completely or not at all. */
export async function writeSafely(file, bytes) {
  const temporary = `${file}.new`;
  try {
    await writeFile(temporary, bytes);
    await rename(temporary, file);
  } catch (err) {
    await rm(temporary, { force: true });
    throw err;
  }
}

/**
 * Save a card into the mod. An existing card is only replaced with `overwrite`, after copying it to
 * the backup folder. Returns { exists: true } when permission is still needed.
 */
export async function saveCard(folder, backups, target, bytes, { overwrite = false, now = new Date() } = {}) {
  const file = fileOf(folder, target);
  let backup = null;
  if (await exists(file)) {
    if (!overwrite) return { exists: true, path: file };
    const relative = path.relative(folder, file);
    const base = path.join(backups, path.dirname(relative), `${path.basename(file, '.tga')}__${stamp(now)}`);
    backup = `${base}.tga`;
    for (let n = 2; await exists(backup); n++) backup = `${base}_${n}.tga`;
    await mkdir(path.dirname(backup), { recursive: true });
    await copyFile(file, backup);
  }
  await mkdir(path.dirname(file), { recursive: true });
  await writeSafely(file, bytes);
  return { path: file, backup };
}
