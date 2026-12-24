import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Stage } from './stage';
import type { Enemy, EnemyKind, Horde } from './enemies';
import type { Mount } from './mount';
import type { Locomotion } from './locomotion';
import { TILE, sculptMaterial } from './atlas';
import { Cast, type Look } from './cast';
import { shapeGeometry, shapeBox } from './shapes';
import { FLAME } from './effects';

/**
 * Under the chapel: a stair hall, a long gallery with the dead in its walls, a
 * chasm with a broken bridge, and at the end of it the place where the Storm
 * Dragon sleeps, once it has been beaten and has nobody left to be angry with.
 *
 * It is dark. What light there is comes from fire you bring: the bowls that
 * stand about light when fire touches them, stay lit, and open the doors.
 *
 * The halls stand far outside the land, above nothing, and are only there while
 * the player is in them. Forward is -z; everything here is measured from the
 * foot of the stairs.
 */
const X = 0, Y = 16, Z = -240;
type V3 = [number, number, number];
const GALLERY = -12, GALLERY_END = -38, CHASM = -39, BRINK = -43.6, FAR = -58.6, LAIR = -86, PIT = 15;
const FIRE = new THREE.Color('#ff7a22'), GLOW = new THREE.Color('#ffae6c'), EMBER = new THREE.Color('#ffb060'), TEAL = new THREE.Color('#38d8d0'), VIOLET = new THREE.Color('#8a6cff'), PALE = new THREE.Color('#a8c4ff'), GOLD = new THREE.Color('#ffd98a');
const LAMPS = 24;

interface Bowl { at: THREE.Vector3; lit: number; on: boolean; room: number; puff: number }
interface Gate { mesh: THREE.InstancedMesh; wall: RAPIER.Collider; z: number; k: number; open: boolean }
/** Who gets up when the first, second, third and last bowl of the gallery is lit. */
const WAKES: EnemyKind[][] = [['golem', 'golem'], ['golem', 'guard', 'archer'], ['golem', 'guard', 'golem', 'archer'], ['brute', 'golem', 'guard']];

export class Crypt {
  /** Is the player down here? */
  on = false;
  /** They have come all the way through. */
  through = false;
  onNote: (title: string, sub: string, color: string, seconds?: number) => void = () => {};
  /** They went back up the stairs. */
  onUp: () => void = () => {};
  /** They walked in at the door beside the chapel. */
  onDown: () => void = () => {};
  /** They have reached the lair. */
  onThrough: () => void = () => {};
  /** The land above goes, or comes back. */
  onAlone: (on: boolean) => void = () => {};
  private group = new THREE.Group();
  private rooms: THREE.Object3D[] = [];
  private built = false;
  private t = 0;
  private bowls: Bowl[] = [];
  private gates: Gate[] = [];
  private lamps = { at: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, 0, 0, 1)) }, color: { value: Array.from({ length: LAMPS }, () => new THREE.Color(0, 0, 0)) } };
  private pool!: THREE.ShaderMaterial;
  private shaft!: THREE.Mesh;
  private solids: RAPIER.Collider[] = [];
  private guards: Enemy[] = [];
  private woken = 0;
  private flyers = false;
  private fallen = 0;
  private lifting = false;
  private near = 0;
  private told = new Set<string>();
  private porch: THREE.Group;
  private porchWall: RAPIER.Collider[] = [];
  private porchHeat: THREE.MeshBasicMaterial;
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(private stage: Stage, private horde: Horde, private mount: Mount, private legs: Locomotion, private atlas: THREE.DataArrayTexture) {
    this.group.position.set(X, Y, Z);
    this.group.visible = false;
    stage.scene.add(this.group);
    this.porch = new THREE.Group();
    this.porchHeat = new THREE.MeshBasicMaterial({ color: '#ff9a4a', transparent: true, opacity: 0.8, fog: false, depthWrite: false, blending: THREE.AdditiveBlending });
    this.door();
  }

  /** From the crypt's own measure to the world's. */
  world(p: V3, to = new THREE.Vector3()) { return to.set(p[0] + X, p[1] + Y, p[2] + Z); }
  get start() { return { x: X, z: Z - 1.2, yaw: 0 }; }
  /** Where the dragon sleeps. */
  get bed() { return this.world([0, 0, LAIR - 0.5]); }
  /** What to say about how far they have come. */
  /** Just outside the door, where the light stands that shows the way. */
  get mat() { const s = this.step ?? { x: 0, z: 9, y: 0, yaw: 0 }, x = s.x + Math.sin(s.yaw) * 1.9, z = s.z + Math.cos(s.yaw) * 1.9; return new THREE.Vector3(x, this.stage.terrain.height(x, z), z); }
  get status() {
    const at = this.stage.feet.z - Z, first = this.bowls.filter((b) => b.room === 0), second = this.bowls.filter((b) => b.room === 1), n = (l: Bowl[]) => l.filter((b) => b.on).length;
    if (!this.gates[0]?.open) return `Fire bowls lit   ${n(first)} of ${first.length}`;
    if (!this.gates[1]?.open) return n(second) === second.length ? `The dead still standing   ${this.guards.filter((g) => g.alive).length}` : `Fire bowls lit   ${n(second)} of ${second.length}`;
    return at > FAR ? 'Cross the chasm' : 'Go on into the dark';
  }

  // ---------------------------------------------------------------- the way in, up in the village

  /** A small stone house beside the chapel, with steps going down in it. */
  private door() {
    const c = new Cast(), stone: Look = { tile: TILE.stone, tint: '#d8d2c6' }, g = this.porch;
    c.shape('cr.porch', [0, 0, 0], stone);
    const mat = sculptMaterial(this.atlas); mat.vertexColors = true;
    g.add(c.build(mat));
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.5), this.porchHeat);
    const tex = document.createElement('canvas'); tex.width = 64; tex.height = 128;
    const p = tex.getContext('2d')!, r = p.createRadialGradient(32, 108, 4, 32, 96, 84); r.addColorStop(0, '#ffffff'); r.addColorStop(0.35, '#8a8a8a'); r.addColorStop(1, '#000000'); p.fillStyle = r; p.fillRect(0, 0, 64, 128);
    this.porchHeat.map = new THREE.CanvasTexture(tex);
    glow.position.set(0, 1.0, -0.75); g.add(glow);
    this.stage.scene.add(g);
    g.visible = false;
  }
  private step: { x: number; z: number; y: number; yaw: number } | null = null;
  /** Puts the way in on this land, or takes it away. */
  stand(at: { x: number; z: number; yaw: number } | null) {
    const w = this.stage.physics.world;
    for (const c of this.porchWall) w.removeCollider(c, false);
    this.porchWall = [];
    this.step = at ? { ...at, y: this.stage.terrain.height(at.x, at.z) } : null;
    this.porch.visible = !!at;
    if (!this.step) return;
    const s = this.step, q = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.yaw);
    this.porch.position.set(s.x, s.y - 0.05, s.z); this.porch.rotation.y = s.yaw;
    for (const [hx, hy, hz, x, y, z] of [[0.28, 1.5, 1.25, -1.1, 1.5, 0], [0.28, 1.5, 1.25, 1.1, 1.5, 0], [1.3, 1.5, 0.2, 0, 1.5, -1.15], [1.4, 0.3, 1.3, 0, 3.0, 0]]) {
      const p = this.v.set(x, y, z).applyQuaternion(q);
      this.porchWall.push(w.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(s.x + p.x, s.y + p.y, s.z + p.z).setRotation(q)));
    }
  }
  /** In front of the way in, for someone coming out. */
  get outside(): { x: number; z: number; yaw: number } { const s = this.step ?? { x: 0, z: 9, yaw: 0 }; return { x: s.x + Math.sin(s.yaw) * 3, z: s.z + Math.cos(s.yaw) * 3, yaw: s.yaw + Math.PI }; }

  // ---------------------------------------------------------------- building it

  /** The same stone as everywhere, lit by every fire down here at once: worked out at the corners, so that it costs almost nothing. */
  private stone() {
    const mat = sculptMaterial(this.atlas), was = mat.onBeforeCompile;
    mat.vertexColors = true;
    mat.customProgramCacheKey = () => 'crypt';
    mat.onBeforeCompile = (shader, r) => {
      was.call(mat, shader, r);
      Object.assign(shader.uniforms, { uLampAt: this.lamps.at, uLampColor: this.lamps.color });
      shader.vertexShader = `uniform vec4 uLampAt[${LAMPS}]; uniform vec3 uLampColor[${LAMPS}]; varying vec3 vLamp; varying vec3 vLampDir;\n` + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec3 lp = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz, ln = mat3(modelMatrix) * normal, sum = vec3(0.0), way = vec3(0.0);
          for (int i = 0; i < ${LAMPS}; i++) {
            vec3 d = uLampAt[i].xyz - lp; float dd = dot(d, d), k = max(0.0, 1.0 - dd / (uLampAt[i].w * uLampAt[i].w));
            if (k <= 0.0) continue;
            d *= inversesqrt(dd + 0.01);
            k = k * k / (1.0 + 0.16 * dd) * (0.12 + 0.88 * smoothstep(-0.25, 0.5, dot(d, ln)));
            sum += uLampColor[i] * k; way += d * k * dot(uLampColor[i], vec3(0.4));
          }
          vLamp = sum; vLampDir = mat3(viewMatrix) * way;
        }`);
      shader.fragmentShader = 'varying vec3 vLamp; varying vec3 vLampDir;\n' + shader.fragmentShader.replace('#if NUM_HEMI_LIGHTS > 0\n        // the sky picks', `{
          float ll = length(vLampDir); vec3 way = vLampDir / max(ll, 1e-4);
          float ndl = max(0.0, dot(normal, way) * 0.85 + 0.15), sharp = pow(max(0.0, dot(reflect(-geometryViewDir, normal), way)), 10.0);
          reflectedLight.directDiffuse += vLamp * (diffuseColor.rgb * (0.22 + 1.05 * ndl * ndl) + 0.3 * gloss * sharp) * (0.35 + 0.65 * hollow);
        }
        #if NUM_HEMI_LIGHTS > 0\n        // the sky picks`);
    };
    return mat;
  }

  private build() {
    this.built = true;
    const mat = this.stone(), wall: Look = { tile: TILE.stone, tint: '#b8ae9e', grain: 0.8 }, trim: Look = { tile: TILE.marble, tint: '#b4a894' }, rock: Look = { tile: TILE.crag, tint: '#8d8a94', grain: 0.45 }, iron: Look = { tile: TILE.steel, tint: '#8a7a68', grain: 1.5 };
    const room = (c: Cast) => { const m = c.build(mat); m.castShadow = m.receiveShadow = false; this.group.add(m); this.rooms.push(m); return m; };
    const floor = (c: Cast, x0: number, x1: number, z0: number, z1: number, look: Look, y = 0) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z0 - z1, Math.ceil((x1 - x0) / 0.9), Math.ceil((z0 - z1) / 0.9)).rotateX(-Math.PI / 2);
      c.add(g, new THREE.Matrix4().makeTranslation((x0 + x1) / 2, y, (z0 + z1) / 2), look);
    };
    const bowl = (c: Cast, x: number, z: number, room: number, y = 0) => {
      c.shape('cr.fire', [x, y, z], iron, x * 3 + z);
      c.shape('cr.coals', [x, y, z], { tile: TILE.bark, tint: '#4a3a34', ember: '#ff5a1a', heat: 0.8 }, z);
      this.bowls.push({ at: this.world([x, y + 1.5, z]), lit: 0, on: false, room, puff: 0 });
    };
    const flags: Look = { tile: TILE.cobble, tint: '#8d8578', grain: 0.9 }, pave: Look = { tile: TILE.marble, tint: '#6e6557', grain: 0.8 };
    // --- the stair hall
    let c = new Cast();
    c.shape('cr.hall', [0, 0, 0], wall);
    floor(c, -4.6, 4.6, 1.2, -11, flags);
    floor(c, -1.3, 1.3, 1.1, -11, pave, 0.012);
    for (const s of [-1, 1]) { bowl(c, s * 2.6, -7.6, 0); c.shape('tw.urn', [s * 3.3, 0, -1.2 - s * 0.4], { tile: TILE.marble, tint: '#7a6a5a' }, s, 1.3); }
    c.shape('tt.boulders', [-3.1, 0.1, -4.4], { ...rock, tint: '#a89c8c' }, 0.6, 1.1);
    room(c);
    // --- the gallery
    c = new Cast();
    c.shape('cr.end', [0, 0, GALLERY + 1], wall, Math.PI);
    for (let i = 0; i < 4; i++) {
      const z = GALLERY - 3.25 - i * 6.5;
      c.shape('cr.bay', [0, 0, z], { ...wall, tint: i % 2 ? '#b2a898' : '#b8ae9e' });
      for (const s of [-1, 1]) c.shape('cr.tomb', [s * 8.9, 0.02, z], trim, s * Math.PI / 2, 1.05);
    }
    c.shape('cr.end', [0, 0, GALLERY_END - 1], wall);
    floor(c, -9.6, 9.6, GALLERY + 1, GALLERY_END - 1, flags);
    floor(c, -1.7, 1.7, GALLERY + 1, GALLERY_END - 1, pave, 0.012);
    for (const [x, z] of [[-2.7, -17.2], [2.7, -22], [-2.7, -28.4], [2.7, -33.2]]) bowl(c, x, z, 1);
    for (const s of [-1, 1]) { c.shape('cr.statue', [s * 2.75, 0, GALLERY_END + 1.35], trim); c.shape('cr.statue', [s * 6.75, 0, GALLERY_END + 1.2], trim, 0, 0.9); c.shape('cr.statue', [s * 6.75, 0, GALLERY - 1.2], trim, Math.PI, 0.9); }
    c.shape('tt.boulders', [6.2, 0.1, -19], { ...rock, tint: '#a89c8c' }, 2.2, 1.5); c.shape('tt.boulders', [-6.6, 0.1, -31], { ...rock, tint: '#a89c8c' }, 0.4, 1.3);
    room(c);
    // --- the chasm
    c = new Cast();
    c.shape('cr.chasm', [0, 0, CHASM], rock);
    c.shape('cr.bridge', [0, 0.02, BRINK - 0.4], trim); c.shape('cr.bridge', [0, 0.02, FAR + 0.6], trim, Math.PI); c.shape('cr.pier', [0, -0.05, -51.1], { ...trim, tile: TILE.stone });
    bowl(c, -2.5, -42.3, 2); bowl(c, 2.5, -60, 3);
    const glass = (tint: string, glow = 0.75): Look => ({ tile: TILE.ice, tint, glow, grain: 0.7 });
    for (const [x, y, z, k, turn, lean] of [[5.6, -14.6, -49, 2.6, 0, 0.1], [-6.2, -14.6, -52.6, 3.2, 1, -0.1], [2.2, -14.7, -55.4, 1.9, 2, 0.2], [-3.2, -14.7, -47, 1.7, 3, 0], [7.6, -7.5, -52, 1.9, 4, 0.9], [-8.4, -5, -48.6, 1.7, 5, -0.9], [-8, 2.2, -54, 1.3, 1, -1.1], [8.6, 1.6, -47.5, 1.2, 2, 1.1], [4.4, 0, -61.5, 0.9, 2, 0.1], [-4.6, 0, -40.8, 0.8, 0, 0]]) c.shape('cr.crystal', [x, y, z], glass('#5ae8e0'), turn, k, [0, 0, lean]);
    room(c);
    // --- the lair
    c = new Cast();
    c.shape('cr.lair', [0, 0, LAIR], { ...rock, tint: '#87849a' });
    c.shape('cr.nest', [0, 0, LAIR - 0.5], { tile: TILE.bark, tint: '#8a7868', grain: 1 });
    for (const [x, z, k, turn] of [[-8.2, LAIR + 3, 1.25, 0.4], [7.8, LAIR - 4.4, 1.5, 2.2], [-6.4, LAIR - 7.2, 1.1, 4]]) {
      c.shape('cr.hoard', [x, 0, z], { tile: TILE.steel, tint: '#e8b040', grain: 2.4 }, turn, k);
      c.shape('tw.shield', [x + 0.7 * k, 0.55 * k, z + 0.5 * k], { tile: TILE.steel, tint: '#a83a3a' }, turn + 0.6, 1, [-0.9, 0, 0.3]);
      c.shape('tw.urn', [x - 0.7 * k, 0.2 * k, z + 0.6 * k], { tile: TILE.steel, tint: '#e8b850' }, turn, 0.9, [0.5, 0, 0.6]);
      c.shape('tw.cup', [x + 0.2, 0.8 * k, z - 0.2], { tile: TILE.steel, tint: '#f0c860' }, 0, 1.6, [0.2, 0, 0.3]);
    }
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 16; i++) { const a = rnd() * 6.28, r = 5.6 + rnd() * 3.4; c.shape('cr.scale', [Math.sin(a) * r, 0.05, LAIR + Math.cos(a) * r], { tile: TILE.scales, tint: '#5a4aa8', glow: 0 }, rnd() * 6, 0.8 + rnd() * 0.6, [rnd() * 0.3, 0, rnd() * 0.3]); }
    for (const [a, r, y, k] of [[0.7, 11.6, 0.1, 1.7], [1.35, 12.4, 2.2, 2.1], [2.0, 11.7, 0.2, 1.3], [2.75, 12.6, 2.3, 2.4], [3.5, 11.8, 0.2, 1.8], [4.2, 12.6, 2.3, 2.0], [4.9, 11.6, 0.1, 1.4], [5.55, 12.4, 2.2, 1.8]]) c.shape('cr.crystal', [Math.sin(a) * r, y, LAIR + Math.cos(a) * r], glass('#a088ff', 0.8), a * 3, k, [Math.cos(a) * -0.18, 0, Math.sin(a) * 0.18]);
    bowl(c, -4.2, LAIR + 9.4, 3); bowl(c, 4.2, LAIR + 9.4, 3); bowl(c, -8.6, LAIR - 1.6, 3); bowl(c, 8.8, LAIR + 1, 3);
    for (const s of [-1, 1]) c.shape('cr.statue', [s * 2.9, 0, LAIR + 11.2], trim, Math.PI, 1.05);
    room(c);
    // --- the doors
    const w = this.stage.physics.world;
    for (const z of [-10.4, CHASM - 0.5]) {
      const d = new Cast(); d.shape('cr.gate', [0, 0, 0], { ...trim, tint: '#a09482', ember: '#ff7a1c', heat: 0.6 });
      const mesh = d.build(mat); mesh.position.set(0, 0, z); this.group.add(mesh); mesh.castShadow = mesh.receiveShadow = false;
      const p = this.world([0, 2, z]);
      this.gates.push({ mesh, wall: w.createCollider(RAPIER.ColliderDesc.cuboid(1.6, 2.2, 0.25).setTranslation(p.x, p.y, p.z)), z, k: 0, open: false });
    }
    // --- light at the top of the stairs, and down the shaft
    const fade = (stops: [number, string][], w0 = 8, h0 = 128) => { const cv = document.createElement('canvas'); cv.width = w0; cv.height = h0; const g = cv.getContext('2d')!, l = g.createLinearGradient(0, 0, 0, h0); for (const [k, col] of stops) l.addColorStop(k, col); g.fillStyle = l; g.fillRect(0, 0, w0, h0); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; };
    const day = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 5.4), new THREE.MeshBasicMaterial({ map: fade([[0, '#cfe2ff'], [0.6, '#fff0d4'], [1, '#c8a878']]), fog: false }));
    day.position.set(0, 7.2, 8.9); day.rotation.y = Math.PI; this.group.add(day); this.rooms[0].userData.more = [day];
    const night = new THREE.Mesh(new THREE.CircleGeometry(6, 24).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#a9c6f2', fog: false }));
    night.position.set(0, 32.5, LAIR - 1); this.group.add(night);
    const beam = new THREE.CylinderGeometry(3.1, 4.7, 31, 28, 1, true); beam.translate(0, 15.6, 0);
    this.shaft = new THREE.Mesh(beam, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, c: { value: new THREE.Color('#6f8fd8') } },
      vertexShader: 'varying vec3 n; varying vec3 v; varying vec3 p; void main() { p = position; vec4 q = modelViewMatrix * vec4(position, 1.0); v = -q.xyz; n = normalMatrix * normal; gl_Position = projectionMatrix * q; }',
      fragmentShader: `uniform float t; uniform vec3 c; varying vec3 n; varying vec3 v; varying vec3 p;
        void main() { float e = abs(dot(normalize(n), normalize(v))), a = atan(p.x, p.z), s = 0.6 + 0.22 * sin(a * 5.0 + t * 0.11) + 0.18 * sin(a * 11.0 - t * 0.17); gl_FragColor = vec4(c * e * e * s * (0.05 + 0.2 * smoothstep(0.0, 26.0, p.y)) * smoothstep(0.0, 1.5, p.y), 1.0); }`,
    }));
    this.shaft.position.set(0, 0.2, LAIR - 1); this.group.add(this.shaft);
    this.rooms[3].userData.more = [night, this.shaft];
    // --- what shines at the bottom of the chasm
    this.pool = new THREE.ShaderMaterial({
      uniforms: { t: { value: 0 } }, fog: false,
      vertexShader: 'varying vec2 p; varying vec3 v; void main() { p = position.xz; vec4 q = modelViewMatrix * vec4(position, 1.0); v = q.xyz; gl_Position = projectionMatrix * q; }',
      fragmentShader: `uniform float t; varying vec2 p; varying vec3 v;
        float web(vec2 q) { float s = 0.0; for (int i = 0; i < 3; i++) { q = mat2(0.8, 0.6, -0.6, 0.8) * q * 1.35 + vec2(t * 0.09, -t * 0.06); s += abs(sin(q.x + 0.8 * sin(q.y + t * 0.3)) * sin(q.y * 1.1 + 0.7 * sin(q.x * 0.9 - t * 0.2))); } return s / 3.0; }
        void main() { float w = web(p * 0.55), l = pow(1.0 - w, 5.0); gl_FragColor = vec4(mix(vec3(0.004, 0.05, 0.07), vec3(0.04, 0.42, 0.42), 1.0 - w) * 0.55 + vec3(0.25, 0.95, 0.85) * l * 1.3, 1.0);
        #include <colorspace_fragment>
        }`,
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(24, 26, 1, 1).rotateX(-Math.PI / 2), this.pool);
    sea.position.set(0, -14.75, -51.5); this.group.add(sea); this.rooms[2].userData.more = [sea];
    // --- what can be bumped into
    const put = (d: RAPIER.ColliderDesc, at: V3, turn = 0) => { const p = this.world(at); w.createCollider(d.setTranslation(p.x, p.y, p.z).setRotation(new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, turn))); };
    const box = (hx: number, hy: number, hz: number, x: number, y: number, z: number) => put(RAPIER.ColliderDesc.cuboid(hx, hy, hz), [x, y, z]);
    const skin = (name: string, at: V3, turn = 0) => {
      const g = shapeGeometry(name), b = shapeBox(name), P = g.attributes.position, pts = new Float32Array(P.count * 3);
      for (let i = 0; i < P.count; i++) { this.v.fromBufferAttribute(P, i).multiply(b.size).add(b.at).toArray(pts, i * 3); }
      put(RAPIER.ColliderDesc.trimesh(pts, new Uint32Array(g.index!.array)), at, turn);
    };
    skin('cr.hall', [0, 0, 0]); skin('cr.chasm', [0, 0, CHASM]); skin('cr.lair', [0, 0, LAIR]);
    skin('cr.end', [0, 0, GALLERY + 1], Math.PI); skin('cr.end', [0, 0, GALLERY_END - 1]);
    skin('cr.bridge', [0, 0.02, BRINK - 0.4]); skin('cr.bridge', [0, 0.02, FAR + 0.6], Math.PI);
    box(4.8, 0.5, 6.4, 0, -0.5, -4.9); box(9.8, 0.5, 14.5, 0, -0.5, -25.4); box(2, 0.5, 1.4, 0, -0.5, CHASM - 1); box(1.42, 8, 1.42, 0, -8.05, -51.1);
    box(4.2, 0.5, 1.6, 0, -0.5, CHASM - 2.2); box(12, 0.5, 10, 0, -15.3, -51.5); box(11, 0.5, 11, 0, -0.55, LAIR); box(1.8, 0.5, 5, 0, -0.55, -68); box(3, 0.5, 1.8, 0, -0.55, -62.6);
    for (const s of [-1, 1]) {
      box(0.3, 4.5, 13.2, s * 9.7, 4.5, -25); box(0.45, 1.8, 13.2, s * 4.35, 7.2, -25);
      for (let i = 0; i < 5; i++) box(0.74, 2.6, 1.1, s * 4.4, 2.6, GALLERY - i * 6.5);
      for (let i = 0; i < 4; i++) box(0.5, 0.5, 1.2, s * 8.9, 0.5, GALLERY - 3.25 - i * 6.5);
    }
    box(9.8, 0.3, 13.2, 0, 8.6, -25);
    for (const b of this.bowls) { const p = b.at; w.createCollider(RAPIER.ColliderDesc.cylinder(0.72, 0.5).setTranslation(p.x, p.y - 0.78, p.z)); }
    for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.283; if (Math.abs(a - 3.14) < 9) put(RAPIER.ColliderDesc.ball(0.75), [Math.sin(a) * 4.4, 0.2, LAIR - 0.5 + Math.cos(a) * 4.4]); }
  }

  // ---------------------------------------------------------------- in and out

  /** Down the stairs: everything is as it was before anyone came. */
  enter() {
    if (!this.built) this.build();
    this.onAlone(true);
    this.on = true; this.through = false; this.woken = 0; this.flyers = false; this.fallen = 0; this.lifting = false; this.near = 0;
    this.group.visible = true;
    this.told.clear();
    this.guards = [];
    for (const b of this.bowls) { b.on = false; b.lit = 0; }
    for (const g of this.gates) { g.open = false; g.k = 0; g.wall.setEnabled(true); g.mesh.position.y = 0; }
    this.stage.floor = (x, z) => this.ground(x, z);
    this.horde.fence = (p) => this.fence(p);
    if (this.mount.tamed) this.mount.rest(this.bed, 0);
  }

  leave() {
    if (!this.on) return;
    this.on = false;
    this.group.visible = false;
    for (const g of this.guards) if (g.alive) this.horde.drop(g);
    this.guards = [];
    this.stage.floor = null;
    this.horde.fence = null;
    this.mount.reset();
    this.onAlone(false);
  }

  /** The height of the floor. */
  ground(x: number, z: number) {
    x -= X; z -= Z;
    if (z > 1.2) return Y + Math.min(4.6, (z - 1.2) * (0.2 / 0.34));
    if (z < BRINK && z > FAR && !(Math.abs(x) < 1.4 && (Math.abs(z + 51.1) < 1.4 || z > BRINK - 2.6 || z < FAR + 2.8))) return Y - PIT + 0.2;
    return Y;
  }

  /** Keeps whoever walks here out of the walls and off the piers. */
  private fence(p: THREE.Vector3) {
    let x = p.x - X, z = p.z - Z;
    if (z > GALLERY_END - 0.6) {
      z = THREE.MathUtils.clamp(z, GALLERY_END + 1, GALLERY - 0.8); x = THREE.MathUtils.clamp(x, -8, 8);
      for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
        const dx = x - s * 4.4, dz = z - (GALLERY - i * 6.5), px = 1.5 - Math.abs(dx), pz = 1.9 - Math.abs(dz);
        if (px > 0 && pz > 0) { if (px < pz) x += Math.sign(dx || 1) * px; else z += Math.sign(dz || 1) * pz; }
      }
    } else { x = THREE.MathUtils.clamp(x, -7, 7); z = THREE.MathUtils.clamp(z, -62, -41); }
    p.x = x + X; p.z = z + Z;
  }

  /** Fire touched something here. */
  burn(at: THREE.Vector3, r: number) {
    if (!this.on) return;
    for (const b of this.bowls) if (!b.on && b.at.distanceTo(at) < Math.min(r, 2.2) + 1.1) this.kindle(b);
  }
  private kindle(b: Bowl) {
    b.on = true;
    const fx = this.stage.fx;
    fx.sfx.at(b.at).whoosh(); fx.shock(b.at, FIRE, 1.8, 0.4, 0.4); fx.sparks(b.at, EMBER, 26, 4); fx.flash(b.at, FIRE, 1.2);
    this.stage.onHaptic(0.4, 90);
    if (b.room === 1) this.wake(b);
  }

  /** Whoever lay here gets up. */
  private wake(b: Bowl) {
    const list = WAKES[Math.min(this.woken, WAKES.length - 1)];
    this.woken++;
    if (this.woken === 1) this.onNote('They were only resting', 'Light the other bowls. The door needs all of them', '#ffb070', 3);
    list.forEach((kind, i) => this.stage.after(0.5 + i * 0.7, () => {
      if (!this.on) return;
      const side = i % 2 ? 1 : -1, z = b.at.z - Z + (i < 2 ? -5.5 : 6) + (Math.random() - 0.5) * 2, p = this.world([side * (6.6 + Math.random()), 0, THREE.MathUtils.clamp(z, GALLERY_END + 2.4, GALLERY - 2.4)]);
      const e = this.horde.spawn(kind, p.x, p.z);
      this.guards.push(e);
      this.stage.fx.dust(p, 2.4); this.stage.fx.sfx.at(p).rumble(1.1, 0.5);
    }));
  }
  private get resting() { return this.guards.every((g) => !g.alive); }

  private open(g: Gate) {
    if (g.open) return;
    g.open = true;
    const p = this.world([0, 1, g.z]);
    this.stage.fx.sfx.at(p).rumble(2.6, 0.9); this.stage.shake(p, 3);
  }

  private hint(key: string, title: string, sub: string, color = '#ffb070', s = 3) { if (this.told.has(key)) return; this.told.add(key); this.onNote(title, sub, color, s); }

  // ---------------------------------------------------------------- every frame

  /** `hands`: where the player's hands are. `idle`: nothing is being fought, so the way in is open. */
  update(realDt: number, dt: number, hands: (THREE.Vector3 | null)[], idle: boolean) {
    const s = this.stage, fx = s.fx;
    this.t += realDt;
    if (!this.on) {
      // the way in, up there
      const p = this.step;
      if (!p || !this.porch.visible) return;
      const far = Math.hypot(s.head.x - p.x, s.head.z - p.z), flick = 0.75 + 0.12 * Math.sin(this.t * 7) + 0.08 * Math.sin(this.t * 17);
      this.porchHeat.opacity = flick * (idle ? 1 : 0.35);
      if (far < 30) fx.glowAt(this.v.set(p.x + Math.sin(p.yaw) * 0.5, p.y + 1, p.z + Math.cos(p.yaw) * 0.5), FIRE, 0.7 * flick);
      if (!idle) { this.near = 0; return; }
      if (far < 5) this.hint('door', 'Under the chapel', 'Steps go down into the dark. Walk in', '#ffb070', 3); else if (far > 14) this.told.delete('door');
      this.near = far < 0.95 && s.feet.y - p.y < 1.5 ? this.near + realDt : 0;
      if (this.near > 0.25) { this.near = -99; this.onDown(); }
      return;
    }
    const me = this.v.copy(s.feet).sub(this.group.position), z = me.z, high = me.y;
    // --- only what can be seen is drawn
    const A = this.gates[0].k > 0.01, B = this.gates[1].k > 0.01, seen = [z > -20 || (A && z > GALLERY_END), z < -11 || A, z < -39 || B, z < -39 || (B && z < -30)];
    this.rooms.forEach((r, i) => { r.visible = seen[i]; for (const m of (r.userData.more ?? []) as THREE.Object3D[]) m.visible = seen[i]; });
    // --- bowls: they burn once they are lit
    let n = 0;
    const L = this.lamps.at.value, C = this.lamps.color.value;
    const lamp = (at: THREE.Vector3, reach: number, color: THREE.Color, k: number) => { if (n < LAMPS && k > 0.002) { L[n].set(at.x, at.y, at.z, reach); C[n++].copy(color).multiplyScalar(k); } };
    this.bowls.forEach((b, i) => {
      b.lit += ((b.on ? 1 : 0) - b.lit) * Math.min(1, realDt * 2.5);
      const d = b.at.distanceTo(s.head), flick = 0.9 + 0.07 * Math.sin(this.t * 9 + i * 2.3) + 0.05 * Math.sin(this.t * 23 + i * 5);
      if (d > 48) return;
      lamp(this.w.copy(b.at).setY(b.at.y + 0.7), 19, GLOW, 4.8 * b.lit * flick);
      if (b.lit < 0.05) { lamp(b.at, 4, FIRE, 0.7 + 0.3 * Math.sin(this.t * 1.7 + i)); if (d < 26 && Math.random() < realDt * 2.4) fx.glow.emit(this.w.copy(b.at).add(this.v2.set((Math.random() - 0.5) * 0.5, -0.1, (Math.random() - 0.5) * 0.5)), this.v2.set(0, 0.5 + Math.random() * 0.5, 0), FIRE, 1.4, { size: 0.035, drag: 0.2 }); return; }
      if (d < 22) fx.glowAt(this.w.copy(b.at).setY(b.at.y + 0.6), GLOW, 1.1 * b.lit * flick);
      if (dt <= 0) return;
      for (b.puff += dt * (d < 14 ? 30 : 15) * b.lit; b.puff > 1; b.puff--) {
        this.w.copy(b.at).add(this.v2.set((Math.random() - 0.5) * 0.6, -0.12, (Math.random() - 0.5) * 0.6));
        fx.flame.emit(this.w, this.v2.set((Math.random() - 0.5) * 0.16, 1.0 + Math.random() * 0.9, (Math.random() - 0.5) * 0.16), Math.random() < 0.55 ? FIRE : EMBER, 0.5 + Math.random() * 0.45, { size: 0.42, grow: 0.5, drag: 0.7, alpha: 0.8, shape: FLAME });
        if (Math.random() < 0.05) fx.glow.emit(this.w, this.v2.set((Math.random() - 0.5) * 0.7, 1.6 + Math.random(), (Math.random() - 0.5) * 0.7), EMBER, 1.5, { size: 0.03, drag: 0.3 });
      }
    });
    // --- and what shines by itself
    if (seen[0]) lamp(this.world([0, 5.6, 6.4], this.w), 13, PALE, 3.2);
    if (seen[2]) { lamp(this.world([2, -11, -49], this.w), 21, TEAL, 5.2); lamp(this.world([-3, -10, -54], this.w), 21, TEAL, 5.2); lamp(this.world([0, 2, -51], this.w), 24, TEAL, 0.8); }
    if (seen[3]) {
      lamp(this.world([0, 13, LAIR - 1], this.w), 26, PALE, 5.5); lamp(this.world([0, 26, LAIR - 1], this.w), 16, PALE, 6);
      for (const a of [1.2, 2.75, 4.2, 5.4]) lamp(this.world([Math.sin(a) * 10.4, 2.6, LAIR + Math.cos(a) * 10.4], this.w), 12, VIOLET, 3.4 + 0.5 * Math.sin(this.t * 0.8 + a));
    }
    for (; n < LAMPS; n++) C[n].setRGB(0, 0, 0);
    if (z < -39) { fx.glowAt(this.world([0, 5, LAIR - 1], this.w), PALE, 1.5); if (z > -66) fx.glowAt(this.world([0, -6, -51], this.w), TEAL, 1.6); }
    this.pool.uniforms.t.value = this.t;
    (this.shaft.material as THREE.ShaderMaterial).uniforms.t.value = this.t;
    if (seen[3] && Math.random() < realDt * 9) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 3.4; fx.glow.emit(this.world([Math.sin(a) * r, 2 + Math.random() * 12, LAIR - 1 + Math.cos(a) * r], this.w), this.v2.set(0, -0.12, 0), PALE, 4, { size: 0.03 }); }
    // --- the doors
    if (dt > 0 && this.bowls.every((b) => b.room !== 0 || b.on)) { this.open(this.gates[0]); }
    if (dt > 0 && this.bowls.every((b) => b.room !== 1 || b.on) && this.guards.length >= WAKES.reduce((k, l) => k + l.length, 0) && this.resting) { if (!this.gates[1].open) this.onNote('The door is open', 'Mind the edge', '#9fe39a', 2.6); this.open(this.gates[1]); }
    for (const g of this.gates) if (g.open && g.k < 1) {
      g.k = Math.min(1, g.k + dt / 2.6);
      const e = g.k * g.k * (3 - 2 * g.k);
      g.mesh.position.y = e * 3.95 + (g.k < 1 ? 0.012 * Math.sin(this.t * 60) : 0);
      if (g.k > 0.6) g.wall.setEnabled(false);
      if (Math.random() < dt * 24) fx.dust(this.world([(Math.random() - 0.5) * 2.6, 0.1 + e * 3, g.z + 0.3], this.w).clone(), 0.5);
    }
    // --- where the player has got to
    if (z > -9 && this.t > 0) this.hint('light', 'Bring your own light', 'Set fire to the two bowls by the door', '#ffb070', 4);
    if (z > 5.2) { this.near += realDt; if (this.near > 0.3) { this.near = -99; this.onUp(); return; } } else if (this.near > 0) this.near = 0;
    if (z < GALLERY - 1 && z > GALLERY_END) this.hint('hall', 'The long gallery', 'Four bowls, and somebody asleep behind each', '#ffb070', 3);
    if (z < -41 && !this.flyers) {
      this.flyers = true;
      this.hint('gap', 'The broken bridge', 'Fly across: point flame at the ground', '#7ff0e8', 3.4);
      for (let i = 0; i < 2; i++) s.after(2.5 + i * 1.2, () => { if (!this.on || this.through) return; const p = this.world([i ? 5 : -5, 0, -54]), e = this.horde.spawn('harrier', p.x, p.z); this.guards.push(e); });
    }
    // fallen in: the warm air down there carries you back up
    if (high < -PIT + 4 && z < BRINK && z > FAR) this.fallen += dt; else if (high > 1.2 || z > BRINK || z < FAR) { this.fallen = 0; this.lifting = false; }
    if (this.fallen > 2.2 && !this.lifting) { this.lifting = true; this.onNote('Warm air', 'It carries you back up', '#7ff0e8', 2); fx.sfx.whoosh(); }
    if (this.lifting && !this.mount.riding) {
      const to = z < -51 ? FAR - 1.6 : BRINK + 2, up = high < 1.8;
      this.legs.carry(this.w.set(-me.x * 0.6, up ? 6.5 : 0.4, up && high < -1 ? 0 : (to - z) * 1.6), 3, 0, true);
      if (Math.random() < dt * 40) fx.glow.emit(this.w.copy(s.feet).add(this.v2.set((Math.random() - 0.5) * 2, -0.5, (Math.random() - 0.5) * 2)), this.v2.set(0, 5, 0), TEAL, 0.8, { size: 0.05 });
      if (!up && (z > BRINK + 0.6 || z < FAR - 0.6)) this.lifting = false;
    }
    if (z < LAIR + 12 && !this.through) {
      this.through = true;
      for (const g of this.guards) if (g.alive) this.horde.drop(g);
      this.onThrough();
    }
    // --- the one who lives here
    if (this.mount.resting) this.mount.attend(realDt, hands);
    if (this.through && !this.mount.tamed && Math.hypot(me.x, z - LAIR) < 7) this.hint('nest', 'An empty nest', 'Violet scales, still warm. Beat the Storm Dragon, and this is where it will sleep', '#c8b8ff', 5);
  }
  private v2 = new THREE.Vector3();
}
