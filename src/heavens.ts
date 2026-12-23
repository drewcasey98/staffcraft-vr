import * as THREE from 'three';

/**
 * The clouds of the open sky. They are real volumes: a ray is walked through
 * them for every point of the sky, and from every step of it another toward the
 * sun. That is far too much to do for two eyes seventy times a second, so it is
 * done a few rows at a time, into a picture of the whole sky, and the sky only
 * looks things up in that. Every so often a fresh picture is begun; the old one
 * and the new one are both moved along with the wind, so that the change from
 * one to the other cannot be seen.
 */
const NOISE = 64;
/** Kilometres. A small round world, so that the clouds come down to the horizon. */
const ROUND = 420, BASE = 1.15, TOP = 2.75, DECK = 1.75;
const GLSL_DOME = /* glsl */ `
  const float ROUND = ${ROUND.toFixed(1)};
  /** How far it is along a ray to a height above the ground. */
  float shell(float up, float high) { float b = ROUND * up; return sqrt(b * b + 2.0 * ROUND * high + high * high) - b; }
`;
/** Where in the picture a direction is, and back: more of it is spent near the horizon, where clouds are small. */
const GLSL_MAP = /* glsl */ `
  vec2 toSky(vec3 d) { return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, sqrt(clamp((asin(clamp(d.y, -1.0, 1.0)) + 0.02) / 1.5908, 0.0, 1.0))); }
  vec3 fromSky(vec2 uv) { float a = (uv.x - 0.5) * 6.2831853, e = uv.y * uv.y * 1.5908 - 0.02; return vec3(cos(a) * cos(e), sin(e), sin(a) * cos(e)); }
`;
/** For the shader of the sky: `clouds(d)` gives how much sun, how much sky and how much depth there is that way, and how thick it is. */
export const SKY_CLOUDS = /* glsl */ `
  uniform sampler2D uOld, uNew; uniform vec4 uAge; // how far the wind has moved since each was made
  uniform float uSwap;
  ${GLSL_DOME}${GLSL_MAP}
  vec3 blown(vec3 d, vec2 w) { vec3 p = d * shell(max(d.y, 0.0), ${DECK}); p.xz -= w; return normalize(p); }
  vec4 clouds(vec3 d) {
    vec4 a = textureLod(uOld, toSky(blown(d, uAge.xy)), 0.0), b = textureLod(uNew, toSky(blown(d, uAge.zw)), 0.0);
    return mix(a, b, uSwap);
  }
`;

export class Heavens {
  /** What the sky needs to know. */
  readonly u = { uOld: { value: null as THREE.Texture | null }, uNew: { value: null as THREE.Texture | null }, uAge: { value: new THREE.Vector4() }, uSwap: { value: 0 } };
  /** How much of the sky is covered (0 to 1), how heavy the clouds hang, and how fast they go (km a second). */
  cover = 0.45;
  heavy = 0;
  readonly wind = new THREE.Vector2(0.012, 0.004);
  private made = { cover: -1, heavy: -1, sun: new THREE.Vector3() };
  private noise: THREE.WebGL3DRenderTarget;
  /** What clouds are made of, for the ones nearby. */
  get stuff() { return this.noise.texture; }
  private pics: THREE.WebGLRenderTarget[];
  private blew = [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()];
  /** Which picture is on show, which is taking over, and which is being painted. */
  private now = 0; private next = 1; private busy = -1;
  private row = 0;
  private rest = 0;
  private gone = new THREE.Vector2(29.2, 12.4); // (a good place to begin)
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial | THREE.ShaderMaterial>;
  private scene = new THREE.Scene();
  private paint: THREE.ShaderMaterial;

  constructor(private renderer: THREE.WebGLRenderer, readonly w = 3072, readonly h = 768) {
    this.pics = [0, 1, 2].map(() => {
      const t = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping, generateMipmaps: false });
      return t;
    });
    this.noise = new THREE.WebGL3DRenderTarget(NOISE, NOISE, NOISE, { depthBuffer: false });
    const n = this.noise.texture; n.minFilter = n.magFilter = THREE.LinearFilter; n.wrapS = n.wrapT = n.wrapR = THREE.RepeatWrapping;
    this.paint = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { uNoise: { value: n }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uBlew: { value: new THREE.Vector2() }, uCover: { value: 0.45 }, uHeavy: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp float; precision highp sampler3D;
        uniform sampler3D uNoise; uniform vec3 uSun; uniform vec2 uBlew; uniform float uCover, uHeavy;
        varying vec2 vUv;
        ${GLSL_DOME}${GLSL_MAP}
        /** How much cloud there is at a point (km, with the eye at the bottom of the world), and how high up in the cloud it is. */
        float cloud(vec3 p, bool fine, out float k) {
          float high = length(p + vec3(0.0, ROUND, 0.0)) - ROUND;
          k = (high - ${BASE}) / ${(TOP - BASE).toFixed(2)};
          if (k < 0.0 || k > 1.0) return 0.0;
          vec3 q = vec3(p.x - uBlew.x, high, p.z - uBlew.y);
          // where there are clouds at all, and how tall they stand there
          vec4 far = texture(uNoise, vec3(q.xz * 0.028, 0.31)), wide = texture(uNoise, vec3(q.xz * 0.09, 0.77));
          float c = far.a * 0.3 + wide.a * 0.7;
          c = smoothstep(0.76 - uCover * 0.62, 0.98 - uCover * 0.62, c);
          if (c <= 0.0) return 0.0;
          float tall = mix(0.28 + 0.72 * c, 1.0, uHeavy * 0.6);
          float side = smoothstep(0.0, 0.07, k) * (1.0 - smoothstep(tall * 0.45, tall, k));
          float puff = texture(uNoise, q * vec3(0.23, 0.34, 0.23)).r;
          float d = puff * side * (0.55 + 0.6 * c) - (1.0 - c) * 0.42 - 0.2 + uHeavy * 0.16 * side;
          if (d <= 0.0) return 0.0;
          if (fine) {
            vec4 n = texture(uNoise, q * vec3(0.72, 0.8, 0.72) + 0.4), m = texture(uNoise, q * 1.9), o = texture(uNoise, q * 5.3 + 0.2);
            // billows at the top, wisps at the foot
            float bite = 1.0 - (n.g * 0.46 + m.g * 0.34 + o.g * 0.2);
            d -= mix(bite, 1.0 - bite, smoothstep(0.2, 0.0, k)) * 0.42 * mix(0.4, 1.0, 1.0 - smoothstep(0.1, 0.7, d));
          }
          return max(0.0, d) * (11.0 + uHeavy * 3.0);
        }
        void main() {
          vec3 dir = fromSky(vUv);
          gl_FragColor = vec4(0.0);
          if (dir.y < -0.012) return;
          float up = max(dir.y, 0.0), t0 = shell(up, ${BASE}), t1 = min(shell(up, ${TOP}), t0 + 14.0);
          const int N = 60;
          float dt = (t1 - t0) / float(N), t = t0 + dt * 0.7 * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
          float through = 1.0, sun = 0.0, sky = 0.0, all = 0.0, k, k2;
          float mu = dot(dir, uSun);
          for (int i = 0; i < N; i++) {
            vec3 p = dir * t;
            float d = cloud(p, true, k);
            if (d > 0.002) {
              // toward the sun, in longer and longer steps
              float deep = 0.0, s = 0.07;
              for (int j = 0; j < 5; j++) { deep += cloud(p + uSun * s, j < 2, k2) * s * 0.9; s *= 1.85; }
              float a = 1.0 - exp(-d * dt * 2.6);
              // light that has gone straight through, and light that has bounced about inside
              float lit = exp(-deep * 1.7) * 0.66 + exp(-deep * 0.32) * 0.34;
              lit *= mix(1.0, 1.0 - exp(-d * 2.2 - 0.35), 0.45);
              float open = mix(0.42, 1.0, smoothstep(0.0, 0.7, k)) * (1.0 - 0.35 * smoothstep(0.5, 3.0, d));
              sun += through * a * lit; sky += through * a * open; all += through * a;
              through *= 1.0 - a;
              if (through < 0.02) break;
            }
            t += dt;
          }
          if (all < 0.003) return;
          // far off they melt into the air
          gl_FragColor = vec4(sun / all, sky / all, exp(-t0 * 0.035), 1.0 - through);
        }`,
    });
    const g = new THREE.PlaneGeometry(2, 2);
    this.quad = new THREE.Mesh(g, this.paint);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.draw(() => this.weave());
  }

  /** Draws into something that is not the view, whoever is looking. */
  private draw(fn: () => void) {
    const r = this.renderer, target = r.getRenderTarget(), xr = r.xr.enabled, auto = r.autoClear;
    r.xr.enabled = false; r.autoClear = false;
    fn();
    r.setRenderTarget(target); r.xr.enabled = xr; r.autoClear = auto;
  }

  /** The stuff clouds are made of: billows of three sizes, and one large, soft, uneven field. It repeats in every direction. */
  private weave() {
    const m = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, uniforms: { uZ: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        precision highp float; uniform float uZ; varying vec2 vUv;
        vec3 dots(vec3 p) { uvec3 q = uvec3(ivec3(p) + 64) * uvec3(1597334673u, 3812015801u, 2798796415u); uint n = q.x ^ q.y ^ q.z; q = n * uvec3(1597334673u, 3812015801u, 2798796415u); return vec3(q) / 4294967295.0; }
        float cells(vec3 p, float n) { p *= n; vec3 c = floor(p), f = p - c; float d = 9.0; for (int x = -1; x < 2; x++) for (int y = -1; y < 2; y++) for (int z = -1; z < 2; z++) { vec3 o = vec3(x, y, z), r = o + dots(mod(c + o, n)) - f; d = min(d, dot(r, r)); } return 1.0 - min(1.0, sqrt(d)); }
        float soft(vec3 p, float n) { p *= n; vec3 c = floor(p), f = p - c, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float s = 0.0;
          for (int i = 0; i < 8; i++) { vec3 o = vec3(i & 1, (i >> 1) & 1, i >> 2), g = dots(mod(c + o, n) + 17.0) * 2.0 - 1.0; vec3 w = mix(1.0 - u, u, o); s += dot(g, f - o) * w.x * w.y * w.z; } return s; }
        void main() {
          vec3 p = vec3(vUv, uZ);
          float a = cells(p, 4.0), b = cells(p, 8.0), c = cells(p, 16.0);
          float field = soft(p, 3.0) + soft(p, 6.0) * 0.5 + soft(p, 12.0) * 0.25;
          float billow = a * 0.6 + b * 0.28 + c * 0.12, body = clamp(field * 0.75 + 0.5, 0.0, 1.0);
          gl_FragColor = vec4(clamp((billow - 0.18) * 1.15 + (body - 0.5) * 0.5, 0.0, 1.0), b * 0.65 + c * 0.35, c, clamp(field * 1.05 + 0.5, 0.0, 1.0));
        }`,
    });
    this.quad.material = m;
    for (let z = 0; z < NOISE; z++) { m.uniforms.uZ.value = (z + 0.5) / NOISE; this.renderer.setRenderTarget(this.noise, z); this.renderer.render(this.scene, this.cam); }
    this.quad.material = this.paint; m.dispose();
  }

  private begin(k: number, sun: THREE.Vector3) {
    const u = this.paint.uniforms;
    this.busy = k; this.row = 0;
    this.blew[k].copy(this.gone);
    (u.uBlew.value as THREE.Vector2).copy(this.gone); (u.uSun.value as THREE.Vector3).copy(sun);
    u.uCover.value = this.made.cover = this.cover; u.uHeavy.value = this.made.heavy = this.heavy;
    this.made.sun.copy(sun);
  }
  private rows(n: number) {
    const t = this.pics[this.busy], y = this.row, k = Math.min(n, this.h - y);
    this.draw(() => {
      t.scissorTest = true; t.scissor.set(0, y, this.w, k); t.viewport.set(0, 0, this.w, this.h);
      this.renderer.setRenderTarget(t); this.renderer.render(this.scene, this.cam);
    });
    this.row += k;
    return this.row >= this.h;
  }

  /** All of it at once, for when nobody is looking. */
  fill(sun: THREE.Vector3) {
    this.begin(this.now, sun);
    while (!this.rows(96));
    this.busy = -1; this.next = this.now; this.u.uSwap.value = 0; this.rest = 14;
    this.show();
  }
  private show() {
    const { u, gone, blew } = this, a = blew[this.now], b = blew[this.next];
    u.uOld.value = this.pics[this.now].texture; u.uNew.value = this.pics[this.next].texture;
    u.uAge.value.set(gone.x - a.x, gone.y - a.y, gone.x - b.x, gone.y - b.y);
  }

  /** Each frame. `rate`: how many times as fast as usual the wind blows. */
  update(dt: number, sun: THREE.Vector3, rate = 1) {
    this.gone.addScaledVector(this.wind, dt * rate);
    const u = this.u, off = Math.abs(this.cover - this.made.cover) * 3 + Math.abs(this.heavy - this.made.heavy) * 2 + sun.distanceTo(this.made.sun) * 4, soon = off > 0.12;
    if (this.next !== this.now) {
      // the new one takes over
      u.uSwap.value = Math.min(1, u.uSwap.value + dt / (soon ? 1.2 : 4));
      if (u.uSwap.value >= 1) { this.now = this.next; u.uSwap.value = 0; this.rest = 14; }
    } else if (this.busy >= 0) {
      if (this.rows(soon ? 12 : 4)) { this.next = this.busy; this.busy = -1; }
    } else if ((this.rest -= dt) < 0 || soon) this.begin([0, 1, 2].find((k) => k !== this.now && k !== this.next)!, sun);
    this.show();
  }
}
