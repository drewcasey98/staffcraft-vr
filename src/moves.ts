import * as THREE from 'three';

/**
 * Moves made with the whole body instead of a chosen power. They work with bare
 * hands and with controllers, because all they look at is where the hands and
 * the head are:
 *
 * - raise: both hands sweep up from the hips, and a wall rises;
 * - shove: both hands push away from you, and the wall goes with them;
 * - stomp: both hands slam down, or a hop lands, and the ground shakes;
 * - giant: both arms held up to the sky (only looked for when it would work);
 * - call: the right arm alone held straight up, which brings the dragon (or sends it off).
 *
 * Distances are in the player's own size, so a giant's gestures count the same.
 */
export type BodyMove = 'raise' | 'shove' | 'stomp' | 'giant' | 'call';

interface Sample { t: number; l: THREE.Vector3; r: THREE.Vector3; h: number }

const WINDOW = 0.6; // seconds of movement remembered
const RAISE = 0.36, RAISE_FROM = -0.42, RAISE_TO = -0.24; // how far up both hands go, and where they start and end under the eyes
const SHOVE = 0.26, SHOVE_TO = 0.4; // how far forward, and how far in front they end up
const SLAM = 0.42, SLAM_FROM = -0.3;
const HOP = 0.11; // the head goes up and comes back down at least this far
const JUMP = 0.3, HEAD_JUMP = 0.12; // further than this between two frames is the headset finding its feet, not a person moving
const SKY = 0.12, SKY_HOLD = 0.75, CALL_HOLD = 0.9; // hands above the eyes, and for how long

export class BodyMoves {
  /** The player could turn giant now: arms held up mean that, not a wall. */
  giantReady = false;
  /** There is a dragon to call. */
  dragonReady = false;
  /** 0 to 1 while the arms are held up. */
  reaching = 0;
  onMove: (m: BodyMove, forward: THREE.Vector3) => void = () => {};
  private past: Sample[] = [];
  private t = 0;
  private rest = 0;
  private armsUp = 0;
  private f = new THREE.Vector3();
  private s = new THREE.Vector3();

  /**
   * `hands` in world space (left, right), `head` and the way it looks, `height` of the head in the
   * play space, `scale` of the player. `busy` when the hands are doing something else.
   */
  update(dt: number, hands: (THREE.Vector3 | null)[], head: THREE.Vector3, look: THREE.Vector3, height: number, scale: number, busy: boolean) {
    this.t += dt;
    this.rest -= dt;
    const [a, b] = hands;
    if (!a || !b || busy) { this.past.length = 0; this.armsUp = this.reaching = 0; return; }
    this.f.copy(look).setY(0);
    if (this.f.lengthSq() < 0.04) return; // looking straight up or down: no telling which way is forward
    this.f.normalize();
    this.s.set(-this.f.z, 0, this.f.x);
    // each hand as: to the right, up, forward, seen from the eyes
    const rel = (p: THREE.Vector3) => { const x = p.x - head.x, y = p.y - head.y, z = p.z - head.z; return new THREE.Vector3((x * this.s.x + z * this.s.z) / scale, y / scale, (x * this.f.x + z * this.f.z) / scale); };
    const now: Sample = { t: this.t, l: rel(a), r: rel(b), h: height };
    const last = this.past[this.past.length - 1];
    if (last && (last.l.distanceTo(now.l) > JUMP || last.r.distanceTo(now.r) > JUMP || Math.abs(last.h - now.h) > HEAD_JUMP)) { this.past.length = 0; this.rest = Math.max(this.rest, 0.4); }
    this.past.push(now);
    while (this.past[0].t < this.t - WINDOW) this.past.shift();

    if (this.giantReady && now.l.y > SKY && now.r.y > SKY) {
      this.armsUp += dt;
      this.reaching = Math.min(1, this.armsUp / SKY_HOLD);
      if (this.armsUp > SKY_HOLD) { this.armsUp = this.reaching = 0; this.fire('giant', 2); }
      return;
    }
    if (this.dragonReady && this.rest <= 0 && now.r.y > SKY + 0.1 && now.l.y < -0.2) {
      this.armsUp += dt;
      if (this.armsUp > CALL_HOLD) { this.armsUp = 0; this.fire('call', 2.5); }
      return;
    }
    this.armsUp = this.reaching = 0;
    if (this.rest > 0) return;

    for (const p of this.past) {
      const age = this.t - p.t;
      if (age < 0.06) break;
      const lu = now.l.y - p.l.y, ru = now.r.y - p.r.y, lf = now.l.z - p.l.z, rf = now.r.z - p.r.z;
      if (age < 0.5 && p.l.y < RAISE_FROM && p.r.y < RAISE_FROM && now.l.y > RAISE_TO && now.r.y > RAISE_TO && lu > RAISE && ru > RAISE && now.l.z > 0.08 && now.r.z > 0.08 && lu > Math.abs(lf) * 1.1 && ru > Math.abs(rf) * 1.1) {
        // they may be on their way up to the sky: wait and see where they stop
        const just = this.past[Math.max(0, this.past.length - 5)];
        if (this.giantReady && now.l.y + now.r.y - just.l.y - just.r.y > 0.02) return;
        this.fire('raise', 0.9);
        return;
      }
      if (age < 0.32 && lf > SHOVE && rf > SHOVE && now.l.z > SHOVE_TO && now.r.z > SHOVE_TO && lf > Math.abs(lu) * 1.3 && rf > Math.abs(ru) * 1.3) { this.fire('shove', 0.7); return; }
      if (age < 0.32 && p.l.y > SLAM_FROM && p.r.y > SLAM_FROM && lu < -SLAM && ru < -SLAM) { this.fire('stomp', 1); return; }
    }
    // a hop: up and back down within the window
    let top = -1e9, low = 1e9, after = 1e9;
    for (const p of this.past) { if (p.h > top) { top = p.h; after = p.h; } after = Math.min(after, p.h); }
    for (const p of this.past) { if (p.h === top) break; low = Math.min(low, p.h); }
    if (low < 1e8 && top - low > HOP && top - after > HOP && top - low < 0.7) this.fire('stomp', 1);
  }

  private fire(m: BodyMove, rest: number) {
    this.rest = rest;
    this.past.length = 0;
    this.onMove(m, this.f.clone());
  }
}
