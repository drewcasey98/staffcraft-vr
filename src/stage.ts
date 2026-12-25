import { later } from './dye';
import * as THREE from 'three';
import type { Physics } from './pieces';
import type { Fx } from './effects';
import type { Terrain } from './terrain';
import type { World } from './world';
import { Tally } from './tally';
import type { Wedge } from './slice';
import type { Boons } from './boons';
import type { Shots } from './shots';
import type { Nature } from './nature';

export interface BlastOpts {
  radius: number;
  strength: number;
  breakRadius?: number;
  maxBreak?: number;
  /** Damage to enemies at the centre. */
  damage?: number;
  /** Size of the fireball effect (1 = a firebolt). 0 for no effect. */
  fx?: number;
  color?: THREE.Color;
  /** Dig a crater this wide. */
  crater?: number;
  depth?: number;
  /** Scorch the ground out to this radius. */
  burn?: number;
  /** Knock down trees out to this radius. */
  trees?: number;
  /** Damage to the player at the centre (enemy attacks only). */
  hurtPlayer?: number;
  lift?: number;
  smoke?: boolean;
  /** Everything this close is destroyed outright. */
  vaporize?: number;
}

/** What a blow is made of, for elements that do more together. */
export type Brand = '' | 'fire' | 'water' | 'ice' | 'spark' | 'air' | 'stone';

/** An enemy, as spells see it: something to seek, chain to, freeze or strike directly. */
export interface Target { pos: THREE.Vector3; radius: number; alive: boolean; damage(amount: number, kind: string, from?: THREE.Vector3): void; freeze?(seconds: number): void; soak?(seconds: number): void }

/** Before the real thing is made: nobody has anything. */
const NO_BOONS = { n: () => 0 } as unknown as Boons;

/**
 * The shared stage every system acts on: the world, its physics and effects,
 * the flow of time, and the operations that touch all of them at once
 * (an explosion breaks buildings, fells trees, scorches grass, shakes the hand...).
 */
export class Stage {
  /** Where the player's head and feet are this frame. */
  readonly head = new THREE.Vector3(0, 1.6, 0);
  readonly feet = new THREE.Vector3();
  /** Enemies, for spells that seek or chain. */
  targets: Target[] = [];
  /** True while time is stopped: the world holds still, the player does not. */
  frozen = false;
  onHaptic: (strength: number, ms: number) => void = () => {};
  onHurt: (amount: number, from: THREE.Vector3) => void = () => {};
  /** Something of the enemy's came down here (villagers had better not be under it). */
  onStrike: (at: THREE.Vector3, radius: number) => void = () => {};
  /** Something went off here: a spark, a jet of flame, or something a good deal louder. */
  onNear: (at: THREE.Vector3, radius: number, loud: boolean) => void = () => {};
  /** A Repulse went off: enemy projectiles inside it are thrown back. `dir` is null for the all-round dome. */
  onRepulse: (center: THREE.Vector3, radius: number, dir: THREE.Vector3 | null) => void = () => {};
  /** Wildfire, water and wind: what powers feed on and leave changed. */
  nature!: Nature;
  /** What enemies have in the air right now, for the player's powers to break, split, turn or catch. */
  counters: Shots | null = null;
  /** Height of the player rig (their real floor): above the ground while flying. */
  rigY = -Infinity;
  /** A raised floor (the real room in mixed reality): inside the circle, the ground is at `y`. */
  platform: { x: number; z: number; r: number; y: number } | null = null;
  /** Somewhere that is not the land at all (under the chapel): how high the floor is there. */
  floor: ((x: number, z: number) => number) | null = null;
  /** What the player's power in hand is made of right now. Set by the power just before it strikes, cleared straight after. */
  brand: Brand = '';
  /** How much more or less a power does under the present sky, against something at this place. */
  favour: (what: string, at: THREE.Vector3) => number = () => 1;
  /** Keeps count of the battle, for the results. */
  readonly tally = new Tally(this);
  /** What the player has picked up between waves. */
  boons: Boons = NO_BOONS;
  /** Which way the player is looking. */
  readonly look = new THREE.Quaternion();
  private stop = 0;
  private slow = 0;
  private slowScale = 1;
  private later: { t: number; fn: () => void }[] = [];

  constructor(
    readonly scene: THREE.Scene,
    readonly camera: THREE.Camera,
    readonly physics: Physics,
    readonly fx: Fx,
    readonly terrain: Terrain,
    readonly world: World,
  ) {}

  /** Freeze the frame for a moment so a big hit lands. */
  hitStop(seconds: number) { this.stop = Math.max(this.stop, seconds); }
  /** Slow everything down for a while. */
  slowMo(scale: number, seconds: number) { this.slowScale = scale; this.slow = Math.max(this.slow, seconds); }

  /** Run something after a delay in game time. */
  after(delay: number, fn: () => void) { this.later.push({ t: delay, fn: later(fn) }); }
  clearTimers() { this.later.length = 0; }

  /** Turns real time into game time for this frame. */
  tick(realDt: number): number {
    this.camera.getWorldPosition(this.head);
    this.camera.getWorldQuaternion(this.look);
    this.feet.set(this.head.x, Math.max(this.ground(this.head.x, this.head.z), this.rigY), this.head.z);
    let scale = 1;
    if (this.stop > 0) { this.stop -= realDt; scale = 0.03; }
    else if (this.slow > 0) { this.slow -= realDt; scale = this.slow < 0.3 ? this.slowScale + (1 - this.slowScale) * (1 - this.slow / 0.3) : this.slowScale; }
    const dt = realDt * scale;
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i];
      l.t -= dt;
      if (l.t <= 0) { this.later.splice(i, 1); this.brand = ''; l.fn(); }
    }
    this.brand = '';
    return dt;
  }

  ground(x: number, z: number) {
    if (this.floor) return this.floor(x, z);
    const p = this.platform;
    if (p && (x - p.x) ** 2 + (z - p.z) ** 2 < p.r * p.r) return p.y;
    // over the edge of an island, as far as anyone standing on it is concerned, the ground goes on
    return Math.max(-6, this.terrain.height(x, z));
  }

  /** Where someone will make an entrance: no tree stands between them and whoever is watching. */
  clearSight(from: readonly number[], to: readonly number[]) {
    for (const t of this.world.clearLine(from[0], from[1], to[0], to[1], 5)) this.physics.removeTree(t);
  }

  /** Rumble the controller, weaker the further away the event is. */
  shake(at: THREE.Vector3, power: number) {
    const d = at.distanceTo(this.head);
    const s = Math.min(1, (power * 6) / (4 + d));
    if (s > 0.08) this.onHaptic(s, 60 + s * 200);
  }

  /** An explosion, with everything that goes with it. */
  /** Something went off here. */
  onBlast: (c: THREE.Vector3, r: number) => void = () => {};
  blast(c: THREE.Vector3, o: BlastOpts) {
    this.onBlast(c, o.radius);
    const wide = o.hurtPlayer ? 0 : this.boons.n('wide');
    if (wide) o = { ...o, radius: o.radius * (1 + 0.18 * wide), breakRadius: o.breakRadius === undefined ? undefined : o.breakRadius * (1 + 0.12 * wide) };
    const color = o.color ?? new THREE.Color('#ff7a1a');
    if (o.crater) {
      this.terrain.crater(c, o.crater, o.depth ?? o.crater * 0.18);
      // whatever stood on the ground that just vanished comes loose
      for (const p of this.physics.around(c.x, c.z, o.crater * 1.15)) if (p.kind === 'fixed') this.physics.release(p);
    }
    if (!o.hurtPlayer) this.counters?.disrupt(c, Math.max(1.6, o.radius * 0.75));
    this.physics.throwing = !o.hurtPlayer; // rubble from an enemy's own attack doesn't hurt enemies
    this.physics.explode(c, o.radius, o.strength, { breakRadius: o.breakRadius, maxBreak: o.maxBreak, damage: o.damage, lift: o.lift, vaporize: o.vaporize });
    this.physics.throwing = true;
    if (o.trees) {
      for (const t of this.world.blast(c, o.trees)) {
        this.physics.removeTree(t);
        this.fx.debris(new THREE.Vector3(t.x, 2.5, t.z), 8, 5, t.species ? '#2f6238' : '#5f9440', 0.3, 0.8);
      }
    }
    if (o.burn) this.terrain.burn(c, o.burn, 0.9);
    this.terrain.ripple(c, Math.min(2.2, o.strength / 6));
    if (o.fx !== 0) this.fx.explosion(c, o.fx ?? 1, color, o.smoke ?? true);
    if (o.hurtPlayer) {
      this.onStrike(c, o.radius);
      const d = c.distanceTo(this.feet);
      if (d < o.radius) this.onHurt(o.hurtPlayer * (1 - 0.7 * (d / o.radius)), c);
    }
    this.shake(c, o.strength / 8);
    this.onNear(c, o.radius, true);
  }

  /** Cleave through everything: pieces, enemies, trees, clouds, mountains. Returns what was cut. */
  cleave(wedge: Wedge, range: number, budget: number) {
    this.counters?.split(wedge, range);
    const res = this.physics.cutPlane(wedge, range, budget);
    const scenery = this.world.cut(wedge);
    for (const t of this.world.trees) if (!t.alive) this.physics.removeTree(t);
    return { ...res, ...scenery };
  }

  /** Do something with what the player's power is made of named, so whatever it touches knows. */
  branded(brand: Brand, fn: () => void) { const was = this.brand; this.brand = brand; fn(); this.brand = was; }

  /** Hurt whatever target is within reach of a point (for spells that hit non-piece enemies). */
  strike(at: THREE.Vector3, radius: number, damage: number, kind: string) {
    let n = 0;
    this.counters?.disrupt(at, radius);
    this.onNear(at, radius, false);
    for (const t of this.targets) {
      if (t.alive && t.pos.distanceTo(at) < radius + t.radius) { t.damage(damage, kind, at); n++; }
    }
    return n;
  }
}
