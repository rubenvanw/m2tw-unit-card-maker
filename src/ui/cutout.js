// The cut-out tools for unit cards: smart cut, magic wand, erase and restore.

import { isUnit } from '../core/card.js';
import { magicWand, brushStroke } from '../core/cutout.js';
import { smartCut, fillOutline } from '../core/smart-cut.js';
import { $, say, fail } from './page.js';

const MARK_SIZE = 5; // half the width of a keep or remove line, in screen pixels
const HELP = {
  move: 'Smart cut is the easiest way to remove the background. Move puts the soldier in place.',
  smart: 'Draw a loose line all the way around the soldier.',
  marks: 'Something missing? Draw a line over it. Too much left? Hold Shift and draw over that. Erase and Restore are for the last details.',
  wand: 'Click a colour to remove it, then change the tolerance until it looks right. Shift+click brings a colour back.',
  erase: 'Paint over the background to remove it. Scroll to zoom, drag with the right button to move the view.',
  restore: 'Paint to bring parts back. Scroll to zoom, drag with the right button to move the view.',
};
const KEYS = { m: 'move', s: 'smart', w: 'wand', e: 'erase', r: 'restore' };

export class Cutout {
  constructor(editor, stage) {
    this.editor = editor;
    this.stage = stage;
    this.mode = 'move';
    this.cut = document.createElement('canvas');
    this.last = null;
    this.wand = null; // the last click, so the tolerance can still be changed
    this.line = null; // the outline or mark that is being drawn
    this.busy = false;
    // Smart cut's outline and marks belong to a mask, so undo brings the right ones back.
    this.smart = null;
    this.smartOf = new WeakMap();

    for (const input of document.querySelectorAll('input[name="tool"]')) {
      input.addEventListener('change', () => this.choose(input.value));
    }
    for (const id of ['tolerance', 'brush']) {
      const input = $(id);
      const show = () => { input.nextElementSibling.textContent = input.value; };
      input.addEventListener('input', show);
      show();
    }
    $('tolerance').addEventListener('input', () => {
      if (this.wand && this.wand.mask === editor.mask) this.useWand();
    });
    $('tolerance').addEventListener('change', () => editor.commit());
    $('new-outline').addEventListener('click', () => {
      this.smart = null;
      this.showHelp();
      this.stage.draw();
    });
    $('erase-all').addEventListener('click', () => this.setAll(0));
    $('restore-all').addEventListener('click', () => this.setAll(255));
    editor.onChange((what) => {
      if (what === 'picture') this.choose('move');
      if (what === 'picture' || what === 'mask') {
        this.smart = this.smartOf.get(editor.mask) ?? null;
        this.refresh();
        this.showHelp();
        this.stage.draw();
      }
      if (!isUnit(editor.state) && this.mode !== 'move') this.choose('move');
    });
    this.choose('move');
  }

  choose(mode) {
    const wasTool = this.mode !== 'move';
    this.mode = mode;
    document.body.dataset.tool = mode;
    document.querySelector(`input[name="tool"][value="${mode}"]`).checked = true;
    this.showHelp();
    // Going from one tool to another keeps the zoom of the work area.
    if (mode === 'move') this.stage.setTool(null);
    else if (!wasTool) this.stage.setTool(this);
    else this.stage.draw();
  }

  showHelp() {
    $('tool-help').textContent = HELP[this.mode === 'smart' && this.smart ? 'marks' : this.mode];
    $('new-outline').disabled = !this.smart;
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
    this.smart = null;
    this.showHelp();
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
    if (this.busy) return;
    if (this.mode === 'smart') {
      this.line = { keep: !event.shiftKey, points: [point], radius: MARK_SIZE / this.stage.layout().pictureScale };
    } else if (this.mode === 'wand') {
      this.wand = { before: editor.mask, point, value: event.shiftKey ? 255 : 0 };
      this.smart = null;
      this.useWand();
    } else {
      editor.mask = editor.mask.slice();
      if (this.smart) this.smart = { ...this.smart, strokes: [...this.smart.strokes] };
      this.last = point;
      this.paint(point);
    }
  }

  move(point) {
    if (this.line) this.line.points.push(point);
    else if (this.last) this.paint(point);
  }

  end() {
    this.last = null;
    if (this.line) {
      const { line } = this;
      this.line = null;
      this.useLine(line);
      return;
    }
    if (this.busy) return;
    if (this.smart) this.smartOf.set(this.editor.mask, this.smart);
    this.editor.commit();
  }

  /** Remove the clicked colour, starting from the mask before the click. */
  useWand() {
    const { editor, wand } = this;
    editor.mask = wand.mask = wand.before.slice();
    magicWand(editor.image, editor.mask, wand.point.x, wand.point.y, {
      tolerance: $('tolerance').valueAsNumber,
      connected: $('connected').checked,
      value: wand.value,
      specks: Math.round((editor.image.width * editor.image.height) / 8000),
    });
    this.changed();
  }

  /** A finished line in Smart cut: first the outline, after that marks. */
  useLine(line) {
    const old = this.smart;
    if (!old) {
      const xs = line.points.map((p) => p.x), ys = line.points.map((p) => p.y);
      const size = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      if (line.points.length < 3 || size < 12) {
        say('Draw a line all the way around the soldier.');
        this.stage.draw();
        return;
      }
    }
    const next = old
      ? { ...old, marks: [...old.marks, line] }
      : { outline: line.points, marks: [], result: null, strokes: [] };
    this.busy = true;
    say('Finding the soldier...');
    // Give the message time to appear, because the search keeps the page busy for a moment.
    setTimeout(() => {
      try {
        this.search(next);
      } catch (err) {
        fail(err);
      } finally {
        this.busy = false;
        this.stage.draw();
      }
    }, 40);
  }

  search(next) {
    const { editor } = this;
    const { image } = editor;
    const found = smartCut(image, next.outline, next.marks, next.result);
    next.result = found ?? next.result;
    // Without a result, show everything inside the outline so there is something to mark.
    const mask = next.result?.slice() ?? fillOutline(next.outline, image.width, image.height).map((v) => v * 255);
    for (const [from, to, radius, value] of next.strokes) brushStroke(image, mask, from, to, radius, value);
    editor.mask = mask;
    this.smart = next;
    this.smartOf.set(mask, next);
    this.showHelp();
    this.changed();
    editor.commit();
    say(found ? 'Done. Draw lines to keep or remove more.' : 'The soldier looks too much like the background. Draw a line over the soldier to help.');
  }

  paint(point) {
    const { editor, last } = this;
    const radius = $('brush').valueAsNumber / this.stage.layout().pictureScale;
    const value = this.mode === 'erase' ? 0 : 255;
    brushStroke(editor.image, editor.mask, last, point, radius, value);
    this.smart?.strokes.push([last, point, radius, value]); // done again after the next search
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
    if (this.mode === 'smart') this.drawLines(stage, l);
    if (this.mode === 'wand' || this.mode === 'smart' || !stage.pointer) return;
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

  /** The outline, and the lines to keep (green) and to remove (red). */
  drawLines(stage, l) {
    const { line, smart } = this;
    const outline = smart?.outline ?? line?.points;
    const marks = smart ? [...smart.marks, ...(line ? [line] : [])] : [];
    const trace = (ctx, points) => {
      ctx.beginPath();
      points.forEach((p) => ctx.lineTo(p.x, p.y));
    };
    stage.onPicture(l, (ctx) => {
      ctx.lineCap = ctx.lineJoin = 'round';
      if (outline) {
        trace(ctx, outline);
        if (smart) ctx.closePath();
        for (const [colour, width] of [['#000', 4], ['#ffd34d', 2]]) {
          ctx.strokeStyle = colour;
          ctx.lineWidth = width / l.pictureScale;
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 0.6;
      for (const { keep, points, radius } of marks) {
        trace(ctx, points.length > 1 ? points : [...points, ...points]);
        ctx.strokeStyle = keep ? '#3ddc5a' : '#ff4040';
        ctx.lineWidth = 2 * radius;
        ctx.stroke();
      }
    });
  }
}
