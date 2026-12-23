/**
 * The towers you set down by hand on the tabletop (see src/outposts.ts), the
 * little stands they wait on, and the bell. About 1.7 high; the game makes them
 * four times that. Whatever turns is sculpted round the point it turns on.
 */
import { ball, bone, both, chisel, cord, cut, egg, melt, noise, plane, push, ring, slab, smooth, turned, type F, type V } from './clay.ts';
import type { Shape } from './sculpt.ts';

type Clay = () => Shape;
const TAU = Math.PI * 2;
/** The same thing `n` times round the middle. */
const round = (n: number, make: (sin: number, cos: number, i: number) => F, off = 0): F[] => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU + off; return make(Math.sin(a), Math.cos(a), i); });
/** A round or many-sided shaft: radius by height. `sides` 0 is round. */
const shaft = (r: (y: number) => number, y0: number, y1: number, sides = 0, spin = 0): F => (x, y, z) => {
  let d = Math.hypot(x, z);
  if (sides) { const w = TAU / sides, a = Math.atan2(x, z) + spin, b = a - Math.round(a / w) * w; d *= Math.cos(b); }
  return Math.max(d - r(Math.min(y1, Math.max(y0, y))), y - y1, y0 - y) * 0.9;
};
/** Rings of blocks up a shaft: the joints cut in. */
const courses = (high: number, n: number, deep: number, y0 = 0): F => (x, y, z) => {
  const row = Math.floor((y - y0) / high), v = (y - y0) / high - row, a = (Math.atan2(x, z) / TAU) * n + (row % 2) * 0.5, u = a - Math.floor(a), r = Math.hypot(x, z);
  const jy = Math.min(v, 1 - v) * high, jx = (Math.min(u, 1 - u) * TAU * r) / n;
  return deep * (1 - smooth(0.004, 0.02, Math.min(jy, jx)));
};
/** A footing of dressed stone, for all but the ones on wheels. */
const footing = (r: number, h: number): F => push(melt(0.02, shaft((y) => r - 0.05 * (y / h), -0.06, h, 8), shaft(() => r + 0.05, -0.08, 0.07, 8), shaft(() => r + 0.0, h - 0.05, h + 0.015, 8)), courses(h * 0.5, 8, 0.012, 0));
const bark: F = (x, y, z) => 0.006 * Math.sin(Math.atan2(x, z) * 22 + Math.sin(y * 9) * 1.4) + 0.004 * noise(9, 3)(x, y, z);
const rocky = (f: F, seed: number, cell = 0.13): F => chisel(f, cell, 9, seed, 0.004);

/** Timber legs, a deck, a parapet: the bolt thrower stands on this. */
const perch: F = (() => {
  const legs = round(4, (s, c) => cord([[s * 0.37, -0.05, c * 0.37, 0.058], [s * 0.33, 0.45, c * 0.33, 0.052], [s * 0.29, 1.0, c * 0.29, 0.05]]), TAU / 8);
  const braces = round(4, (s, c, i) => { const s2 = Math.sin(((i + 1) / 4) * TAU + TAU / 8), c2 = Math.cos(((i + 1) / 4) * TAU + TAU / 8); return melt(0.01, bone([s * 0.35, 0.2, c * 0.35], [s2 * 0.31, 0.78, c2 * 0.31], 0.026, 0.026), bone([s2 * 0.35, 0.2, c2 * 0.35], [s * 0.31, 0.78, c * 0.31], 0.026, 0.026)); }, TAU / 8);
  const deck = push(slab([0, 1.02, 0], [0.42, 0.035, 0.42], 0.012), (x) => 0.012 * (1 - smooth(0.004, 0.014, Math.abs(x / 0.14 - Math.round(x / 0.14)) * 0.14)));
  const posts = round(8, (s, c, i) => { const k = i % 2 ? 0.55 : 0.4; return melt(0.01, bone([s * k, 1.0, c * k], [s * k, 1.24, c * k], 0.034, 0.03), ball([s * k, 1.27, c * k], 0.04)); });
  const rails = [-1, 1].flatMap((s) => [slab([s * 0.4, 1.16, 0], [0.018, 0.045, 0.38], 0.01), slab([0, 1.16, s * 0.4], [0.38, 0.045, 0.018], 0.01)]);
  return melt(0.012, push(melt(0.012, ...legs, ...braces), bark), deck, ...posts, ...rails, slab([0, 0.96, 0], [0.33, 0.045, 0.045], 0.012), slab([0, 0.96, 0], [0.045, 0.045, 0.33], 0.012), ring([0, 1.08, 0], 0.13, 0.03));
})();
/** The great crossbow. It turns about the origin and shoots toward +z. */
const bow: F = (() => {
  const stock = melt(0.02, slab([0, 0.12, 0.02], [0.055, 0.05, 0.42], 0.015), slab([0, 0.17, 0.02], [0.024, 0.02, 0.4], 0.008), egg([0, 0.1, -0.38], [0.07, 0.07, 0.1]), bone([0, -0.02, 0], [0, 0.12, 0], 0.075, 0.05), ring([0, 0.03, 0], 0.08, 0.02));
  const arms = [-1, 1].map((s) => cord([[0, 0.13, 0.34, 0.05], [s * 0.2, 0.135, 0.37, 0.042], [s * 0.4, 0.14, 0.28, 0.033], [s * 0.54, 0.14, 0.1, 0.022], [s * 0.6, 0.145, 0.09, 0.03]], 0.02));
  const string = [-1, 1].map((s) => bone([s * 0.56, 0.145, 0.1], [0, 0.185, -0.16], 0.008, 0.008));
  const wheel = [-1, 1].map((s) => melt(0.008, ring([s * 0.1, 0.09, -0.3], 0.075, 0.014, [1, 1], [0, 0, Math.PI / 2]), ball([s * 0.1, 0.09, -0.3], 0.024)));
  return melt(0.012, stock, ...arms, ...string, ...wheel);
})();
const dart: F = melt(0.01, bone([0, 0, -0.26], [0, 0, 0.3], 0.02, 0.02), (x, y, z) => { const k = Math.min(1, Math.max(0, (0.52 - z) / 0.2)); return Math.max((Math.abs(x) + Math.abs(y)) * 0.7 - 0.052 * k, 0.32 - z, z - 0.52); }, ...round(3, (s, c) => slab([s * 0.05, c * 0.05, -0.2], [0.006 + Math.abs(s) * 0.045, 0.006 + Math.abs(c) * 0.045, 0.07], 0.004)));

/** Three clawed legs that hold up a bowl of coals. */
const bowlRim = 0.44;
const brazier: F = (() => {
  const legs = round(3, (s, c) => cord([[s * 0.5, 0.0, c * 0.5, 0.05], [s * 0.42, 0.16, c * 0.42, 0.055], [s * 0.2, 0.52, c * 0.2, 0.045], [s * 0.3, 0.8, c * 0.3, 0.045], [s * 0.47, 1.06, c * 0.47, 0.04], [s * 0.52, 1.28, c * 0.52, 0.018]], 0.03));
  const claws = round(3, (s, c) => melt(0.015, ...[-0.35, 0, 0.35].map((o) => { const a = Math.atan2(s, c) + o; return cord([[s * 0.5, 0.05, c * 0.5, 0.035], [Math.sin(a) * 0.6, 0.05, Math.cos(a) * 0.6, 0.028], [Math.sin(a) * 0.68, -0.02, Math.cos(a) * 0.68, 0.01]]); })));
  const bowl = cut(0.01, egg([0, 0.98, 0], [bowlRim + 0.03, 0.34, bowlRim + 0.03]), plane([0, -1, 0], -0.98), egg([0, 1.0, 0], [bowlRim - 0.05, 0.27, bowlRim - 0.05]));
  const coals = both(0.02, chisel(egg([0, 0.86, 0], [0.4, 0.2, 0.4]), 0.12, 9, 7, 0.01), plane([0, 1, 0], 1.06));
  const teeth = round(12, (s, c) => bone([s * bowlRim, 0.98, c * bowlRim], [s * (bowlRim + 0.02), 1.07, c * (bowlRim + 0.02)], 0.03, 0.012));
  return melt(0.014, ...legs, ...claws, bowl, coals, ring([0, 0.98, 0], bowlRim, 0.035), ring([0, 0.5, 0], 0.2, 0.026), ...teeth, bone([0, 0.5, 0], [0, 0.68, 0], 0.03, 0.09), ball([0, 0.45, 0], 0.05));
})();
const hotCoals: F = (x, y, z) => (Math.hypot(x, z) < bowlRim - 0.075 && y > 0.85 ? 1 : 0);

/** A tall crook of frosted iron with a lantern hung from it. */
const crook: F = (() => {
  const post = push(cord([[0, 0.05, -0.1, 0.07], [0.02, 0.5, -0.13, 0.052], [-0.02, 1.0, -0.16, 0.046], [0.01, 1.4, -0.12, 0.04], [0, 1.62, 0.02, 0.034], [0, 1.6, 0.16, 0.028], [0, 1.48, 0.2, 0.02], [0, 1.44, 0.14, 0.016]], 0.03), (x, y, z) => 0.006 * Math.sin(Math.atan2(x, z + 0.12) * 3 + y * 26));
  const shards = [[0.24, 0.06, 0.42, 0.075], [-0.26, 0.1, 0.34, 0.065], [0.1, 0.28, 0.3, 0.06], [-0.12, -0.3, 0.5, 0.08], [0.28, -0.22, 0.28, 0.055], [-0.3, -0.12, 0.24, 0.05]].map(([x, z, h, r]) => (px: number, py: number, pz: number) => {
    const k = Math.max(0, Math.min(1, py / h)), qx = px - x * (1 + k * 0.3), qz = pz - z * (1 + k * 0.3), a = Math.atan2(qx, qz), w = TAU / 6, b = a - Math.round(a / w) * w;
    return Math.max(Math.hypot(qx, qz) * Math.cos(b) - r * (k > 0.65 ? (1 - k) / 0.35 : 1), py - h, -0.08 - py) * 0.8;
  });
  return melt(0.012, post, cord([[0, 1.2, -0.15, 0.025], [0.0, 1.32, 0.02, 0.018], [0, 1.52, 0.08, 0.022]], 0.02), ring([0, 1.38, 0.15], 0.035, 0.01, [1, 1], [Math.PI / 2, 0, 0]), ...shards);
})();
const frostHot: F = (x, y, z) => (y > 0.16 && y < 0.6 && Math.hypot(x, z + 0.12) > 0.12 ? 0.35 : 0);
/** The lantern, hung from its ring: it swings about the origin. */
const lantern: F = melt(0.01, ring([0, -0.03, 0], 0.035, 0.01, [1, 1], [Math.PI / 2, 0, 0]), both(0.01, (x, y, z) => { const k = Math.max(0, Math.min(1, (-0.06 - y) / 0.13)); return Math.max(Math.hypot(x, z) - 0.03 - 0.17 * k, y + 0.06, -0.19 - y) * 0.75; }, plane([0, -1, 0], 0.19)), ring([0, -0.19, 0], 0.19, 0.02), ring([0, -0.47, 0], 0.15, 0.02),
  ...round(6, (s, c) => cord([[s * 0.18, -0.19, c * 0.18, 0.013], [s * 0.2, -0.33, c * 0.2, 0.012], [s * 0.15, -0.47, c * 0.15, 0.013]])), egg([0, -0.5, 0], [0.15, 0.035, 0.15]), bone([0, -0.5, 0], [0, -0.6, 0], 0.02, 0.008));
const gem = (r: number, h: number, low: number): F => (x, y, z) => { const a = Math.atan2(x, z), w = TAU / 6, b = a - Math.round(a / w) * w, d = Math.hypot(x, z) * Math.cos(b), k = y > 0 ? 1 - y / h : 1 + y / low; return Math.max(d - r * Math.max(0, k), (d - r * 0.86)) * 0.7; };

/** A frame of beams with an axle across the top, for the arm that throws. */
const frame: F = (() => {
  const sides = [-1, 1].map((s) => melt(0.01, bone([s * 0.28, 0.14, 0.46], [s * 0.22, 1.02, 0.02], 0.048, 0.044), bone([s * 0.28, 0.14, -0.46], [s * 0.22, 1.02, -0.02], 0.048, 0.044), slab([s * 0.28, 0.13, 0], [0.045, 0.05, 0.58], 0.014), bone([s * 0.26, 0.45, 0.3], [s * 0.26, 0.45, -0.3], 0.032, 0.032), ball([s * 0.24, 1.03, 0], 0.075)));
  const wheels = [-1, 1].flatMap((s) => [-0.36, 0.36].map((z) => melt(0.008, ring([s * 0.38, 0.13, z], 0.12, 0.028, [1, 1], [0, 0, Math.PI / 2]), ball([s * 0.38, 0.13, z], 0.045), ...[0, 1, 2].map((i) => { const a = (i * Math.PI) / 3; return bone([s * 0.38, 0.13 + Math.cos(a) * 0.11, z + Math.sin(a) * 0.11], [s * 0.38, 0.13 - Math.cos(a) * 0.11, z - Math.sin(a) * 0.11], 0.016, 0.016); }))));
  return melt(0.01, push(melt(0.01, ...sides), bark), ...wheels, bone([-0.28, 1.03, 0], [0.28, 1.03, 0], 0.04, 0.04), slab([0, 0.14, 0.44], [0.28, 0.04, 0.045], 0.012), slab([0, 0.14, -0.44], [0.28, 0.04, 0.045], 0.012), slab([0, 0.14, 0], [0.28, 0.03, 0.05], 0.012), ...[[-0.1, 0.3], [0.09, 0.34], [0, 0.22]].map(([x, z], i) => chisel(ball([x, 0.24 + (i === 2 ? 0.1 : 0), z], 0.085), 0.07, 9, i + 3)));
})();
/** The arm, at rest: the cup is low behind (-z), the weight up in front. It turns about the axle. */
const arm: F = melt(0.014, push(bone([0, -0.0, 0.3], [0, 0, -0.78], 0.05, 0.03), bark), ring([0, 0, 0], 0.05, 0.026, [1, 1], [0, 0, Math.PI / 2]), cut(0.01, egg([0, 0.01, -0.86], [0.13, 0.09, 0.13]), egg([0, 0.07, -0.86], [0.1, 0.09, 0.1])), rocky(slab([0, -0.1, 0.36], [0.13, 0.15, 0.11], 0.02), 21, 0.09), ring([0, 0, 0.24], 0.055, 0.014, [1, 1], [Math.PI / 2, 0, 0]), ring([0, 0, -0.5], 0.042, 0.012, [1, 1], [Math.PI / 2, 0, 0]));

/** Dark stone claws round nothing at all: what is in the middle floats. */
const claws: F = (() => {
  const horns = round(4, (s, c) => { const t = (y: number, r: number, w: number): [number, number, number, number] => { const a = Math.atan2(s, c) + y * 0.95; return [Math.sin(a) * r, y, Math.cos(a) * r, w]; }; return cord([t(0.0, 0.36, 0.12), t(0.4, 0.27, 0.095), t(0.8, 0.22, 0.075), t(1.05, 0.25, 0.055), t(1.3, 0.27, 0.036), t(1.5, 0.2, 0.012)], 0.03); });
  return melt(0.02, chisel(melt(0.03, ...horns, shaft((y) => 0.26 - y * 0.12, 0, 0.85, 6)), 0.17, 9, 5, 0.006), ring([0, 0.2, 0], 0.34, 0.03), ring([0, 0.86, 0], 0.25, 0.026));
})();
/** Fire in the cracks of it. */
const veins: F = (x, y, z) => { const a = Math.atan2(x, z) - y * 0.95, v = Math.abs(Math.sin(a * 2 + Math.sin(y * 13) * 0.35)); return y > 0.18 && y < 1.15 && Math.hypot(x, z) < 0.31 ? 1 - smooth(0.03, 0.12, v) : 0; };
const halo: F = melt(0.006, ring([0, 0, 0], 0.27, 0.017), ...round(6, (s, c) => egg([s * 0.27, 0, c * 0.27], [0.03, 0.045, 0.03])));

/** A length of wall: boulders below, sharpened logs above, briars all over it. */
const bulwark: F = (() => {
  const logs = Array.from({ length: 9 }, (_, i) => { const x = -0.72 + i * 0.18, h = 0.78 + 0.07 * Math.sin(i * 2.3), z = 0.03 * Math.sin(i * 1.7); return melt(0.01, bone([x, 0.1, z], [x, h, z], 0.082, 0.078), bone([x, h, z], [x + 0.01, h + 0.17, z], 0.078, 0.012)); });
  const vine: [number, number, number, number][] = Array.from({ length: 13 }, (_, i) => { const x = -0.8 + i * 0.133; return [x, 0.42 + 0.2 * Math.sin(i * 1.15), 0.115 * Math.sign(Math.sin(i * 1.9) || 1) + 0.02, 0.026]; });
  const thorns = vine.slice(1, -1).map(([x, y, z], i) => bone([x, y, z], [x + 0.06 * Math.sin(i * 2), y + 0.09 * Math.cos(i * 1.7), z + Math.sign(z) * 0.1], 0.02, 0.003));
  return melt(0.012, push(melt(0.006, ...logs), bark), slab([0, 0.56, 0.0], [0.82, 0.03, 0.1], 0.012), cord(vine, 0.02), ...thorns);
})();

/** The boulders it is wedged between. */
const boulders: F = rocky(melt(0.03, ...Array.from({ length: 10 }, (_, i) => { const x = -0.76 + i * 0.17; return egg([x, 0.08 + 0.03 * Math.sin(i * 3.1), i % 2 ? 0.15 : -0.13], [0.13, 0.13 + 0.03 * Math.sin(i * 1.3), 0.12]); })), 17, 0.11);

/** What a tower is given each time it is made stronger: a gilded band with jewels, round its foot. */
const crest: F = melt(0.008, ring([0, 0, 0], 0.6, 0.026), ring([0, 0.045, 0], 0.585, 0.012), ...round(8, (s, c) => melt(0.008, egg([s * 0.61, 0.01, c * 0.61], [0.045, 0.06, 0.045]), bone([s * 0.62, 0.05, c * 0.62], [s * 0.6, 0.15, c * 0.6], 0.024, 0.004))));
const crestHot: F = (x, y, z) => { const a = (Math.atan2(x, z) / TAU) * 8, k = Math.abs(a - Math.round(a)) * TAU * 0.61 / 8; return Math.hypot(k, y - 0.01) < 0.034 && Math.hypot(x, z) > 0.625 ? 1 : 0; };

/** What each one waits on at the edge of the table: turned wood with a brass lip. */
const stand: F = melt(0.012, shaft((y) => 0.5 + 0.06 * smooth(0.12, 0.2, y), 0.0, 0.2), shaft((y) => 0.62 - 0.1 * smooth(0, 0.12, y), -0.02, 0.1), ring([0, 0.2, 0], 0.55, 0.026), ring([0, 0.1, 0], 0.53, 0.022), ...round(3, (s, c) => egg([s * 0.58, 0.0, c * 0.58], [0.08, 0.05, 0.08])));

const gallows: F = melt(0.012, slab([0, 0.05, 0], [0.42, 0.06, 0.2], 0.02), slab([0, 0.13, 0], [0.36, 0.03, 0.15], 0.012), ...[-1, 1].map((s) => cord([[s * 0.33, 0.1, 0, 0.045], [s * 0.35, 0.5, 0, 0.034], [s * 0.3, 0.86, 0, 0.034], [s * 0.12, 1.0, 0, 0.032], [0, 1.02, 0, 0.034]], 0.03)), ball([0, 1.07, 0], 0.045), ring([0, 0.97, 0], 0.03, 0.012, [1, 1], [Math.PI / 2, 0, 0]));
/** The bell itself: it swings about the origin. */
const bell: F = cut(0.006, melt(0.01, (x, y, z) => { const k = Math.min(1, Math.max(0, -y / 0.52)), r = 0.1 + 0.08 * smooth(0, 0.25, k) + 0.1 * k * k * k; return Math.max(Math.hypot(x, z) - r, y + 0.03, -0.52 - y) * 0.8; }, ball([0, -0.05, 0], 0.09), ring([0, -0.5, 0], 0.27, 0.022), ring([0, -0.38, 0], 0.205, 0.011), ring([0, -0.16, 0], 0.185, 0.011), ball([0, 0.02, 0], 0.034)),
  (x, y, z) => { const k = Math.min(1, Math.max(0, -y / 0.52)), r = 0.06 + 0.08 * smooth(0, 0.25, k) + 0.1 * k * k * k; return Math.max(Math.hypot(x, z) - r, y + 0.12, -0.6 - y) * 0.8; });
const clapper: F = melt(0.01, bone([0, -0.05, 0], [0, -0.46, 0], 0.014, 0.014), ball([0, -0.49, 0], 0.055));

const lo: V = [-0.95, -0.15, -0.95], hi: V = [0.95, 1.75, 0.95];
export const OUTPOST: Record<string, Clay> = {
  'tt.perch': () => ({ f: perch, tris: 2300, cells: 124, lo, hi, crease: 32 }),
  'tt.bow': () => ({ f: bow, tris: 1100, cells: 120, lo: [-0.75, -0.15, -0.6], hi: [0.75, 0.35, 0.6], crease: 34 }),
  'tt.dart': () => ({ f: dart, tris: 260, cells: 90, lo: [-0.15, -0.15, -0.35], hi: [0.15, 0.15, 0.6], crease: 30 }),
  'tt.brazier': () => ({ f: brazier, hot: hotCoals, tris: 2300, cells: 124, lo, hi, crease: 34 }),
  'tt.crook': () => ({ f: crook, hot: frostHot, tris: 1900, cells: 128, lo, hi, crease: 32 }),
  'tt.lantern': () => ({ f: lantern, tris: 900, cells: 100, lo: [-0.3, -0.7, -0.3], hi: [0.3, 0.1, 0.3], crease: 34 }),
  'tt.gem': () => ({ f: gem(0.12, 0.24, 0.16), tris: 60, cells: 44, lo: [-0.2, -0.25, -0.2], hi: [0.2, 0.3, 0.2], crease: 12 }),
  'tt.frame': () => ({ f: frame, tris: 2100, cells: 124, lo, hi, crease: 34 }),
  'tt.arm': () => ({ f: arm, tris: 700, cells: 116, lo: [-0.3, -0.35, -1.1], hi: [0.3, 0.3, 0.6], crease: 34 }),
  'tt.claws': () => ({ f: claws, hot: veins, tris: 1900, cells: 124, lo, hi, crease: 28 }),
  'tt.halo': () => ({ f: halo, tris: 420, cells: 84, lo: [-0.35, -0.1, -0.35], hi: [0.35, 0.1, 0.35], crease: 40 }),
  'tt.bulwark': () => ({ f: bulwark, tris: 2300, cells: 136, lo: [-1.0, -0.15, -0.4], hi: [1.0, 1.15, 0.4], crease: 34 }),
  'tt.boulders': () => ({ f: boulders, tris: 700, cells: 110, lo: [-1.0, -0.15, -0.4], hi: [1.0, 0.4, 0.4], crease: 26 }),
  'tt.foot': () => ({ f: footing(0.5, 0.13), tris: 420, cells: 100, lo: [-0.65, -0.15, -0.65], hi: [0.65, 0.25, 0.65], crease: 26 }),
  'tt.crest': () => ({ f: crest, hot: crestHot, tris: 900, cells: 116, lo: [-0.75, -0.1, -0.75], hi: [0.75, 0.2, 0.75], crease: 36 }),
  'tt.stand': () => ({ f: stand, tris: 620, cells: 90, lo: [-0.75, -0.1, -0.75], hi: [0.75, 0.3, 0.75], crease: 34 }),
  'tt.gallows': () => ({ f: gallows, tris: 520, cells: 90, lo: [-0.5, -0.1, -0.3], hi: [0.5, 1.2, 0.3], crease: 34 }),
  'tt.bell': () => ({ f: bell, tris: 620, cells: 84, lo: [-0.35, -0.6, -0.35], hi: [0.35, 0.1, 0.35], crease: 36 }),
  'tt.clapper': () => ({ f: clapper, tris: 90, cells: 60, lo: [-0.1, -0.6, -0.1], hi: [0.1, 0.0, 0.1], crease: 40 }),
};
