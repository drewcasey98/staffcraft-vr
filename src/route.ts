import type * as THREE from 'three';

/** A box on the map that has to be walked round. */
export interface Block { min: THREE.Vector2; max: THREE.Vector2 }
type XZ = { x: number; z: number };

export const within = (b: Block, x: number, z: number, pad: number) => x > b.min.x - pad && x < b.max.x + pad && z > b.min.y - pad && z < b.max.y + pad;

/** How much of a straight line between two points lies inside a box (0 when it is clear). */
export function crosses(b: Block, a: XZ, c: XZ, pad: number) {
  let t0 = 0, t1 = 1;
  for (const [o, d, lo, hi] of [[a.x, c.x - a.x, b.min.x - pad, b.max.x + pad], [a.z, c.z - a.z, b.min.y - pad, b.max.y + pad]]) {
    if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) return 0; continue; }
    const p = (lo - o) / d, q = (hi - o) / d;
    t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q));
  }
  return Math.max(0, t1 - t0);
}

/** The next place to head for on the way to `goal`: the goal itself, or the corner of whatever is in the way that leads round it. */
export function detour<T extends XZ>(from: XZ, goal: XZ, blocks: Iterable<Block>, pad: number, ahead: number, out: T): T {
  out.x = goal.x; out.z = goal.z;
  let first: Block | null = null, near = Infinity;
  for (const b of blocks) {
    if (within(b, from.x, from.z, pad * 0.9) || !crosses(b, from, goal, pad)) continue;
    const cx = Math.min(Math.max(from.x, b.min.x), b.max.x) - from.x, cz = Math.min(Math.max(from.z, b.min.y), b.max.y) - from.z, d = Math.hypot(cx, cz);
    if (d < near && d < ahead) { near = d; first = b; }
  }
  if (!first) return out;
  // the shortest way round it by one or two of its corners
  const m = pad * 1.4, b = first, c = [{ x: b.min.x - m, z: b.min.y - m }, { x: b.max.x + m, z: b.min.y - m }, { x: b.max.x + m, z: b.max.y + m }, { x: b.min.x - m, z: b.max.y + m }];
  const leg = (p: XZ, q: XZ) => Math.hypot(q.x - p.x, q.z - p.z) + crosses(b, p, q, pad * 0.9) * 60;
  let best = Infinity;
  for (let k = 0; k < 4; k++) {
    const start = leg(from, c[k]);
    for (const n of [k, (k + 1) % 4, (k + 3) % 4]) {
      const s = start + (n === k ? 0 : leg(c[k], c[n])) + leg(c[n], goal);
      if (s < best) { best = s; out.x = c[k].x; out.z = c[k].z; }
    }
  }
  return out;
}
