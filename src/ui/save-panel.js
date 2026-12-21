// Choosing where a card goes in the mod, and saving it.

import { encodeTga } from '../core/tga.js';
import { cardPath } from '../core/edu.js';
import { toPng } from './project.js';
import { $, attempt, ask, say } from './page.js';

const { files } = window;

export class SavePanel {
  /** `card()` returns the finished card, `showExisting(bytes, name)` shows what is in the mod now. */
  constructor(editor, { card, showExisting }) {
    this.editor = editor;
    this.card = card;
    this.showExisting = showExisting;
    this.mod = null;
    this.checks = 0;

    $('choose-folder').addEventListener('click', attempt(async () => this.setMod(await files.chooseFolder())));
    $('folder').addEventListener('change', attempt(async () => this.setMod(await files.selectFolder($('folder').value))));
    $('faction').addEventListener('change', () => { this.listUnits(); this.check(); });
    $('unit').addEventListener('input', () => this.check());
    $('save').addEventListener('click', attempt(() => this.save()));
    $('save-as').addEventListener('click', attempt(() => this.saveAs()));
    $('show-backups').addEventListener('click', attempt(() => files.showBackups()));
    let kind = editor.state.kind;
    editor.onChange((what) => {
      if (what === 'picture' || editor.state.kind !== kind) {
        kind = editor.state.kind;
        this.check();
      }
    });
  }

  get target() {
    return { kind: this.editor.state.kind, faction: $('faction').value, name: $('unit').value.trim().toLowerCase() };
  }

  setTarget({ faction = '', name = '' } = {}) {
    const list = $('faction');
    if ([...list.options].some((o) => o.value === faction)) list.value = faction;
    $('unit').value = name;
    this.listUnits();
    this.check();
  }

  setMod(mod) {
    if (!mod) return;
    const { faction } = this.target;
    this.mod = mod;
    $('folder').replaceChildren(...mod.folders.map((f) => new Option(f, f, false, f === mod.folder)));
    $('folder').title = mod.folder ?? '';
    $('folder').hidden = !mod.folder;
    $('faction').replaceChildren(new Option('Choose a faction', ''), ...mod.factions.map((f) => new Option(f.replaceAll('_', ' '), f)));
    if (mod.factions.includes(faction)) $('faction').value = faction;
    this.listUnits();
    this.check();
  }

  /** Suggest the units of the chosen faction; any other name can still be typed. */
  listUnits() {
    const { faction } = this.target;
    const units = this.mod?.units ?? [];
    const own = units.filter((u) => u.factions.includes(faction) || (/^mercs?$/.test(faction) && u.mercenary));
    const seen = new Set();
    $('units').replaceChildren(...(own.length ? own : units).flatMap((u) => {
      const name = u.dictionary.toLowerCase();
      if (seen.has(name)) return [];
      seen.add(name);
      return [new Option(u.type, name)];
    }));
  }

  /** Show which file will be written and the card that is there now. */
  async check() {
    const id = ++this.checks;
    const { target } = this;
    let place = '';
    let existing = null;
    if (this.mod?.folder && target.faction && target.name) {
      try {
        place = cardPath(target.kind, target.faction, target.name);
        existing = await files.existingCard(target);
      } catch (err) {
        if (id === this.checks) $('place').textContent = err.message;
        place = null;
      }
    }
    if (id !== this.checks) return; // a newer check is running
    $('save').disabled = !(this.editor.image && place);
    if (place) $('place').textContent = existing ? `Replaces ${place}` : `New file: ${place}`;
    else if (place === '') $('place').textContent = this.mod?.folder ? 'Choose a faction and a unit.' : 'Choose the folder of your mod first.';
    this.showExisting(existing?.bytes ?? null);
  }

  async save() {
    const { target } = this;
    const bytes = encodeTga(this.card());
    let result = await files.saveCard(target, bytes, false);
    if (result.exists) {
      const file = cardPath(target.kind, target.faction, target.name);
      const yes = await ask('Replace this card?', `${file} already exists. The old card is kept as a backup.`, 'Replace');
      if (!yes) return;
      result = await files.saveCard(target, bytes, true);
    }
    this.editor.markSaved();
    say(`Saved ${result.path}`);
    this.check();
  }

  async saveAs() {
    if (!this.editor.image) return;
    const { kind, name } = this.target;
    const unit = name || this.editor.picture.name.replace(/\.[^.]*$/, '');
    const card = this.card();
    const path = await files.saveAs(kind === 'info' ? `${unit}_info` : `#${unit}`, encodeTga(card), await toPng(card));
    if (!path) return;
    this.editor.markSaved();
    say(`Saved ${path}`);
  }
}
