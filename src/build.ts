import { shapeBox } from './shapes';
import * as THREE from 'three';
import type { Physics, Piece, PieceOwner } from './pieces';
import { TILE, TILE_M } from './atlas';
import type { Keepout } from './terrain';

/** The tools the town is built with: walls, roofs, towers, whole houses, and the small things that stand about. */
export const ROW = 0.9; // height of one course of wall panels
const PANEL = 1.2;
export const THICK = 0.3;
export const Y_AXIS = new THREE.Vector3(0, 1, 0);
export const X_AXIS = new THREE.Vector3(1, 0, 0);

interface BoxOpts { tint?: THREE.Color; density?: number; fit?: boolean; glow?: number; rot?: THREE.Quaternion; uv?: THREE.Vector3; kind?: 'fixed' | 'kinematic'; owner?: PieceOwner }
export interface Opening { at: number; w: number; r0: number; r1: number; fill?: 'door' | 'window' | 'none' }
interface WallOpts { thick?: number; panel?: number; rowH?: number; tint?: THREE.Color; density?: number; openings?: Opening[]; shade?: number; dress?: { shutter: THREE.Color; box?: boolean } }

let seed = 0, roofs = 0;
/** The builders' dice. Reset before a map is built, so it is the same map every time. */
export const reseed = (n = 20261221) => { seed = n >>> 0; };
reseed();
export const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const col = (c: THREE.ColorRepresentation) => new THREE.Color(c);
const LAMP_IRON = col('#5a4a3a'), LAMP_LIGHT = col('#ffb040');
/** A slightly varied version of a colour, so no two panels are identical. */
export const vary = (c: THREE.Color, amount = 0.05) => c.clone().offsetHSL(0, 0, (rand() - 0.5) * amount);

let level = 1;
/** How grand the next thing to be built is: 1 as it was first put up, 2 and 3 once it has been made bigger. */
export const stature = () => level;
export const setStature = (n: number) => { level = Math.min(3, Math.max(1, n)); };
const SWELL = [1, 1, 1.045, 1.09];

export class Builder {
  readonly structure: number;
  /** How much larger than drawn. */
  readonly k = SWELL[level];
  readonly q: THREE.Quaternion;
  private m: THREE.Matrix4;
  /** The roof being built, if it is one. */
  private roofId = 0;
  /** How high the boards of the top floor are. */
  loft = 0;

  constructor(readonly ph: Physics, readonly x: number, readonly z: number, readonly yaw: number, private keepouts: Keepout[]) {
    this.structure = ph.newStructure();
    this.q = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw);
    this.m = new THREE.Matrix4().compose(new THREE.Vector3(x, ph.lift, z), this.q, new THREE.Vector3(this.k, this.k, this.k));
  }

  /** Keeps grass and trees away from this footprint. */
  clear(radius: number, lx = 0, lz = 0) {
    const p = this.world(lx, 0, lz);
    this.keepouts.push({ x: p.x, z: p.z, radius });
    return this;
  }

  world(lx: number, ly: number, lz: number) { return new THREE.Vector3(lx, ly, lz).applyMatrix4(this.m); }

  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, tile: number, o: BoxOpts = {}): Piece {
    return this.ph.add({
      p: this.world(cx, cy, cz), q: o.rot ? this.q.clone().multiply(o.rot) : this.q, size: new THREE.Vector3(sx, sy, sz).multiplyScalar(this.k), tile,
      fit: o.fit, glow: o.glow, tint: o.tint, density: o.density, structure: this.structure, kind: o.kind, owner: o.owner, roof: this.roofId,
      uvOff: o.uv ?? new THREE.Vector3(cx / TILE_M, cy / TILE_M, cz / TILE_M),
    });
  }

  /** A street lantern with a flame in it: `size` is how tall it is. */
  lantern(cx: number, cy: number, cz: number, size = 0.5, shape = 'pr.lantern') {
    const b = shapeBox(shape).size, k = (size * this.k) / b.y;
    return this.ph.add({ p: this.world(cx, cy, cz), q: this.q, size: b.clone().multiplyScalar(k), tile: TILE.steel, shape, tint: LAMP_IRON, ember: LAMP_LIGHT, emberK: 1, grain: 5, density: 0.5, structure: this.structure });
  }

  /** Something sculpted, `tall` high, its middle at (cx, cy, cz). */
  model(shape: string, cx: number, cy: number, cz: number, tall: number, tile: number, o: { tint?: THREE.Color; density?: number; grain?: number; rot?: THREE.Quaternion; /** Stretched this much from front to back. */ deep?: number } = {}) {
    const b = shapeBox(shape).size;
    return this.ph.add({ p: this.world(cx, cy, cz), q: o.rot ? this.q.clone().multiply(o.rot) : this.q, size: new THREE.Vector3(b.x, b.y, b.z * (o.deep ?? 1)).multiplyScalar((tall * this.k) / b.y), tile, shape, tint: o.tint, grain: o.grain ?? 1, density: o.density, structure: this.structure });
  }

  /** A wall of panels in running bond from (ax, az) to (bx, bz), with door and window openings cut out. */
  wall(ax: number, az: number, bx: number, bz: number, y0: number, rows: number, tile: number, o: WallOpts = {}) {
    const thick = o.thick ?? THICK, panel = o.panel ?? PANEL, rowH = o.rowH ?? ROW;
    const dx = bx - ax, dz = bz - az;
    const L = Math.hypot(dx, dz);
    const rot = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, Math.atan2(-dz, dx));
    const tint = o.tint ?? col('#ffffff');
    const openings = o.openings ?? [];
    const place = (a0: number, a1: number, yMid: number, h: number, t: number, tl: number, extra: BoxOpts = {}) => {
      const mid = (a0 + a1) / 2;
      return this.box(ax + (dx * mid) / L, yMid, az + (dz * mid) / L, a1 - a0, h, t, tl, {
        rot, tint: vary(tint, o.shade ?? 0.05), density: o.density, uv: new THREE.Vector3(mid / TILE_M, yMid / TILE_M, 0), ...extra,
      });
    };
    for (let r = 0; r < rows; r++) {
      const y = y0 + (r + 0.5) * rowH;
      // panel boundaries, staggered every other row
      const cuts: number[] = [0];
      for (let a = r % 2 ? panel / 2 : panel; a < L - 0.3; a += panel) cuts.push(a);
      cuts.push(L);
      for (let i = 0; i < cuts.length - 1; i++) {
        let segs: [number, number][] = [[cuts[i], cuts[i + 1]]];
        for (const op of openings) {
          if (r < op.r0 || r > op.r1) continue;
          const c0 = op.at - op.w / 2, c1 = op.at + op.w / 2;
          const next: [number, number][] = [];
          for (const [s, e] of segs) {
            if (e <= c0 || s >= c1) { next.push([s, e]); continue; }
            if (s < c0) next.push([s, c0]);
            if (e > c1) next.push([c1, e]);
          }
          segs = next;
        }
        for (const [s, e] of segs) if (e - s > 0.08) place(s, e, y, rowH, thick, tile);
      }
    }
    for (const op of openings) {
      if (!op.fill || op.fill === 'none') continue;
      const h = (op.r1 - op.r0 + 1) * rowH;
      const y = y0 + op.r0 * rowH + h / 2;
      if (op.fill === 'door') place(op.at - op.w / 2, op.at + op.w / 2, y, h, 0.12, TILE.door, { fit: true, tint: col('#ffffff'), density: 0.7 });
      else {
        place(op.at - op.w / 2, op.at + op.w / 2, y, h, 0.1, TILE.window, { fit: true, glow: 0.85, tint: col('#ffffff'), density: 0.6 });
        if (!o.dress) continue;
        // shutters either side, and a box of flowers on the sill
        const nx = -dz / L, nz = dx / L, out = thick / 2;
        const along = (a: number, off: number) => [ax + (dx * a) / L + nx * off, az + (dz * a) / L + nz * off] as const;
        for (const side of [-1, 1]) {
          const [sx, sz] = along(op.at + side * (op.w / 2 + 0.19), out + 0.03);
          this.box(sx, y, sz, 0.34, h * 0.96, 0.06, TILE.planks, { rot, tint: vary(o.dress.shutter, 0.06), density: 0.4, fit: true });
        }
        if (o.dress.box) {
          const [bx2, bz2] = along(op.at, out + 0.13), y1 = y - h / 2;
          this.box(bx2, y1 - 0.07, bz2, op.w + 0.16, 0.2, 0.26, TILE.crate, { rot, density: 0.4, fit: true });
          this.box(bx2, y1 + 0.1, bz2, op.w + 0.06, 0.16, 0.22, TILE.flowers, { rot, density: 0.2, uv: new THREE.Vector3(op.at * 0.7, y1, 0) });
        }
      }
    }
  }

  /** The triangle of wall under the end of a pitched roof. */
  gable(ax: number, az: number, bx: number, bz: number, y0: number, height: number, tile: number, tint: THREE.Color, thick = THICK) {
    const dx = bx - ax, dz = bz - az;
    const L = Math.hypot(dx, dz);
    const rot = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, Math.atan2(-dz, dx));
    const rh = 0.45;
    for (let i = 0; (i + 0.5) * rh < height; i++) {
      const wide = L * (1 - ((i + 0.5) * rh) / height);
      if (wide < 0.3) break;
      const n = wide > 3.2 ? 3 : wide > 1.5 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const mid = L / 2 - wide / 2 + (wide / n) * (k + 0.5);
        const y = y0 + (i + 0.5) * rh;
        this.box(ax + (dx * mid) / L, y, az + (dz * mid) / L, wide / n, rh, thick, tile, { rot, tint: vary(tint), uv: new THREE.Vector3(mid / TILE_M, y / TILE_M, 0) });
      }
    }
  }

  /** A pitched roof with its ridge along local x. `span` is the building's depth, `y0` the top of the walls. */
  roof(len: number, span: number, y0: number, pitch: number, tile: number, tint: THREE.Color, ov = 0.45, thick = 0.14) {
    const half = span / 2 + THICK / 2;
    const Ls = (half + ov) / Math.cos(pitch);
    const rows = Ls > 4.6 ? 3 : Ls > 2.3 ? 2 : 1;
    const cols = Math.ceil(len / 1.7);
    const cw = len / cols;
    const ridgeY = y0 + half * Math.tan(pitch);
    this.newRoof(len, span);
    const rotA = new THREE.Quaternion().setFromAxisAngle(X_AXIS, pitch).multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, Math.PI));
    const rotB = new THREE.Quaternion().setFromAxisAngle(X_AXIS, -pitch);
    for (const s of [1, -1]) for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const t = ((j + 0.5) * Ls) / rows;
      const cx = -len / 2 + cw * (i + 0.5);
      this.box(cx, ridgeY - t * Math.sin(pitch) + thick / (2 * Math.cos(pitch)) + 0.012, s * t * Math.cos(pitch), cw - 0.012, thick, Ls / rows - 0.012, tile, {
        rot: s > 0 ? rotA : rotB, tint: vary(tint, 0.07), density: 0.55, uv: new THREE.Vector3((s > 0 ? -cx : cx) / TILE_M, 0, -t / TILE_M),
      });
    }
    // ridge beam
    const n = Math.ceil(len / 2.2);
    for (let i = 0; i < n; i++) this.box(-len / 2 + (len / n) * (i + 0.5), ridgeY + thick / Math.cos(pitch) + 0.06, 0, len / n - 0.01, 0.16, 0.24, TILE.beam, { density: 0.6 });
    this.roofId = 0;
    return ridgeY;
  }

  /** From here on what is built is a roof: it lifts off in one piece. */
  private newRoof(len = 0, span = 0) {
    this.roofId = ++roofs;
    if (len) this.ph.roofs.set(roofs, { structure: this.structure, at: this.world(0, this.loft, 0), q: this.q, w: (len - 0.9 - THICK * 2) * this.k, d: (span - THICK * 2) * this.k });
  }

  /** A stepped pyramid roof for towers. */
  spire(cx: number, cz: number, y0: number, base: number, height: number, tint: THREE.Color, tile: number = TILE.roof) {
    const steps = Math.max(3, Math.round(height / 0.5));
    const sh = height / steps;
    this.newRoof();
    for (let i = 0; i < steps; i++) {
      const w = base * (1 - i / steps) + 0.25 * (i / steps);
      this.box(cx, y0 + (i + 0.5) * sh, cz, w, sh, w, tile, { tint: vary(tint, 0.06), density: 0.55 });
    }
    this.roofId = 0;
    return y0 + height;
  }

  /** A solid square pillar of stacked blocks. */
  pillar(cx: number, cz: number, y0: number, rows: number, w: number, d: number, tile: number, tint: THREE.Color, rowH = ROW) {
    for (let r = 0; r < rows; r++) {
      const y = y0 + (r + 0.5) * rowH;
      if (w > 1.3) {
        // two blocks per course, alternating direction so the joints don't line up
        if (r % 2) { this.box(cx - w / 4, y, cz, w / 2, rowH, d, tile, { tint: vary(tint) }); this.box(cx + w / 4, y, cz, w / 2, rowH, d, tile, { tint: vary(tint) }); }
        else { this.box(cx, y, cz - d / 4, w, rowH, d / 2, tile, { tint: vary(tint) }); this.box(cx, y, cz + d / 4, w, rowH, d / 2, tile, { tint: vary(tint) }); }
      } else this.box(cx, y, cz, w, rowH, d, tile, { tint: vary(tint) });
    }
  }
}

interface Floor { rows: number; wall: number; tint: THREE.Color }
export interface HouseOpts {
  w: number; d: number; rows: number; wall: number; wallTint: THREE.Color;
  /** Storeys above the ground floor, from the bottom up. */
  upper?: Floor | Floor[];
  roof: number; roofTint: THREE.Color; pitch?: number; post?: number; doorW?: number; chimney?: boolean; noFrontWindows?: boolean; noDoor?: boolean; trim?: THREE.Color; awning?: THREE.Color; plain?: boolean; /** Length of a wall panel. */ panel?: number;
}

/** A house with its door on the +z side (before rotation) and the roof ridge along x. Returns the builder for extras. */
export function house(ph: Physics, keepouts: Keepout[], x: number, z: number, yaw: number, o: HouseOpts) {
  const b = new Builder(ph, x, z, yaw, keepouts).clear(Math.hypot(o.w, o.d) / 2 + 0.5);
  const hw = o.w / 2, hd = o.d / 2, c = 0.18;
  const pitch = o.pitch ?? 0.72;
  const storey = (y0: number, rows: number, tile: number, tint: THREE.Color, door: boolean, panel = o.panel) => {
    const winRow = Math.min(1, rows - 1);
    const frontL = o.w - 2 * c, sideL = o.d - 2 * c;
    const front: Opening[] = [];
    if (door) front.push({ at: frontL / 2, w: o.doorW ?? 1.2, r0: 0, r1: Math.min(1, rows - 1), fill: 'door' });
    if (!o.noFrontWindows && frontL > 5) front.push({ at: frontL * 0.18, w: 1, r0: winRow, r1: winRow, fill: 'window' }, { at: frontL * 0.82, w: 1, r0: winRow, r1: winRow, fill: 'window' });
    if (!door) front.push({ at: frontL / 2, w: 1, r0: winRow, r1: winRow, fill: 'window' });
    const back: Opening[] = frontL > 5 ? [{ at: frontL * 0.28, w: 1, r0: winRow, r1: winRow, fill: 'window' }, { at: frontL * 0.72, w: 1, r0: winRow, r1: winRow, fill: 'window' }] : [{ at: frontL / 2, w: 1, r0: winRow, r1: winRow, fill: 'window' }];
    const side: Opening[] = [{ at: sideL / 2, w: 1, r0: winRow, r1: winRow, fill: 'window' }];
    const shutter = o.trim ?? col('#4c6f9c');
    const dress = o.plain ? undefined : { shutter, box: true }, bare = o.plain ? undefined : { shutter };
    b.wall(-hw + c, hd, hw - c, hd, y0, rows, tile, { tint, panel, openings: front, dress });
    b.wall(hw - c, -hd, -hw + c, -hd, y0, rows, tile, { tint, panel, openings: back, dress: bare });
    b.wall(-hw, -hd + c, -hw, hd - c, y0, rows, tile, { tint, panel, openings: side, dress });
    b.wall(hw, hd - c, hw, -hd + c, y0, rows, tile, { tint, panel, openings: side, dress });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * hw, y0 + (rows * ROW) / 2, sz * hd, 0.36, rows * ROW, 0.36, o.post ?? TILE.beam, { density: 0.8 });
  };
  storey(0, o.rows, o.wall, o.wallTint, !o.noDoor);
  if (o.awning && !o.noDoor) {
    // a striped awning over the door
    const w = (o.doorW ?? 1.2) + 1.1;
    b.box(0, 2.02, hd + 0.52, w, 0.06, 1.0, TILE.cloth, { rot: new THREE.Quaternion().setFromAxisAngle(X_AXIS, 0.36), tint: o.awning, density: 0.2 });
    for (const sx of [-1, 1]) b.box(sx * (w / 2 - 0.05), 1.02, hd + 0.94, 0.07, 2.04, 0.07, TILE.beam, { density: 0.5 });
  }
  let top = o.rows * ROW;
  const floors = o.upper ? [o.upper].flat() : [], own = floors.length;
  // made bigger: another floor on top each time, and in the end a flag over the roof and lanterns by the door
  for (let n = 1; n < level && floors.length < 3; n++) floors.push({ rows: 2, wall: n % 2 ? TILE.timber : TILE.plaster, tint: vary(col(n % 2 ? '#f6ead0' : '#f0dcb8'), 0.06) });
  for (const f of floors) {
    // floor boards across the whole building, then a second storey on top of them
    const n = Math.ceil((o.w + 0.4) / 1.25);
    const pw = (o.w + 0.4) / n;
    for (let i = 0; i < n; i++) b.box(-hw - 0.2 + pw * (i + 0.5), top + 0.075, 0, pw - 0.01, 0.15, o.d + 0.5, TILE.planks, { density: 0.6 });
    top += 0.15;
    b.loft = top;
    storey(top, f.rows, f.wall, f.tint, false, floors.indexOf(f) < own ? o.panel : 2.4);
    top += f.rows * ROW;
  }
  const attic = floors.at(-1), gableTile = attic?.wall ?? o.wall, gableTint = attic?.tint ?? o.wallTint;
  const gh = (hd + THICK / 2) * Math.tan(pitch) - 0.04;
  b.gable(-hw, -hd - THICK / 2, -hw, hd + THICK / 2, top, gh, gableTile, gableTint);
  b.gable(hw, hd + THICK / 2, hw, -hd - THICK / 2, top, gh, gableTile, gableTint);
  const ridge = b.roof(o.w + 0.9, o.d, top, pitch, o.roof, o.roofTint);
  if (level > 2) {
    const cloth = o.awning ?? o.trim ?? col('#4c6f9c'), x = -o.w * 0.36;
    b.box(x, ridge + 1.2, 0, 0.1, 2.4, 0.1, TILE.beam, { density: 0.7 }); b.box(x + 0.62, ridge + 2.0, 0, 1.15, 0.7, 0.05, TILE.cloth, { tint: cloth, density: 0.3 }); b.box(x, ridge + 2.46, 0, 0.2, 0.2, 0.2, TILE.metal, { tint: col('#f0c050'), density: 1 });
    if (!o.noDoor) for (const s of [-1, 1]) b.lantern(s * ((o.doorW ?? 1.2) / 2 + 0.35), 2.0, hd + 0.34, 0.46);
  }
  if (o.chimney || level > 1) {
    const cx = o.w * 0.26;
    b.box(cx, ridge + 0.5, 0, 0.7, 1.0, 0.7, TILE.brick);
    b.box(cx, ridge + 1.08, 0, 0.84, 0.16, 0.84, TILE.stone);
  }
  return { b, top, ridge };
}

/** Small free-standing things. Each is its own structure so it stands or falls by itself. */
export class Props {
  /** The light of every street lamp. */
  readonly lamps: Piece[] = [];
  /** Beds of coals: as long as one is where it was laid, a fire burns on it. */
  readonly hearths: { on: Piece; size: number }[] = [];
  constructor(private ph: Physics, private keepouts: Keepout[]) {}
  private at(x: number, z: number, yaw = 0, clear = 0) {
    const b = new Builder(this.ph, x, z, yaw, this.keepouts);
    if (clear) b.clear(clear);
    return b;
  }
  crate(x: number, z: number, yaw = 0, s = 0.7, y = 0) { this.at(x, z, yaw, s * 0.8).box(0, y + s / 2, 0, s, s, s, TILE.crate, { fit: true, density: 0.5 }); }
  crates(x: number, z: number, yaw = 0) {
    const b = this.at(x, z, yaw, 1.2);
    b.box(-0.4, 0.35, 0, 0.7, 0.7, 0.7, TILE.crate, { fit: true, density: 0.5 });
    b.box(0.4, 0.35, 0.05, 0.7, 0.7, 0.7, TILE.crate, { fit: true, density: 0.5 });
    b.box(0.05, 1.0, 0, 0.6, 0.6, 0.6, TILE.crate, { fit: true, density: 0.5 });
  }
  barrel(x: number, z: number) { this.at(x, z, rand() * 3, 0.5).box(0, 0.45, 0, 0.56, 0.9, 0.56, TILE.planks, { density: 0.5, tint: col('#b58a5a') }); }
  hay(x: number, z: number, yaw = 0, stack = 1) {
    const b = this.at(x, z, yaw, 1);
    for (let i = 0; i < stack; i++) b.box(i % 2 ? 0.1 : 0, 0.35 + i * 0.7, 0, 1.3, 0.7, 0.8, TILE.hay, { density: 0.25 });
  }
  lamp(x: number, z: number) {
    const b = this.at(x, z, 0, 0.4);
    b.box(0, 1.35, 0, 0.14, 2.7, 0.14, TILE.beam, { density: 0.8 });
    b.box(0.26, 2.6, 0, 0.5, 0.1, 0.1, TILE.metal, { density: 1 });
    b.box(0.2, 2.42, 0, 0.42, 0.06, 0.06, TILE.metal, { density: 1, rot: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.75) });
    b.box(0, 2.74, 0, 0.2, 0.08, 0.2, TILE.metal, { density: 1 });
    this.lamps.push(b.lantern(0.44, 2.3, 0, 0.52));
  }
  fence(ax: number, az: number, bx: number, bz: number) {
    const L = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(L / 2));
    const yaw = Math.atan2(-(bz - az), bx - ax);
    const b = this.at(ax, az, yaw);
    const step = L / n;
    for (let i = 0; i <= n; i++) b.box(i * step, 0.55, 0, 0.14, 1.1, 0.14, TILE.beam, { density: 0.7 });
    for (let i = 0; i < n; i++) for (const y of [0.45, 0.85]) b.box((i + 0.5) * step, y, 0, step - 0.1, 0.1, 0.06, TILE.planks, { density: 0.6 });
  }
  stall(x: number, z: number, yaw: number, tint: THREE.Color) {
    const b = this.at(x, z, yaw, 2);
    for (const sx of [-1.25, 1.25]) for (const sz of [-0.8, 0.8]) b.box(sx, 1.15, sz, 0.12, 2.3, 0.12, TILE.beam, { density: 0.7 });
    b.box(0, 2.36, 0, 2.9, 0.1, 2.0, TILE.cloth, { tint, density: 0.3 });
    b.box(-0.8, 0.4, 0.55, 0.8, 0.8, 0.7, TILE.crate, { fit: true, density: 0.5 });
    b.box(0.8, 0.4, 0.55, 0.8, 0.8, 0.7, TILE.crate, { fit: true, density: 0.5 });
    b.box(0, 0.86, 0.55, 2.6, 0.1, 0.9, TILE.planks, { density: 0.6 });
    // goods on the counter
    const goods = ['#d0452c', '#e2a52a', '#6aa03a', '#b66ad0', '#e8e0c8'];
    for (let i = 0; i < 5; i++) b.box(-1 + i * 0.5, 1.03, 0.5 + (rand() - 0.5) * 0.3, 0.3, 0.24, 0.3, TILE.cloth, { tint: col(goods[i]), density: 0.4 });
  }
  cart(x: number, z: number, yaw: number) {
    const b = this.at(x, z, yaw, 1.6);
    for (const sx of [-0.75, 0.75]) for (const sz of [-0.62, 0.62]) b.box(sx, 0.4, sz, 0.8, 0.8, 0.12, TILE.planks, { density: 0.6, tint: col('#8a6a48') });
    b.box(0, 0.75, 0, 2.4, 0.12, 1.1, TILE.planks, { density: 0.6 });
    for (const sz of [-0.5, 0.5]) b.box(0, 1.06, sz, 2.4, 0.5, 0.08, TILE.planks, { density: 0.6 });
    b.box(-0.3, 1.05, 0, 1.2, 0.5, 0.8, TILE.hay, { density: 0.25 });
  }
  woodpile(x: number, z: number, yaw: number) {
    const b = this.at(x, z, yaw, 1.2);
    for (let r = 0; r < 3; r++) for (let i = 0; i < 3 - r; i++) b.box(0, 0.14 + r * 0.27, -0.3 + i * 0.3 + r * 0.15, 1.6, 0.26, 0.28, TILE.beam, { density: 0.6, tint: vary(col('#c9a074'), 0.15) });
  }
  bench(x: number, z: number, yaw: number) {
    const b = this.at(x, z, yaw, 0.9);
    for (const sx of [-0.7, 0.7]) b.box(sx, 0.22, 0, 0.12, 0.44, 0.4, TILE.beam, { density: 0.7 });
    b.box(0, 0.49, 0, 1.7, 0.1, 0.46, TILE.planks, { density: 0.6 });
  }
}

export interface Blade { off: THREE.Vector3; size: [number, number, number]; tile: number; tint?: THREE.Color }

/** Something that turns until it is broken: the windmills' sails, the mill wheel. It turns about the building's own z axis. */
export class Spinner implements PieceOwner {
  private blades: { piece: Piece; offset: THREE.Vector3; rot: THREE.Quaternion }[] = [];
  private angle = 0;
  private broken = false;
  private hubWorld = new THREE.Vector3();
  private axis = new THREE.Vector3();
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private spin = new THREE.Quaternion();

  /** `arms` copies of the parts in `arm` (drawn pointing up) are spread evenly round the hub. */
  constructor(private ph: Physics, private b: Builder, private hub: THREE.Vector3, private axle: Piece, arms: number, arm: Blade[], private speed: number) {
    this.hubWorld.copy(b.world(hub.x, hub.y, hub.z));
    this.axis.set(0, 0, 1).applyQuaternion(b.q);
    for (let i = 0; i < arms; i++) {
      const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (i / arms) * Math.PI * 2);
      for (const { off, size, tile, tint } of arm) {
        const offset = off.clone().applyQuaternion(rot), local = offset.clone().add(hub);
        const piece = b.box(local.x, local.y, local.z, size[0], size[1], size[2], tile, { rot, kind: 'kinematic', owner: this, density: 0.4, tint });
        this.blades.push({ piece, offset, rot });
      }
    }
  }

  hit() { this.shatter(); }
  cut() { this.shatter(); }

  private shatter() {
    if (this.broken) return;
    this.broken = true;
    for (const bl of this.blades) {
      if (bl.piece.gone) continue;
      // fly off the way the sail was moving
      const r = bl.piece.pos.clone().sub(this.hubWorld);
      this.ph.orphan(bl.piece, new THREE.Vector3().crossVectors(this.axis, r).multiplyScalar(0.7));
    }
  }

  update(dt: number) {
    if (this.broken) return;
    if (this.axle.gone || this.axle.kind !== 'fixed') { this.shatter(); return; }
    this.angle += dt * this.speed;
    this.spin.setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.angle);
    for (const bl of this.blades) {
      this.p.copy(bl.offset).applyQuaternion(this.spin).add(this.hub);
      this.q.copy(this.b.q).multiply(this.spin).multiply(bl.rot);
      this.ph.moveKinematic(bl.piece, this.b.world(this.p.x, this.p.y, this.p.z), this.q);
    }
  }

  restore() {
    // (not while its hub is still in pieces, which it may be when only part of the town has been mended)
    if (this.axle.gone || this.axle.kind !== 'fixed') return;
    this.broken = false;
    for (const bl of this.blades) this.ph.adopt(bl.piece, this);
  }
}

/** A cloth-sailed windmill. */
export function windmill(t: Town, x: number, z: number, yaw: number, roofTint: THREE.Color) {
  const b = new Builder(t.ph, x, z, yaw, t.keepouts).clear(4.6);
  const w = 4.6, hw = w / 2, rows = 6 + level * 2, th = 0.45, stone = col('#f6efe0');
  b.wall(-hw + 0.23, hw, hw - 0.23, hw, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (w - 0.46) / 2, w: 1.2, r0: 0, r1: 1, fill: 'door' }, { at: (w - 0.46) / 2, w: 1, r0: 4, r1: 4, fill: 'window' }] });
  b.wall(hw - 0.23, -hw, -hw + 0.23, -hw, 0, rows, TILE.stone, { thick: th, tint: stone });
  b.wall(-hw, -hw + 0.23, -hw, hw - 0.23, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (w - 0.46) / 2, w: 1, r0: 2, r1: 2, fill: 'window' }] });
  b.wall(hw, hw - 0.23, hw, -hw + 0.23, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (w - 0.46) / 2, w: 1, r0: 5, r1: 5, fill: 'window' }] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * hw, (rows * ROW) / 2, sz * hw, 0.5, rows * ROW, 0.5, TILE.stone);
  b.box(0, rows * ROW + 0.1, 0, w + 0.8, 0.2, w + 0.8, TILE.planks);
  b.spire(0, 0, rows * ROW + 0.2, w + 0.5, 3, roofTint);
  const hubY = rows * ROW - 0.9;
  const axle = b.box(0, hubY, hw + 0.75, 0.34, 0.34, 1.0, TILE.beam);
  t.spinners.push(new Spinner(t.ph, b, new THREE.Vector3(0, hubY, hw + 1.05), axle, 4, [
    { off: new THREE.Vector3(0, 2.5, 0), size: [0.16, 4.6, 0.12], tile: TILE.beam },
    { off: new THREE.Vector3(0.6, 2.9, 0.02), size: [1.0, 3.4, 0.05], tile: TILE.cloth, tint: col(['#efe6d2', '#efe6d2', '#f0d9a0', '#e8a08a'][level]) },
  ], 0.7));
  t.building('windmill', b, 10);
}

/** A gate across a road, with a wall and a corner tower on each side. `reach` is how far the wall runs left and right. */
export function gate(t: Town, x: number, z: number, reach: [number, number], tints: [THREE.Color, THREE.Color], wallStone = col('#fff4e0')) {
  const b = new Builder(t.ph, x, z, 0, t.keepouts);
  for (const s of [-1, 1]) {
    b.pillar(s * 3.6, 0, 0, 5, 2.4, 2.4, TILE.stone, wallStone);
    b.clear(2.4, s * 3.6, 0);
  }
  // the arch stone spans the road and rests on both pillars
  b.box(0, 4.5 + 0.5, 0, 5.4, 1.0, 1.6, TILE.stone, { tint: wallStone });
  for (const s of [-1, 1]) b.box(s * 3.75, 5, 0, 2.1, 1.0, 1.6, TILE.stone, { tint: vary(wallStone) });
  for (let i = -3; i <= 3; i++) if (i % 2 === 0) b.box(i * 0.8, 5.5 + 0.35, 0.55, 0.7, 0.7, 0.5, TILE.stone, { tint: vary(wallStone) });
  // banners either side of the arch
  for (const s of [-1, 1]) b.box(s * 3.6, 3.2, 1.25, 1.0, 2.2, 0.06, TILE.cloth, { tint: col('#b83a2c'), density: 0.3 });
  b.lantern(0, 5, 0.86, 0.86, 'pr.crest');
  [-1, 1].forEach((s, k) => {
    const x0 = s * 4.8, x1 = s * reach[k];
    b.wall(x0, 0, x1, 0, 0, 4, TILE.stone, { thick: 0.9, panel: 1.8, tint: wallStone });
    const n = Math.round(Math.abs(x1 - x0) / 1.8);
    for (let i = 0; i < n; i += 2) b.box(x0 + s * (i + 0.5) * 1.8, 3.6 + 0.35, 0.2, 1.2, 0.7, 0.5, TILE.stone, { tint: vary(wallStone) });
    for (let d = 0; d <= reach[k] - 4.8; d += 3) b.clear(2, x0 + s * d, 0);
    // a round-ish corner tower at each end
    const e = x1 + s * 1.6;
    b.pillar(e, 0, 0, 6, 3, 3, TILE.stone, wallStone);
    b.box(e, 5.5, 0, 3.6, 0.2, 3.6, TILE.stone, { tint: col('#d8d4cc') });
    b.spire(e, 0, 5.6, 3.4, 2.6, tints[k]);
    b.clear(2.8, e, 0);
  });
  t.building('gate', b, 6);
}

/** A whole building, for keeping count of what is still standing. */
export interface Building { name: string; x: number; z: number; height: number; structure: number }

/** A set of traffic lights, red over amber over green. `axis` 0: for whoever drives north or south, 1: east or west. */
export interface Signal { axis: 0 | 1; lamps: Piece[] }

/** What every part of the town is built with. */
export interface Town {
  ph: Physics;
  keepouts: Keepout[];
  props: Props;
  spinners: Spinner[];
  /** Red lights on the tips of towers, that blink. */
  beacons: Piece[];
  signals: Signal[];
  building(name: string, b: Builder, height: number): void;
}

