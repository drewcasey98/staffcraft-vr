/**
 * Finds a way on foot. The ground is cut into squares, and what each of them is
 * like to walk on is asked for once and remembered until something is built or
 * falls down. The way itself is the cheapest one over those squares, pulled
 * straight wherever nothing stands between.
 */
type XZ = { x: number; z: number };
/** What a square costs to cross: 1 is open grass, WALL is somebody's house, SHUT cannot be crossed at all. */
export const OPEN = 1, WALL = 40, SHUT = 255;
const CELL = 0.7;

export class Ways {
  private n: number;
  private x0: number;
  private z0: number;
  private ground: Uint8Array;
  private cost: Float32Array;
  private from: Int32Array;
  private mark: Uint32Array;
  private stamp = 0;
  private heap: number[] = [];
  private rank: Float32Array;

  /** A square of land `reach` metres to each side of (x, z). `look` says what it is like at a spot: OPEN, more, or SHUT. */
  constructor(x: number, z: number, reach: number, private look: (x: number, z: number) => number) {
    this.n = Math.ceil((reach * 2) / CELL);
    this.x0 = x - reach; this.z0 = z - reach;
    const all = this.n * this.n;
    this.ground = new Uint8Array(all); this.cost = new Float32Array(all); this.rank = new Float32Array(all); this.from = new Int32Array(all); this.mark = new Uint32Array(all);
  }
  /** Something was built, or fell. */
  forget() { this.ground.fill(0); }

  private cell(x: number, z: number) { const i = Math.floor((x - this.x0) / CELL), j = Math.floor((z - this.z0) / CELL); return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : j * this.n + i; }
  private kind(c: number) { return this.ground[c] || (this.ground[c] = Math.max(1, Math.min(SHUT, Math.round(this.look(this.x0 + ((c % this.n) + 0.5) * CELL, this.z0 + (Math.floor(c / this.n) + 0.5) * CELL))))); }
  /** What it is like here. */
  at(x: number, z: number) { const c = this.cell(x, z); return c < 0 ? SHUT : this.kind(c); }

  /** Nothing worse than `most` between two places. */
  clear(a: XZ, b: XZ, most: number) {
    const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.ceil(d / (CELL * 0.5));
    for (let i = 1; i <= n; i++) if (this.at(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n) > most) return false;
    return true;
  }

  /** The corners of the way to `goal`, the last of them where it ends: the goal, or as near to it as anybody can stand. Null if there is no way at all. */
  find(a: XZ, goal: XZ): XZ[] | null {
    if (this.at(goal.x, goal.z) < WALL && this.clear(a, goal, 2)) return [{ x: goal.x, z: goal.z }];
    const start = this.cell(a.x, a.z), end = this.cell(goal.x, goal.z), n = this.n;
    if (start < 0 || end < 0) return null;
    const ex = end % n, ez = Math.floor(end / n), guess = (c: number) => { const dx = Math.abs((c % n) - ex), dz = Math.abs(Math.floor(c / n) - ez); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    if (++this.stamp > 4e9) { this.stamp = 1; this.mark.fill(0); }
    const { cost, from, mark, stamp, rank } = this;
    this.heap.length = 0;
    cost[start] = 0; from[start] = -1; mark[start] = stamp; rank[start] = guess(start); this.push(start);
    // the best place to stop, if the goal itself is inside something
    let best = start, bg = Infinity, seen = 0;
    while (this.heap.length && seen++ < 9000) {
      const c = this.pop(), g = guess(c);
      if (this.kind(c) < WALL && g < bg) { bg = g; best = c; }
      if (c === end) { if (this.kind(c) < WALL) best = c; break; }
      const cx = c % n, cz = Math.floor(c / n);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const x = cx + dx, z = cz + dz;
        if (x < 0 || z < 0 || x >= n || z >= n) continue;
        const o = z * n + x, k = this.kind(o);
        if (k === SHUT) continue;
        // not round the corner of a house by cutting through it
        if (dx && dz && k < WALL && (this.kind(cz * n + x) >= WALL || this.kind(z * n + cx) >= WALL) && this.kind(c) < WALL) continue;
        const s = cost[c] + k * (dx && dz ? 1.414 : 1);
        if (mark[o] === stamp && s >= cost[o]) continue;
        mark[o] = stamp; cost[o] = s; from[o] = c; rank[o] = s + guess(o); this.push(o);
      }
    }
    const cells: XZ[] = [];
    for (let c = best; c >= 0; c = from[c]) cells.push({ x: this.x0 + ((c % n) + 0.5) * CELL, z: this.z0 + (Math.floor(c / n) + 0.5) * CELL });
    cells.reverse();
    if (best === end) cells[cells.length - 1] = { x: goal.x, z: goal.z };
    // --- pulled straight
    const out: XZ[] = [];
    let at: XZ = a, i = 0;
    while (i < cells.length) {
      let far = i;
      for (let k = Math.min(cells.length - 1, i + 24); k > i; k--) if (this.clear(at, cells[k], 2)) { far = k; break; }
      out.push(at = cells[far]);
      i = far + 1;
    }
    return out;
  }

  private push(c: number) {
    const h = this.heap, r = this.rank;
    let i = h.push(c) - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (r[h[p]] <= r[c]) break; h[i] = h[p]; i = p; }
    h[i] = c;
  }
  private pop() {
    const h = this.heap, r = this.rank, top = h[0], c = h.pop()!;
    if (h.length) {
      let i = 0;
      for (;;) { let k = i * 2 + 1; if (k >= h.length) break; if (k + 1 < h.length && r[h[k + 1]] < r[h[k]]) k++; if (r[h[k]] >= r[c]) break; h[i] = h[k]; i = k; }
      h[i] = c;
    }
    return top;
  }
}
