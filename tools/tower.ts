/** The wizard's tower and what stands in it (see src/tower.ts), in metres. Walls are sculpted one bay at a time, the room to the front (+z). */
import { ball, bone, both, chisel, cord, cut, egg, mir, masonry, melt, noise, plane, push, ring, slab, smooth, type F, type V } from './clay.ts';
import type { Shape } from './sculpt.ts';

type Clay = () => Shape;
const W = 1.68, H = 4.4; // half a bay, and how high the wall stands
const lo: V = [-2.4, -0.4, -1.6], hi: V = [2.4, 5, 1.8];
/** A doorway or a window with a pointed top: how far a point is from its outline, in the plane of the wall. */
export const gothic = (w: number, sill: number, spring: number, top: number) => {
  // two arcs that meet at the top, struck from the far side
  const h = top - spring, r = (w * w + h * h) / (2 * w), c = r - w;
  return (x: number, y: number) => { x = Math.abs(x); return y > spring ? Math.max(Math.hypot(x + c, y - spring) - r, sill - y) : Math.max(x - w, sill - y); };
};
const wall: F = slab([0, H / 2, 0], [W, H / 2, 0.24], 0.01);
/** A moulding that runs round an opening. */
const trim = (g: (x: number, y: number) => number, out: number, z: number, r: number, from = 0): F => (x, y, zz) => { const d = g(x, y) - out; return Math.max(Math.hypot(d, zz - z) - r, from - y); };
/** Courses of dressed stone round an opening: joints that run toward the middle of the arch. */
const joints = (g: (x: number, y: number) => number, wide: number, spring: number): F => (x, y, z) => {
  const d = g(x, y);
  if (d < -0.01 || d > wide || z < 0.1) return 0;
  const a = y > spring ? Math.atan2(y - spring, Math.abs(x) + 0.4) * 1.9 : (y - spring) * 1.55, j = Math.abs(a / 0.42 - Math.round(a / 0.42)) * 0.42;
  return 0.02 * (1 - smooth(0, 0.035, j));
};
const opening = (w: number, sill: number, spring: number, top: number): F => {
  const g = gothic(w, sill, spring, top), hole: F = (x, y) => g(x, y);
  const parts: F[] = [wall, both(0.01, (x, y) => g(x, y) - 0.27, slab([0, H / 2, 0.06], [W, H / 2, 0.26], 0.01)), trim(g, 0.27, 0.3, 0.045), trim(g, 0.06, 0.3, 0.05)];
  if (sill > 0.2) parts.push(slab([0, sill - 0.09, 0.12], [w + 0.34, 0.08, 0.3], 0.03), slab([0, sill - 0.24, 0.08], [w + 0.24, 0.09, 0.24], 0.03));
  // a skirting and a cornice go all the way along
  parts.push(both(0, melt(0.03, slab([0, 0.12, 0.1], [W, 0.14, 0.22], 0.03), slab([0, 0.27, 0.06], [W, 0.05, 0.22], 0.03)), (x) => (sill > 0.2 ? -1 : w + 0.24 - Math.abs(x))), slab([0, H - 0.12, 0.12], [W, 0.12, 0.26], 0.03), slab([0, H - 0.3, 0.06], [W, 0.05, 0.24], 0.03));
  return push(cut(0.012, melt(0.02, ...parts), hole), joints(g, 0.27, spring));
};
const tidy = (f: F): F => both(0, f, (x) => Math.abs(x) - W, plane([0, -1, 0], 0), plane([0, 1, 0], H));
/** A wall with hollows in it to stand things in. */
const niches = (at: number[], w: number, sill: number, spring: number, top: number): F => {
  const g = gothic(w, sill, spring, top), deep = 0.5;
  const parts: F[] = [wall], holes: F[] = [];
  for (const x0 of at) {
    const h: F = (x, y) => g(x - x0, y);
    parts.push(both(0.01, (x, y, z) => h(x, y, z) - 0.15, slab([0, H / 2, 0.05], [W, H / 2, 0.24], 0.01)), (x, y, z) => trim(g, 0.15, 0.28, 0.035)(x - x0, y, z), both(0.02, (x, y, z) => h(x, y, z) - 0.12, slab([x0, 2, -0.35], [w + 0.14, 2, 0.4], 0.02)));
    // it goes in as a half drum with a rounded top
    holes.push(both(0.01, h, (x, y, z) => Math.hypot((x - x0) / (w * 1.02), (z - 0.3) / (deep + 0.3)) * w - w, plane([0, -1, 0], -sill)));
    parts.push(melt(0.02, slab([x0, sill - 0.07, 0.22], [w + 0.16, 0.055, 0.24], 0.025), slab([x0, sill - 0.17, 0.18], [w + 0.06, 0.06, 0.18], 0.025), egg([x0, sill - 0.24, 0.2], [w * 0.62, 0.2, 0.16])));
  }
  parts.push(melt(0.03, slab([0, 0.12, 0.1], [W, 0.14, 0.22], 0.03), slab([0, 0.27, 0.06], [W, 0.05, 0.22], 0.03)), slab([0, H - 0.12, 0.12], [W, 0.12, 0.26], 0.03), slab([0, H - 0.3, 0.06], [W, 0.05, 0.24], 0.03));
  return tidy(cut(0.015, melt(0.02, ...parts), ...holes));
};
const hearth: F = (() => {
  const g = gothic(0.72, 0.12, 0.85, 1.25), hood: F = (x, y, z) => { const k = smooth(1.75, 4.4, y), w = 1.12 - 0.52 * k, d = 0.78 - 0.45 * k; return Math.max(Math.abs(x) - w, z - d, 1.75 - y) * 0.85; };
  return tidy(push(cut(0.015, melt(0.02, wall,
    slab([0, 0.8, 0.35], [1.12, 0.84, 0.42], 0.02), slab([0, 1.69, 0.42], [1.3, 0.075, 0.55], 0.03), slab([0, 1.58, 0.4], [1.2, 0.05, 0.47], 0.03), both(0.01, hood, plane([0, -1, 0], -1.74), plane([0, 0, -1], 0)),
    mir(cord([[1.0, 0.1, 0.72, 0.13], [1.0, 0.24, 0.74, 0.085], [1.0, 1.25, 0.74, 0.075], [1.0, 1.45, 0.78, 0.13]])), slab([0, 0.05, 0.75], [1.3, 0.07, 0.75], 0.03), slab([0, H - 0.12, 0.2], [W, 0.12, 0.34], 0.03),
    trim(g, 0.09, 0.78, 0.05), slab([0, 2.75, 0.6], [0.36, 0.42, 0.06], 0.02, [-0.17, 0, 0])), both(0.01, g as F, plane([0, 0, -1], 0.12))), joints(g, 0.22, 0.85)));
})();
/** Three slender shafts bound together, on a base and under a capital. */
const pillar: F = melt(0.02, ...[-1, 0, 1].map((i) => bone([i * 0.13, 0.3, 0.16 - Math.abs(i) * 0.08], [i * 0.13, 3.7, 0.16 - Math.abs(i) * 0.08], 0.095, 0.085)), slab([0, 0.1, 0.08], [0.3, 0.12, 0.26], 0.03), slab([0, 0.26, 0.08], [0.26, 0.05, 0.22], 0.04), ring([0, 2.0, 0.1], 0.19, 0.035, [1, 0.8]), ring([0, 3.66, 0.1], 0.19, 0.04, [1, 0.8]),
  both(0.03, (x, y, z) => { const k = smooth(3.7, 4.2, y); return Math.max(Math.abs(x) - 0.2 - 0.14 * k * k, Math.abs(z - 0.1) - 0.17 - 0.14 * k * k) * 0.9; }, plane([0, -1, 0], -3.7), plane([0, 1, 0], 4.24)), slab([0, 4.3, 0.1], [0.38, 0.09, 0.34], 0.03),
  // leaves on the capital
  ...[-0.24, 0, 0.24].map((x) => cord([[x * 0.75, 3.74, 0.3, 0.035], [x, 3.98, 0.37, 0.05], [x * 1.25, 4.12, 0.46, 0.028]], 0.02)));
/** From the top of a pillar up to the middle of the roof. Sculpted along its own length: x is how far in, y how high. */
const RIB: [number, number, number, number][] = [[0, 0, 0, 0.13], [0.35, 1.0, 0, 0.115], [1.1, 1.95, 0, 0.11], [2.3, 2.75, 0, 0.1], [3.8, 3.3, 0, 0.095], [5.5, 3.62, 0, 0.09]];
const fluted = (f: F): F => push(f, (_x, _y, z) => 0.012 * Math.cos(z * 60));

export const TOWER: Record<string, Clay> = {
  'tw.arch': () => ({ f: tidy(opening(1.22, 0, 2.45, 3.78)), tris: 1500, cells: 128, lo, hi, crease: 28 }),
  'tw.niche': () => ({ f: niches([0], 0.72, 1.12, 2.5, 3.35), tris: 1700, cells: 128, lo, hi, crease: 28 }),
  'tw.niches': () => ({ f: niches([-0.79, 0.79], 0.5, 1.12, 2.35, 3.0), tris: 2300, cells: 132, lo, hi, crease: 28 }),
  'tw.wall': () => ({ f: tidy(melt(0.02, wall, slab([0, 2.3, 0.05], [1.3, 1.5, 0.26], 0.02), melt(0.03, slab([0, 0.12, 0.1], [W, 0.14, 0.22], 0.03), slab([0, 0.27, 0.06], [W, 0.05, 0.22], 0.03)), slab([0, H - 0.12, 0.12], [W, 0.12, 0.26], 0.03), slab([0, H - 0.3, 0.06], [W, 0.05, 0.24], 0.03))), tris: 420, cells: 120, lo, hi, crease: 28 }),
  'tw.hearth': () => ({ f: hearth, tris: 2600, cells: 136, lo, hi, crease: 28 }),
  'tw.pillar': () => ({ f: pillar, tris: 1300, cells: 170, lo: [-0.8, -0.2, -0.6], hi: [0.8, 4.6, 0.9], crease: 32 }),
  'tw.rib': () => ({ f: fluted(cord(RIB, 0.06)), tris: 420, cells: 150, lo: [-0.4, -0.4, -0.5], hi: [6, 4.2, 0.5], crease: 40 }),
  'tw.boss': () => ({ f: melt(0.03, egg([0, 0, 0], [0.42, 0.16, 0.42]), ring([0, 0.03, 0], 0.42, 0.07), ring([0, -0.1, 0], 0.22, 0.04), ball([0, -0.2, 0], 0.09), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const a = (i * Math.PI) / 4; return bone([Math.sin(a) * 0.16, -0.12, Math.cos(a) * 0.16], [Math.sin(a) * 0.4, -0.06, Math.cos(a) * 0.4], 0.05, 0.02); })), tris: 800, cells: 80 }),
  // what the map lies on
  'tw.table': () => ({ f: melt(0.02,
    push(both(0.01, (x, _y, z) => Math.hypot(x, z) - 1.22, plane([0, 1, 0], 0.86), plane([0, -1, 0], -0.74)), (x, y, z) => 0.012 * smooth(0.8, 0.78, Math.abs(y - 0.8) * 10) * Math.cos(Math.atan2(x, z) * 48)),
    ring([0, 0.86, 0], 1.2, 0.045), ring([0, 0.72, 0], 1.14, 0.05), ring([0, 0.58, 0], 0.4, 0.06), egg([0, 0.4, 0], [0.33, 0.24, 0.33]), ring([0, 0.2, 0], 0.26, 0.06),
    ...[0, 1, 2, 3].map((i) => { const a = (i * Math.PI) / 2 + Math.PI / 4, s = Math.sin(a), c = Math.cos(a); return cord([[s * 0.3, 0.56, c * 0.3, 0.085], [s * 0.62, 0.42, c * 0.62, 0.085], [s * 0.72, 0.2, c * 0.72, 0.065], [s * 0.86, 0.07, c * 0.86, 0.075], [s * 1.0, 0.09, c * 1.0, 0.05]], 0.05); }),
    ...[0, 1, 2, 3].map((i) => { const a = (i * Math.PI) / 2 + Math.PI / 4; return ball([Math.sin(a) * 1.0, 0.06, Math.cos(a) * 1.0], 0.085); }),
  ), tris: 2600, cells: 140, lo: [-1.5, -0.1, -1.5], hi: [1.5, 1.1, 1.5], crease: 30 }),
  /** Holds one of the four small worlds, at the edge of the table. */
  'tw.cup': () => ({ f: melt(0.012, egg([0, 0.02, 0], [0.09, 0.03, 0.09]), bone([0, 0.03, 0], [0, 0.1, 0], 0.028, 0.02), ring([0, 0.13, 0], 0.075, 0.014), ...[0, 1, 2].map((i) => { const a = (i * Math.PI * 2) / 3; return cord([[Math.sin(a) * 0.02, 0.09, Math.cos(a) * 0.02, 0.014], [Math.sin(a) * 0.085, 0.13, Math.cos(a) * 0.085, 0.013], [Math.sin(a) * 0.118, 0.21, Math.cos(a) * 0.118, 0.007]], 0.012); })), tris: 420, cells: 80 }),
  'tw.baluster': () => ({ f: melt(0.012, slab([0, 0.04, 0], [0.085, 0.05, 0.085], 0.015), ring([0, 0.13, 0], 0.045, 0.022), egg([0, 0.32, 0], [0.085, 0.18, 0.085]), bone([0, 0.42, 0], [0, 0.72, 0], 0.045, 0.035), ring([0, 0.68, 0], 0.045, 0.022), slab([0, 0.8, 0], [0.08, 0.05, 0.08], 0.015)), tris: 260, cells: 70 }),
  'tw.newel': () => ({ f: melt(0.015, slab([0, 0.5, 0], [0.13, 0.52, 0.13], 0.02), slab([0, 0.06, 0], [0.17, 0.08, 0.17], 0.02), slab([0, 1.0, 0], [0.17, 0.045, 0.17], 0.02), egg([0, 1.17, 0], [0.13, 0.13, 0.13]), ball([0, 1.33, 0], 0.045)), tris: 420, cells: 80 }),
  'tw.corbel': () => ({ f: both(0.02, (x, y, z) => { const k = Math.sqrt(Math.max(0, 1 - ((z + 0.1) / 2.5) ** 2)); return Math.max(Math.abs(x) - 0.2, -y - 1.9 * k, -z - 0.1) * 0.7; }, plane([0, 1, 0], 0)), tris: 300, cells: 80, lo: [-0.4, -2.2, -0.3], hi: [0.4, 0.2, 2.7] }),
  // small things
  'tw.candles': () => ({ f: melt(0.012, egg([0, 0.0, 0], [0.13, 0.02, 0.11]), bone([0, 0, 0.01], [0, 0.2, 0.01], 0.033, 0.031), bone([0.075, 0, -0.01], [0.075, 0.12, -0.01], 0.028, 0.027), bone([-0.07, 0, -0.03], [-0.07, 0.15, -0.03], 0.026, 0.025), cord([[0.03, 0.19, 0.02, 0.01], [0.036, 0.11, 0.025, 0.012]], 0.01), cord([[-0.095, 0.14, -0.02, 0.008], [-0.1, 0.07, -0.02, 0.011]], 0.01)), tris: 420, cells: 80 }),
  'tw.flame': () => ({ f: cord([[0, 0, 0, 0.007], [0, 0.018, 0, 0.0125], [0.001, 0.036, 0, 0.007], [0, 0.056, 0, 0.0015]], 0.012), tris: 60, cells: 30 }),
  'tw.books': () => ({ f: ((): F => { const b = (y: number, w: number, d: number, t: number, a: number, x = 0) => melt(0.002, cut(0.002, slab([x, y, 0], [w, t, d], 0.008, [0, a, 0]), slab([x, y, 0], [w + 0.02, t - 0.009, d - 0.006], 0.001, [0, a, 0])), slab([x - 0.004, y, 0], [w - 0.012, t - 0.008, d - 0.012], 0.004, [0, a, 0])); return melt(0, b(0.03, 0.15, 0.11, 0.028, 0.1), b(0.082, 0.135, 0.1, 0.022, -0.25, 0.01), b(0.13, 0.12, 0.09, 0.025, 0.35), b(0.172, 0.1, 0.075, 0.015, 0.05, -0.01)); })(), tris: 700, cells: 96, crease: 25 }),
  'tw.book': () => ({ f: melt(0.001, slab([0, 0.13, 0], [0.026, 0.13, 0.092], 0.01), both(0, (x, y, z) => Math.hypot(x, z - 0.06) - 0.042, slab([0, 0.13, 0.08], [0.026, 0.13, 0.03], 0.004)), slab([0, 0.2, 0.09], [0.0275, 0.006, 0.014], 0.003), slab([0, 0.06, 0.09], [0.0275, 0.006, 0.014], 0.003)), tris: 90, cells: 70, crease: 25 }),
  'tw.flask': () => ({ f: melt(0.01, egg([0, 0.07, 0], [0.07, 0.07, 0.07]), bone([0, 0.12, 0], [0, 0.2, 0], 0.022, 0.018), ring([0, 0.2, 0], 0.02, 0.008), bone([0, 0.2, 0], [0, 0.23, 0], 0.015, 0.017)), tris: 260, cells: 60 }),
  'tw.vial': () => ({ f: melt(0.006, bone([0, 0.03, 0], [0, 0.12, 0], 0.028, 0.026), bone([0, 0.13, 0], [0, 0.17, 0], 0.013, 0.012), ring([0, 0.165, 0], 0.014, 0.006), bone([0, 0.17, 0], [0, 0.19, 0], 0.01, 0.012)), tris: 180, cells: 56 }),
  'tw.scroll': () => ({ f: melt(0.003, bone([-0.15, 0.03, 0], [0.15, 0.03, 0], 0.026, 0.026), bone([-0.18, 0.03, 0], [0.18, 0.03, 0], 0.009, 0.009), mir(ball([0.19, 0.03, 0], 0.017)), bone([-0.13, 0.024, 0.045], [0.15, 0.024, 0.04], 0.02, 0.02), ring([0.02, 0.03, 0.01], 0.034, 0.005, [1, 1], [0, 0, Math.PI / 2])), tris: 340, cells: 80 }),
  'tw.chair': () => ({ f: melt(0.03, slab([0, 0.36, 0.02], [0.33, 0.1, 0.32], 0.07), slab([0, 0.85, -0.3], [0.33, 0.45, 0.09], 0.08, [-0.16, 0, 0]), mir(melt(0.03, slab([0.4, 0.42, 0], [0.085, 0.24, 0.36], 0.07), bone([0.41, 0.64, -0.3], [0.41, 0.63, 0.34], 0.085, 0.095), egg([0.29, 1.08, -0.3], [0.11, 0.2, 0.13]))), mir(melt(0.01, bone([0.36, 0.2, 0.3], [0.38, 0.02, 0.33], 0.045, 0.03), bone([0.36, 0.2, -0.28], [0.38, 0.02, -0.34], 0.045, 0.03)))), tris: 1500, cells: 100 }),
  'tw.cushion': () => ({ f: push(slab([0, 0, 0], [0.26, 0.09, 0.26], 0.085), (x, _y, z) => -0.03 * Math.cos(x * 5) * Math.cos(z * 5)), tris: 260, cells: 50 }),
  'tw.scope': () => ({ f: melt(0.008, bone([0, 1.3, 0.35], [0, 1.62, -0.75], 0.055, 0.085), bone([0, 1.24, 0.55], [0, 1.3, 0.35], 0.035, 0.04), ring([0, 1.62, -0.75], 0.085, 0.02, [1, 1], [Math.PI / 2 - 0.28, 0, 0]), ring([0, 1.41, -0.03], 0.075, 0.02, [1, 1], [Math.PI / 2 - 0.28, 0, 0]), ring([0, 1.3, 0.35], 0.055, 0.015, [1, 1], [Math.PI / 2 - 0.28, 0, 0]), ball([0, 1.33, -0.05], 0.06), bone([0, 1.3, -0.05], [0, 0.95, -0.05], 0.035, 0.045), ...[0, 1, 2].map((i) => { const a = (i * Math.PI * 2) / 3; return bone([0, 0.98, -0.05], [Math.sin(a) * 0.42, 0.02, Math.cos(a) * 0.42 - 0.05], 0.03, 0.02); }), ring([0, 0.5, -0.05], 0.2, 0.012)), tris: 1500, cells: 130, lo: [-0.7, -0.1, -1.1], hi: [0.7, 1.9, 0.8] }),
  'tw.urn': () => ({ f: cut(0.01, melt(0.02, egg([0, 0.32, 0], [0.24, 0.27, 0.24]), bone([0, 0.05, 0], [0, 0.12, 0], 0.13, 0.1), ring([0, 0.03, 0], 0.13, 0.03), ring([0, 0.57, 0], 0.17, 0.035), mir(cord([[0.2, 0.44, 0, 0.022], [0.3, 0.52, 0, 0.02], [0.18, 0.57, 0, 0.022]], 0.02))), bone([0, 0.45, 0], [0, 0.8, 0], 0.13, 0.14)), tris: 700, cells: 84 }),
  'tw.shield': () => ({ f: melt(0.012, both(0.02, (x, y, z) => { const k = y > 0.1 ? 0 : (0.1 - y) / 0.72; return Math.max(Math.abs(x) - 0.5 * Math.sqrt(Math.max(0, 1 - k * k)), Math.abs(z + 0.02 + x * x * 0.18) - 0.045, y - 0.46 - 0.06 * Math.cos(x * 6.3)) * 0.8; }), both(0.01, (x, y, z) => { const k = y > 0.1 ? 0 : (0.1 - y) / 0.72, q = 0.5 * Math.sqrt(Math.max(0, 1 - k * k)); return Math.max(Math.abs(Math.max(Math.abs(x) - q, y - 0.46 - 0.06 * Math.cos(x * 6.3), -y - 0.62) + 0.05) - 0.035, Math.abs(z + 0.01 + x * x * 0.18) - 0.07) * 0.7; })), tris: 700, cells: 90 }),
  'tw.stand': () => ({ f: melt(0.012, ring([0, 0.02, 0], 0.13, 0.024), egg([0, 0.02, 0], [0.13, 0.03, 0.13]), bone([0, 0.03, 0], [0, 0.4, 0], 0.03, 0.022), ring([0, 0.2, 0], 0.03, 0.015), egg([0, 0.42, 0], [0.07, 0.04, 0.07])), tris: 380, cells: 80 }),
  'tw.logs': () => ({ f: melt(0.01, push(bone([-0.42, 0.09, 0.08], [0.4, 0.09, 0.12], 0.085, 0.08), (x, y, z) => 0.012 * noise(14, 2)(x * 0.3, y, z)), push(bone([-0.38, 0.09, -0.12], [0.42, 0.1, -0.1], 0.08, 0.085), (x, y, z) => 0.012 * noise(14, 3)(x * 0.3, y, z)), bone([-0.3, 0.24, 0.05], [0.34, 0.22, -0.06], 0.075, 0.07)), tris: 500, cells: 80 }),
  'tw.lamp': () => ({ f: melt(0.01, ring([0, 0, 0], 0.95, 0.035), ring([0, -0.07, 0], 0.93, 0.018), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const a = (i * Math.PI) / 4, s = Math.sin(a), c = Math.cos(a); return melt(0.01, cord([[s * 0.95, -0.02, c * 0.95, 0.022], [s * 1.04, 0.05, c * 1.04, 0.05], [s * 1.04, 0.08, c * 1.04, 0.045]], 0.01), bone([s * 1.04, 0.08, c * 1.04], [s * 1.04, 0.2, c * 1.04], 0.026, 0.025)); }), ...[0, 1, 2, 3].map((i) => { const a = (i * Math.PI) / 2; return bone([Math.sin(a) * 0.95, 0, Math.cos(a) * 0.95], [0, 0.85, 0], 0.013, 0.013); })), tris: 2000, cells: 170, lo: [-1.3, -0.3, -1.3], hi: [1.3, 1, 1.3] }),
  'tw.hoop': () => ({ f: melt(0.004, ring([0, 0, 0], 1, 0.028), push(ring([0, 0, 0], 1, 0.02), () => 0)), tris: 520, cells: 110 }),
  // outside
  'tw.needle': () => ({ f: chisel(push((x, y, z) => { const k = smooth(-40, 0, y), r = 11.5 - 6.2 * k + 1.2 * smooth(-8, -1, y); return (Math.hypot(x, z) - r) * 0.8; }, (x, y, z) => 1.3 * noise(0.16, 4)(x, y * 0.45, z) + 0.6 * noise(0.4, 5)(x, y * 0.6, z)), 2.6, 9, 5, 0.25), tris: 1500, cells: 90, lo: [-14, -42, -14], hi: [14, 0.6, 14], crease: 18 }),
};
