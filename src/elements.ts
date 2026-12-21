import * as THREE from 'three';
import type { Stage, BlastOpts } from './stage';
import type { Aim } from './spells';
import type { Piece } from './pieces';
import { TILE } from './atlas';
import { Wedge } from './slice';

/**
 * The four elements. Each has ten moves, and every move is one of a handful
 * of shapes (a bolt, a stream, a wave along the ground...) dressed in its
 * element: fire burns, water shoves and freezes, earth raises stone, air throws.
 */
export type Element = 'fire' | 'water' | 'earth' | 'air';
type Kind = 'bolt' | 'stream' | 'slash' | 'wave' | 'wall' | 'zone' | 'nova' | 'hurl' | 'vortex' | 'rain' | 'shield' | 'fly' | 'lightning' | 'pull';
type P = Record<string, number>;
export interface Move { id: string; name: string; element: Element; kind: Kind; hint: string; n: P }

/** What a move needs from the player's body: a push (to fly) and whether they are in the air. */
export interface Flight { thrust(accel: THREE.Vector3, lift?: boolean): void; readonly flying: boolean; readonly grounded: boolean }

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
  m('fire', 'jet', 'Flamethrower', 'stream', 'Hold to pour fire. Point both hands at the ground to fly', { range: 16, cone: 13, push: 5, dmg: 9, thrust: 11, both: 1 }),
  m('fire', 'whip', 'Fire Whip', 'slash', 'Hold and draw a burning cut', { range: 26, budget: 50 }),
  m('fire', 'trail', 'Blazing Trail', 'wave', 'A line of fire races along the ground', { len: 30, radius: 3.2, strength: 7, brk: 1, dmg: 34 }),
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
  m('water', 'geyser', 'Geyser', 'zone', 'Water bursts up from the ground', { radius: 4.5, dur: 1.6, lift: 3.2, dmg: 90 }),
  m('water', 'frost', 'Frost Breath', 'stream', 'Hold to freeze whatever you sweep', { range: 14, cone: 18, push: 2.5, dmg: 5, freeze: 3 }),
  m('water', 'bubble', 'Bubble Shield', 'shield', 'A shell of water that turns attacks away', { radius: 4.2, dur: 7, guard: 0.7 }),
  m('water', 'hail', 'Hailstorm', 'rain', 'Ice falls and freezes', { count: 18, area: 12, dur: 2.6, size: 0.22, speed: 50, radius: 4, strength: 7, brk: 1.6, maxBreak: 5, dmg: 40, freeze: 2.5 }),
  m('water', 'tidal', 'Tidal Wave', 'wave', 'A wall of water sweeps the village', { len: 46, step: 3, radius: 7, strength: 15, brk: 2.2, dmg: 70, width: 3, lift: 0.9 }),
  // ---------------------------------------------------------------- earth
  m('earth', 'stone', 'Stone Shot', 'bolt', 'A heavy rock that breaks walls', { speed: 48, size: 0.22, radius: 4, strength: 9, brk: 2.4, maxBreak: 16, dmg: 44, grav: 3 }),
  m('earth', 'boulder', 'Boulder Hurl', 'hurl', 'Hold to raise a boulder, let go to throw it', { size: 1.5 }),
  m('earth', 'rockwall', 'Rock Wall', 'wall', 'Raise a wall of stone where you point', { cols: 7, rows: 4 }),
  m('earth', 'espikes', 'Earth Spikes', 'wave', 'Stone teeth erupt in a line', { len: 28, radius: 3, strength: 7, brk: 1.2, dmg: 38, spike: 1 }),
  m('earth', 'launch', 'Stone Pillar', 'zone', 'A pillar punches up and throws things skyward', { radius: 3.2, dur: 0.5, lift: 3.5, dmg: 80, column: 1 }),
  m('earth', 'stomp', 'Quake Stomp', 'nova', 'The ground heaves and buildings come down', { radius: 15, strength: 10, dmg: 55, lift: 1.2, brk: 0 }),
  m('earth', 'guard', 'Stone Guard', 'shield', 'Circling stone that soaks up blows', { radius: 3.4, dur: 8, guard: 0.85 }),
  m('earth', 'sand', 'Sand Blast', 'stream', 'Hold for a scouring blast of sand', { range: 15, cone: 20, push: 7, dmg: 8 }),
  m('earth', 'rockfall', 'Rockfall', 'rain', 'Boulders drop from above', { count: 10, area: 9, dur: 2, size: 0.5, speed: 38, radius: 5, strength: 10, brk: 2.6, maxBreak: 12, dmg: 70 }),
  m('earth', 'fault', 'Faultline', 'wave', 'The ground splits open in a long line', { len: 48, step: 4, radius: 6.5, strength: 11, brk: 3, dmg: 90, crater: 4.2, spike: 1 }),
  // ---------------------------------------------------------------- air
  m('air', 'abullet', 'Air Bullet', 'bolt', 'A burst of air that throws things far', { speed: 85, size: 0.16, radius: 5, strength: 13, brk: 0, dmg: 26 }),
  m('air', 'gale', 'Gale', 'stream', 'Hold for a wind that clears everything away', { range: 24, cone: 22, push: 14, dmg: 5 }),
  m('air', 'blade', 'Wind Blade', 'slash', 'Hold and draw. It cuts to the horizon', { range: 150, budget: 120 }),
  m('air', 'rider', 'Skyrider', 'fly', 'Hold and point: the wind carries you there', { accel: 20 }),
  m('air', 'updraft', 'Updraft', 'zone', 'A rising column that lifts everything', { radius: 5.5, dur: 2, lift: 4, dmg: 40 }),
  m('air', 'burst', 'Air Burst', 'nova', 'A blast of air in every direction', { radius: 16, strength: 17, dmg: 40, lift: 0.8, brk: 0 }),
  m('air', 'vacuum', 'Vacuum', 'pull', 'Hold to drag things in, let go to fling them', { radius: 18 }),
  m('air', 'twister', 'Twister', 'vortex', 'A whirlwind that tears up what it crosses', { radius: 7, dur: 6, speed: 6, rip: 1, dmg: 14 }),
  m('air', 'windwall', 'Wind Wall', 'shield', 'Whirling air that throws attacks back', { radius: 5, dur: 6, guard: 0.5 }),
  m('air', 'hurricane', 'Hurricane', 'vortex', 'A storm that swallows the village', { radius: 16, dur: 8, speed: 3.5, rip: 3, dmg: 30 }),
];

interface Shot { mesh: THREE.Mesh; vel: THREE.Vector3; age: number; el: Element; n: P; scale: number }
interface Zone { pos: THREE.Vector3; t: number; dur: number; el: Element; n: P; tick: number }
interface Vortex { pos: THREE.Vector3; dir: THREE.Vector3; t: number; el: Element; n: P; tick: number; ang: number }
interface Rain { center: THREE.Vector3; t: number; made: number; el: Element; n: P }

const UP = new THREE.Vector3(0, 1, 0);
const COLOR: Record<Element, THREE.Color> = {
  fire: new THREE.Color(ELEMENT_INFO.fire.color), water: new THREE.Color(ELEMENT_INFO.water.color),
  earth: new THREE.Color(ELEMENT_INFO.earth.color), air: new THREE.Color(ELEMENT_INFO.air.color),
};
const ROCK = TILE.earth; // raised stone uses its own tile so its own blasts can spare it

export class Bending {
  move: Move = MOVES[0];
  /** 0..1: how much of each hit is turned away while a shield is up (the game reads this). */
  guard = 0;
  private held = false;
  private heldT = 0;
  private time = 0;
  private tick = 0;
  private sound = 0;
  private lastAim: Aim | null = null;
  private cooldown: Record<string, number> = {};
  private shots: Shot[] = [];
  private zones: Zone[] = [];
  private vortices: Vortex[] = [];
  private rains: Rain[] = [];
  private walls: Piece[][] = [];
  private draw: { origin: THREE.Vector3; first: THREE.Vector3; right: THREE.Vector3 } | null = null;
  private boulder: { piece: Piece; thrown: boolean; t: number; last: THREE.Vector3 } | null = null;
  private shield: { t: number; n: P; el: Element; mesh: THREE.Mesh; tick: number } | null = null;
  private orbGeo = new THREE.IcosahedronGeometry(1, 1);
  private chargeOrb: THREE.Mesh;
  private c = new THREE.Color();
  private v = new THREE.Vector3();

  constructor(private stage: Stage, private flight: Flight) {
    this.chargeOrb = new THREE.Mesh(this.orbGeo, new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    this.chargeOrb.visible = false;
    stage.scene.add(this.chargeOrb);
  }

  get color() { return COLOR[this.move.element]; }
  /** True while a boulder is being carried (the aiming reticle hides then). */
  get holding() { return !!this.boulder && !this.boulder.thrown; }
  /** Landing-zone radius to show on the ground for the selected move. */
  get area() { const k = this.move.kind; return k === 'zone' || k === 'vortex' ? this.move.n.radius : k === 'rain' ? this.move.n.area : 0; }
  /** True for moves that also fire from the left hand. */
  get both() { return !!this.move.n.both; }

  select(move: Move) { this.end(); this.move = move; }

  private get fx() { return this.stage.fx; }
  private get physics() { return this.stage.physics; }

  private ready(seconds: number) {
    const id = this.move.id;
    if ((this.cooldown[id] ?? 0) > 0) return false;
    this.cooldown[id] = seconds;
    return true;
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

  /** One particle in the element's look. */
  private puff(el: Element, p: THREE.Vector3, v: THREE.Vector3, s = 1) {
    const fx = this.fx, c = this.c, r = Math.random();
    if (el === 'fire') fx.glow.emit(p, v, c.setHSL(0.03 + r * 0.08, 1, 0.55), 0.35 + r * 0.3, { size: 0.16 * s, grow: 1.6, gravity: 1.5, drag: 1.2, alpha: 0.3 });
    else if (el === 'water') fx.glow.emit(p, v, c.setHSL(0.56 + r * 0.04, 0.9, 0.55 + r * 0.25), 0.5 + r * 0.3, { size: 0.11 * s, gravity: -7, drag: 0.4, alpha: 0.7 });
    else if (el === 'earth') fx.smoke.emit(p, v, c.setHSL(0.09, 0.32, 0.4 + r * 0.16), 0.6 + r * 0.4, { size: 0.3 * s, grow: 1.4, gravity: -2, drag: 1.2, alpha: 0.5 });
    else fx.smoke.emit(p, v, c.set('#f4fbff'), 0.35 + r * 0.25, { size: 0.3 * s, grow: 2, drag: 1.5, alpha: 0.2 });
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
      case 'bolt': if (!n.charge && this.ready(0.16)) this.fire(aim, el, n, 1); return;
      case 'slash': this.draw = { origin: aim.origin.clone(), first: aim.dir.clone(), right: (aim.right ?? new THREE.Vector3().crossVectors(aim.dir, UP)).clone() }; return;
      case 'wave': if (this.ready(n.len > 40 ? 3 : 1)) this.wave(aim, el, n); return;
      case 'wall': if (this.ready(0.9)) this.wall(aim, el, n); return;
      case 'zone': if (this.ready(1.2)) this.zone(aim, el, n); return;
      case 'nova': if (this.ready(1.2)) this.nova(el, n); return;
      case 'hurl': this.raise(aim, n); return;
      case 'vortex': if (this.ready(n.dur * 0.8)) this.vortex(aim, el, n); return;
      case 'rain': if (this.ready(3)) this.rains.push({ center: this.groundPoint(aim, 4, 90).point, t: 0, made: 0, el, n }); this.fx.sfx.warn(); return;
      case 'shield': if (this.ready(n.dur)) this.raiseShield(el, n); return;
      case 'lightning': if (this.ready(0.5)) this.lightning(aim, n); return;
      default: return; // stream, fly and pull work while held
    }
  }

  end() {
    const aim = this.lastAim;
    const mv = this.move, n = mv.n, el = mv.element;
    const was = this.held;
    this.held = false;
    this.chargeOrb.visible = false;
    if (!was || !aim) { this.draw = null; return; }
    if (mv.kind === 'bolt' && n.charge && this.ready(0.5)) {
      const k = THREE.MathUtils.clamp((this.heldT - 0.25) / 1.2, 0, 1);
      this.fire(aim, el, n, 0.35 + 0.65 * k);
    } else if (mv.kind === 'slash' && this.draw) this.slash(aim, el, n);
    else if (mv.kind === 'hurl') this.hurl(aim);
    else if (mv.kind === 'pull' && this.heldT > 0.15) {
      this.physics.push(aim.origin, aim.dir, 24, 32, 17, 40);
      this.stage.onRepulse(aim.origin, 24, aim.dir);
      for (let i = 0; i < 5; i++) this.stage.after(i * 0.03, () => this.fx.bursts.ring(aim.origin.clone().addScaledVector(aim.dir, 1 + i * 3), aim.dir, COLOR.air, 2 + i * 2, 0.45, 0.1, 0.4 - i * 0.05));
      this.fx.sfx.whoosh();
      this.fx.sfx.boom(1);
      this.stage.onHaptic(0.9, 100);
    }
    this.draw = null;
  }

  reset() {
    const scene = this.stage.scene;
    this.held = false;
    this.draw = null;
    this.boulder = null;
    this.chargeOrb.visible = false;
    for (const s of this.shots) { scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); }
    this.shots.length = this.zones.length = this.vortices.length = this.rains.length = this.walls.length = 0;
    if (this.shield) { scene.remove(this.shield.mesh); (this.shield.mesh.material as THREE.Material).dispose(); this.shield = null; }
    this.guard = 0;
    this.cooldown = {};
  }

  // ------------------------------------------------------------------ bolts

  private fire(aim: Aim, el: Element, n: P, scale: number, from?: THREE.Vector3, vel?: THREE.Vector3) {
    const mat = el === 'earth'
      ? new THREE.MeshLambertMaterial({ color: '#8a7460', flatShading: true })
      : new THREE.MeshBasicMaterial({ color: el === 'fire' ? '#ffe2b0' : el === 'water' ? '#8fd0ff' : '#ffffff', transparent: el !== 'fire', opacity: el === 'air' ? 0.3 : 0.85, fog: false });
    const mesh = new THREE.Mesh(this.orbGeo, mat);
    mesh.position.copy(from ?? aim.origin);
    mesh.scale.setScalar(n.size * (0.5 + scale * 0.5) * (el === 'air' ? 1.6 : 1));
    this.stage.scene.add(mesh);
    this.shots.push({ mesh, vel: vel ?? aim.dir.clone().multiplyScalar(n.speed), age: 0, el, n, scale });
    if (!from) {
      for (let i = 0; i < 10; i++) this.puff(el, aim.origin, this.v.randomDirection().multiplyScalar(2).addScaledVector(aim.dir, 4));
      if (el === 'air' || scale > 0.6) this.fx.bursts.ring(aim.origin.clone().addScaledVector(aim.dir, 0.4), aim.dir, COLOR[el], 0.8 + scale, 0.25, 0.1, 0.5);
      this.fx.sfx.cast();
      if (n.charge) this.fx.sfx.whoosh();
      this.stage.onHaptic(0.4 + 0.5 * scale, 40 + 100 * scale);
    }
  }

  private impact(at: THREE.Vector3, el: Element, n: P, scale: number) {
    const c = COLOR[el], fx = this.fx;
    const o: BlastOpts = {
      radius: n.radius * scale, strength: n.strength * (0.6 + 0.4 * scale), breakRadius: n.brk * scale, maxBreak: Math.round((n.maxBreak ?? 8) * scale), damage: n.dmg * scale,
      color: c, crater: n.crater && scale > 0.6 ? n.crater * scale : 0, depth: 0.6, trees: n.radius * 0.35 * scale, lift: n.lift, fx: 0,
    };
    if (el === 'fire') { o.fx = (0.5 + n.radius * 0.16) * scale; o.burn = n.radius * 0.4 * scale; }
    if (n.radius >= 9 && scale > 0.7) this.stage.hitStop(0.07);
    this.stage.blast(at, o);
    if (el === 'fire') { if (Math.random() < 0.6) fx.fire(at, 0.7 * scale, 3.5); }
    else if (el === 'water') {
      fx.glow.burst(at, Math.round(60 * scale), 8, c, 0.7, { gravity: -9, size: 0.1, drag: 0.3 });
      fx.shock(at, c, n.radius * 0.7 * scale, 0.35, 0.45);
      fx.sfx.whoosh();
      fx.sfx.thud(1.4);
    } else if (el === 'earth') {
      fx.debris(at, Math.round(18 * scale) + 4, 7, '#8a7460', 0.16, 1);
      fx.dust(at, 2.5 * scale);
      fx.sfx.crack();
      fx.sfx.boom(0.9 * scale);
    } else {
      fx.shock(at, c, n.radius * 0.8 * scale, 0.3, 0.45);
      fx.bursts.ring(at, UP, c, n.radius * scale, 0.35, 0.1, 0.35);
      fx.dust(at, 1.5);
      fx.sfx.whoosh();
      fx.sfx.boom(0.6);
    }
    if (n.freeze) { this.freeze(at, n.radius, n.freeze); fx.sfx.ice(); }
    this.stage.onHaptic(Math.min(1, 0.5 + 0.4 * scale), 90);
  }

  private updateShots(dt: number) {
    const step = new THREE.Vector3();
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.age += dt;
      if (s.n.grav) s.vel.y -= s.n.grav * dt;
      step.copy(s.vel).multiplyScalar(dt);
      const len = step.length();
      if (len < 1e-6) continue;
      const dir = step.clone().divideScalar(len);
      const r = s.mesh.scale.x;
      const hit = this.physics.raycast(s.mesh.position, dir, len + r);
      const ground = this.stage.ground(s.mesh.position.x, s.mesh.position.z);
      if (hit || s.age > 5 || s.mesh.position.y < ground) {
        if (hit) this.impact(hit.point.clone().addScaledVector(dir, -0.1), s.el, s.n, s.scale);
        else if (s.age <= 5) this.impact(s.mesh.position.clone().setY(ground + 0.1), s.el, s.n, s.scale);
        this.stage.scene.remove(s.mesh);
        (s.mesh.material as THREE.Material).dispose();
        this.shots.splice(i, 1);
        continue;
      }
      const k = r > 0.3 ? 5 : 3;
      for (let j = 0; j < k; j++) this.puff(s.el, this.v.copy(s.mesh.position).addScaledVector(step, j / k), new THREE.Vector3().randomDirection().multiplyScalar(0.5 + r), 0.6 + r * 2.5);
      s.mesh.position.add(step);
      if (s.el === 'earth') s.mesh.rotation.x += dt * 6;
    }
  }

  // ------------------------------------------------------------------ streams

  private stream(dt: number, aim: Aim, el: Element, n: P, tickNow: boolean) {
    const speed = el === 'water' ? n.range * 1.5 : n.range * 2.3;
    const spread = Math.tan(THREE.MathUtils.degToRad(n.cone)) * 0.55;
    const start = aim.origin.clone().addScaledVector(aim.dir, 0.3);
    for (let i = 0; i < 5; i++) {
      this.v.randomDirection().multiplyScalar(spread * speed * Math.random()).addScaledVector(aim.dir, speed * (0.7 + Math.random() * 0.4));
      this.puff(el, start, this.v, 0.8 + Math.random() * 0.8);
    }
    if (n.thrust && aim.dir.y < -0.25) this.flight.thrust(this.v.copy(aim.dir).multiplyScalar(-n.thrust));
    if (!tickNow) return;
    this.physics.push(aim.origin, aim.dir, n.range, n.cone, n.push, n.dmg);
    const hit = this.physics.raycast(aim.origin, aim.dir, n.range);
    const end = hit ? hit.point : aim.origin.clone().addScaledVector(aim.dir, n.range);
    const g = this.stage.ground(end.x, end.z);
    const onGround = end.y - g < 1.2 || !!hit;
    if (el === 'fire') {
      if (onGround) this.stage.terrain.burn(end, 1.7, 0.45);
      if (onGround && Math.random() < 0.22) this.fx.fire(end.clone().setY(Math.max(g, end.y - 0.3)), 0.8, 4);
      if (Math.random() < 0.3) this.fellTrees(end, 1.3);
    } else if (el === 'air' && Math.random() < 0.3) this.fellTrees(end, 1.6);
    if (onGround && Math.random() < 0.5) this.fx.dust(end, 1);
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
    const white = new THREE.Color('#ffffff');
    for (const R of [3, 9, n.range]) {
      let prev = d.origin.clone().addScaledVector(a, R);
      for (let i = 1; i <= 10; i++) {
        const q = d.origin.clone().addScaledVector(wedge.dirAt(i / 10), R);
        this.fx.segs.timedLine(prev, q, R * 0.003 + 0.006, white, 0.3);
        this.fx.segs.timedLine(prev, q, R * 0.01 + 0.012, c, 0.26);
        if (R < 12) this.puff(el, q, this.v.copy(wedge.dirAt(i / 10)).multiplyScalar(14), 1.2);
        prev = q;
      }
    }
    const res = n.range > 100 ? this.stage.cleave(wedge, n.range, n.budget) : this.physics.cutPlane(wedge, n.range, n.budget);
    res.cuts.slice(0, 40).forEach((at, i) => {
      this.fx.sparks(at, c, 5, 4);
      if (el === 'fire' && i < 8) this.fx.fire(at, 0.7, 4);
      if (el === 'water' && i < 14) this.fx.glow.burst(at, 8, 4, c, 0.5, { gravity: -8, size: 0.08 });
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
      p: base.clone().addScaledVector(axis, h / 2 - 0.6), q, size: new THREE.Vector3(w, h, w), tile: ice ? TILE.ice : ROCK, glow: ice ? 0.45 : 0, tint: ice ? new THREE.Color('#dff6ff') : new THREE.Color('#fff4e4'),
      density: ice ? 0.9 : 2.4, kind: 'fixed', temp: true, frag: false, uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
    });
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
    for (let i = 1; i <= count; i++) {
      stage.after(i * 0.045, () => {
        const grow = 0.6 + (i / count) * 0.7;
        for (let wI = 0; wI < width; wI++) {
          const off = (wI - (width - 1) / 2) * stepLen * 1.7;
          const p = start.clone().addScaledVector(dir, 1 + i * stepLen).addScaledVector(side, off + (Math.random() - 0.5) * 0.8);
          p.y = stage.ground(p.x, p.z);
          if (n.crater) stage.terrain.crater(p, n.crater, 1.5);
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
          }
          if (el === 'fire') {
            fx.explosion(at, 0.75, c, false);
            fx.fire(p, 1.1, 5 + Math.random() * 3);
            stage.terrain.burn(p, 1.9, 0.9);
          } else if (el === 'water' && !n.spike) {
            // a rolling wall of water
            for (let k = 0; k < 26; k++) {
              this.v.set((Math.random() - 0.5) * 5, 4 + Math.random() * 9, (Math.random() - 0.5) * 5).addScaledVector(dir, 9);
              this.puff('water', p, this.v, 2.2);
            }
            for (let k = 0; k < 5; k++) fx.smoke.emit(at, this.v.randomDirection().multiplyScalar(2).setY(3 + Math.random() * 3).addScaledVector(dir, 7), this.c.set('#eaf6ff'), 1 + Math.random(), { size: 1.6, grow: 1.8, alpha: 0.3, drag: 1.1 });
          } else {
            fx.dust(at, 2);
            fx.glow.burst(at, 10, 5, c, 0.6, { size: 0.08, gravity: -3 });
          }
          stage.terrain.ripple(p, 0.8);
        }
        const mid = start.clone().addScaledVector(dir, 1 + i * stepLen);
        if (i % 2 === 1) { if (ice && n.spike) fx.sfx.ice(); else if (el === 'earth') fx.sfx.crack(); else fx.sfx.boom(0.6); }
        stage.shake(mid, n.len > 40 ? 1.4 : 0.7);
      });
    }
  }

  // ------------------------------------------------------------------ walls

  private wall(aim: Aim, el: Element, n: P) {
    const stage = this.stage, fx = this.fx;
    const ice = el === 'water';
    const { point, dir } = this.groundPoint(aim, 3.5, 16);
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const w = 0.95, h = n.rows * 0.8;
    const made: Piece[] = [];
    this.fellTrees(point, 2);
    for (let i = 0; i < n.cols; i++) {
      const p = point.clone().addScaledVector(side, (i - (n.cols - 1) / 2) * w);
      p.y = stage.ground(p.x, p.z);
      const tall = h * (0.82 + Math.random() * 0.3);
      // each column is one tall block; it shatters when something hits it
      made.push(this.physics.add({
        p: p.clone().setY(p.y + tall / 2 - 0.3), q, size: new THREE.Vector3(w, tall, 0.6), tile: ice ? TILE.ice : ROCK, glow: ice ? 0.4 : 0, tint: ice ? new THREE.Color('#dff6ff') : new THREE.Color('#fff4e4'),
        density: ice ? 0.9 : 2.4, kind: 'fixed', temp: true, frag: false, uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
      }));
      fx.debris(p, 6, 4, ice ? '#cfefff' : '#8a7460', 0.14, 1.2);
      fx.dust(p, 1.6);
    }
    this.walls.push(made);
    if (this.walls.length > 3) for (const old of this.walls.shift()!) if (!old.gone) this.physics.fracture(old);
    stage.terrain.ripple(point, 1.4);
    stage.shake(point, 1.2);
    if (ice) fx.sfx.ice(); else fx.sfx.rumble(1, 0.5);
    fx.sfx.boom(0.8);
    stage.onHaptic(0.8, 120);
  }

  // ------------------------------------------------------------------ pillars and geysers

  private zone(aim: Aim, el: Element, n: P) {
    const { point } = this.groundPoint(aim, 2.5, 80);
    this.zones.push({ pos: point, t: 0, dur: n.dur, el, n, tick: 0 });
    const fx = this.fx;
    fx.shock(point, COLOR[el], n.radius * 1.3, 0.4, 0.6);
    this.stage.terrain.ripple(point, 1.5);
    this.stage.shake(point, 1.3);
    if (n.column) {
      const tall = 5.5;
      this.physics.explode(point.clone().setY(point.y + 0.3), n.radius, 9, { lift: n.lift, damage: 0, spare: ROCK });
      this.physics.add({
        p: point.clone().setY(point.y + tall / 2 - 0.4), size: new THREE.Vector3(1.7, tall, 1.7), tile: ROCK, tint: new THREE.Color('#fff4e4'), density: 2.4, kind: 'fixed', temp: true, frag: false,
        uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
      });
      fx.debris(point, 20, 7, '#8a7460', 0.18, 1.3);
      fx.sfx.rumble(0.8, 0.6);
      fx.sfx.boom(1.3);
    } else if (el === 'fire') fx.sfx.boom(1.2);
    else fx.sfx.whoosh();
    this.stage.onHaptic(0.8, 120);
  }

  private updateZones(dt: number) {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i], n = z.n;
      z.t += dt;
      const at = z.pos.clone().setY(z.pos.y + 0.5);
      if (!n.column) {
        for (let k = 0; k < 7; k++) {
          const a = Math.random() * 6.28, r = Math.random() * n.radius * 0.6;
          this.v.set(Math.cos(a) * r, 0.2, Math.sin(a) * r).add(z.pos);
          this.puff(z.el, this.v, new THREE.Vector3((Math.random() - 0.5) * 2, 9 + Math.random() * 12, (Math.random() - 0.5) * 2), 2);
        }
      }
      z.tick -= dt;
      if (z.tick <= 0) {
        z.tick = 0.12;
        this.physics.explode(at, n.radius, 5, { lift: n.lift, damage: (n.dmg * 0.12) / z.dur, release: n.radius * 0.8, spare: n.column ? ROCK : undefined });
        if (z.el === 'fire') { this.stage.terrain.burn(z.pos, n.radius * 0.8, 0.3); this.fx.flash(at, COLOR.fire, 0.7); }
      }
      if (z.t >= z.dur) {
        if (z.el === 'fire') this.fx.fire(z.pos, 1.6, 6);
        this.zones.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ bursts around the player

  private nova(el: Element, n: P) {
    const stage = this.stage, fx = this.fx, c = COLOR[el];
    const at = stage.feet.clone().setY(stage.feet.y + 1);
    stage.hitStop(0.07);
    this.physics.explode(at, n.radius, n.strength, { release: n.radius * (el === 'earth' ? 0.62 : 0.5), damage: n.dmg, lift: n.lift, breakRadius: n.brk, maxBreak: 12 });
    stage.onRepulse(at, n.radius, null);
    this.fellTrees(at, n.radius * 0.5);
    stage.terrain.ripple(stage.feet, 2.2);
    fx.shock(at, c, n.radius, 0.7, 0.7);
    fx.bursts.ring(stage.feet.clone().setY(stage.feet.y + 0.2), UP, c, n.radius, 0.6, 0.5, 0.5);
    if (el === 'fire') {
      stage.terrain.burn(stage.feet, n.radius * 0.6, 0.8);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * 6.28;
        const p = new THREE.Vector3(at.x + Math.cos(a) * n.radius * 0.45, 0, at.z + Math.sin(a) * n.radius * 0.45);
        p.y = stage.ground(p.x, p.z);
        fx.fire(p, 1.2, 5 + Math.random() * 3);
        for (let k = 0; k < 8; k++) this.puff('fire', p, this.v.set(Math.cos(a) * 6, 3 + Math.random() * 5, Math.sin(a) * 6), 2);
      }
      fx.sfx.boom(2);
    } else if (el === 'earth') {
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * 6.28, r = 2 + Math.random() * n.radius * 0.6;
        const p = new THREE.Vector3(at.x + Math.cos(a) * r, 0, at.z + Math.sin(a) * r);
        p.y = stage.ground(p.x, p.z);
        fx.dust(p, 2.5);
        fx.debris(p, 8, 6, '#8a7460', 0.2, 1.4);
      }
      fx.sfx.rumble(2, 0.7);
      fx.sfx.boom(2.2);
      stage.shake(at, 2.5);
    } else {
      fx.bursts.ring(at, UP, c, n.radius * 0.6, 0.35, 0.3, 0.4);
      for (let i = 0; i < 40; i++) this.puff('air', at, this.v.randomDirection().setY(0.15).multiplyScalar(n.radius * 1.6), 2.5);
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
      p: point.clone().setY(point.y + s * 0.3), size: new THREE.Vector3(s, s * 0.85, s * 0.95), tile: ROCK, tint: new THREE.Color('#fff4e4'), density: 2.6, kind: 'dynamic', temp: true, frag: false,
      uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
    });
    piece.body.setGravityScale(0, true);
    this.boulder = { piece, thrown: false, t: 0, last: piece.pos.clone() };
    this.fx.debris(point, 14, 5, '#8a7460', 0.16, 1.2);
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
    b.piece.body.setGravityScale(0.35, true);
    b.piece.body.setLinvel({ x: aim.dir.x * 44, y: aim.dir.y * 44 + 1, z: aim.dir.z * 44 }, true);
    b.piece.thrown = this.physics.time;
    this.fx.bursts.ring(b.piece.pos, aim.dir, COLOR.earth, 3, 0.3, 0.3, 0.5);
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
      if (this.v.length() > 25) this.v.setLength(25);
      p.body.setLinvel(this.v, true);
      p.body.setAngvel({ x: 0.6, y: 1.1, z: 0.3 }, true);
      return;
    }
    b.t += dt;
    const v = p.gone ? null : p.body.linvel();
    const speed = v ? Math.hypot(v.x, v.y, v.z) : 0;
    if (p.gone || (b.t > 0.06 && speed < 26) || b.t > 4) {
      const at = (p.gone ? b.last : p.pos).clone();
      this.boulder = null;
      if (!p.gone) this.physics.fracture(p);
      this.stage.hitStop(0.06);
      this.impact(at, 'earth', { radius: 6.5, strength: 11, brk: 2.6, maxBreak: 16, dmg: 130 }, 1);
      this.stage.terrain.ripple(at, 1.6);
      return;
    }
    b.last.copy(p.pos);
    if (Math.random() < 0.6) this.puff('earth', p.pos, this.v.randomDirection(), 1.5);
  }

  // ------------------------------------------------------------------ whirlwinds

  private vortex(aim: Aim, el: Element, n: P) {
    const { point, dir } = this.groundPoint(aim, n.radius + 3, 70);
    this.vortices.push({ pos: point, dir, t: 0, el, n, tick: 0, ang: 0 });
    this.fx.shock(point, COLOR[el], n.radius, 0.6, 0.6);
    this.fx.sfx.whoosh();
    this.fx.sfx.rumble(n.dur, 0.45);
    if (n.radius > 12) { this.stage.world.setMood('#3a4658', 0.55, 0.7); this.stage.hitStop(0.06); }
    this.stage.onHaptic(0.9, 200);
  }

  private updateVortices(dt: number) {
    const stage = this.stage;
    for (let i = this.vortices.length - 1; i >= 0; i--) {
      const vx = this.vortices[i], n = vx.n, R = n.radius;
      vx.t += dt;
      vx.ang += dt * 5;
      vx.pos.addScaledVector(vx.dir, n.speed * dt);
      vx.pos.y = stage.ground(vx.pos.x, vx.pos.z);
      const height = R * 2.2;
      const center = vx.pos.clone().setY(vx.pos.y + R * 0.55);
      // the funnel: narrow at the ground, wide at the top
      const count = R > 12 ? 9 : 6;
      for (let k = 0; k < count; k++) {
        const h = Math.random() * height;
        const r = R * (0.12 + 0.55 * (h / height));
        const a = vx.ang * (1.6 - h / height) + k * 2.1 + Math.random();
        this.v.set(vx.pos.x + Math.cos(a) * r, vx.pos.y + h, vx.pos.z + Math.sin(a) * r);
        this.puff(vx.el, this.v, new THREE.Vector3(-Math.sin(a) * 9, 3 + Math.random() * 3, Math.cos(a) * 9), 2 + R * 0.12);
        if (vx.el === 'air' && k < 2) stage.fx.smoke.emit(this.v, new THREE.Vector3(-Math.sin(a) * 7, 2, Math.cos(a) * 7), this.c.set('#b9b2a4'), 0.9, { size: 0.6 + R * 0.05, grow: 1.5, alpha: 0.28, drag: 0.8 });
      }
      vx.tick -= dt;
      const rip = vx.tick <= 0;
      if (rip) vx.tick = 0.12;
      this.physics.attract(center, R * 1.5, 24, dt, rip ? R * 0.55 : 0, rip ? n.rip : 0);
      if (rip) {
        for (const t of stage.targets) if (t.alive && Math.hypot(t.pos.x - vx.pos.x, t.pos.z - vx.pos.z) < R * 0.7 + t.radius) t.damage(n.dmg * 0.12 * 2.5, 'blast', vx.pos);
        if (Math.random() < 0.4) this.fellTrees(vx.pos, R * 0.45);
        if (vx.el === 'fire') {
          stage.terrain.burn(vx.pos, R * 0.5, 0.35);
          if (Math.random() < 0.3) stage.fx.fire(vx.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * R, 0, (Math.random() - 0.5) * R)), 1, 5);
        }
        if (Math.random() < 0.5) stage.fx.dust(vx.pos, 2);
        stage.shake(vx.pos, R > 12 ? 0.9 : 0.4);
      }
      if (vx.t >= n.dur) {
        this.physics.explode(center, R * 1.6, 11, { release: 0.01, lift: 0.6, damage: n.dmg });
        stage.fx.shock(center, COLOR[vx.el], R * 1.5, 0.6, 0.6);
        stage.fx.sfx.boom(1.5);
        if (R > 12) stage.world.setMood('#000', 0);
        this.vortices.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------------ things falling from the sky

  private updateRains(dt: number) {
    for (let i = this.rains.length - 1; i >= 0; i--) {
      const r = this.rains[i], n = r.n;
      r.t += dt;
      const due = Math.min(n.count, Math.floor((r.t / n.dur) * n.count) + 1);
      while (r.made < due) {
        r.made++;
        const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * n.area;
        const target = new THREE.Vector3(r.center.x + Math.cos(a) * d, 0, r.center.z + Math.sin(a) * d);
        target.y = this.stage.ground(target.x, target.z);
        const from = target.clone().add(new THREE.Vector3(8 + Math.random() * 6, 55, (Math.random() - 0.5) * 10));
        const vel = target.clone().sub(from).normalize().multiplyScalar(n.speed);
        this.fire({ origin: from, dir: vel.clone().normalize() }, r.el, n, 1, from, vel);
      }
      if (r.made >= n.count) this.rains.splice(i, 1);
    }
  }

  // ------------------------------------------------------------------ shields

  private raiseShield(el: Element, n: P) {
    if (this.shield) { this.stage.scene.remove(this.shield.mesh); (this.shield.mesh.material as THREE.Material).dispose(); }
    const mesh = new THREE.Mesh(this.orbGeo, new THREE.MeshBasicMaterial({ color: COLOR[el], transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, wireframe: el === 'earth' }));
    mesh.scale.setScalar(n.radius);
    mesh.renderOrder = 6;
    this.stage.scene.add(mesh);
    this.shield = { t: 0, n, el, mesh, tick: 0 };
    this.guard = n.guard;
    this.fx.shock(this.stage.head, COLOR[el], n.radius * 1.4, 0.4, 0.7);
    this.fx.sfx.charge(0.5);
    this.stage.onHaptic(0.7, 150);
  }

  private updateShield(dt: number) {
    const s = this.shield;
    if (!s) return;
    const stage = this.stage, n = s.n;
    s.t += dt;
    const center = stage.feet.clone().setY(stage.feet.y + 1.1);
    s.mesh.position.copy(center);
    s.mesh.rotation.y += dt * (s.el === 'air' ? 4 : 0.8);
    const left = n.dur - s.t;
    (s.mesh.material as THREE.MeshBasicMaterial).opacity = (s.el === 'earth' ? 0.3 : 0.14) * Math.min(1, left / 0.6) * (0.85 + 0.15 * Math.sin(this.time * 9));
    // something circling the shell, in the element's look
    for (let k = 0; k < 2; k++) {
      const a = this.time * (s.el === 'air' ? 6 : 2.5) + k * 3.14, h = Math.sin(this.time * 2 + k) * n.radius * 0.5;
      const r = Math.sqrt(Math.max(0.1, n.radius * n.radius - h * h));
      this.v.set(center.x + Math.cos(a) * r, center.y + h, center.z + Math.sin(a) * r);
      this.puff(s.el, this.v, new THREE.Vector3(-Math.sin(a) * 2, 0.5, Math.cos(a) * 2), 1.4);
    }
    s.tick -= dt;
    if (s.tick <= 0) {
      s.tick = 0.15;
      stage.onRepulse(center, n.radius + 0.8, null);
      this.physics.explode(center, n.radius, 4.5, { release: 0.01, lift: 0.2 });
      for (const t of stage.targets) if (t.alive && t.pos.distanceTo(center) < n.radius + t.radius) t.damage(5, 'blast', center);
    }
    if (left <= 0) {
      stage.scene.remove(s.mesh);
      (s.mesh.material as THREE.Material).dispose();
      this.shield = null;
      this.guard = 0;
      this.fx.shock(center, COLOR[s.el], n.radius * 1.3, 0.35, 0.5);
    }
  }

  // ------------------------------------------------------------------ lightning

  private lightning(aim: Aim, n: P) {
    const stage = this.stage, fx = this.fx;
    const c = new THREE.Color('#bfe6ff');
    const hit = this.aimPoint(aim, 140);
    fx.segs.bolt(aim.origin, hit, c, 0.26, 0.024);
    fx.segs.bolt(aim.origin, hit, new THREE.Color('#ffffff'), 0.16, 0.012);
    stage.hitStop(0.05);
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

  // ------------------------------------------------------------------ per-frame

  update(dt: number, aim: Aim | null, left: Aim | null = null) {
    this.time += dt;
    if (aim) this.lastAim = aim;
    for (const k in this.cooldown) this.cooldown[k] -= dt;
    const mv = this.move, n = mv.n, el = mv.element;

    if (this.held && !aim && mv.kind !== 'hurl') { this.held = false; this.chargeOrb.visible = false; this.draw = null; }
    if (this.held) this.heldT += dt;
    this.tick -= dt;
    const tickNow = this.tick <= 0;
    if (tickNow) this.tick = 0.09;
    this.sound -= dt;

    if (dt > 0 && mv.kind === 'stream') {
      let on = false;
      if (this.held && aim) { this.stream(dt, aim, el, n, tickNow); on = true; }
      if (n.both && left) { this.stream(dt, left, el, n, tickNow); on = true; }
      if (on && this.sound <= 0) { this.sound = el === 'fire' ? 0.22 : 0.3; this.fx.sfx.whoosh(); }
    } else if (dt > 0 && this.held && aim && mv.kind === 'fly') {
      // the wind carries you where you point, with enough lift to get off the ground
      this.flight.thrust(this.v.copy(aim.dir).multiplyScalar(n.accel).setY(aim.dir.y * n.accel + (this.flight.grounded ? 9 : 5)), true);
      const feet = this.stage.feet;
      for (let k = 0; k < 4; k++) {
        const a = Math.random() * 6.28;
        this.puff('air', this.v.set(feet.x + Math.cos(a) * 0.5, feet.y + 0.1, feet.z + Math.sin(a) * 0.5), new THREE.Vector3(-Math.sin(a) * 4, -1, Math.cos(a) * 4), 1.6);
      }
      if (this.sound <= 0) { this.sound = 0.3; this.fx.sfx.whoosh(); }
    } else if (dt > 0 && this.held && aim && mv.kind === 'pull') {
      const at = aim.origin.clone().addScaledVector(aim.dir, 2.5);
      this.physics.attract(at, n.radius, 30, dt, 0, 0);
      for (let k = 0; k < 4; k++) {
        const p = aim.origin.clone().addScaledVector(aim.dir, 5 + Math.random() * 12).add(this.v.randomDirection().multiplyScalar(3));
        this.puff('air', p, at.clone().sub(p).multiplyScalar(2.5), 1.4);
      }
      if (this.sound <= 0) { this.sound = 0.35; this.fx.sfx.whoosh(); }
      this.stage.onHaptic(0.2, 30);
    }

    // energy gathering at the hand for a charged bolt
    if (this.held && aim && mv.kind === 'bolt' && n.charge && this.heldT > 0.25) {
      const k = Math.min(1, (this.heldT - 0.25) / 1.2);
      const size = 0.1 + 0.3 * k;
      const at = aim.origin.clone().addScaledVector(aim.dir, size * 1.25 + 0.14);
      this.chargeOrb.visible = true;
      this.chargeOrb.position.copy(at);
      this.chargeOrb.scale.setScalar(size * (1 + Math.sin(this.time * 40) * 0.06));
      (this.chargeOrb.material as THREE.MeshBasicMaterial).color.copy(COLOR[el]).lerp(new THREE.Color('#ffffff'), 0.3 + 0.4 * k);
      for (let i = 0; i < 3; i++) {
        const off = new THREE.Vector3().randomDirection().multiplyScalar(size + 0.5 + k);
        this.puff(el, at.clone().add(off), off.multiplyScalar(-6), 0.5);
      }
      this.stage.onHaptic(0.1 + k * 0.4, 20);
    }

    this.updateBoulder(dt, aim);
    this.updateShots(dt);
    this.updateZones(dt);
    this.updateVortices(dt);
    this.updateRains(dt);
    this.updateShield(dt);
  }
}
