/**
 * The books of a town that grows: what is in the storehouse, who lives there,
 * who works where and what that makes each minute. Nothing in here knows about
 * pictures or hands, so the whole of it can be run on its own to see how long a
 * town takes (see `tools/stead.ts`).
 *
 * Wheat is ground to flour and flour is baked to bread; ore is forged to tools,
 * and tools make every other trade quicker. People come when there is a bed and
 * bread for them, and each grown one picks the work the town is shortest of.
 * What is built takes a while to go up, and can be made bigger twice over.
 * Nobody ever starves or leaves: a hungry town only stops growing.
 */
import { perkOf, before, PERKS, rankOf, type PerkId } from './perks.ts';

export type Good = 'wheat' | 'flour' | 'bread' | 'eggs' | 'milk' | 'fish' | 'wood' | 'planks' | 'stone' | 'ore' | 'tools' | 'wool' | 'coins';
export const GOODS: Good[] = ['bread', 'wheat', 'flour', 'eggs', 'milk', 'fish', 'wood', 'planks', 'stone', 'ore', 'tools', 'wool', 'coins'];
export const GOOD_NAME: Record<Good, string> = { wheat: 'Wheat', flour: 'Flour', bread: 'Bread', eggs: 'Eggs', milk: 'Milk', fish: 'Fish', wool: 'Wool', planks: 'Planks', wood: 'Wood', stone: 'Stone', ore: 'Ore', tools: 'Tools', coins: 'Coins' };
export type Stock = Partial<Record<Good, number>>;
/** What magic does a place of work good: rain, fire, wind or a blow of earth. */
export type Help = 'rain' | 'fire' | 'wind' | 'earth';

export interface Role {
  cost: Stock;
  /** The ring of land that has to be open before it can be built. */
  ring: number;
  beds?: number;
  jobs?: number;
  /** What one pair of hands uses and makes in a minute. */
  uses?: Stock; makes?: Stock;
  /** How much more the storehouse holds. */
  store?: number;
  /** What the keeper of it sells out of the storehouse, how much of it one pair of hands sells in a minute, and how much more than the usual price they get. */
  sells?: { goods: Good[]; rate: number; mark: number };
  /** What it is called here, if not what it is called in the box. */
  name?: string;
  /** How much nicer the town is for it. */
  charm?: number;
  /** Each one costs this much more than the last. */
  steep?: number;
  help?: Help;
  what: string;
}
/** What every building is for, by the name of its kit. */
export const ROLES: Record<string, Role> = {
  cottage: { cost: { wood: 20 }, ring: 1, beds: 4, steep: 1.16, what: 'Home for 4' },
  tall: { cost: { wood: 70, stone: 50 }, ring: 2, beds: 8, steep: 1.17, what: 'Home for 8' },
  field: { cost: { wood: 12 }, ring: 1, jobs: 2, makes: { wheat: 4 }, steep: 1.2, help: 'rain', what: 'Grows wheat' },
  lodge: { cost: { wood: 10 }, ring: 1, jobs: 2, makes: { wood: 3 }, steep: 1.35, help: 'wind', what: 'Cuts wood' },
  hens: { cost: { wood: 35 }, ring: 1, jobs: 1, uses: { wheat: 1.5 }, makes: { eggs: 4 }, steep: 1.4, help: 'rain', what: 'Hens lay eggs' },
  quarry: { cost: { wood: 45 }, ring: 1, jobs: 3, makes: { stone: 2 }, steep: 1.4, help: 'earth', what: 'Cuts stone' },
  windmill: { cost: { wood: 60, stone: 40 }, ring: 2, jobs: 2, uses: { wheat: 9 }, makes: { flour: 9 }, steep: 1.5, help: 'wind', what: 'Wheat to flour' },
  bakery: { cost: { wood: 50, stone: 45 }, ring: 2, jobs: 2, uses: { flour: 6 }, makes: { bread: 9 }, steep: 1.4, help: 'fire', what: 'Flour to bread' },
  sawmill: { cost: { wood: 80, stone: 50 }, ring: 2, jobs: 2, uses: { wood: 3 }, makes: { planks: 1.8 }, steep: 1.5, help: 'wind', what: 'Wood to planks' },
  dairy: { cost: { wood: 90, stone: 20 }, ring: 2, jobs: 1, uses: { wheat: 2 }, makes: { milk: 5 }, steep: 1.45, help: 'rain', what: 'Cows give milk' },
  fold: { cost: { wood: 120, stone: 30 }, ring: 3, jobs: 1, makes: { wool: 2.4 }, steep: 1.45, help: 'rain', what: 'Sheep give wool' },
  dock: { cost: { wood: 110, planks: 30 }, ring: 3, jobs: 2, makes: { fish: 3.5 }, steep: 1.5, help: 'rain', what: 'Fish from the brook' },
  stall: { cost: { wood: 30 }, ring: 1, jobs: 1, sells: { goods: ['bread', 'fish', 'milk', 'eggs', 'wheat'], rate: 4, mark: 1 }, steep: 1.4, what: 'Sells spare food for coins' },
  shop: { name: 'General store', cost: { wood: 80, stone: 40 }, ring: 2, jobs: 2, sells: { goods: ['tools', 'wool', 'planks', 'flour', 'stone', 'wood'], rate: 4, mark: 1.1 }, steep: 1.45, what: 'Sells spare goods for coins' },
  tavern: { cost: { wood: 110, stone: 70 }, ring: 2, jobs: 2, sells: { goods: ['bread', 'fish', 'milk'], rate: 4, mark: 1.8 }, charm: 3, steep: 1.6, what: 'Serves food at a good price' },
  post: { cost: { wood: 180, stone: 120, coins: 150 }, ring: 3, jobs: 2, steep: 1.8, what: 'Caravans buy in bulk' },
  barn: { cost: { wood: 90, stone: 30 }, ring: 2, store: 250, steep: 1.6, what: 'Stores more' },
  tower: { cost: { stone: 160, wood: 60 }, ring: 2, steep: 1.5, charm: 1, what: 'Guards the town' },
  mine: { cost: { wood: 140, stone: 160 }, ring: 3, jobs: 3, makes: { ore: 1.5 }, steep: 1.5, help: 'earth', what: 'Digs ore' },
  smithy: { cost: { wood: 90, stone: 140 }, ring: 3, jobs: 2, uses: { ore: 2 }, makes: { tools: 1 }, steep: 1.5, help: 'fire', what: 'Ore to tools' },
  inn: { cost: { wood: 220, stone: 200, coins: 150 }, ring: 3, jobs: 3, beds: 4, sells: { goods: ['bread', 'fish', 'eggs'], rate: 2, mark: 2.6 }, charm: 6, steep: 1.8, what: 'Beds, and guests who pay well' },
  chapel: { cost: { stone: 600, wood: 300, coins: 500, tools: 20 }, ring: 4, charm: 20, steep: 3, what: 'Everyone is glad of it' },
  wall: { cost: { stone: 40 }, ring: 2, steep: 1.02, what: 'Keeps golems out' },
  gate: { cost: { stone: 120, wood: 40 }, ring: 2, steep: 1.1, charm: 1, what: 'A way through a wall' },
  tree: { cost: { coins: 4 }, ring: 1, charm: 0.5, steep: 1.03, what: 'Shade' },
  fence: { cost: { wood: 4 }, ring: 1, charm: 0.2, steep: 1.01, what: 'Tidy' },
  lamp: { cost: { coins: 12 }, ring: 1, charm: 1, steep: 1.05, what: 'Light at night' },
  cart: { cost: { wood: 14 }, ring: 1, charm: 0.5, steep: 1.05, what: 'For show' },
  bench: { cost: { wood: 8 }, ring: 1, charm: 1, steep: 1.05, what: 'A place to sit' },
  hay: { cost: { wheat: 12 }, ring: 1, charm: 0.3, steep: 1.02, what: 'For show' },
};
/** How far out each ring of land goes, and what the next one asks for. */
export const RINGS = [
  { r: 15, folk: 0, coins: 0 },
  { r: 21, folk: 6, coins: 50 },
  { r: 27, folk: 22, coins: 500 },
  { r: 33, folk: 45, coins: 5000 },
  { r: 40, folk: 70, coins: 22000 },
  { r: 48, folk: 100, coins: 80000 },
];
/** A town this big is a town. */
export const FULL = 130;
/** What a market stall gives for ten of something, and asks for ten. */
export const PRICE: Partial<Record<Good, [sell: number, buy: number]>> = { wheat: [4, 12], flour: [6, 16], bread: [9, 24], eggs: [8, 22], milk: [9, 24], fish: [11, 28], wool: [18, 48], planks: [14, 36], wood: [6, 16], stone: [9, 24], ore: [12, 32], tools: [45, 120] };
/** What one of something fetches in a shop. */
export const VALUE: Record<Good, number> = { wheat: 0.6, flour: 0.8, bread: 1.2, eggs: 1.1, milk: 1.2, fish: 1.5, wool: 2.4, planks: 1.8, wood: 0.8, stone: 1.2, ore: 1.6, tools: 6, coins: 0 };
export const FOOD: Good[] = ['bread', 'eggs', 'milk', 'fish', 'wheat'];
/** What can be eaten as it is. (Wheat has to do as porridge.) */
const MEALS: Good[] = ['bread', 'eggs', 'milk', 'fish'];
/** How much more a building does at each of its three levels, and how many more beds are in it. */
export const TOP = 3, POWER = [0, 1, 1.6, 2.4], ROOMIER = [0, 1, 1.5, 2];
/** Can it be made bigger? */
export const grows = (r: Role) => !!(r.jobs || r.beds || r.store);
/** Hurried along with magic, building goes this much quicker. */
const HURRY = 6;
const EXTRA: Partial<Record<Good, PerkId>> = { wood: 'axes', planks: 'axes', stone: 'backs', ore: 'backs', flour: 'master', bread: 'master', tools: 'master', wheat: 'green', eggs: 'green', milk: 'green', wool: 'green', fish: 'green' };
/** Of everything sold, this much more is left on the counter for whoever picks it up, and how much of it can lie there. */
const TIPS = 0.2, POT = 60;
/** Seconds between caravans, and how much of each thing they take. */
export const CARAVAN = 330, LOAD = 45;

const EAT = 0.4, PORRIDGE = 2, WEAR = 0.012, SHARP = 1.5, HUNGRY = 0.55, HELPED = 2, HELP_FOR = 180;
const AWAY_MOST = 2 * 3600, AWAY_SHARE = 0.5;
const GIVEN = ['Ansel', 'Brida', 'Cael', 'Dessa', 'Edric', 'Fira', 'Garrick', 'Hesper', 'Idony', 'Joss', 'Kerra', 'Lorne', 'Mabyn', 'Nell', 'Osric', 'Perrin', 'Quenna', 'Rafe', 'Senna', 'Tobin', 'Ula', 'Varn', 'Wilda', 'Yarrow', 'Zeb', 'Alys', 'Bram', 'Cora', 'Dunstan', 'Elowen', 'Finch', 'Greta', 'Hob', 'Isolt', 'Jory', 'Kit', 'Linnet', 'Merrick', 'Nan', 'Orla', 'Piers', 'Rosen', 'Silas', 'Tegan', 'Wat', 'Maud', 'Ned', 'Gwen', 'Col', 'Hild'];
const HOUSES = ['Alder', 'Thorn', 'Marsh', 'Hale', 'Fenwick', 'Dunn', 'Kettle', 'Rowan', 'Sedge', 'Tolley', 'Wick', 'Barrow', 'Combe', 'Larch', 'Mott', 'Pell', 'Quill', 'Reeve', 'Stott', 'Varley', 'Ashdown', 'Brock', 'Cobb', 'Drake', 'Eldon', 'Furze', 'Gorse', 'Hythe', 'Ings', 'Joll', 'Knapp', 'Loam', 'Moss', 'Nettle', 'Oxley', 'Pike', 'Rudd', 'Sorrel', 'Teasel', 'Yew'];
const TEMPERS = ['merry', 'shy', 'cross', 'brave'] as const;
const hash = (n: number) => { let a = Math.imul(n + 1, 0x9e3779b1); a ^= a >>> 15; a = Math.imul(a, 0x85ebca6b); a ^= a >>> 13; a = Math.imul(a, 0xc2b2ae35); return ((a ^ (a >>> 16)) >>> 0) / 4294967296; };

/** Somebody who lives here. Who they are follows from the order they came in, so only how well they like you has to be kept. */
export interface Soul { index: number; name: string; house: string; family: number; temper: (typeof TEMPERS)[number]; child: boolean; job: Site | null; home: Site | null }
/** One thing that stands in the town. `key` is whatever the builder knows it by. */
export interface Site {
  key: object; kit: string; role: Role; hands: number; help: number; down: boolean;
  /** How far it has been built up (0: not at all yet), and the seconds of building still to do, out of how many. `hurry`: magic is at work on it. */
  level: number; left: number; span: number; hurry: number;
  /** Coins lying on the counter, and what it brings in or makes in a minute, lately. */
  pot: number; pace: number;
}
interface Kept { v: 2; at: number; goods: Record<Good, number>; folk: number; ring: number; raids: boolean; hearts: number[]; done: number; played: number; sold: number; lesson: number; goals: string[]; pin: string; tips: string[]; caravan: number; ranked?: number; perks?: PerkId[] }

export const familyOf = (index: number) => { let f = 0, n = 0; for (;;) { const size = 2 + Math.floor(hash(f * 7 + 3) * 3); if (index < n + size) return { family: f, first: n, size }; n += size; f++; } };
export function soul(index: number): Soul {
  const { family, first } = familyOf(index), k = index - first;
  return { index, family, name: GIVEN[(Math.floor(hash(family * 13 + 1) * GIVEN.length) + k * 17) % GIVEN.length], house: HOUSES[family % HOUSES.length], temper: TEMPERS[Math.floor(hash(index * 5 + 2) * 4)], child: k >= 2, job: null, home: null };
}

export class Stead {
  goods: Record<Good, number> = { wheat: 0, flour: 0, bread: 40, eggs: 0, milk: 0, fish: 0, wood: 45, planks: 0, stone: 0, ore: 0, tools: 0, wool: 0, coins: 0 };
  /** What came in and went out over the last minute or so, a minute. */
  flow: Record<Good, number> = { wheat: 0, flour: 0, bread: 0, eggs: 0, milk: 0, fish: 0, wood: 0, planks: 0, stone: 0, ore: 0, tools: 0, wool: 0, coins: 0 };
  folk: Soul[] = [];
  sites: Site[] = [];
  ring = 1;
  raids = true;
  /** How well each of them likes you. */
  hearts: number[] = [];
  /** Small jobs done for them. */
  done = 0;
  /** Coins ever earned by selling. */
  sold = 0;
  /** How far the mayor has got with showing the player round (-1: all of it), the goals that were reached, the one that was picked, and the tips that were given. */
  lesson = 0;
  goals: string[] = [];
  pin = '';
  tips: string[] = [];
  /** The highest rank that has been celebrated, and the bonuses that were bought. */
  ranked = 0;
  perks: PerkId[] = [];
  /** Something is finished: built, or made bigger. */
  onRaised: (s: Site) => void = () => {};
  /** Seconds until the next caravan. */
  caravan = CARAVAN * 0.4;
  onCaravan: (took: Stock, coins: number, at: Site) => void = () => {};
  /** Seconds played in this town. */
  played = 0;
  /** What was made while nobody was looking, to be told once. */
  news: { secs: number; got: Stock; came: number } | null = null;
  onArrive: (who: Soul[]) => void = () => {};
  private key: string;
  private due = 30;
  private shuffle = 0;
  private dirty = 0;
  private fresh = true;

  constructor(key = 'staffcraft.stead.2') { this.key = key; }

  // ---------------------------------------------------------------- what stands

  /** Tells the books what stands in the town now. Help that was given stays where it was given. */
  survey(items: { key: object; kit: string; level?: number; left?: number }[]) {
    const old = new Map(this.sites.map((s) => [s.key, s]));
    this.sites = items.filter((i) => ROLES[i.kit]).map((i) => old.get(i.key) ?? { key: i.key, kit: i.kit, role: ROLES[i.kit], hands: 0, help: 0, down: false, pot: 0, pace: 0, level: i.level ?? 1, left: i.left ?? 0, span: i.left ? Math.max(i.left, this.spell(i.kit, i.level ?? 1)) : 0, hurry: 0 });
    this.shuffle = 0;
    this.lodge();
  }
  count(kit: string) { return this.sites.reduce((n, s) => n + (s.kit === kit ? 1 : 0), 0); }
  /** How many of these are finished. */
  ready(kit: string) { return this.sites.reduce((n, s) => n + (s.kit === kit && s.level > 0 ? 1 : 0), 0); }
  bedsIn(s: Site) { return Math.round((s.role.beds ?? 0) * ROOMIER[s.level]); }
  get beds() { return this.sites.reduce((n, s) => n + (s.down ? 0 : this.bedsIn(s)), 0); }
  get room() { return 220 + (this.can('cellar') ? 300 : 0) + this.sites.reduce((n, s) => n + (s.role.store ?? 0) * POWER[s.level], 0); }
  /** Everything there is to eat, in meals. */
  get larder() { return MEALS.reduce((n, g) => n + this.goods[g], 0) + this.goods.wheat / PORRIDGE; }
  /** How many kinds of food there are enough of to go round. */
  get table() { return MEALS.reduce((n, g) => n + (this.goods[g] > Math.max(3, this.folk.length * 0.4) ? 1 : 0), 0); }
  get charm() { return this.sites.reduce((n, s) => n + (s.level > 0 ? s.role.charm ?? 0 : 0), 0) + this.done * 0.5 + Math.max(0, this.table - 1) * 4; }
  get radius() { return RINGS[this.ring - 1].r; }
  get next() { return RINGS[this.ring] ?? null; }
  get grown() { return this.folk.reduce((n, p) => n + (p.child ? 0 : 1), 0); }
  get full() { return this.folk.length >= FULL; }

  /** What the next one of these costs. */
  cost(kit: string): Stock {
    const r = ROLES[kit], k = Math.pow(r.steep ?? 1, this.count(kit)), out: Stock = {};
    // the first cottage of all is a present
    if (kit === 'cottage' && !this.count('cottage')) return {};
    for (const g of GOODS) if (r.cost[g]) out[g] = Math.round(r.cost[g]! * k);
    return out;
  }
  has(c: Stock) { return GOODS.every((g) => this.goods[g] >= (c[g] ?? 0) - 1e-6); }
  /** Why it cannot be built yet, or nothing. */
  bar(kit: string): string | null {
    const r = ROLES[kit];
    if (r.ring > this.ring) return 'Needs more land';
    const c = this.cost(kit), short = GOODS.find((g) => this.goods[g] < (c[g] ?? 0));
    return short ? `Needs ${Math.ceil(c[short]! - this.goods[short])} more ${GOOD_NAME[short].toLowerCase()}` : null;
  }
  pay(c: Stock) { if (!this.has(c)) return false; for (const g of GOODS) this.goods[g] -= c[g] ?? 0; this.dirty = 0; return true; }
  give(c: Stock) { for (const g of GOODS) if (c[g]) this.goods[g] = g === 'coins' ? this.goods[g] + c[g]! : Math.max(this.goods[g], Math.min(this.room, this.goods[g] + c[g]!)); }
  /** Taking one down gives back half of what the last one cost, and of what was built on to it. */
  back(kit: string, level = 1): Stock {
    const r = ROLES[kit], k = (Math.pow(r.steep ?? 1, Math.max(0, this.count(kit) - 1)) + (level > 1 ? 1.4 : 0) + (level > 2 ? 2.8 : 0)) * 0.5, out: Stock = {};
    for (const g of GOODS) if (r.cost[g]) out[g] = Math.floor(r.cost[g]! * k);
    return out;
  }
  /** More land, if the town is big and rich enough for it. */
  canGrow() { const n = this.next; return !!n && this.folk.length >= n.folk && this.goods.coins >= n.coins; }
  grow() { const n = this.next; if (!n || !this.canGrow()) return false; this.goods.coins -= n.coins; this.ring++; this.save(); return true; }

  // ---------------------------------------------------------------- building

  /** How long it takes to put up, or to make bigger: 10 seconds to a minute. */
  private spell(kit: string, level: number) { const c = ROLES[kit].cost, all = GOODS.reduce((n, g) => n + (c[g] ?? 0), 0); return Math.min(60, (9 + all / 8) * (level > 0 ? 1.4 : 1)) / (this.can('quick') ? 2 : 1); }
  /** Work begins on something new. (Things for show are put down as they are.) */
  begin(kit: string) { const r = ROLES[kit]; return grows(r) || ['chapel', 'tower', 'wall', 'gate'].includes(kit) ? { level: 0, left: this.spell(kit, 0) } : { level: 1, left: 0 }; }
  /** What the next level of it costs, or nothing if there is none. */
  bigger(s: Site): Stock | null {
    if (!grows(s.role) || s.level < 1 || s.level >= TOP || s.left > 0) return null;
    const c = s.role.cost, all = (c.wood ?? 0) + (c.stone ?? 0) + (c.planks ?? 0), k = s.level === 1 ? 1.4 : 2.8, out: Stock = {};
    for (const g of GOODS) if (c[g]) out[g] = Math.round(c[g]! * k);
    out.planks = (out.planks ?? 0) + Math.round(10 + all * (s.level === 1 ? 0.2 : 0.5));
    if (s.level === 2) { out.coins = (out.coins ?? 0) + Math.round((60 + all) * 10); out.tools = Math.round(4 + all / 40); }
    return out;
  }
  enlarge(s: Site) { const c = this.bigger(s); if (!c || !this.pay(c)) return false; s.left = s.span = this.spell(s.kit, s.level); return true; }
  private raise(dt: number) {
    for (const s of this.sites) {
      if (s.left <= 0) continue;
      s.hurry = Math.max(0, s.hurry - dt);
      s.left -= dt * (s.hurry > 0 ? HURRY : 1);
      if (s.left > 0) continue;
      s.left = 0; s.level++;
      this.lodge(); this.shuffle = 0; this.dirty = 99;
      this.onRaised(s);
    }
  }

  // ---------------------------------------------------------------- how far it has come

  can(p: PerkId) { return this.perks.includes(p); }
  /** Seals the town has been given: for ranks, for land, and for goals. */
  get seals() { return this.ranked * 2 + this.ring - 1 + Math.floor(this.goals.length / 3); }
  get spare() { return this.seals - this.perks.reduce((n, p) => n + perkOf(p).cost, 0); }
  /** Why a bonus cannot be had yet, or nothing. */
  shut(id: PerkId): string | null { const p = perkOf(id), b = before(p); return b && !this.can(b.id) ? `After ${b.name}` : p.cost > this.spare ? `Needs ${p.cost} seal${p.cost > 1 ? 's' : ''}` : null; }
  learn(id: PerkId) { if (this.can(id) || this.shut(id)) return false; this.perks.push(id); this.save(); return true; }
  /** A rank that has been reached and not been celebrated yet. */
  promote() { const r = rankOf(this.folk.length); if (r <= this.ranked) return 0; this.ranked = r; this.save(); return r; }

  // ---------------------------------------------------------------- who lives and works here

  /** Everybody has a bed in a house, a family to a house where there is room. */
  private lodge() {
    const homes = this.sites.filter((s) => s.role.beds && s.level > 0 && !s.down), left = homes.map((h) => this.bedsIn(h));
    let h = 0;
    for (const p of this.folk) {
      const kin = this.folk[familyOf(p.index).first];
      if (kin !== p && kin?.home && left[homes.indexOf(kin.home)] > 0) { p.home = kin.home; left[homes.indexOf(kin.home)]--; continue; }
      while (h < homes.length && left[h] <= 0) h++;
      p.home = homes[h] ?? null;
      if (p.home) left[h]--;
    }
  }
  /** How much of something the shops leave in the storehouse: enough to eat, and enough to build with. */
  keep(g: Good) { return g === 'coins' ? 0 : g === 'wool' ? 0 : FOOD.includes(g) || g === 'flour' ? Math.min(this.room * 0.6, this.folk.length * (g === 'bread' || g === 'wheat' ? 4 : 2)) : g === 'tools' ? 4 + this.folk.length * 0.3 : this.room * 0.6; }
  /** What a shop sells next: of the things it deals in, the dearest that can be spared. */
  private ware(s: Site): Good | null { let best: Good | null = null; for (const g of s.role.sells!.goods) if (this.goods[g] > this.keep(g) + 0.5 && (!best || VALUE[g] > VALUE[best])) best = g; return best; }
  /** How badly the town wants more of something: 0 is plenty. */
  private want(g: Good) {
    const n = Math.max(4, this.folk.length);
    const enough = g === 'bread' || g === 'wheat' ? n * 6 : g === 'flour' ? n * 3 : FOOD.includes(g) ? n * 5 : g === 'tools' ? n * 0.5 : g === 'wool' ? this.room * 0.4 : this.room * 0.8;
    return Math.max(0, 1 - this.goods[g] / Math.min(this.room, enough)) * (g === 'bread' || g === 'wheat' || g === 'flour' ? 1.6 : 1);
  }
  /** Each grown one picks the work the town is shortest of. Whoever has work that is still wanted keeps it. */
  private hire() {
    const open: { s: Site; w: number }[] = [];
    for (const s of this.sites) {
      s.hands = 0;
      if (!s.role.jobs || s.down || s.level < 1) continue;
      if (s.role.sells || s.kit === 'post') { const w = s.kit === 'post' || this.ware(s) ? 0.42 : 0.03; for (let k = 0; k < s.role.jobs; k++) open.push({ s, w: w - k * 0.12 }); continue; }
      const made = GOODS.find((g) => s.role.makes?.[g])!, fed = !s.role.uses || GOODS.every((g) => !s.role.uses![g] || this.goods[g] > 1);
      // (nobody grinds flour that nobody can bake; otherwise spare hands do what there is to do, until the storehouse is full)
      const spare = this.goods[made] < this.room - 1 ? 0.02 : 0;
      const w = (made === 'flour' && !this.sites.some((o) => o.kit === 'bakery' && o.level > 0 && !o.down) ? 0 : Math.max(spare, this.want(made) * (fed ? 1 : 0.2))) + (made === 'wheat' && this.larder < this.folk.length * 1.5 ? 2 : 0);
      for (let k = 0; k < s.role.jobs; k++) open.push({ s, w: w - k * 0.04 });
    }
    open.sort((a, b) => b.w - a.w);
    const taken = open.filter((o) => o.w > 0).slice(0, this.grown), need = new Map<Site, number>();
    for (const o of taken) need.set(o.s, (need.get(o.s) ?? 0) + 1);
    const idle: Soul[] = [];
    for (const p of this.folk) {
      if (p.child) { p.job = null; continue; }
      const n = p.job ? need.get(p.job) ?? 0 : 0;
      if (p.job && n > 0) { need.set(p.job, n - 1); p.job.hands++; } else idle.push(p);
    }
    for (const [s, n] of need) for (let k = 0; k < n; k++) { const p = idle.shift(); if (!p) break; p.job = s; s.hands++; }
    for (const p of idle) p.job = null;
  }
  /** The next family down the road, if there is room for all of them. */
  private arrive() {
    const { size } = familyOf(this.folk.length);
    if (this.folk.length + size > this.beds || this.larder < (this.folk.length + size) * 1.5) return 0;
    const came: Soul[] = [];
    for (let k = 0; k < size; k++) { const p = soul(this.folk.length); this.folk.push(p); came.push(p); }
    this.lodge(); this.shuffle = 0;
    this.onArrive(came);
    return size;
  }

  // ---------------------------------------------------------------- time

  /** Magic done to a place of work: it goes twice as well for a while. True if it was the kind that helps. */
  help(key: object, kind: Help) {
    const s = this.sites.find((o) => o.key === key);
    if (!s || s.role.help !== kind || s.down || s.level < 1) return false;
    s.help = this.helpFor;
    return true;
  }
  get helpFor() { return HELP_FOR * (this.can('kind') ? 2 : 1); }
  /** The next family sets out sooner. */
  soon(secs: number) { this.due = Math.min(this.due, secs); }
  /** Somebody picks up what lies on the counter. */
  grab(s: Site) { const n = Math.round(s.pot); s.pot = 0; this.goods.coins += n; this.dirty = 0; return n; }
  /** `seen`: somebody is playing. (While nobody is, time only goes slower: see `load`.) */
  tick(dt: number, seen = true) {
    if (this.fresh) { this.fresh = false; this.hire(); }
    const m = dt / 60, g = this.goods, before = { ...g }, n = this.folk.length;
    if (seen) this.played += dt;
    this.raise(dt);
    // --- eating: some of everything there is, or porridge if there is nothing
    let hunger = n * EAT * m;
    const all = MEALS.reduce((k, o) => k + g[o], 0), eaten = Math.min(all, hunger);
    if (all > 0) for (const o of MEALS) g[o] = Math.max(0, g[o] - (eaten * g[o]) / all);
    hunger -= eaten;
    const meal = Math.min(g.wheat, hunger * PORRIDGE); g.wheat -= meal; hunger -= meal / PORRIDGE;
    const fed = n === 0 || hunger < n * EAT * m * 0.5 ? 1 : HUNGRY;
    // --- work
    const sharp = g.tools > 0.5 ? SHARP : 1;
    const ease = Math.min(1, dt / 15);
    const tips = this.can('tips') ? 2 : 1;
    let busy = 0;
    for (const s of this.sites) {
      s.help = Math.max(0, s.help - dt);
      if (!s.hands || s.down || s.level < 1) { s.pace += (0 - s.pace) * ease; continue; }
      const pull = s.hands * m * fed * sharp * (s.help > 0 ? HELPED : 1) * POWER[s.level];
      let came = 0;
      if (s.role.sells) {
        // --- over the counter
        const w = this.ware(s);
        if (w) {
          const q = Math.min(pull * s.role.sells.rate, g[w] - this.keep(w));
          came = q * VALUE[w] * s.role.sells.mark * (this.can('fair') ? 1.15 : 1) * (this.can('famed') ? 1.25 : 1);
          g[w] -= q; g.coins += came; this.sold += came;
          if (seen) s.pot = Math.min(POT * tips, s.pot + came * TIPS * tips);
          busy += s.hands;
        }
      } else if (s.role.makes) {
        let q = pull;
        for (const u of GOODS) if (s.role.uses?.[u]) q = Math.min(q, g[u] / s.role.uses[u]!);
        const more = (o: Good) => s.role.makes![o]! * (EXTRA[o] && this.can(EXTRA[o]!) ? 1.25 : 1);
        for (const o of GOODS) if (s.role.makes[o]) q = Math.min(q, Math.max(0, this.room - g[o]) / more(o));
        if (q > 0) {
          for (const u of GOODS) if (s.role.uses?.[u]) g[u] -= q * s.role.uses[u]!;
          for (const o of GOODS) if (s.role.makes[o]) { came = q * more(o); g[o] += came; }
          busy += s.hands;
        }
      }
      s.pace += (came / Math.max(m, 1e-9) - s.pace) * ease;
    }
    if (sharp > 1) g.tools = Math.max(0, g.tools - busy * WEAR * m);
    // --- a caravan comes to the trading post, and takes what there is most of
    const post = this.sites.find((s) => s.kit === 'post' && s.hands && s.level > 0 && !s.down);
    if (post && (this.caravan -= dt * (this.can('roads') ? 1.35 : 1)) <= 0) {
      this.caravan = CARAVAN;
      const took: Stock = {}, spare = GOODS.filter((o) => o !== 'coins' && g[o] > this.keep(o) * 0.8 + 5).sort((x, y) => (g[y] - this.keep(y) * 0.8) * VALUE[y] - (g[x] - this.keep(x) * 0.8) * VALUE[x]).slice(0, 3);
      let pay = 0;
      for (const o of spare) { const q = Math.floor(Math.min(LOAD * this.sites.reduce((k, s) => k + (s.kit === 'post' ? POWER[s.level] : 0), 0), g[o] - this.keep(o) * 0.8)); if (q > 0) { took[o] = q; g[o] -= q; pay += q * VALUE[o] * 1.4; } }
      if (pay > 0) { g.coins += pay; this.sold += pay; if (seen) { post.pot = Math.min(POT * 2, post.pot + pay * 0.25); this.onCaravan(took, pay, post); } }
    }
    // --- the books, and who comes down the road
    const a = Math.min(1, dt / 20);
    for (const o of GOODS) this.flow[o] += ((g[o] - before[o]) / Math.max(m, 1e-9) - this.flow[o]) * a;
    if ((this.shuffle -= dt) <= 0) { this.shuffle = 6; this.hire(); }
    // (few of them set out for a town whose wizard is not at home)
    if ((this.due -= seen ? dt : dt * 0.15) <= 0) { this.due = Math.min(2100, 45 + n * 6 + n * n * 0.32) / (1 + Math.min(80, this.charm) / 130) / (this.can('welcome') ? 1.4 : 1); this.arrive(); }
    if (seen && (this.dirty += dt) > 12) this.save();
  }

  // ---------------------------------------------------------------- kept between visits

  save(now = Date.now()) {
    this.dirty = 0;
    const kept: Kept = { v: 2, at: now, goods: this.goods, folk: this.folk.length, ring: this.ring, raids: this.raids, hearts: this.hearts, done: this.done, played: Math.round(this.played), sold: Math.round(this.sold), lesson: this.lesson, goals: this.goals, pin: this.pin, tips: this.tips, caravan: Math.round(this.caravan), ranked: this.ranked, perks: this.perks };
    try { localStorage.setItem(this.key, JSON.stringify(kept)); } catch { /* private browsing */ }
  }
  /** Reads the books. The town has to have been surveyed first, so that what was made while away has somewhere to be made. */
  load(now = Date.now()) {
    let kept: Kept | null = null;
    try { kept = JSON.parse(localStorage.getItem(this.key) ?? 'null') as Kept | null; } catch { /* nothing kept */ }
    if (!kept || kept.v !== 2 || !kept.goods) return false;
    for (const g of GOODS) if (Number.isFinite(kept.goods[g])) this.goods[g] = Math.max(0, kept.goods[g]);
    this.ring = Math.min(RINGS.length, Math.max(1, kept.ring | 0));
    this.raids = kept.raids !== false;
    this.hearts = Array.isArray(kept.hearts) ? kept.hearts.map((h) => +h || 0) : [];
    this.done = kept.done | 0; this.played = +kept.played || 0; this.sold = +kept.sold || 0;
    this.lesson = Number.isFinite(kept.lesson) ? kept.lesson | 0 : -1; this.pin = String(kept.pin ?? ''); this.caravan = Math.max(20, +kept.caravan || CARAVAN);
    this.ranked = Math.max(0, kept.ranked ?? 0) | 0; this.perks = Array.isArray(kept.perks) ? kept.perks.filter((id) => PERKS.some((p) => p.id === id)) : [];
    this.goals = Array.isArray(kept.goals) ? kept.goals.map(String) : []; this.tips = Array.isArray(kept.tips) ? kept.tips.map(String) : [];
    this.folk = Array.from({ length: Math.min(400, Math.max(0, kept.folk | 0)) }, (_, i) => soul(i));
    this.lodge(); this.hire(); this.fresh = false;
    // --- what the town did by itself
    const secs = Math.min(AWAY_MOST, Math.max(0, (now - kept.at) / 1000));
    if (secs > 90 && this.folk.length) {
      const before = { ...this.goods }, was = this.folk.length;
      for (let t = 0; t < secs * AWAY_SHARE; t += 10) this.tick(10, false);
      const got: Stock = {};
      for (const g of GOODS) if (this.goods[g] - before[g] >= 1) got[g] = Math.floor(this.goods[g] - before[g]);
      this.news = { secs, got, came: this.folk.length - was };
    }
    return true;
  }
  /** A new valley. */
  wipe() { try { localStorage.removeItem(this.key); } catch { /* private browsing */ } }
}
