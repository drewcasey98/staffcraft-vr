import * as THREE from 'three';
import { TILE } from './atlas';
import { Builder, col, rand, reseed, vary, windmill, type Building, type Spinner, type Town } from './build';
import type { Physics, Piece, PieceSpec } from './pieces';
import { battlements, bridge, dwelling, flag, shaft } from './town';
import { barn, chapel, inn, raise, smithy, watchtower, waters, type Village } from './village';

/**
 * The box of buildings a player's own village is made from, and the village
 * itself: a list of what stands where, kept in the browser. Every building is
 * made by the same code as those of Emberfall, from the same pieces, so all of
 * it can be knocked down, lifted up and walked through.
 */
export type KitId = 'cottage' | 'shop' | 'tall' | 'inn' | 'barn' | 'windmill' | 'chapel' | 'tower' | 'smithy' | 'stall' | 'wall' | 'gate' | 'tree' | 'fence' | 'lamp' | 'cart' | 'bench' | 'hay';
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

// ---------------------------------------------------------------- the village

/** Something the player put down. `v` is the throw of the dice it was made with, so it always looks the same. */
export interface Item { k: KitId; x: number; z: number; a: number; v: number }
/** What became of it in the world. */
export interface Built { structures: number[]; spinners: Spinner[]; buildings: Building[]; lamps: Piece[] }

const STARTER: [KitId, number, number, number][] = [
  ['cottage', -10, 9, 1.57], ['shop', 10, 8, -1.57], ['tall', -11, -4, 1.57], ['cottage', 12, -8.5, -1.2], ['stall', -5, 4.6, 2.3], ['lamp', 2.8, 12, 0], ['lamp', -2.8, 12, 0], ['lamp', 2.8, 21, 0], ['lamp', -2.8, 21, 0],
  ['tree', -5.5, 15, 0], ['tree', 16, 16, 1], ['tree', -19, 6, 2], ['tree', -16, 18, 3], ['tree', 6, -15, 4], ['tree', -8, -14, 0.6], ['fence', -10, 15, 0], ['hay', 14, 13, 0.4], ['cart', 6, 15, 1.2], ['bench', -3, -5, 0.4],
];
const KEY = 'staffcraft.village';
/** Half the width of the brook, where it runs, and where the one bridge over it stands. */
export const BROOK = [[52, -70], [36, -46], [27, -28], [23.5, -14], [25, 0], [23, 13], [27, 28], [40, 48], [54, 74]];
const BRIDGE = { x: 24.8, z: 3, w: 6, d: 2 };

export const own = {
  items: null as Item[] | null,
  built: new Map<Item, Built>(),
  /** The tools the village was laid out with. What is added later is added with the same ones. */
  town: null as Town | null,

  get plan(): Item[] {
    if (this.items) return this.items;
    try {
      const l = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Item[] | null;
      if (Array.isArray(l)) this.items = l.filter((i) => KIT.has(i?.k) && [i.x, i.z, i.a, i.v].every(Number.isFinite)).slice(0, 90);
    } catch { /* nothing kept, or not to be read */ }
    return (this.items ??= STARTER.map(([k, x, z, a], i) => ({ k, x, z, a, v: 71 + i * 13 })));
  },
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.plan.map((i) => ({ k: i.k, x: +i.x.toFixed(2), z: +i.z.toFixed(2), a: +i.a.toFixed(3), v: i.v })))); } catch { /* private browsing */ } },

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
export const buildOwn = (ph: Physics, height: (x: number, z: number) => number): Village => raise(ph, (t) => {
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
