import * as THREE from 'three';
import { SIZE, type Terrain } from './terrain';
import type { Physics, Piece } from './pieces';
import type { World } from './world';

/**
 * The light that isn't the sun itself: soft shade where walls, roofs, trees
 * and pits close in, sunlight bounced up off the ground, haze that catches the
 * sun, and beams of it falling between the trees.
 *
 * None of it needs a pass over the finished picture (too dear in a headset).
 * The shade comes from one small map of how high everything stands, blurred
 * once a little and once a lot: a point that lies well below its surroundings
 * sees less of the sky.
 */
const RES = 512; // texels per side
const TEXEL = SIZE / RES;
const HALF = SIZE / 2;
const LOW = -12; // an empty sky counts as ground this deep
const HOLLOW = 5; // metres: reach of the wide blur, in texels each way

const data = new Uint16Array(RES * RES * 2);
const map = new THREE.DataTexture(data, RES, RES, THREE.RGFormat, THREE.HalfFloatType);
map.minFilter = map.magFilter = THREE.LinearFilter;
const uShade = { value: map as THREE.Texture };
/** How deep the shade is (nothing in the real room, where there is no village). */
const uDeep = { value: 1 };
/** Sunlight that comes back up off the ground. */
const uBounce = { value: new THREE.Color(0, 0, 0) };
/** The colour the haze takes toward the sun, and which way that is. */
const uHaze = { value: new THREE.Color(0, 0, 0) };
/** The same map for anything else that wants to know how high things stand (the water, for its reflections). */
export const heightsAbove = uShade;
/** Where the spell lights are (and how far each reaches), and their colours, for what isn't lit the usual way. */
export const SPELLS = 6;
export const spellAt = { value: Array.from({ length: SPELLS }, () => new THREE.Vector4(0, 0, 0, 0.01)) };
export const spellColor = { value: Array.from({ length: SPELLS }, () => new THREE.Color(0, 0, 0)) };
const uHazeDir = { value: new THREE.Vector3(0, 1, 0) };

/** Adds the soft shade, the bounced light and the sunlit haze to a material. Call it after any shader hook of its own is in place. */
export function airy<M extends THREE.Material>(mat: M, key?: string): M {
  const hook = mat.onBeforeCompile, was = key ?? mat.customProgramCacheKey();
  mat.customProgramCacheKey = () => 'air:' + was;
  mat.onBeforeCompile = (shader, renderer) => {
    hook.call(mat, shader, renderer);
    Object.assign(shader.uniforms, { uShade, uDeep, uBounce, uHaze, uHazeDir });
    shader.fragmentShader = 'uniform sampler2D uShade; uniform float uDeep; uniform vec3 uBounce; uniform vec3 uHaze; uniform vec3 uHazeDir;\n' + shader.fragmentShader
      .replace('#include <aomap_fragment>', /* glsl */ `
        vec3 airP = (-vViewPosition - viewMatrix[3].xyz) * mat3(viewMatrix);
        vec3 airN = normal * mat3(viewMatrix);
        // a wall asks about the open space in front of it, the ground about what stands around it
        vec2 airUv = (airP.xz + airN.xz * 0.75) / ${SIZE.toFixed(1)} + 0.5;
        vec2 above = texture2D(uShade, airUv).rg - airP.y;
        float inMap = uDeep * step(abs(airUv.x - 0.5), 0.496) * step(abs(airUv.y - 0.5), 0.496);
        float near = clamp(above.x * 0.62, 0.0, 1.0), wide = clamp(above.y * 0.24, 0.0, 1.0);
        near = near * (2.0 - near);
        float open = 1.0 - inMap * (1.0 - (1.0 - 0.5 * near) * (1.0 - 0.32 * wide));
        // what light does get into a corner has been off warm stone and wood already
        reflectedLight.indirectDiffuse *= mix(vec3(open), vec3(sqrt(open), open, open * open * 0.4 + open * 0.6), 0.35);
        reflectedLight.directDiffuse *= mix(1.0, open, 0.25);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * uBounce * (0.62 - 0.5 * airN.y) * (0.35 + 0.65 * open);`)
      .replace('#include <fog_fragment>', /* glsl */ `
        #ifdef USE_FOG
          float airFog = smoothstep(fogNear, fogFar, vFogDepth);
          float toSun = max(0.0, dot(normalize(airP - cameraPosition), uHazeDir));
          toSun *= toSun;
          // looking toward the sun the air itself is bright, and it hides more
          airFog = min(1.0, airFog * (1.0 + 0.5 * toSun));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor + uHaze * toSun * toSun, airFog);
        #endif`);
  };
  return mat;
}

/**
 * Spell light. Every lit material already loops over the scene's point lights;
 * this swaps the costly physical falloff for a soft, cheap one, so that there
 * can be several of them, each reaching gently round corners.
 */
export function softLights() {
  const c = THREE.ShaderChunk.lights_fragment_begin, a = c.indexOf('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )'), b = c.indexOf('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )');
  if (a < 0 || b < 0) throw new Error('the light loop has moved');
  THREE.ShaderChunk.lights_fragment_begin = c.slice(0, a) + /* glsl */ `
#if defined( LAMBERT ) && defined( GLOSSY )
  vec3 spellShine = vec3( 0.0 );
#endif
#if ( NUM_POINT_LIGHTS > 0 ) && defined( LAMBERT )
  {
    vec3 spell = vec3( 0.0 ), sl; float sd, sk, sr;
    #ifdef GLOSSY
      vec3 mirrored = reflect( - geometryViewDir, geometryNormal );
      float tight = exp2( 2.0 + 5.0 * gloss );
    #endif
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
      sl = pointLights[ i ].position - geometryPosition;
      sd = dot( sl, sl );
      sk = max( 0.0, 1.0 - sd / ( pointLights[ i ].distance * pointLights[ i ].distance + 0.001 ) );
      sr = inversesqrt( sd + 0.01 );
      sk = sk * sk / ( 1.6 + 0.7 * sd );
      spell += pointLights[ i ].color * ( sk * max( 0.0, dot( geometryNormal, sl ) * sr * 0.76 + 0.24 ) );
      #ifdef GLOSSY
        if ( uFine > 0.5 ) spellShine += pointLights[ i ].color * ( sk * pow( max( 0.0, dot( mirrored, sl ) * sr ), tight ) );
      #endif
    }
    #pragma unroll_loop_end
    reflectedLight.directDiffuse += spell * diffuseColor.rgb * RECIPROCAL_PI;
  }
#endif
` + c.slice(b);
}

// ---------------------------------------------------------------- the map of heights

/** Roofs that are not made of pieces: indoors it is dark. */
export const ROOFS: { x: number; z: number; r: number; y: number }[] = [];

export class Shade {
  /** Tops of what stands, trees left out, and with them. */
  private solid = new Float32Array(RES * RES);
  private leafy = new Float32Array(RES * RES);
  private tmp = new Float32Array(RES * RES);
  private near = new Float32Array(RES * RES);
  private wide = new Float32Array(RES * RES);
  private seen = new WeakSet<object>();
  private box = { x0: RES, x1: -1, z0: RES, z1: -1 };
  private wait = 0;
  private i = 0;
  private hot = false;

  constructor(private physics: Physics, private terrain: Terrain, private world: World) {}

  /** Starts again on a new map. */
  lay() {
    this.seen = new WeakSet();
    this.box = { x0: 0, x1: RES - 1, z0: 0, z1: RES - 1 };
    for (const p of this.physics.pieces) if (stands(p)) this.seen.add(p);
    for (const t of this.world.trees) if (t.alive) this.seen.add(t);
    this.draw();
  }

  /** The ground changed inside this square. */
  ground(x: number, z: number, r: number) { this.mark(x - r, x + r, z - r, z + r); }

  private mark(x0: number, x1: number, z0: number, z1: number) {
    const b = this.box;
    b.x0 = Math.min(b.x0, Math.max(0, Math.floor((x0 + HALF) / TEXEL))); b.x1 = Math.max(b.x1, Math.min(RES - 1, Math.ceil((x1 + HALF) / TEXEL)));
    b.z0 = Math.min(b.z0, Math.max(0, Math.floor((z0 + HALF) / TEXEL))); b.z1 = Math.max(b.z1, Math.min(RES - 1, Math.ceil((z1 + HALF) / TEXEL)));
    this.hot = true;
  }

  /** Looks over some of the village each frame for anything that has fallen or been put back. */
  update(dt: number) {
    const list = this.physics.pieces, n = Math.min(list.length, 900);
    for (let k = 0; k < n; k++) {
      const p = list[this.i++ % list.length], up = stands(p);
      if (up === this.seen.has(p)) continue;
      if (up) this.seen.add(p); else this.seen.delete(p);
      const h = up ? p.pos : p.home.p;
      this.mark(h.x - p.radius, h.x + p.radius, h.z - p.radius, h.z + p.radius);
    }
    if (this.i > 1e9) this.i = 0;
    for (const t of this.world.trees) if (t.alive !== this.seen.has(t)) {
      if (t.alive) this.seen.add(t); else this.seen.delete(t);
      this.mark(t.x - 3 * t.scale, t.x + 3 * t.scale, t.z - 3 * t.scale, t.z + 3 * t.scale);
    }
    this.wait -= dt;
    if (this.hot && this.wait <= 0) { this.wait = 0.45; this.draw(); }
  }

  private draw() {
    const { solid, leafy, terrain } = this, b = this.box;
    this.hot = false;
    this.box = { x0: RES, x1: -1, z0: RES, z1: -1 };
    if (b.x1 < b.x0 || b.z1 < b.z0) return;
    for (let j = b.z0; j <= b.z1; j++) for (let i = b.x0; i <= b.x1; i++) solid[j * RES + i] = Math.max(LOW, terrain.height((i + 0.5) * TEXEL - HALF, (j + 0.5) * TEXEL - HALF));
    const cx = ((b.x0 + b.x1 + 1) / 2) * TEXEL - HALF, cz = ((b.z0 + b.z1 + 1) / 2) * TEXEL - HALF, r = Math.hypot(b.x1 - b.x0 + 1, b.z1 - b.z0 + 1) * TEXEL / 2 + 8;
    const all = r > 60 ? this.physics.pieces : this.physics.around(cx, cz, r);
    for (const p of all) if (stands(p)) this.stamp(p, b);
    for (const o of ROOFS) for (let j = b.z0; j <= b.z1; j++) for (let i = b.x0; i <= b.x1; i++) if (Math.hypot((i + 0.5) * TEXEL - HALF - o.x, (j + 0.5) * TEXEL - HALF - o.z) < o.r) solid[j * RES + i] = o.y;
    for (let j = b.z0; j <= b.z1; j++) leafy.set(solid.subarray(j * RES + b.x0, j * RES + b.x1 + 1), j * RES + b.x0);
    for (const t of this.world.trees) {
      if (!t.alive) continue;
      const rad = 2.1 * t.scale, top = t.y + 5 * t.scale;
      const x0 = Math.max(b.x0, Math.floor((t.x - rad + HALF) / TEXEL)), x1 = Math.min(b.x1, Math.ceil((t.x + rad + HALF) / TEXEL));
      const z0 = Math.max(b.z0, Math.floor((t.z - rad + HALF) / TEXEL)), z1 = Math.min(b.z1, Math.ceil((t.z + rad + HALF) / TEXEL));
      for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
        const d = Math.hypot((i + 0.5) * TEXEL - HALF - t.x, (j + 0.5) * TEXEL - HALF - t.z);
        if (d < rad) leafy[j * RES + i] = Math.max(leafy[j * RES + i], top - (d / rad) * 2 * t.scale);
      }
    }
    // a blur reaches as far again as its own width
    const m = HOLLOW * 2 + 1, x0 = Math.max(0, b.x0 - m), x1 = Math.min(RES - 1, b.x1 + m), z0 = Math.max(0, b.z0 - m), z1 = Math.min(RES - 1, b.z1 + m);
    blur(solid, this.near, this.tmp, 1, x0, x1, z0, z1);
    blur(leafy, this.wide, this.tmp, HOLLOW, x0, x1, z0, z1);
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const k = j * RES + i;
      data[k * 2] = half(this.near[k]); data[k * 2 + 1] = half(this.wide[k]);
    }
    if (z1 - z0 > RES * 0.6 || map.version === 0) map.clearUpdateRanges();
    // a row at a time; three counts four numbers to a texel here, whatever the format
    else for (let j = z0; j <= z1; j++) map.addUpdateRange((j * RES + x0) * 4, (x1 - x0 + 1) * 4);
    map.needsUpdate = true;
  }

  /** Puts the top of one box on the map. */
  private stamp(p: Piece, b: { x0: number; x1: number; z0: number; z1: number }) {
    const e = M.makeRotationFromQuaternion(p.quat).elements, hx = p.size.x / 2, hy = p.size.y / 2, hz = p.size.z / 2;
    const ex = Math.abs(e[0]) * hx + Math.abs(e[4]) * hy + Math.abs(e[8]) * hz, ez = Math.abs(e[2]) * hx + Math.abs(e[6]) * hy + Math.abs(e[10]) * hz, ey = Math.abs(e[1]) * hx + Math.abs(e[5]) * hy + Math.abs(e[9]) * hz;
    const x0 = Math.max(b.x0, Math.round((p.pos.x - ex + HALF) / TEXEL - 0.65)), x1 = Math.min(b.x1, Math.round((p.pos.x + ex + HALF) / TEXEL - 0.35));
    const z0 = Math.max(b.z0, Math.round((p.pos.z - ez + HALF) / TEXEL - 0.65)), z1 = Math.min(b.z1, Math.round((p.pos.z + ez + HALF) / TEXEL - 0.35));
    // the face that looks up decides how the top slopes
    const ys = [e[1] * hx, e[5] * hy, e[9] * hz], k = Math.abs(e[1]) > Math.abs(e[5]) ? (Math.abs(e[1]) > Math.abs(e[9]) ? 0 : 2) : Math.abs(e[5]) > Math.abs(e[9]) ? 1 : 2;
    const s = Math.sign(ys[k]) || 1, nx = e[k * 4] * s, ny = e[k * 4 + 1] * s, nz = e[k * 4 + 2] * s, hh = [hx, hy, hz][k];
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const dx = (i + 0.5) * TEXEL - HALF - p.pos.x, dz = (j + 0.5) * TEXEL - HALF - p.pos.z;
      const y = p.pos.y + Math.max(-ey, Math.min(ey, (hh - nx * dx - nz * dz) / ny)), o = j * RES + i;
      if (y > this.solid[o]) this.solid[o] = y;
    }
  }

  /** The top of whatever stands here, trees included. */
  top(x: number, z: number) {
    const i = Math.floor((x + HALF) / TEXEL), j = Math.floor((z + HALF) / TEXEL);
    return i < 0 || j < 0 || i >= RES || j >= RES ? LOW : this.leafy[j * RES + i];
  }

  /** Does the sun reach this point? */
  sunny(x: number, y: number, z: number, sun: THREE.Vector3) {
    for (let s = 0.8; s < 34; s += 0.8 + s * 0.05) if (this.top(x + sun.x * s, z + sun.z * s) > y + sun.y * s) return false;
    return true;
  }
}
const M = new THREE.Matrix4();
const half = THREE.DataUtils.toHalfFloat;
const stands = (p: Piece) => p.kind === 'fixed' && !p.gone && !p.temp && !p.window;

/** Two box blurs, one after the other, inside a rectangle. */
function blur(from: Float32Array, to: Float32Array, tmp: Float32Array, r: number, x0: number, x1: number, z0: number, z1: number) {
  const w = 1 / (2 * r + 1), top = RES - 1;
  for (let pass = 0; pass < 2; pass++) {
    const src = pass ? to : from, m = pass ? 0 : r, a = Math.max(0, z0 - m), b = Math.min(top, z1 + m);
    for (let j = a; j <= b; j++) {
      const o = j * RES;
      let s = 0;
      for (let k = -r; k <= r; k++) s += src[o + Math.min(top, Math.max(0, x0 + k))];
      for (let i = x0; i <= x1; i++) { tmp[o + i] = s * w; s += src[o + Math.min(top, i + r + 1)] - src[o + Math.max(0, i - r)]; }
    }
    for (let i = x0; i <= x1; i++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[Math.min(b, Math.max(a, z0 + k)) * RES + i];
      for (let j = z0; j <= z1; j++) { to[j * RES + i] = s * w; s += tmp[Math.min(b, j + r + 1) * RES + i] - tmp[Math.max(a, j - r) * RES + i]; }
    }
  }
}

// ---------------------------------------------------------------- sunbeams

/** Shafts of sun falling through gaps between trees and roofs, with dust turning in them. */
export class Beams {
  private mesh: THREE.InstancedMesh;
  private at: THREE.InstancedBufferAttribute;
  private look: THREE.InstancedBufferAttribute;
  private life: Float32Array;
  private span: Float32Array;
  private u = { uSun: { value: new THREE.Vector3(0, 1, 0) }, uColor: { value: new THREE.Color() }, uTime: { value: 0 } };
  private next = 0;

  constructor(scene: THREE.Scene, private shade: Shade, private terrain: Terrain, private n: number) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); // foot, length
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); // half width, strength, a random number
    this.at.setUsage(THREE.DynamicDrawUsage); this.look.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAt', this.at); geo.setAttribute('aBeam', this.look);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: this.u,
      vertexShader: /* glsl */ `
        attribute vec4 aAt; attribute vec3 aBeam;
        uniform vec3 uSun;
        varying vec2 vUv; varying float vK; varying float vSeed; varying vec3 vP;
        void main() {
          vec3 p = aAt.xyz + uSun * position.y * aAt.w, to = p - cameraPosition;
          vec3 side = normalize(cross(uSun, to));
          float d = length(to);
          p += side * position.x * aBeam.x * (0.7 + 0.5 * position.y);
          vUv = vec2(position.x, position.y); vSeed = aBeam.z; vP = p;
          // brightest looking up toward the sun, and never a wall of light in front of the eyes
          float f = dot(to / d, uSun) * 0.5 + 0.5;
          vK = aBeam.y * (0.25 + 1.1 * f * f) * smoothstep(1.5, 6.0, d) * (1.0 - smoothstep(34.0, 58.0, d));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uTime;
        varying vec2 vUv; varying float vK; varying float vSeed; varying vec3 vP;
        void main() {
          float across = 1.0 - vUv.x * vUv.x;
          float streak = 0.72 + 0.28 * sin(vUv.x * 7.0 + vSeed * 40.0 + sin(uTime * 0.23 + vSeed * 9.0) * 1.4);
          float dust = 0.85 + 0.15 * sin(vP.y * 1.7 - uTime * 0.5 + vSeed * 20.0) * sin(vP.x * 1.3 + vP.z * 1.1 + uTime * 0.31);
          float ends = smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.3, 1.0, vUv.y));
          gl_FragColor = vec4(uColor * across * across * streak * dust * ends * vK, 1.0);
        }`,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.life = new Float32Array(n); this.span = new Float32Array(n);
    scene.add(this.mesh);
  }

  set visible(on: boolean) { this.mesh.visible = on; }

  /** `k`: how much sun there is, 0 to 1. */
  update(dt: number, time: number, head: THREE.Vector3, sun: THREE.Vector3, color: THREE.Color, k: number) {
    this.mesh.visible = k > 0.02;
    if (!this.mesh.visible) return;
    this.u.uSun.value.copy(sun); this.u.uTime.value = time;
    this.u.uColor.value.copy(color).multiplyScalar(0.62 * k);
    const at = this.at.array as Float32Array, look = this.look.array as Float32Array;
    for (let i = 0; i < this.n; i++) {
      this.life[i] += dt;
      const s = this.span[i], t = this.life[i];
      if (t < s) { look[i * 3 + 1] = Math.min(1, t / 1.6, (s - t) / 1.6) * (0.7 + 0.3 * look[i * 3 + 2]); continue; }
      look[i * 3 + 1] = 0;
      if (this.next > 0) continue;
      this.next = time < 3 ? 0 : 0.03;
      // a gap: this spot is in the sun, and what lies to either side of it isn't
      for (let tries = 0; tries < 4; tries++) {
        const a = Math.random() * 6.283, d = 5 + Math.random() * 34, x = head.x + Math.cos(a) * d, z = head.z + Math.sin(a) * d, y = this.terrain.height(x, z);
        if (y < -50 || this.shade.top(x, z) > y + 1.2 || !this.shade.sunny(x, y + 0.3, z, sun)) continue;
        const sx = -sun.z, sz = sun.x, l = Math.hypot(sx, sz) || 1, w = 1.7 / l;
        let dark = 0;
        for (const o of [-1, 1, -2, 2]) if (!this.shade.sunny(x + sx * w * o, y + 0.3, z + sz * w * o, sun)) dark++;
        if (dark < 2) continue;
        at.set([x, y - 0.2, z, Math.min(17, (5.5 + Math.random() * 3) / Math.max(0.3, sun.y))], i * 4);
        look[i * 3] = 0.35 + Math.random() * (dark > 3 ? 0.5 : 1); look[i * 3 + 2] = Math.random();
        this.life[i] = 0; this.span[i] = 7 + Math.random() * 9;
        break;
      }
    }
    this.next -= dt;
    this.at.needsUpdate = this.look.needsUpdate = true;
  }
}

/** Called every frame with the sun as it stands. */
/** What lights smoke, dust and spray: the sun on one side of a puff, the open sky all round it. */
/** The height of a real floor, where smoke thins out instead of being cut off by it. */
export const puffFloor = { value: -1e4 };
export const puffSun = { value: new THREE.Color(1, 1, 1) }, puffSky = { value: new THREE.Color(1, 1, 1) }, sunAt = uHazeDir;
/** The same as one colour, for streams and ribbons. Never quite dark, so that a power can be seen at night. */
export const flowLight = { value: new THREE.Color(1, 1, 1) };

export function setAir(sun: THREE.Color, strength: number, ground: THREE.Color, glow: THREE.Color, dir: THREE.Vector3, deep: number, sky: THREE.Color, skyK: number) {
  puffSun.value.copy(sun).multiplyScalar(0.36 * strength);
  puffSky.value.copy(sky).lerp(ground, 0.3).multiplyScalar(0.5 * skyK);
  const f = flowLight.value;
  f.setRGB(0.3 + sun.r * 0.17 * strength + sky.r * 0.2 * skyK, 0.32 + sun.g * 0.17 * strength + sky.g * 0.2 * skyK, 0.38 + sun.b * 0.17 * strength + sky.b * 0.2 * skyK);
  uBounce.value.copy(sun).multiply(ground).multiplyScalar(0.1 * strength);
  uHaze.value.copy(glow).multiplyScalar(0.27 * Math.min(1, strength / 3));
  uHazeDir.value.copy(dir);
  uDeep.value = deep;
}
