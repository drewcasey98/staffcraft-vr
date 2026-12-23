/**
 * Reads a shape drawn in the air.
 *
 * A stroke is boiled down to a string of evenly spaced points, moved and scaled
 * to a standard place, and laid over a set of known shapes. The closest one
 * wins if it is close enough, and clearly closer than the ones that mean
 * nothing (a line, an arc, a square), so that waving a finger about does no magic.
 * The order the points were drawn in counts, so each shape is known by every
 * way of drawing it that people use: from any corner, in either direction.
 */
export type RuneId = 'triangle' | 'bolt' | 'star' | 'spiral' | 'fang' | 'peaks' | 'circle' | 'eight' | 'heart';
type P2 = [number, number];
const N = 64;

const dist = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lengthOf = (p: P2[]) => { let l = 0; for (let i = 1; i < p.length; i++) l += dist(p[i - 1], p[i]); return l; };

/** The same line as `n` points an equal way apart. */
export function even(p: P2[], n = N): P2[] {
  const step = lengthOf(p) / (n - 1), out: P2[] = [[...p[0]]];
  let from = p[0], left = step;
  for (let i = 1; i < p.length; i++) {
    let d = dist(from, p[i]);
    while (d >= left && out.length < n) {
      const k = d > 0 ? left / d : 0;
      from = [from[0] + (p[i][0] - from[0]) * k, from[1] + (p[i][1] - from[1]) * k];
      out.push(from); d -= left; left = step;
    }
    left -= d; from = p[i];
  }
  while (out.length < n) out.push([...p[p.length - 1]]);
  return out;
}

/** Centred, and one unit big. */
function normal(p: P2[]): Float32Array {
  let x = 0, y = 0, r = 0;
  for (const q of p) { x += q[0]; y += q[1]; }
  x /= p.length; y /= p.length;
  for (const q of p) r += (q[0] - x) ** 2 + (q[1] - y) ** 2;
  r = Math.sqrt(r) || 1;
  const o = new Float32Array(p.length * 2);
  p.forEach((q, i) => { o[i * 2] = (q[0] - x) / r; o[i * 2 + 1] = (q[1] - y) / r; });
  return o;
}

/** How alike two shapes are, 0 to 1, when one may be turned by up to `free` to fit the other. */
function alike(a: Float32Array, b: Float32Array, free: number) {
  let c = 0, s = 0;
  for (let i = 0; i < a.length; i += 2) { c += a[i] * b[i] + a[i + 1] * b[i + 1]; s += a[i] * b[i + 1] - a[i + 1] * b[i]; }
  const t = Math.max(-free, Math.min(free, Math.atan2(s, c)));
  return c * Math.cos(t) + s * Math.sin(t);
}

const poly = (...p: P2[]): P2[] => p;
const curve = (f: (t: number) => P2, n = 96): P2[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const TAU = Math.PI * 2;
const star = (first: number): P2[] => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 2 + ((first + i * 2) % 5) * TAU / 5; return [Math.cos(a), Math.sin(a)]; });
const heart = (t: number): P2 => { const a = t * TAU; return [Math.sin(a) ** 3, 0.81 * Math.cos(a) - 0.31 * Math.cos(2 * a) - 0.125 * Math.cos(3 * a) - 0.0625 * Math.cos(4 * a)]; };

/** What each shape should look like: what a drawn one is straightened into. */
export const PERFECT: Record<RuneId, P2[]> = {
  triangle: poly([0, 1], [-0.95, -0.7], [0.95, -0.7], [0, 1]),
  bolt: poly([0.3, 1], [-0.45, -0.02], [0.4, 0.02], [-0.3, -1]),
  star: star(0),
  spiral: curve((t) => { const a = Math.PI / 2 - t * TAU * 2.5, r = 0.08 + t * 0.92; return [Math.cos(a) * r, Math.sin(a) * r]; }),
  fang: poly([-0.75, 0.9], [0, -0.95], [0.75, 0.9]),
  peaks: poly([-1, -0.7], [-0.5, 0.75], [0, -0.35], [0.5, 0.75], [1, -0.7]),
  circle: curve((t) => [Math.sin(t * TAU), Math.cos(t * TAU)]),
  eight: curve((t) => { const a = t * TAU; return [Math.sin(a), Math.sin(a * 2) * 0.48]; }),
  heart: curve(heart),
};

interface Known { id: RuneId | null; v: Float32Array; free: number }
const known: Known[] = [];
const TILT = 0.38;
function learn(id: RuneId | null, p: P2[], free = TILT) {
  for (const q of [p, [...p].reverse()]) known.push({ id, v: normal(even(q)), free });
}
/** A closed shape, begun at any of `k` places along it, and perhaps carried a little past where it began. */
function round(id: RuneId | null, p: P2[], k: number, over = [0]) {
  const e = even(p, 121).slice(0, 120);
  for (let i = 0; i < k; i++) for (const o of over) {
    const from = Math.round((i * 120) / k), n = 121 + Math.round(o * 120);
    learn(id, Array.from({ length: n }, (_, j) => e[(from + j) % 120]));
  }
}
const squash = (p: P2[], x: number, y: number): P2[] => p.map((q) => [q[0] * x, q[1] * y]);

function lessons() {
  for (const [x, y] of [[1, 1], [0.75, 1], [1, 0.75]] as const) {
    round('triangle', squash(PERFECT.triangle, x, y), 6, [0, 0.12]);
    round('triangle', squash(PERFECT.triangle, x, -y), 6);
    round('circle', squash(PERFECT.circle, x, y), 8, [-0.08, 0, 0.15]);
    round('eight', squash(PERFECT.eight, x, y), 8, [0, 0.08]);
    round('eight', squash(PERFECT.eight, x, y).map(([a, b]): P2 => [b, a]), 8);
    round('heart', squash(PERFECT.heart, x, y), 2, [-0.04, 0.04]);
    for (let i = 0; i < 5; i++) learn('star', squash(star(i), x, y));
    learn('fang', squash(PERFECT.fang, x, y)); learn('fang', squash(PERFECT.fang, x, -y));
    learn('peaks', squash(PERFECT.peaks, x, y)); learn('peaks', squash(PERFECT.peaks, x, -y));
    learn('peaks', squash(poly([-1, -0.7], [-0.5, 0.7], [0, -0.7], [0.5, 0.7], [1, -0.7]), x, y)); learn('peaks', squash(poly([-1, 0.7], [-0.5, -0.7], [0, 0.7], [0.5, -0.7], [1, 0.7]), x, y));
    learn('bolt', squash(PERFECT.bolt, x, y)); learn('bolt', squash(PERFECT.bolt, -x, y));
    learn('bolt', squash(poly([-0.8, 0.8], [0.8, 0.8], [-0.8, -0.8], [0.8, -0.8]), x, y));
  }
  for (const turns of [1.75, 2.1, 2.5, 3, 3.6]) for (const from of [0.05, 0.25]) for (const m of [1, -1]) learn('spiral', curve((t) => { const a = t * TAU * turns, r = from + t * (1 - from); return [Math.cos(a) * r * m, Math.sin(a) * r]; }), Math.PI);
  // what means nothing: lines, arcs, hooks, waves and boxes
  learn(null, poly([-1, 0], [1, 0]), Math.PI);
  for (const a of [0.6, 1.2, 2, 3, 4, 4.8]) learn(null, curve((t) => [Math.cos((t - 0.5) * a), Math.sin((t - 0.5) * a)]), Math.PI);
  for (const m of [1, -1]) {
    learn(null, poly([-0.5 * m, 1], [-0.5 * m, -1], [0.6 * m, -1]), Math.PI);
    learn(null, poly([-0.7 * m, 1], [-0.7 * m, -0.6], [0.7 * m, -0.6], [0.7 * m, 1]), Math.PI);
    learn(null, curve((t) => [t * 2 - 1, Math.sin(t * TAU) * 0.35 * m]), 0.8);
    learn(null, curve((t) => { const a = t * 4.7; return t < 0.5 ? [m * Math.cos(a + 0.8) * 0.5, 0.5 + Math.sin(a + 0.8) * 0.5] : [m * -Math.cos(a - 1.6) * 0.5, -0.5 + Math.sin(-(a - 1.6)) * 0.5]; }));
  }
  round(null, poly([-1, 1], [1, 1], [1, -1], [-1, -1], [-1, 1]), 8);
}

/** How a line bends: how much in all, how much of that in its three sharpest corners, and how much the other way. */
function bends(p: P2[]) {
  const e = even(p, 72), n = e.length, t: number[] = [];
  for (let i = 3; i < n - 3; i++) {
    const a = Math.atan2(e[i][1] - e[i - 3][1], e[i][0] - e[i - 3][0]), b = Math.atan2(e[i + 3][1] - e[i][1], e[i + 3][0] - e[i][0]);
    t.push(Math.atan2(Math.sin(b - a), Math.cos(b - a)) / 3);
  }
  const all = t.reduce((a, b) => a + b, 0), way = Math.sign(all) || 1;
  let back = 0;
  for (const v of t) if (v * way < 0) back -= v * way;
  const left = t.map((v) => v * way);
  let sharp = 0;
  for (let k = 0; k < 3; k++) {
    let at = 0, most = -1;
    for (let i = 0; i < left.length; i++) { let sum = 0; for (let j = Math.max(0, i - 3); j <= Math.min(left.length - 1, i + 3); j++) sum += left[j]; if (sum > most) { most = sum; at = i; } }
    sharp += Math.max(0, most);
    for (let j = Math.max(0, at - 5); j <= Math.min(left.length - 1, at + 5); j++) left[j] = 0;
  }
  return { all: Math.abs(all), sharp: sharp / Math.max(Math.abs(all), 0.1), back };
}

export interface Read { id: RuneId | null; score: number; next: number }
/** What a stroke comes closest to. `id` is null when that is nothing, or not close enough. Points are right and up. */
export function readGlyph(p: P2[]): Read {
  if (!known.length) lessons();
  const e = even(p, 100), best = new Map<RuneId | null, number>();
  // the finger often comes in and goes out with a hook: try without them too
  for (const a of [0, 7, 14]) for (const b of [0, 7, 14]) {
    const v = normal(even(e.slice(a, 100 - b)));
    for (const k of known) { const s = alike(k.v, v, k.free) - (a + b) * 0.0006; if (s > (best.get(k.id) ?? -1)) best.set(k.id, s); }
  }
  // shapes that go round once are easily taken for each other: count corners, and look for the notch of a heart
  const b = bends(e.slice(4, 96)), near = Math.max(best.get('circle') ?? 0, best.get('triangle') ?? 0, best.get('heart') ?? 0);
  const nudge = (id: RuneId, by: number) => { const s = best.get(id); if (s !== undefined && s > near - 0.1) best.set(id, s + by); };
  const kind: RuneId = b.sharp > 0.8 ? (b.back > 1.3 && b.all < 5.4 ? 'heart' : 'triangle') : b.all > 6.6 && b.sharp > 0.5 ? 'heart' : b.sharp > 0.74 ? 'triangle' : 'circle';
  // and they have to come round and meet themselves
  const gap = Math.min(...e.slice(84).map((q) => Math.min(...e.slice(0, 16).map((r) => dist(q, r))))) / (lengthOf(e) / Math.PI), top = Math.max(...best.values());
  if (near === top && gap < 0.3) nudge(kind, 0.07);
  if (gap > 0.24) for (const id of ['circle', 'triangle', 'heart'] as const) best.set(id, (best.get(id) ?? 0) - 0.12);
  if (b.all < 4.4 || b.all > 9) best.set('circle', (best.get('circle') ?? 0) - 0.2);
  const [first, second] = [...best].sort((x, y) => y[1] - x[1]);
  return { id: first[1] > 0.9 ? first[0] : null, score: first[1], next: second[1] };
}
