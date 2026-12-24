import * as THREE from 'three';
import { SPELLS, airy, puffFloor, puffSky, puffSun, spellAt, spellColor, sunAt } from './light';
import { BURN, FILM, fireFilm, CLOUD, DOT, FLAME, GLINT, SPLASH, STREAK, pictureOf, spriteAtlas } from './sprites';
import { Sfx } from './sound';
import { FLOW_STYLES, Flows, flowMaterial, noiseTexture } from './flow';
import { dyed, ownFireNow, recolor } from './dye';
import { Fireballs, Fronts } from './fireball';
import { ENERGIES, energyClock, energyMaterial } from './energy';

export { CLOUD, DOT, FLAME, GLINT, SPLASH, STREAK };
export interface EmitOpts { drag?: number; gravity?: number; size?: number; grow?: number; alpha?: number; /** one of the pictures in sprites.ts */ shape?: number; spin?: number }

const clock = energyClock;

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
    this.look = new Float32Array(n * 4);
    this.spin = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizeAttr, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aLook', new THREE.BufferAttribute(this.look, 4).setUsage(THREE.DynamicDrawUsage)); // picture, turn, age, seed
    if (additive) geo.setAttribute('aVel', new THREE.BufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage));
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
    const smoke = !additive && !flame;
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uNow: clock, uNoise: { value: noiseTexture() }, uSunAt: sunAt, uPuffSun: puffSun, uPuffSky: puffSky, uFloor: puffFloor, uSpellAt: spellAt, uSpellColor: spellColor });
      if (flame) shader.uniforms.uFilm = { value: fireFilm() };
      shader.vertexShader = /* glsl */ `
        attribute float aSize; attribute vec4 aLook; varying vec4 vLook; varying float vNear;
        ${additive ? 'attribute vec3 aVel;' : ''}
        ${smoke ? `uniform vec3 uSunAt; uniform vec4 uSpellAt[${SPELLS}]; uniform vec3 uSpellColor[${SPELLS}]; uniform float uFloor; varying vec2 vAbove; varying vec3 vSun; varying vec3 vGlow;` : ''}
      ` + shader.vertexShader
        .replace('gl_PointSize = size;', /* glsl */ `
          float grown = size * aSize;
          vLook = aLook;
          ${additive ? /* glsl */ `if (aLook.x > 11.5 && aLook.x < 12.5) {
            // a spark flies head first and draws out as it goes faster
            vec2 way = (modelViewMatrix * vec4(aVel, 0.0)).xy;
            vLook.y = atan(way.y, way.x);
            grown *= 5.0 + min(length(way) * 1.1, 12.0);
          } else` : ''}
          // flames stand up straight however the head is tilted
          vLook.y -= atan(viewMatrix[1].x, viewMatrix[1].y);
          vNear = smoothstep(0.12, 0.75, - mvPosition.z);
          ${smoke ? /* glsl */ `
          vAbove = vec2(position.y - uFloor, grown / projectionMatrix[1][1]);
          vSun = normalize(mat3(viewMatrix) * uSunAt);
          vGlow = vec3(0.0);
          for (int i = 0; i < ${SPELLS}; i++) { float d = distance(position, uSpellAt[i].xyz) / max(uSpellAt[i].w, 0.01); vGlow += uSpellColor[i] * max(0.0, 1.0 - d) / (1.0 + d * d * 30.0); }
          vGlow *= 0.05;` : ''}
          gl_PointSize = grown;`)
        // cap the on-screen size so a puff right in your face doesn't eat the GPU
        .replace('gl_PointSize *= ( scale / - mvPosition.z );', `gl_PointSize = min( gl_PointSize * ( scale / - mvPosition.z ), ${flame ? '340.0' : '280.0'} );`);
      // each particle turns its picture by its own angle
      shader.fragmentShader = /* glsl */ `
        varying vec4 vLook; varying float vNear; uniform sampler2D uNoise; uniform float uNow;
        ${smoke ? 'uniform vec3 uPuffSun; uniform vec3 uPuffSky; varying vec2 vAbove; varying vec3 vSun; varying vec3 vGlow;' : ''}
        ${flame ? BURN + FILM : ''}
      ` + shader.fragmentShader
        .replace('#include <map_particle_fragment>', /* glsl */ `
          vec2 pc = gl_PointCoord - 0.5;
          // the picture gets pulled about below, so it has to be gone before the edge of its square
          vec2 rim2 = abs(pc); float inside = 1.0 - smoothstep(0.38, 0.5, max(rim2.x, rim2.y));
          ${smoke ? 'inside *= smoothstep(0.0, 0.22, abs(vAbove.x + (0.5 - gl_PointCoord.y) * vAbove.y));' : ''}
          float cs = cos(vLook.y), sn = sin(vLook.y);
          pc = vec2(pc.x * cs - pc.y * sn, pc.x * sn + pc.y * cs);
          ${flame ? /* glsl */ `
          // half of them are seen in a mirror, and each is pulled about a little, so that no two are alike
          float flip = fract(vLook.w * 17.0) < 0.5 ? -1.0 : 1.0;
          pc.x *= flip;
          pc += (texture2D(uNoise, pc * vec2(0.42, 0.3) + vec2(vLook.w * 7.3, vLook.w * 3.1 + uNow * 0.5)).rg - 0.5) * vec2(0.1, 0.07);` : smoke ? /* glsl */ `
          pc += (texture2D(uNoise, pc * 0.22 + vec2(vLook.w * 5.7 + uNow * 0.02, vLook.w * 9.1)).rg - 0.5) * 0.16;` : ''}
          pc = clamp(pc + 0.5, 0.01, 0.99);
          ${flame ? '' : 'vec3 pic = texture2D(map, (pc + vec2(mod(vLook.x, 4.0), floor(vLook.x * 0.25))) * 0.25).rgb;'}
          float age = vLook.z;
          ${flame ? /* glsl */ `
          float puff = step(vLook.x, 7.5), row = puff > 0.5 ? vLook.x : vLook.x - 8.0;
          vec3 gas = filmed(pc, row, puff > 0.5 ? age * 0.94 : fract(vLook.w * 5.3) * 0.35 + age * 0.65);
          float heat = clamp(gas.r * mix(1.02, 1.2, puff) - age * mix(0.16, 0.06, puff), 0.0, 1.0);
          diffuseColor.rgb = burn(diffuseColor.rgb, heat);
          // a big roll of fire chokes on its own soot
          float soot = puff * (1.0 - smoothstep(0.12, 0.5, heat));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.024, 0.021), soot * 0.88);
          diffuseColor.a *= mix(sqrt(gas.b) * 0.96, smoothstep(0.05, 0.9, gas.g), puff) * vNear * inside;
          float cover = mix(0.86, 0.97, max(soot, puff * 0.7));` : smoke ? /* glsl */ `
          float eaten = age * age * 0.5;
          diffuseColor.a *= smoothstep(eaten, eaten + (vLook.x > 12.5 ? 0.2 : 0.4), pic.r) * vNear * inside;
          vec2 lean = pic.gb * 2.0 - 1.0;
          lean = vec2(lean.x * cs - lean.y * sn, lean.x * sn + lean.y * cs);
          vec3 out3 = vec3(lean, sqrt(max(0.0, 1.0 - dot(lean, lean))));
          float lit = dot(out3, vSun) * 0.5 + 0.5;
          diffuseColor.rgb *= uPuffSky * (0.72 + 0.28 * lean.y) + uPuffSun * lit * lit + vGlow;` : /* glsl */ `
          diffuseColor.a *= pic.r * vNear;
          // the head of a spark is hotter than its tail
          if (vLook.x > 11.5) diffuseColor.rgb = mix(diffuseColor.rgb * 1.5, vec3(max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b))) * 1.4, smoothstep(0.5, 1.0, pic.r) * 0.6);`}`);
      if (flame) shader.fragmentShader = shader.fragmentShader.replace('#include <premultiplied_alpha_fragment>', 'gl_FragColor = vec4(gl_FragColor.rgb * gl_FragColor.a, gl_FragColor.a * cover);');
    };
    mat.customProgramCacheKey = () => 'particles' + (flame ? 'F' : additive ? 'A' : 'S');
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive || flame ? 6 : 5;
    scene.add(this.points);
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, color: THREE.Color, life: number, o: EmitOpts = {}) {
    color = dyed(color);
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
    this.look[i * 4] = pictureOf(shape);
    this.look[i * 4 + 2] = 0;
    this.look[i * 4 + 3] = Math.random();
    this.look[i * 4 + 1] = shape === DOT || shape === STREAK ? 0 : shape === FLAME ? (Math.random() - 0.5) * 0.5 : shape === SPLASH ? (Math.random() - 0.5) * 0.7 : Math.random() * 6.283;
    this.spin[i] = o.spin ?? (shape === DOT || shape === STREAK ? 0 : (Math.random() - 0.5) * (shape === FLAME ? 0.5 : shape === SPLASH ? 0.2 : 1.1));
  }

  /** When these are drawn, among everything else that is see-through. */
  order(n: number) { this.points.renderOrder = n; }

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
      this.look[i * 4 + 1] += this.spin[i] * dt;
      this.look[i * 4 + 2] = 1 - f;
      if (this.flame) {
        // how it cools is worked out for every point of it (see BURN)
        col[c] = base[c]; col[c + 1] = base[c + 1]; col[c + 2] = base[c + 2];
        col[c + 3] = base[c + 3] * Math.min(1, (1 - f) * 12) * Math.min(1, f * 4);
      } else if (this.additive) {
        col[c] = base[c] * f; col[c + 1] = base[c + 1] * f; col[c + 2] = base[c + 2] * f; col[c + 3] = base[c + 3];
      } else {
        col[c] = base[c]; col[c + 1] = base[c + 1]; col[c + 2] = base[c + 2];
        col[c + 3] = base[c + 3] * Math.min(1, (1 - f) * 8) * Math.min(1, f * 1.5); // quick fade in, slow fade out
      }
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aLook.needsUpdate = true;
    if (this.additive) g.attributes.aVel.needsUpdate = true;
  }
}

const HSL = { h: 0, s: 0, l: 0 };
const UP = new THREE.Vector3(0, 1, 0), DIRT = new THREE.Color('#6d5436'), DUST = new THREE.Color('#a8967c'), FOAM = new THREE.Color('#e6f2f8'), SEA = new THREE.Color('#8fc6de'), DROP = new THREE.Color('#a8dcf4');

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
  private static MAX = 1000;

  constructor(scene: THREE.Scene) {
    // bright along its middle and gone at its edges, so a rod reads as light
    const mat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV; varying vec3 vC;
        void main() {
          vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal); vV = cameraPosition - w.xyz; vC = instanceColor;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV; varying vec3 vC;
        void main() {
          float f = abs(dot(normalize(vN), normalize(vV)));
          float core = pow(f, 6.0);
          gl_FragColor = vec4(mix(vC * (0.25 * f + 0.85 * f * f), vec3(max(vC.r, max(vC.g, vC.b))) * 1.25, core * 0.45), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 8, 1, true), mat, Segments.MAX);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.c.set('#fff'));
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    scene.add(this.mesh);
  }

  line(a: THREE.Vector3, b: THREE.Vector3, r: number, color: THREE.Color) {
    this.now.push({ a: a.clone(), b: b.clone(), r, color: dyed(color) });
  }

  timedLine(a: THREE.Vector3, b: THREE.Vector3, r: number, color: THREE.Color, life: number) {
    this.timed.push({ a: a.clone(), b: b.clone(), r, color: dyed(color), life, max: life });
  }

  /**
   * Lightning from the sky: a line broken in half again and again, so it has
   * big bends with small ones inside them, and branches that fork off downward.
   */
  lightning(from: THREE.Vector3, to: THREE.Vector3, color: THREE.Color, width: number, life: number, wild = 0.2, depth = 6) {
    const pts = [from.clone(), to.clone()];
    let off = from.distanceTo(to) * wild;
    for (let k = 0; k < depth; k++) {
      for (let i = pts.length - 1; i > 0; i--) pts.splice(i, 0, pts[i].clone().lerp(pts[i - 1], 0.4 + Math.random() * 0.2).add(new THREE.Vector3().randomDirection().multiplyScalar(off * Math.random())));
      off *= 0.5;
    }
    const white = new THREE.Color('#f4f8ff');
    for (let i = 1; i < pts.length; i++) {
      this.timedLine(pts[i - 1], pts[i], width, white, life);
      this.timedLine(pts[i - 1], pts[i], width * 3.6, color, life * 0.75);
      if (depth > 3 && i > 3 && i < pts.length - 4 && Math.random() < 0.17) {
        const len = from.distanceTo(to) * (0.08 + Math.random() * 0.16), d = pts[i].clone().sub(pts[i - 1]).normalize().add(new THREE.Vector3().randomDirection().multiplyScalar(0.8)).normalize();
        this.lightning(pts[i], pts[i].clone().addScaledVector(d, len), color, width * 0.5, life * 0.7, 0.2, 2);
      }
    }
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

/** Rings of force and balls of light that spread and fade out. */
export class Bursts {
  private items: { mesh: THREE.Mesh; age: number; dur: number; from: number; to: number; opacity: number }[] = [];
  private sphereGeo = new THREE.IcosahedronGeometry(1, 3);
  private fronts: Fronts;
  constructor(private scene: THREE.Scene) { this.fronts = new Fronts(scene); }

  /** A ring facing `facing`. Use from > to for an imploding ring. */
  ring(at: THREE.Vector3, facing: THREE.Vector3, color: THREE.Color, to = 6, dur = 0.45, from = 0.1, opacity = 0.85) {
    this.fronts.add(at, facing, color, from, to, dur, opacity);
  }

  sphere(at: THREE.Vector3, color: THREE.Color, from: number, to: number, dur: number, opacity = 0.9) {
    const mat = new THREE.MeshBasicMaterial({ color: dyed(color), transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const mesh = new THREE.Mesh(this.sphereGeo, mat);
    mesh.position.copy(at);
    mesh.scale.setScalar(from);
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    this.items.push({ mesh, age: 0, dur, from, to, opacity });
  }

  update(dt: number) {
    this.fronts.update(dt);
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
  /** The rolling ball of fire in a blast. */
  readonly balls: Fireballs;
  readonly sfx = new Sfx();
  readonly chips: Chips;
  readonly domes: Domes;
  /** Ground height lookup, so marks and debris follow craters. */
  groundY: (x: number, z: number) => number = () => 0;
  private fires: { pos: THREE.Vector3; life: number; size: number; acc: number; own: boolean }[] = [];
  private scars: THREE.Mesh[] = [];
  private nextScar = 0;
  /** The lights that spells, fires and lamps share: whatever shines brightest near the player gets one. */
  private lights: { l: THREE.PointLight; want: number; to: THREE.Vector3; color: THREE.Color; taken: boolean }[] = [];
  private asks: { at: THREE.Vector3; color: THREE.Color; power: number; score: number }[] = [];
  private asked = 0;
  /** Bursts of light that die away. */
  private flares: { at: THREE.Vector3; color: THREE.Color; power: number; t: number }[] = [];
  /** Where the player is, so that near things are lit first. */
  readonly eye = new THREE.Vector3();
  private moteAcc = 0;
  private scorches: THREE.Mesh[] = [];
  private nextScorch = 0;
  private tmp = new THREE.Vector3();

  constructor(private scene: THREE.Scene, lights = 5) {
    this.smoke = new Particles(scene, 850, false);
    this.glow = new Particles(scene, 3500, true);
    this.flame = new Particles(scene, 1400, false, true);
    this.flows = new Flows(scene);
    this.segs = new Segments(scene);
    this.bursts = new Bursts(scene);
    this.balls = new Fireballs(scene);
    this.chips = new Chips(scene, 420, (x, z) => this.groundY(x, z));
    this.domes = new Domes(scene);
    for (let i = 0; i < lights; i++) {
      const l = new THREE.PointLight('#ffb060', 0, 14);
      scene.add(l);
      this.lights.push({ l, want: 0, to: new THREE.Vector3(), color: new THREE.Color(), taken: false });
    }

    // one hidden speck of every look, so that their shaders are ready before the first cast (see main.ts)
    const speck = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
    for (const mat of [...ENERGIES.map((k) => energyMaterial(k, '#fff')), ...FLOW_STYLES.map(flowMaterial)]) { const m = new THREE.Mesh(speck, mat); m.visible = false; scene.add(m); }

    const tex = scorchTexture();
    const geo = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const hot = { value: 0 }, tint = { value: new THREE.Color('#ff7a20') };
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uHot: hot, uTint: tint, uNow: clock });
        // the mark is soot, and the cracks in it glow until they cool
        sh.fragmentShader = `uniform float uHot; uniform vec3 uTint; uniform float uNow; ${BURN}\n` + sh.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
          vec4 mark = texture2D(map, vMapUv);
          float crack = mark.r * smoothstep(1.0 - uHot, 1.15 - uHot * 0.7, mark.g * 0.6 + 0.5) * min(1.0, uHot * 2.0);
          diffuseColor.rgb = vec3(0.022, 0.017, 0.013) + burn(uTint, crack * (0.55 + 0.3 * uHot)) * crack * (0.9 + 0.1 * sin(uNow * 9.0 + mark.g * 20.0));
          diffuseColor.a *= max(mark.b, crack * 0.9);`);
      };
      mat.customProgramCacheKey = () => 'scorch';
      const m = new THREE.Mesh(geo, mat);
      m.userData = { hot, tint };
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
    this.fires.push({ pos: at.clone(), life, size, acc: 0, own: ownFireNow() });
  }

  eachFire(cb: (pos: THREE.Vector3) => void) { for (const f of this.fires) cb(f.pos); }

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
    if (this.flares.length > 5) this.flares.shift();
    this.flares.push({ at: at.clone().setY(at.y + 0.3 + Math.min(power, 6) * 0.3), color: dyed(color).clone(), power: Math.min(power, 5) * 1.1, t: 0 });
  }

  /** Call every frame something glows: it lights what is around it. Things close together share one light. */
  glowAt(at: THREE.Vector3, color: THREE.Color, power: number) {
    if (!(power > 0.02)) return;
    color = dyed(color);
    for (let i = 0; i < this.asked; i++) {
      const a = this.asks[i];
      if (a.at.distanceToSquared(at) > 9) continue;
      const k = power / (power + a.power);
      a.at.lerp(at, k); a.color.lerp(color, k); a.power = Math.max(a.power, power) + Math.min(a.power, power) * 0.4;
      return;
    }
    if (this.asked >= 40) return;
    const a = this.asks[this.asked] ??= { at: new THREE.Vector3(), color: new THREE.Color(), power: 0, score: 0 };
    a.at.copy(at); a.color.copy(color); a.power = power;
    this.asked++;
  }

  /** Hands the lights out. One that is already burning stays with whatever it was lighting. */
  private shine(dt: number) {
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      if ((f.t += dt / 0.45) >= 1) this.flares.splice(i, 1); else this.glowAt(f.at, f.color, f.power * (1 - f.t) * (1 - f.t));
    }
    for (const f of this.fires) this.glowAt(this.tmp.copy(f.pos).setY(f.pos.y + 0.8), f.own ? recolor(FIRELIGHT, false) : FIRELIGHT, 0.9 * f.size * Math.min(1, f.life / 1.5));
    const asks = this.asks.slice(0, this.asked);
    for (const a of asks) a.score = a.power / (6 + a.at.distanceTo(this.eye));
    asks.sort((a, b) => b.score - a.score).length = Math.min(asks.length, this.lights.length);
    for (const l of this.lights) { l.taken = false; l.want = 0; }
    const t = performance.now();
    for (const a of asks) {
      let best = this.lights[0], bd = Infinity;
      for (const l of this.lights) {
        if (l.taken) continue;
        // the nearest one that is lit, or else one that has gone out
        const d = l.l.intensity > 0.3 ? l.to.distanceToSquared(a.at) + (l.to.distanceToSquared(a.at) > 25 ? 1e5 + l.l.intensity : 0) : 1e4;
        if (d < bd) { bd = d; best = l; }
      }
      const jump = bd > 9000;
      best.taken = true; best.want = a.power; best.to.copy(a.at);
      if (jump) { best.l.position.copy(a.at); best.l.intensity *= 0.3; best.color.copy(a.color); }
      best.color.lerp(a.color, Math.min(1, dt * 12));
    }
    this.lights.forEach((l, i) => {
      l.l.position.lerp(l.to, Math.min(1, dt * 18));
      l.l.color.copy(l.color);
      const flicker = 0.88 + 0.12 * Math.sin(t * 0.031 + i * 2.1) * Math.sin(t * 0.013 + i);
      const want = l.want * 15 * flicker;
      l.l.intensity += (want - l.l.intensity) * Math.min(1, dt * (want > l.l.intensity ? 30 : 7));
      if (l.l.intensity < 0.02) l.l.intensity = 0;
      l.l.distance = 11 + Math.min(8, l.l.intensity / 15) * 5;
      if (i < SPELLS) {
        spellAt.value[i].set(l.l.position.x, l.l.position.y, l.l.position.z, l.l.distance);
        spellColor.value[i].copy(l.color).multiplyScalar(l.l.intensity);
      }
    });
    this.asked = 0;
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

  scorch(at: THREE.Vector3, radius: number, hot?: THREE.Color) {
    const m = this.scorches[this.nextScorch];
    this.nextScorch = (this.nextScorch + 1) % this.scorches.length;
    m.position.set(at.x, this.groundY(at.x, at.z) + 0.02 + this.nextScorch * 0.0012, at.z);
    m.scale.setScalar(radius);
    m.userData.hot.value = hot ? 1 : 0;
    if (hot) m.userData.tint.value.copy(dyed(hot));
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
    this.glow.burst(at, count, speed, color, 0.6, { gravity: -7, size: 0.05, drag: 0.8, shape: STREAK });
  }

  dust(at: THREE.Vector3, amount: number) {
    const grey = new THREE.Color().setHSL(0.09, 0.16, 0.5 + Math.random() * 0.15);
    const n = Math.max(1, Math.round(amount * 3));
    for (let i = 0; i < n; i++) {
      this.tmp.randomDirection().multiplyScalar(0.5 + amount * 0.6).setY(Math.random() * 0.6);
      this.smoke.emit(at, this.tmp, grey, 1.1 + Math.random() * 0.8, { size: 0.42 + amount * 0.18, grow: 1.8, alpha: 0.4, drag: 2.2, gravity: 0.15 });
    }
  }

  /** The cloud that rolls out along the ground when a whole building comes down. Call it a few times a second while it does. */
  billow(at: THREE.Vector3, r: number) {
    const p = new THREE.Vector3(), c = new THREE.Color();
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * 6.283, v = 5 + Math.random() * 6;
      p.set(at.x + Math.cos(a) * r, 0, at.z + Math.sin(a) * r); p.y = this.groundY(p.x, p.z) + 0.6 + Math.random() * 1.6;
      this.tmp.set(Math.cos(a) * v, 0.5 + Math.random() * 1.4, Math.sin(a) * v);
      this.smoke.emit(p, this.tmp, c.setHSL(0.085, 0.1, 0.56 + Math.random() * 0.14), 2.6 + Math.random() * 2, { size: 4 + Math.random() * 2, grow: 1.9, alpha: 0.5, drag: 1.1, gravity: 0.12 });
    }
  }

  /** Earth thrown up and outward from where something struck: clods, sprays and a skirt of dust along the ground. */
  gout(at: THREE.Vector3, s: number, dirt = DIRT) {
    const y = this.groundY(at.x, at.z), k = Math.min(s, 3), p = new THREE.Vector3(), c = new THREE.Color();
    // sprays: strings of clods that leave together and spread as they climb
    for (let i = 0, n = Math.round(4 + 3 * k); i < n; i++) {
      const a = Math.random() * 6.283, out = Math.random() * 1.9 * k, up = (3.4 + Math.random() * 4.4) * Math.sqrt(k);
      p.set(at.x + Math.cos(a) * 0.25 * k, y + 0.15, at.z + Math.sin(a) * 0.25 * k);
      for (let j = 0; j < 5; j++) {
        const f = 1 - j * 0.15;
        this.tmp.set(Math.cos(a) * out * f + (Math.random() - 0.5) * 0.4, up * f, Math.sin(a) * out * f + (Math.random() - 0.5) * 0.4);
        this.smoke.emit(p, this.tmp, c.copy(dirt).offsetHSL(0, 0, (Math.random() - 0.5) * 0.08), 0.75 + Math.random() * 0.5, { size: (0.26 + j * 0.09) * k ** 0.7, grow: 1.5, alpha: 0.95, drag: 0.9, gravity: -9 });
      }
      if (i % 2) this.smoke.emit(p, this.tmp.set(Math.cos(a) * out * 0.5, up * 0.45, Math.sin(a) * out * 0.5), dirt, 0.5 + Math.random() * 0.3, { size: 1.3 * k ** 0.7, grow: 1.4, alpha: 0.75, drag: 1.1, gravity: -8, shape: SPLASH });
    }
    for (let i = 0, n = Math.round(5 + 5 * k); i < n; i++) {
      const a = (i / n) * 6.283 + Math.random() * 0.4, v = (2.6 + Math.random() * 1.8) * Math.sqrt(k) * 1.3;
      p.set(at.x + Math.cos(a) * 0.4 * k, y + 0.2, at.z + Math.sin(a) * 0.4 * k);
      this.smoke.emit(p, this.tmp.set(Math.cos(a) * v, 0.35 + Math.random() * 0.5, Math.sin(a) * v), c.copy(DUST).offsetHSL(0, 0, (Math.random() - 0.5) * 0.08), 1.2 + Math.random() * 0.9, { size: 0.95 * k, grow: 1.9, alpha: 0.55, drag: 2.2, gravity: 0.12 });
    }
  }

  /** Water struck or thrown: a crown that leaps and falls, torn foam round its foot, and drops. */
  splash(at: THREE.Vector3, s: number) {
    const k = Math.min(s, 3.5), q = Math.sqrt(k), p = new THREE.Vector3();
    for (let i = 0, n = Math.round(4 + 3 * k); i < n; i++) {
      const a = (i / n) * 6.283 + Math.random(), out = i ? (0.8 + Math.random() * 1.2) * q : 0;
      p.set(at.x + Math.cos(a) * 0.28 * k, at.y + 0.3 * q, at.z + Math.sin(a) * 0.28 * k);
      this.smoke.emit(p, this.tmp.set(Math.cos(a) * out, (2.4 + Math.random() * 2.6) * q, Math.sin(a) * out), i % 3 ? FOAM : SEA, 0.55 + Math.random() * 0.3, { size: (i ? 1.1 : 1.7) * k ** 0.8, grow: 0.9, alpha: 0.8, drag: 0.7, gravity: -9, shape: SPLASH });
    }
    for (let i = 0, n = Math.round(6 + 4 * k); i < n; i++) {
      const a = (i / n) * 6.283 + Math.random() * 0.5, v = (2 + Math.random() * 1.6) * q;
      this.smoke.emit(p.set(at.x + Math.cos(a) * 0.3 * k, at.y + 0.12, at.z + Math.sin(a) * 0.3 * k), this.tmp.set(Math.cos(a) * v, 0.5 + Math.random(), Math.sin(a) * v), FOAM, 0.6 + Math.random() * 0.5, { size: 0.45 * k ** 0.8, grow: 1.5, alpha: 0.6, drag: 2.2, gravity: -1.5 });
    }
    this.glow.burst(at, Math.min(70, Math.round(24 * k)), 6.5 * q, DROP, 0.8, { gravity: -10, size: 0.034, drag: 0.3, shape: STREAK });
  }

  /**
   * A full explosion: a ball of fire that boils and blackens, sparks that arc
   * away, earth thrown up if it is near the ground, smoke lit by the fire, and a
   * mark that glows for a while. `s` scales everything.
   */
  explosion(at: THREE.Vector3, s: number, hot: THREE.Color, withSmoke = true) {
    const white = hot.clone().lerp(new THREE.Color('#ffffff'), 0.6);
    const S = Math.pow(s, 0.7); // big blasts grow less than linearly so they don't swallow the view
    const low = at.y - this.groundY(at.x, at.z) < 1.4 * S, p = new THREE.Vector3();
    // a pale blast (lightning, frost, force) is a burst of light and not a ball of fire
    const fiery = hot.getHSL(HSL).l < 0.74;
    if (fiery) {
      // the first instant is a solid ball of light; what comes out of it is burning gas, rolling over itself as it climbs
      this.balls.add(at, hot, 0.95 * S, 0.2 + 0.05 * S, 0.1);
      const many = Math.min(15, Math.round(5 + 5 * s));
      for (let i = 0; i < many; i++) {
        this.tmp.randomDirection().multiplyScalar((i ? 1.5 : 0.2) * S * (0.5 + Math.random() * 0.5)); this.tmp.y = Math.abs(this.tmp.y) * 0.9 + 0.5 * S;
        this.flame.emit(p.copy(at).addScaledVector(this.tmp, 0.22), this.tmp, hot, (0.62 + Math.random() * 0.5) * (0.75 + 0.25 * S), { size: S * (1.9 + Math.random() * 0.9), grow: 0.75, drag: 2.4, gravity: 0.9, alpha: 1, shape: CLOUD });
      }
    }
    this.bursts.ring(p.copy(at).setY(at.y + 0.1), UP, hot, 3.4 * S, 0.42, 0.3 * S, 0.7);
    // sparks that arc and bounce, and embers that hang about after
    this.glow.burst(at, Math.min(150, Math.round(70 * s)), 9 * Math.sqrt(s), hot, 1.0, { gravity: -9, size: 0.075, drag: 0.7, shape: STREAK });
    this.glow.burst(at, Math.min(40, Math.round(16 * s)), 14 * Math.sqrt(s), white, 0.32, { size: 0.06, drag: 1.4, shape: STREAK });
    this.glow.burst(at, Math.min(50, Math.round(18 * s)), 2.4 * Math.sqrt(s), hot, 2.6, { gravity: 0.5, size: 0.04, drag: 1.1 });
    // tongues that break from it
    const n = Math.min(16, Math.round(8 * s));
    for (let i = 0; i < n; i++) {
      this.tmp.randomDirection().multiplyScalar(2.6 * S * (0.4 + Math.random() * 0.6)).setY(Math.abs(this.tmp.y) + 0.6);
      this.flame.emit(p.copy(at).addScaledVector(this.tmp, 0.14), this.tmp, hot, 0.45 + Math.random() * 0.4, { size: 0.85 * Math.min(S, 2), grow: 1.1, drag: 2.5, gravity: 1.8, alpha: 0.95, shape: CLOUD });
    }
    if (withSmoke) {
      const k = Math.min(20, Math.round(7 * s));
      for (let i = 0; i < k; i++) {
        this.tmp.randomDirection().multiplyScalar(1.3 * S * Math.random()).setY(0.9 + Math.random() * 1.7 * Math.sqrt(s));
        const grey = new THREE.Color().setHSL(0.07, 0.12, 0.08 + Math.random() * 0.16);
        this.smoke.emit(p.copy(at).addScaledVector(this.tmp, 0.2), this.tmp, grey, 1.9 + Math.random() * 1.7, { size: 1.25 * Math.min(S, 2.2), grow: 1.7, alpha: 0.85, drag: 1.2, gravity: 0.5 });
      }
    }
    if (low && s >= 0.35) this.gout(at, s);
    this.domes.add(at, hot, 0.3 * S, 2.6 * S, 0.3 + 0.05 * S, 0.17, 0);
    if (s >= 0.8) this.chips.burst(at, Math.min(34, Math.round(12 * s)), 5 + 2.5 * Math.sqrt(s), new THREE.Color('#7d7060'), 0.1 + 0.035 * Math.min(s, 4), 0.9);
    this.flash(at, hot, s);
    if (at.y - this.groundY(at.x, at.z) < 1.2 && s < 4) this.scorch(at, 1.25 * s, hot);
    this.sfx.at(at).boom(s);
  }

  /**
   * The big one: a rising fireball, a mushroom of smoke, burning debris and
   * fires left behind. `r` is the size of the fireball in metres.
   */
  cataclysm(at: THREE.Vector3, r: number, tint: THREE.Color) {
    const hot = tint.clone().lerp(new THREE.Color('#ff8a24'), 0.6); // a fire this size burns orange, whatever lit it
    const white = new THREE.Color('#fff4e0');
    const v = this.tmp;
    this.domes.add(at, white, r * 0.2, r * 1.1, 0.4, 0.5, 0.02);
    this.balls.add(at.clone().setY(at.y + r * 0.35), hot, r * 0.7, 0.5, 0.2, r * 0.8);
    this.domes.add(at, hot, r * 0.3, r * 2.6, 1.1, 0.2, 0.01);
    this.domes.add(at, hot.clone().lerp(white, 0.5), r * 0.5, r * 4.5, 1.6, 0.16);
    this.bursts.ring(at.clone().setY(at.y + 0.3), new THREE.Vector3(0, 1, 0), hot, r * 3.2, 1.0);
    this.bursts.ring(at.clone().setY(at.y + 0.5), new THREE.Vector3(0, 1, 0), white, r * 5, 1.5);
    // the fireball: big rolling flames rising in a column
    for (let i = 0; i < 40; i++) {
      v.randomDirection().multiplyScalar(r * (0.4 + Math.random() * 1.1)).setY(Math.abs(v.y) * 0.8 + 2 + Math.random() * r * 1.4);
      const c = new THREE.Color().setHSL(0.035 + Math.random() * 0.03, 1, 0.5);
      this.flame.emit(at, v, c, 1.2 + Math.random() * 1.2, { size: r * (0.85 + Math.random() * 0.6), grow: 1.2, drag: 1.3, gravity: 2.5, alpha: 0.85, shape: CLOUD });
    }
    // streaking embers thrown far and high
    this.glow.burst(at, 220, r * 5, hot, 2.2, { gravity: -9, size: 0.13, drag: 0.25, shape: STREAK });
    this.glow.burst(at, 120, r * 1.6, hot, 4.5, { gravity: 0.6, size: 0.08, drag: 0.7 });
    this.gout(at, r * 0.6);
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

  private coals = 0;
  /** Fires that belong where they are (braziers, campfires, forges) burn as long as their coals lie where they were laid. Far ones are fewer and larger flames. */
  hearths(dt: number, list: { on: { pos: THREE.Vector3; home: { p: THREE.Vector3 }; gone: boolean }; size: number }[], head: THREE.Vector3) {
    if (!list.length || dt <= 0) return;
    this.coals += dt;
    const from = this.coals, c = this.coalColor;
    if (from < 1 / 24) return;
    this.coals = 0;
    for (const h of list) {
      const p = h.on.pos, d = p.distanceTo(head);
      if (h.on.gone || d > 75 || h.on.home.p.distanceToSquared(p) > 0.04) continue;
      if (d < 26) this.glowAt(this.tmp.copy(p).setY(p.y + 0.6), FIRELIGHT, 0.55 * h.size);
      const near = d < 30, odds = from * (near ? 13 : 5);
      if (Math.random() > odds) continue;
      const s = h.size, w = 0.3 * s;
      this.tmp.set((Math.random() - 0.5) * w, 0.52 * s, (Math.random() - 0.5) * w).add(p);
      c.setHSL(0.045 + Math.random() * 0.022, 1, 0.5);
      this.flame.emit(this.tmp, HEAT.set((Math.random() - 0.5) * 0.15, 0.25 + Math.random() * 0.4, (Math.random() - 0.5) * 0.15), c, 0.7 + Math.random() * 0.5, { size: s * (near ? 1.35 : 1.7) * (0.75 + Math.random() * 0.5), grow: 0.1, drag: 0.6, spin: 0 });
      if (near && Math.random() < 0.35) this.glow.emit(this.tmp, HEAT.set((Math.random() - 0.5) * 0.7, 1.4 + Math.random() * 1.6, (Math.random() - 0.5) * 0.7), c, 1 + Math.random(), { size: 0.028, drag: 0.4, gravity: 0.5 });
    }
  }
  private coalColor = new THREE.Color();

  update(dt: number) {
    clock.value = (clock.value + dt) % 1000;
    this.glow.update(dt);
    this.smoke.update(dt);
    this.flame.update(dt);
    this.flows.update(dt);
    this.segs.update(dt);
    this.bursts.update(dt);
    this.balls.update(dt);
    for (const m of this.scorches) if (m.visible && m.userData.hot.value > 0) m.userData.hot.value = Math.max(0, m.userData.hot.value - dt / 5);
    this.chips.update(dt);
    this.domes.update(dt);
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.life -= dt;
      if (f.life <= 0) { this.fires.splice(i, 1); continue; }
      const k = Math.min(1, f.life / 1.5);
      f.acc += dt * 24 * k;
      while (f.acc >= 1) {
        f.acc -= 1;
        this.tmp.set((Math.random() - 0.5) * f.size, 0.5 * f.size, (Math.random() - 0.5) * f.size).add(f.pos);
        const plain = new THREE.Color().setHSL(0.045 + Math.random() * 0.03, 1, 0.5), c = f.own ? recolor(plain, false) : plain;
        this.flame.emit(this.tmp, new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.7 + Math.random() * 1.1, (Math.random() - 0.5) * 0.4), c, 0.5 + Math.random() * 0.45, { size: 1.7 * f.size * (0.6 + Math.random() * 0.6), grow: -0.35, drag: 0.6, alpha: 0.9 });
        if (Math.random() < 0.3) this.glow.emit(this.tmp, new THREE.Vector3((Math.random() - 0.5) * 1.2, 2 + Math.random() * 2.5, (Math.random() - 0.5) * 1.2), c, 0.8 + Math.random() * 0.8, { size: 0.035, drag: 0.3, gravity: 0.6 });
        if (Math.random() < 0.16) this.smoke.emit(this.tmp.setY(f.pos.y + f.size), new THREE.Vector3((Math.random() - 0.5) * 0.4, 1.6, (Math.random() - 0.5) * 0.4), new THREE.Color('#2c2622'), 2.4, { size: 0.8 * f.size, grow: 2.2, alpha: 0.34, drag: 0.4, gravity: 0.3 });
      }
    }
    this.shine(dt);
  }
}

const HEAT = new THREE.Vector3();
const FIRELIGHT = new THREE.Color('#ff8a30');

/** Red: cracks. Green: patches, so they don't all cool at once. Blue: how black the ground is. */
function scorchTexture(): THREE.Texture {
  const S = 192, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!, M = S / 2;
  // cracks: jagged lines that run out from the middle and fork
  g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineJoin = 'round';
  const crack = (x: number, y: number, a: number, len: number, w: number) => {
    g.beginPath(); g.moveTo(x, y);
    for (let d = 0; d < len; d += 6) {
      a += (Math.random() - 0.5) * 0.9;
      x += Math.cos(a) * 6; y += Math.sin(a) * 6;
      g.lineTo(x, y);
      if (len > 24 && Math.random() < 0.2) { const px = x, py = y; g.lineWidth = w; g.stroke(); crack(px, py, a + (Math.random() < 0.5 ? 0.8 : -0.8), len * 0.4, w * 0.6); g.beginPath(); g.moveTo(px, py); }
    }
    g.lineWidth = w; g.stroke();
  };
  for (let i = 0; i < 11; i++) crack(M, M, (i / 11) * 6.283 + Math.random() * 0.4, M * (0.45 + Math.random() * 0.4), 2.6);
  const lines = g.getImageData(0, 0, S, S).data, noise = noiseTexture().image as unknown as { data: Uint8Array };
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4, n = noise.data[((y % 128) * 128 + (x % 128)) * 4] / 255, m = noise.data[(((y * 2) % 128) * 128 + ((x * 2) % 128)) * 4 + 1] / 255;
    const d = Math.hypot(x - M, y - M) / M + (n - 0.5) * 0.42 + (m - 0.5) * 0.16;
    data[i] = lines[i + 3] * Math.max(0, Math.min(1, (0.95 - d) * 3));
    data[i + 1] = n * 255;
    data[i + 2] = 225 * THREE.MathUtils.smoothstep(0.92 - d, 0, 0.55) * (0.75 + 0.25 * m) * (Math.hypot(x - M, y - M) < M - 2 ? 1 : 0);
    data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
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

/** A lump broken off something: a block with its corners knocked about, so no two faces are square. */
function shard() {
  const g = new THREE.BoxGeometry(1, 1, 1).toNonIndexed(), p = g.attributes.position as THREE.BufferAttribute;
  const knock = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map(Math.sign).join();
    let k = knock.get(key);
    if (!k) knock.set(key, (k = [0, 1, 2].map(() => 0.52 + Math.random() * 0.62)));
    p.setXYZ(i, p.getX(i) * k[0], p.getY(i) * k[1], p.getZ(i) * k[2]);
  }
  g.computeVertexNormals();
  return g;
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
    this.mesh = new THREE.InstancedMesh(shard(), airy(new THREE.MeshLambertMaterial({ color: '#ffffff' }), 'boxes'), n);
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
      uniforms: { uColor: { value: dyed(color).clone() }, uOpacity: { value: opacity }, uFill: { value: fill }, uNoise: { value: noiseTexture() }, uNow: clock },
      vertexShader: /* glsl */ `
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uOpacity; uniform float uFill; uniform sampler2D uNoise; uniform float uNow;
        varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main() {
          float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
          // the skin of it ripples, so it reads as pressure and not as a glass ball
          vec3 w = vP * vP;
          float n = texture2D(uNoise, vP.xy * 0.5 + uNow * 0.11).b * w.z + texture2D(uNoise, vP.zy * 0.5 - uNow * 0.09).b * w.x + texture2D(uNoise, vP.xz * 0.5 + uNow * 0.1).b * w.y;
          float rim = pow(f, 4.5) * 1.25 + pow(f, 1.6) * smoothstep(0.55, 0.95, n) * 0.55;
          gl_FragColor = vec4(uColor * (rim + uFill) * uOpacity, 1.0);
        }`,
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
