import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { pieceMaterial, TILE, TILE_M } from './atlas';
import type { Wedge } from './slice';
import type { Tree } from './world';

export { RAPIER };

/**
 * Everything solid in the world is a "piece": a box with a texture tile.
 * Buildings are made of pieces that stay frozen in place (costing nothing) until
 * something hits them or the pieces holding them up are gone; then they become
 * real physics bodies and fall, slide, shatter and pile up.
 */
export type PieceKind = 'fixed' | 'dynamic' | 'kinematic';
export type HitKind = 'blast' | 'cut' | 'beam' | 'bolt' | 'impact';

/** Something alive that is built out of pieces (a golem, the colossus...). */
export interface PieceOwner {
  hit(piece: Piece, damage: number, kind: HitKind, at: THREE.Vector3, dir?: THREE.Vector3): void;
}

export interface Piece {
  body: RAPIER.RigidBody;
  index: number; // slot in the instanced mesh
  size: THREE.Vector3;
  radius: number;
  /** Where the piece is right now (kept up to date so nothing has to ask the physics engine). */
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  mass: number;
  density: number;
  tile: number;
  fit: boolean;
  glow: number;
  tint: THREE.Color;
  uvOff: THREE.Vector3;
  home: { p: THREE.Vector3; q: THREE.Quaternion };
  kind: PieceKind;
  /** Too small to shatter again. */
  frag: boolean;
  /** Made during play (rubble, cut halves, enemies); removed by restore. */
  temp: boolean;
  gone: boolean;
  supports: Piece[];
  dependents: Piece[];
  nSupports: number;
  grounded: boolean;
  structure: number;
  owner: PieceOwner | null;
  born: number;
  /** When a power last threw this piece (only thrown rubble hurts enemies). */
  thrown: number;
  window: boolean;
  windowHome: boolean;
  locked: boolean;
  pending: boolean;
  lower: boolean; // the still-standing half of a cut piece
}

export interface PieceSpec {
  p: THREE.Vector3;
  q?: THREE.Quaternion;
  size: THREE.Vector3;
  tile: number;
  fit?: boolean;
  glow?: number;
  tint?: THREE.Color;
  uvOff?: THREE.Vector3;
  density?: number;
  kind?: PieceKind;
  temp?: boolean;
  structure?: number;
  owner?: PieceOwner | null;
  frag?: boolean;
  /** Drawn as a hole onto the real room (mixed reality) until it breaks loose. */
  window?: boolean;
  /** Can't be knocked loose, broken or cut (the real floor). */
  locked?: boolean;
}

export interface Impact { point: THREE.Vector3; strength: number }
export interface ExplodeOpts { breakRadius?: number; maxBreak?: number; damage?: number; release?: number; lift?: number; /** Pieces this close are destroyed outright. */ vaporize?: number; /** Pieces with this tile are left alone. */ spare?: number }

const CAP = 6400;
const BREAK_ACCEL = 700; // impact deceleration (m/s²) above which a loose piece shatters
const RELEASE_ACCEL = 260; // ...above which a frozen piece is knocked loose
const PLAYER_HALF = 0.55;
const PLAYER_RADIUS = 0.25;
const PLAYER_CENTER = PLAYER_HALF + PLAYER_RADIUS;
const IDENTITY = new THREE.Quaternion();
const WHITE = new THREE.Color('#ffffff');
const ZERO = { x: 0, y: 0, z: 0 };

export class Physics {
  world!: RAPIER.World;
  mesh!: THREE.InstancedMesh;
  /** The pieces the village was built from (they come back on restore). */
  readonly pieces: Piece[] = [];
  /** Every piece that exists right now. */
  readonly live = new Set<Piece>();
  /** Pieces that can move (loose rubble and enemy parts). */
  readonly loose = new Set<Piece>();
  /** Hard knocks from the last step, for dust and thuds. */
  impacts: Impact[] = [];
  /** Places where something shattered during the last step. */
  shatters: THREE.Vector3[] = [];
  /** Places where part of a building just lost its support and started to fall. */
  collapses: THREE.Vector3[] = [];
  /** How many bodies moved in the last step. */
  awake = 0;
  time = 0;
  /** Loose rubble beyond this many pieces is recycled, oldest first. */
  maxTemp = 700;

  private byCollider = new Map<number, Piece>();
  private byStructure = new Map<number, Piece[]>();
  private nextStructure = 0;
  private free: number[] = [];
  private high = 0;
  private fifo: Piece[] = [];
  private fifoHead = 0;
  private tempCount = 0;
  private pendingList: { p: Piece; at: number }[] = [];
  private events!: RAPIER.EventQueue;
  private controller!: RAPIER.KinematicCharacterController;
  private playerCollider!: RAPIER.Collider;
  private groundBody!: RAPIER.RigidBody;
  private groundCollider: RAPIER.Collider | null = null;
  private treeColliders = new Map<Tree, RAPIER.Collider>();
  private aTile!: THREE.InstancedBufferAttribute;
  private aUvOff!: THREE.InstancedBufferAttribute;
  private dirtyLo = Infinity;
  private dirtyHi = -1;
  private attrDirty = false;
  private colorDirty = false;
  private frameNo = 0;
  private tmpM = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private ex = new THREE.Vector3();
  private ey = new THREE.Vector3();
  private ez = new THREE.Vector3();

  async init(scene: THREE.Scene, atlas: THREE.DataArrayTexture) {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.events = new RAPIER.EventQueue(true);

    // The middle of the map gets a height field (so craters are real); around it, flat slabs,
    // and far below, a floor that catches anything that slips through.
    this.groundBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    for (const [x, z, hx, hz] of [[0, 160, 260, 100], [0, -160, 260, 100], [160, 0, 100, 60], [-160, 0, 100, 60]]) {
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 0.5, hz).setTranslation(x, -0.5, z).setFriction(0.9), this.groundBody);
    }
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(300, 0.5, 300).setTranslation(0, -4.2, 0).setFriction(0.9), this.groundBody);

    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.aTile = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
    this.aUvOff = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
    geo.setAttribute('aTile', this.aTile);
    geo.setAttribute('aUvOff', this.aUvOff);
    this.mesh = new THREE.InstancedMesh(geo, pieceMaterial(atlas), CAP);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    (this.mesh.instanceMatrix.array as Float32Array).fill(0);
    this.mesh.setColorAt(0, WHITE);
    this.mesh.count = 0;
    scene.add(this.mesh);

    // The player: a capsule that is blocked by the world but never shoves it around.
    this.playerCollider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(PLAYER_HALF, PLAYER_RADIUS).setCollisionGroups(0x00020000).setTranslation(0, PLAYER_CENTER, 0),
    );
    this.controller = this.world.createCharacterController(0.03);
    this.controller.enableAutostep(0.45, 0.15, true);
    this.controller.enableSnapToGround(0.3);
    this.controller.setMaxSlopeClimbAngle(THREE.MathUtils.degToRad(52));
  }

  // ---------------------------------------------------------------- ground and trees

  /** Replace the ground collider (called at start and whenever a crater changes the terrain). */
  setGround(heights: Float32Array, cells: number, size: number) {
    if (this.groundCollider) this.world.removeCollider(this.groundCollider, true);
    this.groundCollider = this.world.createCollider(
      RAPIER.ColliderDesc.heightfield(cells, cells, heights, { x: size, y: 1, z: size }).setFriction(0.9),
      this.groundBody,
    );
  }

  addTree(t: Tree) {
    if (this.treeColliders.has(t)) return;
    const h = t.height * 0.32;
    this.treeColliders.set(t, this.world.createCollider(RAPIER.ColliderDesc.cylinder(h, 0.22 * t.scale).setTranslation(t.x, t.y + h, t.z), this.groundBody));
  }

  removeTree(t: Tree) {
    const c = this.treeColliders.get(t);
    if (!c) return;
    this.world.removeCollider(c, true);
    this.treeColliders.delete(t);
  }

  // ---------------------------------------------------------------- making and removing pieces

  newStructure() { return this.nextStructure++; }

  /** Ground level used when deciding which pieces stand on the ground (the room in mixed reality sits on a slope). */
  floorY = 0;

  /** Turns the "hole onto the real room" look of a piece on or off. */
  private setWindow(p: Piece, on: boolean) {
    if (p.window === on) return;
    p.window = on;
    if (!on) this.ghost(p);
    this.aTile.setZ(p.index, on ? -1 : p.glow);
    this.attrDirty = true;
  }

  /**
   * Places where a piece of the real room has been knocked away since the game
   * loop last emptied this list. The room draws over them, so the real thing
   * (which is of course still standing there) no longer shows.
   */
  readonly ghosts: { pos: THREE.Vector3; quat: THREE.Quaternion; size: THREE.Vector3 }[] = [];
  private ghost(p: Piece) { this.ghosts.push({ pos: p.pos.clone(), quat: p.quat.clone(), size: p.size.clone() }); }

  /** Takes permanent pieces out of the world for good (leaving the mixed-reality room). */
  discard(list: Piece[]) {
    const set = new Set(list);
    for (const p of list) {
      if (!p.gone) {
        p.gone = true;
        this.live.delete(p);
        this.loose.delete(p);
        (this.mesh.instanceMatrix.array as Float32Array).fill(0, p.index * 16, p.index * 16 + 16);
        this.touch(p.index);
      }
      for (let c = 0; c < p.body.numColliders(); c++) this.byCollider.delete(p.body.collider(c).handle);
      this.world.removeRigidBody(p.body);
      this.free.push(p.index);
      this.byStructure.delete(p.structure);
    }
    for (let i = this.pieces.length - 1; i >= 0; i--) if (set.has(this.pieces[i])) this.pieces.splice(i, 1);
    this.flush();
  }

  add(s: PieceSpec): Piece {
    const kind = s.kind ?? 'fixed';
    const temp = s.temp ?? false;
    if (this.free.length === 0 && this.high >= CAP) this.recycle(8);
    const index = this.free.length ? this.free.pop()! : Math.min(this.high++, CAP - 1);
    const q = s.q ?? IDENTITY;
    const desc = kind === 'fixed' ? RAPIER.RigidBodyDesc.fixed() : kind === 'dynamic' ? RAPIER.RigidBodyDesc.dynamic() : RAPIER.RigidBodyDesc.kinematicPositionBased();
    desc.setTranslation(s.p.x, s.p.y, s.p.z).setRotation(q).setLinearDamping(0.04).setAngularDamping(0.3);
    const body = this.world.createRigidBody(desc);
    const density = s.density ?? 2;
    const size = s.size;
    const mass = size.x * size.y * size.z * density;
    const shrink = 0.004;
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(Math.max(0.012, size.x / 2 - shrink), Math.max(0.012, size.y / 2 - shrink), Math.max(0.012, size.z / 2 - shrink))
        .setDensity(density)
        .setFriction(0.7)
        .setRestitution(0.04)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(s.owner ? 40 : mass * 200),
      body,
    );
    const piece: Piece = {
      body, index, size, radius: size.length() * 0.5, pos: s.p.clone(), quat: q.clone(), mass, density,
      tile: s.tile, fit: !!s.fit, glow: s.glow ?? 0, tint: s.tint ?? WHITE, uvOff: s.uvOff ?? new THREE.Vector3(),
      home: { p: s.p.clone(), q: q.clone() }, kind, frag: s.frag ?? Math.max(size.x, size.y, size.z) < 0.5, temp, gone: false,
      supports: [], dependents: [], nSupports: 0, grounded: false, structure: s.structure ?? -1, owner: s.owner ?? null,
      born: this.time, thrown: -99, pending: false, lower: false, window: !!s.window, windowHome: !!s.window && !temp, locked: !!s.locked,
    };
    this.byCollider.set(collider.handle, piece);
    this.live.add(piece);
    if (kind !== 'fixed') this.loose.add(piece);
    if (!temp) {
      this.pieces.push(piece);
      if (piece.structure >= 0) {
        let list = this.byStructure.get(piece.structure);
        if (!list) this.byStructure.set(piece.structure, (list = []));
        list.push(piece);
      }
    } else if (kind === 'dynamic' && !piece.owner) this.enqueue(piece);
    this.aTile.setXYZ(index, piece.tile, piece.fit ? 1 : 0, piece.window ? -1 : piece.glow);
    this.aUvOff.setXYZ(index, piece.uvOff.x, piece.uvOff.y, piece.uvOff.z);
    this.mesh.setColorAt(index, piece.tint);
    this.attrDirty = true;
    if (index >= this.mesh.count) this.mesh.count = index + 1;
    this.write(piece);
    return piece;
  }

  private enqueue(p: Piece) {
    this.fifo.push(p);
    this.tempCount++;
    if (this.tempCount > this.maxTemp) this.recycle(this.tempCount - this.maxTemp);
  }

  /** Frees the oldest loose rubble. */
  private recycle(n: number) {
    while (n > 0 && this.fifoHead < this.fifo.length) {
      const p = this.fifo[this.fifoHead++];
      if (p.gone) continue;
      this.remove(p);
      n--;
    }
    if (this.fifoHead > 2000) { this.fifo.splice(0, this.fifoHead); this.fifoHead = 0; }
  }

  /** The piece stops existing. Whatever rested on it is told. */
  remove(p: Piece) {
    if (p.gone) return;
    p.gone = true;
    if (p.window && p.kind === 'fixed') this.ghost(p);
    this.live.delete(p);
    this.loose.delete(p);
    (this.mesh.instanceMatrix.array as Float32Array).fill(0, p.index * 16, p.index * 16 + 16);
    this.touch(p.index);
    if (p.temp) {
      if (p.kind === 'dynamic' && !p.owner) this.tempCount--;
      for (let c = 0; c < p.body.numColliders(); c++) this.byCollider.delete(p.body.collider(c).handle);
      this.world.removeRigidBody(p.body);
      this.free.push(p.index);
      if (p.lower) for (const s of p.supports) { const i = s.dependents.indexOf(p); if (i >= 0) s.dependents.splice(i, 1); }
    } else {
      p.body.setEnabled(false);
    }
    this.lostSupport(p);
  }

  /** Recolours a piece (enemies flash when hit, turn blue when frozen). */
  tint(p: Piece, color: THREE.Color) {
    if (p.gone) return;
    this.mesh.setColorAt(p.index, color);
    this.colorDirty = true;
  }

  private touch(index: number) {
    if (index < this.dirtyLo) this.dirtyLo = index;
    if (index > this.dirtyHi) this.dirtyHi = index;
  }

  private write(p: Piece) {
    this.tmpM.compose(p.pos, p.quat, p.size).toArray(this.mesh.instanceMatrix.array as Float32Array, p.index * 16);
    this.touch(p.index);
  }

  /** Works out which pieces hold which others up. Call once after the village is built. */
  buildSupports(only?: Set<number>) {
    const h = new THREE.Vector3();
    const m3 = new THREE.Matrix3();
    for (const [id, list] of this.byStructure) {
      if (only && !only.has(id)) continue;
      const bb = list.map((p) => {
        m3.setFromMatrix4(this.tmpM.makeRotationFromQuaternion(p.quat));
        const e = m3.elements;
        h.copy(p.size).multiplyScalar(0.5);
        const hx = Math.abs(e[0]) * h.x + Math.abs(e[3]) * h.y + Math.abs(e[6]) * h.z;
        const hy = Math.abs(e[1]) * h.x + Math.abs(e[4]) * h.y + Math.abs(e[7]) * h.z;
        const hz = Math.abs(e[2]) * h.x + Math.abs(e[5]) * h.y + Math.abs(e[8]) * h.z;
        return { x0: p.pos.x - hx, x1: p.pos.x + hx, y0: p.pos.y - hy, y1: p.pos.y + hy, z0: p.pos.z - hz, z1: p.pos.z + hz, cy: p.pos.y };
      });
      for (let i = 0; i < list.length; i++) {
        const A = list[i], a = bb[i];
        if (A.kind !== 'fixed') continue;
        A.grounded = a.y0 < this.floorY + 0.12;
        if (A.grounded) continue;
        for (let j = 0; j < list.length; j++) {
          if (i === j) continue;
          const B = list[j], b = bb[j];
          if (B.kind !== 'fixed' || b.cy >= a.cy - 0.02 || b.y1 < a.y0 - 0.12) continue;
          if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) < 0.03 || Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) < 0.03) continue;
          A.supports.push(B);
          B.dependents.push(A);
        }
        // nothing underneath (an arch stone, a fence rail, a hanging sign): it hangs on its neighbours instead
        if (A.supports.length === 0) {
          for (let j = 0; j < list.length; j++) {
            if (i === j) continue;
            const B = list[j], b = bb[j];
            if (B.kind !== 'fixed') continue;
            if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) < -0.06 || Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) < -0.06 || Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) < -0.06) continue;
            A.supports.push(B);
            B.dependents.push(A);
          }
        }
        A.nSupports = A.supports.length;
      }
    }
  }

  // ---------------------------------------------------------------- letting go, shattering

  /** Turns a frozen piece into a real falling body. */
  release(p: Piece): boolean {
    if (p.gone || p.kind !== 'fixed' || p.locked) return false;
    this.setWindow(p, false);
    p.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    p.kind = 'dynamic';
    p.born = this.time;
    this.loose.add(p);
    if (p.temp && !p.owner) this.enqueue(p);
    this.lostSupport(p);
    return true;
  }

  /** An enemy lets go of one of its parts: it becomes ordinary rubble. */
  orphan(p: Piece, vel?: THREE.Vector3) {
    if (p.gone) return;
    p.owner = null;
    if (p.kind !== 'dynamic') {
      p.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      p.kind = 'dynamic';
    }
    p.born = this.time;
    this.loose.add(p);
    if (vel) p.body.setLinvel(vel, true);
    if (p.temp) this.enqueue(p);
  }

  /** The reverse of orphan: a broken-off part is taken back (used when the village is restored). */
  adopt(p: Piece, owner: PieceOwner) {
    if (p.gone) return;
    p.owner = owner;
    p.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    p.kind = 'kinematic';
    this.loose.add(p);
  }

  private lostSupport(p: Piece) {
    for (const d of p.dependents) {
      if (d.gone || d.pending || d.kind !== 'fixed' || d.grounded) continue;
      let alive = 0;
      for (const s of d.supports) if (!s.gone && s.kind === 'fixed') alive++;
      if (alive === 0 || alive < d.nSupports * 0.5) {
        d.pending = true;
        this.pendingList.push({ p: d, at: this.time + 0.05 + Math.random() * 0.13 });
      }
    }
  }

  /**
   * Breaks a piece into chunks that keep its motion and its texture.
   * Returns the new fragments.
   */
  fracture(p: Piece): Piece[] {
    if (p.gone || p.owner || p.locked) return [];
    const dims = [p.size.x, p.size.y, p.size.z];
    if (Math.max(...dims) < 0.3) return [];
    const order = [0, 1, 2].sort((a, b) => dims[b] - dims[a]);
    const n = [1, 1, 1];
    n[order[0]] = dims[order[0]] > 0.95 ? 3 : 2;
    if (dims[order[1]] >= 0.28) n[order[1]] = 2;
    if (dims[order[2]] >= 0.55) n[order[2]] = 2;
    const bounds = dims.map((d, axis) => {
      const b = [-d / 2];
      for (let i = 1; i < n[axis]; i++) b.push(-d / 2 + (d * (i + (Math.random() - 0.5) * 0.4)) / n[axis]);
      b.push(d / 2);
      return b;
    });
    const moving = p.kind === 'dynamic';
    const lv = moving ? p.body.linvel() : ZERO;
    const av = moving ? p.body.angvel() : ZERO;
    const w = new THREE.Vector3(av.x, av.y, av.z);
    const { tile, fit } = plainTile(p);
    const out: Piece[] = [];
    const origin = p.pos.clone(), q = p.quat.clone();
    const spec = { tint: p.tint, density: p.density, uvOff: p.uvOff, fit, tile };
    this.remove(p);
    for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
      const lo = [bounds[0][i], bounds[1][j], bounds[2][k]];
      const hi = [bounds[0][i + 1], bounds[1][j + 1], bounds[2][k + 1]];
      const local = new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
      const f = this.add({
        p: origin.clone().add(local.clone().applyQuaternion(q)), q, size: new THREE.Vector3(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]),
        tile: spec.tile, fit: false, tint: spec.tint, density: spec.density, kind: 'dynamic', temp: true,
        uvOff: spec.fit ? new THREE.Vector3(Math.random(), Math.random(), Math.random()) : spec.uvOff.clone().addScaledVector(local, 1 / TILE_M),
      });
      const spin = new THREE.Vector3().crossVectors(w, local.applyQuaternion(q));
      f.body.setLinvel({ x: lv.x + spin.x, y: lv.y + spin.y, z: lv.z + spin.z }, true);
      f.body.setAngvel(av, true);
      out.push(f);
    }
    return out;
  }

  // ---------------------------------------------------------------- stepping

  /** Enemy parts are moved by hand, not by forces. */
  moveKinematic(p: Piece, pos: THREE.Vector3, quat: THREE.Quaternion) {
    if (p.gone || p.kind !== 'kinematic') return;
    p.pos.copy(pos);
    p.quat.copy(quat);
    p.body.setNextKinematicTranslation(pos);
    p.body.setNextKinematicRotation(quat);
    this.write(p);
  }

  step(dt: number) {
    this.impacts.length = 0;
    this.shatters.length = 0;
    this.collapses.length = 0;
    if (dt < 1e-5) { this.flush(); return; }
    this.time += dt;
    this.frameNo++;

    // pieces whose support went away a moment ago start to fall now
    if (this.pendingList.length) {
      const keep: { p: Piece; at: number }[] = [];
      for (const e of this.pendingList) {
        if (e.at > this.time) { keep.push(e); continue; }
        e.p.pending = false;
        if (this.release(e.p)) {
          e.p.body.setAngvel({ x: (Math.random() - 0.5) * 1.2, y: (Math.random() - 0.5) * 0.6, z: (Math.random() - 0.5) * 1.2 }, true);
          if (this.collapses.length < 4) this.collapses.push(e.p.pos.clone());
        }
      }
      this.pendingList = keep;
    }

    this.world.timestep = Math.min(Math.max(dt, 1 / 600), 1 / 40);
    // never hand the solver more moving pieces than it can take in one go
    if (this.loose.size > this.maxAwake) {
      let moving = 0;
      for (const p of this.loose) if (p.kind === 'dynamic' && !p.body.isSleeping()) moving++;
      if (moving > this.maxAwake) this.shed(moving - this.maxAwake);
    }
    const t0 = performance.now();
    this.world.step(this.events);
    this.cost += (performance.now() - t0 - this.cost) * 0.35;

    const toBreak: Piece[] = [];
    const toRelease: Piece[] = [];
    this.events.drainContactForceEvents((ev) => {
      const f = ev.totalForceMagnitude();
      const p1 = this.byCollider.get(ev.collider1()), p2 = this.byCollider.get(ev.collider2());
      // flying rubble hurts whatever living thing it hits
      if (p1 && p2 && !p1.gone && !p2.gone && !!p1.owner !== !!p2.owner) {
        const target = p1.owner ? p1 : p2, rock = p1.owner ? p2 : p1;
        if (rock.kind === 'dynamic' && f > 120 && this.time - rock.thrown < 2.5) { rock.thrown = -99; target.owner!.hit(target, Math.min(34, 6 + rock.mass * 12), 'impact', rock.pos); }
      }
      for (const piece of [p1, p2]) {
        if (!piece || piece.gone || piece.owner) continue;
        const accel = f / piece.mass;
        if (this.impacts.length < 6 && accel > 150) this.impacts.push({ point: piece.pos.clone(), strength: Math.min(accel / BREAK_ACCEL, 2) });
        if (piece.kind === 'fixed') {
          if (accel > RELEASE_ACCEL && toRelease.length < 12) toRelease.push(piece);
        } else if (!piece.frag && accel > BREAK_ACCEL && toBreak.length < 4 && !toBreak.includes(piece)) toBreak.push(piece);
      }
    });
    for (const p of toRelease) this.release(p);
    for (const p of toBreak) {
      if (p.gone) continue;
      this.shatters.push(p.pos.clone());
      this.fracture(p);
    }
    this.sync();
    // too much moving at once for this device: let some of it crumble
    if (this.cost > this.budgetMs && this.awake > 70) this.shed(Math.min(110, Math.ceil(this.awake * 0.1 * Math.min(2.5, this.cost / this.budgetMs))));
    this.flush();
  }

  private sync() {
    let awake = 0;
    const check = this.frameNo & 7;
    const busy = this.cost > this.budgetMs * 0.7; // under load, rubble is allowed to settle sooner
    for (const p of this.loose) {
      if (p.kind !== 'dynamic') { awake++; continue; }
      const b = p.body;
      if (b.isSleeping()) continue;
      const t = b.translation();
      if (t.y < -30 || Math.abs(t.x) > 420 || Math.abs(t.z) > 420) {
        // fell out of the world
        if (p.temp) this.remove(p);
        else { b.setTranslation({ x: p.home.p.x, y: -60, z: p.home.p.z }, false); b.setLinvel(ZERO, false); b.sleep(); p.pos.set(p.home.p.x, -60, p.home.p.z); this.write(p); }
        continue;
      }
      const r = b.rotation();
      p.pos.set(t.x, t.y, t.z);
      p.quat.set(r.x, r.y, r.z, r.w);
      this.write(p);
      awake++;
      // rubble that has all but stopped is put to sleep early, which keeps big piles cheap
      if ((p.index & 7) === check && this.time - p.born > (busy ? 1.2 : 2.5)) {
        const lv = b.linvel();
        if (lv.x * lv.x + lv.y * lv.y + lv.z * lv.z < (busy ? 0.06 : 0.012)) {
          const av = b.angvel();
          if (av.x * av.x + av.y * av.y + av.z * av.z < (busy ? 0.25 : 0.05)) b.sleep();
        }
      }
    }
    this.awake = awake;
  }

  /** Sends changed instance data to the GPU. */
  private flush() {
    if (this.dirtyHi >= 0) {
      const attr = this.mesh.instanceMatrix;
      attr.addUpdateRange(this.dirtyLo * 16, (this.dirtyHi - this.dirtyLo + 1) * 16);
      attr.needsUpdate = true;
      this.dirtyLo = Infinity;
      this.dirtyHi = -1;
    }
    if (this.attrDirty) {
      this.aTile.needsUpdate = true;
      this.aUvOff.needsUpdate = true;
      this.colorDirty = true;
      this.attrDirty = false;
    }
    if (this.colorDirty) {
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
      this.colorDirty = false;
    }
  }

  /** Puts the whole village back together and clears all rubble. */
  restore() {
    // rubble goes; living things made of pieces (enemies) stay
    for (const p of [...this.live]) if (p.temp && !p.owner) this.remove(p);
    this.fifo.length = 0;
    this.fifoHead = 0;
    this.tempCount = 0;
    this.pendingList.length = 0;
    for (const p of this.pieces) {
      if (p.gone) { p.gone = false; p.body.setEnabled(true); this.live.add(p); }
      p.pending = false;
      if (p.windowHome) this.setWindow(p, true);
      if (p.kind === 'kinematic') continue; // owned and animated by something else
      if (p.kind !== 'fixed') {
        p.body.setLinvel(ZERO, false);
        p.body.setAngvel(ZERO, false);
        p.body.setBodyType(RAPIER.RigidBodyType.Fixed, false);
        p.kind = 'fixed';
        this.loose.delete(p);
      }
      p.body.setTranslation(p.home.p, false);
      p.body.setRotation(p.home.q, false);
      p.pos.copy(p.home.p);
      p.quat.copy(p.home.q);
      this.write(p);
    }
    this.ghosts.length = 0;
    this.flush();
  }

  // ---------------------------------------------------------------- queries

  /** Ray cast that reports the piece (if any), the hit point and the surface normal. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) {
    const hit = this.world.castRayAndGetNormal(new RAPIER.Ray(origin, dir), maxDist, true, undefined, undefined, this.playerCollider);
    if (!hit) return null;
    const point = origin.clone().addScaledVector(dir, hit.timeOfImpact);
    const piece = this.byCollider.get(hit.collider.handle) ?? null;
    return { point, distance: hit.timeOfImpact, piece: piece && !piece.gone ? piece : null, normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z) };
  }

  /** The closest pieces to a point, nearest first. */
  nearest(center: THREE.Vector3, radius: number, max: number, filter?: (p: Piece) => boolean): Piece[] {
    const found: { p: Piece; d: number }[] = [];
    const r2 = radius * radius;
    for (const p of this.live) {
      const d = p.pos.distanceToSquared(center);
      if (d < r2 && (!filter || filter(p))) found.push({ p, d });
    }
    found.sort((a, b) => a.d - b.d);
    return found.slice(0, max).map((f) => f.p);
  }

  /** How far the piece reaches along a direction (half its thickness seen from that side). */
  private reach(p: Piece, n: THREE.Vector3) {
    this.ex.set(1, 0, 0).applyQuaternion(p.quat);
    this.ey.set(0, 1, 0).applyQuaternion(p.quat);
    this.ez.set(0, 0, 1).applyQuaternion(p.quat);
    return 0.5 * (Math.abs(n.dot(this.ex)) * p.size.x + Math.abs(n.dot(this.ey)) * p.size.y + Math.abs(n.dot(this.ez)) * p.size.z);
  }

  // ---------------------------------------------------------------- forces

  /** While true, pieces that get shoved count as thrown by the player (and so hurt enemies they hit). */
  throwing = true;

  /** Target cost of one physics step in ms. When steps run over, loose rubble crumbles to dust until they fit. */
  budgetMs = 7;
  /** Most pieces allowed to be moving at once. */
  maxAwake = 700;
  /** Rubble that crumbled (or was vaporized) since the game loop last emptied this list, for dust and chips. */
  readonly crumbled: { pos: THREE.Vector3; size: number; tint: THREE.Color }[] = [];
  /** Smoothed cost of a physics step, ms. */
  cost = 0;

  private crumble(p: Piece) {
    if (p.locked) return;
    if (this.crumbled.length < 28) this.crumbled.push({ pos: p.pos.clone(), size: Math.cbrt(p.size.x * p.size.y * p.size.z), tint: p.tint });
    this.remove(p);
  }

  /** Turns `n` pieces of loose rubble to dust: oldest, smallest and furthest from `focus` first. */
  private shed(n: number) {
    const cands: { p: Piece; score: number }[] = [];
    for (const p of this.loose) {
      if (p.kind !== 'dynamic' || p.owner || p.gone || p.body.isSleeping()) continue;
      const far = Math.hypot(p.pos.x - this.focus.x, p.pos.z - this.focus.z);
      cands.push({ p, score: (this.time - p.born) + (p.frag ? 2.5 : 0) + far * 0.06 - (this.time - p.thrown < 1.5 ? 4 : 0) });
    }
    cands.sort((a, b) => b.score - a.score);
    for (let i = 0; i < n && i < cands.length; i++) this.crumble(cands[i].p);
  }

  /** Where the player is: rubble far from here is the first to go when the load is too high. */
  readonly focus = new THREE.Vector3();

  private impulse(p: Piece, v: THREE.Vector3, spin = 0) {
    p.body.applyImpulse(v, true);
    if (this.throwing) p.thrown = this.time;
    if (spin > 0) {
      const big = Math.max(p.size.x, p.size.y, p.size.z);
      const s = p.mass * big * big * 0.15 * spin;
      p.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * s, y: (Math.random() - 0.5) * s, z: (Math.random() - 0.5) * s }, true);
    }
  }

  /**
   * An explosion. Shatters the pieces nearest the centre, knocks frozen pieces
   * loose, hurts enemies, and throws everything nearby outward.
   */
  explode(center: THREE.Vector3, radius: number, strength: number, o: ExplodeOpts = {}) {
    const breakR = o.breakRadius ?? 0;
    const releaseR = o.release ?? radius * 0.72;
    const near: { p: Piece; d: number }[] = [];
    const gone: Piece[] = [];
    const owners = new Map<PieceOwner, { p: Piece; d: number }>();
    for (const p of this.live) {
      const d = p.pos.distanceTo(center) - (p.owner ? p.radius * 0.6 : 0);
      if (d > radius) continue;
      if (p.owner) {
        const best = owners.get(p.owner);
        if (!best || d < best.d) owners.set(p.owner, { p, d });
        continue;
      }
      if (o.spare !== undefined && p.tile === o.spare && p.kind === 'fixed') continue;
      if (o.vaporize && d < o.vaporize && p.kind !== 'kinematic') { gone.push(p); continue; }
      if (d < breakR && !p.frag) near.push({ p, d });
      else if (d < releaseR && p.kind === 'fixed') this.release(p);
    }
    for (const p of gone) this.crumble(p);
    if (o.damage) for (const [owner, { p, d }] of owners) owner.hit(p, o.damage * (1 - 0.6 * Math.max(0, d) / radius), 'blast', center);
    near.sort((a, b) => a.d - b.d);
    const maxBreak = o.maxBreak ?? 10;
    for (let i = 0; i < near.length; i++) {
      if (i < maxBreak) this.fracture(near[i].p);
      else this.release(near[i].p);
    }
    const v = this.v;
    const lift = o.lift ?? 0.45;
    for (const p of this.loose) {
      if (p.kind !== 'dynamic') continue;
      v.subVectors(p.pos, center);
      const d = v.length();
      if (d > radius) continue;
      const fall = 1 - d / radius;
      if (d > 0.001) v.divideScalar(d); else v.set(0, 1, 0);
      v.y += lift;
      this.impulse(p, v.normalize().multiplyScalar(strength * fall * p.mass), strength * fall);
    }
  }

  /** Shove everything inside a cone in front of `origin`. Close pieces are knocked loose first. */
  push(origin: THREE.Vector3, dir: THREE.Vector3, range: number, coneDeg: number, strength: number, damage = 0) {
    const cosCone = Math.cos(THREE.MathUtils.degToRad(coneDeg));
    const v = this.v;
    const owners = new Map<PieceOwner, Piece>();
    for (const p of this.live) {
      v.subVectors(p.pos, origin);
      const d = v.length();
      if (d > range + p.radius || d < 0.01) continue;
      v.divideScalar(d);
      if (v.dot(dir) < cosCone) continue;
      if (p.owner) { owners.set(p.owner, p); continue; }
      if (p.kind === 'fixed') { if (d < range * 0.7) this.release(p); else continue; }
      const fall = 1 - (d / range) * 0.7;
      v.lerp(dir, 0.6).normalize();
      v.y += 0.15;
      this.impulse(p, v.multiplyScalar(strength * fall * p.mass), strength * fall * 0.5);
    }
    if (damage) for (const [owner, p] of owners) owner.hit(p, damage, 'blast', origin, dir);
  }

  /** Something big ploughs through: knock loose and shove whatever is inside the ball. */
  smash(center: THREE.Vector3, radius: number, dir: THREE.Vector3, strength: number) {
    let n = 0;
    const v = this.v;
    for (const p of this.live) {
      if (p.owner) continue;
      if (p.kind === 'kinematic' || p.pos.distanceToSquared(center) > (radius + p.radius * 0.5) ** 2) continue;
      if (p.kind === 'fixed') { this.release(p); n++; }
      else if (this.time - p.born > 0.4) continue; // already rubble: just walk over it
      v.subVectors(p.pos, center).setY(0).normalize().multiplyScalar(0.5).add(dir).setY(0.25).normalize();
      this.throwing = false;
      this.impulse(p, v.multiplyScalar(strength * p.mass), strength * 0.3);
      this.throwing = true;
    }
    return n;
  }

  /** Pull loose pieces toward a point with a swirl; frozen pieces close by are torn off a few at a time. */
  attract(center: THREE.Vector3, radius: number, strength: number, dt: number, ripRadius = 0, ripPerCall = 4) {
    const v = this.v;
    if (ripRadius > 0) {
      let ripped = 0;
      const r2 = ripRadius * ripRadius;
      for (const p of this.live) {
        if (ripped >= ripPerCall) break;
        if (p.kind !== 'fixed' || p.owner || p.pos.distanceToSquared(center) > r2) continue;
        if (Math.random() < 0.5) continue;
        if (!p.frag && Math.random() < 0.3) this.fracture(p); else this.release(p);
        ripped++;
      }
    }
    for (const p of this.loose) {
      if (p.kind !== 'dynamic') continue;
      v.subVectors(center, p.pos);
      const d = v.length();
      if (d > radius || d < 0.05) continue;
      v.divideScalar(d);
      const pull = strength * (0.35 + 0.65 * (1 - d / radius));
      const m = p.mass * dt;
      p.body.applyImpulse({ x: (v.x * pull - v.z * pull * 0.55) * m, y: (v.y * pull + 9.81 * 0.9) * m, z: (v.z * pull + v.x * pull * 0.55) * m }, true);
      if (d < 1.4) {
        const lv = p.body.linvel();
        p.body.setLinvel({ x: lv.x * 0.9, y: lv.y * 0.9, z: lv.z * 0.9 }, true);
      }
    }
  }

  /**
   * A thick beam from `origin` along `dir`: everything in the tube is knocked
   * loose, a few pieces shatter, enemies are hurt. Returns how many pieces it touched.
   */
  beam(origin: THREE.Vector3, dir: THREE.Vector3, length: number, radius: number, strength: number, damage: number, maxBreak: number) {
    const v = this.v, c = this.v2;
    let touched = 0, broken = 0;
    const owners = new Map<PieceOwner, Piece>();
    const hits: Piece[] = [];
    for (const p of this.live) {
      v.subVectors(p.pos, origin);
      const t = v.dot(dir);
      if (t < 0 || t > length) continue;
      c.copy(dir).multiplyScalar(t).sub(v); // from the piece to the beam axis
      const reach = radius + p.radius * 0.6;
      if (c.lengthSq() > reach * reach) continue;
      if (p.owner) { owners.set(p.owner, p); continue; }
      hits.push(p);
    }
    for (const p of hits) {
      if (p.gone) continue;
      touched++;
      const parts = !p.frag && broken < maxBreak ? (broken++, this.fracture(p)) : (this.release(p), [p]);
      for (const f of parts) {
        if (f.gone || f.kind !== 'dynamic') continue;
        v.set((Math.random() - 0.5) * 0.7, 0.25 + Math.random() * 0.4, (Math.random() - 0.5) * 0.7).add(dir).normalize();
        this.impulse(f, v.multiplyScalar(strength * f.mass), strength * 0.4);
      }
    }
    for (const [owner, p] of owners) owner.hit(p, damage, 'beam', p.pos, dir);
    return touched + owners.size;
  }

  /**
   * Cleave. Everything the plane passes through inside the wedge is cut in two.
   * When the cut is anywhere near level, the top of every building it crossed is
   * set free and slides off along the cut.
   */
  cutPlane(wedge: Wedge, range: number, budget: number): { cuts: THREE.Vector3[]; released: number } {
    const n = wedge.normal, plane = wedge.plane;
    const slide = wedge.slideDir();
    const level = Math.abs(n.y) >= 0.3;
    const cands: { p: Piece; d: number }[] = [];
    const owners = new Map<PieceOwner, Piece>();
    for (const p of this.live) {
      const dist = p.pos.distanceTo(wedge.origin);
      if (dist > range) continue;
      if (Math.abs(plane.distanceToPoint(p.pos)) > this.reach(p, n) + (p.owner ? 0.1 : -0.01)) continue;
      if (!wedge.contains(p.pos, p.radius)) continue;
      if (p.locked) continue;
      if (p.owner) { owners.set(p.owner, p); continue; }
      cands.push({ p, d: dist });
    }
    // enemies first: the ones that die drop their parts, which are then cut like anything else
    for (const [owner, p] of owners) {
      owner.hit(p, 9999, 'cut', p.pos, n);
      if (!p.gone && !p.owner) cands.push({ p, d: p.pos.distanceTo(wedge.origin) });
    }
    for (const p of this.loose) {
      // parts just dropped by a dead enemy
      if (p.owner || p.kind !== 'dynamic' || this.time - p.born > 0 || cands.some((c) => c.p === p)) continue;
      if (Math.abs(plane.distanceToPoint(p.pos)) < this.reach(p, n) && wedge.contains(p.pos, p.radius)) cands.push({ p, d: p.pos.distanceTo(wedge.origin) });
    }
    cands.sort((a, b) => a.d - b.d);
    const structures = new Set<number>();
    const cuts: THREE.Vector3[] = [];
    for (const { p } of cands) {
      if (p.gone || p.owner) continue;
      if (p.structure >= 0 && p.kind === 'fixed') structures.add(p.structure);
      if (cuts.length >= budget) continue;
      cuts.push(p.pos.clone());
      this.split(p, plane, n, slide, level);
    }
    let released = 0;
    if (level) {
      const v = { x: slide.x * 3.4, y: slide.y * 3.4 + 0.25, z: slide.z * 3.4 };
      for (const s of structures) {
        for (const p of this.byStructure.get(s) ?? []) {
          if (p.gone || p.kind !== 'fixed' || plane.distanceToPoint(p.pos) <= 0 || !wedge.contains(p.pos, p.radius)) continue;
          this.release(p);
          p.body.setLinvel(v, true);
          released++;
        }
      }
    }
    return { cuts, released };
  }

  /** Cuts one box in two (or into a few columns, each cut at its own height, when the plane crosses it at a slant). */
  private split(p: Piece, plane: THREE.Plane, n: THREE.Vector3, slide: THREE.Vector3, level: boolean) {
    this.ex.set(1, 0, 0).applyQuaternion(p.quat);
    this.ey.set(0, 1, 0).applyQuaternion(p.quat);
    this.ez.set(0, 0, 1).applyQuaternion(p.quat);
    const nl = [n.dot(this.ex), n.dot(this.ey), n.dot(this.ez)];
    const dims = [p.size.x, p.size.y, p.size.z];
    const d0 = plane.distanceToPoint(p.pos);
    // cut along the box axis that faces the plane most directly
    let k = 0;
    for (let a = 1; a < 3; a++) if (Math.abs(nl[a]) > Math.abs(nl[k])) k = a;
    // and slice into columns along the axis where the cut height changes the most
    const others = [0, 1, 2].filter((a) => a !== k);
    const vary = others.map((a) => Math.abs(nl[a] / nl[k]) * dims[a]);
    const ci = vary[0] >= vary[1] ? others[0] : others[1];
    const cols = Math.max(vary[0], vary[1]) > 0.22 && dims[ci] > 0.5 ? Math.min(4, Math.ceil(dims[ci] / 0.55)) : 1;
    const wasFixed = p.kind === 'fixed';
    const lv = wasFixed ? ZERO : p.body.linvel();
    const { tile, fit } = plainTile(p);
    const base = { q: p.quat.clone(), tint: p.tint, density: p.density, structure: p.structure, supports: p.supports, uv: p.uvOff, origin: p.pos.clone(), window: p.window };
    p.window = false; // only the half that falls leaves a hole in the real room (see below)
    this.remove(p);
    const hk = dims[k] / 2;
    const w = dims[ci] / cols;
    for (let c = 0; c < cols; c++) {
      const cCentre = -dims[ci] / 2 + w * (c + 0.5);
      let cross = -(d0 + nl[ci] * cCentre) / nl[k];
      cross = Math.max(-hk, Math.min(hk, cross));
      const segs: [number, number][] = [];
      if (cross - -hk > 0.03) segs.push([-hk, cross]);
      if (hk - cross > 0.03) segs.push([cross, hk]);
      if (segs.length === 1) segs[0] = [-hk, hk];
      for (const [a, b] of segs) {
        const local = new THREE.Vector3();
        local.setComponent(k, (a + b) / 2);
        local.setComponent(ci, cCentre);
        const size = new THREE.Vector3(dims[0], dims[1], dims[2]);
        size.setComponent(k, b - a);
        size.setComponent(ci, w);
        const world = base.origin.clone().add(local.clone().applyQuaternion(base.q));
        const upper = plane.distanceToPoint(world) > 0;
        const stays = wasFixed && level && !upper;
        const f = this.add({
          p: world, q: base.q, size, tile, fit: false, tint: base.tint, density: base.density, kind: stays ? 'fixed' : 'dynamic', temp: true, window: stays && base.window,
          uvOff: fit ? new THREE.Vector3(Math.random(), Math.random(), Math.random()) : base.uv.clone().addScaledVector(local, 1 / TILE_M),
        });
        if (base.window && !stays) this.ghost(f);
        if (stays) {
          // the stump keeps standing on whatever held the original up
          f.lower = true;
          f.supports = base.supports;
          f.nSupports = base.supports.length;
          f.grounded = f.nSupports === 0;
          for (const s of base.supports) s.dependents.push(f);
          f.structure = base.structure;
        } else if (level) {
          const sp = upper ? 3.4 : 0.4;
          f.body.setLinvel({ x: lv.x + slide.x * sp, y: lv.y + slide.y * sp + (upper ? 0.25 : 0), z: lv.z + slide.z * sp }, true);
        } else {
          const sgn = upper ? 1 : -1;
          f.body.setLinvel({ x: lv.x + n.x * sgn * 1.1, y: lv.y + 0.3, z: lv.z + n.z * sgn * 1.1 }, true);
          f.body.setAngvel({ x: (Math.random() - 0.5) * 1.5, y: 0, z: (Math.random() - 0.5) * 1.5 }, true);
        }
      }
    }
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

/** What a piece looks like on the inside once it is broken (doors and windows become plain wood). */
function plainTile(p: Piece): { tile: number; fit: boolean } {
  if (!p.fit) return { tile: p.tile, fit: false };
  return { tile: p.tile === TILE.window ? TILE.beam : TILE.planks, fit: true };
}
