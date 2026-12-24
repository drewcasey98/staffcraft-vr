import * as THREE from 'three';
import type { Stage } from './stage';

/**
 * A place that wants to be found: a shaft of light with motes climbing in it, a
 * ring on the ground to step into, and a sign that turns to you and stays
 * readable from the other end of the village. Used for the way back out of the
 * village on the table, and for the door of the dungeon.
 */
const FADE = 0.7, HOLD = 0.9; // seconds

export class Beacon {
  /** Where it stands on the ground. */
  readonly at = new THREE.Vector3();
  radius = 1.1;
  /** How long you have stood in it: 0 to 1, and at 1 `onEnter` is called. */
  private filled = 0;
  private armed = false;
  private want = 0;
  private shown = 0;
  private t = 0;
  private shaft: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private ring: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private sign: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private pen = document.createElement('canvas');
  private written = '';
  private u = { uT: { value: 0 }, uA: { value: 0 }, uFill: { value: 0 }, uColor: { value: new THREE.Color() } };
  onEnter: () => void = () => {};

  constructor(private stage: Stage, private tall = 26, private high = 2.35) {
    const flat = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, toneMapped: false } as const;
    const vertexShader = /* glsl */`varying vec2 vUv; varying vec3 vN, vV;
      void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`;
    const noise = /* glsl */`float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;
    this.shaft = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 28, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      ...flat, uniforms: { ...this.u, uTall: { value: tall } }, vertexShader,
      fragmentShader: /* glsl */`uniform float uT, uA, uFill, uTall; uniform vec3 uColor; varying vec2 vUv; varying vec3 vN, vV; ${noise}
        void main() {
          float up = vUv.y * uTall, edge = abs(dot(normalize(vN.xz + 1e-5), normalize(vV.xz + 1e-5)));
          float body = pow(edge, 2.2); // bright through the middle, nothing at the rim, so that it has no outline
          float x = vUv.x * 28.0;
          float veil = 0.45 + 0.55 * soft(vec2(x * 0.5, up * 0.22 - uT * 0.5)) * soft(vec2(x * 1.4 + 7.0, up * 0.6 - uT * 1.1)) * 2.2;
          vec2 cell = vec2(floor(x), 0.0); float r = hash(cell), y = fract(up / (3.0 + r * 5.0) - uT * (0.10 + r * 0.16) + r * 9.0);
          float mote = pow(max(0.0, 1.0 - length(vec2((fract(x) - 0.5) * 2.4, (y - 0.5) * (3.0 + r * 5.0) * 4.5))), 2.0);
          float fall = exp(-up * 3.2 / uTall) * (1.0 - smoothstep(0.55, 1.0, vUv.y)), foot = exp(-up * 1.6) * (0.5 + uFill);
          gl_FragColor = vec4(uColor * ((veil * 0.28 * fall + foot) * body + mote * 1.3 * fall * smoothstep(0.1, 0.5, edge)) * uA, 1.0);
        }`,
    }));
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      ...flat, uniforms: this.u, vertexShader,
      fragmentShader: /* glsl */`uniform float uT, uA, uFill; uniform vec3 uColor; varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.6; float d = length(p), a = atan(p.y, p.x) / 6.28318 + 0.5;
          float line = exp(-pow((d - 1.0) * 26.0, 2.0)), inner = exp(-pow((d - 0.86) * 40.0, 2.0)) * smoothstep(0.35, 0.65, abs(fract(a * 24.0 + uT * 0.12) - 0.5) * 2.0);
          float wave = fract(uT * 0.4), pulse = exp(-pow((d - wave) * 12.0, 2.0)) * (1.0 - wave) * step(d, 1.0);
          float full = step(a, uFill) * smoothstep(0.55, 0.95, d) * step(d, 1.0);
          gl_FragColor = vec4(uColor * (line * 1.3 + inner * 0.8 + pulse * 0.5 + full * 1.2 + 0.16 * (1.0 - smoothstep(0.0, 1.0, d))) * uA, 1.0);
        }`,
    }));
    this.pen.width = 1024; this.pen.height = 288;
    const map = new THREE.CanvasTexture(this.pen); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
    this.sign = new THREE.Mesh(new THREE.PlaneGeometry(1, 288 / 1024), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    this.sign.renderOrder = 6;
    for (const m of [this.shaft, this.ring, this.sign]) { m.name = 'beacon'; m.frustumCulled = false; m.visible = false; stage.scene.add(m); }
  }

  get on() { return this.want > 0; }

  show(at: THREE.Vector3, title: string, sub: string, color: string, radius = 1.1) {
    this.at.copy(at); this.radius = radius; this.want = 1; this.filled = 0; this.armed = false;
    this.u.uColor.value.set(color);
    const g = this.pen.getContext('2d')!, key = title + sub + color;
    if (key === this.written) return;
    this.written = key;
    const write = () => {
      g.clearRect(0, 0, 1024, 288);
      // a soft dark bed, so that it reads against sky and stone alike
      g.save(); g.translate(512, 150); g.scale(1, 0.27); const bed = g.createRadialGradient(0, 0, 60, 0, 0, 505); bed.addColorStop(0, 'rgba(8,11,26,0.78)'); bed.addColorStop(0.6, 'rgba(8,11,26,0.55)'); bed.addColorStop(1, 'rgba(8,11,26,0)'); g.fillStyle = bed; g.fillRect(-512, -540, 1024, 1080); g.restore();
      g.textAlign = 'center'; g.lineJoin = 'round'; g.shadowColor = 'rgba(6,9,20,0.9)'; g.shadowBlur = 16;
      const line = (t: string, y: number, font: string, ink: string) => { g.font = font; g.lineWidth = 9; g.strokeStyle = 'rgba(8,11,24,0.8)'; g.strokeText(t, 512, y, 1000); g.fillStyle = ink; g.fillText(t, 512, y, 1000); };
      line(title, 118, '400 104px Marcellus, Georgia, serif', color);
      line(sub, 208, '600 58px Barlow, system-ui, sans-serif', '#ffffff');
      this.sign.material.map!.needsUpdate = true;
    };
    write();
    void document.fonts?.ready.then(() => { if (this.written === key) write(); });
  }
  hide(now = false) { this.want = 0; if (now) { this.shown = 0; this.draw(1e9); } }

  /** `feet`: where the player stands, `dim`: 0 to 1, how much of the shaft to show (the ring and sign stay). */
  update(dt: number, head: THREE.Vector3, feet: THREE.Vector3 | null, dim = 1) {
    if (!this.want && this.shown <= 0) return;
    this.t += dt;
    this.shown = THREE.MathUtils.clamp(this.shown + (this.want ? dt : -dt) / FADE, 0, 1);
    const d = feet ? Math.hypot(feet.x - this.at.x, feet.z - this.at.z) : 1e9;
    // it only counts once you have been outside it: nobody is taken away from where they have just landed
    if (this.want && feet) {
      if (d > this.radius + 0.25) this.armed = true;
      const was = this.filled;
      this.filled = THREE.MathUtils.clamp(this.filled + (this.armed && d < this.radius ? dt : -dt * 2) / HOLD, 0, 1);
      if (was === 0 && this.filled > 0) { this.stage.fx.sfx.charge(0.35); this.stage.onHaptic(0.3, 60); }
      if (this.filled >= 1) { this.filled = 0; this.armed = false; this.stage.fx.sfx.restore(); this.onEnter(); }
    }
    this.u.uT.value = this.t; this.u.uA.value = this.shown * dim; this.u.uFill.value = this.filled;
    this.ring.position.copy(this.at).setY(this.at.y + 0.05); this.ring.scale.setScalar(this.radius);
    this.shaft.position.copy(this.at).setY(this.at.y - 0.1); this.shaft.scale.set(this.radius * 0.8, this.tall, this.radius * 0.8);
    const far = Math.hypot(head.x - this.at.x, head.z - this.at.z);
    // the further off, the larger and the higher it hangs, so that it reads the same over the rooftops
    this.sign.position.set(this.at.x, this.at.y + this.high + THREE.MathUtils.clamp((far - 7) * 0.2, 0, 11) + Math.sin(this.t * 1.1) * 0.04, this.at.z);
    this.sign.scale.setScalar(THREE.MathUtils.clamp(far * 0.3, 1.3, 15));
    this.sign.rotation.set(0, Math.atan2(head.x - this.at.x, head.z - this.at.z), 0);
    this.draw(far);
  }

  private draw(far: number) {
    const v = this.shown > 0;
    this.shaft.visible = this.ring.visible = v;
    this.sign.material.opacity = this.shown * THREE.MathUtils.smoothstep(far, 0.5, 1.6);
    this.sign.visible = v && this.sign.material.opacity > 0.01;
  }
}
