import type { Good, Stead, Stock } from './stead';

/**
 * Things to aim for in a town that grows. A handful of them are open at any
 * time, the easiest first; the player can pick one to have it shown on the
 * board, and all of them pay when they are reached, picked or not.
 */
export interface Goal {
  id: string; name: string;
  /** How it is done, in one sentence. */
  how: string;
  /** How far along it is, and how far it has to get. */
  at: (b: Stead) => [number, number];
  pay: Stock;
  /** Not offered before the town has this much land. */
  ring?: number;
}
const n = (kit: string, want: number) => (b: Stead): [number, number] => [b.ready(kit), want];
const grand = (level: number, want: number) => (b: Stead): [number, number] => [b.sites.reduce((k, s) => k + (s.level >= level ? 1 : 0), 0), want];
const folk = (want: number) => (b: Stead): [number, number] => [b.folk.length, want];
const sold = (want: number) => (b: Stead): [number, number] => [Math.floor(b.sold), want];
const has = (g: Good, want: number) => (b: Stead): [number, number] => [Math.floor(b.goods[g]), want];

export const GOALS: Goal[] = [
  { id: 'folk10', name: 'Ten of us', how: 'Build homes, and keep bread or wheat in the storehouse. Families come when there are free beds.', at: folk(10), pay: { coins: 30 } },
  { id: 'fields2', name: 'Full bowls', how: 'Build 2 wheat fields, so that everybody eats.', at: n('field', 2), pay: { wood: 30 } },
  { id: 'sold50', name: 'Open for business', how: 'Earn 50 coins by selling. A market stall sells spare food by itself.', at: sold(50), pay: { coins: 25, wood: 20 } },
  { id: 'stone60', name: 'Set in stone', how: 'Have 60 stone in the storehouse. A quarry cuts it.', at: has('stone', 60), pay: { coins: 30 } },
  { id: 'favour1', name: 'A good neighbour', how: 'Do one favour. Shrink down, walk up to somebody and ask if you can help.', at: (b) => [b.done, 1], pay: { coins: 40 } },
  { id: 'eggs', name: 'Up with the hens', how: 'Build a hen yard. People like having more than one thing to eat, and more of them come.', at: n('hens', 1), pay: { wood: 30, wheat: 30 } },
  { id: 'pretty', name: 'A pretty place', how: 'Put out 5 trees, lamps or benches. A pretty town sells more and grows faster.', at: (b) => [b.count('tree') + b.count('lamp') + b.count('bench'), 5], pay: { coins: 30 } },
  { id: 'ring2', name: 'Room to grow', how: 'Buy more land: press the sign beside the bell.', at: (b) => [b.ring, 2], pay: { wood: 60, stone: 40 } },
  { id: 'store1', name: 'Behind the counter', how: 'Build a General store. It sells spare wood, stone and flour.', at: n('shop', 1), pay: { coins: 60 }, ring: 2 },
  { id: 'bread', name: 'Daily bread', how: 'Build a windmill and a bakery. Bread feeds twice as many as wheat, and sells for twice as much.', at: (b) => [Math.min(1, b.ready('windmill')) + Math.min(1, b.ready('bakery')), 2], pay: { coins: 80 }, ring: 2 },
  { id: 'planks', name: 'Straight and true', how: 'Build a sawmill. It cuts wood into planks, which every bigger building needs.', at: n('sawmill', 1), pay: { planks: 25 }, ring: 2 },
  { id: 'bigger1', name: 'Another floor', how: 'Make a building bigger. Hold a finger over one that stands, and touch the button on its card.', at: grand(2, 1), pay: { coins: 80, planks: 20 }, ring: 2 },
  { id: 'folk25', name: 'A proper village', how: 'Reach 25 people. Tall houses hold twice as many as cottages.', at: folk(25), pay: { coins: 100 }, ring: 2 },
  { id: 'tavern1', name: 'First round', how: 'Build a tavern. It gets the best price for bread.', at: n('tavern', 1), pay: { coins: 90 }, ring: 2 },
  { id: 'sold500', name: 'Good trade', how: 'Earn 500 coins by selling. More shops sell more.', at: sold(500), pay: { coins: 120, wood: 80 }, ring: 2 },
  { id: 'milk', name: 'Milk in the pail', how: 'Build a cow pasture.', at: n('dairy', 1), pay: { coins: 90 }, ring: 2 },
  { id: 'favour5', name: 'Everybody’s friend', how: 'Do 5 favours.', at: (b) => [b.done, 5], pay: { coins: 120 }, ring: 2 },
  { id: 'ring3', name: 'Down to the brook', how: 'Buy the third ring of land.', at: (b) => [b.ring, 3], pay: { wood: 120, stone: 120 }, ring: 2 },
  { id: 'post1', name: 'The long road', how: 'Build a Trading post. A caravan comes every few minutes and buys in bulk.', at: n('post', 1), pay: { coins: 160 }, ring: 3 },
  { id: 'dock1', name: 'Gone fishing', how: 'Build a fishing dock at the edge of the brook.', at: n('dock', 1), pay: { coins: 180 }, ring: 3 },
  { id: 'bigger10', name: 'Onwards and upwards', how: 'Make ten buildings bigger. Each does more than half as much again.', at: grand(2, 10), pay: { coins: 300, planks: 80 }, ring: 3 },
  { id: 'wool40', name: 'Warm for the winter', how: 'Have 40 wool. Sheep give it, and a General store sells it well.', at: has('wool', 40), pay: { coins: 220 }, ring: 3 },
  { id: 'tools', name: 'Sharp tools', how: 'Have 20 tools. A mine digs ore and a smithy makes tools. With tools everybody works half as fast again.', at: has('tools', 20), pay: { coins: 200 }, ring: 3 },
  { id: 'folk50', name: 'Fifty of us', how: 'Reach 50 people.', at: folk(50), pay: { coins: 300 }, ring: 3 },
  { id: 'inn1', name: 'Rooms to let', how: 'Build an inn. Its guests pay very well for their bread.', at: n('inn', 1), pay: { coins: 250 }, ring: 3 },
  { id: 'sold3000', name: 'A rich town', how: 'Earn 3,000 coins by selling.', at: sold(3000), pay: { coins: 400, stone: 150 }, ring: 3 },
  { id: 'chapel1', name: 'Bells at last', how: 'Build a chapel. Everybody is glad of it.', at: n('chapel', 1), pay: { coins: 500 }, ring: 4 },
  { id: 'favour15', name: 'Friend of the town', how: 'Do 15 favours.', at: (b) => [b.done, 15], pay: { coins: 500 }, ring: 3 },
  { id: 'feast', name: 'A full table', how: 'Have plenty of bread, eggs, milk and fish, all at once.', at: (b) => [b.table, 4], pay: { coins: 600 }, ring: 3 },
  { id: 'grand5', name: 'As good as it gets', how: 'Take five buildings to level 3. It takes tools and coins as well as planks.', at: grand(3, 5), pay: { coins: 900 }, ring: 4 },
  { id: 'folk80', name: 'Market town', how: 'Reach 80 people.', at: folk(80), pay: { coins: 900 }, ring: 4 },
  { id: 'sold12000', name: 'Known far and wide', how: 'Earn 12,000 coins by selling.', at: sold(12000), pay: { coins: 1500 }, ring: 4 },
  { id: 'ring6', name: 'The whole valley', how: 'Buy all the land there is.', at: (b) => [b.ring, 6], pay: { coins: 2000 }, ring: 5 },
  { id: 'full', name: 'Hearthvale', how: 'Reach 130 people: a full town.', at: folk(130), pay: { coins: 5000 }, ring: 5 },
];
const BY = new Map(GOALS.map((g) => [g.id, g]));

/** How many are open at once. */
const OPEN = 5;
/** What there is to aim for now, the easiest first. */
export const open = (b: Stead) => GOALS.filter((g) => !b.goals.includes(g.id) && (g.ring ?? 1) <= b.ring).slice(0, OPEN);
/** The one the player picked, or the first of them. */
export const picked = (b: Stead) => { const l = open(b); return l.find((g) => g.id === b.pin) ?? l[0] ?? null; };
/** Whatever has been reached since this was last asked: it is paid for, and crossed off. */
export function reached(b: Stead): Goal | null {
  const g = open(b).find((o) => { const [k, n] = o.at(b); return k >= n; });
  if (!g) return null;
  b.goals.push(g.id); b.give(g.pay);
  if (b.pin === g.id) b.pin = '';
  return g;
}
export const goalOf = (id: string) => BY.get(id) ?? null;
