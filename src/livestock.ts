import * as THREE from 'three';
import type { Stage } from './stage';
import { TILE } from './atlas';
import type { Look } from './cast';
import { Herd, type Coat, type Limbs } from './herd';
import { PENS, type Item, type KitId } from './kit';
import type { Site } from './stead';

/**
 * The cows, sheep and hens of a town that grows. They live inside the fence of
 * their own yard, graze, look up when somebody goes by, and stand still while
 * they are milked or shorn. The bigger the yard has been made, the more of
 * them there are.
 */
type Kind = 'cow' | 'sheep' | 'hen';
const LIVES: Partial<Record<KitId, Kind>> = { dairy: 'cow', fold: 'sheep', hens: 'hen' };
const MOST: Record<Kind, number> = { cow: 20, sheep: 24, hen: 40 }, HOW_MANY: Record<Kind, number[]> = { cow: [0, 3, 4, 5], sheep: [0, 4, 5, 6], hen: [0, 6, 8, 10] };
/** Half the room one of them needs, how fast it walks, and how far one stride takes it. */
const SPACE: Record<Kind, number> = { cow: 0.95, sheep: 0.65, hen: 0.2 }, PACE: Record<Kind, number> = { cow: 0.55, sheep: 0.6, hen: 0.55 }, STRIDE: Record<Kind, number> = { cow: 1.15, sheep: 0.75, hen: 0.2 };
const FUR: Look = { tile: TILE.glow, tint: '#ffffff', grain: 3, bright: 0.9 }, WOOL: Look = { tile: TILE.linen, tint: '#ffffff', grain: 4, bright: 1.1 }, DOWN: Look = { tile: TILE.glow, tint: '#ffffff', grain: 3, bright: 0.95 }, HORN: Look = { tile: TILE.bone, tint: '#e0d0ac', grain: 3, bright: 1.2 }, WET: Look = { tile: TILE.metal, tint: '#0c0807', grain: 4 }, RED: Look = { tile: TILE.skin, tint: '#d8342a', grain: 3 };
const LIMBS: Record<Kind, Limbs> = {
  cow: { body: [{ shape: 'cow.body', look: FUR }], head: [{ shape: 'cow.head', look: FUR }, { shape: 'cow.eyes', look: WET }, { shape: 'cow.ears', look: FUR }, { shape: 'cow.horns', look: HORN }], foreL: [{ shape: 'cow.fore', look: FUR }], foreR: [{ shape: '~cow.fore', look: FUR }], hindL: [{ shape: 'cow.hind', look: FUR }], hindR: [{ shape: '~cow.hind', look: FUR }], tail: [{ shape: 'cow.tail', look: FUR }] },
  sheep: { body: [{ shape: 'sheep.body', look: WOOL }], head: [{ shape: 'sheep.head', look: FUR }, { shape: 'sheep.cap', look: WOOL }, { shape: 'sheep.eyes', look: WET }, { shape: 'sheep.ears', look: FUR }], foreL: [{ shape: 'sheep.leg', look: FUR }], foreR: [{ shape: '~sheep.leg', look: FUR }], hindL: [{ shape: 'sheep.leg', look: FUR }], hindR: [{ shape: '~sheep.leg', look: FUR }] },
  hen: { body: [{ shape: 'hen.body', look: DOWN }], head: [{ shape: 'hen.head', look: DOWN }, { shape: 'hen.comb', look: RED }, { shape: 'hen.beak', look: HORN }, { shape: 'hen.eyes', look: WET }], legL: [{ shape: 'hen.leg', look: HORN }], legR: [{ shape: '~hen.leg', look: HORN }] },
};
/** Where each limb hangs, from the ground up. */
const JOINT: Record<Kind, Record<string, [number, number, number]>> = {
  cow: { body: [0, 0.98, 0], head: [0, 1.18, 0.72], foreL: [0.17, 0.72, 0.42], foreR: [-0.17, 0.72, 0.42], hindL: [0.17, 0.75, -0.62], hindR: [-0.17, 0.75, -0.62], tail: [0, 1.22, -0.92] },
  sheep: { body: [0, 0.58, 0], head: [0, 0.72, 0.48], foreL: [0.13, 0.4, 0.28], foreR: [-0.13, 0.4, 0.28], hindL: [0.13, 0.4, -0.3], hindR: [-0.13, 0.4, -0.3] },
  hen: { body: [0, 0.23, 0], head: [0, 0.3, 0.1], legL: [0.035, 0.145, 0.01], legR: [-0.035, 0.145, 0.01] },
};
const c1 = new THREE.Color(), over = (c: THREE.Color, hex: string, k: number) => { if (k > 0) c.lerp(c1.set(hex), Math.min(1, k)); };
const patch = (x: number, y: number, z: number) => Math.sin(z * 4.1 + 1.3 + Math.sin(y * 3.7) * 1.2) * Math.cos(x * 4.6 + y * 5.2 - 0.7) + Math.sin(z * 7.3 - y * 4) * 0.35;
const COATS: Record<Kind, Coat> = {
  cow: (s, x, y, z, c) => {
    if (s === 'cow.eyes' || s === 'cow.horns') return;
    c.set('#f4ece0');
    const brown = '#7a4326';
    if (s === 'cow.body') { over(c, brown, (patch(x, y, z) - 0.02) * 9); over(c, '#e8b8a4', (-0.32 - y) * 14 * (z < -0.15 ? 1 : 0)); }
    else if (s === 'cow.head') { over(c, brown, 1 - Math.max(0, 1 - Math.abs(x) * 26) * (z > 0.2 && y > 0.12 ? 1 : 0)); over(c, '#e6b4a0', (z - 0.66) * 16); }
    else if (s.includes('ears')) c.set('#8a5232');
    else if (s.includes('tail')) over(c, brown, (y + 0.62) * 8);
    else { over(c, brown, (y + 0.2) * 6); over(c, '#3a2c24', (-0.655 - y) * 30); }
  },
  sheep: (s, _x, y, z, c) => {
    if (s === 'sheep.eyes') return;
    if (s === 'sheep.body' || s === 'sheep.cap') { c.set('#fbf4e6'); if (s === 'sheep.body') over(c, '#cbbda0', (-0.12 - y) * 2.4); return; }
    c.set('#4a4038'); if (s === 'sheep.head') over(c, '#2c2622', (z - 0.27) * 12); if (s.includes('leg')) over(c, '#efe6d6', (y + 0.1) * 9);
  },
  hen: (s, x, y, z, c) => {
    if (s === 'hen.beak' || s === 'hen.eyes' || s === 'hen.comb' || s.includes('leg')) return;
    c.set('#fff8ec');
    if (s === 'hen.body') { over(c, '#c8803c', (Math.abs(x) - 0.055) * 14 + Math.sin(z * 60 + y * 30) * 0.12); over(c, '#3c2a20', (-0.12 - z) * 14); } else over(c, '#e8b070', (0.02 - y) * 10);
  },
};
const TINTS: Record<Kind, string[]> = { cow: ['#ffffff', '#fff0dc', '#e8d8cc'], sheep: ['#ffffff', '#f4ece0', '#fff8ec', '#8a7a6c'], hen: ['#ffffff', '#e8a868', '#c87a4a', '#fff0d0', '#8a7468'] };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), some = (a: number, b: number) => a + Math.random() * (b - a);

interface Beast { kind: Kind; i: number; /** Its place among those that are drawn. */ row: number; pen: Item | null; x: number; z: number; yaw: number; gx: number; gz: number; mood: 'graze' | 'walk' | 'look'; t: number; low: number; look: number; phase: number; speed: number; size: number; held: number }

export class Livestock {
  private herds: Record<Kind, Herd> | null = null;
  private beasts: Beast[] = [];
  private clock = 0;
  private root = new THREE.Matrix4(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private v = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);
  constructor(private stage: Stage, private atlas: THREE.DataArrayTexture) {}

  /** Which yards stand now, and how big they are. Whoever lives in one that is still there stays where it is. */
  survey(sites: Site[]) {
    const want: { pen: Item; kind: Kind; n: number }[] = [];
    for (const s of sites) { const kind = LIVES[s.kit as KitId]; if (kind && s.level > 0 && !s.down) want.push({ pen: s.key as Item, kind, n: HOW_MANY[kind][s.level] }); }
    if (!want.length && !this.herds) return;
    if (!this.herds) {
      this.herds = {} as Record<Kind, Herd>;
      for (const kind of Object.keys(MOST) as Kind[]) {
        const h = this.herds[kind] = new Herd(this.stage.scene, this.atlas, LIMBS[kind], COATS[kind], MOST[kind]);
        for (let i = 0; i < MOST[kind]; i++) {
          this.beasts.push({ kind, i, row: -1, pen: null, x: 0, z: 0, yaw: Math.random() * 6.28, gx: 0, gz: 0, mood: 'graze', t: Math.random() * 5, low: 0, look: 0, phase: 0, speed: 0, size: some(0.92, 1.06), held: 0 });
          
        }
      }
    }
    for (const b of this.beasts) if (b.pen && !want.some((w) => w.pen === b.pen)) b.pen = null;
    for (const w of want) {
      const here = this.beasts.filter((b) => b.pen === w.pen);
      while (here.length > w.n) here.pop()!.pen = null;
      for (const b of this.beasts) { if (here.length >= w.n) break; if (b.kind === w.kind && !b.pen) { b.pen = w.pen; here.push(b); const p = this.free(b); b.x = b.gx = p.x; b.z = b.gz = p.z; b.held = 0; } }
    }
  }
  clear() { for (const b of this.beasts) { b.pen = null; b.row = -1; } if (this.herds) for (const h of Object.values(this.herds)) h.mesh.visible = false; }

  /** Somewhere in its yard with nobody on it. */
  private free(b: Beast) {
    const P = PENS[b.pen!.k]!, r = SPACE[b.kind];
    let best = { x: 0, z: 1 }, bd = -1;
    for (let k = 0; k < 9; k++) {
      const x = some(-P.x + r * 0.6, P.x - r * 0.6), z = some(P.z0 + r * 0.6, P.z1 - r * 0.6), d = this.beasts.reduce((m, o) => (o !== b && o.pen === b.pen ? Math.min(m, Math.hypot(o.x - x, o.z - z), Math.hypot(o.gx - x, o.gz - z)) : m), 9);
      if (d > bd) { bd = d; best = { x, z }; }
      if (d > r * 2.4) break;
    }
    return best;
  }
  /** One of them stands still for so long: where somebody sits down beside it, and what they look at. In the yard's own measure. */
  hold(pen: Item, secs: number): { at: [number, number]; to: [number, number] } | null {
    const l = this.beasts.filter((b) => b.pen === pen && b.held <= 0);
    if (!l.length) return null;
    const b = l[Math.floor(Math.random() * l.length)], P = PENS[pen.k]!, off = b.kind === 'cow' ? 0.85 : 0.68, back = b.kind === 'cow' ? -0.3 : 0;
    b.held = secs; b.mood = 'look'; b.gx = b.x; b.gz = b.z;
    // on whichever side of it there is more room
    const c = Math.cos(b.yaw), s = Math.sin(b.yaw), side = [1, -1].map((e) => [b.x + e * off * c + back * s, b.z - e * off * s + back * c] as [number, number]).sort((p, q) => Math.max(Math.abs(p[0]) - P.x, p[1] - P.z1, P.z0 - p[1]) - Math.max(Math.abs(q[0]) - P.x, q[1] - P.z1, P.z0 - q[1]))[0];
    return { at: side, to: [b.x + back * s, b.z + back * c] };
  }

  update(dt: number) {
    if (!this.herds) return;
    this.clock += dt;
    for (const kind of Object.keys(MOST) as Kind[]) {
      const H = this.herds[kind], J = JOINT[kind], L = H.limbs, { feet, head } = this.stage;
      let n = 0, near = 1e9, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const b of this.beasts) {
        if (b.kind !== kind) continue;
        if (!b.pen) { b.row = -1; continue; }
        // (whoever is there comes first in the list, so that nobody else has to be drawn)
        if (b.row !== n) { b.row = n; H.tint(n, TINTS[kind][b.i % TINTS[kind].length]); }
        n++;
        const i = b.pen, c = Math.cos(i.a), s = Math.sin(i.a);
        this.think(b, dt, (feet.x - i.x) * c - (feet.z - i.z) * s, (feet.x - i.x) * s + (feet.z - i.z) * c);
        const x = i.x + b.x * c + b.z * s, z = i.z - b.x * s + b.z * c, y = this.stage.ground(x, z) + (kind === 'hen' ? 0.06 : 0);
        near = Math.min(near, Math.hypot(x - head.x, y - head.y, z - head.z));
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
        const go = Math.min(1, b.speed / (PACE[kind] * 0.6)), step = Math.sin(b.phase * 6.283), bob = kind === 'hen' ? 0 : Math.abs(step) * 0.015 * go;
        this.root.compose(this.v.set(x, y, z), this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, b.yaw + i.a), this.one.setScalar(b.size));
        const peck = kind === 'hen' ? Math.max(0, Math.sin(this.clock * 7 + b.i * 1.9)) * 0.5 : Math.sin(this.clock * 3.1 + b.i) * 0.05;
        const put = (limb: string, pitch: number, turn = 0, roll = 0) => { const [jx, jy, jz] = J[limb]; H.put(b.row, L.indexOf(limb), this.m.compose(this.v.set(jx, jy + bob, jz), this.q.setFromEuler(this.e.set(pitch, turn, roll, 'YXZ')), this.one.setScalar(1)).premultiply(this.root)); };
        if (kind === 'hen') {
          put('body', b.low * (0.5 + peck * 0.4));
          put('head', b.low * (1.1 + peck) + step * go * 0.14, b.look); put('legL', step * go * 0.6); put('legR', -step * go * 0.6);
        } else {
          put('body', b.low * 0.03, 0, step * go * 0.02);
          put('head', (kind === 'cow' ? 1.05 : 0.95) * b.low + peck * b.low + Math.sin(this.clock * 0.8 + b.i) * 0.03, b.look * (1 - b.low * 0.6));
          put('foreL', step * go * 0.42); put('foreR', -step * go * 0.42); put('hindL', -step * go * 0.42); put('hindR', step * go * 0.42);
          if (kind === 'cow') put('tail', 0.05, 0, Math.sin(this.clock * 1.7 + b.i * 2) * 0.22 * (Math.sin(this.clock * 0.31 + b.i) > 0 ? 1 : 0.2));
        }
      }
      H.mesh.visible = n > 0; H.thin(n, near > (kind === 'hen' ? 5 : 10));
      if (n) H.done(this.v.set((x0 + x1) / 2, this.stage.ground((x0 + x1) / 2, (z0 + z1) / 2) + 0.6, (z0 + z1) / 2), Math.hypot(x1 - x0, z1 - z0) / 2 + 2);
    }
  }
  /** (fx, fz): the player's feet, as the yard sees them. */
  private think(b: Beast, dt: number, fx: number, fz: number) {
    const near = Math.hypot(fx - b.x, fz - b.z);
    b.t -= dt; b.held -= dt;
    if (b.kind === 'hen' && near < 1.3 && b.held <= 0 && b.mood !== 'walk') { b.mood = 'walk'; const p = this.free(b); b.gx = p.x; b.gz = p.z; b.t = 4; }
    let go = 0;
    if (b.held > 0) b.t = some(1, 4);
    else if (b.mood === 'walk') {
      const dx = b.gx - b.x, dz = b.gz - b.z, d = Math.hypot(dx, dz), want = Math.atan2(dx, dz), off = wrap(want - b.yaw), blocked = this.beasts.some((o) => o !== b && o.pen === b.pen && Math.hypot(o.x - b.x, o.z - b.z) < SPACE[b.kind] * 1.5 && Math.cos(Math.atan2(o.x - b.x, o.z - b.z) - b.yaw) > 0.4);
      b.yaw += THREE.MathUtils.clamp(off, -dt * 1.8, dt * 1.8);
      go = PACE[b.kind] * (b.kind === 'hen' && near < 1.6 ? 2.6 : 1) * Math.max(0, Math.cos(off)) * (blocked ? 0 : 1);
      if (d < 0.15 || b.t < 0) { b.mood = 'graze'; b.t = some(5, 16); }
    } else if (b.t < 0) {
      if (Math.random() < 0.35) { b.mood = 'look'; b.t = some(2, 5); }
      else if (b.mood === 'look' || Math.random() < 0.5) { b.mood = 'walk'; const p = this.free(b); b.gx = p.x; b.gz = p.z; b.t = some(5, 12); }
      else b.t = some(4, 12);
    }
    b.speed += (go - b.speed) * Math.min(1, dt * 5);
    b.x += Math.sin(b.yaw) * b.speed * dt; b.z += Math.cos(b.yaw) * b.speed * dt; b.phase = (b.phase + (b.speed * dt) / STRIDE[b.kind]) % 1;
    b.low += ((b.mood === 'graze' ? 1 : 0) - b.low) * Math.min(1, dt * 2.2);
    const at = near < 5 && b.mood === 'look' ? THREE.MathUtils.clamp(wrap(Math.atan2(fx - b.x, fz - b.z) - b.yaw), -0.9, 0.9) : Math.sin(this.clock * 0.4 + b.i * 2.3) * 0.4;
    b.look += (at - b.look) * Math.min(1, dt * 3);
  }
}
