/** Small things made of metal that hang about the streets. Life size, in metres, round their own middle. */
import { bone, both, egg, melt, plane, ring, slab, smooth, type F, type V } from './clay.ts';
import type { Shape } from './sculpt.ts';

const TAU = Math.PI * 2;
/** A six-sided shaft: radius by height. */
const six = (r: (y: number) => number, y0: number, y1: number): F => (x, y, z) => {
  const w = TAU / 6, a = Math.atan2(x, z), b = a - Math.round(a / w) * w;
  return Math.max(Math.hypot(x, z) * Math.cos(b) - r(Math.min(y1, Math.max(y0, y))), y - y1, y0 - y) * 0.9;
};
const corner = (i: number, r: number, y: number): V => { const a = ((i + 0.5) / 6) * TAU; return [Math.sin(a) * r, y, Math.cos(a) * r]; };
const pane = six((y) => 0.098 + 0.026 * ((y + 0.15) / 0.24), -0.155, 0.095);
const bars = melt(0.004, ...[0, 1, 2, 3, 4, 5].map((i) => bone(corner(i, 0.122, -0.155), corner(i, 0.15, 0.1), 0.011, 0.011)));
const lantern: F = melt(0.004,
  bars,
  six((y) => 0.128 - Math.max(0, -y - 0.175) * 1.6, -0.215, -0.15), // the foot
  six(() => 0.158, 0.09, 0.112), six((y) => 0.155 - 0.115 * smooth(0.1, 0.225, y) ** 0.75, 0.105, 0.22), // the brim, and a roof that curves up from it
  six(() => 0.05, 0.215, 0.235), egg([0, 0.245, 0], [0.026, 0.024, 0.026]), ring([0, 0.285, 0], 0.028, 0.0075, [1, 1], [Math.PI / 2, 0, 0]), egg([0, -0.225, 0], [0.028, 0.026, 0.028]));

/** The sun over the gate: a disc with rays, and light behind it. */
const disc: F = both(0.008, (x, y) => Math.hypot(x, y) - 0.17, (_x, _y, z) => Math.abs(z) - 0.03);
const rays: F = (x, y, z) => { const a = Math.atan2(x, y), k = a / (TAU / 12), i = Math.round(k), u = Math.abs(k - i), r = Math.hypot(x, y), tip = i % 2 ? 0.29 : 0.34, w = 0.052 * (1 - smooth(0.17, tip, r)); return Math.max(u * (TAU / 12) * r - w, r - tip, 0.15 - r, Math.abs(z) - 0.022) * 0.7; };
const crest = melt(0.006, rays, ring([0, 0, 0], 0.185, 0.022, [1, 1], [Math.PI / 2, 0, 0]), both(0.004, slab([0, 0, -0.02], [0.2, 0.2, 0.012]), disc, plane([0, 0, 1], -0.01)));

export const PROPS: Record<string, () => Shape> = {
  'pr.lantern': () => ({ f: melt(0.001, lantern, pane), hot: (x, y, z) => smooth(0.006, -0.001, pane(x, y, z) - lantern(x, y, z)) * (0.62 + 0.38 * smooth(0.14, 0.02, Math.abs(y + 0.04))), tris: 440, cells: 120, crease: 34, lo: [-0.22, -0.3, -0.22], hi: [0.22, 0.36, 0.22] }),
  'pr.crest': () => ({ f: melt(0.001, crest, disc), hot: (x, y, z) => smooth(0.006, -0.001, disc(x, y, z) - crest(x, y, z)), tris: 420, cells: 130, crease: 34, lo: [-0.42, -0.42, -0.1], hi: [0.42, 0.42, 0.1] }),
};
