import * as THREE from 'three';
import { airy } from './light';
import type { Stage } from './stage';
import type { Enemy, Horde, Quarry } from './enemies';
import type { Piece } from './pieces';
import { Builder, col } from './build';
import { TILE } from './atlas';
import { HEART, type Villagers } from './villagers';
import { crosses, detour, within, type Block } from './route';

/**
 * What the town builds with the points it earns. Every wave of Save the Village
 * that is beaten pays the town's health into a purse that is kept between
 * sittings, and the purse buys walls, watchtowers, guards and stranger things.
 * They stand in the village from then on, are mended between battles, and
 * fight for it whenever it is attacked.
 */
export type WorkId = 'walls' | 'towers' | 'guards' | 'spire' | 'spring' | 'masons';
interface Work { id: WorkId; name: string; color: string; costs: number[]; notes: string[] }
export const WORKS: Work[] = [
  { id: 'walls', name: 'Outer walls', color: '#e0c090', costs: [600, 1600, 3200], notes: ['A palisade on the three open sides. Golems stop to tear it down.', 'Stone in place of timber: much harder to break.', 'Iron spikes along the walls hurt whoever attacks them.'] },
  { id: 'towers', name: 'Watchtowers', color: '#9fe39a', costs: [800, 1200, 1800, 2600], notes: ['An archer in a tower, shooting at whatever comes near.', 'A second tower.', 'A third tower.', 'A fourth, and every archer shoots faster.'] },
  { id: 'guards', name: 'Town guard', color: '#8fd0ff', costs: [700, 1500, 2800], notes: ['Three villagers take up spears and go out to meet them.', 'Six guards.', 'Nine, in better armor.'] },
  { id: 'spire', name: 'Storm spire', color: '#c8b8ff', costs: [2400, 4200], notes: ['A crystal on a pillar that throws lightning every few seconds.', 'It strikes twice as often and leaps to more of them.'] },
  { id: 'spring', name: 'Healing spring', color: '#7ff0d8', costs: [1000, 2400], notes: ['Stand by the fountain and your wounds close.', 'The whole town heals you, slowly.'] },
  { id: 'masons', name: 'Master masons', color: '#ffd98a', costs: [1200, 2800], notes: ['Every house in town shrugs off a third of what hits it.', 'Every house shrugs off more than half.'] },
];
const PURSE = 'staffcraft.town';
const PALE = new THREE.Color('#cfc4ff'), ARROW = new THREE.Color('#ffe2a0'), HEAL = new THREE.Color('#7ff0d8'), BONE = col('#efe6d2');

interface Built { work: WorkId; structure: number; at: THREE.Vector3; box: Block; pieces: Piece[]; t: number; hold: number }
interface Guard { pos: THREE.Vector3; yaw: number; phase: number; t: number; down: number; foe: Enemy | null; thrust: number; home: THREE.Vector3  }
interface Shaft { from: THREE.Vector3; to: Enemy; t: number; dur: number; dmg: number }

/** size, offset, which colour, which part of a guard. */
const BODY: { s: [number, number, number]; o: [number, number, number]; c: string; k: 'body' | 'legL' | 'legR' | 'arm' | 'shield' }[] = [
  { s: [0.4, 0.5, 0.26], o: [0, 1.02, 0], c: '#3f6aa8', k: 'body' }, { s: [0.44, 0.2, 0.3], o: [0, 0.76, 0], c: '#6a4a30', k: 'body' },
  { s: [0.15, 0.62, 0.17], o: [-0.1, -0.3, 0], c: '#4a4a58', k: 'legL' }, { s: [0.15, 0.62, 0.17], o: [0.1, -0.3, 0], c: '#4a4a58', k: 'legR' },
  { s: [0.27, 0.27, 0.26], o: [0, 1.41, 0], c: 'skin', k: 'body' }, { s: [0.33, 0.17, 0.33], o: [0, 1.57, 0], c: '#a8b0bc', k: 'body' }, { s: [0.08, 0.16, 0.36], o: [0, 1.68, 0], c: '#c8433a', k: 'body' },
  { s: [0.04, 0.05, 0.02], o: [-0.065, 1.42, 0.14], c: '#1a1210', k: 'body' }, { s: [0.04, 0.05, 0.02], o: [0.065, 1.42, 0.14], c: '#1a1210', k: 'body' },
  { s: [0.13, 0.13, 0.5], o: [0.26, 1.12, 0.2], c: '#3f6aa8', k: 'arm' }, { s: [0.05, 0.05, 2.3], o: [0.26, 1.12, 0.7], c: '#8a6440', k: 'arm' }, { s: [0.1, 0.03, 0.34], o: [0.26, 1.12, 2.0], c: '#e4ecf4', k: 'arm' },
  { s: [0.5, 0.62, 0.07], o: [-0.24, 1.0, 0.26], c: '#c8433a', k: 'shield' }, { s: [0.14, 0.14, 0.1], o: [-0.24, 1.0, 0.3], c: '#ffd070', k: 'shield' },
];
const MANY = 9;

export class Works {
  coins = 0;
  private level = new Map<WorkId, number>();
  /** Is what was built standing in the village right now? */
  private up = false;
  private built: Built[] = [];
  private guards: Guard[] = [];
  private shafts: Shaft[] = [];
  private mesh: THREE.InstancedMesh;
  private archers: THREE.InstancedMesh;
  private spireT = 3;
  private healT = 0;
  private spikeT = 0;
  private m = new THREE.Matrix4();
  private root = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private blocks: Block[] = [];

  constructor(private stage: Stage, private horde: Horde, private folk: Villagers) {
    try {
      const s = JSON.parse(localStorage.getItem(PURSE) ?? 'null');
      if (s && Number.isFinite(s.coins)) { this.coins = Math.max(0, Math.round(s.coins)); for (const w of WORKS) { const n = Number(s.level?.[w.id]); if (n > 0) this.level.set(w.id, Math.min(w.costs.length, Math.floor(n))); } }
    } catch { /* an empty purse, then */ }
    const make = (n: number) => { const g = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), airy(new THREE.MeshLambertMaterial(), 'boxes'), n * BODY.length); g.frustumCulled = false; g.visible = false; g.castShadow = true; stage.scene.add(g); return g; };
    this.mesh = make(MANY); this.archers = make(4);
    const skins = ['#f0c8a0', '#d8a070', '#a86a42', '#7a4a30', '#f4d4b4'];
    for (const [mesh, n] of [[this.mesh, MANY], [this.archers, 4]] as const) for (let i = 0; i < n; i++) BODY.forEach((d, k) => mesh.setColorAt(i * BODY.length + k, new THREE.Color(d.c === 'skin' ? skins[i % 5] : mesh === this.archers && d.c === '#3f6aa8' ? '#4f8a4a' : d.c)));
  }

  n(id: WorkId) { return this.level.get(id) ?? 0; }
  /** The least anything still to be built costs. */
  get affordable() { return WORKS.some((w) => this.n(w.id) < w.costs.length && w.costs[this.n(w.id)] <= this.coins); }
  get rows() {
    return WORKS.map((w) => { const n = this.n(w.id), max = w.costs.length; return { id: w.id as string, name: w.name, color: w.color, level: n, max, note: n < max ? w.notes[n] : 'As good as it can be.', cost: n < max ? w.costs[n] : 0 }; });
  }

  private save() { try { localStorage.setItem(PURSE, JSON.stringify({ coins: this.coins, level: Object.fromEntries(this.level) })); } catch { /* private browsing */ } }
  earn(points: number) { this.coins += Math.max(0, Math.round(points)); this.save(); }

  /** Pays for the next level of something and puts it up. */
  buy(id: string) {
    const w = WORKS.find((o) => o.id === id), n = w ? this.n(w.id) : 0;
    if (!w || n >= w.costs.length || w.costs[n] > this.coins) return false;
    this.coins -= w.costs[n];
    this.level.set(w.id, n + 1);
    this.save();
    if (this.up) { this.clear(w.id); this.put(w.id); this.finish(true); }
    this.stage.fx.sfx.fanfare(true);
    return true;
  }

  /** Puts everything up (or takes it away, where a battle needs the ground as it was). */
  stand(on: boolean) {
    if (on === this.up) { if (on) this.muster(); return; }
    this.up = on;
    if (!on) { for (const w of WORKS) this.clear(w.id); this.stage.physics.sturdy.clear(); this.guards.length = 0; this.mesh.visible = this.archers.visible = false; return; }
    for (const w of WORKS) this.put(w.id);
    this.finish(false);
  }

  private clear(id: WorkId) {
    const gone = this.built.filter((b) => b.work === id);
    for (const b of gone) this.stage.physics.sturdy.delete(b.structure);
    if (gone.length) this.stage.physics.discard(gone.flatMap((b) => b.pieces));
    this.built = this.built.filter((b) => b.work !== id);
  }

  /** Is the ground clear for something this size? Nothing built, no water, and not across a road. */
  private free(x: number, z: number, r: number, roads = true) {
    const { physics, terrain } = this.stage;
    if (physics.around(x, z, r + 1.2).some((p) => Math.hypot(p.pos.x - x, p.pos.z - z) - Math.max(p.size.x, p.size.z) / 2 < r)) return false;
    if (Math.abs(terrain.height(x, z)) > 0.4) return false;
    return terrain.waterDepth(x, z) <= 0 && (!roads || !this.road(x, z));
  }
  /** Close to a road or a square: nothing is built across those. */
  private road(x: number, z: number) { return [[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]].some(([dx, dz]) => this.stage.terrain.isPaved(x + dx, z + dz)); }

  private put(id: WorkId) {
    const n = this.n(id), ph = this.stage.physics;
    if (!n) return;
    const raise = (x: number, z: number, yaw: number, hold: number, make: (b: Builder) => void) => {
      for (const t of this.stage.world.blast(new THREE.Vector3(x, this.stage.ground(x, z), z), 2.6)) ph.removeTree(t);
      const pieces: Piece[] = [], b = new Builder({ newStructure: () => ph.newStructure(), add: (s: Parameters<typeof ph.add>[0]) => { const p = ph.add(s); pieces.push(p); return p; } } as unknown as typeof ph, x, z, yaw, []);
      make(b);
      ph.buildSupports(new Set([b.structure]));
      const box = ph.footprint(b.structure)!;
      this.built.push({ work: id, structure: b.structure, at: new THREE.Vector3(x, this.stage.ground(x, z), z), box, pieces, t: Math.random() * 2, hold });
    };
    if (id === 'walls') {
      const wide = 6.4, step = wide / 42;
      // wherever there is open ground on the way in, a little nearer or a little further out
      for (const mid of [-1.3, 0.15, 1.35]) for (let k = -4; k <= 4; k++) for (const R of [42, 44, 40, 46, 38, 48, 36, 50, 34, 52]) {
        const a = mid + k * step, x = HEART.x + Math.cos(a) * R, z = HEART.z + Math.sin(a) * R, tx = -Math.sin(a), tz = Math.cos(a);
        if ([-1, -0.5, 0, 0.5, 1].some((f) => !this.free(x + tx * f * wide / 2, z + tz * f * wide / 2, 0.9))) continue;
        // the outside of the wall is local -z
        raise(x, z, Math.PI / 2 - a + Math.PI, [0.5, 0.84, 0.88][n - 1], (b) => n < 2 ? this.palisade(b, wide - 0.5) : this.rampart(b, wide - 0.3, n > 2));
        break;
      }
    } else if (id === 'towers') {
      let left = n;
      for (const a of [-1.05, 0.42, 1.0, -0.35, 1.75, -1.75, 0.1, 2.3]) {
        if (!left) break;
        for (let r = 36; r > 22; r -= 1.5) {
          const x = HEART.x + Math.cos(a) * r, z = HEART.z + Math.sin(a) * r;
          if (!this.free(x, z, 1.9) || this.built.some((b) => b.at.distanceTo(new THREE.Vector3(x, 0, z)) < 5)) continue;
          raise(x, z, Math.PI / 2 - a + Math.PI, 0.7, (b) => this.tower(b)); left--; break;
        }
      }
    } else if (id === 'spire') {
      for (let k = 0; k < 40; k++) {
        const a = -0.6 + k * 0.7, r = 9 + k * 0.4, x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (!this.free(x, z, 1.5)) continue;
        raise(x, z, a, 0.8, (b) => this.spire(b, n)); break;
      }
    }
  }

  private palisade(b: Builder, w: number) {
    const n = Math.round(w / 0.42);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (i + 0.5) * (w / n), h = 2.3 + ((i * 7) % 5) * 0.09;
      b.box(x, h / 2, 0, 0.36, h, 0.36, TILE.planks, { tint: col('#f0d0a0').multiplyScalar(0.86 + ((i * 3) % 4) * 0.09), density: 0.9 });
      b.box(x, h + 0.1, 0, 0.2, 0.24, 0.2, TILE.planks, { tint: col('#fff0cc'), density: 0.6, rot: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.78) });
    }
    b.box(0, 1.6, 0.26, w, 0.2, 0.16, TILE.planks, { density: 0.7 });
    b.box(0, 0.7, 0.26, w, 0.2, 0.16, TILE.planks, { density: 0.7 });
  }

  private rampart(b: Builder, w: number, spikes: boolean) {
    b.wall(-w / 2, 0, w / 2, 0, 0, 3, TILE.stone, { thick: 0.75, panel: 1.5, rowH: 0.85, tint: col('#e8e2d6'), shade: 0.1 });
    for (let i = 0; i < 5; i++) b.box(-w / 2 + (i + 0.5) * (w / 5), 2.82, -0.14, w / 5 - 0.5, 0.56, 0.44, TILE.stone, { tint: col('#f0eadc') });
    if (spikes) for (let i = 0; i < 6; i++) b.box(-w / 2 + (i + 0.5) * (w / 6), 0.75, -0.95, 0.13, 0.13, 1.5, TILE.metal, { tint: col('#c8d0dc'), rot: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.35), density: 1 });
  }

  private tower(b: Builder) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { for (let k = 0; k < 2; k++) b.box(sx * (1.15 - k * 0.12), 1.2 + k * 2.4, sz * (1.15 - k * 0.12), 0.3, 2.4, 0.3, TILE.beam, { density: 1 }); b.box(sx * 1.05, 6.05, sz * 1.05, 0.18, 1.7, 0.18, TILE.beam, { density: 0.7 }); }
    for (const s of [-1, 1]) { b.box(0, 2.45, s * 1.12, 2.5, 0.2, 0.2, TILE.planks, { density: 0.7 }); b.box(s * 1.12, 2.45, 0, 0.2, 0.2, 2.5, TILE.planks, { density: 0.7 }); }
    for (let i = 0; i < 4; i++) b.box(-1.05 + i * 0.7, 4.9, 0, 0.68, 0.18, 2.8, TILE.planks, { density: 0.7 });
    for (const s of [-1, 1]) { b.box(0, 5.35, s * 1.28, 2.7, 0.7, 0.12, TILE.planks, { density: 0.6, tint: col('#d8b488') }); b.box(s * 1.28, 5.35, 0, 0.12, 0.7, 2.44, TILE.planks, { density: 0.6, tint: col('#d8b488') }); }
    for (const s of [-1, 1]) b.box(s * 0.75, 7.25, 0, 1.8, 0.16, 3.1, TILE.roof, { density: 0.6, tint: col('#c8432a'), rot: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -s * 0.55) });
    b.box(0, 7.95, 0, 0.1, 1.1, 0.1, TILE.metal, { density: 0.6 });
    b.box(0, 8.25, 0.42, 0.05, 0.45, 0.8, TILE.cloth, { density: 0.1, tint: col('#ffd070') });
  }

  private spire(b: Builder, n: number) {
    b.box(0, 0.35, 0, 2.4, 0.7, 2.4, TILE.marble, { tint: BONE });
    for (let i = 0; i < 4; i++) b.box(0, 1.4 + i * 1.4, 0, 1.15 - i * 0.16, 1.4, 1.15 - i * 0.16, TILE.marble, { tint: col(i % 2 ? '#e8e0f4' : '#fff8ec'), rot: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 0.4) });
    b.box(0, 7.0, 0, 0.7, 1.5, 0.7, TILE.ice, { tint: col('#b8a0ff'), glow: 1.6, rot: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7) });
    if (n > 1) for (let i = 0; i < 4; i++) b.box(Math.cos(i * 1.571) * 0.85, 1.35, Math.sin(i * 1.571) * 0.85, 0.26, 1.3, 0.26, TILE.ice, { tint: col('#cfe0ff'), glow: 1.2 });
  }

  private braced = false;
  /** In a raid the town holds together better than it does when you are only playing with it, and your own magic leaves the works alone. */
  brace(on: boolean) {
    const ph = this.stage.physics, m = this.n('masons');
    this.braced = on;
    ph.sturdy.clear();
    if (!on || !this.up) return;
    if (m) for (const w of this.folk.wards) ph.sturdy.set(w.b.structure, { hold: m > 1 ? 0.55 : 0.34, spare: false });
    for (const b of this.built) ph.sturdy.set(b.structure, { hold: b.hold, spare: true });
  }

  /** After building: how well the houses hold, who is on guard, and some dust. */
  private finish(show: boolean) {
    this.brace(this.braced);
    this.blocks = [...this.folk.wards, ...this.built.map((b) => b.box)];
    if (show) for (const b of this.built.slice(-6)) this.stage.fx.dust(b.at, 2);
    this.muster();
  }

  /** The guard turns out, whole again. */
  muster() {
    const want = this.up ? this.n('guards') * 3 : 0;
    this.guards.length = 0;
    for (let i = 0; i < want; i++) {
      const a = 0.5 + (i / want) * 6.283, home = new THREE.Vector3(Math.cos(a) * 5.4, 0, Math.sin(a) * 5.4);
      home.y = this.stage.ground(home.x, home.z);
      this.guards.push({ pos: home.clone(), yaw: Math.atan2(Math.cos(a), Math.sin(a)), phase: i, t: Math.random(), down: 0, foe: null, thrust: 0, home });
    }
    this.mesh.visible = want > 0;
    this.shafts.length = 0;
  }

  private stands(b: Built) { const s = this.stage.physics.standing(b.structure); return s.of > 0 && s.up / s.of > 0.5; }

  /** A golem on its way to something finds a wall across its path: the wall first, then. */
  bar(e: Enemy, goal: Quarry | null): Quarry | null {
    if (!this.up || !goal || goal.person || !this.n('walls')) return goal;
    for (const b of this.built) {
      if (b.work !== 'walls' || Math.hypot(b.at.x - e.root.x, b.at.z - e.root.z) > 6.5 || !crosses(b.box, e.root, goal.at, 0.3) || !this.stands(b)) continue;
      const p = this.stage.physics.nearestOf(b.structure, e.root.x, e.root.z, e.root.y + 3);
      if (p) return { at: p.pos.clone(), person: false };
    }
    return goal;
  }

  /** Something heavy came down: guards under it are knocked flat for a while. */
  strike(at: THREE.Vector3, r: number) { for (const g of this.guards) if (!g.down && Math.hypot(g.pos.x - at.x, g.pos.z - at.z) < r * 0.7 && Math.abs(g.pos.y - at.y) < 3) { g.down = 7; this.stage.fx.dust(g.pos, 1); } }

  /** Each frame. Returns how much the spring heals. */
  update(dt: number): number {
    if (!this.up || dt <= 0) return 0;
    const { stage } = this, { fx, feet } = stage, foes = this.horde.list.filter((e) => e.alive && e.kind !== 'rival');
    this.shoot(dt, foes);
    // spikes on the walls
    if (this.n('walls') > 2 && (this.spikeT -= dt) <= 0) {
      this.spikeT = 0.5;
      for (const e of foes) if (e.pos.y - e.root.y < 6 && this.built.some((b) => b.work === 'walls' && b.at.distanceTo(e.root) < 5 && within(b.box, e.root.x, e.root.z, 1.4 + e.radius * 0.5) && this.stands(b))) { e.damage(9, 'spear', e.root); fx.sparks(e.root.clone().setY(e.root.y + 0.8), ARROW, 4, 3); }
    }
    // the spire
    const spire = this.built.find((b) => b.work === 'spire');
    if (spire && foes.length && (this.spireT -= dt) <= 0) {
      this.spireT = this.n('spire') > 1 ? 2.4 : 4.6;
      if (this.stands(spire)) {
        const top = spire.at.clone().setY(spire.at.y + 7.2);
        let from = top, reach = 52;
        const hit = new Set<Enemy>();
        for (let k = 0; k < (this.n('spire') > 1 ? 4 : 2); k++) {
          const e = foes.filter((o) => !hit.has(o) && o.pos.distanceTo(from) < reach).sort((p, q) => p.pos.distanceTo(from) - q.pos.distanceTo(from))[0];
          if (!e) break;
          hit.add(e);
          fx.segs.bolt(from, e.pos, PALE, 0.35, k ? 0.05 : 0.08);
          fx.sparks(e.pos, PALE, 10, 5);
          e.damage(38, 'bolt', from);
          from = e.pos.clone(); reach = 14;
        }
        if (hit.size) fx.sfx.at(top).zap();
      }
    }
    this.march(dt, foes);
    // the spring
    const s = this.n('spring');
    if (!s) return 0;
    const near = Math.hypot(feet.x, feet.z) < 7.5 && feet.y < stage.ground(feet.x, feet.z) + 4, inTown = s > 1 && Math.hypot(feet.x - HEART.x, feet.z - HEART.z) < 46;
    if (Math.random() < dt * 14) { const a = Math.random() * 6.283; fx.glow.emit(this.v.set(Math.cos(a) * 1.7, 0.7, Math.sin(a) * 1.7), new THREE.Vector3(0, 0.9, 0), HEAL, 1.5, { size: 0.07 }); }
    if (near && (this.healT -= dt) <= 0) { this.healT = 0.12; const a = Math.random() * 6.283; fx.glow.emit(this.v.set(feet.x + Math.cos(a) * 0.7, feet.y + 0.2, feet.z + Math.sin(a) * 0.7), new THREE.Vector3(0, 1.3, 0), HEAL, 1, { size: 0.05 }); }
    return near ? 5 * s : inTown ? 1.5 : 0;
  }

  // ---- the archers in the towers

  private shoot(dt: number, foes: Enemy[]) {
    const { stage } = this, towers = this.built.filter((b) => b.work === 'towers');
    let i = 0;
    for (const b of towers) {
      const on = this.stands(b), at = this.v.copy(b.at).setY(b.at.y + 5.0);
      b.t -= dt;
      const e = on ? foes.filter((o) => o.pos.distanceTo(b.at) < 44).sort((p, q) => p.pos.distanceTo(b.at) - q.pos.distanceTo(b.at))[0] : undefined;
      const yaw = e ? Math.atan2(e.pos.x - b.at.x, e.pos.z - b.at.z) : Math.atan2(b.at.x - HEART.x, b.at.z - HEART.z);
      if (e && b.t <= 0) {
        b.t = (this.n('towers') > 3 ? 1.0 : 1.6) * (0.85 + Math.random() * 0.3);
        const from = at.clone().setY(at.y + 1.2);
        this.shafts.push({ from, to: e, t: 0, dur: Math.max(0.12, from.distanceTo(e.pos) / 46), dmg: 20 });
      }
      this.draw(this.archers, i++, at, yaw, 0, on ? 0.95 : 0, e ? -Math.max(0, b.t - 0.9) * 0.3 : 0, 0);
    }
    for (; i < 4; i++) this.draw(this.archers, i, this.v.set(0, -50, 0), 0, 0, 0, 0, 0);
    this.archers.visible = towers.length > 0;
    this.archers.instanceMatrix.needsUpdate = true;
    for (let k = this.shafts.length - 1; k >= 0; k--) {
      const s = this.shafts[k];
      s.t += dt / s.dur;
      const p = s.from.clone().lerp(s.to.pos, Math.min(1, s.t)), back = s.from.clone().lerp(s.to.pos, Math.max(0, s.t - 0.9 / Math.max(2, s.from.distanceTo(s.to.pos)))), arc = (t: number) => Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) * 1.6;
      p.y += arc(s.t); back.y += arc(s.t - 0.05);
      stage.fx.segs.line(back, p, 0.022, ARROW);
      if (s.t < 1) continue;
      this.shafts.splice(k, 1);
      if (s.to.alive) { s.to.damage(s.dmg, 'arrow', s.from); stage.fx.sparks(p, ARROW, 5, 3); }
    }
  }

  // ---- the guards on the ground

  private march(dt: number, foes: Enemy[]) {
    const { stage } = this, armor = this.n('guards') > 2;
    this.guards.forEach((g, i) => {
      if (g.down > 0) { g.down = Math.max(0, g.down - dt); if (!g.down) g.pos.y = stage.ground(g.pos.x, g.pos.z); }
      else {
        g.t -= dt; g.thrust = Math.max(0, g.thrust - dt * 3.5);
        if (!g.foe?.alive || g.t <= 0) {
          g.t = 1 + Math.random();
          // each takes the nearest that is not already well looked after
          g.foe = foes.filter((e) => e.pos.y - e.root.y < 6 && Math.hypot(e.root.x - HEART.x, e.root.z - HEART.z) < 52).sort((p, q) => this.want(g, p) - this.want(g, q))[0] ?? null;
        }
        const goal = g.foe ? g.foe.root : g.home, reach = g.foe ? 1.5 + g.foe.radius : 0.4, d = Math.hypot(goal.x - g.pos.x, goal.z - g.pos.z);
        let run = false;
        if (d > reach) {
          const to = detour(g.pos, goal, this.blocks, 0.6, 6, this.v), a = Math.atan2(to.x - g.pos.x, to.z - g.pos.z);
          this.turn(g, a, dt);
          const s = (g.foe ? 4.4 : 2) * dt, nx = g.pos.x + Math.sin(g.yaw) * s, nz = g.pos.z + Math.cos(g.yaw) * s;
          if (stage.terrain.waterDepth(nx, nz) < 0.4) { g.pos.x = nx; g.pos.z = nz; }
          g.phase += s * 3.3; run = true;
        } else if (g.foe) {
          this.turn(g, Math.atan2(goal.x - g.pos.x, goal.z - g.pos.z), dt);
          if (g.thrust <= 0) { g.thrust = 1 + Math.random() * 1.2; const e = g.foe; stage.after(0.12, () => { if (e.alive && !g.down) { e.damage(armor ? 15 : 10, 'spear', g.pos); stage.fx.sparks(e.pos, ARROW, 4, 3); } }); }
        } else this.turn(g, Math.atan2(g.home.x, g.home.z), dt);
        for (const o of this.guards) if (o !== g) { const x = g.pos.x - o.pos.x, z = g.pos.z - o.pos.z, l = Math.hypot(x, z); if (l < 0.9 && l > 0.01) { g.pos.x += (x / l) * dt * 1.5; g.pos.z += (z / l) * dt * 1.5; } }
        g.pos.y = stage.ground(g.pos.x, g.pos.z);
        this.draw(this.mesh, i, g.pos, g.yaw, run ? Math.sin(g.phase) : 0, 1, g.thrust > 0.7 ? (1 - Math.abs(g.thrust - 0.9) * 5) * 0.5 : 0, 0);
        return;
      }
      this.draw(this.mesh, i, g.pos, g.yaw, 0, 1, 0, Math.min(1, (7 - g.down) * 3, g.down * 2));
    });
    for (let i = this.guards.length; i < MANY; i++) this.draw(this.mesh, i, this.v.set(0, -50, 0), 0, 0, 0, 0, 0);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  private want(g: Guard, e: Enemy) { return g.pos.distanceTo(e.root) + this.guards.reduce((n, o) => n + (o !== g && o.foe === e ? 6 : 0), 0); }
  private turn(g: Guard, a: number, dt: number) { let d = a - g.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); g.yaw += THREE.MathUtils.clamp(d, -8 * dt, 8 * dt); }

  /** One figure: where, facing where, how far through a stride, how big, how far the spear is out, how far fallen over. */
  private draw(mesh: THREE.InstancedMesh, i: number, at: THREE.Vector3, yaw: number, stride: number, size: number, out: number, fall: number) {
    this.root.compose(at, this.q.setFromEuler(this.e.set(-fall * 1.5, yaw, 0, 'YXZ')), this.s.setScalar(size));
    BODY.forEach((d, k) => {
      const leg = d.k === 'legL' ? 1 : d.k === 'legR' ? -1 : 0;
      this.q.setFromEuler(this.e.set(leg * stride * 0.8, 0, 0));
      const v = new THREE.Vector3(...d.o);
      if (leg) { v.set(0, d.o[1], 0).applyQuaternion(this.q); v.x += d.o[0]; v.y += 0.62; } else if (d.k === 'arm') v.z += out;
      this.m.compose(v, this.q, this.s.set(...d.s));
      mesh.setMatrixAt(i * BODY.length + k, this.m.premultiply(this.root));
    });
  }
}
