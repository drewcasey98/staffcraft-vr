/**
 * Sculpts every enemy, the wizard's tower, the halls under the chapel, what the wizard wears, the townspeople, the wild animals, the street lanterns, the city's traffic and crowds, and the animals and crops of a farm, and packs the result into `src/shapes.bin` and `src/shapes.json`.
 *
 *   node tools/sculpt.ts            everything
 *   node tools/sculpt.ts golem      only shapes whose name starts with "golem" (the rest are kept as they are)
 *
 * Each shape is one rigid piece of a body, sculpted where it sits relative to
 * the joint it hangs from, so the game knows its size and place without being told.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';
import { finish, net, type F, type Mesh, type V } from './clay.ts';
import { BODIES } from './bodies.ts';
import { TOWER } from './tower.ts';
import { GEAR } from './gear.ts';
import { OUTPOST } from './outpost.ts';
import { WEAR } from './wear.ts';
import { PROPS } from './props.ts';
import { TOWNSFOLK } from './people.ts';
import { CRYPT } from './crypt.ts';
import { ANIMALS } from './animals.ts';
import { CITY } from './city.ts';
import { FARM } from './farm.ts';

export interface Shape { f: F; /** A room: only the inside of it is wanted, cut off square where the box ends. */ open?: boolean; hot?: F; tris: number; cells?: number; crease?: number; lo?: V; hi?: V; /** Too thin for clay: these triangles as they are, and `f` only for the light on them. */ raw?: { pos: Float32Array; index: Uint32Array }; /** A limb that is seen from everywhere is better kept even. */ even?: boolean; /** `hot` says which of two parts it is, not how hot. */ split?: boolean }
interface Entry { at: V; size: V; v: number; n: number; i: number; k: number }

const here = new URL('../src/', import.meta.url), BIN = new URL('shapes.bin', here), JSON_ = new URL('shapes.json', here);
const STRIDE = 20;

/** The box that holds all of it. */
function bounds(f: F, lo: V, hi: V): [V, V] {
  const N = 40, a: V = [Infinity, Infinity, Infinity], b: V = [-Infinity, -Infinity, -Infinity], s = [0, 1, 2].map((q) => (hi[q] - lo[q]) / N), r = Math.hypot(...s) * 0.6;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) for (let k = 0; k <= N; k++) {
    const p: V = [lo[0] + i * s[0], lo[1] + j * s[1], lo[2] + k * s[2]];
    if (f(...p) > r) continue;
    for (let q = 0; q < 3; q++) { a[q] = Math.min(a[q], p[q] - s[q]); b[q] = Math.max(b[q], p[q] + s[q]); }
  }
  return [a, b];
}

function sculpt(name: string, s: Shape): { mesh: Mesh; at: V; size: V } {
  if (s.raw) {
    const mesh = finish(s.f, null, s.raw.pos, s.raw.index, 0.6, s.crease), a: V = [Infinity, Infinity, Infinity], b: V = [-Infinity, -Infinity, -Infinity];
    mesh.pos.forEach((v, i) => { a[i % 3] = Math.min(a[i % 3], v); b[i % 3] = Math.max(b[i % 3], v); });
    return { mesh, at: [0, 1, 2].map((q) => (a[q] + b[q]) / 2) as V, size: [0, 1, 2].map((q) => b[q] - a[q]) as V };
  }
  const [lo, hi] = s.open ? [s.lo!, s.hi!] : bounds(s.f, s.lo ?? [-1.2, -1.4, -1.4], s.hi ?? [1.2, 1.4, 1.4]);
  const ext = [0, 1, 2].map((q) => hi[q] - lo[q]), long = Math.max(...ext), cells = s.cells ?? 76, step = long / cells;
  const n = ext.map((e) => Math.max(14, Math.min(cells + 1, Math.ceil(e / step) + 1))) as V;
  const raw = net(s.f, lo, hi, n);
  if (!raw.index.length) throw new Error(`${name} is empty`);
  const want = Math.min(s.tris * 3, raw.index.length);
  const [index] = MeshoptSimplifier.simplify(raw.index, raw.pos, 3, want, 0.2, s.open ? ['LockBorder'] : []);
  const mesh = finish(s.f, s.hot ?? null, raw.pos, index as Uint32Array, Math.cbrt(ext[0] * ext[1] * ext[2]), s.crease, s.split);
  let vol = 0;
  const p = mesh.pos, a: V = [Infinity, Infinity, Infinity], b: V = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < mesh.index.length; t += 3) { const [i, j, k] = [mesh.index[t] * 3, mesh.index[t + 1] * 3, mesh.index[t + 2] * 3]; vol += p[i] * (p[j + 1] * p[k + 2] - p[j + 2] * p[k + 1]) + p[i + 1] * (p[j + 2] * p[k] - p[j] * p[k + 2]) + p[i + 2] * (p[j] * p[k + 1] - p[j + 1] * p[k]); }
  if (vol < 0 && !s.open) throw new Error(`${name} is inside out`);
  for (let i = 0; i < p.length; i++) { a[i % 3] = Math.min(a[i % 3], p[i]); b[i % 3] = Math.max(b[i % 3], p[i]); }
  if (mesh.pos.length / 3 > 65535) throw new Error(`${name} has too many corners`);
  return { mesh, at: [0, 1, 2].map((q) => (a[q] + b[q]) / 2) as V, size: [0, 1, 2].map((q) => b[q] - a[q]) as V };
}

await MeshoptSimplifier.ready;
const only = process.argv[2] ?? '';
const old: Record<string, Entry> = existsSync(JSON_) ? JSON.parse(readFileSync(JSON_, 'utf8')) : {};
const oldBin = existsSync(BIN) ? readFileSync(BIN) : Buffer.alloc(0);
const vs: Buffer[] = [], out: Record<string, Entry> = {};
let at = 0, tris = 0;
for (const [name, make] of Object.entries({ ...BODIES, ...TOWER, ...GEAR, ...OUTPOST, ...WEAR, ...PROPS, ...TOWNSFOLK, ...CRYPT, ...ANIMALS, ...CITY, ...FARM })) {
  let vb: Buffer, ib: Buffer, e: Omit<Entry, 'v' | 'i'>;
  const was = old[name];
  if (was && only && !only.split(',').some((o) => name.startsWith(o))) {
    vb = Buffer.from(oldBin.subarray(was.v, was.v + was.n * STRIDE)); ib = Buffer.from(oldBin.subarray(was.i, was.i + was.k * 2));
    e = { at: was.at, size: was.size, n: was.n, k: was.k };
  } else {
    const t = Date.now(), { mesh, at: c, size } = sculpt(name, make());
    const n = mesh.pos.length / 3, k = mesh.index.length;
    vb = Buffer.alloc(n * STRIDE); ib = Buffer.alloc(k * 2);
    for (let i = 0; i < n; i++) {
      const o = i * STRIDE;
      // positions fill a unit box; normals are bent to match, and the game's scaling bends them back
      const m = [0, 1, 2].map((q) => mesh.normal[i * 3 + q] * size[q]), l = Math.hypot(...m) || 1;
      for (let q = 0; q < 3; q++) { vb.writeInt16LE(Math.round(((mesh.pos[i * 3 + q] - c[q]) / size[q]) * 32767), o + q * 2); vb.writeInt16LE(Math.round((m[q] / l) * 32767), o + 8 + q * 2); }
      vb.writeUInt8(Math.round(mesh.ao[i] * 255), o + 16); vb.writeUInt8(Math.round(mesh.edge[i] * 255), o + 17); vb.writeUInt8(Math.round(mesh.hot[i] * 255), o + 18);
    }
    mesh.index.forEach((v, i) => ib.writeUInt16LE(v, i * 2));
    e = { at: c.map((v) => +v.toFixed(4)) as V, size: size.map((v) => +v.toFixed(4)) as V, n, k };
    console.log(name.padEnd(18), String(k / 3).padStart(5), 'triangles', String(n).padStart(5), 'corners', `${Date.now() - t} ms`, e.size.join(' × '));
  }
  out[name] = { ...e, v: at, i: at + vb.length };
  tris += e.k / 3;
  vs.push(vb, ib); at += vb.length + ib.length;
  if (at % 4) { vs.push(Buffer.alloc(4 - (at % 4))); at += 4 - (at % 4); }
}
writeFileSync(BIN, Buffer.concat(vs));
writeFileSync(JSON_, JSON.stringify(out));
console.log(Object.keys(out).length, 'shapes,', tris, 'triangles,', Math.round(at / 1024), 'KB');
