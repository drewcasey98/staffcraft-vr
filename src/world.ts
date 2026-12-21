import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Sliceable, Wedge } from './slice';
import { hillHeight, type Keepout } from './terrain';

/** Sky, light, mountains, clouds and trees: everything in the scene that isn't the ground or the village. */

export interface Tree { x: number; z: number; scale: number; rot: number; species: number; alive: boolean; index: number; height: number }

const SUN_DIR = new THREE.Vector3(-0.58, 0.5, 0.62).normalize();
const FOG = new THREE.Color('#f0cfa4');

function rand(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
}

function paint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, jitter = 0) {
  const c = new THREE.Color(color);
  const n = geo.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = 1 + (Math.random() - 0.5) * jitter;
    arr.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo.index ? geo.toNonIndexed() : geo;
}

function oakGeometry() {
  const parts = [paint(new THREE.CylinderGeometry(0.16, 0.26, 2.2, 7).translate(0, 1.1, 0), '#6a4a30', 0.15)];
  const blobs: [number, number, number, number][] = [[0, 3.0, 0, 1.5], [0.9, 2.6, 0.3, 1.05], [-0.8, 2.7, -0.4, 1.1], [0.1, 3.9, -0.2, 1.0], [-0.2, 2.6, 0.9, 0.9]];
  for (const [x, y, z, r] of blobs) parts.push(paint(new THREE.IcosahedronGeometry(r, 1).translate(x, y, z), Math.random() < 0.5 ? '#4f8236' : '#5f9440', 0.25));
  return mergeGeometries(parts)!;
}

function pineGeometry() {
  const parts = [paint(new THREE.CylinderGeometry(0.12, 0.2, 1.6, 6).translate(0, 0.8, 0), '#5a3d28', 0.15)];
  for (let i = 0; i < 4; i++) parts.push(paint(new THREE.ConeGeometry(1.5 - i * 0.3, 1.9, 8).translate(0, 1.9 + i * 1.15, 0), i % 2 ? '#2f6238' : '#3a7040', 0.2));
  return mergeGeometries(parts)!;
}

function mountainGeometry(seed: number, baseR: number, height: number) {
  const r = rand(seed);
  const seg = 14, rows = 9;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const forest = new THREE.Color('#3f5f3a'), rock = new THREE.Color('#857a70'), dark = new THREE.Color('#5d554e'), snow = new THREE.Color('#f6f8fc');
  const c = new THREE.Color();
  const lean = [(r() - 0.5) * baseR * 0.5, (r() - 0.5) * baseR * 0.5];
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const rad = j === rows ? 0 : baseR * Math.pow(1 - t, 0.85) * (0.72 + r() * 0.5);
      const y = height * Math.pow(t, 1.1) * (j === rows ? 1 : 0.9 + r() * 0.2) - 6;
      pos.push(Math.cos(a) * rad + lean[0] * t, y, Math.sin(a) * rad + lean[1] * t);
      const snowLine = 0.56 + (r() - 0.5) * 0.16;
      if (t > snowLine) c.copy(snow).lerp(rock, r() * 0.12);
      else if (t < 0.22 + r() * 0.1) c.copy(forest).lerp(dark, r() * 0.3);
      else c.copy(rock).lerp(dark, r() * 0.6);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) {
    const a = j * seg + i, b = j * seg + ((i + 1) % seg), d = a + seg, e = b + seg;
    idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function cloudGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const n = 5 + Math.floor(Math.random() * 3);
  for (let j = 0; j < n; j++) {
    const s = 9 + Math.random() * 9;
    parts.push(new THREE.IcosahedronGeometry(s, 1).scale(1, 0.5, 0.8).translate(j * 11 - n * 5.5, Math.random() * 4, (Math.random() - 0.5) * 9));
  }
  return mergeGeometries(parts)!;
}

export class World {
  readonly sun: THREE.DirectionalLight;
  readonly trees: Tree[] = [];
  private hemi: THREE.HemisphereLight;
  private skyU: { mood: { value: number }; moodColor: { value: THREE.Color } };
  private mountains: Sliceable[] = [];
  private clouds: { s: Sliceable; speed: number }[] = [];
  private treeMeshes: THREE.InstancedMesh[] = [];
  private treeGeos: THREE.BufferGeometry[];
  private treeMat: THREE.MeshLambertMaterial;
  private cutTrees: { tree: Tree; s: Sliceable }[] = [];
  private falling: { mesh: THREE.Mesh; axis: THREE.Vector3; t: number; base: THREE.Quaternion }[] = [];
  private bushes!: THREE.InstancedMesh;
  private bushPos: THREE.Vector3[] = [];
  private bushM!: Float32Array;
  private moodTarget = 0;
  private mood = 0;
  private moodColor = new THREE.Color('#000');
  private moodLight = 1;
  private m = new THREE.Matrix4();

  constructor(private scene: THREE.Scene, keepouts: Keepout[], isPaved: (x: number, z: number) => boolean) {
    scene.background = FOG.clone();
    scene.fog = new THREE.Fog(FOG.clone(), 70, 950);

    // --- Sky: a late-afternoon gradient with a warm horizon and a soft sun
    this.skyU = { mood: { value: 0 }, moodColor: { value: new THREE.Color('#000') } };
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color('#2c5fb6') }, mid: { value: new THREE.Color('#84b4ea') }, bottom: { value: FOG.clone() },
        sunDir: { value: SUN_DIR }, ...this.skyU,
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 moodColor; uniform float mood;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 c = mix(mid, top, smoothstep(0.05, 0.75, h));
          c = mix(bottom, c, smoothstep(-0.02, 0.28, h));
          float s = max(dot(d, sunDir), 0.0);
          c += vec3(1.0, 0.7, 0.38) * (pow(s, 4.0) * 0.34 + pow(s, 60.0) * 0.55);
          c += vec3(1.0, 0.62, 0.42) * 0.16 * (1.0 - smoothstep(0.0, 0.3, abs(h)));
          c += vec3(1.0, 0.95, 0.85) * smoothstep(0.9993, 0.9996, s) * 3.0;
          c = mix(c, moodColor * (0.55 + 0.6 * smoothstep(-0.1, 0.6, h)), mood);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 32, 16), skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    scene.add(sky);

    // --- Light: a warm low sun with real shadows, cool fill from the sky
    this.hemi = new THREE.HemisphereLight('#bcd4ff', '#86704c', 1.2);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffdcaa', 3.3);
    this.sun.position.copy(SUN_DIR).multiplyScalar(120);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.near = 20; sc.far = 260;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    scene.add(this.sun, this.sun.target);

    // --- Mountains ring the valley. Each one can be cut in two.
    const mountainMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const r = rand(42);
    const count = 10;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (r() - 0.5) * 0.3;
      const dist = 330 + r() * 130;
      const baseR = 120 + r() * 90;
      // the tallest peaks sit straight ahead of where the player starts
      const front = Math.max(0, -Math.sin(ang));
      const height = 120 + r() * 80 + front * 110;
      const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
      this.m.makeTranslation(x, hillHeight(x, z) * 0.4, z);
      this.mountains.push(new Sliceable(scene, mountainGeometry(100 + i, baseR, height), mountainMat, this.m.clone(), '#4a433d', 'slide', { glow: true }));
    }

    // --- Clouds
    const cloudMat = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#c9b4a8', flatShading: true, fog: false });
    for (let i = 0; i < 11; i++) {
      const a = Math.random() * Math.PI * 2, d = 120 + Math.random() * 500;
      this.m.makeTranslation(Math.cos(a) * d, 130 + Math.random() * 90, Math.sin(a) * d);
      this.clouds.push({ s: new Sliceable(scene, cloudGeometry(), cloudMat, this.m.clone(), '#fff4e8', 'drift', { fog: false }), speed: 1 + Math.random() * 1.5 });
    }

    // --- Trees: instanced while they stand, swapped for a real mesh when cut or knocked over
    this.treeGeos = [oakGeometry(), pineGeometry()];
    this.treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const spots: Tree[] = [];
    for (let tries = 0; spots.length < 110 && tries < 4000; tries++) {
      // sparse inside the village, a thick ring of forest around it
      const inner = Math.random() < 0.3;
      const rad = inner ? 10 + Math.random() * 40 : 50 + Math.pow(Math.random(), 0.7) * 75;
      const a = Math.random() * Math.PI * 2;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (isPaved(x, z) || keepouts.some((k) => Math.hypot(x - k.x, z - k.z) < k.radius + 2.2)) continue;
      if (spots.some((t) => Math.hypot(t.x - x, t.z - z) < 3.4)) continue;
      const species = rad > 58 && Math.random() < 0.65 ? 1 : 0;
      const scale = 1 + Math.random() * 0.8 + (species ? 0.3 : 0);
      spots.push({ x, z, scale, rot: Math.random() * 6.28, species, alive: true, index: 0, height: (species ? 6.6 : 4.9) * scale });
    }
    for (let sp = 0; sp < 2; sp++) {
      const list = spots.filter((t) => t.species === sp);
      const mesh = new THREE.InstancedMesh(this.treeGeos[sp], this.treeMat, list.length);
      list.forEach((t, i) => { t.index = i; mesh.setMatrixAt(i, this.treeMatrix(t)); });
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.treeMeshes.push(mesh);
    }
    this.trees.push(...spots);

    // --- Bushes and boulders for ground clutter
    const bushGeo = paint(new THREE.IcosahedronGeometry(0.55, 1).scale(1, 0.75, 1), '#ffffff', 0.25);
    this.bushes = new THREE.InstancedMesh(bushGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 150);
    const c = new THREE.Color();
    for (let i = 0, tries = 0; i < 150 && tries < 3000; tries++) {
      const rad = 6 + Math.random() * 70, a = Math.random() * 6.28;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      if (isPaved(x, z) || keepouts.some((k) => Math.hypot(x - k.x, z - k.z) < k.radius + 0.6)) continue;
      const rock = Math.random() < 0.3;
      const s = 0.6 + Math.random() * 1.1;
      this.m.compose(new THREE.Vector3(x, s * 0.25, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random(), Math.random() * 6, Math.random())), new THREE.Vector3(s, s * (rock ? 0.8 : 1), s));
      this.bushes.setMatrixAt(i, this.m);
      this.bushes.setColorAt(i, rock ? c.setHSL(0.09, 0.06, 0.45 + Math.random() * 0.15) : c.setHSL(0.27 + Math.random() * 0.07, 0.55, 0.2 + Math.random() * 0.1));
      this.bushPos.push(new THREE.Vector3(x, 0, z));
      i++;
    }
    this.bushes.count = this.bushPos.length;
    this.bushes.castShadow = true;
    this.bushes.frustumCulled = false;
    this.bushM = (this.bushes.instanceMatrix.array as Float32Array).slice();
    scene.add(this.bushes);
  }

  private treeMatrix(t: Tree) {
    return this.m.compose(new THREE.Vector3(t.x, 0, t.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.rot), new THREE.Vector3(t.scale, t.scale, t.scale)).clone();
  }

  private hideTree(t: Tree) {
    t.alive = false;
    const mesh = this.treeMeshes[t.species];
    mesh.setMatrixAt(t.index, this.m.makeScale(0, 0, 0));
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** Tint the whole sky and dim the sun (a meteor coming in, time stopping...). Pass 0 to clear. */
  setMood(color: THREE.ColorRepresentation, amount: number, light = 1) {
    if (amount > 0) this.moodColor.set(color);
    this.moodTarget = amount;
    this.moodLight = amount > 0 ? light : 1;
  }

  /** Cleave through the scenery. Returns what was hit, for effects. */
  cut(wedge: Wedge): { mountains: number; trees: THREE.Vector3[]; clouds: number } {
    const out = { mountains: 0, trees: [] as THREE.Vector3[], clouds: 0 };
    const slide = wedge.slideDir();
    const hits = (s: Sliceable) => Math.abs(wedge.plane.distanceToPoint(s.center)) < s.radius * 0.8 && wedge.contains(s.center, s.radius * 0.5);
    for (const mtn of this.mountains) {
      if (!hits(mtn)) continue;
      // a steep cut slides further; a level one just shears a little
      if (mtn.cut(wedge.plane, slide, mtn.radius * (0.2 + 0.25 * Math.abs(slide.y)))) out.mountains++;
    }
    for (const cl of this.clouds) {
      if (hits(cl.s) && cl.s.cut(wedge.plane, new THREE.Vector3(slide.x, 0, slide.z).addScaledVector(wedge.normal, 0.6).normalize(), 1e6)) out.clouds++;
    }
    const p = new THREE.Vector3();
    for (const t of this.trees) {
      if (!t.alive) continue;
      p.set(t.x, 0, t.z);
      const d = wedge.plane.distanceToPoint(p); // plane height relative to the tree's base
      if (d > -0.2 || d < -t.height * 0.9) continue; // the cut passes above the roots and below the top
      if (!wedge.contains(p.setY(-d), 1)) continue;
      this.hideTree(t);
      const s = new Sliceable(this.scene, this.treeGeos[t.species], this.treeMat, this.treeMatrix(t), '#d8b27a', 'fall', { shadow: true });
      s.cut(wedge.plane, slide.y < -0.15 ? slide : new THREE.Vector3(slide.x, -0.2, slide.z).normalize(), 0.7 * t.scale);
      this.cutTrees.push({ tree: t, s });
      out.trees.push(new THREE.Vector3(t.x, -d, t.z));
    }
    return out;
  }

  /** An explosion: trees inside the radius are thrown down, bushes vanish. Returns the trees hit. */
  blast(center: THREE.Vector3, radius: number): Tree[] {
    const hit: Tree[] = [];
    for (const t of this.trees) {
      if (!t.alive) continue;
      const dx = t.x - center.x, dz = t.z - center.z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      this.hideTree(t);
      const mesh = new THREE.Mesh(this.treeGeos[t.species], this.treeMat);
      this.treeMatrix(t).decompose(mesh.position, mesh.quaternion, mesh.scale);
      mesh.castShadow = true;
      this.scene.add(mesh);
      // fall away from the blast
      const axis = new THREE.Vector3(dz, 0, -dx).normalize();
      if (d < 0.01) axis.set(1, 0, 0);
      this.falling.push({ mesh, axis, t: 0, base: mesh.quaternion.clone() });
      hit.push(t);
    }
    const arr = this.bushes.instanceMatrix.array as Float32Array;
    let dirty = false;
    this.bushPos.forEach((b, i) => {
      if (arr[i * 16] !== 0 && b.distanceTo(center) < radius * 0.8) { arr.fill(0, i * 16, i * 16 + 15); dirty = true; }
    });
    if (dirty) this.bushes.instanceMatrix.needsUpdate = true;
    return hit;
  }

  restore() {
    for (const m of this.mountains) if (m.isCut) m.reset();
    for (const c of this.clouds) if (c.s.isCut) c.s.reset();
    for (const ct of this.cutTrees) ct.s.dispose();
    for (const f of this.falling) this.scene.remove(f.mesh);
    this.cutTrees.length = this.falling.length = 0;
    for (const t of this.trees) {
      if (t.alive) continue;
      t.alive = true;
      this.treeMeshes[t.species].setMatrixAt(t.index, this.treeMatrix(t));
      this.treeMeshes[t.species].instanceMatrix.needsUpdate = true;
    }
    (this.bushes.instanceMatrix.array as Float32Array).set(this.bushM);
    this.bushes.instanceMatrix.needsUpdate = true;
  }

  /**
   * Keeps the shadows centred on the player (in coarse steps, so they don't shimmer).
   * Returns true when the shadow map needs redrawing.
   */
  follow(x: number, z: number): boolean {
    const tx = Math.round(x / 6) * 6, tz = Math.round(z / 6) * 6;
    const t = this.sun.target.position;
    if (t.x === tx && t.z === tz) return false;
    t.set(tx, 0, tz);
    this.sun.position.copy(SUN_DIR).multiplyScalar(120).add(t);
    this.sun.target.updateMatrixWorld();
    return true;
  }

  /** True while trees are toppling or scenery is sliding (the shadows need to keep up). */
  get animating() { return this.falling.length > 0 || this.cutTrees.some((c) => c.s.moving) || this.rumbling; }

  /** True while something big is sliding (for a rumble). */
  get rumbling() { return this.mountains.some((m) => m.moving); }

  update(dt: number) {
    // mood eases in and out
    this.mood += (this.moodTarget - this.mood) * Math.min(1, dt * 3.5);
    this.skyU.mood.value = this.mood;
    this.skyU.moodColor.value.copy(this.moodColor);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(FOG).lerp(this.moodColor, this.mood * 0.85);
    const dim = 1 + (this.moodLight - 1) * this.mood;
    this.sun.intensity = 3.1 * dim;
    this.hemi.intensity = 1.25 * (0.4 + 0.6 * dim);

    for (const m of this.mountains) m.update(dt);
    for (const c of this.clouds) {
      c.s.translate(c.speed * dt, 0, 0);
      if (c.s.center.x > 650) c.s.translate(-1300, 0, 0);
      c.s.update(dt);
    }
    for (const ct of this.cutTrees) ct.s.update(dt);
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      f.t += dt;
      // topple over (accelerating), lie there, then sink away
      const ang = Math.min(1.5, 1.6 * f.t * f.t + 0.3 * f.t);
      f.mesh.quaternion.copy(f.base).premultiply(new THREE.Quaternion().setFromAxisAngle(f.axis, ang));
      if (f.t > 5) f.mesh.position.y -= dt * 0.6;
      if (f.t > 8) { this.scene.remove(f.mesh); this.falling.splice(i, 1); }
    }
  }
}
