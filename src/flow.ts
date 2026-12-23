import * as THREE from 'three';
import { ownFire, ownFireNow, plainFire } from './dye';
import { flowLight, puffSun } from './light';
import { BURN } from './sprites';

/**
 * Flowing bodies of fire, water, wind and sand.
 *
 * Everything here is a tube drawn along a moving line of points and shaded as
 * if the element were running down it: a stream poured from the hand, a trail
 * left behind a shot, a spiral climbing a pillar. The points are worked out on
 * the CPU each frame (a few thousand vertices at most); the look is all shader.
 */
export type FlowStyle = 'fire' | 'water' | 'air' | 'sand' | 'frost' | 'steam' | 'ember';
const STYLE_INDEX: Record<FlowStyle, number> = { fire: 0, water: 1, air: 2, sand: 3, frost: 4, steam: 5, ember: 6 };
export const FLOW_STYLES = Object.keys(STYLE_INDEX) as FlowStyle[];

let noiseTex: THREE.DataTexture | null = null;

/** Tileable noise: R soft clouds, G finer clouds, B ridges (streaks), A grain. */
export function noiseTexture(): THREE.DataTexture {
  if (noiseTex) return noiseTex;
  const S = 128;
  const layer = (period: number, seed: number) => {
    let a = seed >>> 0;
    const rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
    const lat = new Float32Array(period * period);
    for (let i = 0; i < lat.length; i++) lat[i] = rnd();
    const out = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const fx = (x / S) * period, fy = (y / S) * period;
      const ix = Math.floor(fx), iy = Math.floor(fy);
      let tx = fx - ix, ty = fy - iy;
      tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const x1 = (ix + 1) % period, y1 = (iy + 1) % period;
      const p = lat[iy * period + ix], q = lat[iy * period + x1], r = lat[y1 * period + ix], s = lat[y1 * period + x1];
      out[y * S + x] = p + (q - p) * tx + (r - p) * ty + (p - q - r + s) * tx * ty;
    }
    return out;
  };
  const fbm = (base: number, seed: number, octaves: number) => {
    const out = new Float32Array(S * S);
    let amp = 0.5, total = 0;
    for (let o = 0; o < octaves; o++) {
      const l = layer(base << o, seed + o * 17);
      for (let i = 0; i < out.length; i++) out[i] += l[i] * amp;
      total += amp;
      amp *= 0.5;
    }
    for (let i = 0; i < out.length; i++) out[i] = THREE.MathUtils.clamp((out[i] / total - 0.5) * 1.9 + 0.5, 0, 1);
    return out;
  };
  const r = fbm(4, 11, 4), g = fbm(8, 53, 3), b = fbm(4, 97, 4);
  const data = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    data[i * 4] = r[i] * 255;
    data[i * 4 + 1] = g[i] * 255;
    data[i * 4 + 2] = (1 - Math.abs(b[i] * 2 - 1)) * 255;
    data[i * 4 + 3] = Math.random() * 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  noiseTex = t;
  return t;
}

const VERT = /* glsl */ `
  attribute vec4 aData; // x opacity, y seed, z metres along the flow, w how far it has burnt out / thinned (0..1)
  varying vec2 vUv; varying vec4 vData; varying vec3 vN; varying vec3 vV;
  void main() {
    vUv = uv; vData = aData;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vN = mat3(modelMatrix) * normal;
    vV = cameraPosition - wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;

const FRAG = /* glsl */ `
  uniform float uTime; uniform sampler2D uNoise; uniform vec3 uSun; uniform vec3 uLight; uniform vec3 uGlint; uniform vec3 uFire;
  ${BURN}
  varying vec2 vUv; varying vec4 vData; varying vec3 vN; varying vec3 vV;
  void main() {
    vec3 N = normalize(vN), V = normalize(vV);
    float f = abs(dot(N, V));
    float alpha = vData.x, seed = vData.y, len = vData.z, age = vData.w;
    vec3 col; float a; float cover;
  #if STYLE == 0
    // fire: ragged tongues with a hot core, that tear apart and go red, then sooty, as they thin
    vec2 q = vec2(len * 0.3 - uTime * 1.5 + seed, vUv.y * 2.0 + seed * 1.7);
    vec2 pull = texture2D(uNoise, q * 0.5 + vec2(-uTime * 0.35, 0.0)).rg - 0.5;
    float n = texture2D(uNoise, q + pull * 0.35).r;
    float n2 = texture2D(uNoise, q * vec2(2.3, 2.0) + pull * 0.6 + vec2(-uTime * 1.1, 0.37)).g;
    float body = f * 0.62 + n * 0.95 + n2 * 0.5 - 0.56 - age * 0.62;
    a = smoothstep(0.0, 0.26, body) * alpha;
    // folds show darker, so there is depth inside the fire and not one flat glare
    float heat = clamp(f * 0.42 + (n - 0.5) * 1.15 + (n2 - 0.5) * 0.85 + 0.42 - age * 0.55, 0.0, 1.0);
    col = burn(uFire, heat);
    float soot = smoothstep(0.55, 1.0, age) * (1.0 - smoothstep(0.05, 0.35, heat));
    col = mix(col, vec3(0.05, 0.035, 0.03), soot * 0.7);
    cover = 0.84;
  #elif STYLE == 1
    // water: clear in the middle and bright at the edges. The ripples tilt its surface, and the
    // tilted surface mirrors the sky above, the dark bank below and the sun
    vec2 q = vec2(len * 0.45 - uTime * 2.0 + seed, vUv.y * 2.0 + seed);
    vec3 r1 = texture2D(uNoise, q).rgb, r2 = texture2D(uNoise, q * vec2(2.1, 2.0) + vec2(-uTime * 0.7, 0.31)).rgb;
    vec3 M = normalize(N + (vec3(r1.r, r2.g, r1.g) + vec3(r2.r, r1.g, r2.b) - 1.0) * 0.85);
    float face = abs(dot(M, V));
    float fres = 0.05 + 0.95 * pow(1.0 - face, 3.0);
    vec3 R = reflect(-V, M);
    vec3 sky = mix(vec3(0.1, 0.2, 0.17), mix(vec3(0.8, 0.88, 0.94), vec3(0.3, 0.5, 0.78), clamp(R.y, 0.0, 1.0)), smoothstep(-0.25, 0.12, R.y));
    float spec = pow(max(dot(R, uSun), 0.0), 60.0);
    // light that has come through it gathers in moving lines
    float lines = pow(1.0 - abs(r1.b - r2.b), 9.0);
    float foam = smoothstep(0.5, 0.85, age * 0.8 + r2.r * 0.75 + (1.0 - f) * 0.3 - 0.12);
    vec3 deep = mix(vec3(0.012, 0.1, 0.2), vec3(0.06, 0.3, 0.42), r1.r * 0.6 + (1.0 - f) * 0.4);
    col = mix(deep + vec3(0.3, 0.5, 0.52) * lines * 0.45, sky, min(1.0, fres * 1.05)) * uLight;
    col = mix(col, vec3(0.93, 0.98, 1.0) * uLight, foam * 0.85) + uGlint * spec * 2.2;
    a = alpha * clamp(0.4 + fres * 0.5 + lines * 0.2 + foam * 0.5 + spec - age * age * 0.4, 0.0, 1.0);
    cover = 0.92;
  #elif STYLE == 2
    // air: almost nothing but fast white streaks
    vec2 q = vec2(len * 0.16 - uTime * 2.6 + seed, vUv.y * 3.0 + seed * 2.3);
    float n = texture2D(uNoise, q).b;
    float n2 = texture2D(uNoise, q * vec2(0.5, 1.0) + 0.5).r;
    float line = smoothstep(0.6, 1.0, n * 0.75 + n2 * 0.32);
    // the streaks ride in a faint body of haze, so a gust has bulk and not only lines
    a = alpha * (line * line * 0.5 + f * smoothstep(0.3, 0.9, n2) * 0.2 + pow(1.0 - f, 3.0) * 0.06) * (1.0 - age * 0.6);
    col = vec3(0.84, 0.93, 1.0) * uLight * 0.8; cover = 0.62;
  #elif STYLE == 3
    // sand: a grainy, tumbling ribbon
    vec2 q = vec2(len * 0.5 - uTime * 2.4 + seed, vUv.y * 2.0 + seed);
    float n = texture2D(uNoise, q).r;
    float grain = texture2D(uNoise, q * 5.0).a;
    float body = f * 0.7 + n * 0.9 - 0.5 - age * 0.55;
    a = smoothstep(0.0, 0.3, body) * alpha * (0.75 + grain * 0.25);
    col = mix(vec3(0.13, 0.075, 0.035), vec3(0.46, 0.31, 0.17), n * 0.7 + grain * 0.3) * (0.6 + 0.65 * max(dot(N, uSun), 0.0)) * uLight;
    cover = 0.95;
  #elif STYLE == 4
    // frost: a pale, glittering breath
    vec2 q = vec2(len * 0.35 - uTime * 1.8 + seed, vUv.y * 2.0 + seed);
    float n = texture2D(uNoise, q).r;
    float n2 = texture2D(uNoise, q * vec2(1.5, 2.0) + 0.2).b;
    float glint = step(0.965, texture2D(uNoise, q * 3.0 + vec2(uTime * 0.6, 0.0)).a);
    float body = f * 0.6 + n * 0.9 + n2 * 0.3 - 0.6 - age * 0.5;
    a = smoothstep(0.0, 0.7, body) * alpha * 0.72 + glint * alpha * (1.0 - age) * 0.8;
    col = mix(vec3(0.3, 0.56, 0.78), vec3(0.86, 0.95, 1.0), smoothstep(0.25, 0.95, n2 * 0.7 + n * 0.45)) * uLight * 0.9 + glint * 0.5;
    cover = 0.8;
  #elif STYLE == 5
    // steam and mist: soft white, never bright
    vec2 q = vec2(len * 0.25 - uTime * 0.9 + seed, vUv.y * 2.0 + seed);
    float n = texture2D(uNoise, q).r;
    float body = f * 0.9 + n * 0.8 - 0.75 - age * 0.5;
    a = smoothstep(0.0, 0.5, body) * alpha * 0.55;
    col = vec3(0.92, 0.96, 1.0) * (0.75 + 0.25 * n) * uLight;
    cover = 0.9;
  #else
    // a thin glowing thread: ember trails, charged air, the tail of a spark
    float n = texture2D(uNoise, vec2(len * 0.6 - uTime * 2.0 + seed, vUv.y)).r;
    a = alpha * (0.45 + 0.55 * f) * (0.6 + 0.4 * n) * (1.0 - age * 0.7);
    col = mix(uFire, mix(uFire, vec3(1.0, 0.98, 0.7), 0.7), f * (1.0 - age)) * 1.2;
    cover = 0.15;
  #endif
    gl_FragColor = vec4(col * a, a * cover);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const sunUniform = { value: new THREE.Vector3(-0.58, 0.5, 0.62).normalize() };
const timeUniform = { value: 0 };
const materials = new Map<string, THREE.ShaderMaterial>();

/** The shared material for a style (one program each, so any number of ribbons cost one shader). */
export function flowMaterial(style: FlowStyle) {
  const own = (style === 'fire' || style === 'ember') && ownFireNow(), key = own ? `${style} of your own` : style;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.ShaderMaterial({
      defines: { STYLE: STYLE_INDEX[style] },
      uniforms: { uTime: timeUniform, uNoise: { value: noiseTexture() }, uSun: sunUniform, uLight: flowLight, uGlint: puffSun, uFire: own ? ownFire : plainFire },
      vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, fog: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    materials.set(key, m);
  }
  return m;
}

/** A ball to shade with a flow material: the front is +Z, and the back end thins out like a tail. */
export function orbGeometry(tail = 0.5, alpha = 1) {
  const g = new THREE.SphereGeometry(1, 20, 14).rotateX(Math.PI / 2);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const n = uv.count;
  const data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const lon = uv.getX(i), lat = 1 - uv.getY(i);
    uv.setXY(i, lat, lon);
    data.set([alpha, 0, lat * 3, lat * tail], i * 4);
  }
  g.setAttribute('aData', new THREE.BufferAttribute(data, 4));
  return g;
}

const _t = new THREE.Vector3(), _n = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3();

/** One tube. Fill `pts`, `rad`, `alp` and `age` for the first `count` points, then `commit(count)`. */
export class Ribbon {
  readonly mesh: THREE.Mesh;
  readonly pts: THREE.Vector3[] = [];
  readonly rad: Float32Array;
  readonly alp: Float32Array;
  readonly age: Float32Array;
  seed = Math.random() * 20;
  free = true;
  private pos: Float32Array;
  private nor: Float32Array;
  private data: Float32Array;
  private geo: THREE.BufferGeometry;

  constructor(readonly n: number, readonly sides: number) {
    const ring = sides + 1;
    this.rad = new Float32Array(n);
    this.alp = new Float32Array(n).fill(1);
    this.age = new Float32Array(n);
    for (let i = 0; i < n; i++) this.pts.push(new THREE.Vector3());
    this.pos = new Float32Array(n * ring * 3);
    this.nor = new Float32Array(n * ring * 3);
    this.data = new Float32Array(n * ring * 4);
    const uv = new Float32Array(n * ring * 2);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) for (let s = 0; s < ring; s++) {
      uv.set([i / (n - 1), s / sides], (i * ring + s) * 2);
      if (i < n - 1 && s < sides) {
        const a = i * ring + s, b = a + 1, c = a + ring, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aData', new THREE.BufferAttribute(this.data, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, flowMaterial('water'));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 7;
  }

  commit(count: number) {
    const { pts, sides, pos, nor, data } = this;
    const ring = sides + 1;
    if (count < 2) { this.mesh.visible = false; return; }
    let along = 0;
    for (let i = 0; i < count; i++) {
      const a = pts[Math.max(0, i - 1)], c = pts[Math.min(count - 1, i + 1)];
      _t.subVectors(c, a);
      const tl = _t.length();
      if (tl > 1e-6) _t.divideScalar(tl); else _t.set(0, 0, 1);
      if (i === 0) {
        _n.set(0, 1, 0);
        if (Math.abs(_t.y) > 0.92) _n.set(1, 0, 0);
      } else along += pts[i].distanceTo(pts[i - 1]);
      // carry the side vector along the tube so it never twists suddenly
      _n.addScaledVector(_t, -_n.dot(_t));
      if (_n.lengthSq() < 1e-8) _n.set(_t.y, _t.z, _t.x).addScaledVector(_t, -(_t.x * _t.y + _t.y * _t.z + _t.z * _t.x));
      _n.normalize();
      _b.crossVectors(_t, _n);
      const r = this.rad[i], p = pts[i];
      for (let s = 0; s < ring; s++) {
        const ang = (s / sides) * Math.PI * 2;
        const cs = Math.cos(ang), sn = Math.sin(ang);
        const nx = _n.x * cs + _b.x * sn, ny = _n.y * cs + _b.y * sn, nz = _n.z * cs + _b.z * sn;
        const j = (i * ring + s) * 3;
        pos[j] = p.x + nx * r; pos[j + 1] = p.y + ny * r; pos[j + 2] = p.z + nz * r;
        nor[j] = nx; nor[j + 1] = ny; nor[j + 2] = nz;
        const d = (i * ring + s) * 4;
        data[d] = this.alp[i]; data[d + 1] = this.seed; data[d + 2] = along; data[d + 3] = this.age[i];
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
    this.geo.attributes.aData.needsUpdate = true;
    this.geo.setDrawRange(0, (count - 1) * sides * 6);
    this.mesh.visible = true;
  }
}

export interface StreamOpts {
  style: FlowStyle;
  /** Seconds a bit of the stream lasts after leaving the hand. */
  life: number;
  /** Speed it leaves at (0 leaves a trail hanging where the hand was). */
  speed?: number;
  gravity?: number;
  drag?: number;
  /** Tube radius, and how many times wider it is by the end. */
  radius: number;
  grow?: number;
  /** Extra tubes that wind around the middle one, how far out, and how tightly. */
  strands?: number;
  spread?: number;
  twist?: number;
  spin?: number;
  /** Leave out the middle tube. */
  hollow?: boolean;
  points?: number;
  sides?: number;
  /** How strongly it has thinned/burnt out by the far end (0..1). */
  fade?: number;
  wobble?: number;
}

interface Parcel { p: THREE.Vector3; v: THREE.Vector3; age: number }

/** Something pouring out of a moving point: a jet, a whip, or the trail behind a shot. */
export class Stream {
  /** False once it has stopped and every last bit has faded. */
  alive = true;
  /** Cut the stream short at this distance (where it hits something). */
  cut = Infinity;
  /** Tip of the stream this frame. */
  readonly tip = new THREE.Vector3();
  private parcels: Parcel[] = [];
  private fed = false;
  private stopped = false;
  private nozzle = new THREE.Vector3();
  private dir = new THREE.Vector3(0, 0, -1);
  private ribbons: Ribbon[] = [];
  private centre: THREE.Vector3[] = [];
  private ages: Float32Array;
  private n: number;
  private phase = Math.random() * 6.28;
  private cutAge = Infinity;

  constructor(private flows: Flows, readonly o: StreamOpts) {
    this.n = o.points ?? 22;
    this.ages = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) this.centre.push(new THREE.Vector3());
    const count = (o.hollow ? 0 : 1) + (o.strands ?? 0);
    for (let i = 0; i < count; i++) this.ribbons.push(flows.ribbon(o.style, this.n, o.sides ?? 6));
  }

  /** Call every frame while it pours: where from and which way. */
  feed(origin: THREE.Vector3, dir?: THREE.Vector3) {
    this.nozzle.copy(origin);
    if (dir) this.dir.copy(dir);
    this.fed = true;
  }

  /** Let go: what is already out flies on and fades. */
  stop() { this.stopped = true; }

  update(dt: number, time: number) {
    const o = this.o, ps = this.parcels;
    const speed = o.speed ?? 0, g = o.gravity ?? 0, drag = o.drag ?? 0;
    const target = speed > 0 && this.cut < Infinity ? this.cut / speed : Infinity;
    this.cutAge = target === Infinity ? Infinity : this.cutAge === Infinity ? target : this.cutAge + (target - this.cutAge) * Math.min(1, dt * 14);
    const life = Math.min(o.life, this.cutAge);
    for (let i = ps.length - 1; i >= 0; i--) {
      const q = ps[i];
      q.age += dt;
      if (q.age > life) { ps.splice(i, 1); continue; }
      q.v.y -= g * dt;
      if (drag) q.v.multiplyScalar(Math.max(0, 1 - drag * dt));
      q.p.addScaledVector(q.v, dt);
    }
    const feeding = this.fed && !this.stopped;
    if (feeding) {
      const w = o.wobble ?? 0;
      const v = new THREE.Vector3().copy(this.dir).multiplyScalar(speed);
      if (w) v.x += (Math.random() - 0.5) * w, v.y += (Math.random() - 0.5) * w, v.z += (Math.random() - 0.5) * w;
      ps.push({ p: this.nozzle.clone(), v, age: 0 });
      if (ps.length > 90) ps.shift();
    }
    this.fed = false;
    if (ps.length < 2) {
      for (const r of this.ribbons) r.mesh.visible = false;
      if (!feeding && (this.stopped || ps.length === 0)) { if (this.stopped) this.dispose(); }
      return;
    }
    // sample the line of parcels at even ages, newest (at the hand) first
    const n = this.n;
    const young = ps[ps.length - 1].age, old = ps[0].age;
    let j = ps.length - 1;
    for (let k = 0; k < n; k++) {
      const age = young + ((old - young) * k) / (n - 1);
      while (j > 0 && ps[j - 1].age < age) j--;
      const a = ps[j], b = ps[Math.max(0, j - 1)];
      const span = b.age - a.age;
      const t = span > 1e-6 ? THREE.MathUtils.clamp((age - a.age) / span, 0, 1) : 0;
      this.centre[k].lerpVectors(a.p, b.p, t);
      this.ages[k] = age;
    }
    this.tip.copy(this.centre[n - 1]);
    const grow = o.grow ?? 1, fade = o.fade ?? 0.8;
    const strands = o.strands ?? 0, spread = o.spread ?? 0, twist = o.twist ?? 0, spin = o.spin ?? 0;
    const full = o.life;
    let ri = 0;
    const shape = (r: Ribbon, scale: number) => {
      for (let k = 0; k < n; k++) {
        const w = this.ages[k] / full, t = k / (n - 1);
        const head = Math.min(1, 0.25 + t * 6), tail = Math.min(1, (1 - t) * 5);
        r.rad[k] = o.radius * scale * (1 + (grow - 1) * w) * head * Math.min(1, tail + 0.15);
        r.alp[k] = Math.min(1, (1 - w) * 4) * Math.min(1, tail * 1.5) * Math.min(1, 0.4 + t * 8);
        r.age[k] = w * fade;
      }
    };
    if (!o.hollow) {
      const r = this.ribbons[ri++];
      for (let k = 0; k < n; k++) r.pts[k].copy(this.centre[k]);
      shape(r, 1);
      r.commit(n);
    }
    if (strands) {
      // wind the outer tubes around the middle one
      let dist = 0;
      _n.set(0, 1, 0);
      for (let s = 0; s < strands; s++) {
        const r = this.ribbons[ri + s];
        shape(r, o.hollow ? 1 : 0.6);
      }
      for (let k = 0; k < n; k++) {
        const a = this.centre[Math.max(0, k - 1)], c = this.centre[Math.min(n - 1, k + 1)];
        _t.subVectors(c, a);
        if (_t.lengthSq() > 1e-10) _t.normalize(); else _t.copy(this.dir);
        if (k > 0) dist += this.centre[k].distanceTo(this.centre[k - 1]);
        _n.addScaledVector(_t, -_n.dot(_t));
        if (_n.lengthSq() < 1e-8) _n.set(_t.y, _t.z, _t.x).addScaledVector(_t, -(_t.x * _t.y + _t.y * _t.z + _t.z * _t.x));
        _n.normalize();
        _b.crossVectors(_t, _n);
        const w = this.ages[k] / full;
        const R = spread * (1 - Math.exp(-4 * w)) * (0.6 + 0.4 * grow * w);
        for (let s = 0; s < strands; s++) {
          const ang = this.phase + (s / strands) * Math.PI * 2 + twist * dist - spin * time;
          this.ribbons[ri + s].pts[k].copy(this.centre[k]).addScaledVector(_n, Math.cos(ang) * R).addScaledVector(_b, Math.sin(ang) * R);
        }
      }
      for (let s = 0; s < strands; s++) this.ribbons[ri + s].commit(n);
    }
  }

  dispose() {
    if (!this.alive) return;
    this.alive = false;
    for (const r of this.ribbons) this.flows.release(r);
    this.ribbons.length = 0;
  }
}

export interface ClipOpts {
  style: FlowStyle;
  dur: number;
  delay?: number;
  points?: number;
  sides?: number;
  /** Where the point `t` (0..1 along the tube) is when the clip is `k` (0..1) of the way through. */
  path(t: number, k: number, out: THREE.Vector3): void;
  radius(t: number, k: number): number;
  alpha?(t: number, k: number): number;
  age?(t: number, k: number): number;
}

interface Clip { o: ClipOpts; t: number; r: Ribbon | null; n: number }

/** Owns every ribbon, hands them out, and animates the timed ones. */
export class Flows {
  time = 0;
  private pool = new Map<string, Ribbon[]>();
  private streams: Stream[] = [];
  private clips: Clip[] = [];
  private live = 0;

  constructor(private scene: THREE.Scene) {}

  setSun(dir: THREE.Vector3) { sunUniform.value.copy(dir).normalize(); }

  ribbon(style: FlowStyle, n = 22, sides = 6): Ribbon {
    const key = n + ':' + sides;
    let list = this.pool.get(key);
    if (!list) this.pool.set(key, (list = []));
    let r = list.find((x) => x.free);
    if (!r) {
      r = new Ribbon(n, sides);
      list.push(r);
      this.scene.add(r.mesh);
    }
    r.free = false;
    r.seed = Math.random() * 20;
    r.mesh.material = flowMaterial(style);
    r.mesh.renderOrder = style === 'water' || style === 'sand' || style === 'steam' ? 5 : 7;
    this.live++;
    return r;
  }

  release(r: Ribbon) {
    if (r.free) return;
    r.free = true;
    r.mesh.visible = false;
    this.live--;
  }

  /** How many ribbons are in use (for tests). */
  get active() { return this.live; }

  stream(o: StreamOpts) {
    const s = new Stream(this, o);
    this.streams.push(s);
    return s;
  }

  /** A ribbon that animates by itself and then goes away. */
  play(o: ClipOpts) {
    if (this.clips.length > 70) {
      const old = this.clips.shift()!;
      if (old.r) this.release(old.r);
    }
    this.clips.push({ o, t: -(o.delay ?? 0), r: null, n: o.points ?? 18 });
  }

  /** Drops every timed ribbon at once (when the world is rebuilt). */
  clearClips() {
    for (const c of this.clips) if (c.r) this.release(c.r);
    this.clips.length = 0;
  }

  update(dt: number) {
    this.time += dt;
    timeUniform.value = this.time;
    for (let i = this.streams.length - 1; i >= 0; i--) {
      const s = this.streams[i];
      if (s.alive) s.update(dt, this.time);
      if (!s.alive) this.streams.splice(i, 1);
    }
    for (let i = this.clips.length - 1; i >= 0; i--) {
      const c = this.clips[i], o = c.o;
      c.t += dt;
      if (c.t < 0) continue;
      const k = c.t / o.dur;
      if (k >= 1) {
        if (c.r) this.release(c.r);
        this.clips.splice(i, 1);
        continue;
      }
      const r = (c.r ??= this.ribbon(o.style, c.n, o.sides ?? 6));
      const n = c.n;
      for (let j = 0; j < n; j++) {
        const t = j / (n - 1);
        o.path(t, k, _p);
        r.pts[j].copy(_p);
        r.rad[j] = o.radius(t, k);
        r.alp[j] = o.alpha ? o.alpha(t, k) : Math.min(1, (1 - k) * 3);
        r.age[j] = o.age ? o.age(t, k) : k * 0.7;
      }
      r.commit(n);
    }
  }
}
