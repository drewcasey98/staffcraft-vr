import * as THREE from 'three';
import type { Stage } from './stage';
import type { Tabletop } from './tabletop';
import type { Villagers } from './villagers';
import { WALKERS } from './villagers';
import { kitOf, own, type Kit, type KitId } from './kit';
import { realm } from './realms';
import { STEAD_PAGES, type Rules } from './workshop';
import { FULL, GOOD_NAME, GOODS, PRICE, ROLES, Stead, type Good, type Help, type Site, type Soul, type Stock } from './stead';
import { Parley, type Reply } from './parley';
import type { Aim } from './spells';
import type { Enemy, Horde } from './enemies';

/**
 * A town that grows, on the table and round your feet. The books are kept by
 * `Stead`; this is what the player sees and touches of them: what each thing in
 * the box costs, the board that says what is in the storehouse, the sign that
 * buys more land, and the people of the books walking about as themselves.
 */
const EDGE = 3, INK = '#fff4dc', DIM = '#c9bda4', UP = '#9fffc0', DOWN = '#ff9a80';
const list = (c: Stock) => GOODS.filter((g) => c[g]).map((g) => `${c[g]} ${GOOD_NAME[g].toLowerCase()}`).join(', ');

export class Township {
  readonly books = new Stead();
  on = false;
  onNote: (title: string, sub: string, color?: string) => void = () => {};
  /** The land on the table is bigger now. */
  onGrown: () => void = () => {};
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

  constructor(private stage: Stage, private table: Tabletop, private folk: Villagers, player: THREE.Group, private horde: Horde) {
    this.parley = new Parley(stage);
    const c = document.createElement('canvas'); c.width = 1024; c.height = 640;
    this.pen = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    const sheet = (w: number) => new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.625), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }));
    // one for the giant, past the far edge of the table, and one on a post by the fountain for whoever is down in the town
    this.board = sheet(0.56); this.board.visible = false; this.board.renderOrder = 30; player.add(this.board);
    this.post = sheet(3.2); this.post.visible = false; stage.scene.add(this.post);
    const b = this.books;
    b.onArrive = (who) => {
      const first = who[0], n = b.folk.length;
      this.onNote(who.length > 1 ? `The ${first.house} family has moved in` : `${first.name} ${first.house} has moved in`, n >= FULL && n - who.length < FULL ? 'Hearthvale is a town now. You built all of it' : `${n} ${n === 1 ? 'person lives' : 'people live'} here now`, '#ffd98a');
      this.people(true);
    };
    this.rules = {
      pages: STEAD_PAGES, most: 140, pieces: 9500, get bell(): [string, string] { return b.raids ? ['Golem raids: on', 'Ring to stop them'] : ['Golem raids: off', 'Ring to allow them']; },
      price: (k: Kit) => { const r = ROLES[k.id]; if (!r) return { text: '', ok: false }; if (r.ring > b.ring) return { text: 'Needs more land', ok: false }; const c = b.cost(k.id); return { text: list(c) || 'Free', ok: b.has(c) }; },
      buy: (k: Kit) => { const no = b.bar(k.id); if (no) return no; b.pay(b.cost(k.id)); return null; },
      refund: (k: Kit, built: boolean) => { const c = built ? b.back(k.id) : this.last(k.id); b.give(c); if (built && list(c)) this.onNote(`${k.name} taken down`, `You get back ${list(c)}`); },
      land: () => { const n = b.next; return !n ? { top: 'All the land', text: 'is yours', ok: false } : b.folk.length < n.folk ? { top: 'More land:', text: `at ${n.folk} people`, ok: false } : { top: 'More land:', text: `${n.coins} coins`, ok: b.goods.coins >= n.coins }; },
      onLand: () => {
        const n = b.next;
        if (!n) return;
        if (!b.grow()) { this.onNote('More land', b.folk.length < n.folk ? `The town needs ${n.folk} people first. It has ${b.folk.length}` : `That costs ${n.coins} coins. You have ${Math.floor(b.goods.coins)}`); stage.fx.sfx.menuPage(); return; }
        this.fit();
        this.onGrown();
        stage.fx.sfx.fanfare(true);
        const open = Object.entries(ROLES).filter(([, r]) => r.ring === b.ring).map(([id]) => kitOf(id as KitId).name);
        this.onNote('The town has more land', open.length ? `You can build now: ${open.join(', ')}` : 'Room for more of everything', '#ffd98a');
      },
    };
  }
  /** What the one that was just paid for cost: the price of one fewer than there would be. */
  private last(kit: string): Stock { return this.books.cost(kit); }

  /** How much land is on the table. */
  private fit() { this.table.resize(this.books.radius + EDGE); this.folk.roam = this.books.radius - 2; }

  /** The valley has been laid out: reads the books, and what the town made while nobody was looking. */
  begin() {
    this.due = 420 + Math.random() * 300;
    this.on = true;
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
  end() { if (!this.on) return; this.on = false; this.bye(); this.rout(); this.read = false; this.board.visible = this.post.visible = false; this.books.save(); }

  /** Something was built, moved or taken down. */
  survey() {
    if (own.slot !== 'stead') return;
    this.books.survey(own.plan.map((i) => ({ key: i, kit: i.k })));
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
  point(aim: Aim | null, dt: number) { this.parley.update(dt, aim); }
  click() { return this.on && this.parley.click(); }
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
    if (i < 0 || i >= this.books.folk.length || !f.listen(i)) return;
    this.with = i;
    f.crown(i, this.crown);
    this.greet();
  }
  private who() { return this.books.folk[this.with]; }
  private sub(p: Soul) {
    const job = p.child ? 'Too young to work' : p.job ? ({ field: 'Farmer', lodge: 'Woodcutter', quarry: 'Stonecutter', windmill: 'Miller', bakery: 'Baker', mine: 'Miner', smithy: 'Smith', stall: 'Trader', inn: 'Innkeeper' } as Record<string, string>)[p.job.kit] ?? 'Worker' : 'Looking for work';
    const hearts = Math.min(5, Math.floor(this.books.hearts[p.index] ?? 0));
    return `${job}  ·  ${p.home ? `lives in a ${p.home.kit === 'tall' ? 'tall house' : p.home.kit}` : 'no bed yet'}${hearts ? '  ·  ' + '♥'.repeat(hearts) : ''}`;
  }
  private talk(line: string, replies: Reply[]) { const p = this.who(); this.parley.say(`${p.name} ${p.house}`, this.sub(p), line, [...replies, { text: 'Goodbye', color: '#c9bda4', act: () => this.bye() }], this.crown); }
  private greet() {
    const p = this.who(), b = this.books, friend = (b.hearts[p.index] ?? 0) >= 2;
    const hello = { merry: friend ? 'There you are! I was hoping you would come by.' : 'Oh, hello! You are the wizard, are you not?', shy: friend ? 'Oh. Hello again. It is good to see you.' : 'Um. Hello. Sorry. Hello.', cross: friend ? 'You again. Good. I have things to say.' : 'Yes? I am busy, you know.', brave: friend ? 'Well met, friend! What news?' : 'Well met, wizard. What can I do for you?' }[p.temper];
    const trader = p.job?.kit === 'stall' || p.job?.kit === 'inn', mine = this.ask?.who === p.index;
    const replies: Reply[] = [{ text: 'How is the town doing?', act: () => this.talk(this.report(), this.menu()) }];
    if (mine && this.ask!.taken) replies.push(this.ask!.good ? { text: `Here you are: ${this.ask!.n} ${GOOD_NAME[this.ask!.good].toLowerCase()}`, color: '#9fffc0', off: b.goods[this.ask!.good] < this.ask!.n, act: () => this.reward(this.ask!) } : { text: 'What was it you wanted again?', act: () => this.talk(this.ask!.line, this.menu()) });
    else replies.push({ text: 'Can I help with anything?', color: '#9fffc0', act: () => this.favour() });
    if (trader) replies.push({ text: 'What do you buy and sell?', color: '#ffe07a', act: () => this.shop() });
    this.talk(mine && !this.ask!.taken ? `${hello} I could use your help, as it happens.` : hello, replies);
  }
  private menu(): Reply[] { return [{ text: 'Something else', act: () => this.greet() }]; }
  /** What the town is shortest of, as one of them would say it. */
  private report() {
    const b = this.books, n = b.folk.length, idle = b.folk.reduce((k, p) => k + (!p.child && !p.job ? 1 : 0), 0), next = b.next;
    if (b.goods.bread < 1 && b.goods.wheat < 1) return 'We are hungry. There is no bread and no wheat. A wheat field would put that right.';
    if (b.beds - n < 2) return 'Every bed is taken. Build more homes and more of us will come down the road.';
    if (b.goods.bread < n && b.count('windmill') && !b.count('bakery')) return 'The mill grinds, but nobody bakes. We need a bakery.';
    if (b.goods.bread < n && !b.count('windmill') && b.ring >= 2) return 'We are living on porridge. A windmill and a bakery would give us bread.';
    if (idle > 1) return `${idle} of us have nothing to do. Give us a field, a quarry, a workshop.`;
    if (b.goods.tools < 1 && b.ring >= 3) return 'Our tools are worn out. A mine and a smithy would have us working half as fast again.';
    if (next && n >= next.folk && b.goods.coins < next.coins) return `We are ready for more land. It costs ${next.coins} coins: a market stall or two would bring those in.`;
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
    const spare = (['wood', 'wheat', 'stone', 'bread', 'flour'] as Good[]).filter((g) => b.goods[g] >= 30), good = spare.length ? pick(spare) : null;
    const why: Partial<Record<Good, string>> = { wood: 'I want to put up a shelf, and a bench for my mother.', wheat: 'For the hens. They have eaten me out of the house.', stone: 'For a step at my door. I keep tripping in the dark.', bread: 'My cousins are visiting. All eleven of them.', flour: 'I am going to bake a cake, and I want it to be a surprise.' };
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
    const b = this.books, g = b.goods, have = (Object.keys(PRICE) as Good[]).filter((k) => g[k] >= 10).sort((x, y) => g[y] - g[x]).slice(0, 2), want = (Object.keys(PRICE) as Good[]).filter((k) => !have.includes(k) && (k !== 'ore' && k !== 'tools' || b.ring >= 3)).sort((x, y) => g[x] - g[y]).slice(0, 2);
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
      if (!b.raids || b.folk.length < 8 || (this.due -= dt) > 0) return;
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
    const what = { rain: 'Rain on the wheat', fire: first.kit === 'smithy' ? 'The forge is roaring' : 'The oven is hot', wind: first.kit === 'windmill' ? 'The sails are flying round' : 'The wind brings timber down', earth: 'Rock breaks loose' }[kind];
    this.onNote(what, `${kitOf(first.kit as KitId).name}: twice the work for three minutes`, '#9fffc0');
    this.stage.fx.sfx.fanfare(true);
  }

  update(dt: number, head: THREE.Vector3) {
    if (!this.on) return;
    const b = this.books, t = this.table;
    b.tick(dt);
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
    g.font = '400 64px Marcellus, serif'; g.textAlign = 'left'; g.fillStyle = '#ffd98a'; g.fillText('Hearthvale', 48, 92);
    const idle = b.folk.reduce((n, p) => n + (!p.child && !p.job ? 1 : 0), 0);
    text(`${b.folk.length} people  ·  ${b.beds} beds`, W - 48, 62, 40, INK, 'right');
    text(idle ? `${idle} without work` : b.folk.length ? 'Everyone has work' : 'Nobody lives here yet', W - 48, 104, 30, idle ? DOWN : DIM, 'right');
    g.fillStyle = 'rgba(255,217,138,0.35)'; g.fillRect(48, 124, W - 96, 2);
    GOODS.forEach((k: Good, i) => {
      const x = 48 + (i % 2) * 480, y = 188 + Math.floor(i / 2) * 84, f = b.flow[k], full = k !== 'coins' && b.goods[k] >= b.room - 0.5;
      text(GOOD_NAME[k], x, y, 40, DIM);
      text(String(Math.floor(b.goods[k])), x + 250, y, 46, full ? '#ffe07a' : INK, 'right', 700);
      text(full ? 'full' : Math.abs(f) < 0.05 ? '' : `${f > 0 ? '+' : '−'}${Math.abs(f) < 10 ? Math.abs(f).toFixed(1) : Math.round(Math.abs(f))} a min`, x + 268, y, 30, full ? '#ffe07a' : f > 0 ? UP : DOWN);
    });
    g.fillStyle = 'rgba(255,217,138,0.35)'; g.fillRect(48, 500, W - 96, 2);
    const n = b.next, hungry = b.folk.length > 0 && b.goods.bread < 1 && b.goods.wheat < 1;
    const line = this.raided ? 'Golems in the town. Throw them out' : this.wrecked ? `${this.wrecked} ${this.wrecked === 1 ? 'building is' : 'buildings are'} broken. Hold Restore on ${this.wrecked === 1 ? 'it' : 'them'}` : hungry ? 'No food: nobody new will come. Build a wheat field' : b.beds - b.folk.length < 2 ? 'Every bed is taken. Build homes and more people come' : !n ? (b.full ? 'A full town. All of it is yours' : `A town at ${FULL} people`) : b.folk.length < n.folk ? `More land at ${n.folk} people` : `More land for ${n.coins} coins: press the sign by the bell`;
    text(line, W / 2, 556, 34, hungry ? DOWN : INK, 'center');
    const helped = b.sites.reduce((k, s) => k + (s.help > 0 ? 1 : 0), 0);
    text(helped ? `Your magic is helping ${helped} ${helped === 1 ? 'place' : 'places'} of work` : `Storehouse holds ${b.room} of each  ·  land ${b.ring} of 6`, W / 2, 602, 28, helped ? UP : DIM, 'center', 500);
    this.tex.needsUpdate = true;
  }
}

/** A small job somebody has for the player: something from the storehouse, or a piece of magic. */
interface Ask { who: number; good?: Good; n: number; kind?: Help; line: string; pay: number; taken: boolean }
