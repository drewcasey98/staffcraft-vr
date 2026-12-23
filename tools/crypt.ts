/** The halls under the chapel and what stands in them (see src/crypt.ts), in metres. Rooms are sculpted as the hollow they are: seen from the inside, open where one meets the next. */
import { ball, bone, both, chisel, cord, cut, egg, folds, hash, melt, melt2, mir, noise, plane, push, ring, seams, slab, smooth, type F, type V } from './clay.ts';
import { gothic } from './tower.ts';
import type { Shape } from './sculpt.ts';

type Clay = () => Shape;
type Flat = (x: number, y: number) => number;

// ---------------------------------------------------------------- built rooms

const DOOR = gothic(1.4, -1, 2.4, 3.75), dz = 11;
/** Half a round moulding that follows an opening, standing on the wall at `z`. */
const roll = (g: Flat, out: number, r: number): F => (x, y, z) => Math.hypot(g(x, y) - out, z) - r;

/** The stair hall: a low vault in three bays, and the steps up to the daylight behind you. Forward is -z. */
const hall: F = (() => {
  const nave = gothic(3.9, -1, 2.5, 5.5), well = gothic(1.5, -9, 2.3, 3.6);
  const steps: F = (x, y, z) => { const n = Math.max(0, Math.floor((z - 1.2) / 0.34) + 1); return Math.max(y - n * 0.2, 0.9 - z) * 0.7; };
  const rise = (z: number) => Math.max(0, (z - 1.2) * (0.2 / 0.34));
  const air: F = (x, y, z) => {
    const room = Math.max(nave(x, y), z - 0.6, -z - 9.6), stair = Math.max(well(x, y - rise(z)) * 0.86, z - 9, -0.2 - z), door = Math.max(DOOR(x, y), z + 9, -z - dz - 1);
    // blind arches along the walls, to break them up
    const k = Math.abs(((z + 4.5 + 48) % 3) - 1.5), blind = Math.max(gothic(0.95, 0.5, 1.5, 2.35)(k, y), Math.abs(x) - 4.22, 3.6 - Math.abs(x));
    return Math.min(room, stair, door, Math.max(blind, z - 0.2, -z - 9.2));
  };
  const ribs = [0, 1, 2, 3].map((i): F => { const z0 = -i * 3 + 0.0 - 0.1; return (x, y, z) => Math.hypot(nave(x, y) + 0.02, z - z0) - 0.17; });
  const feet = [0, 1, 2, 3].map((i): F => mir(melt(0.05, slab([3.82, 0.2, -i * 3 - 0.1], [0.24, 0.24, 0.26], 0.04), slab([3.84, 0.5, -i * 3 - 0.1], [0.19, 0.08, 0.21], 0.05), slab([3.8, 2.5, -i * 3 - 0.1], [0.24, 0.13, 0.26], 0.05))));
  return melt(0.03, (x, y, z) => -air(x, y, z), both(0, steps, plane([0, 0, 1], 9.2)), ...ribs, ...feet, (x, y, z) => roll(DOOR, 0.22, 0.13)(x, y, z + 9.6), (x, y, z) => roll(DOOR, 0.5, 0.08)(x, y, z + 9.62), (x, y, z) => roll((a, b) => well(a, b), 0.18, 0.12)(x, y, z - 0.6));
})();

const BAY = 3.25, NAVE = gothic(3.9, -1, 4.4, 8.3), AISLE = gothic(1.95, -1, 2.7, 4.9), ARCADE = gothic(2.3, -1, 3.1, 5.15), TOMB = gothic(1.45, 0.02, 1.5, 2.55), HIGH = gothic(1.15, 5.75, 6.2, 7.2);
/** The hollow of the long gallery, as far as x and y go. */
const long: Flat = (x, y) => { x = Math.abs(x); return Math.min(NAVE(x, y), AISLE(x - 6.75, y)); };
/** One bay of it. The next begins where this one ends. */
const bay: F = (() => {
  const air: F = (x, y, z) => { x = Math.abs(x); return Math.min(NAVE(x, y), AISLE(x - 6.75, y), Math.max(ARCADE(z, y), 3.5 - x, x - 5.4), Math.max(TOMB(z, y), 8.2 - x, x - 9.45), Math.max(HIGH(z, y), x - 3.75, 1.5 - x)); };
  const at = (f: F, z: number): F => (x, y, zz) => f(Math.abs(x), y, zz - z);
  // four shafts on every pier, on a base and under a capital; from the inner one a rib goes over the vault
  const pier: F = melt(0.06, ...[[3.86, 0], [4.96, 0], [4.4, 0.98], [4.4, -0.98]].map(([x, z]) => bone([x, 0, z], [x, 3.2, z], 0.2, 0.19)),
    slab([4.4, 0.16, 0], [0.78, 0.2, 1.16], 0.05), slab([4.4, 0.45, 0], [0.7, 0.09, 1.08], 0.07), slab([4.4, 3.14, 0], [0.76, 0.14, 1.12], 0.06), slab([4.4, 2.92, 0], [0.68, 0.06, 1.04], 0.05),
    bone([3.84, 3.2, 0], [3.84, 4.5, 0], 0.19, 0.19), slab([3.84, 4.45, 0], [0.26, 0.12, 0.26], 0.05));
  const rib: F = (x, y, z) => Math.hypot(NAVE(x, y) + 0.02, z) - 0.2 + (y < 4.3 ? 9 : 0), low: F = (x, y, z) => Math.hypot(AISLE(x - 6.75, y) + 0.02, z) - 0.15;
  return melt(0.03, (x, y, z) => -air(x, y, z), at(pier, BAY), at(pier, -BAY), at(rib, BAY), at(rib, -BAY), at(low, BAY), at(low, -BAY),
    (x, y) => Math.hypot(x, y - 8.26) - 0.15, at(slab([3.86, 5.45, 0], [0.13, 0.09, 4], 0.04), 0),
    (x, y, z) => Math.hypot(ARCADE(z, y) - 0.1, Math.abs(x) - 3.86) - 0.11, (x, y, z) => Math.hypot(TOMB(z, y) - 0.14, Math.abs(x) - 8.68) - 0.1);
})();
/** The wall at the end of the gallery, with the way through it. The gallery is to the front (-z is the door). */
const end: F = (() => {
  const air: F = (x, y, z) => Math.min(Math.max(long(x, y), 0.55 - z), Math.max(DOOR(x, y), z - 1.4));
  const rose: F = (x, y, z) => { const d = Math.hypot(x, y - 6.05), a = Math.atan2(x, y - 6.05); return Math.min(Math.hypot(d - 1.05, z - 0.55) - 0.11, Math.hypot(d - 0.32, z - 0.55) - 0.08, Math.max(Math.hypot(Math.sin(a * 4) * d * 0.25, z - 0.52) - 0.07, d - 1.05)); };
  return melt(0.03, (x, y, z) => -air(x, y, z), (x, y, z) => roll(DOOR, 0.24, 0.15)(x, y, z - 0.55), (x, y, z) => roll(DOOR, 0.56, 0.09)(x, y, z - 0.55), rose, mir(slab([2.45, 1.9, 0.5], [0.2, 1.95, 0.24], 0.05)), mir(slab([2.45, 3.95, 0.52], [0.28, 0.13, 0.3], 0.05)), mir(slab([2.45, 0.2, 0.52], [0.28, 0.24, 0.3], 0.05)));
})();

// ---------------------------------------------------------------- caves

const n1 = noise(0.16, 31), n2 = noise(0.38, 32), n3 = noise(0.9, 33);
/** Rock is lumpy, and lies in beds. */
const rocky = (f: F, k = 1): F => push(f, (x, y, z) => k * (1.5 * n1(x, y * 1.3, z) + 0.75 * n2(x, y * 1.5, z) + 0.22 * n3(x, y * 2, z) + 0.16 * Math.sin(y * 2.3 + 2 * n1(z, y, x))));
/** Hanging and standing points of stone. */
const spikes = (list: [number, number, number, number, number][]): F[] => list.map(([x, y0, z, y1, r]) => cord([[x, y0, z, r * 1.7], [x + 0.1, y0 + (y1 - y0) * 0.3, z, r], [x + 0.05, y0 + (y1 - y0) * 0.7, z + 0.08, r * 0.5], [x, y1, z, r * 0.1]], 0.3));

/** The chasm. It runs from z 0 to -28; the floor goes from under you at -5 and comes back at -19. */
const chasm: F = (() => {
  const hole: F = rocky((x, y, z) => { const w = 9.5 + 1.6 * Math.sin(z * 0.24 + 1), k = (Math.hypot(x / w, (y + 1) / 13.5, (z + 12) / 13.5) - 1) * 9.5; return Math.max(k, -y - 15); }, 0.8), closed: F = (x, y, z) => Math.max(hole(x, y, z), z + 1.7);
  const passage = (a: number, b: number): F => rocky((x, y, z) => Math.max(gothic(1.7, -1, 2.3, 3.8)(x, y), z - a, b - z), 0.18);
  const way1 = passage(-21, -30);
  // the ledges you stand on at both ends
  const ledge: F = (x, y, z) => { const rough = 0.7 * n2(x, y * 0.6, z) + 0.35 * n3(x, y * 0.5, z); return Math.max(y + 0.1, Math.min(-(z + 5.2 + rough + Math.min(0, y) * 0.16), z + 18.8 + rough - Math.min(0, y) * 0.16)) * 0.85; };
  const door: F = (x, y, z) => Math.max(DOOR(x, y), z - 1, -z - 2.4);
  const air: F = (x, y, z) => Math.min(closed(x, y, z), way1(x, y, z), door(x, y, z));
  return melt(0.25, (x, y, z) => -air(x, y, z), both(0.2, ledge, (x, y, z) => z - 0.0, (x, y, z) => -0.1 + y), ...spikes([[-4.6, 11, -9, 5.4, 0.55], [-2.9, 11.8, -13.5, 7.4, 0.4], [4.4, 11, -7, 6.2, 0.5], [5.8, 10, -14, 4.2, 0.62], [1.6, 12.4, -17, 8.4, 0.4], [-6, 9.5, -16.4, 5.0, 0.45], [6.4, -15.4, -9, -10.4, 0.6], [-5.2, -15.4, -14.6, -9.4, 0.7], [-7, -15.4, -9.6, -12, 0.5], [3.4, -15.4, -15.4, -12.4, 0.45]]));
})();
/** The lair: a hall of rock, round, with a shaft to the sky in its roof. The middle of its floor is 0; you come in at z 16. */
const lair: F = (() => {
  const hole: F = rocky((x, y, z) => { const r = Math.hypot(x, z), a = Math.atan2(z, x), w = 14.6 + 0.9 * Math.sin(a * 3 + 1) + 0.6 * Math.sin(a * 5); return Math.max((Math.hypot(r / w, y / 17.5) - 1) * 13, -1 - y); }, 0.95);
  const shaft: F = rocky((x, y, z) => Math.max(Math.hypot(x + 0.6 * Math.sin(y * 0.2), z + 1) - 3.7 - 0.5 * Math.sin(y * 0.5), 12 - y), 0.35);
  const tunnel = rocky((x, y) => gothic(1.7, -1, 2.3, 3.8)(x, y), 0.18), way: F = (x, y, z) => Math.max(tunnel(x, y, z - 47), 11 - z); // (47: the same rock as on the other side)
  // shelves of rock round the walls
  const shelf: F = push((x, y, z) => { const r = Math.hypot(x, z), h = 2.6 * smooth(11.2, 11.9, r + 0.8 * n2(x, 0, z)) + 2.4 * smooth(13.0, 13.6, r + 0.8 * n1(x, 3, z)); const gate = smooth(2.2, 4.2, Math.abs(x) + (z < 0 ? 9 : 0)); return (y + 0.06 - h * gate) * 0.55; }, (x, y, z) => 0.12 * n3(x, y, z) * smooth(9.5, 11.5, Math.hypot(x, z)));
  return melt(0.3, (x, y, z) => -Math.min(hole(x, y, z), shaft(x, y, z), way(x, y, z)), shelf, ...spikes([[-7.6, 14, 4, 8.2, 0.6], [-9.4, 12, -2.6, 7.6, 0.5], [7.2, 14.2, 5.2, 7.4, 0.7], [9.8, 12, -1, 6.6, 0.55], [5, 15.4, -6.6, 9.8, 0.5], [-4.6, 15.4, -7.8, 9.0, 0.6], [-2.2, 16, 7.8, 10.6, 0.45], [3.2, 16, 8.2, 11.4, 0.4]]));
})();

// ---------------------------------------------------------------- what stands in them

/** The outline of a flame: a drop with its tip blown to one side, and two smaller tongues. */
const blaze: Flat = (x, y) => {
  const tongue = (x0: number, y0: number, h: number, w: number, lean: number) => { const t = (y - y0) / h, k = Math.min(1, Math.max(0, t)), c = x0 + lean * Math.sin(k * 3.4) * h * 0.5, r = w * Math.sqrt(Math.max(0, 1 - ((k - 0.24) / (k < 0.24 ? 0.26 : 0.78)) ** 2)) * (1 - 0.35 * k); return Math.max(Math.abs(x - c) - r, -t * h, (t - 1) * h) * 0.75; };
  return Math.max(Math.min(tongue(0, 1.2, 1.42, 0.36, 0.22), tongue(-0.3, 1.28, 0.8, 0.2, -0.2), tongue(0.33, 1.26, 0.92, 0.2, 0.16)), -tongue(0.0, 1.3, 0.55, 0.15, -0.16));
};
/** A slab of stone that goes up into the wall, with a flame carved on it. */
const gate: F = (() => {
  const block = both(0.03, (x, y, z) => DOOR(x, y) + 0.03, slab([0, 2, 0], [2, 2.2, 0.2], 0.04));
  const flame: F = (x, y) => blaze(x, y);
  return melt(0.02, cut(0.02, block, (x, y, z) => Math.max(DOOR(x, y) + 0.24, 0.13 - z, z - 1), (x, y, z) => Math.max(Math.abs(Math.abs(y - 1.75) - 1.3) - 0.03, 0.17 - z)),
    (x, y, z) => Math.hypot(Math.hypot(x, y - 1.9) - 0.98, z - 0.13) - 0.055, both(0.02, (x, y, z) => flame(x, y, z), slab([0, 1.9, 0.12], [1, 1, 0.09], 0.02)), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => { const a = (i * Math.PI) / 4 + 0.39; return egg([Math.sin(a) * 1.13, 1.9 + Math.cos(a) * 1.13, 0.13], [0.05, 0.05, 0.06]); }));
})();
const gateHot: F = (x, y, z) => (z > 0.17 && blaze(x, y) < 0.03 ? 1 : 0);

const TAU = Math.PI * 2, around = (n: number, f: (s: number, c: number, i: number) => F): F[] => Array.from({ length: n }, (_, i) => { const a = (i / n) * TAU; return f(Math.sin(a), Math.cos(a), i); });
const fire: F = melt(0.025, cut(0.03, melt(0.03, both(0.02, egg([0, 1.35, 0], [0.62, 0.42, 0.62]), plane([0, 1, 0], 1.33)), ring([0, 1.33, 0], 0.6, 0.055), ring([0, 1.16, 0], 0.57, 0.03)), egg([0, 1.42, 0], [0.52, 0.3, 0.52])),
  bone([0, 0.1, 0], [0, 0.95, 0], 0.15, 0.11), ring([0, 0.62, 0], 0.13, 0.05), ring([0, 0.93, 0], 0.17, 0.05), egg([0, 0.62, 0], [0.18, 0.12, 0.18]),
  ...around(3, (s, c) => cord([[s * 0.1, 0.3, c * 0.1, 0.07], [s * 0.34, 0.24, c * 0.34, 0.06], [s * 0.42, 0.1, c * 0.42, 0.05], [s * 0.54, 0.06, c * 0.54, 0.085]], 0.03)),
  ...around(6, (s, c) => cord([[s * 0.6, 1.33, c * 0.6, 0.045], [s * 0.7, 1.46, c * 0.7, 0.04], [s * 0.64, 1.62, c * 0.64, 0.015]], 0.02)));
const coals: F = melt(0.02, ...Array.from({ length: 26 }, (_, i) => { const a = i * 2.4, r = 0.09 * Math.sqrt(i); return slab([Math.sin(a) * r, 1.24 + 0.1 * (1 - (r / 0.48) ** 2) + 0.03 * hash(i, 1, 1), Math.cos(a) * r], [0.075, 0.055, 0.06], 0.02, [hash(i, 2, 0) * 3, hash(i, 3, 0) * 3, hash(i, 4, 0) * 3]); }));

/** Someone in a long robe, hands on the hilt of a sword that stands before them. No face under the hood. */
const statue: F = (() => {
  const robe = push(cord([[0, 0.62, 0, 0.56], [0, 1.5, -0.02, 0.44], [0, 2.3, -0.02, 0.42]], 0.3), folds(17, 0.045, 2.3, 0.6, 3));
  const cowl = cut(0.03, melt(0.08, egg([0, 3.12, 0.02], [0.27, 0.34, 0.3]), cord([[0, 3.3, -0.05, 0.2], [0, 3.4, -0.2, 0.1]], 0.1)), egg([0, 3.06, 0.24], [0.16, 0.24, 0.2]));
  const arm = cord([[0.46, 2.6, 0, 0.19], [0.56, 2.1, 0.08, 0.17], [0.3, 1.86, 0.44, 0.13], [0.07, 1.86, 0.52, 0.09]], 0.05);
  return melt(0.03, slab([0, 0.14, 0], [0.78, 0.16, 0.78], 0.04), slab([0, 0.36, 0], [0.68, 0.08, 0.68], 0.05), both(0.03, robe, plane([0, -1, 0], -0.42)), egg([0, 2.55, -0.03], [0.56, 0.36, 0.36]), melt(0.05, mir(egg([0.46, 2.66, -0.02], [0.24, 0.16, 0.25])), mir(arm)), cowl,
    slab([0, 1.12, 0.6], [0.07, 0.68, 0.022], 0.012), slab([0, 1.8, 0.6], [0.32, 0.045, 0.045], 0.02), bone([0, 1.8, 0.6], [0, 2.1, 0.58], 0.04, 0.04), ball([0, 2.14, 0.58], 0.07));
})();
/** A tomb, with whoever it is lying on the lid. */
const tomb: F = melt(0.025, slab([0, 0.4, 0], [1.08, 0.38, 0.46], 0.03), slab([0, 0.08, 0], [1.2, 0.09, 0.56], 0.03), slab([0, 0.8, 0], [1.18, 0.07, 0.54], 0.03), ...[-0.8, -0.27, 0.27, 0.8].map((x): F => cut(0.01, slab([x, 0.44, 0.45], [0.2, 0.24, 0.05], 0.02), slab([x, 0.44, 0.52], [0.14, 0.18, 0.05], 0.05))),
  melt(0.06, cord([[-0.42, 0.98, 0, 0.2], [0.1, 0.96, 0, 0.17], [0.75, 0.93, 0, 0.13], [0.95, 0.98, 0, 0.09]], 0.1), egg([-0.72, 1.0, 0], [0.16, 0.14, 0.13]), slab([-0.75, 0.9, 0], [0.22, 0.06, 0.26], 0.05), egg([-0.2, 1.1, 0], [0.14, 0.08, 0.12])), slab([0.22, 1.12, 0], [0.42, 0.018, 0.035], 0.01), slab([-0.14, 1.12, 0], [0.025, 0.02, 0.16], 0.01));

/** A six-sided point of crystal, leaning this way. */
const point = (at: V, tilt: V, h: number, r: number): F => { const [lx, , lz] = tilt, l = Math.hypot(lx, 1, lz); return (x, y, z) => {
  x -= at[0]; y -= at[1]; z -= at[2]; const t = (x * lx + y + z * lz) / l; x -= (lx / l) * t; z -= (lz / l) * t; y -= t / l;
  const a = Math.atan2(z, x) + at[0] * 3, q = Math.hypot(x, y, z), k = Math.cos(((a % (TAU / 6)) + TAU / 6) % (TAU / 6) - TAU / 12) * q;
  return Math.max(k - r * (0.82 + 0.18 * smooth(0, h * 0.7, t)), (k * 1.5 + t - h) * 0.55, -0.3 - t);
}; };
const crystal: F = both(0, (x, y, z) => Math.min(...[point([0, 0, 0], [0.08, 1, 0.05], 1.5, 0.21), point([0.26, 0, 0.1], [0.5, 1, 0.15], 0.95, 0.14), point([-0.24, 0, 0.12], [-0.45, 1, 0.3], 1.05, 0.15), point([0.05, 0, -0.26], [0.1, 1, -0.6], 0.8, 0.12), point([-0.15, 0, 0.32], [-0.1, 1, 0.85], 0.6, 0.1), point([0.32, 0, -0.18], [0.9, 1, -0.4], 0.55, 0.09), point([-0.36, 0, -0.15], [-1, 1, -0.3], 0.5, 0.09)].map((f) => f(x, y, z))), plane([0, -1, 0], 0.1));

/** What is left of the bridge: it starts at z 0 and goes out to where it broke. */
const bridge: F = (() => {
  const s = seams(0.9, 0.1, 8), body: F = (x, y, z) => { const t = Math.max(0, -z), under = -0.42 - 1.6 * Math.max(0, 1 - Math.sqrt(Math.max(0, 1 - ((3.4 - Math.min(3.4, t)) / 3.4) ** 2))); return Math.max(Math.abs(x) - 1.35, y, under - y, z - 1.2, -z - 2.5 - 0.55 * n2(x * 2, y * 2, 3) - 0.35 * n3(x * 2, y * 2, 1) - 0.4 * Math.sin(x * 2.2)) * 0.85; };
  const wall: F = mir((x, y, z) => Math.max(Math.abs(x - 1.24) - 0.13, y - 0.62 - 0.12 * n3(z, 1, 2) + 0.35 * smooth(1.2, 2.4, -z), -0.1 - y, z - 1.2, -z - 2.1 - 0.3 * n3(y * 2, 1, 5)) * 0.8);
  return push(melt(0.02, body, wall, mir(slab([1.24, 0.36, 0.95], [0.21, 0.5, 0.21], 0.03)), mir(egg([1.24, 0.98, 0.95], [0.17, 0.17, 0.17]))), (x, y, z) => 0.03 * s(x, y, z));
})();
/** One pier that is still standing in the middle, all the way down. */
const pier: F = push(chisel((x, y, z) => { const t = smooth(-15, 0, y), r = 1.95 - 0.55 * t + 0.35 * smooth(-0.7, -0.4, y); return Math.max(Math.max(Math.abs(x), Math.abs(z), (Math.abs(x) + Math.abs(z)) * 0.76) - r, y - 0.05 * n3(x, 0, z), -y - 16) * 0.85; }, 0.7, 9, 4, 0.1), (x, y, z) => 0.05 * seams(1.1, 0.1, 4, [1.3, 0.7, 1.3])(x, y, z));

/** The dragon's bed: whole trees and ribs of something, broken and turned round until they fitted. */
const nest: F = (() => {
  const parts: F[] = [];
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * TAU * 2 + hash(i, 1, 9) * 0.4, r = 4.0 + 0.9 * hash(i, 2, 9), up = 0.15 + 0.75 * hash(i, 3, 9), l = 0.42 + 0.34 * hash(i, 4, 9), thick = 0.1 + 0.13 * hash(i, 5, 9), lift = (hash(i, 6, 9) - 0.35) * 0.9;
    const p = (t: number, h: number, k: number): [number, number, number, number] => [Math.sin(a + t) * r * k, up + h, Math.cos(a + t) * r * k, thick * (t > 0.2 ? 0.45 : 1)];
    parts.push(cord([p(-l, -lift * 0.4, 1.02), p(0, 0, 0.98), p(l, lift, 1.06)], 0.04));
  }
  return melt(0.05, ...parts, push(ring([0, 0.16, 0], 4.4, 0.55, [1, 1]), (x, y, z) => 0.16 * n3(x * 2, y * 2, z * 2)));
})();
/** Gold, a heap of it. */
const hoard: F = push((x, y, z) => { const r = Math.hypot(x, z * 1.15), h = 0.95 * Math.exp(-(r * r) / 1.5) + 0.34 * Math.exp(-((x - 1.1) ** 2 + (z - 0.4) ** 2) / 0.5) + 0.22 * Math.exp(-((x + 1) ** 2 + (z + 0.5) ** 2) / 0.6) - 0.06; return Math.max(y - h, -y - 0.1) * 0.62; }, ((): F => { const s = seams(0.13, 0.05, 6, [1, 0.5, 1]); return (x, y, z) => 0.028 * s(x, y, z); })());
/** A scale as big as a hand, shed. */
const scale: F = both(0.01, push(egg([0, 0, 0], [0.24, 0.05, 0.34]), (x, _y, z) => 0.008 * Math.cos(z * 60) + 0.02 * Math.abs(x)), (x, y, z) => -melt2(0.03, 0.06 + y + x * x * 0.6, 0.01), plane([0, 0, -1], 0.27));

/** The way in, beside the chapel: a small gabled house of stone with nothing in it but steps. The door is to the front. */
const porch: F = (() => {
  const g = gothic(0.78, -1, 1.55, 2.35), roof: F = (x, y, z) => Math.max((Math.abs(x) * 0.8 + (y - 3.75) * 0.62) * 0.98, 2.55 - y, Math.abs(z) - 1.42), gable: F = (x, y, z) => Math.max((Math.abs(x) * 0.8 + (y - 3.55) * 0.62) * 0.98, Math.abs(z) - 1.22, -y - 0.2, Math.abs(x) - 1.3);
  return melt(0.02, cut(0.02, melt(0.02, gable, roof, slab([0, 0.12, 0], [1.42, 0.2, 1.34], 0.04), mir(slab([1.22, 1.3, 1.2], [0.19, 1.5, 0.19], 0.04)), mir(slab([1.22, 2.7, 1.2], [0.25, 0.1, 0.25], 0.04))), (x, y, z) => Math.max(g(x, y), -0.95 - z), (x, y, z) => Math.max(Math.hypot(x, y - 2.95) - 0.17, 1.1 - z)),
    (x, y, z) => roll(g, 0.13, 0.08)(x, y, z - 1.22), (x, y, z) => Math.hypot(Math.hypot(x, y - 2.95) - 0.2, z - 1.22) - 0.05, both(0.01, (x, y, z) => { const n = Math.floor((1.2 - z) / 0.3); return y + 0.05 + n * 0.13; }, slab([0, 0, 0.1], [0.8, 0.6, 1.1], 0.01)),
    slab([0, 3.85, 1.36], [0.06, 0.32, 0.05], 0.02), slab([0, 3.95, 1.36], [0.19, 0.05, 0.05], 0.02));
})();

export const CRYPT: Record<string, Clay> = {
  'cr.hall': () => ({ f: hall, tris: 6500, cells: 190, lo: [-4.6, -0.1, -dz], hi: [4.6, 9.6, 9], crease: 30, open: true }),
  'cr.bay': () => ({ f: bay, tris: 6000, cells: 190, lo: [-9.6, -0.1, -BAY - 0.055], hi: [9.6, 8.7, BAY + 0.055], crease: 30, open: true }),
  'cr.end': () => ({ f: end, tris: 2600, cells: 190, lo: [-9.6, -0.1, -0.055], hi: [9.6, 8.7, 1.055], crease: 30, open: true }),
  'cr.chasm': () => ({ f: chasm, tris: 11000, cells: 170, lo: [-13.5, -17, -29], hi: [13.5, 14.5, 0], crease: 38, open: true }),
  'cr.lair': () => ({ f: lair, tris: 13000, cells: 190, lo: [-18, -1, -18], hi: [18, 33, 18], crease: 38, open: true }),
  'cr.gate': () => ({ f: gate, hot: gateHot, tris: 1500, cells: 130, lo: [-1.6, -0.2, -0.4], hi: [1.6, 4, 0.5], crease: 30 }),
  'cr.fire': () => ({ f: fire, tris: 1700, cells: 120, lo: [-0.9, -0.1, -0.9], hi: [0.9, 1.8, 0.9], crease: 34 }),
  'cr.coals': () => ({ f: coals, tris: 420, cells: 70, lo: [-0.6, 1, -0.6], hi: [0.6, 1.6, 0.6], crease: 26 }),
  'cr.statue': () => ({ f: statue, tris: 3000, cells: 150, lo: [-0.95, -0.1, -0.95], hi: [0.95, 3.8, 0.95], crease: 36 }),
  'cr.tomb': () => ({ f: tomb, tris: 1700, cells: 130, lo: [-1.4, -0.1, -0.7], hi: [1.4, 1.4, 0.7], crease: 34 }),
  'cr.crystal': () => ({ f: crystal, tris: 420, cells: 110, lo: [-1.1, -0.2, -1.1], hi: [1.2, 1.8, 1.1], crease: 14 }),
  'cr.bridge': () => ({ f: bridge, tris: 1500, cells: 110, lo: [-1.7, -2.6, -3.8], hi: [1.7, 1.4, 1.4], crease: 30 }),
  'cr.pier': () => ({ f: pier, tris: 1100, cells: 130, lo: [-2.7, -16.2, -2.7], hi: [2.7, 0.4, 2.7], crease: 26 }),
  'cr.nest': () => ({ f: nest, tris: 5200, cells: 170, lo: [-6, -0.3, -6], hi: [6, 2.4, 6], crease: 38 }),
  'cr.hoard': () => ({ f: hoard, tris: 3000, cells: 150, lo: [-2.6, -0.15, -2.2], hi: [2.6, 1.4, 2.2], crease: 50 }),
  'cr.porch': () => ({ f: porch, tris: 2200, cells: 140, lo: [-1.8, -0.7, -1.7], hi: [1.8, 4.4, 1.7], crease: 30 }),
  'cr.scale': () => ({ f: scale, tris: 160, cells: 50, lo: [-0.4, -0.2, -0.5], hi: [0.4, 0.2, 0.5], crease: 40 }),
};
