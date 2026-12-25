import * as THREE from 'three';
import { TILE, sculptMaterial } from './atlas';
import { BACK, JOINTS, NEXT, REST, THICK } from './hand';
import { shapeBox, shapeGeometry } from './shapes';
import type { Glyph } from './abilities';

/**
 * What the player wears: leather gloves that follow every finger, and over them
 * a pair of gauntlets that belong to the power in hand. When that changes, the
 * plates fold into the glove and others unfold in their place.
 *
 * Hands come from the headset's tracking, joint by joint. With controllers there
 * is nothing to track, so the fingers are laid round the grip and close with it.
 */
export type GearKind = 'fire' | 'water' | 'earth' | 'air' | 'arcane';
export const KIND_OF: Record<Glyph, GearKind> = { fire: 'fire', meteor: 'fire', water: 'water', ice: 'water', earth: 'earth', air: 'air', force: 'air', grasp: 'arcane', cut: 'arcane', storm: 'arcane', beam: 'arcane', void: 'arcane', time: 'arcane', mend: 'arcane' };

/** Colours of a set: the metal, what its edges are trimmed with, and the leather under it. */
export interface Finish { tile: number; tint: string; rim: string; leather: string; grain?: number }
export const FINISH: Record<GearKind, Finish> = {
  fire: { tile: TILE.steel, tint: '#54383a', rim: '#ffb63c', leather: '#6b3a2c' },
  water: { tile: TILE.steel, tint: '#2c98a4', rim: '#e4fbf2', leather: '#2c5a68' },
  earth: { tile: TILE.crag, tint: '#c4b496', rim: '#e2a548', leather: '#6e5236', grain: 9 },
  air: { tile: TILE.steel, tint: '#efe8d8', rim: '#ffd066', leather: '#8a7a66' },
  arcane: { tile: TILE.steel, tint: '#34327a', rim: '#e2d6ff', leather: '#3a3058' },
};
/** Where the gem sits on the back of the hand, in the sculpture's own measure. */
const GEM: Record<GearKind, [number, number]> = { fire: [0.34, -0.36], water: [0.34, -0.32], earth: [0.38, -0.36], air: [0.35, -0.15], arcane: [0.365, -0.42] };

const K = 0.1; // the sculptures are ten times life size
const N = JOINTS.length;
const V = (p: readonly number[]) => new THREE.Vector3(p[0], p[1], p[2]);
const HAND = V(REST[11]).length(); // wrist to middle knuckle
const LENGTH = REST.map((p, i) => (NEXT[i] < 0 ? V(p).distanceTo(V(REST[i - 1])) : V(p).distanceTo(V(REST[NEXT[i]]))));

/** The frame of a bone: it runs toward -z, and the back of the hand is toward +y. */
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
function frame(m: THREE.Matrix4, at: THREE.Vector3, along: THREE.Vector3, back: THREE.Vector3, w: number, l: number) {
  Z.copy(along).negate().normalize();
  X.crossVectors(back, Z).normalize();
  Y.crossVectors(Z, X);
  return m.makeBasis(X.multiplyScalar(w), Y.multiplyScalar(w), Z.multiplyScalar(l)).setPosition(at);
}
/** The hand as it was sculpted, bone by bone. */
const REST_FRAMES = REST.map((p, i) => {
  if (i === 0) return new THREE.Matrix4();
  const j = NEXT[i] < 0 ? i - 1 : i;
  return frame(new THREE.Matrix4(), V(p), V(REST[NEXT[j]]).sub(V(REST[j])), V(BACK[i]), 1, 1);
});

interface Look { tile: number; grain: number; heat?: number; /** It takes the colours of the set. */ metal?: boolean }
/** Gathers sculpted pieces, and says which bone each one is worn on. */
class Outfit {
  private a: Record<string, number[]> = { position: [], normal: [], aWear: [], aTile: [], aUvOff: [], aFold: [], skinIndex: [], skinWeight: [] };
  private index: number[] = [];
  private count = 0;
  /** `bones`: which ones move it, and how much each. `late`: when it unfolds, 0 first and 1 last (or -1 for what is always there). */
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, look: Look, bones: [number, number][] | ((p: THREE.Vector3) => [number, number][]), fold: ((p: THREE.Vector3) => THREE.Vector3) | null, late = -1) {
    const P = g.attributes.position, Q = g.attributes.normal, W = g.attributes.aWear, I = g.index, n = P.count, p = new THREE.Vector3(), q = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m), skin = look.tile + 64 * Math.round(look.grain * 8), at = this.count * 0.137 % 1, A = this.a;
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(P, i).applyMatrix4(m); q.fromBufferAttribute(Q, i).applyMatrix3(nm).normalize();
      A.position.push(p.x, p.y, p.z); A.normal.push(q.x, q.y, q.z);
      A.aWear.push(W ? W.getX(i) : 1, W ? W.getY(i) : 0, W ? W.getZ(i) : 1);
      A.aTile.push(skin, at, look.metal ? -1 : 0); A.aUvOff.push(at * 0.7, 0, look.heat ?? 0);
      const f = fold ? fold(p) : p; A.aFold.push(f.x, f.y, f.z, late);
      const w = typeof bones === 'function' ? bones(p) : bones;
      for (let k = 0; k < 4; k++) { A.skinIndex.push(w[k]?.[0] ?? 0); A.skinWeight.push(w[k]?.[1] ?? 0); }
    }
    for (let i = 0; i < (I ? I.count : n); i++) this.index.push(this.count + (I ? I.getX(i) : i));
    this.count += n;
  }
  /** For the right hand, or its mirror image for the left. */
  build(left: boolean) {
    const g = new THREE.BufferGeometry(), index = this.index.slice();
    if (left) for (let i = 0; i < index.length; i += 3) { const t = index[i]; index[i] = index[i + 1]; index[i + 1] = t; }
    for (const [name, list] of Object.entries(this.a)) {
      const size = list.length / this.count, v = name === 'skinIndex' ? new Uint8Array(list) : new Float32Array(list);
      if (left && (name === 'position' || name === 'normal' || name === 'aFold')) for (let i = 0; i < v.length; i += size) v[i] *= -1;
      g.setAttribute(name, new THREE.BufferAttribute(v, size));
    }
    g.setIndex(index);
    return g;
  }
}
/** A sculpted shape, as big as it was sculpted. */
const local = (name: string) => { const b = shapeBox(name); return new THREE.Matrix4().makeTranslation(b.at).multiply(new THREE.Matrix4().makeScale(b.size.x, b.size.y, b.size.z)); };
const scaled = (x: number, y: number, z: number) => new THREE.Matrix4().makeScale(x, y, z);

const segment = new THREE.Vector3(), rel = new THREE.Vector3();
/** Which bones pull at a point of the glove: the nearest ones, blending where they meet. */
function pull(p: THREE.Vector3): [number, number][] {
  const near: [number, number][] = [];
  for (let i = 0; i < N; i++) {
    let d: number;
    if (i === 0) d = p.z > 0 ? Math.hypot(p.x, p.y) - 0.03 : p.length() - 0.026;
    else if (NEXT[i] < 0) continue;
    else {
      const a = V(REST[i]); segment.copy(V(REST[NEXT[i]])).sub(a);
      const k = THREE.MathUtils.clamp(rel.copy(p).sub(a).dot(segment) / segment.lengthSq(), 0, 1);
      d = rel.copy(p).sub(a).addScaledVector(segment, -k).length() - THREE.MathUtils.lerp(THICK[i], THICK[NEXT[i]], k);
      // past the end of a bone the next one has it
      if (k >= 1 || k <= 0) d += 0.0015;
    }
    near.push([i, d]);
  }
  near.sort((a, b) => a[1] - b[1]);
  const top = near.slice(0, 4), w = top.map(([, d]) => Math.exp(-(d - top[0][1]) / 0.0028)), sum = w.reduce((a, b) => a + b, 0);
  return top.map(([i], k) => [i, w[k] / sum]);
}

const cache = new Map<string, THREE.BufferGeometry>();
function gloveFor(left: boolean) {
  const key = `glove${left}`;
  let g = cache.get(key);
  if (!g) {
    const o = new Outfit();
    o.add(shapeGeometry('gr.glove'), scaled(K, K, K).multiply(local('gr.glove')), { tile: TILE.hide, grain: 16 }, pull, null);
    cache.set(key, (g = o.build(left)));
  }
  return g;
}
function platesFor(kind: GearKind, f: Finish, left: boolean) {
  const key = `${kind} ${f.tile} ${f.grain ?? 14} ${left}`;
  let g = cache.get(key);
  if (g) return g;
  const o = new Outfit(), look: Look = { tile: f.tile, grain: f.grain ?? 14, metal: true }, name = (part: string) => `gr.${kind}.${part}`;
  const worn = (i: number) => (_p: THREE.Vector3) => V(REST[i]);
  for (let i = 1; i < N; i++) {
    if (NEXT[i] < 0 || JOINTS[i].endsWith('metacarpal')) continue;
    const end = NEXT[NEXT[i]] < 0, step = JOINTS[i].includes('proximal') ? 0 : 1, w = THICK[i] * (end ? 1.07 / 0.096 : 1.07 / 0.112), part = end ? 'nail' : 'lame';
    o.add(shapeGeometry(name(part)), REST_FRAMES[i].clone().multiply(scaled(w, w, LENGTH[i] / (end ? 0.24 : 0.4))).multiply(local(name(part))), look, [[i, 1]], worn(i), end ? 1 : 0.7 + step * 0.15);
    if (JOINTS[i].includes('proximal')) {
      const s = K * (THICK[i] / 0.0128) * (i === 2 ? 0.86 : 1);
      o.add(shapeGeometry(name('knuckle')), REST_FRAMES[i].clone().multiply(scaled(s, s, s)).multiply(local(name('knuckle'))), look, [[i, 0.5], [i - 1, 0.5]], worn(i), 0.55);
    }
  }
  const big = scaled(K, K, K);
  o.add(shapeGeometry(name('back')), big.clone().multiply(local(name('back'))), look, [[10, 1]], (p) => new THREE.Vector3(p.x * 0.8, -0.005, p.z), 0.35);
  const [gy, gz] = GEM[kind], gem = new THREE.IcosahedronGeometry(0.112, 0);
  o.add(gem, big.clone().multiply(new THREE.Matrix4().makeTranslation(0, gy, gz)).multiply(scaled(1, 0.7, 1)), { tile: TILE.ice, grain: 6, heat: 1 }, [[10, 1]], () => new THREE.Vector3(0, 0, gz * K), 0.35);
  // the left wrist already has the ring on it, so there the cuff begins further up the arm
  o.add(shapeGeometry(name('cuff')), new THREE.Matrix4().makeTranslation(0, 0, left ? 0.088 : 0.004).multiply(scaled(K * (left ? 1.05 : 1), K * (left ? 1.05 : 1), K)).multiply(local(name('cuff'))), look, [[0, 1]], (p) => new THREE.Vector3(0, 0, p.z), 0);
  cache.set(key, (g = o.build(left)));
  return g;
}

/** Bends the fingers of the hand at rest: how far each is closed, thumb first, from 0 (straight) to 1 (a fist). */
export function curled(close: readonly number[], left: boolean, at: THREE.Vector3[], back: THREE.Vector3[]) {
  const q = new THREE.Quaternion(), turn = new THREE.Quaternion(), axis = new THREE.Vector3();
  for (let i = 0; i < N; i++) { at[i].copy(V(REST[i])); back[i].copy(V(BACK[i])); }
  for (let f = 0; f < 5; f++) {
    const start = f ? 1 + f * 5 : 2, k = close[f], bends = f ? [1.25, 1.62, 1.0] : [0.5, 0.95];
    q.identity();
    for (let j = 0; j < (f ? 3 : 2); j++) {
      const i = start + j, a = V(REST[i]), b = V(REST[i + 1]);
      // each joint bends about the line across the finger; the thumb also comes in over the palm
      axis.crossVectors(V(BACK[i]), a.clone().sub(b)).normalize();
      if (!f && j === 0) turn.setFromAxisAngle(new THREE.Vector3(0.25, 0.75, 1).normalize(), -0.75 * k); else turn.identity();
      q.multiply(turn).multiply(new THREE.Quaternion().setFromAxisAngle(axis, -bends[j] * k));
      at[i + 1].copy(b).sub(a).applyQuaternion(q).add(at[i]);
      back[i].applyQuaternion(q);
      if (j === (f ? 2 : 1)) back[i + 1].copy(back[i]);
    }
  }
  if (left) for (let i = 0; i < N; i++) { at[i].x *= -1; back[i].x *= -1; }
}

/** One gloved hand. */
export class Hand {
  readonly at = REST.map(() => new THREE.Vector3());
  readonly back = REST.map(() => new THREE.Vector3());
  readonly wrist = new THREE.Matrix4();
  readonly glove: THREE.SkinnedMesh;
  readonly plates: THREE.SkinnedMesh;
  private bones = REST.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; });
  private v = new THREE.Vector3();
  constructor(scene: THREE.Object3D, readonly left: boolean, leather: THREE.Material, metal: THREE.Material) {
    const inverse = REST_FRAMES.map((m) => { const r = m.clone(); if (left) { const s = new THREE.Matrix4().makeScale(-1, 1, 1); r.premultiply(s).multiply(s); } return r.invert(); });
    const skeleton = new THREE.Skeleton(this.bones, inverse);
    const make = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.SkinnedMesh(g, m);
      mesh.bindMode = 'detached'; mesh.bind(skeleton, new THREE.Matrix4());
      mesh.frustumCulled = false; mesh.visible = false; mesh.matrixAutoUpdate = false; mesh.receiveShadow = true;
      scene.add(mesh);
      return mesh;
    };
    this.glove = make(gloveFor(left), leather);
    this.plates = make(gloveFor(left), metal);
  }
  show(on: boolean, plates = true) { this.glove.visible = on; this.plates.visible = on && plates; }
  /** Puts every bone where `at` and `back` say (in the world), and the cuff where the wrist is. */
  settle() {
    const { at, back, bones, v } = this, s = at[0].distanceTo(at[11]) / HAND;
    X.setFromMatrixColumn(this.wrist, 0).normalize(); Y.setFromMatrixColumn(this.wrist, 1).normalize(); Z.setFromMatrixColumn(this.wrist, 2).normalize();
    bones[0].matrixWorld.makeBasis(X.multiplyScalar(s), Y.multiplyScalar(s), Z.multiplyScalar(s)).setPosition(at[0]);
    for (let i = 1; i < N; i++) {
      const j = NEXT[i] < 0 ? i - 1 : i;
      v.copy(at[NEXT[j]]).sub(at[j]);
      frame(bones[i].matrixWorld, at[i], v, back[i], s, THREE.MathUtils.clamp(v.length() / LENGTH[j], s * 0.7, s * 1.4));
    }
  }
}

/** One hand, as the headset (or a controller) has it. `joints`: tracked. `wrist`: held round a controller, how the forearm lies, and how closed each finger is. */
export interface Worn { joints?: Partial<Record<string, THREE.Object3D & { visible: boolean }>>; wrist?: THREE.Matrix4; arm?: THREE.Matrix4; close?: number[] }

/** How a hand lies, for whatever it might be holding. */
export interface HandPose {
  /** The middle of the palm, the way the palm faces, and the way the fingers point. */
  palm: THREE.Vector3; up: THREE.Vector3; along: THREE.Vector3;
  turn: THREE.Quaternion;
  /** How far the fingertips are from the wrist, in hand-lengths: 0.7 is a fist, 2 is an open hand. */
  open: number;
  /** A bare hand, not one round a controller. */
  bare: boolean;
}

export class Gear {
  readonly hands: [Hand, Hand];
  /** Another pair just like it, for whoever stands in the tower and does as you do. */
  readonly double: [Hand, Hand];
  private u = { uAccent: { value: new THREE.Color('#ff8a2a') }, uTint: { value: new THREE.Color() }, uTrim: { value: new THREE.Color() }, uPower: { value: 0.8 }, uOpen: { value: 1 } };
  private leather: THREE.MeshLambertMaterial;
  private kind: GearKind = 'arcane';
  private next: GearKind | null = 'fire';
  private accent = new THREE.Color('#ff8a2a');
  private hide = new THREE.Color('#5a4030');
  private open = 0;
  private heat = 0;
  private t = 0;
  private m = new THREE.Matrix4();
  /** Something has just unfolded: where from, for sparks and a sound. */
  onChange: (at: THREE.Vector3[], color: THREE.Color) => void = () => {};
  /** What a set is made of can be changed by what has been unlocked. */
  finish: (kind: GearKind) => { kind: GearKind; finish: Finish } = (kind) => ({ kind, finish: FINISH[kind] });

  constructor(scene: THREE.Object3D, atlas: THREE.DataArrayTexture) {
    this.leather = sculptMaterial(atlas, this.u);
    const metal = sculptMaterial(atlas, this.u);
    this.hands = [new Hand(scene, true, this.leather, metal), new Hand(scene, false, this.leather, metal)];
    this.double = [new Hand(scene, true, this.leather, metal), new Hand(scene, false, this.leather, metal)];
    this.dress();
  }
  private bare = [false, false];
  /** Where the hands are and how they lie, left and right (null: out of sight). */
  poses(): (HandPose | null)[] {
    return this.hands.map((h, i) => {
      if (!h.glove.visible) return null;
      const w = h.at[0], along = h.at[11].clone().sub(w), size = along.length() || 1, across = h.at[6].clone().sub(h.at[21]);
      const up = along.clone().cross(across).normalize();
      if (!h.left) up.negate();
      // (the backs of the fingers settle any doubt about which side is which)
      if (up.dot(h.back[11]) > 0) up.negate();
      return {
        palm: w.clone().add(h.at[11]).multiplyScalar(0.5).addScaledVector(up, size * 0.2), up, along: along.normalize(), turn: new THREE.Quaternion().setFromRotationMatrix(h.wrist),
        open: [9, 14, 19, 24].reduce((n, j) => n + h.at[j].distanceTo(w), 0) / 4 / size, bare: this.bare[i],
      };
    });
  }

  /** The power in hand. */
  choose(glyph: Glyph, color: THREE.Color) {
    this.accent.copy(color);
    const kind = KIND_OF[glyph];
    if (kind !== (this.next ?? this.kind)) this.next = kind;
  }
  /** Take what is worn from the cupboard again (its finish has changed). */
  refit() { this.next = this.next ?? this.kind; }
  private dress() {
    if (this.next) { this.kind = this.next; this.next = null; }
    const { kind, finish } = this.finish(this.kind);
    for (const h of [...this.hands, ...this.double]) h.plates.geometry = platesFor(kind, finish, h.left);
    this.hide.set(finish.leather); this.u.uTint.value.set(finish.tint); this.u.uTrim.value.set(finish.rim);
  }

  /** `cast`: how hard a power is being worked, 0 to 1. */
  update(dt: number, worn: (Worn | null)[], cast: number) {
    this.t += dt;
    if (this.next) { this.open -= dt * 5; if (this.open <= 0) { this.open = 0; this.dress(); const seen = this.hands.filter((h) => h.glove.visible).map((h) => h.at[11].clone()); if (seen.length) this.onChange(seen, this.accent); } }
    else this.open = Math.min(1, this.open + dt * 2.4);
    this.u.uOpen.value = this.open;
    this.heat += (cast - this.heat) * Math.min(1, dt * 9);
    this.u.uPower.value = 0.75 + 0.12 * Math.sin(this.t * 2.1) + this.heat * 0.9 + (1 - this.open) * 0.8;
    this.u.uAccent.value.lerp(this.accent, Math.min(1, dt * 8));
    this.leather.color.lerp(this.hide, Math.min(1, dt * 6));
    this.hands.forEach((h, i) => {
      const w = worn[i];
      let on = !!w;
      this.bare[i] = !!w?.joints;
      if (w?.joints) {
        for (let j = 0; j < N && on; j++) {
          const o = w.joints[JOINTS[j]];
          if (!o || (j === 0 && !o.visible)) { on = false; break; }
          o.updateWorldMatrix(true, false);
          h.at[j].setFromMatrixPosition(o.matrixWorld); h.back[j].setFromMatrixColumn(o.matrixWorld, 1);
          if (j === 0) h.wrist.copy(o.matrixWorld);
        }
      } else if (w?.wrist) {
        curled(w.close ?? [0, 0, 0, 0, 0], h.left, h.at, h.back);
        h.wrist.copy(w.arm ?? w.wrist);
        this.m.copy(w.wrist);
        for (let j = 0; j < N; j++) { h.at[j].applyMatrix4(this.m); h.back[j].transformDirection(this.m); }
      }
      h.show(on, this.open > 0.01);
      if (on) h.settle();
    });
  }
}
