// The card being edited: picture, cut-out, settings and undo history. Views listen for changes.

import { newState, cleanState, isUnit } from '../core/card.js';
import { fillView } from '../core/view.js';
import { newMask } from '../core/cutout.js';

const MAX_HISTORY = 30;

export class Editor {
  constructor(frame) {
    this.frame = frame;
    this.image = null;
    this.picture = null; // { name, path }; path is empty for pasted pictures
    this.mask = null;
    this.state = newState('info');
    this.listeners = new Set();
    this.history = [];
    this.at = -1;
    this.saved = null;
  }

  onChange(listener) { this.listeners.add(listener); }
  emit(what) { for (const listener of this.listeners) listener(what); }

  /** Start on a new picture. Settings such as the border stay as they are. */
  setPicture(image, picture, { state = null, mask = null } = {}) {
    this.image = image;
    this.picture = picture;
    this.mask = mask ?? newMask(image);
    this.state = cleanState(state ?? this.state);
    if (!state) this.state.view = { ...fillView(image, this.state), angle: 0, flip: false };
    this.history = [];
    this.at = -1;
    this.commit();
    this.markSaved();
    this.emit('picture');
  }

  /** Change settings; `patch` receives a copy of the state. Call commit() when the change is done. */
  update(patch) {
    const next = structuredClone(this.state);
    patch(next);
    this.state = next;
    this.emit('state');
  }

  /** Store the current situation as one undo step. */
  commit() {
    if (!this.image) return;
    const last = this.history[this.at];
    if (last && last.mask === this.mask && JSON.stringify(last.state) === JSON.stringify(this.state)) return;
    this.history.length = this.at + 1;
    this.history.push({ state: this.state, mask: this.mask });
    if (this.history.length > MAX_HISTORY) this.history.shift();
    this.at = this.history.length - 1;
    this.emit('history');
  }

  /** The work so far is stored; only later changes count as unsaved. */
  markSaved() { this.saved = this.history[this.at] ?? null; }
  get unsaved() { return this.image !== null && this.history[this.at] !== this.saved; }

  get canUndo() { return this.at > 0; }
  get canRedo() { return this.at < this.history.length - 1; }

  step(by) {
    const entry = this.history[this.at + by];
    if (!entry) return;
    this.at += by;
    this.state = entry.state;
    this.mask = entry.mask;
    this.emit('mask');
    this.emit('history');
  }

  get usesMask() { return isUnit(this.state); }
}
