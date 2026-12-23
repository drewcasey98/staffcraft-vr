/**
 * Clay: the small kit the enemies are sculpted with. A shape is a function that
 * says how far a point is from its surface, so shapes can be melted together,
 * cut out of each other and chipped into facets. Only used by `sculpt.ts`, never by the game.
 */
export type V = [number, number, number];
export type F = (x: number, y: number, z: number) => number;

const len = Math.hypot, clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

// --- lumps

export const ball = (c: V, r: number): F => (x, y, z) => len(x - c[0], y - c[1], z - c[2]) - r;
export const egg = (c: V, r: V, rot?: V): F => turned((x, y, z) => {
  const a = len(x / r[0], y / r[1], z / r[2]), b = len(x / (r[0] * r[0]), y / (r[1] * r[1]), z / (r[2] * r[2]));
  return b < 1e-6 ? -Math.min(...r) : (a * (a - 1)) / b;
}, c, rot);
/** A limb: thick at one end, thin at the other. */
export function bone(a: V, b: V, ra: number, rb: number): F {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], l2 = bx * bx + by * by + bz * bz || 1e-9, rr = ra - rb, a2 = l2 - rr * rr, il2 = 1 / l2;
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2], d = px * bx + py * by + pz * bz, k = d - l2;
    const qx = px * l2 - bx * d, qy = py * l2 - by * d, qz = pz * l2 - bz * d, x2 = qx * qx + qy * qy + qz * qz, y2 = d * d * l2, z2 = k * k * l2, s = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(k) * a2 * z2 > s) return Math.sqrt(x2 + z2) * il2 - rb;
    if (Math.sign(d) * a2 * y2 < s) return Math.sqrt(x2 + y2) * il2 - ra;
    return (Math.sqrt(x2 * a2 * il2) + d * rr) * il2 - ra;
  };
}
/** A run of limbs through these points (x y z radius). */
export const cord = (pts: [number, number, number, number][], k = 0.02): F => melt(k, ...pts.slice(1).map((p, i) => bone([pts[i][0], pts[i][1], pts[i][2]], [p[0], p[1], p[2]], pts[i][3], p[3])));
export const slab = (c: V, h: V, round = 0.02, rot?: V): F => turned((x, y, z) => {
  const a = Math.abs(x) - h[0] + round, b = Math.abs(y) - h[1] + round, d = Math.abs(z) - h[2] + round;
  return len(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0)) + Math.min(Math.max(a, b, d), 0) - round;
}, c, rot);
/** A ring lying flat (its hole looks up), stretched by `s` across x and z. */
export const ring = (c: V, R: number, r: number, s: [number, number] = [1, 1], rot?: V): F => turned((x, y, z) => (len(len(x / s[0], z / s[1]) - R, y / Math.min(1, s[0], s[1])) - r) * Math.min(1, s[0], s[1]), c, rot);
/** Everything below this plane (the normal points out of the solid). */
export const plane = (n: V, d: number): F => { const l = len(...n); return (x, y, z) => (x * n[0] + y * n[1] + z * n[2]) / l - d; };

// --- putting them together

export function turned(f: F, c: V, rot?: V): F {
  if (!rot || !(rot[0] || rot[1] || rot[2])) return (x, y, z) => f(x - c[0], y - c[1], z - c[2]);
  // the inverse of a turn about x, then y, then z
  const [a, b, d] = rot, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cd = Math.cos(d), sd = Math.sin(d);
  const m = [cb * cd, -cb * sd, sb, ca * sd + sa * cd * sb, ca * cd - sa * sd * sb, -sa * cb, sa * sd - ca * cd * sb, sa * cd + ca * sd * sb, ca * cb];
  return (x, y, z) => { x -= c[0]; y -= c[1]; z -= c[2]; return f(m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z); };
}
export const melt2 = (a: number, b: number, k: number) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const melt = (k: number, ...f: F[]): F => (x, y, z) => { let d = f[0](x, y, z); for (let i = 1; i < f.length; i++) d = melt2(d, f[i](x, y, z), k); return d; };
export const cut = (k: number, a: F, ...b: F[]): F => (x, y, z) => { let d = a(x, y, z); for (const g of b) d = -melt2(-d, g(x, y, z), k); return d; };
export const both = (k: number, a: F, ...b: F[]): F => (x, y, z) => { let d = a(x, y, z); for (const g of b) d = -melt2(-d, -g(x, y, z), k); return d; };
/** The same on both sides. */
export const mir = (f: F): F => (x, y, z) => f(Math.abs(x), y, z);
export const fat = (f: F, r: number): F => (x, y, z) => f(x, y, z) - r;
export const hollow = (f: F, t: number): F => (x, y, z) => Math.abs(f(x, y, z)) - t;
/** The surface moved in or out by whatever this says. */
export const push = (f: F, by: F): F => (x, y, z) => f(x, y, z) + by(x, y, z);

// --- chance

export function hash(x: number, y: number, z: number, s = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177) ^ Math.imul(s | 0, 1103515245);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const noise = (freq: number, seed = 0): F => (x, y, z) => {
  x *= freq; y *= freq; z *= freq;
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = x - i, v = y - j, w = z - k, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), c = w * w * (3 - 2 * w);
  const h = (p: number, q: number, r: number) => hash(i + p, j + q, k + r, seed);
  return mix(mix(mix(h(0, 0, 0), h(1, 0, 0), a), mix(h(0, 1, 0), h(1, 1, 0), a), b), mix(mix(h(0, 0, 1), h(1, 0, 1), a), mix(h(0, 1, 1), h(1, 1, 1), a), b), c) * 2 - 1;
};

/**
 * Chips a shape into flat facets about this big: every patch of the surface is
 * swapped for the plane that touches it there.
 */
export function chisel(f: F, cell: number, sharp = 9, seed = 1, rough = 0): F {
  const seen = new Map<number, Float64Array>(), e = cell * 0.05;
  const patch = (i: number, j: number, k: number) => {
    const key = ((i + 512) * 1024 + j + 512) * 1024 + k + 512;
    let p = seen.get(key);
    if (!p) {
      let x = (i + 0.5 + (hash(i, j, k, seed) - 0.5) * 0.8) * cell, y = (j + 0.5 + (hash(i, j, k, seed + 1) - 0.5) * 0.8) * cell, z = (k + 0.5 + (hash(i, j, k, seed + 2) - 0.5) * 0.8) * cell;
      let d = f(x, y, z), gx = 0, gy = 0, gz = 0;
      for (let n = 0; n < 2; n++) {
        gx = f(x + e, y, z) - f(x - e, y, z); gy = f(x, y + e, z) - f(x, y - e, z); gz = f(x, y, z + e) - f(x, y, z - e);
        const l = len(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l;
        if (n === 0) { x -= gx * d; y -= gy * d; z -= gz * d; d = f(x, y, z); }
      }
      if (rough) { gx += (hash(i, j, k, seed + 3) - 0.5) * rough; gy += (hash(i, j, k, seed + 4) - 0.5) * rough; gz += (hash(i, j, k, seed + 5) - 0.5) * rough; const l = len(gx, gy, gz); gx /= l; gy /= l; gz /= l; d += (hash(i, j, k, seed + 6) - 0.5) * rough * cell * 0.3; }
      seen.set(key, (p = new Float64Array([x, y, z, gx, gy, gz, d])));
    }
    return p;
  };
  return (x, y, z) => {
    const d = f(x, y, z);
    if (Math.abs(d) > cell) return d;
    const i = Math.floor(x / cell), j = Math.floor(y / cell), k = Math.floor(z / cell);
    let s = 0, w = 0, best = Infinity;
    const ds: number[] = [], vs: number[] = [];
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) {
      const p = patch(i + a, j + b, k + c), dx = x - p[0], dy = y - p[1], dz = z - p[2], q = (dx * dx + dy * dy + dz * dz) / (cell * cell);
      if (Math.abs(p[6]) > cell * 0.7) continue; // this one never found the surface
      if (q < best) best = q;
      ds.push(q); vs.push(dx * p[3] + dy * p[4] + dz * p[5] + p[6]);
    }
    if (!ds.length) return d;
    for (let n = 0; n < ds.length; n++) { const g = Math.exp(-sharp * (ds[n] - best)); w += g; s += g * vs[n]; }
    return mix(s / w, d, smooth(0.6, 1, Math.abs(d) / cell));
  };
}

/** How close a point is to the seams between stones about this big: 1 in the middle of a seam, 0 away from it. */
export function seams(cell: number, width: number, seed = 5, stretch: V = [1, 1, 1]): F {
  return (x, y, z) => {
    x /= cell * stretch[0]; y /= cell * stretch[1]; z /= cell * stretch[2];
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
    let a = 9, b = 9;
    for (let p = -1; p < 2; p++) for (let q = -1; q < 2; q++) for (let r = -1; r < 2; r++) {
      const d = len(i + p + 0.5 + (hash(i + p, j + q, k + r, seed) - 0.5) * 0.75 - x, j + q + 0.5 + (hash(i + p, j + q, k + r, seed + 1) - 0.5) * 0.75 - y, k + r + 0.5 + (hash(i + p, j + q, k + r, seed + 2) - 0.5) * 0.75 - z);
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    return 1 - smooth(0, 1, ((b - a) * cell) / width);
  };
}
/** Stone fitted from separate blocks: facets, with deep joints between them. `hot` is where the joints are. */
export function masonry(f: F, o: { facet: number; block: number; seam: number; depth: number; seed?: number; rough?: number; stretch?: V }) {
  const s = seams(o.block, o.seam, o.seed ?? 5, o.stretch), g = chisel(f, o.facet, 9, o.seed ?? 5, o.rough ?? 0.12);
  return { f: ((x, y, z) => { const d = g(x, y, z); return Math.abs(d) > o.depth * 3 ? d : d + s(x, y, z) * o.depth; }) as F, hot: s };
}
/** Pleats running down from the top, more of them showing the further down you go. */
export const folds = (n: number, depth: number, top: number, bottom: number, seed = 0): F => (x, y, z) => {
  const a = Math.atan2(x, z), k = smooth(top, bottom, y);
  return -(Math.sin(a * n + seed + Math.sin(a * 2 + seed) * 1.3) * 0.7 + Math.sin(a * (n * 2 - 1) + seed * 3) * 0.3) * depth * k;
};

// --- from clay to triangles

export interface Mesh { pos: number[]; normal: number[]; ao: number[]; edge: number[]; hot: number[]; index: number[] }

/** Where the surface crosses the grid, as a net of quads pulled onto it. */
export function net(f: F, lo: V, hi: V, n: V): { pos: Float32Array; index: Uint32Array } {
  const [nx, ny, nz] = n, sx = (hi[0] - lo[0]) / (nx - 1), sy = (hi[1] - lo[1]) / (ny - 1), sz = (hi[2] - lo[2]) / (nz - 1), at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const v = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    // the outside of the box is always outside the shape, so every mesh is closed
    const rim = i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1;
    const d = f(lo[0] + i * sx, lo[1] + j * sy, lo[2] + k * sz);
    v[at(i, j, k)] = rim ? Math.max(d, 1e-4) : d;
  }
  const id = new Int32Array(nx * ny * nz).fill(-1), pos: number[] = [], index: number[] = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = [0, 1, 2, 3, 4, 5, 6, 7].map((q) => v[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]);
    let m = 0; for (let q = 0; q < 8; q++) if (c[q] < 0) m |= 1 << q;
    if (m === 0 || m === 255) continue;
    let x = 0, y = 0, z = 0, w = 0;
    for (const [a, b] of E) if (c[a] < 0 !== c[b] < 0) { const t = c[a] / (c[a] - c[b]); x += mix(a & 1, b & 1, t); y += mix((a >> 1) & 1, (b >> 1) & 1, t); z += mix(a >> 2, b >> 2, t); w++; }
    let px = lo[0] + (i + x / w) * sx, py = lo[1] + (j + y / w) * sy, pz = lo[2] + (k + z / w) * sz;
    const h = Math.min(sx, sy, sz) * 0.3;
    for (let q = 0; q < 2; q++) {
      const d = f(px, py, pz), gx = f(px + h, py, pz) - f(px - h, py, pz), gy = f(px, py + h, pz) - f(px, py - h, pz), gz = f(px, py, pz + h) - f(px, py, pz - h), g2 = (gx * gx + gy * gy + gz * gz) / (4 * h * h);
      if (g2 < 0.05) break;
      const s = clamp(d / g2, -h * 2, h * 2) / (2 * h) * 0.8;
      px -= gx * s; py -= gy * s; pz -= gz * s;
    }
    id[at(i, j, k)] = pos.length / 3; pos.push(px, py, pz);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (flip) index.push(a, c, b, a, d, c); else index.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = v[at(i, j, k)] < 0;
    if (s !== v[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
    if (s !== v[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
    if (s !== v[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
  }
  return { pos: new Float32Array(pos), index: new Uint32Array(index) };
}

/** Normals (creased where the shape is), shade in the hollows, and wear on the edges. */
export function finish(f: F, hot: F | null, pos: Float32Array, index: Uint32Array, size: number, crease = 40, split = false): Mesh {
  const out: Mesh = { pos: [], normal: [], ao: [], edge: [], hot: [], index: [] }, h = size * 0.006, cc = Math.cos((crease * Math.PI) / 180);
  const grad = (x: number, y: number, z: number): V => { const a = f(x + h, y, z) - f(x - h, y, z), b = f(x, y + h, z) - f(x, y - h, z), c = f(x, y, z + h) - f(x, y, z - h), l = len(a, b, c) || 1; return [a / l, b / l, c / l]; };
  const made: { n: V; id: number; part: number }[][] = Array.from({ length: pos.length / 3 }, () => []);
  for (let t = 0; t < index.length; t += 3) {
    const v = [index[t], index[t + 1], index[t + 2]], c = [0, 1, 2].map((a) => (pos[v[0] * 3 + a] + pos[v[1] * 3 + a] + pos[v[2] * 3 + a]) / 3);
    const e = [0, 1, 2].map((a) => pos[v[1] * 3 + a] - pos[v[0] * 3 + a]), g = [0, 1, 2].map((a) => pos[v[2] * 3 + a] - pos[v[0] * 3 + a]);
    const face: V = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]], fl = len(...face) || 1;
    // two parts that meet do not share corners, so each keeps its own colour right up to the edge
    const part = split && hot ? +(hot(c[0], c[1], c[2]) > 0.5) : -1;
    for (const id of v) {
      const p = [0, 1, 2].map((a) => mix(pos[id * 3 + a], c[a], 0.22)), n = grad(p[0], p[1], p[2]);
      // where the clay is too thin or too sharp to say, the triangle itself does
      if ((n[0] * face[0] + n[1] * face[1] + n[2] * face[2]) / fl < 0.25) for (let a = 0; a < 3; a++) n[a] = face[a] / fl;
      let m = made[id].find((q) => q.part === part && q.n[0] * n[0] + q.n[1] * n[1] + q.n[2] * n[2] > cc);
      if (!m) {
        const x = pos[id * 3], y = pos[id * 3 + 1], z = pos[id * 3 + 2];
        let ao = 0, w = 0;
        for (let i = 1; i <= 5; i++) { const s = size * 0.028 * i, k = 1 / i; ao += k * clamp(f(x + n[0] * s, y + n[1] * s, z + n[2] * s) / s, 0, 1); w += k; }
        const b = size * 0.03, lap = f(x + b, y, z) + f(x - b, y, z) + f(x, y + b, z) + f(x, y - b, z) + f(x, y, z + b) + f(x, y, z - b) - 6 * f(x, y, z);
        m = { n, id: out.pos.length / 3, part };
        made[id].push(m);
        out.pos.push(x, y, z); out.normal.push(0, 0, 0);
        out.ao.push(ao / w); out.edge.push(clamp(lap / b * 0.9 - 0.15, 0, 1)); out.hot.push(part >= 0 ? part : hot ? clamp(hot(x, y, z), 0, 1) : 0);
      }
      for (let a = 0; a < 3; a++) out.normal[m.id * 3 + a] += n[a];
      out.index.push(m.id);
    }
  }
  for (let i = 0; i < out.normal.length; i += 3) { const l = len(out.normal[i], out.normal[i + 1], out.normal[i + 2]) || 1; for (let a = 0; a < 3; a++) out.normal[i + a] /= l; }
  return out;
}
