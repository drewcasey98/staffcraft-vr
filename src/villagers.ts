import * as THREE from 'three';
import type { Stage } from './stage';
import type { Building } from './build';
import type { HandPose } from './gear';
import { Bubbles } from './bubbles';
import { AT_EASE, Figures, JOINTS, type Bearing, type Outfit } from './figures';
import { land } from './realm';
import { within } from './route';
import { OPEN, SHUT, WALL, Ways } from './ways';
import { soul } from './stead';
import { WATER_Y } from './terrain';
import { Wares, type Load, type Tool } from './wares';

/**
 * The people of the town. On a quiet day they stroll about the square, go in
 * and out of their houses and look up at you. When there is something to
 * protect they run for a solid building as soon as a golem comes near, and run
 * again if that building falls.
 *
 * On a table you can pick one up between two fingers. They have opinions about that.
 * Put them down gently, sit them in your other hand, or lower one onto a roof
 * and they climb in at the chimney (which is as safe as a door). Drop one and
 * it bounces; throw one off the edge and it hangs on by its fingers and climbs
 * back. Nobody is ever hurt by your fingers.
 */
type State = 'stroll' | 'run' | 'inside' | 'lost' | 'cheer' | 'look' | 'held' | 'fly' | 'sit' | 'palm' | 'climb' | 'home' | 'taken' | 'away' | 'host' | 'work';
type Temper = 'merry' | 'shy' | 'cross' | 'brave';
/** What somebody at work does with their hands. */
export type Act = 'stand' | 'chop' | 'pick' | 'hammer' | 'hoe' | 'saw' | 'sow' | 'milk' | 'fish' | 'tend' | 'sweep' | 'lift' | 'hide';
/** How long one stroke of it takes. */
const STROKE: Partial<Record<Act, number>> = { chop: 1.25, pick: 1.4, hammer: 0.8, hoe: 1.7, saw: 0.9, sow: 1.6, sweep: 1.3 };
/** One thing to do in the course of a day's work: go there (with a load, if there is one to carry) and do this for so many seconds. */
export interface Task {
  x: number; z: number;
  /** The last few steps, straight in among whatever stands there, and what they turn to. */
  in?: { x: number; z: number }; to?: { x: number; z: number };
  /** A gate they go in and out by. */
  via?: { x: number; z: number };
  act: Act; secs: number;
  tool?: Tool; load?: Load;
  /** At every stroke, and when it is done. */
  stroke?: (p: Person) => void; done?: (p: Person) => void;
  /** It came to nothing: they were called away. */
  off?: () => void;
}
export interface Person {
  name: string;
  temper: Temper;
  child: boolean;
  pos: THREE.Vector3;
  yaw: number;
  state: State;
  goal: THREE.Vector3;
  shelter: Ward | null;
  t: number;
  /** How long they have been doing this. */
  since: number;
  phase: number;
  speed: number;
  size: number;
  /** Seconds until they may shout, and speak, again. */
  shout: number;
  quiet: number;
  fall: number;
  /** Held up to be looked at, people seem bigger. */
  grow: number;
  /** Which hand has them, how they swing from it, and how they fly when it lets go. */
  hand: number;
  swing: THREE.Vector2; sway: THREE.Vector2;
  vel: THREE.Vector3;
  turn: THREE.Quaternion;
  spin: THREE.Vector3;
  dizzy: number;
  bearing: Bearing;
  blink: number;
  /** In a town that grows: where they sleep and where they work. */
  house: Ward | null;
  work: { x: number; z: number; ward: Ward | null } | null;
  /** The corners still to come on the way to where they are going, and the goal they were worked out for. */
  way: { x: number; z: number }[] | null;
  bound: THREE.Vector3;
  /** They have got there, and are standing about. */
  idle: boolean;
  /** How long they have been walking without getting anywhere. */
  stuck: number; gone: THREE.Vector3;
  /** What is left of the work they set out to do, how far they are with the first of it (on the way, going in, at it, coming out), and the strokes so far. */
  tasks: Task[]; leg: number; beat: number;
  /** Through the gate of a yard. */
  past: boolean;
}

/** A building that counts. */
export interface Ward { b: Building; label: string; min: THREE.Vector2; max: THREE.Vector2; whole: number; fallen: boolean; door: THREE.Vector3 }
/** The hands of somebody far bigger than they are. `big`: how big, 1 for a table of the usual size. */
export interface Giant { big: number; scale: number; points: (THREE.Vector3 | null)[]; poses: (HandPose | null)[]; closed: boolean[]; inside: (x: number, z: number, pad?: number) => boolean; low: number; centre: THREE.Vector3 }

const PEOPLE: ({ name: string; temper: Temper; size?: number } & Outfit)[] = [
  { name: 'Marla', temper: 'brave', cloth: '#a55e4f', trim: '#6d3d35', legs: '#453a31', boots: '#6a4428', skin: '#f0c8a0', hair: '#7a4a20', head: 'bun', hat: '', skirt: true, apron: '#f0e6cc' },
  { name: 'Old Tobb', temper: 'cross', cloth: '#5e6952', trim: '#3d4638', legs: '#47423b', boots: '#5a3a24', skin: '#ecbf98', hair: '#d8d2c8', head: 'cap', hat: '#64594a', beard: true },
  { name: 'Ysolde', temper: 'shy', cloth: '#775682', trim: '#563c60', legs: '#3d3d47', boots: '#5a3a2a', skin: '#f4d4b4', hair: '#c89040', head: 'long', hat: '', skirt: true },
  { name: 'Pim', temper: 'merry', size: 0.68, cloth: '#c59953', trim: '#936939', legs: '#525d72', boots: '#7a4a2a', skin: '#d8a070', hair: '#3a2a1c', head: 'crop', hat: '', scarf: '#b15c51' },
  { name: 'Hanne', temper: 'cross', cloth: '#4f6d8e', trim: '#374b65', legs: '#3d3d47', boots: '#5a3a24', skin: '#f0c8a0', hair: '#a84a20', head: 'kerchief', hat: '#e2d9c6', skirt: true, apron: '#d8e0e6' },
  { name: 'Corvin', temper: 'brave', cloth: '#804844', trim: '#512c29', legs: '#393533', boots: '#2e2420', skin: '#a86a42', hair: '#1c1a1c', head: 'crop', hat: '', beard: true, apron: '#6a4a30' },
  { name: 'Little Wren', temper: 'merry', size: 0.66, cloth: '#659586', trim: '#467064', legs: '#5b5b61', boots: '#7a4a2a', skin: '#7a4a30', hair: '#1c1a1c', head: 'bun', hat: '', skirt: true },
  { name: 'Brask', temper: 'cross', size: 1.1, cloth: '#776c5f', trim: '#50483e', legs: '#453a31', boots: '#3a2a20', skin: '#d8a070', hair: '#5a2a18', head: 'cap', hat: '#4f5a65', beard: true, apron: '#54382a' },
  { name: 'Odile', temper: 'shy', cloth: '#b77681', trim: '#7f4f57', legs: '#3d3d47', boots: '#6a4430', skin: '#f4d4b4', hair: '#3a2a1c', head: 'bun', hat: '', skirt: true, scarf: '#ebe0d5' },
  { name: 'Fenn', temper: 'merry', cloth: '#618256', trim: '#405838', legs: '#635843', boots: '#5a3a24', skin: '#d8a070', hair: '#c89040', head: 'straw', hat: '#d6c08a' },
  { name: 'Sorrel', temper: 'merry', cloth: '#b06c45', trim: '#794931', legs: '#47423b', boots: '#5a3a24', skin: '#a86a42', hair: '#7a2a14', head: 'long', hat: '', scarf: '#62826d' },
  { name: 'Goodwife Ash', temper: 'brave', cloth: '#6e6e77', trim: '#4c4c56', legs: '#3d3d47', boots: '#4a3428', skin: '#ecbf98', hair: '#b0a8a0', head: 'kerchief', hat: '#995959', skirt: true, apron: '#efe6d6' },
  { name: 'Ivo', temper: 'shy', cloth: '#568282', trim: '#365858', legs: '#5b5b61', boots: '#5a3a24', skin: '#f0c8a0', hair: '#3a2a1c', head: 'cap', hat: '#7d6747' },
  { name: 'Tamsin', temper: 'brave', cloth: '#c1a563', trim: '#896f41', legs: '#453a31', boots: '#6a4428', skin: '#7a4a30', hair: '#1c1a1c', head: 'straw', hat: '#e2d2a6', skirt: true },
  { name: 'Rook', temper: 'cross', cloth: '#46505d', trim: '#2e343c', legs: '#2f2f35', boots: '#2e2420', skin: '#f4d4b4', hair: '#1c1a1c', head: 'crop', hat: '', scarf: '#8c8c92' },
  { name: 'Bettany', temper: 'merry', cloth: '#866595', trim: '#ddcde3', legs: '#3d3d47', boots: '#6a4430', skin: '#a86a42', hair: '#4a2a18', head: 'long', hat: '', skirt: true, apron: '#f4ead8' },
];

/** The same sixteen, if they had grown up in the city. */
const TOWNIES: typeof PEOPLE = PEOPLE.map((o, i) => ({
  ...o, apron: undefined, skirt: o.skirt && i % 3 !== 0, head: o.head === 'straw' || o.head === 'kerchief' ? 'long' : o.head, hat: '#2c3038', scarf: i % 4 === 1 ? '#b8443a' : undefined, boots: '#23211f',
  cloth: ['#2c3a50', '#8a8f96', '#a83c3a', '#e0b040', '#3a6a72', '#26282c', '#d86a4a', '#4a5a48'][i % 8], trim: ['#20242c', '#3c4048', '#5a2a34'][i % 3], legs: ['#25282e', '#34445e', '#4a4640'][i % 3],
}));

/** The people of a town that grows: as many as are ever out of doors at once. Who each one is comes from the town's books (see `stead.ts`). */
const CLOTH = ['#a55e4f', '#5e6952', '#775682', '#c59953', '#4f6d8e', '#804844', '#659586', '#776c5f', '#b77681', '#618256', '#b06c45', '#6e6e77', '#568282', '#c1a563', '#46505d', '#866595'];
const SKINS = ['#f0c8a0', '#ecbf98', '#f4d4b4', '#d8a070', '#a86a42', '#7a4a30'], HAIR = ['#7a4a20', '#d8d2c8', '#c89040', '#3a2a1c', '#a84a20', '#1c1a1c', '#5a2a18', '#b0a8a0', '#7a2a14', '#4a2a18'];
export const WALKERS = 60;
const STEADERS: typeof PEOPLE = Array.from({ length: WALKERS }, (_, i) => {
  const o = soul(i), h = (k: number) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); }, woman = h(1) < 0.5, cloth = CLOTH[Math.floor(h(2) * CLOTH.length)];
  const head = (woman ? ['bun', 'long', 'kerchief', 'straw'] as const : ['crop', 'cap', 'straw', 'crop'] as const)[Math.floor(h(3) * 4)];
  return {
    name: `${o.name} ${o.house}`, temper: o.temper, size: o.child ? 0.62 + h(4) * 0.1 : h(5) < 0.12 ? 1.08 : undefined, cloth, trim: '#' + new THREE.Color(cloth).multiplyScalar(0.66).getHexString(), legs: ['#453a31', '#47423b', '#3d3d47', '#525d72', '#5b5b61'][Math.floor(h(6) * 5)], boots: ['#6a4428', '#5a3a24', '#3a2a20', '#7a4a2a'][Math.floor(h(7) * 4)],
    skin: SKINS[Math.floor(h(8) * SKINS.length)], hair: HAIR[Math.floor(h(9) * HAIR.length)], head, hat: head === 'straw' ? '#d6c08a' : head === 'kerchief' ? '#e2d9c6' : '#64594a', skirt: woman && h(10) < 0.8, beard: !woman && !o.child && h(11) < 0.4, apron: h(12) < 0.3 ? '#efe6d6' : undefined, scarf: h(13) < 0.2 ? '#b15c51' : undefined,
  };
});

/** The mayor comes after all of them. */
export const MAYOR = WALKERS;
STEADERS.push({ name: 'Mayor Bramwell', temper: 'merry', size: 1.12, cloth: '#8a2f3c', trim: '#d8a83a', legs: '#3a3440', boots: '#2e2420', skin: '#f0c8a0', hair: '#e8e2d8', head: 'cap', hat: '#6a2430', beard: true, scarf: '#e2b84a' });

/** What each kind of person says, and when. */
type When = 'up' | 'high' | 'down' | 'palm' | 'fall' | 'throw' | 'edge' | 'roof' | 'look' | 'chimney' | 'near' | 'wet' | 'rain' | 'wind' | 'new';
const LINES: Record<Temper, Record<When, string[]>> = {
  merry: {
    up: ['Wheeee!', 'I can fly!', 'Higher! Higher!'], high: ['I can see my house from here!', 'Hello, big face!', 'You have enormous eyes.'], down: ['Again! Again!', 'Best day of my life.', 'My turn is over already?'], palm: ['It is warm up here.', 'This beats walking.', 'Onward, giant!'],
    fall: ['Ha! Bouncy!', 'I meant to do that.'], throw: ['WAAAHOOO!'], edge: ['The world just stops here!', 'What a view!'], roof: ['Oh! Hello up there!', 'That roof leaked anyway.'], look: ['It is waving at us!', 'Hello up there!', 'Look at the size of that thumb!'], chimney: ['Down I go!'], near: ['You are real!', 'Did you see the giant too?', 'Lovely day, wizard!'], wet: ['Splash!'], rain: ['Puddles!', 'It is raining on ME!'], wind: ['Wheeeee!'], new: ['So this is the place!', 'I love it already.', 'Is that our house?'],
  },
  shy: {
    up: ['Oh no oh no oh no!', 'Please, I have a cat!', 'Eeek!'], high: ['Is... is it looking at me?', 'Do not look down. Do not look down.', 'Please do not eat me.'], down: ['Thank you. Thank you. Thank you.', 'I need to sit down.', 'Ground! Dear ground!'], palm: ['Please hold still.', 'It is... actually rather nice.', 'You are quite gentle.'],
    fall: ['Ow.', 'I knew it.'], throw: ['Nooooo!'], edge: ['Help! Somebody!', 'There is NOTHING down there!'], roof: ['I was not dressed for this!', 'A... a knock would be nice.'], look: ['Do not move. It can see us.', 'It is looking this way.', 'Maybe it is friendly?'], chimney: ['Oh, home. Good.'], near: ['Oh! You startled me.', 'Is it gone? The big one?', 'Good day...'], wet: ['Cold! Cold! Cold!'], rain: ['My washing!', 'Oh, my hair!'], wind: ['Not agaaaain!'], new: ['Is... is this it?', 'I hope they are kind here.'],
  },
  cross: {
    up: ['Put me DOWN!', 'Oi! Hands off!', 'Unhand me!'], high: ['I have work to do, you know.', 'Your fingernails need a wash.', 'I will be writing to somebody about this.'], down: ['And stay up there!', 'About time.', 'The nerve!'], palm: ['Well? Where are we going?', 'I am not a hat stand.', 'Mind the thumb.'],
    fall: ['Who raised you?!', 'My back!'], throw: ['You will regret thiiiis!'], edge: ['Who built this place?!', 'A railing would be nice!'], roof: ['Do you MIND?!', 'I just thatched that!'], look: ['Shoo! Shoo!', 'What is it now?', 'Keep your fingers to yourself!'], chimney: ['There is a door, you know!'], near: ['Mind the flowers.', 'You break it, you mend it.', 'Hmph. Wizards.'], wet: ['These are my good boots!'], rain: ['Very funny.', 'I can see you doing that!'], wind: ['I have had ENOUGH!'], new: ['It will do, I suppose.', 'Where is everything?'],
  },
  brave: {
    up: ['Ha! So it is you!', 'Easy now!', 'I am not afraid of you!'], high: ['The river looks lovely from here.', 'So this is what birds see.', 'Turn me round, would you?'], down: ['Same time tomorrow?', 'Much obliged.', 'You have a steady hand.'], palm: ['Take me to the mill, please.', 'Steady as she goes.', 'I could get used to this.'],
    fall: ['I am all right!', 'Is that all?'], throw: ['Geronimooo!'], edge: ['I have got it! I have got it!', 'So that is what holds us up.'], roof: ['Fresh air! Thank you!', 'Come in, come in.'], look: ['Good morning, big one!', 'Need a hand? You have two.', 'We see you!'], chimney: ['Quickest way home!'], near: ['Good to see you, wizard.', 'Thank you for the other night.', 'We are holding up.'], wet: ['Refreshing!'], rain: ['The beans needed that!', 'Inside, everyone!'], wind: ['Hold on to your hats!'], new: ['A good place for a town.', 'Right. Where do I start?'],
  },
};
/** The part of town the fight is about. */
export const HEART = new THREE.Vector3(6, 0, -3);
const REACH = 47, FALL = 60;
/** Out where they can be reached and chased. */
const abroad = (p: Person) => p.state === 'stroll' || p.state === 'run' || p.state === 'cheer' || p.state === 'look' || p.state === 'sit' || p.state === 'home' || p.state === 'work';
const afoot = (p: Person) => p.state === 'stroll' || p.state === 'host' || p.state === 'run' || p.state === 'look' || p.state === 'cheer' || (p.state === 'work' && !hidden(p));
/** Indoors, or down a mine. */
const hidden = (p: Person) => p.state === 'inside' || (p.state === 'work' && p.leg === 2 && p.tasks[0]?.act === 'hide');
const UP = THREE.Object3D.DEFAULT_UP;

export class Villagers {
  people: Person[] = [];
  /** The buildings the fight is about, out of all that could be. */
  wards: Ward[] = [];
  private every: Ward[] = [];
  /** The middle of the part of town the fight is about, and the open place where people meet. */
  private readonly heart = new THREE.Vector3();
  private readonly middle = new THREE.Vector3();
  active = false;
  /** No fight: an ordinary day, on which nobody can be lost. */
  quiet = false;
  /** The share of the town that still stands, 0 to 1. */
  town = 1;
  onLost: (name: string, left: number) => void = () => {};
  onFallen: (label: string) => void = () => {};
  /** Whoever stands over the town with their hands in it, if anybody does. */
  giant: Giant | null = null;
  readonly bubbles: Bubbles;
  private figures: Figures;
  /** Who lives where: the same sixteen in the country and (in other clothes) the city, and others in a town that grows. */
  private sets = new Map<string, { figures: Figures; people: Person[] }>();
  private wares: Wares | null = null;
  /** A day's work for one of them, in a town that grows: null if there is none. */
  shift: (i: number) => Task[] | null = () => null;
  private set = 'country';
  /** How many of them there are yet, in a town that grows. */
  private present = 1e9;
  private held: (Person | null)[] = [null, null];
  private tips = [new THREE.Vector3(), new THREE.Vector3()];
  private pace = [new THREE.Vector3(), new THREE.Vector3()];
  private seen = [false, false];
  private rest = [0, 0];
  private want: Bearing = { ...AT_EASE };
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private r = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  private look = 0;
  private clock = 0;
  private hail = 3;
  /** How far from the middle they wander, in a town that grows. */
  roam = 12;
  /** The buildings that are still in the way. */
  private up: Ward[] = [];

  /** Learns which buildings there are. */
  settle(buildings: Building[]) {
    const city = !!land.now.city;
    const set = land.now.id === 'stead' ? 'stead' : city ? 'city' : 'country';
    if (set !== this.set) {
      const on = this.active, list = set === 'stead' ? STEADERS : set === 'city' ? TOWNIES : PEOPLE;
      this.figures.visible = false; this.bubbles.hush();
      if (!this.sets.has(set)) this.sets.set(set, { figures: new Figures(this.stage.scene, this.atlas, list), people: set === 'stead' ? list.map((o) => this.born(o)) : this.sets.get('country')!.people });
      ({ figures: this.figures, people: this.people } = this.sets.get(set)!);
      this.set = set; this.present = set === 'stead' ? 0 : 1e9; this.figures.visible = on; this.held = [null, null];
    }
    const [hx, hz] = land.now.table.heart;
    this.middle.set(hx, 0, hz);
    this.heart.copy(land.now.id === 'emberfall' ? HEART : this.middle);
    this.every = [];
    for (const b of buildings) {
      if (Math.hypot(b.x - this.heart.x, b.z - this.heart.z) > (city ? 56 : REACH) || b.height < (land.now.id === 'emberfall' ? 4 : 2.6) || b.name === 'gate') continue;
      const box = this.stage.physics.footprint(b.structure);
      if (!box) continue;
      // people go in on the side that faces the square
      const door = this.doorOf(box);
      this.every.push({ b, label: `the ${b.name}`, min: box.min, max: box.max, whole: 1, fallen: false, door });
    }
    this.wards = this.every;
    if (this.ways && this.about.distanceTo(this.middle) > 1) this.ways = null;
    this.about.copy(this.middle); this.relearn();
  }
  private readonly about = new THREE.Vector3();

  /** The roof is off. In a fight whoever hid under it runs out into the open. On a quiet day somebody is at home. */
  unroofed(structure: number) {
    if (!this.active) return;
    const w = this.every.find((o) => o.b.structure === structure);
    if (this.quiet && w) {
      const p = this.people.find((o) => o.state === 'inside' && o.shelter === w) ?? this.people.find((o) => o.state === 'inside');
      if (!p) return;
      p.shelter = w; p.pos.set((w.min.x + w.max.x) / 2, 0, (w.min.y + w.max.y) / 2);
      p.pos.y = this.floor(p.pos.x, p.pos.z);
      this.be(p, 'home', 3.5); p.quiet = 0;
      this.speak(p, 'roof');
      return;
    }
    for (const p of this.people) if (p.state === 'inside' && p.shelter?.b.structure === structure) { this.out(p); this.be(p, 'stroll', 1); p.shout = 5; this.stage.fx.sfx.at(p.pos).cry(p.size); }
  }

  /** A house stands somewhere else now, with its door still toward the square. */
  resettle(structure?: number) {
    for (const w of this.every) {
      if (structure !== undefined && w.b.structure !== structure) continue;
      const box = this.stage.physics.footprint(w.b.structure);
      if (!box) continue;
      w.min.copy(box.min); w.max.copy(box.max);
      w.door.copy(this.doorOf(box));
    }
    this.relearn();
  }
  private doorOf(box: { min: THREE.Vector2; max: THREE.Vector2 }) {
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.y + box.max.y) / 2, toward = Math.atan2(this.heart.z - cz, this.heart.x - cx);
    return new THREE.Vector3(cx + Math.cos(toward) * ((box.max.x - box.min.x) / 2 + 0.7), 0, cz + Math.sin(toward) * ((box.max.y - box.min.y) / 2 + 0.7));
  }

  constructor(private stage: Stage, buildings: Building[], private atlas: THREE.DataArrayTexture) {
    this.figures = new Figures(stage.scene, atlas, PEOPLE);
    this.bubbles = new Bubbles(stage.scene, stage.camera);
    this.settle(buildings);
    for (const o of PEOPLE) this.people.push(this.born(o));
    this.sets.set('country', { figures: this.figures, people: this.people });
  }
  private born(o: (typeof PEOPLE)[number]): Person {
    const child = (o.size ?? 1) < 0.8;
    return {
      name: o.name, temper: o.temper, child, pos: new THREE.Vector3(), yaw: 0, state: 'stroll', goal: new THREE.Vector3(), shelter: null, t: 0, since: 0, phase: Math.random() * 6, speed: child ? 3.6 : 3.9 + Math.random() * 0.6,
      size: (o.size ?? 0.96 + Math.random() * 0.08) * 1.03, shout: 0, quiet: 0, fall: 0, grow: 1, hand: -1, swing: new THREE.Vector2(), sway: new THREE.Vector2(), vel: new THREE.Vector3(), turn: new THREE.Quaternion(), spin: new THREE.Vector3(), dizzy: 0, bearing: { ...AT_EASE }, blink: Math.random() * 4,
      house: null, work: null, way: null, bound: new THREE.Vector3(1e9, 0, 0), idle: false, stuck: 0, gone: new THREE.Vector3(), tasks: [], leg: 0, beat: 0, past: false,
    };
  }

  get left() { return this.people.reduce((n, p) => n + (p.state === 'lost' || p.state === 'away' ? 0 : 1), 0); }
  get count() { return Math.min(this.present, this.people.length); }

  /** In a town that grows: so many live here now. Whoever is new walks in from `gate`. */
  muster(n: number, gate?: { x: number; z: number }) {
    n = Math.min(n, WALKERS);
    for (let i = this.present; i < n; i++) {
      const p = this.people[i];
      if (!this.active) continue;
      this.be(p, 'stroll', 0); p.shelter = null; p.fall = 0; p.grow = 1; p.turn.identity();
      if (gate) { p.pos.set(gate.x + (Math.random() - 0.5) * 2, 0, gate.z + (Math.random() - 0.5) * 2); p.pos.y = this.stage.ground(p.pos.x, p.pos.z); this.freeSpot(p.goal, 6); p.quiet = 0; this.speak(p, 'new'); } else { this.freeSpot(p.pos, 12); p.goal.copy(p.pos); }
    }
    for (let i = n; i < WALKERS; i++) this.people[i].state = 'away';
    this.present = n;
  }
  /** The mayor stands here, turned to the player, and makes a point of it while there is something to say. */
  host(at: THREE.Vector3 | null, saying: boolean, big: number) {
    const p = this.set === 'stead' ? this.people[MAYOR] : null;
    if (!p || !this.active || p.state === 'held' || p.state === 'fly' || p.state === 'palm' || p.state === 'climb' || p.state === 'lost') return;
    if (!at) { p.state = 'away'; return; }
    if (p.state !== 'host') { const far = p.state === 'away' || p.pos.distanceTo(at) > 14; this.be(p, 'host'); if (far) { p.pos.copy(at); p.pos.y = this.floor(at.x, at.z); } }
    p.goal.copy(at); this.saying = saying; this.stature = big;
  }
  private saying = false;
  private stature = 1;
  /** Whoever stands nearest in front of somebody at `from` who looks along `look`: their number, or -1. */
  facing(from: THREE.Vector3, look: THREE.Vector3, reach: number) {
    let best = -1, bd = reach;
    this.people.forEach((p, i) => {
      if ((p.state !== 'stroll' && p.state !== 'look' && p.state !== 'host' && p.state !== 'work') || hidden(p)) return;
      const dx = p.pos.x - from.x, dz = p.pos.z - from.z, d = Math.hypot(dx, dz);
      if (d < bd && d > 0.3 && Math.abs(p.pos.y - from.y + 1.5) < 3 && (dx * look.x + dz * look.z) / d > 0.6) { bd = d; best = i; }
    });
    return best;
  }
  /** They stop and listen to whoever is talking to them. */
  listen(i: number) { const p = this.people[i]; if (p.state === 'host') return true; if (p.state !== 'stroll' && p.state !== 'look' && p.state !== 'work') return false; this.be(p, 'look', 1.5); p.quiet = Math.max(p.quiet, 5); return true; }
  /** The top of somebody's head. */
  crown(i: number, out: THREE.Vector3) { const p = this.people[i]; return out.set(p.pos.x, p.pos.y + 1.75 * p.size, p.pos.z); }
  /** Something said out loud, over their head. */
  tell(i: number, line: string) { const p = this.people[i]; if (p.state === 'away' || hidden(p)) return; p.quiet = 8; this.bubbles.say(p, line, p.pos, 1.75 * p.size * p.grow); this.stage.fx.sfx.at(p.pos).babble(p.child ? 2 : 1, 0); }
  /** In a town that grows: where one of them sleeps and works. */
  assign(i: number, house: Building | null, work: Building | null) {
    const p = this.people[i], ward = (b: Building | null) => (b ? this.every.find((w) => w.b.structure === b.structure) ?? null : null);
    if (!p) return;
    p.house = ward(house);
    p.work = work ? { x: work.x, z: work.z, ward: ward(work) } : null;
  }

  /** Everyone is out in the square, and it is no ordinary day. */
  start(where?: { x: number; z: number }, r = 0) {
    this.open(where, r);
    this.quiet = false;
  }
  /** An ordinary day. */
  live(where?: { x: number; z: number }, r = 0) {
    this.open(where, r);
    this.quiet = true;
    // some of them are at home
    if (this.wards.length) this.people.forEach((p, i) => { if (i % 4 === 1 && p.state !== 'away') { p.shelter = this.wards[(i * 7) % this.wards.length]; this.be(p, 'inside', 8 + Math.random() * 30); } });
  }
  private open(where?: { x: number; z: number }, r = 0) {
    this.wards = where ? this.every.filter((w) => Math.hypot((w.min.x + w.max.x) / 2 - where.x, (w.min.y + w.max.y) / 2 - where.z) < r) : this.every;
    this.active = this.figures.visible = true;
    this.town = 1;
    this.held = [null, null];
    this.bubbles.hush();
    for (const w of this.wards) { w.whole = 1; w.fallen = false; }
    for (const p of this.people.slice(this.present)) p.state = 'away';
    for (const p of this.people.slice(0, Math.min(this.present, this.set === 'stead' ? WALKERS : this.people.length))) { this.be(p, 'stroll', Math.random() * 4); p.shelter = null; p.fall = 0; p.grow = 1; p.turn.identity(); this.freeSpot(p.pos, 14); p.goal.copy(p.pos); p.yaw = Math.random() * 6.28; Object.assign(p.bearing, AT_EASE); }
  }

  stop() { this.active = this.figures.visible = false; this.wares?.begin(); this.wares?.done(); this.held = [null, null]; this.bubbles.hush(); }

  /** The danger is over for now. */
  calm() { for (const p of this.people) if (p.state !== 'lost' && p.state !== 'away' && p.state !== 'held' && p.state !== 'palm' && p.state !== 'fly') { if (p.state === 'inside') this.out(p); this.be(p, 'cheer', 2.5 + Math.random() * 2); p.shelter = null; } }

  /** The town was rebuilt. */
  /** Whoever was knocked down gets up again, and goes about their day. */
  /** Something is needed of one of them at once. False if they have their hands full. */
  call(i: number, job: Task[]) { const p = this.people[i]; if (!p || (p.state !== 'stroll' && p.state !== 'look' && (p.state !== 'work' || p.leg === 1 || p.leg === 3 || p.tasks[0]?.load || hidden(p)))) return false; this.be(p, 'work'); p.shelter = null; p.tasks = job; return true; }
  /** Well done, everybody within `r`. */
  applaud(x: number, z: number, r: number) { for (const p of this.people) if ((p.state === 'stroll' || p.state === 'look' || (p.state === 'work' && !p.tasks[0]?.in && !hidden(p))) && Math.hypot(p.pos.x - x, p.pos.z - z) < r) { this.be(p, 'cheer', 1.6 + Math.random() * 2); p.goal.copy(p.pos); } }
  rally() { for (const p of this.people) if (p.state === 'lost') { p.fall = 0; this.be(p, 'cheer', 2.5 + Math.random() * 2); } }
  mended() { for (const w of this.wards) { w.whole = 1; w.fallen = false; } this.town = 1; }

  private be(p: Person, state: State, t = 0) { p.state = state; p.t = t; p.since = 0; p.way = null; p.idle = false; if (p.tasks.length) { p.tasks[0].off?.(); p.tasks = []; } p.leg = 0; p.past = false; }
  /** Out through the door of wherever they are. */
  private out(p: Person) { if (p.shelter) p.pos.copy(p.shelter.door); p.pos.y = this.stage.ground(p.pos.x, p.pos.z); }

  /** Something heavy came down here. */
  strike(at: THREE.Vector3, r: number) {
    if (!this.active) return;
    for (const p of this.people) {
      if (!abroad(p)) continue;
      const d = Math.hypot(p.pos.x - at.x, p.pos.z - at.z);
      if (d >= r * 0.62 || Math.abs(p.pos.y - at.y) >= 3) continue;
      if (!this.quiet) { this.lose(p); continue; }
      // on a quiet day it only sends them flying
      this.fling(p, this.v.set(p.pos.x - at.x, 0, p.pos.z - at.z).setLength(5 + 4 * (1 - d / r)).setY(16));
      this.speak(p, 'throw');
    }
  }

  /** It is raining here, out of a clear sky. They run home from it. */
  shower(at: THREE.Vector3, r: number) {
    if (!this.active) return;
    for (const p of this.people) {
      if ((p.state !== 'stroll' && p.state !== 'look' && p.state !== 'work') || hidden(p) || Math.hypot(p.pos.x - at.x, p.pos.z - at.z) > r) continue;
      if (p.child && this.quiet) { this.be(p, 'cheer', 2); this.speak(p, 'rain', false); continue; } // (not the children)
      this.speak(p, 'rain', false);
      this.seek(p, null); this.be(p, 'run');
    }
  }
  /** A whirlwind goes over: up they go. It sets them down again, giddy but whole. */
  whirl(at: THREE.Vector3, r: number) {
    if (!this.active) return;
    for (const p of this.people) {
      const dx = p.pos.x - at.x, dz = p.pos.z - at.z, d = Math.hypot(dx, dz) || 1;
      if (!abroad(p) || d > r) continue;
      this.fling(p, this.v.set((-dz / d) * 13 + dx * 0.4, 24 + Math.random() * 8, (dx / d) * 13 + dz * 0.4));
      p.spin.set(0, 14, 0); p.dizzy = 3;
      this.speak(p, 'wind');
    }
  }

  private lose(p: Person) {
    this.be(p, 'lost');
    this.stage.fx.dust(p.pos, 1.5);
    this.stage.fx.sfx.at(p.pos).hurt();
    this.onLost(p.name, this.left);
  }

  private speak(p: Person, when: When, always = true) {
    if (!always && p.quiet > 0) return;
    p.quiet = 7 + Math.random() * 8;
    const l = LINES[p.temper][when];
    this.bubbles.say(p, l[Math.floor(Math.random() * l.length)], p.pos, 1.75 * p.size * p.grow);
    this.stage.fx.sfx.at(p.pos).babble(p.child ? 2 : p.size > 1.15 ? 0 : 1, when === 'throw' || when === 'up' || when === 'edge' || when === 'roof' ? 1 : 0);
  }

  // ---------------------------------------------------------------- in your hands

  holds(hand: number) { return !!this.held[hand]; }
  /** Who a pinch here would take. */
  find(tip: THREE.Vector3 | null): Person | null {
    const g = this.giant;
    if (!this.active || !g || !tip) return null;
    let best: Person | null = null, bd = 1.35 * g.big;
    for (const p of this.people) {
      if (hidden(p) || p.state === 'lost' || p.state === 'held' || p.state === 'fly') continue;
      // the nearest point of a person: anywhere from the boots to the hat
      const tall = 1.65 * p.size * p.grow, y = THREE.MathUtils.clamp(tip.y, p.pos.y, p.pos.y + tall), d = Math.hypot(tip.x - p.pos.x, (tip.y - y) * 0.8, tip.z - p.pos.z) - 0.25;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  grab(hand: number, tip: THREE.Vector3 | null) {
    const p = this.held[hand] ? null : this.find(tip);
    if (!p || !tip) return false;
    this.held[hand] = p;
    const first = p.state !== 'palm';
    this.be(p, 'held');
    p.hand = hand; p.shelter = null; p.swing.set(0, 0); p.sway.set((Math.random() - 0.5) * 6, 3); p.dizzy = 0;
    this.speak(p, 'up');
    if (first) this.stage.fx.sfx.at(p.pos).cry(p.size);
    this.stage.onHaptic(0.35, 40);
    return true;
  }

  drop(hand: number) {
    const p = this.held[hand], g = this.giant;
    if (!p) return;
    this.held[hand] = null;
    p.hand = -1;
    const s = this.stage, big = g?.big ?? 1, v = this.pace[hand], slow = v.length() < 20 * big;
    p.yaw = Math.atan2(s.head.x - p.pos.x, s.head.z - p.pos.z);
    // into the hollow of the other hand
    if (g && slow) {
      const o = g.poses[1 - hand];
      if (o && o.up.y > 0.45 && o.open > 1.2 && !g.closed[1 - hand] && o.palm.distanceTo(p.pos) < 7 * big) { this.board(p, 1 - hand); return; }
    }
    const roof = slow && this.blocked(p.pos.x, p.pos.z, 0);
    if (roof && p.pos.y > s.terrain.height(p.pos.x, p.pos.z) + 2 && p.pos.y < s.terrain.height(p.pos.x, p.pos.z) + roof.b.height + 7 * big) {
      // down the chimney
      p.shelter = roof;
      s.fx.dust(p.pos, 1); s.fx.sfx.at(p.pos).bump();
      this.speak(p, 'chimney');
      this.be(p, 'inside', this.quiet ? 5 + Math.random() * 6 : 0);
      return;
    }
    const high = p.pos.y - this.floor(p.pos.x, p.pos.z);
    if (slow && high < 2.6 * big && (!g || g.inside(p.pos.x, p.pos.z, 0.5))) { p.vel.set(0, -4, 0); p.spin.set(0, 0, 0); this.be(p, 'fly', 1); return; }
    this.fling(p, this.v.copy(v).multiplyScalar(0.6).clampLength(0, 95));
    if (!slow) this.speak(p, 'throw');
  }
  /** Something with claws has one of them. (A pinch can still take them back.) */
  steal(at: THREE.Vector3, r: number): Person | null {
    let best: Person | null = null, bd = r;
    for (const p of this.people) { if (p.state !== 'stroll' && p.state !== 'run' && p.state !== 'look' && p.state !== 'cheer' && (p.state !== 'work' || hidden(p))) continue; const d = Math.hypot(p.pos.x - at.x, p.pos.z - at.z); if (d < bd) { bd = d; best = p; } }
    return best;
  }
  /** Held in those claws, here. False once somebody has taken them back. */
  bear(p: Person, at: THREE.Vector3, first = false) {
    if (first) { this.be(p, 'taken'); p.shelter = null; this.stage.fx.sfx.at(p.pos).cry(p.size); }
    if (p.state !== 'taken') return false;
    p.pos.copy(at); p.pos.y -= 1.5 * p.size;
    return true;
  }
  /** Let go of them in the air, or off with them for good. */
  unhand(p: Person, vel: THREE.Vector3 | null) {
    if (p.state !== 'taken') return;
    if (vel) this.fling(p, vel); else { this.lose(p); p.pos.y = -400; p.fall = 1; p.t = -9; }
  }
  private fling(p: Person, vel: THREE.Vector3) {
    p.vel.copy(vel); p.spin.set(vel.z, 0, -vel.x).multiplyScalar(0.12).clampLength(0, 9);
    this.be(p, 'fly', 0);
  }
  /** Sits down in the palm of a hand. */
  private board(p: Person, hand: number) {
    this.be(p, 'palm', 3); p.hand = hand; p.vel.set(0, 0, 0);
    this.stage.onHaptic(0.3, 40);
    this.speak(p, 'palm');
  }
  /** Boards over the water, where there are any: how high they are. */
  deck: (x: number, z: number) => number = () => -Infinity;
  private floor(x: number, z: number) { return Math.max(this.stage.ground(x, z), this.deck(x, z), land.now.liquid === 'none' ? -Infinity : WATER_Y - 0.9); }

  /** Lets everybody go: the giant has left. */
  release() {
    for (const p of this.people) if (p.state === 'held' || p.state === 'palm' || p.state === 'fly' || p.state === 'climb') { this.freeSpot(p.pos, 12); p.goal.copy(p.pos); this.be(p, 'stroll', 1); p.hand = -1; }
    this.held = [null, null];
    this.giant = null;
  }

  /** The nearest thing here worth attacking for something standing at `from`. */
  prey(from: THREE.Vector3, people: boolean): { at: THREE.Vector3; person: boolean } | null {
    let best: { at: THREE.Vector3; person: boolean } | null = null, bd = Infinity;
    if (people) for (const p of this.people) {
      if (!abroad(p)) continue;
      const d = Math.hypot(p.pos.x - from.x, p.pos.z - from.z);
      if (d < 16 && d < bd) { bd = d; best = { at: p.pos, person: true }; }
    }
    if (best) return best;
    let ward: Ward | null = null;
    for (const w of this.wards) {
      if (w.fallen) continue;
      const x = THREE.MathUtils.clamp(from.x, w.min.x, w.max.x), z = THREE.MathUtils.clamp(from.z, w.min.y, w.max.y);
      // where people are hiding draws them
      const d = Math.hypot(x - from.x, z - from.z) - this.people.reduce((n, p) => n + (p.shelter === w && p.state === 'inside' ? 1.5 : 0), 0);
      if (d < bd) { bd = d; ward = w; }
    }
    const wall = ward && this.stage.physics.nearestOf(ward.b.structure, from.x, from.z, from.y + 4);
    if (wall) best = { at: wall.pos.clone(), person: false };
    return best;
  }

  private freeSpot(out: THREE.Vector3, r: number) {
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * 6.283, d = 3 + Math.random() * r, x = this.middle.x + Math.cos(a) * d, z = this.middle.z + Math.sin(a) * d;
      if (this.blocked(x, z, 0.8) || this.thicket(x, z, 0.4) || this.stage.terrain.waterDepth(x, z) > 0 || this.hard(x, z) > OPEN || (this.giant && !this.giant.inside(x, z, 1))) continue;
      if (i < 20 && this.people.some((p) => p.goal !== out && p.pos !== out && afoot(p) && Math.hypot(p.goal.x - x, p.goal.z - z) < 1.6)) continue; // (somebody stands there already)
      out.set(x, this.stage.ground(x, z), z);
      return;
    }
    out.set(this.middle.x, this.stage.ground(this.middle.x, this.middle.z + 6), this.middle.z + 6);
  }

  private blocked(x: number, z: number, pad: number, but: Ward | null = null) {
    for (const w of this.wards) if (w !== but && !w.fallen && within(w, x, z, pad)) return w;
    return null;
  }

  /** Somewhere still standing, close, and not on the far side of what is chasing them. */
  private seek(p: Person, threat: THREE.Vector3 | null) {
    let best: Ward | null = null, bs = Infinity;
    for (const w of this.wards) {
      if (w.fallen || w.whole < 0.7) continue;
      let s = w.door.distanceTo(p.pos) - Math.min(6, w.b.height * 0.5);
      if (threat) { const d = Math.hypot(w.door.x - threat.x, w.door.z - threat.z); if (d < 12) s += (12 - d) * 4; if (d < p.pos.distanceTo(threat)) s += 12; }
      if (s < bs) { bs = s; best = w; }
    }
    p.shelter = best;
    if (best) p.goal.copy(best.door); else if (threat) p.goal.copy(p.pos).add(this.v.subVectors(p.pos, threat).setY(0).setLength(12));
  }

  /** What grows or lies at a spot, and has to be walked round. */
  thicket: (x: number, z: number, pad?: number) => { x: number; z: number; r: number } | null = () => null;
  /** Anything else that stands in the way of people on foot: more than OPEN is harder going, WALL is not to be walked through. */
  hard: (x: number, z: number) => number = () => OPEN;
  private ways: Ways | null = null;
  /** The land changed: something was built, or came down. */
  relearn() { this.ways?.forget(); this.learnt = 0; }
  private learnt = 0;
  private plans = 0;
  private bounds = '';
  private lie = (x: number, z: number) => {
    if (this.stage.terrain.isVoid(x, z) || (this.giant && !this.giant.inside(x, z, 0.5))) return SHUT;
    if (this.blocked(x, z, 0.4) || this.thicket(x, z, 0.2)) return WALL;
    return Math.max(this.stage.terrain.waterDepth(x, z) > 0.35 ? 25 : OPEN, this.hard(x, z));
  };
  /** One step toward the goal, going round whatever stands between. True once they are there, or as near as they can get. */
  private step(p: Person, speed: number, dt: number) {
    if (Math.hypot(p.goal.x - p.pos.x, p.goal.z - p.pos.z) < 0.3) return true;
    if (!p.way || Math.hypot(p.bound.x - p.goal.x, p.bound.z - p.goal.z) > 0.5) {
      // (one way a frame is worked out; the others wait their turn)
      if (this.plans <= 0) return false;
      this.plans--;
      p.way = this.ways!.find(p.pos, p.goal); p.bound.copy(p.goal); p.stuck = 0;
      if (!p.way) return true;
    }
    let to = p.way[0];
    while (to && Math.hypot(to.x - p.pos.x, to.z - p.pos.z) < 0.2) { p.way.shift(); to = p.way[0]; }
    if (!to) return true;
    const dx = to.x - p.pos.x, dz = to.z - p.pos.z, d = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz);
    // they turn first and then go, and always go where the way goes: nobody walks in circles
    this.face(p, yaw, 7, dt);
    const s = Math.min(d, speed * dt * THREE.MathUtils.clamp(1.35 - Math.abs(wrap(yaw - p.yaw)) * 0.8, 0.1, 1));
    p.pos.x += (dx / d) * s; p.pos.z += (dz / d) * s;
    p.pos.y = this.floor(p.pos.x, p.pos.z);
    p.phase += s * 3.4 / p.size;
    // held up by somebody else for too long: think again
    p.stuck += dt * (p.gone.distanceTo(p.pos) > 0.5 ? -1e9 : 1);
    if (p.stuck < 0) { p.stuck = 0; p.gone.copy(p.pos); }
    if (p.stuck > 2.5) { p.way = null; p.stuck = 0; return true; }
    return false;
  }
  /** Nobody stands in anybody else. Whoever is walking gives way, a little to the right. */
  private jostle(dt: number) {
    const l = this.people, k = Math.min(1, dt * 8);
    for (let i = 0; i < l.length; i++) {
      const a = l[i];
      if (!afoot(a)) continue;
      for (let j = i + 1; j < l.length; j++) {
        const b = l[j];
        if (!afoot(b)) continue;
        let dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const near = 0.42 * (a.size + b.size), dd = dx * dx + dz * dz;
        if (dd > near * near || Math.abs(a.pos.y - b.pos.y) > 1.5) continue;
        let d = Math.sqrt(dd);
        if (d < 0.02) { const t = i * 2.4 + j; dx = Math.cos(t); dz = Math.sin(t); d = 1; }
        const give = (near - Math.min(d, near)) * k, wa = a.state === 'look' || a.state === 'host' ? 0.15 : a.idle ? 0.6 : 1, wb = b.state === 'look' || b.state === 'host' ? 0.15 : b.idle ? 0.6 : 1, u = give / (d * (wa + wb));
        this.shove(a, -(dx + dz * 0.5) * u * wa, -(dz - dx * 0.5) * u * wa);
        this.shove(b, (dx + dz * 0.5) * u * wb, (dz - dx * 0.5) * u * wb);
      }
    }
  }
  private shove(p: Person, dx: number, dz: number) {
    const x = p.pos.x + dx, z = p.pos.z + dz, to = this.ways!.at(x, z);
    if (to >= WALL && to >= this.ways!.at(p.pos.x, p.pos.z)) return;
    p.pos.x = x; p.pos.z = z; p.pos.y = this.floor(x, z);
    if (p.idle) p.goal.copy(p.pos);
  }
  private face(p: Person, yaw: number, rate: number, dt: number) { p.yaw += THREE.MathUtils.clamp(wrap(yaw - p.yaw), -rate * dt, rate * dt); }

  /** Each frame. `foes` are what people run from, `you` where a person of their own size stands (if there is one), and `real` how long it took outside the game. */
  update(dt: number, foes: { root: THREE.Vector3; alive: boolean }[], you: THREE.Vector3 | null = null, real = dt) {
    this.bubbles.update(real);
    if (!this.active) return;
    this.clock += real;
    this.hands(real);
    if (dt > 0) this.watch();
    this.ways ??= new Ways(this.middle.x, this.middle.z, 60, this.lie);
    // the ground is looked at afresh when a building goes up or comes down, when the table changes, and now and then
    const now = `${this.up.length} ${!!this.giant} ${this.roam}`;
    if (now !== this.bounds || (this.learnt += real) > 25) { this.bounds = now; this.relearn(); }
    this.plans = 1;
    for (const p of this.people) {
      p.shout -= dt; p.quiet -= real; p.since += real;
      if (p.state === 'held' || p.state === 'palm') { this.carried(p, real); continue; }
      p.grow += ((p.state === 'host' ? this.stature : 1) - p.grow) * Math.min(1, real * 6);
      if (dt > 0) this.live1(p, dt, foes, you);
    }
    if (dt > 0) this.jostle(dt);
    this.pose(real);
  }

  /** Looks at two buildings a frame: counting bricks adds up. */
  private watch() {
    for (let i = 0; i < 2 && this.wards.length; i++) {
      const w = this.wards[this.look++ % this.wards.length], s = this.stage.physics.standing(w.b.structure);
      w.whole = Math.min(1, s.up / Math.max(1, s.of) / 0.94);
      if (!w.fallen && w.whole < 0.45) {
        w.fallen = true;
        this.onFallen(w.label);
        for (const p of this.people) if (p.shelter === w) { if (p.state === 'inside' || p.state === 'home') { this.out(p); this.be(p, 'run'); } p.shelter = null; }
      }
    }
    this.up = this.wards.filter((w) => !w.fallen);
    this.town = this.wards.reduce((n, w) => n + (w.fallen ? 0 : w.whole), 0) / Math.max(1, this.wards.length);
  }

  /** What the big hands are doing. */
  private hands(dt: number) {
    const g = this.giant;
    if (!g || dt <= 0) { this.seen = [false, false]; return; }
    for (let i = 0; i < 2; i++) {
      const tip = g.points[i];
      if (!tip) { this.seen[i] = false; continue; }
      if (this.seen[i]) this.pace[i].lerp(this.v.subVectors(tip, this.tips[i]).divideScalar(dt), Math.min(1, dt * 20)); else this.pace[i].set(0, 0, 0);
      this.tips[i].copy(tip); this.seen[i] = true;
      // a palm laid open on the ground, and kept still: somebody will climb on
      const o = g.poses[i], low = !!o && !g.closed[i] && o.up.y > 0.7 && o.open > 1.2 && g.inside(o.palm.x, o.palm.z, 1) && o.palm.y - this.stage.ground(o.palm.x, o.palm.z) < 4 * g.big && this.pace[i].length() < 6 * g.big;
      this.rest[i] = low && !this.people.some((p) => p.state === 'palm' && p.hand === i) ? this.rest[i] + dt : 0;
      if (!this.quiet || this.rest[i] < 0.7) continue;
      let who: Person | null = null, bd = 12 * g.big;
      for (const p of this.people) { if (p.state !== 'stroll' && p.state !== 'look') continue; const d = Math.hypot(p.pos.x - o!.palm.x, p.pos.z - o!.palm.z); if (d < bd) { bd = d; who = p; } }
      if (!who) continue;
      if (bd < 2.4 * g.big) { this.board(who, i); continue; }
      who.goal.copy(o!.palm); this.be(who, 'stroll'); this.step(who, 4.4, dt);
    }
  }

  /** Between two fingers, or in a palm. */
  private carried(p: Person, dt: number) {
    const g = this.giant;
    if (!g) return;
    if (p.state === 'palm') {
      const o = g.poses[p.hand];
      p.grow += (1.55 - p.grow) * Math.min(1, dt * 6);
      if (!o || g.closed[p.hand] || o.up.y < 0.4 || o.open < 1.0) { p.hand = -1; this.fling(p, this.v.set(0, 2, 0)); return; }
      p.pos.lerp(this.w.copy(o.palm).addScaledVector(o.up, 0.012 * g.scale).addScaledVector(o.along, 0.01 * g.scale), 1 - Math.exp(-dt * 26));
      p.pos.y = Math.max(p.pos.y, o.palm.y);
      this.face(p, Math.atan2(this.stage.head.x - p.pos.x, this.stage.head.z - p.pos.z) + Math.sin(this.clock * 0.6 + p.phase) * 0.7, 3, dt);
      p.turn.slerp(this.q.setFromUnitVectors(UP, this.w.copy(UP).lerp(o.up, 0.5).normalize()), Math.min(1, dt * 8));
      // set down again, they walk off by themselves
      const y = this.floor(p.pos.x, p.pos.z);
      if (p.since > 1.6 && this.pace[p.hand].length() < 4 * g.big && p.pos.y - y < 2.2 * g.big && g.inside(p.pos.x, p.pos.z, 1)) {
        if ((p.t -= dt) < 0) { p.vel.set(0, 6, 0).addScaledVector(this.w.set(Math.sin(p.yaw), 0, Math.cos(p.yaw)), 5 * g.big); p.spin.set(0, 0, 0); p.hand = -1; this.be(p, 'fly', 1); }
      } else p.t = 2.2;
      return;
    }
    const i = p.hand, v = this.pace[i], big = g.big;
    p.grow += (2.2 * Math.sqrt(big) - p.grow) * Math.min(1, dt * 5);
    // they hang from the collar and swing
    const ax = -v.x / (16 * big), az = -v.z / (16 * big), kick = p.since < 2.4 ? 3.5 : 0.6;
    p.sway.x += ((ax - p.swing.x) * 60 - p.sway.x * 3.2 + Math.sin(this.clock * 11 + p.phase) * kick) * dt;
    p.sway.y += ((az - p.swing.y) * 60 - p.sway.y * 3.2 + Math.cos(this.clock * 9 + p.phase) * kick) * dt;
    p.swing.addScaledVector(p.sway, dt).clampLength(0, 1.3);
    p.dizzy = Math.min(3, Math.max(0, p.dizzy + (v.length() > 45 * big ? dt * 1.6 : -dt * 0.4)));
    p.turn.setFromAxisAngle(this.w.set(-p.swing.y, 0, p.swing.x).normalize(), p.swing.length());
    this.face(p, Math.atan2(this.stage.head.x - p.pos.x, this.stage.head.z - p.pos.z), 4, dt);
    // the fingers have them by the hair (or the hat), so that there is a face to look at
    this.w.set(0, 1.6 * p.size * p.grow + 0.009 * g.scale, 0).applyQuaternion(p.turn);
    p.pos.copy(this.tips[i]).sub(this.w);
    this.bubbles.lift(p, 1.6 * p.size * p.grow + 0.055 * g.scale);
    if (p.since > 3.2 && p.quiet < 8.5 && p.t === 0) { p.t = 1; this.speak(p, 'high'); }
  }

  private live1(p: Person, dt: number, foes: { root: THREE.Vector3; alive: boolean }[], you: THREE.Vector3 | null) {
    const g = this.giant, s = this.stage;
    p.t -= dt;
    if (p.state === 'away') return;
    if (p.state === 'lost') { p.fall = Math.min(1, p.fall + dt * 2.6); return; }
    if (p.state === 'fly') { this.flight(p, dt); return; }
    if (p.state === 'taken') { if (p.shout <= 0) { p.shout = 1.6; this.stage.fx.sfx.at(p.pos).cry(p.size); } return; }
    p.turn.slerp(this.q.identity(), Math.min(1, dt * 7));
    let near: THREE.Vector3 | null = null, nd = 15;
    for (const f of foes) if (f.alive) { const d = Math.hypot(f.root.x - p.pos.x, f.root.z - p.pos.z); if (d < nd) { nd = d; near = f.root; } }
    switch (p.state) {
      case 'host':
        // (idle: standing where they were asked to stand)
        p.idle = Math.hypot(p.goal.x - p.pos.x, p.goal.z - p.pos.z) < (p.idle ? 1.2 : 0.4);
        if (p.idle || this.step(p, 2.4, dt)) { p.idle = true; this.face(p, Math.atan2(s.head.x - p.pos.x, s.head.z - p.pos.z), 5, dt); }
        break;
      case 'cheer':
        p.phase += dt * 9;
        if (p.t <= 0) this.be(p, 'stroll');
        if (near) this.be(p, 'run');
        break;
      case 'climb': {
        // hand over hand, back up onto the edge
        const k = Math.min(1, p.since / 2.4);
        p.pos.y = p.goal.y - 1.5 * p.size * (1 - THREE.MathUtils.smoothstep(k, 0.55, 1));
        if (k < 1) break;
        this.w.set(this.middle.x - p.pos.x, 0, this.middle.z - p.pos.z).normalize();
        p.pos.addScaledVector(this.w, 0.9); p.pos.y = this.floor(p.pos.x, p.pos.z);
        p.goal.copy(p.pos).addScaledVector(this.w, 6); this.be(p, near ? 'run' : 'stroll');
        break;
      }
      case 'sit':
        if (p.t > 0) break;
        if (near) { this.be(p, 'run'); break; }
        this.be(p, 'look', 1.8 + p.dizzy); this.speak(p, 'fall', false);
        break;
      case 'home':
        // at home with the roof off
        this.face(p, Math.atan2(s.head.x - p.pos.x, s.head.z - p.pos.z), 6, dt);
        if (p.t <= 0) { this.out(p); p.shelter = null; this.freeSpot(p.goal, 16); this.be(p, 'stroll'); }
        break;
      case 'look':
      case 'stroll': {
        if (near) { this.be(p, 'run'); this.seek(p, near); if (p.shout <= 0) { p.shout = 6; s.fx.sfx.at(p.pos).cry(p.size); } break; }
        // something enormous is right overhead, or somebody they know is standing here
        const hand = g && this.over(p, g), friend = !g && you && Math.hypot(you.x - p.pos.x, you.z - p.pos.z) < 5.5 && Math.abs(you.y - p.pos.y) < 4;
        if (p.state === 'look') {
          const at = friend ? you! : g ? s.head : null;
          if (at) this.face(p, Math.atan2(at.x - p.pos.x, at.z - p.pos.z), 6, dt);
          if (p.t <= 0) { if ((hand || friend) && p.since < 9) p.t = 0.8; else { this.be(p, 'stroll', 0); p.quiet = Math.max(p.quiet, 4); this.freeSpot(p.goal, 16); } }
          break;
        }
        if ((hand || friend) && p.quiet <= 3 && (p.since > 1.5 || p.t > 0)) {
          this.be(p, 'look', 1.6 + Math.random());
          if ((this.hail <= 0)) { this.hail = 3.5; this.speak(p, friend ? 'near' : 'look', false); }
          break;
        }
        this.hail -= dt / this.people.length;
        if (p.t > 0) break;
        if (!p.idle) {
          if (!this.step(p, s.terrain.waterDepth(p.pos.x, p.pos.z) > 0.35 ? 2.2 : 1.3, dt)) break;
          // there: they stand about for a moment, unless this is their door
          p.way = null;
          if (!(this.quiet && p.shelter)) { p.idle = true; p.goal.copy(p.pos); p.t = 1 + Math.random() * 5; break; }
        }
        p.idle = false;
        // home for a while, if this is their door
        if (this.quiet && p.shelter) { this.be(p, 'inside', 10 + Math.random() * 25); break; }
        // in a town that grows they have a house of their own to go to, and work to do
        const r = Math.random(), job = this.set === 'stead' && r < 0.8 ? this.shift(this.people.indexOf(p)) : null;
        if (job?.length) { p.shelter = null; this.be(p, 'work'); p.tasks = job; break; }
        if (this.set === 'stead' && r < 0.5 && (p.work || p.house)) {
          const w = p.work && r < 0.34 ? p.work : null, at = w?.ward ?? (w ? null : p.house);
          if (at && !at.fallen) { p.shelter = at; p.goal.copy(at.door); } else if (w) { p.shelter = null; const a = Math.random() * 6.283; p.goal.set(w.x + Math.cos(a) * 2.2, 0, w.z + Math.sin(a) * 2.2); p.goal.y = s.ground(p.goal.x, p.goal.z); p.t = 5 + Math.random() * 8; } else { p.shelter = null; this.freeSpot(p.goal, 16); }
        } else if (this.quiet && Math.random() < 0.2 && this.up.length && this.set !== 'stead') { p.shelter = this.up[Math.floor(Math.random() * this.up.length)]; p.goal.copy(p.shelter.door); } else { p.shelter = null; this.freeSpot(p.goal, this.set === 'stead' ? Math.max(8, this.roam) : 16); }
        break;
      }
      case 'work': {
        const t = p.tasks[0];
        if (near) { this.be(p, 'run'); this.seek(p, near); if (p.shout <= 0) { p.shout = 6; s.fx.sfx.at(p.pos).cry(p.size); } break; }
        if (!t) { this.be(p, 'stroll', 0.4 + Math.random()); p.goal.copy(p.pos); break; }
        const strait = (x: number, z: number) => {
          const dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz), go = Math.min(d, dt * 1.2 * THREE.MathUtils.clamp(1.35 - Math.abs(wrap(yaw - p.yaw)) * 0.8, 0.1, 1));
          if (d < 0.08) return true;
          this.face(p, yaw, 7, dt); p.pos.x += (dx / d) * go; p.pos.z += (dz / d) * go; p.pos.y = this.floor(p.pos.x, p.pos.z); p.phase += go * 3.4 / p.size;
          return false;
        };
        p.idle = p.leg === 2;
        if (p.leg === 0) {
          p.goal.set(t.x, p.pos.y, t.z);
          if (!this.step(p, t.load ? 1.15 : 1.45, dt)) break;
          // (there was no getting there)
          if (Math.hypot(t.x - p.pos.x, t.z - p.pos.z) > 3) { this.be(p, 'stroll', 1); p.goal.copy(p.pos); break; }
          p.leg = 1; p.way = null;
        }
        if (p.leg === 1) { if (t.via && !p.past) { if (!strait(t.via.x, t.via.z)) break; p.past = true; } if (t.in && !strait(t.in.x, t.in.z)) break; p.leg = 2; p.t = t.secs; p.beat = 0; p.goal.copy(p.pos); }
        if (p.leg === 2) {
          if (t.to) this.face(p, Math.atan2(t.to.x - p.pos.x, t.to.z - p.pos.z), 5, dt);
          const each = STROKE[t.act] ?? 0, was = p.beat;
          if (each) { p.beat += dt / each; if (Math.floor(p.beat + 0.42) > Math.floor(was + 0.42) && p.beat > 0.5) t.stroke?.(p); } else p.beat += dt;
          if (p.t > 0) break;
          t.off = undefined; t.done?.(p); p.leg = 3;
        }
        if (t.via && p.past) { if (!strait(t.via.x, t.via.z)) break; p.past = false; }
        if (t.in && !strait(t.x, t.z)) break;
        p.tasks.shift(); p.leg = 0; p.past = false;
        break;
      }
      case 'run':
        if (!p.shelter || p.shelter.fallen) this.seek(p, near);
        if (this.step(p, p.speed, dt)) {
          if (p.shelter) this.be(p, 'inside', this.quiet ? 8 + Math.random() * 10 : 0);
          else if (!near) this.be(p, 'stroll', 1);
          else this.seek(p, near);
        }
        break;
      case 'inside':
        // (not everybody at once: there is always somebody at home)
        if (this.quiet && p.t <= 0) { if (this.people.filter((o) => o.state === 'inside').length < Math.min(4, this.count / 4)) { p.t = 6; break; } this.out(p); p.shelter = null; this.be(p, 'stroll'); this.freeSpot(p.goal, 16); }
        break;
    }
  }

  /** Is there a hand over this person? */
  private over(p: Person, g: Giant) {
    for (let i = 0; i < 2; i++) if (this.seen[i] && Math.hypot(this.tips[i].x - p.pos.x, this.tips[i].z - p.pos.z) < 6 * g.big && this.tips[i].y - p.pos.y < 16 * g.big) return true;
    return false;
  }

  private flight(p: Person, dt: number) {
    const s = this.stage, g = this.giant;
    p.vel.y -= FALL * (g ? 1 : 0.4) * dt;
    p.pos.addScaledVector(p.vel, dt);
    p.yaw += p.spin.y * dt;
    if (p.spin.lengthSq() > 0.01) p.turn.premultiply(this.q.setFromAxisAngle(this.w.copy(p.spin).normalize(), p.spin.length() * dt)); else p.turn.slerp(this.q.identity(), Math.min(1, dt * 10));
    const over = !g || g.inside(p.pos.x, p.pos.z, 0.2), blank = s.terrain.isVoid(p.pos.x, p.pos.z);
    if (!over || blank) {
      // past the edge. They catch hold of it
      const c = g ? g.centre : this.middle;
      if (p.pos.y > s.ground(c.x, c.z) + 1) return;
      let lo = 0, hi = 1;
      for (let k = 0; k < 9; k++) { const m = (lo + hi) / 2, x = THREE.MathUtils.lerp(p.pos.x, c.x, m), z = THREE.MathUtils.lerp(p.pos.z, c.z, m); if ((g ? g.inside(x, z, 0) : true) && !s.terrain.isVoid(x, z)) hi = m; else lo = m; }
      p.pos.x = THREE.MathUtils.lerp(p.pos.x, c.x, lo - 0.004); p.pos.z = THREE.MathUtils.lerp(p.pos.z, c.z, lo - 0.004);
      const x = THREE.MathUtils.lerp(p.pos.x, c.x, 0.05), z = THREE.MathUtils.lerp(p.pos.z, c.z, 0.05);
      p.goal.set(p.pos.x, this.floor(x, z), p.pos.z); p.pos.y = p.goal.y - 1.5 * p.size;
      p.yaw = Math.atan2(c.x - p.pos.x, c.z - p.pos.z); p.turn.identity();
      this.be(p, 'climb'); this.speak(p, 'edge');
      s.fx.dust(p.goal, 0.8); s.fx.sfx.at(p.pos).bump();
      return;
    }
    const y = this.floor(p.pos.x, p.pos.z);
    if (p.vel.y > 0 || p.pos.y > y) return;
    p.pos.y = y;
    const hit = -p.vel.y;
    if (s.terrain.waterDepth(p.pos.x, p.pos.z) > 0.35) { this.freeSpot(p.goal, 14); this.be(p, 'stroll'); p.turn.identity(); this.speak(p, 'wet'); s.fx.sfx.at(p.pos).splash(); return; }
    if (p.t === 1) { this.be(p, 'look', 2.4); this.speak(p, 'down'); s.fx.dust(p.pos, 0.5); return; }
    if (hit > 13) { p.vel.y = hit * 0.36; p.vel.x *= 0.5; p.vel.z *= 0.5; p.spin.multiplyScalar(0.4); s.fx.dust(p.pos, 1); s.fx.sfx.at(p.pos).bump(); p.dizzy = Math.min(3, p.dizzy + 0.7); return; }
    p.yaw = Math.atan2(s.head.x - p.pos.x, s.head.z - p.pos.z);
    // a person may land on somebody's house: they get down from it
    if (this.blocked(p.pos.x, p.pos.z, 0.3)) { this.freeSpot(p.goal, 14); }
    this.be(p, 'sit', 1.1 + p.dizzy * 0.6);
    s.fx.dust(p.pos, 0.8);
  }

  /** Somebody at work, or carrying something there and back. */
  private labour(p: Person, w: Bearing, T: number, walk: (k: number) => void) {
    const t = p.tasks[0], both = () => { w.armL = w.armR; w.elbowL = w.elbowR; w.outL = w.outR = -0.3; };
    if (!t) return;
    if (p.leg !== 2) {
      walk(0.72);
      const l = p.leg < 2 ? t.load : undefined;
      if (l === 'log' || l === 'planks' || l === 'sack') { w.armR = -1.05; w.elbowR = -2.1; w.outR = 0.15; w.bend = 0.07; w.tilt = 0.05; } else if (l && l !== 'pail') { w.armR = -0.62; w.elbowR = -1.05; both(); w.outL = w.outR = -0.08; w.bend = -0.05; } else if (l) { w.armR = 0.02; w.elbowR = 0; w.outR = 0.2; w.tilt = 0.07; }
      return;
    }
    // each stroke is a slow lift and a quick blow
    const f = p.beat - Math.floor(p.beat), up = f < 0.45 ? THREE.MathUtils.smoothstep(f, 0, 0.45) : f < 0.58 ? 1 - THREE.MathUtils.smoothstep(f, 0.45, 0.58) : 0, sw = Math.sin(p.beat * 6.283);
    switch (t.act) {
      case 'chop': w.armR = -0.75 - 1.35 * up; w.elbowR = -0.35 - 0.5 * up; both(); w.bend = 0.24 - 0.2 * up; w.tilt = -0.14 * up; w.legL = -0.22; w.legR = 0.2; w.nod = 0.1; break;
      case 'pick': w.armR = -0.7 - 2.0 * up; w.elbowR = -0.2 - 0.7 * up; both(); w.bend = 0.5 - 0.5 * up; w.legL = -0.4; w.kneeL = 0.35; w.legR = 0.25; w.nod = 0.15; break;
      case 'hammer': w.armR = -0.75 - 0.5 * up; w.elbowR = -0.35 - 1.3 * up; w.armL = -0.7; w.elbowL = -0.55; w.outL = -0.1; w.bend = 0.24; w.nod = 0.3; break;
      case 'hoe': w.armR = -0.75 - 0.4 * up; w.elbowR = -0.45 - 0.3 * up; both(); w.armL -= 0.25; w.bend = 0.34 - 0.12 * up; w.legL = -0.25; w.legR = 0.2; w.nod = 0.25; break;
      case 'saw': w.armR = -0.75 + sw * 0.3; w.elbowR = -0.8 - sw * 0.55; w.armL = -0.75; w.elbowL = -0.3; w.outL = 0; w.bend = 0.42; w.legL = -0.35; w.kneeL = 0.4; w.nod = 0.2; break;
      case 'sow': w.armR = -0.8 - 0.35 * up; w.outR = 0.1 + 0.9 * up; w.elbowR = -0.5; w.armL = -0.5; w.elbowL = -1.3; w.outL = 0.1; w.nod = 0.25; break;
      case 'sweep': w.armR = -0.6; w.elbowR = -0.7; w.outR = sw * 0.3; both(); w.outL = -0.2 - sw * 0.3; w.bend = 0.16; w.nod = 0.3; break;
      case 'milk': w.legL = w.legR = -1.35; w.kneeL = w.kneeR = 1.3; w.apart = 0.3; w.bend = 0.35; w.armL = -1.0 + Math.sin(T * 5) * 0.16; w.armR = -1.0 - Math.sin(T * 5) * 0.16; w.elbowL = -0.5; w.elbowR = -0.5; w.nod = 0.1; break;
      case 'fish': w.legL = w.legR = -1.45; w.kneeL = w.kneeR = 1.35 + Math.sin(T * 0.7) * 0.08; w.apart = 0.1; w.armR = -0.75 + Math.sin(T * 0.8) * 0.05 - (Math.sin(T * 0.21) > 0.93 ? 0.5 : 0); w.elbowR = -0.75; both(); w.outL = w.outR = -0.12; break;
      case 'lift': { const k = Math.sin(Math.min(1, p.beat / t.secs) * Math.PI); w.bend = 1.0 * k; w.armR = -0.7 - 0.5 * k; w.elbowR = -0.9 + 0.7 * k; both(); w.outL = w.outR = -0.05; w.legL = -0.75 * k; w.legR = -0.55 * k; w.kneeL = 1.0 * k; w.kneeR = 0.9 * k; break; }
      case 'tend': { const k = Math.sin(T * 0.37); w.armR = -0.6 + Math.sin(T * 0.9) * 0.15; w.elbowR = -0.9; w.armL = -0.5; w.elbowL = -1.0; w.outL = w.outR = -0.1; if (k > 0.45) { w.armR = -1.25 + Math.sin(T * 2.1) * 0.25; w.outR = 0.45; w.elbowR = -0.5; w.mouth = Math.max(0, Math.sin(T * 7) * 0.4); } w.twist = Math.sin(T * 0.23) * 0.7; break; }
    }
  }
  private readonly palm = new THREE.Matrix4();
  private readonly held3 = new THREE.Matrix4();
  /** What they have in their hands goes where their hands are. */
  private carry(i: number, p: Person) {
    const t = p.state === 'work' ? p.tasks[0] : undefined, W = this.wares;
    if (!t || !W) return;
    const f = this.figures, m = this.held3, set = (x: number, y: number, z: number, a = 0, b = 0, c = 0) => m.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(a, b, c, 'YXZ')), this.one.setScalar(1));
    // (a line hangs straight down, whichever way the hand is turned)
    if (t.tool === 'rod' && p.leg === 2) { this.v.setFromMatrixPosition(set(0, -0.27, 0.03).premultiply(f.hand(i, 1, this.palm))); W.put('rod', set(this.v.x, this.v.y, this.v.z, 0.05 + Math.sin(this.clock * 0.9 + i) * 0.03 - (Math.sin((this.clock * 2 + p.phase) * 0.21) > 0.93 ? 0.35 : 0), p.yaw)); }
    else if (t.tool && p.leg <= 2) W.put(t.tool, p.leg === 2 ? set(0, -0.27, 0.03, 0.12).premultiply(f.hand(i, 1, this.palm)) : set(0, -0.27, 0.03, 0.5).premultiply(f.hand(i, 1, this.palm)));
    const l = t.load, down = p.leg === 2 && t.act === 'lift';
    if (!l || p.leg > 2 || (p.leg === 2 && (!down || p.beat > t.secs * 0.5))) return;
    f.torso(i, this.palm);
    if (l === 'pail') W.put(l, set(0, -0.27, 0, -0.1).premultiply(f.hand(i, 1, this.palm)));
    else if (l === 'log' || l === 'planks') W.put(l, set(-0.2, 0.62, 0.12, 0.12, 0.1).premultiply(this.palm));
    else if (l === 'sack') W.put(l, set(-0.17, 0.6, -0.12, -0.35, 0, 0.35).premultiply(this.palm));
    else W.put(l, set(0, 0.12, 0.42).premultiply(this.palm));
  }

  /** What everybody's body is doing. */
  private pose(dt: number) {
    const cam = this.stage.head, ease = 1 - Math.exp(-dt * 13);
    if (this.set === 'stead') (this.wares ??= new Wares(this.stage.scene, this.atlas, WALKERS)).begin();
    this.people.forEach((p, i) => {
      if (hidden(p) || p.state === 'away' || (p.state === 'lost' && p.fall >= 1 && p.t < -4)) { this.figures.hide(i); return; }
      const w = Object.assign(this.want, AT_EASE), T = this.clock * 2 + p.phase, st = p.state, sw = Math.sin(p.phase), swim = st !== 'climb' && this.stage.terrain.waterDepth(p.pos.x, p.pos.z) > 0.35 && p.pos.y < WATER_Y - 0.3;
      let lift = 0, tip = 0;
      const walk = (k: number) => { w.legL = -sw * 0.62 * k; w.legR = sw * 0.62 * k; w.kneeL = Math.max(0, Math.cos(p.phase)) * 0.9 * k; w.kneeR = Math.max(0, -Math.cos(p.phase)) * 0.9 * k; w.armL = sw * 0.6 * k; w.armR = -sw * 0.6 * k; lift = Math.abs(Math.cos(p.phase)) * 0.05 * k; };
      const wave = (slow = 1) => { w.armR = -2.75; w.outR = 0.35 + Math.sin(T * 4.5 * slow) * 0.35; w.elbowR = -0.35; };
      const fist = () => { w.armR = -2.3 + Math.sin(T * 8) * 0.25; w.elbowR = -1.25 + Math.sin(T * 8) * 0.35; w.armL = 0.25; w.outL = 0.75; w.elbowL = -1.2; w.bend = 0.06; };
      const glance = (k = 1) => { const dx = cam.x - p.pos.x, dz = cam.z - p.pos.z; w.twist = THREE.MathUtils.clamp(wrap(Math.atan2(dx, dz) - p.yaw), -1.1, 1.1) * k; w.nod = -THREE.MathUtils.clamp(Math.atan2(cam.y - p.pos.y - 1.5 * p.size, Math.hypot(dx, dz)), -0.5, 0.85) * k; };
      if (swim) { w.armL = w.armR = -1.5; w.outL = 0.7 + Math.sin(T * 4) * 0.6; w.outR = 0.7 + Math.sin(T * 4) * 0.6; w.nod = -0.25; walk(0.0); w.legL = Math.sin(T * 6) * 0.5; w.legR = -w.legL; w.mouth = 0.6; }
      else if (st === 'work') this.labour(p, w, T, walk);
      else if (st === 'stroll') { walk(p.t > 0 ? 0 : 0.62); if (p.t > 0) { w.bend = Math.sin(T * 0.5) * 0.02; w.twist = Math.sin(T * 0.23) * 0.5; } }
      else if (st === 'host') {
        if (!p.idle) walk(0.9);
        else {
          glance(0.8);
          if (this.saying) { const k = Math.sin(T * 0.9); w.armR = -1.2 + Math.sin(T * 1.7) * 0.35; w.elbowR = -0.9 + Math.sin(T * 2.3) * 0.4; w.outR = 0.35; if (k > 0.2) { w.armL = -1.0; w.elbowL = -1.0; w.outL = 0.4 + Math.sin(T * 2) * 0.2; } w.mouth = Math.max(0, Math.sin(T * 7) * 0.4 + Math.sin(T * 4.3) * 0.35); w.lean = Math.sin(T * 0.7) * 0.06; }
          else { w.armL = w.armR = 0.45; w.elbowL = w.elbowR = -0.9; w.outL = w.outR = -0.2; }
        }
      } else if (st === 'run') { walk(1.25); w.bend = 0.2; w.armL = -2.5 + sw * 0.4; w.armR = -2.5 - sw * 0.4; w.outL = w.outR = 0.35; w.mouth = 1; }
      else if (st === 'cheer') { w.armL = w.armR = -2.8; w.outL = w.outR = 0.4 + Math.sin(p.phase) * 0.2; lift = Math.abs(Math.sin(p.phase)) * 0.22; w.mouth = 0.9; w.nod = -0.2; }
      else if (st === 'look' || st === 'home') {
        glance();
        if (p.dizzy > 0.3) { w.tilt = Math.sin(T * 2.2) * 0.16; w.lean = Math.sin(T * 2.2 + 1) * 0.25; w.outL = w.outR = 0.8; p.dizzy -= dt * 0.7; }
        else if (p.temper === 'cross') fist();
        else if (p.temper === 'shy') { w.armL = w.armR = -1.25; w.elbowL = w.elbowR = -1.9; w.outL = w.outR = -0.25; w.bend = -0.08; w.tilt = Math.sin(T * 14) * 0.012; }
        else if (p.temper === 'merry') { wave(1.3); w.armL = -2.75; w.outL = w.outR; w.elbowL = -0.35; lift = Math.abs(Math.sin(T * 3.2)) * 0.13; w.mouth = 0.8; }
        else wave();
      } else if (st === 'taken') {
        w.armL = -2.7 + Math.sin(T * 11) * 0.4; w.armR = -2.7 - Math.sin(T * 11) * 0.4; w.outL = w.outR = 0.5; w.legL = Math.sin(T * 10) * 0.8; w.legR = -w.legL; w.kneeL = w.kneeR = 0.6; w.mouth = 1;
      } else if (st === 'held') {
        const wild = p.since < 2.4 ? 1 : p.temper === 'shy' ? 0.5 : p.temper === 'cross' ? 0.7 : 0.2;
        w.legL = -0.25 + Math.sin(T * 7) * 0.7 * wild; w.legR = -0.25 - Math.sin(T * 7) * 0.7 * wild; w.kneeL = 0.5 + Math.cos(T * 7) * 0.5 * wild; w.kneeR = 0.5 - Math.cos(T * 7) * 0.5 * wild; w.apart = 0.1;
        glance(0.8);
        if (p.since < 2.4) { w.armL = -1.9 + Math.sin(T * 8) * 0.7; w.armR = -1.9 - Math.sin(T * 8) * 0.7; w.outL = w.outR = 0.9; w.mouth = 1; }
        else if (p.temper === 'merry') { w.armL = w.armR = -0.2; w.outL = w.outR = 1.55 + Math.sin(T * 2) * 0.15; w.elbowL = w.elbowR = 0; w.mouth = 0.7; w.legL = w.legR = 0.5; w.kneeL = w.kneeR = 0.2; }
        else if (p.temper === 'shy') { w.armL = w.armR = -2.1; w.elbowL = w.elbowR = -1.9; w.outL = w.outR = -0.3; w.eyes = 0.25; }
        else if (p.temper === 'cross') fist();
        else wave();
      } else if (st === 'palm') {
        w.legL = w.legR = -1.5; w.kneeL = 1.25 + Math.sin(T * 2.4) * 0.3; w.kneeR = 1.25 - Math.sin(T * 2.4) * 0.3; w.apart = 0.12; w.armL = w.armR = 0.45; w.outL = w.outR = 0.35; w.elbowL = w.elbowR = 0; lift = -0.5; glance(0.7);
        if (Math.sin(T * 0.31) > 0.5) wave();
      } else if (st === 'fly') {
        if (p.t !== 1) { w.armL = -2.4 + Math.sin(T * 9) * 0.6; w.armR = -2.4 - Math.sin(T * 9) * 0.6; w.outL = w.outR = 0.7; w.legL = Math.sin(T * 9) * 0.7; w.legR = -w.legL; w.kneeL = w.kneeR = 0.6; w.mouth = 1; } else { w.outL = w.outR = 0.6; w.legL = -0.3; w.kneeL = 0.5; }
      } else if (st === 'sit') { w.legL = w.legR = -1.45; w.apart = 0.28; w.armL = w.armR = 0.4; w.outL = w.outR = 0.4; w.bend = 0.1; lift = -0.52; w.lean = Math.sin(T * 3) * 0.3; w.nod = 0.15 + Math.cos(T * 3) * 0.15; w.eyes = 0.45; }
      else if (st === 'climb') { const k = Math.sin(T * 5); w.armL = -2.95 + Math.max(0, k) * 0.3; w.armR = -2.95 + Math.max(0, -k) * 0.3; w.outL = w.outR = 0.08; w.legL = k * 0.5; w.legR = -k * 0.5; w.kneeL = w.kneeR = 0.7; w.mouth = 0.9; w.nod = -0.4; if (p.since > 1.3) { w.legR = -1.5; w.kneeR = 1.7; w.bend = 0.5; } }
      else if (st === 'lost') { tip = -p.fall * 1.5; lift = p.fall * 0.12; w.outL = w.outR = 0.7; w.eyes = 0.1; }
      if (st === 'work' && p.leg === 2 && !swim) lift = p.tasks[0]?.act === 'milk' ? -0.42 : p.tasks[0]?.act === 'fish' ? -0.5 : lift;
      if ((p.blink -= dt) < 0) { if (p.blink < -0.12) p.blink = 1.5 + Math.random() * 4; w.eyes *= 0.08; }
      const b = p.bearing;
      for (const k of JOINTS) b[k] += (w[k] - b[k]) * (k === 'eyes' ? 1 : ease);
      const z = p.size * p.grow;
      this.q.setFromEuler(this.e.set(tip, p.yaw, 0, 'YXZ')).premultiply(this.r.copy(p.turn));
      this.m.compose(this.v.set(p.pos.x, p.pos.y + lift * z, p.pos.z), this.q, this.one.setScalar(z));
      this.figures.pose(i, this.m, b, cam.distanceTo(p.pos));
      this.carry(i, p);
    });
    this.figures.done(); if (this.set === 'stead') this.wares?.done();
  }
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
