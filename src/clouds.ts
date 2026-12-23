import * as THREE from 'three';
import { noiseTexture } from './flow';

/**
 * Soft clouds. A cloud is a heap of round puffs, each a flat card that always
 * faces you and is shaded as if it were a ball: lit from the side the sun is
 * on, blue underneath, with its rim eaten away by noise that belongs to the
 * place and not to the card, so that both eyes see the same wisps.
 */
export interface Puff { x: number; y: number; z: number; r: number; /** Where in the whole cloud: -1 at the foot, 1 at the crown. */ h: number; dark: number; alpha: number; seed: number }

export class Puffs {
  readonly mesh: THREE.Mesh;
  /** Filled anew every frame. */
  readonly list: Puff[] = [];
  readonly u = { uNoise: { value: noiseTexture() }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uLit: { value: new THREE.Color('#ffffff') }, uShade: { value: new THREE.Color('#8fa4cc') }, uGrain: { value: 1 }, uTime: { value: 0 }, uFlash: { value: 0 }, uAir: { value: new THREE.Color('#d3e2f4') }, uStuff: { value: null as THREE.Texture | null } };
  private at: THREE.InstancedBufferAttribute;
  private look: THREE.InstancedBufferAttribute;
  private geo: THREE.InstancedBufferGeometry;

  /** `open`: out in the open sky, a long way off, seen through the air (rather than over a table). */
  constructor(scene: THREE.Object3D, readonly max: number, open = false) {
    const g = this.geo = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('aAt', this.at); g.setAttribute('aLook', this.look);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.u,
      vertexShader: /* glsl */ `
        attribute vec4 aAt, aLook; varying vec2 vP; varying vec3 vX, vY, vZ; varying vec4 vLook; varying vec4 vAt;
        void main() {
          vec3 z = normalize(cameraPosition - aAt.xyz), x = normalize(cross(vec3(0.0, 1.0, 0.0), z) + vec3(1e-4, 0.0, 0.0)), y = cross(z, x);
          vP = position.xy; vX = x; vY = y; vZ = z; vLook = aLook; vAt = aAt;
          gl_Position = projectionMatrix * viewMatrix * vec4(aAt.xyz + (x * position.x + y * position.y) * aAt.w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${open ? 'precision highp sampler3D; uniform sampler3D uStuff;' : ''}
        uniform sampler2D uNoise; uniform vec3 uSun, uLit, uShade; uniform float uGrain, uTime, uFlash; uniform vec3 uAir;
        varying vec2 vP; varying vec3 vX, vY, vZ; varying vec4 vLook, vAt;
        void main() {
          float r2 = dot(vP, vP); if (r2 > 1.0) discard;
          vec3 n = vX * vP.x + vY * vP.y + vZ * sqrt(1.0 - r2);
          vec3 w = (vAt.xyz * 0.35 + n * vAt.w) * uGrain + vLook.w * 7.0;
          vec4 a = texture2D(uNoise, w.xy * 0.21 + w.z * vec2(0.13, 0.05) + uTime * 0.004), b = texture2D(uNoise, w.zy * 0.47 + w.x * vec2(0.11, 0.23) - uTime * 0.007);
          float lump = a.r * 0.62 + b.g * 0.38;
          ${open ? `vec3 at = w * 0.13 + uTime * vec3(0.0011, -0.0016, 0.0007);
          vec4 big = texture(uStuff, at), fine = texture(uStuff, at * 2.7 + 0.3), tiny = texture(uStuff, at * 6.1);
          lump = -0.12 + big.r * 0.5 + fine.g * 0.55 + tiny.g * 0.36; a.g = fine.r; b.r = big.a;` : ''}
          float d = (1.0 - sqrt(r2)) * 1.75 + (lump - 0.55) * ${open ? '1.9' : '1.25'};
          float alpha = smoothstep(0.02, ${open ? '0.75' : '0.5'}, d) * (1.0 - smoothstep(0.8, 1.0, r2)) * vLook.z;
          if (alpha < 0.008) discard;
          n = normalize(n${open ? ' * 0.55 + vec3(0.0, vLook.x * 1.1 + 0.1, 0.0)' : ''} + (vX * (a.g - 0.5) + vY * (b.r - 0.5)) * 1.1);
          float light = clamp(dot(n, uSun) * 0.55 + 0.45 + (lump - 0.5) * 0.45, 0.0, 1.0), up = clamp(n.y * 0.35 + vLook.x * 0.4 + 0.5, 0.0, 1.0);
          vec3 c = mix(uShade * mix(0.72, 1.06, up), uLit, smoothstep(0.12, 0.85, light * mix(0.72, 1.12, up)));
          // the thin edge toward the sun is lit right through
          c += uLit * 0.22 * pow(max(0.0, dot(-vZ, uSun)), 3.0) * (1.0 - smoothstep(0.1, 0.8, d));
          c = mix(c, c * vec3(0.36, 0.4, 0.5), vLook.y);
          c += vec3(0.75, 0.8, 1.0) * uFlash * vLook.y * (0.4 + lump);
          ${open ? `float off = distance(vAt.xyz, cameraPosition);
          c = mix(c, uAir, smoothstep(120.0, 900.0, off) * 0.55);
          alpha *= smoothstep(vAt.w * 0.35, vAt.w * 1.3, off); // (nobody flies into a flat card)` : ''}
          gl_FragColor = vec4(c, alpha);
          ${open ? '#include <tonemapping_fragment>\n#include <colorspace_fragment>' : ''}
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 7; this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Lays out what is in the list, the farthest first. */
  show(eye: THREE.Vector3) {
    const l = this.list;
    this.mesh.visible = l.length > 0;
    if (!l.length) return;
    const far = (p: Puff) => (p.x - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.z - eye.z) ** 2;
    l.sort((a, b) => far(b) - far(a));
    const n = this.geo.instanceCount = Math.min(this.max, l.length);
    for (let i = 0; i < n; i++) { const p = l[l.length - n + i]; this.at.setXYZW(i, p.x, p.y, p.z, p.r); this.look.setXYZW(i, p.h, p.dark, p.alpha, p.seed); }
    this.at.needsUpdate = this.look.needsUpdate = true;
  }
}

/** The puffs of one cloud, about its middle, for a cloud one across. Flat below, heaped above. */
export function heap(count: number, rnd = Math.random): Omit<Puff, 'dark' | 'alpha'>[] {
  const out: Omit<Puff, 'dark' | 'alpha'>[] = [];
  for (let i = 0; i < count; i++) {
    // the first few are the body, the rest sit round it
    const k = i / count, a = i * 2.4 + rnd() * 0.8, d = 0.12 + 0.34 * Math.sqrt(k), y = i < count * 0.35 ? 0.02 : (rnd() * 0.75 - 0.16) * (0.34 - d * 0.35);
    out.push({ x: Math.cos(a) * d, z: Math.sin(a) * d * 0.72, y, r: (0.3 - k * 0.13) * (0.85 + rnd() * 0.3), h: THREE.MathUtils.clamp(y * 6, -1, 1), seed: rnd() });
  }
  return out;
}
