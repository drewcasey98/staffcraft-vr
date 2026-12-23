import * as THREE from 'three';
import { SHINE, TILE, skins } from './atlas';
import { airy, setAir } from './light';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heap, Puffs, type Puff } from './clouds';
import { SKY_CLOUDS, type Heavens } from './heavens';
import { Sliceable, Wedge } from './slice';
import type { Sky } from './weather';
import { hillHeight, PLAY_RADIUS, shoreDistance, SIZE, type Keepout, type Terrain } from './terrain';
import { land, type Peaks, type TreeKind } from './realm';

/** Sky, light, mountains, clouds and trees: everything in the scene that isn't the ground or the village. */

export interface Tree { x: number; y: number; z: number; scale: number; rot: number; species: number; alive: boolean; index: number; height: number }

export const SUN_DIR = new THREE.Vector3(-0.58, 0.52, 0.62).normalize();
const FOG = new THREE.Color('#d3e2f4');

function rand(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
}


/** Paints a geometry's vertices from dark at the bottom to light at the top, brighter on the sunny side. */
function shade(geo: THREE.BufferGeometry, low: THREE.ColorRepresentation, high: THREE.ColorRepresentation, y0: number, y1: number, jitter = 0.1, sunny = 0.3) {
  const a = new THREE.Color(low), b = new THREE.Color(high), c = new THREE.Color();
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - y0) / (y1 - y0), 0, 1);
    const lit = Math.max(0, nor.getX(i) * SUN_DIR.x + nor.getY(i) * SUN_DIR.y + nor.getZ(i) * SUN_DIR.z);
    const under = Math.max(0, -nor.getY(i));
    // the mottling follows the place, not the triangle, so leaves read as soft clumps instead of facets
    const h = Math.sin(pos.getX(i) * 5.3 + pos.getY(i) * 3.9) * Math.sin(pos.getZ(i) * 4.7 - pos.getY(i) * 2.3) + 0.5 * Math.sin(pos.getX(i) * 11.1 + pos.getZ(i) * 9.7 + pos.getY(i) * 7.9);
    c.copy(a).lerp(b, t * 0.75 + lit * 0.25).multiplyScalar((1 + lit * sunny - under * 0.25) * (1 + h * 0.5 * jitter));
    arr.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** A lumpy ball of leaves (or cloud, or rock): a sphere pushed in and out, with soft normals. */
/** On a headset every leaf clump and cloud is one step coarser: a third of the triangles, and it reads the same at arm's length. */
const LITE = typeof navigator !== 'undefined' && /OculusBrowser|Quest|Android/i.test(navigator.userAgent);

function puff(r: number, detail: number, seed: number, lump = 0.16, sy = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, LITE ? Math.max(0, detail - 1) : detail);
  const p = g.attributes.position, n = g.attributes.normal;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const k = 1 + lump * (Math.sin(v.x * 4.1 + seed) * Math.sin(v.y * 3.7 + seed * 1.7) + 0.6 * Math.sin(v.z * 7.3 + seed * 0.9) * Math.sin(v.x * 6.1 - seed));
    n.setXYZ(i, v.x, v.y, v.z);
    p.setXYZ(i, v.x * r * k, v.y * r * k * sy, v.z * r * k);
  }
  return g;
}

/** A boulder: a lump with a few flat faces struck off it. */
function boulder() {
  const g = puff(0.62, 3, 8, 0.12, 0.72), p = g.attributes.position, r = rand(12), n = new THREE.Vector3(), v = new THREE.Vector3();
  const cuts = Array.from({ length: 9 }, () => ({ n: new THREE.Vector3(r() * 2 - 1, r() * 1.5 - 0.5, r() * 2 - 1).normalize(), d: 0.36 + r() * 0.12 }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const c of cuts) { const over = v.dot(c.n) - c.d; if (over > 0) v.addScaledVector(c.n, -over * 0.92); }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // faces stay flat, edges a little soft
  g.computeVertexNormals();
  const soft = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { n.fromBufferAttribute(soft, i).multiplyScalar(0.8).addScaledVector(v.fromBufferAttribute(p, i).normalize(), 0.2).normalize(); soft.setXYZ(i, n.x, n.y, n.z); }
  return g;
}

function trunk(height: number, r0: number, r1: number, bend: number, low: string, high: string) {
  const g = new THREE.CylinderGeometry(r1, r0, height, 8, 4).translate(0, height / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const t = p.getY(i) / height; p.setX(i, p.getX(i) + Math.sin(t * 2.2) * bend); }
  g.computeVertexNormals();
  return barked(shade(g, low, high, 0, height, 0.2, 0.15));
}

/** Marks a shape as wood, so that a tree's trunk wears bark and its crown leaves. */
function barked(g: THREE.BufferGeometry, skin = 2) { g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2).fill(skin), 2)); return g; }
/** ...and this one as clad in needles. */
const needled = (g: THREE.BufferGeometry) => barked(g, 4);

/** Loose sprays of leaves standing off a crown, so that its outline is ragged and not a ball. */
function sprays(blobs: [number, number, number, number][], each: number, size: number, seed: number, sy = 0.9): THREE.BufferGeometry {
  const r = rand(seed), pos: number[] = [], nor: number[] = [], n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), p = new THREE.Vector3();
  for (const [bx, by, bz, br] of blobs) for (let i = 0; i < each * br * br; i++) {
    n.set(r() * 2 - 1, r() * 1.8 - 0.8, r() * 2 - 1).normalize();
    c.set(n.x * br, n.y * br * sy, n.z * br).multiplyScalar(0.96 + r() * 0.12).add(p.set(bx, by, bz));
    // skip whatever lies buried in a neighbour
    if (blobs.some(([x, y, z, q]) => (x !== bx || y !== by || z !== bz) && Math.hypot(c.x - x, (c.y - y) / sy, c.z - z) < q * 0.92)) continue;
    a.set(r() - 0.5, r() - 0.5, r() - 0.5).cross(n).normalize();
    b.crossVectors(n, a).addScaledVector(n, 0.25 + r() * 0.9).normalize();
    const s = size * (0.6 + r() * 0.8), w = s * 0.42;
    // two triangles folded along the rib
    const tip = p.copy(c).addScaledVector(b, s).addScaledVector(n, -s * 0.12).toArray(), root = p.copy(c).addScaledVector(b, -s * 0.5).toArray();
    const l = p.copy(c).addScaledVector(a, w).addScaledVector(n, s * 0.1).toArray(), q = p.copy(c).addScaledVector(a, -w).addScaledVector(n, s * 0.1).toArray();
    pos.push(...root, ...l, ...tip, ...root, ...tip, ...q);
    for (const side of [0.35, -0.35]) for (let k = 0; k < 3; k++) { p.copy(n).addScaledVector(a, side).normalize(); nor.push(p.x, p.y, p.z); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}

function oakGeometry(leafLow = '#1f5f25', leafHigh = '#9fd03e', seed = 1) {
  const parts = [trunk(2.6, 0.3, 0.15, 0.16, '#4a3020', '#7a5636')];
  const blobs: [number, number, number, number][] = [[0.1, 3.3, 0, 1.55], [1.1, 2.9, 0.35, 1.1], [-0.95, 3.0, -0.45, 1.15], [0.2, 4.4, -0.2, 1.05], [-0.25, 2.9, 1.0, 0.95], [0.5, 3.0, -1.0, 0.9], [-0.6, 4.0, 0.5, 0.8]];
  blobs.forEach(([x, y, z, r], i) => parts.push(puff(r, 2, seed * 7 + i * 3.1, 0.17, 0.86).translate(x, y, z)));
  // small clumps of leaves break up the outline of every bough
  blobs.forEach(([x, y, z, r], i) => {
    for (let k = 0; k < 3; k++) {
      const a = seed * 2.1 + i * 1.9 + k * 2.2, e = 0.25 + ((i * 7 + k * 3) % 5) * 0.14;
      parts.push(puff(r * 0.42, 1, seed + i * 5 + k, 0.2, 0.9).translate(x + Math.cos(a) * r * 0.86 * Math.cos(e), y + Math.sin(e) * r * 0.8, z + Math.sin(a) * r * 0.86 * Math.cos(e)));
    }
  });
  parts.push(sprays(blobs, LITE ? 34 : 60, 0.3, seed * 3 + 1, 0.86));
  const crown = mergeGeometries(parts.slice(1))!;
  shade(crown, leafLow, leafHigh, 1.9, 5.3, 0.2, 0.4);
  return mergeGeometries([parts[0].toNonIndexed(), crown])!;
}

function birchGeometry(low = '#4f8f2c', high = '#d2e45a') {
  const parts = [trunk(4.2, 0.15, 0.07, 0.1, '#b9b4a8', '#efeae0')];
  const blobs: [number, number, number, number][] = [[0, 4.6, 0, 0.95], [0.35, 3.7, 0.2, 0.8], [-0.3, 3.4, -0.25, 0.7], [0.05, 5.5, 0.05, 0.7], [-0.2, 2.7, 0.3, 0.5]];
  blobs.forEach(([x, y, z, r], i) => parts.push(puff(r, 2, 40 + i * 2.3, 0.2, 1.15).translate(x, y, z)));
  parts.push(sprays(blobs, LITE ? 60 : 110, 0.22, 17, 1.15));
  const crown = mergeGeometries(parts.slice(1))!;
  shade(crown, low, high, 2.4, 6.3, 0.12, 0.35);
  return mergeGeometries([parts[0].toNonIndexed(), crown])!;
}

/** A dead tree: a trunk and a few forked arms, burnt black or bare with frost along the top of them. */
function deadGeometry(low: string, high: string, seed: number, tall: number) {
  const parts = [trunk(tall, 0.3, 0.07, 0.35, low, high)], r = rand(seed), up = new THREE.Vector3(0, 1, 0);
  const arm = (from: THREE.Vector3, dir: THREE.Vector3, len: number, w: number, deep: number) => {
    const g = new THREE.CylinderGeometry(w * 0.35, w, len, 5, 1).translate(0, len / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir)).translate(from.x, from.y, from.z);
    parts.push(barked(shade(g, low, high, 0, tall + 1.5, 0.2, 0.3)));
    if (deep) for (let i = 0; i < 2; i++) arm(from.clone().addScaledVector(dir, len * (0.5 + r() * 0.4)), dir.clone().add(new THREE.Vector3(r() - 0.5, r() * 0.7, r() - 0.5).multiplyScalar(1.3)).normalize(), len * 0.6, w * 0.55, deep - 1);
  };
  for (let i = 0; i < 6; i++) { const a = i * 2.4 + r(), t = 0.42 + i * 0.1; arm(new THREE.Vector3(Math.sin(t * 2.2) * 0.35, tall * t, 0), new THREE.Vector3(Math.cos(a), 0.75 + r() * 0.5, Math.sin(a)).normalize(), 1.5 - i * 0.12, 0.09, 1); }
  return mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p))!;
}

function pineGeometry(snow = false) {
  const parts = [trunk(1.8, 0.2, 0.12, 0.03, '#3d2a1c', '#5f4028')];
  const tiers: THREE.BufferGeometry[] = [];
  const seg = LITE ? 10 : 14;
  for (let i = 0; i < 6; i++) {
    const g = new THREE.ConeGeometry(1.75 - i * 0.27, 1.8, seg, 2).translate(0, 1.85 + i * 0.92, 0);
    const p = g.attributes.position;
    const rim = 1.85 + i * 0.92 - 0.9;
    // boughs hang: every other point of each skirt droops and reaches out
    for (let j = 0; j < p.count; j++) {
      const ang = Math.atan2(p.getZ(j), p.getX(j));
      const k = 1 + 0.16 * Math.sin(ang * (seg / 2) + i * 1.7);
      p.setX(j, p.getX(j) * k); p.setZ(j, p.getZ(j) * k);
      if (p.getY(j) < rim + 0.05) p.setY(j, p.getY(j) - 0.22 * (k - 0.84) / 0.32);
    }
    g.computeVertexNormals();
    const y0 = 0.75 + i * 0.92;
    tiers.push(snow ? shade(g, i % 2 ? '#eaf3ff' : '#d4e6f6', '#2a5560', y0 + 0.5, y0 + 1.75, 0.16, 0.35) : shade(g, i % 2 ? '#2f7444' : '#387c48', '#0b3024', y0, y0 + 1.6, 0.2, 0.5));
  }
  // boughs reach past the skirts, each a drooping spray
  const r = rand(23), pos: number[] = [], nor: number[] = [];
  for (let i = 0; i < 6; i++) for (let k = 0, n = Math.round((LITE ? 15 : 24) * (1 - i * 0.12)); k < n; k++) for (const up of [0, 1]) {
    const a = ((k + r() * 0.7 + up * 0.5) / n) * 6.283, base = 1.75 - i * 0.27, d = base * (up ? 0.52 : 0.8), y = 0.95 + i * 0.92 + (up ? 0.78 : 0.24), l = base * (0.24 + r() * 0.2), w = 0.1 + r() * 0.08, c = Math.cos(a), s2 = Math.sin(a), dip = 0.2 + r() * 0.16;
    const root: [number, number, number] = [c * d, y, s2 * d], tip = [c * (d + l), y - dip - 0.12, s2 * (d + l)], m = d + l * 0.45;
    pos.push(...root, c * m - s2 * w, y - dip * 0.55, s2 * m + c * w, ...tip, ...root, ...tip, c * m + s2 * w, y - dip * 0.55, s2 * m - c * w);
    for (const side of [1, -1]) for (let q = 0; q < 3; q++) nor.push(c * 0.6 - s2 * 0.4 * side, 0.7, s2 * 0.6 + c * 0.4 * side);
  }
  const fringe = new THREE.BufferGeometry();
  fringe.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); fringe.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); fringe.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  fringe.setIndex(Array.from({ length: pos.length / 3 }, (_, i) => i));
  tiers.push(snow ? shade(fringe, '#dfeaf6', '#ffffff', 0.6, 7, 0.1, 0.3) : shade(fringe, '#1d5a38', '#57a35c', 0.6, 7, 0.25, 0.4));
  const crown = needled(mergeGeometries(tiers)!);
  return mergeGeometries([parts[0], crown])!;
}

/** A far-off tree: a couple of cones, for the forests on the hills. */
function farTreeGeometry(low: string, high: string) {
  const a = shade(new THREE.ConeGeometry(1.7, 3.6, 7, 1, true).translate(0, 2.4, 0), high, low, 0.6, 3.6, 0.15, 0.5);
  const b = shade(new THREE.ConeGeometry(1.3, 3.2, 7, 1, true).translate(0, 4.4, 0), high, low, 2.8, 5.6, 0.15, 0.5);
  const c = shade(new THREE.ConeGeometry(0.85, 2.8, 7, 1, true).translate(0, 6.2, 0), high, low, 4.8, 7.4, 0.15, 0.5);
  return needled(mergeGeometries([a, b, c])!);
}

/** A far-off broadleaf: one soft crown on a stub, so the hill forests are mixed woodland and not a wall of firs. */
/** Every kind of tree there is: its shape, how tall it is at scale 1, and what it looks like from far away. */
const TREES: Record<TreeKind, { make: () => THREE.BufferGeometry; height: number; far: 0 | 1; hue: string }> = {
  oak: { make: () => oakGeometry(), height: 5.4, far: 1, hue: '#87c455' },
  pine: { make: () => pineGeometry(), height: 7.4, far: 0, hue: '#43b15b' },
  birch: { make: () => birchGeometry(), height: 6.2, far: 1, hue: '#a4c855' },
  blossom: { make: () => oakGeometry('#b4487a', '#ffd0e0', 5), height: 5.4, far: 1, hue: '#ff9fc8' },
  gold: { make: () => birchGeometry('#b06a1c', '#ffe07a'), height: 6.2, far: 1, hue: '#ffc85a' },
  azure: { make: () => oakGeometry('#2a6a8a', '#a8f0e0', 9), height: 5.4, far: 1, hue: '#7ad8d8' },
  charred: { make: () => deadGeometry('#120e0d', '#3a302c', 3, 4.4), height: 5, far: 0, hue: '#2a2220' },
  bare: { make: () => deadGeometry('#4a4038', '#e6eef6', 11, 4.2), height: 5, far: 0, hue: '#b8c4d0' },
  snowpine: { make: () => pineGeometry(true), height: 7.4, far: 0, hue: '#e4f0fc' },
};

function farLeafGeometry() {
  const crown = puff(2.3, 1, 9, 0.22, 0.85).translate(0, 3.4, 0);
  const side = puff(1.5, 1, 4, 0.2, 0.85).translate(1.3, 2.6, 0.4);
  const g = mergeGeometries([crown, side])!;
  return shade(g, '#2c6a2c', '#b6d858', 1.2, 5.6, 0.2, 0.45);
}

function mountainGeometry(seed: number, baseR: number, height: number, pal: Peaks, wooded = false) {
  const r = rand(seed);
  const seg = LITE ? 30 : 46, rows = LITE ? 16 : 24;
  // a ring of ridges and gullies running down from the summit
  const ridges = Array.from({ length: seg }, () => 0.7 + r() * 0.6);
  for (let k = 0; k < 2; k++) for (let i = 0; i < seg; i++) ridges[i] = (ridges[i] * 2 + ridges[(i + 1) % seg] + ridges[(i + seg - 1) % seg]) / 4 + (r() - 0.5) * 0.12;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const forest = new THREE.Color(pal.forest), meadowC = new THREE.Color(pal.meadow), rock = new THREE.Color(pal.rock), dark = new THREE.Color(pal.dark), snow = new THREE.Color(pal.snow), haze = new THREE.Color(pal.haze);
  const c = new THREE.Color();
  const lean = [(r() - 0.5) * baseR * 0.5, (r() - 0.5) * baseR * 0.5];
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const ridge = 1 + (ridges[i] - 1) * Math.sin(Math.min(1, t * 1.25) * Math.PI) * 1.25;
      const rad = j === rows ? 0 : baseR * Math.pow(1 - t, 0.8) * ridge * (0.94 + r() * 0.12);
      const y = height * Math.pow(t, 1.15) * (j === rows ? 1 : 0.94 + r() * 0.12) * (0.82 + 0.18 * ridge) - 6;
      pos.push(Math.cos(a) * rad + lean[0] * t, y, Math.sin(a) * rad + lean[1] * t);
      const snowLine = (wooded ? pal.snowLine * 3.6 : pal.snowLine) + (ridges[i] - 1) * 0.25 + (r() - 0.5) * 0.08;
      const treeLine = (wooded ? 0.8 : pal.treeLine) + (r() - 0.5) * 0.1;
      if (t > snowLine) c.copy(snow).lerp(rock, r() * 0.1);
      else if (t < treeLine) c.copy(forest).lerp(meadowC, r() * 0.45).lerp(dark, r() * 0.2);
      else c.copy(rock).lerp(dark, r() * 0.55 + (ridge < 1 ? 0.25 : 0));
      // distance: far peaks take on the colour of the air, strongest at their feet
      c.lerp(haze, wooded ? 0.16 : 0.3 + 0.22 * (1 - t));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const a = j * seg + i, b = j * seg + ((i + 1) % seg), d = a + seg, e = b + seg;
    idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * The painted look shared by everything that grows or stands in the valley:
 * mottled brushwork taken from a noise texture (so no surface is one flat
 * colour), warm light against cool shade, a rim of sky light on every edge,
 * and sunlight glowing through leaves seen against the sun.
 */
export function painterly(
  mat: THREE.MeshLambertMaterial, detail: THREE.Texture, key: string,
  o: { scale?: number; mottle?: number; rim?: number; thin?: number; air?: boolean; /** The carved tile it wears, how many metres one covers, how deep it is cut, and how much it shines. */ skin?: number; size?: number; cut?: number; shine?: number } = {}, extra?: (shader: THREE.WebGLProgramParametersWithUniforms) => void,
) {
  const f = (n: number) => n.toFixed(4);
  const scale = o.scale ?? 0.09, mottle = o.mottle ?? 0.22, rim = o.rim ?? 0.28, thin = o.thin ?? 0.16;
  mat.customProgramCacheKey = () => 'paint:' + key;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPaint = { value: detail };
    shader.uniforms.uPaintSun = { value: SUN_DIR };
    shader.uniforms.uPaintLight = paintLight;
    shader.uniforms.uAtlas = skins.uAtlas; shader.uniforms.uRelief = skins.uRelief; shader.uniforms.uWet = skins.uWet; shader.uniforms.uFine = skins.uFine;
    shader.vertexShader = 'varying vec3 vPaintW; varying float vBark;\n' + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vBark = floor(uv.x * 0.5 + 0.01);
      vec4 paintW = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        paintW = instanceMatrix * paintW;
      #endif
      vPaintW = (modelMatrix * paintW).xyz;`);
    if (o.skin !== undefined) shader.fragmentShader = `#define GLOSSY
      precision highp sampler2DArray; uniform sampler2DArray uAtlas; uniform sampler2DArray uRelief; uniform float uWet; uniform float uFine; float gloss = 0.0;
      varying float vBark;
` + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        // the tile is laid on from whichever side the surface faces most
        vec3 skN = normalize(vNormal) * mat3(viewMatrix), skA = abs(skN), skU, skV; vec2 skP;
        if (skA.y > max(skA.x, skA.z)) { skP = vPaintW.xz; skU = vec3(1.0, 0.0, 0.0); skV = vec3(0.0, 0.0, 1.0); }
        else if (skA.x > skA.z) { skP = vPaintW.zy; skU = vec3(0.0, 0.0, 1.0); skV = vec3(0.0, 1.0, 0.0); }
        else { skP = vPaintW.xy; skU = vec3(1.0, 0.0, 0.0); skV = vec3(0.0, 1.0, 0.0); }
        vec3 skT = vec3(skP / (vBark < 0.5 ? ${f(o.size ?? 2)} : vBark < 1.5 ? 0.9 : 1.5), vBark < 0.5 ? ${o.skin}.0 : vBark < 1.5 ? ${TILE.bark}.0 : ${TILE.needles}.0);
        vec4 skCut = texture(uRelief, skT);
        diffuseColor.rgb *= texture(uAtlas, skT).rgb * ${o.skin === TILE.leaves ? '2.75' : '2.5'};
        gloss = mix(skCut.a * ${f(o.shine ?? 1)}, 0.55, uWet * 0.6);`)
      .replace('#include <normal_fragment_maps>', `
        normal = normalize(normal - mat3(viewMatrix) * (skU * (skCut.r - 0.502) + skV * (skCut.g - 0.502)) * ${f((o.cut ?? 1) * 4)});`)
      .replace('#include <lights_fragment_end>', SHINE);
    shader.fragmentShader = 'uniform sampler2D uPaint; uniform vec3 uPaintSun; uniform float uPaintLight; varying vec3 vPaintW;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 pw = vPaintW * ${f(scale)};
        float pm1 = texture2D(uPaint, pw.xz + pw.y * 0.37).g, pm2 = texture2D(uPaint, pw.xy * 2.7 + pw.z * 0.61).g;
        float pMot = (pm1 * 0.65 + pm2 * 0.35 - 0.5) * 2.0;
        diffuseColor.rgb *= 1.0 + pMot * ${f(mottle)};
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.14, 1.05, 0.74), smoothstep(0.1, 0.7, pMot) * ${f(mottle * 1.8)});`)
      .replace('#include <opaque_fragment>', `
        float pSun = dot(normal, normalize((viewMatrix * vec4(uPaintSun, 0.0)).xyz));
        outgoingLight *= mix(vec3(0.84, 0.93, 1.16), vec3(1.08, 1.01, 0.88), smoothstep(-0.3, 0.6, pSun));
        float pRim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);
        outgoingLight += diffuseColor.rgb * vec3(0.8, 0.92, 1.0) * pRim * ${f(rim)} * uPaintLight;
        outgoingLight += diffuseColor.rgb * vec3(1.0, 0.95, 0.5) * (1.0 - smoothstep(-0.8, 0.0, pSun)) * ${f(thin)} * uPaintLight;
        #include <opaque_fragment>`);
    extra?.(shader);
  };
  return o.air === false ? mat : airy(mat);
}

/** Beyond this many metres trees are drawn as simple shapes, and small clutter not at all. */
const NEAR_TREES = LITE ? 46 : 70;
const MOST_TREES = 460;
const NEAR_CLUTTER = LITE ? 52 : 80;
/** How tall the simple pine and the simple broadleaf are at scale 1. */
const FAR_HEIGHT = [7.6, 5.4];

/** A scatter of one small thing (bushes, rocks, reeds) that blasts can clear away. Only what is near the player is drawn. */
class Scatter {
  readonly mesh: THREE.InstancedMesh;
  private at: { p: THREE.Vector3; m: THREE.Matrix4; c: THREE.Color; gone: boolean }[] = [];
  private x = 1e9;
  private z = 1e9;
  constructor(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, readonly max: number) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, new THREE.Color('#fff'));
    scene.add(this.mesh);
  }
  get size() { return this.at.length; }
  /** Starts again, with another shape if there is one. */
  empty(geo?: THREE.BufferGeometry) { this.at.length = 0; if (geo) { this.mesh.geometry.dispose(); this.mesh.geometry = geo; } }
  keep: ((x: number, z: number) => boolean) | null = null;
  add(m: THREE.Matrix4, color: THREE.Color) { this.at.push({ p: new THREE.Vector3().setFromMatrixPosition(m), m: m.clone(), c: color.clone(), gone: false }); }
  /** Lays out what stands near a point. */
  show(x = this.x, z = this.z) {
    this.x = x; this.z = z;
    let n = 0;
    for (const b of this.at) {
      if (b.gone || (b.p.x - x) ** 2 + (b.p.z - z) ** 2 > NEAR_CLUTTER * NEAR_CLUTTER || (this.keep && !this.keep(b.p.x, b.p.z))) continue;
      this.mesh.setMatrixAt(n, b.m);
      this.mesh.setColorAt(n++, b.c);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
  clear(center: THREE.Vector3, radius: number) {
    let dirty = false;
    for (const b of this.at) if (!b.gone && Math.hypot(b.p.x - center.x, b.p.z - center.z) < radius) b.gone = dirty = true;
    if (dirty) this.show();
  }
  restore() { for (const b of this.at) b.gone = false; this.show(); }
}

/** What the sky, the light and the haze are under each kind of weather. */
interface Climate { top: string; mid: string; bottom: string; fog: string; near: number; far: number; sun: string; sunK: number; fill: string; ground: string; fillK: number; stars: number; cloud: string; glow: string; moon: number; rise: number; /** How much of the sky clouds cover, and how heavy they hang. */ cover: number; heavy: number }
const CLIMATES: Record<Sky, Climate> = {
  day: { top: '#2f72d6', mid: '#6eaef0', bottom: '#d3e2f4', fog: '#d3e2f4', near: 55, far: 900, sun: '#ffdcaa', sunK: 3.3, fill: '#c6daff', ground: '#9a9460', fillK: 1.2, stars: 0, cloud: '#ffffff', glow: '#ffc780', moon: 0, rise: 0.52, cover: 0.56, heavy: 0 },
  dusk: { top: '#33407e', mid: '#b4708c', bottom: '#ffb884', fog: '#d99a88', near: 45, far: 800, sun: '#ff9148', sunK: 3.0, fill: '#b0a0d8', ground: '#7a5c50', fillK: 0.85, stars: 0.18, cloud: '#ffa88c', glow: '#ff8a40', moon: 0, rise: 0.24, cover: 0.5, heavy: 0.05 },
  night: { top: '#050a1c', mid: '#0d1838', bottom: '#22325c', fog: '#141e3c', near: 30, far: 700, sun: '#90acff', sunK: 1.5, fill: '#6880c8', ground: '#2c3850', fillK: 0.95, stars: 1, cloud: '#3a4460', glow: '#304878', moon: 1, rise: 0.6, cover: 0.36, heavy: 0 },
  rain: { top: '#66788c', mid: '#8190a0', bottom: '#a0adb8', fog: '#93a1ae', near: 18, far: 640, sun: '#e4ecf4', sunK: 0.9, fill: '#b4c4d6', ground: '#70745c', fillK: 1.15, stars: 0, cloud: '#8c98a6', glow: '#000000', moon: 0.5, rise: 0.7, cover: 0.86, heavy: 0.7 },
  storm: { top: '#1c2432', mid: '#343f50', bottom: '#525f70', fog: '#424e5e', near: 16, far: 560, sun: '#b0c4e8', sunK: 0.8, fill: '#8ca0c4', ground: '#465044', fillK: 0.95, stars: 0, cloud: '#76849c', glow: '#000000', moon: 0.5, rise: 0.7, cover: 1, heavy: 1 },
  wind: { top: '#2c66b8', mid: '#74a8d8', bottom: '#dcdcc8', fog: '#ccd2cc', near: 45, far: 700, sun: '#ffe4b4', sunK: 2.9, fill: '#c0d4f0', ground: '#949060', fillK: 1.15, stars: 0, cloud: '#eef0ee', glow: '#e8c088', moon: 0, rise: 0.46, cover: 0.34, heavy: 0 },
};
/** The same under the sky of the map being played: all its own on a clear day, and a part of that in other weather. */
function airOf(kind: Sky): Climate {
  const usual = CLIMATES[kind], own = land.now.air, out: Climate = { ...usual }, a = new THREE.Color(), b = new THREE.Color(), k = kind === 'day' ? 1 : 0.45;
  for (const [key, v] of Object.entries(own) as [keyof Climate, string | number][]) {
    if (kind !== 'day' && (key === 'rise' || key === 'sunK' || key === 'fillK' || key === 'stars' || key === 'cover' || key === 'heavy')) continue;
    const was = usual[key];
    // the colour comes from the map, how bright it is from the weather
    if (typeof v === 'number') (out[key] as number) = (was as number) + (v - (was as number)) * k;
    else {
      a.set(was as string); b.set(v);
      if (kind !== 'day') { const la = a.r + a.g + a.b, lb = b.r + b.g + b.b; b.multiplyScalar(la / Math.max(0.05, lb)); }
      (out[key] as string) = `#${a.lerp(b, k).getHexString()}`;
    }
  }
  return out;
}
/** Paint that catches the light by itself has to know how much light there is. */
const paintLight = { value: 1 };

export class World {
  readonly sun: THREE.DirectionalLight;
  readonly trees: Tree[] = [];
  /** How bright the day is right now (1 normally; storms and eclipses dim it). */
  daylight = 1;
  /** The colour the sky is showing near the horizon, for things that mirror it. */
  readonly skyColor = new THREE.Color('#9cc8f2');
  private hemi: THREE.HemisphereLight;
  private skyU: { mood: { value: number }; moodColor: { value: THREE.Color }; uStars: { value: number }; uTime: { value: number }; top: { value: THREE.Color }; mid: { value: THREE.Color }; bottom: { value: THREE.Color }; uCloud: { value: THREE.Color }; uGlow: { value: THREE.Color }; uMoon: { value: number }; uFlash: { value: number }; uSunlit: { value: THREE.Color }; uSkylit: { value: THREE.Color }; uCut: { value: THREE.Vector4 }; uCutMid: { value: THREE.Vector4 } };
  private mountains: Sliceable[] = [];
  /** The great clouds of the open sky, and a few near ones that can be flown past and cut in two. */
  heavens: Heavens | null = null;
  private near: Puffs;
  private clouds: { x: number; y: number; z: number; size: number; speed: number; puffs: (Omit<Puff, 'dark' | 'alpha'> & { off: THREE.Vector3; vel: THREE.Vector3 })[]; cut: boolean }[] = [];
  private cloudT = 0;
  private treeMeshes: THREE.InstancedMesh[] = [];
  /** The same trees from afar: one simple pine, one simple broadleaf. */
  private farTrees: THREE.InstancedMesh[] = [];
  private treesAt = new THREE.Vector2(1e9, 1e9);
  private treesDirty = true;
  private treeGeos: THREE.BufferGeometry[] = [];
  private kinds: TreeKind[] = [];
  private mountainMat: THREE.MeshLambertMaterial;
  private treeMat: THREE.MeshLambertMaterial;
  private cutTrees: { tree: Tree; s: Sliceable }[] = [];
  private falling: { mesh: THREE.Mesh; axis: THREE.Vector3; t: number; base: THREE.Quaternion }[] = [];
  private scatters: Scatter[] = [];
  private moodTarget = 0;
  private mood = 0;
  private moodColor = new THREE.Color('#000');
  private moodLight = 1;
  private starsTarget = 0;
  private m = new THREE.Matrix4();
  private uSway = { value: 0 };
  /** Where the sun (or the moon) is now. Things keep a reference to this. */
  readonly sunDir = SUN_DIR.clone();
  private now = new Map<keyof Climate, THREE.Color | number>();
  private goal: Climate = airOf('day');
  private easing = 0;
  private flash = 0;
  private drift = 1;

  /** Where trees and bushes are wanted, when that is not everywhere. */
  private kept: ((x: number, z: number) => boolean) | null = null;
  set keep(f: ((x: number, z: number) => boolean) | null) { this.kept = f; for (const s of this.scatters) { s.keep = f; s.show(); } this.treesDirty = true; }
  private sky: THREE.Mesh | null = null;
  private skyMat: THREE.ShaderMaterial;
  /** What the sun, and what the open sky, puts on a cloud. */
  get sunlit() { return this.skyU.uSunlit.value; }
  get skylit() { return this.skyU.uSkylit.value; }
  /** Hangs the clouds in it, and paints them where they are to begin with. */
  fillSky(h: Heavens) { this.heavens = h; Object.assign(this.skyMat.uniforms, h.u); this.near.u.uStuff.value = h.stuff; if (!this.now.size) this.climate(0); h.cover = this.num('cover'); h.heavy = this.num('heavy'); h.fill(this.sunDir); }
  private woods: THREE.InstancedMesh[] = [];
  private plain = false;
  /** Nothing beyond the ground itself: no sky, no mountains, no haze (for when the real room is all around). */
  set bare(on: boolean) {
    this.plain = on;
    if (this.sky) this.sky.visible = !on;
    for (const w of this.woods) w.visible = !on && !land.now.isles;
    if (on) { for (const f of this.falling) this.scene.remove(f.mesh); this.falling.length = 0; }
    for (const s of this.mountains) s.visible = !on;
    this.near.mesh.visible = !on;
    this.scene.background = on ? null : FOG.clone();
  }

  /** Deep under the ground: no sky and no sun, and hardly any light that nobody brought. */
  under = false;

  constructor(private scene: THREE.Scene, keepouts: Keepout[], private terrain: Terrain) {
    scene.background = FOG.clone();
    scene.fog = new THREE.Fog(FOG.clone(), 55, 900);

    // --- Sky: deep blue overhead, pale haze at the horizon, a warm sun, wisps of high cloud, stars when it darkens
    this.skyU = { mood: { value: 0 }, moodColor: { value: new THREE.Color('#000') }, uStars: { value: 0 }, uTime: { value: 0 }, top: { value: new THREE.Color('#2f72d6') }, mid: { value: new THREE.Color('#6eaef0') }, bottom: { value: FOG.clone() }, uCloud: { value: new THREE.Color('#fff') }, uGlow: { value: new THREE.Color('#ffc780') }, uMoon: { value: 0 }, uFlash: { value: 0 }, uSunlit: { value: new THREE.Color('#fff') }, uSkylit: { value: new THREE.Color('#8fa4cc') }, uCut: { value: new THREE.Vector4(0, 1, 0, 0) }, uCutMid: { value: new THREE.Vector4(0, 0, 1, 1) } };
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        sunDir: { value: this.sunDir }, uDetail: { value: terrain.detailTex }, ...this.skyU, uOld: { value: null }, uNew: { value: null }, uAge: { value: new THREE.Vector4() }, uSwap: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 moodColor; uniform float mood; uniform float uStars; uniform float uTime;
        uniform vec3 uCloud; uniform vec3 uGlow; uniform float uMoon; uniform float uFlash;
        uniform sampler2D uDetail; uniform vec3 uSunlit, uSkylit; uniform vec4 uCut, uCutMid;
        varying vec3 vDir;
        ${SKY_CLOUDS}
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          float s = max(dot(d, sunDir), 0.0), flat_ = 1.0 - max(h, 0.0);
          // air: deep overhead, milky toward the horizon, warm all along it on the side the sun is
          vec3 c = mix(mid, top, smoothstep(0.03, 0.62, h));
          c = mix(bottom, c, smoothstep(-0.02, 0.27, h));
          float low = pow(flat_, 7.0), toward = pow(s, 3.0);
          c += uGlow * (toward * low * 0.32 + pow(s, 9.0) * 0.16 + pow(s, 90.0) * 0.42 + 0.06 * low);
          // --- the highest clouds: ice, combed out by the wind
          vec2 hi = d.xz / (max(h, 0.0) + 0.22) + uTime * vec2(0.0011, 0.0004);
          vec2 comb = vec2(hi.x * 0.83 + hi.y * 0.56, hi.y * 0.83 - hi.x * 0.56);
          comb.y += (texture2D(uDetail, comb * 0.07).g - 0.5) * 0.9;
          float ice = texture2D(uDetail, comb * vec2(0.09, 0.62) + 0.37).g * 0.55 + texture2D(uDetail, comb * vec2(0.23, 1.9)).g * 0.45;
          ice = smoothstep(0.42, 0.85, ice) * smoothstep(0.4, 0.8, texture2D(uDetail, hi * 0.075 + 0.6).g) * smoothstep(0.05, 0.3, h);
          c = mix(c, uSunlit * 1.02 + uGlow * pow(s, 6.0) * 0.4, ice * 0.55);
          // --- the great heaps below them. The picture is soft; its edges are frayed here, up close
          float cover = 0.0;
          if (h > -0.01) {
            // where the sky has been cut, its two halves have drawn apart
            float off = dot(d, uCut.xyz), along = dot(normalize(d - uCut.xyz * off), uCutMid.xyz), gape = uCut.w * smoothstep(uCutMid.w - 0.22, uCutMid.w + 0.1, along), gap = 1.0;
            vec3 from = d;
            if (gape > 0.001) { from = normalize(d - uCut.xyz * sign(off) * gape * exp(-abs(off) * 2.5)); gap = smoothstep(gape * 0.75, gape * 1.25 + 0.01, abs(off)); }
            from.y = max(from.y, 0.0);
            vec4 cl = clouds(from);
            vec2 fr = d.xz / (max(h, 0.0) + 0.3) + uTime * 0.0016;
            float fray = texture2D(uDetail, fr * 0.62).g * 0.6 + texture2D(uDetail, fr * 1.7 + 0.3).g * 0.4 - 0.5;
            cover = smoothstep(0.06, 0.8, cl.a * gap + fray * 0.5 * (1.0 - cl.a * gap) * step(0.01, cl.a * gap));
            float lum = max(0.0, cl.r + fray * 0.09);
            vec3 body = uSunlit * lum * lum * 1.3 + uSkylit * (0.14 + 0.66 * cl.g);
            // thin edges in front of the sun are lit right through
            body += (uGlow * 0.9 + uSunlit * 0.5) * pow(s, 10.0) * (1.0 - smoothstep(0.2, 0.95, cl.a)) * 1.6;
            body += vec3(0.42, 0.46, 0.62) * uFlash * (0.5 + cl.g);
            // the far ones are half air
            cover *= smoothstep(-0.005, 0.035, h);
            body = mix(c, body, mix(0.42, 1.0, smoothstep(0.55, 0.92, cl.b)));
            c = mix(c, body, cover);
          }
          // the sun is a small fierce disc; the moon a larger, calmer one with grey seas on it
          float seas = texture2D(uDetail, d.xy * 9.0).g;
          c += mix(vec3(1.0, 0.96, 0.88) * smoothstep(0.9992, 0.9996, s) * 3.0, vec3(0.86, 0.9, 1.0) * (0.55 + 0.5 * seas) * smoothstep(0.9984, 0.9987, s) * step(0.75, uMoon), step(0.25, uMoon)) * (1.0 - cover);
          c += vec3(0.42, 0.46, 0.62) * uFlash * 0.35 * smoothstep(-0.05, 0.3, h) * (1.0 - cover);
          // when a spell takes hold of the sky, the clouds still show in it
          float grey = dot(c, vec3(0.3, 0.55, 0.15));
          c = mix(c, moodColor * (0.4 + 0.35 * smoothstep(-0.1, 0.6, h) + grey * 0.55), mood);
          // stars come out when a spell brings the night
          if (uStars > 0.01 && h > 0.0) {
            vec2 su = d.xz / (h + 0.55) * 46.0, cell = floor(su);
            vec3 rnd = fract(sin(vec3(dot(cell, vec2(127.1, 311.7)), dot(cell, vec2(269.5, 183.3)), dot(cell, vec2(419.2, 371.9)))) * 43758.5453);
            float mag = pow(rnd.z, 7.0), r = length(fract(su) - 0.2 - rnd.xy * 0.6);
            float star = smoothstep(0.05 + mag * 0.09, 0.0, r) * (0.12 + mag * 1.6) * (0.8 + 0.2 * sin(uTime * (1.0 + rnd.x * 3.0) + rnd.y * 40.0));
            // and a pale river of far ones across the middle
            float river = exp(-pow((d.x * 0.7 + d.z * 0.35 - 0.05) * 3.2, 2.0)) * (0.3 + texture2D(uDetail, su * 0.012).g * 0.7);
            c += (mix(vec3(1.0, 0.86, 0.72), vec3(0.75, 0.86, 1.0), rnd.y) * star * 1.5 + vec3(0.10, 0.12, 0.2) * river) * uStars * smoothstep(0.02, 0.3, h) * (1.0 - cover);
          }
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 16), skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    scene.add(sky);
    this.sky = sky;
    this.skyMat = skyMat;

    // --- Light: a warm afternoon sun with real shadows, cool fill from the sky
    this.hemi = new THREE.HemisphereLight('#c6daff', '#9a9460', 1.2);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffdcaa', 3.3);
    this.sun.position.copy(this.sunDir).multiplyScalar(120);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.near = 20; sc.far = 260;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    scene.add(this.sun, this.sun.target);

    // --- Mountains ring the valley, with wooded foothills in front of them. Each one can be cut in two.
    const mountainMat = painterly(new THREE.MeshLambertMaterial({ vertexColors: true }), terrain.detailTex, 'mountain', { skin: TILE.crag, size: 34, cut: 0.55, shine: 0.3, scale: 0.012, mottle: 0.2, rim: 0.12, thin: 0 });
    this.mountainMat = mountainMat;
    const r = rand(43);

    // --- Near clouds: soft heaps, high enough to fly between
    this.near = new Puffs(scene, 90, true);
    this.near.u.uGrain.value = 0.045;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + r() * 0.6, d = 170 + r() * 300, size = 70 + r() * 70;
      this.clouds.push({ x: Math.cos(a) * d, y: 150 + r() * 110, z: Math.sin(a) * d, size, speed: 0.8 + r() * 1.4, cut: false, puffs: heap(18, r).map((p) => ({ ...p, off: new THREE.Vector3(), vel: new THREE.Vector3() })) });
    }

    // --- Trees: instanced while they stand, swapped for a real mesh when cut or knocked over
    this.treeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    painterly(this.treeMat, terrain.detailTex, 'tree', { skin: TILE.leaves, size: 2.1, scale: 0.16, mottle: 0.22, rim: 0.22, thin: 0.26 }, (shader) => {
      shader.uniforms.uSway = this.uSway;
      // crowns sway a little in the wind; the trunk stays put
      shader.vertexShader = 'uniform float uSway;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 tp = instanceMatrix[3].xz;
        #else
          vec2 tp = modelMatrix[3].xz;
        #endif
        float swayK = max(0.0, position.y - 1.6);
        transformed.x += sin(uSway * 1.2 + tp.x * 0.7 + position.y * 0.6) * 0.035 * swayK;
        transformed.z += sin(uSway * 0.9 + tp.y * 0.8 + position.x * 1.1) * 0.03 * swayK;`);
    });
    for (let sp = 0; sp < 4; sp++) {
      const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), this.treeMat, MOST_TREES);
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.treeMeshes.push(mesh);
    }

    // --- Forests on the hills, out of reach: thousands of small trees in one draw call
    {
      const mat = painterly(new THREE.MeshLambertMaterial({ vertexColors: true }), terrain.detailTex, 'far', { skin: TILE.leaves, size: 3.4, cut: 0.8, scale: 0.05, mottle: 0.3, rim: 0.2, thin: 0.1 }), c = new THREE.Color();
      const pine = new THREE.BufferGeometry(), leaf = farLeafGeometry();
      for (const [geo, n] of [[pine, 2600], [leaf, 900]] as const) {
        const m = new THREE.InstancedMesh(geo, mat, n);
        m.setColorAt(0, c); m.count = 0; m.frustumCulled = false;
        this.woods.push(m); scene.add(m);
      }
      // the valley's own trees, seen from a distance, borrow the same two shapes
      for (const geo of [pine, leaf]) {
        const mesh = new THREE.InstancedMesh(geo, mat, MOST_TREES);
        mesh.setColorAt(0, c);
        mesh.frustumCulled = false;
        scene.add(mesh);
        this.farTrees.push(mesh);
      }
    }

    // --- Bushes, boulders and reeds for ground clutter
    const leafMat = painterly(new THREE.MeshLambertMaterial({ vertexColors: true }), terrain.detailTex, 'bush', { skin: TILE.leaves, size: 1.5, scale: 0.3, mottle: 0.2, rim: 0.22, thin: 0.24 });
    const bushes = new Scatter(scene, new THREE.BufferGeometry(), leafMat, 380);
    const rocks = new Scatter(scene, new THREE.BufferGeometry(), painterly(new THREE.MeshLambertMaterial({ vertexColors: true }), terrain.detailTex, 'rock', { skin: TILE.crag, size: 1.9, scale: 0.3, mottle: 0.16, rim: 0.2, thin: 0 }), 220);
    const reedGeo = (() => {
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 6; i++) {
        const a = Math.random() * 6.28, d = Math.random() * 0.3, h = 0.9 + Math.random() * 0.7;
        parts.push(new THREE.CylinderGeometry(0.008, 0.02, h, 4).translate(Math.cos(a) * d, h / 2, Math.sin(a) * d));
        if (i % 2 === 0) parts.push(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 5).translate(Math.cos(a) * d, h, Math.sin(a) * d));
      }
      const g = mergeGeometries(parts)!;
      const p = g.attributes.position, arr = new Float32Array(p.count * 3), c = new THREE.Color();
      for (let i = 0; i < p.count; i++) { c.set(p.getY(i) > 0.85 && Math.abs(p.getX(i)) + Math.abs(p.getZ(i)) > 0 && i % 3 === 0 ? '#5a3a22' : '#6f9a3c'); arr.set([c.r, c.g, c.b], i * 3); }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      return g;
    })();
    const reeds = new Scatter(scene, reedGeo, leafMat, 330);
    this.scatters.push(bushes, rocks, reeds);
    reeds.mesh.castShadow = false;
    this.grow(keepouts);
  }

  /** Fills the map being played with its mountains, trees and undergrowth. */
  grow(keepouts: Keepout[]) {
    const { terrain } = this, { growth: want, peaks: pal, isles, spawn } = land.now, up = new THREE.Vector3(0, 1, 0);
    this.restore();
    // --- mountains
    for (const m of this.mountains) m.dispose(true);
    this.mountains.length = 0;
    if (pal) {
      const r = rand(42);
      const count = 11;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + (r() - 0.5) * 0.3;
        const dist = 450 + r() * 150;
        const baseR = 155 + r() * 105;
        // the tallest peaks sit straight ahead of where the player starts
        const front = Math.max(0, -Math.sin(ang));
        const height = 160 + r() * 95 + front * 145;
        const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
        this.m.makeTranslation(x, hillHeight(x, z) * 0.4, z);
        this.mountains.push(new Sliceable(this.scene, mountainGeometry(100 + i, baseR, height * pal.tall, pal), this.mountainMat, this.m.clone(), '#4a433d', 'slide', { glow: true }));
      }
      for (let i = 0; i < 9; i++) {
        const ang = (i / 9) * Math.PI * 2 + 0.35 + (r() - 0.5) * 0.3;
        const dist = 330 + r() * 60;
        const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
        this.m.makeTranslation(x, hillHeight(x, z) * 0.5 - 4, z);
        this.mountains.push(new Sliceable(this.scene, mountainGeometry(300 + i, 90 + r() * 55, (54 + r() * 44) * pal.tall, pal, true), this.mountainMat, this.m.clone(), '#4a433d', 'slide', { glow: true }));
      }
    }
    for (const w of this.woods) w.visible = !isles;

    // --- trees
    this.kinds = want.kinds;
    for (const g of this.treeGeos) g.dispose();
    this.treeGeos = want.kinds.map((k) => TREES[k].make());
    this.treeMeshes.forEach((m, i) => { m.geometry = this.treeGeos[i]; });
    const spots: Tree[] = [];
    const roll = (w: number[]) => { let k = Math.random() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < w.length; i++) if ((k -= w[i]) < 0) return i; return 0; };
    for (let tries = 0; spots.length < want.count && tries < 16000; tries++) {
      // sparse inside the village, a thick ring of forest around it
      const inner = Math.random() < want.mid;
      const rad = inner ? 8 + Math.sqrt(Math.random()) * 96 : PLAY_RADIUS - 2 + Math.pow(Math.random(), 0.8) * 62;
      const a = Math.random() * Math.PI * 2;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (Math.max(Math.abs(x), Math.abs(z)) > SIZE / 2 - 2 && Math.random() < 0.5) continue;
      if (!terrain.plantable(x, z, 1.6) || keepouts.some((k) => Math.hypot(x - k.x, z - k.z) < k.radius + 2.2)) continue;
      if (Math.hypot(x - spawn[0], z - spawn[1]) < 7) continue; // keep the first view open
      if (spots.some((t) => Math.hypot(t.x - x, t.z - z) < 3.6)) continue;
      const species = roll(rad > PLAY_RADIUS - 6 ? want.outer : want.inner);
      const scale = 1 + Math.random() * 0.75 + (species === 1 ? 0.3 : 0);
      spots.push({ x, y: terrain.height(x, z) - 0.05, z, scale, rot: Math.random() * 6.28, species, alive: true, index: 0, height: TREES[want.kinds[species]].height * scale });
    }
    this.trees.length = 0;
    this.trees.push(...spots);
    this.treesDirty = true;

    // --- forests on the hills, out of reach: thousands of small trees in one draw call
    {
      const [far, farLeaf] = this.woods, c = new THREE.Color(), q = new THREE.Quaternion();
      const pine = farTreeGeometry(want.farLow, want.farHigh);
      far.geometry.dispose();
      far.geometry = this.farTrees[0].geometry = pine;
      let n = 0, nl = 0;
      for (let tries = 0; n < want.far && tries < 30000; tries++) {
        const rad = 128 + Math.pow(Math.random(), 1.5) * 330, a = Math.random() * 6.283;
        const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
        if (Math.max(Math.abs(x), Math.abs(z)) < SIZE / 2 + 1) continue;
        // woods and clearings
        const woods = Math.sin(x * 0.021 + 1) * Math.cos(z * 0.024) + 0.6 * Math.sin(x * 0.05 + z * 0.043) + (rad - 120) / 260;
        if (woods < 0.05 + Math.random() * 0.3) continue;
        const s = (1 + Math.random() * 0.9) * (1 + rad / 500);
        this.m.compose(new THREE.Vector3(x, hillHeight(x, z) - 0.3, z), q.setFromAxisAngle(up, Math.random() * 6.28), new THREE.Vector3(s, s * (0.85 + Math.random() * 0.4), s));
        if (want.farLeaf && Math.random() < 0.36 - rad / 1500) {
          // broadleaves: fresh greens, with the odd tree turning gold
          if (nl < want.farLeaf) { farLeaf.setMatrixAt(nl, this.m); farLeaf.setColorAt(nl, Math.random() < 0.12 ? c.setHSL(0.1 + Math.random() * 0.05, 0.75, 0.55) : c.setHSL(0.2 + Math.random() * 0.1, 0.55, 0.5 + Math.random() * 0.14)); nl++; }
          continue;
        }
        far.setMatrixAt(n, this.m);
        far.setColorAt(n, want.farLeaf ? c.setHSL(0.3 + Math.random() * 0.12, 0.45, 0.38 + Math.random() * 0.2) : c.setHSL(0.6, 0.1, 0.42 + Math.random() * 0.2));
        n++;
      }
      far.count = n;
      farLeaf.count = nl;
      for (const m of this.woods) { m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = true; }
    }

    // --- bushes, boulders and reeds
    const [bushes, rocks, reeds] = this.scatters;
    const clump: [number, number, number, number][] = [[0, 0, 0, 0.6], [0.4, -0.08, 0.18, 0.38], [-0.34, -0.1, -0.22, 0.4]];
    bushes.empty(shade(mergeGeometries([...clump.map(([x, y, z, r], i) => puff(r, 2, 3 + i * 4, 0.2, 0.8).translate(x, y, z)), sprays(clump, LITE ? 130 : 240, 0.17, 5, 0.8)])!, ...want.bush, -0.4, 0.5, 0.1, 0.35));
    rocks.empty(shade(boulder(), ...want.rock, -0.4, 0.45, 0.14, 0.3));
    reeds.empty();
    const c = new THREE.Color(), q = new THREE.Quaternion();
    for (let tries = 0; bushes.size < want.bushes && tries < 9000; tries++) {
      const rad = 6 + Math.sqrt(Math.random()) * 118, a = Math.random() * 6.28;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (!terrain.plantable(x, z, 0.8) || keepouts.some((k) => Math.hypot(x - k.x, z - k.z) < k.radius + 0.6)) continue;
      const s = 0.7 + Math.random() * 1.2;
      this.m.compose(new THREE.Vector3(x, terrain.height(x, z) + s * 0.3, z), q.setFromEuler(new THREE.Euler(0, Math.random() * 6, 0)), new THREE.Vector3(s, s, s));
      bushes.add(this.m, c.setHSL(want.bushTint[0] + Math.random() * 0.08, want.bushTint[1], want.bushTint[2] + Math.random() * 0.25));
    }
    for (let tries = 0; rocks.size < want.rocks && tries < 12000; tries++) {
      // boulders gather along the water and thin out across the meadow
      const rad = 8 + Math.sqrt(Math.random()) * 116, a = Math.random() * 6.28;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad, sd = shoreDistance(x, z);
      if (terrain.isPaved(x, z) || terrain.isVoid(x, z) || keepouts.some((k) => Math.hypot(x - k.x, z - k.z) < k.radius + 0.6)) continue;
      if (sd > 3 && Math.random() < 0.7) continue;
      const s = (sd < 3 ? 0.9 : 0.6) + Math.random() * 1.3;
      this.m.compose(new THREE.Vector3(x, terrain.height(x, z) + s * 0.12, z), q.setFromEuler(new THREE.Euler(Math.random() * 0.5, Math.random() * 6, Math.random() * 0.5)), new THREE.Vector3(s, s * 0.85, s));
      rocks.add(this.m, c.setHSL(0.08 + Math.random() * 0.05, 0.05, 0.8 + Math.random() * 0.2));
    }
    for (let tries = 0; want.reeds && reeds.size < reeds.max && tries < 60000; tries++) {
      const x = -75 + Math.random() * 65, z = -124 + Math.random() * 210, sd = shoreDistance(x, z);
      if (sd < -0.9 || sd > 0.9) continue;
      const s = 0.8 + Math.random() * 0.6;
      this.m.compose(new THREE.Vector3(x, terrain.height(x, z) - 0.05, z), q.setFromEuler(new THREE.Euler(0, Math.random() * 6, 0)), new THREE.Vector3(s, s, s));
      reeds.add(this.m, c.setHSL(0.24, 0.1, 0.8 + Math.random() * 0.2));
    }
    for (const s of this.scatters) s.show();
  }

  private treeMatrix(t: Tree) {
    return this.m.compose(new THREE.Vector3(t.x, t.y, t.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot), new THREE.Vector3(t.scale, t.scale, t.scale)).clone();
  }

  /** Pulls a tree out of the ground. What it returns is all there is of it. */
  pluck(t: Tree) {
    this.hideTree(t);
    const mesh = new THREE.Mesh(this.treeGeos[t.species], this.treeMat);
    this.treeMatrix(t).decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.castShadow = true;
    this.scene.add(mesh);
    return mesh;
  }
  /** Bushes, stones and reeds go from under whatever is built there. */
  tidy(at: THREE.Vector3, r: number) { for (const s of this.scatters) s.clear(at, r); }
  /** One more tree, of a kind that grows here. */
  plant(x: number, z: number, turn: number, dice: number) {
    const want = land.now.growth, species = dice % 7 < 4 ? 0 : dice % 7 < 5 ? 3 : dice % 7 < 6 ? 2 : 1, scale = 1 + (dice % 10) * 0.05;
    const t: Tree = { x, y: this.terrain.height(x, z) - 0.05, z, scale, rot: turn, species, alive: true, index: 0, height: TREES[want.kinds[species]].height * scale };
    this.trees.push(t);
    this.treesDirty = true;
    return t;
  }
  uproot(t: Tree) { const i = this.trees.indexOf(t); if (i >= 0) this.trees.splice(i, 1); this.treesDirty = true; }
  /** What a tree is drawn with, for one in somebody's hand. */
  treeModel(species: number) { const m = new THREE.Mesh(this.treeGeos[species], this.treeMat); m.castShadow = true; return m; }
  /** A tree stands somewhere it did not before. */
  replant() { this.treesDirty = true; }
  /** One that is standing in nobody's hand any more topples over, about `axis`. */
  fall(mesh: THREE.Mesh, axis: THREE.Vector3) {
    if (axis.lengthSq() < 0.5) axis.set(1, 0, 0);
    this.falling.push({ mesh, axis: axis.clone(), t: 0, base: mesh.quaternion.clone() });
  }

  private hideTree(t: Tree) {
    t.alive = false;
    this.treesDirty = true;
  }

  /** Sorts the trees into near ones, drawn in full, and far ones, drawn simply. */
  private layoutTrees() {
    const { x, y: z } = this.treesAt, near = [0, 0, 0, 0], far = [0, 0], c = new THREE.Color();
    for (const t of this.trees) {
      if (!t.alive || (this.kept && !this.kept(t.x, t.z))) continue;
      if ((t.x - x) ** 2 + (t.z - z) ** 2 < NEAR_TREES * NEAR_TREES) this.treeMeshes[t.species].setMatrixAt(near[t.species]++, this.treeMatrix(t));
      else {
        const k = TREES[this.kinds[t.species]].far, i = far[k]++, s = t.height / FAR_HEIGHT[k];
        this.farTrees[k].setMatrixAt(i, this.m.compose(new THREE.Vector3(t.x, t.y, t.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot), new THREE.Vector3(s * (k ? 0.66 : 0.8), s, s * (k ? 0.66 : 0.8))));
        this.farTrees[k].setColorAt(i, c.set(TREES[this.kinds[t.species]].hue).offsetHSL((t.rot % 1) * 0.04 - 0.02, 0, 0));
      }
    }
    this.treeMeshes.forEach((m, i) => { m.count = near[i]; m.instanceMatrix.needsUpdate = true; });
    this.farTrees.forEach((m, i) => { m.count = far[i]; m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = true; });
    this.treesDirty = false;
  }

  /** Changes the weather, over a few seconds or at once. */
  setClimate(kind: Sky, now = false) {
    this.goal = airOf(kind);
    this.drift = kind === 'wind' ? 6 : kind === 'storm' ? 4 : 1;
    this.easing = now ? 99 : 6;
  }
  /** Lightning lights the clouds from inside for a moment. */
  flicker(k: number) { this.flash = Math.max(this.flash, k); }

  /** Moves every part of the light a step toward the weather there should be. */
  private climate(dt: number) {
    const g = this.goal, k = this.easing > 50 ? 1 : Math.min(1, dt * 0.9);
    if (this.easing > 0 || !this.now.size) {
      this.easing -= this.easing > 50 ? 99 : dt;
      for (const key of Object.keys(g) as (keyof Climate)[]) {
        const to = g[key], was = this.now.get(key);
        if (typeof to === 'number') this.now.set(key, was === undefined ? to : (was as number) + (to - (was as number)) * k);
        else if (was === undefined) this.now.set(key, new THREE.Color(to)); else (was as THREE.Color).lerp(this.tmpC.set(to), k);
      }
      const rise = this.num('rise');
      this.sunDir.set(-0.58, rise, 0.62).normalize();
      this.sun.target.position.y = 1; // so that the light is laid out again
      this.skyU.top.value.copy(this.col('top')); this.skyU.mid.value.copy(this.col('mid')); this.skyU.bottom.value.copy(this.col('bottom'));
      this.skyU.uCloud.value.copy(this.col('cloud')); this.skyU.uGlow.value.copy(this.col('glow')); this.skyU.uMoon.value = this.num('moon');
      this.sun.color.copy(this.col('sun'));
      this.hemi.color.copy(this.col('fill')); this.hemi.groundColor.copy(this.col('ground'));
      // clouds are lit by the sun, and by the whole of the sky from above and all round
      const top = Math.max(this.sun.color.r, this.sun.color.g, this.sun.color.b);
      this.skyU.uSunlit.value.copy(this.sun.color).multiplyScalar(1 / top).lerp(this.white, 0.4).multiply(this.col('cloud')).multiply(this.crisp);
      this.skyU.uSkylit.value.copy(this.col('mid')).lerp(this.col('bottom'), 0.45).multiply(this.tmpC.copy(this.col('cloud')).lerp(this.white, 0.35));
      const u = this.near.u;
      u.uLit.value.copy(this.skyU.uSunlit.value).multiplyScalar(0.98).add(this.tmpC.copy(this.skyU.uSkylit.value).multiplyScalar(0.4));
      u.uShade.value.copy(this.skyU.uSkylit.value).multiplyScalar(0.8);
      u.uAir.value.copy(this.col('bottom')); u.uSun.value.copy(this.sunDir);
      if (this.heavens) { this.heavens.cover = this.num('cover'); this.heavens.heavy = this.num('heavy'); }
      const fog = this.scene.fog as THREE.Fog;
      fog.near = this.num('near'); fog.far = this.num('far');
    }
  }
  private tmpC = new THREE.Color();
  private readonly white = new THREE.Color('#ffffff');
  /** (Bright things are warmed by the grade at the end; clouds should come out white all the same.) */
  private readonly crisp = new THREE.Color(0.94, 0.99, 1.13);
  /** Seconds since the sky was cut. It opens, stands open a while, and drifts shut. */
  private rent = 1e9;
  /** The near clouds go by. */
  private drifting(dt: number) {
    for (const c of this.clouds) {
      c.x += c.speed * this.drift * dt; if (c.x > 560) c.x -= 1120;
      if (c.cut) for (const o of c.puffs) { o.off.addScaledVector(o.vel, dt); o.vel.multiplyScalar(1 - Math.min(1, dt * 0.55)); }
    }
    this.near.u.uTime.value += dt; this.near.u.uFlash.value = this.flash;
    if (this.plain || (this.cloudT -= dt) > 0) return;
    // (only for whoever is up among them: from the ground, the great ones are the sky)
    const up = THREE.MathUtils.smoothstep(this.eye.y, 45, 100) * 0.8;
    this.cloudT = this.clouds.some((c) => c.cut) ? 0 : 0.12;
    const l = this.near.list, wet = this.num('heavy');
    l.length = 0;
    if (!up) { this.near.show(this.eye); return; }
    // (each fades out at the end of its way and in again at the beginning)
    for (const c of this.clouds) { const a = Math.min(1, (560 - Math.abs(c.x)) / 90) * up; for (const o of c.puffs) l.push({ x: c.x + o.x * c.size + o.off.x, y: c.y + o.y * c.size + o.off.y, z: c.z + o.z * c.size + o.off.z, r: o.r * c.size, h: o.h, seed: o.seed, dark: wet * 0.25, alpha: a }); }
    this.near.show(this.eye);
  }
  /** Where all this is seen from. */
  readonly eye = new THREE.Vector3();
  private tmpV = new THREE.Vector3();
  private col(k: keyof Climate) { return this.now.get(k) as THREE.Color; }
  private num(k: keyof Climate) { return this.now.get(k) as number; }

  /** Tint the whole sky and dim the sun (a meteor coming in, time stopping...). Pass 0 to clear. */
  setMood(color: THREE.ColorRepresentation, amount: number, light = 1, stars = 0) {
    if (amount > 0) this.moodColor.set(color);
    this.moodTarget = amount;
    this.moodLight = amount > 0 ? light : 1;
    this.starsTarget = amount > 0 ? stars : 0;
  }

  /** Cleave through the scenery. Returns what was hit, for effects. */
  cut(wedge: Wedge): { mountains: number; trees: THREE.Vector3[]; clouds: number } {
    const out = { mountains: 0, trees: [] as THREE.Vector3[], clouds: 0 };
    const slide = wedge.slideDir();
    const hits = (s: Sliceable) => Math.abs(wedge.plane.distanceToPoint(s.center)) < s.radius * 0.8 && wedge.contains(s.center, s.radius * 0.5);
    for (const mtn of this.mountains) {
      if (!hits(mtn)) continue;
      // a steep cut slides further; a level one just shears a little
      if (mtn.cut(wedge.plane, slide, mtn.radius * (0.2 + 0.25 * Math.abs(slide.y)))) out.mountains++;
    }
    for (const cl of this.clouds) {
      const c = this.tmpV.set(cl.x, cl.y, cl.z);
      if (Math.abs(wedge.plane.distanceToPoint(c)) > cl.size * 0.4 || !wedge.contains(c, cl.size * 0.3)) continue;
      // the two halves come apart, and go on coming apart for a while
      cl.cut = true; out.clouds++;
      for (const o of cl.puffs) { const side = wedge.plane.distanceToPoint(this.tmpV.set(cl.x + o.x * cl.size, cl.y + o.y * cl.size, cl.z + o.z * cl.size).add(o.off)) < 0 ? -1 : 1; o.vel.addScaledVector(wedge.normal, side * (13 + cl.size * 0.1)).addScaledVector(slide, side * 5); }
    }
    // and the open sky itself, if the blade went up into it
    const mid = wedge.a.clone().add(wedge.b).normalize();
    if (Math.max(mid.y, wedge.a.y, wedge.b.y) > 0.12) {
      this.skyU.uCut.value.set(wedge.normal.x, wedge.normal.y, wedge.normal.z, 0);
      this.skyU.uCutMid.value.set(mid.x, mid.y, mid.z, Math.min(0.85, mid.dot(wedge.a)));
      this.rent = 0; out.clouds += Math.round(1 + this.num('cover') * 4);
    }
    const p = new THREE.Vector3();
    for (const t of this.trees) {
      if (!t.alive) continue;
      p.set(t.x, t.y, t.z);
      const d = wedge.plane.distanceToPoint(p); // plane height relative to the tree's base
      if (d > -0.2 || d < -t.height * 0.9) continue; // the cut passes above the roots and below the top
      if (!wedge.contains(p.setY(t.y - d), 1)) continue;
      this.hideTree(t);
      const s = new Sliceable(this.scene, this.treeGeos[t.species], this.treeMat, this.treeMatrix(t), '#d8b27a', 'fall', { shadow: true });
      s.cut(wedge.plane, slide.y < -0.15 ? slide : new THREE.Vector3(slide.x, -0.2, slide.z).normalize(), 0.7 * t.scale);
      this.cutTrees.push({ tree: t, s });
      out.trees.push(new THREE.Vector3(t.x, t.y - d, t.z));
    }
    return out;
  }

  /** Takes away the trees and bushes along a line, before anyone looks. Returns the trees. */
  clearLine(ax: number, az: number, bx: number, bz: number, wide: number): Tree[] {
    const dx = bx - ax, dz = bz - az, len = dx * dx + dz * dz || 1;
    const hit = this.trees.filter((t) => { const k = THREE.MathUtils.clamp(((t.x - ax) * dx + (t.z - az) * dz) / len, 0, 1); return t.alive && Math.hypot(t.x - ax - dx * k, t.z - az - dz * k) < wide; });
    for (const t of hit) this.hideTree(t);
    for (let k = 0, n = Math.sqrt(len) / 2; k <= n; k++) for (const s of this.scatters.slice(0, 2)) s.clear(this.tmpV.set(ax + dx * k / n, 0, az + dz * k / n), 2.6);
    return hit;
  }

  /** An explosion: trees inside the radius are thrown down, bushes vanish. Returns the trees hit. */
  blast(center: THREE.Vector3, radius: number): Tree[] {
    const hit: Tree[] = [];
    for (const t of this.trees) {
      if (!t.alive) continue;
      const dx = t.x - center.x, dz = t.z - center.z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      this.hideTree(t);
      const mesh = new THREE.Mesh(this.treeGeos[t.species], this.treeMat);
      this.treeMatrix(t).decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.castShadow = true;
      this.scene.add(mesh);
      // fall away from the blast
      const axis = new THREE.Vector3(dz, 0, -dx).normalize();
      if (d < 0.01) axis.set(1, 0, 0);
      this.falling.push({ mesh, axis, t: 0, base: mesh.quaternion.clone() });
      hit.push(t);
    }
    for (const s of this.scatters) s.clear(center, radius * 0.8);
    return hit;
  }

  restore() {
    for (const m of this.mountains) if (m.isCut) m.reset();
    this.rent = 1e9;
    for (const c of this.clouds) if (c.cut) { c.cut = false; for (const o of c.puffs) { o.off.set(0, 0, 0); o.vel.set(0, 0, 0); } }
    for (const ct of this.cutTrees) ct.s.dispose();
    for (const f of this.falling) this.scene.remove(f.mesh);
    this.cutTrees.length = this.falling.length = 0;
    for (const t of this.trees) {
      if (t.alive) continue;
      t.alive = true;
      this.treesDirty = true;
    }
    for (const s of this.scatters) s.restore();
  }

  /**
   * Keeps the shadows centred on the player (in coarse steps, so they don't shimmer).
   * Returns true when the shadow map needs redrawing.
   */
  follow(x: number, z: number, y = 0): boolean {
    // the ring of detail moves with the player too, in steps
    const moved = Math.hypot(x - this.treesAt.x, z - this.treesAt.y) > 5;
    if (moved) { this.treesAt.set(x, z); for (const s of this.scatters) s.show(x, z); }
    if (moved || this.treesDirty) this.layoutTrees();
    const tx = Math.round(x / 6) * 6, tz = Math.round(z / 6) * 6;
    const t = this.sun.target.position;
    if (t.x === tx && t.z === tz && t.y === y) return false;
    t.set(tx, y, tz);
    this.sun.position.copy(this.sunDir).multiplyScalar(120).add(t);
    this.sun.target.updateMatrixWorld();
    return true;
  }

  /** True while trees are toppling or scenery is sliding (the shadows need to keep up). */
  get animating() { return this.falling.length > 0 || this.cutTrees.some((c) => c.s.moving) || this.rumbling; }

  /** How strongly beams of light show in the air, and their colour. */
  beamK = 0;
  get sunColor() { return this.sun.color; }

  /** True while something big is sliding (for a rumble). */
  get rumbling() { return this.mountains.some((m) => m.moving); }

  update(dt: number) {
    // mood eases in and out
    this.mood += (this.moodTarget - this.mood) * Math.min(1, dt * 3.5);
    this.skyU.mood.value = this.mood;
    this.skyU.moodColor.value.copy(this.moodColor);
    const fog = this.scene.fog as THREE.Fog;
    this.climate(dt);
    this.flash = Math.max(0, this.flash - dt * 2.6);
    this.skyU.uFlash.value = this.flash;
    fog.color.copy(this.col('fog')).lerp(this.moodColor, this.mood * 0.85);
    if (this.plain) { fog.near = 1e6; fog.far = 2e6; }
    const dim = 1 + (this.moodLight - 1) * this.mood;
    this.sun.intensity = this.num('sunK') * dim;
    this.hemi.intensity = 1.1 * this.num('fillK') * (0.4 + 0.6 * dim) * (1 + this.flash * 0.8);
    if (this.under) {
      // (the sun is only turned down: taking it away would have every material made anew)
      this.sun.intensity = 0; this.hemi.intensity = 0.3; this.hemi.color.set('#6d7fb8'); this.hemi.groundColor.set('#3a3440');
      fog.color.set('#07090f'); fog.near = 14; fog.far = 120; (this.scene.background as THREE.Color | null)?.set('#05060a');
      this.scene.background ??= new THREE.Color('#05060a');
      this.beamK = 0; setAir(this.sun.color, 0, this.hemi.groundColor, this.col('glow'), this.sunDir, 0, this.hemi.color, 0.35);
      this.daylight = paintLight.value = 0.16; this.skyColor.set('#1a2030');
      this.skyU.uTime.value += dt;
      return;
    }
    const bright = Math.min(1, 0.55 * this.num('sunK') / 3.3 + 0.45 * this.num('fillK') / 1.2);
    this.beamK = Math.min(1, this.sun.intensity / 3) * (1 - 0.7 * this.num('moon'));
    setAir(this.sun.color, this.sun.intensity, this.hemi.groundColor, this.col('glow'), this.sunDir, this.plain ? 0 : 1, this.hemi.color, this.hemi.intensity);
    this.daylight = (0.35 + 0.65 * Math.min(1.2, dim)) * bright;
    paintLight.value = this.daylight;
    this.skyColor.copy(this.col('mid')).lerp(this.tmpC.set('#ffffff'), 0.3 * bright).lerp(this.moodColor, this.mood * 0.8);
    this.skyU.uStars.value += (Math.max(this.starsTarget, this.num('stars')) - this.skyU.uStars.value) * Math.min(1, dt * 2.5);
    this.skyU.uTime.value += dt;
    this.uSway.value += dt;

    for (const m of this.mountains) m.update(dt);
    if (!this.plain && !this.under) this.heavens?.update(dt, this.sunDir, 0.6 + this.drift * 0.4);
    this.rent += dt;
    this.skyU.uCut.value.w = 0.11 * (1 - Math.exp(-this.rent * 1.3)) * (1 - THREE.MathUtils.smoothstep(this.rent, 25, 45));
    this.drifting(dt);
    for (const ct of this.cutTrees) ct.s.update(dt);
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      f.t += dt;
      // topple over (accelerating), lie there, then sink away
      const ang = Math.min(1.5, 1.6 * f.t * f.t + 0.3 * f.t);
      f.mesh.quaternion.copy(f.base).premultiply(new THREE.Quaternion().setFromAxisAngle(f.axis, ang));
      if (f.t > 5) f.mesh.position.y -= dt * 0.6;
      if (f.t > 8) { this.scene.remove(f.mesh); this.falling.splice(i, 1); }
    }
  }
}
