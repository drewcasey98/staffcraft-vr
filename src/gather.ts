import * as THREE from 'three';
import type { Stage } from './stage';
import type { Piece } from './pieces';
import type { Element } from './elements';
import type { FlowStyle, Ribbon } from './flow';
import { TILE } from './atlas';
import { CLOUD, FLAME, GLINT } from './effects';

/**
 * Nothing the elements do appears out of nowhere. This is the half second
 * before a move, when what it is made of leaves the place it was: earth breaks
 * out of the ground and packs together, water lifts off the lake and arrives,
 * fire leaps from whatever is burning, air rushes in from all around.
 */
const STYLE: Record<Element, FlowStyle> = { fire: 'ember', water: 'water', earth: 'sand', air: 'air' };
const LEAVES = ['#6f9a3c', '#8fb04a', '#c8a048', '#e8a8c0', '#b8743a'];
const UP = new THREE.Vector3(0, 1, 0);
const smooth = (k: number) => k * k * (3 - 2 * k);

/** A solid block on its way from the ground to its place. */
interface Lift { piece: Piece; from: THREE.Vector3; to: THREE.Vector3; q0: THREE.Quaternion; q1: THREE.Quaternion; t: number; dur: number; arc: number; crumbs: THREE.Color; soft: boolean; onSet?: () => void }

export class Gather {
  private lifts: Lift[] = [];
  private p = new THREE.Vector3();
  private v = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private c = new THREE.Color();
  // the wind that follows an airbender
  private rings: Ribbon[] = [];
  private rush: Ribbon[] = [];
  private under: Ribbon[] = [];
  private spin = 0;
  private speed = 0;
  private vel = new THREE.Vector3();
  private was = new THREE.Vector3();
  private leafIn = 0;
  private bend = 0;
  // the water a waterbender carries
  private skin: Ribbon | null = null;
  private seekIn = 0;
  private flame: THREE.Vector3 | null = null;

  constructor(private stage: Stage) {}

  private get fx() { return this.stage.fx; }
  private get flows() { return this.stage.fx.flows; }

  // ---------------------------------------------------------------- solids

  /**
   * Moves a solid piece from inside the ground to where it belongs, then fixes
   * it there. `arc` is how far it swings up on the way; `soft` lets it settle
   * without a knock (spikes that simply grow).
   */
  lift(piece: Piece, from: THREE.Vector3, q0: THREE.Quaternion, dur: number, delay: number, arc: number, crumbs: string, soft = false, onSet?: () => void) {
    this.lifts.push({ piece, from: from.clone(), to: piece.pos.clone(), q0: q0.clone(), q1: piece.quat.clone(), t: -delay, dur, arc, crumbs: new THREE.Color(crumbs), soft, onSet });
    this.stage.physics.moveKinematic(piece, from, q0);
  }

  private updateLifts(dt: number) {
    for (let i = this.lifts.length - 1; i >= 0; i--) {
      const l = this.lifts[i], ph = this.stage.physics;
      if (l.piece.gone || l.piece.kind !== 'kinematic') { this.lifts.splice(i, 1); continue; }
      const before = l.t;
      l.t += dt;
      if (l.t < 0) continue;
      const k = Math.min(1, l.t / l.dur), e = l.soft ? 1 - (1 - k) ** 3 : smooth(k);
      this.p.lerpVectors(l.from, l.to, e);
      this.p.y += Math.sin(k * Math.PI) * l.arc;
      this.q.slerpQuaternions(l.q0, l.q1, smooth(Math.min(1, k * 1.1)));
      ph.moveKinematic(l.piece, this.p, this.q);
      if (before < 0) this.fx.debris(this.v.copy(l.from).setY(this.stage.ground(l.from.x, l.from.z) + 0.1), 3, 3.5, l.crumbs, 0.12, 1.2);
      // soil runs off it all the way up
      if (!l.soft && Math.random() < 0.7) this.fx.smoke.emit(this.v.copy(this.p).setY(this.p.y - l.piece.size.y * 0.4), new THREE.Vector3((Math.random() - 0.5) * 0.8, -1.2, (Math.random() - 0.5) * 0.8), this.c.copy(l.crumbs), 0.6, { size: 0.24, grow: 1.6, gravity: -4, drag: 0.6, alpha: 0.5 });
      if (k < 1) continue;
      this.lifts.splice(i, 1);
      ph.settle(l.piece);
      if (!l.soft) { this.fx.dust(l.to, 0.5); this.fx.sfx.at(l.to).thud(0.35); }
      l.onSet?.();
    }
  }

  // ---------------------------------------------------------------- toward the hand

  /** Fire to be had nearby: burning grass, a fire someone left, a lit lamp. */
  private nearFlame(): THREE.Vector3 | null {
    if (this.seekIn > 0) return this.flame;
    this.seekIn = 0.5;
    const f = this.stage.feet;
    let best: THREE.Vector3 | null = null, d0 = 16;
    const see = (x: number, y: number, z: number) => { const d = Math.hypot(x - f.x, z - f.z); if (d < d0 && d > 0.8) { d0 = d; best = new THREE.Vector3(x, y, z); } };
    this.stage.nature.eachFire((x, y, z) => see(x, y + 0.5, z));
    this.fx.eachFire((p) => see(p.x, p.y + 0.4, p.z));
    if (!best) { d0 = 11; for (const p of this.stage.physics.around(f.x, f.z, 11)) if ((p.tile === TILE.glow ? p.glow > 1 : p.shape === 'pr.lantern') && !p.owner) see(p.pos.x, p.pos.y, p.pos.z); }
    this.flame = best;
    return best;
  }

  /** Where an element comes from right now, or null if it has to be coaxed out of the air. */
  origin(el: Element): THREE.Vector3 | null {
    const f = this.stage.feet;
    if (el === 'water') { const s = this.stage.nature.source(); return s ? s.pos : new THREE.Vector3(f.x, f.y + 0.95, f.z); }
    if (el === 'fire') return this.nearFlame();
    return null;
  }

  /** A strand of the element travels from one place to another. */
  strand(style: FlowStyle, from: THREE.Vector3, to: () => THREE.Vector3, rad: number, dur: number, lift: number, sway = 0, delay = 0) {
    const a = from.clone(), ph = Math.random() * 6.28, d = a.distanceTo(to()), s = sway * Math.min(1, d / 3);
    this.flows.play({
      style, dur, delay, points: 18, sides: 5,
      path: (t, k, p) => {
        const u = THREE.MathUtils.clamp(k * 1.7 - (1 - t) * 0.7, 0, 1), b = to(), w = Math.sin(u * Math.PI);
        p.lerpVectors(a, b, u);
        p.x += Math.cos(ph + u * 7) * s * w; p.z += Math.sin(ph + u * 7) * s * w;
        p.y += w * lift;
        // it goes round the player's face, never through it
        const h = this.stage.head, dx = p.x - h.x, dy = p.y - h.y, dz = p.z - h.z, near = Math.hypot(dx, dy, dz), keep = Math.min(0.85, 0.35 + b.distanceTo(p));
        if (near < keep) { const f = keep / Math.max(near, 0.05); p.set(h.x + dx * f, h.y + dy * f - (keep - near) * 0.5, h.z + dz * f); }
      },
      // it narrows as it arrives
      radius: (t, k) => rad * (1 - 0.7 * THREE.MathUtils.clamp(k * 1.7 - (1 - t) * 0.7, 0, 1)) * (0.25 + 0.75 * Math.sin(Math.PI * t)) * Math.min(1, k * 6, (1 - k) * 4),
      alpha: (_t, k) => Math.min(1, k * 8, (1 - k) * 4),
      age: (t) => (style === 'fire' ? 0.4 : 0) + (1 - t) * 0.3,
    });
  }

  /** What a move needs comes to the hand from the surroundings. `size` 1 is a quick shot, 3 something huge. */
  summon(el: Element, to: () => THREE.Vector3, size = 1) {
    const f = this.stage.feet, fx = this.fx, n = Math.round(1 + size), src = this.origin(el);
    if (el === 'water') {
      const s = src!, far = s.distanceTo(to());
      for (let i = 0; i < n; i++) this.strand('water', this.v.set(s.x + (Math.random() - 0.5) * size, s.y, s.z + (Math.random() - 0.5) * size), to, 0.05 + 0.05 * size, 0.24 + 0.08 * size + Math.min(0.25, far * 0.008), far > 2 ? 0.8 + far * 0.14 : 0.1, 0.25 * size, i * 0.05);
      if (far > 2) { fx.glow.burst(s, 8 + 6 * n, 3 + size, this.c.set('#cfeeff'), 0.6, { size: 0.07, gravity: -7, shape: GLINT }); this.stage.terrain.ripple(s, 0.5 + size * 0.3); }
    } else if (el === 'fire') {
      if (src) for (let i = 0; i < n; i++) this.strand('fire', src, to, 0.05 + 0.04 * size, 0.4, 0.5 + src.distanceTo(to()) * 0.1, 0.4, i * 0.05);
      // and the warmth in the air and the ground is drawn together into sparks
      for (let i = 0; i < n + 1; i++) {
        const a = Math.random() * 6.28, r = 0.7 + Math.random() * 0.9 * size;
        this.strand('ember', this.v.set(f.x + Math.cos(a) * r, f.y + 0.1 + Math.random() * 1.2, f.z + Math.sin(a) * r), to, 0.012 + 0.006 * size, 0.32, 0.15, 0.25, Math.random() * 0.08);
      }
    } else if (el === 'earth') {
      for (let i = 0; i < n + 1; i++) {
        const a = Math.random() * 6.28, r = 0.8 + Math.random() * 0.7;
        const g = new THREE.Vector3(f.x + Math.cos(a) * r, 0, f.z + Math.sin(a) * r); g.y = this.stage.ground(g.x, g.z);
        this.strand('sand', g, to, 0.05 + 0.02 * size, 0.38, 0.2, 0.3, i * 0.03);
        fx.debris(g, 2, 2.2, '#8a7460', 0.07, 1.3);
      }
    } else {
      for (let i = 0; i < n + 2; i++) {
        const a = Math.random() * 6.28, r = 1.8 + Math.random() * 1.6 + size;
        this.strand('air', this.v.set(f.x + Math.cos(a) * r, f.y + 0.2 + Math.random() * 2, f.z + Math.sin(a) * r), to, 0.09 + 0.04 * size, 0.34, 0.1, 0.9, Math.random() * 0.06);
      }
      for (let i = 0; i < 2 * size; i++) this.leaf(this.v.copy(f).add(this.p.randomDirection().setY(0.1).multiplyScalar(2.5)), to().sub(this.v).multiplyScalar(2.4), 0.45);
    }
  }

  // ---------------------------------------------------------------- toward a place on the ground

  /** The element runs in along the ground from every side, winding tighter, to where something is about to happen. */
  converge(el: Element, at: THREE.Vector3, R: number, dur: number) {
    const o = at.clone(), arms = R > 9 ? 9 : 6, ph0 = Math.random() * 6.28, stage = this.stage, style: FlowStyle = el === 'fire' ? 'fire' : STYLE[el], thick = Math.sqrt(R / 5) * (el === 'air' ? 0.3 : 0.14);
    for (let i = 0; i < arms; i++) {
      const ph = ph0 + (i / arms) * 6.283;
      this.flows.play({
        style, dur, points: 14, sides: 5,
        path: (t, k, p) => {
          const u = THREE.MathUtils.clamp(k * 1.5 - (1 - t) * 0.5, 0, 1), rr = R * (1 - smooth(u)) + 0.15, a = ph + u * 2.6;
          p.set(o.x + Math.cos(a) * rr, 0, o.z + Math.sin(a) * rr);
          p.y = Math.max(o.y, stage.ground(p.x, p.z)) + 0.12 + u * u * (el === 'air' ? 1.4 : 0.35);
        },
        radius: (t, k) => thick * (0.2 + 0.8 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1))) * Math.min(1, k * 6),
        alpha: (_t, k) => Math.min(1, k * 6, (1 - k) * 5),
        age: (t) => (1 - t) * 0.5,
      });
    }
    for (let i = 0; i < arms * 2; i++) {
      const a = Math.random() * 6.28, r = R * (0.4 + Math.random() * 0.6);
      const p = new THREE.Vector3(o.x + Math.cos(a) * r, 0, o.z + Math.sin(a) * r); p.y = stage.ground(p.x, p.z) + 0.15;
      this.v.set(-Math.cos(a) - Math.sin(a) * 0.6, 0.35, -Math.sin(a) + Math.cos(a) * 0.6).multiplyScalar(r / dur);
      if (el === 'air') this.leaf(p, this.v, dur);
      else if (el === 'fire') this.fx.glow.emit(p, this.v, this.c.setHSL(0.06, 1, 0.6), dur, { size: 0.06, drag: 0.2 });
      else if (el === 'water') this.fx.glow.emit(p, this.v, this.c.set('#cfeeff'), dur, { size: 0.08, drag: 0.2, shape: GLINT });
      else this.fx.smoke.emit(p, this.v, this.c.set('#9a7a55'), dur, { size: 0.35, grow: 1.4, alpha: 0.45, drag: 0.4 });
    }
    if (el === 'water') {
      // what the spring under it pushes up, and what flies over from the nearest water
      const s = this.origin('water')!;
      for (let i = 0; i < 3; i++) this.strand('water', s, () => o, 0.16, dur + 0.12, 1 + s.distanceTo(o) * 0.13, 0.5, i * 0.04);
      stage.terrain.soak(o, R * 0.8, 0.7);
    } else if (el === 'fire') {
      const s = this.nearFlame();
      if (s) for (let i = 0; i < 3; i++) this.strand('fire', s, () => o, 0.14, dur + 0.1, 1.2, 0.5, i * 0.04);
    }
    stage.nature.gust(this.v.set(stage.feet.x - o.x, 0, stage.feet.z - o.z), 2);
  }

  /** What is about to fall is carried up first, and the sky closes over the place. */
  toSky(el: 'fire' | 'water', at: THREE.Vector3, R: number, height: number, dur: number, stay: number) {
    const o = at.clone(), top = o.clone().setY(o.y + height), fx = this.fx, src = el === 'water' ? this.origin('water')! : this.nearFlame();
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * 6.28, r = R * (0.3 + Math.random() * 0.7);
      const from = src && i < 4 ? src.clone() : new THREE.Vector3(o.x + Math.cos(a) * r, o.y, o.z + Math.sin(a) * r);
      const end = top.clone().add(this.v.set(Math.cos(a) * r * 0.7, 0, Math.sin(a) * r * 0.7));
      this.strand(el, from, () => end, el === 'water' ? 0.4 : 0.32, dur, 0, 2.5, i * 0.03);
    }
    // a bank of cloud, dark for hail and lit from inside for fire
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * R * 1.1;
      this.stage.after(dur * (0.35 + Math.random() * 0.5), () => {
        this.p.set(top.x + Math.cos(a) * r, top.y + Math.random() * 3, top.z + Math.sin(a) * r);
        fx.smoke.emit(this.p, this.v.set(-Math.sin(a), 0, Math.cos(a)), this.c.set(el === 'fire' ? (i % 3 ? '#4a2a20' : '#a04818') : i % 3 ? '#6d7f92' : '#a8bccb'), stay + 1.2, { size: 6 + Math.random() * 4, grow: 0.8, alpha: 0.75, drag: 0.4 });
      });
    }
  }

  private leaf(p: THREE.Vector3, v: THREE.Vector3, life: number) {
    this.fx.smoke.emit(p, v, this.c.set(LEAVES[Math.floor(Math.random() * LEAVES.length)]), life, { size: 0.075 + Math.random() * 0.05, grow: 0, alpha: 1, drag: 0.5, shape: 0 });
  }

  // ---------------------------------------------------------------- what stays with you

  /**
   * With air chosen the wind never quite leaves you: loose rings of it turn
   * around your body, and in flight they tighten, race, and stream away behind.
   */
  private updateWind(dt: number, on: boolean, flying: boolean) {
    const f = this.stage.feet, eye = this.stage.head.y - f.y;
    if (dt > 0) { this.v.subVectors(f, this.was).divideScalar(dt); if (this.v.lengthSq() < 1600) this.vel.lerp(this.v, Math.min(1, dt * 6)); this.was.copy(f); }
    if (!on) {
      if (this.rings.length) { for (const r of [...this.rings, ...this.rush, ...this.under]) this.flows.release(r); this.rings.length = this.rush.length = this.under.length = 0; }
      return;
    }
    const fast = this.vel.length(), want = flying ? 1 : Math.min(0.55, fast * 0.09);
    this.speed += (want - this.speed) * Math.min(1, dt * 2.5);
    const s = this.speed;
    this.spin += dt * (1.5 + s * 6);
    if (!this.rings.length) for (let i = 0; i < 8; i++) this.rings.push(this.flows.ribbon('air', 26, 6));
    const n = this.rings.length;
    this.rings.forEach((r, i) => {
      // they wander up and down, but keep wide of the eyes so they frame the view instead of covering it
      const T = this.spin * (0.8 + (i % 3) * 0.17) * (i % 2 ? 1 : 1.12), h = 0.15 + (i / (n - 1)) * (eye + 0.35) + Math.sin(this.spin * 0.35 + i * 2) * 0.12;
      const face = 1 - Math.min(1, Math.abs(h - eye) / 0.5), R = (0.85 + 0.16 * Math.sin(i * 2.4 + this.spin * 0.2)) * (1 - s * 0.12) + face * 0.75, tilt = 0.16 * Math.sin(i * 1.9 + this.spin * 0.13);
      for (let j = 0; j < r.n; j++) {
        const t = j / (r.n - 1), a = T + i * 1.7 - t * (2.4 + s * 1.4), rr = R * (1 + t * 0.22);
        r.pts[j].set(f.x + Math.cos(a) * rr, f.y + h + Math.sin(a) * tilt - t * 0.12, f.z + Math.sin(a) * rr).addScaledVector(this.vel, -t * 0.05 * (1 + s));
        r.rad[j] = (0.12 + 0.04 * s) * (0.25 + 0.75 * Math.sin(Math.PI * Math.min(1, t + 0.12)));
        // and whatever does drift near the eyes thins out to nothing
        r.alp[j] = (1.25 - 0.1 * s) * (1 - face * 0.5) * THREE.MathUtils.clamp((r.pts[j].distanceTo(this.stage.head) - 0.55) / 1.1, 0, 1) * Math.min(1, t * 6, (1 - t) * 3);
        r.age[j] = t * 0.4;
      }
      r.commit(r.n);
    });
    // in flight: streaks tearing past, and a small whirlwind holding you up
    if (s > 0.6 && !this.rush.length) { for (let i = 0; i < 7; i++) this.rush.push(this.flows.ribbon('air', 12, 4)); for (let i = 0; i < 3; i++) this.under.push(this.flows.ribbon('air', 22, 6)); } else if (s < 0.4 && this.rush.length) { for (const r of [...this.rush, ...this.under]) this.flows.release(r); this.rush.length = this.under.length = 0; }
    if (this.rush.length) {
      const dir = this.p.copy(this.vel), k = Math.min(1, fast / 9);
      if (dir.lengthSq() < 0.5) dir.set(0, 1, 0); else dir.normalize();
      const x = this.v.crossVectors(dir, Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize().clone(), y = new THREE.Vector3().crossVectors(x, dir);
      this.rush.forEach((r, i) => {
        const go = (this.spin * (0.16 + (i % 4) * 0.03) + i * 0.37) % 1, a = i * 2.4 + Math.floor(this.spin * 0.16 + i * 0.37) * 1.9, R = 1.1 + (i % 3) * 0.5, len = 1.2 + k * 3.5;
        for (let j = 0; j < r.n; j++) {
          const t = j / (r.n - 1), along = 6 - go * 12 - t * len, wind = a + along * 0.22;
          r.pts[j].copy(f).setY(f.y + 1).addScaledVector(dir, along).addScaledVector(x, Math.cos(wind) * R).addScaledVector(y, Math.sin(wind) * R);
          r.rad[j] = 0.045 * Math.sin(Math.PI * Math.min(1, t + 0.1)); r.alp[j] = k * Math.sin(Math.PI * go) * Math.min(1, t * 5, (1 - t) * 3); r.age[j] = 0;
        }
        r.commit(r.n);
      });
      this.under.forEach((r, i) => {
        for (let j = 0; j < r.n; j++) {
          const t = j / (r.n - 1), a = i * 2.09 - this.spin * 1.8 + t * 9, rr = 0.55 * (1 - t) + 0.12;
          r.pts[j].set(f.x + Math.cos(a) * rr, f.y + 0.15 - t * 2.4, f.z + Math.sin(a) * rr).addScaledVector(this.vel, -t * 0.09);
          r.rad[j] = 0.09 * (1 - t * 0.7); r.alp[j] = Math.min(1, t * 6, (1 - t) * 2) * s; r.age[j] = t * 0.4;
        }
        r.commit(r.n);
      });
    }
    // it picks up whatever is lying about, and the grass leans round with it
    const low = f.y - this.stage.ground(f.x, f.z) < 4;
    this.leafIn -= dt * (1 + s * 5);
    if (this.leafIn <= 0) {
      this.leafIn = 0.28;
      const a = Math.random() * 6.28, R = 1.1 + Math.random() * 0.5, w = 2 + s * 4;
      this.leaf(this.p.set(f.x + Math.cos(a) * R, f.y + 0.1 + Math.random() * 1.1, f.z + Math.sin(a) * R), this.v.set(-Math.sin(a) * w - Math.cos(a), 0.5, Math.cos(a) * w - Math.sin(a)).addScaledVector(this.vel, 0.6), 1.1);
    }
    this.bend -= dt;
    if (this.bend <= 0 && low) { this.bend = 1.5 - s; this.stage.terrain.ripple(f, 0.25 + s * 0.5); if (flying) this.fx.dust(this.p.set(f.x, this.stage.ground(f.x, f.z), f.z), 0.7); }
  }

  /** With water chosen, what you carry circles your waist: thick when you are full, a thread when you are nearly dry. */
  private updateSkin(on: boolean, time: number) {
    const full = this.stage.nature.reserve / this.stage.nature.capacity;
    if (!on || full < 0.03) { if (this.skin) { this.flows.release(this.skin); this.skin = null; } return; }
    const r = (this.skin ??= this.flows.ribbon('water', 30, 6)), f = this.stage.feet, h = f.y + (this.stage.head.y - f.y) * 0.52;
    for (let j = 0; j < r.n; j++) {
      const t = j / (r.n - 1), a = time * 1.7 - t * (2 + full * 3.4), rr = 0.62 + Math.sin(a * 2 + time) * 0.04;
      r.pts[j].set(f.x + Math.cos(a) * rr, h + Math.sin(a * 3 + time * 2.2) * 0.05 - 0.1, f.z + Math.sin(a) * rr);
      r.rad[j] = (0.018 + 0.035 * full) * (0.3 + 0.7 * Math.sin(Math.PI * Math.min(1, t + 0.05)));
      r.alp[j] = Math.min(1, t * 8, (1 - t) * 6); r.age[j] = 0;
    }
    r.commit(r.n);
  }

  update(dt: number, el: Element | null, flying: boolean, time: number) {
    this.seekIn -= dt;
    this.updateLifts(dt);
    this.updateWind(dt, el === 'air', flying);
    this.updateSkin(el === 'water', time);
  }

  reset() {
    this.lifts.length = 0;
    this.updateWind(0, false, false);
    this.updateSkin(false, 0);
    this.speed = 0;
    this.flame = null;
  }

  /** Flames licking up out of cracks, just before something erupts there. */
  kindle(at: THREE.Vector3, R: number) {
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * 6.28, r = Math.random() * R;
      this.p.set(at.x + Math.cos(a) * r, 0, at.z + Math.sin(a) * r); this.p.y = this.stage.ground(this.p.x, this.p.z) + 0.1;
      this.fx.flame.emit(this.p, this.v.set(0, 1.5 + Math.random() * 2, 0), this.c.setHSL(0.05, 1, 0.5), 0.4, { size: 0.5, grow: 0.6, drag: 1, alpha: 0.9, shape: i % 2 ? FLAME : CLOUD });
    }
  }
}
