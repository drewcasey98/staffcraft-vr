import * as THREE from 'three';
import type { Wedge } from './slice';
import type { HitKind, Piece, PieceOwner } from './pieces';
import type { Stage, Target } from './stage';
import { PLAY_RADIUS } from './terrain';
import { TILE } from './atlas';

/**
 * The things that fight back. Every enemy is built from physics pieces that it
 * moves by hand while alive, so spells hit it like anything else, and when it
 * dies its body simply falls apart into rubble.
 */
type Swing = 'none' | 'legL' | 'legR' | 'armL' | 'armR' | 'head';
interface PartDef { size: [number, number, number]; pivot: [number, number, number]; offset: [number, number, number]; tile: number; tint?: string; glow?: number; swing: Swing; core?: boolean }

const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const WHITE = new THREE.Color('#ffffff');
const FROST = new THREE.Color('#9fe0ff');
const HURT = new THREE.Color('#ff8a70');

function golemParts(eye: string, heavy: boolean): PartDef[] {
  const parts: PartDef[] = [
    { size: [0.36, 0.8, 0.38], pivot: [-0.25, 0.8, 0], offset: [0, -0.4, 0], tile: TILE.golem, swing: 'legL' },
    { size: [0.36, 0.8, 0.38], pivot: [0.25, 0.8, 0], offset: [0, -0.4, 0], tile: TILE.golem, swing: 'legR' },
    { size: [0.98, 0.86, 0.58], pivot: [0, 0.8, 0], offset: [0, 0.43, 0], tile: TILE.golem, swing: 'none' },
    { size: [0.3, 0.3, 0.1], pivot: [0, 0.8, 0], offset: [0, 0.5, 0.31], tile: TILE.lava, tint: eye, glow: 1.5, swing: 'none', core: true },
    { size: [0.44, 0.4, 0.42], pivot: [0, 1.66, 0], offset: [0, 0.2, 0.02], tile: TILE.golem, swing: 'head' },
    { size: [0.3, 0.08, 0.06], pivot: [0, 1.66, 0], offset: [0, 0.24, 0.24], tile: TILE.glow, tint: eye, glow: 1.6, swing: 'head' },
    { size: [0.3, 0.98, 0.34], pivot: [-0.68, 1.56, 0], offset: [0, -0.43, 0], tile: TILE.golem, swing: 'armL' },
    { size: [0.3, 0.98, 0.34], pivot: [0.68, 1.56, 0], offset: [0, -0.43, 0], tile: TILE.golem, swing: 'armR' },
  ];
  if (heavy) {
    parts.push(
      { size: [0.52, 0.3, 0.54], pivot: [-0.68, 1.56, 0], offset: [0, 0.16, 0], tile: TILE.stone, swing: 'armL' },
      { size: [0.52, 0.3, 0.54], pivot: [0.68, 1.56, 0], offset: [0, 0.16, 0], tile: TILE.stone, swing: 'armR' },
      { size: [0.4, 0.36, 0.42], pivot: [-0.68, 1.56, 0], offset: [0, -0.98, 0.02], tile: TILE.stone, swing: 'armL' },
      { size: [0.4, 0.36, 0.42], pivot: [0.68, 1.56, 0], offset: [0, -0.98, 0.02], tile: TILE.stone, swing: 'armR' },
      { size: [0.7, 0.3, 0.3], pivot: [0, 0.8, 0], offset: [0, 0.75, -0.42], tile: TILE.stone, swing: 'none' },
    );
  }
  return parts;
}

const MAGE_PARTS: PartDef[] = [
  { size: [0.74, 0.9, 0.56], pivot: [0, 0.2, 0], offset: [0, 0.45, 0], tile: TILE.cloth, tint: '#3a2458', swing: 'none' },
  { size: [0.56, 0.62, 0.38], pivot: [0, 1.1, 0], offset: [0, 0.31, 0], tile: TILE.cloth, tint: '#4a2c70', swing: 'none' },
  { size: [0.24, 0.24, 0.08], pivot: [0, 1.1, 0], offset: [0, 0.34, 0.2], tile: TILE.glow, tint: '#d070ff', glow: 1.5, swing: 'none', core: true },
  { size: [0.38, 0.4, 0.4], pivot: [0, 1.72, 0], offset: [0, 0.2, 0], tile: TILE.cloth, tint: '#2a1a40', swing: 'head' },
  { size: [0.24, 0.07, 0.05], pivot: [0, 1.72, 0], offset: [0, 0.2, 0.21], tile: TILE.glow, tint: '#ff70e0', glow: 1.6, swing: 'head' },
  { size: [0.2, 0.7, 0.22], pivot: [-0.4, 1.62, 0], offset: [0, -0.3, 0], tile: TILE.cloth, tint: '#4a2c70', swing: 'armL' },
  { size: [0.2, 0.7, 0.22], pivot: [0.4, 1.62, 0], offset: [0, -0.3, 0], tile: TILE.cloth, tint: '#4a2c70', swing: 'armR' },
  { size: [0.07, 1.7, 0.07], pivot: [0.4, 1.62, 0], offset: [0.02, -0.5, 0.3], tile: TILE.beam, swing: 'armR' },
  { size: [0.2, 0.2, 0.2], pivot: [0.4, 1.62, 0], offset: [0.02, 0.42, 0.3], tile: TILE.glow, tint: '#d070ff', glow: 1.6, swing: 'armR' },
];

export type EnemyKind = 'golem' | 'brute' | 'colossus' | 'rival';

export abstract class Enemy implements PieceOwner, Target {
  /** Centre of the body (what spells aim at). */
  readonly pos = new THREE.Vector3();
  /** Where the feet are. */
  readonly root = new THREE.Vector3();
  yaw = 0;
  hp: number;
  alive = true;
  radius: number;
  frozen = 0;
  protected parts: { piece: Piece; def: PartDef; tint: THREE.Color }[] = [];
  protected angles: Record<Swing, number> = { none: 0, legL: 0, legR: 0, armL: 0, armR: 0, head: 0 };
  protected lift = 0; // extra height (rising out of the ground, hovering)
  protected knock = new THREE.Vector3();
  protected flash = 0;
  protected cutProof = 0;
  protected time = 0;
  private tinted: THREE.Color | null = null;
  private bar: THREE.Sprite | null = null;
  private barCanvas: HTMLCanvasElement | null = null;
  private barShown = -1;
  private q = new THREE.Quaternion();
  private pq = new THREE.Quaternion();
  private pp = new THREE.Vector3();
  private off = new THREE.Vector3();

  constructor(protected horde: Horde, readonly kind: EnemyKind, readonly scale: number, public maxHp: number, defs: PartDef[], x: number, z: number, readonly points: number, protected cutDamage: number) {
    this.hp = maxHp;
    this.radius = 0.9 * scale;
    this.root.set(x, horde.stage.ground(x, z), z);
    const ph = horde.stage.physics;
    for (const def of defs) {
      const tint = def.tint ? new THREE.Color(def.tint) : WHITE;
      const piece = ph.add({
        p: this.root.clone().setY(-50), size: new THREE.Vector3(def.size[0] * scale, def.size[1] * scale, def.size[2] * scale), tile: def.tile, tint, glow: def.glow,
        kind: 'kinematic', temp: true, owner: this, density: 2, uvOff: new THREE.Vector3(Math.random() * 3, Math.random() * 3, Math.random() * 3), frag: false,
      });
      this.parts.push({ piece, def, tint });
    }
  }

  protected get stage() { return this.horde.stage; }
  protected get height() { return 2.1 * this.scale; }

  /** Shows a health bar over the enemy (bosses only). */
  protected addBar(width: number) {
    this.barCanvas = document.createElement('canvas');
    this.barCanvas.width = 256; this.barCanvas.height = 28;
    const tex = new THREE.CanvasTexture(this.barCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.bar = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    this.bar.scale.set(width, width * 0.11, 1);
    this.bar.renderOrder = 35;
    this.stage.scene.add(this.bar);
  }

  // --- being hit

  hit(piece: Piece, damage: number, kind: HitKind, at: THREE.Vector3) {
    const part = this.parts.find((p) => p.piece === piece);
    this.damage(damage * (part?.def.core ? 1.6 : 1), kind, at);
  }

  damage(amount: number, kind: string, from?: THREE.Vector3) {
    if (!this.alive) return;
    if (kind === 'cut') {
      if (this.cutProof > 0) return;
      this.cutProof = 0.8;
      amount = this.cutDamage;
    }
    this.hp -= amount;
    this.flash = 0.12;
    if (from && (kind === 'blast' || kind === 'impact') && amount > 6) {
      // big hits shove it back
      this.off.subVectors(this.root, from).setY(0);
      const d = this.off.length();
      if (d > 0.01) this.knock.addScaledVector(this.off, (Math.min(amount, 80) * 0.16) / (d * this.scale * this.scale));
    }
    if (this.hp <= 0) this.die(from);
    else this.hurt(amount, kind);
  }

  freeze(seconds: number) {
    if (!this.alive || this.kind === 'colossus') { if (this.alive) this.frozen = Math.max(this.frozen, seconds * 0.3); return; }
    this.frozen = Math.max(this.frozen, seconds);
  }

  protected hurt(_amount: number, _kind: string) {}

  /** The body falls apart into ordinary rubble. */
  die(from?: THREE.Vector3) {
    if (!this.alive) return;
    this.alive = false;
    const ph = this.stage.physics;
    const v = new THREE.Vector3();
    for (const { piece, tint } of this.parts) {
      if (piece.gone) continue;
      ph.tint(piece, tint);
      v.subVectors(piece.pos, from ?? this.root).normalize().multiplyScalar(2 + Math.random() * 3).setY(1.5 + Math.random() * 3);
      ph.orphan(piece, v);
      piece.body.setAngvel({ x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 6, z: (Math.random() - 0.5) * 6 }, true);
    }
    if (this.bar) { this.stage.scene.remove(this.bar); this.bar = null; }
    this.onDeath();
    this.horde.died(this);
  }

  /** Remove without a trace (the mode ended). */
  dispose() {
    this.alive = false;
    for (const { piece } of this.parts) if (!piece.gone && piece.owner === this) this.stage.physics.remove(piece);
    if (this.bar) { this.stage.scene.remove(this.bar); this.bar = null; }
  }

  protected onDeath() {
    const fx = this.stage.fx;
    fx.dust(this.pos, 3 * this.scale);
    fx.debris(this.pos, Math.round(10 * this.scale), 5, '#6a665c', 0.12 * this.scale);
    fx.sfx.enemyDie();
  }

  /** Drop one group of parts (an arm, the head) while staying alive. */
  protected shed(swing: Swing) {
    const ph = this.stage.physics;
    for (const part of this.parts) {
      if (part.def.swing !== swing || part.piece.gone || part.piece.owner !== this) continue;
      ph.tint(part.piece, part.tint);
      ph.orphan(part.piece, new THREE.Vector3((Math.random() - 0.5) * 4, 3, (Math.random() - 0.5) * 4));
    }
    this.parts = this.parts.filter((p) => p.def.swing !== swing);
  }

  // --- every frame

  protected abstract think(dt: number): void;

  update(dt: number) {
    if (!this.alive) return;
    this.time += dt;
    this.cutProof -= dt;
    if (this.frozen > 0) {
      this.frozen -= dt;
      if (Math.random() < dt * 8) this.stage.fx.glow.emit(this.pos.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(this.radius)), new THREE.Vector3(0, -0.4, 0), FROST, 0.8, { size: 0.06 });
    } else this.think(dt);
    // knockback slides off quickly
    if (this.knock.lengthSq() > 0.01) {
      this.root.addScaledVector(this.knock, dt);
      this.knock.multiplyScalar(Math.max(0, 1 - 5 * dt));
    }
    const lim = PLAY_RADIUS + 8;
    const r = Math.hypot(this.root.x, this.root.z);
    if (r > lim) { this.root.x *= lim / r; this.root.z *= lim / r; }
    this.pose(dt);
  }

  private pose(dt: number) {
    const ph = this.stage.physics;
    this.q.setFromAxisAngle(UP, this.yaw);
    const s = this.scale;
    const flashing = this.flash > 0;
    this.flash -= dt;
    const tintNow = flashing ? HURT : this.frozen > 0 ? FROST : null;
    const retint = tintNow !== this.tinted;
    this.tinted = tintNow;
    for (const { piece, def, tint } of this.parts) {
      if (piece.gone || piece.owner !== this) continue;
      const a = this.angles[def.swing];
      this.pq.setFromAxisAngle(X, a);
      this.off.set(def.offset[0], def.offset[1], def.offset[2]).applyQuaternion(this.pq).add(this.pp.set(def.pivot[0], def.pivot[1], def.pivot[2])).multiplyScalar(s).applyQuaternion(this.q);
      this.pp.copy(this.root).add(this.off);
      this.pp.y += this.lift;
      this.pq.premultiply(this.q);
      ph.moveKinematic(piece, this.pp, this.pq);
      if (retint) ph.tint(piece, tintNow && !def.glow ? tintNow : tint);
    }
    this.pos.copy(this.root);
    this.pos.y += this.lift + this.height * 0.55;
    if (this.bar && this.barCanvas) {
      this.bar.position.copy(this.root).setY(this.root.y + this.lift + this.height + 0.8 * Math.sqrt(s));
      const shown = Math.round((Math.max(0, this.hp) / this.maxHp) * 100);
      if (shown !== this.barShown) {
        this.barShown = shown;
        const g = this.barCanvas.getContext('2d')!;
        g.clearRect(0, 0, 256, 28);
        g.fillStyle = 'rgba(10,10,16,0.8)'; g.beginPath(); g.roundRect(0, 0, 256, 28, 8); g.fill();
        g.fillStyle = shown > 50 ? '#ff5a3a' : '#ffb03a'; g.beginPath(); g.roundRect(4, 4, 2.48 * shown, 20, 6); g.fill();
        (this.bar.material as THREE.SpriteMaterial).map!.needsUpdate = true;
      }
    }
  }

  /** Walk toward a point, turning to face it. Returns the distance left. */
  protected walkTo(target: THREE.Vector3, speed: number, dt: number) {
    const dx = target.x - this.root.x, dz = target.z - this.root.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.01) {
      const want = Math.atan2(dx, dz);
      let diff = want - this.yaw;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.yaw += THREE.MathUtils.clamp(diff, -3 * dt, 3 * dt);
      if (Math.abs(diff) < 1.2) {
        const step = Math.min(d, speed * dt);
        this.root.x += Math.sin(this.yaw) * step;
        this.root.z += Math.cos(this.yaw) * step;
      }
    }
    this.root.y = this.stage.ground(this.root.x, this.root.z);
    return d;
  }

  protected face(target: THREE.Vector3, dt: number, rate = 4) {
    let diff = Math.atan2(target.x - this.root.x, target.z - this.root.z) - this.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.yaw += THREE.MathUtils.clamp(diff, -rate * dt, rate * dt);
  }

  protected forward(out = new THREE.Vector3()) { return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
}

/** A walking heap of mossy stone. Slow, tough, and it goes straight through walls. */
export class Golem extends Enemy {
  private state: 'rise' | 'walk' | 'windup' | 'recover' | 'throw' = 'rise';
  private t = 0;
  private phase = Math.random() * 6;
  private smashT = 0;
  private throwCd = 3 + Math.random() * 6;
  private speed: number;

  constructor(horde: Horde, x: number, z: number, brute = false) {
    super(horde, brute ? 'brute' : 'golem', brute ? 2.5 : 1.5, brute ? 440 : 100, golemParts(brute ? '#ff5a2a' : '#ffb040', brute), x, z, brute ? 400 : 100, brute ? 260 : 9999);
    this.speed = brute ? 2.0 : 2.5 + Math.random() * 0.6;
    this.lift = -this.height;
    if (brute) this.addBar(2.4);
    this.stage.fx.dust(this.root, 3);
    this.stage.terrain.ripple(this.root, 0.7);
  }

  protected hurt(amount: number) { if (amount > 14 && this.state === 'walk') this.t = -0.2; }

  protected think(dt: number) {
    const stage = this.stage;
    const player = stage.feet;
    const s = this.scale;
    this.t += dt;
    const A = this.angles;
    const dist = Math.hypot(player.x - this.root.x, player.z - this.root.z);
    switch (this.state) {
      case 'rise': {
        // claw up out of the earth
        this.lift = -this.height * Math.max(0, 1 - this.t / 1.1);
        A.armL = A.armR = -2.4 * Math.max(0, 1 - this.t / 1.1);
        this.face(player, dt);
        if (Math.random() < dt * 14) stage.fx.dust(this.root.clone().add(new THREE.Vector3((Math.random() - 0.5) * s, 0.1, (Math.random() - 0.5) * s)), 1.5);
        if (this.t >= 1.1) { this.lift = 0; this.state = 'walk'; this.t = 0; }
        return;
      }
      case 'walk': {
        if (this.t < 0) return; // staggered
        this.walkTo(player, this.speed, dt);
        this.horde.separate(this);
        this.phase += dt * this.speed * 2.6 / Math.sqrt(s);
        const sw = Math.sin(this.phase);
        A.legL = sw * 0.6; A.legR = -sw * 0.6; A.armL = -sw * 0.45; A.armR = sw * 0.45; A.head = 0;
        this.lift = Math.abs(Math.cos(this.phase)) * 0.06 * s;
        this.smashT -= dt;
        if (this.smashT <= 0) {
          this.smashT = 0.12;
          if (stage.physics.smash(this.pos, 0.95 * s, this.forward(), 3.5) > 0) { stage.fx.dust(this.pos, 1.2); stage.fx.sfx.crack(); }
        }
        this.throwCd -= dt;
        if (dist < 1.9 * s + 0.6) { this.state = 'windup'; this.t = 0; }
        else if (dist > 13 && this.throwCd <= 0) { this.state = 'throw'; this.t = 0; this.throwCd = 5 + Math.random() * 5; }
        return;
      }
      case 'windup': {
        this.face(player, dt, 2);
        const k = Math.min(1, this.t / 0.8);
        A.armL = A.armR = -2.7 * k;
        A.legL = A.legR = 0;
        if (this.t >= 0.8) {
          A.armL = A.armR = -0.9;
          const at = this.root.clone().addScaledVector(this.forward(), 1.5 * s);
          stage.blast(at, { radius: 2.6 * s, strength: 6, breakRadius: 0.9, maxBreak: 3, hurtPlayer: this.kind === 'brute' ? 24 : 12, fx: 0.7 * s, color: new THREE.Color('#c9a56a') });
          this.state = 'recover'; this.t = 0;
        }
        return;
      }
      case 'recover': {
        A.armL = A.armR = -0.9 * Math.max(0, 1 - this.t / 1.3);
        if (this.t >= 1.3) { this.state = 'walk'; this.t = 0; }
        return;
      }
      case 'throw': {
        this.face(player, dt, 3);
        const k = Math.min(1, this.t / 0.7);
        A.armR = -3.0 * k; A.armL = 0; A.legL = A.legR = 0;
        if (this.t >= 0.7) {
          A.armR = -1.0;
          const from = this.root.clone().addScaledVector(this.forward(), 0.6 * s).setY(this.root.y + 2.2 * s);
          this.horde.shots.lob(from, stage.head.clone().setY(stage.feet.y + 0.8), 1.1 + dist / 26, { damage: 14, blast: 2.6, size: 0.3 * s, color: '#c9a56a', rock: true });
          stage.fx.sfx.whoosh();
          this.state = 'recover'; this.t = 0.3;
        }
        return;
      }
    }
  }
}

/** The boss: a golem the size of the chapel. */
export class Colossus extends Enemy {
  private state: 'rise' | 'walk' | 'slam' | 'boulder' | 'recover' = 'rise';
  private t = 0;
  private phase = 0;
  private lastStep = 0;
  private smashT = 0;
  private attackCd = 3;
  private enraged = false;
  private slamAt = new THREE.Vector3();

  constructor(horde: Horde, x: number, z: number, hp = 1800) {
    super(horde, 'colossus', 6, hp, golemParts('#ff3020', true), x, z, 2500, 320);
    this.lift = -this.height;
    this.addBar(9);
    this.stage.fx.sfx.roar();
    this.stage.fx.sfx.rumble(3, 0.9);
  }

  protected hurt() {
    if (!this.enraged && this.hp < this.maxHp * 0.5) {
      this.enraged = true;
      this.shed('armL');
      this.stage.fx.sfx.roar();
      this.stage.fx.shock(this.pos, new THREE.Color('#ff3020'), 14, 0.6, 0.9);
      this.horde.announce('The Colossus is enraged', '#ff5a3a');
    }
  }

  protected onDeath() {
    const stage = this.stage;
    stage.hitStop(0.2);
    stage.slowMo(0.35, 2);
    stage.fx.cataclysm(this.pos, 4, new THREE.Color('#ff5a2a'));
    stage.fx.sfx.rumble(5, 0.9);
    stage.terrain.ripple(this.root, 2.2);
    stage.shake(this.pos, 8);
  }

  protected think(dt: number) {
    const stage = this.stage;
    const player = stage.feet;
    const A = this.angles;
    const s = this.scale;
    this.t += dt;
    const dist = Math.hypot(player.x - this.root.x, player.z - this.root.z);
    const speed = this.enraged ? 2.9 : 1.9;
    switch (this.state) {
      case 'rise': {
        this.lift = -this.height * Math.max(0, 1 - this.t / 2.6);
        A.armL = A.armR = -2.2 * Math.max(0, 1 - this.t / 2.6);
        this.face(player, dt);
        if (Math.random() < dt * 20) stage.fx.dust(this.root.clone().add(new THREE.Vector3((Math.random() - 0.5) * 8, 0.2, (Math.random() - 0.5) * 8)), 3);
        if (Math.random() < dt * 3) stage.terrain.ripple(this.root, 1);
        if (this.t >= 2.6) { this.lift = 0; this.state = 'walk'; this.t = 0; }
        return;
      }
      case 'walk': {
        this.walkTo(player, dist < 9 ? 0 : speed, dt);
        this.phase += dt * speed * 0.62;
        const sw = Math.sin(this.phase);
        A.legL = sw * 0.5; A.legR = -sw * 0.5; A.armL = -sw * 0.35; A.armR = sw * 0.35;
        // every footfall shakes the ground
        const stepNo = Math.floor(this.phase / Math.PI);
        if (stepNo !== this.lastStep) {
          this.lastStep = stepNo;
          const foot = this.root.clone().addScaledVector(this.forward(), 1.5);
          stage.terrain.ripple(foot, 1.3);
          for (let i = 0; i < 6; i++) stage.fx.dust(foot.clone().add(new THREE.Vector3((Math.random() - 0.5) * 5, 0.2, (Math.random() - 0.5) * 5)), 2.5);
          stage.fx.sfx.boom(1.4);
          stage.shake(foot, 2.5);
          for (const t of stage.world.blast(foot, 4)) stage.physics.removeTree(t);
        }
        this.smashT -= dt;
        if (this.smashT <= 0) {
          this.smashT = 0.15;
          const c = this.root.clone().setY(this.root.y + 3);
          if (stage.physics.smash(c, 4.6, this.forward(), 5) + stage.physics.smash(c.setY(this.root.y + 8), 4.2, this.forward(), 5) > 2) stage.fx.sfx.crack();
        }
        this.attackCd -= dt;
        if (this.attackCd <= 0) {
          this.attackCd = this.enraged ? 2.6 : 4;
          this.t = 0;
          if (dist < 17) {
            this.state = 'slam';
            this.slamAt.copy(player);
            this.horde.telegraph(this.slamAt, 10, 1.3, '#ff3020');
            stage.fx.sfx.warn();
          } else {
            this.state = 'boulder';
            stage.fx.sfx.warn();
          }
        }
        return;
      }
      case 'slam': {
        this.face(this.slamAt, dt, 2);
        const k = Math.min(1, this.t / 1.3);
        A.armL = A.armR = -2.8 * k;
        A.legL = A.legR = 0;
        if (this.t >= 1.3) {
          A.armL = A.armR = -0.8;
          stage.hitStop(0.08);
          stage.blast(this.slamAt, { radius: 10, strength: 12, breakRadius: 3.5, maxBreak: 16, hurtPlayer: 36, fx: 2.3, color: new THREE.Color('#ff7030'), crater: 3.2, depth: 0.7, trees: 9, burn: 3 });
          stage.fx.shock(this.slamAt, new THREE.Color('#ff7030'), 11, 0.5, 0.8);
          this.state = 'recover'; this.t = 0;
        }
        return;
      }
      case 'boulder': {
        this.face(player, dt, 2);
        const k = Math.min(1, this.t / 1.0);
        A.armR = -3.0 * k; A.armL = this.enraged ? 0 : -3.0 * k;
        if (this.t >= 1.0) {
          A.armL = A.armR = -1.0;
          const from = this.root.clone().addScaledVector(this.forward(), 3).setY(this.root.y + this.height + 1.5);
          const target = player.clone();
          this.horde.telegraph(target, 6.5, 2.0, '#ff3020');
          this.horde.shots.lob(from, target, 2.0, { damage: 30, blast: 6.5, size: 1.5, color: '#ff7030', rock: true, big: true });
          stage.fx.sfx.whoosh();
          stage.fx.sfx.boom(1);
          this.state = 'recover'; this.t = 0.2;
        }
        return;
      }
      case 'recover': {
        A.armL = A.armR = -0.9 * Math.max(0, 1 - this.t / 1.0);
        if (this.t >= 1.0) { this.state = 'walk'; this.t = 0; }
        return;
      }
    }
    void s;
  }
}

/** Another mage. Floats, blinks, and throws spells of its own. */
export class Rival extends Enemy {
  private t = 0;
  private attackCd = 2;
  private blinkCd = 4;
  private orbit = Math.random() < 0.5 ? 1 : -1;
  private casting = 0;
  private summoned = false;

  constructor(horde: Horde, x: number, z: number, hp: number, private pace: number) {
    super(horde, 'rival', 1.3, hp, MAGE_PARTS, x, z, 1500, 150);
    this.radius = 1.0;
    this.addBar(2.2);
    this.blinkFx();
  }

  private blinkFx() {
    const fx = this.stage.fx;
    const c = new THREE.Color('#c060ff');
    const at = this.root.clone().setY(this.root.y + 2.5);
    fx.shock(at, c, 2.5, 0.3, 0.9);
    fx.glow.burst(at, 50, 5, c, 0.6, { size: 0.08 });
    fx.sfx.zap();
  }

  private blink() {
    this.blinkFx();
    const player = this.stage.feet;
    const a = Math.random() * Math.PI * 2, r = 14 + Math.random() * 9;
    this.root.x = player.x + Math.cos(a) * r;
    this.root.z = player.z + Math.sin(a) * r;
    const out = Math.hypot(this.root.x, this.root.z) / (PLAY_RADIUS - 2);
    if (out > 1) { this.root.x /= out; this.root.z /= out; }
    this.root.y = this.stage.ground(this.root.x, this.root.z);
    this.orbit = Math.random() < 0.5 ? 1 : -1;
    this.blinkCd = 3.5 + Math.random() * 3;
    this.blinkFx();
  }

  protected hurt(amount: number, kind: string) {
    if (kind === 'cut' || (amount > 20 && Math.random() < 0.5)) this.blinkCd = Math.min(this.blinkCd, 0.15);
    if (!this.summoned && this.hp < this.maxHp * 0.5) {
      this.summoned = true;
      this.horde.announce('The Rival calls for help', '#c060ff');
      for (let i = 0; i < 2; i++) {
        const a = Math.random() * 6.28;
        this.horde.spawn('golem', this.stage.feet.x + Math.cos(a) * 12, this.stage.feet.z + Math.sin(a) * 12);
      }
    }
  }

  protected onDeath() {
    const stage = this.stage;
    stage.hitStop(0.12);
    stage.slowMo(0.4, 1.2);
    stage.fx.explosion(this.pos, 2, new THREE.Color('#c060ff'), false);
    stage.fx.shock(this.pos, new THREE.Color('#c060ff'), 9, 0.6, 0.9);
    stage.fx.sfx.enemyDie();
  }

  protected think(dt: number) {
    const stage = this.stage;
    const player = stage.feet;
    const A = this.angles;
    this.t += dt;
    // hover, bobbing, and circle the player at a distance
    this.lift = 1.7 + Math.sin(this.time * 1.7) * 0.35;
    const dx = this.root.x - player.x, dz = this.root.z - player.z;
    const dist = Math.hypot(dx, dz) || 1;
    const want = 17;
    const tx = -dz / dist * this.orbit, tz = dx / dist * this.orbit;
    const speed = 4.2 * this.pace;
    this.root.x += (tx * speed + (dx / dist) * (want - dist) * 0.9) * dt;
    this.root.z += (tz * speed + (dz / dist) * (want - dist) * 0.9) * dt;
    this.root.y = stage.ground(this.root.x, this.root.z);
    this.face(player, dt, 6);
    A.armL = Math.sin(this.time * 2) * 0.15;
    A.armR = this.casting > 0 ? -1.9 : -0.5 + Math.sin(this.time * 2.3) * 0.1;
    this.casting -= dt;
    if (Math.random() < dt * 6) stage.fx.glow.emit(this.root.clone().setY(this.root.y + this.lift), new THREE.Vector3((Math.random() - 0.5), -1.5, (Math.random() - 0.5)), new THREE.Color('#a050ff'), 0.6, { size: 0.09 });

    this.blinkCd -= dt;
    if (this.blinkCd <= 0) { this.blink(); return; }

    this.attackCd -= dt;
    if (this.attackCd > 0) return;
    this.attackCd = (2.6 + Math.random() * 0.8) / this.pace;
    this.casting = 0.7;
    const staff = this.pos.clone().setY(this.pos.y + 1.2);
    if (Math.random() < 0.6) {
      // a volley of three hex bolts
      for (let i = 0; i < 3; i++) {
        stage.after(i * 0.16, () => {
          if (!this.alive) return;
          const aim = stage.head.clone().setY(stage.head.y - 0.3).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 1.2));
          this.horde.shots.fire(this.pos.clone().setY(this.pos.y + 1.2), aim, 17 * this.pace, { damage: 10, blast: 2.2, size: 0.22, color: '#c060ff' });
          stage.fx.sfx.cast();
        });
      }
      stage.fx.sparks(staff, new THREE.Color('#c060ff'), 20, 3);
    } else {
      // skyfall: marked circles, then lightning
      stage.fx.sfx.warn();
      for (let i = 0; i < 3; i++) {
        const at = player.clone();
        if (i > 0) { const a = Math.random() * 6.28; at.x += Math.cos(a) * 4.5; at.z += Math.sin(a) * 4.5; at.y = stage.ground(at.x, at.z); }
        this.horde.telegraph(at, 3.2, 1.15 + i * 0.12, '#c060ff');
        stage.after(1.15 + i * 0.12, () => {
          if (!this.alive) return;
          const c = new THREE.Color('#d090ff');
          stage.fx.segs.bolt(at.clone().setY(at.y + 60), at, c, 0.3, 0.16);
          stage.blast(at, { radius: 3.3, strength: 6, breakRadius: 1.2, maxBreak: 4, hurtPlayer: 22, fx: 0.9, color: c, smoke: false, burn: 1.4 });
          stage.fx.sfx.thunder();
        });
      }
    }
  }
}

interface ShotOpts { damage: number; blast: number; size: number; color: string; rock?: boolean; big?: boolean }
interface Shot { mesh: THREE.Mesh; vel: THREE.Vector3; gravity: number; life: number; o: ShotOpts; reflected: boolean; held: boolean }
interface Half { mesh: THREE.Mesh; vel: THREE.Vector3; life: number; spin: THREE.Vector3 }
interface Word { sprite: THREE.Sprite; t: number }

/** A shot the player has taken hold of: carry it about, then throw it. */
export interface Caught { readonly alive: boolean; readonly size: number; readonly pos: THREE.Vector3; carry(to: THREE.Vector3, dt: number): void; hurl(vel: THREE.Vector3): void }

/**
 * Things enemies throw: hex bolts that fly straight and boulders that arc.
 * None of it is safe from the player. A blast or a stream breaks a shot in the
 * air, a Cleave drops it in two harmless halves, Repulse and wind turn it
 * around, and Grasp plucks it out of the sky to be thrown back.
 */
export class Shots {
  private list: Shot[] = [];
  private halves: Half[] = [];
  private words: Word[] = [];
  private wordMats = new Map<string, THREE.SpriteMaterial>();
  private geo = new THREE.IcosahedronGeometry(1, 1);
  private halfGeo = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI);
  /** How many shots the player has stopped this fight (for the score). */
  countered = 0;
  constructor(private stage: Stage) {}

  fire(from: THREE.Vector3, to: THREE.Vector3, speed: number, o: ShotOpts) {
    this.add(from, to.clone().sub(from).normalize().multiplyScalar(speed), 0, o);
  }

  /** Throw in an arc that lands on `to` after `time` seconds. */
  lob(from: THREE.Vector3, to: THREE.Vector3, time: number, o: ShotOpts) {
    const g = 9.8;
    const v = to.clone().sub(from).divideScalar(time);
    v.y += 0.5 * g * time;
    this.add(from, v, g, o);
  }

  private material(o: ShotOpts) {
    return o.rock ? new THREE.MeshLambertMaterial({ color: '#6a5a4c', emissive: o.color, emissiveIntensity: 0.5, flatShading: true }) : new THREE.MeshBasicMaterial({ color: o.color, fog: false });
  }

  private add(from: THREE.Vector3, vel: THREE.Vector3, gravity: number, o: ShotOpts) {
    const mesh = new THREE.Mesh(this.geo, this.material(o));
    mesh.position.copy(from);
    mesh.scale.setScalar(o.size);
    this.stage.scene.add(mesh);
    this.list.push({ mesh, vel, gravity, life: 7, o, reflected: false, held: false });
  }

  private remove(s: Shot) {
    this.stage.scene.remove(s.mesh);
    (s.mesh.material as THREE.Material).dispose();
    const i = this.list.indexOf(s);
    if (i >= 0) this.list.splice(i, 1);
  }

  /** A word that rises from where a shot was stopped, so the player knows it was their doing. */
  private say(word: string, at: THREE.Vector3, color: string, size: number) {
    let mat = this.wordMats.get(word);
    if (!mat) {
      const c = document.createElement('canvas');
      c.width = 256; c.height = 64;
      const g = c.getContext('2d')!;
      g.font = '800 44px system-ui, sans-serif';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 8; g.strokeStyle = 'rgba(10,8,20,0.85)';
      g.strokeText(word, 128, 34);
      g.fillStyle = color;
      g.fillText(word, 128, 34);
      mat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false, fog: false });
      this.wordMats.set(word, mat);
    }
    const sprite = new THREE.Sprite(mat.clone());
    const d = Math.max(4, at.distanceTo(this.stage.head));
    sprite.scale.set(d * 0.2, d * 0.05, 1);
    sprite.position.copy(at).y += size + 0.4;
    sprite.renderOrder = 20;
    this.stage.scene.add(sprite);
    this.words.push({ sprite, t: 0 });
  }

  private stopped(s: Shot, word: string) {
    this.countered++;
    this.say(word, s.mesh.position, '#fff3c0', s.o.size);
    this.stage.onHaptic(s.o.big ? 0.9 : 0.5, s.o.big ? 140 : 70);
    if (s.o.big) this.stage.slowMo(0.35, 0.5);
  }

  /** A shot bursts in the air and hurts nobody. */
  private pop(s: Shot) {
    const fx = this.stage.fx, p = s.mesh.position, c = new THREE.Color(s.o.color);
    fx.sparks(p, c, s.o.big ? 90 : 26, s.o.big ? 9 : 5);
    fx.shock(p, c, s.o.size * 4 + 1, 0.35, 0.7);
    if (s.o.rock) fx.debris(p, s.o.big ? 24 : 8, 6, '#6a5a4c', s.o.size * 0.22, 0.4);
    fx.sfx.crack();
    this.stopped(s, 'BROKEN');
    this.remove(s);
  }

  /** Is an enemy shot this close? (The player's own bolts go off against them.) */
  near(p: THREE.Vector3, r: number) {
    for (const s of this.list) if (!s.reflected && !s.held && s.mesh.position.distanceTo(p) < r + s.o.size) return true;
    return false;
  }

  /** A blast, a strike or a zone of the player's reached here: shots inside it break up. */
  disrupt(center: THREE.Vector3, radius: number) {
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      if (s.reflected || s.held || s.mesh.position.distanceTo(center) > radius + s.o.size) continue;
      this.pop(s);
      n++;
    }
    return n;
  }

  /**
   * A stream poured across the sky. Fire, water and sand break what they touch;
   * wind (`turn`) sends it back; a pull (`gather`) drags it to the hand instead.
   */
  sweep(origin: THREE.Vector3, dir: THREE.Vector3, range: number, cos: number, mode: 'break' | 'turn' | 'gather') {
    let n = 0;
    const d = new THREE.Vector3();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      if (s.reflected || s.held) continue;
      d.subVectors(s.mesh.position, origin);
      const dist = d.length();
      if (dist > range + s.o.size) continue;
      const slack = Math.min(0.5, s.o.size / Math.max(1, dist));
      if (dist > 1.2 && d.dot(dir) / dist < cos - slack) continue;
      n++;
      if (mode === 'break') this.pop(s);
      else if (mode === 'gather') {
        // drawn in and held a little way off the palm, where it can hurt nobody
        const to = origin.clone().addScaledVector(dir, 2.2 + s.o.size);
        s.vel.copy(to.sub(s.mesh.position)).multiplyScalar(5);
        if (s.vel.length() > 30) s.vel.setLength(30);
        s.gravity = 0;
        s.life = Math.max(s.life, 2);
      } else {
        this.turn(s, dir);
        this.stopped(s, 'TURNED');
      }
    }
    return n;
  }

  /** A Cleave passed through: each shot it crosses falls in two halves that fizzle out. */
  split(wedge: Wedge, range: number) {
    let n = 0;
    const side = new THREE.Vector3();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i], p = s.mesh.position;
      if (s.reflected || s.held) continue;
      if (p.distanceTo(wedge.origin) > range || Math.abs(wedge.plane.distanceToPoint(p)) > s.o.size + 0.45 || !wedge.contains(p, s.o.size + 0.3)) continue;
      const c = new THREE.Color(s.o.color), fx = this.stage.fx;
      for (const sign of [1, -1]) {
        const mesh = new THREE.Mesh(this.halfGeo, this.material(s.o));
        (mesh.material as THREE.Material).side = THREE.DoubleSide;
        (mesh.material as THREE.Material).transparent = true;
        mesh.position.copy(p).addScaledVector(wedge.normal, sign * s.o.size * 0.15);
        // the flat face of each half looks back at the cut
        mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), side.copy(wedge.normal).multiplyScalar(sign));
        mesh.scale.setScalar(s.o.size);
        this.stage.scene.add(mesh);
        const vel = s.vel.clone().multiplyScalar(0.55).addScaledVector(wedge.normal, sign * (4 + s.o.size * 3));
        this.halves.push({ mesh, vel, life: 1.3, spin: new THREE.Vector3().randomDirection().multiplyScalar(3) });
      }
      fx.bursts.ring(p, wedge.normal, c, s.o.size * 5 + 1.5, 0.4, 0.2, 0.9);
      fx.sparks(p, new THREE.Color('#ffffff'), s.o.big ? 60 : 20, 6);
      fx.sfx.slash();
      this.stopped(s, 'SPLIT');
      this.remove(s);
      n++;
    }
    return n;
  }

  /** Take hold of the shot nearest a line of sight (Grasp). */
  seize(origin: THREE.Vector3, dir: THREE.Vector3, range: number, slack: number): Caught | null {
    let best: Shot | null = null, bestD = Infinity;
    const d = new THREE.Vector3();
    for (const s of this.list) {
      if (s.reflected || s.held) continue;
      d.subVectors(s.mesh.position, origin);
      const along = d.dot(dir);
      if (along < 0 || along > range) continue;
      const off = Math.sqrt(Math.max(0, d.lengthSq() - along * along)) - s.o.size;
      // a shot about to land counts for more than one far away
      const score = off + along * 0.02;
      if (off < slack + along * 0.06 && score < bestD) { bestD = score; best = s; }
    }
    if (!best) return null;
    const s = best, list = this.list, shots = this;
    s.held = true;
    s.gravity = 0;
    s.vel.set(0, 0, 0);
    s.life = 30;
    this.stopped(s, 'CAUGHT');
    return {
      get alive() { return s.held && list.includes(s); },
      size: s.o.size,
      pos: s.mesh.position,
      carry(to, dt) { s.mesh.position.lerp(to, 1 - Math.exp(-dt * 10)); },
      hurl(vel) {
        if (!list.includes(s)) return;
        s.held = false;
        s.reflected = true;
        s.life = 5;
        s.vel.copy(vel);
        s.gravity = s.o.rock ? 4 : 0;
        shots.stage.fx.sfx.whoosh();
      },
    };
  }

  private turn(s: Shot, dir: THREE.Vector3 | null, center?: THREE.Vector3) {
    const speed = Math.max(24, s.vel.length() * 1.6);
    // straight back at the nearest enemy if there is one, else away
    let target: THREE.Vector3 | null = null, best = 60;
    for (const t of this.stage.targets) { const dd = t.pos.distanceTo(s.mesh.position); if (t.alive && dd < best) { best = dd; target = t.pos; } }
    s.vel.copy(target ? target.clone().sub(s.mesh.position).normalize() : dir ?? s.mesh.position.clone().sub(center!).normalize()).multiplyScalar(speed);
    s.gravity = 0;
    s.reflected = true;
    s.life = 4;
  }

  /** Repulse: turn shots around. */
  reflect(center: THREE.Vector3, radius: number, dir: THREE.Vector3 | null) {
    let n = 0;
    for (const s of this.list) {
      if (s.held) continue;
      const d = s.mesh.position.clone().sub(center);
      if (d.length() > radius) continue;
      if (dir && d.normalize().dot(dir) < 0.6) continue;
      this.turn(s, dir, center);
      n++;
    }
    if (n) this.stage.fx.sfx.zap();
  }

  clear() {
    for (const s of this.list) { this.stage.scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); }
    for (const h of this.halves) { this.stage.scene.remove(h.mesh); (h.mesh.material as THREE.Material).dispose(); }
    for (const w of this.words) { this.stage.scene.remove(w.sprite); w.sprite.material.dispose(); }
    this.list.length = this.halves.length = this.words.length = 0;
  }

  update(dt: number, realDt = dt) {
    const stage = this.stage;
    for (let i = this.words.length - 1; i >= 0; i--) {
      const w = this.words[i];
      w.t += realDt;
      w.sprite.position.y += realDt * 0.9;
      w.sprite.material.opacity = Math.min(1, (1.1 - w.t) * 3);
      if (w.t > 1.1) { stage.scene.remove(w.sprite); w.sprite.material.dispose(); this.words.splice(i, 1); }
    }
    if (dt <= 0) return;
    for (let i = this.halves.length - 1; i >= 0; i--) {
      const h = this.halves[i];
      h.life -= dt;
      h.vel.y -= 6 * dt;
      h.mesh.position.addScaledVector(h.vel, dt);
      h.mesh.rotation.x += h.spin.x * dt; h.mesh.rotation.y += h.spin.y * dt;
      h.mesh.scale.multiplyScalar(Math.max(0, 1 - dt * 0.9));
      (h.mesh.material as THREE.Material).opacity = Math.min(1, h.life * 2);
      if (Math.random() < 0.6) stage.fx.glow.emit(h.mesh.position, new THREE.Vector3().randomDirection(), new THREE.Color('#fff0d0'), 0.3, { size: 0.12 });
      if (h.life <= 0 || h.mesh.position.y < stage.ground(h.mesh.position.x, h.mesh.position.z)) {
        stage.fx.sparks(h.mesh.position, new THREE.Color('#ffd9a0'), 10, 3);
        stage.scene.remove(h.mesh); (h.mesh.material as THREE.Material).dispose();
        this.halves.splice(i, 1);
      }
    }
    const step = new THREE.Vector3(), dir = new THREE.Vector3();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      s.life -= dt;
      const p = s.mesh.position;
      const c = new THREE.Color(s.reflected ? '#ffffff' : s.o.color);
      if (s.held) {
        // carried by the player: it only glows and turns
        s.mesh.rotation.y += dt * 3;
        stage.fx.glow.emit(p.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(s.o.size)), new THREE.Vector3(0, 0.6, 0), new THREE.Color('#6dffa0'), 0.4, { size: 0.1 + s.o.size * 0.2 });
        if (s.life <= 0) this.remove(s);
        continue;
      }
      s.vel.y -= s.gravity * dt;
      step.copy(s.vel).multiplyScalar(dt);
      const len = step.length();
      dir.copy(step).divideScalar(len || 1);
      let hit: THREE.Vector3 | null = null;
      const ray = stage.physics.raycast(p, dir, len + s.o.size);
      if (ray && (!ray.piece?.owner || s.reflected)) hit = ray.point;
      p.add(step);
      if (!hit && p.y < stage.ground(p.x, p.z) + s.o.size * 0.5) hit = p.clone();
      if (!hit && !s.reflected) {
        // the player's body: head down to the knees
        const h = stage.head;
        if (Math.hypot(p.x - h.x, p.z - h.z) < 0.45 + s.o.size && p.y < h.y + 0.3 + s.o.size && p.y > stage.feet.y) hit = p.clone();
      }
      if (!hit && s.reflected) {
        for (const t of stage.targets) if (t.alive && t.pos.distanceTo(p) < t.radius + s.o.size + 0.5) { hit = p.clone(); break; }
      }
      if (s.o.rock) {
        s.mesh.rotation.x += dt * 4; s.mesh.rotation.z += dt * 3;
        if (s.o.big) for (let k = 0; k < 3; k++) stage.fx.glow.emit(p.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(s.o.size)), new THREE.Vector3().randomDirection(), new THREE.Color().setHSL(0.04 + Math.random() * 0.06, 1, 0.55), 0.6, { size: s.o.size * 0.9, alpha: 0.6 });
      } else {
        for (let k = 0; k < 2; k++) stage.fx.glow.emit(p.clone().addScaledVector(step, -k / 2), new THREE.Vector3().randomDirection().multiplyScalar(0.5), c, 0.35, { size: s.o.size * 1.1 });
      }
      if (hit || s.life <= 0) {
        this.remove(s); // first, so the blast doesn't find its own shot
        if (hit) {
          stage.blast(hit, {
            radius: s.o.blast, strength: s.o.big ? 10 : 4.5, breakRadius: s.o.big ? 2.2 : 0.7, maxBreak: s.o.big ? 10 : 2, fx: s.o.big ? 1.7 : 0.6, color: c, smoke: !!s.o.rock,
            hurtPlayer: s.reflected ? 0 : s.o.damage * 1.25, damage: s.reflected ? (s.o.big ? 260 : 70) : 0, crater: s.o.big ? 2 : 0, depth: 0.5,
          });
        }
      }
    }
  }
}

interface Mark { ring: THREE.Mesh; fill: THREE.Mesh; t: number; dur: number; radius: number }

/** All the enemies in play, their projectiles and the warning circles they paint on the ground. */
export class Horde {
  readonly list: Enemy[] = [];
  readonly shots: Shots;
  onKill: (e: Enemy) => void = () => {};
  announce: (text: string, color: string) => void = () => {};
  private marks: Mark[] = [];
  private ringGeo = new THREE.RingGeometry(0.94, 1, 56).rotateX(-Math.PI / 2);
  private discGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);

  constructor(readonly stage: Stage) {
    this.shots = new Shots(stage);
    stage.targets = this.list;
    stage.onRepulse = (c, r, d) => this.shots.reflect(c, r, d);
    stage.counters = this.shots;
  }

  get alive() { return this.list.length; }

  /** Difficulty: how much health enemies get, and how fast they think and move. */
  toughness = 1;
  pace = 1;

  spawn(kind: EnemyKind, x: number, z: number, hp?: number, pace = 1): Enemy {
    const e = kind === 'colossus' ? new Colossus(this, x, z, hp) : kind === 'rival' ? new Rival(this, x, z, hp ?? 260, pace) : new Golem(this, x, z, kind === 'brute');
    e.maxHp = Math.round(e.maxHp * this.toughness);
    e.hp = e.maxHp;
    this.list.push(e);
    return e;
  }

  died(e: Enemy) {
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    this.onKill(e);
  }

  /** Keep enemies from standing inside each other. */
  separate(e: Enemy) {
    for (const o of this.list) {
      if (o === e) continue;
      const dx = e.root.x - o.root.x, dz = e.root.z - o.root.z;
      const d = Math.hypot(dx, dz), min = (e.radius + o.radius) * 1.1;
      if (d < min && d > 0.01) { e.root.x += (dx / d) * (min - d) * 0.5; e.root.z += (dz / d) * (min - d) * 0.5; }
    }
  }

  /** Paint a warning circle that fills up over `dur` seconds. */
  telegraph(at: THREE.Vector3, radius: number, dur: number, color: string) {
    const y = this.stage.ground(at.x, at.z) + 0.12;
    const mk = (geo: THREE.BufferGeometry, opacity: number) => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide }));
      m.position.set(at.x, y, at.z);
      m.renderOrder = 4;
      this.stage.scene.add(m);
      return m;
    };
    const ring = mk(this.ringGeo, 0.95), fill = mk(this.discGeo, 0.3);
    ring.scale.setScalar(radius);
    fill.scale.setScalar(0.01);
    this.marks.push({ ring, fill, t: 0, dur, radius });
  }

  clear() {
    for (const e of [...this.list]) e.dispose();
    this.list.length = 0;
    this.shots.clear();
    for (const m of this.marks) this.removeMark(m);
    this.marks.length = 0;
  }

  private removeMark(m: Mark) {
    this.stage.scene.remove(m.ring, m.fill);
    (m.ring.material as THREE.Material).dispose();
    (m.fill.material as THREE.Material).dispose();
  }

  update(dt: number) {
    if (dt <= 0) return;
    for (const e of [...this.list]) e.update(dt * this.pace);
    this.shots.update(dt);
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i];
      m.t += dt;
      if (m.t >= m.dur) { this.removeMark(m); this.marks.splice(i, 1); continue; }
      m.fill.scale.setScalar(m.radius * (m.t / m.dur));
      (m.ring.material as THREE.MeshBasicMaterial).opacity = 0.6 + 0.4 * Math.sin(m.t * 22);
    }
  }
}
