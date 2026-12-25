import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { pieceMaterial, sculptMaterial, skins, TILE, TILE_M } from './atlas';
import { loadShapes, shapeGeometry } from './shapes';
import type { Wedge } from './slice';
import type { Tree } from './world';
import { SIZE as LAND } from './terrain';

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
  /** A Cleave went through these parts of it. */
  cut(parts: Piece[], at: THREE.Vector3): void;
}

export interface Piece {
  /** Only there while the piece is loose or animated: a standing piece has at most a collider. */
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider | null;
  /** Which instanced mesh draws it (none until the village is finished), and its slot there. */
  pool: Pool | null;
  index: number;
  /** Cell of the lookup grid it was built in (standing pieces only). */
  bucket: Bucket | null;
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
  /** What it looks like, when that is not a box (shapes.ts). To everything that touches it, it is still one. */
  shape: string | null;
  /** The fire in its seams: a colour packed into one number, and how bright. */
  ember: number;
  emberK: number;
  /** How fine its texture is, in eighths (sculpted pieces only). */
  grain: number;
  /** Which roof it is part of (0: none). */
  roof: number;
}

/** A roof, as it was built: whatever lifts it off knows what is underneath. */
export interface Roof { structure: number; /** The middle of the house, on the boards of its top floor. */ at: THREE.Vector3; q: THREE.Quaternion; /** The room under it. */ w: number; d: number }

/** Pieces taken out of where they stood, moving together in somebody's hand. */
export interface Load { list: Piece[]; off: THREE.Vector3[]; turn: THREE.Quaternion[] }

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
  shape?: string;
  ember?: THREE.Color;
  emberK?: number;
  /** How fine the texture is on a sculpted piece (1: as on a wall). */
  grain?: number;
  roof?: number;
}

export interface Impact { point: THREE.Vector3; strength: number }
export interface ExplodeOpts { breakRadius?: number; maxBreak?: number; damage?: number; release?: number; lift?: number; /** Pieces this close are destroyed outright. */ vaporize?: number; /** Pieces with this tile are left alone. */ spare?: number }

const CAP = 3800; // slots for everything that is not part of the village: rubble, enemies, the real room
const SECTOR = 40; // metres: the village is drawn in blocks this big, and blocks out of view are skipped
const BUCKET = 8; // metres: cell size of the lookup grid for standing pieces
const BREAK_ACCEL = 700; // impact deceleration (m/s²) above which a loose piece shatters
const RELEASE_ACCEL = 260; // ...above which a frozen piece is knocked loose
const PLAYER_HALF = 0.55;
const PLAYER_RADIUS = 0.25;
const PLAYER_CENTER = PLAYER_HALF + PLAYER_RADIUS;
const IDENTITY = new THREE.Quaternion();
const WHITE = new THREE.Color('#ffffff');
const ZERO = { x: 0, y: 0, z: 0 };

/**
 * A small square of the map and the pieces standing in it. The physics engine
 * pays for every collider on every step, so only squares where something is
 * going on (the player is near, or rubble is moving) have theirs; the rest are
 * just numbers here, which is enough to aim at and to blow up from afar.
 */
class Bucket {
  readonly list: Piece[] = [];
  readonly lo = new THREE.Vector3(1e9, 1e9, 1e9);
  readonly hi = new THREE.Vector3(-1e9, -1e9, -1e9);
  solid = false;
  /** When it was last needed. */
  used = -99;
  constructor(readonly cx: number, readonly cz: number) {}
  add(p: Piece) {
    this.list.push(p);
    this.lo.min(TMP.copy(p.pos).subScalar(p.radius));
    this.hi.max(TMP.copy(p.pos).addScalar(p.radius));
  }
  /** Where a ray enters the square's bounds, or -1. */
  enter(o: THREE.Vector3, d: THREE.Vector3, max: number) {
    let t0 = 0, t1 = max;
    for (const k of ['x', 'y', 'z'] as const) {
      const inv = 1 / (d[k] || 1e-9), a = (this.lo[k] - o[k]) * inv, b = (this.hi[k] - o[k]) * inv;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    return t0 <= t1 ? t0 : -1;
  }
}
const TMP = new THREE.Vector3(), LO = new THREE.Vector3(), HI = new THREE.Vector3();
const NEAR = 24; // metres around the player where everything is solid

/** One draw call's worth of pieces. */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  readonly aTile: THREE.InstancedBufferAttribute;
  readonly aUvOff: THREE.InstancedBufferAttribute;
  readonly free: number[] = [];
  high = 0;
  /** How far the pieces reach from the middle when everything stands where it was built. */
  homeRadius = 0;
  private lo = Infinity;
  private hi = -1;
  private attrs = false;
  private colors = false;
  /** Sculpted pieces are costly to draw, so their pools keep no empty slots in the middle, and know where they reach. */
  private readonly worn: (Piece | null)[] | null;

  constructor(scene: THREE.Object3D, private readonly shared: THREE.BufferGeometry, material: THREE.Material, readonly cap: number, readonly sphere: THREE.Sphere | null, readonly shape: string | null = null) {
    const box = shared;
    const geo = new THREE.BufferGeometry();
    geo.setIndex(box.index);
    for (const name in box.attributes) geo.setAttribute(name, box.attributes[name]);
    this.aTile = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.aUvOff = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    geo.setAttribute('aTile', this.aTile);
    geo.setAttribute('aUvOff', this.aUvOff);
    this.mesh = new THREE.InstancedMesh(geo, material, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    (this.mesh.instanceMatrix.array as Float32Array).fill(0);
    this.mesh.setColorAt(0, WHITE);
    this.mesh.count = 0;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = !!sphere;
    this.mesh.boundingSphere = sphere;
    this.worn = shape ? [] : null;
    if (shape) { this.mesh.boundingSphere = new THREE.Sphere(); this.mesh.frustumCulled = true; }
    scene.add(this.mesh);
  }

  /** Give a piece a slot here. */
  take(p: Piece) {
    p.pool = this;
    if (this.worn) {
      let i = this.worn.findIndex((q) => !q);
      if (i < 0) i = this.worn.length;
      this.worn[p.index = i] = p;
      this.aTile.setXYZ(i, p.tile + 64 * p.grain, p.uvOff.x, p.glow);
      this.aUvOff.setXYZ(i, p.uvOff.y, p.ember, p.emberK);
    } else {
      p.index = this.free.length ? this.free.pop()! : Math.min(this.high++, this.cap - 1);
      this.aTile.setXYZ(p.index, p.tile, p.fit ? 1 : 0, p.window ? -1 : p.glow);
      this.aUvOff.setXYZ(p.index, p.uvOff.x, p.uvOff.y, p.uvOff.z);
    }
    this.mesh.setColorAt(p.index, p.tint);
    this.attrs = this.colors = true;
    if (p.index >= this.mesh.count) this.mesh.count = p.index + 1;
  }

  get full() { return this.worn ? this.worn.length >= this.cap && this.worn.every((q) => q) : this.free.length === 0 && this.high >= this.cap; }

  /** The piece is gone: its slot can be used again. */
  release(p: Piece) {
    if (!this.worn) { this.free.push(p.index); return; }
    this.worn[p.index] = null;
    while (this.worn.length && !this.worn[this.worn.length - 1]) this.worn.pop();
    this.mesh.count = this.worn.length;
    this.mesh.visible = this.worn.length > 0;
    this.moved = true;
  }
  private moved = false;

  setEmber(p: Piece) { this.aUvOff.setY(p.index, p.ember); this.aUvOff.setZ(p.index, p.emberK); this.attrs = true; }
  setGlow(p: Piece, glow: number) { this.aTile.setZ(p.index, glow); this.attrs = true; }
  setTint(p: Piece, color: THREE.Color) { this.mesh.setColorAt(p.index, color); this.colors = true; }

  write(p: Piece, m: THREE.Matrix4) {
    m.compose(p.pos, p.quat, p.size).toArray(this.mesh.instanceMatrix.array as Float32Array, p.index * 16);
    // rubble that leaves its block takes the block's bounds with it, so it is never skipped while in view
    if (this.sphere && p.pos.y > -20) { const r = p.pos.distanceTo(this.sphere.center) + p.radius; if (r > this.sphere.radius) this.sphere.radius = r; }
    this.touch(p.index);
  }

  hide(p: Piece) {
    (this.mesh.instanceMatrix.array as Float32Array).fill(0, p.index * 16, p.index * 16 + 16);
    this.touch(p.index);
  }

  private touch(i: number) { if (i < this.lo) this.lo = i; if (i > this.hi) this.hi = i; }

  dispose() {
    const g = this.mesh.geometry;
    this.mesh.removeFromParent();
    // the box itself is shared with every other pool
    for (const name in this.shared.attributes) g.deleteAttribute(name);
    g.setIndex(null);
    g.dispose();
    this.mesh.dispose();
  }

  /** Sends changed instance data to the GPU. */
  flush() {
    if (this.worn && (this.hi >= 0 || this.moved)) {
      this.moved = false;
      this.mesh.visible = this.worn.length > 0;
      const s = this.mesh.boundingSphere!, lo = LO.setScalar(1e9), hi = HI.setScalar(-1e9);
      let r = 0;
      for (const p of this.worn) if (p) { lo.min(p.pos); hi.max(p.pos); r = Math.max(r, p.radius); }
      s.center.addVectors(lo, hi).multiplyScalar(0.5);
      s.radius = hi.distanceTo(lo) / 2 + r;
    }
    if (this.hi >= 0) {
      this.mesh.instanceMatrix.addUpdateRange(this.lo * 16, (this.hi - this.lo + 1) * 16);
      this.mesh.instanceMatrix.needsUpdate = true;
      this.lo = Infinity;
      this.hi = -1;
    }
    if (this.attrs) { this.aTile.needsUpdate = this.aUvOff.needsUpdate = true; this.attrs = false; }
    if (this.colors) { this.mesh.instanceColor!.needsUpdate = true; this.colors = false; }
  }
}

export class Physics {
  world!: RAPIER.World;
  /** Rubble, enemies and the real room's blocks. The village has meshes of its own, one per block of the map. */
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
  private pools: Pool[] = [];
  private main!: Pool;
  /** Pieces that are only looked at: drawn like every other, but nothing can touch them. The owner moves them and calls `move`. */
  puppet(specs: { size: THREE.Vector3; tile: number; tint: THREE.Color; glow?: number; shape?: string }[]) {
    const boxes = specs.filter((s) => !s.shape).length, pool = boxes ? this.makePool(boxes, null) : null;
    const list = specs.map((s) => ({
      ...s, pos: new THREE.Vector3(0, -80, 0), quat: new THREE.Quaternion(), glow: s.glow ?? 0, fit: false, window: false, uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
      radius: s.size.length() / 2, pool: null, index: -1, shape: s.shape ?? null, ember: 0, emberK: 0, grain: 8,
    }) as unknown as Piece);
    for (const p of list) (p.shape ? this.poolFor(p.shape) : pool!).take(p);
    const pools = new Set(list.map((p) => p.pool!));
    const move = () => { for (const p of list) p.pool!.write(p, this.tmpM); for (const q of pools) q.flush(); };
    /** Sent far below the world when nobody should see it (its shapes share their draw calls with everything else). */
    const hide = () => { for (const p of list) p.pos.set(0, -80, 0); for (const p of list) p.pool!.hide(p); for (const q of pools) q.flush(); };
    move();
    return { list, move, hide };
  }

  private makePool!: (cap: number, sphere: THREE.Sphere | null, shape?: string) => Pool;
  private shaped = new Map<string, Pool[]>();
  /** Somewhere to draw one more piece of this shape. */
  private poolFor(shape: string) {
    let list = this.shaped.get(shape);
    if (!list) this.shaped.set(shape, (list = []));
    let pool = list.find((q) => !q.full);
    if (!pool) list.push((pool = this.makePool(shape === 'chunk' ? 256 : 32, null, shape)));
    return pool;
  }
  /** Pieces of the village under construction, waiting for `finishVillage` to hand them to a block of the map. */
  private waiting: Piece[] | null = null;
  /** Standing pieces by where they stand, so powers only look at what is near them. */
  private buckets = new Map<number, Bucket>();
  /** Village pieces that have been moved or destroyed since the last restore. */
  private disturbed = new Set<Piece>();
  private fifo: Piece[] = [];
  private fifoHead = 0;
  private tempCount = 0;
  private pendingList: { p: Piece; at: number }[] = [];
  private events!: RAPIER.EventQueue;
  private controller!: RAPIER.KinematicCharacterController;
  private playerCollider!: RAPIER.Collider;
  private groundBody!: RAPIER.RigidBody;
  private groundTiles = new Map<number, RAPIER.Collider>();
  private treeColliders = new Map<Tree, RAPIER.Collider>();
  private frameNo = 0;
  private tmpM = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private qInv = new THREE.Quaternion();
  private ex = new THREE.Vector3();
  private ey = new THREE.Vector3();
  private ez = new THREE.Vector3();

  async init(scene: THREE.Scene, atlas: THREE.DataArrayTexture) {
    await Promise.all([RAPIER.init(), loadShapes()]);
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.events = new RAPIER.EventQueue(true);

    // The middle of the map gets a height field (so craters are real); around it, flat slabs,
    // and far below, a floor that catches anything that slips through.
    this.groundBody = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const H = LAND / 2;
    for (const [x, z, hx, hz] of [[0, H + 150, H + 300, 150], [0, -H - 150, H + 300, 150], [H + 150, 0, 150, H], [-H - 150, 0, 150, H]]) {
      this.apron.push(this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, 0.5, hz).setTranslation(x, -0.5, z).setFriction(0.9), this.groundBody));
    }
    this.pan = this.world.createCollider(RAPIER.ColliderDesc.cuboid(H + 300, 0.5, H + 300).setTranslation(0, -8.2, 0).setFriction(0.9), this.groundBody);

    const box = new THREE.BoxGeometry(1, 1, 1), material = pieceMaterial(atlas), sculpted = sculptMaterial(atlas);
    this.barePool = (to, cap, shape) => (shape ? new Pool(to, shapeGeometry(shape), sculpted, cap, null, shape) : new Pool(to, box, material, cap, null));
    this.makePool = (cap, sphere, shape) => { const pool = shape ? new Pool(scene, shapeGeometry(shape), sculpted, cap, null, shape) : new Pool(scene, box, material, cap, sphere); this.pools.push(pool); return pool; };
    this.main = this.makePool(CAP, null);
    this.mesh = this.main.mesh;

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

  /** Replace one square tile of the ground (at start, and whenever a crater or a wall of earth changes its shape). */
  setGround(id: number, heights: Float32Array, cells: number, size: number, x: number, z: number) {
    const old = this.groundTiles.get(id);
    if (old) this.world.removeCollider(old, true);
    this.groundTiles.set(id, this.world.createCollider(
      RAPIER.ColliderDesc.heightfield(cells, cells, heights, { x: size, y: 1, z: size }).setTranslation(x, 0, z).setFriction(0.9),
      this.groundBody,
    ));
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

  /** Clears every tree out of the simulation. */
  fell() { for (const t of [...this.treeColliders.keys()]) this.removeTree(t); }

  // ---------------------------------------------------------------- making and removing pieces

  /** The number the next structure will have. */
  get upcoming() { return this.nextStructure; }
  newStructure() { if (this.lift) this.raised.set(this.nextStructure, this.lift); return this.nextStructure++; }

  /** The flat land outside the map, and the floor under it all. Over floating islands both are far below. */
  private apron: RAPIER.Collider[] = [];
  private pan!: RAPIER.Collider;
  sink(on: boolean) {
    for (const c of this.apron) { const p = c.translation(); c.setTranslationWrtParent({ x: p.x, y: on ? -62 : -0.5, z: p.z }); }
    this.pan.setTranslationWrtParent({ x: 0, y: on ? -63 : -8.2, z: 0 });
  }

  /** Height of the ground that what is being built stands on. */
  lift = 0;
  private raised = new Map<number, number>();
  readonly roofs = new Map<number, Roof>();

  /** From here on permanent pieces belong to the village... */
  startVillage() { this.waiting = []; this.lift = 0; }

  /** Takes the whole village away for good, to make room for another. */
  raze() {
    this.restore();
    for (const p of this.pieces) { this.dropBody(p); if (p.shape) { p.pool?.hide(p); p.pool?.release(p); } p.gone = true; this.live.delete(p); this.loose.delete(p); }
    this.pieces.length = 0;
    this.byStructure.clear(); this.raised.clear(); this.buckets.clear(); this.roofs.clear(); this.sturdy.clear();
    this.queue.length = 0; this.seen.clear();
    this.guarded = -1;
    for (const pool of this.pools) if (pool.sphere) pool.dispose();
    this.pools = this.pools.filter((pool) => !pool.sphere);
  }

  /** ...until here, when they are shared out between the blocks of the map that will draw them. */
  finishVillage(only?: Set<number>) {
    const blocks = new Map<string, Piece[]>();
    for (const p of this.waiting!) {
      const key = `${Math.floor(p.pos.x / SECTOR + 0.5)},${Math.floor(p.pos.z / SECTOR + 0.5)}`;
      let list = blocks.get(key);
      if (!list) blocks.set(key, (list = []));
      list.push(p);
    }
    this.waiting = null;
    for (const list of blocks.values()) {
      const box = new THREE.Box3();
      for (const p of list) box.expandByPoint(p.pos);
      const sphere = new THREE.Sphere(box.getCenter(new THREE.Vector3()), 0);
      const pool = this.makePool(list.length, sphere);
      for (const p of list) { pool.take(p); pool.write(p, this.tmpM); }
      pool.homeRadius = sphere.radius;
      pool.flush();
    }
    this.buildSupports(only);
  }

  private makeCollider(p: Piece, body?: RAPIER.RigidBody) {
    const shrink = 0.004, d = RAPIER.ColliderDesc
      .cuboid(Math.max(0.012, p.size.x / 2 - shrink), Math.max(0.012, p.size.y / 2 - shrink), Math.max(0.012, p.size.z / 2 - shrink))
      .setDensity(p.density).setFriction(0.7).setRestitution(0.04)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(p.owner ? 40 : p.mass * 200);
    if (!body) d.setTranslation(p.pos.x, p.pos.y, p.pos.z).setRotation(p.quat);
    p.collider = this.world.createCollider(d, body);
    this.byCollider.set(p.collider.handle, p);
  }

  private makeBody(p: Piece, kinematic = false) {
    this.dropBody(p);
    const desc = kinematic ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic();
    p.body = this.world.createRigidBody(desc.setTranslation(p.pos.x, p.pos.y, p.pos.z).setRotation(p.quat).setLinearDamping(0.04).setAngularDamping(0.3));
    this.makeCollider(p, p.body);
  }

  /** Takes a piece out of the physics engine (it may still stand there as far as the game is concerned). */
  private dropBody(p: Piece) {
    if (p.collider) this.byCollider.delete(p.collider.handle);
    if (p.body) this.world.removeRigidBody(p.body);
    else if (p.collider) this.world.removeCollider(p.collider, true);
    p.collider = null;
    p.body = null!;
  }

  private harden(b: Bucket) {
    b.used = this.time;
    if (b.solid) return;
    b.solid = true;
    for (const p of b.list) if (p.kind === 'fixed' && !p.gone && !p.collider) this.makeCollider(p);
  }

  /** Decides which squares of the map the physics engine needs to know about right now. */
  private stream() {
    if (this.frameNo % 3 === 0) {
      const { x, z } = this.focus, want = (bx: number, bz: number, near: boolean) => {
        const b = this.buckets.get((bx + 512) * 1024 + bz + 512);
        if (!b) return;
        b.used = this.time;
        if (!b.solid) { if (near) this.harden(b); else if (!this.queue.includes(b)) this.queue.push(b); }
      };
      const r = Math.ceil(NEAR / BUCKET), px = Math.floor(x / BUCKET), pz = Math.floor(z / BUCKET);
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        const d = Math.hypot(Math.max(0, Math.abs(i) - 0.5), Math.max(0, Math.abs(j) - 0.5)) * BUCKET;
        if (d < NEAR) want(px + i, pz + j, d < 9);
      }
      // rubble needs something to land on, whichever way it is flying
      this.seen.clear();
      for (const p of this.loose) {
        if (p.kind !== 'dynamic') continue;
        const bx = Math.floor(p.pos.x / BUCKET - 0.5), bz = Math.floor(p.pos.z / BUCKET - 0.5), k = (bx + 512) * 1024 + bz + 512;
        if (this.seen.has(k)) continue;
        this.seen.add(k);
        for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) want(bx + i, bz + j, true);
      }
    }
    // the rest a little at a time, so walking down a street never costs a frame
    const t0 = performance.now();
    while (this.queue.length && performance.now() - t0 < 0.7) this.harden(this.queue.shift()!);
    if (this.frameNo % 20 === 0) {
      let n = 0;
      for (const b of this.buckets.values()) {
        if (!b.solid || this.time - b.used < 3) continue;
        b.solid = false;
        for (const p of b.list) if (p.kind === 'fixed' && p.collider) this.dropBody(p);
        if (++n >= 3) break;
      }
    }
  }
  private queue: Bucket[] = [];
  private seen = new Set<number>();

  /** Every piece whose middle is within `r` of a point, seen from above. A copy, so callers may change things as they go. */
  around(x: number, z: number, r: number): Piece[] {
    const out: Piece[] = [], r2 = r * r;
    if (r > 90) {
      // a cut across the whole valley: quicker to look at everything
      for (const p of this.live) if ((p.pos.x - x) ** 2 + (p.pos.z - z) ** 2 <= r2) out.push(p);
      return out;
    }
    const x0 = Math.floor((x - r) / BUCKET), x1 = Math.floor((x + r) / BUCKET), z0 = Math.floor((z - r) / BUCKET), z1 = Math.floor((z + r) / BUCKET);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const b = this.buckets.get((i + 512) * 1024 + j + 512);
      if (b) for (const p of b.list) if (p.kind === 'fixed' && !p.gone && (p.pos.x - x) ** 2 + (p.pos.z - z) ** 2 <= r2) out.push(p);
    }
    for (const p of this.loose) if ((p.pos.x - x) ** 2 + (p.pos.z - z) ** 2 <= r2) out.push(p);
    return out;
  }

  /** The piece of a structure still standing nearest to a point (seen from above, and not up in the roof). */
  nearestOf(structure: number, x: number, z: number, top: number) {
    let best: Piece | null = null, bd = Infinity;
    for (const p of this.byStructure.get(structure) ?? []) {
      if (p.gone || p.kind !== 'fixed') continue;
      const d = (p.pos.x - x) ** 2 + (p.pos.z - z) ** 2 + (p.pos.y > top ? 60 : 0);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /** Every piece a structure was built from. */
  members(structure: number): readonly Piece[] { return this.byStructure.get(structure) ?? []; }

  /** The box on the map a structure stands in, or null if there is nothing of it. */
  footprint(structure: number) {
    const list = this.byStructure.get(structure);
    if (!list?.length) return null;
    const min = new THREE.Vector2(1e9, 1e9), max = new THREE.Vector2(-1e9, -1e9), v = new THREE.Vector3();
    for (const p of list) {
      if (p.size.y < 0.3 && p.pos.y > 3) continue; // eaves hang out over the walls
      v.copy(p.size).multiplyScalar(0.35);
      min.x = Math.min(min.x, p.pos.x - v.x); min.y = Math.min(min.y, p.pos.z - v.z);
      max.x = Math.max(max.x, p.pos.x + v.x); max.y = Math.max(max.y, p.pos.z + v.z);
    }
    return { min, max };
  }

  /** How many of the pieces a structure was built from still stand, and how many there were. */
  standing(structure: number) {
    const list = this.byStructure.get(structure);
    let up = 0;
    if (list) for (const p of list) if (!p.gone && p.kind !== 'dynamic') up++;
    return { up, of: list?.length ?? 0 };
  }

  /** Ground level used when deciding which pieces stand on the ground (the room in mixed reality sits on a slope). */
  floorY = 0;

  /** Turns the "hole onto the real room" look of a piece on or off. */
  private setWindow(p: Piece, on: boolean) {
    if (p.window === on) return;
    p.window = on;
    if (!on) this.ghost(p);
    p.pool?.setGlow(p, on ? -1 : p.glow);
  }

  /**
   * Places where a piece of the real room has been knocked away since the game
   * loop last emptied this list. The room draws over them, so the real thing
   * (which is of course still standing there) no longer shows.
   */
  /** Whether anything that was built can be seen (what moves about always can). */
  set shown(on: boolean) { for (const pool of this.pools) if (pool.sphere) pool.mesh.visible = on; }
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
        p.pool?.hide(p);
      }
      this.unbucket(p);
      this.disturbed.delete(p);
      this.dropBody(p);
      p.pool?.release(p);
      this.byStructure.delete(p.structure);
    }
    for (let i = this.pieces.length - 1; i >= 0; i--) if (set.has(this.pieces[i])) this.pieces.splice(i, 1);
    this.flush();
  }

  /** Takes whole structures of the village away for good, with the blocks they were drawn in where nothing else was. */
  demolish(structures: number[]) {
    const list = structures.flatMap((s) => [...this.members(s)]), pools = new Set(list.map((p) => p.pool));
    this.discard(list);
    for (const s of structures) { this.raised.delete(s); this.sturdy.delete(s); }
    for (const [k, r] of this.roofs) if (structures.includes(r.structure)) this.roofs.delete(k);
    this.pools = this.pools.filter((q) => { if (!pools.has(q) || !q.sphere || q.free.length < q.high) return true; q.dispose(); return false; });
  }

  /** A model of something built, to be looked at and carried about: drawn like the thing itself, and nothing more than that. */
  model(specs: PieceSpec[]) {
    const g = new THREE.Group(), kinds = new Map<string, PieceSpec[]>();
    for (const s of specs) { const k = s.shape ?? ''; let l = kinds.get(k); if (!l) kinds.set(k, (l = [])); l.push(s); }
    for (const [shape, list] of kinds) {
      const pool = this.barePool(g, list.length, shape || undefined);
      for (const s of list) {
        const p = {
          pos: s.p, quat: s.q ?? IDENTITY, size: s.size, radius: s.size.length() / 2, tile: s.tile, fit: !!s.fit, glow: s.glow ?? 0, tint: s.tint ?? WHITE, uvOff: s.uvOff ?? new THREE.Vector3(), window: false,
          ember: s.ember ? s.ember.getHex(THREE.LinearSRGBColorSpace) : 0, emberK: s.emberK ?? 0, grain: Math.round((s.grain ?? 1) * 8), index: -1, pool: null,
        } as unknown as Piece;
        pool.take(p); pool.write(p, this.tmpM);
      }
      pool.flush();
      pool.mesh.frustumCulled = false;
    }
    return g;
  }
  private barePool!: (to: THREE.Object3D, cap: number, shape?: string) => Pool;

  private unbucket(p: Piece) {
    const list = p.bucket?.list, i = list ? list.indexOf(p) : -1;
    if (i >= 0) { list![i] = list![list!.length - 1]; list!.pop(); }
  }

  add(s: PieceSpec): Piece {
    const kind = s.kind ?? 'fixed';
    const temp = s.temp ?? false;
    const later = !temp && !s.shape && this.waiting; // sculpted pieces share one pool wherever they stand
    if (!later && this.main.full) this.recycle(8);
    const q = s.q ?? IDENTITY;
    const density = s.density ?? 2;
    const size = s.size;
    const mass = size.x * size.y * size.z * density;
    const piece: Piece = {
      body: null!, collider: null, pool: null, index: -1, bucket: null, size, radius: size.length() * 0.5, pos: s.p.clone(), quat: q.clone(), mass, density,
      tile: s.tile, fit: !!s.fit, glow: s.glow ?? 0, tint: s.tint ?? WHITE, uvOff: s.uvOff ?? new THREE.Vector3(),
      home: { p: s.p.clone(), q: q.clone() }, kind, frag: s.frag ?? (Math.max(size.x, size.y, size.z) < 0.5 || (!!s.shape && (s.tile === TILE.cloth || s.tile === TILE.steel))), temp, gone: false,
      supports: [], dependents: [], nSupports: 0, grounded: false, structure: s.structure ?? -1, owner: s.owner ?? null,
      born: this.time, thrown: -99, pending: false, lower: false, window: !!s.window, windowHome: !!s.window && !temp, locked: !!s.locked,
      shape: s.shape ?? null, ember: s.ember ? s.ember.getHex(THREE.LinearSRGBColorSpace) : 0, emberK: s.emberK ?? 0, grain: Math.round((s.grain ?? 1) * 8), roof: s.roof ?? 0,
    };
    if (kind !== 'fixed') this.makeBody(piece, kind === 'kinematic');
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
    if (kind === 'fixed') {
      this.shelve(piece);
    }
    if (later) later.push(piece);
    else { (piece.shape ? this.poolFor(piece.shape) : this.main).take(piece); this.write(piece); }
    return piece;
  }

  /** Files a standing piece under the square of the map it stands in. */
  private shelve(p: Piece) {
    const cx = Math.floor(p.pos.x / BUCKET), cz = Math.floor(p.pos.z / BUCKET), key = (cx + 512) * 1024 + cz + 512;
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = new Bucket(cx, cz)));
    b.add(p);
    p.bucket = b;
    if (b.solid) this.makeCollider(p);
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
    p.pool?.hide(p);
    this.dropBody(p);
    if (p.temp) {
      this.unbucket(p);
      if (p.kind === 'dynamic' && !p.owner) this.tempCount--;
      p.pool?.release(p);
      if (p.lower) for (const s of p.supports) { const i = s.dependents.indexOf(p); if (i >= 0) s.dependents.splice(i, 1); }
    } else {
      this.disturbed.add(p);
    }
    this.lostSupport(p);
  }

  /** Recolours a piece (enemies flash when hit, turn blue when frozen). */
  tint(p: Piece, color: THREE.Color) {
    if (p.gone) return;
    p.pool?.setTint(p, color);
  }

  private write(p: Piece) { p.pool?.write(p, this.tmpM); }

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
        A.grounded = a.y0 < this.floorY + (this.raised.get(id) ?? 0) + 0.12;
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
    if (this.glances(p)) return false;
    if (p.gone || p.kind !== 'fixed' || p.locked) return false;
    this.setWindow(p, false);
    if (p.bucket) this.harden(p.bucket); // what stands beside it has to be there to fall against
    this.makeBody(p);
    p.kind = 'dynamic';
    p.born = this.time;
    this.loose.add(p);
    if (!p.temp) this.disturbed.add(p);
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
    if (p.temp) this.enqueue(p); else this.disturbed.add(p);
  }

  /** The reverse of orphan: a broken-off part is taken back (used when the village is restored). */
  adopt(p: Piece, owner: PieceOwner) {
    if (p.gone) return;
    p.owner = owner;
    this.makeBody(p, true);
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
    if (this.glances(p)) return [];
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
    // a body of stone comes apart into stones, a wall into blocks
    const spec = { tint: p.tint, density: p.density, uvOff: p.uvOff, fit, tile, shape: p.shape ? 'chunk' : undefined, ember: p.ember, emberK: p.emberK * 0.6, grain: p.grain };
    this.remove(p);
    for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
      const lo = [bounds[0][i], bounds[1][j], bounds[2][k]];
      const hi = [bounds[0][i + 1], bounds[1][j + 1], bounds[2][k + 1]];
      const local = new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
      const f = this.add({
        p: origin.clone().add(local.clone().applyQuaternion(q)), q, size: new THREE.Vector3(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]),
        tile: spec.tile, fit: false, tint: spec.tint, density: spec.density, kind: 'dynamic', temp: true, shape: spec.shape, emberK: spec.emberK, grain: spec.grain / 8,
        uvOff: spec.fit ? new THREE.Vector3(Math.random(), Math.random(), Math.random()) : spec.uvOff.clone().addScaledVector(local, 1 / TILE_M),
      });
      if (spec.shape) { f.ember = spec.ember; f.pool!.setEmber(f); }
      const spin = new THREE.Vector3().crossVectors(w, local.applyQuaternion(q));
      f.body.setLinvel({ x: lv.x + spin.x, y: lv.y + spin.y, z: lv.z + spin.z }, true);
      f.body.setAngvel(av, true);
      out.push(f);
    }
    return out;
  }

  // ---------------------------------------------------------------- stepping

  /** Enemy parts are moved by hand, not by forces. */
  /** How brightly a piece glows. */
  setGlow(p: Piece, glow: number) { p.glow = glow; p.pool?.setGlow(p, glow); }
  /** How hot its seams are. */
  setEmber(p: Piece, k: number, color?: THREE.Color) { p.emberK = k; if (color) p.ember = color.getHex(THREE.LinearSRGBColorSpace); if (p.shape) p.pool?.setEmber(p); }

  moveKinematic(p: Piece, pos: THREE.Vector3, quat: THREE.Quaternion) {
    if (p.gone || p.kind !== 'kinematic') return;
    p.pos.copy(pos);
    p.quat.copy(quat);
    // (one that was taken off a table and put back has no body until it is rebuilt: it is only seen)
    if (p.body) { p.body.setNextKinematicTranslation(pos); p.body.setNextKinematicRotation(quat); }
    this.write(p);
  }

  /** A piece that was being moved by hand has arrived: from now on it stands there like part of a building. */
  settle(p: Piece) {
    if (p.gone || p.kind !== 'kinematic' || p.owner) return;
    this.dropBody(p);
    p.kind = 'fixed';
    this.loose.delete(p);
    p.home.p.copy(p.pos); p.home.q.copy(p.quat);
    this.shelve(p);
    this.write(p);
  }

  // ---------------------------------------------------------------- picked up by hand

  /** What is in somebody's hand: out of the simulation, and still part of the village. */
  readonly carried = new Set<Piece>();
  /** What rested on what, for things that were put down somewhere else than where they were built. */
  private moved = new Map<Piece, { supports: Piece[]; n: number; grounded: boolean }>();

  /** What a piece was built on, wherever it is now. */
  footing(p: Piece) { return this.moved.get(p)?.supports ?? p.supports; }

  /** Whatever stands on these pieces and on nothing else comes along with them. */
  withLoad(list: Piece[]) {
    const all = new Set(list);
    for (const p of all) for (const d of p.dependents) if (!all.has(d) && !d.gone && !d.owner && d.kind === p.kind && !d.grounded && d.supports.includes(p) && d.supports.every((s) => s.gone || all.has(s))) all.add(d);
    return [...all];
  }

  /** Takes pieces out of where they are, to be carried about as one thing held at `at`. */
  pickUp(list: Piece[], at: THREE.Vector3): Load {
    for (const p of list) {
      this.setWindow(p, false);
      this.dropBody(p);
      if (p.temp && p.kind === 'dynamic') this.tempCount--;
      p.kind = 'kinematic';
      p.pending = false;
      this.loose.delete(p);
      this.carried.add(p);
      if (!p.temp) this.disturbed.add(p);
    }
    for (const p of list) this.lostSupport(p);
    return { list, off: list.map((p) => p.pos.clone().sub(at)), turn: list.map((p) => p.quat.clone()) };
  }

  carry(l: Load, at: THREE.Vector3, turn: THREE.Quaternion) {
    l.list.forEach((p, i) => { if (p.gone) return; p.pos.copy(l.off[i]).applyQuaternion(turn).add(at); p.quat.copy(turn).multiply(l.turn[i]); this.write(p); });
  }

  /** Lets go of them: they fall, each for itself. */
  scatter(l: Load, vel: THREE.Vector3, spin = 0) {
    for (const p of l.list) {
      if (p.gone || !this.carried.delete(p)) continue;
      this.makeBody(p);
      p.kind = 'dynamic';
      p.born = this.time;
      if (vel.length() > 12) p.thrown = this.time;
      this.loose.add(p);
      if (p.temp && !p.owner) this.enqueue(p);
      p.body.setLinvel({ x: vel.x + (Math.random() - 0.5) * spin, y: vel.y + (Math.random() - 0.5) * spin, z: vel.z + (Math.random() - 0.5) * spin }, true);
      p.body.setAngvel({ x: (Math.random() - 0.5) * spin, y: (Math.random() - 0.5) * spin, z: (Math.random() - 0.5) * spin }, true);
    }
  }

  /**
   * Stands them where they are now. `home`: back on what they were built on.
   * Otherwise on `below`, or on the ground.
   */
  stand(l: Load, home: boolean, below: Piece | null = null) {
    const all = new Set(l.list);
    for (const p of l.list) {
      if (p.gone || !this.carried.delete(p)) continue;
      p.kind = 'fixed';
      const was = this.moved.get(p);
      if (home) { if (was) { p.supports = was.supports; p.nSupports = was.n; p.grounded = was.grounded; } }
      else {
        if (!was) this.moved.set(p, { supports: p.supports, n: p.nSupports, grounded: p.grounded });
        p.supports = (was?.supports ?? p.supports).filter((s) => all.has(s));
        p.grounded = false;
        if (!p.supports.length) { if (below && !below.gone) this.stack(p, below); else p.grounded = true; }
        p.nSupports = p.supports.length;
      }
      const back = home && p.pos.distanceToSquared(p.home.p) < 0.01;
      if (back) { p.pos.copy(p.home.p); p.quat.copy(p.home.q); }
      this.unbucket(p);
      this.shelve(p);
      if (back) { this.moved.delete(p); if (p.windowHome) this.setWindow(p, true); } else if (!this.moved.has(p)) this.moved.set(p, { supports: p.supports, n: p.nSupports, grounded: p.grounded });
      this.write(p);
    }
  }

  /** It has gone over the edge of what there is: nothing holds it any more, or gets in its way. */
  drop(p: Piece, pull: number) { p.collider?.setSensor(true); p.body?.setGravityScale(pull, true); }

  /** `top` rests on `below`, and falls when it goes. */
  stack(top: Piece, below: Piece) { top.supports.push(below); top.nSupports++; below.dependents.push(top); }

  step(dt: number) {
    skins.uBeat.value = this.time;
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
        if (Math.random() < this.hold(e.p)) continue;
        if (this.release(e.p)) {
          e.p.body.setAngvel({ x: (Math.random() - 0.5) * 1.2, y: (Math.random() - 0.5) * 0.6, z: (Math.random() - 0.5) * 1.2 }, true);
          if (this.collapses.length < 4) this.collapses.push(e.p.pos.clone());
        }
      }
      this.pendingList = keep;
    }

    this.stream();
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
        } else if (piece.kind === 'dynamic' && !piece.frag && accel > (piece.shape ? BREAK_ACCEL * 2.2 : BREAK_ACCEL) && toBreak.length < 4 && !toBreak.includes(piece)) toBreak.push(piece);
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

  private flush() { for (const pool of this.pools) pool.flush(); }

  /** One piece, as it was built. */
  private back(p: Piece) {
    if (p.gone) { p.gone = false; this.live.add(p); }
    p.pending = false;
    if (p.windowHome) this.setWindow(p, true);
    if (p.kind === 'kinematic' && !this.carried.has(p)) return; // owned and animated by something else
    this.dropBody(p);
    p.kind = 'fixed';
    this.loose.delete(p);
    p.pos.copy(p.home.p);
    p.quat.copy(p.home.q);
    const was = this.moved.get(p);
    if (was) { p.supports = was.supports; p.nSupports = was.n; p.grounded = was.grounded; this.unbucket(p); this.shelve(p); }
    else if (p.bucket?.solid) this.makeCollider(p);
    this.write(p);
  }

  /** Takes pieces out of sight and out of the way, or brings them back, without anything that rests on them noticing. */
  veil(list: Piece[], on: boolean) {
    for (const p of list) {
      if (p.gone) continue;
      p.locked = on; p.collider?.setEnabled(!on);
      if (on) p.pool?.hide(p); else this.write(p);
    }
    this.flush();
  }

  /** Puts back pieces that were only out of the way for a while (what has been removed, and nothing else). */
  recall(list: Piece[]) {
    for (const p of list) if (p.gone && this.disturbed.delete(p)) this.back(p);
    this.flush();
  }

  /**
   * Puts back what was broken within `r` of a place: the lowest pieces first, at most `most` of them, and the rubble
   * that lies there goes. Says where each piece was and where it stands again.
   */
  mend(at: THREE.Vector3, r: number, most: number, ok: (x: number, z: number) => boolean = () => true) {
    const near: Piece[] = [], out: { from: THREE.Vector3; to: THREE.Vector3 }[] = [];
    for (const p of this.disturbed) if (!(p.kind === 'kinematic' && !this.carried.has(p)) && Math.hypot(p.home.p.x - at.x, p.home.p.z - at.z) < r && ok(p.home.p.x, p.home.p.z)) near.push(p);
    if (!near.length) return out;
    near.sort((a, b) => a.home.p.y - b.home.p.y);
    for (const p of near.slice(0, most)) {
      const from = p.pos.clone();
      this.disturbed.delete(p); this.back(p); this.moved.delete(p); this.carried.delete(p);
      out.push({ from, to: p.pos.clone() });
    }
    let swept = 0;
    for (const p of [...this.live]) if (p.temp && !p.owner && swept < most * 2 && Math.hypot(p.pos.x - at.x, p.pos.z - at.z) < r) { this.remove(p); swept++; }
    this.flush();
    return out;
  }

  /** Puts the whole village back together and clears all rubble. */
  restore() {
    // rubble goes; living things made of pieces (enemies) stay
    for (const p of [...this.live]) if (p.temp && !p.owner) this.remove(p);
    this.fifo.length = 0;
    this.fifoHead = 0;
    this.tempCount = 0;
    this.pendingList.length = 0;
    for (const p of this.disturbed) this.back(p);
    this.disturbed.clear();
    this.moved.clear();
    this.carried.clear();
    this.ghosts.length = 0;
    for (const pool of this.pools) if (pool.sphere) pool.sphere.radius = pool.homeRadius;
    this.flush();
  }

  // ---------------------------------------------------------------- queries

  /** Ray cast that reports the piece (if any), the hit point and the surface normal. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) {
    const hit = this.world.castRayAndGetNormal(new RAPIER.Ray(origin, dir), maxDist, true, undefined, undefined, this.playerCollider);
    const far = this.farRay(origin, dir, hit ? hit.timeOfImpact : maxDist);
    if (far) return { point: origin.clone().addScaledVector(dir, far.t), distance: far.t, piece: far.p, normal: far.n };
    if (!hit) return null;
    const point = origin.clone().addScaledVector(dir, hit.timeOfImpact);
    const piece = this.byCollider.get(hit.collider.handle) ?? null;
    return { point, distance: hit.timeOfImpact, piece: piece && !piece.gone ? piece : null, normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z) };
  }

  /** The first standing piece along a ray among those the physics engine isn't holding. */
  private farRay(origin: THREE.Vector3, dir: THREE.Vector3, max: number): { p: Piece; t: number; n: THREE.Vector3 } | null {
    let best: Piece | null = null, bestT = max, axis = 0, sign = 1;
    const q = new THREE.Quaternion(), o = new THREE.Vector3(), d = new THREE.Vector3();
    for (const b of this.buckets.values()) {
      if (b.solid) continue;
      const e = b.enter(origin, dir, bestT);
      if (e < 0) continue;
      for (const p of b.list) {
        if (p.gone || p.kind !== 'fixed') continue;
        o.subVectors(origin, p.pos);
        const along = -o.dot(dir);
        if (along < -p.radius || along - p.radius > bestT || o.lengthSq() - along * along > p.radius * p.radius) continue;
        q.copy(p.quat).invert();
        o.applyQuaternion(q);
        d.copy(dir).applyQuaternion(q);
        let t0 = 0, t1 = bestT, ax = -1;
        for (let k = 0; k < 3 && t0 <= t1; k++) {
          const inv = 1 / (d.getComponent(k) || 1e-9), h = p.size.getComponent(k) / 2, c = o.getComponent(k);
          const a = (-h - c) * inv, z = (h - c) * inv, near = Math.min(a, z);
          if (near > t0) { t0 = near; ax = k; }
          t1 = Math.min(t1, Math.max(a, z));
        }
        if (t0 > t1 || t0 >= bestT || ax < 0) continue;
        best = p; bestT = t0; axis = ax; sign = -Math.sign(d.getComponent(ax));
      }
    }
    return best && { p: best, t: bestT, n: new THREE.Vector3().setComponent(axis, sign).applyQuaternion(best.quat) };
  }

  /** The closest pieces to a point, nearest first. */
  nearest(center: THREE.Vector3, radius: number, max: number, filter?: (p: Piece) => boolean): Piece[] {
    const found: { p: Piece; d: number }[] = [];
    const r2 = radius * radius;
    for (const p of this.around(center.x, center.z, radius)) {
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
    if (p.kind !== 'dynamic' || !p.body) return;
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
  /** A building that is being guarded: most of what hits it glances off. */
  guarded = -1;
  /** Other buildings that hold better than most: how much of what hits them glances off, and whether the player's own magic leaves them alone. */
  readonly sturdy = new Map<number, { hold: number; spare: boolean }>();
  private hold(p: Piece) { return p.kind !== 'fixed' || p.structure < 0 ? 0 : p.structure === this.guarded ? 0.78 : this.sturdy.get(p.structure)?.hold ?? 0; }
  private spared(p: Piece) { return p.kind === 'fixed' && p.structure >= 0 && (p.structure === this.guarded || !!this.sturdy.get(p.structure)?.spare); }
  private glances(p: Piece) { const h = this.hold(p); return h > 0 && Math.random() < h; }

  explode(center: THREE.Vector3, radius: number, strength: number, o: ExplodeOpts = {}) {
    const breakR = o.breakRadius ?? 0;
    const releaseR = o.release ?? radius * 0.72;
    const near: { p: Piece; d: number }[] = [];
    const gone: Piece[] = [];
    const owners = new Map<PieceOwner, { p: Piece; d: number }>();
    for (const p of this.around(center.x, center.z, radius + 3)) {
      // an enemy is hit on the part the blast actually touches, so aiming at a weak point works
      const d = p.owner ? this.gap(p, center) : p.pos.distanceTo(center);
      if (d > radius) continue;
      if (p.owner) {
        const best = owners.get(p.owner);
        if (!best || d < best.d) owners.set(p.owner, { p, d });
        continue;
      }
      // the player's own magic (the kind that hurts enemies) never touches what the player is guarding
      if (o.damage && this.spared(p)) continue;
      if (o.spare !== undefined && p.tile === o.spare && p.kind !== 'dynamic') continue;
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

  /** Distance from a point to the surface of a piece (0 inside it). */
  gap(p: Piece, at: THREE.Vector3) {
    const v = this.v2.subVectors(at, p.pos).applyQuaternion(this.qInv.copy(p.quat).invert());
    return Math.hypot(Math.max(0, Math.abs(v.x) - p.size.x / 2), Math.max(0, Math.abs(v.y) - p.size.y / 2), Math.max(0, Math.abs(v.z) - p.size.z / 2));
  }

  /** Shove everything inside a cone in front of `origin`. Close pieces are knocked loose first. */
  push(origin: THREE.Vector3, dir: THREE.Vector3, range: number, coneDeg: number, strength: number, damage = 0) {
    const cosCone = Math.cos(THREE.MathUtils.degToRad(coneDeg));
    const v = this.v;
    const owners = new Map<PieceOwner, Piece>();
    const first = (p: Piece) => { const o = owners.get(p.owner!); if (!o || this.gap(p, origin) < this.gap(o, origin)) owners.set(p.owner!, p); };
    for (const p of this.around(origin.x, origin.z, range + 3)) {
      v.subVectors(p.pos, origin);
      const d = v.length();
      if (d > range + p.radius || d < 0.01) continue;
      v.divideScalar(d);
      if (v.dot(dir) < cosCone) continue;
      if (p.owner) { first(p); continue; }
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
    for (const p of this.around(center.x, center.z, radius + 1.6)) {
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
      for (const p of this.around(center.x, center.z, ripRadius)) {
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
    const first = (p: Piece) => { const o = owners.get(p.owner!); if (!o || this.gap(p, origin) < this.gap(o, origin)) owners.set(p.owner!, p); };
    const hits: Piece[] = [];
    const half = length / 2;
    for (const p of this.around(origin.x + dir.x * half, origin.z + dir.z * half, half * Math.hypot(dir.x, dir.z) + radius + 3)) {
      v.subVectors(p.pos, origin);
      const t = v.dot(dir);
      if (t < 0 || t > length) continue;
      c.copy(dir).multiplyScalar(t).sub(v); // from the piece to the beam axis
      const reach = radius + p.radius * 0.6;
      if (c.lengthSq() > reach * reach) continue;
      if (p.owner) { first(p); continue; }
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
    const owners = new Map<PieceOwner, Piece[]>();
    for (const p of this.around(wedge.origin.x, wedge.origin.z, range)) {
      const dist = p.pos.distanceTo(wedge.origin);
      if (dist > range) continue;
      if (Math.abs(plane.distanceToPoint(p.pos)) > this.reach(p, n) + (p.owner ? 0.1 : -0.01)) continue;
      if (!wedge.contains(p.pos, p.radius)) continue;
      if (p.locked) continue;
      if (p.owner) { const l = owners.get(p.owner); if (l) l.push(p); else owners.set(p.owner, [p]); continue; }
      cands.push({ p, d: dist });
    }
    // enemies first: the ones that die drop their parts, which are then cut like anything else
    for (const [owner, parts] of owners) {
      owner.cut(parts, parts[0].pos);
      for (const p of parts) if (!p.gone && !p.owner) cands.push({ p, d: p.pos.distanceTo(wedge.origin) });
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
  if (p.tile === TILE.glass || p.tile === TILE.lit) return { tile: TILE.glass, fit: false };
  if (p.tile >= TILE.stonework && p.tile <= TILE.shop3) return { tile: TILE.concrete, fit: false };
  return { tile: p.tile === TILE.window ? TILE.beam : TILE.planks, fit: true };
}
