import * as THREE from 'three';
import type { Stage } from './stage';
import { TILE, sculptMaterial } from './atlas';
import { Cast } from './cast';
import { WATER_Y } from './terrain';
import { land } from './realm';

/**
 * The way into the village on the table. A carved wizard stands at the edge of
 * it: that is you. Pick it up, stand it in a street and let go, and you go down
 * to where it is: the houses rise round you until you are standing between
 * them, the right size for their doors. Arms held up to the sky take you back.
 *
 * Nothing in the land changes size on the way. It is the player's play space
 * that shrinks, toward the spot where the figure stands, with the eyes going in
 * a straight line, so that the place you chose stays put in your view.
 */
const TALL = 1.9, STAND = 0.082; // the figure in the land, and on its stand (real metres)
const DOWN = 1.9, UP = 1.7, DARK = 0.35; // seconds
const AXIS = THREE.Object3D.DEFAULT_UP;

/** Where the village is on the table, for one frame. */
export interface Setting { player: THREE.Group; scale: number; turn: number; /** Where the play space goes for a giant's view. */ home: THREE.Vector3; /** Where the figure waits (in the land) and which way it looks. */ spot: THREE.Vector3; face: number; inside(x: number, z: number, pad: number): boolean }

export class Shrink {
  /** You are down in the village. */
  small = false;
  /** On the way down or up: 0 to 1 how dark it is before the eyes. */
  dark = 0;
  private state: 'stand' | 'held' | 'fall' | 'dive' | 'rise' = 'stand';
  private hand = 0;
  private t = 0;
  private near = 0;
  private from = new THREE.Vector3();
  private at = new THREE.Vector3();
  private size = 1;
  private eye0 = new THREE.Vector3();
  private rest = 0;
  private figure: THREE.InstancedMesh;
  private plinth: THREE.InstancedMesh;
  private halo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private label: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  /** The land closes round you (true), or is a thing on a table again. */
  onSmall: (on: boolean, at: THREE.Vector3) => void = () => {};
  onNote: (title: string, sub: string) => void = () => {};

  constructor(private stage: Stage, atlas: THREE.DataArrayTexture, player: THREE.Group) {
    const mat = sculptMaterial(atlas); mat.vertexColors = true;
    const make = (c: Cast) => { const g = c.build(mat, 1); g.frustumCulled = false; g.visible = false; stage.scene.add(g); return g; };
    // carved from one piece of ivory, with gold where the thread would be
    const wood = { tile: TILE.plaster, tint: '#f2dcb4', grain: 3, bright: 1.1 }, gold = { tile: TILE.steel, tint: '#ffcf6a', grain: 2, bright: 1.3 };
    let c = new Cast();
    c.shape('wr.robe', [0, 0, 0], wood); c.shape('wr.stole', [0, 0, 0], gold); c.shape('wr.belt', [0, 0, 0], gold); c.shape('wr.cowl', [0, 0, 0], wood); c.shape('wr.cowltrim', [0, 0, 0], gold);
    c.shape('wr.hood', [0, 0, 0], wood); c.shape('wr.rim', [0, 0, 0], gold); c.shape('wr.shade', [0, 0, 0], { tile: TILE.plaster, tint: '#140d08', grain: 3 }); c.shape('wr.eyes', [0, 0, 0], { tile: TILE.plaster, tint: '#8fe0ff', grain: 3, glow: 1.8 });
    this.figure = make(c);
    this.figure.castShadow = true;
    c = new Cast();
    c.shape('tt.stand', [0, 0, 0], { tile: TILE.stone, tint: '#8fb4c8', grain: 0.5 }, 0, 1);
    this.plinth = make(c);
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 6, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#8fe0ff', transparent: true, opacity: 0.9, fog: false, toneMapped: false }));
    this.halo.visible = false; stage.scene.add(this.halo);
    const pen = document.createElement('canvas'); pen.width = 256; pen.height = 128;
    const g = pen.getContext('2d')!;
    g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = 7; g.strokeStyle = 'rgba(8,10,20,0.85)';
    const line = (t: string, y: number, size: number, color: string) => { g.font = `600 ${size}px Barlow, system-ui, sans-serif`; g.strokeText(t, 128, y); g.fillStyle = color; g.fillText(t, 128, y); };
    line('You', 48, 46, '#bfeaff'); line('Go inside', 100, 34, '#ffffff');
    const tex = new THREE.CanvasTexture(pen); tex.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.045), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    this.label.visible = false; player.add(this.label);
  }

  /** Between the two sizes, or carried: nothing else should be done with the hands. */
  get moving() { return this.state === 'dive' || this.state === 'rise'; }
  /** Where the figure stands and waits, or null. */
  get waits() { return !this.small && this.state === 'stand' ? this.at : null; }
  holds(hand: number) { return this.state === 'held' && this.hand === hand; }
  private find(tip: THREE.Vector3 | null, big: number) { return !!tip && this.state === 'stand' && this.rest <= 0 && tip.distanceTo(this.v.copy(this.at).setY(this.at.y + TALL * this.size * 0.6)) < 3.2 * big; }
  /** Would a pinch here take it? */
  hint(tip: THREE.Vector3 | null, big: number) { return !this.small && this.find(tip, big); }

  grab(hand: number, tip: THREE.Vector3 | null, big: number) {
    if (this.small || !this.find(tip, big)) return false;
    this.state = 'held'; this.hand = hand;
    this.stage.fx.sfx.grab(); this.stage.onHaptic(0.5, 50);
    return true;
  }

  /** Open ground to stand on, as close to there as can be. */
  private footing(x: number, z: number, S: Setting): THREE.Vector3 | null {
    const { terrain, physics } = this.stage, down = new THREE.Vector3(0, -1, 0);
    const free = (a: number, b: number) => {
      if (!S.inside(a, b, 1.5) || terrain.isVoid(a, b)) return false;
      const y = terrain.height(a, b);
      if (land.now.liquid !== 'none' && y < WATER_Y - 0.2) return false;
      for (const [dx, dz] of [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) { const hit = physics.raycast(new THREE.Vector3(a + dx, y + 30, b + dz), down, 29.6); if (hit && !hit.piece?.owner) return false; }
      return true;
    };
    for (let r = 0; r < 12; r += 0.8) for (let k = 0; k < (r ? 12 : 1); k++) { const a = (k / 12) * 6.283 + r, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (free(px, pz)) return new THREE.Vector3(px, terrain.height(px, pz), pz); }
    return null;
  }

  /** Where the way back up opens: a few steps in front of someone who has just come down, on open ground. */
  wayOut(S: Setting, yaw: number) {
    const { x, z } = this.at;
    for (const far of [4.5, 3.4, 5.6]) for (const turn of [0, 0.45, -0.45, 0.9, -0.9, 1.5, -1.5, 2.4, -2.4, 3.1]) {
      const px = x - Math.sin(yaw + turn) * far, pz = z - Math.cos(yaw + turn) * far, to = this.footing(px, pz, S);
      if (to && Math.hypot(to.x - px, to.z - pz) < 0.9 && Math.hypot(to.x - x, to.z - z) > 2.4) return to;
    }
    return this.at.clone();
  }

  drop(hand: number, S: Setting) {
    if (!this.holds(hand)) return;
    const to = S.inside(this.at.x, this.at.z, 1) && this.at.y - this.stage.ground(this.at.x, this.at.z) < 24 * (S.scale / 66) ? this.footing(this.at.x, this.at.z, S) : null;
    this.t = 0;
    this.from.copy(this.at);
    if (!to) { this.state = 'fall'; this.stage.fx.sfx.whoosh(); return; }
    this.enter(to, S);
  }

  /** Down to that spot. */
  enter(to: THREE.Vector3, S: Setting) {
    this.state = 'dive'; this.t = 0;
    this.at.copy(to);
    this.stage.camera.getWorldPosition(this.eye0);
    this.stage.fx.sfx.click(); this.stage.fx.sfx.whoosh(); this.stage.onHaptic(0.7, 120);
    void S;
  }

  /** Back up to the size you were. `sent`: not by choice. */
  rise(sent = false) {
    if (!this.small || this.moving) return;
    this.state = 'rise'; this.t = 0;
    this.rest = sent ? 12 : 1;
    this.stage.fx.sfx.charge(0.5);
  }

  /** The play space at some size between the two, for eyes that are `k` of the way (0 down in the street, 1 above the table). */
  private pose(S: Setting, k: number, low: THREE.Vector3, cam: THREE.Vector3) {
    const K = Math.exp(Math.log(S.scale) * k), up = (K - 1) / (S.scale - 1), p = S.player, turned = (scale: number) => this.w.copy(cam).multiplyScalar(scale).applyAxisAngle(AXIS, S.turn);
    const eye = this.v.copy(low), high = turned(S.scale).add(S.home).clone();
    eye.lerp(high, up);
    p.scale.setScalar(K); p.rotation.set(0, S.turn, 0);
    p.position.copy(eye).sub(turned(K));
    p.updateMatrixWorld(true);
  }

  /** Each frame while the village is on the table. True while it has the play space in hand. */
  update(dt: number, S: Setting, points: (THREE.Vector3 | null)[], cam: THREE.Vector3): boolean {
    this.rest = Math.max(0, this.rest - dt);
    const big = S.scale / 66, ready = !this.small && !this.moving;
    this.dark = Math.max(0, this.dark - dt / 0.5);
    if (this.state === 'dive') {
      this.t += dt;
      const k = Math.min(1, this.t / DOWN), e = k * k * (3 - 2 * k);
      this.size = Math.max(0.01, 1 - Math.max(0, k - 0.75) * 4);
      this.pose(S, 1 - e, this.eye0.copy(this.at).setY(this.at.y + cam.y), cam);
      this.dark = Math.max(0, (k - 0.82) / 0.18);
      if (k >= 1) { this.small = true; this.state = 'stand'; this.dark = 1; this.onSmall(true, this.at); }
    } else if (this.state === 'rise') {
      const was = this.t; this.t += dt;
      if (this.t < DARK) this.dark = this.t / DARK;
      else {
        if (was < DARK) { this.stage.camera.getWorldPosition(this.eye0); this.small = false; this.dark = 1; this.onSmall(false, this.eye0); this.stage.fx.sfx.whoosh(); }
        const k = Math.min(1, (this.t - DARK) / UP), e = k * k * (3 - 2 * k);
        this.pose(S, e, this.eye0, cam);
        if (k >= 1) { this.state = 'stand'; this.size = 0.01; this.at.copy(S.spot); this.stage.fx.sfx.restore(); this.stage.onHaptic(0.5, 80); }
      }
    } else if (this.state === 'held') {
      const tip = points[this.hand];
      if (tip) {
        // it is carved large, to be seen: over the land it becomes the size it will be there
        const over = S.inside(tip.x, tip.z, 0), stand = (STAND * S.scale) / TALL, y = tip.y - this.stage.ground(tip.x, tip.z), want = over ? THREE.MathUtils.clamp(y / (16 * big), 0, 1) * (stand - 1) + 1 : stand;
        this.size += (Math.max(1, want) - this.size) * Math.min(1, dt * 10);
        this.at.lerp(this.v.copy(tip).setY(tip.y - TALL * this.size * 0.72), Math.min(1, dt * 30));
      }
    } else if (!this.small) {
      const full = ((STAND * S.scale) / TALL) * (1 + 0.14 * this.near);
      this.size += (full - this.size) * Math.min(1, dt * 7);
      if (this.state === 'fall') {
        this.t += dt; const k = Math.min(1, this.t / 0.35);
        this.at.lerpVectors(this.from, S.spot, k * (2 - k)); this.at.y += Math.sin(k * Math.PI) * 0.05 * S.scale;
        if (k >= 1) { this.state = 'stand'; this.stage.fx.sfx.click(); }
      } else this.at.copy(S.spot).setY(S.spot.y + (0.012 + 0.012 * this.near) * S.scale);
      const close = points.some((p) => this.find(p, big));
      this.near += ((close ? 1 : 0) - this.near) * Math.min(1, dt * 10);
    }
    this.draw(S, ready, big);
    return this.moving;
  }

  private draw(S: Setting, ready: boolean, big: number) {
    const shown = !this.small && (this.state !== 'rise');
    this.figure.visible = shown && this.size > 0.02;
    this.plinth.visible = this.label.visible = ready;
    this.halo.visible = false;
    if (!shown) return;
    const bob = this.state === 'stand' ? Math.sin(performance.now() / 900) * 0.0015 * S.scale : 0;
    this.figure.setMatrixAt(0, this.m.compose(this.v.copy(this.at).setY(this.at.y + bob), this.q.setFromAxisAngle(AXIS, S.face), this.w.setScalar(this.size)));
    this.figure.instanceMatrix.needsUpdate = true;
    this.plinth.setMatrixAt(0, this.m.compose(S.spot, this.q, this.w.setScalar((0.038 * S.scale) / 0.62)));
    this.plinth.instanceMatrix.needsUpdate = true;
    if (this.state !== 'held' || !S.inside(this.at.x, this.at.z, 1)) return;
    // where it will stand
    const to = this.footing(this.at.x, this.at.z, S);
    if (!to) return;
    const s = (1.1 + 0.15 * Math.sin(performance.now() / 160)) * Math.max(1, big);
    this.halo.visible = true; this.halo.position.copy(to).setY(to.y + 0.25); this.halo.scale.setScalar(s);
  }

  /** Where its name goes, on the edge of the table (in the play space). */
  sign(at: THREE.Vector3, turn: number) { this.label.position.copy(at); this.label.rotation.set(-0.95, turn, 0, 'YXZ'); }

  clear() {
    this.state = 'stand'; this.small = false; this.dark = 0; this.t = 0; this.size = 1; this.rest = 0;
    this.figure.visible = this.plinth.visible = this.label.visible = this.halo.visible = false;
  }
}
