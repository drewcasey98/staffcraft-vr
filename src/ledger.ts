import * as THREE from 'three';
import type { Stage } from './stage';
import type { Aim } from './spells';
import { bar, button, DIM, GILT, glass, GREEN, INK, RED, Sheet, title, wrap, write, type Button } from './sheet';
import { CARAVAN, FOOD, GOOD_NAME, GOODS, grows, POWER, ROLES, TOP, VALUE, type Good, type Site, type Stead, type Stock } from './stead';
import { GOALS, open, picked } from './goals';
import { kitOf, type KitId } from './kit';
import { BRANCHES, PERKS, RANKS } from './perks';

/**
 * Everything a player may want to look up in a town that grows: the card of one
 * building, which hangs over it while a finger is held there, and the town book,
 * with the goals, the bonuses, every building there is, and how it all hangs
 * together. Both have a button to make a building bigger.
 */
export const nameOf = (kit: string) => ROLES[kit]?.name ?? kitOf(kit as KitId).name;
export const priceList = (c: Stock) => GOODS.filter((g) => c[g]).map((g) => `${c[g]} ${GOOD_NAME[g].toLowerCase()}`).join(', ');
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const rate = (k: number) => (k < 10 ? k.toFixed(1).replace('.0', '') : String(Math.round(k)));
const low = (g: Good) => GOOD_NAME[g].toLowerCase();
const HELP = { rain: 'Rain on it', fire: 'Fire beside it', wind: 'A strong wind', earth: 'A blast at it' };

type Fact = [label: string, text: string, color?: string];
/** What a building is and does, a line for each thing worth knowing. `site`: one that stands. */
export function facts(b: Stead, kit: string, site: Site | null): Fact[] {
  const r = ROLES[kit], out: Fact[] = [], jobs = r.jobs ?? 0, up = site ? POWER[Math.max(1, site.level)] : 1;
  if (site?.level === 0) { out.push(['Now', `Being built: ${Math.ceil(site.left)} seconds to go`, GILT], ['Magic', 'Your finger over it makes it go six times as fast', '#8fdcff']); return out; }
  if (site && site.left > 0) out.push(['Now', `Growing to level ${site.level + 1}: ${Math.ceil(site.left)} seconds to go`, GILT]);
  if (!site) {
    const c = b.cost(kit), text = priceList(c) || 'Free';
    out.push(['Costs', text, b.has(c) ? GREEN : RED]);
    if (r.ring > b.ring) out.push(['Opens', `with land ${r.ring} of 6`, RED]);
  }
  if (r.beds) out.push(['Beds', `for ${site ? b.bedsIn(site) : r.beds} people`]);
  if (r.makes) { const g = GOODS.find((o) => r.makes![o])!; out.push(['Makes', `${rate(r.makes[g]! * jobs * up)} ${low(g)} a minute with ${many(jobs, 'worker')}`]); }
  if (r.uses) out.push(['Uses', GOODS.filter((o) => r.uses![o]).map((o) => `${rate(r.uses![o]! * jobs * up)} ${low(o)}`).join(' and ') + ' a minute']);
  if (r.sells) { const s = r.sells; out.push(['Sells', s.goods.map(low).join(', ')], ['Earns', `up to ${rate(s.rate * jobs * up * s.mark * Math.max(...s.goods.filter((g) => g !== 'tools').map((g) => VALUE[g])))} coins a minute`, GILT]); }
  if (kit === 'post') out.push(['Sells', 'whatever there is most of'], ['Earns', `a lot at once, every ${Math.round(CARAVAN / 60)} minutes or so`, GILT]);
  if (r.store) out.push(['Stores', `${Math.round(r.store * up)} more of everything`]);
  if (kit === 'dock') out.push(['Place', 'at the edge of the brook']);
  if (r.charm) out.push(['Charm', `+${r.charm}. A pretty town grows faster`]);
  if (r.help) out.push(['Magic', `${HELP[r.help]} doubles its work for ${b.can('kind') ? 6 : 3} minutes`, '#8fdcff']);
  if (site) {
    if (site.down) out.push(['Now', 'Broken. Hold Restore on it', RED]);
    else if (jobs) {
      out.push(['Workers', `${site.hands} of ${jobs}`, site.hands ? INK : RED]);
      const need = r.uses && GOODS.find((g) => r.uses![g] && b.goods[g] < 0.3), made = r.makes && GOODS.find((g) => r.makes![g]);
      const why = !site.hands ? 'Nobody to work here. More people are needed' : need ? `Waiting for ${low(need)}` : made && b.goods[made] >= b.room - 1 ? 'The storehouse is full. Sell some, or build a barn' : r.sells && site.pace < 0.05 ? (r.sells.goods.some((g) => FOOD.includes(g)) ? 'Nothing to spare: the town needs its food' : 'Nothing to spare: it sells what is over half the storehouse') : '';
      out.push(['Now', why || (kit === 'post' ? `Next caravan in ${Math.max(1, Math.ceil(b.caravan / 60))} min` : `${rate(site.pace)} ${made ? low(made) : 'coins'} a minute${site.help > 0 ? ', helped by magic' : ''}`), why ? RED : GREEN]);
    }
  }
  return out;
}

const how: [string, string][] = [
  ['Coins', 'Coins come from selling. A market stall sells spare food, a General store sells spare wood, stone, flour and tools, a tavern and an inn get the best price for bread, and caravans buy in bulk at a trading post. It all goes into the storehouse by itself. Tips pile up over the counter: touch them to pick them up. Favours and goals pay too.'],
  ['People', 'A family moves in when there are free beds and something to eat. Homes are beds. Each grown villager picks the work the town needs most, so you only have to build the places to work. If somewhere has no workers, you need more people.'],
  ['Food', 'Everybody eats all day. A field grows wheat, which will do as porridge. A windmill grinds it to flour and a bakery bakes bread, which feeds twice as many. Hens, cows and a dock on the brook give eggs, milk and fish: the more kinds there are, the sooner people come. When the food runs out nobody leaves, but work slows down and nobody new comes.'],
  ['Building', 'The woodcutter brings wood and the quarry stone. Villagers put the building up, which takes up to a minute. Your finger over it, Restore, or any other magic beside it makes that six times as fast. Each building of a kind costs a little more than the last. Pinch one that stands to move it, or drop it off the table to take it down for half of its price. When the storehouse is full, build a barn.'],
  ['Bigger buildings', 'Every home and workplace has three levels, each bigger than the last. Hold a finger over one and touch the button on its card. A bigger workplace does more with the same hands, and a bigger home has more beds. It takes planks, which a sawmill cuts from wood, and for the third level tools and coins too. Work goes on inside meanwhile.'],
  ['More land', 'When there are enough people and enough coins, press the sign beside the bell. The next ring of land opens, with new buildings, and the whole town shrinks to fit the table.'],
  ['Rank and seals', 'With 6 people Hearthvale is a hamlet, with 20 a village, with 50 a town, and with 100 a city. Each new rank gives the town two seals. More land gives one, and so does every third goal. Spend them on the page called Bonuses: whatever you pick lasts for good.'],
  ['Magic', 'You are the town’s wizard. Rain on a field, a pasture or a dock, fire by a bakery or smithy, a strong wind for the windmill, the sawmill and the woodcutters, or a blast at a quarry or mine doubles the work there for three minutes. Hold Restore on whatever is broken to mend it.'],
  ['Down in the town', 'Pick up the ivory wizard beside the table and stand it in a street to go down there yourself. Walk up to anybody and look at them to talk. Hold both arms up to the sky to grow big again.'],
  ['Golems', 'Once the town has eight people golems come now and then. Throw them off the table or strike them down. Ring the bell beside the table to stop them coming, or to let them come again.'],
];

export class Card {
  private kit = '';
  private site: Site | null = null;
  private gone = 0;
  readonly sheet: Sheet;
  private at = new THREE.Vector3();
  onEnlarge: (s: Site) => void = () => {};
  /** The button was touched once, and waits to be touched again. */
  private sure = 0;

  constructor(stage: Stage, player: THREE.Group, b: Stead) {
    this.sheet = new Sheet(stage, player, 0.27, 900, 900, (g, hot) => {
      const list = facts(b, this.kit, this.site), more = this.site ? b.bigger(this.site) : null, H = 200 + list.length * 60 + (more ? 118 : 0), s = this.site;
      g.save(); g.translate(0, 886 - Math.min(886, H)); this.drop = 886 - Math.min(886, H);
      glass(g, 900, Math.min(886, H + 14));
      title(g, nameOf(this.kit), 44, 88, 62);
      if (s && s.level > 0 && grows(s.role)) write(g, `Level ${s.level} of ${TOP}`, 856, 84, 32, GILT, 'right');
      write(g, ROLES[this.kit].what, 44, 140, 36, DIM);
      list.forEach(([k, t, c], i) => { const y = 208 + i * 60; write(g, k, 44, y, 34, DIM); g.font = '600 36px Barlow, system-ui, sans-serif'; const w = g.measureText(t).width; write(g, t, 196, y, w > 664 ? (36 * 664) / w : 36, c ?? INK); });
      const out: Button[] = [];
      if (s && more) {
        const y = 184 + list.length * 60, ok = b.has(more), q: Button = { x: 40, y, w: 820, h: 100, act: () => { if (!ok || this.sure > 0) { this.sure = 0; this.onEnlarge(s); } else this.sure = 3; } };
        button(g, q, '', hot === 0, ok ? GREEN : 'rgba(201,189,164,0.5)');
        write(g, this.sure > 0 ? 'Touch again to build it' : `Make it bigger: level ${s.level + 1}`, 450, y + 45, 36, ok ? INK : DIM, 'center');
        write(g, priceList(more), 450, y + 82, 28, ok ? GREEN : RED, 'center');
        out.push({ ...q, y: y + this.drop });
      }
      g.restore();
      return out;
    });
  }
  private drop = 0;
  /** `at`: the place in the play space its lower edge hangs over. */
  show(kit: string, site: Site | null, at: THREE.Vector3) {
    if (!ROLES[kit]) return;
    const fresh = kit !== this.kit || site !== this.site || !this.sheet.open;
    this.kit = kit; this.site = site; this.gone = 0; if (fresh) this.sure = 0;
    if (fresh) { this.sheet.show(); this.at.copy(at); } else this.at.lerp(at, 0.25);
  }
  hide() { this.sheet.hide(); }
  private due = 0;
  update(dt: number, head: THREE.Vector3, tips: (THREE.Vector3 | null)[], aim: Aim | null) {
    if (!this.sheet.open) return;
    // (it stays for as long as somebody is reaching for its button)
    if (this.sheet.update(dt, tips, aim)) this.gone = Math.min(this.gone, 0.2);
    this.sure -= dt;
    if ((this.gone += dt) > 1.6) { this.hide(); return; }
    const m = this.sheet.mesh;
    m.position.copy(this.at);
    m.lookAt(m.parent!.localToWorld(head.clone()));
    if ((this.due -= dt) < 0) { this.due = 0.5; this.sheet.draw(); }
  }
}

type Tab = 'Goals' | 'Bonuses' | 'Buildings' | 'How it works';
const TABS: Tab[] = ['Goals', 'Bonuses', 'Buildings', 'How it works'];
const W = 1280, H = 960;
export class Ledger {
  readonly sheet: Sheet;
  private tab: Tab = 'Goals';
  private page = 0;
  private kit = '';
  private due = 0;
  private from = new THREE.Vector3();
  onEnlarge: (s: Site) => void = () => {};

  constructor(private stage: Stage, player: THREE.Group, private b: Stead) { this.sheet = new Sheet(stage, player, 0.62, W, H, (g, hot) => this.paint(g, hot)); }
  get open() { return this.sheet.open; }
  toggle(head: THREE.Vector3, yaw: number, tab?: Tab) { if (this.open) this.close(); else this.show(head, yaw, tab); }
  /** Opens within reach, a little to the left of straight ahead. */
  show(head: THREE.Vector3, yaw: number, tab?: Tab) {
    if (tab) this.go(tab);
    const a = yaw + 0.28, m = this.sheet.mesh;
    m.position.set(head.x - Math.sin(a) * 0.56, head.y - 0.12, head.z - Math.cos(a) * 0.56);
    this.from.copy(head);
    m.rotation.set(-0.14, a, 0, 'YXZ');
    this.sheet.show(); this.stage.fx.sfx.menuPage();
  }
  close() { if (this.open) { this.sheet.hide(); this.stage.fx.sfx.menuClose(); } }
  private go(t: Tab) { this.tab = t; this.page = 0; this.kit = ''; }
  update(dt: number, tips: (THREE.Vector3 | null)[], aim: Aim | null, head: THREE.Vector3) {
    if (!this.open) return false;
    if (head.distanceTo(this.from) > 1.6) { this.close(); return false; }
    if ((this.due -= dt) < 0) { this.due = 1; this.sheet.draw(); }
    return this.sheet.update(dt, tips, aim);
  }

  private paint(g: CanvasRenderingContext2D, hot: number): Button[] {
    const out: Button[] = [], add = (b: Button, t: string, color = GREEN, size = 34) => { out.push(b); button(g, b, t, hot === out.length - 1, color, size); };
    glass(g, W, H);
    title(g, 'The town book', 48, 92, 60);
    add({ x: W - 180, y: 34, w: 136, h: 72, act: () => this.close() }, 'Close', DIM);
    TABS.forEach((t, i) => add({ x: 48 + i * 298, y: 126, w: 286, h: 72, act: () => this.go(t) }, t === 'Bonuses' && this.b.spare > 0 ? `Bonuses (${this.b.spare})` : t, t === this.tab ? GILT : 'rgba(201,189,164,0.5)'));
    if (this.tab === 'Goals') this.goals(g, hot, out);
    else if (this.tab === 'Bonuses') this.bonuses(g, hot, out);
    else if (this.tab === 'Buildings') this.buildings(g, add);
    else this.how(g, add);
    return out;
  }
  private goals(g: CanvasRenderingContext2D, hot: number, out: Button[]) {
    const b = this.b, l = open(b), pin = picked(b);
    write(g, l.length ? 'Touch the one you want to go for. It is shown on the board. All of them pay when you get there.' : 'Every goal is reached. The valley is yours.', 48, 250, 30, DIM, 'left', 500);
    l.forEach((o, i) => {
      const y = 274 + i * 126, [k, n] = o.at(b), on = o === pin, q: Button = { x: 48, y, w: W - 96, h: 116, act: () => { b.pin = o.id; b.save(); } };
      out.push(q);
      g.beginPath(); g.roundRect(q.x, q.y, q.w, q.h, 20); g.fillStyle = on ? 'rgba(255,217,138,0.2)' : hot === out.length - 1 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.07)'; g.fill();
      if (on) { g.strokeStyle = GILT; g.lineWidth = 4; g.stroke(); }
      write(g, o.name, 72, y + 42, 37, on ? GILT : INK);
      write(g, `Pays ${priceList(o.pay)}`, W - 72, y + 42, 29, GILT, 'right');
      g.font = '500 28px Barlow, system-ui, sans-serif'; const w = g.measureText(o.how).width;
      write(g, o.how, 72, y + 78, w > W - 144 ? (28 * (W - 144)) / w : 28, DIM, 'left', 500);
      bar(g, 72, y + 92, W - 330, 13, k / n);
      write(g, `${Math.min(k, n).toLocaleString('en-US')} of ${n.toLocaleString('en-US')}`, W - 72, y + 106, 28, INK, 'right');
    });
    write(g, `${b.goals.length} of ${GOALS.length} reached`, W / 2, H - 34, 28, DIM, 'center', 500);
  }
  /** Three branches of four, each opened by the one before it. */
  private bonuses(g: CanvasRenderingContext2D, hot: number, out: Button[]) {
    const b = this.b, now = RANKS[b.ranked], next = RANKS[b.ranked + 1];
    write(g, b.ranked ? `Hearthvale is a ${now.name}` : 'Hearthvale is just beginning', 48, 250, 38, GILT);
    write(g, next ? `A ${next.name} at ${next.folk} people. It has ${b.folk.length}` : 'It cannot get any grander than this', 48, 288, 28, DIM, 'left', 500);
    write(g, `${b.spare} seal${b.spare === 1 ? '' : 's'} to spend`, W - 48, 250, 38, b.spare > 0 ? GREEN : DIM, 'right');
    write(g, 'New ranks, more land and every third goal bring seals', W - 48, 288, 28, DIM, 'right', 500);
    BRANCHES.forEach((branch, c) => {
      const x = 48 + c * 402, w = 380;
      title(g, branch, x + 12, 350, 44);
      PERKS.filter((p) => p.branch === branch).forEach((p, r) => {
        const y = 368 + r * 138, has = b.can(p.id), no = has ? null : b.shut(p.id), q: Button = { x, y, w, h: 122, off: has || !!no, act: () => { if (b.learn(p.id)) { this.stage.fx.sfx.fanfare(true); this.stage.onHaptic(0.6, 80); } } };
        out.push(q);
        const on = hot === out.length - 1;
        if (r) { g.fillStyle = has ? GREEN : 'rgba(201,189,164,0.4)'; g.fillRect(x + w / 2 - 3, y - 16, 6, 16); }
        g.beginPath(); g.roundRect(x, y, w, 122, 20); g.fillStyle = has ? 'rgba(159,255,192,0.17)' : on ? 'rgba(255,217,138,0.32)' : no ? 'rgba(255,255,255,0.04)' : 'rgba(255,217,138,0.13)'; g.fill();
        g.strokeStyle = has ? GREEN : no ? 'rgba(201,189,164,0.3)' : GILT; g.lineWidth = on ? 5 : 3; g.stroke();
        write(g, p.name, x + 22, y + 42, 34, no ? DIM : INK);
        g.font = '500 26px Barlow, system-ui, sans-serif'; const wide = g.measureText(p.what).width;
        write(g, p.what, x + 22, y + 76, wide > w - 44 ? (26 * (w - 44)) / wide : 26, DIM, 'left', 500);
        write(g, has ? 'Yours' : no ?? `Touch to take it: ${p.cost} seal${p.cost > 1 ? 's' : ''}`, x + 22, y + 107, 26, has ? GREEN : no ? 'rgba(201,189,164,0.7)' : GILT);
      });
    });
  }
  private buildings(g: CanvasRenderingContext2D, add: (b: Button, t: string, color?: string, size?: number) => void) {
    const b = this.b;
    if (this.kit) {
      add({ x: 48, y: 222, w: 200, h: 68, act: () => { this.kit = ''; } }, 'Back', DIM);
      title(g, nameOf(this.kit), 280, 276, 56);
      write(g, `You have ${b.count(this.kit)}`, W - 60, 272, 32, DIM, 'right');
      wrap(g, ABOUT[this.kit] ?? ROLES[this.kit].what, 56, 346, W - 112, 34);
      // --- the smallest of those that stand can be made bigger from here
      const least = b.sites.filter((s) => s.kit === this.kit && b.bigger(s)).sort((x, y) => x.level - y.level)[0], price = least ? b.bigger(least)! : null;
      if (least && price) { add({ x: 56, y: H - 124, w: W - 112, h: 92, off: !b.has(price), act: () => this.onEnlarge(least) }, `Make one bigger, to level ${least.level + 1}: ${priceList(price)}`, GREEN, 34); }
      facts(b, this.kit, null).forEach(([k, t, c], i) => { const y = 486 + i * 54; write(g, k, 56, y, 34, DIM); write(g, t, 230, y, 36, c ?? INK); });
      return;
    }
    const all = Object.keys(ROLES).sort((x, y) => ROLES[x].ring - ROLES[y].ring), PER = 12, pages = Math.ceil(all.length / PER);
    all.slice(this.page * PER, this.page * PER + PER).forEach((k, i) => {
      const x = 48 + (i % 2) * 596, y = 226 + Math.floor(i / 2) * 104, shut = ROLES[k].ring > b.ring;
      add({ x, y, w: 580, h: 92, act: () => { this.kit = k; } }, '', shut ? 'rgba(201,189,164,0.3)' : 'rgba(159,255,192,0.45)');
      write(g, nameOf(k), x + 26, y + 42, 36, shut ? DIM : INK);
      write(g, shut ? `Opens with land ${ROLES[k].ring}` : ROLES[k].what, x + 26, y + 76, 27, shut ? RED : DIM, 'left', 500);
      if (b.count(k)) write(g, String(b.count(k)), x + 552, y + 58, 40, GILT, 'right');
    });
    if (this.page > 0) add({ x: 48, y: H - 94, w: 220, h: 66, act: () => { this.page--; } }, 'Before', DIM);
    write(g, `${this.page + 1} of ${pages}`, W / 2, H - 50, 30, DIM, 'center');
    if (this.page < pages - 1) add({ x: W - 268, y: H - 94, w: 220, h: 66, act: () => { this.page++; } }, 'More', DIM);
  }
  private how(g: CanvasRenderingContext2D, add: (b: Button, t: string, color?: string, size?: number) => void) {
    how.forEach(([t], i) => add({ x: 48, y: 222 + i * 71, w: 330, h: 63, act: () => { this.page = i; } }, t, i === this.page ? GILT : 'rgba(201,189,164,0.5)', 32));
    const [t, text] = how[this.page] ?? how[0];
    title(g, t, 420, 286, 56);
    wrap(g, text, 420, 352, W - 420 - 60, 37, INK, 500, 1.36);
  }
}
/** What the town book says about each of them. */
const ABOUT: Record<string, string> = {
  cottage: 'A roof, a hearth and beds for a small family. The first one is a present from the mayor.',
  tall: 'Two floors under one roof. It costs stone as well as wood, but it saves a lot of land.',
  field: 'Two farmers grow wheat here. Wheat is eaten as porridge, sold at a market stall, or ground into flour.',
  lodge: 'Two woodcutters bring in the wood that everything is built with. Build this first.',
  quarry: 'Three stonecutters work the rock. Bigger buildings need a lot of stone.',
  windmill: 'Grinds wheat into flour. It is no use without a bakery, and needs about two fields to keep it turning.',
  bakery: 'Bakes flour into bread. Bread feeds twice as many people as wheat does, and sells for twice the price.',
  sawmill: 'Two sawyers cut logs into planks. Every building that is made bigger needs planks, and the General store sells them well. A strong wind turns its wheel twice as fast.',
  hens: 'They eat a little wheat and lay a great many eggs. A town with more than one kind of food on the table grows faster.',
  dairy: 'Cows eat wheat and give milk, more than their milker can drink. A tavern sells it well.',
  fold: 'Sheep need nothing but grass. Nobody eats wool, so all of it is there to be sold: it is worth twice as much as bread.',
  dock: 'Has to stand at the edge of the brook. Two fishers bring in fish, which people eat and taverns and inns pay well for.',
  stall: 'The first way to earn money. One trader sells whatever food the town can spare. It always leaves enough to eat.',
  shop: 'Sells wool, and the wood, planks, stone and flour that are over half the storehouse, and tools once there are plenty. It never sells what you are saving up below that.',
  tavern: 'Bread and company. It gets nearly twice the usual price for a loaf, and people like living near one.',
  post: 'Traders from far away stop here. Every few minutes a caravan takes a load of the three things you have most of and pays well for all of it at once.',
  inn: 'Beds for four, and guests who pay more than anybody else for their bread. People like living near one.',
  barn: 'Room for more of everything. Build one when the board says the storehouse is full.',
  tower: 'A lookout over the walls. For golems, and for the view.',
  mine: 'Three miners dig ore, which is worth little until a smithy makes tools of it.',
  smithy: 'Turns ore into tools. While there are tools in the storehouse, everybody in town works half as fast again.',
  chapel: 'The heart of a big town. Everybody is glad of it, which brings people sooner.',
  wall: 'Golems have to break through it before they reach what is behind.', gate: 'A way through a wall.',
  tree: 'Shade, and birds. A pretty town grows faster.', fence: 'Keeps a garden tidy.', lamp: 'Light in the evening. A pretty town grows faster.', cart: 'Somebody left it here. It looks nice.', bench: 'A place to sit in the sun. A pretty town grows faster.', hay: 'It smells of summer.',
};
