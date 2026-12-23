import * as THREE from 'three';
import INDEX from './shapes.json';
import file from './shapes.bin?url';

/**
 * The sculpted pieces enemies are made of (see `tools/sculpt.ts`). Every shape
 * fills a unit box, so a piece of any size can wear it; how big it was sculpted,
 * and where it sat relative to its joint, comes with it.
 *
 * A name that starts with "~" is the mirror image of the shape after it.
 */
interface Entry { at: number[]; size: number[]; v: number; n: number; i: number; k: number }
const SHAPES = INDEX as unknown as Record<string, Entry>;
const STRIDE = 20;
const made = new Map<string, THREE.BufferGeometry>();
let data: ArrayBuffer | null = null;

export async function loadShapes() {
  if (data) return;
  const r = await fetch(file);
  if (!r.ok) throw new Error(`Could not load the enemies (${r.status})`);
  data = await r.arrayBuffer();
}

/** Where a shape sits and how big it is, as it was sculpted. */
export function shapeBox(name: string): { at: THREE.Vector3; size: THREE.Vector3 } {
  const flip = name[0] === '~', e = SHAPES[flip ? name.slice(1) : name];
  if (!e) throw new Error(`No shape called ${name}`);
  return { at: new THREE.Vector3(flip ? -e.at[0] : e.at[0], e.at[1], e.at[2]), size: new THREE.Vector3(...e.size) };
}

export function shapeGeometry(name: string): THREE.BufferGeometry {
  let g = made.get(name);
  if (g) return g;
  const flip = name[0] === '~', e = SHAPES[flip ? name.slice(1) : name];
  const bytes = data!.slice(e.v, e.v + e.n * STRIDE), index = new Uint16Array(data!.slice(e.i, e.i + e.k * 2)), shorts = new Int16Array(bytes);
  if (flip) {
    for (let i = 0; i < e.n; i++) { shorts[i * 10] *= -1; shorts[i * 10 + 4] *= -1; }
    for (let i = 0; i < e.k; i += 3) { const a = index[i]; index[i] = index[i + 1]; index[i + 1] = a; }
  }
  const s = new THREE.InterleavedBuffer(shorts, 10), b = new THREE.InterleavedBuffer(new Uint8Array(bytes), STRIDE);
  g = new THREE.BufferGeometry();
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(s, 3, 0, true));
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(s, 3, 4, true));
  g.setAttribute('aWear', new THREE.InterleavedBufferAttribute(b, 3, 16, true)); // light in the hollows, wear on the edges, heat in the seams
  made.set(name, g);
  return g;
}
