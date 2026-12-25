import * as THREE from 'three';
import { Cast } from './cast';
import { sculptMaterial, TILE } from './atlas';

/**
 * What the people of a growing town have in their hands: the tools they work
 * with and the goods they carry about. Each kind is drawn once for everybody
 * who has one. A tool is made with its grip at the origin and its handle along
 * +z; goods are made round their own middle.
 */
export type Tool = 'axe' | 'pick' | 'hammer' | 'hoe' | 'saw' | 'rod' | 'broom';
export type Load = 'log' | 'planks' | 'block' | 'sack' | 'crate' | 'bread' | 'eggs' | 'fish' | 'wool' | 'pail' | 'ore';
export type Ware = Tool | Load;

const WOOD = { tile: TILE.beam, tint: '#b98a5a', grain: 2, bright: 1.6 }, IRON = { tile: TILE.steel, tint: '#aeb4bc', grain: 2, bright: 1.2 }, BARK = { tile: TILE.bark, tint: '#a88a6c', grain: 1.5, bright: 1.5 }, CUT = { tile: TILE.planks, tint: '#f0cf98', grain: 2, bright: 1.5 };
const WICKER = { tile: TILE.thatch, tint: '#c89a5c', grain: 4, bright: 1.6 }, STONE = { tile: TILE.stone, tint: '#e2ddd2', grain: 2 }, CLOTH = { tile: TILE.linen, tint: '#d8c49a', grain: 3, bright: 1.1 };
const at = (x: number, y: number, z: number, a = 0, b = 0, c = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(a, b, c, 'YXZ')), new THREE.Vector3(1, 1, 1));
/** A stick from z0 to z1. */
const shaft = (r: number, z0: number, z1: number) => new THREE.CylinderGeometry(r, r * 1.1, z1 - z0, 7).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2);
/** A block that narrows to `edge` of its thickness at its -y end: the head of an axe, the point of a pick. */
function wedge(w: number, h: number, d: number, edge: number, flare = 1) {
  const g = new THREE.BoxGeometry(w, h, d), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) { p.setX(i, p.getX(i) * edge); p.setZ(i, p.getZ(i) * flare); }
  g.computeVertexNormals();
  return g;
}
const lump = (r: number, sx: number, sy: number, sz: number) => new THREE.SphereGeometry(r, 9, 7).scale(sx, sy, sz);

const MAKE: Record<Ware, (c: Cast) => void> = {
  axe: (c) => { c.add(shaft(0.021, -0.16, 0.62), at(0, 0, 0), WOOD); c.add(wedge(0.05, 0.2, 0.12, 0.15, 1.7), at(0, -0.09, 0.54), IRON); c.add(new THREE.BoxGeometry(0.055, 0.08, 0.1), at(0, 0.03, 0.54), IRON); },
  pick: (c) => { c.add(shaft(0.022, -0.16, 0.66), at(0, 0, 0), WOOD); c.add(wedge(0.05, 0.3, 0.07, 0.3, 0.3), at(0, -0.15, 0.6, 0.22), IRON); c.add(wedge(0.05, 0.3, 0.07, 0.3, 0.3), at(0, 0.15, 0.6, Math.PI - 0.22), IRON); },
  hammer: (c) => { c.add(shaft(0.019, -0.08, 0.32), at(0, 0, 0), WOOD); c.add(new THREE.BoxGeometry(0.075, 0.18, 0.085), at(0, -0.01, 0.31), IRON); },
  hoe: (c) => { c.add(shaft(0.018, -0.5, 0.85), at(0, 0, 0), WOOD); c.add(wedge(0.2, 0.17, 0.02, 1.1), at(0, -0.09, 0.84, -0.25), IRON); },
  saw: (c) => { c.add(new THREE.BoxGeometry(0.012, 0.11, 0.62), at(0, -0.03, 0.4), IRON); c.add(new THREE.BoxGeometry(0.045, 0.14, 0.1), at(0, 0, 0.05), WOOD); },
  rod: (c) => { c.add(new THREE.CylinderGeometry(0.006, 0.018, 1.8, 6).rotateX(Math.PI / 2), at(0, 0.2, 0.73, -0.22), WOOD); c.add(new THREE.CylinderGeometry(0.004, 0.004, 2.5, 4), at(0, -0.85, 1.61), { tile: TILE.linen, tint: '#f4f0e6' }); c.add(lump(0.05, 1, 1, 1), at(0, -2.07, 1.61), { tile: TILE.cloth, tint: '#d8402c', bright: 1.3 }); },
  broom: (c) => { c.add(shaft(0.017, -0.45, 0.75), at(0, 0, 0), WOOD); c.add(new THREE.CylinderGeometry(0.03, 0.13, 0.34, 8).rotateX(-Math.PI / 2), at(0, 0, 0.86), WICKER); },
  // --- lying along z
  log: (c) => { c.add(new THREE.CylinderGeometry(0.115, 0.13, 1.5, 9, 1, true).rotateX(Math.PI / 2), at(0, 0, 0), BARK); for (const s of [-1, 1]) c.add(new THREE.CylinderGeometry(s < 0 ? 0.13 : 0.115, s < 0 ? 0.13 : 0.115, 0.015, 9).rotateX(Math.PI / 2), at(0, 0, s * 0.75), CUT); c.add(new THREE.CylinderGeometry(0.03, 0.045, 0.16, 6), at(0.08, 0.13, 0.3, 0, 0, -0.5), BARK); },
  planks: (c) => { for (const [x, y] of [[-0.09, 0], [0.09, 0.01], [0, 0.05], [0.02, -0.05]]) c.add(new THREE.BoxGeometry(0.17, 0.04, 1.7), at(x, y, x * 0.8), CUT); },
  block: (c) => { c.add(new THREE.BoxGeometry(0.46, 0.32, 0.34), at(0, 0, 0), STONE); },
  sack: (c) => { c.add(lump(0.24, 0.9, 1.25, 0.8), at(0, 0, 0), CLOTH); c.add(new THREE.CylinderGeometry(0.09, 0.05, 0.12, 8), at(0, 0.32, 0), CLOTH); c.add(new THREE.TorusGeometry(0.055, 0.016, 5, 9).rotateX(Math.PI / 2), at(0, 0.27, 0), WOOD); },
  crate: (c) => { c.add(new THREE.BoxGeometry(0.5, 0.34, 0.38), at(0, 0, 0), { tile: TILE.planks, tint: '#c89a64', grain: 2, bright: 1.2 }); for (const x of [-0.24, 0.24]) c.add(new THREE.BoxGeometry(0.05, 0.37, 0.41), at(x, 0, 0), WOOD); },
  bread: (c) => { basket(c); for (const [x, z, a] of [[-0.11, 0.02, 0.5], [0.1, -0.04, -0.3], [0.01, 0.09, 1.4]]) c.add(lump(0.1, 0.8, 0.7, 1.5), at(x, 0.13, z, 0, a), { tile: TILE.hay, tint: '#c8863e', grain: 1, bright: 1.1 }); },
  eggs: (c) => { basket(c); for (let i = 0; i < 9; i++) c.add(lump(0.052, 0.85, 1.15, 0.85), at(Math.cos(i * 2.4) * 0.045 * Math.sqrt(i) * 1.15, 0.12 - i * 0.003, Math.sin(i * 2.4) * 0.045 * Math.sqrt(i) * 0.9), { tile: TILE.skin, tint: i % 3 ? '#fff2dc' : '#e8c09a', grain: 3, bright: 1.2 }); },
  fish: (c) => { basket(c); for (const [x, a] of [[-0.1, 0.3], [0.02, -0.2], [0.12, 0.15]]) { c.add(lump(0.09, 0.45, 0.8, 1.9), at(x, 0.14, 0, 0, a), { tile: TILE.scales, tint: '#9ab8c8', grain: 5, bright: 1.7 }); c.add(wedge(0.02, 0.12, 0.09, 1, 0.3), at(x + Math.sin(a) * -0.2, 0.15, -0.2, 0.9, a), { tile: TILE.scales, tint: '#7898ac', grain: 5, bright: 1.6 }); } },
  wool: (c) => { for (const [x, y, z, r] of [[0, 0, 0, 0.22], [-0.14, -0.03, 0.03, 0.16], [0.15, 0, -0.03, 0.17], [0.02, 0.13, 0.02, 0.15]]) c.add(lump(r, 1, 0.85, 1), at(x, y, z), { tile: TILE.linen, tint: '#fffaf0', grain: 5, bright: 1.3 }); },
  pail: (c) => { c.add(new THREE.CylinderGeometry(0.15, 0.115, 0.25, 11), at(0, -0.3, 0), { tile: TILE.planks, tint: '#c89a68', grain: 2, bright: 1.2 }); c.add(new THREE.CylinderGeometry(0.13, 0.13, 0.012, 11), at(0, -0.185, 0), { tile: TILE.skin, tint: '#fffdf6', grain: 4, bright: 1.3 }); c.add(new THREE.TorusGeometry(0.14, 0.01, 5, 10, Math.PI), at(0, -0.18, 0), IRON); },
  ore: (c) => { basket(c); for (const [x, z, a] of [[-0.1, 0.03, 0.4], [0.1, 0.02, 1.1], [0, -0.07, 2]]) c.add(new THREE.SphereGeometry(0.1, 5, 4), at(x, 0.12, z, a, a), { tile: TILE.metal, tint: '#c88a5a', grain: 2, bright: 1.6 }); },
};
function basket(c: Cast) { c.add(new THREE.CylinderGeometry(0.25, 0.19, 0.2, 12), at(0, 0, 0), WICKER); c.add(new THREE.TorusGeometry(0.25, 0.022, 5, 14).rotateX(Math.PI / 2), at(0, 0.1, 0), WICKER); }

export class Wares {
  private meshes = new Map<Ware, THREE.InstancedMesh>();
  private n = new Map<Ware, number>();
  private mat: THREE.Material;
  constructor(private scene: THREE.Scene, atlas: THREE.DataArrayTexture, private most: number) { const m = sculptMaterial(atlas); m.vertexColors = true; this.mat = m; }
  /** Nobody has anything yet, this frame. */
  begin() { this.n.clear(); }
  put(w: Ware, m: THREE.Matrix4) {
    let mesh = this.meshes.get(w);
    if (!mesh) {
      const c = new Cast(); MAKE[w](c);
      mesh = c.build(this.mat, this.most); mesh.frustumCulled = false; mesh.count = 0;
      this.scene.add(mesh); this.meshes.set(w, mesh);
    }
    const i = this.n.get(w) ?? 0;
    if (i < this.most) { mesh.setMatrixAt(i, m); this.n.set(w, i + 1); }
  }
  done() { for (const [w, mesh] of this.meshes) { mesh.count = this.n.get(w) ?? 0; mesh.visible = mesh.count > 0; if (mesh.visible) mesh.instanceMatrix.needsUpdate = true; } }
}
