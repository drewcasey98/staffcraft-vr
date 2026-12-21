import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { WorldTreeSpot, Keepout } from './world';

export { RAPIER };

/** One breakable piece: a stone brick, a roof beam or a roof slab. */
export interface Stone {
  body: RAPIER.RigidBody;
  index: number; // instance index in the shared InstancedMesh
  size: THREE.Vector3; // full extents
  home: { p: THREE.Vector3; q: THREE.Quaternion };
}

/** Layout of one cottage in the meadow. */
interface CottageSpec { x: number; z: number; yaw: number; width: number; depth: number; rows: number; roof: string }

export const COTTAGES: CottageSpec[] = [
  { x: 0, z: -9, yaw: 0, width: 4.2, depth: 3.0, rows: 8, roof: '#9b4a32' },
  { x: -8, z: -4, yaw: Math.PI / 3.2, width: 3.6, depth: 2.7, rows: 7, roof: '#7a5a3a' },
  { x: 8, z: -5, yaw: -Math.PI / 3.5, width: 3.6, depth: 3.0, rows: 7, roof: '#8f3d2e' },
];

export function cottageKeepouts(): Keepout[] {
  return COTTAGES.map((c) => ({ x: c.x, z: c.z, radius: Math.hypot(c.width, c.depth) / 2 + 0.4 }));
}

const BRICK_L = 0.6;
const BRICK_H = 0.3;
const BRICK_T = 0.3;
const MAX_STONES = 1200;
const LINTEL_BEARING = 0.3; // how far a lintel rests on the wall each side of an opening

export class Physics {
  world!: RAPIER.World;
  stones: Stone[] = [];
  byCollider = new Map<number, Stone>();
  mesh!: THREE.InstancedMesh;
  private tmpM = new THREE.Matrix4();
  private tmpP = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private tmpS = new THREE.Vector3();

  async init(scene: THREE.Scene, trees: WorldTreeSpot[]) {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

    // Flat ground under the whole playable meadow
    const ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(90, 0.5, 90).setFriction(0.9), ground);

    for (const t of trees) {
      const b = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(t.x, t.height * 0.3, t.z));
      this.world.createCollider(RAPIER.ColliderDesc.cylinder(t.height * 0.3, t.trunkRadius + 0.05), b);
    }

    const geo = new THREE.BoxGeometry(1, 1, 1);
    // Slightly chamfered look by darkening box edges through vertex colours isn't worth it; flat shading reads as stone.
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_STONES);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    for (const spec of COTTAGES) this.buildCottage(spec);
    this.mesh.instanceColor!.needsUpdate = true;
    this.settle();
    this.syncAll();
  }

  /** Adds one dynamic box. `local` is in cottage space; `frame` places the cottage in the world. */
  private addBox(frame: THREE.Matrix4, frameQ: THREE.Quaternion, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: THREE.Color, density = 2.2) {
    if (this.stones.length >= MAX_STONES) return;
    const p = new THREE.Vector3(cx, cy, cz).applyMatrix4(frame);
    const q = frameQ.clone();
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setRotation(q)
        .setSleeping(true) // start at rest so 500 stacked stones cost nothing until disturbed
        .setLinearDamping(0.05)
        .setAngularDamping(0.2),
    );
    // shrink colliders a hair so neighbouring stones don't start interpenetrating
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(sx / 2 - 0.004, sy / 2, sz / 2 - 0.004).setDensity(density).setFriction(0.8).setRestitution(0.05),
      body,
    );
    const index = this.stones.length;
    const stone: Stone = { body, index, size: new THREE.Vector3(sx, sy, sz), home: { p, q } };
    this.stones.push(stone);
    this.byCollider.set(collider.handle, stone);
    this.mesh.count = this.stones.length;
    this.mesh.setColorAt(index, color);
  }

  private buildCottage(spec: CottageSpec) {
    const frameQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spec.yaw);
    const frame = new THREE.Matrix4().compose(new THREE.Vector3(spec.x, 0, spec.z), frameQ, new THREE.Vector3(1, 1, 1));
    const W = spec.width;
    const D = spec.depth;
    const stoneColor = (rowSeed: number) =>
      new THREE.Color().setHSL(0.08 + Math.random() * 0.05, 0.1 + Math.random() * 0.12, 0.42 + Math.random() * 0.2 - rowSeed * 0.008);

    // Openings, in wall-local "along" coordinates: [from, to, rowFrom, rowTo]
    const door: [number, number, number, number] = [-0.45, 0.45, 0, 4];
    const window: [number, number, number, number] = [-0.35, 0.35, 3, 4];

    /** Lay one course of bricks along a wall, cutting around openings. */
    const course = (
      along: 'x' | 'z', fixed: number, from: number, to: number, row: number, offset: number,
      openings: [number, number, number, number][],
    ) => {
      const y = BRICK_H / 2 + row * BRICK_H;
      for (const o of openings) {
        if (row !== o[3] + 1) continue;
        const len = o[1] - o[0] + LINTEL_BEARING * 2;
        const mid = (o[0] + o[1]) / 2;
        const col = new THREE.Color().setHSL(0.08, 0.45, 0.3 + Math.random() * 0.05);
        if (along === 'x') this.addBox(frame, frameQ, mid, y, fixed, len, BRICK_H, BRICK_T, col, 0.9);
        else this.addBox(frame, frameQ, fixed, y, mid, BRICK_T, BRICK_H, len, col, 0.9);
      }
      const cuts: [number, number][] = [];
      for (let a = from - offset; a < to; a += BRICK_L) {
        const s = Math.max(a, from);
        const e = Math.min(a + BRICK_L, to);
        if (e - s > 0.01) cuts.push([s, e]);
      }
      for (let [s, e] of cuts) {
        // subtract openings that apply to this row
        const pieces: [number, number][] = [[s, e]];
        for (const o of openings) {
          // the opening itself, and above it the span taken by a wooden lintel
          const isLintel = row === o[3] + 1;
          if (!isLintel && (row < o[2] || row > o[3])) continue;
          const c0 = isLintel ? o[0] - LINTEL_BEARING : o[0];
          const c1 = isLintel ? o[1] + LINTEL_BEARING : o[1];
          for (let i = pieces.length - 1; i >= 0; i--) {
            const [ps, pe] = pieces[i];
            if (pe <= c0 || ps >= c1) continue;
            pieces.splice(i, 1);
            if (ps < c0) pieces.push([ps, c0]);
            if (pe > c1) pieces.push([c1, pe]);
          }
        }
        for ([s, e] of pieces) {
          const len = e - s;
          if (len < 0.12) continue;
          const mid = (s + e) / 2;
          const col = stoneColor(row);
          if (along === 'x') this.addBox(frame, frameQ, mid, y, fixed, len, BRICK_H, BRICK_T, col);
          else this.addBox(frame, frameQ, fixed, y, mid, BRICK_T, BRICK_H, len, col);
        }
      }
    };

    for (let row = 0; row < spec.rows; row++) {
      const off = row % 2 ? BRICK_L / 2 : 0; // running bond
      const frontOwnsCorners = row % 2 === 0;  // corners interlock row by row
      const halfW = W / 2;
      const halfD = D / 2;
      const fx0 = frontOwnsCorners ? -halfW - BRICK_T / 2 : -halfW + BRICK_T / 2;
      const fx1 = -fx0;
      const sz0 = frontOwnsCorners ? -halfD + BRICK_T / 2 : -halfD - BRICK_T / 2;
      const sz1 = -sz0;
      course('x', halfD, fx0, fx1, row, off, [door]); // front wall, facing +z
      course('x', -halfD, fx0, fx1, row, off, []); // back wall
      course('z', -halfW, sz0, sz1, row, off, [window]);
      course('z', halfW, sz0, sz1, row, off, [window]);
    }

    // Roof: a deck of beams resting on front and back walls, then a stepped gable of slabs.
    const topY = spec.rows * BRICK_H;
    const beamColor = () => new THREE.Color().setHSL(0.08, 0.45, 0.32 + Math.random() * 0.06);
    const beamW = 0.42;
    const deckLen = D + BRICK_T + 0.3;
    const nBeams = Math.ceil((W + BRICK_T) / beamW);
    const deckStart = -(nBeams * beamW) / 2;
    for (let i = 0; i < nBeams; i++) {
      this.addBox(frame, frameQ, deckStart + beamW * (i + 0.5), topY + 0.08, 0, beamW - 0.01, 0.16, deckLen, beamColor(), 0.35);
    }
    const roofCol = new THREE.Color(spec.roof);
    const slabH = 0.22;
    const step = 0.36;
    const roofW = nBeams * beamW + 0.2;
    let depth = deckLen - 0.1;
    for (let layer = 0; depth > 0.3; layer++) {
      const y = topY + 0.16 + slabH / 2 + layer * slabH;
      const pieces = 3;
      for (let i = 0; i < pieces; i++) {
        const len = roofW / pieces;
        const col = roofCol.clone().offsetHSL(0, 0, (Math.random() - 0.5) * 0.06 + layer * 0.015);
        this.addBox(frame, frameQ, -roofW / 2 + len * (i + 0.5), y, 0, len - 0.01, slabH, depth, col, 0.3);
      }
      depth -= step * 2;
    }
  }

  /**
   * Stacked stones compress a few centimetres when the simulation first runs.
   * Let that happen during loading, then treat the settled pose as "home" so
   * the cottages don't visibly sag in front of the player (or after Restore).
   */
  private settle() {
    this.world.timestep = 1 / 60;
    for (const s of this.stones) s.body.wakeUp();
    for (let i = 0; i < 150; i++) this.world.step();
    for (const s of this.stones) {
      const t = s.body.translation();
      const r = s.body.rotation();
      s.home.p.set(t.x, t.y, t.z);
      s.home.q.set(r.x, r.y, r.z, r.w);
      s.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      s.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      s.body.sleep();
    }
  }

  /** Puts every stone back where it was built, at rest. */
  restore() {
    for (const s of this.stones) {
      s.body.setTranslation(s.home.p, false);
      s.body.setRotation(s.home.q, false);
      s.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      s.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      s.body.setGravityScale(1, false);
      s.body.sleep();
    }
    this.syncAll();
  }

  step(dt: number) {
    this.world.timestep = Math.min(Math.max(dt, 1 / 120), 1 / 40);
    this.world.step();
    this.sync(false);
  }

  syncAll() { this.sync(true); }

  private sync(all: boolean) {
    let dirty = false;
    for (const s of this.stones) {
      if (!all && s.body.isSleeping()) continue;
      const t = s.body.translation();
      const r = s.body.rotation();
      // stones that fly off the world are parked far below and frozen
      if (t.y < -20) { s.body.setTranslation({ x: s.home.p.x, y: -50, z: s.home.p.z }, false); s.body.sleep(); }
      this.tmpP.set(t.x, t.y, t.z);
      this.tmpQ.set(r.x, r.y, r.z, r.w);
      this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS.copy(s.size));
      this.mesh.setMatrixAt(s.index, this.tmpM);
      dirty = true;
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Ray cast that reports the stone (if any) and the hit point. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, dynamicOnly = false) {
    const ray = new RAPIER.Ray(origin, dir);
    const hit = this.world.castRay(ray, maxDist, true, dynamicOnly ? RAPIER.QueryFilterFlags.EXCLUDE_FIXED : undefined);
    if (!hit) return null;
    const point = origin.clone().addScaledVector(dir, hit.timeOfImpact);
    return { point, distance: hit.timeOfImpact, stone: this.byCollider.get(hit.collider.handle) ?? null };
  }

  /** Push every stone near `center` outward, with falloff. */
  explode(center: THREE.Vector3, radius: number, strength: number) {
    const v = new THREE.Vector3();
    for (const s of this.stones) {
      const t = s.body.translation();
      v.set(t.x - center.x, t.y - center.y, t.z - center.z);
      const d = v.length();
      if (d > radius) continue;
      const fall = 1 - d / radius;
      v.normalize();
      v.y += 0.45; // lift things up a little, it reads better than a flat shove
      v.normalize().multiplyScalar(strength * fall * s.body.mass());
      s.body.applyImpulse(v, true);
      s.body.applyTorqueImpulse({ x: (Math.random() - 0.5) * fall * s.body.mass() * 0.4, y: (Math.random() - 0.5) * fall * s.body.mass() * 0.4, z: (Math.random() - 0.5) * fall * s.body.mass() * 0.4 }, true);
    }
  }

  /** Shove stones inside a cone in front of `origin` along `dir`. */
  push(origin: THREE.Vector3, dir: THREE.Vector3, range: number, coneDeg: number, strength: number) {
    const cosCone = Math.cos(THREE.MathUtils.degToRad(coneDeg));
    const v = new THREE.Vector3();
    let moved = 0;
    for (const s of this.stones) {
      const t = s.body.translation();
      v.set(t.x - origin.x, t.y - origin.y, t.z - origin.z);
      const d = v.length();
      if (d > range || d < 0.01) continue;
      v.divideScalar(d);
      if (v.dot(dir) < cosCone) continue;
      const fall = 1 - (d / range) * 0.7;
      v.lerp(dir, 0.6).normalize();
      v.y += 0.15;
      s.body.applyImpulse(v.multiplyScalar(strength * fall * s.body.mass()), true);
      moved++;
    }
    return moved;
  }
}
