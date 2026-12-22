import * as THREE from 'three';
import type { Stage } from './stage';
import type { Enemy, Horde } from './enemies';
import { KEEP, WATER_Y } from './terrain';
import { Room } from './room';

/**
 * Tabletop: the middle of the village, alive and as small as a model railway,
 * on the table in front of you. Nothing in the village changes size. You do:
 * your play space is scaled up about sixty times and set down so that the real
 * table top lies under the cut-out piece of land.
 *
 * Your hands reach right into it. Pinch a golem to pick it up and throw it,
 * sweep a hand through a crowd, or bring a palm down on the table. Pinch with
 * the left hand to move the whole village; with both, to turn and size it.
 */
export const TABLE = { x: 2, z: -4, r: 33 };
const DEEP = 3.6; // metres of earth under the lowest ground

interface Surface { at: THREE.Vector3; half: number; table: boolean }

export class Tabletop {
  on = false;
  /** Where the middle of the village is, for everything that is worked out round the player. */
  readonly centre = new THREE.Vector3(TABLE.x, 0, TABLE.z);
  private surfaces: Surface[] = [];
  /** Where it stands in the real room (metres, on the real table top), which way round, and its real radius. */
  private at = new THREE.Vector3(0, 0.75, -0.8);
  private turn = 0;
  private real = 0.5;
  private low = 0;
  private waited = 0;
  private found = false;
  private moved = false;
  private was: (THREE.Vector3 | null)[] = [null, null];
  private palmWas: (THREE.Vector3 | null)[] = [null, null];
  private rest = [0, 0];
  private held: Enemy | null = null;
  private pull = new THREE.Vector3();
  private last = new THREE.Vector3();
  private slab: THREE.Mesh | null = null;
  private shade: THREE.Mesh | null = null;
  private hover: THREE.Mesh;
  private v = new THREE.Vector3();
  onNote: (title: string, sub: string) => void = () => {};

  constructor(private stage: Stage, private player: THREE.Group, private horde: Horde) {
    this.hover = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 36).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffe07a', transparent: true, opacity: 0.9, fog: false, toneMapped: false }));
    this.hover.visible = false;
    stage.scene.add(this.hover);
  }

  get scale() { return TABLE.r / this.real; }
  inside(x: number, z: number, pad = 0) { return Math.hypot(x - TABLE.x, z - TABLE.z) < TABLE.r - pad; }

  /** Sets it up in front of someone whose head is at `head` (in the play space). */
  begin(head: THREE.Vector3, yaw: number) {
    const s = this.stage;
    this.on = true;
    this.waited = 0;
    this.found = this.moved = false;
    this.surfaces = [];
    this.real = 0.5;
    this.at.set(head.x - Math.sin(yaw) * 0.85, THREE.MathUtils.clamp(head.y - 0.6, 0.45, 0.9), head.z - Math.cos(yaw) * 0.85);
    this.turn = -yaw;
    KEEP.value.set(TABLE.x, TABLE.z, TABLE.r, 1);
    s.world.bare = true;
    s.world.keep = (x, z) => this.inside(x, z, 1.5);
    s.terrain.crop(true);
    this.build();
    this.trim();
    this.apply();
  }

  end() {
    if (!this.on) return;
    this.on = false;
    this.held = null;
    this.hover.visible = false;
    KEEP.value.w = 0;
    this.stage.world.bare = false;
    this.stage.world.keep = null;
    this.stage.terrain.crop(false);
    for (const m of [this.slab, this.shade]) if (m) { this.stage.scene.remove(m); m.geometry.dispose(); }
    this.slab = this.shade = null;
    this.player.scale.setScalar(1);
    this.player.updateMatrixWorld(true);
  }

  /** Takes away every building that is not on the table. Whole ones only, so nothing is cut in half. Call after each rebuild, which brings them back. */
  trim() {
    if (!this.on) return;
    const physics = this.stage.physics, keep = new Map<number, boolean | null>();
    for (const p of [...physics.pieces]) {
      if (p.gone || (p.owner && p.temp)) continue; // (golems are made of pieces too)
      let k = keep.get(p.structure);
      if (k === undefined) {
        const box = p.structure >= 0 ? physics.footprint(p.structure) : null;
        // walls that run right round the town are taken a stone at a time
        k = !box || box.max.x - box.min.x > 26 || box.max.y - box.min.y > 26 ? null : this.inside((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, 3);
        keep.set(p.structure, k);
      }
      if (!(k ?? this.inside(p.pos.x, p.pos.z, 0.8)) || (p.kind === 'kinematic' && !this.inside(p.pos.x, p.pos.z, 7))) physics.remove(p);
    }
  }

  /** The block of earth it is cut out of, and its shadow on the table. */
  private build() {
    const { terrain, scene } = this.stage, N = 160, pos: number[] = [], col: number[] = [], idx: number[] = [], R = TABLE.r;
    const tops = Array.from({ length: N }, (_, i) => { const a = (i / N) * Math.PI * 2; return terrain.height(TABLE.x + Math.cos(a) * R, TABLE.z + Math.sin(a) * R); });
    this.low = Math.min(WATER_Y, ...tops) - DEEP;
    const turf = new THREE.Color('#4c8a34'), soil = new THREE.Color('#6a4527'), clay = new THREE.Color('#8a6038'), rock = new THREE.Color('#5c5a62');
    const rows: [number, THREE.Color][] = [[0, turf], [0.35, turf], [0.36, soil], [1.5, soil], [1.52, clay], [2.5, clay], [2.52, rock], [99, rock]];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2, top = tops[i % N], n = 0.86 + 0.28 * Math.abs(Math.sin(i * 12.9898) * 43758.5 % 1);
      rows.forEach(([d, c], j) => {
        const wave = j > 1 && j < rows.length - 1 ? Math.sin(a * 7 + j) * 0.18 : 0, y = Math.max(this.low, top - d + wave), r = R * (j ? 0.999 : 1) - (d > 90 ? 1.2 : 0);
        pos.push(TABLE.x + Math.cos(a) * r, y + (j === 0 ? 0.06 : 0), TABLE.z + Math.sin(a) * r);
        col.push(c.r * n, c.g * n, c.b * n);
      });
    }
    const M = rows.length;
    for (let i = 0; i < N; i++) for (let j = 0; j < M - 1; j++) { const a = i * M + j, b = a + M; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.slab = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.slab.frustumCulled = false;
    // darkness round its foot, so that it sits on the table and does not float
    const sg = new THREE.RingGeometry(R * 0.9, R * 1.18, 64, 1).rotateX(-Math.PI / 2), sp = sg.attributes.position, sc = new Float32Array(sp.count * 4);
    for (let i = 0; i < sp.count; i++) sc[i * 4 + 3] = Math.hypot(sp.getX(i), sp.getZ(i)) < R ? 0.5 : 0;
    sg.setAttribute('color', new THREE.BufferAttribute(sc, 4));
    this.shade = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    this.shade.position.set(TABLE.x, this.low + 0.05, TABLE.z);
    scene.add(this.slab, this.shade);
  }

  /** Puts the player where the village is where it should be. */
  private apply() {
    const K = this.scale, p = this.player;
    p.scale.setScalar(K);
    p.rotation.set(0, this.turn, 0);
    this.v.copy(this.at).multiplyScalar(K).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.turn);
    p.position.set(TABLE.x - this.v.x, this.low - this.v.y, TABLE.z - this.v.z);
    p.updateMatrixWorld(true);
    this.centre.y = this.stage.terrain.height(TABLE.x, TABLE.z);
  }

  /** Looks for a real table, until there is one or the player has put the village somewhere. */
  scan(dt: number, frame: XRFrame | null, base: XRReferenceSpace | null, head: THREE.Vector3) {
    if (!this.on || !frame || !base) return;
    const before = this.waited;
    this.waited += dt;
    if (before < 6 && this.waited >= 6 && !this.found && !this.moved) this.onNote('Put it where you like', 'Pinch with your left hand to move it, with both to turn and size it');
    if (this.surfaces.length && (this.found || this.waited > 6)) return;
    const { planes } = Room.read(frame, base), q = new THREE.Vector3();
    this.surfaces = [];
    for (const pl of planes) {
      if (pl.vertical) continue;
      q.setFromMatrixPosition(pl.matrix);
      if (q.y < 0.25 || q.y > 1.3) continue;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const c of pl.polygon) { x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z); }
      this.surfaces.push({ at: new THREE.Vector3((x0 + x1) / 2, 0, (z0 + z1) / 2).applyMatrix4(pl.matrix), half: Math.min(x1 - x0, z1 - z0) / 2, table: pl.label === 'table' || pl.label === 'desk' });
    }
    if (this.found || this.moved) return;
    const score = (s: Surface) => (s.table ? 2 : 0) + Math.min(0.6, s.half) * 2 - Math.hypot(s.at.x - head.x, s.at.z - head.z) * 0.6;
    const best = this.surfaces.filter((s) => s.half > 0.2 && Math.hypot(s.at.x - head.x, s.at.z - head.z) < 3.5).sort((a, b) => score(b) - score(a))[0];
    if (!best) return;
    this.found = true;
    this.at.copy(best.at);
    this.real = THREE.MathUtils.clamp(best.half, 0.36, 0.6);
    // turned so that you look up the main street from where you are
    this.turn = -Math.atan2(head.x - best.at.x, head.z - best.at.z);
    this.apply();
    this.stage.fx.sfx.restore();
    this.onNote('On your table', 'Pinch with your left hand to move it, with both to turn and size it');
  }

  /**
   * Hands in the world. `palms` are the wrists or controllers, `pinch` the pinching
   * points and whether each is closed (left, right).
   */
  update(realDt: number, dt: number, palms: (THREE.Vector3 | null)[], points: (THREE.Vector3 | null)[], leftPinch: boolean, rightPinch: boolean) {
    if (!this.on || realDt <= 0) return;
    this.move(points, leftPinch, rightPinch && !this.held);
    const s = this.stage, fx = s.fx, K = this.scale;

    // --- somebody between your fingers
    const tip = points[1];
    if (this.held && !this.held.alive) this.held = null;
    if (this.held && tip) {
      this.pull.lerp(this.v.subVectors(tip, this.last).divideScalar(realDt), 0.35);
      this.last.copy(tip);
      this.held.root.copy(tip).setY(tip.y - this.held.height * 0.75);
    }
    const near = this.held || !tip || leftPinch ? null : this.nearest(tip);
    this.hover.visible = !!near;
    if (near) { this.hover.position.copy(near.root).setY(near.root.y + 0.3); this.hover.scale.setScalar(near.radius * 1.7); }

    // --- a hand swept through them, or brought down flat
    for (let i = 0; i < 2; i++) {
      this.rest[i] -= realDt;
      const p = palms[i], was = this.palmWas[i];
      this.palmWas[i] = p ? p.clone() : null;
      if (!p || !was || dt <= 0 || (i === 0 && leftPinch) || (i === 1 && this.held)) continue;
      const v = p.clone().sub(was).divideScalar(realDt * K), fast = v.length(), ground = s.ground(p.x, p.z);
      if (fast > 6 || fast < 1 || this.rest[i] > 0 || !this.inside(p.x, p.z, -4)) continue;
      if (v.y < -1 && p.y < ground + 9) {
        this.rest[i] = 0.5;
        const at = p.clone().setY(ground + 0.5);
        fx.shock(at, new THREE.Color('#ffe0a0'), 13, 0.5, 0.5);
        fx.dust(at, 5); fx.sfx.boom(1.6); s.terrain.ripple(at, 2);
        s.onHaptic(1, 160);
        for (const e of [...this.horde.list]) { const d = Math.hypot(e.root.x - at.x, e.root.z - at.z); if (d < 11 && e.root.y < ground + 6) { e.hurl(new THREE.Vector3((e.root.x - at.x) * 1.5, 26 - d, (e.root.z - at.z) * 1.5)); e.damage(60, 'impact'); } }
      } else if (p.y < ground + 11) {
        for (const e of [...this.horde.list]) {
          if (e.airborne || e.pos.distanceTo(p) > 5 + e.radius) continue;
          this.rest[i] = 0.12;
          e.hurl(v.clone().multiplyScalar(K * 0.4).clampLength(0, 60).setY(16));
          e.damage(30, 'impact');
          fx.sfx.at(e.pos).boom(0.9);
          s.onHaptic(0.7, 80);
        }
      }
    }

    // --- what goes over the edge is gone
    for (const p of [...s.physics.loose]) if (!p.owner && !this.inside(p.pos.x, p.pos.z, -0.5)) s.physics.remove(p);
  }

  private nearest(p: THREE.Vector3) {
    let best: Enemy | null = null, bd = 4.2;
    for (const e of this.horde.list) { const d = e.pos.distanceTo(p) - e.radius; if (d < bd && e.liftable) { bd = d; best = e; } }
    return best;
  }

  /** The right hand pinched. True if it caught someone. */
  grab(at: THREE.Vector3 | null) {
    if (!this.on || !at) return false;
    const e = this.nearest(at);
    if (!e) return false;
    this.held = e;
    e.carried = true;
    this.last.copy(at);
    this.pull.set(0, 0, 0);
    this.stage.fx.sfx.grab();
    this.stage.onHaptic(0.6, 60);
    return true;
  }

  letGo() {
    const e = this.held;
    if (!e) return;
    this.held = null;
    e.carried = false;
    e.hurl(this.pull.clone().multiplyScalar(0.7).clampLength(0, 130));
    this.stage.fx.sfx.at(e.pos).whoosh();
  }

  /** Where something thrown is: over the land, or past its edge? Used by whoever is falling. */
  readonly edge = (p: THREE.Vector3) => (this.inside(p.x, p.z, -0.3) ? null : this.low);

  /** Moving, turning and sizing the whole village. */
  private move(points: (THREE.Vector3 | null)[], l: boolean, r: boolean) {
    // in the play space, which stays put while the world turns round it
    const now = points.map((p, i) => (p && (i ? r && l : l) ? this.player.worldToLocal(p.clone()) : null)), [a, b] = now, [a0, b0] = this.was;
    this.was = now;
    if (!a || !a0) { if (a0 && !a) this.settle(); return; }
    this.moved = true;
    if (b && b0) {
      const m0 = a0.clone().add(b0).multiplyScalar(0.5), m = a.clone().add(b).multiplyScalar(0.5);
      const spin = Math.atan2(b.x - a.x, b.z - a.z) - Math.atan2(b0.x - a0.x, b0.z - a0.z), was = this.real;
      this.real = THREE.MathUtils.clamp(this.real * (a.distanceTo(b) / Math.max(0.02, a0.distanceTo(b0))), 0.22, 1.1);
      this.at.sub(m0).applyAxisAngle(THREE.Object3D.DEFAULT_UP, spin).multiplyScalar(this.real / was).add(m);
      this.turn -= spin;
    } else this.at.add(a).sub(a0);
    this.at.y = Math.max(0.02, this.at.y);
    this.apply();
  }

  /** Let go near a real surface, it comes to rest on it. */
  private settle() {
    const on = this.surfaces.find((s) => Math.abs(s.at.y - this.at.y) < 0.1 && Math.hypot(s.at.x - this.at.x, s.at.z - this.at.z) < s.half + 0.4);
    if (on) { this.at.y = on.at.y; this.apply(); this.stage.fx.sfx.click(); this.stage.onHaptic(0.5, 50); }
  }

  /** Where a sign about the village stands: behind it as the player sees it, facing them (in the play space). */
  sign(out: THREE.Object3D, head: THREE.Vector3) {
    const d = this.v.subVectors(this.at, head).setY(0);
    if (d.lengthSq() < 1e-4) d.set(0, 0, -1);
    out.position.copy(this.at).addScaledVector(d.normalize(), this.real + 0.04);
    out.position.y += 0.2 + this.real * 0.25;
    const a = Math.atan2(head.x - out.position.x, head.z - out.position.z);
    out.rotation.set(-Math.atan2(head.y - out.position.y, Math.hypot(head.x - out.position.x, head.z - out.position.z)) * 0.7, a, 0, 'YXZ');
  }

  /** For looking at it on a flat screen. */
  put(at: THREE.Vector3, turn: number, real: number) { this.at.copy(at); this.turn = turn; this.real = real; this.apply(); }
}
