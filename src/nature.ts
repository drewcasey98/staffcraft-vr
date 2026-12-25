import { ownFireNow, recolor } from './dye';
import * as THREE from 'three';
import type { Stage } from './stage';
import type { Tree } from './world';
import { SIZE, WATER_Y } from './terrain';
import { land } from './realm';

/**
 * The parts of the valley that powers feed on and leave changed.
 *
 * Fire is alive here: lit grass keeps burning, spreads downwind from tuft to
 * tuft, climbs into trees and only stops at water, wet ground, frost or bare
 * earth. Water is a real quantity: it is drawn from the lake, the river, the
 * fountain or the well (which visibly drain), or from the little the bender
 * carries. Floods raise the whole water table for a while. Wind bends the
 * meadow and fans the flames.
 */
const CELL = 1.6;
const OFF = SIZE / 2 + 8; // metres added so cell indices stay positive
const MAX_BURNS = 260;
const SPREAD: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

interface Burn { x: number; z: number; y: number; age: number; life: number; next: number; /** It was the player who lit it, and it keeps their colour. */ own: boolean }
interface Torch { tree: Tree; t: number; own: boolean }
export interface Source { pos: THREE.Vector3; kind: 'open' | 'fountain' | 'well' | 'carried' }

/** Where a handful of water comes from. */
export type Vessel = Source['kind'];

export const FOUNTAIN = { x: 0, z: 0, full: 120 };
export const WELL = { x: 6.2, z: -3.6, full: 50 };

export class Nature {
  /** Water the bender carries with them. */
  reserve = 60;
  readonly capacity = 100;
  /** What is left in the fountain and the well. */
  fountain = FOUNTAIN.full;
  well = WELL.full;
  /** Wind over the meadow: direction and strength in x and z. */
  readonly wind = new THREE.Vector3();
  /** The wind that is always blowing, and how hard it is raining (0 to 1). The weather sets both. */
  readonly breeze = new THREE.Vector3();
  rain = 0;
  /** Called when a wind should bend the grass. */
  onWind: (wind: THREE.Vector3) => void = () => {};
  /** Something the player should be told (no water, no ground). At most one every few seconds. */
  onNote: (title: string, sub: string, color: string) => void = () => {};
  private noteT = 0;

  private burns = new Map<number, Burn>();
  private burnt = new Set<number>();
  private torches: Torch[] = [];
  private tick = 0;
  private drawn = 0; // how far the water table has been pulled down
  private surge = 0; // how far a flood has pushed it up, right now
  private surgeTo = 0;
  private surgeHold = 0;
  private srcT = 0;
  private srcOpen: THREE.Vector3 | null = null;
  private fountainMesh: THREE.Mesh;
  private wellMesh: THREE.Mesh;
  /** While the land isn't to be seen at all. */
  set hidden(on: boolean) { this.unseen = on; this.showVessels(); }
  private unseen = false;
  private v = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(private stage: Stage) {
    const mat = new THREE.MeshLambertMaterial({ color: '#3f9fd6', emissive: '#12506e', transparent: true, opacity: 0.86 });
    this.fountainMesh = new THREE.Mesh(new THREE.CylinderGeometry(1.86, 1.86, 1, 28).translate(0, 0.5, 0), mat);
    this.fountainMesh.position.set(FOUNTAIN.x, 0.04, FOUNTAIN.z);
    this.wellMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1, 16).translate(0, 0.5, 0), mat);
    this.wellMesh.position.set(WELL.x, 0.02, WELL.z);
    stage.scene.add(this.fountainMesh, this.wellMesh);
    this.showVessels();
  }

  private showVessels() {
    const f = this.fountain / FOUNTAIN.full, w = this.well / WELL.full;
    this.fountainMesh.visible = f > 0.01 && !this.unseen;
    this.fountainMesh.scale.y = 0.06 + 0.46 * f;
    this.wellMesh.visible = w > 0.01 && !this.unseen;
    this.wellMesh.scale.y = 0.05 + 0.6 * w;
  }

  private note(title: string, sub: string, color: string) {
    if (this.noteT > 0) return;
    this.noteT = 5;
    this.onNote(title, sub, color);
  }

  // ---------------------------------------------------------------- water

  /** Where water can be had from right now: the nearest of open water, fountain and well within reach. */
  source(reach = 30): Source | null {
    const f = this.stage.feet;
    // where everything is snow there is water wherever you put your hand
    if (land.now.snow) return { pos: new THREE.Vector3(f.x + 1.2 * Math.sin(this.stage.terrain.uTime.value), this.stage.ground(f.x, f.z) + 0.1, f.z + 1.2 * Math.cos(this.stage.terrain.uTime.value)), kind: 'open' };
    if (this.srcT <= 0) {
      this.srcT = 0.4;
      this.srcOpen = this.stage.terrain.nearestWater(f.x, f.z, reach);
    }
    let best: Source | null = null, bestD = reach;
    const open = this.srcOpen;
    if (open) { const d = Math.hypot(open.x - f.x, open.z - f.z); if (d < bestD) { bestD = d; best = { pos: open.clone(), kind: 'open' }; } }
    if (this.fountain > 1) { const d = Math.hypot(FOUNTAIN.x - f.x, FOUNTAIN.z - f.z); if (d < bestD) { bestD = d; best = { pos: new THREE.Vector3(FOUNTAIN.x, 0.5, FOUNTAIN.z), kind: 'fountain' }; } }
    if (this.well > 1) { const d = Math.hypot(WELL.x - f.x, WELL.z - f.z); if (d < bestD) { bestD = d; best = { pos: new THREE.Vector3(WELL.x, 0.6, WELL.z), kind: 'well' }; } }
    return best;
  }

  private drain(s: Source, amount: number) {
    if (s.kind === 'fountain') this.fountain = Math.max(0, this.fountain - amount);
    else if (s.kind === 'well') this.well = Math.max(0, this.well - amount);
    else this.drawn = Math.min(2.6, this.drawn + amount * 0.0011);
    this.showVessels();
  }

  /** How high the water stands in the fountain or the well. */
  surface(kind: 'fountain' | 'well') { const m = kind === 'well' ? this.wellMesh : this.fountainMesh; return m.position.y + m.scale.y; }
  /** A handful taken out by hand, or (less than nothing) poured back in. */
  scoop(kind: Vessel, amount: number) {
    if (kind === 'fountain') this.fountain = Math.min(FOUNTAIN.full, this.fountain - amount); else if (kind === 'well') this.well = Math.min(WELL.full, this.well - amount);
    this.fountain = Math.max(0, this.fountain); this.well = Math.max(0, this.well);
    if (kind === 'open') this.drain({ pos: this.stage.feet, kind }, amount); else this.showVessels();
  }

  /**
   * Take water for a move. It comes from the nearest water in reach, and that
   * water goes down; failing that from what the bender carries. Returns where
   * it came from, or null when there is none to be had.
   */
  draw(amount: number): Source | null {
    // in the rain it is simply there, in the air
    if (this.rain > 0.3) return { pos: this.stage.feet.clone().setY(this.stage.feet.y + 4), kind: 'carried' };
    const s = this.source();
    if (s) { this.drain(s, amount); return s; }
    if (this.reserve >= amount) { this.reserve -= amount; return { pos: this.stage.feet.clone(), kind: 'carried' }; }
    this.note('No water', land.now.liquid === 'lava' ? 'Wait: it gathers slowly out of the steam' : land.now.isles || land.now.city ? 'Go to the fountain or the well in the park' : 'Go to the lake, the river, the fountain or the well', '#5fd0ff');
    return null;
  }

  /** Can a move costing this much be made at all? */
  has(amount: number) { return this.rain > 0.3 || this.reserve >= amount || !!this.source(); }

  /** A flood: the water table rises by this much (metres), stays a while, then sinks back. */
  flood(height: number, hold = 9) {
    this.surgeTo = Math.min(3.2, this.surgeTo + height);
    this.surgeHold = Math.max(this.surgeHold, hold);
  }

  /** Rain and thrown water: the ground is wet, and what burned there is out. */
  /** Water or fire came down somewhere: whoever can use it wants to know. */
  onMagic: (kind: 'rain' | 'fire', at: THREE.Vector3, r: number) => void = () => {};
  wet(center: THREE.Vector3, radius: number) {
    this.onMagic('rain', center, radius);
    this.stage.terrain.soak(center, radius, 0.8);
    for (const t of this.stage.targets) if (t.alive && Math.hypot(t.pos.x - center.x, t.pos.z - center.z) < radius + t.radius) t.soak?.(12);
    return this.douse(center, radius);
  }

  /** Lightning came down here: if it is in water, everything standing in that water feels it. */
  shock(at: THREE.Vector3) {
    const { terrain, fx, targets } = this.stage;
    if (terrain.waterDepth(at.x, at.z) < 0.12) return;
    const y = terrain.waterLevel + 0.05, c = this.c.set('#a8d8ff').clone();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28 + Math.random() * 0.5, r = 5 + Math.random() * 9;
      const to = new THREE.Vector3(at.x + Math.cos(a) * r, y, at.z + Math.sin(a) * r);
      if (terrain.waterDepth(to.x, to.z) > 0.05) fx.segs.bolt(new THREE.Vector3(at.x, y, at.z), to, c, 0.4, 0.03);
    }
    for (const t of targets) if (t.alive && t.pos.distanceTo(at) < 24 && terrain.waterDepth(t.pos.x, t.pos.z) > 0.12) { t.soak?.(6); fx.segs.bolt(new THREE.Vector3(at.x, y, at.z), t.pos, c, 0.35, 0.05); t.damage(45, 'bolt', at); }
  }

  // ---------------------------------------------------------------- fire

  private key(x: number, z: number) { return Math.floor((x + OFF) / CELL) + Math.floor((z + OFF) / CELL) * 1000; }

  private fuel(x: number, z: number) {
    const t = this.stage.terrain;
    if (Math.abs(x) > SIZE / 2 - 2 || Math.abs(z) > SIZE / 2 - 2) return false;
    const p = this.stage.platform;
    if (p && (x - p.x) ** 2 + (z - p.z) ** 2 < (p.r + 1) ** 2) return false;
    return t.grassAt(x, z) > 0.3 && t.waterDepth(x, z) <= 0 && t.frozen(x, z) < 0.35 && t.wetAt(x, z) < 0.45 && t.scorched(x, z) < 0.8;
  }

  private light(x: number, z: number, own = ownFireNow()) {
    const k = this.key(x, z);
    if (this.burns.has(k) || this.burnt.has(k) || this.burns.size >= MAX_BURNS) return false;
    const cx = (Math.floor((x + OFF) / CELL) + 0.5) * CELL - OFF, cz = (Math.floor((z + OFF) / CELL) + 0.5) * CELL - OFF;
    if (!this.fuel(cx, cz)) return false;
    this.burns.set(k, { x: cx, z: cz, y: this.stage.terrain.height(cx, cz), age: 0, life: 4.5 + Math.random() * 3.5, next: 0.5 + Math.random() * 0.7, own });
    return true;
  }

  /** Set the grass (and any trees) alight inside a circle. */
  ignite(center: THREE.Vector3, radius: number, chance = 1, own = ownFireNow()) {
    if (own) this.onMagic('fire', center, radius);
    let n = 0;
    for (let x = center.x - radius; x <= center.x + radius; x += CELL) {
      for (let z = center.z - radius; z <= center.z + radius; z += CELL) {
        if ((x - center.x) ** 2 + (z - center.z) ** 2 > radius * radius || Math.random() > chance) continue;
        if (this.light(x, z, own)) n++;
      }
    }
    for (const t of this.stage.world.trees) {
      if (t.alive && Math.hypot(t.x - center.x, t.z - center.z) < radius + 1 && !this.torches.some((o) => o.tree === t)) this.torches.push({ tree: t, t: 0, own });
    }
    return n;
  }

  /** Put out whatever burns inside a circle. Returns how many fires went out. */
  douse(center: THREE.Vector3, radius: number, steam = true) {
    let n = 0;
    for (const [k, b] of this.burns) {
      if ((b.x - center.x) ** 2 + (b.z - center.z) ** 2 > radius * radius) continue;
      this.burns.delete(k);
      if (steam && n < 10) this.stage.fx.smoke.emit(this.v.set(b.x, b.y + 0.4, b.z), new THREE.Vector3((Math.random() - 0.5), 2 + Math.random() * 2, (Math.random() - 0.5)), this.c.set('#f2f6fa'), 1.6, { size: 1.1, grow: 2.2, alpha: 0.35, drag: 0.8 });
      n++;
    }
    for (let i = this.torches.length - 1; i >= 0; i--) {
      const t = this.torches[i].tree;
      if (Math.hypot(t.x - center.x, t.z - center.z) < radius) this.torches.splice(i, 1);
    }
    return n;
  }

  get burning() { return this.burns.size; }
  /** Every patch of burning grass. */
  eachFire(cb: (x: number, y: number, z: number) => void) { for (const b of this.burns.values()) cb(b.x, b.y, b.z); }

  /** Is the ground alight here? */
  alight(x: number, z: number) { return this.burns.has(this.key(x, z)); }

  // ---------------------------------------------------------------- wind

  /** A gust: bends the grass and drives the fire that way. */
  gust(dir: THREE.Vector3, strength: number) {
    this.v.set(dir.x, 0, dir.z);
    if (this.v.lengthSq() < 1e-4) return;
    this.v.normalize().multiplyScalar(strength);
    this.wind.x += (this.v.x - this.wind.x) * 0.5;
    this.wind.z += (this.v.z - this.wind.z) * 0.5;
  }

  // ---------------------------------------------------------------- every frame

  restore() {
    this.burns.clear();
    this.burnt.clear();
    this.torches.length = 0;
    this.fountain = land.now.fountain ? FOUNTAIN.full : 0;
    this.well = land.now.fountain ? WELL.full : 0;
    this.drawn = this.surge = this.surgeTo = this.surgeHold = 0;
    this.wind.set(0, 0, 0);
    this.reserve = Math.max(this.reserve, 60);
    this.stage.terrain.waterLevel = WATER_Y;
    this.showVessels();
  }

  update(dt: number) {
    const stage = this.stage, fx = stage.fx, terrain = stage.terrain;
    this.noteT -= dt;
    this.srcT -= dt;
    if (dt <= 0) return;

    // --- the water table: springs refill what was drawn, floods sink away
    this.drawn = Math.max(0, this.drawn - dt * 0.012);
    if (land.now.liquid !== 'water') { this.surgeTo = this.drawn = 0; this.reserve = Math.min(this.capacity, this.reserve + dt * 6); }
    if (this.surgeHold > 0) this.surgeHold -= dt; else this.surgeTo = Math.max(0, this.surgeTo - dt * 0.09);
    this.surge += (this.surgeTo - this.surge) * Math.min(1, dt * 0.9);
    const level = WATER_Y - this.drawn + this.surge;
    if (Math.abs(level - terrain.waterLevel) > 1e-4) terrain.waterLevel = level;
    // rising water puts out what it covers
    if (this.surge > 0.05 && this.burns.size) for (const [k, b] of this.burns) if (terrain.waterDepth(b.x, b.z) > 0) this.burns.delete(k);
    // standing at the water's edge fills what the bender carries
    if (this.reserve < this.capacity) {
      const s = this.source(7);
      if (s) { const take = Math.min(this.capacity - this.reserve, dt * 30); this.reserve += take; this.drain(s, take * 0.5); }
    }
    // the fountain plays while there is water in it
    if (this.fountain > 4 && Math.random() < dt * 40) {
      const a = Math.random() * Math.PI * 2;
      fx.glow.emit(this.v.set(FOUNTAIN.x, 2.6, FOUNTAIN.z), new THREE.Vector3(Math.cos(a) * 1.3, 2.2, Math.sin(a) * 1.3), this.c.set('#bfe8ff'), 0.9, { size: 0.07, gravity: -9, drag: 0.1 });
    }

    // --- wind dies down, and the meadow leans with it
    this.wind.sub(this.breeze).multiplyScalar(Math.exp(-dt * 0.5)).add(this.breeze);
    if (this.rain) this.reserve = Math.min(this.capacity, this.reserve + dt * 12 * this.rain);
    this.onWind(this.wind);

    // --- wildfire
    const windLen = Math.hypot(this.wind.x, this.wind.z);
    const wx = windLen > 0.01 ? this.wind.x / windLen : 0, wz = windLen > 0.01 ? this.wind.z / windLen : 0;
    let sx = 0, sy = 0, sz = 0, count = 0, mine = 0;
    const show = Math.min(1, 34 / Math.max(1, this.burns.size)); // a fixed budget of flames, shared out
    for (const [k, b] of this.burns) {
      b.age += dt * (1 + this.rain * 5);
      if (this.rain && Math.random() < dt * this.rain * 1.5) fx.smoke.emit(this.v.set(b.x, b.y + 0.4, b.z), new THREE.Vector3(0, 2, 0), this.c.set('#e8eef4'), 1.4, { size: 0.9, grow: 2, alpha: 0.25, drag: 0.8 });
      if (b.age > b.life || terrain.waterDepth(b.x, b.z) > 0 || terrain.frozen(b.x, b.z) > 0.5 || terrain.wetAt(b.x, b.z) > 0.6) {
        this.burns.delete(k);
        this.burnt.add(k);
        terrain.char(this.v.set(b.x, b.y, b.z), CELL * 0.95, 1);
        terrain.clearGrass(b.x, b.z, CELL * 0.8);
        continue;
      }
      b.next -= dt * (1 + windLen * 0.35);
      if (b.next <= 0 && Math.random() < this.rain * 0.9) b.next = 0.6;
      if (b.next <= 0) {
        b.next = 0.45 + Math.random() * 0.8;
        const d = SPREAD[Math.floor(Math.random() * 8)];
        const along = (d[0] * wx + d[1] * wz) / Math.hypot(d[0], d[1]);
        if (Math.random() < 0.42 + along * Math.min(0.5, windLen * 0.12)) this.light(b.x + d[0] * CELL, b.z + d[1] * CELL, b.own);
      }
      if (Math.random() < show * dt * 30) {
        const s = 0.7 + Math.random() * 0.7;
        this.v.set(b.x + (Math.random() - 0.5) * CELL, b.y + 0.15, b.z + (Math.random() - 0.5) * CELL);
        this.c.setHSL(0.015 + Math.random() * 0.055, 1, 0.42 + Math.random() * 0.1);
        const hue = b.own ? recolor(this.c, false) : this.c;
        fx.flame.emit(this.v, new THREE.Vector3(wx * windLen * 0.4 + (Math.random() - 0.5) * 0.5, 1.4 + Math.random() * 1.6, wz * windLen * 0.4 + (Math.random() - 0.5) * 0.5), hue, 0.55 + Math.random() * 0.5, { size: 1.5 * s, grow: -0.5, drag: 0.6, alpha: 0.95 });
        if (Math.random() < 0.25) fx.glow.emit(this.v, new THREE.Vector3((Math.random() - 0.5) * 1.5 + wx * windLen, 2.5 + Math.random() * 3, (Math.random() - 0.5) * 1.5 + wz * windLen), hue, 1 + Math.random(), { size: 0.04, drag: 0.3, gravity: 0.5 });
        if (Math.random() < 0.1) fx.smoke.emit(this.v.setY(b.y + 1.4), new THREE.Vector3(wx * windLen * 0.5, 2, wz * windLen * 0.5), this.c.set('#201a16'), 2.6, { size: 1.2, grow: 2.2, alpha: 0.3, drag: 0.4 });
      }
      sx += b.x; sy += b.y; sz += b.z; count++; if (b.own) mine++;
    }
    for (let i = this.torches.length - 1; i >= 0; i--) {
      const o = this.torches[i], t = o.tree;
      if (!t.alive) { this.torches.splice(i, 1); continue; }
      o.t += dt;
      if (Math.random() < dt * 22) {
        this.v.set(t.x + (Math.random() - 0.5) * 2 * t.scale, t.y + (0.3 + Math.random() * 0.7) * t.height, t.z + (Math.random() - 0.5) * 2 * t.scale);
        fx.flame.emit(this.v, new THREE.Vector3(0, 2 + Math.random() * 2, 0), o.own ? recolor(this.c.setHSL(0.05 + Math.random() * 0.05, 1, 0.55), false) : this.c.setHSL(0.05 + Math.random() * 0.05, 1, 0.55), 0.7, { size: 1.6, grow: -0.5, drag: 0.6, alpha: 0.9 });
      }
      if (this.rain > 0.3 && o.t > 1.5) { this.torches.splice(i, 1); continue; }
      if (o.t > 4.5) {
        // burnt through: it comes down, and lights the grass under it
        this.torches.splice(i, 1);
        for (const tree of stage.world.blast(this.v.set(t.x, t.y, t.z), 0.4)) stage.physics.removeTree(tree);
        this.ignite(this.v.set(t.x, t.y, t.z), 2.4, 0.7, o.own);
      }
    }
    if (count) {
      fx.glowAt(this.v.set(sx / count, sy / count + 1.5, sz / count), mine * 2 > count ? recolor(this.c.set('#ff7a1a'), false) : this.c.set('#ff7a1a'), Math.min(3, 0.8 + count * 0.05));
      this.tick -= dt;
      if (this.tick <= 0) {
        this.tick = 0.4;
        for (const t of stage.targets) if (t.alive && this.alight(t.pos.x, t.pos.z)) t.damage(7, 'fire', t.pos);
        if (Math.random() < 0.5) fx.sfx.crack();
      }
    }
  }
}
