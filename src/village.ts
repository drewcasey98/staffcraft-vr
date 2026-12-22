import * as THREE from 'three';
import type { Physics, Piece, PieceOwner } from './pieces';
import { TILE, TILE_M } from './atlas';
import type { Keepout, Plaza, Road } from './terrain';

/**
 * The village of Emberfall, built piece by piece. Everything here is a physics
 * piece, so everything can be knocked down, cut or blown up.
 *
 * Map: +z is south (where the player starts, outside the gate), -z is north
 * (the chapel, and beyond it the tallest mountains).
 */
const ROW = 0.9; // height of one course of wall panels
const PANEL = 1.2;
const THICK = 0.3;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

export const ROADS: Road[] = [
  { ax: 0, az: 47, bx: 0, bz: 6, w: 3.6 }, // in through the gate
  { ax: -22, az: 3, bx: 21, bz: 3, w: 3 }, // the cross street
  { ax: 0, az: -6, bx: 0, bz: -17.5, w: 3 }, // up to the chapel
  { ax: 8, az: -3, bx: 22, bz: -22, w: 2.2 }, // out to the windmill
  { ax: -8, az: -4, bx: -20, bz: -24, w: 2.2 }, // out to the watchtower
];
export const PLAZAS: Plaza[] = [{ x: 0, z: 0, r: 8.5 }, { x: 0, z: 31, r: 4.2 }];
export const SPAWN = new THREE.Vector3(0, 0, 40);

interface BoxOpts { tint?: THREE.Color; density?: number; fit?: boolean; glow?: number; rot?: THREE.Quaternion; uv?: THREE.Vector3; kind?: 'fixed' | 'kinematic'; owner?: PieceOwner }
interface Opening { at: number; w: number; r0: number; r1: number; fill?: 'door' | 'window' | 'none' }
interface WallOpts { thick?: number; panel?: number; rowH?: number; tint?: THREE.Color; density?: number; openings?: Opening[]; shade?: number; dress?: { shutter: THREE.Color; box?: boolean } }

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rand = rng(20261221);
const col = (c: THREE.ColorRepresentation) => new THREE.Color(c);
/** A slightly varied version of a colour, so no two panels are identical. */
const vary = (c: THREE.Color, amount = 0.05) => c.clone().offsetHSL(0, 0, (rand() - 0.5) * amount);

class Builder {
  readonly structure: number;
  readonly q: THREE.Quaternion;
  private m: THREE.Matrix4;

  constructor(readonly ph: Physics, readonly x: number, readonly z: number, readonly yaw: number, private keepouts: Keepout[]) {
    this.structure = ph.newStructure();
    this.q = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw);
    this.m = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), this.q, new THREE.Vector3(1, 1, 1));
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
      p: this.world(cx, cy, cz), q: o.rot ? this.q.clone().multiply(o.rot) : this.q, size: new THREE.Vector3(sx, sy, sz), tile,
      fit: o.fit, glow: o.glow, tint: o.tint, density: o.density, structure: this.structure, kind: o.kind, owner: o.owner,
      uvOff: o.uv ?? new THREE.Vector3(cx / TILE_M, cy / TILE_M, cz / TILE_M),
    });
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
    return ridgeY;
  }

  /** A stepped pyramid roof for towers. */
  spire(cx: number, cz: number, y0: number, base: number, height: number, tint: THREE.Color, tile: number = TILE.roof) {
    const steps = Math.max(3, Math.round(height / 0.5));
    const sh = height / steps;
    for (let i = 0; i < steps; i++) {
      const w = base * (1 - i / steps) + 0.25 * (i / steps);
      this.box(cx, y0 + (i + 0.5) * sh, cz, w, sh, w, tile, { tint: vary(tint, 0.06), density: 0.55 });
    }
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

interface HouseOpts {
  w: number; d: number; rows: number; wall: number; wallTint: THREE.Color;
  upper?: { rows: number; wall: number; tint: THREE.Color };
  roof: number; roofTint: THREE.Color; pitch?: number; post?: number; doorW?: number; chimney?: boolean; noFrontWindows?: boolean; noDoor?: boolean; trim?: THREE.Color; awning?: THREE.Color; plain?: boolean;
}

/** A house with its door on the +z side (before rotation) and the roof ridge along x. Returns the builder for extras. */
function house(ph: Physics, keepouts: Keepout[], x: number, z: number, yaw: number, o: HouseOpts) {
  const b = new Builder(ph, x, z, yaw, keepouts).clear(Math.hypot(o.w, o.d) / 2 + 0.5);
  const hw = o.w / 2, hd = o.d / 2, c = 0.18;
  const pitch = o.pitch ?? 0.72;
  const storey = (y0: number, rows: number, tile: number, tint: THREE.Color, door: boolean) => {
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
    b.wall(-hw + c, hd, hw - c, hd, y0, rows, tile, { tint, openings: front, dress });
    b.wall(hw - c, -hd, -hw + c, -hd, y0, rows, tile, { tint, openings: back, dress: bare });
    b.wall(-hw, -hd + c, -hw, hd - c, y0, rows, tile, { tint, openings: side, dress });
    b.wall(hw, hd - c, hw, -hd + c, y0, rows, tile, { tint, openings: side, dress });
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
  if (o.upper) {
    // floor boards across the whole building, then a second storey on top of them
    const n = Math.ceil((o.w + 0.4) / 1.25);
    const pw = (o.w + 0.4) / n;
    for (let i = 0; i < n; i++) b.box(-hw - 0.2 + pw * (i + 0.5), top + 0.075, 0, pw - 0.01, 0.15, o.d + 0.5, TILE.planks, { density: 0.6 });
    top += 0.15;
    storey(top, o.upper.rows, o.upper.wall, o.upper.tint, false);
    top += o.upper.rows * ROW;
  }
  const gableTile = o.upper?.wall ?? o.wall, gableTint = o.upper?.tint ?? o.wallTint;
  const gh = (hd + THICK / 2) * Math.tan(pitch) - 0.04;
  b.gable(-hw, -hd - THICK / 2, -hw, hd + THICK / 2, top, gh, gableTile, gableTint);
  b.gable(hw, hd + THICK / 2, hw, -hd - THICK / 2, top, gh, gableTile, gableTint);
  const ridge = b.roof(o.w + 0.9, o.d, top, pitch, o.roof, o.roofTint);
  if (o.chimney) {
    const cx = o.w * 0.26;
    b.box(cx, ridge + 0.5, 0, 0.7, 1.0, 0.7, TILE.brick);
    b.box(cx, ridge + 1.08, 0, 0.84, 0.16, 0.84, TILE.stone);
  }
  return { b, top, ridge };
}

/** Small free-standing things. Each is its own structure so it stands or falls by itself. */
class Props {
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
    b.box(0.44, 2.36, 0, 0.24, 0.32, 0.24, TILE.glow, { tint: col('#ffc060'), glow: 1.6, density: 0.5 });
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

/** The windmill's sails turn until something breaks them. */
class Sails implements PieceOwner {
  private blades: { piece: Piece; offset: THREE.Vector3; rot: THREE.Quaternion }[] = [];
  private angle = 0;
  private broken = false;
  private hubWorld = new THREE.Vector3();
  private axis = new THREE.Vector3();
  private p = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private spin = new THREE.Quaternion();

  constructor(private ph: Physics, private b: Builder, private hub: THREE.Vector3, private axle: Piece) {
    this.hubWorld.copy(b.world(hub.x, hub.y, hub.z));
    this.axis.set(0, 0, 1).applyQuaternion(b.q);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      const rot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a);
      // a spar and a cloth sail, both pointing "up" before the blade's own rotation
      const add = (off: THREE.Vector3, sx: number, sy: number, sz: number, tile: number, tint?: THREE.Color) => {
        const local = off.clone().applyQuaternion(rot).add(hub);
        const piece = b.box(local.x, local.y, local.z, sx, sy, sz, tile, { rot, kind: 'kinematic', owner: this, density: 0.4, tint });
        this.blades.push({ piece, offset: off.clone().applyQuaternion(rot), rot });
      };
      add(new THREE.Vector3(0, 2.5, 0), 0.16, 4.6, 0.12, TILE.beam);
      add(new THREE.Vector3(0.6, 2.9, 0.02), 1.0, 3.4, 0.05, TILE.cloth, col('#efe6d2'));
    }
  }

  hit() { this.shatter(); }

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
    this.angle += dt * 0.7;
    this.spin.setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.angle);
    for (const bl of this.blades) {
      this.p.copy(bl.offset).applyQuaternion(this.spin).add(this.hub);
      this.q.copy(this.b.q).multiply(this.spin).multiply(bl.rot);
      this.ph.moveKinematic(bl.piece, this.b.world(this.p.x, this.p.y, this.p.z), this.q);
    }
  }

  restore() {
    this.broken = false;
    for (const bl of this.blades) this.ph.adopt(bl.piece, this);
  }
}

export interface Village {
  keepouts: Keepout[];
  /** Places enemies like to head for, and good spots to drop things. */
  landmarks: { name: string; x: number; z: number; height: number }[];
  update(dt: number): void;
  restore(): void;
}

export function buildVillage(ph: Physics): Village {
  const keepouts: Keepout[] = [];
  const props = new Props(ph, keepouts);
  const landmarks: Village['landmarks'] = [];
  const H = Math.PI / 2;

  const cream = col('#fff3d6'), white = col('#ffffff'), rose = col('#ffc2b4'), sage = col('#cfeac0'), ochre = col('#ffd98a'), sky = col('#c4def6'), apricot = col('#ffc890');
  const red = col('#c8432a'), rust = col('#b85c2c'), blue = col('#3f6fae'), green = col('#4f9050'), slate = col('#6f7684'), plum = col('#93486f'), straw = col('#fff0c0'), teal = col('#2f8f8a'), navy = col('#35508a'), wine = col('#a63a3a'), forest = col('#3f7a48');

  // ---- cottages
  const cottages: [number, number, number, Partial<HouseOpts>][] = [
    [13, -8.5, -H, { w: 6.4, d: 5, wall: TILE.timber, wallTint: cream, roofTint: red, chimney: true, trim: teal, awning: col('#e8563a') }],
    [15.5, 9.5, -H, { w: 5.6, d: 4.6, wall: TILE.plaster, wallTint: rose, roofTint: blue, trim: navy }],
    [-13.5, 10.5, H, { w: 6, d: 4.8, wall: TILE.timber, wallTint: sage, roofTint: green, chimney: true, trim: wine, awning: col('#f0c040') }],
    [-9.5, 21.5, H, { w: 5.4, d: 4.6, wall: TILE.stone, wallTint: white, roof: TILE.thatch, roofTint: straw, post: TILE.stone, trim: forest }],
    [9.5, 20, -H, { w: 6, d: 4.8, wall: TILE.timber, wallTint: ochre, roofTint: rust, chimney: true, trim: navy, awning: col('#4a8fd8') }],
    [-25, -13, 0.45, { w: 5.6, d: 4.6, wall: TILE.plaster, wallTint: sky, roof: TILE.thatch, roofTint: straw, trim: wine }],
    [21.5, -15, -0.5 - H, { w: 6, d: 4.8, wall: TILE.brick, wallTint: white, roofTint: slate, chimney: true, post: TILE.stone, trim: forest }],
    [9, -17.5, -H, { w: 5.4, d: 4.4, wall: TILE.timber, wallTint: apricot, roofTint: plum, trim: teal }],
    [-10.5, -14.5, H + 0.5, { w: 5.6, d: 4.6, wall: TILE.stone, wallTint: white, roofTint: red, post: TILE.stone, chimney: true, trim: navy, awning: col('#58b070') }],
  ];
  for (const [x, z, yaw, o] of cottages) {
    house(ph, keepouts, x, z, yaw, { w: 6, d: 5, rows: 3, wall: TILE.timber, wallTint: cream, roof: TILE.roof, roofTint: red, ...o });
    landmarks.push({ name: 'cottage', x, z, height: 5 });
  }

  // ---- the inn: stone below, timber above
  {
    const { b } = house(ph, keepouts, -15.5, -2.5, H, {
      w: 9.6, d: 7, rows: 3, wall: TILE.stone, wallTint: white, post: TILE.stone, upper: { rows: 3, wall: TILE.timber, tint: cream }, roof: TILE.roof, roofTint: col('#8f3a2a'), chimney: true, pitch: 0.75,
    });
    // a hanging sign and a lantern by the door
    b.box(1.5, 2.55, 3.95, 0.1, 0.1, 0.9, TILE.metal);
    b.box(1.5, 2.1, 4.2, 0.08, 0.7, 0.9, TILE.cloth, { tint: col('#d8b040'), density: 0.4 });
    b.box(-1.3, 2.2, 3.72, 0.22, 0.3, 0.22, TILE.glow, { tint: col('#ffc060'), glow: 1.6 });
    landmarks.push({ name: 'inn', x: -15.5, z: -2.5, height: 9 });
    props.barrel(-10.6, 1.4); props.barrel(-10.4, 2.2); props.crates(-10.8, -6.6, 0.3); props.bench(-10.9, -4.2, H);
  }

  // ---- the chapel, with its bell tower facing the plaza
  {
    const stone = col('#f4f1ea');
    const { b } = house(ph, keepouts, 0, -25.5, -H, { w: 10.4, d: 6.6, rows: 4, wall: TILE.stone, wallTint: stone, post: TILE.stone, roof: TILE.roof, roofTint: slate, pitch: 0.95, noDoor: true, noFrontWindows: true });
    // the tower stands at the +x end (which faces south after rotation)
    const tx = 5.2 + 1.75, tw = 3.2, th = 0.4;
    const rows = 10;
    b.wall(tx + tw / 2, tw / 2 - 0.2, tx + tw / 2, -tw / 2 + 0.2, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (tw - 0.4) / 2, w: 1.3, r0: 0, r1: 1, fill: 'door' }, { at: (tw - 0.4) / 2, w: 1, r0: 7, r1: 8, fill: 'window' }] });
    b.wall(tx - tw / 2 + 0.2, tw / 2, tx + tw / 2 - 0.2, tw / 2, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (tw - 0.4) / 2, w: 0.9, r0: 7, r1: 8, fill: 'window' }] });
    b.wall(tx + tw / 2 - 0.2, -tw / 2, tx - tw / 2 + 0.2, -tw / 2, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (tw - 0.4) / 2, w: 0.9, r0: 7, r1: 8, fill: 'window' }] });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(tx + sx * (tw / 2), (rows * ROW) / 2, sz * (tw / 2), 0.46, rows * ROW, 0.46, TILE.stone);
    b.box(tx, rows * ROW + 0.1, 0, tw + 0.9, 0.2, tw + 0.9, TILE.stone, { tint: col('#d8d4cc') });
    const tip = b.spire(tx, 0, rows * ROW + 0.2, tw + 0.5, 4.6, slate);
    b.box(tx, tip + 0.5, 0, 0.1, 1.0, 0.1, TILE.metal);
    b.box(tx, tip + 0.75, 0, 0.5, 0.1, 0.1, TILE.metal);
    b.clear(3.2, tx, 0);
    landmarks.push({ name: 'chapel', x: 0, z: -22, height: 14 });
  }

  // ---- the barn
  {
    const { b } = house(ph, keepouts, -28, 5.5, H, { w: 8.4, d: 6.4, rows: 4, wall: TILE.planks, wallTint: col('#c9764a'), roof: TILE.thatch, roofTint: straw, doorW: 2.4, pitch: 0.8, noFrontWindows: true });
    void b;
    props.hay(-22.8, 9.2, 0.3, 2); props.hay(-22.5, 10.6, 1.2); props.hay(-23.6, 1.2, -0.2, 2); props.cart(-21.5, 6.8, 0.25);
    props.fence(-33, 11, -23, 11); props.fence(-23, 11, -23, 19); props.fence(-23, 19, -33, 19); props.fence(-33, 19, -33, 11);
    props.hay(-28, 15, 0.6); props.hay(-30, 13.5, 1.9);
    landmarks.push({ name: 'barn', x: -28, z: 5.5, height: 7 });
  }

  // ---- the smithy: three walls, open to the street, with a glowing forge
  {
    const b = new Builder(ph, 24.5, 5, -H, keepouts).clear(4.2);
    const w = 5.6, d = 4.4, hw = w / 2, hd = d / 2;
    b.wall(hw, -hd, -hw, -hd, 0, 3, TILE.stone, {});
    b.wall(-hw, -hd + 0.18, -hw, hd, 0, 3, TILE.stone, {});
    b.wall(hw, hd, hw, -hd + 0.18, 0, 3, TILE.stone, {});
    for (const sx of [-1, 1]) b.box(sx * hw, 1.35, hd + 0.2, 0.3, 2.7, 0.3, TILE.beam);
    b.box(0, 2.84, hd + 0.2, w + 0.3, 0.28, 0.3, TILE.beam);
    const gh = (hd + THICK / 2) * Math.tan(0.6) - 0.04;
    b.gable(-hw, -hd - 0.15, -hw, hd + 0.15, 2.7, gh, TILE.stone, col('#ffffff'));
    b.gable(hw, hd + 0.15, hw, -hd - 0.15, 2.7, gh, TILE.stone, col('#ffffff'));
    b.roof(w + 0.9, d, 2.98, 0.6, TILE.roof, col('#5a5048'));
    // forge, chimney, anvil, water trough
    b.box(-1.4, 0.45, -1.3, 1.4, 0.9, 1.2, TILE.brick);
    b.box(-1.4, 0.97, -1.3, 1.0, 0.14, 0.8, TILE.lava, { glow: 1.4 });
    b.box(0.9, 0.3, 0.2, 0.5, 0.6, 0.5, TILE.beam);
    b.box(0.9, 0.72, 0.2, 0.8, 0.24, 0.3, TILE.metal, { density: 4 });
    b.box(1.9, 0.3, -1.4, 0.7, 0.6, 1.4, TILE.planks);
    landmarks.push({ name: 'smithy', x: 24.5, z: 5, height: 5 });
    props.crates(21.2, 8.6, 0.2); props.barrel(21.0, 1.6);
  }

  // ---- the windmill
  let sails: Sails;
  {
    const b = new Builder(ph, 25, -29, -0.75, keepouts).clear(4.6);
    const w = 4.6, hw = w / 2, rows = 8, th = 0.45, stone = col('#f6efe0');
    b.wall(-hw + 0.23, hw, hw - 0.23, hw, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (w - 0.46) / 2, w: 1.2, r0: 0, r1: 1, fill: 'door' }, { at: (w - 0.46) / 2, w: 1, r0: 4, r1: 4, fill: 'window' }] });
    b.wall(hw - 0.23, -hw, -hw + 0.23, -hw, 0, rows, TILE.stone, { thick: th, tint: stone });
    b.wall(-hw, -hw + 0.23, -hw, hw - 0.23, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (w - 0.46) / 2, w: 1, r0: 2, r1: 2, fill: 'window' }] });
    b.wall(hw, hw - 0.23, hw, -hw + 0.23, 0, rows, TILE.stone, { thick: th, tint: stone, openings: [{ at: (w - 0.46) / 2, w: 1, r0: 5, r1: 5, fill: 'window' }] });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * hw, (rows * ROW) / 2, sz * hw, 0.5, rows * ROW, 0.5, TILE.stone);
    b.box(0, rows * ROW + 0.1, 0, w + 0.8, 0.2, w + 0.8, TILE.planks);
    b.spire(0, 0, rows * ROW + 0.2, w + 0.5, 3, col('#7a4a32'));
    const hubY = rows * ROW - 0.9;
    const axle = b.box(0, hubY, hw + 0.75, 0.34, 0.34, 1.0, TILE.beam);
    sails = new Sails(ph, b, new THREE.Vector3(0, hubY, hw + 1.05), axle);
    landmarks.push({ name: 'windmill', x: 25, z: -29, height: 10 });
    props.hay(21.5, -25.5, 0.4, 2); props.crates(27.6, -24.6, 1);
  }

  // ---- the watchtower
  {
    const b = new Builder(ph, -22, -28, 0.6, keepouts).clear(3.4);
    const w = 3.4, hw = w / 2, rows = 10, th = 0.45;
    const slit = (r: number): Opening => ({ at: (w - 0.46) / 2, w: 0.5, r0: r, r1: r, fill: 'none' });
    b.wall(-hw + 0.23, hw, hw - 0.23, hw, 0, rows, TILE.stone, { thick: th, openings: [{ at: (w - 0.46) / 2, w: 1.1, r0: 0, r1: 1, fill: 'door' }, slit(6)] });
    b.wall(hw - 0.23, -hw, -hw + 0.23, -hw, 0, rows, TILE.stone, { thick: th, openings: [slit(4), slit(8)] });
    b.wall(-hw, -hw + 0.23, -hw, hw - 0.23, 0, rows, TILE.stone, { thick: th, openings: [slit(3), slit(7)] });
    b.wall(hw, hw - 0.23, hw, -hw + 0.23, 0, rows, TILE.stone, { thick: th, openings: [slit(5)] });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * hw, (rows * ROW) / 2, sz * hw, 0.5, rows * ROW, 0.5, TILE.stone);
    // a platform that overhangs, with battlements
    const top = rows * ROW;
    for (let i = 0; i < 4; i++) b.box(-1.8 + i * 1.2, top + 0.09, 0, 1.19, 0.18, 4.8, TILE.planks);
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) {
      b.box(-1.8 + i * 1.2, top + 0.18 + 0.4, s * 2.2, 0.7, 0.8, 0.4, TILE.stone);
      if (i > 0 && i < 3) b.box(s * 2.2, top + 0.18 + 0.4, -1.8 + i * 1.2, 0.4, 0.8, 0.7, TILE.stone);
    }
    b.box(0, top + 0.18 + 1.6, 0, 0.12, 3.2, 0.12, TILE.beam);
    b.box(0.62, top + 0.18 + 2.75, 0, 1.1, 0.7, 0.05, TILE.cloth, { tint: col('#c8382c'), density: 0.3 });
    landmarks.push({ name: 'watchtower', x: -22, z: -28, height: 12 });
    props.woodpile(-18.4, -26.5, 0.9);
  }

  // ---- the town gate and the south wall
  {
    const b = new Builder(ph, 0, 31, 0, keepouts);
    const wallStone = col('#fff4e0');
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
    b.box(0, 4.3, 0.84, 0.5, 0.5, 0.08, TILE.glow, { tint: col('#ffd070'), glow: 1.2 });
    for (const s of [-1, 1]) {
      const x0 = s * 4.8, x1 = s * 23;
      b.wall(x0, 0, x1, 0, 0, 4, TILE.stone, { thick: 0.9, panel: 1.8, tint: wallStone });
      const n = Math.round(Math.abs(x1 - x0) / 1.8);
      for (let i = 0; i < n; i += 2) b.box(x0 + s * (i + 0.5) * 1.8, 3.6 + 0.35, 0.2, 1.2, 0.7, 0.5, TILE.stone, { tint: vary(wallStone) });
      for (let k = 0; k < 6; k++) b.clear(2, x0 + (s * k * 18.2) / 5, 0);
      // a round-ish corner tower at each end
      b.pillar(s * 24.6, 0, 0, 6, 3, 3, TILE.stone, wallStone);
      b.box(s * 24.6, 5.5, 0, 3.6, 0.2, 3.6, TILE.stone, { tint: col('#d8d4cc') });
      b.spire(s * 24.6, 0, 5.6, 3.4, 2.6, s > 0 ? blue : red);
      b.clear(2.8, s * 24.6, 0);
    }
    landmarks.push({ name: 'gate', x: 0, z: 31, height: 6 });
  }

  // ---- the plaza: fountain, well, market
  {
    const b = new Builder(ph, 0, 0, Math.PI / 8, keepouts).clear(2.8);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      b.box(Math.cos(a) * 2.1, 0.3, Math.sin(a) * 2.1, 1.74, 0.6, 0.5, TILE.marble, { rot: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -a + H), density: 2.4 });
    }
    b.box(0, 0.03, 0, 3.4, 0.06, 3.4, TILE.cobble); // the basin floor: the water in it is real, and can be drawn off
    b.box(0, 0.75, 0, 1.2, 1.02, 1.2, TILE.marble, { density: 2.4 });
    b.box(0, 1.7, 0, 0.8, 0.88, 0.8, TILE.marble, { density: 2.4 });
    b.box(0, 2.34, 0, 1.1, 0.4, 1.1, TILE.marble, { density: 2.4 });
    b.box(0, 3.2, 0, 0.5, 1.3, 0.5, TILE.ice, { tint: col('#8fe8ff'), glow: 1.5, rot: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, 0.6) });
    landmarks.push({ name: 'fountain', x: 0, z: 0, height: 4 });
  }
  {
    const b = new Builder(ph, 6.2, -3.6, 0.5, keepouts).clear(1.6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.box(Math.cos(a) * 0.8, 0.4, Math.sin(a) * 0.8, 0.9, 0.8, 0.3, TILE.cobble, { rot: new THREE.Quaternion().setFromAxisAngle(Y_AXIS, -a + H) });
    }
    for (const s of [-1, 1]) b.box(s * 1.15, 1.2, 0, 0.14, 2.4, 0.14, TILE.beam);
    b.box(0, 2.3, 0, 2.5, 0.14, 0.14, TILE.beam);
    b.roof(2.8, 1.0, 2.37, 0.6, TILE.roof, rust, 0.25, 0.1);
  }
  props.stall(-5.6, 4.2, 2.2, col('#d8523a'));
  props.stall(5.4, 4.6, -2.3, col('#3f78c8'));
  props.stall(-5.2, -5.0, 0.85, col('#e0b23a'));
  props.crates(-2.6, 6.6, 0.4); props.barrel(3.2, 6.9); props.barrel(-7.4, 0.6); props.bench(2.9, -6.6, 0.4); props.bench(-2.6, -7.2, -0.3);
  props.cart(4.4, 13, 1.3);
  for (const [x, z] of [[2.6, 25], [-2.6, 25], [2.6, 15.5], [-2.6, 15.5], [8.2, 3.6], [-8.2, 3.6], [3.4, -8.6], [-3.4, -8.6], [15, 5.2], [-21, 0.8], [2.2, -15.5], [2.6, 35.5], [-2.6, 35.5]]) props.lamp(x, z);
  props.woodpile(17.5, -11.5, 0.4); props.woodpile(-17.2, 13.6, 1.2); props.hay(12.6, 23.5, 0.5); props.crate(-6.2, 18.2, 0.3); props.barrel(-6.4, 24.2); props.crates(6.2, 23.2, 1.2);
  props.fence(11, 12.5, 19.5, 12.5); props.fence(-17, 16.5, -11, 16.5);

  ph.buildSupports();

  return {
    keepouts,
    landmarks,
    update: (dt) => sails.update(dt),
    restore: () => sails.restore(),
  };
}
