import * as THREE from 'three';
import { shapeBox, shapeGeometry } from './shapes';

type V3 = [number, number, number];
/** What a sculpted thing is made of: a tile, its colour, how fine the grain is, and the light in it. */
export interface Look { tile: number; tint?: string; grain?: number; glow?: number; ember?: string; heat?: number; /** Some tiles are dark: this much lighter. */ bright?: number }

/** Many sculpted things made into one, so that all of them are drawn at once. */
export class Cast {
  private parts: { g: THREE.BufferGeometry; m: THREE.Matrix4; look: Look }[] = [];
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, look: Look) { this.parts.push({ g, m, look }); }
  /** A sculpted shape, put where its joint is. */
  shape(name: string, at: V3, look: Look, turn = 0, by: number | V3 = 1, tilt: V3 = [0, 0, 0]) {
    const b = shapeBox(name), k = typeof by === 'number' ? [by, by, by] : by;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt[0], turn + tilt[1], tilt[2], 'YXZ')), new THREE.Vector3(k[0], k[1], k[2]))
      .multiply(new THREE.Matrix4().makeTranslation(b.at)).multiply(new THREE.Matrix4().makeScale(b.size.x, b.size.y, b.size.z));
    this.add(shapeGeometry(name), m, look);
  }
  /** `count`: how many of it there can be. */
  build(mat: THREE.Material, count = 1) {
    let n = 0, k = 0;
    for (const p of this.parts) { n += p.g.attributes.position.count; k += p.g.index!.count; }
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), wear = new Float32Array(n * 3), tile = new Float32Array(n * 3), uv = new Float32Array(n * 3), col = new Float32Array(n * 3), index = new Uint32Array(k);
    const v = new THREE.Vector3(), nm = new THREE.Matrix3(), c = new THREE.Color();
    let o = 0, q = 0;
    for (const { g, m, look } of this.parts) {
      const P = g.attributes.position, N = g.attributes.normal, W = g.attributes.aWear, I = g.index!, ember = look.ember ? c.set(look.ember).getHex(THREE.LinearSRGBColorSpace) : 0;
      nm.getNormalMatrix(m); c.set(look.tint ?? '#ffffff').multiplyScalar(look.bright ?? 1);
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
    const mesh = new THREE.InstancedMesh(g, mat, count);
    mesh.setMatrixAt(0, new THREE.Matrix4());
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}
