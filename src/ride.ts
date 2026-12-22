import * as THREE from 'three';
import type { Stage } from './stage';
import type { Aim } from './spells';
import type { Piece } from './pieces';
import type { Flight } from './elements';
import type { Gather } from './gather';
import type { Ribbon } from './flow';
import { TILE } from './atlas';
import { GLINT } from './effects';

/**
 * Going places on the elements themselves. Hold and point:
 *
 * - Water: a wave rears up under you and carries you over land and lake. Point
 *   upward and it freezes as it goes, so you slide up a ramp of your own ice.
 * - Earth: a slab breaks out of the ground under your feet and flies. Let go
 *   and it hangs there, a place to stand, until you step off or land it.
 *
 * Nothing solid is asked to carry the player: `Flight.carry` moves them, and
 * the wave, the ice and the stone are put where their feet are.
 */
const SURF = 12, SLIDE = 13, SLAB = 14; // m/s
const TILE_LEN = 1.05; // metres of ramp per block of ice
const MAX_TILES = 64, MAX_POSTS = 10;
const MELT = 7; // seconds a ramp lasts
const RAM = 7; // m/s at which a slab goes through walls instead of into them

type Way = 'wave' | 'ice' | 'slab';
interface TileOfIce { p: Piece; t: number }

export class Ride {
  /** What is carrying the player now. */
  way: Way | null = null;
  private tiles: TileOfIce[] = [];
  private posts: TileOfIce[] = [];
  private lastTile = new THREE.Vector3();
  private dir = new THREE.Vector3(0, 0, -1);
  private vel = new THREE.Vector3();
  private t = 0;
  private slab: Piece | null = null;
  private slabFrom = new THREE.Vector3();
  private parked = false;
  private ribs: Ribbon[] = [];
  private beat = 0;
  private sip = 0;
  private hitAt = 0;
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private side = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private m = new THREE.Matrix4();
  private c = new THREE.Color();

  constructor(private stage: Stage, private flight: Flight, private gather: Gather) {}

  /** A stone slab is waiting under the player's feet. */
  get waiting() { return this.way === 'slab' && this.parked; }

  /** Standing on a ramp of ice. */
  icy(x: number, y: number, z: number) { return this.tiles.some((o) => Math.abs(o.p.pos.x - x) < 1.1 && Math.abs(o.p.pos.z - z) < 1.1 && Math.abs(y - o.p.pos.y) < 0.8); }

  /** The ride begins (or a parked slab moves off again). False if it can't. */
  begin(el: 'water' | 'earth', aim: Aim): boolean {
    if (el === 'earth' && this.waiting) { this.parked = false; return true; }
    this.drop();
    if (!this.flight.rideable) { this.stage.nature.onNote('No room to ride here', 'You move by really walking in this mode', '#d8b070'); return false; }
    const s = this.stage, feet = s.feet;
    this.dir.copy(aim.dir).setY(0);
    if (this.dir.lengthSq() < 0.01) this.dir.set(0, 0, -1).applyQuaternion(s.look).setY(0);
    this.dir.normalize();
    this.vel.set(0, 0, 0);
    this.t = this.beat = this.sip = this.hitAt = 0;
    this.parked = false;
    if (el === 'water') {
      this.way = 'wave';
      this.lastTile.set(1e9, 0, 0);
      const src = this.gather.origin('water');
      if (src) for (let k = 0; k < 4; k++) this.gather.strand('water', src, () => s.feet, 0.3, 0.35, 0.8 + src.distanceTo(feet) * 0.1, 0.8, k * 0.03);
      s.fx.sfx.whoosh();
      return true;
    }
    this.way = 'slab';
    // it tears out of the ground right where you stand
    const at = feet.clone();
    at.y = s.ground(at.x, at.z);
    this.slab = s.physics.add({
      p: at.clone().setY(at.y - 0.5), size: new THREE.Vector3(1.7, 0.42, 2.1), tile: TILE.earth, tint: new THREE.Color('#d2c4b0'), density: 2.4, kind: 'kinematic', temp: true, frag: false,
      uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
    });
    this.slab.collider?.setSensor(true);
    this.slabFrom.copy(at).setY(at.y - 0.5);
    if (feet.y - at.y < 1.5) {
      s.terrain.dig(at, 1.7, 0.45);
      s.fx.debris(at, 14, 5, '#8a7460', 0.16, 1.2);
      s.fx.dust(at, 2.6);
      s.terrain.ripple(at, 1.4);
    }
    s.fx.sfx.at(at).crack();
    s.fx.sfx.rumble(0.8, 0.5);
    s.onHaptic(0.8, 140);
    return true;
  }

  /** The hand let go: a wave rolls on without you, a slab stays where it is. */
  end() {
    if (this.way === 'slab') {
      const s = this.stage, f = s.feet;
      if (this.slab && f.y - s.ground(f.x, f.z) < 1.1) this.drop(); else this.parked = true;
      return;
    }
    if (this.way === 'wave') this.breakWave(); else this.flight.brake(0.12); // and on a ramp you come to rest at the top of it
    this.way = null;
    this.clearRibs();
  }

  /** Whatever was carrying the player is gone. */
  drop() {
    if (this.slab && !this.slab.gone) {
      this.stage.fx.debris(this.slab.pos, 10, 3, '#8a7460', 0.16);
      this.stage.fx.sfx.at(this.slab.pos).crack();
      for (const f of this.stage.physics.fracture(this.slab)) f.body?.setLinvel({ x: this.vel.x * 0.5, y: -1, z: this.vel.z * 0.5 }, true);
    }
    this.slab = null;
    this.way = null;
    this.parked = false;
    this.clearRibs();
  }

  reset() {
    this.slab = null;
    this.way = null;
    this.parked = false;
    this.tiles.length = this.posts.length = 0;
    this.clearRibs();
  }

  private clearRibs() { for (const r of this.ribs) this.stage.fx.flows.release(r); this.ribs.length = 0; }

  /** The wave topples forward and spends itself. */
  private breakWave() {
    const s = this.stage, at = s.feet.clone().addScaledVector(this.dir, 1.5);
    at.y = s.ground(at.x, at.z) + 0.3;
    for (let k = 0; k < 14; k++) s.fx.smoke.emit(at, this.v.randomDirection().multiplyScalar(2.5).setY(1 + Math.random() * 3).addScaledVector(this.dir, 5), this.c.set('#eaf6ff'), 0.9 + Math.random() * 0.5, { size: 0.9, grow: 1.7, alpha: 0.25, drag: 1.3 });
    s.nature.wet(at, 4);
    s.branded('water', () => { s.physics.push(at, this.dir, 9, 50, 9, 18); s.strike(at, 3, 20, 'blast'); });
    s.fx.sfx.at(at).boom(0.5);
  }

  /**
   * `aim` is where the hand points, or null when it is not held.
   * `feed` takes water from the world and says whether there was any.
   */
  update(dt: number, aim: Aim | null, feed: (share: number) => boolean) {
    this.melt(dt);
    if (!this.way || dt <= 0) return;
    this.t += dt;
    this.beat -= dt;
    if (aim) {
      this.v.copy(aim.dir).setY(0);
      if (this.v.lengthSq() > 0.02) {
        // steering is a lean, not a snap
        this.v.normalize();
        this.dir.lerp(this.v, 1 - Math.exp(-3.2 * dt)).setY(0).normalize();
      }
    }
    if (this.way === 'slab') this.updateSlab(dt, aim); else if (aim) this.updateWater(dt, aim, feed); else this.end();
  }

  private updateWater(dt: number, aim: Aim, feed: (share: number) => boolean) {
    const s = this.stage, feet = s.feet, up = aim.dir.y;
    this.sip -= dt;
    if (this.sip <= 0) { this.sip = 0.5; if (!feed(0.5)) { this.end(); return; } }
    const ground = Math.max(s.ground(feet.x, feet.z), s.terrain.waterLevel), high = feet.y - ground;
    const climb = up > 0.22 || (this.way === 'ice' && high > 2.6 && up > -0.75);
    if (climb && this.way === 'wave') { this.way = 'ice'; this.clearRibs(); this.lastTile.set(1e9, 0, 0); s.fx.sfx.ice(); s.nature.douse(feet, 2); }
    if (!climb && this.way === 'ice') this.way = 'wave';
    if (this.way === 'ice') {
      const rise = THREE.MathUtils.clamp(up < 0.12 && up > -0.12 ? 0 : up, -0.6, 0.62);
      const flat = Math.sqrt(1 - rise * rise), pace = SLIDE * (rise < 0 ? 1 - rise * 0.5 : 1 - rise * 0.25);
      this.vel.copy(this.dir).multiplyScalar(flat * pace).setY(rise * pace);
      if (high < 0.15 && this.vel.y < 0) this.vel.y = 0;
      if (!this.flight.carry(this.vel, 4.5, high > 2.5 ? 0.45 : 0)) { this.end(); return; }
      this.layIce();
    } else {
      // stay on the crest: a little above whatever is under it, land or lake
      const ahead = this.w.copy(feet).addScaledVector(this.dir, 2.5), next = Math.max(s.ground(ahead.x, ahead.z), s.terrain.waterLevel);
      const crest = Math.max(ground, next) + 1.45 * Math.min(1, this.t * 2.5) + Math.sin(this.t * 3) * 0.08;
      this.vel.copy(this.dir).multiplyScalar(SURF * Math.min(1, 0.35 + this.t * 1.2)).setY(THREE.MathUtils.clamp((crest - feet.y) * 5, -7, 7));
      if (!this.flight.carry(this.vel, 5, 0)) { this.end(); return; }
      this.drawWave(dt);
      if (this.beat <= 0) {
        this.beat = 0.12;
        const at = this.w.copy(feet).addScaledVector(this.dir, 1.8);
        at.y = s.ground(at.x, at.z) + 0.5;
        s.nature.wet(at, 2.6);
        s.terrain.ripple(at, 0.7);
        s.branded('water', () => {
          s.physics.smash(at, 1.7, this.dir, 6);
          s.strike(at, 1.9, 9, 'blast');
          for (const t of s.targets) if (t.alive && t.pos.distanceTo(at) < 3 + t.radius) t.soak?.(4);
        });
      }
    }
    if (this.hitAt <= 0) { this.hitAt = 0.34; s.fx.sfx.whoosh(); }
    this.hitAt -= dt;
    s.onHaptic(0.12, 20);
  }

  private layIce() {
    const s = this.stage, feet = s.feet;
    // a block goes down a little ahead of the feet, so there is always ice to slide onto
    const speed = this.vel.length() || 1, fwd = this.w.copy(this.vel).divideScalar(speed), at = this.v.copy(feet).addScaledVector(fwd, 0.75);
    if (at.distanceTo(this.lastTile) < TILE_LEN * 0.92) return;
    const first = this.lastTile.x > 1e8;
    this.lastTile.copy(at);
    this.side.crossVectors(fwd, THREE.Object3D.DEFAULT_UP).normalize();
    const up = new THREE.Vector3().crossVectors(this.side, fwd).normalize();
    this.q.setFromRotationMatrix(this.m.makeBasis(this.side, up, fwd.clone().negate()));
    const p = at.clone().addScaledVector(up, -0.2);
    const piece = s.physics.add({
      p, q: this.q, size: new THREE.Vector3(1.5 + Math.random() * 0.25, 0.24, TILE_LEN * (first ? 1.5 : 1.12)), tile: TILE.ice, glow: 1.3, tint: new THREE.Color('#dff6ff'), density: 0.9, kind: 'fixed', temp: true, frag: false,
      uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
    });
    this.tiles.push({ p: piece, t: MELT });
    for (let k = 1; k <= 3; k++) s.after(k * 0.09, () => { if (!piece.gone) s.physics.setGlow(piece, 1.3 - k * 0.3); });
    s.fx.glow.burst(p, 4, 2, this.c.set('#e6f8ff'), 0.7, { size: 0.06, drag: 1.6, shape: GLINT });
    for (const k of [-1, 1]) s.fx.smoke.emit(new THREE.Vector3().copy(p).addScaledVector(this.side, k * 0.8), new THREE.Vector3((Math.random() - 0.5), 0.3, (Math.random() - 0.5)), this.c.set('#f0f9ff'), 0.8, { size: 0.4, grow: 1.6, alpha: 0.2, drag: 1.4 });
    // every so often it sends a leg of ice down to stand on
    const g = s.ground(p.x, p.z), h = p.y - g;
    if (this.tiles.length % 5 === 0 && h > 1.2 && h < 16) {
      const post = s.physics.add({
        p: new THREE.Vector3(p.x, g + h / 2 - 0.2, p.z), q: new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.random()), size: new THREE.Vector3(0.34, h, 0.34), tile: TILE.ice, glow: 0.7, tint: new THREE.Color('#cfeeff'),
        density: 0.9, kind: 'fixed', temp: true, frag: false, uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
      });
      this.posts.push({ p: post, t: MELT });
      if (this.posts.length > MAX_POSTS) this.thaw(this.posts.shift()!.p);
    }
    if (h < 1.2) s.terrain.frost(p, 1.3, 0.8);
    if (this.tiles.length > MAX_TILES) this.thaw(this.tiles.shift()!.p);
  }

  private thaw(p: Piece) {
    if (p.gone) return;
    const s = this.stage;
    if (p.kind === 'fixed') {
      s.fx.glow.burst(p.pos, 3, 1.5, this.c.set('#dff4ff'), 0.6, { size: 0.06, gravity: -5, shape: GLINT });
      if (Math.random() < 0.4) s.fx.debris(p.pos, 3, 1.5, '#cfefff', 0.12, 0.3);
    }
    s.physics.remove(p);
  }

  /** Old ice goes back to water, but never from under the player's feet. */
  private melt(dt: number) {
    const f = this.stage.feet;
    for (const list of [this.tiles, this.posts]) for (let i = 0; i < list.length; i++) {
      const o = list[i];
      o.t -= dt;
      if (o.t > 0 || (!o.p.gone && o.t > -20 && Math.hypot(o.p.pos.x - f.x, o.p.pos.z - f.z) < 2.6 && f.y - o.p.pos.y > -0.5 && f.y - o.p.pos.y < 2)) continue;
      this.thaw(o.p);
      list.splice(i--, 1);
    }
  }

  private drawWave(dt: number) {
    const s = this.stage, feet = s.feet, flows = s.fx.flows;
    while (this.ribs.length < 4) this.ribs.push(flows.ribbon('water', this.ribs.length < 3 ? 18 : 22, 6));
    const grow = Math.min(1, this.t * 2.5), side = this.side.set(-this.dir.z, 0, this.dir.x), T = this.t;
    // three rolls of water across the way you are going: the back of the wave, the crest you stand on, the lip in front
    const rows: [number, number, number, number][] = [[-1.5, 0.35, 0.75, 6.2], [-0.35, 0.2, 0.95, 5.4], [1.9, 0.05, 0.5, 5.2]];
    for (let k = 0; k < 3; k++) {
      const r = this.ribs[k], [back, y, rad, width] = rows[k];
      for (let j = 0; j < r.n; j++) {
        const t = j / (r.n - 1), u = t * 2 - 1, lat = u * width * 0.5;
        const f = back - Math.abs(u) ** 1.6 * 2.2, p = r.pts[j];
        p.set(feet.x + side.x * lat + this.dir.x * f, 0, feet.z + side.z * lat + this.dir.z * f);
        const g = Math.max(s.ground(p.x, p.z), s.terrain.waterLevel), top = feet.y - 0.55 + y - 0.45;
        p.y = g + (Math.max(0.1, top - g)) * (1 - u * u * 0.75) + Math.sin(T * 6 + u * 5 + k) * 0.09;
        r.rad[j] = rad * grow * (1 - u * u * 0.7) * (1 + Math.sin(T * 9 + j) * 0.05);
        r.alp[j] = Math.min(1, (1 - Math.abs(u)) * 4);
        r.age[j] = Math.abs(u) * 0.35;
      }
      r.commit(r.n);
    }
    // the wake, drawn out behind
    const tail = this.ribs[3];
    for (let j = 0; j < tail.n; j++) {
      const t = j / (tail.n - 1), p = tail.pts[j];
      p.set(feet.x - this.dir.x * (1.8 + t * 8) + side.x * Math.sin(t * 7 - T * 8) * 0.5 * t, 0, feet.z - this.dir.z * (1.8 + t * 8) + side.z * Math.sin(t * 7 - T * 8) * 0.5 * t);
      p.y = Math.max(s.ground(p.x, p.z), s.terrain.waterLevel) + 0.15 + (1 - t) * 0.5;
      tail.rad[j] = grow * (0.6 - t * 0.45);
      tail.alp[j] = Math.min(1, (1 - t) * 1.6);
      tail.age[j] = t * 0.6;
    }
    tail.commit(tail.n);
    // spray thrown off both shoulders
    const n = Math.min(4, Math.ceil(dt * 160));
    for (let i = 0; i < n; i++) {
      const k = i % 2 ? 1 : -1, p = this.v.copy(feet).addScaledVector(side, k * (1.2 + Math.random() * 1.4)).addScaledVector(this.dir, 0.9 - Math.random());
      p.y = Math.max(s.ground(p.x, p.z), s.terrain.waterLevel) + 0.4 + Math.random() * 0.6;
      s.fx.smoke.emit(p, new THREE.Vector3(side.x * k * 2.5, 1.5 + Math.random() * 2, side.z * k * 2.5).addScaledVector(this.dir, 4), this.c.set('#eef8ff'), 0.7, { size: 0.45, grow: 1.8, alpha: 0.26, drag: 1.2 });
      s.fx.glow.emit(p, new THREE.Vector3(side.x * k * 3, 3 + Math.random() * 2.5, side.z * k * 3).addScaledVector(this.dir, 6), this.c.set('#bfe8ff'), 0.7, { size: 0.05, gravity: -9, shape: GLINT });
    }
  }

  private updateSlab(dt: number, aim: Aim | null) {
    const s = this.stage, feet = s.feet, slab = this.slab;
    if (!slab || slab.gone) { this.drop(); return; }
    const ground = Math.max(s.ground(feet.x, feet.z), s.terrain.waterLevel), high = feet.y - ground;
    const free = Math.min(1, this.t / 0.45); // it takes a moment to come loose
    if (aim && !this.parked) {
      const up = Math.abs(aim.dir.y) < 0.1 ? 0 : aim.dir.y;
      this.vel.copy(this.dir).multiplyScalar(SLAB * Math.sqrt(1 - up * up)).setY(up * SLAB * 0.8).multiplyScalar(free);
      if (high < 0.7) this.vel.y = Math.max(this.vel.y, (0.8 - high) * 4);
    } else {
      this.vel.set(0, Math.sin(this.t * 1.7) * 0.12, 0);
      if (this.parked && high < 0.5) { this.drop(); return; }
    }
    if (!this.flight.carry(this.vel, this.parked ? 3 : 3.2, this.parked ? 0.3 : high > 1.5 ? 0.6 : 0, this.parked)) { this.drop(); return; }

    // the stone sits under the feet and leans into its turns
    const now = this.flight.velocity, speed = Math.hypot(now.x, now.z), k = Math.min(1, this.t / 0.3);
    const roll = THREE.MathUtils.clamp((this.dir.x * now.z - this.dir.z * now.x) * 0.03, -0.3, 0.3), nose = THREE.MathUtils.clamp(now.y * 0.025, -0.25, 0.25);
    this.q.setFromEuler(new THREE.Euler(nose, Math.atan2(-this.dir.x, -this.dir.z), roll, 'YXZ'));
    const at = this.v.copy(feet).setY(feet.y - 0.24);
    if (k < 1) at.y = THREE.MathUtils.lerp(this.slabFrom.y, at.y, k * k * (3 - 2 * k));
    s.physics.moveKinematic(slab, at, this.q);
    // grit falls from it the whole way
    if (Math.random() < 0.5 + speed * 0.05) s.fx.smoke.emit(this.w.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 1.5, -0.3, (Math.random() - 0.5) * 1.8)), new THREE.Vector3(0, -1.2, 0), this.c.setHSL(0.09, 0.3, 0.42), 0.8, { size: 0.16, grow: 1.4, alpha: 0.4, drag: 0.7 });
    if (Math.random() < 0.12) s.fx.debris(at, 1, 0.6, '#7d6a54', 0.09, 0);

    if (this.beat <= 0 && speed > RAM) {
      this.beat = 0.08;
      const dir = this.w.set(now.x, 0, now.z).normalize(), nosePt = feet.clone().addScaledVector(dir, 1.9).setY(feet.y + 0.6);
      let n = 0, hit = 0;
      s.branded('stone', () => {
        n = s.physics.smash(nosePt, 1.7, dir, 9);
        hit = s.strike(nosePt, 1.7, 26, 'blast');
      });
      if (n + hit > 0) {
        s.fx.dust(nosePt, 1.6);
        s.fx.sfx.at(nosePt).crack();
        s.shake(nosePt, 1.2);
        this.flight.brake(n > 6 ? 0.75 : 0.9);
      }
    }
    this.hitAt -= dt;
    if (!this.parked && this.hitAt <= 0) { this.hitAt = 0.5; s.fx.sfx.rumble(0.5, 0.18); s.onHaptic(0.1, 40); }
  }
}
