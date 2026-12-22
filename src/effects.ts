import * as THREE from 'three';
import { Flows } from './flow';

export interface EmitOpts { drag?: number; gravity?: number; size?: number; grow?: number; alpha?: number; /** 0 soft dot, 1 cloud, 2 flame, 3 glint */ shape?: number; spin?: number }
export const DOT = 0, CLOUD = 1, FLAME = 2, GLINT = 3;

/** Pooled point particles with per-particle size. One draw call for all of them. */
export class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private sizeAttr: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private base: Float32Array;
  private size0: Float32Array;
  private grow: Float32Array;
  private drag: Float32Array;
  private grav: Float32Array;
  private look: Float32Array;
  private spin: Float32Array;
  private next = 0;

  /**
   * `additive` particles glow (sparks, magic); otherwise they are soft and opaque-ish (smoke, dust).
   * `flame` particles sit in between: they glow, but also hide a little of what is behind them, and
   * cool from yellow to red as they age, so a fire reads as a body of flame instead of a white blob.
   */
  constructor(scene: THREE.Scene, private readonly n: number, private readonly additive: boolean, private readonly flame = false) {
    const n3 = n * 3;
    this.pos = new Float32Array(n3).fill(-999);
    this.col = new Float32Array(n * 4);
    this.sizeAttr = new Float32Array(n);
    this.vel = new Float32Array(n3);
    this.life = new Float32Array(n);
    this.maxLife = new Float32Array(n).fill(1);
    this.base = new Float32Array(n * 4);
    this.size0 = new Float32Array(n);
    this.grow = new Float32Array(n);
    this.drag = new Float32Array(n);
    this.grav = new Float32Array(n);
    this.look = new Float32Array(n * 2);
    this.spin = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeAttr, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aLook', new THREE.BufferAttribute(this.look, 2).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({
      size: 1,
      map: spriteAtlas(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      sizeAttenuation: true,
    });
    if (flame) {
      mat.blending = THREE.CustomBlending;
      mat.blendSrc = THREE.OneFactor;
      mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    }
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = 'attribute float aSize;\nattribute vec2 aLook;\nvarying vec2 vLook;\n' + shader.vertexShader
        .replace('gl_PointSize = size;', 'gl_PointSize = size * aSize;\n vLook = aLook;')
        // cap the on-screen size so a puff right in your face doesn't eat the GPU
        .replace('gl_PointSize *= ( scale / - mvPosition.z );', 'gl_PointSize = min( gl_PointSize * ( scale / - mvPosition.z ), 260.0 );');
      // each particle picks one of four pictures from the atlas and turns it by its own angle
      shader.fragmentShader = 'varying vec2 vLook;\n' + shader.fragmentShader
        .replace('#include <map_particle_fragment>', `
          vec2 pc = gl_PointCoord - 0.5;
          float cs = cos(vLook.y), sn = sin(vLook.y);
          pc = clamp(vec2(pc.x * cs - pc.y * sn, pc.x * sn + pc.y * cs) + 0.5, 0.01, 0.99);
          vec2 cell = vec2(mod(vLook.x, 2.0), floor(vLook.x * 0.5));
          diffuseColor *= texture2D(map, (pc + cell) * 0.5);`);
      if (flame) shader.fragmentShader = shader.fragmentShader.replace('#include <premultiplied_alpha_fragment>', 'gl_FragColor = vec4(gl_FragColor.rgb * gl_FragColor.a, gl_FragColor.a * 0.7);');
    };
    mat.customProgramCacheKey = () => 'particles' + (flame ? 'F' : 'P');
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive || flame ? 6 : 5;
    scene.add(this.points);
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, color: THREE.Color, life: number, o: EmitOpts = {}) {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.base.set([color.r, color.g, color.b, o.alpha ?? 1], i * 4);
    this.life[i] = life;
    this.maxLife[i] = life;
    this.drag[i] = o.drag ?? 1.5;
    this.grav[i] = o.gravity ?? 0;
    this.size0[i] = o.size ?? 0.09;
    this.grow[i] = o.grow ?? 0;
    const shape = o.shape ?? (this.additive ? DOT : this.flame ? FLAME : CLOUD);
    this.look[i * 2] = shape;
    this.look[i * 2 + 1] = shape === DOT ? 0 : shape === FLAME ? (Math.random() - 0.5) * 0.9 : Math.random() * 6.283;
    this.spin[i] = o.spin ?? (shape === DOT ? 0 : (Math.random() - 0.5) * (shape === FLAME ? 0.8 : 1.6));
  }

  burst(center: THREE.Vector3, count: number, speed: number, color: THREE.Color, life: number, o: EmitOpts = {}) {
    const v = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      v.randomDirection().multiplyScalar(speed * (0.3 + Math.random() * 0.7));
      this.emit(center, v, color, life * (0.5 + Math.random() * 0.5), o);
    }
  }

  update(dt: number) {
    const { pos, vel, col, base } = this;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      const c = i * 4;
      if (this.life[i] <= 0) {
        pos[j + 1] = -999;
        col[c + 3] = 0;
        this.sizeAttr[i] = 0;
        continue;
      }
      const d = Math.max(0, 1 - this.drag[i] * dt);
      vel[j] *= d;
      vel[j + 1] = vel[j + 1] * d + this.grav[i] * dt;
      vel[j + 2] *= d;
      pos[j] += vel[j] * dt;
      pos[j + 1] += vel[j + 1] * dt;
      pos[j + 2] += vel[j + 2] * dt;
      if (pos[j + 1] < 0.02 && this.grav[i] < 0) { pos[j + 1] = 0.02; vel[j + 1] *= -0.3; }
      const f = this.life[i] / this.maxLife[i]; // 1 → 0
      this.sizeAttr[i] = this.size0[i] * (1 + this.grow[i] * (1 - f));
      this.look[i * 2 + 1] += this.spin[i] * dt;
      if (this.flame) {
        // young flame is pale and hot, then it deepens to orange and dies down to a dark red
        const hot = Math.max(0, (f - 0.55) / 0.45), cool = Math.min(1, f / 0.4);
        col[c] = base[c] + (1 - base[c]) * hot * 0.5;
        col[c + 1] = (base[c + 1] + (1 - base[c + 1]) * hot * 0.65) * (0.25 + 0.75 * cool);
        col[c + 2] = (base[c + 2] + (1 - base[c + 2]) * hot * 0.45) * cool * cool;
        col[c + 3] = base[c + 3] * Math.min(1, (1 - f) * 10) * Math.min(1, f * 2.2);
      } else if (this.additive) {
        col[c] = base[c] * f; col[c + 1] = base[c + 1] * f; col[c + 2] = base[c + 2] * f; col[c + 3] = base[c + 3];
      } else {
        col[c] = base[c]; col[c + 1] = base[c + 1]; col[c + 2] = base[c + 2];
        col[c + 3] = base[c + 3] * Math.min(1, (1 - f) * 8) * f; // quick fade in, slow fade out
      }
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aLook.needsUpdate = true;
  }
}

let atlas: THREE.Texture | null = null;

/** Four particle pictures in one texture: a soft dot, a lumpy cloud, a tongue of flame and a glint. */
export function spriteAtlas(): THREE.Texture {
  if (atlas) return atlas;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S * 2;
  const g = c.getContext('2d')!;
  const cell = (cx: number, cy: number, draw: () => void, mask = true) => {
    g.save();
    g.translate(cx * S, cy * S);
    g.beginPath(); g.rect(0, 0, S, S); g.clip();
    draw();
    if (mask) {
      // nothing may touch the edge of its cell
      g.globalCompositeOperation = 'destination-in';
      const m = g.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S * 0.5);
      m.addColorStop(0, 'rgba(0,0,0,1)'); m.addColorStop(0.75, 'rgba(0,0,0,0.85)'); m.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = m;
      g.fillRect(0, 0, S, S);
    }
    g.restore();
  };
  const blob = (x: number, y: number, r: number, a: number) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(255,255,255,${a})`); grad.addColorStop(0.5, `rgba(255,255,255,${a * 0.55})`); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  // 0: soft dot
  cell(0, 0, () => {
    const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.35, 'rgba(255,255,255,0.6)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
  }, false);
  // 1: cloud
  cell(1, 0, () => {
    blob(S / 2, S / 2, S * 0.36, 0.55);
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * 6.28, d = Math.random() * S * 0.27;
      blob(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, S * (0.1 + Math.random() * 0.14), 0.34);
    }
  });
  // 2: a tongue of flame, wide at the foot and curling to a point
  cell(0, 1, () => {
    for (let i = 0; i < 26; i++) {
      const t = i / 25;
      const x = S / 2 + Math.sin(t * 4.2 + 0.6) * S * 0.09 * t, y = S * (0.76 - t * 0.56);
      blob(x, y, S * (0.2 * (1 - t * 0.86) + 0.02), 0.5);
    }
    for (let i = 0; i < 7; i++) blob(S / 2 + (Math.random() - 0.5) * S * 0.3, S * (0.5 + Math.random() * 0.25), S * 0.08, 0.3);
  });
  // 3: a glint: a hot core with four thin rays
  cell(1, 1, () => {
    blob(S / 2, S / 2, S * 0.16, 1);
    blob(S / 2, S / 2, S * 0.36, 0.3);
    g.globalCompositeOperation = 'lighter';
    for (const [w, h] of [[S * 0.84, S * 0.035], [S * 0.035, S * 0.84]]) {
      const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.42);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(S / 2 - w / 2, S / 2 - h / 2, w, h);
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.flipY = false;
  atlas = t;
  return t;
}

export function softDot(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Glowing rods between two points: lightning, beams, the aiming laser, tethers.
 * `line` draws for one frame; `timedLine` and `bolt` fade out by themselves.
 */
export class Segments {
  private mesh: THREE.InstancedMesh;
  private timed: { a: THREE.Vector3; b: THREE.Vector3; r: number; color: THREE.Color; life: number; max: number }[] = [];
  private now: { a: THREE.Vector3; b: THREE.Vector3; r: number; color: THREE.Color }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private d = new THREE.Vector3();
  private s = new THREE.Vector3();
  private mid = new THREE.Vector3();
  private c = new THREE.Color();
  private static UP = new THREE.Vector3(0, 1, 0);
  private static MAX = 700;

  constructor(scene: THREE.Scene) {
    const mat = new THREE.MeshBasicMaterial({ color: '#fff', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), mat, Segments.MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.c.set('#fff'));
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    scene.add(this.mesh);
  }

  line(a: THREE.Vector3, b: THREE.Vector3, r: number, color: THREE.Color) {
    this.now.push({ a: a.clone(), b: b.clone(), r, color });
  }

  timedLine(a: THREE.Vector3, b: THREE.Vector3, r: number, color: THREE.Color, life: number) {
    this.timed.push({ a: a.clone(), b: b.clone(), r, color, life, max: life });
  }

  /** A jagged lightning bolt from a to b, with a few short forks. */
  bolt(a: THREE.Vector3, b: THREE.Vector3, color: THREE.Color, life = 0.22, width = 0.022) {
    const len = a.distanceTo(b);
    const n = Math.max(3, Math.min(14, Math.round(len / 0.7)));
    const white = new THREE.Color('#ffffff');
    let prev = a.clone();
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const p = a.clone().lerp(b, f);
      // stays tight near the hand and gets wilder toward the target
      if (i < n) p.add(new THREE.Vector3().randomDirection().multiplyScalar(Math.min(0.45, len * 0.05) * Math.min(1, f * 2.5)));
      // thin where it leaves the hand, so it never fills the view of the one casting it
      const w = width * Math.min(1, 0.25 + f * 1.5);
      this.timedLine(prev, p, w, white, life);
      this.timedLine(prev, p, w * 3, color, life * 0.8);
      if (i < n && Math.random() < 0.3) {
        const fork = p.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(0.4 + Math.random() * 0.8));
        this.timedLine(p, fork, width * 0.6, color, life * 0.6);
      }
      prev = p;
    }
  }

  private put(i: number, a: THREE.Vector3, b: THREE.Vector3, r: number, color: THREE.Color, k: number) {
    this.d.subVectors(b, a);
    const len = this.d.length();
    if (len < 1e-5) this.d.set(0, 1, 0); else this.d.divideScalar(len);
    this.q.setFromUnitVectors(Segments.UP, this.d);
    this.m.compose(this.mid.addVectors(a, b).multiplyScalar(0.5), this.q, this.s.set(r, len, r));
    this.mesh.setMatrixAt(i, this.m);
    this.mesh.setColorAt(i, this.c.copy(color).multiplyScalar(k));
  }

  update(dt: number) {
    let i = 0;
    for (const s of this.now) { if (i < Segments.MAX) this.put(i++, s.a, s.b, s.r, s.color, 1); }
    this.now.length = 0;
    for (let k = this.timed.length - 1; k >= 0; k--) {
      const s = this.timed[k];
      s.life -= dt;
      if (s.life <= 0) { this.timed.splice(k, 1); continue; }
      if (i < Segments.MAX) this.put(i++, s.a, s.b, s.r * (0.5 + 0.5 * (s.life / s.max)), s.color, s.life / s.max);
    }
    this.mesh.count = i;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/** Expanding rings and fireball spheres that fade out. */
export class Bursts {
  private items: { mesh: THREE.Mesh; age: number; dur: number; from: number; to: number; opacity: number }[] = [];
  private ringGeo = new THREE.RingGeometry(0.86, 1, 48);
  private sphereGeo = new THREE.IcosahedronGeometry(1, 3);
  constructor(private scene: THREE.Scene) {}

  private add(geo: THREE.BufferGeometry, at: THREE.Vector3, color: THREE.Color, from: number, to: number, dur: number, opacity: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(at);
    mesh.scale.setScalar(from);
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    this.items.push({ mesh, age: 0, dur, from, to, opacity });
    return mesh;
  }

  /** A ring facing `facing`. Use from > to for an imploding ring. */
  ring(at: THREE.Vector3, facing: THREE.Vector3, color: THREE.Color, to = 6, dur = 0.45, from = 0.1, opacity = 0.85) {
    this.add(this.ringGeo, at, color, from, to, dur, opacity).lookAt(at.clone().add(facing));
  }

  sphere(at: THREE.Vector3, color: THREE.Color, from: number, to: number, dur: number, opacity = 0.9) {
    this.add(this.sphereGeo, at, color, from, to, dur, opacity);
  }

  update(dt: number) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const t = it.age / it.dur;
      if (t >= 1) {
        this.scene.remove(it.mesh);
        (it.mesh.material as THREE.Material).dispose();
        this.items.splice(i, 1);
        continue;
      }
      it.mesh.scale.setScalar(it.from + (it.to - it.from) * (1 - (1 - t) * (1 - t)));
      (it.mesh.material as THREE.MeshBasicMaterial).opacity = it.opacity * (1 - t);
    }
  }
}

/** Tiny procedural sound kit (no audio files). */
export class Sfx {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private hum: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode } | null = null;
  private lastThud = 0;
  /** Seconds a sound takes to arrive from where it was made. */
  private lag = 0;
  private ear = new THREE.Vector3();
  private placed: number[] = [];

  /** Must be called from a user gesture (click / Enter VR). */
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    this.ctx = new AudioContext();
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.8;
    // a compressor keeps the biggest blasts loud without crackling
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.25;
    this.out.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  /** The audio engine, for the music (null until the first click). */
  get audio() { return this.ctx && this.out ? { ctx: this.ctx, out: this.out, noise: this.noise! } : null; }

  /** Where the player's ears are. */
  listen(pos: THREE.Vector3, fwd: THREE.Vector3, up: THREE.Vector3) {
    this.ear.copy(pos);
    const l = this.ctx?.listener;
    if (!l) return;
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = fwd.x; l.forwardY.value = fwd.y; l.forwardZ.value = fwd.z;
      l.upX.value = up.x; l.upY.value = up.y; l.upZ.value = up.z;
    } else { l.setPosition(pos.x, pos.y, pos.z); l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z); }
  }

  /**
   * The same sounds, coming from a place in the world: `sfx.at(p).boom()`.
   * Distance makes them quieter, duller and later, as it does outdoors.
   */
  at(p: THREE.Vector3): Sfx {
    if (!this.ctx || !this.out) return this;
    const ctx = this.ctx, now = ctx.currentTime, d = p.distanceTo(this.ear);
    this.placed = this.placed.filter((t) => now - t < 0.6);
    this.placed.push(now);
    const pan = ctx.createPanner();
    // the accurate kind of panning is costly, so only a few sounds at a time get it
    pan.panningModel = this.placed.length <= 6 ? 'HRTF' : 'equalpower';
    pan.distanceModel = 'inverse';
    pan.refDistance = 7; pan.rolloffFactor = 0.75; pan.maxDistance = 400;
    if (pan.positionX) { pan.positionX.value = p.x; pan.positionY.value = p.y; pan.positionZ.value = p.z; } else pan.setPosition(p.x, p.y, p.z);
    const air = ctx.createBiquadFilter();
    air.type = 'lowpass'; air.frequency.value = 18000 / (1 + Math.max(0, d - 8) / 22);
    air.connect(pan).connect(this.out);
    const here = Object.create(this) as Sfx;
    here.out = air as unknown as GainNode;
    here.lag = Math.min(0.5, d / 340);
    here.root = this;
    return here;
  }
  private root: Sfx = this;

  private noiseHit(dur: number, f0: number, f1: number, gain: number, type: BiquadFilterType = 'lowpass', delay = 0) {
    if (!this.ctx || !this.noise || !this.out) return;
    const t = this.ctx.currentTime + delay + this.lag;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.setValueAtTime(f0, t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filt).connect(g).connect(this.out);
    src.start(t, Math.random());
    src.stop(t + dur);
  }

  private tone(dur: number, f0: number, f1: number, gain: number, type: OscillatorType = 'sine', delay = 0, swell = false) {
    if (!this.ctx || !this.out) return;
    const t = this.ctx.currentTime + delay + this.lag;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
    const g = this.ctx.createGain();
    if (swell) {
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.85);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    } else {
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    }
    osc.connect(g).connect(this.out);
    osc.start(t);
    osc.stop(t + dur);
  }

  cast() { this.noiseHit(0.35, 2500, 600, 0.25, 'bandpass'); this.tone(0.25, 500, 180, 0.12, 'triangle'); }
  boom(size = 1) {
    const k = Math.min(size, 6);
    this.noiseHit(0.9 + k * 0.5, 1100, 40, Math.min(1.4, 0.7 + k * 0.2));
    this.tone(0.5 + k * 0.35, 110, 30, 0.7, 'sine');
    if (k > 1.5) { this.tone(1.2 + k * 0.4, 62, 24, 0.9, 'sine'); this.noiseHit(1.6 + k * 0.5, 300, 30, 0.6, 'lowpass', 0.08); }
    if (k > 3) { this.noiseHit(3.5, 180, 25, 0.8, 'lowpass', 0.25); this.noiseHit(0.25, 6000, 800, 0.7, 'highpass'); }
  }
  /** A long low rumble (a mountain sliding, a colossus walking). */
  rumble(dur = 2.5, gain = 0.6) { this.noiseHit(dur, 120, 30, gain, 'lowpass'); this.tone(dur, 48, 30, gain * 0.7, 'sine'); }
  /** The ring of a blade: a bright metallic sweep. */
  blade() { this.noiseHit(0.18, 9000, 2500, 0.6, 'highpass'); this.tone(0.9, 2400, 1900, 0.12, 'sine'); this.tone(0.9, 3620, 3000, 0.07, 'sine'); this.noiseHit(0.6, 3000, 200, 0.35, 'bandpass', 0.06); }
  ice() { this.noiseHit(0.3, 6000, 2000, 0.4, 'highpass'); this.tone(0.5, 1800, 900, 0.1, 'triangle'); this.tone(0.6, 2700, 1300, 0.07, 'triangle', 0.04); this.noiseHit(0.5, 900, 150, 0.35, 'lowpass'); }
  timeStop() { this.tone(1.4, 700, 40, 0.5, 'sine'); this.tone(1.4, 1050, 60, 0.25, 'sine'); this.noiseHit(1.2, 5000, 100, 0.3, 'lowpass'); }
  timeResume() { this.tone(0.7, 60, 800, 0.4, 'sine', 0, true); this.noiseHit(0.7, 200, 5000, 0.3, 'bandpass'); }
  /** A counter at the last instant: a struck bell. */
  perfect() { for (const [f, g, d] of [[1318.5, 0.2, 1.6], [1975.5, 0.13, 1.3], [2637, 0.09, 1.0], [659.3, 0.16, 1.9]]) this.tone(d, f, f * 0.998, g, 'sine'); this.noiseHit(0.12, 9000, 4000, 0.25, 'highpass'); this.tone(0.9, 90, 38, 0.6, 'sine'); }
  /** Armour giving way. */
  clang() { for (const [f, g] of [[312, 0.2], [747, 0.16], [1240, 0.12], [1893, 0.08]]) this.tone(0.9, f, f * 0.97, g, 'triangle'); this.noiseHit(0.4, 3800, 300, 0.7, 'bandpass'); this.tone(0.4, 120, 40, 0.6, 'sine'); }
  /** One breath of a roaring beam; call it every tenth of a second or so while it lasts. */
  sear() { this.noiseHit(0.28, 1800, 700, 0.3, 'bandpass'); this.tone(0.26, 74, 66, 0.3, 'sawtooth'); }
  /** A huge thing about to do something terrible. */
  growl(dur = 1.2) { this.tone(dur, 52, 74, 0.5, 'sawtooth', 0, true); this.tone(dur, 78, 110, 0.25, 'square', 0, true); this.noiseHit(dur, 200, 700, 0.3, 'lowpass'); }
  /** Someone frightened, a short way off. Higher for the small. */
  cry(size = 1) { const f = 520 / size; this.tone(0.16, f, f * 1.5, 0.12, 'triangle'); this.tone(0.3, f * 1.5, f * 0.9, 0.12, 'triangle', 0.15); this.noiseHit(0.35, 1800, 900, 0.05, 'bandpass'); }
  tick() { this.tone(0.05, 1500, 1400, 0.12, 'square'); }
  charge(dur: number) { this.tone(dur, 90, 520, 0.3, 'sawtooth', 0, true); this.noiseHit(dur, 300, 4000, 0.15, 'bandpass'); }
  zap() { this.noiseHit(0.15, 5000, 1500, 0.35, 'highpass'); this.tone(0.2, 900, 200, 0.15, 'sawtooth'); }
  hurt() { this.tone(0.3, 180, 70, 0.6, 'sawtooth'); this.noiseHit(0.2, 800, 200, 0.4); }
  enemyDie() { this.noiseHit(0.7, 700, 60, 0.6); this.tone(0.6, 200, 50, 0.4, 'triangle'); }
  roar() { this.tone(1.3, 110, 55, 0.6, 'sawtooth'); this.tone(1.3, 83, 40, 0.5, 'square'); this.noiseHit(1.2, 500, 100, 0.4); }
  warn() { this.tone(0.18, 660, 660, 0.18, 'square'); this.tone(0.18, 660, 660, 0.18, 'square', 0.24); }
  fanfare(up: boolean) {
    const notes = up ? [392, 523, 659, 784] : [392, 330, 262, 196];
    notes.forEach((f, i) => { this.tone(0.5, f, f, 0.22, 'triangle', i * 0.16); this.tone(0.5, f * 2, f * 2, 0.07, 'sine', i * 0.16); });
  }
  whoosh() { this.noiseHit(0.6, 300, 3000, 0.4, 'bandpass'); this.tone(0.4, 90, 45, 0.4); }
  grab() { this.noiseHit(0.25, 1500, 3000, 0.12, 'bandpass'); this.tone(0.3, 300, 600, 0.08, 'sine'); }
  click() { this.noiseHit(0.05, 4000, 2000, 0.15, 'highpass'); this.tone(0.12, 880, 1320, 0.07, 'sine'); }
  restore() { this.noiseHit(1.2, 200, 4000, 0.3, 'bandpass'); this.tone(1.0, 220, 880, 0.1, 'sine'); }
  slash() { this.noiseHit(0.22, 7000, 1200, 0.5, 'bandpass'); this.noiseHit(0.5, 2500, 300, 0.2, 'bandpass', 0.05); }
  thunder() {
    this.noiseHit(0.12, 8000, 3000, 0.9, 'highpass');
    this.noiseHit(1.6, 700, 50, 0.9, 'lowpass', 0.03);
    this.tone(0.2, 1800, 200, 0.15, 'sawtooth');
  }
  wellStart() { this.tone(3.0, 45, 160, 0.5, 'sine', 0, true); this.noiseHit(3.0, 150, 1500, 0.15, 'bandpass'); }
  meteorFall(dur: number) { this.tone(dur, 1500, 180, 0.2, 'sawtooth', 0, true); this.noiseHit(dur, 400, 2500, 0.25, 'bandpass'); }
  crack() { this.noiseHit(0.09, 3500, 900, 0.3, 'bandpass'); }
  thud(volume: number) {
    if (!this.ctx || this.ctx.currentTime - this.root.lastThud < 0.07) return;
    this.root.lastThud = this.ctx.currentTime;
    this.noiseHit(0.14, 500, 80, Math.min(0.4, volume));
  }
  jump() { this.noiseHit(0.15, 300, 900, 0.08, 'bandpass'); }

  /** A sustained beam hum; call with false to stop it. */
  beam(on: boolean) {
    if (!this.ctx || !this.out) return;
    if (on && !this.hum) {
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc.type = 'sawtooth'; osc.frequency.value = 82;
      osc2.type = 'square'; osc2.frequency.value = 247.5;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.22, this.ctx.currentTime + 0.15);
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass'; filt.frequency.value = 1400;
      osc.connect(filt); osc2.connect(filt); filt.connect(gain).connect(this.out);
      osc.start(); osc2.start();
      this.hum = { osc, osc2, gain };
    } else if (!on && this.hum) {
      const { osc, osc2, gain } = this.hum;
      const t = this.ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.001), t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.stop(t + 0.25); osc2.stop(t + 0.25);
      this.hum = null;
    }
  }
}

/** Everything visual and audible that spells and collisions trigger. */
export class Fx {
  readonly glow: Particles;
  readonly smoke: Particles;
  /** Bodies of flame: they glow but also cover, and cool as they age. */
  readonly flame: Particles;
  /** Flowing ribbons of fire, water and wind. */
  readonly flows: Flows;
  readonly segs: Segments;
  readonly bursts: Bursts;
  readonly sfx = new Sfx();
  readonly chips: Chips;
  readonly domes: Domes;
  /** Ground height lookup, so marks and debris follow craters. */
  groundY: (x: number, z: number) => number = () => 0;
  private fires: { pos: THREE.Vector3; life: number; size: number; acc: number }[] = [];
  private scars: THREE.Mesh[] = [];
  private nextScar = 0;
  private light: THREE.PointLight;
  /** A second light that follows whatever is burning brightest, so fire lights up what is near it. */
  private glowLight: THREE.PointLight;
  private glowWant = 0;
  private glowPos = new THREE.Vector3();
  private glowColor = new THREE.Color();
  private moteAcc = 0;
  private lightT = 1;
  private lightPeak = 0;
  private scorches: THREE.Mesh[] = [];
  private nextScorch = 0;
  private tmp = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    this.smoke = new Particles(scene, 700, false);
    this.glow = new Particles(scene, 3500, true);
    this.flame = new Particles(scene, 1400, false, true);
    this.flows = new Flows(scene);
    this.segs = new Segments(scene);
    this.bursts = new Bursts(scene);
    this.chips = new Chips(scene, 420, (x, z) => this.groundY(x, z));
    this.domes = new Domes(scene);
    this.light = new THREE.PointLight('#ffb060', 0, 14, 1.8);
    scene.add(this.light);
    this.glowLight = new THREE.PointLight('#ff9a40', 0, 26, 1.7);
    scene.add(this.glowLight);

    const tex = scorchTexture();
    const geo = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.visible = false;
      m.renderOrder = 1;
      scene.add(m);
      this.scorches.push(m);
    }
    // long dark gashes left in the ground by a Cleave
    const scarTex = scarTexture();
    const scarGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(scarGeo, new THREE.MeshBasicMaterial({ map: scarTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
      m.visible = false;
      m.renderOrder = 1;
      scene.add(m);
      this.scars.push(m);
    }
  }

  /** A gash along the ground from a to b. */
  scar(a: THREE.Vector3, b: THREE.Vector3, width = 0.7) {
    const m = this.scars[this.nextScar];
    this.nextScar = (this.nextScar + 1) % this.scars.length;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    m.position.set((a.x + b.x) / 2, Math.max(this.groundY(a.x, a.z), this.groundY(b.x, b.z)) + 0.03, (a.z + b.z) / 2);
    m.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x);
    m.scale.set(len, 1, width);
    m.visible = true;
  }

  /** A fire that keeps burning for a while. */
  fire(at: THREE.Vector3, size = 1, life = 6) {
    if (this.fires.length >= 22) this.fires.shift();
    this.fires.push({ pos: at.clone(), life, size, acc: 0 });
  }

  /** Throws solid chips (stone, wood, ice) that bounce and come to rest. */
  debris(at: THREE.Vector3, count: number, speed: number, color: THREE.ColorRepresentation, size = 0.12, up = 0.6) {
    this.chips.burst(at, count, speed, new THREE.Color(color), size, up);
  }

  /** An expanding shell of force. */
  shock(at: THREE.Vector3, color: THREE.Color, radius: number, dur = 0.5, opacity = 0.8) {
    this.domes.add(at, color, radius * 0.08, radius, dur, opacity);
  }

  /** A brief coloured flash that lights up nearby stones. */
  flash(at: THREE.Vector3, color: THREE.Color, power: number) {
    this.light.position.copy(at).setY(Math.max(at.y, 0.4) + Math.min(power, 6) * 0.3);
    this.light.color.copy(color);
    this.light.distance = 14 + Math.min(power, 8) * 6;
    this.lightPeak = Math.min(power, 5) * 11;
    this.lightT = 0;
  }

  /** Call every frame something glows: the strongest request wins and lights its surroundings. */
  glowAt(at: THREE.Vector3, color: THREE.Color, power: number) {
    if (power <= this.glowWant) return;
    this.glowWant = power;
    this.glowPos.copy(at);
    this.glowColor.copy(color);
  }

  /** Motes of light drifting in the air around the player. */
  motes(head: THREE.Vector3, dt: number) {
    this.moteAcc += dt * 16;
    while (this.moteAcc >= 1) {
      this.moteAcc -= 1;
      const a = Math.random() * 6.283, d = 2 + Math.random() * 14;
      this.tmp.set(head.x + Math.cos(a) * d, 0, head.z + Math.sin(a) * d);
      this.tmp.y = Math.max(this.groundY(this.tmp.x, this.tmp.z), head.y - 4) + 0.3 + Math.random() * 4.5;
      const gold = Math.random() < 0.75;
      this.glow.emit(this.tmp, new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.05 + Math.random() * 0.2, (Math.random() - 0.5) * 0.5), new THREE.Color(gold ? '#ffe2a0' : '#d8f5c0'), 5 + Math.random() * 3, { size: 0.028 + Math.random() * 0.025, drag: 0.05, alpha: 0.55, shape: Math.random() < 0.2 ? GLINT : DOT });
    }
  }

  scorch(at: THREE.Vector3, radius: number) {
    const m = this.scorches[this.nextScorch];
    this.nextScorch = (this.nextScorch + 1) % this.scorches.length;
    m.position.set(at.x, this.groundY(at.x, at.z) + 0.02 + this.nextScorch * 0.0012, at.z);
    m.scale.setScalar(radius);
    m.rotation.y = Math.random() * 6.28;
    m.visible = true;
  }

  /** Wipes every mark, fire and chip (used when the village is rebuilt). */
  clearMarks() {
    for (const m of this.scorches) m.visible = false;
    for (const m of this.scars) m.visible = false;
    this.fires.length = 0;
    this.chips.clear();
  }

  sparks(at: THREE.Vector3, color: THREE.Color, count: number, speed = 4) {
    this.glow.burst(at, count, speed, color, 0.6, { gravity: -7, size: 0.05, drag: 0.8 });
  }

  dust(at: THREE.Vector3, amount: number) {
    const grey = new THREE.Color().setHSL(0.09, 0.12, 0.55 + Math.random() * 0.15);
    const n = Math.max(1, Math.round(amount * 3));
    for (let i = 0; i < n; i++) {
      this.tmp.randomDirection().multiplyScalar(0.5 + amount * 0.6).setY(Math.random() * 0.6);
      this.smoke.emit(at, this.tmp, grey, 1.1 + Math.random() * 0.8, { size: 0.3 + amount * 0.15, grow: 1.8, alpha: 0.28, drag: 2.2, gravity: 0.15 });
    }
  }

  /** A full explosion: fireball, sparks, smoke, shock ring, light and a scorch mark. `s` scales everything. */
  explosion(at: THREE.Vector3, s: number, hot: THREE.Color, withSmoke = true) {
    const white = hot.clone().lerp(new THREE.Color('#ffffff'), 0.6);
    const S = Math.pow(s, 0.7); // big blasts grow less than linearly so they don't swallow the view
    // the flash is kept thin and brief so you can watch what the blast does
    this.bursts.sphere(at, white, 0.25 * S, 0.9 * S, 0.1, 0.34);
    this.bursts.sphere(at, hot, 0.3 * S, 1.5 * S, 0.26, 0.2);
    this.bursts.ring(at, new THREE.Vector3(0, 1, 0), hot, 2.8 * S, 0.4);
    // sparks that arc and bounce
    this.glow.burst(at, Math.min(260, Math.round(110 * s)), 8 * Math.sqrt(s), hot, 1.0, { gravity: -8, size: 0.06, drag: 0.6 });
    this.glow.burst(at, Math.min(60, Math.round(24 * s)), 4 * Math.sqrt(s), white, 0.4, { size: 0.07 });
    // rolling fire
    const n = Math.min(18, Math.round(9 * s));
    for (let i = 0; i < n; i++) {
      this.tmp.randomDirection().multiplyScalar(1.6 * s * Math.random()).setY(Math.abs(this.tmp.y) + 0.6);
      this.flame.emit(at, this.tmp, hot, 0.4 + Math.random() * 0.4, { size: 0.6 * Math.min(s, 2.2), grow: 1.3, drag: 2.5, gravity: 1.5, alpha: 0.8, shape: CLOUD });
    }
    if (withSmoke) {
      const k = Math.min(26, Math.round(9 * s));
      for (let i = 0; i < k; i++) {
        this.tmp.randomDirection().multiplyScalar(1.2 * s * Math.random()).setY(0.8 + Math.random() * 1.5 * Math.sqrt(s));
        const grey = new THREE.Color().setHSL(0.07, 0.1, 0.12 + Math.random() * 0.2);
        this.smoke.emit(at, this.tmp, grey, 1.8 + Math.random() * 1.6, { size: 0.5 * Math.min(s, 2.5), grow: 2.2, alpha: 0.42, drag: 1.3, gravity: 0.5 });
      }
    }
    this.domes.add(at, hot, 0.3 * S, 2.4 * S, 0.3 + 0.05 * S, 0.55, 0.02);
    if (s >= 0.8) this.chips.burst(at, Math.min(34, Math.round(10 * s)), 5 + 2.5 * Math.sqrt(s), new THREE.Color('#8a7f72'), 0.1 + 0.03 * Math.min(s, 4), 0.9);
    this.flash(at, hot, s);
    if (at.y - this.groundY(at.x, at.z) < 1.2 && s < 4) this.scorch(at, 1.1 * s);
    this.sfx.at(at).boom(s);
  }

  /**
   * The big one: a rising fireball, a mushroom of smoke, burning debris and
   * fires left behind. `r` is the size of the fireball in metres.
   */
  cataclysm(at: THREE.Vector3, r: number, hot: THREE.Color) {
    const white = new THREE.Color('#fff4e0');
    const v = this.tmp;
    this.domes.add(at, white, r * 0.2, r * 1.1, 0.4, 0.5, 0.02);
    this.domes.add(at, hot, r * 0.3, r * 2.6, 1.1, 0.6, 0.02);
    this.domes.add(at, hot.clone().lerp(white, 0.5), r * 0.5, r * 4.5, 1.6, 0.35);
    this.bursts.ring(at.clone().setY(at.y + 0.3), new THREE.Vector3(0, 1, 0), hot, r * 3.2, 1.0);
    this.bursts.ring(at.clone().setY(at.y + 0.5), new THREE.Vector3(0, 1, 0), white, r * 5, 1.5);
    // the fireball: big rolling flames rising in a column
    for (let i = 0; i < 48; i++) {
      v.randomDirection().multiplyScalar(r * (0.4 + Math.random() * 1.1)).setY(Math.abs(v.y) * 0.8 + 2 + Math.random() * r * 1.4);
      const c = new THREE.Color().setHSL(0.02 + Math.random() * 0.09, 1, 0.5 + Math.random() * 0.15);
      this.flame.emit(at, v, c, 0.9 + Math.random() * 1.1, { size: r * (0.4 + Math.random() * 0.3), grow: 1.4, drag: 1.3, gravity: 2.5, alpha: 0.85, shape: CLOUD });
    }
    // streaking embers thrown far and high
    this.glow.burst(at, 300, r * 5, hot, 2.2, { gravity: -9, size: 0.14, drag: 0.25 });
    this.glow.burst(at, 50, r * 2.5, white, 0.6, { size: 0.18 });
    // smoke: a ground ring rolling outward and a column that climbs
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2;
      v.set(Math.cos(a), 0.12, Math.sin(a)).multiplyScalar(r * (1.3 + Math.random()));
      this.smoke.emit(at, v, new THREE.Color().setHSL(0.07, 0.12, 0.2 + Math.random() * 0.2), 2.8 + Math.random() * 2, { size: r * 0.5, grow: 2.4, alpha: 0.4, drag: 0.9, gravity: 0.4 });
    }
    for (let i = 0; i < 60; i++) {
      v.set((Math.random() - 0.5) * r * 0.5, r * (0.8 + Math.random() * 2.2), (Math.random() - 0.5) * r * 0.5);
      this.smoke.emit(at, v, new THREE.Color().setHSL(0.06, 0.2, 0.08 + Math.random() * 0.16), 3.5 + Math.random() * 2.5, { size: r * (0.5 + Math.random() * 0.4), grow: 2.2, alpha: 0.5, drag: 0.55, gravity: 0.8 });
    }
    this.chips.burst(at, 110, r * 3.2, new THREE.Color('#6a5a4c'), 0.34, 1.3);
    this.chips.burst(at, 60, r * 2, new THREE.Color('#2a2420'), 0.5, 1.6);
    this.flash(at, hot, 8);
    this.sfx.at(at).boom(6);
  }

  update(dt: number) {
    this.glow.update(dt);
    this.smoke.update(dt);
    this.flame.update(dt);
    this.flows.update(dt);
    this.segs.update(dt);
    this.bursts.update(dt);
    this.chips.update(dt);
    this.domes.update(dt);
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.life -= dt;
      if (f.life <= 0) { this.fires.splice(i, 1); continue; }
      const k = Math.min(1, f.life / 1.5);
      f.acc += dt * 26 * k;
      while (f.acc >= 1) {
        f.acc -= 1;
        this.tmp.set((Math.random() - 0.5) * f.size, 0.1, (Math.random() - 0.5) * f.size).add(f.pos);
        const c = new THREE.Color().setHSL(0.04 + Math.random() * 0.06, 1, 0.5 + Math.random() * 0.08);
        this.flame.emit(this.tmp, new THREE.Vector3((Math.random() - 0.5) * 0.5, 1.3 + Math.random() * 1.5, (Math.random() - 0.5) * 0.5), c, 0.55 + Math.random() * 0.5, { size: 0.85 * f.size * (0.6 + Math.random() * 0.6), grow: -0.5, drag: 0.6, alpha: 0.9 });
        if (Math.random() < 0.3) this.glow.emit(this.tmp, new THREE.Vector3((Math.random() - 0.5) * 1.2, 2 + Math.random() * 2.5, (Math.random() - 0.5) * 1.2), c, 0.8 + Math.random() * 0.8, { size: 0.035, drag: 0.3, gravity: 0.6 });
        if (Math.random() < 0.12) this.smoke.emit(this.tmp.setY(f.pos.y + f.size), new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.6, (Math.random() - 0.5) * 0.4), new THREE.Color('#1c1814'), 2.4, { size: 0.6 * f.size, grow: 2, alpha: 0.3, drag: 0.4, gravity: 0.3 });
      }
    }
    // the glow light eases toward whatever asked for it this frame, and dies away when nothing does
    const gl = this.glowLight;
    if (this.glowWant > 0) {
      if (gl.intensity < 0.05) gl.position.copy(this.glowPos); else gl.position.lerp(this.glowPos, Math.min(1, dt * 10));
      gl.color.lerp(this.glowColor, Math.min(1, dt * 8));
      gl.distance = 16 + this.glowWant * 5;
    }
    const want = this.glowWant * 9 * (0.85 + 0.15 * Math.sin(performance.now() * 0.031) * Math.sin(performance.now() * 0.013));
    gl.intensity += (want - gl.intensity) * Math.min(1, dt * (want > gl.intensity ? 14 : 5));
    this.glowWant = 0;
    if (this.lightT < 1) {
      this.lightT = Math.min(1, this.lightT + dt / 0.4);
      this.light.intensity = this.lightPeak * (1 - this.lightT) * (1 - this.lightT);
    }
  }
}

function scorchTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(15,10,6,0.85)');
  grad.addColorStop(0.5, 'rgba(25,18,10,0.6)');
  grad.addColorStop(1, 'rgba(30,22,12,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  // a few radial streaks so it doesn't look like a perfect disc
  g.strokeStyle = 'rgba(10,8,5,0.35)';
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 30 + Math.random() * 32;
    g.lineWidth = 1 + Math.random() * 3;
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * 10, 64 + Math.sin(a) * 10);
    g.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function scarTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 32;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 32);
  grad.addColorStop(0, 'rgba(20,14,8,0)'); grad.addColorStop(0.35, 'rgba(22,15,9,0.55)'); grad.addColorStop(0.5, 'rgba(5,3,2,0.95)'); grad.addColorStop(0.65, 'rgba(22,15,9,0.55)'); grad.addColorStop(1, 'rgba(20,14,8,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 32);
  // fade the two ends
  g.globalCompositeOperation = 'destination-in';
  const ends = g.createLinearGradient(0, 0, 256, 0);
  ends.addColorStop(0, 'rgba(0,0,0,0)'); ends.addColorStop(0.08, 'rgba(0,0,0,1)'); ends.addColorStop(0.92, 'rgba(0,0,0,1)'); ends.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = ends;
  g.fillRect(0, 0, 256, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Solid little chunks that fly, bounce and settle. They look like debris but cost no physics. */
export class Chips {
  private mesh: THREE.InstancedMesh;
  private pos: Float32Array;
  private vel: Float32Array;
  private axis: Float32Array;
  private ang: Float32Array;
  private spin: Float32Array;
  private size: Float32Array;
  private life: Float32Array;
  private next = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private a = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(scene: THREE.Scene, private n: number, private groundY: (x: number, z: number) => number) {
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.axis = new Float32Array(n * 3);
    this.ang = new Float32Array(n);
    this.spin = new Float32Array(n);
    this.size = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: '#ffffff' }), n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    (this.mesh.instanceMatrix.array as Float32Array).fill(0);
    this.mesh.setColorAt(0, this.c.set('#fff'));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  burst(at: THREE.Vector3, count: number, speed: number, color: THREE.Color, size: number, up: number) {
    for (let k = 0; k < count; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      this.a.randomDirection();
      this.a.y = Math.abs(this.a.y) * up + 0.15;
      this.a.multiplyScalar(speed * (0.25 + Math.random() * 0.75));
      this.pos.set([at.x + (Math.random() - 0.5) * 0.4, at.y + Math.random() * 0.3, at.z + (Math.random() - 0.5) * 0.4], i * 3);
      this.vel.set([this.a.x, this.a.y, this.a.z], i * 3);
      this.a.randomDirection();
      this.axis.set([this.a.x, this.a.y, this.a.z], i * 3);
      this.ang[i] = Math.random() * 6;
      this.spin[i] = (Math.random() - 0.5) * 16;
      const sz = size * (0.5 + Math.random());
      this.size.set([sz * (0.6 + Math.random() * 0.8), sz * (0.4 + Math.random() * 0.6), sz * (0.6 + Math.random() * 0.8)], i * 3);
      this.life[i] = 3.5 + Math.random() * 3;
      this.mesh.setColorAt(i, this.c.copy(color).offsetHSL(0, 0, (Math.random() - 0.5) * 0.12));
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
    (this.mesh.instanceMatrix.array as Float32Array).fill(0);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number) {
    const { pos, vel } = this;
    const arr = this.mesh.instanceMatrix.array as Float32Array;
    let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) { arr.fill(0, i * 16, i * 16 + 16); continue; }
      vel[j + 1] -= 9.8 * dt;
      pos[j] += vel[j] * dt; pos[j + 1] += vel[j + 1] * dt; pos[j + 2] += vel[j + 2] * dt;
      const floor = this.groundY(pos[j], pos[j + 2]) + this.size[j + 1] * 0.5;
      if (pos[j + 1] < floor) {
        pos[j + 1] = floor;
        if (vel[j + 1] < -1.5) { vel[j + 1] *= -0.32; vel[j] *= 0.6; vel[j + 2] *= 0.6; this.spin[i] *= 0.5; }
        else { vel[j] *= Math.max(0, 1 - 6 * dt); vel[j + 1] = 0; vel[j + 2] *= Math.max(0, 1 - 6 * dt); this.spin[i] *= Math.max(0, 1 - 8 * dt); }
      }
      this.ang[i] += this.spin[i] * dt;
      const k = Math.min(1, this.life[i] / 0.6); // shrink away at the end
      this.m.compose(this.p.set(pos[j], pos[j + 1], pos[j + 2]), this.q.setFromAxisAngle(this.a.set(this.axis[j], this.axis[j + 1], this.axis[j + 2]), this.ang[i]), this.s.set(this.size[j] * k, this.size[j + 1] * k, this.size[j + 2] * k));
      this.m.toArray(arr, i * 16);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Shells of force with a bright rim: shockwaves, shields, the edge of a time stop. */
export class Domes {
  private items: { mesh: THREE.Mesh; age: number; dur: number; from: number; to: number; opacity: number; hold: boolean }[] = [];
  private geo = new THREE.IcosahedronGeometry(1, 4);
  constructor(private scene: THREE.Scene) {}

  add(at: THREE.Vector3, color: THREE.Color, from: number, to: number, dur: number, opacity = 0.8, fill = 0.06) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: color.clone() }, uOpacity: { value: opacity }, uFill: { value: fill } },
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV;
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uOpacity; uniform float uFill;
        varying vec3 vN; varying vec3 vV;
        void main() { float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.5); gl_FragColor = vec4(uColor * (f * 1.6 + uFill) * uOpacity, 1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.position.copy(at);
    mesh.scale.setScalar(from);
    mesh.renderOrder = 6;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    const item = { mesh, age: 0, dur, from, to, opacity, hold: false };
    this.items.push(item);
    return item;
  }

  update(dt: number) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const t = it.age / it.dur;
      if (t >= 1 && !it.hold) {
        this.scene.remove(it.mesh);
        (it.mesh.material as THREE.Material).dispose();
        this.items.splice(i, 1);
        continue;
      }
      const k = Math.min(1, t);
      it.mesh.scale.setScalar(it.from + (it.to - it.from) * (1 - (1 - k) * (1 - k)));
      (it.mesh.material as THREE.ShaderMaterial).uniforms.uOpacity.value = it.hold ? it.opacity : it.opacity * (1 - k);
    }
  }
}
