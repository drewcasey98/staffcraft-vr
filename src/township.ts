import * as THREE from 'three';
import type { Stage } from './stage';
import type { Tabletop } from './tabletop';
import type { Villagers } from './villagers';
import { MAYOR, WALKERS } from './villagers';
import { DECK, ground, own, PENS, type Item, type Kit } from './kit';
import { realm } from './realms';
import { STEAD_PAGES, type Rules } from './workshop';
import { FULL, GOOD_NAME, GOODS, PRICE, ROLES, Stead, type Good, type Help, type Site, type Soul, type Stock } from './stead';
import { Parley, type Reply } from './parley';
import type { Aim } from './spells';
import type { Enemy, Horde } from './enemies';
import { button, bar, GREEN, Sheet, title, wrap, write, glass, GILT, type Button } from './sheet';
import { Card, Ledger, nameOf, priceList as list } from './ledger';
import { GIFT, LESSONS, TIPS, type Mark, type Tour } from './mayor';
import { picked, reached } from './goals';
import { Purse } from './purse';
import { Woods } from './woods';
import { Labour } from './labour';
import { OPEN, WALL } from './ways';
import { over, Raising } from './raising';
import { Livestock } from './livestock';
import { RANKS } from './perks';

/**
 * A town that grows, on the table and round your feet. The books are kept by
 * `Stead`; this is what the player sees and touches of them: what each thing in
 * the box costs, the board that says what is in the storehouse, the sign that
 * buys more land, and the people of the books walking about as themselves.
 */
const EDGE = 3, INK = '#fff4dc', DIM = '#c9bda4', UP = '#9fffc0', DOWN = '#ff9a80';

export class Township {
  readonly books = new Stead();
  on = false;
  onNote: (title: string, sub: string, color?: string) => void = () => {};
  /** The land on the table is bigger now. */
  onGrown: () => void = () => {};
  /** A tree fell or grew: its shadow has to be drawn again. */
  onShade: () => void = () => {};
  private read = false;
  private board: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private post: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private pen: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private drawn = 0;
  private told = 0;
  private dir = new THREE.Vector3(0, 0, -1);
  private v = new THREE.Vector3();
  readonly rules: Rules;
  readonly parley: Parley;
  /** Who is being talked to, and how long since anybody was. */
  private with = -1;
  private hush = 0;
  private crown = new THREE.Vector3();
  /** The one small job somebody has for the player just now. */
  private ask: Ask | null = null;
  private rested = 40;
  // --- the mayor, the town book, and the card of whatever is under a finger
  readonly ledger: Ledger;
  readonly card: Card;
  private purse: Purse;
  readonly woods: Woods;
  private labour: Labour;
  readonly raising: Raising;
  readonly beasts: Livestock;
  /** Who has come to help with what is being built. */
  private crews = new Map<Site, number[]>();
  /** The boards of every dock, and how high they are. */
  private decks: { i: Item; y: number }[] = [];
  private party = 0;
  private spark = 0;
  private kept = 0;
  private word: Sheet;
  private seen = new Set<string>();
  private step = -1;
  private won = 0;
  private skip = false;
  private arrow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private spot = new THREE.Vector3();
  private bow = 0;
  private dwell = 0;
  private over: unknown = null;
  private tips: (THREE.Vector3 | null)[] = [];
  private poke: THREE.Vector3 | null = null;
  private aim: Aim | null = null;
  private quietT = 0;
  private goalT = 6;

  constructor(private stage: Stage, private table: Tabletop, private folk: Villagers, player: THREE.Group, private horde: Horde, atlas: THREE.DataArrayTexture) {
    this.parley = new Parley(stage);
    const c = document.createElement('canvas'); c.width = 1024; c.height = 640;
    this.pen = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    const sheet = (w: number) => new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.625), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }));
    // one for the giant, past the far edge of the table, and one on a post by the fountain for whoever is down in the town
    this.board = sheet(0.56); this.board.visible = false; this.board.renderOrder = 30; player.add(this.board);
    this.post = sheet(3.2); this.post.visible = false; stage.scene.add(this.post);
    const b = this.books;
    this.ledger = new Ledger(stage, player, b); this.card = new Card(stage, player, b); this.purse = new Purse(stage);
    this.woods = new Woods(stage); this.beasts = new Livestock(stage, atlas); this.labour = new Labour(stage, b, this.woods, this.beasts); this.raising = new Raising(stage, b);
    this.woods.onChange = this.raising.onShade = () => this.onShade();
    this.ledger.onEnlarge = this.card.onEnlarge = (s) => this.enlarge(s);
    b.onRaised = (s) => this.raised(s);
    // people walk round trees, fences and building sites, and round the wheat if they can
    folk.hard = (x, z) => {
      if (!this.on) return OPEN;
      if (this.woods.trunk(x, z) || this.raising.inside(x, z)) return WALL;
      for (const s of b.sites) { const pen = s.kit in PENS; if ((pen || s.kit === 'field') && over(s.key as Item, x, z, 0)) return pen ? WALL : 6; }
      return OPEN;
    };
    folk.deck = (x, z) => { if (this.on) for (const d of this.decks) if (over(d.i, x, z, -0.2)) return d.y; return -Infinity; };
    folk.shift = (i) => {
      const p = this.on && i < MAYOR ? b.folk[i] : null, s = p?.job;
      if (!p || this.raided) return null;
      const help = p.child ? null : this.crew(i);
      if (help) return help;
      if (!s || s.down) return null;
      return this.labour.shift(s, folk.people[i].pos, i, (x, z) => Math.hypot(x, z) < b.radius - 1.5);
    };
    this.word = new Sheet(stage, player, 0.36, 1000, 470, (g, hot) => this.speech(g, hot));
    const tip = new THREE.ConeGeometry(0.5, 1, 5).rotateX(Math.PI).translate(0, 0.5, 0);
    this.arrow = new THREE.Mesh(tip, new THREE.MeshBasicMaterial({ color: '#ffd24a', transparent: true, opacity: 0.95, depthTest: false, fog: false, toneMapped: false }));
    this.arrow.renderOrder = 45; this.arrow.visible = false; this.arrow.frustumCulled = false; stage.scene.add(this.arrow);
    b.onCaravan = (took, coins, at) => { const o = this.place(at); this.onNote('A caravan has come and gone', `It took ${list(took)} and paid ${Math.round(coins)} coins`, '#ffd98a'); if (o) this.stage.fx.sfx.coins(8); };
    b.onArrive = (who) => {
      const first = who[0], n = b.folk.length;
      this.onNote(who.length > 1 ? `The ${first.house} family has moved in` : `${first.name} ${first.house} has moved in`, n >= FULL && n - who.length < FULL ? 'Hearthvale is a town now. You built all of it' : `${n} ${n === 1 ? 'person lives' : 'people live'} here now`, '#ffd98a');
      this.people(true);
    };
    this.rules = {
      pages: STEAD_PAGES, most: 140, pieces: 17000, get bell(): [string, string] { return b.raids ? ['Golem raids: on', 'Ring to stop them'] : ['Golem raids: off', 'Ring to allow them']; },
      price: (k: Kit) => { const r = ROLES[k.id]; if (!r) return { text: '', ok: false }; if (r.ring > b.ring) return { text: 'Needs more land', ok: false }; const c = b.cost(k.id); return { text: list(c) || 'Free', ok: b.has(c) }; },
      buy: (k: Kit) => { const no = b.bar(k.id); if (no) return no; b.pay(b.cost(k.id)); return null; },
      name: (k) => nameOf(k.id),
      book: () => { const p = picked(b); return p ? p.name : 'goals and help'; },
      onBook: () => { this.seen.add('book'); this.ledger.toggle(this.eye, this.yaw); },
      watch: (k, i, at, tall) => this.watch(k, i, at, tall),
      catch: (tip) => this.word.near || this.ledger.sheet.near || this.card.sheet.near || this.pluck(tip, 0.03),
      feel: (points) => { this.tips = points; for (const p of points) if (p) { this.pluck(p, 0.022); this.raising.hurry(p, 0.5, 0.25); } },
      begin: (k: Kit) => b.begin(k.id),
      refund: (k: Kit, was: Item | null) => { const c = was && was.l !== 0 ? b.back(k.id, was.l) : this.last(k.id); b.give(c); if (was && list(c)) this.onNote(`${nameOf(k.id)} taken down`, `You get back ${list(c)}`); },
      land: () => { const n = b.next; return !n ? { top: 'All the land', text: 'is yours', ok: false } : b.folk.length < n.folk ? { top: 'More land:', text: `at ${n.folk} people`, ok: false } : { top: 'More land:', text: `${n.coins} coins`, ok: b.goods.coins >= n.coins }; },
      onLand: () => {
        const n = b.next;
        if (!n) return;
        if (!b.grow()) { this.onNote('More land', b.folk.length < n.folk ? `The town needs ${n.folk} people first. It has ${b.folk.length}` : `That costs ${n.coins} coins. You have ${Math.floor(b.goods.coins)}`); stage.fx.sfx.menuPage(); return; }
        this.fit();
        this.onGrown();
        stage.fx.sfx.fanfare(true);
        const open = Object.entries(ROLES).filter(([, r]) => r.ring === b.ring).map(([id]) => nameOf(id));
        this.onNote('The town has more land', open.length ? `You can build now: ${open.join(', ')}` : 'Room for more of everything', '#ffd98a');
      },
    };
  }
  /** What the one that was just paid for cost: the price of one fewer than there would be. */
  private last(kit: string): Stock { return this.books.cost(kit); }

  // ---------------------------------------------------------------- the card, the coins

  private eye = new THREE.Vector3();
  private yaw = 0;
  private place(s: Site) { return own.built.get(s.key as never)?.buildings[0] ?? null; }
  private get giant() { return this.table.on && !this.table.small; }
  /** A finger held over a building brings up its card. */
  private watch(k: Kit, i: Item | null, at: THREE.Vector3, tall: number) {
    const what = i ?? k.id;
    if (what !== this.over) { this.over = what; this.dwell = 0; }
    this.bow = 0.25;
    if (this.dwell < 0.3 || this.ledger.open) return;
    if (this.dwell > 1) this.seen.add('card');
    const K = this.table.bench.scale, P = this.table.bench.player;
    this.card.show(k.id, i ? this.books.sites.find((s) => s.key === i) ?? null : null, P.worldToLocal(this.v.copy(at).setY(at.y + tall + 0.15 * K)));
  }
  /** Coins under the fingers. */
  private pluck(tip: THREE.Vector3, near: number) {
    const s = this.purse.under(tip, near * this.table.bench.scale);
    if (!s) return false;
    this.gather(s);
    return true;
  }
  private gather(s: Site) {
    const at = this.purse.take(s), n = this.books.grab(s);
    this.seen.add('pot');
    this.stage.fx.sfx.coins(n); this.stage.onHaptic(0.5, 50);
    this.folk.bubbles.say({ name: 'coins' }, `+${n} coins`, at, 0.4);
  }

  // ---------------------------------------------------------------- building

  /** One more floor on it, if it can be paid for. */
  private enlarge(s: Site) {
    const b = this.books, c = b.bigger(s);
    if (!c) return;
    if (!b.has(c)) { const g = GOODS.find((o) => b.goods[o] < (c[o] ?? 0))!; this.onNote('Not enough in the storehouse', `It needs ${list(c)}. You have ${Math.floor(b.goods[g])} ${GOOD_NAME[g].toLowerCase()}`); this.stage.fx.sfx.menuPage(); return; }
    b.enlarge(s); this.keep();
    this.stage.fx.sfx.fanfare(false); this.stage.onHaptic(0.5, 60);
    this.onNote(`${nameOf(s.kit)}: level ${s.level + 1}`, 'Work goes on inside while they build. Your magic makes it quicker', '#ffd98a');
  }
  /** The last nail is in. */
  private raised(s: Site) {
    const i = s.key as Item, first = i.l === 0, gang = this.crews.get(s);
    i.l = s.level; i.w = 0; this.crews.delete(s);
    this.table.shop.raise(i);
    if (!this.read) return;
    const at = this.v.set(i.x, this.stage.ground(i.x, i.z) + 1, i.z).clone(), { fx } = this.stage;
    for (let k = 0; k < 5; k++) fx.dust(at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 5, -0.6, (Math.random() - 0.5) * 5)), 1.4);
    fx.glow.burst(at.setY(at.y + 2), 26, 4, GOLD, 1.3, { gravity: -3, size: 0.14, drag: 1 });
    fx.sfx.at(at).thud(0.5); fx.sfx.fanfare(true);
    if (gang) this.folk.applaud(i.x, i.z, 9);
    this.onNote(first ? `${nameOf(s.kit)} finished` : `${nameOf(s.kit)} is level ${s.level} now`, first ? ROLES[s.kit].what : s.role.beds && !s.role.jobs ? `Beds for ${this.books.bedsIn(s)} now` : 'It does far more than it did', '#9fffc0');
  }
  /** Somebody comes to lend a hand, if there is room for one more. */
  private crew(i: number) {
    for (const s of this.raising.sites) {
      const o = s.key as Item, gang = this.crews.get(s) ?? [], in_ = gang.includes(i), p = this.folk.people[i].pos;
      if (!in_ && (gang.length >= 4 || Math.hypot(p.x - o.x, p.z - o.z) > 45)) continue;
      if (!in_) { gang.push(i); this.crews.set(s, gang); }
      return this.labour.raise(o, gang.indexOf(i));
    }
    return null;
  }
  /** Whoever is nearest is sent for, as soon as there is something to build. */
  private summon() {
    for (const s of this.raising.sites) {
      if (this.crews.has(s)) continue;
      const o = s.key as Item, gang: number[] = [];
      this.crews.set(s, gang);
      const near = this.folk.people.map((p, i) => ({ i, d: Math.hypot(p.pos.x - o.x, p.pos.z - o.z) })).filter((e) => e.i < MAYOR && this.books.folk[e.i] && !this.books.folk[e.i].child).sort((x, y) => x.d - y.d);
      for (const e of near) { if (gang.length >= 3) break; if (this.folk.call(e.i, this.labour.raise(o, gang.length))) gang.push(e.i); }
    }
    for (const s of this.crews.keys()) if (s.left <= 0) this.crews.delete(s);
  }
  /** What is still being built is written down with the plan, so that it goes on from there. */
  private keep() { if (own.slot !== 'stead') return; for (const s of this.raising.sites) { const i = s.key as Item; i.l = s.level; i.w = s.left; } own.save(); }
  /** The player's magic, on whatever is going up there. */
  tend(at: THREE.Vector3, r = 5, secs = 0.4) { if (this.on && this.raising.hurry(at, r, secs)) this.seen.add('hurry'); }

  // ---------------------------------------------------------------- how far the town has come

  /** The town has a new name for itself, and everybody is out in the street for it. */
  private celebrate(rank: number) {
    const r = RANKS[rank], next = RANKS[rank + 1];
    this.onNote(`Hearthvale is a ${r.name} now!`, `Two seals for the town. Spend them in the Town book, under Bonuses${next ? `. Next: a ${next.name} at ${next.folk} people` : ''}`, '#ffd98a');
    this.party = 11; this.spark = 0;
    this.stage.fx.sfx.fanfare(true); this.stage.fx.sfx.bell();
    this.stage.after(1.2, () => this.stage.fx.sfx.fanfare(true));
    this.folk.applaud(0, 0, 60);
  }
  /** Rockets over the roofs, soft enough to look at. A giant is so far from them that they are drawn fatter. */
  private rockets(dt: number) {
    if (this.party <= 0) return;
    this.party -= dt;
    if ((this.spark -= dt) > 0) return;
    this.spark = 0.35 + Math.random() * 0.35;
    const { fx } = this.stage, big = this.table.on && !this.table.small ? 3.2 : 1.6, a = Math.random() * 6.283, r = this.books.radius * (0.3 + Math.random() * 0.55), x = Math.cos(a) * r, z = Math.sin(a) * r, y = this.stage.ground(x, z), top = new THREE.Vector3(x + (Math.random() - 0.5) * 4, y + 15 + Math.random() * 8, z + (Math.random() - 0.5) * 4), c = new THREE.Color(FLARES[Math.floor(Math.random() * FLARES.length)]);
    for (let k = 0; k < 16; k++) fx.glow.emit(new THREE.Vector3(x, y + 2, z).lerp(top, k / 16), new THREE.Vector3(0, 2, 0), GOLD, 0.25 + k * 0.03, { size: 0.12 * big, drag: 1 });
    this.stage.after(0.45, () => {
      fx.glow.burst(top, 80, 13, c, 1.7, { gravity: -3.2, size: 0.3 * big, drag: 1.3 }); fx.glow.burst(top, 26, 6.5, GOLD, 1.4, { gravity: -2.6, size: 0.22 * big, drag: 1.2 });
      fx.sfx.at(top).crack();
    });
  }

  // ---------------------------------------------------------------- the mayor

  private tour: Tour = { books: this.books, seen: this.seen, small: false, hurry: () => this.books.soon(4), tip: () => { const s = this.books.sites.find((o) => o.role.sells); if (s) s.pot = Math.max(s.pot, 12); } };
  /** What the mayor is saying just now, if the round is not over. */
  private get lesson() { return LESSONS[this.books.lesson] ?? null; }
  private next() {
    const b = this.books;
    b.lesson++;
    if (b.lesson >= LESSONS.length) this.finish(true);
    b.save();
  }
  private finish(whole: boolean) {
    const b = this.books;
    b.lesson = -1; this.word.hide(); this.arrow.visible = false;
    if (whole) { b.give(GIFT); this.stage.fx.sfx.fanfare(true); }
    this.onNote(whole ? 'The town is yours' : 'As you like', whole ? `The mayor gives you ${list(GIFT)}. Pick a goal in the Town book` : 'The Town book at the edge of the table explains everything', '#ffd98a');
    b.save();
  }
  private speech(g: CanvasRenderingContext2D, hot: number): Button[] {
    const l = this.lesson, out: Button[] = [];
    if (!l) return out;
    glass(g, 1000, 470);
    title(g, 'Mayor Bramwell', 40, 74, 46);
    write(g, `${this.books.lesson + 1} of ${LESSONS.length}`, 420, 72, 27, DIM);
    wrap(g, l.say, 40, 132, 920, 35, INK, 500, 1.28);
    const skip: Button = { x: 760, y: 26, w: 206, h: 62, act: () => { if (this.skip) this.finish(false); else { this.skip = true; this.stage.after(3, () => { this.skip = false; if (this.word.open) this.word.draw(); }); } } };
    out.push(skip); button(g, skip, this.skip ? 'Really skip?' : 'Skip the tour', hot === 0, this.skip ? '#ff9a80' : 'rgba(201,189,164,0.5)', 27);
    if (l.task) {
      const done = this.won > 0;
      g.fillStyle = 'rgba(255,217,138,0.16)'; g.beginPath(); g.roundRect(40, 368, 920, 74, 20); g.fill();
      g.strokeStyle = done ? GREEN : GILT; g.lineWidth = 4; g.beginPath(); g.roundRect(62, 386, 38, 38, 8); g.stroke();
      if (done) { g.beginPath(); g.moveTo(70, 405); g.lineTo(79, 415); g.lineTo(94, 393); g.stroke(); }
      write(g, l.task, 122, 417, 36, done ? GREEN : GILT);
    } else { const go: Button = { x: 700, y: 366, w: 260, h: 76, act: () => this.next() }; out.push(go); button(g, go, this.books.lesson === LESSONS.length - 1 ? 'Thank you!' : 'Go on', hot === 1, GREEN, 36); }
    return out;
  }
  private guide(dt: number) {
    const b = this.books, l = this.lesson, giant = this.giant, st = this.stage;
    this.tour.small = !giant;
    // --- where the mayor stands: at the near edge of the table, or by the fountain
    const B = this.table.bench, a = this.yaw + 0.62, far = b.radius + 0.6;
    if (giant) {
      const P = B.player, q = P.rotation.y;
      this.spot.set(B.middle.x + Math.sin(a + q - 0.36) * far, 0, B.middle.z + Math.cos(a + q - 0.36) * far);
    } else this.spot.set(2.2, 0, 5.2);
    this.folk.host(l || !giant ? this.spot : null, !!l && this.won <= 0, giant ? 2.1 * Math.max(1, b.radius / 21) : 1);
    if (!l) { if (this.word.open) this.word.hide(); this.arrow.visible = false; return; }
    if (this.step !== b.lesson) {
      this.step = b.lesson; this.won = 0; this.skip = false;
      if (l.least) for (const g of GOODS) if (l.least[g]) b.goods[g] = Math.max(b.goods[g], l.least[g]!);
      l.begin?.(this.tour);
      this.word.show(); st.fx.sfx.at(st.head).babble(1, 0);
    }
    if (l.task && l.done?.(this.tour)) {
      if (!this.won) { st.fx.sfx.fanfare(true); st.onHaptic(0.5, 80); }
      if (this.won === 0) { this.won = 0.01; this.word.draw(); }
      if ((this.won += dt) > 1.4) { this.next(); return; }
    }
    // --- the speech hangs over the edge of the table beside them, or goes along with somebody down in the town
    const m = this.word.mesh, hide = this.ledger.open || this.parley.open;
    if (hide) this.word.hide(); else if (!this.word.open) this.word.show();
    if (giant) m.position.set(B.at.x + Math.sin(a) * (B.real + 0.03), B.at.y + 0.22, B.at.z + Math.cos(a) * (B.real + 0.05));
    else { this.v.set(this.eye.x - Math.sin(this.gaze + 0.42) * 1.0, this.eye.y - 0.2, this.eye.z - Math.cos(this.gaze + 0.42) * 1.0); if (m.position.distanceTo(this.v) > 0.55) this.follow = true; if (this.follow) { m.position.lerp(this.v, Math.min(1, dt * 4)); if (m.position.distanceTo(this.v) < 0.03) this.follow = false; } }
    m.scale.setScalar(giant ? 1 : 1.6);
    m.lookAt(m.parent!.localToWorld(this.v.copy(this.eye)));
    // --- the arrow
    const to = this.won ? null : this.marked(l.mark), A = this.arrow;
    A.visible = !!to && !hide;
    if (to) { const K = giant ? B.scale : 9; this.beat += dt; A.position.copy(to).y += (0.012 + 0.012 * Math.abs(Math.sin(this.beat * 3.4))) * K; A.scale.setScalar(0.022 * K); A.rotation.y = this.beat * 1.6; }
  }
  private follow = false;
  private gaze = 0;
  private beat = 0;
  private aid = new THREE.Vector3();
  /** The place in the land that a lesson is about. (What is being built already is what to look at.) */
  private marked(m: Mark | undefined): THREE.Vector3 | null {
    if (!m) return null;
    if (m === 'pot') { const s = this.books.sites.find((o) => o.pot > 2); return s ? this.purse.where(s, this.aid) : null; }
    if (!this.giant) return null;
    const S = this.table.shop, B = this.table.bench, going = typeof m === 'object' ? this.raising.sites.find((s) => s.kit === m.kit) : null;
    if (going) { const i = going.key as Item; return this.aid.set(i.x, this.stage.ground(i.x, i.z) + 5, i.z); }
    if (typeof m === 'object') return S.holds(0) || S.holds(1) ? null : S.where(m.kit, this.aid);
    if (m === 'figure') { const w = this.table.shrink.waits; return w ? this.aid.copy(w).setY(w.y + 0.1 * B.scale) : null; }
    if (m === 'board') return B.player.localToWorld(this.aid.copy(this.board.position).setY(this.board.position.y + 0.18));
    return S.sign(m, this.aid);
  }
  /** Goals that were reached, and things worth saying once. */
  private remind(dt: number) {
    const b = this.books;
    if ((this.goalT -= dt) < 0) {
      this.goalT = 1.5;
      const g = b.lesson < 0 || b.lesson > 9 ? reached(b) : null;
      if (g) { this.goalT = 6; this.onNote(`Goal reached: ${g.name}`, `The town gets ${list(g.pay)}`, '#ffd98a'); this.stage.fx.sfx.fanfare(true); this.stage.fx.sfx.coins(8); this.quietT = 0; b.save(); }
    }
    if (b.lesson >= 0 || this.raided || this.ledger.open || (this.quietT += dt) < 25) return;
    const t = TIPS.find((o) => !b.tips.includes(o.id) && o.when(b, this.wrecked));
    if (!t) { this.quietT = 15; return; }
    this.quietT = 0; b.tips.push(t.id);
    this.onNote(t.title, t.text, '#8fdcff');
  }

  /** How much land is on the table. */
  private fit() { this.table.resize(this.books.radius + EDGE); this.folk.roam = this.books.radius - 2; }

  /** The valley has been laid out: reads the books, and what the town made while nobody was looking. */
  begin() {
    this.due = 420 + Math.random() * 300;
    this.on = true; this.step = -1; this.seen.clear();
    this.woods.sow();
    this.survey();
    if (!this.read) {
      this.read = true;
      this.books.load();
      const n = this.books.news;
      if (n && (Object.keys(n.got).length || n.came)) { const mins = Math.round(n.secs / 60), time = mins >= 90 ? `${Math.round(mins / 60)} hours` : `${mins} minutes`; this.told = 3; this.news = [`While you were away (${time})`, [list(n.got) && `The town made ${list(n.got)}`, n.came && `${n.came} more people moved in`].filter(Boolean).join('. ')]; }
    }
    realm('stead').table.r = this.books.radius + EDGE;
    this.folk.roam = this.books.radius - 2;
  }
  private news: [string, string] | null = null;
  end() { if (!this.on) return; this.on = false; this.keep(); this.raising.clear(); this.crews.clear(); this.beasts.clear(); this.party = 0; this.woods.clear(); this.bye(); this.rout(); this.ledger.close(); this.card.hide(); this.word.hide(); this.arrow.visible = false; this.purse.hide(); this.folk.host(null, false, 1); this.read = false; this.board.visible = this.post.visible = false; this.books.save(); }

  /** Something was built, moved or taken down. */
  survey() {
    if (own.slot !== 'stead') return;
    this.books.survey(own.plan.map((i) => ({ key: i, kit: i.k, level: i.l, left: i.w })));
    this.woods.survey();
    this.beasts.survey(this.books.sites);
    this.decks = own.plan.filter((i) => i.k === 'dock' && i.l !== 0).map((i) => ({ i, y: ground(i, (x, z) => this.stage.terrain.height(x, z)) + DECK }));
    this.people(false);
  }
  /** Who is out of doors, where each of them sleeps and where they work. */
  private people(fresh: boolean) {
    const b = this.books, n = Math.min(WALKERS, b.folk.length), r = b.radius;
    this.folk.muster(n, fresh ? { x: 0, z: r + 1 } : undefined);
    const at = (key: object | undefined) => (key ? own.built.get(key as never)?.buildings[0] ?? null : null);
    for (let i = 0; i < n; i++) this.folk.assign(i, at(b.folk[i].home?.key), at(b.folk[i].job?.key));
  }

  // ---------------------------------------------------------------- talking

  /** A hand points somewhere, or the trigger was pulled. */
  point(aim: Aim | null, dt: number, poke: THREE.Vector3 | null = null) {
    this.parley.update(dt, aim);
    this.poke = poke;
    // (a hand that is at work over the table points at nothing)
    const B = this.table.bench, p = this.tips[1], busy = this.giant && !!p && (this.bow > 0 || this.table.shop.busy || B.inside(p.x, p.z, -4));
    this.aim = busy ? null : aim;
  }
  click() { return this.on && (this.parley.click() || this.ledger.sheet.click() || this.card.sheet.click() || this.word.click()); }
  private bye() { this.parley.close(); this.with = -1; this.hush = 2.5; }

  /** Whoever the player has walked up to and is looking at starts talking. */
  private meet(dt: number) {
    const f = this.folk, st = this.stage, small = !this.table.on || this.table.small;
    this.hush -= dt; this.rested += dt;
    if (!small) { if (this.parley.open) this.bye(); return; }
    if (this.with >= 0) {
      if (!this.parley.open || !f.listen(this.with)) { this.bye(); return; }
      f.crown(this.with, this.crown);
      return;
    }
    if (this.hush > 0) return;
    const look = this.v.set(0, 0, -1).applyQuaternion(st.look).setY(0).normalize(), i = f.facing(st.feet, look, 2.6);
    if (i === MAYOR) { if (this.lesson) return; this.with = i; f.crown(i, this.crown); this.audience(); return; }
    if (i < 0 || i >= this.books.folk.length || !f.listen(i)) return;
    this.with = i; this.seen.add('talk');
    f.crown(i, this.crown);
    this.greet();
  }
  private who() { return this.books.folk[this.with]; }
  private sub(p: Soul) {
    const job = p.child ? 'Too young to work' : p.job ? ({ field: 'Farmer', lodge: 'Woodcutter', quarry: 'Stonecutter', windmill: 'Miller', bakery: 'Baker', mine: 'Miner', smithy: 'Smith', stall: 'Trader', sawmill: 'Sawyer', hens: 'Henwife', dairy: 'Milker', fold: 'Shepherd', dock: 'Fisher', inn: 'Innkeeper', shop: 'Shopkeeper', tavern: 'Tavern keeper', post: 'Merchant' } as Record<string, string>)[p.job.kit] ?? 'Worker' : 'Looking for work';
    const hearts = Math.min(5, Math.floor(this.books.hearts[p.index] ?? 0));
    return `${job}  ·  ${p.home ? `lives in a ${p.home.kit === 'tall' ? 'tall house' : p.home.kit}` : 'no bed yet'}${hearts ? '  ·  ' + '♥'.repeat(hearts) : ''}`;
  }
  private talk(line: string, replies: Reply[]) { const p = this.who(); this.parley.say(`${p.name} ${p.house}`, this.sub(p), line, [...replies, { text: 'Goodbye', color: '#c9bda4', act: () => this.bye() }], this.crown); }
  /** The mayor, once there is nothing left to teach. */
  private audience(line = 'Ah, there you are! What can I do for you?') {
    const p = picked(this.books), book = (tab: 'Goals' | 'How it works') => () => { this.bye(); this.hush = 6; this.ledger.show(this.eye, this.gaze, tab); };
    this.parley.say('Mayor Bramwell', 'Mayor of Hearthvale', line, [
      { text: 'What should we do next?', color: '#9fffc0', act: () => this.audience(p ? `${p.name}. ${p.how}` : 'Nothing at all! Look at it. A whole town.') },
      { text: 'Show me the goals', color: '#ffe07a', act: book('Goals') },
      { text: 'How does it all work?', act: book('How it works') },
      { text: 'Show me round again', act: () => { this.bye(); this.books.lesson = 0; this.seen.clear(); } },
      { text: 'Goodbye', color: '#c9bda4', act: () => this.bye() },
    ], this.crown);
  }
  private greet() {
    const p = this.who(), b = this.books, friend = (b.hearts[p.index] ?? 0) >= 2;
    const hello = { merry: friend ? 'There you are! I was hoping you would come by.' : 'Oh, hello! You are the wizard, are you not?', shy: friend ? 'Oh. Hello again. It is good to see you.' : 'Um. Hello. Sorry. Hello.', cross: friend ? 'You again. Good. I have things to say.' : 'Yes? I am busy, you know.', brave: friend ? 'Well met, friend! What news?' : 'Well met, wizard. What can I do for you?' }[p.temper];
    const trader = !!p.job && (!!p.job.role.sells || p.job.kit === 'post'), mine = this.ask?.who === p.index;
    const replies: Reply[] = [{ text: 'How is the town doing?', act: () => this.talk(this.report(), this.menu()) }];
    if (mine && this.ask!.taken) replies.push(this.ask!.good ? { text: `Here you are: ${this.ask!.n} ${GOOD_NAME[this.ask!.good].toLowerCase()}`, color: '#9fffc0', off: b.goods[this.ask!.good] < this.ask!.n, act: () => this.reward(this.ask!) } : { text: 'What was it you wanted again?', act: () => this.talk(this.ask!.line, this.menu()) });
    else replies.push({ text: 'Can I help with anything?', color: '#9fffc0', act: () => this.favour() });
    if (p.job && b.bigger(p.job)) replies.push({ text: 'Could this place be bigger?', color: '#ffd98a', act: () => this.propose(p.job!) });
    if (trader) replies.push({ text: 'What do you buy and sell?', color: '#ffe07a', act: () => this.shop() });
    this.talk(mine && !this.ask!.taken ? `${hello} I could use your help, as it happens.` : hello, replies);
  }
  /** Somebody who works there would like a bigger one. */
  private propose(s: Site) {
    const b = this.books, c = b.bigger(s);
    if (!c) { this.talk('It is as big as it gets.', this.menu()); return; }
    this.talk(`A bigger ${nameOf(s.kit).toLowerCase()}? We would get so much more done! It takes ${list(c)}.`, [{ text: b.has(c) ? 'Yes, build it' : 'There is not enough for that yet', color: '#9fffc0', off: !b.has(c), act: () => { this.enlarge(s); this.bye(); this.hush = 5; } }, ...this.menu()]);
  }
  private menu(): Reply[] { return [{ text: 'Something else', act: () => this.greet() }]; }
  /** What the town is shortest of, as one of them would say it. */
  private report() {
    const b = this.books, n = b.folk.length, idle = b.folk.reduce((k, p) => k + (!p.child && !p.job ? 1 : 0), 0), next = b.next;
    if (b.larder < 1) return 'We are hungry. There is no bread and no wheat. A wheat field would put that right.';
    if (b.beds - n < 2) return 'Every bed is taken. Build more homes and more of us will come down the road.';
    if (b.goods.bread < n && b.ready('windmill') && !b.count('bakery')) return 'The mill grinds, but nobody bakes. We need a bakery.';
    if (b.goods.bread < n && !b.count('windmill') && b.ring >= 2) return 'We are living on porridge. A windmill and a bakery would give us bread.';
    if (idle > 1) return `${idle} of us have nothing to do. Give us a field, a quarry, a workshop.`;
    if (b.goods.tools < 1 && b.ring >= 3) return 'Our tools are worn out. A mine and a smithy would have us working half as fast again.';
    if (next && n >= next.folk && b.goods.coins < next.coins) return `We are ready for more land. It costs ${next.coins} coins: more shops would bring those in.`;
    if (n > 9 && b.table < 2) return 'Bread, bread and bread again. Eggs, milk or fish would make a change, and bring more of us here.';
    if (b.ring >= 2 && !b.count('sawmill')) return 'We could build higher if we had planks. A sawmill would cut them for us.';
    if (next && n < next.folk) return `We are doing well. When there are ${next.folk} of us, the town can take more land.`;
    return b.full ? 'Look at it. A whole town. You built all of this.' : 'We want for nothing just now. It is a good place to live.';
  }
  /** A small job, if they have one. Only one of them does at a time, and not too soon after the last. */
  private favour() {
    const p = this.who(), b = this.books;
    if (this.ask && this.ask.who !== p.index) { const o = b.folk[this.ask.who]; this.talk(o ? `Not me, but ${o.name} ${o.house} was looking for you.` : 'Not today, thank you.', this.menu()); return; }
    if (!this.ask) {
      if (this.rested < 45) { this.talk('That is kind of you. Nothing just now, though.', this.menu()); return; }
      this.ask = this.think(p);
    }
    const a = this.ask;
    this.talk(a.line, [
      a.good ? { text: `Here you are: ${a.n} ${GOOD_NAME[a.good].toLowerCase()}`, color: '#9fffc0', off: b.goods[a.good] < a.n, act: () => this.reward(a) } : { text: 'I will see to it', color: '#9fffc0', act: () => { a.taken = true; this.talk('Thank you. I will be watching.', this.menu()); } },
      ...(a.good ? [{ text: 'I will bring it later', act: () => { a.taken = true; this.talk('No hurry. Thank you.', this.menu()); } }] : []),
    ]);
  }
  private think(p: Soul): Ask {
    const b = this.books, pay = 10 + b.ring * 8, pick = <T>(l: T[]) => l[Math.floor(Math.random() * l.length)];
    const works = (kit: string) => b.sites.some((s) => s.kit === kit && s.hands > 0), magic: Ask[] = [];
    if (works('field')) magic.push({ who: p.index, n: 0, kind: 'rain', line: 'The wheat is dry as dust. Could you bring some rain to a field? Grow big, make a cloud with your hand over it, or pour water on it.', pay, taken: false });
    if (works('smithy') || works('bakery')) magic.push({ who: p.index, n: 0, kind: 'fire', line: `The fire keeps going out at the ${works('smithy') ? 'smithy' : 'bakery'}. A little of your flame beside it would see us through the day.`, pay, taken: false });
    if (works('windmill')) magic.push({ who: p.index, n: 0, kind: 'wind', line: 'There has been no wind for days and the mill stands still. Could you send a gust its way?', pay, taken: false });
    if (works('quarry') || works('mine')) magic.push({ who: p.index, n: 0, kind: 'earth', line: `There is a great stubborn rock in the ${works('quarry') ? 'quarry' : 'mine'}. One good blast of yours would break it loose.`, pay, taken: false });
    const spare = (['wood', 'wheat', 'stone', 'bread', 'flour', 'eggs', 'fish', 'planks'] as Good[]).filter((g) => b.goods[g] >= 30), good = spare.length ? pick(spare) : null;
    const why: Partial<Record<Good, string>> = { wood: 'I want to put up a shelf, and a bench for my mother.', wheat: 'For the hens. They have eaten me out of the house.', stone: 'For a step at my door. I keep tripping in the dark.', bread: 'My cousins are visiting. All eleven of them.', flour: 'I am going to bake a cake, and I want it to be a surprise.', eggs: 'There is a cake to be made, and I have promised it already.', fish: 'It is my father’s birthday, and it is all he ever asks for.', planks: 'The floor has a hole in it. We keep losing the cat.' };
    if (good && (!magic.length || Math.random() < 0.45)) { const n = Math.min(40, 10 + 5 * b.ring); return { who: p.index, good, n, line: `Could you spare ${n} ${GOOD_NAME[good].toLowerCase()} from the storehouse? ${why[good]}`, pay: Math.round(pay + n * (PRICE[good]?.[0] ?? 5) / 10), taken: false }; }
    return magic.length ? pick(magic) : { who: p.index, good: 'wood', n: 5, line: 'Could you spare 5 wood from the storehouse? My door wants mending.', pay, taken: false };
  }
  /** It was done: coins for the town, and somebody likes you better. */
  private reward(a: Ask) {
    const b = this.books, o = b.folk[a.who];
    if (a.good) { if (b.goods[a.good] < a.n) return; b.goods[a.good] -= a.n; }
    b.goods.coins += a.pay; b.done++; b.hearts[a.who] = (b.hearts[a.who] ?? 0) + 1;
    this.ask = null; this.rested = 0;
    b.save();
    this.stage.fx.sfx.fanfare(true);
    const thanks = `${o ? o.name : 'They'} gave the town ${a.pay} coins`;
    if (this.with === a.who) this.talk(`Oh, thank you! Here, for the town. ${a.pay} coins. I will not forget this.`, this.menu());
    else { this.onNote('A favour done', thanks, '#9fffc0'); if (a.who < WALKERS) this.folk.tell(a.who, 'Thank you, wizard!'); }
  }
  /** Buying and selling, with whoever keeps a stall. */
  private shop() {
    const b = this.books, g = b.goods, have = (Object.keys(PRICE) as Good[]).filter((k) => g[k] >= 10).sort((x, y) => g[y] - g[x]).slice(0, 2), want = (Object.keys(PRICE) as Good[]).filter((k) => !have.includes(k) && b.ring >= (FROM[k] ?? 1)).sort((x, y) => g[x] - g[y]).slice(0, 2);
    this.talk(have.length || g.coins >= 8 ? `Ten at a time. You have ${Math.floor(g.coins)} coins.` : 'You have nothing I can buy yet, and no coins. Come back when the storehouse is fuller.', [
      ...have.map((k): Reply => ({ text: `Sell 10 ${GOOD_NAME[k].toLowerCase()} for ${PRICE[k]![0]} coins`, color: '#ffe07a', act: () => { if (g[k] >= 10) { g[k] -= 10; g.coins += PRICE[k]![0]; } this.shop(); } })),
      ...want.map((k): Reply => ({ text: `Buy 10 ${GOOD_NAME[k].toLowerCase()} for ${PRICE[k]![1]} coins`, color: '#9fffc0', off: g.coins < PRICE[k]![1] || g[k] > b.room - 10, act: () => { if (g.coins >= PRICE[k]![1]) { g.coins -= PRICE[k]![1]; g[k] += 10; } this.shop(); } })),
    ]);
  }

  // ---------------------------------------------------------------- raids

  /** Golems come out of the hills now and then, unless the bell has told them not to. */
  private raiders: Enemy[] = [];
  private coming: number[] = [];
  private due = 0;
  private raidT = 0;
  private came = 0;
  private from = 0;
  get raided() { return this.raiders.length > 0 || this.coming.length > 0; }
  /** The bell on the bench: raids on, raids off. */
  toggle() {
    const b = this.books;
    b.raids = !b.raids; b.save();
    if (!b.raids) this.rout();
    this.onNote(b.raids ? 'Golem raids: on' : 'Golem raids: off', b.raids ? 'They will come now and then. Ring again to stop them' : 'Nothing will trouble the town', b.raids ? '#ffb48a' : '#9fffc0');
  }
  /** They lose heart, all of them. */
  private rout() { for (const e of this.raiders) if (e.alive) e.die(); this.raiders.length = this.coming.length = 0; }
  private raid(dt: number) {
    const b = this.books, giant = this.table.on && !this.table.small;
    if (!this.raided) {
      if (!b.raids || b.lesson >= 0 || b.folk.length < 8 || (this.due -= dt) > 0) return;
      if (this.with >= 0) { this.due = 8; return; }
      const n = Math.min(9, 2 + Math.floor(b.ring / 2) + Math.floor(b.folk.length / 25));
      for (let i = 0; i < n; i++) this.coming.push(3 + i * 4.5);
      this.raidT = 0; this.came = n; this.from = Math.random() * 6.283;
      this.onNote('Golems are coming', giant ? 'Pinch them and throw them off the table, or strike them down' : 'Strike them down before they wreck the town', '#ffb48a');
      this.stage.fx.sfx.warn();
      return;
    }
    this.raidT += dt;
    while (this.coming.length && this.coming[0] <= this.raidT) {
      const i = this.came - this.coming.length, a = this.from + (Math.random() - 0.5) * 1.1, r = b.radius + 0.5;
      this.coming.shift();
      this.raiders.push(this.horde.spawn(b.ring >= 3 && i % 5 === 4 ? 'guard' : 'golem', Math.cos(a) * r, Math.sin(a) * r));
    }
    for (let i = this.raiders.length - 1; i >= 0; i--) if (!this.raiders[i].alive) this.raiders.splice(i, 1);
    if (this.raidT > 150) this.rout();
    if (this.raided) return;
    // --- over: something for the trouble, and everybody back on their feet
    const pay = this.came * (4 + b.ring * 3), broken = this.broken();
    b.goods.coins += pay; this.due = 600 + Math.random() * 480;
    this.folk.rally();
    this.onNote('The golems are gone', `${pay} coins from what they carried. ${broken ? `${broken} ${broken === 1 ? 'building is' : 'buildings are'} broken: hold Restore on ${broken === 1 ? 'it' : 'them'}` : 'Not a roof was lost'}`, '#9fffc0');
    this.stage.fx.sfx.fanfare(true);
    b.save();
  }
  /** Which places are too broken to live or work in. Nothing is made there until they are mended. */
  private broken() {
    let n = 0, changed = false;
    for (const s of this.books.sites) {
      const o = own.built.get(s.key as never)?.buildings[0], left = o ? this.stage.physics.standing(o.structure) : null, down = !!left && left.up < left.of * 0.6;
      if (down !== s.down) { s.down = down; changed = true; }
      if (down) n++;
    }
    if (changed) this.people(false);
    return n;
  }
  private wrecked = 0;

  private thanked = 0;
  /** Magic was done at a place (or, for wind, everywhere): whatever work it is good for goes twice as well for three minutes. */
  magic(kind: Help, at: THREE.Vector3 | null, r: number) {
    if (!this.on) return;
    const b = this.books;
    if (at) this.tend(at, r + 3, 5);
    let first: Site | null = null;
    for (const s of b.sites) {
      if (s.role.help !== kind || !s.hands) continue;
      const o = own.built.get(s.key as never)?.buildings[0];
      if (!o || (at && Math.hypot(o.x - at.x, o.z - at.z) > r + 4)) continue;
      const was = s.help;
      if (b.help(s.key, kind) && was < 120) first ??= s;
    }
    if (first && this.ask?.kind === kind && this.ask.taken) this.reward(this.ask);
    if (!first || this.thanked > 0) return;
    this.thanked = 6;
    const what = { rain: first.kit === 'field' ? 'Rain on the wheat' : first.kit === 'dock' ? 'The fish are rising' : 'The grass is green again', fire: first.kit === 'smithy' ? 'The forge is roaring' : 'The oven is hot', wind: first.kit === 'windmill' ? 'The sails are flying round' : first.kit === 'sawmill' ? 'The saw is singing' : 'The wind brings timber down', earth: 'Rock breaks loose' }[kind];
    this.onNote(what, `${nameOf(first.kit)}: twice the work for ${b.can('kind') ? 'six' : 'three'} minutes`, '#9fffc0');
    this.stage.fx.sfx.fanfare(true);
  }

  /** `head`: the eyes, in the play space. `look`: which way they are turned there. */
  update(dt: number, head: THREE.Vector3, look = 0) {
    if (!this.on) return;
    const b = this.books, t = this.table;
    this.eye.copy(head); this.gaze = look;
    this.yaw = this.giant ? Math.atan2(head.x - t.bench.at.x, head.z - t.bench.at.z) : look;
    b.tick(dt);
    this.dwell += dt; if ((this.bow -= dt) < 0) { this.over = null; this.dwell = 0; }
    if (!this.giant) this.tips = [];
    this.guide(dt);
    const tips = [this.poke, this.poke ? this.tips[0] ?? null : this.tips[1] ?? null];
    this.ledger.update(dt, tips, this.aim, head);
    this.word.update(dt, tips, this.ledger.open ? null : this.aim);
    this.card.update(dt, head, tips, this.ledger.open || this.word.near ? null : this.aim);
    this.purse.update(dt, b, this.giant, this.giant ? t.bench.scale : 0);
    if (!this.giant) { const s = this.purse.under(this.stage.feet, 1.5); if (s) this.gather(s); }
    this.woods.update(dt);
    this.raising.update(dt); this.summon(); this.beasts.update(dt); this.rockets(dt);
    if ((this.kept -= dt) < 0) { this.kept = 4; if (this.raising.sites.length) this.keep(); }
    if (this.party <= 0 && !this.raided && (b.lesson < 0 || b.lesson > 9)) { const up = b.promote(); if (up) this.celebrate(up); }
    this.remind(dt);
    this.meet(dt);
    this.raid(dt);
    this.thanked -= dt;
    if (this.stage.nature.wind.length() > 3) this.magic('wind', null, 0);
    if ((this.told -= dt) < 0 && this.news) { this.onNote(this.news[0], this.news[1], '#ffd98a'); this.news = null; }
    if ((this.drawn -= dt) <= 0) { this.drawn = 1; this.wrecked = this.broken(); this.draw(); if (this.folk.active) this.people(false); }
    // --- the board: across the table from whoever is looking
    const giant = t.on && !t.small;
    this.board.visible = giant; this.post.visible = !giant;
    if (giant) {
      const B = t.bench, P = this.board;
      this.v.set(B.at.x - head.x, 0, B.at.z - head.z);
      if (this.v.lengthSq() > 0.01) this.dir.lerp(this.v.normalize(), Math.min(1, dt * 2)).normalize();
      P.position.set(B.at.x + this.dir.x * (B.real + 0.2), B.at.y + 0.24, B.at.z + this.dir.z * (B.real + 0.2));
      P.rotation.set(-0.25, Math.atan2(-this.dir.x, -this.dir.z), 0, 'YXZ');
    } else {
      const y = this.stage.ground(3.4, 3.4);
      this.post.position.set(3.4, y + 2.3, 3.4); this.post.rotation.set(0, Math.PI / 4, 0);
    }
  }

  /** The storehouse, in writing. */
  private draw() {
    const g = this.pen, b = this.books, W = 1024, H = 640;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(20,16,28,0.86)'; g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, 34); g.fill();
    g.strokeStyle = '#ffd98a'; g.lineWidth = 4; g.stroke();
    g.textBaseline = 'alphabetic';
    const text = (t: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'left', weight = 600) => { g.font = `${weight} ${size}px Barlow, system-ui, sans-serif`; g.textAlign = align; g.fillStyle = color; g.fillText(t, x, y); };
    g.font = '400 64px Marcellus, serif'; g.textAlign = 'left'; g.fillStyle = '#ffd98a'; g.fillText('Hearthvale', 48, 88); text(b.ranked ? `A ${RANKS[b.ranked].name.toLowerCase()}${RANKS[b.ranked + 1] ? `, and a ${RANKS[b.ranked + 1].name.toLowerCase()} at ${RANKS[b.ranked + 1].folk} people` : ''}` : 'Where it all begins', 50, 116, 24, DIM, 'left', 500);
    const idle = b.folk.reduce((n, p) => n + (!p.child && !p.job ? 1 : 0), 0);
    text(`${b.folk.length} people  ·  ${b.beds} beds`, W - 48, 62, 40, INK, 'right');
    text(idle ? `${idle} without work` : b.folk.length ? 'Everyone has work' : 'Nobody lives here yet', W - 48, 104, 30, idle ? DOWN : DIM, 'right');
    g.fillStyle = 'rgba(255,217,138,0.35)'; g.fillRect(48, 132, W - 96, 2);
    // (only what the town has, or has a use for)
    const shown = GOODS.filter((k) => k === 'coins' || k === 'wood' || k === 'bread' || k === 'wheat' || k === 'stone' || b.goods[k] >= 1 || b.sites.some((s) => s.role.makes?.[k])), rows = Math.ceil(shown.length / 2), step = Math.min(84, 348 / rows);
    shown.forEach((k: Good, i) => {
      const x = 48 + (i % 2) * 480, y = 134 + step * (Math.floor(i / 2) + 0.72), f = b.flow[k], full = k !== 'coins' && b.goods[k] >= b.room - 0.5;
      text(GOOD_NAME[k], x, y, 40, DIM);
      text(String(Math.floor(b.goods[k])), x + 250, y, 46, full ? '#ffe07a' : INK, 'right', 700);
      text(full ? 'full' : Math.abs(f) < 0.05 ? '' : `${f > 0 ? '+' : '−'}${Math.abs(f) < 10 ? Math.abs(f).toFixed(1) : Math.round(Math.abs(f))} a min`, x + 268, y, 30, full ? '#ffe07a' : f > 0 ? UP : DOWN);
    });
    g.fillStyle = 'rgba(255,217,138,0.35)'; g.fillRect(48, 500, W - 96, 2);
    const n = b.next, hungry = b.folk.length > 0 && b.larder < 1;
    const line = this.raided ? 'Golems in the town. Throw them out' : this.wrecked ? `${this.wrecked} ${this.wrecked === 1 ? 'building is' : 'buildings are'} broken. Hold Restore on ${this.wrecked === 1 ? 'it' : 'them'}` : hungry ? 'No food: nobody new will come. Build a wheat field' : b.beds - b.folk.length < 2 ? 'Every bed is taken. Build homes and more people come' : !n ? (b.full ? 'A full town. All of it is yours' : `A town at ${FULL} people`) : '';
    const l = this.lesson, aim = l ? null : picked(b);
    if ((line && !(l?.task && !this.raided)) || !(l?.task || aim)) text(line || 'The mayor has something to say', W / 2, 556, 34, hungry ? DOWN : INK, 'center');
    else if (l) text(`Now: ${l.task}`, W / 2, 556, 36, '#ffd98a', 'center');
    else if (aim) { const [k, m] = aim.at(b); text(`Goal: ${aim.name}`, 48, 548, 34, '#ffd98a'); text(`${Math.min(k, m).toLocaleString('en-US')} of ${m.toLocaleString('en-US')}`, W - 48, 548, 32, INK, 'right'); bar(g, 48, 562, W - 96, 12, k / m, '#ffd98a'); }
    const helped = b.sites.reduce((k, s) => k + (s.help > 0 ? 1 : 0), 0);
    text(helped ? `Your magic is helping ${helped} ${helped === 1 ? 'place' : 'places'} of work` : `Storehouse holds ${Math.round(b.room)} of each  ·  land ${b.ring} of 6${n ? `, more at ${n.folk} people and ${n.coins} coins` : ''}`, W / 2, 606, 28, helped ? UP : DIM, 'center', 500);
    this.tex.needsUpdate = true;
  }
}

const GOLD = new THREE.Color('#ffd070'), FLARES = ['#ff8a6a', '#8fd0ff', '#a8ff9a', '#ffc0f0', '#ffe08a', '#c0a8ff'];
/** From which ring of land on the town can make something, and so has a use for it. */
const FROM = Object.fromEntries(GOODS.map((g) => [g, Math.min(9, ...Object.values(ROLES).filter((r) => r.makes?.[g]).map((r) => r.ring))])) as Partial<Record<Good, number>>;
/** A small job somebody has for the player: something from the storehouse, or a piece of magic. */
interface Ask { who: number; good?: Good; n: number; kind?: Help; line: string; pay: number; taken: boolean }
