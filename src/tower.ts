import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Stage } from './stage';
import type { Horde } from './enemies';
import type { RealmId } from './realm';
import { realm } from './realms';
import { TILE, sculptMaterial, pieceMaterial } from './atlas';
import { ROOFS, airy } from './light';
import { shapeBox, shapeGeometry } from './shapes';
import { TITLE, TEXT } from './glass';
import { FLAME } from './effects';

/**
 * Home: a round room at the top of a tower that stands on a needle of rock
 * above the lake. It is there on every map, outside the land that can be walked.
 *
 * In the middle is a table with the land itself on it, small; around it the
 * four worlds it can show. Whatever you have beaten hangs on the walls. The
 * balcony looks out over the real village, with things to aim at in the air
 * and a plank to jump from.
 */
export const TOWER_Y = 33;
const X = -88, Z = 98, Y = TOWER_Y, FACE = Math.atan2(88, 98) * -1; // where it stands, and which way the balcony looks (over the village)
const BAY = Math.PI / 6, A = 6.27; // twelve walls, this far from the middle
const EDGE = 8.7; // how far out the balcony goes
const SPAN = 1.62; // and how far round to each side
const MAP_R = 0.92, LAND = 98, SMALL = MAP_R / LAND, TABLE_TOP = 0.9;
export const WORLDS: RealmId[] = ['emberfall', 'cinder', 'frost', 'isles'];

type V3 = [number, number, number];
interface Look { tile: number; tint?: string; grain?: number; glow?: number; ember?: string; heat?: number }

/** A ball of glass: clear in the middle, bright round the edge. */
const glassy = (color: string) => new THREE.ShaderMaterial({
  uniforms: { c: { value: new THREE.Color(color) }, k: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: 'varying vec3 n; varying vec3 v; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); v = -p.xyz; n = normalMatrix * normal; gl_Position = projectionMatrix * p; }',
  fragmentShader: 'uniform vec3 c; uniform float k; varying vec3 n; varying vec3 v; void main() { vec3 a = normalize(n), b = normalize(v); float e = 1.0 - max(dot(a, b), 0.0), s = pow(max(dot(a, normalize(b + vec3(-0.5, 0.9, 0.2))), 0.0), 90.0); gl_FragColor = vec4(c * (0.05 + e * e * e * 0.75) * k + s * 0.8, 1.0); }',
});

/** Many sculpted things made into one, so that all of them are drawn at once. */
class Cast {
  private parts: { g: THREE.BufferGeometry; m: THREE.Matrix4; look: Look }[] = [];
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, look: Look) { this.parts.push({ g, m, look }); }
  /** A sculpted shape, put where its joint is. */
  shape(name: string, at: V3, look: Look, turn = 0, by: number | V3 = 1, tilt: V3 = [0, 0, 0]) {
    const b = shapeBox(name), k = typeof by === 'number' ? [by, by, by] : by;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt[0], turn + tilt[1], tilt[2], 'YXZ')), new THREE.Vector3(k[0], k[1], k[2]))
      .multiply(new THREE.Matrix4().makeTranslation(b.at)).multiply(new THREE.Matrix4().makeScale(b.size.x, b.size.y, b.size.z));
    this.add(shapeGeometry(name), m, look);
  }
  build(mat: THREE.Material) {
    let n = 0, k = 0;
    for (const p of this.parts) { n += p.g.attributes.position.count; k += p.g.index!.count; }
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), wear = new Float32Array(n * 3), tile = new Float32Array(n * 3), uv = new Float32Array(n * 3), col = new Float32Array(n * 3), index = new Uint32Array(k);
    const v = new THREE.Vector3(), nm = new THREE.Matrix3(), c = new THREE.Color();
    let o = 0, q = 0;
    for (const { g, m, look } of this.parts) {
      const P = g.attributes.position, N = g.attributes.normal, W = g.attributes.aWear, I = g.index!, ember = look.ember ? c.set(look.ember).getHex(THREE.LinearSRGBColorSpace) : 0;
      nm.getNormalMatrix(m); c.set(look.tint ?? '#ffffff');
      const skin = look.tile + 64 * Math.round((look.grain ?? 1) * 8), at = Math.random();
      for (let i = 0; i < P.count; i++) {
        const j = (o + i) * 3;
        v.fromBufferAttribute(P, i).applyMatrix4(m).toArray(pos, j);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(nor, j);
        if (W) { wear[j] = W.getX(i); wear[j + 1] = W.getY(i); wear[j + 2] = W.getZ(i); } else wear[j] = 1;
        tile[j] = skin; tile[j + 1] = at; tile[j + 2] = look.glow ?? 0;
        uv[j] = at * 0.7; uv[j + 1] = ember; uv[j + 2] = look.heat ?? 1;
        col[j] = c.r; col[j + 1] = c.g; col[j + 2] = c.b;
      }
      const flip = m.determinant() < 0;
      for (let i = 0; i < I.count; i += 3) { index[q++] = o + I.getX(i); index[q++] = o + I.getX(i + (flip ? 2 : 1)); index[q++] = o + I.getX(i + (flip ? 1 : 2)); }
      o += P.count;
    }
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries({ position: pos, normal: nor, aWear: wear, aTile: tile, aUvOff: uv, color: col })) g.setAttribute(name, new THREE.BufferAttribute(a, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.parts = [];
    const mesh = new THREE.InstancedMesh(g, mat, 1);
    mesh.setMatrixAt(0, new THREE.Matrix4());
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

/** A piece of a ring with a flat top: from r0 to r1, from angle a to b (0 is straight ahead), between two heights. */
function sector(r0: number, r1: number, a: number, b: number, y0: number, y1: number, n: number) {
  const s = new THREE.Shape(), P = (r: number, t: number): [number, number] => [Math.sin(t) * r, Math.cos(t) * r];
  s.moveTo(...P(r1, a));
  for (let i = 1; i <= n; i++) s.lineTo(...P(r1, a + ((b - a) * i) / n));
  if (r0 > 0) for (let i = n; i >= 0; i--) s.lineTo(...P(r0, a + ((b - a) * i) / n));
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 });
  g.rotateX(-Math.PI / 2).translate(0, y0, 0);
  return indexed(g);
}
const indexed = (g: THREE.BufferGeometry) => { if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i)); return g; };
/** Out from the middle in this direction (0 is straight ahead, to the right is more). */
const out = (r: number, t: number, y = 0): V3 => [Math.sin(t) * r, y, -Math.cos(t) * r];

/** What hangs in each place on the walls: who it was, where, and how big. */
interface Prize { kind: string; name: string; at: V3; turn: number; fit: number; plate: V3; lean?: number }
const wall = (bay: number, side = 0, r = A - 0.12): { at: V3; turn: number } => { const t = bay * BAY, [x, , z] = out(r, t); return { at: [x + Math.cos(t) * side, 1.13, z + Math.sin(t) * side], turn: -t }; };
const PRIZES: Prize[] = [
  ['colossus', 'The Colossus', 3, 0, 1.3], ['serpent', 'The Lake Serpent', 4, 0, 1.3], ['dragon', 'The Storm Dragon', 9, 0, 1.3], ['cinder', 'The Cinder King', 8, 0, 1.4],
  ['ashka', 'Ashka', 5, -0.79, 0.78], ['maren', 'Maren', 5, 0.79, 0.78], ['orrin', 'Orrin', 7, -0.79, 0.78], ['sael', 'Sael', 7, 0.79, 0.78],
].map(([kind, name, bay, side, fit]) => { const w = wall(bay as number, side as number), p = wall(bay as number, side as number, A - 0.5); return { kind: kind as string, name: name as string, ...w, fit: fit as number, plate: [p.at[0], 0.99, p.at[2]] as V3 }; });
PRIZES.push({ kind: 'rival', name: 'The Rival', ...wall(6, 0, A - 1.0), fit: 0.62, plate: [0, 1.95, A - 1.12], lean: -0.17 });
PRIZES[PRIZES.length - 1].at[1] = 2.72;

/** What has been won, and what the room should show of it. */
export interface Deeds { beaten: Record<string, string | null>; best: Record<string, number>; stars: (number | undefined)[]; medals: number[]; trials: string[]; chapters: string[] }

const GOLD = '#ffcf7a';
/** The models stand a little lower than they should, or the trees hide the streets. */
const TALL = 0.8;

export class Tower {
  /** Is the player here? */
  on = false;
  private group = new THREE.Group();
  private inside = new THREE.Group();
  private built = false;
  private t = 0;
  private hoops!: THREE.InstancedMesh;
  private stones: THREE.Mesh[] = [];
  private flames!: THREE.InstancedMesh;
  private wicks: { at: THREE.Vector3; k: number }[] = [];
  private worlds: { orb: THREE.Mesh; land: THREE.Mesh | null; small: THREE.Mesh | null; at: THREE.Vector3; swell: number }[] = [];
  private shown = 0; // which world lies on the table
  private rise = 1;
  private leaving = -1;
  private pin!: THREE.Group;
  private plate!: { mesh: THREE.Mesh; g: CanvasRenderingContext2D; tex: THREE.CanvasTexture; said: string };
  private plaques!: { g: CanvasRenderingContext2D; tex: THREE.CanvasTexture };
  private board!: { g: CanvasRenderingContext2D; tex: THREE.CanvasTexture };
  private prizes: { p: Prize; mesh: THREE.Mesh; mat: THREE.MeshLambertMaterial }[] = [];
  private hover: { what: 'world' | 'land'; i: number; at: THREE.Vector3 } | null = null;
  private touched = -1;
  private targets: { wait: number; board: ReturnType<Horde['spawn']> | null; path: number }[] = [];
  private sparkT = 0;
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private inv = new THREE.Matrix4();
  /** Somewhere on a map was picked to go to. */
  onTravel: (to: RealmId, x: number, z: number) => void = () => {};
  /** The player went over the edge. */
  onLeap: () => void = () => {};

  constructor(private stage: Stage, private horde: Horde, private atlas: THREE.DataArrayTexture) {
    this.sculpt = sculptMaterial(atlas); this.sculpt.vertexColors = true;
    this.group.position.set(X, Y, Z);
    this.group.rotation.y = FACE;
    this.group.updateMatrixWorld(true);
    this.inv.copy(this.group.matrixWorld).invert();
    this.group.add(this.inside);
    stage.scene.add(this.group);
    ROOFS.push({ x: X, z: Z, r: 6.1, y: Y + 8.6 });
    this.outside();
    this.solid();
  }

  /** From the tower's own measure to the world's. */
  world(p: V3, to = new THREE.Vector3()) { return to.set(...p).applyMatrix4(this.group.matrixWorld); }
  /** The village is out of sight (the real room), or it is not. */
  show(on: boolean) { this.group.visible = on; }
  /** Which map the table shows. */
  get pick() { return WORLDS[this.shown]; }

  // ---------------------------------------------------------------- building it

  private sculpt: THREE.MeshLambertMaterial;

  /** Rock, walls and roof, as they look from the village. */
  private outside() {
    const c = new Cast(), stone: Look = { tile: TILE.stone, tint: '#e6dccb' };
    c.shape('tw.needle', [0, -8.7, 0], { tile: TILE.crag, tint: '#b9b2ac', grain: 0.4 }, 0.6);
    for (let i = 0; i < 12; i++) for (const y of [-4.4, -8.8]) c.shape('tw.wall', out(A - 0.55, i * BAY, y), { ...stone, tint: y < -5 ? '#cfc6b8' : '#ddd3c2' }, -i * BAY + Math.PI, [0.93, 1, 1]);
    // the roof: slates in three skirts, with a gilded point
    for (const [r0, r1, y0, y1] of [[7.5, 4.6, 4.35, 7.6], [4.75, 2.3, 7.45, 11.2], [2.45, 0.05, 11.0, 16.4]]) { const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, 12, 1, true); g.rotateY(BAY / 2).translate(0, (y0 + y1) / 2, 0); c.add(indexed(g), new THREE.Matrix4(), { tile: TILE.roof, tint: '#5a78c0' }); }
    c.add(sector(6.3, 7.5, 0, Math.PI * 2, 4.3, 4.42, 24), new THREE.Matrix4(), { tile: TILE.beam, tint: '#8a6240' });
    c.shape('tw.newel', [0, 16, 0], { tile: TILE.steel, tint: '#e8b850' }, 0, 1.3);
    // the walls themselves: arches to the front, the rest closed
    const kind = ['arch', 'arch', 'wall', 'niche', 'niche', 'niches', 'hearth', 'niches', 'niche', 'niche', 'wall', 'arch'];
    kind.forEach((k, i) => c.shape(`tw.${k}`, out(A, i * BAY), stone, -i * BAY));
    // the balcony, on brackets
    c.add(sector(A - 0.2, EDGE, -SPAN / 1.5, SPAN / 1.5, -0.28, 0, 16), new THREE.Matrix4(), { tile: TILE.marble, tint: '#d8cdbc' });
    for (let i = -3; i <= 3; i++) c.shape('tw.corbel', out(A - 0.1, i * 0.34, -0.26), { ...stone, tint: '#cfc4b2' }, -i * 0.34 + Math.PI, 0.95);
    const arc = SPAN / 1.5 - 0.02, gap = 0.085, rail: Look = { tile: TILE.marble, tint: '#efe6d6' };
    for (const s of [-1, 1]) {
      c.add(sector(EDGE - 0.27, EDGE - 0.05, s < 0 ? -arc : gap, s < 0 ? -gap : arc, 0.84, 0.93, 10), new THREE.Matrix4(), rail);
      for (let a = gap + 0.055; a < arc - 0.03; a += 0.0415) c.shape('tw.baluster', out(EDGE - 0.16, s * a), rail, -s * a);
      for (const a of [gap, arc]) c.shape('tw.newel', out(EDGE - 0.16, s * a), rail, -s * a);
      c.add(sector(A, EDGE - 0.2, s * arc - 0.012, s * arc + 0.012, 0.84, 0.93, 1), new THREE.Matrix4(), rail);
      for (let r = A + 0.55; r < EDGE - 0.4; r += 0.36) c.shape('tw.baluster', out(r, s * arc), rail, -s * arc);
    }
    const plank = indexed(new THREE.BoxGeometry(0.8, 0.09, 2.3)); plank.translate(0, -0.045, -EDGE - 0.75);
    c.add(plank, new THREE.Matrix4(), { tile: TILE.planks, tint: '#c89a68' });
    this.group.add(c.build(this.sculpt));
  }

  /** What can be stood on and bumped into. It never changes, so it is simply always there. */
  private solid() {
    const w = this.stage.physics.world, q = new THREE.Quaternion();
    const put = (d: RAPIER.ColliderDesc, at: V3, turn = 0) => { const p = this.world(at); q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, FACE + turn); w.createCollider(d.setTranslation(p.x, p.y, p.z).setRotation(q)); };
    put(RAPIER.ColliderDesc.cylinder(4.5, 6.2), [0, -4.5, 0]);
    put(RAPIER.ColliderDesc.cylinder(0.14, EDGE), [0, -0.14, 0]);
    put(RAPIER.ColliderDesc.cuboid(0.4, 0.05, 1.15), [0, -0.05, -EDGE - 0.75]);
    put(RAPIER.ColliderDesc.cylinder(0.15, 7), [0, 6.6, 0]);
    put(RAPIER.ColliderDesc.cylinder(TABLE_TOP / 2, 1.2), [0, TABLE_TOP / 2, 0]);
    for (let i = 0; i < 12; i++) {
      const open = i < 2 || i === 11;
      if (!open) put(RAPIER.ColliderDesc.cuboid(1.68, 2.4, 0.3), out(A + (i === 6 ? -0.3 : 0), i * BAY, 2.4), -i * BAY);
      put(RAPIER.ColliderDesc.cylinder(2.4, 0.42), out(A - 0.05, (i + 0.5) * BAY, 2.4));
    }
    const arc = SPAN / 1.5;
    for (const s of [-1, 1]) {
      for (let a = 0.085 + 0.09; a < arc; a += 0.18) put(RAPIER.ColliderDesc.cuboid(0.8, 0.5, 0.12), out(EDGE - 0.1, s * a, 0.5), -s * a);
      put(RAPIER.ColliderDesc.cuboid(0.12, 0.5, 1.4), out(A + 1.3, s * arc, 0.5), -s * arc);
    }
  }

  private furnish() {
    this.built = true;
    const c = new Cast(), box: { at: V3; size: V3; turn: number; tile: number; tint: string; glow?: number }[] = [], inn = this.inside;
    const wood = '#8f6038', brass: Look = { tile: TILE.steel, tint: '#e8b048', grain: 2 }, wax: Look = { tile: TILE.plaster, tint: '#fff0d0', grain: 3 };
    const floor: Look = { tile: TILE.marble, tint: '#cbbda8' };
    c.add(sector(0, A + 0.3, 0, Math.PI * 2, -0.2, 0, 24), new THREE.Matrix4(), floor);
    for (const [r0, r1, t] of [[2.75, 2.95, '#5a6a94'], [5.1, 5.24, '#5a6a94'], [5.32, 5.38, '#c89a48']] as const) c.add(sector(r0, r1, 0, Math.PI * 2, -0.05, 0.006, 48), new THREE.Matrix4(), { tile: TILE.marble, tint: t });
    for (let i = 0; i < 12; i++) {
      const t = (i + 0.5) * BAY;
      c.shape('tw.pillar', out(A + 0.02, t), { tile: TILE.marble, tint: '#e9dfce' }, -t, [1, 1, 1]);
      c.shape('tw.rib', out(A - 0.25, t, 4.32), { tile: TILE.beam, tint: '#a87850', grain: 1.4 }, -t + Math.PI / 2 + Math.PI, [1.02, 1, 1]);
    }
    c.shape('tw.boss', [0, 7.93, 0], brass);
    c.shape('tw.table', [0, 0, 0], { tile: TILE.beam, tint: wood, grain: 1.5 });
    c.add(sector(0, 1.165, 0, Math.PI * 2, 0.86, 0.898, 48), new THREE.Matrix4(), { tile: TILE.hide, tint: '#2c4a5e', grain: 1.5 });
    c.add(sector(1.13, 1.17, 0, Math.PI * 2, 0.86, 0.903, 48), new THREE.Matrix4(), brass);
    // --- the hearth
    const [hx, , hz] = out(A - 0.42, Math.PI);
    c.shape('tw.logs', [hx, 0.14, hz], { tile: TILE.bark, tint: '#6a4a38', ember: '#ff7a2a', heat: 1 }, 0.1, 0.95);
    // --- books on one side
    const bt = 2 * BAY, face = (r: number, side: number, y: number): V3 => { const [x, , z] = out(r, bt); return [x + Math.cos(bt) * side, y, z + Math.sin(bt) * side]; };
    const shelf = (side: number, y: number, w: number, h: number, d: number, tint = wood) => box.push({ at: face(A - 0.24 - d / 2, side, y), size: [w, h, d], turn: -bt, tile: TILE.planks, tint });
    for (const s of [-1.24, 1.24]) shelf(s, 1.9, 0.08, 3.2, 0.36);
    shelf(0, 3.52, 2.62, 0.09, 0.42);
    let seed = 11; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const covers = ['#8a2f2c', '#2f5a86', '#3a6b4a', '#7a5a2c', '#5a3a78', '#a8804a', '#2c3a5a', '#94502c', '#4a7a80'];
    [0.42, 0.92, 1.42, 1.92, 2.42, 2.92].forEach((y, row) => {
      shelf(0, y - 0.03, 2.42, 0.05, 0.34);
      let u = -1.17;
      while (u < 1.12) {
        const kind = r();
        if (kind < 0.09 && u < 0.8) { // something else among the books
          const what = ['tw.flask', 'tw.vial', 'tw.urn', 'tw.scroll', 'tw.books'][Math.floor(r() * 5)], col = ['#7fd0ff', '#9fe39a', '#d08aff', '#ffb060'][Math.floor(r() * 4)];
          if (what === 'tw.flask' || what === 'tw.vial') for (const q of [0.09, 0.24]) c.shape(what, face(A - 0.4, u + q, y), { tile: TILE.ice, tint: col, glow: 0.35 }, r() * 6, 1.15);
          else c.shape(what, face(A - 0.4, u + 0.18, y), { tile: what === 'tw.urn' ? TILE.marble : TILE.cloth, tint: what === 'tw.scroll' ? '#e8d6ac' : what === 'tw.urn' ? '#8fb0c8' : covers[row] }, -bt + (what === 'tw.scroll' ? 1.2 : 0.3), what === 'tw.urn' ? 0.55 : 0.95);
          u += 0.38;
          continue;
        }
        const k = 0.75 + r() * 0.6, h = 0.8 + r() * 0.65, lean = r() < 0.08 ? 0.2 : 0;
        c.shape('tw.book', face(A - 0.4 - r() * 0.02, u + 0.027 * k, y), { tile: TILE.cloth, tint: covers[Math.floor(r() * covers.length)], grain: 3 }, -bt, [k, h, 1], [0, 0, lean]);
        u += 0.055 * k + (lean ? 0.06 : 0.002);
      }
    });
    // --- where the deeds are written
    const dt = -2 * BAY;
    for (const [side, y, w, h] of [[-1.28, 2.25, 0.1, 2.6], [1.28, 2.25, 0.1, 2.6], [0, 3.52, 2.66, 0.12], [0, 0.98, 2.66, 0.12]]) { const [x, , z] = out(A - 0.36, dt); box.push({ at: [x + Math.cos(dt) * side, y, z + Math.sin(dt) * side], size: [w, h, 0.09], turn: -dt, tile: TILE.beam, tint: '#a8743c' }); }
    this.board = this.paper(1024, 1024);
    const deeds = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5), airy(new THREE.MeshLambertMaterial({ map: this.board.tex }), 'deeds'));
    deeds.position.set(...out(A - 0.34, dt, 2.25)); deeds.rotation.y = -dt; deeds.receiveShadow = true; inn.add(deeds);
    // --- the reading corner, the balcony, odds and ends
    c.shape('tw.chair', out(4.35, Math.PI - 0.42), { tile: TILE.cloth, tint: '#7a2f38', grain: 1.6 }, Math.PI + 0.75 + 0.42, 1.02);
    c.shape('tw.cushion', out(4.27, Math.PI - 0.42, 0.62), { tile: TILE.cloth, tint: '#c8963c', grain: 2 }, Math.PI + 1.0, 0.72, [-1.1, 0, 0]);
    c.shape('tw.stand', out(4.75, Math.PI - 0.68), { tile: TILE.beam, tint: wood, grain: 2 }, 0, [1.5, 1.35, 1.5]);
    c.shape('tw.books', out(4.75, Math.PI - 0.68, 0.6), { tile: TILE.cloth, tint: '#3a5a8a', grain: 2 }, 0.6, 0.9);
    c.shape('tw.books', out(4.6, Math.PI + 0.62, 0), { tile: TILE.cloth, tint: '#7a5a2c', grain: 2 }, 1.9, 1.5);
    c.shape('tw.scroll', out(4.35, Math.PI + 0.55, 0), { tile: TILE.cloth, tint: '#e8d6ac', grain: 2 }, 0.8, 1.2);
    c.shape('tw.urn', out(5.5, 1.5 * BAY + 0.2), { tile: TILE.marble, tint: '#7f9fc0' }, 0.5, 1.25);
    c.shape('tw.urn', out(5.5, -1.5 * BAY - 0.2), { tile: TILE.marble, tint: '#c08a7a' }, 1.5, 1.25);
    c.shape('tw.scope', out(7.75, 0.62), brass, -0.42, 1);
    // --- light: a ring of candles overhead, and more about the room
    c.shape('tw.lamp', [0, 4.35, 0], { tile: TILE.steel, tint: '#6a5a48', grain: 2 }, 0.39, 1.55);
    box.push({ at: [0, 6.7, 0], size: [0.03, 2.2, 0.03], turn: 0, tile: TILE.metal, tint: '#6a5a48' });
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4 + 0.39; this.wicks.push({ at: new THREE.Vector3(Math.sin(a) * 1.61, 4.35 + 0.34, Math.cos(a) * 1.61), k: 2.1 }); }
    const candles = (at: V3, turn: number, k = 1) => {
      c.shape('tw.candles', at, wax, turn, k);
      for (const [x, y, z] of [[0, 0.233, 0.01], [0.075, 0.15, -0.01], [-0.07, 0.178, -0.03]]) this.wicks.push({ at: new THREE.Vector3(x, y, z).multiplyScalar(k).applyAxisAngle(THREE.Object3D.DEFAULT_UP, turn).add(this.w.set(...at)), k: k });
    };
    for (const s of [-0.95, 0.95]) candles([hx + s, 1.77, hz - 0.45], s, 1.15);
    candles(out(4.7, Math.PI - 0.72, 0.6), 2, 0.7);
    candles(out(5.45, 2.5 * BAY, 0), 1, 1.7); candles(out(5.45, -2.5 * BAY, 0), 3, 1.7); candles(out(5.4, 4.5 * BAY, 0), 1.4, 1.7); candles(out(5.4, -4.5 * BAY, 0), 2.2, 1.7);
    // --- the four worlds at the edge of the table
    WORLDS.forEach((id, i) => {
      const a = Math.PI + (i - 1.5) * 0.52, at: V3 = out(1.085, a, TABLE_TOP);
      c.shape('tw.cup', at, brass, a, 0.8);
      const glass = new THREE.Mesh(new THREE.SphereGeometry(0.095, 24, 16), glassy(realm(id).color));
      glass.position.set(at[0], at[1] + 0.215, at[2]);
      inn.add(glass);
      this.worlds.push({ orb: glass, land: null, small: null, at: glass.position.clone(), swell: 1 });
    });
    inn.add(c.build(this.sculpt));
    // --- boxes
    const g = new THREE.BoxGeometry(1, 1, 1), tile = new THREE.InstancedBufferAttribute(new Float32Array(box.length * 3), 3), off = new THREE.InstancedBufferAttribute(new Float32Array(box.length * 3), 3);
    g.setAttribute('aTile', tile); g.setAttribute('aUvOff', off);
    const boxes = new THREE.InstancedMesh(g, pieceMaterial(this.atlas), box.length), m = new THREE.Matrix4(), q = new THREE.Quaternion();
    box.forEach((b, i) => { boxes.setMatrixAt(i, m.compose(this.v.set(...b.at), q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, b.turn), this.w.set(...b.size))); boxes.setColorAt(i, new THREE.Color(b.tint)); tile.setXYZ(i, b.tile, 0, b.glow ?? 0); off.setXYZ(i, r(), r(), r()); });
    boxes.castShadow = boxes.receiveShadow = true;
    inn.add(boxes);
    // --- cloth and paint
    this.painted();
    // --- what turns over the table
    const hoop = shapeGeometry('tw.hoop').clone(), n = 4;
    hoop.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 === 0 ? TILE.steel + 64 * 16 : 0)), 3));
    hoop.setAttribute('aUvOff', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
    this.hoops = new THREE.InstancedMesh(hoop, sculptMaterial(this.atlas), n);
    for (let i = 0; i < n; i++) this.hoops.setColorAt(i, new THREE.Color('#e8b048'));
    this.hoops.frustumCulled = false; this.hoops.castShadow = true;
    inn.add(this.hoops);
    for (const col of ['#ff7a3a', '#4fb4ff', '#a8d070', '#e8f4ff', '#ffd070']) { const s = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(1.5), fog: false })); this.stones.push(s); inn.add(s); }
    // --- flames
    this.flames = new THREE.InstancedMesh(shapeGeometry('tw.flame'), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffc070').multiplyScalar(2.2), fog: false }), this.wicks.length);
    this.flames.frustumCulled = false;
    inn.add(this.flames);
    // --- where you point on the map
    this.pin = new THREE.Group();
    const lit = new THREE.MeshBasicMaterial({ color: new THREE.Color(GOLD).multiplyScalar(1.6), fog: false, transparent: true });
    const needle = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.075, 8).rotateX(Math.PI).translate(0, 0.0375, 0), lit), head = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8).translate(0, 0.085, 0), lit), halo = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.0035, 6, 32).rotateX(Math.PI / 2), lit);
    halo.name = 'halo'; this.pin.add(needle, head, halo); this.pin.visible = false;
    inn.add(this.pin);
    // --- the plate that says which map it is
    const card = this.paper(768, 144);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.15), new THREE.MeshBasicMaterial({ map: card.tex, transparent: true, fog: false }));
    mesh.position.set(...out(1.27, Math.PI, 0.79)); mesh.rotation.set(-0.5, 0, 0);
    inn.add(mesh);
    this.plate = { mesh, ...card, said: '' };
    for (const p of PRIZES) this.mount(p);
    this.targets = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ wait: 0.4 + i * 0.35, board: null, path: i }));
  }

  private paper(w: number, h: number) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d')!, tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return { g, tex };
  }

  /** The vault with its stars, the rug and the banners. */
  private painted() {
    const inn = this.inside;
    // --- the night sky, painted on the inside of the roof
    const { g, tex } = this.paper(1024, 1024);
    const sky = g.createLinearGradient(0, 1024, 0, 0); sky.addColorStop(0, '#31508e'); sky.addColorStop(0.35, '#1f3670'); sky.addColorStop(1, '#101a42');
    g.fillStyle = sky; g.fillRect(0, 0, 1024, 1024);
    let seed = 5; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const gold = '#f2c766', spark = (x: number, y: number, s: number, a = 1) => { g.globalAlpha = a; g.fillStyle = gold; g.beginPath(); for (let i = 0; i < 8; i++) { const q = i % 2 ? s * 0.28 : s, t = (i * Math.PI) / 4; g.lineTo(x + Math.sin(t) * q, y - Math.cos(t) * q * 1.3); } g.closePath(); g.fill(); g.globalAlpha = 1; };
    for (let i = 0; i < 260; i++) { g.fillStyle = r() < 0.6 ? '#f6dc9c' : '#cfe0ff'; g.globalAlpha = 0.35 + r() * 0.5; g.beginPath(); g.arc(r() * 1024, r() * 900, 0.8 + r() * 1.7, 0, 7); g.fill(); }
    g.globalAlpha = 1;
    for (let k = 0; k < 8; k++) { // figures made of stars
      const x0 = 64 + k * 128, y0 = 350 + (k % 2) * 200, pts: [number, number][] = [];
      for (let i = 0; i < 6; i++) pts.push([x0 + (r() - 0.5) * 96, y0 + (r() - 0.5) * 190]);
      g.strokeStyle = 'rgba(242,199,102,0.55)'; g.lineWidth = 1.6; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.stroke();
      pts.forEach((p, i) => spark(p[0], p[1], 6 + (i % 3) * 3));
    }
    for (let k = 0; k < 6; k++) { // the moon, waxing and waning, above the cornice
      const x = 85 + k * 171, y = 830; g.fillStyle = gold; g.beginPath(); g.arc(x, y, 27, 0, 7); g.fill(); g.fillStyle = '#2b4884'; g.beginPath(); g.arc(x + (k - 2.5) * 14, y, 27, 0, 7); g.fill(); g.strokeStyle = gold; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 27, 0, 7); g.stroke();
      spark(x + 85, y, 13);
    }
    g.fillStyle = gold; g.fillRect(0, 900, 1024, 5); g.fillRect(0, 760, 1024, 3);
    for (let x = 0; x < 1024; x += 32) { g.beginPath(); g.moveTo(x, 905); g.lineTo(x + 16, 935); g.lineTo(x + 32, 905); g.fill(); }
    tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(2, 1);
    const line = [[6.6, 4.3], [6.35, 4.9], [5.95, 5.45], [5.3, 6.15], [4.0, 7.0], [2.4, 7.62], [0.02, 8.05]].map(([x, y]) => new THREE.Vector2(x, y + 0.1));
    const vault = new THREE.Mesh(new THREE.LatheGeometry(line, 36), airy(new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: '#6a6a70', side: THREE.BackSide }), 'vault'));
    vault.receiveShadow = true; inn.add(vault);
    // --- the rug under the table
    const rug = this.paper(1024, 1024), h = rug.g;
    h.translate(512, 512);
    const disc = (q: number, col: string) => { h.fillStyle = col; h.beginPath(); h.arc(0, 0, q, 0, 7); h.fill(); };
    disc(512, '#b8883c'); disc(498, '#5c1f2c'); disc(440, '#c8963f'); disc(434, '#1f3158'); disc(300, '#c8963f'); disc(294, '#6a2431'); disc(170, '#c8963f'); disc(164, '#1f3158');
    h.fillStyle = '#e0b45c';
    for (let i = 0; i < 48; i++) { h.save(); h.rotate((i * Math.PI) / 24); h.beginPath(); h.moveTo(0, -488); h.lineTo(13, -468); h.lineTo(0, -448); h.lineTo(-13, -468); h.fill(); h.restore(); }
    for (let i = 0; i < 12; i++) {
      h.save(); h.rotate((i * Math.PI) / 6);
      h.fillStyle = i % 3 ? '#8fb0d8' : '#e0b45c'; h.beginPath(); h.moveTo(0, -425); h.bezierCurveTo(46, -385, 34, -345, 0, -310); h.bezierCurveTo(-34, -345, -46, -385, 0, -425); h.fill();
      h.fillStyle = '#1f3158'; h.beginPath(); h.arc(0, -372, 9, 0, 7); h.fill();
      h.strokeStyle = '#e0b45c'; h.lineWidth = 4; h.beginPath(); h.moveTo(-60, -315); h.quadraticCurveTo(-95, -370, -100, -428); h.moveTo(60, -315); h.quadraticCurveTo(95, -370, 100, -428); h.stroke();
      h.fillStyle = '#d88a5a'; h.beginPath(); h.moveTo(0, -286); h.lineTo(18, -232); h.lineTo(0, -180); h.lineTo(-18, -232); h.fill();
      h.restore();
    }
    // cloth is never quite even
    for (let i = 0; i < 5200; i++) { h.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(255,240,210,0.07)'; const a = r() * 7, q = Math.sqrt(r()) * 510; h.fillRect(Math.cos(a) * q, Math.sin(a) * q, 7, 2); }
    const mat = new THREE.Mesh(new THREE.CircleGeometry(2.62, 64).rotateX(-Math.PI / 2), airy(new THREE.MeshLambertMaterial({ map: rug.tex }), 'rug'));
    mat.position.y = 0.016; mat.receiveShadow = true; inn.add(mat);
    // --- a banner for each element
    const cloth = this.paper(1024, 512), b = cloth.g;
    ([['#a3341f', '#ffd08a', 'fire'], ['#1f4f8c', '#a8dcff', 'water'], ['#4a6a2c', '#e0e0a0', 'earth'], ['#6a7f98', '#ffffff', 'air']] as const).forEach(([ground, ink, what], i) => {
      b.save(); b.translate(i * 256, 0);
      b.fillStyle = ground; b.fillRect(0, 0, 256, 512); b.strokeStyle = '#d8a850'; b.lineWidth = 10; b.strokeRect(14, -20, 228, 508); b.lineWidth = 3; b.strokeRect(28, -20, 200, 494);
      b.translate(128, 200); b.strokeStyle = b.fillStyle = ink; b.lineWidth = 11; b.lineCap = 'round'; b.lineJoin = 'round';
      b.beginPath(); b.arc(0, 0, 76, 0, 7); b.lineWidth = 5; b.stroke(); b.lineWidth = 11;
      if (what === 'fire') { b.beginPath(); b.moveTo(0, -56); b.bezierCurveTo(50, -8, 36, 46, 0, 48); b.bezierCurveTo(-42, 46, -40, 6, -18, -14); b.bezierCurveTo(-16, 4, -6, 6, 0, -56); b.fill(); }
      if (what === 'water') for (const y of [-26, 2, 30]) { b.beginPath(); b.moveTo(-46, y); b.bezierCurveTo(-24, y - 26, -20, y + 22, 2, y); b.bezierCurveTo(20, y - 22, 26, y + 18, 46, y - 6); b.stroke(); }
      if (what === 'earth') { b.beginPath(); b.moveTo(-50, 34); b.lineTo(-12, -40); b.lineTo(10, -4); b.lineTo(22, -22); b.lineTo(50, 34); b.closePath(); b.stroke(); }
      if (what === 'air') { for (const [y, q] of [[-16, 18], [12, 14]]) { b.beginPath(); b.moveTo(-48, y); b.lineTo(16, y); b.arc(16, y - q, q, Math.PI / 2, -Math.PI * 0.75, true); b.stroke(); } b.beginPath(); b.moveTo(-30, 38); b.lineTo(34, 38); b.stroke(); }
      b.setTransform(1, 0, 0, 1, i * 256, 0); b.fillStyle = '#d8a850'; for (let k = 0; k < 8; k++) b.fillRect(8 + k * 32, 486, 16, 26);
      b.restore();
    });
    for (let i = 0; i < 9000; i++) { b.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,240,210,0.05)'; b.fillRect(r() * 1024, r() * 512, 2, 9); }
    const flag = airy(new THREE.MeshLambertMaterial({ map: cloth.tex, side: THREE.DoubleSide }), 'banner');
    [3.5, 4.5, -4.5, -3.5].forEach((bay, i) => {
      const s = new THREE.PlaneGeometry(0.62, 1.7, 8, 6), P = s.attributes.position, U = s.attributes.uv;
      for (let k = 0; k < P.count; k++) { const x = P.getX(k), y = P.getY(k); P.setZ(k, Math.sin(x * 11 + 1) * 0.022 * (0.9 - y) + 0.02); U.setX(k, (i + U.getX(k)) / 4); }
      s.computeVertexNormals();
      const f = new THREE.Mesh(s, flag); f.position.set(...out(A - 0.42, bay * BAY, 2.75)); f.rotation.y = -bay * BAY; f.castShadow = f.receiveShadow = true;
      inn.add(f);
    });
    // --- names under the trophies
    this.plaques = this.paper(1024, 640);
    const brass = airy(new THREE.MeshLambertMaterial({ map: this.plaques.tex }), 'plaque');
    PRIZES.forEach((p, i) => {
      const s = new THREE.PlaneGeometry(p.fit > 1 ? 1.0 : 0.72, p.fit > 1 ? 0.2 : 0.144), U = s.attributes.uv, u0 = (i % 2) * 0.5, v0 = 1 - Math.floor(i / 2) * 0.16;
      for (let k = 0; k < 4; k++) U.setXY(k, u0 + U.getX(k) * 0.5, v0 - (1 - U.getY(k)) * 0.16);
      const m = new THREE.Mesh(s, brass); m.position.set(...p.plate); m.rotation.y = p.turn; m.rotation.x = 0; inn.add(m);
    });
  }

  /** The head of whoever it was, on its stand. */
  private mount(p: Prize) {
    const e = this.horde.spawn(p.kind as Parameters<Horde['spawn']>[0], X, Z), c = new Cast(), box = new THREE.Box3(), one = new THREE.Box3(), size = new THREE.Vector3();
    e.sit();
    const want = (d: { swing: string; bone?: number }) => (d.bone === undefined ? d.swing === 'head' : p.kind === 'serpent' ? d.bone === 21 || d.bone === 22 : d.bone === 5 || d.bone === 6);
    const parts = e.parts.filter((q) => want(q.def)), m = new THREE.Matrix4(), unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    // turned back to face straight out, whichever way it was looking
    const back = parts.find((q) => /head$/.test(q.def.shape ?? ''))!.piece.quat.clone().invert();
    const turn = new THREE.Matrix4().makeRotationFromQuaternion(back);
    const at = parts.map(({ piece }) => m.compose(piece.pos, piece.quat, piece.size).premultiply(turn).clone());
    for (const a of at) box.union(one.copy(unit).applyMatrix4(a));
    box.getSize(size);
    const k = p.fit / Math.max(size.x, size.y * 0.75, size.z * 0.7), mid = box.getCenter(new THREE.Vector3());
    const stand = p.kind === 'rival' ? 0 : p.fit > 1 ? 0.12 : 0.2;
    const set = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-mid.x, p.kind === 'rival' ? -mid.y : -box.min.y, -mid.z));
    parts.forEach(({ piece }, i) => c.add(shapeGeometry(piece.shape!), at[i].premultiply(set), { tile: piece.tile, tint: '#' + piece.tint.getHexString(), grain: Math.min(60, piece.grain / 8 / k), glow: piece.glow, heat: piece.emberK, ember: piece.ember ? '#' + new THREE.Color().setHex(piece.ember, THREE.LinearSRGBColorSpace).getHexString() : undefined }));
    this.horde.drop(e);
    const mat = sculptMaterial(this.atlas); mat.vertexColors = true;
    const mesh = c.build(mat), g = new THREE.Group();
    mesh.position.y = stand;
    // a long head is shown a little from the side
    if (p.kind === 'serpent' || p.kind === 'dragon') { mesh.rotation.y = p.kind === 'dragon' ? 0.5 : -0.5; mesh.position.z = 0.16; mesh.scale.setScalar(1.28); }
    g.position.set(...p.at); g.rotation.set(p.lean ?? 0, p.turn, 0, 'YXZ');
    g.add(mesh);
    const s = new Cast();
    if (p.kind === 'rival') s.shape('tw.shield', [0, 0.02, -0.18], { tile: TILE.beam, tint: '#8f6038', grain: 2 }, 0, 1.0);
    else s.shape('tw.stand', [0, 0, 0], { tile: TILE.steel, tint: '#e8b048', grain: 2 }, 0, p.fit > 1 ? [1.9, 0.5, 1.9] : [1.1, 0.62, 1.1]);
    g.add(s.build(this.sculpt));
    this.inside.add(g);
    this.prizes.push({ p, mesh, mat });
  }

  // ---------------------------------------------------------------- the land on the table

  private pics = new Map<RealmId, Promise<{ map: THREE.Texture; high: Uint8ClampedArray; n: number }>>();
  private fetch(id: RealmId) {
    let p = this.pics.get(id);
    if (!p) {
      p = (async () => {
        const map = await new THREE.TextureLoader().loadAsync(COLORS[`./pics/model-${id}.jpg`]);
        map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
        const img = await new THREE.ImageLoader().loadAsync(HEIGHTS[`./pics/model-${id}.png`]), c = document.createElement('canvas');
        c.width = c.height = img.width;
        const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0);
        return { map, high: g.getImageData(0, 0, img.width, img.width).data, n: img.width };
      })();
      this.pics.set(id, p);
    }
    return p;
  }

  /** Makes the model of one map: `cells` across, `r` metres from the middle to the edge. */
  private async model(i: number, cells: number, r: number) {
    const id = WORLDS[i], { map, high, n } = await this.fetch(id), isles = realm(id).isles, M = cells + 1, k = r / LAND;
    const at = (u: number, v: number) => { const x = Math.min(n - 1, Math.max(0, Math.round(u * n - 0.5))), y = Math.min(n - 1, Math.max(0, Math.round(v * n - 0.5))); return high[(y * n + x) * 4]; };
    const pos: number[] = [], uv: number[] = [], index: number[] = [], id2 = new Int32Array(M * M).fill(-1);
    for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
      let px = (x / cells) * 2 - 1, pz = (y / cells) * 2 - 1;
      const d = Math.hypot(px, pz);
      if (d > 1 + 1.6 / cells) continue;
      const rim = d > 1 - 0.8 / cells;
      if (rim) { px /= d; pz /= d; }
      const u = (px * LAND) / 200 + 0.5, v = (pz * LAND) / 200 + 0.5, h = at(u, v);
      if (isles && h < 6) continue;
      id2[y * M + x] = pos.length / 3;
      pos.push(px * r, Math.max(-6, (h / 255) * 60 - 10) * k * TALL, pz * r); uv.push(u, 1 - v);
    }
    const edge = new Map<string, [number, number]>();
    const tri = (a: number, b: number, c: number) => { index.push(a, b, c); for (const [p, q] of [[a, b], [b, c], [c, a]]) { const back = `${q},${p}`; if (edge.has(back)) edge.delete(back); else edge.set(`${p},${q}`, [p, q]); } };
    for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
      const a = id2[y * M + x], b = id2[y * M + x + 1], c = id2[(y + 1) * M + x], d = id2[(y + 1) * M + x + 1];
      if (a >= 0 && b >= 0 && c >= 0) tri(a, c, b);
      if (b >= 0 && c >= 0 && d >= 0) tri(b, c, d);
    }
    // the cut edge: earth, all the way down (an island comes to a ragged point instead)
    const side: number[] = [], shade: number[] = [], sides: number[] = [];
    for (const [p, q] of edge.values()) {
      const o = side.length / 3, deep = (j: number) => (isles ? pos[j * 3 + 1] - (0.03 + 0.05 * Math.abs(Math.sin(pos[j * 3] * 40) + Math.cos(pos[j * 3 + 2] * 31)) * 0.6) * (r / MAP_R) : -8 * k), pull = isles ? 0.97 : 1;
      for (const j of [p, q]) { side.push(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2], pos[j * 3] * pull, deep(j), pos[j * 3 + 2] * pull); shade.push(0.2, 0.12, 0.07, 0.07, 0.045, 0.035); }
      sides.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index);
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, toneMapped: false, fog: false, side: isles ? THREE.DoubleSide : THREE.FrontSide }));
    const s = new THREE.BufferGeometry();
    s.setAttribute('position', new THREE.Float32BufferAttribute(side, 3)); s.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3)); s.setIndex(sides);
    mesh.add(new THREE.Mesh(s, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false, side: THREE.DoubleSide })));
    mesh.rotation.y = -FACE; // it lies the way the real one does outside
    return mesh;
  }

  /** Puts a world on the table. */
  private lay(i: number, quick = false) {
    if (this.shown === i && this.worlds[i].land) return;
    this.shown = i;
    this.rise = quick ? 1 : 0;
    const s = this.stage;
    if (!quick) { s.fx.sfx.charge(0.5); s.onHaptic(0.5, 90); }
    const w = this.worlds[i], show = () => this.worlds.forEach((o, j) => { if (o.land) o.land.visible = j === this.shown; });
    if (w.land) show();
    else void this.model(i, 156, MAP_R).then((m) => { w.land = m; m.position.y = TABLE_TOP + 0.012 + (realm(WORLDS[i]).isles ? 0.13 : 8 * SMALL); this.inside.add(m); if (!quick) this.rise = 0; show(); });
    this.say();
  }

  private say() {
    const id = WORLDS[this.shown], r = realm(id), text = `${r.name}|${this.hover?.what === 'land'}`, { g, tex } = this.plate;
    if (text === this.plate.said) return;
    this.plate.said = text;
    g.clearRect(0, 0, 768, 144); g.textAlign = 'center';
    g.fillStyle = 'rgba(10,16,34,0.82)'; g.beginPath(); g.roundRect(4, 4, 760, 136, 18); g.fill(); g.strokeStyle = '#c89a48'; g.lineWidth = 4; g.stroke();
    g.fillStyle = r.color; g.font = `400 58px ${TITLE}`; g.fillText(r.name, 384, 66);
    g.fillStyle = '#d3daec'; g.font = `500 30px ${TEXT}`; g.fillText(this.hover?.what === 'land' ? 'Pinch or pull the trigger to go there' : 'Point at a place on the map to go there', 384, 114);
    tex.needsUpdate = true;
  }

  // ---------------------------------------------------------------- being there

  /** Brings the player in. `mapNow` is the land outside. */
  enter(mapNow: RealmId, deeds: Deeds) {
    if (!this.built) this.furnish();
    this.on = true;
    this.leaving = -1;
    this.inside.visible = true;
    this.stage.platform = { x: X, z: Z, r: EDGE + 1.9, y: Y };
    WORLDS.forEach((_, i) => { const w = this.worlds[i]; if (!w.small) void this.model(i, 40, 0.068).then((m) => { w.small = m; m.position.copy(w.at).y -= 0.012; this.inside.add(m); }); });
    this.lay(WORLDS.indexOf(mapNow), true);
    this.write(deeds);
  }
  /** Where to stand on arriving, and which way to face. */
  get door() { const p = this.world([0, 0, 2.05]); return { x: p.x, z: p.z, yaw: FACE }; }

  leave() {
    if (!this.on) return;
    this.on = false;
    this.stage.platform = null;
    for (const t of this.targets) { if (t.board?.alive) this.horde.drop(t.board); t.board = null; t.wait = Math.random() * 2; }
    this.hover = null;
  }

  /** Everything on the walls that says what has been done. */
  private write(d: Deeds) {
    for (const { p, mat } of this.prizes) {
      const won = d.beaten[p.kind];
      // what has not been beaten is only a shape in the dark
      mat.color.set(won ? '#ffffff' : '#0c0f18'); mat.emissive.set(won ? '#000000' : '#05070d');
    }
    const g = this.plaques.g;
    PRIZES.forEach((p, i) => {
      const x = (i % 2) * 512, y = Math.floor(i / 2) * 102.4, won = d.beaten[p.kind];
      const metal = g.createLinearGradient(0, y, 0, y + 102); metal.addColorStop(0, won ? '#e8bd62' : '#5a5f6c'); metal.addColorStop(0.5, won ? '#b98632' : '#3c414d'); metal.addColorStop(1, won ? '#d8a748' : '#4a505e');
      g.fillStyle = metal; g.fillRect(x, y, 512, 102.4); g.strokeStyle = won ? '#6a4512' : '#22262f'; g.lineWidth = 3; g.strokeRect(x + 7, y + 7, 498, 88);
      g.textAlign = 'center'; g.fillStyle = won ? '#2a1804' : '#a8b0c0'; g.font = `400 42px ${TITLE}`; g.fillText(won ? p.name : 'Not yet beaten', x + 256, y + (won ? 48 : 64), 470);
      if (won) { g.font = `600 25px ${TEXT}`; g.fillText(`${won}${d.best[p.kind] ? `   ·   ${d.best[p.kind].toLocaleString('en-US')}` : ''}`, x + 256, y + 81, 470); }
    });
    this.plaques.tex.needsUpdate = true;
    const b = this.board.g, total = d.stars.reduce<number>((n, s) => n + (s ?? 0), 0);
    const paper = b.createRadialGradient(512, 512, 120, 512, 512, 760); paper.addColorStop(0, '#efdfb8'); paper.addColorStop(1, '#c9ab74');
    b.fillStyle = paper; b.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 1800; i++) { b.fillStyle = Math.random() < 0.5 ? 'rgba(110,70,20,0.05)' : 'rgba(255,250,225,0.09)'; b.fillRect(Math.random() * 1024, Math.random() * 1024, 3 + Math.random() * 9, 2); }
    const ink = '#3b2410', red = '#8c2f1e';
    const write = (s: string, x: number, y: number, size: number, o: { c?: string; f?: string; a?: CanvasTextAlign; w?: number } = {}) => { b.textAlign = o.a ?? 'left'; b.fillStyle = o.c ?? ink; b.font = `${o.w ?? 400} ${size}px ${o.f ?? TITLE}`; b.fillText(s, x, y); };
    b.strokeStyle = '#8a6430'; b.lineWidth = 4; b.strokeRect(30, 30, 964, 964); b.lineWidth = 1.5; b.strokeRect(42, 42, 940, 940);
    write('The Book of Deeds', 512, 122, 68, { a: 'center', c: red });
    b.fillStyle = '#8a6430'; b.fillRect(160, 146, 704, 3);
    write('The Story', 90, 214, 42); write(`${total} of ${d.stars.length * 3} stars`, 934, 214, 36, { a: 'right' });
    const star = (x: number, y: number, q: number, on: boolean) => { b.beginPath(); for (let i = 0; i < 10; i++) { const t = (i * Math.PI) / 5, z = i % 2 ? q * 0.45 : q; b.lineTo(x + Math.sin(t) * z, y - Math.cos(t) * z); } b.closePath(); if (on) { b.fillStyle = '#c8862a'; b.fill(); } b.strokeStyle = on ? '#6a3f0c' : 'rgba(90,60,20,0.45)'; b.lineWidth = 2.5; b.stroke(); };
    d.chapters.forEach((name, k) => { const y = 270 + k * 52; write(name, 110, y, 34, { f: TEXT, w: 500 }); for (let i = 0; i < 9; i++) star(560 + i * 42 + Math.floor(i / 3) * 14, y - 11, 16, (d.stars[k * 3 + Math.floor(i / 3)] ?? 0) > i % 3); });
    write('Trials', 90, 560, 42);
    d.trials.forEach((name, i) => {
      const x = 150 + (i % 3) * 300, y = 640 + Math.floor(i / 3) * 118, m = d.medals[i];
      b.beginPath(); b.arc(x, y, 34, 0, 7); b.fillStyle = ['#e0ac3a', '#c3ccd6', '#b9713c', 'rgba(90,60,20,0.14)'][m] ?? 'rgba(90,60,20,0.14)'; b.fill(); b.strokeStyle = m < 3 ? '#5a3a10' : 'rgba(90,60,20,0.4)'; b.lineWidth = 3; b.stroke();
      if (m < 3) star(x, y, 18, true);
      write(name, x + 46, y + 10, 26, { f: TEXT, w: 500 });
    });
    write('Best scores', 90, 880, 42);
    ([['Golem Siege', 'siege'], ['Save the Village', 'town'], ['Tabletop', 'table']] as const).forEach(([name, key], i) => { const x = 110 + i * 290; write(name, x, 926, 26, { f: TEXT, w: 500 }); write(d.best[key] ? d.best[key].toLocaleString('en-US') : 'Not yet', x, 962, 32, { c: red }); });
    this.board.tex.needsUpdate = true;
  }

  /** Where the hand points, and where the fingertips are. Works out what they are on. */
  point(aim: { origin: THREE.Vector3; dir: THREE.Vector3 } | null, tips: (THREE.Vector3 | null)[]) {
    if (!this.on) return;
    const was = this.hover;
    this.hover = null;
    let touch = -1;
    for (const tip of tips) {
      if (!tip) continue;
      const p = this.v.copy(tip).applyMatrix4(this.inv);
      this.worlds.forEach((w, i) => { if (w.at.distanceTo(p) < 0.105) touch = i; });
      if (touch >= 0) continue;
      if (Math.hypot(p.x, p.z) < MAP_R && p.y > TABLE_TOP - 0.05 && p.y < TABLE_TOP + 0.3) this.hover = { what: 'land', i: this.shown, at: new THREE.Vector3(p.x, 0, p.z) };
    }
    if (touch >= 0) { this.hover = { what: 'world', i: touch, at: this.worlds[touch].at }; if (touch !== this.touched) this.lay(touch); }
    this.touched = touch;
    if (!this.hover && aim) {
      const o = this.v.copy(aim.origin).applyMatrix4(this.inv), d = this.w.copy(aim.dir).transformDirection(this.inv);
      let best = 0.13;
      this.worlds.forEach((w, i) => { const t = w.at.clone().sub(o).dot(d), off = o.clone().addScaledVector(d, t).distanceTo(w.at); if (t > 0 && t < 5 && off < best) { best = off; this.hover = { what: 'world', i, at: w.at }; } });
      if (!this.hover && d.y < -0.05) { const t = (TABLE_TOP + 0.06 - o.y) / d.y, x = o.x + d.x * t, z = o.z + d.z * t; if (t > 0 && Math.hypot(x, z) < MAP_R) this.hover = { what: 'land', i: this.shown, at: new THREE.Vector3(x, 0, z) }; }
    }
    if (this.hover && (!was || was.what !== this.hover.what || was.i !== this.hover.i)) { this.stage.fx.sfx.tick(); this.stage.onHaptic(0.2, 18); }
    this.say();
  }
  /** Is the hand busy with the table? (Then there is no aiming line.) */
  get busy() { return this.on && !!this.hover; }

  /** A pinch or a trigger. True if the table took it. */
  click() {
    const h = this.hover;
    if (!this.on || !h || this.leaving >= 0) return false;
    if (h.what === 'world') { this.lay(h.i); return true; }
    this.leaving = 0;
    // the model lies the way the land does
    const p = h.at.clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, FACE).divideScalar(SMALL), at = this.world([h.at.x, TABLE_TOP + 0.1, h.at.z]), c = new THREE.Color(realm(WORLDS[this.shown]).color);
    this.stage.fx.shock(at, c, 1.2, 0.5, 0.8);
    this.stage.fx.sfx.whoosh(); this.stage.onHaptic(0.8, 160);
    this.onTravel(WORLDS[this.shown], p.x, p.z);
    return true;
  }

  update(realDt: number, dt: number) {
    const s = this.stage, far = Math.hypot(s.head.x - X, s.head.z - Z);
    this.inside.visible = this.built && (this.on || far < 45);
    if (!this.inside.visible) return;
    this.t += realDt;
    const t = this.t, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    // --- the rings overhead, and what they carry
    const mid = 2.62;
    [0.62, 0.5, 0.4, 0.27].forEach((r, i) => {
      q.setFromEuler(e.set(0.5 + t * (0.11 + i * 0.05), t * (0.16 - i * 0.07), i * 0.9 + t * 0.06));
      this.hoops.setMatrixAt(i, m.compose(this.v.set(0, mid, 0), q, this.w.set(r * 2.05, 0.056 * 0.75, r * 2.05)));
      this.stones[i].position.set(Math.cos(t * (0.5 - i * 0.09) + i * 2) * r, 0, Math.sin(t * (0.5 - i * 0.09) + i * 2) * r).applyQuaternion(q).add(this.v);
      this.stones[i].scale.setScalar(0.055 - i * 0.006);
    });
    this.stones[4].position.set(0, mid, 0); this.stones[4].scale.setScalar(0.085 + 0.004 * Math.sin(t * 2));
    this.hoops.instanceMatrix.needsUpdate = true;
    // --- candles
    const b = shapeBox('tw.flame');
    this.wicks.forEach((w, i) => { const f = 1 + 0.16 * Math.sin(t * 9 + i * 2.1) + 0.1 * Math.sin(t * 23 + i * 5); this.flames.setMatrixAt(i, m.compose(this.v.copy(w.at).setY(w.at.y + b.at.y * w.k * 1.5 * f), q.setFromEuler(e.set(0.07 * Math.sin(t * 3 + i), 0, 0.08 * Math.sin(t * 4.1 + i * 2))), this.w.copy(b.size).multiplyScalar(w.k * 1.5).setY(b.size.y * w.k * 1.5 * f))); });
    this.flames.instanceMatrix.needsUpdate = true;
    // --- the worlds
    this.rise = Math.min(1, this.rise + realDt / 0.9);
    const up = 1 - (1 - this.rise) ** 3;
    this.worlds.forEach((w, i) => {
      const on = this.hover?.what === 'world' && this.hover.i === i;
      w.swell += ((on ? 1.25 : i === this.shown ? 1.1 : 1) - w.swell) * Math.min(1, realDt * 10);
      w.orb.scale.setScalar(w.swell); (w.orb.material as THREE.ShaderMaterial).uniforms.k.value = on ? 1.8 : i === this.shown ? 1.25 : 0.7;
      if (w.small) { w.small.rotation.y = t * 0.25 + i; w.small.scale.setScalar(w.swell); }
      if (w.land?.visible) { w.land.scale.set(0.6 + 0.4 * up, Math.max(0.02, up), 0.6 + 0.4 * up); if (realm(WORLDS[i]).isles) w.land.position.y = TABLE_TOP + 0.145 + 0.008 * Math.sin(t * 0.8); }
    });
    const h = this.hover;
    this.pin.visible = h?.what === 'land';
    if (h?.what === 'land') { this.pin.position.set(h.at.x, TABLE_TOP + 0.1 + 0.012 * Math.sin(t * 5), h.at.z); const halo = this.pin.getObjectByName('halo')!; halo.scale.setScalar(0.8 + 0.3 * ((t * 1.2) % 1)); }
    // --- fire in the hearth, and light from everything that burns
    const fx = s.fx, hearth = this.world(out(A - 0.45, Math.PI, 0.32)), flick = 1 + 0.12 * Math.sin(t * 11) + 0.08 * Math.sin(t * 27);
    fx.glowAt(this.world(out(A - 1.5, Math.PI, 0.9)), FIRE, 2.2 * flick);
    fx.glowAt(this.world([0, 4.3, 0]), CANDLE, 2.6);
    fx.glowAt(this.world([0, 1.75, 0]), this.v2.set(realm(WORLDS[this.shown]).color), 0.55);
    fx.glowAt(this.world(out(4.6, 3.6 * BAY, 1.7)), CANDLE, 1.5); fx.glowAt(this.world(out(4.6, -3.6 * BAY, 1.7)), CANDLE, 1.5);
    if (far < 12 && dt > 0) for (this.sparkT += realDt * 34; this.sparkT > 1; this.sparkT--) {
      const at = hearth.clone().add(this.v.set((Math.random() - 0.5) * 0.62, 0, (Math.random() - 0.5) * 0.2).applyAxisAngle(THREE.Object3D.DEFAULT_UP, FACE));
      fx.flame.emit(at, this.v.set((Math.random() - 0.5) * 0.12, 0.55 + Math.random() * 0.5, (Math.random() - 0.5) * 0.12), Math.random() < 0.5 ? FIRE : CANDLE, 0.45 + Math.random() * 0.35, { size: 0.26, grow: 0.4, drag: 0.8, alpha: 0.75, shape: FLAME });
    }
    if (!this.on) return;
    if (this.leaving >= 0) this.leaving += realDt;
    this.range(dt);
    // --- over the edge
    if (this.leaving < 0 && far > EDGE + 1.75) { this.leave(); this.onLeap(); }
  }
  private v2 = new THREE.Color();

  /** Boards hang in the air off the balcony. Break one and it comes back somewhere else. */
  private range(dt: number) {
    for (const t of this.targets) {
      if (t.board && !t.board.alive) { t.board = null; t.wait = 1.4 + Math.random(); }
      if (!t.board) {
        if ((t.wait -= dt) > 0) continue;
        const i = t.path, r = 13 + i * 5 + Math.random() * 4, a = (Math.random() - 0.5) * 1.1, at = this.world(out(EDGE + r, a, -2 + Math.random() * 6));
        const e = (t.board = this.horde.spawn('board', at.x, at.z, undefined, 1.25 + i * 0.22));
        (e as unknown as { life: number }).life = 1e9;
        e.root.y = at.y;
        this.stage.fx.shock(at, this.v2.set(GOLD), 1.5, 0.35, 0.4);
      } else if (t.path % 2) { const e = t.board, k = this.t * (0.5 + t.path * 0.08) + t.path; e.root.x += Math.cos(k) * Math.cos(FACE) * dt * 2.2; e.root.z -= Math.cos(k) * Math.sin(FACE) * dt * 2.2; e.root.y += Math.sin(k * 1.7) * dt * 1.1; }
    }
  }
}
const FIRE = new THREE.Color('#ff8a3a'), CANDLE = new THREE.Color('#ffb868');
const COLORS = import.meta.glob('./pics/model-*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const HEIGHTS = import.meta.glob('./pics/model-*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
