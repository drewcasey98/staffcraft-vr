import type { Den } from './imps';
import * as THREE from 'three';
import { energyMaterial, zoneGeometry } from './energy';
import type { HitKind, Piece, PieceOwner } from './pieces';
import type { Stage, Target } from './stage';
import { PLAY_RADIUS } from './terrain';
import { TILE } from './atlas';
import { Shots, type ShotOpts, type Thrower } from './shots';
import { shapeBox } from './shapes';
import type { Villagers } from './villagers';

/**
 * The things that fight back. Every enemy is built from physics pieces that it
 * moves by hand while alive, so spells hit it like anything else, and when it
 * dies its body simply falls apart into rubble.
 */
export type Swing = 'none' | 'legL' | 'legR' | 'armL' | 'armR' | 'head' | 'hips' | 'kneeL' | 'kneeR' | 'elbowL' | 'elbowR' | 'cape';
/** The limb a joint is part of: what is said about an arm goes for everything below the elbow too. */
const LIMB: Record<Swing, Swing> = { none: 'none', legL: 'legL', legR: 'legR', armL: 'armL', armR: 'armR', head: 'head', hips: 'hips', kneeL: 'legL', kneeR: 'legR', elbowL: 'armL', elbowR: 'armR', cape: 'none' };
type V3 = [number, number, number];
export interface PartDef {
  size: V3; pivot: V3; offset: V3; tile: number; tint?: string; glow?: number; swing: Swing;
  /** Lightens the texture (dark stone is lost against the sky on something this tall). */
  bright?: number;
  /** Turned within the limb it belongs to (radians, x y z). */
  rot?: V3;
  /** The weak point: hits here count for more, and far more once nothing covers it. */
  core?: boolean;
  /** Armour: this part belongs to a plate that has to be broken before what is under it can really be hurt. */
  plate?: string;
  /** For bodies that aren't people (serpents, dragons): which bone it rides on, in place of a pivot and a swing. */
  bone?: number;
  /** What it looks like (shapes.ts), when that is not a box. */
  shape?: string;
  /** For what hangs below an elbow or a knee: where that joint is, from the pivot of the whole limb. `offset` then counts from the joint. */
  joint?: V3;
  /** Fire in the seams: its colour, and how hot. */
  ember?: string; heat?: number;
}
/** A sculpted piece, where its sculptor put it. `by` makes it bigger or smaller, `move` shifts it. */
export function part(shape: string, swing: Swing, pivot: V3, tile: number, o: Partial<PartDef> & { by?: number | V3; move?: V3 } = {}): PartDef {
  const { at, size } = shapeBox(shape), { by = 1, move = [0, 0, 0], ...rest } = o, k = typeof by === 'number' ? [by, by, by] : by;
  at.set(at.x * k[0], at.y * k[1], at.z * k[2]);
  if (o.rot) at.applyEuler(new THREE.Euler(...o.rot));
  return { shape, swing, pivot, tile, size: [size.x * k[0], size.y * k[1], size.z * k[2]], offset: [at.x + move[0], at.y + move[1], at.z + move[2]], ...rest };
}
interface Part { piece: Piece; def: PartDef; tint: THREE.Color; turn: THREE.Quaternion | null }
/** A piece of armour: soaks up hits until it cracks and flies off. */
export interface Plate { hp: number; max: number; stage: number }

export const UP = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const WHITE = new THREE.Color('#ffffff');
const GOLD = new THREE.Color('#ffd24a');
const EMBER = new THREE.Color('#ff7a3a');
const SPARK = new THREE.Color('#9fd8ff'), DROP = new THREE.Color('#8fd0ff');
const FROST = new THREE.Color('#9fe0ff');
const HIP = 0.8; // of the unscaled body
const HURT = new THREE.Color('#ff8a70');

/** The joints of a golem: knees and elbows, from the hip and the shoulder. */
const KNEE: V3 = [0, -0.4, 0], ELBOW: V3 = [0, -0.46, 0];

/** A body of fitted stone with fire in the joints. `kit` is how finely it was cut: "golem", or "titan" for the giants. */
export function golemParts(eye: string, heavy: boolean, o: { kit?: string; tile?: number; bright?: number; heat?: number; shards?: boolean; tint?: string; glow?: number } = {}): PartDef[] {
  const { kit = 'golem', tile = TILE.golem, bright = 1.5, heat = heavy ? 0.9 : 0.55, shards = heavy } = o;
  const skin = { bright, ember: eye, heat, tint: o.tint, glow: o.glow }, hand = heavy ? 1.22 : 1;
  const parts: PartDef[] = [
    part(`${kit}.hips`, 'hips', [0, 0.8, 0], tile, skin),
    part(`${kit}.torso`, 'none', [0, 0.8, 0], tile, skin),
    { shape: 'gem', size: [0.25, 0.25, 0.2], pivot: [0, 0.8, 0], offset: [0, 0.5, 0.27], tile: TILE.glow, tint: eye, glow: 1.5, swing: 'none', core: true },
    part(`${kit}.head`, 'head', [0, 1.66, 0], tile, skin),
  ];
  for (const s of [-1, 1]) {
    const L = s < 0 ? 'L' : 'R', m = s < 0 ? '~' : '', arm = `arm${L}` as Swing, elbow = `elbow${L}` as Swing, leg = `leg${L}` as Swing, knee = `knee${L}` as Swing;
    parts.push(
      { shape: 'eye', size: [0.12, 0.05, 0.07], pivot: [0, 1.66, 0], offset: [s * 0.095, 0.245, 0.175], tile: TILE.glow, tint: eye, glow: 1.7, swing: 'head', rot: [0, s * 0.25, s * 0.14] },
      part(`${m}${kit}.arm`, arm, [s * 0.68, 1.56, 0], tile, skin),
      part(`${m}${kit}.fist`, elbow, [s * 0.68, 1.56, 0], tile, { ...skin, joint: ELBOW, by: hand }),
      part(`${m}${kit}.thigh`, leg, [s * 0.25, 0.8, 0], tile, skin),
      part(`${m}${kit}.shin`, knee, [s * 0.25, 0.8, 0], tile, { ...skin, joint: KNEE }),
    );
    if (shards) parts.push(part(`${m}${kit}.shard`, arm, [s * 0.68, 1.56, 0], tile, { ...skin, heat: heat * 0.6, move: [s * 0.03, 0.17, 0], rot: [0, 0, -s * 0.28] }));
  }
  if (shards) parts.push(part(`${kit}.crag`, 'none', [0, 0.8, 0], tile, { ...skin, heat: heat * 0.6, move: [0, 0.82, -0.3], rot: [-0.5, 0, 0] }));
  return parts;
}

export type BossKind = 'colossus' | 'serpent' | 'dragon' | 'cinder';
/** The village on the table, for whoever comes to rob it. `big` is how large a hand is there, against the usual. */
export interface Board { centre: THREE.Vector3; r: number; low: number; big: number; scale: number; folk: Villagers | null; inside: (x: number, z: number, pad?: number) => boolean; small: boolean }
/** Enemies with a job in a squad (squad.ts). */
export type SquadKind = 'archer' | 'guard' | 'burrower' | 'harrier';
export type EnemyKind = 'golem' | 'brute' | SquadKind | 'rival' | 'ashka' | 'maren' | 'orrin' | 'sael' | 'totem' | 'board' | 'imp' | 'ogre' | 'drake' | 'warden' | BossKind;
/** Where a bone is in the world this frame. */
export interface Bone { p: THREE.Vector3; q: THREE.Quaternion }

export abstract class Enemy implements PieceOwner, Target, Thrower {
  /** Centre of the body (what spells aim at). */
  readonly pos = new THREE.Vector3();
  /** Where the feet are. */
  readonly root = new THREE.Vector3();
  yaw = 0;
  hp: number;
  alive = true;
  radius: number;
  frozen = 0;
  /** Too big to be swept aside or picked up on the table: it has its own ideas about hands (magpie.ts). */
  readonly grand: boolean = false;
  /** Seconds left reeling: it can't act, and everything hurts it twice as much. */
  stun = 0;
  /** Seconds left of moving slowly (a frost lantern shines on it). */
  slowed = 0;
  /** Seconds until a blow it has begun lands on the player (Infinity when there is none): the moment to counter it. */
  strikeIn = Infinity;
  /** How far away that blow can be countered from. */
  strikeReach = 4;
  /**
   * How it arrives when the fight is about it: how long that takes, when its name
   * goes up, and where a second meeting cuts in. Null for those who just turn up.
   */
  readonly entrance: { long: number; name: number; again: number } | null = null;
  /** Seconds into its entrance, or -1 when that is over. Nothing touches it until then. */
  entering = -1;
  private wasIn = 0;
  /** Seconds it will still hold a grudge against whoever hurt it. */
  angry = 0;
  /** Seconds left soaked, and alight. What each does depends on what hits it next. */
  wet = 0;
  lit = 0;
  private burnT = 0;
  /** Seconds before the same combination can go off on it again. */
  private spent = 0;
  parts: Part[] = [];
  /** Takes up its stance without doing anything (to be looked at). */
  sit() { this.pose(0.02); }
  readonly plates = new Map<string, Plate>();
  protected readonly bones: Bone[] = [];
  /** The plates that hide the weak point. */
  protected cover: string[] = [];
  protected limbs: Partial<Record<Swing, number>> = {};
  /** Leaning forward from the hips (radians). */
  protected lean = 0;
  protected angles: Record<Swing, number> = { none: 0, legL: 0, legR: 0, armL: 0, armR: 0, head: 0, hips: 0, kneeL: 0, kneeR: 0, elbowL: 0, elbowR: 0, cape: 0 };
  /** Elbows and knees that hold still at this angle instead of following the limb (an arm that holds a bow). */
  protected stiff: Partial<Record<Swing, number>> = {};
  /** How much its body gives when it moves and when it is hit (0: not at all). */
  protected give = 1;
  /** Where its body leans because of its own weight (x forward, z sideways), how fast that is changing, and how far the shoulders are turned. */
  private readonly sway = { x: 0, z: 0, vx: 0, vz: 0, turn: 0, look: 0 };
  private readonly was = { legL: 0, legR: 0, armL: 0, armR: 0, x: NaN, z: 0, speed: 0, side: 0 };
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
  private leanQ = new THREE.Quaternion();
  private bend = new THREE.Euler();
  private pq = new THREE.Quaternion();
  private pp = new THREE.Vector3();
  private off = new THREE.Vector3();

  constructor(protected horde: Horde, readonly kind: EnemyKind, readonly scale: number, public maxHp: number, defs: PartDef[], x: number, z: number, readonly points: number, protected cutDamage: number) {
    this.hp = maxHp;
    this.radius = 0.9 * scale;
    this.root.set(x, horde.stage.ground(x, z), z);
    const ph = horde.stage.physics;
    for (const def of defs) {
      const tint = new THREE.Color(def.tint ?? '#ffffff').multiplyScalar(def.bright ?? 1);
      const piece = ph.add({
        p: this.root.clone().setY(-50), size: new THREE.Vector3(def.size[0] * scale, def.size[1] * scale, def.size[2] * scale), tile: def.tile, fit: def.tile === TILE.plate, tint, glow: def.glow,
        shape: def.shape, ember: def.ember ? new THREE.Color(def.ember) : undefined, emberK: def.heat, grain: THREE.MathUtils.clamp(1.7 / scale ** 0.75, 0.5, 3.2),
        kind: 'kinematic', temp: true, owner: this, density: 2, uvOff: new THREE.Vector3(Math.random() * 3, Math.random() * 3, Math.random() * 3), frag: def.tile === TILE.cloth || def.tile === TILE.steel, // cloth and iron come away whole
      });
      this.parts.push({ piece, def, tint: tint.clone(), turn: def.rot ? new THREE.Quaternion().setFromEuler(new THREE.Euler(...def.rot)) : null });
    }
  }

  protected get stage() { return this.horde.stage; }
  get height() { return 2.1 * this.scale; }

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
    this.take(this.parts.find((p) => p.piece === piece), damage, kind, at);
  }

  damage(amount: number, kind: string, from?: THREE.Vector3) {
    // a strike that only knows where it came from lands on whatever armour faces it
    this.take(this.plates.size && from ? this.nearest(from) : undefined, amount, kind, from);
  }

  /** A Cleave went through these parts: plates crack, and an unprotected arm comes off. */
  cut(parts: Piece[], at: THREE.Vector3) {
    if (!this.alive || this.cutProof > 0 || this.entering >= 0) return;
    this.cutProof = 0.8;
    const hit = parts.map((p) => this.parts.find((q) => q.piece === p)).filter((p): p is Part => !!p);
    let guarded = false;
    // a blade through ice does what a stone does
    const ice = this.frozen > 0;
    if (ice) { this.bleed((this.react(20, 'impact')) * this.horde.might, 'impact', at); if (!this.alive) return; }
    for (const id of new Set(hit.map((p) => p.def.plate))) if (id && this.plates.has(id)) { guarded = true; this.crack(id, this.cutDamage * this.horde.might); }
    const more = this.prey;
    for (const swing of new Set(hit.map((p) => LIMB[p.def.swing]))) if (this.limbs[swing] !== undefined) this.wound(swing, this.cutDamage * 1.2 * this.horde.might);
    this.bleed(this.cutDamage * this.horde.might * more * (guarded ? 0.5 : 1) * (this.stun > 0 ? 2 : 1), 'cut', at);
  }

  /** What the player's upgrades add against this one, right now. */
  private get prey() {
    const b = this.stage.boons;
    return (this.kind === 'golem' || this.kind === 'imp' ? 1 : 1 + 0.3 * b.n('giant')) * (this.stun > 0 || this.frozen > 0 ? 1 + 0.5 * b.n('crush') : 1);
  }

  private nearest(from: THREE.Vector3) {
    let best: Part | undefined, bd = Infinity;
    for (const p of this.parts) { const d = this.stage.physics.gap(p.piece, from); if (d < bd) { bd = d; best = p; } }
    return best;
  }

  private take(part: Part | undefined, amount: number, kind: string, from?: THREE.Vector3) {
    if (!this.alive || amount <= 0 || this.entering >= 0) return;
    if (kind === 'cut') { if (part) this.cut([part.piece], from ?? this.pos); return; }
    amount = this.react(amount, kind) * this.horde.might * this.resist(this.stage.brand || kind) * this.stage.favour(this.stage.brand || kind, this.pos) * this.prey;
    if (!this.alive) return;
    if (this.wet <= 0 && Math.random() < 0.22 * this.stage.boons.n('ember')) this.lit = Math.max(this.lit, 6);
    if (this.stun > 0) amount *= 2;
    const plate = part?.def.plate;
    if (plate && this.plates.has(plate)) { this.crack(plate, amount); amount *= 0.35; }
    else if (part?.def.core) amount *= this.armored ? 2.6 : 1.6;
    if (part && this.limbs[LIMB[part.def.swing]] !== undefined) this.wound(LIMB[part.def.swing], amount);
    this.bleed(amount, kind, from);
  }

  /**
   * Elements that do more together. Soaked and struck by lightning, alight and
   * caught in a wind, frozen and hit by stone... Returns the damage after that.
   */
  private react(amount: number, kind: string): number {
    const stage = this.stage, fx = stage.fx;
    const brand = stage.brand || (kind === 'bolt' ? 'spark' : kind === 'fire' ? 'fire' : kind === 'impact' ? 'stone' : '');
    const top = () => this.pos.clone().setY(this.root.y + this.lift + this.height * 0.8);
    switch (brand) {
      case 'fire':
        if (this.wet > 0) {
          // the water boils off it
          this.wet = 0;
          if (this.spent > 0) break;
          this.spent = 1;
          this.steam();
          return amount * 1.3 + 15;
        }
        this.lit = Math.max(this.lit, 6);
        break;
      case 'water':
        if (this.lit > 0) { this.lit = 0; this.steam(); amount += 15; }
        this.soak(12);
        break;
      case 'ice': this.lit = 0; break;
      case 'spark': {
        if (this.wet <= 0 || this.spent > 0) break;
        this.spent = 1.6;
        this.wet = Math.max(0, this.wet - 5);
        this.horde.shots.say('ELECTRIFIED', top(), '#a8e0ff', 0.4, 1.4);
        fx.sfx.at(this.pos).thunder();
        for (let i = 0; i < 7; i++) fx.segs.bolt(this.pos.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(this.radius)), this.pos.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(this.radius * 1.2)), SPARK, 0.35, 0.03);
        // it leaps to everyone else who is wet
        const from = this.pos.clone();
        this.horde.list.filter((e) => e !== this && e.alive && e.wet > 0 && e.pos.distanceTo(from) < 16).slice(0, 5).forEach((e, i) => stage.after(0.09 * (i + 1), () => {
          if (!e.alive) return;
          fx.segs.bolt(from, e.pos, SPARK, 0.35, 0.05);
          e.damage(amount * 0.8, 'bolt', from);
        }));
        this.jolt(1.3);
        return amount * 2.2;
      }
      case 'air':
        if (this.lit <= 0 || this.spent > 0) break;
        this.spent = 4;
        this.horde.shots.say('FIRESTORM', top(), '#ffb060', 0.4, 1.4);
        this.horde.onFirestorm(this.pos);
        return amount + 20;
      case 'stone':
        if (this.frozen <= 0) break;
        this.frozen = 0;
        this.horde.shots.say('SHATTERED', top(), '#dff6ff', 0.4, 1.5);
        fx.sfx.at(this.pos).ice(); fx.sfx.at(this.pos).clang();
        fx.debris(this.pos, 26, 9, '#cfefff', 0.14 * Math.sqrt(this.scale), 0.9);
        fx.shock(this.pos, FROST, 2.4 * this.scale, 0.35, 0.8);
        stage.hitStop(0.07);
        return amount * 3 + 70;
    }
    return amount;
  }

  /** Small things are thrown off balance by a jolt; bosses shrug it off. */
  protected jolt(seconds: number) { this.stun = Math.max(this.stun, seconds); this.reeling(); }

  private steam() {
    const fx = this.stage.fx;
    this.horde.shots.say('SCALDED', this.pos.clone().setY(this.root.y + this.lift + this.height * 0.8), '#f0f6ff', 0.4, 1.2);
    fx.sfx.at(this.pos).whoosh();
    for (let i = 0; i < 16; i++) fx.smoke.emit(this.pos.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(this.radius * 0.7)), new THREE.Vector3().randomDirection().multiplyScalar(2).setY(2 + Math.random() * 3), WHITE, 1.2 + Math.random() * 0.8, { size: 0.5 * this.scale, grow: 1.8, alpha: 0.3, drag: 1 });
  }

  /** Drenched: lightning will hurt, and cold will hold for longer. */
  soak(seconds: number) { if (this.alive && this.entering < 0) { this.wet = Math.max(this.wet, seconds); this.lit = 0; } }

  /** How much a kind of damage counts against it. */
  protected resist(_kind: string) { return 1; }

  /** Too big to be held still for long. */
  protected colossal = false;

  /** True for enemies that wear plates at all. */
  protected armored = false;

  protected armor(id: string, hp: number) {
    this.armored = true;
    hp *= this.horde.toughness;
    this.plates.set(id, { hp, max: hp, stage: 0 });
  }

  private crack(id: string, amount: number) {
    const plate = this.plates.get(id);
    if (!plate) return;
    // a plate protecting a limb guards it completely; it glows hotter through its cracks as it goes
    plate.hp -= amount * (1 + 0.6 * this.stage.boons.n('breaker'));
    if (plate.hp <= 0) { this.breakPlate(id, true); return; }
    const stage = plate.hp < plate.max * 0.35 ? 2 : plate.hp < plate.max * 0.7 ? 1 : 0;
    if (stage === plate.stage) return;
    plate.stage = stage;
    for (const p of this.parts) if (p.def.plate === id) {
      p.tint.set(p.def.tint ?? '#ffffff').lerp(EMBER, stage * 0.4);
      this.stage.physics.tint(p.piece, p.tint);
      this.stage.fx.sparks(p.piece.pos, EMBER, 14, 5);
    }
    this.stage.fx.sfx.at(this.pos).crack();
  }

  /** The plate flies off in one piece and lies there as rubble. */
  protected breakPlate(id: string, earned: boolean) {
    if (!this.plates.delete(id)) return;
    const { physics, fx } = this.stage;
    const at = new THREE.Vector3(), v = new THREE.Vector3();
    let n = 0;
    for (const p of this.parts) {
      if (p.def.plate !== id || p.piece.gone) continue;
      at.add(p.piece.pos); n++;
      physics.tint(p.piece, p.tint);
      physics.orphan(p.piece, v.subVectors(p.piece.pos, this.pos).setY(0).normalize().multiplyScalar(5 + Math.random() * 3).setY(4 + Math.random() * 3).clone());
      p.piece.body.setAngvel({ x: Math.random() * 6 - 3, y: Math.random() * 6 - 3, z: Math.random() * 6 - 3 }, true);
      fx.debris(p.piece.pos, 14, 7, '#8a8074', 0.05 * this.scale, 0.5);
      fx.sparks(p.piece.pos, EMBER, 40, 8);
    }
    this.parts = this.parts.filter((p) => p.def.plate !== id);
    if (!n) return;
    at.divideScalar(n);
    fx.sfx.at(at).clang();
    if (!earned) return;
    const bare = this.cover.includes(id) && this.bare;
    this.horde.shots.say(bare ? 'CORE EXPOSED' : 'ARMOR BROKEN', at, '#ffb070', 0.6, 1.3);
    this.stage.hitStop(0.05);
    this.stage.shake(at, 2);
    this.plateBroken(id);
  }

  /** Nothing covers the weak point any more. */
  protected get bare() { return this.armored && !this.cover.some((k) => this.plates.has(k)); }

  protected plateBroken(_id: string) {}

  /** Damage to one limb. Its armour has to go first; then it can be taken off. */
  private wound(swing: Swing, amount: number) {
    if (this.parts.some((p) => LIMB[p.def.swing] === swing && p.def.plate && this.plates.has(p.def.plate))) return;
    this.limbs[swing]! -= amount;
    if (this.limbs[swing]! > 0) return;
    delete this.limbs[swing];
    const part = this.parts.find((p) => p.def.swing === swing);
    if (!part) return;
    const at = part.piece.pos.clone();
    this.shed(swing);
    this.stage.fx.sparks(at, EMBER, 80, 9);
    this.stage.fx.shock(at, EMBER, 1.4 * this.scale, 0.4, 0.8);
    this.stage.fx.sfx.at(at).boom(1.6);
    this.horde.shots.say('SEVERED', at, '#ffb070', 1, 1.6);
    this.stage.hitStop(0.09);
    this.severed(swing);
  }

  protected severed(_swing: Swing) {}

  private bleed(amount: number, kind: string, from?: THREE.Vector3) {
    this.stage.tally.dealt += Math.min(amount, this.hp);
    this.hp -= amount;
    this.flash = 0.12;
    if (from && kind !== 'burn') this.flinch(from, Math.min(amount, 70));
    if (from && (kind === 'blast' || kind === 'impact') && amount > 6) {
      // big hits shove it back
      this.off.subVectors(this.root, from).setY(0);
      const d = this.off.length();
      if (d > 0.01) this.knock.addScaledVector(this.off, (Math.min(amount, 80) * 0.16) / (d * this.scale * this.scale));
    }
    if (this.hp <= 0) this.die(from);
    else this.hurt(amount, kind);
  }

  /** A blow rocks it: away from where it came, less the heavier it is. */
  private flinch(from: THREE.Vector3, force: number) {
    this.off.subVectors(this.root, from).setY(0).normalize();
    const k = (this.give * force * 0.07) / Math.max(0.7, this.scale), s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.sway.vx += (this.off.x * s + this.off.z * c) * k;
    this.sway.vz -= (this.off.x * c - this.off.z * s) * k;
  }

  /** Knocked off balance: drops whatever it was doing and hangs there, wide open. */
  stagger(seconds: number) {
    if (!this.alive) return;
    this.stun = Math.max(this.stun, seconds);
    this.strikeIn = Infinity;
    this.horde.shots.say('STAGGERED', this.pos.clone().setY(this.root.y + this.lift + this.height), '#ffe9a0', 0.4, 1.3);
    this.reeling();
  }

  /** The player countered one of its shots, or a blow, at the last instant. */
  perfected() { this.stagger(2.6); }

  /** Forget the attack in progress (it was knocked out of it). */
  protected reeling() {}

  /** Every frame while it reels. */
  protected reel(dt: number) {
    const A = this.angles, k = Math.min(1, dt * 7);
    A.armL += (0.25 - A.armL) * k; A.armR += (0.25 - A.armR) * k;
    A.head += (0.7 - A.head) * k;
    A.legL += (0.25 - A.legL) * k; A.legR += (-0.25 - A.legR) * k;
    this.lean += (0.35 + Math.sin(this.time * 9) * 0.03 - this.lean) * k;
  }

  freeze(seconds: number) {
    if (this.entering >= 0) return;
    if (this.wet > 0 && this.frozen <= 0) { seconds *= 1.8; this.wet = 0; this.horde.shots.say('FROZEN SOLID', this.pos.clone().setY(this.root.y + this.height), '#bfeaff', 0.4, 1.2); }
    this.lit = 0;
    if (!this.alive) return;
    if (this.colossal) seconds *= 0.3; // cold barely holds the biggest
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
    fx.sfx.at(this.pos).enemyDie();
  }

  /** Drop one group of parts (an arm, the head) while staying alive. */
  protected shed(swing: Swing) {
    const ph = this.stage.physics;
    for (const part of this.parts) {
      if (LIMB[part.def.swing] !== swing || part.piece.gone || part.piece.owner !== this) continue;
      ph.tint(part.piece, part.tint);
      ph.orphan(part.piece, new THREE.Vector3((Math.random() - 0.5) * 4, 3, (Math.random() - 0.5) * 4));
    }
    for (const p of this.parts) if (LIMB[p.def.swing] === swing && p.def.plate) this.plates.delete(p.def.plate);
    this.parts = this.parts.filter((p) => LIMB[p.def.swing] !== swing);
  }

  protected has(swing: Swing) { return this.parts.some((p) => p.def.swing === swing); }

  // --- arriving

  /** Makes an entrance of it. `again`: they have met before, so only the end of it. */
  arrive(again = false) {
    if (!this.entrance) return;
    this.entering = this.wasIn = again ? this.entrance.again : 0;
    if (this.bar) this.bar.visible = false;
    this.enter(this.entering, 0);
  }
  /** Where it is and what it does at this moment of its entrance: worked out from `t` alone, since it can start part of the way in. */
  protected enter(_t: number, _dt: number) {}
  /** The show is over. */
  protected entered() { if (this.bar) this.bar.visible = true; }
  /** True on the one frame in which the entrance passes this moment. */
  protected cue(x: number) { return this.wasIn < x && this.entering >= x; }

  // --- every frame

  protected abstract think(dt: number): void;

  /** Between somebody's fingers: it goes where they do. */
  carried = false;
  private thrown: THREE.Vector3 | null = null;
  get airborne() { return !!this.thrown || !!this.jump; }
  /** How fast it is being knocked along (m/s). */
  get shoved() { return this.knock.length(); }
  private jump: { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number } | null = null;
  /** A great leap to somewhere else. It comes down hard. */
  leap(to: THREE.Vector3) {
    if (!this.alive || this.airborne) return;
    this.jump = { from: this.root.clone(), to: to.clone(), t: 0, dur: 0.7 + this.root.distanceTo(to) / 26 };
    this.reeling(); this.strikeIn = Infinity; this.knock.set(0, 0, 0);
    this.horde.telegraph(to, 1.6 + this.scale * 0.5, this.jump.dur, '#ffb060');
    this.stage.fx.dust(this.root, 2); this.stage.fx.sfx.at(this.root).boom(0.8);
  }
  private bound(dt: number) {
    const j = this.jump!, k = Math.min(1, (j.t += dt) / j.dur), high = 4 + j.from.distanceTo(j.to) * 0.28;
    this.root.lerpVectors(j.from, j.to, k).y += 4 * high * k * (1 - k);
    this.yaw = Math.atan2(j.to.x - j.from.x, j.to.z - j.from.z);
    this.angles.armL = this.angles.armR = -2.6 * Math.sin(k * Math.PI); this.angles.legL = 0.7 * (1 - k); this.angles.legR = -0.7 * (1 - k);
    this.lift = 0;
    if (k < 1) return;
    this.jump = null;
    this.stage.fx.dust(this.root, 3); this.stage.fx.sfx.at(this.root).boom(1.2); this.stage.shake(this.root, 2);
    if (this.stage.feet.distanceTo(this.root) < 1.6 + this.scale * 0.5) this.stage.onHurt(14, this.root);
  }
  /** Small enough to pick up, and all the way out of the ground. */
  get liftable() { return this.alive && !this.carried && !this.thrown && this.lift > -0.3 && this.scale < 3.2; }
  /** Thrown, at this speed (m/s). What the landing does depends on how fast it comes down. */
  hurl(v: THREE.Vector3) { if (!this.alive || this.scale >= 3.2) return; this.thrown = v.clone(); this.reeling(); this.strikeIn = Infinity; }

  /** Arms and legs going, in somebody's hand or in the air. */
  private flail() {
    const A = this.angles, t = this.time * 16;
    A.armL = -2.2 + Math.sin(t) * 0.8; A.armR = -2.2 - Math.sin(t) * 0.8; A.legL = Math.sin(t * 0.9) * 0.7; A.legR = -Math.sin(t * 0.9) * 0.7;
    this.lift = 0;
  }

  /** One step of a throw. The land it falls on may have an edge. */
  private soar(dt: number) {
    const v = this.thrown!, stage = this.stage, edge = this.horde.edge?.(this.root) ?? null;
    v.y -= this.horde.fallRate * dt;
    this.root.addScaledVector(v, dt);
    this.yaw += dt * 7;
    if (edge !== null) { if (this.root.y < edge) { this.thrown = null; this.horde.shots.say('OVER THE EDGE', this.pos.clone().setY(edge + 6), '#ffe07a', 2.4, 1.4); this.die(); } return; }
    const g = stage.ground(this.root.x, this.root.z);
    if (this.root.y > g) return;
    this.root.y = g;
    this.thrown = null;
    const hard = -v.y + Math.hypot(v.x, v.z) * 0.4;
    this.angles.armL = this.angles.armR = this.angles.legL = this.angles.legR = 0;
    if (hard < 25) return;
    stage.fx.dust(this.root, 3); stage.fx.sfx.at(this.root).boom(1);
    stage.physics.smash(this.root.clone().setY(g + 1.5), 2.2, v.clone().normalize(), 8);
    this.damage(hard * 1.7, 'impact');
    if (this.alive) this.stun = Math.max(this.stun, 1.6);
  }

  update(dt: number) {
    if (!this.alive) return;
    this.time += dt;
    this.cutProof -= dt;
    this.spent -= dt;
    this.elements(dt);
    if (!this.alive) return;
    if (this.entering >= 0) {
      dt /= this.horde.pace; // everyone gets the same show
      this.wasIn = this.entering;
      this.entering += dt;
      this.enter(this.entering, dt);
      if (this.entering >= this.entrance!.long) { this.entering = -1; this.entered(); }
      this.pose(dt);
      return;
    }
    if (this.jump) { this.bound(dt); this.pose(dt); return; }
    if (this.carried || this.thrown) {
      this.flail();
      if (this.thrown) this.soar(dt);
      if (this.alive) this.pose(dt);
      return;
    }
    if (this.frozen > 0) {
      this.frozen -= dt;
      if (Math.random() < dt * 8) this.stage.fx.glow.emit(this.pos.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(this.radius)), new THREE.Vector3(0, -0.4, 0), FROST, 0.8, { size: 0.06 });
    } else if (this.stun > 0) {
      this.stun -= dt;
      this.reel(dt);
      // gold motes circle its head for as long as it is open
      const a = this.time * 5, r = 0.45 * this.scale;
      for (const o of [0, 2.1, 4.2]) this.stage.fx.glow.emit(this.off.set(this.root.x + Math.cos(a + o) * r, this.root.y + this.lift + this.height * 1.04, this.root.z + Math.sin(a + o) * r).clone(), new THREE.Vector3(0, 0.3, 0), GOLD, 0.25, { size: 0.07 * Math.sqrt(this.scale) });
    } else {
      this.lean *= Math.max(0, 1 - dt * 5);
      this.slowed -= dt;
      this.think(this.slowed > 0 ? dt * 0.45 : dt);
    }
    if (!this.alive) return;
    // knockback slides off quickly
    if (this.knock.lengthSq() > 0.01) {
      this.root.addScaledVector(this.knock, dt);
      this.knock.multiplyScalar(Math.max(0, 1 - 5 * dt));
    }
    if (this.kind !== 'board') this.horde.keep(this.root, PLAY_RADIUS + 8);
    this.pose(dt);
  }

  /** What being wet or on fire looks like, and what fire costs it. */
  private elements(dt: number) {
    const { fx, terrain } = this.stage;
    if (this.wet <= 0 && terrain.waterDepth(this.root.x, this.root.z) > 0.25 && this.lift < 1) this.soak(3);
    const spot = () => this.pos.clone().add(this.off.randomDirection().multiplyScalar(this.radius * 0.8));
    if (this.wet > 0) {
      this.wet -= dt;
      if (Math.random() < dt * 12) fx.glow.emit(spot(), new THREE.Vector3(0, -0.5, 0), DROP, 0.7, { size: 0.05 + 0.01 * this.scale, gravity: -7 });
    }
    if (this.lit > 0) {
      this.lit -= dt;
      if (Math.random() < dt * 26) fx.flame.emit(spot(), new THREE.Vector3((Math.random() - 0.5) * 0.6, 1.8, (Math.random() - 0.5) * 0.6), EMBER, 0.6, { size: 0.16 * this.scale, grow: 1.2 });
      this.burnT -= dt;
      if (this.burnT <= 0) { this.burnT = 0.5; this.bleed(4 * this.horde.might * (this.stun > 0 ? 2 : 1), 'burn'); }
    }
  }

  /**
   * What a body does without being told: knees and elbows bend as the limbs
   * swing, the shoulders turn against the hips, the weight lags behind.
   */
  private limber(dt: number) {
    const A = this.angles, S = this.sway, W = this.was, clamp = THREE.MathUtils.clamp;
    if (dt <= 0 || this.frozen > 0) return;
    const quick = Math.min(1, dt * 14), slow = Math.min(1, dt * 6);
    const low = this.lift < -0.02 * this.scale && this.lift > -0.6 * this.scale;
    for (const s of ['L', 'R'] as const) {
      const leg = A[`leg${s}`], arm = A[`arm${s}`], lr = clamp((leg - W[`leg${s}`]) / dt, -9, 9), ar = clamp((arm - W[`arm${s}`]) / dt, -12, 12);
      W[`leg${s}`] = leg; W[`arm${s}`] = arm;
      // the leg that is coming forward is the one off the ground, so that knee folds
      const knee = this.stiff[`knee${s}`] ?? 0.1 + Math.max(0, -lr) * 0.3 + Math.max(0, -leg) * (low ? 2 : 0.45);
      // an arm folds as it is raised, and straightens as the blow comes down
      const elbow = this.stiff[`elbow${s}`] ?? -(0.22 + 0.42 * clamp(-arm, 0, 1.4) + Math.max(0, -ar) * 0.05) * (ar > 5 ? 0.25 : 1);
      A[`knee${s}`] += (clamp(knee, 0, 1.7) - A[`knee${s}`]) * quick;
      A[`elbow${s}`] += (clamp(elbow, -1.6, 0.2) - A[`elbow${s}`]) * quick;
    }
    // how fast it is really going, forward and sideways
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    if (!Number.isNaN(W.x)) {
      const vx = clamp((this.root.x - W.x) / dt, -20, 20), vz = clamp((this.root.z - W.z) / dt, -20, 20);
      W.speed += (vx * sin + vz * cos - W.speed) * slow; W.side += (vx * cos - vz * sin - W.side) * slow;
    }
    W.x = this.root.x; W.z = this.root.z;
    const g = this.give / Math.sqrt(this.scale), stride = (A.legR - A.legL) * 0.5;
    const wantX = clamp(W.speed * 0.035, -0.2, 0.2) * g, wantZ = (stride * 0.1 - clamp(W.side * 0.04, -0.2, 0.2)) * this.give;
    // a spring: it overshoots a little when it stops, more slowly the bigger it is
    const k = 90 / Math.max(0.5, this.scale), h = Math.min(dt, 0.033);
    S.vx += ((wantX - S.x) * k - S.vx * Math.sqrt(k) * 0.9) * h; S.vz += ((wantZ - S.z) * k - S.vz * Math.sqrt(k) * 0.9) * h;
    S.x = clamp(S.x + S.vx * h, -0.5, 0.5); S.z = clamp(S.z + S.vz * h, -0.4, 0.4);
    S.turn += (stride * 0.32 * this.give - S.turn) * quick;
    const dx = this.stage.head.x - this.root.x, dz = this.stage.head.z - this.root.z, at = Math.atan2(dx * cos - dz * sin, dx * sin + dz * cos);
    S.look += ((this.stun > 0 || Math.abs(at) > 1.9 ? 0 : clamp(at, -0.75, 0.75)) - S.turn - S.look) * slow * 0.7;
    A.cape += (clamp(0.08 + W.speed * 0.09 / Math.sqrt(this.scale), -0.1, 0.9) + Math.sin(this.time * 2.6) * 0.04 - A.cape) * slow;
  }

  protected pose(dt: number) {
    const ph = this.stage.physics;
    this.q.setFromAxisAngle(UP, this.yaw);
    const s = this.scale;
    const flashing = this.flash > 0;
    this.flash -= dt;
    const tintNow = flashing ? HURT : this.frozen > 0 ? FROST : null;
    const retint = tintNow !== this.tinted;
    this.tinted = tintNow;
    this.limber(dt);
    this.leanQ.setFromEuler(this.bend.set(this.lean + this.sway.x, this.sway.turn, this.sway.z, 'XZY'));
    const breath = Math.sin(this.time * 1.7) * 0.008 * this.give;
    const bare = this.bare;
    for (const { piece, def, tint, turn } of this.parts) {
      if (piece.gone || piece.owner !== this) continue;
      if (def.bone !== undefined) {
        const bone = this.bones[def.bone];
        this.off.set(def.offset[0], def.offset[1], def.offset[2]);
        if (def.core && bare) this.off.y += 0.04 + 0.02 * Math.sin(this.time * 7);
        this.pp.copy(this.off.multiplyScalar(s).applyQuaternion(bone.q)).add(bone.p);
        this.pq.copy(bone.q);
        if (turn) this.pq.multiply(turn);
      } else {
        const limb = LIMB[def.swing], a = this.angles[def.joint ? limb : def.swing];
        if (def.swing === 'head') this.pq.setFromEuler(this.bend.set(a, this.sway.look, 0, 'YXZ')); else this.pq.setFromAxisAngle(X, a);
        this.off.set(def.offset[0], def.offset[1], def.offset[2]);
        if (def.joint) {
          // down the limb to the elbow or the knee, and on from there at its own angle
          this.pp.set(def.joint[0], def.joint[1], def.joint[2]).applyQuaternion(this.pq);
          this.pq.setFromAxisAngle(X, a + this.angles[def.swing]);
          this.off.applyQuaternion(this.pq).add(this.pp);
        } else this.off.applyQuaternion(this.pq);
        this.off.add(this.pp.set(def.pivot[0], def.pivot[1], def.pivot[2]));
        if (limb !== 'legL' && limb !== 'legR' && limb !== 'hips') {
          this.off.y += breath * (def.pivot[1] > 1 ? 1.6 : 1);
          // everything above the hips leans together
          this.off.y -= HIP; this.off.applyQuaternion(this.leanQ).y += HIP;
          this.pq.premultiply(this.leanQ);
        }
        if (def.core && bare) this.off.z += 0.05 + 0.02 * Math.sin(this.time * 7);
        this.off.multiplyScalar(s).applyQuaternion(this.q);
        if (turn) this.pq.multiply(turn);
        this.pp.copy(this.root).add(this.off);
        this.pp.y += this.lift;
        this.pq.premultiply(this.q);
      }
      ph.moveKinematic(piece, this.pp, this.pq);
      if (retint) ph.tint(piece, tintNow && !def.glow ? tintNow : tint);
    }
    this.centre(this.pos);
    if (this.bar && this.barCanvas) {
      this.barSpot(this.bar.position);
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

  protected say(text: string, color: string) { this.horde.announce(text, color); }

  /** Where the middle of it is, for things that aim at it. */
  protected centre(out: THREE.Vector3) { out.copy(this.root).y += this.lift + this.height * 0.55; }
  /** Where its health bar hangs. */
  protected barSpot(out: THREE.Vector3) { out.copy(this.root).y += this.lift + this.height + 1.1 * Math.sqrt(this.scale); }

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

/** Something in the town that a golem would rather have than the player. */
export interface Quarry { at: THREE.Vector3; person: boolean }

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

  /** What it is after, when that is not the player. */
  private quarry: Quarry | null = null;
  private lookT = 0;
  protected hurt(amount: number) { this.angry = 5; if (amount > 14 && this.state === 'walk') this.t = -0.2; }
  protected reeling() { if (this.state !== 'rise') { this.state = 'recover'; this.t = 0.6; } this.lift = 0; }

  protected think(dt: number) {
    const stage = this.stage;
    const s = this.scale;
    this.t += dt;
    const A = this.angles;
    this.angry -= dt; this.lookT -= dt;
    if (this.lookT <= 0) { this.lookT = 0.4; this.quarry = this.horde.quarry(this); }
    const prey = this.quarry, player = prey ? prey.at : stage.feet;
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
        this.walkTo((!prey && this.horde.rank(this)) || player, this.speed, dt);
        this.horde.separate(this);
        this.phase += dt * this.speed * 2.6 / Math.sqrt(s);
        const sw = Math.sin(this.phase);
        A.legL = sw * 0.6; A.legR = -sw * 0.6; A.armL = -sw * 0.45; A.armR = sw * 0.45; A.head = 0;
        this.lift = Math.abs(Math.cos(this.phase)) * 0.06 * s;
        this.smashT -= dt;
        if (this.smashT <= 0) {
          this.smashT = 0.12;
          if (stage.physics.smash(this.pos, 0.95 * s, this.forward(), 3.5) > 0) { stage.fx.dust(this.pos, 1.2); stage.fx.sfx.at(this.pos).crack(); }
        }
        this.throwCd -= dt;
        if (dist < 1.9 * s + (prey && !prey.person ? 1.4 : 0.6)) { this.state = 'windup'; this.t = 0; }
        else if (!prey && dist > 13 && this.throwCd <= 0) { this.state = 'throw'; this.t = 0; this.throwCd = 5 + Math.random() * 5; }
        return;
      }
      case 'windup': {
        this.face(player, dt, 2);
        const k = Math.min(1, this.t / 0.8);
        this.strikeIn = 0.8 - this.t;
        this.strikeReach = 2.6 * s;
        A.armL = A.armR = -2.7 * k;
        A.legL = A.legR = 0;
        if (this.t >= 0.8) {
          A.armL = A.armR = -0.9;
          const at = this.root.clone().addScaledVector(this.forward(), 1.5 * s);
          stage.blast(at, { radius: 2.6 * s, strength: prey ? 11 : 6, breakRadius: prey ? 1.5 : 0.9, maxBreak: prey ? 9 : 3, hurtPlayer: this.kind === 'brute' ? 24 : 12, fx: 0.7 * s, color: new THREE.Color('#c9a56a') });
          this.state = 'recover'; this.t = 0;
          this.strikeIn = Infinity;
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
          this.horde.shots.lob(from, stage.head.clone().setY(stage.feet.y + 0.8), 1.1 + dist / 26, { damage: 14, blast: 2.6, size: 0.3 * s, color: '#c9a56a', rock: true, by: this });
          stage.fx.sfx.at(this.pos).whoosh();
          this.state = 'recover'; this.t = 0.3;
        }
        return;
      }
    }
  }
}

interface Mark { ring: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; t: number; dur: number }

export type { ShotOpts };

/** All the enemies in play, their projectiles and the warning circles they paint on the ground. */
/** 0 before `a`, 1 after `b`, and smoothly from one to the other in between. */
export const ease = (t: number, a: number, b: number) => { const k = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

export class Horde {
  readonly list: Enemy[] = [];
  readonly shots: Shots;
  onKill: (e: Enemy) => void = () => {};
  /** The real room, when that is where the fight is. */
  den: Den | null = null;
  /** The table, when that is where it is. */
  board: Board | null = null;
  /** Where the land ends, if it does: the height something thrown there falls to, or null over solid ground. */
  edge: ((p: THREE.Vector3) => number | null) | null = null;
  /** Walls that they have to stay inside, where there are any. */
  fence: ((p: THREE.Vector3) => void) | null = null;
  /** Holds one of them back at the edge of the land, or at the walls. */
  keep(p: THREE.Vector3, lim: number) {
    if (this.fence) { this.fence(p); return; }
    const r = Math.hypot(p.x, p.z);
    if (r > lim) { p.x *= lim / r; p.z *= lim / r; }
  }
  /** How fast what is thrown comes down (m/s²): everything on the tabletop is tiny, so it falls fast. */
  fallRate = 120;
  /** What this golem should go for (null for the player). */
  quarry: (e: Enemy) => Quarry | null = () => null;
  /** Where this one should stand in its squad's line (null to go its own way). */
  rank: (e: Enemy) => THREE.Vector3 | null = () => null;
  /** Run every frame before the enemies are (the squads' brain). */
  readonly ticks: ((dt: number) => void)[] = [];
  onPerfect: (at: THREE.Vector3) => void = () => {};
  /** Someone alight was caught in a wind. */
  onFirestorm: (at: THREE.Vector3) => void = () => {};
  announce: (text: string, color: string) => void = () => {};
  /** A boss has been hurt enough to fight differently. */
  onTurn: (e: Enemy, phase: number) => void = () => {};
  private marks: Mark[] = [];
  private discGeo = zoneGeometry();

  constructor(readonly stage: Stage) {
    this.shots = new Shots(stage);
    stage.targets = this.list;
    stage.onRepulse = (c, r, d) => this.shots.reflect(c, r, d);
    stage.counters = this.shots;
    this.shots.onPerfect = (at, by) => { this.focus = 6 + 4 * this.stage.boons.n('glow'); if (by?.alive) by.perfected(); this.onPerfect(at); };
    this.shots.parry = (center, reach) => {
      let met = false;
      for (const e of [...this.list]) {
        if (e.strikeIn < 0 || e.strikeIn > this.shots.window || Math.hypot(e.root.x - center.x, e.root.z - center.z) > Math.min(reach, 4) + e.strikeReach + e.radius) continue;
        const at = e.pos.clone().sub(stage.head).setLength(Math.min(3, e.pos.distanceTo(stage.head))).add(stage.head);
        this.shots.perfect(at, e);
        met = true;
      }
      return met;
    };
  }

  get alive() { return this.list.length; }

  /** Difficulty: how much health enemies get, and how fast they think and move. */
  toughness = 1;
  pace = 1;

  /** The hardest setting: bosses bring out everything they have. */
  nightmare = false;
  /** Seconds left of the strength a perfect counter gives. */
  focus = 0;
  /** Set by the game, on top of upgrades. */
  strength = 1;
  /** Everything the player does to enemies is multiplied by this. */
  get might() { return this.strength * (1 + 0.2 * this.stage.boons.n('edge')) * (this.focus > 0 ? 1.5 : 1); }
  /** Bosses live in their own files and register themselves here. */
  static readonly makers: Partial<Record<EnemyKind, (h: Horde, x: number, z: number, hp: number | undefined, pace: number) => Enemy>> = {};

  spawn(kind: EnemyKind, x: number, z: number, hp?: number, pace = 1): Enemy {
    const make = Horde.makers[kind];
    const e = make ? make(this, x, z, hp, pace) : new Golem(this, x, z, kind === 'brute');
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

  /** Takes one away without it counting as beaten. */
  drop(e: Enemy) {
    const i = this.list.indexOf(e);
    if (i >= 0) this.list.splice(i, 1);
    e.dispose();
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
    const ring = new THREE.Mesh(this.discGeo, energyMaterial('zone', color));
    ring.position.set(at.x, y, at.z);
    ring.scale.setScalar(radius);
    ring.renderOrder = 4;
    this.stage.scene.add(ring);
    this.marks.push({ ring, t: 0, dur });
  }

  clear() {
    for (const e of [...this.list]) e.dispose();
    this.list.length = 0;
    this.focus = 0;
    this.shots.clear();
    for (const m of this.marks) this.removeMark(m);
    this.marks.length = 0;
  }

  private removeMark(m: Mark) {
    this.stage.scene.remove(m.ring);
    m.ring.material.dispose();
  }

  update(dt: number) {
    if (dt <= 0) return;
    this.focus = Math.max(0, this.focus - dt);
    for (const fn of this.ticks) fn(dt * this.pace);
    for (const e of [...this.list]) e.update(dt * this.pace);
    this.shots.update(dt);
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i];
      m.t += dt;
      if (m.t >= m.dur) { this.removeMark(m); this.marks.splice(i, 1); continue; }
      m.ring.material.uniforms.uFrom.value.x = m.t / m.dur;
      m.ring.material.uniforms.uK.value = 0.85 + 0.15 * Math.sin(m.t * 18);
    }
  }
}
