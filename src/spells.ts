import * as THREE from 'three';
import type { Physics, Piece } from './physics';
import type { Fx } from './effects';

export type SpellId = 'firebolt' | 'push' | 'levitate' | 'cleave' | 'lightning' | 'beam' | 'singularity' | 'meteor';

export const SPELLS: { id: SpellId; name: string; color: string; hint: string }[] = [
  { id: 'firebolt', name: 'Firebolt', color: '#ff9a2a', hint: 'An explosive bolt of fire' },
  { id: 'push', name: 'Force Push', color: '#9ff0ff', hint: 'A shockwave. Or shove an open palm' },
  { id: 'levitate', name: 'Levitate', color: '#6dffa0', hint: 'Hold to lift, swing and let go to throw' },
  { id: 'cleave', name: 'Cleave', color: '#ff2d6a', hint: 'A flying slash. Tilt your hand to angle it' },
  { id: 'lightning', name: 'Chain Lightning', color: '#f6ee6a', hint: 'Arcs from stone to stone' },
  { id: 'beam', name: 'Starbeam', color: '#4a8cff', hint: 'Hold to charge and fire a beam' },
  { id: 'singularity', name: 'Singularity', color: '#a640ff', hint: 'Pulls everything in, then bursts' },
  { id: 'meteor', name: 'Meteor', color: '#ff4a1a', hint: 'Calls down a meteor where you point' },
];

/** Where a spell starts and which way it goes. `right` is the hand's sideways axis (used to tilt Cleave). */
export interface Aim { origin: THREE.Vector3; dir: THREE.Vector3; right?: THREE.Vector3 }

interface Bolt { mesh: THREE.Mesh; vel: THREE.Vector3; age: number }
interface Slash { mesh: THREE.Mesh; origin: THREE.Vector3; dir: THREE.Vector3; normal: THREE.Vector3; dist: number; budget: number }
interface Well { group: THREE.Group; pos: THREE.Vector3; vel: THREE.Vector3; t: number; pulling: boolean }
interface Meteor { mesh: THREE.Mesh; marker: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number }

const UP = new THREE.Vector3(0, 1, 0);
const BOLT_SPEED = 42;
const SLASH_SPEED = 46;
const SLASH_RANGE = 34;
const SLASH_RADIUS = 2.6;
const WELL_PULL_TIME = 2.8;

/** Runs spell logic. Input code calls begin/end; the game loop calls update. */
export class Spellbook {
  current = 0;
  /** Levitate: push the held stone away (+) or pull it closer (-), set from the thumbstick. */
  reach = 0;
  onHaptic: (strength: number, ms: number) => void = () => {};
  private cooldown: Partial<Record<SpellId, number>> = {};
  private later: { t: number; fn: () => void }[] = [];
  private bolts: Bolt[] = [];
  private slashes: Slash[] = [];
  private wells: Well[] = [];
  private meteors: Meteor[] = [];
  private held: { piece: Piece; dist: number } | null = null;
  private beam: { t: number; tick: number } | null = null;
  private time = 0;

  private boltGeo = new THREE.IcosahedronGeometry(0.1, 1);
  private boltMat = new THREE.MeshBasicMaterial({ color: '#ffe2b0', fog: false });
  private slashGeo = crescent(SLASH_RADIUS, 0.9, 0.5);
  private rockGeo = new THREE.IcosahedronGeometry(0.9, 1);
  private rockMat = new THREE.MeshBasicMaterial({ color: '#ffb070', fog: false });
  private markerGeo = new THREE.RingGeometry(0.8, 1, 40).rotateX(-Math.PI / 2);

  constructor(private scene: THREE.Scene, private physics: Physics, private fx: Fx) {}

  get spell() { return SPELLS[this.current]; }
  get color() { return new THREE.Color(this.spell.color); }
  /** True while Levitate is carrying something (the aiming reticle hides then). */
  get holding() { return !!this.held; }
  get beaming() { return !!this.beam; }

  select(i: number) {
    this.end();
    this.current = (i + SPELLS.length) % SPELLS.length;
    this.fx.sfx.click();
  }

  private ready(id: SpellId, seconds: number) {
    if ((this.cooldown[id] ?? 0) > 0) return false;
    this.cooldown[id] = seconds;
    return true;
  }

  /** Trigger pressed / pinch started. */
  begin(aim: Aim) {
    switch (this.spell.id) {
      case 'firebolt': return this.firebolt(aim);
      case 'push': return this.push(aim);
      case 'levitate': return this.grab(aim);
      case 'cleave': return this.cleave(aim);
      case 'lightning': return this.lightning(aim);
      case 'beam': if (this.ready('beam', 0.3)) this.beam = { t: 0, tick: 0 }; return;
      case 'singularity': return this.singularity(aim);
      case 'meteor': return this.meteor(aim);
    }
  }

  /** Trigger released / pinch ended. */
  end() {
    this.release();
    if (this.beam) { this.beam = null; this.fx.sfx.beam(false); }
  }

  /** Clears everything in flight (used by Restore). */
  reset() {
    this.end();
    for (const b of this.bolts) this.scene.remove(b.mesh);
    for (const s of this.slashes) { this.scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); }
    for (const w of this.wells) this.scene.remove(w.group);
    for (const m of this.meteors) { this.scene.remove(m.mesh, m.marker); (m.marker.material as THREE.Material).dispose(); }
    this.bolts.length = this.slashes.length = this.wells.length = this.meteors.length = this.later.length = 0;
  }

  // ------------------------------------------------------------------ casting

  private firebolt(aim: Aim) {
    if (!this.ready('firebolt', 0.22)) return;
    const mesh = new THREE.Mesh(this.boltGeo, this.boltMat);
    mesh.position.copy(aim.origin);
    this.scene.add(mesh);
    this.bolts.push({ mesh, vel: aim.dir.clone().multiplyScalar(BOLT_SPEED), age: 0 });
    this.fx.sparks(aim.origin, this.color, 14, 2);
    this.fx.sfx.cast();
    this.onHaptic(0.4, 40);
  }

  push(aim: Aim) {
    if (!this.ready('push', 0.55)) return;
    this.physics.push(aim.origin, aim.dir, 11, 30, 10);
    const c = new THREE.Color(SPELLS[1].color);
    for (let i = 0; i < 4; i++) {
      this.schedule(i * 0.045, () => this.fx.bursts.ring(aim.origin.clone().addScaledVector(aim.dir, 0.4 + i * 1.5), aim.dir, c, 1.6 + i * 1.3, 0.45));
    }
    const v = new THREE.Vector3();
    for (let i = 0; i < 90; i++) {
      v.randomDirection().multiplyScalar(2).addScaledVector(aim.dir, 8 + Math.random() * 8);
      this.fx.glow.emit(aim.origin, v, c, 0.7, { drag: 1.6, size: 0.07 });
    }
    // kick up dust along the ground in front
    for (let d = 2; d < 10; d += 1.6) {
      const p = aim.origin.clone().addScaledVector(aim.dir, d);
      if (p.y < 2.5) this.fx.dust(p.setY(0.15), 1.2);
    }
    this.fx.sfx.whoosh();
    this.onHaptic(0.8, 90);
  }

  private grab(aim: Aim) {
    const hit = this.physics.raycast(aim.origin, aim.dir, 30, true);
    if (!hit || !hit.piece) { this.onHaptic(0.1, 20); return; }
    const b = hit.piece.body;
    b.setGravityScale(0, true);
    b.wakeUp();
    this.held = { piece: hit.piece, dist: Math.max(1.2, hit.distance) };
    this.fx.sparks(hit.point, this.color, 20, 1.5);
    this.fx.sfx.grab();
    this.onHaptic(0.5, 60);
  }

  private release() {
    if (!this.held) return;
    if (!this.held.piece.gone) this.held.piece.body.setGravityScale(1, true);
    // the stone keeps the velocity the spring gave it, so a swing becomes a throw
    this.held = null;
  }

  private cleave(aim: Aim) {
    if (!this.ready('cleave', 0.4)) return;
    const right = (aim.right ?? new THREE.Vector3().crossVectors(aim.dir, UP)).clone();
    // make sure `right` is perpendicular to the flight direction
    right.addScaledVector(aim.dir, -right.dot(aim.dir)).normalize();
    const normal = new THREE.Vector3().crossVectors(right, aim.dir).normalize();
    const mat = new THREE.MeshBasicMaterial({ color: this.color.lerp(new THREE.Color('#fff'), 0.35), transparent: true, opacity: 0.95, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const mesh = new THREE.Mesh(this.slashGeo, mat);
    // the crescent lies in the plane of (right, dir) with its bulge leading
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, aim.dir, normal));
    mesh.renderOrder = 7;
    this.scene.add(mesh);
    this.slashes.push({ mesh, origin: aim.origin.clone(), dir: aim.dir.clone(), normal, dist: 0.5, budget: 70 });
    this.fx.sfx.slash();
    this.onHaptic(0.9, 70);
  }

  private lightning(aim: Aim) {
    if (!this.ready('lightning', 0.45)) return;
    const c = this.color;
    const hit = this.physics.raycast(aim.origin, aim.dir, 45);
    const end = hit ? hit.point : aim.origin.clone().addScaledVector(aim.dir, 45);
    this.fx.segs.bolt(aim.origin, end, c, 0.25, 0.028);
    this.schedule(0.06, () => this.fx.segs.bolt(aim.origin, end, c, 0.2, 0.02));
    this.fx.flash(end, c, 1.2);
    this.fx.sfx.thunder();
    this.onHaptic(1, 100);
    if (!hit) return;
    this.fx.sparks(end, c, 40, 5);
    this.fx.bursts.sphere(end, c, 0.1, 0.9, 0.2);
    this.physics.explode(end, 1.7, 5, 0.75, 3);
    if (end.y < 0.3) this.fx.scorch(end, 0.7);
    // arc onward from stone to stone
    const chain = this.physics.chain(end, 7, 3.4);
    let prev = end;
    chain.forEach((link, i) => {
      const from = prev;
      prev = link.pos;
      this.schedule(0.05 * (i + 1), () => {
        this.fx.segs.bolt(from, link.pos, c, 0.22, 0.02);
        this.fx.sparks(link.pos, c, 22, 4);
        this.fx.sfx.crack();
        if (link.piece.gone) return;
        const m = link.piece.mass;
        link.piece.body.applyImpulse({ x: (Math.random() - 0.5) * 4 * m, y: (2 + Math.random() * 3) * m, z: (Math.random() - 0.5) * 4 * m }, true);
        this.physics.fracture(link.piece);
      });
    });
  }

  private singularity(aim: Aim) {
    if (!this.ready('singularity', 4.2)) return;
    const group = new THREE.Group();
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ color: '#05000a', fog: false }));
    const rim = new THREE.Mesh(new THREE.IcosahedronGeometry(1.25, 2), new THREE.MeshBasicMaterial({ color: this.color, transparent: true, opacity: 0.5, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    const disc = new THREE.Mesh(new THREE.RingGeometry(1.4, 2.6, 40), new THREE.MeshBasicMaterial({ color: this.color, transparent: true, opacity: 0.35, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    disc.rotation.x = -Math.PI / 2 + 0.25;
    group.add(core, rim, disc);
    group.scale.setScalar(0.14);
    group.position.copy(aim.origin);
    this.scene.add(group);
    this.wells.push({ group, pos: aim.origin.clone(), vel: aim.dir.clone().multiplyScalar(11), t: 0, pulling: false });
    this.fx.sfx.cast();
    this.onHaptic(0.6, 80);
  }

  private meteor(aim: Aim) {
    if (!this.ready('meteor', 1.0)) return;
    const hit = this.physics.raycast(aim.origin, aim.dir, 70);
    const to = hit ? hit.point : aim.origin.clone().addScaledVector(aim.dir, 40).setY(0);
    const from = to.clone().add(new THREE.Vector3(-10 + Math.random() * 6, 46, -8 + Math.random() * 6));
    const mesh = new THREE.Mesh(this.rockGeo, this.rockMat);
    mesh.position.copy(from);
    const marker = new THREE.Mesh(this.markerGeo, new THREE.MeshBasicMaterial({ color: this.color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    marker.position.copy(to).setY(Math.max(0.05, to.y + 0.05));
    marker.scale.setScalar(3.2);
    this.scene.add(mesh, marker);
    const dur = 1.15;
    this.meteors.push({ mesh, marker, from, to, t: 0, dur });
    this.fx.sfx.meteorFall(dur);
    this.onHaptic(0.5, 150);
  }

  private schedule(delay: number, fn: () => void) { this.later.push({ t: delay, fn }); }

  // ------------------------------------------------------------------ per-frame

  /** Called every frame with the current aim of the casting hand (if any). */
  update(dt: number, aim: Aim | null) {
    this.time += dt;
    for (const k in this.cooldown) this.cooldown[k as SpellId]! -= dt;
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i];
      l.t -= dt;
      if (l.t <= 0) { this.later.splice(i, 1); l.fn(); }
    }
    this.updateLevitate(dt, aim);
    this.updateBeam(dt, aim);
    this.updateBolts(dt);
    this.updateSlashes(dt);
    this.updateWells(dt);
    this.updateMeteors(dt);
  }

  private updateLevitate(dt: number, aim: Aim | null) {
    if (!this.held) return;
    if (!aim || this.held.piece.gone) { this.release(); return; }
    this.held.dist = THREE.MathUtils.clamp(this.held.dist + this.reach * 9 * dt, 0.8, 30);
    const target = aim.origin.clone().addScaledVector(aim.dir, this.held.dist);
    const b = this.held.piece.body;
    const t = b.translation();
    const p = new THREE.Vector3(t.x, t.y, t.z);
    const vel = target.sub(p).multiplyScalar(12);
    if (vel.length() > 28) vel.setLength(28);
    b.setLinvel(vel, true);
    const av = b.angvel();
    b.setAngvel({ x: av.x * 0.9, y: av.y * 0.9, z: av.z * 0.9 }, true);
    // a wavering tether from hand to stone
    const c = new THREE.Color(SPELLS[2].color);
    const n = 8;
    let prev = aim.origin.clone();
    const side = new THREE.Vector3().crossVectors(aim.dir, UP).normalize();
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const q = aim.origin.clone().lerp(p, f);
      const wob = Math.sin(f * Math.PI) * 0.06;
      q.addScaledVector(side, Math.sin(this.time * 9 + f * 9) * wob).addScaledVector(UP, Math.cos(this.time * 7 + f * 11) * wob);
      this.fx.segs.line(prev, q, 0.008, c);
      prev = q;
    }
    if (Math.random() < 0.7) this.fx.glow.emit(p, new THREE.Vector3().randomDirection().multiplyScalar(0.5), c, 0.6, { size: 0.06 });
  }

  private updateBeam(dt: number, aim: Aim | null) {
    const beam = this.beam;
    if (!beam) return;
    if (!aim || beam.t > 4.5) { this.end(); this.cooldown.beam = 1.2; return; }
    beam.t += dt;
    const c = new THREE.Color(SPELLS[5].color);
    const white = new THREE.Color('#ffffff');
    const CHARGE = 0.35;
    if (beam.t < CHARGE) {
      // energy gathers at the hand
      const k = beam.t / CHARGE;
      for (let i = 0; i < 4; i++) {
        const off = new THREE.Vector3().randomDirection().multiplyScalar(0.35);
        this.fx.glow.emit(aim.origin.clone().add(off), off.multiplyScalar(-5), c, 0.12, { size: 0.05, drag: 0 });
      }
      this.fx.glow.emit(aim.origin, new THREE.Vector3(), white, 0.06, { size: 0.06 + k * 0.16 });
      return;
    }
    if (beam.t - dt < CHARGE) { this.fx.sfx.beam(true); this.fx.bursts.ring(aim.origin, aim.dir, c, 0.9, 0.25); }
    const hit = this.physics.raycast(aim.origin, aim.dir, 70);
    const end = hit ? hit.point : aim.origin.clone().addScaledVector(aim.dir, 70);
    const pulse = 1 + Math.sin(this.time * 55) * 0.18;
    this.fx.segs.line(aim.origin, end, 0.032 * pulse, white);
    this.fx.segs.line(aim.origin, end, 0.085 * pulse, c);
    this.fx.segs.line(aim.origin, end, 0.17, c.clone().multiplyScalar(0.25));
    this.fx.glow.emit(aim.origin, new THREE.Vector3(), white, 0.05, { size: 0.2 });
    // sparks spiralling along the beam
    const len = aim.origin.distanceTo(end);
    for (let i = 0; i < 3; i++) {
      const p = aim.origin.clone().addScaledVector(aim.dir, Math.random() * len);
      this.fx.glow.emit(p, new THREE.Vector3().randomDirection().multiplyScalar(1.2), c, 0.35, { size: 0.06 });
    }
    if (hit) {
      this.fx.glow.emit(end, new THREE.Vector3(), white, 0.06, { size: 0.7 });
      this.fx.glow.burst(end, 5, 6, c, 0.5, { gravity: -6, size: 0.05, drag: 0.6 });
    }
    beam.tick -= dt;
    if (beam.tick <= 0) {
      beam.tick = 0.07;
      this.onHaptic(0.5, 50);
      if (hit) {
        this.physics.explode(end.clone().addScaledVector(aim.dir, -0.3), 1.5, 4.2, 0.7, 2);
        if (Math.random() < 0.35) this.fx.dust(end, 1);
        if (end.y < 0.2 && Math.random() < 0.3) this.fx.scorch(end, 0.5);
      }
    }
  }

  private updateBolts(dt: number) {
    const step = new THREE.Vector3();
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const bolt = this.bolts[i];
      bolt.age += dt;
      step.copy(bolt.vel).multiplyScalar(dt);
      const len = step.length();
      const dir = step.clone().divideScalar(len);
      const hit = this.physics.raycast(bolt.mesh.position, dir, len + 0.05);
      if (hit || bolt.age > 3) {
        if (hit) this.fireballHit(hit.point);
        this.scene.remove(bolt.mesh);
        this.bolts.splice(i, 1);
        continue;
      }
      // trail
      for (let k = 0; k < 4; k++) {
        const fire = new THREE.Color().setHSL(0.04 + Math.random() * 0.07, 1, 0.55);
        const p = bolt.mesh.position.clone().addScaledVector(step, k / 4);
        this.fx.glow.emit(p, new THREE.Vector3().randomDirection().multiplyScalar(0.5), fire, 0.4, { size: 0.12, gravity: 0.6 });
      }
      bolt.mesh.position.add(step);
    }
  }

  private fireballHit(at: THREE.Vector3) {
    this.physics.explode(at, 2.7, 8, 1.0, 8);
    this.fx.explosion(at, 1, new THREE.Color('#ff7a1a'));
    this.onHaptic(1, 120);
  }

  private updateSlashes(dt: number) {
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      const d0 = s.dist;
      s.dist += SLASH_SPEED * dt;
      const cuts = this.physics.cut(s.origin, s.dir, s.normal, d0, s.dist, SLASH_RADIUS * 0.78, s.budget);
      s.budget -= cuts.length;
      const c = new THREE.Color(SPELLS[3].color);
      for (const p of cuts) this.fx.sparks(p, c, 5, 3);
      if (cuts.length) { this.fx.sfx.crack(); this.onHaptic(0.4, 30); }
      // the blade stops when it bites into the ground
      const apex = s.origin.clone().addScaledVector(s.dir, s.dist);
      const fade = 1 - s.dist / SLASH_RANGE;
      if (apex.y < -0.3 || fade <= 0) {
        if (apex.y < 0.5) { this.fx.dust(apex.setY(0.1), 2); this.fx.sparks(apex, c, 30, 5); }
        this.scene.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        this.slashes.splice(i, 1);
        continue;
      }
      s.mesh.position.copy(apex).addScaledVector(s.dir, -SLASH_RADIUS);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, fade * 2.5);
      // glitter along the edge
      for (let k = 0; k < 3; k++) {
        const a = (Math.random() - 0.5) * 1.6;
        const side = new THREE.Vector3().crossVectors(s.dir, s.normal);
        const p = s.mesh.position.clone().addScaledVector(s.dir, Math.cos(a) * SLASH_RADIUS).addScaledVector(side, Math.sin(a) * SLASH_RADIUS);
        this.fx.glow.emit(p, new THREE.Vector3().randomDirection().multiplyScalar(0.4), c, 0.3, { size: 0.07 });
      }
    }
  }

  private updateWells(dt: number) {
    const c = new THREE.Color(SPELLS[6].color);
    for (let i = this.wells.length - 1; i >= 0; i--) {
      const w = this.wells[i];
      w.t += dt;
      if (!w.pulling) {
        const step = w.vel.clone().multiplyScalar(dt);
        const len = step.length();
        const hit = this.physics.raycast(w.pos, step.clone().divideScalar(len), len + 0.4);
        if (hit || w.t > 1.1) {
          w.pulling = true;
          w.t = 0;
          if (w.pos.y < 1.4) w.pos.y = 1.4; // hover so things can swirl underneath
          this.fx.sfx.wellStart();
          this.fx.bursts.ring(w.pos, UP, c, 0.3, 0.5, 7);
        } else {
          w.pos.add(step);
        }
        this.fx.glow.emit(w.pos, new THREE.Vector3().randomDirection().multiplyScalar(0.3), c, 0.5, { size: 0.1 });
      } else {
        const k = w.t / WELL_PULL_TIME;
        this.physics.attract(w.pos, 8.5, 16 + k * 10, dt);
        w.group.scale.setScalar(0.14 + k * 0.42 + Math.sin(this.time * 30) * 0.01);
        w.group.rotation.y += dt * 4;
        // matter spiralling inward
        for (let n = 0; n < 5; n++) {
          const a = Math.random() * Math.PI * 2;
          const r = 2 + Math.random() * 4;
          const p = w.pos.clone().add(new THREE.Vector3(Math.cos(a) * r, (Math.random() - 0.5) * 2, Math.sin(a) * r));
          const v = w.pos.clone().sub(p).multiplyScalar(1.6).add(new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(3));
          this.fx.glow.emit(p, v, c, 0.55, { size: 0.08, drag: 0 });
        }
        if (Math.random() < dt * 4) this.fx.bursts.ring(w.pos, UP, c, 0.3, 0.45, 5 + Math.random() * 3);
        this.onHaptic(0.15 + k * 0.4, 20);
        if (w.t >= WELL_PULL_TIME) {
          this.physics.explode(w.pos, 7, 13, 2.6, 26);
          this.fx.explosion(w.pos, 2.2, c, false);
          this.fx.bursts.sphere(w.pos, new THREE.Color('#ffffff'), 0.6, 0.05, 0.12);
          this.onHaptic(1, 200);
          this.scene.remove(w.group);
          this.wells.splice(i, 1);
          continue;
        }
      }
      w.group.position.copy(w.pos);
    }
  }

  private updateMeteors(dt: number) {
    const hot = new THREE.Color(SPELLS[7].color);
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.t += dt;
      const k = Math.min(1, m.t / m.dur);
      const prev = m.mesh.position.clone();
      m.mesh.position.lerpVectors(m.from, m.to, k * k); // accelerates as it falls
      m.mesh.rotation.x += dt * 5;
      m.mesh.rotation.z += dt * 3;
      m.marker.scale.setScalar(3.2 * (1 - k * 0.6));
      m.marker.rotation.y += dt * 3;
      (m.marker.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.5 * Math.sin(this.time * 25);
      // burning trail
      const trail = prev.clone().sub(m.mesh.position);
      for (let n = 0; n < 6; n++) {
        const p = m.mesh.position.clone().addScaledVector(trail, Math.random()).add(new THREE.Vector3().randomDirection().multiplyScalar(0.5));
        const fire = new THREE.Color().setHSL(0.03 + Math.random() * 0.07, 1, 0.55);
        this.fx.glow.emit(p, new THREE.Vector3().randomDirection(), fire, 0.5 + Math.random() * 0.4, { size: 0.55, grow: 0.5, alpha: 0.6 });
      }
      if (Math.random() < 0.6) this.fx.smoke.emit(prev, new THREE.Vector3().randomDirection(), new THREE.Color('#2a2420'), 1.6, { size: 0.9, grow: 1.5, alpha: 0.35 });
      if (k >= 1) {
        this.physics.explode(m.to, 7, 17, 3.0, 30);
        this.fx.explosion(m.to, 3, hot);
        this.fx.bursts.ring(m.to.clone().setY(0.15), UP, hot, 7.5, 0.7);
        for (let a = 0; a < 6.28; a += 0.7) this.fx.dust(m.to.clone().add(new THREE.Vector3(Math.cos(a) * 2.5, 0.2, Math.sin(a) * 2.5)), 2.5);
        this.onHaptic(1, 300);
        this.scene.remove(m.mesh, m.marker);
        (m.marker.material as THREE.Material).dispose();
        this.meteors.splice(i, 1);
      }
    }
  }
}

/** A tapered crescent in the XY plane, bulging toward +Y, with its circle centred on the origin. */
function crescent(radius: number, halfAngle: number, thickness: number): THREE.BufferGeometry {
  const n = 28;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = -halfAngle + (2 * halfAngle * i) / n;
    const inner = radius - thickness * Math.cos((a / halfAngle) * (Math.PI / 2));
    pos.push(Math.sin(a) * radius, Math.cos(a) * radius, 0, Math.sin(a) * inner, Math.cos(a) * inner, 0);
    if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
