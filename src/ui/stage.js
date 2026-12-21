// The large work area: the card in the middle with the rest of the picture dimmed around it.

import { SIZES, windowOf, isUnit } from '../core/card.js';
import { panView, zoomView, toSource } from '../core/view.js';
import { paint } from './pictures.js';

const MARGIN = 32;
const BOTTOM = 56; // room for the buttons under the card

export class Stage {
  constructor(canvas, editor) {
    this.canvas = canvas;
    this.editor = editor;
    this.ctx = canvas.getContext('2d');
    this.source = document.createElement('canvas');
    this.card = document.createElement('canvas');
    this.tool = null; // a cut-out tool takes over the mouse when set
    this.work = { zoom: 1, x: 0, y: 0 }; // extra zoom of the work area, only used by tools
    this.pointer = null;
    this.drag = null;

    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener('pointerleave', () => { this.pointer = null; this.draw(); });
    canvas.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  resize() {
    const ratio = window.devicePixelRatio;
    this.canvas.width = Math.round(this.canvas.clientWidth * ratio);
    this.canvas.height = Math.round(this.canvas.clientHeight * ratio);
    this.draw();
  }

  setTool(tool) {
    this.tool = tool;
    this.work = { zoom: 1, x: 0, y: 0 };
    this.canvas.style.cursor = tool ? 'crosshair' : 'grab';
    this.draw();
  }

  /** Where the card is on the work area, in screen pixels. */
  layout() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const size = SIZES[this.editor.state.kind];
    const fit = Math.max(0.5, Math.min((w - 2 * MARGIN) / size.width, (h - MARGIN - BOTTOM) / size.height));
    const scale = fit * this.work.zoom;
    const win = windowOf(this.editor.state);
    const x = (w - size.width * scale) / 2 + this.work.x;
    const y = MARGIN + (h - MARGIN - BOTTOM) / 2 - (size.height * scale) / 2 + this.work.y;
    return {
      scale, win, x, y,
      width: size.width * scale,
      height: size.height * scale,
      midX: x + (win.x + win.width / 2) * scale,
      midY: y + (win.y + win.height / 2) * scale,
      pictureScale: (scale * win.height) / this.editor.state.view.height,
    };
  }

  position(e) {
    const box = this.canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }

  /** Source pixel under a point of the work area. */
  sourceAt(p) {
    const l = this.layout();
    return toSource(this.editor.state.view, l.win, (p.x - l.midX) / l.scale, (p.y - l.midY) / l.scale);
  }

  down(e) {
    if (!this.editor.image || this.drag) return;
    const p = this.position(e);
    this.canvas.setPointerCapture(e.pointerId);
    const useTool = this.tool && e.button === 0;
    if (!useTool && !this.tool && e.button !== 0) return;
    this.drag = { ...p, mode: useTool ? 'tool' : this.tool ? 'work' : 'picture' };
    if (useTool) this.tool.start(this.sourceAt(p), e);
    else this.canvas.style.cursor = 'grabbing';
  }

  move(e) {
    const p = this.position(e);
    this.pointer = p;
    const d = this.drag;
    if (d) {
      const dx = p.x - d.x, dy = p.y - d.y;
      if (d.mode === 'tool') {
        this.tool.move(this.sourceAt(p));
      } else if (d.mode === 'work') {
        this.work.x += dx;
        this.work.y += dy;
      } else {
        const l = this.layout();
        this.editor.update((s) => { s.view = panView(s.view, l.win, this.editor.image, dx / l.scale, dy / l.scale); });
      }
      d.x = p.x;
      d.y = p.y;
    }
    if (this.tool) this.draw();
  }

  up() {
    if (!this.drag) return;
    const { mode } = this.drag;
    this.drag = null;
    this.canvas.style.cursor = this.tool ? 'crosshair' : 'grab';
    if (mode === 'tool') this.tool.end();
    else if (mode === 'picture') this.editor.commit();
  }

  wheel(e) {
    e.preventDefault();
    this.zoom(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), this.position(e));
  }

  /** Zoom around a point: the work area while a tool is active, otherwise the picture inside the card. */
  zoom(factor, point = null) {
    if (!this.editor.image) return;
    const l = this.layout();
    const p = point ?? { x: l.midX, y: l.midY };
    if (this.tool) {
      const zoom = Math.min(24, Math.max(0.5, this.work.zoom * factor));
      const k = zoom / this.work.zoom;
      const midX = this.canvas.clientWidth / 2;
      const midY = MARGIN + (this.canvas.clientHeight - MARGIN - BOTTOM) / 2;
      this.work = {
        zoom,
        x: p.x - midX - (p.x - midX - this.work.x) * k,
        y: p.y - midY - (p.y - midY - this.work.y) * k,
      };
      this.draw();
      return;
    }
    const x = (p.x - l.midX) / l.scale, y = (p.y - l.midY) / l.scale;
    this.editor.update((s) => { s.view = zoomView(s.view, l.win, this.editor.image, factor, x, y); });
    clearTimeout(this.wheelTimer);
    this.wheelTimer = setTimeout(() => this.editor.commit(), 350);
  }

  setSource(image) { paint(this.source, image); }
  setCard(card) { paint(this.card, card); this.draw(); }

  /** Draw something in source pixels: it moves, turns and zooms with the picture. */
  onPicture(l, draw) {
    const { ctx } = this;
    const { view } = this.editor.state;
    ctx.save();
    ctx.translate(l.midX, l.midY);
    ctx.rotate((view.angle * Math.PI) / 180);
    ctx.scale((view.flip ? -1 : 1) * l.pictureScale, l.pictureScale);
    ctx.translate(-view.cx, -view.cy);
    draw(ctx);
    ctx.restore();
  }

  drawPicture(canvas, l, alpha) {
    this.onPicture(l, (ctx) => {
      ctx.globalAlpha = alpha;
      ctx.imageSmoothingEnabled = l.pictureScale < 3;
      ctx.drawImage(canvas, 0, 0);
    });
  }

  checkers(x, y, width, height) {
    if (!this.pattern) {
      const tile = new OffscreenCanvas(20, 20);
      const t = tile.getContext('2d');
      t.fillStyle = '#5d564c'; t.fillRect(0, 0, 20, 20);
      t.fillStyle = '#78705f'; t.fillRect(0, 0, 10, 10); t.fillRect(10, 10, 10, 10);
      this.pattern = this.ctx.createPattern(tile, 'repeat');
    }
    this.ctx.fillStyle = this.pattern;
    this.ctx.fillRect(x, y, width, height);
  }

  draw() {
    const { ctx, canvas, editor } = this;
    const ratio = window.devicePixelRatio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    if (!editor.image || !this.card.width) return;
    const l = this.layout();
    if (this.tool) {
      this.checkers(0, 0, canvas.clientWidth, canvas.clientHeight);
      this.tool.draw(this, l);
    } else {
      this.drawPicture(this.source, l, 0.28);
      if (isUnit(editor.state)) this.checkers(l.x, l.y, l.width, l.height);
      else ctx.clearRect(l.x, l.y, l.width, l.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.card, l.x, l.y, l.width, l.height);
    }
    ctx.strokeStyle = 'rgba(232, 200, 120, 0.7)';
    ctx.lineWidth = 1;
    ctx.strokeRect(l.x - 0.5, l.y - 0.5, l.width + 1, l.height + 1);
  }
}
