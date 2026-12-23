import { TILE } from './atlas';
import type { Finish } from './gear';

/**
 * What can be won: outfits, finishes for the gauntlets, and colours for fire
 * and for magic. Each is earned by doing one particular thing, once.
 */
export type Slot = 'outfit' | 'finish' | 'fire' | 'magic';
/** Everything done so far, as far as it opens anything. `won`: the hardest difficulty each foe has been beaten on. */
export interface Deeds { won: Record<string, number>; best: Record<string, number>; stars: number; chapters: number; medals: number[]; built: number }
interface Any { id: string; name: string; says: string; how: string; swatch: [string, string]; when: (d: Deeds) => boolean }
export type Shoulders = 'cowl' | 'plates' | 'feathers' | 'shards';
export interface Garb extends Any { cloth: string; trim: string; inner: string; belt: string; over: string; eyes: string; shoulders: Shoulders; metal?: boolean }
export interface Metal extends Any { finish: Finish | null }
export interface Hue extends Any { color: string | null }

const always = () => true, beat = (who: string, level = 0) => (d: Deeds) => (d.won[who] ?? -1) >= level;
const NIGHTMARE = 4;

export const GARBS: Garb[] = [
  { id: 'traveler', name: 'Traveler', says: 'Wool, and a good belt. It has slept in barns.', how: 'Yours from the start', when: always, swatch: ['#8a6a48', '#3f7f86'], cloth: '#8a6a48', trim: '#4f98a0', inner: '#5d4630', belt: '#5a3a22', over: '#3f7680', eyes: '#ffd98a', shoulders: 'cowl' },
  { id: 'keeper', name: 'Keeper', says: 'Given by the people of the old village. Hanne did the stitching.', how: 'Finish the first chapter of the story', when: (d) => d.chapters >= 1, swatch: ['#2f6a45', '#e2b04a'], cloth: '#2f6a45', trim: '#e8b850', inner: '#1d4430', belt: '#6b4526', over: '#24563a', eyes: '#d8ff9a', shoulders: 'cowl' },
  { id: 'lakewatch', name: 'Lakewatch', says: 'It has never been dry, and it has never been cold.', how: 'Beat Maren', when: beat('maren'), swatch: ['#1f6f8c', '#d8f6f0'], cloth: '#1f6f8c', trim: '#dff8f2', inner: '#134a60', belt: '#2a4a58', over: '#8fdcf0', eyes: '#8ff0ff', shoulders: 'shards' },
  { id: 'warden', name: 'Stonewarden', says: 'Orrin wore one like it, before he was a hill himself.', how: 'Beat Orrin', when: beat('orrin'), swatch: ['#a8855a', '#6a6258'], cloth: '#a8855a', trim: '#e6c078', inner: '#6e5638', belt: '#4a3a28', over: '#9a9288', eyes: '#ffca70', shoulders: 'plates' },
  { id: 'cinderguard', name: 'Cinderguard', says: 'Cut from the banner of a king who no longer needs it.', how: 'Beat the Cinder King', when: beat('cinder'), swatch: ['#2a2226', '#ff8a3a'], cloth: '#33272b', trim: '#ff8c3a', inner: '#1c1416', belt: '#7a2c1a', over: '#5a4648', eyes: '#ff9a3a', shoulders: 'plates', metal: true },
  { id: 'stormcaller', name: 'Stormcaller', says: 'The dragon shed these. It knows you have them.', how: 'Beat the Storm Dragon', when: beat('dragon'), swatch: ['#3c3a86', '#e8e4ff'], cloth: '#3c3a86', trim: '#d8d0ff', inner: '#26245c', belt: '#5a4a8a', over: '#dfe4f6', eyes: '#c8b4ff', shoulders: 'feathers' },
  { id: 'archmage', name: 'Archmage of Emberfall', says: 'White, because by now nobody dares throw mud.', how: 'Finish the story', when: (d) => d.chapters >= 5, swatch: ['#f0eadc', '#f0bc4a'], cloth: '#efe8d8', trim: '#f2bc48', inner: '#b8ac94', belt: '#a8762c', over: '#fbf6ea', eyes: '#fff0c0', shoulders: 'feathers', metal: true },
  { id: 'nightmare', name: 'What Woke Up', says: 'You went where the bad dreams come from, and took its coat.', how: 'Beat any boss on Nightmare', when: (d) => ['colossus', 'serpent', 'dragon', 'cinder'].some((k) => beat(k, NIGHTMARE)(d)), swatch: ['#17121c', '#ff3a5a'], cloth: '#1f1826', trim: '#c8284a', inner: '#100c14', belt: '#4a1424', over: '#ff4a6a', eyes: '#ff3a4a', shoulders: 'shards' },
];

const steel = (tint: string, rim: string, leather: string): Finish => ({ tile: TILE.steel, tint, rim, leather });
export const METALS: Metal[] = [
  { id: 'forged', name: 'As forged', says: 'Each power has its own metal.', how: 'Yours from the start', when: always, swatch: ['#8a5a4a', '#ffb63c'], finish: null },
  { id: 'hill', name: 'Hillstone', says: 'Cut from the shin of a Colossus.', how: 'Beat the Colossus', when: beat('colossus'), swatch: ['#a89c8c', '#ff7a3a'], finish: { tile: TILE.crag, tint: '#d0c4b2', rim: '#ff8040', leather: '#5e4632', grain: 9 } },
  { id: 'lake', name: 'Lake silver', says: 'It is always a little wet.', how: 'Beat the Lake Serpent', when: beat('serpent'), swatch: ['#b8ccd6', '#3fb0c0'], finish: steel('#cfe4ee', '#38b4c4', '#2f5666') },
  { id: 'kiln', name: 'Kiln gold', says: 'Ashka says it suits you. She does not say that twice.', how: 'Beat Ashka', when: beat('ashka'), swatch: ['#e0a83a', '#7a2418'], finish: steel('#f0b440', '#a8301c', '#6a2a1c') },
  { id: 'glass', name: 'Windglass', says: 'So light that you check they are still there.', how: 'Beat Sael', when: beat('sael'), swatch: ['#dcd4ff', '#8a7ae0'], finish: { tile: TILE.ice, tint: '#e8e2ff', rim: '#8c7cf0', leather: '#6a6292', grain: 8 } },
  { id: 'duelist', name: 'Violet steel', says: 'Your Rival has the other pair.', how: 'Beat the Rival', when: beat('rival'), swatch: ['#7a4ab8', '#f0e0ff'], finish: steel('#8450c8', '#f2e4ff', '#3a2450') },
  { id: 'toymaker', name: 'Toymaker\'s brass', says: 'Every rivet is smaller than a grain of rice.', how: 'Score 3,000 in Tabletop, on any map', when: (d) => Math.max(0, ...Object.entries(d.best).filter(([k]) => k.startsWith('table')).map(([, n]) => n)) >= 3000, swatch: ['#c89048', '#2f7a5a'], finish: steel('#d89c50', '#2e8a64', '#3e5a48') },
  { id: 'champion', name: 'Champion\'s rose', says: 'For winning everything the wind had to offer.', how: 'Gold in three trials', when: (d) => d.medals.filter((m) => m === 0).length >= 3, swatch: ['#f0a8a0', '#ffe6b0'], finish: steel('#f4b0a4', '#ffe8b8', '#8a4a4a') },
  { id: 'night', name: 'Night iron', says: 'It does not shine. It listens.', how: 'Beat any master on Nightmare', when: (d) => ['ashka', 'maren', 'orrin', 'sael'].some((k) => beat(k, NIGHTMARE)(d)), swatch: ['#22202c', '#ff3a5a'], finish: steel('#2a2836', '#ff3c58', '#1c1820') },
];

export const FIRES: Hue[] = [
  { id: 'ember', name: 'Ember', says: 'Fire, the color of fire.', how: 'Yours from the start', when: always, swatch: ['#ff8a2a', '#ffe08a'], color: null },
  { id: 'cold', name: 'Cold fire', says: 'It burns just the same.', how: 'Score 3,000 in Golem Siege', when: (d) => (d.best.siege ?? 0) >= 3000, swatch: ['#2a8aff', '#c8ecff'], color: '#2480ff' },
  { id: 'fen', name: 'Fen fire', says: 'Lost travelers follow it.', how: 'Score 1,500 in Golems in the House', when: (d) => (d.best.haunt ?? 0) >= 1500, swatch: ['#38d858', '#e4ffc8'], color: '#2ce04c' },
  { id: 'witch', name: 'Witchfire', says: 'It leans toward whoever is lying.', how: 'Score 5,000 in Save the Village', when: (d) => (d.best.town ?? 0) >= 5000, swatch: ['#a03aff', '#f0d0ff'], color: '#9a30ff' },
  { id: 'rose', name: 'Rosefire', says: 'Sorrel lit the forge with it once, for a wedding.', how: 'Finish the fourth chapter of the story', when: (d) => d.chapters >= 4, swatch: ['#ff4a8a', '#ffd8e4'], color: '#ff3a80' },
  { id: 'sun', name: 'Sunfire', says: 'Nearly white. Look just beside it.', how: 'Win 35 stars in the story', when: (d) => d.stars >= 35, swatch: ['#ffd87a', '#ffffff'], color: '#ffd480' },
];
export const MAGICS: Hue[] = [
  { id: 'sky', name: 'As taught', says: 'Every spell in its own color.', how: 'Yours from the start', when: always, swatch: ['#5aa8ff', '#ff9ae0'], color: null },
  { id: 'gold', name: 'Lamplight', says: 'Corvin keeps one like it in the lighthouse.', how: 'Finish the second chapter of the story', when: (d) => d.chapters >= 2, swatch: ['#ffc040', '#fff0c8'], color: '#ffb830' },
  { id: 'jade', name: 'Jade', says: 'It hums, very quietly, when it rains.', how: 'Put up eight things in the town', when: (d) => d.built >= 8, swatch: ['#30d898', '#d8fff0'], color: '#28dc94' },
  { id: 'rosy', name: 'First light', says: 'The color of the sky the morning they came.', how: 'Any medal in all six trials', when: (d) => d.medals.length >= 6 && d.medals.every((m) => m < 3), swatch: ['#ff7ab0', '#ffe0ec'], color: '#ff68a8' },
  { id: 'blood', name: 'Red moon', says: 'Nobody taught you this.', how: 'Beat all four masters', when: (d) => ['ashka', 'maren', 'orrin', 'sael'].every((k) => beat(k)(d)), swatch: ['#ff3040', '#ffc8c0'], color: '#ff2838' },
];
export const SLOTS: { id: Slot; name: string; what: string; list: Any[] }[] = [
  { id: 'outfit', name: 'Outfit', what: 'New outfit', list: GARBS }, { id: 'finish', name: 'Gauntlets', what: 'New gauntlets', list: METALS }, { id: 'fire', name: 'Fire', what: 'New color of fire', list: FIRES }, { id: 'magic', name: 'Magic', what: 'New color of magic', list: MAGICS },
];

/** What has been won and what is worn, kept between visits. */
export class Wardrobe {
  readonly worn: Record<Slot, string> = { outfit: 'traveler', finish: 'forged', fire: 'ember', magic: 'sky' };
  private owned = new Set<string>();
  /** Won, and not looked at yet. */
  readonly news = new Set<string>();
  /** Something else was put on. */
  onChange: (slot: Slot) => void = () => {};

  constructor() {
    try {
      const w = JSON.parse(localStorage.getItem('staffcraft.worn') ?? '{}'), o = JSON.parse(localStorage.getItem('staffcraft.unlocked') ?? '[]');
      if (Array.isArray(o)) for (const id of o) this.owned.add(String(id));
      for (const s of SLOTS) if (typeof w[s.id] === 'string' && s.list.some((x) => x.id === w[s.id])) this.worn[s.id] = w[s.id];
    } catch { /* what they came in, then */ }
  }
  private keep() { try { localStorage.setItem('staffcraft.worn', JSON.stringify(this.worn)); localStorage.setItem('staffcraft.unlocked', JSON.stringify([...this.owned])); } catch { /* private browsing */ } }

  has(slot: Slot, id: string) { return this.owned.has(`${slot}.${id}`); }
  /** Goes through everything done so far. Returns what has just been won. Once won, it stays won. */
  check(d: Deeds): { slot: Slot; what: string; name: string; color: string }[] {
    const won: { slot: Slot; what: string; name: string; color: string }[] = [];
    for (const s of SLOTS) for (const x of s.list) if (!this.has(s.id, x.id) && x.when(d)) { this.owned.add(`${s.id}.${x.id}`); if (x.when !== always) { this.news.add(`${s.id}.${x.id}`); won.push({ slot: s.id, what: s.what, name: x.name, color: '#ffe2a0' }); } }
    this.keep();
    return won;
  }
  wear(slot: Slot, id: string) {
    if (!this.has(slot, id) || this.worn[slot] === id) return false;
    this.worn[slot] = id;
    this.keep();
    this.onChange(slot);
    return true;
  }
  get garb() { return GARBS.find((g) => g.id === this.worn.outfit) ?? GARBS[0]; }
  get metal() { return METALS.find((g) => g.id === this.worn.finish) ?? METALS[0]; }
  hue(what: 'fire' | 'magic') { return (what === 'fire' ? FIRES : MAGICS).find((g) => g.id === this.worn[what])?.color ?? null; }
  /** For the menu: everything there is, and which of it is yours. */
  get list() { return SLOTS.map((s) => ({ id: s.id, name: s.name, items: s.list.map((x) => ({ id: x.id, name: x.name, says: x.says, how: x.how, swatch: x.swatch, have: this.has(s.id, x.id), on: this.worn[s.id] === x.id, fresh: this.news.has(`${s.id}.${x.id}`) })) })); }
}
