import * as THREE from 'three';
import { MIRROR, skins } from './atlas';
import { airy } from './light';

/**
 * The rest of the city: towers out past where anybody can walk, all of them
 * drawn at once. Their windows are drawn by the shader, and after dark a good
 * many of them are lit.
 */
const LOTS: [number, number][] = [[11, 23.5], [42.5, 67]];
for (let s = 76; s < 480; s += 43) LOTS.push([s + 9, s + 34]);
const TINTS = ['#6f93a8', '#7fa4b0', '#8a98a8', '#5f7f8c', '#d8ccb4', '#cfc0a4', '#c4b8a4', '#a8644a', '#94523e', '#b8785a', '#9aa4ac'];

export class Skyline {
  private mesh: THREE.InstancedMesh | null = null;
  constructor(private scene: THREE.Scene) {}

  show(on: boolean) { if (this.mesh) this.mesh.visible = on; }

  /** `on`: this map has a city to go with it. */
  lay(on: boolean) {
    if (this.mesh) this.mesh.visible = on;
    if (!on || this.mesh) return;
    let seed = 97;
    const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const at: THREE.Matrix4[] = [], tints: THREE.Color[] = [], q = new THREE.Quaternion(), c = new THREE.Color();
    const put = (x: number, z: number, w: number, d: number, y: number, h: number, tint: THREE.Color) => { at.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y + h / 2, z), q, new THREE.Vector3(w, h, d))); tints.push(tint); };
    const tower = (x: number, z: number, w: number, d: number) => {
      const out = Math.hypot(x, z);
      if (Math.hypot(x + 88, z - 98) < 22) return; // (the wizard's tower stands here)
      const k = rand(), h = (18 + 34 * rand() + (k > 0.82 ? 60 * rand() : 0)) * (out < 130 ? 0.8 : 1) * (1 - 0.35 * Math.min(1, Math.max(0, (out - 260) / 260))), tint = c.set(TINTS[Math.floor(rand() * TINTS.length)]).multiplyScalar(0.85 + rand() * 0.3).clone();
      put(x, z, w, d, 0, h, tint);
      if (k > 0.45) { const s = 0.55 + rand() * 0.25; put(x, z, w * s, d * s, h, 4 + h * 0.3 * rand(), tint); if (k > 0.9) put(x, z, 0.9, 0.9, h, 24 + rand() * 14, tint); } else put(x + (rand() - 0.5) * w * 0.5, z + (rand() - 0.5) * d * 0.5, 3.4, 2.8, h, 2.4, tint);
    };
    LOTS.forEach(([x0, x1], i) => LOTS.forEach(([z0, z1], j) => {
      if (Math.max(i, j) < 2) return;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        // across the outer street the first row is really there, and these stand behind it
        const near = Math.max(i, j) === 2 && Math.min(i, j) < 2, a0 = near && i === 2 ? 104.5 : x0, b0 = near && j === 2 ? 104.5 : z0, w = x1 - a0, d = z1 - b0, out = Math.hypot(x0, z0);
        if (out > 430) continue;
        const nx = w > 20 && (out < 260 ? rand() < 0.8 : rand() < 0.3) ? 2 : 1, nz = d > 20 && (out < 260 ? rand() < 0.8 : rand() < 0.3) ? 2 : 1;
        for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) tower(sx * (a0 + (w * (a + 0.5)) / nx), sz * (b0 + (d * (b + 0.5)) / nz), w / nx - 0.5 - rand(), d / nz - 0.5 - rand());
      }
    }));
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uDark = skins.uDark;
      shader.vertexShader = 'varying vec3 vAt; varying vec3 vFlat; varying float vLot;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vAt = (instanceMatrix * vec4(position, 1.0)).xyz; vFlat = normal; vLot = fract(sin(dot(instanceMatrix[3].xz, vec2(12.9, 78.2))) * 437.5);`);
      shader.fragmentShader = `varying vec3 vAt; varying vec3 vFlat; varying float vLot; uniform float uDark; ${MIRROR}\n` + shader.fragmentShader
        .replace('#include <map_fragment>', /* glsl */ `
        float side = abs(vFlat.x) > 0.5 ? vAt.z : vAt.x, wall = step(abs(vFlat.y), 0.5), modern = step(vLot, 0.42);
        vec2 g = vec2(side / mix(2.4, 1.5, modern), vAt.y / 3.6), w = fwidth(g), f = fract(g), id = floor(g);
        float far = clamp(max(w.x, w.y) * 1.5 - 0.2, 0.0, 1.0);
        vec2 lo = mix(vec2(0.24, 0.24), vec2(0.06, 0.26), modern), hi = mix(vec2(0.76, 0.82), vec2(0.96, 0.98), modern);
        vec2 pane2 = smoothstep(lo - w, lo + w, f) * (1.0 - smoothstep(hi - w, hi + w, f));
        float pane = mix(pane2.x * pane2.y, (hi.x - lo.x) * (hi.y - lo.y), far) * wall;
        float dice = fract(sin(dot(id + vLot * 91.0, vec2(12.9, 78.2))) * 43.7);
        float lamp = mix(step(0.62, dice), 0.38, far) * pane;
        diffuseColor.rgb *= mix(1.0, 0.32, pane) * mix(1.0, 0.75, (1.0 - wall)) * (1.0 - 0.5 * uDark) * mix(0.6, 1.0, smoothstep(0.0, 26.0, vAt.y));`)
        .replace('#include <emissivemap_fragment>', /* glsl */ `
        totalEmissiveRadiance += mix(vec3(1.0, 0.72, 0.36), vec3(0.8, 0.9, 1.0), step(0.8, fract(dice * 17.0))) * lamp * uDark * (0.35 + 0.5 * fract(dice * 7.0));`)
        .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        #if NUM_HEMI_LIGHTS > 0
        { vec3 eyeD = normalize(vViewPosition), R = reflect(-eyeD, normalize(normal)) * mat3(viewMatrix);
          float F = (0.14 + 0.8 * pow(1.0 - max(dot(normal, eyeD), 0.0), 3.0)) * pane * mix(0.45, 1.0, modern);
          totalEmissiveRadiance += across(vAt, R, hemisphereLights[0].skyColor, hemisphereLights[0].groundColor) * F; }
        #endif`);
    };
    const m = (this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), airy(mat, 'skyline'), at.length));
    at.forEach((a, i) => { m.setMatrixAt(i, a); m.setColorAt(i, tints[i]); });
    m.frustumCulled = false; m.matrixAutoUpdate = false;
    this.scene.add(m);
  }
}
