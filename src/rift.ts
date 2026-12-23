import * as THREE from 'three';
import type { Stage } from './stage';
import type { Piece } from './pieces';
import type { Room } from './room';
import type { Doorway } from './imps';
import { noiseTexture } from './flow';

/**
 * A hole in the wall of your own room, with somewhere else behind it: the
 * Hollow, where rocks hang in the light of a dead sun. While it is open there
 * is nothing else outside the house either, so any other hole you make in it
 * looks out on the same place.
 *
 * Nothing here is a picture. The wall blocks are taken out, a sheet with a torn
 * hole in it stands in for them (it draws nothing, so the camera view of the
 * real wall shows), and the Hollow is really there behind it: lean, and you see
 * round the edge.
 */
const EDGE = /* glsl */ `
  uniform sampler2D uNoise; uniform vec2 uOpen; uniform float uTime, uSeed;
  // how far outside the torn edge a point on the wall is (negative: in the hole)
  float rim(vec2 p) {
    float a = atan(p.y, p.x); vec2 c = vec2(cos(a), sin(a));
    float n = texture2D(uNoise, c * 0.23 + uSeed).r * 0.7 + texture2D(uNoise, c * 0.9 + uSeed * 1.7).b * 0.3;
    float jag = pow(abs(sin(a * 4.5 + n * 9.0)), 5.0) * 0.16;
    return length(p / max(uOpen, vec2(0.001))) - (0.72 + 0.5 * n - jag + 0.012 * sin(uTime * 1.7 + a * 3.0));
  }`;
const AIR = /* glsl */ `
  uniform vec3 uDead; uniform float uGlow;
  vec3 air(vec3 d) {
    float h = d.y;
    vec3 c = mix(vec3(0.030, 0.018, 0.085), vec3(0.085, 0.045, 0.21), smoothstep(-0.5, 0.7, h));
    c += vec3(0.01, 0.13, 0.16) * exp(-pow((h + 0.42) * 2.4, 2.0));
    float near = max(0.0, dot(d, uDead));
    return c * 0.55 + vec3(0.30, 0.08, 0.20) * pow(near, 9.0) * 0.42 + vec3(0.8, 0.36, 0.26) * pow(near, 46.0) * 0.24;
  }`;

const rnd = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

/** A hanging rock: flat enough on top to stand on, drawn out to a root below. One metre across. */
function rock(seed: number, tall: number, rough = 0.3) {
  const r = rnd(seed), RINGS = 11, SEG = 20, pos: number[] = [], idx: number[] = [], ph = Array.from({ length: 6 }, () => r() * 6.283);
  const wob = (a: number, t: number) => Math.sin(a * 2 + ph[0] + t * 3) * 0.4 + Math.sin(a * 3 + ph[1] - t * 5) * 0.3 + Math.sin(a * 5 + ph[2] + t * 9) * 0.2 + Math.sin(a * 9 + ph[3] - t * 13) * 0.12;
  for (let j = 0; j <= RINGS; j++) for (let i = 0; i < SEG; i++) {
    const a = (i / SEG) * 6.2832, top = j < 3, t = top ? 0 : (j - 3) / (RINGS - 3), rad = top ? [0.0, 0.3, 0.47][j] : 0.5 * Math.pow(1 - t, 0.75) * (1 - 0.25 * Math.sin(t * 7 + ph[4])) + 0.012;
    const k = 1 + wob(a, t) * rough * (top ? 0.6 * (j / 2) : 1);
    pos.push(Math.cos(a) * rad * k, top ? 0.035 * wob(a, j) * (j ? 1 : 0) - (j === 2 ? 0.02 : 0) : -0.05 - tall * Math.pow(t, 1.2) + 0.05 * wob(a * 2, t), Math.sin(a) * rad * k);
  }
  for (let j = 0; j < RINGS; j++) for (let i = 0; i < SEG; i++) { const a = j * SEG + i, b = j * SEG + (i + 1) % SEG; idx.push(a, b, a + SEG, b, b + SEG, a + SEG); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export class Rift {
  on = false;
  /** How far open it is, and how far it should be (1: as tall as a person). */
  open = 0;
  want = 0;
  /** Its middle on the wall, the way into the room, and the way along the wall. */
  readonly at = new THREE.Vector3(); readonly into = new THREE.Vector3(0, 0, 1); readonly side = new THREE.Vector3(1, 0, 0);
  /** Hides the land outside, or brings it back. */
  onAlone: (on: boolean) => void = () => {};
  private readonly hollow = new THREE.Group();
  private readonly wall = new THREE.Group();
  private readonly u: Record<string, THREE.IUniform>;
  private readonly sheet: THREE.Mesh; private readonly tear: THREE.Mesh; private readonly shards: THREE.InstancedMesh;
  private readonly bits: { a: number; r: number; z: number; s: number; p: number; q: THREE.Quaternion; ax: THREE.Vector3 }[] = [];
  private veiled: Piece[] = [];
  private away: Piece[] = [];
  private time = 0; private hum = 0; private flash = 0;
  private readonly m = new THREE.Matrix4(); private readonly v = new THREE.Vector3(); private readonly q = new THREE.Quaternion(); private readonly s = new THREE.Vector3();
  floorY = 0;

  constructor(private stage: Stage, private room: Room) {
    const u = this.u = { uNoise: { value: noiseTexture() }, uOpen: { value: new THREE.Vector2(0, 0) }, uTime: { value: 0 }, uSeed: { value: 0.37 }, uDead: { value: new THREE.Vector3(0, 0, -1) }, uGlow: { value: 0 }, uTurn: { value: new THREE.Matrix3() }, uPlane: { value: new THREE.Vector4() } };
    const quad = new THREE.PlaneGeometry(1, 1);
    // the wall that is left: a hole onto the camera, with a hole in it
    this.sheet = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      uniforms: u, side: THREE.DoubleSide, blending: THREE.NoBlending,
      vertexShader: 'varying vec2 vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = vec2(position.x * length(modelMatrix[0].xyz), position.y * length(modelMatrix[1].xyz)); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `${EDGE} uniform vec2 uShift; varying vec2 vP; void main() { if (rim(vP + uShift) < 0.0) discard; gl_FragColor = vec4(0.0); }`,
    }));
    (this.sheet.material as THREE.ShaderMaterial).uniforms = { ...u, uShift: { value: new THREE.Vector2() } };
    // the tear: a burning edge, and cracks running out into the real wall
    this.tear = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vP; void main() { vP = vec2(position.x * length(modelMatrix[0].xyz), position.y * length(modelMatrix[1].xyz)); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }',
      fragmentShader: `${EDGE} uniform float uGlow; varying vec2 vP;
        void main() {
          float d = rim(vP) * max(uOpen.x, 0.12), n = texture2D(uNoise, vP * 0.55 + vec2(uTime * 0.02, 0.0)).r, f = texture2D(uNoise, vP * 1.9 - vec2(0.0, uTime * 0.09)).b;
          float a = atan(vP.y, vP.x);
          float burn = (1.0 - smoothstep(0.0, 0.075 + 0.05 * f, abs(d + 0.012)));
          float core = (1.0 - smoothstep(0.0, 0.022, abs(d)));
          // cracks follow the narrow valleys of the noise, and reach a bit further where it is loud
          float crack = (1.0 - smoothstep(0.0, 0.035, abs(texture2D(uNoise, vP * 0.42 + 0.3).r - 0.5))) + 0.7 * (1.0 - smoothstep(0.0, 0.03, abs(texture2D(uNoise, vP * 0.8 + 0.7).b - 0.5)));
          float reach = (1.0 - smoothstep(0.02, 0.5, d)) * step(0.0, d), halo = (1.0 - smoothstep(0.0, 0.62, length(vP / max(uOpen, vec2(0.12))) - 0.95)) * step(0.0, d);
          float line = min(1.0, crack) * reach;
          vec3 hot = mix(vec3(0.42, 0.16, 0.95), vec3(0.45, 0.95, 1.0), clamp(burn * 0.8 + n * 0.3 - 0.2, 0.0, 1.0));
          vec3 c = mix(vec3(0.05, 0.02, 0.10), hot, clamp(burn * 1.4 + line * (0.45 + 0.55 * sin(uTime * 2.0 + d * 14.0)), 0.0, 1.0));
          c = mix(c, vec3(0.93, 0.97, 1.0), core * 0.75 + uGlow * burn * 0.4);
          float alpha = max(max(burn, core), max(line * 0.85, halo * halo * 0.4 * (0.6 + 0.4 * n)));
          alpha *= smoothstep(0.0, 0.05, uOpen.y);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(c, alpha);
        }`,
    }));
    this.tear.renderOrder = 9;
    // bits of the wall that have not made up their minds which way to fall
    const r = rnd(77), N = 34;
    const chip = new THREE.IcosahedronGeometry(1, 0); chip.scale(1, 0.7, 0.45);
    this.shards = new THREE.InstancedMesh(chip, new THREE.MeshStandardMaterial({ color: '#d9d2c6', roughness: 0.95, flatShading: true }), N);
    this.shards.frustumCulled = false;
    for (let i = 0; i < N; i++) this.bits.push({ a: r() * 6.283, r: 0.92 + r() * 0.3, z: (r() - 0.62) * 0.9, s: 0.018 + r() ** 3 * 0.075, p: r() * 6.283, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6)), ax: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize() });
    this.wall.add(this.sheet, this.tear, this.shards);
    this.furnish();
    this.wall.visible = this.hollow.visible = false;
    stage.scene.add(this.wall, this.hollow);
  }

  /** Everything behind it. The way out of the wall is -z, and the floor of the room is at 0. */
  private furnish() {
    const u = this.u, H = this.hollow, r = rnd(4242);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(180, 48, 32), new THREE.ShaderMaterial({
      uniforms: u, side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vD; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vD = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform sampler2D uNoise; uniform float uTime; uniform mat3 uTurn; ${AIR} varying vec3 vD;
        float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vD), c = air(d), l = uTurn * d;
          // clouds of dust, lit from inside
          vec2 q = l.xy / (1.4 + abs(l.z)); float n = texture2D(uNoise, q * 0.55 + 0.1).r, m = texture2D(uNoise, q * 1.7 + vec2(uTime * 0.002, 0.0)).b;
          float cloud = smoothstep(0.42, 0.85, n * 0.75 + m * 0.35);
          c += mix(vec3(0.20, 0.05, 0.30), vec3(0.04, 0.26, 0.34), smoothstep(-0.2, 0.5, l.y + n * 0.5 - 0.3)) * cloud * 0.36;
          // stars
          vec3 g = l * 90.0, id = floor(g); float h = hash(id);
          vec3 o = fract(g) - 0.5; float star = step(0.985, h) * (1.0 - smoothstep(0.0, 0.28, length(o - (vec3(hash(id + 1.0), hash(id + 2.0), hash(id + 3.0)) - 0.5) * 0.4)));
          c += vec3(0.8, 0.88, 1.0) * star * (0.35 + 0.35 * sin(uTime * (1.0 + h * 40.0) * 0.6 + h * 90.0)) * (1.0 - cloud * 0.6);
          // the dead sun: a black disc with fire round it
          float ang = acos(clamp(dot(d, uDead), -1.0, 1.0)), R = 0.125;
          vec3 e = d - uDead * dot(d, uDead); float a = atan(dot(e, normalize(cross(uDead, vec3(0.0, 1.0, 0.0)))), e.y);
          float ray = texture2D(uNoise, vec2(cos(a), sin(a)) * 0.35 + 0.5 + uTime * 0.004).r * 0.6 + texture2D(uNoise, vec2(cos(a), sin(a)) * 1.1 + uTime * 0.007).b * 0.4;
          float out1 = max(0.0, ang - R);
          c += vec3(1.0, 0.62, 0.52) * exp(-out1 * (24.0 - 17.0 * ray)) * 0.62 * step(R, ang) + vec3(1.0, 0.86, 0.78) * exp(-out1 * 90.0) * 0.6 * step(R, ang);
          c *= mix(0.05, 1.0, smoothstep(R - 0.004, R + 0.002, ang));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    dome.renderOrder = -2; dome.frustumCulled = false; H.add(dome);

    const stone = new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: /* glsl */ `
        varying vec3 vW, vN, vL; varying float vUp;
        void main() {
          mat4 m = modelMatrix;
          #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
          #endif
          vec4 w = m * vec4(position, 1.0); vW = w.xyz; vL = position * length(m[0].xyz) + m[3].xyz * 0.13; vN = normalize(mat3(m) * normal); vUp = position.y;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise; uniform float uTime; ${AIR} varying vec3 vW, vN, vL; varying float vUp;
        vec4 tri(vec3 p, vec3 b) { return texture2D(uNoise, p.zy) * b.x + texture2D(uNoise, p.xz) * b.y + texture2D(uNoise, p.xy) * b.z; }
        uniform vec4 uPlane;
        void main() {
          if (dot(vW, uPlane.xyz) > uPlane.w) discard; // (none of it comes into the room)
          vec3 N = normalize(vN), b = pow(abs(N), vec3(4.0)); b /= b.x + b.y + b.z;
          vec4 big = tri(vL * 0.11, b), fine = tri(vL * 0.55, b), tiny = tri(vL * 2.3, b);
          // the grain leans the surface about
          N = normalize(N + (vec3(fine.r, big.b, fine.b) - 0.5) * 0.85 + (tiny.rgb - 0.5) * 0.35);
          vec3 V = cameraPosition - vW; float far = length(V); V /= far;
          float sun = max(0.0, dot(N, uDead)), back = 0.5 + 0.5 * N.y, layer = smoothstep(0.35, 0.65, tri(vec3(vL.x * 0.05, vL.y * 0.9, vL.z * 0.05), b).r);
          vec3 c = mix(vec3(0.085, 0.07, 0.16), vec3(0.27, 0.22, 0.38), fine.r * 0.6 + layer * 0.4) * (0.55 + 0.6 * tiny.b);
          float grit = tri(vL * 7.0, b).b, moss = smoothstep(0.6, 0.95, vN.y + (tiny.b - 0.5) * 0.7 + (fine.b - 0.5) * 0.35);
          c *= 0.72 + 0.56 * grit;
          c = mix(c, mix(vec3(0.02, 0.10, 0.11), vec3(0.07, 0.30, 0.25), tiny.r * 0.6 + grit * 0.5), moss * 0.85);
          vec3 lit = c * (vec3(0.20, 0.20, 0.42) * back + vec3(0.03, 0.22, 0.26) * (1.0 - back) + vec3(1.35, 0.68, 0.58) * sun);
          lit += vec3(0.95, 0.45, 0.42) * pow(1.0 - max(0.0, dot(N, V)), 3.0) * (0.1 + 0.6 * max(0.0, dot(-V, uDead)));
          // something bright runs in the cracks
          float vein = (1.0 - smoothstep(0.0, 0.028, abs(big.r * 0.6 + fine.r * 0.4 - 0.5))) * (1.0 - moss);
          lit += vec3(0.30, 0.16, 0.95) * vein * (0.7 + 0.4 * sin(uTime * 1.3 + vL.y * 0.8 + vL.x * 0.4));
          lit = mix(lit, air(-V), 1.0 - exp(-far * 0.011));
          gl_FragColor = vec4(lit, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const shapes = [rock(3, 0.95), rock(11, 1.5), rock(23, 0.6, 0.4), rock(31, 2.1, 0.35)], put: THREE.Matrix4[][] = shapes.map(() => []), top: [THREE.Vector3, number][] = [];
    const add = (k: number, x: number, y: number, z: number, w: number, h = w, turn = r() * 6.28, tilt = 0.08) => {
      put[k].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * tilt, turn, (r() - 0.5) * tilt)), new THREE.Vector3(w, h, w * (0.8 + r() * 0.4)))); top.push([new THREE.Vector3(x, y, z), w]);
    };
    // the ledge under the hole, and the stones that lead up to it
    add(2, 0, 0.09, -1.95, 6.4, 2.6, 0.4, 0);
    for (const [x, y, z, w] of [[0.7, -0.75, -5.2, 2.6], [-0.9, -1.45, -8.1, 2.4], [0.5, -2.3, -11.2, 2.9], [-0.6, -3.3, -14.8, 3.4]]) add(1, x, y, z, w, w * 0.9, undefined, 0.05);
    add(0, -1, -5.2, -24, 16, 13, 1, 0.02);
    for (let i = 0; i < 74; i++) {
      // most of them where the hole looks, some of them everywhere
      const a = i < 48 ? (r() - 0.5) * 2.1 : r() * 6.283, d = 13 + 112 * r() ** 0.8, w = (1.2 + r() ** 2.2 * 13) * (0.5 + d / 90), y = (r() - 0.5) * d * 0.75 - 2;
      const x = Math.sin(a) * d, z = -Math.cos(a) * d;
      if (Math.abs(x) < w * 0.7 + 3 && z < 0 && y > -5 && y < 8 && d < 60) continue; // (keep the view of the sun)
      add(Math.floor(r() * 4), x, y, z, w, w * (0.7 + r() * 0.9));
    }
    shapes.forEach((g, k) => { const mesh = new THREE.InstancedMesh(g, stone, put[k].length); put[k].forEach((m, i) => mesh.setMatrixAt(i, m)); mesh.frustumCulled = false; H.add(mesh); });

    // crystals, in clumps
    const spike = new THREE.CylinderGeometry(0.0, 0.5, 1, 6, 1); spike.translate(0, 0.5, 0);
    const grown: THREE.Matrix4[] = [], up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3();
    const clump = (at: THREE.Vector3, w: number, spread: number) => { for (let i = 0; i < 6; i++) { const a = r() * 6.283, k = r() ** 1.5; d.set(Math.cos(a) * k * 0.8, 1, Math.sin(a) * k * 0.8).normalize(); grown.push(new THREE.Matrix4().compose(at.clone().add(new THREE.Vector3(Math.cos(a) * spread * k, -0.05 * w, Math.sin(a) * spread * k)), new THREE.Quaternion().setFromUnitVectors(up, d), new THREE.Vector3(w * (0.22 + 0.16 * r()), w * (1.3 - k * 0.8), w * (0.22 + 0.16 * r())))); } };
    clump(new THREE.Vector3(1.45, 0.04, -2.4), 0.55, 0.3); clump(new THREE.Vector3(-1.6, 0.04, -1.7), 0.42, 0.25); clump(new THREE.Vector3(-1.2, 0, -3.3), 0.3, 0.3);
    for (const [p, w] of top.slice(1)) if (r() < 0.55) { const a = r() * 6.28; clump(p.clone().add(new THREE.Vector3(Math.cos(a) * w * 0.28, 0, Math.sin(a) * w * 0.28)), w * (0.12 + r() * 0.16), w * 0.09); }
    const glass = new THREE.InstancedMesh(spike, new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: 'varying vec3 vN, vW; varying float vY, vK; void main() { mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(m) * (normal / vec3(dot(m[0].xyz, m[0].xyz), dot(m[1].xyz, m[1].xyz), dot(m[2].xyz, m[2].xyz)))); vY = position.y; vK = fract(instanceMatrix[3].x * 3.7 + instanceMatrix[3].z); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uTime; ${AIR} varying vec3 vN, vW; varying float vY, vK;
        void main() {
          vec3 N = normalize(vN), V = cameraPosition - vW; float far = length(V); V /= far;
          vec3 a = mix(vec3(0.10, 0.75, 0.85), vec3(0.62, 0.22, 0.95), step(0.6, vK)); float edge = pow(1.0 - abs(dot(N, V)), 2.0);
          vec3 c = a * (0.22 + 0.75 * vY * vY + 0.12 * sin(uTime * 1.6 + vK * 20.0)) + a * edge * 0.7 + vec3(1.0, 0.8, 0.8) * pow(max(0.0, dot(reflect(-V, N), uDead)), 18.0) * 0.8;
          gl_FragColor = vec4(mix(c, air(-V), 1.0 - exp(-far * 0.008)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), grown.length);
    grown.forEach((m, i) => glass.setMatrixAt(i, m)); glass.frustumCulled = false; H.add(glass);
  }

  /** Opens it in whichever wall is best seen from here. False if there is no wall to open it in. */
  begin(look: THREE.Vector3) {
    if (this.on) return true;
    const w = this.room.facing(this.stage.head, look);
    if (!w) return false;
    this.floorY = this.room.floor; this.into.copy(w.into); this.side.set(w.into.z, 0, -w.into.x);
    this.at.copy(w.at).setY(this.floorY + 1.22);
    const yaw = Math.atan2(w.into.x, w.into.z);
    this.wall.position.copy(this.at); this.wall.rotation.y = yaw;
    this.hollow.position.copy(this.at).setY(this.floorY); this.hollow.rotation.y = yaw;
    this.wall.updateMatrixWorld(true); this.hollow.updateMatrixWorld(true);
    this.u.uDead.value.set(-0.14, 0.1, -1).normalize().applyAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
    this.u.uTurn.value.setFromMatrix4(new THREE.Matrix4().makeRotationY(-yaw));
    this.u.uPlane.value.set(w.into.x, 0, w.into.z, this.at.dot(w.into) - 0.03);
    this.on = true; this.open = 0; this.want = 0.16; this.hum = 0;
    this.wall.visible = this.hollow.visible = true;
    this.onAlone(true);
    this.trim();
    this.stage.fx.sfx.at(this.at).crack(); this.stage.fx.sfx.at(this.at).growl(2.4);
    return true;
  }

  /** The land outside goes, and the blocks in the way. Call after each rebuild, which brings them back. */
  trim() {
    if (!this.on) return;
    const ph = this.stage.physics;
    for (const p of [...ph.pieces]) if (!p.gone && !p.window && !p.windowHome && !(p.owner && p.temp)) { if (!p.temp) this.away.push(p); ph.remove(p); }
    ph.ghosts.length = 0;
    ph.veil(this.veiled, false);
    this.veiled = this.room.blocksAt(this.at, this.into, 1.15);
    ph.veil(this.veiled, true);
    // the sheet covers exactly what they covered
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of this.veiled) { this.v.subVectors(p.pos, this.at); const x = this.v.dot(this.side), y = this.v.y, w = p.size.x / 2 + 0.006, h = p.size.z / 2 + 0.006; x0 = Math.min(x0, x - w); x1 = Math.max(x1, x + w); y0 = Math.min(y0, y - h); y1 = Math.max(y1, y + h); }
    if (!this.veiled.length) { x0 = -1.2; x1 = 1.2; y0 = -1.22; y1 = 1.2; }
    this.sheet.scale.set(x1 - x0, y1 - y0, 1); this.sheet.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0);
    (this.sheet.material as THREE.ShaderMaterial).uniforms.uShift.value.set((x0 + x1) / 2, (y0 + y1) / 2);
    this.tear.scale.set(3.6, Math.min(3.2, 2 * Math.max(1.3, y1 + 0.02)), 1); this.tear.position.set(0, 0, 0.012);
  }

  end() {
    if (!this.on) return;
    this.on = false; this.wall.visible = this.hollow.visible = false;
    const ph = this.stage.physics;
    ph.veil(this.veiled, false); this.veiled = [];
    ph.recall(this.away); this.away = [];
    ph.ghosts.length = 0;
    this.onAlone(false);
  }

  /** It takes a blow. */
  shudder(k = 1) { this.flash = Math.max(this.flash, k); }

  /** The way in, for whoever comes through it: from out on the stones, over the edge, onto the floor. */
  way(): Doorway {
    const P = (x: number, y: number, z: number) => new THREE.Vector3().copy(this.at).setY(this.floorY + y).addScaledVector(this.side, x).addScaledVector(this.into, z), w = (Math.random() - 0.5) * 0.7;
    return { path: [P(0.7 + w, -0.75, -5.3), P(0.6 + w, -0.7, -4.4), P(w * 1.6, 0.06, -3), P(w, 0.08, -0.9)], sill: P(w * 0.7, 0.34, -0.06), inside: P(w * 2.2, 0, 0.75 + Math.random() * 0.5) };
  }

  update(dt: number, head: THREE.Vector3) {
    if (!this.on) return;
    this.time += dt;
    this.open += (this.want - this.open) * Math.min(1, dt * (this.want > this.open ? 1.5 : 2.6));
    this.flash = Math.max(0, this.flash - dt * 2.5);
    // it gives way in front of a face
    this.v.subVectors(head, this.at); const off = Math.hypot(this.v.dot(this.side), this.v.y * 0.6), deep = this.v.dot(this.into), lean = off < 1 ? THREE.MathUtils.smoothstep(1.15 - deep, 0, 0.8) * 0.45 : 0;
    const k = this.open * (1 + lean + this.flash * 0.05 * Math.sin(this.time * 50));
    // first a crack from top to bottom, and then it is pulled apart
    this.u.uOpen.value.set(0.86 * k * Math.min(1, k * 1.25), 1.12 * Math.min(1.12, Math.sqrt(k) * (0.9 + 0.1 * k)));
    this.u.uTime.value = this.time; this.u.uGlow.value = this.flash;
    const o = this.u.uOpen.value as THREE.Vector2;
    this.bits.forEach((b, i) => {
      const t = this.time * 0.25 + b.p, grow = THREE.MathUtils.smoothstep(k, 0.15, 0.7);
      this.v.set(Math.cos(b.a) * o.x * b.r, Math.sin(b.a) * o.y * b.r + Math.sin(t * 2.3) * 0.03, b.z * grow + Math.sin(t * 1.7) * 0.03);
      this.q.setFromAxisAngle(b.ax, t * 1.4).multiply(b.q);
      this.shards.setMatrixAt(i, this.m.compose(this.v, this.q, this.s.setScalar(b.s * grow)));
    });
    this.shards.instanceMatrix.needsUpdate = true;
    const { fx } = this.stage;
    if (Math.random() < dt * 9 * k) { const a = Math.random() * 6.283; fx.glow.emit(this.v.copy(this.at).addScaledVector(this.side, Math.cos(a) * o.x).setY(this.at.y + Math.sin(a) * o.y).clone(), this.into.clone().multiplyScalar(0.15 + Math.random() * 0.4).setY(0.1 + Math.random() * 0.2), Math.random() < 0.5 ? VIOLET : CYAN, 2.4, { size: 0.02 + Math.random() * 0.025, drag: 0.4 }); }
    if ((this.hum -= dt) < 0 && k > 0.1) { this.hum = 5 + Math.random() * 5; fx.sfx.at(this.at).rumble(3.2, 0.22); }
  }
}
const VIOLET = new THREE.Color('#a070ff'), CYAN = new THREE.Color('#80f0ff');
