import * as THREE from 'three';
import { golemParts, Horde, type PartDef } from './enemies';
import { Boss, type Move } from './boss';
import { TILE } from './atlas';

/**
 * The Warden of the Hollow. It is far too big for the hole in your wall, so it
 * comes in a piece at a time: an eye to the gap to see who is there, then a
 * fist. While it looks in, its eyes can be hit. While its arm is in the room,
 * so can that.
 */
const LILAC = new THREE.Color('#b48aff'), HOT = new THREE.Color('#ff9af0');
/** Where the hole is that it reaches through. */
export interface Gap { at: THREE.Vector3; into: THREE.Vector3; side: THREE.Vector3; floorY: number; shudder(k?: number): void }

function parts(): PartDef[] {
  const out = golemParts('#c080ff', true, { kit: 'titan', bright: 2.1, heat: 1.1, tint: '#a8a2d8' });
  for (const p of out) if (p.shape === 'eye') { p.core = true; p.size = [0.17, 0.085, 0.09]; p.glow = 2; }
  for (const s of [-1, 1]) out.push({ shape: 'gem', size: [0.16, 0.2, 0.12], pivot: [s * 0.68, 1.56, 0], offset: [0, -0.2, -0.16], joint: [0, -0.46, 0], tile: TILE.glow, tint: '#ff8af0', glow: 1.6, swing: s < 0 ? 'elbowL' : 'elbowR', core: true });
  return out;
}

export class Warden extends Boss {
  static gap: Gap | null = null;
  /** Where it stands beyond the wall: along it, how far back, and how far down its feet are. */
  private readonly now = { x: 0, back: 11, down: 7, turn: 0 };
  private to = { x: 0, back: 5, down: 4, turn: 0 };
  private quick = 2;
  private arm: 'armL' | 'armR' = 'armR';
  private readonly mark = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private reached = 0;

  constructor(horde: Horde, x: number, z: number, hp = 1500) {
    super(horde, 'warden', 2.5, hp, parts(), x, z, 2500, 200);
    this.give = 0.4;
    this.radius = 0.9;
    this.addBar(1.1);
    this.begin('come');
  }

  private get maw() { return Warden.gap!; }
  /** A point of the room, measured from the hole: along the wall, up from the floor, into the room. */
  private inRoom(x: number, y: number, z: number, out = new THREE.Vector3()) { const g = this.maw; return out.copy(g.at).setY(g.floorY + y).addScaledVector(g.side, x).addScaledVector(g.into, z); }
  private put(x: number, back: number, down: number, turn = 0, quick = 3) { this.to = { x, back, down, turn }; this.quick = quick; }
  /** Its face at the hole. */
  private look(quick = 2.6) { const f = this.v.subVectors(this.stage.head, this.maw.at).dot(this.maw.side); this.put(THREE.MathUtils.clamp(-f * 0.12, -0.2, 0.2), 1.75, 3.45, 0, quick); }
  /** The shoulder that is going to be used, in line with the hole. */
  private aimArm(back: number, quick = 4) { this.put(this.arm === 'armR' ? -1.7 : 1.7, back, 2.72, 0, quick); }

  protected resist(kind: string) { return kind === 'stone' || kind === 'impact' ? 1.1 : 1; }
  protected rest() { return this.phase > 1 ? 0.9 : 1.5; }
  protected onPhase() { this.stage.fx.sfx.at(this.maw.at).roar(); this.maw.shudder(1); this.say('The whole house shakes', '#c8a8ff'); this.begin('punch', 'punch', 'peer'); }
  protected plan(): string[] {
    const pick = <T,>(l: T[]) => l[Math.floor(Math.random() * l.length)];
    return this.phase === 1 ? pick([['punch', 'peer'], ['hurl', 'peer'], ['grope', 'peer']]) : pick([['punch', 'punch', 'peer'], ['hurl', 'punch', 'peer'], ['grope', 'punch', 'peer'], ['punch', 'hurl', 'peer']]);
  }
  protected roam(_dt: number) { this.put(Math.sin(this.time * 0.7) * 0.8, 4.2, 3.6, 0, 1.6); this.ease2(0.1, 0.1, 0); }

  /** Moves the arms and the back toward a pose. */
  private ease2(l: number, r: number, lean: number, k = 0.12) { const A = this.angles; A.armL += (l - A.armL) * k; A.armR += (r - A.armR) * k; this.lean += (lean - this.lean) * k; }

  protected readonly moves: Record<string, Move> = {
    /** Up out of the dark, one step at a time, until there is nothing in the hole but its face. */
    come: (t) => {
      const { fx } = this.stage;
      if (t < 3.4) this.put(Math.sin(t * 1.9) * 0.7, 11 - 2.3 * t, 7 - 1.05 * t, 0, 4); else this.look();
      const A = this.angles, s = Math.sin(t * 3.7); A.legL = t < 3.4 ? s * 0.5 : 0; A.legR = -A.legL; A.armL = -A.legL * 0.6; A.armR = A.legL * 0.6;
      for (const x of [0.5, 1.35, 2.2, 3.05]) if (this.at(x)) { fx.sfx.at(this.pos).boom(1.6); this.stage.shake(this.maw.at, 3 + x); this.maw.shudder(0.4); this.crumbs(3); }
      if (t > 3.4) this.lean += (0.3 - this.lean) * 0.08;
      A.head = t > 4 ? Math.sin(t * 2) * 0.08 : 0;
      if (this.at(4.7)) { fx.sfx.at(this.maw.at).roar(); fx.shock(this.maw.at, LILAC, 2.4, 0.6, 0.4); this.maw.shudder(1); this.stage.shake(this.maw.at, 6); this.crumbs(12); }
      return t > 6;
    },
    /** An eye to the gap. This is the time to hit it. */
    peer: (t) => {
      this.look(); this.ease2(0.25, 0.25, 0.3);
      this.angles.head = Math.sin(t * 1.4) * 0.12;
      if (this.at(0.7)) this.stage.fx.sfx.at(this.maw.at).growl(1.4);
      return t > (this.phase > 1 ? 2.8 : 3.8);
    },
    /** It draws back, and then there is a fist in the room. */
    punch: (t, dt) => {
      const { stage } = this, { fx } = stage, UP = this.nightmare ? 0.75 : 1.1;
      if (this.at(0)) { this.arm = Math.random() < 0.5 ? 'armL' : 'armR'; const f = this.v.subVectors(stage.feet, this.maw.at); this.inRoom(THREE.MathUtils.clamp(f.dot(this.maw.side), -0.55, 0.55), 0.02, THREE.MathUtils.clamp(f.dot(this.maw.into), 0.9, 1.45), this.mark); this.horde.telegraph(this.mark.clone(), 0.85, UP, '#c080ff'); fx.sfx.at(this.maw.at).charge(UP); }
      const other = this.arm === 'armR' ? 'armL' : 'armR', A = this.angles;
      A[other] += (0.2 - A[other]) * Math.min(1, dt * 6);
      this.strikeIn = t < UP ? UP - t : Infinity; this.strikeReach = 2.6;
      if (t < UP) { this.aimArm(3.3, 6); A[this.arm] += (0.7 - A[this.arm]) * Math.min(1, dt * 7); this.lean += (-0.1 - this.lean) * Math.min(1, dt * 5); return false; }
      const deep = this.v.subVectors(this.mark, this.maw.at).dot(this.maw.into), aside = this.v.dot(this.maw.side);
      if (t < UP + 1.5) {
        this.put((this.arm === 'armR' ? -1.7 : 1.7) + aside * 0.4, 2.15 - deep * 0.62, 2.45, THREE.MathUtils.clamp(aside * 0.3, -0.2, 0.2), 26);
        A[this.arm] += (-1.32 - A[this.arm]) * Math.min(1, dt * 26); this.lean += (0.16 - this.lean) * Math.min(1, dt * 20);
      }
      if (this.at(UP + 0.13)) {
        const m = this.mark; fx.shock(m, LILAC, 1.5, 0.35, 0.6); fx.debris(m, 14, 3, '#b8a8e0', 0.03, 0.8); fx.dust(m, 0.8); fx.sfx.at(m).boom(1.8); stage.shake(m, 7); this.maw.shudder(1); this.crumbs(8);
        if (Math.hypot(stage.feet.x - m.x, stage.feet.z - m.z) < 0.95) stage.onHurt(24, m);
        this.horde.shots.roll(m.clone(), 3.2, 4.2, 12, '#b48aff', this);
      }
      if (t > UP + 1.5) { this.aimArm(3.6, 4); A[this.arm] += (0.1 - A[this.arm]) * Math.min(1, dt * 4); }
      return t > UP + 2.3;
    },
    /** Feeling about for whoever is in there. */
    grope: (t, dt) => {
      const { stage } = this, A = this.angles;
      if (this.at(0)) { this.arm = Math.random() < 0.5 ? 'armL' : 'armR'; stage.fx.sfx.at(this.maw.at).growl(1); }
      if (t < 0.9) { this.aimArm(2.6, 5); A[this.arm] += (-1.3 - A[this.arm]) * Math.min(1, dt * 5); return false; }
      if (t < 4.2) {
        const s = Math.sin((t - 0.9) * 1.9); this.put((this.arm === 'armR' ? -1.7 : 1.7) - s * 0.5, 1.35, 2.62 + Math.sin(t * 3.1) * 0.12, s * 0.34, 6);
        A[this.arm] += (-1.42 + Math.sin(t * 2.7) * 0.12 - A[this.arm]) * Math.min(1, dt * 8); this.lean += (0.14 - this.lean) * Math.min(1, dt * 6);
        const p = this.fist(); if ((this.reached -= dt) < 0 && p.distanceTo(this.v.copy(stage.head).setY(stage.head.y - 0.35)) < 0.75) { this.reached = 1.1; stage.onHurt(14, p); stage.fx.sfx.at(p).boom(1); this.maw.shudder(0.6); }
        if (Math.random() < dt * 6) this.crumbs(1);
        return false;
      }
      this.aimArm(3.6, 4); A[this.arm] += (0.1 - A[this.arm]) * Math.min(1, dt * 4);
      return t > 4.8;
    },
    /** From further back, whatever is lying about out there. */
    hurl: (t) => {
      const n = this.phase > 1 ? 4 : 3, { stage } = this, A = this.angles;
      this.put(0, 5.4, 3.4, 0, 3);
      const k = ((t - 0.5) / 0.75) % 1; A.armR = t > 0.5 && t < 0.5 + n * 0.75 ? (k < 0.6 ? -3 * k / 0.6 : -3 + 2.4 * (k - 0.6) / 0.4) : A.armR * 0.9; A.armL *= 0.95;
      for (let i = 0; i < n; i++) if (this.at(0.5 + (i + 0.6) * 0.75)) {
        const from = this.inRoom((Math.random() - 0.5) * 0.5, 1.7, -1.6), aim = stage.head.clone(); aim.y -= 0.25; aim.addScaledVector(this.maw.side, (Math.random() - 0.5) * 0.5);
        this.horde.shots.lob(from, aim, 1.35, { damage: 12, blast: 0.9, size: 0.12, color: '#a090d8', rock: true, by: this, near: true, back: 110 });
        stage.fx.sfx.at(from).whoosh();
      }
      return t > 0.5 + n * 0.75 + 0.5;
    },
  };

  private fist() { const s = this.arm === 'armR' ? 1 : -1, p = this.parts.find((q) => q.def.swing === (s > 0 ? 'elbowR' : 'elbowL')); return p ? p.piece.pos : this.pos; }
  /** Bits of ceiling. */
  private crumbs(n: number) { for (let i = 0; i < n; i++) { const p = this.inRoom((Math.random() - 0.5) * 2, 2.1 + Math.random() * 0.2, 0.1 + Math.random() * 0.6); this.stage.fx.debris(p, 1, 0.6, '#e8e2d8', 0.02 + Math.random() * 0.03, 0.9); if (i % 3 === 0) this.stage.fx.dust(p, 0.4); } }

  protected reel(dt: number) {
    // it slumps against the hole, head hanging into the room
    this.put(Math.sin(this.time * 2) * 0.06, 1.45, 3.35, 0, 3); this.ease2(0.35, 0.35, 0.42); this.angles.head += (0.35 - this.angles.head) * Math.min(1, dt * 4);
  }
  protected hurt(amount: number, kind: string) { super.hurt(amount, kind); this.maw.shudder(0.25); }

  protected onDeath() {
    const { stage } = this, { fx } = stage, at = this.maw.at;
    fx.sfx.at(at).roar(); fx.sfx.at(at).boom(2.6); fx.shock(at, HOT, 3, 0.7, 0.5); stage.shake(at, 9); stage.slowMo(0.4, 1.2); this.maw.shudder(1); this.crumbs(20);
  }

  protected pose(dt: number) {
    const n = this.now, o = this.to, k = Math.min(1, dt * this.quick), g = this.maw;
    n.x += (o.x - n.x) * k; n.back += (o.back - n.back) * k; n.down += (o.down - n.down) * k; n.turn += (o.turn - n.turn) * k;
    this.root.copy(g.at).setY(g.floorY - n.down).addScaledVector(g.side, n.x).addScaledVector(g.into, -n.back);
    this.yaw = Math.atan2(g.into.x, g.into.z) + n.turn; this.lift = Math.sin(this.time * 1.3) * 0.03; this.knock.set(0, 0, 0);
    super.pose(dt);
  }
  /** Aim at whatever part of it is in the way. */
  protected centre(out: THREE.Vector3) { const h = this.parts.find((p) => p.def.swing === 'head'); if (this.move === 'punch' || this.move === 'grope') out.copy(this.fist()); else if (h) out.copy(h.piece.pos); else super.centre(out); }
  protected barSpot(out: THREE.Vector3) { this.inRoom(0, 2.42, 0.05, out); }
  perform(...m: string[]) { this.begin(...m); }
}
Horde.makers.warden = (h, x, z, hp) => new Warden(h, x, z, hp);
