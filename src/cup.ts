import * as THREE from 'three';
import type { Stage } from './stage';
import type { Horde } from './enemies';
import type { HandPose } from './gear';
import { FOUNTAIN, WELL, type Vessel } from './nature';
import { STREAK } from './effects';
import { land } from './realm';

/**
 * Water in your hands. Dip an open palm in the river, the fountain or the well
 * and lift: a pool of it comes up in the hollow of your hand, and swings as
 * you move. Two hands together hold more. Tip them and it runs out in a stream
 * over whatever is below. On the ash fields it is lava, and in the frost, snow.
 *
 * All lengths here are in real metres, times `K`: how many metres of the village
 * one real metre is.
 */
type Kind = 'water' | 'lava' | 'snow';
const KINDS: Kind[] = ['water', 'lava', 'snow'];
const TINT: Record<Kind, THREE.Color> = { water: new THREE.Color('#bfeaff'), lava: new THREE.Color('#ff7a24'), snow: new THREE.Color('#f4f9ff') };

class Pool {
  /** How full the hand is, 0 to 1, and with what. */
  full = 0; kind: Kind = 'water';
  readonly mesh: THREE.Mesh; readonly stream: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial; readonly flow: THREE.ShaderMaterial;
  at = new THREE.Vector3(); was = new THREE.Vector3(); vel = new THREE.Vector3();
  /** How the surface leans, and how fast that is changing. */
  lean = new THREE.Vector2(); sway = new THREE.Vector2();
  wet = 0; lost = 0; dipped = false;
  /** The stream: how far it has come down, how far its tail has, and where it lands. */
  head = 0; tail = 0; drop = 0; pouring = false; owed = 0; tick = 0; lip = new THREE.Vector3(); foot = new THREE.Vector3();
  constructor(stage: Stage, body: THREE.BufferGeometry, pipe: THREE.BufferGeometry, u: Record<string, THREE.IUniform>) {
    this.mat = liquid(u, false); this.flow = liquid(u, true);
    this.mesh = new THREE.Mesh(body, this.mat); this.stream = new THREE.Mesh(pipe, this.flow);
    for (const m of [this.mesh, this.stream]) { m.visible = false; m.frustumCulled = false; m.renderOrder = 6; stage.scene.add(m); }
  }
}

export class Cup {
  private pools: Pool[];
  private u: Record<string, THREE.IUniform>;
  private joined = 0;
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private told = false;
  onNote: (title: string, sub: string) => void = () => {};

  constructor(private stage: Stage, private horde: Horde) {
    this.u = { uTime: stage.terrain.uTime, uSun: { value: stage.world.sunDir }, uSky: { value: stage.world.skyColor }, uLight: { value: 1 } };
    const body = drop(), pipe = new THREE.CylinderGeometry(1, 1, 1, 10, 12, true).translate(0, -0.5, 0);
    this.pools = [0, 1].map(() => new Pool(stage, body, pipe, this.u));
  }

  /** Is there something in this hand? */
  holds(i: number) { return this.pools[i].full > 0.04; }
  /** Is it dipping or full: should a hand round a controller open up? */
  open(i: number) { return this.holds(i) || this.pools[i].dipped; }
  clear() { for (const p of this.pools) { p.full = p.head = p.tail = p.owed = 0; p.pouring = p.dipped = p.mesh.visible = p.stream.visible = false; } }

  /** What there is to scoop here, and how high it stands. */
  private source(p: THREE.Vector3, K: number): { y: number; kind: Kind; from: Vessel } | null {
    const { terrain, nature } = this.stage, near = (o: { x: number; z: number }, r: number) => Math.hypot(p.x - o.x, p.z - o.z) < r + 0.03 * K;
    if (nature.fountain > 2 && near(FOUNTAIN, 1.86)) return { y: nature.surface('fountain'), kind: 'water', from: 'fountain' };
    if (nature.well > 2 && near(WELL, 0.62)) return { y: nature.surface('well'), kind: 'water', from: 'well' };
    if (land.now.liquid !== 'none') for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = p.x + a * 0.028 * K, z = p.z + b * 0.028 * K;
      if (terrain.waterLevel - terrain.height(x, z) > 0.08 && terrain.frozen(x, z) < 0.5) return { y: terrain.waterLevel, kind: land.now.liquid === 'lava' ? 'lava' : 'water', from: 'open' };
    }
    if (land.now.snow) return { y: terrain.height(p.x, p.z), kind: 'snow', from: 'open' };
    return null;
  }

  update(dt: number, poses: (HandPose | null)[], shut: boolean[], K: number, low: number, inside: (x: number, z: number, pad?: number) => boolean) {
    const s = this.stage, { fx, terrain, nature } = s;
    this.u.uLight.value = s.world.daylight;
    this.pools.forEach((p, i) => {
      const h = poses[i];
      p.dipped = false;
      p.wet = Math.max(0, p.wet - dt);
      if (!h) {
        // out of sight for a moment is no reason to spill it
        if (p.full && (p.lost += dt) > 0.5) p.full = Math.max(0, p.full - dt * 3);
        this.fall(p, dt, K, low, inside, 0);
        return;
      }
      p.lost = 0;
      const fist = shut[i] || (h.bare && h.open < 1.15), level = h.up.y;
      p.at.copy(h.palm);
      const moved = this.v.subVectors(p.at, p.was).divideScalar(dt * K);
      if (moved.length() > 12) moved.set(0, 0, 0);
      p.was.copy(p.at);
      // --- the surface leans away from where the hand is pushed, and swings back
      const ax = (moved.x - p.vel.x) / dt, az = (moved.z - p.vel.z) / dt;
      p.vel.lerp(moved, Math.min(1, dt * 20));
      p.sway.x += (-p.lean.x * 160 - p.sway.x * 5 - THREE.MathUtils.clamp(ax, -12, 12) * 5) * dt; p.sway.y += (-p.lean.y * 160 - p.sway.y * 5 - THREE.MathUtils.clamp(az, -12, 12) * 5) * dt;
      p.lean.addScaledVector(p.sway, dt).clampLength(0, 0.75);

      // --- in the water
      const src = !fist && level > 0.45 && inside(p.at.x, p.at.z, -2) ? this.source(p.at, K) : null;
      if (src && p.at.y < src.y + 0.034 * K && p.at.y > src.y - 0.08 * K && (p.kind === src.kind || p.full < 0.05)) {
        if (!p.full) { fx.sfx.at(p.at).splash(0.5); s.onHaptic(0.4, 60); terrain.ripple(this.v.copy(p.at).setY(src.y), 1); }
        p.dipped = true;
        p.kind = src.kind;
        const more = Math.min(1 - p.full, dt * 3);
        p.full += more;
        if (more > 0 && src.kind === 'water') nature.scoop(src.from, more * 9);
        p.wet = 1.4;
        if (p.vel.length() > 0.12 && Math.random() < dt * 5) terrain.ripple(this.v.copy(p.at).setY(src.y), 0.5);
        if (!this.told && p.full > 0.9) { this.told = true; this.onNote(src.kind === 'lava' ? 'A handful of fire' : src.kind === 'snow' ? 'A handful of snow' : 'Water in your hand', 'Lift it, then tip your hand to pour'); }
      }

      // --- out of the hand: a drop now and then, a stream when it is tipped, all of it from a fist
      let rate = 0;
      if (p.full > 0 && !p.dipped) {
        rate = p.kind === 'snow' ? 0 : 0.012;
        if (fist) rate = 3; else if (level < 0.62) rate = THREE.MathUtils.lerp(0.35, 3.2, THREE.MathUtils.clamp((0.62 - level) / 0.6, 0, 1));
        const slosh = p.lean.length(); if (slosh > 0.55) rate += (slosh - 0.55) * 1.5;
      }
      const out = Math.min(p.full, rate * dt);
      p.full -= out;
      if (p.full < 0.015) { p.owed += p.full; p.full = 0; }
      if (rate > 0.3 && out > 0) {
        const side = this.v.copy(h.up).setY(0); if (side.lengthSq() > 1e-4) side.normalize();
        p.lip.copy(h.palm).addScaledVector(side, 0.032 * K).addScaledVector(h.up, 0.004 * K);
      }
      this.fall(p, dt, K, low, inside, rate > 0.3 ? out : 0);
      // --- what clings to the hand runs off it
      if (p.kind !== 'snow' && (p.wet > 0 || p.full > 0) && !p.dipped && Math.random() < dt * (p.wet > 0 ? 26 * p.wet : 1.5)) {
        this.v.copy(h.palm).addScaledVector(h.up, -0.012 * K).add(this.w.set((Math.random() - 0.5) * 0.06 * K, 0, (Math.random() - 0.5) * 0.06 * K));
        fx.glow.emit(this.v, this.w.set(p.vel.x * K * 0.5, -2, p.vel.z * K * 0.5), TINT[p.kind], 0.8, { size: 0.0035 * K, gravity: -70, drag: 0, shape: STREAK });
      }
    });
    this.show(dt, poses, K);
  }

  private show(dt: number, poses: (HandPose | null)[], K: number) {
    const [a, b] = this.pools, near = poses[0] && poses[1] && a.full > 0 && b.full > 0 && a.kind === b.kind && a.at.distanceTo(b.at) < 0.13 * K;
    this.joined += ((near ? 1 : 0) - this.joined) * Math.min(1, dt * 9);
    // two hands together are one bowl
    if (near) { const d = (b.full - a.full) * Math.min(1, dt * 6) * 0.5; a.full += d; b.full -= d; }
    this.pools.forEach((p, i) => {
      const h = poses[i];
      p.mesh.visible = !!h && p.full > 0.02 && !(i === 1 && this.joined > 0.97);
      if (!h || !p.mesh.visible) return;
      const f = Math.sqrt(p.full), m = p.mesh, yaw = Math.atan2(h.along.x, h.along.z), j = this.joined;
      m.position.copy(h.palm).addScaledVector(h.along, 0.012 * K).setY(h.palm.y + (0.004 + 0.012 * f) * K);
      m.rotation.set(0, yaw, 0);
      m.scale.set(0.034 * f * K, 0.016 * (0.35 + 0.65 * f) * K, 0.047 * f * K);
      const o = this.pools[1 - i], ho = poses[1 - i];
      if (j > 0.01 && ho) {
        const c = this.v.copy(p.at).add(o.at).multiplyScalar(0.5), across = this.w.subVectors(b.at, a.at), wide = Math.hypot(across.x, across.z), y = Math.atan2(-across.z, across.x);
        c.y += 0.02 * K;
        m.position.lerp(c, j);
        m.rotation.y = yaw + Math.atan2(Math.sin(y - yaw), Math.cos(y - yaw)) * j;
        m.scale.lerp(this.w.set((wide / 2 + 0.036 * K) * f, 0.024 * f * K, 0.05 * f * K), j);
      }
      const u = p.mat.uniforms, c = Math.cos(m.rotation.y), s = Math.sin(m.rotation.y);
      u.uKind.value = KINDS.indexOf(p.kind);
      u.uLean.value.set((p.lean.x * c - p.lean.y * s) * m.scale.x / m.scale.y, (p.lean.x * s + p.lean.y * c) * m.scale.z / m.scale.y).multiplyScalar(0.55);
      u.uStir.value = Math.min(1, 0.25 + p.sway.length() * 0.25 + (p.dipped ? 0.5 : 0));
    });
  }

  /** What has left the hand, on its way down. */
  private fall(p: Pool, dt: number, K: number, low: number, inside: (x: number, z: number, pad?: number) => boolean, out: number) {
    const pour = out > 0;
    p.owed += out;
    if (pour && !p.pouring) { p.head = p.tail = p.drop = 0; p.pouring = true; p.tick = 0; }
    if (!p.pouring) { p.stream.visible = false; p.owed = 0; return; }
    p.tick -= dt;
    if (p.tick <= 0) {
      p.tick = 0.12;
      const over = inside(p.lip.x, p.lip.z, 0.2), hit = over ? this.stage.physics.raycast(p.lip, this.v.set(0, -1, 0), 60) : null, g = this.stage.terrain;
      p.foot.set(p.lip.x, over ? Math.max(g.height(p.lip.x, p.lip.z), g.waterLevel * (land.now.liquid === 'none' ? 0 : 1) - (land.now.liquid === 'none' ? 99 : 0)) : low, p.lip.z);
      if (hit?.piece && hit.point.y > p.foot.y) p.foot.y = hit.point.y;
      const reached = p.head >= p.lip.y - p.foot.y;
      if (reached && p.owed > 0) { if (over) this.land(p.kind, p.foot, p.owed, K); p.owed = 0; }
    }
    p.drop += dt * 3.2 * K; // (as it falls in front of your eyes, not as it would seem from down there)
    const L = Math.max(0.01, p.lip.y - p.foot.y);
    p.head = Math.min(L, p.head + p.drop * dt + 0.25 * K * dt);
    if (!pour) { p.tail += p.drop * dt * 0.8 + 0.2 * K * dt; if (p.tail >= p.head) { p.pouring = p.stream.visible = false; if (p.owed > 0 && inside(p.lip.x, p.lip.z, 0.2)) this.land(p.kind, p.foot, p.owed, K); p.owed = 0; return; } }
    const m = p.stream, r = THREE.MathUtils.clamp(Math.sqrt(Math.max(out / Math.max(dt, 1e-3), 0.12) / 3), 0.15, 1) * 0.011 * K;
    m.visible = p.kind !== 'snow';
    m.position.copy(p.lip).setY(p.lip.y - p.tail);
    m.scale.set(pour ? r : m.scale.x, Math.max(0.01, p.head - p.tail), pour ? r : m.scale.z);
    p.flow.uniforms.uKind.value = KINDS.indexOf(p.kind);
    p.flow.uniforms.uLong.value = m.scale.y / K;
    if (Math.random() < dt * 40) {
      this.v.copy(p.lip).setY(p.lip.y - Math.random() * p.head);
      if (p.kind === 'snow') this.stage.fx.smoke.emit(this.v, this.w.set((Math.random() - 0.5) * 3, -12, (Math.random() - 0.5) * 3), TINT.snow, 0.7, { size: 0.012 * K, grow: 0.8, alpha: 0.9, drag: 0.4, gravity: -30 });
      else this.stage.fx.glow.emit(this.v, this.w.set((Math.random() - 0.5) * 5, -8, (Math.random() - 0.5) * 5), TINT[p.kind], 0.6, { size: 0.003 * K, gravity: -70, drag: 0, shape: STREAK });
    }
  }

  /** It comes down on something. `much`: 1 is a whole handful. */
  private land(kind: Kind, at: THREE.Vector3, much: number, K: number) {
    const s = this.stage, { fx, nature, terrain } = s, big = K / 66, r = (1.6 + 3 * much) * big;
    if (kind === 'water') {
      const into = Math.hypot(at.x - FOUNTAIN.x, at.z - FOUNTAIN.z) < 2 ? 'fountain' : Math.hypot(at.x - WELL.x, at.z - WELL.z) < 1.1 ? 'well' : 'open';
      if (into !== 'open' && land.now.fountain) nature.scoop(into, -much * 9);
      nature.wet(at, r);
      fx.splash(at, (0.6 + 1.6 * much) * big);
      if (terrain.waterDepth(at.x, at.z) > 0.05) terrain.ripple(at, 1);
      fx.sfx.at(at).splash(0.4 + much);
    } else if (kind === 'lava') {
      nature.ignite(at, r * 0.7, 0.8);
      terrain.char(at, r * 0.6, 0.8);
      fx.glow.burst(at, 14, 6, TINT.lava, 0.7, { size: 0.12, gravity: -12, shape: STREAK });
      fx.sfx.at(at).sear();
    } else {
      terrain.frost(at, r, 0.7);
      fx.dust(at, 1);
    }
    for (const e of [...this.horde.list]) {
      if (!e.alive || Math.hypot(e.root.x - at.x, e.root.z - at.z) > r + e.radius || Math.abs(e.root.y - at.y) > 6) continue;
      e.damage((kind === 'lava' ? 26 : 6) + much * (kind === 'lava' ? 120 : 60), kind === 'lava' ? 'fire' : kind === 'snow' ? 'ice' : 'water', at);
      if (kind === 'snow') e.freeze(1 + much * 4);
      else if (much > 0.25 && e.liftable) e.hurl(this.v.set(e.root.x - at.x, 0, e.root.z - at.z).setLength(8).setY(12));
    }
  }
}

/** A dome over a bowl, one metre each way from the middle. `top`: 1 on the open surface. */
function drop() {
  const R = 8, N = 28, pos: number[] = [], top: number[] = [], idx: number[] = [];
  for (const up of [1, 0]) {
    const base = pos.length / 3;
    for (let i = 0; i <= R; i++) for (let k = 0; k <= N; k++) {
      const r = i / R, a = (k / N) * Math.PI * 2, y = up ? 0.3 * (1 - r ** 4) : -Math.sqrt(1 - r * r);
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r); top.push(up);
    }
    for (let i = 0; i < R; i++) for (let k = 0; k < N; k++) { const a = base + i * (N + 1) + k, b = a + N + 1; if (up) idx.push(a, a + 1, b, b, a + 1, b + 1); else idx.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('top', new THREE.Float32BufferAttribute(top, 1)); g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function liquid(shared: Record<string, THREE.IUniform>, stream: boolean) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: stream ? THREE.DoubleSide : THREE.FrontSide, defines: stream ? { STREAM: '' } : {},
    uniforms: { ...shared, uKind: { value: 0 }, uLean: { value: new THREE.Vector2() }, uStir: { value: 0.3 }, uLong: { value: 0.1 } },
    vertexShader: /* glsl */ `
      uniform float uTime; uniform vec2 uLean; uniform float uStir; uniform float uLong;
      #ifndef STREAM
      attribute float top;
      #endif
      varying vec3 vN; varying vec3 vW; varying vec3 vP; varying float vTop;
      void main() {
        vec3 p = position, n = normal;
        #ifdef STREAM
          vTop = 0.0;
          float d = -p.y;
          // it draws together as it speeds up, and shivers
          float k = mix(1.0, 0.42, sqrt(d)) * (1.0 + 0.16 * sin(d * uLong * 260.0 - uTime * 38.0) + 0.1 * sin(d * uLong * 610.0 - uTime * 61.0));
          p.xz *= k * (d < 0.04 ? 1.6 : 1.0);
          p.x += 0.35 * sin(d * uLong * 90.0 - uTime * 17.0) * d;
        #else
          vTop = top;
          float r = length(p.xz);
          float rip = (0.10 * sin(r * 11.0 - uTime * 9.0) + 0.07 * sin(p.x * 7.0 + uTime * 6.0) * sin(p.z * 6.0 - uTime * 5.0)) * uStir * (1.0 - r * r);
          // it lies in a hand, not in a dish: the edge follows the creases
          float a = atan(p.z, p.x), rag = 1.0 + (0.07 * sin(a * 3.0 + 0.8) + 0.05 * sin(a * 5.0 - 1.1) + 0.035 * sin(a * 8.0 + uTime * 1.7)) * r;
          p.xz *= rag;
          p.y += rip * top + dot(uLean, p.xz) * mix(0.35, 1.0, top);
          n.xz -= (uLean + vec2(cos(p.x * 7.0 + uTime * 6.0), cos(p.z * 6.0 - uTime * 5.0)) * 0.35 * uStir) * top;
        #endif
        vP = p;
        vN = normalize(mat3(modelMatrix) * (n / vec3(dot(modelMatrix[0].xyz, modelMatrix[0].xyz), dot(modelMatrix[1].xyz, modelMatrix[1].xyz), dot(modelMatrix[2].xyz, modelMatrix[2].xyz))));
        vec4 w = modelMatrix * vec4(p, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uKind; uniform vec3 uSun; uniform vec3 uSky; uniform float uLight; uniform float uLong;
      varying vec3 vN; varying vec3 vW; varying vec3 vP; varying float vTop;
      void main() {
        vec3 V = normalize(cameraPosition - vW), N = normalize(vN);
        if (dot(N, V) < 0.0) N = -N;
        float r = length(vP.xz), fres = pow(1.0 - max(dot(N, V), 0.0), 3.0), sun = max(dot(N, normalize(uSun + V)), 0.0);
        #ifdef STREAM
          float line = 0.5 + 0.5 * sin(atan(vP.z, vP.x) * 3.0 + vP.y * uLong * 120.0 + uTime * 30.0), rim = 0.0;
        #else
          // light gathers into a moving net on the bottom of anything clear
          vec2 c = vP.xz * 5.0 + vec2(uTime * 0.7, -uTime * 0.5);
          float line = pow(1.0 - abs(sin(c.x + 1.4 * sin(c.y * 1.3)) * cos(c.y - 1.2 * sin(c.x * 0.9))), 2.2), rim = smoothstep(0.8, 0.98, r);
        #endif
        vec4 o;
        if (uKind < 0.5) {
          vec3 deep = mix(vec3(0.01, 0.2, 0.48), vec3(0.04, 0.42, 0.66), smoothstep(0.1, 0.95, r));
          vec3 col = deep + vec3(0.06, 0.26, 0.3) * line * 0.4;
          col = mix(col, uSky * 0.85, 0.05 + 0.5 * fres);
          col = mix(col, vec3(0.75, 0.93, 1.0), rim * 0.25);
          o = vec4(col * (0.35 + 0.65 * uLight) + vec3(1.0, 0.95, 0.85) * (pow(sun, 90.0) * 1.8 + pow(sun, 14.0) * 0.12), mix(0.72, 0.95, max(fres, max(rim * 0.7, line * 0.4))));
        } else if (uKind < 1.5) {
          float crust = smoothstep(0.35, 0.8, 0.5 + 0.5 * sin(vP.x * 9.0 + sin(vP.z * 7.0 + uTime) * 1.7) * cos(vP.z * 8.0 - uTime * 0.6));
          o = vec4(mix(vec3(0.95, 0.22, 0.02), vec3(0.2, 0.03, 0.01), crust * 0.8) + vec3(0.5, 0.24, 0.03) * line * 0.45, 1.0);
        } else {
          float g = fract(sin(dot(floor(vP.xz * 26.0), vec2(12.99, 78.2))) * 43758.5);
          o = vec4((vec3(0.5, 0.58, 0.72) + 0.22 * max(dot(N, uSun), 0.0) + 0.1 * g + step(0.975, g) * 0.4) * (0.4 + 0.6 * uLight), 1.0);
        }
        gl_FragColor = o;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
