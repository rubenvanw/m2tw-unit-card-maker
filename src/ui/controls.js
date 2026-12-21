// Sliders and switches in the side panel. Each one edits a single value of the state.

const read = (state, path) => path.split('.').reduce((o, k) => o[k], state);
const write = (state, path, value) => {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], state)[last] = value;
};

const SLIDERS = {
  position: [
    { path: 'view.angle', label: 'Straighten', min: -45, max: 45, step: 0.5, reset: 0, unit: '°' },
  ],
  tone: [
    { path: 'tone.brightness', label: 'Brightness', min: -50, max: 50, step: 1, reset: 0 },
    { path: 'tone.gamma', label: 'Gamma', min: 0.4, max: 2.5, step: 0.05, reset: 1 },
    { path: 'tone.contrast', label: 'Contrast', min: -8, max: 8, step: 0.25, reset: 0 },
    { path: 'tone.saturation', label: 'Saturation', min: 0, max: 2, step: 0.05, reset: 1 },
    { path: 'tone.sharpen', label: 'Sharpen', min: 0, max: 2, step: 0.1, reset: 0 },
  ],
  border: [
    { path: 'border.thickness', label: 'Thickness', min: 0, max: 40, step: 1, reset: 4, unit: ' px' },
  ],
  bars: [
    { path: 'bars.top', label: 'Top', min: 0, max: 100, step: 1, reset: 0, unit: ' px' },
    { path: 'bars.bottom', label: 'Bottom', min: 0, max: 100, step: 1, reset: 0, unit: ' px' },
    { path: 'bars.left', label: 'Left', min: 0, max: 80, step: 1, reset: 0, unit: ' px' },
    { path: 'bars.right', label: 'Right', min: 0, max: 80, step: 1, reset: 0, unit: ' px' },
  ],
  cutout: [
    { path: 'feather', label: 'Soft edges', min: 0, max: 5, step: 0.25, reset: 0, unit: ' px' },
  ],
  effects: [
    { path: 'vignette', label: 'Dark edges', min: 0, max: 100, step: 1, reset: 0, unit: '%' },
  ],
};

function slider(editor, { path, label, min, max, step, reset, unit = '' }) {
  const row = document.createElement('div');
  row.className = 'slider';
  const id = `s-${path.replace('.', '-')}`;
  row.innerHTML = `<label for="${id}"></label><input type="range" id="${id}"><output></output>`;
  const [name, input, value] = row.children;
  name.textContent = label;
  name.title = 'Double-click to reset';
  Object.assign(input, { min, max, step });
  input.addEventListener('input', () => editor.update((s) => write(s, path, input.valueAsNumber)));
  input.addEventListener('change', () => editor.commit());
  name.addEventListener('dblclick', () => {
    editor.update((s) => write(s, path, reset));
    editor.commit();
  });
  const show = () => {
    const v = read(editor.state, path);
    input.value = v;
    value.textContent = `${Number(v.toFixed(2))}${unit}`;
  };
  editor.onChange(show);
  show();
  return row;
}

export function buildControls(editor) {
  for (const box of document.querySelectorAll('[data-sliders]')) {
    box.append(...SLIDERS[box.dataset.sliders].map((spec) => slider(editor, spec)));
  }
  for (const input of document.querySelectorAll('[data-value]')) {
    const path = input.dataset.value;
    input.addEventListener('input', () => editor.update((s) => write(s, path, input.value)));
    input.addEventListener('change', () => editor.commit());
    const show = () => {
      if (input.type === 'radio') input.checked = input.value === read(editor.state, path);
      else input.value = read(editor.state, path);
    };
    // Radio buttons keep their own value; other fields follow the state.
    editor.onChange(show);
    show();
  }
}
