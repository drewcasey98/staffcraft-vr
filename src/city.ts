import * as THREE from 'three';
import { TILE } from './atlas';
import { Builder, col, rand, vary, Y_AXIS, type Town } from './build';
import { carParts, TAXI } from './traffic';
import { waters } from './village';

/**
 * Glasshaven: a downtown of towers round a park. The streets run along the
 * lines in terrain.ts (GRIDLINES), so what is built here has to keep to them.
 *
 *   the park     27 m each way from the fountain
 *   avenues      along both axes from the park outward, 14 m wide
 *   streets      at 33 m and 76 m, all the way across
 *
 * A tower is built one storey at a time: walls, a core up the middle, and a
 * floor on top of both. Take out enough of one storey and all above it comes down.
 */
const H = Math.PI / 2;
const turnY = (a: number) => new THREE.Quaternion().setFromAxisAngle(Y_AXIS, a);
const pick = <T>(l: T[]) => l[Math.floor(rand() * l.length)];
const FLOOR = 0.3;
/** Glass comes in a few colours, and stone and brick in a few more. */
const GLASS = ['#a8c8dc', '#8fb8c4', '#c8d4da', '#9fb0c8', '#c4b39a', '#88a89e', '#b4c4d8'].map(col), PALE = ['#fff6e6', '#f0e6d4', '#e4ddd0', '#ffe8cc', '#dfe2e4'].map(col), BRICKS = ['#ffffff', '#ffd9c4', '#e0c0b0', '#f2d8b8', '#c8a8a0'].map(col);
const SIGNS = ['#ffffff', '#ffd9b0', '#c8e4ff', '#ffd0d0', '#d4ffd8', '#ffe9a8'].map(col);
/** Painted metal: too smooth for rain and moss to leave a mark. */
const PAINTED = { glow: 0.0001 };
const CONCRETE = col('#e8e6e0'), DARK = col('#5c6064'), IRON = col('#4a4e52'), CREAM = col('#f4ecdc');

export interface Tower {
  w: number; d: number; floors: number; style: 'glass' | 'stonework' | 'flats';
  tint?: THREE.Color;
  /** Where it steps in: at which floor, and by how much on every side. */
  steps?: [number, number][];
  top?: 'spire' | 'crown' | 'tanks' | 'plant' | 'pad';
  /** Height of a storey, and how wide its panels are. */
  storey?: number; bay?: number;
  /** Sides with shops at street level: south, north, east, west. */
  shops?: string;
}

/** One tower. Returns how high it is. */
export function tower(t: Town, x: number, z: number, o: Tower) {
  const b = new Builder(t.ph, x, z, 0, t.keepouts).clear(Math.hypot(o.w, o.d) / 2);
  const tile = o.style === 'glass' ? TILE.glass : o.style === 'stonework' ? TILE.stonework : TILE.flats, tint = o.tint ?? pick(o.style === 'glass' ? GLASS : o.style === 'stonework' ? PALE : BRICKS);
  const T = 0.4, bay = o.bay ?? 4.2, storey = o.storey ?? 3.6, trim = o.style === 'glass' ? vary(tint, 0.1).multiplyScalar(0.62) : o.style === 'stonework' ? tint.clone().multiplyScalar(0.92) : col('#cfc6b8');
  let w = o.w, d = o.d, y = 0;
  const ring = (h: number, what: (side: number, i: number, n: number) => { tile: number; tint: THREE.Color; glow?: number }, wide = bay) => {
    // the long walls reach right to the corners, the short ones fit between them
    const sides: [number, number, number, number][] = [[0, d / 2 - T / 2, w, 0], [0, -d / 2 + T / 2, w, Math.PI], [w / 2 - T / 2, 0, d - T * 2, H], [-w / 2 + T / 2, 0, d - T * 2, -H]];
    sides.forEach(([sx, sz, L, a], side) => {
      const n = Math.max(1, Math.round(L / wide)), rot = turnY(a);
      for (let i = 0; i < n; i++) {
        const k = -L / 2 + (i + 0.5) * (L / n), s = what(side, i, n);
        b.box(sx + Math.cos(a) * k, y + h / 2, sz - Math.sin(a) * k, L / n - 0.01, h, T, s.tile, { rot, tint: s.tint, fit: true, glow: s.glow, density: 0.55 });
      }
    });
  };
  const floor = (over = 0.08, thick = FLOOR, c = trim) => {
    const nx = w > 16 ? 3 : 2, nz = d > 16 ? 3 : 2, W = w + over * 2, D = d + over * 2;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) b.box(-W / 2 + (i + 0.5) * (W / nx), y + thick / 2, -D / 2 + (j + 0.5) * (D / nz), W / nx, thick, D / nz, TILE.concrete, { tint: c, density: 0.5 });
    y += thick;
  };
  const core = Math.min(4.6, Math.min(w, d) * 0.36);
  // street level: shops where people walk by, a lobby or plain stone elsewhere
  const shops = o.shops ?? 'snew', G = 4.5, blank = rand() < 0.3;
  ring(G, (side) => ('snew'[side] && shops.includes('snew'[side]) ? (rand() < 0.76 ? { tile: pick([TILE.shop, TILE.shop2, TILE.shop3]), tint: pick(SIGNS), glow: 0.45 } : { tile: TILE.glass, tint }) : blank ? { tile: TILE.concrete, tint: vary(CONCRETE, 0.06) } : { tile, tint: vary(tint, 0.04) }), 5);
  b.box(0, G / 2, 0, core, G, core, TILE.concrete, { tint: CONCRETE });
  y = G;
  floor(0.35, 0.4, o.style === 'glass' ? DARK : trim);
  const steps = [...(o.steps ?? [])];
  for (let f = 1; f < o.floors; f++) {
    if (steps.length && f === steps[0][0]) {
      const by = steps.shift()![1];
      // a low wall round the terrace it leaves
      for (const [px, pz, lx, lz] of [[0, d / 2 - 0.2, w, 0.3], [0, -d / 2 + 0.2, w, 0.3], [w / 2 - 0.2, 0, 0.3, d - 0.8], [-w / 2 + 0.2, 0, 0.3, d - 0.8]]) b.box(px, y + 0.45, pz, lx, 0.9, lz, TILE.concrete, { tint: trim, density: 0.5 });
      w -= by * 2; d -= by * 2;
    }
    const h = storey - FLOOR;
    ring(h, () => (o.style === 'glass' && rand() < 0.11 ? { tile: TILE.lit, tint: vary(tint, 0.05), glow: 0.5 } : { tile, tint: vary(tint, o.style === 'glass' ? 0.05 : 0.03) }));
    b.box(0, y + h / 2, 0, core, h, core, TILE.concrete, { tint: CONCRETE });
    y += h;
    floor();
  }
  // the roof: a low wall, and whatever stands on it
  const c = o.style === 'glass' ? trim : tint;
  for (const [px, pz, lx, lz] of [[0, d / 2 - 0.1, w + 0.3, 0.35], [0, -d / 2 + 0.1, w + 0.3, 0.35], [w / 2 - 0.1, 0, 0.35, d - 0.6], [-w / 2 + 0.1, 0, 0.35, d - 0.6]]) b.box(px, y + 0.55, pz, lx, 1.1, lz, TILE.concrete, { tint: c, density: 0.5 });
  const plant = (px: number, pz: number, s: number) => { b.box(px, y + 0.8 * s, pz, 2.2 * s, 1.6 * s, 1.7 * s, TILE.concrete, { ...PAINTED, tint: col('#c4c8cc'), density: 0.4 }); b.box(px, y + 1.7 * s, pz, 1.2 * s, 0.2, 1.2 * s, TILE.concrete, { ...PAINTED, tint: IRON, density: 0.4 }); };
  const tank = (px: number, pz: number) => {
    // a wooden water tank on legs, with a pointed lid
    for (const [a, e] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) b.box(px + a * 0.85, y + 1.1, pz + e * 0.85, 0.16, 2.2, 0.16, TILE.concrete, { ...PAINTED, tint: IRON });
    b.box(px, y + 2.28, pz, 2.5, 0.16, 2.5, TILE.planks, { density: 0.5 });
    for (const a of [0, H / 3, (2 * H) / 3]) b.box(px, y + 3.6, pz, 2.32, 2.5, 1.0, TILE.planks, { rot: turnY(a * 1.5), tint: col('#d8a878'), density: 0.3 });
    for (let i = 0; i < 3; i++) b.box(px, y + 5 + i * 0.36, pz, 2.6 - i * 0.85, 0.36, 2.6 - i * 0.85, TILE.roof, { tint: DARK, rot: turnY(i * 0.4), density: 0.3 });
  };
  t.building('tower', b, y);
  const top = y;
  const kind = o.top ?? 'plant';
  if (kind === 'plant' || kind === 'pad') { plant(-w * 0.22, -d * 0.22, 1.2); plant(w * 0.24, -d * 0.18, 1); plant(w * 0.05, -d * 0.3, 0.8); }
  if (kind === 'tanks') { tank(-w * 0.2, -d * 0.16); plant(w * 0.24, d * 0.2, 1); if (w > 11) plant(w * 0.2, -d * 0.24, 0.9); }
  if (kind === 'crown' || kind === 'spire') {
    // a few smaller storeys, each stepped in from the last
    const n = kind === 'spire' ? 5 : 3;
    for (let i = 0; i < n; i++) {
      const k = Math.pow(0.76, i + 1), h = 2.6 - i * 0.15;
      b.box(0, y + h / 2, 0, w * k, h, d * k, o.style === 'glass' ? TILE.lit : TILE.stonework, { tint: vary(tint, 0.05), glow: o.style === 'glass' ? 0.6 : 0, fit: true, density: 0.3 });
      b.box(0, y + h + 0.12, 0, w * k + 0.4, 0.24, d * k + 0.4, TILE.concrete, { tint: trim, density: 0.4 });
      y += h + 0.24;
    }
    if (kind === 'spire') {
      let r = 1.1;
      for (let i = 0; i < 6; i++) { const h = 3.2; b.box(0, y + h / 2, 0, r, h, r, TILE.concrete, { ...PAINTED, tint: col('#dfe4e8'), density: 0.3, rot: turnY(i * 0.2) }); y += h; r *= 0.72; }
    }
    t.beacons.push(b.box(0, y + 0.3, 0, 0.6, 0.6, 0.6, TILE.glow, { tint: col('#ff3a2a'), glow: 2, density: 0.3 }));
  }
  t.building(o.floors > 14 ? 'tower' : o.style === 'flats' ? 'apartments' : 'office', b, top);
  return y;
}

/** Street furniture. Each stands by itself, so a car can take it with it. */
function fittings(t: Town) {
  const { ph, keepouts, props } = t, at = (x: number, z: number, yaw = 0) => new Builder(ph, x, z, yaw, keepouts);
  /** A tall lamp that leans out over the road: `yaw` is where its arm points. */
  const lamp = (x: number, z: number, yaw: number) => {
    const b = at(x, z, yaw);
    b.box(0, 0.35, 0, 0.36, 0.7, 0.36, TILE.concrete, { ...PAINTED, tint: IRON }); b.box(0, 3.6, 0, 0.17, 5.9, 0.17, TILE.concrete, { ...PAINTED, tint: IRON }); b.box(0.95, 6.55, 0, 2.1, 0.13, 0.13, TILE.concrete, { ...PAINTED, tint: IRON, density: 0.6 });
    props.lamps.push(b.box(1.75, 6.42, 0, 0.8, 0.14, 0.34, TILE.glow, { tint: col('#ffe2b0'), glow: 0.9, density: 0.4 }));
  };
  const lights = (x: number, z: number, yaw: number, axis: 0 | 1) => {
    const b = at(x, z, yaw);
    b.box(0, 2.9, 0, 0.18, 5.8, 0.18, TILE.concrete, { ...PAINTED, tint: IRON }); b.box(2.2, 5.6, 0, 4.4, 0.14, 0.14, TILE.concrete, { ...PAINTED, tint: IRON, density: 0.6 });
    for (const px of [2.2, 4.1]) {
      b.box(px, 5.05, 0, 0.42, 1.15, 0.34, TILE.concrete, { ...PAINTED, tint: col('#d8a828'), density: 0.5 });
      for (const s of [-1, 1]) t.signals.push({ axis, lamps: [0, 1, 2].map((i) => b.box(px, 5.4 - i * 0.35, s * 0.18, 0.24, 0.24, 0.06, TILE.glow, { tint: DARK, glow: 1.6, density: 0.2 })) });
    }
  };
  const bin = (x: number, z: number) => { at(x, z).box(0, 0.5, 0, 0.55, 1, 0.55, TILE.concrete, { ...PAINTED, tint: col('#6a7a70'), density: 0.5 }); };
  const hydrant = (x: number, z: number) => { const b = at(x, z); b.box(0, 0.32, 0, 0.26, 0.64, 0.26, TILE.concrete, { ...PAINTED, tint: col('#ff5a48') }); b.box(0, 0.7, 0, 0.34, 0.14, 0.34, TILE.concrete, { ...PAINTED, tint: col('#ff5a48') }); b.box(0, 0.45, 0, 0.5, 0.14, 0.14, TILE.concrete, { ...PAINTED, tint: col('#ffd860') }); };
  const planter = (x: number, z: number, yaw = 0) => { const b = at(x, z, yaw); b.box(0, 0.3, 0, 2.4, 0.6, 0.9, TILE.concrete, { tint: CONCRETE }); b.box(0, 0.72, 0, 2.2, 0.3, 0.7, TILE.flowers, { density: 0.2 }); };
  /** A glass shelter with a poster at one end. */
  const stop = (x: number, z: number, yaw: number) => {
    const b = at(x, z, yaw);
    for (const px of [-2, 0, 2]) b.box(px, 1.25, -0.6, 0.1, 2.5, 0.1, TILE.concrete, { ...PAINTED, tint: IRON });
    b.box(0, 2.56, 0, 4.4, 0.12, 1.7, TILE.concrete, { ...PAINTED, tint: DARK, density: 0.4 }); b.box(-1, 1.35, -0.62, 1.9, 1.9, 0.05, TILE.ice, { tint: col('#bcd4dc'), density: 0.3 }); b.box(1, 1.35, -0.62, 1.9, 1.9, 0.05, TILE.ice, { tint: col('#bcd4dc'), density: 0.3 });
    b.box(2.12, 1.25, 0.05, 0.14, 2.3, 1.3, TILE.poster, { fit: true, glow: 0.5, density: 0.5 }); b.box(-0.4, 0.45, -0.25, 2.6, 0.08, 0.45, TILE.planks, { density: 0.5 }); for (const px of [-1.4, 0.6]) b.box(px, 0.2, -0.25, 0.1, 0.42, 0.3, TILE.concrete, { ...PAINTED, tint: IRON });
  };
  /** Something hot in a bun, under an umbrella. */
  const cart = (x: number, z: number, yaw: number, c: string) => {
    const b = at(x, z, yaw);
    for (const px of [-0.7, 0.7]) b.box(px, 0.3, 0, 0.12, 0.6, 0.8, TILE.beam); b.box(0, 0.95, 0, 2, 0.7, 1, TILE.concrete, { ...PAINTED, tint: col('#e4e8ea'), density: 0.5 }); b.box(0, 0.95, 0.53, 1.9, 0.5, 0.05, TILE.cloth, { tint: col(c) });
    b.box(0.6, 2, 0, 0.07, 1.6, 0.07, TILE.concrete, { ...PAINTED, tint: IRON }); for (let i = 0; i < 3; i++) b.box(0.6, 2.6 + i * 0.14, 0, 2.3 - i * 0.7, 0.14, 2.3 - i * 0.7, TILE.cloth, { tint: i % 2 ? col('#fff4e0') : col(c), density: 0.2, rot: turnY(i * 0.35) });
  };
  for (const s of [-1, 1]) for (const e of [-1, 1]) {
    // along the avenues, both ways
    for (const k of [44, 64, 90]) { lamp(e * 7.7, s * k, e > 0 ? Math.PI : 0); lamp(s * k, e * 7.7, e > 0 ? H : -H); }
    lamp(s * 26, e * 14, s > 0 ? 0 : Math.PI); lamp(e * 14, s * 26, s > 0 ? -H : H);
    lights(e * 7.9, s * 39.6, e > 0 ? Math.PI : 0, 0); lights(s * 39.6, e * 7.9, e > 0 ? H : -H, 1); lights(e * 7.9, s * 70, e > 0 ? Math.PI : 0, 0);
    bin(e * 8.2, s * 47.5); bin(s * 57, e * 8.2); hydrant(e * 8, s * 52.5); hydrant(s * 50, e * 8); planter(e * 8.9, s * 58, H); planter(s * 86, e * 8.9);
    props.bench(e * 20, s * 5.5, e * -H); props.bench(e * 5.5, s * 20, s > 0 ? Math.PI : 0); planter(e * 11, s * 24.6); planter(s * 24.6, e * 11, H);
  }
  // cars left at the kerb
  const paints = ['#c23a2e', '#e8e9ea', '#2a2d33', TAXI, '#2f5e9e', '#8d949b', '#3f6f58', '#e9e4d6', '#7a2f3a'];
  let parked = 0;
  for (const s of [-1, 1]) for (const e of [-1, 1]) for (const k of [48, 54, 60.5]) for (const turned of [0, 1]) {
    if (rand() < 0.35) continue;
    const x = turned ? s * k : e * 5.75, z = turned ? e * 5.75 : s * k, yaw = turned ? (e > 0 ? H : -H) : e > 0 ? Math.PI : 0, b = at(x, z, yaw);
    for (const { box, ...look } of carParts('car', paints[parked % paints.length])) ph.add({ ...look, p: b.world(box.at.x, box.at.y, box.at.z), q: b.q, size: box.size, structure: b.structure });
    parked++;
  }
  stop(9.4, 49, -H); stop(-9.4, -60, H); stop(56, 9.4, Math.PI); stop(-52, -9.4, 0);
  cart(9, 13, -0.7, '#e8563a'); cart(-10, -12, 2.3, '#3f8fd0'); cart(-8.8, 45, H, '#e0a030');
  // hoardings over the crossings, on legs of their own
  const board = (x: number, z: number, yaw: number, y: number) => { const b = at(x, z, yaw); for (const px of [-2.6, 2.6]) b.box(px, y / 2, 0, 0.36, y, 0.36, TILE.concrete, { ...PAINTED, tint: IRON }); b.box(0, y + 1.9, 0, 7, 4, 0.4, TILE.poster, { fit: true, glow: 0.7, density: 0.3 }); };
  board(-19.5, -25.8, 0, 5); board(19.5, 25.8, Math.PI, 5);
}

/** Every tower, block by block. */
export function downtown(t: Town) {
  waters(t);
  const styles = ['glass', 'stonework', 'glass', 'flats'] as const;
  // the blocks that line the avenues: two towers to each, thirteen metres deep
  const slots: [number, number, number, string][] = [];
  for (const s of [-1, 1]) for (const e of [-1, 1]) for (const k of [48.6, 60.9]) { slots.push([e * 17.5, s * k, 0, e > 0 ? 'w' : 'e']); slots.push([s * k, e * 17.5, 1, e > 0 ? 'n' : 's']); }
  const tall = [24, 17, 13, 21, 19, 26, 15, 11, 22, 14, 18, 25, 12, 20, 16, 23];
  slots.forEach(([x, z, turned, side], i) => {
    const floors = tall[i % tall.length], style = floors > 20 ? (i % 3 ? 'glass' : 'stonework') : styles[(i * 3 + 1) % 4], w = 12.8, d = 12.2;
    tower(t, x, z, {
      w: turned ? d : w, d: turned ? w : d, floors, style, shops: side + (Math.abs(turned ? x : z) < 50 ? (turned ? (x > 0 ? 'w' : 'e') : z > 0 ? 'n' : 's') : ''),
      steps: style === 'stonework' ? [[Math.round(floors * 0.55), 1.2], [Math.round(floors * 0.8), 1.2]] : floors > 18 && i % 2 ? [[Math.round(floors * 0.7), 1.4]] : [],
      top: style === 'flats' ? 'tanks' : style === 'stonework' ? (floors > 17 ? 'spire' : 'crown') : floors > 22 ? 'crown' : 'plant',
    });
  });
  // the corner blocks: one very tall tower, or four lower ones round a yard
  tower(t, 54.7, -54.7, { w: 21, d: 21, floors: 29, style: 'glass', tint: col('#9cc0d8'), bay: 5.2, shops: 'sw', steps: [[4, 1.5], [18, 1.6], [25, 1.6]], top: 'spire' });
  tower(t, -54.7, -54.7, { w: 22, d: 20, floors: 25, style: 'stonework', tint: col('#fff0dc'), bay: 5, shops: 'se', steps: [[8, 1.8], [15, 1.8], [21, 1.8]], top: 'spire' });
  tower(t, -54.7, 54.7, { w: 20, d: 22, floors: 23, style: 'glass', tint: col('#c8b698'), bay: 5.2, shops: 'ne', steps: [[14, 1.8]], top: 'crown' });
  for (const [dx, dz, f, st] of [[-7, -7, 9, 'flats'], [7, -7, 13, 'stonework'], [-7, 7, 11, 'glass'], [7, 7, 7, 'flats']] as const) tower(t, 54.7 + dx, 54.7 + dz, { w: 12.4, d: 12.4, floors: f, style: st, shops: (dx < 0 ? 'w' : 'e') + (dz < 0 ? 'n' : 's'), top: st === 'flats' ? 'tanks' : 'plant' });
  // over the outer street: lower, older houses, as far as anybody can walk
  const low = [9, 6, 11, 7, 8, 12, 6, 10, 7, 9, 13, 6, 8, 11, 7, 10];
  let i = 0;
  for (const s of [-1, 1]) for (const turned of [0, 1]) for (const along of [-54.7, -17.5, 17.5, 54.7]) {
    const x = turned ? s * 90.5 : along, z = turned ? along : s * 90.5, style = (['flats', 'stonework', 'flats', 'glass'] as const)[(i * 5 + 2) % 4], w = Math.abs(along) > 30 ? 21 : 12.8, face = turned ? (s > 0 ? 'w' : 'e') : s > 0 ? 'n' : 's';
    tower(t, x, z, { w: turned ? 11.5 : w, d: turned ? w : 11.5, floors: low[i], style, shops: face, bay: w > 14 ? 5 : 4.2, top: style === 'flats' ? 'tanks' : 'plant' });
    i++;
  }
  fittings(t);
}

/** Trees somebody planted along the pavements. */
export const STREET_TREES: [number, number][] = [];
for (const s of [-1, 1]) for (const e of [-1, 1]) for (const k of [42.4, 55.4, 68.2, 95]) { STREET_TREES.push([e * 8.6, s * k]); if (k !== 55.4) STREET_TREES.push([s * k, e * 8.6]); }
