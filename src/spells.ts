import * as THREE from 'three';
import type { Physics, Stone } from './physics';
import type { Particles, Shockwaves, Sfx } from './effects';

export type SpellId = 'firebolt' | 'push' | 'levitate';

export const SPELLS: { id: SpellId; name: string; color: string; hint: string }[] = [
  { id: 'firebolt', name: 'Firebolt', color: '#ff8a2a', hint: 'Trigger / pinch to throw fire' },
  { id: 'push', name: 'Force push', color: '#5fd4ff', hint: 'Trigger / pinch, or shove with an open palm' },
  { id: 'levitate', name: 'Levitate', color: '#b47bff', hint: 'Hold trigger / pinch on a stone, swing to throw' },
];

export interface Aim { origin: THREE.Vector3; dir: THREE.Vector3 }

interface Bolt { mesh: THREE.Mesh; vel: THREE.Vector3; age: number }

/** Runs spell logic. Input code calls begin/end; the game loop calls update. */
export class Spellbook {
  current = 0;
  onHaptic: (strength: number, ms: number) => void = () => {};
  private bolts: Bolt[] = [];
  private boltGeo = new THREE.IcosahedronGeometry(0.09, 1);
  private boltMat = new THREE.MeshBasicMaterial({ color: '#ffd29a' });
  private held: { stone: Stone; dist: number; prev: THREE.Vector3 } | null = null;
  private beam: THREE.Line;
  private pushCooldown = 0;
  private fireCooldown = 0;

  constructor(
    private scene: THREE.Scene,
    private physics: Physics,
    private particles: Particles,
    private waves: Shockwaves,
    private sfx: Sfx,
  ) {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
    this.beam = new THREE.Line(g, new THREE.LineBasicMaterial({ color: SPELLS[2].color, transparent: true, opacity: 0.85 }));
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    scene.add(this.beam);
  }

  get spell() { return SPELLS[this.current]; }
  get color() { return new THREE.Color(this.spell.color); }

  select(i: number) {
    this.release();
    this.current = (i + SPELLS.length) % SPELLS.length;
    this.sfx.click();
  }

  /** Trigger pressed / pinch started. */
  begin(aim: Aim) {
    switch (this.spell.id) {
      case 'firebolt': return this.firebolt(aim);
      case 'push': return this.push(aim);
      case 'levitate': return this.grab(aim);
    }
  }

  /** Trigger released / pinch ended. */
  end() { this.release(); }

  firebolt(aim: Aim) {
    if (this.fireCooldown > 0) return;
    this.fireCooldown = 0.25;
    const mesh = new THREE.Mesh(this.boltGeo, this.boltMat);
    mesh.position.copy(aim.origin);
    this.scene.add(mesh);
    this.bolts.push({ mesh, vel: aim.dir.clone().multiplyScalar(22), age: 0 });
    this.sfx.cast();
    this.onHaptic(0.4, 40);
  }

  push(aim: Aim) {
    if (this.pushCooldown > 0) return;
    this.pushCooldown = 0.6;
    this.physics.push(aim.origin, aim.dir, 9, 28, 9);
    const c = new THREE.Color(SPELLS[1].color);
    this.waves.spawn(aim.origin.clone().addScaledVector(aim.dir, 0.4), aim.dir, c, 3.5, 0.5);
    this.waves.spawn(aim.origin.clone().addScaledVector(aim.dir, 1.2), aim.dir, c, 5, 0.6);
    const v = new THREE.Vector3();
    for (let i = 0; i < 60; i++) {
      v.randomDirection().multiplyScalar(1.5).addScaledVector(aim.dir, 7 + Math.random() * 5);
      this.particles.emit(aim.origin, v, c, 0.6, 1.8);
    }
    this.sfx.whoosh();
    this.onHaptic(0.8, 90);
  }

  private grab(aim: Aim) {
    const hit = this.physics.raycast(aim.origin, aim.dir, 25, true);
    if (!hit || !hit.stone) { this.onHaptic(0.1, 20); return; }
    const b = hit.stone.body;
    b.setGravityScale(0, true);
    b.wakeUp();
    const t = b.translation();
    this.held = { stone: hit.stone, dist: Math.max(1.2, hit.distance), prev: new THREE.Vector3(t.x, t.y, t.z) };
    this.beam.visible = true;
    this.sfx.grab();
    this.onHaptic(0.5, 60);
  }

  private release() {
    if (!this.held) return;
    const b = this.held.stone.body;
    b.setGravityScale(1, true);
    // the stone keeps the velocity the spring gave it, so a swing becomes a throw
    this.held = null;
    this.beam.visible = false;
  }

  /** Called every frame with the current aim of the casting hand (if any). */
  update(dt: number, aim: Aim | null) {
    this.pushCooldown -= dt;
    this.fireCooldown -= dt;

    // --- Levitate: spring the held stone toward a point along the aim ray
    if (this.held && aim) {
      const target = aim.origin.clone().addScaledVector(aim.dir, this.held.dist);
      const b = this.held.stone.body;
      const t = b.translation();
      const p = new THREE.Vector3(t.x, t.y, t.z);
      const vel = target.sub(p).multiplyScalar(12);
      if (vel.length() > 25) vel.setLength(25);
      b.setLinvel(vel, true);
      const av = b.angvel();
      b.setAngvel({ x: av.x * 0.9, y: av.y * 0.9, z: av.z * 0.9 }, true);
      const arr = this.beam.geometry.attributes.position as THREE.BufferAttribute;
      arr.setXYZ(0, aim.origin.x, aim.origin.y, aim.origin.z);
      arr.setXYZ(1, p.x, p.y, p.z);
      arr.needsUpdate = true;
      if (Math.random() < 0.6) this.particles.emit(p, new THREE.Vector3().randomDirection().multiplyScalar(0.3), new THREE.Color(SPELLS[2].color), 0.5, 1);
    } else if (this.held && !aim) {
      this.release();
    }

    // --- Firebolts in flight
    const step = new THREE.Vector3();
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const bolt = this.bolts[i];
      bolt.age += dt;
      bolt.vel.y -= 2.5 * dt; // a gentle arc
      step.copy(bolt.vel).multiplyScalar(dt);
      const len = step.length();
      const dir = step.clone().divideScalar(len);
      const hit = this.physics.raycast(bolt.mesh.position, dir, len + 0.05);
      if (hit || bolt.age > 4 || bolt.mesh.position.y < 0) {
        const at = hit ? hit.point : bolt.mesh.position.clone();
        this.explode(at);
        this.scene.remove(bolt.mesh);
        this.bolts.splice(i, 1);
        continue;
      }
      bolt.mesh.position.add(step);
      // trail
      const fire = new THREE.Color().setHSL(0.05 + Math.random() * 0.06, 1, 0.55);
      for (let k = 0; k < 3; k++) {
        this.particles.emit(bolt.mesh.position, new THREE.Vector3().randomDirection().multiplyScalar(0.4), fire, 0.35, 2, 0.5);
      }
    }
  }

  private explode(at: THREE.Vector3) {
    this.physics.explode(at, 2.2, 7);
    this.particles.burst(at, 120, 6, new THREE.Color('#ff7a1a'), 0.9, -3);
    this.particles.burst(at, 60, 3, new THREE.Color('#ffd27a'), 0.5, 0);
    this.particles.burst(at, 40, 2, new THREE.Color('#554433'), 1.4, -1);
    this.waves.spawn(at, new THREE.Vector3(0, 1, 0), new THREE.Color('#ff9a40'), 3.5, 0.4);
    this.sfx.boom();
    this.onHaptic(1, 120);
  }
}
