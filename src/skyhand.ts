import * as THREE from 'three';
import type { Stage } from './stage';
import type { Horde, Enemy } from './enemies';
import type { Villagers } from './villagers';
import type { Bending } from './elements';
import type { HandPose } from './gear';
import { heap, Puffs, type Puff } from './clouds';
import { noiseTexture } from './flow';
import { land } from './realm';

/**
 * Weather made by hand, over the village on the table. Its clouds can be taken
 * hold of. Drag one where you want it, close a fist on it and it rains, push
 * two together and they are one, big and dark, and shake that and it thunders.
 * With a hand on either side of it, a cloud pulls apart again.
 *
 * And a finger turned round and round in the air sets the air below it turning.
 *
 * `K` is how many metres of the village one real metre is.
 */
interface Cloud {
  at: THREE.Vector3; vel: THREE.Vector3; home: THREE.Vector3;
  /** 1 is a cloud of the usual size. It gets smaller as it rains, and fills again. */
  size: number; dark: number; seen: number;
  puffs: Omit<Puff, 'dark' | 'alpha'>[];
  hands: boolean[];
  /** Pressed flat by a fist (0 to 1), pulled long between two hands. */
  squeeze: number; pull: THREE.Vector3;
  rain: number; tick: number; stir: number; bolt: number; way: THREE.Vector3;
}
interface Spin { hist: { p: THREE.Vector3; t: number }[]; angle: number; turned: number; hub: THREE.Vector3; r: number }
const MOST = 5, FALLS = 3, DROPS = 240, WIDE = 0.2;

export class SkyHand {
  private clouds: Cloud[] = [];
  private puffs: Puffs;
  private falls: { mesh: THREE.Mesh; u: Record<string, THREE.IUniform>; cloud: Cloud | null }[] = [];
  private bow: THREE.Mesh; private bowT = 0; private rained = 0;
  private funnel: THREE.Mesh; private fu: Record<string, THREE.IUniform>;
  private spins: Spin[] = [0, 1].map(() => ({ hist: [], angle: 0, turned: 0, hub: new THREE.Vector3(), r: 0 }));
  private wind: { vane: ReturnType<Bending['whirl']>; at: THREE.Vector3; to: THREE.Vector3; r: number; t: number; hand: number; tick: number } | null = null;
  private clock = 0; private late = 0; private flash = 0;
  private told = [false, false];
  private v = new THREE.Vector3(); private w = new THREE.Vector3(); private c = new THREE.Color();
  private palmWas: (THREE.Vector3 | null)[] = [null, null];
  private struck = new Map<Enemy, number>();
  onNote: (title: string, sub: string) => void = () => {};
  /** Makes the whirlwind. */
  bending: Bending | null = null;

  constructor(private stage: Stage, private horde: Horde) {
    this.puffs = new Puffs(stage.scene, 90);
    // rain below a cloud: short upright strips that fall and start again
    const pos: number[] = [], seed: number[] = [], idx: number[] = [];
    for (let i = 0; i < DROPS; i++) { const s = [Math.random(), Math.random(), Math.random(), Math.random()]; for (let k = 0; k < 4; k++) { pos.push(k & 1 ? 1 : -1, k >> 1, 0); seed.push(...s); } idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 4)); g.setIndex(idx);
    for (let i = 0; i < FALLS; i++) {
      const u = { uTop: { value: new THREE.Vector3() }, uR: { value: 1 }, uFoot: { value: 0 }, uTime: { value: 0 }, uK: { value: 0 }, uFat: { value: 0.03 }, uSlow: { value: 0 }, uTint: { value: new THREE.Color('#cfe4f6') } };
      const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: u,
        vertexShader: /* glsl */ `
          attribute vec4 seed; uniform vec3 uTop; uniform float uR, uFoot, uTime, uK, uFat, uSlow; varying float vA;
          void main() {
            float tall = uTop.y - uFoot, fall = fract(seed.y + uTime * mix(1.35 + seed.w * 0.5, 0.2 + seed.w * 0.1, uSlow)), a = seed.x * 6.2832, d = sqrt(seed.z) * uR;
            vec3 p = vec3(uTop.x + cos(a) * d, uTop.y - fall * tall, uTop.z + sin(a) * d);
            p.xz += uSlow * uR * 0.12 * vec2(sin(uTime * 2.0 + seed.x * 30.0), cos(uTime * 1.7 + seed.z * 30.0));
            vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), p - cameraPosition));
            vA = step(seed.w, uK) * smoothstep(0.0, 0.08, fall) * mix(1.0 - position.y * 0.85, 1.0, uSlow);
            p += side * position.x * uFat * mix(1.0, 3.0, uSlow) + vec3(0.0, position.y * mix(uFat * 34.0 * (0.6 + seed.z), uFat * 6.0, uSlow), 0.0);
            p.y = max(p.y, uFoot);
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: 'uniform vec3 uTint; varying float vA; void main() { if (vA < 0.01) discard; gl_FragColor = vec4(uTint, vA * 0.85); }',
      }));
      mesh.frustumCulled = mesh.visible = false; mesh.renderOrder = 6;
      stage.scene.add(mesh);
      this.falls.push({ mesh, u, cloud: null });
    }
    // the whirlwind: two skins of torn air, one inside the other, on a spine that sways
    this.fu = { uNoise: { value: noiseTexture() }, uAt: { value: new THREE.Vector3() }, uR: { value: 5 }, uH: { value: 14 }, uTime: { value: 0 }, uK: { value: 0 }, uLean: { value: new THREE.Vector3() }, uSun: { value: stage.world.sunDir }, uLight: { value: 1 } };
    const skin = new THREE.CylinderGeometry(1, 1, 1, 40, 26, true).translate(0, 0.5, 0), n = skin.attributes.position.count, twin = new THREE.BufferGeometry(), at = new Float32Array(n * 6), layer = new Float32Array(n * 2), ix: number[] = [];
    for (let k = 0; k < 2; k++) { at.set(skin.attributes.position.array as Float32Array, k * n * 3); layer.fill(k, k * n, (k + 1) * n); for (let i = 0; i < skin.index!.count; i++) ix.push(skin.index!.getX(i) + k * n); }
    twin.setAttribute('position', new THREE.BufferAttribute(at, 3)); twin.setAttribute('layer', new THREE.BufferAttribute(layer, 1)); twin.setIndex(ix);
    this.funnel = new THREE.Mesh(twin, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.fu,
      vertexShader: /* glsl */ `
        attribute float layer; uniform vec3 uAt, uLean; uniform float uR, uH, uTime, uK; varying vec3 vN; varying vec2 vQ; varying float vL, vEdge;
        void main() {
          float t = position.y, a = atan(position.z, position.x), r = uR * (0.1 + 0.16 * exp(-t * 14.0) + 0.62 * pow(t, 1.7)) * mix(1.0, 0.62, layer) * (0.4 + 0.6 * uK);
          r *= 1.0 + 0.09 * sin(a * 3.0 - uTime * 9.0 + t * 7.0) + 0.05 * sin(a * 5.0 + uTime * 13.0 - t * 15.0);
          vec3 spine = uAt + vec3(sin(uTime * 1.9 + t * 4.2) * uR * 0.2 * t, t * uH * uK, cos(uTime * 1.4 + t * 3.6) * uR * 0.2 * t) + uLean * t * t;
          vec3 n = vec3(cos(a), -0.45, sin(a)), p = spine + vec3(cos(a), 0.0, sin(a)) * r;
          vN = normalize(n); vQ = vec2(a / 6.2832, t); vL = layer; vEdge = abs(dot(normalize(cameraPosition - p), normalize(vec3(n.x, 0.0, n.z))));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise; uniform vec3 uSun; uniform float uTime, uK, uLight; varying vec3 vN; varying vec2 vQ; varying float vL, vEdge;
        void main() {
          float go = uTime * mix(1.15, 1.7, vL);
          vec4 a = texture2D(uNoise, vec2(vQ.x * 2.0 + go + vQ.y * 1.7, vQ.y * 1.6 - uTime * 0.12)), b = texture2D(uNoise, vec2(vQ.x * 3.0 + go * 1.4 + vQ.y * 3.1, vQ.y * 3.4 - uTime * 0.3));
          float band = a.b * 0.55 + b.r * 0.45, d = smoothstep(0.34, 0.74, band);
          float alpha = (0.34 + 0.75 * d) * smoothstep(0.0, 0.03, vQ.y) * (1.0 - smoothstep(0.7, 1.0, vQ.y)) * smoothstep(0.0, 0.42, vEdge) * uK;
          if (alpha < 0.01) discard;
          vec3 dust = mix(vec3(0.62, 0.52, 0.38), vec3(0.86, 0.9, 0.95), smoothstep(0.02, 0.4, vQ.y)), c = dust * (0.62 + 0.4 * clamp(dot(vN, uSun), 0.0, 1.0)) * mix(0.72, 1.12, d) * uLight;
          gl_FragColor = vec4(c, min(0.94, alpha * mix(0.8, 0.95, vL)));
        }`,
    }));
    this.funnel.visible = this.funnel.frustumCulled = false; this.funnel.renderOrder = 8;
    stage.scene.add(this.funnel);
    // a rainbow stands over the village for a while after the rain
    this.bow = new THREE.Mesh(new THREE.RingGeometry(0.84, 1, 72, 1, 0, Math.PI), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uK: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uK; varying vec2 vP;
        void main() { float t = clamp((length(vP) - 0.84) / 0.16, 0.0, 1.0); vec3 c = clamp(abs(mod((1.0 - t) * 5.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); gl_FragColor = vec4(mix(c, vec3(1.0), 0.25), uK * 0.42 * smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(0.75, 1.0, t)) * smoothstep(0.0, 0.35, vP.y)); }`,
    }));
    this.bow.visible = false; this.bow.renderOrder = 5; this.bow.frustumCulled = false;
    stage.scene.add(this.bow);
  }

  /** Everything goes: the table is put away, or somebody is down in the village. */
  clear() {
    this.clouds = []; this.puffs.list.length = 0; this.puffs.mesh.visible = false;
    for (const f of this.falls) { f.mesh.visible = false; f.cloud = null; }
    this.bow.visible = this.funnel.visible = false; this.bowT = 0; this.fu.uK.value = 0;
    this.claims[0] = this.claims[1] = false;
    this.calm();
  }
  private calm() { this.wind?.vane.end(); this.wind = null; for (const s of this.spins) { s.hist.length = 0; s.turned = 0; } }

  /** Which hands are closed in a fist (or have the grip held). */
  fists = [false, false];
  /** This hand is at a cloud: a fist here wrings it out, and does nothing else. */
  readonly claims = [false, false];
  holds(hand: number) { return this.clouds.some((c) => c.hands[hand]); }
  /** Is the hand spinning up a wind? */
  spinning(hand: number) { return this.wind?.hand === hand && this.wind.t > 2.2; }

  private make(at: THREE.Vector3, size: number, dark = 0): Cloud {
    const c: Cloud = { at: at.clone(), vel: new THREE.Vector3(), home: at.clone(), size, dark, seen: 0, puffs: heap(14), hands: [false, false], squeeze: 0, pull: new THREE.Vector3(), rain: 0, tick: 0, stir: 0, bolt: 0, way: new THREE.Vector3() };
    this.clouds.push(c);
    return c;
  }
  /** How far it reaches from its middle. */
  private reach(c: Cloud, K: number) { return 0.5 * WIDE * K * Math.cbrt(c.size); }

  /** The cloud a hand is in, or at. */
  private near(p: THREE.Vector3, K: number, slack = 1.05) {
    let best: Cloud | null = null, bd = Infinity;
    for (const c of this.clouds) { const d = Math.hypot(p.x - c.at.x, (p.y - c.at.y) * 1.5, p.z - c.at.z) / this.reach(c, K); if (d < slack && d < bd) { bd = d; best = c; } }
    return best;
  }
  /** Would a pinch here take hold of a cloud? */
  hint(p: THREE.Vector3 | null, K: number) { return !!p && !!this.near(p, K, 0.9); }

  update(dt: number, points: (THREE.Vector3 | null)[], poses: (HandPose | null)[], closed: boolean[], busy: boolean[], K: number, folk: Villagers | null, inside: (x: number, z: number, pad?: number) => boolean, centre: THREE.Vector3, R: number) {
    const s = this.stage;
    this.clock += dt; this.flash = Math.max(0, this.flash - dt * 5);
    const high = centre.y + 0.31 * K;
    // --- there are always a few about; more drift in when some have rained away
    if (!this.clouds.length) for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.6; this.make(this.v.set(centre.x + Math.cos(a) * R * 0.55, high + (i - 1) * 0.02 * K, centre.z + Math.sin(a) * R * 0.55), 0.75 + i * 0.2); }
    else if (this.clouds.length < 3 && (this.late += dt) > 9) { this.late = 0; const a = Math.random() * 6.28; this.make(this.v.set(centre.x + Math.cos(a) * R, high, centre.z + Math.sin(a) * R), 0.4); }

    // --- hands on them
    for (let i = 0; i < 2; i++) {
      const o = poses[i], p = points[i], fist = !!o && this.fists[i], hold = closed[i] || fist, was = this.clouds.find((c) => c.hands[i]);
      const at = o && fist ? o.palm : p;
      if (was && (!hold || !at)) { was.hands[i] = false; was.home.copy(was.at).setY(high); }
      else if (!was && hold && at && !busy[i]) {
        const c = this.near(at, K);
        if (c) { c.hands[i] = true; c.way.set(0, 0, 0); s.fx.sfx.at(at).whoosh(); s.onHaptic(0.25, 30); if (!this.told[0]) { this.told[0] = true; this.onNote('A cloud of your own', 'Close your fist and it rains. Push two together, then shake'); } }
      }
      this.palmWas[i] = at?.clone() ?? null;
    }

    for (let i = 0; i < 2; i++) this.claims[i] = this.holds(i) || (!busy[i] && !!poses[i] && !!this.near(poses[i]!.palm, K, 1.15));

    for (let n = this.clouds.length - 1; n >= 0; n--) {
      const c = this.clouds[n], r = this.reach(c, K), by = [0, 1].filter((i) => c.hands[i]);
      c.seen = Math.min(1, c.seen + dt * 0.8); c.bolt -= dt;
      let fist = 0;
      if (by.length) {
        const at = by.map((i) => (this.fists[i] && poses[i] ? poses[i]!.palm : points[i]) ?? c.at);
        this.w.copy(at[0]); if (at[1]) this.w.add(at[1]).multiplyScalar(0.5);
        const before = this.v.copy(c.at);
        c.at.lerp(this.w, 1 - Math.exp(-dt * 13));
        const now = before.subVectors(c.at, before).divideScalar(dt * K);
        // back and forth, hard: it stirs
        if (now.dot(c.way) < 0 && now.length() > 0.22) { c.stir += 0.34; c.way.copy(now); } else if (now.length() > c.way.length() || now.dot(c.way) <= 0) c.way.copy(now);
        c.vel.copy(now).multiplyScalar(K);
        for (const i of by) if (this.fists[i] && poses[i]) fist++;
        if (at[1]) {
          c.pull.lerp(this.v.subVectors(at[1], at[0]).multiplyScalar(0.5), Math.min(1, dt * 14));
          if (at[0].distanceTo(at[1]) > r * 2.9 && this.clouds.length < MOST) {
            // torn in two
            const half = this.make(at[1], c.size * 0.55, c.dark * 0.5); half.seen = 1; half.hands[by[1]] = true; c.hands[by[1]] = false;
            c.size *= 0.55; c.dark *= 0.5; c.at.copy(at[0]); c.pull.set(0, 0, 0);
            s.fx.sfx.at(c.at).whoosh(); s.onHaptic(0.5, 60);
          }
        } else c.pull.multiplyScalar(Math.max(0, 1 - dt * 8));
      } else {
        // let go, it sails on a little, and then drifts slowly round
        c.pull.multiplyScalar(Math.max(0, 1 - dt * 8));
        c.vel.multiplyScalar(Math.max(0, 1 - dt * 2.4));
        c.at.addScaledVector(c.vel, dt);
        const dx = c.at.x - centre.x, dz = c.at.z - centre.z, d = Math.hypot(dx, dz) || 1, drift = 0.006 * K * dt;
        c.at.x += (-dz / d) * drift; c.at.z += (dx / d) * drift;
        if (d > R * 0.95) { c.at.x -= (dx / d) * dt * R * 0.25; c.at.z -= (dz / d) * dt * R * 0.25; }
        c.at.y += (high + Math.sin(this.clock * 0.5 + n * 2) * 0.006 * K - c.at.y) * Math.min(1, dt * 0.9);
        if (c.rain <= 0) c.size += (Math.max(1, c.size) - c.size) * Math.min(1, dt * 0.09);
      }
      c.stir = Math.max(0, c.stir - dt * 0.55);
      if (c.stir > 1 && c.bolt <= 0 && c.dark > 0.25) { c.bolt = 0.55; c.stir = 0.55; this.thunder(c, K, folk); }
      else if (c.stir > 1.2) { c.dark = Math.min(1, c.dark + 0.4); c.stir = 0.5; } // shaken up, it darkens
      if (c.size < 1.4 && !by.length) c.dark = Math.max(0, c.dark - dt * 0.02);
      c.squeeze += ((fist ? 1 : 0) - c.squeeze) * Math.min(1, dt * 9);

      // --- wrung out
      if (fist && c.size > 0.16) { if (c.rain <= 0) s.fx.sfx.at(c.at).splash(0.8); c.rain = 1.1; c.size -= dt * 0.055 * fist * Math.max(1, c.size); }
      if (c.rain > 0) { c.rain -= dt; this.pour(c, dt, K, folk, inside); }
      if (c.size <= 0.17 && c.rain <= 0) { this.clouds.splice(n, 1); this.late = 0; continue; }
      // --- two become one
      for (const o of this.clouds) {
        if (o === c || (by.length === 0 && !o.hands.some(Boolean))) continue;
        if (o.at.distanceTo(c.at) > (r + this.reach(o, K)) * 0.52 || c.seen < 1 || o.seen < 1) continue;
        const [big, small] = by.length ? [c, o] : [o, c];
        big.size = Math.min(3.2, big.size + small.size); big.dark = Math.min(1, Math.max(big.dark, small.dark) + 0.45);
        big.puffs = heap(Math.min(24, 14 + Math.round(big.size * 4)));
        for (let k = 0; k < 2; k++) if (small.hands[k] && !big.hands[k]) big.hands[k] = true;
        this.clouds.splice(this.clouds.indexOf(small), 1);
        s.fx.sfx.at(big.at).rumble(1, 0.4); s.onHaptic(0.6, 90);
        break;
      }
    }
    this.falling(dt, K);
    this.spin(dt, points, poses, closed, busy, K, folk, inside);
    this.twist(dt);
    this.rainbow(dt, centre, R);
    this.draw(K, dt);
  }

  // ---------------------------------------------------------------- what comes out of them

  private pour(c: Cloud, dt: number, K: number, folk: Villagers | null, inside: (x: number, z: number, pad?: number) => boolean) {
    const s = this.stage, r = this.reach(c, K) * 0.8, y = s.terrain.height(c.at.x, c.at.z);
    this.rained = Math.min(4, this.rained + dt);
    let f = this.falls.find((o) => o.cloud === c) ?? this.falls.find((o) => !o.cloud);
    if (f) { f.cloud = c; f.u.uTop.value.copy(c.at); f.u.uR.value = r; f.u.uFoot.value = Math.max(inside(c.at.x, c.at.z) ? s.ground(c.at.x, c.at.z) : y - 6, y - 6); }
    if (!inside(c.at.x, c.at.z, -r)) return;
    // it splashes where it lands
    for (let i = 0; i < 2; i++) if (Math.random() < dt * 34) {
      const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * r, x = c.at.x + Math.cos(a) * d, z = c.at.z + Math.sin(a) * d;
      if (!inside(x, z)) continue;
      const wet = s.terrain.waterDepth(x, z) > 0;
      this.v.set(x, wet ? s.terrain.waterLevel : s.ground(x, z), z); this.v.y += 0.1;
      if (wet && Math.random() < 0.3) s.terrain.ripple(this.v, 0.4);
      s.fx.smoke.emit(this.v, this.w.set(0, 1.4, 0), this.c.set('#e4f0fa'), 0.35, { size: 0.0045 * K, grow: 1.8, alpha: 0.5, drag: 1 });
    }
    if ((c.tick -= dt) > 0) return;
    c.tick = 0.25;
    this.v.set(c.at.x, y, c.at.z);
    s.nature.wet(this.v, r);
    folk?.shower(this.v, r);
    s.onHaptic(0.12, 40);
  }

  private falling(dt: number, K: number) {
    for (const f of this.falls) {
      const u = f.u, on = !!f.cloud && f.cloud.rain > 0 && this.clouds.includes(f.cloud);
      u.uK.value += ((on ? Math.min(1, 0.55 + f.cloud!.size * 0.3) : 0) - u.uK.value) * Math.min(1, dt * (on ? 6 : 3));
      u.uTime.value = (u.uTime.value + dt) % 3600; u.uFat.value = 0.0011 * K; u.uSlow.value = land.now.snow ? 1 : 0;
      u.uTint.value.set(land.now.snow ? '#ffffff' : '#c4def6');
      f.mesh.visible = u.uK.value > 0.02;
      if (!f.mesh.visible) f.cloud = null;
    }
  }

  private thunder(c: Cloud, K: number, folk: Villagers | null) {
    const s = this.stage, fx = s.fx, r = this.reach(c, K) * 1.5, white = new THREE.Color('#ffffff'), pale = new THREE.Color('#b8c8ff');
    // at whoever is under it, or the tallest thing that is
    const foe = this.horde.list.filter((e) => e.alive && Math.hypot(e.pos.x - c.at.x, e.pos.z - c.at.z) < r + 3).sort((a, b) => b.hp - a.hp)[0];
    const to = foe ? foe.pos.clone() : new THREE.Vector3(c.at.x + (Math.random() - 0.5) * r, 0, c.at.z + (Math.random() - 0.5) * r);
    if (!foe) { const hit = s.physics.raycast(this.v.set(to.x, c.at.y, to.z), new THREE.Vector3(0, -1, 0), 60); to.y = Math.max(s.terrain.height(to.x, to.z), hit?.point.y ?? -99); }
    const w = 0.0016 * K;
    let prev = c.at.clone();
    for (let i = 1; i <= 7; i++) {
      const p = c.at.clone().lerp(to, i / 7);
      if (i < 7) p.add(this.v.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.4, Math.random() - 0.5).multiplyScalar(0.05 * K));
      fx.segs.timedLine(prev, p, w, white, 0.3); fx.segs.timedLine(prev, p, w * 3, pale, 0.22);
      if (i < 6 && Math.random() < 0.4) fx.segs.timedLine(p, p.clone().add(this.v.set(Math.random() - 0.5, -0.5, Math.random() - 0.5).multiplyScalar(0.08 * K)), w * 0.6, pale, 0.2);
      prev = p;
    }
    this.flash = 0.8;
    fx.shock(to, pale, 3, 0.35, 0.4); fx.sparks(to, pale, 18, 6); fx.sfx.at(to).thunder(); s.onHaptic(0.9, 110);
    s.nature.shock(to);
    for (const e of [...this.horde.list]) if (e.alive && e.pos.distanceTo(to) < 3.4 + e.radius) e.damage(65, 'bolt', to);
    // on a quiet day it may take a chimney with it
    if (!folk || folk.quiet) s.blast(to, { radius: 3, strength: 4, breakRadius: 1, maxBreak: 3, damage: 0, trees: 0.9, fx: 0 });
  }

  private rainbow(dt: number, centre: THREE.Vector3, R: number) {
    const k = (this.bow.material as THREE.ShaderMaterial).uniforms.uK, wet = this.clouds.some((c) => c.rain > 0);
    if (!wet && this.rained > 2.5 && !land.now.snow && land.now.liquid === 'water') { this.rained = 0; this.bowT = 16; }
    if (!wet) this.rained = Math.max(0, this.rained - dt * 0.2);
    this.bowT -= dt;
    k.value += ((this.bowT > 0 ? 1 : 0) - k.value) * Math.min(1, dt * 0.8);
    this.bow.visible = k.value > 0.01;
    if (!this.bow.visible) return;
    const eye = this.stage.head, dx = centre.x - eye.x, dz = centre.z - eye.z, d = Math.hypot(dx, dz) || 1;
    this.bow.position.set(centre.x + (dx / d) * R * 0.55, centre.y - 2, centre.z + (dz / d) * R * 0.55);
    this.bow.rotation.set(0, Math.atan2(-dx, -dz), 0); this.bow.scale.set(R * 0.78, R * 0.6, 1);
  }

  // ---------------------------------------------------------------- a finger going round and round

  private spin(dt: number, points: (THREE.Vector3 | null)[], poses: (HandPose | null)[], closed: boolean[], busy: boolean[], K: number, folk: Villagers | null, inside: (x: number, z: number, pad?: number) => boolean) {
    for (let i = 0; i < 2; i++) {
      const S = this.spins[i], p = points[i];
      if (!p || closed[i] || busy[i] || this.holds(i) || !inside(p.x, p.z, -2)) { S.hist.length = 0; S.turned = 0; continue; }
      S.hist.push({ p: p.clone(), t: this.clock });
      while (S.hist.length && this.clock - S.hist[0].t > 0.75) S.hist.shift();
      if (S.hist.length < 12) continue;
      S.hub.set(0, 0, 0); for (const h of S.hist) S.hub.add(h.p); S.hub.divideScalar(S.hist.length);
      const a = Math.atan2(p.z - S.hub.z, p.x - S.hub.x), r = Math.hypot(p.x - S.hub.x, p.z - S.hub.z) / K;
      const turn = Math.atan2(Math.sin(a - S.angle), Math.cos(a - S.angle)); S.angle = a;
      S.r += (r - S.r) * Math.min(1, dt * 5);
      const good = r > 0.009 && r < 0.11 && Math.abs(turn) / dt > 4 && Math.abs(turn) < 1.4;
      if (good && (S.turned === 0 || Math.sign(turn) === Math.sign(S.turned))) S.turned += turn; else S.turned *= Math.max(0, 1 - dt * (good ? 9 : 4));
      if (Math.abs(S.turned) < 9.5) continue; // a turn and a half
      S.turned = Math.sign(S.turned) * 9.5;
      const ground = this.stage.terrain.height(S.hub.x, S.hub.z), R = THREE.MathUtils.clamp(S.r * K * 1.9, 3.6, 8);
      if (this.wind) { if (this.wind.hand === i || this.wind.t < 2) { this.wind.hand = i; this.wind.t = 3.4; this.wind.to.copy(S.hub); this.wind.r = R; } continue; }
      if (!this.bending || p.y - ground < 0.02 * K) continue;
      const at = S.hub.clone().setY(this.stage.ground(S.hub.x, S.hub.z));
      this.wind = { vane: this.bending.whirl(at, R), at, to: S.hub.clone(), r: R, t: 3.4, hand: i, tick: 0 };
      this.stage.onHaptic(0.7, 120);
      if (!this.told[1]) { this.told[1] = true; this.onNote('A whirlwind', 'It goes where your finger goes, for as long as you keep turning'); }
    }
    const W = this.wind;
    if (!W) return;
    const s = this.stage;
    W.t -= dt;
    // it follows, a little behind; left to itself it wanders off
    if (W.t < 2.2) { const a = this.clock * 1.3; W.to.x += Math.cos(a) * 5 * dt; W.to.z += Math.sin(a * 0.7) * 5 * dt; }
    this.v.subVectors(W.to, W.at).setY(0); W.at.addScaledVector(this.v, Math.min(1, dt * 2.6));
    if (!inside(W.at.x, W.at.z)) W.t = Math.min(W.t, 0);
    W.at.y = s.ground(W.at.x, W.at.z);
    const rough = !folk || folk.quiet;
    W.vane.lead(W.at, W.r, rough ? 1 : 0);
    if (W.t <= 0) { W.vane.end(); this.wind = null; return; }
    if ((W.tick -= dt) > 0) return;
    W.tick = 0.15;
    folk?.whirl(W.at, W.r * 0.62);
    s.onHaptic(0.2, 40);
    for (const e of [...this.horde.list]) {
      const dx = e.pos.x - W.at.x, dz = e.pos.z - W.at.z, d = Math.hypot(dx, dz);
      if (!e.alive || e.airborne || e.carried || d > W.r * 0.75 + e.radius || this.clock - (this.struck.get(e) ?? -9) < 0.8) continue;
      this.struck.set(e, this.clock);
      e.hurl(this.v.set((-dz / (d || 1)) * 24 + dx * 0.6, 30, (dx / (d || 1)) * 24 + dz * 0.6));
      e.damage(22, 'impact');
    }
  }

  private twist(dt: number) {
    const u = this.fu, W = this.wind, k = u.uK;
    k.value += ((W ? Math.min(1, W.t * 1.4) : 0) - k.value) * Math.min(1, dt * (W ? 3 : 4));
    this.funnel.visible = k.value > 0.02;
    if (!this.funnel.visible) return;
    u.uTime.value = (u.uTime.value + dt) % 1000; u.uLight.value = 0.35 + 0.65 * this.stage.world.daylight;
    if (!W) return;
    // the top of it hangs back as it goes, or reaches for the finger
    this.v.subVectors(W.at, u.uAt.value).divideScalar(Math.max(dt, 1e-3)).multiplyScalar(-0.35).clampLength(0, W.r * 0.8);
    u.uLean.value.lerp(this.v, Math.min(1, dt * 3)); u.uAt.value.copy(W.at); u.uR.value += (W.r - u.uR.value) * Math.min(1, dt * 4); u.uH.value = u.uR.value * 3.3;
  }

  // ---------------------------------------------------------------- how it looks

  private draw(K: number, dt: number) {
    const s = this.stage, L = this.puffs.list, u = this.puffs.u, day = s.world.daylight;
    L.length = 0;
    u.uSun.value.copy(s.world.sunDir); u.uTime.value = (u.uTime.value + dt) % 1000; u.uFlash.value = this.flash; u.uGrain.value = 22 / K;
    u.uLit.value.copy(s.world.sunColor).lerp(this.c.set('#ffffff'), 0.72).multiplyScalar(0.35 + 0.65 * day); u.uShade.value.set('#93a8d2').multiplyScalar(0.3 + 0.7 * day);
    for (const c of this.clouds) {
      const w = this.reach(c, K) * 2, long = c.pull.length(), q = c.squeeze, thin = 1 / (1 + (long / w) * 1.1), shiver = c.stir * 0.012 * w;
      for (const p of c.puffs) {
        const breathe = 1 + 0.04 * Math.sin(this.clock * 0.9 + p.seed * 9), k = p.x * 2;
        L.push({
          x: c.at.x + p.x * w * thin * (1 - q * 0.22) + c.pull.x * k * 0.9 + (Math.random() - 0.5) * shiver,
          y: c.at.y + p.y * w * (1 - q * 0.45) + c.pull.y * k * 0.9 + (Math.random() - 0.5) * shiver,
          z: c.at.z + p.z * w * thin * (1 - q * 0.22) + c.pull.z * k * 0.9 + (Math.random() - 0.5) * shiver,
          r: p.r * w * breathe * (thin * 0.5 + 0.5) * (1 - q * 0.1), h: p.h, dark: Math.min(1, c.dark * 0.8 + q * 0.3 + (c.rain > 0 ? 0.15 : 0)), alpha: c.seen * Math.min(1, c.size * 2.5), seed: p.seed,
        });
      }
    }
    this.puffs.show(s.head);
  }
}
