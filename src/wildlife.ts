import * as THREE from 'three';
import type { Stage } from './stage';
import type { HandPose } from './gear';
import { sculptMaterial, TILE } from './atlas';
import { Cast, type Look } from './cast';
import { Herd, type Coat, type Limbs } from './herd';
import { land, type RealmId } from './realm';
import { SIZE } from './terrain';

/**
 * The wild animals. Deer graze in the open, one of them always with its head
 * up; rabbits keep near their holes; birds pick over the ground until something
 * comes too close. And somewhere at the edge of the trees are three wolves, who
 * would like a rabbit, and now and then try their luck with the deer.
 *
 * All of them have eyes and ears. Run at them, or let something off nearby, and
 * they are gone. Stand still, and they forget about you. Stand still for long
 * enough with a hand held out, and one of them may come and see what is in it.
 * Nothing you do hurts them: they are knocked over, get up, and leave.
 */
type Kind = 'deer' | 'wolf' | 'hare' | 'bird';
type Mood = 'graze' | 'walk' | 'watch' | 'flee' | 'come' | 'greet' | 'prowl' | 'stalk' | 'chase' | 'howl' | 'snarl' | 'carry' | 'hidden' | 'caught' | 'thrown' | 'air' | 'land' | 'perch';
interface Beast {
  kind: Kind; i: number; size: number;
  /** The stag, the fawn, and nobody in particular. */
  role: 'stag' | 'fawn' | '';
  pos: THREE.Vector3; yaw: number; pitch: number;
  goal: THREE.Vector3; home: THREE.Vector3;
  mood: Mood; t: number; since: number;
  speed: number; phase: number; side: number;
  /** How low the head is (0 up, 1 at the ground), which way it is turned, and how far the ears are pricked. */
  low: number; look: number; ears: number; crouch: number; jaw: number;
  vel: THREE.Vector3; turn: THREE.Quaternion; spin: THREE.Vector3;
  on: boolean;
}
interface Noise { at: THREE.Vector3; r: number; t: number }
/** What the animals see of whoever is playing. */
export interface Watched {
  /** Where the player stands, if they are standing in this world at their own size. */
  feet: THREE.Vector3 | null;
  head: THREE.Vector3;
  /** Finger tips of somebody far bigger, over a table. */
  tips: (THREE.Vector3 | null)[];
  hands: (THREE.Vector3 | null)[];
  poses: (HandPose | null)[];
  foes: { root: THREE.Vector3; alive: boolean }[];
  /** The player is riding or is itself something enormous. */
  huge: boolean;
}

const CELL = 2, N = SIZE / CELL;
const COUNT: Record<Kind, number> = { deer: 6, wolf: 3, hare: 6, bird: 18 };
const LIVES: Record<RealmId, Record<Kind, number>> = {
  city: { deer: 0, wolf: 0, hare: 3, bird: 18 },
  emberfall: { deer: 6, wolf: 3, hare: 6, bird: 18 }, own: { deer: 6, wolf: 3, hare: 6, bird: 18 }, stead: { deer: 6, wolf: 3, hare: 6, bird: 18 },
  frost: { deer: 6, wolf: 3, hare: 5, bird: 9 }, isles: { deer: 4, wolf: 0, hare: 6, bird: 18 }, cinder: { deer: 0, wolf: 3, hare: 0, bird: 9 },
};
/** Coats for each land, laid over the animal's own colours. */
const DYE: Record<RealmId, Partial<Record<Kind, string[]>>> = {
  emberfall: {}, own: {}, stead: {}, city: { bird: ['#c8ccd4', '#a4a8b4'] }, frost: { deer: ['#d8dce0'], wolf: ['#ffffff'], hare: ['#ffffff'] }, isles: { deer: ['#ffe6b0'], hare: ['#f4e0c0', '#e0d0e8'] }, cinder: { wolf: ['#5a4a48', '#4a3c3c'], bird: ['#2c2628'] },
};
/** The same bones, set differently: heights and places are from the ground up, facing +z. */
const BUILD = {
  deer: { mid: 0.94, neck: [0.17, 0.5], tip: [0.48, 0.2], fore: [0.1, -0.1, 0.4], hind: [0.1, -0.05, -0.45], knee: 0.41, hock: [-0.44, -0.1], tail: [0.17, -0.66], half: 0.5, stride: [1.5, 3.4], leap: 0.34 },
  wolf: { mid: 0.66, neck: [0.08, 0.34], tip: [0.17, 0.2], fore: [0.085, -0.07, 0.28], hind: [0.08, -0.045, -0.36], knee: 0.3, hock: [-0.33, -0.09], tail: [0.1, -0.53], half: 0.38, stride: [1.05, 2.5], leap: 0.16 },
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const VOLT = new THREE.Color('#ffe9b0');

const FUR: Look = { tile: TILE.glow, tint: '#ffffff', grain: 3, bright: 0.88 }, DOWN: Look = { tile: TILE.glow, tint: '#ffffff', grain: 3, bright: 0.8 }, HORN: Look = { tile: TILE.bone, tint: '#d8c4a0', grain: 3, bright: 1.2 }, WET: Look = { tile: TILE.metal, tint: '#0c0807', grain: 4 }, AMBER: Look = { tile: TILE.glow, tint: '#ffb040', glow: 0.35 };
const four = (k: string): Limbs => ({
  foreL: [{ shape: `${k}.fore`, look: FUR }], foreR: [{ shape: `~${k}.fore`, look: FUR }], shinL: [{ shape: `${k}.shin`, look: FUR }], shinR: [{ shape: `~${k}.shin`, look: FUR }],
  hindL: [{ shape: `${k}.haunch`, look: FUR }], hindR: [{ shape: `~${k}.haunch`, look: FUR }], shankL: [{ shape: `${k}.shank`, look: FUR }], shankR: [{ shape: `~${k}.shank`, look: FUR }],
});
const LIMBS: Record<Kind, Limbs> = {
  deer: { body: [{ shape: 'deer.body', look: FUR }], neck: [{ shape: 'deer.neck', look: FUR }], head: [{ shape: 'deer.head', look: FUR }, { shape: 'deer.eyes', look: WET }], earL: [{ shape: 'deer.ear', look: FUR }], earR: [{ shape: '~deer.ear', look: FUR }], tail: [{ shape: 'deer.tail', look: FUR }], horns: [{ shape: 'deer.antlers', look: HORN }], ...four('deer') },
  wolf: { body: [{ shape: 'wolf.body', look: FUR }], neck: [{ shape: 'wolf.neck', look: FUR }], head: [{ shape: 'wolf.head', look: FUR }, { shape: 'wolf.eyes', look: AMBER }, { shape: 'wolf.nose', look: WET }], jaw: [{ shape: 'wolf.jaw', look: FUR }], earL: [{ shape: 'wolf.ear', look: FUR }], earR: [{ shape: '~wolf.ear', look: FUR }], tail: [{ shape: 'wolf.tail', look: FUR }], ...four('wolf') },
  hare: { body: [{ shape: 'hare.body', look: FUR }, { shape: 'hare.tail', look: FUR }], head: [{ shape: 'hare.head', look: FUR }, { shape: 'hare.eyes', look: WET }], ears: [{ shape: 'hare.ears', look: FUR }], fore: [{ shape: 'hare.fore', look: FUR }], hind: [{ shape: 'hare.hind', look: FUR }] },
  bird: { body: [{ shape: 'bird.body', look: DOWN }, { shape: 'bird.legs', look: { ...DOWN, tint: '#c07a50' } }], head: [{ shape: 'bird.head', look: DOWN }, { shape: 'bird.eyes', look: WET }], wingL: [{ shape: 'bird.wing', look: DOWN }], wingR: [{ shape: '~bird.wing', look: DOWN }] },
};
const c1 = new THREE.Color();
/** Paints from one colour toward another. */
const over = (c: THREE.Color, hex: string, k: number) => { if (k > 0) c.lerp(c1.set(hex), Math.min(1, k)); };
const step = (a: number, b: number, v: number) => (a < b ? smoothstep(v, a, b) : 1 - smoothstep(v, b, a));
const COATS: Record<Kind, Coat> = {
  deer: (s, x, y, z, c) => {
    if (s === 'deer.eyes' || s === 'deer.antlers') return;
    c.set('#a87a50');
    if (s === 'deer.body') { over(c, '#7e4f2a', step(0.1, 0.24, y) * 0.75); over(c, '#f0dfc0', step(-0.06, -0.17, y)); over(c, '#f6ead2', step(-0.6, -0.68, z) * step(-0.1, 0.02, 0.1 - Math.abs(x) + 0.02)); }
    else if (s === 'deer.neck') { over(c, '#8a5a32', step(-0.02, -0.1, z - y * 0.4) * 0.6); over(c, '#f0dfc0', step(0.08, 0.15, z - y * 0.36) * step(0.2, 0.4, y)); }
    else if (s === 'deer.head') { over(c, '#8a5a32', step(0.06, 0.13, y) * 0.6); over(c, '#f0dfc0', step(-0.03, -0.075, y + (z - 0.1) * 0.25)); over(c, '#3c2a20', step(0.3, 0.335, z) * 0.9); over(c, '#f0dfc0', step(0.3, 0.27, z) * step(0.23, 0.26, z) * 0.7); }
    else if (s.includes('ear')) over(c, '#f0d8c0', step(-0.03, 0.0, z + (Math.abs(x) - 0.06) * 0.3) * 0.7);
    else if (s === 'deer.tail') over(c, '#fff8ea', step(0.0, -0.03, z) * 0.5 + step(-0.06, -0.12, y));
    else if (s.includes('fore') || s.includes('haunch')) { over(c, '#e8d2b0', step(0.0, -0.045, s[0] === '~' ? -x : x) * 0.8); over(c, '#96643a', step(-0.2, -0.42, y) * 0.5); }
    else { over(c, '#8a5c36', 0.6); over(c, '#201612', step(-0.355, -0.37, y + (s.includes('shank') ? 0.03 : 0))); }
  },
  wolf: (s, x, y, z, c) => {
    if (s === 'wolf.eyes' || s === 'wolf.nose') return;
    c.set('#8a8480');
    if (s === 'wolf.body') { over(c, '#4a464a', step(0.04, 0.15, y)); over(c, '#e6ded0', step(-0.05, -0.16, y)); over(c, '#a4937e', step(0.1, 0.0, Math.abs(y - 0.0)) * 0.5); }
    else if (s === 'wolf.neck') { over(c, '#4a464a', step(0.02, 0.14, y - z * 0.75)); over(c, '#e6ded0', step(-0.0, -0.1, y - z * 0.75)); }
    else if (s === 'wolf.head') { over(c, '#565054', step(0.05, 0.11, y)); over(c, '#ece4d8', step(0.045, 0.0, y) * step(-0.02, 0.05, z)); over(c, '#6a5a50', step(0.12, 0.2, z) * step(0.015, 0.04, y) * 0.7); over(c, '#ece4d8', step(0.03, 0.05, Math.abs(x)) * step(0.08, 0.1, y) * step(0.1, 0.13, z) * 0.8); }
    else if (s === 'wolf.jaw') over(c, '#ece4d8', 1);
    else if (s.includes('ear')) { over(c, '#3c383c', 0.7); over(c, '#c8a898', step(0.0, 0.012, z - 0.012) * 0.8); }
    else if (s === 'wolf.tail') { over(c, '#4a464a', step(0.0, -0.06, z + y * -0.3) * 0.5); over(c, '#262226', step(-0.38, -0.46, y)); over(c, '#d8cec0', step(-0.1, -0.02, z + (y + 0.1) * -0.2) * step(-0.05, -0.2, y) * 0.6); }
    else { over(c, '#cfc4b4', 0.65); if (/shin|shank/.test(s)) { over(c, '#e6ded0', 0.6); over(c, '#2a2426', step(0.09, 0.1, z) * step(-0.25, -0.27, y)); } }
  },
  hare: (s, x, y, z, c) => {
    if (s === 'hare.eyes') return;
    c.set('#a8845c');
    if (s === 'hare.body') { over(c, '#7c5e40', step(0.04, 0.11, y) * 0.8); over(c, '#f2e8d6', step(-0.04, -0.09, y)); }
    else if (s === 'hare.tail') over(c, '#ffffff', 1);
    else if (s === 'hare.head') { over(c, '#f2e8d6', step(0.005, -0.03, y) + step(0.085, 0.11, z) * 0.6); over(c, '#f2e8d6', step(0.028, 0.012, Math.hypot((Math.abs(x) - 0.055) * 0.8, y - 0.032, z - 0.052) - 0.012) * 0.8); }
    else if (s === 'hare.ears') { over(c, '#e8a89a', step(0.004, 0.012, z + (y - 0.06) * 0.26) * step(0.23, 0.18, y) * 0.8); over(c, '#3a2c24', step(0.205, 0.235, y)); }
    else over(c, '#e6d6bc', step(-0.07, -0.1, y) * 0.8);
  },
  bird: (s, x, y, z, c) => {
    if (s === 'bird.eyes') return;
    if (s === 'bird.body') { c.set('#ffffff'); over(c, '#b8b8c4', step(0.02, 0.06, y) * 0.5 + step(-0.14, -0.2, z) * 0.6); }
    else if (s === 'bird.head') { c.set('#ffffff'); over(c, '#e0a050', step(0.052, 0.058, z)); }
    else if (s.includes('wing')) { c.set('#f4f4f8'); over(c, '#8a8a9a', step(-0.03, -0.09, z + Math.abs(x) * 0.12) * 0.7); }
  },
};

export class Wildlife {
  readonly beasts: Beast[] = [];
  active = false;
  /** Said once each: the first time one comes to you, and so on. */
  onNote: (title: string, sub: string) => void = () => {};
  /** Over a table: only this much of the land. */
  private bounds: ((x: number, z: number, pad: number) => boolean) | null = null;
  private middle = new THREE.Vector3();
  private far = 80;
  private herds: Record<Kind, Herd>;
  private of: Record<Kind, Beast[]> = { deer: [], wolf: [], hare: [], bird: [] };
  private holes: THREE.InstancedMesh;
  /** Where an animal can stand. */
  private free = new Uint8Array(N * N);
  private noises: Noise[] = [];
  private clock = 0;
  /** The herd, the pack and the two flocks each have one mind. */
  private herd = { t: 20, brave: 14, at: new THREE.Vector3() };
  private pack = { mood: 'prowl' as 'prowl' | 'stalk' | 'chase' | 'howl' | 'off', t: 30, prey: null as Beast | null, at: new THREE.Vector3(), shy: 0 };
  private flocks = [0, 1].map(() => ({ up: false, t: 20, at: new THREE.Vector3(), next: new THREE.Vector3(), a: Math.random() * 6, r: 16, h: 14, call: 3 }));
  /** How long the player has kept still, how fast they go, and where they were. */
  private perch: { b: Beast; hand: number } | null = null;
  private calm = 0;
  private pace = 0;
  private was = new THREE.Vector3();
  private handWas = [new THREE.Vector3(), new THREE.Vector3()];
  private handStill = [0, 0];
  private told = new Set<string>();
  private you: Watched = { feet: null, head: new THREE.Vector3(), tips: [], hands: [], poses: [], foes: [], huge: false };
  private m = new THREE.Matrix4(); private root = new THREE.Matrix4(); private body = new THREE.Matrix4(); private hold = new THREE.Matrix4(); private skull = new THREE.Matrix4(); private none = new THREE.Matrix4().makeScale(0, 0, 0);
  private e = new THREE.Euler(); private q = new THREE.Quaternion(); private v = new THREE.Vector3(); private w = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1); private o = new THREE.Vector3();

  constructor(private stage: Stage, atlas: THREE.DataArrayTexture) {
    this.herds = {} as Record<Kind, Herd>;
    const mat = sculptMaterial(atlas), dug = new Cast();
    mat.vertexColors = true;
    dug.shape('hare.hole', [0, 0, 0], { tile: TILE.soil, tint: '#c8a884', grain: 1, bright: 1.3 });
    this.holes = dug.build(mat, 2); this.holes.frustumCulled = this.holes.visible = this.holes.castShadow = false; stage.scene.add(this.holes);
    for (const kind of Object.keys(COUNT) as Kind[]) {
      this.herds[kind] = new Herd(stage.scene, atlas, LIMBS[kind], COATS[kind], COUNT[kind]);
      for (let i = 0; i < COUNT[kind]; i++) {
        const role = kind !== 'deer' ? '' : i === 0 ? 'stag' : i === COUNT.deer - 1 ? 'fawn' : '';
        const b: Beast = {
          kind, i, role, size: role === 'stag' ? 1.16 : role === 'fawn' ? 0.6 : kind === 'wolf' ? [1.18, 1.06, 1][i] : kind === 'hare' ? 1.25 + (i % 3) * 0.12 : kind === 'bird' ? 1.1 : 0.96 + (i % 3) * 0.04,
          pos: new THREE.Vector3(0, -500, 0), yaw: 0, pitch: 0, goal: new THREE.Vector3(), home: new THREE.Vector3(), mood: 'graze', t: 0, since: 0, speed: 0, phase: Math.random(), side: Math.random() < 0.5 ? -1 : 1,
          low: 0, look: 0, ears: 0, crouch: 0, jaw: 0, vel: new THREE.Vector3(), turn: new THREE.Quaternion(), spin: new THREE.Vector3(), on: false,
        };
        this.beasts.push(b); this.of[kind].push(b);
      }
    }
  }

  // ---------------------------------------------------------------- where they live

  /** Looks the land over: where there is grass and nothing in the way. */
  private survey(keepouts: { x: number; z: number; radius: number }[]) {
    const { terrain, world } = this.stage, f = this.free;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + 0.5) * CELL - SIZE / 2, z = (j + 0.5) * CELL - SIZE / 2;
      f[j * N + i] = Math.hypot(x, z) < 124 && !terrain.isVoid(x, z) && terrain.waterDepth(x, z) < 0.25 && terrain.open(x, z) ? 1 : 0;
    }
    const block = (x: number, z: number, r: number) => {
      const a = Math.max(0, Math.floor((x - r + SIZE / 2) / CELL)), b = Math.min(N - 1, Math.floor((x + r + SIZE / 2) / CELL)), c = Math.max(0, Math.floor((z - r + SIZE / 2) / CELL)), d = Math.min(N - 1, Math.floor((z + r + SIZE / 2) / CELL));
      for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) f[j * N + i] = 0;
    };
    for (const k of keepouts) block(k.x, k.z, Math.max(0.2, k.radius - 0.6));
    for (const t of world.trees) if (t.alive) block(t.x, t.z, 0.3);
  }
  /** Where somebody has built since the day began. */
  shut: ((x: number, z: number) => boolean) | null = null;
  private ok(x: number, z: number) {
    const i = Math.floor((x + SIZE / 2) / CELL), j = Math.floor((z + SIZE / 2) / CELL);
    return i >= 0 && j >= 0 && i < N && j < N && this.free[j * N + i] === 1 && (!this.bounds || this.bounds(x, z, 0.8)) && !this.shut?.(x, z);
  }
  /** How open it is round here, 0 to 1. */
  private room(x: number, z: number, r: number) { let n = 0; for (let k = 0; k < 8; k++) if (this.ok(x + Math.cos(k * 0.785) * r, z + Math.sin(k * 0.785) * r)) n++; return n / 8; }
  /** Somewhere good: between `lo` and `hi` metres from a point, open for `wide` metres round, and not where the player is. */
  private spot(out: THREE.Vector3, from: THREE.Vector3, lo: number, hi: number, wide: number, clear = 0) {
    let best = -1;
    const p = this.you.feet;
    for (let n = 0; n < 26; n++) {
      const a = Math.random() * 6.283, d = lo + Math.random() * (hi - lo), x = from.x + Math.cos(a) * d, z = from.z + Math.sin(a) * d;
      if (!this.ok(x, z)) continue;
      let s = this.room(x, z, wide) + land.now.meadow(x, z) * 0.8 + Math.random() * 0.25;
      if (p && clear && Math.hypot(x - p.x, z - p.z) < clear) s -= 1;
      if (s > best) { best = s; out.set(x, 0, z); }
    }
    if (best < 0) out.copy(from);
    out.y = this.stage.ground(out.x, out.z);
    return best >= 0;
  }

  /** A day begins for the animals of this land. `on`: the piece of it on a table, if only that is there. */
  start(keepouts: { x: number; z: number; radius: number }[], on: { x: number; z: number; r: number; inside: (x: number, z: number, pad: number) => boolean } | null = null, you: THREE.Vector3 | null = null) {
    this.bounds = on ? on.inside : null;
    this.you.feet = you;
    this.survey(keepouts);
    this.active = true;
    this.noises.length = 0;
    this.middle.set(on?.x ?? 0, 0, on?.z ?? 0); this.far = on ? on.r - 2 : 96;
    const lives = LIVES[land.now.id], dye = DYE[land.now.id], lo = on ? 6 : 26;
    for (const b of this.beasts) {
      const n = on ? { deer: 3, wolf: 0, hare: 5, bird: 9 }[b.kind] : Infinity;
      b.on = b.i < Math.min(n, lives[b.kind]);
      b.mood = b.kind === 'wolf' ? 'prowl' : 'graze'; b.t = Math.random() * 4; b.since = 0; b.speed = 0; b.turn.identity(); b.crouch = b.jaw = b.look = 0;
      this.herds[b.kind].mesh.visible = lives[b.kind] > 0;
      const coats = dye[b.kind] ?? (b.kind === 'bird' ? (b.i < 9 ? ['#e8e6e4', '#b4b4c4', '#d8ccc0'] : ['#34343e', '#2a2a34']) : ['#ffffff', '#efe2d2']);
      this.herds[b.kind].tint(b.i, b.role === 'fawn' ? '#ffeccc' : coats[b.i % coats.length]);
      if (!b.on) this.herds[b.kind].hide(b.i);
    }
    const { herd, pack } = this;
    this.spot(herd.at, this.middle, lo, this.far * 0.8, on ? 4 : 9, 16);
    herd.t = 15 + Math.random() * 20; herd.brave = 12;
    for (const b of this.of.deer) { this.spot(b.pos, herd.at, 1.5, 8, 3); b.yaw = Math.random() * 6.28; b.goal.copy(b.pos); }
    this.spot(pack.at, this.middle, 60, 95, 5, 40); pack.mood = 'prowl'; pack.t = 25 + Math.random() * 25; pack.prey = null;
    for (const b of this.of.wolf) { this.spot(b.pos, pack.at, 1, 5, 2); b.goal.copy(b.pos); b.yaw = Math.random() * 6.28; }
    this.of.hare.forEach((b, i) => {
      if (i % 3 === 0 || !i) this.spot(b.home, this.middle, lo * 0.8, this.far * 0.75, 4, 10); else b.home.copy(this.of.hare[i - (i % 3)].home);
      this.spot(b.pos, b.home, 0.8, 5, 2); b.goal.copy(b.pos); b.yaw = Math.random() * 6.28;
    });
    this.holes.visible = lives.hare > 0;
    for (const k of [0, 1]) { const h = this.of.hare[k * 3].home, a = Math.random() * 6.28; this.holes.setMatrixAt(k, this.at0(h.x - Math.sin(a) * 0.2, h.y - 0.05, h.z - Math.cos(a) * 0.2, a)); }
    this.holes.instanceMatrix.needsUpdate = true;
    this.perch = null;
    this.flocks.forEach((f, k) => {
      this.spot(f.at, this.middle, on ? 4 : 14, this.far * 0.7, 4, 12); f.up = false; f.t = 20 + Math.random() * 30;
      for (const b of this.of.bird.slice(k * 9, k * 9 + 9)) { this.spot(b.pos, f.at, 0.4, 4, 1); b.goal.copy(b.pos); b.yaw = Math.random() * 6.28; }
    });
  }
  private at0(x: number, y: number, z: number, a: number) { return this.m.makeRotationY(a).setPosition(x, y, z); }
  stop() { this.active = this.holes.visible = false; for (const h of Object.values(this.herds)) h.mesh.visible = false; }

  // ---------------------------------------------------------------- what frightens them

  /** Something went off. */
  bang(at: THREE.Vector3, r: number, loud: boolean) {
    if (!this.active) return;
    const hear = loud ? r + 26 : r + 7, last = this.noises[this.noises.length - 1];
    if (last && last.t < 0.4 && last.r >= hear && last.at.distanceToSquared(at) < 16) last.t = 0; else { this.noises.push({ at: at.clone(), r: hear, t: 0 }); if (this.noises.length > 8) this.noises.shift(); }
    for (const b of this.beasts) {
      if (!b.on || b.mood === 'hidden' || b.mood === 'thrown' || b.mood === 'perch') continue;
      const d = b.pos.distanceTo(at);
      if (d > r * (loud ? 0.8 : 1) + 0.4) continue;
      if (b.kind === 'bird' && b.mood !== 'graze') { b.vel.add(this.v.subVectors(b.pos, at).setLength(6)); continue; }
      this.toss(b, this.v.subVectors(b.pos, at).setY(0).setLength(loud ? 7 : 3.5).setY(loud ? 9 : 4.5));
    }
  }
  private toss(b: Beast, vel: THREE.Vector3) {
    if (this.pack.prey && b.mood === 'carry') this.letGo();
    b.vel.copy(vel); b.spin.set(vel.z, 0, -vel.x).multiplyScalar(0.7); this.be(b, 'thrown');
    this.stage.fx.dust(b.pos, 0.6);
    if (b.kind === 'deer' || b.kind === 'wolf') this.stage.fx.sfx.at(b.pos).snort();
  }
  private be(b: Beast, mood: Mood, t = 0) { b.mood = mood; b.t = t; b.since = 0; }

  /** What this animal is most afraid of right now, and how far off it is compared with how far it should be. Under 1 is too near. */
  private threat(b: Beast, out: THREE.Vector3): number {
    const y = this.you;
    let worst = Infinity;
    const see = (p: THREE.Vector3, r: number) => { const k = Math.hypot(p.x - b.pos.x, p.z - b.pos.z, (p.y - b.pos.y) * 0.5) / r; if (k < worst) { worst = k; out.copy(p); } };
    const easy = Math.min(1, this.calm / 4), small = b.kind === 'bird' ? 0.62 : b.kind === 'hare' ? 0.6 : 1;
    if (y.feet) see(y.huge ? y.head : y.feet, y.huge ? 26 : b.kind === 'wolf' ? 13 : Math.max(lerp(9, 0.7, easy), Math.min(20, this.pace * 2.6)) * small);
    for (const t of y.tips) if (t) see(t, 5 * small + 1);
    for (const n of this.noises) see(n.at, n.r);
    for (const f of y.foes) if (f.alive) see(f.root, 20 * small);
    if (b.kind !== 'wolf') for (const w of this.of.wolf) if (w.on && w.mood !== 'thrown') see(w.pos, (w.mood === 'chase' ? 15 : w.mood === 'stalk' ? 5.5 : 12) * small);
    return worst;
  }

  // ---------------------------------------------------------------- getting about

  /** One step toward the goal, or as near to that way as the land allows. True on arrival. */
  private go(b: Beast, want: number, dt: number, rate = 2.6) {
    const dx = b.goal.x - b.pos.x, dz = b.goal.z - b.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.35 + want * 0.06) { b.speed += (0 - b.speed) * Math.min(1, dt * 5); return true; }
    let to = Math.atan2(dx, dz);
    const see = 1.6 + b.speed * 0.45, clear = (a: number) => this.ok(b.pos.x + Math.sin(a) * see, b.pos.z + Math.cos(a) * see) && this.ok(b.pos.x + Math.sin(a) * see * 0.5, b.pos.z + Math.cos(a) * see * 0.5);
    if (!clear(to)) for (const k of [0.45, 0.9, 1.4, 1.9, 2.5]) { if (clear(to + k * b.side)) { to += k * b.side; break; } if (clear(to - k * b.side)) { to -= k * b.side; b.side *= -1; break; } }
    // nobody walks through anybody
    for (const o of this.of[b.kind]) if (o !== b && o.on) { const ox = b.pos.x - o.pos.x, oz = b.pos.z - o.pos.z, od = Math.hypot(ox, oz), min = b.kind === 'hare' ? 0.5 : 1.3; if (od < min && od > 0.01) { b.pos.x += (ox / od) * (min - od) * dt * 3; b.pos.z += (oz / od) * (min - od) * dt * 3; } }
    const off = wrap(to - b.yaw);
    b.yaw += clamp(off, -rate * dt, rate * dt);
    b.speed += (want * (Math.abs(off) > 1.2 ? 0.45 : 1) - b.speed) * Math.min(1, dt * (want > b.speed ? 3.2 : 4.5));
    const s = b.speed * dt, x = b.pos.x + Math.sin(b.yaw) * s, z = b.pos.z + Math.cos(b.yaw) * s;
    if (this.ok(x, z) || !this.ok(b.pos.x, b.pos.z)) { b.pos.x = x; b.pos.z = z; } else { b.yaw += b.side * dt * 5; b.speed *= 1 - dt * 3; }
    return false;
  }
  /** Away from something, toward open ground. */
  private away(b: Beast, from: THREE.Vector3, far: number) {
    const a0 = Math.atan2(b.pos.x - from.x, b.pos.z - from.z);
    let best = -Infinity;
    for (const k of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
      const a = a0 + k, x = b.pos.x + Math.sin(a) * far, z = b.pos.z + Math.cos(a) * far;
      const s = this.room(x, z, 4) + (this.ok(x, z) ? 1 : 0) + (this.ok((x + b.pos.x) / 2, (z + b.pos.z) / 2) ? 0.7 : 0) - Math.abs(k) * 0.35 - Math.max(0, Math.hypot(x - this.middle.x, z - this.middle.z) - this.far) * 0.1;
      if (s > best) { best = s; b.goal.set(x, 0, z); }
    }
  }
  private face(b: Beast, at: THREE.Vector3, rate: number, dt: number) { b.yaw += clamp(wrap(Math.atan2(at.x - b.pos.x, at.z - b.pos.z) - b.yaw), -rate * dt, rate * dt); }

  // ---------------------------------------------------------------- each frame

  update(dt: number, real: number, you: Watched) {
    if (!this.active) return;
    this.you = you;
    this.clock += dt;
    // how you seem to them
    const p = you.feet;
    if (p && real > 0) {
      const v = Math.min(14, Math.hypot(p.x - this.was.x, p.y - this.was.y, p.z - this.was.z) / real);
      this.pace += (v - this.pace) * Math.min(1, real * 4);
      this.calm = this.pace > 1.3 || you.huge ? 0 : this.calm + real;
      this.was.copy(p);
    }
    you.hands.forEach((h, i) => { if (!h || real <= 0) { this.handStill[i] = 0; return; } this.handStill[i] = this.handWas[i].distanceTo(h) / real > 0.8 ? 0 : this.handStill[i] + real; this.handWas[i].copy(h); });
    if (dt <= 0) { return; }
    for (let i = this.noises.length - 1; i >= 0; i--) if ((this.noises[i].t += dt) > 1.6) this.noises.splice(i, 1);
    if (this.noises.length && p && this.noises.some((n) => n.at.distanceTo(p) < 25)) this.calm = 0;
    this.think(dt);
    for (const b of this.beasts) {
      if (!b.on) continue;
      b.since += dt; b.t -= dt;
      if (b.mood === 'thrown') this.tumble(b, dt);
      else if (b.kind === 'deer') this.deer(b, dt);
      else if (b.kind === 'wolf') this.wolf(b, dt);
      else if (b.kind === 'hare') this.hare(b, dt);
      else this.bird(b, dt);
    }
    this.pose(dt);
  }

  private tumble(b: Beast, dt: number) {
    b.vel.y -= 20 * dt; b.pos.addScaledVector(b.vel, dt);
    b.turn.premultiply(this.q.setFromAxisAngle(this.w.copy(b.spin).normalize(), Math.min(9, b.spin.length()) * dt));
    const y = this.stage.ground(b.pos.x, b.pos.z);
    if (b.pos.y > y || b.vel.y > 0) return;
    b.pos.y = y; b.vel.multiplyScalar(0.4); b.vel.y = 0; b.speed = 0;
    this.stage.fx.dust(b.pos, 0.6);
    if (!this.ok(b.pos.x, b.pos.z)) this.spot(b.goal, b.pos, 2, 16, 2); else this.away(b, this.v.copy(b.pos).addScaledVector(b.spin, 1), 20);
    this.be(b, 'flee', 5);
    if (b.kind === 'bird') this.rise(this.flocks[b.i < 9 ? 0 : 1], b.i < 9 ? 0 : 1);
  }

  /** What the herd, the pack and the flocks want to do next. */
  private think(dt: number) {
    const { herd, pack, you } = this;
    // --- the herd moves on when the grass is short. If somebody has been standing still for a while, one of them may be curious
    if ((herd.t -= dt) < 0 && this.of.deer[0].on) {
      herd.t = 25 + Math.random() * 30;
      this.spot(herd.at, herd.at, 10, 30, this.bounds ? 4 : 8, 14);
      if (Math.hypot(herd.at.x - this.middle.x, herd.at.z - this.middle.z) > this.far) this.spot(herd.at, this.middle, 20, this.far * 0.7, 6, 14);
      for (const b of this.of.deer) if (b.mood === 'graze') { this.spot(b.goal, herd.at, 1, 8, 3); this.be(b, 'walk', Math.random() * 3); }
    }
    if (you.feet && this.calm > 5 && (herd.brave -= dt) < 0 && !this.of.deer.some((b) => b.mood === 'come' || b.mood === 'greet')) {
      herd.brave = 9;
      let who: Beast | null = null, bd = 30;
      for (const b of this.of.deer) { const d = b.pos.distanceTo(you.feet); if (b.on && b.role !== 'stag' && d < bd && (b.mood === 'graze' || b.mood === 'watch')) { bd = d; who = b; } }
      if (who) this.be(who, 'come', 40);
    }
    // --- the pack
    pack.t -= dt; pack.shy -= dt;
    if (this.of.wolf[0].on) {
      const w0 = this.of.wolf[0];
      if (pack.mood === 'prowl' && pack.t < 0) {
        // who is about? A rabbit in the open is best
        let best: Beast | null = null, bs = 95;
        for (const b of [...this.of.hare, ...this.of.deer]) { if (!b.on || b.mood === 'hidden' || b.mood === 'caught') continue; const s = b.pos.distanceTo(w0.pos) + (b.kind === 'deer' ? -8 + Math.random() * 30 : Math.random() * 20) + (you.feet && b.pos.distanceTo(you.feet) < 9 ? 40 : 0); if (s < bs) { bs = s; best = b; } }
        if (best) { pack.prey = best; pack.mood = 'stalk'; pack.t = 40; } else { pack.t = 12; if (Math.random() < 0.4) this.sing(); }
      }
      const q = pack.prey;
      if (pack.mood === 'stalk' && q) {
        const near = Math.min(...this.of.wolf.map((w) => w.pos.distanceTo(q.pos)));
        if (q.mood === 'hidden') this.giveUp(); else if (near < (q.kind === 'hare' ? 9.5 : 11) || q.mood === 'flee') { pack.mood = 'chase'; pack.t = 9; w0 && this.stage.fx.sfx.at(w0.pos).growl(0.7); } else if (pack.t < 0) this.giveUp();
      } else if (pack.mood === 'chase' && (pack.t < 0 || !q || q.mood === 'hidden')) this.giveUp();
      else if (pack.mood === 'howl' && pack.t < 0) { pack.mood = 'prowl'; pack.t = 35 + Math.random() * 45; }
      else if (pack.mood === 'off' && pack.t < 0) { this.letGo(true); pack.mood = 'prowl'; pack.t = 60 + Math.random() * 50; }
    }
    // --- a dove may come to an open hand
    if (!this.perch && you.feet && this.calm > 4 && this.of.bird[0].on && land.now.id !== 'cinder') for (let i = 0; i < 2; i++) {
      const o = you.poses[i];
      if (!you.hands[i] || !o || o.up.y < 0.55 || o.open < 1.4 || this.handStill[i] < 1.8) continue;
      let who: Beast | null = null, bd = 45;
      for (const b of this.of.bird.slice(0, 9)) { const d = b.pos.distanceTo(you.hands[i]!); if ((b.mood === 'graze' || b.mood === 'air') && d < bd) { bd = d; who = b; } }
      if (who) { this.perch = { b: who, hand: i }; who.vel.set(0, 3, 0); this.be(who, 'land', 16); break; }
    }
    // --- the flocks
    this.flocks.forEach((f, k) => {
      const mine = this.of.bird.slice(k * 9, k * 9 + 9);
      if (!mine[0].on) return;
      f.t -= dt;
      if ((f.call -= dt) < 0) { f.call = 5 + Math.random() * 10; this.stage.fx.sfx.at(mine[0].pos).chirp(k ? 0 : land.now.id === 'cinder' ? 0 : 1); }
      if (f.up) {
        f.a += dt * 0.55;
        if (f.t < 0) { this.spot(f.next, this.middle, this.bounds ? 3 : 10, this.far * 0.75, 4, 15); f.at.copy(f.next); f.up = false; f.t = 35 + Math.random() * 40; for (const b of mine) if (b.mood === 'air') { this.spot(b.goal, f.at, 0.4, 4, 1); this.be(b, 'land', 12); } }
      } else if (f.t < 0) this.rise(f, k);
    });
  }
  private giveUp() {
    const p = this.pack;
    p.prey = null; p.mood = 'howl'; p.t = 7;
    this.sing();
  }
  /** Heads up, one after the other. */
  private sing() { this.of.wolf.forEach((w, i) => { if (!w.on || w.mood === 'flee' || w.mood === 'thrown') return; this.be(w, 'howl', 6); this.stage.after(0.8 + i * 1.3, () => { if (w.mood === 'howl') this.stage.fx.sfx.at(w.pos).howl(1.05 - i * 0.12); }); }); }
  /** The rabbit is dropped (and off it goes), or, if they got clean away, it is another rabbit that comes out of the hole next time. */
  private letGo(gone = false) {
    const q = this.pack.prey;
    this.pack.prey = null;
    if (!q || q.mood !== 'caught') return;
    q.turn.identity();
    if (gone) { q.pos.copy(q.home); this.be(q, 'hidden', 30 + Math.random() * 30); return; }
    q.goal.copy(q.home); this.be(q, 'flee', 9);
    this.stage.fx.sfx.at(q.pos).cry(0.6);
    if (this.you.feet && q.pos.distanceTo(this.you.feet) < 40) this.tell('saved', 'It let go', 'And the rabbit does not wait to thank you');
  }
  private tell(key: string, title: string, sub: string) { if (this.told.has(key)) return; this.told.add(key); this.onNote(title, sub); }

  private deer(b: Beast, dt: number) {
    const fear = this.threat(b, this.o), p = this.you.feet;
    let low = 0, look = 0, ears = 0;
    if (b.mood !== 'flee' && fear < 1) {
      if (b.since > 0.2 || fear < 0.6) {
        if (!this.of.deer.some((o) => o.mood === 'flee')) this.stage.fx.sfx.at(b.pos).snort();
        // one runs, all run
        for (const o of this.of.deer) if (o.on && o.mood !== 'thrown' && o.mood !== 'flee' && o.pos.distanceTo(b.pos) < 26) { this.away(o, this.o, 34); this.be(o, 'flee', 3.5 + Math.random() * 1.5); }
        this.herd.t = 9; this.herd.brave = 16;
      }
    }
    switch (b.mood) {
      case 'flee':
        if (fear < 1.3 && b.since > 0.8) { this.away(b, this.o, 34); b.since = 0; b.t = Math.max(b.t, 2.5); }
        if (this.go(b, b.role === 'fawn' ? 8.6 : 9.6, dt, 3.4) || b.t < 0) { this.be(b, 'watch', 2.5 + Math.random() * 3); this.herd.at.lerp(b.pos, 0.5); if (!this.ok(this.herd.at.x, this.herd.at.z)) this.herd.at.copy(b.pos); }
        ears = -0.6;
        break;
      case 'walk': if (b.t < 0 && (this.go(b, b.role === 'fawn' ? 1.5 : 1.25, dt) || b.since > 30)) this.be(b, 'graze', 4 + Math.random() * 9); low = 0.25; break;
      case 'watch':
        b.speed *= 1 - Math.min(1, dt * 5);
        look = clamp(wrap(Math.atan2(this.o.x - b.pos.x, this.o.z - b.pos.z) - b.yaw), -1.3, 1.3); ears = 1;
        if (b.t < 0 && fear > 1.5) this.be(b, 'graze', 5 + Math.random() * 8); else if (b.t < 0) b.t = 0.6;
        break;
      case 'come': case 'greet': {
        if (!p || this.calm < 0.1 || b.t < 0) { this.spot(b.goal, this.herd.at, 1, 7, 2); this.be(b, 'walk'); break; }
        // up to an arm's length away, straight in front of whoever it is
        const d = Math.hypot(b.pos.x - p.x, b.pos.z - p.z), stop = 1.35 + b.size * 0.25;
        this.v.set(b.pos.x - p.x, 0, b.pos.z - p.z).normalize();
        b.goal.copy(p).addScaledVector(this.v, stop);
        ears = 1;
        if (b.mood === 'come') {
          // three steps, then a look
          const pause = (b.since % 5.5) > 3.6 && d < 14 && d > 2.6;
          if (pause) b.speed *= 1 - Math.min(1, dt * 5); else if (this.go(b, d > 9 ? 1.5 : 0.8, dt, 1.8) || d < stop + 0.12) { this.be(b, 'greet', 16 + Math.random() * 10); this.tell('deer', 'It trusts you', 'Hold out a hand, and keep still'); }
          low = pause ? 0 : 0.2;
        } else {
          b.speed *= 1 - Math.min(1, dt * 6);
          this.face(b, p, 1.6, dt);
          low = 0.28;
          const h = this.reach(b, 1.15);
          if (h) { this.w.subVectors(h, b.pos); look = clamp(wrap(Math.atan2(this.w.x, this.w.z) - b.yaw), -0.7, 0.7); low = clamp((1.55 * b.size - this.w.y) / (1.5 * b.size), 0.05, 0.75); if (Math.random() < dt * 3) this.stage.onHaptic(0.12, 40); if (Math.random() < dt * 2.5) this.stage.fx.sparks(h, VOLT, 1, 0.8); }
          else if (d > 3.2) this.be(b, 'come', b.t);
        }
        break;
      }
      default: {
        b.speed *= 1 - Math.min(1, dt * 5);
        // head down for a while, then up to look round; one step, and down again. The stag looks longest
        const cyc = (this.clock * 0.11 + b.i * 0.37) % 1, up = cyc > (b.role === 'stag' ? 0.55 : 0.8) || fear < 1.7;
        low = up ? 0 : 1; ears = up ? 1 : 0.2;
        if (up) look = fear < 2.2 ? clamp(wrap(Math.atan2(this.o.x - b.pos.x, this.o.z - b.pos.z) - b.yaw), -1.3, 1.3) : Math.sin(this.clock * 0.5 + b.i * 2) * 0.7;
        if (b.t < 0) { this.spot(b.goal, b.role === 'fawn' ? this.of.deer[1].pos : this.herd.at, 1, 8, 2.5); this.be(b, 'walk'); }
      }
    }
    b.low += (low - b.low) * Math.min(1, dt * (b.mood === 'flee' ? 8 : 2.4)); b.look += (look - b.look) * Math.min(1, dt * 3.5); b.ears += (ears - b.ears) * Math.min(1, dt * 7);
  }
  /** A hand held out where this animal could put its nose in it. */
  private reach(b: Beast, far: number) {
    for (let i = 0; i < 2; i++) { const h = this.you.hands[i]; if (h && this.handStill[i] > 0.25 && Math.hypot(h.x - b.pos.x, h.z - b.pos.z) < far + 0.35 * b.size && h.y - b.pos.y < 1.9 && h.y > b.pos.y + 0.15) return h; }
    return null;
  }

  private wolf(b: Beast, dt: number) {
    const pack = this.pack, fear = this.threat(b, this.o), q = pack.prey, p = this.you.feet;
    let low = 0.3, look = 0, ears = 0.5, crouch = 0, jaw = 0;
    const bold = b.mood === 'chase' ? 0.42 : b.mood === 'carry' ? 0.3 : 1;
    if (b.mood !== 'flee' && b.mood !== 'snarl' && fear < bold) {
      const near = !!p && this.o.distanceTo(p) < 0.5 && this.pace < 5 && !this.you.huge;
      if (b.mood === 'carry') this.letGo();
      // it shows you its teeth first, if there is time for that
      if (near && fear > 0.45 && b.mood !== 'chase' && pack.shy < 0) { this.be(b, 'snarl', 1.6); this.stage.fx.sfx.at(b.pos).growl(1.4); pack.shy = 9; }
      else { this.away(b, this.o, 40); this.be(b, 'flee', 4.5); if (pack.mood !== 'off') { pack.prey = null; pack.mood = 'prowl'; pack.t = Math.max(pack.t, 35); } }
    }
    // each does what the pack does, in its own time
    if (b.mood !== 'flee' && b.mood !== 'snarl' && b.mood !== 'carry' && b.mood !== pack.mood && pack.mood !== 'off' && !(b.mood === 'howl' && b.t > 0)) this.be(b, pack.mood);
    switch (b.mood) {
      case 'flee': if (this.go(b, 8.5, dt, 3.6) || b.t < 0) { this.be(b, 'prowl'); pack.at.copy(b.pos); } ears = -1; low = 0.35; break;
      case 'snarl': b.speed *= 1 - Math.min(1, dt * 6); if (p) this.face(b, p, 5, dt); jaw = 0.5 + Math.sin(this.clock * 30) * 0.12; crouch = 0.6; ears = -1; low = 0.45; if (b.t < 0) { this.away(b, this.o, 36); this.be(b, 'flee', 4); } break;
      case 'howl': b.speed *= 1 - Math.min(1, dt * 4); { const k = smoothstep(b.since, 0.5 + b.i * 0.5, 1.4 + b.i * 0.5) * (1 - smoothstep(b.since, 4.6, 5.6)); low = -0.85 * k; jaw = 0.55 * k; ears = -0.7 * k; } break;
      case 'stalk':
        if (!q) break;
        { const d = b.pos.distanceTo(q.pos), a = Math.atan2(b.pos.x - q.pos.x, b.pos.z - q.pos.z) + (b.i - 1) * 0.35; b.goal.set(q.pos.x + Math.sin(a) * 3, 0, q.pos.z + Math.cos(a) * 3); this.go(b, d > 26 ? 3.4 : 1.3, dt); crouch = d > 26 ? 0.2 : 1; low = 0.5; ears = 1; }
        break;
      case 'chase':
        if (!q) break;
        b.goal.copy(q.pos).addScaledVector(this.v.set(Math.sin(q.yaw), 0, Math.cos(q.yaw)), Math.min(4, q.speed * 0.3)); this.go(b, 10.4 - b.i * 0.5, dt, 3.8);
        low = 0.35; ears = -0.4; jaw = 0.25;
        if (b.pos.distanceTo(q.pos) < (q.kind === 'hare' ? 0.95 : 1.7) && b.since > 1.2) {
          if (q.kind === 'hare') { this.be(q, 'caught'); this.be(b, 'carry', 14); pack.mood = 'off'; pack.t = 14; this.away(b, p ?? this.middle, 60); this.stage.fx.dust(q.pos, 0.5); this.stage.fx.sfx.at(q.pos).cry(0.5); for (const o of this.of.wolf) if (o !== b && o.on && o.mood !== 'thrown') { o.goal.copy(b.goal); this.be(o, 'flee', 7); } }
          else { // a hoof in the ribs
            this.toss(b, this.v.subVectors(b.pos, q.pos).setY(0).setLength(6).setY(5)); this.stage.fx.sfx.at(b.pos).bump(); pack.prey = null; pack.mood = 'prowl'; pack.t = 60; for (const o of this.of.wolf) if (o !== b && o.on && o.mood !== 'thrown') { this.away(o, q.pos, 34); this.be(o, 'flee', 4); }
          }
        }
        break;
      case 'carry':
        if (this.go(b, 5.2, dt, 3)) this.away(b, p ?? this.middle, 30);
        low = 0.05; jaw = 0.45;
        if (b.t < 0) this.be(b, 'prowl');
        break;
      default: {
        // in a file along the edge of the trees, the first one choosing the way
        const first = b.i === 0;
        if (first) { if (this.go(b, 1.9, dt, 1.8) || b.since > 28) { b.since = 0; this.spot(b.goal, this.middle, 48, this.far, 3, 34); } }
        else { const o = this.of.wolf[b.i - 1], d = b.pos.distanceTo(o.pos); b.goal.copy(o.pos).addScaledVector(this.v.set(Math.sin(o.yaw), 0, Math.cos(o.yaw)), -1.4); this.go(b, d > 12 ? 5 : d > 3.2 ? 2.4 : d > 1.9 ? 1.8 : 0.4, dt); }
        look = Math.sin(this.clock * 0.7 + b.i * 2) * 0.35; low = 0.35;
      }
    }
    const k = Math.min(1, dt * 5);
    b.low += (low - b.low) * k; b.look += (look - b.look) * k; b.ears += (ears - b.ears) * k; b.crouch += (crouch - b.crouch) * k; b.jaw += (jaw - b.jaw) * Math.min(1, dt * 14);
  }

  private hare(b: Beast, dt: number) {
    if (b.mood === 'caught') return;
    if (b.mood === 'hidden') { b.pos.copy(b.home); if (b.t < 0 && this.threat(b, this.o) > 1.6) { this.spot(b.goal, b.home, 0.8, 6, 2); this.be(b, 'walk'); b.crouch = 1; } return; }
    const fear = this.threat(b, this.o);
    let ears = 1, look = 0, low = 0;
    b.crouch = Math.max(0, b.crouch - dt * 3);
    if (b.mood !== 'flee' && fear < 1) { b.goal.copy(b.home); this.be(b, 'flee', 12); }
    // they get about in hops: all the way is made in the air
    const hop = (speed: number, rate: number) => {
      b.phase += dt * rate; const f = b.phase % 1, air = f < 0.62 ? 1 : 0;
      const there = this.go(b, speed * air * 1.6, dt, 7);
      if (!air) b.speed *= 1 - Math.min(1, dt * 14);
      b.pitch = f < 0.62 ? Math.cos((f / 0.62) * Math.PI) * -0.42 : 0;
      b.vel.y = f < 0.62 ? Math.sin((f / 0.62) * Math.PI) : 0;
      return there;
    };
    if (b.mood === 'flee') {
      ears = -1;
      // down the hole, or, if whatever it is stands in the way, round it
      const there = hop(10.2, 3.1);
      if (b.pos.distanceTo(b.home) < 0.7) { this.be(b, 'hidden', 7 + Math.random() * 14); this.stage.fx.dust(b.home, 0.4); b.speed = 0; return; }
      if (there || b.t < 0) this.be(b, 'graze', 4);
    } else if (b.mood === 'walk') { if (hop(2.1, 1.7) || b.since > 12) this.be(b, 'graze', 2 + Math.random() * 7); }
    else {
      b.speed = 0; b.pitch *= 1 - Math.min(1, dt * 8); b.vel.y = 0;
      const cyc = (this.clock * 0.16 + b.i * 0.31) % 1, up = cyc > 0.72 || fear < 1.7;
      // up on its hind legs for a look
      b.pitch += ((up ? -0.75 : 0.05) - b.pitch) * Math.min(1, dt * 7);
      low = up ? -0.5 : 0.7; look = up ? Math.sin(this.clock * 1.7 + b.i) * 0.6 : 0;
      if (b.t < 0 && !up) { this.spot(b.goal, b.home, 0.8, 7, 2); this.be(b, 'walk'); }
    }
    const k = Math.min(1, dt * 9);
    b.low += (low - b.low) * k; b.look += (look - b.look) * k; b.ears += (ears - b.ears) * k;
  }

  /** Up, all of them at once. */
  private rise(f: Wildlife['flocks'][number], k: number) {
    if (f.up) return;
    f.up = true; f.t = 14 + Math.random() * 14; f.r = this.bounds ? 9 : 13 + Math.random() * 9; f.h = this.bounds ? 9 : 11 + Math.random() * 8;
    const mine = this.of.bird.slice(k * 9, k * 9 + 9);
    this.stage.fx.sfx.at(mine[0].pos).flutter();
    for (const b of mine) if (b.on && b.mood !== 'air' && b.mood !== 'thrown' && this.perch?.b !== b) { this.be(b, 'air'); b.vel.set((Math.random() - 0.5) * 4, 4 + Math.random() * 2.5, (Math.random() - 0.5) * 4); b.turn.identity(); }
  }
  private bird(b: Beast, dt: number) {
    const k = b.i < 9 ? 0 : 1, f = this.flocks[k], P = this.perch?.b === b ? this.perch : null;
    let low = 0;
    if (P) {
      // to a hand held out
      const o = this.you.poses[P.hand], h = this.you.hands[P.hand], fine = !!h && !!this.you.feet && this.calm > 0.1 && this.handStill[P.hand] > 0.15 && (!o || (o.up.y > 0.25 && o.open > 1.1));
      if (!fine || (b.mood === 'perch' && b.t < 0)) { this.perch = null; this.be(b, 'air'); b.vel.set(Math.random() - 0.5, 3.5, Math.random() - 0.5); this.stage.fx.sfx.at(b.pos).flutter(); return; }
      if (o) b.goal.copy(o.palm).addScaledVector(o.up, 0.03); else b.goal.copy(h).setY(h.y + 0.05);
      if (b.mood === 'perch') {
        b.pos.copy(b.goal); b.pitch = 0; b.vel.set(0, 0, 0);
        this.face(b, this.w.copy(this.you.head).sub(b.pos).applyAxisAngle(THREE.Object3D.DEFAULT_UP, 0.9 + Math.sin(this.clock * 0.4) * 0.5).add(b.pos), 2, dt);
        const cyc = (this.clock * 0.35) % 1; low = cyc < 0.3 ? Math.max(0, Math.sin(cyc * 6.283 * 5)) * 0.8 : 0;
        if (low > 0.6 && Math.random() < dt * 14) this.stage.onHaptic(0.1, 20);
        b.look += ((cyc > 0.5 ? Math.sign(Math.sin(this.clock * 2.1)) * 0.7 : 0) - b.look) * Math.min(1, dt * 14);
        b.low += (low - b.low) * Math.min(1, dt * 20);
        return;
      }
    }
    if (b.mood === 'air' || b.mood === 'land') {
      if (b.mood === 'air') {
        if (!f.up) { this.spot(b.goal, f.at, 0.4, 4, 1); this.be(b, 'land', 12); }
        // round and round together, each a little out of line
        const n = b.i * 2.4, a = f.a + Math.sin(this.clock * 0.6 + n) * 0.28;
        this.w.set(f.at.x + Math.cos(a) * f.r + Math.sin(n * 3) * 2.6, f.at.y + f.h + Math.sin(this.clock * 0.9 + n) * 1.8, f.at.z + Math.sin(a) * f.r + Math.cos(n * 3) * 2.6);
      } else this.w.copy(b.goal);
      const d = this.v.subVectors(this.w, b.pos), far = d.length(), v = b.mood === 'land' ? Math.min(7.5, 1.1 + far * 1.4) : Math.min(11, 4 + far);
      b.vel.lerp(d.multiplyScalar(v / Math.max(0.01, far)), Math.min(1, dt * (b.mood === 'land' ? 3 : 1.7)));
      b.pos.addScaledVector(b.vel, dt);
      const g = this.stage.ground(b.pos.x, b.pos.z);
      if (b.pos.y < g) b.pos.y = g;
      if (Math.hypot(b.vel.x, b.vel.z) > 0.5) b.yaw += clamp(wrap(Math.atan2(b.vel.x, b.vel.z) - b.yaw), -5 * dt, 5 * dt);
      b.phase += dt * (b.vel.y > 0.6 ? 7.5 : b.mood === 'land' && far < 3 ? 8 : 4.2);
      if (b.mood === 'land' && far < 0.12) { this.be(b, P ? 'perch' : 'graze', P ? 25 : 1 + Math.random() * 3); b.pos.copy(this.w); if (P) { this.stage.onHaptic(0.25, 40); this.stage.fx.sfx.at(b.pos).chirp(1); this.tell('dove', 'It likes you', 'Keep that hand still'); } }
      if (b.mood === 'land' && b.t < 0) this.be(b, 'air');
      b.speed = 1;
    } else {
      b.speed = Math.max(0, b.speed - dt * 5); b.pitch = 0;
      if (b.pos.y - this.stage.ground(b.pos.x, b.pos.z) < 1) b.pos.y = this.stage.ground(b.pos.x, b.pos.z);
      const fear = this.threat(b, this.o);
      if (fear < 1) { f.at.copy(b.pos); this.rise(f, k); return; }
      // peck, peck, a few quick steps
      const cyc = (this.clock * 0.5 + b.i * 0.29) % 1;
      low = cyc < 0.5 ? Math.max(0, Math.sin(cyc * 6.283 * 3)) : 0;
      b.look += ((cyc > 0.6 ? Math.sign(Math.sin(this.clock * 1.3 + b.i * 5)) * 0.8 : 0) - b.look) * Math.min(1, dt * 14);
      if (b.t < 0) { b.t = 1.5 + Math.random() * 4; this.spot(b.goal, f.at, 0.4, 4.5, 1); }
      const d = Math.hypot(b.goal.x - b.pos.x, b.goal.z - b.pos.z);
      if (d > 0.2 && cyc > 0.5) { this.face(b, b.goal, 6, dt); b.pos.x += Math.sin(b.yaw) * dt * 0.7; b.pos.z += Math.cos(b.yaw) * dt * 0.7; }
    }
    b.low += (low - b.low) * Math.min(1, dt * 20);
  }

  // ---------------------------------------------------------------- how they look doing it

  private joint(out: THREE.Matrix4, on: THREE.Matrix4, x: number, y: number, z: number, a = 0, b = 0, c = 0, k = 1) {
    return out.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(a, b, c, 'YXZ')), this.s.setScalar(k)).premultiply(on);
  }
  private pose(dt: number) {
    const head = this.you.head;
    for (const kind of Object.keys(this.herds) as Kind[]) {
      const herd = this.herds[kind], all = this.of[kind];
      let n = 0; this.o.set(0, 0, 0);
      for (const b of all) if (b.on) { this.o.add(b.pos); n++; }
      if (!n) { herd.mesh.visible = false; continue; }
      this.o.divideScalar(n);
      let r = 0, near = Infinity;
      for (const b of all) if (b.on) { r = Math.max(r, b.pos.distanceTo(this.o)); near = Math.min(near, b.pos.distanceTo(head)); }
      // too far off to be made out, over a table everything is close
      herd.mesh.visible = !!this.bounds || near < (kind === 'bird' ? 120 : kind === 'hare' ? 60 : 150);
      herd.mesh.castShadow = !!this.bounds || near < 45;
      for (const b of all) if (b.on) { if (kind === 'deer' || kind === 'wolf') this.quad(b, dt); else if (kind === 'hare') this.small(b); else this.wings(b); }
      if (herd.mesh.visible) { herd.thin(herd.count, near > (kind === 'bird' || kind === 'hare' ? 9 : 16)); herd.done(this.o, r + 3); }
    }
  }
  private at(b: Beast, lift: number, pitch: number, roll = 0) {
    this.q.setFromEuler(this.e.set(pitch, b.yaw, roll, 'YXZ')).premultiply(b.turn);
    return this.root.compose(this.v.set(b.pos.x, b.pos.y + lift, b.pos.z), this.q, this.s.setScalar(b.size));
  }

  /** Deer and wolves: four legs, walking or galloping, and a neck that can reach the grass. */
  private quad(b: Beast, dt: number) {
    const B = BUILD[b.kind as 'deer' | 'wolf'], H = this.herds[b.kind], L = H.limbs, g = this.stage, deer = b.kind === 'deer';
    if (b.mood !== 'thrown') b.turn.slerp(this.q.identity(), Math.min(1, dt * 6));
    // the ground under both ends of it
    const s = Math.sin(b.yaw), c = Math.cos(b.yaw), h = B.half * b.size;
    let tilt = 0;
    if (b.mood !== 'thrown') { const a = g.ground(b.pos.x + s * h, b.pos.z + c * h), z = g.ground(b.pos.x - s * h, b.pos.z - c * h); b.pos.y += ((a + z) / 2 - b.pos.y) * Math.min(1, dt * 14); tilt = -Math.atan2(a - z, 2 * h); }
    b.pitch += (clamp(tilt, -0.6, 0.6) - b.pitch) * Math.min(1, dt * 8);
    const v = b.speed / b.size, run = smoothstep(v, 3.2, 6.5), go = smoothstep(v, 0.05, 0.8);
    b.phase = (b.phase + (v * dt) / lerp(B.stride[0], B.stride[1], run)) % 1;
    const w = b.phase * Math.PI * 2, bound = Math.max(0, Math.sin(w)) * run, bow = Math.max(0, b.low) * (deer ? 0.13 : 0.05) * (1 - run);
    const lift = bound * B.leap * b.size - b.crouch * 0.13 * b.size, rock = Math.cos(w) * (deer ? 0.17 : 0.13) * run;
    this.at(b, lift, b.pitch);
    const breath = 1 + Math.sin(this.clock * (2 + run * 9) + b.i) * 0.008;
    this.joint(this.body, this.root, 0, B.mid + Math.abs(Math.cos(w * 2)) * 0.012 * go, 0, rock + bow, 0, Math.sin(w) * 0.02 * go * (1 - run)).scale(this.s.set(breath, breath, 1));
    const put = (name: string, m: THREE.Matrix4) => H.put(b.i, L.indexOf(name), m);
    put('body', this.body);
    // --- neck and head
    const down = Math.max(0, b.low), up = Math.max(0, -b.low), nod = Math.sin(w * 2) * 0.05 * go * (1 - run) + rock * -0.8;
    const bend = deer ? down * 2.12 + run * 0.55 : down * 1.15 + run * 0.25 - up * 0.5 + b.crouch * 0.25, long = 1 + (deer ? down * 0.42 * (1 - run) : 0);
    this.joint(this.hold, this.body, 0, B.neck[0], B.neck[1], bend + nod - bow, b.look * 0.35, 0);
    put('neck', this.m.copy(this.hold).scale(this.s.set(1, long, 1)));
    // (where the face points is worked out from the ground, not from the neck)
    const gaze = (deer ? 0.12 + down * 1.05 : 0.05 + down * 0.35 - up * 1.05) - (bend + nod) + (b.mood === 'graze' && deer && down > 0.8 ? Math.sin(this.clock * 7 + b.i) * 0.05 : 0);
    this.joint(this.skull, this.hold, 0, B.tip[0] * long, B.tip[1], gaze - rock, b.look * 0.75, 0);
    put('head', this.skull);
    if (deer) put('horns', b.role === 'stag' ? this.skull : this.none);
    else put('jaw', this.joint(this.m, this.skull, 0, 0, 0, b.jaw));
    const flick = Math.sin(this.clock * 1.3 + b.i * 4) > 0.96 ? Math.sin(this.clock * 40) * 0.25 : 0;
    for (const e of [1, -1]) put(e > 0 ? 'earL' : 'earR', this.joint(this.m, this.skull, 0, 0, 0, deer ? 0 : -0.25 * Math.max(0, -b.ears), (deer ? 0.55 : 0.3) * -e * Math.max(0, -b.ears) * -1 + flick * e, (deer ? 0.35 : 0.3) * -e * Math.max(0, -b.ears) + (deer ? 0.25 * e * Math.max(0, b.ears) : 0)));
    // --- tail
    const wag = Math.sin(this.clock * (deer ? 9 : 3) + b.i) * (deer ? 0.25 : 0.14);
    put('tail', this.joint(this.m, this.body, 0, B.tail[0], B.tail[1], deer ? (b.mood === 'flee' ? 2.5 : 0.15) : run * 0.9 - b.crouch * 0.1 + (b.mood === 'howl' ? 0.3 : 0), 0, wag));
    // --- legs. Walking, each in its turn; at a gallop, the front pair and then the back
    for (const [name, lower, side, z, off, dash] of [['foreL', 'shinL', 1, 0, 0, 0], ['foreR', 'shinR', -1, 0, 0.5, 0.1], ['hindL', 'shankL', 1, 1, 0.75, 0.5], ['hindR', 'shankR', -1, 1, 0.25, 0.6]] as const) {
      const J = z ? B.hind : B.fore, a = w + lerp(off, dash, run) * Math.PI * 2;
      let hip = -Math.sin(a) * lerp(0.42, 0.85, run) * go - (z ? -0.1 : 0.1) * run, knee = Math.max(0, Math.cos(a)) * lerp(0.75, 1.5, run) * go;
      hip -= rock + bow * 1.0;
      if (b.crouch > 0.01) { hip += b.crouch * (z ? -0.35 : 0.5); knee += b.crouch * (z ? 0.55 : -0.85); }
      if (deer && !z && b.low > 0.5) hip += (side > 0 ? -0.22 : 0.14) * b.low * (1 - go); // one foot forward to get down to it
      if (b.mood === 'thrown') { hip = Math.sin(this.clock * 13 + off * 6) * 0.8; knee = 0.7; }
      this.joint(this.hold, this.body, side * J[0], J[1], J[2], hip, 0, 0);
      put(name, this.hold);
      put(lower, this.joint(this.m, this.hold, 0, z ? B.hock[0] : -B.knee, z ? B.hock[1] : 0, z ? knee * 0.75 : knee, 0, 0));
    }
    // a rabbit, if there is one
    if (b.mood === 'carry') { const q = this.pack.prey; if (q && q.mood === 'caught') { q.pos.set(0, -0.06, 0.26).applyMatrix4(this.skull); q.yaw = b.yaw + 1.57; } }
  }

  private small(b: Beast) {
    const H = this.herds.hare, L = H.limbs;
    if (b.mood === 'hidden') { H.hide(b.i); return; }
    const caught = b.mood === 'caught', g = caught || b.mood === 'thrown' ? b.pos.y : this.stage.ground(b.pos.x, b.pos.z), sit = Math.max(0, -b.pitch) * (b.speed < 0.1 && b.vel.y < 0.01 ? 1 : 0), fly = b.mood === 'thrown' || caught ? 0 : Math.max(0, b.vel.y) * (b.mood === 'flee' ? 0.32 : 0.16);
    b.pos.y = g;
    if (b.mood !== 'thrown') b.turn.identity();
    this.at(b, caught ? -0.12 : fly - b.crouch * 0.3, 0);
    const put = (name: string, m: THREE.Matrix4) => H.put(b.i, L.indexOf(name), m);
    this.joint(this.body, this.root, 0, 0.15 + sit * 0.07, -sit * 0.03, caught ? 0.5 : b.pitch);
    put('body', this.body);
    const stretch = Math.min(1, fly * 4);
    this.joint(this.skull, this.body, 0, 0.075, 0.165, (caught ? 0.7 : -b.pitch * 0.9 + b.low * 0.6) + (b.mood === 'graze' && b.low > 0.4 ? Math.sin(this.clock * 16 + b.i) * 0.04 : 0), b.look);
    put('head', this.skull);
    put('ears', this.joint(this.m, this.skull, 0, 0.05, 0, -0.95 * Math.max(0, -b.ears) + Math.sin(this.clock * 2 + b.i) * 0.06, 0, 0).multiply(this.hold.makeTranslation(0, -0.05, 0)));
    put('fore', this.joint(this.m, this.body, 0, -0.035, 0.09, -stretch * 0.9 + sit * 1.1 + (caught ? 0.6 : 0)));
    put('hind', this.joint(this.m, this.body, 0, -0.05, -0.07, stretch * 1.1 + sit * 1.0 - (caught ? -0.7 : 0)));
  }

  private wings(b: Beast) {
    const H = this.herds.bird, L = H.limbs, air = b.mood === 'air' || b.mood === 'land' || b.mood === 'thrown', climb = air ? clamp(b.vel.y / 7, -0.5, 0.6) : 0;
    this.at(b, 0, air ? -climb - (b.mood === 'land' && b.pos.distanceTo(b.goal) < 1.5 ? 0.6 : 0) : 0, 0);
    const put = (name: string, m: THREE.Matrix4) => H.put(b.i, L.indexOf(name), m);
    this.joint(this.body, this.root, 0, 0.124, 0, air ? 0 : b.low * 0.75);
    put('body', this.body);
    put('head', this.joint(this.m, this.body, 0, 0.055 + (air ? -0.02 : 0), 0.095, air ? 0 : b.low * 0.6, b.look * (air ? 0 : 1)));
    // beating, with a glide now and then
    const glide = air && b.vel.y < 0.4 && Math.sin(this.clock * 0.9 + b.i * 1.7) > 0.35, flap = glide ? 0.16 : Math.sin(b.phase * 6.283) * 0.95 + 0.15;
    for (const e of [1, -1]) {
      this.joint(this.m, this.body, e * 0.045, 0.035, 0.035, 0, air ? 0 : e * 1.42, air ? e * flap : -e * 0.12);
      if (!air) this.m.scale(this.s.set(0.62, 1, 0.7));
      put(e > 0 ? 'wingL' : 'wingR', this.m);
    }
  }
}
