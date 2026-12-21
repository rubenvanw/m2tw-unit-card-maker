// The cut-out tools for unit cards: magic wand, erase and restore.

import { isUnit } from '../core/card.js';
import { magicWand, brushStroke } from '../core/cutout.js';
import { $, say } from './page.js';

const HELP = {
  move: 'Pick a tool to remove the background. Move puts the soldier in place.',
  wand: 'Click a colour to remove it. Shift+click brings it back. Scroll to zoom, drag with the right button to move the view.',
  erase: 'Paint over the background to remove it. Scroll to zoom, drag with the right button to move the view.',
  restore: 'Paint to bring parts back. Scroll to zoom, drag with the right button to move the view.',
};
const KEYS = { m: 'move', w: 'wand', e: 'erase', r: 'restore' };

export class Cutout {
  constructor(editor, stage) {
    this.editor = editor;
    this.stage = stage;
    this.mode = 'move';
    this.cut = document.createElement('canvas');
    this.last = null;

    for (const input of document.querySelectorAll('input[name="tool"]')) {
      input.addEventListener('change', () => this.choose(input.value));
    }
    for (const id of ['tolerance', 'brush']) {
      const input = $(id);
      const show = () => { input.nextElementSibling.textContent = input.value; };
      input.addEventListener('input', show);
      show();
    }
    $('erase-all').addEventListener('click', () => this.setAll(0));
    $('restore-all').addEventListener('click', () => this.setAll(255));
    editor.onChange((what) => {
      if (what === 'picture') this.choose('move');
      if (what === 'picture' || what === 'mask') this.refresh();
      if (!isUnit(editor.state) && this.mode !== 'move') this.choose('move');
    });
    this.choose('move');
  }

  choose(mode) {
    const wasTool = this.mode !== 'move';
    this.mode = mode;
    document.body.dataset.tool = mode;
    document.querySelector(`input[name="tool"][value="${mode}"]`).checked = true;
    $('tool-help').textContent = HELP[mode];
    // Going from one tool to another keeps the zoom of the work area.
    if (mode === 'move') this.stage.setTool(null);
    else if (!wasTool) this.stage.setTool(this);
    else this.stage.draw();
  }

  /** Handle a tool shortcut; returns false for other keys. */
  key(key) {
    if (KEYS[key]) this.choose(KEYS[key]);
    else if (key === '[' || key === ']') {
      const brush = $('brush');
      brush.value = brush.valueAsNumber + (key === ']' ? 4 : -4);
      brush.dispatchEvent(new Event('input'));
      this.stage.draw();
    } else return false;
    return true;
  }

  setAll(value) {
    if (!this.editor.image) return;
    this.editor.mask = new Uint8Array(this.editor.mask.length).fill(value);
    this.changed();
    this.editor.commit();
  }

  /** Show a changed cut-out. The undo history keeps the old mask, so every change starts from a copy. */
  changed() {
    this.refresh();
    this.stage.draw();
    this.editor.emit('stroke');
  }

  /** Redraw the cut-out picture, or only the part from (x0, y0) to (x1, y1). */
  refresh(x0 = 0, y0 = 0, x1 = Infinity, y1 = Infinity) {
    const { image, mask } = this.editor;
    if (this.cut.width !== image.width || this.cut.height !== image.height) {
      this.cut.width = image.width;
      this.cut.height = image.height;
    }
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(image.width, Math.ceil(x1)); y1 = Math.min(image.height, Math.ceil(y1));
    if (x1 <= x0 || y1 <= y0) return;
    const part = new ImageData(x1 - x0, y1 - y0);
    for (let y = y0, d = 0; y < y1; y++) {
      for (let x = x0; x < x1; x++, d += 4) {
        const at = y * image.width + x;
        part.data[d] = image.data[at * 4];
        part.data[d + 1] = image.data[at * 4 + 1];
        part.data[d + 2] = image.data[at * 4 + 2];
        part.data[d + 3] = (image.data[at * 4 + 3] * mask[at]) / 255;
      }
    }
    this.cut.getContext('2d').putImageData(part, x0, y0);
  }

  // --- Called by the stage while a tool is active; points are in source pixels ---

  start(point, event) {
    const { editor } = this;
    editor.mask = editor.mask.slice();
    if (this.mode === 'wand') {
      const count = magicWand(editor.image, editor.mask, point.x, point.y, {
        tolerance: $('tolerance').valueAsNumber,
        connected: $('connected').checked,
        value: event.shiftKey ? 255 : 0,
      });
      if (count) say(`${count.toLocaleString('en')} pixels ${event.shiftKey ? 'restored' : 'removed'}`);
      this.changed();
    } else {
      this.last = point;
      this.paint(point);
    }
  }

  move(point) { if (this.last) this.paint(point); }

  end() {
    this.last = null;
    this.editor.commit();
  }

  paint(point) {
    const { editor, last } = this;
    const radius = $('brush').valueAsNumber / this.stage.layout().pictureScale;
    brushStroke(editor.image, editor.mask, last, point, radius, this.mode === 'erase' ? 0 : 255);
    const reach = radius + 2;
    this.refresh(
      Math.min(last.x, point.x) - reach, Math.min(last.y, point.y) - reach,
      Math.max(last.x, point.x) + reach, Math.max(last.y, point.y) + reach,
    );
    this.last = point;
    this.stage.draw();
    editor.emit('stroke');
  }

  draw(stage, l) {
    stage.drawPicture(stage.source, l, 0.22);
    stage.drawPicture(this.cut, l, 1);
    if (this.mode === 'wand' || !stage.pointer) return;
    const { ctx } = stage;
    const { x, y } = stage.pointer;
    for (const [colour, width] of [['#000', 3], ['#fff', 1]]) {
      ctx.strokeStyle = colour;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(x, y, $('brush').valueAsNumber, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}
