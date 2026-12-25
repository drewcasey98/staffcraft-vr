import * as THREE from 'three';
import type { Stage } from './stage';
import { kitOf, own, type Item } from './kit';
import type { Site, Stead } from './stead';

/**
 * The coins customers leave behind: a turning ring of them over every shop with
 * something on its counter, one for every few coins, until somebody touches it.
 */
const MOST = 8, EACH = 9, PAY = 5;

export class Purse {
  private mesh: THREE.InstancedMesh;
  private heaps = new Map<Site, { at: THREE.Vector3; n: number }>();
  private t = 0;
  private giant = true;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(private stage: Stage) {
    const coin = new THREE.CylinderGeometry(0.5, 0.5, 0.14, 18).rotateX(Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(coin, new THREE.MeshStandardMaterial({ color: '#ffc83a', metalness: 0.55, roughness: 0.3, emissive: '#b06a00', emissiveIntensity: 0.55 }), MOST * EACH);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.count = 0;
    stage.scene.add(this.mesh);
  }
  hide() { this.mesh.visible = false; this.heaps.clear(); }
  /** Where the coins of a shop hang. */
  where(s: Site, out: THREE.Vector3) { const h = this.heaps.get(s); return h ? out.copy(h.at) : null; }
  /** The heap within reach of this point, if there is one. */
  under(p: THREE.Vector3, near: number): Site | null {
    for (const [s, h] of this.heaps) if (this.giant ? h.at.distanceTo(p) < near + 0.6 : Math.hypot(h.at.x - p.x, h.at.z - p.z) < near) return s;
    return null;
  }
  take(s: Site) { const h = this.heaps.get(s)!; this.heaps.delete(s); this.stage.fx.sparks(h.at, new THREE.Color('#ffd24a'), 14, 4); return h.at; }

  /** `scale`: how many metres of the land are one of the table's, for somebody who looks down on it. */
  update(dt: number, b: Stead, giant: boolean, scale: number) {
    this.t += dt; this.giant = giant;
    for (const s of this.heaps.keys()) if (!b.sites.includes(s) || s.down) this.heaps.delete(s);
    let n = 0;
    for (const s of b.sites) {
      if (s.pot < PAY + b.ring || s.down || n >= MOST) continue;
      const i = s.key as Item, o = own.built.get(i)?.buildings[0], k = kitOf(i.k);
      if (!o) continue;
      let h = this.heaps.get(s);
      if (!h) { this.heaps.set(s, (h = { at: new THREE.Vector3(), n: 0 })); this.stage.fx.sfx.at(this.v.set(i.x, 1, i.z)).coins(3); }
      // over the roof for a giant, in front of the door for anybody else
      const d = Math.hypot(i.x, i.z) || 1, out = Math.max(k.w, k.d) + 1.1;
      if (giant) h.at.set(i.x, this.stage.terrain.height(i.x, i.z) + k.tall + 0.018 * scale, i.z);
      else { h.at.set(i.x - (i.x / d) * out, 0, i.z - (i.z / d) * out); h.at.y = this.stage.terrain.height(h.at.x, h.at.z) + 1.1; }
      h.n = Math.min(EACH, 3 + Math.floor(s.pot / 6));
      const size = giant ? 0.011 * scale : 0.34;
      for (let c = 0; c < h.n; c++) {
        const a = (c / h.n) * 6.283 + this.t * 1.5;
        this.v.set(h.at.x + Math.cos(a) * size * 1.5, h.at.y + Math.sin(this.t * 2.6 + c * 1.7) * size * 0.25, h.at.z + Math.sin(a) * size * 1.5);
        this.mesh.setMatrixAt(n * EACH + c, this.m.compose(this.v, this.q.setFromEuler(this.e.set(0, -a + this.t * 2, 0)), this.s.setScalar(size)));
      }
      for (let c = h.n; c < EACH; c++) this.mesh.setMatrixAt(n * EACH + c, this.m.makeScale(0, 0, 0));
      n++;
    }
    for (const [s] of this.heaps) if (s.pot < PAY + b.ring) this.heaps.delete(s);
    this.mesh.count = n * EACH; this.mesh.visible = n > 0; this.mesh.instanceMatrix.needsUpdate = true;
  }
}
