import * as THREE from 'three';
import { TILE } from './atlas';
import { Builder, col, house, rand, reseed, vary, windmill, type Building, type Spinner, type Town } from './build';
import type { Physics, Piece, PieceSpec } from './pieces';
import { battlements, bridge, dwelling, flag, shaft } from './town';
import { barn, chapel, inn, raise, smithy, watchtower, waters, type Village } from './village';

/**
 * The box of buildings a player's own village is made from, and the village
 * itself: a list of what stands where, kept in the browser. Every building is
 * made by the same code as those of Emberfall, from the same pieces, so all of
 * it can be knocked down, lifted up and walked through.
 */
export type KitId = 'cottage' | 'shop' | 'tall' | 'inn' | 'barn' | 'windmill' | 'chapel' | 'tower' | 'smithy' | 'stall' | 'wall' | 'gate' | 'tree' | 'fence' | 'lamp' | 'cart' | 'bench' | 'hay' | 'field' | 'lodge' | 'quarry' | 'mine' | 'bakery' | 'tavern' | 'post';
export interface Kit { id: KitId; name: string; /** Half its length and half its depth, and how tall it is. */ w: number; d: number; tall: number; make(t: Town, x: number, z: number, yaw: number): void }
const CLOTHS = ['#b0543e', '#4c6e98', '#c09a50', '#62886c', '#86668e'], PALE = col('#fff4e0');

export const KITS: Kit[] = [
  { id: 'cottage', name: 'Cottage', w: 3.7, d: 3, tall: 5, make: (t, x, z, a) => dwelling(t, x, z, a, 'cottage') },
  { id: 'shop', name: 'Shop', w: 3.7, d: 3.3, tall: 8, make: (t, x, z, a) => dwelling(t, x, z, a, 'shop') },
  { id: 'tall', name: 'Tall house', w: 3.3, d: 3, tall: 9, make: (t, x, z, a) => dwelling(t, x, z, a, 'tall') },
  { id: 'inn', name: 'Inn', w: 5.3, d: 4.1, tall: 9, make: inn },
  { id: 'barn', name: 'Barn', w: 4.7, d: 3.7, tall: 7, make: barn },
  { id: 'windmill', name: 'Windmill', w: 2.8, d: 3, tall: 11, make: (t, x, z, a) => windmill(t, x, z, a, col('#7a4a32')) },
  { id: 'chapel', name: 'Chapel', w: 7.2, d: 3.8, tall: 14, make: (t, x, z, a) => { const k = 1.6; chapel(t, x - Math.cos(a) * k, z + Math.sin(a) * k, a); } },
  { id: 'tower', name: 'Watchtower', w: 2.5, d: 2.5, tall: 12, make: watchtower },
  { id: 'smithy', name: 'Smithy', w: 3.3, d: 2.8, tall: 5, make: smithy },
  { id: 'stall', name: 'Market stall', w: 1.5, d: 1.1, tall: 2.5, make: (t, x, z, a) => t.props.stall(x, z, a, col(CLOTHS[Math.floor(rand() * CLOTHS.length)])) },
  { id: 'wall', name: 'Town wall', w: 3.65, d: 0.7, tall: 5, make: rampart },
  { id: 'gate', name: 'Gatehouse', w: 4.4, d: 1.5, tall: 9, make: gatehouse },
  { id: 'tree', name: 'Tree', w: 1, d: 1, tall: 6, make: () => {} },
  { id: 'fence', name: 'Fence', w: 2.1, d: 0.15, tall: 1.1, make: (t, x, z, a) => { const c = Math.cos(a) * 2, s = Math.sin(a) * 2; t.props.fence(x - c, z + s, x + c, z - s); } },
  { id: 'lamp', name: 'Street lamp', w: 0.3, d: 0.3, tall: 2.8, make: (t, x, z) => t.props.lamp(x, z) },
  { id: 'cart', name: 'Hay cart', w: 1.25, d: 0.7, tall: 1.3, make: (t, x, z, a) => t.props.cart(x, z, a) },
  { id: 'bench', name: 'Bench', w: 0.9, d: 0.3, tall: 0.6, make: (t, x, z, a) => t.props.bench(x, z, a) },
  { id: 'hay', name: 'Haystack', w: 0.8, d: 0.6, tall: 1.4, make: (t, x, z, a) => t.props.hay(x, z, a, 2) },
  // --- where the work of a growing town is done (see `stead.ts`)
  { id: 'field', name: 'Wheat field', w: 4.2, d: 3.3, tall: 1.6, make: field },
  { id: 'lodge', name: "Woodcutter's", w: 3.6, d: 2.6, tall: 4.5, make: lodge },
  { id: 'quarry', name: 'Quarry', w: 3.6, d: 3, tall: 4, make: quarry },
  { id: 'mine', name: 'Mine', w: 3.4, d: 3.2, tall: 4, make: mine },
  { id: 'bakery', name: 'Bakery', w: 4, d: 3.2, tall: 6, make: bakery },
  { id: 'tavern', name: 'Tavern', w: 4.4, d: 4, tall: 8, make: tavern },
  { id: 'post', name: 'Trading post', w: 4.8, d: 3.8, tall: 7, make: post },
];
const KIT = new Map(KITS.map((k) => [k.id, k]));
export const kitOf = (id: KitId) => KIT.get(id)!;

function rampart(t: Town, x: number, z: number, yaw: number) {
  const b = new Builder(t.ph, x, z, yaw, t.keepouts).clear(1.4).clear(1.4, 2.4, 0).clear(1.4, -2.4, 0);
  b.wall(-3.6, 0, 3.6, 0, 0, 4, TILE.stone, { thick: 0.9, panel: 1.8, tint: PALE });
  battlements(b, -3.5, 0.2, 3.5, 0.2, 3.6, PALE);
  t.building('wall', b, 2);
}
function gatehouse(t: Town, x: number, z: number, yaw: number) {
  const b = new Builder(t.ph, x, z, yaw, t.keepouts).clear(2, -3.2, 0).clear(2, 3.2, 0), roof = vary(col('#46587c'), 0.1);
  for (const s of [-1, 1]) {
    const top = shaft(b, s * 3.1, 0, 2.3, 2.5, 6, { tint: PALE, thick: 0.4, door: false, windows: [4] });
    b.box(s * 3.1, top + 0.1, 0, 2.9, 0.2, 3.1, TILE.stone, { tint: col('#d8d4cc') });
    b.spire(s * 3.1, 0, top + 0.2, 2.8, 2.6, roof);
  }
  b.box(0, 4.4, 0, 4.1, 0.9, 1.5, TILE.stone, { tint: PALE });
  for (const x1 of [-1.1, 0, 1.1]) b.box(x1, 5.2, 0.45, 0.6, 0.7, 0.5, TILE.stone, { tint: vary(PALE) });
  b.box(0, 3.1, 0.82, 1, 1.7, 0.06, TILE.cloth, { tint: col('#b83a2c'), density: 0.3 });
  flag(b, 0, 4.85, -0.3, col('#c8382c'), 2.4);
  t.building('gate', b, 6);
}

const SOIL = col('#8a6a4a'), GOLD = col('#e8c468'), ROCK = col('#b8b4ac');
/** Rows of wheat in turned earth, a fence along the back, and somebody of straw to keep the crows off. */
function field(t: Town, x: number, z: number, yaw: number) {
  const b = new Builder(t.ph, x, z, yaw, t.keepouts).clear(4.4);
  b.box(0, 0.06, 0, 8, 0.12, 6, TILE.soil, { tint: SOIL, density: 2 });
  for (let r = 0; r < 8; r++) for (const sx of [-2.85, -0.95, 0.95, 2.85]) { const tall = 0.75 + rand() * 0.35; b.box(sx + (rand() - 0.5) * 0.2, 0.12 + tall / 2, -2.45 + r * 0.7, 1.75, tall, 0.3, TILE.hay, { tint: vary(GOLD, 0.16), density: 0.15 }); }
  for (const sx of [-4, -2, 0, 2, 4]) b.box(sx, 0.55, -3.1, 0.14, 1.1, 0.14, TILE.beam, { density: 0.7 });
  for (const y of [0.45, 0.85]) b.box(0, y, -3.1, 8, 0.1, 0.06, TILE.planks, { density: 0.6 });
  b.box(3.4, 0.9, 2.4, 0.12, 1.8, 0.12, TILE.beam, { density: 0.7 });
  b.box(3.4, 1.3, 2.4, 1.3, 0.1, 0.1, TILE.beam, { density: 0.6 });
  b.box(3.4, 1.2, 2.4, 0.5, 0.6, 0.24, TILE.cloth, { tint: col('#a8543c'), density: 0.3 });
  b.box(3.4, 1.72, 2.4, 0.3, 0.3, 0.3, TILE.hay, { density: 0.2 });
  t.building('field', b, 1.2);
}
/** A plank hut with the winter's logs stacked beside it, and a block to split them on. */
function lodge(t: Town, x: number, z: number, yaw: number) {
  const { b } = house(t.ph, t.keepouts, x - Math.cos(yaw) * 0.9, z + Math.sin(yaw) * 0.9, yaw, { w: 4.6, d: 4, rows: 3, wall: TILE.planks, wallTint: col('#b98a5c'), roof: TILE.thatch, roofTint: col('#c8b070'), pitch: 0.7, panel: 1.5 });
  for (let r = 0; r < 3; r++) for (let i = 0; i < 3 - r; i++) b.box(3.3, 0.14 + r * 0.27, -0.9 + i * 0.3 + r * 0.15, 1.6, 0.26, 0.28, TILE.beam, { density: 0.6, tint: vary(col('#c9a074'), 0.15) });
  for (let r = 0; r < 2; r++) for (let i = 0; i < 2 - r; i++) b.box(3.3, 0.14 + r * 0.27, 0.6 + i * 0.3 + r * 0.15, 1.6, 0.26, 0.28, TILE.beam, { density: 0.6, tint: vary(col('#c9a074'), 0.15) });
  b.box(3.2, 0.25, 1.9, 0.6, 0.5, 0.6, TILE.beam, { density: 0.8, tint: col('#a8845c') });
  b.box(3.2, 0.62, 1.9, 0.08, 0.5, 0.3, TILE.metal, { density: 2, rot: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.5) });
  t.building('lodge', b, 4);
}
/** A face of rock cut in steps, the blocks that came out of it, and a hoist to lift them. */
function quarry(t: Town, x: number, z: number, yaw: number) {
  const b = new Builder(t.ph, x, z, yaw, t.keepouts).clear(4);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 4 - r; i++) b.box(-2.7 + i * 1.5 + r * 0.4 + (rand() - 0.5) * 0.15, 0.45 + r * 0.9, -2.2 + r * 0.25, 1.5, 0.9, 1.5 - r * 0.2, TILE.crag, { tint: vary(ROCK, 0.1), density: 2.4 });
  for (const [bx, bz] of [[1.2, 1.6], [2.2, 1.7], [1.7, 1.65]]) b.box(bx, bx === 1.7 ? 1.05 : 0.35, bz, 0.9, 0.7, 0.7, TILE.stone, { tint: vary(col('#e4e0d6'), 0.06), density: 2.2 });
  b.box(-1.6, 0.3, 1.9, 0.7, 0.6, 0.6, TILE.stone, { tint: col('#e4e0d6'), density: 2.2 });
  // the hoist
  b.box(2.6, 1.7, -0.6, 0.2, 3.4, 0.2, TILE.beam, { density: 0.8 });
  b.box(1.7, 3.3, -0.6, 2.2, 0.18, 0.18, TILE.beam, { density: 0.7 });
  b.box(2.05, 2.75, -0.6, 1.1, 0.12, 0.12, TILE.beam, { density: 0.6, rot: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.8) });
  b.box(0.7, 2.6, -0.6, 0.05, 1.3, 0.05, TILE.metal, { density: 1 });
  b.box(0.7, 1.75, -0.6, 0.6, 0.45, 0.6, TILE.stone, { tint: col('#e4e0d6'), density: 2.2 });
  t.building('quarry', b, 3.6);
}
/** A way into the hill, propped with timber, with a tub of ore on rails outside. */
function mine(t: Town, x: number, z: number, yaw: number) {
  const b = new Builder(t.ph, x, z, yaw, t.keepouts).clear(4);
  for (let r = 0; r < 3; r++) for (const sx of [-1, 0, 1]) { if (r < 2 && sx === 0) continue; b.box(sx * (1.9 - r * 0.25) + (rand() - 0.5) * 0.2, 0.65 + r * 1.2, -1.2, 2 - r * 0.2, 1.3, 3.2 - r * 0.5, TILE.crag, { tint: vary(col('#8e8880'), 0.1), density: 2.4 }); }
  b.box(0, 1.2, -2.3, 1.9, 2.4, 1, TILE.crag, { tint: col('#3a3632'), density: 2.4 });
  for (const sx of [-0.95, 0.95]) b.box(sx, 1.2, 0.5, 0.26, 2.4, 0.26, TILE.beam, { density: 0.8 });
  b.box(0, 2.5, 0.5, 2.5, 0.26, 0.3, TILE.beam, { density: 0.8 });
  for (const sx of [-0.4, 0.4]) b.box(sx, 0.05, 1.6, 0.08, 0.1, 2.6, TILE.metal, { density: 2 });
  b.box(0, 0.5, 2.2, 1, 0.6, 1.2, TILE.planks, { density: 0.7, tint: col('#8a6a48') });
  for (const [ox, oz] of [[-0.2, 2], [0.2, 2.4], [0, 2.2]]) b.box(ox, 0.92, oz, 0.42, 0.3, 0.42, TILE.metal, { tint: vary(col('#c88a5a'), 0.2), density: 3 });
  t.props.lamps.push(b.lantern(1.25, 2.1, 0.62, 0.42));
  t.building('mine', b, 3.6);
}
/** A plastered house with a brick oven built on at the side, and the morning's loaves on a board. */
function bakery(t: Town, x: number, z: number, yaw: number) {
  const { b } = house(t.ph, t.keepouts, x - Math.cos(yaw) * 1.1, z + Math.sin(yaw) * 1.1, yaw, { w: 5.4, d: 5, rows: 3, wall: TILE.plaster, wallTint: col('#f4e6c8'), roof: TILE.roof, roofTint: col('#a8543c'), pitch: 0.75, trim: col('#7a4a32'), awning: col('#e2a52a'), panel: 1.5 });
  b.box(3.9, 0.7, -0.6, 1.6, 1.4, 2, TILE.brick, { density: 2 });
  b.box(3.9, 0.62, 0.42, 0.8, 0.5, 0.06, TILE.lava, { glow: 1.2 });
  b.pillar(3.9, -1.2, 1.4, 6, 0.7, 0.7, TILE.brick, col('#ffffff'));
  b.box(3.9, 0.45, 1.6, 1.5, 0.08, 0.7, TILE.planks, { density: 0.6 });
  for (const sx of [-0.45, 0, 0.45]) b.box(3.9 + sx, 0.58, 1.6, 0.34, 0.18, 0.5, TILE.hay, { tint: col('#c88a4a'), density: 0.3 });
  for (const sx of [-0.6, 0.6]) b.box(3.9 + sx, 0.2, 1.6, 0.1, 0.4, 0.6, TILE.beam, { density: 0.7 });
  t.building('bakery', b, 5);
}

/** Two floors and a green sign with a jug on it, and tables outside for when the weather is kind. */
function tavern(t: Town, x: number, z: number, yaw: number) {
  const { b } = house(t.ph, t.keepouts, x + Math.sin(yaw) * -0.9, z + Math.cos(yaw) * -0.9, yaw, { w: 7, d: 5, rows: 5, wall: TILE.plaster, wallTint: col('#ecd9b4'), roof: TILE.roof, roofTint: col('#3f7a5c'), pitch: 0.8, trim: col('#5a3a26'), awning: col('#3f7a5c'), panel: 1.6 });
  // the tables, with a jug and two mugs on each
  for (const sx of [-2.6, 2.6]) {
    b.box(sx, 0.78, 4.1, 1.7, 0.1, 0.9, TILE.planks, { density: 0.6 });
    for (const lx of [-0.65, 0.65]) b.box(sx + lx, 0.37, 4.1, 0.12, 0.74, 0.7, TILE.beam, { density: 0.6 });
    for (const bz of [3.35, 4.85]) b.box(sx, 0.42, bz, 1.6, 0.1, 0.32, TILE.planks, { density: 0.6, tint: col('#a87a4c') });
    b.box(sx - 0.2, 0.97, 4.1, 0.2, 0.28, 0.2, TILE.metal, { density: 1.5, tint: col('#d8a45a') });
    for (const mx of [0.25, 0.55]) b.box(sx + mx, 0.91, 4.0 + mx * 0.3, 0.13, 0.16, 0.13, TILE.beam, { density: 0.8, tint: col('#e0b070') });
  }
  for (const [bx, bz, by] of [[-3.9, 2.2, 0.45], [-3.9, 1.3, 0.45], [-3.9, 1.75, 1.2]]) b.box(bx, by, bz, 0.8, 0.8, 0.8, TILE.beam, { density: 0.7, tint: col('#9a6a40') });
  t.props.lamps.push(b.lantern(1.3, 2.4, 2.9, 0.42), b.lantern(-1.3, 2.4, 2.9, 0.42));
  t.building('tavern', b, 7);
}
/** A long open shed with a flag on it, stacked with other people's goods, and a wagon waiting outside. */
function post(t: Town, x: number, z: number, yaw: number) {
  const { b } = house(t.ph, t.keepouts, x - Math.sin(yaw) * 1.2, z - Math.cos(yaw) * 1.2, yaw, { w: 8, d: 4.6, rows: 3, wall: TILE.planks, wallTint: col('#a8744a'), roof: TILE.thatch, roofTint: col('#c25a3c'), pitch: 0.7, awning: col('#d88a2a'), panel: 1.6 });
  for (const [bx, by, bz, k] of [[3.6, 0.45, 2.5, 0.9], [2.7, 0.4, 2.7, 0.8], [3.2, 1.2, 2.6, 0.75], [-3.7, 0.4, 2.3, 0.8]]) b.box(bx, by, bz, k, k, k, TILE.planks, { density: 0.5, tint: vary(col('#c89a64'), 0.12) });
  for (const [bx, bz] of [[1.8, 2.9], [1.5, 2.4]]) b.box(bx, 0.3, bz, 0.6, 0.6, 0.5, TILE.cloth, { density: 0.6, tint: col('#d8c49a') });
  // the wagon
  b.box(-1.6, 0.85, 3.6, 2.6, 0.14, 1.3, TILE.planks, { density: 0.6 });
  for (const s of [-1, 1]) { b.box(-1.6, 1.15, 3.6 + s * 0.62, 2.6, 0.5, 0.1, TILE.planks, { density: 0.5, tint: col('#8a5a34') }); for (const wx of [-2.4, -0.8]) b.box(wx, 0.45, 3.6 + s * 0.78, 0.9, 0.9, 0.12, TILE.beam, { density: 0.7, tint: col('#6a4428') }); }
  b.box(-1.6, 1.75, 3.6, 2.3, 0.9, 1.15, TILE.cloth, { density: 0.25, tint: col('#efe4c8') });
  flag(b, 3.6, 4.2, -0.6, col('#d88a2a'), 2.2);
  t.props.lamps.push(b.lantern(-1.2, 2.4, 1.3, 0.42));
  t.building('post', b, 6);
}

// ---------------------------------------------------------------- the village

/** Something the player put down. `v` is the throw of the dice it was made with, so it always looks the same. */
export interface Item { k: KitId; x: number; z: number; a: number; v: number }
/** What became of it in the world. */
export interface Built { structures: number[]; spinners: Spinner[]; buildings: Building[]; lamps: Piece[] }

const STARTER: [KitId, number, number, number][] = [
  ['cottage', -10, 9, 1.57], ['shop', 10, 8, -1.57], ['tall', -11, -4, 1.57], ['cottage', 12, -8.5, -1.2], ['stall', -5, 4.6, 2.3], ['lamp', 2.8, 12, 0], ['lamp', -2.8, 12, 0], ['lamp', 2.8, 21, 0], ['lamp', -2.8, 21, 0],
  ['tree', -5.5, 15, 0], ['tree', 16, 16, 1], ['tree', -19, 6, 2], ['tree', -16, 18, 3], ['tree', 6, -15, 4], ['tree', -8, -14, 0.6], ['fence', -10, 15, 0], ['hay', 14, 13, 0.4], ['cart', 6, 15, 1.2], ['bench', -3, -5, 0.4],
];
/** A town that grows starts from one cottage by the fountain. */
const SEED: [KitId, number, number, number][] = [['cottage', -8, 7, 1.57], ['tree', 9, 9, 1], ['tree', -11, -6, 2]];
const SLOTS = { village: { key: 'staffcraft.village', starter: STARTER, most: 90 }, stead: { key: 'staffcraft.stead.2.plan', starter: SEED, most: 140 } };
export type Slot = keyof typeof SLOTS;
/** Half the width of the brook, where it runs, and where the one bridge over it stands. */
export const BROOK = [[52, -70], [36, -46], [27, -28], [23.5, -14], [25, 0], [23, 13], [27, 28], [40, 48], [54, 74]];
const BRIDGE = { x: 24.8, z: 3, w: 6, d: 2 };

export const own = {
  slot: 'village' as Slot,
  /** Which of the player's two places this is: the village that is only for building, or the town that grows. */
  use(slot: Slot) { if (slot !== this.slot) { this.slot = slot; this.items = null; } },
  items: null as Item[] | null,
  built: new Map<Item, Built>(),
  /** The tools the village was laid out with. What is added later is added with the same ones. */
  town: null as Town | null,

  get plan(): Item[] {
    if (this.items) return this.items;
    try {
      const l = JSON.parse(localStorage.getItem(SLOTS[this.slot].key) ?? 'null') as Item[] | null;
      if (Array.isArray(l)) this.items = l.filter((i) => KIT.has(i?.k) && [i.x, i.z, i.a, i.v].every(Number.isFinite)).slice(0, SLOTS[this.slot].most);
    } catch { /* nothing kept, or not to be read */ }
    return (this.items ??= SLOTS[this.slot].starter.map(([k, x, z, a], i) => ({ k, x, z, a, v: 71 + i * 13 })));
  },
  save() { try { localStorage.setItem(SLOTS[this.slot].key, JSON.stringify(this.plan.map((i) => ({ k: i.k, x: +i.x.toFixed(2), z: +i.z.toFixed(2), a: +i.a.toFixed(3), v: i.v })))); } catch { /* private browsing */ } },

  /** Puts one thing up, on ground that is `y` high there. */
  put(i: Item, y: number) {
    const t = this.town!, from = t.ph.upcoming, kept = t.keepouts.length, n = [t.spinners.length, this.houses.length, t.props.lamps.length];
    t.ph.lift = y;
    reseed(i.v);
    kitOf(i.k).make(t, i.x, i.z, i.a);
    t.ph.lift = 0;
    t.keepouts.length = kept; // it may not stay: the grass is cut for it, not kept from growing (see Workshop.mow)
    const structures = Array.from({ length: t.ph.upcoming - from }, (_, k) => from + k);
    this.built.set(i, { structures, spinners: t.spinners.slice(n[0]), buildings: this.houses.slice(n[1]), lamps: t.props.lamps.slice(n[2]) });
    // (a stall is nobody's house, and yet somebody works there)
    if (i.k === 'stall' && structures.length) this.built.get(i)!.buildings.push({ name: 'stall', x: i.x, z: i.z, height: kitOf(i.k).tall, structure: structures[0] });
    return this.built.get(i)!;
  },
  /** Takes it down again. */
  take(i: Item) {
    const b = this.built.get(i), t = this.town!;
    if (!b) return;
    const drop = <T>(list: T[], gone: T[]) => { for (const g of gone) { const k = list.indexOf(g); if (k >= 0) list.splice(k, 1); } };
    drop(t.spinners, b.spinners); drop(this.houses, b.buildings); drop(t.props.lamps, b.lamps);
    t.ph.demolish(b.structures);
    this.built.delete(i);
  },
  houses: [] as Building[],
};

/** The player's village, as they left it. `height`: how high the land is. */
export const buildOwn = (ph: Physics, height: (x: number, z: number) => number, slot: Slot = 'village'): Village => raise(ph, (t) => {
  own.use(slot);
  own.built.clear();
  own.houses = [];
  own.town = { ...t, building: (name, b, tall) => { t.building(name, b, tall); own.houses.push({ name, x: b.x, z: b.z, height: tall, structure: b.structure }); } };
  waters(t);
  bridge(t, BRIDGE.x - BRIDGE.w, BRIDGE.x + BRIDGE.w, BRIDGE.z, 2.8, false);
  for (const i of own.plan) own.put(i, ground(i, height));
});

/** How high it has to stand: on the lowest ground under it. */
export function ground(i: { k: KitId; x: number; z: number; a: number }, height: (x: number, z: number) => number) {
  return Math.min(...corners(i).map(([x, z]) => height(x, z)));
}
export function corners(i: { k: KitId; x: number; z: number; a: number }, pad = 0) {
  const { w, d } = kitOf(i.k), c = Math.cos(i.a), s = Math.sin(i.a);
  return [[1, 1], [1, -1], [-1, -1], [-1, 1], [0, 0]].map(([u, v]) => { const x = u * (w + pad), z = v * (d + pad); return [i.x + x * c + z * s, i.z - x * s + z * c]; });
}
/** Do two of them stand in each other's way? (Walls and fences may touch end to end.) */
export function clash(a: { k: KitId; x: number; z: number; a: number }, b: { k: KitId; x: number; z: number; a: number }) {
  const slack = -0.25, [A, B] = [corners(a, slack), corners(b, slack)];
  for (const o of [a, b]) for (const q of [0, Math.PI / 2]) {
    const ux = Math.cos(o.a + q), uz = -Math.sin(o.a + q), on = (l: number[][]) => l.map(([x, z]) => x * ux + z * uz), [p, r] = [on(A), on(B)];
    if (Math.max(...p) < Math.min(...r) || Math.max(...r) < Math.min(...p)) return false;
  }
  return true;
}
/** What was there before the player: the fountain, the well, and the bridge. */
export const FIXED: { x: number; z: number; r: number }[] = [{ x: 0, z: 0, r: 2.7 }, { x: 6.2, z: -3.6, r: 1.4 }, { x: BRIDGE.x - 4, z: BRIDGE.z, r: 2 }, { x: BRIDGE.x + 4, z: BRIDGE.z, r: 2 }];

/** The pieces of one building with nothing behind them, for a model of it. */
export function sketch(k: Kit, v: number): PieceSpec[] {
  const list: PieceSpec[] = [];
  const ph = {
    lift: 0, roofs: new Map(), newStructure: () => 0, orphan() {}, moveKinematic() {}, adopt() {},
    add: (s: PieceSpec) => { list.push(s); return { ...s, pos: s.p, quat: s.q, kind: 'fixed', gone: false } as unknown as Piece; },
  } as unknown as Physics;
  raiseOne(ph, k, v);
  return list;
}
function raiseOne(ph: Physics, k: Kit, v: number) {
  const t = own.town!, props = Object.assign(Object.create(Object.getPrototypeOf(t.props)), { ph, keepouts: [], lamps: [], hearths: [] });
  reseed(v);
  k.make({ ph, keepouts: [], props, spinners: [], beacons: [], signals: [], building: () => {} }, 0, 0, 0);
}
export const dice = (n: number) => 11 + ((n * 37) % 997);
