import * as THREE from 'three';

/**
 * Scenery that a Cleave can split: mountains, trees, clouds. Nothing is
 * re-meshed. Each half is the same model drawn with clipping planes, and the
 * inside of the cut is filled by drawing back faces in a flat colour.
 */
export type SliceMode = 'slide' | 'fall' | 'drift';

interface Part {
  front: THREE.Mesh;
  back: THREE.Mesh;
  local: THREE.Plane[]; // cut planes in the part's own space
  world: THREE.Plane[]; // the same planes where the part is now (what the renderer uses)
  dir: THREE.Vector3;
  speed: number;
  travel: number;
  maxTravel: number;
  falling: boolean;
  vel: THREE.Vector3;
  spinAxis: THREE.Vector3;
  moving: boolean;
}

const MAX_PARTS = 6;
const MAX_PLANES = 4;

export class Sliceable {
  readonly parts: Part[] = [];
  readonly center = new THREE.Vector3();
  readonly radius: number;
  private home = new THREE.Matrix4();
  private inv = new THREE.Matrix4();
  private tmp = new THREE.Plane();
  /** A fresh cut glows, then cools to bare rock or wood. */
  private heat = 0;
  private cool = new THREE.Color();
  private hot = new THREE.Color('#ff5a8c');

  set visible(on: boolean) { for (const p of this.parts) { p.front.visible = on; p.back.visible = on && p.local.length > 0; } }

  constructor(
    private parent: THREE.Object3D,
    private geo: THREE.BufferGeometry,
    private mat: THREE.Material,
    transform: THREE.Matrix4,
    private capColor: THREE.ColorRepresentation,
    private mode: SliceMode,
    private opts: { fog?: boolean; shadow?: boolean; glow?: boolean; /** How its shadow is drawn, where that is not simply its outline. */ depth?: THREE.Material } = {},
  ) {
    this.home.copy(transform);
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    const bs = geo.boundingSphere!;
    this.center.copy(bs.center).applyMatrix4(transform);
    this.radius = bs.radius * transform.getMaxScaleOnAxis();
    this.parts.push(this.makePart([]));
  }

  get isCut() { return this.parts.length > 1; }
  get moving() { return this.parts.some((p) => p.moving); }

  private makePart(local: THREE.Plane[], from?: Part): Part {
    const world = local.map((p) => p.clone());
    const frontMat = this.mat.clone();
    // a clone drops the shader hooks; the halves must look like the whole
    frontMat.onBeforeCompile = this.mat.onBeforeCompile;
    frontMat.customProgramCacheKey = this.mat.customProgramCacheKey;
    frontMat.clippingPlanes = world;
    const front = new THREE.Mesh(this.geo, frontMat);
    const back = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: this.capColor, side: THREE.BackSide, clippingPlanes: world, fog: this.opts.fog ?? true }));
    for (const m of [front, back]) {
      if (from) { m.position.copy(from.front.position); m.quaternion.copy(from.front.quaternion); m.scale.copy(from.front.scale); }
      else this.home.decompose(m.position, m.quaternion, m.scale);
      this.parent.add(m);
    }
    front.castShadow = !!this.opts.shadow;
    if (this.opts.depth) front.customDepthMaterial = this.opts.depth;
    back.visible = local.length > 0;
    const part: Part = {
      front, back, local, world,
      dir: from ? from.dir.clone() : new THREE.Vector3(), speed: from ? from.speed : 0, travel: from ? from.travel : 0, maxTravel: from ? from.maxTravel : 0,
      falling: from ? from.falling : false, vel: from ? from.vel.clone() : new THREE.Vector3(), spinAxis: from ? from.spinAxis.clone() : new THREE.Vector3(1, 0, 0), moving: from ? from.moving : false,
    };
    this.syncPlanes(part);
    return part;
  }

  private syncPlanes(p: Part) {
    p.front.updateMatrixWorld(true);
    for (let i = 0; i < p.local.length; i++) p.world[i].copy(p.local[i]).applyMatrix4(p.front.matrixWorld);
    p.back.position.copy(p.front.position);
    p.back.quaternion.copy(p.front.quaternion);
  }

  /**
   * Split along a world-space plane. The half on the plane's positive side moves:
   * it slides along `slideDir` for `distance` metres (mountains), slides then
   * topples (trees), or just drifts away (clouds).
   */
  cut(plane: THREE.Plane, slideDir: THREE.Vector3, distance: number): boolean {
    let did = false;
    for (const p of [...this.parts]) {
      if (this.parts.length >= MAX_PARTS || p.local.length >= MAX_PLANES || !p.front.visible) continue;
      p.front.updateMatrixWorld(true);
      const c = this.geo.boundingSphere!.center.clone().applyMatrix4(p.front.matrixWorld);
      if (Math.abs(plane.distanceToPoint(c)) > this.radius * 0.85) continue;
      this.inv.copy(p.front.matrixWorld).invert();
      const keepUpper = this.tmp.copy(plane).applyMatrix4(this.inv).clone();
      const keepLower = keepUpper.clone().negate();
      const upper = this.makePart([...p.local.map((q) => q.clone()), keepUpper], p);
      // the existing part becomes the lower half
      p.local.push(keepLower);
      p.world.push(keepLower.clone());
      (p.front.material as THREE.Material).needsUpdate = true;
      (p.back.material as THREE.Material).needsUpdate = true;
      p.back.visible = true;
      this.syncPlanes(p);
      upper.dir.copy(slideDir).normalize();
      upper.speed = this.mode === 'drift' ? 3 : 0.5;
      upper.travel = 0;
      upper.maxTravel = distance;
      upper.moving = true;
      upper.falling = false;
      upper.spinAxis.crossVectors(new THREE.Vector3(0, 1, 0), slideDir).normalize();
      this.parts.push(upper);
      did = true;
    }
    if (did && this.opts.glow) this.heat = 1;
    return did;
  }

  /** Moves every part by the same amount (clouds drifting across the sky). */
  translate(dx: number, dy: number, dz: number) {
    this.center.x += dx; this.center.y += dy; this.center.z += dz;
    for (const p of this.parts) { p.front.position.x += dx; p.front.position.y += dy; p.front.position.z += dz; this.syncPlanes(p); }
  }

  /** Recolours it (every piece of it, and any cut from it later). */
  tint(color: THREE.Color, emissive: THREE.Color) {
    for (const m of [this.mat, ...this.parts.map((p) => p.front.material)] as THREE.MeshLambertMaterial[]) { m.color.copy(color); m.emissive.copy(emissive); }
  }

  update(dt: number) {
    if (this.heat > 0) {
      this.heat = Math.max(0, this.heat - dt / 7);
      this.cool.set(this.capColor);
      const k = this.heat * this.heat;
      for (const p of this.parts) (p.back.material as THREE.MeshBasicMaterial).color.copy(this.cool).lerp(this.hot, k);
    }
    for (const p of this.parts) {
      if (!p.moving) continue;
      if (p.falling) {
        p.vel.y -= 9.8 * dt;
        p.front.position.addScaledVector(p.vel, dt);
        p.front.rotateOnWorldAxis(p.spinAxis, 1.1 * dt);
        if (p.front.position.y < -12) { p.moving = false; p.front.visible = false; p.back.visible = false; }
      } else {
        const steep = Math.max(0.15, -p.dir.y);
        p.speed += (this.mode === 'drift' ? 0 : 9.8 * steep + 2) * dt * (this.mode === 'slide' ? Math.min(1, this.radius / 40) * 1.1 : 1);
        // ease to a stop near the end of the slide
        const left = p.maxTravel - p.travel;
        const v = this.mode === 'slide' ? Math.min(p.speed, Math.max(0.4, left * 1.5)) : p.speed;
        const step = Math.min(left, v * dt);
        p.front.position.addScaledVector(p.dir, step);
        p.travel += step;
        if (p.travel >= p.maxTravel - 1e-4) {
          if (this.mode === 'fall') { p.falling = true; p.vel.copy(p.dir).multiplyScalar(v); }
          else if (this.mode !== 'drift') p.moving = false;
          else p.maxTravel += 1e6;
        }
      }
      this.syncPlanes(p);
    }
  }

  /** Puts the scenery back in one piece. */
  reset() {
    this.dispose();
    this.parts.length = 0;
    this.parts.push(this.makePart([]));
  }

  dispose(shape = false) {
    if (shape) this.geo.dispose();
    for (const p of this.parts) {
      this.parent.remove(p.front, p.back);
      (p.front.material as THREE.Material).dispose();
      (p.back.material as THREE.Material).dispose();
    }
  }
}

/** The slice of space a Cleave covers: a fan from `origin` sweeping from direction `a` to `b`. */
export class Wedge {
  readonly normal = new THREE.Vector3();
  readonly plane = new THREE.Plane();
  private angle: number;
  private d = new THREE.Vector3();
  private c = new THREE.Vector3();

  constructor(readonly origin: THREE.Vector3, readonly a: THREE.Vector3, readonly b: THREE.Vector3, private margin = 0.06) {
    this.normal.crossVectors(a, b).normalize();
    this.angle = a.angleTo(b);
    // orient the normal upward so "the positive side" is always the top half
    if (this.normal.y < 0) { this.normal.negate(); }
    this.plane.setFromNormalAndCoplanarPoint(this.normal, origin);
  }

  /** Is this point (with some size) inside the fan, in terms of direction? Distance from the plane is not checked. */
  contains(point: THREE.Vector3, radius = 0): boolean {
    this.d.subVectors(point, this.origin);
    const dist = this.d.length();
    if (dist < 0.01) return true;
    // drop the out-of-plane part, then measure the angle from `a` toward `b`
    this.d.addScaledVector(this.normal, -this.d.dot(this.normal));
    if (this.d.lengthSq() < 1e-8) return false;
    this.d.normalize();
    const cos = THREE.MathUtils.clamp(this.d.dot(this.a), -1, 1);
    let ang = Math.acos(cos);
    this.c.crossVectors(this.a, this.d);
    const toward = this.c.dot(new THREE.Vector3().crossVectors(this.a, this.b)) >= 0;
    if (!toward) ang = -ang;
    const slack = this.margin + Math.asin(Math.min(1, radius / dist));
    return ang > -slack && ang < this.angle + slack;
  }

  /** Direction inside the fan at fraction t (0 = a, 1 = b). */
  dirAt(t: number, out = new THREE.Vector3()) {
    const q = new THREE.Quaternion().setFromUnitVectors(this.a, this.b);
    return out.copy(this.a).applyQuaternion(new THREE.Quaternion().slerp(q, t));
  }

  /** Which way the top half slides: downhill along the cut, or sideways for a level cut. */
  slideDir(out = new THREE.Vector3()) {
    out.set(0, -1, 0).addScaledVector(this.normal, this.normal.y); // gravity projected onto the plane
    if (out.lengthSq() < 0.01) out.subVectors(this.b, this.a).setY(0);
    if (out.lengthSq() < 1e-6) out.set(1, 0, 0);
    return out.normalize();
  }
}
