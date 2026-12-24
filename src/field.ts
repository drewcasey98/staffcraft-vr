import * as THREE from 'three';
import { SPELLS, airy, heightsAbove, spellAt, spellColor } from './light';
import { GRID, SIZE, type Terrain, KEEP, LEFT_OUT } from './terrain';
import { land } from './realm';
import { LAVA } from './scenery';

/**
 * What grows on the land and what lies in its hollows: the meadow (grass and
 * wild flowers) and the water. Both read the terrain's height and ground-state
 * textures in their shaders, so they follow every crater, fire and frost
 * without any per-blade bookkeeping.
 *
 * The meadow is one carpet of tufts that wraps around the player: a tuft that
 * falls behind reappears ahead, so the grass is thick wherever you stand and
 * costs the same wherever you go.
 */

const TILE = 46; // metres: the carpet's side. Tufts shrink to nothing before its edge.
const N1 = GRID + 1;
const CELL = SIZE / GRID;

/** GLSL shared by the grass and the flowers: where a tuft stands and what the ground there is like. */
const PLACE = /* glsl */ `
  vec2 cell = aBase.xy;
  vec2 w = cell + floor((uHead - cell) / ${TILE.toFixed(1)} + 0.5) * ${TILE.toFixed(1)};
  float inside = step(abs(w.x), ${(SIZE / 2 - 0.6).toFixed(1)}) * step(abs(w.y), ${(SIZE / 2 - 0.6).toFixed(1)});
  float gh = texture2D(uHeight, ((w + ${(SIZE / 2).toFixed(1)}) / ${CELL.toFixed(4)} + 0.5) / ${N1.toFixed(1)}).r * inside;
  if ${LEFT_OUT('w')} inside = 0.0;
  vec4 st = mix(vec4(0.0, 0.0, 1.0, 0.0), texture2D(uState, w / ${SIZE.toFixed(1)} + 0.5), inside);
  float dist = length(w - uHead);
  float fade = 1.0 - smoothstep(${(TILE * 0.33).toFixed(1)}, ${(TILE * 0.47).toFixed(1)}, dist);
  float cover = smoothstep(0.3, 0.62, st.b + (aBase.w - 0.5) * 0.3) * step(uWater + 0.06, gh) * (uKeep.w > 0.5 ? inside : 1.0);
  float ca = cos(aBase.w * 6.283), sa = sin(aBase.w * 6.283);
  vec3 lp = vec3(position.x * ca - position.z * sa, position.y, position.x * sa + position.z * ca);
  // wind, and the shockwaves of spells flattening the grass as they pass
  float gust = sin(uTime * 1.6 + w.x * 0.35 + w.y * 0.27) + 0.45 * sin(uTime * 3.3 + w.y * 1.1 - w.x * 0.6);
  vec2 bend = vec2(gust * 0.05, gust * 0.03) * (1.0 + uWind.z) + uWind.xy;
  for (int i = 0; i < 4; i++) {
    vec2 d = w - uRipples[i].xy;
    float dl = length(d) + 0.001;
    float front = (uTime - uRipples[i].z) * 30.0;
    float k = exp(-pow((dl - front) / 2.5, 2.0)) * uRipples[i].w * clamp(1.5 - front / 60.0, 0.0, 1.0);
    bend += d / dl * k * 0.33;
  }
  float bl = length(bend);
  if (bl > 0.34) bend *= 0.34 / bl;
`;

/** The colour of the grass on the map being played. */
const TURF = { value: new THREE.Vector4(1, 1, 1, 0) };

function fieldMaterial(key: string, terrain: Terrain, uHead: { value: THREE.Vector2 }, uWind: { value: THREE.Vector3 }, body: string, colour: string): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => key; // two materials with the same hook would otherwise share one program
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uHeight: { value: terrain.heightTex }, uState: { value: terrain.stateTex }, uDetail: { value: terrain.detailTex },
      uTime: terrain.uTime, uWater: terrain.uWater, uRipples: { value: terrain.ripples }, uHead, uWind, uKeep: KEEP, uGrass: TURF,
    });
    shader.vertexShader = /* glsl */ `
      attribute vec4 aBase; // x, z inside the carpet, size, a random number
      uniform sampler2D uHeight; uniform sampler2D uState; uniform sampler2D uDetail;
      uniform float uTime; uniform float uWater; uniform vec4 uRipples[4]; uniform vec2 uHead; uniform vec3 uWind; uniform vec4 uKeep; uniform vec4 uGrass;
    ` + shader.vertexShader
      // lit like the ground it stands on, so a meadow reads as one soft surface
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', `${PLACE}${body}${colour}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  return airy(mat);
}

export class Meadow {
  /** x, z: a steady push on every blade (a gale). z: how much harder the wind gusts. */
  readonly wind = new THREE.Vector3();
  private uHead = { value: new THREE.Vector2() };
  private uWind = { value: this.wind };
  private grass: THREE.Mesh;
  private flowers: THREE.Mesh;
  private grassGeo: THREE.InstancedBufferGeometry;
  private flowerGeo: THREE.InstancedBufferGeometry;
  private tufts: number;
  private blooms: number;

  constructor(scene: THREE.Scene, terrain: Terrain, tufts: number) {
    this.tufts = tufts;
    this.blooms = Math.round(tufts * 0.6);

    // --- a tuft: seven blades leaning their own ways
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const base = new THREE.Color('#2c3d18'), mid = new THREE.Color('#5c7236'), tip = new THREE.Color('#a3a462');
    for (let b = 0; b < (/OculusBrowser|Quest|Android/i.test(navigator.userAgent) ? 10 : 12); b++) {
      const a = Math.random() * 6.28, r = b === 0 ? 0 : 0.08 + Math.random() * 0.3;
      const ox = Math.cos(a) * r, oz = Math.sin(a) * r;
      const face = Math.random() * 6.28, wx = Math.cos(face), wz = Math.sin(face);
      const lean = 0.04 + Math.random() * 0.14, la = Math.random() * 6.28, lx = Math.cos(la) * lean, lz = Math.sin(la) * lean;
      const h = 0.2 + Math.random() * 0.22, wd = 0.008 + Math.random() * 0.008;
      const v = pos.length / 3, shade = 0.85 + Math.random() * 0.3;
      const rows: [number, number, THREE.Color][] = [[0, wd, base], [0.5, wd * 0.75, mid], [1, 0, tip]];
      for (const [t, half, c] of rows) {
        const cx = ox + lx * t * t, cz = oz + lz * t * t, y = h * t;
        if (half > 0) { pos.push(cx - wx * half, y, cz - wz * half, cx + wx * half, y, cz + wz * half); col.push(c.r * shade, c.g * shade, c.b * shade, c.r * shade, c.g * shade, c.b * shade); }
        else { pos.push(cx, y, cz); col.push(c.r * shade, c.g * shade, c.b * shade); }
      }
      idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2, v + 2, v + 3, v + 4);
    }
    this.grassGeo = this.carpet(pos, col, idx, tufts, 0.75, 0.75);
    const grassMat = fieldMaterial('grass', terrain, this.uHead, this.uWind, /* glsl */ `
      float patch_ = texture2D(uDetail, w * 0.021).g;
      float size = aBase.z * fade * cover * (0.75 + patch_ * 0.6) * (1.0 - st.r * 0.8);
      vec3 transformed = vec3(w.x, gh, w.y) + lp * vec3(size, size * (0.8 + aBase.w * 0.5), size);
      transformed.xz += bend * position.y * 3.0 * size;
      transformed.y -= bl * position.y * 1.1 * size;
    `, /* glsl */ `
      float up = position.y / 0.4;
      // meadows run from fresh yellow-green to deep green in drifts; frost whitens the tips, fire blackens
      float patch2 = texture2D(uDetail, w * 0.0063 + 0.37).g;
      vColor.rgb *= mix(vec3(0.72, 0.92, 0.8), vec3(1.22, 1.04, 0.72), patch_) * mix(vec3(0.8, 0.92, 0.95), vec3(1.1, 1.06, 0.9), smoothstep(0.3, 0.7, patch2));
      vColor.rgb = mix(vColor.rgb, vec3(dot(vColor.rgb, vec3(0.4, 0.5, 0.1))), uGrass.w) * uGrass.rgb;
      vColor.rgb = mix(vColor.rgb, vec3(0.9, 0.97, 1.0), st.g * (0.35 + 0.65 * up));
      vColor.rgb = mix(vColor.rgb, vec3(0.03, 0.025, 0.02), min(1.0, st.r * 1.6));
    `);
    this.grass = new THREE.Mesh(this.grassGeo, grassMat);

    // --- a wild flower: a stalk and a head of six petals
    const fp: number[] = [], fc: number[] = [], fi: number[] = [];
    const stalk = new THREE.Color('#3c8a2c');
    fp.push(-0.006, 0, 0, 0.006, 0, 0, 0, 0.44, 0);
    for (let i = 0; i < 3; i++) fc.push(stalk.r, stalk.g, stalk.b);
    fi.push(0, 1, 2);
    const tilt = new THREE.Matrix4().makeRotationX(0.55);
    const c0 = fp.length / 3;
    const centre = new THREE.Vector3(0, 0.01, 0).applyMatrix4(tilt);
    fp.push(centre.x, centre.y + 0.44, centre.z); fc.push(-1, -1, -1); // negative marks the eye of the flower
    const P = 10;
    for (let i = 0; i < P; i++) {
      const a = (i / P) * 6.283, rad = i % 2 ? 0.024 : 0.017;
      const p = new THREE.Vector3(Math.cos(a) * rad, i % 2 ? 0.004 : 0, Math.sin(a) * rad).applyMatrix4(tilt);
      fp.push(p.x, p.y + 0.44, p.z); fc.push(1, 1, 1);
    }
    for (let i = 0; i < P; i++) fi.push(c0, c0 + 1 + i, c0 + 1 + ((i + 1) % P));
    this.flowerGeo = this.carpet(fp, fc, fi, this.blooms, 0.8, 0.6);
    const flowerMat = fieldMaterial('flowers', terrain, this.uHead, this.uWind, /* glsl */ `
      // flowers gather in drifts of one kind
      float drift = texture2D(uDetail, w * 0.043 + 0.37).g;
      float kind = floor(fract(drift * 6.0 + step(0.75, aBase.w) * 0.41) * 5.0);
      float show = smoothstep(0.36, 0.5, texture2D(uDetail, w * 0.017 + 0.11).g + (aBase.w - 0.5) * 0.3);
      float size = aBase.z * fade * cover * show * step(st.r, 0.25) * (1.0 - st.g * 0.7);
      vec3 transformed = vec3(w.x, gh, w.y) + lp * size;
      transformed.xz += bend * position.y * 2.2 * size;
    `, /* glsl */ `
      vec3 petal = kind < 0.5 ? vec3(1.0, 0.98, 0.94) : kind < 1.5 ? vec3(1.0, 0.76, 0.1) : kind < 2.5 ? vec3(0.92, 0.12, 0.1) : kind < 3.5 ? vec3(0.52, 0.36, 1.0) : vec3(1.0, 0.45, 0.72);
      vec3 eye = kind < 0.5 ? vec3(1.0, 0.78, 0.1) : kind < 2.5 && kind > 1.5 ? vec3(0.08, 0.05, 0.05) : vec3(1.0, 0.9, 0.4);
      vColor.rgb = color.r < 0.0 ? eye : (color.g > 0.99 ? petal * 1.12 : color.rgb);
    `);
    this.flowers = new THREE.Mesh(this.flowerGeo, flowerMat);

    for (const m of [this.grass, this.flowers]) {
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      scene.add(m);
    }
  }

  private carpet(pos: number[], col: number[], idx: number[], count: number, minSize: number, sizeRange: number) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(idx);
    const b = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) b.set([Math.random() * TILE, Math.random() * TILE, minSize + Math.random() * sizeRange, Math.random()], i * 4);
    g.setAttribute('aBase', new THREE.InstancedBufferAttribute(b, 4));
    g.instanceCount = count;
    return g;
  }

  /** Thin the meadow out (used when the frame rate needs help). */
  setDensity(fraction: number) {
    this.grassGeo.instanceCount = Math.floor(this.tufts * fraction);
    this.flowerGeo.instanceCount = Math.floor(this.blooms * Math.min(1, fraction * 1.2));
  }

  set visible(v: boolean) { this.grass.visible = this.flowers.visible = v; }
  /** The grass of the map being played, and flowers only where it is green. */
  lay() { TURF.value.set(...land.now.paint.grass, land.now.snow ? 0.85 : land.now.liquid === 'lava' ? 0.6 : 0); this.flowers.visible = land.now.liquid === 'water' || land.now.isles; }

  update(head: THREE.Vector3, dt: number) {
    this.uHead.value.set(head.x, head.z);
    // a gale dies away on its own
    const k = Math.exp(-dt * 1.5);
    this.wind.x *= k; this.wind.y *= k; this.wind.z *= k;
  }
}

/**
 * The water table: one sheet at water level. It only shows where the land is
 * lower, which is the river, the lake, and any hole dug deep enough. Raise the
 * level and the valley floods.
 */
export class Water {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene, private terrain: Terrain, sunDir: THREE.Vector3) {
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        uHeight: { value: terrain.heightTex }, uState: { value: terrain.stateTex }, uDetail: { value: terrain.detailTex },
        uTime: terrain.uTime, uLevel: terrain.uWater, uSun: { value: sunDir },
        uSky: { value: new THREE.Color('#9cc8f2') }, uLight: { value: 1 }, uKeep: KEEP, uLava: { value: 0 }, uRange: { value: 1 }, uTops: heightsAbove, uSpellAt: spellAt, uSpell: spellColor,
      },
      vertexShader: /* glsl */ `
        #include <fog_pars_vertex>
        uniform float uLevel;
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position.x, uLevel, position.z, 1.0);
          vWorld = wp.xyz;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <fog_pars_fragment>
        uniform sampler2D uHeight; uniform sampler2D uState; uniform sampler2D uDetail;
        uniform float uTime; uniform float uLevel; uniform vec3 uSun; uniform vec3 uSky; uniform float uLight; uniform vec4 uKeep; uniform float uLava; uniform float uRange; uniform sampler2D uTops; uniform vec4 uSpellAt[${SPELLS}]; uniform vec3 uSpell[${SPELLS}];
        varying vec3 vWorld; ${LAVA}
        void main() {
          vec2 xz = vWorld.xz;
          if ${LEFT_OUT('xz')} discard;
          float h = texture2D(uHeight, ((xz + ${(SIZE / 2).toFixed(1)}) / ${CELL.toFixed(4)} + 0.5) / ${N1.toFixed(1)}).r;
          float depth = uLevel - h;
          if (depth < -0.02) discard;
          if (uLava > 0.5) {
            float iced = smoothstep(0.25, 0.6, texture2D(uState, xz / ${SIZE.toFixed(1)} + 0.5).g);
            vec3 hot = lavaLook(uDetail, xz, vec2(-1.0, 0.25), uTime);
            hot = mix(hot, vec3(0.1, 0.03, 0.03), (1.0 - smoothstep(0.0, 0.35, depth)) * 0.7);
            // frozen over it is black glass
            hot = mix(hot, vec3(0.05, 0.05, 0.075) + 0.12 * texture2D(uDetail, xz * 0.4).r + vec3(0.5, 0.12, 0.02) * (1.0 - smoothstep(0.0, 0.03, abs(texture2D(uDetail, xz * 0.09).g - 0.5))), iced);
            gl_FragColor = vec4(hot, 1.0);
          } else {
          vec2 flow = vec2(0.012, 0.03) * uTime;
          vec3 V = cameraPosition - vWorld; float away = length(V); V /= away;
          // ripples of three sizes, each drifting its own way: how the surface leans is the slope between neighbouring looks
          float calm = 1.0 / (1.0 + away * 0.02);
          vec2 p1 = xz * 0.055 + flow, p2 = xz * 0.17 - flow.yx * 1.6 + 0.5, p3 = xz * 0.52 + flow * 3.4;
          float n1 = texture2D(uDetail, p1).g, n2 = texture2D(uDetail, p2).g, fine = texture2D(uDetail, p3).g;
          vec2 lean = vec2(texture2D(uDetail, p1 + vec2(0.012, 0.0)).g - n1, texture2D(uDetail, p1 + vec2(0.0, 0.012)).g - n1) * 0.5
            + vec2(texture2D(uDetail, p2 + vec2(0.012, 0.0)).g - n2, texture2D(uDetail, p2 + vec2(0.0, 0.012)).g - n2) * 0.55
            + vec2(texture2D(uDetail, p3 + vec2(0.012, 0.0)).g - fine, texture2D(uDetail, p3 + vec2(0.0, 0.012)).g - fine) * 0.5 * calm;
          float wave = n1 + n2 - 1.0;
          vec3 N = normalize(vec3(lean.x, 1.0, lean.y));
          float fres = 0.02 + 0.98 * pow(1.0 - clamp(dot(V, N), 0.0, 1.0), 5.0);
          // the bed shows through until there is too much water in between: green-brown over the shallows, dark where it is deep
          float through = max(depth, 0.0) / max(V.y, 0.22), body = 1.0 - exp(-through * 1.15);
          vec3 col = mix(vec3(0.06, 0.15, 0.115), vec3(0.012, 0.058, 0.07), smoothstep(0.2, 2.2, depth)) * (0.85 + 0.5 * n1);
          // the banks, the trees and the houses stand upside down in it, as far as a few looks along the way can tell
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          float bank = 0.0;
          for (int i = 0; i < 4; i++) {
            float t = float(i * i) * 2.6 + 1.4;
            bank = max(bank, smoothstep(-0.4, 1.4, texture2D(uTops, (xz + R.xz * t) / ${SIZE.toFixed(1)} + 0.5).g - uLevel - R.y * t));
          }
          // (deeper blue the higher the piece of sky it shows, and the mountains along the bottom of it)
          vec3 seen = uSky * mix(vec3(0.95, 0.97, 1.0), vec3(0.3, 0.5, 0.82), smoothstep(0.03, 0.6, R.y));
          float crest = 0.2 + 0.16 * texture2D(uDetail, vec2(atan(R.z, R.x) * 0.31, 0.27)).g;
          seen = mix(seen, mix(vec3(0.1, 0.15, 0.1), vec3(0.42, 0.46, 0.52), smoothstep(0.06, 0.2, R.y)) * (0.4 + 0.6 * uSky), uRange * (1.0 - smoothstep(crest - 0.02, crest + 0.02, R.y)) * 0.85);
          seen = mix(seen, vec3(0.035, 0.055, 0.025) + uSky * 0.05, bank * 0.88);
          float alpha = mix(body * 0.96, 1.0, fres);
          col = mix(col * body, seen, fres) / max(alpha, 0.001);
          float glint = max(dot(N, normalize(uSun + V)), 0.0);
          float spark = pow(glint, 1400.0) * 3.0 + pow(glint, 260.0) * 0.16;
          col += vec3(1.0, 0.92, 0.76) * spark; alpha = min(1.0, alpha + spark);
          // a thin line of foam where it meets the bank, broken up, coming and going
          float lap = sin(depth * 14.0 - uTime * 1.1 + n1 * 7.0);
          float foam = ((1.0 - smoothstep(0.0, 0.09, depth + wave * 0.06)) * 0.75 + smoothstep(0.7, 1.0, lap) * (1.0 - smoothstep(0.08, 0.4, depth)) * 0.4) * smoothstep(0.38, 0.62, fine + (n2 - 0.5) * 0.5);
          col = mix(col, vec3(0.78, 0.82, 0.8), clamp(foam, 0.0, 1.0)); alpha = max(alpha, clamp(foam, 0.0, 1.0));
          float ice = smoothstep(0.25, 0.6, texture2D(uState, xz / ${SIZE.toFixed(1)} + 0.5).g);
          col = mix(col, vec3(0.78, 0.9, 1.0) * (0.78 + 0.3 * n2 + 0.15 * fine), ice);
          alpha = max(alpha, ice * 0.97);
          alpha *= smoothstep(-0.02, 0.03, depth);
          col *= uLight;
          for (int i = 0; i < ${SPELLS}; i++) {
            vec3 L = uSpellAt[i].xyz - vWorld;
            float d2 = dot(L, L), k = max(0.0, 1.0 - d2 / (uSpellAt[i].w * uSpellAt[i].w * 2.5));
            col += uSpell[i] * k * k * (pow(max(dot(N, normalize(normalize(L) + V)), 0.0), 60.0) * 0.1 + 0.03 / (1.0 + 0.5 * d2));
          }
          gl_FragColor = vec4(col, alpha);
          }
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(SIZE - 1.5, SIZE - 1.5).rotateX(-Math.PI / 2), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  /** Water, lava, or nothing at all. */
  lay() { this.mat.uniforms.uLava.value = land.now.liquid === 'lava' ? 1 : 0; this.mat.uniforms.uRange.value = land.now.peaks ? 1 : 0; this.mesh.visible = land.now.liquid !== 'none'; }

  /** Match the water to the daylight (storms and eclipses darken it). */
  setLight(k: number, sky: THREE.Color) {
    this.mat.uniforms.uLight.value = k * Math.min(1, 0.45 + 0.6 * k);
    this.mat.uniforms.uSky.value.copy(sky);
  }
}
