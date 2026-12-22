import * as THREE from 'three';
import type { RoomBox, RoomPlane } from './room';

/**
 * Finding a real table. The headset reports a room as flat surfaces and as
 * boxes, and not every table comes as both, or by its right name: so every
 * level top at about the right height is a candidate, and they are ranked.
 */
export interface Top {
  /** The middle of it (metres, in the play space). */
  at: THREE.Vector3;
  /** Unit vector along its longer side, and half its length each way. */
  along: THREE.Vector3; long: number; short: number;
  /** 2: the headset calls it a table. 1: it does not say, or it is something else with a flat top. */
  rank: number;
}

const TABLES = new Set(['table', 'desk']);
/** Nobody wants a village on these. */
const NEVER = new Set(['couch', 'bed', 'floor', 'ceiling', 'wall', 'wall art', 'invisible wall face', 'door', 'window', 'screen', 'plant', 'lamp', 'global mesh']);

function top(corners: THREE.Vector3[], label: string): Top | null {
  if (NEVER.has(label)) return null;
  const [a, b, , d] = corners, at = corners.reduce((s, c) => s.add(c), new THREE.Vector3()).divideScalar(corners.length);
  if (at.y < 0.25 || at.y > 1.35) return null;
  const u = b.clone().sub(a).setY(0), v = d.clone().sub(a).setY(0), lu = u.length() / 2, lv = v.length() / 2;
  if (Math.min(lu, lv) < 0.14) return null;
  const wide = lu >= lv;
  return { at, along: (wide ? u : v).normalize(), long: Math.max(lu, lv), short: Math.min(lu, lv), rank: TABLES.has(label) ? 2 : 1 };
}

/** Every real surface that something could stand on. */
export function tops(planes: RoomPlane[], boxes: RoomBox[]): Top[] {
  const out: Top[] = [];
  const add = (t: Top | null) => {
    if (!t) return;
    // the same table, reported both ways: keep the better name, and the surface rather than the box
    const twin = out.find((o) => Math.hypot(o.at.x - t.at.x, o.at.z - t.at.z) < 0.25 && Math.abs(o.at.y - t.at.y) < 0.12);
    if (twin) twin.rank = Math.max(twin.rank, t.rank); else out.push(t);
  };
  for (const p of planes) {
    if (p.vertical) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const c of p.polygon) { x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z); }
    add(top([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => new THREE.Vector3(x, 0, z).applyMatrix4(p.matrix)), p.label));
  }
  const n = new THREE.Vector3();
  for (const b of boxes) {
    // whichever of the box's own axes points up, its top is the face at that end
    let axis = 0, best = 0;
    for (let i = 0; i < 3; i++) { n.setFromMatrixColumn(b.matrix, i); if (Math.abs(n.y) > Math.abs(best)) { best = n.y; axis = i; } }
    if (Math.abs(best) < 0.9) continue;
    const face = (best > 0 ? b.max : b.min).getComponent(axis), [i, j] = [0, 1, 2].filter((k) => k !== axis);
    add(top([[0, 0], [1, 0], [1, 1], [0, 1]].map(([s, t]) => { const c = new THREE.Vector3(); c.setComponent(axis, face); c.setComponent(i, s ? b.max.getComponent(i) : b.min.getComponent(i)); c.setComponent(j, t ? b.max.getComponent(j) : b.min.getComponent(j)); return c.applyMatrix4(b.matrix); }), b.label));
  }
  return out;
}

/** The one somebody most likely means: called a table, close by, in front of them, and big enough. Null if none will do. */
export function choose(list: Top[], head: THREE.Vector3, look: THREE.Vector3): Top | null {
  let best: Top | null = null, most = -Infinity;
  for (const t of list) {
    const p = spot(t, head, 0.3), dx = p.x - head.x, dz = p.z - head.z, d = Math.hypot(dx, dz);
    if (d > 4.5) continue;
    const ahead = d > 0.3 ? (dx * look.x + dz * look.z) / (d * (Math.hypot(look.x, look.z) || 1)) : 1;
    const score = t.rank * 2.2 - d * 0.9 + ahead * 0.8 + Math.min(0.5, t.short) * 2;
    if (score > most) { most = score; best = t; }
  }
  return best;
}

/** How big the village can be on it (its radius). */
export const fit = (t: Top) => THREE.MathUtils.clamp(t.short * 0.96, 0.26, 0.6);

/** Where on it: a long table has it at the end nearest to you, not out of reach in the middle. */
export function spot(t: Top, head: THREE.Vector3, r = fit(t)) {
  const room = Math.max(0, t.long - r), k = (head.x - t.at.x) * t.along.x + (head.z - t.at.z) * t.along.z;
  return t.at.clone().addScaledVector(t.along, THREE.MathUtils.clamp(k, -room, room));
}

/** Is this spot over it, or nearly? */
export function over(t: Top, p: THREE.Vector3, pad = 0) {
  const dx = p.x - t.at.x, dz = p.z - t.at.z, u = dx * t.along.x + dz * t.along.z, v = -dx * t.along.z + dz * t.along.x;
  return Math.abs(u) < t.long + pad && Math.abs(v) < t.short + pad;
}
