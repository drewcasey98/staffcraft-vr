import * as THREE from 'three';
import { energyMaterial } from './energy';
import type { Wedge } from './slice';
import type { Stage } from './stage';

/** Whoever threw something: a perfect counter comes back on them. */
export interface Thrower { readonly alive: boolean; readonly pos: THREE.Vector3; perfected(): void; rallied?(shot: ShotOpts, speed: number): boolean }

export interface ShotOpts {
  damage: number; blast: number; size: number; color: string; rock?: boolean; big?: boolean;
  by?: Thrower;
  /** Steers toward the player, this many radians a second. */
  homing?: number;
  /** How often this one has already been batted back by an enemy (see Rival). */
  rally?: number;
  /** Damage to enemies when it is sent back. */
  back?: number;
  /** Long and thin, and flies point first. */
  arrow?: boolean;
  /** Thrown inside a real room: everything about it is drawn smaller. */
  near?: boolean;
}

/** Seconds before impact in which a counter is a perfect one. */
export const PERFECT = 0.42;
const CUE = 0.95; // the closing ring appears this long before impact
interface Shot { mesh: THREE.Mesh; vel: THREE.Vector3; gravity: number; life: number; o: ShotOpts; reflected: boolean; held: boolean; eta: number; cue: THREE.Sprite | null }
interface Half { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; spin: THREE.Vector3 }
/** A shockwave rolling out along the ground. Be off the ground when it arrives, or break it. */
interface Roller { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; at: THREE.Vector3; r: number; speed: number; reach: number; damage: number; color: THREE.Color; by?: Thrower; hit: boolean; broken: number }
interface Word { sprite: THREE.Sprite; t: number }

/** A shot the player has taken hold of: carry it about, then throw it. */
export interface Caught { readonly alive: boolean; readonly size: number; readonly pos: THREE.Vector3; carry(to: THREE.Vector3, dt: number): void; hurl(vel: THREE.Vector3): void }

/**
 * Things enemies throw: hex bolts that fly straight and boulders that arc.
 * None of it is safe from the player. A blast or a stream breaks a shot in the
 * air, a Cleave drops it in two harmless halves, Repulse and wind turn it
 * around, and Grasp plucks it out of the sky to be thrown back.
 */
export class Shots {
  private list: Shot[] = [];
  private halves: Half[] = [];
  private words: Word[] = [];
  private wordMats = new Map<string, THREE.SpriteMaterial>();
  private geo = new THREE.IcosahedronGeometry(1, 3);
  private halfGeo = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI);
  /** How many shots the player has stopped this fight (for the score). */
  countered = 0;
  /** How many of those were at the last instant. */
  perfects = 0;
  /** The window for a perfect counter (an upgrade widens it). */
  get window() { return PERFECT * (1 + 0.35 * this.stage.boons.n('moment')); }
  /** Called when a counter lands at the last instant. */
  onPerfect: (at: THREE.Vector3, by?: Thrower) => void = () => {};
  /** Asks the enemies whether this counter met a blow that was about to land. */
  parry: (center: THREE.Vector3, reach: number) => boolean = () => false;
  private rollers: Roller[] = [];
  private point = new THREE.Vector3();
  private cueMat = [cueMaterial('#ffffff', 0.5), cueMaterial('#ffd24a', 1)];
  constructor(private stage: Stage) {}

  fire(from: THREE.Vector3, to: THREE.Vector3, speed: number, o: ShotOpts) {
    this.add(from, to.clone().sub(from).normalize().multiplyScalar(speed), 0, o, from.distanceTo(to) / speed);
  }

  /** Throw in an arc that lands on `to` after `time` seconds. */
  lob(from: THREE.Vector3, to: THREE.Vector3, time: number, o: ShotOpts) {
    const g = 9.8;
    const v = to.clone().sub(from).divideScalar(time);
    v.y += 0.5 * g * time;
    this.add(from, v, g, o, time);
  }

  private material(o: ShotOpts, whole = true) {
    return o.rock ? new THREE.MeshLambertMaterial({ color: '#6a5a4c', emissive: o.color, emissiveIntensity: 0.5, flatShading: true }) : o.arrow || whole === false ? new THREE.MeshBasicMaterial({ color: o.color, fog: false }) : energyMaterial('orb', o.color);
  }

  private add(from: THREE.Vector3, vel: THREE.Vector3, gravity: number, o: ShotOpts, eta: number) {
    const mesh = new THREE.Mesh(this.geo, this.material(o));
    mesh.position.copy(from);
    if (o.arrow) mesh.scale.set(o.size * 0.4, o.size * 0.4, o.size * 6); else mesh.scale.setScalar(o.size);
    this.stage.scene.add(mesh);
    this.list.push({ mesh, vel, gravity, life: 9, o, reflected: false, held: false, eta, cue: null });
  }

  private remove(s: Shot) {
    this.stage.scene.remove(s.mesh);
    (s.mesh.material as THREE.Material).dispose();
    this.uncue(s);
    const i = this.list.indexOf(s);
    if (i >= 0) this.list.splice(i, 1);
  }

  private uncue(s: Shot) { if (s.cue) { this.stage.scene.remove(s.cue); s.cue = null; } }

  /**
   * The closing ring: it shrinks onto an incoming shot and turns gold for the
   * instant in which stopping it is a perfect counter.
   */
  private showCue(s: Shot) {
    const near = s.mesh.position.distanceTo(this.stage.head) < 26;
    if (s.eta > CUE || s.eta < -0.25 || !near) { this.uncue(s); return; }
    if (!s.cue) { s.cue = new THREE.Sprite(this.cueMat[0]); s.cue.renderOrder = 19; this.stage.scene.add(s.cue); }
    s.cue.material = this.cueMat[s.eta <= this.window ? 1 : 0];
    s.cue.position.copy(s.mesh.position);
    s.cue.scale.setScalar(s.o.size * (s.o.near ? 3.4 : 2.5) + Math.max(0, s.eta - this.window * 0.4) * (s.o.near ? 0.9 : 3.2 + s.o.size));
  }

  /** A word that rises from where something happened, so the player knows it was their doing. */
  say(word: string, at: THREE.Vector3, color: string, size: number, big = 1) {
    this.stage.tally.shout(word, at);
    let mat = this.wordMats.get(word);
    if (!mat) {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 128;
      const g = c.getContext('2d')!;
      g.font = '800 88px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 16; g.lineJoin = 'round'; g.strokeStyle = 'rgba(10,8,20,0.85)';
      g.strokeText(word, 256, 68, 490);
      g.fillStyle = color;
      g.fillText(word, 256, 68, 490);
      mat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, fog: false });
      this.wordMats.set(word, mat);
    }
    const sprite = new THREE.Sprite(mat.clone());
    const d = Math.max(this.stage.platform ? 1.4 : 4, at.distanceTo(this.stage.head));
    sprite.scale.set(d * 0.2 * big, d * 0.05 * big, 1);
    sprite.position.copy(at).y += size + d * 0.1;
    sprite.renderOrder = 20;
    this.stage.tally.words.add(sprite);
    this.words.push({ sprite, t: 0 });
  }

  private stopped(s: Shot, word: string) {
    this.countered++;
    this.uncue(s);
    if (s.eta < this.window && s.eta > -0.3 && s.mesh.position.distanceTo(this.stage.head) < 16) { this.perfect(s.mesh.position, s.o.by); return; }
    this.say(word, s.mesh.position, '#fff3c0', s.o.size);
    this.stage.onHaptic(s.o.big ? 0.9 : 0.5, s.o.big ? 140 : 70);
    if (s.o.big) this.stage.slowMo(0.35, 0.5);
  }

  /** The last instant: time slows, and whoever threw it reels. */
  perfect(at: THREE.Vector3, by?: Thrower) {
    const stage = this.stage, fx = stage.fx, gold = new THREE.Color('#ffd24a');
    this.perfects++;
    this.say('PERFECT', at, '#ffd24a', 0.5, 1.5);
    stage.slowMo(0.22, 1.1);
    stage.onHaptic(1, 220);
    const facing = at.clone().sub(stage.head).normalize();
    // rings and sparks thrown away from the player, never a flash in the eyes
    for (let i = 0; i < 3; i++) fx.bursts.ring(at.clone().addScaledVector(facing, i * 0.8), facing, gold, 2.5 + i * 1.6, 0.5 + i * 0.12, 0.3, 0.7 - i * 0.18);
    fx.sparks(at, gold, 60, 9);
    fx.sfx.perfect();
    this.onPerfect(at, by);
  }

  // --- shockwaves along the ground

  /** Send a wall of force rolling outward from a point. */
  roll(at: THREE.Vector3, speed: number, reach: number, damage: number, color: string, by?: Thrower) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((ROLL + 1) * 9), 3));
    const uv = new Float32Array((ROLL + 1) * 6), idx: number[] = [];
    for (let i = 0; i <= ROLL; i++) for (let k = 0; k < 3; k++) { uv[(i * 3 + k) * 2] = i / ROLL; uv[(i * 3 + k) * 2 + 1] = k / 2; }
    for (let i = 0; i < ROLL; i++) for (let k = 0; k < 2; k++) { const a = i * 3 + k; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4); }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const mat = rollMaterial(color);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    this.stage.scene.add(mesh);
    this.rollers.push({ mesh, mat, at: at.clone(), r: 1, speed, reach, damage, color: new THREE.Color(color), by, hit: false, broken: 0 });
  }

  /** How long until a shockwave reaches the player (Infinity when it has passed or never will). */
  private rollEta(w: Roller) {
    const d = Math.hypot(this.stage.feet.x - w.at.x, this.stage.feet.z - w.at.z);
    return w.hit || w.broken > 0 || d < w.r || d > w.reach ? Infinity : (d - w.r) / w.speed;
  }

  /** A counter at the wall of an oncoming shockwave breaks it. */
  private breakRollers(within: number, word: string) {
    let n = 0;
    for (const w of this.rollers) {
      const eta = this.rollEta(w);
      if (eta * w.speed > within) continue;
      w.broken = 0.001;
      n++;
      this.countered++;
      const f = this.stage.feet, a = Math.atan2(f.z - w.at.z, f.x - w.at.x);
      for (let k = -5; k <= 5; k++) {
        const x = w.at.x + Math.cos(a + k * 0.06) * w.r, z = w.at.z + Math.sin(a + k * 0.06) * w.r;
        const p = new THREE.Vector3(x, this.stage.ground(x, z) + 0.8, z);
        this.stage.fx.sparks(p, w.color, 8, 6);
        this.stage.fx.dust(p, 1.6);
      }
      const p = new THREE.Vector3(w.at.x + Math.cos(a) * w.r, f.y + 1.2, w.at.z + Math.sin(a) * w.r);
      this.stage.fx.sfx.crack();
      if (eta < this.window) this.perfect(p, w.by);
      else { this.say(word, p, '#fff3c0', 0.6); this.stage.onHaptic(0.7, 100); }
    }
    return n;
  }

  private updateRollers(dt: number) {
    const stage = this.stage;
    for (let i = this.rollers.length - 1; i >= 0; i--) {
      const w = this.rollers[i];
      const f = stage.feet;
      const was = w.r;
      w.r += w.speed * dt;
      if (w.broken > 0) w.broken += dt * 2.2;
      const fade = w.broken > 0 ? 1 - w.broken : Math.min(1, (w.reach - w.r) / (w.reach * 0.25));
      if (fade <= 0) { stage.scene.remove(w.mesh); w.mesh.geometry.dispose(); w.mat.dispose(); this.rollers.splice(i, 1); continue; }
      const pos = w.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const h = 1.1 + Math.min(0.9, w.damage / 40);
      for (let k = 0; k <= ROLL; k++) {
        const a = (k / ROLL) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const x = w.at.x + c * w.r, z = w.at.z + s * w.r, y = stage.ground(x, z);
        pos.setXYZ(k * 3, x - c * 2.4, y + 0.08, z - s * 2.4);
        pos.setXYZ(k * 3 + 1, x, y + 0.1, z);
        pos.setXYZ(k * 3 + 2, x + c * 0.35, y + h, z + s * 0.35);
      }
      pos.needsUpdate = true;
      w.mat.uniforms.uTime.value += dt;
      w.mat.uniforms.uFade.value = fade;
      const d = Math.hypot(f.x - w.at.x, f.z - w.at.z);
      if (Math.random() < dt * 40) {
        const a = Math.random() * 6.28, x = w.at.x + Math.cos(a) * w.r, z = w.at.z + Math.sin(a) * w.r;
        stage.fx.dust(new THREE.Vector3(x, stage.ground(x, z) + 0.2, z), 1.4);
      }
      if (!w.hit && w.broken === 0 && d >= was && d < w.r) {
        w.hit = true;
        // anyone off the ground lets it pass underneath
        if (f.y < stage.ground(f.x, f.z) + 0.6) { stage.onHurt(w.damage, w.at); stage.fx.sfx.boom(1.2); }
        else stage.onHaptic(0.3, 60);
      }
    }
  }

  /** A shot bursts in the air and hurts nobody. */
  private pop(s: Shot) {
    const fx = this.stage.fx, p = s.mesh.position, c = new THREE.Color(s.o.color);
    fx.sparks(p, c, s.o.big ? 90 : 26, s.o.big ? 9 : 5);
    fx.shock(p, c, s.o.size * 4 + 1, 0.35, 0.7);
    if (s.o.rock) fx.debris(p, s.o.big ? 24 : 8, 6, '#6a5a4c', s.o.size * 0.22, 0.4);
    fx.sfx.crack();
    this.stopped(s, 'BROKEN');
    this.remove(s);
  }

  /** Is an enemy shot this close? (The player's own bolts go off against them.) */
  near(p: THREE.Vector3, r: number) {
    for (const s of this.list) if (!s.reflected && !s.held && s.mesh.position.distanceTo(p) < r + s.o.size) return true;
    return false;
  }

  /** A blast, a strike or a zone of the player's reached here: shots inside it break up. */
  disrupt(center: THREE.Vector3, radius: number) {
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      if (s.reflected || s.held || s.mesh.position.distanceTo(center) > radius + s.o.size) continue;
      this.pop(s);
      n++;
    }
    // a blow struck at a shockwave as it arrives breaks it
    if (center.distanceTo(this.stage.head) < radius + 7) n += this.breakRollers(Math.min(8, radius + 3), 'BROKEN');
    return n;
  }

  /**
   * A stream poured across the sky. Fire, water and sand break what they touch;
   * wind (`turn`) sends it back; a pull (`gather`) drags it to the hand instead.
   */
  sweep(origin: THREE.Vector3, dir: THREE.Vector3, range: number, cos: number, mode: 'break' | 'turn' | 'gather') {
    let n = 0;
    const d = new THREE.Vector3();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      if (s.reflected || s.held) continue;
      d.subVectors(s.mesh.position, origin);
      const dist = d.length();
      if (dist > range + s.o.size) continue;
      const slack = Math.min(0.5, s.o.size / Math.max(1, dist));
      if (dist > 1.2 && d.dot(dir) / dist < cos - slack) continue;
      n++;
      if (mode === 'break') this.pop(s);
      else if (mode === 'gather') {
        // drawn in and held a little way off the palm, where it can hurt nobody
        const to = origin.clone().addScaledVector(dir, 2.2 + s.o.size);
        s.vel.copy(to.sub(s.mesh.position)).multiplyScalar(5);
        if (s.vel.length() > 30) s.vel.setLength(30);
        s.gravity = 0;
        s.life = Math.max(s.life, 2);
      } else {
        this.turn(s, dir);
        this.stopped(s, 'TURNED');
      }
    }
    return n;
  }

  /** A Cleave passed through: each shot it crosses falls in two halves that fizzle out. */
  split(wedge: Wedge, range: number) {
    let n = 0;
    const side = new THREE.Vector3();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i], p = s.mesh.position;
      if (s.reflected || s.held) continue;
      if (p.distanceTo(wedge.origin) > range || Math.abs(wedge.plane.distanceToPoint(p)) > s.o.size + 0.45 || !wedge.contains(p, s.o.size + 0.3)) continue;
      const c = new THREE.Color(s.o.color), fx = this.stage.fx;
      for (const sign of [1, -1]) {
        const mesh = new THREE.Mesh(this.halfGeo, this.material(s.o, false));
        (mesh.material as THREE.Material).side = THREE.DoubleSide;
        (mesh.material as THREE.Material).transparent = true;
        mesh.position.copy(p).addScaledVector(wedge.normal, sign * s.o.size * 0.15);
        // the flat face of each half looks back at the cut
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), side.copy(wedge.normal).multiplyScalar(sign));
        mesh.scale.setScalar(s.o.size);
        this.stage.scene.add(mesh);
        const vel = s.vel.clone().multiplyScalar(0.55).addScaledVector(wedge.normal, sign * (4 + s.o.size * 3));
        this.halves.push({ mesh, vel, life: 1.3, spin: new THREE.Vector3().randomDirection().multiplyScalar(3) });
      }
      fx.bursts.ring(p, wedge.normal, c, s.o.size * 5 + 1.5, 0.4, 0.2, 0.9);
      fx.sparks(p, new THREE.Color('#ffffff'), s.o.big ? 60 : 20, 6);
      fx.sfx.slash();
      this.stopped(s, 'SPLIT');
      this.remove(s);
      n++;
    }
    n += this.breakRollers(10, 'SPLIT');
    if (this.parry(wedge.origin, Math.min(range, 22))) n++;
    return n;
  }

  /** Take hold of the shot nearest a line of sight (Grasp). */
  seize(origin: THREE.Vector3, dir: THREE.Vector3, range: number, slack: number): Caught | null {
    let best: Shot | null = null, bestD = Infinity;
    const d = new THREE.Vector3();
    for (const s of this.list) {
      if (s.reflected || s.held) continue;
      d.subVectors(s.mesh.position, origin);
      const along = d.dot(dir);
      if (along < 0 || along > range) continue;
      const off = Math.sqrt(Math.max(0, d.lengthSq() - along * along)) - s.o.size;
      // a shot about to land counts for more than one far away
      const score = off + along * 0.02;
      if (off < slack + along * 0.06 && score < bestD) { bestD = score; best = s; }
    }
    if (!best) return null;
    const s = best, list = this.list, shots = this;
    s.held = true;
    s.gravity = 0;
    s.vel.set(0, 0, 0);
    s.life = 30;
    this.stopped(s, 'CAUGHT');
    return {
      get alive() { return s.held && list.includes(s); },
      size: s.o.size,
      pos: s.mesh.position,
      carry(to, dt) { s.mesh.position.lerp(to, 1 - Math.exp(-dt * 10)); },
      hurl(vel) {
        if (!list.includes(s)) return;
        s.held = false;
        s.reflected = true;
        s.life = 5;
        s.vel.copy(vel);
        s.gravity = s.o.rock ? 4 : 0;
        shots.stage.fx.sfx.whoosh();
      },
    };
  }

  private turn(s: Shot, dir: THREE.Vector3 | null, center?: THREE.Vector3) {
    const speed = Math.max(24, s.vel.length() * 1.6);
    // straight back at the nearest enemy if there is one, else away
    let target: THREE.Vector3 | null = null, best = 60;
    for (const t of this.stage.targets) { const dd = t.pos.distanceTo(s.mesh.position); if (t.alive && dd < best) { best = dd; target = t.pos; } }
    s.vel.copy(target ? target.clone().sub(s.mesh.position).normalize() : dir ?? s.mesh.position.clone().sub(center!).normalize()).multiplyScalar(speed);
    s.gravity = 0;
    s.reflected = true;
    s.life = 4;
  }

  /** Repulse: turn shots around. */
  reflect(center: THREE.Vector3, radius: number, dir: THREE.Vector3 | null) {
    let n = 0;
    for (const s of this.list) {
      if (s.held) continue;
      const d = s.mesh.position.clone().sub(center);
      if (d.length() > radius) continue;
      if (dir && d.normalize().dot(dir) < 0.6) continue;
      if (!s.reflected) this.stopped(s, 'TURNED');
      this.turn(s, dir, center);
      n++;
    }
    n += this.breakRollers(9, 'BROKEN');
    if (this.parry(center, radius)) n++;
    if (n) this.stage.fx.sfx.zap();
  }

  clear() {
    for (const w of this.rollers) { this.stage.scene.remove(w.mesh); w.mesh.geometry.dispose(); w.mat.dispose(); }
    this.rollers.length = 0;
    for (const s of this.list) { this.uncue(s); this.stage.scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); }
    for (const h of this.halves) { this.stage.scene.remove(h.mesh); (h.mesh.material as THREE.Material).dispose(); }
    for (const w of this.words) { this.stage.tally.words.remove(w.sprite); w.sprite.material.dispose(); }
    this.list.length = this.halves.length = this.words.length = 0;
  }

  update(dt: number, realDt = dt) {
    const stage = this.stage;
    for (let i = this.words.length - 1; i >= 0; i--) {
      const w = this.words[i];
      w.t += realDt;
      w.sprite.position.y += realDt * 0.9;
      w.sprite.material.opacity = Math.min(1, (1.1 - w.t) * 3);
      if (w.t > 1.1) { stage.tally.words.remove(w.sprite); w.sprite.material.dispose(); this.words.splice(i, 1); }
    }
    if (dt <= 0) return;
    for (let i = this.halves.length - 1; i >= 0; i--) {
      const h = this.halves[i];
      h.life -= dt;
      h.vel.y -= 6 * dt;
      h.mesh.position.addScaledVector(h.vel, dt);
      h.mesh.rotation.x += h.spin.x * dt; h.mesh.rotation.y += h.spin.y * dt;
      h.mesh.scale.multiplyScalar(Math.max(0, 1 - dt * 0.9));
      (h.mesh.material as THREE.Material).opacity = Math.min(1, h.life * 2);
      if (Math.random() < 0.6) stage.fx.glow.emit(h.mesh.position, new THREE.Vector3().randomDirection(), new THREE.Color('#fff0d0'), 0.3, { size: 0.12 });
      if (h.life <= 0 || h.mesh.position.y < stage.ground(h.mesh.position.x, h.mesh.position.z)) {
        stage.fx.sparks(h.mesh.position, new THREE.Color('#ffd9a0'), 10, 3);
        stage.scene.remove(h.mesh); (h.mesh.material as THREE.Material).dispose();
        this.halves.splice(i, 1);
      }
    }
    this.updateRollers(dt);
    const step = new THREE.Vector3(), dir = new THREE.Vector3();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      s.life -= dt;
      const p = s.mesh.position;
      const c = new THREE.Color(s.reflected ? '#ffffff' : s.o.color);
      if (s.held) {
        // carried by the player: it only glows and turns
        s.mesh.rotation.y += dt * 3;
        stage.fx.glow.emit(p.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(s.o.size)), new THREE.Vector3(0, 0.6, 0), new THREE.Color('#6dffa0'), 0.4, { size: 0.1 + s.o.size * 0.2 });
        if (s.life <= 0) this.remove(s);
        continue;
      }
      if (!s.reflected) {
        s.eta -= dt;
        if (s.o.homing) {
          // bends after the player, but only so fast: it can still be sidestepped
          const want = dir.subVectors(stage.head, p), speed = s.vel.length();
          s.eta = want.length() / speed;
          want.y -= 0.3;
          s.vel.lerp(want.normalize().multiplyScalar(speed), Math.min(1, s.o.homing * dt)).setLength(speed);
        }
        this.showCue(s);
      }
      s.vel.y -= s.gravity * dt;
      step.copy(s.vel).multiplyScalar(dt);
      const len = step.length();
      dir.copy(step).divideScalar(len || 1);
      let hit: THREE.Vector3 | null = null;
      const ray = stage.physics.raycast(p, dir, len + s.o.size);
      if (ray && (!ray.piece?.owner || s.reflected)) hit = ray.point;
      p.add(step);
      if (!hit && p.y < stage.ground(p.x, p.z) + s.o.size * 0.5) hit = p.clone();
      if (!hit && !s.reflected) {
        // the player's body: head down to the knees
        const h = stage.head;
        if (Math.hypot(p.x - h.x, p.z - h.z) < 0.45 + s.o.size && p.y < h.y + 0.3 + s.o.size && p.y > stage.feet.y) hit = p.clone();
      }
      if (!hit && s.reflected) {
        for (const t of stage.targets) if (t.alive && t.pos.distanceTo(p) < t.radius + s.o.size + 0.5) { hit = p.clone(); break; }
      }
      // some enemies bat their own shots back again, faster every time
      if (s.reflected && s.o.by?.alive && s.o.by.rallied && p.distanceTo(s.o.by.pos) < 2.6 + s.vel.length() * dt && s.o.by.rallied(s.o, s.vel.length())) { this.remove(s); continue; }
      if (s.o.rock) {
        if (s.o.arrow) s.mesh.lookAt(this.point.copy(s.mesh.position).add(s.vel));
        else { s.mesh.rotation.x += dt * 4; s.mesh.rotation.z += dt * 3; }
        if (s.o.big) for (let k = 0; k < 3; k++) stage.fx.glow.emit(p.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(s.o.size)), new THREE.Vector3().randomDirection(), new THREE.Color().setHSL(0.04 + Math.random() * 0.06, 1, 0.55), 0.6, { size: s.o.size * 0.9, alpha: 0.6 });
      } else {
        for (let k = 0; k < 2; k++) stage.fx.glow.emit(p.clone().addScaledVector(step, -k / 2), new THREE.Vector3().randomDirection().multiplyScalar(0.5), c, 0.35, { size: s.o.size * 1.1 });
      }
      if (hit || s.life <= 0) {
        this.remove(s); // first, so the blast doesn't find its own shot
        if (hit && s.o.near && !s.reflected) {
          // a pebble in a living room: it stings, but it is the player who breaks the furniture
          stage.fx.explosion(hit, 0.22, c, false);
          stage.fx.debris(hit, 6, 2, c, 0.025, 0.6);
          stage.fx.sfx.at(hit).thud(0.6);
          if (hit.distanceTo(stage.head) < s.o.blast + 0.35) stage.onHurt(s.o.damage, hit);
        } else if (hit) {
          stage.blast(hit, {
            radius: s.o.blast, strength: s.o.big ? 10 : s.o.near ? 2 : 4.5, breakRadius: s.o.big ? 2.2 : s.o.near ? 0.25 : 0.7, maxBreak: s.o.big ? 10 : s.o.near ? 1 : 2, fx: s.o.big ? 1.7 : s.o.near ? 0.22 : 0.6, color: c, smoke: !!s.o.rock,
            hurtPlayer: s.reflected ? 0 : s.o.damage * 1.25, damage: s.reflected ? s.o.back ?? (s.o.big ? 260 : 70) : 0, crater: s.o.big ? 2 : 0, depth: 0.5,
          });
        }
      }
    }
  }
}


const ROLL = 80; // segments round a shockwave

function cueMaterial(color: string, opacity: number) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 7;
  g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.stroke();
  return new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color, opacity, transparent: true, depthTest: false, depthWrite: false, fog: false });
}

function rollMaterial(color: string) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uFade: { value: 1 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform vec3 uColor; uniform float uTime, uFade; varying vec2 vUv;
      float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        // the inner half is the glow left on the ground, the outer half the wall itself
        float wall = smoothstep(0.5, 0.55, vUv.y);
        float up = clamp((vUv.y - 0.5) * 2.0, 0.0, 1.0);
        float flick = n(vec2(vUv.x * 160.0, up * 3.0 - uTime * 7.0));
        float a = mix(vUv.y * vUv.y * 1.6, (1.0 - smoothstep(0.0, 1.0, up + flick * 0.55 - 0.15)) * 1.2, wall);
        gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.95, 0.85), wall * (1.0 - smoothstep(0.0, 0.35, up)) * 0.7), a * uFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
