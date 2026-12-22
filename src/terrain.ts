import * as THREE from 'three';

/**
 * The land: a deformable grid in the middle (craters, trenches, raised stone),
 * rolling meadow around the flat village, a river and a lake cut into it, and
 * the far hills beyond. The grass and the water read the same height and
 * "ground state" textures, so anything that changes the land changes them too.
 */

export const PLAY_RADIUS = 46; // how far the player can walk from the village centre
/** Where the water table lies. Anything dug deeper than this fills with water. */
export const WATER_Y = -1.0;
export const GRID = 160; // cells per side of the deformable area
export const SIZE = 120; // metres per side
const N1 = GRID + 1;
const HALF = SIZE / 2;
const CELL = SIZE / GRID;
const FLOOR = -7; // the deepest the ground can be dug
const STATE = 256; // ground-state texels per side
const EDGE_GREEN = '#5c9a3a';

export interface Road { ax: number; az: number; bx: number; bz: number; w: number }
export interface Plaza { x: number; z: number; r: number }
export interface Keepout { x: number; z: number; radius: number }

/** The river runs down the west side of the valley into the lake by the gate. */
const RIVER_PTS: [number, number][] = [[-47, -50], [-41.5, -36], [-40, -16], [-41.5, 3], [-39, 18], [-35.5, 29], [-29, 37]];
const RIVER_HALF = 2.3;
export const LAKE = { x: -19, z: 40.5, rx: 10, rz: 6.6 };
export const SPRING = { x: -47, z: -50, r: 4.2 };

/** Height of the far hills (visual only), zero around the village. */
export function hillHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r < 88) return 0;
  const t = Math.min(1, (r - 88) / 220);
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

/** Signed distance to the nominal water's edge: negative in the river or the lake. */
export function shoreDistance(x: number, z: number): number {
  let d = 1e9;
  for (let i = 0; i < RIVER.length - 1; i++) d = Math.min(d, distToSegment(x, z, RIVER[i][0], RIVER[i][1], RIVER[i + 1][0], RIVER[i + 1][1]));
  d -= RIVER_HALF + 0.5 * Math.sin(x * 0.4 + z * 0.3);
  const a = Math.atan2(z - LAKE.z, x - LAKE.x);
  const lake = (Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz) - 1 - 0.09 * Math.sin(a * 3 + 1) - 0.05 * Math.sin(a * 7)) * LAKE.rz;
  const spring = Math.hypot(x - SPRING.x, z - SPRING.z) - SPRING.r;
  return Math.min(d, lake, spring);
}

/** 0 inside the flat village and on the way in from the gate, rising to 1 out in the meadow. */
function meadow(x: number, z: number): number {
  const qx = Math.abs(x) - 27.5, qz = Math.abs(z + 1.5) - 34;
  const rect = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0);
  const way = distToSegment(x, z, 0, 32, 0, 47) - 5.5;
  return smooth(Math.min(rect, way), 0.5, 10);
}

/** The shape of the land before anything has been done to it. */
export function baseHeight(x: number, z: number): number {
  const m = meadow(x, z);
  const n = 0.9 * Math.sin(x * 0.09 + 1.3) * Math.cos(z * 0.075) + 0.5 * Math.sin(x * 0.19 - z * 0.13 + 2.0) + 0.3 * Math.sin(z * 0.31 + x * 0.05);
  let h = m * (0.55 + n) * 0.95;
  h *= 1 - smooth(Math.max(Math.abs(x), Math.abs(z)), 51, 59);
  const s = shoreDistance(x, z);
  // the meadow dips toward the water, then the bank drops into the channel
  h = THREE.MathUtils.lerp(h, Math.min(h, -0.3), (1 - smooth(s, 3, 9)) * Math.min(1, m * 3 + (s < 2.5 ? 1 : 0)));
  const c = 1 - smooth(s, -1.7, 1.5);
  h = THREE.MathUtils.lerp(h, WATER_Y - 1.5, c * c * (3 - 2 * c));
  return h;
}

export class Terrain {
  /** Ground heights, row by row along z. */
  readonly heights = new Float32Array(N1 * N1);
  /** The untouched land, to dig against and to restore. */
  readonly base = new Float32Array(N1 * N1);
  /** Called whenever the ground changes shape, so physics can rebuild its collider. */
  onChange: (physHeights: Float32Array, cells: number, size: number) => void = () => {};
  /** Shared with the grass and the water. */
  readonly heightTex: THREE.DataTexture;
  readonly stateTex: THREE.DataTexture;
  readonly detailTex: THREE.Texture;
  readonly uTime = { value: 0 };
  readonly uWater = { value: WATER_Y };
  readonly ripples = [new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0)];

  private mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private nor: THREE.BufferAttribute;
  private digAttr: THREE.BufferAttribute;
  private half: Uint16Array;
  /** Ground state: R scorched, G frozen, B grass cover, A soaked. */
  private state = new Uint8Array(STATE * STATE * 4);
  private state0: Uint8Array;
  private nextRipple = 0;
  private shapeDirty = false;
  private stateDirty = false;
  private dirty = { x0: N1, x1: -1, z0: N1, z1: -1 };

  constructor(scene: THREE.Scene, private roads: Road[], private plazas: Plaza[], private keepouts: Keepout[]) {
    // --- the deformable centre
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, GRID, GRID).rotateX(-Math.PI / 2);
    this.pos = geo.attributes.position as THREE.BufferAttribute;
    this.nor = geo.attributes.normal as THREE.BufferAttribute;
    for (let i = 0; i < N1 * N1; i++) {
      const h = baseHeight(this.pos.getX(i), this.pos.getZ(i));
      this.base[i] = this.heights[i] = h;
      this.pos.setY(i, h);
    }
    this.digAttr = new THREE.BufferAttribute(new Float32Array(N1 * N1), 1);
    geo.setAttribute("aDig", this.digAttr);
    this.fixNormals(0, GRID, 0, GRID);

    this.half = new Uint16Array(N1 * N1);
    this.heightTex = new THREE.DataTexture(this.half, N1, N1, THREE.RedFormat, THREE.HalfFloatType);
    this.heightTex.minFilter = this.heightTex.magFilter = THREE.LinearFilter;
    this.writeHeightTex();

    this.initState();
    this.state0 = this.state.slice();
    this.stateTex = new THREE.DataTexture(this.state, STATE, STATE, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.stateTex.minFilter = this.stateTex.magFilter = THREE.LinearFilter;
    this.stateTex.needsUpdate = true;

    this.detailTex = detailTexture();
    const paint = this.paintGround();

    const mat = new THREE.MeshLambertMaterial({ map: paint });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uState = { value: this.stateTex };
      shader.uniforms.uDetail = { value: this.detailTex };
      shader.uniforms.uWater = this.uWater;
      shader.vertexShader = 'attribute float aDig;\nvarying vec3 vGround;\nvarying float vDig;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vGround = position; vDig = aDig;');
      shader.fragmentShader = `
        uniform sampler2D uState; uniform sampler2D uDetail; uniform float uWater;
        varying vec3 vGround; varying float vDig;
      ` + shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
        vec2 gUv = vGround.xz / ${SIZE.toFixed(1)} + 0.5;
        vec3 alb = texture2D(map, gUv).rgb;
        vec2 det = texture2D(uDetail, vGround.xz * 0.31).rg;
        float broad = texture2D(uDetail, vGround.xz * 0.037).g;
        alb *= 0.7 + det.r * 0.6;
        // toward the edge of the map the painted ground gives way to plain meadow
        float edge = smoothstep(50.0, 59.0, max(abs(vGround.x), abs(vGround.z)));
        alb = mix(alb, vec3(0.105, 0.3, 0.045) * (0.7 + det.r * 0.6), edge);
        // where the ground has been dug or raised, the layers under the turf show
        float d = abs(vDig) + (det.r - 0.5) * 0.3;
        float band = 0.82 + 0.18 * sin(vGround.y * 11.0 + broad * 9.0);
        vec3 under = mix(vec3(0.23, 0.13, 0.07), vec3(0.42, 0.27, 0.15), smoothstep(0.45, 1.1, d));
        under = mix(under, vec3(0.36, 0.34, 0.35) * band, smoothstep(1.3, 2.3, d));
        under = mix(under, vec3(0.2, 0.2, 0.24) * band, smoothstep(3.2, 4.6, d));
        alb = mix(alb, under * (0.75 + det.r * 0.5), smoothstep(0.1, 0.34, d));
        vec4 st = texture2D(uState, gUv);
        alb = mix(alb, vec3(0.022, 0.018, 0.015) + det.g * 0.03, clamp(st.r * 1.15, 0.0, 0.95));
        alb = mix(alb, vec3(0.8, 0.9, 1.0) * (0.8 + det.g * 0.3), clamp(st.g * 1.1, 0.0, 0.92));
        // wet and dark at the waterline and below it
        alb *= mix(0.5, 1.0, smoothstep(uWater - 0.15, uWater + 0.3, vGround.y)) * (1.0 - st.a * 0.35);
        diffuseColor.rgb *= alb;`);
    };
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    // --- hills out to the mountains
    const far = new THREE.PlaneGeometry(1800, 1800, 120, 120).rotateX(-Math.PI / 2);
    const fp = far.attributes.position as THREE.BufferAttribute;
    const fc = new Float32Array(fp.count * 3);
    const c = new THREE.Color(), near = new THREE.Color(EDGE_GREEN), mid = new THREE.Color('#4f8a3c'), deep = new THREE.Color('#3d7240'), high = new THREE.Color('#2f5a3c');
    for (let i = 0; i < fp.count; i++) {
      const x = fp.getX(i), z = fp.getZ(i);
      const h = hillHeight(x, z);
      // sink the middle well below the deformable centre so craters never hit it
      fp.setY(i, Math.max(Math.abs(x), Math.abs(z)) < 45 ? FLOOR - 3 : h - 0.08);
      const n = Math.sin(x * 0.03) * Math.cos(z * 0.027) * 0.5 + 0.5;
      c.copy(near).lerp(c.clone().copy(mid).lerp(deep, n), smooth(Math.hypot(x, z), 70, 240)).lerp(high, Math.min(1, h / 50));
      fc.set([c.r, c.g, c.b], i * 3);
    }
    far.setAttribute('color', new THREE.BufferAttribute(fc, 3));
    far.computeVertexNormals();
    const farMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    farMat.onBeforeCompile = (shader) => {
      shader.uniforms.uDetail = { value: this.detailTex };
      shader.vertexShader = 'varying vec3 vGround;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vGround = position;');
      shader.fragmentShader = 'uniform sampler2D uDetail;\nvarying vec3 vGround;\n' + shader.fragmentShader.replace('#include <map_fragment>',
        'vec2 fd = texture2D(uDetail, vGround.xz * 0.31).rg; float fb = texture2D(uDetail, vGround.xz * 0.011).g; diffuseColor.rgb *= (0.7 + fd.r * 0.6) * (0.82 + fb * 0.36);');
    };
    scene.add(new THREE.Mesh(far, farMat));
  }

  // ------------------------------------------------------------ ground cover at the start

  /** 0 on open grass, 1 in the middle of a road or plaza. */
  private paving(x: number, z: number) {
    let k = 0;
    for (const r of this.roads) k = Math.max(k, 1 - smooth(distToSegment(x, z, r.ax, r.az, r.bx, r.bz), r.w * 0.5 - 0.4, r.w * 0.5 + 0.7));
    for (const p of this.plazas) k = Math.max(k, 1 - smooth(Math.hypot(x - p.x, z - p.z), p.r - 0.5, p.r + 0.9));
    return k;
  }

  /** True on roads and plazas (no grass or trees there). */
  isPaved(x: number, z: number) { return this.paving(x, z) > 0.25; }

  /** True where a tree or a bush may stand: dry, unpaved ground. */
  plantable(x: number, z: number, margin = 1.2) { return !this.isPaved(x, z) && shoreDistance(x, z) > margin; }

  private initState() {
    for (let j = 0; j < STATE; j++) for (let i = 0; i < STATE; i++) {
      const x = ((i + 0.5) / STATE) * SIZE - HALF, z = ((j + 0.5) / STATE) * SIZE - HALF;
      let g = 1 - smooth(this.paving(x, z), 0.1, 0.5);
      for (const k of this.keepouts) g = Math.min(g, smooth(Math.hypot(x - k.x, z - k.z), k.radius - 1.1, k.radius - 0.2));
      g = Math.min(g, smooth(baseHeight(x, z), WATER_Y + 0.12, WATER_Y + 0.5));
      this.state[(j * STATE + i) * 4 + 2] = Math.round(g * 255);
    }
  }

  /** Paints the whole map once: meadow, roads, cobbles, sandy shores, worn earth by the houses. */
  private paintGround(): THREE.Texture {
    const R = 1024, px = R / SIZE;
    const cv = document.createElement('canvas');
    cv.width = cv.height = R;
    const g = cv.getContext('2d')!;
    const X = (x: number) => (x + HALF) * px, r = seeded(71);
    g.fillStyle = '#4f9a32';
    g.fillRect(0, 0, R, R);
    // broad drifts of lighter and deeper green
    for (let i = 0; i < 520; i++) {
      const x = r() * R, y = r() * R, s = 30 + r() * 90;
      const grd = g.createRadialGradient(x, y, 0, x, y, s);
      const col = ['102,176,52', '58,132,44', '132,186,58', '76,150,40', '48,120,50'][Math.floor(r() * 5)];
      grd.addColorStop(0, `rgba(${col},${0.2 + r() * 0.22})`);
      grd.addColorStop(1, `rgba(${col},0)`);
      g.fillStyle = grd;
      g.fillRect(x - s, y - s, s * 2, s * 2);
    }
    // short strokes, like the tops of grass seen from above
    for (let i = 0; i < 52000; i++) {
      const x = r() * R, y = r() * R, l = 2 + r() * 5, a = r() * 6.28;
      g.strokeStyle = r() < 0.55 ? `rgba(190,226,96,${0.1 + r() * 0.2})` : `rgba(22,72,26,${0.1 + r() * 0.22})`;
      g.lineWidth = 0.8 + r();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    // sand and wet earth where the land runs down to the water, sampled coarsely and laid over
    const M = 256, sh = document.createElement('canvas');
    sh.width = sh.height = M;
    const sg = sh.getContext('2d')!, img = sg.createImageData(M, M);
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = ((i + 0.5) / M) * SIZE - HALF, z = ((j + 0.5) / M) * SIZE - HALF;
      const s = shoreDistance(x, z), k = (1 - smooth(s, 0.2, 2.4)) * 0.95;
      const o = (j * M + i) * 4, wet = 1 - smooth(s, -1.4, 0.5);
      img.data[o] = 214 - wet * 110; img.data[o + 1] = 190 - wet * 100; img.data[o + 2] = 132 - wet * 70; img.data[o + 3] = k * 255;
    }
    sg.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(sh, 0, 0, R, R);
    // worn earth round the buildings
    for (const k of this.keepouts) {
      const x = X(k.x), y = X(k.z), s = (k.radius + 1.6) * px;
      const grd = g.createRadialGradient(x, y, s * 0.55, x, y, s);
      grd.addColorStop(0, 'rgba(150,118,74,0.55)'); grd.addColorStop(1, 'rgba(150,118,74,0)');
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
        dab(x, y, (pass ? 0.5 : 0.8) * px * (0.6 + r()), pass ? `rgba(${196 + r() * 26},${160 + r() * 22},${108 + r() * 20},0.5)` : 'rgba(168,130,84,0.5)');
      }
      for (let i = 0; i < len * 14; i++) {
        const t = r(), o = (r() - 0.5) * rd.w * 0.9;
        const x = X(rd.ax + (rd.bx - rd.ax) * t - tz * o), y = X(rd.az + (rd.bz - rd.az) * t + tx * o);
        dab(x, y, 0.6 + r() * 1.6, r() < 0.5 ? `rgba(232,214,180,${0.3 + r() * 0.4})` : `rgba(96,72,48,${0.25 + r() * 0.35})`);
      }
      for (const side of [-0.45, 0.45]) {
        g.strokeStyle = 'rgba(110,82,52,0.28)'; g.lineWidth = 0.22 * px;
        g.beginPath(); g.moveTo(X(rd.ax - tz * side), X(rd.az + tx * side)); g.lineTo(X(rd.bx - tz * side), X(rd.bz + tx * side)); g.stroke();
      }
    }
    // plazas: rings of cobbles
    for (const p of this.plazas) {
      const cx = X(p.x), cy = X(p.z);
      const grd = g.createRadialGradient(cx, cy, (p.r - 0.6) * px, cx, cy, (p.r + 0.8) * px);
      grd.addColorStop(0, 'rgba(124,116,104,1)'); grd.addColorStop(1, 'rgba(124,116,104,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(cx, cy, (p.r + 0.8) * px, 0, 6.3); g.fill();
      for (let ring = 0.25; ring < p.r + 0.3; ring += 0.42) {
        const n = Math.max(5, Math.round((ring * 6.28) / 0.5));
        const off = r() * 6.28;
        for (let i = 0; i < n; i++) {
          const a = off + (i / n) * 6.28;
          const l = 62 + r() * 22, w = 0.2 * px;
          g.fillStyle = `hsl(${30 + r() * 14},${8 + r() * 10}%,${l}%)`;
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
  waterDepth(x: number, z: number) {
    if (Math.abs(x) > HALF || Math.abs(z) > HALF) return 0;
    return Math.max(0, this.uWater.value - this.height(x, z));
  }

  /** The nearest open water within reach of a point, or null. */
  nearestWater(x: number, z: number, reach: number, out = new THREE.Vector3()): THREE.Vector3 | null {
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
    this.heights[i] = Math.max(FLOOR, h);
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
    this.stateDirty = true;
  }

  /** Sends a shockwave through the grass. */
  ripple(center: THREE.Vector3, strength: number) {
    this.ripples[this.nextRipple].set(center.x, center.z, this.uTime.value, strength);
    this.nextRipple = (this.nextRipple + 1) % this.ripples.length;
  }

  // ------------------------------------------------------------ housekeeping

  private fixNormals(x0: number, x1: number, z0: number, z1: number) {
    const h = this.heights, n = this.nor.array as Float32Array;
    for (let iz = Math.max(0, z0); iz <= Math.min(GRID, z1); iz++) for (let ix = Math.max(0, x0); ix <= Math.min(GRID, x1); ix++) {
      const l = h[iz * N1 + Math.max(0, ix - 1)], r = h[iz * N1 + Math.min(GRID, ix + 1)];
      const u = h[Math.max(0, iz - 1) * N1 + ix], d = h[Math.min(GRID, iz + 1) * N1 + ix];
      const nx = (l - r) / (2 * CELL), nz = (u - d) / (2 * CELL), inv = 1 / Math.hypot(nx, 1, nz);
      const o = (iz * N1 + ix) * 3;
      n[o] = nx * inv; n[o + 1] = inv; n[o + 2] = nz * inv;
    }
    this.nor.needsUpdate = true;
  }

  private writeHeightTex() {
    for (let i = 0; i < N1 * N1; i++) this.half[i] = THREE.DataUtils.toHalfFloat(this.heights[i]);
    this.heightTex.needsUpdate = true;
  }

  /** Hands the height grid to physics in the layout Rapier wants (column by column). */
  pushToPhysics() {
    const out = new Float32Array(N1 * N1);
    for (let iz = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++) out[ix * N1 + iz] = this.heights[iz * N1 + ix];
    this.onChange(out, GRID, SIZE);
  }

  /** Applies whatever changed this frame to the mesh, the textures and physics. */
  private flush() {
    if (this.shapeDirty) {
      const d = this.dirty, y = this.pos.array as Float32Array, dg = this.digAttr.array as Float32Array;
      for (let iz = d.z0; iz <= d.z1; iz++) for (let ix = d.x0; ix <= d.x1; ix++) {
        const i = iz * N1 + ix;
        y[i * 3 + 1] = this.heights[i];
        dg[i] = this.base[i] - this.heights[i];
        this.half[i] = THREE.DataUtils.toHalfFloat(this.heights[i]);
      }
      this.fixNormals(d.x0 - 1, d.x1 + 1, d.z0 - 1, d.z1 + 1);
      this.pos.needsUpdate = this.digAttr.needsUpdate = this.heightTex.needsUpdate = true;
      this.pushToPhysics();
      d.x0 = d.z0 = N1; d.x1 = d.z1 = -1;
      this.shapeDirty = false;
    }
    if (this.stateDirty) { this.stateTex.needsUpdate = true; this.stateDirty = false; }
  }

  restore() {
    this.heights.set(this.base);
    this.dirty.x0 = this.dirty.z0 = 0; this.dirty.x1 = this.dirty.z1 = GRID;
    this.shapeDirty = true;
    this.state.set(this.state0);
    this.stateDirty = true;
    this.uWater.value = WATER_Y;
    this.flush();
  }

  update(time: number) {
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
