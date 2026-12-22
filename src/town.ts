import * as THREE from 'three';
import { TILE } from './atlas';
import { Builder, col, gate, house, rand, ROW, Spinner, THICK, vary, windmill, X_AXIS, Y_AXIS, type HouseOpts, type Town } from './build';

/**
 * The districts around the old town:
 *   north  the castle, behind a green wide enough for something very large
 *   east   the guild quarter, its square and market hall; the arena; the aqueduct
 *   south  the road between the gates, the harbour, the farms
 *   west   over the bridges: the mill, the baths, the observatory, the old stones
 */
const H = Math.PI / 2;
const turnX = (a: number) => new THREE.Quaternion().setFromAxisAngle(X_AXIS, a);
const turnY = (a: number) => new THREE.Quaternion().setFromAxisAngle(Y_AXIS, a);
const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];

const WHITE = col('#ffffff'), STONE = col('#f1ead9'), PALE = col('#e6e2da');
const WALLS = ['#fff3d6', '#ffc2b4', '#cfeac0', '#ffd98a', '#c4def6', '#ffc890', '#f2e4ff', '#ffe9c2'].map(col);
const ROOFS = ['#c8432a', '#b85c2c', '#3f6fae', '#4f9050', '#6f7684', '#93486f', '#2f8f8a', '#8f3a2a'].map(col);
const TRIMS = ['#2f8f8a', '#35508a', '#a63a3a', '#3f7a48', '#6a4a8a'].map(col);
const CLOTHS = ['#e8563a', '#f0c040', '#4a8fd8', '#58b070', '#b468c8'].map(col);
/** Lifts the dark plank and rock textures: sun-bleached wood, lichened stone. */
const LIGHT = col('#fff0d8').multiplyScalar(1.7), LICHEN = col('#a3b48e');
const SLATE = col('#6f7684'), STRAW = col('#fff0c0');

/** An ordinary house, each a little different. `tall` ones have a second or third storey. */
export function dwelling(t: Town, x: number, z: number, yaw: number, kind: 'cottage' | 'tall' | 'shop' = 'cottage') {
  const wall = pick([TILE.timber, TILE.timber, TILE.plaster, TILE.plaster, TILE.stone, TILE.brick]);
  const solid = wall === TILE.stone || wall === TILE.brick;
  const tint = solid ? WHITE : pick(WALLS);
  const thatch = kind === 'cottage' && rand() < 0.3;
  const o: HouseOpts = {
    w: kind === 'tall' ? 5 + rand() * 0.6 : 5.6 + rand() * 1, d: 4.6 + rand() * 0.5, rows: 3, wall, wallTint: tint, panel: 1.5,
    roof: thatch ? TILE.thatch : TILE.roof, roofTint: thatch ? STRAW : pick(ROOFS), pitch: 0.66 + rand() * 0.24,
    post: solid ? TILE.stone : TILE.beam, trim: pick(TRIMS), chimney: rand() < 0.6, awning: kind === 'shop' || rand() < 0.25 ? pick(CLOTHS) : undefined, plain: kind === 'cottage' && rand() < 0.35,
  };
  if (kind !== 'cottage') {
    const timber = { rows: 3, wall: TILE.timber, tint: pick(WALLS) };
    o.upper = kind === 'tall' && rand() < 0.4 ? [timber, { rows: 2, wall: TILE.plaster, tint: pick(WALLS) }] : timber;
  }
  const { b, ridge } = house(t.ph, t.keepouts, x, z, yaw, o);
  if (kind === 'shop') {
    // a hanging sign
    b.box(-1.9, 2.5, o.d / 2 + 0.55, 0.08, 0.08, 0.9, TILE.metal);
    b.box(-1.9, 2.14, o.d / 2 + 0.7, 0.07, 0.64, 0.7, TILE.cloth, { tint: pick(CLOTHS), density: 0.4 });
  }
  t.building(kind === 'cottage' ? 'cottage' : 'house', b, ridge);
}

interface TowerOpts { tint?: THREE.Color; tile?: number; thick?: number; door?: boolean; windows?: number[]; panel?: number; rowH?: number; y0?: number }

/** Four walls and corner posts, `rows` high, centred at (cx, cz). Returns the height of the top. */
export function shaft(b: Builder, cx: number, cz: number, w: number, d: number, rows: number, o: TowerOpts = {}) {
  const hw = w / 2, hd = d / 2, th = o.thick ?? 0.45, rowH = o.rowH ?? ROW, y0 = o.y0 ?? 0, tile = o.tile ?? TILE.stone, tint = o.tint ?? STONE, c = th / 2;
  const side = (L: number, front: boolean) => [
    ...(front && o.door !== false ? [{ at: L / 2, w: 1.3, r0: 0, r1: 1, fill: 'door' as const }] : []),
    ...(o.windows ?? []).map((r) => ({ at: L / 2, w: 0.9, r0: r, r1: r, fill: 'window' as const })),
  ];
  const wall = (ax: number, az: number, bx: number, bz: number, L: number, front = false) =>
    b.wall(cx + ax, cz + az, cx + bx, cz + bz, y0, rows, tile, { thick: th, tint, panel: o.panel, rowH, openings: side(L, front) });
  wall(-hw + c, hd, hw - c, hd, w - th, true);
  wall(hw - c, -hd, -hw + c, -hd, w - th);
  wall(-hw, -hd + c, -hw, hd - c, d - th);
  wall(hw, hd - c, hw, -hd + c, d - th);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(cx + sx * hw, y0 + (rows * rowH) / 2, cz + sz * hd, th + 0.08, rows * rowH, th + 0.08, tile, { tint });
  return y0 + rows * rowH;
}

/** Walls on a polygon of `n` sides (towers that read as round). */
export function drum(b: Builder, cx: number, cz: number, n: number, r: number, y0: number, rows: number, tile: number, tint: THREE.Color, o: { door?: boolean; windows?: number; rowH?: number; thick?: number } = {}) {
  for (let i = 0; i < n; i++) {
    const a0 = ((i - 0.5) / n) * Math.PI * 2, a1 = ((i + 0.5) / n) * Math.PI * 2;
    // side 0 faces +z
    const ax = cx + Math.sin(a0) * r, az = cz + Math.cos(a0) * r, bx = cx + Math.sin(a1) * r, bz = cz + Math.cos(a1) * r;
    const L = Math.hypot(bx - ax, bz - az);
    b.wall(ax, az, bx, bz, y0, rows, tile, {
      thick: o.thick ?? 0.4, tint, panel: 2.4, rowH: o.rowH,
      openings: i === 0 && o.door ? [{ at: L / 2, w: 1.1, r0: 0, r1: 1, fill: 'door' }] : o.windows !== undefined && i % 2 === 0 ? [{ at: L / 2, w: 0.8, r0: o.windows, r1: o.windows, fill: 'window' }] : [],
    });
  }
}

/** Teeth along the top of a wall. */
export function battlements(b: Builder, ax: number, az: number, bx: number, bz: number, y: number, tint = STONE) {
  const L = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.round(L / 1.9)), rot = turnY(Math.atan2(-(bz - az), bx - ax));
  for (let i = 0; i < n; i++) { const k = (i + 0.5) / n; b.box(ax + (bx - ax) * k, y + 0.4, az + (bz - az) * k, 0.95, 0.8, 0.5, TILE.stone, { rot, tint: vary(tint) }); }
}

export function flag(b: Builder, x: number, y: number, z: number, tint: THREE.Color, h = 3) {
  b.box(x, y + h / 2, z, 0.12, h, 0.12, TILE.beam, { density: 0.7 });
  b.box(x + 0.66, y + h - 0.45, z, 1.2, 0.75, 0.05, TILE.cloth, { tint, density: 0.3 });
}

// ---------------------------------------------------------------- north: the castle

function castle(t: Town) {
  const grey = col('#e9e4da'), royal = col('#35508a'), gold = col('#e2b13c');
  // the great keep: thick walls, four turrets, and a tower on its roof
  {
    const b = new Builder(t.ph, 0, -86, 0, t.keepouts).clear(11).clear(5, 7, 5).clear(5, -7, 5);
    const w = 15, d = 11, rows = 9, rowH = 1.2;
    const top = shaft(b, 0, 0, w, d, rows, { tint: grey, thick: 0.9, panel: 2.5, rowH, windows: [3, 6] });
    // the roof: slabs from wall to wall
    for (let i = 0; i < 8; i++) b.box(-w / 2 + (w / 8) * (i + 0.5), top + 0.15, 0, w / 8 - 0.02, 0.3, d + 0.9, TILE.stone, { tint: vary(PALE) });
    for (const s of [-1, 1]) { battlements(b, -w / 2, s * (d / 2), w / 2, s * (d / 2), top + 0.3, grey); battlements(b, s * (w / 2), -d / 2 + 1, s * (w / 2), d / 2 - 1, top + 0.3, grey); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * (w / 2 + 0.9), z = sz * (d / 2 + 0.9);
      b.pillar(x, z, 0, 11, 2.8, 2.8, TILE.stone, grey, 1.2);
      b.box(x, 13.35, z, 3.4, 0.3, 3.4, TILE.stone, { tint: PALE });
      b.spire(x, z, 13.5, 3.2, 3.4, royal);
      b.box(x, 17.3, z, 0.3, 0.8, 0.3, TILE.glow, { tint: gold, glow: 0.8 });
    }
    const t2 = shaft(b, 0, -1, 5.4, 5.4, 5, { y0: top + 0.3, tint: grey, door: false, windows: [2], panel: 1.8 });
    b.box(0, t2 + 0.12, -1, 6.2, 0.24, 6.2, TILE.stone, { tint: PALE });
    const tip = b.spire(0, -1, t2 + 0.24, 5.8, 5, royal);
    flag(b, 0, tip, -1, col('#c8382c'), 3.4);
    // steps, banners and braziers at the door
    for (let i = 0; i < 3; i++) b.box(0, 0.12 + i * 0.12, d / 2 + 2 - i * 0.5, 4.6 - i * 0.5, 0.24 + i * 0.24, 0.5, TILE.stone, { tint: PALE });
    for (const s of [-1, 1]) {
      b.box(s * 3.4, 6.6, d / 2 + 0.5, 1.5, 4.6, 0.07, TILE.cloth, { tint: royal, density: 0.3 });
      b.box(s * 3.4, 6.9, d / 2 + 0.55, 0.7, 0.7, 0.06, TILE.cloth, { tint: gold, density: 0.3, rot: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.785) });
      b.box(s * 2.7, 0.6, d / 2 + 2.6, 0.5, 1.2, 0.5, TILE.stone, { tint: PALE });
      b.box(s * 2.7, 1.42, d / 2 + 2.6, 0.7, 0.44, 0.7, TILE.lava, { glow: 1.3 });
    }
    t.building('keep', b, 24);
  }
  // the curtain wall: one structure a side, so a breach in one leaves the others standing
  const x0 = 22, z0 = -62, z1 = -99, rows = 4, rowH = 1.3, y = rows * rowH;
  const run = (ax: number, az: number, bx: number, bz: number) => {
    const b = new Builder(t.ph, 0, 0, 0, t.keepouts);
    b.wall(ax, az, bx, bz, 0, rows, TILE.stone, { thick: 1, panel: 2.4, rowH, tint: grey });
    battlements(b, ax, az, bx, bz, y, grey);
    const L = Math.hypot(bx - ax, bz - az);
    for (let d = 0; d <= L; d += 3) b.clear(1.9, ax + ((bx - ax) * d) / L, az + ((bz - az) * d) / L);
  };
  run(-x0 + 1.8, z0, -5.6, z0); run(5.6, z0, x0 - 1.8, z0);
  run(-x0, z0 - 1.8, -x0, z1 + 1.8); run(x0, z0 - 1.8, x0, z1 + 1.8);
  run(-x0 + 1.8, z1, x0 - 1.8, z1);
  for (const sx of [-1, 1]) for (const z of [z0, z1]) {
    const b = new Builder(t.ph, sx * x0, z, 0, t.keepouts).clear(2.8);
    b.pillar(0, 0, 0, 6, 3.4, 3.4, TILE.stone, grey, 1.25);
    b.box(0, 7.62, 0, 4.1, 0.24, 4.1, TILE.stone, { tint: PALE });
    b.spire(0, 0, 7.74, 3.8, 3.2, royal);
    t.building('tower', b, 11);
  }
  // the gatehouse
  {
    const b = new Builder(t.ph, 0, z0, 0, t.keepouts).clear(2.6, -3.9, 0).clear(2.6, 3.9, 0);
    for (const s of [-1, 1]) {
      b.pillar(s * 3.9, 0, 0, 7, 3, 3.4, TILE.stone, grey, 1.15);
      b.box(s * 3.9, 8.17, 0, 3.5, 0.24, 3.9, TILE.stone, { tint: PALE });
      b.spire(s * 3.9, 0, 8.29, 3.2, 2.8, royal);
      b.box(s * 3.9, 4.6, 1.76, 1.1, 2.8, 0.06, TILE.cloth, { tint: royal, density: 0.3 });
    }
    for (const [yy, h] of [[5.2, 1.1], [6.3, 1.1]]) b.box(0, yy, 0, 4.78, h, 1.8, TILE.stone, { tint: vary(grey) });
    battlements(b, -2.2, 0, 2.2, 0, 6.85, grey);
    for (let i = -2; i <= 2; i++) b.box(i * 0.85, 3.9, 0, 0.14, 1.5, 0.14, TILE.metal, { density: 1.5 }); // the raised portcullis
    t.building('gatehouse', b, 11);
  }
  // inside: a barracks, stables, a practice yard
  house1(t, -15.6, -72, H, { w: 9, d: 5, rows: 3, wall: TILE.stone, wallTint: grey, post: TILE.stone, roof: TILE.roof, roofTint: royal, trim: royal, chimney: true, panel: 1.8 }, 'barracks');
  house1(t, 16, -71, -H, { w: 7.6, d: 4.8, rows: 3, wall: TILE.planks, wallTint: col('#c9764a'), roof: TILE.thatch, roofTint: STRAW, doorW: 2.2, noFrontWindows: true, panel: 1.8 }, 'stables');
  for (const z of [-79.5, -82, -84.5]) dummy(t, 15, z, -H);
  t.props.hay(12.6, -66.6, 0.3, 2); t.props.hay(18.4, -77, 1.2); t.props.crates(-12, -66.2, 0.4); t.props.barrel(-12, -78.4); t.props.barrel(-12.4, -79.3); t.props.cart(9, -68.5, 0.7);
}

function house1(t: Town, x: number, z: number, yaw: number, o: HouseOpts, name: string) {
  const r = house(t.ph, t.keepouts, x, z, yaw, o);
  t.building(name, r.b, r.ridge);
  return r;
}

/** A straw practice dummy (also a passable scarecrow). */
function dummy(t: Town, x: number, z: number, yaw: number) {
  const b = new Builder(t.ph, x, z, yaw, t.keepouts).clear(0.5);
  b.box(0, 0.45, 0, 0.14, 0.9, 0.14, TILE.beam);
  b.box(0, 1.25, 0, 0.5, 0.7, 0.36, TILE.hay, { density: 0.25 });
  b.box(0, 1.36, 0, 1.5, 0.12, 0.12, TILE.beam, { density: 0.5 });
  b.box(0, 1.8, 0, 0.36, 0.36, 0.34, TILE.hay, { density: 0.25 });
  b.box(0, 2.02, 0, 0.6, 0.1, 0.6, TILE.cloth, { tint: pick(CLOTHS), density: 0.3 });
}

// ---------------------------------------------------------------- east: the guild quarter

function guildQuarter(t: Town) {
  // the guildhall, with its clock tower on the square
  {
    const { b } = house(t.ph, t.keepouts, 56, -19.5, 0, {
      w: 13, d: 7.4, rows: 4, wall: TILE.stone, wallTint: STONE, post: TILE.stone, panel: 1.8, upper: { rows: 3, wall: TILE.timber, tint: col('#fff3d6') },
      roof: TILE.roof, roofTint: col('#2f8f8a'), pitch: 0.8, trim: col('#a63a3a'), noDoor: true, chimney: true,
    });
    const tz = 3.7 + 1.9, rows = 14;
    const top = shaft(b, 0, tz, 3.8, 3.4, rows, { tint: STONE, windows: [5, 8], panel: 1.8 });
    b.box(0, top + 0.12, tz, 4.7, 0.24, 4.3, TILE.stone, { tint: PALE });
    // four clock faces with metal hands
    for (let i = 0; i < 4; i++) {
      const a = i * H, r = i % 2 ? 1.98 : 1.78, x = Math.sin(a) * (r + 0.2), z = tz + Math.cos(a) * r;
      b.box(x, top - 1.2, z, 1.7, 1.7, 0.12, TILE.marble, { rot: turnY(a) });
      b.box(x + Math.sin(a) * 0.09, top - 1.0, z + Math.cos(a) * 0.09, 0.12, 0.7, 0.05, TILE.metal, { rot: turnY(a) });
      b.box(x + Math.sin(a) * 0.09 + Math.cos(a) * 0.2, top - 1.2, z + Math.cos(a) * 0.09 - Math.sin(a) * 0.2, 0.5, 0.12, 0.05, TILE.metal, { rot: turnY(a) });
    }
    const tip = b.spire(0, tz, top + 0.24, 4.2, 5, col('#2f8f8a'));
    b.box(0, tip + 0.24, tz, 0.5, 0.5, 0.5, TILE.glow, { tint: col('#ffd070'), glow: 1.2 });
    b.clear(3.2, 0, tz).clear(4.6, -4, 0).clear(4.6, 4, 0);
    t.building('guildhall', b, 18);
  }
  // the market hall: a great roof on posts, stalls beneath
  {
    const b = new Builder(t.ph, 66.5, 11.5, 0, t.keepouts).clear(5, -4, 0).clear(5, 4, 0);
    const w = 14, d = 7.6, hw = w / 2, hd = d / 2, y = 3.6;
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) { b.box(-hw + 0.3 + (i * (w - 0.6)) / 4, y / 2, s * hd, 0.4, y, 0.4, TILE.beam); b.box(-hw + 0.3 + (i * (w - 0.6)) / 4, 0.25, s * hd, 0.7, 0.5, 0.7, TILE.stone); }
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) b.box(-hw + (w / 4) * (i + 0.5), y + 0.16, s * hd, w / 4 - 0.02, 0.32, 0.36, TILE.beam);
    for (let i = 0; i < 5; i++) b.box(-hw + 0.3 + (i * (w - 0.6)) / 4, y + 0.46, 0, 0.3, 0.28, d + 0.4, TILE.beam);
    const pitch = 0.62, gh = (hd + THICK / 2) * Math.tan(pitch) - 0.04;
    b.gable(-hw + 0.3, -hd - 0.15, -hw + 0.3, hd + 0.15, y + 0.6, gh, TILE.planks, col('#c89a6a'), 0.16);
    b.gable(hw - 0.3, hd + 0.15, hw - 0.3, -hd - 0.15, y + 0.6, gh, TILE.planks, col('#c89a6a'), 0.16);
    b.roof(w + 0.8, d, y + 0.6, pitch, TILE.roof, col('#b85c2c'), 0.7);
    t.building('market hall', b, 7);
    t.props.stall(62, 11.4, 0, CLOTHS[0]); t.props.stall(66.4, 11.6, Math.PI, CLOTHS[2]); t.props.stall(70.8, 11.3, 0, CLOTHS[1]);
  }
  // the first mage of Emberfall, in marble, in the middle of the square
  {
    const b = new Builder(t.ph, 56, -3, 0, t.keepouts).clear(2.6);
    const m = { density: 2.4 };
    b.box(0, 0.25, 0, 3.6, 0.5, 3.6, TILE.marble, m);
    b.box(0, 0.7, 0, 2.6, 0.4, 2.6, TILE.marble, m);
    b.box(0, 1.6, 0, 1.6, 1.4, 1.6, TILE.marble, m);
    b.box(0, 3.0, 0, 1.3, 1.4, 1.0, TILE.marble, m); // the robe
    b.box(0, 4.2, 0, 1.0, 1.0, 0.75, TILE.marble, m);
    b.box(-0.7, 4.3, 0.1, 0.36, 1.1, 0.4, TILE.marble, m);
    b.box(0.75, 4.75, 0.35, 0.34, 0.34, 1.0, TILE.marble, { ...m, rot: turnX(-0.5) });
    b.box(0, 5.0, 0, 0.56, 0.6, 0.56, TILE.marble, m);
    b.box(0, 5.36, 0, 1.1, 0.12, 1.1, TILE.marble, m); // a hat with a brim
    b.box(0, 5.75, 0, 0.6, 0.66, 0.6, TILE.marble, m);
    b.box(0.8, 4.4, 0.95, 0.12, 3.6, 0.12, TILE.metal);
    b.box(0.8, 6.35, 0.95, 0.4, 0.4, 0.4, TILE.glow, { tint: col('#7fd8ff'), glow: 1.6, rot: turnY(0.6) });
    t.building('statue', b, 6);
  }
  // houses along the main street, the avenue and the back lane
  const kinds = ['shop', 'tall', 'shop', 'cottage'] as const;
  [33, 73.5, 81].forEach((x, i) => dwelling(t, x, -11, 0, kinds[i % 4]));
  [34.5, 42.2, 78, 85.6].forEach((x, i) => dwelling(t, x, 5, Math.PI, kinds[(i + 1) % 4]));
  [38.4].forEach((x) => dwelling(t, x, -19.5, H, 'tall'));
  dwelling(t, 38.4, -11, H, 'shop');
  [-19, -27.4].forEach((z, i) => dwelling(t, 71.6 + i * 1.5, z, -0.35, i ? 'cottage' : 'tall'));
  dwelling(t, 82, -20, -0.7, 'cottage');
  [12.6, 31.8].forEach((z, i) => dwelling(t, 49.4, z, H, i ? 'cottage' : 'tall'));
  dwelling(t, 62.6, 32, -H, 'shop');
  [38.4, 69.6, 77.4].forEach((x, i) => dwelling(t, x, 30.4, Math.PI, i % 2 ? 'cottage' : 'tall'));
  [36, 43.2].forEach((x, i) => dwelling(t, x, 17.6, 0, i ? 'tall' : 'cottage'));
  dwelling(t, 81.6, 17.4, 0, 'tall');
  for (const [x, z] of [[30, -5.2], [39, -0.8], [47.6, -6], [64.8, -5.8], [64.8, -0.2], [72, -5.4], [80, -0.6], [88, -5.4], [58.2, 9], [53.8, 18], [58.2, 27], [43, -14], [47.2, -25], [70, 21.8], [44, 26.2]]) t.props.lamp(x, z);
  t.props.stall(50.6, -8.6, 0.7, CLOTHS[3]); t.props.stall(50.4, 2.6, 2.4, CLOTHS[4]);
  t.props.crates(61.6, 3.6, 0.6); t.props.barrel(62.8, 4.6); t.props.bench(52.6, 4.2, 0.5); t.props.bench(60.4, -9, -0.4); t.props.cart(76, -0.4, 0.1); t.props.woodpile(86, -11, 0.2); t.props.crates(74, 7.4, 0.2);
}

/** The arena: rising rings of seats, an arcade round the top, and sand in the middle. */
function arena(t: Town) {
  const n = 24, x = 62, z = -58;
  const open = (i: number) => i === 0 || i === 12; // the ways in, south and north
  for (let half = 0; half < 2; half++) {
    const b = new Builder(t.ph, x, z, 0, t.keepouts);
    for (let i = half * 12 + 1; i < half * 12 + 12; i++) {
      if (open(i)) continue;
      const a = (i / n) * Math.PI * 2, rot = turnY(a), at = (r: number, y: number, sx: number, sy: number, sz: number, tile: number, tint: THREE.Color) =>
        b.box(Math.sin(a) * r, y, Math.cos(a) * r, sx, sy, sz, tile, { rot, tint: vary(tint) });
      const len = (r: number) => 2 * r * Math.tan(Math.PI / n) - 0.02;
      for (let k = 0; k < 4; k++) { const r = 10.6 + k * 1.3, h = 0.8 * (k + 1); at(r, h / 2, len(r), h, 1.3, k % 2 ? TILE.stone : TILE.marble, STONE); }
      // the arcade
      const R = 15.6;
      at(R, 1.75, 1.3, 3.5, 1.1, TILE.stone, STONE);
      at(R, 4.6, 0.9, 2.2, 0.9, TILE.stone, STONE);
      const top = 6.1, next = ((i + 0.5) / n) * Math.PI * 2;
      if (!open(i + 1)) b.box(Math.sin(next) * R, top, Math.cos(next) * R, len(R) + 0.1, 0.8, 1, TILE.stone, { rot: turnY(next), tint: vary(STONE) });
      if (i % 3 === 0) { at(R, top + 0.85, 0.12, 0.9, 0.12, TILE.beam, WHITE); at(R, top + 1.5, 0.8, 0.5, 0.1, TILE.cloth, pick(CLOTHS)); }
      b.clear(3.4, Math.sin(a) * 13.4, Math.cos(a) * 13.4);
    }
    t.building('arena', b, 7);
  }
  for (const s of [-1, 1]) {
    const b = new Builder(t.ph, x + s * 3.4, z + 17, 0, t.keepouts).clear(1);
    b.box(0, 0.9, 0, 0.9, 1.8, 0.9, TILE.stone, { tint: PALE });
    b.box(0, 2.05, 0, 1.2, 0.5, 1.2, TILE.lava, { glow: 1.3 });
  }
}

/** Water for the old town, carried in on arches. Knock out one pier and see. */
function aqueduct(t: Town) {
  const x = 35.6, z0 = -103, span = 6.2, n = 11, y = 7.2;
  const b = new Builder(t.ph, x, z0, 0, t.keepouts);
  for (let i = 0; i <= n; i++) {
    const z = i * span;
    for (let r = 0; r < 5; r++) b.box(0, 0.7 + r * 1.4 - (r === 4 ? 0.35 : 0), z, 1.9 - r * 0.08, r === 4 ? 0.7 : 1.4, 1.7 - r * 0.06, TILE.stone, { tint: vary(STONE) });
    b.clear(1.7, 0, z);
    b.box(0, y - 0.55, z, 1.7, 0.7, 3.2, TILE.stone, { tint: vary(STONE) }); // the arch springs from the pier
    if (i === n) continue;
    b.box(0, y, z + span / 2, 2.0, 0.42, span - 0.02, TILE.stone, { tint: vary(PALE) });
    for (const s of [-1, 1]) b.box(s * 0.85, y + 0.5, z + span / 2, 0.3, 0.6, span - 0.02, TILE.stone, { tint: vary(STONE) });
    b.box(0, y + 0.35, z + span / 2, 1.38, 0.28, span, TILE.ice, { tint: col('#58b8e8'), glow: 0.25, density: 1 });
  }
  t.building('aqueduct', b, 8);
  // it ends in a cistern tower
  const c = new Builder(t.ph, x, z0 + n * span + 2.9, 0, t.keepouts).clear(3.4);
  const top = shaft(c, 0, 0, 4.2, 4.2, 8, { windows: [4], panel: 1.8 });
  c.box(0, top + 0.12, 0, 4.9, 0.24, 4.9, TILE.planks);
  c.spire(0, 0, top + 0.24, 4.6, 2.4, SLATE);
  t.building('cistern', c, 10);
}

// ---------------------------------------------------------------- south: the road, the harbour, the farms

function southRoad(t: Town) {
  gate(t, 0, 94, [12, 18], [col('#4f9050'), col('#b85c2c')]);
  // the travellers' inn, just inside
  {
    const { b } = house(t.ph, t.keepouts, 11.4, 79, -H, {
      w: 10.4, d: 7, rows: 3, wall: TILE.brick, wallTint: WHITE, post: TILE.stone, panel: 1.6, upper: [{ rows: 3, wall: TILE.timber, tint: col('#ffe9c2') }, { rows: 2, wall: TILE.plaster, tint: col('#ffd98a') }],
      roof: TILE.roof, roofTint: col('#93486f'), pitch: 0.78, chimney: true, trim: col('#35508a'), awning: CLOTHS[1],
    });
    b.box(-2.6, 2.55, 3.95, 0.1, 0.1, 0.9, TILE.metal);
    b.box(-2.6, 2.1, 4.2, 0.08, 0.7, 0.9, TILE.cloth, { tint: col('#5a9a58'), density: 0.4 });
    t.building('travellers inn', b, 11);
    t.props.bench(6.6, 74.6, H); t.props.barrel(6.4, 83); t.props.barrel(6.2, 83.9); t.props.cart(5.4, 89, 1.2);
  }
  const kinds = ['cottage', 'shop', 'tall'] as const;
  [49.5, 57.5, 65.5].forEach((z, i) => dwelling(t, 9, z, -H, kinds[(i + 1) % 3]));
  [48.6, 56.2, 71, 78.6].forEach((z, i) => dwelling(t, -8.4, z, H, kinds[i % 3]));
  dwelling(t, 17.4, 53, -H + 0.2, 'cottage');
  house1(t, 17.8, 66, 0.2, { w: 7, d: 4.6, rows: 3, wall: TILE.planks, wallTint: col('#b8825a'), roof: TILE.thatch, roofTint: STRAW, doorW: 2.2, noFrontWindows: true, panel: 1.8 }, 'stables');
  t.props.hay(15, 71.6, 0.4, 2); t.props.hay(16.8, 71.4, 1.1); t.props.fence(12.8, 72.4, 21, 72.4);
  for (const [x, z] of [[2.8, 46], [-2.8, 54], [2.8, 62], [-2.8, 70], [2.8, 78], [-2.8, 86]]) t.props.lamp(x, z);
  t.props.stall(4.9, 53.6, -H, CLOTHS[2]); t.props.crates(-4.4, 66.6, 0.2); t.props.woodpile(-12.6, 52.4, 0.3);
}

function boat(t: Town, x: number, z: number, yaw: number, sail?: THREE.Color) {
  const b = new Builder(t.ph, x, z, yaw, t.keepouts), wood = col('#e0a878').multiplyScalar(1.5);
  b.box(0, -0.98, 0, 1.2, 0.2, 3.4, TILE.planks, { density: 0.4, tint: wood });
  for (const s of [-1, 1]) b.box(s * 0.66, -0.7, 0, 0.12, 0.6, 3.5, TILE.planks, { density: 0.4, tint: wood });
  for (const s of [-1, 1]) b.box(0, -0.66, s * 1.75, 1.3, 0.68, 0.14, TILE.planks, { density: 0.4, tint: wood });
  b.box(0, -0.55, 0.5, 1.2, 0.08, 0.35, TILE.planks, { density: 0.4 });
  if (sail) { b.box(0, 0.9, -0.3, 0.12, 3.6, 0.12, TILE.beam, { density: 0.4 }); b.box(0, 1.5, 0.45, 0.05, 2.1, 1.4, TILE.cloth, { tint: sail, density: 0.2 }); }
}

/** A walkway of planks on piles, from (ax, az) to (bx, bz). */
function pier(t: Town, ax: number, az: number, bx: number, bz: number, w = 2.4) {
  const L = Math.hypot(bx - ax, bz - az), n = Math.round(L / 1.7), b = new Builder(t.ph, ax, az, Math.atan2(-(bz - az), bx - ax), t.keepouts);
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * (L / n);
    b.box(x, 0.34, 0, L / n - 0.02, 0.14, w, TILE.planks, { density: 0.5, tint: vary(LIGHT, 0.12) });
    for (const s of [-1, 1]) b.box(x, i % 2 ? -1.17 : -0.95, s * (w / 2 - 0.2), 0.24, i % 2 ? 2.86 : 3.3, 0.24, TILE.beam, { density: 0.7 });
    if (i % 3 === 1) for (const s of [-1, 1]) b.box(x, 0.8, s * (w / 2 - 0.12), 0.16, 0.8, 0.16, TILE.beam, { density: 0.6 });
  }
}

function harbour(t: Town) {
  pier(t, -17.4, 64, -30.5, 64); pier(t, -30.6, 60, -30.6, 68.6); pier(t, -19.2, 73, -27, 74.4, 2);
  boat(t, -28, 61.2, 0.2); boat(t, -33.4, 64.6, 0.1, col('#efe6d2')); boat(t, -27.6, 67.4, 1.4, col('#d8523a')); boat(t, -45, 71, 2.2, col('#58b070'));
  // the net loft, the fish market, the light
  house1(t, -13.6, 56.6, 0.15, { w: 5.6, d: 4.6, rows: 4, wall: TILE.planks, wallTint: col('#8fb0c0'), roof: TILE.roof, roofTint: SLATE, doorW: 1.8, panel: 1.6, noFrontWindows: true, plain: true }, 'net loft');
  t.props.stall(-14.2, 67.6, H, CLOTHS[2]); t.props.stall(-14.4, 71.4, H, CLOTHS[0]);
  t.props.crates(-16, 61.4, 0.5); t.props.barrel(-15.2, 62.6); t.props.barrel(-17, 60.6); t.props.crates(-28.8, 63.2, 0.2);
  {
    const b = new Builder(t.ph, -25, 87.5, 0.6, t.keepouts).clear(3.6);
    const red = col('#d8452e'), white = col('#fbf6ea');
    let y = 0;
    for (let k = 0; k < 5; k++) { drum(b, 0, 0, 8, 2.7 - k * 0.24, y, 2, TILE.plaster, k % 2 ? red : white, { door: k === 0, windows: k === 2 ? 1 : undefined, rowH: 1.15 }); y += 2.3; }
    b.box(0, y + 0.12, 0, 4.4, 0.24, 4.4, TILE.planks);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 1.1, y + 1.1, sz * 1.1, 0.16, 1.74, 0.16, TILE.metal);
    b.box(0, y + 1.0, 0, 1.3, 1.5, 1.3, TILE.glow, { tint: col('#ffd890'), glow: 1.8 });
    b.spire(0, 0, y + 1.98, 3, 1.8, red);
    t.building('lighthouse', b, 16);
  }
}

/** A round grain store. */
function silo(t: Town, x: number, z: number) {
  const b = new Builder(t.ph, x, z, rand() * 3, t.keepouts).clear(2.6);
  drum(b, 0, 0, 8, 1.9, 0, 5, TILE.planks, col('#c89868'), { rowH: 1.3, thick: 0.24 });
  b.box(0, 6.6, 0, 4, 0.2, 4, TILE.planks);
  b.spire(0, 0, 6.7, 3.9, 1.8, col('#b85c2c'));
  t.building('silo', b, 8);
}

function field(t: Town, x: number, z: number, w: number, d: number, crop: 'wheat' | 'greens' | 'pumpkins') {
  t.props.fence(x - w / 2, z - d / 2, x + w / 2, z - d / 2); t.props.fence(x + w / 2, z - d / 2, x + w / 2, z + d / 2); t.props.fence(x - w / 2, z + d / 2, x - w / 2, z - d / 2);
  for (let r = 1.2; r < d - 0.6; r += 1.7) for (let i = 1.2; i < w - 0.8; i += crop === 'pumpkins' ? 2.4 : 2.2) {
    const b = new Builder(t.ph, x - w / 2 + i, z - d / 2 + r, 0, t.keepouts).clear(1.3);
    if (crop === 'wheat') b.box(0, 0.42, 0, 2.1, 0.84, 0.6, TILE.hay, { density: 0.15, tint: vary(col('#ffe08a'), 0.12) });
    else if (crop === 'greens') b.box(0, 0.22, 0, 2.1, 0.44, 0.7, TILE.flowers, { density: 0.15, tint: vary(col('#b8f088'), 0.12) });
    else { const s = 0.4 + rand() * 0.4; b.box(rand() - 0.5, s * 0.4, 0, s, s * 0.8, s, TILE.cloth, { density: 0.5, tint: vary(col('#f08020'), 0.1), rot: turnY(rand() * 3) }); }
  }
}

function farms(t: Town) {
  windmill(t, 78, 47, -0.9, col('#3f6fae'));
  house1(t, 63.5, 44.6, -0.6, { w: 6.4, d: 5, rows: 3, wall: TILE.timber, wallTint: WALLS[3], roof: TILE.thatch, roofTint: STRAW, chimney: true, trim: TRIMS[3], awning: CLOTHS[0], panel: 1.5 }, 'farmhouse');
  house1(t, 76.6, 67.4, -2.3, { w: 6, d: 4.8, rows: 3, wall: TILE.stone, wallTint: WHITE, post: TILE.stone, roof: TILE.roof, roofTint: ROOFS[3], chimney: true, trim: TRIMS[1], panel: 1.5 }, 'farmhouse');
  house1(t, 48.6, 47, H + 0.2, { w: 8.6, d: 6.2, rows: 4, wall: TILE.planks, wallTint: col('#b8452e'), roof: TILE.roof, roofTint: col('#5a5048'), doorW: 2.4, pitch: 0.8, noFrontWindows: true, plain: true, panel: 1.8 }, 'barn');
  silo(t, 45.4, 54.2); silo(t, 42.2, 51.2);
  field(t, 60, 56.6, 13, 8.6, 'wheat'); field(t, 58.4, 70.4, 13, 8.6, 'greens'); field(t, 72, 76.8, 7.4, 5.4, 'pumpkins'); field(t, 38, 71, 9, 7, 'pumpkins');
  dummy(t, 60, 61.6, 0.4); dummy(t, 58.4, 75.4, 0.2);
  t.props.hay(52.6, 41.6, 0.3, 2); t.props.hay(54, 51.4, 1.4); t.props.cart(66, 50.8, 0.9); t.props.hay(42, 60.6, 0.7, 2); t.props.woodpile(68.4, 41.4, 0.5); t.props.barrel(59.6, 42.2);
}

// ---------------------------------------------------------------- west: over the river

/** A humped bridge from x0 to x1. */
export function bridge(t: Town, x0: number, x1: number, z: number, w: number, stone: boolean, yaw = 0, pale = PALE, dark = STONE) {
  const b = new Builder(t.ph, (x0 + x1) / 2, z, yaw, t.keepouts), L = x1 - x0, n = 7, s = L / n, tile = stone ? TILE.stone : TILE.planks;
  for (let i = 0; i < n; i++) {
    const k = i - 3, x = k * s, top = 0.7 - k * k * 0.055, thick = Math.abs(k) === 3 ? top + 0.3 : 0.34;
    b.box(x, top - thick / 2, 0, s - 0.01, thick, w, tile, { tint: vary(stone ? pale : WHITE) });
    if (Math.abs(k) < 3) for (const e of [-1, 1]) b.box(x, (top - 0.34 - 2.8) / 2, e * (w / 2 - 0.45), stone ? 0.9 : 0.3, top - 0.34 + 2.8, stone ? 0.8 : 0.3, stone ? TILE.stone : TILE.beam, { tint: vary(dark) });
    for (const e of [-1, 1]) {
      if (stone) b.box(x, top + 0.4, e * (w / 2 - 0.18), s - 0.03, 0.8, 0.34, TILE.stone, { tint: vary(dark) });
      else { b.box(x, top + 0.45, e * (w / 2 - 0.1), 0.14, 0.9, 0.14, TILE.beam); b.box(x, top + 0.96, e * (w / 2 - 0.1), s - 0.02, 0.1, 0.16, TILE.planks); }
    }
  }
  if (stone) for (const k of [-1, 1]) for (const e of [-1, 1]) {
    b.box(k * (L / 2 - 0.3), 0.75, e * (w / 2 - 0.18), 0.6, 1.5, 0.6, TILE.stone, { tint: pale });
    b.box(k * (L / 2 - 0.3), 1.7, e * (w / 2 - 0.18), 0.32, 0.4, 0.32, TILE.glow, { tint: col('#ffc060'), glow: 1.5 });
  }
  t.building('bridge', b, 2);
}

function westBank(t: Town) {
  bridge(t, -46.2, -35.4, -5, 3.6, true);
  bridge(t, -48.6, -37.8, -44, 2.6, false);
  // the water mill, with its wheel in the river
  {
    const x = -47.3, z = 13;
    const { b, ridge } = house(t.ph, t.keepouts, x, z, -H, { w: 7, d: 5, rows: 3, wall: TILE.stone, wallTint: WHITE, post: TILE.stone, upper: { rows: 2, wall: TILE.planks, tint: col('#c89868') }, roof: TILE.roof, roofTint: ROOFS[1], chimney: true, panel: 1.6, trim: TRIMS[3] });
    const hub = new THREE.Vector3(0, 1.5, -3.7);
    const axle = b.box(0, 1.5, -3.3, 0.34, 0.34, 1.7, TILE.beam);
    t.spinners.push(new Spinner(t.ph, b, hub, axle, 8, [
      { off: new THREE.Vector3(0, 1.2, 0), size: [0.14, 2.3, 0.14], tile: TILE.beam },
      { off: new THREE.Vector3(0, 2.3, 0), size: [0.1, 0.7, 1.1], tile: TILE.planks, tint: col('#a8744a') },
      { off: new THREE.Vector3(0.88, 2.1, 0), size: [1.85, 0.16, 0.16], tile: TILE.beam },
    ], 0.55));
    t.building('water mill', b, ridge);
    t.props.crates(-51.8, 9.4, 0.3); t.props.hay(-51.6, 16.6, 0.8); t.props.woodpile(-51.4, 18.4, 1.4);
  }
  // the baths: a marble hall of columns round a warm pool
  {
    const b = new Builder(t.ph, -83, -5, H, t.keepouts).clear(5.4, -3, 0).clear(5.4, 3, 0);
    const w = 12, d = 8, hw = w / 2, hd = d / 2, y = 4.2, m = { density: 2.2 };
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
      const x = -hw + 0.5 + (i * (w - 1)) / 5;
      b.box(x, 0.3, s * hd, 1, 0.6, 1, TILE.marble, m); b.box(x, 1.5, s * hd, 0.66, 1.8, 0.66, TILE.marble, m); b.box(x, 3.3, s * hd, 0.6, 1.8, 0.6, TILE.marble, m);
    }
    b.wall(hw - 0.5, -hd + 0.6, hw - 0.5, hd - 0.6, 0, 4, TILE.plaster, { tint: col('#ffe6d0'), rowH: 1.05, panel: 1.8 });
    b.wall(-hw + 0.5, hd - 0.6, -hw + 0.5, -hd + 0.6, 0, 4, TILE.plaster, { tint: col('#ffe6d0'), rowH: 1.05, panel: 1.8 });
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) b.box(-hw + (w / 5) * (i + 0.5), y + 0.25, s * hd, w / 5 - 0.02, 0.5, 0.9, TILE.marble, m);
    for (let i = 0; i < 6; i++) b.box(-hw + (w / 6) * (i + 0.5), y + 0.62, 0, w / 6 - 0.02, 0.24, d + 0.9, TILE.marble, m);
    const gh = (hd + 0.45) * Math.tan(0.4) - 0.04;
    b.gable(-hw, -hd - 0.45, -hw, hd + 0.45, y + 0.74, gh, TILE.marble, WHITE); b.gable(hw, hd + 0.45, hw, -hd - 0.45, y + 0.74, gh, TILE.marble, WHITE);
    b.roof(w + 0.8, d + 0.6, y + 0.74, 0.4, TILE.roof, col('#c86a3a'));
    b.box(0, 0.2, 0, 6.6, 0.4, 3.8, TILE.marble, m);
    b.box(0, 0.44, 0, 6, 0.1, 3.2, TILE.ice, { tint: col('#68d8e8'), glow: 0.5 });
    t.building('baths', b, 8);
  }
  // the brewery: a long hall and its vats
  {
    const { b, ridge } = house(t.ph, t.keepouts, -56.6, -15.4, 0, { w: 9, d: 5.4, rows: 4, wall: TILE.brick, wallTint: WHITE, post: TILE.stone, roof: TILE.roof, roofTint: ROOFS[5], doorW: 1.8, chimney: true, panel: 1.6, trim: TRIMS[2] });
    b.box(-3.2, ridge + 0.6, 0, 1, 1.8, 1, TILE.brick);
    t.building('brewery', b, ridge);
    for (const [x, z] of [[-50, -12.4], [-50.2, -15.6], [-50, -18.8]]) {
      const v = new Builder(t.ph, x, z, 0, t.keepouts).clear(1.6);
      drum(v, 0, 0, 6, 1.15, 0, 2, TILE.planks, col('#b07a4a'), { rowH: 1.1, thick: 0.2 });
      v.box(0, 2.28, 0, 2.4, 0.14, 2.4, TILE.planks, { tint: col('#8a6a48') });
    }
  }
  // a big well house in the square
  {
    const b = new Builder(t.ph, -64, -5, 0.4, t.keepouts).clear(2);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; b.box(Math.cos(a) * 1.4, 0.45, Math.sin(a) * 1.4, 1.16, 0.9, 0.36, TILE.cobble, { rot: turnY(-a + H) }); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 1.7, 1.5, sz * 1.7, 0.2, 3, 0.2, TILE.beam);
    b.box(0, 3.08, 0, 4, 0.16, 4, TILE.planks);
    b.spire(0, 0, 3.16, 3.9, 1.8, ROOFS[6]);
  }
  const kinds = ['tall', 'cottage', 'shop'] as const;
  [-73, -53].forEach((x, i) => dwelling(t, x, 3.4, Math.PI, kinds[i]));
  dwelling(t, -73.4, -13.4, 0, 'shop');
  [12, 20, 28].forEach((z, i) => dwelling(t, -71.8, z, H, kinds[i]));
  [11, 27.6].forEach((z, i) => dwelling(t, -56.8, z, -H, kinds[(i + 1) % 3]));
  dwelling(t, -54, 20.6, -H, 'cottage');
  [-22.6, -30].forEach((z, i) => dwelling(t, -72, z, H, kinds[(i + 2) % 3]));
  dwelling(t, -56, -26, -H - 0.4, 'tall');
  for (const [x, z] of [[-49, -7.6], [-58, -2.6], [-70, -7.6], [-77, -2.4], [-66.4, 9], [-61.6, 18], [-66.4, 26], [-61.6, -20]]) t.props.lamp(x, z);
  t.props.stall(-60, 0.4, 2.5, CLOTHS[3]); t.props.stall(-68.6, -9.6, 0.8, CLOTHS[1]); t.props.crates(-59.4, -10.4, 0.2); t.props.bench(-60.4, -10.6, 0.7); t.props.cart(-60.4, 32, 0.4); t.props.barrel(-52.4, -10.6);
}

function observatory(t: Town) {
  const b = new Builder(t.ph, -73, 51, Math.PI, t.keepouts).clear(6);
  const blue = col('#3f5fa8'), pale = col('#f4ecdc');
  drum(b, 0, 0, 10, 4.6, 0, 4, TILE.stone, pale, { door: true, windows: 2, rowH: 1.15, thick: 0.5 });
  b.box(0, 4.75, 0, 9.6, 0.3, 9.6, TILE.planks, { tint: col('#c8a070') });
  drum(b, 0, 0, 10, 3.7, 4.9, 2, TILE.plaster, pale, { windows: 0, rowH: 1.2 });
  // the dome, in rings, with a slot for the great telescope
  let y = 7.3;
  for (const [r, h] of [[3.8, 1.1], [3.4, 1], [2.7, 0.9], [1.7, 0.7]]) {
    const n = r > 2 ? 10 : 6;
    for (let i = 0; i < n; i++) {
      if (r > 2 && i === 0) continue;
      const a = (i / n) * Math.PI * 2;
      b.box(Math.sin(a) * (r - 0.45), y + h / 2, Math.cos(a) * (r - 0.45), 2 * r * Math.tan(Math.PI / n), h, 1.3, TILE.roof, { rot: turnY(a), tint: vary(blue), density: 0.8 });
    }
    y += h;
  }
  b.box(0, y + 0.15, 0, 1.8, 0.3, 1.8, TILE.metal);
  b.box(0, 8.8, 2.6, 0.9, 0.9, 5.4, TILE.metal, { rot: turnX(-0.55), density: 0.8 });
  b.box(0, 10.3, 5.05, 1.1, 1.1, 0.5, TILE.glow, { rot: turnX(-0.55), tint: col('#8fd8ff'), glow: 1 });
  t.building('observatory', b, 12);
  dwelling(t, -79, 60.6, 2.4, 'cottage');
  t.props.bench(-68.4, 44.6, 0.6); t.props.lamp(-69.6, 41);
}

/** Older than the town: a ring of standing stones round a crystal. */
function stones(t: Town) {
  const cx = -81, cz = -62, moss = LICHEN;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, b = new Builder(t.ph, cx + Math.sin(a) * 8, cz + Math.cos(a) * 8, a, t.keepouts).clear(2.4);
    const h = 3.6 + rand() * 0.8;
    for (const s of [-1, 1]) { b.box(s * 1.3, h / 4, 0, 1, h / 2, 0.8, TILE.stone, { tint: vary(moss) }); b.box(s * 1.3, (h * 3) / 4, 0, 0.9, h / 2, 0.75, TILE.stone, { tint: vary(moss) }); }
    if (i !== 2) b.box(0, h + 0.35, 0, 3.9, 0.7, 0.9, TILE.stone, { tint: vary(moss) });
    else b.box(0.4, 0.35, 2, 3.7, 0.7, 0.9, TILE.stone, { tint: moss, rot: turnY(0.4) }); // one lintel came down long ago
  }
  const b = new Builder(t.ph, cx, cz, 0.3, t.keepouts).clear(1.8);
  b.box(0, 0.3, 0, 2.6, 0.6, 2.6, TILE.stone, { tint: moss });
  b.box(0, 1.7, 0, 0.8, 2.2, 0.8, TILE.ice, { tint: col('#b48cff'), glow: 1.4, rot: turnY(0.7) });
  b.box(0.75, 1.0, 0.3, 0.4, 0.9, 0.4, TILE.ice, { tint: col('#8fd8ff'), glow: 1.4 });
  b.box(-0.6, 0.95, -0.5, 0.36, 0.7, 0.36, TILE.ice, { tint: col('#8fd8ff'), glow: 1.4 });
  t.building('standing stones', b, 3);
}

function graves(t: Town) {
  for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) {
    const b = new Builder(t.ph, 17 + i * 1.9 + rand() * 0.4, -41 - r * 2.4, (rand() - 0.5) * 0.3, t.keepouts).clear(0.7);
    const h = 0.8 + rand() * 0.4;
    b.box(0, h / 2, 0, 0.7, h, 0.2, TILE.stone, { tint: vary(PALE, 0.15) });
    if (rand() < 0.4) b.box(0, 0.1, 0.5, 0.4, 0.2, 0.3, TILE.flowers, { density: 0.2 });
  }
}

export function buildDistricts(t: Town) {
  castle(t);
  guildQuarter(t);
  arena(t);
  aqueduct(t);
  southRoad(t);
  harbour(t);
  farms(t);
  westBank(t);
  observatory(t);
  stones(t);
  graves(t);
}
