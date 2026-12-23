import * as THREE from 'three';
import { ease, Horde, part, type PartDef } from './enemies';
import { Boss, onGround, type Move } from './boss';
import { PLAY_RADIUS } from './terrain';
import { TILE } from './atlas';

/**
 * The Lake Serpent. Forty metres of it, looping in and out of the ground. It
 * brings the lake with it: the water rises while it fights, which slows nobody
 * down but makes lightning a very good idea.
 */
type V3 = [number, number, number];
const SEG = 21; // body segments behind the head
const GAP = 2.15; // metres between them
const HEAD = SEG, JAW = SEG + 1;
const AQUA = new THREE.Color('#5fd0ff'), FOAM = new THREE.Color('#e6fbff');
const Z = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0);

function parts(): PartDef[] {
  const out: PartDef[] = [], S = TILE.scales, H = TILE.hide, B = TILE.bone, zero: V3 = [0, 0, 0], GOLD = '#e8d6a0', FIN = '#ff8a5a', DEEP = '#2f8f94';
  const add = (bone: number, shape: string, tile: number, tint: string, o: Parameters<typeof part>[4] = {}) => out.push(part(shape, 'none', zero, tile, { bone, tint, bright: tile === S ? 1.6 : tile === H ? 1.3 : 1, ...o }));
  for (let i = 0; i < SEG; i++) {
    const k = i / (SEG - 1), w = i < 5 ? 0.76 + i * 0.045 : 0.96 * (1 - ((i - 5) / (SEG - 5)) ** 1.6 * 0.8);
    add(i, 'wyrm.joint', S, i % 2 ? '#3fae9e' : '#4cc2b0', { by: [w, w, 0.92] });
    if (i > 0) add(i, 'wyrm.fin', H, FIN, { by: [1.1, w * (1.25 - k * 0.4), 1.15], move: [0, w * 0.34, -0.1] });
    if (i === 4 || i === 8 || i === 12) add(i, 'wyrm.shell', TILE.steel, GOLD, { plate: `back${i}`, by: [w * 0.98, w * 0.98, 0.95], move: [0, 0.02, 0.05] });
  }
  for (const s of [-1, 1]) add(SEG - 1, s < 0 ? '~wyrm.frill' : 'wyrm.frill', H, FIN, { move: [0, 0, -0.4], rot: [0, s * 0.9, 0], by: 1.1 });
  // the head
  add(HEAD, 'wyrm.head', S, '#4cc2b0'); add(JAW, 'wyrm.jaw', S, DEEP); add(JAW, 'tongue', TILE.cloth, '#ff5a5a', { move: [0, 0.07, 0.1], by: [1.3, 0.9, 1.1] });
  out.push({ shape: 'gem', size: [0.3, 0.32, 0.18], pivot: zero, offset: [0, 0.31, 0.42], tile: TILE.glow, tint: '#7ff0ff', glow: 1.8, swing: 'none', bone: HEAD, core: true, rot: [-0.9, 0, 0] });
  add(HEAD, 'wyrm.crest', TILE.steel, GOLD, { plate: 'crest', move: [0, 0, 0.02] });
  for (const s of [-1, 1]) {
    const m = s < 0 ? '~' : '';
    out.push({ shape: 'eye', size: [0.12, 0.1, 0.21], pivot: zero, offset: [s * 0.342, 0.23, 0.42], tile: TILE.glow, tint: '#ffe070', glow: 2, swing: 'none', bone: HEAD, rot: [0, -s * 0.12, s * 0.35] });
    for (let k = 0; k < 3; k++) add(HEAD, `${m}wyrm.frill`, H, FIN, { move: [s * 0.32, 0.12 - k * 0.12, -0.16], rot: [0, s * 0.65, s * (0.5 - k * 0.55)], by: 1 - k * 0.14 });
    for (let k = 0; k < 4; k++) add(HEAD, 'fang', B, '#ffffff', { by: k === 3 ? 1.5 : 0.95, move: [s * (0.27 - k * 0.032), -0.17 - (k === 3 ? 0.05 : 0), 0.42 + k * 0.19] });
    for (let k = 0; k < 3; k++) add(JAW, 'fang', B, '#ffffff', { by: 0.9, move: [s * (0.2 - k * 0.026), 0.12, 0.45 + k * 0.22], rot: [Math.PI, 0, 0] });
  }
  return out;
}

export class LakeSerpent extends Boss {
  private readonly head = new THREE.Vector3();
  private readonly dir = new THREE.Vector3(0, 0, 1);
  private readonly spine: THREE.Vector3[] = [];
  /** How far the head is held up, and how far the mouth is open. */
  private rear = 5;
  private gape = 0;
  private round = Math.random() < 0.5 ? 1 : -1;
  private readonly aim = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  /** How deep the head is under the ground. */
  private sunk = 6;
  private beats: number[] = [];
  private m = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private x = new THREE.Vector3();

  constructor(horde: Horde, x: number, z: number, hp = 3900) {
    super(horde, 'serpent', 2.5, hp, parts(), x, z, 3000, 220);
    this.cover = ['crest'];
    const k = hp / 3900;
    this.armor('crest', 330 * k);
    for (const i of [4, 8, 12]) this.armor(`back${i}`, 190 * k);
    this.radius = 2.4;
    const y = this.stage.ground(x, z);
    this.head.set(x, y - 6, z);
    this.dir.subVectors(this.stage.feet, this.head).setY(0).normalize();
    for (let i = 0; i < SEG; i++) this.spine.push(this.head.clone().addScaledVector(this.dir, -(i + 1) * GAP).setY(y - 7));
    for (let i = 0; i <= JAW; i++) this.bones.push({ p: new THREE.Vector3(0, -60, 0), q: new THREE.Quaternion() });
    this.addBar(8);
    this.stage.fx.sfx.at(this.head).roar();
    this.stage.nature.flood(0.7, 12);
    this.begin('rise');
  }

  readonly entrance = { long: 7.8, name: 4.9, again: 3.3 };
  private readonly berth = new THREE.Vector3();
  /** A wake that crosses in front of you, a long back rolling through it, and then nothing, and then all of it. */
  protected enter(t: number, dt: number) {
    const { stage } = this, { fx } = stage, V = this.v, eye = stage.head;
    if (!this.berth.lengthSq()) this.berth.set(this.head.x, 0, this.head.z);
    const b = this.berth, toEye = Math.atan2(eye.x - b.x, eye.z - b.z), sx = Math.cos(toEye), sz = -Math.sin(toEye);
    const surface = this.floor(b.x, b.z);
    if (t < 2.9) {
      // across, from one side to the other, then round underneath
      const k = t / 2.9, side = (1 - ease(k, 0, 1)) * 19 * this.round, near = Math.sin(k * Math.PI) * 6;
      const x = b.x + sx * side + (eye.x - b.x) / 40 * near, z = b.z + sz * side + (eye.z - b.z) / 40 * near;
      const deep = -0.4 + 10.5 * ease(t, 2, 2.9);
      V.set(x - this.head.x, 0, z - this.head.z);
      if (V.lengthSq() > 1e-4) this.dir.lerp(V.normalize().setY(-0.25 * ease(t, 1.8, 2.6)), Math.min(1, dt * 8)).normalize();
      this.head.set(x, surface - deep, z);
      this.gape = 0;
      if (Math.random() < dt * 22 && t < 2.3) this.splash(new THREE.Vector3(x, surface, z), 1);
      if (Math.random() < dt * 6) stage.shake(this.head, 1);
    } else {
      // straight up, higher than it ever holds itself again, then down over you
      const up = 1 - (1 - THREE.MathUtils.clamp((t - 3.3) / 1.1, 0, 1)) ** 3, settle = ease(t, 4.7, 6);
      const y = surface - 9 + up * (9 + 15.5) - settle * 6.5, out = settle * 6;
      this.head.set(b.x + Math.sin(toEye) * out + Math.sin(t * 1.4) * 1.2 * sx, y, b.z + Math.cos(toEye) * out + Math.sin(t * 1.4) * 1.2 * sz);
      V.set(eye.x - this.head.x, 0, eye.z - this.head.z).normalize().multiplyScalar(0.25 + settle);
      V.y = 1.4 * (1 - ease(t, 4.3, 5.1)) - 0.45 * settle;
      this.dir.lerp(V.normalize(), dt === 0 ? 1 : Math.min(1, dt * 9)).normalize();
      this.gape = ease(t, 4.9, 5.3) * (1 - ease(t, 6.9, 7.5));
      this.rear = y - surface; this.sunk = 0;
      if (t < 5 && Math.random() < dt * 30) this.splash(new THREE.Vector3(b.x + (Math.random() - 0.5) * 6, surface, b.z + (Math.random() - 0.5) * 6), 0.7);
      // water runs off it
      if (Math.random() < dt * 60) { const p = this.spine[Math.floor(Math.random() * 6)]; fx.glow.emit(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, -0.6, (Math.random() - 0.5) * 2)), new THREE.Vector3(0, -1, 0), FOAM, 1.2, { size: 0.12, gravity: -9 }); }
    }
    if (dt === 0) for (let i = 0; i < SEG; i++) this.spine[i].copy(this.head).addScaledVector(this.dir, -(i + 1) * GAP);
    if (this.cue(0.1)) { fx.sfx.at(b).rumble(3.4, 0.7); fx.sfx.at(b).growl(2); }
    if (this.cue(3.42)) {
      const p = new THREE.Vector3(b.x, surface, b.z);
      this.splash(p, 4); fx.shock(p, AQUA, 13, 0.8, 0.45); fx.sfx.at(p).boom(3); stage.shake(p, 7); stage.nature.flood(0.7, 12);
      for (let i = 0; i < 60; i++) { const a = Math.random() * 6.28; fx.glow.emit(p, new THREE.Vector3(Math.cos(a) * 5, 12 + Math.random() * 9, Math.sin(a) * 5), i % 3 ? AQUA : FOAM, 2, { size: 0.18, gravity: -11 }); }
    }
    if (this.cue(5.1)) { fx.sfx.at(this.head).roar(); fx.shock(this.head, AQUA, 12, 0.7, 0.4); stage.shake(this.head, 5); }
  }
  protected entered() { super.entered(); this.rear = Math.max(5, this.rear); this.sunk = 0; }

  /** Lightning loves it, cold holds it, fire hardly bothers it. */
  protected resist(kind: string) { return kind === 'fire' || kind === 'burn' ? 0.45 : kind === 'ice' ? 1.3 : 1; }

  protected plateBroken(id: string) {
    if (id.startsWith('back') && ![4, 8, 12].some((i) => this.plates.has(`back${i}`))) this.stagger(4);
  }

  protected onPhase(n: number) {
    this.stage.fx.sfx.at(this.head).roar();
    this.stage.fx.shock(this.head, AQUA, 12, 0.6, 0.6);
    if (n === 2) { this.say('The lake rises', '#7fdcff'); this.begin('flood', 'spit'); }
    else { this.say('The deep comes with it', '#7fb8ff'); this.begin('flood', 'coil', 'dive'); }
  }

  protected onDeath() {
    const { fx } = this.stage;
    this.stage.hitStop(0.2);
    this.stage.slowMo(0.35, 2);
    fx.sfx.at(this.head).roar();
    for (let i = 0; i < SEG; i += 2) { this.splash(this.spine[i], 2); fx.shock(this.spine[i], AQUA, 5, 0.6, 0.4); }
    fx.sfx.at(this.head).rumble(4, 0.8);
  }

  protected rest() { return this.nightmare ? [1.6, 1.2, 0.9][this.phase - 1] : this.phase > 1 ? 2.1 : 3; }

  protected plan(dist: number): string[] {
    const pick = <T,>(l: T[]) => l[Math.floor(Math.random() * l.length)];
    if (!this.nightmare) return pick(this.phase === 1 ? [['spit'], ['lunge'], ['dive']] : [['spit', 'lunge'], ['dive', 'spit'], ['jet'], ['flood']]);
    if (this.phase === 1) return pick([['spit', 'lunge'], ['dive', 'lunge'], ['spit', 'dive', 'lunge']]);
    if (this.phase === 2) return pick([['jet', 'lunge', 'dive'], ['flood', 'spit', 'lunge'], ['coil', 'dive']]);
    return pick([['coil', 'jet', 'dive'], ['lunge', 'lunge', 'lunge'], ['flood', 'jet', 'dive', 'lunge'], dist > 25 ? ['dive', 'dive', 'coil'] : ['coil', 'spit', 'lunge']]);
  }

  private splash(at: THREE.Vector3, size: number) {
    const { fx } = this.stage;
    for (let i = 0; i < 10 * size; i++) fx.glow.emit(at, new THREE.Vector3((Math.random() - 0.5) * 8, 4 + Math.random() * 7, (Math.random() - 0.5) * 8), i % 3 ? AQUA : FOAM, 0.9, { size: 0.12, gravity: -11 });
    for (let i = 0; i < 3 * size; i++) fx.smoke.emit(at, new THREE.Vector3((Math.random() - 0.5) * 5, 2 + Math.random() * 3, (Math.random() - 0.5) * 5), FOAM, 1, { size: 1.4, grow: 1.7, alpha: 0.28, drag: 1.2 });
    fx.dust(at, 2);
  }

  // --- how it moves

  /** Slide the head along the ground plane toward a point, at a height above the land. */
  private swim(to: THREE.Vector3, speed: number, high: number, dt: number, turn = 1.8) {
    this.v.subVectors(to, this.head).setY(0);
    if (this.v.lengthSq() > 0.5) this.dir.lerp(this.v.normalize(), Math.min(1, turn * dt)).setY(0).normalize();
    this.head.addScaledVector(this.dir, speed * dt);
    const r = Math.hypot(this.head.x, this.head.z), lim = PLAY_RADIUS + 14;
    if (r > lim) { this.head.x *= lim / r; this.head.z *= lim / r; }
    this.lay(high, dt);
  }

  private lay(high: number, dt: number) {
    const y = this.floor(this.head.x, this.head.z) + high - this.sunk;
    this.head.y += (y - this.head.y) * Math.min(1, dt * 5);
  }

  private floor(x: number, z: number) { const t = this.stage.terrain; return Math.max(this.stage.ground(x, z), Math.min(t.waterLevel, this.stage.ground(x, z) + 1.5)); }

  protected roam(dt: number, dist: number) {
    const f = this.stage.feet;
    this.sunk = Math.max(0, this.sunk - dt * 6);
    this.gape += (0.12 - this.gape) * Math.min(1, dt * 4);
    this.rear += (4.6 + Math.sin(this.time * 1.3) * 0.8 - this.rear) * Math.min(1, dt * 2);
    // circles the player, always a little ahead of where it is
    const a = Math.atan2(this.head.z - f.z, this.head.x - f.x) + this.round * 0.7, want = 19;
    this.aim.set(f.x + Math.cos(a) * want, 0, f.z + Math.sin(a) * want);
    this.swim(this.aim, dist > 40 ? 15 : 9.5, this.rear, dt);
    if (Math.random() < dt * 0.15) this.round *= -1;
  }

  private look(at: THREE.Vector3, dt: number, rate = 4) {
    this.v.subVectors(at, this.head).normalize();
    this.dir.lerp(this.v, Math.min(1, rate * dt)).normalize();
  }

  protected reel(dt: number) {
    // the head drops to the ground and lies there
    this.gape += (0.5 - this.gape) * Math.min(1, dt * 5);
    this.sunk = Math.max(0, this.sunk - dt * 10);
    this.rear += (1.0 - this.rear) * Math.min(1, dt * 6);
    this.dir.y *= 0.9;
    this.lay(this.rear, dt * 2);
  }

  protected reeling() { super.reeling(); this.sunk = 0; }

  protected readonly moves: Record<string, Move> = {
    winded: (t, dt) => { this.reel(dt); return t > (this.nightmare ? 2.6 : 3.2); },

    rise: (t, dt) => {
      this.sunk = Math.max(0, 7 * (1 - t / 1.5));
      this.rear += (9 - this.rear) * Math.min(1, dt * 2);
      this.lay(this.rear, dt);
      this.look(this.stage.head, dt, 2);
      this.gape = Math.min(1, t / 1.4);
      if (Math.random() < dt * 14) this.splash(onGround(this.stage, this.head.x, this.head.z), 1);
      return t > 2.2;
    },

    /** Globes of lake water, thrown one at a time. */
    spit: (t, dt) => {
      const stage = this.stage, n = this.nightmare ? 4 + this.phase : 3;
      if (this.at(0)) { let b = 0.8; this.beats = Array.from({ length: n }, () => { const at = b; b += this.nightmare ? 0.26 + Math.random() * 0.42 : 0.5; return at; }); stage.fx.sfx.at(this.head).warn(); }
      this.rear += (8.5 - this.rear) * Math.min(1, dt * 4);
      this.lay(this.rear, dt);
      this.look(stage.head, dt, 5);
      this.gape += ((t > 0.45 ? 1 : 0.2) - this.gape) * Math.min(1, dt * 9);
      for (const b of this.beats) if (this.at(b)) {
        const from = this.mouth();
        this.horde.shots.fire(from, stage.head.clone().setY(stage.head.y - 0.3), 21, { damage: 14, blast: 3, size: 0.5, color: '#4fc8ff', by: this, back: 130 });
        this.splash(from, 0.4);
        stage.fx.sfx.at(from).whoosh();
        this.head.addScaledVector(this.dir, -0.7);
      }
      return t > this.beats[n - 1] + 0.5;
    },

    /** It draws back like a spring, then the whole head comes at you. */
    lunge: (t, dt) => {
      const stage = this.stage, up = this.nightmare ? 0.85 : 1.15, fly = 0.42;
      if (t < up) {
        if (this.at(0)) stage.fx.sfx.at(this.head).growl(up);
        this.rear += (7 - this.rear) * Math.min(1, dt * 5);
        this.look(stage.head, dt, 8);
        const d = this.v.subVectors(this.head, stage.head).setY(0).length();
        // close in or back off to striking distance
        this.head.addScaledVector(this.v.normalize(), (12 - d) * Math.min(1, dt * 2.5));
        this.lay(this.rear, dt);
        this.gape += (1.1 - this.gape) * Math.min(1, dt * 5);
        this.strikeIn = up + fly - t; this.strikeReach = 14;
        return false;
      }
      if (this.at(up)) { this.from.copy(this.head); this.aim.copy(stage.head).y -= 0.4; stage.fx.sfx.at(this.head).whoosh(); stage.fx.sfx.at(this.head).roar(); }
      if (t < up + fly) {
        const k = (t - up) / fly;
        this.strikeIn = up + fly - t;
        this.head.lerpVectors(this.from, this.aim, k * k);
        this.dir.subVectors(this.aim, this.from).normalize();
        return false;
      }
      if (this.at(up + fly)) {
        this.strikeIn = Infinity;
        this.gape = 0.1;
        const at = onGround(stage, this.aim.x, this.aim.z);
        stage.blast(this.aim, { radius: 4.6, strength: 11, breakRadius: 2, maxBreak: 8, hurtPlayer: 36, fx: 0.8, color: AQUA, crater: 2, depth: 0.5 });
        this.splash(at, 2);
        stage.fx.sfx.at(at).boom(2);
        this.rear = 1.2;
      }
      // stuck in the ground for a moment: the gem on its brow is right there
      this.dir.y += (-0.25 - this.dir.y) * Math.min(1, dt * 5);
      this.lay(1.2, dt);
      return t > up + fly + (this.nightmare ? 0.9 : 1.5);
    },

    /** Down into the earth, a ripple that follows you, and then up from underneath. */
    dive: (t, dt) => {
      const stage = this.stage, under = 0.9, lock = this.nightmare ? 2.0 : 2.4, up = lock + 0.85;
      if (this.at(0)) this.aim.copy(this.head).addScaledVector(this.dir, 7);
      if (t < under) {
        this.sunk = 11 * (t / under) ** 2;
        this.dir.y += (-0.9 - this.dir.y) * Math.min(1, dt * 6);
        this.head.addScaledVector(this.dir, 7 * dt);
        this.lay(4, dt * 3);
        if (Math.random() < dt * 20) this.splash(onGround(stage, this.head.x, this.head.z), 0.8);
        return false;
      }
      if (t < lock) {
        this.sunk = 11;
        this.swim(stage.feet, Math.hypot(stage.feet.x - this.head.x, stage.feet.z - this.head.z) > 3 ? 24 : 2, 0, dt, 9);
        if (Math.floor(t * 9) !== Math.floor((t - dt) * 9)) { const g = onGround(stage, this.head.x, this.head.z); stage.terrain.ripple(g, 1.4); stage.fx.dust(g, 2.4); stage.shake(g, 1.5); stage.fx.sfx.at(g).thud(1); }
        return false;
      }
      if (this.at(lock)) { this.aim.copy(onGround(stage, stage.feet.x, stage.feet.z)); this.horde.telegraph(this.aim, 5.5, up - lock, '#4fc8ff'); stage.fx.sfx.at(this.aim).warn(); this.head.set(this.aim.x, this.head.y, this.aim.z); }
      if (t < up) { this.strikeIn = up - t; this.strikeReach = 9; this.head.y = this.aim.y - 8; return false; }
      if (this.at(up)) {
        this.strikeIn = Infinity;
        this.sunk = 0; this.gape = 1;
        stage.blast(this.aim, { radius: 6, strength: 14, breakRadius: 2.6, maxBreak: 14, hurtPlayer: 38, fx: 1.2, color: AQUA, crater: 3, depth: 1, lift: 1.3 });
        this.splash(this.aim, 4);
      }
      const k = Math.min(1, (t - up) / 0.5);
      this.dir.set(this.dir.x * 0.96, 1.4 * (1 - k), this.dir.z * 0.96 + 0.001).normalize();
      this.head.set(this.aim.x + this.dir.x * k * 5, this.aim.y - 3 + Math.sin(k * 1.57) * 13, this.aim.z + this.dir.z * k * 5);
      this.rear = 9;
      return k >= 1 && t > up + 0.7;
    },

    /** The lake answers it. Waves roll out, and stay as standing water. */
    flood: (t, dt) => {
      const stage = this.stage;
      if (this.at(0)) { stage.fx.sfx.at(this.head).roar(); stage.nature.flood(1.3, 16); }
      this.rear += (10 - this.rear) * Math.min(1, dt * 3);
      this.lay(this.rear, dt);
      this.look(stage.head, dt, 3);
      this.gape = 1;
      for (const b of this.nightmare ? [0.9, 1.5, 2.3] : [1.0, 2.2]) if (this.at(b)) {
        const at = onGround(stage, this.head.x, this.head.z);
        this.horde.shots.roll(at, this.nightmare ? 15 : 12, 46, 20, '#4fc8ff', this);
        this.splash(at, 3);
        stage.fx.sfx.at(at).boom(2.2);
        stage.terrain.ripple(at, 2.2);
      }
      return t > (this.nightmare ? 2.8 : 2.7);
    },

    /** A cutting jet of water drawn across where you stand. */
    jet: (t, dt) => {
      const stage = this.stage, charge = 1.0, sweep = this.nightmare ? 1.8 : 2.4;
      if (this.at(0)) { this.aim.copy(stage.feet); this.round = Math.random() < 0.5 ? 1 : -1; stage.fx.sfx.at(this.head).growl(charge); }
      if (t < charge) this.aim.lerp(stage.feet, Math.min(1, dt * 3));
      this.rear += (7.5 - this.rear) * Math.min(1, dt * 4);
      this.lay(this.rear, dt);
      const from = this.mouth();
      const dx = this.aim.x - this.head.x, dz = this.aim.z - this.head.z, d = Math.hypot(dx, dz) || 1;
      const at = (k: number) => { const o = (k * 2 - 1) * 13 * this.round; return onGround(stage, this.aim.x - (dz / d) * o, this.aim.z + (dx / d) * o); };
      if (t < charge) {
        this.look(at(0), dt, 6);
        this.gape += (1 - this.gape) * Math.min(1, dt * 6);
        for (let i = 0; i < 3; i++) { const p = from.clone().add(this.v.randomDirection().multiplyScalar(2)); stage.fx.glow.emit(p, from.clone().sub(p).multiplyScalar(3), AQUA, 0.3, { size: 0.14 }); }
        for (let i = 0; i < 12; i += 2) { const a = at(i / 12), b = at((i + 1) / 12); a.y += 0.12; b.y += 0.12; stage.fx.segs.line(a, b, 0.05, AQUA); }
        return false;
      }
      const k = (t - charge) / sweep;
      this.strikeIn = charge + sweep / 2 - t; this.strikeReach = 40;
      if (k >= 1) { this.strikeIn = Infinity; this.gape *= 0.9; return t > charge + sweep + 0.3; }
      const end = at(k);
      this.look(end, dt, 14);
      stage.fx.segs.line(from, end, 0.16, FOAM);
      stage.fx.segs.line(from, end, 0.4 + 0.06 * Math.sin(t * 70), new THREE.Color('#2f9fe0'));
      if (this.burnAlong(from, end, 0.6, 24)) stage.onHaptic(0.8, 60);
      for (let i = 0; i < 4; i++) stage.fx.glow.emit(end, new THREE.Vector3((Math.random() - 0.5) * 8, 4 + Math.random() * 6, (Math.random() - 0.5) * 8), FOAM, 0.6, { size: 0.1, gravity: -10 });
      if (Math.floor(t * 9) !== Math.floor((t - dt) * 9)) {
        stage.fx.sfx.at(end).sear();
        stage.nature.wet(end, 2.4);
        stage.terrain.dig(end, 1.2, 0.12);
        stage.physics.throwing = false;
        stage.physics.explode(end, 2.4, 7, { breakRadius: 0.9, maxBreak: 3 });
        stage.physics.throwing = true;
      }
      return false;
    },

    /** Round and round you, closer each time, walling you in. Up is the way out. */
    coil: (t, dt) => {
      const stage = this.stage, dur = 4.4;
      if (this.at(0)) { this.aim.copy(stage.feet); stage.fx.sfx.at(this.head).growl(1.4); }
      this.aim.lerp(stage.feet, Math.min(1, dt * 0.7));
      const R = 13 - 5.5 * Math.min(1, t / dur);
      const a = Math.atan2(this.head.z - this.aim.z, this.head.x - this.aim.x) + this.round * 0.6;
      this.v.set(this.aim.x + Math.cos(a) * R, 0, this.aim.z + Math.sin(a) * R);
      this.x.copy(this.v);
      this.rear += (3.2 - this.rear) * Math.min(1, dt * 4);
      this.swim(this.x, 19, this.rear, dt, 7);
      this.gape = 0.4;
      stage.nature.gust(this.dir, 5);
      for (let b = 1.4; b < dur - 0.4; b += this.nightmare ? 0.62 : 0.95) if (this.at(b)) {
        const from = this.head.clone().setY(this.head.y + 0.6);
        this.horde.shots.fire(from, stage.head.clone().setY(stage.head.y - 0.3), 13, { damage: 13, blast: 2.6, size: 0.42, color: '#4fc8ff', by: this, back: 130 });
        stage.fx.sfx.at(from).whoosh();
      }
      return t > dur;
    },
  };

  private mouth() { return this.head.clone().addScaledVector(this.dir, this.scale * 0.9).add(this.v.set(0, -0.25 * this.scale, 0)); }

  // --- the body follows the head

  protected pose(dt: number) {
    if (this.wet < 5) this.wet = 5;
    this.aside(this.head, 3);
    this.root.set(this.head.x, this.stage.ground(this.head.x, this.head.z), this.head.z);
    let ahead = this.head;
    for (let i = 0; i < SEG; i++) {
      const p = this.spine[i];
      // trail along behind, keeping the spacing
      this.v.subVectors(p, ahead);
      const flat = i > 3;
      if (flat) this.v.y *= 0.5;
      p.copy(ahead).addScaledVector(this.v.normalize(), GAP);
      // the neck holds the head up; behind it the body loops through the ground
      const neck = Math.max(0, 1 - (i + 1) / 6);
      const loop = Math.sin(i * 0.72 - this.time * 2.6) * 1.9 * Math.min(1, i / 7) - (i > SEG - 4 ? 0.4 : 0);
      const base = this.floor(p.x, p.z) + 0.9 + loop - this.sunk * (1 - i / SEG) * 0.6;
      const want = base + (this.head.y - base) * neck * neck * 1.15;
      p.y += (want - p.y) * Math.min(1, dt * 7);
      this.aside(p, 2.4);
      const bone = this.bones[i];
      bone.p.copy(p);
      this.v.subVectors(ahead, p).normalize();
      this.orient(bone.q, this.v);
      // walls it slides through come down
      if ((this.frame + i) % 24 === 0 && p.y > this.stage.ground(p.x, p.z) - 0.5) this.stage.physics.smash(p, 1.3, this.v, 4);
      ahead = p;
    }
    this.frame++;
    const h = this.bones[HEAD], j = this.bones[JAW];
    h.p.copy(this.head);
    this.orient(h.q, this.dir);
    j.q.setFromAxisAngle(this.x.set(1, 0, 0), this.gape * 0.75).premultiply(h.q);
    j.p.copy(this.x.set(0, -0.24, 0.05).multiplyScalar(this.scale).applyQuaternion(h.q)).add(h.p);
    super.pose(dt);
  }
  private frame = 0;

  /** Never put the player inside its body: it slides past them instead. */
  private aside(p: THREE.Vector3, r: number) {
    const f = this.stage.head, dx = p.x - f.x, dz = p.z - f.z, d = Math.hypot(dx, dz);
    if (d >= r || Math.abs(p.y - f.y + 0.6) > r) return;
    if (d < 0.05) { p.x = f.x + r; return; }
    p.x = f.x + (dx / d) * r; p.z = f.z + (dz / d) * r;
  }

  private orient(q: THREE.Quaternion, d: THREE.Vector3) {
    if (Math.abs(d.y) > 0.98) { q.setFromUnitVectors(Z, d); return; }
    this.m.lookAt(d, this.x.set(0, 0, 0), UP);
    q.setFromRotationMatrix(this.m);
  }

  protected centre(out: THREE.Vector3) { out.copy(this.head).y += 0.3; }
  protected barSpot(out: THREE.Vector3) { out.copy(this.head).y += 3.6; }
}
Horde.makers.serpent = (h, x, z, hp) => new LakeSerpent(h, x, z, hp);
