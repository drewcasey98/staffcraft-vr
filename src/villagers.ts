import * as THREE from 'three';
import { airy } from './light';
import type { Stage } from './stage';
import type { Building } from './build';
import { land } from './realm';
import { detour, within } from './route';

/**
 * The people of Emberfall. They only come out when there is something to
 * protect: they stroll about the square, run for a solid building when a golem
 * comes near, and run again if that building falls. All of them are one
 * instanced mesh of boxes.
 */
type State = 'stroll' | 'run' | 'inside' | 'lost' | 'cheer';
interface Person {
  name: string;
  pos: THREE.Vector3;
  yaw: number;
  state: State;
  goal: THREE.Vector3;
  shelter: Ward | null;
  t: number;
  phase: number;
  speed: number;
  size: number;
  colors: THREE.Color[];
  hat: boolean;
  skirt: boolean;
  /** Seconds since they last shouted. */
  shout: number;
  fall: number;
}

/** A building that counts. */
export interface Ward { b: Building; label: string; min: THREE.Vector2; max: THREE.Vector2; whole: number; fallen: boolean; door: THREE.Vector3 }

const NAMES = ['Marla', 'Old Tobb', 'Ysolde', 'Pim', 'Hanne', 'Corvin', 'Little Wren', 'Brask', 'Odile', 'Fenn', 'Sorrel', 'Goodwife Ash', 'Ivo', 'Tamsin', 'Rook', 'Bettany'];
const CLOTH = ['#b8503a', '#3f6a9a', '#5a8a4a', '#c89a3a', '#7a4a8a', '#a86a3a', '#4a8a8a', '#c86a7a'], SKIN = ['#f0c8a0', '#d8a070', '#a86a42', '#7a4a30', '#f4d4b4'], HAIR = ['#3a2a1c', '#7a4a20', '#c89040', '#1c1a1c', '#b0a8a0', '#a84a20'];
/** size, offset, hinge height (for limbs), which colour, which part. */
const PARTS: { s: [number, number, number]; o: [number, number, number]; c: number; k: 'body' | 'legL' | 'legR' | 'armL' | 'armR' | 'head' | 'hat' | 'skirt' }[] = [
  { s: [0.36, 0.46, 0.22], o: [0, 1.0, 0], c: 0, k: 'body' },
  { s: [0.42, 0.4, 0.3], o: [0, 0.68, 0], c: 1, k: 'skirt' },
  { s: [0.14, 0.6, 0.16], o: [-0.09, -0.3, 0], c: 2, k: 'legL' }, { s: [0.14, 0.6, 0.16], o: [0.09, -0.3, 0], c: 2, k: 'legR' },
  { s: [0.11, 0.5, 0.13], o: [-0.24, -0.2, 0], c: 0, k: 'armL' }, { s: [0.11, 0.5, 0.13], o: [0.24, -0.2, 0], c: 0, k: 'armR' },
  { s: [0.27, 0.28, 0.26], o: [0, 1.38, 0.01], c: 3, k: 'head' }, { s: [0.3, 0.14, 0.3], o: [0, 1.53, -0.02], c: 4, k: 'head' },
  { s: [0.5, 0.04, 0.5], o: [0, 1.5, 0], c: 5, k: 'hat' },
  { s: [0.04, 0.05, 0.02], o: [-0.065, 1.4, 0.145], c: 6, k: 'head' }, { s: [0.04, 0.05, 0.02], o: [0.065, 1.4, 0.145], c: 6, k: 'head' },
];
/** The part of town the fight is about. */
export const HEART = new THREE.Vector3(6, 0, -3);
const REACH = 47;

export class Villagers {
  readonly people: Person[] = [];
  /** The buildings the fight is about, out of all that could be. */
  wards: Ward[] = [];
  private every: Ward[] = [];
  /** The middle of the part of town the fight is about, and the open place where people meet. */
  private readonly heart = new THREE.Vector3();
  private readonly middle = new THREE.Vector3();
  active = false;
  /** The share of the town that still stands, 0 to 1. */
  town = 1;
  onLost: (name: string, left: number) => void = () => {};
  onFallen: (label: string) => void = () => {};
  private mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private root = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private look = 0;
  /** The buildings that are still in the way. */
  private up: Ward[] = [];

  /** Learns which buildings there are. */
  settle(buildings: Building[]) {
    const [hx, hz] = land.now.table.heart;
    this.middle.set(hx, 0, hz);
    this.heart.copy(land.now.id === 'emberfall' ? HEART : this.middle);
    this.every = [];
    for (const b of buildings) {
      if (Math.hypot(b.x - this.heart.x, b.z - this.heart.z) > REACH || b.height < (land.now.id === 'emberfall' ? 4 : 2.6) || b.name === 'gate') continue;
      const box = this.stage.physics.footprint(b.structure);
      if (!box) continue;
      // people go in on the side that faces the square
      const door = this.doorOf(box);
      this.every.push({ b, label: `the ${b.name}`, min: box.min, max: box.max, whole: 1, fallen: false, door });
    }
    this.wards = this.every;
  }

  /** The roof is off: whoever hid under it runs out into the open. */
  unroofed(structure: number) {
    if (!this.active) return;
    for (const p of this.people) if (p.state === 'inside' && p.shelter?.b.structure === structure) { p.pos.copy(p.shelter.door); p.pos.y = this.stage.ground(p.pos.x, p.pos.z); p.state = 'stroll'; p.shelter = null; p.t = 1; p.shout = 5; this.stage.fx.sfx.at(p.pos).cry(p.size); }
  }

  /** A house stands somewhere else now, with its door still toward the square. */
  resettle(structure?: number) {
    for (const w of this.every) {
      if (structure !== undefined && w.b.structure !== structure) continue;
      const box = this.stage.physics.footprint(w.b.structure);
      if (!box) continue;
      w.min.copy(box.min); w.max.copy(box.max);
      w.door.copy(this.doorOf(box));
    }
  }
  private doorOf(box: { min: THREE.Vector2; max: THREE.Vector2 }) {
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.y + box.max.y) / 2, toward = Math.atan2(this.heart.z - cz, this.heart.x - cx);
    return new THREE.Vector3(cx + Math.cos(toward) * ((box.max.x - box.min.x) / 2 + 0.7), 0, cz + Math.sin(toward) * ((box.max.y - box.min.y) / 2 + 0.7));
  }

  constructor(private stage: Stage, buildings: Building[], count = NAMES.length) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), airy(new THREE.MeshLambertMaterial(), 'boxes'), count * PARTS.length);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.castShadow = true;
    stage.scene.add(this.mesh);
    this.settle(buildings);
    const pick = <T,>(l: T[]) => l[Math.floor(Math.random() * l.length)];
    for (let i = 0; i < count; i++) {
      const child = NAMES[i].startsWith('Little') || NAMES[i] === 'Pim';
      const shirt = new THREE.Color(pick(CLOTH));
      this.people.push({
        name: NAMES[i], pos: new THREE.Vector3(), yaw: 0, state: 'stroll', goal: new THREE.Vector3(), shelter: null, t: 0, phase: Math.random() * 6, speed: child ? 3.6 : 3.9 + Math.random() * 0.6,
        size: child ? 0.68 : 0.94 + Math.random() * 0.12, hat: Math.random() < 0.4, skirt: Math.random() < 0.5, shout: 0, fall: 0,
        colors: [shirt, shirt.clone().multiplyScalar(0.7), new THREE.Color(pick(['#4a3a2c', '#5a5a62', '#3a3a4a'])), new THREE.Color(pick(SKIN)), new THREE.Color(pick(HAIR)), new THREE.Color(pick(['#d8b060', '#8a6a3a', '#5a4a3a'])), new THREE.Color('#1a1210')],
      });
    }
    this.people.forEach((p, i) => PARTS.forEach((d, k) => this.mesh.setColorAt(i * PARTS.length + k, p.colors[d.c])));
  }

  get left() { return this.people.reduce((n, p) => n + (p.state === 'lost' ? 0 : 1), 0); }
  get count() { return this.people.length; }

  /** Everyone is out in the square. */
  start(where?: { x: number; z: number }, r = 0) {
    this.wards = where ? this.every.filter((w) => Math.hypot((w.min.x + w.max.x) / 2 - where.x, (w.min.y + w.max.y) / 2 - where.z) < r) : this.every;
    this.active = this.mesh.visible = true;
    this.town = 1;
    for (const w of this.wards) { w.whole = 1; w.fallen = false; }
    for (const p of this.people) { p.state = 'stroll'; p.shelter = null; p.fall = 0; p.t = Math.random() * 4; this.freeSpot(p.pos, 14); p.goal.copy(p.pos); p.yaw = Math.random() * 6.28; }
  }

  stop() { this.active = this.mesh.visible = false; }

  /** The danger is over for now. */
  calm() { for (const p of this.people) if (p.state !== 'lost') { if (p.state === 'inside' && p.shelter) p.pos.copy(p.shelter.door); p.state = 'cheer'; p.shelter = null; p.t = 2.5 + Math.random() * 2; } }

  /** The town was rebuilt. */
  mended() { for (const w of this.wards) { w.whole = 1; w.fallen = false; } this.town = 1; }

  /** Something heavy came down here. */
  strike(at: THREE.Vector3, r: number) {
    if (!this.active) return;
    for (const p of this.people) {
      if (p.state === 'lost' || p.state === 'inside') continue;
      if (Math.hypot(p.pos.x - at.x, p.pos.z - at.z) < r * 0.62 && Math.abs(p.pos.y - at.y) < 3) this.lose(p);
    }
  }

  private lose(p: Person) {
    p.state = 'lost'; p.t = 0;
    this.stage.fx.dust(p.pos, 1.5);
    this.stage.fx.sfx.at(p.pos).hurt();
    this.onLost(p.name, this.left);
  }

  /** The nearest thing here worth attacking for something standing at `from`. */
  prey(from: THREE.Vector3, people: boolean): { at: THREE.Vector3; person: boolean } | null {
    let best: { at: THREE.Vector3; person: boolean } | null = null, bd = Infinity;
    if (people) for (const p of this.people) {
      if (p.state === 'lost' || p.state === 'inside') continue;
      const d = Math.hypot(p.pos.x - from.x, p.pos.z - from.z);
      if (d < 16 && d < bd) { bd = d; best = { at: p.pos, person: true }; }
    }
    if (best) return best;
    let ward: Ward | null = null;
    for (const w of this.wards) {
      if (w.fallen) continue;
      const x = THREE.MathUtils.clamp(from.x, w.min.x, w.max.x), z = THREE.MathUtils.clamp(from.z, w.min.y, w.max.y);
      // where people are hiding draws them
      const d = Math.hypot(x - from.x, z - from.z) - this.people.reduce((n, p) => n + (p.shelter === w && p.state === 'inside' ? 1.5 : 0), 0);
      if (d < bd) { bd = d; ward = w; }
    }
    const wall = ward && this.stage.physics.nearestOf(ward.b.structure, from.x, from.z, from.y + 4);
    if (wall) best = { at: wall.pos.clone(), person: false };
    return best;
  }

  private freeSpot(out: THREE.Vector3, r: number) {
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * 6.283, d = 3 + Math.random() * r, x = this.middle.x + Math.cos(a) * d, z = this.middle.z + Math.sin(a) * d;
      if (this.blocked(x, z, 0.8) || this.stage.terrain.waterDepth(x, z) > 0) continue;
      out.set(x, this.stage.ground(x, z), z);
      return;
    }
    out.set(this.middle.x, this.stage.ground(this.middle.x, this.middle.z + 6), this.middle.z + 6);
  }

  private blocked(x: number, z: number, pad: number, but: Ward | null = null) {
    for (const w of this.wards) if (w !== but && !w.fallen && within(w, x, z, pad)) return w;
    return null;
  }

  /** Somewhere still standing, close, and not on the far side of what is chasing them. */
  private seek(p: Person, threat: THREE.Vector3 | null) {
    let best: Ward | null = null, bs = Infinity;
    for (const w of this.wards) {
      if (w.fallen || w.whole < 0.7) continue;
      let s = w.door.distanceTo(p.pos) - Math.min(6, w.b.height * 0.5);
      if (threat) { const d = Math.hypot(w.door.x - threat.x, w.door.z - threat.z); if (d < 12) s += (12 - d) * 4; if (d < p.pos.distanceTo(threat)) s += 12; }
      if (s < bs) { bs = s; best = w; }
    }
    p.shelter = best;
    if (best) p.goal.copy(best.door); else if (threat) p.goal.copy(p.pos).add(this.v.subVectors(p.pos, threat).setY(0).setLength(12));
  }

  /** One step toward the goal, going round houses. */
  private step(p: Person, speed: number, dt: number) {
    if (Math.hypot(p.goal.x - p.pos.x, p.goal.z - p.pos.z) < 0.25) return true;
    const to = detour(p.pos, p.goal, this.up, 0.5, 5, this.v);
    const want = Math.atan2(to.x - p.pos.x, to.z - p.pos.z);
    let diff = want - p.yaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    p.yaw += THREE.MathUtils.clamp(diff, -9 * dt, 9 * dt);
    const s = speed * dt * (Math.abs(diff) > 1.4 ? 0.3 : 1), nx = p.pos.x + Math.sin(p.yaw) * s, nz = p.pos.z + Math.cos(p.yaw) * s;
    if (this.stage.terrain.waterDepth(nx, nz) < 0.35 && !this.stage.terrain.isVoid(nx, nz)) { p.pos.x = nx; p.pos.z = nz; } else { p.yaw += 2.4 * dt * 9; p.goal.copy(this.middle); }
    p.pos.y = this.stage.ground(p.pos.x, p.pos.z);
    p.phase += s * 3.4 / p.size;
    return false;
  }

  /** Each frame. `foes` are what people run from. */
  update(dt: number, foes: { root: THREE.Vector3; alive: boolean }[]) {
    if (!this.active || dt <= 0) return;
    // look at two buildings a frame: counting bricks adds up
    for (let i = 0; i < 2; i++) {
      const w = this.wards[this.look++ % this.wards.length], s = this.stage.physics.standing(w.b.structure);
      w.whole = Math.min(1, s.up / Math.max(1, s.of) / 0.94);
      if (!w.fallen && w.whole < 0.45) {
        w.fallen = true;
        this.onFallen(w.label);
        for (const p of this.people) if (p.shelter === w) { if (p.state === 'inside') { p.pos.copy(w.door); p.pos.y = this.stage.ground(p.pos.x, p.pos.z); p.state = 'run'; } p.shelter = null; }
      }
    }
    this.up = this.wards.filter((w) => !w.fallen);
    this.town = this.wards.reduce((n, w) => n + (w.fallen ? 0 : w.whole), 0) / this.wards.length;
    for (const p of this.people) {
      p.t -= dt; p.shout -= dt;
      if (p.state === 'lost') { p.fall = Math.min(1, p.fall + dt * 2.6); continue; }
      let near: THREE.Vector3 | null = null, nd = 15;
      for (const f of foes) if (f.alive) { const d = Math.hypot(f.root.x - p.pos.x, f.root.z - p.pos.z); if (d < nd) { nd = d; near = f.root; } }
      switch (p.state) {
        case 'cheer':
          p.phase += dt * 9;
          if (p.t <= 0) p.state = 'stroll';
          if (near) p.state = 'run';
          break;
        case 'stroll':
          if (near) { p.state = 'run'; this.seek(p, near); if (p.shout <= 0) { p.shout = 6; this.stage.fx.sfx.at(p.pos).cry(p.size); } break; }
          if (p.t <= 0 && this.step(p, 1.3, dt)) { p.t = 1 + Math.random() * 5; this.freeSpot(p.goal, 16); }
          break;
        case 'run':
          if (!p.shelter || p.shelter.fallen) this.seek(p, near);
          if (this.step(p, p.speed, dt)) {
            if (p.shelter) p.state = 'inside';
            else if (!near) { p.state = 'stroll'; p.t = 1; }
            else this.seek(p, near);
          }
          break;
        case 'inside': break;
      }
    }
    this.pose();
  }

  private pose() {
    const n = PARTS.length;
    this.people.forEach((p, i) => {
      const hide = p.state === 'inside' || (p.state === 'lost' && p.fall >= 1 && p.t < -4), run = p.state === 'run', sw = Math.sin(p.phase) * (run ? 1 : p.state === 'stroll' ? 0.45 : 0);
      this.e.set(p.state === 'lost' ? -p.fall * 1.5 : run ? 0.14 : 0, p.yaw, 0, 'YXZ');
      this.root.compose(this.v.set(p.pos.x, p.pos.y + (p.state === 'cheer' ? Math.abs(Math.sin(p.phase)) * 0.22 : run ? Math.abs(Math.cos(p.phase)) * 0.06 : 0) + (p.state === 'lost' ? p.fall * 0.12 : 0), p.pos.z), this.q.setFromEuler(this.e), this.one.setScalar(hide ? 0 : p.size));
      PARTS.forEach((d, k) => {
        const off = (d.k === 'hat' && !p.hat) || (d.k === 'skirt' && !p.skirt);
        let a = 0, hx = 0, hy = 0;
        if (d.k === 'legL' || d.k === 'legR') { a = (d.k === 'legL' ? sw : -sw) * 0.8; hy = 0.6; }
        if (d.k === 'armL' || d.k === 'armR') { a = p.state === 'cheer' ? -2.7 : run ? -2.2 + (d.k === 'armL' ? sw : -sw) * 0.4 : (d.k === 'armL' ? -sw : sw) * 0.7; hy = 1.2; hx = d.o[0]; }
        const limb = hy > 0;
        this.q.setFromEuler(this.e.set(a, 0, 0));
        this.v.set(limb ? d.o[0] - hx : d.o[0], d.o[1], d.o[2]).applyQuaternion(this.q);
        this.v.x += hx; this.v.y += hy;
        this.m.compose(this.v, this.q, this.one.set(d.s[0], d.s[1], d.s[2]).multiplyScalar(off ? 0 : 1));
        this.mesh.setMatrixAt(i * n + k, this.m.premultiply(this.root));
      });
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
