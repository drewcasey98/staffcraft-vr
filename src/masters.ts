import * as THREE from 'three';
import { ease, Horde, part, type EnemyKind, type PartDef, type Swing } from './enemies';
import { ELBOW, folk, HEAD, HIPS, PALM, shoulder } from './folk';
import { Boss, onGround, type Move } from './boss';
import type { FlowStyle, Stream } from './flow';
import type { Stage } from './stage';
import type { Element } from './elements';
import type { Piece } from './pieces';
import { PLAY_RADIUS } from './terrain';
import { TILE } from './atlas';

/**
 * Four rivals, one for each element. They are your size, they fight with what
 * you fight with, and each has a ground of its own. Water beats fire, fire
 * beats air, air beats earth and earth beats water.
 */
export type MasterKind = 'ashka' | 'maren' | 'orrin' | 'sael';
interface Look { cloth: string; dark: string; trim: string; glow: string; trail: FlowStyle; scale: number }
const LOOKS: Record<Element, Look> = {
  fire: { cloth: '#c23a22', dark: '#5a1a16', trim: '#ffb84a', glow: '#ff7a1a', trail: 'fire', scale: 1.4 },
  water: { cloth: '#2f8fb8', dark: '#164a72', trim: '#dff4ff', glow: '#49c4ff', trail: 'water', scale: 1.4 },
  earth: { cloth: '#6f7a3c', dark: '#4a3a26', trim: '#c79352', glow: '#ffb040', trail: 'sand', scale: 1.7 },
  air: { cloth: '#b9b4dc', dark: '#6a64a0', trim: '#fff2c8', glow: '#c9b8ff', trail: 'air', scale: 1.35 },
};
/** Which brand of damage hurts each of them more, and which barely touches them. */
const WEAK: Record<Element, string[]> = { fire: ['water', 'ice'], water: ['stone', 'spark', 'bolt'], earth: ['air'], air: ['fire'] };
const PROOF: Record<Element, string[]> = { fire: ['fire'], water: ['water', 'ice'], earth: ['stone'], air: ['air', 'spark', 'bolt'] };

function parts(el: Element): PartDef[] {
  const L = LOOKS[el], C = TILE.cloth, G = TILE.golem, stone = { bright: 1.7, ember: L.glow, heat: 0.7 };
  const out: PartDef[] = [
    ...folk({ cloth: L.cloth, dark: L.dark, trim: L.trim, leather: el === 'earth' ? '#6a5236' : L.dark }),
    { shape: 'gem', size: [0.11, 0.13, 0.08], pivot: HIPS, offset: [0, 0.5, 0.19], tile: TILE.glow, tint: L.glow, glow: 1.6, swing: 'none', core: true },
    part('man.head', 'head', HEAD, C, { tint: L.dark }),
    part('man.mask', 'head', HEAD, TILE.marble, { tint: '#ffffff', move: [0, 0, 0.015] }), // a porcelain face
  ];
  for (const s of [-1, 1]) {
    const m = s < 0 ? '~' : '', elbow: Swing = s < 0 ? 'elbowL' : 'elbowR';
    out.push(
      // what they are about to throw, already in the palm
      { shape: 'eye', size: [0.1, 0.1, 0.1], pivot: shoulder(s), joint: ELBOW, offset: PALM, tile: TILE.glow, tint: L.glow, glow: 1.5, swing: elbow },
      { shape: 'eye', size: [0.06, 0.026, 0.05], pivot: HEAD, offset: [s * 0.056, 0.205, 0.145], tile: TILE.glow, tint: L.glow, glow: 2, swing: 'head', rot: [0, s * 0.3, s * 0.2] },
    );
    if (el !== 'water') out.push(
      part(`${m}man.tail`, 'cape', [s * 0.12, 0.86, -0.13], C, { tint: L.cloth, rot: [0.1, s * 0.25, s * 0.06], by: [1.15, 1.05, 1] }),
      part(`${m}man.tail`, 'hips', [s * 0.17, 0.86, 0.06], C, { tint: L.cloth, rot: [-0.05, s * 1.2, s * 0.12], by: [1, 0.85, 1] }));
  }
  if (el === 'fire') {
    // hair that burns, and shoulders that smoulder
    for (const [x, z, h, r, t] of [[0, 0.02, 0.5, 0, -0.25], [-0.07, -0.03, 0.42, 0.35, -0.4], [0.07, -0.03, 0.42, -0.35, -0.4], [-0.12, -0.06, 0.3, 0.75, -0.5], [0.12, -0.06, 0.3, -0.75, -0.5], [0, -0.11, 0.42, 0, -0.85]]) out.push({ shape: 'flame', size: [0.2, h, 0.19], pivot: HEAD, offset: [x - Math.sin(r) * h * 0.4, 0.33 + Math.cos(r) * h * 0.38, z + Math.sin(t) * h * 0.35], tile: TILE.glow, tint: '#ff9a3a', glow: 0.85, swing: 'head', rot: [t, 0, r] });
    for (const s of [-1, 1]) out.push(part(s < 0 ? '~iron.pauldron' : 'iron.pauldron', s < 0 ? 'armL' : 'armR', shoulder(s), TILE.steel, { tint: L.trim, by: 0.46, move: [s * 0.0, 0.0, 0] }));
  }
  if (el === 'water') out.push(
    part('hat.ice', 'head', HEAD, TILE.ice, { tint: '#d8f4ff', glow: 0.35, move: [0, 0.3, -0.06], by: [1.05, 1.15, 1.15] }),
    part('man.robe', 'hips', HIPS, C, { tint: L.cloth, by: [0.9, 0.96, 0.9] }),
    part('man.cape', 'cape', [0, 1.42, -0.13], C, { tint: L.trim, by: [1.1, 1.3, 1.1] }),
    part('man.mantle', 'none', [0, 1.4, -0.01], C, { tint: L.dark }));
  if (el === 'earth') {
    for (const s of [-1, 1]) {
      const m = s < 0 ? '~' : '', arm: Swing = s < 0 ? 'armL' : 'armR', side = s < 0 ? 'left' : 'right';
      out.push(
        part(`${m}golem.shard`, arm, shoulder(s), G, { ...stone, plate: side, by: 0.72, move: [s * 0.05, 0.08, 0], rot: [0, 0, -s * 0.35] }),
        part(`${m}golem.fist`, s < 0 ? 'elbowL' : 'elbowR', shoulder(s), G, { ...stone, joint: ELBOW, by: [0.62, 0.72, 0.62] }),
        part(`${m}golem.shard`, 'none', HIPS, G, { ...stone, plate: 'chest', by: [0.42, 0.5, 0.62], move: [s * 0.1, 0.5, 0.17], rot: [1.45, 0, s * 0.12] }));
    }
    out.push(part('hat.stone', 'head', HEAD, G, { ...stone, by: [0.9, 0.9, 0.95], move: [0, 0.03, -0.01] }),
      { shape: 'flame', size: [0.2, 0.42, 0.14], pivot: HEAD, offset: [0, -0.1, 0.13], tile: TILE.thatch, tint: '#8a6a42', swing: 'head', rot: [Math.PI - 0.15, 0, 0] });
  }
  if (el === 'air') {
    out.push(part('hat.straw', 'head', HEAD, TILE.thatch, { tint: '#fff0c8', move: [0, 0.25, 0], rot: [0.08, 0, 0] }), part('man.mantle', 'none', [0, 1.41, -0.01], C, { tint: L.trim, by: [0.92, 0.9, 0.95] }));
    for (const s of [-1, 1]) out.push(part(s < 0 ? '~man.scarf' : 'man.scarf', 'none', [s * 0.1, 1.44, -0.14], C, { tint: s < 0 ? '#ffd98a' : L.trim, rot: [0.12, s * 0.2, 0], by: [1.2, 1.4, s < 0 ? 1.15 : 0.9] }));
  }
  return out;
}

abstract class Master extends Boss {
  protected readonly look: Look;
  protected readonly glow: THREE.Color;
  protected orbit = Math.random() < 0.5 ? 1 : -1;
  protected range = 13;
  protected speed = 4.6;
  /** Metres off the ground it holds itself. */
  protected high = 0;
  protected mark = new THREE.Vector3();
  private step = 0;
  private evade = 2;
  private dash = new THREE.Vector3();
  private dashT = 0;
  protected jet: Stream | null = null;
  private lastFist: (THREE.Vector3 | null)[] = [null, null];

  constructor(horde: Horde, kind: EnemyKind, readonly el: Element, x: number, z: number, hp: number, readonly pace: number) {
    super(horde, kind, LOOKS[el].scale, hp, parts(el), x, z, 2500, 130);
    this.look = LOOKS[el];
    this.glow = new THREE.Color(this.look.glow);
    this.colossal = false;
    this.radius = 0.95;
    this.addBar(2.4);
  }

  readonly entrance = { long: 6.4, name: 3.1, again: 2.2 };
  private readonly berth = new THREE.Vector3();
  /** Each comes the way their element would: out of a fire, up on the water, together out of stones, down on the wind. */
  protected enter(t: number, dt: number) {
    const { stage } = this, { fx } = stage, A = this.angles, b = this.berth, V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), r = () => Math.random() - 0.5;
    if (!b.lengthSq()) b.copy(this.root).setY(Math.max(stage.ground(this.root.x, this.root.z), stage.terrain.waterLevel));
    this.root.copy(b);
    // a stance to be remembered in: the arms come up and round, and the last of it is a fist toward you
    const pose = ease(t, 2.6, 3.4), punch = ease(t, 4.7, 4.86) * (1 - ease(t, 5.6, 6.2));
    A.armL = -0.35 - 0.75 * pose; A.armR = 0.25 * pose - 1.85 * punch - 0.2; A.legL = -0.3 * pose; A.legR = 0.38 * pose; A.head = 0.45 * (1 - pose); this.lean = 0.1 * pose + 0.12 * punch;
    this.face(stage.feet, dt, 9);
    if (this.el === 'fire') {
      const k = ease(t, 0, 0.7) * (1 - ease(t, 2.2, 3)), back = 5 * (1 - ease(t, 1.5, 2.8)), f = this.forward();
      this.root.addScaledVector(f, -back); this.root.y = Math.max(stage.ground(this.root.x, this.root.z), stage.terrain.waterLevel);
      const walk = Math.sin(t * 6) * 0.55 * ease(t, 1.4, 1.7) * (1 - ease(t, 2.6, 2.9)); A.legL += walk; A.legR -= walk;
      const c = b.clone().addScaledVector(f, -5);
      for (let i = 0; i < 4; i++) if (Math.random() < k * dt * 60) { const a = Math.random() * 6.28, q = 1.7; fx.flame.emit(V(c.x + Math.cos(a) * q, c.y, c.z + Math.sin(a) * q), V(-Math.sin(a) * 3, 5 + Math.random() * 4, Math.cos(a) * 3), this.glow, 1, { size: 0.9, grow: 1.2 }); }
      if (k > 0.05) fx.glowAt(c.clone().setY(c.y + 1.6), this.glow, 4 * k);
      this.lift = t < 1.4 ? -9 : 0; // not there until the fire is
    } else if (this.el === 'water') {
      const up = ease(t, 1.2, 2.3), down = ease(t, 2.6, 3.6), h = 5.2 * up * (1 - down) + this.high * down;
      this.lift = -4 * (1 - up) + h;
      this.yaw += (1 - ease(t, 1.6, 3)) * dt * 9;
      for (let i = 0; i < 6; i++) if (t < 3.4 && Math.random() < dt * 60 * (0.3 + up)) { const a = Math.random() * 6.28, q = 1.1 + 0.6 * Math.random(); fx.glow.emit(V(b.x + Math.cos(a) * q, b.y, b.z + Math.sin(a) * q), V(-Math.sin(a) * 3.5, 3 + 1.6 * h + Math.random() * 2, Math.cos(a) * 3.5), this.glow, 0.9, { size: 0.16, gravity: -9 }); }
      if (t < 3.4 && Math.random() < dt * 14) fx.smoke.emit(V(b.x + r() * 3, b.y, b.z + r() * 3), V(r(), 2 + h * 0.4, r()), this.glow, 0.9, { size: 1, grow: 1.6, alpha: 0.25 });
    } else if (this.el === 'earth') {
      const up = ease(t, 1.4, 2.5);
      this.lift = -this.height * (1 - up);
      if (t < 2.6 && Math.random() < dt * 26) fx.dust(V(b.x + r() * 5, b.y + 0.2, b.z + r() * 5), 2);
      if (t < 2.5 && Math.random() < dt * 12) fx.debris(V(b.x + r() * 4, b.y + 0.2, b.z + r() * 4), 4, 6, '#8a7a5c', 0.24);
      const step = ease(t, 4.2, 4.6) * (1 - ease(t, 4.72, 4.82)); A.legL -= 0.8 * step;
    } else {
      const down = 1 - (1 - THREE.MathUtils.clamp((t - 0.5) / 2.5, 0, 1)) ** 2.4;
      this.lift = 26 * (1 - down) + this.high;
      this.yaw += (1 - ease(t, 1.8, 3)) * dt * 14;
      A.armL = -1.5 + 0.5 * pose; A.legL = A.legR = 0.35 * (1 - pose);
      if (t < 3.2) for (let i = 0; i < 2; i++) if (Math.random() < dt * 40) { const a = t * 9 + i * 3.14, q = 2.4; fx.smoke.emit(V(b.x + Math.cos(a) * q, b.y + this.lift + r() * 5, b.z + Math.sin(a) * q), V(-Math.sin(a) * 7, -1, Math.cos(a) * 7), this.glow, 0.7, { size: 0.5, grow: 1.8, alpha: 0.22 }); }
    }
    const from = this.pos.clone();
    if (this.cue(0.1)) { if (this.el === 'earth') fx.sfx.at(b).rumble(2.6, 0.8); else fx.sfx.at(b).whoosh(); }
    if (this.cue(this.el === 'air' ? 2.5 : 1.45)) {
      fx.shock(b, this.glow, 6, 0.5, 0.45); stage.shake(b, 3); fx.sfx.at(b)[this.el === 'earth' ? 'boom' : 'whoosh'](2);
      if (this.el === 'earth') stage.terrain.ripple(b, 1.4);
    }
    if (this.cue(4.8)) {
      fx.shock(from, this.glow, 8, 0.55, 0.5); fx.sfx.at(from).boom(1.5); fx.sfx.at(from).cast(); stage.shake(b, 3);
      if (this.el === 'earth') stage.terrain.ripple(b, 1.6);
      const f = this.forward();
      for (let i = 0; i < 34; i++) { const v = f.clone().multiplyScalar(6 + Math.random() * 9).add(V(r() * 5, r() * 4 + 1, r() * 5)); if (this.el === 'fire') fx.flame.emit(from.clone(), v, this.glow, 0.7, { size: 0.6, grow: 1.4, drag: 2 }); else fx.glow.emit(from.clone(), v, this.glow, 0.9, { size: 0.13, drag: 1.5, gravity: this.el === 'air' ? 0 : -6 }); }
    }
    this.hands();
  }
  protected entered() { super.entered(); this.lift = Math.max(0, this.lift); }

  protected get turns() { return [0.68, 0.36]; }
  protected rest() { return (this.nightmare ? [1.5, 1.1, 0.7] : [2.6, 2, 1.5])[this.phase - 1] / this.pace; }
  protected resist(kind: string) { return WEAK[this.el].includes(kind) ? 1.6 : PROOF[this.el].includes(kind) ? 0.35 : 1; }
  protected winds(): string { return ''; }

  /** The fist's place in the world, from the piece it is. */
  protected fist(i: number, out = new THREE.Vector3()) {
    const p = this.parts.find((q) => q.def.swing === (i ? 'elbowR' : 'elbowL') && q.def.glow);
    return p ? out.copy(p.piece.pos) : out.copy(this.pos);
  }

  protected hurt(amount: number, kind: string) {
    super.hurt(amount, kind);
    // a big hit is answered by getting out of the way of the next one
    if (amount > 14 && this.evade <= 0 && this.stun <= 0 && this.frozen <= 0 && !this.move) { this.slip(); this.evade = this.nightmare ? 1.6 : 3; }
  }

  /** A burst of speed to one side, leaving a streak of the element behind. */
  protected slip(to?: THREE.Vector3) {
    const f = this.stage.feet;
    if (to) this.dash.subVectors(to, this.root).setY(0).divideScalar(0.28);
    else { this.orbit = -this.orbit; this.dash.set(-(this.root.z - f.z), 0, this.root.x - f.x).normalize().multiplyScalar(22 * this.orbit); }
    this.dashT = 0.28;
    const a = this.pos.clone(), d = this.dash.clone().multiplyScalar(0.28);
    for (let i = 0; i < 3; i++) this.stage.fx.flows.play({
      style: this.look.trail, dur: 0.6, points: 12, sides: 5,
      path: (t, k, p) => { const s = Math.min(1, k * 2.4) * (1 - t * 0.7); p.copy(a).addScaledVector(d, s).setY(a.y + (i - 1) * 0.6 + Math.sin(t * 6 + i * 2) * 0.2); },
      radius: (t, k) => 0.24 * (1 - t * 0.7) * (1 - k * 0.6), alpha: (_t, k) => Math.min(1, (1 - k) * 2), age: (t, k) => k * 0.6 + t * 0.2,
    });
    this.stage.fx.sfx.at(this.pos).whoosh();
  }

  protected think(dt: number) {
    this.evade -= dt;
    if (this.dashT > 0) { this.dashT -= dt; this.root.addScaledVector(this.dash, dt); }
    const lim = (PLAY_RADIUS - 2) / Math.max(1, Math.hypot(this.root.x, this.root.z));
    if (lim < 1) { this.root.x *= lim; this.root.z *= lim; }
    this.root.y = Math.max(this.stage.ground(this.root.x, this.root.z), this.stage.terrain.waterLevel);
    super.think(dt);
    if (this.move !== 'winded') this.lift += (this.high + (this.high > 0.1 ? Math.sin(this.time * 2) * 0.15 : 0) - this.lift) * Math.min(1, dt * 5);
    this.hands();
  }

  protected reeling() { super.reeling(); this.endJet(); this.high = 0; }
  protected reel(dt: number) { super.reel(dt); this.lift += (0 - this.lift) * Math.min(1, dt * 6); this.root.y = Math.max(this.stage.ground(this.root.x, this.root.z), this.stage.terrain.waterLevel); }
  protected endJet() { this.jet?.stop(); this.jet = null; }

  /** Their element trails from both fists. */
  private hands() {
    for (let i = 0; i < 2; i++) {
      const p = this.fist(i), was = this.lastFist[i], fx = this.stage.fx;
      if (was && Math.random() < 0.6) {
        const v = new THREE.Vector3(0, this.el === 'fire' ? 1.4 : this.el === 'water' ? -0.8 : 0.3, 0);
        if (this.el === 'fire') fx.flame.emit(p, v, this.glow, 0.4, { size: 0.3, grow: 1.1 });
        else if (this.el === 'earth') fx.smoke.emit(p, v, this.glow, 0.6, { size: 0.16, grow: 1.6, alpha: 0.35 });
        else fx.glow.emit(p, v, this.glow, 0.5, { size: 0.09, gravity: this.el === 'water' ? -5 : 0 });
      }
      (this.lastFist[i] ??= new THREE.Vector3()).copy(p);
    }
  }

  protected roam(dt: number, dist: number) {
    const f = this.stage.feet, A = this.angles, dx = (this.root.x - f.x) / (dist || 1), dz = (this.root.z - f.z) / (dist || 1);
    const v = this.speed * this.pace, inward = THREE.MathUtils.clamp((this.range - dist) * 0.8, -v * 1.6, v);
    this.root.x += (-dz * v * this.orbit + dx * inward) * dt;
    this.root.z += (dx * v * this.orbit + dz * inward) * dt;
    this.face(f, dt, 7);
    this.step += dt * v * 1.7;
    const k = Math.min(1, dt * 8), walk = this.high > 0.1 ? 0.12 : 0.6;
    A.legL += (Math.sin(this.step) * walk - A.legL) * k; A.legR += (-Math.sin(this.step) * walk - A.legR) * k;
    A.armL += (-0.95 + Math.sin(this.time * 2) * 0.12 - A.armL) * k; A.armR += (-0.7 - Math.sin(this.time * 2.3) * 0.12 - A.armR) * k; A.head *= 1 - k;
    this.lean += (0.12 - this.lean) * k;
  }

  protected guardStance(dt: number) { const A = this.angles, k = Math.min(1, dt * 10); A.legL += (-0.35 - A.legL) * k; A.legR += (0.4 - A.legR) * k; }

  /** Quick shots off alternating fists. `beat` are the moments, in seconds. */
  protected jabs(t: number, dt: number, beat: number[], speed: number, o: { damage: number; size: number; color: string; arrow?: boolean; spread?: number; fan?: number }) {
    const A = this.angles, end = beat[beat.length - 1] + 0.35;
    if (this.at(0)) this.stage.fx.sfx.at(this.pos).charge(0.3);
    this.face(this.stage.feet, dt, 7);
    this.guardStance(dt);
    beat.forEach((b, i) => {
      const arm = i % 2 ? 'armL' : 'armR', near = t - b;
      if (near > -0.18 && near < 0.2) A[arm] = near < 0 ? 0.4 : -1.65;
      else if (near >= 0.2 && near < 0.4) A[arm] += (-0.9 - A[arm]) * Math.min(1, dt * 12);
      if (!this.at(b)) return;
      const from = this.fist(i % 2 ? 0 : 1).addScaledVector(this.forward(), 0.4), to = this.stage.head.clone();
      to.y -= 0.35;
      const a = o.fan ? (i - (beat.length - 1) / 2) * o.fan : (Math.random() - 0.5) * (o.spread ?? 0.06);
      to.sub(from).applyAxisAngle(new THREE.Vector3(0, 1, 0), a).add(from);
      this.horde.shots.fire(from, to, speed * this.pace, { damage: o.damage, blast: 1.8, size: o.size, color: o.color, by: this, back: 110, arrow: o.arrow });
      this.stage.fx.sfx.at(from).cast();
    });
    return t > end;
  }

  protected onPhase(n: number) {
    const s = this.stage;
    this.endJet();
    s.fx.shock(this.pos, this.glow, 9, 0.6, 0.5);
    s.fx.sfx.at(this.pos).roar();
    this.say(this.lines[n - 2], this.look.trim);
    this.begin(...this.opener(n));
  }
  /** What they say as each phase begins, and what they do. */
  protected abstract lines: string[];
  protected abstract opener(n: number): string[];

  protected onDeath() {
    this.endJet();
    const s = this.stage;
    s.hitStop(0.12);
    s.slowMo(0.4, 1.2);
    s.fx.shock(this.pos, this.glow, 9, 0.7, 0.8);
    s.fx.sparks(this.pos, this.glow, 120, 9);
    s.fx.sfx.enemyDie();
  }
  dispose() { this.endJet(); super.dispose(); }

  /** Marks the ground where the player stands and brings something down (or up) there a moment later. */
  protected under(delay: number, r: number, damage: number, at: THREE.Vector3, how: (p: THREE.Vector3) => void) {
    this.horde.telegraph(at, r, delay, this.look.glow);
    this.stage.after(delay, () => {
      if (!this.alive) return;
      this.stage.blast(at.clone().setY(at.y + 0.3), { radius: r, strength: 7, breakRadius: 1.1, maxBreak: 5, hurtPlayer: this.stage.feet.y < at.y + 5 ? damage : 0.01, fx: 0.35, color: this.glow, smoke: false });
      how(at);
    });
  }
  protected spot(x: number, z: number) { return onGround(this.stage, x, z).setY(Math.max(this.stage.ground(x, z), this.stage.terrain.waterLevel)); }
}

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** Fire: always coming forward. Jabs, a whip as long as a cart, and a leap that ends in flames. */
class Ashka extends Master {
  protected lines = ['Now it gets warm', 'Everything I have'];
  constructor(h: Horde, x: number, z: number, hp: number, pace: number) { super(h, 'ashka', 'fire', x, z, hp, pace); this.range = 9; this.speed = 5.4; this.burning = true; }
  private burning: boolean;
  protected opener(n: number) { return n === 2 ? ['breath', 'whip'] : ['leap', 'jabs', 'leap']; }
  protected plan(dist: number) {
    if (this.phase === 1) return pick(dist < 11 ? [['whip'], ['jabs'], ['jabs', 'whip']] : [['jabs'], ['leap']]);
    if (this.phase === 2) return pick([['jabs', 'whip'], ['breath'], ['leap', 'whip'], ['ring', 'jabs']]);
    return pick([['jabs', 'leap', 'whip'], ['breath', 'ring'], ['leap', 'leap', 'jabs'], ['ring', 'whip', 'breath']]);
  }
  protected readonly moves: Record<string, Move> = {
    winded: this.winded,
    jabs: (t, dt) => this.jabs(t, dt, this.phase > 1 ? [0.4, 0.62, 1.05, 1.25, 1.7] : [0.45, 0.75, 1.3], 19, { damage: 10, size: 0.26, color: '#ff8a2a' }),
    /** A long lash across at waist height: duck under it, jump it, or cut it. */
    whip: (t, dt) => {
      const s = this.stage, A = this.angles, up = 0.8, reach = 12;
      if (this.at(0)) { s.fx.sfx.at(this.pos).warn(); this.orbit = -this.orbit; }
      this.face(s.feet, dt, t < up ? 7 : 1);
      this.guardStance(dt);
      this.strikeIn = up + 0.12 - t; this.strikeReach = reach;
      A.armR = t < up ? -2.6 + Math.sin(t * 20) * 0.1 : -1.4; A.armL = -0.5;
      if (this.at(up)) {
        const from = this.fist(1), yaw = this.yaw, dir = this.orbit, y0 = s.feet.y + 1.05;
        for (let i = 0; i < 2; i++) s.fx.flows.play({
          style: 'fire', dur: 0.55, points: 26, sides: 6, delay: i * 0.03,
          path: (q, k, p) => { const a = yaw + dir * (-1.3 + 2.9 * Math.min(1, k * 1.7) - q * 0.75), r = 0.4 + q * reach; p.set(from.x + Math.sin(a) * r, THREE.MathUtils.lerp(from.y, y0, Math.min(1, q * 2)) + Math.sin(q * 9 - k * 14) * 0.18, from.z + Math.cos(a) * r); },
          radius: (q, k) => (0.3 - q * 0.17) * (1 - k * 0.5), alpha: (_q, k) => Math.min(1, (1 - k) * 2.2), age: (q, k) => k * 0.5 + q * 0.2,
        });
        s.fx.sfx.at(from).blade();
      }
      if (this.at(up + 0.13)) {
        const f = s.feet, d = Math.hypot(f.x - this.root.x, f.z - this.root.z), ducked = s.head.y - s.feet.y < 1.15, over = s.feet.y > s.ground(f.x, f.z) + 0.8;
        if (this.strikeIn < 0.1 && d < reach + 0.5 && !ducked && !over) s.onHurt(20, this.pos); else if (d < reach) s.onHaptic(0.4, 80);
        this.strikeIn = Infinity;
        s.terrain.burn(this.root.clone().addScaledVector(this.forward(), Math.min(d, reach) * 0.7), 1.6, 0.7);
      }
      if (t > up + 0.13) this.strikeIn = Infinity;
      return t > up + 0.55;
    },
    /** Straight up on two jets, then down on your head. */
    leap: (t, dt) => {
      const s = this.stage, A = this.angles, up = 0.6, hang = 1.2, land = 1.55;
      if (this.at(0)) { s.fx.sfx.at(this.pos).growl(0.5); s.fx.dust(this.root, 2); }
      if (t < hang) { this.high = 9 * Math.min(1, t / up); this.mark.copy(s.feet); if (this.at(up)) this.horde.telegraph(this.mark, 3.6, land - up, '#ff7a1a'); }
      if (t > up && t < land) for (let i = 0; i < 2; i++) s.fx.flame.emit(this.root.clone().setY(this.root.y + this.lift), new THREE.Vector3(Math.random() - 0.5, -7, Math.random() - 0.5), this.glow, 0.4, { size: 0.5, grow: 1.4 });
      if (this.at(up)) this.mark.copy(s.feet);
      this.strikeIn = land - t; this.strikeReach = 4;
      A.armL = A.armR = t < hang ? -2.6 : -0.8; A.legL = -0.7; A.legR = 0.5;
      if (t >= hang && t < land) { const k = Math.min(1, dt / Math.max(dt, land - t)); this.root.x += (this.mark.x - this.root.x) * k * 0.7; this.root.z += (this.mark.z - this.root.z) * k * 0.7; this.high = 9 * Math.max(0, 1 - (t - hang) / (land - hang)); this.lift = this.high; }
      if (this.at(land)) {
        this.high = this.lift = 0;
        this.strikeIn = Infinity;
        s.blast(this.root.clone().setY(this.root.y + 0.4), { radius: 4, strength: 11, breakRadius: 1.8, maxBreak: 9, hurtPlayer: 24, fx: 1.1, color: this.glow, burn: 3 });
        s.nature.ignite(this.root, 3.4, 0.8);
        // and back out of arm's reach
        this.slip(this.root.clone().addScaledVector(this.forward(), -6));
      }
      return t > land + 0.55;
    },
    /** A stream of fire that follows you, but turns slowly: outrun it, or block the line. */
    breath: (t, dt) => {
      const s = this.stage, A = this.angles, up = 0.8, end = 3.1;
      if (this.at(0)) { s.fx.sfx.at(this.pos).charge(0.7); this.mark.copy(s.head); }
      this.guardStance(dt);
      A.armL = A.armR = t < up ? 0.5 : -1.5;
      this.face(this.mark, dt, 9);
      if (t < up) { this.mark.copy(s.head); return false; }
      const from = this.fist(0).add(this.fist(1)).multiplyScalar(0.5).addScaledVector(this.forward(), 0.3);
      // the aim swings after them at a steady pace
      const to = s.head.clone().setY(s.head.y - 0.4), gap = to.sub(this.mark), d = gap.length();
      this.mark.addScaledVector(gap, Math.min(1, (4.6 * this.pace * dt) / (d || 1)));
      const dir = this.mark.clone().sub(from).normalize();
      this.jet ??= s.fx.flows.stream({ style: 'fire', life: 0.62, speed: 24, radius: 0.16, grow: 5, strands: 3, spread: 0.32, twist: 5, spin: 8 });
      const wall = s.physics.raycast(from.clone().addScaledVector(dir, 1.2), dir, 15), len = wall && !wall.piece?.owner ? wall.distance + 1.2 : 16;
      this.jet.cut = len;
      this.jet.feed(from, dir);
      const tip = from.clone().addScaledVector(dir, len);
      if (Math.random() < dt * 9) { this.burnAlong(from, tip, 0.55, 9); if (len < 15) { s.terrain.burn(tip, 1.4, 0.6); s.physics.explode(tip, 1.4, 4, { breakRadius: 0.6, maxBreak: 2, damage: 0 }); } }
      if (Math.random() < dt * 5) s.fx.sfx.at(from).whoosh();
      if (t > end) { this.endJet(); return true; }
      return false;
    },
    /** A hoop of fire rolling out along the ground. */
    ring: (t, dt) => {
      const s = this.stage, A = this.angles, up = 0.75;
      this.guardStance(dt);
      A.armL = A.armR = t < up ? -2.9 * (t / up) : -0.3;
      if (this.at(0)) s.fx.sfx.at(this.pos).growl(0.6);
      for (const [i, m] of (this.phase > 2 ? [0, 0.6] : [0]).entries()) if (this.at(up + m)) { this.horde.shots.roll(this.root, 13, 26, 14, '#ff8a20', this); s.fx.sfx.at(this.pos).boom(1.2); if (!i) s.nature.ignite(this.root, 4, 0.7); }
      return t > up + 1.1;
    },
  };
  update(dt: number) {
    super.update(dt);
    const v = new THREE.Vector3();
    for (const c of coals) if (!c.gone && c.kind === 'fixed' && Math.random() < dt * 14) this.stage.fx.flame.emit(v.copy(c.pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.2, (Math.random() - 0.5) * 0.5)), new THREE.Vector3(0, 1.8, 0), this.glow, 0.7, { size: 0.55, grow: 1.1 });
  }
  protected roam(dt: number, dist: number) { super.roam(dt, dist); if (this.burning && Math.random() < dt * 5) this.stage.terrain.burn(this.root, 0.7, 0.5); }
}

/** Water: never where you left her. Ice from range, the lake from below. */
class Maren extends Master {
  protected lines = ['The tide is turning', 'Drown, then'];
  constructor(h: Horde, x: number, z: number, hp: number, pace: number) { super(h, 'maren', 'water', x, z, hp, pace); this.range = 15; this.high = 0.35; this.speed = 5; }
  protected opener(n: number) { return n === 2 ? ['tide', 'lances'] : ['mist', 'geysers', 'tide']; }
  protected plan(dist: number) {
    if (dist < 7) return ['mist', 'lances'];
    if (this.phase === 1) return pick([['lances'], ['geysers'], ['tide']]);
    if (this.phase === 2) return pick([['lances', 'geysers'], ['tide', 'lances'], ['orb'], ['mist', 'lances']]);
    return pick([['geysers', 'tide', 'lances'], ['orb', 'mist', 'lances'], ['tide', 'tide', 'geysers']]);
  }
  protected reeling() { super.reeling(); this.high = 0.35; }
  protected readonly moves: Record<string, Move> = {
    winded: this.winded,
    /** Splinters of ice form in a fan behind her and leave one by one. */
    lances: (t, dt) => {
      const s = this.stage, n = this.phase > 1 ? 7 : 5, A = this.angles;
      this.face(s.feet, dt, 7);
      A.armL = A.armR = t < 0.7 ? -2.2 * (t / 0.7) : -1.5;
      if (this.at(0)) s.fx.sfx.at(this.pos).ice();
      const side = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), at = (i: number) => { const a = (i - (n - 1) / 2) * 0.42; return this.pos.clone().addScaledVector(side, Math.sin(a) * 2).add(new THREE.Vector3(0, 0.9 + Math.cos(a) * 1.2, 0)); };
      for (let i = 0; i < n; i++) {
        const go = 0.75 + i * 0.2;
        if (t < go) { if (t > i * 0.09) { const p = at(i), d = s.head.clone().sub(p).normalize(); s.fx.segs.line(p.clone().addScaledVector(d, -0.35), p.clone().addScaledVector(d, 0.45), 0.06, FROST); } }
        else if (this.at(go)) { const p = at(i); this.horde.shots.fire(p, s.head.clone().setY(s.head.y - 0.35), 25 * this.pace, { damage: 8, blast: 1, size: 0.15, color: '#9fe4ff', arrow: true, by: this, back: 90 }); s.fx.sfx.at(p).ice(); }
      }
      return t > 0.75 + n * 0.2 + 0.2;
    },
    /** A wall of water comes at you: rise above it or break it. */
    tide: (t, dt) => {
      const s = this.stage, A = this.angles, up = 0.9;
      this.guardStance(dt); this.face(s.feet, dt, 5);
      A.armL = A.armR = t < up ? 0.6 : -2.2;
      if (this.at(0)) s.fx.sfx.at(this.pos).rumble(1, 0.6);
      if (this.at(up)) {
        this.horde.shots.roll(this.root, 11, 34, 17, '#3aa8f0', this);
        s.fx.sfx.at(this.pos).boom(1);
        const o = this.root.clone(), f = this.forward();
        for (let r = 3; r < 30; r += 4) s.after(r / 11, () => { if (this.alive) s.nature.wet(o.clone().addScaledVector(f, r), 3.5); });
        for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; s.fx.flows.play({ style: 'water', dur: 1.5, points: 16, sides: 6, path: (q, k, p) => { const b = a + q * 1.15, r = 1 + k * 16; p.set(o.x + Math.cos(b) * r, s.ground(o.x + Math.cos(b) * r, o.z + Math.sin(b) * r) + 0.7 + Math.sin(q * 3.1) * 0.7, o.z + Math.sin(b) * r); }, radius: (q, k) => 0.5 * Math.sin(q * 3.14) * (1 - k * 0.4), alpha: (_q, k) => Math.min(1, (1 - k) * 2), age: (_q, k) => k * 0.6 }); }
      }
      return t > up + 0.9;
    },
    /** Three spouts, each where you are when it is called. */
    geysers: (t, dt) => {
      const s = this.stage, A = this.angles, n = this.phase > 1 ? 4 : 3;
      this.face(s.feet, dt, 5);
      A.armR = -1.2 - Math.sin(t * 9) * 0.6; A.armL = -1.2 + Math.sin(t * 9) * 0.6;
      for (let i = 0; i < n; i++) if (this.at(0.25 + i * 0.5)) this.under(0.95, 2.3, 15, this.spot(s.feet.x, s.feet.z), (p) => {
        s.nature.wet(p, 3);
        s.fx.sfx.at(p).whoosh();
        for (let j = 0; j < 3; j++) { const h = 6 + Math.random() * 2, ph = j * 2.1; s.fx.flows.play({ style: 'water', dur: 1, points: 16, sides: 6, path: (q, k, o) => { const a = ph + q * 5 + k * 6, r = 0.5 + q * 0.7; o.set(p.x + Math.cos(a) * r, p.y + q * h * Math.min(1, k * 5), p.z + Math.sin(a) * r); }, radius: (q, k) => 0.42 * (1 - q * 0.5) * (1 - k), alpha: (_q, k) => Math.min(1, (1 - k) * 2), age: (q, k) => k * 0.5 + q * 0.2 }); }
      });
      return t > 0.25 + n * 0.5 + 0.5;
    },
    /** Falls apart into spray and stands up again somewhere else. */
    mist: (t) => {
      const s = this.stage;
      if (this.at(0)) this.burst();
      if (t < 0.55) this.lift = -30;
      if (this.at(0.5)) { const a = Math.atan2(this.root.z - s.feet.z, this.root.x - s.feet.x) + this.orbit * (1.2 + Math.random()), r = 13 + Math.random() * 4; this.root.set(s.feet.x + Math.cos(a) * r, 0, s.feet.z + Math.sin(a) * r); this.root.y = this.spot(this.root.x, this.root.z).y; }
      if (this.at(0.55)) { this.lift = 0.35; this.yaw = Math.atan2(s.feet.x - this.root.x, s.feet.z - this.root.z); this.pose(0); this.burst(); }
      return t > 0.8;
    },
    /** One great drop that follows you. It can be sent back. */
    orb: (t, dt) => {
      const s = this.stage, A = this.angles;
      this.face(s.feet, dt, 6);
      A.armL = A.armR = t < 1 ? -3 : -1.4;
      const o = this.pos.clone().setY(this.pos.y + 2.4);
      if (this.at(0)) s.fx.sfx.at(o).charge(0.9);
      if (t < 1 && Math.random() < dt * 60) { const p = o.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(2)); s.fx.glow.emit(p, o.clone().sub(p).multiplyScalar(2), this.glow, 0.5, { size: 0.12 }); }
      if (this.at(1)) this.horde.shots.fire(o, s.head, 11 * this.pace, { damage: 20, blast: 3, size: 0.6, color: '#49b8ff', homing: 1.2, big: true, back: 220, by: this });
      return t > 1.5;
    },
  };
  private burst() {
    const s = this.stage, p = this.root.clone().setY(this.root.y + 1.4);
    s.fx.glow.burst(p, 60, 5, this.glow, 0.7, { size: 0.1, gravity: -7 });
    for (let i = 0; i < 8; i++) s.fx.smoke.emit(p, new THREE.Vector3().randomDirection().multiplyScalar(2), FROST, 1, { size: 0.9, grow: 1.6, alpha: 0.3, drag: 1.5 });
    s.nature.wet(this.root, 2);
    s.fx.sfx.at(p).whoosh();
  }
}
const FROST = new THREE.Color('#d6f2ff');

/** Earth: armored, patient and close. Break what he wears before he puts it back on. */
class Orrin extends Master {
  protected lines = ['The ground is mine', 'Stand, or be buried'];
  constructor(h: Horde, x: number, z: number, hp: number, pace: number) { super(h, 'orrin', 'earth', x, z, hp, pace); this.range = 11; this.speed = 2.6; this.cover = ['chest']; this.dress(); }
  private dress() { this.armor('chest', 220); this.armor('left', 130); this.armor('right', 130); }
  protected opener(n: number) { return n === 2 ? ['quake', 'boulders'] : ['pillars', 'charge', 'quake']; }
  protected plan(dist: number) {
    const far = dist > 12;
    if (this.phase === 1) return pick(far ? [['boulders'], ['spikes'], ['charge']] : [['quake'], ['spikes'], ['charge']]);
    if (this.phase === 2) return pick([['spikes', 'boulders'], ['charge', 'quake'], ['pillars', 'boulders']]);
    return pick([['pillars', 'spikes', 'charge'], ['quake', 'quake', 'boulders'], ['charge', 'charge', 'quake']]);
  }
  protected readonly moves: Record<string, Move> = {
    winded: this.winded,
    /** He stamps, stones jump out of the ground, and he throws them one after another. */
    boulders: (t, dt) => {
      const s = this.stage, A = this.angles, n = this.phase + 1;
      this.face(s.feet, dt, 5); this.guardStance(dt);
      const side = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), at = (i: number) => this.root.clone().addScaledVector(side, (i - (n - 1) / 2) * 1.8).addScaledVector(this.forward(), 1.6);
      if (this.at(0)) { s.shake(this.root, 4); s.fx.sfx.at(this.pos).boom(1.2); for (let i = 0; i < n; i++) { s.fx.debris(at(i), 10, 5, '#7a6248', 0.16, 1); s.terrain.dig(at(i), 0.9, 0.35); } }
      for (let i = 0; i < n; i++) {
        const go = 0.8 + i * 0.45, p = at(i);
        p.y += 2.6 * Math.min(1, t / 0.5);
        if (t < go && Math.random() < 0.7) s.fx.debris(p, 1, 0.6, '#7a6a58', 0.4, 0.1);
        if (!this.at(go)) continue;
        A[i % 2 ? 'armL' : 'armR'] = -1.7;
        const d = p.distanceTo(s.head);
        this.horde.shots.lob(p, s.head.clone().setY(s.feet.y + 0.9), 0.75 + d / 30, { damage: 15, blast: 2.4, size: 0.5, color: '#c9a56a', rock: true, by: this, back: 160 });
        s.fx.sfx.at(p).whoosh();
      }
      A.armL += (-0.9 - A.armL) * Math.min(1, dt * 5); A.armR += (-0.9 - A.armR) * Math.min(1, dt * 5);
      return t > 0.8 + n * 0.45 + 0.2;
    },
    /** A line of stone teeth breaks out of the ground toward you. */
    spikes: (t, dt) => {
      const s = this.stage, A = this.angles, up = 0.85, n = 8;
      if (this.at(0)) { this.mark.copy(s.feet); s.fx.sfx.at(this.pos).warn(); }
      const dx = this.mark.x - this.root.x, dz = this.mark.z - this.root.z, d = Math.hypot(dx, dz) || 1, gap = Math.max(1.8, (d + 3) / n);
      const at = (i: number) => this.spot(this.root.x + (dx / d) * (2 + i * gap), this.root.z + (dz / d) * (2 + i * gap));
      this.face(this.mark, dt, 6); this.guardStance(dt);
      A.armR = t < up ? -2.8 : -0.4; A.armL = -0.6;
      this.strikeIn = Math.max(0, up - t); this.strikeReach = 5;
      if (this.at(0)) for (let i = 0; i < n; i++) this.horde.telegraph(at(i), 1.3, up + i * 0.07, '#ffb040');
      if (this.at(up)) { this.strikeIn = Infinity; s.fx.sfx.at(this.pos).boom(1.4); for (let i = 0; i < n; i++) { const p = at(i); s.after(i * 0.07, () => { if (this.alive) this.tooth(p); }); } }
      if (t > up) this.strikeIn = Infinity;
      return t > up + 0.8;
    },
    quake: (t, dt) => {
      const s = this.stage, A = this.angles, up = 1;
      this.guardStance(dt);
      this.high = t < up ? 2.6 * Math.sin(Math.min(1, t / up) * 2.6) : 0;
      A.armL = A.armR = t < up ? -3 : -0.3;
      if (this.at(0)) s.fx.sfx.at(this.pos).growl(0.8);
      if (this.at(up)) { this.high = this.lift = 0; s.shake(this.root, 7); s.terrain.dig(this.root, 3, 0.6); this.horde.shots.roll(this.root, 12, 30, 16, '#e0a860', this); s.physics.explode(this.root, 6, 8, { release: 3, damage: 0, lift: 1 }); s.fx.dust(this.root, 5); s.fx.sfx.at(this.pos).boom(2.2); }
      if (this.phase > 2 && this.at(up + 0.55)) this.horde.shots.roll(this.root, 15, 30, 14, '#e0a860', this);
      return t > up + 1;
    },
    /** Shoulder down, straight through whatever is between you. */
    charge: (t, dt) => {
      const s = this.stage, A = this.angles, up = 0.8;
      if (t < up) { this.face(s.feet, dt, 7); this.mark.copy(s.feet); }
      A.armL = -1.2; A.armR = 0.5; this.lean = t < up ? -0.3 : 0.7;
      const d = Math.hypot(s.feet.x - this.root.x, s.feet.z - this.root.z);
      this.strikeIn = Math.max(0, up - t) + Math.max(0, d - 2) / 15; this.strikeReach = 3;
      if (this.at(0)) s.fx.sfx.at(this.pos).growl(0.8);
      if (t < up) { if (Math.random() < dt * 24) s.fx.dust(this.root, 1); return false; }
      const f = this.forward();
      this.root.addScaledVector(f, 15 * dt);
      A.legL = Math.sin(t * 26) * 0.9; A.legR = -A.legL;
      s.physics.smash(this.pos, 2, f, 12);
      for (const tr of s.world.blast(this.pos, 1.8)) s.physics.removeTree(tr);
      if (Math.random() < dt * 40) s.fx.dust(this.root, 1.6);
      if (d < 2.4 && s.feet.y < this.root.y + 2.8) { s.onHurt(22, this.root); s.shake(this.root, 5); this.strikeIn = Infinity; this.slip(this.root.clone().addScaledVector(f, -5)); return true; }
      if (t > up + 1.25) { this.strikeIn = Infinity; return true; }
      return false;
    },
    /** Raises a ring of pillars round you, and himself a new suit of stone. */
    pillars: (t, dt) => {
      const s = this.stage, A = this.angles;
      this.guardStance(dt);
      A.armL = A.armR = -0.4 - 2.4 * Math.min(1, t / 0.9);
      if (this.at(0)) { s.fx.sfx.at(this.pos).rumble(1.4, 0.8); this.mark.copy(s.feet); }
      for (let i = 0; i < 9; i++) if (this.at(0.35 + i * 0.05)) { const a = (i / 9) * 6.283 + 0.3; pillar(s, this.spot(this.mark.x + Math.cos(a) * 6.5, this.mark.z + Math.sin(a) * 6.5), 2.4 + Math.random() * 1.2); }
      if (this.at(1)) {
        const lost = ['chest', 'left', 'right'].filter((k) => this.plates.has(k)).length < 3 && this.parts.some((p) => p.def.plate);
        for (const [k, hp] of [['chest', 160], ['left', 90], ['right', 90]] as const) if (this.parts.some((p) => p.def.plate === k)) this.armor(k, hp);
        if (lost) s.fx.sfx.at(this.pos).clang();
      }
      return t > 1.4;
    },
  };
  private tooth(p: THREE.Vector3) {
    const s = this.stage;
    s.blast(p.clone().setY(p.y + 0.4), { radius: 1.9, strength: 6, breakRadius: 0.9, maxBreak: 3, hurtPlayer: s.feet.y < p.y + 2 ? 17 : 0.01, fx: 0, color: this.glow });
    s.fx.debris(p, 8, 6, '#7a6248', 0.18, 1);
    pillar(s, p, 1.5 + Math.random() * 0.8, true);
  }
}

/** A column (or a tooth) of rock that comes up out of the ground and can be knocked down like anything else. */
function pillar(s: Stage, at: THREE.Vector3, h: number, tooth = false) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tooth ? (Math.random() - 0.5) * 0.6 : 0, Math.random() * 6, tooth ? (Math.random() - 0.5) * 0.6 : 0));
  const p = s.physics.add({ p: at.clone().setY(at.y - h * 0.6), q, size: tooth ? new THREE.Vector3(0.5, h, 0.5) : new THREE.Vector3(1.1, h, 1.1), tile: TILE.golem, tint: new THREE.Color(1.6, 1.5, 1.4), kind: 'kinematic', temp: true, density: 2 });
  s.fx.dust(at, tooth ? 1 : 1.6);
  s.fx.sfx.at(at).crack();
  const steps = 7;
  for (let i = 1; i <= steps; i++) s.after(i * 0.022, () => { if (p.gone || p.kind !== 'kinematic') return; s.physics.moveKinematic(p, at.clone().setY(at.y - h * 0.6 + (h * (tooth ? 0.95 : 1.02) * i) / steps), q); if (i === steps) s.physics.settle(p); });
  if (tooth) s.after(4 + Math.random() * 2, () => { if (!p.gone && !p.owner) s.physics.release(p); });
}

/** Air: out of reach, then suddenly not. Beat him on the stones that hang in the sky. */
class Sael extends Master {
  protected lines = ['Feel it rising?', 'I am the storm'];
  private twisters: { at: THREE.Vector3; t: number; hit: number; ph: number }[] = [];
  constructor(h: Horde, x: number, z: number, hp: number, pace: number) { super(h, 'sael', 'air', x, z, hp, pace); this.range = 14; this.high = 4.5; this.speed = 7; }
  protected opener(n: number) { return n === 2 ? ['twist', 'dive'] : ['storm', 'dive', 'blades']; }
  protected plan(_dist: number) {
    if (this.phase === 1) return pick([['blades'], ['dive'], ['blades', 'dive']]);
    if (this.phase === 2) return pick([['twist', 'blades'], ['dive', 'dive'], ['storm']]);
    return pick([['storm', 'blades', 'dive'], ['twist', 'dive', 'dive'], ['blades', 'blades', 'storm']]);
  }
  protected roam(dt: number, dist: number) { this.high = 3.6 + this.phase * 0.7 + Math.max(0, Math.min(8, this.stage.feet.y - this.root.y)); super.roam(dt, dist); }
  protected readonly moves: Record<string, Move> = {
    winded: (t, dt) => { this.high = 0.1; this.lift += (0 - this.lift) * Math.min(1, dt * 3); return this.winded(t, dt); },
    blades: (t, dt) => this.jabs(t, dt, this.phase > 1 ? [0.4, 0.52, 0.64, 1.1, 1.22, 1.34] : [0.45, 0.6, 0.75, 0.9], 24, { damage: 8, size: 0.16, color: '#e8e4ff', arrow: true, fan: 0.07 }),
    /** Straight at you, feet first. */
    dive: (t, dt) => {
      const s = this.stage, A = this.angles, up = 0.7;
      if (this.at(0)) { s.fx.sfx.at(this.pos).charge(0.4); }
      if (t < up) { this.face(s.head, dt, 9); this.high += dt * 3; A.armL = A.armR = 0.7; this.lean = -0.4; this.strikeIn = up - t + this.pos.distanceTo(s.head) / 24; this.strikeReach = 30; s.fx.segs.line(this.pos, this.pos.clone().lerp(s.head, Math.min(0.95, t / up)), 0.02, this.glow); if (t + dt >= up) this.mark.copy(s.head).sub(this.pos).setLength(24); return false; }
      this.root.x += this.mark.x * dt; this.root.z += this.mark.z * dt;
      this.high = this.lift = Math.max(0.1, this.lift + this.mark.y * dt);
      A.legL = -1.4; A.legR = -0.4; A.armL = A.armR = 0.9;
      const d = this.pos.distanceTo(s.head);
      this.strikeIn = d / 24;
      s.fx.smoke.emit(this.pos, new THREE.Vector3(), WHITE, 0.6, { size: 0.5, grow: 1.6, alpha: 0.3 });
      s.physics.smash(this.pos, 1.1, this.mark.clone().normalize(), 9);
      if (d < 1.9) { s.onHurt(18, this.pos); s.shake(this.pos, 3); this.strikeIn = Infinity; this.high = 5; this.slip(this.root.clone().addScaledVector(this.mark, 0.35).setY(0)); return true; }
      if (t > up + 1.1) { this.strikeIn = Infinity; this.high = 5; return true; }
      return false;
    },
    /** Whirlwinds that wander after you and take the furniture with them. */
    twist: (t, dt) => {
      const s = this.stage, A = this.angles;
      this.face(s.feet, dt, 5);
      A.armL = -1.6 + Math.sin(t * 12); A.armR = -1.6 - Math.sin(t * 12);
      for (let i = 0; i < this.phase; i++) if (this.at(0.4 + i * 0.3)) { const a = this.yaw + (i - (this.phase - 1) / 2) * 0.7; this.twisters.push({ at: this.spot(this.root.x + Math.sin(a) * 3, this.root.z + Math.cos(a) * 3), t: 6, hit: 0, ph: Math.random() * 6 }); s.fx.sfx.at(this.pos).whoosh(); }
      return t > 0.6 + this.phase * 0.3;
    },
    storm: (t, dt) => {
      const s = this.stage, A = this.angles, n = 3 + this.phase;
      this.face(s.feet, dt, 5);
      A.armL = A.armR = -2.9; this.high += dt;
      for (let i = 0; i < n; i++) if (this.at(0.3 + i * 0.28)) {
        const a = Math.random() * 6.28, r = i % 2 ? 3 + Math.random() * 3 : 0;
        this.under(0.9, 2.5, 16, this.spot(s.feet.x + Math.cos(a) * r, s.feet.z + Math.sin(a) * r), (p) => { s.fx.segs.bolt(p.clone().setY(p.y + 50), p, this.glow, 0.3, 0.14); s.terrain.burn(p, 1.2, 0.9); s.fx.sfx.at(p).thunder(); });
      }
      return t > 0.3 + n * 0.28 + 0.5;
    },
  };
  update(dt: number) {
    super.update(dt);
    const s = this.stage;
    for (let i = this.twisters.length - 1; i >= 0; i--) {
      const w = this.twisters[i], f = s.feet, d = Math.hypot(f.x - w.at.x, f.z - w.at.z);
      w.t -= dt; w.hit -= dt;
      if (w.t <= 0 || !this.alive) { this.twisters.splice(i, 1); continue; }
      const v = (3.4 * this.pace * dt) / (d || 1), sway = Math.sin(this.time * 2 + w.ph) * dt * 2;
      w.at.x += (f.x - w.at.x) * v - ((f.z - w.at.z) / (d || 1)) * sway; w.at.z += (f.z - w.at.z) * v + ((f.x - w.at.x) / (d || 1)) * sway;
      w.at.y = this.spot(w.at.x, w.at.z).y;
      s.physics.attract(w.at.clone().setY(w.at.y + 2), 3.4, 26, dt, 1.6, 1);
      if (d < 1.7 && w.hit <= 0 && f.y < w.at.y + 5) { w.hit = 1; s.onHurt(11, w.at); }
      if (Math.random() < dt * 14) {
        const o = w.at.clone(), ph = Math.random() * 6.28;
        s.fx.flows.play({ style: 'air', dur: 0.7, points: 18, sides: 5, path: (q, k, p) => { const y = q * 4.6, a = ph + q * 7 + k * 9, r = 0.35 + y * 0.32; p.set(o.x + Math.cos(a) * r, o.y + 0.1 + y, o.z + Math.sin(a) * r); }, radius: (q, k) => (0.08 + q * 0.12) * Math.sin(Math.min(1, k * 3) * 1.57), alpha: (_q, k) => Math.min(1, (1 - k) * 2), age: (q, k) => k * 0.5 + q * 0.2 });
        s.fx.dust(o, 1.1);
      }
    }
  }
}
const WHITE = new THREE.Color('#ffffff');

const MASTERS: [MasterKind, new (h: Horde, x: number, z: number, hp: number, pace: number) => Master][] = [['ashka', Ashka], ['maren', Maren], ['orrin', Orrin], ['sael', Sael]];
for (const [kind, C] of MASTERS) Horde.makers[kind] = (h, x, z, hp, pace) => new C(h, x, z, hp ?? 2800, pace);

/** The lit coals in Ashka's arena. */
const coals: Piece[] = [];

/** What makes each one's ground theirs. Called once the village has been rebuilt. */
export function dressArena(s: Stage, kind: string, c: THREE.Vector3) {
  const ph = s.physics, box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, tile: number, tint: string, yaw = 0, glow?: number) =>
    ph.add({ p: new THREE.Vector3(x, y, z), q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), size: new THREE.Vector3(sx, sy, sz), tile, tint: new THREE.Color(tint), glow, kind: 'fixed', temp: true });
  const g = (x: number, z: number) => s.ground(x, z);
  if (kind === 'ashka') {
    // great braziers round the sand, all of them lit
    coals.length = 0;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.283 + 0.39, x = c.x + Math.cos(a) * 9, z = c.z + Math.sin(a) * 9, y = g(x, z);
      const base = box(x, y + 0.5, z, 0.5, 1, 0.5, TILE.metal, '#c8b8b0', a), bowl = box(x, y + 1.15, z, 1.05, 0.34, 1.05, TILE.plate, '#8a5a3a', a), coal = box(x, y + 1.46, z, 0.8, 0.3, 0.8, TILE.lava, '#ffb060', a, 2.2);
      coals.push(coal);
      ph.stack(bowl, base); ph.stack(coal, bowl);
      s.nature.ignite(new THREE.Vector3(x, y, z), 0.8, 1);
    }
    s.terrain.char(c, 8, 0.5);
  } else if (kind === 'maren') {
    // floes of ice, thick enough to stand on, out over the lake
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4, r = 2 + Math.sqrt(i) * 3.1, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r * 0.75;
      if (s.terrain.waterDepth(x, z) <= 0.2) continue;
      box(x, s.terrain.waterLevel + 0.02, z, 2.4 + Math.random() * 1.2, 0.5, 2.2 + Math.random(), TILE.ice, '#e4f6ff', Math.random() * 3);
    }
  } else if (kind === 'orrin') {
    // a second, rougher ring outside the old stones
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283 + 0.26, r = 15 + (i % 3), x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, h = 2.6 + (i % 4) * 0.7; if (s.physics.around(x, z, 1.4).length) continue; box(x, g(x, z) + h / 2 - 0.2, z, 1.3, h, 1.1, TILE.golem, '#ffffff', a + (i % 2)); }
  } else if (kind === 'sael') {
    // stones that hang in the air, close enough to go from one to the next; the trees in the way are gone
    for (const t of s.world.blast(c, 22)) ph.removeTree(t);
    for (let i = 0; i < 9; i++) {
      const a = i * 1.75, r = 5 + i * 1.05, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, y = g(x, z) + 1.6 + i * 0.85;
      box(x, y, z, 2.6, 0.5, 2.6, TILE.stone, '#dcd8e6', a); box(x, y - 0.5, z, 1.7, 0.6, 1.7, TILE.golem, '#ffffff', a + 0.4); box(x, y - 1.0, z, 0.8, 0.6, 0.8, TILE.golem, '#ffffff', a + 0.8);
    }
  }
}
