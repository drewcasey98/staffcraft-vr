import * as THREE from 'three';
import { SHINE, TILE, skins } from './atlas';
import { airy } from './light';
import { land } from './realm';

/**
 * The land: a deformable grid in the middle (craters, trenches, raised stone),
 * rolling meadow around the flat village, a river and a lake cut into it, and
 * the far hills beyond. The grass and the water read the same height and
 * "ground state" textures, so anything that changes the land changes them too.
 */

export const PLAY_RADIUS = 104; // how far the player can walk from the village centre
/** Where the water table lies. Anything dug deeper than this fills with water. */
export const WATER_Y = -1.0;
/** When only a disc of the land is wanted (the tabletop): x, z, radius, and 1 when that is so. */
export const KEEP = { value: new THREE.Vector4(0, 0, 0, 0) };
/** GLSL: true where the land has been left out. */
export const LEFT_OUT = (xz: string) => `(uKeep.w > 0.5 && distance(${xz}, uKeep.xy) > uKeep.z)`;
export const GRID = 320; // cells per side of the deformable area
export const SIZE = 272; // metres per side
const N1 = GRID + 1;
const HALF = SIZE / 2;
const CELL = SIZE / GRID;
const FLOOR = -7; // the deepest the ground can be dug
const STATE = 512; // ground-state texels per side
const TILES = 8; // the land is drawn and collided with in 8 x 8 square tiles
const TN = GRID / TILES, TN1 = TN + 1;

export interface Road { ax: number; az: number; bx: number; bz: number; w: number }
export interface Plaza { x: number; z: number; r: number }
export interface Keepout { x: number; z: number; radius: number }

/** The river rises in the north-west, runs between the old town and the west bank, and ends in the lake. */
const RIVER_PTS: [number, number][] = [[-62, -116], [-58, -98], [-51, -76], [-45.5, -54], [-42, -36], [-40, -16], [-41.5, 3], [-39.5, 20], [-38.5, 36], [-39, 54]];
const RIVER_HALF = 2.3;
export const LAKE = { x: -39, z: 67, rx: 19, rz: 14 };
export const SPRING = { x: -62, z: -117, r: 5.5 };

/** Level ground to build on, as [x0, x1, z0, z1]. Between these the meadow rolls. */
const FLATS: [number, number, number, number][] = [
  [-27.5, 27.5, -35.5, 32.5], // the old town
  [-16, 22, 30, 98], // the south road
  [26, 92, -31, 32], // the guild quarter
  [-25, 25, -98, -34], // the castle and its green
  [30, 82, -80, -28], // the arena and the aqueduct
  [30, 41, -104, -60],
  [38, 86, 30, 80], // the farms
  [-92, -46, -34, 36], // the west bank
  [-84, -62, 34, 66], // the observatory
  [-44, -14, 80, 93], // the lighthouse shore
  [-94, -68, -74, -50], // the standing stones
];

/** Height of the far hills (visual only), zero around the village. */
export function valleyHills(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r < 192) return 0;
  const t = Math.min(1, (r - 192) / 220);
  const n = Math.sin(x * 0.021) * Math.cos(z * 0.017) * 10 + Math.sin(x * 0.007 + z * 0.011) * 16 + Math.sin(x * 0.05 + 2) * Math.sin(z * 0.043) * 4;
  return t * t * (26 + n) * 1.5;
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
const smooth = THREE.MathUtils.smoothstep;

/** The river as a smooth run of short segments. */
const RIVER: [number, number][] = (() => {
  const curve = new THREE.CatmullRomCurve3(RIVER_PTS.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  return curve.getPoints(48).map((p) => [p.x, p.z] as [number, number]);
})();

/** The river's segments by 16 m square, so finding the shore does not mean measuring all of them. */
const REACH = 16;
const NEAR_RIVER = (() => {
  const map = new Map<number, number[]>();
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [ax, az] = RIVER[i], [bx, bz] = RIVER[i + 1];
    for (let cx = Math.floor((Math.min(ax, bx) - REACH) / REACH); cx <= Math.floor((Math.max(ax, bx) + REACH) / REACH); cx++)
      for (let cz = Math.floor((Math.min(az, bz) - REACH) / REACH); cz <= Math.floor((Math.max(az, bz) + REACH) / REACH); cz++) {
        const k = (cx + 64) * 128 + cz + 64;
        const list = map.get(k);
        if (list) list.push(i); else map.set(k, [i]);
      }
  }
  return map;
})();

/** Signed distance to the nominal water's edge: negative in the river or the lake. Only exact near the water. */
export function valleyShore(x: number, z: number): number {
  let d = REACH;
  const near = NEAR_RIVER.get((Math.floor(x / REACH) + 64) * 128 + Math.floor(z / REACH) + 64);
  if (near) for (const i of near) d = Math.min(d, distToSegment(x, z, RIVER[i][0], RIVER[i][1], RIVER[i + 1][0], RIVER[i + 1][1]));
  d -= RIVER_HALF + 0.5 * Math.sin(x * 0.4 + z * 0.3);
  const a = Math.atan2(z - LAKE.z, x - LAKE.x);
  const lake = (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) - 1 - 0.07 * Math.sin(a * 3 + 1) - 0.04 * Math.sin(a * 7)) * LAKE.rz;
  const spring = Math.hypot(x - SPRING.x, z - SPRING.z) - SPRING.r;
  return Math.min(d, lake, spring);
}

/** 0 on the level ground the town stands on, rising to 1 out in the meadow. */
function meadow(x: number, z: number): number {
  let d = 99;
  for (const [x0, x1, z0, z1] of FLATS) {
    const qx = Math.max(x0 - x, x - x1), qz = Math.max(z0 - z, z - z1);
    d = Math.min(d, Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0));
    if (d <= 0) return 0;
  }
  return smooth(d, 0.5, 10);
}

/** The shape of the land before anything has been done to it. */
export function valleyShape(x: number, z: number): number {
  const m = meadow(x, z);
  const n = 0.9 * Math.sin(x * 0.09 + 1.3) * Math.cos(z * 0.075) + 0.5 * Math.sin(x * 0.19 - z * 0.13 + 2.0) + 0.3 * Math.sin(z * 0.31 + x * 0.05);
  let h = m * (0.55 + n) * 0.95;
  h *= 1 - smooth(Math.max(Math.abs(x), Math.abs(z)), HALF - 14, HALF - 2);
  const s = valleyShore(x, z);
  // the meadow dips toward the water, then the bank drops into the channel
  h = THREE.MathUtils.lerp(h, Math.min(h, -0.3), (1 - smooth(s, 3, 9)) * Math.min(1, m * 3 + (s < 2.5 ? 1 : 0)));
  const c = 1 - smooth(s, -1.7, 1.5);
  h = THREE.MathUtils.lerp(h, WATER_Y - 1.5, c * c * (3 - 2 * c));
  return h;
}

/** On the map being played: the land before anything has been done to it, the way to the water's edge, and the hills beyond. */
export const shoreDistance = (x: number, z: number) => land.now.shore(x, z);
export const hillHeight = (x: number, z: number) => land.now.hill(x, z);
/** Lower than this there is no ground at all, only air. */
const NOTHING = -20;

/**
 * The plan of the city's streets: avenues along both axes that stop at the park
 * in the middle, and cross streets at 33 and 76 m. city.ts builds along the same lines.
 */
export const GRIDLINES = { avenue: 7, park: 27.5, walk: 4, streets: [[33, 5.5], [76, 5]] as [number, number][] };
const WAYS = /* glsl */ `
        float lineOf(float x, float w) { float f = fwidth(x) * 0.7 + 0.004; return 1.0 - smoothstep(w - f, w + f, abs(x)); }
        float fill(float x) { float f = fwidth(x) * 0.7 + 0.004; return smoothstep(-f, f, x); }
        // how far into the nearest street this is (negative inside), how far from the middle of it, and half its width
        vec3 way(float a, float s, float along) {
          vec3 o = vec3(99.0, 99.0, 1.0);
          if (along > 27.5) o = vec3(abs(s) - 7.0, s, 7.0);
          float d = abs(a - 33.0) - 5.5; if (d < o.x) o = vec3(d, a - 33.0, 5.5);
          d = abs(a - 76.0) - 5.0; if (d < o.x) o = vec3(d, a - 76.0, 5.0);
          float q = a - 119.0; q -= 43.0 * floor(q / 43.0 + 0.5); d = abs(q) - 5.0; if (a > 97.0 && d < o.x) o = vec3(d, q, 5.0); // and so on, out of reach
          return o;
        }`;
const STREETS = () => /* glsl */ `${WAYS}
        void streets(vec2 p, vec2 det, float broad, float close, inout vec3 alb) {
          vec2 a = abs(p);
          vec3 n = way(a.x, p.x, a.y), e = way(a.y, p.y, a.x);
          float d = min(n.x, e.x), park = 1.0 - fill(max(a.x, a.y) - 24.4);
          bool ns = n.x < e.x;
          vec3 w = ns ? n : e; float along = ns ? p.y : p.x, other = ns ? e.x : n.x; // 'other': how far the next crossing is
          float road = 1.0 - fill(d), crossing = 1.0 - fill(max(n.x, e.x));
          // the stones of the pavement, and the asphalt with its patches, tracks and manholes
          vec3 at = vec3(p / 1.8, road > 0.5 ? ${TILE.asphalt}.0 : ${TILE.paving}.0);
          vec4 cut = texture(uRelief, at); vec3 skin = texture(uAtlas, at).rgb;
          float fine = 1.0 - smoothstep(20.0, 60.0, length(vViewPosition));
          vec2 cell = floor(p / vec2(6.3, 9.1)); float h = fract(sin(dot(cell, vec2(12.9, 78.2))) * 437.5);
          vec3 tar = mix(vec3(0.062, 0.064, 0.068), skin, 0.55 * fine + 0.2) * (0.72 + 0.55 * broad) * (h > 0.86 ? 0.74 : 1.0);
          tar *= 1.0 - 0.2 * (lineOf(abs(abs(w.y) - w.z * 0.52) - 0.85, 0.28)) * (0.4 + det.g); // where the wheels go
          vec3 paint = vec3(0.62, 0.61, 0.57) * (0.62 + 0.5 * det.r), yellow = vec3(0.68, 0.42, 0.06) * (0.65 + 0.5 * det.r);
          float free = fill(other - 5.4), chip = smoothstep(0.12, 0.3, det.g + 0.1);
          tar = mix(tar, yellow, (lineOf(abs(w.y) - 0.16, 0.06)) * free * chip * 0.9);
          if (w.z > 6.0) tar = mix(tar, paint, lineOf(abs(w.y) - 3.5, 0.07) * step(0.55, fract(along / 6.0)) * free * chip * 0.9);
          tar = mix(tar, paint, lineOf(abs(w.y) - w.z + 0.32, 0.06) * free * chip * 0.8);
          // zebra crossings, and the line to stop at
          float zebra = fill(other - 0.8) * (1.0 - fill(other - 3.8)) * (1.0 - fill(abs(w.y) - w.z + 0.5));
          tar = mix(tar, paint, zebra * lineOf(fract(w.y / 1.1) - 0.5, 0.27) * chip * 0.95);
          tar = mix(tar, paint, lineOf(other - 4.8, 0.2) * step(0.0, w.y * (ns ? p.y : -p.x)) * (1.0 - fill(abs(w.y) - w.z + 0.4)) * chip * 0.95);
          vec2 hole = (fract(p / 23.0 + 0.37) - 0.5) * 23.0; float lid = length(hole);
          tar = mix(tar, vec3(0.05, 0.045, 0.04) * (0.7 + 0.8 * step(0.5, fract(lid * 9.0))), 1.0 - fill(lid - 0.42)); tar *= 1.0 - 0.5 * lineOf(lid - 0.46, 0.04);
          vec3 stone = mix(vec3(0.33, 0.32, 0.3), skin * 1.05, 0.75 * fine + 0.2) * (0.78 + 0.42 * broad);
          // the kerb: a pale stone, with the gutter dark beneath it
          stone = mix(stone, vec3(0.42, 0.41, 0.39) * (0.85 + 0.3 * det.r) * (1.0 - 0.4 * lineOf(fract(along / 1.6) - 0.5, 0.008)), 1.0 - fill(d - 0.24));
          stone *= 1.0 - 0.35 * lineOf(d - 0.26, 0.02);
          tar *= 1.0 - 0.45 * smoothstep(-0.5, -0.02, d);
          vec3 all = mix(stone, tar, road);
          alb = mix(all, alb, park);
          if (park < 0.5) { carved = (cut.rg - 0.502) * 4.0 * close; gloss = cut.a * mix(0.8, 1.15, road); }
        }`;

export class Terrain {
  /** Ground heights, row by row along z. */
  readonly heights = new Float32Array(N1 * N1);
  /** The untouched land, to dig against and to restore. */
  readonly base = new Float32Array(N1 * N1);
  /** Called whenever the ground changes shape, so physics can rebuild the collider of that tile. */
  onChange: (tile: number, physHeights: Float32Array, cells: number, size: number, x: number, z: number) => void = () => {};
  /** Shared with the grass and the water. */
  readonly heightTex: THREE.DataTexture;
  readonly stateTex: THREE.DataTexture;
  readonly detailTex: THREE.Texture;
  readonly uTime = { value: 0 };
  readonly uWater = { value: WATER_Y };
  readonly ripples = [new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0)];

  /** The land in tiles: only those in view are drawn, and only those that changed are rebuilt. */
  private tiles: { pos: THREE.BufferAttribute; nor: THREE.BufferAttribute; dig: THREE.BufferAttribute; ix: number; iz: number; mesh: THREE.Mesh; fine: THREE.BufferGeometry; coarse: THREE.BufferGeometry; cx: number; cz: number; empty: boolean }[] = [];
  private half: Uint16Array;
  /** Ground state: R scorched, G frozen, B grass cover, A soaked. */
  private state = new Uint8Array(STATE * STATE * 4);
  private state0: Uint8Array;
  private nextRipple = 0;
  private shapeDirty = false;
  private stateDirty = false;
  private stateBox = { i0: STATE, i1: -1, j0: STATE, j1: -1 };
  private dirty = { x0: N1, x1: -1, z0: N1, z1: -1 };

  private roads: Road[] = [];
  private plazas: Plaza[] = [];
  private keepouts: Keepout[] = [];
  private mat: THREE.MeshLambertMaterial;
  private uEdge = { value: new THREE.Vector3() };
  private uRock = { value: new THREE.Vector4(0, 0, 0, 0) };
  private uUnder = { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] };
  /** How brightly the ground glows near the liquid, and how far over an edge the ground still reaches. */
  /** The paved squares: where, and how far they reach. */
  private uPlaza = { value: Array.from({ length: 6 }, () => new THREE.Vector3(0, 0, -9)) };
  private uSnow = { value: 0 };
  /** 1 where there are streets: they are drawn by the shader (see STREETS), so that every line on them is sharp. */
  private uCity = { value: 0 };
  private uHeat = { value: new THREE.Vector2(0, 9) };

  constructor(scene: THREE.Scene, keepouts: Keepout[]) {
    // --- the deformable centre

    this.half = new Uint16Array(N1 * N1);
    this.heightTex = new THREE.DataTexture(this.half, N1, N1, THREE.RedFormat, THREE.HalfFloatType);
    this.heightTex.minFilter = this.heightTex.magFilter = THREE.LinearFilter;
    this.state0 = this.state.slice();
    this.stateTex = new THREE.DataTexture(this.state, STATE, STATE, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.stateTex.minFilter = this.stateTex.magFilter = THREE.LinearFilter;
    // until a texture has gone up whole it can't be patched
    for (const t of [this.heightTex, this.stateTex]) { t.userData.whole = true; t.onUpdate = () => { t.userData.whole = false; }; }

    this.detailTex = detailTexture();

    const mat = this.mat = new THREE.MeshLambertMaterial({ map: new THREE.Texture() });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uState = { value: this.stateTex };
      shader.uniforms.uDetail = { value: this.detailTex };
      shader.uniforms.uWater = this.uWater; shader.uniforms.uTime = this.uTime;
      Object.assign(shader.uniforms, { uKeep: KEEP, uEdge: this.uEdge, uRock: this.uRock, uUnder: this.uUnder, uHeat: this.uHeat, uAtlas: skins.uAtlas, uRelief: skins.uRelief, uWet: skins.uWet, uFine: skins.uFine, uPlaza: this.uPlaza, uSnow: this.uSnow, uCity: this.uCity });
      shader.vertexShader = 'attribute float aDig;\nvarying vec3 vGround;\nvarying float vDig;\nvarying float vLevel;\nvarying float vOver;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vGround = position; vDig = aDig; vLevel = normal.y; vOver = position.y < -50.0 ? 1.0 : 0.0;');
      shader.fragmentShader = `
        #define GLOSSY
        precision highp sampler2DArray; uniform sampler2DArray uAtlas; uniform sampler2DArray uRelief; uniform float uWet; uniform float uFine; uniform vec3 uPlaza[6]; uniform float uSnow; uniform float uCity;
        float gloss = 0.0; vec2 carved = vec2(0.0);
        uniform sampler2D uState; uniform sampler2D uDetail; uniform float uWater; uniform vec4 uKeep;
        uniform vec3 uEdge; uniform vec4 uRock; uniform vec3 uUnder[4]; uniform vec2 uHeat; uniform float uTime;
        varying vec3 vGround; varying float vDig; varying float vLevel; varying float vOver;
      ` + shader.fragmentShader.replace('void main() {', `${STREETS()}
void main() {`).replace('#include <map_fragment>', /* glsl */ `
        if ${LEFT_OUT('vGround.xz')} discard;
        // past the edge of an island there is only a lip of turf hanging over
        if (vOver > uHeat.y) discard;
        vec2 gUv = vGround.xz / ${SIZE.toFixed(1)} + 0.5;
        vec3 alb = texture2D(map, gUv).rgb;
        vec2 det = texture2D(uDetail, vGround.xz * 0.31).rg;
        float broad = texture2D(uDetail, vGround.xz * 0.037).g;
        alb *= 0.7 + det.r * 0.6;
        // toward the edge of the map the painted ground gives way to plain meadow
        float edge = smoothstep(${(HALF - 16).toFixed(1)}, ${(HALF - 2).toFixed(1)}, max(abs(vGround.x), abs(vGround.z)));
        alb = mix(alb, uEdge * (0.7 + det.r * 0.6), edge);
        // near the feet the ground is carved: cobbles in the squares, pebbles trodden into the earth, ripples in the snow
        float close = (1.0 - smoothstep(9.0, 26.0, length(vViewPosition))), paved = 0.0;
        for (int i = 0; i < 6; i++) paved = max(paved, (1.0 - smoothstep(-0.25, 0.35, distance(vGround.xz, uPlaza[i].xy) - uPlaza[i].z + (det.g - 0.5) * 0.9)));
        vec3 bed = vec3(vGround.xz / (paved > 0.5 ? 2.3 : uSnow > 0.5 ? 3.4 : 2.6), paved > 0.5 ? ${TILE.cobble}.0 : uSnow > 0.5 ? ${TILE.snow}.0 : ${TILE.soil}.0);
        // the cobbles really do stand up out of their joints
        vec3 eye = normalize(vViewPosition) * mat3(viewMatrix);
        if (uFine > 0.5) bed.xy -= eye.xz / max(eye.y, 0.35) * (1.0 - smoothstep(3.0, 8.0, length(vViewPosition))) * 0.02 * paved * (1.0 - textureLod(uRelief, bed, 0.0).b);
        vec4 bedCut = texture(uRelief, bed);
        vec3 bedCol = texture(uAtlas, bed).rgb;
        alb = mix(alb * mix(1.0, dot(bedCol, vec3(0.7)) * (uSnow > 0.5 ? 0.64 : 1.4), close * (paved > 0.5 ? 0.0 : 0.85)), bedCol * (0.95 + 0.5 * broad), paved);
        carved = (bedCut.rg - 0.502) * 4.0 * mix(close, 1.0, paved);
        gloss = bedCut.a * mix(0.8, 1.0, paved);
        if (uCity > 0.5) streets(vGround.xz, det, broad, close, alb);
        // too steep for anything to lie on: bare rock, in layers
        float cliff = uRock.w * (1.0 - smoothstep(0.68, 0.84, vLevel + (det.r - 0.5) * 0.16));
        alb = mix(alb, uRock.rgb * (0.66 + det.r * 0.35 + det.g * 0.2 + 0.13 * sin(vGround.y * 1.9 + broad * 4.0 + det.g * 2.0)), cliff);
        // where the ground has been dug or raised, the layers under the turf show
        float d = abs(vDig) + (det.r - 0.5) * 0.3;
        float band = 0.82 + 0.18 * sin(vGround.y * 11.0 + broad * 9.0);
        vec3 under = mix(uUnder[0], uUnder[1], smoothstep(0.45, 1.1, d));
        under = mix(under, uUnder[2] * band, smoothstep(1.3, 2.3, d));
        under = mix(under, uUnder[3] * band, smoothstep(3.2, 4.6, d));
        alb = mix(alb, under * (0.75 + det.r * 0.5), smoothstep(0.1, 0.34, d));
        vec4 st = texture2D(uState, gUv);
        // among the blades the ground lies in their shade
        alb *= mix(vec3(1.0), vec3(0.56, 0.66, 0.6), st.b * close * (1.0 - paved) * (1.0 - edge));
        alb = mix(alb, vec3(0.022, 0.018, 0.015) + det.g * 0.03, clamp(st.r * 1.15, 0.0, 0.95));
        alb = mix(alb, vec3(0.8, 0.9, 1.0) * (0.8 + det.g * 0.3), clamp(st.g * 1.1, 0.0, 0.92));
        // clear ice where it lies thick and flat: blue in the depths, with white cracks running through it
        float sheet = uRock.w * smoothstep(0.8, 0.96, st.g) * smoothstep(0.97, 0.995, vLevel);
        float crack = (1.0 - smoothstep(0.0, 0.035, abs(texture2D(uDetail, vGround.xz * 0.043).g - 0.5))) + 0.6 * (1.0 - smoothstep(0.0, 0.03, abs(texture2D(uDetail, vGround.xz * 0.11 + 0.3).g - 0.52)));
        alb = mix(alb, mix(vec3(0.16, 0.42, 0.6), vec3(0.42, 0.72, 0.86), broad) + vec3(0.6) * min(1.0, crack), sheet * 0.9);
        // wet and dark at the waterline and below it
        alb *= mix(0.5, 1.0, smoothstep(uWater - 0.15, uWater + 0.3, vGround.y)) * (1.0 - st.a * 0.35);
        float damp = max(uWet, max(st.a * 0.8, smoothstep(uWater + 0.35, uWater + 0.02, vGround.y) * step(uHeat.x, 0.5) * step(uHeat.y, 5.0 + 9.0)));
        gloss = mix(gloss, 0.7, damp * (0.5 + 0.5 * (1.0 - smoothstep(0.4, 0.62, bedCut.b + (broad - 0.5) * 0.7))));
        gloss = mix(gloss, 0.82, sheet);
        alb *= 1.0 - 0.28 * uWet;
        carved *= 1.0 - 0.8 * max(sheet, damp * (1.0 - smoothstep(0.35, 0.55, bedCut.b)));
        diffuseColor.rgb *= alb;`).replace('#include <normal_fragment_maps>', /* glsl */ `
        normal = normalize(normal - mat3(viewMatrix) * vec3(carved.x, 0.0, carved.y));`).replace('#include <lights_fragment_end>', SHINE).replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        // rock beside lava, and the rock under a hot mountain, glows through its cracks
        if (uHeat.x > 0.0) {
          float seam = (1.0 - smoothstep(0.0, 0.09, abs(texture2D(uDetail, vGround.xz * 0.07).g - 0.5))) + 0.7 * (1.0 - smoothstep(0.0, 0.07, abs(texture2D(uDetail, vGround.xz * 0.19 + 0.4).g - 0.5)));
          float low = smoothstep(uWater + 1.0, uWater + 0.05, vGround.y), dug = smoothstep(0.25, 1.2, abs(vDig));
          float hot = uHeat.x * max(low * (0.35 + seam), dug * seam) * (0.85 + 0.15 * sin(uTime * 1.7 + vGround.x * 0.4));
          totalEmissiveRadiance += vec3(1.0, 0.24, 0.03) * hot * (1.0 - texture2D(uState, gUv).g);
        }`);
    };
    airy(mat, 'ground');
    const index: number[] = [];
    for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) { const a = j * TN1 + i, b = a + TN1; index.push(a, b, a + 1, b, b + 1, a + 1); }
    // from afar a tile is drawn with a sixth of the triangles; its rim keeps every vertex, so neighbours always meet
    const rough: number[] = [], S = 4;
    for (let j = 0; j < TN; j += S) for (let i = 0; i < TN; i += S) {
      const at = (x: number, z: number) => (j + z) * TN1 + i + x, rim: number[] = [];
      for (let k = 0; k < S; k++) if (k === 0 || i === 0) rim.push(at(0, k));
      for (let k = 0; k < S; k++) if (k === 0 || j + S === TN) rim.push(at(k, S));
      for (let k = S; k > 0; k--) if (k === S || i + S === TN) rim.push(at(S, k));
      for (let k = S; k > 0; k--) if (k === S || j === 0) rim.push(at(k, 0));
      for (let k = 0; k < rim.length; k++) rough.push(at(S / 2, S / 2), rim[k], rim[(k + 1) % rim.length]);
    }
    const sparse = new THREE.Uint16BufferAttribute(rough, 1);
    const shared = new THREE.Uint16BufferAttribute(index, 1), uv = new THREE.Float32BufferAttribute(new Float32Array(TN1 * TN1 * 2), 2);
    for (let tz = 0; tz < TILES; tz++) for (let tx = 0; tx < TILES; tx++) {
      const geo = new THREE.BufferGeometry(), n = TN1 * TN1;
      const pos = new THREE.BufferAttribute(new Float32Array(n * 3), 3), nor = new THREE.BufferAttribute(new Float32Array(n * 3), 3), dig = new THREE.BufferAttribute(new Float32Array(n), 1);
      geo.setIndex(shared);
      geo.setAttribute('position', pos); geo.setAttribute('normal', nor); geo.setAttribute('uv', uv); geo.setAttribute('aDig', dig);
      const w = TN * CELL, cx = (tx + 0.5) * w - HALF, cz = (tz + 0.5) * w - HALF;
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 2, cz), w * 0.71 + 6); // room for pillars and pits
      const coarse = new THREE.BufferGeometry();
      for (const k of ['position', 'normal', 'uv', 'aDig']) coarse.setAttribute(k, geo.attributes[k]);
      coarse.setIndex(sparse);
      coarse.boundingSphere = geo.boundingSphere;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      this.tiles.push({ pos, nor, dig, ix: tx * TN, iz: tz * TN, mesh, fine: geo, coarse, cx, cz, empty: false });
    }

    // --- hills out to the mountains
    const far = new THREE.PlaneGeometry(1800, 1800, 120, 120).rotateX(-Math.PI / 2);
    far.setAttribute('color', new THREE.BufferAttribute(new Float32Array(far.attributes.position.count * 3), 3));
    const farMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    farMat.onBeforeCompile = (shader) => {
      shader.uniforms.uDetail = { value: this.detailTex }; shader.uniforms.uCity = this.uCity;
      shader.vertexShader = 'varying vec3 vGround;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vGround = position;');
      shader.fragmentShader = `uniform sampler2D uDetail; uniform float uCity;\nvarying vec3 vGround;\n${WAYS}\n` + shader.fragmentShader.replace('#include <map_fragment>',
        `vec2 fd = texture2D(uDetail, vGround.xz * 0.31).rg; float fb = texture2D(uDetail, vGround.xz * 0.011).g; diffuseColor.rgb *= (0.7 + fd.r * 0.6) * (0.82 + fb * 0.36);
        if (uCity > 0.5) {
          vec2 a = abs(vGround.xz); vec3 n = way(a.x, vGround.x, a.y), e = way(a.y, vGround.z, a.x), w = n.x < e.x ? n : e; float road = 1.0 - fill(min(n.x, e.x));
          diffuseColor.rgb = mix(vec3(0.27, 0.265, 0.25), mix(vec3(0.075), vec3(0.6, 0.42, 0.08), lineOf(abs(w.y) - 0.16, 0.06) * fill(max(n.x, e.x) - 5.4)), road) * (0.75 + fd.r * 0.5);
        }`);
    };
    this.hills = new THREE.Mesh(far, airy(farMat, 'hills'));
    scene.add(this.hills);
    this.lay(keepouts);
  }
  private hills: THREE.Mesh;
  /** Is there anything to be seen beyond the map? Not on a table. */
  get vast() { return this.hills.visible; }

  /** Lays out the land of the map being played, with these places kept clear of anything that grows. */
  lay(keepouts: Keepout[]) {
    const { roads, plazas, paint, shape, isles, liquid } = land.now;
    this.roads = roads; this.plazas = plazas; this.keepouts = keepouts;
    for (let iz = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++) this.base[iz * N1 + ix] = shape(ix * CELL - HALF, iz * CELL - HALF);
    this.heights.set(this.base);
    this.writeHeightTex();
    this.heightTex.userData.whole = true;
    // whatever small patches of the last map were still on their way up are no use now
    this.heightTex.clearUpdateRanges(); this.stateTex.clearUpdateRanges();
    this.uWater.value = WATER_Y;
    this.pave.fill(0);
    this.state.fill(0);
    this.initState();
    this.state0.set(this.state);
    this.stateTex.userData.whole = true;
    this.stateTex.needsUpdate = true;
    this.mat.map?.dispose();
    this.mat.map = this.paintGround();
    this.uEdge.value.set(...paint.edge);
    this.uRock.value.set(...paint.rock, paint.steep);
    paint.under.forEach((u, i) => this.uUnder.value[i].set(...u));
    this.uHeat.value.set(liquid === 'lava' ? 1 : 0, isles ? 0.02 : 9);
    this.uSnow.value = land.now.snow ? 1 : 0; this.uCity.value = land.now.city ? 1 : 0;
    this.uPlaza.value.forEach((v, i) => { const p = plazas[i]; if (p) v.set(p.x, p.z, p.r); else v.set(0, 0, -9); });
    for (const t of this.tiles) {
      this.shapeTile(t);
      // the box a tile is looked for in reaches from its lowest ground to its highest, with room for pillars and pits
      let lo = Infinity, hi = -Infinity;
      for (let j = 0; j < TN1; j++) for (let i = 0; i < TN1; i++) { const h = this.base[(t.iz + j) * N1 + t.ix + i]; if (h > NOTHING) { lo = Math.min(lo, h); hi = Math.max(hi, h); } }
      t.empty = hi === -Infinity;
      t.mesh.visible = !t.empty;
      if (!t.empty) { t.fine.boundingSphere!.center.y = (lo + hi) / 2; t.fine.boundingSphere!.radius = Math.hypot(TN * CELL * 0.71, (hi - lo) / 2 + 6); }
    }
    this.paintHills(paint.hills);
    this.hills.visible = !isles;
    this.dirty.x0 = this.dirty.z0 = N1; this.dirty.x1 = this.dirty.z1 = -1;
    this.shapeDirty = false;
  }

  private paintHills([a, b, d, e]: [string, string, string, string]) {
    const fp = this.hills.geometry.attributes.position as THREE.BufferAttribute, fc = this.hills.geometry.attributes.color as THREE.BufferAttribute;
    const c = new THREE.Color(), near = new THREE.Color(a), mid = new THREE.Color(b), deep = new THREE.Color(d), high = new THREE.Color(e), t = new THREE.Color();
    for (let i = 0; i < fp.count; i++) {
      const x = fp.getX(i), z = fp.getZ(i);
      const h = hillHeight(x, z);
      // sink the middle well below the deformable centre so craters never hit it
      fp.setY(i, Math.max(Math.abs(x), Math.abs(z)) < HALF - 16 ? FLOOR - 3 : h - 0.08);
      const n = Math.sin(x * 0.03) * Math.cos(z * 0.027) * 0.5 + 0.5;
      c.copy(near).lerp(t.copy(mid).lerp(deep, n), smooth(Math.hypot(x, z), 150, 330)).lerp(high, Math.min(1, h / 50));
      fc.setXYZ(i, c.r, c.g, c.b);
    }
    fp.needsUpdate = fc.needsUpdate = true;
    this.hills.geometry.computeVertexNormals();
  }

  /** True where there is no ground, only a long way down. */
  isVoid(x: number, z: number) { return this.height(x, z) < NOTHING; }
  /** How deep the lava stands over a point (0 where it is dry, or crusted over with ice). */
  lavaDepth(x: number, z: number) { return land.now.liquid !== 'lava' || this.frozen(x, z) > 0.5 ? 0 : this.over(x, z); }
  /** Somewhere to stand: ground, and nothing standing over it. */
  open(x: number, z: number) { return !this.isVoid(x, z) && this.over(x, z) <= 0 && this.slope(x, z) < 1.1; }
  /** How steep it is there (metres up per metre along). */
  slope(x: number, z: number) { return Math.hypot(this.height(x + 1, z) - this.height(x - 1, z), this.height(x, z + 1) - this.height(x, z - 1)) / 2; }

  /** Only the tiles inside KEEP are worth drawing, and no hills. */
  crop(on: boolean) {
    this.hills.visible = !on && !land.now.isles;
    const k = KEEP.value;
    for (const t of this.tiles) t.mesh.visible = !on ? !t.empty : Math.hypot(Math.max(0, Math.abs(t.cx - k.x) - (TN * CELL) / 2), Math.max(0, Math.abs(t.cz - k.y) - (TN * CELL) / 2)) < k.z;
  }

  // ------------------------------------------------------------ ground cover at the start

  /** How paved the ground is, texel by texel: 0 on open grass, 1 in the middle of a road or plaza. */
  private pave = new Float32Array(STATE * STATE);

  /** Runs over the state texels inside a rectangle of the map. */
  private texels(x0: number, x1: number, z0: number, z1: number, cb: (k: number, x: number, z: number) => void) {
    const s = STATE / SIZE;
    const i0 = Math.max(0, Math.floor((x0 + HALF) * s)), i1 = Math.min(STATE - 1, Math.ceil((x1 + HALF) * s));
    const j0 = Math.max(0, Math.floor((z0 + HALF) * s)), j1 = Math.min(STATE - 1, Math.ceil((z1 + HALF) * s));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cb(j * STATE + i, (i + 0.5) / s - HALF, (j + 0.5) / s - HALF);
  }

  private paving(x: number, z: number) {
    const i = Math.floor((x / SIZE + 0.5) * STATE), j = Math.floor((z / SIZE + 0.5) * STATE);
    return i < 0 || j < 0 || i >= STATE || j >= STATE ? 0 : this.pave[j * STATE + i];
  }

  /** True on roads and plazas (no grass or trees there). */
  isPaved(x: number, z: number) { return this.paving(x, z) > 0.25; }

  /** True where a tree or a bush may stand: dry, unpaved ground. */
  plantable(x: number, z: number, margin = 1.2) { return !(land.now.city && Math.max(Math.abs(x), Math.abs(z)) > 23) && !this.isPaved(x, z) && !this.isVoid(x, z) && shoreDistance(x, z) > margin && this.slope(x, z) < 1.3; }

  private initState() {
    const { meadow, ice } = land.now, pave = this.pave, cover = new Float32Array(STATE * STATE).fill(1);
    for (const r of this.roads) {
      const m = r.w * 0.5 + 0.8;
      this.texels(Math.min(r.ax, r.bx) - m, Math.max(r.ax, r.bx) + m, Math.min(r.az, r.bz) - m, Math.max(r.az, r.bz) + m, (k, x, z) => {
        pave[k] = Math.max(pave[k], 1 - smooth(distToSegment(x, z, r.ax, r.az, r.bx, r.bz), r.w * 0.5 - 0.4, r.w * 0.5 + 0.7));
      });
    }
    for (const p of this.plazas) this.texels(p.x - p.r - 1, p.x + p.r + 1, p.z - p.r - 1, p.z + p.r + 1, (k, x, z) => {
      pave[k] = Math.max(pave[k], 1 - smooth(Math.hypot(x - p.x, z - p.z), p.r - 0.5, p.r + 0.9));
    });
    for (const o of this.keepouts) this.texels(o.x - o.radius, o.x + o.radius, o.z - o.radius, o.z + o.radius, (k, x, z) => {
      cover[k] = Math.min(cover[k], smooth(Math.hypot(x - o.x, z - o.z), o.radius - 1.1, o.radius - 0.2));
    });
    this.texels(-HALF, HALF, -HALF, HALF, (k, x, z) => {
      const g = Math.min(cover[k], 1 - smooth(pave[k], 0.1, 0.5), smooth(this.height(x, z), WATER_Y + 0.12, WATER_Y + 0.5));
      this.state[k * 4 + 2] = Math.round(g * meadow(x, z) * 255);
      if (ice) this.state[k * 4 + 1] = Math.round(ice(x, z) * 255);
    });
  }

  /** Paints the whole map once: meadow, roads, cobbles, sandy shores, worn earth by the houses. */
  private paintGround(): THREE.Texture {
    const R = 2048, px = R / SIZE, T = R / 2;
    const cv = document.createElement('canvas');
    cv.width = cv.height = R;
    const g = cv.getContext('2d')!, pal = land.now.paint, rgb = (c: number[], a: number | string) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    const X = (x: number) => (x + HALF) * px, r = seeded(71);
    // short strokes, like the tops of grass seen from above: one square of turf, laid four times
    const turf = document.createElement('canvas');
    turf.width = turf.height = T;
    const tg = turf.getContext('2d')!;
    for (let i = 0; i < 52000; i++) {
      const x = r() * T, y = r() * T, l = 2 + r() * 5, a = r() * 6.28;
      tg.strokeStyle = r() < 0.55 ? rgb(pal.stroke[0], 0.1 + r() * 0.2) : rgb(pal.stroke[1], 0.1 + r() * 0.22);
      tg.lineWidth = 0.8 + r();
      tg.beginPath(); tg.moveTo(x, y); tg.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); tg.stroke();
    }
    g.fillStyle = pal.base;
    g.fillRect(0, 0, R, R);
    // broad drifts of lighter and deeper green
    for (let i = 0; i < 900; i++) {
      const x = r() * R, y = r() * R, s = 30 + r() * 90;
      const grd = g.createRadialGradient(x, y, 0, x, y, s);
      const col = pal.drifts[Math.floor(r() * pal.drifts.length)];
      grd.addColorStop(0, rgb(col, 0.2 + r() * 0.22));
      grd.addColorStop(1, rgb(col, 0));
      g.fillStyle = grd;
      g.fillRect(x - s, y - s, s * 2, s * 2);
    }
    for (let i = 0; i < 4; i++) g.drawImage(turf, (i % 2) * T, (i >> 1) * T);
    // sand and wet earth where the land runs down to the water, sampled coarsely and laid over
    const M = 512, sh = document.createElement('canvas');
    sh.width = sh.height = M;
    const sg = sh.getContext('2d')!, img = sg.createImageData(M, M);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = ((i + 0.5) / M) * SIZE - HALF, z = ((j + 0.5) / M) * SIZE - HALF;
      const s = shoreDistance(x, z), k = (1 - smooth(s, 0.2, 2.4)) * 0.95;
      const o = (j * M + i) * 4, wet = 1 - smooth(s, -1.4, 0.5);
      for (let q = 0; q < 3; q++) img.data[o + q] = pal.shore[q] * (1 - wet * 0.52); img.data[o + 3] = k * 255;
    }
    sg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(sh, 0, 0, R, R);
    land.now.daub?.(g, X, px, r);
    // worn earth round the buildings
    for (const k of this.keepouts) {
      const x = X(k.x), y = X(k.z), s = (k.radius + 1.6) * px;
      const grd = g.createRadialGradient(x, y, s * 0.55, x, y, s);
      grd.addColorStop(0, rgb(pal.worn, 0.55)); grd.addColorStop(1, rgb(pal.worn, 0));
      g.fillStyle = grd;
      g.beginPath(); g.arc(x, y, s, 0, 6.3); g.fill();
    }
    // roads: packed earth with ragged edges, ruts and pebbles
    const dab = (x: number, y: number, s: number, col: string) => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, s, s * (0.6 + r() * 0.6), r() * 3, 0, 6.3); g.fill(); };
    for (const rd of this.roads) {
      const len = Math.hypot(rd.bx - rd.ax, rd.bz - rd.az), n = Math.ceil(len * 5);
      const tx = (rd.bx - rd.ax) / len, tz = (rd.bz - rd.az) / len;
      for (let pass = 0; pass < 2; pass++) for (let i = 0; i <= n; i++) {
        const t = i / n, o = (r() - 0.5) * rd.w * (pass ? 0.75 : 1.05);
        const x = X(rd.ax + (rd.bx - rd.ax) * t - tz * o), y = X(rd.az + (rd.bz - rd.az) * t + tx * o);
        dab(x, y, (pass ? 0.5 : 0.8) * px * (0.6 + r()), pass ? rgb(pal.road[1].map((v) => v + r() * 24), 0.5) : rgb(pal.road[0], 0.5));
      }
      for (let i = 0; i < len * 14; i++) {
        const t = r(), o = (r() - 0.5) * rd.w * 0.9;
        const x = X(rd.ax + (rd.bx - rd.ax) * t - tz * o), y = X(rd.az + (rd.bz - rd.az) * t + tx * o);
        dab(x, y, 0.6 + r() * 1.6, r() < 0.5 ? rgb(pal.road[2], 0.3 + r() * 0.4) : rgb(pal.road[0].map((v) => v * 0.57), 0.25 + r() * 0.35));
      }
      for (const side of [-0.45, 0.45]) {
        g.strokeStyle = rgb(pal.road[0].map((v) => v * 0.65), 0.28); g.lineWidth = 0.22 * px;
        g.beginPath(); g.moveTo(X(rd.ax - tz * side), X(rd.az + tx * side)); g.lineTo(X(rd.bx - tz * side), X(rd.bz + tx * side)); g.stroke();
      }
    }
    // plazas: rings of cobbles
    for (const p of this.plazas) {
      const cx = X(p.x), cy = X(p.z);
      const grd = g.createRadialGradient(cx, cy, (p.r - 0.6) * px, cx, cy, (p.r + 0.8) * px);
      grd.addColorStop(0, rgb(pal.mortar, 1)); grd.addColorStop(1, rgb(pal.mortar, 0));
      g.fillStyle = grd;
      g.beginPath(); g.arc(cx, cy, (p.r + 0.8) * px, 0, 6.3); g.fill();
      for (let ring = 0.25; ring < p.r + 0.3; ring += 0.42) {
        const n = Math.max(5, Math.round((ring * 6.28) / 0.5));
        const off = r() * 6.28;
        for (let i = 0; i < n; i++) {
          const a = off + (i / n) * 6.28;
          const l = pal.cobble[2] + r() * 22, w = 0.2 * px;
          g.fillStyle = `hsl(${pal.cobble[0] + r() * 14},${pal.cobble[1] + r() * 10}%,${l}%)`;
          g.save(); g.translate(cx + Math.cos(a) * ring * px, cy + Math.sin(a) * ring * px); g.rotate(a);
          g.beginPath(); g.roundRect(-w * 0.8, -w, w * 1.6, w * 2, w * 0.5); g.fill();
          g.restore();
        }
      }
    }
    const t = new THREE.CanvasTexture(cv);
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  // ------------------------------------------------------------ reading the land

  /** Ground height under a point. */
  height(x: number, z: number): number {
    const fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
    if (fx < 0 || fz < 0 || fx >= GRID || fz >= GRID) return 0;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const h = this.heights;
    const a = h[iz * N1 + ix], b = h[iz * N1 + ix + 1], c = h[(iz + 1) * N1 + ix], d = h[(iz + 1) * N1 + ix + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  }

  get waterLevel() { return this.uWater.value; }
  set waterLevel(y: number) { this.uWater.value = y; }

  /** How deep the water stands over a point (0 on dry land). */
  waterDepth(x: number, z: number) { return land.now.liquid === 'water' ? this.over(x, z) : 0; }
  /** How far below the level of the liquid the ground is. */
  private over(x: number, z: number) {
    if (land.now.liquid === 'none' || Math.abs(x) > HALF || Math.abs(z) > HALF) return 0;
    return Math.max(0, this.uWater.value - this.height(x, z));
  }

  /** The nearest open water within reach of a point, or null. */
  nearestWater(x: number, z: number, reach: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    if (land.now.liquid !== 'water') return null;
    if (this.waterDepth(x, z) > 0.15) return out.set(x, this.uWater.value, z);
    for (let rad = 1.5; rad <= reach; rad += 1.5) {
      const n = Math.max(8, Math.round(rad * 2.5));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, px = x + Math.cos(a) * rad, pz = z + Math.sin(a) * rad;
        if (this.waterDepth(px, pz) > 0.2) return out.set(px, this.uWater.value, pz);
      }
    }
    return null;
  }

  private stateAt(x: number, z: number, ch: number) {
    const i = Math.floor((x / SIZE + 0.5) * STATE), j = Math.floor((z / SIZE + 0.5) * STATE);
    if (i < 0 || j < 0 || i >= STATE || j >= STATE) return ch === 2 ? 1 : 0;
    return this.state[(j * STATE + i) * 4 + ch] / 255;
  }
  scorched(x: number, z: number) { return this.stateAt(x, z, 0); }
  frozen(x: number, z: number) { return this.stateAt(x, z, 1); }
  grassAt(x: number, z: number) { return this.stateAt(x, z, 2); }
  wetAt(x: number, z: number) { return this.stateAt(x, z, 3); }

  // ------------------------------------------------------------ changing the ground cover

  /** Blend one channel of the ground state toward a value inside a soft-edged circle. */
  private stamp(x: number, z: number, radius: number, ch: number, target: number, amount: number, onlyDown = false) {
    const s = STATE / SIZE;
    const i0 = Math.max(0, Math.floor((x - radius + HALF) * s)), i1 = Math.min(STATE - 1, Math.ceil((x + radius + HALF) * s));
    const j0 = Math.max(0, Math.floor((z - radius + HALF) * s)), j1 = Math.min(STATE - 1, Math.ceil((z + radius + HALF) * s));
    const t = target * 255;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = (i + 0.5) / s - HALF - x, dz = (j + 0.5) / s - HALF - z;
      const d = Math.hypot(dx, dz) / radius;
      if (d >= 1) continue;
      // a ragged edge reads as burnt or frozen ground rather than a stencilled disc
      const k = Math.min(1, (1 - d) * 2.2 * (0.75 + 0.5 * Math.sin(i * 1.7 + j * 2.3) * Math.sin(i * 0.37 - j * 0.53))) * amount;
      if (k <= 0) continue;
      const o = (j * STATE + i) * 4 + ch, v = this.state[o];
      if (onlyDown && t > v) continue;
      this.state[o] = v + (t - v) * Math.min(1, k);
    }
    this.touchState(i0, i1, j0, j1);
  }

  private touchState(i0: number, i1: number, j0: number, j1: number) {
    const b = this.stateBox;
    b.i0 = Math.min(b.i0, i0); b.i1 = Math.max(b.i1, i1); b.j0 = Math.min(b.j0, j0); b.j1 = Math.max(b.j1, j1);
    this.stateDirty = true;
  }

  /** Scorches the ground and burns the grass away. */
  burn(center: THREE.Vector3, radius: number, strength = 1) {
    this.onBurn(center, radius, strength); // first, while there is still grass there to catch
    this.char(center, radius, strength);
  }

  /** Fire touched the ground here (the wildfire listens, and lights what will burn). */
  onBurn: (center: THREE.Vector3, radius: number, strength: number) => void = () => {};

  /** Blackens the ground without setting anything alight. */
  char(center: THREE.Vector3, radius: number, strength = 1) {
    this.stamp(center.x, center.z, radius, 0, 1, strength);
    this.stamp(center.x, center.z, radius * 0.85, 2, 0, strength, true);
    this.stamp(center.x, center.z, radius, 1, 0, 1, true);
  }

  /** Lays frost over the ground (and ice over water). */
  frost(center: THREE.Vector3, radius: number, amount = 1) { this.stamp(center.x, center.z, radius, 1, 1, amount); }

  /** Melts frost. */
  thaw(center: THREE.Vector3, radius: number, amount = 1) { this.stamp(center.x, center.z, radius, 1, 0, amount, true); }

  /** Soaks the ground (dark, wet earth). */
  soak(center: THREE.Vector3, radius: number, amount = 1) { this.stamp(center.x, center.z, radius, 3, 1, amount); }

  /** Strips the grass from a patch without scorching it. */
  clearGrass(x: number, z: number, radius: number) { this.stamp(x, z, radius, 2, 0, 1, true); }

  // ------------------------------------------------------------ changing the shape

  private forEachVertex(x: number, z: number, radius: number, cb: (index: number, dist: number, vx: number, vz: number) => void) {
    const ix0 = Math.max(0, Math.floor((x - radius + HALF) / CELL)), ix1 = Math.min(GRID, Math.ceil((x + radius + HALF) / CELL));
    const iz0 = Math.max(0, Math.floor((z - radius + HALF) / CELL)), iz1 = Math.min(GRID, Math.ceil((z + radius + HALF) / CELL));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const vx = ix * CELL - HALF, vz = iz * CELL - HALF;
      const d = Math.hypot(vx - x, vz - z);
      if (d <= radius) cb(iz * N1 + ix, d, vx, vz);
    }
    const d = this.dirty;
    d.x0 = Math.min(d.x0, ix0); d.x1 = Math.max(d.x1, ix1); d.z0 = Math.min(d.z0, iz0); d.z1 = Math.max(d.z1, iz1);
    this.shapeDirty = true;
  }

  private setHeight(i: number, h: number) {
    // the outermost ring stays put, so the map always meets the hills around it
    const ix = i % N1, iz = (i - ix) / N1;
    if (ix < 2 || iz < 2 || ix > GRID - 2 || iz > GRID - 2) return;
    if (this.base[i] > NOTHING) this.heights[i] = Math.max(FLOOR, h);
  }

  /** Blasts a crater: a bowl with a raised rim, scorched unless told otherwise. */
  crater(center: THREE.Vector3, radius: number, depth: number, scorch = true) {
    this.forEachVertex(center.x, center.z, radius * 1.5, (i, d) => {
      const t = d / radius;
      const bowl = t < 1 ? -depth * Math.pow(1 - t * t, 1.4) : 0;
      const rim = depth * 0.3 * Math.exp(-Math.pow((t - 1.02) / 0.16, 2));
      this.setHeight(i, this.heights[i] + bowl + rim + (Math.random() - 0.5) * 0.05 * depth * Math.max(0, 1.3 - t));
    });
    if (scorch) this.char(center, radius * 1.45, 1);
    this.clearGrass(center.x, center.z, radius * 1.3);
  }

  /** Scoops earth out (no fire, no rim): the hole a boulder leaves behind. */
  dig(center: THREE.Vector3, radius: number, depth: number) {
    this.forEachVertex(center.x, center.z, radius, (i, d) => {
      const t = d / radius;
      this.setHeight(i, this.heights[i] - depth * Math.pow(1 - t * t, 1.2));
    });
    this.clearGrass(center.x, center.z, radius * 1.15);
  }

  /** Pushes the ground up into a mound or a flat-topped column. `sharp` 0 is a soft hill, 1 a pillar. */
  raise(center: THREE.Vector3, radius: number, height: number, sharp = 0.5) {
    this.forEachVertex(center.x, center.z, radius, (i, d) => {
      const t = d / radius;
      const k = Math.pow(1 - Math.pow(t, 2 + sharp * 6), 1 + sharp);
      this.setHeight(i, Math.min(this.base[i] + 14, this.heights[i] + height * k));
    });
    this.clearGrass(center.x, center.z, radius * 1.05);
  }

  /** Opens (or, with a negative depth, closes) a trench between two points. */
  trench(ax: number, az: number, bx: number, bz: number, halfWidth: number, depth: number) {
    const cx = (ax + bx) / 2, cz = (az + bz) / 2, reach = Math.hypot(bx - ax, bz - az) / 2 + halfWidth * 1.6;
    this.forEachVertex(cx, cz, reach, (i, _d, vx, vz) => {
      const d = distToSegment(vx, vz, ax, az, bx, bz) / halfWidth;
      if (d >= 1.5) return;
      const wall = d < 1 ? Math.pow(1 - d * d * d, 0.8) : 0;
      const lip = Math.exp(-Math.pow((d - 1.1) / 0.2, 2)) * 0.12;
      const h = this.heights[i] - depth * wall + Math.abs(depth) * lip * Math.sign(depth);
      this.setHeight(i, depth < 0 ? Math.min(this.base[i], h) : h);
    });
    if (depth > 0) for (let t = 0; t <= 1; t += 0.2) this.clearGrass(ax + (bx - ax) * t, az + (bz - az) * t, halfWidth * 1.3);
  }

  /** Eases the ground inside a circle back toward the way it was. */
  heal(center: THREE.Vector3, radius: number, amount: number) {
    this.forEachVertex(center.x, center.z, radius, (i, d) => {
      const k = Math.min(1, amount * (1 - d / radius) * 2);
      this.heights[i] += (this.base[i] - this.heights[i]) * k;
    });
  }

  /** Grass and flowers come back; frost and scorch marks fade. */
  regrow(center: THREE.Vector3, radius: number, amount = 1) {
    const s = STATE / SIZE, x = center.x, z = center.z;
    const i0 = Math.max(0, Math.floor((x - radius + HALF) * s)), i1 = Math.min(STATE - 1, Math.ceil((x + radius + HALF) * s));
    const j0 = Math.max(0, Math.floor((z - radius + HALF) * s)), j1 = Math.min(STATE - 1, Math.ceil((z + radius + HALF) * s));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const d = Math.hypot((i + 0.5) / s - HALF - x, (j + 0.5) / s - HALF - z) / radius;
      if (d >= 1) continue;
      const k = Math.min(1, (1 - d) * 2 * amount), o = (j * STATE + i) * 4;
      this.state[o] *= 1 - k; this.state[o + 1] *= 1 - k;
      this.state[o + 2] += (this.state0[o + 2] - this.state[o + 2]) * k;
    }
    this.touchState(i0, i1, j0, j1);
  }

  /** Sends a shockwave through the grass. */
  ripple(center: THREE.Vector3, strength: number) {
    this.ripples[this.nextRipple].set(center.x, center.z, this.uTime.value, strength);
    this.nextRipple = (this.nextRipple + 1) % this.ripples.length;
  }

  // ------------------------------------------------------------ housekeeping

  /** Copies the land's shape into one tile of the mesh. */
  private shapeTile(t: Terrain['tiles'][number]) {
    const h = this.heights, p = t.pos.array as Float32Array, n = t.nor.array as Float32Array, dg = t.dig.array as Float32Array;
    for (let j = 0; j < TN1; j++) for (let i = 0; i < TN1; i++) {
      const ix = t.ix + i, iz = t.iz + j, k = iz * N1 + ix, o = j * TN1 + i;
      p[o * 3] = ix * CELL - HALF; p[o * 3 + 1] = h[k]; p[o * 3 + 2] = iz * CELL - HALF;
      dg[o] = this.base[k] - h[k];
      const l = h[ix > 0 ? k - 1 : k], r = h[ix < GRID ? k + 1 : k], u = h[iz > 0 ? k - N1 : k], d = h[iz < GRID ? k + N1 : k];
      const nx = (l - r) / (2 * CELL), nz = (u - d) / (2 * CELL), inv = 1 / Math.hypot(nx, 1, nz);
      n[o * 3] = nx * inv; n[o * 3 + 1] = inv; n[o * 3 + 2] = nz * inv;
    }
    t.pos.needsUpdate = t.nor.needsUpdate = t.dig.needsUpdate = true;
  }

  /** Sends a rectangle of a texture to the GPU, row by row (the whole of it when that is most of the map anyway). */
  private patch(tex: THREE.DataTexture, width: number, i0: number, i1: number, j0: number, j1: number) {
    if (!tex.userData.whole && tex.updateRanges.length + j1 - j0 < 200) for (let j = j0; j <= j1; j++) tex.addUpdateRange((j * width + i0) * 4, (i1 - i0 + 1) * 4);
    else { tex.clearUpdateRanges(); tex.userData.whole = true; }
    tex.needsUpdate = true;
  }

  private writeHeightTex() {
    for (let i = 0; i < N1 * N1; i++) this.half[i] = THREE.DataUtils.toHalfFloat(this.heights[i]);
    this.heightTex.needsUpdate = true;
  }

  /** Hands one tile of the height grid to physics in the layout Rapier wants (column by column). */
  private pushTile(id: number) {
    const t = this.tiles[id], out = new Float32Array(TN1 * TN1), w = TN * CELL;
    for (let j = 0; j < TN1; j++) for (let i = 0; i < TN1; i++) out[i * TN1 + j] = this.heights[(t.iz + j) * N1 + t.ix + i];
    this.onChange(id, out, TN, w, t.ix * CELL - HALF + w / 2, t.iz * CELL - HALF + w / 2);
  }

  pushToPhysics() { for (let i = 0; i < this.tiles.length; i++) this.pushTile(i); }

  /** Applies whatever changed this frame to the mesh, the textures and physics. */
  private flush() {
    if (this.shapeDirty) {
      const d = this.dirty;
      for (let iz = d.z0; iz <= d.z1; iz++) for (let ix = d.x0; ix <= d.x1; ix++) this.half[iz * N1 + ix] = THREE.DataUtils.toHalfFloat(this.heights[iz * N1 + ix]);
      this.tiles.forEach((t, id) => {
        // one row further out as well, because the slope at a tile's edge depends on its neighbour
        if (t.ix > d.x1 + 1 || t.ix + TN < d.x0 - 1 || t.iz > d.z1 + 1 || t.iz + TN < d.z0 - 1) return;
        this.shapeTile(t);
        this.pushTile(id);
      });
      this.patch(this.heightTex, N1, d.x0, d.x1, d.z0, d.z1);
      d.x0 = d.z0 = N1; d.x1 = d.z1 = -1;
      this.shapeDirty = false;
    }
    if (this.stateDirty) {
      const b = this.stateBox;
      if (b.j1 >= b.j0) this.patch(this.stateTex, STATE, b.i0, b.i1, b.j0, b.j1);
      b.i0 = b.j0 = STATE; b.i1 = b.j1 = -1;
      this.stateDirty = false;
    }
  }

  restore() {
    // only the ground that was changed goes back
    const h = this.heights, b = this.base, d = this.dirty;
    for (let iz = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++) {
      const i = iz * N1 + ix;
      if (h[i] === b[i]) continue;
      h[i] = b[i];
      if (ix < d.x0) d.x0 = ix; if (ix > d.x1) d.x1 = ix; if (iz < d.z0) d.z0 = iz; if (iz > d.z1) d.z1 = iz;
      this.shapeDirty = true;
    }
    this.state.set(this.state0);
    this.touchState(0, STATE - 1, 0, STATE - 1);
    this.uWater.value = WATER_Y;
    this.flush();
  }

  update(time: number, head: THREE.Vector3) {
    for (const t of this.tiles) t.mesh.geometry = Math.hypot(t.cx - head.x, t.cz - head.z) < 62 || land.now.isles ? t.fine : t.coarse;
    this.uTime.value = time;
    this.flush();
  }
}

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
}

/**
 * A small repeating texture used everywhere something needs breaking up:
 * R is fine grain (like grass seen from above), G is soft cloudy noise.
 */
function detailTexture(): THREE.Texture {
  const S = 256, r = seeded(9);
  const lattice = (n: number) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
  const octave = (grid: Float32Array, n: number, u: number, v: number) => {
    const x = u * n, y = v * n, ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = grid[(iy % n) * n + (ix % n)], b = grid[(iy % n) * n + ((ix + 1) % n)], c = grid[((iy + 1) % n) * n + (ix % n)], d = grid[((iy + 1) % n) * n + ((ix + 1) % n)];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  const fine = [lattice(32), lattice(64), lattice(128)], soft = [lattice(4), lattice(8), lattice(16), lattice(32)];
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S, v = y / S;
    const f = octave(fine[0], 32, u, v) * 0.4 + octave(fine[1], 64, u, v) * 0.35 + octave(fine[2], 128, u, v) * 0.25;
    const s = octave(soft[0], 4, u, v) * 0.5 + octave(soft[1], 8, u, v) * 0.27 + octave(soft[2], 16, u, v) * 0.15 + octave(soft[3], 32, u, v) * 0.08;
    const o = (y * S + x) * 4;
    data[o] = Math.max(0, Math.min(255, (f - 0.5) * 1.9 * 255 + 128));
    data[o + 1] = Math.max(0, Math.min(255, (s - 0.5) * 2.2 * 255 + 128));
    data[o + 2] = 128; data[o + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
