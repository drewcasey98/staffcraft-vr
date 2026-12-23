/**
 * The wizard's gloves, gauntlets and staff (see src/gear.ts). Sculpted ten times
 * life size on the hand in src/hand.ts. Plates are sculpted on the bone they are
 * worn on: it starts at the middle and runs toward -z, the back of the hand is up.
 */
import { ball, bone, both, chisel, cord, egg, melt, noise, plane, push, ring, slab, smooth, turned, type F, type V } from './clay.ts';
import { REST, THICK } from '../src/hand.ts';
import type { Shape } from './sculpt.ts';

const K = 10; // ten times life size
const J = REST.map((p) => p.map((v) => v * K) as V), R = THICK.map((v) => v * K);

// ------------------------------------------------------------------ the glove
const glove: F = (() => {
  const fingers = [2, 6, 11, 16, 21].map((a) => {
    const pts = [a, a + 1, a + 2].concat(a === 2 ? [] : [a + 3]).filter((i) => i < J.length);
    const f = cord(pts.map((i) => [...J[i], R[i]] as [number, number, number, number]), 0.03);
    // the leather gathers over each joint
    return push(f, (x, y, z) => { let d = 0; for (const i of pts.slice(0, -1)) { const p = J[i], q = Math.hypot(x - p[0], y - p[1], z - p[2]); if (q < 0.26) d += 0.012 * (1 - smooth(0.05, 0.26, q)) * Math.cos((z - p[2]) * 62); } return d; });
  });
  const palm = melt(0.16, ...[5, 10, 15, 20].map((a) => bone(J[a], J[a + 1], R[a] * 0.95, R[a + 1] * 1.02)), egg([-0.02, -0.08, -0.52], [0.42, 0.15, 0.5]), egg([0.27, -0.13, -0.42], [0.14, 0.12, 0.36]), bone([0, 0, -0.32], [0, 0, 0.1], 0.23, 0.25));
  const ball_ = melt(0.12, bone(J[1], J[2], R[1] * 1.02, R[2] * 1.05), egg([-0.27, -0.14, -0.36], [0.16, 0.13, 0.26], [0, 0.62, 0]));
  const wrist = (x: number, y: number, z: number) => (Math.hypot(x / 1.18, y / 0.88) - 0.262 - 0.05 * smooth(0.3, 1.6, z)) * 0.88;
  const sleeve = push(both(0.03, wrist as F, plane([0, 0, 1], 1.5), plane([0, 0, -1], 0.12)), (x, y, z) => 0.012 * Math.sin(z * 15 + Math.sin(Math.atan2(x, y) * 2) * 1.6) * smooth(0.02, 0.2, z));
  let hand = melt(0.13, palm, ball_, sleeve);
  hand = melt(0.075, hand, ...fingers);
  // a seam down the outside of the hand, stitched, and padded grips on the palm
  const pads = [[-0.2, -0.86], [0.0, -0.88], [0.19, -0.83], [0.36, -0.74]].map(([x, z]) => egg([x, -0.125, z], [0.085, 0.05, 0.075]));
  return melt(0.035, hand, ...pads, egg([0.25, -0.235, -0.38], [0.12, 0.045, 0.26]), egg([-0.27, -0.255, -0.38], [0.11, 0.045, 0.2], [0, 0.62, 0]));
})();

// ------------------------------------------------------------------ plates
/** A shell over the back of a bone: from z0 to z1 (toward the fingertip is less), wrapping round this far to each side. */
const shell = (r0: number, r1: number, z0: number, z1: number, wrap: number, thick = 0.028, flat = 0.92): F => (x, y, z) => {
  const k = (z0 - z) / (z0 - z1), r = r0 + (r1 - r0) * Math.min(1.2, Math.max(-0.2, k)), d = Math.hypot(x, y / flat), a = Math.abs(Math.atan2(x, y));
  return Math.max(Math.abs(d - r - thick) - thick, z - z0, z1 - z, (a - wrap) * d) * 0.85;
};
/** The same, with its front edge drawn out to a point (or scalloped, or cut square) by `edge(angle)`. */
const plate = (r0: number, r1: number, z0: number, z1: number, wrap: number, edge: (a: number) => number, thick = 0.028, flat = 0.92): F => (x, y, z) => {
  const a = Math.atan2(x, y), e = edge(a);
  return shell(r0, r1, z0, z1 + e, wrap, thick, flat)(x, y, z);
};
const curl = (a: V, b: V, c: V, r: number, tip = 0.012): F => cord([[...a, r], [...b, r * 0.72], [...c, tip]], 0.02);

/** A shape, and which of it is trim (gold, pearl, silver): that part gets the second colour of the set. */
interface Part { f: F; hot?: F }
/** Trim melted onto a body. */
const gild = (k: number, body: F, ...trim: F[]): Part => { const t = melt(k * 0.6, ...trim); return { f: melt(k, body, t), hot: (x, y, z) => 1 - smooth(-0.004, 0.012, t(x, y, z) - body(x, y, z)) }; };
interface Kit { lame: (l: number, r: number) => Part; nail: (l: number, r: number) => Part; knuckle: Part; back: Part; cuff: Part; crease?: number }
/** A raised lip along the front edge of a plate. */
const lip = (r: number, z1: number, wrap: number, edge: (a: number) => number, wide = 0.05, thick = 0.028, flat = 0.92): F => (x, y, z) => { const e = z1 + edge(Math.atan2(x, y)); return shell(r + 0.006, r + 0.006, e + wide, e - 0.006, wrap + 0.03, thick, flat)(x, y, z); };
const gemSeat = (y: number, z: number, r = 0.115): F => melt(0.015, ring([0, y, z], r, 0.03), ...[0, 1, 2, 3].map((i) => { const a = i * Math.PI / 2 + Math.PI / 4; return cord([[Math.sin(a) * (r + 0.01), y, z + Math.cos(a) * (r + 0.01), 0.034], [Math.sin(a) * r * 0.86, y + 0.075, z + Math.cos(a) * r * 0.86, 0.018]]); }));
// the back of the hand is not round: it is a low arch, wider than it is high
const BACKW = (z: number) => 0.35 + 0.12 * smooth(0, -0.9, z);
const arch = (z: number) => 0.235 - 0.05 * smooth(-0.2, -0.95, z);
/** Something laid on the back of the hand, `up` above it. `inside` is its outline from above. */
const laid = (inside: (x: number, z: number) => number, up = 0.0, thick = 0.028): F => (x, y, z) => {
  const w = BACKW(z), h = arch(z) + up, q = Math.min(1.15, Math.abs(x) / w), top = h * Math.sqrt(Math.max(0.02, 1 - q * q * 0.72));
  return Math.max(Math.abs(y - top) * 0.88 - thick, inside(x, z));
};
/** A raised line round the edge of something laid there. */
const hem = (inside: (x: number, z: number) => number, up: number, wide = 0.024, thick = 0.034): F => laid((x, z) => Math.abs(inside(x, z) + wide * 0.7) - wide, up + 0.012, thick);
/** A tube round the forearm, from z0 to z1. */
const CUFF = (z: number) => 0.36 + 0.15 * smooth(0.1, 1.5, z);
const tube = (z0: number, z1: number, up = 0, thick = 0.03, front: (a: number) => number = () => 0, back: (a: number) => number = () => 0): F => (x, y, z) => {
  const a = Math.atan2(x, y), d = Math.hypot(x / 1.12, y / 0.94);
  return Math.max(Math.abs(d - CUFF(z) - up) - thick, z0 + front(a) - z, z - z1 - back(a)) * 0.82;
};
const tubeLip = (z0: number, up: number, front: (a: number) => number, wide = 0.055, thick = 0.032): F => (x, y, z) => { const a = Math.atan2(x, y), e = z0 + front(a), d = Math.hypot(x / 1.12, y / 0.94); return Math.max(Math.abs(d - CUFF(z) - up - 0.012) - thick, e - 0.008 - z, z - e - wide) * 0.72; };
const hoop = (z: number, up = 0.02, r = 0.035): F => (x, y, zz) => Math.hypot(Math.hypot(x / 1.12, y / 0.94) - CUFF(zz) - up, zz - z) * 0.9 - r;
/** Something standing on the forearm, at an angle round it and so far along. */
const onArm = (f: F, a: number, z: number, up = 0): F => { const r = CUFF(z) + up; return turned(f, [Math.sin(a) * 1.12 * r, Math.cos(a) * 0.94 * r, z], [0, 0, -a]); };

const fire: Kit = {
  lame: (l, r) => { const e = (a: number) => 0.12 - 0.22 * Math.max(0, 1 - Math.abs(a) * 1.4) ** 1.2; return gild(0.01, plate(r, r * 0.97, 0.05, -l * 0.74, 1.55, e, 0.03), lip(r * 0.98, -l * 0.74, 1.55, e, 0.042, 0.034), cord([[0, r + 0.055, 0.04, 0.02], [0, r + 0.075, -l * 0.3, 0.026], [0, r + 0.05, -l * 0.8, 0.012]])); },
  nail: (l, r) => gild(0.012, melt(0.012, plate(r, r * 0.8, 0.04, -l * 0.86, 1.5, (a) => 0.05 * Math.abs(a), 0.03), curl([0, r + 0.035, -l * 0.3], [0, r * 0.95, -l * 0.98], [0, -r * 0.1, -l * 1.55], 0.066)), lip(r + 0.004, 0.0, 1.5, () => 0, 0.045, 0.034)),
  knuckle: (() => { const e = (a: number) => 0.09 * Math.abs(a); return gild(0.014, melt(0.02, plate(0.135, 0.13, 0.13, -0.13, 1.35, e, 0.032)), curl([0, 0.15, 0.03], [0, 0.29, -0.0], [0, 0.35, -0.2], 0.06), lip(0.132, -0.13, 1.35, e, 0.04, 0.036)); })(),
  back: (() => {
    // tongues of flame, one over the other
    const tongue = (x0: number, w: number, z0: number, z1: number, bend: number) => (x: number, z: number) => { const k = (z0 - z) / (z0 - z1), half = w * Math.sin(Math.PI * Math.min(1, Math.max(0, 0.22 + k * 0.78))) ** 0.8, c = x0 + bend * Math.sin(k * 4.6); return Math.max(Math.abs(x - c) - half, z - z0, z1 - z) * 0.8; };
    const A = tongue(-0.25, 0.14, 0.02, -0.9, -0.05), B = tongue(0.26, 0.14, 0.02, -0.82, 0.05), C = tongue(0, 0.21, 0.05, -1.04, 0.0), D = tongue(0, 0.1, -0.5, -0.94, 0.0);
    return gild(0.01, melt(0.008, laid(A, 0.0), laid(B, 0.0), laid(C, 0.06), laid(D, 0.095)), hem(A, 0.0), hem(B, 0.0), hem(C, 0.06), hem(D, 0.095, 0.016), gemSeat(0.32, -0.36));
  })(),
  cuff: (() => {
    const t1 = (a: number) => -0.3 * Math.abs(Math.sin(a * 2.5)) ** 1.3, t2 = (a: number) => -0.36 * Math.abs(Math.sin(a * 2.5 + Math.PI / 2)) ** 1.3, back = (a: number) => 0.18 * Math.max(0, Math.cos(a)) ** 2;
    const horn = (a: number, z: number, L: number): F => onArm(curl([0, -0.02, -0.02], [0, L * 0.44, L * 0.42], [0, L * 0.42, L * 1.2], 0.075), a, z, 0.05);
    return gild(0.012, melt(0.01, tube(0.12, 1.5, 0.0, 0.028), tube(0.68, 1.08, 0.05, 0.026, t1), tube(1.12, 1.5, 0.095, 0.026, t2, back)), hoop(0.13, 0.015, 0.042), hoop(0.25, 0.034, 0.024), tubeLip(0.68, 0.05, t1), tubeLip(1.12, 0.095, t2), ((x, y, z) => hoop(1.5 + back(Math.atan2(x, y)), 0.1, 0.032)(x, y, z)) as F, horn(-0.66, 0.92, 0.36), horn(0.66, 0.92, 0.36), horn(0, 1.2, 0.46));
  })(),
  crease: 32,
};
/** Rows of overlapping scales, wrapped round the forearm or a finger. */
const scales = (size: number, deep: number, rad: number): F => (x, y, z) => {
  const row = Math.floor(z / size), n = Math.round((Math.PI * 2 * rad) / size), u = (Math.atan2(x, y) / (Math.PI * 2)) * n + (row & 1) * 0.5, fx = (u - Math.floor(u) - 0.5) * 2, fz = z / size - row;
  return deep * (smooth(0.72, 1.0, Math.hypot(fx, (1 - fz) * 0.95)) - 0.55 * fz);
};
const water: Kit = {
  lame: (l, r) => { const e = (a: number) => 0.05 * Math.abs(Math.sin(a * 2)) - 0.03; return gild(0.01, plate(r, r, 0.04, -l * 0.84, 1.6, e, 0.03), lip(r, -l * 0.84, 1.6, e, 0.035, 0.034), curl([0, r + 0.03, -0.04], [0, r + 0.12, 0.02], [0, r + 0.13, 0.13], 0.034), curl([0, r + 0.03, -0.2], [0, r + 0.09, -0.15], [0, r + 0.1, -0.06], 0.026)); },
  nail: (l, r) => { const e = (a: number) => 0.13 * Math.abs(a) ** 1.6; return gild(0.01, plate(r, r * 0.84, 0.03, -l * 1.04, 1.55, e, 0.03), lip(r * 0.85, -l * 1.04, 1.5, e, 0.03, 0.03), lip(r + 0.004, 0.0, 1.55, () => 0, 0.035, 0.034)); },
  knuckle: gild(0.012, melt(0.02, egg([0, 0.12, 0], [0.13, 0.085, 0.135])), ...[-1, 0, 1].map((i) => cord([[i * 0.03, 0.15, -0.12, 0.016], [i * 0.075, 0.2, -0.02, 0.024], [i * 0.115, 0.16, 0.11, 0.016]], 0.01)), ball([0, 0.17, 0.13], 0.034)),
  back: (() => {
    // a scallop shell, ribbed from the wrist outward, with waves breaking over it
    const O = 0.12, inside = (x: number, z: number) => { const a = Math.atan2(x, -(z - O)), d = Math.hypot(x * 0.95, z - O); return Math.max(d - 1.05 - 0.035 * Math.cos(a * 15), Math.abs(a) - 0.52 - 0.5 * smooth(0.4, 0.0, d), -z - 1.15) * 0.8; };
    const ribs = laid((x, z) => { const a = Math.atan2(x, -(z - O)), n = (15 / (Math.PI * 2)) * a, k = Math.abs(n - Math.round(n)) / (15 / (Math.PI * 2)); return Math.max(k * Math.hypot(x, z - O) - 0.013, inside(x, z) + 0.04, 0.45 - Math.hypot(x, z - O)); }, 0.045, 0.022);
    const wave = (s: number): F => cord([[s * 0.05, 0.27, -0.6, 0.02], [s * 0.21, 0.27, -0.47, 0.04], [s * 0.25, 0.3, -0.26, 0.046], [s * 0.15, 0.34, -0.1, 0.036], [s * 0.05, 0.36, -0.12, 0.02]], 0.02);
    return gild(0.012, push(laid(inside, 0.025), (x, _y, z) => -0.018 * Math.cos(Math.atan2(x, -(z - O)) * 15) * smooth(0.25, 0.6, Math.hypot(x, z - O))), hem(inside, 0.025, 0.022), ribs, wave(1), wave(-1), gemSeat(0.32, -0.32));
  })(),
  cuff: (() => {
    const fin = (a0: number, rib: boolean): F => onArm((x, y, z) => {
      const k = (z + 0.55) / 1.25, q = Math.min(1, Math.max(0, k)), top = 0.44 * Math.sin(Math.PI * q ** 1.6) + 0.04 * Math.cos(z * 24), spoke = Math.cos(z * 24 - y * 7);
      return rib ? Math.max(Math.abs(x) - 0.03, y - top - 0.02, -0.55 - z, z - 0.7, -y - 0.1, 0.012 * (0.86 - spoke) * 6) * 0.7 : Math.max(Math.abs(x) - 0.017, y - top, -0.55 - z, z - 0.7, -y - 0.1) * 0.7;
    }, a0, 0.88);
    return gild(0.012, melt(0.01, push(tube(0.12, 1.55, 0.015, 0.05), scales(0.2, 0.034, 0.5)), fin(1.3, false), fin(-1.3, false)), hoop(0.13, 0.02, 0.044), hoop(0.25, 0.03, 0.022), hoop(1.38, 0.035, 0.022), hoop(1.52, 0.04, 0.044), fin(1.3, true), fin(-1.3, true), ...[-1, 0, 1].map((i) => onArm(ball([0, 0.05, 0], 0.05), i * 0.5, 0.19)));
  })(),
  crease: 38,
};
const rock = (f: F, cell: number, seed: number, rough = 0.16) => chisel(f, cell, 11, seed, rough);
const earth: Kit = {
  lame: (l, r) => gild(0.006, rock(slab([0, r * 0.78, -l * 0.42], [r * 1.1, r * 0.72, l * 0.34], 0.03), 0.085, 3), lip(r + 0.01, 0.0, 1.55, () => 0, 0.05, 0.03)),
  nail: (l, r) => gild(0.006, rock(melt(0.02, slab([0, r * 0.66, -l * 0.55], [r * 1.02, r * 0.68, l * 0.46], 0.035), egg([0, r * 0.2, -l * 0.98], [r * 0.98, r * 0.98, l * 0.26])), 0.085, 5), lip(r + 0.01, 0.01, 1.55, () => 0, 0.045, 0.03)),
  knuckle: { f: rock(slab([0, 0.17, -0.01], [0.142, 0.13, 0.155], 0.04, [0.12, 0, 0]), 0.1, 9, 0.2) },
  back: (() => {
    const block = (x: number, z: number, w: number, d: number, y: number, h: number, t: number, sd: number) => rock(slab([x, y, z], [w, h, d], 0.03, [0.03, t, -x * 0.7]), 0.13, sd, 0.18), P = (x: number, z: number) => Math.max(Math.abs(x) - 0.4, Math.abs(z + 0.46) - 0.46);
    return gild(0.0, melt(0.0, block(-0.23, -0.72, 0.185, 0.17, 0.18, 0.1, 0.08, 1), block(0.18, -0.7, 0.19, 0.17, 0.17, 0.1, -0.07, 2), block(-0.26, -0.27, 0.14, 0.21, 0.18, 0.1, -0.05, 3), block(0.27, -0.27, 0.14, 0.21, 0.16, 0.1, 0.06, 4), block(0, -0.36, 0.17, 0.25, 0.25, 0.11, 0, 6)), laid(P, 0.0, 0.02), gemSeat(0.36, -0.36));
  })(),
  cuff: (() => {
    const parts: F[] = [];
    for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) {
      const a = ((i + (row & 1) * 0.5) / 6) * Math.PI * 2, z = 0.4 + row * 0.42, r = CUFF(z) + 0.05, big = 1 + 0.14 * Math.sin(i * 2.3 + row * 4);
      parts.push(rock(slab([Math.sin(a) * r * 1.12, Math.cos(a) * r * 0.94, z], [0.2 + row * 0.032, 0.095 * big + row * 0.012, 0.185], 0.035, [0, 0, -a]), 0.14, 11 + i + row * 7, 0.2));
    }
    // great slabs stand up on the outside of the arm
    const stone = (a: number, z: number, h: V, sd: number) => onArm(rock(slab([0, 0.1, 0], h, 0.04, [-0.34, 0, 0]), 0.17, sd, 0.22), a, z, 0.05);
    parts.push(stone(0, 1.3, [0.19, 0.2, 0.32], 40), stone(0.62, 1.22, [0.13, 0.15, 0.26], 41), stone(-0.62, 1.22, [0.13, 0.15, 0.26], 42));
    return gild(0, melt(0, ...parts), tube(0.12, 1.42, 0.0, 0.03), hoop(0.13, 0.015, 0.046), hoop(0.6, 0.03, 0.03), hoop(1.02, 0.035, 0.03), hoop(1.43, 0.03, 0.04));
  })(),
  crease: 22,
};
/** A feather lying along -z from `at`, turned by `yaw`, tilted by `lift`. Its quill is trim. */
const feather = (at: V, L: number, w: number, yaw: number, lift: number, roll = 0): { vane: F; quill: F } => {
  const vane: F = (x, y, z) => { const q = Math.min(1, Math.max(0, -z / L)), half = w * Math.sin(Math.PI * (0.16 + 0.82 * q)) ** 0.5 * (1 - 0.2 * q), barb = 0.007 * Math.cos((z + Math.abs(x) * 1.1) * 60); return Math.max(Math.abs(x) - half, Math.abs(y + x * x * 1.6) - 0.02 + barb, -z - L, z) * 0.75; };
  return { vane: turned(vane, at, [lift, yaw, roll]), quill: turned(bone([0, 0.02, 0.01], [0, 0.012, -L * 0.96], 0.02, 0.007), at, [lift, yaw, roll]) };
};
const plume = (k: number, body: F[], fs: { vane: F; quill: F }[], trim: F[] = []) => gild(k, melt(k * 0.7, ...body, ...fs.map((f) => f.vane)), ...fs.map((f) => f.quill), ...trim);
const air: Kit = {
  lame: (l, r) => { const e = (a: number) => 0.14 * Math.abs(a) ** 1.5 - 0.04; return gild(0.008, plate(r, r * 0.98, 0.03, -l * 0.8, 1.4, e, 0.026), lip(r, -l * 0.8, 1.4, e, 0.03, 0.03), cord([[0, r + 0.05, 0.03, 0.018], [0, r + 0.06, -l * 0.4, 0.02], [0, r + 0.045, -l * 0.9, 0.008]])); },
  nail: (l, r) => { const e = (a: number) => 0.2 * Math.abs(a) ** 1.3; return gild(0.008, plate(r, r * 0.76, 0.03, -l * 1.2, 1.45, e, 0.026), lip(r * 0.77, -l * 1.2, 1.4, e, 0.03, 0.028)); },
  knuckle: plume(0.01, [egg([0, 0.12, 0], [0.12, 0.07, 0.15])], [feather([0, 0.2, 0.14], 0.36, 0.06, 0, 0.1), feather([-0.06, 0.17, 0.12], 0.3, 0.05, 0.3, 0.1, 0.5), feather([0.06, 0.17, 0.12], 0.3, 0.05, -0.3, 0.1, -0.5)]),
  back: plume(0.008, [laid((x, z) => Math.hypot(x / 0.34, (z + 0.12) / 0.22) * 0.22 - 0.22, 0.04)],
    [...[-2, -1, 0, 1, 2].map((i) => feather([i * 0.09, 0.265 - Math.abs(i) * 0.02, -0.12], 0.92 - Math.abs(i) * 0.08, 0.11, -i * 0.12, 0.06 + Math.abs(i) * 0.012, -i * 0.24)), ...[-1.5, -0.5, 0.5, 1.5].map((i) => feather([i * 0.09, 0.305 - Math.abs(i) * 0.022, -0.1], 0.56 - Math.abs(i) * 0.05, 0.1, -i * 0.16, 0.05, -i * 0.22))], [gemSeat(0.33, -0.15, 0.115), hem((x, z) => Math.hypot(x / 0.34, (z + 0.12) / 0.22) * 0.22 - 0.22, 0.04)]),
  cuff: (() => {
    // a wing folded back along each side of the arm
    const wing = (s: number) => Array.from({ length: 5 }, (_, i) => { const a = s * (0.42 + i * 0.3), z = 0.5 + i * 0.03, r = CUFF(z) + 0.07; return feather([Math.sin(a) * 1.12 * r, Math.cos(a) * 0.94 * r, z], 1.32 - i * 0.13, 0.13, Math.PI, -0.1, s * (0.42 + i * 0.3)); });
    const small = (s: number) => Array.from({ length: 5 }, (_, i) => { const a = s * (0.27 + i * 0.3), z = 0.44 + i * 0.03, r = CUFF(z) + 0.115; return feather([Math.sin(a) * 1.12 * r, Math.cos(a) * 0.94 * r, z], 0.74 - i * 0.05, 0.12, Math.PI, -0.14, s * (0.27 + i * 0.3)); });
    return plume(0.01, [tube(0.12, 1.42, 0.0, 0.026)], [...wing(1), ...wing(-1), ...small(1), ...small(-1)], [hoop(0.13, 0.015, 0.038), hoop(0.42, 0.04, 0.05), hoop(1.42, 0.0, 0.034), cord([[0, 0.42, 0.42, 0.03], [0, 0.47, 0.7, 0.05], [0, 0.53, 1.3, 0.014]])]);
  })(),
  crease: 40,
};
const star = (n: number, r0: number, r1: number) => (x: number, z: number) => { const a = Math.atan2(x, z), d = Math.hypot(x, z), k = Math.abs(((a / (Math.PI * 2)) * n + 100.5) % 1 - 0.5) * 2; return d - (r0 + (r1 - r0) * (1 - k) ** 1.6); };
/** A cut crystal, standing up from where it is put. */
const crystal = (w: number, L: number): F => (x, y, z) => Math.max(Math.abs(x) * 0.87 + Math.abs(z) * 0.5 - w, Math.abs(z) - w, y + (Math.abs(x) + Math.abs(z)) * 1.1 - L, -y - 0.05) * 0.75;
const arcane: Kit = {
  lame: (l, r) => { const e = (a: number) => 0.1 * Math.abs(a) - 0.05; return gild(0.008, plate(r, r * 0.98, 0.04, -l * 0.76, 1.55, e, 0.03), lip(r + 0.004, 0.005, 1.55, () => 0, 0.04, 0.034), lip(r * 0.98, -l * 0.76, 1.55, e, 0.028, 0.034), turned((x, y, z) => (Math.abs(x) * 1.5 + Math.abs(z) + Math.abs(y) - 0.075) * 0.55, [0, r + 0.05, -l * 0.36])); },
  nail: (l, r) => { const e = (a: number) => 0.15 * Math.abs(a); return gild(0.01, plate(r, r * 0.74, 0.03, -l * 1.22, 1.5, e, 0.028), lip(r + 0.004, 0.0, 1.5, () => 0, 0.04, 0.034), lip(r * 0.75, -l * 1.22, 1.5, e, 0.026, 0.03)); },
  knuckle: gild(0.012, ((x: number, y: number, z: number) => Math.max(Math.hypot(x, y - 0.13, z) - 0.12, 0.08 - y)) as F, ring([0, 0.14, 0], 0.122, 0.024), turned((x, y, z) => (Math.abs(x) + Math.abs(y) * 0.6 + Math.abs(z) - 0.085) * 0.55, [0, 0.29, 0])),
  back: (() => {
    const s = star(8, 0.17, 0.44), C = -0.42, base = (x: number, z: number) => Math.max(Math.abs(x) - 0.42, Math.abs(z + 0.45) - 0.55, Math.abs(x) * 0.8 + Math.abs(z + 0.45) - 0.7);
    return gild(0.008, melt(0.006, laid(base, 0.0), laid((x, z) => Math.hypot(x, z - C) - 0.31, 0.04)), hem(base, 0.0), laid((x, z) => s(x, z - C), 0.065, 0.024), laid((x, z) => Math.abs(Math.hypot(x, z - C) - 0.31) - 0.02, 0.055, 0.026), gemSeat(0.345, C));
  })(),
  cuff: (() => {
    const back = (a: number) => 0.16 * Math.max(0, Math.cos(a)) ** 3, moon = (a: number, z: number): F => onArm(((x: number, y: number, zz: number) => Math.max(Math.hypot(x, zz) - 0.13, 0.1 - Math.hypot(x, zz - 0.055), Math.abs(y - 0.02) - 0.035) * 0.8) as F, a, z), spark = (a: number, z: number, q: number): F => onArm(((x: number, y: number, zz: number) => Math.max(star(4, q * 0.3, q)(x, zz), Math.abs(y - 0.02) - 0.035) * 0.7) as F, a, z);
    return gild(0.01, melt(0.01, tube(0.12, 1.52, 0, 0.03, () => 0, back), tube(1.14, 1.52, 0.035, 0.03, () => 0, back)), hoop(0.13, 0.02, 0.042), hoop(0.38, 0.02, 0.028), hoop(1.14, 0.04, 0.032), ((x, y, z) => hoop(1.52 + back(Math.atan2(x, y)), 0.04, 0.036)(x, y, z)) as F, moon(0, 0.8), spark(0.62, 0.68, 0.13), spark(-0.62, 0.68, 0.13), spark(0.58, 0.96, 0.09), spark(-0.58, 0.96, 0.09), spark(1.3, 0.8, 0.12), spark(-1.3, 0.8, 0.12), spark(2.1, 0.76, 0.12), spark(-2.1, 0.76, 0.12),
      ...[0, 0.5, -0.5, 0.95, -0.95].map((a) => onArm(turned(crystal(0.074 - Math.abs(a) * 0.022, 0.4 - Math.abs(a) * 0.17), [0, 0, 0], [0.12, 0, 0]), a, 1.34, 0.04)));
  })(),
  crease: 30,
};

const box = (r: number, z0: number, z1: number, up = r): { lo: V; hi: V } => ({ lo: [-r, -r, z0], hi: [r, up, z1] });
type Clay = () => Shape;
export const GEAR: Record<string, Clay> = {
  'gr.glove': () => ({ f: glove, tris: 4200, cells: 230, crease: 55, lo: [-1.0, -0.6, -2.1], hi: [0.8, 0.5, 1.8] }),
};
export const KITS = { fire, water, earth, air, arcane };
for (const [name, k] of Object.entries(KITS)) {
  const c = k.crease ?? 32;
  // one finger plate serves every finger: it is stretched to fit
  GEAR[`gr.${name}.lame`] = () => ({ ...k.lame(0.4, 0.112), tris: 280, cells: 80, crease: c, split: true, ...box(0.4, -0.8, 0.4) });
  GEAR[`gr.${name}.nail`] = () => ({ ...k.nail(0.24, 0.096), tris: 220, cells: 72, crease: c, split: true, ...box(0.4, -0.7, 0.4) });
  GEAR[`gr.${name}.knuckle`] = () => ({ ...k.knuckle, tris: 340, cells: 72, crease: c, split: true, ...box(0.5, -0.5, 0.5) });
  GEAR[`gr.${name}.back`] = () => ({ ...k.back, tris: 2400, cells: 150, crease: c, split: true, lo: [-0.8, -0.2, -1.5], hi: [0.8, 0.8, 0.6] });
  GEAR[`gr.${name}.cuff`] = () => ({ ...k.cuff, tris: name === 'water' ? 5200 : 3600, cells: name === 'water' ? 180 : 150, crease: c, split: true, lo: [-1.3, -1.1, -0.4], hi: [1.3, 1.3, 2.4] });
}

// ------------------------------------------------------------------ the staff
/** Two roots wound round each other, from the foot (z = 3.5) to the head (z = -6), opening into a claw round the crystal. */
const staff: F = (() => {
  const strand = (s: number, r: number, wide: number): F => { const p: [number, number, number, number][] = []; for (let i = 0; i <= 26; i++) { const k = i / 26, z = 3.4 - k * 9.3, a = s + z * 0.75, w = wide * (0.7 + 0.5 * Math.abs(Math.sin(z * 0.6 + s))); p.push([Math.sin(a) * w, Math.cos(a) * w, z, r * (0.75 + 0.35 * k + 0.12 * Math.sin(z * 2.1 + s * 3))]); } return cord(p, 0.05); };
  const claws = [0, 1, 2, 3].map((i) => { const a = (i / 4) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), b = (r: number, z: number, t: number, q = 0): [number, number, number, number] => [Math.sin(a + q) * r, Math.cos(a + q) * r, z, t]; void s; void c; return cord([b(0.06, -5.7, 0.13), b(0.3, -6.2, 0.11, 0.15), b(0.46, -6.75, 0.085, 0.35), b(0.4, -7.25, 0.06, 0.6), b(0.18, -7.6, 0.028, 0.95)], 0.06); });
  const grain = noise(5, 3);
  return melt(0.05, push(melt(0.07, strand(0, 0.105, 0.075), strand(Math.PI, 0.095, 0.08), strand(1.7, 0.06, 0.1)), (x, y, z) => 0.012 * grain(x * 2, y * 2, z * 0.35)), ...claws, ball([0, 0, -5.75], 0.22), curl([0.1, 0.08, -4.9], [0.34, 0.2, -5.3], [0.36, 0.34, -5.8], 0.06), curl([-0.1, -0.06, -3.9], [-0.3, -0.16, -4.2], [-0.28, -0.3, -4.6], 0.05), egg([0, 0, 3.45], [0.13, 0.13, 0.22]));
})();
/** The bands of metal on it, and the grip where the hand goes. */
const bands: F = (() => {
  const band = (z: number, r: number, w: number): F => melt(0.02, both(0.01, (x, y) => Math.hypot(x, y) - r, (_x, _y, zz) => Math.abs(zz - z) - w), ...[-1, 1].map((s) => ((x: number, y: number, zz: number) => Math.hypot(Math.hypot(x, y) - r, zz - z - s * w) - 0.032) as F));
  const wrap: F = push(both(0.02, (x, y) => Math.hypot(x, y) - 0.185, (_x, _y, z) => Math.abs(z) - 0.62), (x, y, z) => -0.014 * Math.cos(Math.atan2(x, y) + z * 30));
  return melt(0, band(-0.7, 0.2, 0.06), band(0.7, 0.2, 0.06), band(-5.55, 0.25, 0.1), band(3.2, 0.19, 0.08), wrap, bone([0, 0, 3.55], [0, 0, 3.95], 0.12, 0.02));
})();
GEAR['gr.staff'] = () => ({ f: staff, tris: 2200, cells: 420, crease: 42, lo: [-0.9, -0.9, -8], hi: [0.9, 0.9, 4.2] });
GEAR['gr.bands'] = () => ({ f: bands, tris: 900, cells: 420, crease: 36, lo: [-0.6, -0.6, -6.2], hi: [0.6, 0.6, 4.2] });
