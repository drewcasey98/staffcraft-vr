import * as THREE from 'three';
import type { Stage } from './stage';
import type { Enemy, Horde, Quarry } from './enemies';
import { TILE, sculptMaterial } from './atlas';
import { Cast } from './cast';
import { energyMaterial, zoneGeometry } from './energy';
import { crosses, type Block } from './route';
import { land } from './realm';

/**
 * Towers for the tabletop. They wait along the edge of the table, each on a
 * stand of its own: pinch one, carry it over the land and let go, and it stands
 * where you put it and fights. Pinch it again to put it somewhere else, set one
 * down on another of its kind to make that one stronger, or drop it over the
 * edge to sell it. Golems that find one in their way tear it down.
 */
export type PostId = 'bolt' | 'ember' | 'frost' | 'stone' | 'storm' | 'wall';
interface Kind { id: PostId; name: string; does: string; color: string; cost: number; reach: number; hp: number; every: number; harm: number }
export const POSTS: Kind[] = [
  { id: 'bolt', name: 'Bolt thrower', does: 'Quick bolts, one at a time', color: '#ffe2a0', cost: 60, reach: 22, hp: 190, every: 0.9, harm: 27 },
  { id: 'ember', name: 'Ember bowl', does: 'Fire on all who come close', color: '#ff9a4a', cost: 80, reach: 11, hp: 240, every: 0.25, harm: 7 },
  { id: 'frost', name: 'Frost lantern', does: 'Slows them, and freezes some', color: '#9fdcff', cost: 80, reach: 15, hp: 190, every: 4, harm: 8 },
  { id: 'stone', name: 'Stone sling', does: 'Boulders, a long way', color: '#d8b48a', cost: 110, reach: 33, hp: 210, every: 3.2, harm: 58 },
  { id: 'storm', name: 'Storm needle', does: 'Lightning that leaps', color: '#c8b0ff', cost: 140, reach: 19, hp: 220, every: 2.4, harm: 38 },
  { id: 'wall', name: 'Briar wall', does: 'Holds them up', color: '#a8d878', cost: 30, reach: 0, hp: 430, every: 0.5, harm: 7 },
];
/** What each step up is worth: harm, reach, health, and how much sooner it strikes again. */
const HARM = [1, 1.75, 2.8], REACH = [1, 1.12, 1.25], TOUGH = [1, 1.6, 2.4], HASTE = [1, 0.86, 0.72], TOP = 2;
/** What a golem is worth, and what comes back when a tower is sold. */
const WORTH: Record<string, number> = { golem: 8, guard: 12, burrower: 12, brute: 28 }, BACK = 0.7;
const S = 4; // they were sculpted at a quarter of their size
const TALL = 6.8, WIDE = 2, MANY = 24;
/** On its stand, in real metres. */
const SMALL = 0.074, APART = 0.093, AWAY = 0.075;
const GOLD = new THREE.Color('#ffd27a'), PALE = new THREE.Color('#cfc4ff'), ICE = new THREE.Color('#bfeaff'), SHAFT = new THREE.Color('#ffe2a0'), FIRE = new THREE.Color('#ff8a30'), RED = new THREE.Color('#ff5a40'), LEAF = new THREE.Color('#8fe07a'), DARK = new THREE.Color('#2a1c18');

interface Post {
  kind: Kind; k: number; level: number; spent: number;
  at: THREE.Vector3; yaw: number; aim: number;
  hp: number; t: number;
  /** How far through its shot it is (1 just after, back to 0). */
  kick: number;
  size: number;
  state: 'up' | 'held' | 'fall';
  hand: number;
  from: THREE.Vector3; to: THREE.Vector3; f: number;
  /** Where it goes back to if it can't stay where it is put. Null for a new one. */
  home: THREE.Vector3 | null;
  foe: Enemy | null; shake: number; swing: number; sold: boolean;
}
interface Shot { from: THREE.Vector3; to: Enemy | null; at: THREE.Vector3; t: number; dur: number; harm: number; rock: THREE.Mesh | null; arc: number; r: number }
/** Where the table is and which way up everything on it is, for one frame. */
export interface Bench { player: THREE.Group; at: THREE.Vector3; real: number; scale: number; low: number; inside(x: number, z: number, pad: number): boolean; middle: { x: number; z: number } }

export class Outposts {
  on = false;
  gold = 0;
  /** Seconds until they come, or less than 0 while they are here. */
  wait = -1;
  onRing: () => void = () => {};
  onNote: (title: string, sub: string) => void = () => {};
  private posts: Post[] = [];
  private shots: Shot[] = [];
  private bases: THREE.InstancedMesh[] = [];
  private heads: (THREE.InstancedMesh | null)[] = [];
  private stand: THREE.InstancedMesh;
  private crest: THREE.InstancedMesh;
  private dart: THREE.InstancedMesh;
  private gallows: THREE.InstancedMesh;
  private bell: THREE.InstancedMesh;
  private zones: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private labels: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private pen: CanvasRenderingContext2D;
  private ink: THREE.CanvasTexture;
  private written = '';
  private writeT = 0;
  private turn = 0;
  private turning = false;
  private near = [0, 0, 0, 0, 0, 0];
  private ding = 0;
  private dingT = 0;
  private bellAt = new THREE.Vector3();
  private rang = 0;
  private told = 0;
  private spots: THREE.Vector3[] = POSTS.map(() => new THREE.Vector3());
  private bench: Bench | null = null;
  /** The player is down among them: what stands along the edge of the table is out of sight. */
  private tucked = false;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private rig = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private tint = new THREE.Color();
  private counts = { base: POSTS.map(() => 0), crest: 0, dart: 0 };

  constructor(private stage: Stage, private horde: Horde, atlas: THREE.DataArrayTexture, player: THREE.Group) {
    const mat = sculptMaterial(atlas);
    mat.vertexColors = true;
    const wood = { tile: TILE.beam, tint: '#d8a878', grain: 0.6, bright: 2.4 }, stone = { tile: TILE.stone, tint: '#c8beb0', grain: 0.5 }, iron = { tile: TILE.steel, tint: '#6c6672', grain: 0.7, bright: 1.25 }, brass = { tile: TILE.steel, tint: '#e8b04a', grain: 0.7 };
    const make = (build: (c: Cast) => void, n = MANY) => {
      const c = new Cast(); build(c);
      const g = c.build(mat, n);
      g.frustumCulled = false; g.visible = false; g.count = 0;
      for (let i = 0; i < n; i++) g.setColorAt(i, this.tint.set('#ffffff'));
      stage.scene.add(g);
      return g;
    };
    const foot = (c: Cast, by = 1, tint = stone.tint) => c.shape('tt.foot', [0, 0, 0], { ...stone, tint }, 0, [S * by, S, S * by]);
    const base: Record<PostId, (c: Cast) => void> = {
      bolt: (c) => { foot(c); c.shape('tt.perch', [0, 0, 0], wood, 0, S); },
      ember: (c) => { foot(c, 0.8, '#8a7a76'); c.shape('tt.brazier', [0, 0, 0], { ...iron, tint: '#75645c', ember: '#ff7a1c', heat: 1.6 }, 0, S); },
      frost: (c) => { foot(c, 0.9, '#c4d6e6'); c.shape('tt.crook', [0, 0, 0], { ...iron, tint: '#7f97ae', ember: '#7fd8ff', heat: 1.1 }, 0, S); },
      stone: (c) => { c.shape('tt.frame', [0, 0, 0], wood, 0, S); },
      storm: (c) => { foot(c, 1, '#8c84a0'); c.shape('tt.claws', [0, 0, 0], { tile: TILE.crag, tint: '#6a5f86', grain: 0.6, ember: '#b088ff', heat: 1.5 }, 0, S); },
      wall: (c) => { c.shape('tt.bulwark', [0, 0, 0], { ...wood, tint: '#b88a5c' }, 0, S); c.shape('tt.boulders', [0, 0, 0], { tile: TILE.crag, tint: '#a49c92', grain: 0.5 }, 0, S); },
    };
    const head: Partial<Record<PostId, (c: Cast) => void>> = {
      bolt: (c) => { c.shape('tt.bow', [0, 0, 0], { ...wood, tint: '#a86a3c' }, 0, S); c.shape('tt.dart', [0, 0.185 * S, 0.02 * S], { ...iron, tint: '#e4e8f0' }, 0, S * 0.8); },
      frost: (c) => { c.shape('tt.lantern', [0, 0, 0], { ...iron, tint: '#9ab4cc' }, 0, S); c.shape('tt.gem', [0, -0.35 * S, 0], { tile: TILE.ice, tint: '#a8e4ff', grain: 0.4, glow: 1.7 }, 0, S * 0.8); },
      stone: (c) => { c.shape('tt.arm', [0, 0, 0], { ...wood, tint: '#a87a50' }, 0, S); },
      storm: (c) => { c.shape('tt.gem', [0, 0, 0], { tile: TILE.ice, tint: '#c8a8ff', grain: 0.4, glow: 1.9 }, 0, S * 1.15); c.shape('tt.halo', [0, -0.02 * S, 0], brass, 0, [S * 1.4, S, S * 1.4]); },
    };
    for (const k of POSTS) { this.bases.push(make(base[k.id])); const h = head[k.id]; this.heads.push(h ? make(h) : null); }
    this.crest = make((c) => c.shape('tt.crest', [0, 0, 0], { ...brass, ember: '#ff5a48', heat: 1.3 }, 0, S), MANY * 2);
    this.dart = make((c) => c.shape('tt.dart', [0, 0, 0], { ...iron, tint: '#e4e8f0' }, 0, S * 0.8), 40);
    this.stand = make((c) => c.shape('tt.stand', [0, 0, 0], { ...wood, tint: '#9a6238' }, 0, S), 7);
    this.gallows = make((c) => c.shape('tt.gallows', [0, 0, 0], wood, 0, S), 1);
    this.bell = make((c) => { c.shape('tt.bell', [0, 0, 0], brass, 0, S); c.shape('tt.clapper', [0, 0, 0], iron, 0, S); }, 1);
    // the ring on the ground under each hand, and the light of each lantern
    const geo = zoneGeometry();
    for (let i = 0; i < 8; i++) { const z = new THREE.Mesh(geo, energyMaterial('zone', '#9fe39a')); z.visible = false; z.renderOrder = 4; stage.scene.add(z); this.zones.push(z); }
    // names and prices, one picture for all of them
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
    this.pen = c.getContext('2d')!;
    this.ink = new THREE.CanvasTexture(c); this.ink.colorSpace = THREE.SRGBColorSpace; this.ink.anisotropy = 4;
    const paper = new THREE.MeshBasicMaterial({ map: this.ink, transparent: true, fog: false, toneMapped: false, depthWrite: false });
    for (let i = 0; i < 8; i++) {
      const wide = i === 7, w = wide ? 0.34 : 0.086, h = wide ? 0.0425 : 0.043, g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
      const [x, y, dx, dy] = wide ? [0, 384, 1024, 128] : [(i % 4) * 256, Math.floor(i / 4) * 128, 256, 128];
      for (let j = 0; j < 4; j++) uv.setXY(j, (x + uv.getX(j) * dx) / 1024, 1 - (y + (1 - uv.getY(j)) * dy) / 512);
      const p = new THREE.Mesh(g, paper); p.visible = false; p.renderOrder = 6; player.add(p); this.labels.push(p);
    }
  }

  // ---------------------------------------------------------------- the battle opens and closes

  /** Lays them out, with this much to spend. */
  open(gold: number) {
    this.clear();
    this.on = true;
    this.gold = gold;
    this.wait = -1; this.told = 0; this.turning = true;
  }
  /** The stands go; what was built stays to be looked at. */
  close() { this.on = false; this.wait = -1; for (const p of [...this.posts]) if (p.state !== 'up') this.posts.splice(this.posts.indexOf(p), 1); }
  clear() {
    this.close();
    this.tucked = false;
    this.posts.length = 0;
    for (const s of this.shots) if (s.rock) s.rock.visible = false;
    this.shots.length = 0;
    this.show(false);
  }
  private show(on: boolean) {
    if (on) return;
    for (const g of [...this.bases, ...this.heads, this.stand, this.crest, this.dart, this.gallows, this.bell]) if (g) g.visible = false;
    for (const z of this.zones) z.visible = false;
    for (const l of this.labels) l.visible = false;
  }
  /** Between waves everything that still stands is made whole. */
  mend() { for (const p of this.posts) if (p.hp < this.whole(p)) { p.hp = this.whole(p); this.stage.fx.glow.burst(this.v.copy(p.at).setY(p.at.y + 3), 8, 2, LEAF, 0.9, { size: 0.12, gravity: 1 }); } }
  /** Somebody has been beaten. */
  reward(kind: string, at: THREE.Vector3) {
    if (!this.on) return;
    this.gold += WORTH[kind] ?? 10;
    this.stage.fx.glow.burst(this.v.copy(at).setY(at.y + 2), 7, 4, GOLD, 0.9, { size: 0.16, gravity: -5 });
  }
  /** How many there are, for whoever keeps count. */
  get standing() { return this.posts.filter((p) => p.state === 'up').length; }

  private whole(p: Post) { return p.kind.hp * TOUGH[p.level]; }
  private reach(p: Post) { return p.kind.reach * REACH[p.level]; }

  // ---------------------------------------------------------------- hands

  /** Is this hand holding one? */
  holds(hand: number) { return this.posts.some((p) => p.state === 'held' && p.hand === hand); }

  /** The one that a pinch here would take: on its stand, or on the land. */
  private find(tip: THREE.Vector3): { i: number; post: Post | null; at: THREE.Vector3 } | null {
    if (!this.bench) return null;
    const K = this.bench.scale;
    let best: { i: number; post: Post | null; at: THREE.Vector3 } | null = null, bd = 0.052 * K;
    if (this.on) this.spots.forEach((s, i) => { const d = Math.hypot(tip.x - s.x, tip.z - s.z) + Math.max(0, Math.abs(tip.y - s.y - 0.035 * K) - 0.045 * K); if (d < bd) { bd = d; best = { i, post: null, at: s }; } });
    if (best || !this.on) return best;
    bd = Math.min(5.5, Math.max(2.6, 0.045 * K));
    for (const p of this.posts) {
      if (p.state !== 'up') continue;
      const h = p.kind.id === 'wall' ? 3.6 : TALL, d = Math.hypot(tip.x - p.at.x, tip.z - p.at.z) + Math.max(0, tip.y - p.at.y - h) + Math.max(0, p.at.y - tip.y);
      if (d < bd) { bd = d; best = { i: p.k, post: p, at: p.at }; }
    }
    return best;
  }
  /** Would a pinch here take a tower? */
  hintFor(tip: THREE.Vector3 | null) { return !!tip && !!this.bench && !!this.find(tip); }

  /** Where the ring under a hand should be: what a pinch would take, and how wide. */
  hint(tip: THREE.Vector3): { at: THREE.Vector3; r: number } | null {
    const f = this.find(tip);
    return f ? { at: f.at, r: f.post ? (f.post.kind.id === 'wall' ? 3.2 : 2.4) : 0.034 * this.bench!.scale } : null;
  }

  /** This hand pinched. True if it took one. */
  grab(hand: number, tip: THREE.Vector3 | null) {
    if (!tip || this.holds(hand)) return false;
    const f = this.find(tip), fx = this.stage.fx;
    if (!f) return false;
    if (f.post) {
      const p = f.post;
      p.state = 'held'; p.hand = hand; p.home = p.at.clone(); p.foe = null;
    } else {
      const kind = POSTS[f.i];
      if (kind.cost > this.gold) {
        fx.sfx.menuNo(); this.stage.onHaptic(0.3, 60);
        this.onNote(kind.name, `It costs ${kind.cost} gold, and you have ${this.gold}`);
        return true; // the pinch is spent, all the same
      }
      if (this.posts.length >= MANY - 7) { fx.sfx.menuNo(); this.onNote('That is all of them', 'Set one down on another of its kind to make it stronger'); return true; }
      this.gold -= kind.cost;
      this.posts.push({ kind, k: f.i, level: 0, spent: kind.cost, at: this.spots[f.i].clone(), yaw: 0, aim: 0, hp: kind.hp, t: 0.6, kick: 0, size: this.small, state: 'held', hand, from: new THREE.Vector3(), to: new THREE.Vector3(), f: 0, home: null, foe: null, shake: 0, swing: 0, sold: false });
      if (this.told < 1) { this.told = 1; this.onNote(kind.name, `${kind.does}. Carry it over the land and let go`); }
    }
    fx.sfx.grab();
    this.stage.onHaptic(0.6, 60);
    return true;
  }

  /** How big one is on its stand, next to its true size. */
  private get small() { return this.bench ? (SMALL * this.bench.scale) / TALL : 0.6; }

  /** Room for it here? Nothing built, no water, not too steep, and not on top of another. */
  private free(p: Post, x: number, z: number) {
    const { terrain, physics } = this.stage, r = p.kind.id === 'wall' ? 0.9 : 1.6;
    if (!this.bench!.inside(x, z, 2.2) || !terrain.open(x, z) || terrain.slope(x, z) > 0.8) return false;
    for (const o of this.posts) if (o !== p && o.state !== 'held' && Math.hypot((o.state === 'fall' ? o.to : o.at).x - x, (o.state === 'fall' ? o.to : o.at).z - z) < (o.kind.id === 'wall' || p.kind.id === 'wall' ? 2.6 : 3.8)) return false;
    return !physics.around(x, z, r + 1.5).some((q) => !q.owner && !q.temp && Math.hypot(q.pos.x - x, q.pos.z - z) - Math.max(q.size.x, q.size.z) / 2 < r && q.pos.y - q.size.y / 2 < terrain.height(x, z) + 4);
  }

  /** Where it would stand if it were let go now. */
  private spot(p: Post, tip: THREE.Vector3): { x: number; z: number; onto: Post | null } | null {
    const B = this.bench!;
    if (!B.inside(tip.x, tip.z, 0)) return null;
    const near = Math.min(5, 0.05 * B.scale);
    let onto: Post | null = null, bd = near;
    for (const o of this.posts) if (o !== p && o.state === 'up' && o.kind === p.kind && o.level + p.level < TOP) { const d = Math.hypot(o.at.x - tip.x, o.at.z - tip.z); if (d < bd) { bd = d; onto = o; } }
    if (onto) return { x: onto.at.x, z: onto.at.z, onto };
    if (this.free(p, tip.x, tip.z)) return { x: tip.x, z: tip.z, onto: null };
    // the nearest open ground, if there is some close by
    for (let r = 1; r <= near + 1; r += 1) for (let k = 0; k < 12; k++) { const a = (k / 12) * 6.283 + r, x = tip.x + Math.cos(a) * r, z = tip.z + Math.sin(a) * r; if (this.free(p, x, z)) return { x, z, onto: null }; }
    return null;
  }

  /** This hand let go. */
  drop(hand: number) {
    const p = this.posts.find((o) => o.state === 'held' && o.hand === hand), B = this.bench;
    if (!p || !B) return;
    const s = this.spot(p, p.at), over = B.inside(p.at.x, p.at.z, -1.5);
    p.state = 'fall'; p.f = 0; p.from.copy(p.at); p.sold = false;
    if (s) { p.to.set(s.x, this.stage.ground(s.x, s.z), s.z); return; }
    // back where it came from if it has a place; over the side, it is sold
    if (p.home && over) { p.to.copy(p.home); return; }
    p.sold = true;
    p.to.copy(this.spots[p.k]);
  }

  private land(p: Post) {
    const { fx } = this.stage;
    if (p.sold) {
      const back = p.home ? Math.round(p.spent * BACK) : p.spent;
      this.gold += back;
      this.posts.splice(this.posts.indexOf(p), 1);
      if (p.home) { fx.glow.burst(p.at, 14, 5, GOLD, 0.8, { size: 0.2 }); this.onNote('Sold', `${back} gold back`); }
      fx.sfx.click();
      return;
    }
    const onto = this.posts.find((o) => o !== p && o.state === 'up' && o.kind === p.kind && Math.hypot(o.at.x - p.to.x, o.at.z - p.to.z) < 0.5 && o.level + p.level < TOP);
    if (onto) {
      onto.level = Math.min(TOP, onto.level + p.level + 1); onto.spent += p.spent; onto.hp = this.whole(onto); onto.shake = 0.6;
      this.posts.splice(this.posts.indexOf(p), 1);
      const c = new THREE.Color(p.kind.color);
      fx.shock(this.v.copy(onto.at).setY(onto.at.y + 2), c, 6, 0.5, 0.5); fx.glow.burst(this.v, 26, 6, GOLD, 1, { size: 0.16, gravity: -4 });
      fx.sfx.perfect(); this.stage.onHaptic(0.9, 140);
      this.onNote(`${p.kind.name}, ${onto.level === TOP ? 'as strong as it gets' : 'stronger'}`, onto.level === TOP ? '' : 'One more makes it stronger still');
      return;
    }
    // when it was carried off its place and there is none for it there now
    p.at.copy(p.to); p.at.y = this.stage.ground(p.at.x, p.at.z);
    p.state = 'up'; p.size = 1; p.shake = 0.35; p.t = Math.max(p.t, 0.5); p.home = p.at.clone();
    const M = this.bench!.middle;
    p.yaw = p.aim = Math.atan2(p.at.x - M.x, p.at.z - M.z);
    fx.dust(p.at, 3.4); fx.sfx.at(p.at).boom(0.7); fx.sfx.click();
    this.stage.onHaptic(0.7, 90);
    if (this.told === 1) { this.told = 2; this.stage.after(1.4, () => { if (this.on) this.onNote('Well placed', this.wait > 4 ? 'Ring the bell when you are ready' : 'Pinch it again to move it'); }); }
  }

  // ---------------------------------------------------------------- what golems make of them

  private box(p: Post): Block {
    const w = p.kind.id === 'wall', c = Math.abs(Math.cos(p.yaw)), s = Math.abs(Math.sin(p.yaw)), x = w ? 3.3 * c + 0.8 * s : WIDE * 0.8, z = w ? 3.3 * s + 0.8 * c : WIDE * 0.8;
    return { min: new THREE.Vector2(p.at.x - x, p.at.z - z), max: new THREE.Vector2(p.at.x + x, p.at.z + z) };
  }

  /** On its way to something, it finds one of these in its path, or close by: that first, then. */
  bar(e: Enemy, goal: Quarry | null): Quarry | null {
    if (!goal || !this.posts.length) return goal;
    const far = Math.hypot(goal.at.x - e.root.x, goal.at.z - e.root.z);
    let best: Post | null = null, bd = Infinity;
    for (const p of this.posts) {
      if (p.state !== 'up') continue;
      const d = Math.hypot(p.at.x - e.root.x, p.at.z - e.root.z), wall = p.kind.id === 'wall';
      if (d > (wall ? 8 : 6.5) || d > bd || (!wall && d > far + 1.5) || (wall && !crosses(this.box(p), e.root, goal.at, 0.6))) continue;
      bd = d; best = p;
    }
    return best ? { at: best.at, person: false } : goal;
  }

  /** Something heavy came down here. */
  strike(at: THREE.Vector3, r: number) {
    for (const p of [...this.posts]) {
      if (p.state !== 'up') continue;
      const b = this.box(p), d = Math.hypot(Math.max(b.min.x - at.x, at.x - b.max.x, 0), Math.max(b.min.y - at.z, at.z - b.max.y, 0));
      if (d > r * 0.62 || Math.abs(at.y - p.at.y) > 7) continue;
      p.hp -= 11.5 * r; p.shake = 0.5;
      this.stage.fx.debris(this.v.copy(p.at).setY(p.at.y + 2), 6, 6, p.kind.id === 'ember' || p.kind.id === 'storm' ? '#6a6272' : '#a87a4c', 0.22, 0.8);
      if (p.hp <= 0) this.fall(p);
    }
  }
  private fall(p: Post) {
    const { fx } = this.stage, at = p.at.clone();
    this.posts.splice(this.posts.indexOf(p), 1);
    for (const h of [1, 3.2, 5]) fx.debris(this.v.copy(at).setY(at.y + h), 14, 8, h > 2 ? (p.kind.id === 'storm' ? '#6a5f86' : '#b88a5c') : '#a8a090', 0.36, 1);
    fx.dust(at, 6); fx.sfx.at(at).boom(1.5); fx.sfx.at(at).crack(); this.stage.shake(at, 1.5);
    this.stage.onHaptic(0.5, 160);
    this.onNote(`The ${p.kind.name.toLowerCase()} is down`, '');
  }

  // ---------------------------------------------------------------- every frame

  /** `points` are where each hand pinches, `tips` the same whether or not they are pinching (null when unseen). */
  update(realDt: number, dt: number, bench: Bench, points: (THREE.Vector3 | null)[], head: THREE.Vector3) {
    this.bench = bench;
    if (!this.tucked) this.layOut(realDt, bench, points, head);
    // --- in hand, and on the way down
    const zone = { n: 0 };
    for (const p of [...this.posts]) {
      p.shake = Math.max(0, p.shake - realDt); p.kick = Math.max(0, p.kick - dt / (p.kind.id === 'stone' ? 1.6 : 0.35));
      if (p.state === 'held') {
        const tip = points[p.hand];
        p.size += (1 - p.size) * Math.min(1, realDt * 9);
        if (tip) { const y = p.kind.id === 'wall' ? 2.4 : 3.6; p.at.lerp(this.v.copy(tip).setY(tip.y - y * p.size), Math.min(1, realDt * 30)); }
        const M = bench.middle;
        p.yaw = p.aim = Math.atan2(p.at.x - M.x, p.at.z - M.z);
        this.mark(p, zone);
      } else if (p.state === 'fall') {
        p.f = Math.min(1, p.f + realDt / (p.sold ? 0.3 : 0.2));
        const k = p.sold ? p.f * (2 - p.f) : p.f * p.f;
        p.at.lerpVectors(p.from, p.to, k);
        if (p.sold) { p.at.y += Math.sin(k * Math.PI) * 0.05 * bench.scale; p.size += (this.small - p.size) * Math.min(1, realDt * 12); } else p.size = 1;
        if (p.f >= 1) this.land(p);
      }
    }
    if (dt > 0) { this.fight(dt, zone); this.fly(dt); this.push(); }
    else for (const p of this.posts) if (p.kind.id === 'frost' && p.state === 'up') this.glow(p, zone);
    for (let i = zone.n; i < this.zones.length; i++) this.zones[i].visible = false;
    this.draw(bench);
  }

  /** The ring on the ground: how far it reaches, and whether it can stand there. */
  private mark(p: Post, zone: { n: number }) {
    const s = this.spot(p, p.at), { fx } = this.stage, B = this.bench!;
    if (!s) {
      if (B.inside(p.at.x, p.at.z, 0)) this.ring(zone, p.at.x, p.at.z, 3, RED, 1);
      return;
    }
    const c = s.onto ? GOLD : LEAF, y = this.stage.ground(s.x, s.z);
    this.ring(zone, s.x, s.z, s.onto ? 4 : Math.max(3.4, this.reach(p)), c, 0.8);
    fx.segs.line(this.v.set(s.x, y + 0.2, s.z), new THREE.Vector3(p.at.x, p.at.y, p.at.z), 0.05, c);
  }
  private ring(zone: { n: number }, x: number, z: number, r: number, c: THREE.Color, k: number, up = 0.35) {
    const m = this.zones[zone.n++];
    if (!m) return;
    m.visible = true;
    m.position.set(x, this.stage.ground(x, z) + up, z); m.scale.setScalar(r);
    m.material.uniforms.uColor.value.copy(c); m.material.uniforms.uK.value = k;
  }
  private glow(p: Post, zone: { n: number }) { this.ring(zone, p.at.x, p.at.z, this.reach(p), ICE, 0.22, 0.25); }

  /** Everyone keeps out of the ground they stand on. */
  private due = 0;
  private push() {
    for (const p of this.posts) if (p.state === 'up') {
      const b = this.box(p);
      for (const e of this.horde.list) {
        if (e.airborne || e.carried) continue;
        const r = e.radius * 0.7, cx = THREE.MathUtils.clamp(e.root.x, b.min.x, b.max.x), cz = THREE.MathUtils.clamp(e.root.z, b.min.y, b.max.y), dx = e.root.x - cx, dz = e.root.z - cz, d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d > 0.01) { e.root.x += (dx / d) * (r - d); e.root.z += (dz / d) * (r - d); } else { const a = Math.atan2(e.root.x - p.at.x, e.root.z - p.at.z); e.root.x += Math.sin(a) * 0.2; e.root.z += Math.cos(a) * 0.2; }
      }
    }
  }

  private fight(dt: number, zone: { n: number }) {
    const { fx } = this.stage, foes = this.horde.list.filter((e) => e.alive && e.entering < 0 && !e.carried);
    // the town pays its way as long as there is something to fight
    if (foes.length && (this.due += dt) > 1.6) { this.due = 0; this.gold++; }
    for (const p of this.posts) {
      if (p.state !== 'up') continue;
      const R = this.reach(p), harm = p.kind.harm * HARM[p.level], top = this.v.copy(p.at), dist = (e: Enemy) => Math.hypot(e.root.x - p.at.x, e.root.z - p.at.z);
      const id = p.kind.id;
      p.t -= dt;
      if (id === 'frost') this.glow(p, zone);
      if (id === 'ember') {
        fx.glowAt(top.setY(p.at.y + 5.2), FIRE, 1.5);
        if (Math.random() < dt * 22) fx.flame.emit(this.v.set(p.at.x + (Math.random() - 0.5) * 2, p.at.y + 4.3, p.at.z + (Math.random() - 0.5) * 2), new THREE.Vector3((Math.random() - 0.5) * 0.6, 2.4 + Math.random() * 1.6, (Math.random() - 0.5) * 0.6), FIRE, 0.5 + Math.random() * 0.4, { size: 1.5, grow: 0.7, gravity: 2, alpha: 0.9 });
      }
      if (id === 'storm') fx.glowAt(top.setY(p.at.y + 5), PALE, 0.8);
      if (id === 'wall') {
        // the thorns
        if (p.t > 0) continue;
        p.t = p.kind.every;
        const b = this.box(p);
        for (const e of foes) if (e.root.x > b.min.x - e.radius - 1 && e.root.x < b.max.x + e.radius + 1 && e.root.z > b.min.y - e.radius - 1 && e.root.z < b.max.y + e.radius + 1) { e.damage(harm, 'spear', p.at); fx.sparks(e.root.clone().setY(e.root.y + 1.2), LEAF, 3, 3); }
        continue;
      }
      if (!p.foe?.alive || p.foe.carried || dist(p.foe) > R) p.foe = foes.filter((e) => dist(e) < R).sort((a, b) => dist(a) - dist(b))[0] ?? null;
      const foe = p.foe;
      if (foe && (id === 'bolt' || id === 'stone')) {
        const want = Math.atan2(foe.root.x - p.at.x, foe.root.z - p.at.z), d = Math.atan2(Math.sin(want - p.aim), Math.cos(want - p.aim));
        p.aim += THREE.MathUtils.clamp(d, -dt * (id === 'bolt' ? 7 : 3), dt * (id === 'bolt' ? 7 : 3));
        if (Math.abs(d) > 0.25) continue;
      }
      if (id === 'ember') {
        if (!foe) continue;
        const from = p.at.clone().setY(p.at.y + 4.6), to = foe.pos.clone().sub(from), L = to.length();
        to.divideScalar(L || 1);
        if (Math.random() < dt * 60) fx.flame.emit(from, to.clone().multiplyScalar(9 + Math.random() * 5).add(this.v.randomDirection().multiplyScalar(1.6)), FIRE, 0.55 + Math.random() * 0.2, { size: 1.3, grow: 2.4, drag: 0.8, gravity: -1, alpha: 0.95 });
        if (p.t > 0) continue;
        p.t = p.kind.every * HASTE[p.level];
        for (const e of foes) if (dist(e) < R) { const a = e.pos.clone().sub(from), along = a.dot(to); if (e === foe || (along > 0 && a.addScaledVector(to, -along).length() < 3)) e.damage(harm, 'fire', from); }
        if (Math.random() < 0.3) fx.sfx.at(from).whoosh();
        continue;
      }
      if (id === 'frost') for (const e of foes) if (dist(e) < R) { e.slowed = Math.max(e.slowed, 0.3); if (Math.random() < dt * 5) fx.glow.emit(e.root.clone().setY(e.root.y + Math.random() * 2), new THREE.Vector3(0, 1, 0), ICE, 0.7, { size: 0.12 }); }
      if (p.t > 0 || !foe) continue;
      p.t = p.kind.every * HASTE[p.level] * (0.9 + Math.random() * 0.2); p.kick = 1;
      switch (id) {
        case 'bolt': {
          const from = p.at.clone().add(this.v.set(Math.sin(p.aim) * 1.8, 5.3, Math.cos(p.aim) * 1.8));
          this.shots.push({ from, to: foe, at: foe.pos.clone(), t: 0, dur: Math.max(0.1, from.distanceTo(foe.pos) / 52), harm, rock: null, arc: 0.7, r: 0 });
          fx.sfx.at(from).crack();
          break;
        }
        case 'stone': {
          const from = p.at.clone().setY(p.at.y + 8), t = 0.7 + dist(foe) / 34;
          // where it will be by the time the stone gets there, more or less
          const lead = foe.root.clone().addScaledVector(this.v.set(Math.sin(foe.yaw), 0, Math.cos(foe.yaw)), foe.stun > 0 || foe.frozen > 0 ? 0 : 1.6 * t);
          this.stage.after(0.22, () => {
            const rock = this.rock();
            this.shots.push({ from, to: null, at: lead, t: 0, dur: t, harm, rock, arc: 5 + dist(foe) * 0.24, r: 4.6 });
            fx.sfx.at(from).whoosh();
          });
          break;
        }
        case 'storm': {
          let from = p.at.clone().setY(p.at.y + 5), reach = R;
          const hit = new Set<Enemy>();
          for (let k = 0; k < 3 + p.level; k++) {
            const e = foes.filter((o) => o.alive && !hit.has(o) && o.pos.distanceTo(from) < reach + 3).sort((a, b) => a.pos.distanceTo(from) - b.pos.distanceTo(from))[0];
            if (!e) break;
            hit.add(e);
            fx.segs.bolt(from, e.pos, PALE, 0.3, k ? 0.08 : 0.13); fx.sparks(e.pos, PALE, 8, 6);
            const at = e.pos.clone();
            e.damage(harm * (k ? 0.75 : 1), 'bolt', from);
            from = at; reach = 8.5;
          }
          fx.sfx.at(p.at).zap();
          break;
        }
        case 'frost': {
          const from = p.at.clone().setY(p.at.y + 4.2);
          const cold = foes.filter((e) => e.frozen <= 0 && dist(e) < R).sort((a, b) => dist(a) - dist(b)).slice(0, 1 + p.level);
          for (const e of cold) { fx.segs.timedLine(from, e.pos, 0.12, ICE, 0.3); fx.glow.burst(e.pos, 14, 4, ICE, 0.7, { size: 0.13 }); e.damage(harm, 'ice', from); e.freeze(1.5 + p.level * 0.4); }
          if (cold.length) fx.sfx.at(from).ice();
        }
      }
    }
  }

  // ---- what is in the air

  private rocks: THREE.Mesh[] = [];
  private rock() {
    let r = this.rocks.find((o) => !o.visible);
    if (!r) { r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.62), new THREE.MeshLambertMaterial({ color: '#8c8278', flatShading: true })); r.castShadow = true; this.rocks.push(r); this.stage.scene.add(r); }
    r.visible = true;
    return r;
  }
  private fly(dt: number) {
    const { fx } = this.stage;
    this.counts.dart = 0;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.t = Math.min(1, s.t + dt / s.dur);
      if (s.to?.alive) s.at.copy(s.to.pos);
      const where = (t: number, out: THREE.Vector3) => { out.lerpVectors(s.from, s.at, t).y += Math.sin(t * Math.PI) * s.arc; return out; };
      const p = where(s.t, new THREE.Vector3());
      if (s.rock) { s.rock.position.copy(p); s.rock.rotation.x += dt * 6; s.rock.rotation.z += dt * 4; if (Math.random() < dt * 30) fx.smoke.emit(p, this.v.set(0, 0.3, 0), DUST, 0.7, { size: 0.7, grow: 1.6, alpha: 0.4 }); }
      else if (this.counts.dart < 40) {
        const n = where(Math.min(1, s.t + 0.05), this.v).sub(p);
        this.q.setFromUnitVectors(this.s.set(0, 0, 1), n.lengthSq() > 1e-6 ? n.normalize() : this.s);
        this.dart.setMatrixAt(this.counts.dart++, this.m.compose(p, this.q, this.s.setScalar(1)));
        fx.segs.line(where(Math.max(0, s.t - 0.18), new THREE.Vector3()), p, 0.035, SHAFT);
      }
      if (s.t < 1) continue;
      this.shots.splice(i, 1);
      if (!s.rock) { if (s.to?.alive) { s.to.damage(s.harm, 'arrow', s.from); fx.sparks(p, SHAFT, 6, 4); } continue; }
      s.rock.visible = false;
      fx.gout(p, 1.6); fx.debris(p, 9, 8, '#8c8278', 0.3, 1); fx.shock(p, DUST, 5, 0.35, 0.35); fx.sfx.at(p).boom(1.1);
      for (const e of [...this.horde.list]) { const d = Math.hypot(e.root.x - p.x, e.root.z - p.z); if (d < s.r + e.radius && !e.airborne) e.damage(s.harm * (1 - 0.5 * Math.min(1, d / s.r)), 'impact', p); }
    }
  }

  // ---------------------------------------------------------------- the row of stands

  /** They stand along the rim on the player's side, and come round after them if they walk to the other side. */
  tuck(on: boolean) { if (on === this.tucked) return; this.tucked = on; if (on) for (const l of this.labels) l.visible = false; }

  /** A place along the edge of the table, `k` stands along: in the land, and for a sign in front of it in the play space. */
  beside(k: number, B: Bench, out = 0.058) {
    const r = B.real + AWAY, a = this.turn + (k - 3) * (APART / r), y = B.at.y + 0.002, put = (far: number, up: number) => new THREE.Vector3(B.at.x + Math.sin(a) * (r + far), y + up, B.at.z + Math.cos(a) * (r + far));
    return { at: B.player.localToWorld(put(0, 0)), label: put(out, 0.012), turn: a, face: B.player.rotation.y + a };
  }

  private layOut(dt: number, B: Bench, points: (THREE.Vector3 | null)[], head: THREE.Vector3) {
    const P = B.player, want = Math.atan2(head.x - B.at.x, head.z - B.at.z);
    let d = Math.atan2(Math.sin(want - this.turn), Math.cos(want - this.turn));
    if (Math.abs(d) > 0.75) this.turning = true;
    if (Math.abs(d) < 0.04) this.turning = false;
    if (this.turning) this.turn += d * Math.min(1, dt * 5);
    P.getWorldQuaternion(this.rig);
    const r = B.real + AWAY, step = APART / r, y = B.at.y + 0.002;
    const place = (k: number, out: THREE.Vector3, up = 0, far = 0) => { const a = this.turn + (k - 3) * step; return out.set(B.at.x + Math.sin(a) * (r + far), y + up, B.at.z + Math.cos(a) * (r + far)); };
    for (let i = 0; i < 7; i++) {
      const out = i < 6 ? this.spots[i] : this.bellAt;
      place(i, out);
      const l = this.labels[i];
      l.visible = this.on;
      place(i, l.position, 0.012, 0.058);
      l.rotation.set(-0.95, this.turn + (i - 3) * step, 0, 'YXZ');
      P.localToWorld(out);
      if (i < 6) {
        const close = points.some((p, h) => p && !this.holds(h) && Math.hypot(p.x - out.x, p.z - out.z) < 0.05 * B.scale && Math.abs(p.y - out.y - 0.035 * B.scale) < 0.08 * B.scale);
        this.near[i] += ((close && this.on ? 1 : 0) - this.near[i]) * Math.min(1, dt * 10);
      }
    }
    const purse = this.labels[7];
    purse.visible = this.on;
    place(3, purse.position, 0.004, 0.1); purse.rotation.set(-0.95, this.turn, 0, 'YXZ');
    // the bell: any fingertip will do
    this.rang = Math.max(0, this.rang - dt); this.dingT += dt; this.ding *= Math.exp(-dt * 1.1);
    if (this.on && this.rang <= 0 && points.some((p) => p && Math.hypot(p.x - this.bellAt.x, p.z - this.bellAt.z) < 0.03 * B.scale && p.y - this.bellAt.y < 0.085 * B.scale && p.y > this.bellAt.y - 0.02 * B.scale)) {
      this.rang = 1; this.ding = 0.7; this.dingT = 0;
      this.stage.fx.sfx.bell(); this.stage.onHaptic(0.7, 120);
      if (this.wait > 1) this.onRing();
    }
    this.writeT -= dt;
    if (this.on && this.writeT <= 0) { this.writeT = 0.15; this.write(); }
  }

  private write() {
    const s = this.wait > 0 ? Math.ceil(this.wait) : -1, key = `${this.gold}|${s}`;
    if (key === this.written) return;
    this.written = key;
    const g = this.pen;
    g.clearRect(0, 0, 1024, 512);
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const line = (t: string, x: number, y: number, size: number, color: string, weight = 600, max = 246) => { g.font = `${weight} ${size}px Barlow, system-ui, sans-serif`; g.lineWidth = 7; g.lineJoin = 'round'; g.strokeStyle = 'rgba(8,10,20,0.85)'; g.strokeText(t, x, y, max); g.fillStyle = color; g.fillText(t, x, y, max); };
    const coin = (x: number, y: number, r: number, on: boolean) => { g.lineWidth = 3; g.fillStyle = on ? '#ffcf5a' : '#7a7066'; g.strokeStyle = 'rgba(8,10,20,0.85)'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke(); g.fillStyle = on ? '#a86a14' : '#4a443e'; g.beginPath(); g.arc(x, y, r * 0.42, 0, 7); g.fill(); };
    POSTS.forEach((k, i) => {
      const x = (i % 4) * 256 + 128, y = Math.floor(i / 4) * 128, can = k.cost <= this.gold;
      line(k.name, x, y + 44, 37, can ? '#ffffff' : '#9a98a4');
      coin(x - 34, y + 88, 15, can); line(String(k.cost), x + 18, y + 102, 42, can ? '#ffd98a' : '#9a8a80');
    });
    line(s > 0 ? 'Ring: ready' : 'The bell', 2 * 256 + 128, 128 + 44, 37, s > 0 ? '#ffe07a' : '#b8b4c0');
    if (s > 0) line(`${s} s`, 2 * 256 + 128, 128 + 102, 42, '#ffd98a');
    // the purse
    g.font = '700 74px Barlow, system-ui, sans-serif';
    const t = `${this.gold} gold`, w = g.measureText(t).width;
    line(t, 540, 470, 74, '#ffe09a', 700, 900); coin(540 - w / 2 - 52, 446, 27, true);
    this.ink.needsUpdate = true;
  }

  // ---------------------------------------------------------------- drawing

  private put(k: number, at: THREE.Vector3, yaw: number, aim: number, size: number, level: number, dim: boolean, kick = 0, shake = 0, up = 0) {
    const i = this.counts.base[k]++, id = POSTS[k].id, base = this.bases[k], head = this.heads[k], big = size * (1 + level * 0.09), t = performance.now() / 1000;
    if (i >= MANY) return;
    const jig = shake > 0 ? Math.sin(shake * 60) * shake * 0.16 : 0, q = this.q.setFromEuler(this.e.set(jig, id === 'stone' ? aim : yaw, jig * 0.7, 'YXZ'));
    this.m.compose(this.v.copy(at).setY(at.y + up), q, this.s.setScalar(big));
    base.setMatrixAt(i, this.m); base.setColorAt(i, this.tint.setScalar(dim ? 0.3 : 1));
    for (let l = 1; l <= level; l++) { const r = 1 + (l - 1) * 0.12; this.crest.setMatrixAt(this.counts.crest++, new THREE.Matrix4().compose(this.v.set(at.x, at.y + up + (0.5 + l * 0.55) * big, at.z), this.q.setFromEuler(this.e.set(0, yaw + l * 0.4, 0)), this.s.set((big * (id === 'wall' ? 1.25 : 0.95)) / r, big * 1.3, (big * (id === 'wall' ? 0.5 : 0.95)) / r))); }
    if (!head) return;
    const h = new THREE.Matrix4();
    if (id === 'bolt') h.compose(this.v.set(0, 1.12 * S, 0), this.q.setFromEuler(this.e.set(0, aim - yaw, 0)), this.s.setScalar(1)).multiply(new THREE.Matrix4().makeTranslation(0, 0, -kick * 0.7));
    if (id === 'frost') h.compose(this.v.set(0, 1.375 * S, 0.15 * S), this.q.setFromEuler(this.e.set(Math.sin(t * 1.7 + k + i) * 0.09 + kick * 0.25, t * 0.5, Math.cos(t * 1.3 + i) * 0.07)), this.s.setScalar(1));
    // the arm: it whips over, and is wound down again
    if (id === 'stone') { const w = kick > 0.88 ? (1 - kick) / 0.12 : kick / 0.88; h.compose(this.v.set(0, 1.03 * S, 0), this.q.setFromEuler(this.e.set(-0.5 + 2.0 * w * w * (3 - 2 * w), 0, 0)), this.s.setScalar(1)); }
    if (id === 'storm') h.compose(this.v.set(0, (1.24 + 0.03 * Math.sin(t * 2 + i)) * S, 0), this.q.setFromEuler(this.e.set(Math.sin(t * 0.9 + i) * 0.14, t * (0.9 + kick * 5), Math.cos(t * 1.1 + i) * 0.14)), this.s.setScalar(1 + kick * 0.25));
    head.setMatrixAt(i, h.premultiply(this.m)); head.setColorAt(i, this.tint);
  }

  private draw(B: Bench) {
    const small = this.small, face = this.e.setFromQuaternion(this.rig, 'YXZ').y + this.turn + Math.PI;
    this.counts.base.fill(0); this.counts.crest = 0;
    const step = APART / (B.real + AWAY);
    const edge = this.on && !this.tucked;
    if (edge) POSTS.forEach((k, i) => {
      const n = this.near[i], can = k.cost <= this.gold;
      this.put(i, this.spots[i], face + (i - 3) * step + (k.id === 'wall' ? 0 : 0.5), face + (i - 3) * step + 0.5, small * (1 + 0.14 * n) * (k.id === 'wall' ? 0.78 : 1), 0, !can, 0, 0, (0.012 + 0.012 * n) * B.scale);
    });
    for (const p of this.posts) {
      this.put(p.k, p.at, p.yaw, p.aim, p.size, p.level, false, p.kick, p.shake);
      const full = this.whole(p);
      if (p.state === 'up' && p.hp < full) {
        // what it has left, over its head, square to whoever is looking
        const y = p.at.y + (p.kind.id === 'wall' ? 5.4 : TALL + 1.6), side = this.v.subVectors(p.at, this.stage.head).setY(0).normalize(), a = new THREE.Vector3(p.at.x - side.z * 1.8, y, p.at.z + side.x * 1.8), b = new THREE.Vector3(p.at.x + side.z * 1.8, y, p.at.z - side.x * 1.8), k = p.hp / full;
        this.stage.fx.segs.line(a, b, 0.17, DARK);
        this.stage.fx.segs.line(a, a.clone().lerp(b, k), 0.2, k > 0.5 ? LEAF : k > 0.25 ? GOLD : RED);
      }
    }
    const flush = (g: THREE.InstancedMesh | null, n: number) => { if (!g) return; g.count = Math.min(n, g.instanceMatrix.count); g.visible = g.count > 0; if (!g.visible) return; g.instanceMatrix.needsUpdate = true; if (g.instanceColor) g.instanceColor.needsUpdate = true; };
    this.bases.forEach((g, i) => { flush(g, this.counts.base[i]); flush(this.heads[i], this.counts.base[i]); });
    flush(this.crest, this.counts.crest); flush(this.dart, this.counts.dart);
    // the stands, the bell
    const wide = (0.041 * B.scale) / (0.62 * S);
    if (edge) for (let i = 0; i < 6; i++) this.stand.setMatrixAt(i, this.m.compose(this.spots[i], this.q.setFromEuler(this.e.set(0, face + i, 0)), this.s.setScalar(wide)));
    flush(this.stand, edge ? 6 : 0);
    const bs = (0.082 * B.scale) / (1.1 * S), turn = face + 3 * step;
    this.gallows.setMatrixAt(0, this.m.compose(this.bellAt, this.q.setFromEuler(this.e.set(0, turn, 0)), this.s.setScalar(bs)));
    flush(this.gallows, edge ? 1 : 0);
    const call = this.wait > 0 && this.wait < 6 ? 0.05 : 0;
    this.bell.setMatrixAt(0, this.m.compose(this.v.copy(this.bellAt).setY(this.bellAt.y + 0.96 * S * bs), this.q.setFromEuler(this.e.set((this.ding + call) * Math.sin(this.dingT * 11), turn, 0, 'YXZ')), this.s.setScalar(bs)));
    flush(this.bell, edge ? 1 : 0);
  }

  /** What is standing where, for tests and for pictures. */
  build(id: PostId, x: number, z: number, level = 0) {
    const k = POSTS.findIndex((o) => o.id === id), kind = POSTS[k], at = new THREE.Vector3(x, this.stage.ground(x, z), z), a = Math.atan2(x - land.now.table.x, z - land.now.table.z);
    const p: Post = { kind, k, level, spent: kind.cost, at, yaw: a, aim: a, hp: kind.hp * TOUGH[level], t: 0.5, kick: 0, size: 1, state: 'up', hand: 0, from: new THREE.Vector3(), to: new THREE.Vector3(), f: 0, home: at.clone(), foe: null, shake: 0, swing: 0, sold: false };
    this.posts.push(p);
    return p;
  }
}
const DUST = new THREE.Color('#b0a088');
