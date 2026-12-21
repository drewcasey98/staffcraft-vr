import * as THREE from 'three';

/** The ground: a deformable grid in the middle (craters!), rolling hills beyond, and the grass on top. */

export const PLAY_RADIUS = 46; // how far the player can walk from the village centre
const GRID = 160; // cells per side of the deformable area
const SIZE = 120; // metres per side
const N1 = GRID + 1;
const HALF = SIZE / 2;
const CELL = SIZE / GRID;
const EDGE_GREEN = '#69973f';

export interface Road { ax: number; az: number; bx: number; bz: number; w: number }
export interface Plaza { x: number; z: number; r: number }
export interface Keepout { x: number; z: number; radius: number }

/** Height of the far hills (visual only), zero around the village. */
export function hillHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r < 88) return 0;
  const t = Math.min(1, (r - 88) / 220);
  const n = Math.sin(x * 0.021) * Math.cos(z * 0.017) * 10 + Math.sin(x * 0.007 + z * 0.011) * 16 + Math.sin(x * 0.05 + 2) * Math.sin(z * 0.043) * 4;
  return t * t * (26 + n) * 1.5;
}

function distToSegment(px: number, pz: number, r: Road) {
  const dx = r.bx - r.ax, dz = r.bz - r.az;
  const t = Math.max(0, Math.min(1, ((px - r.ax) * dx + (pz - r.az) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(px - (r.ax + dx * t), pz - (r.az + dz * t));
}

export class Terrain {
  /** Ground heights, row by row along z. Zero until something blows a hole in it. */
  readonly heights = new Float32Array(N1 * N1);
  /** Called whenever the ground changes shape, so physics can rebuild its collider. */
  onChange: (physHeights: Float32Array, cells: number, size: number) => void = () => {};
  private mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private baseColors: Float32Array;
  private grass!: THREE.InstancedMesh;
  private grassX!: Float32Array;
  private grassZ!: Float32Array;
  private grassM!: Float32Array; // original matrices, to regrow on restore
  private grassCount = 0;
  private ripples = [new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0)];
  private nextRipple = 0;
  private uTime = { value: 0 };

  constructor(scene: THREE.Scene, private roads: Road[], private plazas: Plaza[], keepouts: Keepout[], blades: number) {
    // --- the deformable centre
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, GRID, GRID).rotateX(-Math.PI / 2);
    this.pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(N1 * N1 * 3);
    const c = new THREE.Color();
    for (let i = 0; i < N1 * N1; i++) {
      this.groundColor(this.pos.getX(i), this.pos.getZ(i), c);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    this.baseColors = colors.slice();
    this.col = new THREE.BufferAttribute(colors, 3);
    geo.setAttribute('color', this.col);
    const detail = detailTexture();
    detail.repeat.set(SIZE / 4, SIZE / 4);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, map: detail }));
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);

    // --- hills out to the mountains
    const far = new THREE.PlaneGeometry(1800, 1800, 90, 90).rotateX(-Math.PI / 2);
    const fp = far.attributes.position as THREE.BufferAttribute;
    const fc = new Float32Array(fp.count * 3);
    for (let i = 0; i < fp.count; i++) {
      const x = fp.getX(i), z = fp.getZ(i);
      const h = hillHeight(x, z);
      // sink the middle well below the deformable centre so craters never hit it
      fp.setY(i, Math.max(Math.abs(x), Math.abs(z)) < 45 ? -6 : h - 0.08);
      const n = Math.sin(x * 0.03) * Math.cos(z * 0.027) * 0.5 + 0.5;
      c.set(EDGE_GREEN).lerp(new THREE.Color('#4a7436').lerp(new THREE.Color('#3f6a34'), n), THREE.MathUtils.smoothstep(Math.hypot(x, z), 75, 240)).lerp(new THREE.Color('#2f5230'), Math.min(1, h / 50));
      fc.set([c.r, c.g, c.b], i * 3);
    }
    far.setAttribute('color', new THREE.BufferAttribute(fc, 3));
    far.computeVertexNormals();
    const farDetail = detailTexture();
    farDetail.repeat.set(300, 300);
    scene.add(new THREE.Mesh(far, new THREE.MeshLambertMaterial({ vertexColors: true, map: farDetail })));

    this.buildGrass(scene, keepouts, blades);
  }

  /** 0 on open grass, 1 in the middle of a road or plaza. */
  private paving(x: number, z: number) {
    let k = 0;
    for (const r of this.roads) k = Math.max(k, 1 - THREE.MathUtils.smoothstep(distToSegment(x, z, r), r.w * 0.5 - 0.4, r.w * 0.5 + 0.7));
    for (const p of this.plazas) k = Math.max(k, 1 - THREE.MathUtils.smoothstep(Math.hypot(x - p.x, z - p.z), p.r - 0.5, p.r + 0.9));
    return k;
  }

  /** True on roads and plazas (no grass or trees there). */
  isPaved(x: number, z: number) { return this.paving(x, z) > 0.25; }

  private groundColor(x: number, z: number, out: THREE.Color) {
    const n = Math.sin(x * 0.31) * Math.cos(z * 0.27) * 0.5 + 0.5;
    const n2 = Math.sin(x * 1.3 + z * 0.7) * Math.sin(z * 1.1 - x * 0.4) * 0.5 + 0.5;
    out.set('#5d8f3c').lerp(new THREE.Color('#7da848'), n).lerp(new THREE.Color('#4f7f38'), n2 * 0.35);
    let plaza = 0;
    for (const p of this.plazas) plaza = Math.max(plaza, 1 - THREE.MathUtils.smoothstep(Math.hypot(x - p.x, z - p.z), p.r - 0.5, p.r + 0.9));
    const k = this.paving(x, z);
    if (k > 0) out.lerp(new THREE.Color(plaza > 0.5 ? '#9c9589' : '#a78d62').offsetHSL(0, 0, (n2 - 0.5) * 0.07), k * 0.95);
    // blend into the plain green of the far hills at the edge, so no seam shows
    out.lerp(new THREE.Color(EDGE_GREEN), THREE.MathUtils.smoothstep(Math.max(Math.abs(x), Math.abs(z)), 46, 59));
  }

  private buildGrass(scene: THREE.Scene, keepouts: Keepout[], blades: number) {
    const bladeGeo = new THREE.BufferGeometry();
    bladeGeo.setAttribute('position', new THREE.Float32BufferAttribute([-0.035, 0, 0, 0.035, 0, 0, -0.02, 0.19, 0, 0.02, 0.19, 0, 0, 0.36, 0], 3));
    bladeGeo.setAttribute('color', new THREE.Float32BufferAttribute([0.2, 0.36, 0.1, 0.2, 0.36, 0.1, 0.42, 0.62, 0.2, 0.42, 0.62, 0.2, 0.7, 0.86, 0.36], 3));
    bladeGeo.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
    bladeGeo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uTime;
      shader.uniforms.uRipples = { value: this.ripples };
      shader.vertexShader = 'uniform float uTime;\nuniform vec4 uRipples[4];\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 ip = instanceMatrix[3].xyz;
        float w = sin(uTime * 1.7 + ip.x * 0.45 + ip.z * 0.3) + 0.4 * sin(uTime * 3.1 + ip.z * 1.3);
        vec2 bend = vec2(w * 0.06, w * 0.03);
        // shockwaves from spells flatten the grass as they pass
        for (int i = 0; i < 4; i++) {
          vec2 d = ip.xz - uRipples[i].xy;
          float dist = length(d) + 0.001;
          float front = (uTime - uRipples[i].z) * 30.0;
          float k = exp(-pow((dist - front) / 2.5, 2.0)) * uRipples[i].w * clamp(1.5 - front / 60.0, 0.0, 1.0);
          bend += d / dist * k * 0.33;
        }
        // however hard the blast, a blade only lies down flat; it never stretches
        float bl = length(bend);
        if (bl > 0.3) bend *= 0.3 / bl;
        transformed.xz += bend * position.y * 3.0;
        transformed.y -= length(bend) * position.y * 1.2;`);
    };
    this.grass = new THREE.InstancedMesh(bladeGeo, mat, blades);
    this.grassX = new Float32Array(blades);
    this.grassZ = new Float32Array(blades);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    const flowers = ['#ffffff', '#ffe46a', '#ff9ad0', '#9ac8ff', '#ff7a5a'];
    let n = 0;
    for (let tries = 0; n < blades && tries < blades * 5; tries++) {
      const r = Math.sqrt(Math.random()) * 58;
      const a = Math.random() * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (this.paving(x, z) > 0.25) continue;
      if (keepouts.some((k) => Math.hypot(x - k.x, z - k.z) < k.radius)) continue;
      p.set(x, 0, z);
      q.setFromAxisAngle(up, Math.random() * Math.PI);
      const flower = Math.random() < 0.035;
      const k = flower ? 0.9 : 0.7 + Math.random() * 1.0;
      s.set(k * (flower ? 1.6 : 1), k * (0.7 + Math.random() * 0.9), k);
      m.compose(p, q, s);
      this.grass.setMatrixAt(n, m);
      if (flower) c.set(flowers[Math.floor(Math.random() * flowers.length)]).multiplyScalar(1.5);
      else c.setHSL(0.22 + Math.random() * 0.07, 0.5, 0.72 + Math.random() * 0.4);
      this.grass.setColorAt(n, c);
      this.grassX[n] = x; this.grassZ[n] = z;
      n++;
    }
    this.grassCount = n;
    this.grass.count = n;
    this.grassM = (this.grass.instanceMatrix.array as Float32Array).slice();
    this.grass.frustumCulled = false;
    scene.add(this.grass);
  }

  /** Thin the grass out (used when the frame rate needs help). */
  setGrassDensity(fraction: number) { this.grass.count = Math.floor(this.grassCount * fraction); }

  /** Ground height under a point. */
  height(x: number, z: number): number {
    const fx = (x + HALF) / CELL, fz = (z + HALF) / CELL;
    if (fx < 0 || fz < 0 || fx >= GRID || fz >= GRID) return 0;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const h = this.heights;
    const a = h[iz * N1 + ix], b = h[iz * N1 + ix + 1], c = h[(iz + 1) * N1 + ix], d = h[(iz + 1) * N1 + ix + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  }

  /** Sends a shockwave through the grass. */
  ripple(center: THREE.Vector3, strength: number) {
    this.ripples[this.nextRipple].set(center.x, center.z, this.uTime.value, strength);
    this.nextRipple = (this.nextRipple + 1) % this.ripples.length;
  }

  private removeGrass(x: number, z: number, radius: number) {
    const arr = this.grass.instanceMatrix.array as Float32Array;
    const r2 = radius * radius;
    let dirty = false;
    for (let i = 0; i < this.grassCount; i++) {
      const dx = this.grassX[i] - x, dz = this.grassZ[i] - z;
      if (dx * dx + dz * dz > r2 || arr[i * 16] === 0) continue;
      arr.fill(0, i * 16, i * 16 + 15);
      dirty = true;
    }
    if (dirty) this.grass.instanceMatrix.needsUpdate = true;
  }

  /** Scorches the ground and burns the grass away. */
  burn(center: THREE.Vector3, radius: number, strength = 1) {
    const arr = this.col.array as Float32Array;
    this.forEachVertex(center.x, center.z, radius, (i, d) => {
      const k = Math.min(1, (1 - d / radius) * 1.6) * strength;
      const j = i * 3;
      arr[j] += (0.07 - arr[j]) * k; arr[j + 1] += (0.055 - arr[j + 1]) * k; arr[j + 2] += (0.04 - arr[j + 2]) * k;
    });
    this.col.needsUpdate = true;
    this.removeGrass(center.x, center.z, radius * 0.8);
  }

  /** Blasts a crater: a bowl with a raised rim. */
  crater(center: THREE.Vector3, radius: number, depth: number) {
    this.forEachVertex(center.x, center.z, radius * 1.5, (i, d) => {
      const t = d / radius;
      const bowl = t < 1 ? -depth * Math.pow(1 - t * t, 1.4) : 0;
      const rim = depth * 0.3 * Math.exp(-Math.pow((t - 1.02) / 0.16, 2));
      this.heights[i] = Math.max(-3, this.heights[i] + bowl + rim + (Math.random() - 0.5) * 0.05 * depth * Math.max(0, 1.3 - t));
      this.pos.setY(i, this.heights[i]);
    });
    this.pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    this.burn(center, radius * 1.45, 1);
    this.removeGrass(center.x, center.z, radius * 1.3);
    this.pushToPhysics();
  }

  private forEachVertex(x: number, z: number, radius: number, cb: (index: number, dist: number) => void) {
    const ix0 = Math.max(0, Math.floor((x - radius + HALF) / CELL)), ix1 = Math.min(GRID, Math.ceil((x + radius + HALF) / CELL));
    const iz0 = Math.max(0, Math.floor((z - radius + HALF) / CELL)), iz1 = Math.min(GRID, Math.ceil((z + radius + HALF) / CELL));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const d = Math.hypot(ix * CELL - HALF - x, iz * CELL - HALF - z);
      if (d <= radius) cb(iz * N1 + ix, d);
    }
  }

  /** Hands the height grid to physics in the layout Rapier wants (column by column). */
  pushToPhysics() {
    const out = new Float32Array(N1 * N1);
    for (let iz = 0; iz < N1; iz++) for (let ix = 0; ix < N1; ix++) out[ix * N1 + iz] = this.heights[iz * N1 + ix];
    this.onChange(out, GRID, SIZE);
  }

  restore() {
    let changed = false;
    for (let i = 0; i < this.heights.length; i++) if (this.heights[i] !== 0) { this.heights[i] = 0; this.pos.setY(i, 0); changed = true; }
    if (changed) { this.pos.needsUpdate = true; this.mesh.geometry.computeVertexNormals(); this.pushToPhysics(); }
    (this.col.array as Float32Array).set(this.baseColors);
    this.col.needsUpdate = true;
    (this.grass.instanceMatrix.array as Float32Array).set(this.grassM);
    this.grass.instanceMatrix.needsUpdate = true;
  }

  update(time: number) { this.uTime.value = time; }
}

/** A soft mottled texture that breaks up flat ground colour. */
function detailTexture(): THREE.Texture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#c8c8c8';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) {
    const v = Math.random();
    g.fillStyle = v < 0.5 ? `rgba(255,255,255,${Math.random() * 0.22})` : `rgba(0,0,0,${Math.random() * 0.2})`;
    const s = 1 + Math.random() * 4;
    g.fillRect(Math.random() * S, Math.random() * S, s, s * (0.5 + Math.random()));
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
