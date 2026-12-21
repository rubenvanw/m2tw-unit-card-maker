// Brightness, gamma and contrast. Gamma and contrast use the same formulas as ImageMagick's
// -gamma and -sigmoidal-contrast, so the settings in crops.txt give the same result here.

export const NEUTRAL_TONE = Object.freeze({
  brightness: 0, gamma: 1, contrast: 0, midpoint: 45, saturation: 1, sharpen: 0,
});

/** What the base game's info cards look like: average brightness and spread (0-255). */
export const TARGET = Object.freeze({ mean: 92, sd: 53, meanRange: [80, 105], sdRange: [46, 61] });

const sigmoid = (v) => 1 / (1 + Math.exp(-v));

function contrastCurve(v, amount, mid) {
  const a = Math.abs(amount);
  if (a < 1e-4) return v;
  const lo = sigmoid(-a * mid);
  const hi = sigmoid(a * (1 - mid));
  if (amount > 0) return (sigmoid(a * (v - mid)) - lo) / (hi - lo);
  const s = lo + v * (hi - lo);
  return mid - Math.log(1 / s - 1) / a;
}

/** Table from an input byte to a toned value between 0 and 1. */
export function toneTable(tone) {
  const t = { ...NEUTRAL_TONE, ...tone };
  const table = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    let v = Math.min(1, Math.max(0, i / 255 + t.brightness / 100));
    v = v ** (1 / t.gamma);
    table[i] = Math.min(1, Math.max(0, contrastCurve(v, t.contrast, t.midpoint / 100)));
  }
  return table;
}

const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Average brightness and standard deviation (0-255) of the visible pixels. */
export function measure({ data }, table = null) {
  let sum = 0, sq = 0, weight = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    if (!a) continue;
    const v = table
      ? 255 * luma(table[data[i]], table[data[i + 1]], table[data[i + 2]])
      : luma(data[i], data[i + 1], data[i + 2]);
    sum += v * a; sq += v * v * a; weight += a;
  }
  if (!weight) return { mean: 0, sd: 0 };
  const mean = sum / weight;
  return { mean, sd: Math.sqrt(Math.max(0, sq / weight - mean * mean)) };
}

/**
 * Find the gentlest gamma and contrast that bring an untoned picture close to the base cards.
 * Saturation, sharpening and the midpoint are kept.
 */
export function autoTone(image, tone = NEUTRAL_TONE) {
  const flat = { ...tone, brightness: 0, gamma: 1, contrast: 0 };
  const now = measure(image);
  const inside = (v, [lo, hi]) => v >= lo && v <= hi;
  if (inside(now.mean, TARGET.meanRange) && inside(now.sd, TARGET.sdRange)) return flat;
  let best = flat;
  let bestScore = Infinity;
  // More contrast than 6 looks harsh, even when the numbers fit better.
  for (let g = 60; g <= 220; g += 5) {
    for (let c = 0; c <= 6; c += 0.5) {
      const test = { ...flat, gamma: g / 100, contrast: c };
      const m = measure(image, toneTable(test));
      const score = ((m.mean - TARGET.mean) / 12) ** 2 + ((m.sd - TARGET.sd) / 8) ** 2
        + 0.5 * Math.log(test.gamma) ** 2 + 0.01 * c * c;
      if (score < bestScore) { bestScore = score; best = test; }
    }
  }
  return best;
}
