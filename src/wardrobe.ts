import * as THREE from 'three';
import { TILE, sculptMaterial } from './atlas';
import { Cast, type Look } from './cast';
import { curled, type Hand } from './gear';
import type { Garb } from './unlocks';

/**
 * What the player wears besides the gauntlets. From inside, only the sleeves
 * are ever seen: they hang from the wrists and run back to where the elbows
 * must be. The whole outfit stands in the tower, with nobody in it, and does
 * whatever the player does, the way a mirror would.
 */
const UPPER = 0.28, FORE = 0.27;
/** How far up the arm the sleeve ends: past the ring on the left, past the cuff of the gauntlet on the right. */
const HEM = [0.2, 0.125];
const UP = new THREE.Vector3(0, 1, 0), GONE = new THREE.Matrix4().makeScale(0, 0, 0);

/** Where the elbow is, for a hand here and a shoulder there: it hangs down and a little outward. */
function elbowOf(shoulder: THREE.Vector3, wrist: THREE.Vector3, outward: THREE.Vector3, k: number, to: THREE.Vector3) {
  const line = wrist.clone().sub(shoulder), d = Math.max(0.05, line.length()), a = UPPER * k, b = FORE * k;
  line.divideScalar(d);
  const along = THREE.MathUtils.clamp((a * a - b * b + d * d) / (2 * d), -a, Math.max(a, d - b)), off = Math.sqrt(Math.max(0, a * a - along * along));
  const bend = new THREE.Vector3(0, -1, 0).addScaledVector(outward, 0.55);
  bend.addScaledVector(line, -bend.dot(line)).normalize();
  return to.copy(shoulder).addScaledVector(line, along).addScaledVector(bend, off);
}
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
/** A frame at `at` that runs along `z`, with its top side toward `up`. */
function along(m: THREE.Matrix4, at: THREE.Vector3, z: THREE.Vector3, up: THREE.Vector3, k: number) {
  Z.copy(z).normalize(); X.crossVectors(up, Z).normalize(); Y.crossVectors(Z, X);
  return m.makeBasis(X.multiplyScalar(k), Y.multiplyScalar(k), Z.multiplyScalar(k)).setPosition(at);
}

export class Robes {
  private mat: THREE.MeshLambertMaterial;
  /** Two for the player, and two for the figure. */
  private sleeves: THREE.InstancedMesh | null = null;
  private body: THREE.InstancedMesh | null = null;
  private head: THREE.InstancedMesh | null = null;
  private arms: THREE.InstancedMesh | null = null;
  private garb: Garb | null = null;
  private m = new THREE.Matrix4();
  private n = new THREE.Matrix4();
  private elbow = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private c = new THREE.Vector3();
  // the player as the figure has them: where they stand and which way they face, a little behind the times
  private at = new THREE.Vector3();
  private yaw = 0;
  private tall = 1;
  private fresh = true;
  private t = 0;

  constructor(private scene: THREE.Object3D, atlas: THREE.DataArrayTexture, private hands: readonly Hand[], private double: readonly Hand[]) {
    this.mat = sculptMaterial(atlas); this.mat.vertexColors = true;
  }

  dress(g: Garb) {
    if (this.garb === g) return;
    this.garb = g;
    for (const o of [this.sleeves, this.body, this.head, this.arms]) if (o) { this.scene.remove(o); o.geometry.dispose(); o.dispose(); }
    const cloth: Look = { tile: TILE.cloth, tint: g.cloth, grain: 3, bright: 1.15 }, lining: Look = { ...cloth, tint: g.inner }, metal: Look = { tile: TILE.steel, tint: g.trim, grain: 3 };
    const trim: Look = g.metal ? metal : { tile: TILE.cloth, tint: g.trim, grain: 5, bright: 1.25 }, over: Look = { tile: TILE.cloth, tint: g.over, grain: 3, bright: 1.15 }, hide: Look = { tile: TILE.hide, tint: g.belt, grain: 4, bright: 1.2 };
    const put = (c: Cast, n: number) => { const o = c.build(this.mat, n); o.frustumCulled = false; o.castShadow = false; this.scene.add(o); for (let i = 0; i < n; i++) o.setMatrixAt(i, GONE); return o; };
    let c = new Cast();
    c.shape('wr.sleeve', [0, 0, 0], cloth); c.shape('wr.cuff', [0, 0, 0], trim);
    this.sleeves = put(c, 4);
    c = new Cast();
    c.shape('wr.upper', [0, 0, 0], g.shoulders === 'cowl' ? cloth : lining);
    this.arms = put(c, 2);
    c = new Cast();
    c.shape('wr.robe', [0, 0, 0], cloth); c.shape('wr.stole', [0, 0, 0], trim); c.shape('wr.belt', [0, 0, 0], hide);
    if (g.shoulders === 'cowl' || g.shoulders === 'shards') c.shape('wr.cowl', [0, 0, 0], g.shoulders === 'cowl' ? over : cloth);
    if (g.shoulders === 'cowl' || g.shoulders === 'shards') c.shape('wr.cowltrim', [0, 0, 0], trim);
    if (g.shoulders === 'shards') c.shape('wr.shards', [0, 0, 0], { tile: TILE.ice, tint: g.over, grain: 6, glow: 0.45 });
    if (g.shoulders === 'plates') { c.shape('wr.plates', [0, 0, 0], g.metal ? { tile: TILE.steel, tint: g.over, grain: 3 } : { tile: TILE.crag, tint: g.over, grain: 2.5, bright: 1.2 }); c.shape('wr.platetrim', [0, 0, 0], metal); }
    if (g.shoulders === 'feathers') { c.shape('wr.feathers', [0, 0, 0], { ...over, grain: 6 }); c.shape('wr.plume', [0, 0, 0], metal); }
    this.body = put(c, 1);
    c = new Cast();
    const low: [number, number, number] = [0, -1.5, 0];
    c.shape('wr.hood', low, cloth); c.shape('wr.rim', low, trim); c.shape('wr.shade', low, { tile: TILE.cloth, tint: '#050507', grain: 3 }); c.shape('wr.eyes', low, { tile: TILE.plaster, tint: g.eyes, grain: 3, glow: 1.6 });
    this.head = put(c, 1);
    this.head.castShadow = this.body.castShadow = true;
  }

  /** `trim`: how wide it hangs. The player's own are cut closer, or they would hide the hand from behind. */
  private sleeve(i: number, wrist: THREE.Vector3, hand: THREE.Matrix4, elbow: THREE.Vector3, side: number, k: number, trim = 1) {
    // the forearm runs the way the hand says and the way the elbow says
    const z = this.b.setFromMatrixColumn(hand, 2).normalize(), to = this.c.copy(elbow).sub(wrist).normalize();
    z.multiplyScalar(0.7).add(to).normalize();
    if (z.dot(to) < 0.5) z.copy(to);
    // cloth hangs down, whichever way the hand is turned (unless the arm points straight up or down)
    const up = Math.abs(z.y) > 0.93 ? this.a.setFromMatrixColumn(hand, 1) : UP;
    along(this.m, wrist, z, up, k);
    this.m.multiply(this.n.makeScale(trim, trim, 1).setPosition(0, 0, trim < 1 ? HEM[side] : 0.09));
    this.sleeves!.setMatrixAt(i, this.m);
  }

  /** On the player's own arms. `eye`: the camera, wherever it is. */
  update(dt: number, eye: THREE.Object3D, big: number, show: boolean) {
    this.t += dt;
    if (!this.sleeves) return;
    let any = false;
    const f = eye.getWorldDirection(new THREE.Vector3()).setY(0), head = eye.getWorldPosition(new THREE.Vector3());
    if (f.lengthSq() < 0.05) f.set(0, 0, -1);
    f.normalize();
    this.hands.forEach((h, i) => {
      if (!show || !h.glove.visible) { this.sleeves!.setMatrixAt(i, GONE); return; }
      any = true;
      const right = new THREE.Vector3(-f.z, 0, f.x).multiplyScalar(i ? 1 : -1), shoulder = head.clone().addScaledVector(right, 0.19 * big).addScaledVector(f, -0.06 * big); shoulder.y -= 0.25 * big;
      this.sleeve(i, h.at[0], h.wrist, elbowOf(shoulder, h.at[0], right, big, this.elbow), i, big, 0.76);
    });
    this.sleeves.visible = any || this.body!.visible;
    this.sleeves.instanceMatrix.needsUpdate = true;
  }

  /** The figure in the tower, standing at `spot` (facing its +z). Null when it is out of sight. */
  mirror(dt: number, spot: THREE.Matrix4 | null, eye: THREE.Object3D, floor: number) {
    if (!this.body) return;
    const on = !!spot;
    this.body.visible = this.head!.visible = this.arms!.visible = on;
    if (!spot) { this.fresh = true; for (const h of this.double) h.show(false); this.sleeves!.setMatrixAt(2, GONE); this.sleeves!.setMatrixAt(3, GONE); return; }
    const f = eye.getWorldDirection(new THREE.Vector3()), u = new THREE.Vector3(0, 1, 0).applyQuaternion(eye.getWorldQuaternion(new THREE.Quaternion())), head = eye.getWorldPosition(new THREE.Vector3());
    const want = Math.abs(f.y) > 0.95 ? this.yaw : Math.atan2(f.x, f.z), k = this.fresh ? 1 : Math.min(1, dt * 1.4), turn = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
    this.fresh = false;
    this.yaw += turn * (Math.abs(turn) > 1.2 ? Math.min(1, k * 3) : k);
    this.at.lerp(this.a.set(head.x, floor, head.z), Math.min(1, k * 2));
    this.tall += (THREE.MathUtils.clamp((head.y - floor) / 1.66, 0.62, 1.15) - this.tall) * k;
    const size = this.tall;
    // from the player's own ground to the figure's, turned inside out as in a mirror
    const across = new THREE.Matrix4().makeRotationY(this.yaw).setPosition(this.at).invert().premultiply(new THREE.Matrix4().makeScale(-1, 1, 1)).premultiply(spot);
    const base = new THREE.Vector3().setFromMatrixPosition(spot), lean = head.clone().applyMatrix4(across).sub(base); lean.y -= 1.64 * size;
    lean.clampLength(0, 0.3);
    // --- the robe leans with the player, from the feet
    const tilt = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(lean.x * 0.8, 1.6, lean.z * 0.8).normalize()), q = new THREE.Quaternion().setFromRotationMatrix(spot), sway = 0.006 * Math.sin(this.t * 1.3);
    q.premultiply(tilt);
    const bodyM = new THREE.Matrix4().compose(base.clone().setY(base.y + Math.min(0, lean.y) * 0.4), q, new THREE.Vector3(size, size * (1 + sway * 0.5), size));
    this.body.setMatrixAt(0, bodyM); this.body.instanceMatrix.needsUpdate = true;
    // --- its hood turns with the player's head, though not all the way round
    const face = f.clone().transformDirection(across), top = u.clone().transformDirection(across), front = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    if (face.dot(front) < 0.2) face.addScaledVector(front, 0.2 - face.dot(front) + 0.3).normalize();
    along(this.m, new THREE.Vector3(0, 1.5, 0).applyMatrix4(bodyM), face, top, size);
    this.head!.setMatrixAt(0, this.m); this.head!.instanceMatrix.needsUpdate = true;
    // --- and its left hand does what the player's right hand does
    this.double.forEach((h, i) => {
      const from = this.hands[1 - i], side = i ? -1 : 1, outward = new THREE.Vector3(side, 0, 0).applyQuaternion(q), shoulder = new THREE.Vector3(side * 0.185, 1.385, 0).applyMatrix4(bodyM);
      if (from.glove.visible) {
        for (let j = 0; j < h.at.length; j++) { h.at[j].copy(from.at[j]).applyMatrix4(across); h.back[j].copy(from.back[j]).transformDirection(across); }
        h.wrist.copy(across).multiply(from.wrist).multiply(this.n.makeScale(-1, 1, 1));
        // no arm is longer than it is
        const far = this.a.copy(h.at[0]).sub(shoulder), over = far.length() - (UPPER + FORE) * size * 1.02;
        if (over > 0) { far.setLength(over); for (const p of h.at) p.sub(far); }
      } else {
        // nobody's hands to copy: they hang, a little open
        curled([0.35, 0.3, 0.36, 0.42, 0.48], h.left, h.at, h.back);
        const down = new THREE.Vector3(side * 0.1, 0.995, -0.12).applyQuaternion(q);
        along(h.wrist, new THREE.Vector3(side * 0.3, 0.885 + sway, 0.08).applyMatrix4(bodyM), down, outward.clone().addScaledVector(front, 0.35), size);
        for (let j = 0; j < h.at.length; j++) { h.at[j].applyMatrix4(h.wrist); h.back[j].transformDirection(h.wrist); }
      }
      h.show(true); h.settle();
      const elbow = elbowOf(shoulder, h.at[0], outward, size, this.elbow).clone();
      this.sleeve(2 + i, h.at[0], h.wrist, elbow, 1, size);
      along(this.m, shoulder, this.a.copy(elbow).sub(shoulder), Math.abs(this.a.y) > 0.9 * this.a.length() ? front : UP, size);
      this.arms!.setMatrixAt(i, this.m);
    });
    this.arms!.instanceMatrix.needsUpdate = this.sleeves!.instanceMatrix.needsUpdate = true;
    this.sleeves!.visible = true;
  }
}
