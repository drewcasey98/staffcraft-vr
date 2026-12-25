/**
 * Plays a growing town through by the books alone, to see how long it takes:
 * `node tools/stead.ts [minutes a sitting] [hours away between sittings]`.
 * The player here builds whatever the town is shortest of as soon as it can be
 * paid for, makes it bigger when there is something to spare, reaches its goals,
 * and helps one place of work with magic every couple of minutes.
 */
import { FULL, RINGS, ROLES, Stead, type Help } from '../src/stead.ts';
import { PERKS, RANKS } from '../src/perks.ts';
import { reached } from '../src/goals.ts';

const sitting = +(process.argv[2] ?? 45) * 60, away = +(process.argv[3] ?? 20) * 3600;
const s = new Stead(), items: { key: object; kit: string; level?: number; left?: number }[] = [];
/** About how many buildings fit on each ring of land, with room left to walk. Things for show take no room worth counting. */
const FIT = [8, 17, 29, 43, 60, 82], SMALL = ['tree', 'lamp', 'bench', 'fence', 'hay', 'cart', 'stall'];
const used = () => items.reduce((a, i) => a + (SMALL.includes(i.kit) ? 0.2 : 1), 0), land = () => FIT[s.ring - 1];
let cramped = 0;
const build = (kit: string) => {
  const beds = ROLES[kit].beds ?? 0, wanted = s.next ? Math.max(0, s.next.folk + 4 - s.beds) : FULL + 4 - s.beds, homes = Math.ceil(wanted / (s.ring >= 2 ? 8 : 4));
  if (used() + 1 > land() - (beds ? 0 : homes) && !SMALL.includes(kit)) { cramped++; return false; }
  if (s.bar(kit) || !s.pay(s.cost(kit))) return false;
  items.push({ key: {}, kit, ...s.begin(kit) }); s.survey(items); return true; };
items.push({ key: {}, kit: 'cottage' }); s.survey(items);
const n = (kit: string) => s.count(kit);

/** What the player would like next, most wanted first. */
function wishes(): string[] {
  const folk = s.folk.length, w: string[] = [], g = s.goods;
  if (s.ring >= 2 && n('windmill') && !n('bakery')) w.push('bakery');
  if (!n('lodge')) w.push('lodge');
  if (s.beds - folk < 4) w.push(s.ring >= 2 && n('cottage') >= 3 ? 'tall' : 'cottage');
  if (!n('field')) w.push('field');
  const chain = n('windmill') && n('bakery'), need = (folk + 6) * 0.4 * (chain ? 0.67 : 2) * 1.25;
  if (n('field') * 8 < need) w.push('field');
  if (chain && n('windmill') * 18 < need) w.push('windmill');
  if (chain && n('bakery') * 18 < (folk + 6) * 0.4 * 1.25) w.push('bakery');
  if (n('lodge') < Math.min(s.ring * 2 - 1, 1 + folk / 14)) w.push('lodge');
  if (n('quarry') < (folk > 5 ? 1 : 0) + folk / 22) w.push('quarry');
  if (s.ring >= 2 && !n('windmill') && n('field') >= 2) w.push('windmill');
  if (n('stall') < folk / 14) w.push('stall');
  if (s.ring >= 2 && n('shop') < folk / 26) w.push('shop');
  if (s.ring >= 2 && n('tavern') < folk / 40) w.push('tavern');
  if (n('hens') < folk / 30) w.push('hens');
  if (s.ring >= 2 && n('sawmill') < 1 + folk / 70) w.push('sawmill');
  if (s.ring >= 2 && n('dairy') < folk / 45) w.push('dairy');
  if (s.ring >= 3 && !n('post')) w.push('post');
  if (s.ring >= 3 && n('dock') < folk / 60) w.push('dock');
  if (s.ring >= 3 && n('fold') < folk / 60) w.push('fold');
  if (s.ring >= 3 && n('mine') < 1 + folk / 60) w.push('mine');
  if (s.ring >= 3 && n('smithy') < n('mine')) w.push('smithy');
  if (s.ring >= 3 && n('inn') < folk / 45) w.push('inn');
  if (s.ring >= 4 && !n('chapel')) w.push('chapel');
  if (s.ring >= 3 && (['wood', 'stone', 'wheat', 'bread'] as const).some((k) => g[k] > s.room * 0.97)) w.push('barn');
  if (n('lamp') + n('bench') + n('tree') < folk / 4) w.push(['lamp', 'bench', 'tree'][items.length % 3]);
  return w;
}

let jam = 0;
let t = 0, sat = 0, sittings = 1, mark = 0, helped = 0;
const told = new Set<string>(), say = (what: string) => { if (!told.has(what)) { told.add(what); console.log(`${(t / 3600).toFixed(2)} h played, sitting ${sittings}: ${what}  [${s.folk.length} people, ${items.length} things, ${Object.entries(s.goods).map(([k, v]) => `${k} ${Math.round(v)}`).join(' ')}]`); } };
while (t < 20 * 3600 && !s.full) {
  s.tick(1); t++; sat++;
  if (t % 15 === 0) { if (s.canGrow()) { s.grow(); say(`ring ${s.ring}`); } for (const k of wishes()) if (build(k)) break; }
  if (t % 20 === 0 && (cramped > jam || !wishes().some((k) => !s.bar(k)))) { jam = cramped; const o = s.sites.filter((x) => { const c = s.bigger(x); return c && s.has(c); }).sort((x, y) => x.level - y.level || (y.hands - x.hands))[0]; if (o) s.enlarge(o); }
  if (t % 5 === 0) { reached(s); const up = s.promote(); if (up) say(RANKS[up].name); const p = PERKS.filter((o) => !s.can(o.id) && !s.shut(o.id))[0]; if (p) s.learn(p.id); }
  if (t - helped > 120) { helped = t; const kinds: Help[] = ['rain', 'fire', 'wind', 'earth'], site = s.sites.filter((o) => o.role.help && o.hands)[Math.floor(t / 120) % Math.max(1, s.sites.filter((o) => o.role.help && o.hands).length)]; if (site) for (const k of kinds) s.help(site.key, k); }
  for (const m of [10, 20, 40, 60, 80, 100, FULL]) if (s.folk.length >= m && mark < m) { mark = m; say(`${m} people`); }
  if (sat >= sitting) { sat = 0; sittings++; const before = s.folk.length; for (let a = 0; a < Math.min(away, 7200) * 0.5; a += 10) s.tick(10, false); void before; }
}
console.log(s.full ? `A full town after ${(t / 3600).toFixed(1)} hours of play in ${sittings} sittings.` : `Not full after 20 hours: ${s.folk.length} people.`);
console.log('levels', [1, 2, 3].map((l) => s.sites.filter((o) => o.level === l && (o.role.jobs || o.role.beds)).length).join(' '), 'bonuses', s.perks.length, 'of', PERKS.length, 'seals', s.seals, 'coins earned', Math.round(s.sold), 'left', Math.round(s.goods.coins), 'goals', s.goals.length);
console.log('no room', cramped, 'times; ground used', Math.round(used()), 'of', land());
console.log(Object.fromEntries(Object.keys(ROLES).map((k) => [k, n(k)]).filter(([, v]) => v)), 'rings', s.ring, 'of', RINGS.length);
