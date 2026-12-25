import * as THREE from 'three';
import type { Stage } from './stage';
import type { HandPose } from './gear';
import type { Bench, Outposts } from './outposts';
import type { Tree } from './world';
import { TILE, sculptMaterial } from './atlas';
import { Cast } from './cast';
import { berth, clash, corners, dice, FIXED, ground, kitOf, KITS, own, sketch, type Item, type Kit } from './kit';

/**
 * Building a village of your own on the table. The box of buildings stands
 * along the edge, six at a time, each as small as the towers of a battle. Pinch
 * one and it grows to its real size on the way over; it turns as your hand
 * turns, and goes down where the frame on the ground says. Whatever already
 * stands can be picked up again the same way, put somewhere else, or thrown
 * back in the box. The bell at the end calls the golems.
 */
interface Page { name: string; list: number[] }
const FREE: Page[] = [{ name: 'Homes', list: [0, 1, 2, 3, 4, 5] }, { name: 'Town', list: [6, 7, 8, 9, 10, 11] }, { name: 'Garden', list: [12, 13, 14, 15, 16, 17] }];
const SMALL = 0.066, WIDE = 0.034, MOST = 80, PIECES = 6200, TABS = 6;
/** The sheet every sign is cut from: eight across and eight down. Buildings first, then the shelves of the box, the bell, and the sign for more land. */
const ACROSS = 8, SHELF = 32, BELL = 40, LAND = 41, BOOK = 42;
const kit = (...ids: string[]) => ids.map((id) => KITS.findIndex((k) => k.id === id));

/**
 * The rules of a town that has to be paid for (see `stead.ts`). Without any,
 * everything in the box is free, as it is in a village that is only for building.
 */
export interface Rules {
  pages: Page[];
  most: number; pieces: number;
  /** What is written under its name, and whether it can be had. */
  price(kit: Kit): { text: string; ok: boolean };
  /** Takes what it costs, or says why not. */
  buy(kit: Kit): string | null;
  /** Work on it starts now: how far along it is, and the seconds it will take. */
  begin(kit: Kit): { level: number; left: number };
  /** It went back in the box unbuilt, or was taken down. */
  refund(kit: Kit, was: Item | null): void;
  /** What the bell and the sign beside it say, and whether the sign can be pressed now. */
  bell: [string, string] | null;
  land(): { top: string; text: string; ok: boolean };
  onLand(): void;
  name(kit: Kit): string;
  /** What is written on the sign for the book of the town, and what happens when it is touched. */
  book(): string;
  onBook(): void;
  /** A finger is over this one, in the box or on the land (`item`), or it is in a hand. */
  watch(kit: Kit, item: Item | null, at: THREE.Vector3, tall: number): void;
  /** Something of the town's own lies under this pinch: it takes nothing else. */
  catch(tip: THREE.Vector3): boolean;
  /** Where the fingers are. */
  feel(points: (THREE.Vector3 | null)[]): void;
}
export const STEAD_PAGES: Page[] = [
  { name: 'Homes', list: kit('cottage', 'tall', 'barn', 'chapel') },
  { name: 'Food', list: kit('field', 'hens', 'windmill', 'bakery', 'dairy', 'dock') },
  { name: 'Work', list: kit('lodge', 'quarry', 'sawmill', 'mine', 'smithy', 'fold') },
  { name: 'Money', list: kit('stall', 'shop', 'tavern', 'post', 'inn') },
  { name: 'Walls', list: kit('tower', 'wall', 'gate') },
  { name: 'Garden', list: kit('tree', 'fence', 'lamp', 'bench', 'cart', 'hay') },
];
const GOOD = new THREE.Color('#9fffc0'), BAD = new THREE.Color('#ff6a50');

interface Grip {
  kit: Kit; model: THREE.Object3D; v: number; a: number; hand0: number | null; a0: number;
  at: THREE.Vector3; size: number;
  /** Where it stood before it was picked up, if it did. */
  was: Item | null;
  spot: { x: number; z: number; a: number } | null;
  tick: number;
  /** It came out of the box, and was paid for there. */
  paid: boolean;
}
interface Fall { model: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; size0: number; size: number; a: number; t: number; dur: number; end: () => void }

export class Workshop {
  on = false;
  /** The bell was rung: let them come. */
  onRing: () => void = () => {};
  /** Something was built or taken away: the lamps, the people and the shadows want to know. */
  onChange: () => void = () => {};
  onNote: (title: string, sub: string) => void = () => {};
  private page = 0;
  private grips: (Grip | null)[] = [null, null];
  private falls: Fall[] = [];
  private stock: { model: THREE.Object3D; v: number }[] = [];
  private thrown = 0;
  private near = [0, 0, 0, 0, 0, 0];
  private spots = Array.from({ length: 6 }, () => new THREE.Vector3());
  private faces = [0, 0, 0, 0, 0, 0];
  private grow = 0;
  private trees = new Map<Item, Tree>();
  private stand: THREE.InstancedMesh;
  private gallows: THREE.InstancedMesh;
  private bell: THREE.InstancedMesh;
  private bellAt = new THREE.Vector3();
  private ding = 0;
  private dingT = 0;
  private rest = 0;
  /** What the town costs, if it costs anything. */
  private rules: Rules | null = null;
  private get pages() { return this.rules?.pages ?? FREE; }
  private written = '';
  private redraw: () => void = () => {};
  private land: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private book: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private wrote = 0;
  private labels: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private tabs: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private frames: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private bench: Bench | null = null;

  constructor(private stage: Stage, private posts: Outposts, atlas: THREE.DataArrayTexture, player: THREE.Group) {
    const mat = sculptMaterial(atlas); mat.vertexColors = true;
    const make = (build: (c: Cast) => void, n: number) => { const c = new Cast(); build(c); const g = c.build(mat, n); g.frustumCulled = g.visible = false; stage.scene.add(g); return g; };
    const wood = { tile: TILE.beam, tint: '#c89058', grain: 0.6, bright: 1.7 };
    this.stand = make((c) => c.shape('tt.stand', [0, 0, 0], wood), 6);
    this.gallows = make((c) => c.shape('tt.gallows', [0, 0, 0], wood), 1);
    this.bell = make((c) => { c.shape('tt.bell', [0, 0, 0], { tile: TILE.steel, tint: '#e8b04a', grain: 0.7 }); c.shape('tt.clapper', [0, 0, 0], { tile: TILE.steel, tint: '#6c6672', grain: 0.7 }); }, 1);
    this.frames = [0, 1].map(() => {
      const f = new THREE.Mesh(new THREE.RingGeometry(Math.SQRT2 * 0.92, Math.SQRT2, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: GOOD, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false }));
      f.visible = false; stage.scene.add(f); return f;
    });
    // --- every name is on one sheet
    const pen = document.createElement('canvas'); pen.width = 2048; pen.height = 1024;
    const g = pen.getContext('2d')!, tex = new THREE.CanvasTexture(pen); tex.colorSpace = THREE.SRGBColorSpace;
    const draw = () => {
      g.clearRect(0, 0, 2048, 1024); g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 7; g.strokeStyle = 'rgba(8,10,20,0.85)';
      const line = (t: string, i: number, size: number, color: string, y = 78) => { const x = (i % ACROSS) * 256 + 128, o = Math.floor(i / ACROSS) * 128 + y; g.font = `600 ${size}px Barlow, system-ui, sans-serif`; g.strokeText(t, x, o, 246); g.fillStyle = color; g.fillText(t, x, o, 246); };
      const R = this.rules;
      KITS.forEach((k, i) => { if (!R) { line(k.name, i, 42, '#ffffff'); return; } const p = R.price(k); line(R.name(k), i, 38, '#ffffff', 52); line(p.text, i, 34, p.ok ? '#9fffc0' : '#ff9a80', 100); });
      this.pages.forEach((p, i) => line(p.name, SHELF + i, 58, '#ffe2a0', 84));
      const [top, sub] = R ? R.bell ?? ['', ''] : ['Ring:', 'golems come'];
      line(top, BELL, 40, '#ffe07a', 50); line(sub, BELL, 38, '#ffffff', 96);
      if (R) { const l = R.land(); line(l.top, LAND, 38, '#ffe07a', 50); line(l.text, LAND, 34, l.ok ? '#9fffc0' : '#ffffff', 96); line('Town book', BOOK, 44, '#ffd98a', 50); line(R.book(), BOOK, 32, '#ffffff', 96); }
      tex.needsUpdate = true;
    };
    draw();
    this.redraw = draw;
    void document.fonts?.ready.then(draw);
    const card = (w: number) => { const l = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: false })); l.visible = false; player.add(l); return l; };
    this.labels = Array.from({ length: 7 }, () => card(0.086));
    this.tabs = Array.from({ length: TABS }, () => card(0.1));
    this.land = card(0.1); this.book = card(0.115);
    this.labels.forEach((l, i) => this.cell(l, i < 6 ? i : BELL));
    this.tabs.forEach((l, i) => this.cell(l, SHELF + i));
    this.cell(this.land, LAND); this.cell(this.book, BOOK);
  }
  private cell(l: THREE.Mesh<THREE.PlaneGeometry>, i: number) {
    const u = (i % ACROSS) / ACROSS, v = 1 - (Math.floor(i / ACROSS) + 1) / 8, uv = l.geometry.attributes.uv;
    [[0, 1], [1, 1], [0, 0], [1, 0]].forEach(([a, b], k) => uv.setXY(k, u + a / ACROSS, v + b / 8)); uv.needsUpdate = true;
  }

  // ---------------------------------------------------------------- open and shut

  /** `rules`: what everything costs, in a town that grows. */
  open(rules: Rules | null = null) {
    if (this.on && rules === this.rules) return;
    this.on = true;
    this.rules = rules; this.written = ''; this.redraw();
    if (!this.stock.length) KITS.forEach((k, i) => this.fill(i, dice(i + own.plan.length * 5)));
    this.show(0);
    this.rest = 1.5;
  }
  close() {
    this.on = false;
    for (const h of [0, 1]) this.back(h);
    for (const f of this.falls.splice(0)) { this.stage.scene.remove(f.model); f.end(); }
    this.hide();
  }
  hide() { for (const o of [...this.stock.map((s) => s.model), ...this.labels, ...this.tabs, ...this.frames, this.land, this.book, this.stand, this.gallows, this.bell]) o.visible = false; }
  private show(page: number) {
    this.page = page; this.grow = 0;
    this.pages[page].list.forEach((k, i) => this.cell(this.labels[i], k));
  }
  /** A fresh one for its stand. */
  private fill(k: number, v: number) {
    const old = this.stock[k];
    if (old) this.stage.scene.remove(old.model);
    const model = this.modelOf(KITS[k], v);
    model.visible = false;
    this.stage.scene.add(model);
    this.stock[k] = { model, v };
  }
  private modelOf(kit: Kit, v: number, level = 1): THREE.Object3D {
    if (kit.id !== 'tree') return this.stage.physics.model(sketch(kit, v, level));
    const m = this.stage.world.treeModel(v % 7 < 4 ? 0 : v % 7 < 5 ? 3 : v % 7 < 6 ? 2 : 1), g = new THREE.Group();
    m.scale.setScalar(1 + (v % 10) * 0.05); g.add(m);
    return g;
  }

  /** Every tree of the plan, once the land has grown. */
  sow() {
    this.trees.clear();
    for (const i of own.plan) if (i.k === 'tree') this.plant(i);
    this.mow();
  }
  private plant(i: Item) { const t = this.stage.world.plant(i.x, i.z, i.a, i.v); this.trees.set(i, t); this.stage.physics.addTree(t); }
  /** No grass comes up through a floor. */
  mow() { for (const i of own.plan) if (i.k !== 'tree') this.clear(i); }
  private clear(i: Item) { const k = kitOf(i.k); const r = Math.max(k.w, k.d) + 0.4; this.stage.terrain.clearGrass(i.x, i.z, r); this.stage.world.tidy(this.v.set(i.x, 0, i.z), r + 0.5); }

  /** Where one of these waits to be picked up: its stand, or the sign that turns to its shelf. In the land; null while the box is away. */
  where(id: string, out: THREE.Vector3) {
    if (!this.on || !this.bench || !this.book.visible) return null;
    const p = this.pages.findIndex((o) => o.list.some((k) => KITS[k].id === id));
    if (p < 0) return null;
    if (p === this.page) return out.copy(this.spots[this.pages[p].list.findIndex((k) => KITS[k].id === id)]).setY(out.y + 0.075 * this.bench.scale);
    return this.bench.player.localToWorld(out.copy(this.tabs[p].position));
  }
  sign(which: 'tabs' | 'land' | 'book', out: THREE.Vector3) { return this.on && this.bench && this.book.visible ? this.bench.player.localToWorld(out.copy((which === 'tabs' ? this.tabs[1] : which === 'land' ? this.land : this.book).position)) : null; }

  holds(hand: number) { return !!this.grips[hand]; }
  get busy() { return !!(this.grips[0] || this.grips[1]); }

  // ---------------------------------------------------------------- what is under the fingers

  private at(tip: THREE.Vector3): Item | null {
    let best: Item | null = null, bd = 1.1 * (this.bench!.scale / 66);
    for (const i of own.plan) {
      const k = kitOf(i.k), c = Math.cos(i.a), s = Math.sin(i.a), dx = tip.x - i.x, dz = tip.z - i.z, y = this.stage.terrain.height(i.x, i.z);
      const d = Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - k.w), Math.max(0, Math.abs(dx * s + dz * c) - k.d), Math.max(0, tip.y - y - k.tall));
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  /** What a pinch would take, and a ring for it. */
  hint(tip: THREE.Vector3 | null): { at: THREE.Vector3; r: number } | null {
    if (!this.on || !tip || !this.bench) return null;
    const near = this.box(tip);
    if (near >= 0) return { at: this.spots[near], r: WIDE * this.bench.scale };
    const i = this.at(tip);
    return i ? { at: new THREE.Vector3(i.x, this.stage.terrain.height(i.x, i.z), i.z), r: Math.max(kitOf(i.k).w, kitOf(i.k).d) + 0.6 } : null;
  }
  /** Which stand, if any. */
  private box(tip: THREE.Vector3) {
    const K = this.bench!.scale;
    return this.spots.findIndex((p) => Math.hypot(p.x - tip.x, p.z - tip.z) < 0.042 * K && tip.y - p.y < 0.13 * K && tip.y - p.y > -0.02 * K);
  }

  grab(hand: number, tip: THREE.Vector3 | null, pose: HandPose | null) {
    if (!this.on || !tip || !this.bench || this.grips[hand]) return false;
    if (this.rules?.catch(tip)) { this.rest = 0.4; return true; }
    const n = this.box(tip), yaw = pose ? this.yaw(pose) : null, s = this.stage;
    if (n >= 0) {
      if (own.plan.length >= (this.rules?.most ?? MOST) || s.physics.pieces.length > (this.rules?.pieces ?? PIECES)) { this.onNote('The land is full', 'Take something away first'); return true; }
      const k = this.pages[this.page].list[n], no = this.rules?.buy(KITS[k]);
      if (no) { this.onNote(this.rules!.name(KITS[k]), no); s.fx.sfx.menuPage(); this.rest = 0.4; return true; }
      const { model, v } = this.stock[k], a = Math.round((this.faces[n] + Math.PI) / (Math.PI / 12)) * (Math.PI / 12);
      this.grips[hand] = { kit: KITS[k], model, v, a, a0: a, hand0: yaw, at: this.spots[n].clone(), size: this.scaleOf(KITS[k]), was: null, spot: null, tick: 0, paid: true };
      s.scene.remove(model);
      this.stock[k] = undefined as never;
      s.scene.add(model); model.visible = true;
      this.fill(k, dice(++this.thrown * 7 + k + own.plan.length));
      this.near[n] = 0;
    } else {
      const i = this.at(tip);
      if (!i) return false;
      const model = this.modelOf(kitOf(i.k), i.v, i.l || 1);
      s.scene.add(model);
      this.grips[hand] = { kit: kitOf(i.k), model, v: i.v, a: i.a, a0: i.a, hand0: yaw, at: new THREE.Vector3(i.x, s.terrain.height(i.x, i.z), i.z), size: 1, was: { ...i }, spot: null, tick: 0, paid: false };
      this.remove(i);
      s.fx.dust(new THREE.Vector3(i.x, s.terrain.height(i.x, i.z) + 0.3, i.z), 1);
    }
    s.fx.sfx.grab(); s.onHaptic(0.6, 60);
    return true;
  }
  private yaw(p: HandPose) { const f = this.v.set(0, 0, 1).applyQuaternion(p.turn); if (Math.hypot(f.x, f.z) < 0.35) f.set(1, 0, 0).applyQuaternion(p.turn); return Math.atan2(f.x, f.z); }
  private scaleOf(k: Kit) { return (SMALL * this.bench!.scale) / Math.max(k.tall * 0.9, Math.max(k.w, k.d) * 2.1); }

  private remove(i: Item) {
    const t = this.trees.get(i), k = own.plan.indexOf(i);
    if (k >= 0) own.plan.splice(k, 1);
    if (t) { this.stage.physics.removeTree(t); this.stage.world.uproot(t); this.trees.delete(i); } else { own.take(i); const o = kitOf(i.k); this.stage.terrain.regrow(new THREE.Vector3(i.x, 0, i.z), Math.max(o.w, o.d) + 1.6); this.mow(); }
    own.save(); this.onChange();
  }
  private build(i: Item) {
    own.plan.push(i);
    if (i.k === 'tree') this.plant(i); else { if (i.l !== 0) this.put(i); this.clear(i); }
    own.save(); this.onChange();
  }
  private put(i: Item) {
    const ph = this.stage.physics, from = ph.upcoming;
    ph.startVillage();
    own.put(i, ground(i, (x, z) => this.stage.terrain.height(x, z)));
    ph.finishVillage(new Set(Array.from({ length: ph.upcoming - from }, (_, k) => from + k)));
  }
  /** The work on it is done: it stands there now, or stands there bigger than before. */
  raise(i: Item) { own.take(i); this.put(i); own.save(); this.onChange(); }

  /** Can it stand exactly there? */
  private fits(k: Kit, x: number, z: number, a: number) {
    const o = { k: k.id, x, z, a }, { terrain } = this.stage, B = this.bench!;
    if (!B.inside(x, z, 3.3)) return false;
    if (k.id === 'dock') { const s = Math.sin(a), c = Math.cos(a); return B.inside(x + s * 4.2, z + c * 4.2, 0.4) && terrain.waterDepth(x + s * 4, z + c * 4) > 0 && !terrain.waterDepth(x - s * 3.8, z - c * 3.8) && !FIXED.some((f) => Math.hypot(f.x - x, f.z - z) < f.r + 3) && !own.plan.some((i) => Math.hypot(i.x - x, i.z - z) < 16 && clash(i, o)); }
    let lo = 1e9, hi = -1e9;
    for (const [cx, cz] of corners(o)) { if (!B.inside(cx, cz, 0.4)) return false; const y = terrain.height(cx, cz); lo = Math.min(lo, y); hi = Math.max(hi, y); if (terrain.waterDepth(cx, cz) > 0) return false; }
    if (hi - lo > 0.9) return false;
    const r = Math.min(k.w, k.d);
    for (const f of FIXED) { const c = Math.cos(a), s = Math.sin(a), dx = f.x - x, dz = f.z - z; if (Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - k.w), Math.max(0, Math.abs(dx * s + dz * c) - k.d)) < f.r - 0.1) return false; }
    void r;
    return !own.plan.some((i) => Math.hypot(i.x - x, i.z - z) < 16 && clash(i, o));
  }
  /** Where it goes if it is let go here: the nearest place with room for it. */
  private spot(g: Grip, x: number, z: number) {
    if (g.kit.id === 'dock') { const wet = (px: number, pz: number) => this.stage.terrain.waterDepth(px, pz) > 0; for (const n of [0, 1.5, -1.5, 3, -3, 4.5, -4.5, 6, -6, 8, -8]) { const b = berth(x, z, wet, n); if (b && this.fits(g.kit, b.x, b.z, b.a)) return b; } return null; }
    const a = Math.round(g.a / (Math.PI / 12)) * (Math.PI / 12);
    for (let r = 0; r <= 7; r += 0.7) for (let k = 0; k < (r ? 14 : 1); k++) { const t = (k / 14) * 6.283 + r, px = x + Math.cos(t) * r, pz = z + Math.sin(t) * r; if (this.fits(g.kit, px, pz, a)) return { x: px, z: pz, a }; }
    return null;
  }

  drop(hand: number) {
    const g = this.grips[hand], B = this.bench;
    if (!g || !B) return;
    this.grips[hand] = null;
    this.frames[hand].visible = false;
    const over = B.inside(g.at.x, g.at.z, -1), s = this.stage;
    const spot = over ? g.spot : null;
    if (spot) {
      const to = new THREE.Vector3(spot.x, ground({ k: g.kit.id, ...spot }, (x, z) => s.terrain.height(x, z)), spot.z);
      this.falls.push({ model: g.model, from: g.at.clone(), to, size0: g.size, size: 1, a: spot.a, t: 0, dur: 0.22, end: () => { const n = g.was ? { level: g.was.l, left: g.was.w } : this.rules?.begin(g.kit); this.build({ k: g.kit.id, x: spot.x, z: spot.z, a: spot.a, v: g.v, l: n?.level, w: n?.left }); s.fx.dust(to.clone().setY(to.y + 0.3), 2); s.fx.sfx.at(to).thud(0.5); s.fx.sfx.click(); s.onHaptic(0.7, 70); } });
      return;
    }
    // no room for it, or out over the table: back where it was, or back in the box
    if (g.was && over) { const w = g.was, to = new THREE.Vector3(w.x, s.terrain.height(w.x, w.z), w.z); this.falls.push({ model: g.model, from: g.at.clone(), to, size0: g.size, size: 1, a: w.a, t: 0, dur: 0.3, end: () => this.build(w) }); return; }
    this.rules?.refund(g.kit, g.paid ? null : g.was);
    const n = this.pages[this.page].list.indexOf(KITS.indexOf(g.kit)), to = (n >= 0 ? this.spots[n] : g.at).clone(); s.fx.sfx.whoosh();
    if (n < 0) to.y -= 0.05 * B.scale;
    this.falls.push({ model: g.model, from: g.at.clone(), to, size0: g.size, size: 0.02, a: g.a, t: 0, dur: 0.3, end: () => {} });
  }
  /** Out of the hand and back to where it came from, at once. */
  private back(hand: number) {
    const g = this.grips[hand];
    if (!g) return;
    this.grips[hand] = null; this.frames[hand].visible = false;
    this.stage.scene.remove(g.model);
    if (g.was) this.build(g.was); else this.rules?.refund(g.kit, null);
  }

  // ---------------------------------------------------------------- each frame

  update(dt: number, bench: Bench, points: (THREE.Vector3 | null)[], poses: (HandPose | null)[]) {
    this.bench = bench;
    if (!this.on) return;
    const K = bench.scale, s = this.stage;
    this.grow = Math.min(1, this.grow + dt * 3.2);
    this.rest = Math.max(0, this.rest - dt);
    // --- the row along the edge
    const list = this.pages[this.page].list, turn = (i: number) => this.posts.beside(i, bench), R = this.rules;
    this.stock.forEach((o, k) => { if (o) o.model.visible = list.includes(k); });
    for (let i = list.length; i < 6; i++) { this.labels[i].visible = false; this.stand.setMatrixAt(i, this.m.makeScale(0, 0, 0)); }
    // what things cost changes as the storehouse fills
    if (R && (this.wrote -= dt) <= 0) { this.wrote = 0.5; const now = KITS.map((k) => R.price(k)).map((p) => p.text + p.ok).join() + R.land().text + R.land().ok + (R.bell?.[0] ?? '') + R.book(); if (now !== this.written) { this.written = now; this.redraw(); } }
    list.forEach((k, i) => {
      const b = turn(i), o = this.stock[k], close = points.some((p, h) => p && !this.grips[h] && this.box(p) === i), g = THREE.MathUtils.clamp(this.grow * 2.2 - i * 0.2, 0, 1);
      this.near[i] += ((close ? 1 : 0) - this.near[i]) * Math.min(1, dt * 10);
      this.spots[i].copy(b.at); this.faces[i] = b.face;
      this.labels[i].visible = true; this.labels[i].position.copy(b.label); this.labels[i].rotation.set(-0.95, b.turn, 0, 'YXZ');
      o.model.position.copy(b.at).y += (0.012 + 0.012 * this.near[i]) * K;
      o.model.rotation.set(0, b.face + 0.45, 0);
      o.model.scale.setScalar(Math.max(0.001, this.scaleOf(KITS[k]) * (1 + 0.16 * this.near[i]) * g * (2 - g)));
      this.stand.setMatrixAt(i, this.m.compose(b.at, this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, b.face + i), this.s.setScalar((0.041 * K) / 0.62)));
    });
    this.stand.visible = true; this.stand.instanceMatrix.needsUpdate = true;
    // --- three signs in front of it: other shelves of the box
    this.tabs.forEach((t, i) => { if (i >= this.pages.length) t.visible = false; });
    this.pages.forEach((_, i) => {
      const b = this.posts.beside(this.pages.length > 5 ? 0.7 + i * 1.08 : this.pages.length > 4 ? 0.95 + i * 1.2 : this.pages.length > 3 ? 0.9 + i * 1.4 : 1.4 + i * 1.6, bench, 0.112), t = this.tabs[i], on = i === this.page;
      t.visible = true; t.position.copy(b.label); t.rotation.set(-0.95, b.turn, 0, 'YXZ');
      t.material.opacity = on ? 1 : 0.55; t.scale.setScalar(on ? 1.12 : 0.92);
      const w = bench.player.localToWorld(this.v.copy(t.position));
      if (!on && this.rest <= 0 && !this.busy && points.some((p) => p && Math.hypot(p.x - w.x, p.z - w.z) < 0.028 * K && Math.abs(p.y - w.y) < 0.035 * K)) { this.show(i); this.rest = 0.5; s.fx.sfx.menuPage(); s.onHaptic(0.4, 40); }
    });
    // --- the bell
    const e = turn(6), big = (0.082 * K) / 1.1, rung = !R || !!R.bell;
    this.bellAt.copy(e.at); this.dingT += dt; this.ding *= Math.exp(-dt * 1.1);
    this.labels[6].visible = rung; this.labels[6].position.copy(e.label); this.labels[6].rotation.set(-0.95, e.turn, 0, 'YXZ');
    this.gallows.visible = this.bell.visible = rung;
    this.gallows.setMatrixAt(0, this.m.compose(e.at, this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, e.face), this.s.setScalar(big)));
    this.bell.setMatrixAt(0, this.m.compose(this.v.copy(e.at).setY(e.at.y + 0.96 * big), this.q.setFromEuler(new THREE.Euler(this.ding * Math.sin(this.dingT * 11), e.face, 0, 'YXZ')), this.s.setScalar(big)));
    this.gallows.instanceMatrix.needsUpdate = this.bell.instanceMatrix.needsUpdate = true;
    if (rung && this.rest <= 0 && !this.busy && points.some((p) => p && Math.hypot(p.x - e.at.x, p.z - e.at.z) < 0.03 * K && p.y - e.at.y < 0.085 * K && p.y > e.at.y - 0.02 * K)) { this.rest = 3; this.ding = 0.7; this.dingT = 0; s.fx.sfx.bell(); s.onHaptic(0.7, 120); this.onRing(); if (!this.on) return; }
    // --- more land, in a town that grows: a sign beside the bell, pressed with a finger
    this.land.visible = !!R;
    if (R) {
      const b = this.posts.beside(rung ? 7.5 : 6.3, bench), l = this.land, ok = R.land().ok;
      l.position.copy(b.label); l.rotation.set(-0.95, b.turn, 0, 'YXZ'); l.scale.setScalar(ok ? 1.25 + 0.06 * Math.sin(this.dingT * 5) : 1.1);
      const w = bench.player.localToWorld(this.v.copy(l.position));
      if (this.rest <= 0 && !this.busy && points.some((p) => p && Math.hypot(p.x - w.x, p.z - w.z) < 0.034 * K && Math.abs(p.y - w.y) < 0.035 * K)) { this.rest = 1.2; R.onLand(); if (!this.on) return; }
    }
    // --- the book of the town, at the other end
    this.book.visible = !!R;
    if (R) {
      const b = this.posts.beside(-0.55, bench, 0.118), l = this.book;
      l.position.copy(b.label); l.rotation.set(-0.95, b.turn, 0, 'YXZ');
      const w = bench.player.localToWorld(this.v.copy(l.position));
      if (this.rest <= 0 && !this.busy && points.some((p) => p && Math.hypot(p.x - w.x, p.z - w.z) < 0.034 * K && Math.abs(p.y - w.y) < 0.035 * K)) { this.rest = 1.2; s.fx.sfx.click(); s.onHaptic(0.4, 40); R.onBook(); }
      R.feel(points);
      // --- whatever a finger is over has something to say for itself
      for (const h of [1, 0]) {
        const g = this.grips[h], p = points[h];
        if (g) { R.watch(g.kit, null, g.at, g.kit.tall * g.size); break; }
        if (!p) continue;
        const n = this.box(p);
        if (n >= 0) { const k = KITS[list[n]]; if (k) R.watch(k, null, this.spots[n], 0.07 * K); break; }
        const i = this.at(p);
        if (i) { R.watch(kitOf(i.k), i, this.v.set(i.x, s.terrain.height(i.x, i.z), i.z), kitOf(i.k).tall); break; }
      }
    }
    // --- in the hand
    for (const h of [0, 1]) {
      const g = this.grips[h], tip = points[h], pose = poses[h], f = this.frames[h];
      if (!g) { f.visible = false; continue; }
      if (pose) { const y = this.yaw(pose); if (g.hand0 === null) g.hand0 = y; g.a = g.a0 + Math.atan2(Math.sin(y - g.hand0), Math.cos(y - g.hand0)) * 1.4; }
      const over = tip ? bench.inside(tip.x, tip.z, -2) : false, want = over || g.was ? 1 : this.scaleOf(g.kit) * 1.2;
      g.size += (want - g.size) * Math.min(1, dt * 9);
      if (tip) g.at.lerp(this.v.copy(tip).setY(tip.y - g.kit.tall * 0.8 * g.size), Math.min(1, dt * 28));
      g.model.position.copy(g.at); g.model.rotation.set(0, g.a, 0); g.model.scale.setScalar(g.size);
      if ((g.tick -= dt) <= 0 && tip) { g.tick = 0.06; g.spot = over ? this.spot(g, tip.x, tip.z) : null; }
      f.visible = over;
      const o = g.spot ?? { x: g.at.x, z: g.at.z, a: g.a };
      f.position.set(o.x, s.ground(o.x, o.z) + 0.35, o.z); f.rotation.set(0, o.a, 0); f.scale.set(g.kit.w + 0.25, 1, g.kit.d + 0.25);
      f.material.color.copy(g.spot ? GOOD : BAD);
    }
    for (let i = this.falls.length - 1; i >= 0; i--) {
      const f = this.falls[i]; f.t = Math.min(1, f.t + dt / f.dur);
      const k = f.t * f.t;
      f.model.position.lerpVectors(f.from, f.to, k); f.model.rotation.set(0, f.a, 0); f.model.scale.setScalar(f.size0 + (f.size - f.size0) * k);
      if (f.t >= 1) { this.falls.splice(i, 1); s.scene.remove(f.model); f.end(); }
    }
  }
}
