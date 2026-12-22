import * as THREE from 'three';
import type { Stage } from './stage';
import type { Element } from './elements';
import type { Locomotion } from './locomotion';
import { rockGeometry } from './elements';
import { FLAME } from './effects';

/**
 * Giant form. Hurting enemies fills a meter; with it full, hold both arms up to
 * the sky and you grow into a giant made of your element for twenty seconds.
 * Your real hands are its fists and your real steps bring its feet down.
 *
 * Growing means scaling the player's rig: the eyes move apart and up by the
 * same amount, so the village really does look small.
 */
export const GIANT = 5; // times your own size
const LASTS = 20, GROW = 1.1, SHRINK = 0.8;
const FULL = 1000; // damage it takes to fill the meter
const PUNCH = 1.9; // m/s of real hand speed that counts as a blow
const N = 46;

const LOOK: Record<Element, { name: string; color: string; glow: string; k: number; tint: string; alpha: number }> = {
  earth: { name: 'Stone Giant', color: '#ffffff', glow: '#000000', k: 0, tint: '#c79352', alpha: 1 },
  fire: { name: 'Fire Giant', color: '#8a7068', glow: '#ff5a18', k: 0.035, tint: '#ff7a2a', alpha: 1 },
  water: { name: 'Water Giant', color: '#8fd4ff', glow: '#1a6aa8', k: 0.6, tint: '#4fb8ff', alpha: 0.78 },
  air: { name: 'Storm Giant', color: '#c9cfea', glow: '#4a4a8a', k: 0.6, tint: '#c8b8ff', alpha: 0.92 },
};

interface Foot { at: THREE.Vector3; from: THREE.Vector3; to: THREE.Vector3; t: number }

export class Titan {
  /** 0 to 1: how full the meter is. */
  charge = 0;
  /** Seconds left, while it lasts. */
  left = 0;
  /** Nowhere to grow (a real room). */
  allowed = true;
  onStart: (name: string, color: string) => void = () => {};
  onEnd: () => void = () => {};
  private state: 'off' | 'grow' | 'on' | 'shrink' = 'off';
  private t = 0;
  private el: Element = 'earth';
  private mesh: THREE.InstancedMesh;
  private mat: THREE.MeshLambertMaterial;
  private seeds = Array.from({ length: N }, () => ({ q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)), s: 0.85 + Math.random() * 0.35 }));
  private hands = [new THREE.Vector3(), new THREE.Vector3()];
  private was: (THREE.Vector3 | null)[] = [null, null];
  private speed = [new THREE.Vector3(), new THREE.Vector3()];
  private hit = [0, 0];
  private feet: Foot[] = [0, 1].map(() => ({ at: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1 }));
  private turn = 0;
  private spark = 0;
  private plough = 0;
  private hp = new WeakMap<object, number>();
  private m = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private f = new THREE.Vector3();
  private s = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(private stage: Stage, private player: THREE.Group, private loco: Locomotion) {
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mesh = new THREE.InstancedMesh(rockGeometry(4), this.mat, N);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    stage.scene.add(this.mesh);
  }

  get active() { return this.state !== 'off'; }
  get ready() { return this.allowed && !this.active && this.charge >= 1; }
  /** Half the meter shows what is left once you are one. */
  get meter() { return this.active ? Math.max(0, this.left / LASTS) : this.charge; }
  get size() { return this.player.scale.x; }

  /** Watches what the enemies lose, and fills the meter with it. */
  watch(dt: number, list: Iterable<{ hp: number; alive: boolean }>, free: boolean) {
    for (const e of list) {
      const was = this.hp.get(e) ?? e.hp;
      if (e.hp < was && !this.active) this.charge = Math.min(1, this.charge + Math.min(was, was - e.hp) / FULL);
      this.hp.set(e, e.hp);
    }
    // where there is nobody to fight it fills by itself
    if (!this.active) this.charge = Math.min(1, this.charge + dt * (free ? 1 / 12 : 0.004));
  }

  start(el: Element) {
    if (!this.ready) return false;
    this.el = el;
    this.state = 'grow';
    this.t = 0;
    this.left = LASTS;
    this.charge = 0;
    this.loco.heavy = true;
    const L = LOOK[el], s = this.stage;
    this.mat.color.set(L.color);
    this.mat.emissive.set(L.glow);
    this.mat.emissiveIntensity = L.k;
    this.mat.transparent = L.alpha < 1;
    this.mat.opacity = L.alpha;
    this.mat.needsUpdate = true;
    // a fire giant is burnt rock with embers showing between
    for (let i = 0; i < N; i++) this.mesh.setColorAt(i, el === 'fire' && i % 3 === 1 ? this.c.setRGB(9, 2.6, 0.5) : this.c.setRGB(1, 1, 1));
    this.mesh.instanceColor!.needsUpdate = true;
    this.mesh.visible = true;
    this.was = [null, null];
    for (const f of this.feet) { f.at.copy(s.feet); f.t = 1; }
    const at = s.feet.clone();
    s.terrain.ripple(at, 2.2);
    s.fx.shock(at.clone().setY(at.y + 0.6), this.c.set(L.tint), 12, 0.9, 0.3);
    for (let i = 0; i < 6; i++) { const a = i * 1.05, p = at.clone().add(new THREE.Vector3(Math.cos(a) * 2.5, 0.3, Math.sin(a) * 2.5)); s.fx.dust(p, 2.4); if (el === 'earth') s.fx.debris(p, 6, 6, '#8a7460', 0.2, 1.4); }
    if (el === 'earth') s.terrain.dig(at, 4, 0.5);
    s.fx.sfx.rumble(1.8, 0.8);
    s.fx.sfx.boom(2);
    s.onHaptic(1, 400);
    s.onRepulse(at, 12, null);
    this.onStart(L.name, L.tint);
    return true;
  }

  /** Back to your own size, at once when `now`. */
  stop(now = false) {
    if (!this.active) return;
    if (now) { this.finish(); return; }
    if (this.state !== 'shrink') { this.state = 'shrink'; this.t = 0; this.crumble(); }
  }

  private finish() {
    this.state = 'off';
    this.resize(1);
    this.mesh.visible = false;
    this.loco.heavy = false;
    this.onEnd();
  }

  /** Growing keeps the feet and the spot you stand on where they are. */
  private resize(k: number) {
    const cam = this.stage.camera, before = cam.getWorldPosition(this.v).clone();
    this.player.scale.setScalar(k);
    this.player.updateMatrixWorld(true);
    const after = cam.getWorldPosition(this.v);
    this.player.position.x += before.x - after.x;
    this.player.position.z += before.z - after.z;
    this.player.updateMatrixWorld(true);
  }

  private crumble() {
    const s = this.stage;
    for (let i = 0; i < N; i += 3) {
      this.mesh.getMatrixAt(i, this.m);
      const p = new THREE.Vector3().setFromMatrixPosition(this.m);
      if (this.el === 'earth') s.fx.debris(p, 5, 4, '#8a7460', 0.3, 0.6);
      else if (this.el === 'water') { s.nature.wet(p, 2.5); s.fx.glow.burst(p, 8, 4, this.c.set('#bfe8ff'), 0.8, { size: 0.09, gravity: -9 }); }
      else if (this.el === 'fire') s.fx.sparks(p, this.c.set('#ff9a3a'), 10, 5);
      s.fx.dust(p, 1.4);
    }
    s.fx.sfx.rumble(1.4, 0.6);
    s.fx.sfx.crack();
  }

  /**
   * `hands` in the world (left, right; null when not seen), `dt` in game time.
   * Call before the player moves, so walls are out of the way when they do.
   */
  update(dt: number, realDt: number, hands: (THREE.Vector3 | null)[]) {
    if (!this.active) return;
    this.t += realDt;
    if (this.state === 'grow') {
      const k = Math.min(1, this.t / GROW), e = k * k * (3 - 2 * k);
      this.resize(1 + (GIANT - 1) * e);
      if (k >= 1) { this.state = 'on'; this.stage.shake(this.stage.feet, 3); }
    } else if (this.state === 'shrink') {
      const k = Math.min(1, this.t / SHRINK), e = k * k * (3 - 2 * k);
      this.resize(GIANT + (1 - GIANT) * e);
      this.mesh.visible = k < 0.5;
      if (k >= 1) { this.finish(); return; }
    } else {
      this.left -= dt;
      if (this.left <= 0) { this.stop(); return; }
    }
    if (dt <= 0) return;
    const s = this.stage, S = this.size, head = s.head, look = this.f.set(0, 0, -1).applyQuaternion(s.look).setY(0);
    if (look.lengthSq() < 0.05) look.set(0, 0, -1);
    look.normalize();
    const side = this.s.set(-look.z, 0, look.x);

    // --- fists: wherever the real ones are, or held ready at the sides when they can't be seen
    for (let i = 0; i < 2; i++) {
      const k = i ? 1 : -1, h = hands[i];
      if (h) this.hands[i].copy(h);
      else this.hands[i].lerp(this.v.copy(head).addScaledVector(side, k * 0.32 * S).addScaledVector(look, 0.42 * S).setY(head.y - 0.42 * S), 1 - Math.exp(-14 * realDt));
      const p = this.hands[i], was = this.was[i];
      if (was && realDt > 0) this.speed[i].lerp(this.v.subVectors(p, was).divideScalar(realDt).sub(this.loco.velocity), 0.5);
      (this.was[i] ??= new THREE.Vector3()).copy(p);
      this.hit[i] -= dt;
      const v = this.speed[i].length() / S;
      if (h && v > PUNCH && this.hit[i] <= 0) this.punch(i, Math.min(2, v / PUNCH));
    }

    // --- feet: planted until the body has moved too far from them
    const ground = (p: THREE.Vector3) => Math.max(s.ground(p.x, p.z), s.terrain.waterLevel - 0.6);
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i], k = i ? 1 : -1, want = this.v.copy(head).addScaledVector(side, k * 0.17 * S).addScaledVector(this.loco.velocity, 0.22);
      want.y = ground(want);
      if (f.t >= 1 && this.feet[1 - i].t >= 0.6 && f.at.distanceTo(want) > 0.42 * S && this.turn !== i + 1) { f.from.copy(f.at); f.t = 0; this.turn = i + 1; }
      if (f.t < 1) {
        f.t = Math.min(1, f.t + dt / 0.34);
        f.to.copy(want);
        f.at.lerpVectors(f.from, f.to, f.t);
        f.at.y = THREE.MathUtils.lerp(f.from.y, f.to.y, f.t) + Math.sin(f.t * Math.PI) * 0.28 * S;
        if (f.t >= 1) { this.turn = 0; this.tread(f.at); }
      } else if (f.at.distanceTo(want) > 1.1 * S) f.at.copy(want);
    }

    // --- nothing in a giant's way stays standing
    this.plough -= dt;
    const vel = this.loco.velocity, pace = Math.hypot(vel.x, vel.z);
    if (this.plough <= 0 && pace > 0.8) {
      this.plough = 0.09;
      const d = this.w.set(vel.x, 0, vel.z).normalize();
      for (const y of [1.2, 3.6]) s.physics.smash(this.v.copy(s.feet).addScaledVector(d, 1.6).setY(s.feet.y + y), 1.9, d, 7);
      for (const t of s.world.blast(this.v.copy(s.feet).addScaledVector(d, 2), 1.8)) s.physics.removeTree(t);
    }
    this.draw(realDt, look, side);
  }

  private tread(at: THREE.Vector3) {
    if (this.state !== 'on') return;
    const s = this.stage;
    s.branded(this.el === 'earth' ? 'stone' : this.el === 'air' ? 'spark' : this.el, () => {
      s.strike(this.v.copy(at).setY(at.y + 1), 2.6, 55, 'blast');
      s.physics.explode(this.v.copy(at).setY(at.y + 0.4), 3, 5, { release: 2, damage: 0, lift: 0.8 });
    });
    s.terrain.dig(at, 1.5, 0.3);
    s.terrain.ripple(at, 1.5);
    if (this.el === 'fire') s.terrain.burn(at, 1.8, 0.9);
    if (this.el === 'water') { s.nature.wet(at, 3); s.terrain.frost(at, 1.8, 0.4); }
    s.fx.dust(at, 2.6);
    s.fx.sfx.at(at).boom(0.9);
    s.shake(at, 1.6);
  }

  private punch(i: number, power: number) {
    const s = this.stage, p = this.hands[i].clone(), d = this.speed[i].clone().normalize();
    let n = 0, hit = 0;
    p.addScaledVector(d, 0.1 * this.size);
    s.branded(this.el === 'earth' ? 'stone' : this.el === 'air' ? 'spark' : this.el, () => {
      n = s.physics.smash(p, 1.9, d, 13 * power);
      hit = s.strike(p, 2, 75 * power, 'blast');
    });
    for (const t of s.world.blast(p, 2)) { s.physics.removeTree(t); n++; }
    if (n + hit === 0) { this.hit[i] = 0.05; return; }
    this.hit[i] = 0.2;
    s.hitStop(hit ? 0.06 : 0.02);
    s.fx.dust(p, 2);
    s.fx.shock(p, this.c.set(LOOK[this.el].tint), 4, 0.35, 0.3);
    if (this.el === 'fire') { s.fx.sparks(p, this.c.set('#ff9a3a'), 26, 9); s.fx.flame.burst(p, 7, 5, this.c.set('#ff8a2a'), 0.4, { size: 0.8, grow: 0.4, shape: FLAME }); }
    if (this.el === 'air') s.fx.segs.bolt(p, p.clone().addScaledVector(d, 7), this.c.set('#c8b8ff'), 0.25, 0.1);
    s.fx.sfx.at(p).boom(1.3);
    s.shake(p, 2.5);
  }

  /** Puts a boulder somewhere. */
  private put(i: number, at: THREE.Vector3, r: number) {
    const k = this.seeds[i];
    this.mesh.setMatrixAt(i, this.m.compose(at, k.q, this.sc.set(r * k.s, r * k.s, r * k.s)));
  }

  private draw(dt: number, look: THREE.Vector3, side: THREE.Vector3) {
    const s = this.stage, S = this.size, head = s.head, T = performance.now() / 1000, L = LOOK[this.el], p = this.w;
    let n = 0;
    const row = (a: THREE.Vector3, b: THREE.Vector3, count: number, r0: number, r1: number) => { for (let j = 0; j < count; j++) { const t = count > 1 ? j / (count - 1) : 0; this.put(n++, p.lerpVectors(a, b, t), THREE.MathUtils.lerp(r0, r1, t) * S); } };
    for (let i = 0; i < 2; i++) {
      const k = i ? 1 : -1, hand = this.hands[i], shoulder = head.clone().addScaledVector(side, k * 0.24 * S).addScaledVector(look, -0.06 * S).setY(head.y - 0.3 * S);
      // the elbow hangs below the line between them
      const arm = hand.clone().sub(shoulder), len = arm.length() || 1, wrist = hand.clone().addScaledVector(arm.clone().divideScalar(len), -0.13 * S);
      const elbow = shoulder.clone().lerp(wrist, 0.48);
      elbow.y -= Math.max(0.03, 0.2 - (len / S) * 0.22) * S;
      elbow.addScaledVector(side, k * 0.05 * S);
      row(wrist, elbow, 4, 0.09, 0.08);
      row(elbow.clone().lerp(shoulder, 0.3), shoulder, 3, 0.085, 0.15);
      // knuckles, spread a little so the hand can still point and pinch between them
      const across = this.v.crossVectors(arm, THREE.Object3D.DEFAULT_UP).normalize().clone();
      this.put(n++, p.copy(wrist).addScaledVector(across, 0.06 * S).setY(wrist.y + 0.05 * S), 0.055 * S);
      this.put(n++, p.copy(wrist).addScaledVector(across, -0.06 * S).setY(wrist.y + 0.05 * S), 0.055 * S);
      const hip = head.clone().addScaledVector(side, k * 0.11 * S).addScaledVector(look, -0.08 * S).setY(head.y - 0.82 * S), foot = this.feet[i].at, knee = hip.clone().lerp(foot, 0.5).addScaledVector(look, 0.09 * S);
      row(hip, knee, 3, 0.15, 0.115);
      row(knee.clone().lerp(foot, 0.35), foot.clone().setY(foot.y + 0.1 * S), 2, 0.11, 0.12);
      this.put(n++, p.copy(foot).addScaledVector(look, 0.07 * S).setY(foot.y + 0.06 * S), 0.13 * S);
    }
    const chest = head.clone().addScaledVector(look, -0.1 * S);
    this.put(n++, p.copy(chest).addScaledVector(side, 0.11 * S).setY(head.y - 0.46 * S), 0.19 * S);
    this.put(n++, p.copy(chest).addScaledVector(side, -0.11 * S).setY(head.y - 0.46 * S), 0.19 * S);
    this.put(n++, p.copy(chest).addScaledVector(look, -0.1 * S).setY(head.y - 0.36 * S), 0.17 * S);
    this.put(n++, p.copy(chest).addScaledVector(side, 0.07 * S).setY(head.y - 0.67 * S), 0.17 * S);
    this.put(n++, p.copy(chest).addScaledVector(side, -0.07 * S).setY(head.y - 0.67 * S), 0.17 * S);
    this.put(n++, p.copy(chest).setY(head.y - 0.83 * S), 0.18 * S);
    while (n < N) this.put(n++, p.copy(chest).setY(head.y - 0.6 * S), 0.05 * S);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mat.emissiveIntensity = L.k * (0.85 + 0.25 * Math.sin(T * 5));

    // --- what it is made of runs off it
    const fx = s.fx;
    for (let i = 0; i < 2; i++) {
      const h = this.v.copy(this.hands[i]).addScaledVector(this.w.copy(this.hands[i]).sub(head).normalize(), -0.2 * S);
      if (this.el === 'fire') fx.flame.emit(this.w.copy(h).add(new THREE.Vector3().randomDirection().multiplyScalar(0.08 * S)), new THREE.Vector3(0, 1.6, 0).add(this.loco.velocity), this.c.set('#ff8a2a'), 0.3, { size: 0.36, grow: 0.3, shape: FLAME });
      else if (this.el === 'water' && Math.random() < 0.6) fx.glow.emit(this.w.copy(h).add(new THREE.Vector3().randomDirection().multiplyScalar(0.07 * S)), new THREE.Vector3(0, -1, 0), this.c.set('#a8e0ff'), 0.8, { size: 0.09, gravity: -8 });
      else if (this.el === 'earth' && Math.random() < 0.3) fx.smoke.emit(this.w.copy(h), new THREE.Vector3(0, -1.5, 0), this.c.set('#a08a6a'), 0.9, { size: 0.3, grow: 1.6, alpha: 0.35 });
      else if (this.el === 'air' && Math.random() < 0.5) fx.smoke.emit(this.w.copy(h), new THREE.Vector3((Math.random() - 0.5) * 2, 0.4, (Math.random() - 0.5) * 2), this.c.set('#e4e6fa'), 1, { size: 0.6, grow: 1.7, alpha: 0.22 });
    }
    this.spark -= dt;
    if (this.el === 'air' && this.spark <= 0) {
      this.spark = 0.25 + Math.random() * 0.5;
      const i = Math.random() < 0.5 ? 0 : 1;
      fx.segs.bolt(this.hands[i], this.feet[i].at, this.c.set('#c8b8ff'), 0.14, 0.05);
    }
  }
}
