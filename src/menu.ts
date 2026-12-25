import type { Slot, Wardrobe } from './unlocks';
import type * as THREE from 'three';
import type { Aim } from './spells';
import { WIZARD, ELEMENTS, type Group } from './abilities';
import { MODES, DIFFICULTY, type Mode } from './game';
import { AREAS, MISSIONS } from './story';
import { MEDALS, TRIALS } from './trials';
import { SKIES } from './weather';
import { REALMS } from './realms';
import { Wheel, icon } from './wheel';
import { DOTS, Glass, TITLE, lines, rule, star, word, type Ink, type Pane } from './glass';
import { GRADES, clockOf, type Report } from './tally';
import { MOVES, FIGHT, CONTROLS, SIGNS } from './help';
import { RUNES, drawRune } from './runes';

/**
 * The game menu. Three panes of glass stand around the player: pages on the
 * left, the page itself in front, and on the right everything about whatever
 * is chosen, with the button that starts it. This file decides what is on each
 * page and what each button does; how it looks and moves is in glass.ts.
 */
export type MenuChoice = Mode | 'elements' | 'build' | 'stead';
export type Page = 'play' | 'world' | 'powers' | 'town' | 'wardrobe' | 'progress' | 'guide' | 'settings' | 'results';
export interface MenuActions {
  start(choice: MenuChoice): void;
  /** Which boss, which rival, which mission, which trial. */
  pick(row: MenuChoice, index: number): void;
  difficulty(mode: Mode, level: number): void;
  /** The powers used in battles. */
  powers(which: 'spells' | 'elements'): void;
  /** Take a power in hand. */
  hold(set: 'spells' | 'elements', group: number, item: number): void;
  map(id: string): void;
  sky(index: number): void;
  /** Pay for the next level of something in town. */
  build(id: string): boolean;
  /** Put something on. False if it is not theirs yet. */
  wear(slot: Slot, id: string): boolean;
  /** What is new in the wardrobe has been looked at. */
  seen(): void;
  dragon(): void;
  rebuild(): void;
  music(level: number): void;
  voice(level: number): void;
  sound(level: number): void;
  turn(snap: boolean): void;
  buzz(on: boolean): void;
  close(): void;
  /** Home, to the tower. */
  tower(): void;
  /** Into the real room, or out of it into the valley. */
  cross(real: boolean): void;
  /** A lesson in drawing spells. */
  lesson(): void;
  /** Out of the village on the table, back to full size. */
  grow(): void;
  /** Which map goes on the table. */
  table(id: string): void;
  /** What comes for it. */
  guest(n: number): void;
  /** How they get into the house. */
  hole(n: number): void;
  /** What the menu sounds and feels like. */
  feel(what: 'grade' | 'over' | 'press' | 'page' | 'open' | 'close' | 'start' | 'no'): void;
}
export interface Foe { id: string; name: string; blurb: string; color: string }
/** What the menu shows that the game decides. */
export interface MenuState {
  /** The real room is all round (and not the valley). */
  room: boolean;
  /** This headset can show the real room. */
  mixed: boolean;
  /** As small as the people of the village on the table. */
  small: boolean;
  fighting: boolean;
  best: Record<string, number>;
  difficulty: Record<string, number>;
  powers: 'spells' | 'elements';
  foes: Foe[]; foe: number;
  rivals: Foe[]; rival: number;
  mission: number; open: number; stars: number[];
  trial: number; medals: number[]; trialNotes: string[];
  works: { coins: number; rows: { id: string; name: string; color: string; level: number; max: number; note: string; cost: number }[] };
  wear: Wardrobe['list'];
  map: string; sky: number; tamed: boolean; table: string; guest: number; hole: number;
  /** Which map a mode would be played on. */
  where: (mode: Mode, index?: number) => string;
  music: number; sound: number; /** Null when there is nothing to hear. */ voice: number | null; snap: boolean; buzz: boolean;
}

const COLORS: Record<string, string> = { story: '#ffd98a', free: '#9fe39a', siege: '#ffb040', defend: '#7ae0c0', duel: '#d08aff', colossus: '#ff7a5a', trial: '#8fe0ff', elements: '#6fd0ff', haunt: '#7affd0', table: '#ffd98a', build: '#ffc8e0', stead: '#ffd98a', crypt: '#ffa060' };
const EXTRA: Record<string, { name: string; blurb: string }> = {
  elements: { name: 'The Elements', blurb: 'Bend fire, water, earth and air. The village is yours, and nothing fights back.' },
  haunt: { name: 'Golems in the House', blurb: 'They dig up through your floor and hide behind your furniture.' },
  table: { name: 'Tabletop', blurb: 'A whole map, alive and tiny, on your real table. Lift towers into place, take off roofs, then step down into its streets.' },
  stead: { name: 'Grow a Town', blurb: 'One cottage in an empty valley. Farm, mill and bake, and people move in. Shrink down to walk its streets and talk to them. The town keeps working while you are away.' },
  build: { name: 'Build a Village', blurb: 'A box of houses, towers, walls and trees. Set them out on your table, walk the streets, then ring the bell and defend it.' },
};
const LONG: Partial<Record<string, string>> = {
  free: 'The village is yours, with every spell. Nothing fights back, and everything can be broken.',
  siege: 'Waves of stone golems, each harder than the last. Between waves you choose a boon. How long can you last?',
  crypt: 'Halls that nobody has lit for a hundred years. Set fire to the bowls to open the doors, fight whoever wakes, cross the broken bridge, and find out what sleeps at the end.',
  defend: 'Eight waves come for the town. What still stands at the end is your score, and pays for walls, towers and guards.',
};
const nameOf = (id: string) => EXTRA[id]?.name ?? MODES.find((m) => m.id === id)?.name ?? id;
/** The tiles of the front page, in the order they are read. The first is twice as wide. */
const HOME: MenuChoice[] = ['stead', 'build', 'table', 'haunt'];
const TILES: MenuChoice[] = ['story', 'colossus', 'duel', 'siege', 'defend', 'trial', 'crypt', 'elements', 'free'];
/** Battles, in which the powers and the difficulty can be chosen. */
const HARD: MenuChoice[] = ['story', 'colossus', 'duel', 'siege', 'defend', 'crypt', 'haunt', 'table'];
const ARMED: MenuChoice[] = ['story', 'colossus', 'duel', 'siege', 'defend', 'crypt', 'haunt'];

const PAGES: { id: Page; name: string; note: string }[] = [
  { id: 'play', name: 'Play', note: 'Choose a battle, or just wander' },
  { id: 'world', name: 'World', note: 'Where you are, and what the sky is doing' },
  { id: 'powers', name: 'Powers', note: 'Everything your hands can do' },
  { id: 'town', name: 'Town', note: 'Spend what you earn on walls, towers and guards' },
  { id: 'wardrobe', name: 'Wardrobe', note: 'Outfits, gauntlets and colors you have earned' },
  { id: 'progress', name: 'Progress', note: 'Stars, medals and best scores' },
  { id: 'guide', name: 'Guide', note: 'How to play' },
  { id: 'settings', name: 'Settings', note: 'Make it yours' },
];
const RANKS: [number, string][] = [[0, 'Newcomer'], [4, 'Apprentice'], [10, 'Adept'], [18, 'Battlemage'], [28, 'Warden'], [40, 'Master'], [54, 'Archmage'], [70, 'Legend of Emberfall']];

// where things stand, in metres
const TOP = 0.58, BOT = -0.58;
const LX = -1.19, LW = 0.34, CX = -0.22, CW = 1.52, RX = 0.97, RW = 0.78;
/** Seconds before the grade comes down. */
const STAMP = 1.1;
const IN = 0.7, CL = CX - 0.72, RL = RX - IN / 2;
const GLASS: [string, number] = ['#0b1226', 0.9], TILE: [string, number] = ['#1a2544', 0.94], GOLD: [string, number] = ['#e8a93c', 1], CHIP: [string, number] = ['#1b2747', 0.95];
const PALE = '#aab4cf', AMBER = '#ffcf7a';
const num = (n: number) => Math.round(n).toLocaleString('en-US');

export class Menu {
  page: Page = 'play';
  usingHands = false;
  state: MenuState = {
    room: false, mixed: false, small: false, fighting: false, best: {}, difficulty: {}, powers: 'spells', foes: [], foe: 0, rivals: [], rival: 0, mission: 0, open: 0, stars: [], trial: 0, medals: [], trialNotes: [],
    works: { coins: 0, rows: [] }, wear: [], map: 'emberfall', table: 'emberfall', guest: 0, hole: 0, sky: 0, tamed: false, where: () => 'emberfall', music: 2, sound: 2, voice: null, snap: false, buzz: true,
  };
  readonly glass: Glass;
  private mode: MenuChoice = 'story';
  /** Which games the front page shows: the valley's, or the ones for the real room. */
  private home = false;
  private lastGame: Record<'home' | 'valley', MenuChoice> = { home: 'table', valley: 'story' };
  private place = 'emberfall';
  private set = 0;
  private power = 0;
  /** What was last picked up in the wardrobe. */
  private dress: { slot: Slot; id: string } | null = null;
  private topic: 'help' | 'signs' | 'moves' | 'fight' | 'runes' = 'help';
  private list: Pane[] = [];

  constructor(scene: THREE.Scene, camera: THREE.Camera, private actions: MenuActions) {
    this.glass = new Glass(scene, camera);
    this.glass.onHover = () => actions.feel('over');
    try { const m = localStorage.getItem('staffcraft.mode'); if (m && TILES.includes(m as MenuChoice)) this.mode = m as MenuChoice; } catch { /* the story, then */ }
    void Promise.all([document.fonts.load(`400 40px ${TITLE}`), ...[400, 500, 600].map((w) => document.fonts.load(`${w} 24px Barlow`))]).then(() => this.glass.redo());
  }

  get open() { return this.glass.open; }
  get hover() { return this.glass.hover; }
  set hover(id: string) { this.glass.hover = id; }

  setState(state: MenuState) {
    if (state.room !== this.state.room) this.turnTo(state.room);
    // in the middle of a fight, choosing the next one must not change the one that is on
    if (this.open && state.fighting) { const { mission, foe, rival, trial } = this.state; state = { ...state, mission, foe, rival, trial }; }
    this.state = state;
    if (this.open) this.lay(false);
  }

  show(page: Page, big: number) {
    const s = this.state;
    if (s.room && (page === 'world' || page === 'town' || page === 'progress')) page = 'play';
    this.page = page;
    this.place = s.map;
    this.set = s.powers === 'elements' ? 1 : 0;
    this.power = 0;
    this.lay(true);
    if (!this.open) this.actions.feel('open');
    this.glass.raise(big);
  }
  hide() { if (this.open && this.page === 'wardrobe') this.actions.seen(); if (this.open) this.actions.feel('close'); this.glass.lower(); }
  point(aim: Aim | null, beam: boolean) { if (this.open) this.glass.point(aim, beam); }
  update(dt: number) {
    this.glass.update(dt);
    // the grade comes last, on its own
    if (this.open && this.page === 'results' && this.age < STAMP && (this.age += dt) >= STAMP) { this.lay(true); this.actions.feel('grade'); }
  }

  private report: Report | null = null;
  private age = 0;
  /** The battle is over: how it went, with pictures. */
  results(r: Report, big: number, album: ReadonlyMap<string, { texture: THREE.Texture }>) {
    this.report = r;
    this.age = 0;
    this.page = 'results';
    for (const [name, t] of album) this.glass.give(name, t.texture);
    this.lay(true);
    this.glass.raise(big);
  }
  /** The pictures of the front page are sent for while the player is still looking around. */
  warm() { this.glass.fetch(this.state.room ? HOME : TILES.map((t) => this.artOf(t))); }

  // ------------------------------------------------------------------ pressing

  click(): boolean {
    const id = this.hover;
    if (!this.open || !id) return false;
    const [what, arg = ''] = id.split(':'), n = Number(arg), a = this.actions;
    let feel: Parameters<MenuActions['feel']>[0] = 'press';
    this.glass.pressed(id);
    switch (what) {
      case 'tab': case 'goto': feel = 'page'; if (this.page === 'wardrobe') a.seen(); this.page = arg as Page; this.lay(true); break;
      case 'close': case 'resume': a.close(); return true;
      case 'tower': a.feel('start'); a.tower(); return true;
      case 'side': feel = 'page'; this.turnTo(n === 1); this.lay(false); break;
      case 'cross': a.feel('start'); a.cross(n === 1); return true;
      case 'lesson': a.feel('start'); a.lesson(); return true;
      case 'grow': a.feel('start'); a.grow(); return true;
      case 'mode': this.mode = arg as MenuChoice; try { localStorage.setItem('staffcraft.mode', arg); } catch { /* private browsing */ } this.lay(false); break;
      case 'go': a.feel('start'); if (!arg) this.settle(); a.start((arg || this.mode) as MenuChoice); return true;
      case 'mission': this.state.mission = n; this.choice(); break;
      case 'boss': this.state.foe = n; this.choice(); break;
      case 'rival': this.state.rival = n; this.choice(); break;
      case 'trial': this.state.trial = n; this.choice(); break;
      case 'board': a.table(REALMS[n].id); break;
      case 'guest': a.guest(n); break;
      case 'hole': a.hole(n); break;
      case 'diff': a.difficulty(this.mode as Mode, n); break;
      case 'arms': a.powers(arg as 'spells' | 'elements'); break;
      case 'place': this.place = arg; this.lay(false); break;
      case 'travel': a.feel('start'); a.map(this.place); return true;
      case 'sky': a.sky(n); break;
      case 'build': feel = a.build(arg) ? 'start' : 'no'; break;
      case 'wear': { const [slot, k] = arg.split('.'); this.dress = { slot: slot as Slot, id: k }; feel = a.wear(slot as Slot, k) ? 'start' : this.state.wear.find((s) => s.id === slot)?.items.find((x) => x.id === k)?.have ? 'press' : 'no'; this.lay(false); break; }
      case 'dragon': a.dragon(); break;
      case 'rebuild': a.rebuild(); break;
      case 'set': this.set = n; this.power = 0; this.lay(false); break;
      case 'power': this.power = n; this.lay(false); break;
      case 'hold': a.hold(this.set ? 'elements' : 'spells', Math.max(0, this.set - 1), this.power); break;
      case 'topic': this.topic = arg as 'help'; this.lay(false); break;
      case 'music': a.music(n); break;
      case 'voice': a.voice(n); break;
      case 'sound': a.sound(n); break;
      case 'turn': a.turn(n === 1); break;
      case 'buzz': a.buzz(n === 1); break;
    }
    a.feel(feel);
    return true;
  }

  private turnTo(home: boolean) {
    if (home === this.home) return;
    this.lastGame[this.home ? 'home' : 'valley'] = this.mode;
    this.home = home;
    this.mode = this.lastGame[home ? 'home' : 'valley'];
  }
  private choice() { if (this.state.fighting) this.lay(false); else this.settle(); }
  /** Tells the game which boss, rival, mission or trial it is to be. */
  private settle() {
    const s = this.state, at: Partial<Record<MenuChoice, number>> = { story: s.mission, colossus: s.foe, duel: s.rival, trial: s.trial };
    if (at[this.mode] !== undefined) this.actions.pick(this.mode, at[this.mode]!);
  }

  // ------------------------------------------------------------------ building blocks

  private lay(fresh: boolean) {
    this.list = [];
    if (this.page !== 'results') this.frame();
    if (this.page === 'results') this.resultsPage(); else this[this.page]();
    this.glass.lay(this.list, fresh);
  }
  private add(p: Pane) { this.list.push(p); }

  /** Words that are read, not pressed. `x`, `top`: the corner. */
  private text(id: string, x: number, top: number, w: number, h: number, key: string, paint: Pane['paint']) { this.add({ id, u: x + w / 2, v: top - h / 2, w, h, key, paint, lift: 0.012 }); }

  /** A row of choices of which one is taken. */
  private choose(id: string, x: number, top: number, w: number, h: number, items: { name: string; color?: string; on: boolean; off?: boolean }[], size = 23) {
    const gap = 0.01, each = (w - gap * (items.length - 1)) / items.length;
    items.forEach((it, i) => this.add({
      id: `${id}:${i}`, u: x + each / 2 + i * (each + gap), v: top - h / 2, w: each, h, tap: true, on: it.on, off: it.off, fill: it.on ? ['#3a3a4c', 0.98] : CHIP, accent: it.color ?? AMBER, lift: 0.025, key: `${it.name}${it.on}`,
      paint: (g, pw, ph) => word(g, it.name, pw / 2, ph / 2 + size * 0.35, { size, weight: it.on ? 600 : 500, color: it.on ? it.color ?? AMBER : '#cfd6e8', align: 'center', max: pw - 12 }),
    }));
  }
  /** A small heading over a group of choices. */
  private head(id: string, x: number, top: number, s: string, right = '', w = IN) {
    this.text(`h-${id}`, x, top, w, 0.036, s + right, (g, pw) => { word(g, s, 0, 19, { size: 18, weight: 600, space: 2.5, color: '#8f9bbd', caps: true }); if (right) word(g, right, pw, 19, { size: 19, color: AMBER, align: 'right' }); });
  }
  /** The one thing to press on a page. */
  private gold(id: string, name: string, v: number, h = 0.12, off = false) {
    this.add({ id, u: RX, v: v + h / 2, w: IN, h, tap: true, off, fill: off ? CHIP : GOLD, accent: '#fff0c0', lift: 0.035, radius: 0.018, key: name + off,
      paint: (g, w, ph) => word(g, name, w / 2, ph / 2 + 13, { size: 36, font: TITLE, weight: 400, space: 4, color: off ? PALE : '#241503', align: 'center', caps: true, max: w - 40 }) });
  }
  private plain(id: string, name: string, x: number, v: number, w: number, h: number, color = '#dfe6f6', off = false) {
    this.add({ id, u: x + w / 2, v: v + h / 2, w, h, tap: true, off, fill: CHIP, accent: color, lift: 0.025, key: name + off, paint: (g, pw, ph) => word(g, name, pw / 2, ph / 2 + 8, { size: 23, weight: 600, color, align: 'center', max: pw - 16 }) });
  }
  /** The picture at the top of the right pane, with a name across its foot. */
  private hero(art: string, over: string, name: string, color: string, h: number, icons?: (g: CanvasRenderingContext2D, w: number, h: number) => void, key = '') {
    this.add({ id: 'hero', u: RX, v: TOP - 0.04 - h / 2, w: IN, h, art, shade: 0.95, fill: TILE, accent: color, lift: 0.02, key: `${over}|${name}|${key}`,
      paint: (g, w, ph) => {
        word(g, over, 22, ph - 66, { size: 19, weight: 600, space: 2.5, color, caps: true, max: w - 44 });
        word(g, name, 22, ph - 22, { size: 42, font: TITLE, weight: 400, color: '#ffffff', max: w - 44 });
        icons?.(g, w, ph);
      } });
    return TOP - 0.04 - h - 0.018;
  }

  /** The glass itself, the pages, and the way out. */
  private frame() {
    const s = this.state, pages = PAGES.filter((p) => !s.room || !['world', 'town', 'progress'].includes(p.id));
    for (const [id, u, w] of [['left', LX, LW], ['mid', CX, CW], ['right', RX, RW]] as const) this.add({ id: `pane-${id}`, u, v: 0, w, h: TOP - BOT, fill: GLASS, radius: 0.026 });
    this.text('logo', LX - 0.15, TOP - 0.03, 0.3, 0.19, '', (g, w) => {
      g.save(); g.translate(w / 2, 54); g.strokeStyle = AMBER; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 40, 0, 7); g.stroke();
      g.globalAlpha = 0.5; g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, 47, 0, 7); g.stroke(); g.globalAlpha = 1;
      g.fillStyle = g.strokeStyle = AMBER; icon(g, 'fire', 24); g.restore();
      word(g, 'Staffcraft', w / 2, 128, { size: 27, font: TITLE, weight: 400, space: 3, color: '#ffe9c4', align: 'center', caps: true, max: w });
    });
    const each = pages.length > 7 ? 0.073 : 0.096, news = s.wear.some((w) => w.items.some((x) => x.fresh));
    pages.forEach((p, i) => this.add({
      id: `tab:${p.id}`, u: LX, v: TOP - 0.225 - each / 2 - i * (each + 0.006), w: 0.3, h: each, tap: true, on: this.page === p.id, fill: this.page === p.id ? ['#2b2f4a', 0.96] : ['#141d38', 0.7], lift: this.page === p.id ? 0.04 : 0.02, key: p.id + (this.page === p.id) + (p.id === 'wardrobe' && news),
      paint: (g, _w, h) => { const c = this.page === p.id ? AMBER : '#c6cfe6'; g.save(); g.translate(38, h / 2); g.fillStyle = g.strokeStyle = c; sign(g, p.id, 15); g.restore(); word(g, p.name, 72, h / 2 + 9, { size: 26, weight: this.page === p.id ? 600 : 500, color: c }); if (p.id === 'wardrobe' && news) { g.fillStyle = AMBER; g.beginPath(); g.arc(_w - 15, 15, 6, 0, 7); g.fill(); } },
    }));
    this.plain('close', s.fighting ? 'Resume' : 'Back to the game', LX - 0.15, BOT + 0.03, 0.3, 0.085);
    // the way between the two places to play is on every page
    let low = BOT + 0.125;
    if (s.small) { this.plain('grow', 'Grow big again', LX - 0.15, low, 0.3, 0.085, AMBER); low += 0.095; }
    else if (s.room) { this.plain('cross:0', 'To the valley', LX - 0.15, low, 0.3, 0.085, AMBER); low += 0.095; }
    else if (s.mixed) { this.plain('cross:1', 'To my real room', LX - 0.15, low, 0.3, 0.085, '#7affd0'); low += 0.095; }
    if (!s.room && !s.fighting) this.plain('tower', 'Your tower', LX - 0.15, low, 0.3, 0.085);
    const p = PAGES.find((o) => o.id === this.page)!, total = s.stars.reduce((n, k) => n + (k ?? 0), 0);
    this.text('title', CL, TOP - 0.03, 1.44, 0.135, `${this.page}${s.works.coins}${total}`, (g, w) => {
      word(g, p.name, 0, 50, { size: 52, font: TITLE, weight: 400, space: 5, color: '#fff4dc', caps: true });
      word(g, this.home && p.id === 'play' ? 'Four games for your own room' : p.note, 2, 82, { size: 22, color: PALE });
      if (!s.room) {
        const coins = num(s.works.coins);
        const x = w - word(g, coins, w, 46, { size: 30, weight: 600, color: AMBER, align: 'right' }) - 20;
        g.strokeStyle = AMBER; g.lineWidth = 3; g.beginPath(); g.arc(x, 36, 10, 0, 7); g.stroke(); g.fillStyle = AMBER; g.beginPath(); g.arc(x, 36, 4, 0, 7); g.fill();
        const y = x - 44 - word(g, `${total} / ${MISSIONS.length * 3}`, x - 34, 46, { size: 30, weight: 600, color: AMBER, align: 'right' });
        star(g, y - 6, 35, 14, AMBER);
      }
      rule(g, 0, 93, w, AMBER, false);
    });
  }

  // ------------------------------------------------------------------ results

  private resultsPage() {
    const r = this.report!, color = r.color || COLORS[r.mode] || AMBER, side = 0.76, mid = 1.14, top = 0.37, bot = -0.4, tall = top - bot, LEFT = -(mid + side) / 2 - 0.022, RIGHT = -LEFT;
    const tone = r.won ? '#ffe2a0' : r.grade ? '#ffe2a0' : '#ff9a86';
    this.add({ id: 'r-band', u: 0, v: 0.49, w: 2.7, h: 0.19, key: r.title + r.sub, lift: 0.02, paint: (g, w) => {
      const wide = word(g, r.title, w / 2, 76, { size: 80, font: TITLE, weight: 400, space: 9, color: tone, align: 'center', caps: true, max: w - 500 }) / 2;
      rule(g, w / 2 - wide - 260, 48, 230, tone); rule(g, w / 2 + wide + 30, 48, 230, tone);
      word(g, `${r.name}${r.mode === 'trial' ? '' : `   ·   ${r.level}`}`, w / 2, 120, { size: 27, weight: 600, space: 2, color: '#e6ebfa', align: 'center' });
    } });
    this.add({ id: 'r-left', u: LEFT, v: (top + bot) / 2, w: side, h: tall, fill: GLASS, radius: 0.026 });
    this.add({ id: 'r-mid', u: 0, v: (top + bot) / 2, w: mid, h: tall, fill: GLASS, radius: 0.026 });
    this.add({ id: 'r-right', u: RIGHT, v: (top + bot) / 2, w: side, h: tall, fill: GLASS, radius: 0.026 });

    // --- what you will remember
    const shots = r.moments, x = -mid / 2 + 0.03, wide = mid - 0.06;
    const frameOf = (i: number, u: number, v: number, w: number, h: number) => {
      const m = shots[i];
      this.add({ id: `r-shot:${i}`, u, v, w, h, art: m.pic, shade: 0.42, fill: TILE, accent: color, on: i === 0, lift: 0.03, radius: 0.016, key: m.text + m.at, paint: (g, pw, ph) => {
        word(g, m.text, 20, ph - 20, { size: i ? 25 : 34, font: TITLE, weight: 400, color: '#ffffff', max: pw - (i ? 90 : 120) });
        word(g, clockOf(m.at), pw - 18, ph - 20, { size: i ? 20 : 24, weight: 600, color: AMBER, align: 'right' });
      } });
    };
    if (shots.length) {
      this.text('r-h', x, top - 0.022, wide, 0.036, 'm', (g) => { word(g, shots.length > 1 ? 'Your best moments' : 'Your best moment', 0, 19, { size: 18, weight: 600, space: 2.5, color: '#8f9bbd', caps: true }); });
      const t0 = top - 0.062, free = t0 - bot - 0.03, h1 = shots.length === 1 ? free : free * 0.6;
      frameOf(0, 0, t0 - h1 / 2, wide, h1);
      const h2 = free - h1 - 0.016;
      if (shots.length === 2) frameOf(1, 0, bot + 0.03 + h2 / 2, wide, h2);
      if (shots.length > 2) for (const i of [1, 2]) frameOf(i, (i === 1 ? -1 : 1) * (wide / 4 + 0.004), bot + 0.03 + h2 / 2, wide / 2 - 0.008, h2);
    } else this.add({ id: 'r-art', u: 0, v: (top + bot) / 2, w: wide, h: tall - 0.06, art: this.artOf(r.mode as MenuChoice), shade: 0.6, fill: TILE, accent: color, lift: 0.03, radius: 0.016, key: r.name });

    // --- the numbers
    const row = Math.min(0.074, (r.earned.length ? 0.47 : 0.64) / Math.max(1, r.stats.length)), nx = RIGHT - side / 2 + 0.04, nw = side - 0.08;
    this.text('r-h2', nx, top - 0.022, nw, 0.036, 's', (g) => { word(g, 'The numbers', 0, 19, { size: 18, weight: 600, space: 2.5, color: '#8f9bbd', caps: true }); });
    const stats = r.stats.slice(0, r.earned.length ? 9 : 12);
    this.text('r-stats', nx, top - 0.066, nw, row * stats.length + 0.01, stats.join('|'), (g, w) => stats.forEach(([name, value], i) => {
      const y = (i + 0.72) * row * DOTS;
      word(g, name, 0, y, { size: 25, color: '#d0d8ec', max: w - 120 });
      word(g, value, w, y, { size: 29, weight: 600, color: '#ffffff', align: 'right' });
      g.fillStyle = 'rgba(160,178,224,0.13)'; g.fillRect(0, y + 13, w, 1.5);
    }));
    if (r.earned.length) {
      const h = 0.05 + r.earned.length * 0.05;
      this.text('r-earned', nx, bot + 0.02 + h, nw, h, r.earned.map((e) => e.text).join('|'), (g, w) => {
        word(g, 'What you earned', 0, 20, { size: 18, weight: 600, space: 2.5, color: '#8f9bbd', caps: true });
        r.earned.forEach((e, i) => { const y = 58 + i * 34; g.strokeStyle = e.color; g.lineWidth = 3; g.beginPath(); g.arc(11, y - 8, 9, 0, 7); g.stroke(); g.fillStyle = e.color; g.beginPath(); g.arc(11, y - 8, 4, 0, 7); g.fill(); word(g, e.text, 32, y, { size: 24, weight: 600, color: e.color, max: w - 32 }); });
      });
    }

    // --- the grade, stamped on when the rest has been read
    const inked = this.age >= STAMP, gc = r.medal?.color ?? GRADES[r.grade ?? ''] ?? '#ff8a76';
    this.text('r-h3', LEFT - side / 2 + 0.04, top - 0.022, side - 0.08, 0.036, 'g', (g) => { word(g, r.medal ? 'Your medal' : r.grade ? 'Your grade' : 'How it went', 0, 19, { size: 18, weight: 600, space: 2.5, color: '#8f9bbd', caps: true }); });
    if (inked) this.add({ id: 'r-grade', u: LEFT, v: 0.12, w: 0.46, h: 0.42, lift: 0.06, key: `${r.grade}${r.medal?.name}${r.close}`, paint: (g, w, h) => seal(g, w / 2, h / 2, r.medal ? r.medal.name : r.grade ?? '', gc, !!r.medal, r.won) });
    this.text('r-sub', LEFT - side / 2 + 0.03, -0.115, side - 0.06, 0.09, r.sub + r.close, (g, w) => {
      if (r.stars !== null) for (let i = 0; i < 3; i++) star(g, w / 2 - 44 + i * 44, 24, 18, i < r.stars ? AMBER : 'rgba(255,255,255,0.2)');
      else if (r.close) word(g, r.close, w / 2, 32, { size: 28, font: TITLE, weight: 400, color: '#ffd0a0', align: 'center' });
      if (r.stars === null) { if (r.close) word(g, r.sub, w / 2, 60, { size: 20, color: PALE, align: 'center', max: w }); else lines2(g, r.sub, w / 2, 26, w, 32, { size: r.grade ? 23 : 27, color: '#dfe5f4', align: 'center' }); }
    });
    if (r.score) this.text('r-score', LEFT - side / 2 + 0.03, -0.205, side - 0.06, 0.175, `${r.score}${r.best}${r.record}`, (g, w) => {
      rule(g, 0, 6, w, AMBER);
      word(g, num(r.score), w / 2, 66, { size: 56, font: TITLE, weight: 400, color: '#fff4dc', align: 'center' });
      if (r.record) { word(g, 'A new best', w / 2, 102, { size: 25, weight: 600, color: AMBER, align: 'center' }); }
      else word(g, r.best ? `Best  ${num(r.best)}` : 'points', w / 2, 102, { size: 22, color: PALE, align: 'center' });
    });

    // --- and on
    const go = 0.66, low = -0.5;
    this.add({ id: `go:${r.mode}`, u: 0, v: low, w: go, h: 0.12, tap: true, fill: GOLD, accent: '#fff0c0', lift: 0.045, radius: 0.018, key: r.again, paint: (g, w, h) => { word(g, r.again, w / 2, h / 2 + 13, { size: 36, font: TITLE, weight: 400, space: 4, color: '#241503', align: 'center', caps: true, max: w - 40 }); } });
    this.plain('tab:play', 'Choose another battle', -go / 2 - 0.022 - 0.5, low - 0.045, 0.5, 0.09);
    this.plain(this.state.room ? 'close' : 'tower', this.state.room ? 'Back to the room' : 'To your tower', go / 2 + 0.022, low - 0.045, 0.5, 0.09);
  }

  // ------------------------------------------------------------------ play

  private artOf(c: MenuChoice) {
    const s = this.state;
    return c === 'story' ? `story-${Math.floor(s.mission / 3)}` : c === 'colossus' ? `boss-${s.foes[s.foe]?.id ?? 'colossus'}` : c === 'duel' ? `rival-${s.rivals[s.rival]?.id ?? 'duel'}` : c === 'trial' ? `trial-${TRIALS[s.trial].id}` : c;
  }
  private scoreOf(c: MenuChoice) {
    const s = this.state;
    return s.best[c === 'colossus' ? s.foes[s.foe]?.id : c === 'duel' ? s.rivals[s.rival]?.id : c === 'defend' ? 'town' : c === 'table' && s.guest ? 'drake' : c === 'haunt' && s.hole ? 'rift' : c === 'table' && s.table !== 'emberfall' ? `table-${s.table}` : c] ?? 0;
  }

  private play() {
    const s = this.state, gap = 0.022, both = s.mixed || s.room;
    let top = TOP - 0.18;
    if (both) { this.choose('side', CL, top, 1.44, 0.082, [{ name: 'In the valley', color: AMBER, on: !this.home }, { name: 'In your real room', color: '#7affd0', on: this.home }], 26); top -= 0.1; }
    const room = top - BOT - 0.04;
    const tile = (c: MenuChoice, u: number, v: number, w: number, h: number, big = false) => {
      const color = COLORS[c], best = this.scoreOf(c), chosen = c === this.mode;
      const sub = c === 'story' ? `${AREAS[Math.floor(s.mission / 3)]}: ${MISSIONS[s.mission].name}` : c === 'colossus' ? s.foes[s.foe]?.name ?? '' : c === 'duel' ? s.rivals[s.rival]?.name ?? '' : c === 'trial' ? TRIALS[s.trial].name
        : c === 'elements' ? 'Fire, water, earth, air' : c === 'free' ? 'Every spell, no enemies' : c === 'siege' ? 'How long can you last?' : c === 'crypt' ? 'Bring your own fire' : c === 'defend' ? 'Eight waves' : c === 'stead' ? 'One cottage, then a whole town' : c === 'build' ? 'A box of houses for your table' : c === 'table' ? 'A whole map on your table' : c === 'haunt' ? 'They dig up through your floor' : EXTRA[c].blurb;
      const k = this.size(big);
      this.add({ id: `mode:${c}`, u, v, w, h, tap: true, on: chosen, art: this.artOf(c), shade: big ? 0.75 : 0.85, fill: TILE, accent: color, lift: chosen ? 0.045 : 0.03, radius: 0.018, key: `${sub}|${best}|${chosen}`,
        paint: (g, pw, ph) => {
          word(g, c === 'story' && s.open ? 'Continue the story' : nameOf(c), 20, ph - (big ? 56 : 48), { ...k, font: TITLE, weight: 400, color: '#ffffff', max: pw - 40 });
          word(g, sub, 20, ph - 20, { size: big ? 25 : 21, color: chosen ? color : '#c4cce2', max: pw - 40 });
          const tag = (wide: number) => { g.fillStyle = 'rgba(7,11,26,0.78)'; g.beginPath(); g.roundRect(pw - 12 - wide, 12, wide, 32, 16); g.fill(); };
          if (best) { g.font = '600 21px Barlow, system-ui, sans-serif'; g.letterSpacing = '0px'; const wide = g.measureText(num(best)).width + 52; tag(wide); word(g, num(best), pw - 26, 35, { size: 21, weight: 600, color: AMBER, align: 'right' }); star(g, pw + 8 - wide, 27, 9, AMBER); }
          if (c === 'trial') { tag(s.medals.length * 21 + 12); s.medals.forEach((m, i) => { g.fillStyle = m < 3 ? MEDALS[m].color : 'rgba(255,255,255,0.18)'; g.beginPath(); g.arc(pw - 29 - (s.medals.length - 1 - i) * 21, 28, 7, 0, 7); g.fill(); }); }
        } });
    };
    if (this.home) {
      const h = (room - gap) / 2, w = (1.44 - gap) / 2;
      HOME.forEach((c, i) => tile(c, CL + w / 2 + (i % 2) * (w + gap), top - h / 2 - Math.floor(i / 2) * (h + gap), w, h, true));
    } else {
      const w = (1.44 - gap * 2) / 3, h = (room - gap * 2) / 3;
      // the first is twice as wide; the last row holds four
      const q = (1.44 - gap * 3) / 4;
      TILES.forEach((c, i) => { const cell = i ? i + 1 : 0, row = Math.min(2, Math.floor(cell / 3)), col = cell - row * 3, wide = row === 2 ? q : i ? w : w * 2 + gap; tile(c, CL + wide / 2 + (i ? col : 0) * (wide + gap), top - h / 2 - row * (h + gap), wide, h, !i); });
    }
    this.details();
  }
  private size(big: boolean): Ink { return { size: big ? 46 : 33 }; }

  /** Everything about the chosen way to play, and the button that starts it. */
  private details() {
    const s = this.state, c = this.mode, color = COLORS[c], best = this.scoreOf(c);
    const place = REALMS.find((r) => r.id === (c === 'build' ? 'own' : c === 'stead' ? '' : c === 'elements' ? s.where('free') : s.where(c, c === 'colossus' ? s.foe : c === 'duel' ? s.rival : undefined)))?.name ?? '';
    const m = MISSIONS[s.mission], foe = s.foes[s.foe], rival = s.rivals[s.rival], t = TRIALS[s.trial];
    const name = c === 'story' ? m.name : c === 'colossus' ? foe?.name ?? '' : c === 'duel' ? rival?.name ?? '' : c === 'trial' ? t.name : nameOf(c);
    const over = c === 'story' ? `Chapter ${Math.floor(s.mission / 3) + 1}, part ${(s.mission % 3) + 1}` : this.home ? 'In your own room' : ['colossus', 'duel', 'trial'].includes(c) ? `${nameOf(c)}  ·  ${place}` : place;
    const blurb = c === 'story' ? m.brief : c === 'colossus' ? foe?.blurb ?? '' : c === 'duel' ? rival?.blurb ?? '' : c === 'trial' ? s.trialNotes[s.trial] ?? t.blurb : LONG[c] ?? EXTRA[c]?.blurb ?? '';
    const stars = s.stars[s.mission] ?? 0;
    let y = this.hero(this.artOf(c), over, name, color, 0.3, (g, w) => {
      if (c === 'story') for (let i = 0; i < 3; i++) star(g, w - 88 + i * 32, 32, 13, i < stars ? AMBER : 'rgba(255,255,255,0.25)');
      else if (best) word(g, `Best  ${num(best)}`, w - 20, 38, { size: 22, weight: 600, color: AMBER, align: 'right' });
    }, `${stars}${best}`);
    this.text('blurb', RL, y, IN, 0.112, blurb, (g, w) => { lines(g, blurb, 2, 24, w - 4, 26, { size: 21, weight: 500, color: '#dde3f2' }); });
    y -= 0.118;
    const grid = (id: string, list: { name: string; sub?: string; art?: string; color: string; on: boolean; off?: boolean; mark?: string; stars?: number }[], cols: number, h: number) => {
      const gap = 0.01, w = (IN - gap * (cols - 1)) / cols;
      list.forEach((o, i) => this.add({ id: `${id}:${i}`, u: RL + w / 2 + (i % cols) * (w + gap), v: y - h / 2 - Math.floor(i / cols) * (h + gap), w, h, tap: true, on: o.on, off: o.off, art: o.art, shade: 0.8, fill: CHIP, accent: o.color, lift: o.on ? 0.035 : 0.025, radius: 0.012, key: JSON.stringify(o),
        paint: (g, pw, ph) => {
          const low = !!o.art || o.stars !== undefined;
          word(g, o.name, pw / 2, low ? (o.art ? ph - 11 : ph / 2 + 1) : ph / 2 + 7, { size: o.stars !== undefined ? 24 : 18, weight: 600, color: o.on ? o.color : '#e4e9f6', align: 'center', max: pw - 10 });
          if (o.stars !== undefined && !o.off) for (let k = 0; k < 3; k++) star(g, pw / 2 - 19 + k * 19, ph - 15, 7.5, k < o.stars ? AMBER : 'rgba(255,255,255,0.2)');
          if (o.mark) { g.fillStyle = o.mark; g.beginPath(); g.arc(pw - 13, 13, 6, 0, 7); g.fill(); }
        } }));
      y -= Math.ceil(list.length / cols) * (h + gap) + 0.012;
    };
    if (c === 'story') grid('mission', MISSIONS.map((_, i) => ({ name: `${Math.floor(i / 3) + 1}-${(i % 3) + 1}`, color: AMBER, on: i === s.mission, off: i > s.open, stars: s.stars[i] ?? 0 })), 5, 0.078);
    if (c === 'colossus') { this.head('foe', RL, y, 'Choose your enemy'); y -= 0.042; grid('boss', s.foes.map((f, i) => ({ name: f.name, art: `boss-${f.id}`, color: f.color, on: i === s.foe, mark: s.best[f.id] ? AMBER : undefined })), 4, 0.15); }
    if (c === 'duel') { this.head('foe', RL, y, 'Choose your rival'); y -= 0.042; grid('rival', s.rivals.map((f, i) => ({ name: f.name.split(',')[0].replace('The ', ''), art: `rival-${f.id}`, color: f.color, on: i === s.rival, mark: s.best[f.id] ? AMBER : undefined })), 5, 0.15); }
    if (c === 'trial') { this.head('foe', RL, y, 'Races and targets'); y -= 0.042; grid('trial', TRIALS.map((o, i) => ({ name: o.name, art: `trial-${o.id}`, color: COLORS.trial, on: i === s.trial, off: o.dragon && !s.tamed, mark: s.medals[i] < 3 ? MEDALS[s.medals[i]].color : undefined })), 3, 0.15); }
    if (c === 'defend') { this.plain('goto:town', `Build up the town  ·  ${num(s.works.coins)} points`, RL, y - 0.085, IN, 0.085, COLORS.defend); y -= 0.105; }
    if (c === 'free' || c === 'elements') {
      this.plain('dragon', s.tamed ? 'Call the dragon' : 'The dragon: beat it first', RL, y - 0.085, IN, 0.085, '#c8b8ff', !s.tamed);
      this.plain('rebuild', 'Put the village back together', RL, y - 0.182, IN, 0.085);
    }
    if (c === 'table') { this.head('foe', RL, y, 'What stands on your table'); y -= 0.042; grid('board', REALMS.map((r) => ({ name: r.name.replace(/^The /, ''), art: `map-${r.id}`, color: r.color, on: r.id === s.table, mark: s.best[r.id === 'emberfall' ? 'table' : `table-${r.id}`] ? AMBER : undefined })), 5, 0.13); this.head('foe', RL, y - 0.005, 'What comes for it'); y -= 0.045; this.choose('guest', RL, y, IN, 0.085, [{ name: 'Waves of golems', color: AMBER, on: !s.guest }, { name: 'The Magpie Drake', color: '#5ff0dc', on: s.guest === 1 }], 20); y -= 0.1; }
    else if (c === 'haunt') { this.head('foe', RL, y, 'How they get in'); y -= 0.04; this.choose('hole', RL, y, IN, 0.085, [{ name: 'Up through the floor', color: '#7affd0', on: !s.hole }, { name: 'A rift in the wall', color: '#b89aff', on: s.hole === 1 }], 20); y -= 0.1; this.plain('rebuild', 'Put my room back together', RL, y - 0.085, IN, 0.085); y -= 0.105; }
    // the lower part always stands in the same place, so that a hand learns it
    let low = BOT + 0.165;
    if (HARD.includes(c)) {
      const at = s.difficulty[c] ?? 1;
      this.choose('diff', RL, low + 0.078, IN, 0.078, DIFFICULTY.map((d, i) => ({ name: d.name, color: d.color, on: i === at })), 20);
      this.head('diff', RL, low + 0.118, 'Difficulty', `score x${DIFFICULTY[at].score}`);
      low += 0.128;
    }
    if (ARMED.includes(c) && c !== 'story') {
      this.list.push(...this.arms(low + 0.07));
      this.head('arms', RL, low + 0.11, 'Fight with');
    }
    this.gold('go', s.room !== this.home ? (s.room ? 'To the valley' : 'To my room') : c === 'story' ? 'Begin' : c === 'colossus' || c === 'duel' ? 'Fight' : 'Start', BOT + 0.035);
  }
  private arms(top: number): Pane[] {
    const w = (IN - 0.01) / 2;
    return (['spells', 'elements'] as const).map((id, i) => {
      const on = this.state.powers === id;
      return { id: `arms:${id}`, u: RL + w / 2 + i * (w + 0.01), v: top - 0.035, w, h: 0.07, tap: true, on, fill: on ? ['#3a3a4c', 0.98] : CHIP, lift: 0.025, key: `${on}`, paint: (g, pw, ph) => word(g, id === 'spells' ? 'Spells' : 'The four elements', pw / 2, ph / 2 + 7, { size: 21, weight: on ? 600 : 500, color: on ? AMBER : '#cfd6e8', align: 'center' }) } satisfies Pane;
    });
  }

  // ------------------------------------------------------------------ world

  private world() {
    const s = this.state, gap = 0.024, top = TOP - 0.18, w = (1.44 - gap) / 2, rows = Math.ceil(REALMS.length / 2), h = (top - BOT - 0.04 - gap * (rows - 1)) / rows;
    // an odd one out has the last row to itself
    const wide = (i: number) => i === REALMS.length - 1 && i % 2 === 0;
    REALMS.forEach((r, i) => this.add({ id: `place:${r.id}`, u: wide(i) ? CL + w + gap / 2 : CL + w / 2 + (i % 2) * (w + gap), v: top - h / 2 - Math.floor(i / 2) * (h + gap), w: wide(i) ? w * 2 + gap : w, h, tap: true, on: this.place === r.id, art: `map-${r.id}`, shade: 0.6, fill: TILE, accent: r.color, lift: this.place === r.id ? 0.045 : 0.03, radius: 0.018, key: `${s.map === r.id}${this.place === r.id}`,
      paint: (g, pw, ph) => {
        word(g, r.name, 24, ph - 54, { size: 40, font: TITLE, weight: 400, color: '#ffffff', max: pw - 48 });
        word(g, r.note, 24, ph - 22, { size: 22, color: this.place === r.id ? r.color : '#c4cce2', max: pw - 48 });
        if (s.map === r.id) { g.fillStyle = 'rgba(8,12,28,0.75)'; g.beginPath(); g.roundRect(18, 18, 150, 36, 18); g.fill(); word(g, 'You are here', 93, 43, { size: 20, weight: 600, color: r.color, align: 'center' }); }
      } }));
    const r = REALMS.find((o) => o.id === this.place) ?? REALMS[0], sky = SKIES[s.sky], here = r.id === s.map;
    let y = this.hero(`map-${r.id}`, r.note, r.name, r.color, 0.3);
    this.head('sky', RL, y - 0.004, 'The sky'); y -= 0.048;
    SKIES.forEach((o, i) => { const last = i === SKIES.length - 1, cw = (IN - 0.01) / 2; this.add({ id: `sky:${i}`, u: last ? RX : RL + cw / 2 + (i % 2) * (cw + 0.01), v: y - 0.04 - Math.floor(i / 2) * 0.09, w: last ? IN : cw, h: 0.08, tap: true, on: i === s.sky, fill: i === s.sky ? ['#3a3a4c', 0.98] : CHIP, accent: o.color, lift: 0.025, key: `${i === s.sky}`,
      paint: (g, pw, ph) => word(g, o.name, pw / 2, ph / 2 + 8, { size: 22, weight: i === s.sky ? 600 : 500, color: i === s.sky ? o.color : '#cfd6e8', align: 'center' }) }); });
    y -= 0.365;
    this.text('blurb', RL, y, IN, 0.08, sky.note, (g, pw) => { lines(g, sky.note, pw / 2, 24, pw - 10, 27, { size: 21, weight: 500, color: '#dde3f2', align: 'center' }); });
    this.gold('travel', here ? 'You are here' : s.fighting ? 'Go there next' : 'Travel', BOT + 0.035, 0.12, here);
  }

  // ------------------------------------------------------------------ powers

  private powers() {
    const s = this.state, sets: Group[] = [WIZARD.groups[0], ...ELEMENTS.groups], group = sets[this.set], top = TOP - 0.18;
    this.choose('set', CL, top, 1.44, 0.085, sets.map((o, i) => ({ name: o.name, color: o.color, on: i === this.set })), 25);
    const cols = 4, gap = 0.018, w = (1.44 - gap * (cols - 1)) / cols, h = (top - 0.105 - BOT - 0.04 - gap * 2) / 3;
    group.items.forEach((it, i) => this.add({ id: `power:${i}`, u: CL + w / 2 + (i % cols) * (w + gap), v: top - 0.105 - h / 2 - Math.floor(i / cols) * (h + gap), w, h, tap: true, on: i === this.power, fill: TILE, accent: it.color, lift: i === this.power ? 0.045 : 0.03, radius: 0.018, key: `${it.name}${i === this.power}`,
      paint: (g, pw, ph) => { emblem(g, pw / 2, ph / 2 - 20, 50, it.color, Wheel.iconOf(it)); word(g, it.name, pw / 2, ph - 20, { size: 23, weight: 600, color: i === this.power ? it.color : '#e4e9f6', align: 'center', max: pw - 14 }); } }));
    const it = group.items[this.power] ?? group.items[0];
    this.add({ id: 'hero', u: RX, v: TOP - 0.04 - 0.19, w: IN, h: 0.38, fill: TILE, accent: it.color, lift: 0.02, key: it.name + group.name,
      paint: (g, pw, ph) => {
        const f = g.createRadialGradient(pw / 2, 96, 10, pw / 2, 96, 210); f.addColorStop(0, `${it.color}66`); f.addColorStop(1, `${it.color}00`);
        g.fillStyle = f; g.fillRect(0, 0, pw, ph);
        emblem(g, pw / 2, 100, 76, it.color, Wheel.iconOf(it));
        word(g, group.name, pw / 2, ph - 58, { size: 19, weight: 600, space: 2.5, color: it.color, align: 'center', caps: true });
        word(g, it.name, pw / 2, ph - 18, { size: 40, font: TITLE, weight: 400, color: '#ffffff', align: 'center', max: pw - 30 });
      } });
    const y = TOP - 0.44;
    this.text('blurb', RL, y, IN, 0.26, it.name + it.hint, (g, pw) => { const e = lines(g, it.hint, 2, 28, pw - 4, 29, { size: 23, weight: 500, color: '#e6ebf7' }); lines(g, group.items.length > 1 && this.set ? group.hint : 'Close your left fist, or hold X, to change powers at any time.', 2, e + 12, pw - 4, 26, { size: 20, weight: 500, color: PALE }); });
    this.list.push(...this.arms(BOT + 0.255));
    this.head('arms', RL, BOT + 0.297, 'In battles, fight with');
    const mine = (s.powers === 'elements') === this.set > 0;
    this.gold('hold', s.fighting && !mine ? 'Not in this fight' : 'Hold this power', BOT + 0.035, 0.12, s.fighting && !mine);
  }

  // ------------------------------------------------------------------ town

  private town() {
    const s = this.state, { coins, rows } = s.works, gap = 0.022, top = TOP - 0.18, w = (1.44 - gap) / 2, h = (top - BOT - 0.04 - gap * 2) / 3;
    rows.forEach((o, i) => {
      const done = o.level >= o.max, can = !done && o.cost <= coins;
      this.add({ id: `build:${o.id}`, u: CL + w / 2 + (i % 2) * (w + gap), v: top - h / 2 - Math.floor(i / 2) * (h + gap), w, h, tap: true, on: done, fill: TILE, accent: o.color, lift: 0.03, radius: 0.018, key: `${o.level}${can}`,
        paint: (g, pw, ph) => {
          word(g, o.name, 24, 48, { size: 34, font: TITLE, weight: 400, color: o.color });
          for (let k = 0; k < o.max; k++) { g.fillStyle = k < o.level ? o.color : 'rgba(255,255,255,0.14)'; g.beginPath(); g.roundRect(pw - 24 - (o.max - k) * 42, 30, 34, 10, 5); g.fill(); }
          lines(g, o.note, 24, 84, pw - 48, 26, { size: 21, weight: 500, color: '#dde3f2' });
          g.fillStyle = can ? AMBER : 'rgba(255,255,255,0.08)'; g.beginPath(); g.roundRect(24, ph - 58, done ? 110 : 190, 40, 20); g.fill();
          word(g, done ? 'Built' : can ? `Build  ·  ${num(o.cost)}` : `Costs ${num(o.cost)}`, 24 + (done ? 55 : 95), ph - 31, { size: 21, weight: 600, color: can ? '#241503' : done ? o.color : PALE, align: 'center' });
        } });
    });
    const y = this.hero('defend', 'Save the Village', 'The town', COLORS.defend, 0.36);
    const built = rows.reduce((n, o) => n + o.level, 0), all = rows.reduce((n, o) => n + o.max, 0);
    this.text('blurb', RL, y, IN, 0.36, `${coins}${built}`, (g, w0) => {
      word(g, num(coins), 2, 58, { size: 58, font: TITLE, weight: 400, color: AMBER });
      word(g, 'points to spend', 4, 86, { size: 21, color: PALE });
      word(g, `${built} of ${all} built`, w0, 58, { size: 23, weight: 600, align: 'right' });
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.roundRect(w0 - 190, 74, 190, 8, 4); g.fill();
      g.fillStyle = COLORS.defend; g.beginPath(); g.roundRect(w0 - 190, 74, (190 * built) / Math.max(1, all), 8, 4); g.fill();
      lines(g, 'Every wave you beat pays you the health the town has left. What you build stays, is mended between battles, and fights for the town whenever it is attacked.', 2, 128, w0 - 4, 28, { size: 22, weight: 500, color: '#dde3f2' });
    });
    if (s.fighting) this.gold('resume', 'Ready for the next wave', BOT + 0.035);
    else this.gold('go:defend', 'Defend the town', BOT + 0.035);
  }

  // ------------------------------------------------------------------ wardrobe

  private wardrobe() {
    const s = this.state, top = TOP - 0.18, gap = 0.011, foot = BOT + 0.035;
    // the outfits have pictures, and are taller for it
    const tall = [0.262, 0.15, 0.15, 0.15], over = 0.04, space = (top - foot - tall.reduce((a, b) => a + b + over, 0)) / 3;
    let y = top;
    s.wear.forEach((row, r) => {
      const worn = row.items.find((x) => x.on), have = row.items.filter((x) => x.have).length;
      this.head(row.id, CL, y, row.name, `${worn?.name ?? ''}   ·   ${have} of ${row.items.length}`, 1.44);
      y -= over;
      const most = r ? 9 : 8, w = (1.44 - gap * (most - 1)) / most, h = tall[r], art = row.id === 'outfit' || row.id === 'finish' ? row.id : '';
      row.items.forEach((x, i) => this.add({
        id: `wear:${row.id}.${x.id}`, u: CL + w / 2 + i * (w + gap), v: y - h / 2, w, h, tap: true, on: x.on, fill: x.on ? ['#3a3a4c', 0.98] : TILE, accent: x.have ? x.swatch[0] === '#17121c' || x.swatch[0] === '#22202c' || x.swatch[0] === '#2a2226' ? x.swatch[1] : x.swatch[0] : '#8f9bbd', lift: x.on ? 0.04 : 0.028, radius: 0.016,
        // what is not theirs yet is a shape in the dark
        art: art ? `${art}-${x.id}` : undefined, shade: x.have ? 0.12 : 2.1, key: `${x.have}${x.on}${x.fresh}`,
        paint: (g, pw, ph) => {
          if (!x.have) { padlock(g, pw / 2, art ? ph - 26 : ph / 2, art ? 11 : 15); return; }
          if (!art) bead(g, pw / 2, ph / 2, Math.min(pw, ph) * 0.33, x.swatch, row.id === 'fire');
          if (x.on) { g.fillStyle = AMBER; g.beginPath(); g.arc(pw - 18, 18, 9, 0, 7); g.fill(); g.strokeStyle = '#241503'; g.lineWidth = 3; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(pw - 22, 18); g.lineTo(pw - 19, 22); g.lineTo(pw - 14, 14); g.stroke(); }
          else if (x.fresh) { g.fillStyle = AMBER; g.beginPath(); g.roundRect(8, 8, 44, 22, 11); g.fill(); word(g, 'New', 30, 25, { size: 16, weight: 600, color: '#241503', align: 'center' }); }
        },
      }));
      y -= h + space;
    });
    // --- what it is, or how to come by it
    const at = this.dress ?? { slot: 'outfit' as Slot, id: s.wear[0]?.items.find((x) => x.on)?.id ?? '' }, row = s.wear.find((o) => o.id === at.slot), x = row?.items.find((o) => o.id === at.id);
    if (!row || !x) return;
    const art = row.id === 'outfit' || row.id === 'finish' ? `${row.id}-${x.id}` : '', color = x.have ? AMBER : PALE, ht = 0.6;
    this.add({ id: 'hero', u: RX, v: TOP - 0.04 - ht / 2, w: IN, h: ht, art: art || undefined, shade: x.have ? 0.55 : 2.1, fill: TILE, accent: color, lift: 0.02, key: `${row.id}${x.id}${x.have}`,
      paint: (g, w, ph) => {
        if (!x.have) padlock(g, art ? w - 44 : w / 2, art ? 44 : ph * 0.4, art ? 20 : 46); else if (!art) bead(g, w / 2, ph * 0.4, 96, x.swatch, row.id === 'fire');
        word(g, row.id === 'outfit' ? 'Outfit' : row.id === 'finish' ? 'Gauntlets' : row.id === 'fire' ? 'The color of your fire' : 'The color of your magic', 22, ph - 66, { size: 19, weight: 600, space: 2.5, color, caps: true, max: w - 44 });
        word(g, x.name, 22, ph - 22, { size: 42, font: TITLE, weight: 400, color: '#ffffff', max: w - 44 });
      } });
    this.text('blurb', RL, TOP - 0.04 - ht - 0.018, IN, 0.3, `${row.id}${x.id}${x.have}${x.on}`, (g, w) => {
      const e = lines(g, x.says, 2, 34, w - 4, 32, { size: 25, weight: 500, color: '#dde3f2' });
      word(g, x.have ? (x.on ? 'You are wearing this' : 'Yours') : 'How to earn it', 2, e + 26, { size: 18, weight: 600, space: 2.5, color: x.have ? AMBER : '#8f9bbd', caps: true });
      if (!x.have) lines(g, x.how, 2, e + 58, w - 4, 30, { size: 25, weight: 600, color: AMBER });
      else lines(g, row.id === 'outfit' ? 'The whole of it stands in your tower, and does whatever you do.' : row.id === 'finish' ? 'They fold away and change shape with each power, as always.' : row.id === 'fire' ? 'Whatever you set alight burns in it too.' : 'Water, ice, earth and air keep theirs.', 2, e + 58, w - 4, 28, { size: 22, weight: 500, color: PALE });
    });
  }

  // ------------------------------------------------------------------ progress

  private progress() {
    const s = this.state, top = TOP - 0.18, gap = 0.022, h1 = 0.36, h2 = top - BOT - 0.04 - h1 - gap, w2 = (1.44 - gap) / 2;
    this.add({ id: 'saga', u: CX, v: top - h1 / 2, w: 1.44, h: h1, fill: TILE, lift: 0.02, radius: 0.018, key: `${s.stars}${s.open}`,
      paint: (g, w) => {
        word(g, 'The story of Emberfall', 26, 42, { size: 30, font: TITLE, weight: 400, color: AMBER });
        AREAS.forEach((name, a) => {
          const x = 26 + a * ((w - 52) / 5), known = s.open >= a * 3;
          word(g, name, x, 86, { size: 21, weight: 600, color: known ? '#ffffff' : '#66708c', max: 180 });
          for (let i = 0; i < 3; i++) {
            const m = a * 3 + i, on = s.open >= m, yy = 116 + i * 52;
            word(g, on ? MISSIONS[m].name : 'Not yet', x, yy, { size: 19, color: on ? '#dde3f2' : '#59637e', max: 184 });
            for (let k = 0; k < 3; k++) star(g, x + 8 + k * 20, yy + 16, 8, k < (s.stars[m] ?? 0) ? AMBER : 'rgba(255,255,255,0.16)');
          }
        });
      } });
    const rows: [string, number, string][] = [['Golem Siege', s.best.siege, COLORS.siege], ['Save the Village', s.best.town, COLORS.defend], ['Under the Chapel', s.best.crypt, COLORS.crypt], ...s.foes.map((f): [string, number, string] => [f.name, s.best[f.id], f.color]), ...s.rivals.map((f): [string, number, string] => [f.name, s.best[f.id], f.color])];
    this.add({ id: 'bests', u: CL + w2 / 2, v: BOT + 0.04 + h2 / 2, w: w2, h: h2, fill: TILE, lift: 0.02, radius: 0.018, key: JSON.stringify(rows),
      paint: (g, w, h) => { word(g, 'Best scores', 24, 40, { size: 28, font: TITLE, weight: 400, color: AMBER }); const step = (h - 62) / rows.length; rows.forEach(([name, n, color], i) => { const yy = 74 + i * step; word(g, name, 24, yy, { size: 20, color: n ? color : '#76809c' }); word(g, n ? num(n) : 'No score yet', w - 24, yy, { size: 20, weight: n ? 600 : 400, color: n ? '#ffffff' : '#59637e', align: 'right' }); }); } });
    this.add({ id: 'medals', u: CL + w2 + gap + w2 / 2, v: BOT + 0.04 + h2 / 2, w: w2, h: h2, fill: TILE, lift: 0.02, radius: 0.018, key: `${s.medals}${s.trialNotes}`,
      paint: (g, w, h) => { word(g, 'Trials', 24, 40, { size: 28, font: TITLE, weight: 400, color: AMBER }); const step = (h - 66) / TRIALS.length; TRIALS.forEach((t, i) => { const yy = 80 + i * step, m = MEDALS[s.medals[i]]; g.fillStyle = m?.color ?? 'rgba(255,255,255,0.12)'; g.beginPath(); g.arc(44, yy + 4, 15, 0, 7); g.fill(); g.strokeStyle = m ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.2)'; g.lineWidth = 2; g.beginPath(); g.arc(44, yy + 4, 10, 0, 7); g.stroke();
        word(g, t.name, 74, yy, { size: 21, weight: 600 }); word(g, s.trialNotes[i] ?? '', 74, yy + 25, { size: 18, weight: 500, color: PALE, max: w - 96 }); }); } });
    const total = s.stars.reduce((n, k) => n + (k ?? 0), 0), beaten = [...s.foes, ...s.rivals].filter((f) => s.best[f.id]).length, built = s.works.rows.reduce((n, o) => n + o.level, 0);
    const worth = total + s.medals.reduce((n, m) => n + (3 - m), 0) + beaten * 2 + Math.floor(built / 2);
    const at = RANKS.filter(([n]) => worth >= n).length - 1, next = RANKS[at + 1];
    let y = this.hero('progress', 'Your rank', RANKS[at][1], AMBER, 0.4);
    this.text('blurb', RL, y, IN, 0.36, `${worth}`, (g, w) => {
      const k = next ? (worth - RANKS[at][0]) / (next[0] - RANKS[at][0]) : 1;
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.roundRect(0, 16, w, 12, 6); g.fill();
      g.fillStyle = AMBER; g.beginPath(); g.roundRect(0, 16, Math.max(12, w * k), 12, 6); g.fill();
      word(g, next ? `${next[0] - worth} more to ${next[1]}` : 'There is nobody above you', 0, 58, { size: 21, color: PALE });
      ([['Stars', `${total} of ${MISSIONS.length * 3}`], ['Medals', `${s.medals.filter((m) => m < 3).length} of ${TRIALS.length}`], ['Bosses and rivals beaten', `${beaten} of ${s.foes.length + s.rivals.length}`], ['The town', `${built} built`]] as const).forEach(([a, b], i) => { word(g, a, 0, 108 + i * 36, { size: 22, color: '#d5dcec' }); word(g, b, w, 108 + i * 36, { size: 22, weight: 600, align: 'right' }); });
    });
    this.gold('dragon', s.tamed ? 'Call the dragon' : 'Tame the Storm Dragon', BOT + 0.035, 0.12, !s.tamed);
  }

  // ------------------------------------------------------------------ guide

  private guide() {
    const top = TOP - 0.18, h = top - BOT - 0.04, hands = this.usingHands;
    this.add({ id: `guide-${this.topic}`, u: CX, v: top - h / 2, w: 1.44, h, fill: ['#10182f', 0.7], lift: 0.015, radius: 0.018, key: `${hands}`,
      paint: (g, w, ph) => {
        if (this.topic === 'runes') {
          word(g, hands ? 'Point one finger, fold the others, and draw. Open your hand when the shape is done.' : 'Hold B and draw with the end of the staff. Let go when the shape is done.', w / 2, 40, { size: 22, color: AMBER, align: 'center', max: w - 40 });
          word(g, 'Any size, from any corner, either way round. Six of them wait in your hand until you cast.', w / 2, 70, { size: 19, color: PALE, align: 'center', max: w - 40 });
          const cw = (w - 40) / 3, ch = (ph - 96) / 3;
          RUNES.forEach((r, i) => {
            const x = 20 + (i % 3) * cw, y = 86 + Math.floor(i / 3) * ch;
            g.fillStyle = 'rgba(8,12,28,0.6)'; g.beginPath(); g.roundRect(x + 5, y + 4, cw - 10, ch - 8, 14); g.fill(); g.strokeStyle = `${r.color}55`; g.lineWidth = 1.5; g.stroke();
            g.save(); g.lineJoin = g.lineCap = 'round'; g.shadowColor = r.color; g.shadowBlur = 16; g.strokeStyle = r.color; g.lineWidth = 7; drawRune(g, r.id, x + 64, y + ch / 2, 34); g.shadowBlur = 0; g.strokeStyle = '#fffaf0'; g.lineWidth = 2.5; drawRune(g, r.id, x + 64, y + ch / 2, 34); g.restore();
            word(g, r.name, x + 122, y + ch / 2 - 20, { size: 25, font: TITLE, weight: 400, color: r.color, max: cw - 140 });
            lines(g, r.hint, x + 122, y + ch / 2 + 8, cw - 140, 22, { size: 18, weight: 400, color: '#e0e5f2' });
          });
          return;
        }
        if (this.topic !== 'help') {
          const rows = this.topic === 'moves' ? MOVES : this.topic === 'signs' ? SIGNS : FIGHT, step = (ph - 24) / rows.length;
          rows.forEach(([name, color, text], i) => { const y = 16 + i * step; if (i) { g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(24, y, w - 48, 1.5); } word(g, name, 28, y + step / 2 + 9, { size: 28, font: TITLE, weight: 400, color, max: 250 }); set2(g, text, 300, y + step / 2, w - 330); });
          return;
        }
        const cw = (w - 210) / 2, step = (ph - 70) / CONTROLS.length;
        ['Bare hands', 'Controllers'].forEach((s, i) => { const mine = (i === 0) === hands; if (mine) { g.fillStyle = 'rgba(255,207,122,0.08)'; g.beginPath(); g.roundRect(180 + i * (cw + 10), 8, cw, ph - 16, 14); g.fill(); g.strokeStyle = 'rgba(255,207,122,0.55)'; g.lineWidth = 2; g.stroke(); } word(g, mine ? `${s}  ·  you, now` : s, 180 + i * (cw + 10) + cw / 2, 42, { size: 21, weight: 600, space: 2, color: mine ? AMBER : PALE, align: 'center', caps: true }); });
        CONTROLS.forEach((r, i) => { const y = 60 + i * step; word(g, r[0], 24, y + step / 2 + 9, { size: 28, font: TITLE, weight: 400, color: AMBER }); set2(g, r[1], 196, y + step / 2, cw - 30, 19); set2(g, r[2], 206 + cw, y + step / 2, cw - 30, 19); });
      } });
    const y = this.hero('guide', 'How to play', 'The craft', AMBER, 0.42) - 0.01;
    ([['help', 'Controls'], ['signs', 'Hand signs'], ['moves', 'What your body can do'], ['fight', 'Winning fights'], ['runes', 'Spells you draw']] as const).forEach(([id, name], i) => { const on = this.topic === id; this.add({ id: `topic:${id}`, u: RX, v: y - 0.045 - i * 0.092, w: IN, h: 0.084, tap: true, on, fill: on ? ['#3a3a4c', 0.98] : CHIP, lift: on ? 0.035 : 0.025, key: `${on}`, paint: (g, _w, ph) => word(g, name, 28, ph / 2 + 10, { size: 28, font: TITLE, weight: 400, color: on ? AMBER : '#e4e9f6' }) }); });
    if (this.topic === 'runes') this.gold('lesson', 'Practice now', BOT + 0.035);
    else this.text('blurb', RL, y - 0.48, IN, 0.14, '', (g, w) => { lines(g, 'The wheel in your left fist always has the menu at the bottom. Opening it stops the fight.', 2, 28, w - 4, 28, { size: 21, weight: 500, color: PALE }); });
  }

  // ------------------------------------------------------------------ settings

  private settings() {
    const s = this.state, top = TOP - 0.18, talk = s.voice === null ? 0 : 1, step = talk ? 0.163 : 0.178, loud = ['Off', 'Soft', 'Full'];
    const row = (i: number, id: string, name: string, note: string, items: string[], at: number) => {
      const y = top - i * step;
      this.add({ id: `row-${id}`, u: CX, v: y - 0.08, w: 1.44, h: step - 0.016, fill: ['#141d38', 0.75], lift: 0.015, radius: 0.018, key: '', paint: (g) => { word(g, name, 28, 50, { size: 30, font: TITLE, weight: 400 }); word(g, note, 28, 82, { size: 20, color: PALE }); } });
      this.choose(id, CX + 0.06, y - 0.035, 0.63, 0.09, items.map((name2, k) => ({ name: name2, on: k === at })), 23);
    };
    row(0, 'music', 'Music', 'It grows with the fight', loud, s.music);
    row(1, 'sound', 'Sound effects', 'Everything but the music', loud, s.sound);
    if (s.voice !== null) row(2, 'voice', 'Voices', 'The words are always written too', loud, s.voice);
    row(2 + talk, 'turn', 'Turning', 'With the right stick', ['Smooth', 'In steps'], s.snap ? 1 : 0);
    row(3 + talk, 'buzz', 'Vibration', 'What controllers let you feel', ['Off', 'On'], s.buzz ? 1 : 0);
    this.add({ id: 'row-arms', u: CX, v: top - (4 + talk) * step - 0.08, w: 1.44, h: step - 0.016, fill: ['#141d38', 0.75], lift: 0.015, radius: 0.018, key: '', paint: (g) => { word(g, 'Powers', 28, 50, { size: 30, font: TITLE, weight: 400 }); word(g, 'What you bring to a battle', 28, 82, { size: 20, color: PALE }); } });
    (['spells', 'elements'] as const).forEach((id, i) => { const on = s.powers === id; this.add({ id: `arms:${id}`, u: CX + 0.06 + 0.155 + i * 0.32, v: top - (4 + talk) * step - 0.08, w: 0.31, h: 0.09, tap: true, on, fill: on ? ['#3a3a4c', 0.98] : CHIP, lift: 0.025, key: `${on}`, paint: (g, w, h) => word(g, id === 'spells' ? 'Spells' : 'Elements', w / 2, h / 2 + 8, { size: 23, weight: on ? 600 : 500, color: on ? AMBER : '#cfd6e8', align: 'center' }) }); });
    const y = this.hero(s.room ? 'table' : 'map-emberfall', s.room ? 'Your own room' : 'The valley of Emberfall', 'Staffcraft', AMBER, 0.42);
    this.text('blurb', RL, y, IN, 0.36, '', (g, w) => { const e = lines(g, 'Everything here is kept on this headset, along with your stars, medals and scores.', 2, 30, w - 4, 29, { size: 22, weight: 500, color: '#dde3f2' }); lines(g, 'Broken something you wanted to keep? The button below puts every stone back where it was.', 2, e + 14, w - 4, 29, { size: 22, weight: 500, color: PALE }); });
    this.gold('rebuild', s.room ? 'Restore my room' : 'Rebuild the village', BOT + 0.035);
  }
}

/** Two or three lines set around the middle of a row. */
function set2(g: CanvasRenderingContext2D, s: string, x: number, mid: number, w: number, size = 21) {
  g.font = `400 ${size}px Barlow, system-ui, sans-serif`; g.letterSpacing = '0px';
  let n = 1, line = '';
  for (const one of s.split(' ')) { const t = line ? `${line} ${one}` : one; if (line && g.measureText(t).width > w) { n++; line = one; } else line = t; }
  lines(g, s, x, mid - ((n - 1) * size * 1.22) / 2 + size * 0.35, w, size * 1.22, { size, weight: 400, color: '#e0e5f2' });
}

/** A power's round token, as on the wheel. */
function emblem(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, key: string) {
  g.save(); g.translate(x, y);
  const f = g.createRadialGradient(0, -r * 0.4, r * 0.1, 0, 0, r);
  f.addColorStop(0, `${color}88`); f.addColorStop(0.75, `${color}2a`); f.addColorStop(1, 'rgba(6,9,20,0.9)');
  g.fillStyle = '#0a1020'; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  g.fillStyle = f; g.fill(); g.strokeStyle = color; g.lineWidth = r * 0.055; g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, r * 0.87, -2.6, -0.5); g.stroke();
  g.shadowColor = color; g.shadowBlur = r * 0.3; g.fillStyle = g.strokeStyle = '#ffffff';
  icon(g, key, r * 0.5);
  g.restore();
}

/** The signs beside the names of the pages, drawn around (0,0). */
/** A bead of coloured light, or a flame. */
function bead(g: CanvasRenderingContext2D, x: number, y: number, r: number, [deep, pale]: [string, string], flame: boolean) {
  g.save(); g.translate(x, y);
  const halo = g.createRadialGradient(0, 0, 0, 0, 0, r * 1.5);
  halo.addColorStop(0, `${deep}aa`); halo.addColorStop(1, `${deep}00`);
  g.fillStyle = halo; g.beginPath(); g.arc(0, 0, r * 1.5, 0, 7); g.fill();
  const f = g.createRadialGradient(0, flame ? r * 0.45 : -r * 0.3, 0, 0, flame ? r * 0.3 : 0, r * (flame ? 1.35 : 1));
  f.addColorStop(0, '#ffffff'); f.addColorStop(0.28, pale); f.addColorStop(0.75, deep); f.addColorStop(1, `${deep}cc`);
  g.fillStyle = f; g.beginPath();
  if (flame) { g.moveTo(0, -r * 1.15); g.bezierCurveTo(r * 0.95, -r * 0.2, r * 0.85, r, 0, r); g.bezierCurveTo(-r * 0.9, r, -r * 0.85, r * 0.1, -r * 0.4, -r * 0.35); g.bezierCurveTo(-r * 0.35, r * 0.05, -r * 0.1, r * 0.05, 0, -r * 1.15); } else g.arc(0, 0, r, 0, 7);
  g.fill(); g.restore();
}
function padlock(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.save(); g.translate(x, y); g.fillStyle = g.strokeStyle = 'rgba(170,182,210,0.55)'; g.lineWidth = r * 0.26;
  g.beginPath(); g.arc(0, -r * 0.3, r * 0.52, Math.PI, 0); g.lineTo(r * 0.52, 0); g.moveTo(-r * 0.52, -r * 0.3); g.lineTo(-r * 0.52, 0); g.stroke();
  g.beginPath(); g.roundRect(-r * 0.85, -r * 0.1, r * 1.7, r * 1.2, r * 0.22); g.fill();
  g.fillStyle = '#141d38'; g.beginPath(); g.arc(0, r * 0.4, r * 0.2, 0, 7); g.fill(); g.fillRect(-r * 0.08, r * 0.4, r * 0.16, r * 0.38); g.restore();
}
function sign(g: CanvasRenderingContext2D, page: Page, r: number) {
  g.lineWidth = r * 0.17; g.lineCap = g.lineJoin = 'round';
  const path = (...p: number[]) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i] * r, p[i + 1] * r); };
  const ring = (x: number, y: number, q: number) => { g.beginPath(); g.arc(x * r, y * r, q * r, 0, 7); g.stroke(); };
  switch (page) {
    case 'play': path(-0.6, -0.9, 0.95, 0, -0.6, 0.9); g.closePath(); g.stroke(); break;
    case 'world': ring(0, 0, 0.95); g.beginPath(); g.ellipse(0, 0, r * 0.42, r * 0.95, 0, 0, 7); g.stroke(); path(-0.95, 0, 0.95, 0); g.stroke(); break;
    case 'powers': icon(g, 'fire', r); break;
    case 'town': path(-0.9, 0.9, -0.9, -0.1, 0, -0.9, 0.9, -0.1, 0.9, 0.9); g.closePath(); g.stroke(); path(-0.25, 0.9, -0.25, 0.25, 0.25, 0.25, 0.25, 0.9); g.stroke(); break;
    case 'wardrobe': path(-0.3, -0.85, -0.95, -0.4, -0.7, 0.1, -0.45, 0, -0.45, 0.9, 0.45, 0.9, 0.45, 0, 0.7, 0.1, 0.95, -0.4, 0.3, -0.85); g.stroke(); g.beginPath(); g.arc(0, -0.85 * r, 0.3 * r, 0, Math.PI); g.stroke(); break;
    case 'progress': g.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.44 : r; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.stroke(); break;
    case 'guide': path(0, -0.6, 0, 0.8); g.stroke(); path(0, -0.6, -0.95, -0.8, -0.95, 0.6, 0, 0.8, 0.95, 0.6, 0.95, -0.8, 0, -0.6); g.stroke(); break;
    case 'settings': ring(0, 0, 0.38); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; path(Math.cos(a) * 0.68, Math.sin(a) * 0.68, Math.cos(a) * 0.98, Math.sin(a) * 0.98); g.stroke(); } ring(0, 0, 0.68); break;
  }
}

/** Words in the middle, on two lines if they need them. */
function lines2(g: CanvasRenderingContext2D, s: string, x: number, y: number, w: number, step: number, k: Ink) {
  const all = s.split(' ');
  if (s.length < 38) { word(g, s, x, y, { ...k, max: w }); return; }
  let cut = 1;
  for (let i = 1; i < all.length; i++) if (Math.abs(all.slice(0, i).join(' ').length - s.length / 2) < Math.abs(all.slice(0, cut).join(' ').length - s.length / 2)) cut = i;
  word(g, all.slice(0, cut).join(' '), x, y, { ...k, max: w }); word(g, all.slice(cut).join(' '), x, y + step, { ...k, max: w });
}

/** The grade: a struck seal with a letter in it, a medal, or a cracked one. */
function seal(g: CanvasRenderingContext2D, x: number, y: number, what: string, color: string, medal: boolean, won: boolean) {
  const R = 128;
  g.save(); g.translate(x, y);
  const halo = g.createRadialGradient(0, 0, R * 0.6, 0, 0, R * 1.14); halo.addColorStop(0, `${color}66`); halo.addColorStop(1, `${color}00`);
  g.fillStyle = halo; g.beginPath(); g.arc(0, 0, R * 1.14, 0, 7); g.fill();
  // a toothed edge
  g.fillStyle = color; g.beginPath();
  for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2, q = R * (i % 2 ? 0.93 : 0.99); g.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
  g.closePath(); g.fill();
  const face = g.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.1, 0, 0, R * 0.95); face.addColorStop(0, '#33416e'); face.addColorStop(1, '#0b1226');
  g.fillStyle = face; g.beginPath(); g.arc(0, 0, R * 0.87, 0, 7); g.fill();
  g.strokeStyle = color; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, R * 0.78, 0, 7); g.stroke();
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; g.fillStyle = color; g.beginPath(); g.arc(Math.cos(a) * R * 0.825, Math.sin(a) * R * 0.825, 2.2, 0, 7); g.fill(); }
  if (medal) { star(g, 0, -16, 58, color); word(g, what, 0, 66, { size: 34, font: TITLE, weight: 400, space: 3, color, align: 'center', caps: true }); }
  else if (what) {
    const ink = g.createLinearGradient(0, -80, 0, 70); ink.addColorStop(0, '#ffffff'); ink.addColorStop(0.5, color); ink.addColorStop(1, '#fff6e0');
    g.font = `400 168px ${TITLE}`; g.textAlign = 'center'; g.letterSpacing = '0px'; g.shadowColor = color; g.shadowBlur = 24; g.fillStyle = ink; g.fillText(what, 0, 58); g.shadowBlur = 0;
  } else {
    // beaten: the seal is cracked across
    g.strokeStyle = won ? color : '#ff8a76'; g.lineWidth = 9; g.lineJoin = 'miter'; g.beginPath();
    for (const [px, py] of [[-30, -104], [8, -58], [-22, -22], [18, 14], [-14, 52], [22, 104]]) g.lineTo(px, py);
    g.stroke();
  }
  g.restore();
}
