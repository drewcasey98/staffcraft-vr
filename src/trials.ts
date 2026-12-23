import * as THREE from 'three';
import { Enemy, Horde, type PartDef } from './enemies';
import type { Stage } from './stage';
import { WATER_Y } from './terrain';
import { TILE } from './atlas';

/**
 * Trials: nobody to fight, only a clock. In a race you fly through rings, and
 * the best run you ever made flies along beside you. At the targets, every
 * board you hit counts, and one that gets away breaks your streak.
 */
type Spot = [x: number, z: number, height: number];
export interface Trial {
  id: string;
  name: string;
  blurb: string;
  you: [number, number, number];
  /** What earns gold, silver and bronze: seconds for a race (less is better), points at the targets. */
  marks: [number, number, number];
  /** The rings, in order. */
  rings?: Spot[];
  /** How big they are, when not the usual size. */
  ring?: number;
  /** Flown on the dragon. */
  dragon?: boolean;
  shoot?: 'near' | 'flung' | 'far';
  seconds?: number;
}

export const TRIALS: Trial[] = [
  { id: 'lap', name: 'Round the Valley', blurb: 'A race. Fly any way you like', you: [0, 92, 0], marks: [48, 62, 90],
    rings: [[0, 76, 6], [-20, 70, 9], [-46, 58, 9], [-70, 38, 12], [-86, 8, 10], [-84, -26, 14], [-64, -56, 11], [-34, -78, 16], [2, -86, 20], [38, -78, 14], [66, -56, 12], [86, -22, 9], [86, 14, 8], [68, 46, 12], [38, 68, 8], [6, 84, 5]] },
  { id: 'streets', name: 'Between the Houses', blurb: 'A race. Low, and full of corners', you: [0, 44, 0], marks: [34, 46, 70], ring: 2.1,
    rings: [[0, 34, 3], [0, 17, 3], [15, 3, 3.2], [27, -3, 3], [44, -3, 3], [45, -22, 3.4], [30, -31, 9], [13, -40, 3.2], [0, -56, 5], [-13, -40, 3.4], [-19.5, -25, 3.6], [-13, -13, 3.2], [-9, 1, 3.4], [-25, -5, 3.4], [-41, -5, 3.2], [-55, -5, 3.2]] },
  { id: 'sky', name: 'The Dragon Run', blurb: 'A race on the back of your dragon', you: [0, 60, 0], marks: [54, 68, 95], dragon: true,
    rings: [[0, 20, 20], [-24, -20, 36], [-62, -48, 22], [-88, -14, 9], [-70, 30, 28], [-39, 67, 4], [2, 88, 24], [48, 66, 44], [86, 24, 26], [70, -20, 10], [48, -66, 30], [6, -84, 52], [-22, -56, 24], [0, -20, 26], [0, 24, 12]] },
  { id: 'quick', name: 'Quick Hands', blurb: 'Boards spring up all round you', you: [0, 13, 0], marks: [13000, 8500, 4500], shoot: 'near', seconds: 50 },
  { id: 'birds', name: 'Clay Birds', blurb: 'Hit them before they come down', you: [-16.5, 65, Math.PI / 2], marks: [4800, 3200, 1600], shoot: 'flung', seconds: 60 },
  { id: 'far', name: 'The Long Shot', blurb: 'Far off, on roofs and towers. Farther is worth more', you: [0, 40, 0], marks: [9000, 5500, 2500], shoot: 'far', seconds: 60 },
];
export const MEDALS = [{ name: 'Gold', color: '#ffd24a' }, { name: 'Silver', color: '#dfe6f2' }, { name: 'Bronze', color: '#e0945a' }];

const GOLD = new THREE.Color('#ffd24a'), PALE = new THREE.Color('#fff3c0'), NEXT = new THREE.Color('#6fc8ff'), GHOST = new THREE.Color('#9fd8ff'), RED = new THREE.Color('#ff6a4a');
const BEAT = 0.2; // seconds between the points of a remembered run
const Zed = new THREE.Vector3(0, 0, 1);
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

// ------------------------------------------------------------------ the boards

const layer = (size: number, z: number, tint: string, glow = 0): PartDef[] => [0, Math.PI / 4].map((r, i) => ({ size: [size, size, 0.07], pivot: [0, 0, 0], offset: [0, 0, z + i * 0.012], tile: TILE.plaster, tint, glow, swing: 'none', rot: [0, 0, r] }));
const BOARD: PartDef[] = [...layer(1, 0, '#fff4e0', 0.35), ...layer(0.72, 0.05, '#ff3a2a', 0.45), ...layer(0.44, 0.1, '#fff4e0', 0.35), ...layer(0.2, 0.15, '#ffc23a', 1.4)];

/** A target on nothing at all. It turns to face you, and anything you do to it breaks it. */
class Board extends Enemy {
  /** Thrown boards have a speed, and come down. */
  flung: THREE.Vector3 | null = null;
  born = 0;
  life = 3;
  constructor(horde: Horde, x: number, z: number, size: number) { super(horde, 'board', size, 1, BOARD, x, z, 0, 1); this.radius = 0.62 * size; }
  get height() { return this.scale; }
  /** How much of its time is gone, 0 to 1. */
  get late() { return Math.min(1, this.born / this.life); }
  protected centre(out: THREE.Vector3) { out.copy(this.root); }
  protected onDeath() {
    const fx = this.stage.fx;
    fx.sparks(this.pos, GOLD, 40, 7);
    fx.shock(this.pos, PALE, 1.6 * this.scale, 0.25, 0.6);
    fx.sfx.at(this.pos).clang();
  }
  protected think(dt: number) {
    this.knock.set(0, 0, 0);
    this.born += dt;
    const f = this.stage.head;
    this.yaw = Math.atan2(f.x - this.root.x, f.z - this.root.z);
    if (this.flung) {
      this.flung.y -= 4.6 * dt;
      this.root.addScaledVector(this.flung, dt);
    }
  }
}
Horde.makers.board = (hd, x, z, _hp, pace) => new Board(hd, x, z, pace ?? 1);

// ------------------------------------------------------------------ the runner

/** How it went: the time or the points, which medal (0 gold, 3 none), and whether it was the best yet. */
export interface Result { value: number; medal: number; best: boolean; text: string }

export class Trials {
  index = 0;
  best: Record<string, number> = {};
  private t = 0;
  private points = 0;
  private at = 0;
  private spots: { p: THREE.Vector3; q: THREE.Quaternion }[] = [];
  private rings: THREE.Mesh[] = [];
  private pop = 0;
  private streak = 0;
  private wait = 0;
  private hits = 0;
  private side = 1;
  private count = 9;
  private was = new THREE.Vector3();
  private v = new THREE.Vector3();
  private path: number[] = [];
  private ghost: number[] | null = null;
  private roofs: THREE.Vector3[] = [];

  constructor(private stage: Stage, private horde: Horde) {
    try { const b = JSON.parse(localStorage.getItem('staffcraft.trials') ?? '{}'); if (b && typeof b === 'object') this.best = b; } catch { /* a clean slate */ }
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(1, i === 2 ? 0.03 : 0.055, 8, 48), new THREE.MeshBasicMaterial({ color: i ? NEXT : GOLD, transparent: true, opacity: [1, 0.55, 0.3][i], fog: false, toneMapped: false }));
      m.visible = false;
      stage.scene.add(m);
      this.rings.push(m);
    }
  }

  get trial() { return TRIALS[this.index]; }
  private get race() { return !!this.trial.rings; }
  private get R() { return this.trial.ring ?? (this.trial.dragon ? 5 : 2.6); }

  /** On to the next trial; the dragon's is left out until there is a dragon. */

  private medal(v: number, t = this.trial) { const i = t.marks.findIndex((m) => (t.rings ? v <= m : v >= m)); return i < 0 ? 3 : i; }
  /** The best medal won in each trial: 0 gold, 1 silver, 2 bronze, 3 none. */
  /** What there was to beat. */
  get marks(): [string, string][] { const t = this.trial, b = this.best[t.id]; return [...MEDALS.map((m, i): [string, string] => [m.name, this.show(t.marks[i])]), ['Your best', b ? this.show(b) : 'None yet']]; }
  get medals() { return TRIALS.map((t) => (this.best[t.id] ? this.medal(this.best[t.id], t) : 3)); }
  private show(v: number) { return this.race ? clock(v) : `${v} points`; }

  /** What the menu says about each trial: the best so far, and what is still to be won. */
  get notes() {
    return TRIALS.map((t, i) => {
      const b = this.best[t.id], m = this.medals[i], show = (v: number) => (t.rings ? clock(v) : `${v.toLocaleString('en-US')} points`);
      return b ? `Your best: ${show(b)}${m ? `. ${MEDALS[m - 1].name}: ${show(t.marks[m - 1])}` : ''}` : `${t.blurb}. Gold: ${show(t.marks[0])}`;
    });
  }

  get status() {
    if (this.race) return `Ring ${Math.min(this.at + 1, this.spots.length)} of ${this.spots.length}   ·   ${this.trial.name}`;
    return `${this.points} points${this.streak > 2 ? `   ·   ${this.streak} in a row` : ''}`;
  }
  get clock() { return String(Math.max(0, Math.floor(this.race ? this.t : (this.trial.seconds ?? 0) - this.t))); }
  /** How far along it is, 0 to 1. */
  get part() { return this.race ? this.at / Math.max(1, this.spots.length) : 1 - this.t / (this.trial.seconds ?? 1); }

  /** Sets out the course. The clock starts with `begin`. */
  prepare() {
    const s = this.stage, t = this.trial;
    this.t = this.points = this.at = this.streak = this.hits = this.wait = 0;
    this.count = 9;
    this.path = [];
    this.ghost = null;
    this.spots = [];
    this.roofs = [];
    if (t.rings) {
      const pts = t.rings.map(([x, z, h]) => {
        const floor = Math.max(WATER_Y, s.ground(x, z));
        // a ring never ends up inside a roof, wherever the town has grown
        const near = s.physics.around(x, z, this.R + 1);
        let y = floor + h;
        for (let k = 0; k < 24 && near.some((p) => Math.abs(p.pos.y - y) < this.R * 0.8 + p.radius * 0.5); k++) y += 1;
        return new THREE.Vector3(x, y, z);
      });
      this.spots = pts.map((p, i) => {
        const a = pts[i - 1] ?? this.v.set(t.you[0], p.y, t.you[1]).clone(), b = pts[i + 1] ?? p, d = b.clone().sub(p).normalize().add(p.clone().sub(a).normalize());
        return { p, q: new THREE.Quaternion().setFromUnitVectors(Zed, d.lengthSq() > 0.01 ? d.normalize() : Zed) };
      });
      try { const g = JSON.parse(localStorage.getItem(`staffcraft.run.${t.id}`) ?? 'null'); if (Array.isArray(g) && g.length > 5) this.ghost = g; } catch { /* nobody to race */ }
    } else if (t.shoot === 'far') {
      // the tops of whatever stands in front of you
      for (let i = 0; i < 160 && this.roofs.length < 40; i++) {
        const q = t.you[2] + (Math.random() - 0.5) * 2, r = 18 + Math.random() * 62, x = t.you[0] - Math.sin(q) * r, z = t.you[1] - Math.cos(q) * r;
        const hit = s.physics.raycast(new THREE.Vector3(x, 60, z), new THREE.Vector3(0, -1, 0), 90);
        if (hit?.piece && hit.point.y > s.ground(x, z) + 3.5 && !this.roofs.some((o) => o.distanceTo(hit.point) < 4)) this.roofs.push(hit.point.clone());
      }
    }
    this.place();
  }

  /** The seconds before it starts. */
  countdown(left: number, say: (n: string) => void) {
    const n = Math.ceil(left);
    if (n < this.count && n <= 3 && n > 0) { say(String(n)); this.stage.fx.sfx.tick(); this.stage.onHaptic(0.4, 60); }
    this.count = n;
    this.place();
  }

  begin() {
    this.was.copy(this.stage.head);
    this.stage.fx.sfx.perfect();
  }

  /** A board went down. */
  hit(e: Enemy) {
    if (!(e instanceof Board)) return;
    this.hits++;
    this.streak++;
    const base = this.trial.shoot === 'far' ? 60 + e.pos.distanceTo(this.stage.head) * 3.4 : 100 + 100 * (1 - e.late);
    const n = Math.round((base * (1 + Math.min(10, this.streak - 1) * 0.05)) / 10) * 10;
    this.points += n;
    this.horde.shots.say(`+${n}`, e.pos, '#ffe9a0', e.scale * 0.6, 1.1);
    this.stage.onHaptic(0.5, 60);
  }

  stop() { for (const m of this.rings) m.visible = false; }

  private place() {
    for (let i = 0; i < 3; i++) {
      const s = this.spots[this.at + i], m = this.rings[i];
      m.visible = !!s;
      if (!s) continue;
      m.position.copy(s.p); m.quaternion.copy(s.q);
      m.scale.setScalar(this.R * (i ? 0.94 : 1 + 0.03 * Math.sin(this.t * 6)));
    }
  }

  update(dt: number): Result | null {
    if (dt <= 0) return null;
    this.t += dt;
    return this.race ? this.fly(dt) : this.shoot(dt);
  }

  private fly(dt: number): Result | null {
    const s = this.stage, fx = s.fx, head = s.head, ring = this.spots[this.at];
    // how close the last step came to the middle of the ring
    const step = this.v.subVectors(head, this.was), len = step.lengthSq();
    const k = len > 0 ? THREE.MathUtils.clamp(-(this.was.x - ring.p.x) * step.x / len - (this.was.y - ring.p.y) * step.y / len - (this.was.z - ring.p.z) * step.z / len, 0, 1) : 0;
    const miss = this.was.clone().addScaledVector(step, k).distanceTo(ring.p);
    this.was.copy(head);
    if (this.path.length / 3 < this.t / BEAT) this.path.push(Math.round(head.x * 10), Math.round(head.y * 10), Math.round(head.z * 10));
    if (miss < this.R) {
      this.at++;
      fx.shock(ring.p, GOLD, this.R * 1.7, 0.4, 0.7);
      fx.sparks(ring.p, PALE, 50, 9);
      fx.sfx.perfect();
      s.onHaptic(0.7, 90);
      if (this.at >= this.spots.length) return this.finish(Math.round(this.t * 10) / 10);
    }
    this.place();
    const to = this.spots[this.at], d = to.p.distanceTo(head);
    // a line from one ring to the next, and an arrow in front of you for when it is out of sight
    if (this.spots[this.at + 1]) fx.segs.line(to.p, this.spots[this.at + 1].p, 0.05, NEXT);
    const eye = new THREE.Vector3(0, 0, -1).applyQuaternion(s.look), dir = to.p.clone().sub(head).divideScalar(d || 1);
    if (dir.dot(eye) < 0.86) {
      const c = head.clone().addScaledVector(eye, 1.5).add(new THREE.Vector3(0, -0.32, 0)), tip = c.clone().addScaledVector(dir, 0.2), side = new THREE.Vector3().crossVectors(dir, eye).normalize().cross(dir).multiplyScalar(0.09);
      fx.segs.line(c.clone().addScaledVector(dir, -0.2), tip, 0.012, GOLD);
      fx.segs.line(tip, tip.clone().addScaledVector(dir, -0.12).add(side), 0.012, GOLD);
      fx.segs.line(tip, tip.clone().addScaledVector(dir, -0.12).sub(side), 0.012, GOLD);
    }
    fx.segs.line(to.p.clone().setY(to.p.y + this.R + 0.4), to.p.clone().setY(to.p.y + this.R + 14), 0.03 + d * 0.0012, GOLD);
    this.haunt(dt);
    return this.t > this.trial.marks[2] * 2.5 ? { value: 0, medal: 3, best: false, text: 'Out of time' } : null;
  }

  /** The best run so far, flown again beside you. */
  private haunt(dt: number) {
    const g = this.ghost;
    if (!g) return;
    const at = (t: number, out: THREE.Vector3) => { const f = THREE.MathUtils.clamp(t / BEAT, 0, g.length / 3 - 1.001), i = Math.floor(f), k = f - i; return out.set(g[i * 3] + (g[i * 3 + 3] - g[i * 3]) * k, g[i * 3 + 1] + (g[i * 3 + 4] - g[i * 3 + 1]) * k, g[i * 3 + 2] + (g[i * 3 + 5] - g[i * 3 + 2]) * k).multiplyScalar(0.1); };
    if (this.t / BEAT > g.length / 3 + 3) return;
    const fx = this.stage.fx, a = at(this.t, new THREE.Vector3());
    if (a.distanceTo(this.stage.head) < 1.2) return; // never in your face
    let b = a.clone();
    for (let i = 1; i <= 6; i++) { const c = at(this.t - i * 0.12, new THREE.Vector3()); fx.segs.line(b, c, 0.1 * (1 - i / 7), GHOST); b = c; }
    if (Math.random() < dt * 40) fx.glow.emit(a.clone().add(this.v.randomDirection().multiplyScalar(0.25)), new THREE.Vector3(0, 0.2, 0), GHOST, 0.5, { size: 0.16 });
  }

  private shoot(dt: number): Result | null {
    const s = this.stage, t = this.trial, boards = this.horde.list.filter((e): e is Board => e instanceof Board);
    for (const b of boards) {
      const d = b.root.distanceTo(s.head);
      if (t.shoot === 'far') s.fx.segs.line(b.root.clone().setY(b.root.y + b.scale), b.root.clone().setY(b.root.y + b.scale + 14), 0.02 + d * 0.0012, b.late > 0.7 ? RED : GOLD);
      if (b.born > b.life || (b.flung && b.root.y < s.ground(b.root.x, b.root.z) + 0.4)) {
        // it got away
        s.fx.smoke.emit(b.pos.clone(), new THREE.Vector3(0, 0.6, 0), PALE, 0.6, { size: 0.6, grow: 1.5, alpha: 0.4 });
        this.horde.drop(b);
        this.streak = 0;
      }
    }
    this.wait -= dt;
    const left = (t.seconds ?? 0) - this.t, busy = this.horde.list.length;
    if (left <= 0) { for (const b of [...boards]) this.horde.drop(b); return this.finish(this.points); }
    if (left > 1.2 && this.wait <= 0) {
      const [px, pz, yaw] = [t.you[0], t.you[1], t.you[2]];
      const spawn = (x: number, z: number, y: number, size: number, life: number) => { const b = this.horde.spawn('board', x, z, undefined, size) as Board; b.root.y = y; b.life = life; return b; };
      if (t.shoot === 'near' && busy < 3 + Math.floor(this.t / 20)) {
        this.wait = 0.28;
        // clear air, not too close to one that is already there
        for (let i = 0; i < 12; i++) {
          const q = yaw + (Math.random() - 0.5) * (1.8 + this.t * 0.03), r = 5 + Math.random() * 10, x = px - Math.sin(q) * r, z = pz - Math.cos(q) * r, y = s.ground(x, z) + 1.1 + Math.random() * (1.5 + r * 0.25), p = this.v.set(x, y, z);
          if (boards.some((b) => b.root.distanceTo(p) < 2) || s.physics.around(x, z, 0.9).some((o) => Math.abs(o.pos.y - y) < 0.8 + o.radius)) continue;
          const eye = s.head, dir = p.clone().sub(eye), len = dir.length(), hit = s.physics.raycast(eye.clone(), dir.divideScalar(len), len - 0.6);
          if (hit?.piece) continue;
          spawn(x, z, y, 1, Math.max(1.9, 3.6 - this.t * 0.03));
          s.fx.sfx.at(p).click();
          break;
        }
      } else if (t.shoot === 'flung' && busy < 4) {
        this.wait = Math.max(1.1, 2.1 - this.t * 0.016);
        const pair = this.t > 15 && Math.random() < 0.6 ? 2 : 1;
        for (let i = 0; i < pair; i++) {
          this.side *= -1;
          const ahead = 16 + Math.random() * 8, out = this.side * (8.5 + Math.random() * 2.5), fx = -Math.sin(yaw), fz = -Math.cos(yaw), x = px + fx * ahead - fz * out, z = pz + fz * ahead + fx * out;
          const b = spawn(x, z, Math.max(WATER_Y, s.ground(x, z)) + 1.2, 1.5, 9);
          b.radius = 1.5; // near enough is good enough for something that moves
          b.life = 4.2;
          b.flung = new THREE.Vector3(fz * this.side, 0, -fx * this.side).multiplyScalar(4.5 + Math.random() * 2.5).setY(8 + Math.random() * 2);
          s.fx.sfx.at(b.root).whoosh();
        }
      } else if (t.shoot === 'far' && busy < 2 && this.roofs.length) {
        this.wait = 0.5;
        const p = this.roofs[Math.floor(Math.random() * this.roofs.length)];
        if (!boards.some((b) => b.root.distanceTo(p) < 6)) { spawn(p.x, p.z, p.y + 1.5, 1.2 + p.distanceTo(s.head) * 0.018, 6.5); s.fx.sfx.click(); }
      }
    }
    return null;
  }

  private finish(value: number): Result {
    this.stop();
    const t = this.trial, medal = this.medal(value), old = this.best[t.id], best = !old || (this.race ? value < old : value > old);
    if (best && value > 0) {
      this.best[t.id] = value;
      try {
        localStorage.setItem('staffcraft.trials', JSON.stringify(this.best));
        if (this.race) localStorage.setItem(`staffcraft.run.${t.id}`, JSON.stringify(this.path));
      } catch { /* private browsing */ }
    }
    const next = medal ? `${MEDALS[medal - 1].name} is ${this.show(t.marks[medal - 1])}` : 'Nothing left to prove';
    return { value, medal, best, text: `${this.show(value)}${best && old ? `, your best by ${this.race ? (old - value).toFixed(1) + ' s' : value - old}` : old && !best ? `. Your best is ${this.show(old)}` : ''}. ${next}` };
  }
}
