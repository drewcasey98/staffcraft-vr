import { dyed } from './dye';
import * as THREE from 'three';
import { noiseTexture } from './flow';
import { BURN } from './sprites';

/**
 * The solid parts of a blast: the ball of fire itself, and the front of
 * pushed air or force that runs outward from it. Both come from small pools.
 */
interface Ball { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; age: number; dur: number; from: number; to: number; rise: number; free: boolean }

const BALL_VERT = /* glsl */ `
  uniform sampler2D uNoise; uniform float uAge; uniform float uSeed;
  varying vec3 vDir; varying vec3 vN; varying vec3 vV; varying float vLump;
  void main() {
    vec3 d = normalize(position);
    vDir = d;
    // it boils: lumps swell out of it, and it pulls up into a cap as it climbs
    vec3 w = d * d;
    vec2 roll = vec2(uSeed, uSeed * 1.7 - uAge * 0.22);
    float n = texture2D(uNoise, d.xy * 0.34 + roll).r * w.z + texture2D(uNoise, d.zy * 0.34 + roll + 0.37).r * w.x + texture2D(uNoise, d.xz * 0.34 + roll.yx).r * w.y;
    vLump = n;
    float under = max(0.0, -d.y);
    vec3 p = d * (0.72 + n * 0.62) * vec3(1.0 - under * 0.42 * uAge, 1.0 + uAge * 0.12, 1.0 - under * 0.42 * uAge);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * d); vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;
const BALL_FRAG = /* glsl */ `
  uniform sampler2D uNoise; uniform vec3 uTint; uniform float uAge; uniform float uSeed; uniform float uSoot;
  varying vec3 vDir; varying vec3 vN; varying vec3 vV; varying float vLump;
  ${BURN}
  void main() {
    vec3 d = normalize(vDir), w = d * d;
    vec2 roll = vec2(uSeed * 1.3, uSeed - uAge * 0.4);
    float a = texture2D(uNoise, d.xy * 0.8 + roll).g * w.z + texture2D(uNoise, d.zy * 0.8 + roll + 0.21).g * w.x + texture2D(uNoise, d.xz * 0.8 + roll.yx).g * w.y;
    float c = texture2D(uNoise, d.xy * 1.9 - roll).b * w.z + texture2D(uNoise, d.zy * 1.9 - roll).b * w.x + texture2D(uNoise, d.xz * 1.9 + roll).b * w.y;
    float facing = max(0.0, dot(normalize(vN), normalize(vV)));
    float thick = vLump * 0.75 + a * 0.55 + c * 0.2;
    // fire shows in the folds between the lumps; the lumps themselves cool and blacken first
    float heat = clamp(0.98 - uAge * 1.22 + (a - 0.5) * 1.1 - (vLump - 0.5) * 0.9 * uAge + (c - 0.5) * 0.35, 0.0, 0.88);
    vec3 col = burn(uTint, heat) * (0.72 + 0.42 * facing);
    float soot = uSoot * (1.0 - smoothstep(0.02, 0.34, heat)) * smoothstep(0.2, 0.55, uAge);
    col = mix(col, vec3(0.03, 0.025, 0.022) * (0.6 + vLump + max(0.0, d.y) * 0.5), soot);
    // it wears through from the edge inward
    float hold = facing * 1.45 + thick * 0.95 - 0.78 - uAge * uAge * 1.75;
    float alpha = smoothstep(0.0, 0.9, hold);
    gl_FragColor = vec4(col * alpha, alpha * mix(0.8, 0.95, soot));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Fireballs {
  private balls: Ball[] = [];
  constructor(scene: THREE.Scene, n = 8) {
    const geo = new THREE.IcosahedronGeometry(1, 11);
    for (let i = 0; i < n; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uNoise: { value: noiseTexture() }, uTint: { value: new THREE.Color() }, uAge: { value: 0 }, uSeed: { value: 0 }, uSoot: { value: 1 } },
        vertexShader: BALL_VERT, fragmentShader: BALL_FRAG, transparent: true, depthWrite: false, fog: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 6;
      scene.add(mesh);
      this.balls.push({ mesh, age: 0, dur: 1, from: 0, to: 1, rise: 0, free: true });
    }
  }

  add(at: THREE.Vector3, tint: THREE.Color, size: number, dur: number, soot = 1, rise = size * 0.5) {
    // the oldest one gives way
    const b = this.balls.find((x) => x.free) ?? this.balls.reduce((p, q) => (q.age / q.dur > p.age / p.dur ? q : p));
    b.free = false; b.age = 0; b.dur = dur; b.from = size * 0.22; b.to = size; b.rise = rise;
    const u = b.mesh.material.uniforms;
    u.uTint.value.copy(dyed(tint)); u.uSeed.value = Math.random() * 9; u.uSoot.value = soot; u.uAge.value = 0;
    b.mesh.position.copy(at); b.mesh.scale.setScalar(b.from); b.mesh.rotation.y = Math.random() * 6.28; b.mesh.visible = true;
  }

  update(dt: number) {
    for (const b of this.balls) {
      if (b.free) continue;
      b.age += dt;
      const t = b.age / b.dur;
      if (t >= 1) { b.free = true; b.mesh.visible = false; continue; }
      // out in an instant, then it only rolls and climbs
      b.mesh.scale.setScalar(b.from + (b.to - b.from) * (1 - (1 - t) ** 4));
      b.mesh.position.y += b.rise * dt / b.dur * Math.min(1, t * 2.5);
      b.mesh.material.uniforms.uAge.value = t;
    }
  }
}

/** Rings that run outward (or in): a crisp leading edge with torn wisps trailing behind it. */
interface Front { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; age: number; dur: number; from: number; to: number; k: number; free: boolean }

export class Fronts {
  private fronts: Front[] = [];
  private geo: THREE.BufferGeometry;
  constructor(private scene: THREE.Scene) {
    const N = 56, ROWS = [0.42, 0.72, 0.9, 1], pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i <= N; i++) for (const r of ROWS) { const a = (i / N) * Math.PI * 2; pos.push(Math.cos(a) * r, Math.sin(a) * r, 0); uv.push(i / N, (r - 0.42) / 0.58); }
    const W = ROWS.length;
    for (let i = 0; i < N; i++) for (let k = 0; k < W - 1; k++) { const a = i * W + k; idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W); }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    this.geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    this.make().mesh.visible = false;
  }

  private make(): Front {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: noiseTexture() }, uColor: { value: new THREE.Color() }, uK: { value: 1 }, uAge: { value: 0 }, uSeed: { value: 0 } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise; uniform vec3 uColor; uniform float uK; uniform float uAge; uniform float uSeed; varying vec2 vUv;
        void main() {
          float n = texture2D(uNoise, vec2(vUv.x * 3.0 + uSeed, vUv.y * 0.32 - uAge * 0.5 + uSeed)).b;
          float n2 = texture2D(uNoise, vec2(vUv.x * 8.0 - uSeed, vUv.y * 0.6 - uAge * 0.8)).r;
          float r = vUv.y + (n2 - 0.5) * 0.1;
          float edge = (1.0 - smoothstep(0.965, 1.0, vUv.y)) * smoothstep(0.76, 0.95, r);
          float wisp = smoothstep(0.0, 0.85, r) * (1.0 - smoothstep(0.94, 1.0, vUv.y)) * smoothstep(0.45 + uAge * 0.3, 0.95, n * 0.7 + n2 * 0.4);
          float k = (edge * (0.35 + 0.65 * n) * (1.0 - uAge * 0.6) + wisp * 0.32) * uK;
          k = min(k, 0.8);
          // it veils what is behind it as much as it lights it up, so a pale one never glares
          gl_FragColor = vec4(uColor * k * 0.62, k * 0.42);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    const f = { mesh, age: 0, dur: 1, from: 0, to: 1, k: 1, free: true };
    this.fronts.push(f);
    return f;
  }

  add(at: THREE.Vector3, facing: THREE.Vector3, color: THREE.Color, from: number, to: number, dur: number, k: number) {
    const f = this.fronts.find((x) => x.free) ?? (this.fronts.length < 24 ? this.make() : this.fronts.reduce((p, q) => (q.age / q.dur > p.age / p.dur ? q : p)));
    f.free = false; f.age = 0; f.dur = dur; f.from = from; f.to = to; f.k = k;
    f.mesh.position.copy(at);
    f.mesh.lookAt(at.x + facing.x, at.y + facing.y, at.z + facing.z);
    f.mesh.scale.setScalar(Math.max(from, 0.001));
    f.mesh.visible = true;
    const u = f.mesh.material.uniforms;
    u.uColor.value.copy(dyed(color)); u.uSeed.value = Math.random(); u.uAge.value = 0; u.uK.value = k;
  }

  update(dt: number) {
    for (const f of this.fronts) {
      if (f.free) continue;
      f.age += dt;
      const t = f.age / f.dur;
      if (t >= 1) { f.free = true; f.mesh.visible = false; continue; }
      f.mesh.scale.setScalar(f.from + (f.to - f.from) * (1 - (1 - t) * (1 - t)));
      f.mesh.material.uniforms.uAge.value = t;
      f.mesh.material.uniforms.uK.value = f.k * (1 - t);
    }
  }
}
