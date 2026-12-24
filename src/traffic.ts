import * as THREE from 'three';
import { TILE } from './atlas';
import type { HitKind, Physics, Piece, PieceOwner } from './pieces';
import { shapeBox } from './shapes';
import type { Stage } from './stage';
import type { Signal } from './build';

/**
 * Cars, taxis and buses. They keep to the right, follow each other, stop at a
 * red light and turn where they like. They brake for whoever stands in the road
 * (and say so), hurry when something is coming down the street, and when they
 * are hit they are thrown about like anything else.
 */
const LINES = [-76, -33, 0, 33, 76];
const PAINTS = ['#c23a2e', '#e8e9ea', '#23262b', '#8d949b', '#2f5e9e', '#e9e4d6', '#3f6f58', '#7a2f3a', '#d9dde0', '#4b5058'];
export const TAXI = '#f2b21c', BUS = '#3a7fb5';
type Kind = 'car' | 'bus';
const BLACK = new THREE.Color('#3a3c40'), PANE = new THREE.Color('#31424c'), HEAD = new THREE.Color('#fff0cc'), TAIL = new THREE.Color('#ff2a1a');
const UP = new THREE.Vector3(0, 1, 0);
const half = (line: number) => (line === 0 ? 7 : Math.abs(line) === 33 ? 5.5 : 5);
/** How far right of the middle of the road they drive. */
const lane = (line: number) => (line === 0 ? 2.5 : 2.7);
type Node = [number, number];
const same = (a: Node, b: Node) => a[0] === b[0] && a[1] === b[1];
/** Where you can go from a crossing. (Nothing drives through the park.) */
const roads = ([i, j]: Node): Node[] => ([[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]] as Node[]).filter(([a, b]) => a >= 0 && b >= 0 && a < 5 && b < 5 && !(a === 2 && b === 2));

/** The pieces a car is made of: paint, glass, and all that is black. */
export function carParts(kind: Kind, paint: THREE.ColorRepresentation) {
  return [
    { shape: `${kind}.shell`, tile: TILE.enamel as number, tint: new THREE.Color(paint), ember: HEAD, emberK: 0.9, grain: 2, density: 0.5 },
    { shape: `${kind}.glass`, tile: TILE.ice as number, tint: PANE, grain: 1, density: 0.3 },
    { shape: `${kind}.under`, tile: TILE.hide as number, tint: BLACK, ember: TAIL, emberK: 0.8, grain: 4, density: 0.8 },
  ].map((o) => ({ ...o, box: shapeBox(o.shape) }));
}

class Car implements PieceOwner {
  parts: { piece: Piece; at: THREE.Vector3 }[] = [];
  readonly pos = new THREE.Vector3();
  readonly dir = new THREE.Vector3(0, 0, 1);
  readonly quat = new THREE.Quaternion();
  from: Node = [0, 0]; to: Node = [0, 1]; next: Node = [0, 2];
  a = new THREE.Vector3(); b = new THREE.Vector3(); bend = new THREE.Vector3(); c = new THREE.Vector3();
  /** How far along, of how much, and whether it is on the crossing. */
  s = 0; len = 1; turning = false;
  v = 0; wait = 0; honk = 0; gone = 0; hurry = 0;
  constructor(private traffic: Traffic, readonly kind: Kind) {}
  get long() { return this.kind === 'bus' ? 5.8 : 2.4; }
  hit(_p: Piece, damage: number, kind: HitKind, at: THREE.Vector3, dir?: THREE.Vector3) { if (kind === 'impact' && damage < 10) return; this.traffic.wreck(this, at, dir, damage); }
  cut(_parts: Piece[], at: THREE.Vector3) { this.traffic.wreck(this, at, undefined, 30); }
}

export class Traffic {
  private cars: Car[] = [];
  private on = false;
  private clock = 0;
  private lit = -1;
  private signals: Signal[] = [];
  private beacons: Piece[] = [];
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  constructor(private stage: Stage, private count: number) {}
  private get ph(): Physics { return this.stage.physics; }

  /** A city was built: these are its lights. */
  lay(signals: Signal[], beacons: Piece[]) { this.signals = signals; this.beacons = beacons; this.lit = -1; }

  /** `small`: only round the park, which is all there is of the city on a table. */
  start(small = false) {
    this.stop();
    this.on = true;
    const n = small ? 7 : this.count;
    for (let i = 0; i < n; i++) { const car = new Car(this, i % 7 === 3 && !small ? 'bus' : 'car'); this.small = small; this.cars.push(car); this.place(car, false); }
  }
  private small = false;
  stop() { for (const c of this.cars) this.scrap(c); this.cars.length = 0; this.on = false; }
  private scrap(c: Car) { for (const { piece } of c.parts) if (!piece.gone && piece.owner === c) this.ph.remove(piece); c.parts.length = 0; }

  private ways(n: Node): Node[] { return this.small ? roads(n).filter(([i, j]) => i > 0 && j > 0 && i < 4 && j < 4) : roads(n); }
  /** Puts a car on the road somewhere, out of sight if anybody might be looking. */
  private place(c: Car, hidden: boolean) {
    for (let k = 0; k < 40; k++) {
      const from: Node = [Math.floor(Math.random() * 5), Math.floor(Math.random() * 5)];
      if ((from[0] === 2 && from[1] === 2) || (this.small && (from[0] % 4 === 0 || from[1] % 4 === 0))) continue;
      const list = this.ways(from), to = list[Math.floor(Math.random() * list.length)];
      if (!to) continue;
      c.from = from; c.to = to; c.next = this.choose(from, to); c.turning = false;
      this.route(c);
      c.s = Math.random() * c.len * 0.8; this.along(c);
      if (this.cars.some((o) => o !== c && !o.gone && o.pos.distanceTo(c.pos) < o.long + c.long + 4)) continue;
      const d = c.pos.distanceTo(this.stage.feet);
      if (hidden ? d < 60 : d < 9) continue;
      break;
    }
    c.gone = 0; c.v = 6; c.wait = 0;
    const paint = c.kind === 'bus' ? BUS : Math.random() < 0.32 ? TAXI : PAINTS[Math.floor(Math.random() * PAINTS.length)];
    this.scrap(c);
    for (const o of carParts(c.kind, paint)) {
      const { box, ...look } = o;
      c.parts.push({ at: box.at, piece: this.ph.add({ ...look, p: this.v.copy(box.at).applyQuaternion(c.quat).add(c.pos).clone(), q: c.quat, size: box.size, kind: 'kinematic', owner: c, temp: true }) });
    }
  }
  private choose(from: Node, at: Node): Node {
    const list = this.ways(at).filter(([i, j]) => i !== from[0] || j !== from[1]);
    // straight on, more often than not
    const on = list.find(([i, j]) => i - at[0] === at[0] - from[0] && j - at[1] === at[1] - from[1]);
    return on && Math.random() < 0.5 ? on : list[Math.floor(Math.random() * list.length)] ?? from;
  }
  /** Where the lane from one crossing to the next starts and ends. */
  private leg(a: Node, b: Node, start: THREE.Vector3, end: THREE.Vector3) {
    const dx = Math.sign(b[0] - a[0]), dz = Math.sign(b[1] - a[1]), line = dx ? LINES[a[1]] : LINES[a[0]], off = lane(line), back = (n: Node) => half(dx ? LINES[n[0]] : LINES[n[1]]);
    start.set(LINES[a[0]] + dx * (back(a) + 4.5) - dz * off, 0, LINES[a[1]] + dz * (back(a) + 4.5) + dx * off);
    end.set(LINES[b[0]] - dx * (back(b) + 5.6) - dz * off, 0, LINES[b[1]] - dz * (back(b) + 5.6) + dx * off);
  }
  private route(c: Car) {
    this.leg(c.from, c.to, c.a, c.b);
    this.leg(c.to, c.next, c.c, this.w);
    const d = this.v.subVectors(c.b, c.a).normalize(), on = this.w.subVectors(c.c, c.b), k = on.dot(d);
    c.bend.copy(c.b).addScaledVector(d, Math.abs(on.length() - k) < 0.1 ? k / 2 : k);
    c.len = c.a.distanceTo(c.b);
  }
  private along(c: Car) {
    if (!c.turning) { c.dir.subVectors(c.b, c.a).normalize(); c.pos.copy(c.a).addScaledVector(c.dir, c.s); }
    else {
      const t = Math.min(1, c.s / c.len), u = 1 - t;
      c.pos.set(0, 0, 0).addScaledVector(c.b, u * u).addScaledVector(c.bend, 2 * u * t).addScaledVector(c.c, t * t);
      c.dir.set(0, 0, 0).addScaledVector(c.bend, 2 * u - 2 * t).addScaledVector(c.b, -2 * u).addScaledVector(c.c, 2 * t).normalize();
    }
    c.quat.setFromAxisAngle(UP, Math.atan2(c.dir.x, c.dir.z));
  }

  wreck(c: Car, at: THREE.Vector3, dir: THREE.Vector3 | undefined, damage: number) {
    if (c.gone) return;
    c.gone = 14 + Math.random() * 10;
    const { fx } = this.stage, away = dir ? this.v.copy(dir).setY(0) : this.v.subVectors(c.pos, at).setY(0), k = Math.min(1.6, 0.6 + damage / 60);
    if (away.lengthSq() < 0.01) away.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    away.setLength(7 * k * (c.kind === 'bus' ? 0.6 : 1)).setY(6.5 * k * (c.kind === 'bus' ? 0.6 : 1)).addScaledVector(c.dir, c.v * 0.6);
    c.parts.forEach(({ piece }, i) => { if (piece.gone) return; this.ph.orphan(piece, this.w.copy(away).multiplyScalar(i ? 1.12 : 1).clone()); piece.body?.setAngvel({ x: (Math.random() - 0.5) * 5, y: (Math.random() - 0.5) * 3, z: (Math.random() - 0.5) * 5 }, true); });
    c.parts.length = 0;
    const p = c.pos.clone().setY(c.pos.y + 0.9);
    fx.sparks(p, new THREE.Color('#ffd08a'), 18, 7); fx.dust(p, 1.4);
    fx.debris(p, 14, 6, '#9fc4d4', 0.12, 1);
    const s = fx.sfx.at(p); s.clang(); s.bump();
  }
  /** Something went off here. Whoever is near puts their foot down. */
  bang(at: THREE.Vector3, r: number, loud: boolean) { for (const c of this.cars) if (c.pos.distanceTo(at) < r + (loud ? 24 : 8)) c.hurry = 5; }

  update(dt: number, foes: { root: THREE.Vector3; alive: boolean }[], you: THREE.Vector3 | null) {
    if (!this.on || dt <= 0) return;
    this.clock += dt;
    const t = this.clock % 20, phase = t < 8.4 ? 0 : t < 10 ? 1 : t < 18.4 ? 2 : 3; // north and south go, wait, east and west go, wait
    if (phase !== this.lit) {
      this.lit = phase;
      for (const s of this.signals) { const mine = phase >> 1 === s.axis, on = !mine ? 0 : phase & 1 ? 1 : 2; s.lamps.forEach((p, i) => this.ph.tint(p, LAMPS[i][i === on ? 1 : 0])); }
    }
    const blink = this.clock % 1.6 < 0.8;
    for (const b of this.beacons) this.ph.tint(b, LAMPS[0][blink ? 1 : 0]);
    for (const c of this.cars) {
      if (c.gone) { if ((c.gone -= dt) <= 0) { c.gone = 0; this.place(c, true); } continue; }
      // the city was put back the way it was, and swept the cars off with the rubble
      if (c.parts.some(({ piece }) => piece.gone || piece.owner !== c)) { this.place(c, false); continue; }
      c.honk -= dt; c.hurry -= dt;
      for (const f of foes) if (f.alive && f.root.distanceTo(c.pos) < 26) c.hurry = 2;
      let want = (c.hurry > 0 ? 17 : 9.5) * (c.kind === 'bus' ? 0.8 : 1);
      const d = c.dir, stopAt = (room: number) => { want = Math.min(want, Math.sqrt(Math.max(0, room) * 9)); };
      const axis = Math.abs(d.z) > 0.7 ? 0 : 1, left = c.len - c.s - c.long;
      if (!c.turning && c.hurry <= 0 && this.lit !== axis * 2 && left > -1.5) stopAt(left);
      if (c.turning && c.hurry <= 0 && c.bend.distanceTo(this.w.addVectors(c.b, c.c).multiplyScalar(0.5)) > 1) want = Math.min(want, 5.5);
      // whoever is in front, on this road, on the crossing, or just past it
      if (!c.turning || c.wait < 5) for (const o of this.cars) {
        if (o === c || o.gone) continue;
        const mine = same(o.from, c.from) && same(o.to, c.to), past = !o.turning && same(o.from, c.to) && same(o.to, c.next);
        if (mine && o.turning === c.turning && (!c.turning || same(o.next, c.next))) { if (o.s > c.s) stopAt(o.s - c.s - c.long - o.long - 1.8); }
        else if (past) {
          const room = c.len - c.s + (c.turning ? 0 : c.b.distanceTo(c.c)) + o.s - c.long - o.long - 1.8;
          stopAt(room);
          // no stopping on the crossing: wait at the line until there is room beyond it
          if (!c.turning && left > -1.5 && o.v < 2 && o.s < o.long + 2 * c.long + 3) stopAt(left);
        } else if (o.turning && same(o.to, c.to) && (c.turning || left < 4)) {
          const x = o.pos.x - c.pos.x, z = o.pos.z - c.pos.z, ahead = x * d.x + z * d.z;
          if (ahead > 0.5 && ahead < 16 && Math.abs(x * d.z - z * d.x) < 2.2 && o.dir.dot(d) > -0.6) stopAt(ahead - c.long - 3);
        }
      }
      if (you && you.y - c.pos.y < 3) {
        const x = you.x - c.pos.x, z = you.z - c.pos.z, ahead = x * d.x + z * d.z;
        if (ahead > 0 && ahead < 20 && Math.abs(x * d.z - z * d.x) < 1.7) { stopAt(ahead - c.long - 1.6); if (ahead < c.long + 7 && c.honk <= 0) { c.honk = 2.5 + Math.random() * 3; this.stage.fx.sfx.at(c.pos).honk(c.kind === 'bus' ? 0.7 : 0.9 + Math.random() * 0.3); } }
      }
      c.v += THREE.MathUtils.clamp(want - c.v, -16 * dt, 4.5 * dt);
      c.wait = c.v < 0.3 || (c.turning && c.wait > 5 && c.wait < 8) ? c.wait + dt : 0;
      c.s += c.v * dt;
      if (c.s >= c.len) {
        c.s -= c.len; c.turning = !c.turning;
        if (c.turning) c.len = (c.b.distanceTo(c.bend) + c.bend.distanceTo(c.c) + c.b.distanceTo(c.c)) / 2;
        else { const n = this.choose(c.to, c.next); c.from = c.to; c.to = c.next; c.next = n; this.route(c); }
      }
      this.along(c);
      c.pos.y = this.stage.ground(c.pos.x, c.pos.z);
      for (const { piece, at } of c.parts) this.ph.moveKinematic(piece, this.v.copy(at).applyQuaternion(c.quat).add(c.pos), c.quat);
    }
  }
}
const LAMPS = [['#3a0d08', '#ff4030'], ['#3a2c08', '#ffc030'], ['#0a2c12', '#38ff70']].map((l) => l.map((c) => new THREE.Color(c)));
