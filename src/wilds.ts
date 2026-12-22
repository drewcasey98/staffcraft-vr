import * as THREE from 'three';
import { land } from './realm';
import { passMiddle, PEAK, STREAMS, VENTS } from './realms';
import type { Enemy, Horde } from './enemies';
import type { Locomotion } from './locomotion';
import type { Stage } from './stage';
import { WATER_Y } from './terrain';

/**
 * What the land itself does to whoever is on it. Lava burns and the volcano
 * throws stones; snow comes down the walls of the pass; over the islands the
 * air rises, and whoever goes over the edge falls.
 */
interface Bomb { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number }
interface Ball { at: THREE.Vector3; v: THREE.Vector3; r: number; life: number; hit: Set<Enemy>; spin: number; touch: boolean }
const HOT = new THREE.Color('#ff8a2a'), SNOW = new THREE.Color('#f4f9ff'), AIR = new THREE.Color('#dff2ff');
const MANY = 9;
/** Whoever you duel keeps their footing. */
const KEEN = new Set<string>(['rival', 'ashka', 'maren', 'orrin', 'sael']);
const nearLine = (x: number, z: number, pts: number[][]) => {
  let d = 99;
  for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], dx = pts[i][0] - ax, dz = pts[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t)); }
  return d;
};

export class Wilds {
  onNote: (title: string, sub: string, color: string) => void = () => {};
  private bombs: Bomb[] = [];
  private balls: Ball[] = [];
  private next = 25;
  private burnT = 0;
  private foeT = 0;
  private told = false;
  /** Where the player last had ground under them. */
  private safe = new THREE.Vector3();
  /** The same for everyone else, and how long they have been stuck at an edge. */
  private footing = new WeakMap<Enemy, { x: number; y: number; z: number; t: number }>();
  private stones: THREE.InstancedMesh;
  private snow: THREE.InstancedMesh;
  private v = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();

  constructor(private stage: Stage, private horde: Horde, private walk: Locomotion) {
    const lump = (n: number, k: number) => { const g = new THREE.IcosahedronGeometry(1, n), p = g.attributes.position; for (let i = 0; i < p.count; i++) { this.v.fromBufferAttribute(p, i); this.v.multiplyScalar(1 + k * Math.sin(this.v.x * 5 + 1) * Math.sin(this.v.y * 4.3) + k * 0.6 * Math.sin(this.v.z * 7)); p.setXYZ(i, this.v.x, this.v.y, this.v.z); } g.computeVertexNormals(); return g; };
    this.stones = new THREE.InstancedMesh(lump(1, 0.2), new THREE.MeshLambertMaterial({ color: '#3a2a26', emissive: '#ff5a14', emissiveIntensity: 0.9 }), MANY);
    this.snow = new THREE.InstancedMesh(lump(2, 0.1), new THREE.MeshLambertMaterial({ color: '#f6faff', emissive: '#8fa8c8', emissiveIntensity: 0.25 }), MANY);
    for (const m of [this.stones, this.snow]) { m.count = 0; m.frustumCulled = false; m.castShadow = true; stage.scene.add(m); }
  }

  /** A new map, or the same one put back. */
  reset() {
    this.bombs.length = this.balls.length = 0;
    this.stones.count = this.snow.count = 0;
    this.next = 20 + Math.random() * 12;
    this.told = false;
    this.safe.set(land.now.spawn[0], 0, land.now.spawn[1]);
  }

  /** Over the edge? The height it falls to, for whoever has been thrown. */
  readonly edge = (p: THREE.Vector3) => (land.now.isles && this.stage.terrain.isVoid(p.x, p.z) ? -24 : null);

  update(dt: number, realDt: number, fighting: boolean) {
    const { liquid, snow, isles } = land.now;
    if (isles) { this.rise(realDt); this.catchPlayer(fighting); if (dt > 0) this.keepFooting(dt); }
    if (dt <= 0) return;
    if (liquid === 'lava') { this.burn(dt); this.erupt(dt, fighting); }
    if (snow) this.slide(dt, fighting);
  }

  // ------------------------------------------------------------ lava

  /** Is there lava at this height over this spot: the river, a stream, or the pool in the crater? */
  private inLava(x: number, y: number, z: number) {
    const t = this.stage.terrain;
    if (t.lavaDepth(x, z) > 0.08) return y < t.waterLevel + 0.2;
    if (z > 0 || t.frozen(x, z) > 0.5) return false;
    if (Math.hypot(x - PEAK.x, z - PEAK.z) < PEAK.mouth - 1) return y < PEAK.lava + 0.3;
    return y < t.height(x, z) + 0.7 && STREAMS.some((s) => nearLine(x, z, s) < 1.35);
  }

  private burn(dt: number) {
    const { stage } = this, f = stage.feet, { fx } = stage;
    this.burnT -= dt; this.foeT -= dt;
    if (this.burnT <= 0 && !this.walk.riding && this.inLava(f.x, this.walk.level, f.z)) {
      // it throws you straight back out
      this.burnT = 0.45;
      this.walk.hop(8.5);
      stage.onHurt(12, f);
      stage.onHaptic(1, 220);
      fx.sfx.at(f).sear();
      for (let i = 0; i < 26; i++) { const a = Math.random() * 6.283; fx.flame.emit(this.v.set(f.x + Math.cos(a) * 0.7, Math.max(f.y, WATER_Y), f.z + Math.sin(a) * 0.7), new THREE.Vector3(Math.cos(a) * 1.2, 2 + Math.random() * 2, Math.sin(a) * 1.2), HOT, 0.6, { size: 0.16, grow: 1.2 }); }
      if (!this.told) { this.told = true; this.onNote('Lava', 'Freeze it to cross, or go over it', '#ff8a4a'); }
    }
    if (this.foeT > 0) return;
    this.foeT = 0.5;
    for (const e of [...this.horde.list]) {
      if (e.airborne || e.kind === 'cinder' || e.kind === 'ashka' || e.kind === 'dragon' || e.kind === 'harrier' || !this.inLava(e.root.x, e.root.y, e.root.z)) continue;
      stage.brand = 'fire';
      e.damage(e.scale > 3 ? 9 : 16, 'burn');
      stage.brand = '';
      fx.sparks(e.root.clone().setY(e.root.y + 1), HOT, 14, 4);
    }
  }

  /** Every so often the mountain clears its throat. */
  private erupt(dt: number, fighting: boolean) {
    const { stage } = this, { fx, terrain, feet } = stage;
    const mouth = this.v.set(PEAK.x, PEAK.lava + 0.5, PEAK.z).clone();
    // it never quite rests
    if (Math.random() < dt * 9) fx.flame.emit(mouth.clone().add(new THREE.Vector3((Math.random() - 0.5) * 14, 0, (Math.random() - 0.5) * 14)), new THREE.Vector3((Math.random() - 0.5) * 3, 5 + Math.random() * 8, (Math.random() - 0.5) * 3), HOT, 1.4, { size: 0.7, grow: 0.5, gravity: -6 });
    if (Math.random() < dt * 4) fx.smoke.emit(mouth.clone().add(new THREE.Vector3((Math.random() - 0.5) * 9, 4, (Math.random() - 0.5) * 9)), new THREE.Vector3(1 + Math.random() * 2, 5 + Math.random() * 3, (Math.random() - 0.5) * 2), new THREE.Color('#4a3a3c'), 9, { size: 7, grow: 2, alpha: 0.5, drag: 0.05 });
    if ((this.next -= dt) <= 0) {
      this.next = fighting ? 30 + Math.random() * 16 : 50 + Math.random() * 30;
      this.onNote('The mountain wakes', 'Keep out of the circles', '#ff8a4a');
      fx.sfx.at(mouth).rumble(3.4, 1);
      stage.shake(feet, 2);
      for (let i = 0; i < 90; i++) fx.flame.emit(mouth.clone(), new THREE.Vector3((Math.random() - 0.5) * 16, 14 + Math.random() * 18, (Math.random() - 0.5) * 16), HOT, 2.4, { size: 1, grow: 0.4, gravity: -11 });
      const n = fighting ? 6 : 5;
      for (let i = 0; i < n; i++) stage.after(0.9 + i * 0.45, () => {
        // one comes for you, the rest fall about; when nothing is at stake they keep clear of the town
        for (let k = 0; k < 14; k++) {
          const a = Math.random() * 6.283, r = !fighting ? 24 + Math.random() * 30 : i === 1 ? Math.random() * 3 : 7 + Math.random() * 22, x = stage.feet.x + Math.cos(a) * r, z = stage.feet.z + Math.sin(a) * r;
          if (Math.hypot(x, z) > 100 || (!fighting && stage.physics.around(x, z, 6).length)) continue;
          const dur = 2.6, to = new THREE.Vector3(x, Math.max(terrain.height(x, z), terrain.waterLevel), z);
          this.horde.telegraph(to, 3.6, dur, '#ff7a2a');
          if (this.bombs.length < MANY) this.bombs.push({ from: mouth.clone(), to, t: 0, dur });
          fx.sfx.at(mouth).boom(1.5);
          break;
        }
      });
    }
    let n = 0;
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i], k = Math.min(1, (b.t += dt) / b.dur), p = this.v.lerpVectors(b.from, b.to, k);
      p.y += 4 * 24 * k * (1 - k);
      if (k >= 1) {
        this.bombs.splice(i, 1);
        stage.blast(b.to.clone(), { radius: 4.4, strength: 9, breakRadius: 1.3, maxBreak: 7, damage: 75, fx: 1.7, crater: 1.8, depth: 0.45, burn: 3, trees: 3, hurtPlayer: 24, color: HOT });
        fx.sfx.at(b.to).boom(2);
        continue;
      }
      this.stones.setMatrixAt(n++, this.m.compose(p, this.q.setFromEuler(new THREE.Euler(b.t * 5, b.t * 3, 0)), new THREE.Vector3(0.75, 0.75, 0.75)));
      for (let s = 0; s < 2; s++) fx.flame.emit(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.7)), new THREE.Vector3(0, 0.6, 0), HOT, 0.7, { size: 0.42, grow: 0.6 });
      if (Math.random() < 0.35) fx.smoke.emit(p.clone(), new THREE.Vector3(0, 0.6, 0), new THREE.Color('#4a3c3c'), 1.8, { size: 0.5, grow: 1.5, alpha: 0.4 });
    }
    this.stones.count = n;
    this.stones.instanceMatrix.needsUpdate = n > 0;
  }

  // ------------------------------------------------------------ snow

  /** Snow lets go of one wall of the pass and rolls across to the other. */
  private slide(dt: number, fighting: boolean) {
    const { stage } = this, { fx, terrain, feet } = stage;
    if ((this.next -= dt) <= 0) {
      this.next = fighting ? 34 + Math.random() * 18 : 55 + Math.random() * 30;
      const side = Math.random() < 0.5 ? -1 : 1, z0 = THREE.MathUtils.clamp(feet.z, -88, 88);
      this.onNote('Avalanche', side < 0 ? 'From the western wall' : 'From the eastern wall', '#d8f0ff');
      const high = new THREE.Vector3(passMiddle(z0) + side * 70, 30, z0);
      fx.sfx.at(high).rumble(4, 1);
      stage.shake(feet, 2.4);
      for (let i = 0; i < 8; i++) stage.after(0.8 + i * 0.28, () => {
        const z = z0 + (i === 2 ? 0 : (Math.random() - 0.5) * 34), x = passMiddle(z) + side * (66 + Math.random() * 6);
        if (this.balls.length < MANY) this.balls.push({ at: new THREE.Vector3(x, terrain.height(x, z) + 1, z), v: new THREE.Vector3(-side * 9, 0, i === 2 ? 0 : (Math.random() - 0.5) * 2), r: 0.9, life: 5, hit: new Set(), spin: 0, touch: false });
        for (let k = 0; k < 8; k++) fx.smoke.emit(new THREE.Vector3(x + (Math.random() - 0.5) * 5, terrain.height(x, z) + 1, z + (Math.random() - 0.5) * 6), new THREE.Vector3(-side * 5, 2, 0), SNOW, 1.8, { size: 1.3, grow: 1.6, alpha: 0.7 });
      });
    }
    let n = 0;
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i], x = b.at.x, z = b.at.z, step = 1.2, dir = Math.sign(b.v.x) || 1;
      // it goes where the ground goes, faster the steeper it is, and gathers as it rolls
      const fall = (terrain.height(x, z) - terrain.height(x + dir * step, z)) / step;
      b.v.x += dir * (fall * 12 - (fall < 0.05 ? 1.1 : 0)) * dt;
      b.v.x = THREE.MathUtils.clamp(b.v.x, -19, 19);
      b.at.addScaledVector(b.v, dt);
      const g = terrain.height(b.at.x, b.at.z) + b.r * 0.85;
      if (b.at.y > g + 0.1) { b.v.y -= 16 * dt; if (b.at.y + b.v.y * dt < g) { b.at.y = g; b.v.y = 0; } } else { b.at.y = g; b.v.y = 0; }
      b.r = Math.min(1.9, b.r + dt * 0.32);
      b.spin += (Math.abs(b.v.x) / b.r) * dt;
      if (Math.random() < dt * 20) fx.smoke.emit(b.at.clone().setY(g - b.r * 0.6), new THREE.Vector3(b.v.x * 0.2, 1, (Math.random() - 0.5) * 2), SNOW, 1.1, { size: 0.7, grow: 1.4, alpha: 0.6 });
      const way = this.v.set(dir, 0.25, 0).normalize().clone();
      for (const e of [...this.horde.list]) {
        if (b.hit.has(e) || !e.alive || e.pos.distanceTo(b.at) > b.r + e.radius) continue;
        b.hit.add(e);
        stage.brand = 'ice'; e.damage(60, 'impact', b.at.clone().addScaledVector(way, -2)); stage.brand = '';
        if (e.alive && e.scale < 3.2) e.freeze(1.6);
        b.life -= 1;
      }
      if (!b.touch && b.at.distanceTo(this.v.copy(stage.feet).setY(this.walk.level + 0.9)) < b.r + 0.45) {
        b.touch = true; b.life = 0;
        stage.onHurt(22, b.at);
        this.walk.shove(way.x * 7, 4, 0);
      }
      if (stage.physics.smash(b.at, b.r * 0.8, way, 7) > 0) { b.life -= 1; b.v.x *= 0.75; }
      if (b.life <= 0 || Math.abs(b.v.x) < 2.2 || Math.hypot(b.at.x, b.at.z) > 112) {
        this.balls.splice(i, 1);
        for (let k = 0; k < 18; k++) fx.smoke.emit(b.at.clone(), new THREE.Vector3(b.v.x * 0.3 + (Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6), SNOW, 1.4, { size: 0.9, grow: 1.6, alpha: 0.75 });
        fx.debris(b.at, 12, 5, '#eef5ff', 0.22, 0.8);
        fx.sfx.at(b.at).thud(0.9);
        terrain.frost(b.at, 2.4, 0.5);
        continue;
      }
      this.snow.setMatrixAt(n++, this.m.compose(b.at, this.q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -b.spin * dir), new THREE.Vector3(b.r, b.r, b.r)));
    }
    this.snow.count = n;
    this.snow.instanceMatrix.needsUpdate = n > 0;
  }

  // ------------------------------------------------------------ air

  /** Columns of rising air carry the player up and let them go at the top. */
  private rise(dt: number) {
    const { stage } = this, f = stage.feet, y = this.walk.level;
    for (const [x, z, top] of VENTS) {
      const d = Math.hypot(f.x - x, f.z - z);
      if (d < 60 && Math.random() < dt * 14) { const a = Math.random() * 6.283, r = Math.random() * 2; stage.fx.glow.emit(this.v.set(x + Math.cos(a) * r, top - 22 + Math.random() * 18, z + Math.sin(a) * r), new THREE.Vector3(-Math.sin(a), 9, Math.cos(a)), AIR, 1.1, { size: 0.07 }); }
      if (d > 2.7 || y > top + 1 || this.walk.riding) continue;
      const want = Math.min(10, (top + 0.6 - y) * 2.2), up = (want - this.walk.velocity.y) * 4 + 5;
      this.walk.thrust(this.v.set((x - f.x) * 0.4, Math.max(5.2, up), (z - f.z) * 0.4), true, true);
      if (Math.random() < dt * 3) stage.fx.sfx.at(f).whoosh();
      if (!this.told) { this.told = true; this.onNote('Rising air', 'It lifts you for free. Fly on from the top', '#c8e8ff'); }
    }
  }

  /** Whoever falls off the world is set down again where they last stood. */
  private catchPlayer(fighting: boolean) {
    const { terrain, head, fx } = this.stage, y = this.walk.level;
    if (this.walk.grounded && [[0, 0], [1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4]].every(([a, b]) => !terrain.isVoid(head.x + a, head.z + b))) this.safe.set(head.x, 0, head.z);
    if (y > -22) return;
    this.walk.place(this.safe.x, this.safe.z, this.walk.facing);
    this.stage.onHurt(fighting ? 18 : 0, this.stage.feet);
    this.stage.onHaptic(0.9, 300);
    fx.sfx.whoosh();
    fx.shock(this.v.set(this.safe.x, terrain.height(this.safe.x, this.safe.z) + 0.2, this.safe.z).clone(), AIR, 4, 0.6, 0.5);
    this.onNote('Caught', 'The wind set you back down', '#c8e8ff');
  }

  /** The nearest ground to a spot, looking outward from it. */
  private ground(x: number, z: number): [number, number] | null {
    const t = this.stage.terrain;
    for (let r = 0; r < 60; r += 2) for (let k = 0; k < 14; k++) { const a = k * 0.449 + r, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (!t.isVoid(px, pz) && !t.isVoid(px + 1.2, pz) && !t.isVoid(px - 1.2, pz) && !t.isVoid(px, pz + 1.2) && !t.isVoid(px, pz - 1.2)) return [px, pz]; }
    return null;
  }

  /** Nobody walks off an island. Thrown or knocked off is another matter; and whoever is stuck at an edge jumps across. */
  private keepFooting(dt: number) {
    const { terrain, feet } = this.stage;
    for (const e of [...this.horde.list]) {
      if (e.airborne || e.kind === 'dragon' || e.kind === 'harrier' || e.kind === 'board') continue;
      let s = this.footing.get(e);
      const { root } = e;
      // where the ground curls over the edge there is nothing left to stand on either
      const sunk = s && Math.hypot(root.x - s.x, root.z - s.z) < 2 ? s.y - 1.5 : -8, gone = (x: number, z: number) => terrain.isVoid(x, z) || terrain.height(x, z) < sunk;
      if (!gone(root.x, root.z)) {
        if (!s) this.footing.set(e, (s = { x: 0, y: 0, z: 0, t: 0 }));
        s.x = root.x; s.y = terrain.height(root.x, root.z); s.z = root.z; s.t = Math.max(0, s.t - dt * 0.6);
        continue;
      }
      if (!s) { const g = this.ground(root.x, root.z); if (g) { root.x = g[0]; root.z = g[1]; this.footing.set(e, { x: g[0], y: terrain.height(g[0], g[1]), z: g[1], t: 0 }); } continue; }
      const push = e.shoved;
      if (e.liftable && push > 3.5 && !KEEN.has(e.kind)) { e.hurl(new THREE.Vector3(root.x - s.x, 0, root.z - s.z).normalize().multiplyScalar(Math.min(9, push)).setY(2)); continue; }
      // along the edge, if that is possible, and otherwise not at all
      if (!gone(root.x, s.z)) root.z = s.z; else if (!gone(s.x, root.z)) root.x = s.x; else { root.x = s.x; root.z = s.z; }
      root.y = Math.max(s.y - 1.5, terrain.height(root.x, root.z));
      if ((s.t += dt * 1.6) < 2 || e.scale > 6 || !e.liftable && e.scale < 3.2) continue;
      for (let k = 0; k < 20; k++) {
        const a = Math.random() * 6.283, r = 4 + Math.random() * 9, x = feet.x + Math.cos(a) * r, z = feet.z + Math.sin(a) * r;
        if (!terrain.open(x, z) || !terrain.open(x + 1, z) || !terrain.open(x, z + 1) || this.stage.physics.around(x, z, 1.6).length) continue;
        e.leap(new THREE.Vector3(x, terrain.height(x, z), z));
        break;
      }
      s.t = 0;
    }
  }
}
