import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { WorldTreeSpot, Keepout } from './world';

export { RAPIER };

/** One physical chunk: a brick, beam or slab, or a fragment of one that has shattered. */
export interface Piece {
  body: RAPIER.RigidBody;
  index: number; // instance index in its InstancedMesh
  size: THREE.Vector3; // full extents
  mass: number;
  density: number;
  color: THREE.Color;
  home: { p: THREE.Vector3; q: THREE.Quaternion };
  frag: boolean; // true for fragments (they can't shatter again)
  gone: boolean; // shattered original, or a fragment whose slot was recycled
}

export interface Impact { point: THREE.Vector3; strength: number }

/** [from, to, rowFrom, rowTo] in wall-local "along" coordinates */
type Opening = [number, number, number, number];

interface HouseSpec { x: number; z: number; yaw: number; width: number; depth: number; rows: number; roof: string | null; windowRows: [number, number] }

const HOUSES: HouseSpec[] = [
  { x: 0, z: -9, yaw: 0, width: 4.2, depth: 3.0, rows: 8, roof: '#9b4a32', windowRows: [3, 4] },
  { x: -8, z: -4, yaw: Math.PI / 3.2, width: 3.6, depth: 2.7, rows: 7, roof: '#7a5a3a', windowRows: [3, 4] },
  { x: 8, z: -5, yaw: -Math.PI / 3.5, width: 3.6, depth: 3.0, rows: 7, roof: '#8f3d2e', windowRows: [3, 4] },
  // the watchtower: tall, no roof, battlements on top
  { x: 6.5, z: -16, yaw: 0.35, width: 2.4, depth: 2.4, rows: 14, roof: null, windowRows: [8, 9] },
];
const WALL = { x: -4.6, z: -1.2, yaw: 0.5, length: 5.4, rows: 4 };
const HENGE = { x: -5, z: -15.5, radius: 3.2, count: 3 };

export function structureKeepouts(): Keepout[] {
  return [
    ...HOUSES.map((c) => ({ x: c.x, z: c.z, radius: Math.hypot(c.width, c.depth) / 2 + 0.4 })),
    { x: WALL.x, z: WALL.z, radius: WALL.length / 2 + 0.2 },
    { x: HENGE.x, z: HENGE.z, radius: HENGE.radius + 1.2 },
  ];
}

const BRICK_L = 0.6;
const BRICK_H = 0.3;
const BRICK_T = 0.3;
const MAX_STONES = 1200;
const MAX_FRAGS = 420; // oldest fragments are recycled beyond this, which keeps the Quest's frame rate steady
const LINTEL_BEARING = 0.3; // how far a lintel rests on the wall each side of an opening
const BREAK_ACCEL = 900; // impact deceleration (m/s²) above which a stone shatters
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const PLAYER_HALF = 0.55;
const PLAYER_RADIUS = 0.25;
const PLAYER_CENTER = PLAYER_HALF + PLAYER_RADIUS;

export class Physics {
  world!: RAPIER.World;
  stones: Piece[] = [];
  frags: (Piece | null)[] = new Array(MAX_FRAGS).fill(null);
  byCollider = new Map<number, Piece>();
  mesh!: THREE.InstancedMesh;
  fragMesh!: THREE.InstancedMesh;
  /** Hard knocks from the last step, for dust and thud effects. */
  impacts: Impact[] = [];
  /** Places where a stone shattered during the last step. */
  shatters: THREE.Vector3[] = [];
  private nextFrag = 0;
  private events!: RAPIER.EventQueue;
  private controller!: RAPIER.KinematicCharacterController;
  private playerCollider!: RAPIER.Collider;
  private tmpM = new THREE.Matrix4();
  private tmpP = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private v = new THREE.Vector3();

  async init(scene: THREE.Scene, trees: WorldTreeSpot[]) {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.events = new RAPIER.EventQueue(true);

    // Flat ground under the whole playable meadow
    const ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(90, 0.5, 90).setFriction(0.9), ground);

    for (const t of trees) {
      const b = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(t.x, t.height * 0.3, t.z));
      this.world.createCollider(RAPIER.ColliderDesc.cylinder(t.height * 0.3, t.trunkRadius + 0.05), b);
    }

    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_STONES);
    this.fragMesh = new THREE.InstancedMesh(geo, mat, MAX_FRAGS);
    for (const m of [this.mesh, this.fragMesh]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      scene.add(m);
    }
    this.mesh.count = 0;
    const white = new THREE.Color('#fff');
    for (let i = 0; i < MAX_FRAGS; i++) { this.fragMesh.setMatrixAt(i, ZERO); this.fragMesh.setColorAt(i, white); }

    for (const spec of HOUSES) this.buildHouse(spec);
    this.buildWall();
    this.buildHenge();
    this.mesh.instanceColor!.needsUpdate = true;
    this.settle();
    this.syncAll();

    // The player: a capsule that is blocked by the world but never shoves it around.
    // (Membership in group 2, colliding with nothing; the character controller still queries everything.)
    this.playerCollider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(PLAYER_HALF, PLAYER_RADIUS).setCollisionGroups(0x00020000).setTranslation(0, PLAYER_CENTER, 1.5),
    );
    this.controller = this.world.createCharacterController(0.03);
    this.controller.enableAutostep(0.4, 0.15, true);
    this.controller.enableSnapToGround(0.25);
    this.controller.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(50));
  }

  // ---------------------------------------------------------------- building

  private makePiece(p: THREE.Vector3, q: THREE.Quaternion, size: THREE.Vector3, color: THREE.Color, density: number, frag: boolean, asleep: boolean): Piece {
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setRotation(q)
        .setSleeping(asleep) // structures start at rest so hundreds of stacked stones cost nothing until disturbed
        .setLinearDamping(0.05)
        .setAngularDamping(0.2),
    );
    const mass = size.x * size.y * size.z * density;
    const shrink = frag ? 0.003 : 0.004;
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(size.x / 2 - shrink, size.y / 2 - (frag ? shrink : 0), size.z / 2 - shrink)
        .setDensity(density)
        .setFriction(0.8)
        .setRestitution(0.05)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(mass * 220),
      body,
    );
    const piece: Piece = { body, index: 0, size, mass, density, color, home: { p: p.clone(), q: q.clone() }, frag, gone: false };
    this.byCollider.set(collider.handle, piece);
    return piece;
  }

  /** Adds one dynamic box. The centre is given in structure space; `frame` places the structure in the world. */
  private addBox(frame: THREE.Matrix4, frameQ: THREE.Quaternion, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: THREE.Color, density = 2.2) {
    if (this.stones.length >= MAX_STONES) return;
    const p = new THREE.Vector3(cx, cy, cz).applyMatrix4(frame);
    const piece = this.makePiece(p, frameQ, new THREE.Vector3(sx, sy, sz), color, density, false, true);
    piece.index = this.stones.length;
    this.stones.push(piece);
    this.mesh.count = this.stones.length;
    this.mesh.setColorAt(piece.index, color);
  }

  private stoneColor(row: number) {
    return new THREE.Color().setHSL(0.08 + Math.random() * 0.05, 0.1 + Math.random() * 0.12, 0.42 + Math.random() * 0.2 - row * 0.006);
  }

  /** Lay one course of bricks along a wall, cutting around openings and adding lintels above them. */
  private course(frame: THREE.Matrix4, frameQ: THREE.Quaternion, along: 'x' | 'z', fixed: number, from: number, to: number, row: number, offset: number, openings: Opening[]) {
    const y = BRICK_H / 2 + row * BRICK_H;
    for (const o of openings) {
      if (row !== o[3] + 1) continue;
      const len = o[1] - o[0] + LINTEL_BEARING * 2;
      const mid = (o[0] + o[1]) / 2;
      const col = new THREE.Color().setHSL(0.08, 0.45, 0.3 + Math.random() * 0.05);
      if (along === 'x') this.addBox(frame, frameQ, mid, y, fixed, len, BRICK_H, BRICK_T, col, 0.9);
      else this.addBox(frame, frameQ, fixed, y, mid, BRICK_T, BRICK_H, len, col, 0.9);
    }
    const cuts: [number, number][] = [];
    for (let a = from - offset; a < to; a += BRICK_L) {
      const s = Math.max(a, from);
      const e = Math.min(a + BRICK_L, to);
      if (e - s > 0.01) cuts.push([s, e]);
    }
    for (const [s0, e0] of cuts) {
      const pieces: [number, number][] = [[s0, e0]];
      for (const o of openings) {
        // the opening itself, and above it the span taken by a wooden lintel
        const isLintel = row === o[3] + 1;
        if (!isLintel && (row < o[2] || row > o[3])) continue;
        const c0 = isLintel ? o[0] - LINTEL_BEARING : o[0];
        const c1 = isLintel ? o[1] + LINTEL_BEARING : o[1];
        for (let i = pieces.length - 1; i >= 0; i--) {
          const [ps, pe] = pieces[i];
          if (pe <= c0 || ps >= c1) continue;
          pieces.splice(i, 1);
          if (ps < c0) pieces.push([ps, c0]);
          if (pe > c1) pieces.push([c1, pe]);
        }
      }
      for (const [s, e] of pieces) {
        const len = e - s;
        if (len < 0.12) continue;
        const mid = (s + e) / 2;
        const col = this.stoneColor(row);
        if (along === 'x') this.addBox(frame, frameQ, mid, y, fixed, len, BRICK_H, BRICK_T, col);
        else this.addBox(frame, frameQ, fixed, y, mid, BRICK_T, BRICK_H, len, col);
      }
    }
  }

  private frameOf(x: number, z: number, yaw: number) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    return { q, m: new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1, 1, 1)) };
  }

  private buildHouse(spec: HouseSpec) {
    const { q: frameQ, m: frame } = this.frameOf(spec.x, spec.z, spec.yaw);
    const W = spec.width;
    const D = spec.depth;
    const door: Opening = [-0.45, 0.45, 0, 4];
    const window: Opening = [-0.35, 0.35, spec.windowRows[0], spec.windowRows[1]];

    for (let row = 0; row < spec.rows; row++) {
      const off = row % 2 ? BRICK_L / 2 : 0; // running bond
      const frontOwnsCorners = row % 2 === 0; // corners interlock row by row
      const halfW = W / 2;
      const halfD = D / 2;
      const fx0 = frontOwnsCorners ? -halfW - BRICK_T / 2 : -halfW + BRICK_T / 2;
      const sz0 = frontOwnsCorners ? -halfD + BRICK_T / 2 : -halfD - BRICK_T / 2;
      this.course(frame, frameQ, 'x', halfD, fx0, -fx0, row, off, [door]); // front wall, facing +z
      this.course(frame, frameQ, 'x', -halfD, fx0, -fx0, row, off, []); // back wall
      this.course(frame, frameQ, 'z', -halfW, sz0, -sz0, row, off, [window]);
      this.course(frame, frameQ, 'z', halfW, sz0, -sz0, row, off, [window]);
    }

    const topY = spec.rows * BRICK_H;
    if (!spec.roof) {
      // battlements: every other brick around the top
      const y = topY + BRICK_H / 2;
      for (const [along, fixed, half] of [['x', D / 2, W / 2], ['x', -D / 2, W / 2], ['z', -W / 2, D / 2 - BRICK_L], ['z', W / 2, D / 2 - BRICK_L]] as ['x' | 'z', number, number][]) {
        for (let a = -half; a <= half + 0.01; a += BRICK_L * 2) {
          if (along === 'x') this.addBox(frame, frameQ, a, y, fixed, BRICK_L, BRICK_H, BRICK_T, this.stoneColor(spec.rows));
          else this.addBox(frame, frameQ, fixed, y, a, BRICK_T, BRICK_H, BRICK_L, this.stoneColor(spec.rows));
        }
      }
      return;
    }

    // Roof: a deck of beams resting on front and back walls, then a stepped gable of slabs.
    const beamColor = () => new THREE.Color().setHSL(0.08, 0.45, 0.32 + Math.random() * 0.06);
    const beamW = 0.42;
    const deckLen = D + BRICK_T + 0.3;
    const nBeams = Math.ceil((W + BRICK_T) / beamW);
    const deckStart = -(nBeams * beamW) / 2;
    for (let i = 0; i < nBeams; i++) {
      this.addBox(frame, frameQ, deckStart + beamW * (i + 0.5), topY + 0.08, 0, beamW - 0.01, 0.16, deckLen, beamColor(), 0.35);
    }
    const roofCol = new THREE.Color(spec.roof);
    const slabH = 0.22;
    const roofW = nBeams * beamW + 0.2;
    let depth = deckLen - 0.1;
    for (let layer = 0; depth > 0.3; layer++) {
      const y = topY + 0.16 + slabH / 2 + layer * slabH;
      const n = 3;
      for (let i = 0; i < n; i++) {
        const len = roofW / n;
        const col = roofCol.clone().offsetHSL(0, 0, (Math.random() - 0.5) * 0.06 + layer * 0.015);
        this.addBox(frame, frameQ, -roofW / 2 + len * (i + 0.5), y, 0, len - 0.01, slabH, depth, col, 0.3);
      }
      depth -= 0.72;
    }
  }

  private buildWall() {
    const { q, m } = this.frameOf(WALL.x, WALL.z, WALL.yaw);
    const half = WALL.length / 2;
    for (let row = 0; row < WALL.rows; row++) this.course(m, q, 'x', 0, -half, half, row, row % 2 ? BRICK_L / 2 : 0, []);
    // flat cap stones
    for (let a = -half + 0.45; a < half; a += 0.9) {
      this.addBox(m, q, a, WALL.rows * BRICK_H + 0.06, 0, 0.88, 0.12, 0.42, this.stoneColor(0).offsetHSL(0, 0, -0.08));
    }
  }

  /** A ring of standing stones: pairs of pillars with a heavy lintel across each. */
  private buildHenge() {
    for (let i = 0; i < HENGE.count; i++) {
      const ang = -Math.PI / 2 + (i - (HENGE.count - 1) / 2) * 0.95;
      const cx = HENGE.x + Math.cos(ang) * HENGE.radius;
      const cz = HENGE.z + Math.sin(ang) * HENGE.radius;
      const { q, m } = this.frameOf(cx, cz, -ang + Math.PI / 2);
      const grey = () => new THREE.Color().setHSL(0.6, 0.04, 0.4 + Math.random() * 0.12);
      for (const side of [-0.75, 0.75]) {
        for (let k = 0; k < 4; k++) this.addBox(m, q, side, 0.3 + k * 0.6, 0, 0.5, 0.6, 0.5, grey(), 2.4);
      }
      this.addBox(m, q, 0, 2.4 + 0.2, 0, 2.2, 0.4, 0.6, grey(), 2.4);
    }
  }

  /**
   * Stacked stones compress a little when the simulation first runs. Let that happen
   * during loading, then treat the settled pose as "home" so nothing visibly sags.
   */
  private settle() {
    this.world.timestep = 1 / 60;
    for (const s of this.stones) s.body.wakeUp();
    for (let i = 0; i < 150; i++) this.world.step();
    for (const s of this.stones) {
      const t = s.body.translation();
      const r = s.body.rotation();
      s.home.p.set(t.x, t.y, t.z);
      s.home.q.set(r.x, r.y, r.z, r.w);
      s.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      s.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      s.body.sleep();
    }
  }

  /** Puts every stone back where it was built, at rest, and clears all rubble. */
  restore() {
    for (let i = 0; i < MAX_FRAGS; i++) this.freeFrag(i);
    this.fragMesh.instanceMatrix.needsUpdate = true;
    for (const s of this.stones) {
      if (s.gone) { s.gone = false; s.body.setEnabled(true); }
      s.body.setTranslation(s.home.p, false);
      s.body.setRotation(s.home.q, false);
      s.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      s.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      s.body.setGravityScale(1, false);
      s.body.sleep();
    }
    this.syncAll();
  }

  // ---------------------------------------------------------------- stepping

  step(dt: number) {
    this.world.timestep = Math.min(Math.max(dt, 1 / 120), 1 / 40);
    this.world.step(this.events);
    this.impacts.length = 0;
    this.shatters.length = 0;
    const toBreak: Piece[] = [];
    this.events.drainContactForceEvents((ev) => {
      const f = ev.totalForceMagnitude();
      for (const h of [ev.collider1(), ev.collider2()]) {
        const piece = this.byCollider.get(h);
        if (!piece || piece.gone) continue;
        const accel = f / piece.mass;
        if (this.impacts.length < 6) {
          const t = piece.body.translation();
          this.impacts.push({ point: new THREE.Vector3(t.x, t.y, t.z), strength: Math.min(accel / BREAK_ACCEL, 2) });
        }
        if (!piece.frag && accel > BREAK_ACCEL && toBreak.length < 3 && !toBreak.includes(piece)) toBreak.push(piece);
      }
    });
    for (const p of toBreak) {
      const t = p.body.translation();
      this.shatters.push(new THREE.Vector3(t.x, t.y, t.z));
      this.fracture(p);
    }
    this.sync(false);
  }

  syncAll() { this.sync(true); }

  private sync(all: boolean) {
    let dirty = false;
    for (const s of this.stones) {
      if (s.gone) { if (all) { this.mesh.setMatrixAt(s.index, ZERO); dirty = true; } continue; }
      if (!all && s.body.isSleeping()) continue;
      const t = s.body.translation();
      const r = s.body.rotation();
      // stones that fly off the world are parked far below and frozen
      if (t.y < -20) { s.body.setTranslation({ x: s.home.p.x, y: -50, z: s.home.p.z }, false); s.body.sleep(); }
      this.tmpM.compose(this.tmpP.set(t.x, t.y, t.z), this.tmpQ.set(r.x, r.y, r.z, r.w), s.size);
      this.mesh.setMatrixAt(s.index, this.tmpM);
      dirty = true;
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
    dirty = false;
    for (let i = 0; i < MAX_FRAGS; i++) {
      const f = this.frags[i];
      if (!f || (!all && f.body.isSleeping())) continue;
      const t = f.body.translation();
      if (t.y < -20) { this.freeFrag(i); dirty = true; continue; }
      const r = f.body.rotation();
      this.tmpM.compose(this.tmpP.set(t.x, t.y, t.z), this.tmpQ.set(r.x, r.y, r.z, r.w), f.size);
      this.fragMesh.setMatrixAt(i, this.tmpM);
      dirty = true;
    }
    if (dirty) this.fragMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- shattering

  private freeFrag(i: number) {
    const f = this.frags[i];
    if (!f) return;
    f.gone = true;
    for (let c = 0; c < f.body.numColliders(); c++) this.byCollider.delete(f.body.collider(c).handle);
    this.world.removeRigidBody(f.body);
    this.frags[i] = null;
    this.fragMesh.setMatrixAt(i, ZERO);
  }

  /**
   * Breaks a stone into smaller chunks that keep its motion. `fine` = false splits it
   * into just two halves (used by clean cuts). Returns the new fragments.
   */
  fracture(p: Piece, fine = true): Piece[] {
    if (p.frag || p.gone) return [];
    const dims = [p.size.x, p.size.y, p.size.z];
    const order = [0, 1, 2].sort((a, b) => dims[b] - dims[a]);
    const n = [1, 1, 1];
    n[order[0]] = fine && dims[order[0]] > 0.9 ? 3 : 2;
    if (fine && dims[order[1]] >= 0.25) n[order[1]] = 2;
    // cut planes, nudged off-centre so the chunks look irregular
    const bounds = dims.map((d, axis) => {
      const b = [-d / 2];
      for (let i = 1; i < n[axis]; i++) b.push(-d / 2 + (d * (i + (Math.random() - 0.5) * 0.35)) / n[axis]);
      b.push(d / 2);
      return b;
    });
    const t = p.body.translation();
    const r = p.body.rotation();
    const lv = p.body.linvel();
    const av = p.body.angvel();
    const q = new THREE.Quaternion(r.x, r.y, r.z, r.w);
    const origin = new THREE.Vector3(t.x, t.y, t.z);
    const w = new THREE.Vector3(av.x, av.y, av.z);
    p.gone = true;
    p.body.setEnabled(false);
    this.mesh.setMatrixAt(p.index, ZERO);
    this.mesh.instanceMatrix.needsUpdate = true;

    const out: Piece[] = [];
    for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
      const lo = [bounds[0][i], bounds[1][j], bounds[2][k]];
      const hi = [bounds[0][i + 1], bounds[1][j + 1], bounds[2][k + 1]];
      const size = new THREE.Vector3(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
      const offset = new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2).applyQuaternion(q);
      const color = p.color.clone().offsetHSL(0, 0, -0.05 - Math.random() * 0.08); // the inside of a stone is darker
      const slot = this.nextFrag;
      this.nextFrag = (this.nextFrag + 1) % MAX_FRAGS;
      this.freeFrag(slot);
      const f = this.makePiece(origin.clone().add(offset), q, size, color, p.density, true, false);
      f.index = slot;
      // carry the parent's motion, including spin
      const spin = new THREE.Vector3().crossVectors(w, offset);
      f.body.setLinvel({ x: lv.x + spin.x, y: lv.y + spin.y, z: lv.z + spin.z }, true);
      f.body.setAngvel(av, true);
      this.frags[slot] = f;
      this.fragMesh.setColorAt(slot, color);
      out.push(f);
    }
    this.fragMesh.instanceColor!.needsUpdate = true;
    return out;
  }

  /** Calls back for every piece that currently exists (whole stones and fragments). */
  forEachActive(cb: (p: Piece, x: number, y: number, z: number) => void) {
    for (const s of this.stones) {
      if (s.gone) continue;
      const t = s.body.translation();
      cb(s, t.x, t.y, t.z);
    }
    for (const f of this.frags) {
      if (!f) continue;
      const t = f.body.translation();
      cb(f, t.x, t.y, t.z);
    }
  }

  // ---------------------------------------------------------------- queries and forces

  /** Ray cast that reports the piece (if any) and the hit point. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, dynamicOnly = false) {
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.world.castRay(ray, maxDist, true, dynamicOnly ? RAPIER.QueryFilterFlags.EXCLUDE_FIXED : undefined, undefined, this.playerCollider);
    if (!hit) return null;
    const point = origin.clone().addScaledVector(dir, hit.timeOfImpact);
    return { point, distance: hit.timeOfImpact, piece: this.byCollider.get(hit.collider.handle) ?? null };
  }

  /** Shatter the stones nearest the centre, then blow everything nearby outward. */
  explode(center: THREE.Vector3, radius: number, strength: number, breakRadius = 0, maxBreak = 10) {
    if (breakRadius > 0) {
      const near: { p: Piece; d: number }[] = [];
      for (const s of this.stones) {
        if (s.gone) continue;
        const t = s.body.translation();
        const d = Math.hypot(t.x - center.x, t.y - center.y, t.z - center.z);
        if (d < breakRadius) near.push({ p: s, d });
      }
      near.sort((a, b) => a.d - b.d);
      for (let i = 0; i < Math.min(maxBreak, near.length); i++) this.fracture(near[i].p);
    }
    const v = this.v;
    this.forEachActive((p, x, y, z) => {
      v.set(x - center.x, y - center.y, z - center.z);
      const d = v.length();
      if (d > radius) return;
      const fall = 1 - d / radius;
      if (d > 0.001) v.divideScalar(d); else v.set(0, 1, 0);
      v.y += 0.45; // lift things up a little, it reads better than a flat shove
      v.normalize().multiplyScalar(strength * fall * p.mass);
      p.body.applyImpulse(v, true);
      const big = Math.max(p.size.x, p.size.y, p.size.z);
      const spin = p.mass * big * big * 0.15 * strength * fall;
      p.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * spin, y: (Math.random() - 0.5) * spin, z: (Math.random() - 0.5) * spin }, true);
    });
  }

  /** Shove pieces inside a cone in front of `origin` along `dir`. */
  push(origin: THREE.Vector3, dir: THREE.Vector3, range: number, coneDeg: number, strength: number) {
    const cosCone = Math.cos(THREE.MathUtils.degToRad(coneDeg));
    const v = this.v;
    this.forEachActive((p, x, y, z) => {
      v.set(x - origin.x, y - origin.y, z - origin.z);
      const d = v.length();
      if (d > range || d < 0.01) return;
      v.divideScalar(d);
      if (v.dot(dir) < cosCone) return;
      const fall = 1 - (d / range) * 0.7;
      v.lerp(dir, 0.6).normalize();
      v.y += 0.15;
      p.body.applyImpulse(v.multiplyScalar(strength * fall * p.mass), true);
    });
  }

  /**
   * A thin blade sweeping forward: every stone the plane passes through between
   * distance d0 and d1 is split in two. Returns where the cuts happened.
   */
  cut(origin: THREE.Vector3, dir: THREE.Vector3, normal: THREE.Vector3, d0: number, d1: number, halfWidth: number, budget: number) {
    const side = new THREE.Vector3().crossVectors(dir, normal);
    const cuts: THREE.Vector3[] = [];
    const rel = this.v;
    for (const s of this.stones) {
      if (s.gone || cuts.length >= budget) continue;
      const t = s.body.translation();
      rel.set(t.x - origin.x, t.y - origin.y, t.z - origin.z);
      const along = rel.dot(dir);
      if (along < d0 - 0.3 || along > d1 + 0.3) continue;
      const h = rel.dot(normal);
      const reach = (Math.abs(normal.x) * s.size.x + Math.abs(normal.y) * s.size.y + Math.abs(normal.z) * s.size.z) * 0.5;
      if (Math.abs(h) > Math.max(reach, 0.12)) continue;
      if (Math.abs(rel.dot(side)) > halfWidth) continue;
      cuts.push(new THREE.Vector3(t.x, t.y, t.z));
      for (const f of this.fracture(s, false)) {
        const ft = f.body.translation();
        const sgn = (ft.x - origin.x) * normal.x + (ft.y - origin.y) * normal.y + (ft.z - origin.z) * normal.z > 0 ? 1 : -1;
        f.body.applyImpulse({ x: (dir.x * 1.6 + normal.x * sgn * 0.5) * f.mass, y: (dir.y * 1.6 + normal.y * sgn * 0.5) * f.mass, z: (dir.z * 1.6 + normal.z * sgn * 0.5) * f.mass }, true);
      }
    }
    return cuts;
  }

  /** Pull pieces toward a point with a swirl, as a gravity well does. Call every frame. */
  attract(center: THREE.Vector3, radius: number, strength: number, dt: number) {
    const v = this.v;
    this.forEachActive((p, x, y, z) => {
      v.set(center.x - x, center.y - y, center.z - z);
      const d = v.length();
      if (d > radius || d < 0.05) return;
      v.divideScalar(d);
      const pull = strength * (0.35 + 0.65 * (1 - d / radius));
      // tangential swirl around the vertical axis
      const tx = -v.z;
      const tz = v.x;
      const m = p.mass * dt;
      p.body.applyImpulse({ x: (v.x * pull + tx * pull * 0.55) * m, y: (v.y * pull + 9.81 * 0.9) * m, z: (v.z * pull + tz * pull * 0.55) * m }, true);
      if (d < 1.2) {
        const lv = p.body.linvel();
        p.body.setLinvel({ x: lv.x * 0.9, y: lv.y * 0.9, z: lv.z * 0.9 }, true);
      }
    });
  }

  /** Picks a chain of nearby pieces starting at `start`, each hop at most `hop` metres. */
  chain(start: THREE.Vector3, hops: number, hop: number): { piece: Piece; pos: THREE.Vector3 }[] {
    const all: { piece: Piece; pos: THREE.Vector3; used: boolean }[] = [];
    this.forEachActive((p, x, y, z) => {
      if (Math.abs(x - start.x) < hop * hops && Math.abs(z - start.z) < hop * hops) all.push({ piece: p, pos: new THREE.Vector3(x, y, z), used: false });
    });
    const out: { piece: Piece; pos: THREE.Vector3 }[] = [];
    let from = start;
    for (let i = 0; i < hops; i++) {
      let best = -1;
      let bestD = hop;
      for (let k = 0; k < all.length; k++) {
        if (all[k].used) continue;
        const d = all[k].pos.distanceTo(from);
        // skip immediate neighbours after the first hop so the arc visibly jumps
        if (d < bestD && (i === 0 || d > 0.5)) { bestD = d; best = k; }
      }
      if (best < 0) break;
      all[best].used = true;
      out.push(all[best]);
      from = all[best].pos;
    }
    return out;
  }

  // ---------------------------------------------------------------- the player

  /**
   * Moves the player's capsule by `delta`, sliding along walls and stepping over
   * rubble. `feet` is where the player stands now. Returns the movement that fits.
   */
  movePlayer(feet: THREE.Vector3, delta: THREE.Vector3) {
    this.playerCollider.setTranslation({ x: feet.x, y: feet.y + PLAYER_CENTER + 0.03, z: feet.z });
    this.controller.computeColliderMovement(this.playerCollider, delta);
    const m = this.controller.computedMovement();
    return { move: new THREE.Vector3(m.x, m.y, m.z), grounded: this.controller.computedGrounded() };
  }
}
