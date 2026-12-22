import * as THREE from 'three';
import { Enemy, Horde, type BossKind, type EnemyKind, type PartDef, type Quarry } from './enemies';
import type { Building } from './build';
import type { Stage } from './stage';
import { PLAY_RADIUS } from './terrain';
import { TILE } from './atlas';
import { dressArena, type MasterKind } from './masters';

/**
 * The story of Emberfall: five parts of the valley, three missions in each, and
 * something large at the end of every one. A mission is a place, a few lines
 * from the people who live there, and one thing to do.
 */
export type Sky = 'day' | 'dusk' | 'night' | 'rain' | 'storm' | 'wind';
type Goal =
  /** Beat everyone who comes. */
  | { do: 'slay'; waves: EnemyKind[][] }
  /** Keep a building standing until they are beaten. */
  | { do: 'protect'; what: string; waves: EnemyKind[][] }
  /** Stand in the light until it is done. */
  | { do: 'hold'; seconds: number; waves: EnemyKind[][] }
  /** Break the stones that keep calling more of them. */
  | { do: 'break'; at: [number, number][]; waves: EnemyKind[][] }
  /** Gather sparks from the rooftops before the time runs out. */
  | { do: 'gather'; count: number; seconds: number; waves: EnemyKind[][] }
  | { do: 'duel'; who: MasterKind }
  | { do: 'boss'; who: BossKind; hp: number; at: [number, number] };
export interface Mission {
  name: string;
  /** Who is talking, and what they say. */
  brief: string;
  done: string;
  at: [number, number];
  you: [number, number, number];
  sky: Sky;
  goal: Goal;
}
export const AREAS = ['The Old Village', 'The Lake', 'The West Bank', 'The Guild Quarter', 'The Castle'];
const g: EnemyKind = 'golem', a: EnemyKind = 'archer', s: EnemyKind = 'guard', b: EnemyKind = 'burrower', h: EnemyKind = 'harrier', B: EnemyKind = 'brute';

export const MISSIONS: Mission[] = [
  // --- the old village
  { name: 'They came at dawn', brief: 'Old Tobb: "Stones are walking up the road. You are the only one awake."', done: 'The square is quiet again', at: [0, 0], you: [0, 14, 0], sky: 'day', goal: { do: 'slay', waves: [[g, g, g], [g, g, a, a]] } },
  { name: 'Hold the chapel', brief: 'Hanne: "The children are in the chapel. Do not let it fall."', done: 'Everyone inside is safe', at: [0, -26], you: [0, -14, 0], sky: 'day', goal: { do: 'protect', what: 'chapel', waves: [[g, g, g], [g, g, s, a], [B, g, g]] } },
  { name: 'What woke them', brief: 'The bell is ringing by itself. Something is standing up beyond the chapel.', done: 'The Colossus falls, but it was following orders', at: [0, -42], you: [0, 22, 0], sky: 'dusk', goal: { do: 'boss', who: 'colossus', hp: 2800, at: [0, -42] } },
  // --- the lake
  { name: 'Light the lamp', brief: 'Corvin: "Boats are lost out there. Get to the lighthouse and wake the lamp."', done: 'The lamp is burning. The boats turn home', at: [-20, 82], you: [-17.4, 69.3, 2.94], sky: 'night', goal: { do: 'hold', seconds: 40, waves: [[g, g, a], [b, b], [h, h, a]] } },
  { name: 'The woman on the water', brief: 'Maren guards the lake for someone. She will not say who.', done: 'Maren: "It is not me you should worry about. It is what I was holding down."', at: [-40, 66], you: [-16.5, 65, Math.PI / 2], sky: 'rain', goal: { do: 'duel', who: 'maren' } },
  { name: 'Something rises', brief: 'With Maren gone, nothing keeps it under.', done: 'The lake is still, all the way down', at: [-39, 66], you: [-18.2, 51, 2.2], sky: 'storm', goal: { do: 'boss', who: 'serpent', hp: 3000, at: [-39, 66] } },
  // --- the west bank
  { name: 'Calling stones', brief: 'Odile: "They grow out of our gardens, and golems grow out of them. Break them."', done: 'The gardens are only gardens again', at: [-65, 5], you: [-55, -3.1, 2.25], sky: 'wind', goal: { do: 'break', at: [[-64, -4], [-64, 20], [-80, 12]], waves: [[g, g], [a, s]] } },
  { name: 'The long glass', brief: 'Ivo: "From the observatory we can see where they come from. Keep it standing until I have looked."', done: 'Ivo: "The castle. All of it comes from the castle."', at: [-73, 51], you: [-58.5, 34.9, 2.41], sky: 'night', goal: { do: 'protect', what: 'observatory', waves: [[g, g, b], [s, s, g, a], [B, h, h, g]] } },
  { name: 'The keeper of the stones', brief: 'Orrin was old when the stones were new. He is in the way.', done: 'Orrin sits down among his stones, and lets you pass', at: [-81, -72], you: [-78, -52, 0.2], sky: 'dusk', goal: { do: 'duel', who: 'orrin' } },
  // --- the guild quarter
  { name: 'Sparks on the roofs', brief: 'Sorrel: "The forge fire was stolen. Its sparks are on the rooftops. Fly!"', done: 'The forge is lit again', at: [56, 2], you: [56, 6, 0], sky: 'dusk', goal: { do: 'gather', count: 9, seconds: 110, waves: [[a, a], [h, h]] } },
  { name: 'The kiln', brief: 'Ashka took the fire. She wants to see what you do with yours.', done: 'Ashka: "Good. You will need it. He is worse than me."', at: [62, -63], you: [62, -52, 0], sky: 'night', goal: { do: 'duel', who: 'ashka' } },
  { name: 'The King in the ashes', brief: 'The fire went looking for its master, and found him.', done: 'The Cinder King goes out', at: [58, -34], you: [65.4, -21, 0.4], sky: 'night', goal: { do: 'boss', who: 'cinder', hp: 3200, at: [57, -42] } },
  // --- the castle
  { name: 'Storm the gate', brief: 'Everyone who can hold a stick is behind you. The gate is ahead.', done: 'The gate is ours', at: [0, -62], you: [0, -40, 0], sky: 'wind', goal: { do: 'slay', waves: [[s, s, s, a, a], [b, b, g, g, a, a], [B, s, s, h, h]] } },
  { name: 'The man in the wind', brief: 'Sael holds the castle green, and does not need the ground to do it.', done: 'Sael: "Then look up. It has been waiting for you."', at: [0, -54], you: [0, -34, 0], sky: 'wind', goal: { do: 'duel', who: 'sael' } },
  { name: 'The storm itself', brief: 'All of it, the stones, the fire and the flood, was only to keep you busy.', done: 'The sky clears over Emberfall. The dragon bows its head to you', at: [0, -74], you: [0.3, -40, 0], sky: 'storm', goal: { do: 'boss', who: 'dragon', hp: 3200, at: [0, -74] } },
];

const PALE = new THREE.Color('#ffe7a0'), RED = new THREE.Color('#ff3020'), GREEN = new THREE.Color('#8dffb0');

// ------------------------------------------------------------------ calling stones

const TOTEM: PartDef[] = [
  { size: [1.5, 0.5, 1.5], pivot: [0, 0, 0], offset: [0, 0.25, 0], tile: TILE.golem, bright: 1.6, swing: 'none' },
  { size: [0.9, 1.5, 0.9], pivot: [0, 0, 0], offset: [0, 1.2, 0], tile: TILE.golem, bright: 1.6, swing: 'none', rot: [0, 0.4, 0] },
  { size: [0.6, 0.7, 0.6], pivot: [0, 0, 0], offset: [0, 2.35, 0], tile: TILE.lava, tint: '#ff5a3a', glow: 1.6, swing: 'none', core: true, rot: [0, 0.8, 0] },
  { size: [0.8, 0.7, 0.8], pivot: [0, 0, 0], offset: [0, 3.05, 0], tile: TILE.golem, bright: 1.6, swing: 'none', rot: [0, 0.2, 0.08] },
  ...[0, 1, 2, 3].map((i): PartDef => ({ size: [0.2, 1.5, 0.2], pivot: [0, 0, 0], offset: [Math.cos(i * 1.57) * 0.75, 1.1, Math.sin(i * 1.57) * 0.75], tile: TILE.bone, bright: 1.3, swing: 'none', rot: [Math.sin(i * 1.57) * 0.3, 0, -Math.cos(i * 1.57) * 0.3] })),
];
class Totem extends Enemy {
  private t = 4;
  constructor(horde: Horde, x: number, z: number) { super(horde, 'totem', 1.5, 420, TOTEM, x, z, 300, 200); this.radius = 1.5; this.addBar(2); }
  get height() { return 5; }
  protected jolt() {}
  protected think(dt: number) {
    // it stands where it grew, however hard it is pushed
    this.knock.set(0, 0, 0);
    this.t -= dt;
    const fx = this.stage.fx, top = this.root.clone().setY(this.root.y + 3.5);
    if (Math.random() < dt * 9) fx.glow.emit(top, new THREE.Vector3((Math.random() - 0.5) * 2, 1.6, (Math.random() - 0.5) * 2), RED, 0.9, { size: 0.14 });
    if (this.t > 0 || this.horde.list.filter((e) => e.kind !== 'totem').length > 7 || this.root.distanceTo(this.stage.feet) > 48) return;
    this.t = 13;
    fx.sfx.at(this.root).growl(0.8);
    fx.shock(top, RED, 4, 0.5, 0.6);
    const q = Math.random() * 6.28;
    this.horde.spawn(Math.random() < 0.65 ? 'golem' : 'archer', this.root.x + Math.cos(q) * 4, this.root.z + Math.sin(q) * 4);
  }
}
Horde.makers.totem = (hd, x, z) => new Totem(hd, x, z);

// ------------------------------------------------------------------ the runner

export type Outcome = { won: boolean; why: string } | null;

export class Story {
  /** The mission being played. */
  index = 0;
  boss: Enemy | null = null;
  private wave = 0;
  private toSpawn: { kind: EnemyKind; at: number }[] = [];
  private t = 0;
  private filled = 0;
  private ward: Building | null = null;
  private sparks: THREE.Vector3[] = [];
  private got = 0;
  private hint = 0;
  private inside = false;

  constructor(private stage: Stage, private horde: Horde, private buildings: Building[], private banner: (title: string, sub: string, color: string, seconds: number) => void) {}

  get mission() { return MISSIONS[this.index]; }
  get area() { return Math.floor(this.index / 3); }
  /** "2-1" */
  get label() { return `${this.area + 1}-${(this.index % 3) + 1}`; }

  /** Sets the place up, after the village has been rebuilt. */
  prepare() {
    const m = this.mission, goal = m.goal;
    this.wave = 0; this.t = 0; this.filled = 0; this.got = 0; this.toSpawn.length = 0; this.boss = null; this.sparks.length = 0; this.ward = null; this.hint = 0; this.inside = false;
    if (goal.do === 'duel') dressArena(this.stage, goal.who, new THREE.Vector3(m.at[0], 0, m.at[1]));
    if (goal.do === 'protect') this.ward = this.buildings.filter((q) => q.name === goal.what).sort((p, q) => Math.hypot(p.x - m.at[0], p.z - m.at[1]) - Math.hypot(q.x - m.at[0], q.z - m.at[1]))[0] ?? null;
    this.stage.physics.guarded = this.ward?.structure ?? -1;
    if (goal.do === 'gather') this.scatter(goal.count);
  }

  begin() {
    const goal = this.mission.goal;
    if (goal.do === 'duel') this.boss = this.horde.spawn(goal.who, ...this.mission.at, 2000);
    else if (goal.do === 'boss') this.boss = this.horde.spawn(goal.who, ...goal.at, goal.hp);
    else {
      if (goal.do === 'break') for (const [x, z] of goal.at) this.horde.spawn('totem', x, z);
      this.next(goal.waves);
    }
    this.stage.fx.sfx.warn();
  }

  /** What the golems want, when it is not the player. */
  quarry(e: Enemy): Quarry | null {
    if (!this.ward) return null;
    const f = this.stage.feet, d = Math.hypot(f.x - e.root.x, f.z - e.root.z);
    if ((f.y - e.root.y < 4 && d < 7) || (e.angry > 0 && d < 24)) return null;
    const wall = this.stage.physics.nearestOf(this.ward.structure, e.root.x, e.root.z, e.root.y + 4);
    return wall ? { at: wall.pos.clone(), person: false } : null;
  }

  /** One line for the display under the health bar. */
  get status() {
    const goal = this.mission.goal;
    switch (goal.do) {
      case 'slay': return `${this.mission.name}   ·   ${this.left} left`;
      case 'protect': return `The ${goal.what} ${Math.round(this.whole * 100)}%   ·   ${this.left} left`;
      case 'hold': return `Lamp ${Math.floor((this.filled / goal.seconds) * 100)}%`;
      case 'break': return `Calling stones ${this.totems} left`;
      case 'gather': return `Sparks ${this.got} of ${goal.count}   ·   ${Math.max(0, Math.ceil(goal.seconds - this.t))} s`;
      default: return this.mission.name;
    }
  }
  private get left() { return this.horde.alive + this.toSpawn.length; }
  private get totems() { return this.horde.list.filter((e) => e.kind === 'totem').length; }
  /** What still stands of the building, 0 to 1. It is lost at 65%. */
  private get whole() { if (!this.ward) return 1; const n = this.stage.physics.standing(this.ward.structure); return n.of ? n.up / n.of : 1; }

  private next(waves: EnemyKind[][]) {
    const list = waves[Math.min(this.wave, waves.length - 1)];
    this.wave++;
    list.forEach((kind, i) => this.toSpawn.push({ kind, at: this.t + 0.4 + i * 0.7 }));
  }

  private place(kind: EnemyKind): [number, number] {
    // round the place that matters, coming in from outside it
    const c = this.mission.goal.do === 'protect' ? this.mission.at : [this.stage.feet.x, this.stage.feet.z], { terrain, physics } = this.stage;
    let last: [number, number] = [c[0], c[1] - 20];
    for (let i = 0; i < 40; i++) {
      const q = Math.random() * 6.283, r = 18 + Math.random() * 14, x = c[0] + Math.cos(q) * r, z = c[1] + Math.sin(q) * r;
      if (Math.hypot(x, z) > PLAY_RADIUS || terrain.waterDepth(x, z) > 0) continue;
      last = [x, z];
      if (kind === 'harrier' || !physics.around(x, z, 2.2).length) return last;
    }
    return last;
  }

  /** Sparks on the highest thing near a set of points round the square. */
  private scatter(n: number) {
    const [cx, cz] = this.mission.at, tall = this.buildings.filter((q) => q.height > 4.5 && q.name !== 'gate' && Math.hypot(q.x - cx, q.z - cz) < 46).sort(() => Math.random() - 0.5);
    for (const q of tall) {
      if (this.sparks.length >= n) break;
      const hit = this.stage.physics.raycast(new THREE.Vector3(q.x, q.height + 14, q.z), new THREE.Vector3(0, -1, 0), 40);
      if (hit?.piece && !this.sparks.some((o) => o.distanceTo(hit.point) < 7)) this.sparks.push(hit.point.setY(hit.point.y + 1.3));
    }
  }

  update(dt: number): Outcome {
    this.t += dt;
    const { stage, horde } = this, goal = this.mission.goal, f = stage.feet, fx = stage.fx;
    for (let i = this.toSpawn.length - 1; i >= 0; i--) if (this.toSpawn[i].at <= this.t) { const [q] = this.toSpawn.splice(i, 1); horde.spawn(q.kind, ...this.place(q.kind)); }
    if (this.boss && !this.boss.alive) this.boss = null;
    // a thread of light over anything far away that has to be found
    for (const e of horde.list) {
      const d = e.root.distanceTo(f);
      if (d < (e.kind === 'totem' ? 8 : 20) || e === this.boss) continue;
      const y = e.root.y + e.height + 1.5;
      fx.segs.line(e.root.clone().setY(y), e.root.clone().setY(y + 16), 0.03 + d * 0.0012, RED);
    }
    const clear = !this.toSpawn.length && !horde.alive;
    switch (goal.do) {
      case 'boss': case 'duel':
        if (this.boss) return null;
        for (const e of [...horde.list]) e.die();
        return { won: true, why: '' };
      case 'slay': case 'protect':
        if (goal.do === 'protect' && this.whole < 0.65) return { won: false, why: `The ${goal.what} is lost` };
        if (!clear) return null;
        if (this.wave < goal.waves.length) { this.next(goal.waves); this.banner(this.wave === goal.waves.length ? 'The last of them' : 'More are coming', '', '#ffb040', 1.8); fx.sfx.warn(); return null; }
        return { won: true, why: '' };
      case 'break': {
        const n = this.totems;
        if (n < (this.got || goal.at.length)) { this.got = n; if (n) this.banner(n === 1 ? 'One stone left' : `${n} stones left`, '', '#ffb040', 1.8); if (n && this.wave < goal.waves.length) this.next(goal.waves); }
        if (n) return null;
        for (const e of [...horde.list]) e.die();
        return { won: true, why: '' };
      }
      case 'hold': {
        const [x, z] = this.mission.at, y = stage.ground(x, z), near = Math.hypot(f.x - x, f.z - z) < 4.2 && f.y < y + 6, k = this.filled / goal.seconds;
        if (near !== this.inside) { this.inside = near; if (near) fx.sfx.charge(0.5); }
        this.filled = Math.max(0, this.filled + (near ? dt : -dt * 0.35));
        for (let i = 0; i < 32; i++) { const q = (i / 32) * 6.283, w = ((i + 1) / 32) * 6.283, on = i / 32 < k; fx.segs.line(new THREE.Vector3(x + Math.cos(q) * 4.2, y + 0.15, z + Math.sin(q) * 4.2), new THREE.Vector3(x + Math.cos(w) * 4.2, y + 0.15, z + Math.sin(w) * 4.2), on ? 0.07 : 0.025, on ? GREEN : PALE); }
        if (!near) fx.segs.line(new THREE.Vector3(x, y, z), new THREE.Vector3(x, y + 30, z), 0.08, PALE);
        else if (Math.random() < dt * 20) { const q = Math.random() * 6.28; fx.glow.emit(new THREE.Vector3(x + Math.cos(q) * 4, y + 0.2, z + Math.sin(q) * 4), new THREE.Vector3(0, 3, 0), PALE, 1.2, { size: 0.12 }); }
        if (!near && this.t > this.hint) { this.hint = this.t + 14; if (this.t > 3) this.banner('Get back into the light', '', '#ffe7a0', 1.6); }
        if (this.horde.alive + this.toSpawn.length < 2 && this.filled > 1) this.next(goal.waves);
        if (this.filled < goal.seconds) return null;
        for (const e of [...horde.list]) e.die();
        fx.shock(new THREE.Vector3(x, y + 2, z), PALE, 18, 1.2, 0.5);
        return { won: true, why: '' };
      }
      case 'gather': {
        for (let i = this.sparks.length - 1; i >= 0; i--) {
          const p = this.sparks[i], bob = Math.sin(this.t * 2 + i) * 0.15, d = p.distanceTo(stage.head);
          fx.segs.line(p.clone().setY(p.y + 0.6), p.clone().setY(p.y + 22), 0.03 + d * 0.0016, PALE);
          if (Math.random() < dt * 26) fx.flame.emit(p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, bob, (Math.random() - 0.5) * 0.3)), new THREE.Vector3(0, 1.2, 0), new THREE.Color('#ff9a3a'), 0.6, { size: 0.5, grow: 0.8 });
          if (d > 2.3 && Math.hypot(p.x - f.x, p.z - f.z) + Math.abs(p.y - 1.3 - f.y) > 2.6) continue;
          this.sparks.splice(i, 1);
          this.got++;
          fx.sfx.perfect();
          fx.sparks(p, PALE, 40, 5);
          stage.onHaptic(0.6, 90);
        }
        if (this.t > 25 && this.wave < 2) this.next(goal.waves);
        if (!this.sparks.length) { for (const e of [...horde.list]) e.die(); return { won: true, why: '' }; }
        return this.t > goal.seconds ? { won: false, why: 'The sparks went out' } : null;
      }
    }
  }
}
