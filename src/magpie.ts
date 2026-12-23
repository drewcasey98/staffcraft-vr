import * as THREE from 'three';
import { ease, Horde, type PartDef } from './enemies';
import { Boss, onGround, type Move } from './boss';
import { BONES, dragonParts, flesh, HEAD, TAIL_BONES } from './dragon';
import { TILE } from './atlas';
import type { Person, Ward } from './villagers';

/**
 * The Magpie Drake: a dragon the size of a cat, black and white, that flies in
 * from the far side of the room and lands on the table. It is a thief. It
 * carries people off, breathes on houses, and wears what it has stolen.
 *
 * It is fought with bare hands more than anything else. Its tail can be caught
 * and the whole animal swung round by it. Its jaws can be held shut while it
 * breathes in. A fist is a fist. And once it is dazed, or somebody has hold of
 * it, the jewels come off.
 */
const NECK = 1, TAIL = 7, TAILS = TAIL_BONES;
const TEAL = new THREE.Color('#3af0d0'), PALE = new THREE.Color('#eafff8'), GOLD = new THREE.Color('#ffd98a'), SOOT = new THREE.Color('#5a6070');
/** Where the jewels sit: bone, and where on it. */
const JEWELS: { bone: number; at: [number, number, number]; size: number; tint: string }[] = [
  { bone: HEAD, at: [0, 0.3, 0.3], size: 0.3, tint: '#ff4a6e' },
  { bone: 0, at: [0, 0.78, 0.1], size: 0.42, tint: '#ffb02e' },
  { bone: TAIL + 1, at: [0, 0.42, 0], size: 0.3, tint: '#4ad0ff' },
];
type Grip = { what: 'jaw' | 'tail'; t: number; at: THREE.Vector3; vel: THREE.Vector3 };

function parts(): PartDef[] {
  const out = dragonParts({ skin: '#4a5688', dark: '#2c3458', belly: '#f6f4ee', fin: '#26d8c0', tip: '#f4f8ff', gold: '#e8d6a0', ivory: '#ffe2a4', eye: '#ffe45a' }).filter((p) => !(p.plate === 'breast' || (p.plate === 'crown' && p.shape === 'iron.greave')));
  for (const p of out) delete p.plate;
  JEWELS.forEach((j, i) => {
    out.push({ shape: 'gem', size: [j.size, j.size * 0.8, j.size * 1.15], offset: j.at, bone: j.bone, tint: j.tint, tile: TILE.glow, pivot: [0, 0, 0], swing: 'none', glow: 0.9, plate: `jewel${i}` });
    out.push({ shape: 'gem', size: [j.size * 1.35, j.size * 0.4, j.size * 1.5], offset: [j.at[0], j.at[1] - j.size * 0.22, j.at[2]], bone: j.bone, tint: '#ffcf6a', tile: TILE.steel, pivot: [0, 0, 0], swing: 'none', plate: `jewel${i}` });
  });
  return out;
}

export class Magpie extends Boss {
  readonly grand = true;
  private readonly at3 = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private readonly gaze = new THREE.Vector3(0, 0, 1);
  private readonly aim = new THREE.Vector3();
  private readonly spot = new THREE.Vector3();
  private readonly tail: THREE.Vector3[] = [];
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private path: THREE.CatmullRomCurve3 | null = null;
  private bank = 0; private pitch = 0; private flap = 0; private flapping = 1; private gape = 0; private folded = 0;
  private round = Math.random() < 0.5 ? 1 : -1;
  private landed = false;
  /** Seconds before it takes to the air again. */
  private sitting = 0;
  /** Falling out of the air, and how fast it was going. */
  private tossed = false;
  private bumped = 0;
  /** How much fire is in its throat, 0 to 1. */
  private hot = 0;
  private choke = 0;
  private swag: Person | null = null;
  private flown = 0;
  private house: Ward | null = null;
  private grips: (Grip | null)[] = [null, null];
  private tips: (THREE.Vector3 | null)[] = [null, null];
  private palmWas: (THREE.Vector3 | null)[] = [null, null];
  private rest2 = [0, 0];
  private tock = 0;
  /** What it is looking at: a hand, if one is near. */
  private readonly eye = new THREE.Vector3();
  /** Jewels that have been pulled off it: in somebody's fingers, or falling. */
  private readonly loot: { mesh: THREE.Mesh; hand: number; vel: THREE.Vector3; t: number }[] = [];
  onLoot: () => void = () => {};

  constructor(horde: Horde, x: number, z: number, hp = 2600) {
    super(horde, 'drake', 4.2, hp, parts(), x, z, 2800, 150);
    JEWELS.forEach((_, i) => this.armor(`jewel${i}`, 300));
    this.radius = 4;
    const b = this.board;
    this.at3.set(b.centre.x + b.r * 2, b.centre.y + 60, b.centre.z);
    for (let i = 0; i < BONES; i++) this.bones.push({ p: new THREE.Vector3(0, -80, 0), q: new THREE.Quaternion() });
    for (let i = 0; i < TAILS; i++) this.tail.push(this.at3.clone());
    this.addBar(12);
  }

  private get board() { return this.horde.board!; }
  private get sit3() { return 1.06 * this.scale; }
  private floor(x: number, z: number) { return this.stage.ground(x, z) + this.sit3; }

  // ---------------------------------------------------------------- arriving

  readonly entrance = { long: 9.4, name: 6.6, again: 0 };
  /** In from behind whoever is watching, over their head, once round the table, and down. */
  private route() {
    const b = this.board, h = this.stage.head, c = b.centre, f = this.v.set(c.x - h.x, 0, c.z - h.z);
    const d = f.length() || 1; f.divideScalar(d);
    const sx = -f.z * this.round, sz = f.x * this.round, y = b.small ? c.y + 30 : Math.max(h.y, c.y + 30), R = b.r;
    const P = (from: THREE.Vector3, ahead: number, side: number, high: number) => new THREE.Vector3(from.x + f.x * ahead + sx * side, high, from.z + f.z * ahead + sz * side);
    this.pick(this.spot);
    this.path = new THREE.CatmullRomCurve3([
      P(h, -130, 70, y + 4), P(h, -55, 32, y + 20), P(h, 6, 10, y + 22), P(c, R * 0.5, -4, Math.min(y + 12, c.y + 46)), P(c, R * 1.5, 26, c.y + 34), P(c, R * 0.7, R * 1.35, c.y + 27), P(c, -R * 0.45, R * 1.1, c.y + 23),
      this.spot.clone().setY(this.spot.y + 13).addScaledVector(new THREE.Vector3(sx, 0, sz), 9), this.spot.clone(),
    ], false, 'centripetal');
  }
  protected enter(t: number, dt: number) {
    const { fx } = this.stage, FLY = 5.7;
    if (!this.path) this.route();
    const k = Math.min(1, t / FLY), u = k * (1.12 - 0.12 * k * k);
    if (t < FLY) {
      this.path!.getPointAt(Math.min(1, u), this.at3); this.path!.getPointAt(Math.max(0, u - 0.004), this.w);
      this.vel.subVectors(this.at3, this.w);
      const go = Math.atan2(this.vel.x, this.vel.z);
      if (dt === 0 || t < 0.1) { this.yaw = go; for (const p of this.tail) p.copy(this.at3); } else this.head(this.vel.x, this.vel.z, dt, 7);
      const flare = ease(t, FLY - 0.8, FLY - 0.15);
      this.pitch += (THREE.MathUtils.clamp(-this.vel.y / (this.vel.length() || 1) * 0.9, -0.7, 0.7) * (1 - flare) - 0.6 * flare - this.pitch) * Math.min(1, dt * 6);
      this.flapping = flare > 0.1 ? 1.7 : k > 0.18 && k < 0.42 ? 0.2 : 1.1;
      this.gazeAt(this.w.copy(this.at3).addScaledVector(this.vel, 60), dt, 8);
    }
    if (this.cue(0.5)) fx.sfx.at(this.at3).roar();
    if (this.cue(1.7)) { fx.sfx.at(this.at3).whoosh(); this.stage.onHaptic(0.5, 220); }
    if (this.cue(FLY)) { this.touch(); this.sitting = 9; this.stage.onHaptic(0.9, 200); }
    if (t < FLY) return;
    this.drop(dt);
    // it shakes itself, looks the place over, and then looks at you
    const look = t < 6.5 ? this.w.set(this.board.centre.x + 30 * Math.sin(t * 5), this.at3.y - 3, this.board.centre.z + 30 * Math.cos(t * 5)) : this.stage.head;
    this.gazeAt(look, dt, 5);
    const h = this.stage.head; this.head(h.x - this.at3.x, h.z - this.at3.z, dt, 1.6);
    this.gape = ease(t, 7, 7.25) * (1 - ease(t, 8.4, 9));
    if (this.cue(7.05)) { fx.sfx.at(this.at3).roar(); fx.shock(this.at3, TEAL, 20, 0.8, 0.35); this.stage.onHaptic(0.7, 400); }
  }
  protected entered() { super.entered(); this.sitting = 5; this.cd = 0.6; this.say('Catch it by the tail. Hold its jaws shut when it breathes in', '#9ff0e0'); }

  // ---------------------------------------------------------------- what it does

  protected resist(kind: string) { return this.wet > 0 && (kind === 'bolt' || kind === 'spark') ? 1.5 : 1; }
  protected rest() { return this.phase > 1 ? (this.nightmare ? 0.9 : 1.4) : 2.2; }
  protected onPhase(n: number) {
    this.stage.fx.sfx.at(this.at3).roar();
    this.say(n === 2 ? 'Now it is offended' : 'It wants its jewels back', '#7af0e0');
    if (!this.landed) this.begin('dive', 'fire');
  }
  protected plan(): string[] {
    const pick = <T,>(l: T[]) => l[Math.floor(Math.random() * l.length)], dive = this.board.small ? 'snatch' : 'dive';
    if (this.landed) return this.phase === 1 ? pick([['fire'], ['lash'], ['fire']]) : pick([['lash', 'fire'], ['fire', 'lash'], ['fire', 'fire']]);
    return this.phase === 1 ? pick([['snatch'], ['fire'], ['perch'], [dive]]) : pick([['snatch', 'fire'], [dive, 'perch'], ['fire', dive], ['perch', 'lash', 'fire']]);
  }

  protected roam(dt: number) {
    const b = this.board;
    if (this.landed) { this.walk(dt); return; }
    const a = Math.atan2(this.at3.z - b.centre.z, this.at3.x - b.centre.x) + this.round * 0.7, R = b.r * 0.92;
    this.aim.set(b.centre.x + Math.cos(a) * R, b.centre.y + 24 + Math.sin(this.time * 0.9) * 4, b.centre.z + Math.sin(a) * R);
    this.fly(this.aim, 34 + this.phase * 5, dt);
    this.head(this.vel.x, this.vel.z, dt, 3.4);
    this.level(dt);
    if (this.swag) this.haul(dt);
  }

  /** Someone is in its claws: a few turns to show them off, then away with them. */
  private haul(dt: number) {
    const f = this.board.folk, p = this.swag!;
    if (!f?.bear(p, this.v.set(0, -1.15, -0.5).multiplyScalar(this.scale).applyQuaternion(this.bones[0].q).add(this.at3))) { this.swag = null; this.say(`${p.name} is safe`, '#9fe39a'); return; }
    this.cd = Math.max(this.cd, 0.6);
    if ((this.flown += dt) > 8) { f.unhand(p, null); this.swag = null; }
  }
  private unhand() { if (this.swag) { this.board.folk?.unhand(this.swag, this.v.copy(this.vel).multiplyScalar(0.3).setY(6).clone()); this.swag = null; } }

  /** On foot, among the houses, with no regard for them. */
  private walk(dt: number) {
    this.drop(dt);
    if ((this.sitting -= dt) <= 0) { this.lift3(); return; }
    const to = this.target(), dx = to.x - this.at3.x, dz = to.z - this.at3.z, d = Math.hypot(dx, dz);
    this.head(dx, dz, dt, 1.8);
    this.bank *= 0.9; this.pitch *= 0.9;
    if (d > 11) {
      const s = (6 * dt) / d, nx = this.at3.x + dx * s, nz = this.at3.z + dz * s;
      if (this.board.inside(nx, nz, 3)) { this.at3.x = nx; this.at3.z = nz; }
      if (Math.floor(this.time * 2.2) !== Math.floor((this.time - dt) * 2.2)) { this.stage.fx.dust(onGround(this.stage, this.at3.x, this.at3.z), 1.5); this.stage.fx.sfx.at(this.at3).thud(1); }
      if ((this.tock = (this.tock + 1) % 14) === 0) this.stage.physics.smash(this.at3, 3, this.forward(), 5);
    }
  }

  /** The house it has its eye on. */
  private target(away = false) {
    const f = this.board.folk;
    if (!this.house || this.house.fallen || !f?.wards.includes(this.house)) {
      this.house = null; let bd = Infinity;
      for (const w of f?.wards ?? []) { if (w.fallen) continue; const far = Math.hypot(w.b.x - this.at3.x, w.b.z - this.at3.z), d = far + Math.random() * 14 + (far < 14 && away ? 60 : 0); if (d < bd) { bd = d; this.house = w; } }
    }
    return this.house ? { x: this.house.b.x, z: this.house.b.z } : this.board.centre;
  }

  /** Somewhere flat and open to land. */
  private pick(out: THREE.Vector3) {
    const b = this.board; let bs = Infinity;
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * b.r * 0.68, x = b.centre.x + Math.cos(a) * r, z = b.centre.z + Math.sin(a) * r;
      if (!b.inside(x, z, 5) || this.stage.terrain.waterDepth(x, z) > 0) continue;
      const s = this.stage.physics.around(x, z, 5).length + r * 0.15;
      if (s < bs) { bs = s; out.set(x, this.floor(x, z), z); }
    }
    if (bs === Infinity) out.set(b.centre.x, this.floor(b.centre.x, b.centre.z), b.centre.z);
  }

  // --- flying

  private fly(to: THREE.Vector3, speed: number, dt: number, turn = 2.4) {
    this.v.subVectors(to, this.at3);
    const d = this.v.length();
    this.v.multiplyScalar(Math.min(speed, d * 2.4) / (d || 1));
    this.vel.lerp(this.v, Math.min(1, dt * turn));
    this.at3.addScaledVector(this.vel, dt);
    if (this.board.inside(this.at3.x, this.at3.z)) this.at3.y = Math.max(this.at3.y, this.floor(this.at3.x, this.at3.z) * 1);
    this.flapping += ((this.vel.y < -8 ? 0.25 : 1.1) - this.flapping) * Math.min(1, dt * 4);
  }
  private level(dt: number) { this.pitch += (THREE.MathUtils.clamp(-this.vel.y * 0.02, -0.6, 0.6) - this.pitch) * Math.min(1, dt * 3); this.gape *= 1 - Math.min(1, dt * 4); }
  private head(x: number, z: number, dt: number, rate: number) {
    let diff = Math.atan2(x, z) - this.yaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const step = THREE.MathUtils.clamp(diff, -rate * dt, rate * dt);
    this.yaw += step;
    this.bank += (THREE.MathUtils.clamp((-step / (dt || 1)) * 0.3, -0.8, 0.8) * (this.landed ? 0 : 1) - this.bank) * Math.min(1, dt * 4);
  }
  private gazeAt(to: THREE.Vector3, dt: number, rate: number) {
    const d = this.aimV.subVectors(to, this.bones[HEAD].p).normalize();
    // no neck turns all the way round
    const f = this.forward(), back = d.dot(f); if (back < -0.1) d.addScaledVector(f, -0.1 - back).normalize();
    this.gaze.lerp(d, Math.min(1, dt * rate)).normalize();
  }
  private readonly aimV = new THREE.Vector3();

  private lift3() {
    this.landed = this.tossed = false; this.vel.set(0, 16, 0);
    this.stage.fx.sfx.at(this.at3).whoosh();
    for (let i = 0; i < 8; i++) this.stage.fx.dust(onGround(this.stage, this.at3.x + (Math.random() - 0.5) * 12, this.at3.z + (Math.random() - 0.5) * 12), 2.5);
  }
  /** Feet on the ground. */
  private touch() {
    this.landed = true; this.tossed = false; this.vel.set(0, 0, 0); this.sitting = this.phase > 1 ? 6 : 9;
    const g = onGround(this.stage, this.at3.x, this.at3.z); this.at3.y = g.y + this.sit3;
    this.stage.blast(g, { radius: 4.5, strength: 7, breakRadius: 1.6, maxBreak: 6, fx: 0, crater: 2.6, depth: 0.45, trees: 4, hurtPlayer: 12 });
    for (let i = 0; i < 10; i++) this.stage.fx.dust(g.clone().add(this.v.set((Math.random() - 0.5) * 13, 0.3, (Math.random() - 0.5) * 13)), 2.4);
    this.stage.fx.sfx.at(g).boom(1.8); this.stage.shake(g, 4);
  }
  /** Falls, if it is in the air. What it lands on is sorry, and so is it. */
  private drop(dt: number) {
    const b = this.board, over = b.inside(this.at3.x, this.at3.z, -1);
    if (this.landed && over) { this.at3.y += (this.floor(this.at3.x, this.at3.z) - this.at3.y) * Math.min(1, dt * 10); this.vel.multiplyScalar(Math.max(0, 1 - dt * 6)); this.at3.x += this.vel.x * dt; this.at3.z += this.vel.z * dt; return; }
    this.landed = false;
    this.vel.y -= 95 * dt;
    this.at3.addScaledVector(this.vel, dt);
    if (!over) {
      // past the edge of the table: it catches itself on the way down
      if (this.at3.y < b.low - 12) { this.vel.set(0, 40, 0); this.tossed = false; this.stun = 0; this.damage(60, 'impact'); this.stage.fx.sfx.at(this.at3).whoosh(); }
      return;
    }
    if (this.at3.y <= this.floor(this.at3.x, this.at3.z)) this.slam();
  }
  private slam() {
    const g = onGround(this.stage, this.at3.x, this.at3.z), hard = this.vel.length();
    this.at3.y = g.y + this.sit3; this.landed = true; this.tossed = false;
    this.stage.blast(g, { radius: 6, strength: 10, breakRadius: 2, maxBreak: 9, fx: 0, crater: 3, depth: 0.6, trees: 5 });
    this.stage.fx.shock(g, GOLD, 14, 0.5, 0.4); this.stage.fx.dust(g, 5); this.stage.fx.sfx.at(g).boom(2.4); this.stage.shake(g, 6); this.stage.onHaptic(0.9, 160); this.stage.hitStop(0.05);
    this.vel.set(this.vel.x * 0.25, 0, this.vel.z * 0.25);
    this.damage(Math.min(this.maxHp * 0.07, 40 + hard * 2.4), 'impact');
    if (this.alive) this.daze(hard > 60 ? 4.5 : 3);
  }
  private daze(s: number) {
    this.reeling(); this.unhand(); this.hot = this.choke = 0;
    this.stun = Math.max(this.stun, s); this.sitting = 4;
    if (this.plates.size) this.stage.after(0.9, () => { if (this.alive && this.stun > 0 && this.plates.size) this.say('Now pull off its jewels', '#ffd98a'); });
  }

  // --- moves

  protected readonly moves: Record<string, Move> = {
    /** After a long string of attacks it comes down to catch its breath. */
    winded: (t, dt) => {
      if (this.at(0)) this.pick(this.spot);
      if (!this.landed) { this.descend(dt); return t > 6; }
      this.drop(dt); this.gape = 0.4 + Math.sin(t * 5) * 0.15; this.gaze.y += (-0.4 - this.gaze.y) * Math.min(1, dt * 3);
      return t > 5;
    },
    /** Comes down among the houses. */
    perch: (t, dt) => {
      if (this.at(0)) this.pick(this.spot);
      if (!this.landed) { this.descend(dt); return t > 7; }
      this.drop(dt); this.look(dt);
      return true;
    },
    /** One turn on the spot with the tail out. Roofs come off. */
    lash: (t, dt) => {
      if (!this.landed) return true;
      this.drop(dt); this.bank *= 0.9; this.pitch *= 0.9;
      if (this.at(0)) { this.horde.telegraph(onGround(this.stage, this.at3.x, this.at3.z), this.scale * 5, 0.8, '#3af0d0'); this.stage.fx.sfx.at(this.at3).growl(0.8); }
      if (t < 0.8) { this.yaw -= this.round * dt * 0.7; this.look(dt); return false; }
      const k = Math.min(1, (t - 0.8) / 0.75);
      this.yaw += this.round * dt * (Math.PI * 2 / 0.75) * (k < 1 ? 1 : 0);
      if (this.at(0.82)) this.stage.fx.sfx.at(this.at3).whoosh();
      for (let i = 3; i < TAILS; i++) { const p = this.tail[i]; if ((this.tock + i) % 3 === 0) { this.stage.physics.throwing = false; this.stage.physics.smash(p, 1.7, this.v.set(-this.forward().z * this.round, 0.2, this.forward().x * this.round), 14); this.stage.physics.throwing = true; if (i === TAILS - 1 && this.at(1.1)) this.board.folk?.strike(p, 2.2); } }
      this.tock++;
      if (Math.random() < dt * 30) this.stage.fx.dust(onGround(this.stage, this.tail[TAILS - 1].x, this.tail[TAILS - 1].z), 1.6);
      if (this.board.small && this.at(1.2) && this.stage.feet.distanceTo(this.at3) < this.scale * 5) this.stage.onHurt(22, this.at3);
      return t > 1.75;
    },
    /** A long breath in, which can be seen in its throat, and then a stroke of green fire along a house. */
    fire: (t, dt) => {
      const { stage } = this, { fx } = stage, IN = this.phase > 1 ? 1.5 : 1.9, OUT = 2.2;
      const to = this.at(0) ? (this.house = null, this.target(true)) : this.house ? { x: this.house.b.x, z: this.house.b.z } : this.board.centre;
      if (this.at(0)) { this.spot.set(to.x, stage.ground(to.x, to.z), to.z); fx.sfx.at(this.at3).growl(IN); this.round = -this.round; }
      const c = this.spot, d = Math.hypot(c.x - this.at3.x, c.z - this.at3.z) || 1;
      if (this.landed) { this.drop(dt); this.head(c.x - this.at3.x, c.z - this.at3.z, dt, 3); this.bank *= 0.9; this.pitch *= 0.9; }
      else {
        // it hangs in the air on the side you are on, at about the height of a hand
        const h = this.board.small ? this.board.centre : stage.head, a = Math.atan2(h.z - c.z, h.x - c.x) + 0.9 * this.round;
        this.fly(this.aim.set(c.x + Math.cos(a) * 17, c.y + 15 + Math.sin(this.time * 3), c.z + Math.sin(a) * 17), 46, dt, 3);
        this.head(c.x - this.at3.x, c.z - this.at3.z, dt, 5); this.pitch += (-0.3 - this.pitch) * Math.min(1, dt * 4); this.flapping = 1.2;
      }
      const mouth = this.mouth(), k = THREE.MathUtils.clamp((t - IN) / OUT, 0, 1), o = (k * 2 - 1) * 8 * this.round;
      const end = this.w.set(c.x - ((c.z - this.at3.z) / d) * o, 0, c.z + ((c.x - this.at3.x) / d) * o); end.y = stage.ground(end.x, end.z) + 1.5;
      this.gazeAt(end, dt, 7);
      if (t < IN) {
        this.hot = t / IN; this.gape = 0.25 + 0.5 * this.hot;
        if (this.wet > 0 && this.at(IN * 0.8)) { this.say('Too wet to light', '#9fd8ff'); fx.sfx.at(mouth).sear(); for (let i = 0; i < 14; i++) fx.smoke.emit(mouth, this.v.randomDirection().multiplyScalar(4).setY(5).clone(), PALE, 1.2, { size: 1.4, grow: 2, alpha: 0.4 }); this.hot = 0; return true; }
        for (let i = 0; i < 2; i++) if (Math.random() < dt * 60) { const p = mouth.clone().add(this.v.randomDirection().multiplyScalar(2 + 4 * (1 - this.hot))); fx.glow.emit(p, mouth.clone().sub(p).multiplyScalar(3), TEAL, 0.3, { size: 0.5 + this.hot * 0.6 }); }
        fx.glow.emit(this.bones[NECK + 2].p, this.v.set(0, 0, 0).clone(), TEAL, 0.08, { size: 1.4 * this.hot });
        return false;
      }
      this.gape = 1;
      if (k >= 1) { this.hot = 0; return t > IN + OUT + 0.4; }
      const dir = end.clone().sub(mouth), far = dir.length(); dir.normalize();
      for (let i = 0; i < 4; i++) fx.flame.emit(mouth.clone().addScaledVector(dir, Math.random() * 3), dir.clone().multiplyScalar(far * 2.1).add(this.v.randomDirection().multiplyScalar(4)), TEAL, 0.42 + Math.random() * 0.12, { size: 1.5, grow: 2.2, drag: 0.2 });
      fx.flame.emit(end.clone().add(this.v.randomDirection().multiplyScalar(1.6)), this.v.set(0, 5, 0).clone(), TEAL, 0.7, { size: 2.2, grow: 1.6 });
      fx.glowAt(end, TEAL, 8);
      if (Math.floor(t * 8) !== Math.floor((t - dt) * 8)) {
        fx.sfx.at(end).sear(); stage.terrain.burn(end, 2, 0.8);
        stage.physics.throwing = false; stage.physics.explode(end, 3, 6, { breakRadius: 1.1, maxBreak: 3 }); stage.physics.throwing = true;
        if (Math.floor(t * 8) % 5 === 0) this.board.folk?.strike(end, 1.3);
        if (this.board.small && stage.feet.distanceTo(end) < 3.5) stage.onHurt(9, end);
      }
      return false;
    },
    /** Picks somebody off the street. */
    snatch: (t, dt) => {
      const f = this.board.folk;
      if (this.at(0)) { if (this.landed) this.lift3(); this.swag = null; this.flown = 0; this.stage.fx.sfx.at(this.at3).roar(); this.look(dt); }
      const p = this.swag;
      if (!p) {
        const near = f?.steal(this.at3, this.board.r * 2);
        if (!near || t > 6) return true;
        const d = Math.hypot(near.pos.x - this.at3.x, near.pos.z - this.at3.z);
        this.aim.copy(near.pos); this.aim.y += Math.max(1.2 * this.scale, Math.min(20, d * 0.8));
        this.fly(this.aim, 42, dt, 3.4); this.head(near.pos.x - this.at3.x, near.pos.z - this.at3.z, dt, 5); this.gazeAt(near.pos, dt, 8); this.pitch += (0.35 - this.pitch) * Math.min(1, dt * 4);
        if (d < 3.4 && this.at3.y - near.pos.y < 1.7 * this.scale && t > 0.8) {
          this.swag = near; f!.bear(near, this.at3, true); this.say(`It has ${near.name}`, '#ff9a7a'); this.vel.y = 26; this.stage.fx.sfx.at(this.at3).whoosh(); this.stage.fx.dust(near.pos, 2);
        }
        return false;
      }
      this.fly(this.aim.set(this.at3.x + this.vel.x, this.board.centre.y + 26, this.at3.z + this.vel.z), 34, dt);
      this.haul(dt);
      return this.at3.y > this.board.centre.y + 18 || !this.swag;
    },
    /** Straight at your face, to see what you do about it. */
    dive: (t, dt) => {
      const { stage } = this, { fx } = stage, h = stage.head, big = this.board.big, UP = 1.15;
      if (this.at(0)) { if (this.landed) this.lift3(); this.unhand(); fx.sfx.at(this.at3).growl(1); }
      this.v.subVectors(this.at3, h); const d = this.v.length(); this.v.divideScalar(d || 1);
      if (t < UP) {
        const c = this.board.centre; this.aim.set(c.x, 0, c.z).sub(this.w.set(h.x, 0, h.z)).normalize().multiplyScalar(this.board.r * 0.5).add(c); this.aim.y = Math.min(h.y - 4 * big, c.y + 34);
        this.fly(this.aim, 60, dt, 4); this.head(h.x - this.at3.x, h.z - this.at3.z, dt, 6); this.gazeAt(h, dt, 9); this.pitch += (-0.35 - this.pitch) * Math.min(1, dt * 4); this.gape = 0.3;
        return false;
      }
      if (this.at(UP)) { fx.sfx.at(this.at3).whoosh(); fx.sfx.at(this.at3).roar(); this.from = 0; }
      // it never comes nearer than an arm bent at the elbow
      const stop = 24 * big + this.scale * 2;
      if (!this.from) {
        this.aim.copy(h).addScaledVector(this.v, stop); this.aim.y -= 5 * big;
        this.w.subVectors(this.aim, this.at3); const left = this.w.length();
        this.vel.lerp(this.w.setLength(Math.min(115, 30 + left * 3)), Math.min(1, dt * 7)); this.at3.addScaledVector(this.vel, dt);
        this.gazeAt(h, dt, 9); this.head(h.x - this.at3.x, h.z - this.at3.z, dt, 6); this.gape = 1; this.flapping = 0.2; this.pitch += (0.1 - this.pitch) * Math.min(1, dt * 5);
        if (left < 7 || t > UP + 2.2) { this.from = t; fx.sfx.at(this.at3).crack(); fx.sfx.at(this.at3).whoosh(); stage.onHaptic(0.6, 90); this.gape = 0; this.vel.copy(this.v).multiplyScalar(26).setY(30); }
        return false;
      }
      this.fly(this.aim.copy(this.board.centre).setY(this.board.centre.y + 34), 44, dt, 2.4); this.head(this.vel.x, this.vel.z, dt, 5); this.level(dt); this.flapping = 1.5;
      return t > this.from + 0.9;
    },
  };
  private from = 0;

  private descend(dt: number) {
    const hd = Math.hypot(this.spot.x - this.at3.x, this.spot.z - this.at3.z);
    this.fly(this.aim.copy(this.spot).setY(this.spot.y + Math.min(15, hd * 0.7) - 1), 38, dt, 3.4);
    if (hd > 4) this.head(this.vel.x, this.vel.z, dt, 4);
    this.pitch += ((hd < 12 ? -0.5 : 0.1) - this.pitch) * Math.min(1, dt * 4); if (hd < 12) this.flapping = 1.6;
    if (hd < 3 && this.at3.y < this.spot.y + 1.2) this.touch();
  }

  private mouth() { return this.bones[HEAD].p.clone().addScaledVector(this.gaze, this.scale * 0.9); }

  // ---------------------------------------------------------------- hands

  /** Is this hand holding part of it, or something of its? */
  holds(i: number) { return !!this.grips[i] || this.loot.some((l) => l.hand === i); }
  private get loose() { return this.stun > 0 || this.grips.some(Boolean); }
  private jewel(i: number, out: THREE.Vector3) { const j = JEWELS[i], b = this.bones[j.bone]; return out.set(...j.at).multiplyScalar(this.scale).applyQuaternion(b.q).add(b.p); }

  /** What a pinch here would take hold of. */
  find(tip: THREE.Vector3 | null): { what: 'jewel' | 'jaw' | 'tail'; n: number; at: THREE.Vector3; r: number } | null {
    if (!tip || !this.alive || this.entering >= 0) return null;
    const big = this.board.big; let best: ReturnType<Magpie['find']> = null, bd = 1;
    const near = (what: 'jewel' | 'jaw' | 'tail', n: number, at: THREE.Vector3, reach: number, r: number) => { const d = at.distanceTo(tip) / reach; if (d < bd) { bd = d; best = { what, n, at: at.clone(), r }; } };
    for (let i = 0; i < 3; i++) if (this.plates.has(`jewel${i}`)) near('jewel', i, this.jewel(i, this.w), 3.6 * big, 1.6);
    if (!this.grips.some((g) => g?.what === 'jaw')) near('jaw', 0, this.w.copy(this.bones[HEAD].p).addScaledVector(this.gaze, this.scale * 0.6), 4.6 * big, 2.4);
    if (!this.grips.some((g) => g?.what === 'tail')) for (let i = 2; i < TAILS; i++) near('tail', i, this.tail[i], 4 * big, 2);
    return best;
  }

  seize(i: number, tip: THREE.Vector3 | null) {
    const f = this.holds(i) ? null : this.find(tip);
    if (!f || !tip) return false;
    const { fx } = this.stage;
    if (f.what === 'jewel') {
      if (this.loose) { this.pluck(f.n, i, tip); return true; }
      // it feels that
      this.stage.onHaptic(0.4, 60); fx.sfx.at(f.at).crack(); this.say('Daze it, or hold it still with your other hand', '#ffd98a');
      return true;
    }
    this.grips[i] = { what: f.what, t: 0, at: tip.clone(), vel: new THREE.Vector3() };
    this.tips[i] = tip.clone();
    this.stage.onHaptic(0.8, 90); fx.sfx.grab(); fx.sfx.at(f.at).growl(0.5);
    if (f.what === 'jaw') { this.choke = this.hot > 0.12 ? 0.001 : 0; }
    this.unhand(); this.reeling(); this.landed = this.tossed = false;
    return true;
  }

  unhold(i: number) {
    for (const l of this.loot) if (l.hand === i) { l.hand = -1; l.t = 0; }
    const g = this.grips[i];
    if (!g) return;
    this.grips[i] = null;
    if (this.grips.some(Boolean)) return;
    this.hot = this.choke = 0;
    if (g.what === 'tail' && g.vel.length() > this.vel.length()) this.vel.copy(g.vel);
    if (g.what === 'tail' && this.vel.length() > 34) { this.tossed = true; this.stun = Math.max(this.stun, 2.5); this.vel.clampLength(0, 130); this.stage.fx.sfx.at(this.at3).whoosh(); } else this.cd = 0.8;
  }

  private pluck(n: number, hand: number, tip: THREE.Vector3) {
    const { fx, scene } = { fx: this.stage.fx, scene: this.stage.scene }, j = JEWELS[n], id = `jewel${n}`, at = this.jewel(n, this.w).clone();
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(j.size * this.scale * 0.55, 1), new THREE.MeshStandardMaterial({ color: j.tint, emissive: j.tint, emissiveIntensity: 0.7, roughness: 0.15, metalness: 0.1, flatShading: true }));
    mesh.scale.set(1, 0.8, 1.15); mesh.position.copy(tip); scene.add(mesh);
    this.loot.push({ mesh, hand, vel: new THREE.Vector3(), t: 0 });
    // it is in your fingers now, not among the rubble
    for (const p of this.parts) if (p.def.plate === id && !p.piece.gone) this.stage.physics.remove(p.piece);
    this.parts = this.parts.filter((p) => p.def.plate !== id); this.plates.delete(id);
    fx.sparks(at, new THREE.Color(j.tint), 40, 14); fx.shock(at, new THREE.Color(j.tint), 9, 0.4, 0.4); fx.sfx.at(at).perfect(); fx.sfx.at(this.at3).roar();
    this.stage.onHaptic(1, 140); this.stage.hitStop(0.06);
    this.onLoot();
    const left = this.plates.size;
    this.horde.shots.say(left ? `${left} LEFT` : 'STRIPPED BARE', at.setY(at.y + 5), '#ffd98a', 2.2, 1.4);
    this.bleed3(this.maxHp * 0.15);
  }
  /** Hurt that counts the same whatever state it is in. */
  private bleed3(n: number) { const s = this.stun; this.stun = 0; this.damage(n / this.horde.might, 'jewel'); if (this.alive) this.stun = s; }

  /** Every frame: where the hands are, and what they are doing to it. */
  hands(dt: number, tips: (THREE.Vector3 | null)[], palms: (THREE.Vector3 | null)[], closed: boolean[], busy: boolean[]) {
    const b = this.board, near = this.eye; let nd = 26 * b.big;
    near.copy(this.stage.head);
    for (let i = 0; i < 2; i++) {
      const tip = tips[i], g = this.grips[i];
      if (tip) (this.tips[i] ??= new THREE.Vector3()).copy(tip); else this.tips[i] = null;
      if (g && tip && dt > 0) { g.vel.lerp(this.v.subVectors(tip, g.at).divideScalar(dt), Math.min(1, dt * 22)); g.at.copy(tip); }
      if (g && !tip) this.unhold(i);
      const p = palms[i], was = this.palmWas[i]; this.palmWas[i] = p ? p.clone() : null; this.rest2[i] -= dt;
      if (!p) continue;
      const d = p.distanceTo(this.at3); if (d < nd) { nd = d; near.copy(p); }
      if (!was || this.holds(i) || busy[i] || this.rest2[i] > 0 || this.entering >= 0 || !this.alive || dt <= 0) continue;
      const v = this.w.subVectors(p, was).divideScalar(dt), fast = v.length() / b.scale;
      if (fast < 1 || fast > 9) continue;
      if (d > this.scale * 1.3 + 3 * b.big && p.distanceTo(this.bones[HEAD].p) > this.scale * 0.8 + 3 * b.big && p.distanceTo(this.bones[NECK + 1].p) > this.scale * 0.6 + 3 * b.big) continue;
      if (v.dot(this.v.subVectors(this.at3, was)) < 0) continue; // (going away from it)
      this.rest2[i] = 0.4; this.struck(p, v.clone(), fast, closed[i]);
    }
    for (const l of [...this.loot]) {
      const tip = l.hand >= 0 ? tips[l.hand] : null;
      l.mesh.rotation.y += dt * 1.5; l.t += dt;
      if (tip) { l.vel.lerp(this.v.subVectors(tip, l.mesh.position).divideScalar(Math.max(dt, 0.004)), 0.3); l.mesh.position.copy(tip); continue; }
      if (l.hand >= 0) l.hand = -1;
      l.vel.y -= 110 * dt; l.mesh.position.addScaledVector(l.vel, dt);
      const q = l.mesh.position, g = b.inside(q.x, q.z) ? this.stage.ground(q.x, q.z) + 1 : -Infinity;
      if (q.y < g) { q.y = g; if (l.vel.y < -14) this.stage.fx.sfx.at(q).bell(); l.vel.set(l.vel.x * 0.5, Math.abs(l.vel.y) * 0.3, l.vel.z * 0.5); }
      if (l.t > 9 || q.y < b.low - 90) { this.stage.fx.sparks(q, GOLD, 20, 8); this.bin(l); }
    }
  }
  private bin(l: (typeof this.loot)[number]) { this.stage.scene.remove(l.mesh); l.mesh.geometry.dispose(); (l.mesh.material as THREE.Material).dispose(); this.loot.splice(this.loot.indexOf(l), 1); }

  /** A hand has hit it, this fast (m/s). */
  private struck(at: THREE.Vector3, v: THREE.Vector3, fast: number, fist: boolean) {
    const { stage } = this, { fx } = stage, diving = this.move === 'dive' && !this.from;
    fx.shock(at, GOLD, 8 + fast * 3, 0.35, 0.5); fx.sparks(at, GOLD, 18, 14); fx.sfx.at(at).boom(1 + fast * 0.2); fx.sfx.at(this.at3).hurt();
    stage.onHaptic(1, 110); stage.hitStop(diving ? 0.09 : 0.04);
    this.unhand();
    this.vel.copy(v).multiplyScalar(0.45).clampLength(0, 100);
    this.damage((30 + 34 * Math.min(fast, 3.5)) * (fist ? 1.3 : 1) * (diving ? 1.6 : 1), 'impact');
    if (!this.alive) return;
    if (diving || (fast > 1.9 && !this.landed)) { this.tossed = true; this.landed = false; this.reeling(); this.hot = 0; this.stun = Math.max(this.stun, 3); if (diving) this.horde.shots.say('SWATTED', this.pos, '#ffe07a', 2.4, 1.4); }
    else if (!this.landed) { this.tossed = false; }
  }

  /** Somebody has hold of it. True while they do: it can do nothing else. */
  private held3(dt: number) {
    const j = this.grips.findIndex((g) => g?.what === 'jaw'), q = this.grips.findIndex((g) => g?.what === 'tail');
    if (j < 0 && q < 0) return false;
    const { stage } = this, { fx } = stage, s = this.scale, floor = this.board.inside(this.at3.x, this.at3.z) ? this.floor(this.at3.x, this.at3.z) - s * 0.3 : -Infinity;
    this.flapping = 1.9; this.landed = false; this.bumped -= dt;
    if (j >= 0) {
      const g = this.grips[j]!, tip = this.tips[j]!;
      g.t += dt; this.gape *= 1 - Math.min(1, dt * 20);
      // the body hangs from its head, and pulls
      const head = this.v.copy(this.bones[HEAD].p).addScaledVector(this.gaze, s * 0.6), pull = this.w.subVectors(tip, head);
      this.vel.copy(pull).multiplyScalar(14).clampLength(0, 160);
      this.at3.addScaledVector(this.vel, dt); this.at3.y = Math.max(this.at3.y, floor);
      this.at3.add(this.v.randomDirection().multiplyScalar(s * (0.02 + this.choke * 0.05)));
      this.gazeAt(this.w.copy(tip).addScaledVector(this.v.subVectors(tip, this.at3).normalize(), 10), dt, 14);
      this.head(tip.x - this.at3.x, tip.z - this.at3.z, dt, 6); this.pitch += (-0.3 - this.pitch) * Math.min(1, dt * 6);
      if (this.choke > 0) {
        this.choke += dt;
        for (const side of [-1, 1]) if (Math.random() < dt * 50) fx.smoke.emit(tip.clone().add(this.v.set(side * 0.3 * s, 0, 0).applyQuaternion(this.bones[HEAD].q)), this.v.set(side * 6, 5, 0).applyQuaternion(this.bones[HEAD].q).clone(), TEAL, 0.7, { size: 0.8, grow: 2.4, alpha: 0.5 });
        fx.glow.emit(this.bones[NECK + 2].p, this.v.set(0, 0, 0).clone(), TEAL, 0.08, { size: 1.5 + this.choke * 2 });
        if (Math.floor(this.choke * 14) !== Math.floor((this.choke - dt) * 14)) stage.onHaptic(0.25 + this.choke * 0.5, 40);
        if (this.choke > 1.1) this.backfire();
        return true;
      }
    }
    if (q >= 0 && j < 0) {
      // the whole animal on the end of its tail, like a kite that hates you
      const tip = this.tips[q]!, L = (1.55 + 0.62 * TAILS) * s, was = this.w.copy(this.at3).clone(); this.grips[q]!.t += dt;
      const n = this.v.subVectors(this.at3, tip); n.y += Math.sin(this.time * 5) * s; n.normalize();
      this.at3.addScaledVector(this.grips[q]!.vel, dt * 0.85); // it goes where its tail goes
      if (this.grips[q]!.vel.length() > 40) this.vel.addScaledVector(this.grips[q]!.vel, dt * 9); // (swung hard, it flies out ahead of the hand)
      this.vel.addScaledVector(n, 70 * dt); this.vel.y -= 60 * dt; this.vel.multiplyScalar(Math.max(0, 1 - 1.4 * dt));
      this.at3.addScaledVector(this.vel, dt);
      n.subVectors(this.at3, tip); const d = n.length() || 1; n.divideScalar(d);
      if (d > L) this.at3.copy(tip).addScaledVector(n, L); else if (d < s * 2) this.at3.copy(tip).addScaledVector(n, s * 2);
      if (this.at3.y < floor) {
        const hard = Math.max(-this.grips[q]!.vel.y, -this.vel.y); this.at3.y = floor;
        if (hard > 45 && this.bumped <= 0) {
          this.bumped = 0.5; const g = onGround(stage, this.at3.x, this.at3.z);
          fx.shock(g, GOLD, 13, 0.45, 0.45); fx.dust(g, 4); fx.sfx.at(g).boom(2); stage.onHaptic(1, 130); stage.hitStop(0.05);
          stage.blast(g, { radius: 5, strength: 9, breakRadius: 1.8, maxBreak: 8, fx: 0, crater: 2, depth: 0.4, trees: 4 });
          this.damage(Math.min(this.maxHp * 0.04, 30 + hard * 0.9), 'impact'); if (!this.alive) return true;
        }
      }
      if (dt > 0) this.vel.lerp(was.subVectors(this.at3, was).divideScalar(dt), 0.5);
      // it can only be a kite if it faces away from the hand
      const yaw = Math.atan2(n.x, n.z); let diff = yaw - this.yaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff)); this.yaw += diff * Math.min(1, dt * 14);
      this.pitch += (-Math.asin(THREE.MathUtils.clamp(n.y, -1, 1)) - this.pitch) * Math.min(1, dt * 12); this.bank = Math.sin(this.time * 9) * 0.3;
      this.gazeAt(tip, dt, 5); this.gape = 0.5 + Math.sin(this.time * 13) * 0.4;
    }
    const t = Math.max(...this.grips.map((g) => g?.t ?? 0));
    if (t > (j >= 0 ? 3.5 : 7)) {
      // enough of that
      this.grips = [null, null]; this.cd = 0.7; this.vel.set(this.v.x * 10, 34, this.v.z * 10);
      fx.sfx.at(this.at3).roar(); fx.sfx.at(this.at3).whoosh(); stage.onHaptic(0.8, 160); this.say('It has wriggled free', '#9ff0e0');
    }
    return true;
  }

  private backfire() {
    const { stage } = this, { fx } = stage, at = this.mouth();
    this.grips = [null, null];
    fx.shock(at, TEAL, 24, 0.6, 0.6); fx.sfx.at(at).boom(2.8); stage.onHaptic(1, 260); stage.hitStop(0.08);
    for (let i = 0; i < 26; i++) fx.flame.emit(at, this.v.randomDirection().multiplyScalar(18 + Math.random() * 14).clone(), TEAL, 0.5, { size: 1.6, grow: 2, drag: 3 });
    for (let i = 0; i < 12; i++) fx.smoke.emit(at, this.v.randomDirection().multiplyScalar(6).setY(6).clone(), SOOT, 1.8, { size: 1.8, grow: 2.4, alpha: 0.5 });
    this.horde.shots.say('BACKFIRE', at.clone().setY(at.y + 6), '#7affe0', 2.6, 1.5);
    this.hot = this.choke = 0; this.vel.set(0, 6, 0); this.tossed = true;
    this.bleed3(this.maxHp * 0.13);
    if (this.alive) this.daze(4.5);
  }

  // ---------------------------------------------------------------- every frame

  private look(dt: number) { this.gazeAt(this.board.small ? this.stage.head : this.eye, dt, 6); }

  protected think(dt: number) {
    if (this.held3(dt)) return;
    if (!this.landed && !this.board.small && this.at3.distanceTo(this.board.centre) > this.board.r * 5) this.at3.lerp(this.board.centre, Math.min(1, dt));
    super.think(dt);
    if (this.alive && this.move !== 'fire' && this.move !== 'dive' && this.move !== 'winded' && !(this.move === 'snatch' && !this.swag)) this.look(dt);
    if (this.move !== 'fire') this.hot = 0;
  }

  protected reel(dt: number) {
    if (this.held3(dt)) return;
    this.drop(dt);
    this.gape += (0.45 - this.gape) * Math.min(1, dt * 4);
    if (this.landed) { this.bank += (0.2 * Math.sin(this.time * 2.4) - this.bank) * Math.min(1, dt * 4); this.pitch += (0.1 - this.pitch) * Math.min(1, dt * 6); this.gaze.lerp(this.v.copy(this.forward()).setY(-0.5 + Math.sin(this.time * 3) * 0.15), Math.min(1, dt * 4)).normalize(); }
    else { this.pitch += dt * 5; this.bank += dt * 3; this.flapping = 0.4; }
  }

  protected hurt(amount: number, kind: string) { if (amount > 45) this.unhand(); super.hurt(amount, kind); }

  protected onDeath() {
    this.grips = [null, null]; this.unhand();
    const { stage } = this, { fx } = stage;
    fx.sfx.at(this.at3).roar(); stage.slowMo(0.4, 1.4); stage.hitStop(0.12);
    fx.shock(this.at3, TEAL, 26, 0.9, 0.5);
    for (let i = 0; i < 30; i++) fx.glow.emit(this.at3, this.v.randomDirection().multiplyScalar(10 + Math.random() * 20).clone(), i % 2 ? GOLD : TEAL, 1.6, { size: 0.9, gravity: -20 });
  }
  dispose() { this.unhand(); for (const l of [...this.loot]) this.bin(l); super.dispose(); }

  protected pose(dt: number) {
    const s = this.scale, body = this.bones[0];
    this.root.copy(this.at3).y -= this.landed ? this.sit3 : 0; this.lift = 0; this.knock.set(0, 0, 0);
    if (this.stun <= 0 || this.landed || this.grips.some(Boolean)) { this.pitch = Math.atan2(Math.sin(this.pitch), Math.cos(this.pitch)); this.bank = Math.atan2(Math.sin(this.bank), Math.cos(this.bank)); }
    body.q.setFromEuler(new THREE.Euler(this.pitch, this.yaw, this.bank, 'YXZ'));
    this.flap += dt * (this.landed ? 0 : 8.5) * Math.max(0.4, this.flapping);
    body.p.copy(this.at3); if (!this.landed) body.p.y -= Math.sin(this.flap) * 0.25 * s * 0.4 * this.flapping;
    this.folded += ((this.landed ? 1 : 0) - this.folded) * Math.min(1, dt * 4);
    const q = this.grips.findIndex((g) => g?.what === 'tail'), tip = q >= 0 ? this.tips[q] : null;
    if (tip) { const base = this.v.set(0, 0, -1.55).multiplyScalar(s).applyQuaternion(body.q).add(body.p); for (let i = 0; i < TAILS; i++) this.tail[i].lerpVectors(base, tip, (i + 1) / TAILS); }
    const b = this.board;
    flesh({ bones: this.bones, tail: this.tail, at: this.at3, pitch: this.pitch, flap: this.flap, flapping: this.flapping, gape: this.gape, gaze: this.gaze, folded: this.folded, scale: s, time: this.time }, this.landed,
      this.landed ? Math.sin(this.time * 6) * 0.1 * (this.stun > 0 ? 0 : 1) : this.swag || (this.move === 'snatch') ? -0.4 : 1, (x, z) => (b.inside(x, z) ? this.stage.ground(x, z) : -1e4));
    super.pose(dt);
  }

  protected centre(out: THREE.Vector3) { out.copy(this.at3); }
  protected barSpot(out: THREE.Vector3) { out.copy(this.at3).y += 12; }
  /** For tests and pictures. */
  perform(...moves: string[]) { this.begin(...moves); }
}
Horde.makers.drake = (h, x, z, hp) => new Magpie(h, x, z, hp);
