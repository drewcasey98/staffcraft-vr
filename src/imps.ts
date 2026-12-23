import * as THREE from 'three';
import { ease, Enemy, golemParts, Horde } from './enemies';
import { crosses, detour, within, type Block } from './route';

/** Something in the real room to hide behind. */
export interface Cover extends Block { height: number; structure: number }

/** A way in from somewhere else: along a path, over a sill, onto the floor. */
export interface Doorway { path: THREE.Vector3[]; sill: THREE.Vector3; inside: THREE.Vector3 }

/** What the golems that get into the house know about it. */
export interface Den {
  covers: Cover[];
  /** A free spot on the floor, at least `far` from the player. */
  spot(far: number): THREE.Vector3 | null;
  inside(x: number, z: number, pad: number): boolean;
  /** Hold a point within the walls. */
  keep(p: THREE.Vector3, pad: number): void;
  /** Is there enough of it left to hide behind? */
  stands(c: Cover): boolean;
  /** Knock a hole in a wall and return the place in front of it. */
  breach(): THREE.Vector3 | null;
  /** Set while there is a rift in the wall: everybody uses that. */
  door?: (() => Doorway) | null;
}

const STONE = '#c9a56a';

/** A living room is darker than the valley and there is no sun to pick them out, so they are made of paler stone. */
function indoors(big: boolean) {
  return golemParts(big ? '#ff5a2a' : '#7affd0', big).map((p) => ({ ...p, bright: p.glow ? p.bright : (p.bright ?? 1) * (big ? 1.7 : 2.3), glow: p.glow ? p.glow * 1.3 : p.glow }));
}

/**
 * Knee-high golems for the real room. They dig up through the floor, run for
 * the far side of the nearest table, duck, and lean out to throw. Break what
 * they hide behind and they have to find something else. They never come closer
 * than arm's length: the player is in a real room and shouldn't back into it.
 */
export class Imp extends Enemy {
  private door: Doorway | null = null;
  private step = 0;
  private state: 'climb' | 'rise' | 'run' | 'lurk' | 'lean' | 'throw' | 'windup' | 'recover' | 'sink' = 'rise';
  private t = 0;
  private phase = Math.random() * 6;
  private readonly spot = new THREE.Vector3();
  private readonly out = new THREE.Vector3();
  private readonly way = new THREE.Vector3();
  private behind: Cover | null = null;
  private wait = 1;
  private readonly me: Block = { min: new THREE.Vector2(), max: new THREE.Vector2() };
  private left = 2;
  private duck = 0;
  private readonly rusher: boolean;
  private readonly speed: number;

  constructor(horde: Horde, x: number, z: number, readonly big = false) {
    super(horde, big ? 'ogre' : 'imp', big ? 0.84 : 0.36 + Math.random() * 0.08, big ? 520 : 70, indoors(big), x, z, big ? 500 : 100, big ? 220 : 9999);
    this.rusher = big || Math.random() < 0.25;
    this.speed = big ? 0.7 : 1.5 + Math.random() * 0.5;
    this.lift = -this.height;
    this.radius *= 0.75;
    if (big) this.addBar(0.8);
    this.door = horde.den?.door?.() ?? null;
    if (this.door) { this.state = 'climb'; this.lift = 0; this.root.copy(this.door.path[0]); return; }
    this.dust(1);
    this.stage.fx.sfx.at(this.root).crack();
  }

  private get den() { return this.horde.den; }
  private dust(n: number) { for (let i = 0; i < 3 * n; i++) this.stage.fx.dust(this.way.set(this.root.x + (Math.random() - 0.5) * 0.4, this.root.y + 0.05, this.root.z + (Math.random() - 0.5) * 0.4).clone(), 0.35 * this.scale * 2); }

  protected reeling() { if (this.state !== 'rise' && this.state !== 'climb') { this.state = 'recover'; this.t = 0.3; } this.lift = 0; this.duck = 0; }
  protected hurt() { if (this.state === 'lurk') this.wait = 0; }

  /** Choose what to do next: a rush, or another hiding place. */
  private plan() {
    const den = this.den, p = this.stage.feet;
    this.left = 1 + Math.floor(Math.random() * 2);
    this.behind = null;
    this.state = 'run'; this.t = 0;
    if (this.rusher && (this.big || Math.random() < 0.6)) { this.left = 0; return; }
    let bs = Infinity;
    for (const c of den?.covers ?? []) {
      if (c.height < this.height * 0.55 || !den!.stands(c)) continue;
      const cx = (c.min.x + c.max.x) / 2, cz = (c.min.y + c.max.y) / 2, dx = cx - p.x, dz = cz - p.z, d = Math.hypot(dx, dz) || 1;
      // straight behind it, as the player sees it, with a little to one side so they don't all queue up
      const side = (Math.random() - 0.5) * 0.8, ux = dx / d - (dz / d) * side, uz = dz / d + (dx / d) * side;
      let k = 0.1;
      while (k < 4 && within(c, cx + ux * k, cz + uz * k, this.radius * 0.7)) k += 0.08;
      const x = cx + ux * k, z = cz + uz * k;
      if (!den!.inside(x, z, 0.15) || den!.covers.some((o) => o !== c && within(o, x, z, 0.1) && den!.stands(o)) || Math.hypot(x - p.x, z - p.z) < 1.2) continue;
      const s = Math.hypot(x - this.root.x, z - this.root.z) + Math.random() * 1.5 + this.horde.list.reduce((n, e) => n + (e !== this && e instanceof Imp && e.behind === c ? 1.4 : 0), 0);
      if (s < bs) { bs = s; this.behind = c; this.spot.set(x, 0, z); }
    }
    if (!this.behind) {
      const q = den?.spot(1.5);
      if (q) this.spot.copy(q); else this.spot.copy(this.root);
    }
  }

  /** The nearest place beside its cover from which it can see the player. */
  private peek() {
    this.out.copy(this.spot);
    const c = this.behind, h = this.stage.head;
    if (!c || c.height < this.height * 0.95) return; // low cover: it only has to stand up
    let best = Infinity;
    for (const x of [c.min.x - this.radius - 0.12, c.max.x + this.radius + 0.12]) for (const z of [this.spot.z, c.min.y - this.radius - 0.12, c.max.y + this.radius + 0.12]) {
      const p = { x, z };
      if (!this.den!.inside(x, z, 0.1) || crosses(c, p, h, 0.02) > 0) continue;
      const d = Math.hypot(x - this.root.x, z - this.root.z);
      if (d < best) { best = d; this.out.set(x, 0, z); }
    }
  }

  private go(to: THREE.Vector3, speed: number, dt: number) {
    // they keep clear of the player's feet as they would of a table
    const f = this.stage.feet, blocks: Block[] = this.den ? this.den.covers.filter((c) => this.den!.stands(c)) : [];
    if (to !== f) { this.me.min.set(f.x - 0.75, f.z - 0.75); this.me.max.set(f.x + 0.75, f.z + 0.75); blocks.push(this.me); }
    detour(this.root, to, blocks, this.radius * 0.8, 1.6, this.way);
    this.walkTo(this.way, speed, dt);
    this.horde.separate(this);
    const dx = this.root.x - f.x, dz = this.root.z - f.z, d = Math.hypot(dx, dz), arm = this.big ? 1.3 : 0.95;
    if (d < arm && d > 0.01) { this.root.x += (dx / d) * (arm - d); this.root.z += (dz / d) * (arm - d); }
    this.den?.keep(this.root, 0.18);
    this.phase += dt * speed * 3.2 / this.scale;
    const A = this.angles, sw = Math.sin(this.phase);
    A.legL = sw * 0.8; A.legR = -sw * 0.8; A.armL = -sw * 0.6; A.armR = sw * 0.6; A.head = 0;
    this.lift = Math.abs(Math.cos(this.phase)) * 0.1 * this.scale;
    if (this.big && Math.floor(this.phase / Math.PI) !== Math.floor((this.phase - dt * speed * 3.2 / this.scale) / Math.PI)) { this.stage.fx.sfx.at(this.root).thud(0.8); this.dust(0.4); }
    return Math.hypot(to.x - this.root.x, to.z - this.root.z);
  }

  protected think(dt: number) {
    const stage = this.stage, player = stage.feet, A = this.angles, dist = Math.hypot(player.x - this.root.x, player.z - this.root.z);
    this.t += dt;
    this.duck += ((this.state === 'lurk' ? 1 : 0) - this.duck) * Math.min(1, dt * 9);
    this.lean = this.duck * 0.75;
    switch (this.state) {
      case 'climb': {
        // over the stones at a run, up to the edge, and in with both feet
        const d = this.door!, path = d.path, last = path.length - 1, from = this.way, inn = this.step > last;
        this.phase += dt * 11;
        const sw = Math.sin(this.phase);
        if (!inn) {
          const to = path[this.step], gap = this.root.distanceTo(to), go = this.speed * 1.5 * dt;
          if (gap <= go) { this.root.copy(to); this.step++; this.t = 0; } else this.root.addScaledVector(from.subVectors(to, this.root).normalize(), go);
          this.face(d.inside, dt, 9);
          A.legL = sw * 0.9; A.legR = -sw * 0.9; A.armL = -sw * 0.8; A.armR = sw * 0.8; this.lift = Math.abs(Math.cos(this.phase)) * 0.12 * this.scale;
          return;
        }
        const a = path[last], T = 0.42, HANG = this.big ? 0.75 : 0.45;
        this.face(d.inside, dt, 9);
        if (this.t < T) { const k = ease(this.t, 0, T); this.root.lerpVectors(a, d.sill, k).y += Math.sin(k * Math.PI) * 0.12; A.armL = A.armR = -2.9 * k; A.legL = 0.5 * k; A.legR = -0.9 * k; }
        else if (this.t < T + HANG) { this.root.copy(d.sill); A.armL = -2.2; A.armR = -2.2; A.legL = -1.1; A.legR = -1.1; this.lean = 0.4; A.head = Math.sin(this.time * 6) * 0.2 - 0.3; }
        else {
          const k = Math.min(1, (this.t - T - HANG) / 0.4);
          this.root.lerpVectors(d.sill, d.inside, k).y += Math.sin(k * Math.PI) * 0.35; A.armL = A.armR = -2.6 * (1 - k); A.legL = 0.6 * (1 - k); A.legR = -0.6 * (1 - k);
          if (k >= 1) { this.door = null; this.dust(1); stage.fx.sfx.at(this.root).thud(0.8); A.armL = A.armR = A.legL = A.legR = 0; this.plan(); }
        }
        return;
      }
      case 'rise': {
        const k = Math.max(0, 1 - this.t / 0.9);
        this.lift = -this.height * k;
        A.armL = A.armR = -2.6 * k;
        this.face(player, dt);
        if (Math.random() < dt * 20) this.dust(0.34);
        if (this.t >= 0.9) { this.lift = 0; this.plan(); }
        return;
      }
      case 'run': {
        if (this.left === 0) { // rush: stop at arm's length
          this.go(player, this.speed * (this.big ? 1 : 1.15), dt);
          if (dist < (this.big ? 1.7 : 1.25)) { this.state = 'windup'; this.t = 0; }
          else if (this.t > 9) this.plan();
          return;
        }
        // close enough will do when the best place is taken
        const off = this.go(this.spot, this.speed, dt);
        if (off < 0.15 || (off < 0.7 && this.t > 1.2) || this.t > 4) {
          if (off > 0.8) { this.plan(); return; }
          this.state = 'lurk'; this.t = 0; this.wait = (0.7 + Math.random() * 1.6) * (this.horde.nightmare ? 0.5 : 1); A.legL = A.legR = A.armL = A.armR = 0; this.lift = 0;
        }
        return;
      }
      case 'lurk': {
        this.face(player, dt, 5);
        // a glance over the top gives it away
        A.head = -this.duck * 0.5 + Math.sin(this.time * 3) * 0.1;
        A.armL = A.armR = -0.7 * this.duck; A.legL = -0.5 * this.duck; A.legR = 0.4 * this.duck;
        if (this.behind && !this.den!.stands(this.behind)) { this.plan(); return; }
        if (this.t > this.wait) { this.peek(); this.state = 'lean'; this.t = 0; }
        return;
      }
      case 'lean': {
        if (this.go(this.out, this.speed * 0.9, dt) < 0.1 || this.t > 1.6) { this.state = 'throw'; this.t = 0; this.lift = 0; A.legL = A.legR = 0; }
        return;
      }
      case 'throw': {
        this.face(player, dt, 6);
        const k = Math.min(1, this.t / 0.75);
        A.armR = -3 * k; A.armL = 0; A.head = 0;
        if (this.t < 0.75) return;
        A.armR = -0.8;
        const from = this.root.clone().addScaledVector(this.forward(), 0.3 * this.scale).setY(this.root.y + 2.1 * this.scale);
        const to = stage.head.clone(); to.y -= 0.25;
        this.horde.shots.lob(from, to, 0.95 + dist * 0.12, { damage: 9, blast: 0.8, size: 0.075, color: STONE, rock: true, by: this, near: true, back: 90 });
        stage.fx.sfx.at(this.root).whoosh();
        this.left--;
        this.t = 0;
        if (this.left <= 0) { this.left = 1; this.plan(); } else { this.state = 'run'; }
        return;
      }
      case 'windup': {
        this.face(player, dt, 3);
        const T = this.big ? 0.95 : 0.7, k = Math.min(1, this.t / T);
        A.armL = A.armR = -2.7 * k; A.legL = A.legR = 0;
        this.strikeIn = T - this.t; this.strikeReach = this.big ? 2.4 : 1.7;
        if (this.t < T) return;
        this.strikeIn = Infinity;
        A.armL = A.armR = -0.8;
        const at = this.root.clone().addScaledVector(this.forward(), 0.5);
        at.y += 0.1;
        if (dist < (this.big ? 2.2 : 1.6)) stage.onHurt(this.big ? 22 : 10, at);
        stage.fx.debris(at, 8, 2.5, STONE, 0.03, 0.8);
        stage.fx.dust(at, 0.6);
        stage.fx.sfx.at(at).boom(this.big ? 1.2 : 0.4);
        if (this.big) this.horde.shots.roll(at, 3.4, 4.5, 14, '#ff8a4a', this);
        this.state = 'recover'; this.t = 0;
        return;
      }
      case 'recover': {
        A.armL = A.armR = -0.8 * Math.max(0, 1 - this.t);
        if (this.t > (this.big ? 1.2 : 0.8)) this.plan();
        return;
      }
    }
  }
}
Horde.makers.imp = (h, x, z) => new Imp(h, x, z);
Horde.makers.ogre = (h, x, z) => new Imp(h, x, z, true);
