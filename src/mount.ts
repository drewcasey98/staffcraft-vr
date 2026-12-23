import * as THREE from 'three';
import type { Stage } from './stage';
import type { Aim } from './spells';
import type { Locomotion } from './locomotion';
import { BONES, HEAD, TAIL_BONES, dragonParts, flesh, type Rig } from './dragon';

/**
 * A dragon of your own. Beat the Storm Dragon and it answers when you call:
 * it comes out of the sky, passes under you and takes you up on its back.
 * It flies where you look. Your hands are free to cast from up there, and a
 * closed fist (or a grip) has it breathe lightning where you point.
 */
const SCALE = 1.7, SEAT = 0.42; // size of the body, and how far down it the rider sits
const CRUISE = 15, FAST = 23, SLOW = 1.5; // m/s
const BREATH = 4.5; // seconds of breath it can hold
const VOLT = new THREE.Color('#b8a0ff'), WHITE = new THREE.Color('#f4eeff'), DEEP = new THREE.Color('#5a3fd8');

const KEY = 'staffcraft.dragon';

export class Mount {
  state: 'away' | 'coming' | 'ridden' | 'leaving' | 'passing' | 'resting' | 'rising' = 'away';
  /** It answers to this player. */
  tamed = false;
  onMounted: () => void = () => {};
  /** How much breath it has, 0 to 1. */
  breath = 1;
  /** How fast it is going, for whoever wants to know. */
  speed = 0;
  private body: ReturnType<Stage['physics']['puppet']> | null = null;
  private parts = dragonParts();
  private turns: (THREE.Quaternion | null)[];
  private rig: Rig;
  private at = new THREE.Vector3(0, -80, 0);
  private from = new THREE.Vector3();
  private dir = new THREE.Vector3(0, 0, -1);
  private vel = new THREE.Vector3();
  private yaw = 0;
  private bank = 0;
  private t = 0;
  private beat = 0;
  private smashT = 0;
  private ramT = 0;
  private breathT = 0;
  private burning = false;
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private e = new THREE.Euler();

  constructor(private stage: Stage, private legs: Locomotion) {
    this.turns = this.parts.map((p) => (p.rot ? new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.rot)) : null));
    this.rig = {
      bones: Array.from({ length: BONES }, () => ({ p: new THREE.Vector3(0, -80, 0), q: new THREE.Quaternion() })), tail: Array.from({ length: TAIL_BONES }, () => new THREE.Vector3(0, -80, 0)),
      at: this.at, pitch: 0, flap: 0, flapping: 1, gape: 0, gaze: new THREE.Vector3(0, 0, 1), folded: 0, scale: SCALE, time: 0, low: true,
    };
    try { this.tamed = localStorage.getItem(KEY) === '1'; } catch { /* private browsing */ }
  }

  get riding() { return this.state === 'ridden' || this.state === 'rising'; }
  get resting() { return this.state === 'resting'; }

  // ---------------------------------------------------------------- at home

  /** It has carried the player up and out of its lair. */
  onOut: () => void = () => {};
  /** It has woken, or been stroked. */
  onStir: (what: 'wake' | 'stroke') => void = () => {};
  private awake = 0;
  private roused = false;
  private stroked = 0;
  private bed = new THREE.Vector3();
  private bedYaw = 0;
  private over = 0;
  /** Asleep here, curled up in its nest. */
  rest(at: THREE.Vector3, yaw: number) {
    this.wake();
    this.state = 'resting';
    this.bed.copy(at); this.bedYaw = this.yaw = yaw;
    this.at.copy(at).setY(at.y + 1.5);
    this.dir.set(Math.sin(yaw), 0, Math.cos(yaw)); this.vel.set(0, 0, 0);
    this.awake = this.stroked = this.t = this.bank = this.back = 0; this.roused = false;
    this.rig.gaze.set(Math.sin(yaw + 1), -0.3, Math.cos(yaw + 1)).normalize();
    this.pose = false;
  }
  private pose = false;
  private open() { this.parts.forEach((d, i) => { if (this.body) this.body.list[i].size.y = d.size[1] * SCALE; }); }

  /** At home: it hears you come, looks at you, and likes to have its head stroked. `hands` are the player's. */
  attend(realDt: number, hands: (THREE.Vector3 | null)[]) {
    const s = this.stage, far = Math.hypot(s.head.x - this.bed.x, s.head.z - this.bed.z);
    if (!this.roused && far < 11.5) { this.roused = true; this.t = 0; s.fx.sfx.at(this.head).growl(2.2); this.onStir('wake'); }
    this.awake += ((this.roused ? 1 : 0) - this.awake) * Math.min(1, realDt * 0.9);
    let near = false;
    for (const h of hands) if (h && (h.distanceTo(this.head) < 1.7 || h.distanceTo(this.rig.bones[HEAD - 1].p) < 1)) near = true;
    const was = this.stroked;
    this.stroked = THREE.MathUtils.clamp(this.stroked + (near && this.awake > 0.5 ? realDt * 1.4 : -realDt * 0.6), 0, 1);
    if (was < 0.5 && this.stroked >= 0.5) { s.fx.sfx.at(this.head).growl(3); this.onStir('stroke'); }
    if (near && this.awake > 0.5) {
      if (Math.random() < realDt * 14) s.fx.sparks(this.head, VOLT, 1, 1.5);
      if (Math.random() < realDt * 9) s.onHaptic(0.12, 50);
    }
  }

  /** Close enough to climb on. */
  get reachable() { return this.state === 'resting' && this.awake > 0.35 && Math.hypot(this.stage.head.x - this.bed.x, this.stage.head.z - this.bed.z) < 12; }

  /** Takes the player on its back, and goes up through the roof. */
  board() {
    if (!this.reachable) return false;
    this.open();
    this.state = 'rising'; this.t = 0; this.over = this.bed.y;
    this.speed = 0;
    this.stage.fx.sfx.at(this.at).roar(); this.stage.onHaptic(0.8, 200);
    return true;
  }
  private ascend(realDt: number) {
    const f = this.stage.feet, up = f.y - this.over, t = this.t, k = THREE.MathUtils.clamp((t - 1.1) / 1.4, 0, 1);
    const turn = this.bedYaw + Math.max(0, t - 1.4) * 0.75;
    this.dir.lerp(this.w.set(Math.sin(turn), 0.25 * k, Math.cos(turn)), Math.min(1, realDt * 3)).normalize();
    const vy = t < 1.1 ? (2.3 - up) * 2.2 : 0.8 + 9.2 * k;
    this.vel.set((this.bed.x - f.x) * 2.4, vy, (this.bed.z - 0.5 - f.z) * 2.4).clampLength(0, 11);
    this.legs.carry(this.vel, 6, 0);
    if (up > 29) { this.state = 'ridden'; this.t = 1; this.onOut(); }
  }
  /** Straight onto its back, up in the air, going this way. */
  seat(look: THREE.Vector3) {
    this.wake();
    this.state = 'ridden'; this.t = 1; this.speed = CRUISE;
    this.dir.copy(look).normalize(); this.vel.copy(this.dir).multiplyScalar(CRUISE);
    this.yaw = Math.atan2(this.dir.x, this.dir.z);
    this.at.copy(this.stage.feet);
    for (const b of this.rig.tail) b.copy(this.at).addScaledVector(this.dir, -3);
  }

  /** The body as it lies: on its belly, wings in, the neck round one side and the tail round the other. */
  private back = 0;
  private lie(realDt: number) {
    const rig = this.rig, s = this.stage, a = this.awake, e = a * a * (3 - 2 * a), breath = Math.sin(rig.time * (0.9 + 0.5 * a));
    this.at.copy(this.bed); this.at.y += 1.02 + 0.45 * e + 0.05 * breath;
    // never nose to nose: it draws back as you come on
    const gap = Math.hypot(this.head.x - s.head.x, this.head.z - s.head.z);
    this.back = THREE.MathUtils.clamp(this.back + THREE.MathUtils.clamp(1.95 - gap, -1, 1) * realDt * 2.5, 0, 3);
    const off = Math.max(0.01, Math.hypot(s.head.x - this.bed.x, s.head.z - this.bed.z));
    this.at.x -= (s.head.x - this.bed.x) / off * this.back * e; this.at.z -= (s.head.z - this.bed.z) / off * this.back * e;
    rig.pitch = -0.04 * e; rig.flapping = 0; rig.folded = 1; rig.gape = 0.05 + 0.05 * Math.max(0, breath) * (1 - a) + 0.12 * this.stroked;
    // (it holds its head up to look at you across the lair, and down to where a hand can reach when you stand by it)
    const by = 1 - THREE.MathUtils.smoothstep(Math.hypot(s.head.x - this.bed.x, s.head.z - this.bed.z), 6.5, 10);
    rig.neck = 0.05 + (0.62 - 0.36 * by) * e - 0.12 * this.stroked;
    const side = this.bedYaw + 1.25;
    const to = this.v.set(Math.sin(side), -0.34, Math.cos(side)).normalize();
    if (a > 0.01) { this.w.subVectors(s.head, rig.bones[HEAD].p).normalize(); this.w.y -= 0.12 + 0.2 * this.stroked; to.lerp(this.w, e).normalize(); }
    if (this.pose) rig.gaze.lerp(to, Math.min(1, realDt * 2.2)).normalize(); else rig.gaze.copy(to);
    // its eyes are shut while it sleeps
    this.parts.forEach((d, i) => { if ((d.glow ?? 0) >= 2) this.body!.list[i].size.y = d.size[1] * SCALE * (0.06 + 0.94 * Math.min(1, a * 1.6)); });
    // the tail lies round the nest
    for (let i = 0; i < TAIL_BONES; i++) { const q = this.bedYaw + Math.PI - 0.1 - (i + 1) * 0.36, r = 2.5 + 0.12 * i; rig.tail[i].set(this.bed.x + Math.sin(q) * r, this.bed.y + 0.85 - 0.03 * i + (i === TAIL_BONES - 1 ? 0.25 * a * Math.sin(rig.time * 1.3) : 0), this.bed.z + Math.cos(q) * r); }
    this.pose = true;
    const body = rig.bones[0];
    body.q.setFromEuler(this.e.set(rig.pitch, this.bedYaw, 0.05 * Math.sin(rig.time * 0.5), 'YXZ'));
    body.p.copy(this.at);
  }

  /** The Storm Dragon is beaten. True the first time. */
  tame() {
    if (this.tamed) return false;
    this.tamed = true;
    try { localStorage.setItem(KEY, '1'); } catch { /* private browsing */ }
    return true;
  }

  private course: ((t: number, out: THREE.Vector3) => boolean) | null = null;
  /** Nobody's dragon, only going by: `course` says where it is after so many seconds, until it returns false. */
  pass(course: (t: number, out: THREE.Vector3) => boolean) {
    if (this.state !== 'away') return;
    this.wake();
    this.course = course;
    course(0, this.at); course(0.1, this.v); this.dir.subVectors(this.v, this.at).normalize();
    for (const b of this.rig.tail) b.copy(this.at);
    this.state = 'passing';
    this.t = 0;
  }

  private wake() {
    const s = this.stage;
    if (!this.body) {
      this.body = s.physics.puppet(this.parts.map((p) => ({ size: new THREE.Vector3(...p.size).multiplyScalar(SCALE), tile: p.tile, tint: new THREE.Color(p.tint ?? '#ffffff').multiplyScalar(p.bright ?? 1), glow: p.glow, shape: p.shape })));
    }
  }

  /** Calls it, or sends it away. */
  call() {
    if (this.state === 'resting') return this.board();
    if (this.state === 'rising') return false;
    if (this.state === 'ridden') { this.dismiss(); return true; }
    if (!this.tamed || this.state === 'coming' || this.state === 'passing' || !this.legs.rideable || this.legs.heavy) return false;
    const s = this.stage, look = this.v.set(0, 0, -1).applyQuaternion(s.look).setY(0).normalize();
    this.wake();
    // it comes from ahead and to one side, so that you see it come
    this.from.copy(s.feet).addScaledVector(look, 42).add(this.w.set(-look.z, 0, look.x).multiplyScalar(26)).setY(s.feet.y + 24);
    this.at.copy(this.from);
    for (const b of this.rig.tail) b.copy(this.at);
    this.dir.copy(look);
    this.state = 'coming';
    this.t = 0;
    s.fx.sfx.at(this.at).roar();
    return true;
  }

  /** It lets you off where you are, and goes. */
  dismiss() {
    if (this.state !== 'ridden' && this.state !== 'coming') return;
    this.state = 'leaving';
    this.t = 0;
    this.burning = false;
    this.stage.fx.sfx.at(this.at).whoosh();
  }

  /** Gone at once (a new battle, or the real room). */
  reset() { if (this.state === 'resting') this.open(); this.state = 'away'; this.body?.hide(); this.burning = false; }

  /**
   * Before the player moves. `look` is where they are looking, `stick` how hard they
   * push on or pull back (-1 to 1), `slow` holds it back to hang in the air.
   */
  fly(realDt: number, look: THREE.Vector3, stick: number, slow: boolean) {
    if (this.state === 'away' || realDt <= 0) return;
    const s = this.stage, f = s.feet;
    this.t += realDt;
    if (this.state === 'resting') return;
    if (this.state === 'rising') { this.ascend(realDt); return; }
    if (this.state === 'coming') {
      // a long curve down and in underneath
      const k = Math.min(1, this.t / 2.5), e = k * k * (3 - 2 * k);
      const to = this.w.copy(f).setY(f.y - 0.6), was = this.v.copy(this.at).clone();
      this.at.lerpVectors(this.from, to, e);
      this.at.y += Math.sin(e * Math.PI) * -4 * (1 - k) + (1 - e) * 0;
      this.at.y = Math.max(this.at.y, s.ground(this.at.x, this.at.z) + (k < 0.86 ? 3 : 0.4));
      this.vel.subVectors(this.at, was).divideScalar(realDt);
      if (this.vel.lengthSq() > 1) this.dir.lerp(this.v.copy(this.vel).normalize(), Math.min(1, realDt * 6)).normalize();
      if (k >= 1) {
        this.state = 'ridden'; this.t = 0;
        this.dir.copy(look).setY(0.35).normalize();
        this.vel.set(this.dir.x * 6, 8, this.dir.z * 6);
        s.fx.dust(f, 3); s.fx.sfx.whoosh(); s.onHaptic(0.9, 200);
        this.onMounted();
      }
      return;
    }
    if (this.state === 'passing') {
      const was = this.v.copy(this.at).clone(), on = this.course!(this.t, this.at);
      this.vel.subVectors(this.at, was).divideScalar(realDt);
      if (this.vel.lengthSq() > 1) this.dir.lerp(this.v.copy(this.vel).normalize(), Math.min(1, realDt * 6)).normalize();
      if (!on) this.reset();
      return;
    }
    if (this.state === 'leaving') {
      this.dir.lerp(this.v.set(this.dir.x, 0.55, this.dir.z).normalize(), Math.min(1, realDt * 1.5)).normalize();
      this.vel.lerp(this.v.copy(this.dir).multiplyScalar(26), Math.min(1, realDt * 1.4));
      this.at.addScaledVector(this.vel, realDt);
      if (this.t > 5) this.reset();
      return;
    }
    // it turns after your eyes, like something with weight
    const want = this.v.copy(look); want.y = THREE.MathUtils.clamp(want.y * 1.15, -0.72, 0.72); want.normalize();
    this.dir.lerp(want, 1 - Math.exp(-realDt * 2.1)).normalize();
    const speed = slow || stick < -0.4 ? SLOW : stick > 0.4 ? FAST : CRUISE;
    this.speed += (speed - this.speed) * Math.min(1, realDt * 1.5);
    this.vel.copy(this.dir).multiplyScalar(this.speed);
    const high = f.y - s.ground(f.x, f.z);
    if (high < 3.4) this.vel.y = Math.max(this.vel.y, (3.4 - high) * 3);
    if (this.t < 0.9) this.vel.y = Math.max(this.vel.y, 7 * (1 - this.t));
    if (!this.legs.carry(this.vel, 3.2, this.legs.limit === null ? 0 : 0.35)) this.dismiss();
  }

  /** After the player has moved: puts the dragon under them, and lets it breathe. */
  update(realDt: number, dt: number, breathe: Aim | null) {
    if (this.state === 'away' || !this.body) return;
    const s = this.stage, fx = s.fx, rig = this.rig, f = s.feet;
    rig.time += realDt;
    if (this.state === 'resting') this.lie(realDt);
    else {
      rig.neck = undefined; // (the shaft over its lair is no place to spread both wings)
      rig.folded += THREE.MathUtils.clamp((this.state === 'rising' ? (this.t < 1.2 ? 0.25 : 0.72) : 0) - rig.folded, -realDt * 1.6, realDt * 1.6);
      if (this.riding) {
        const flat = this.v.copy(this.dir).setY(0).normalize();
        this.at.copy(f).addScaledVector(flat, -0.3 * SCALE).setY(f.y - SEAT);
      }
      // heading, lean and wingbeat
      const yaw = Math.atan2(this.dir.x, this.dir.z);
      let turn = yaw - this.yaw; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      this.yaw = yaw;
      const free = !this.riding;
      this.bank += (THREE.MathUtils.clamp(-turn / Math.max(realDt, 0.004) * (free ? 0.35 : 0.22), -0.6, 0.6) - this.bank) * Math.min(1, realDt * 3);
      const pitch = -Math.asin(THREE.MathUtils.clamp(this.dir.y, -1, 1)) * (free ? 0.8 : 0.5);
      rig.pitch += (pitch - rig.pitch) * Math.min(1, realDt * 4);
      const climb = this.vel.y > 1 || this.vel.length() < 6;
      rig.flapping += ((this.vel.y < -4 ? 0.2 : climb ? 1.15 : 0.6) - rig.flapping) * Math.min(1, realDt * 2);
      const was = Math.floor(rig.flap / 6.283);
      rig.flap += realDt * 5 * Math.max(0.5, rig.flapping);
      if (Math.floor(rig.flap / 6.283) !== was && rig.flapping > 0.5) fx.sfx.at(this.at).whoosh();
      const body = rig.bones[0];
      body.q.setFromEuler(this.e.set(rig.pitch, this.yaw, this.bank, 'YXZ'));
      body.p.copy(this.at);
      if (free) body.p.y -= Math.sin(rig.flap) * 0.3 * rig.flapping;
    }

    // --- its breath
    this.burning = false;
    const mouth = this.w.copy(rig.gaze).multiplyScalar(SCALE * 0.95).add(rig.bones[HEAD].p).clone();
    if (breathe && this.state === 'ridden' && this.breath > 0.02 && dt > 0) {
      const hit = s.physics.raycast(breathe.origin, breathe.dir, 90), far = hit?.point ?? breathe.origin.clone().addScaledVector(breathe.dir, 90);
      // something alive close to the line pulls it in
      let best = 4;
      for (const t of s.targets) if (t.alive) { const along = this.v.subVectors(t.pos, breathe.origin).dot(breathe.dir); if (along < 4 || along > 95) continue; const off = this.v.addScaledVector(breathe.dir, -along).length() - t.radius - along * 0.03; if (off < best) { best = off; if (off < 0.6) far.copy(t.pos); } }
      this.burning = true;
      this.breath = Math.max(0, this.breath - dt / BREATH);
      rig.gaze.lerp(this.v.subVectors(far, rig.bones[HEAD].p).normalize(), Math.min(1, realDt * 14)).normalize();
      rig.gape += (1 - rig.gape) * Math.min(1, realDt * 12);
      fx.segs.line(mouth, far, 0.07, WHITE);
      fx.segs.line(mouth, far, 0.2 + 0.05 * Math.sin(rig.time * 80), DEEP);
      if (Math.random() < realDt * 45) fx.segs.bolt(mouth, far, VOLT, 0.1, 0.04);
      fx.sparks(far, VOLT, 3, 7);
      fx.glowAt(far, VOLT, 2);
      if ((this.breathT -= dt) <= 0) {
        this.breathT = 0.1;
        fx.sfx.at(mouth).sear();
        s.onHaptic(0.35, 60);
        s.brand = 'spark';
        const len = mouth.distanceTo(far), d = this.v.subVectors(far, mouth).divideScalar(len || 1).clone();
        for (const t of s.targets) if (t.alive) { const k = THREE.MathUtils.clamp(this.v.subVectors(t.pos, mouth).dot(d), 0, len); if (this.v.copy(mouth).addScaledVector(d, k).distanceTo(t.pos) < t.radius + 1.2) t.damage(11, 'bolt', mouth); }
        s.physics.explode(far, 2.8, 7, { breakRadius: 1, maxBreak: 3 });
        s.terrain.burn(far, 1.2, 0.6);
        s.brand = '';
      }
    } else if (this.state !== 'resting') {
      this.breath = Math.min(1, this.breath + dt / 7);
      this.breathT = 0;
      rig.gape *= 1 - Math.min(1, realDt * 5);
      rig.gaze.lerp(this.v.copy(this.dir).setY(this.dir.y * 0.6 - 0.05).normalize(), Math.min(1, realDt * 4)).normalize();
    }

    flesh(rig, this.state === 'resting', this.state === 'resting' ? -0.95 : 1.0, (x, z) => s.ground(x, z) - (this.state === 'resting' ? 0.3 : 0));
    this.parts.forEach((d, i) => {
      const b = rig.bones[d.bone!], p = this.body!.list[i];
      p.pos.set(...d.offset).multiplyScalar(SCALE).applyQuaternion(b.q).add(b.p);
      p.quat.copy(b.q);
      if (this.turns[i]) p.quat.multiply(this.turns[i]!);
    });
    this.body.move();

    // --- what it flies into, it flies through
    if (this.state !== 'ridden' || dt <= 0) return;
    const fast = this.vel.length();
    if ((this.smashT -= dt) <= 0 && fast > 8) {
      this.smashT = 0.05;
      const ahead = this.v.copy(this.at).addScaledVector(this.dir, 2.6 + fast * 0.08);
      if (s.physics.smash(ahead, 2.6, this.dir, 10) > 2) { fx.sfx.at(ahead).crack(); fx.dust(ahead, 2.5); s.onHaptic(0.6, 60); }
      s.physics.smash(this.w.copy(f).setY(f.y + 0.9).addScaledVector(this.dir, 1.6 + fast * 0.05), 1.5, this.dir, 8);
      const g = s.ground(this.at.x, this.at.z);
      if (this.at.y - g < 6 && Math.random() < 0.5) fx.dust(this.w.set(this.at.x, g + 0.1, this.at.z), 1.6);
      s.nature.gust(this.vel, 6);
      if (fast > 13) for (const side of [-1, 1]) { const tip = rig.bones[side < 0 ? 15 : 17]; fx.smoke.emit(this.w.set(side * 2, 0, 0).multiplyScalar(SCALE).applyQuaternion(tip.q).add(tip.p), this.v.set(0, 0, 0), WHITE, 0.7, { size: 0.3, grow: 1.4, alpha: 0.22 }); }
    }
    if ((this.ramT -= dt) <= 0 && fast > 9) for (const t of s.targets) if (t.alive && t.pos.distanceTo(this.at) < 3.4 + t.radius) {
      this.ramT = 0.7;
      t.damage(45, 'impact', this.at);
      fx.shock(t.pos, VOLT, 3, 0.3, 0.5); fx.sfx.at(t.pos).boom(1.3); s.onHaptic(0.9, 120);
    }
  }

  /** Where its head is. */
  get head() { return this.rig.bones[HEAD].p; }
}
