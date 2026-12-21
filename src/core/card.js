// Card sizes and the settings that describe one card.

import { NEUTRAL_TONE } from './tone.js';

export const SIZES = Object.freeze({
  info: { width: 191, height: 280 },
  'unit-large': { width: 191, height: 280 },
  'unit-small': { width: 48, height: 64 },
});

/** Where the picture sits inside the base game's info card frame. */
export const FRAME_WINDOW = Object.freeze({ x: 11, y: 11, width: 169, height: 257 });

export const isUnit = (state) => state.kind !== 'info';

/** The part of the card that shows the picture. */
export function windowOf(state) {
  const framed = state.border.mode === 'frame' || state.border.mode === 'both';
  if (state.kind === 'info' && framed) return FRAME_WINDOW;
  return { x: 0, y: 0, ...SIZES[state.kind] };
}

const number = (v, fallback, lo, hi) =>
  (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const colour = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v : '#000000');

/** Turn settings (for example from a file) into a complete and valid state. */
export function cleanState(raw) {
  const r = raw ?? {};
  const v = r.view ?? {}, t = r.tone ?? {}, b = r.border ?? {}, bars = r.bars ?? {};
  const n = NEUTRAL_TONE;
  return {
    kind: Object.hasOwn(SIZES, r.kind) ? r.kind : 'info',
    view: {
      cx: number(v.cx, 0, 0, 1e5),
      cy: number(v.cy, 0, 0, 1e5),
      height: number(v.height, 100, 16, 4e5),
      angle: number(v.angle, 0, -180, 180),
      flip: v.flip === true,
    },
    tone: {
      brightness: number(t.brightness, n.brightness, -50, 50),
      gamma: number(t.gamma, n.gamma, 0.3, 3),
      contrast: number(t.contrast, n.contrast, -10, 10),
      midpoint: number(t.midpoint, n.midpoint, 0, 100),
      saturation: number(t.saturation, n.saturation, 0, 3),
      sharpen: number(t.sharpen, n.sharpen, 0, 3),
    },
    border: {
      mode: ['frame', 'plain', 'both', 'none'].includes(b.mode) ? b.mode : 'frame',
      thickness: number(b.thickness, 4, 0, 60),
      colour: colour(b.colour),
    },
    bars: Object.fromEntries(['top', 'bottom', 'left', 'right'].map((k) => [k, number(bars[k], 0, 0, 140)])),
    vignette: number(r.vignette, 0, 0, 100),
    background: colour(r.background),
    feather: number(r.feather, 0, 0, 10),
  };
}

export const newState = (kind = 'info') => cleanState({ kind });
