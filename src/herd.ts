import * as THREE from 'three';
import { Cast, type Look } from './cast';
import { plainer, shapeGeometry } from './shapes';
import { sculptMaterial } from './atlas';

/** A piece of a body that moves by itself: the shapes it is made of. */
export type Limbs = Record<string, { shape: string; look: Look }[]>;
/** The colour of a coat at a point of a limb, given the colour it has. */
export type Coat = (limb: string, x: number, y: number, z: number, c: THREE.Color) => void;

/**
 * Many animals of one kind, drawn in one go. Every corner knows which limb it
 * belongs to, and a small texture says where every limb of every animal is.
 */
export class Herd {
  readonly mesh: THREE.InstancedMesh;
  readonly limbs: string[];
  private data: Float32Array;
  private bones: THREE.DataTexture;
  private fine: THREE.BufferGeometry; private plain: THREE.BufferGeometry | null = null;
  private none = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(scene: THREE.Scene, atlas: THREE.DataArrayTexture, limbs: Limbs, coat: Coat, readonly count: number) {
    this.limbs = Object.keys(limbs);
    const cast = new Cast(), owner: number[] = [], names: string[] = [];
    this.limbs.forEach((key, i) => { for (const { shape, look } of limbs[key]) { cast.shape(shape, [0, 0, 0], look); for (let n = shapeGeometry(shape).attributes.position.count; n > 0; n--) { owner.push(i); names.push(shape); } } });
    const n = this.limbs.length;
    this.data = new Float32Array(n * 3 * count * 4);
    this.bones = new THREE.DataTexture(this.data, n * 3, count, THREE.RGBAFormat, THREE.FloatType);
    const uBones = { value: this.bones };
    /** Everywhere the shader asks where this animal is, it is told where this limb of it is. */
    const limber = (shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string }) => {
      shader.uniforms.uBones = uBones;
      shader.vertexShader = `
        attribute float aLimb; uniform highp sampler2D uBones; mat4 limbAt;
        #define instanceMatrix limbAt
      ` + shader.vertexShader.replace('void main() {', `void main() {
        ivec2 b = ivec2(int(aLimb + 0.5) * 3, gl_InstanceID);
        limbAt = transpose(mat4(texelFetch(uBones, b, 0), texelFetch(uBones, b + ivec2(1, 0), 0), texelFetch(uBones, b + ivec2(2, 0), 0), vec4(0.0, 0.0, 0.0, 1.0)));`);
    };
    const mat = sculptMaterial(atlas), was = mat.onBeforeCompile;
    mat.vertexColors = true;
    const key = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => 'herd:' + key;
    mat.onBeforeCompile = (shader, renderer) => { was.call(mat, shader, renderer); limber(shader); };
    const mesh = this.mesh = cast.build(mat, count);
    const g = mesh.geometry, P = g.attributes.position, C = g.attributes.color, c = new THREE.Color();
    g.setAttribute('aLimb', new THREE.BufferAttribute(new Float32Array(owner), 1));
    for (let i = 0; i < P.count; i++) { c.fromBufferAttribute(C, i); coat(names[i], P.getX(i), P.getY(i), P.getZ(i), c); C.setXYZ(i, c.r, c.g, c.b); }
    this.fine = g;
    const deep = new THREE.MeshDepthMaterial();
    deep.onBeforeCompile = limber;
    deep.customProgramCacheKey = () => 'herd-deep';
    mesh.customDepthMaterial = deep;
    const id = new THREE.Matrix4();
    for (let i = 0; i < count; i++) { mesh.setMatrixAt(i, id); mesh.setColorAt(i, c.set('#ffffff')); }
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
    mesh.visible = false;
    scene.add(mesh);
  }

  tint(i: number, color: string) { this.mesh.setColorAt(i, new THREE.Color(color)); this.mesh.instanceColor!.needsUpdate = true; }
  /** Puts limb `k` of animal `i` somewhere in the world. */
  put(i: number, k: number, m: THREE.Matrix4) {
    const o = (i * this.limbs.length + k) * 12, d = this.data, e = m.elements;
    for (let r = 0; r < 3; r++) for (let q = 0; q < 4; q++) d[o + r * 4 + q] = e[q * 4 + r];
  }
  hide(i: number) { for (let k = 0; k < this.limbs.length; k++) this.put(i, k, this.none); }
  /** Draws only the first `n`, and from far off (or as if it were) with a quarter of the corners. */
  thin(n: number, far: boolean) { this.mesh.count = n; this.mesh.geometry = far ? (this.plain ??= plainer(this.fine, 0.24)) : this.fine; }
  /** Everything is in place: `at` holds all of them, within `r`. */
  done(at: THREE.Vector3, r: number) { this.bones.needsUpdate = true; this.mesh.boundingSphere!.center.copy(at); this.mesh.boundingSphere!.radius = r; }
}
