/** The city's traffic and the people on its pavements. Cars are life size in metres, nose toward +z, wheels on the ground at y = 0. */
import { ball, bone, both, cut, egg, melt, mir, plane, push, slab, smooth, type F } from './clay.ts';
import type { Shape } from './sculpt.ts';

/** A drum lying across the car. */
const drum = (x: number, y: number, z: number, r: number, half: number): F => (px, py, pz) => Math.max(Math.hypot(py - y, pz - z) - r, Math.abs(px - x) - half);
const AXLES = [1.4, -1.38];
/** The part with windows in it: it narrows as it goes up, the screen leans back and the rear one leans forward. */
const cabin = (fat = 0): F => (x, y, z) => { const up = y - 0.86; return Math.max(Math.abs(x) - (0.83 - up * 0.36) - fat, z - (0.92 - up * 1.25) - fat, -z - (1.5 - up * 0.72) - fat, y - 1.44 - fat, 0.7 - y) * 0.82; };
const roofed: F = (x, y, z) => { const d = cabin(-0.06)(x, y, z); return d - 0.06; };
const belly = melt(0.1, slab([0, 0.56, 0], [0.9, 0.28, 2.24], 0.17), slab([0, 0.74, 1.35], [0.8, 0.14, 0.86], 0.12), slab([0, 0.8, -1.75], [0.8, 0.13, 0.5], 0.12));
const arches = AXLES.map((z) => mir(drum(0.86, 0.34, z, 0.42, 0.26)));
const shell = cut(0.02, melt(0.03, belly, roofed), ...arches, plane([0, 1, 0], 0.24));
const seams: F = (x, y, z) => 0.012 * Math.max(...[0.62, -0.42].map((s) => smooth(0.022, 0, Math.abs(z - s)))) * smooth(0.95, 0.88, y) * smooth(0.3, 0.36, y) * smooth(0.6, 0.8, Math.abs(x));
const heads = mir(egg([0.62, 0.68, 2.2], [0.17, 0.075, 0.1])), tails = mir(slab([0.62, 0.72, -2.22], [0.2, 0.06, 0.05], 0.02));

const wheel = (x: number, z: number, y = 0.34, r = 0.34): F => cut(0.012, drum(x, y, z, r, 0.12), (px, py, pz) => Math.max(Math.hypot(py - y, pz - z) - r * 0.64, Math.abs(px) < x ? 1 : -(Math.abs(px) - x - 0.06)));
const wheels = (zs: number[], x: number, y = 0.34, r = 0.34) => melt(0, ...zs.map((z) => mir(wheel(x, z, y, r))));

/** A long box on wheels. */
const bus = cut(0.02, slab([0, 1.62, 0], [1.26, 1.36, 5.6], 0.2), ...[3.7, -3.3].map((z) => mir(drum(1.1, 0.48, z, 0.58, 0.3))));
const panes: F = (x, y, z) => { // rows of windows with posts between them, and the wide one at the front
  const k = Math.abs(((z / 1.5) % 1 + 1) % 1 - 0.5) * 1.5;
  return Math.min(Math.max(Math.abs(y - 2.02) - 0.5, k - 0.68, Math.abs(z) - 5.05), Math.max(Math.abs(y - 1.86) - 0.68, -(z - 5.3), Math.abs(x) - 1.12));
};

const lo = [-1.2, -0.1, -2.5] as [number, number, number], hi = [1.2, 1.7, 2.5] as [number, number, number], blo = [-1.6, 0, -6] as [number, number, number], bhi = [1.6, 3.2, 6] as [number, number, number];
const limb = (f: F, tris: number, cells = 44): Shape => ({ f, tris, cells, crease: 65, lo: [-0.5, -0.05, -0.5], hi: [0.5, 1.9, 0.5] });

export const CITY: Record<string, () => Shape> = {
  // paint, with the headlights in it
  'car.shell': () => ({ f: push(melt(0.004, shell, heads), seams), hot: (x, y, z) => smooth(0.012, -0.004, heads(x, y, z)), tris: 1100, cells: 150, crease: 34, lo, hi }),
  // glass, let into the cabin
  'car.glass': () => ({
    f: both(0.004, (x, y, z) => roofed(x, y, z) - 0.012, plane([0, 1, 0], 1.36), plane([0, -1, 0], -0.94), cut(0, () => -1, mir(bone([0.9, 0.8, -0.1], [0.55, 1.6, -0.1], 0.045, 0.045)), mir(bone([0.92, 0.7, 1.02], [0.52, 1.6, 0.0], 0.05, 0.05)), mir(bone([0.92, 0.7, -1.42], [0.52, 1.6, -0.9], 0.07, 0.07)))),
    tris: 420, cells: 130, crease: 30, lo, hi,
  }),
  // everything black: tyres, bumpers, grille; and the tail lights
  'car.under': () => ({ f: melt(0.004, wheels(AXLES, 0.8), slab([0, 0.36, 0], [0.78, 0.12, 1.02], 0.04), slab([0, 0.42, 2.2], [0.78, 0.1, 0.1], 0.05), slab([0, 0.42, -2.2], [0.78, 0.1, 0.1], 0.05), tails), hot: (x, y, z) => smooth(0.012, -0.004, tails(x, y, z)), tris: 900, cells: 130, crease: 34, lo, hi }),
  'bus.shell': () => ({ f: melt(0.006, bus, mir(egg([0.95, 0.78, 5.58], [0.18, 0.11, 0.08]))), hot: (x, y, z) => smooth(0.014, -0.004, mir(egg([0.95, 0.78, 5.58], [0.18, 0.11, 0.08]))(x, y, z)), tris: 700, cells: 150, crease: 34, lo: blo, hi: bhi }),
  'bus.glass': () => ({ f: both(0.004, (x, y, z) => slab([0, 1.62, 0], [1.26, 1.36, 5.6], 0.2)(x, y, z) - 0.014, panes, cut(0, () => -1, (x, y, z) => Math.max(Math.abs(x) - 1.18, Math.abs(z) - 5.5))), tris: 700, cells: 170, crease: 30, lo: blo, hi: bhi }),
  'bus.under': () => ({ f: melt(0.004, wheels([3.7, -3.3], 1.06, 0.48, 0.48), slab([0, 0.42, 0], [1.1, 0.12, 2.6], 0.04), mir(slab([1, 0.9, -5.6], [0.14, 0.12, 0.05], 0.02))), hot: (x, y, z) => smooth(0.014, -0.004, mir(slab([1, 0.9, -5.6], [0.14, 0.12, 0.05], 0.02))(x, y, z)), tris: 700, cells: 150, crease: 34, lo: blo, hi: bhi }),

  // people seen in passing. Each part sits where it is on a person 1.72 m tall, standing with their arms down
  'ped.jacket': () => limb(melt(0.05, egg([0, 1.3, 0], [0.2, 0.17, 0.125]), egg([0, 1.05, 0.005], [0.165, 0.22, 0.12]), mir(ball([0.17, 1.4, -0.005], 0.065)), bone([0, 1.42, -0.005], [0, 1.5, 0], 0.075, 0.055)), 170),
  'ped.coat': () => limb(melt(0.05, egg([0, 1.29, 0], [0.18, 0.17, 0.12]), bone([0, 1.12, 0], [0, 0.72, 0], 0.125, 0.19), mir(ball([0.155, 1.39, -0.005], 0.06)), bone([0, 1.42, -0.005], [0, 1.5, 0], 0.07, 0.05)), 190),
  'ped.arm': () => limb(melt(0.01, bone([0.225, 1.38, -0.005], [0.255, 1.12, -0.005], 0.055, 0.045), bone([0.255, 1.12, -0.005], [0.26, 0.89, 0.03], 0.045, 0.036)), 64),
  'ped.hand': () => limb(egg([0.262, 0.835, 0.038], [0.024, 0.062, 0.036]), 26, 26),
  'ped.leg': () => limb(melt(0.02, bone([0.085, 0.93, 0], [0.095, 0.5, 0.005], 0.09, 0.062), bone([0.095, 0.5, 0.005], [0.1, 0.1, -0.01], 0.06, 0.042)), 72),
  'ped.shoe': () => limb(both(0.004, egg([0.102, 0.05, 0.05], [0.047, 0.066, 0.135]), plane([0, -1, 0], 0)), 40, 30),
  'ped.head': () => limb(melt(0.016, egg([0, 1.63, 0.005], [0.077, 0.112, 0.094]), bone([0, 1.46, -0.01], [0, 1.58, -0.005], 0.05, 0.05), egg([0, 1.615, 0.1], [0.013, 0.022, 0.018])), 170, 50),
  'ped.short': () => limb(both(0.01, egg([0, 1.652, -0.012], [0.09, 0.105, 0.108]), (x, y, z) => -(y - 1.655 - 0.9 * Math.min(0, z - 0.03) - 0.05 * smooth(0.02, 0.07, z))), 90, 44),
  'ped.long': () => limb(both(0.012, melt(0.03, egg([0, 1.652, -0.012], [0.095, 0.108, 0.112]), bone([0, 1.6, -0.05], [0, 1.43, -0.06], 0.085, 0.06)), (x, y, z) => -(y - 1.66 - 4 * Math.min(0, z - 0.03) - 0.05 * smooth(0.02, 0.07, z))), 120, 48),
  'ped.bag': () => limb(slab([0.275, 0.62, 0.035], [0.035, 0.13, 0.18], 0.02), 40, 30),
};
