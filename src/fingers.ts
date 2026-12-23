import * as THREE from 'three';
import type { Stage } from './stage';
import type { Load, Piece } from './pieces';
import type { Tree } from './world';
import type { Enemy, Horde } from './enemies';
import type { HandPose } from './gear';
import { TILE } from './atlas';
import { FOUNTAIN, WELL } from './nature';

/**
 * Taking the village apart with your fingers. Pinch a roof and the whole roof
 * comes off the house, and there is the room under it. Pinch a wall and the
 * house comes up in your hand; a tree comes out by its roots; a stone is a
 * stone. It turns as your hand turns.
 *
 * Let go of it close to where it belongs and it clicks back into place. Let go
 * low over open ground, or over another roof, and it stands there from now on.
 * From any higher it falls and breaks, and thrown it goes where it was thrown,
 * through whoever is in the way.
 */
const PICK = 1.15, LOW = 5, WIDEST = 19; // metres of village, for a hand of the usual size
const UPRIGHT = 0.72; // how upright a thing has to be to be stood on the ground (cosine)

interface Grip {
  load: Load | null;
  tree: Tree | null; mesh: THREE.Mesh | null;
  /** Where the fingers are, and how it has turned since they closed. */
  at: THREE.Vector3; turn: THREE.Quaternion; hand0: THREE.Quaternion | null;
  vel: THREE.Vector3; last: THREE.Vector3;
  /** Its middle and its foot, from the fingers, as it stood when they closed. How far its foot was sunk in the ground. */
  mid: THREE.Vector3; foot: number; half: THREE.Vector2; sunk: number;
  structure: number;
}
/** What a pinch here would take. */
interface Find { list: Piece[]; tree: Tree | null; roof: number; structure: number; at: THREE.Vector3; rx: number; rz: number; yaw: number }
interface Glide { g: Grip; at0: THREE.Vector3; turn0: THREE.Quaternion; at: THREE.Vector3; turn: THREE.Quaternion; t: number; end: () => void }
interface Flight { mesh: THREE.Mesh; tree: Tree; vel: THREE.Vector3; spin: THREE.Vector3 }

const CANDLE = new THREE.Color('#ffb060');
const UP = THREE.Object3D.DEFAULT_UP, DOWN = new THREE.Vector3(0, -1, 0);
const UPSIDE = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

export class Fingers {
  private grips: (Grip | null)[] = [null, null];
  private glides: Glide[] = [];
  private flights: Flight[] = [];
  /** Where trees grew before somebody pulled them up. */
  private grew = new Map<Tree, { x: number; y: number; z: number; rot: number }>();
  /** Rooms that have been looked into, and what is in them. */
  private rooms = new Map<number, Piece[]>();
  private seen = new Set<number>();
  private rings: THREE.Mesh[];
  private hinted: { p: Piece | null; f: Find | null }[] = [{ p: null, f: null }, { p: null, f: null }];
  private struck = new Map<Enemy, number>();
  private clock = 0;
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  /** A roof came off, a house stands somewhere else. */
  onRoof: (structure: number) => void = () => {};
  onMoved: (structure: number) => void = () => {};
  onNote: (title: string, sub: string) => void = () => {};
  private told = false;
  private hovered = 0;

  constructor(private stage: Stage, private horde: Horde) {
    this.rings = [0, 1].map(() => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 6, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff0c0', transparent: true, opacity: 0.85, fog: false, toneMapped: false }));
      m.visible = false;
      stage.scene.add(m);
      return m;
    });
  }

  holds(hand: number) { return !!this.grips[hand]; }
  /** Every tree back where it grew, and nothing in either hand. Call before the village is rebuilt. */
  clear() {
    const touched = this.touched;
    this.touched = false;
    for (const g of [...this.grips, ...this.glides.map((o) => o.g), ...this.flights]) if (g?.mesh) this.stage.scene.remove(g.mesh);
    this.grips = [null, null];
    this.glides.length = this.flights.length = 0;
    for (const [t, o] of this.grew) Object.assign(t, o);
    for (const t of this.grew.keys()) this.stage.physics.removeTree(t);
    this.grew.clear(); this.rooms.clear(); this.seen.clear(); this.struck.clear();
    for (const h of this.hinted) h.p = h.f = null;
    this.hush();
    return touched;
  }
  private touched = false;
  hush() { for (const r of this.rings) r.visible = false; }

  // ---------------------------------------------------------------- what is under the fingers

  /** How far a point is from the skin of a piece. */
  private gap(p: Piece, at: THREE.Vector3) {
    this.v.subVectors(at, p.pos).applyQuaternion(this.q.copy(p.quat).invert());
    return Math.hypot(Math.max(0, Math.abs(this.v.x) - p.size.x / 2), Math.max(0, Math.abs(this.v.y) - p.size.y / 2), Math.max(0, Math.abs(this.v.z) - p.size.z / 2));
  }

  private find(hand: number, tip: THREE.Vector3, big: number): Find | null {
    const ph = this.stage.physics, reach = PICK * big, other = this.grips[1 - hand]?.load?.list ?? [];
    let best: Piece | null = null, bd = reach;
    for (const p of [...ph.around(tip.x, tip.z, reach + 4), ...other]) {
      if (p.gone || p.owner || p.locked || (p.kind === 'kinematic' && !ph.carried.has(p)) || p.pos.distanceTo(tip) > p.radius + reach) continue;
      const d = this.gap(p, tip) + (p.kind === 'dynamic' ? 0.1 : 0);
      if (d < bd) { bd = d; best = p; }
    }
    let tree: Tree | null = null;
    for (const t of this.stage.world.trees) {
      if (!t.alive || Math.abs(t.x - tip.x) > 6 || Math.abs(t.z - tip.z) > 6 || tip.y < t.y - reach || tip.y > t.y + t.height + reach) continue;
      const k = THREE.MathUtils.clamp((tip.y - t.y) / t.height, 0, 1), wide = (k < 0.3 ? 0.3 : 1.3 * (1.15 - k)) * t.scale, d = Math.max(0, Math.hypot(t.x - tip.x, t.z - tip.z) - wide);
      if (d < bd) { bd = d; tree = t; }
    }
    if (tree) return { list: [], tree, roof: 0, structure: -1, at: this.v.set(tree.x, tree.y + 0.3, tree.z).clone(), rx: 1.3 * tree.scale + 0.5, rz: 1.3 * tree.scale + 0.5, yaw: 0 };
    if (!best) return null;
    const was = this.hinted[hand];
    if (was.p === best && was.f && was.f.list.every((p) => !p.gone && p.kind === best!.kind)) return was.f;
    was.p = best;
    return (was.f = this.group(best));
  }

  /** Everything that comes with a piece. */
  private group(p: Piece): Find | null {
    const ph = this.stage.physics, up = (o: Piece) => !o.gone && !o.owner && !o.locked && o.kind === p.kind;
    let list = [p], roof = 0;
    if (p.kind !== 'dynamic' && p.structure >= 0) {
      const all = ph.members(p.structure), box = ph.footprint(p.structure);
      if (p.roof) { roof = p.roof; list = ph.withLoad(all.filter((o) => up(o) && o.roof === roof)); }
      else if (box && box.max.x - box.min.x < WIDEST && box.max.y - box.min.y < WIDEST) {
        // the water comes up out of the ground there: these stay where they are
        for (const s of [FOUNTAIN, WELL]) if (s.x > box.min.x && s.x < box.max.x && s.z > box.min.y && s.z < box.max.y) return null;
        list = ph.withLoad([...all.filter(up), ...(this.rooms.get(p.structure) ?? []).filter(up)]);
      }
    }
    const min = new THREE.Vector3(1e9, 1e9, 1e9), max = new THREE.Vector3(-1e9, -1e9, -1e9), yaw = this.yaw(p.roof ? list.find((o) => o.tile === TILE.beam)?.quat ?? p.quat : p.quat);
    const back = new THREE.Quaternion().setFromAxisAngle(UP, -yaw);
    for (const o of list) { this.v.copy(o.pos).applyQuaternion(back); const r = Math.min(o.radius, 0.9); min.min(this.w.copy(this.v).subScalar(r)); max.max(this.w.copy(this.v).addScalar(r)); }
    const at = min.clone().add(max).multiplyScalar(0.5).applyQuaternion(back.invert());
    at.y = min.y + 0.5;
    return { list, tree: null, roof, structure: p.structure, at, rx: (max.x - min.x) * 0.6 + 0.2, rz: (max.z - min.z) * 0.6 + 0.2, yaw };
  }
  private yaw(q: THREE.Quaternion) { const x = this.v.set(1, 0, 0).applyQuaternion(q); return Math.hypot(x.x, x.z) < 0.3 ? 0 : Math.atan2(-x.z, x.x); }

  // ---------------------------------------------------------------- closing and opening

  grab(hand: number, tip: THREE.Vector3 | null, pose: HandPose | null, big: number) {
    if (!tip || this.grips[hand]) return false;
    const f = this.find(hand, tip, big);
    if (!f) return false;
    const s = this.stage, ph = s.physics;
    const g: Grip = {
      load: null, tree: f.tree, mesh: null, at: tip.clone(), turn: new THREE.Quaternion(), hand0: pose ? pose.turn.clone().invert() : null, vel: new THREE.Vector3(), last: tip.clone(),
      mid: f.at.clone().sub(tip).setY(0), foot: 0, half: new THREE.Vector2(f.rx, f.rz), sunk: 0, structure: f.roof ? -1 : f.structure,
    };
    if (f.tree) {
      const t = f.tree;
      if (!this.grew.has(t)) this.grew.set(t, { x: t.x, y: t.y, z: t.z, rot: t.rot });
      g.mesh = s.world.pluck(t);
      ph.removeTree(t);
      g.foot = t.y - tip.y;
      s.fx.dust(this.v.set(t.x, t.y + 0.3, t.z), 1.2);
      s.fx.sfx.at(tip).crack();
    } else {
      if (f.roof) this.furnish(f.roof, f.list[0]);
      // whatever turns on it (the sails of a mill) comes loose
      if (!f.roof && f.list.length > 1) for (const p of ph.members(f.structure)) if (p.owner && !p.gone && p.kind === 'kinematic') ph.orphan(p);
      const from = this.grips[1 - hand]?.load; // out of a house in the other hand
      if (from) for (const p of f.list) { const i = from.list.indexOf(p); if (i >= 0) { from.list.splice(i, 1); from.off.splice(i, 1); from.turn.splice(i, 1); } }
      if (from && !from.list.length) this.grips[1 - hand] = null; // handed over
      g.foot = this.lowest(f.list) - tip.y;
      if (f.list.some((p) => p.grounded)) g.sunk = THREE.MathUtils.clamp(g.foot + tip.y - s.ground(f.at.x, f.at.z), -1.2, 0.1);
      g.load = ph.pickUp(f.list, tip);
      for (let i = 0; i < 4 && f.list.length > 1; i++) s.fx.dust(this.v.copy(f.at).add(this.w.set((i & 1 ? 1 : -1) * f.rx * 0.7, 0, (i & 2 ? 1 : -1) * f.rz * 0.7).applyAxisAngle(UP, f.yaw)), 1);
      s.fx.sfx.at(tip).crack();
      if (f.list.length > 8) s.fx.sfx.at(tip).bump();
      if (f.roof) this.onRoof(f.structure);
    }
    this.grips[hand] = g;
    this.touched = true;
    for (const h of this.hinted) h.p = h.f = null;
    s.onHaptic(0.7, 60);
    return true;
  }

  private lowest(list: Piece[]) {
    let y = Infinity;
    for (const p of list) if (!p.gone) y = Math.min(y, p.pos.y - UPSIDE.reduce((n, a, i) => n + Math.abs(this.v.copy(a).applyQuaternion(p.quat).y) * p.size.getComponent(i) / 2, 0));
    return y;
  }

  /** How what it was built on has moved since it was built, or null if too little of that is left. */
  private frame(list: Piece[]): THREE.Matrix4 | null {
    const all = new Set(list), under = new Set<Piece>();
    for (const p of list) for (const o of this.stage.physics.footing(p)) if (!all.has(o)) under.add(o);
    if (!under.size) return new THREE.Matrix4();
    const up = [...under].filter((o) => !o.gone && (o.kind === 'fixed' || this.stage.physics.carried.has(o)));
    return up.length < under.size * 0.5 ? null : this.since(up[0]);
  }
  private since(p: Piece) {
    const one = new THREE.Vector3(1, 1, 1);
    return new THREE.Matrix4().compose(p.pos, p.quat, one).multiply(new THREE.Matrix4().compose(p.home.p, p.home.q, one).invert());
  }

  /** The highest thing under it: the ground, or something that stands there. */
  private under(g: Grip, turn: THREE.Quaternion) {
    const { physics, terrain } = this.stage, from = g.at.y + g.foot + 1.6;
    let y = -Infinity, piece: Piece | null = null;
    for (const [a, b] of [[0, 0], [0.6, 0.5], [-0.6, 0.5], [0.6, -0.5], [-0.6, -0.5]]) {
      const x = this.w.set(g.mid.x, 0, g.mid.z).applyQuaternion(turn).add(g.at).x + a * g.half.x * 0.8, z = this.w.z + b * g.half.y * 0.8;
      if (!a) y = Math.max(y, terrain.height(x, z));
      const hit = physics.raycast(this.v.set(x, from, z), DOWN, 40);
      if (hit?.piece && !hit.piece.owner && hit.piece.kind === 'fixed' && hit.normal.y > 0.3 && hit.point.y > y + 0.25) { y = hit.point.y; piece = hit.piece; }
    }
    return { y, piece };
  }

  /** The hand opened. `inside`: is this over the land? */
  drop(hand: number, big: number, inside: (x: number, z: number, pad?: number) => boolean) {
    const g = this.grips[hand];
    if (!g) return;
    this.grips[hand] = null;
    const s = this.stage, ph = s.physics, slow = g.vel.length() < 26 * big, upright = this.v.copy(UP).applyQuaternion(g.turn).y > UPRIGHT;
    const flat = new THREE.Quaternion().setFromAxisAngle(UP, this.yaw(g.turn));
    const list = g.load?.list.filter((p) => !p.gone) ?? [], single = list.length === 1;
    // --- back where it came from
    if (slow && g.load && list.length && list.every((p) => !p.temp || list.length > 1)) {
      const lead = list.findIndex((p) => !p.temp), p = list[lead], T = p && this.frame(list);
      if (T) {
        const one = new THREE.Vector3(1, 1, 1), i = g.load.list.indexOf(p);
        // where the fingers would have to be for the first piece to be home, and so all of it
        const want = T.clone().multiply(new THREE.Matrix4().compose(p.home.p, p.home.q, one)), pos = new THREE.Vector3(), quat = new THREE.Quaternion();
        want.decompose(pos, quat, one);
        const turn = quat.clone().multiply(g.load.turn[i].clone().invert()), at = pos.sub(this.v.copy(g.load.off[i]).applyQuaternion(turn));
        const away = this.v.copy(g.mid).applyQuaternion(turn).add(at).distanceTo(this.w.copy(g.mid).applyQuaternion(g.turn).add(g.at));
        if (away < (single ? 2 : 3.2) * big && turn.angleTo(g.turn) < (single ? 3.2 : 0.85)) { this.glide(g, at, turn, () => this.home(g)); return; }
      }
    } else if (slow && g.tree) {
      const o = this.grew.get(g.tree)!, at = new THREE.Vector3(o.x, o.y, o.z);
      if (at.distanceTo(this.foot(g)) < 2.2 * big) { const turn = new THREE.Quaternion(); this.glide(g, at.sub(this.v.copy(g.mid).setY(g.foot)), turn, () => this.plant(g, 0, true)); return; }
    }
    // --- on the ground, or on top of something
    const c = this.foot(g);
    if (slow && upright && (g.tree || !single || list[0].size.y > 1) && inside(c.x, c.z, 0.6)) {
      const { y, piece } = this.under(g, flat), at = g.at.clone().setY(y - g.foot + (piece ? 0 : g.sunk));
      if (g.at.y - at.y < LOW * big) {
        this.glide(g, at, flat, () => {
          if (g.tree) { this.plant(g, this.yaw(flat)); return; }
          ph.stand(g.load!, false, piece);
          this.thump(g);
          if (g.structure >= 0) this.onMoved(g.structure);
        });
        return;
      }
    }
    // --- thrown, or dropped from too high
    const vel = g.vel.clone().multiplyScalar(0.75).clampLength(0, 120);
    if (g.tree) this.flights.push({ mesh: g.mesh!, tree: g.tree, vel, spin: new THREE.Vector3(vel.z, 0, -vel.x).multiplyScalar(0.06).clampLength(0.3, 5) });
    else ph.scatter(g.load!, vel, list.length > 1 ? 1.5 : 0.8);
    if (!slow) s.fx.sfx.at(g.at).whoosh();
  }
  private foot(g: Grip) { return this.v.copy(g.mid).setY(g.foot).applyQuaternion(g.turn).add(g.at).clone(); }

  private glide(g: Grip, at: THREE.Vector3, turn: THREE.Quaternion, end: () => void) { this.glides.push({ g, at0: g.at.clone(), turn0: g.turn.clone(), at, turn, t: 0, end }); }

  /** On what it was built on. If that is a house in the other hand, it is part of that again. */
  private home(g: Grip) {
    const ph = this.stage.physics, list = g.load!.list, all = new Set(list);
    const under = list.flatMap((p) => ph.footing(p)).find((o) => !all.has(o) && !o.gone && ph.carried.has(o)), host = under && this.grips.find((o) => o?.load?.list.includes(under));
    if (host) {
      const back = host.turn.clone().invert();
      for (const p of list) if (!p.gone) { host.load!.list.push(p); host.load!.off.push(p.pos.clone().sub(host.at).applyQuaternion(back)); host.load!.turn.push(back.clone().multiply(p.quat)); }
    } else {
      ph.stand(g.load!, true);
      if (g.structure >= 0) this.onMoved(g.structure);
    }
    this.thump(g);
  }
  private plant(g: Grip, yaw: number, back = false) {
    const t = g.tree!, s = this.stage, o = this.grew.get(t)!, at = this.foot(g);
    s.scene.remove(g.mesh!);
    if (back) Object.assign(t, o); else { t.x = at.x; t.y = at.y; t.z = at.z; t.rot += yaw; }
    s.world.replant();
    t.alive = true;
    s.physics.addTree(t);
    this.thump(g);
  }
  private thump(g: Grip) {
    const { fx } = this.stage, at = this.foot(g);
    fx.dust(at, Math.min(4, 1 + g.half.x * 0.5));
    if (g.half.x > 2) fx.sfx.at(at).bump();
    fx.sfx.click();
    this.stage.onHaptic(0.6, 50);
  }

  // ---------------------------------------------------------------- the room under a roof

  /** Somebody lives here: a bed, a table, a stool or two, and a candle left burning. */
  private furnish(id: number, tile: Piece) {
    const ph = this.stage.physics, r = ph.roofs.get(id);
    if (!r || this.seen.has(id)) return;
    this.seen.add(id);
    if (r.w < 2.6 || r.d < 2.2) return;
    const T = this.since(tile), M = T.multiply(new THREE.Matrix4().compose(r.at, r.q, new THREE.Vector3(1, 1, 1))), q = new THREE.Quaternion().setFromRotationMatrix(M);
    const list = this.rooms.get(r.structure) ?? [], W = r.w / 2, D = r.d / 2, c = (s: string) => new THREE.Color(s).multiplyScalar(1.75); // (no sun gets in past the walls)
    const put = (x: number, y: number, z: number, w: number, h: number, d: number, t: number, tint: string, glow = 0) => {
      list.push(ph.add({ p: new THREE.Vector3(x, y + h / 2, z).applyMatrix4(M), q, size: new THREE.Vector3(w, h, d), tile: t, tint: c(tint), glow, density: 0.6, temp: true, kind: 'fixed', uvOff: new THREE.Vector3(x / 1.8, y / 1.8, z / 1.8) }));
    };
    const pick = <T,>(l: T[], k: number) => l[(id * 7 + k * 3) % l.length], flip = id % 2 ? 1 : -1;
    put(0, 0.01, 0, r.w, 0.07, r.d, TILE.planks, '#c9a37c');
    put(0, 0.08, 0.1, Math.min(2.6, r.w * 0.5), 0.03, Math.min(1.9, r.d * 0.5), TILE.cloth, pick(['#a8433c', '#3c6fa0', '#4f8a56', '#8a5a96'], 1));
    // the bed, against the back wall
    const bx = flip * (W - 0.62), bl = Math.min(2, r.d * 0.6), bz = -D + bl / 2 + 0.06;
    put(bx, 0.08, bz, 1.05, 0.34, bl, TILE.planks, '#a67c52');
    put(bx, 0.42, bz + 0.16, 0.98, 0.16, bl - 0.36, TILE.cloth, pick(['#d8a23a', '#5a8fc0', '#c25a4a', '#6fae7a'], 2));
    put(bx, 0.42, bz - bl / 2 + 0.22, 0.84, 0.2, 0.34, TILE.cloth, '#f4efe2');
    put(bx, 0.08, -D + 0.05, 1.05, 0.95, 0.09, TILE.planks, '#8a6240');
    // a table with a candle on it, and somewhere to sit
    const tx = -flip * 0.35;
    put(tx, 0.78, 0.1, 1.25, 0.08, 0.8, TILE.planks, '#b98a5a');
    for (const [a, b] of [[-0.5, -0.28], [0.5, -0.28], [-0.5, 0.48], [0.5, 0.48]]) put(tx + a, 0.08, b, 0.09, 0.7, 0.09, TILE.beam, '#ffffff');
    put(tx + 0.2, 0.86, 0.05, 0.09, 0.2, 0.09, TILE.plaster, '#fff6dc');
    put(tx + 0.2, 1.06, 0.05, 0.07, 0.11, 0.07, TILE.glow, '#ffb84a', 1);
    put(tx - 0.25, 0.86, 0.2, 0.26, 0.05, 0.26, TILE.plaster, '#e8e2d2');
    for (const s of [-1, 1]) put(tx + s * 0.95, 0.08, 0.15, 0.36, 0.44, 0.36, TILE.crate, '#e0b080');
    // a chest, and shelves with jars
    put(-flip * (W - 0.4), 0.08, D - 0.65, 0.6, 0.5, 0.95, TILE.crate, pick(['#c08a5a', '#9a6a4a', '#b0704a'], 3));
    const sx = -flip * (W - 0.24);
    put(sx, 0.08, -D * 0.42, 0.34, 1.5, 1.2, TILE.planks, '#9c7048');
    for (let i = 0; i < 3; i++) put(sx, 1.58, -D * 0.42 - 0.38 + i * 0.38, 0.2, 0.2 + 0.07 * ((i + id) % 3), 0.2, TILE.plaster, pick(['#5fa8a0', '#c8693a', '#d8c070', '#7a86c0'], i));
    this.rooms.set(r.structure, list);
  }

  // ---------------------------------------------------------------- every frame

  update(dt: number, points: (THREE.Vector3 | null)[], poses: (HandPose | null)[], busy: boolean[], big: number, low: number, inside: (x: number, z: number, pad?: number) => boolean) {
    this.clock += dt;
    const s = this.stage;
    for (let i = 0; i < 2; i++) {
      const g = this.grips[i], tip = points[i], ring = this.rings[i];
      ring.visible = false;
      if (g) {
        if (!tip) continue; // out of sight for a moment: it waits
        g.vel.lerp(this.v.subVectors(tip, g.last).divideScalar(dt), Math.min(1, dt * 22));
        g.last.copy(tip);
        g.at.lerp(tip, 1 - Math.exp(-dt * 30));
        const pose = poses[i];
        if (pose && !g.hand0) g.hand0 = pose.turn.clone().invert().multiply(g.turn);
        if (pose && g.hand0) g.turn.slerp(this.q.copy(pose.turn).multiply(g.hand0), 1 - Math.exp(-dt * 16));
        this.hold(g);
        if (g.vel.length() > 14 * big && (g.tree || g.load!.list.length > 1)) this.bash(this.w.copy(g.mid).applyQuaternion(g.turn).add(g.at), Math.max(1.6, (g.half.x + g.half.y) * 0.4), g.vel, 70);
      } else if (tip && !busy[i]) {
        const f = this.find(i, tip, big);
        if (!f) continue;
        ring.visible = true;
        if (!this.told && !f.tree && (this.hovered += dt) > 0.6) { this.told = true; this.onNote('Pinch to pick it up', 'A roof, a whole house, a tree: put it back or throw it'); }
        ring.position.copy(f.at); ring.rotation.y = f.yaw; ring.scale.set(f.rx, 1.6 * big, f.rz);
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.65 + 0.2 * Math.sin(this.clock * 5);
      }
    }
    // the candle on each table lights its room
    for (const list of this.rooms.values()) for (const p of list) if (p.tile === TILE.glow && !p.gone && p.kind !== 'dynamic') s.fx.glowAt(this.v.copy(p.pos).setY(p.pos.y + 0.7), CANDLE, 1.5 + 0.15 * Math.sin(this.clock * 11 + p.pos.x));
    for (let i = this.glides.length - 1; i >= 0; i--) {
      const o = this.glides[i], k = Math.min(1, (o.t += dt) / 0.2), e = k * k * (3 - 2 * k);
      o.g.at.lerpVectors(o.at0, o.at, e); o.g.turn.slerpQuaternions(o.turn0, o.turn, e);
      this.hold(o.g);
      if (k < 1) continue;
      this.glides.splice(i, 1);
      o.end();
    }
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i], m = f.mesh, over = inside(m.position.x, m.position.z);
      f.vel.y -= 60 * dt;
      m.position.addScaledVector(f.vel, dt);
      m.quaternion.premultiply(this.q.setFromAxisAngle(this.v.copy(f.spin).normalize(), f.spin.length() * dt));
      this.bash(this.w.copy(m.position).addScaledVector(this.v.set(0, 1, 0).applyQuaternion(m.quaternion), f.tree.height * 0.4), 2.2, f.vel, 80);
      const floor = over ? s.terrain.height(m.position.x, m.position.z) : low;
      if (m.position.y > floor) continue;
      m.position.y = floor;
      this.flights.splice(i, 1);
      s.fx.dust(m.position, 3); s.fx.sfx.at(m.position).bump();
      s.world.fall(m, this.v.set(f.spin.x, 0, f.spin.z).normalize());
    }
    this.spill(dt, low, inside);
  }

  private hold(g: Grip) {
    if (g.load) this.stage.physics.carry(g.load, g.at, g.turn);
    else if (g.mesh) { g.mesh.position.copy(g.mid).setY(g.foot).applyQuaternion(g.turn).add(g.at); g.mesh.quaternion.copy(g.turn).multiply(this.q.setFromAxisAngle(UP, g.tree!.rot)); }
  }

  /** Something heavy in the hand, or out of it, meets whoever is in the way. */
  private bash(at: THREE.Vector3, r: number, vel: THREE.Vector3, harm: number) {
    for (const e of [...this.horde.list]) {
      if (!e.alive || e.airborne || e.carried || e.pos.distanceTo(at) > r + e.radius || this.clock - (this.struck.get(e) ?? -9) < 0.6) continue;
      this.struck.set(e, this.clock);
      e.hurl(this.v.copy(vel).multiplyScalar(0.55).clampLength(0, 60).setY(18));
      e.damage(harm, 'impact');
      this.stage.fx.sfx.at(e.pos).boom(1);
      this.stage.onHaptic(0.9, 90);
    }
  }

  /** Past the edge there is nothing to lie on but the table. */
  private spilt = new Map<Piece, number>();
  private spill(dt: number, low: number, inside: (x: number, z: number, pad?: number) => boolean) {
    const ph = this.stage.physics;
    for (const p of ph.loose) {
      if (p.owner || p.kind !== 'dynamic' || this.spilt.has(p) || inside(p.pos.x, p.pos.z, -0.4)) continue;
      ph.drop(p, 6);
      this.spilt.set(p, 0);
    }
    for (const [p, t] of this.spilt) {
      if (p.gone || p.kind !== 'dynamic') { this.spilt.delete(p); continue; }
      this.spilt.set(p, t + dt);
      if (p.pos.y > low + 0.3 && t < 4) continue;
      this.spilt.delete(p);
      if (Math.random() < 0.3) this.stage.fx.dust(p.pos, 0.6);
      ph.remove(p);
    }
  }
}
