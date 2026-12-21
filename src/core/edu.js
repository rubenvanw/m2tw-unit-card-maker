// Unit list from export_descr_unit.txt, and the names and places of card files.

/** Read all units: [{ type, dictionary, factions, mercenary }]. */
export function parseUnits(text) {
  const units = [];
  let unit = null;
  for (const raw of text.split(/\r?\n/)) {
    const m = /^(\S+)\s+(.+)$/.exec(raw.replace(/;.*/, '').trim());
    if (!m) continue;
    const [, key, value] = m;
    if (key === 'type') {
      unit = { type: value, dictionary: '', factions: [], mercenary: false };
      units.push(unit);
    } else if (!unit) {
      continue;
    } else if (key === 'dictionary') {
      unit.dictionary = value.split(/\s/)[0];
    } else if (key === 'attributes') {
      unit.mercenary = /\bmercenary_unit\b/.test(value);
    } else if (key === 'ownership') {
      unit.factions = value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    }
  }
  return units.filter((u) => u.dictionary);
}

const SAFE = /^[a-z0-9_][a-z0-9_ '-]*$/;

/** Path of a card inside the mod's data folder. Throws when a name could not be a card. */
export function cardPath(kind, faction, name) {
  const folder = String(faction ?? '').trim().toLowerCase();
  const unit = String(name ?? '').trim().toLowerCase();
  if (!SAFE.test(folder)) throw new Error('Choose a faction folder first.');
  if (!SAFE.test(unit)) throw new Error("Enter a unit name with only letters, numbers, spaces, ', - and _.");
  return kind === 'info' ? `ui/unit_info/${folder}/${unit}_info.tga` : `ui/units/${folder}/#${unit}.tga`;
}
