import * as THREE from 'three';
import { Cast, type Look } from './cast';
import { sculptMaterial, TILE } from './atlas';

/**
 * How the people of the town look. Each part of a body, sculpted (see
 * `tools/people.ts`), is drawn once for everybody who has one, in that person's
 * colours, and hung where the person's joints are.
 */
export type Head = 'crop' | 'bun' | 'long' | 'straw' | 'cap' | 'kerchief';
export interface Outfit { cloth: string; trim: string; legs: string; boots: string; skin: string; hair: string; head: Head; hat: string; beard?: boolean; skirt?: boolean; apron?: string; scarf?: string }

/** A bearing: every angle a body has. Zero is standing at ease. Forward is down for the head and negative for arms and legs. */
export const AT_EASE = { bend: 0, tilt: 0, twist: 0, nod: 0, lean: 0, armL: 0, armR: 0, outL: 0.12, outR: 0.12, elbowL: -0.15, elbowR: -0.15, legL: 0, legR: 0, kneeL: 0, kneeR: 0, apart: 0, mouth: 0, eyes: 1 };
export type Bearing = typeof AT_EASE;
export const JOINTS = Object.keys(AT_EASE) as (keyof Bearing)[];

const HIP = 0.86, NECK = 0.508, SHOULDER = 0.455;
type Part = { name: string[]; tile: number; tint: string; bright?: number; glow?: number; grain?: number; of: (o: Outfit) => string | null; two?: boolean; shadow?: boolean };
const SKIN = { tile: TILE.skin, tint: '#dccabf', grain: 5 }, WOOL = { tile: TILE.linen, tint: '#ffffff', bright: 1.1, grain: 5 }, LEATHER = { tile: TILE.hide, tint: '#ffffff', bright: 1.7, grain: 2 }, LOCKS = { tile: TILE.thatch, tint: '#ffffff', bright: 2.4, grain: 5 };
const EYES = ['#5a3a20', '#4a6a7c', '#3c2616', '#5c6c3c', '#6e4c28'];
const topped = (o: Outfit) => o.head === 'straw' || o.head === 'cap' || o.head === 'kerchief';
const PARTS: Record<string, Part> = {
  tunic: { name: ['folk.tunic'], ...WOOL, of: (o) => o.cloth, shadow: true },
  belt: { name: ['folk.belt'], ...LEATHER, of: (o) => o.boots },
  skirt: { name: ['folk.skirt'], ...WOOL, of: (o) => (o.skirt ? o.trim : null), shadow: true },
  apron: { name: ['folk.apron'], ...WOOL, of: (o) => o.apron ?? null },
  scarf: { name: ['folk.scarf'], ...WOOL, of: (o) => o.scarf ?? null },
  arm: { name: ['folk.arm'], ...WOOL, of: (o) => o.cloth, two: true, shadow: true },
  fore: { name: ['folk.fore'], ...SKIN, of: (o) => o.skin, two: true },
  thigh: { name: ['folk.thigh'], ...WOOL, of: (o) => o.legs, two: true, shadow: true },
  boot: { name: ['folk.boot'], ...LEATHER, of: (o) => o.boots, two: true, shadow: true },
  head: { name: ['folk.head'], ...SKIN, of: (o) => o.skin },
  lips: { name: ['folk.lips'], ...SKIN, of: (o) => '#' + new THREE.Color(o.skin).lerp(new THREE.Color('#9c3a34'), 0.42).multiplyScalar(0.88).getHexString() },
  brows: { name: ['folk.brows'], ...LOCKS, bright: 1.5, of: (o) => o.hair },
  eyes: { name: ['folk.white'], tile: TILE.skin, tint: '#e9e4dc', grain: 4, of: () => '#ffffff' },
  iris: { name: ['folk.iris'], tile: TILE.skin, tint: '#ffffff', grain: 4, of: (o) => EYES[(o.hair.charCodeAt(2) + o.cloth.charCodeAt(3) + o.skin.charCodeAt(5)) % EYES.length] },
  mouth: { name: ['folk.mouth'], tile: TILE.skin, tint: '#4a1512', grain: 4, of: () => '#ffffff' },
  crop: { name: ['folk.crop'], ...LOCKS, of: (o) => (o.head === 'crop' ? o.hair : null), shadow: true },
  nape: { name: ['folk.nape'], ...LOCKS, of: (o) => (topped(o) ? o.hair : null) },
  bun: { name: ['folk.bun'], ...LOCKS, of: (o) => (o.head === 'bun' ? o.hair : null), shadow: true },
  long: { name: ['folk.long'], ...LOCKS, of: (o) => (o.head === 'long' ? o.hair : null), shadow: true },
  beard: { name: ['folk.beard'], ...LOCKS, of: (o) => (o.beard ? o.hair : null) },
  straw: { name: ['folk.straw'], tile: TILE.thatch, tint: '#ffffff', bright: 2.2, grain: 5, of: (o) => (o.head === 'straw' ? o.hat : null), shadow: true },
  band: { name: ['folk.band'], ...WOOL, of: (o) => (o.head === 'straw' ? o.cloth : null) },
  cap: { name: ['folk.cap'], ...WOOL, of: (o) => (o.head === 'cap' ? o.hat : null), shadow: true },
  kerchief: { name: ['folk.kerchief'], ...WOOL, of: (o) => (o.head === 'kerchief' ? o.hat : null), shadow: true },
};
const ON_HEAD = ['head', 'lips', 'brows', 'crop', 'nape', 'bun', 'long', 'beard', 'straw', 'band', 'cap', 'kerchief'];

export class Figures {
  private meshes: Record<string, THREE.InstancedMesh> = {};
  /** Which slot of a part belongs to whom (-1 for none). */
  private slots: Record<string, number[]> = {};
  private body = new THREE.Matrix4();
  private skull = new THREE.Matrix4();
  private m = new THREE.Matrix4();
  private n = new THREE.Matrix4();
  private e = new THREE.Euler();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private none = new THREE.Matrix4().makeScale(0, 0, 0);

  private young: boolean[];
  /** Where everybody's chest and hands were put last. */
  private chests: THREE.Matrix4[];
  private hands: THREE.Matrix4[];
  hand(i: number, side: number, out: THREE.Matrix4) { return out.copy(this.hands[i * 2 + side]); }
  torso(i: number, out: THREE.Matrix4) { return out.copy(this.chests[i]); }

  constructor(scene: THREE.Scene, atlas: THREE.DataArrayTexture, outfits: (Outfit & { size?: number })[]) {
    this.young = outfits.map((o) => (o.size ?? 1) < 0.8);
    this.chests = outfits.map(() => new THREE.Matrix4()); this.hands = outfits.flatMap(() => [new THREE.Matrix4(), new THREE.Matrix4()]);
    const mat = sculptMaterial(atlas); mat.vertexColors = true;
    const c = new THREE.Color();
    for (const [key, p] of Object.entries(PARTS)) {
      let n = 0;
      this.slots[key] = outfits.map((o) => (p.of(o) ? (n += p.two ? 2 : 1) - (p.two ? 2 : 1) : -1));
      if (!n) continue;
      const look: Look = { tile: p.tile, tint: p.tint, bright: p.bright, grain: p.grain, glow: p.glow }, cast = new Cast();
      for (const name of p.name) cast.shape(name, [0, 0, 0], look);
      if (key === 'iris') { cast.shape('folk.pupil', [0, 0, 0], { tile: TILE.skin, tint: '#0a0706', grain: 4 }); cast.shape('folk.glint', [0, 0, 0], { tile: TILE.glow, tint: '#ffffff', glow: 0.8 }); }
      const mesh = cast.build(mat, n);
      mesh.frustumCulled = mesh.visible = false; mesh.castShadow = !!p.shadow; mesh.receiveShadow = true;
      for (let i = 0; i < n; i++) mesh.setMatrixAt(i, this.none);
      outfits.forEach((o, i) => { const k = this.slots[key][i], tint = p.of(o); if (k >= 0) for (let j = 0; j < (p.two ? 2 : 1); j++) mesh.setColorAt(k + j, c.set(tint!)); });
      scene.add(mesh);
      this.meshes[key] = mesh;
    }
  }

  set visible(on: boolean) { for (const m of Object.values(this.meshes)) m.visible = on; }

  private put(key: string, i: number, m: THREE.Matrix4, side = 0) { const k = this.slots[key][i]; if (k >= 0) this.meshes[key].setMatrixAt(k + side, m); }
  /** A joint: where it is on what it hangs from, and how far it is turned. */
  private joint(out: THREE.Matrix4, on: THREE.Matrix4, x: number, y: number, z: number, a: number, b: number, c: number) {
    return out.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(a, b, c, 'YXZ')), this.s.setScalar(1)).premultiply(on);
  }

  hide(i: number) { for (const [key, p] of Object.entries(PARTS)) for (let j = 0; j < (p.two ? 2 : 1); j++) this.put(key, i, this.none, j); }

  /** `root`: where the feet are, which way they point, and how big this person is. */
  pose(i: number, root: THREE.Matrix4, b: Bearing) {
    const { body, skull, m, n } = this;
    this.joint(body, root, 0, HIP, 0, b.bend, 0, b.tilt); this.chests[i].copy(body);
    for (const k of ['tunic', 'belt', 'scarf']) this.put(k, i, body);
    this.joint(m, body, 0, 0, 0, (b.legL + b.legR) * 0.38, 0, 0);
    this.put('skirt', i, m); this.put('apron', i, body);
    this.joint(skull, body, 0, NECK, 0, b.nod, b.twist, b.lean).scale(this.s.setScalar(this.young[i] ? 1.42 : 1.18));
    for (const k of ON_HEAD) this.put(k, i, skull);
    m.makeScale(1, b.eyes, 1).setPosition(0, 0.194 * (1 - b.eyes), 0).premultiply(skull);
    this.put('eyes', i, m); this.put('iris', i, m);
    this.put('mouth', i, m.makeScale(b.mouth, b.mouth, Math.min(1, b.mouth * 3)).setPosition(0, 0.111 * (1 - b.mouth), 0).premultiply(skull));
    for (const s of [0, 1]) {
      const L = !s, side = L ? 1 : -1; // (they face +z, so their left is +x)
      this.joint(m, body, side * 0.183, SHOULDER, 0, L ? b.armL : b.armR, 0, side * (L ? b.outL : b.outR));
      this.put('arm', i, m, s);
      this.put('fore', i, this.joint(n, m, 0, -0.255, 0, L ? b.elbowL : b.elbowR, 0, 0), s); this.hands[i * 2 + s].copy(n);
      this.joint(m, root, side * 0.084, HIP - 0.03, 0, L ? b.legL : b.legR, 0, side * b.apart);
      this.put('thigh', i, m, s);
      this.put('boot', i, this.joint(n, m, 0, -0.4, 0, L ? b.kneeL : b.kneeR, 0, 0), s);
    }
  }
  done() { for (const m of Object.values(this.meshes)) m.instanceMatrix.needsUpdate = true; }
}
