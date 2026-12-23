import * as THREE from 'three';
import { ease, Horde, part, type PartDef, type Swing } from './enemies';
import { Boss, onGround, type Move } from './boss';
import { PLAY_RADIUS } from './terrain';
import { TILE } from './atlas';

/**
 * The Storm Dragon. It fights in the air, circling whoever it hunts wherever
 * they go, so it can be met up there. Tear a wing and it falls: for a while it
 * is on the ground with everyone else. Tear both and it stays there.
 */
export const HEAD = 5;
const NECK = 1, JAW = 6, TAIL = 7, TAILS = 7, WING = 14, LEG = 18; // bone numbers
export const BONES = 20, TAIL_BONES = TAILS;
const VOLT = new THREE.Color('#b8a0ff'), WHITE = new THREE.Color('#f4eeff'), DEEP = new THREE.Color('#5a3fd8');
const UP = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), Zed = new THREE.Vector3(0, 0, 1);
const O = new THREE.Vector3();
type V3 = [number, number, number];

/** What a dragon is colored like. `tip` is the outer half of the wing. */
export interface Hide { skin: string; dark: string; belly: string; fin: string; tip: string; gold: string; ivory: string; eye: string }
const STORM: Hide = { skin: '#9aa2ec', dark: '#7078c4', belly: '#d8d0f0', fin: '#8f7af0', tip: '#8f7af0', gold: '#e8d6a0', ivory: '#fff2d8', eye: '#fff0a0' };
export function dragonParts(hide: Hide = STORM): PartDef[] {
  const out: PartDef[] = [], S = TILE.scales, H = TILE.hide, B = TILE.bone, zero: V3 = [0, 0, 0];
  const add = (bone: number, shape: string, tile: number, tint: string, o: Parameters<typeof part>[4] = {}) => out.push(part(shape, o.swing ?? 'none', zero, tile, { bone, tint, bright: tile === S ? 2.1 : tile === H ? 1.6 : 1, ...o }));
  const glow = (bone: number, shape: string, size: V3, offset: V3, tint: string, o: Partial<PartDef> = {}) => out.push({ shape, size, offset, bone, tint, tile: TILE.glow, pivot: zero, swing: 'none', glow: 1.8, ...o });
  const { skin: SKIN, dark: DARK, belly: BELLY, fin: FIN, tip: TIP, gold: GOLD, ivory: IVORY } = hide;
  add(0, 'drake.body', S, SKIN); add(0, 'drake.belly', H, BELLY, { by: [1, 1.02, 1.01] });
  for (let k = 0; k < 6; k++) add(0, 'spike', B, IVORY, { by: [0.32, 0.52 - Math.abs(k - 1.5) * 0.06, 0.5], move: [0, 0.68 - k * 0.055, 0.85 - k * 0.42], rot: [-0.6, 0, 0] });
  glow(0, 'gem', [0.34, 0.38, 0.2], [0, -0.26, 1.08], '#c8a0ff', { core: true, rot: [0.5, 0, 0] });
  for (const s of [-1, 1]) add(0, s < 0 ? '~iron.breast' : 'iron.breast', TILE.steel, GOLD, { plate: 'breast', by: [1.12, 0.95, 1.1], move: [0, -0.48, 0.66], rot: [0.42, 0, 0] });
  for (let i = 0; i < 4; i++) { const w = 1.02 - i * 0.085; add(NECK + i, 'drake.neck', S, i % 2 ? DARK : SKIN, { by: [w, w, 0.72] }); }
  // head
  add(HEAD, 'drake.head', S, SKIN); add(JAW, 'drake.jaw', S, DARK); add(JAW, 'tongue', TILE.cloth, '#ff5a6a', { move: [0, 0.05, 0.02], by: [1, 0.7, 0.92] });
  add(HEAD, 'spike', B, IVORY, { by: [0.4, 0.3, 0.6], move: [0, 0.22, 0.84], rot: [-0.5, 0, 0] });
  add(HEAD, 'iron.greave', TILE.steel, GOLD, { plate: 'crown', by: [1.02, 0.9, 0.6], move: [0, 0.22, 0.24], rot: [-1.45, 0, 0] });
  for (const s of [-1, 1]) {
    const m = s < 0 ? '~' : '';
    glow(HEAD, 'eye', [0.09, 0.07, 0.15], [s * 0.228, 0.125, 0.335], hide.eye, { glow: 2, rot: [0, -s * 0.12, s * 0.3] });
    add(HEAD, `${m}horn`, B, IVORY, { plate: 'crown', by: [0.75, 1.7, 1.5], move: [s * 0.13, 0.22, -0.12], rot: [-1.15, 0, 0] });
    add(HEAD, `${m}drake.frill`, H, FIN, { move: [s * 0.2, 0.0, -0.12], rot: [0, s * 0.5, s * 0.15] });
    add(HEAD, `${m}drake.frill`, H, FIN, { move: [s * 0.18, -0.06, -0.1], rot: [0, s * 0.55, -s * 0.55], by: 0.8 });
    for (let k = 0; k < 4; k++) { add(HEAD, 'fang', B, '#ffffff', { by: k === 3 ? 1.05 : 0.7, move: [s * (0.185 - k * 0.027), -0.15 - (k === 3 ? 0.03 : 0), 0.4 + k * 0.155] }); if (k < 3) add(JAW, 'fang', B, '#ffffff', { by: k === 2 ? 0.95 : 0.65, move: [s * (0.125 - k * 0.022), 0.09, 0.42 + k * 0.17], rot: [Math.PI, 0, 0] }); }
  }
  // tail, with a blade at the end
  for (let i = 0; i < TAILS; i++) { const w = 1 - i / (TAILS + 1.5); add(TAIL + i, 'drake.neck', S, i % 2 ? DARK : SKIN, { by: [w, w, 0.88] }); }
  add(TAIL + TAILS - 1, 'drake.blade', B, '#e8e0ff', { move: [0, 0, -0.1] });
  // wings: an arm with muscle on it, long fingers, and skin stretched between them
  for (const s of [-1, 1]) {
    const m = s < 0 ? '~' : '', a = s < 0 ? WING : WING + 2, swing: Swing = s < 0 ? 'armL' : 'armR';
    add(a, `${m}drake.arm`, S, DARK, { swing }); add(a, `${m}drake.web`, H, FIN, { swing });
    add(a + 1, `${m}drake.hand`, S, DARK, { swing }); add(a + 1, `${m}drake.tip`, H, TIP, { swing });
    // legs
    const l = s < 0 ? LEG : LEG + 1;
    add(l, `${m}drake.leg`, S, SKIN);
    for (let k = -1; k < 2; k++) add(l, 'talon', B, IVORY, { move: [k * 0.15, -1.15, 0.4], rot: [0.1, k * 0.15, 0], by: 1.05 });
  }
  return out;
}

/** Everything there is to know about how a dragon is holding itself. */
export interface Rig { bones: { p: THREE.Vector3; q: THREE.Quaternion }[]; tail: THREE.Vector3[]; at: THREE.Vector3; pitch: number; flap: number; flapping: number; gape: number; gaze: THREE.Vector3; folded: number; scale: number; time: number;
  /** The neck is carried low and forward, out of a rider's view. */
  low?: boolean;
  /** Or somewhere between the two (0 along the ground, 1 held high). */
  neck?: number }
const lookM = new THREE.Matrix4();
function orient(q: THREE.Quaternion, d: THREE.Vector3) {
  if (Math.abs(d.y) > 0.98) { q.setFromUnitVectors(Zed, d); return; }
  q.setFromRotationMatrix(lookM.lookAt(d, O, UP));
}

/** Hangs the neck, head, tail, wings and legs on a body that has been put in place (bone 0). `tuck` is how the legs are held. */
export function flesh(r: Rig, landed: boolean, tuck: number, ground: (x: number, z: number) => number) {
  const s = r.scale, body = r.bones[0];
  // neck: a curve from the shoulders up and forward to where it is looking
  const base = new THREE.Vector3(0, 0.25, 1.05).multiplyScalar(s).applyQuaternion(body.q).add(body.p);
  const out = new THREE.Vector3(0, r.neck !== undefined ? r.neck * 0.95 - 0.12 : r.low ? 0.12 : 0.75, 0.9).normalize().applyQuaternion(body.q);
  const dir = new THREE.Vector3();
  let p = base;
  for (let i = 0; i < 4; i++) {
    dir.copy(out).lerp(r.gaze, i / 4).normalize();
    const b = r.bones[NECK + i];
    p = p.clone().addScaledVector(dir, 0.52 * s);
    b.p.copy(p).addScaledVector(dir, -0.2 * s);
    orient(b.q, dir);
  }
  const h = r.bones[HEAD], j = r.bones[JAW];
  h.p.copy(p).addScaledVector(r.gaze, 0.3 * s);
  orient(h.q, r.gaze);
  j.q.setFromAxisAngle(X, r.gape * 0.6).premultiply(h.q);
  j.p.set(0, -0.2, 0.14).multiplyScalar(s).applyQuaternion(h.q).add(h.p);
  // tail trails behind like a rope
  let ahead = new THREE.Vector3(0, 0, -1.55).multiplyScalar(s).applyQuaternion(body.q).add(body.p);
  const back = new THREE.Vector3(0, 0, -1).applyQuaternion(body.q);
  for (let i = 0; i < TAILS; i++) {
    const t = r.tail[i];
    t.addScaledVector(back, 0.12 * s).add(new THREE.Vector3(0, Math.sin(r.time * 2.2 - i * 0.6) * 0.03 * s, 0));
    if (t.distanceToSquared(ahead) < 0.01) t.copy(ahead).addScaledVector(back, 0.7 * s);
    dir.subVectors(t, ahead).normalize();
    t.copy(ahead).addScaledVector(dir, 0.7 * s);
    t.y = Math.max(t.y, ground(t.x, t.z) + 0.5);
    const b = r.bones[TAIL + i];
    b.p.copy(ahead).add(t).multiplyScalar(0.5);
    orient(b.q, dir.negate());
    ahead = t;
  }
  // wings
  const beat = Math.sin(r.flap) * 0.62 * r.flapping;
  for (const side of [-1, 1]) {
    const a = r.bones[side < 0 ? WING : WING + 2], b = r.bones[side < 0 ? WING + 1 : WING + 3];
    const up = (beat + 0.12) * (1 - r.folded) + 0.75 * r.folded, tip = (Math.sin(r.flap - 0.9) * 0.7 * r.flapping - 0.05) * (1 - r.folded) - 1.5 * r.folded;
    a.p.set(side * 0.5, 0.35, 0.45).multiplyScalar(s).applyQuaternion(body.q).add(body.p);
    a.q.setFromEuler(new THREE.Euler(0, side * 0.5 * r.folded, side * up, 'YZX')).premultiply(body.q);
    b.p.set(side * 2.28, 0, 0.05).multiplyScalar(s).applyQuaternion(a.q).add(a.p);
    b.q.setFromEuler(new THREE.Euler(0, side * (0.12 + 0.6 * r.folded), side * tip, 'YZX')).premultiply(a.q);
  }
  for (const side of [-1, 1]) {
    const l = r.bones[side < 0 ? LEG : LEG + 1];
    l.p.set(side * 0.46, -0.25, -0.75).multiplyScalar(s).applyQuaternion(body.q).add(body.p);
    l.q.setFromAxisAngle(X, tuck).premultiply(body.q);
  }
}

export class StormDragon extends Boss {
  private readonly at3 = new THREE.Vector3();
  private readonly vel = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private readonly gaze = new THREE.Vector3(0, 0, 1);
  private readonly tail: THREE.Vector3[] = [];
  private bank = 0;
  private pitch = 0;
  private flap = 0;
  private flapping = 1;
  private gape = 0;
  private round = Math.random() < 0.5 ? 1 : -1;
  /** Seconds it must stay on the ground (a torn wing, or catching its breath). */
  private grounded = 0;
  private landed = false;
  private fall = 0;
  private beats: number[] = [];
  private m = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private q1 = new THREE.Quaternion();

  constructor(horde: Horde, x: number, z: number, hp = 3600) {
    super(horde, 'dragon', 2.4, hp, dragonParts(), x, z, 3400, 200);
    this.cover = ['breast'];
    const k = hp / 3600;
    this.armor('breast', 380 * k);
    this.armor('crown', 240 * k);
    this.limbs.armL = this.limbs.armR = 420 * k * horde.toughness;
    this.radius = 2.8;
    this.at3.set(x, this.stage.ground(x, z) + 46, z);
    this.yaw = Math.atan2(this.stage.feet.x - x, this.stage.feet.z - z);
    for (let i = 0; i < BONES; i++) this.bones.push({ p: new THREE.Vector3(0, -80, 0), q: new THREE.Quaternion() });
    for (let i = 0; i < TAILS; i++) this.tail.push(this.at3.clone());
    this.addBar(8);
    this.stage.fx.sfx.at(this.at3).roar();
    this.stage.world.setMood('#2a2f52', 0.5, 0.5);
    this.begin('arrive');
  }

  readonly entrance = { long: 8.6, name: 5.5, again: 4.1 };
  private readonly gate = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();
  /** Where it is on the way in: from behind the player, low over their head, out, up and round to face them. */
  private way(t: number, out: THREE.Vector3) {
    const g = this.gate, f = this.ahead, k = THREE.MathUtils.clamp((t - 1.6) / 2.5, 0, 1);
    if (t < 4.1) {
      const s = -62 + 110 * k, y = 8.5 + 26 * (1 - Math.min(1, k * 1.9)) ** 2 + 16 * Math.max(0, (k - 0.62) / 0.38) ** 2;
      return out.set(g.x + f.x * s, g.y + y, g.z + f.z * s);
    }
    // round the far end of the turn and back to where it hangs in the air
    const q = ease(t, 4.1, 5.7), a = q * Math.PI, r = 11;
    return out.set(g.x + f.x * (48 + Math.sin(a) * 9 - 20 * q) + f.z * (1 - Math.cos(a)) * r * (1 - q * 0.9), g.y + 24.5 - 11 * q + Math.sin(t * 1.6) * 0.5 * q, g.z + f.z * (48 + Math.sin(a) * 9 - 20 * q) - f.x * (1 - Math.cos(a)) * r * (1 - q * 0.9));
  }
  protected enter(t: number, dt: number) {
    const { stage } = this, { fx } = stage, was = this.v;
    if (!this.ahead.lengthSq()) { this.gate.copy(stage.head); this.ahead.set(this.at3.x - stage.head.x, 0, this.at3.z - stage.head.z).normalize(); }
    this.way(t - 0.03, was); this.way(t, this.at3);
    this.vel.subVectors(this.at3, was).divideScalar(0.03);
    const hang = ease(t, 5, 5.9), to = Math.atan2(this.gate.x - this.at3.x, this.gate.z - this.at3.z), go = Math.atan2(this.vel.x, this.vel.z);
    if (t < 4.9) { if (dt === 0) this.yaw = go; else this.head(this.vel.x, this.vel.z, dt, 5); }
    else { if (dt === 0) this.yaw = to; this.head(this.gate.x - this.at3.x, this.gate.z - this.at3.z, dt, 4); this.bank *= 1 - hang * 0.2; }
    // it stands on its tail in the air, wings out, to be looked at
    this.pitch += ((hang > 0.1 ? -0.55 * hang : THREE.MathUtils.clamp(-this.vel.y * 0.02, -0.6, 0.6)) - this.pitch) * Math.min(1, dt * 4);
    this.flapping = t < 3.2 && t > 1.9 ? 0.15 : 1.1;
    this.gape = ease(t, 5.9, 6.2) * (1 - ease(t, 7.7, 8.3));
    if (dt === 0) for (const p of this.tail) p.copy(this.at3);
    const bolt = (ahead: number, side: number, high = 70) => {
      const f = this.ahead, p = onGround(stage, this.gate.x + f.x * ahead + f.z * side, this.gate.z + f.z * ahead - f.x * side);
      fx.segs.bolt(p.clone().setY(p.y + high), p, VOLT, 0.45, 0.16); fx.sfx.at(p).thunder(); stage.world.flicker(0.7); fx.shock(p, VOLT, 5, 0.4, 0.4); stage.terrain.burn(p, 1.4, 0.7);
    };
    if (this.cue(0.35)) bolt(66, -22);
    if (this.cue(1.05)) bolt(58, 24);
    if (this.cue(1.5)) fx.sfx.at(this.at3).roar();
    if (this.cue(2.9)) { fx.sfx.at(stage.head.clone().setY(stage.head.y + 6)).whoosh(); fx.sfx.at(stage.head).boom(1.6); stage.shake(stage.feet, 5); stage.nature.gust(this.vel, 14); for (let i = 0; i < 16; i++) fx.dust(onGround(stage, stage.feet.x + (Math.random() - 0.5) * 16, stage.feet.z + (Math.random() - 0.5) * 16), 2.4); }
    if (this.cue(5.95)) { fx.sfx.at(this.at3).roar(); fx.shock(this.at3, VOLT, 15, 0.8, 0.45); stage.shake(stage.feet, 5); }
    for (const [x, a, s] of [[6.1, 38, -15], [6.35, 42, 16], [6.7, 50, -4]]) if (this.cue(x)) bolt(a, s);
  }

  /** It is made of storms: lightning feeds it. Stone and ice bring it down. */
  protected resist(kind: string) { return kind === 'spark' || kind === 'bolt' ? 0.25 : kind === 'ice' ? 1.35 : kind === 'stone' ? 1.25 : 1; }

  private get lame() { return !this.has('armL') && !this.has('armR'); }

  protected severed(_s: Swing) {
    this.hp -= this.maxHp * 0.06;
    this.say(this.lame ? 'It will not fly again' : 'A wing is torn', '#d8c8ff');
    this.crash(this.lame ? 1e9 : 9);
  }

  /** Out of the sky. */
  private crash(seconds: number) {
    this.grounded = Math.max(this.grounded, seconds);
    this.reeling();
    this.stun = Math.max(this.stun, 3.4);
  }

  perfected() {
    // turning its dive aside throws it into the ground
    if (this.strikeIn < Infinity && !this.landed) { this.crash(5); this.horde.shots.say('BROUGHT DOWN', this.pos, '#ffe9a0', 1, 1.5); }
    else super.perfected();
  }

  protected onPhase(n: number) {
    this.stage.fx.sfx.at(this.at3).roar();
    this.stage.fx.sfx.at(this.at3).thunder();
    this.stage.world.setMood('#1c2040', 0.6 + n * 0.05, 0.4);
    if (n === 2) { this.say('The sky turns with it', '#c8b4ff'); this.begin('tempest', 'swoop'); }
    else { this.say('Every cloud is a throat', '#c8a0ff'); this.begin('tempest', 'breath', 'swoop', 'swoop'); }
  }

  protected onDeath() {
    const { stage } = this;
    stage.world.setMood('#000', 0);
    stage.hitStop(0.2); stage.slowMo(0.35, 2);
    stage.fx.sfx.at(this.at3).roar();
    for (let i = 0; i < 10; i++) stage.after(i * 0.12, () => { const g = onGround(stage, this.at3.x + (Math.random() - 0.5) * 16, this.at3.z + (Math.random() - 0.5) * 16); stage.fx.segs.bolt(g.clone().setY(g.y + 50), g, VOLT, 0.3, 0.12); stage.fx.sfx.at(g).thunder(); });
    stage.fx.shock(this.at3, VOLT, 14, 0.8, 0.6);
  }

  dispose() { super.dispose(); this.stage.world.setMood('#000', 0); }

  protected rest() { return this.nightmare ? [1.7, 1.3, 1][this.phase - 1] : this.phase > 1 ? 2.2 : 3; }

  protected plan(): string[] {
    const pick = <T,>(l: T[]) => l[Math.floor(Math.random() * l.length)];
    if (this.landed) return this.nightmare ? pick([['breath', 'orbs'], ['beat', 'orbs', 'beat'], ['breath', 'beat']]) : pick([['breath'], ['orbs'], ['beat']]);
    if (!this.nightmare) return pick(this.phase === 1 ? [['orbs'], ['swoop'], ['breath']] : [['swoop', 'orbs'], ['tempest'], ['breath'], ['beat', 'swoop']]);
    if (this.phase === 1) return pick([['orbs', 'swoop'], ['breath', 'swoop'], ['orbs', 'beat', 'swoop']]);
    if (this.phase === 2) return pick([['tempest', 'swoop', 'orbs'], ['swoop', 'swoop', 'breath'], ['beat', 'orbs', 'breath']]);
    return pick([['swoop', 'swoop', 'swoop'], ['tempest', 'breath', 'swoop', 'orbs'], ['orbs', 'beat', 'breath', 'swoop']]);
  }

  // --- flying

  /** Steer toward a point in the air. */
  private fly(to: THREE.Vector3, speed: number, dt: number, turn = 2) {
    this.v.subVectors(to, this.at3);
    const d = this.v.length();
    this.v.multiplyScalar(Math.min(speed, d * 1.6) / (d || 1));
    this.vel.lerp(this.v, Math.min(1, dt * turn));
    this.glide(dt);
  }

  private glide(dt: number) {
    this.at3.addScaledVector(this.vel, dt);
    const r = Math.hypot(this.at3.x, this.at3.z), lim = PLAY_RADIUS + 20;
    if (r > lim) { this.at3.x *= lim / r; this.at3.z *= lim / r; }
    this.at3.y = Math.max(this.at3.y, this.stage.ground(this.at3.x, this.at3.z) + 2.6);
    this.flapping += ((this.vel.y < -4 ? 0.15 : 1) - this.flapping) * Math.min(1, dt * 3);
  }

  /** Turn the body toward a heading, leaning into the turn. */
  private head(x: number, z: number, dt: number, rate = 2.4) {
    let diff = Math.atan2(x, z) - this.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const step = THREE.MathUtils.clamp(diff, -rate * dt, rate * dt);
    this.yaw += step;
    this.bank += (THREE.MathUtils.clamp(-step / (dt || 1) * 0.35, -0.7, 0.7) - this.bank) * Math.min(1, dt * 3);
  }

  protected roam(dt: number) {
    const f = this.stage.head;
    this.gape *= 1 - Math.min(1, dt * 4);
    if (this.grounded > 0) { this.crawl(dt); return; }
    if (this.landed) this.takeOff();
    const a = Math.atan2(this.at3.z - f.z, this.at3.x - f.x) + this.round * 0.75;
    // follows the player's height too: fly up and it is still above you
    this.aim.set(f.x + Math.cos(a) * 25, f.y + 11 + Math.sin(this.time * 0.6) * 4, f.z + Math.sin(a) * 25);
    this.fly(this.aim, 14 + this.phase * 2, dt);
    this.head(this.vel.x, this.vel.z, dt);
    this.pitch += (-this.vel.y * 0.035 - this.pitch) * Math.min(1, dt * 2);
  }

  /** On foot: drags itself round to face the player, and toward them. */
  private crawl(dt: number) {
    this.grounded -= dt;
    this.drop(dt);
    const f = this.stage.feet, dx = f.x - this.at3.x, dz = f.z - this.at3.z, d = Math.hypot(dx, dz);
    this.head(dx, dz, dt, 1.4);
    this.bank *= 0.9; this.pitch *= 0.9;
    if (d > 13) { this.at3.x += (dx / d) * 3.4 * dt; this.at3.z += (dz / d) * 3.4 * dt; this.flap += dt * 3; if (Math.floor(this.time * 1.6) !== Math.floor((this.time - dt) * 1.6)) { this.stage.fx.dust(this.at3, 2); this.stage.fx.sfx.at(this.at3).thud(1.5); } }
    if ((this.tock = (this.tock + 1) % 12) === 0) this.stage.physics.smash(this.at3, 3, this.forward(), 5);
  }
  private tock = 0;

  /** Fall until there is ground. */
  private drop(dt: number) {
    const y = this.stage.ground(this.at3.x, this.at3.z) + 2.55;
    if (!this.landed) {
      this.fall += 26 * dt;
      this.at3.y -= this.fall * dt;
      this.at3.addScaledVector(this.vel.setY(0), dt);
      this.vel.multiplyScalar(Math.max(0, 1 - dt));
      if (this.at3.y <= y) {
        this.landed = true;
        this.at3.y = y;
        const g = onGround(this.stage, this.at3.x, this.at3.z);
        this.stage.blast(g, { radius: 7, strength: 12, breakRadius: 3, maxBreak: 16, fx: 0, crater: 3.5, depth: 0.8, trees: 8, hurtPlayer: 12 });
        for (let i = 0; i < 14; i++) this.stage.fx.dust(g.clone().add(this.v.set((Math.random() - 0.5) * 12, 0.3, (Math.random() - 0.5) * 12)), 3);
        this.stage.fx.sfx.at(g).boom(3); this.stage.shake(g, 6);
      }
    } else this.at3.y += (y - this.at3.y) * Math.min(1, dt * 8);
  }

  private takeOff() {
    this.landed = false; this.fall = 0;
    this.vel.set(0, 12, 0);
    this.stage.fx.sfx.at(this.at3).whoosh();
    for (let i = 0; i < 8; i++) this.stage.fx.dust(onGround(this.stage, this.at3.x + (Math.random() - 0.5) * 10, this.at3.z + (Math.random() - 0.5) * 10), 3);
  }

  protected reel(dt: number) {
    this.grounded = Math.max(this.grounded, 0.6);
    this.drop(dt);
    this.gape += (0.4 - this.gape) * Math.min(1, dt * 4);
    this.bank += ((this.landed ? 0.18 : 0.8) - this.bank) * Math.min(1, dt * 4);
    this.pitch += ((this.landed ? 0.12 : 0.6) - this.pitch) * Math.min(1, dt * 4);
    this.gaze.y = -0.5;
    this.flapping *= 1 - Math.min(1, dt * 3);
  }

  /** Keep station in front of the player while doing something else. */
  private hover(dt: number, far = 19, high = 8) {
    if (this.landed) { this.drop(dt); const f = this.stage.feet; this.head(f.x - this.at3.x, f.z - this.at3.z, dt, 2.5); this.bank *= 0.9; this.pitch *= 0.9; return; }
    const f = this.stage.head;
    this.v.subVectors(this.at3, f).setY(0).normalize();
    this.aim.set(f.x + this.v.x * far, f.y + high, f.z + this.v.z * far);
    this.fly(this.aim, 18, dt, 3);
    this.head(f.x - this.at3.x, f.z - this.at3.z, dt, 4);
    this.pitch += (-0.25 - this.pitch) * Math.min(1, dt * 3);
    this.flapping = 1.2;
  }

  protected readonly moves: Record<string, Move> = {
    /** After a long string of attacks it comes down to breathe. */
    winded: (t, dt) => {
      if (this.at(0)) { this.grounded = Math.max(this.grounded, 4); }
      this.grounded = Math.max(this.grounded, 0.5);
      if (!this.landed) { this.fall = Math.min(this.fall, 9); }
      this.drop(dt);
      this.bank *= 0.95; this.pitch *= 0.95;
      this.gaze.y += (-0.35 - this.gaze.y) * Math.min(1, dt * 3);
      this.gape = 0.35 + Math.sin(t * 4) * 0.12;
      return this.landed && t > (this.nightmare ? 3.6 : 4.6);
    },

    arrive: (t, dt) => {
      const f = this.stage.head;
      this.fly(this.aim.set(f.x + 6, f.y + 15, f.z - 24), 24, dt, 1.6);
      this.head(f.x - this.at3.x, f.z - this.at3.z, dt, 3);
      this.gape = t > 1.4 ? 1 : 0;
      if (this.at(1.5)) { this.stage.fx.sfx.at(this.at3).roar(); this.stage.fx.sfx.at(this.at3).thunder(); const g = this.at3.clone(); this.stage.fx.segs.bolt(g.clone().setY(g.y + 60), g, VOLT, 0.4, 0.1); }
      return t > 2.6;
    },

    /** Balls of lightning that bend after you. */
    orbs: (t, dt) => {
      const stage = this.stage, n = this.nightmare ? 3 + this.phase : 3;
      if (this.at(0)) { let b = 0.9; this.beats = Array.from({ length: n }, () => { const x = b; b += this.nightmare ? 0.32 + Math.random() * 0.5 : 0.6; return x; }); stage.fx.sfx.at(this.at3).warn(); }
      this.hover(dt);
      this.gape += ((t > 0.5 ? 1 : 0.2) - this.gape) * Math.min(1, dt * 8);
      for (const b of this.beats) if (this.at(b)) {
        const from = this.mouth();
        this.horde.shots.fire(from, stage.head.clone().add(this.v.set((Math.random() - 0.5) * 8, 2, (Math.random() - 0.5) * 8)), 15, { damage: 15, blast: 2.8, size: 0.42, color: '#c8b0ff', homing: 1.5, by: this, back: 130 });
        for (let i = 0; i < 3; i++) stage.fx.segs.bolt(from, from.clone().add(this.v.randomDirection().multiplyScalar(2)), VOLT, 0.2, 0.02);
        stage.fx.sfx.at(from).zap();
      }
      return t > this.beats[n - 1] + 0.6;
    },

    /** Straight through where you are, claws first. */
    swoop: (t, dt) => {
      const stage = this.stage, up = this.nightmare ? 1.0 : 1.35;
      if (this.landed && this.at(0)) { if (this.grounded > 2) return true; this.takeOff(); }
      if (t < up) {
        if (this.at(0)) { stage.fx.sfx.at(this.at3).roar(); this.grounded = 0; }
        this.hover(dt, 30, 13);
        this.gape = 0.8;
        this.strikeIn = Infinity;
        // where it is about to go
        const a = this.at3, b = stage.head;
        for (let i = 0; i < 8; i++) if ((i + Math.floor(t * 14)) % 2) stage.fx.segs.line(this.v.lerpVectors(a, b, 0.15 + i * 0.1).clone(), this.w.lerpVectors(a, b, 0.2 + i * 0.1).clone(), 0.05, VOLT);
        return false;
      }
      if (this.at(up)) {
        this.from.copy(this.at3);
        this.aim.copy(stage.head).y += 3.6; // over the player's head, claws down
        this.vel.subVectors(this.aim, this.from).setLength(this.nightmare ? 40 : 32);
        stage.fx.sfx.at(this.at3).whoosh(); stage.fx.sfx.at(this.at3).meteorFall(0.8);
      }
      const reach = this.from.distanceTo(this.aim), speed = this.nightmare ? 40 : 32, hit = up + reach / speed;
      this.strikeIn = hit - t; this.strikeReach = 14;
      this.head(this.vel.x, this.vel.z, dt, 8);
      this.pitch += (-this.vel.y * 0.02 - this.pitch) * Math.min(1, dt * 8);
      if (t < hit) this.at3.addScaledVector(this.vel, dt);
      else {
        this.vel.y += 34 * dt;
        this.at3.addScaledVector(this.vel, dt);
        this.strikeIn = Infinity;
      }
      this.at3.y = Math.max(this.at3.y, stage.ground(this.at3.x, this.at3.z) + 2.2);
      this.flapping = 0.1;
      if (this.at(hit)) {
        if (this.at3.distanceTo(stage.head) < 5.2) stage.onHurt(36, this.at3);
        stage.fx.sfx.at(this.at3).boom(1.6);
      }
      if ((this.tock = (this.tock + 1) % 4) === 0) {
        if (stage.physics.smash(this.at3, 4, this.v.copy(this.vel).normalize(), 12) > 2) stage.fx.sfx.at(this.at3).crack();
        for (const s of [-1, 1]) this.contrail(s);
        const g = onGround(stage, this.at3.x, this.at3.z);
        if (this.at3.y - g.y < 7) stage.fx.dust(g, 2.4);
        stage.nature.gust(this.vel, 12);
      }
      return t > hit + 0.9;
    },

    /** One long stroke of lightning, dragged across the ground. */
    breath: (t, dt) => {
      const stage = this.stage, charge = 1.1, sweep = this.nightmare ? 1.7 : 2.3;
      this.hover(dt, 21, 10);
      if (this.at(0)) { this.from.copy(stage.feet); this.round = Math.random() < 0.5 ? 1 : -1; stage.fx.sfx.at(this.at3).growl(charge); }
      if (t < charge) this.from.lerp(stage.feet, Math.min(1, dt * 3));
      const mouth = this.mouth(), dx = this.from.x - this.at3.x, dz = this.from.z - this.at3.z, d = Math.hypot(dx, dz) || 1;
      // if the player is in the air the stroke is drawn at their height instead
      const high = Math.max(0, stage.feet.y - stage.ground(stage.feet.x, stage.feet.z) - 1.5);
      const at = (k: number) => { const o = (k * 2 - 1) * 14 * this.round, g = onGround(stage, this.from.x - (dz / d) * o, this.from.z + (dx / d) * o); g.y += high; return g; };
      if (t < charge) {
        this.gape += (1 - this.gape) * Math.min(1, dt * 6);
        if (Math.random() < dt * 40) stage.fx.segs.bolt(mouth, mouth.clone().add(this.v.randomDirection().multiplyScalar(1.8)), VOLT, 0.12, 0.02);
        for (let i = 0; i < 12; i += 2) { const a = at(i / 12), b = at((i + 1) / 12); a.y += 0.12; b.y += 0.12; stage.fx.segs.line(a, b, 0.05, VOLT); }
        return false;
      }
      const k = (t - charge) / sweep;
      this.strikeIn = charge + sweep / 2 - t; this.strikeReach = 40;
      if (k >= 1) { this.strikeIn = Infinity; this.gape *= 0.9; return t > charge + sweep + 0.3; }
      const end = at(k);
      this.gaze.subVectors(end, this.bones[HEAD].p).normalize();
      stage.fx.segs.line(mouth, end, 0.12, WHITE);
      stage.fx.segs.line(mouth, end, 0.34 + 0.08 * Math.sin(t * 80), DEEP);
      if (Math.random() < dt * 40) stage.fx.segs.bolt(mouth, end, VOLT, 0.1, 0.05);
      this.burnAlong(mouth, end, 0.7, 25);
      stage.fx.sparks(end, VOLT, 5, 8);
      if (Math.floor(t * 9) !== Math.floor((t - dt) * 9)) {
        stage.fx.sfx.at(end).sear();
        stage.terrain.burn(end, 1.5, 0.8);
        stage.physics.throwing = false;
        stage.physics.explode(end, 2.6, 7, { breakRadius: 1, maxBreak: 3 });
        stage.physics.throwing = true;
      }
      return false;
    },

    /** Two great wingbeats. The air itself hits you. */
    beat: (t, dt) => {
      const stage = this.stage;
      this.hover(dt, 17, this.landed ? 0 : 6);
      for (const b of this.nightmare ? [0.7, 1.2, 1.9] : [0.9, 1.7]) {
        if (t > b - 0.4 && t < b) this.flapping = 2.2;
        if (!this.at(b)) continue;
        const g = onGround(stage, this.at3.x, this.at3.z);
        this.horde.shots.roll(g, 18, 46, 17, '#c8c0ff', this);
        stage.fx.sfx.at(g).whoosh(); stage.fx.sfx.at(g).boom(1.4);
        this.v.subVectors(stage.head, this.at3).normalize();
        stage.nature.gust(this.v, 16);
        const from = this.at3.clone().addScaledVector(this.v, 3);
        this.horde.shots.fire(from, stage.head, 24, { damage: 12, blast: 2.6, size: 0.6, color: '#dcd8ff', by: this });
        for (let i = 0; i < 24; i++) stage.fx.smoke.emit(from, this.w.randomDirection().multiplyScalar(5).addScaledVector(this.v, 16 + Math.random() * 8), WHITE, 0.8, { size: 0.8, grow: 2, alpha: 0.14, drag: 1 });
      }
      return t > (this.nightmare ? 2.4 : 2.3);
    },

    /** It climbs, and the storm does the rest: marked ground, then lightning. */
    tempest: (t, dt) => {
      const stage = this.stage, n = this.nightmare ? 10 : 6;
      if (this.landed) this.drop(dt); else { const f = stage.head; this.fly(this.aim.set(f.x, f.y + 24, f.z - 12), 20, dt); this.head(f.x - this.at3.x, f.z - this.at3.z, dt, 3); }
      this.gape = 1;
      if (this.at(0)) { stage.fx.sfx.at(this.at3).roar(); this.say('The sky opens', '#c8b4ff'); }
      for (let i = 0; i < n; i++) if (this.at(0.5 + i * 0.27)) {
        const f = stage.feet, a = Math.random() * 6.28, r = i % 3 === 0 ? 0 : 3 + Math.random() * 8;
        const g = onGround(stage, f.x + Math.cos(a) * r, f.z + Math.sin(a) * r);
        this.horde.telegraph(g, 3.6, 1.05, '#c8b0ff');
        stage.after(1.05, () => {
          if (!this.alive) return;
          stage.fx.segs.bolt(g.clone().setY(g.y + 60), g, VOLT, 0.3, 0.16);
          stage.blast(g, { radius: 3.7, strength: 8, breakRadius: 1.4, maxBreak: 5, hurtPlayer: 24, fx: 0.9, color: VOLT, smoke: false, burn: 1.6 });
          stage.fx.sfx.at(g).thunder();
        });
      }
      return t > 0.5 + n * 0.27 + 0.5;
    },
  };

  private contrail(s: number) {
    const tip = this.bones[s < 0 ? WING + 1 : WING + 3];
    const p = this.v.set(s * 2, 0, 0).multiplyScalar(this.scale).applyQuaternion(tip.q).add(tip.p).clone();
    this.stage.fx.smoke.emit(p, this.w.set(0, 0, 0), WHITE, 0.7, { size: 0.5, grow: 1.6, alpha: 0.3 });
  }

  private mouth() { return this.bones[HEAD].p.clone().addScaledVector(this.gaze, this.scale * 0.9); }

  // --- the skeleton

  protected pose(dt: number) {
    const s = this.scale, f = this.stage.head;
    this.root.copy(this.at3);
    this.lift = 0;
    this.knock.set(0, 0, 0);
    // the head keeps its eyes on the player
    if (this.stun <= 0 && this.move !== 'breath' && this.move !== 'winded') { this.v.subVectors(f, this.bones[HEAD].p).normalize(); this.gaze.lerp(this.v, Math.min(1, dt * 5)).normalize(); } else this.gaze.normalize();
    const body = this.bones[0];
    this.q1.setFromEuler(new THREE.Euler(this.pitch, this.yaw, this.bank, 'YXZ'));
    body.q.copy(this.q1);
    this.flap += dt * (this.landed ? 0 : 5.2) * Math.max(0.4, this.flapping);
    body.p.copy(this.at3);
    if (!this.landed) body.p.y += -Math.sin(this.flap) * 0.35 * this.flapping;
    flesh({ bones: this.bones, tail: this.tail, at: this.at3, pitch: this.pitch, flap: this.flap, flapping: this.flapping, gape: this.gape, gaze: this.gaze, folded: this.folded, scale: s, time: this.time }, this.landed,
      this.move === 'swoop' ? -0.7 : this.landed ? Math.sin(this.time * 5) * 0.12 * (this.stun > 0 ? 0 : 1) : 1.0, (x, z) => this.stage.ground(x, z));
    this.folded += ((this.landed ? 1 : 0) - this.folded) * Math.min(1, dt * 3);
    super.pose(dt);
  }
  private folded = 0;

  protected centre(out: THREE.Vector3) { out.copy(this.at3); }
  protected barSpot(out: THREE.Vector3) { out.copy(this.at3).y += 6.5; }
}
Horde.makers.dragon = (h, x, z, hp) => new StormDragon(h, x, z, hp);
