import * as THREE from 'three';
import type { Stage } from './stage';
import type { PieceSpec } from './pieces';
import { TILE } from './atlas';
import { col } from './build';
import { ground, kitOf, sketch, type Item, type Kit } from './kit';
import type { Site, Stead } from './stead';

/**
 * Buildings on their way up. A new one rises from the ground course by course
 * inside its scaffolding; one that is being made bigger keeps standing, and
 * people keep working in it, until the scaffolding comes down. Magic makes
 * either of them go a great deal quicker.
 */
interface Rise { site: Site; group: THREE.Group; model: { mesh: THREE.InstancedMesh; ys: number[] }[]; poles: THREE.Object3D | null; age: number; top: number; at: THREE.Vector3; tick: number; shade: number }
const POLE = col('#d8b080').multiplyScalar(1.8), BOARD = col('#e8c890').multiplyScalar(1.6), SPARK = new THREE.Color('#8fffc8');

export class Raising {
  private rises = new Map<Site, Rise>();
  /** What is drawn changed enough for its shadow to be drawn again. */
  onShade: () => void = () => {};
  constructor(private stage: Stage, private books: Stead) {}

  /** What is being built now. */
  get sites() { return this.books.sites.filter((s) => s.left > 0); }
  /** Is this inside something that is still being put up? */
  inside(x: number, z: number) { return this.sites.some((s) => s.level === 0 && over(s.key as Item, x, z, 0.3)); }
  /** A hand, or magic, on whatever is being built within `r` of here: it goes quicker for so many seconds. True if there was anything. */
  hurry(at: THREE.Vector3, r: number, secs: number) {
    let any = false;
    for (const s of this.sites) if (over(s.key as Item, at.x, at.z, r)) { s.hurry = Math.max(s.hurry, secs); any = true; }
    return any;
  }
  clear() { for (const r of this.rises.values()) this.stage.scene.remove(r.group); this.rises.clear(); }

  private start(site: Site): Rise {
    const i = site.key as Item, k = kitOf(i.k), y = ground(i, (x, z) => this.stage.terrain.height(x, z)), group = new THREE.Group(), model: Rise['model'] = [];
    group.position.set(i.x, y, i.z); group.rotation.y = i.a;
    let top = k.tall;
    if (site.level === 0) {
      const specs = sketch(k, i.v).sort((a, b) => a.p.y - b.p.y), kinds = new Map<string, number[]>();
      for (const s of specs) { const n = s.shape ?? ''; let l = kinds.get(n); if (!l) kinds.set(n, (l = [])); l.push(s.p.y); }
      const g = this.stage.physics.model(specs), lists = [...kinds.values()];
      g.children.forEach((m, n) => model.push({ mesh: m as THREE.InstancedMesh, ys: lists[n] }));
      top = Math.max(...specs.map((s) => s.p.y)) + 0.2;
      group.add(g);
    }
    const poles = this.scaffold(k, Math.min(top, 7.5));
    if (poles) group.add(poles);
    this.stage.scene.add(group);
    const r: Rise = { site, group, model, poles, age: 0, top, at: new THREE.Vector3(i.x, y, i.z), tick: 0, shade: 0 };
    this.rises.set(site, r);
    return r;
  }
  /** Poles round it, and boards to stand on. Nothing for what is no higher than a fence. */
  private scaffold(k: Kit, tall: number) {
    if (tall < 3 || k.id === 'dock') return null;
    const specs: PieceSpec[] = [], w = k.w + 0.35, d = k.d + 0.35, box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, tile: number, tint: THREE.Color, q?: THREE.Quaternion) => specs.push({ p: new THREE.Vector3(x, y, z), size: new THREE.Vector3(sx, sy, sz), tile, tint, q });
    const nx = Math.max(1, Math.round(w / 1.5)), nz = Math.max(1, Math.round(d / 1.5));
    for (let i = 0; i <= nx; i++) for (const s of [-1, 1]) box(-w + (i * 2 * w) / nx, tall / 2, s * d, 0.12, tall, 0.12, TILE.beam, POLE);
    for (let i = 1; i < nz; i++) for (const s of [-1, 1]) box(s * w, tall / 2, -d + (i * 2 * d) / nz, 0.12, tall, 0.12, TILE.beam, POLE);
    for (let y = 1.9; y < tall - 0.2; y += 1.9) { for (const s of [-1, 1]) { box(0, y, s * d, w * 2 + 0.3, 0.08, 0.5, TILE.planks, BOARD); box(s * w, y + 0.02, 0, 0.5, 0.08, d * 2 + 0.3, TILE.planks, BOARD); } }
    for (const s of [-1, 1]) box(0, tall * 0.5, s * (d + 0.08), 0.1, Math.hypot(w * 2, tall) * 0.92, 0.06, TILE.beam, POLE, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(w * 2, tall) * s));
    return this.stage.physics.model(specs);
  }

  update(dt: number) {
    const { fx, head } = this.stage;
    for (const [s, r] of this.rises) if (s.left <= 0 || !this.books.sites.includes(s)) { this.stage.scene.remove(r.group); this.rises.delete(s); this.onShade(); }
    for (const s of this.sites) {
      const r = this.rises.get(s) ?? this.start(s), k = 1 - s.left / Math.max(s.span, 0.01), i = s.key as Item, kit = kitOf(i.k);
      r.age += dt; r.tick -= dt; r.shade -= dt;
      if (r.poles) { const g = Math.min(1, r.age / 0.7); r.poles.scale.set(1, Math.max(0.02, g * (2 - g)), 1); }
      const high = -0.2 + (r.top + 0.2) * Math.min(1, k * 1.03);
      for (const m of r.model) { let n = 0; while (n < m.ys.length && m.ys[n] <= high) n++; m.mesh.count = n; }
      if (r.shade < 0) { r.shade = 1.2; this.onShade(); }
      const c = Math.cos(i.a), z = Math.sin(i.a), spot = (y: number) => { const e = Math.random() < 0.5, u = (e ? Math.random() * 2 - 1 : Math.sign(Math.random() - 0.5)) * kit.w, v = (e ? Math.sign(Math.random() - 0.5) : Math.random() * 2 - 1) * kit.d; return new THREE.Vector3(i.x + u * c + v * z, r.at.y + y, i.z - u * z + v * c); };
      if (s.hurry > 0) for (let n = 0; n < 2; n++) fx.glow.emit(spot(Math.random() * r.top), new THREE.Vector3(0, 1.6, 0), SPARK, 0.8, { size: 0.1, drag: 0.5 });
      if (r.tick > 0) continue;
      r.tick = (s.hurry > 0 ? 0.16 : 0.45) * (0.6 + Math.random() * 0.8);
      const at = spot(Math.max(0.3, Math.min(high, r.top)));
      if (at.distanceToSquared(head) < 90 * 90) { fx.sfx.at(at).toil(Math.random() < 0.75 ? 0 : 3); fx.debris(at, 1, 1.4, '#e8c48a', 0.06, 0.7); if (Math.random() < 0.3) fx.dust(at.setY(r.at.y + 0.2), 0.6); }
    }
  }
}
export function over(i: Item, x: number, z: number, pad: number) { const k = kitOf(i.k), c = Math.cos(i.a), s = Math.sin(i.a), dx = x - i.x, dz = z - i.z; return Math.abs(dx * c - dz * s) < k.w + pad && Math.abs(dx * s + dz * c) < k.d + pad; }
