import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { land } from './realm';
import { KEEP, LEFT_OUT } from './terrain';
import type { World } from './world';
import { ISLES, isleEdge, PEAK, STREAMS, VENTS } from './realms';
import { GRID, SIZE, type Terrain } from './terrain';
import { painterly } from './world';

/**
 * What a map shows beyond its ground, its woods and its buildings: lava in the
 * crater and down the mountain's side, the undersides of floating islands, the
 * clouds beneath them, and columns of rising air.
 */

/** GLSL: the look of lava at a point, moving along `flow`. Bright where it is torn open, dark where it has skinned over. */
export const LAVA = /* glsl */ `
  vec3 lavaLook(sampler2D noise, vec2 p, vec2 flow, float t) {
    float a = texture2D(noise, p * 0.055 + flow * t * 0.05).g, b = texture2D(noise, p * 0.13 + flow * t * 0.08 + 0.3).g, c = texture2D(noise, p * 0.31 + flow * t * 0.11 + 0.7).g;
    float n = a * 0.5 + b * 0.32 + c * 0.18;
    float skin = smoothstep(0.47, 0.6, n);
    vec3 hot = mix(vec3(0.95, 0.13, 0.008), vec3(1.0, 0.4, 0.035), (1.0 - smoothstep(0.33, 0.5, n))) * 1.35;
    vec3 col = mix(hot, vec3(0.13, 0.035, 0.03) * (0.6 + c), skin * 0.93);
    return col + vec3(0.9, 0.2, 0.02) * (1.0 - smoothstep(0.0, 0.03, abs(n - 0.535))) * 0.8;
  }`;

function noise(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
}

/** The rock an island is torn from the ground with: broad under the turf, ragged, coming down to a point. */
export function rockGeometry(edge: (a: number) => number, depth: number, seed: number, seg: number, rows: number) {
  const r = noise(seed), pos: number[] = [], col: number[] = [], idx: number[] = [];
  const ridge = Array.from({ length: seg }, () => 0.8 + r() * 0.4), turf = new THREE.Color('#4f8a3a'), soil = new THREE.Color('#7a5438'), rock = new THREE.Color('#9a8a92'), dark = new THREE.Color('#5c5068'), c = new THREE.Color();
  const lean = [(r() - 0.5) * depth * 0.4, (r() - 0.5) * depth * 0.4];
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, e = edge(a), jag = 1 + (ridge[i] - 1) * Math.min(1, t * 3), k = j === rows ? 0 : Math.pow(1 - t, 0.62) * (1 - 0.18 * smooth(t, 0.02, 0.14)) * jag * (1 + (r() - 0.5) * 0.12 * Math.min(1, t * 6));
      const rad = j === 0 ? e + 0.3 : e * k;
      pos.push(Math.cos(a) * rad + lean[0] * t * t, -0.35 - depth * Math.pow(t, 1.25) * (j === rows ? 1 : 0.85 + 0.3 * ridge[(i + j) % seg] - 0.15), Math.sin(a) * rad + lean[1] * t * t);
      if (j === 0) c.copy(turf); else if (j === 1) c.copy(soil); else c.copy(rock).lerp(dark, Math.min(1, t * 0.9 + (jag < 1 ? 0.3 : 0) + r() * 0.15));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) { const a = j * seg + i, b = j * seg + ((i + 1) % seg), d = a + seg, e = b + seg; idx.push(a, b, d, b, e, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class Scenery {
  private group = new THREE.Group();
  private uTime = { value: 0 };
  private uSky = { value: new THREE.Color() };
  private uLight = { value: 1 };

  constructor(private scene: THREE.Scene, private terrain: Terrain, private air: World) { scene.add(this.group); }

  /** Clears away the last map's and puts up this one's. */
  lay() {
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
    this.group.clear();
    if (land.now.liquid === 'lava') this.lava();
    if (land.now.isles) { this.undersides(); this.clouds(); this.vents(); this.falls(); }
  }

  /** Out of sight while only a piece of the land is on show. */
  set hidden(on: boolean) { for (const o of this.group.children) o.visible = !on || o.userData.cropped === true; }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, order = 0) {
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order;
    this.group.add(m);
    return m;
  }

  /** The pool in the crater, and the streams that spill out of it and drape themselves over whatever the ground does. */
  private lava() {
    const parts: THREE.BufferGeometry[] = [], half = SIZE / 2, cell = SIZE / GRID;
    const strip = (pts: number[][]) => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z))), n = Math.round(curve.getLength() / 0.8), pos: number[] = [], run: number[] = [], idx: number[] = [], K = 6;
      for (let i = 0; i <= n; i++) {
        const p = curve.getPointAt(i / n), t = curve.getTangentAt(i / n), w = 1.35 + 0.3 * Math.sin(i * 0.5) + 0.5 * Math.max(0, i / n - 0.8) * 5;
        for (let k = 0; k <= K; k++) { const s = (k / K) * 2 - 1; pos.push(p.x - t.z * w * s, -999, p.z + t.x * w * s); run.push(s, i * 0.8); }
        if (i) for (let k = 0; k < K; k++) { const a = (i - 1) * (K + 1) + k, b = a + K + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('run', new THREE.Float32BufferAttribute(run, 2)); g.setIndex(idx);
      parts.push(g);
    };
    STREAMS.forEach(strip);
    const disc = new THREE.CircleGeometry(PEAK.mouth + 1.5, 40).rotateX(-Math.PI / 2).translate(PEAK.x, PEAK.lava, PEAK.z);
    disc.deleteAttribute('normal'); disc.deleteAttribute('uv');
    disc.setAttribute('run', new THREE.Float32BufferAttribute(new Float32Array(disc.attributes.position.count * 2), 2));
    parts.push(disc);
    const flow = this.mesh(mergeGeometries(parts)!, new THREE.ShaderMaterial({
      fog: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uHeight: { value: this.terrain.heightTex }, uState: { value: this.terrain.stateTex }, uDetail: { value: this.terrain.detailTex }, uTime: this.uTime, uKeep: KEEP },
      vertexShader: /* glsl */ `
        #include <fog_pars_vertex>
        attribute vec2 run; uniform sampler2D uHeight; varying vec3 vP; varying vec2 vRun;
        void main() {
          vec3 p = position;
          if (p.y < -900.0) p.y = texture2D(uHeight, ((p.xz + ${half.toFixed(1)}) / ${cell.toFixed(4)} + 0.5) / ${(GRID + 1).toFixed(1)}).r + 0.42 - run.x * run.x * 0.25;
          vP = p; vRun = run;
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <fog_pars_fragment>
        uniform sampler2D uDetail; uniform sampler2D uState; uniform float uTime; uniform vec4 uKeep; varying vec3 vP; varying vec2 vRun; ${LAVA}
        void main() {
          if (${LEFT_OUT('vP.xz')}) discard;
          bool river = vRun.y > 0.0 || abs(vRun.x) > 0.0;
          vec3 col = river ? lavaLook(uDetail, vec2(vRun.x * 1.6, vRun.y) * 1.6, vec2(0.0, -7.0), uTime) : lavaLook(uDetail, vP.xz * 1.4, vec2(0.8, 0.5), uTime) * 1.15;
          if (river) col = mix(col, vec3(0.09, 0.03, 0.03), smoothstep(0.72, 1.0, abs(vRun.x)) * 0.85);
          col = mix(col, vec3(0.1, 0.1, 0.13), smoothstep(0.3, 0.6, texture2D(uState, vP.xz / ${SIZE.toFixed(1)} + 0.5).g));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    }));
    flow.userData.cropped = true;
  }

  private undersides() {
    const mat = painterly(new THREE.MeshLambertMaterial({ vertexColors: true }), this.terrain.detailTex, 'underside', { scale: 0.07, mottle: 0.26, rim: 0.3, thin: 0 });
    const parts = ISLES.map((i, k) => rockGeometry((a) => isleEdge(i, a), i.r * (i.r > 30 ? 0.95 : 1.5), 70 + k * 13, i.r > 30 ? 96 : 48, 11).translate(i.x, i.y, i.z));
    this.mesh(mergeGeometries(parts)!, mat);
    // and many more, far out of reach
    const r = noise(5), bump = (a: number) => 1 + 0.12 * Math.sin(a * 3) + 0.08 * Math.sin(a * 5 + 1), under = rockGeometry(bump, 1.7, 3, 18, 6).translate(0, 0.3, 0);
    const top: number[] = [], tint: number[] = [], idx: number[] = [], lo = new THREE.Color('#3f7a3a'), hi = new THREE.Color('#9ad05c');
    for (let j = 0; j <= 3; j++) for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.2832, k = 1 - j / 3; top.push(Math.cos(a) * bump(a) * k, 0.22 * (1 - k * k) + (j ? r() * 0.08 : 0), Math.sin(a) * bump(a) * k); const c = lo.clone().lerp(hi, 0.3 + r() * 0.6); tint.push(c.r, c.g, c.b); }
    for (let j = 0; j < 3; j++) for (let i = 0; i < 18; i++) { const a = j * 18 + i, b = j * 18 + ((i + 1) % 18); idx.push(a, a + 18, b, b, a + 18, b + 18); }
    const lid = new THREE.BufferGeometry();
    lid.setAttribute('position', new THREE.Float32BufferAttribute(top, 3)); lid.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3)); lid.setIndex(idx); lid.computeVertexNormals();
    const far = new THREE.InstancedMesh(mergeGeometries([under, lid])!, mat, 44), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 44; i++) { const a = i * 2.4 + r(), d = 170 + r() * 420, s = 7 + r() * 20 + d * 0.03; far.setMatrixAt(i, m.compose(new THREE.Vector3(Math.cos(a) * d, -22 + r() * 74, Math.sin(a) * d), q.setFromAxisAngle(up, r() * 6), new THREE.Vector3(s, s * (0.8 + r() * 0.5), s))); }
    far.frustumCulled = false;
    this.group.add(far);
  }

  /** A sea of cloud under everything, in two sheets that slide over each other. */
  private clouds() {
    // (a flat sheet, but what is seen through it is a landscape of cloud with height: the eye's ray is walked down until it meets it)
    const HIGH = -36;
    this.mesh(new THREE.CircleGeometry(1500, 48).rotateX(-Math.PI / 2).translate(0, HIGH, 0), new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uStuff: { value: this.air.heavens!.stuff }, uTime: this.uTime, uSky: this.uSky, uSun: { value: this.air.sunDir }, uLit: { value: this.air.sunlit }, uShade: { value: this.air.skylit } },
      vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp sampler3D;
        uniform sampler3D uStuff; uniform float uTime; uniform vec3 uSky, uSun, uLit, uShade; varying vec3 vP;
        // how far down the cloud lies at a place: 0 at the tops, 1 in the deepest gaps
        float down(vec2 p) {
          vec2 q = p + uTime * vec2(1.3, 0.5);
          vec4 a = texture(uStuff, vec3(q * 0.0019, 0.21 + uTime * 0.0004)), b = texture(uStuff, vec3(q * 0.0062, 0.63 + uTime * 0.0011));
          return 1.0 - clamp(a.r * 0.62 + a.a * 0.3 + b.r * 0.34 - 0.16, 0.0, 1.0);
        }
        void main() {
          vec3 d = normalize(vP - cameraPosition);
          float off = distance(vP.xz, cameraPosition.xz), far = smoothstep(250.0, 1150.0, off);
          vec2 at = vP.xz; float h;
          if (d.y < 0.0) {
            // (a glancing ray would run on for miles before it had gone down at all)
            vec2 run = d.xz / max(0.14, -d.y) * 30.0; float t = 0.0, was = 0.0, gap = 0.0;
            for (int i = 0; i < 9; i++) {
              h = down(at + run * t); float g = h - t;
              if (g < 0.0) { t = mix(was, t, gap / (gap - g)); break; }
              gap = g; was = t; t += 0.11;
            }
            at += run * t;
          }
          h = down(at);
          float e = 5.0 + off * 0.02, hx = down(at + vec2(e, 0.0)), hz = down(at + vec2(0.0, e));
          vec3 n = normalize(vec3((hx - h) * 30.0, e, (hz - h) * 30.0));
          float fine = texture(uStuff, vec3(at + uTime * 1.1, h * 40.0) * 0.021).g;
          float light = clamp(dot(n, uSun) * 0.75 + 0.3, 0.0, 1.0) * smoothstep(0.95, 0.2, h) + (fine - 0.5) * 0.22;
          vec3 col = uShade * mix(0.95, 0.55, h) + uLit * 0.95 * light * light;
          col += uLit * 0.35 * pow(max(0.0, dot(d, uSun)), 5.0) * (1.0 - h);
          gl_FragColor = vec4(mix(col, uSky, far), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
  }

  /** Rising air, just visible: pale streaks winding up the inside of a tall column. */
  private vents() {
    const parts = VENTS.map(([x, z, top], i) => { const g = new THREE.CylinderGeometry(2.5, 1.7, top + 26, 20, 1, true).translate(x, top - (top + 26) / 2, z); g.setAttribute('kind', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(i * 0.37), 1)); return g; });
    this.mesh(mergeGeometries(parts)!, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, 
      uniforms: { uTime: this.uTime, uDetail: { value: this.terrain.detailTex }, uLight: this.uLight },
      vertexShader: 'attribute float kind; varying vec2 vUv; varying float vK; varying vec3 vP; void main() { vUv = uv; vK = kind; vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform sampler2D uDetail; uniform float uLight; varying vec2 vUv; varying float vK; varying vec3 vP;
        void main() {
          float s = texture2D(uDetail, vec2(vUv.x * 2.0 + vUv.y * 0.7 + vK, vP.y * 0.018 - uTime * 0.22)).g, f = texture2D(uDetail, vec2(vUv.x * 5.0 - vUv.y + vK, vP.y * 0.03 - uTime * 0.4)).r;
          float k = smoothstep(0.52, 0.75, s) * 0.5 + smoothstep(0.66, 0.9, f) * 0.35;
          k *= smoothstep(0.0, 0.25, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y)) * smoothstep(1.0, 4.0, distance(vP, cameraPosition));
          gl_FragColor = vec4(vec3(0.86, 0.95, 1.0) * uLight, k * 0.62);
        }`,
    }), 5);
  }

  /** Water that wells out of the rock and falls until it is mist. */
  private falls() {
    const parts: THREE.BufferGeometry[] = [];
    for (const [k, a, w] of [[0, 2.5, 3], [0, 0.75, 2.2], [1, 2.2, 2.6], [1, 0.9, 1.8], [2, 1.9, 2], [3, 1.2, 2.2], [5, 1.1, 1.8]]) {
      const i = ISLES[k], e = isleEdge(i, a) + 0.1, out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), pos: number[] = [], uv: number[] = [], idx: number[] = [], n = 14, tall = 34;
      for (let j = 0; j <= n; j++) { const t = j / n, y = i.y - 1.1 - tall * t, r = e - 0.6 + 2.6 * Math.sqrt(t), half = w * (0.5 + t * 0.35); for (const s of [-1, 1]) { pos.push(i.x + out.x * r - out.z * half * s, y, i.z + out.z * r + out.x * half * s); uv.push((s + 1) / 2 + k, t); } if (j) { const b = j * 2; idx.push(b - 2, b - 1, b, b, b - 1, b + 1); } }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      parts.push(g);
    }
    this.mesh(mergeGeometries(parts)!, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: this.uTime, uDetail: { value: this.terrain.detailTex }, uLight: this.uLight },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform sampler2D uDetail; uniform float uLight; varying vec2 vUv;
        void main() {
          float t = sqrt(vUv.y), x = fract(vUv.x);
          float a = texture2D(uDetail, vec2(vUv.x * 0.5, t * 0.5 - uTime * 0.35)).g, b = texture2D(uDetail, vec2(vUv.x * 1.3 + 0.4, t * 1.1 - uTime * 0.6)).r;
          float k = smoothstep(0.35, 0.65, a * 0.6 + b * 0.4), side = smoothstep(0.0, 0.2, x) * (1.0 - smoothstep(0.8, 1.0, x));
          gl_FragColor = vec4(mix(vec3(0.42, 0.72, 0.9), vec3(1.0), k) * uLight, side * (0.45 + 0.5 * k) * (1.0 - smoothstep(0.35, 1.0, vUv.y)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), 3);
  }

  update(dt: number, light: number, sky: THREE.Color) {
    this.uTime.value = (this.uTime.value + dt) % 3600;
    this.uLight.value = light;
    this.uSky.value.copy(sky);
  }
}
const smooth = THREE.MathUtils.smoothstep;
