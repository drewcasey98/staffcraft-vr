import * as THREE from 'three';

/** Pooled additive particles: sparks, embers, dust. One draw call for all of them. */
export class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private base: Float32Array; // base colour per particle
  private drag: Float32Array;
  private grav: Float32Array;
  private next = 0;
  private readonly n: number;

  constructor(scene: THREE.Scene, count = 2500) {
    this.n = count;
    this.pos = new Float32Array(count * 3).fill(-999);
    this.col = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count).fill(1);
    this.base = new Float32Array(count * 3);
    this.drag = new Float32Array(count);
    this.grav = new Float32Array(count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({
      size: 0.09,
      map: softDot(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, color: THREE.Color, life: number, drag = 1.5, gravity = 0) {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.base.set([color.r, color.g, color.b], i * 3);
    this.life[i] = life;
    this.maxLife[i] = life;
    this.drag[i] = drag;
    this.grav[i] = gravity;
  }

  burst(center: THREE.Vector3, count: number, speed: number, color: THREE.Color, life = 0.8, gravity = -2) {
    const v = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      v.randomDirection().multiplyScalar(speed * (0.3 + Math.random() * 0.7));
      this.emit(center, v, color, life * (0.5 + Math.random() * 0.5), 2.2, gravity);
    }
  }

  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const j = i * 3;
      if (this.life[i] <= 0) {
        this.pos[j + 1] = -999;
        this.col[j] = this.col[j + 1] = this.col[j + 2] = 0;
        continue;
      }
      const d = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[j] *= d;
      this.vel[j + 1] = this.vel[j + 1] * d + this.grav[i] * dt;
      this.vel[j + 2] *= d;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      const f = this.life[i] / this.maxLife[i];
      this.col[j] = this.base[j] * f;
      this.col[j + 1] = this.base[j + 1] * f;
      this.col[j + 2] = this.base[j + 2] * f;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }
}

function softDot(): THREE.Texture {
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

/** Expanding translucent rings for shockwaves (force push, explosions). */
export class Shockwaves {
  private items: { mesh: THREE.Mesh; age: number; dur: number; grow: number }[] = [];
  private geo = new THREE.RingGeometry(0.85, 1, 40);
  constructor(private scene: THREE.Scene) {}

  spawn(at: THREE.Vector3, facing: THREE.Vector3, color: THREE.Color, grow = 6, dur = 0.45) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.position.copy(at);
    mesh.lookAt(at.clone().add(facing));
    mesh.scale.setScalar(0.1);
    this.scene.add(mesh);
    this.items.push({ mesh, age: 0, dur, grow });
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
      it.mesh.scale.setScalar(0.1 + it.grow * (1 - (1 - t) * (1 - t)));
      (it.mesh.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - t);
    }
  }
}

/** Tiny procedural sound kit (no audio files). */
export class Sfx {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;

  /** Must be called from a user gesture (click / Enter VR). */
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    this.ctx = new AudioContext();
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  private noiseHit(dur: number, f0: number, f1: number, gain: number, type: BiquadFilterType = 'lowpass') {
    if (!this.ctx || !this.noise) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filt = this.ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.setValueAtTime(f0, t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filt).connect(g).connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur);
  }

  cast() { this.noiseHit(0.35, 2500, 600, 0.25, 'bandpass'); }
  boom() { this.noiseHit(1.1, 900, 40, 0.9); }
  whoosh() { this.noiseHit(0.6, 300, 3000, 0.4, 'bandpass'); }
  grab() { this.noiseHit(0.25, 1500, 3000, 0.12, 'bandpass'); }
  click() { this.noiseHit(0.05, 4000, 2000, 0.15, 'highpass'); }
  restore() { this.noiseHit(1.2, 200, 4000, 0.3, 'bandpass'); }
}
