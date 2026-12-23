/**
 * What a wizard wears (see src/wardrobe.ts): robe, hood, sleeves and four kinds
 * of shoulders. Life size, in metres, standing at the middle and facing +z.
 * Every trim is a piece of its own, so that it can have a colour of its own.
 */
import { both, bone, cord, cut, egg, folds, melt, mir, mix, plane, push, ring, smooth, turned, type F, type V } from './clay.ts';
import type { Shape } from './sculpt.ts';

/** How wide and how deep the body is at this height: hem, hips, belt, chest, shoulders. */
const BODY: [number, number, number][] = [[0, 0.37, 0.35], [0.3, 0.29, 0.265], [0.62, 0.235, 0.205], [0.9, 0.195, 0.16], [1.04, 0.165, 0.125], [1.16, 0.18, 0.13], [1.3, 0.2, 0.135], [1.4, 0.175, 0.115], [1.47, 0.09, 0.085], [1.56, 0.06, 0.07]];
const girth = (y: number): [number, number] => {
  let i = 0;
  while (i < BODY.length - 2 && y > BODY[i + 1][0]) i++;
  const a = BODY[i], b = BODY[i + 1], k = smooth(a[0], b[0], y);
  return [mix(a[1], b[1], k), mix(a[2], b[2], k)];
};
/** The cloth of the robe, `out` metres off the body. */
const around = (out: number): F => (x, y, z) => { const [w, d] = girth(y), q = Math.hypot(x / (w + out), z / (d + out)); return (q - 1) * Math.min(w, d) * 0.8; };
const between = (f: F, y0: number, y1: number, k = 0.01): F => both(k, f, plane([0, 1, 0], y1), plane([0, -1, 0], -y0));
const pleats = folds(13, 0.02, 0.98, 0.1, 1);
/** The cloth pulls in under the belt and hangs from it. */
const gathers: F = (x, y, z) => { const a = Math.atan2(x, z); return 0.006 * Math.sin(a * 26) * smooth(0.13, 0.02, Math.abs(y - 1.03)); };
const cloth = (out: number): F => push(push(around(out), pleats), gathers);

const robe = between(melt(0.03, cloth(0), mir(egg([0.19, 1.36, 0], [0.085, 0.085, 0.085]))), 0.015, 1.52, 0.02);
/** Two bands down the front and one round the hem. */
const stole: F = (() => {
  const inside = cloth(0.007), body: F = (x, y, z) => Math.abs(inside(x, y, z)) - 0.008, band: F = (x, y, z) => Math.max(Math.abs(Math.abs(x) - 0.035 - 0.055 * smooth(1.0, 0.1, y) - 0.02 * smooth(1.15, 1.4, y)) - 0.019, -z);
  const hem = both(0.004, body, (_x, y) => Math.abs(y - 0.06) - 0.026), front = between(both(0.004, body, band), 0.03, 1.4);
  return melt(0.004, hem, front);
})();
const belt: F = (() => {
  const strap = both(0.006, (x, y, z) => Math.abs(around(0.012)(x, y, z)) - 0.012, (_x, y) => Math.abs(y - 1.035) - 0.026), knot = melt(0.012, ring([0, 1.035, 0.155], 0.034, 0.009, [1, 1], [Math.PI / 2, 0, 0]), egg([0, 1.035, 0.152], [0.02, 0.02, 0.014]));
  // its end hangs down, and there is a pouch at the hip
  const tail = both(0.004, (x, y, z) => Math.abs(cloth(0.018)(x, y, z)) - 0.007, (x, y, z) => Math.max(-z, Math.abs(x - 0.03 - (1 - y) * 0.03) - 0.018, y - 1.03, 0.72 - y)), pouch = melt(0.012, egg([0.165, 0.93, 0.085], [0.052, 0.062, 0.042], [0, 0.9, 0]), egg([0.168, 0.968, 0.088], [0.055, 0.032, 0.046], [0, 0.9, 0]));
  return melt(0.006, strap, knot, tail, pouch);
})();
/** A hood, up, with nothing to see in it but the dark. */
const hood: F = (() => {
  const head = melt(0.05, egg([0, 1.665, -0.018], [0.128, 0.152, 0.148]), egg([0, 1.74, -0.09], [0.07, 0.085, 0.09], [0.5, 0, 0]), bone([0, 1.76, -0.12], [0, 1.69, -0.2], 0.05, 0.018), bone([0, 1.52, -0.01], [0, 1.6, -0.01], 0.125, 0.12));
  const soft = push(head, (x, y, z) => 0.006 * Math.sin(y * 48 + Math.abs(x) * 34 + z * 22) * smooth(1.72, 1.5, y));
  // the opening: an arch, its rim rolled back
  const mouth = melt(0.02, egg([0, 1.655, 0.115], [0.083, 0.118, 0.13]), egg([0, 1.56, 0.12], [0.06, 0.06, 0.1]));
  return cut(0.014, between(soft, 1.44, 2), mouth);
})();
const hoodRim: F = both(0.004, (x, y, z) => Math.abs(melt(0.02, egg([0, 1.655, 0.115], [0.083, 0.118, 0.13]), egg([0, 1.56, 0.12], [0.06, 0.06, 0.1]))(x, y, z)) - 0.009, (x, y, z) => egg([0, 1.665, -0.018], [0.138, 0.164, 0.158])(x, y, z), (_x, _y, z) => 0.06 - z, (_x, y) => 1.5 - y);
const shade: F = egg([0, 1.635, 0.005], [0.092, 0.122, 0.09]);
const eyes: F = mir(egg([0.031, 1.655, 0.088], [0.0135, 0.0065, 0.008], [0, 0.25, -0.18]));

// ------------------------------------------------------------------ shoulders
const drape = (y0: number, y1: number, r0: number, r1: number, n: number): F => (x, y, z) => { const k = (y1 - y) / (y1 - y0), a = Math.atan2(x, z), r = mix(r1, r0, Math.sqrt(Math.max(0, k))) + 0.009 * Math.sin(a * n) * k; return Math.max(Math.hypot(x, z * 1.42) - r, y - y1, y0 - y) * 0.7; };
const cowl = melt(0.03, drape(1.27, 1.5, 0.265, 0.09, 15), ring([0, 1.485, 0.01], 0.108, 0.034, [1, 0.95], [0.18, 0, 0]), ring([0, 1.455, 0.012], 0.128, 0.03, [1, 0.92], [0.24, 0, 0]));
const cowlTrim: F = melt(0.005, both(0.003, (x, y, z) => Math.abs(drape(1.2, 1.5, 0.275, 0.09, 15)(x, y, z)) - 0.012, (_x, y) => Math.abs(y - 1.285) - 0.013), turned(melt(0.005, egg([0, 0, 0], [0.026, 0.032, 0.014]), ring([0, 0, 0], 0.031, 0.007, [1, 1.15], [Math.PI / 2, 0, 0])), [0, 1.385, 0.128], [-0.45, 0, 0]));
/** Plates lapped over each other, like the back of a beetle. */
const pauldron: F = mir(melt(0.008, ...[0, 1, 2].map((i): F => { const c: V = [0.205 + i * 0.034, 1.405 - i * 0.045, 0], r = 0.1 - i * 0.008, s = egg(c, [r, r * 0.92, r * 1.12], [0, 0, -0.5]); return both(0.006, (x, y, z) => Math.abs(s(x, y, z)) - 0.008, (x, y) => (c[1] - 0.028 - y) * 0.86 + (x - c[0]) * -0.5 ); }), cord([[0.2, 1.49, 0.0, 0.016], [0.235, 1.53, 0, 0.014], [0.285, 1.545, 0, 0.004]], 0.02)));
const gorget: F = melt(0.01, both(0.006, (x, y, z) => Math.abs(drape(1.3, 1.52, 0.2, 0.095, 0)(x, y, z)) - 0.008, (_x, y) => 1.34 - y), ring([0, 1.515, 0], 0.092, 0.012, [1, 0.8]), both(0.004, (x, y, z) => Math.abs(around(0.02)(x, y, z)) - 0.012, (x, y, z) => Math.max(Math.abs(x) - 0.13 + (1.38 - y) * 0.55, y - 1.4, 1.14 - y, -z)));
const plateTrim: F = mir(melt(0.004, ...[0, 1, 2].map((i): F => { const c: V = [0.205 + i * 0.034, 1.405 - i * 0.045, 0], r = 0.104 - i * 0.008, s = egg(c, [r, r * 0.92, r * 1.12], [0, 0, -0.5]); return both(0.003, (x, y, z) => Math.abs(s(x, y, z)) - 0.008, (x, y) => Math.abs((c[1] - 0.022 - y) * 0.86 + (x - c[0]) * -0.5) - 0.008); }), egg([0, 1.3, 0.158], [0.03, 0.038, 0.014])));
/** Feathers in three rows, from the collar out. */
const feathers: F = (() => {
  const all: F[] = [];
  [[15, 0.115, 1.475, 0.15, 0.55], [17, 0.165, 1.44, 0.17, 0.85], [19, 0.205, 1.395, 0.19, 1.15]].forEach(([n, r, y, l, tilt], row) => { for (let i = 0; i < n; i++) { const a = ((i + row * 0.5) / n) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), k = 0.68 + 0.32 * s * s; const leaf: F = (u, v, w) => { const q = Math.max(0, Math.min(1, v / l)), wide = 0.034 * Math.sin(Math.PI * Math.min(1, 0.2 + q * 0.8)) ** 0.7; return Math.max(Math.abs(w - 0.02 * q * q) - 0.0055 - 0.004 * (1 - Math.abs(u) / 0.04), Math.abs(u) - wide, -v, v - l) * 0.75; }; all.push(turned(leaf, [s * r, y, c * r * k * 0.8], [Math.PI - (Math.PI / 2 - tilt) * 1.0, a, 0])); } });
  return all.length ? ((x, y, z) => { let d = Infinity; for (const f of all) d = Math.min(d, f(x, y, z)); return d; }) as F : all[0];
})();
const plume: F = melt(0.01, ring([0, 1.492, 0], 0.1, 0.017, [1, 0.85]), mir(cord([[0.05, 1.47, 0.085, 0.009], [0.02, 1.4, 0.135, 0.008], [0, 1.37, 0.146, 0.008]], 0.01)), egg([0, 1.35, 0.15], [0.022, 0.03, 0.012]));
/** Crystals that have grown out of it. */
const shard = (at: V, rot: V, l: number, r: number): F => turned((x, y, z) => { const q = Math.max(Math.abs(x), Math.abs(x * 0.5 + z * 0.866), Math.abs(x * 0.5 - z * 0.866)), t = r * (y > l * 0.6 ? Math.max(0, 1 - (y - l * 0.6) / (l * 0.4)) : 0.8 + 0.2 * (y / (l * 0.6))); return Math.max(q - t, -y - 0.03, y - l) * 0.7; }, at, rot);
const shards: F = mir(melt(0, shard([0.17, 1.42, 0.0], [0, 0, -0.75], 0.21, 0.03), shard([0.2, 1.4, 0.045], [0.55, 0, -0.95], 0.15, 0.024), shard([0.195, 1.4, -0.05], [-0.6, 0, -0.8], 0.17, 0.026), shard([0.13, 1.44, -0.05], [-0.35, 0, -0.3], 0.18, 0.024), shard([0.225, 1.365, -0.005], [0.05, 0, -1.35], 0.12, 0.02), shard([0.12, 1.445, 0.04], [0.4, 0, -0.4], 0.11, 0.018)));

// ------------------------------------------------------------------ sleeves. The arm lies along +z, from the wrist (0) to the elbow (0.27)
const flare = (z: number) => 0.056 + 0.05 * (1 - smooth(0, 0.16, z)) ** 1.6;
const bell = (out: number): F => (x, y, z) => { const a = Math.atan2(x, y), k = 1 - smooth(0, 0.2, z), low = Math.max(0, -Math.cos(a)); return (Math.hypot(x, y + 0.03 * k) - flare(z) * (1 + 0.35 * low * k) - out - 0.005 * Math.sin(a * 9 + z * 20) * (0.3 + k) - 0.004 * Math.sin(z * 90 + Math.sin(a * 2)) * smooth(0.1, 0.2, z)) * 0.75; };
/** The open end hangs lower than it rises. */
const lipAt = (x: number, y: number) => 0.035 * Math.max(-1, Math.min(1, y / 0.1));
const sleeve: F = cut(0.006, both(0.02, bell(0), (x, y, z) => lipAt(x, y) - z, (_x, _y, z) => z - 0.3), (x, y, z) => Math.max(bell(-0.009)(x, y, z), z - 0.2));
const sleeveTrim: F = melt(0.003, both(0.003, (x, y, z) => Math.abs(bell(0.004)(x, y, z)) - 0.008, (x, y, z) => Math.abs(z - lipAt(x, y) - 0.012) - 0.013), both(0.003, (x, y, z) => Math.abs(bell(0.003)(x, y, z)) - 0.005, (x, y, z) => Math.abs(z - lipAt(x, y) - 0.043) - 0.004));
/** From the shoulder (0, 0, 0) down to the elbow along +z. */
const upper: F = push(bone([0, 0, 0], [0, 0, 0.28], 0.078, 0.063), (x, y, z) => 0.005 * Math.sin(z * 70 + Math.sin(Math.atan2(x, y) * 2) * 1.4) + 0.003 * Math.sin(Math.atan2(x, y) * 7));

const body = { lo: [-0.55, -0.05, -0.55] as V, hi: [0.55, 1.65, 0.55] as V }, top = { lo: [-0.5, 1.0, -0.4] as V, hi: [0.5, 1.75, 0.4] as V }, head = { lo: [-0.25, 1.35, -0.35] as V, hi: [0.25, 1.95, 0.3] as V }, arm = { lo: [-0.2, -0.25, -0.12] as V, hi: [0.2, 0.2, 0.42] as V };
export const WEAR: Record<string, () => Shape> = {
  'wr.robe': () => ({ f: robe, tris: 3000, cells: 190, crease: 60, ...body }),
  'wr.stole': () => ({ f: stole, tris: 2200, cells: 230, crease: 40, ...body }),
  'wr.belt': () => ({ f: belt, tris: 1100, cells: 130, crease: 40, lo: [-0.4, 0.6, -0.4], hi: [0.4, 1.2, 0.4] }),
  'wr.hood': () => ({ f: hood, tris: 1500, cells: 110, crease: 50, ...head }),
  'wr.rim': () => ({ f: hoodRim, tris: 500, cells: 120, crease: 40, ...head }),
  'wr.shade': () => ({ f: shade, tris: 160, cells: 40, crease: 60, ...head }),
  'wr.eyes': () => ({ f: eyes, tris: 120, cells: 70, crease: 60, ...head }),
  'wr.cowl': () => ({ f: cowl, tris: 1500, cells: 120, crease: 55, ...top }),
  'wr.cowltrim': () => ({ f: cowlTrim, tris: 1000, cells: 150, crease: 40, ...top }),
  'wr.plates': () => ({ f: melt(0.004, pauldron, gorget), tris: 2200, cells: 170, crease: 34, ...top }),
  'wr.platetrim': () => ({ f: plateTrim, tris: 1100, cells: 170, crease: 34, ...top }),
  'wr.feathers': () => ({ f: feathers, tris: 4200, cells: 190, crease: 38, ...top }),
  'wr.plume': () => ({ f: plume, tris: 500, cells: 110, crease: 40, ...top }),
  'wr.shards': () => ({ f: shards, tris: 700, cells: 170, crease: 20, ...top }),
  'wr.sleeve': () => ({ f: sleeve, tris: 1300, cells: 130, crease: 55, ...arm }),
  'wr.cuff': () => ({ f: sleeveTrim, tris: 900, cells: 150, crease: 40, ...arm }),
  'wr.upper': () => ({ f: upper, tris: 420, cells: 70, crease: 60, ...arm }),
};

