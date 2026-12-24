import * as THREE from 'three';

/**
 * Shapes made with both hands, each of which is a power of its own whatever
 * else is chosen:
 *
 * - orb: open hands held either side of a ball of air. Light gathers in it. Push
 *   it away from you, or pull your hands apart;
 * - bow: the left arm out, the right hand taking hold beside it and drawing back;
 * - ward: forearms crossed in front of you. Throw them open again to burst it;
 * - clap: hands swung together from wide apart;
 * - wings: both arms straight out to the sides (only the game knows if you are falling).
 *
 * With controllers the hands are always round a handle, so the orb asks for both
 * triggers and the bow for the right one. Everything is measured in the player's
 * own size, from the head, so walking, flying and turning on the spot don't count.
 */
export interface Palm {
  /** The middle of the palm, the way it faces, and the way the fingers go. */
  at: THREE.Vector3; normal: THREE.Vector3; fingers: THREE.Vector3;
  /** Where finger and thumb meet (or the nose of the controller). */
  tip: THREE.Vector3;
  bare: boolean;
  /** Pinching, or holding the trigger. */
  hold: boolean;
  /** Clenched. */
  fist: boolean;
  /** How open the hand is: see XRInput.curl. */
  open: number;
}
export type Pose = 'orb' | 'bow' | 'ward';
export type HandSign = 'orb' | 'push' | 'burst' | 'fade' | 'nock' | 'loose' | 'slack' | 'ward' | 'open' | 'drop' | 'clap';

const ORB = { near: 0.07, far: 0.43, keep: 0.6, face: 0.42, hold: 0.28, still: 0.9 };
const TRIGGERS = 0.34; // controllers this close with both triggers held make an orb
const NOCK = 0.24, ARM = 0.45; // how near the left palm the right hand takes hold, and how far out that palm must be from the shoulder
const PULL = 0.18; // less than this is not a shot
const FULL = 0.56; // hands this far apart is all the bow has
const WINGS = 1.12;
const JUMP = 0.3; // a palm that gets this far between two frames was found again, not moved

export class Gestures {
  pose: Pose | null = null;
  /** How long the pose has been held. */
  t = 0;
  /** The middle of the orb, or between the crossed wrists. In the world. */
  readonly mid = new THREE.Vector3();
  /** How far apart the hands are (the player's own size). */
  gap = 0;
  /** The bow: where the left hand holds it, where the right hand has the string, and how far it is drawn, 0 to 1. */
  readonly grip = new THREE.Vector3();
  readonly string = new THREE.Vector3();
  pull = 0;
  /** The arms are spread like wings. */
  wings = false;
  /** Hands for the sound and the buzz of it: these are bare. */
  bare = true;
  onSign: (s: HandSign) => void = () => {};

  private l: Palm | null = null;
  private r: Palm | null = null;
  private head = new THREE.Vector3();
  private f = new THREE.Vector3(0, 0, -1);
  private s = new THREE.Vector3(1, 0, 0);
  private big = 1;
  private now = 0;
  private step = 0;
  private rest = 0;
  private ready = 0; // how long the hands have been in the shape of the orb
  private lost = 0;
  private loose = 0; // how long the pinch on the string has been gone while the hand was out of sight
  private cross = 0;
  private near = -9; private nearAt = new THREE.Vector3(); private byFist = false; // when the right fist was last beside the left hand
  private rel = [new THREE.Vector3(), new THREE.Vector3()];
  private past: { t: number; gap: number; l: THREE.Vector3; r: THREE.Vector3; z: number; face: boolean }[] = [];
  private anchor = 0; private gap0 = 0; // where the orb was held, and how wide
  private triggers = [0, 0];
  private wingT = 0;

  /** From the eyes: to the right, up, forward. */
  private from(p: THREE.Vector3, out: THREE.Vector3) {
    const x = p.x - this.head.x, y = p.y - this.head.y, z = p.z - this.head.z;
    return out.set((x * this.s.x + z * this.s.z) / this.big, y / this.big, (x * this.f.x + z * this.f.z) / this.big);
  }
  private frame(l: Palm | null, r: Palm | null, head: THREE.Vector3, look: THREE.Vector3, scale: number) {
    this.l = l; this.r = r; this.big = scale; this.head.copy(head);
    const flat = Math.hypot(look.x, look.z);
    if (flat > 0.2) { this.f.set(look.x / flat, 0, look.z / flat); this.s.set(-this.f.z, 0, this.f.x); }
    if (l) this.from(l.at, this.rel[0]);
    if (r) this.from(r.at, this.rel[1]);
  }

  /** The palms look at each other. */
  private facing(l: Palm, r: Palm, k: number) {
    const d = r.at.clone().sub(l.at).normalize();
    return l.normal.dot(d) > k && r.normal.dot(d) < -k;
  }
  private round(l: Palm, r: Palm): boolean {
    const [a, b] = this.rel, gap = l.at.distanceTo(r.at) / this.big, y = (a.y + b.y) / 2, z = (a.z + b.z) / 2;
    if (y < -0.52 || y > 0.14 || z < 0.1 || z > 0.66 || Math.abs(a.y - b.y) > 0.24) return false;
    if (!l.bare || !r.bare) return l.hold && r.hold && gap < TRIGGERS && Math.abs(this.triggers[0] - this.triggers[1]) < 0.4;
    return gap > ORB.near && gap < ORB.far && l.open > 1.12 && r.open > 1.12 && !l.fist && !r.fist && this.facing(l, r, ORB.face);
  }
  /** The left arm is out, and the right hand is beside it. */
  private atString(l: Palm, r: Palm): boolean {
    const a = this.rel[0], arm = Math.hypot(a.x + 0.18, a.y + 0.22, a.z);
    return arm > ARM && a.y > -0.5 && Math.hypot(a.x, a.z) > 0.34 && Math.min(r.tip.distanceTo(l.at), r.tip.distanceTo(l.tip)) < NOCK * this.big;
  }

  /**
   * A pinch or a trigger has just closed: does it belong to a gesture (and so
   * must not cast or teleport)? The palms are where they were a frame ago.
   */
  claims(right: boolean, able: boolean): boolean {
    if (this.pose) return true;
    const l = this.l, r = this.r;
    if (!able || !l || !r || this.rest > 0) return false;
    if (right && this.atString(l, r)) { this.nock(false); return true; }
    if (l.bare && r.bare) return this.ready > 0.06;
    // the second of the two triggers
    const other = right ? l : r;
    return !l.bare && !r.bare && other.hold && this.now - this.triggers[right ? 0 : 1] < 0.4 && l.at.distanceTo(r.at) < TRIGGERS * this.big;
  }

  private set(p: Pose | null) { this.pose = p; this.t = 0; this.lost = this.loose = 0; this.past.length = 0; this.ready = this.cross = 0; if (!p) this.rest = 0.25; }
  private nock(fist: boolean) {
    this.set('bow'); this.byFist = fist; this.pull = 0;
    this.grip.copy(this.l!.at); this.string.copy(this.r!.tip); this.bare = this.r!.bare;
    this.onSign('nock');
  }
  /** Whatever it was, it is over (the menu opened, the player became a giant). */
  cancel() {
    const p = this.pose;
    if (p) { this.set(null); this.onSign(p === 'orb' ? 'fade' : p === 'bow' ? 'slack' : 'drop'); }
    this.wings = false; this.wingT = 0;
  }
  private end(s: HandSign) { this.set(null); this.onSign(s); }

  /** The right hand is beside a left hand held out: about to take the string, not to press a gem at the wrist. */
  get beside() { return !!this.l && !!this.r && this.atString(this.l, this.r); }
  /** The hands are on their way into something, so nothing else should be read into them. */
  get busy() { return !!this.pose || this.ready > 0.05 || this.cross > 0 || this.now - this.near < 0.35; }

  update(dt: number, l: Palm | null, r: Palm | null, head: THREE.Vector3, look: THREE.Vector3, scale: number, able: boolean) {
    this.now += dt; this.step = dt; this.rest -= dt; this.t += dt;
    const had = this.past[this.past.length - 1], wasL = this.l, wasR = this.r;
    this.frame(l, r, head, look, scale);
    if (!able) { this.cancel(); this.past.length = 0; this.ready = this.cross = 0; return; }
    if (l && !(wasL?.hold) && l.hold) this.triggers[0] = this.now;
    if (r && !(wasR?.hold) && r.hold) this.triggers[1] = this.now;
    if (l && r) {
      this.gap = l.at.distanceTo(r.at) / scale;
      if (this.pose !== 'bow') this.mid.copy(l.at).lerp(r.at, 0.5);
      if (had && (had.l.distanceTo(this.rel[0]) > JUMP || had.r.distanceTo(this.rel[1]) > JUMP)) this.past.length = 0;
      this.past.push({ t: this.now, gap: this.gap, l: this.rel[0].clone(), r: this.rel[1].clone(), z: (this.rel[0].z + this.rel[1].z) / 2, face: !l.bare || !r.bare || this.facing(l, r, 0.15) });
      while (this.past[0].t < this.now - 0.45) this.past.shift();
    }
    if (this.pose === 'orb') return this.orb(l, r);
    if (this.pose === 'bow') return this.bow(dt, l, r);
    if (this.pose === 'ward') return this.ward(l, r);
    this.wing(dt, l, r);
    if (this.rest > 0) return;
    // a clap often ends with the cameras losing sight of both hands
    if (this.clapped(had, !l || !r)) { this.rest = 0.7; this.past.length = 0; this.ready = 0; this.onSign('clap'); return; }
    if (!l || !r) { this.lost += dt; if (this.lost > 0.12) { this.ready = this.cross = 0; } if (this.lost > 0.4) this.past.length = 0; return; }
    this.lost = 0;

    // crossed: each hand on the other's side, fingers up
    const [a, b] = this.rel, x = a.x - b.x;
    const cross = x > 0.05 && Math.abs(a.y - b.y) < 0.2 && Math.abs(a.z - b.z) < 0.24 && a.y > -0.5 && b.y > -0.5 && a.y < 0.14 && (a.z + b.z) / 2 > 0.1 && this.gap < 0.42 && l.fingers.y > 0.22 && r.fingers.y > 0.22 && !r.hold;
    this.cross = cross ? this.cross + dt : 0;
    if (this.cross > 0.16) { this.set('ward'); this.bare = l.bare; this.onSign('ward'); return; }

    // drawing with a whole fist: it was beside the left hand a moment ago, and has been pulled back
    if (this.atString(l, r) && r.bare && r.fist) { this.near = this.now; this.nearAt.copy(this.rel[0]); }
    else if (r.fist && this.now - this.near < 1 && this.nearAt.distanceTo(this.rel[0]) < 0.14 && this.gap > 0.24 && this.gap < 0.6 && b.z < a.z - 0.05) { this.nock(true); return; }

    // the shape of a ball, held still
    let steady = true;
    const p = this.past.find((q) => q.t > this.now - 0.12);
    if (p && this.now - p.t > 0.03) { const v = (this.rel[0].distanceTo(p.l) + this.rel[1].distanceTo(p.r)) / 2 / (this.now - p.t); steady = v < ORB.still; }
    this.ready = !cross && this.round(l, r) && steady ? this.ready + dt : Math.max(0, this.ready - dt * 3);
    if (this.ready > (l.bare && r.bare ? ORB.hold : 0.05)) {
      this.set('orb'); this.bare = l.bare && r.bare;
      this.anchor = (this.rel[0].z + this.rel[1].z) / 2; this.gap0 = this.gap;
      this.onSign('orb');
    }
  }

  private clapped(last: { t: number; gap: number } | undefined, blind: boolean) {
    const q = this.past, end = q[q.length - 1];
    if (!end || q.length < 4 || this.r?.hold || this.l?.hold || (blind && this.now - end.t > 0.14)) return false;
    const close = this.l?.bare === false || this.r?.bare === false ? 0.3 : 0.17;
    if (blind ? end.gap > 0.36 : end.gap > close || (last && last.gap <= close)) return false;
    for (const p of q) {
      if (end.t - p.t > 0.34 || p.gap < 0.46) continue;
      // both hands came, and they came fast
      return end.face && (p.gap - end.gap) / (end.t - p.t) > 1.7 && p.l.distanceTo(end.l) > 0.09 && p.r.distanceTo(end.r) > 0.09 && end.z > 0.1 && end.l.y > -0.6;
    }
    return false;
  }

  private speed(of: 'z' | 'gap', over: number) {
    const q = this.past, e = q[q.length - 1];
    if (!e) return 0;
    for (const p of q) if (e.t - p.t <= over) return e.t - p.t > 0.02 ? (e[of] - p[of]) / (e.t - p.t) : 0;
    return 0;
  }

  private orb(l: Palm | null, r: Palm | null) {
    if (!l || !r) { if ((this.lost += this.step) > 0.6) this.end('fade'); return; }
    const z = (this.rel[0].z + this.rel[1].z) / 2, out = this.speed('z', 0.1), wide = this.speed('gap', 0.1);
    // the place it is held drifts after the hands, so that only a real push gets away from it
    if (out < 0.35) this.anchor += (z - this.anchor) * 0.08;
    if (Math.abs(wide) < 0.4) this.gap0 += (Math.min(this.gap, ORB.far) - this.gap0) * 0.08;
    if (this.t > 0.2 && wide > 1.15 && this.gap - this.gap0 > 0.17 && wide > Math.abs(out) * 1.2) return this.end('burst');
    if (this.t > 0.2 && out > 0.8 && z - this.anchor > 0.12) return this.end('push');
    if (!l.bare || !r.bare) { if (!l.hold || !r.hold) this.end(this.t > 0.45 ? 'push' : 'fade'); return; }
    const kept = this.gap < ORB.keep && this.gap > 0.03 && this.facing(l, r, -0.15) && !(l.fist && r.fist);
    this.lost = kept ? 0 : this.lost + this.step;
    if (this.lost > 0.3) this.end('fade');
  }

  private bow(dt: number, l: Palm | null, r: Palm | null) {
    if (l) this.grip.copy(l.at);
    if (r) this.string.copy(this.byFist ? r.at : r.tip);
    if (l && r) this.pull = THREE.MathUtils.clamp((this.grip.distanceTo(this.string) / this.big - 0.1) / (FULL - 0.1), 0, 1);
    this.lost = l && r ? 0 : this.lost + dt;
    if (this.lost > 2.2) return this.end('slack');
    // beside the ear the cameras can lose the drawing hand, and a lost hand looks like an open one
    const held = r ? (this.byFist ? r.fist : r.hold) : this.lastHold;
    if (r) this.loose = 0; else if (!this.lastHold) this.loose += dt;
    if (held || (!r && this.loose < 0.25)) return;
    this.end(this.pull * (FULL - 0.1) + 0.1 > PULL + 0.06 ? 'loose' : 'slack');
  }
  /** What the headset last said about the right pinch, seen or not. */
  lastHold = false;

  private ward(l: Palm | null, r: Palm | null) {
    if (!l || !r) { if ((this.lost += this.step) > 0.9) this.end('drop'); return; } // one arm often hides the other
    this.lost = 0;
    const x = this.rel[0].x - this.rel[1].x;
    if (x > -0.03) return;
    const fast = this.speed('gap', 0.12);
    if (fast > 0.9 && this.gap > 0.2) { this.end('open'); return; }
    if (x < -0.42 || (x < -0.18 && fast < 0.3)) this.end('drop');
  }

  private wing(dt: number, l: Palm | null, r: Palm | null) {
    const ok = (y: number) => y > -0.5 && y < 0.2, on = !!l && !!r && !l.fist && !r.fist && !l.hold && !r.hold && ok(this.rel[0].y) && ok(this.rel[1].y)
      && Math.hypot(l.at.x - r.at.x, l.at.z - r.at.z) / this.big > WINGS - (this.wings ? 0.16 : 0);
    // tracking drops a hand held out at the side now and then: keep gliding through it
    this.wingT = on ? Math.min(0.5, this.wingT + dt) : !l || !r ? this.wingT - dt * 0.6 : this.wingT - dt * 3;
    if (this.wingT < 0) this.wingT = 0;
    this.wings = this.wings ? this.wingT > 0 : this.wingT > 0.14;
  }
}
