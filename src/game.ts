import { land, type Realm, type RealmId } from './realm';
import * as THREE from 'three';
import { clockOf, gradeOf, type Report } from './tally';
import type { Stage } from './stage';
import type { Boon } from './boons';
import { HEART, type Villagers } from './villagers';
import { dressArena, type MasterKind } from './masters';
import { AREAS, MISSIONS, Story } from './story';
import type { Sky } from './weather';
import type { Building } from './build';
import { Works } from './works';
import type { Outposts } from './outposts';
import { MEDALS, TRIALS, Trials } from './trials';
import { TABLE } from './tabletop';
import type { BossKind, SquadKind, Enemy, Horde } from './enemies';
import { PLAY_RADIUS } from './terrain';

export type Mode = 'free' | 'siege' | 'defend' | 'duel' | 'colossus' | 'haunt' | 'story' | 'trial' | 'table' | 'crypt';

export const MODES: { id: Mode; name: string; blurb: string }[] = [
  { id: 'story', name: 'Story', blurb: '' },
  { id: 'free', name: 'Free Play', blurb: 'The village is yours. Nothing fights back.' },
  { id: 'crypt', name: 'Under the Chapel', blurb: 'Dark halls, lit by the fire you bring. Something sleeps at the end of them.' },
  { id: 'siege', name: 'Golem Siege', blurb: 'Waves of stone golems. How long can you last?' },
  { id: 'defend', name: 'Save the Village', blurb: 'Eight waves come for the town. What still stands is your score.' },
  { id: 'duel', name: 'Rival Duel', blurb: '' },
  { id: 'colossus', name: 'Boss Fight', blurb: '' },
  { id: 'trial', name: 'Trials', blurb: '' },
];

/** The bosses: where each one appears, where you stand, and what to know about it. */
/** What is played in each place when nobody is fighting. */
const CALM: Record<string, string> = { emberfall: 'valley', cinder: 'ashes', frost: 'pass', isles: 'skies', own: 'valley', city: 'skies' };
export const BOSSES: { id: BossKind; name: string; blurb: string; color: string; intro: string; hp: number; at: [number, number]; you: [number, number, number]; end: string }[] = [
  { id: 'colossus', name: 'Colossus', blurb: 'Break its armor, take its arms, find the core.', color: '#ff5a3a', intro: 'Something is waking under the castle green', hp: 4200, at: [-1, -57], you: [-8, -32, -0.27], end: 'The Colossus falls' },
  { id: 'serpent', name: 'Lake Serpent', blurb: 'Always soaked: lightning. The gem is on its brow.', color: '#4fc8ff', intro: 'The lake is moving', hp: 3900, at: [-39, 66], you: [-18.2, 51, 2.2], end: 'The lake is still' },
  { id: 'dragon', name: 'Storm Dragon', blurb: 'Meet it in the air. Tear a wing and it falls.', color: '#b8a0ff', intro: 'Look up', hp: 3600, at: [0, -74], you: [0, 30, 0], end: 'The sky clears' },
  { id: 'cinder', name: 'Cinder King', blurb: 'Put its fire out with water, then break it.', color: '#ff9a3a', intro: 'The grass is starting to smoke', hp: 4400, at: [23, -56], you: [8, -35, -0.62], end: 'The fire dies' },
];

/** Who a duel can be against, and where each of them waits. The first is best of three rounds; the masters fight one long one. */
export const RIVALS: { id: 'duel' | MasterKind; name: string; blurb: string; color: string; intro: string; at: [number, number]; you: [number, number, number]; end: string }[] = [
  { id: 'duel', name: 'The Rival', blurb: 'Three rounds against another mage.', color: '#c060ff', intro: 'Best the other mage three times', at: [0, 0], you: [0, 14, 0], end: 'The Rival yields' },
  { id: 'ashka', name: 'Ashka, Fire', blurb: 'In the arena. Never stops coming. Water wears her down.', color: '#ff8a3a', intro: 'The braziers in the arena are lit', at: [62, -63], you: [62, -52, 0], end: 'Ashka bows' },
  { id: 'maren', name: 'Maren, Water', blurb: 'On the lake, over drifting ice. Stone and lightning hurt her.', color: '#4fc0ff', intro: 'Someone is standing on the lake', at: [-37, 58], you: [-19, 55.5, 1.44], end: 'Maren sinks away' },
  { id: 'orrin', name: 'Orrin, Earth', blurb: 'At the old stones. Break his armor. Wind wears him down.', color: '#d8a860', intro: 'The old stones have a keeper', at: [-81, -72], you: [-75.5, -57, 0.35], end: 'Orrin sits down' },
  { id: 'sael', name: 'Sael, Air', blurb: 'Among hanging stones on the castle green. Fire hurts him.', color: '#c8baff', intro: 'The wind is holding up the stones', at: [0, -54], you: [0, -34, 0], end: 'The wind drops' },
];

/** How many waves come out of the rift before it can be closed. */
const RIFTS = 5;

export interface GameHooks {
  /** Goes to the map this kind of game is played on. True if that meant leaving another one, which leaves nothing to rebuild. */
  land(mode: Mode): boolean;
  /** False while the player is still finding a place for the table village: nobody attacks until then. */
  ready(): boolean;
  /** Big text in front of the player for a few seconds. */
  banner(title: string, sub: string, color: string, seconds: number): void;
  /** Rebuild the village and clear every spell in flight. `keepPlayer`: between rounds, leave the player where they stand (moved only if a house would rebuild around them). */
  rebuild(keepPlayer?: boolean): void;
  /** Put the player at a spot, facing a direction (radians, 0 = north). */
  place(x: number, z: number, yaw: number): void;
  /** The round is over and the player is back in free play: show the menu. */
  finished(report: Report | null): void;
  /** A few bars of music over everything. */
  sting(what: 'won' | 'lost'): void;
  /** Somebody says something, `after` seconds from now. `polite`: only if it has been quiet that long. */
  tell(who: string, key: string, o?: { after?: number; polite?: number; from?: () => THREE.Vector3 }): void;
  /** The story is read out. */
  read(mission: number, what: 'brief' | 'done', after?: number): void;
  /** The player was beaten down there in the village on the table: out they go, and no worse. */
  sent(): void;
  /** The village is wanted on the table. */
  table(): void;
  /** The player is wanted under the chapel. */
  crypt(): void;
  /** The dragon is wanted here and now. */
  dragon(): void;
  /** Someone worth an entrance is here. */
  entrance(e: Enemy, brief?: boolean): void;
  /** Something fell. */
  fell(kind: string): void;
  /** Between waves, with something in the purse: time to build. */
  build(): void;
  /** What the sky and the weather should be doing; null for whatever the player chose. */
  sky(kind: Sky | null): void;
  /** 0..1: how much of a hit the player's own shield turns away right now. */
  guard(): number;
}

export const MAX_HP = 100;
/** Waves in Save the Village, and the share of the houses that has to stand. */
const NIGHTS = 8, LEAST = 0.5;
/** The town's health when it is whole, and what losing one of its people costs it. */
export const TOWN_HP = 1000;
const LIFE = 25;
/** Seconds of flight in a battle, before upgrades. The dragon has to be met in the air, so that fight allows more. */
const FLIGHT = 8, FLIGHT_DRAGON = 14;
const BEACON = new THREE.Color('#ff1800');

/** How hard each kind of fight is. Every battle mode keeps its own setting. */
export const DIFFICULTY = [
  { name: 'Easy', color: '#9fe39a', hp: 0.7, damage: 0.55, pace: 0.85, score: 0.7 },
  { name: 'Normal', color: '#ffe07a', hp: 1, damage: 1, pace: 1, score: 1 },
  { name: 'Hard', color: '#ff9a4a', hp: 1.45, damage: 1.45, pace: 1.15, score: 1.5 },
  { name: 'Brutal', color: '#ff4a4a', hp: 2, damage: 2.1, pace: 1.3, score: 2.2 },
  // bosses show everything they have, and no wound closes until it is over
  { name: 'Nightmare', color: '#c86aff', hp: 1.7, damage: 1.4, pace: 1.2, score: 4 },
];

/** Who comes in a wave, and what to say about them. New kinds arrive one at a time, then mix. */
function squad(wave: number): { list: ('golem' | SquadKind)[]; word: string } {
  const list: ('golem' | SquadKind)[] = [], add = (kind: 'golem' | SquadKind, n: number) => { for (let i = 0; i < n; i++) list.push(kind); };
  const more = Math.floor(Math.max(0, wave - 5) / 3); // later waves bring one more of everything, up to a point
  const few = Math.min(2, more);
  switch (wave < 6 ? wave : 6 + ((wave - 6) % 5)) {
    case 1: add('golem', 3); return { list, word: '' };
    case 2: add('archer', 2); add('golem', 2); return { list, word: 'Archers on the rooftops' };
    case 3: add('guard', 2); add('golem', 2); add('archer', 1); return { list, word: 'They have brought shields. Get behind them' };
    case 4: add('burrower', 2); add('archer', 2); add('golem', 1); return { list, word: 'Watch the ground. A stomp digs them out' };
    case 5: add('harrier', 2); add('golem', 2); return { list, word: 'The ground is shaking' };
    case 6: add('harrier', 2 + few); add('archer', 3); add('golem', 2); return { list, word: 'Look up' };
    case 7: add('guard', 3 + few); add('archer', 2 + few); add('golem', 2); return { list, word: 'A wall of shields, and bows behind it' };
    case 8: add('burrower', 3); add('harrier', 2 + few); add('guard', 1); return { list, word: 'From below and from above' };
    case 9: add('guard', 2); add('burrower', 2); add('archer', 2 + few); add('harrier', 1 + few); return { list, word: 'All of them together' };
    default: add('golem', 3 + few); add('archer', 2); add('harrier', 1); return { list, word: 'The ground is shaking' };
  }
}

/** The last blow against each of them, as the results put it. */
const NAMED: Record<string, string> = {
  colossus: 'The hill lies down', serpent: 'The lake takes it back', dragon: 'The storm breaks', cinder: 'The crown goes cold', rival: 'The better mage', ashka: 'Ashka yields', maren: 'Maren yields', orrin: 'Orrin yields', sael: 'Sael yields', ogre: 'The big one goes down',
};

/** Rules: health, score, waves, rounds, winning and losing. */
export class Game {
  mode: Mode = 'free';
  hp = MAX_HP;
  score = 0;
  wave = 0;
  round = 0;
  /** 0..1, how hard the screen edge should flash red right now. */
  pain = 0;
  best: Record<string, number> = {};
  /** Difficulty level (an index into DIFFICULTY) for each battle mode. */
  difficulty: Record<string, number> = { siege: 1, defend: 1, duel: 1, colossus: 1, haunt: 1, story: 1, table: 1, crypt: 1 };
  /** Which boss the boss fight is against (an index into BOSSES). */
  pick = 0;
  /** And who the duel is against (an index into RIVALS). */
  rivalPick = 0;
  private state: 'idle' | 'fight' | 'pause' | 'choose' | 'over' = 'idle';
  private timer = 0;
  private sinceHurt = 99;
  private toSpawn: { kind: 'golem' | 'brute' | 'imp' | 'ogre' | SquadKind | BossKind | 'drake' | 'warden'; at: number }[] = [];
  private clock = 0;
  private addTimer = 0;
  readonly story: Story;
  readonly trials: Trials;
  /** What the town has built with its points. */
  readonly works: Works;
  /** How far into the story the player has come, and how well each mission went (1 to 3 stars). */
  saga: { open: number; stars: number[] } = { open: 0, stars: [] };
  /** The mission just played was won, and the next is waiting. */
  private onward = false;
  private boss: Enemy | null = null;
  /** Waves that come for the town. */
  private get raid() { return this.mode === 'defend' || this.mode === 'table'; }
  private get nights() { return this.mode === 'table' ? (this.thief ? 1 : 7) : NIGHTS; }
  private get waves() { return this.mode === 'siege' || this.raid || this.mode === 'haunt'; }
  /** The way the next wave comes from. */
  private heading = 0;
  /** The upgrade for the coming wave has been picked. */
  private chosen = false;

  constructor(private stage: Stage, private horde: Horde, private hooks: GameHooks, private folk: Villagers, buildings: Building[], readonly posts: Outposts) {
    posts.onRing = () => this.hurry();
    this.works = new Works(stage, horde, folk);
    this.trials = new Trials(stage, horde);
    this.story = new Story(stage, horde, buildings, (...a) => hooks.banner(...a));
    try { const s = JSON.parse(localStorage.getItem('staffcraft.story') ?? 'null'); if (s && Number.isInteger(s.open) && s.open >= 0 && s.open < MISSIONS.length && Array.isArray(s.stars)) { this.saga = s; this.story.index = s.open; } } catch { /* from the beginning */ }
    stage.onStrike = (at, r) => { folk.strike(at, r); this.works.strike(at, r); posts.strike(at, r); };
    folk.onLost = (name, left) => { if (this.state === 'fight') this.hooks.banner(`${name} is lost`, left ? `${left} still need you` : '', '#ff8a7a', 1.6); if (this.state === 'fight') this.once('personlost'); };
    folk.onFallen = (label) => { if (this.state === 'fight') this.hooks.banner(`${label[0].toUpperCase()}${label.slice(1)} has fallen`, '', '#ffb060', 1.6); };
    horde.quarry = (e) => {
      if (this.mode === 'story') return this.story.quarry(e);
      if (!folk.active) return null;
      const f = stage.feet, d = Math.hypot(f.x - e.root.x, f.z - e.root.z);
      // stand in front of one, or hurt it, and it turns on you
      if (f.y - e.root.y < 4 && d < 9 || e.angry > 0 && d < 26) return null;
      const prey = folk.prey(e.root, e.kind === 'golem');
      return this.mode === 'table' ? posts.bar(e, prey) : this.works.bar(e, prey);
    };
    try { this.best = JSON.parse(localStorage.getItem('staffcraft.best') ?? '{}'); } catch { this.best = {}; }
    try { this.feats = JSON.parse(localStorage.getItem('staffcraft.feats') ?? 'null') ?? this.recall(); } catch { this.feats = {}; }
    try {
      const saved = JSON.parse(localStorage.getItem('staffcraft.difficulty') ?? '{}');
      for (const k of Object.keys(this.difficulty)) if (Number.isInteger(saved[k]) && DIFFICULTY[saved[k]]) this.difficulty[k] = saved[k];
    } catch { /* keep the defaults */ }
    try { const n = Number(localStorage.getItem('staffcraft.boss') ?? 0); if (BOSSES[n]) this.pick = n; } catch { /* the first one, then */ }
    try { const n = Number(localStorage.getItem('staffcraft.rival') ?? 0); if (RIVALS[n]) this.rivalPick = n; } catch { /* the first one, then */ }
    horde.onKill = (e) => this.killed(e);
    horde.onTurn = (e, n) => this.hooks.tell(e.kind, `turn${n}`, { after: 0.5, from: () => e.pos });
    horde.onPerfect = (at) => {
      stage.tally.countered(at);
      if (this.playing && !this.raid) this.score += Math.round(100 * this.level.score);
      const sky = stage.boons.n('sky');
      const near = !sky ? null : horde.list.reduce<Enemy | null>((b, e) => !b || e.pos.distanceToSquared(at) < b.pos.distanceToSquared(at) ? e : b, null);
      if (near) stage.after(0.12, () => {
        if (!near.alive) return;
        const c = new THREE.Color('#b8a0ff');
        stage.fx.segs.bolt(near.pos.clone().setY(near.pos.y + 50), near.pos, c, 0.3, 0.14);
        stage.fx.sfx.at(near.pos).thunder();
        stage.brand = 'spark'; near.damage(40 * sky, 'bolt'); stage.brand = '';
      });
    };
    horde.announce = (text, color) => hooks.banner(text, '', color, 2.2);
    stage.onHurt = (amount, from) => this.hurt(amount, from);
  }

  /** Who is up next, standing where the map being played has room for them. */
  get foe() { const b = BOSSES[this.pick], f = land.now.fights[b.id]; return f ? { ...b, ...f } : b; }
  get rival() { const r = RIVALS[this.rivalPick], f = land.now.fights[r.id]; return f ? { ...r, ...f } : r; }
  /** Some fights only make sense in Emberfall: whatever has to do with its people, its table and its lake. */
  homeOnly(mode: Mode, map: Realm, boss = this.pick, rival = this.rivalPick) {
    if (map.id === 'emberfall') return false;
    return mode === 'colossus' ? !map.fights[BOSSES[boss].id] : mode === 'duel' ? !map.fights[RIVALS[rival].id] : mode !== 'free' && mode !== 'siege';
  }
  /** Is anything trying to kill you just now? */
  get fighting() { return this.playing && (this.state === 'fight' || this.state === 'pause'); }
  private get master() { return this.mode === 'duel' && this.rivalPick > 0; }
  /** Best scores are kept for every boss separately. */
  scoreKey(mode: Mode = this.mode) { return mode === 'colossus' ? this.foe.id : mode === 'duel' ? this.rival.id : mode === 'defend' ? 'town' : mode === 'table' && this.guest ? 'drake' : mode === 'haunt' && this.hole ? 'rift' : mode === 'table' && this.tableMap !== 'emberfall' ? `table-${this.tableMap}` : mode; }

  /** The village is on the table and the player is down in it, where they can be hurt. */
  walking = false;
  /** How far the player has come under the chapel, in words. */
  depth = '';
  /** Which map goes on the table. */
  tableMap: RealmId = 'emberfall';
  /** What comes for it: waves of golems (0), or the Magpie Drake (1). */
  guest = 0;
  /** How the golems get into the house: up through the floor (0), or out of a rift in the wall (1). */
  hole = 0;
  get torn() { return this.mode === 'haunt' && this.hole === 1; }
  /** How wide the rift in the wall ought to be just now. */
  get gape() { return !this.torn || (this.state === 'over' && !this.boss) ? 0 : this.wave === 0 ? (this.timer < 1.2 ? 0.5 : 0.16) : this.boss ? 1.22 : this.state === 'fight' ? 1 : 0.42; }
  private get thief() { return this.mode === 'table' && this.guest === 1; }

  /** Chooses which boss, rival, mission or trial comes next. Missions can be played as far as the story has been reached. */
  choose(row: Mode | 'elements', index: number) {
    const keep = (key: string) => { try { localStorage.setItem(key, String(index)); } catch { /* private browsing */ } };
    if (row === 'colossus' && BOSSES[index]) { this.pick = index; keep('staffcraft.boss'); }
    if (row === 'duel' && RIVALS[index]) { this.rivalPick = index; keep('staffcraft.rival'); }
    if (row === 'story') this.story.index = Math.min(index, this.saga.open);
    if (row === 'trial' && TRIALS[index]) this.trials.index = index;
  }

  /** Opens the current mission: the place, the weather, and what they ask of you. */
  private openMission() {
    const m = this.story.mission;
    this.hooks.sky(m.sky);
    this.hooks.place(...m.you);
    if (m.goal.do === 'boss' || m.goal.do === 'duel') this.stage.clearSight(m.you, m.goal.do === 'boss' ? m.goal.at : m.at);
    this.story.prepare();
    this.boss = null;
    this.hp = this.maxHp;
    this.clock = 0;
    this.chosen = this.onward = false;
    this.state = 'pause';
    this.timer = 5.2;
    this.hooks.banner(`${this.story.label}  ${m.name}`, m.brief, '#ffd98a', 5);
    this.hooks.read(this.story.index, 'brief', 0.4);
  }

  /** A mission was won: stars for the health that is left, and on to the next one. */
  private missionWon() {
    const m = this.story.mission, i = this.story.index, last = i % 3 === 2, part = this.hp / this.maxHp, stars = part > 0.7 ? 3 : part > 0.35 ? 2 : 1;
    this.saga.stars[i] = Math.max(this.saga.stars[i] ?? 0, stars);
    for (let k = 0; k < i; k++) this.saga.stars[k] ??= 0;
    this.saga.open = Math.max(this.saga.open, Math.min(MISSIONS.length - 1, i + 1));
    try { localStorage.setItem('staffcraft.story', JSON.stringify(this.saga)); } catch { /* private browsing */ }
    if (last) this.hooks.sting('won'); else this.stage.fx.sfx.fanfare(true);
    this.stage.slowMo(0.5, 0.8);
    this.boss = null;
    this.hooks.banner(last ? `${AREAS[this.story.area]} is safe  ${'★'.repeat(stars)}` : `Done  ${'★'.repeat(stars)}`, m.done, '#9fe39a', last ? 6 : 4.4);
    this.hooks.read(i, 'done', m.goal.do === 'boss' || m.goal.do === 'duel' ? 3.4 : 0.6);
    if (last) this.sum(true, `${AREAS[this.story.area]} is safe`, m.done, this.duelled(260), { stars, name: `Chapter ${this.story.area + 1}`, again: i + 1 < MISSIONS.length ? 'Next chapter' : 'Again' });
    if (last) { this.story.index = Math.min(MISSIONS.length - 1, i + 1); this.state = 'over'; this.timer = 6.5; } else { this.state = 'pause'; this.timer = 4.6; this.onward = true; }
  }

  get playing() { return this.mode !== 'free'; }
  /** The town's health: what stands of it above the least it can live with, less the people it has lost. */
  get townHp() { const least = this.mode === 'table' ? 0.35 : LEAST; return Math.max(0, Math.round(TOWN_HP * (this.folk.town - least) / (1 - least)) - LIFE * (this.folk.count - this.folk.left)); }
  /** Seconds the player can fly for, or null where nothing fights back. */
  get flight() { return !this.playing || this.mode === 'trial' || (this.mode === 'story' && this.story.mission.goal.do === 'gather') ? null : (this.boss?.kind === 'dragon' || (this.mode === 'colossus' && this.foe.id === 'dragon') ? FLIGHT_DRAGON : FLIGHT) * (1 + 0.4 * this.stage.boons.n('lift')); }
  get maxHp() { return MAX_HP + 25 * this.stage.boons.n('heart'); }
  /** The difficulty of the fight going on now. */
  get level() { return DIFFICULTY[this.difficulty[this.mode] ?? 1]; }

  /** The one this fight is about is still making an entrance: nobody gets hurt, and no clock runs. */
  get staged() { return !!this.boss && this.boss.entering >= 0 && !this.waves; }

  get nightmare() { return this.playing && this.level.name === 'Nightmare'; }

  /** The piece of music that fits what is going on. */
  get tune() { return !this.playing || this.state === 'over' ? CALM[land.now.id] ?? 'valley' : this.mode === 'trial' ? (this.trials.trial.dragon ? 'dragon' : this.trials.trial.rings ? 'duel' : 'siege') : this.boss && BOSSES.some((b) => b.id === this.boss!.kind) ? this.boss.kind : this.mode === 'colossus' ? this.foe.id : this.mode === 'duel' ? this.rival.id : this.mode === 'story' ? (this.story.mission.goal.do === 'duel' ? this.story.mission.goal.who : this.story.mission.goal.do === 'boss' ? this.story.mission.goal.who : this.story.mission.goal.do === 'protect' ? 'defend' : 'siege') : this.mode; }
  /** The end is in sight: the music goes up. */
  get closing() { return this.state === 'fight' && (this.boss && !this.waves ? this.boss.hp < this.boss.maxHp * 0.3 : !!this.raid && this.wave === this.nights); }

  /** How much of the band should be playing, 0 to 1. */
  get heat() {
    if (!this.playing) return 0;
    if (this.state !== 'fight') return 0.3;
    if (this.staged) return 0.08;
    if (this.mode === 'trial') return 0.45 + 0.4 * (this.trials.trial.rings ? this.trials.part : 1 - this.trials.part);
    const danger = this.hp < 40 ? 0.15 : 0, boss = this.boss ? 1 - this.boss.hp / this.boss.maxHp : 0;
    if (this.mode === 'duel') return 0.5 + this.round * 0.1 + boss * 0.2 + danger;
    if (this.boss) return 0.6 + boss * 0.4 + danger;
    return 0.32 + Math.min(0.4, this.horde.alive * 0.06) + Math.min(0.2, this.wave * 0.02) + danger;
  }

  /** Sets a mode's difficulty and remembers it. */
  setDifficulty(mode: Mode, level: number) {
    if (!(mode in this.difficulty) || !DIFFICULTY[level]) return;
    this.difficulty[mode] = level;
    try { localStorage.setItem('staffcraft.difficulty', JSON.stringify(this.difficulty)); } catch { /* private browsing */ }
  }

  /** One line of status for the display under the health bar. */
  get status(): string { return this.horde.focus > 0 ? `${this.line}   ·   Focus: damage x1.5` : this.line; }
  private get line(): string {
    if (this.mode === 'siege' || this.mode === 'haunt') return `Wave ${this.wave}   ·   ${this.score} points`;
    if (this.raid) return `Wave ${this.wave} of ${this.nights}   ·   ${this.score} points   ·   People ${this.folk.left}/${this.folk.count}${this.mode === 'table' ? `   ·   ${this.posts.gold} gold` : ''}`;
    if (this.master) return this.rival.name;
    if (this.mode === 'story') return this.story.status;
    if (this.mode === 'trial') return this.trials.status;
    if (this.mode === 'crypt') return this.depth;
    if (this.mode === 'duel') return `Round ${this.round} of 3`;
    if (this.mode === 'colossus') return `${Math.floor(this.clock / 60)}:${String(Math.floor(this.clock % 60)).padStart(2, '0')}`;
    return '';
  }

  /** One line for the wrist display. */
  get hud(): string {
    if (this.mode === 'free') return '';
    if (this.mode === 'trial') return `${this.trials.clock} s   ${this.trials.status}`;
    const hp = `♥ ${Math.max(0, Math.ceil(this.hp))}`;
    if (this.mode === 'siege' || this.mode === 'haunt') return `${hp}   Wave ${this.wave}   ${this.score}`;
    if (this.raid) return `${this.mode === 'table' ? '' : hp + '   '}Town ${this.townHp}   ${this.folk.left} people`;
    if (this.mode === 'story') return `${hp}   ${this.story.status}`;
    if (this.mode === 'crypt') return `${hp}   ${this.depth}`;
    if (this.mode === 'duel') return this.master ? `${hp}   ${this.rival.name}` : `${hp}   Round ${this.round} of 3`;
    return `${hp}   ${Math.floor(this.clock / 60)}:${String(Math.floor(this.clock % 60)).padStart(2, '0')}`;
  }

  start(mode: Mode) {
    this.horde.clear();
    this.stage.clearTimers();
    if (!this.hooks.land(mode)) this.hooks.rebuild();
    this.mode = mode;
    this.horde.toughness = this.level.hp;
    this.horde.pace = this.level.pace;
    this.horde.nightmare = this.nightmare;
    this.horde.shots.perfects = 0;
    this.stage.boons.clear();
    this.chosen = false;
    this.hp = MAX_HP;
    this.score = 0;
    this.wave = 0;
    this.round = 0;
    this.clock = 0;
    this.pain = 0;
    this.toSpawn.length = 0;
    this.boss = null;
    this.report = null;
    this.paid = 0;
    this.said.clear(); this.taunt = 14;
    if (mode === 'siege' || mode === 'defend' || mode === 'haunt' || mode === 'table') this.hooks.tell('narrator', mode, { after: 1.4 });
    this.stage.tally.end();
    this.state = mode === 'free' ? 'idle' : 'pause';
    this.timer = 2.4;
    const fx = this.stage.fx;
    this.folk.stop();
    this.trials.stop();
    this.posts.clear();
    this.works.stand(land.now.id === 'emberfall' && (mode === 'free' || mode === 'defend' || mode === 'siege'));
    this.works.brace(mode === 'defend');
    if (mode !== 'story') { this.hooks.sky(null); this.stage.physics.guarded = -1; }
    if (mode === 'free') { this.hooks.place(...land.now.spawn); return; }
    fx.sfx.fanfare(true);
    if (mode === 'story') this.openMission();
    if (mode === 'crypt') { this.timer = 1; this.hooks.crypt(); this.hooks.banner('Under the Chapel', 'Nobody has been down here for a long time', '#ffb070', 3); }
    if (mode === 'trial') { const t = this.trials.trial; this.hooks.place(...t.you); this.trials.prepare(); this.timer = t.dragon ? 6.4 : 5.4; if (t.dragon) this.hooks.dragon(); this.hooks.banner(t.name, t.blurb, '#8fe0ff', 2.2); }
    if (mode === 'siege') { this.hooks.place(...land.now.stand); this.hooks.banner('Golem Siege', 'They are coming out of the ground', '#ffb040', 2.6); }
    if (mode === 'table') { this.hooks.table(); this.posts.open(170); this.timer = 24; this.folk.start(TABLE, TABLE.r - 4); for (const w of this.folk.wards) this.stage.physics.sturdy.set(w.b.structure, { hold: 0.62, spare: true }); this.hooks.banner(land.now.id === 'emberfall' ? 'Tabletop' : land.now.name, 'Lift a tower from the row and set it down', '#ffd98a', 4); }
    if (mode === 'haunt') { if (this.hole) { this.timer = 4.2; this.hooks.banner('The Rift', 'Something is behind the wall', '#a88aff', 3); } else this.hooks.banner('Golems in the House', 'They are under the floor. Stay where you have room to move', '#7affd0', 3); }
    if (mode === 'defend') { this.folk.start(); this.hooks.place(0, 9, 0); this.hooks.banner('Save the Village', 'They have come for the town, not for you', '#7ae0c0', 3); }
    if (mode === 'duel') { const r = this.rival; this.hooks.place(...r.you); this.stage.clearSight(r.you, r.at); if (this.master) dressArena(this.stage, r.id, new THREE.Vector3(r.at[0], 0, r.at[1])); this.hooks.banner('', r.intro, r.color, 2.6); }
    if (mode === 'colossus') { const f = this.foe; this.hooks.place(...f.you); this.stage.clearSight(f.you, f.at); this.hooks.banner('', f.intro, f.color, 2.6); }
  }

  /** Mends the player by this much. */
  heal(n: number) { if (this.state !== 'over') this.hp = Math.min(this.maxHp, this.hp + n); }

  /** An upgrade was taken: some of them do something at once. */
  picked(b: Boon) {
    if (this.state !== 'choose') return;
    if (b.id === 'heart') this.hp += 25;
    if (b.id === 'mend') this.hp += 45;
    if (b.id === 'mason') { this.hooks.rebuild(true); this.folk.mended(); }
    this.hp = Math.min(this.maxHp, this.hp);
    this.chosen = true;
    this.state = 'pause';
    this.timer = 1.3;
    if (this.mode === 'defend' && this.works.affordable) this.hooks.build();
  }

  /** What the results screen will say, once the battle is over. */
  private report: Report | null = null;
  /** What the town has been given for it so far. */
  private paid = 0;
  /** The best score before this battle. */
  private former = 0;

  /** Adds the battle up. `points` out of 100 make the grade; null for a defeat. */
  private sum(won: boolean, title: string, sub: string, points: number | null, more: Partial<Report> = {}) {
    const t = this.stage.tally, key = this.scoreKey(), who = this.mode === 'colossus' ? this.foe : this.mode === 'duel' ? this.rival : null, mode = MODES.find((m) => m.id === this.mode);
    // every battle is worth something to the town, and a better one more
    if (this.mode !== 'defend' && this.mode !== 'trial') { const pay = Math.round((this.score / 45) * (won ? 1 : 0.5) / 5) * 5; if (pay > 0) { this.works.earn(pay); this.paid += pay; } }
    const n = (x: number) => Math.round(x).toLocaleString('en-US'), stats: [string, string][] = [['Time', clockOf(t.time)]];
    if (this.waves && this.wave) stats.push(['Waves beaten', String(won ? this.wave : Math.max(0, this.wave - 1))]);
    if (t.kills) stats.push(['Enemies beaten', n(t.kills)]);
    if (t.dealt >= 1) stats.push(['Damage dealt', n(t.dealt)]);
    if (this.mode === 'trial') stats.splice(0, 9, ...this.trials.marks);
    else if (this.mode !== 'table') stats.push(['Damage taken', n(t.taken)], ['Blows turned at the last instant', String(t.counters)]);
    if (t.streak > 1) stats.push(['Most in a row, unhurt', String(t.streak)]);
    if (t.plates) stats.push(['Armor broken', String(t.plates)]);
    if (t.limbs) stats.push(['Limbs taken', String(t.limbs)]);
    if (t.combos) stats.push(['Elements combined', String(t.combos)]);
    if (t.most > 1) stats.push(['Most at once', String(t.most)]);
    if (this.raid) stats.push(['People safe', `${this.folk.left} of ${this.folk.count}`]);
    const earned: Report['earned'] = [];
    if (this.paid) earned.push({ text: `${n(this.paid)} points for the town`, color: '#ffcf7a' });
    this.report = {
      won, title, sub, mode: this.mode, name: who?.name ?? mode?.name ?? (this.mode === 'haunt' ? 'Golems in the House' : this.mode === 'table' ? (land.now.id === 'emberfall' ? 'Tabletop' : `Tabletop: ${land.now.name}`) : ''), color: who?.color ?? '', grade: points === null ? null : gradeOf(points), medal: null, stars: null,
      score: this.mode === 'trial' ? 0 : this.score, best: this.best[key] ?? 0, record: this.score > this.former && this.mode !== 'story' && this.mode !== 'trial', close: '', level: this.level.name, levelColor: this.level.color,
      stats, moments: won ? t.moments : t.moments.filter((m) => !m.text.startsWith('Down to')), earned, again: won ? 'Again' : 'Try again', ...more,
    };
    if (more.earned) this.report.earned = [...earned, ...more.earned];
    t.end();
  }

  /** Who has been beaten, and at what difficulty (an index into DIFFICULTY). */
  feats: Record<string, number> = {};
  private feat(who: string) {
    this.feats[who] = Math.max(this.feats[who] ?? -1, this.difficulty[this.mode] ?? 1);
    try { localStorage.setItem('staffcraft.feats', JSON.stringify(this.feats)); } catch { /* private browsing */ }
  }

  /** Before wins were written down: who must have been beaten, going by scores (a lost fight never comes to this much) and by how far the story got. */
  private recall() {
    const f: Record<string, number> = {};
    for (const [key, score] of Object.entries(this.best)) if (score >= 2000 && !['siege', 'town', 'haunt', 'drake', 'rift'].includes(key) && !key.startsWith('table')) f[key === 'duel' ? 'rival' : key] = 1;
    MISSIONS.forEach((m, i) => { if (this.saga.stars[i] && (m.goal.do === 'boss' || m.goal.do === 'duel')) f[m.goal.who] ??= 1; });
    return f;
  }

  /** Everything won so far, for the walls of the tower. */
  get deeds() {
    const beaten: Record<string, string | null> = {};
    for (const [who, level] of Object.entries(this.feats)) beaten[who] = `Beaten on ${DIFFICULTY[level]?.name ?? 'Normal'}`;
    return { beaten, best: { ...this.best, rival: this.best.duel ?? 0 }, stars: MISSIONS.map((_, i) => this.saga.stars[i]), medals: this.trials.medals, trials: TRIALS.map((t) => t.name), chapters: AREAS };
  }

  /** The same, as what can be unlocked asks for it. */
  get done() {
    const at = (i: number) => this.saga.stars[i] ?? 0;
    return { won: this.feats, best: this.best, stars: MISSIONS.reduce((n, _, i) => n + at(i), 0), chapters: AREAS.filter((_, a) => [0, 1, 2].every((k) => at(a * 3 + k) > 0)).length, medals: this.trials.medals, built: this.works.rows.reduce((n, o) => n + o.level, 0) };
  }

  /** How well a fight against one enemy went, out of 100: health kept, time taken, hits taken and blows turned aside. */
  private duelled(par: number) {
    const t = this.stage.tally, on = (x: number) => Math.max(0, Math.min(1, x));
    return 36 * on(this.hp / this.maxHp) + 24 * on(1.6 - t.time / (par * (0.6 + 0.4 * this.level.hp))) + 20 * on(1 - t.hits / 14) + 20 * on(t.counters / 5) + 6 * (this.difficulty[this.mode] - 1);
  }

  /** Back to free play, keeping whatever is left of the village. */
  private finish() {
    const table = this.mode === 'table';
    this.horde.clear();
    this.trials.stop();
    this.mode = 'free';
    this.horde.toughness = this.horde.pace = 1;
    this.horde.nightmare = false;
    this.folk.stop();
    this.posts.close();
    this.works.stand(land.now.id === 'emberfall' && !table);
    this.works.brace(false);
    this.stage.boons.clear();
    this.state = 'idle';
    this.hp = MAX_HP;
    this.pain = 0;
    // the last blow was photographed after the counting was done
    this.report?.moments.sort((a, b) => b.worth - a.worth);
    this.hooks.finished(this.report);
  }

  private record() {
    if (this.score > (this.best[this.scoreKey()] ?? 0)) {
      this.best[this.scoreKey()] = this.score;
      try { localStorage.setItem('staffcraft.best', JSON.stringify(this.best)); } catch { /* private browsing */ }
      return true;
    }
    return false;
  }

  hurt(amount: number, from: THREE.Vector3) {
    if (!this.playing || this.mode === 'trial' || (this.mode === 'table' && !this.walking) || this.state === 'over' || amount <= 0 || this.staged) return;
    // a moment of grace after each hit, so a crowd can't land everything at once
    if (this.sinceHurt < 0.45) return;
    if (amount > 4 && this.stage.boons.block()) { this.sinceHurt = 0; return; }
    amount *= 0.85 ** this.stage.boons.n('hide');
    amount *= this.level.damage * (1 - Math.min(0.95, this.hooks.guard()));
    this.hp -= amount;
    this.stage.tally.struck(amount, this.hp, from);
    this.sinceHurt = 0;
    this.pain = Math.min(1, this.pain + 0.35 + amount / 60);
    this.stage.fx.sfx.hurt();
    this.stage.onHaptic(Math.min(1, 0.5 + amount / 40), 180);
    if (this.hp <= 0 && this.stage.boons.n('wind')) {
      this.stage.boons.use('wind');
      this.hp = 50;
      this.sinceHurt = -1.5; // a breath before anything can touch you
      this.stage.slowMo(0.25, 1.4);
      this.stage.onRepulse(this.stage.head, 14, null);
      this.stage.fx.shock(this.stage.head, new THREE.Color('#9fe39a'), 12, 0.9, 0.6);
      this.stage.fx.sfx.perfect();
      this.hooks.banner('Second Wind', '', '#9fe39a', 1.8);
    }
    if (this.hp > 0) return;
    if (this.mode !== 'table') { this.lose(); return; }
    this.hp = this.maxHp; this.pain = 0; this.sinceHurt = -4;
    this.hooks.sent();
  }

  private lose(why = '') {
    this.hp = Math.max(0, this.hp);
    this.state = 'over';
    this.timer = 4.5;
    this.stage.slowMo(0.3, 1.5);
    this.hooks.sting('lost');
    const best = this.record(), foe = this.boss;
    if (foe) this.hooks.tell(foe.kind, 'won', { after: 1.2, from: () => foe.pos }); else this.hooks.tell('narrator', best && this.score > 0 ? 'best' : 'lost', { after: 1.8 });
    const sub = this.mode === 'siege' || this.mode === 'haunt' ? `You reached wave ${this.wave} with ${this.score} points${best ? '. A new best' : ''}` : this.raid ? `${why || 'You fell'} in wave ${this.wave}. ${this.score} points${best ? ', a new best' : ''}` : this.mode === 'story' ? `${why || 'You fell'}. Choose Story to try again` : this.mode === 'duel' ? (this.master ? `${this.rival.name.split(',')[0]} is still standing` : `The Rival wins round ${this.round}`) : `The ${this.foe.name} still stands`;
    this.hooks.banner('Defeated', sub, '#ff5a4a', 4.2);
    const b = this.boss, left = b ? Math.ceil((b.hp / b.maxHp) * 100) : 0, long = this.mode === 'siege' || this.mode === 'haunt';
    // a siege has no end but this one, so how far you got is graded
    this.sum(false, long ? `Wave ${this.wave}` : 'Defeated', why || (long ? 'They came to the end of you' : b ? `${this.mode === 'story' ? 'It' : b.kind === 'rival' ? 'The Rival' : (this.mode === 'duel' ? this.rival : this.foe).name} had ${left}% left` : 'Your strength ran out'), long ? Math.min(100, this.wave * (this.mode === 'haunt' ? 8 : 7) * (0.8 + 0.2 * this.level.score)) : null,
      { close: b && left <= 25 ? 'So close' : '' });
  }

  private killed(e: Enemy) {
    if (this.torn && e.kind === 'warden') { this.toSpawn.length = 0; this.stage.after(0.9, () => { for (const o of [...this.horde.list]) o.damage(1e6, 'impact'); }); }
    if (this.thief && e.kind === 'drake') {
      // nobody wants to be on the table without it
      this.toSpawn.length = 0;
      this.stage.after(0.7, () => { for (const o of [...this.horde.list]) o.damage(1e6, 'impact'); });
    }
    if (!this.playing || this.state === 'over') return;
    if (this.mode === 'trial') { this.trials.hit(e); return; }
    if (this.mode === 'table') this.posts.reward(e.kind, e.root);
    // defending the town, only the town counts
    if (!this.raid) this.score += Math.round(e.points * this.level.score);
    const boons = this.stage.boons, burst = boons.n('burst');
    if (boons.n('thirst')) this.hp = Math.min(this.maxHp, this.hp + 6 * boons.n('thirst'));
    if (burst) { const at = e.pos.clone(); this.stage.after(0.14, () => this.stage.blast(at, { radius: this.mode === 'haunt' ? 1.5 : 5.5, strength: this.mode === 'haunt' ? 3 : 9, damage: 35 * burst, breakRadius: this.mode === 'haunt' ? 0.4 : 1, maxBreak: 5, fx: this.mode === 'haunt' ? 0.5 : 1.4, color: new THREE.Color('#ff8a4a') })); }
    const known = e === this.boss ? (NAMED[e.kind] ?? '') : '';
    this.stage.tally.felled(e.pos, known || null, e.height);
    if (known && !(e.kind === 'rival' && this.round < 3)) this.feat(e.kind);
    if (e === this.boss) { const at = e.pos.clone(); this.hooks.tell(e.kind, e.kind === 'rival' && this.mode === 'duel' && this.round < 3 ? 'round' : 'lost', { after: 0.5, from: () => at }); this.boss = null; }
    this.hooks.fell(e.kind);
  }

  /** Somewhere around the player for an enemy to appear: inside the valley, on dry land, and not in the middle of a house if that can be helped. */
  private spawnPoint(rMin: number, rMax: number): [number, number] {
    const f = this.stage.feet;
    let fallback: [number, number] = [-f.x * 0.5, -f.z * 0.5];
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2, r = rMin + Math.random() * (rMax - rMin);
      const x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
      if (Math.hypot(x, z) > PLAY_RADIUS || !this.stage.terrain.open(x, z)) continue;
      if (this.stage.physics.around(x, z, 2.2).length === 0) return [x, z];
      fallback = [x, z];
    }
    return fallback;
  }

  /** A place to appear that the player is looking at, with nothing in the way. */
  private inView(rMin: number, rMax: number): [number, number] {
    const { head, look, feet, physics } = this.stage, fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(look), to = new THREE.Vector3();
    let best: [number, number] | null = null, most = 0.2;
    for (let i = 0; i < 40; i++) {
      const [x, z] = this.spawnPoint(rMin, rMax);
      to.set(x, this.stage.ground(x, z) + 1.6, z).sub(head);
      const d = to.length(), k = to.divideScalar(d).dot(fwd);
      if (k > most && Math.hypot(x - feet.x, z - feet.z) >= rMin - 1 && !physics.raycast(head, to, d) && !physics.raycast(head, to.clone().multiplyScalar(d).add(new THREE.Vector3(0, -1.1, 0)).normalize(), d)) { most = k; best = [x, z]; }
    }
    return best ?? this.spawnPoint(rMin, rMax);
  }

  /** Where a wave of the defence comes from: the edge of town, all from about the same side. */
  private edgePoint(): [number, number] {
    if (this.mode === 'table') {
      for (let i = 0; i < 40; i++) {
        const a = this.heading + (Math.random() - 0.5) * 1.5, r = TABLE.r - 2.5 - Math.random() * 4, x = TABLE.x + Math.cos(a) * r, z = TABLE.z + Math.sin(a) * r;
        if (this.stage.terrain.open(x, z) && !this.stage.physics.around(x, z, 2).length) return [x, z];
        if (i % 10 === 9) this.heading += 0.9; // nothing but water or rock on this side
      }
      return [TABLE.x + Math.cos(this.heading) * TABLE.r * 0.7, TABLE.z + Math.sin(this.heading) * TABLE.r * 0.7];
    }
    for (let i = 0; i < 40; i++) {
      const a = this.heading + (Math.random() - 0.5) * 1.1, r = 44 + Math.random() * 14, x = HEART.x + Math.cos(a) * r, z = HEART.z + Math.sin(a) * r;
      if (Math.hypot(x, z) < PLAY_RADIUS && this.stage.terrain.waterDepth(x, z) <= 0 && !this.stage.physics.around(x, z, 2).length) return [x, z];
    }
    return this.spawnPoint(24, 40);
  }

  /** Between rounds the village stands again and every scar on the land is gone. The player's wounds stay. */
  private mend() {
    this.horde.clear();
    this.hooks.rebuild(true);
  }

  private nextWave() {
    this.wave++;
    if (this.raid) { this.nextRaid(); return; }
    if (this.mode === 'haunt') {
      // never more than a room can hold at once
      if (this.hole) {
        const last = this.wave === RIFTS;
        for (let i = 0; i < (last ? 5 : 2 + this.wave); i++) this.toSpawn.push({ kind: 'imp', at: last ? 16 + i * 9 : 0.4 + i * 1.7 });
        if (this.wave === 3) this.toSpawn.push({ kind: 'ogre', at: 5 });
        if (last) this.toSpawn.push({ kind: 'warden', at: 0.6 });
        this.hooks.banner(last ? 'The Warden' : `Wave ${this.wave} of ${RIFTS}`, last ? 'It wants to know who opened this. Hit it when it looks in' : this.wave === 1 ? 'They are climbing out of it' : this.wave === 3 ? 'One of them hardly fits' : '', '#a88aff', 2.6);
        this.stage.fx.sfx.warn();
        this.clock = 0;
        return;
      }
      const n = Math.min(10, 2 + this.wave), ogre = this.wave % 4 === 0;
      for (let i = 0; i < n; i++) this.toSpawn.push({ kind: 'imp', at: i < 4 ? i * 0.8 : i * 2.6 });
      if (ogre) this.toSpawn.push({ kind: 'ogre', at: 4 });
      this.hooks.banner(`Wave ${this.wave}`, ogre ? 'Something is coming through the wall' : '', '#7affd0', 2.2);
      this.stage.fx.sfx.warn();
      this.clock = 0;
      return;
    }
    const s = squad(this.wave);
    let at = 0;
    for (const kind of s.list) { this.toSpawn.push({ kind, at }); at += 0.7; }
    if (this.wave % 3 === 0) this.toSpawn.push({ kind: 'brute', at: at + 0.5 });
    if (this.wave % 5 === 0) this.toSpawn.push({ kind: this.wave % 10 === 0 ? (land.now.id === 'emberfall' ? ['serpent', 'dragon', 'cinder'] as const : ['dragon', 'cinder', 'dragon'] as const)[Math.floor(Math.random() * 3)] : 'colossus', at: at + 2 });
    this.hooks.banner(`Wave ${this.wave}`, this.wave % 5 === 0 ? 'The ground is shaking' : s.word || (this.wave % 3 === 0 ? 'Something bigger is with them' : ''), '#ffb040', 2.4);
    if (this.wave === 5 || this.wave === 10) this.hooks.tell('narrator', `wave${this.wave}`, { after: 1.2 });
    this.stage.fx.sfx.warn();
    this.clock = 0;
  }

  private nextRaid() {
    if (this.mode === 'table') { this.nextTable(); return; }
    const w = this.wave, last = w === NIGHTS;
    // sides with open ground, not the river
    const side = [['north', -1.3], ['east', 0.15], ['south', 1.35]] as const, [name, a] = side[Math.floor(Math.random() * side.length)];
    this.heading = a;
    let at = 0;
    // the same squads, with more golems along to tear the place down
    for (const kind of [...squad(w).list, 'golem', 'golem'] as const) { this.toSpawn.push({ kind, at }); at += 1.1; }
    for (let i = 0; i < Math.floor(w / 3); i++) this.toSpawn.push({ kind: 'brute', at: at += 1.5 });
    if (last) this.toSpawn.push({ kind: 'colossus', at: at + 3 });
    this.hooks.banner(`Wave ${w} of ${NIGHTS}`, last ? `The last of them, and the worst, from the ${name}` : `They are coming from the ${name}`, '#7ae0c0', 2.8);
    if (last) this.hooks.tell('narrator', 'lastwave', { after: 1.2 });
    this.stage.fx.sfx.warn();
    this.clock = 0;
  }

  /** The bell was rung: no more waiting, and something for whoever is so sure of themselves. */
  hurry() {
    if (this.mode !== 'table' || this.state !== 'pause' || this.timer < 1) return;
    if (this.wave) this.posts.gold += Math.floor(this.timer);
    this.timer = 0.6;
  }

  /** On the table they come from every side at once, and in crowds: your hands are big. */
  private nextTable() {
    const w = this.wave, last = w === this.nights, n = 5 + w * 3;
    this.heading = Math.random() * 6.283;
    if (this.thief) {
      // it comes alone, and then its hangers-on turn up for the scraps
      this.toSpawn.push({ kind: 'drake', at: 0.2 });
      for (let i = 0; i < 9; i++) this.toSpawn.push({ kind: i % 4 === 3 ? 'guard' : 'golem', at: 22 + i * 6 });
      this.stage.after(6.4, () => { if (this.thief && this.state === 'fight') this.hooks.banner('The Magpie Drake', 'It has come to see what you have', '#7af0e0', 3); });
      this.stage.fx.sfx.warn();
      this.clock = 0;
      return;
    }
    for (let i = 0; i < n; i++) {
      // a new side every few of them
      const kind = w > 2 && i % 5 === 3 ? 'guard' : w > 3 && i % 6 === 5 ? 'burrower' : 'golem';
      this.toSpawn.push({ kind, at: 0.5 + i * (1.5 - w * 0.12) });
    }
    for (let i = 0; i < Math.floor(w / 2); i++) this.toSpawn.push({ kind: 'brute', at: 4 + i * 5 });
    if (last) this.toSpawn.push({ kind: 'drake', at: 12 });
    this.hooks.banner(`Wave ${w} of ${this.nights}`, w === 1 ? 'Pinch one of them and throw it off the edge' : w === 2 ? 'Slam your palm down, or sweep them aside' : w === 3 ? 'Set a tower on another of its kind: it grows stronger' : last ? 'The last of them, and something with wings' : '', '#ffd98a', 3);
    if (last) this.hooks.tell('narrator', 'lastwave', { after: 1.2 });
    this.stage.fx.sfx.warn();
    this.clock = 0;
  }

  /** What has been said in this battle, that is only worth saying once. */
  private said = new Set<string>();
  private taunt = 0;
  private once(key: string, polite = 2) { if (this.said.has(key)) return; this.said.add(key); this.hooks.tell('narrator', key, { polite }); }
  /** Whoever you are fighting talks while they do it. */
  private chatter(dt: number) {
    if (this.hp < 30) this.once('dire');
    if (this.raid && this.townHp < 350) this.once('townlow');
    const e = this.boss;
    if (!e || this.staged || (this.taunt -= dt) > 0) return;
    this.taunt = 17 + Math.random() * 10;
    this.hooks.tell(e.kind, 'taunt', { polite: 6, from: () => e.pos });
  }

  private nextRound() {
    this.round++;
    if (this.master) { this.boss = this.horde.spawn(this.rival.id as MasterKind, ...this.rival.at); this.hooks.entrance(this.boss); return; }
    const [x, z] = this.round === 1 ? this.inView(14, 21) : this.spawnPoint(14, 22);
    this.boss = this.horde.spawn('rival', x, z, (280 + 90 * this.round) * (this.nightmare ? 1.6 : 1), 0.85 + this.round * 0.15);
    if (this.round === 1) { this.hooks.entrance(this.boss); return; }
    this.hooks.banner(`Round ${this.round}`, this.round === 3 ? 'The Rival is done holding back' : '', '#c060ff', 2);
    this.stage.fx.sfx.warn();
  }

  update(dt: number, realDt: number) {
    this.pain = Math.max(0, this.pain - realDt * 1.6);
    const heal = this.works.update(dt);
    if (!this.playing) return;
    if (heal && this.state === 'fight') this.hp = Math.min(this.maxHp, this.hp + heal * dt);
    this.sinceHurt += dt;
    // wounds close slowly, and only in the thick of a fight: nothing comes back between rounds
    if (this.state === 'fight' && !this.nightmare && this.sinceHurt > 6 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + 2.5 * dt);

    if (this.state === 'over') {
      this.timer -= realDt;
      if (this.timer <= 0) this.finish();
      return;
    }
    if (this.state === 'pause') {
      if (this.mode === 'table' && !this.wave && !this.hooks.ready()) return;
      this.timer -= dt;
      if (this.mode === 'table') this.posts.wait = this.timer;
      if (this.mode === 'trial') this.trials.countdown(this.timer, (n) => this.hooks.banner(n, '', '#ffe07a', 0.9));
      if (this.timer > 0) return;
      if (this.mode === 'trial') { this.state = 'fight'; this.trials.begin(); this.hooks.banner('Go', '', '#9fe39a', 0.8); return; }
      if (this.mode === 'story') {
        if (!this.onward) { this.state = 'fight'; this.story.begin(); this.boss = this.story.boss; if (this.boss) this.hooks.entrance(this.boss); return; }
        if (!this.chosen) { this.state = 'choose'; this.stage.boons.offer(this.mode, this.nightmare, false, `Next: ${MISSIONS[this.story.index + 1].name}`); return; }
        this.story.index++;
        this.horde.clear();
        this.stage.clearTimers();
        this.hooks.rebuild();
        this.openMission();
        return;
      }
      if (this.waves && this.wave > 0 && !this.chosen) { this.state = 'choose'; this.stage.boons.offer(this.mode, this.nightmare, this.raid && this.folk.town < 0.97, `Health ${Math.ceil(this.hp)} of ${this.maxHp}${this.raid ? `   ·   Town ${this.townHp} of ${TOWN_HP}` : ''}`); return; }
      this.chosen = false;
      this.state = 'fight';
      this.posts.wait = -1;
      if (this.wave + this.round > 0 && !this.raid) this.mend();
      if (this.waves) this.nextWave();
      else if (this.mode === 'duel') this.nextRound();
      else if (this.mode === 'crypt') { /* whoever is down there wakes up when a fire is lit */ }
      else {
        this.boss = this.horde.spawn(this.foe.id, ...this.foe.at, this.foe.hp);
        this.hooks.entrance(this.boss);
        this.addTimer = 22;
      }
      return;
    }

    if (this.state === 'choose') return; // until a card is taken
    if (!this.staged) { if (!this.stage.tally.on) { this.stage.tally.begin(); this.former = this.best[this.scoreKey()] ?? 0; } this.stage.tally.update(dt); }

    if (this.staged) return;
    this.clock += dt;
    this.chatter(dt);
    if (this.mode === 'story') {
      const end = this.story.update(dt);
      if (end?.won) this.missionWon(); else if (end) this.lose(end.why);
      return;
    }
    if (this.mode === 'crypt') return;
    if (this.mode === 'trial') {
      const r = this.trials.update(dt);
      if (!r) return;
      this.trials.stop();
      this.state = 'over';
      this.timer = 5;
      this.hooks.sting(r.medal < 3 ? 'won' : 'lost');
      if (r.medal === 0) this.hooks.tell('narrator', 'medal', { after: 1.6 });
      this.sum(r.medal < 3, r.medal < 3 ? `${MEDALS[r.medal].name} medal` : r.value ? 'So close' : 'Out of time', r.value ? r.text : 'Take the rings in order. The arrow points to the next', null, { name: this.trials.trial.name, medal: r.medal < 3 ? MEDALS[r.medal] : null });
      this.hooks.banner(r.medal < 3 ? `${MEDALS[r.medal].name} medal` : r.value ? 'So close' : 'Out of time', r.value ? r.text : 'Take the rings in order. The arrow points to the next', MEDALS[r.medal]?.color ?? '#bfe8ff', 4.8);
      return;
    }
    // enemies queued for this wave appear one after another
    for (let i = this.toSpawn.length - 1; i >= 0; i--) {
      const s = this.toSpawn[i];
      if (s.at > this.clock) continue;
      this.toSpawn.splice(i, 1);
      if (this.mode === 'table' && Math.random() < 0.3) this.heading = Math.random() * 6.283;
      if (s.kind === 'warden') { const f = this.stage.feet; this.boss = this.horde.spawn('warden', f.x, f.z); continue; }
      if (s.kind === 'imp' || s.kind === 'ogre') {
        const p = this.horde.den?.door ? null : s.kind === 'ogre' ? this.horde.den?.breach() : this.horde.den?.spot(1.6);
        const e = this.horde.spawn(s.kind, p?.x ?? this.stage.feet.x, p?.z ?? this.stage.feet.z - 2);
        if (s.kind === 'ogre') this.boss = e;
        continue;
      }
      const big = BOSSES.some((b) => b.id === s.kind);
      const [x, z] = this.raid ? this.edgePoint() : big ? this.spawnPoint(38, 48) : this.spawnPoint(18, 34);
      const e = this.horde.spawn(s.kind, x, z, big ? 1800 : s.kind === 'drake' && !this.thief ? 1700 : undefined);
      if (s.kind === 'drake') { e.arrive(); this.boss = e; }
      if (big) { this.boss = e; this.hooks.entrance(e, true); }
    }

    if (this.raid) {
      // a thread of light over each of them, so they can be found among the roofs
      for (const e of this.horde.list) {
        const d = e.root.distanceTo(this.stage.feet);
        if (d < 16) continue;
        const y = e.root.y + e.height + 2;
        this.stage.fx.segs.line(e.root.clone().setY(y), e.root.clone().setY(y + (this.mode === 'table' ? 5 : 16)), 0.03 + d * 0.0012, BEACON);
      }
      if (this.folk.left === 0) { this.lose('Nobody is left'); return; }
      if (this.townHp <= 0) { this.lose('The town is lost'); return; }
      if (this.toSpawn.length === 0 && this.horde.alive === 0) {
        // what is left of the town is what the wave was worth
        const earned = this.townHp;
        this.score += earned;
        if (this.mode === 'defend') { this.works.earn(earned * this.level.score); this.paid += Math.round(earned * this.level.score); this.works.muster(); } else this.chosen = true;
        this.folk.calm();
        const kept = `${this.folk.left} of ${this.folk.count} people safe`;
        if (this.wave >= this.nights) { this.win(this.thief ? 'The drake is beaten' : 'The village stands', kept, 0); return; }
        this.record();
        this.state = 'pause';
        this.timer = 2.6;
        if (this.mode === 'table') { const pay = 35 + Math.round(earned / 20); this.timer = 18; this.posts.gold += pay; this.posts.mend(); this.hooks.banner(`Wave ${this.wave} beaten: ${pay} gold`, `${kept}. Ring the bell when you are ready`, '#ffd98a', 3.4); }
        else this.hooks.banner(`Town health ${earned}: +${earned} points`, `Wave ${this.wave} beaten. ${kept}`, '#ffd98a', 2.6);
        this.stage.fx.sfx.fanfare(true);
      }
    } else if (this.mode === 'siege' || this.mode === 'haunt') {
      if (this.toSpawn.length === 0 && this.horde.alive === 0) {
        this.score += Math.round(this.wave * 50 * this.level.score);
        if (this.torn && this.wave >= RIFTS) { this.win('The rift is closed', 'The wall is only a wall', 1500 + Math.ceil(this.hp) * 10); return; }
        this.record();
        this.state = 'pause';
        this.timer = 2.2;
        this.hooks.banner(`Wave ${this.wave} cleared`, `${this.score} points. Choose what you take with you`, '#9fe39a', 2);
        this.stage.fx.sfx.fanfare(true);
      }
    } else if (this.mode === 'duel') {
      if (!this.boss) {
        // any golems the rival summoned crumble with it
        for (const e of [...this.horde.list]) e.die();
        if (this.master) this.win('Victory', this.rival.end, 2500 + Math.ceil(this.hp) * 15);
        else if (this.round >= 3) this.win('Victory', 'The Rival yields', 3000 + Math.ceil(this.hp) * 10);
        else { this.state = 'pause'; this.timer = 3; this.hooks.banner(`Round ${this.round} is yours`, 'The village rebuilds. Your wounds stay', '#9fe39a', 2.4); this.stage.fx.sfx.fanfare(true); }
      }
    } else if (this.mode === 'colossus') {
      if (!this.boss) {
        for (const e of [...this.horde.list]) e.die();
        this.win(this.foe.end, `In ${Math.floor(this.clock / 60)}:${String(Math.floor(this.clock % 60)).padStart(2, '0')}`, Math.max(500, 6000 - Math.floor(this.clock) * 12));
      } else {
        this.addTimer -= dt;
        if (this.addTimer <= 0 && this.horde.alive < 4 && this.foe.id === 'colossus') {
          this.addTimer = 20;
          for (let i = 0; i < 2; i++) { const [x, z] = this.spawnPoint(16, 30); this.horde.spawn('golem', x, z); }
        }
      }
    }
  }

  /** The player has come all the way through the halls under the chapel. */
  through() {
    if (this.mode !== 'crypt' || this.state === 'over') return;
    const took = clockOf(this.clock);
    this.win('Through the dark', `In ${took}`, 1500 + Math.ceil(this.hp) * 15 + Math.max(0, 3000 - Math.floor(this.clock) * 8));
    this.timer = 3.5;
  }

  private win(title: string, sub: string, bonus: number) {
    this.score += Math.round(bonus * this.level.score);
    const best = this.record();
    this.state = 'over';
    this.timer = 5.5;
    this.stage.slowMo(0.5, 1);
    this.hooks.sting('won');
    if (this.raid) this.hooks.tell('narrator', this.folk.left === this.folk.count ? 'nobodylost' : 'won', { after: 2.2 });
    this.hooks.banner(title, `${sub}. ${this.score} points${best ? ', a new best' : ''}`, '#ffe07a', 5);
    const points = this.mode === 'colossus' ? this.duelled(150) : this.mode === 'crypt' ? this.duelled(260) : this.mode === 'duel' ? this.duelled(this.master ? 130 : 200)
      : 55 * (this.townHp / TOWN_HP) + 45 * (this.folk.left / Math.max(1, this.folk.count)) + 5 * (this.difficulty[this.mode] - 1);
    this.sum(true, title, sub, points);
  }
}
