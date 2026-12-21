import * as THREE from 'three';

/** Everything in the meadow that doesn't move by physics: sky, light, ground, grass, trees, clouds. */

export const PLAY_RADIUS = 30; // flat, walkable area; hills rise beyond it

/** Ground height of the visual terrain. Flat inside PLAY_RADIUS, rolling hills outside. */
export function terrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r < PLAY_RADIUS) return 0;
  const t = Math.min(1, (r - PLAY_RADIUS) / 40);
  const hills = Math.sin(x * 0.09) * Math.cos(z * 0.07) * 3 + Math.sin(x * 0.031 + z * 0.043) * 5 + 4;
  return t * t * hills * 2.2;
}

export interface WorldTreeSpot { x: number; z: number; trunkRadius: number; height: number }

export interface World {
  update(time: number): void;
  trees: WorldTreeSpot[];
}

/** Rectangles (in world XZ) where grass and trees should not grow, e.g. cottage floors. */
export interface Keepout { x: number; z: number; radius: number }

export function buildWorld(scene: THREE.Scene, keepouts: Keepout[]): World {
  const horizon = new THREE.Color('#cfe3ee');
  scene.background = horizon;
  scene.fog = new THREE.Fog(horizon, 35, 170);

  // --- Sky dome with a soft gradient and a sun disc
  const sunDir = new THREE.Vector3(-0.45, 0.55, -0.7).normalize();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color('#4f8fd6') },
      mid: { value: new THREE.Color('#9cc7ea') },
      bottom: { value: horizon },
      sunDir: { value: sunDir },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 mid; uniform vec3 bottom; uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.6, h)) : bottom;
        c = mix(bottom, c, smoothstep(-0.02, 0.12, h));
        float s = max(dot(normalize(vDir), sunDir), 0.0);
        c += vec3(1.0, 0.85, 0.6) * (pow(s, 900.0) * 2.0 + pow(s, 12.0) * 0.25);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  scene.add(sky);

  // --- Lights (no real-time shadows: they are expensive on a standalone headset)
  scene.add(new THREE.HemisphereLight('#dcefff', '#5d7a3a', 1.6));
  const sun = new THREE.DirectionalLight('#fff1d6', 2.2);
  sun.position.copy(sunDir).multiplyScalar(50);
  scene.add(sun);

  // --- Ground with vertex colours
  const groundGeo = new THREE.PlaneGeometry(260, 260, 130, 130);
  groundGeo.rotateX(-Math.PI / 2);
  const pos = groundGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const grassA = new THREE.Color('#5f8f3a');
  const grassB = new THREE.Color('#7fa84a');
  const dirt = new THREE.Color('#9a8456');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z));
    const n = Math.sin(x * 0.35) * Math.cos(z * 0.29) * 0.5 + 0.5;
    c.copy(grassA).lerp(grassB, n);
    // a worn dirt path from the start point toward the cottages
    const pathD = Math.abs(x - Math.sin(z * 0.25) * 0.8);
    if (z < 1 && z > -10 && pathD < 0.7) c.lerp(dirt, 0.75 - pathD * 0.6);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  groundGeo.computeVertexNormals();
  const ground = new THREE.Mesh(groundGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.name = 'ground';
  scene.add(ground);

  const blocked = (x: number, z: number, pad: number) =>
    keepouts.some((k) => Math.hypot(x - k.x, z - k.z) < k.radius + pad);

  // --- Grass: instanced blades that sway in the wind
  const bladeGeo = new THREE.BufferGeometry();
  bladeGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.03, 0, 0, 0.03, 0, 0, -0.018, 0.17, 0, 0.018, 0.17, 0, 0, 0.32, 0], 3),
  );
  bladeGeo.setAttribute(
    'color',
    new THREE.Float32BufferAttribute([0.22, 0.4, 0.12, 0.22, 0.4, 0.12, 0.42, 0.62, 0.22, 0.42, 0.62, 0.22, 0.62, 0.8, 0.35], 3),
  );
  bladeGeo.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  bladeGeo.computeVertexNormals();
  const windTime = { value: 0 };
  const grassMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windTime;
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vec3 ip = instanceMatrix[3].xyz;
       float w = sin(uTime * 1.7 + ip.x * 0.45 + ip.z * 0.3) + 0.4 * sin(uTime * 3.1 + ip.z * 1.3);
       transformed.x += w * 0.06 * position.y * 3.0;
       transformed.z += w * 0.03 * position.y * 3.0;`,
    );
  };
  // fewer blades means steadier frame rate on the Quest 3S; tune here if needed
  const BLADES = 14000;
  const grass = new THREE.InstancedMesh(bladeGeo, grassMat, BLADES);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let placed = 0;
  for (let tries = 0; placed < BLADES && tries < BLADES * 4; tries++) {
    const r = 1.5 + Math.sqrt(Math.random()) * 34;
    const a = Math.random() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (blocked(x, z, 0.3)) continue;
    p.set(x, terrainHeight(x, z), z);
    q.setFromAxisAngle(up, Math.random() * Math.PI);
    const k = 0.6 + Math.random() * 0.9;
    s.set(k, k * (0.7 + Math.random() * 0.8), k);
    m.compose(p, q, s);
    grass.setMatrixAt(placed, m);
    grass.setColorAt(placed, c.setHSL(0.24 + Math.random() * 0.05, 0.5, 0.75 + Math.random() * 0.35));
    placed++;
  }
  grass.count = placed;
  grass.frustumCulled = false;
  scene.add(grass);

  // --- Trees: simple low-poly trunk + layered foliage
  const trees: WorldTreeSpot[] = [];
  const trunkMat = new THREE.MeshLambertMaterial({ color: '#6b4a2f' });
  const leafMat = new THREE.MeshLambertMaterial({ color: '#4e7a32', flatShading: true });
  const leafMat2 = new THREE.MeshLambertMaterial({ color: '#628f3c', flatShading: true });
  for (let tries = 0; trees.length < 26 && tries < 400; tries++) {
    const r = 11 + Math.random() * 45;
    const a = Math.random() * Math.PI * 2;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (blocked(x, z, 2.5)) continue;
    if (trees.some((t) => Math.hypot(t.x - x, t.z - z) < 4)) continue;
    if (Math.abs(x) < 2 && z < 2 && z > -12) continue; // keep the path clear
    const h = 3 + Math.random() * 2.5;
    const y = terrainHeight(x, z);
    const tree = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, h * 0.55, 7), trunkMat);
    trunk.position.y = h * 0.275;
    tree.add(trunk);
    for (let i = 0; i < 3; i++) {
      const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(h * (0.36 - i * 0.07), 0), i % 2 ? leafMat2 : leafMat);
      blob.position.set((Math.random() - 0.5) * 0.4, h * (0.6 + i * 0.17), (Math.random() - 0.5) * 0.4);
      blob.rotation.set(Math.random(), Math.random(), Math.random());
      tree.add(blob);
    }
    tree.position.set(x, y, z);
    scene.add(tree);
    trees.push({ x, z, trunkRadius: 0.2, height: h });
  }

  // --- Clouds drifting overhead
  const cloudMat = new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#c8d8e8', flatShading: true, fog: false });
  const clouds: THREE.Group[] = [];
  for (let i = 0; i < 9; i++) {
    const cloud = new THREE.Group();
    const n = 3 + Math.floor(Math.random() * 3);
    for (let j = 0; j < n; j++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(3 + Math.random() * 3, 1), cloudMat);
      puff.position.set(j * 4 - n * 2, Math.random() * 1.5, (Math.random() - 0.5) * 3);
      puff.scale.y = 0.55;
      cloud.add(puff);
    }
    const a = Math.random() * Math.PI * 2;
    const r = 50 + Math.random() * 90;
    cloud.position.set(Math.cos(a) * r, 45 + Math.random() * 20, Math.sin(a) * r);
    scene.add(cloud);
    clouds.push(cloud);
  }

  return {
    trees,
    update(time: number) {
      windTime.value = time;
      for (const cl of clouds) {
        cl.position.x += 0.01;
        if (cl.position.x > 160) cl.position.x = -160;
      }
    },
  };
}
