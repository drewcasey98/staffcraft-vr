import * as THREE from 'three';
import { TILE } from './atlas';
import { Builder, col, gate, house, rand, ROW, vary, windmill, Y_AXIS, type HouseOpts, type Town } from './build';
import { land, type Paint, type Realm, type RealmId } from './realm';
import { downtown, STREET_TREES } from './city';
import { PLAY_RADIUS, SIZE, valleyHills, valleyShape, valleyShore } from './terrain';
import { battlements, bridge, drum, dwelling, flag, shaft } from './town';
import { BROOK, buildOwn } from './kit';
import { buildVillage, PLAZAS, raise, ROADS, waters } from './village';

/** The maps: the shape of each, its colours, and what is built there. */
const H = Math.PI / 2, HALF = SIZE / 2;
const smooth = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp;
const turnY = (a: number) => new THREE.Quaternion().setFromAxisAngle(Y_AXIS, a);
const tilt = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
const seg = (x: number, z: number, [ax, az]: number[], [bx, bz]: number[]) => {
  const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
};
const along = (x: number, z: number, pts: number[][]) => { let d = 99; for (let i = 1; i < pts.length; i++) d = Math.min(d, seg(x, z, pts[i - 1], pts[i])); return d; };
/** How far outside a rectangle a point is. */
const outside = (x: number, z: number, [x0, x1, z0, z1]: number[]) => Math.hypot(Math.max(x0 - x, x - x1, 0), Math.max(z0 - z, z - z1, 0));
/** Rolling ground, about 1 up and down. */
const roll = (x: number, z: number) => 0.6 * Math.sin(x * 0.09 + 1.3) * Math.cos(z * 0.075) + 0.35 * Math.sin(x * 0.19 - z * 0.13 + 2) + 0.2 * Math.sin(z * 0.31 + x * 0.05);
/** 1 well inside the map, 0 at its rim, where it has to meet the hills. */
const rim = (x: number, z: number, from = 118) => 1 - smooth(Math.max(Math.abs(x), Math.abs(z)), from, HALF - 3);

// ------------------------------------------------------------------ Emberfall

const EMBERFALL: Realm = {
  id: 'emberfall', name: 'Emberfall', note: 'The village in the valley', color: '#9fe39a', arrive: 'Home',
  spawn: [0, 40, 0], stand: [0, 12, 0],
  shape: valleyShape, shore: valleyShore, hill: valleyHills, roads: ROADS, plazas: PLAZAS, build: buildVillage,
  liquid: 'water', snow: false, isles: false, meadow: () => 1,
  paint: {
    base: '#5d7834', drifts: [[116, 138, 58], [72, 100, 44], [146, 148, 72], [90, 118, 46], [62, 92, 46]], stroke: [[186, 190, 110], [34, 50, 22]],
    shore: [214, 190, 132], worn: [150, 118, 74], road: [[168, 130, 84], [196, 160, 108], [232, 214, 180]], cobble: [30, 8, 62], mortar: [124, 116, 104],
    edge: [0.115, 0.19, 0.045], rock: [0.3, 0.29, 0.31], steep: 0, under: [[0.23, 0.13, 0.07], [0.42, 0.27, 0.15], [0.36, 0.34, 0.35], [0.2, 0.2, 0.24]],
    hills: ['#6b8244', '#5c7640', '#48643c', '#364f36'], grass: [1, 1, 1],
  },
  growth: {
    kinds: ['oak', 'pine', 'birch', 'blossom'], inner: [0.7, 0, 0.18, 0.12], outer: [0.2, 0.6, 0.2, 0], count: 460, mid: 0.36,
    bushes: 380, bush: ['#2c4a20', '#8c9f4a'], bushTint: [0.26, 0.2, 0.75], rocks: 220, rock: ['#6d675f', '#a9a59c'], reeds: true, far: 2600, farLeaf: 900, farLow: '#1c3020', farHigh: '#5c7040',
  },
  peaks: { forest: '#2c4a30', meadow: '#6d8248', rock: '#8c867f', dark: '#4e4a4c', snow: '#f4f7fc', haze: '#a9c0e0', snowLine: 0.5, treeLine: 0.26, tall: 1 },
  air: {}, fall: null, fountain: true, fights: {}, table: { x: 2, z: -4, r: 33, heart: [0, 0] },
};

// ------------------------------------------------------------------ the Cinder Peak

/** The mountain, its crater and the lava in it. */
export const PEAK = { x: 0, z: -68, r: 50, mouth: 12.5, lava: 33.5 };
/** Lava running down from the crater, and the river it runs into. */
export const STREAMS: number[][][] = [
  [[3, -57], [6, -50], [13, -41], [17, -31], [13, -21], [15, -9]],
  [[-5, -58], [-13, -49], [-24, -40], [-29, -28], [-25, -18], [-28, -8]],
];
const RIVER = [[-134, -22], [-100, -13], [-66, -9], [-32, -6.5], [0, -8], [30, -7], [62, -13], [98, -4], [134, -14]];
const POOL = { x: 74, z: -30, rx: 17, rz: 12 };
/** Open ground in the west, for the biggest fights. */
const PLAIN = { x: -60, z: 32, r: 27 };
const cinderShore = (x: number, z: number) => {
  const a = Math.atan2(z - POOL.z, x - POOL.x);
  return Math.min(along(x, z, RIVER) - 3.3 - 0.5 * Math.sin(x * 0.35 + z * 0.3), (Math.hypot((x - POOL.x) / POOL.rx, (z - POOL.z) / POOL.rz) - 1 - 0.08 * Math.sin(a * 3)) * POOL.rz);
};
const TORS = [[-46, -40, 8, 9], [46, -52, 9, 12], [88, 22, 10, 8], [-96, -36, 11, 13], [52, 66, 9, 7], [-22, 88, 8, 6], [-92, 70, 10, 9], [34, 96, 8, 7]];
function cinderShape(x: number, z: number) {
  const dx = x - PEAK.x, dz = z - PEAK.z, a = Math.atan2(dz, dx), d = Math.hypot(dx, dz) * (1 + 0.05 * Math.sin(a * 5 + 1) + 0.03 * Math.sin(a * 11));
  const flat = Math.min(outside(x, z, [-30, 30, 2, 78]), outside(x, z, [-5, 5, -20, 3]), Math.hypot(x - PLAIN.x, z - PLAIN.z) - PLAIN.r);
  let h = smooth(flat, 0.5, 10) * (0.9 + 1.5 * roll(x, z));
  // black tors standing out of the ash
  for (const [tx, tz, r, up] of TORS) { const k = Math.hypot(x - tx, z - tz) / (r * (1 + 0.16 * Math.sin(Math.atan2(z - tz, x - tx) * 5 + tx))); if (k < 1.5) h += up * (1 - smooth(k, 0.55, 1.05)) * (0.85 + 0.15 * Math.sin(x * 1.3) * Math.sin(z * 1.1)); }
  // the old crater wall that everything stands inside
  h += 15 * smooth(Math.hypot(x, z), PLAY_RADIUS - 6, PLAY_RADIUS + 9) * (0.7 + 0.3 * Math.sin(Math.atan2(z, x) * 13)) * rim(x, z);
  h *= rim(x, z, 124);
  if (d < PEAK.r) {
    const t = 1 - d / PEAK.r, cone = 60 * Math.pow(t, 1.5) + Math.sin(a * 17) * 0.7 * Math.min(1, t * 4) * (1 - t);
    h = Math.max(h, cone);
    if (d < PEAK.mouth + 2) h = lerp(PEAK.lava - 3, h, smooth(d, PEAK.mouth - 5, PEAK.mouth + 1.5));
  }
  for (const s of STREAMS) { const k = along(x, z, s); if (k < 3.4) h -= 1.3 * (1 - smooth(k, 0.8, 3.2)) * (d < PEAK.mouth ? 0 : 1); }
  const s = cinderShore(x, z);
  h = lerp(h, Math.min(h, -0.2), 1 - smooth(s, 1.5, 7));
  const c = 1 - smooth(s, -1.9, 1.4);
  return lerp(h, -2.6, c * c * (3 - 2 * c));
}
const ASH: Paint = {
  base: '#46403f', drifts: [[84, 74, 72], [52, 46, 48], [104, 88, 82], [36, 32, 35], [92, 62, 52]], stroke: [[150, 138, 132], [18, 14, 16]],
  shore: [66, 44, 38], worn: [70, 56, 50], road: [[92, 78, 72], [128, 112, 104], [170, 154, 146]], cobble: [14, 5, 36], mortar: [44, 38, 38],
  edge: [0.075, 0.062, 0.062], rock: [0.085, 0.07, 0.078], steep: 1, under: [[0.09, 0.07, 0.065], [0.13, 0.075, 0.055], [0.1, 0.06, 0.055], [0.07, 0.04, 0.04]],
  hills: ['#4c4544', '#443c3c', '#383132', '#2e282b'], grass: [1.5, 0.8, 0.5],
};
const BASALT = col('#5a5054'), SOOT = col('#7c6c6a'), IRON = col('#5c4a48'), RUST = col('#8a3424');

/** Six-sided columns of black rock, packed together, each a different height. */
function columns(t: Town, x: number, z: number, n: number, tall: number) {
  const b = new Builder(t.ph, x, z, rand() * 3, t.keepouts).clear(1 + Math.sqrt(n) * 0.8);
  for (let i = 0; i < n; i++) {
    const a = i * 2.4, r = Math.sqrt(i) * 0.78, h = Math.max(0.8, tall * (1 - r / (Math.sqrt(n) * 1.15)) * (0.65 + rand() * 0.6)), k = Math.max(1, Math.round(h / 1.5)), turn = turnY(rand() * 1.5);
    for (let j = 0; j < k; j++) b.box(Math.cos(a) * r, (h / k) * (j + 0.5), Math.sin(a) * r, 1.02, h / k, 1.02, TILE.stone, { tint: vary(BASALT, 0.1), density: 2, rot: turn });
  }
}
function brazier(t: Town, x: number, z: number, tint = SOOT) {
  const b = new Builder(t.ph, x, z, 0.4, t.keepouts).clear(0.8);
  b.box(0, 0.6, 0, 0.5, 1.2, 0.5, TILE.stone, { tint });
  b.box(0, 1.34, 0, 0.92, 0.28, 0.92, TILE.metal, { tint: col('#4a4244') });
  t.props.hearths.push({ on: b.box(0, 1.5, 0, 0.74, 0.12, 0.74, TILE.lava, { glow: 0.5 }), size: 0.8 });
}
function cinderTown(t: Town) {
  // nothing grows in the crater or in the streams
  t.keepouts.push({ x: PEAK.x, z: PEAK.z, radius: PEAK.mouth + 3 }, ...STREAMS.flat().map(([x, z]) => ({ x, z, radius: 1.5 })));
  const home = (x: number, z: number, yaw: number, o: Partial<HouseOpts> = {}) => {
    const { b, ridge } = house(t.ph, t.keepouts, x, z, yaw, { w: 6 + rand(), d: 4.8, rows: 3, wall: rand() < 0.5 ? TILE.brick : TILE.stone, wallTint: vary(SOOT, 0.1), roof: TILE.roof, roofTint: rand() < 0.5 ? IRON : RUST, post: TILE.stone, chimney: true, trim: col('#c8702c'), ...o });
    t.building('house', b, ridge);
  };
  home(-12, 46, H); home(12.5, 45, -H); home(-13, 56, H, { upper: { rows: 2, wall: TILE.brick, tint: SOOT } }); home(13, 56, -H); home(-14, 24, H); home(14, 35, -H, { upper: { rows: 3, wall: TILE.stone, tint: SOOT }, awning: col('#d8602c') });
  home(-25, 36, H + 0.3); home(24, 50, -H - 0.2); home(25, 22, -H, { awning: col('#d8a02c') });
  // the great forge: a hall over a pit of lava, with chimneys that glow
  {
    const b = new Builder(t.ph, 15, 13, -H, t.keepouts).clear(8), w = 12, d = 8;
    const top = shaft(b, 0, 0, w, d, 6, { tint: SOOT, thick: 0.7, panel: 2, windows: [3] });
    b.roof(w + 0.6, d, top, 0.5, TILE.roof, IRON);
    for (const s of [-1, 1]) {
      b.pillar(s * 4.4, -d / 2 - 1.2, 0, 12, 1.9, 1.9, TILE.brick, RUST);
      t.props.hearths.push({ on: b.box(s * 4.4, 12 * ROW + 0.25, -d / 2 - 1.2, 1.3, 0.5, 1.3, TILE.lava, { glow: 0.6 }), size: 1.9 });
      b.box(s * 3, 0.5, d / 2 + 1.6, 1.8, 1, 1.4, TILE.stone, { tint: BASALT });
      t.props.hearths.push({ on: b.box(s * 3, 1.08, d / 2 + 1.6, 1.4, 0.18, 1, TILE.lava, { glow: 0.55 }), size: 1.1 });
    }
    b.box(0, 0.35, d / 2 + 2.2, 1, 0.7, 1, TILE.beam); b.box(0, 0.86, d / 2 + 2.2, 1.5, 0.34, 0.6, TILE.metal, { density: 4 });
    t.building('great forge', b, 9);
  }
  // two round towers watch the bridge
  for (const s of [-1, 1]) {
    const b = new Builder(t.ph, s * 9, 3.5, 0, t.keepouts).clear(3.6);
    drum(b, 0, 0, 6, 2.4, 0, 8, TILE.stone, SOOT, { door: true, windows: 5, thick: 0.5 });
    b.box(0, 8 * ROW + 0.12, 0, 5.6, 0.24, 5.6, TILE.stone, { tint: BASALT });
    b.spire(0, 0, 8 * ROW + 0.24, 4.6, 4, RUST);
    t.building('tower', b, 11);
  }
  bridge(t, -7.5, 7.5, -8, 4.4, true, H, SOOT, BASALT);
  gate(t, 0, 68, [22, 22], [RUST, RUST], SOOT);
  // a ring of standing glass on the plain, lit from inside
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2, b = new Builder(t.ph, PLAIN.x + Math.sin(a) * 24, PLAIN.z + Math.cos(a) * 24, a, t.keepouts).clear(1.4), h = 4 + rand() * 2;
    b.box(0, h * 0.25, 0, 1.3, h / 2, 0.8, TILE.marble, { tint: col('#3a3040'), density: 2 }); b.box(0, h * 0.75, 0, 1, h / 2, 0.65, TILE.marble, { tint: col('#3a3040'), density: 2 });
    b.box(0, h * 0.55, 0.42, 0.18, h * 0.6, 0.06, TILE.lava, { glow: 0.7 });
  }
  for (const [x, z, n, h] of [[-36, 8, 12, 6], [36, 6, 14, 7], [44, 30, 10, 5], [-34, 62, 9, 5], [38, 84, 12, 6], [-86, 6, 14, 7], [-20, -22, 7, 4], [30, -20, 9, 5], [90, -2, 12, 8], [-70, 78, 12, 6], [62, 46, 8, 4]]) columns(t, x, z, n, h);
  for (const [x, z] of [[3, 60], [-3, 60], [3.4, 50], [-3.4, 50], [6.4, 40], [-6.4, 40], [-7, 28], [7, 28], [-4, 3], [4, 3], [-4, -18], [4, -18]]) brazier(t, x, z);
  for (const [x, z] of [[2.8, 55], [-2.8, 45], [2.8, 22], [-2.8, 16], [-18, 30], [19, 41]]) t.props.lamp(x, z);
  t.props.crates(8, 21, 0.3); t.props.crates(-8.5, 51, 1); t.props.barrel(-9, 41); t.props.barrel(8.4, 51); t.props.cart(-5.5, 20, 0.6); t.props.stall(-6, 36, 1.2, col('#d8602c')); t.props.stall(5.6, 31, -1.9, col('#e0a03a')); t.props.woodpile(-18, 50, 0.3);
}
const CINDER: Realm = {
  id: 'cinder', name: 'The Cinder Peak', note: 'Lava burns, and the mountain throws stones', color: '#ff8a4a', arrive: 'Do not stand in the river',
  spawn: [0, 52, 0], stand: [0, 34, 0],
  shape: cinderShape, shore: cinderShore, hill: valleyHills,
  roads: [
    { ax: 0, az: 104, bx: 0, bz: -1, w: 3.8 }, { ax: 0, az: -15, bx: 0, bz: -23, w: 3.4 }, { ax: -26, az: 34, bx: 25, bz: 34, w: 3 }, { ax: -26, az: 34, bx: -40, bz: 33, w: 2.8 }, { ax: 0, az: 13, bx: 9, bz: 13, w: 3 },
  ],
  plazas: [{ x: 0, z: 34, r: 7.5 }, { x: 0, z: 68, r: 4 }, { x: PLAIN.x, z: PLAIN.z, r: 9 }],
  build: (ph) => raise(ph, cinderTown),
  liquid: 'lava', snow: false, isles: false,
  meadow: (x, z) => 0.62 * smooth(roll(x * 1.7 + 40, z * 1.7), 0.3, 0.75) * smooth(cinderShore(x, z), 5, 14),
  paint: ASH,
  daub(g, X, px, r) {
    // old flows, darker than the ash, and red light on the banks of the new ones
    for (let i = 0; i < 260; i++) { const x = (r() - 0.5) * SIZE, z = (r() - 0.5) * SIZE, s = (1.5 + r() * 5) * px; g.fillStyle = `rgba(20,16,19,${0.15 + r() * 0.25})`; g.beginPath(); g.ellipse(X(x), X(z), s, s * (0.3 + r() * 0.5), r() * 3, 0, 6.3); g.fill(); }
    for (const s of STREAMS) for (const [w, a] of [[8, 0.12], [5.5, 0.22], [3.6, 0.5]]) { g.strokeStyle = `rgba(255,${70 + a * 60},20,${a})`; g.lineWidth = w * px; g.lineJoin = g.lineCap = 'round'; g.beginPath(); s.forEach(([x, z], i) => (i ? g.lineTo(X(x), X(z)) : g.moveTo(X(x), X(z)))); g.stroke(); }
  },
  growth: {
    kinds: ['charred', 'charred', 'bare', 'charred'], inner: [1, 1, 0, 0], outer: [1, 1, 0, 0], count: 190, mid: 0.6,
    bushes: 70, bush: ['#3a1c12', '#a85a2a'], bushTint: [0.04, 0.2, 0.6], rocks: 220, rock: ['#2c2629', '#5e5456'], reeds: false, far: 420, farLeaf: 0, farLow: '#1a1615', farHigh: '#3a3230',
  },
  peaks: { forest: '#3a322f', meadow: '#4a3e38', rock: '#564a4c', dark: '#30292d', snow: '#5a4a4a', haze: '#6a4248', snowLine: 1.5, treeLine: 0.1, tall: 0.62 },
  air: { top: '#3c2f3c', mid: '#8c5448', bottom: '#eda066', fog: '#b0705a', near: 34, far: 760, sun: '#ffb27a', sunK: 4.2, fill: '#e0b8b4', ground: '#b0603c', fillK: 2.5, cloud: '#6a5254', glow: '#ff7a3a', rise: 0.4, cover: 0.62, heavy: 0.35 },
  fall: 'ash', fountain: false, table: { x: 0, z: 16, r: 40, heart: [0, 34] },
  fights: {
    colossus: { at: [-64, 14], you: [-56, 48, 0.1] }, cinder: { at: [-64, 14], you: [-56, 48, 0.1] }, dragon: { at: [0, -44], you: [0, 52, 0] },
    duel: { at: [0, 26], you: [0, 42, 0] }, ashka: { at: [PLAIN.x, 24], you: [PLAIN.x, 40, 0] }, orrin: { at: [PLAIN.x, 24], you: [PLAIN.x, 42, 0] }, sael: { at: [PLAIN.x, 24], you: [PLAIN.x, 42, 0] },
  },
};

// ------------------------------------------------------------------ the Frostgate Pass

const TARN = { x: 17, z: -24, rx: 18, rz: 13 };
/** The middle of the pass at each step north. */
export const passMiddle = (z: number) => 10 * Math.sin(z * 0.035);
const tarn = (x: number, z: number) => { const a = Math.atan2(z - TARN.z, x - TARN.x); return (Math.hypot((x - TARN.x) / TARN.rx, (z - TARN.z) / TARN.rz) - 1 - 0.06 * Math.sin(a * 3 + 1) - 0.04 * Math.sin(a * 7)) * TARN.rz; };
function frostShape(x: number, z: number) {
  const side = x - passMiddle(z), d = Math.abs(side) + 3 * Math.sin(z * 0.11 + Math.sign(side)) + 1.6 * Math.sin(z * 0.27);
  const flat = Math.min(outside(x, z, [-27, 27, 2, 62]), outside(x, z, [-60, 50, -72, -56]));
  let h = smooth(flat, 0.5, 9) * (0.5 + 0.8 * roll(x, z));
  // the walls of the pass: a slope, a cliff, a ledge, and the crest
  // the crest breaks where the tower stands, and between it and the village, so that each can see the other
  const t = Math.min(1, Math.max(0, (x * -88 + z * 98) / 17348)), saddle = smooth(Math.hypot(x + 88 * t, z - 98 * t), 15, 38);
  const wall = 6 * smooth(d, 40, 53) + 13 * smooth(d, 51, 58) + (15 * smooth(d, 66, 78) + 9 * smooth(d, 80, 100)) * saddle;
  h += wall * (1 + 0.1 * Math.sin(z * 0.09 + side * 0.04) + 0.05 * Math.sin(z * 0.41) * Math.sin(side * 0.3)) * rim(x, z, 112);
  h *= rim(x, z, 122);
  return lerp(h, -0.35, 1 - smooth(tarn(x, z), -0.6, 1.6));
}
const LOG = col('#c98a58'), FROSTED = col('#eef5ff'), COLDSTONE = col('#c4d2e2'), PINE = col('#3f5f52');

/** A spike of ice, a little out of true. */
function spike(t: Town, x: number, z: number, h: number, w: number, lean = 0.1) {
  const b = new Builder(t.ph, x, z, rand() * 6, t.keepouts).clear(w), n = Math.max(2, Math.round(h / 1.3));
  for (let i = 0; i < n; i++) { const k = i / n, s = w * (1 - k * 0.8), y = (h / n) * (i + 0.5); b.box(y * lean, y, 0, s, h / n, s * 0.85, TILE.ice, { tint: vary(col('#a8dcf6'), 0.1), glow: 0.12, rot: turnY(i * 0.35), density: 0.9 }); }
}
function campfire(t: Town, x: number, z: number) {
  const b = new Builder(t.ph, x, z, 0, t.keepouts).clear(1.6);
  for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283; b.box(Math.cos(a) * 0.8, 0.14, Math.sin(a) * 0.8, 0.4, 0.28, 0.34, TILE.stone, { tint: vary(COLDSTONE, 0.1), rot: turnY(-a) }); }
  for (let i = 0; i < 3; i++) b.box(0, 0.16 + i * 0.14, 0, 1.1, 0.16, 0.18, TILE.beam, { rot: turnY(i * 1.05), density: 0.6 });
  t.props.hearths.push({ on: b.box(0, 0.56, 0, 0.42, 0.14, 0.42, TILE.lava, { glow: 0.5, density: 0.4 }), size: 1 });
}
function frostTown(t: Town) {
  const lodge = (x: number, z: number, yaw: number, o: Partial<HouseOpts> = {}) => {
    const { b, ridge } = house(t.ph, t.keepouts, x, z, yaw, { w: 6 + rand(), d: 4.8, rows: 3, wall: TILE.planks, wallTint: vary(LOG, 0.1), roof: TILE.plaster, roofTint: vary(FROSTED, 0.03), pitch: 0.85, chimney: true, trim: [PINE, RUST, col('#35508a')][Math.floor(rand() * 3)], ...o });
    t.building('lodge', b, ridge);
  };
  lodge(-12, 44, H); lodge(12, 45, -H); lodge(-13, 33, H); lodge(13.5, 33, -H, { upper: { rows: 2, wall: TILE.planks, tint: LOG } }); lodge(-12, 21, H + 0.2); lodge(24, 40, -H); lodge(-24, 40, H - 0.2); lodge(23, 24, -H + 0.3); lodge(-13, 55, H, { awning: col('#c8432a') });
  {
    // the long hall
    const { b, ridge } = house(t.ph, t.keepouts, 12, 18, -H, { w: 11, d: 7, rows: 4, wall: TILE.planks, wallTint: LOG, roof: TILE.plaster, roofTint: FROSTED, pitch: 1, chimney: true, doorW: 2, trim: RUST, post: TILE.beam });
    for (const s of [-1, 1]) b.box(s * 5.9, ridge + 0.5, 0, 0.24, 1.7, 0.24, TILE.beam, { rot: tilt(0, 0, -s * 0.5), density: 0.6 });
    t.building('long hall', b, ridge);
  }
  // the Frostgate: a wall from cliff to cliff, with one way through
  const mid = -8, z = -64, high = 1.25, rows = 8, y = rows * high;
  for (const s of [-1, 1]) {
    const b = new Builder(t.ph, mid + s * 8.5, z, 0, t.keepouts).clear(5.6);
    const top = shaft(b, 0, 0, 7.4, 7.4, 13, { tint: COLDSTONE, thick: 0.9, panel: 2.3, rowH: high, windows: [4, 8], door: false });
    b.box(0, top + 0.2, 0, 8.6, 0.4, 8.6, TILE.stone, { tint: COLDSTONE });
    for (const e of [-1, 1]) { battlements(b, -4, e * 3.9, 4, e * 3.9, top + 0.4, COLDSTONE); battlements(b, e * 3.9, -3, e * 3.9, 3, top + 0.4, COLDSTONE); }
    b.spire(0, 0, top + 0.4, 6.4, 7, col('#4a6a8c'));
    flag(b, 0, top + 7.4, 0, col('#c8382c'), 3.2);
    b.box(0, 7, 3.85, 2, 7, 0.08, TILE.cloth, { tint: col('#2f5a8a'), density: 0.3 });
    t.building('gate tower', b, 24);
    const w = new Builder(t.ph, mid, z, 0, t.keepouts), x0 = s * 12.4, x1 = s * (s < 0 ? 44 : 50);
    w.wall(x0, 0, x1, 0, 0, rows, TILE.stone, { thick: 1.5, panel: 2.5, rowH: high, tint: COLDSTONE });
    battlements(w, Math.min(x0, x1), 0.5, Math.max(x0, x1), 0.5, y, COLDSTONE);
    for (let d = 2; d < Math.abs(x1 - x0); d += 3) w.clear(2.4, x0 + s * d, 0);
    for (let d = 6; d < 30; d += 5) { w.box(x0 + s * d, y + 0.35, -0.3, 1.3, 0.7, 0.8, TILE.plaster, { tint: FROSTED, density: 0.3 }); w.box(x0 + s * (d + 1), y - 1.2 - rand(), 0.95, 0.35, 2 + rand() * 1.6, 0.35, TILE.ice, { tint: col('#bfe8fa'), density: 0.6 }); }
    t.building('great wall', w, y);
  }
  {
    const b = new Builder(t.ph, mid, z, 0, t.keepouts);
    for (const s of [-1, 1]) b.pillar(s * 4.1, 0, 0, 7, 1.2, 2.6, TILE.stone, COLDSTONE);
    b.box(0, 7 * ROW + 0.7, 0, 9.4, 1.4, 2.4, TILE.stone, { tint: COLDSTONE });
    for (let i = -3; i <= 3; i++) b.box(i * 1, 7 * ROW - 0.9, 0, 0.16, 1.8, 0.16, TILE.metal, { density: 2 });
    b.box(0, 7 * ROW + 0.75, 1.25, 1.1, 1.1, 0.12, TILE.ice, { tint: col('#7fd8ff'), glow: 1.4, rot: tilt(0, 0, 0.785) });
    t.building('gate', b, 7);
  }
  // somebody left a very large sword in the ice
  {
    const b = new Builder(t.ph, TARN.x, TARN.z, 0.5, t.keepouts), steel = col('#d4e2ee');
    b.box(0, -0.1, 0, 4.4, 0.7, 3.4, TILE.ice, { tint: col('#9fd4ee'), rot: turnY(0.3) });
    for (let i = 0; i < 5; i++) b.box(i * 0.22, 1.2 + i * 1.9, 0, 1.5 + i * 0.04, 1.94, 0.34, TILE.metal, { tint: vary(steel, 0.04), density: 3, rot: tilt(0, 0, -0.115) });
    b.box(1.18, 10.2, 0, 5, 0.6, 0.7, TILE.metal, { tint: col('#c8a050'), density: 3, rot: tilt(0, 0, -0.115) });
    b.box(1.38, 11.9, 0, 0.55, 2.9, 0.55, TILE.cloth, { tint: col('#6a2a24'), density: 1.5, rot: tilt(0, 0, -0.115) });
    b.box(1.58, 13.7, 0, 0.95, 0.95, 0.95, TILE.ice, { tint: col('#6fd0ff'), glow: 1.5, rot: tilt(0.6, 0.6, 0) });
    t.building('sword', b, 14);
  }
  // a waterfall that stopped
  for (let i = 0; i < 11; i++) { const zz = 2 + i * 1.5, x = passMiddle(zz) - 39.5 - Math.sin(i * 1.3) * 0.7; spike(t, x, zz, 7 + 4 * Math.sin((i / 10) * Math.PI) + rand() * 2, 1.7, -0.16 + rand() * 0.05); }
  for (const [x, zz, h, w] of [[-20, -30, 5, 1.6], [-22, -27.5, 3.4, 1.2], [-17.5, -31.5, 2.6, 1], [38, -36, 6, 1.9], [35.5, -38, 3.6, 1.2], [34, -8, 4, 1.4], [-32, -10, 5, 1.6], [-30, -12, 3, 1.1], [30, 70, 5, 1.6], [-22, 76, 6, 1.8], [-19.5, 78, 3.4, 1.2], [10, 84, 4, 1.4], [-34, -84, 7, 2], [16, -90, 6, 1.9], [19, -88, 3.6, 1.3]]) spike(t, x, zz, h, w, rand() * 0.2 - 0.1);
  for (const [x, zz] of [[-4, 12], [3, 38], [-20, 28], [-13, -52], [-3, -52]]) campfire(t, x, zz);
  for (const [x, zz] of [[2.8, 57], [-2.8, 49], [2.8, 29], [-2.8, 27], [-3, 6], [4, 6], [-12, -48], [-4, -48], [19, 34], [-19, 35]]) t.props.lamp(x, zz);
  t.props.woodpile(-7.5, 38, 0.2); t.props.woodpile(7.6, 40, 1.4); t.props.woodpile(18.6, 13, 0.3); t.props.crates(-7.4, 26, 0.5); t.props.barrel(7.6, 26); t.props.barrel(-8, 49); t.props.bench(1, 36.4, 0.2); t.props.bench(5.2, 38.4, -1.4); t.props.cart(6, 52, 0.5); t.props.fence(-28, 16, -18, 14); t.props.stall(-6, 32, 1.4, col('#35708a'));
}
const FROST: Realm = {
  id: 'frost', name: 'The Frostgate Pass', note: 'Ice underfoot, and snow that comes down the walls', color: '#9fdcff', arrive: 'Listen for the mountain',
  spawn: [0, 48, 0], stand: [0, 10, 0],
  shape: frostShape, shore: () => 40, hill: (x, z) => valleyHills(x, z) * 1.35,
  roads: [{ ax: 0, az: 104, bx: 0, bz: 4, w: 3.6 }, { ax: 0, az: 4, bx: -6, bz: -24, w: 3.2 }, { ax: -6, az: -24, bx: -8, bz: -104, w: 3.4 }, { ax: -24, az: 36, bx: 24, bz: 36, w: 2.4 }],
  plazas: [{ x: 0, z: 37, r: 6.5 }],
  build: (ph) => raise(ph, frostTown),
  liquid: 'none', snow: true, isles: false,
  ice: (x, z) => 1 - smooth(tarn(x, z), -0.9, 0.1),
  meadow: (x, z) => (tarn(x, z) < 1.5 ? 0 : 0.6 * smooth(roll(x * 2 + 9, z * 2), 0.45, 0.85)),
  paint: {
    base: '#dfe9f4', drifts: [[255, 255, 255], [196, 214, 234], [236, 244, 252], [208, 222, 238], [250, 246, 240]], stroke: [[255, 255, 255], [158, 182, 210]],
    shore: [200, 220, 236], worn: [168, 160, 156], road: [[176, 178, 186], [206, 208, 214], [236, 240, 246]], cobble: [212, 8, 58], mortar: [186, 196, 208],
    edge: [0.72, 0.8, 0.9], rock: [0.2, 0.22, 0.27], steep: 1, under: [[0.55, 0.64, 0.75], [0.3, 0.24, 0.2], [0.3, 0.31, 0.35], [0.18, 0.2, 0.25]],
    hills: ['#dfe8f2', '#cfdcea', '#bccfe2', '#e8f0f8'], grass: [2.6, 2.8, 3.2],
  },
  growth: {
    kinds: ['snowpine', 'snowpine', 'bare', 'snowpine'], inner: [0.4, 0.4, 0.2, 0], outer: [0.5, 0.5, 0.05, 0], count: 420, mid: 0.4,
    bushes: 150, bush: ['#7f9ab0', '#ffffff'], bushTint: [0.56, 0.1, 0.8], rocks: 200, rock: ['#59616e', '#e4ecf5'], reeds: false, far: 2400, farLeaf: 0, farLow: '#3f6670', farHigh: '#f0f8ff',
  },
  peaks: { forest: '#8aa4b8', meadow: '#c4d4e4', rock: '#6f7a90', dark: '#4c566c', snow: '#cfdcf0', haze: '#b4cae8', snowLine: 0.26, treeLine: 0.14, tall: 1.25 },
  air: { top: '#4a86cc', mid: '#9cc4e8', bottom: '#e6eef8', fog: '#d8e4f2', near: 34, far: 640, sun: '#ffe9cc', sunK: 2.7, fill: '#c4dcff', ground: '#b4c4dc', fillK: 1.05, cloud: '#ffffff', glow: '#ffd8a8', rise: 0.42, cover: 0.4 },
  fall: 'snow', fountain: false, table: { x: 2, z: 8, r: 42, heart: [0, 34] },
  fights: {
    colossus: { at: [-8, -44], you: [0, -2, 0] }, cinder: { at: [-8, -44], you: [0, -2, 0] }, dragon: { at: [-8, -56], you: [0, 30, 0] }, duel: { at: [0, 28], you: [0, 46, 0] },
    ashka: { at: [-12, -26], you: [-10, -8, 0] }, maren: { at: [17, -26], you: [6, -6, -0.45] }, orrin: { at: [-12, -26], you: [-10, -6, 0] }, sael: { at: [-12, -26], you: [-10, -6, 0] },
  },
};

// ------------------------------------------------------------------ the Skyward Isles

export interface Isle { x: number; z: number; r: number; y: number }
export const ISLES: Isle[] = [
  { x: 0, z: 4, r: 41, y: 0 }, { x: -4, z: -78, r: 19, y: 8 }, { x: 80, z: -8, r: 18, y: 4 }, { x: -80, z: 12, r: 17, y: 6 },
  { x: 50, z: -60, r: 10, y: 15 }, { x: -56, z: -54, r: 11, y: 12 }, { x: 58, z: 62, r: 14, y: -2 }, { x: -52, z: 70, r: 12, y: 4 },
];
/** How far it is from the middle of an isle to its edge, in a direction. */
export const isleEdge = (i: Isle, a: number) => i.r * (1 + 0.07 * Math.sin(a * 3 + i.x) + 0.045 * Math.sin(a * 7 + i.z) + 0.03 * Math.sin(a * 13 + i.r));
/** Where the air rises: x, z, and how high it carries you. */
export const VENTS: [number, number, number][] = [[37, -31, 22], [-38, -26, 20], [-32, 41, 13], [6, 49.5, 14], [66, -22, 22], [-66, -4, 19], [-20, -70, 20], [15, -64, 21], [44, 50, 10], [-40, 62, 12]];
/** The bridges, from landing to landing. */
type Landing = [number, number, number];
const BRIDGES: [Landing, Landing][] = [[[39.2, 0, -1], [63.6, 4, -7]], [[-39, 0, 6], [-65, 6, 11]], [[-1, 0, -34.6], [-3, 8, -59.3]], [[30.8, 0, 28.4], [49, -2, 53.2]]];
const isleAt = (x: number, z: number) => ISLES.find((i) => Math.hypot(x - i.x, z - i.z) < isleEdge(i, Math.atan2(z - i.z, x - i.x)));
function islesShape(x: number, z: number) {
  const i = isleAt(x, z);
  if (!i) return -60;
  const inward = 1 - Math.hypot(x - i.x, z - i.z) / isleEdge(i, Math.atan2(z - i.z, x - i.x));
  // the turf rounds off toward the edge, but not where a bridge lands
  const landing = 1 - smooth(Math.min(...BRIDGES.flat().map(([bx, , bz]) => Math.hypot(x - bx, z - bz))), 4.6, 6.4);
  return i.y + (1 - landing) * ((i.r > 30 ? 0.7 * roll(x, z) * (1 - smooth(inward, 0.1, 0.24)) * smooth(inward, 0, 0.05) : 0) - 0.35 * (1 - smooth(inward * i.r, 0, 1.6)));
}
const MARBLE = col('#f6f2ea'), SKYBLUE = col('#4a7fc0'), LILAC = col('#a884d8');

/** A bridge of planks hung on ropes between two places at different heights. */
function span(t: Town, a: [number, number, number], b: [number, number, number]) {
  const [low, top] = a[1] <= b[1] ? [a, b] : [b, a], dx = top[0] - low[0], dz = top[2] - low[2], L = Math.hypot(dx, dz), up = top[1] - low[1];
  t.ph.lift = low[1];
  const s = new Builder(t.ph, low[0], low[2], Math.atan2(-dz, dx), t.keepouts), n = Math.round(L / 0.95), sag = Math.min(1.6, L * 0.05);
  // level over solid ground at both ends, so that there is no step up onto it or off it
  const y = (k: number) => { const m = 3 / L, q = Math.max(0, Math.min(1, (k - m) / (1 - 2 * m))); return up * q - sag * 4 * q * (1 - q) + 0.03; };
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n, pitch = Math.atan2(y((i + 1) / n) - y(i / n), L / n), rot = tilt(0, 0, pitch), w = Math.hypot(L / n, y((i + 1) / n) - y(i / n));
    s.box(k * L, y(k), 0, w - 0.02, 0.16, 2.3, TILE.planks, { tint: vary(col('#e0b88a'), 0.12), rot, density: 0.5 });
    for (const e of [-1, 1]) {
      if (i % 3 === 0) s.box(k * L, y(k) + 0.55, e * 1.05, 0.1, 1.1, 0.1, TILE.beam, { density: 0.5 });
      s.box(k * L, y(k) + 1.02, e * 1.05, w + 0.04, 0.07, 0.07, TILE.hay, { rot, density: 0.3 });
    }
  }
  t.building('bridge', s, 2);
  t.ph.lift = 0;
}
function crystal(t: Town, x: number, z: number, tint: string, s = 1) {
  const b = new Builder(t.ph, x, z, rand() * 3, t.keepouts).clear(1.2 * s);
  b.box(0, 0.2 * s, 0, 1.7 * s, 0.4 * s, 1.7 * s, TILE.marble, { tint: MARBLE });
  b.box(0, 1.5 * s, 0, 0.7 * s, 2.3 * s, 0.7 * s, TILE.ice, { tint: col(tint), glow: 1.4, rot: turnY(0.6) });
  b.box(0.6 * s, 0.85 * s, 0.2 * s, 0.36 * s, 1 * s, 0.36 * s, TILE.ice, { tint: col(tint), glow: 1.4 });
  b.box(-0.5 * s, 0.75 * s, -0.4 * s, 0.32 * s, 0.8 * s, 0.32 * s, TILE.ice, { tint: col(tint), glow: 1.4 });
}
function islesTown(t: Town) {
  const on = (k: number, plan: (x: number, z: number) => void) => { const i = ISLES[k]; t.ph.lift = i.y; plan(i.x, i.z); t.ph.lift = 0; };
  waters(t);
  dwelling(t, -13, -11, 2.3, 'tall'); dwelling(t, 14, -12, -2.3, 'shop'); dwelling(t, -17, 3, H, 'shop'); dwelling(t, 17.5, 3, -H, 'tall'); dwelling(t, -13.5, 17, 0.9); dwelling(t, 14, 17, -0.9); dwelling(t, -27, -6, 1.8); dwelling(t, 27, -7, -1.8); dwelling(t, -26, 14, 1.2, 'tall'); dwelling(t, 27, 14, -1.3); dwelling(t, 9, 30, -2.6); dwelling(t, -9.5, 30, 2.6, 'shop');
  // a bell tower at the north end
  {
    const b = new Builder(t.ph, 7.5, -24, 0, t.keepouts).clear(3.4), top = shaft(b, 0, 0, 4, 4, 9, { tint: MARBLE, tile: TILE.marble, windows: [4], panel: 2 });
    b.box(0, top + 0.12, 0, 5, 0.24, 5, TILE.marble, { tint: MARBLE });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 1.8, top + 1.45, sz * 1.8, 0.45, 2.4, 0.45, TILE.marble, { tint: MARBLE });
    b.box(0, top + 2.8, 0, 4.6, 0.3, 4.6, TILE.marble, { tint: MARBLE });
    b.box(0, top + 1.9, 0, 1.1, 1.3, 1.1, TILE.metal, { tint: col('#e8b84a'), density: 3 });
    b.spire(0, 0, top + 2.95, 4.4, 4.4, SKYBLUE);
    t.building('bell tower', b, 17);
  }
  // the temple of the winds, on its own isle
  on(1, (x, z) => {
    const b = new Builder(t.ph, x, z - 2, 0, t.keepouts).clear(10), n = 12, r = 7.6, h = 7;
    for (let i = 0; i < 3; i++) b.box(0, 0.12 + i * 0.24, 0, 19 - i * 1.4, 0.24, 19 - i * 1.4, TILE.marble, { tint: vary(MARBLE), rot: turnY(i * 0.0) });
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * 6.283, px = Math.sin(a) * r, pz = Math.cos(a) * r;
      for (let j = 0; j < 4; j++) b.box(px, 0.72 + (h / 4) * (j + 0.5), pz, 0.95 - j * 0.05, h / 4, 0.95 - j * 0.05, TILE.marble, { tint: vary(MARBLE), rot: turnY(a), density: 2.2 });
      b.box(Math.sin((i / n) * 6.283) * r, 0.72 + h + 0.4, Math.cos((i / n) * 6.283) * r, 4.3, 0.8, 1.3, TILE.marble, { tint: vary(MARBLE), rot: turnY((i / n) * 6.283) });
    }
    for (let i = 0; i < 7; i++) b.box(0, 0.72 + h + 1 + i * 0.55, 0, 16.4 * Math.cos((i / 7) * 1.5), 0.55, 16.4 * Math.cos((i / 7) * 1.5), TILE.roof, { tint: vary(SKYBLUE), rot: turnY(i * 0.4), density: 0.5 });
    b.box(0, 1.1, 0, 2, 0.8, 2, TILE.marble, { tint: MARBLE });
    b.box(0, 3.4, 0, 1, 3.2, 1, TILE.ice, { tint: col('#c8b4ff'), glow: 1.5, rot: tilt(0.2, 0.7, 0.2) });
    t.building('temple', b, 12);
    for (const [cx, cz] of [[-9, 11], [9, 11]]) crystal(t, x + cx, z + cz, '#c8b4ff', 0.8);
  });
  on(2, (x, z) => { windmill(t, x + 5, z - 5, -2.2, LILAC); dwelling(t, x + 4, z + 9, -2.6); t.props.hay(x - 3, z - 8, 0.4, 2); t.props.hay(x - 5, z - 6.5, 1); t.props.cart(x - 6, z + 6, 0.4); t.props.fence(x - 9, z - 11, x + 1, z - 13); });
  on(3, (x, z) => {
    const b = new Builder(t.ph, x - 3, z, H, t.keepouts).clear(5.5);
    drum(b, 0, 0, 8, 4, 0, 6, TILE.stone, MARBLE, { door: true, windows: 3 });
    b.box(0, 6 * ROW + 0.15, 0, 8.8, 0.3, 8.8, TILE.stone, { tint: MARBLE });
    for (let i = 0; i < 5; i++) { const w = 7.6 * Math.cos((i / 5) * 1.45); b.box(0, 6 * ROW + 0.3 + (i + 0.5) * 0.8, 0, w, 0.8, w, TILE.metal, { tint: vary(col('#7ab0a4')), rot: turnY(i * 0.39), density: 1 }); }
    b.box(0, 6 * ROW + 3.6, 3.4, 0.8, 0.8, 5, TILE.metal, { tint: col('#d8b45a'), rot: tilt(-0.6, 0, 0), density: 2 });
    t.building('observatory', b, 11);
    dwelling(t, x + 5, z + 9, -2.2); t.props.lamp(x + 8, z - 2);
  });
  on(4, (x, z) => { crystal(t, x, z, '#ff9ad0', 1.7); for (let i = 0; i < 5; i++) { const a = i * 1.257; new Builder(t.ph, x + Math.cos(a) * 5.5, z + Math.sin(a) * 5.5, -a, t.keepouts).clear(1).pillar(0, 0, 0, 3 - (i % 2), 0.8, 0.8, TILE.marble, MARBLE); } });
  on(5, (x, z) => { crystal(t, x, z, '#7fe0ff', 1.7); for (let i = 0; i < 5; i++) { const a = i * 1.257 + 0.5; new Builder(t.ph, x + Math.cos(a) * 6, z + Math.sin(a) * 6, -a, t.keepouts).clear(1).pillar(0, 0, 0, 2 + (i % 2), 0.8, 0.8, TILE.marble, MARBLE); } });
  on(6, (x, z) => { dwelling(t, x + 3, z + 4, 2.4, 'tall'); dwelling(t, x - 6, z + 6, 2.6); t.props.woodpile(x + 6, z - 5, 0.4); t.props.crates(x - 3, z - 6, 0.7); t.props.bench(x - 7, z - 3, 1.2); t.props.lamp(x - 1, z - 1); });
  on(7, (x, z) => { crystal(t, x + 1, z, '#ffd070', 1.4); t.props.bench(x - 4, z - 4, 0.8); t.props.bench(x + 5, z - 4, -0.8); });
  for (const [a, b] of BRIDGES) span(t, a, b);
  t.props.stall(-5.6, 6, 2.2, col('#58b070')); t.props.stall(5.6, 7, -2.3, col('#e8563a')); t.props.crates(-8, 11, 0.4); t.props.barrel(8.4, 11); t.props.bench(-3, -7, -0.3); t.props.bench(3, 9.6, 3); t.props.cart(4.6, 22, 1.2);
  for (const [x, z] of [[2.8, 14], [-2.8, 14], [2.8, 24], [-2.8, 24], [9, 1], [-9, 1], [2.8, -12], [-2.8, -12], [2.4, -32], [-2.8, -32], [35, 1], [-35, 4]]) t.props.lamp(x, z);
}
const SKYWARD: Realm = {
  id: 'isles', name: 'The Skyward Isles', note: 'Rising air lifts you. Mind the edge, or use it', color: '#c8baff', arrive: 'Step into the rising air',
  spawn: [0, 36, 0], stand: [0, 12, 0],
  shape: islesShape, shore: () => 40, hill: () => 0,
  roads: [
    { ax: 0, az: 41, bx: 0, bz: 5, w: 3.6 }, { ax: 0, az: -5, bx: -1, bz: -35, w: 3.2 }, { ax: 5, az: 0, bx: 39, bz: -1, w: 3 }, { ax: -5, az: 1, bx: -39, bz: 6, w: 3 }, { ax: 8, az: 8, bx: 31, bz: 29, w: 2.2 },
    { ax: -3, az: -61, bx: -4, bz: -70, w: 3 }, { ax: 64, az: -7, bx: 82, bz: -7, w: 2.6 }, { ax: -65, az: 11, bx: -76, bz: 12, w: 2.6 }, { ax: 49, az: 53, bx: 58, bz: 62, w: 2.2 },
  ],
  plazas: [{ x: 0, z: 0, r: 8.5 }, { x: 0, z: 36, r: 3.6 }, { x: -4, z: -80, r: 10.5 }],
  build: (ph) => raise(ph, islesTown),
  liquid: 'none', snow: false, isles: true,
  meadow: () => 1,
  paint: {
    ...EMBERFALL.paint, base: '#648a44', drifts: [[128, 160, 78], [76, 118, 66], [156, 166, 88], [94, 138, 76], [176, 176, 100]], stroke: [[200, 208, 128], [32, 62, 38]],
    rock: [0.42, 0.36, 0.36], steep: 1, under: [[0.3, 0.2, 0.13], [0.46, 0.34, 0.26], [0.5, 0.42, 0.42], [0.36, 0.32, 0.4]], grass: [1, 1.12, 1],
  },
  growth: {
    kinds: ['azure', 'pine', 'gold', 'blossom'], inner: [0.3, 0, 0.3, 0.4], outer: [0.4, 0, 0.3, 0.3], count: 74, mid: 1,
    bushes: 170, bush: ['#2a5a40', '#a0bc68'], bushTint: [0.3, 0.2, 0.75], rocks: 60, rock: ['#7d706e', '#c8bcb4'], reeds: false, far: 0, farLeaf: 0, farLow: '#0d3626', farHigh: '#3f8a4c',
  },
  peaks: null,
  air: { top: '#2a62c8', mid: '#7ab8f4', bottom: '#d6e2fa', fog: '#cddcf6', near: 70, far: 900, sun: '#ffe2b8', sunK: 3.2, fill: '#cdd8ff', ground: '#b8a8c4', fillK: 1.25, cloud: '#ffffff', glow: '#ffd0a0', rise: 0.5, cover: 0.42 },
  fall: null, fountain: true, table: { x: 0, z: 4, r: 44, heart: [0, 6] },
  fights: {
    colossus: { at: [0, -20], you: [0, 34, 0] }, cinder: { at: [0, -20], you: [0, 34, 0] }, dragon: { at: [0, -50], you: [0, 34, 0] }, duel: { at: [0, -6], you: [0, 16, 0] },
    ashka: { at: [76, -12], you: [76, 4, 0] }, orrin: { at: [0, -14], you: [0, 14, 0] }, sael: { at: [0, -14], you: [0, 14, 0] },
  },
};

// ------------------------------------------------------------------ the city

const CITY: Realm = {
  id: 'city', name: 'Glasshaven', note: 'Towers, traffic, crowds. All of it can fall', color: '#8fd0ff', arrive: 'Mind the traffic',
  spawn: [0, -58, Math.PI], stand: [0, -14, Math.PI], city: true,
  shape: () => 0, shore: () => 40, hill: () => 0,
  roads: [{ ax: 0, az: 24, bx: 0, bz: 6, w: 3.2 }, { ax: 0, az: -6, bx: 0, bz: -24, w: 3.2 }, { ax: 6, az: 0, bx: 24, bz: 0, w: 3.2 }, { ax: -24, az: 0, bx: -6, bz: 0, w: 3.2 }],
  plazas: [{ x: 0, z: 0, r: 9 }],
  build: (ph) => raise(ph, downtown),
  liquid: 'none', snow: false, isles: false,
  meadow: (x, z) => 1 - smooth(Math.max(Math.abs(x), Math.abs(z)), 22.6, 23.6),
  paint: {
    ...EMBERFALL.paint, base: '#62803a', worn: [120, 116, 108], road: [[168, 156, 136], [196, 186, 166], [222, 214, 198]], cobble: [30, 5, 60], mortar: [120, 118, 114],
    edge: [0.2, 0.2, 0.2], under: [[0.12, 0.115, 0.11], [0.3, 0.24, 0.18], [0.36, 0.34, 0.33], [0.2, 0.2, 0.22]], hills: ['#8b8b88', '#858584', '#7e7f80', '#90908c'],
  },
  growth: {
    kinds: ['oak', 'birch', 'blossom', 'gold'], inner: [0.5, 0.2, 0.2, 0.1], outer: [1, 0, 0, 0], count: 26, mid: 1, planted: STREET_TREES,
    bushes: 40, bush: ['#2c4a20', '#8c9f4a'], bushTint: [0.26, 0.2, 0.75], rocks: 0, rock: ['#6d675f', '#a9a59c'], reeds: false, far: 0, farLeaf: 0, farLow: '#1c3020', farHigh: '#5c7040',
  },
  peaks: null,
  air: { top: '#2f6cc0', mid: '#86b6e4', bottom: '#dce6ee', fog: '#cad8e6', near: 60, far: 720, sun: '#ffe6c4', sunK: 3, fill: '#c8d8f4', ground: '#a8a49c', fillK: 1.15, cloud: '#ffffff', glow: '#ffd8a8', rise: 0.62, cover: 0.36 },
  fall: null, fountain: true, table: { x: 0, z: 0, r: 64, heart: [0, 0], turn: Math.PI / 4 },
  fights: {
    colossus: { at: [0, 46], you: [0, -4, Math.PI] }, cinder: { at: [0, 46], you: [0, -4, Math.PI] }, dragon: { at: [0, 60], you: [0, -14, Math.PI] }, duel: { at: [0, 10], you: [0, -14, Math.PI] },
    ashka: { at: [0, 14], you: [0, -14, Math.PI] }, maren: { at: [0, 14], you: [0, -14, Math.PI] }, orrin: { at: [0, 14], you: [0, -14, Math.PI] }, sael: { at: [0, 14], you: [0, -14, Math.PI] },
  },
};

// ------------------------------------------------------------------ the player's own village

const brook = (x: number, z: number) => along(x, z, BROOK) - 2.1 - 0.3 * Math.sin(z * 0.4 + x * 0.2);
const KNOLL = { x: -20, z: -18, r: 7, up: 2.6 };
/** Level ground to build on, with a brook along one side and a low hill behind. */
function ownShape(x: number, z: number) {
  const d = Math.hypot(x, z);
  let h = smooth(d, 34, 60) * (0.8 + 1.4 * roll(x, z));
  h += KNOLL.up * (1 - smooth(Math.hypot(x - KNOLL.x, z - KNOLL.z), KNOLL.r, KNOLL.r + 7));
  h *= rim(x, z, 116);
  const s = brook(x, z);
  h = lerp(h, Math.min(h, -0.1), 1 - smooth(s, 0.8, 4));
  const c = 1 - smooth(s, -1.8, 1.1);
  return lerp(h, -2.2, c * c * (3 - 2 * c));
}
const OWN: Realm = {
  ...EMBERFALL, id: 'own', made: true, name: 'Your Own Village', note: 'Whatever you have built on the table, at its full size', color: '#ffc8e0', arrive: 'You built this',
  spawn: [0, 30, 0], stand: [0, 12, 0], shape: ownShape, shore: brook,
  roads: [{ ax: 0, az: 98, bx: 0, bz: 6, w: 3.2 }, { ax: 0, az: -6, bx: 0, bz: -30, w: 2.6 }, { ax: -30, az: 3, bx: 62, bz: 3, w: 2.6 }], plazas: [{ x: 0, z: 0, r: 8 }],
  build: (ph) => buildOwn(ph, ownShape),
  growth: { ...EMBERFALL.growth, count: 330, mid: 0 }, table: { x: 0, z: 0, r: 33, heart: [0, 0] },
};

/** The valley of a town that grows: the same ground, empty but for one cottage. How much of it is on the table depends on how much land the town has (see `Stead`). */
const STEAD: Realm = {
  ...OWN, id: 'stead', name: 'Hearthvale', note: 'A town that grows, one cottage at a time', color: '#ffd98a', arrive: 'They call it home',
  roads: [{ ax: 0, az: 98, bx: 0, bz: 6, w: 2.8 }], plazas: [{ x: 0, z: 0, r: 6 }],
  build: (ph) => buildOwn(ph, ownShape, 'stead'), table: { x: 0, z: 0, r: 18, heart: [0, 0] },
};

export const REALMS: Realm[] = [EMBERFALL, CINDER, FROST, SKYWARD, CITY, OWN];
/** `REALMS` are the maps that can be picked. This one is only reached by playing it. */
export const realm = (id: string | null): Realm => (id === 'stead' ? STEAD : REALMS.find((r) => r.id === id) ?? EMBERFALL);
/** Makes this the map that everything reads from. What stands on it has to be built again afterwards. */
export function settle(id: RealmId) { land.now = realm(id); }
settle('emberfall');
