import * as THREE from 'three';
import type { Stage } from './stage';
import type { Piece } from './pieces';
import { TILE, pieceMaterial } from './atlas';
import type { Cover, Den, Doorway } from './imps';
import { within } from './route';

/** A flat surface of the real room, as the headset reports it. The surface lies in its own XZ plane. */
export interface RoomPlane { matrix: THREE.Matrix4; polygon: { x: number; z: number }[]; label: string; vertical: boolean }
/** A piece of furniture as a box, in its own frame. */
export interface RoomBox { matrix: THREE.Matrix4; min: THREE.Vector3; max: THREE.Vector3; label: string }

const GHOSTS = 3000;
const MAX_BLOCKS = 1500;
const WALL_T = 0.14;

/** What each kind of real thing is made of once it breaks. */
function material(label: string): { tile: number; tint: string } {
  switch (label) {
    case 'wall': case 'ceiling': return { tile: TILE.plaster, tint: '#f1ece2' };
    case 'floor': case 'table': case 'desk': case 'storage': case 'door': case 'shelf': return { tile: TILE.planks, tint: '#c9a678' };
    case 'couch': case 'bed': return { tile: TILE.cloth, tint: '#8e97b8' };
    case 'screen': case 'lamp': return { tile: TILE.metal, tint: '#5a5f6c' };
    case 'plant': return { tile: TILE.thatch, tint: '#6fa85a' };
    default: return { tile: TILE.crate, tint: '#d2b48a' };
  }
}

/**
 * Mixed reality: the room you are really standing in, made breakable.
 *
 * The headset knows the room as a set of flat surfaces (walls, ceiling, table
 * tops...) and furniture boxes. Each becomes a stack of blocks that are drawn
 * as holes in the picture, so the camera view of the real room shows through
 * them. Break a block and it turns into ordinary rubble; behind a broken wall
 * is the valley.
 *
 * The real thing is of course still standing where a block was knocked away,
 * and the camera still sees it. So every knocked-away block leaves an unseen
 * "ghost" behind, and wherever a ghost is in front of the real room, the room
 * is painted over with a drawn version (floorboards, plaster). That is what
 * makes a table look cut in half. Walk up to a ghost and a warning grid
 * appears, because you can still bump into the real thing.
 */
export class Room implements Den {
  door: (() => Doorway) | null = null;
  /** True once the room has been built from a scan. */
  built = false;
  /** A short description of what was found, for the wrist display. */
  summary = '';
  /** The furniture, as boxes on the map. */
  readonly covers: Cover[] = [];
  private min = new THREE.Vector2();
  private max = new THREE.Vector2();
  private walls: { at: THREE.Vector3; into: THREE.Vector3; wide: number }[] = [];
  /** The walls and the ceiling. */
  private shell = -1;
  private pieces: Piece[] = [];
  private structures = new Set<number>();
  private ghostCount = 0;
  private mask: THREE.InstancedMesh;
  private warn: THREE.InstancedMesh;
  private replica: THREE.InstancedMesh;
  private warnMat: THREE.ShaderMaterial;
  private m = new THREE.Matrix4();
  private waited = 0;
  private asked = false;
  private floorY = 0;

  constructor(private stage: Stage, private player: THREE.Group, atlas: THREE.DataArrayTexture) {
    const scene = stage.scene;
    const box = new THREE.BoxGeometry(1, 1, 1);

    // 1. the ghosts mark, in the stencil, every pixel where a knocked-away block used to be in front
    const maskMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
    maskMat.stencilWrite = true;
    maskMat.stencilRef = 1;
    maskMat.stencilFunc = THREE.AlwaysStencilFunc;
    maskMat.stencilZPass = THREE.ReplaceStencilOp;
    this.mask = new THREE.InstancedMesh(box, maskMat, GHOSTS);
    this.mask.count = 0;
    this.mask.frustumCulled = false;
    this.mask.renderOrder = 1;

    // 2. there, the room's blocks are drawn again as solid, textured things instead of holes
    const src = stage.physics.mesh;
    const repMat = pieceMaterial(atlas, true);
    repMat.stencilWrite = true;
    repMat.stencilRef = 1;
    repMat.stencilFunc = THREE.EqualStencilFunc;
    repMat.depthFunc = THREE.LessEqualDepth;
    repMat.polygonOffset = true;
    repMat.polygonOffsetFactor = -1;
    repMat.polygonOffsetUnits = -2;
    this.replica = new THREE.InstancedMesh(src.geometry, repMat, src.instanceMatrix.count);
    this.replica.instanceMatrix = src.instanceMatrix;
    this.replica.instanceColor = src.instanceColor;
    this.replica.count = 0;
    this.replica.frustumCulled = false;
    this.replica.renderOrder = 2;

    // 3. a warning grid over the ghosts, visible only close to the head and hands
    this.warnMat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { near: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] } },
      vertexShader: `varying vec3 vW; varying vec3 vL; varying vec3 vS;
        void main() {
          vL = position;
          vS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: `uniform vec3 near[3]; varying vec3 vW; varying vec3 vL; varying vec3 vS;
        void main() {
          float d = min(distance(vW, near[0]), min(distance(vW, near[1]), distance(vW, near[2])));
          float show = 1.0 - smoothstep(0.35, 1.0, d);
          if (show < 0.01) discard;
          vec3 p = (vL + 0.5) * vS * 8.0;
          vec3 g = abs(fract(p) - 0.5);
          // on each face, lines along the two directions that lie in it
          vec3 e = step(0.499, abs(vL));
          float a = e.x > 0.5 ? min(g.y, g.z) : (e.y > 0.5 ? min(g.x, g.z) : min(g.x, g.y));
          float grid = 1.0 - smoothstep(0.0, 0.09, a);
          gl_FragColor = vec4(1.0, 0.25, 0.2, show * (0.1 + 0.75 * grid));
        }`,
    });
    this.warn = new THREE.InstancedMesh(box, this.warnMat, GHOSTS);
    this.warn.instanceMatrix = this.mask.instanceMatrix;
    this.warn.count = 0;
    this.warn.frustumCulled = false;
    this.warn.renderOrder = 35;

    for (const mesh of [this.mask, this.replica, this.warn]) { mesh.visible = false; scene.add(mesh); }
  }

  /** Call when a mixed-reality session starts. */
  begin() {
    this.clear();
    this.waited = 0;
    this.asked = false;
  }

  /**
   * Each frame until the room is built: reads what the headset knows about the
   * room. If it knows nothing, it is asked once to scan the room; if that
   * brings nothing either, a plain box room is put around the player.
   */
  scan(dt: number, frame: XRFrame | null, base: XRReferenceSpace | null, session: XRSession | null, head: THREE.Vector3) {
    if (this.built || !frame || !base) return;
    this.waited += dt;
    const { planes, boxes } = Room.read(frame, base);

    if (planes.length >= 3 && this.waited > 1) { this.build(planes, boxes, head); return; }
    if (this.waited > 3 && !this.asked) {
      this.asked = true;
      // no room on record: ask the headset to scan one (it shows its own room setup)
      try { (session as unknown as { initiateRoomCapture?: () => Promise<void> })?.initiateRoomCapture?.()?.catch?.(() => {}); } catch { /* not supported */ }
    }
    if (this.waited > 12) this.build(Room.plain(head), [], head, 'No room scan found, so this is a plain room around you');
  }

  /** What the headset knows about the real room right now, in the play space. */
  static read(frame: XRFrame, base: XRReferenceSpace): { planes: RoomPlane[]; boxes: RoomBox[] } {
    const f = frame as unknown as { detectedPlanes?: Set<unknown>; detectedMeshes?: Set<unknown> };
    const planes: RoomPlane[] = [];
    const boxes: RoomBox[] = [];
    try {
      for (const raw of f.detectedPlanes ?? []) {
        const p = raw as { planeSpace: XRSpace; polygon: DOMPointReadOnly[]; orientation?: string; semanticLabel?: string };
        const pose = frame.getPose(p.planeSpace, base);
        if (!pose || !p.polygon || p.polygon.length < 3) continue;
        const matrix = new THREE.Matrix4().fromArray(pose.transform.matrix);
        const up = Math.abs(matrix.elements[5]); // how much the surface's normal points up or down
        planes.push({ matrix, polygon: p.polygon.map((q) => ({ x: q.x, z: q.z })), label: (p.semanticLabel ?? '').toLowerCase(), vertical: p.orientation ? p.orientation.toLowerCase() === 'vertical' : up < 0.5 });
      }
      for (const raw of f.detectedMeshes ?? []) {
        const mesh = raw as { meshSpace: XRSpace; vertices: Float32Array; semanticLabel?: string };
        const label = (mesh.semanticLabel ?? '').toLowerCase();
        if (!label || label === 'global mesh' || !mesh.vertices || mesh.vertices.length < 9) continue;
        const pose = frame.getPose(mesh.meshSpace, base);
        if (!pose) continue;
        const min = new THREE.Vector3(Infinity, Infinity, Infinity), max = new THREE.Vector3(-Infinity, -Infinity, -Infinity), v = new THREE.Vector3();
        for (let i = 0; i < mesh.vertices.length; i += 3) { v.fromArray(mesh.vertices, i); min.min(v); max.max(v); }
        boxes.push({ matrix: new THREE.Matrix4().fromArray(pose.transform.matrix), min, max, label });
      }
    } catch { /* a headset that reports rooms differently: fall through to the plain room */ }
    return { planes, boxes };
  }

  /** A simple 4.4 m room centred on the player, for when the headset has no scan of the real one. */
  static plain(head: THREE.Vector3, w = 4.4, d = 4.4, h = 2.5): RoomPlane[] {
    const planes: RoomPlane[] = [];
    const cx = head.x, cz = head.z;
    const wall = (x: number, z: number, yaw: number, len: number) => {
      // a wall's own frame: X along the wall, Z up it, Y (the normal) into the room
      const m = new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
      m.setPosition(x, h / 2, z);
      planes.push({ matrix: m, polygon: [{ x: -len / 2, z: -h / 2 }, { x: len / 2, z: -h / 2 }, { x: len / 2, z: h / 2 }, { x: -len / 2, z: h / 2 }], label: 'wall', vertical: true });
    };
    wall(cx, cz - d / 2, 0, w);
    wall(cx, cz + d / 2, Math.PI, w);
    wall(cx - w / 2, cz, Math.PI / 2, d);
    wall(cx + w / 2, cz, -Math.PI / 2, d);
    planes.push({ matrix: new THREE.Matrix4().makeTranslation(cx, h, cz), polygon: [{ x: -w / 2, z: -d / 2 }, { x: w / 2, z: -d / 2 }, { x: w / 2, z: d / 2 }, { x: -w / 2, z: d / 2 }], label: 'ceiling', vertical: false });
    return planes;
  }

  /**
   * Builds the breakable room. Everything is given in the player rig's
   * coordinates (the real room), with the floor at height 0.
   */
  build(planes: RoomPlane[], boxes: RoomBox[], head: THREE.Vector3, note = '') {
    this.clear();
    const physics = this.stage.physics;
    this.player.updateMatrixWorld(true);
    const rig = this.player.matrixWorld;
    const rigQ = new THREE.Quaternion().setFromRotationMatrix(rig);
    this.floorY = new THREE.Vector3().setFromMatrixPosition(rig).y;

    interface Block { p: THREE.Vector3; q: THREE.Quaternion; size: THREE.Vector3; label: string; structure: number }
    const blocks: Block[] = [];
    const shell = physics.newStructure();
    this.structures.add(shell); this.shell = shell;
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), normal = new THREE.Vector3();
    const extent = new THREE.Box3();
    let walls = 0, things = 0;

    /** Chops a slab (in a frame given by `m`) into blocks about `cell` across. */
    const slab = (m: THREE.Matrix4, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, cell: number, label: string, structure: number) => {
      m.decompose(pos, q, s);
      const nx = Math.max(1, Math.round((x1 - x0) / cell)), ny = Math.max(1, Math.round((y1 - y0) / cell)), nz = Math.max(1, Math.round((z1 - z0) / cell));
      const sx = (x1 - x0) / nx, sy = (y1 - y0) / ny, sz = (z1 - z0) / nz;
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
        const p = new THREE.Vector3(x0 + sx * (i + 0.5), y0 + sy * (j + 0.5), z0 + sz * (k + 0.5)).applyMatrix4(m);
        extent.expandByPoint(p);
        blocks.push({ p, q: q.clone(), size: new THREE.Vector3(sx, sy, sz), label, structure });
      }
    };

    const furnitureFromBoxes = boxes.length > 0;
    for (const pl of planes) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const v of pl.polygon) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); }
      if (x1 - x0 < 0.15 || z1 - z0 < 0.15) continue;
      pos.setFromMatrixPosition(pl.matrix);
      normal.setFromMatrixColumn(pl.matrix, 1);
      // thickness goes on the side away from the player, so the visible face stays where the real one is
      const away = normal.dot(new THREE.Vector3().subVectors(head, pos)) > 0 ? -1 : 1;
      if (pl.vertical) {
        // doors, windows and pictures lie on a wall that is already there
        if (pl.label && pl.label !== 'wall' && pl.label !== 'other') continue;
        slab(pl.matrix, x0, x1, Math.min(0, away * WALL_T), Math.max(0, away * WALL_T), z0, z1, 0.55, 'wall', shell);
        walls++;
        if (x1 - x0 > 1.2) this.walls.push({ at: pos.clone(), into: normal.clone().multiplyScalar(-away).setY(0).normalize(), wide: x1 - x0 });
      } else if (pl.label === 'floor' || pos.y < 0.15) {
        continue; // the floor is made below, as one unbreakable piece
      } else if (pl.label === 'ceiling' || pos.y > 1.9) {
        slab(pl.matrix, x0, x1, Math.min(0, away * WALL_T), Math.max(0, away * WALL_T), z0, z1, 0.7, 'ceiling', shell);
      } else if (!furnitureFromBoxes) {
        // a table top, a sofa seat: make it a solid block from the floor up to that surface
        const height = pos.y;
        const st = physics.newStructure();
        this.structures.add(st);
        // work in an upright frame with the same footprint, so the block stands on the floor
        const e = pl.matrix.elements;
        const yaw = Math.atan2(-e[2], e[0]); // which way the surface's own X axis points
        const upright = new THREE.Matrix4().makeRotationY(yaw).setPosition(pos.x, 0, pos.z);
        const flipped = e[8] * Math.sin(yaw) + e[10] * Math.cos(yaw) < 0; // a surface facing down has its Z mirrored
        slab(upright, x0, x1, 0, height, flipped ? -z1 : z0, flipped ? -z0 : z1, 0.34, pl.label || 'table', st);
        things++;
      }
    }
    for (const b of boxes) {
      const size = new THREE.Vector3().subVectors(b.max, b.min);
      if (size.x < 0.08 || size.y < 0.08 || size.z < 0.08 || b.label === 'wall' || b.label === 'floor' || b.label === 'ceiling') continue;
      const st = physics.newStructure();
      this.structures.add(st);
      slab(b.matrix, b.min.x, b.max.x, b.min.y, b.max.y, b.min.z, b.max.z, Math.max(0.3, Math.cbrt(size.x * size.y * size.z) / 4), b.label, st);
      things++;
    }

    // too many blocks for the headset: merge by dropping the smallest furniture blocks last
    if (blocks.length > MAX_BLOCKS) blocks.length = MAX_BLOCKS;

    // the floor: one slab that can't be broken, wide enough to sit under the whole room
    if (extent.isEmpty()) extent.setFromCenterAndSize(new THREE.Vector3(head.x, 1, head.z), new THREE.Vector3(4, 2, 4));
    const fc = extent.getCenter(new THREE.Vector3()), fs = extent.getSize(new THREE.Vector3());
    const add = (p: THREE.Vector3, quat: THREE.Quaternion, size: THREE.Vector3, label: string, structure: number, locked = false) => {
      const mat = material(label);
      const piece = physics.add({
        p: p.clone().applyMatrix4(rig), q: rigQ.clone().multiply(quat), size, tile: mat.tile, tint: new THREE.Color(mat.tint),
        structure, window: true, locked, uvOff: new THREE.Vector3(Math.random() * 2, Math.random() * 2, Math.random() * 2),
      });
      this.pieces.push(piece);
    };
    add(new THREE.Vector3(fc.x, -0.4, fc.z), new THREE.Quaternion(), new THREE.Vector3(fs.x + 1.2, 0.8, fs.z + 1.2), 'floor', -1, true);
    // spells that act on the ground should use this floor, not the meadow underneath it
    const centre = new THREE.Vector3(fc.x, 0, fc.z).applyMatrix4(rig);
    this.stage.platform = { x: centre.x, z: centre.z, r: Math.hypot(fs.x, fs.z) / 2 + 0.6, y: this.floorY };
    for (const b of blocks) add(b.p, b.q, b.size, b.label, b.structure);

    // the floor plan, for anything that walks about in here
    const corner = new THREE.Vector3();
    this.min.set(1e9, 1e9); this.max.set(-1e9, -1e9);
    for (const x of [extent.min.x, extent.max.x]) for (const z of [extent.min.z, extent.max.z]) { corner.set(x, 0, z).applyMatrix4(rig); this.min.min(new THREE.Vector2(corner.x, corner.z)); this.max.max(new THREE.Vector2(corner.x, corner.z)); }
    for (const w of this.walls) { w.at.applyMatrix4(rig); w.into.applyQuaternion(rigQ); }
    const plan = new Map<number, Cover>();
    for (const b of blocks) {
      if (b.structure === shell) continue;
      let c = plan.get(b.structure);
      if (!c) plan.set(b.structure, (c = { min: new THREE.Vector2(1e9, 1e9), max: new THREE.Vector2(-1e9, -1e9), height: 0, structure: b.structure }));
      corner.copy(b.p).applyMatrix4(rig);
      const r = Math.min(b.size.x, b.size.z) / 2;
      c.min.x = Math.min(c.min.x, corner.x - r); c.min.y = Math.min(c.min.y, corner.z - r);
      c.max.x = Math.max(c.max.x, corner.x + r); c.max.y = Math.max(c.max.y, corner.z + r);
      c.height = Math.max(c.height, corner.y + b.size.y / 2 - this.floorY);
    }
    this.covers.push(...plan.values());

    // which block rests on which (so a wall with its foot cut away comes down)
    const was = physics.floorY;
    physics.floorY = this.floorY;
    physics.buildSupports(this.structures);
    physics.floorY = was;
    physics.ghosts.length = 0;

    this.built = true;
    this.summary = note || `Your room: ${walls} wall${walls === 1 ? '' : 's'}, ${things} thing${things === 1 ? '' : 's'}`;
    for (const mesh of [this.mask, this.replica, this.warn]) mesh.visible = true;
  }

  inside(x: number, z: number, pad: number) { return x > this.min.x + pad && x < this.max.x - pad && z > this.min.y + pad && z < this.max.y - pad; }

  keep(p: THREE.Vector3, pad: number) { p.x = THREE.MathUtils.clamp(p.x, this.min.x + pad, this.max.x - pad); p.z = THREE.MathUtils.clamp(p.z, this.min.y + pad, this.max.y - pad); }

  stands(c: Cover) { const s = this.stage.physics.standing(c.structure); return s.up > s.of * 0.45; }

  spot(far: number) {
    const f = this.stage.feet;
    for (let i = 0; i < 40; i++) {
      const x = this.min.x + Math.random() * (this.max.x - this.min.x), z = this.min.y + Math.random() * (this.max.y - this.min.y);
      if (!this.inside(x, z, 0.35) || Math.hypot(x - f.x, z - f.z) < far * (1 - i / 80) || this.covers.some((c) => within(c, x, z, 0.25))) continue;
      return new THREE.Vector3(x, this.floorY, z);
    }
    return null;
  }

  get floor() { return this.floorY; }

  /** The wall that is best placed to open something in: in front of the player, wide enough, nothing standing against it. */
  facing(head: THREE.Vector3, look: THREE.Vector3) {
    let best: (typeof this.walls)[number] | null = null, bs = -Infinity;
    for (const w of this.walls) {
      const dx = w.at.x - head.x, dz = w.at.z - head.z, d = Math.hypot(dx, dz) || 1, deep = -(dx * w.into.x + dz * w.into.z);
      if (deep < 0.6) continue;
      let s = ((dx * look.x + dz * look.z) / d) * 2 + Math.min(1, w.wide / 2.4) - Math.abs(deep - 2.2) * 0.25;
      for (const c of this.covers) if (within(c, w.at.x + w.into.x * 0.4, w.at.z + w.into.z * 0.4, 0.5)) s -= c.height > 0.5 ? 1.2 : 0.4;
      if (s > bs) { bs = s; best = w; }
    }
    return best;
  }

  /** The blocks of a wall within this far (along it) of a point. */
  blocksAt(at: THREE.Vector3, into: THREE.Vector3, r: number) {
    return this.pieces.filter((p) => { if (p.structure !== this.shell || !p.windowHome) return false; const dx = p.pos.x - at.x, dz = p.pos.z - at.z; return Math.abs(dx * into.x + dz * into.z) < 0.22 && Math.abs(dx * into.z - dz * into.x) < r; });
  }

  breach() {
    const f = this.stage.feet, open = this.walls.filter((w) => w.at.distanceTo(f) > 1.6 && !this.covers.some((c) => within(c, w.at.x + w.into.x * 0.6, w.at.z + w.into.z * 0.6, 0.3)));
    const w = open[Math.floor(Math.random() * open.length)];
    if (!w) return this.spot(1.8);
    const at = w.at.clone().setY(this.floorY + 0.95);
    this.stage.physics.throwing = false;
    this.stage.physics.explode(at.clone().addScaledVector(w.into, -0.5), 1.5, 5, { breakRadius: 0.95, maxBreak: 14 });
    this.stage.physics.throwing = true;
    this.stage.fx.debris(at, 20, 4, '#f1ece2', 0.05, 0.6);
    for (let i = 0; i < 8; i++) this.stage.fx.dust(at.clone().add(new THREE.Vector3((Math.random() - 0.5), Math.random() - 0.7, (Math.random() - 0.5))), 1);
    this.stage.fx.sfx.at(at).boom(2);
    return w.at.clone().addScaledVector(w.into, 0.35).setY(this.floorY);
  }

  /** Puts every broken piece of the room back. (The physics has already restored the blocks.) */
  restore() {
    this.ghostCount = 0;
    this.mask.count = this.warn.count = 0;
    this.stage.physics.ghosts.length = 0;
  }

  /** Takes the room out of the world (leaving mixed reality). */
  clear() {
    if (this.pieces.length) this.stage.physics.discard(this.pieces);
    this.pieces = [];
    this.structures.clear();
    this.covers.length = this.walls.length = 0;
    this.built = false;
    this.summary = '';
    this.stage.platform = null;
    this.restore();
    for (const mesh of [this.mask, this.replica, this.warn]) mesh.visible = false;
  }

  /** Each frame: take note of freshly broken blocks, and keep the warning grid near the head and hands. */
  update(head: THREE.Vector3, hands: (THREE.Vector3 | null)[]) {
    const physics = this.stage.physics;
    if (!this.built) { physics.ghosts.length = 0; return; }
    if (physics.ghosts.length) {
      for (const g of physics.ghosts) {
        // slightly under size, so a ghost never pokes through the faces of the blocks still standing beside it
        this.m.compose(g.pos, g.quat, g.size.clone().multiplyScalar(0.998));
        this.mask.setMatrixAt(this.ghostCount % GHOSTS, this.m);
        this.ghostCount++;
      }
      physics.ghosts.length = 0;
      this.mask.count = this.warn.count = Math.min(this.ghostCount, GHOSTS);
      this.mask.instanceMatrix.needsUpdate = true;
    }
    const src = physics.mesh;
    this.replica.count = src.count;
    this.replica.instanceColor = src.instanceColor;
    const near = this.warnMat.uniforms.near.value as THREE.Vector3[];
    near[0].copy(head);
    near[1].copy(hands[0] ?? head);
    near[2].copy(hands[1] ?? head);
  }
}
