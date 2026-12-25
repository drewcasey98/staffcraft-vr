import * as THREE from 'three';
import type { Stage } from './stage';
import type { Person, Task } from './villagers';
import type { Load } from './wares';
import { kitOf, type Item, type KitId } from './kit';
import type { Good, Site, Stead } from './stead';
import type { Woods } from './woods';
import type { Livestock } from './livestock';

/**
 * A day's work, as it looks. The books say how much each trade makes; this
 * sends the people who do it to the trees, the rock face and the oven, with the
 * right tool, and has them carry what they made to where it is wanted. All
 * places are given as they are in the kit of the building: x along its front,
 * z out of its door.
 */
type XZ = { x: number; z: number };
const spot = (i: Item, x: number, z: number): XZ => { const c = Math.cos(i.a), s = Math.sin(i.a); return { x: i.x + x * c + z * s, z: i.z - x * s + z * c }; };
const pick = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)], some = (a: number, b: number) => a + Math.random() * (b - a);
const LOADS: Partial<Record<Good, Load>> = { wheat: 'sack', flour: 'sack', bread: 'bread', wood: 'log', stone: 'block', ore: 'ore', tools: 'crate', planks: 'planks', eggs: 'eggs', milk: 'pail', fish: 'fish', wool: 'wool' };
/** Which places want what: it is carried there rather than to the barn, as often as not. */
const WANTS: Partial<Record<Good, KitId[]>> = { wheat: ['windmill', 'barn'], flour: ['bakery', 'barn'], bread: ['stall', 'tavern', 'inn', 'barn'], wood: ['barn', 'shop'], stone: ['barn', 'shop'], ore: ['smithy', 'barn'], tools: ['shop', 'barn'], planks: ['shop', 'barn'], eggs: ['stall', 'inn', 'barn'], milk: ['stall', 'tavern', 'barn'], fish: ['stall', 'tavern', 'inn'], wool: ['shop', 'barn'] };
const CHIP: Record<number, string> = { 0: '#e8c48a', 1: '#c8c4ba', 2: '#ffc060', 4: '#7a5a3c' };

export class Labour {
  private last = 0;
  private v = new THREE.Vector3();
  constructor(private stage: Stage, private books: Stead, private woods: Woods, private beasts: Livestock) {}

  private get goods() { return this.books.sites.filter((s) => !s.down && s.level > 0); }
  /** In front of the door of a building. */
  private front(i: Item, off = some(-0.7, 0.7)) { return spot(i, off, kitOf(i.k).d + 0.9); }
  /** The nearest place that has a use for it: its yard, or the square if there is none. */
  private store(good: Good, from: XZ): XZ {
    const list = this.goods.filter((s) => WANTS[good]?.includes(s.kit as KitId)).map((s) => this.front(s.key as Item));
    if (!list.length || Math.random() < 0.15) return { x: some(-4.5, -3), z: some(-4.5, 4) };
    const near = list.sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z));
    return near[Math.random() < 0.65 ? 0 : Math.floor(Math.random() * near.length)];
  }
  /** The sound of a tool, and what flies off. (Not all of them at once.) */
  private strike(on: number, at: XZ, y = 0.8) {
    const now = performance.now(), s = this.stage;
    this.v.set(at.x, s.ground(at.x, at.z) + y, at.z);
    if (now - this.last < 110) return;
    this.last = now;
    s.fx.sfx.at(this.v).toil(on);
    if (on !== 3 && this.v.distanceToSquared(s.head) < 900) { if (on === 2) s.fx.sparks(this.v, new THREE.Color('#ffb050'), 5, 2.5); else s.fx.debris(this.v, 2, 1.6, CHIP[on], 0.05, 0.8); }
  }
  /** So long at one place, with a tool. */
  private at(i: Item, on: number, act: Task['act'], secs: number, path: [number, number], into: [number, number] | null, to: [number, number], tool?: Task['tool'], y = 0.8): Task {
    const face = spot(i, ...to);
    return { ...spot(i, ...path), in: into ? spot(i, ...into) : undefined, to: face, act, secs, tool, stroke: on < 0 ? undefined : () => this.strike(on, face, y) };
  }
  private carry(good: Good, from: XZ, to = this.store(good, from)): Task { return { ...to, act: 'lift', secs: 1.4, load: LOADS[good] }; }
  private inside(i: Item, secs = some(7, 14)): Task { const k = kitOf(i.k); return { ...spot(i, 0, k.d + 0.9), in: spot(i, 0, k.d - 0.7), act: 'hide', secs }; }
  private tend(i: Item, secs = some(14, 30)): Task { const at = this.front(i, some(-1.3, 1.3)), k = kitOf(i.k); return Math.random() < 0.35 ? { ...at, to: spot(i, 0, k.d + 4), act: 'sweep', secs: secs * 0.5, tool: 'broom' } : { ...at, to: spot(i, 0, k.d + 6), act: 'tend', secs }; }

  /** What somebody who works there does next. `n` tells the ones who work in one place apart. */
  shift(site: Site, who: XZ, n: number, reach: (x: number, z: number) => boolean): Task[] | null {
    const i = site.key as Item, side = n % 2 ? 1 : -1;
    switch (site.kit) {
      case 'lodge': return this.fell(i, who, reach);
      case 'field': {
        const row = -2.1 + Math.floor(Math.random() * 7) * 0.7, x = some(0.2, 3.2) * side, out = [x * 1.15 > 0 ? 4.8 : -4.8, row] as [number, number];
        const jobs = [this.at(i, 4, 'hoe', some(8, 13), out, [x, row], [x - side * 0.2, row - 1.4], 'hoe', 0.1), this.at(i, 4, 'hoe', some(6, 10), out, [x * 0.5, row], [x * 0.5, row + 1.4], 'hoe', 0.1)];
        return Math.random() < 0.6 ? [...jobs, this.carry('wheat', i)] : [this.at(i, -1, 'sow', some(8, 12), out, [x, row], [x, row + 2]), ...jobs];
      }
      case 'quarry': return [this.at(i, 1, 'pick', some(11, 17), [side * 0.9 - 0.8, 3.9], [side * 0.8 - 0.8, -0.35], [side * 0.8 - 0.8, -2], 'pick'), ...(Math.random() < 0.7 ? [this.carry('stone', i)] : [this.at(i, 1, 'hammer', some(7, 11), [1.7, 3.9], [1.6, 2.6], [1.7, 1.4], 'hammer', 0.7)])];
      case 'mine': return [Math.random() < 0.5 ? { ...spot(i, 0, 4.1), in: spot(i, 0, 0.4), act: 'hide', secs: some(9, 16), stroke: undefined } : this.at(i, 1, 'pick', some(10, 15), [side * 2.2, 4.1], [side * 2.1, 1.25], [side * 2.0, -0.6], 'pick'), this.carry('ore', i)];
      case 'smithy': return [this.at(i, 2, 'hammer', some(11, 17), [0.6, 3.7], [0.9, 1.0], [0.9, 0.1], 'hammer', 0.95), ...(Math.random() < 0.5 ? [this.at(i, -1, 'tend', some(4, 7), [-1, 3.7], [-1.3, -0.1], [-1.4, -1.4])] : [this.carry('tools', i)])];
      case 'windmill': return [this.inside(i), this.carry('flour', i), ...(Math.random() < 0.5 ? [this.fetch('wheat', 'field', i)] : [])];
      case 'bakery': return Math.random() < 0.45 ? [this.at(i, -1, 'tend', some(8, 13), [3.9, 4.1], [3.7, 1.0], [3.9, 0]), this.carry('bread', i)] : [this.inside(i), this.carry('bread', i)];
      case 'sawmill': return [this.at(i, 3, 'saw', some(11, 17), [side * 1.2 - 0.3, 4.1], [side * 0.9 - 0.2, 1.5], [side * 0.9 - 0.2, 0.5], 'saw', 1), Math.random() < 0.7 ? this.carry('planks', i) : this.at(i, -1, 'lift', 1.6, [4.9, 1.2], null, [3.7, 1.2])];
      case 'hens': return [this.yard(i, 'sow', some(8, 13), [some(-1.4, 1.4), some(0.6, 1.6)], [some(-1, 1), 0]), ...(Math.random() < 0.6 ? [this.yard(i, 'lift', 2.2, [side * 0.8, -0.6], [side * 0.8, -1.8]), this.carry('eggs', i)] : [])];
      case 'dairy': case 'fold': {
        const cow = site.kit === 'dairy', secs = some(12, 18), b = this.beasts.hold(i, secs + 14);
        if (!b) return [this.yard(i, 'sow', some(6, 10), [side, 1.6], [side, 0])];
        return [this.yard(i, 'milk', secs, b.at, b.to), this.carry(cow ? 'milk' : 'wool', i), ...(Math.random() < 0.4 ? [this.yard(i, 'sow', some(5, 8), [side * 1.6, 1.9], [side * 1.6, 0.4])] : [])];
      }
      case 'dock': return [this.at(i, -1, 'fish', some(20, 38), [0, -5], [side * 0.72, 3.72], [side * 1.1, 9], 'rod'), this.carry('fish', i, this.store('fish', spot(i, 0, -5)))];
      case 'stall': return [this.at(i, -1, 'tend', some(24, 45), [0, -1.9], [0.1, -0.35], [0, 3])];
      case 'shop': case 'tavern': case 'inn': return Math.random() < 0.3 ? [this.inside(i, some(8, 16))] : [this.tend(i)];
      case 'post': return Math.random() < 0.4 ? [this.at(i, -1, 'lift', 2, [-1.6, 5.5], null, [-1.6, 3.6]), this.carry('tools', i, this.front(i, 3))] : [this.tend(i)];
    }
    return null;
  }
  /** Something done inside a fence: in by the gate, and out by it. */
  private yard(i: Item, act: Task['act'], secs: number, into: [number, number], to: [number, number]): Task { return { ...spot(i, 0, kitOf(i.k).d + 0.7), via: spot(i, 0, kitOf(i.k).d - 0.9), in: spot(i, ...into), to: spot(i, ...to), act, secs }; }
  /** What everybody does who has come to help with a building: planks up to it, and nails into it. */
  raise(i: Item, n: number): Task[] {
    const k = kitOf(i.k), nail = (e: number): Task => {
      // (round a dock there is water on three sides)
      const front = i.k === 'dock' || e % 2 === 0, u = i.k === 'dock' ? some(-1, 1) : front ? some(-0.8, 0.8) * k.w : (e % 4 === 1 ? 1 : -1) * (k.w + 1.15), v = i.k === 'dock' ? -k.d - 0.8 : front ? (e % 4 === 0 ? 1 : -1) * (k.d + 1.15) : some(-0.8, 0.8) * k.d, at = spot(i, u, v), to = i.k === 'dock' ? spot(i, u, 0) : front ? spot(i, u, 0) : spot(i, 0, v);
      return { ...at, to, act: Math.random() < 0.75 ? 'hammer' : 'saw', secs: some(6, 10), tool: 'hammer', stroke: () => this.strike(0, { x: at.x + (to.x - at.x) * 0.2, z: at.z + (to.z - at.z) * 0.2 }, 1) };
    };
    const l = [nail(n), nail(n + 1), nail(n + 2), nail(n + 3)].map((t) => (t.act === 'saw' ? { ...t, tool: 'saw' as const } : t));
    return n % 3 === 1 ? [{ ...l[0], act: 'lift', tool: undefined, stroke: undefined, secs: 1.4, load: 'planks' }, ...l] : l;
  }
  /** A load from the nearest place that makes it. */
  private fetch(good: Good, kit: KitId, to: Item): Task {
    const from = this.goods.filter((s) => s.kit === kit).map((s) => s.key as Item).sort((a, b) => Math.hypot(a.x - to.x, a.z - to.z) - Math.hypot(b.x - to.x, b.z - to.z))[0];
    if (!from) return this.inside(to, 4);
    const at = this.front(from);
    return { ...at, act: 'lift', secs: 1.4, done: (p: Person) => { p.tasks.splice(1, 0, this.carry(good, at, this.front(to))); } };
  }
  /** Out to a tree, down with it, and home with a log on the shoulder. */
  private fell(i: Item, who: XZ, reach: (x: number, z: number) => boolean): Task[] {
    const wild = this.woods.nearest(Math.random() < 0.5 ? who.x : i.x, Math.random() < 0.5 ? who.z : i.z, reach), yard = spot(i, 4.5, some(-0.6, 0.8));
    // no tree is big enough: there are always logs to split
    if (!wild) return [this.at(i, 0, 'chop', some(9, 14), [3.2, 3.7], null, [3.2, 1.9], 'axe', 0.5), this.carry('wood', i)];
    wild.taken = true;
    const a = Math.atan2(who.x - wild.x, who.z - wild.z) + some(-0.5, 0.5), stand = { x: wild.x + Math.sin(a) * 1.0, z: wild.z + Math.cos(a) * 1.0 };
    const chop: Task = {
      ...stand, to: wild, act: 'chop', secs: some(9, 13), tool: 'axe', stroke: () => this.strike(0, { x: wild.x + Math.sin(a) * 0.3, z: wild.z + Math.cos(a) * 0.3 }, 0.8),
      done: () => this.woods.drop(wild, a + Math.PI), off: () => { wild.taken = false; },
    };
    const logs: Task[] = [chop, { x: wild.x - Math.sin(a) * 1.6, z: wild.z - Math.cos(a) * 1.6, act: 'lift', secs: 1.6 }, { ...yard, act: 'lift', secs: 1.4, load: 'log' }];
    return Math.random() < 0.4 ? [...logs, this.at(i, 0, 'chop', some(7, 10), [3.2, 3.7], null, [3.2, 1.9], 'axe', 0.5)] : logs;
  }
}
