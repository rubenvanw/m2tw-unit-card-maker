// Start the page and connect its parts.

import { decodeTga } from '../core/tga.js';
import { renderCard, renderPicture } from '../core/render-card.js';
import { fillView, fitView, panView } from '../core/view.js';
import { NEUTRAL_TONE, TARGET, autoTone, measure } from '../core/tone.js';
import { windowOf, isUnit } from '../core/card.js';
import { Editor } from './editor.js';
import { Stage } from './stage.js';
import { Cutout } from './cutout.js';
import { buildControls } from './controls.js';
import { decodePicture, paint } from './pictures.js';
import { SavePanel } from './save-panel.js';
import { readProject, writeProject } from './project.js';
import { $, say, fail, attempt, ask } from './page.js';

const { files } = window;

async function start() {
  const editor = new Editor(decodeTga(await files.frame()));
  const stage = new Stage($('stage'), editor);
  buildControls(editor);
  const cutout = new Cutout(editor, stage);

  // --- Drawing: at most once per screen refresh ---
  let waiting = false;
  let measuring;
  const render = () => {
    waiting = false;
    if (!editor.image) return;
    const { image, mask, state, frame } = editor;
    const card = renderCard({ image, mask, state, frame });
    stage.setCard(card);
    paint($('preview'), card);
    // Measuring costs as much as drawing, so it waits until the picture stands still.
    clearTimeout(measuring);
    if (!isUnit(state)) measuring = setTimeout(showStats, 120);
  };
  const showStats = () => {
    const { image, mask, state } = editor;
    const m = measure(renderPicture({ image, mask, state, toned: true }));
    const [lo, hi] = TARGET.meanRange, [slo, shi] = TARGET.sdRange;
    $('stats').textContent = `Brightness ${Math.round(m.mean)} (base cards ${lo}-${hi}), contrast ${Math.round(m.sd)} (${slo}-${shi})`;
  };
  const schedule = () => {
    if (!waiting) { waiting = true; requestAnimationFrame(render); }
  };

  const showState = () => {
    const unit = isUnit(editor.state);
    document.body.dataset.kind = unit ? 'unit' : 'info';
    document.body.dataset.border = editor.state.border.mode;
    $('undo').disabled = !editor.canUndo;
    $('redo').disabled = !editor.canRedo;
    $('flip').setAttribute('aria-pressed', editor.state.view.flip);
  };
  editor.onChange((what) => {
    if (what === 'picture') {
      stage.setSource(editor.image);
      document.body.classList.add('has-picture');
      $('picture-name').textContent = `${editor.picture.name} (${editor.image.width} x ${editor.image.height})`;
    }
    showState();
    if (what !== 'history') schedule();
  });
  showState();

  // --- Opening pictures ---
  const mayReplace = async () => !editor.unsaved
    || ask('Open another picture?', 'The changes to this card are not saved yet.', 'Open');
  const load = attempt(async (picture) => {
    if (!picture || !(await mayReplace())) return;
    const image = await decodePicture(new Uint8Array(picture.bytes), picture.name);
    editor.setPicture(image, { name: picture.name, path: picture.path ?? '' });
    say(`Opened ${picture.name}`);
  });
  const loadFile = attempt(async (file, fallback) => {
    const path = files.pathOf(file);
    await load({ name: path ? file.name : fallback, path, bytes: await file.arrayBuffer() });
  });
  const open = attempt(async () => load(await files.openPicture()));
  $('open').addEventListener('click', open);
  $('open-large').addEventListener('click', open);

  window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dropping'); });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    document.body.classList.remove('dropping');
    if (e.dataTransfer.files.length) loadFile(e.dataTransfer.files[0], e.dataTransfer.files[0].name);
  });
  window.addEventListener('paste', (e) => {
    const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
    if (file) loadFile(file, 'pasted picture.png');
    else if (!e.target.closest('input')) fail('There is no picture on the clipboard.');
  });

  // --- Position and tone buttons ---
  const change = (patch) => () => {
    if (!editor.image) return;
    editor.update(patch);
    editor.commit();
  };
  const reposition = (view) => change((s) => { s.view = view(editor.image, s); });
  $('fill').addEventListener('click', reposition(fillView));
  $('fit').addEventListener('click', reposition(fitView));
  $('reset-view').addEventListener('click', change((s) => {
    s.view = { ...fillView(editor.image, s), angle: 0, flip: false };
  }));
  $('flip').addEventListener('click', change((s) => { s.view.flip = !s.view.flip; }));
  $('zoom-in').addEventListener('click', () => stage.zoom(1.1));
  $('zoom-out').addEventListener('click', () => stage.zoom(1 / 1.1));
  $('auto-tone').addEventListener('click', change((s) => {
    s.tone = autoTone(renderPicture({ image: editor.image, mask: editor.mask, state: s }), s.tone);
  }));
  $('reset-tone').addEventListener('click', change((s) => { s.tone = { ...NEUTRAL_TONE }; }));
  $('undo').addEventListener('click', () => editor.step(-1));
  $('redo').addEventListener('click', () => editor.step(1));

  // --- Compare with another card ---
  const compare = (image, name) => {
    $('compare-box').hidden = !image;
    if (!image) return;
    paint($('compare'), image);
    $('compare-name').textContent = name;
  };
  let picked = false; // a card chosen by hand stays until the mod has a card to show
  $('pick-compare').addEventListener('click', attempt(async () => {
    const other = await files.pickCard();
    if (!other) return;
    compare(await decodePicture(new Uint8Array(other.bytes), other.name), other.name);
    picked = true;
  }));

  // --- Saving ---
  const finished = () => {
    const { image, mask, state, frame } = editor;
    return renderCard({ image, mask, state, frame });
  };
  const panel = new SavePanel(editor, {
    card: finished,
    showExisting: (bytes) => {
      if (!bytes && picked) return;
      picked = false;
      compare(bytes && decodeTga(bytes), 'Now in the mod');
    },
  });
  attempt(async () => panel.setMod(await files.mod()))();

  $('save-project').addEventListener('click', attempt(async () => {
    if (!editor.image) return;
    const { faction, name } = panel.target;
    const path = await files.saveProject(name || editor.picture.name.replace(/\.[^.]*$/, ''), await writeProject(editor, { faction, name }));
    if (!path) return;
    editor.markSaved();
    say(`Saved ${path}`);
  }));
  $('open-project').addEventListener('click', attempt(async () => {
    if (!(await mayReplace())) return;
    const opened = await files.openProject();
    if (!opened) return;
    const project = readProject(opened.text);
    let { picture } = opened;
    if (project.embedded) picture = { name: project.picture.name, path: '', bytes: project.embedded };
    if (!picture) {
      const find = await ask('Where is the picture?', `${project.picture.name} was moved or deleted. Choose it to open this project.`, 'Choose picture');
      picture = find && (await files.openPicture());
      if (!picture) return;
    }
    const image = await decodePicture(new Uint8Array(picture.bytes), project.embedded ? 'picture.png' : picture.name);
    editor.setPicture(image, { name: picture.name, path: picture.path }, { state: project.state, mask: project.maskFor(image) });
    panel.setTarget(project.target);
    say('Project opened');
  }));
  window.addEventListener('beforeunload', (e) => { if (editor.unsaved) e.preventDefault(); });

  // --- Keyboard ---
  const nudge = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  let nudgeTimer;
  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (document.querySelector('dialog[open]')) return;
    const typing = e.target.closest('input:not([type=range]):not([type=radio]):not([type=checkbox]), select');
    if (e.ctrlKey && key === 'o') { e.preventDefault(); open(); return; }
    if (e.ctrlKey && key === 's') { e.preventDefault(); $('save').click(); return; }
    if (typing) return;
    if (e.ctrlKey && (key === 'y' || (key === 'z' && e.shiftKey))) { e.preventDefault(); editor.step(1); return; }
    if (e.ctrlKey && key === 'z') { e.preventDefault(); editor.step(-1); return; }
    if (!editor.image || e.ctrlKey || e.altKey) return;
    if (nudge[e.key] && !e.target.closest('input')) {
      e.preventDefault();
      const [x, y] = nudge[e.key].map((v) => v * (e.shiftKey ? 10 : 1));
      editor.update((s) => { s.view = panView(s.view, windowOf(s), editor.image, x, y); });
      clearTimeout(nudgeTimer);
      nudgeTimer = setTimeout(() => editor.commit(), 350);
    } else if (isUnit(editor.state) && cutout.key(key)) {
      e.preventDefault();
    } else if (key === '+' || key === '=') {
      stage.zoom(1.02);
    } else if (key === '-') {
      stage.zoom(1 / 1.02);
    }
  });

  document.body.classList.add('ready');
}

start().catch(fail);
