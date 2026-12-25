/**
 * How far a town has come, and what it gets for it. A hamlet grows to a
 * village, a town and a city; each step up, each ring of land and every third
 * goal brings the town a seal, and seals buy bonuses that last for good.
 */
export const RANKS = [
  { name: 'Homestead', folk: 0 }, { name: 'Hamlet', folk: 6 }, { name: 'Village', folk: 20 }, { name: 'Town', folk: 50 }, { name: 'City', folk: 100 },
] as const;
export const rankOf = (folk: number) => RANKS.reduce((n, r, i) => (folk >= r.folk ? i : n), 0);

export type Branch = 'Trade' | 'Craft' | 'Folk';
export const BRANCHES: Branch[] = ['Trade', 'Craft', 'Folk'];
export type PerkId = 'fair' | 'tips' | 'roads' | 'famed' | 'axes' | 'backs' | 'quick' | 'master' | 'welcome' | 'green' | 'cellar' | 'kind';
export interface Perk { id: PerkId; branch: Branch; name: string; what: string; cost: number }
/** In each branch the upper ones come first: every one needs the one before it. */
export const PERKS: Perk[] = [
  { id: 'fair', branch: 'Trade', name: 'Fair prices', what: 'Shops earn 15% more', cost: 1 },
  { id: 'tips', branch: 'Trade', name: 'Happy customers', what: 'Tips are twice as big', cost: 1 },
  { id: 'roads', branch: 'Trade', name: 'Good roads', what: 'Caravans come a third sooner', cost: 2 },
  { id: 'famed', branch: 'Trade', name: 'Famous market', what: 'Shops earn another 25%', cost: 2 },
  { id: 'axes', branch: 'Craft', name: 'Sharp axes', what: '25% more wood and planks', cost: 1 },
  { id: 'backs', branch: 'Craft', name: 'Strong backs', what: '25% more stone and ore', cost: 1 },
  { id: 'quick', branch: 'Craft', name: 'Quick builders', what: 'Building takes half as long', cost: 2 },
  { id: 'master', branch: 'Craft', name: 'Master crafts', what: '25% more flour, bread, tools', cost: 2 },
  { id: 'welcome', branch: 'Folk', name: 'Warm welcome', what: 'Families come a third sooner', cost: 1 },
  { id: 'green', branch: 'Folk', name: 'Green fingers', what: '25% more from land and animals', cost: 1 },
  { id: 'cellar', branch: 'Folk', name: 'Deep cellars', what: 'Storehouse holds 300 more', cost: 2 },
  { id: 'kind', branch: 'Folk', name: 'Lasting magic', what: 'Your help lasts twice as long', cost: 2 },
];
export const perkOf = (id: PerkId) => PERKS.find((p) => p.id === id)!;
/** The one that has to come before it. */
export const before = (p: Perk) => { const l = PERKS.filter((o) => o.branch === p.branch); return l[l.indexOf(p) - 1] ?? null; };
