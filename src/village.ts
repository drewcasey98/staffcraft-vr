import * as THREE from 'three';
import type { Physics, Piece } from './pieces';
import { TILE } from './atlas';
import type { Keepout, Plaza, Road } from './terrain';
import { buildDistricts } from './town';
import { Builder, reseed, col, gate, house, Props, ROW, THICK, vary, windmill, Y_AXIS, type Building, type HouseOpts, type Opening, type Signal, type Spinner, type Town } from './build';

/**
 * The village of Emberfall, built piece by piece. Everything here is a physics
 * piece, so everything can be knocked down, cut or blown up.
 *
 * This file holds the map and the old town in the middle; the districts around
 * it are in town.ts, and the tools both are built with in build.ts.
 *
 * Map: +z is south (where the player starts, outside the gate), -z is north
 * (the chapel, the castle, and beyond them the tallest mountains).
 */
export const ROADS: Road[] = [
  { ax: 0, az: 98, bx: 0, bz: 6, w: 3.8 }, // the south road, in through both gates
  { ax: -21, az: 3, bx: 21, bz: 3, w: 3 }, // the cross street
  { ax: 0, az: -6, bx: 0, bz: -17.5, w: 3 }, // up to the chapel
  { ax: 8, az: -3, bx: 21, bz: -22, w: 2.2 }, // out to the windmill
  { ax: -8, az: -4, bx: -19.5, bz: -24, w: 2.2 }, // out to the watchtower
  // to the castle, from both sides of the chapel
  { ax: 21, az: -22, bx: 13, bz: -40, w: 2.4 }, { ax: 13, az: -40, bx: 0, bz: -47, w: 2.6 },
  { ax: -19.5, az: -24, bx: -13, bz: -40, w: 2.4 }, { ax: -13, az: -40, bx: 0, bz: -47, w: 2.6 },
  { ax: 0, az: -47, bx: 0, bz: -71, w: 3.4 },
  // east: the guild quarter
  { ax: 21, az: 3, bx: 26, bz: -3, w: 3 }, { ax: 26, az: -3, bx: 91, bz: -3, w: 3.6 },
  { ax: 56, az: 4, bx: 56, bz: 44, w: 3.2 }, { ax: 45, az: -3, bx: 45, bz: -32, w: 2.8 }, { ax: 45, az: -32, bx: 55, bz: -45, w: 2.8 },
  { ax: 36, az: 24, bx: 84, bz: 24, w: 2.8 },
  // the farm lanes
  { ax: 56, az: 44, bx: 72, bz: 62, w: 2.4 }, { ax: 56, az: 44, bx: 46, bz: 64, w: 2.4 }, { ax: 46, az: 64, bx: 4, bz: 72, w: 2.2 },
  // west, over the bridges
  { ax: -21, az: 3, bx: -24.5, bz: -5, w: 2.6 }, { ax: -24.5, az: -5, bx: -36, bz: -5, w: 2.8 }, { ax: -45.5, az: -5, bx: -84, bz: -5, w: 3.2 },
  { ax: -13, az: -40, bx: -38, bz: -44, w: 2.4 }, { ax: -48, az: -44, bx: -64, bz: -28, w: 2.4 },
  { ax: -64, az: -28, bx: -64, bz: 30, w: 2.8 }, { ax: -64, az: 30, bx: -72, bz: 43, w: 2.4 }, { ax: -64, az: -28, bx: -78, bz: -54, w: 2 },
  // the harbour
  { ax: 0, az: 62, bx: -17, bz: 64, w: 2.8 }, { ax: 0, az: 84, bx: -20, bz: 87, w: 2.4 },
];
export const PLAZAS: Plaza[] = [{ x: 0, z: 0, r: 8.5 }, { x: 0, z: 31, r: 4.2 }, { x: 56, z: -3, r: 9 }, { x: -64, z: -5, r: 6.5 }, { x: 0, z: 94, r: 4.4 }, { x: 0, z: -78, r: 4 }, { x: 62, z: -58, r: 9.6 }];
export const SPAWN = new THREE.Vector3(0, 0, 40);

export interface Village {
  keepouts: Keepout[];
  /** Every house, tower and hall. */
  buildings: Building[];
  /** The light of every street lamp. */
  lamps: Props['lamps'];
  /** Everything a fire burns on. */
  hearths: Props['hearths'];
  /** Red lights on the tips of towers. */
  beacons: Piece[];
  signals: Signal[];
  update(dt: number): void;
  restore(): void;
}

/** Builds a village: `plan` puts everything where it goes, with these tools. */
export function raise(ph: Physics, plan: (town: Town) => void): Village {
  const keepouts: Keepout[] = [];
  const props = new Props(ph, keepouts);
  const buildings: Building[] = [];
  const spinners: Spinner[] = [], beacons: Piece[] = [], signals: Signal[] = [];
  reseed();
  ph.startVillage();
  plan({
    ph, keepouts, props, spinners, beacons, signals,
    building: (name, b, height) => { buildings.push({ name, x: b.x, z: b.z, height, structure: b.structure }); },
  });
  ph.finishVillage();
  return {
    keepouts, beacons, signals,
    buildings, lamps: props.lamps, hearths: props.hearths,
    update: (dt) => { for (const s of spinners) s.update(dt); },
    restore: () => { for (const s of spinners) s.restore(); },
  };
}

/** The fountain in the middle and the well beside it. The water in both is real. */
export function waters({ ph, keepouts }: Town) {
  {
    const b = new Builder(ph, 0, 0, Math.PI / 8, keepouts).clear(2.8);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.box(Math.cos(a) * 2.1, 0.3, Math.sin(a) * 2.1, 1.74, 0.6, 0.5, TILE.marble, { rot: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -a + Math.PI / 2), density: 2.4 });
    }
    b.box(0, 0.03, 0, 3.4, 0.06, 3.4, TILE.cobble); // the basin floor: the water in it is real, and can be drawn off
    b.box(0, 0.75, 0, 1.2, 1.02, 1.2, TILE.marble, { density: 2.4 });
    b.box(0, 1.7, 0, 0.8, 0.88, 0.8, TILE.marble, { density: 2.4 });
    b.box(0, 2.34, 0, 1.1, 0.4, 1.1, TILE.marble, { density: 2.4 });
    b.box(0, 3.2, 0, 0.5, 1.3, 0.5, TILE.ice, { tint: col('#8fe8ff'), glow: 1.5, rot: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, 0.6) });
  }
  {
    const b = new Builder(ph, 6.2, -3.6, 0.5, keepouts).clear(1.6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.box(Math.cos(a) * 0.8, 0.4, Math.sin(a) * 0.8, 0.9, 0.8, 0.3, TILE.cobble, { rot: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -a + Math.PI / 2) });
    }
    for (const s of [-1, 1]) b.box(s * 1.15, 1.2, 0, 0.14, 2.4, 0.14, TILE.beam);
    b.box(0, 2.3, 0, 2.5, 0.14, 0.14, TILE.beam);
    b.roof(2.8, 1.0, 2.37, 0.6, TILE.roof, col('#96603c'), 0.25, 0.1);
  }
}

const cream = col('#fff4e0'), white = col('#ffffff'), slate = col('#6f7684'), straw = col('#fff4dc');

export function inn(t: Town, x: number, z: number, yaw: number) {
  const { b } = house(t.ph, t.keepouts, x, z, yaw, {
    w: 9.6, d: 7, rows: 3, wall: TILE.stone, wallTint: white, post: TILE.stone, upper: { rows: 3, wall: TILE.timber, tint: cream }, roof: TILE.roof, roofTint: col('#84402f'), chimney: true, pitch: 0.75,
  });
  // a hanging sign and a lantern by the door
  b.box(1.5, 2.55, 3.95, 0.1, 0.1, 0.9, TILE.metal);
  b.box(1.5, 2.1, 4.2, 0.08, 0.7, 0.9, TILE.cloth, { tint: col('#d8b040'), density: 0.4 });
  b.lantern(-1.3, 2.2, 3.74, 0.44);
  t.building('inn', b, 9);
}

export function chapel(t: Town, x: number, z: number, yaw: number) {
  const stone = col('#f4f1ea');
  const { b } = house(t.ph, t.keepouts, x, z, yaw, { w: 10.4, d: 6.6, rows: 4, wall: TILE.stone, wallTint: stone, post: TILE.stone, roof: TILE.roof, roofTint: slate, pitch: 0.95, noDoor: true, noFrontWindows: true });
  // the tower stands at the +x end (which faces south after rotation)
  const tx = 5.2 + 1.75, tw = 3.2, th = 0.4;
  const rows = 10;
  b.wall(tx + tw / 2, tw / 2 - 0.2, tx + tw / 2, -tw / 2 + 0.2, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (tw - 0.4) / 2, w: 1.3, r0: 0, r1: 1, fill: 'door' }, { at: (tw - 0.4) / 2, w: 1, r0: 7, r1: 8, fill: 'window' }] });
  b.wall(tx - tw / 2 + 0.2, tw / 2, tx + tw / 2 - 0.2, tw / 2, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (tw - 0.4) / 2, w: 0.9, r0: 7, r1: 8, fill: 'window' }] });
  b.wall(tx + tw / 2 - 0.2, -tw / 2, tx - tw / 2 + 0.2, -tw / 2, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (tw - 0.4) / 2, w: 0.9, r0: 7, r1: 8, fill: 'window' }] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(tx + sx * (tw / 2), (rows * ROW) / 2, sz * (tw / 2), 0.46, rows * ROW, 0.46, TILE.stone);
  b.box(tx, rows * ROW + 0.1, 0, tw + 0.9, 0.2, tw + 0.9, TILE.stone, { tint: col('#d8d4cc') });
  const tip = b.spire(tx, 0, rows * ROW + 0.2, tw + 0.5, 4.6, slate);
  b.box(tx, tip + 0.5, 0, 0.1, 1.0, 0.1, TILE.metal);
  b.box(tx, tip + 0.75, 0, 0.5, 0.1, 0.1, TILE.metal);
  b.clear(3.2, tx, 0);
  t.building('chapel', b, 14);
}

export function barn(t: Town, x: number, z: number, yaw: number) {
  const { b } = house(t.ph, t.keepouts, x, z, yaw, { w: 8.4, d: 6.4, rows: 4, wall: TILE.planks, wallTint: col('#e2a27c'), roof: TILE.thatch, roofTint: straw, doorW: 2.4, pitch: 0.8, noFrontWindows: true });
  t.building('barn', b, 7);
}

export function smithy(t: Town, x: number, z: number, yaw: number) {
  const b = new Builder(t.ph, x, z, yaw, t.keepouts).clear(4.2);
  const w = 5.6, d = 4.4, hw = w / 2, hd = d / 2;
  b.wall(hw, -hd, -hw, -hd, 0, 3, TILE.stone, {});
  b.wall(-hw, -hd + 0.18, -hw, hd, 0, 3, TILE.stone, {});
  b.wall(hw, hd, hw, -hd + 0.18, 0, 3, TILE.stone, {});
  for (const sx of [-1, 1]) b.box(sx * hw, 1.35, hd + 0.2, 0.3, 2.7, 0.3, TILE.beam);
  b.box(0, 2.84, hd + 0.2, w + 0.3, 0.28, 0.3, TILE.beam);
  const gh = (hd + THICK / 2) * Math.tan(0.6) - 0.04;
  b.gable(-hw, -hd - 0.15, -hw, hd + 0.15, 2.7, gh, TILE.stone, col('#ffffff'));
  b.gable(hw, hd + 0.15, hw, -hd - 0.15, 2.7, gh, TILE.stone, col('#ffffff'));
  b.roof(w + 0.9, d, 2.98, 0.6, TILE.roof, col('#5a5048'));
  // forge, chimney, anvil, water trough
  b.box(-1.4, 0.45, -1.3, 1.4, 0.9, 1.2, TILE.brick);
  b.box(-1.4, 0.97, -1.3, 1.0, 0.14, 0.8, TILE.lava, { glow: 1.4 });
  b.box(0.9, 0.3, 0.2, 0.5, 0.6, 0.5, TILE.beam);
  b.box(0.9, 0.72, 0.2, 0.8, 0.24, 0.3, TILE.metal, { density: 4 });
  b.box(1.9, 0.3, -1.4, 0.7, 0.6, 1.4, TILE.planks);
  t.building('smithy', b, 5);
}

export function watchtower(t: Town, x: number, z: number, yaw: number) {
  const b = new Builder(t.ph, x, z, yaw, t.keepouts).clear(3.4);
  const w = 3.4, hw = w / 2, rows = 10, th = 0.45;
  const slit = (r: number): Opening => ({ at: (w - 0.46) / 2, w: 0.5, r0: r, r1: r, fill: 'none' });
  b.wall(-hw + 0.23, hw, hw - 0.23, hw, 0, rows, TILE.stone, { thick: th, openings: [{ at: (w - 0.46) / 2, w: 1.1, r0: 0, r1: 1, fill: 'door' }, slit(6)] });
  b.wall(hw - 0.23, -hw, -hw + 0.23, -hw, 0, rows, TILE.stone, { thick: th, openings: [slit(4), slit(8)] });
  b.wall(-hw, -hw + 0.23, -hw, hw - 0.23, 0, rows, TILE.stone, { thick: th, openings: [slit(3), slit(7)] });
  b.wall(hw, hw - 0.23, hw, -hw + 0.23, 0, rows, TILE.stone, { thick: th, openings: [slit(5)] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * hw, (rows * ROW) / 2, sz * hw, 0.5, rows * ROW, 0.5, TILE.stone);
  // a platform that overhangs, with battlements
  const top = rows * ROW;
  for (let i = 0; i < 4; i++) b.box(-1.8 + i * 1.2, top + 0.09, 0, 1.19, 0.18, 4.8, TILE.planks);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
    b.box(-1.8 + i * 1.2, top + 0.18 + 0.4, s * 2.2, 0.7, 0.8, 0.4, TILE.stone);
    if (i > 0 && i < 3) b.box(s * 2.2, top + 0.18 + 0.4, -1.8 + i * 1.2, 0.4, 0.8, 0.7, TILE.stone);
  }
  b.box(0, top + 0.18 + 1.6, 0, 0.12, 3.2, 0.12, TILE.beam);
  b.box(0.62, top + 0.18 + 2.75, 0, 1.1, 0.7, 0.05, TILE.cloth, { tint: col('#c8382c'), density: 0.3 });
  t.building('watchtower', b, 12);
}

export const buildVillage = (ph: Physics) => raise(ph, (town) => {
  const { keepouts, props } = town;
  const H = Math.PI / 2;

  const rose = col('#f0cdbc'), sage = col('#d4dcc0'), ochre = col('#f2d6a0'), sky = col('#cddbe4'), apricot = col('#f2caa0');
  const red = col('#a04a34'), rust = col('#96603c'), blue = col('#50677f'), green = col('#5c7050'), plum = col('#75505e'), teal = col('#45746e'), navy = col('#435474'), wine = col('#8a4440'), forest = col('#4d6a4c');

  // ---- cottages
  const cottages: [number, number, number, Partial<HouseOpts>][] = [
    [13, -8.5, -H, { w: 6.4, d: 5, wall: TILE.timber, wallTint: cream, roofTint: red, chimney: true, trim: teal, awning: col('#b8583e') }],
    [15.5, 9.5, -H, { w: 5.6, d: 4.6, wall: TILE.plaster, wallTint: rose, roofTint: blue, trim: navy }],
    [-13.5, 10.5, H, { w: 6, d: 4.8, wall: TILE.timber, wallTint: sage, roofTint: green, chimney: true, trim: wine, awning: col('#c8a254') }],
    [-9.5, 21.5, H, { w: 5.4, d: 4.6, wall: TILE.stone, wallTint: white, roof: TILE.thatch, roofTint: straw, post: TILE.stone, trim: forest }],
    [9.5, 20, -H, { w: 6, d: 4.8, wall: TILE.timber, wallTint: ochre, roofTint: rust, chimney: true, trim: navy, awning: col('#5c80a4') }],
    [-25, -13, 0.45, { w: 5.6, d: 4.6, wall: TILE.plaster, wallTint: sky, roof: TILE.thatch, roofTint: straw, trim: wine }],
    [21.5, -15, -0.5 - H, { w: 6, d: 4.8, wall: TILE.brick, wallTint: white, roofTint: slate, chimney: true, post: TILE.stone, trim: forest }],
    [9, -17.5, -H, { w: 5.4, d: 4.4, wall: TILE.timber, wallTint: apricot, roofTint: plum, trim: teal }],
    [-10.5, -14.5, H + 0.5, { w: 5.6, d: 4.6, wall: TILE.stone, wallTint: white, roofTint: red, post: TILE.stone, chimney: true, trim: navy, awning: col('#6a9070') }],
  ];
  for (const [x, z, yaw, o] of cottages) {
    const { b } = house(ph, keepouts, x, z, yaw, { w: 6, d: 5, rows: 3, wall: TILE.timber, wallTint: cream, roof: TILE.roof, roofTint: red, ...o });
    town.building('cottage', b, 5);
  }

  // ---- the inn: stone below, timber above
  inn(town, -15.5, -2.5, H);
  props.barrel(-10.6, 1.4); props.barrel(-10.4, 2.2); props.crates(-10.8, -6.6, 0.3); props.bench(-10.9, -4.2, H);

  // ---- the chapel, with its bell tower facing the plaza
  chapel(town, 0, -25.5, -H);

  // ---- the barn
  barn(town, -28, 5.5, H);
  props.hay(-22.8, 9.2, 0.3, 2); props.hay(-22.5, 10.6, 1.2); props.hay(-23.6, 1.2, -0.2, 2); props.cart(-21.5, 6.8, 0.25);
  props.fence(-33, 11, -23, 11); props.fence(-23, 11, -23, 19); props.fence(-23, 19, -33, 19); props.fence(-33, 19, -33, 11);
  props.hay(-28, 15, 0.6); props.hay(-30, 13.5, 1.9);

  // ---- the smithy: three walls, open to the street, with a glowing forge
  smithy(town, 24.5, 5, -H);
  props.crates(21.2, 8.6, 0.2); props.barrel(21.0, 1.6);

  // ---- the windmill
  {
    windmill(town, 25, -29, -0.75, col('#7a4a32'));
    props.hay(21.5, -25.5, 0.4, 2); props.crates(27.6, -24.6, 1);
  }

  // ---- the watchtower
  watchtower(town, -22, -28, 0.6);
  props.woodpile(-18.4, -26.5, 0.9);

  // ---- the town gate and the south wall
  gate(town, 0, 31, [23, 23], [red, blue]);

  // ---- the plaza: fountain, well, market
  waters(town);
  props.stall(-5.6, 4.2, 2.2, col('#b0543e'));
  props.stall(5.4, 4.6, -2.3, col('#4c6e98'));
  props.stall(-5.2, -5.0, 0.85, col('#c09a50'));
  props.crates(-2.6, 6.6, 0.4); props.barrel(3.2, 6.9); props.barrel(-7.4, 0.6); props.bench(2.9, -6.6, 0.4); props.bench(-2.6, -7.2, -0.3);
  props.cart(4.4, 13, 1.3);
  for (const [x, z] of [[2.6, 25], [-2.6, 25], [2.6, 15.5], [-2.6, 15.5], [8.2, 3.6], [-8.2, 3.6], [3.4, -8.6], [-3.4, -8.6], [15, 5.2], [-21, 0.8], [2.2, -15.5], [2.6, 35.5], [-2.6, 35.5]]) props.lamp(x, z);
  props.woodpile(17.5, -11.5, 0.4); props.woodpile(-17.2, 13.6, 1.2); props.hay(12.6, 23.5, 0.5); props.crate(-6.2, 18.2, 0.3); props.barrel(-6.4, 24.2); props.crates(6.2, 23.2, 1.2);
  props.fence(11, 12.5, 19.5, 12.5); props.fence(-17, 16.5, -11, 16.5);

  buildDistricts(town);
});
