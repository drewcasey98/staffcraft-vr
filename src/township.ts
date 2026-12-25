import * as THREE from 'three';
import type { Stage } from './stage';
import type { Tabletop } from './tabletop';
import type { Villagers } from './villagers';
import { WALKERS } from './villagers';
import { kitOf, own, type Kit, type KitId } from './kit';
import { realm } from './realms';
import { STEAD_PAGES, type Rules } from './workshop';
import { FULL, GOOD_NAME, GOODS, ROLES, Stead, type Good, type Stock } from './stead';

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

  constructor(private stage: Stage, private table: Tabletop, private folk: Villagers, player: THREE.Group) {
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
      pages: STEAD_PAGES, most: 140, pieces: 9500, bell: null,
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
  end() { if (!this.on) return; this.on = false; this.read = false; this.board.visible = this.post.visible = false; this.books.save(); }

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

  update(dt: number, head: THREE.Vector3) {
    if (!this.on) return;
    const b = this.books, t = this.table;
    b.tick(dt);
    if ((this.told -= dt) < 0 && this.news) { this.onNote(this.news[0], this.news[1], '#ffd98a'); this.news = null; }
    if ((this.drawn -= dt) <= 0) { this.drawn = 1; this.draw(); if (this.folk.active) this.people(false); }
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
    const line = hungry ? 'No food: nobody new will come. Build a wheat field' : b.beds - b.folk.length < 2 ? 'Every bed is taken. Build homes and more people come' : !n ? (b.full ? 'A full town. All of it is yours' : `A town at ${FULL} people`) : b.folk.length < n.folk ? `More land at ${n.folk} people` : `More land for ${n.coins} coins: press the sign by the bell`;
    text(line, W / 2, 556, 34, hungry ? DOWN : INK, 'center');
    text(`Storehouse holds ${b.room} of each  ·  land ${b.ring} of 6`, W / 2, 602, 28, DIM, 'center', 500);
    this.tex.needsUpdate = true;
  }
}
