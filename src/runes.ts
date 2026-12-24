import * as THREE from 'three';
import { noiseTexture } from './flow';
import { dyed } from './dye';
import { lengthOf, PERFECT, readGlyph, type RuneId } from './glyphs';
import type { Fx } from './effects';
import type { Aim } from './spells';

/**
 * Spells drawn in the air: point a finger and it leaves a line of light. Draw
 * one of nine shapes and the line snaps into a rune, which flies to the hand
 * and waits there. The next cast lets it go. Three of them (a circle, a
 * figure of eight and a heart) are for the caster, and go off at once.
 */
export interface Rune { id: RuneId; name: string; color: string; hint: string; /** Goes off as soon as it is drawn. */ now?: boolean }
export const RUNES: Rune[] = [
  { id: 'triangle', name: 'Three Suns', color: '#ff8a2a', hint: 'A triangle: three great fireballs' },
  { id: 'bolt', name: 'Thunderhead', color: '#ffe84a', hint: 'A jagged bolt, or a Z: a storm where you point' },
  { id: 'star', name: 'Falling Stars', color: '#ff4a22', hint: 'A star in one line: three meteors' },
  { id: 'spiral', name: 'Deep Well', color: '#a640ff', hint: 'A spiral: a hole that swallows everything' },
  { id: 'fang', name: 'Twin Cut', color: '#ff2d5a', hint: 'A V: two cuts, clean to the horizon' },
  { id: 'peaks', name: 'Frost Crown', color: '#6fe6ff', hint: 'An M or a W: three walls of ice' },
  { id: 'circle', name: 'Ward', color: '#e9f2ff', hint: 'A circle: three rings of force, at once', now: true },
  { id: 'eight', name: 'Held Breath', color: '#ff9ae0', hint: 'A figure of eight: time stops, at once', now: true },
  { id: 'heart', name: 'Mend', color: '#7dffa0', hint: 'A heart: heals you, at once', now: true },
];
const BY = new Map(RUNES.map((r) => [r.id, r]));

/** Draws a rune in a square: used for its light, for the menu and for the card. */
export function drawRune(g: CanvasRenderingContext2D, id: RuneId, x: number, y: number, r: number) {
  // it sits in the middle of its square, whatever its shape
  const p = PERFECT[id]; let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
  for (const [a, b] of p) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
  const k = (r * 2) / Math.max(x1 - x0, y1 - y0);
  g.beginPath();
  p.forEach(([a, b], i) => { const u = x + (a - (x0 + x1) / 2) * k, v = y - (b - (y0 + y1) / 2) * k; if (i) g.lineTo(u, v); else g.moveTo(u, v); });
  g.stroke();
}

const S = 256, pics = new Map<RuneId, THREE.Texture>();
/** The light of a rune: red its line, green the glow round it, blue the ring that turns about it. */
function picture(id: RuneId) {
  let t = pics.get(id);
  if (t) return t;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter'; g.lineJoin = g.lineCap = 'round';
  const m = S / 2, r = S * 0.24;
  for (let w = 46; w > 4; w -= 4) { g.lineWidth = w; g.strokeStyle = `rgba(0,255,0,${0.03 + 0.5 * Math.pow(1 - w / 50, 4)})`; drawRune(g, id, m, m, r); }
  g.lineWidth = 7; g.strokeStyle = '#f00'; drawRune(g, id, m, m, r);
  g.strokeStyle = g.fillStyle = '#00f';
  for (const [q, w] of [[0.46, 2.5], [0.385, 1.6]] as const) { g.lineWidth = w; g.beginPath(); g.arc(m, m, S * q, 0, 7); g.stroke(); }
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2, q0 = S * 0.385, q1 = S * (i % 3 ? 0.402 : 0.445), cx = Math.cos(a), cy = Math.sin(a);
    g.lineWidth = i % 3 ? 1.3 : 2.2; g.beginPath(); g.moveTo(m + cx * q0, m + cy * q0); g.lineTo(m + cx * q1, m + cy * q1); g.stroke();
    if (i % 9 === 4) { g.beginPath(); g.arc(m + Math.cos(a) * S * 0.425, m + Math.sin(a) * S * 0.425, 3.4, 0, 7); g.fill(); }
  }
  t = new THREE.CanvasTexture(c); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
  pics.set(id, t);
  return t;
}

const MOST = 220, STILL = 0.42, GOLD = new THREE.Color('#ffd98a');
const ease = (k: number) => 1 - (1 - k) ** 3;

export class Runes {
  /** What the hand is holding, waiting to be let go. */
  loaded: Rune | null = null;
  /** A finger is drawing right now. */
  get drawing() { return this.pts.length > 1; }
  /** What the line looks most like so far. */
  guess: RuneId | null = null;
  private guessIn = 0;
  /** Any shape that was read, before anything comes of it. */
  onRead: (r: Rune) => void = () => {};
  onNow: (r: Rune) => void = () => {};
  onLoad: (r: Rune) => void = () => {};
  onMiss: () => void = () => {};
  onBuzz: (k: number, ms: number) => void = () => {};
  private pts: THREE.Vector3[] = [];
  private anchor: THREE.Vector3 | null = null;
  private rest = 0;
  private restAt = new THREE.Vector3();
  private long = 0;
  private hum = 0;
  private time = 0;
  /** The line of light: still being drawn, or going out. */
  private ink: THREE.Mesh; private inkU: { uColor: { value: THREE.Color }; uK: { value: number }; uFall: { value: number }; uNow: { value: number }; uNoise: { value: THREE.Texture }; uWide: { value: number } };
  private fade: { t: number; miss: boolean } | null = null;
  /** The rune itself. */
  private mark: THREE.Mesh; private markU: { uMap: { value: THREE.Texture | null }; uColor: { value: THREE.Color }; uK: { value: number }; uDraw: { value: number }; uNow: { value: number }; uHot: { value: number } };
  private act: { rune: Rune; step: 'show' | 'hold' | 'go'; t: number; at: THREE.Vector3; turn: THREE.Quaternion; size: number; to?: THREE.Vector3; way?: THREE.Quaternion } | null = null;
  private v = new THREE.Vector3(); private w = new THREE.Vector3(); private q = new THREE.Quaternion(); private m = new THREE.Matrix4();

  constructor(private rig: THREE.Object3D, private fx: Fx) {
    const g = new THREE.BufferGeometry(), index: number[] = [];
    for (const [k, n] of [['position', 3], ['aWay', 3], ['aSide', 2]] as const) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(MOST * 2 * n), n).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < MOST - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    g.setIndex(index);
    this.inkU = { uColor: { value: GOLD.clone() }, uK: { value: 1 }, uFall: { value: 0 }, uNow: { value: 0 }, uNoise: { value: noiseTexture() }, uWide: { value: 0.017 } };
    this.ink = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.inkU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aWay; attribute vec2 aSide; varying vec2 vUv; uniform float uWide; uniform float uFall; uniform float uNow;
        void main() {
          vec3 p = position; float h = fract(sin(floor(aSide.y * 40.0) * 91.7) * 437.5);
          p.y -= uFall * uFall * (0.12 + 0.3 * h); p.x += uFall * (h - 0.5) * 0.14;
          vec4 v = modelViewMatrix * vec4(p, 1.0); vec3 t = (modelViewMatrix * vec4(aWay, 0.0)).xyz;
          float k = length(modelViewMatrix[0].xyz);
          vec3 n = normalize(cross(t, v.xyz));
          v.xyz += n * aSide.x * uWide * k;
          vUv = aSide; gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uK; uniform float uFall; uniform float uNow; uniform sampler2D uNoise; varying vec2 vUv;
        void main() {
          float d = abs(vUv.x), n = texture2D(uNoise, vec2(vUv.y * 1.7 - uNow * 0.35, vUv.x * 0.12 + uNow * 0.11)).b;
          float core = 1.0 - smoothstep(0.06, 0.24 + 0.16 * n, d), glow = pow(max(0.0, 1.0 - d), 2.2);
          float a = (core + glow * (0.3 + 0.5 * n)) * uK * (1.0 - smoothstep(0.3 + 0.6 * n, 1.0, uFall + 0.001));
          gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.97, 0.9), core * 0.75) * a, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.ink.frustumCulled = false; this.ink.renderOrder = 8; this.ink.visible = false;
    this.markU = { uMap: { value: null }, uColor: { value: new THREE.Color() }, uK: { value: 0 }, uDraw: { value: 0 }, uNow: { value: 0 }, uHot: { value: 0 } };
    this.mark = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: this.markU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform vec3 uColor; uniform float uK; uniform float uDraw; uniform float uNow; uniform float uHot; varying vec2 vUv;
        void main() {
          vec2 p = vUv - 0.5; float c = cos(uNow * 0.7), s = sin(uNow * 0.7);
          vec3 t = texture2D(uMap, vUv).rgb; float ring = texture2D(uMap, vec2(p.x * c - p.y * s, p.x * s + p.y * c) + 0.5).b;
          float turn = fract(atan(p.x, p.y) / 6.2832 + 1.0);
          ring *= step(turn, uDraw * 1.02) + smoothstep(0.08, 0.0, abs(turn - uDraw)) * step(uDraw, 0.99) * 2.0;
          float a = (t.r * (1.0 + uHot) + t.g * (0.38 + uHot * 0.6) + ring * 0.6) * uK;
          gl_FragColor = vec4(mix(uColor, vec3(1.0), clamp(t.r * 0.8 + uHot * 0.25, 0.0, 1.0)) * a, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`.replace('smoothstep(0.08, 0.0, abs(turn - uDraw))', '(1.0 - smoothstep(0.0, 0.08, abs(turn - uDraw)))'),
    }));
    this.mark.renderOrder = 8; this.mark.visible = false; this.mark.frustumCulled = false;
    rig.add(this.ink, this.mark);
  }

  /** Puts everything away. */
  clear() { this.pts.length = 0; this.anchor = null; this.loaded = null; this.act = null; this.fade = null; this.ink.visible = this.mark.visible = false; }

  /**
   * `tip` is where a finger (or the end of the staff) is drawing, in the world, or null when it isn't.
   * `aim` is where the hand would cast.
   */
  update(dt: number, tip: THREE.Vector3 | null, head: THREE.Vector3, aim: Aim | null) {
    this.time += dt;
    this.inkU.uNow.value = this.markU.uNow.value = this.time;
    const p = tip ? this.rig.worldToLocal(this.v.copy(tip)) : null;
    if (p) this.draw(p, dt, head);
    else if (this.anchor) { if (this.pts.length > 1) this.finish(head); this.anchor = null; this.pts.length = 0; }
    if (this.fade) {
      const f = this.fade; f.t += dt;
      if (f.miss) this.inkU.uFall.value = Math.min(1, f.t / 0.9); else this.inkU.uK.value = Math.max(0, 1 - f.t / 0.24);
      if (f.t > (f.miss ? 0.9 : 0.24)) { this.fade = null; if (!this.drawing) this.ink.visible = false; }
    }
    if (!this.drawing) this.guess = null;
    else if ((this.guessIn -= dt) < 0 && this.long > 0.25) { this.guessIn = 0.18; const r = readGlyph(this.flatten(head).flat); this.guess = r.id; }
    this.perform(dt, aim);
  }

  /** The line as the eyes see it: points to the right and up, and which way those are. */
  private flatten(head: THREE.Vector3) {
    const mid = this.pts.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(this.pts.length), eye = this.rig.worldToLocal(head.clone());
    const out = eye.sub(mid).normalize(), right = new THREE.Vector3(0, 1, 0).cross(out).normalize(), up = out.clone().cross(right);
    return { mid, out, right, up, flat: this.pts.map((p): [number, number] => { this.w.copy(p).sub(mid); return [this.w.dot(right), this.w.dot(up)]; }) };
  }

  private draw(p: THREE.Vector3, dt: number, head: THREE.Vector3) {
    if (!this.anchor) { this.anchor = p.clone(); this.rest = 0; this.restAt.copy(p); return; }
    if (this.pts.length < 2) {
      // nothing shows until the finger plainly sets off
      if (p.distanceTo(this.anchor) < 0.022) return;
      this.pts = [this.anchor.clone(), p.clone()]; this.long = 0; this.fade = null;
      this.inkU.uFall.value = 0; this.inkU.uK.value = 1; this.inkU.uColor.value.copy(GOLD); this.ink.visible = true;
      this.onBuzz(0.2, 20);
      return;
    }
    const last = this.pts[this.pts.length - 1], d = p.distanceTo(last);
    if (d > 0.3) { this.pts.length = 0; this.anchor = null; this.fade = { t: 0, miss: true }; return; } // tracking jumped
    if (d > 0.007) {
      this.pts.push(p.clone()); this.long += d; this.hum += d;
      const n = this.pts.length;
      if (n > 3) this.pts[n - 2].lerp(this.w.copy(this.pts[n - 3]).add(this.pts[n - 1]).multiplyScalar(0.5), 0.35); // steadies a shaking hand
      if (n > MOST) this.pts.shift();
      if (this.hum > 0.035) { this.hum = 0; this.onBuzz(0.12, 10); this.dustOff(p, GOLD, 1, 0.08); }
      this.lay();
    }
    // the finger has come to rest: that was all of it
    if (p.distanceTo(this.restAt) > 0.014) { this.restAt.copy(p); this.rest = 0; } else this.rest += dt;
    if (this.rest > STILL || this.long > 9) { this.finish(head); this.anchor = p.clone(); this.pts.length = 0; }
  }

  /** Motes of light come off the line. */
  private dustOff(p: THREE.Vector3, color: THREE.Color, n: number, speed: number) {
    const k = this.rig.scale.x;
    for (let i = 0; i < n; i++) this.fx.glow.emit(this.rig.localToWorld(this.w.copy(p)), new THREE.Vector3().randomDirection().multiplyScalar(speed * k), color, 0.5 + Math.random() * 0.5, { size: 0.016 * k, gravity: -0.25 * k, drag: 2.5 });
  }

  /** Lays the ribbon along the points. */
  private lay() {
    const n = this.pts.length, g = this.ink.geometry, a = g.attributes, pos = a.position.array as Float32Array, way = a.aWay.array as Float32Array, side = a.aSide.array as Float32Array;
    let l = 0;
    for (let i = 0; i < n; i++) {
      const p = this.pts[i], b = this.pts[Math.max(0, i - 1)], c = this.pts[Math.min(n - 1, i + 1)];
      if (i) l += p.distanceTo(b);
      const thin = Math.min(1, (i + 1) / 5, 0.35 + (n - i) / 4);
      for (let k = 0; k < 2; k++) {
        const j = i * 2 + k;
        pos[j * 3] = p.x; pos[j * 3 + 1] = p.y; pos[j * 3 + 2] = p.z;
        way[j * 3] = c.x - b.x; way[j * 3 + 1] = c.y - b.y; way[j * 3 + 2] = c.z - b.z;
        side[j * 2] = (k ? 1 : -1) * thin; side[j * 2 + 1] = l;
      }
    }
    g.setDrawRange(0, (n - 1) * 6);
    a.position.needsUpdate = a.aWay.needsUpdate = a.aSide.needsUpdate = true;
  }

  private finish(head: THREE.Vector3) {
    if (this.long < 0.32 || this.pts.length < 12) { this.fade = { t: 0, miss: false }; return; }
    // look at it from where the eyes are
    const { mid, out, right, up, flat } = this.flatten(head);
    const read = readGlyph(flat), rune = read.id && BY.get(read.id);
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (const [x, y] of flat) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const size = Math.max(x1 - x0, y1 - y0);
    if (!rune || size < 0.09 || lengthOf(flat) < 0.3) {
      this.fade = { t: 0, miss: true };
      if (this.long > 0.7) { this.fx.sfx.at(this.rig.localToWorld(mid.clone())).crack(); this.onMiss(); }
      return;
    }
    this.fade = { t: 0, miss: false };
    const color = dyed(new THREE.Color(rune.color));
    this.inkU.uColor.value.copy(color); this.markU.uColor.value.copy(color); this.markU.uMap.value = picture(rune.id);
    const at = mid.addScaledVector(right, (x0 + x1) / 2).addScaledVector(up, (y0 + y1) / 2);
    this.act = { rune, step: 'show', t: 0, at, turn: new THREE.Quaternion().setFromRotationMatrix(this.m.makeBasis(right, up, out)), size: THREE.MathUtils.clamp(size / 0.48, 0.3, 1.3) };
    this.loaded = null;
    this.fx.sfx.bell(); this.onBuzz(0.7, 90);
    for (let i = 3; i < this.pts.length; i += 5) this.dustOff(this.pts[i], color, 1, 0.5);
    this.onRead(rune);
    if (rune.now) this.onNow(rune); else this.onLoad(rune);
  }

  private perform(dt: number, aim: Aim | null) {
    const a = this.act, u = this.markU;
    this.mark.visible = !!a;
    if (!a) return;
    a.t += dt;
    const m = this.mark;
    if (a.step === 'show') {
      const k = Math.min(1, a.t / 0.32);
      u.uDraw.value = k; u.uK.value = Math.min(1, a.t / 0.12); u.uHot.value = Math.max(0, 1 - a.t / 0.5) * 0.35;
      m.position.copy(a.at); m.quaternion.copy(a.turn); m.scale.setScalar(a.size * (0.92 + 0.08 * ease(k)));
      if (a.rune.now) { if (a.t > 0.45) { a.step = 'go'; a.t = 0; } } else if (a.t > 0.5) { a.step = 'hold'; a.t = 0; this.loaded = a.rune; }
      return;
    }
    if (a.step === 'hold') {
      if (a.t > 20 || !this.loaded) { a.step = 'go'; a.t = 0; a.at.copy(m.position); a.turn.copy(m.quaternion); a.size = m.scale.x; this.loaded = null; return; }
      u.uHot.value = 0.12 + 0.12 * Math.sin(this.time * 5); u.uK.value = a.t > 17 ? 0.5 + 0.4 * Math.sin(this.time * 12) : 0.95;
      if (!aim) { u.uK.value *= 0.3; return; }
      const k = ease(Math.min(1, a.t / 0.4)), big = this.rig.scale.x;
      this.v.copy(aim.origin).addScaledVector(aim.dir, 0.1 * big); this.rig.worldToLocal(this.v);
      this.w.copy(aim.origin).add(aim.dir); this.rig.worldToLocal(this.w);
      this.m.lookAt(this.v, this.w, THREE.Object3D.DEFAULT_UP);
      m.position.lerpVectors(a.at, this.v, k); m.quaternion.slerpQuaternions(a.turn, this.q.setFromRotationMatrix(this.m), k); m.scale.setScalar(a.size + (0.15 - a.size) * k);
      return;
    }
    // it opens out and is gone
    const k = Math.min(1, a.t / 0.42);
    m.position.copy(a.at); if (a.to) m.position.lerp(a.to, ease(k));
    m.quaternion.copy(a.turn); m.scale.setScalar(a.size * (1 + ease(k) * (a.to ? 5 : 0.9)));
    u.uK.value = (1 - k) * (1 - k); u.uHot.value = 0.8 * (1 - k); u.uDraw.value = 1;
    if (k >= 1) this.act = null;
  }

  /** Lets go of what the hand holds, for whoever casts it. */
  release(aim: Aim): Rune | null {
    const r = this.loaded, a = this.act;
    if (!r || !a) return null;
    this.loaded = null;
    a.step = 'go'; a.t = 0; a.at.copy(this.mark.position); a.turn.copy(this.mark.quaternion); a.size = this.mark.scale.x;
    a.to = this.rig.worldToLocal(aim.origin.clone().addScaledVector(aim.dir, 0.9 * this.rig.scale.x));
    return r;
  }
}
