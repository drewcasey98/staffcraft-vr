import * as THREE from 'three';

export interface EmitOpts { drag?: number; gravity?: number; size?: number; grow?: number; alpha?: number }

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
  private next = 0;

  /** `additive` particles glow (fire, sparks, magic); otherwise they are soft and opaque-ish (smoke, dust). */
  constructor(scene: THREE.Scene, private readonly n: number, private readonly additive: boolean) {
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
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeAttr, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({
      size: 1,
      map: softDot(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      sizeAttenuation: true,
    });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = 'attribute float aSize;\n' + shader.vertexShader
        .replace('gl_PointSize = size;', 'gl_PointSize = size * aSize;')
        // cap the on-screen size so a puff right in your face doesn't eat the GPU
        .replace('gl_PointSize *= ( scale / - mvPosition.z );', 'gl_PointSize = min( gl_PointSize * ( scale / - mvPosition.z ), 260.0 );');
    };
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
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
      if (this.additive) {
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
  }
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
      this.timedLine(prev, p, width, white, life);
      this.timedLine(prev, p, width * 3, color, life * 0.8);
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
  ring(at: THREE.Vector3, facing: THREE.Vector3, color: THREE.Color, to = 6, dur = 0.45, from = 0.1) {
    this.add(this.ringGeo, at, color, from, to, dur, 0.85).lookAt(at.clone().add(facing));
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

  /** Must be called from a user gesture (click / Enter VR). */
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    this.ctx = new AudioContext();
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.7;
    this.out.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  private noiseHit(dur: number, f0: number, f1: number, gain: number, type: BiquadFilterType = 'lowpass', delay = 0) {
    if (!this.ctx || !this.noise || !this.out) return;
    const t = this.ctx.currentTime + delay;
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
    const t = this.ctx.currentTime + delay;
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
    this.noiseHit(0.9 + size * 0.5, 1100, 40, Math.min(1.2, 0.7 + size * 0.2));
    this.tone(0.5 + size * 0.3, 110, 32, 0.6, 'sine');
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
    if (!this.ctx || this.ctx.currentTime - this.lastThud < 0.07) return;
    this.lastThud = this.ctx.currentTime;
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
  readonly segs: Segments;
  readonly bursts: Bursts;
  readonly sfx = new Sfx();
  private light: THREE.PointLight;
  private lightT = 1;
  private lightPeak = 0;
  private scorches: THREE.Mesh[] = [];
  private nextScorch = 0;
  private tmp = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    this.smoke = new Particles(scene, 700, false);
    this.glow = new Particles(scene, 3500, true);
    this.segs = new Segments(scene);
    this.bursts = new Bursts(scene);
    this.light = new THREE.PointLight('#ffb060', 0, 14, 1.8);
    scene.add(this.light);

    const tex = scorchTexture();
    const geo = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.visible = false;
      m.renderOrder = 1;
      scene.add(m);
      this.scorches.push(m);
    }
  }

  /** A brief coloured flash that lights up nearby stones. */
  flash(at: THREE.Vector3, color: THREE.Color, power: number) {
    this.light.position.copy(at).setY(Math.max(at.y, 0.4));
    this.light.color.copy(color);
    this.lightPeak = Math.min(power, 2.5) * 22;
    this.lightT = 0;
  }

  scorch(at: THREE.Vector3, radius: number) {
    const m = this.scorches[this.nextScorch];
    this.nextScorch = (this.nextScorch + 1) % this.scorches.length;
    m.position.set(at.x, 0.015 + this.nextScorch * 0.0012, at.z);
    m.scale.setScalar(radius);
    m.rotation.y = Math.random() * 6.28;
    m.visible = true;
  }

  clearScorches() { for (const m of this.scorches) m.visible = false; }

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
    this.bursts.sphere(at, white, 0.25 * S, 1.1 * S, 0.16, 1);
    this.bursts.sphere(at, hot, 0.3 * S, 1.7 * S, 0.34, 0.7);
    this.bursts.ring(at, new THREE.Vector3(0, 1, 0), hot, 2.8 * S, 0.4);
    // sparks that arc and bounce
    this.glow.burst(at, Math.min(260, Math.round(110 * s)), 8 * Math.sqrt(s), hot, 1.0, { gravity: -8, size: 0.06, drag: 0.6 });
    this.glow.burst(at, Math.min(120, Math.round(45 * s)), 4 * Math.sqrt(s), white, 0.5, { size: 0.09 });
    // rolling fire
    const n = Math.min(40, Math.round(16 * s));
    for (let i = 0; i < n; i++) {
      this.tmp.randomDirection().multiplyScalar(1.6 * s * Math.random()).setY(Math.abs(this.tmp.y) + 0.6);
      this.glow.emit(at, this.tmp, hot, 0.35 + Math.random() * 0.35, { size: 0.5 * Math.min(s, 2.2), grow: 1.2, drag: 2.5, gravity: 1.5, alpha: 0.55 });
    }
    if (withSmoke) {
      const k = Math.min(26, Math.round(9 * s));
      for (let i = 0; i < k; i++) {
        this.tmp.randomDirection().multiplyScalar(1.2 * s * Math.random()).setY(0.8 + Math.random() * 1.5 * Math.sqrt(s));
        const grey = new THREE.Color().setHSL(0.07, 0.1, 0.12 + Math.random() * 0.2);
        this.smoke.emit(at, this.tmp, grey, 1.8 + Math.random() * 1.6, { size: 0.5 * Math.min(s, 2.5), grow: 2.2, alpha: 0.42, drag: 1.3, gravity: 0.5 });
      }
    }
    this.flash(at, hot, s);
    if (at.y < 1.2) this.scorch(at, 1.1 * s);
    this.sfx.boom(s);
  }

  update(dt: number) {
    this.glow.update(dt);
    this.smoke.update(dt);
    this.segs.update(dt);
    this.bursts.update(dt);
    if (this.lightT < 1) {
      this.lightT = Math.min(1, this.lightT + dt / 0.35);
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
