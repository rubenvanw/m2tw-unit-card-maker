// Cheapest cut through a pixel grid, with the method of Boykov and Kolmogorov (2004).
// Two search trees grow from the "keep" and "remove" sides; where they meet, flow is pushed through.

const TERMINAL = 8;
const ORPHAN = 9;
const NONE = -1;
const FAR = 1 << 30;

/** The eight neighbours; direction d ^ 1 is the way back. */
export const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];

/**
 * `terminal[p]` is above zero when pixel p prefers to be kept and below zero when it prefers to be removed.
 * `links[p * 8 + d]` is the cost of separating p from its neighbour in direction d; links that leave the
 * grid must be 0. Both are Int32Arrays and are used up. Returns 1 for pixels that are kept.
 */
export function minCut(width, height, terminal, links) {
  const n = width * height;
  const step = DIRECTIONS.map(([x, y]) => y * width + x);
  const tree = new Int8Array(n); // 1 = keep, -1 = remove, 0 = in no tree
  const parent = new Int8Array(n).fill(NONE);
  const stamp = new Int32Array(n);
  const depth = new Int32Array(n);
  const queued = new Uint8Array(n);
  let active = [];
  let later = [];
  let orphans = [];
  let time = 0;

  const activate = (p) => { if (!queued[p]) { queued[p] = 1; later.push(p); } };
  for (let p = 0; p < n; p++) {
    if (!terminal[p]) continue;
    tree[p] = terminal[p] > 0 ? 1 : -1;
    parent[p] = TERMINAL;
    depth[p] = 1;
    activate(p);
  }

  /** Room left for flow from the root side of a tree: into p for "keep", out of p for "remove". */
  const room = (p, d, side) => (side > 0 ? links[(p + step[d]) * 8 + (d ^ 1)] : links[p * 8 + d]);
  const inside = (p, d) => {
    const x = (p % width) + DIRECTIONS[d][0];
    const q = p + step[d];
    return x >= 0 && x < width && q >= 0 && q < n;
  };

  /** Push as much as fits along the path through the link from `from` (keep) to `to` (remove). */
  function augment(from, d, to) {
    let flow = links[from * 8 + d];
    let p = from;
    for (; parent[p] !== TERMINAL; p += step[parent[p]]) flow = Math.min(flow, room(p, parent[p], 1));
    flow = Math.min(flow, terminal[p]);
    for (p = to; parent[p] !== TERMINAL; p += step[parent[p]]) flow = Math.min(flow, room(p, parent[p], -1));
    flow = Math.min(flow, -terminal[p]);

    links[from * 8 + d] -= flow;
    links[to * 8 + (d ^ 1)] += flow;
    for (p = from; parent[p] !== TERMINAL;) {
      const back = parent[p], q = p + step[back];
      links[p * 8 + back] += flow;
      links[q * 8 + (back ^ 1)] -= flow;
      if (!links[q * 8 + (back ^ 1)]) { parent[p] = ORPHAN; orphans.push(p); }
      p = q;
    }
    terminal[p] -= flow;
    if (!terminal[p]) { parent[p] = ORPHAN; orphans.push(p); }
    for (p = to; parent[p] !== TERMINAL;) {
      const back = parent[p], q = p + step[back];
      links[p * 8 + back] -= flow;
      links[q * 8 + (back ^ 1)] += flow;
      if (!links[p * 8 + back]) { parent[p] = ORPHAN; orphans.push(p); }
      p = q;
    }
    terminal[p] += flow;
    if (!terminal[p]) { parent[p] = ORPHAN; orphans.push(p); }
  }

  /** Steps from q to its root, or FAR when it hangs from an orphan. */
  function distance(q) {
    let d = 0;
    for (let j = q; ;) {
      if (stamp[j] === time) return d + depth[j];
      const up = parent[j];
      d++;
      if (up === TERMINAL) { stamp[j] = time; depth[j] = 1; return d; }
      if (up === ORPHAN || up === NONE) return FAR;
      j += step[up];
    }
  }

  /** Find a new parent for each cut-off pixel, or let it go. */
  function adopt() {
    for (let i = 0; i < orphans.length; i++) {
      const p = orphans[i];
      const side = tree[p];
      let best = NONE, bestDistance = FAR;
      for (let d = 0; d < 8; d++) {
        if (!inside(p, d) || !room(p, d, side)) continue;
        const q = p + step[d];
        if (tree[q] !== side || parent[q] === NONE) continue;
        let far = distance(q);
        if (far >= FAR) continue;
        if (far < bestDistance) { best = d; bestDistance = far; }
        for (let j = q; stamp[j] !== time; j += step[parent[j]]) { stamp[j] = time; depth[j] = far--; }
      }
      parent[p] = best;
      if (best !== NONE) {
        stamp[p] = time;
        depth[p] = bestDistance + 1;
        continue;
      }
      for (let d = 0; d < 8; d++) {
        if (!inside(p, d)) continue;
        const q = p + step[d];
        if (tree[q] !== side || parent[q] === NONE) continue;
        if (room(p, d, side)) activate(q);
        if (parent[q] === (d ^ 1)) { parent[q] = ORPHAN; orphans.push(q); }
      }
      tree[p] = 0;
    }
    orphans = [];
  }

  for (;;) {
    if (!active.length) {
      if (!later.length) break;
      active = later.reverse();
      later = [];
    }
    const p = active.pop();
    queued[p] = 0;
    // Stay on this pixel for as long as it finds paths.
    for (let d = 0; d < 8 && tree[p]; d++) {
      const side = tree[p];
      if (!inside(p, d)) continue;
      const q = p + step[d];
      // Growing goes away from the root: out of a "keep" pixel, or into a "remove" pixel.
      if (!(side > 0 ? links[p * 8 + d] : links[q * 8 + (d ^ 1)])) continue;
      if (!tree[q]) {
        tree[q] = side;
        parent[q] = d ^ 1;
        stamp[q] = stamp[p];
        depth[q] = depth[p] + 1;
        activate(q);
      } else if (tree[q] !== side) {
        time++;
        if (side > 0) augment(p, d, q); else augment(q, d ^ 1, p);
        adopt();
        d = -1; // links changed, so look at all neighbours again
      }
    }
  }
  const kept = new Uint8Array(n);
  for (let p = 0; p < n; p++) kept[p] = tree[p] > 0 ? 1 : 0;
  return kept;
}
