import * as THREE from 'three';
import { Enemy, golemParts, Horde, type Bone, type PartDef } from './enemies';
import type { HitKind, Piece } from './pieces';
import { PLAY_RADIUS } from './terrain';
import { TILE } from './atlas';

/**
 * Enemies with a job. Archers hold the rooftops, shield carriers walk in front
 * of whoever is on foot, burrowers come up from below, harriers dive from above
 * and carry fallen archers back to a roof. One brain per fight takes turns with
 * them, so an attack from one side is followed by one from another.
 */
type Turn = 'volley' | 'swoop' | 'burst' | 'charge';
const ORDER: Turn[] = ['volley', 'charge', 'swoop', 'burst'];

class Brain {
  /** How often each kind of attack has been called. A unit that sees its number go up acts. */
  readonly calls: Record<Turn, number> = { volley: 0, swoop: 0, burst: 0, charge: 0 };
  /** Whose turn it is within a kind. */
  readonly chosen: Partial<Record<Turn, Enemy>> = {};
  private t = 3;
  private k = 0;
  private slotT = 0;
  private slots = new Map<Enemy, THREE.Vector3>();

  constructor(private horde: Horde) {
    horde.ticks.push((dt) => this.update(dt));
    horde.rank = (e) => this.slots.get(e) ?? null;
  }

  private of<T extends Enemy>(c: abstract new (...a: never[]) => T): T[] { return this.horde.list.filter((e): e is T => e instanceof c && e.alive); }

  private update(dt: number) {
    if (!this.horde.list.length) { this.t = 3; this.slots.clear(); return; }
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.8;
      for (let i = 0; i < ORDER.length; i++) {
        const turn = ORDER[this.k++ % ORDER.length], who = this.able(turn);
        if (!who.length) continue;
        this.calls[turn]++;
        this.chosen[turn] = who[Math.floor(Math.random() * who.length)];
        this.t = turn === 'volley' ? 2.6 : 2.2;
        break;
      }
    }
    this.slotT -= dt;
    if (this.slotT <= 0) { this.slotT = 0.4; this.line(); }
  }

  private able(turn: Turn): Enemy[] {
    if (turn === 'volley') return this.of(Archer).filter((e) => e.ready);
    if (turn === 'swoop') return this.of(Harrier).filter((e) => e.ready);
    if (turn === 'burst') return this.of(Burrower).filter((e) => e.ready);
    return this.of(Guard).filter((e) => e.ready);
  }

  /** Shields side by side across the way to the player, the golems a step behind them. */
  private line() {
    this.slots.clear();
    const guards = this.of(Guard).filter((g) => g.shielded && !this.horde.quarry(g)), f = this.horde.stage.feet;
    if (!guards.length) return;
    const mid = new THREE.Vector3();
    for (const g of guards) mid.add(g.root);
    mid.divideScalar(guards.length);
    const out = mid.clone().sub(f).setY(0), d = out.length();
    if (d < 0.5) return;
    out.divideScalar(d);
    const side = new THREE.Vector3(-out.z, 0, out.x), at = Math.max(3.2, d - 3);
    guards.sort((a, b) => a.root.clone().sub(mid).dot(side) - b.root.clone().sub(mid).dot(side));
    guards.forEach((g, i) => this.slots.set(g, f.clone().addScaledVector(out, at).addScaledVector(side, (i - (guards.length - 1) / 2) * 2.7)));
    if (d < 6.5) return; // close enough: everyone for themselves
    const rest = this.horde.list.filter((e) => e.alive && e.kind === 'golem' && !this.horde.quarry(e));
    rest.forEach((e, i) => this.slots.set(e, f.clone().addScaledVector(out, at + 3.4 + Math.floor(i / 3) * 2.2).addScaledVector(side, ((i % 3) - Math.min(rest.length - 1, 2) / 2) * 2.4)));
  }

  /** Is there anyone who could carry a fallen archer? */
  get lift() { return this.of(Harrier).length > 0; }
}

const brains = new WeakMap<Horde, Brain>();
function brainOf(h: Horde) { let b = brains.get(h); if (!b) brains.set(h, b = new Brain(h)); return b; }

/** A place on a roof from which the player can be seen, or null when a handful of tries found none. */
function perch(horde: Horde, near: THREE.Vector3, tries: number): THREE.Vector3 | null {
  const { physics, terrain, head, feet } = horde.stage, down = new THREE.Vector3(0, -1, 0);
  for (let i = 0; i < tries; i++) {
    const a = Math.random() * 6.283, r = 12 + Math.random() * 20;
    let x = feet.x + Math.cos(a) * r, z = feet.z + Math.sin(a) * r;
    if (Math.random() < 0.5) { x = THREE.MathUtils.lerp(x, near.x, 0.4); z = THREE.MathUtils.lerp(z, near.z, 0.4); }
    const g = terrain.height(x, z), top = physics.around(x, z, 1.2).filter((p) => p.kind === 'fixed' && !p.owner).reduce((m, p) => Math.max(m, p.pos.y), -99);
    if (top < g + 2.4 || top > g + 13) continue;
    const hit = physics.raycast(new THREE.Vector3(x, top + 3, z), down, 6);
    if (!hit?.piece || hit.piece.owner || hit.piece.kind !== 'fixed' || hit.point.y < g + 2.4 || hit.normal.y < 0.5) continue;
    if (horde.list.some((e) => e.kind === 'archer' && Math.hypot(e.root.x - x, e.root.z - z) < 3)) continue;
    const eye = hit.point.clone().setY(hit.point.y + 2), to = head.clone().sub(eye), d = to.length();
    const wall = physics.raycast(eye, to.divideScalar(d), d);
    if (wall && wall.distance < d - 1.5) continue;
    return hit.point;
  }
  return null;
}

// ------------------------------------------------------------------ archers

const CRIMSON = '#c0392f', ARROW = '#3dff7a';
const ARCHER_PARTS: PartDef[] = [
  { size: [0.17, 0.84, 0.2], pivot: [-0.14, 0.8, 0], offset: [0, -0.4, 0], tile: TILE.golem, bright: 1.6, swing: 'legL' },
  { size: [0.17, 0.84, 0.2], pivot: [0.14, 0.8, 0], offset: [0, -0.4, 0], tile: TILE.golem, bright: 1.6, swing: 'legR' },
  { size: [0.46, 0.66, 0.3], pivot: [0, 0.8, 0], offset: [0, 0.36, 0], tile: TILE.golem, bright: 1.6, swing: 'none' },
  { size: [0.5, 0.34, 0.34], pivot: [0, 0.8, 0], offset: [0, 0.08, 0], tile: TILE.cloth, tint: CRIMSON, swing: 'none' },
  { size: [0.16, 0.16, 0.08], pivot: [0, 0.8, 0], offset: [0, 0.46, 0.17], tile: TILE.glow, tint: ARROW, glow: 1.4, swing: 'none', core: true, rot: [0, 0, 0.785] },
  { size: [0.34, 0.3, 0.32], pivot: [0, 1.52, 0], offset: [0, 0.14, 0], tile: TILE.glow, tint: '#120a0a', swing: 'head' },
  { size: [0.22, 0.05, 0.04], pivot: [0, 1.52, 0], offset: [0, 0.16, 0.17], tile: TILE.glow, tint: ARROW, glow: 1.7, swing: 'head' },
  { size: [0.46, 0.1, 0.5], pivot: [0, 1.52, 0], offset: [0, 0.33, 0.01], tile: TILE.cloth, tint: CRIMSON, swing: 'head', rot: [0.14, 0, 0] },
  { size: [0.44, 0.46, 0.1], pivot: [0, 1.52, 0], offset: [0, 0.12, -0.2], tile: TILE.cloth, tint: CRIMSON, swing: 'head', rot: [-0.12, 0, 0] },
  { size: [0.4, 0.8, 0.06], pivot: [0, 1.42, 0], offset: [0, -0.42, -0.24], tile: TILE.cloth, tint: '#8e2a24', swing: 'none', rot: [0.18, 0, 0] },
  { size: [0.15, 0.7, 0.17], pivot: [-0.32, 1.4, 0], offset: [0, -0.32, 0], tile: TILE.golem, bright: 1.6, swing: 'armL' },
  { size: [0.15, 0.7, 0.17], pivot: [0.32, 1.4, 0], offset: [0, -0.32, 0], tile: TILE.golem, bright: 1.6, swing: 'armR' },
  // the bow, held out in the left hand (it hangs along the arm, so it stands upright when the arm is raised)
  { size: [0.08, 0.1, 0.62], pivot: [-0.32, 1.4, 0], offset: [0, -0.68, 0], tile: TILE.beam, bright: 1.9, swing: 'armL' },
  { size: [0.06, 0.08, 0.6], pivot: [-0.32, 1.4, 0], offset: [0, -0.56, 0.5], tile: TILE.beam, bright: 1.9, swing: 'armL', rot: [-0.5, 0, 0] },
  { size: [0.06, 0.08, 0.6], pivot: [-0.32, 1.4, 0], offset: [0, -0.56, -0.5], tile: TILE.beam, bright: 1.9, swing: 'armL', rot: [0.5, 0, 0] },
  { size: [0.2, 0.56, 0.16], pivot: [0, 0.8, 0], offset: [0.12, 0.5, -0.3], tile: TILE.beam, bright: 1.5, swing: 'none', rot: [0, 0, -0.35] },
];
const LIME = new THREE.Color(ARROW);

export class Archer extends Enemy {
  private state: 'leap' | 'stand' | 'draw' | 'fall' | 'carried' = 'leap';
  private t = 0;
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private high = false;
  private vy = 0;
  private checkT = 0;
  private restless = 0;
  private seen: number;
  private brain: Brain;
  private down = new THREE.Vector3(0, -1, 0);

  constructor(horde: Horde, x: number, z: number) {
    super(horde, 'archer', 1.3, 70, ARCHER_PARTS, x, z, 130, 9999);
    this.brain = brainOf(horde);
    this.seen = this.brain.calls.volley;
    this.radius = 0.85;
    this.leapTo(perch(horde, this.root, 60));
  }

  get ready() { return this.state === 'stand' && this.stun <= 0 && this.frozen <= 0; }
  /** On the ground and wanting a lift. */
  get stranded() { return (this.state === 'stand' || this.state === 'draw') && !this.high; }

  private leapTo(p: THREE.Vector3 | null) {
    this.from.copy(this.root);
    this.high = !!p;
    this.to.copy(p ?? this.root);
    this.state = 'leap';
    this.t = 0;
    this.stage.fx.dust(this.root, 1.5);
  }

  carriedBy(at: THREE.Vector3) { this.state = 'carried'; this.root.copy(at).y -= this.height; this.angles.legL = Math.sin(this.time * 6) * 0.4; this.angles.legR = -this.angles.legL; this.angles.armR = this.angles.armL = -2.9; }
  /** Let go of, over a roof or over nothing. */
  dropped(onRoof: boolean) { if (this.alive && this.state === 'carried') { this.state = 'fall'; this.vy = 0; this.high = onRoof; } }

  protected reeling() { if (this.state === 'draw') this.state = 'stand'; }

  /** What is under its feet right now: the roof it was on may be gone. */
  private footing() {
    const g = this.stage.ground(this.root.x, this.root.z), from = this.off2.copy(this.root).setY(this.root.y + 0.35);
    // its own legs are in the way: look past them
    for (let i = 0; i < 4; i++) {
      const hit = this.stage.physics.raycast(from, this.down, 1.6);
      if (!hit?.piece) break;
      if (!hit.piece.owner) return Math.max(hit.point.y, g);
      from.copy(hit.point).y -= 0.12;
    }
    return g;
  }
  private off2 = new THREE.Vector3();

  update(dt: number) {
    // falling happens to it whether or not it is stunned or frozen
    if (this.alive && (this.state === 'stand' || this.state === 'draw')) {
      this.checkT -= dt;
      if (this.checkT <= 0) {
        this.checkT = 0.15;
        const y = this.footing();
        if (this.root.y - y > 0.7) { this.state = 'fall'; this.vy = 0; } else { this.root.y = y; this.high = y > this.stage.ground(this.root.x, this.root.z) + 1.8; }
      }
    } else if (this.alive && this.state === 'fall') {
      this.vy -= 14 * dt;
      this.root.y += this.vy * dt;
      const y = this.footing();
      if (this.root.y <= y) {
        this.root.y = y;
        const hard = this.vy < -8;
        this.state = 'stand'; this.t = 0; this.restless = 0;
        this.stage.fx.dust(this.root, 2);
        if (hard) { this.jolt(2.2); this.damage(24, 'blast'); }
      }
    }
    super.update(dt);
  }

  protected think(dt: number) {
    const A = this.angles, stage = this.stage, head = stage.head, ease = Math.min(1, dt * 8);
    this.t += dt;
    if (this.state === 'carried' || this.state === 'fall') return;
    this.face(head, dt, 5);
    if (this.state === 'leap') {
      const T = 1.15, k = Math.min(1, this.t / T);
      this.root.lerpVectors(this.from, this.to, k);
      this.root.y += Math.sin(k * Math.PI) * 4.5;
      A.legL = -0.9 * Math.sin(k * Math.PI); A.legR = 0.7 * Math.sin(k * Math.PI);
      if (k >= 1) { this.state = 'stand'; this.t = 0; this.restless = 0; A.legL = A.legR = 0; stage.fx.dust(this.root, 1.2); }
      return;
    }
    const d = this.root.distanceTo(stage.feet), up = Math.atan2(head.y - 0.3 - (this.root.y + 1.8), Math.max(1, Math.hypot(head.x - this.root.x, head.z - this.root.z)));
    A.legL += (-0.16 - A.legL) * ease; A.legR += (0.16 - A.legR) * ease;
    if (this.state === 'stand') {
      A.armL += (-0.5 - A.armL) * ease; A.armR += (-0.2 - A.armR) * ease;
      if (this.brain.calls.volley !== this.seen) {
        this.seen = this.brain.calls.volley;
        if (d < 46) { this.state = 'draw'; this.t = -Math.random() * 0.45; stage.fx.sfx.at(this.root).charge(0.3); }
        return;
      }
      // off its roof, or crowded: find another one
      this.restless += dt;
      if ((!this.high && this.restless > (this.brain.lift ? 7 : 2.2)) || d < 6 || d > 48 || this.restless > 22) {
        const p = perch(this.horde, this.root, 3);
        if (p) this.leapTo(p);
        else if (!this.high && d < 11) { this.root.addScaledVector(this.off2.subVectors(this.root, stage.feet).setY(0).normalize(), dt * 3); this.root.y = stage.ground(this.root.x, this.root.z); }
      }
      return;
    }
    // --- drawing: a thin line shows where it is going
    const pull = THREE.MathUtils.clamp(this.t / 1.0, 0, 1);
    A.armL += (-1.57 - up - A.armL) * ease; A.armR += (-1.45 - up - A.armR) * ease;
    const bow = this.root.clone().addScaledVector(this.forward(), 1.0).setY(this.root.y + 1.75);
    if (pull > 0.05) stage.fx.segs.line(bow, bow.clone().lerp(head, 0.35 + 0.6 * pull).setY(THREE.MathUtils.lerp(bow.y, head.y - 0.35, 0.35 + 0.6 * pull)), 0.008 + 0.012 * pull, LIME);
    if (this.t >= 1.0) {
      const aim = head.clone().setY(head.y - 0.3);
      this.horde.shots.fire(bow, aim, 23, { damage: 9, blast: 0.9, size: 0.13, color: ARROW, by: this, arrow: true, back: 80 });
      stage.fx.sfx.at(bow).whoosh();
      this.state = 'stand'; this.t = 0;
    }
  }
}

// ------------------------------------------------------------------ shield carriers

const BRASS = '#e0b050';
function guardParts(): PartDef[] {
  const shield: PartDef[] = [
    { size: [1.12, 1.62, 0.12], pivot: [0, 0.2, 0], offset: [0, 0.82, 0.72], tile: TILE.plate, tint: '#8f9db4', bright: 1.3, swing: 'none', plate: 'shield' },
    { size: [1.24, 0.12, 0.18], pivot: [0, 0.2, 0], offset: [0, 1.62, 0.72], tile: TILE.plate, tint: BRASS, swing: 'none', plate: 'shield' },
    { size: [1.24, 0.12, 0.18], pivot: [0, 0.2, 0], offset: [0, 0.03, 0.72], tile: TILE.plate, tint: BRASS, swing: 'none', plate: 'shield' },
    { size: [0.46, 0.46, 0.14], pivot: [0, 0.2, 0], offset: [0, 0.86, 0.79], tile: TILE.plate, tint: BRASS, swing: 'none', plate: 'shield', rot: [0, 0, 0.785] },
    { size: [0.2, 0.2, 0.08], pivot: [0, 0.2, 0], offset: [0, 0.86, 0.88], tile: TILE.glow, tint: '#ff7a4a', glow: 1.2, swing: 'none', plate: 'shield', rot: [0, 0, 0.785] },
  ];
  const body = golemParts('#ff7a4a', false);
  body.push(
    { size: [0.5, 0.22, 0.48], pivot: [0, 1.66, 0], offset: [0, 0.42, 0.02], tile: TILE.plate, tint: '#8f9db4', bright: 1.3, swing: 'head' },
    { size: [0.08, 0.2, 0.52], pivot: [0, 1.66, 0], offset: [0, 0.6, 0], tile: TILE.cloth, tint: CRIMSON, swing: 'head' },
    { size: [0.44, 0.2, 0.44], pivot: [-0.68, 1.56, 0], offset: [0, 0.1, 0], tile: TILE.plate, tint: BRASS, swing: 'armL' },
    { size: [0.44, 0.2, 0.44], pivot: [0.68, 1.56, 0], offset: [0, 0.1, 0], tile: TILE.plate, tint: BRASS, swing: 'armR' },
  );
  return [...body, ...shield];
}

export class Guard extends Enemy {
  private state: 'rise' | 'march' | 'windup' | 'bash' | 'recover' = 'rise';
  private t = 0;
  private step = Math.random() * 6;
  private seen: number;
  private brain: Brain;
  private smashT = 0;
  private hitIt = false;

  constructor(horde: Horde, x: number, z: number) {
    super(horde, 'guard', 1.6, 150, guardParts(), x, z, 200, 170);
    this.brain = brainOf(horde);
    this.seen = this.brain.calls.charge;
    this.armor('shield', 190);
    this.cover = ['shield'];
    this.lift = -this.height;
    this.stage.fx.dust(this.root, 3);
    this.stage.terrain.ripple(this.root, 0.8);
  }

  get shielded() { return this.plates.has('shield'); }
  get ready() { return this.state === 'march' && this.stun <= 0 && this.frozen <= 0 && this.root.distanceTo(this.stage.feet) < 13; }

  protected plateBroken() { this.jolt(1.4); }
  protected hurt() { this.angry = 5; }
  protected reeling() { if (this.state !== 'rise') { this.state = 'recover'; this.t = 0; } this.lift = 0; }

  protected think(dt: number) {
    const stage = this.stage, A = this.angles, s = this.scale;
    this.t += dt; this.angry -= dt;
    const prey = this.horde.quarry(this), goal = prey?.at ?? stage.feet, d = Math.hypot(goal.x - this.root.x, goal.z - this.root.z);
    switch (this.state) {
      case 'rise':
        this.lift = -this.height * Math.max(0, 1 - this.t / 1.1);
        this.face(goal, dt);
        if (Math.random() < dt * 14) stage.fx.dust(this.root.clone().add(new THREE.Vector3((Math.random() - 0.5) * s, 0.1, (Math.random() - 0.5) * s)), 1.5);
        if (this.t >= 1.1) { this.lift = 0; this.state = 'march'; }
        return;
      case 'march': {
        const slot = this.horde.rank(this), to = slot ?? goal, speed = this.shielded ? 2.1 : 3.3;
        const dx = to.x - this.root.x, dz = to.z - this.root.z, far = Math.hypot(dx, dz);
        // it keeps its shield to the player whichever way it is walking
        this.face(goal, dt, this.shielded ? 1.9 : 4);
        const go = far > 0.25 && (d > 2.4 * s || slot) ? Math.min(speed, far * 2) : 0;
        if (go) { this.root.x += (dx / far) * go * dt; this.root.z += (dz / far) * go * dt; }
        else if (d < 2.6 && !prey) this.root.addScaledVector(this.forward(), -1.6 * dt);
        this.root.y = stage.ground(this.root.x, this.root.z);
        this.horde.separate(this);
        this.step += dt * go * 2;
        const sw = Math.sin(this.step) * Math.min(1, go);
        A.legL = sw * 0.45; A.legR = -sw * 0.45;
        A.armL += ((this.shielded ? -1.1 : -sw * 0.5) - A.armL) * Math.min(1, dt * 6); A.armR += ((this.shielded ? -1.1 : sw * 0.5) - A.armR) * Math.min(1, dt * 6);
        this.lift = Math.abs(Math.cos(this.step)) * 0.05 * s;
        this.smashT -= dt;
        if (this.smashT <= 0 && go) { this.smashT = 0.14; if (stage.physics.smash(this.pos, 0.95 * s, this.forward(), 3.5)) { stage.fx.dust(this.pos, 1.2); stage.fx.sfx.at(this.pos).crack(); } }
        const called = this.brain.calls.charge !== this.seen;
        if (called) this.seen = this.brain.calls.charge;
        if ((called && this.brain.chosen.charge === this && d < 13) || d < 2.1 * s) { this.state = 'windup'; this.t = 0; this.hitIt = false; }
        return;
      }
      case 'windup':
        this.face(goal, dt, 3);
        this.lean += (-0.35 - this.lean) * Math.min(1, dt * 8);
        this.strikeIn = 0.75 - this.t + Math.max(0, d - 3) / 11; this.strikeReach = 3;
        if (Math.random() < dt * 20) stage.fx.dust(this.root, 0.8);
        if (this.t >= 0.75) { this.state = 'bash'; this.t = 0; stage.fx.sfx.at(this.root).whoosh(); }
        return;
      case 'bash': {
        // a charge behind the shield, straight through anything
        this.lean += (0.4 - this.lean) * Math.min(1, dt * 14);
        const f = this.forward();
        this.root.addScaledVector(f, 11 * dt);
        this.root.y = stage.ground(this.root.x, this.root.z);
        this.strikeIn = Math.max(0, (d - 2) / 11);
        stage.physics.smash(this.pos, 1.0 * s, f, 8);
        if (Math.random() < dt * 40) stage.fx.dust(this.root, 1.2);
        const high = stage.feet.y > this.root.y + 2.6;
        if (!this.hitIt && d < 2.3 && !high) { this.hitIt = true; this.t = 1; stage.onHurt(15, this.root); stage.fx.sfx.at(this.root).clang(); stage.shake(this.root, 3); }
        if (prey && d < 2.2 && !this.hitIt) { this.hitIt = true; stage.blast(this.pos.clone().addScaledVector(f, 1.6), { radius: 3, strength: 9, breakRadius: 1.4, maxBreak: 7, hurtPlayer: 10, fx: 0.6, color: new THREE.Color('#c9a56a') }); }
        if (this.t > (this.hitIt ? 0.12 : Math.min(1, 13 / 11))) { this.state = 'recover'; this.t = 0; this.strikeIn = Infinity; }
        return;
      }
      case 'recover':
        A.legL = A.legR = 0;
        if (this.t > 1.5) { this.state = 'march'; this.t = 0; }
    }
  }
}

// ------------------------------------------------------------------ burrowers

const AMBER = '#ff9a14';
const BURROW_PARTS: PartDef[] = [
  // a low plated body with a fin of stone down its back: the fin is all that shows when it digs
  { size: [0.9, 0.62, 1.3], pivot: [0, 0.3, 0], offset: [0, 0.32, -0.1], tile: TILE.hide, tint: '#a07850', bright: 1.5, swing: 'none' },
  { size: [0.76, 0.5, 0.6], pivot: [0, 0.3, 0], offset: [0, 0.26, 0.78], tile: TILE.hide, tint: '#a07850', bright: 1.5, swing: 'none' },
  { size: [0.44, 0.34, 0.5], pivot: [0, 0.3, 0], offset: [0, 0.2, 1.22], tile: TILE.stone, bright: 1.3, swing: 'none' },
  { size: [0.22, 0.2, 0.46], pivot: [0, 0.3, 0], offset: [0, 0.18, 1.58], tile: TILE.bone, bright: 1.3, swing: 'none', rot: [0, 0, 0.785] },
  { size: [0.12, 0.1, 0.06], pivot: [0, 0.3, 0], offset: [-0.26, 0.42, 1.08], tile: TILE.glow, tint: AMBER, glow: 1.6, swing: 'none' },
  { size: [0.12, 0.1, 0.06], pivot: [0, 0.3, 0], offset: [0.26, 0.42, 1.08], tile: TILE.glow, tint: AMBER, glow: 1.6, swing: 'none' },
  { size: [0.5, 0.2, 0.5], pivot: [0, 0.3, 0], offset: [0, 0.0, -0.1], tile: TILE.glow, tint: AMBER, glow: 1.1, swing: 'none', core: true },
  ...[-0.62, -0.2, 0.25, 0.68].map((z, i): PartDef => ({ size: [0.14, 0.5 - Math.abs(i - 1.4) * 0.09, 0.42], pivot: [0, 0.3, 0], offset: [0, 0.76, z], tile: TILE.stone, bright: 1.4, swing: 'none', rot: [-0.5, 0, 0] })),
  { size: [0.24, 0.24, 0.8], pivot: [-0.52, 0.42, 0.5], offset: [-0.06, -0.1, 0.3], tile: TILE.hide, tint: '#8a6644', bright: 1.5, swing: 'armL' },
  { size: [0.24, 0.24, 0.8], pivot: [0.52, 0.42, 0.5], offset: [0.06, -0.1, 0.3], tile: TILE.hide, tint: '#8a6644', bright: 1.5, swing: 'armR' },
  ...[-1, 1].flatMap((s) => [-0.14, 0.04, 0.22].map((x): PartDef => ({ size: [0.1, 0.12, 0.5], pivot: [s * 0.52, 0.42, 0.5], offset: [s * 0.02 + x - 0.04, -0.16, 0.86], tile: TILE.bone, bright: 1.4, swing: s < 0 ? 'armL' : 'armR', rot: [0.2, 0, 0] }))),
  { size: [0.34, 0.3, 0.7], pivot: [0, 0.3, 0], offset: [0, 0.2, -0.98], tile: TILE.hide, tint: '#8a6644', bright: 1.5, swing: 'none', rot: [0.2, 0, 0] },
];

export class Burrower extends Enemy {
  private state: 'under' | 'mark' | 'burst' | 'up' | 'dig' = 'under';
  private t = 0;
  private spot = new THREE.Vector3();
  private seen: number;
  private brain: Brain;
  private ripT = 0;
  private side = Math.random() < 0.5 ? 1 : -1;
  private swiped = false;

  constructor(horde: Horde, x: number, z: number) {
    super(horde, 'burrower', 1.5, 120, BURROW_PARTS, x, z, 160, 9999);
    this.brain = brainOf(horde);
    this.seen = this.brain.calls.burst;
    this.radius = 1.2;
    this.lift = this.deep;
  }

  private get deep() { return -0.92 * this.scale; }
  private get buried() { return this.state === 'under' || this.state === 'mark'; }
  get height() { return 1.2 * this.scale; }
  get ready() { return this.state === 'under' && this.t > 1 && this.root.distanceTo(this.horde.quarry(this)?.at ?? this.stage.feet) < 16; }
  protected centre(out: THREE.Vector3) { out.copy(this.root).y += this.buried ? 0.2 : this.lift + 0.6 * this.scale; }

  // the earth shields it, but a heavy blow on the ground throws it out
  private flushed(amount: number, kind: string) {
    if (!this.buried) return false;
    if (amount >= 14 && kind !== 'fire') {
      this.state = 'up'; this.t = -1.5; this.lift = 0;
      this.stage.fx.debris(this.root, 22, 7, '#7a6248', 0.2, 1);
      this.stage.fx.dust(this.root, 3);
      this.stage.fx.sfx.at(this.root).boom(1);
      this.horde.shots.say('DUG OUT', this.root, '#ffd98a', 0.6, 1.3);
      this.jolt(3);
      return false;
    }
    return true;
  }
  hit(piece: Piece, damage: number, kind: HitKind, at: THREE.Vector3) { if (!this.flushed(damage, kind)) super.hit(piece, damage, kind, at); }
  damage(amount: number, kind: string, from?: THREE.Vector3) { if (!this.flushed(amount, kind)) super.damage(amount, kind, from); }
  cut(parts: Piece[], at: THREE.Vector3) { if (!this.flushed(50, 'cut')) super.cut(parts, at); }
  protected reeling() { if (!this.buried) this.state = 'up'; }

  protected think(dt: number) {
    const stage = this.stage, A = this.angles, s = this.scale, prey = this.horde.quarry(this), goal = prey?.at ?? stage.feet;
    this.t += dt; this.angry -= dt;
    switch (this.state) {
      case 'under': {
        this.lift += (this.deep - this.lift) * Math.min(1, dt * 5);
        // round behind the player, the way they are not looking
        const look = this.spot.set(0, 0, -1).applyQuaternion(stage.look).setY(0).normalize(), a = Math.atan2(-look.z, -look.x) + this.side * 0.7 + Math.sin(this.time * 0.7) * 0.4, r = prey ? 5 : 8;
        this.spot.set(goal.x + Math.cos(a) * r, 0, goal.z + Math.sin(a) * r);
        const d = this.walkTo(this.spot, 6.5, dt);
        this.ripT -= dt;
        if (this.ripT <= 0 && d > 0.6) {
          this.ripT = 0.09;
          stage.fx.debris(this.root, 2, 3, '#7a6248', 0.13, 0.9);
          stage.fx.smoke.emit(this.root.clone().setY(this.root.y + 0.2), new THREE.Vector3((Math.random() - 0.5) * 1.5, 1, (Math.random() - 0.5) * 1.5), DIRT, 0.9, { size: 0.4, grow: 1.6, alpha: 0.4 });
          if (Math.random() < 0.25) stage.terrain.ripple(this.root, 0.35);
        }
        if (this.brain.calls.burst !== this.seen) {
          this.seen = this.brain.calls.burst;
          if (this.brain.chosen.burst === this) {
            this.state = 'mark'; this.t = 0;
            // a little ahead of where they are going would be unfair: where they stand now
            this.horde.telegraph(goal, 2.6, 1.15, AMBER);
            stage.fx.sfx.at(goal).rumble(1, 0.5);
            // it comes up in front of them, not through them
            this.spot.copy(goal);
            if (!prey) this.spot.addScaledVector(this.v2.set(0, 0, -1).applyQuaternion(stage.look).setY(0).normalize(), 1.9);
          }
        }
        return;
      }
      case 'mark':
        this.lift = this.deep * 1.5;
        this.root.lerp(this.v2.copy(this.spot).setY(stage.ground(this.spot.x, this.spot.z)), Math.min(1, dt * 6));
        this.strikeIn = 1.15 - this.t; this.strikeReach = 3;
        if (Math.random() < dt * 30) stage.fx.dust(this.root.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0.1, (Math.random() - 0.5) * 3)), 0.8);
        if (this.t >= 1.15) {
          this.state = 'burst'; this.t = 0; this.strikeIn = Infinity;
          const low = stage.feet.y < this.root.y + 2.5;
          stage.blast(this.root.clone().setY(this.root.y + 0.4), { radius: 3, strength: prey ? 11 : 6, breakRadius: prey ? 1.9 : 1, maxBreak: prey ? 10 : 4, hurtPlayer: low ? 17 : 0.01, fx: 0.4, color: new THREE.Color('#c9a56a') });
          stage.terrain.dig(this.root, 1.4, 0.35);
          stage.fx.debris(this.root, 26, 9, '#7a6248', 0.22, 1);
        }
        return;
      case 'burst': {
        const k = Math.min(1, this.t / 0.8);
        this.lift = THREE.MathUtils.lerp(this.deep, 0, k) + Math.sin(k * Math.PI) * 2.4;
        A.armL = A.armR = -0.9 * Math.sin(k * Math.PI);
        this.lean = -0.6 * Math.cos(k * Math.PI);
        this.face(goal, dt, 9);
        this.root.addScaledVector(this.forward(), dt * -2.2);
        if (k >= 1) { this.lift = 0; this.lean = 0; this.state = 'up'; this.t = 0; stage.fx.dust(this.root, 2.4); }
        return;
      }
      case 'up': {
        // out in the open for a while: this is when to hit it
        this.lift = Math.max(0, this.lift - dt * 6);
        const d = Math.hypot(goal.x - this.root.x, goal.z - this.root.z);
        if (d > 2.6) { this.walkTo(goal, 1.6, dt); A.armL = Math.sin(this.time * 8) * 0.3; A.armR = -A.armL; this.swiped = false; }
        else {
          this.face(goal, dt, 3);
          if (d < 2.1) this.root.addScaledVector(this.forward(), -2 * dt);
          const c = (this.time % 1.5) / 1.5;
          A.armR = c < 0.6 ? -1.3 * (c / 0.6) : 0.3; A.armL = -0.1;
          this.strikeIn = c < 0.6 ? (0.6 - c) * 1.5 : Infinity; this.strikeReach = 2.4;
          if (c >= 0.6 && !this.swiped) { this.swiped = true; if (stage.feet.y < this.root.y + 2 && !prey) stage.onHurt(10, this.root); stage.fx.sfx.at(this.root).whoosh(); }
          if (c < 0.5) this.swiped = false;
        }
        if (this.t > 3.4) { this.state = 'dig'; this.t = 0; this.strikeIn = Infinity; }
        return;
      }
      case 'dig':
        this.lift = this.deep * Math.min(1, this.t / 0.7);
        this.lean = 0.5 * Math.sin(Math.min(1, this.t / 0.7) * Math.PI);
        A.armL = Math.sin(this.time * 24) * 0.7; A.armR = -A.armL;
        if (Math.random() < dt * 40) stage.fx.debris(this.root, 2, 5, '#7a6248', 0.16, 0.9);
        if (this.t >= 0.7) { this.state = 'under'; this.t = 0; this.side = -this.side; }
    }
  }
  private v2 = new THREE.Vector3();
}
const DIRT = new THREE.Color('#9a7f60');

// ------------------------------------------------------------------ harriers

const VEIN = '#28b4ff';
const HARRIER_PARTS: PartDef[] = [
  { size: [0.5, 0.42, 1.0], pivot: [0, 0, 0], offset: [0, 0, 0], tile: TILE.golem, bright: 1.7, swing: 'none', bone: 0 },
  { size: [0.24, 0.24, 0.3], pivot: [0, 0, 0], offset: [0, -0.2, 0.1], tile: TILE.glow, tint: VEIN, glow: 1.3, swing: 'none', core: true, bone: 0 },
  { size: [0.34, 0.3, 0.4], pivot: [0, 0, 0], offset: [0, 0.1, 0.66], tile: TILE.golem, bright: 1.7, swing: 'none', bone: 0 },
  { size: [0.16, 0.14, 0.36], pivot: [0, 0, 0], offset: [0, 0.04, 0.96], tile: TILE.bone, bright: 1.3, swing: 'none', bone: 0, rot: [0.25, 0, 0] },
  { size: [0.4, 0.06, 0.08], pivot: [0, 0, 0], offset: [0, 0.18, 0.84], tile: TILE.glow, tint: VEIN, glow: 1.6, swing: 'none', bone: 0 },
  { size: [0.1, 0.34, 0.12], pivot: [0, 0, 0], offset: [-0.14, 0.34, 0.52], tile: TILE.bone, bright: 1.3, swing: 'none', bone: 0, rot: [-0.6, 0, 0.2] },
  { size: [0.1, 0.34, 0.12], pivot: [0, 0, 0], offset: [0.14, 0.34, 0.52], tile: TILE.bone, bright: 1.3, swing: 'none', bone: 0, rot: [-0.6, 0, -0.2] },
  { size: [0.22, 0.16, 0.8], pivot: [0, 0, 0], offset: [0, 0.02, -0.86], tile: TILE.golem, bright: 1.7, swing: 'none', bone: 0 },
  { size: [0.6, 0.06, 0.42], pivot: [0, 0, 0], offset: [0, 0.02, -1.3], tile: TILE.hide, tint: '#4a6a92', bright: 1.5, swing: 'none', bone: 0 },
  { size: [0.12, 0.4, 0.14], pivot: [0, 0, 0], offset: [-0.16, -0.34, -0.1], tile: TILE.bone, bright: 1.3, swing: 'none', bone: 0, rot: [0.4, 0, 0] },
  { size: [0.12, 0.4, 0.14], pivot: [0, 0, 0], offset: [0.16, -0.34, -0.1], tile: TILE.bone, bright: 1.3, swing: 'none', bone: 0, rot: [0.4, 0, 0] },
  ...[-1, 1].flatMap((s): PartDef[] => [
    { size: [0.95, 0.1, 0.14], pivot: [0, 0, 0], offset: [s * 0.48, 0.03, 0.26], tile: TILE.bone, bright: 1.3, swing: 'none', bone: s < 0 ? 1 : 3 },
    { size: [0.92, 0.05, 0.66], pivot: [0, 0, 0], offset: [s * 0.46, 0, -0.08], tile: TILE.hide, tint: '#4a6a92', bright: 1.5, swing: 'none', bone: s < 0 ? 1 : 3 },
    { size: [1.0, 0.08, 0.12], pivot: [0, 0, 0], offset: [s * 0.5, 0.02, 0.2], tile: TILE.bone, bright: 1.3, swing: 'none', bone: s < 0 ? 2 : 4, rot: [0, s * 0.25, 0] },
    { size: [0.9, 0.05, 0.5], pivot: [0, 0, 0], offset: [s * 0.45, 0, -0.1], tile: TILE.hide, tint: '#5b80ae', bright: 1.5, swing: 'none', bone: s < 0 ? 2 : 4, rot: [0, s * 0.2, 0] },
  ]),
];

export class Harrier extends Enemy {
  private state: 'circle' | 'poise' | 'swoop' | 'climb' | 'fetch' | 'carry' = 'circle';
  private t = 0;
  private vel = new THREE.Vector3();
  private want = new THREE.Vector3();
  private aim = new THREE.Vector3();
  private a: number;
  private turn = Math.random() < 0.5 ? 1 : -1;
  private flap = Math.random() * 6;
  private seen: number;
  private brain: Brain;
  private load: Archer | null = null;
  private roof: THREE.Vector3 | null = null;
  private bitten = false;
  private q0 = new THREE.Quaternion();
  private q1 = new THREE.Quaternion();
  private e = new THREE.Euler();
  private rollA = 0;
  private bow = 0;
  private lookFor = 0;

  constructor(horde: Horde, x: number, z: number) {
    super(horde, 'harrier', 1.35, 85, HARRIER_PARTS, x, z, 170, 9999);
    this.brain = brainOf(horde);
    this.seen = this.brain.calls.swoop;
    this.bones.push(...Array.from({ length: 5 }, (): Bone => ({ p: new THREE.Vector3(), q: new THREE.Quaternion() })));
    this.radius = 1.1;
    this.a = Math.atan2(z - this.stage.feet.z, x - this.stage.feet.x);
    this.root.y += 22;
  }

  get height() { return 0.7; }
  get ready() { return this.state === 'circle' && this.stun <= 0 && this.t > 1.2 && this.root.distanceTo(this.stage.head) < 34; }
  protected centre(out: THREE.Vector3) { out.copy(this.root); }
  protected barSpot(out: THREE.Vector3) { out.copy(this.root).y += 1.4; }
  protected reeling() { this.letGo(false); this.state = 'climb'; this.t = 0; this.strikeIn = Infinity; }
  protected onDeath() { this.letGo(false); super.onDeath(); }
  dispose() { this.letGo(false); super.dispose(); }

  private letGo(onRoof: boolean) { this.load?.dropped(onRoof); this.load = null; }

  /** Stunned or frozen, it drops like the stone it is made of. */
  protected reel(dt: number) { this.sink(dt); }
  private sink(dt: number) {
    const g = this.stage.ground(this.root.x, this.root.z) + 0.5;
    this.vel.x *= 1 - dt; this.vel.z *= 1 - dt;
    this.vel.y = this.root.y > g ? this.vel.y - 12 * dt : 0;
    this.root.addScaledVector(this.vel, dt);
    if (this.root.y < g) { if (this.vel.y < -6) { this.stage.fx.dust(this.root, 2.4); this.stage.fx.sfx.at(this.root).boom(0.8); } this.root.y = g; }
    this.rollA += (0.5 - this.rollA) * Math.min(1, dt * 4);
  }

  update(dt: number) {
    if (this.alive && this.frozen > 0) this.sink(dt);
    super.update(dt);
  }

  private steer(speed: number, rate: number, dt: number) {
    const v = this.want.sub(this.root), d = v.length();
    v.multiplyScalar(Math.min(speed, d * 2.2) / (d || 1));
    this.vel.lerp(v, 1 - Math.exp(-rate * dt));
    this.root.addScaledVector(this.vel, dt);
    const floor = this.stage.ground(this.root.x, this.root.z) + 1;
    if (this.root.y < floor) { this.root.y = floor; this.vel.y = Math.max(0, this.vel.y); }
    return d;
  }

  protected think(dt: number) {
    const stage = this.stage, head = stage.head;
    this.t += dt;
    if (this.brain.calls.swoop !== this.seen) {
      this.seen = this.brain.calls.swoop;
      if (this.brain.chosen.swoop === this && this.state === 'circle') { this.state = 'poise'; this.t = 0; stage.fx.sfx.at(this.root).charge(0.4); }
    }
    switch (this.state) {
      case 'circle': {
        this.a += dt * 0.55 * this.turn;
        const r = 14 + Math.sin(this.time * 0.6) * 3;
        this.want.set(head.x + Math.cos(this.a) * r, Math.max(head.y + 6, stage.ground(this.root.x, this.root.z) + 9) + Math.sin(this.time) * 1.5, head.z + Math.sin(this.a) * r);
        this.steer(12, 1.8, dt);
        this.lookFor -= dt;
        if (this.lookFor <= 0) {
          this.lookFor = 0.5;
          const down = this.horde.list.find((e): e is Archer => e instanceof Archer && e.alive && e.stranded);
          if (down) { this.roof = perch(this.horde, down.root, 10); if (this.roof) { this.load = down; this.state = 'fetch'; this.t = 0; } }
        }
        break;
      }
      case 'poise':
        // hangs in the air and shows where it is going to come down
        this.want.copy(this.root).y += 1;
        this.steer(3, 4, dt);
        this.aim.copy(head).y -= 0.2;
        stage.fx.segs.line(this.root, this.root.clone().lerp(this.aim, Math.min(0.95, this.t / 0.8)), 0.02, CYAN);
        this.strikeIn = 0.85 - this.t + this.root.distanceTo(head) / 19;
        this.strikeReach = 30;
        if (this.t > 0.85) { this.state = 'swoop'; this.t = 0; this.bitten = false; this.vel.copy(this.aim).sub(this.root).setLength(19); stage.fx.sfx.at(this.root).whoosh(); }
        break;
      case 'swoop': {
        const d = this.root.distanceTo(head);
        if (!this.bitten && this.t < 1.5) { this.want.copy(head).y -= 0.2; this.vel.lerp(this.want.sub(this.root).setLength(19), Math.min(1, dt * 1.6)).setLength(19); }
        this.strikeIn = this.bitten ? Infinity : d / 19;
        this.root.addScaledVector(this.vel, dt);
        const g = stage.ground(this.root.x, this.root.z) + 0.7;
        if (this.root.y < g) { this.root.y = g; this.vel.y = Math.abs(this.vel.y) * 0.6; }
        stage.physics.smash(this.root, 0.8, this.want.copy(this.vel).normalize(), 6);
        if (!this.bitten && d < 1.7) { this.bitten = true; stage.onHurt(14, this.root); stage.shake(this.root, 2); }
        const past = this.want.subVectors(head, this.root).dot(this.vel) < 0;
        if (past && !this.bitten) this.bitten = true;
        if ((past && d > 5) || this.t > 2.6) { this.state = 'climb'; this.t = 0; this.strikeIn = Infinity; }
        break;
      }
      case 'climb':
        this.want.copy(this.root).addScaledVector(this.vel, 0.6).setY(head.y + 10);
        this.steer(13, 2.2, dt);
        if (this.t > 1.6) { this.state = 'circle'; this.t = 0; this.a = Math.atan2(this.root.z - head.z, this.root.x - head.x); this.turn = -this.turn; }
        break;
      case 'fetch': {
        const l = this.load;
        if (!l || !l.alive || !l.stranded || this.t > 7) { this.load = null; this.state = 'circle'; this.t = 0; break; }
        this.want.copy(l.root).y += l.height + 0.5;
        if (this.steer(15, 4, dt) < 0.9) { this.state = 'carry'; this.t = 0; }
        break;
      }
      case 'carry': {
        const l = this.load;
        if (!l || !l.alive || !this.roof) { this.load = null; this.state = 'circle'; this.t = 0; break; }
        const flat = Math.hypot(this.roof.x - this.root.x, this.roof.z - this.root.z);
        this.want.copy(this.roof).y += l.height + (flat > 3 ? 3.5 : 0.7);
        this.steer(9, 2.5, dt);
        l.carriedBy(this.want.copy(this.root).setY(this.root.y - 0.4));
        if ((flat < 0.6 && this.t > 0.6) || this.t > 7) { this.letGo(true); this.state = 'climb'; this.t = 0; this.vel.y = 6; }
      }
    }
    const lim = PLAY_RADIUS + 4, r = Math.hypot(this.root.x, this.root.z);
    if (r > lim) { this.root.x *= lim / r; this.root.z *= lim / r; }
  }

  protected pose(dt: number) {
    // bones: the body, then two for each wing
    const flat = Math.hypot(this.vel.x, this.vel.z), dive = this.state === 'swoop', k = Math.min(1, dt * 5);
    if (this.state === 'poise') this.face(this.stage.head, dt, 7);
    else if (flat > 1) {
      let diff = Math.atan2(this.vel.x, this.vel.z) - this.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.yaw += diff * k;
      if (this.stun <= 0) this.rollA += (THREE.MathUtils.clamp(-diff * 1.4, -0.8, 0.8) - this.rollA) * k;
    }
    this.bow += ((this.state === 'poise' ? -0.5 : THREE.MathUtils.clamp(-Math.atan2(this.vel.y, Math.max(4, flat)), -0.8, 1)) - this.bow) * k;
    this.flap += dt * (dive ? 2 : this.state === 'poise' || this.state === 'carry' ? 13 : 7);
    const beat = this.stun > 0 || this.frozen > 0 ? 0.9 : dive ? 0.5 : Math.sin(this.flap) * 0.65 + 0.12, tip = this.stun > 0 ? -1.3 : dive ? -0.75 : Math.sin(this.flap - 0.9) * 0.6;
    const s = this.scale, b = this.bones;
    this.q0.setFromEuler(this.e.set(this.bow, this.yaw, this.rollA, 'YXZ'));
    b[0].p.copy(this.root); b[0].q.copy(this.q0);
    for (const side of [-1, 1]) {
      const i = side < 0 ? 1 : 3;
      b[i].p.set(side * 0.24 * s, 0.1 * s, 0.08 * s).applyQuaternion(this.q0).add(this.root);
      b[i].q.copy(this.q0).multiply(this.q1.setFromEuler(this.e.set(0, dive ? side * 0.6 : 0, side * beat, 'YXZ')));
      b[i + 1].p.set(side * 0.93 * s, 0, 0).applyQuaternion(b[i].q).add(b[i].p);
      b[i + 1].q.copy(b[i].q).multiply(this.q1.setFromEuler(this.e.set(0, 0, side * tip, 'YXZ')));
    }
    super.pose(dt);
  }
}
const CYAN = new THREE.Color(VEIN);

Horde.makers.archer = (h, x, z) => new Archer(h, x, z);
Horde.makers.guard = (h, x, z) => new Guard(h, x, z);
Horde.makers.burrower = (h, x, z) => new Burrower(h, x, z);
Horde.makers.harrier = (h, x, z) => new Harrier(h, x, z);
