import { dyed } from './dye';
import * as THREE from 'three';
import { noiseTexture } from './flow';
import { BURN } from './sprites';

/**
 * Surfaces made of light: balls of plasma, beams, blades, the disc around a
 * singularity, the fire that wraps something falling. All of them are cheap
 * shapes (a ball, a tube, a ring) with one or two looks into the noise, soft at
 * the edges so none of them reads as painted geometry.
 */
export type EnergyKind = 'orb' | 'beam' | 'blade' | 'disc' | 'wrap' | 'magma' | 'zone';
const KIND: Record<EnergyKind, number> = { orb: 0, beam: 1, blade: 2, disc: 3, wrap: 4, magma: 5, zone: 6 };
export const ENERGIES = Object.keys(KIND) as EnergyKind[];
export const energyClock = { value: 0 };

const VERT = /* glsl */ `
  varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec3 vW;
  void main() {
    vP = position;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
  #if KIND == 1
    vN = normalize(mat3(modelMatrix) * vec3(position.x, 0.0, position.z));
  #else
    vN = normalize(mat3(modelMatrix) * normalize(position));
  #endif
    vV = cameraPosition - w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const FRAG = /* glsl */ `
  uniform sampler2D uNoise; uniform vec3 uColor; uniform float uK; uniform float uNow; uniform vec3 uFrom;
  varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec3 vW;
  ${BURN}
  float ball(vec3 d, float scale, vec2 roll) {
    vec3 w = d * d;
    return texture2D(uNoise, d.xy * scale + roll).b * w.z + texture2D(uNoise, d.zy * scale + roll + 0.37).b * w.x + texture2D(uNoise, d.xz * scale + roll.yx).b * w.y;
  }
  void main() {
    float f = abs(dot(normalize(vN), normalize(vV)));
    vec3 col; float a; float cover = 0.0;
  #if KIND == 0
    // plasma: bright threads crawl over a deep, lit body
    vec3 d = normalize(vP);
    float n = ball(d, 0.55, vec2(uNow * 0.35, uNow * -0.28)), m = ball(d, 1.2, vec2(uNow * -0.5, uNow * 0.42));
    float heat = clamp(f * f * 0.72 + (n - 0.5) * 0.75 + (m - 0.5) * 0.45 + 0.12, 0.0, 0.92);
    // no outline: it thins into tongues and gaps well before its edge
    col = burn(uColor, heat); a = smoothstep(0.12, 0.95, f + (n - 0.5) * 0.9 + (m - 0.5) * 0.4); cover = 0.62;
  #elif KIND == 1
    // a beam: a white thread inside running light
    float turn = atan(vP.z, vP.x) / 6.2832;
    float n = texture2D(uNoise, vec2(vP.y * 0.05 - uNow * 3.2, turn * 2.0 + uNow * 0.3)).b;
    float m = texture2D(uNoise, vec2(vP.y * 0.16 - uNow * 5.0, turn * 3.0 - uNow * 0.5)).r;
    float core = pow(f, 7.0);
    col = mix(uColor * (0.45 + n * 0.9 + m * 0.35), vec3(1.0), core * 0.65); a = pow(f, 1.4) * (0.5 + 0.5 * n) + core * 0.4;
  #elif KIND == 2
    // the sweep of a blade: torn streaks that race outward from the hand and thin with distance
    vec3 out3 = vW - uFrom; float d = length(out3), turn = atan(out3.z, out3.x) * 3.0 + out3.y / max(d, 0.1) * 9.0;
    float n = texture2D(uNoise, vec2(turn * 1.3, d * 0.012 - uNow * 1.8)).b, m = texture2D(uNoise, vec2(turn * 4.1, d * 0.035 - uNow * 3.0)).r;
    a = (smoothstep(0.45, 1.0, n * 0.75 + m * 0.45) * 0.9 + 0.12) * smoothstep(0.0, 1.5, d) / (1.0 + d * 0.012);
    col = mix(uColor, vec3(1.0), smoothstep(0.75, 1.15, n * 0.75 + m * 0.45) * 0.6);
  #elif KIND == 3
    // matter winding into a hole
    float r = length(vP.xy), turn = atan(vP.y, vP.x) / 6.2832;
    float s = turn * 2.0 + log(r) * 1.1 - uNow * 0.55;
    float n = texture2D(uNoise, vec2(s, r * 0.24 + uNow * 0.1)).b, m = texture2D(uNoise, vec2(s * 2.0 + 0.3, r * 0.5)).r;
    float inner = (1.0 - smoothstep(1.35, 3.2, r));
    a = (1.0 - smoothstep(2.5, 3.2, r)) * smoothstep(1.02, 1.18, r) * (0.25 + 1.3 * smoothstep(0.35, 0.95, n * 0.75 + m * 0.4)) * (0.45 + inner);
    col = mix(uColor, vec3(1.0, 0.88, 1.0), inner * inner * smoothstep(0.4, 0.9, n) * 0.85);
  #elif KIND == 5
    // a crust of cinder with fire in its cracks
    vec3 d = normalize(vP);
    float n = ball(d, 0.8, vec2(0.0)), m = ball(d, 2.1, vec2(0.2)), g = ball(d, 5.0, vec2(0.6));
    float crack = smoothstep(0.72, 0.98, n * 0.7 + m * 0.4) + smoothstep(0.86, 1.0, m) * 0.5;
    float heat = clamp(crack * (0.75 + 0.25 * sin(uNow * 7.0 + n * 12.0)) + (1.0 - f) * 0.45 + max(0.0, -normalize(vN).y) * 0.5 * n, 0.0, 1.0);
    col = mix(vec3(0.05, 0.035, 0.03) * (0.5 + m + g * 0.8), burn(uColor, heat), smoothstep(0.12, 0.45, heat)); a = 1.0; cover = 1.0;
  #elif KIND == 6
    // a mark on the ground: a bright rim, a ring of ticks turning inside it, and a glow that fills it as time runs out
    float r = length(vP.xz), turn = atan(vP.z, vP.x) / 6.2832;
    float n = texture2D(uNoise, vec2(turn * 4.0 + uNow * 0.06, r * 0.7 - uNow * 0.12)).r;
    float rim = (1.0 - smoothstep(0.004, 0.022, abs(r - 0.972))) + (1.0 - smoothstep(0.003, 0.012, abs(r - 0.86))) * 0.55;
    float tick = (1.0 - smoothstep(0.36, 0.42, abs(fract(turn * 36.0 - uNow * 0.7) - 0.5))) * (1.0 - smoothstep(0.02, 0.03, abs(r - 0.915))) * step(0.3, fract(turn * 4.0 - uNow * 0.078));
    float glow = smoothstep(0.55, 1.0, r) * step(r, 0.972) * (0.05 + 0.1 * n);
    float full = uFrom.x > 0.0 ? (1.0 - smoothstep(0.0, 0.03, r - uFrom.x)) * (0.12 + 0.2 * n + 0.45 * (1.0 - smoothstep(0.0, 0.1, abs(r - uFrom.x)))) : 0.0;
    a = rim * 0.75 + tick * 0.55 + glow + full * 0.6; col = mix(uColor, vec3(1.0), rim * 0.15) * 0.85; cover = 0.55;
  #else
    // fire that hugs the edges of something falling
    vec3 d = normalize(vP);
    float n = ball(d, 0.7, vec2(uNow * 0.5, uNow * 0.8)), m = ball(d, 1.6, vec2(-uNow * 0.9, uNow * 1.1));
    float body = (1.0 - f) * 0.95 + n * 0.6 + m * 0.25 - 0.62;
    a = smoothstep(0.0, 0.5, body) * smoothstep(0.0, 0.28, f); col = burn(uColor, clamp(body * 1.1 + 0.1, 0.0, 1.0)); cover = 0.6;
  #endif
    a *= uK;
    gl_FragColor = vec4(col * a, min(1.0, a) * cover);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** A flat disc, one metre in radius, for marks on the ground. */
export const zoneGeometry = () => new THREE.CircleGeometry(1, 56).rotateX(-Math.PI / 2);

/** `uK` is how strongly it shows; `uColor` its colour. Each material is its own, but they share their programs. */
export function energyMaterial(kind: EnergyKind, color: THREE.ColorRepresentation, k = 1) {
  const solid = kind === 'magma';
  return new THREE.ShaderMaterial({
    defines: { KIND: KIND[kind] },
    uniforms: { uNoise: { value: noiseTexture() }, uColor: { value: dyed(new THREE.Color(color)).clone() }, uK: { value: k }, uNow: energyClock, uFrom: { value: new THREE.Vector3() } },
    vertexShader: VERT, fragmentShader: FRAG, transparent: !solid, depthWrite: solid, fog: false, side: kind === 'orb' || kind === 'wrap' || solid ? THREE.FrontSide : THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}
