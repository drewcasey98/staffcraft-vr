import * as THREE from 'three';
import type { Stage, BlastOpts } from './stage';
import type { Aim } from './spells';
import type { Piece } from './pieces';
import { TILE } from './atlas';
import { Wedge } from './slice';
import { CLOUD, FLAME, GLINT, SPLASH, STREAK } from './effects';
import { Gather } from './gather';
import { Ride } from './ride';
import { recolor } from './dye';
import { flowMaterial, orbGeometry, type FlowStyle, type Ribbon, type Stream, type StreamOpts } from './flow';

/**
 * The four elements. Each has ten moves (water and earth have one more, to ride), and every move is one of a handful
 * of shapes (a bolt, a stream, a wave along the ground...) dressed in its
 * element: fire burns, water shoves and freezes, earth raises stone, air throws.
 */
export type Element = 'fire' | 'water' | 'earth' | 'air';
type Kind = 'bolt' | 'stream' | 'slash' | 'wave' | 'wall' | 'zone' | 'nova' | 'hurl' | 'vortex' | 'rain' | 'shield' | 'fly' | 'lightning' | 'pull' | 'ride';
type P = Record<string, number>;
export interface Move { id: string; name: string; element: Element; kind: Kind; hint: string; n: P }

/** What a move needs from the player's body: a push (to fly) and whether they are in the air. */
export interface Flight {
  thrust(accel: THREE.Vector3, lift?: boolean, free?: boolean): void;
  /** Move the player along with something for this frame. */
  carry(vel: THREE.Vector3, grip: number, cost: number, drift?: boolean): boolean;
  brake(k: number): void;
  readonly velocity: THREE.Vector3;
  readonly rideable: boolean;
  readonly flying: boolean;
  readonly grounded: boolean;
}

export const ELEMENT_INFO: Record<Element, { name: string; color: string; hint: string }> = {
  fire: { name: 'Fire', color: '#ff6a1a', hint: 'Burn, blast and fly' },
  water: { name: 'Water', color: '#3fa8ff', hint: 'Flow, freeze and sweep away' },
  earth: { name: 'Earth', color: '#c79352', hint: 'Raise stone and shake the ground' },
  air: { name: 'Air', color: '#dff4ff', hint: 'Throw, lift and ride the wind' },
};

const m = (element: Element, id: string, name: string, kind: Kind, hint: string, n: P): Move => ({ id, name, element, kind, hint, n });

export const MOVES: Move[] = [
  // ---------------------------------------------------------------- fire
  m('fire', 'ember', 'Ember Shot', 'bolt', 'A fast bolt of fire', { speed: 60, size: 0.12, radius: 4.5, strength: 8.5, brk: 1.7, maxBreak: 10, dmg: 36 }),
  m('fire', 'jet', 'Flamethrower', 'stream', 'Hold to pour fire. Grass catches and the fire spreads on its own', { range: 16, cone: 13, push: 5, dmg: 9, thrust: 11, both: 1 }),
  m('fire', 'whip', 'Fire Whip', 'slash', 'Hold and draw a burning cut', { range: 26, budget: 50 }),
  m('fire', 'trail', 'Blazing Trail', 'wave', 'A line of fire. Dry grass catches, and the wind carries it', { len: 30, radius: 3.2, strength: 7, brk: 1, dmg: 34 }),
  m('fire', 'ring', 'Ring of Fire', 'nova', 'Flames burst out all around you', { radius: 13, strength: 12, dmg: 60, lift: 0.5, brk: 2.5 }),
  m('fire', 'pillar', 'Fire Pillar', 'zone', 'A column of flame where you point', { radius: 4, dur: 2.2, lift: 2.2, dmg: 140 }),
  m('fire', 'lance', 'Lightning Lance', 'lightning', 'Instant lightning that jumps between foes', { dmg: 130, chains: 4 }),
  m('fire', 'comet', 'Comet Fist', 'bolt', 'Hold to charge a huge fireball', { charge: 1, speed: 34, size: 0.5, radius: 10, strength: 14, brk: 4, maxBreak: 36, dmg: 150, crater: 3 }),
  m('fire', 'firestorm', 'Firestorm', 'rain', 'Fire rains from the sky', { count: 14, area: 11, dur: 2.4, size: 0.3, speed: 42, radius: 5.5, strength: 9, brk: 2, maxBreak: 8, dmg: 60 }),
  m('fire', 'cyclone', 'Wildfire Cyclone', 'vortex', 'A burning whirlwind that wanders forward', { radius: 9, dur: 6, speed: 5, rip: 1, dmg: 22 }),
  // ---------------------------------------------------------------- water
  m('water', 'bullet', 'Water Bullet', 'bolt', 'A hard shot of water', { speed: 65, size: 0.14, radius: 4, strength: 11, brk: 1.2, maxBreak: 5, dmg: 34 }),
  m('water', 'torrent', 'Torrent', 'stream', 'Hold for a jet that shoves everything back', { range: 20, cone: 11, push: 11, dmg: 7 }),
  m('water', 'wwhip', 'Water Whip', 'slash', 'Hold and draw. It cuts clean', { range: 30, budget: 60 }),
  m('water', 'spikes', 'Ice Spikes', 'wave', 'Ice erupts in a line and freezes foes', { len: 28, radius: 3, strength: 6.5, brk: 0.9, dmg: 30, spike: 1, freeze: 4 }),
  m('water', 'icewall', 'Ice Wall', 'wall', 'Raise a wall of ice where you point', { cols: 7, rows: 4 }),
  m('water', 'geyser', 'Geyser', 'zone', 'Water bursts up and leaves a pool behind', { radius: 4.5, dur: 1.6, lift: 3.2, dmg: 90 }),
  m('water', 'frost', 'Frost Breath', 'stream', 'Hold to freeze the ground, the water and your foes', { range: 14, cone: 18, push: 2.5, dmg: 5, freeze: 3 }),
  m('water', 'bubble', 'Bubble Shield', 'shield', 'A shell of water that turns attacks away', { radius: 4.2, dur: 7, guard: 0.7 }),
  m('water', 'hail', 'Hailstorm', 'rain', 'Ice falls and freezes', { count: 18, area: 12, dur: 2.6, size: 0.22, speed: 50, radius: 4, strength: 7, brk: 1.6, maxBreak: 5, dmg: 40, freeze: 2.5 }),
  m('water', 'tidal', 'Tidal Wave', 'wave', 'Heaves the lake over its banks. The low ground floods', { len: 46, step: 3, radius: 7, strength: 15, brk: 2.2, dmg: 70, width: 3, lift: 0.9 }),
  m('water', 'surf', 'Wave Rider', 'ride', 'Hold and point: a wave carries you. Point up and it freezes into a ramp', {}),
  // ---------------------------------------------------------------- earth
  m('earth', 'stone', 'Stone Shot', 'bolt', 'A heavy rock that breaks walls', { speed: 48, size: 0.22, radius: 4, strength: 9, brk: 2.4, maxBreak: 16, dmg: 44, grav: 3 }),
  m('earth', 'boulder', 'Boulder Hurl', 'hurl', 'Hold to tear a boulder out of the ground, let go to throw it', { size: 1.5 }),
  m('earth', 'rockwall', 'Rock Wall', 'wall', 'Raise a wall of stone where you point', { cols: 7, rows: 4 }),
  m('earth', 'espikes', 'Earth Spikes', 'wave', 'Stone teeth erupt in a line', { len: 28, radius: 3, strength: 7, brk: 1.2, dmg: 38, spike: 1 }),
  m('earth', 'launch', 'Stone Pillar', 'zone', 'The land itself rises. Stand on it and it lifts you', { radius: 3.2, dur: 0.5, lift: 3.5, dmg: 80, column: 1 }),
  m('earth', 'stomp', 'Quake Stomp', 'nova', 'The ground heaves and buildings come down', { radius: 15, strength: 10, dmg: 55, lift: 1.2, brk: 0 }),
  m('earth', 'guard', 'Stone Guard', 'shield', 'Circling stone that soaks up blows', { radius: 3.4, dur: 8, guard: 0.85 }),
  m('earth', 'sand', 'Sand Blast', 'stream', 'Hold for a blast of sand that scours the ground away', { range: 15, cone: 20, push: 7, dmg: 8 }),
  m('earth', 'rockfall', 'Rockfall', 'rain', 'Boulders drop from above', { count: 10, area: 9, dur: 2, size: 0.5, speed: 38, radius: 5, strength: 10, brk: 2.6, maxBreak: 12, dmg: 70, crater: 1.8 }),
  m('earth', 'fault', 'Faultline', 'wave', 'Splits the land open. Cut deep enough and water fills it', { len: 48, step: 4, radius: 6.5, strength: 11, brk: 3, dmg: 90, crater: 4.2, spike: 1 }),
  m('earth', 'slab', 'Stone Rider', 'ride', 'Hold and point: the ground you stand on flies. Let go and it hangs there', {}),
  // ---------------------------------------------------------------- air
  m('air', 'abullet', 'Air Bullet', 'bolt', 'A burst of air that throws things far', { speed: 85, size: 0.16, radius: 5, strength: 13, brk: 0, dmg: 26 }),
  m('air', 'gale', 'Gale', 'stream', 'A wind that turns attacks back and fans every flame', { range: 24, cone: 22, push: 14, dmg: 5 }),
  m('air', 'blade', 'Wind Blade', 'slash', 'Hold and draw. It cuts to the horizon', { range: 150, budget: 120 }),
  m('air', 'rider', 'Skyrider', 'fly', 'Hold and point: the wind carries you there', { accel: 20 }),
  m('air', 'updraft', 'Updraft', 'zone', 'A rising column. Stand in it to be thrown skyward', { radius: 5.5, dur: 2, lift: 4, dmg: 40 }),
  m('air', 'burst', 'Air Burst', 'nova', 'A blast of air in every direction', { radius: 16, strength: 17, dmg: 40, lift: 0.8, brk: 0 }),
  m('air', 'vacuum', 'Vacuum', 'pull', 'Hold to drag things in, let go to fling them', { radius: 18 }),
  m('air', 'twister', 'Twister', 'vortex', 'A whirlwind that tears up what it crosses', { radius: 7, dur: 6, speed: 6, rip: 1, dmg: 14 }),
  m('air', 'windwall', 'Wind Wall', 'shield', 'Whirling air that throws attacks back', { radius: 5, dur: 6, guard: 0.5 }),
  m('air', 'hurricane', 'Hurricane', 'vortex', 'A storm that swallows the village', { radius: 16, dur: 8, speed: 3.5, rip: 3, dmg: 30 }),
];

interface Shot { mesh: THREE.Object3D; vel: THREE.Vector3; age: number; el: Element; n: P; scale: number; r: number; trail: Stream; rock: boolean; rise: Rise | null }
/** A stone still on its way out of the ground: where it leaves from, and where it goes once it is up (null: wherever the hand points by then). */
interface Rise { from: THREE.Vector3; to: THREE.Vector3 | null; t: number; dur: number }
interface Zone { pos: THREE.Vector3; t: number; dur: number; el: Element; n: P; tick: number; ribs: Ribbon[]; crown: number }
interface Vortex { pos: THREE.Vector3; dir: THREE.Vector3; t: number; el: Element; n: P; tick: number; ang: number; ribs: Ribbon[]; /** Led by a hand: it goes where it is put, and lasts until it is let go. */ led?: boolean }
interface Rain { center: THREE.Vector3; t: number; made: number; el: Element; n: P }
interface Shield { pits: THREE.Vector3[]; t: number; n: P; el: Element; tick: number; mesh: THREE.Mesh | null; ribs: Ribbon[]; rocks: THREE.Mesh[] }

/** The flamethrower, which the grips and fists also fire directly. */
const JET = MOVES.find((x) => x.id === 'jet')!;
/** What each water move takes (the bender carries 100; the fountain holds 120). Streams are per second. */
const WATER_COST: Record<string, number> = { bullet: 4, torrent: 14, wwhip: 7, spikes: 14, icewall: 16, geyser: 14, frost: 9, bubble: 16, hail: 26, tidal: 48, surf: 7 };
const UP = new THREE.Vector3(0, 1, 0);
const COLOR: Record<Element, THREE.Color> = {
  fire: new THREE.Color(ELEMENT_INFO.fire.color), water: new THREE.Color(ELEMENT_INFO.water.color),
  earth: new THREE.Color(ELEMENT_INFO.earth.color), air: new THREE.Color(ELEMENT_INFO.air.color),
};
/** The flowing look each element pours, trails and spirals in. */
const STYLE: Record<Element, FlowStyle> = { fire: 'fire', water: 'water', earth: 'sand', air: 'air' };
const ROCK = TILE.earth; // raised stone uses its own tile so its own blasts can spare it
const ease = (k: number) => 1 - (1 - k) * (1 - k);

/** A rough lump of stone: every face its own shade. */
export function rockGeometry(seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const hash = (x: number, y: number, z: number) => { const s = Math.sin(Math.round(x * 50) * 12.9898 + Math.round(y * 50) * 78.233 + Math.round(z * 50) * 37.719 + seed) * 43758.5453; return s - Math.floor(s); };
  const col = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(0.7 + hash(v.x, v.y, v.z) * 0.55);
    pos.setXYZ(i, v.x, v.y * 0.82, v.z);
  }
  for (let i = 0; i < pos.count; i += 3) {
    c.set(Math.random() < 0.5 ? '#8a7460' : '#a38b6e').multiplyScalar(0.7 + Math.random() * 0.5);
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export class Bending {
  move: Move = MOVES[0];
  /** 0..1: how much of each hit is turned away while a shield is up (the game reads this). */
  guard = 0;
  /** True while the elements are the equipped powers: the casting hand then carries its element. */
  active = false;
  private held = false;
  private heldT = 0;
  private time = 0;
  private tick = 0;
  private sound = 0;
  private sip = false;
  /** Just in front of the casting hand, wherever it is by now. */
  private hand = () => { const a = this.lastAim; return a ? a.origin.clone().addScaledVector(a.dir, 0.25) : this.stage.feet.clone(); };
  private lastAim: Aim | null = null;
  private cooldown: Record<string, number> = {};
  private shots: Shot[] = [];
  private zones: Zone[] = [];
  private vortices: Vortex[] = [];
  private rains: Rain[] = [];
  private walls: Piece[][] = [];
  private draw: { origin: THREE.Vector3; first: THREE.Vector3; right: THREE.Vector3 } | null = null;
  private boulder: { piece: Piece; thrown: boolean; t: number; last: THREE.Vector3; trail: Stream | null } | null = null;
  private shield: Shield | null = null;
  private jets = new Map<string, { s: Stream; used: boolean; id: string }>();
  private whip: Stream | null = null;
  private wake: Stream | null = null;
  private pullRibs: Ribbon[] = [];
  private aura: { el: Element; ribs: Ribbon[]; flame: Stream | null; rocks: THREE.Mesh[] } | null = null;
  private orbGeo = orbGeometry(0.55);
  private shellGeo = orbGeometry(0, 0.3);
  private coreGeo = new THREE.IcosahedronGeometry(1, 1);
  private rocks = [rockGeometry(1), rockGeometry(2), rockGeometry(3)];
  /** Everything that happens before a move: where its substance comes from. */
  readonly gather: Gather;
  /** Being carried by a wave or a slab. */
  readonly ride: Ride;
  private rockMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private coreMat = { fire: new THREE.MeshBasicMaterial({ color: '#fff0c2', fog: false }), water: new THREE.MeshBasicMaterial({ color: '#c9eeff', transparent: true, opacity: 0.55, fog: false }) };
  private bubbleMat: THREE.ShaderMaterial;
  private chargeOrb: THREE.Group;
  private chargeShell: THREE.Mesh;
  private c = new THREE.Color();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();

  constructor(private stage: Stage, private flight: Flight) {
    this.gather = new Gather(stage);
    this.ride = new Ride(stage, flight, this.gather);
    this.chargeOrb = new THREE.Group();
    this.chargeShell = new THREE.Mesh(this.orbGeo, flowMaterial('fire'));
    this.chargeShell.scale.set(1.25, 1.25, 1.5);
    const core = new THREE.Mesh(this.coreGeo, this.coreMat.fire);
    core.scale.setScalar(0.5);
    this.chargeOrb.add(this.chargeShell, core);
    this.chargeOrb.visible = false;
    stage.scene.add(this.chargeOrb);
    // the bubble shield is seen from inside, so its water is drawn on both faces and kept thin
    this.bubbleMat = flowMaterial('water').clone();
    this.bubbleMat.uniforms.uTime = flowMaterial('water').uniforms.uTime;
    this.bubbleMat.uniforms.uNoise = flowMaterial('water').uniforms.uNoise;
    for (const k of ['uSun', 'uLight', 'uGlint']) this.bubbleMat.uniforms[k] = flowMaterial('water').uniforms[k];
    this.bubbleMat.side = THREE.DoubleSide;
  }

  get color() { return COLOR[this.move.element]; }
  /** True while a boulder is being carried (the aiming reticle hides then). */
  get holding() { return !!this.boulder && !this.boulder.thrown; }
  /** Landing-zone radius to show on the ground for the selected move. */
  get area() { const k = this.move.kind; return k === 'zone' || k === 'vortex' ? this.move.n.radius : k === 'rain' ? this.move.n.area : 0; }
  /** True for moves that also fire from the left hand. */
  get both() { return !!this.move.n.both; }

  /** Fire from the hands themselves, whatever power is equipped: set each frame by the grips or fists. */
  readonly grips: { R: Aim | null; L: Aim | null } = { R: null, L: null };

  /** The colour of the player's fire has changed. */
  tone() { this.coreMat.fire.color.copy(recolor(new THREE.Color('#fff0c2'), false)); }
  select(move: Move) { this.end(); this.move = move; }

  private get fx() { return this.stage.fx; }
  private get flows() { return this.stage.fx.flows; }
  private get physics() { return this.stage.physics; }

  private ready(seconds: number) {
    const id = this.move.id;
    if ((this.cooldown[id] ?? 0) > 0) return false;
    if (!this.feed(this.move)) return false;
    this.cooldown[id] = seconds;
    return true;
  }

  /** How far above the ground the player is (0 standing on it). */
  private get aloft() { const f = this.stage.feet; return f.y - this.stage.ground(f.x, f.z); }

  /**
   * What a move takes from the world before it can be made. Water has to come
   * from somewhere: the nearest lake, river, fountain or well, which goes down,
   * or the little the bender carries. Earth has to be within reach of the ground.
   */
  private feed(mv: Move, share = 1): boolean {
    const nature = this.stage.nature;
    if (mv.element === 'water') {
      const src = nature.draw((WATER_COST[mv.id] ?? 8) * share);
      if (!src) { this.fizzle(); return false; }
    } else if (mv.element === 'earth' && this.aloft > 4) {
      nature.onNote('Earth needs the ground', 'Come down within reach of it', '#d8b070');
      this.fizzle();
      return false;
    }
    return true;
  }

  /** A move that had nothing to work with: a puff of mist or dust at the hand. */
  private fizzle() {
    const a = this.lastAim;
    if (!a || this.sound > 0) return;
    this.sound = 0.4;
    for (let i = 0; i < 6; i++) this.fx.smoke.emit(a.origin, this.v.randomDirection().multiplyScalar(0.6).addScaledVector(a.dir, 1.2), this.c.set(this.move.element === 'water' ? '#dff2ff' : '#b8a48a'), 0.6, { size: 0.3, grow: 1.5, alpha: 0.25, drag: 2 });
    this.fx.sfx.tick();
    this.stage.onHaptic(0.15, 30);
  }

  private aimPoint(aim: Aim, max = 120) {
    const hit = this.physics.raycast(aim.origin, aim.dir, max);
    if (hit) return hit.point;
    const p = aim.origin.clone().addScaledVector(aim.dir, max);
    if (aim.dir.y < -0.02) p.copy(aim.origin).addScaledVector(aim.dir, Math.min(max, aim.origin.y / -aim.dir.y));
    else p.y = this.stage.ground(p.x, p.z);
    return p;
  }

  /** A spot on the ground where the aim lands, kept between `min` and `max` metres from the player. */
  private groundPoint(aim: Aim, min: number, max: number) {
    const feet = this.stage.feet;
    const p = this.aimPoint(aim);
    const d = new THREE.Vector3(p.x - feet.x, 0, p.z - feet.z);
    let len = d.length();
    if (len < 0.01) { d.set(aim.dir.x, 0, aim.dir.z); len = d.length() || 1; }
    d.divideScalar(len);
    len = THREE.MathUtils.clamp(len, min, max);
    p.set(feet.x + d.x * len, 0, feet.z + d.z * len);
    p.y = this.stage.ground(p.x, p.z);
    return { point: p, dir: d };
  }

  // ------------------------------------------------------------------ the look of each element

  /** One particle in the element's look. */
  private puff(el: Element, p: THREE.Vector3, v: THREE.Vector3, s = 1) {
    const fx = this.fx, c = this.c, r = Math.random();
    if (el === 'fire') {
      fx.flame.emit(p, v, c.setHSL(0.042 + r * 0.03, 1, 0.5), 0.34 + r * 0.32, { size: (r < 0.55 ? 0.42 : 0.6) * s, grow: 1.6, gravity: 2.2, drag: 1.4, alpha: 0.95, shape: r < 0.55 ? CLOUD : FLAME });
      if (r < 0.3) fx.glow.emit(p, this.w.randomDirection().multiplyScalar(1.5).addScaledVector(v, 0.8), c.setHSL(0.07, 1, 0.6), 0.5 + r * 2, { size: 0.03 * Math.sqrt(s), gravity: 1, drag: 0.6, shape: r < 0.15 ? STREAK : 0 });
    } else if (el === 'water') {
      // drops that catch the light, and torn white water
      if (r < 0.7) fx.glow.emit(p, v, c.setHSL(0.55, 0.5, 0.62 + r * 0.25), 0.45 + r * 0.4, { size: 0.034 * s, gravity: -9, drag: 0.4, alpha: 0.85, shape: STREAK });
      if (r > 0.45) fx.smoke.emit(p, this.w.copy(v).multiplyScalar(0.6), c.setHSL(0.54, 0.4, 0.9), 0.4 + r * 0.3, { size: 0.55 * s, grow: 1.3, alpha: 0.55, gravity: -5, drag: 1, shape: r > 0.72 ? SPLASH : CLOUD });
    } else if (el === 'earth') fx.smoke.emit(p, v, c.setHSL(0.09, 0.32, 0.4 + r * 0.16), 0.6 + r * 0.4, { size: 0.3 * s, grow: 1.4, gravity: -2, drag: 1.2, alpha: 0.5 });
    else fx.smoke.emit(p, v, c.set('#f4fbff'), 0.35 + r * 0.25, { size: 0.3 * s, grow: 2, drag: 1.5, alpha: 0.16 });
  }

  /** Lays a ribbon as a spiral around an upright axis: pillars, whirlwinds, geysers. */
  private helix(r: Ribbon, base: THREE.Vector3, h0: number, h1: number, r0: number, r1: number, turns: number, phase: number, rad: number, alpha = 1, age = 0.25) {
    const n = r.n;
    for (let j = 0; j < n; j++) {
      const t = j / (n - 1);
      const a = phase + t * turns * 6.283;
      const R = r0 + (r1 - r0) * t;
      r.pts[j].set(base.x + Math.cos(a) * R, base.y + h0 + (h1 - h0) * t, base.z + Math.sin(a) * R);
      const taper = Math.min(1, t * 6, (1 - t) * 4);
      r.rad[j] = rad * (0.25 + 0.75 * taper);
      r.alp[j] = alpha * Math.min(1, taper * 1.5);
      r.age[j] = age + t * 0.4;
    }
    r.commit(n);
  }

  /** Lays a ribbon as part of a tilted circle around a point: things that orbit. */
  private orbit(r: Ribbon, c: THREE.Vector3, R: number, tilt: number, yaw: number, phase: number, arc: number, rad: number, alpha = 1) {
    const n = r.n;
    const ct = Math.cos(tilt), st = Math.sin(tilt), cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (let j = 0; j < n; j++) {
      const t = j / (n - 1);
      const a = phase - t * arc;
      const x = Math.cos(a) * R, z = Math.sin(a) * R * ct, y = Math.sin(a) * R * st;
      r.pts[j].set(c.x + x * cy - z * sy, c.y + y, c.z + x * sy + z * cy);
      const taper = Math.min(1, t * 5 + 0.2, (1 - t) * 3);
      r.rad[j] = rad * (0.3 + 0.7 * taper);
      r.alp[j] = alpha * Math.min(1, (1 - t) * 2.5);
      r.age[j] = t * 0.6;
    }
    r.commit(n);
  }

  /** Streaks thrown out and up from a point that fall back: a splash of water, a spray of dirt. */
  private arcs(style: FlowStyle, at: THREE.Vector3, count: number, out: number, up: number, grav: number, rad: number, dur: number, push?: THREE.Vector3) {
    const o = at.clone();
    const a0 = Math.random() * 6.283;
    for (let i = 0; i < count; i++) {
      const a = a0 + ((i + Math.random() * 0.6) / count) * 6.283;
      const sp = out * (0.5 + Math.random() * 0.7);
      const vx = Math.cos(a) * sp + (push ? push.x : 0), vz = Math.sin(a) * sp + (push ? push.z : 0);
      const vy = up * (0.6 + Math.random() * 0.7) + (push ? push.y : 0);
      const lag = dur * 0.4;
      this.flows.play({
        style, dur, points: 11, sides: 5,
        path: (t, k, p) => { const s = Math.max(0, k * dur - t * lag); p.set(o.x + vx * s, o.y + vy * s - 0.5 * grav * s * s, o.z + vz * s); },
        radius: (t, k) => rad * (1 - t * 0.75) * Math.min(1, k * 8) * (1 - k * 0.45),
        alpha: (_t, k) => Math.min(1, (1 - k) * 2.5),
        age: (t, k) => k * 0.7 + t * 0.25,
      });
    }
  }

  /** Tongues of flame standing up from the ground. */
  private tongues(base: THREE.Vector3, count: number, height: number, width: number, dur = 0.9) {
    for (let i = 0; i < count; i++) {
      const o = base.clone().add(this.w.set((Math.random() - 0.5) * width, 0, (Math.random() - 0.5) * width));
      const ph = Math.random() * 6.28, h = height * (0.65 + Math.random() * 0.7), sway = h * 0.09;
      this.flows.play({
        style: 'fire', dur: dur * (0.8 + Math.random() * 0.4), points: 12, sides: 5,
        path: (t, k, p) => { const g = Math.min(1, k * 5); p.set(o.x + Math.sin(t * 3 + ph + k * 7) * sway * t, o.y + h * t * g, o.z + Math.cos(t * 2.3 + ph + k * 6) * sway * t); },
        radius: (t, k) => h * 0.19 * (1 - t * 0.85) * (1 - k * 0.3),
        alpha: (_t, k) => Math.min(1, (1 - k) * 2.5),
        age: (t, k) => t * 0.5 + k * 0.45,
      });
    }
  }

  /** Arms that sweep outward along the ground like a pinwheel. */
  private pinwheel(style: FlowStyle, c: THREE.Vector3, R: number, arms: number, dur: number, rad: number, lift = 0) {
    const o = c.clone(), ph0 = Math.random() * 6.28;
    for (let i = 0; i < arms; i++) {
      const ph = ph0 + (i / arms) * 6.283;
      this.flows.play({
        style, dur, points: 14, sides: 5,
        path: (t, k, p) => { const e = ease(k), rr = R * e * (1 - t * 0.55), a = ph + t * 1.3 + e * 0.9; p.set(o.x + Math.cos(a) * rr, o.y + 0.15 + lift * Math.sin(k * 3.1) * (1 - t), o.z + Math.sin(a) * rr); },
        radius: (t, k) => rad * (1 - t * 0.6) * Math.min(1, k * 10),
        alpha: (_t, k) => Math.min(1, (1 - k) * 2),
        age: (t, k) => k * 0.55 + t * 0.3,
      });
    }
  }

  /** A hoop that widens from a point. `axis` is the direction it faces (up for a ring on the ground). */
  private hoop(style: FlowStyle, c: THREE.Vector3, R: number, dur: number, rad: number, axis: THREE.Vector3 = UP, r0 = 0.1) {
    const o = c.clone();
    const x = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize();
    const y = new THREE.Vector3().crossVectors(axis, x);
    this.flows.play({
      style, dur, points: 26, sides: 5,
      path: (t, k, p) => { const rr = r0 + (R - r0) * ease(k), a = t * 6.283; p.copy(o).addScaledVector(x, Math.cos(a) * rr).addScaledVector(y, Math.sin(a) * rr); },
      radius: (_t, k) => rad * (1 - k * 0.5),
      alpha: (_t, k) => Math.min(1, (1 - k) * 2),
      age: (_t, k) => k * 0.6,
    });
  }

  /** The element gathers and whirls off the hand as a move is thrown. */
  private flourish(el: Element, aim: Aim, size: number) {
    const o = aim.origin.clone(), d = aim.dir.clone();
    const x = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize();
    const y = new THREE.Vector3().crossVectors(d, x);
    const ph0 = Math.random() * 6.28;
    for (let i = 0; i < 3; i++) {
      const ph = ph0 + i * 2.094;
      this.flows.play({
        style: STYLE[el], dur: 0.32, points: 12, sides: 5,
        path: (t, k, p) => { const s = (k * 1.5 - t * 0.6) * size * 2, a = ph + s * 4 + k * 3, rr = (0.025 + Math.max(0, s) * 0.09) * size; p.copy(o).addScaledVector(d, 0.22 + Math.max(0, s)).addScaledVector(x, Math.cos(a) * rr).addScaledVector(y, Math.sin(a) * rr); },
        radius: (t, k) => 0.016 * size * (1 - t * 0.7) * Math.min(1, k * 8),
        alpha: (_t, k) => Math.min(1, (1 - k) * 2.5),
        age: (t, k) => k * 0.6 + t * 0.2,
      });
    }
  }

  /** Tells whatever is hit next what hit it. */
  private brand(el: Element, n: P) { this.stage.brand = el === 'earth' ? 'stone' : el === 'water' && n.freeze ? 'ice' : el; }

  /** Fire caught in a wind: a burning whirl where someone was alight. */
  firestorm(at: THREE.Vector3) {
    const move = MOVES.find((m) => m.kind === 'vortex' && m.element === 'fire');
    if (!move || this.vortices.length > 3) return;
    const a = Math.random() * 6.28;
    this.spin(at.clone().setY(this.stage.ground(at.x, at.z)), new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), 'fire', { ...move.n, radius: 5, dur: 3.2, speed: 1.5, dmg: 34, rip: 1 });
  }

  private freeze(at: THREE.Vector3, radius: number, seconds: number) {
    for (const t of this.stage.targets) if (t.alive && t.pos.distanceTo(at) < radius + t.radius) t.freeze?.(seconds);
  }

  private fellTrees(at: THREE.Vector3, radius: number) {
    for (const t of this.stage.world.blast(at, radius)) this.physics.removeTree(t);
  }

  // ------------------------------------------------------------------ input

  begin(aim: Aim) {
    this.lastAim = aim;
    this.held = true;
    this.heldT = 0;
    const mv = this.move, n = mv.n, el = mv.element;
    switch (mv.kind) {
      case 'bolt': if (!n.charge && this.ready(0.16)) { this.gather.summon(el, this.hand, 0.7); this.fire(aim, el, n, 1); } return;
      case 'slash': this.draw = { origin: aim.origin.clone(), first: aim.dir.clone(), right: (aim.right ?? new THREE.Vector3().crossVectors(aim.dir, UP)).clone() }; return;
      case 'wave': if (this.ready(n.len > 40 ? 3 : 1)) { this.flourish(el, aim, 1.4); this.gather.summon(el, this.hand, n.len > 40 ? 2.5 : 1.5); this.wave(aim, el, n); } return;
      case 'wall': if (this.ready(0.9)) this.wall(aim, el, n); return;
      case 'zone': if (this.ready(1.2)) {
        this.flourish(el, aim, 1.2);
        const { point } = this.groundPoint(aim, 2.5, 80);
        if (n.column) { this.zone(point, el, n); return; }
        // it is drawn in along the ground first, then breaks upward
        this.gather.converge(el, point, n.radius * 2, 0.34);
        if (el === 'fire') this.gather.kindle(point, n.radius * 0.7);
        if (el === 'water') for (let k = 0; k < 3; k++) this.stage.after(k * 0.1, () => this.stage.terrain.raise(point, n.radius * 0.6, 0.16, 0));
        this.fx.sfx.at(point).rumble(1, 0.5);
        this.stage.after(0.28, () => this.zone(point, el, n));
      } return;
      case 'nova': if (this.ready(1.2)) {
        if (el === 'earth') { this.nova(el, n); return; }
        this.gather.converge(el, this.stage.feet, n.radius * 0.6, 0.26);
        this.fx.sfx.whoosh();
        this.stage.after(0.2, () => this.nova(el, n));
      } return;
      case 'hurl': this.raise(aim, n); return;
      case 'vortex': if (this.ready(n.dur * 0.8)) {
        this.flourish(el, aim, 1.5);
        const { point, dir } = this.groundPoint(aim, n.radius + 3, 70);
        this.gather.converge(el, point, n.radius * 1.7, 0.5);
        this.fx.sfx.at(point).whoosh();
        this.stage.after(0.36, () => this.spin(point, dir, el, n));
      } return;
      case 'rain': if (this.ready(3)) {
        this.flourish(el, aim, 1.5);
        const center = this.groundPoint(aim, 4, 90).point;
        // stones go up out of the ground by themselves; the rest is carried into the clouds first
        if (el === 'fire' || el === 'water') this.gather.toSky(el, center, n.area, 48, 0.75, n.dur);
        this.rains.push({ center, t: el === 'earth' ? 0 : -0.75, made: 0, el, n });
        this.fx.sfx.warn();
      } return;
      case 'shield': if (this.ready(n.dur)) this.raiseShield(el, n); return;
      case 'lightning': if (this.ready(0.5)) this.lightning(aim, n); return;
      case 'ride': if (this.ride.waiting && el === 'earth' || this.feed(mv)) this.ride.begin(el as 'water' | 'earth', aim); else this.held = false; return;
      default: return; // stream, fly and pull work while held
    }
  }

  end() {
    const aim = this.lastAim;
    const mv = this.move, n = mv.n, el = mv.element;
    const was = this.held;
    this.held = false;
    this.chargeOrb.visible = false;
    if (was && mv.kind === 'ride') this.ride.end();
    if (!was || !aim) { this.draw = null; return; }
    if (mv.kind === 'bolt' && n.charge && this.ready(0.5)) {
      const k = THREE.MathUtils.clamp((this.heldT - 0.25) / 1.2, 0, 1);
      this.fire(aim, el, n, 0.35 + 0.65 * k);
    } else if (mv.kind === 'slash' && this.draw) this.slash(aim, el, n);
    else if (mv.kind === 'hurl') this.hurl(aim);
    else if (mv.kind === 'pull' && this.heldT > 0.15) {
      this.stage.brand = 'air';
      this.physics.push(aim.origin, aim.dir, 24, 32, 17, 40);
      this.stage.brand = '';
      this.stage.onRepulse(aim.origin, 24, aim.dir);
      for (let i = 0; i < 4; i++) this.stage.after(i * 0.04, () => this.hoop('air', aim.origin.clone().addScaledVector(aim.dir, 1 + i * 3.5), 2 + i * 2, 0.45, 0.12 + i * 0.05, aim.dir));
      this.fx.sfx.whoosh();
      this.fx.sfx.boom(1);
      this.stage.onHaptic(0.9, 100);
    }
    this.draw = null;
  }

  private dropShield() {
    const s = this.shield;
    if (!s) return;
    if (s.mesh) this.stage.scene.remove(s.mesh);
    for (const r of s.ribs) this.flows.release(r);
    for (const m of s.rocks) this.stage.scene.remove(m);
    this.shield = null;
    this.guard = 0;
  }

  private dropAura() {
    const a = this.aura;
    if (!a) return;
    for (const r of a.ribs) this.flows.release(r);
    a.flame?.stop();
    for (const m of a.rocks) this.stage.scene.remove(m);
    this.aura = null;
  }

  reset() {
    const scene = this.stage.scene;
    this.held = false;
    this.draw = null;
    this.boulder?.trail?.stop();
    this.boulder = null;
    this.chargeOrb.visible = false;
    for (const s of this.shots) { scene.remove(s.mesh); s.trail.dispose(); }
    for (const z of this.zones) for (const r of z.ribs) this.flows.release(r);
    for (const v of this.vortices) for (const r of v.ribs) this.flows.release(r);
    this.shots.length = this.zones.length = this.vortices.length = this.rains.length = this.walls.length = 0;
    for (const j of this.jets.values()) j.s.dispose();
    this.jets.clear();
    this.whip?.dispose(); this.whip = null;
    this.wake?.dispose(); this.wake = null;
    for (const r of this.pullRibs) this.flows.release(r);
    this.pullRibs.length = 0;
    this.dropShield();
    this.dropAura();
    this.gather.reset();
    this.ride.reset();
    this.curtain = null;
    this.flows.clearClips();
    this.cooldown = {};
  }

  // ------------------------------------------------------------------ bolts

  private trailOpts(el: Element, r: number, speed: number, light: boolean): StreamOpts {
    const life = THREE.MathUtils.clamp(7 / speed, 0.1, 0.4);
    if (el === 'fire') return { style: 'fire', life: life * 1.2, radius: r * 1.05, grow: 0.3, strands: light ? 0 : 2, spread: r * 1.3, twist: 2, gravity: -1.5, fade: 1, points: light ? 12 : 18, sides: 5 };
    if (el === 'water') return { style: 'water', life, radius: r * 0.8, grow: 0.25, strands: light ? 0 : 2, spread: r * 1.2, twist: 2.4, gravity: 2, points: light ? 12 : 18, sides: 5 };
    if (el === 'air') return { style: 'air', life, radius: r * 1.7, grow: 1.8, points: 14, sides: 6 };
    return { style: 'sand', life: life * 0.8, radius: r * 0.75, grow: 1.6, points: 12, sides: 5 };
  }

  private fire(aim: Aim, el: Element, n: P, scale: number, from?: THREE.Vector3, vel?: THREE.Vector3, rise: Rise | null = null) {
    if (el === 'earth' && !from) {
      // the stone is torn out of the ground in front of the bender, and the pit stays
      const f = this.stage.feet, flat = Math.hypot(aim.dir.x, aim.dir.z) || 1;
      rise = this.unearth(new THREE.Vector3(f.x + (aim.dir.x / flat) * 1.5, 0, f.z + (aim.dir.z / flat) * 1.5), n.size, null, 0.17);
    }
    const r = n.size * (0.5 + scale * 0.5);
    const v = vel ?? aim.dir.clone().multiplyScalar(n.speed);
    let mesh: THREE.Object3D;
    if (el === 'earth') {
      mesh = new THREE.Mesh(this.rocks[Math.floor(Math.random() * 3)], this.rockMat);
      mesh.scale.setScalar(r * 1.2);
      mesh.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    } else {
      // a body of the element: a hot or glassy heart inside a shell that streams back into a tail
      const g = new THREE.Group();
      const shell = new THREE.Mesh(this.orbGeo, flowMaterial(STYLE[el]));
      shell.scale.set(1.15, 1.15, el === 'air' ? 1.5 : 2.3);
      shell.position.z = el === 'air' ? -0.2 : -0.9;
      g.add(shell);
      if (el !== 'air') {
        const core = new THREE.Mesh(this.coreGeo, this.coreMat[el]);
        core.scale.setScalar(el === 'fire' ? 0.5 : 0.62);
        g.add(core);
      }
      g.scale.setScalar(r * (el === 'air' ? 2 : 1.6));
      mesh = g;
    }
    mesh.position.copy(rise ? rise.from : from ?? aim.origin);
    if (el !== 'earth') mesh.lookAt(this.w.copy(mesh.position).add(v));
    this.stage.scene.add(mesh);
    const trail = this.flows.stream(this.trailOpts(el, r, v.length(), !!from));
    this.shots.push({ mesh, vel: v, age: 0, el, n, scale, r, trail, rock: el === 'earth', rise });
    if (!from) {
      this.flourish(el, aim, 0.7 + scale * 0.9);
      for (let i = 0; i < 6; i++) this.puff(el, aim.origin, this.v.randomDirection().multiplyScalar(2).addScaledVector(aim.dir, 4));
      if (el === 'air' || n.charge) this.hoop(STYLE[el], aim.origin.clone().addScaledVector(aim.dir, 1.2), 0.4 + scale * 0.5, 0.3, 0.02 + scale * 0.02, aim.dir);
      this.fx.sfx.cast();
      if (n.charge) this.fx.sfx.whoosh();
      this.stage.onHaptic(0.4 + 0.5 * scale, 40 + 100 * scale);
    }
  }

  private impact(at: THREE.Vector3, el: Element, n: P, scale: number) {
    this.brand(el, n);
    const c = COLOR[el], fx = this.fx;
    const o: BlastOpts = {
      radius: n.radius * scale, strength: n.strength * (0.6 + 0.4 * scale), breakRadius: n.brk * scale, maxBreak: Math.round((n.maxBreak ?? 8) * scale), damage: n.dmg * scale,
      color: c, crater: n.crater && scale > 0.6 ? n.crater * scale : 0, depth: 0.6, trees: n.radius * 0.35 * scale, lift: n.lift, fx: 0,
    };
    if (el === 'fire') { o.fx = (0.5 + n.radius * 0.16) * scale; o.burn = n.radius * 0.4 * scale; }
    if (n.radius >= 9 && scale > 0.7) this.stage.hitStop(0.07);
    this.stage.blast(at, o);
    const nature = this.stage.nature;
    if (el === 'water') { if (n.freeze) { this.stage.terrain.frost(at, n.radius * 0.7, 0.8); nature.douse(at, n.radius * 0.8); } else nature.wet(at, n.radius * 0.75); }
    else if (el === 'air') nature.gust(this.v.subVectors(at, this.stage.feet), 5);
    const big = Math.sqrt(n.radius / 4.5) * scale;
    if (el === 'fire') {
      // flames leap up and lick outward from where it lands
      this.tongues(at, Math.round(3 + big * 2), 1.4 * big + 0.6, 1.2 * big, 0.6);
      this.arcs('ember', at, Math.round(4 + big * 3), 4 * big, 5 * big, 9, 0.025 * big + 0.01, 0.7);
      if (Math.random() < 0.6) fx.fire(at, 0.7 * scale, 3.5);
    } else if (el === 'water') {
      // a crown of water thrown up, a ring racing out along the ground, and mist
      fx.splash(at, 1.1 * big);
      this.arcs('water', at, Math.round(4 + big * 2), 3.4 * big, 5.5 * big, 13, 0.1 * big, 0.75);
      this.hoop('water', at.clone().setY(at.y + 0.15), n.radius * 0.6 * scale, 0.45, 0.09 * big);
      for (let i = 0; i < 5; i++) fx.smoke.emit(at, this.v.randomDirection().multiplyScalar(2).setY(1 + Math.random() * 2), this.c.set('#eef8ff'), 0.9 + Math.random() * 0.6, { size: 0.8 * big, grow: 1.8, alpha: 0.2, drag: 1.4 });
      fx.sfx.whoosh();
      fx.sfx.thud(1.4);
    } else if (el === 'earth') {
      this.arcs('sand', at, Math.round(4 + big * 2), 3 * big, 5 * big, 14, 0.14 * big, 0.7);
      fx.debris(at, Math.round(18 * scale) + 4, 7, '#8a7460', 0.16, 1);
      fx.dust(at, 2.5 * scale);
      fx.sfx.crack();
      fx.sfx.boom(0.9 * scale);
    } else {
      this.hoop('air', at, n.radius * 0.8 * scale, 0.4, 0.22 * big);
      this.hoop('air', at.clone().setY(at.y + 0.8), n.radius * 0.5 * scale, 0.5, 0.16 * big);
      this.pinwheel('air', at, n.radius * 0.9 * scale, 6, 0.5, 0.14 * big, 1);
      fx.dust(at, 1.5);
      fx.sfx.whoosh();
      fx.sfx.boom(0.6);
    }
    if (n.freeze) {
      this.freeze(at, n.radius, n.freeze);
      this.arcs('frost', at, 5, 3, 3, 6, 0.12, 0.7);
      fx.glow.burst(at, 24, 5, this.c.set('#dff6ff'), 0.9, { size: 0.07, drag: 1.2, shape: GLINT });
      fx.sfx.ice();
    }
    this.stage.onHaptic(Math.min(1, 0.5 + 0.4 * scale), 90);
  }

  /** Breaks a stone out of the ground: the pit, the dirt it throws up, and the start of its climb. */
  private unearth(pit: THREE.Vector3, size: number, to: THREE.Vector3 | null, dur: number): Rise {
    pit.y = this.stage.ground(pit.x, pit.z);
    this.stage.terrain.dig(pit, 0.4 + size * 0.9, 0.18 + size * 0.7);
    this.fx.debris(pit, 5, 3 + size * 3, '#8a7460', 0.08 + size * 0.1, 1.3);
    this.fx.dust(pit, 0.6 + size * 1.4);
    this.arcs('sand', pit, 3, 1.2 + size, 2.5 + size * 3, 14, 0.05 + size * 0.1, 0.45);
    return { from: pit.clone().setY(pit.y - size * 0.8), to, t: 0, dur };
  }

  /** Carries a stone up to where it is thrown from. True once it is on its way. */
  private climb(s: Shot, dt: number) {
    const r = s.rise!, a = this.lastAim;
    r.t += dt;
    const k = Math.min(1, r.t / r.dur), to = r.to ?? this.w.copy(a!.origin).addScaledVector(a!.dir, 0.75);
    s.mesh.position.lerpVectors(r.from, to, r.to ? ease(k) : k * k * (3 - 2 * k));
    s.mesh.rotation.x += dt * 5; s.mesh.rotation.y += dt * 3;
    s.trail.feed(s.mesh.position);
    if (Math.random() < 0.8) this.puff('earth', s.mesh.position, this.v.randomDirection().multiplyScalar(0.4).setY(-1.5), 0.5 + s.r);
    if (k < 1) return false;
    // it leaves toward wherever the hand is pointing now
    if (!r.to) { s.vel.copy(a!.dir).multiplyScalar(s.n.speed); this.fx.sfx.whoosh(); this.hoop('sand', s.mesh.position, 0.3, 0.2, 0.025, a!.dir); }
    s.rise = null;
    return true;
  }

  private updateShots(dt: number) {
    const step = new THREE.Vector3();
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      if (s.rise) { if (!this.climb(s, dt)) continue; }
      s.age += dt;
      if (s.n.grav) s.vel.y -= s.n.grav * dt;
      step.copy(s.vel).multiplyScalar(dt);
      const len = step.length();
      if (len < 1e-6) continue;
      const dir = step.clone().divideScalar(len);
      const r = s.r;
      const hit = this.physics.raycast(s.mesh.position, dir, len + r);
      const ground = this.stage.ground(s.mesh.position.x, s.mesh.position.z);
      // meeting an enemy's shot in the air sets it off there
      const met = !hit && !!this.stage.counters?.near(s.mesh.position, r + 0.5 + len * 0.5);
      if (hit || met || s.age > 5 || s.mesh.position.y < ground) {
        if (met) this.impact(s.mesh.position.clone(), s.el, s.n, s.scale);
        else if (hit) this.impact(hit.point.clone().addScaledVector(dir, -0.1), s.el, s.n, s.scale);
        else if (s.age <= 5) this.impact(s.mesh.position.clone().setY(ground + 0.1), s.el, s.n, s.scale);
        this.stage.scene.remove(s.mesh);
        s.trail.stop();
        this.shots.splice(i, 1);
        continue;
      }
      if (Math.random() < (r > 0.3 ? 1 : 0.5)) this.puff(s.el, this.v.copy(s.mesh.position).addScaledVector(step, Math.random()), new THREE.Vector3().randomDirection().multiplyScalar(0.5 + r), 0.6 + r * 2.5);
      s.mesh.position.add(step);
      s.trail.feed(s.mesh.position);
      if (s.el === 'fire') this.fx.glowAt(s.mesh.position, COLOR.fire, 0.8 + r * 3);
      if (s.rock) { s.mesh.rotation.x += dt * 6; s.mesh.rotation.z += dt * 3; }
      else s.mesh.lookAt(this.w.copy(s.mesh.position).add(s.vel));
    }
  }

  // ------------------------------------------------------------------ streams

  private jetOpts(id: string, el: Element, n: P): StreamOpts {
    const R = n.range;
    switch (id) {
      case 'jet': return { style: 'fire', speed: R * 2, life: 0.5, radius: 0.085, grow: 15, strands: 4, spread: 0.46, twist: 0.9, spin: 7, gravity: -4, drag: 0.5, wobble: 2, points: 22, fade: 0.75 };
      case 'torrent': return { style: 'water', speed: R * 1.5, life: 0.66, radius: 0.17, grow: 3.4, strands: 4, spread: 0.36, twist: 1.5, spin: 9, gravity: 7, wobble: 0.5, points: 24, fade: 0.5 };
      case 'frost': return { style: 'frost', speed: R * 1.6, life: 0.62, radius: 0.12, grow: 9, strands: 3, spread: 0.6, twist: 0.8, spin: 4, drag: 0.4, wobble: 1.2, points: 18, fade: 0.8 };
      case 'sand': return { style: 'sand', speed: R * 1.7, life: 0.58, radius: 0.12, grow: 8, strands: 3, spread: 0.55, twist: 1.1, spin: 8, gravity: 3, wobble: 2, points: 18, fade: 0.8 };
      default: return { style: STYLE[el], speed: R * 2, life: 0.5, radius: 0.22, grow: 8, strands: 4, spread: 1.3, twist: 0.6, spin: 10, wobble: 1.5, points: 20, fade: 0.6 };
    }
  }

  private stream(aim: Aim, el: Element, n: P, tickNow: boolean, hand: string, id = this.move.id) {
    if (id !== 'jet') {
      // a stream drinks as it runs (a tick is about a tenth of a second)
      if (el === 'water' ? !this.stage.nature.has(2) : el === 'earth' && this.aloft > 4) { this.feed(this.move, 0.1); return; }
      if (tickNow && !this.feed(this.move, 0.1)) return;
    }
    let jet = this.jets.get(hand);
    if (jet && jet.id !== id) { jet.s.stop(); jet = undefined; }
    if (!jet) this.jets.set(hand, (jet = { s: this.flows.stream(this.jetOpts(id, el, n)), used: true, id }));
    jet.used = true;
    const start = aim.origin.clone().addScaledVector(aim.dir, 0.14);
    if (id !== 'jet' && tickNow && (this.sip = !this.sip)) this.gather.summon(el, hand === 'L' ? () => start : this.hand, el === 'water' ? 0.6 : 0.4);
    jet.s.feed(start, aim.dir);
    const hit = this.physics.raycast(aim.origin, aim.dir, n.range);
    jet.s.cut = hit ? Math.max(0.5, hit.point.distanceTo(aim.origin)) : Infinity;
    const end = hit ? hit.point : aim.origin.clone().addScaledVector(aim.dir, n.range);
    const g = this.stage.ground(end.x, end.z);
    const onGround = end.y - g < 1.2 || !!hit;
    // a little of the element comes off the stream, and it bursts where it lands
    const spread = Math.tan(THREE.MathUtils.degToRad(n.cone)) * 0.5;
    const speed = n.range * 1.8;
    for (let i = 0; i < 3; i++) {
      this.v.randomDirection().multiplyScalar(spread * speed * Math.random()).addScaledVector(aim.dir, speed * (0.6 + Math.random() * 0.5));
      this.puff(el, start, this.v, 1 + Math.random() * 1.5);
    }
    if (hit) {
      const back = this.w.copy(aim.dir).multiplyScalar(-2);
      const kind = id === 'frost' ? 'frost' : el;
      for (let i = 0; i < 2; i++) {
        this.v.randomDirection().multiplyScalar(3 + Math.random() * 3).add(back).setY(Math.abs(this.v.y) * 0.8 + 1);
        if (kind === 'frost') this.fx.glow.emit(end, this.v, this.c.set('#e6f8ff'), 0.5 + Math.random() * 0.4, { size: 0.07, drag: 2, shape: GLINT });
        else this.puff(el, end, this.v, 1.5);
      }
    }
    if (el === 'fire') this.fx.glowAt(this.v.copy(aim.origin).lerp(end, 0.45).setY(Math.max(g + 1, (aim.origin.y + end.y) / 2)), COLOR.fire, 2.2);
    // the flame pushes back: point it down to rise, up to sink, sideways to slide away from it
    if (n.thrust && (aim.dir.y < -0.25 || this.flight.flying)) this.flight.thrust(this.v.copy(aim.dir).multiplyScalar(-n.thrust));
    if (!tickNow) return;
    this.brand(el, n);
    this.physics.push(aim.origin, aim.dir, n.range, n.cone, n.push, n.dmg);
    // whatever an enemy has in the air inside the stream: wind turns it back, the rest break it
    this.stage.counters?.sweep(aim.origin, aim.dir, n.range, Math.cos(THREE.MathUtils.degToRad(n.cone * 0.5 + 6)), el === 'air' ? 'turn' : 'break');
    if (el === 'fire') {
      if (onGround) this.stage.terrain.burn(end, 1.7, 0.45);
      if (onGround && Math.random() < 0.22) this.fx.fire(end.clone().setY(Math.max(g, end.y - 0.3)), 0.8, 4);
      if (onGround && Math.random() < 0.35) this.tongues(end.clone().setY(Math.max(g, end.y - 0.2)), 2, 1.3, 1.2, 0.5);
      if (Math.random() < 0.3) this.fellTrees(end, 1.3);
    } else if (el === 'water' && hit && Math.random() < 0.6) {
      if (id === 'frost') this.arcs('frost', end, 2, 2, 2, 5, 0.1, 0.5);
      else { this.arcs('water', end, 2, 3, 3.5, 12, 0.07, 0.55, this.w.copy(aim.dir).multiplyScalar(-1.5)); this.fx.splash(end, 0.7); }
    } else if (el === 'air' && Math.random() < 0.3) this.fellTrees(end, 1.6);
    if (onGround && Math.random() < 0.5) this.fx.dust(end, 1);
    const nature = this.stage.nature;
    if (el === 'water') {
      if (id === 'frost') { if (onGround || hit) { this.stage.terrain.frost(end, 2.4, 0.5); nature.douse(end, 2.6); } }
      else if (onGround || hit) nature.wet(end, 2.6);
    } else if (el === 'earth' && onGround) this.stage.terrain.dig(end, 1.3, 0.07); // sand scours the ground away
    else if (el === 'air') nature.gust(aim.dir, 6);
    if (n.freeze) {
      for (const t of this.stage.targets) {
        if (!t.alive) continue;
        this.v.subVectors(t.pos, aim.origin);
        const d = this.v.length();
        if (d < n.range + t.radius && this.v.normalize().dot(aim.dir) > Math.cos(THREE.MathUtils.degToRad(n.cone + 8))) t.freeze?.(n.freeze);
      }
    }
    this.stage.onHaptic(0.25, 40);
  }

  // ------------------------------------------------------------------ slashes

  private slash(aim: Aim, el: Element, n: P) {
    const d = this.draw!;
    if (!this.ready(0.5)) return;
    let a = d.first.clone(), b = aim.dir.clone();
    if (a.angleTo(b) < 0.07) {
      const right = d.right.clone().addScaledVector(b, -d.right.dot(b)).normalize();
      a = b.clone().addScaledVector(right, -0.42).normalize();
      b = b.clone().addScaledVector(right, 0.42).normalize();
    }
    const wedge = new Wedge(d.origin, a, b, 0.05);
    const c = COLOR[el];
    // the cut itself: a crescent of the element that leaves the hand and flies out to the end of its reach
    const far = Math.min(n.range, 80), o = d.origin.clone();
    const dirs: THREE.Vector3[] = [];
    for (let i = 0; i < 16; i++) dirs.push(wedge.dirAt(i / 15));
    for (let layer = 0; layer < 2; layer++) {
      const style: FlowStyle = layer === 0 ? STYLE[el] : el === 'fire' ? 'ember' : el === 'water' ? 'frost' : 'air';
      const thick = layer === 0 ? 1 : 0.35, lead = layer === 0 ? 0 : 0.6;
      this.flows.play({
        style, dur: 0.42, points: 16, sides: 5,
        path: (t, k, p) => { const R = 1.2 + lead + far * ease(k); p.copy(o).addScaledVector(dirs[Math.round(t * 15)], R); },
        radius: (t, k) => thick * ((0.05 + (1.2 + far * ease(k)) * 0.011) * Math.sin(Math.PI * t) + 0.006),
        alpha: (_t, k) => Math.min(1, (1 - k) * 2.2),
        age: (_t, k) => k * 0.5,
      });
    }
    // a hair-thin white line at full reach, so a long cut still reads at the horizon
    const white = new THREE.Color('#ffffff');
    for (let i = 1; i < 16; i++) this.fx.segs.timedLine(o.clone().addScaledVector(dirs[i - 1], n.range), o.clone().addScaledVector(dirs[i], n.range), n.range * 0.002 + 0.006, white, 0.3);
    this.brand(el, n);
    const res = n.range > 100 ? this.stage.cleave(wedge, n.range, n.budget) : (this.stage.counters?.split(wedge, n.range), this.physics.cutPlane(wedge, n.range, n.budget));
    res.cuts.slice(0, 40).forEach((at, i) => {
      this.fx.sparks(at, c, 5, 4);
      if (el === 'fire' && i < 8) { this.fx.fire(at, 0.7, 4); this.tongues(at, 1, 1.4, 0.5, 0.6); }
      if (el === 'water' && i < 10) this.arcs('water', at, 2, 2.5, 3, 12, 0.05, 0.5);
    });
    this.stage.hitStop(0.1);
    this.fx.sfx.blade();
    this.fx.sfx.whoosh();
    this.stage.onHaptic(1, 140);
  }

  // ------------------------------------------------------------------ waves along the ground

  private spike(base: THREE.Vector3, lean: THREE.Vector3, w: number, h: number, ice: boolean) {
    const axis = UP.clone().add(lean).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, axis).multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.random() * 3));
    const piece = this.physics.add({
      p: base.clone().addScaledVector(axis, h / 2 - 0.6), q, size: new THREE.Vector3(w, h, w), tile: ice ? TILE.ice : ROCK, glow: ice ? 0.45 : 0, tint: ice ? new THREE.Color('#dff6ff') : new THREE.Color('#dcd6cc'),
      density: ice ? 0.9 : 2.4, kind: 'kinematic', temp: true, frag: false, uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
    });
    // it drives up out of the ground
    this.gather.lift(piece, piece.pos.clone().addScaledVector(axis, -h * 0.95), q, 0.16 + h * 0.02, Math.random() * 0.04, 0, ice ? '#cfefff' : '#8a7460', true);
    this.stage.after(7 + Math.random() * 3, () => {
      if (piece.gone) return;
      this.fx.debris(piece.pos, 8, 4, ice ? '#bfeaff' : '#8a7460', 0.16);
      for (const f of this.physics.fracture(piece)) f.body.setLinvel({ x: (Math.random() - 0.5) * 3, y: Math.random() * 2, z: (Math.random() - 0.5) * 3 }, true);
    });
    return piece;
  }

  private wave(aim: Aim, el: Element, n: P) {
    const stage = this.stage, fx = this.fx, c = COLOR[el];
    const { dir } = this.groundPoint(aim, 4, 90);
    const start = stage.feet.clone();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const stepLen = n.step ?? 2.2;
    const count = Math.round(n.len / stepLen);
    const width = n.width ?? 1;
    const ice = el === 'water';
    fx.sfx.whoosh();
    if (n.len > 40) { stage.hitStop(0.06); fx.sfx.rumble(2.2, 0.6); }
    if (el === 'water' && !n.spike) stage.nature.flood(1.5, 9); // the wave is the lake itself, heaved over its banks
    let wait = 0;
    if (el === 'water') {
      // the water has to get here first: a sheet of it runs down the line, or the lake itself comes over
      const src = this.gather.origin('water')!, first = start.clone().addScaledVector(dir, 2);
      first.y = stage.ground(first.x, first.z);
      wait = n.spike ? 0.2 : 0.42;
      for (let k = 0; k < (n.spike ? 3 : 7); k++) this.gather.strand('water', src, () => first, n.spike ? 0.14 : 0.45, wait + 0.15, 0.8 + src.distanceTo(first) * 0.12, n.spike ? 0.3 : 1.6, k * 0.025);
      stage.terrain.ripple(src, 2);
      if (n.spike) this.flows.play({
        style: 'water', delay: wait * 0.6, dur: count * 0.045 + 0.3, points: 20, sides: 5,
        path: (t, k, p) => { const u = Math.max(0, k * 1.25 - (1 - t) * 0.35) * n.len, sw = Math.sin(u * 0.7) * 0.5; p.set(start.x + dir.x * (1 + u) + side.x * sw, 0, start.z + dir.z * (1 + u) + side.z * sw); p.y = stage.ground(p.x, p.z) + 0.08; },
        radius: (t) => 0.28 * Math.sin(Math.PI * Math.min(1, t + 0.1)),
        alpha: (_t, k) => Math.min(1, (1 - k) * 5),
      });
    }
    for (let i = 1; i <= count; i++) {
      stage.after(wait + i * 0.045, () => {
        this.brand(el, n);
        const grow = 0.6 + (i / count) * 0.7;
        const mid = start.clone().addScaledVector(dir, 1 + i * stepLen);
        mid.y = stage.ground(mid.x, mid.z);
        for (let wI = 0; wI < width; wI++) {
          const off = (wI - (width - 1) / 2) * stepLen * 1.7;
          const p = start.clone().addScaledVector(dir, 1 + i * stepLen).addScaledVector(side, off + (Math.random() - 0.5) * 0.8);
          p.y = stage.ground(p.x, p.z);
          if (n.crater) stage.terrain.crater(p, n.crater, 4.4, false); // a real chasm: below the water table it floods
          else if (el === 'earth' && n.spike) stage.terrain.raise(p, 1.5, 0.8 * grow, 0.8);
          if (ice && n.spike) { stage.terrain.frost(p, n.radius, 0.9); stage.nature.douse(p, n.radius); }
          else if (el === 'water') stage.nature.wet(p, n.radius * 1.1);
          const at = p.clone().setY(p.y + 0.4);
          this.physics.explode(at, n.radius, n.strength, { breakRadius: n.brk, maxBreak: n.len > 40 ? 5 : 2, damage: n.dmg, lift: n.lift ?? 1.3, spare: n.spike ? (ice ? TILE.ice : ROCK) : undefined, release: n.crater ? n.radius : undefined });
          this.fellTrees(p, n.radius * 0.5);
          if (n.freeze) this.freeze(p, n.radius, n.freeze);
          if (n.spike) {
            const lean = dir.clone().multiplyScalar(0.35);
            const out = n.crater ? n.crater * 0.55 : 0;
            if (!n.crater) this.spike(p, lean.clone().addScaledVector(side, (Math.random() - 0.5) * 0.3), 0.75 * grow, 3.4 * grow + Math.random(), ice);
            this.spike(p.clone().addScaledVector(side, 0.7 + out), lean.clone().addScaledVector(side, 0.45), 0.55 * grow + out * 0.12, 2.2 * grow + out * 0.5, ice);
            this.spike(p.clone().addScaledVector(side, -0.7 - out), lean.clone().addScaledVector(side, -0.45), 0.55 * grow + out * 0.12, 2.2 * grow + out * 0.5, ice);
            fx.debris(at, 7, 5, ice ? '#cfefff' : '#8a7460', 0.14, 1.2);
            if (ice) {
              this.arcs('frost', at, 3, 2.5, 4, 7, 0.14 * grow, 0.7);
              fx.glow.burst(at, 10, 4, this.c.set('#e6f8ff'), 0.9, { size: 0.07, drag: 1.4, shape: GLINT });
            } else this.arcs('sand', at, 3, 3, 6 * grow, 14, 0.16 * grow, 0.7);
          }
          if (el === 'fire') {
            fx.explosion(at, 0.75, c, false);
            this.tongues(p, 3, 2.6 * grow, 1.6, 1.1);
            fx.fire(p, 1.1, 5 + Math.random() * 3);
            stage.terrain.burn(p, 1.9, 0.9);
          } else if (el === 'water' && !n.spike) {
            this.arcs('water', at, 3, 3, 7, 12, 0.16, 0.9, this.w.copy(dir).multiplyScalar(7));
            if (i % 2) fx.splash(at, 2.6);
            for (let k = 0; k < 8; k++) {
              this.v.set((Math.random() - 0.5) * 5, 4 + Math.random() * 9, (Math.random() - 0.5) * 5).addScaledVector(dir, 9);
              this.puff('water', p, this.v, 2.2);
            }
            for (let k = 0; k < 3; k++) fx.smoke.emit(at, this.v.randomDirection().multiplyScalar(2).setY(3 + Math.random() * 3).addScaledVector(dir, 7), this.c.set('#eaf6ff'), 1 + Math.random(), { size: 1.6, grow: 1.8, alpha: 0.24, drag: 1.1 });
          } else {
            fx.dust(at, 2);
            fx.glow.burst(at, 10, 5, c, 0.6, { size: 0.08, gravity: -3 });
          }
          stage.terrain.ripple(p, 0.8);
        }
        if (el === 'water' && !n.spike) {
          // the wave itself: a crest of water that rears up, rolls forward and falls
          const W = width * stepLen * 1.7 + 5, H = 3.6 + grow * 2, run = stepLen * 2.6, o = mid.clone();
          this.flows.play({
            style: 'water', dur: 0.75, points: 16, sides: 6,
            path: (t, k, p) => { const lat = (t - 0.5) * W, f = k * run; p.set(o.x + side.x * lat + dir.x * f, o.y + 0.2 + Math.sin(k * Math.PI) * H * (1 - (2 * t - 1) * (2 * t - 1) * 0.6), o.z + side.z * lat + dir.z * f); },
            radius: (t, k) => 0.08 + Math.sin(k * Math.PI) * (0.35 + 0.75 * Math.sin(Math.PI * t)),
            alpha: (_t, k) => Math.min(1, (1 - k) * 3),
            age: (_t, k) => k * 0.4,
          });
        }
        if (i % 2 === 1) { if (ice && n.spike) fx.sfx.ice(); else if (el === 'earth') fx.sfx.crack(); else fx.sfx.boom(0.6); }
        stage.shake(mid, n.len > 40 ? 1.4 : 0.7);
      });
    }
  }

  // ------------------------------------------------------------------ walls

  private wall(aim: Aim, el: Element, n: P) {
    const stage = this.stage, fx = this.fx, ice = el === 'water', sfx = fx.sfx;
    const { point, dir } = this.groundPoint(aim, 3.5, 16);
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const w = 0.95, made: Piece[] = [];
    this.fellTrees(point, 2);
    this.flourish(el, aim, 1.3);
    if (ice) this.freezeWall(point, dir, side, q, w, n, made); else this.packWall(point, dir, side, q, w, n, made);
    this.walls.push(made);
    if (this.walls.length > 3) for (const old of this.walls.shift()!) if (!old.gone) this.physics.fracture(old);
    stage.terrain.ripple(point, 1.4);
    sfx.at(point).rumble(1.25, 0.6);
    stage.onHaptic(0.8, 120);
  }

  /** Lumps of ground heave up, break loose along a trench, and are packed row on row into a wall. */
  private packWall(point: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, q: THREE.Quaternion, w: number, n: P, made: Piece[]) {
    const stage = this.stage, fx = this.fx, terrain = stage.terrain, rowH = 0.8, mid = (n.cols - 1) / 2, half = (n.cols / 2) * w;
    const cut = point.clone().addScaledVector(dir, -1.35), a = cut.clone().addScaledVector(side, -half), b = cut.clone().addScaledVector(side, half);
    // the ground swells along the line before anything comes out of it
    for (let i = 0; i < n.cols; i += 2) terrain.raise(this.v.copy(cut).addScaledVector(side, (i - mid) * w), 1.1, 0.38, 0.1);
    stage.shake(point, 1);
    const turn = new THREE.Quaternion(), soil = new THREE.Color('#b89468'), stone = new THREE.Color('#dcd6cc');
    for (let i = 0; i < n.cols; i++) {
      const p = point.clone().addScaledVector(side, (i - mid) * w);
      p.y = stage.ground(p.x, p.z);
      let below: Piece | null = null;
      for (let j = 0; j < n.rows; j++) {
        const top = j === n.rows - 1, tall = rowH * (top ? 0.75 + Math.random() * 0.7 : 1);
        const piece = this.physics.add({
          p: p.clone().setY(p.y - 0.25 + j * rowH + tall / 2).addScaledVector(dir, (Math.random() - 0.5) * 0.14),
          q: q.clone().multiply(turn.setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.09, (Math.random() - 0.5) * 0.16, (Math.random() - 0.5) * 0.09))),
          size: new THREE.Vector3(w * (0.98 + Math.random() * 0.1), tall * 1.04, 0.62 + Math.random() * 0.2), tile: ROCK,
          // fresh earth low down, drier stone toward the top
          tint: soil.clone().lerp(stone, 0.25 + 0.6 * (j / n.rows) + Math.random() * 0.2),
          density: 2.4, kind: 'kinematic', temp: true, frag: false, uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
        });
        const from = cut.clone().addScaledVector(side, (i - mid) * w + (Math.random() - 0.5) * 0.3);
        from.y = p.y - 0.55 - Math.random() * 0.3;
        turn.setFromEuler(new THREE.Euler((Math.random() - 0.5) * 2, Math.random() * 3, (Math.random() - 0.5) * 2));
        this.gather.lift(piece, from, turn, 0.34 + j * 0.03, 0.06 + j * 0.12 + Math.abs(i - mid) * 0.025 + Math.random() * 0.05, 0.55 + Math.random() * 0.35, '#8a6a4c');
        if (below) this.physics.stack(piece, below);
        below = piece;
        made.push(piece);
      }
      // loose soil streams up after them
      const from = cut.clone().addScaledVector(side, (i - mid) * w), to = p.clone().setY(p.y + 1.2 + Math.random() * 1.6);
      from.y = p.y - 0.2;
      this.gather.strand('sand', from, () => to, 0.17, 0.5, 0.7, 0.35, 0.08 + Math.random() * 0.3);
    }
    // the trench opens as the ground leaves it
    for (let j = 0; j < 3; j++) stage.after(0.08 + j * 0.13, () => {
      terrain.trench(a.x, a.z, b.x, b.z, 0.85, 0.5);
      for (let i = 0; i < 4; i++) { this.v.copy(a).lerp(b, Math.random()); this.v.y = stage.ground(this.v.x, this.v.z) + 0.2; fx.dust(this.v, 1.2); fx.debris(this.v, 4, 4, '#8a6a4c', 0.12, 1.2); }
      fx.sfx.at(cut).crack();
      stage.shake(point, 0.8);
    });
    stage.after(0.85, () => { fx.sfx.at(point).boom(0.75); fx.dust(point, 2); stage.shake(point, 1.2); });
  }

  /** Water arrives, stands up along the line, and freezes from the middle out. */
  private freezeWall(point: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, q: THREE.Quaternion, w: number, n: P, made: Piece[]) {
    const stage = this.stage, fx = this.fx, mid = (n.cols - 1) / 2, src = this.gather.origin('water')!;
    for (let k = 0; k < 5; k++) { const to = point.clone().addScaledVector(side, (k - 2) * w * 1.4).setY(point.y + 0.2); this.gather.strand('water', src, () => to, 0.17, 0.42, 0.8 + src.distanceTo(to) * 0.13, 0.4, k * 0.02); }
    stage.terrain.ripple(src, 1.6);
    stage.nature.wet(point, n.cols * w * 0.6);
    for (let i = 0; i < n.cols; i++) {
      const p = point.clone().addScaledVector(side, (i - mid) * w), tall = n.rows * 0.8 * (0.82 + Math.random() * 0.3);
      p.y = stage.ground(p.x, p.z);
      const set = 0.5 + Math.abs(i - mid) * 0.06;
      // the water climbs, and holds the shape the ice will have
      this.flows.play({
        style: 'water', delay: 0.2 + Math.abs(i - mid) * 0.03, dur: set - 0.12, points: 9, sides: 6,
        path: (t, k, o) => { const g = ease(Math.min(1, k * 1.5)); o.set(p.x + dir.x * Math.sin(t * 5 + k * 9 + i) * 0.08, p.y - 0.2 + t * tall * g, p.z + dir.z * Math.sin(t * 5 + k * 9 + i) * 0.08); },
        radius: (t) => w * (0.62 - t * 0.12),
        alpha: () => 1, age: () => 0,
      });
      stage.after(set, () => {
        const piece = this.physics.add({
          p: p.clone().setY(p.y + tall / 2 - 0.3), q, size: new THREE.Vector3(w, tall, 0.6), tile: TILE.ice, glow: 1.5, tint: new THREE.Color('#dff6ff'),
          density: 0.9, kind: 'fixed', temp: true, frag: false, uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
        });
        made.push(piece);
        // the flash of freezing dies away
        for (let k = 1; k <= 4; k++) stage.after(k * 0.07, () => { if (!piece.gone) this.physics.setGlow(piece, 1.5 - k * 0.275); });
        for (let k = 0; k < 4; k++) fx.glow.burst(this.v.copy(p).setY(p.y + tall * (0.15 + k * 0.25)), 4, 2.5, this.c.set('#e6f8ff'), 0.8, { size: 0.07, drag: 1.5, shape: GLINT });
        for (let k = 0; k < 2; k++) fx.smoke.emit(this.v.copy(p).setY(p.y + Math.random() * tall), new THREE.Vector3((Math.random() - 0.5) * 2, 0.4, (Math.random() - 0.5) * 2), this.c.set('#f0f9ff'), 1.1, { size: 0.7, grow: 1.6, alpha: 0.25, drag: 1.6 });
        stage.terrain.frost(p, 1.3, 0.9);
        if (i % 2 === 0) fx.sfx.at(p).ice();
      });
    }
    stage.nature.douse(point, n.cols * w * 0.6);
    stage.shake(point, 0.8);
  }

  // ------------------------------------------------------------------ with the whole body

  /** A bar across the way ahead that came from a gesture: fire that can be sent rolling. */
  private curtain: { at: THREE.Vector3; dir: THREE.Vector3; t: number; tick: number } | null = null;

  /** Aim level, the way the player faces. */
  private ahead(dir: THREE.Vector3): Aim {
    const h = this.stage.head, down = 1.45;
    return { origin: new THREE.Vector3(h.x, h.y - 0.3, h.z), dir: dir.clone().multiplyScalar(4.2).setY(-down).normalize(), right: new THREE.Vector3(-dir.z, 0, dir.x) };
  }

  /** Both hands swept up: the element rises in front of you. */
  raiseWall(dir: THREE.Vector3) {
    const el: Element = this.active ? this.move.element : 'earth', aim = this.ahead(dir), id = el === 'water' ? 'icewall' : 'rockwall';
    if ((this.cooldown.body ?? 0) > 0) return;
    if (el === 'earth' || el === 'water') {
      const mv = MOVES.find((x) => x.id === id)!;
      this.lastAim = aim;
      if (!this.feed(mv)) return;
      this.wall(aim, el, mv.n);
    } else if (el === 'air') this.raiseShield('air', MOVES.find((x) => x.id === 'windwall')!.n);
    else {
      const at = this.stage.feet.clone().addScaledVector(dir, 4);
      this.curtain = { at, dir: dir.clone(), t: 0, tick: 0 };
      this.gather.converge('fire', at.setY(this.stage.ground(at.x, at.z)), 4, 0.3);
      this.fx.sfx.at(at).boom(0.8);
    }
    this.cooldown.body = 0.8;
    this.stage.onHaptic(0.9, 160);
  }

  private updateCurtain(dt: number) {
    const c = this.curtain;
    if (!c || dt <= 0) return;
    c.t += dt;
    c.tick -= dt;
    if (c.t > 5) { this.curtain = null; return; }
    if (c.tick > 0) return;
    c.tick = 0.22;
    const side = new THREE.Vector3(-c.dir.z, 0, c.dir.x), stage = this.stage;
    stage.branded('fire', () => {
      for (let i = -3; i <= 3; i++) {
        const p = c.at.clone().addScaledVector(side, i * 1.05);
        p.y = stage.ground(p.x, p.z);
        this.tongues(p, 1, 3.4 * Math.min(1, c.t * 3), 0.9, 0.5);
        if (c.t < 0.3) stage.fx.fire(p, 1, 4.6);
        if (i % 2 === 0) { stage.strike(p.clone().setY(p.y + 1), 1.3, 9, 'blast'); stage.counters?.disrupt(p.setY(p.y + 1.6), 1.6); }
      }
    });
  }

  /** The newest wall standing in front of the player, if there is one to push. */
  private wallAhead(dir: THREE.Vector3): { wall: Piece[]; mid: THREE.Vector3 } | null {
    const f = this.stage.feet;
    for (let i = this.walls.length - 1; i >= 0; i--) {
      const up = this.walls[i].filter((p) => !p.gone && p.kind !== 'dynamic');
      if (up.length < 3) continue;
      const mid = new THREE.Vector3();
      for (const p of up) mid.add(p.pos);
      mid.divideScalar(up.length);
      const d = this.v.subVectors(mid, f).setY(0), far = d.length();
      if (far < 9 && d.dot(dir) > far * 0.55) return { wall: this.walls[i], mid };
    }
    return null;
  }

  /** There is something here for a shove to send flying. */
  canShove(dir: THREE.Vector3) { return !!this.curtain || !!this.wallAhead(this.w.copy(dir).setY(0).normalize().clone()); }

  /** Both hands pushed away: the wall in front goes with them. Without one, it is a hard push of air. */
  shove(dir: THREE.Vector3) {
    const stage = this.stage, found = this.wallAhead(dir);
    stage.onHaptic(1, 140);
    if (this.curtain) {
      const n = MOVES.find((x) => x.id === 'trail')!.n;
      this.curtain = null;
      this.lastAim = this.ahead(dir);
      this.wave(this.lastAim, 'fire', { ...n, width: 3, len: 22, dmg: 40 });
      return;
    }
    if (found) {
      // a wall still coming out of the ground is let finish first
      const rising = found.wall.some((p) => !p.gone && p.kind === 'kinematic');
      stage.after(rising ? 0.45 : 0, () => this.launchWall(found.wall, dir));
      return;
    }
    const o = stage.head.clone().addScaledVector(dir, 0.4).setY(stage.head.y - 0.3);
    stage.branded('air', () => { this.physics.push(o, dir, 13, 42, 11, 22); });
    stage.onRepulse(o, 11, dir);
    for (let i = 0; i < 3; i++) stage.after(i * 0.04, () => this.hoop('air', o.clone().addScaledVector(dir, 0.8 + i * 2.6), 1.4 + i * 1.3, 0.4, 0.1 + i * 0.05, dir));
    this.fx.sfx.whoosh();
    this.fx.sfx.boom(0.6);
  }

  private launchWall(wall: Piece[], dir: THREE.Vector3) {
    const stage = this.stage, ph = this.physics, mid = new THREE.Vector3(), ice = wall.some((p) => p.tile === TILE.ice);
    let n = 0;
    for (const p of wall) {
      if (p.gone) continue;
      if (p.kind === 'kinematic') ph.settle(p);
      if (p.kind === 'fixed' && !ph.release(p)) continue;
      mid.add(p.pos);
      n++;
      p.thrown = ph.time;
      p.body.setGravityScale(0.35, true);
      p.body.setLinvel({ x: dir.x * 25 + (Math.random() - 0.5) * 2, y: 1.6 + Math.random() * 1.2, z: dir.z * 25 + (Math.random() - 0.5) * 2 }, true);
      p.body.setAngvel({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: (Math.random() - 0.5) * 2 }, true);
      stage.after(0.7, () => { if (!p.gone && p.kind === 'dynamic') p.body.setGravityScale(1, true); });
    }
    const i = this.walls.indexOf(wall);
    if (i >= 0) this.walls.splice(i, 1);
    if (!n) return;
    mid.divideScalar(n);
    stage.hitStop(0.05);
    stage.onRepulse(mid, 7, dir);
    // it ploughs through whatever is in the way
    const hurt = new Set<object>(), side = new THREE.Vector3(-dir.z, 0, dir.x);
    for (let k = 0; k < 12; k++) stage.after(k * 0.06, () => stage.branded(ice ? 'ice' : 'stone', () => {
      const at = mid.clone().addScaledVector(dir, k * 1.5);
      ph.smash(at, 2.2, dir, 11);
      for (const t of stage.targets) {
        if (!t.alive || hurt.has(t)) continue;
        const d = t.pos.clone().sub(at);
        if (Math.abs(d.dot(dir)) < 1.6 + t.radius && Math.abs(d.dot(side)) < 3.6 + t.radius && Math.abs(d.y) < 4 + t.radius) { hurt.add(t); t.damage(110, 'blast', at); if (ice) t.freeze?.(2.5); }
      }
      if (k % 2 === 0) this.fx.dust(at.setY(stage.ground(at.x, at.z) + 0.3), 1.6);
    }));
    this.fellTrees(mid.clone().addScaledVector(dir, 6), 3);
    this.hoop(ice ? 'frost' : 'sand', mid, 4, 0.4, 0.22, dir, 1);
    this.fx.sfx.at(mid).boom(1.4);
    this.fx.sfx.rumble(1.1, 0.5);
    stage.shake(mid, 2);
  }

  /** The ground takes a blow from the player. `drop` is how far they fell into it. */
  stomp(drop = 0) {
    if ((this.cooldown.stomp ?? 0) > 0) return;
    this.cooldown.stomp = 1.4;
    const el: Element = this.active ? this.move.element : 'earth', k = Math.min(1, drop / 14), n: P = { radius: 9 + k * 6, strength: 7.5 + k * 5, dmg: 32 + k * 70, lift: 1, brk: 0 };
    if (el === 'water') {
      this.nova('air', n);
      const f = this.stage.feet.clone();
      this.stage.terrain.frost(f, n.radius * 0.8, 0.9);
      this.stage.nature.douse(f, n.radius);
      this.stage.branded('ice', () => this.freeze(f, n.radius * 0.7, 2));
      this.fx.sfx.ice();
    } else this.nova(el, el === 'fire' ? { ...n, lift: 0.5 } : n);
  }

  // ------------------------------------------------------------------ pillars and geysers

  private zone(point: THREE.Vector3, el: Element, n: P) {
    const ribs: Ribbon[] = [];
    if (!n.column) {
      const count = el === 'fire' ? 5 : el === 'water' ? 3 : 4;
      for (let i = 0; i < count; i++) ribs.push(this.flows.ribbon(STYLE[el], 22, 6));
    }
    this.zones.push({ pos: point, t: 0, dur: n.dur, el, n, tick: 0, ribs, crown: 0 });
    const fx = this.fx;
    this.hoop(STYLE[el], point.clone().setY(point.y + 0.2), n.radius * 1.3, 0.45, el === 'air' ? 0.3 : 0.14);
    this.stage.terrain.ripple(point, 1.5);
    this.stage.shake(point, 1.3);
    if (n.column) {
      const tall = 5.5;
      this.physics.explode(point.clone().setY(point.y + 0.3), n.radius, 9, { lift: n.lift, damage: 0, spare: ROCK });
      // the land itself is pushed up into a flat-topped stack: stand on it and it carries you
      void tall;
      for (let k = 1; k <= 8; k++) this.stage.after(k * 0.04, () => this.stage.terrain.raise(point, 2.7, 3.6 / 8, 0.25));
      this.arcs('sand', point, 7, 4, 9, 14, 0.2, 0.9);
      fx.debris(point, 20, 7, '#8a7460', 0.18, 1.3);
      fx.dust(point, 3);
      fx.sfx.rumble(0.8, 0.6);
      fx.sfx.boom(1.3);
    } else if (el === 'fire') fx.sfx.boom(1.2);
    else fx.sfx.whoosh();
    if (el === 'water') {
      // the geyser breaks the ground open and leaves a pool behind
      this.stage.terrain.dig(point, 2.4, 1.5);
      this.stage.nature.wet(point, n.radius * 1.6);
    }
    this.stage.onHaptic(0.8, 120);
  }

  private updateZones(dt: number) {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i], n = z.n, R = n.radius;
      z.t += dt;
      const at = z.pos.clone().setY(z.pos.y + 0.5);
      if (z.el === 'air') {
        // stand in an updraft and it throws you skyward
        const f = this.stage.feet;
        if (Math.hypot(f.x - z.pos.x, f.z - z.pos.z) < R && f.y - z.pos.y < 30) this.flight.thrust(this.v.set(0, 30, 0), true, true);
        this.stage.nature.gust(this.v.set(Math.cos(this.time * 3), 0, Math.sin(this.time * 3)), 4);
      }
      if (z.el === 'fire') this.fx.glowAt(this.v.copy(z.pos).setY(z.pos.y + 3), COLOR.fire, 3);
      if (!n.column) {
        const fade = Math.min(1, (z.dur - z.t) / 0.35), up = ease(Math.min(1, z.t / 0.3));
        const T = this.time;
        if (z.el === 'fire') {
          // a twisting core of flame with four tongues winding up around it
          const H = 11 * up;
          this.helix(z.ribs[0], z.pos, 0, H, R * 0.08, R * 0.05, 0.6, T * 3, R * 0.4, fade, 0.05);
          for (let k = 1; k < 5; k++) this.helix(z.ribs[k], z.pos, 0, H * 0.9, R * 0.6, R * 0.28, 1.3, k * 1.571 - T * 5, R * 0.2, fade, 0.2);
        } else if (z.el === 'water') {
          // a solid column of water with two streams climbing it, and a crown falling from the top
          const H = 9 * up;
          this.helix(z.ribs[0], z.pos, 0, H, R * 0.05, R * 0.05, 0.5, T * 2, R * 0.3, fade, 0);
          for (let k = 1; k < 3; k++) this.helix(z.ribs[k], z.pos, 0, H * 0.95, R * 0.42, R * 0.3, 1.6, k * 3.1416 - T * 6, R * 0.09, fade, 0);
          z.crown -= dt;
          if (z.crown <= 0 && up > 0.9) {
            z.crown = 0.16;
            this.fx.splash(this.v.set(z.pos.x + (Math.random() - 0.5) * R * 0.5, this.stage.ground(z.pos.x, z.pos.z), z.pos.z + (Math.random() - 0.5) * R * 0.5), 1.3);
            this.arcs('water', z.pos.clone().setY(z.pos.y + H), 3, R * 0.9, 2.5, 11, 0.13, 0.9);
          }
        } else {
          // wind: wide streaks spiralling up and outward
          const H = 11 * up;
          for (let k = 0; k < 4; k++) this.helix(z.ribs[k], z.pos, 0, H, R * 0.3, R * 0.85, 1.2, k * 1.571 - T * 7, R * 0.16, fade, 0);
        }
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * 6.28, r = Math.random() * R * 0.6;
          this.v.set(Math.cos(a) * r, 0.2, Math.sin(a) * r).add(z.pos);
          this.puff(z.el, this.v, new THREE.Vector3((Math.random() - 0.5) * 2, 9 + Math.random() * 12, (Math.random() - 0.5) * 2), 2);
        }
      }
      z.tick -= dt;
      if (z.tick <= 0) {
        z.tick = 0.12;
        this.brand(z.el, n);
        this.physics.explode(at, R, 5, { lift: n.lift, damage: (n.dmg * 0.12) / z.dur, release: R * 0.8, spare: n.column ? ROCK : undefined });
        if (z.el === 'fire') { this.stage.terrain.burn(z.pos, R * 0.8, 0.3); this.fx.flash(at, COLOR.fire, 0.7); }
      }
      if (z.t >= z.dur) {
        if (z.el === 'fire') { this.fx.fire(z.pos, 1.6, 6); this.tongues(z.pos, 4, 3, R, 1); }
        for (const r of z.ribs) this.flows.release(r);
        this.zones.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ bursts around the player

  private nova(el: Element, n: P) {
    const stage = this.stage, fx = this.fx, c = COLOR[el];
    const at = stage.feet.clone().setY(stage.feet.y + 1);
    const floor = stage.feet.clone().setY(stage.feet.y + 0.25);
    stage.hitStop(0.07);
    this.brand(el, n);
    this.physics.explode(at, n.radius, n.strength, { release: n.radius * (el === 'earth' ? 0.62 : 0.5), damage: n.dmg, lift: n.lift, breakRadius: n.brk, maxBreak: 12 });
    stage.onRepulse(at, n.radius, null);
    this.fellTrees(at, n.radius * 0.5);
    if (el === 'earth') {
      // the ground really does heave: slabs thrown up and dropped all around
      for (let k = 0; k < 14; k++) {
        const a = Math.random() * Math.PI * 2, r = 3.5 + Math.random() * (n.radius - 4);
        const p = new THREE.Vector3(stage.feet.x + Math.cos(a) * r, 0, stage.feet.z + Math.sin(a) * r);
        stage.after(r * 0.03, () => { if (k % 2) stage.terrain.raise(p, 1.6 + Math.random() * 1.4, 0.5 + Math.random() * 0.7, 0.3); else stage.terrain.dig(p, 1.5 + Math.random() * 1.2, 0.4 + Math.random() * 0.6); });
      }
    } else if (el === 'air') {
      for (let k = 0; k < 4; k++) stage.nature.gust(this.v.set(Math.cos(k * 1.57), 0, Math.sin(k * 1.57)), 9);
    }
    stage.terrain.ripple(stage.feet, 2.2);
    fx.shock(at, c, n.radius, 0.7, 0.35);
    if (el === 'fire') {
      // a wheel of fire: arms of flame sweep out along the ground and leave a burning ring
      this.pinwheel('fire', floor, n.radius, 9, 0.75, 0.55, 1.6);
      this.hoop('fire', floor, n.radius, 0.6, 0.45, UP, 1);
      this.hoop('ember', floor.clone().setY(floor.y + 0.6), n.radius * 1.1, 0.5, 0.06, UP, 1);
      stage.terrain.burn(stage.feet, n.radius * 0.6, 0.8);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * 6.28;
        const p = new THREE.Vector3(at.x + Math.cos(a) * n.radius * 0.45, 0, at.z + Math.sin(a) * n.radius * 0.45);
        p.y = stage.ground(p.x, p.z);
        stage.after(0.12 + Math.random() * 0.1, () => { fx.fire(p, 1.2, 5 + Math.random() * 3); this.tongues(p, 2, 2.6, 1, 1); });
      }
      fx.sfx.boom(2);
    } else if (el === 'earth') {
      this.pinwheel('sand', floor, n.radius, 8, 0.8, 0.5, 1.2);
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * 6.28, r = 2 + Math.random() * n.radius * 0.6;
        const p = new THREE.Vector3(at.x + Math.cos(a) * r, 0, at.z + Math.sin(a) * r);
        p.y = stage.ground(p.x, p.z);
        stage.after(r * 0.02, () => { fx.dust(p, 2.5); fx.debris(p, 8, 6, '#8a7460', 0.2, 1.4); this.arcs('sand', p, 2, 2, 7, 14, 0.2, 0.8); });
      }
      fx.sfx.rumble(2, 0.7);
      fx.sfx.boom(2.2);
      stage.shake(at, 2.5);
    } else {
      this.pinwheel('air', floor, n.radius, 12, 0.6, 0.4, 2.5);
      this.hoop('air', floor, n.radius, 0.5, 0.5, UP, 1);
      this.hoop('air', at.clone().setY(at.y + 1), n.radius * 0.7, 0.6, 0.3, UP, 1);
      for (let i = 0; i < 20; i++) this.puff('air', at, this.v.randomDirection().setY(0.15).multiplyScalar(n.radius * 1.6), 2.5);
      fx.sfx.whoosh();
      fx.sfx.boom(1.4);
    }
    stage.onHaptic(1, 200);
  }

  // ------------------------------------------------------------------ the boulder

  private raise(aim: Aim, n: P) {
    if (this.boulder || !this.ready(0.8)) return;
    const { point } = this.groundPoint(aim, 2.2, 3.2);
    const s = n.size;
    const piece = this.physics.add({
      p: point.clone().setY(point.y - s * 0.42), size: new THREE.Vector3(s, s * 0.85, s * 0.95), tile: ROCK, tint: new THREE.Color('#dcd6cc'), density: 2.6, kind: 'dynamic', temp: true, frag: false,
      uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
    });
    piece.body.setGravityScale(0, true);
    // the ground bulges, splits, and lets go of it; until it is clear nothing holds it back
    piece.collider?.setSensor(true);
    this.stage.terrain.raise(point, s * 1.1, 0.4, 0.1);
    for (let k = 0; k < 3; k++) this.stage.after(0.1 + k * 0.11, () => {
      this.stage.terrain.dig(point, s * 0.95, s * 0.42);
      this.arcs('sand', point, 4, 2, 4 + k, 14, 0.13, 0.7);
      this.fx.debris(point, 6, 4.5, '#8a7460', 0.15, 1.2);
      this.fx.sfx.at(point).crack();
    });
    this.boulder = { piece, thrown: false, t: 0, last: piece.pos.clone(), trail: null };
    this.fx.dust(point, 2.5);
    this.stage.terrain.ripple(point, 1.2);
    this.fx.sfx.rumble(0.8, 0.5);
    this.stage.onHaptic(0.6, 120);
  }

  private hurl(aim: Aim) {
    const b = this.boulder;
    if (!b || b.thrown) return;
    if (b.piece.gone) { this.boulder = null; return; }
    b.thrown = true;
    b.t = 0;
    b.piece.collider?.setSensor(false);
    b.piece.body.setGravityScale(0.35, true);
    b.piece.body.setLinvel({ x: aim.dir.x * 44, y: aim.dir.y * 44 + 1, z: aim.dir.z * 44 }, true);
    b.piece.thrown = this.physics.time;
    b.trail = this.flows.stream({ style: 'sand', life: 0.3, radius: 0.55, grow: 1.8, points: 14, sides: 6 });
    this.hoop('sand', b.piece.pos, 2.4, 0.35, 0.16, aim.dir, 0.6);
    this.fx.sfx.whoosh();
    this.stage.onHaptic(1, 120);
  }

  private updateBoulder(dt: number, aim: Aim | null) {
    const b = this.boulder;
    if (!b) return;
    const p = b.piece;
    if (!b.thrown) {
      if (p.gone || !aim) { this.boulder = null; return; }
      const target = aim.origin.clone().addScaledVector(aim.dir, 3.4).setY(aim.origin.y + aim.dir.y * 3.4 + 0.2);
      this.v.subVectors(target, p.pos).multiplyScalar(8);
      // slow while the ground still has hold of it, then free
      b.t += dt;
      const most = 2.4 + 24 * Math.min(1, (b.t / 0.55) ** 3);
      if (this.v.length() > most) this.v.setLength(most);
      if (b.t < 0.5) { this.v.x *= 0.35; this.v.z *= 0.35; this.v.y = Math.max(this.v.y, 2.6); }
      else if (p.collider?.isSensor()) p.collider.setSensor(false);
      if (b.t < 0.9) for (let k = 0; k < 2; k++) this.puff('earth', this.w.copy(p.pos).add(this.v.clone().randomDirection().multiplyScalar(0.7)).setY(p.pos.y - 0.6), new THREE.Vector3(0, -1.5, 0), 0.9);
      p.body.setLinvel(this.v, true);
      p.body.setAngvel({ x: 0.6, y: 1.1, z: 0.3 }, true);
      // grit drawn up off the ground while it hangs there
      if (Math.random() < 0.5) {
        const a = Math.random() * 6.28;
        this.fx.smoke.emit(this.v.set(p.pos.x + Math.cos(a), this.stage.ground(p.pos.x, p.pos.z) + 0.1, p.pos.z + Math.sin(a)), this.w.set(-Math.cos(a), 2.5, -Math.sin(a)), this.c.setHSL(0.09, 0.3, 0.45), 0.7, { size: 0.2, grow: 1, alpha: 0.4, drag: 0.8 });
      }
      return;
    }
    b.t += dt;
    const v = p.gone ? null : p.body.linvel();
    const speed = v ? Math.hypot(v.x, v.y, v.z) : 0;
    if (p.gone || (b.t > 0.06 && speed < 26) || b.t > 4) {
      const at = (p.gone ? b.last : p.pos).clone();
      b.trail?.stop();
      this.boulder = null;
      if (!p.gone) this.physics.fracture(p);
      this.stage.hitStop(0.06);
      this.impact(at, 'earth', { radius: 6.5, strength: 11, brk: 2.6, maxBreak: 16, dmg: 130 }, 1);
      this.stage.terrain.ripple(at, 1.6);
      return;
    }
    b.last.copy(p.pos);
    b.trail?.feed(p.pos);
    if (Math.random() < 0.6) this.puff('earth', p.pos, this.v.randomDirection(), 1.5);
  }

  // ------------------------------------------------------------------ whirlwinds

  private spin(point: THREE.Vector3, dir: THREE.Vector3, el: Element, n: P) {
    const ribs: Ribbon[] = [];
    const count = n.radius > 12 ? 7 : 5;
    for (let i = 0; i < count; i++) ribs.push(this.flows.ribbon(el === 'fire' ? 'fire' : 'air', 26, 6));
    // a whirlwind of air also carries dust, or you would hardly see it
    if (el !== 'fire') for (let i = 0; i < 2; i++) ribs.push(this.flows.ribbon('sand', 26, 6));
    this.vortices.push({ pos: point, dir, t: 0, el, n, tick: 0, ang: 0, ribs });
    this.hoop(STYLE[el], point.clone().setY(point.y + 0.3), n.radius, 0.6, 0.3);
    this.fx.sfx.whoosh();
    this.fx.sfx.rumble(Math.min(4, n.dur), 0.45);
    if (n.radius > 12) { this.stage.world.setMood('#3a4658', 0.55, 0.7); this.stage.hitStop(0.06); }
    this.stage.onHaptic(0.9, 200);
  }

  /** A whirlwind that somebody leads about. `lead`: where it is now, how wide, and how much it tears loose. */
  whirl(at: THREE.Vector3, radius: number) {
    this.spin(at.clone(), new THREE.Vector3(), 'air', { ...MOVES.find((m) => m.id === 'twister')!.n, radius, dur: 1e6, speed: 0, rip: 0, dmg: 0 });
    const vx = this.vortices[this.vortices.length - 1];
    vx.led = true;
    for (const r of vx.ribs) this.flows.release(r); // (whoever leads it draws it)
    vx.ribs = [];
    return {
      lead: (to: THREE.Vector3, r: number, rip: number) => { vx.pos.x = to.x; vx.pos.z = to.z; vx.n.radius += (r - vx.n.radius) * 0.08; vx.n.rip = rip; },
      end: () => { if (vx.n.dur > 1e5) vx.n.dur = vx.t + 0.5; },
    };
  }

  private updateVortices(dt: number) {
    const stage = this.stage;
    for (let i = this.vortices.length - 1; i >= 0; i--) {
      const vx = this.vortices[i], n = vx.n, R = n.radius;
      vx.t += dt;
      this.brand(vx.el, n);
      vx.ang += dt * 5;
      vx.pos.addScaledVector(vx.dir, n.speed * dt);
      vx.pos.y = stage.ground(vx.pos.x, vx.pos.z);
      if (vx.el === 'air') stage.nature.gust(this.v.set(Math.cos(vx.ang * 0.3), 0, Math.sin(vx.ang * 0.3)), R > 12 ? 14 : 7); // the meadow thrashes, and fire runs before it
      const height = R * 2.2;
      const center = vx.pos.clone().setY(vx.pos.y + R * 0.55);
      if (vx.el === 'fire') this.fx.glowAt(center, COLOR.fire, 3.5);
      // the funnel: ribbons winding up, narrow at the ground and wide at the top, leaning as it travels
      const show = Math.min(1, vx.t / 0.5, (n.dur - vx.t) / 0.5);
      const main = vx.el === 'fire' ? vx.ribs.length : vx.ribs.length - 2;
      for (let k = 0; k < vx.ribs.length; k++) {
        const dusty = k >= main;
        const ph = (k / (dusty ? 2 : main)) * 6.283 - vx.ang * (dusty ? 1.5 : 1);
        const wob = 1 + 0.12 * Math.sin(this.time * 3 + k * 1.7);
        if (dusty) this.helix(vx.ribs[k], vx.pos, 0, height * 0.7, R * 0.05, R * 0.3, 1.8, ph, R * 0.07, show * 0.8, 0.1);
        else this.helix(vx.ribs[k], vx.pos, 0.1, height * ease(Math.min(1, vx.t / 0.6)), R * 0.1 * wob, R * 0.7 * wob, 1.5, ph, R * (vx.el === 'fire' ? 0.1 : 0.12), show, vx.el === 'fire' ? 0.15 : 0);
      }
      const count = R > 12 ? 4 : 2;
      for (let k = 0; k < count; k++) {
        const h = Math.random() * height;
        const r = R * (0.12 + 0.55 * (h / height));
        const a = vx.ang * (1.6 - h / height) + k * 2.1 + Math.random() * 6;
        this.v.set(vx.pos.x + Math.cos(a) * r, vx.pos.y + h, vx.pos.z + Math.sin(a) * r);
        this.puff(vx.el, this.v, new THREE.Vector3(-Math.sin(a) * 9, 3 + Math.random() * 3, Math.cos(a) * 9), 2 + R * 0.12);
        if (vx.el === 'air' && k < 1) stage.fx.smoke.emit(this.v, new THREE.Vector3(-Math.sin(a) * 7, 2, Math.cos(a) * 7), this.c.set('#b9b2a4'), 0.9, { size: 0.6 + R * 0.05, grow: 1.5, alpha: 0.28, drag: 0.8 });
      }
      vx.tick -= dt;
      const rip = vx.tick <= 0;
      if (rip) vx.tick = 0.12;
      this.physics.attract(center, R * 1.5, 24, dt, rip && n.rip ? R * 0.55 : 0, rip ? n.rip : 0);
      if (rip) {
        for (const t of stage.targets) if (t.alive && Math.hypot(t.pos.x - vx.pos.x, t.pos.z - vx.pos.z) < R * 0.7 + t.radius) t.damage(n.dmg * 0.12 * 2.5, 'blast', vx.pos);
        if (n.rip && Math.random() < 0.4) this.fellTrees(vx.pos, R * 0.45);
        if (vx.el === 'fire') {
          stage.terrain.burn(vx.pos, R * 0.5, 0.35);
          if (Math.random() < 0.3) stage.fx.fire(vx.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * R, 0, (Math.random() - 0.5) * R)), 1, 5);
        }
        if (Math.random() < 0.5) stage.fx.dust(vx.pos, 2);
        stage.shake(vx.pos, R > 12 ? 0.9 : 0.4);
      }
      if (vx.t >= n.dur) {
        if (vx.led) { this.vortices.splice(i, 1); for (const r of vx.ribs) this.flows.release(r); this.hoop(STYLE.air, center, R, 0.5, R * 0.04); continue; }
        this.physics.explode(center, R * 1.6, 11, { release: 0.01, lift: 0.6, damage: n.dmg });
        this.hoop(STYLE[vx.el], center, R * 1.5, 0.6, R * 0.05);
        this.pinwheel(STYLE[vx.el], vx.pos.clone().setY(vx.pos.y + 0.3), R * 1.4, 7, 0.6, R * 0.05, 2);
        stage.fx.sfx.boom(1.5);
        if (R > 12) stage.world.setMood('#000', 0);
        for (const r of vx.ribs) this.flows.release(r);
        this.vortices.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ things falling from the sky

  private updateRains(dt: number) {
    for (let i = this.rains.length - 1; i >= 0; i--) {
      const r = this.rains[i], n = r.n;
      r.t += dt;
      if (r.t < 0) continue;
      const due = Math.min(n.count, Math.floor((r.t / (r.el === 'earth' ? 0.9 : n.dur)) * n.count) + 1);
      while (r.made < due) {
        r.made++;
        const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * n.area;
        const target = new THREE.Vector3(r.center.x + Math.cos(a) * d, 0, r.center.z + Math.sin(a) * d);
        target.y = this.stage.ground(target.x, target.z);
        const from = target.clone().add(new THREE.Vector3(8 + Math.random() * 6, 55, (Math.random() - 0.5) * 10));
        const vel = target.clone().sub(from).normalize().multiplyScalar(n.speed);
        let rise: Rise | null = null;
        if (r.el === 'earth') {
          // every one of them is torn out of the ground around the place, thrown up, and comes back down
          const b = Math.random() * 6.28, out = n.area * (0.7 + Math.random() * 0.8);
          from.copy(target).add(this.v.set(4 + Math.random() * 4, 30, (Math.random() - 0.5) * 8));
          vel.copy(target).sub(from).normalize().multiplyScalar(n.speed);
          rise = this.unearth(new THREE.Vector3(r.center.x + Math.cos(b) * out, 0, r.center.z + Math.sin(b) * out), n.size, from.clone(), 0.7);
          this.fx.sfx.at(rise.from).crack();
        }
        this.fire({ origin: from, dir: vel.clone().normalize() }, r.el, n, 1, from, vel, rise);
      }
      if (r.made >= n.count) this.rains.splice(i, 1);
    }
  }

  // ------------------------------------------------------------------ shields

  private raiseShield(el: Element, n: P) {
    this.dropShield();
    const scene = this.stage.scene;
    const s: Shield = { pits: [], t: 0, n, el, tick: 0, mesh: null, ribs: [], rocks: [] };
    if (el === 'water') {
      // a shell of running water with three streams circling it
      s.mesh = new THREE.Mesh(this.shellGeo, this.bubbleMat);
      s.mesh.scale.setScalar(n.radius);
      s.mesh.renderOrder = 5;
      scene.add(s.mesh);
      for (let i = 0; i < 3; i++) s.ribs.push(this.flows.ribbon('water', 22, 6));
      this.gather.summon('water', () => this.stage.feet.clone().setY(this.stage.feet.y + 1), 3);
    } else if (el === 'earth') {
      // slabs of stone that circle you
      for (let i = 0; i < 7; i++) {
        const m = new THREE.Mesh(this.rocks[i % 3], this.rockMat);
        m.scale.set(0.55 + Math.random() * 0.3, 0.8 + Math.random() * 0.5, 0.4 + Math.random() * 0.2);
        scene.add(m);
        s.rocks.push(m);
        // each comes out of its own hole
        const a = (i / 7) * 6.283, pit = new THREE.Vector3(this.stage.feet.x + Math.cos(a) * n.radius, 0, this.stage.feet.z + Math.sin(a) * n.radius);
        s.pits.push(this.unearth(pit, 0.6, null, 1).from);
        m.position.copy(s.pits[i]);
      }
      for (let i = 0; i < 2; i++) s.ribs.push(this.flows.ribbon('sand', 22, 6));
    } else for (let i = 0; i < 6; i++) s.ribs.push(this.flows.ribbon('air', 22, 6));
    this.shield = s;
    this.guard = n.guard;
    this.hoop(STYLE[el], this.stage.feet.clone().setY(this.stage.feet.y + 0.3), n.radius * 1.4, 0.5, 0.14, UP, 0.5);
    this.fx.sfx.charge(0.5);
    this.stage.onHaptic(0.7, 150);
  }

  private updateShield(dt: number) {
    const s = this.shield;
    if (!s) return;
    const stage = this.stage, n = s.n, R = n.radius, T = this.time;
    s.t += dt;
    const center = stage.feet.clone().setY(stage.feet.y + 1.1);
    const left = n.dur - s.t;
    const show = Math.min(1, left / 0.6, s.t / 0.3);
    if (s.el === 'water') {
      s.mesh!.position.copy(center);
      s.mesh!.rotation.y += dt * 0.5;
      s.mesh!.scale.setScalar(R * (0.05 + 0.95 * ease(THREE.MathUtils.clamp((s.t - 0.3) / 0.35, 0, 1))) * (1 + Math.sin(T * 3) * 0.01));
      s.mesh!.visible = show > 0.02 && s.t > 0.3;
      for (let k = 0; k < 3; k++) this.orbit(s.ribs[k], center, R * 1.02, 0.5 + k * 0.9, k * 2.1 + T * 0.3, T * (2.4 + k * 0.5) + k * 2, 2.6, R * 0.035, show);
    } else if (s.el === 'earth') {
      for (let k = 0; k < s.rocks.length; k++) {
        const m = s.rocks[k];
        const a = T * 1.6 + (k / s.rocks.length) * 6.283;
        const up = THREE.MathUtils.clamp((s.t - k * 0.05) / 0.5, 0, 1), down = Math.min(1, left / 0.6);
        m.position.set(center.x + Math.cos(a) * R, center.y - 0.4 + Math.sin(T * 1.3 + k * 2) * 0.7 - (1 - down) * 2.5, center.z + Math.sin(a) * R);
        if (up < 1) { m.position.lerpVectors(s.pits[k], this.v.copy(m.position), up * up * (3 - 2 * up)); m.position.y += Math.sin(up * Math.PI) * 0.7; }
        m.rotation.set(k + T * 0.7, -a, k * 0.5);
      }
      for (let k = 0; k < 2; k++) this.orbit(s.ribs[k], center.clone().setY(center.y - 0.6 + k * 0.9), R * 0.96, 0.08, 0, T * 1.6 + k * 3.14 - 0.5, 2.4, 0.16, show * 0.7);
      if (Math.random() < 0.3) { const m = s.rocks[Math.floor(Math.random() * s.rocks.length)]; this.puff('earth', m.position, this.v.set(0, -0.5, 0), 1); }
    } else {
      // rings of wind racing round at different heights
      for (let k = 0; k < s.ribs.length; k++) this.orbit(s.ribs[k], center.clone().setY(center.y - 1 + k * 0.5), R * (0.9 + 0.1 * Math.sin(T * 2 + k)), 0.12 * Math.sin(k * 1.7), k, T * (5 + (k % 3)) + k * 1.3, 3.6, R * 0.05, show);
      if (Math.random() < 0.3) { const a = Math.random() * 6.28; this.puff('air', this.v.set(center.x + Math.cos(a) * R, center.y - 0.8, center.z + Math.sin(a) * R), this.w.set(-Math.sin(a) * 6, 1, Math.cos(a) * 6), 1.6); }
    }
    s.tick -= dt;
    if (s.tick <= 0) {
      s.tick = 0.15;
      stage.onRepulse(center, R + 0.8, null);
      this.physics.explode(center, R, 4.5, { release: 0.01, lift: 0.2 });
      for (const t of stage.targets) if (t.alive && t.pos.distanceTo(center) < R + t.radius) t.damage(5, 'blast', center);
    }
    if (left <= 0) {
      if (s.el === 'water') this.arcs('water', center, 8, 4, 3, 12, 0.12, 0.8);
      else if (s.el === 'earth') for (const m of s.rocks) this.fx.debris(m.position, 5, 4, '#8a7460', 0.16, 0.8);
      this.hoop(STYLE[s.el], center, R * 1.5, 0.45, 0.12, UP, R * 0.8);
      this.dropShield();
    }
  }

  // ------------------------------------------------------------------ lightning

  private lightning(aim: Aim, n: P) {
    const stage = this.stage, fx = this.fx;
    const c = new THREE.Color('#bfe6ff');
    const hit = this.aimPoint(aim, 140);
    const start = aim.origin.clone().addScaledVector(aim.dir, 0.45);
    fx.segs.bolt(start, hit, c, 0.26, 0.024);
    fx.segs.bolt(start, hit, new THREE.Color('#ffffff'), 0.16, 0.012);
    // forks that leave the main stroke and die in the air
    const span = hit.clone().sub(aim.origin);
    for (let k = 0; k < 4; k++) {
      const from = aim.origin.clone().addScaledVector(span, 0.5 + Math.random() * 0.45);
      fx.segs.bolt(from, from.clone().add(this.v.randomDirection().multiplyScalar(2 + Math.random() * 4)), c, 0.18, 0.012);
    }
    this.flourish('fire', aim, 1);
    this.hoop('ember', hit, 4, 0.35, 0.05);
    this.arcs('ember', hit, 7, 5, 5, 9, 0.02, 0.6);
    stage.hitStop(0.05);
    stage.brand = 'spark';
    stage.nature.shock(hit);
    stage.blast(hit, { radius: 5.5, strength: 9, breakRadius: 1.7, maxBreak: 8, damage: n.dmg, fx: 0.9, color: c, burn: 1.6, trees: 1.5 });
    // it jumps to whoever stands nearest, then on from there
    const done = new Set<unknown>();
    let from = hit;
    for (let k = 0; k < n.chains; k++) {
      let best: (typeof stage.targets)[number] | null = null, bestD = 17;
      for (const t of stage.targets) {
        if (!t.alive || done.has(t)) continue;
        const d = t.pos.distanceTo(from);
        if (d < bestD) { bestD = d; best = t; }
      }
      if (!best) break;
      done.add(best);
      const to = best.pos.clone();
      fx.segs.bolt(from, to, c, 0.3, 0.03);
      fx.sparks(to, c, 16, 5);
      best.damage(n.dmg * 0.6, 'bolt', from);
      from = to;
    }
    fx.sfx.zap();
    fx.sfx.thunder();
    stage.onHaptic(1, 120);
  }

  // ------------------------------------------------------------------ the element in your hand

  /** A little of the chosen element plays around the casting hand, so you always know what you hold. */
  private updateAura(aim: Aim | null) {
    const el = this.move.element;
    const want = this.active && !!aim && !this.holding;
    if (this.aura && (!want || this.aura.el !== el)) this.dropAura();
    if (!want || !aim) return;
    const scene = this.stage.scene, T = this.time;
    if (!this.aura) {
      const a = { el, ribs: [] as Ribbon[], flame: null as Stream | null, rocks: [] as THREE.Mesh[] };
      if (el === 'fire') a.flame = this.flows.stream({ style: 'fire', speed: 0.3, life: 0.3, radius: 0.024, grow: 0.5, gravity: -1.2, wobble: 0.12, points: 10, sides: 5, fade: 1 });
      else if (el === 'water') for (let i = 0; i < 2; i++) a.ribs.push(this.flows.ribbon('water', 14, 5));
      else if (el === 'air') for (let i = 0; i < 3; i++) a.ribs.push(this.flows.ribbon('air', 14, 5));
      else for (let i = 0; i < 3; i++) {
        const m = new THREE.Mesh(this.rocks[i], this.rockMat);
        m.scale.setScalar(0.014 + i * 0.004);
        scene.add(m);
        a.rocks.push(m);
      }
      this.aura = a;
    }
    const a = this.aura, o = aim.origin;
    const busy = this.held ? 1.6 : 1;
    if (a.flame) a.flame.feed(o, UP);
    for (let k = 0; k < a.ribs.length; k++) {
      if (el === 'water') this.orbit(a.ribs[k], o, 0.06 * busy, 0.9 + k * 1.3, T * 0.7 + k * 2, T * 5 * busy + k * 3.14, 3.4, 0.009 * busy, 1);
      else this.orbit(a.ribs[k], o, (0.05 + k * 0.02) * busy, 0.5 + k * 1.1, T + k * 2, T * 9 * busy + k * 2.1, 3.2, 0.018 * busy, 1);
    }
    for (let k = 0; k < a.rocks.length; k++) {
      const ang = T * 3 * busy + k * 2.094;
      a.rocks[k].position.set(o.x + Math.cos(ang) * 0.07, o.y + Math.sin(T * 2 + k * 2) * 0.025, o.z + Math.sin(ang) * 0.07);
      a.rocks[k].rotation.set(T * 2 + k, T * 1.3, k);
    }
  }

  // ------------------------------------------------------------------ per-frame

  update(dt: number, aim: Aim | null, left: Aim | null = null) {
    this.time += dt;
    if (aim) this.lastAim = aim;
    for (const k in this.cooldown) this.cooldown[k] -= dt * (1 + 0.25 * this.stage.boons.n('quick'));
    const mv = this.move, n = mv.n, el = mv.element;

    if (this.held && !aim && mv.kind !== 'hurl') { this.held = false; this.chargeOrb.visible = false; this.draw = null; }
    if (this.held) this.heldT += dt;
    this.tick -= dt;
    const tickNow = this.tick <= 0;
    if (tickNow) this.tick = 0.09;
    this.sound -= dt;

    for (const j of this.jets.values()) j.used = false;
    let whipOn = false, wakeOn = false, pullOn = false;
    if (dt > 0 && mv.kind === 'stream') {
      let on = false;
      if (this.held && aim) { this.stream(aim, el, n, tickNow, 'R'); on = true; }
      if (n.both && left) { this.stream(left, el, n, tickNow, 'L'); on = true; }
      if (on && this.sound <= 0) { this.sound = el === 'fire' ? 0.22 : 0.3; this.fx.sfx.whoosh(); }
    }
    // the grips (or clenched fists) are flamethrowers whatever power is chosen
    if (dt > 0 && (this.grips.R || this.grips.L)) {
      if (this.grips.R) this.stream(this.grips.R, 'fire', JET.n, tickNow, 'GR', 'jet');
      if (this.grips.L) this.stream(this.grips.L, 'fire', JET.n, tickNow, 'GL', 'jet');
      if (this.sound <= 0) { this.sound = 0.22; this.fx.sfx.whoosh(); }
    }
    if (dt > 0 && mv.kind === 'stream') {
      // (handled above)
    } else if (dt > 0 && this.held && aim && mv.kind === 'slash') {
      // while you draw the cut, the element follows your hand as a whip
      whipOn = true;
      this.whip ??= this.flows.stream({ style: STYLE[el], speed: 16, life: 0.32, radius: 0.07, grow: 0.5, strands: 2, spread: 0.12, twist: 3, spin: 10, gravity: el === 'water' ? 3 : el === 'fire' ? -2 : 0, points: 20, sides: 5, fade: 0.6 });
      this.whip.feed(this.v.copy(aim.origin).addScaledVector(aim.dir, 0.1), aim.dir);
      if (Math.random() < 0.5) this.puff(el, this.whip.tip, this.w.randomDirection().multiplyScalar(1.5), 0.6);
    } else if (dt > 0 && this.held && aim && mv.kind === 'fly') {
      // the wind carries you where you point, with enough lift to get off the ground
      this.flight.thrust(this.v.copy(aim.dir).multiplyScalar(n.accel).setY(aim.dir.y * n.accel + (this.flight.grounded ? 9 : 5)), true);
      const feet = this.stage.feet;
      wakeOn = true;
      this.wake ??= this.flows.stream({ style: 'air', life: 0.55, radius: 0.12, grow: 2.5, strands: 3, spread: 0.5, twist: 2.2, spin: 9, hollow: true, points: 20, sides: 5, fade: 0.5 });
      this.wake.feed(this.v.copy(feet).setY(feet.y + 0.15));
      for (let k = 0; k < 2; k++) {
        const a = Math.random() * 6.28;
        this.puff('air', this.v.set(feet.x + Math.cos(a) * 0.5, feet.y + 0.1, feet.z + Math.sin(a) * 0.5), new THREE.Vector3(-Math.sin(a) * 4, -1, Math.cos(a) * 4), 1.6);
      }
      if (this.sound <= 0) { this.sound = 0.3; this.fx.sfx.whoosh(); }
    } else if (dt > 0 && this.held && aim && mv.kind === 'pull') {
      const at = aim.origin.clone().addScaledVector(aim.dir, 2.5);
      this.physics.attract(at, n.radius, 30, dt, 0, 0);
      this.stage.counters?.sweep(aim.origin, aim.dir, n.radius + 6, 0.8, 'gather');
      // streams of air winding in toward the hand
      pullOn = true;
      while (this.pullRibs.length < 5) this.pullRibs.push(this.flows.ribbon('air', 20, 5));
      const x = this.w.crossVectors(aim.dir, UP).normalize().clone(), y = new THREE.Vector3().crossVectors(x, aim.dir);
      for (let k = 0; k < 5; k++) {
        const r = this.pullRibs[k];
        for (let j = 0; j < r.n; j++) {
          const t = j / (r.n - 1), far = t * 15, ang = k * 1.257 + t * 5 - this.time * 7, rr = t * t * 4.5;
          r.pts[j].copy(aim.origin).addScaledVector(aim.dir, 0.4 + far).addScaledVector(x, Math.cos(ang) * rr).addScaledVector(y, Math.sin(ang) * rr);
          r.rad[j] = 0.03 + t * 0.22;
          r.alp[j] = Math.min(1, (1 - t) * 3, t * 8 + 0.3);
          r.age[j] = t * 0.5;
        }
        r.commit(r.n);
      }
      for (let k = 0; k < 2; k++) {
        const p = aim.origin.clone().addScaledVector(aim.dir, 5 + Math.random() * 12).add(this.v.randomDirection().multiplyScalar(3));
        this.puff('air', p, at.clone().sub(p).multiplyScalar(2.5), 1.4);
      }
      if (this.sound <= 0) { this.sound = 0.35; this.fx.sfx.whoosh(); }
      this.stage.onHaptic(0.2, 30);
    }
    for (const [hand, j] of this.jets) if (!j.used) { j.s.stop(); this.jets.delete(hand); }
    if (!whipOn && this.whip) { this.whip.stop(); this.whip = null; }
    if (!wakeOn && this.wake) { this.wake.stop(); this.wake = null; }
    if (!pullOn && this.pullRibs.length) { for (const r of this.pullRibs) this.flows.release(r); this.pullRibs.length = 0; }

    // the element gathering at the hand for a charged bolt
    if (this.held && aim && mv.kind === 'bolt' && n.charge && this.heldT > 0.25) {
      const k = Math.min(1, (this.heldT - 0.25) / 1.2);
      const size = 0.05 + 0.15 * k;
      const at = aim.origin.clone().addScaledVector(aim.dir, size * 1.25 + 0.3);
      this.chargeOrb.visible = true;
      this.chargeOrb.position.copy(at);
      this.chargeOrb.lookAt(this.v.copy(at).add(UP));
      this.chargeOrb.rotateZ(this.time * 5);
      this.chargeOrb.scale.setScalar(size * (1 + Math.sin(this.time * 40) * 0.05));
      this.chargeShell.material = flowMaterial(STYLE[el]);
      if (el === 'fire') this.fx.glowAt(at, COLOR.fire, 0.6 + k * 1.6);
      for (let i = 0; i < 2; i++) {
        const off = new THREE.Vector3().randomDirection().multiplyScalar(size + 0.3 + k * 0.4);
        this.puff(el, at.clone().add(off), off.multiplyScalar(-6), 0.3);
      }
      if (Math.random() < 0.25) {
        // flames drawn in from all around
        const off = new THREE.Vector3().randomDirection().multiplyScalar(0.5 + k * 0.5), o = at.clone();
        this.flows.play({
          style: 'ember', dur: 0.3, points: 8, sides: 4,
          path: (t, kk, p) => p.copy(o).addScaledVector(off, Math.max(0, 1 - kk - t * 0.25)),
          radius: (t) => 0.012 * (1 - t),
        });
      }
      this.stage.onHaptic(0.1 + k * 0.4, 20);
    }

    // fire from both hands, or a wind, takes over from whatever you were standing on
    if (this.ride.waiting && ((this.grips.R && this.grips.L) || (this.held && mv.kind === 'fly'))) this.ride.drop();
    this.ride.update(dt, this.held && mv.kind === 'ride' ? aim : null, (share) => this.feed(mv, share));
    this.updateAura(dt > 0 || this.aura ? aim : null);
    this.gather.update(dt, this.active ? el : null, this.flight.flying, this.time);
    this.updateCurtain(dt);
    this.updateBoulder(dt, aim);
    this.updateShots(dt);
    this.updateZones(dt);
    this.updateVortices(dt);
    this.updateRains(dt);
    this.updateShield(dt);
  }
}
