import * as THREE from 'three';
import { Enemy } from './enemies';

/**
 * What every boss has in common: phases, and moves strung together into
 * sequences the player has to answer one after another. Finishing a long
 * sequence leaves the boss winded for a moment, which is the time to hit back.
 */

/** One step of a move. `t` counts up from the moment it began; return true when it is over. */
export type Move = (t: number, dt: number) => boolean;

export abstract class Boss extends Enemy {
  protected phase = 1;
  protected move = '';
  private t = -1;
  private prev = -1;
  private queue: string[] = [];
  private chain = 0;
  private gap = 0;
  protected colossal = true;
  protected cd = 3;
  /** How many last-instant counters it has taken since it last reeled. */
  private poise = 0;
  protected abstract readonly moves: Record<string, Move>;
  /** Choose what to do next, `dist` metres from the player: one move, or several in a row. */
  protected abstract plan(dist: number): string[];
  /** Between attacks (walking, circling). */
  protected abstract roam(dt: number, dist: number): void;
  /** Seconds between sequences. */
  protected abstract rest(): number;
  /** Health fractions where the next phase begins. */
  protected get turns() { return this.nightmare ? [0.68, 0.36] : [0.5]; }
  protected get nightmare() { return this.horde.nightmare; }
  protected onPhase(_n: number) {}

  /** True on the one frame in which the current move passes this moment. */
  protected at(x: number) { return this.prev < x && this.t >= x; }

  protected begin(...moves: string[]) { this.queue = moves; this.chain = moves.length; this.gap = 0; this.move = ''; }

  protected hurt(_amount: number, _kind: string) {
    const turn = this.turns[this.phase - 1];
    if (turn !== undefined && this.hp < this.maxHp * turn) {
      this.phase++;
      this.horde.onTurn(this, this.phase);
      this.onPhase(this.phase);
    }
  }

  /** It takes a blow turned aside, or three shots, to put something this big off its feet. */
  perfected() {
    this.poise += this.strikeIn < Infinity ? 3 : 1;
    if (this.poise >= 3) { this.poise = 0; this.stagger(this.nightmare ? 3.2 : 4); }
    else this.stage.fx.shock(this.pos, new THREE.Color('#ffd24a'), this.radius * 1.6, 0.4, 0.5);
  }

  protected jolt() { this.stage.fx.shock(this.pos, new THREE.Color('#9fd8ff'), this.radius * 1.4, 0.35, 0.6); }

  protected entered() { super.entered(); this.queue = []; this.move = ''; this.t = this.prev = -1; this.cd = 1.1; }

  protected reeling() { this.queue = []; this.move = ''; this.t = -1; this.strikeIn = Infinity; this.cd = 1.2; }

  protected think(dt: number) {
    const f = this.stage.feet;
    const dist = Math.hypot(f.x - this.root.x, f.z - this.root.z);
    if (this.move) {
      this.prev = this.t;
      this.t = Math.max(0, this.t) + (this.prev < 0 ? 0 : dt);
      if (this.moves[this.move](this.t, dt)) {
        this.move = '';
        this.strikeIn = Infinity;
        this.gap = 0.25;
        if (!this.queue.length) {
          this.cd = this.rest();
          if (this.chain >= 3) { this.move = 'winded'; this.t = this.prev = -1; this.chain = 0; }
        }
      }
      return;
    }
    if (this.queue.length) {
      this.gap -= dt;
      if (this.gap <= 0) { this.move = this.queue.shift()!; this.t = this.prev = -1; }
      return;
    }
    this.roam(dt, dist);
    this.cd -= dt;
    if (this.cd <= 0) this.begin(...this.plan(dist));
  }

  /** Out of breath after a long sequence: slumped, core glowing, wide open for a couple of seconds. */
  protected winded: Move = (t, dt) => {
    const A = this.angles, k = Math.min(1, dt * 5);
    A.armL += (0.35 - A.armL) * k; A.armR += (0.35 - A.armR) * k; A.head += (0.5 - A.head) * k;
    A.legL += (0 - A.legL) * k; A.legR += (0 - A.legR) * k;
    this.lean += (0.3 + Math.sin(t * 3) * 0.05 - this.lean) * Math.min(1, dt * 9);
    if (Math.random() < dt * 14) this.stage.fx.smoke.emit(this.pos.clone().addScaledVector(this.forward(), this.scale * 0.4), new THREE.Vector3(0, 1.5, 0).addScaledVector(this.forward(), 1.5), new THREE.Color('#8a7468'), 1.4, { size: 0.35 * this.scale * 0.3, grow: 1.5 });
    return t > (this.nightmare ? 2.4 : 3);
  };

  /** Is the player standing in this beam? Hurts them if so (their shield still counts). */
  protected burnAlong(from: THREE.Vector3, to: THREE.Vector3, width: number, damage: number) {
    const { head, feet } = this.stage;
    const seg = new THREE.Line3(from, to), p = new THREE.Vector3(), q = new THREE.Vector3();
    for (const y of [head.y - 0.15, (head.y + feet.y) / 2, feet.y + 0.2]) {
      p.set(head.x, y, head.z);
      seg.closestPointToPoint(p, true, q);
      if (q.distanceTo(p) < width + 0.3) { this.stage.onHurt(damage, from); return true; }
    }
    return false;
  }
}

/** A point on the ground. */
export function onGround(e: { ground(x: number, z: number): number }, x: number, z: number) { return new THREE.Vector3(x, e.ground(x, z), z); }
