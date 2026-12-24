import * as THREE from 'three';
import { airy } from './light';
import { shapeBox, shapeGeometry } from './shapes';
import type { Stage } from './stage';

/**
 * Everybody on the pavements who is only passing. There are always a good many
 * near the player: whoever has walked out of sight comes back round a corner.
 * They keep to the pavement round their own block, run from trouble, and come
 * down dizzy but whole when something throws them. All of them are drawn at
 * once, and the shader swings their arms and legs.
 */
type Part = [shape: string, limb: number, colour: number, both?: boolean];
const COAT = 0, LEGS = 1, SKIN = 2, HAIR = 3, SHOE = 4, BAG = 5;
const LIMBS: Part[] = [['ped.arm', 1, COAT, true], ['ped.hand', 1, SKIN, true], ['ped.leg', 3, LEGS, true], ['ped.shoe', 3, SHOE, true], ['ped.head', 0, SKIN]];
const KINDS: Part[][] = [
  [['ped.jacket', 0, COAT], ['ped.short', 0, HAIR], ...LIMBS], [['ped.coat', 0, COAT], ['ped.long', 0, HAIR], ['ped.bag', 1, BAG], ...LIMBS],
  [['ped.jacket', 0, COAT], ['ped.long', 0, HAIR], ...LIMBS], [['ped.coat', 0, COAT], ['ped.short', 0, HAIR], ['ped.bag', 1, BAG], ...LIMBS],
];
const COATS = ['#2c3440', '#5a4636', '#7a2f34', '#d8d2c4', '#34506e', '#3c3c3e', '#8a8f96', '#a87c3c', '#4c5e44', '#c46a4a', '#e6e2da', '#6a4a70', '#2a6a70'], TROUSERS = ['#23262c', '#33415a', '#4a4238', '#5e6066', '#1d1e22', '#7a6e5c'];
const SKINS = ['#f0c8a0', '#ecbf98', '#d8a070', '#a86a42', '#7a4a30', '#f4d4b4', '#c48a5a'], HAIRS = ['#1c1a1c', '#3a2a1c', '#7a4a20', '#c89040', '#5a2a18', '#9a948c', '#241a14'];

/** The pavements: the ring round each block, as [x0, x1, z0, z1]. */
const RINGS: [number, number, number, number][] = [[-25.6, 25.6, -25.6, 25.6]];
for (const s of [-1, 1]) for (const e of [-1, 1]) {
  const add = (x0: number, x1: number, z0: number, z1: number) => RINGS.push([Math.min(e * x0, e * x1), Math.max(e * x0, e * x1), Math.min(s * z0, s * z1), Math.max(s * z0, s * z1)]);
  add(9.7, 25.4, 40.8, 68.8); add(40.8, 68.8, 9.7, 25.4); add(41, 68.6, 41, 68.6); add(9.4, 25.4, 82.9, 98); add(82.9, 98, 9.4, 25.4); add(41, 68.6, 82.9, 98); add(82.9, 98, 41, 68.6);
}
type Mood = 'walk' | 'run' | 'fly' | 'down' | 'stand';
interface Walker { ring: number; s: number; way: 1 | -1; off: number; speed: number; mood: Mood; t: number; phase: number; stride: number; arms: number; yaw: number; size: number; pos: THREE.Vector3; vel: THREE.Vector3; spin: number; tip: number; mesh: number; slot: number }

const VERT = /* glsl */ `
  attribute vec3 aLimb; attribute vec3 iCoat; attribute vec3 iLegs; attribute vec3 iSkin; attribute vec3 iHair; attribute vec4 iMove;
  varying vec3 vPaint; varying float vShade;
  void turn(inout vec3 p, inout vec3 n, float y, float a) { float c = cos(a), s = sin(a); p.y -= y; p.yz = mat2(c, s, -s, c) * p.yz; p.y += y; n.yz = mat2(c, s, -s, c) * n.yz; }
  void walk(inout vec3 p, inout vec3 n) {
    float k = aLimb.x, side = k == 1.0 || k == 3.0 ? 1.0 : -1.0, sw = sin(iMove.x) * side, on = iMove.y;
    if (k > 2.5) { float knee = max(0.0, cos(iMove.x) * side) * on * 1.3; if (p.y < 0.5) turn(p, n, 0.5, knee); turn(p, n, 0.92, -sw * on); }
    else if (k > 0.5) { if (p.y < 1.12) turn(p, n, 1.12, -on * 0.7 - iMove.z * 0.35); turn(p, n, 1.39, mix(sw * on * 0.9, -2.75 + sw * 0.3, iMove.z)); }
    p.y += abs(cos(iMove.x)) * on * 0.045;
  }
`;

export class Crowd {
  private people: Walker[] = [];
  private meshes: THREE.InstancedMesh[] = [];
  private moves: THREE.InstancedBufferAttribute[] = [];
  private on = false;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private shout = 0;
  private next = 0;

  constructor(private stage: Stage, private count: number) {}

  private make() {
    if (this.meshes.length) return;
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = VERT + sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n vec3 wp = position; walk(wp, objectNormal);')
        .replace('#include <begin_vertex>', `vec3 transformed = wp; float hue = aLimb.y; vShade = aLimb.z;
          vPaint = hue < 0.5 ? iCoat : hue < 1.5 ? iLegs : hue < 2.5 ? iSkin : hue < 3.5 ? iHair : hue < 4.5 ? vec3(0.03) : iLegs * 0.6 + 0.02;`);
      sh.fragmentShader = 'varying vec3 vPaint; varying float vShade;\n' + sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb = vPaint * (0.45 + 0.6 * vShade);');
    };
    airy(mat, 'crowd');
    const each = Math.ceil(this.count / KINDS.length), c = new THREE.Color(), pick = (l: string[]) => c.set(l[Math.floor(Math.random() * l.length)]);
    KINDS.forEach((parts) => {
      const pos: number[] = [], nor: number[] = [], limb: number[] = [], idx: number[] = [], v = new THREE.Vector3();
      for (const [name, k, hue, both] of parts) for (const side of both ? [1, -1] : [1]) {
        const g = shapeGeometry(name), b = shapeBox(name), P = g.attributes.position, N = g.attributes.normal, W = g.attributes.aWear, o = pos.length / 3;
        for (let i = 0; i < P.count; i++) {
          v.fromBufferAttribute(P, i).multiply(b.size).add(b.at); pos.push(v.x * side, v.y, v.z);
          v.fromBufferAttribute(N, i).divide(b.size).normalize(); nor.push(v.x * side, v.y, v.z);
          limb.push(k ? k + (side > 0 ? 0 : 1) : 0, hue, W ? W.getX(i) : 1);
        }
        const I = g.index!; for (let i = 0; i < I.count; i += 3) idx.push(o + I.getX(i), o + I.getX(i + (side > 0 ? 1 : 2)), o + I.getX(i + (side > 0 ? 2 : 1)));
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aLimb', new THREE.Float32BufferAttribute(limb, 3)); g.setIndex(idx);
      const paint = (key: string, list: string[]) => { const a = new Float32Array(each * 3); for (let i = 0; i < each; i++) pick(list).toArray(a, i * 3); g.setAttribute(key, new THREE.InstancedBufferAttribute(a, 3)); };
      paint('iCoat', COATS); paint('iLegs', TROUSERS); paint('iSkin', SKINS); paint('iHair', HAIRS);
      const move = new THREE.InstancedBufferAttribute(new Float32Array(each * 4), 4); move.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iMove', move);
      const mesh = new THREE.InstancedMesh(g, mat, each);
      mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.stage.scene.add(mesh); this.meshes.push(mesh); this.moves.push(move);
    });
    for (let i = 0; i < each * KINDS.length; i++) this.people.push({ ring: 0, s: 0, way: 1, off: 0, speed: 1.3, mood: 'walk', t: 0, phase: Math.random() * 6, stride: 0, arms: 0, yaw: 0, size: 0.94 + Math.random() * 0.14, pos: new THREE.Vector3(), vel: new THREE.Vector3(), spin: 0, tip: 0, mesh: i % KINDS.length, slot: Math.floor(i / KINDS.length) });
  }

  start() { this.make(); this.on = true; for (const m of this.meshes) m.visible = true; for (const p of this.people) this.place(p, 0); }
  stop() { this.on = false; for (const m of this.meshes) m.visible = false; }

  /** A point on the pavement round a block, and which way it runs there. */
  private at(p: Walker, out: THREE.Vector3): number {
    const [x0, x1, z0, z1] = RINGS[p.ring], w = x1 - x0, d = z1 - z0, L = 2 * (w + d);
    let s = ((p.s % L) + L) % L; const o = p.off;
    if (s < w) { out.set(x0 + s, 0, z0 + o); return p.way > 0 ? Math.PI / 2 : -Math.PI / 2; }
    if ((s -= w) < d) { out.set(x1 - o, 0, z0 + s); return p.way > 0 ? 0 : Math.PI; }
    if ((s -= d) < w) { out.set(x1 - s, 0, z1 - o); return p.way > 0 ? -Math.PI / 2 : Math.PI / 2; }
    out.set(x0 + o, 0, z1 - (s - w)); return p.way > 0 ? Math.PI : 0;
  }
  /** Somewhere on a pavement not far off, but at least `least` metres away. */
  private place(p: Walker, least: number) {
    const f = this.stage.feet;
    for (let k = 0; k < 24; k++) {
      p.ring = Math.floor(Math.random() * RINGS.length); p.s = Math.random() * 200; p.way = Math.random() < 0.5 ? 1 : -1; p.off = (Math.random() - 0.5) * 1.5;
      p.yaw = this.at(p, p.pos);
      const d = Math.hypot(p.pos.x - f.x, p.pos.z - f.z);
      if (d >= least && d < 78) break;
    }
    p.mood = 'walk'; p.speed = 1.05 + Math.random() * 0.6; p.tip = 0; p.arms = 0; p.t = 0;
  }

  /** Something went off here. */
  bang(at: THREE.Vector3, r: number, loud: boolean) {
    if (!this.on) return;
    for (const p of this.people) {
      const d = Math.hypot(p.pos.x - at.x, p.pos.z - at.z);
      if (d > r + (loud ? 16 : 5) || p.mood === 'fly') continue;
      if (d < r * 0.7 && Math.abs(at.y - p.pos.y) < r + 2) { p.mood = 'fly'; p.vel.set(p.pos.x - at.x, 0, p.pos.z - at.z).setLength(4 + 4 * Math.random()).setY(6 + Math.random() * 4); p.spin = (Math.random() - 0.5) * 14; continue; }
      this.scare(p, at);
    }
  }
  private scare(p: Walker, from: THREE.Vector3) {
    if (p.mood === 'down') return;
    if (p.mood !== 'run') {
      // whichever way round the block leads away from it
      const here = p.pos.distanceTo(from), s = p.s; p.s += p.way * 2; this.at(p, this.v); p.s = s;
      if (this.v.distanceTo(from) < here) p.way = p.way > 0 ? -1 : 1;
      if (this.shout <= 0) { this.shout = 1.2 + Math.random(); this.stage.fx.sfx.at(p.pos).cry(p.size); }
    }
    p.mood = 'run'; p.t = 4 + Math.random() * 4;
  }

  update(dt: number, foes: { root: THREE.Vector3; alive: boolean }[], you: THREE.Vector3 | null) {
    if (!this.on) return;
    this.shout -= dt;
    const f = this.stage.feet;
    // a few of them every frame are asked whether anybody can still see them
    for (let k = 0; k < 3; k++) { const p = this.people[this.next++ % this.people.length]; if (Math.hypot(p.pos.x - f.x, p.pos.z - f.z) > 88) this.place(p, 46); }
    for (const p of this.people) {
      if (dt > 0) this.live(p, dt, foes, you);
      const move = this.moves[p.mesh].array as Float32Array, o = p.slot * 4;
      move[o] = p.phase; move[o + 1] = p.stride; move[o + 2] = p.arms;
      this.q.setFromEuler(this.e.set(p.tip, p.yaw, 0, 'YXZ'));
      // they turn over about their middle
      this.v.set(0, 0.9 * p.size, 0).applyQuaternion(this.q); this.v.set(p.pos.x - this.v.x, p.pos.y + 0.9 * p.size - this.v.y, p.pos.z - this.v.z);
      this.meshes[p.mesh].setMatrixAt(p.slot, this.m.compose(this.v, this.q, this.s.setScalar(p.size)));
    }
    this.meshes.forEach((m, i) => { m.instanceMatrix.needsUpdate = true; this.moves[i].needsUpdate = true; });
  }

  private live(p: Walker, dt: number, foes: { root: THREE.Vector3; alive: boolean }[], you: THREE.Vector3 | null) {
    const ease = Math.min(1, dt * 8), s = this.stage;
    if (p.mood === 'fly') {
      p.vel.y -= 14 * dt; p.pos.addScaledVector(p.vel, dt); p.tip += p.spin * dt; p.arms += (1 - p.arms) * ease;
      const y = s.ground(p.pos.x, p.pos.z);
      if (p.pos.y < y && p.vel.y < 0) { p.pos.y = y; p.mood = 'down'; p.t = 1.4 + Math.random(); p.tip = Math.sign(p.spin || 1) * 1.45; s.fx.dust(p.pos, 0.6); }
      return;
    }
    if (p.mood === 'down') {
      p.arms += (0 - p.arms) * ease; p.stride += (0 - p.stride) * ease; p.pos.y = s.ground(p.pos.x, p.pos.z) - 0.62 * Math.min(1, Math.abs(p.tip));
      if ((p.t -= dt) > 0) return;
      p.tip += (0 - p.tip) * ease;
      if (Math.abs(p.tip) < 0.08) { p.tip = 0; p.mood = 'run'; p.t = 5; }
      return;
    }
    for (const o of foes) if (o.alive && Math.hypot(o.root.x - p.pos.x, o.root.z - p.pos.z) < 19) this.scare(p, o.root);
    const run = p.mood === 'run', near = !run && you && Math.abs(you.y - p.pos.y) < 3 ? Math.hypot(you.x - p.pos.x, you.z - p.pos.z) : 99;
    if (run && (p.t -= dt) <= 0) p.mood = 'walk';
    // they make way for you, and stop for a moment to look
    if (p.mood === 'walk' && near < 2.2 && you) { p.mood = 'stand'; p.t = 1.5 + Math.random() * 2; }
    if (p.mood === 'stand') {
      p.stride += (0 - p.stride) * ease;
      if (you) p.yaw += wrap(Math.atan2(you.x - p.pos.x, you.z - p.pos.z) - p.yaw) * ease;
      if ((p.t -= dt) <= 0) { p.mood = 'walk'; p.t = 0; }
      return;
    }
    const v = run ? 4.4 * p.size : near < 3.5 ? p.speed * 0.8 : p.speed;
    p.s += p.way * v * dt;
    const yaw = this.at(p, this.v);
    // from wherever they are, back onto their way
    const dx = this.v.x - p.pos.x, dz = this.v.z - p.pos.z, gap = Math.hypot(dx, dz), most = v * dt * 1.8, k = gap > most ? most / gap : 1;
    p.pos.x += dx * k; p.pos.z += dz * k; p.pos.y = s.ground(p.pos.x, p.pos.z);
    p.yaw += wrap((gap > 1 ? Math.atan2(dx, dz) : yaw) - p.yaw) * ease;
    if (gap > 1.5) p.s -= p.way * v * dt;
    p.phase += (v * dt * 4.3) / p.size / (run ? 1.5 : 1);
    p.stride += ((run ? 1 : 0.5) - p.stride) * ease; p.arms += ((run ? 0.75 : 0) - p.arms) * ease;
  }
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
