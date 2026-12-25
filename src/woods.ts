import * as THREE from 'three';
import type { Stage } from './stage';
import type { Tree } from './world';
import { FIXED, kitOf, own } from './kit';

/**
 * The wild trees of the valley where a town grows. They stand in the same
 * places every time, make way for whatever is built there, and grow back after
 * a woodcutter has had them: a sapling first, and a tree in a few minutes.
 */
export interface Wild {
  x: number; z: number; turn: number; dice: number;
  tree: Tree | null;
  /** 0 to 1 is a tree on its way up; less is a stump that rests first. */
  grown: number;
  /** Somebody is on their way to it. */
  taken: boolean;
  /** Something was built here. */
  under: boolean;
}
const REACH = 47, GROW = 210, REST = 0.1, APART = 3.1, MOST = 84;
const noise = (n: number) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

export class Woods {
  list: Wild[] = [];
  /** A tree came down, or stands where none did: the shadows want to know. */
  onChange: () => void = () => {};
  private full = new Map<Wild, { scale: number; height: number }>();
  private t = 0;
  constructor(private stage: Stage) {}

  /** The valley is laid out: every tree is where it always is. */
  sow() {
    this.clear();
    const { terrain } = this.stage;
    for (let i = 0; i < 900 && this.list.length < MOST; i++) {
      // a few near the square, for the first woodcutter, and more further out, in clumps
      const near = this.list.length < 9, r = near ? 10.5 + noise(i * 3) * 3.6 : 10.5 + Math.sqrt(noise(i * 3)) * (REACH - 10.5), a = noise(i * 3 + 1) * 6.283, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (!near && Math.sin(x * 0.21 + 2) * Math.cos(z * 0.19 - 1) + (r / REACH) * 0.5 < noise(i * 3 + 2) * 0.9) continue;
      if ((Math.abs(x) < 3 && z > 0) || !terrain.plantable(x, z, 1.6) || FIXED.some((f) => Math.hypot(f.x - x, f.z - z) < f.r + 2) || this.list.some((w) => Math.hypot(w.x - x, w.z - z) < APART)) continue;
      this.list.push({ x, z, turn: a * 7, dice: 11 + i * 17, tree: null, grown: 1, taken: false, under: false });
    }
    for (const w of this.list) if (!this.built(w)) this.raise(w); else w.under = true;
  }
  /** The trees belong to the land, which may have been laid out again since. */
  clear() { for (const w of this.list) if (w.tree) { this.stage.physics.removeTree(w.tree); this.stage.world.uproot(w.tree); } this.list = []; this.full.clear(); }

  private raise(w: Wild) {
    w.tree = this.stage.world.plant(w.x, w.z, w.turn, w.dice);
    this.full.set(w, { scale: w.tree.scale, height: w.tree.height });
    this.size(w);
    if (w.grown >= 1) this.stage.physics.addTree(w.tree);
  }
  private size(w: Wild) {
    const t = w.tree!, f = this.full.get(w)!, k = 0.14 + 0.86 * Math.max(0, w.grown);
    t.alive = w.grown > 0; t.scale = f.scale * k; t.height = f.height * k;
    this.stage.world.replant();
  }
  private built(w: Wild) {
    return own.plan.some((i) => {
      if (i.k === 'tree') return Math.hypot(i.x - w.x, i.z - w.z) < 2;
      const k = kitOf(i.k), c = Math.cos(i.a), s = Math.sin(i.a), dx = w.x - i.x, dz = w.z - i.z;
      return Math.abs(dx * c - dz * s) < k.w + 1.2 && Math.abs(dx * s + dz * c) < k.d + 1.2;
    });
  }
  /** Something was built or taken away. */
  survey() {
    for (const w of this.list) {
      const on = this.built(w);
      if (on === w.under) continue;
      w.under = on; w.taken = false;
      if (on) { if (w.tree && w.grown > 0) this.drop(w, Math.random() * 6.283); } else w.grown = -REST;
    }
  }

  /** The nearest one that is worth an axe. `ok`: the ones that can be reached. */
  nearest(x: number, z: number, ok: (x: number, z: number) => boolean) {
    let best: Wild | null = null, bd = Infinity;
    for (const w of this.list) { if (w.under || w.taken || w.grown < 1 || !w.tree?.alive || !ok(w.x, w.z)) continue; const d = Math.hypot(w.x - x, w.z - z); if (d < bd) { bd = d; best = w; } }
    return best;
  }
  /** Is there a trunk to walk round here? */
  trunk(x: number, z: number) { return this.list.some((w) => w.grown > 0.35 && !w.under && Math.abs(w.x - x) < 0.8 && Math.abs(w.z - z) < 0.8 && Math.hypot(w.x - x, w.z - z) < 0.75); }

  /** It comes down, away from whoever stands at `yaw` from it. */
  drop(w: Wild, yaw: number) {
    const t = w.tree;
    w.taken = false; w.grown = -REST;
    if (!t?.alive) return;
    const { world, physics, fx } = this.stage, mesh = world.pluck(t);
    physics.removeTree(t);
    world.fall(mesh, new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)));
    fx.sfx.at(mesh.position).crack();
    this.onChange();
  }

  update(dt: number) {
    if ((this.t += dt) < 0.5) return;
    const step = this.t; this.t = 0;
    for (const w of this.list) {
      if (w.under || w.grown >= 1) continue;
      // (it was thrown down by something else: it grows back all the same)
      const was = w.grown;
      w.grown = Math.min(1, w.grown + step / GROW);
      if (w.grown <= 0) continue;
      if (!w.tree) this.raise(w); else this.size(w);
      if (was < 1 && w.grown >= 1) { this.stage.physics.addTree(w.tree!); this.onChange(); }
    }
    // trees that a spell or a golem brought down
    for (const w of this.list) if (w.grown >= 1 && !w.under && w.tree && !w.tree.alive) { w.grown = -REST; w.taken = false; }
  }
}
