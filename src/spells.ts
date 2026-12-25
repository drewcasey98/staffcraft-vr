import * as THREE from 'three';
import type { Stream } from './flow';
import { CLOUD, STREAK } from './effects';
import { dyed, recolor } from './dye';
import { energyMaterial, zoneGeometry } from './energy';
import type { Piece } from './pieces';
import type { Stage } from './stage';
import { Wedge } from './slice';
import type { Caught } from './shots';
import { TILE } from './atlas';

import type { RuneId } from './glyphs';

export type SpellId = 'blaze' | 'repulse' | 'grasp' | 'cleave' | 'storm' | 'starbeam' | 'singularity' | 'meteor' | 'glacier' | 'stasis' | 'restore';

export const SPELLS: { id: SpellId; name: string; color: string; hint: string }[] = [
  { id: 'blaze', name: 'Blaze', color: '#ff8a2a', hint: 'Tap: firebolt. Hold: a great fireball' },
  { id: 'repulse', name: 'Repulse', color: '#e9f2ff', hint: 'Tap: force wave. Hold: shockwave dome' },
  { id: 'grasp', name: 'Grasp', color: '#6dffa0', hint: 'Hold to tear loose and lift, let go to hurl' },
  { id: 'cleave', name: 'Cleave', color: '#ff2d5a', hint: 'Hold and draw a line. It cuts everything' },
  { id: 'storm', name: 'Stormcall', color: '#ffe84a', hint: 'Lightning from the sky. Hold for a storm' },
  { id: 'starbeam', name: 'Starbeam', color: '#3f9bff', hint: 'Hold to charge, release to fire' },
  { id: 'singularity', name: 'Singularity', color: '#a640ff', hint: 'Swallows buildings, then bursts' },
  { id: 'meteor', name: 'Meteor', color: '#ff3a12', hint: 'Calls down a mountain of fire' },
  { id: 'glacier', name: 'Glacier', color: '#6fe6ff', hint: 'A wall of ice spikes that freezes foes' },
  { id: 'stasis', name: 'Stasis', color: '#ff9ae0', hint: 'Stops time for everything but you' },
  { id: 'restore', name: 'Restore', color: '#8fffc8', hint: 'Hold on what is broken. It mends' },
];
const COLOR = Object.fromEntries(SPELLS.map((s) => [s.id, new THREE.Color(s.color)])) as Record<SpellId, THREE.Color>;

/** Where a spell starts and which way it goes. `right` is the hand's sideways axis (it tilts a quick Cleave). */
export interface Aim { origin: THREE.Vector3; dir: THREE.Vector3; right?: THREE.Vector3 }

interface Orb { mesh: THREE.Mesh; vel: THREE.Vector3; age: number; power: number; trail: Stream }
interface Well { group: THREE.Group; pos: THREE.Vector3; vel: THREE.Vector3; t: number; pulling: boolean; tick: number; dome: { hold: boolean; age: number; dur: number } | null }
interface Meteor { mesh: THREE.Group; marker: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; trail: Stream }
interface Fan { mesh: THREE.Mesh; age: number }

const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color('#ffffff');
const WELL_TIME = 3.6;
const STASIS_TIME = 5.5;

/** Runs the ten powers. Input code calls begin/end; the game loop calls update. */
export class Spellbook {
  current = 0;
  /** Grasp: push the held rubble away (+) or pull it closer (-), from the thumbstick. */
  reach = 0;
  /** Seconds of time stop left (0 when time is flowing). */
  stasisLeft = 0;
  private cooldown: Partial<Record<SpellId, number>> = {};
  private time = 0;
  private lastAim: Aim | null = null;

  private charge: { id: SpellId; t: number; sounded: boolean } | null = null;
  private orbs: Orb[] = [];
  private caught: { shot: Caught; dist: number; prev: THREE.Vector3; vel: THREE.Vector3 } | null = null;
  private held: { pieces: Piece[]; offsets: THREE.Vector3[]; dist: number; prev: THREE.Vector3; vel: THREE.Vector3 } | null = null;
  private draw: { origin: THREE.Vector3; dirs: THREE.Vector3[]; right: THREE.Vector3 } | null = null;
  private fans: Fan[] = [];
  private storm: { tick: number; count: number } | null = null;
  private beam: { t: number; dur: number; radius: number; k: number; tick: number; endTick: number } | null = null;
  private beamOuter: THREE.Mesh;
  private beamInner: THREE.Mesh;
  private chargeOrb: THREE.Mesh;
  private wells: Well[] = [];
  private meteors: Meteor[] = [];
  private stasisDome: { hold: boolean; age: number; dur: number } | null = null;

  private orbGeo = new THREE.IcosahedronGeometry(1, 4);
  private rockGeo = meteorGeometry();
  private markerGeo = zoneGeometry();

  constructor(private stage: Stage) {
    const add = (color: string, opacity: number) => {
      const m = new THREE.Mesh(beamGeometry(), energyMaterial('beam', color, opacity));
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 7;
      stage.scene.add(m);
      return m;
    };
    this.beamOuter = add(SPELLS[5].color, 0.62);
    this.beamInner = add('#bfd0ff', 0.5);
    this.chargeOrb = new THREE.Mesh(this.orbGeo, energyMaterial('orb', '#fff', 0.95));
    this.chargeOrb.visible = false;
    this.chargeOrb.renderOrder = 7;
    stage.scene.add(this.chargeOrb);
  }

  /** The colour of magic has changed: what is kept from one cast to the next has to be told. */
  tone() {
    for (const [m, c] of [[this.beamOuter, COLOR.starbeam], [this.beamInner, new THREE.Color('#bfd0ff')]] as const) (m.material as THREE.ShaderMaterial).uniforms.uColor.value.copy(recolor(c, true));
  }

  get spell() { return SPELLS[this.current]; }
  get color() { return COLOR[this.spell.id]; }
  /** True while Grasp is carrying something (the aiming reticle hides then). */
  get holding() { return !!this.held || !!this.caught; }
  get beaming() { return !!this.beam; }
  /** Radius of the landing zone to show on the ground for the selected power. */
  get area() { return this.spell.id === 'meteor' ? 11 : this.spell.id === 'storm' ? 4.5 : this.spell.id === 'singularity' ? 6 : 0; }

  select(i: number) {
    this.end();
    this.current = (i + SPELLS.length) % SPELLS.length;
    this.stage.fx.sfx.click();
  }

  private get fx() { return this.stage.fx; }
  private get physics() { return this.stage.physics; }
  private haptic(s: number, ms: number) { this.stage.onHaptic(s, ms); }

  private ready(id: SpellId, seconds: number) {
    if ((this.cooldown[id] ?? 0) > 0) return false;
    this.cooldown[id] = seconds;
    return true;
  }

  /** Where the aim ray lands: on a piece, a tree or the ground. */
  private aimPoint(aim: Aim, max = 150) {
    const hit = this.physics.raycast(aim.origin, aim.dir, max);
    if (hit) return { point: hit.point, piece: hit.piece, hit: true, distance: hit.distance };
    const p = aim.origin.clone().addScaledVector(aim.dir, max);
    if (aim.dir.y < -0.02) p.copy(aim.origin).addScaledVector(aim.dir, Math.min(max, aim.origin.y / -aim.dir.y));
    else p.y = this.stage.ground(p.x, p.z);
    return { point: p, piece: null, hit: false, distance: aim.origin.distanceTo(p) };
  }

  // ------------------------------------------------------------------ restore

  private mending: { tick: number; did: number } | null = null;
  /** Something was put back together: so many pieces of it. */
  onMend: (pieces: number) => void = () => {};
  /** Which pieces may be put back (on a table, only what belongs on it). */
  mendable: (x: number, z: number) => boolean = () => true;
  /** Restore is held here, whether or not anything is broken. */
  onTend: (at: THREE.Vector3) => void = () => {};
  /** Whatever was broken near where the hand points goes back where it was, from the ground up, a few pieces at a time. */
  private mend(dt: number, aim: Aim) {
    const m = this.mending!, at = this.aimPoint(aim, 90).point, c = COLOR.restore;
    this.fx.glow.emit(new THREE.Vector3(at.x + (Math.random() - 0.5) * 6, at.y + Math.random() * 0.4, at.z + (Math.random() - 0.5) * 6), new THREE.Vector3(0, 2.2, 0), c, 0.9, { size: 0.09, drag: 0.5 });
    if ((m.tick -= dt) > 0) return;
    m.tick = 0.07;
    this.onTend(at);
    const back = this.physics.mend(at, 7, 9, this.mendable);
    for (const b of back) { this.fx.segs.line(b.from, b.to, 0.05, c); this.fx.glow.emit(b.to, new THREE.Vector3(0, 0.6, 0), c, 0.5, { size: 0.12, drag: 1 }); }
    if (back.length) { m.did += back.length; this.fx.sfx.at(back[0].to).click(); this.haptic(0.25, 25); }
  }

  // ------------------------------------------------------------------ input

  /** Trigger pressed / pinch started. */
  begin(aim: Aim) {
    this.lastAim = aim;
    switch (this.spell.id) {
      case 'blaze': this.charge = { id: 'blaze', t: 0, sounded: false }; return;
      case 'repulse': this.charge = { id: 'repulse', t: 0, sounded: false }; return;
      case 'starbeam': if (!this.beam && (this.cooldown.starbeam ?? 0) <= 0) this.charge = { id: 'starbeam', t: 0, sounded: false }; return;
      case 'grasp': return this.grab(aim);
      case 'cleave': {
        if ((this.cooldown.cleave ?? 0) > 0) return;
        const right = (aim.right ?? new THREE.Vector3().crossVectors(aim.dir, UP)).clone();
        this.draw = { origin: aim.origin.clone(), dirs: [aim.dir.clone()], right };
        this.haptic(0.3, 30);
        return;
      }
      case 'storm': if (this.ready('storm', 0.35)) { this.strike(this.aimPoint(aim).point, true); this.storm = { tick: 0.3, count: 0 }; } return;
      case 'singularity': return this.singularity(aim);
      case 'meteor': return this.meteor(aim);
      case 'glacier': return this.glacier(aim);
      case 'stasis': return this.stasis();
      case 'restore': this.mending = { tick: 0, did: 0 }; return;
    }
  }

  /** Trigger released / pinch ended. */
  end() {
    const aim = this.lastAim;
    const ch = this.charge;
    this.charge = null;
    this.chargeOrb.visible = false;
    if (ch && aim) {
      if (ch.id === 'blaze') this.blaze(aim, ch.t);
      else if (ch.id === 'repulse') { if (ch.t < 0.4) this.wave(aim); else this.dome(); }
      else if (ch.id === 'starbeam') this.fireBeam(aim, ch.t);
    }
    if (this.held || this.caught) this.hurl();
    if (this.draw) this.slash();
    if (this.storm) { this.storm = null; this.stage.world.setMood('#000', 0); }
    if (this.mending) { if (this.mending.did) this.onMend(this.mending.did); this.mending = null; }
  }

  /** A spell that was drawn in the air. It asks more of the caster, so it does more. */
  rune(id: RuneId, aim: Aim) {
    this.lastAim = aim;
    const cd = this.cooldown, aside = (yaw: number, pitch = 0): Aim => {
      const right = new THREE.Vector3().crossVectors(aim.dir, UP).normalize();
      return { origin: aim.origin.clone(), dir: aim.dir.clone().applyAxisAngle(UP, yaw).applyAxisAngle(right, pitch).normalize(), right: aim.right?.clone() };
    }, soon = (at: number, f: () => void) => this.stage.after(at, f);
    switch (id) {
      case 'triangle': this.blaze(aim, 1.6); soon(0.12, () => this.blaze(aside(0.17, 0.02), 1.1)); soon(0.24, () => this.blaze(aside(-0.17, 0.02), 1.1)); return;
      case 'bolt': {
        const to = this.aimPoint(aim).point.clone(), foes = this.stage.targets.filter((t) => t.alive && t.pos.distanceTo(to) < 22).slice(0, 6);
        for (let i = 0; i < 8; i++) soon(i * 0.17, () => {
          const foe = i ? foes[(i - 1) % Math.max(1, foes.length)] : null, a = i * 2.4, r = i ? 3 + i * 0.8 : 0, p = foe?.alive ? foe.pos.clone() : to.clone().add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
          if (!foe && i) p.y = this.stage.ground(p.x, p.z);
          this.strike(p, i === 0);
          if (i === 7) this.stage.world.setMood('#000', 0);
        });
        return;
      }
      case 'star': [[0, 0], [0.24, 0.02], [-0.24, 0.02]].forEach(([y, p], i) => soon(i * 0.45, () => { cd.meteor = 0; this.meteor(aside(y, p), 3); })); return;
      case 'spiral': cd.singularity = 0; this.singularity(aim); return;
      case 'fang': for (const s of [-1, 1]) soon(s < 0 ? 0 : 0.14, () => { cd.cleave = 0; this.draw = { origin: aim.origin.clone(), dirs: [aside(-0.5 * s, 0.42).dir, aside(0.04 * s, -0.2).dir], right: aim.right?.clone() ?? new THREE.Vector3(1, 0, 0) }; this.slash(); }); return;
      case 'peaks': [0, 0.5, -0.5].forEach((y, i) => soon(i * 0.12, () => { cd.glacier = 0; this.glacier(aside(y)); })); return;
      case 'circle': for (let i = 0; i < 3; i++) soon(i * 0.9, () => { cd.repulse = 0; this.dome(); }); return;
      case 'eight': cd.stasis = 0; this.stasis(); return;
    }
  }

  /** An open-palm shove (hand tracking) always casts the force wave. */
  palmPush(aim: Aim) { this.wave(aim); }

  /** Clears everything in flight (used when the village is rebuilt or a mode starts). */
  reset() {
    this.charge = null;
    this.draw = null;
    this.storm = null;
    this.held = null;
    this.caught = null;
    this.chargeOrb.visible = false;
    const scene = this.stage.scene;
    for (const o of this.orbs) { scene.remove(o.mesh); o.trail.dispose(); }
    for (const w of this.wells) { scene.remove(w.group); if (w.dome) w.dome.hold = false; }
    for (const m of this.meteors) { scene.remove(m.mesh, m.marker); (m.marker.material as THREE.Material).dispose(); m.trail.dispose(); }
    for (const f of this.fans) { scene.remove(f.mesh); f.mesh.geometry.dispose(); (f.mesh.material as THREE.Material).dispose(); }
    this.orbs.length = this.wells.length = this.meteors.length = this.fans.length = 0;
    this.stopBeam();
    this.endStasis(true);
    this.stage.world.setMood('#000', 0);
    this.cooldown = {};
  }

  // ------------------------------------------------------------------ Blaze

  private blaze(aim: Aim, held: number) {
    const power = held < 0.35 ? 0 : THREE.MathUtils.clamp((held - 0.35) / 1.25, 0.15, 1);
    if (power === 0 && !this.ready('blaze', 0.16)) return;
    const mesh = new THREE.Mesh(this.orbGeo, energyMaterial('orb', '#ff8420'));
    mesh.position.copy(aim.origin);
    mesh.scale.setScalar(power ? 0.35 + power * 0.75 : 0.11);
    this.stage.scene.add(mesh);
    const rr = power ? 0.3 + power * 0.7 : 0.07;
    // the fire streams back off it in two winding tails
    const trail = this.fx.flows.stream({ style: 'fire', life: power ? 0.3 : 0.14, radius: rr * 1.1, grow: 0.3, strands: 2, spread: rr * 1.3, twist: power ? 1.2 : 2.4, gravity: -1.5, fade: 1, points: 18, sides: 5 });
    this.orbs.push({ mesh, vel: aim.dir.clone().multiplyScalar(power ? 34 : 58), age: 0, power, trail });
    this.fx.sparks(aim.origin, COLOR.blaze, power ? 60 : 14, power ? 5 : 2);
    if (power) { this.fx.bursts.ring(aim.origin, aim.dir, COLOR.blaze, 1.6 + power, 0.3); this.fx.sfx.whoosh(); }
    this.fx.sfx.cast();
    this.haptic(0.4 + power * 0.6, 40 + power * 120);
  }

  private blazeHit(at: THREE.Vector3, k: number) {
    this.stage.brand = 'fire';
    const hot = new THREE.Color('#ff7a1a');
    if (k === 0) {
      this.stage.blast(at, { radius: 4.4, strength: 8.5, breakRadius: 1.7, maxBreak: 10, damage: 36, fx: 1.15, color: hot, burn: 1.6, trees: 1.3 });
      if (Math.random() < 0.6) this.fx.fire(at, 0.7, 3.5);
      this.haptic(0.8, 90);
      return;
    }
    this.stage.hitStop(0.05 + 0.05 * k);
    this.stage.blast(at, {
      radius: 8 + 6 * k, strength: 11 + 5 * k, breakRadius: 3 + 2.5 * k, maxBreak: Math.round(22 + 26 * k), damage: 90 + 80 * k, fx: 2.2 + 1.6 * k, color: hot,
      burn: 4.5 + 4 * k, trees: 4.5 + 4 * k, crater: k > 0.55 ? 2.2 + 2 * k : 0, depth: 0.55,
    });
    this.fx.shock(at, hot, 9 + 8 * k, 0.6, 0.6);
    for (let i = 0; i < 4 + Math.round(k * 5); i++) {
      const a = Math.random() * 6.28, r = Math.random() * (3 + 4 * k);
      const p = new THREE.Vector3(at.x + Math.cos(a) * r, 0, at.z + Math.sin(a) * r);
      p.y = this.stage.ground(p.x, p.z);
      this.fx.fire(p, 0.9 + Math.random() * 0.8, 5 + Math.random() * 6);
    }
    this.haptic(1, 250);
  }

  // ------------------------------------------------------------------ Repulse

  private wave(aim: Aim) {
    if (!this.ready('repulse', 0.45)) return;
    const c = COLOR.repulse;
    this.stage.brand = 'air';
    this.physics.push(aim.origin, aim.dir, 22, 34, 15, 30);
    this.stage.brand = '';
    this.stage.onRepulse(aim.origin, 22, aim.dir);
    for (let i = 0; i < 6; i++) {
      this.stage.after(i * 0.035, () => this.fx.bursts.ring(aim.origin.clone().addScaledVector(aim.dir, 0.5 + i * 2.6), aim.dir, c, 2 + i * 2.1, 0.5, 0.1, 0.42 - i * 0.04));
    }
    const v = new THREE.Vector3();
    for (let i = 0; i < 130; i++) {
      v.randomDirection().multiplyScalar(3).addScaledVector(aim.dir, 12 + Math.random() * 16);
      this.fx.glow.emit(aim.origin, v, c, 0.8, { drag: 1.3, size: 0.09 });
    }
    // the wave ploughs along the ground: grass flattens, dust kicks up, trees in the way go over
    for (let d = 3; d < 20; d += 2.4) {
      const p = aim.origin.clone().addScaledVector(aim.dir, d);
      const g = this.stage.ground(p.x, p.z);
      if (p.y - g < 3.5) {
        p.y = g + 0.2;
        this.fx.dust(p, 1.8);
        if (d > 5 && d < 16) for (const t of this.stage.world.blast(p, 2.2)) this.physics.removeTree(t);
      }
    }
    this.stage.terrain.ripple(aim.origin.clone().addScaledVector(aim.dir, 2), 1.4);
    this.fx.sfx.whoosh();
    this.fx.sfx.boom(1.2);
    this.stage.hitStop(0.04);
    this.haptic(0.9, 110);
  }

  private dome() {
    if (!this.ready('repulse', 0.9)) return;
    const c = COLOR.repulse;
    const at = this.stage.feet.clone().setY(this.stage.feet.y + 1);
    this.stage.hitStop(0.08);
    this.stage.brand = 'air';
    this.physics.explode(at, 19, 16, { release: 12.5, damage: 50, lift: 0.75 });
    this.stage.brand = '';
    this.stage.onRepulse(at, 19, null);
    for (const t of this.stage.world.blast(at, 9.5)) this.physics.removeTree(t);
    this.stage.terrain.ripple(at, 2.2);
    this.fx.shock(at, c, 19, 0.7, 0.7);
    this.fx.shock(at, c, 9, 0.35, 0.5);
    this.fx.bursts.ring(at.clone().setY(this.stage.feet.y + 0.25), UP, c, 19, 0.7, 0.1, 0.45);
    for (let a = 0; a < 6.28; a += 0.35) {
      for (const r of [3, 7, 11]) this.fx.dust(new THREE.Vector3(at.x + Math.cos(a) * r, this.stage.ground(at.x + Math.cos(a) * r, at.z + Math.sin(a) * r) + 0.2, at.z + Math.sin(a) * r), 2.2);
    }
    this.fx.glow.burst(at, 120, 26, c, 0.7, { size: 0.045, drag: 1.2, shape: STREAK });
    this.fx.flash(at, c, 3);
    this.fx.sfx.boom(2.6);
    this.fx.sfx.whoosh();
    this.haptic(1, 300);
  }

  // ------------------------------------------------------------------ Grasp

  private grab(aim: Aim) {
    // something an enemy threw comes first: pluck it out of the air
    const caught = this.stage.counters?.seize(aim.origin, aim.dir, 70, 1.6) ?? null;
    if (caught) {
      this.caught = { shot: caught, dist: THREE.MathUtils.clamp(caught.pos.distanceTo(aim.origin), 3, 14), prev: caught.pos.clone(), vel: new THREE.Vector3() };
      this.fx.shock(caught.pos, COLOR.grasp, 2 + caught.size * 3, 0.3, 0.8);
      this.fx.sfx.grab();
      this.haptic(1, 120);
      return;
    }
    const hit = this.aimPoint(aim, 60);
    const pieces = this.physics.nearest(hit.point, 2.3, 16, (p) => !p.owner && p.mass < 30);
    if (pieces.length === 0) { this.haptic(0.1, 20); return; }
    const offsets: THREE.Vector3[] = [];
    for (const p of pieces) {
      this.physics.release(p);
      p.body.setGravityScale(0, true);
      p.body.wakeUp();
      offsets.push(new THREE.Vector3().randomDirection().multiplyScalar(0.5 + Math.random() * (0.5 + pieces.length * 0.07)));
    }
    const target = aim.origin.clone().addScaledVector(aim.dir, hit.distance);
    this.held = { pieces, offsets, dist: Math.max(2.5, hit.distance), prev: target, vel: new THREE.Vector3() };
    this.fx.sparks(hit.point, COLOR.grasp, 50, 3);
    this.fx.shock(hit.point, COLOR.grasp, 2.6, 0.3, 0.7);
    this.fx.dust(hit.point, 2);
    this.fx.sfx.grab();
    this.fx.sfx.crack();
    this.haptic(0.7, 80);
  }

  private hurl() {
    const cg = this.caught;
    this.caught = null;
    if (cg && cg.shot.alive) {
      const dir = this.lastAim ? this.lastAim.dir : new THREE.Vector3(0, 0, -1);
      const swing = cg.vel.clone();
      if (swing.length() > 25) swing.setLength(25);
      cg.shot.hurl(dir.clone().multiplyScalar(42).add(swing));
      this.fx.bursts.ring(cg.shot.pos, dir, COLOR.grasp, 3, 0.3);
      this.haptic(1, 120);
    }
    const h = this.held;
    this.held = null;
    if (!h) return;
    const aim = this.lastAim;
    const dir = aim ? aim.dir : new THREE.Vector3(0, 0, -1);
    // a flick of the wrist adds to the throw
    const swing = h.vel.clone();
    if (swing.length() > 25) swing.setLength(25);
    for (const p of h.pieces) {
      if (p.gone || p.kind !== 'dynamic') continue;
      p.body.setGravityScale(1, true);
      p.body.setLinvel({ x: dir.x * 30 + swing.x, y: dir.y * 30 + swing.y + 1.5, z: dir.z * 30 + swing.z }, true);
      p.thrown = this.physics.time;
    }
    this.fx.sfx.whoosh();
    this.haptic(0.9, 100);
  }

  private updateGrasp(dt: number, aim: Aim | null) {
    const cg = this.caught;
    if (cg) {
      if (!cg.shot.alive) this.caught = null;
      else if (!aim) this.hurl();
      else {
        // drawn in to arm's reach, then it follows the hand
        cg.dist = THREE.MathUtils.clamp(cg.dist + this.reach * 12 * dt - Math.max(0, cg.dist - 4.5 - cg.shot.size * 2) * 3 * dt, 2.5, 45);
        const to = aim.origin.clone().addScaledVector(aim.dir, cg.dist);
        if (dt > 0) cg.vel.lerp(to.clone().sub(cg.prev).divideScalar(dt), 0.3);
        cg.prev.copy(to);
        cg.shot.carry(to, dt);
        this.fx.segs.line(aim.origin, cg.shot.pos, 0.012, COLOR.grasp);
      }
      return;
    }
    const h = this.held;
    if (!h) return;
    if (!aim) { this.hurl(); return; }
    h.dist = THREE.MathUtils.clamp(h.dist + this.reach * 12 * dt, 2, 45);
    const target = aim.origin.clone().addScaledVector(aim.dir, h.dist);
    if (dt > 0) h.vel.lerp(target.clone().sub(h.prev).divideScalar(dt), 0.3);
    h.prev.copy(target);
    const c = COLOR.grasp;
    const spin = new THREE.Quaternion().setFromAxisAngle(UP, this.time * 0.9);
    const want = new THREE.Vector3();
    let alive = 0;
    h.pieces.forEach((p, i) => {
      if (p.gone || p.kind !== 'dynamic') return;
      alive++;
      want.copy(h.offsets[i]).applyQuaternion(spin).add(target).sub(p.pos).multiplyScalar(9);
      if (want.length() > 32) want.setLength(32);
      p.body.setLinvel(want, true);
      if (Math.random() < 0.08) this.fx.glow.emit(p.pos, new THREE.Vector3().randomDirection().multiplyScalar(0.6), c, 0.5, { size: 0.07 });
    });
    if (alive === 0) { this.held = null; return; }
    // a wavering tether from hand to the floating rubble
    let prev = aim.origin.clone();
    const side = new THREE.Vector3().crossVectors(aim.dir, UP).normalize();
    for (let i = 1; i <= 10; i++) {
      const f = i / 10;
      const q = aim.origin.clone().lerp(target, f);
      const wob = Math.sin(f * Math.PI) * 0.12;
      q.addScaledVector(side, Math.sin(this.time * 9 + f * 9) * wob).addScaledVector(UP, Math.cos(this.time * 7 + f * 11) * wob);
      this.fx.segs.line(prev, q, 0.012, c);
      prev = q;
    }
  }

  // ------------------------------------------------------------------ Cleave

  private updateDraw(aim: Aim | null) {
    const d = this.draw;
    if (!d || !aim) return;
    const last = d.dirs[d.dirs.length - 1];
    if (last.angleTo(aim.dir) > 0.03 && d.dirs.length < 120) d.dirs.push(aim.dir.clone());
    // show the stroke hanging in the air, and the edge it will cut along
    const c = COLOR.cleave;
    const R = 7;
    for (let i = 1; i < d.dirs.length; i++) {
      this.fx.segs.line(d.origin.clone().addScaledVector(d.dirs[i - 1], R), d.origin.clone().addScaledVector(d.dirs[i], R), 0.03, c);
    }
    const tip = d.origin.clone().addScaledVector(aim.dir, R);
    this.fx.segs.line(d.origin.clone().addScaledVector(d.dirs[0], R), tip, 0.012, WHITE);
    if (Math.random() < 0.6) this.fx.glow.emit(tip, new THREE.Vector3().randomDirection().multiplyScalar(0.8), c, 0.4, { size: 0.09 });
  }

  private slash() {
    const d = this.draw;
    this.draw = null;
    if (!d || !this.ready('cleave', 0.5)) return;
    let a = d.dirs[0].clone();
    let b = d.dirs[d.dirs.length - 1].clone();
    if (a.angleTo(b) < 0.07) {
      // a tap: a wide slash in the plane of the hand, so tilting the wrist tilts the cut
      const right = d.right.clone().addScaledVector(b, -d.right.dot(b)).normalize();
      a = b.clone().addScaledVector(right, -0.42).normalize();
      b = b.clone().addScaledVector(right, 0.42).normalize();
    }
    const wedge = new Wedge(d.origin, a, b, 0.05);
    const c = COLOR.cleave;
    const stage = this.stage;

    // the flash of the blade: a fan of light out to the horizon
    const N = 24;
    const pos = new Float32Array((N + 2) * 3);
    const idx: number[] = [];
    pos.set([d.origin.x, d.origin.y, d.origin.z], 0);
    const p = new THREE.Vector3();
    for (let i = 0; i <= N; i++) {
      p.copy(d.origin).addScaledVector(wedge.dirAt(i / N), 900);
      pos.set([p.x, p.y, p.z], (i + 1) * 3);
      if (i < N) idx.push(0, i + 1, i + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(idx);
    const fan = new THREE.Mesh(geo, energyMaterial('blade', c, 0.75));
    fan.material.uniforms.uFrom.value.copy(d.origin);
    fan.frustumCulled = false;
    fan.renderOrder = 7;
    stage.scene.add(fan);
    this.fans.push({ mesh: fan, age: 0 });
    for (const R of [3, 8, 20, 50, 130, 320, 700]) {
      let prev = d.origin.clone().addScaledVector(a, R);
      for (let i = 1; i <= 10; i++) {
        const q = d.origin.clone().addScaledVector(wedge.dirAt(i / 10), R);
        this.fx.segs.timedLine(prev, q, R * 0.006 + 0.01, WHITE, 0.45);
        this.fx.segs.timedLine(prev, q, R * 0.02 + 0.02, c, 0.35);
        prev = q;
      }
    }

    const res = stage.cleave(wedge, 170, 170);
    stage.hitStop(0.16);

    // sparks where things were cut
    res.cuts.slice(0, 50).forEach((at) => { this.fx.sparks(at, c, 6, 4); if (Math.random() < 0.3) this.fx.dust(at, 1.5); });
    for (const at of res.trees) { this.fx.sparks(at, c, 14, 4); this.fx.debris(at, 5, 4, '#d8b27a', 0.12); }

    // a gash where the cut meets the ground
    const hits: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const dir = wedge.dirAt(i / 16);
      if (dir.y > -0.015) continue;
      const dist = (d.origin.y - stage.feet.y) / -dir.y;
      if (dist < 110) hits.push(d.origin.clone().addScaledVector(dir, dist));
    }
    if (hits.length >= 2) {
      const h0 = hits[0], h1 = hits[hits.length - 1];
      this.fx.scar(h0, h1, 1.0);
      const steps = Math.min(30, Math.ceil(h0.distanceTo(h1) / 1.5));
      for (let i = 0; i <= steps; i++) {
        p.lerpVectors(h0, h1, i / steps);
        p.y = stage.ground(p.x, p.z) + 0.1;
        this.fx.sparks(p, c, 5, 4);
        if (i % 2 === 0) this.fx.dust(p, 1.6);
        if (i % 3 === 0) stage.terrain.burn(p, 0.9, 0.7);
      }
      stage.terrain.ripple(p.lerpVectors(h0, h1, 0.5), 1.2);
    }

    this.fx.sfx.blade();
    this.fx.flash(d.origin.clone().addScaledVector(wedge.dirAt(0.5), 4), c, 2);
    if (res.mountains > 0) {
      stage.after(0.25, () => { this.fx.sfx.boom(4); this.fx.sfx.rumble(6, 0.8); });
      stage.world.setMood('#ff2d5a', 0.3, 1.2);
      stage.after(0.5, () => stage.world.setMood('#000', 0));
    } else if (res.cuts.length > 8 || res.released > 8) stage.after(0.2, () => this.fx.sfx.rumble(2, 0.5));
    this.haptic(1, 200);
  }

  // ------------------------------------------------------------------ Stormcall

  private strike(at: THREE.Vector3, first: boolean) {
    const c = COLOR.storm;
    const blue = new THREE.Color('#7fa8ff');
    const from = at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 40, 95, (Math.random() - 0.5) * 40));
    this.fx.segs.lightning(from, at, blue, 0.11, 0.34);
    this.stage.brand = 'spark';
    this.stage.nature.shock(at);
    this.stage.blast(at, { radius: 4.8, strength: 9.5, breakRadius: 1.7, maxBreak: 8, damage: 60, fx: 0.9, color: c, burn: 1.8, trees: 1.6, smoke: false });
    this.fx.bursts.ring(at.clone().setY(at.y + 0.15), UP, blue, 6, 0.4);
    this.fx.glow.burst(at, 70, 14, c, 0.7, { gravity: -8, size: 0.06, drag: 0.6, shape: STREAK });
    this.fx.sfx.thunder();
    if (first) { this.stage.hitStop(0.05); this.stage.world.setMood('#141c30', 0.72, 0.55); }
    // arcs leap to nearby enemies, or failing that, crackle across the rubble
    const near = this.stage.targets.filter((t) => t.alive && t.pos.distanceTo(at) < 13).slice(0, 4);
    near.forEach((t, i) => this.stage.after(0.05 * (i + 1), () => {
      this.fx.segs.bolt(at.clone().setY(at.y + 0.5), t.pos, c, 0.25, 0.05);
      this.fx.sparks(t.pos, c, 30, 5);
      t.damage(30, 'bolt', at);
      this.fx.sfx.zap();
    }));
    if (near.length === 0) {
      let from2 = at.clone();
      const links = this.physics.nearest(at, 7, 30, (p) => p.kind === 'dynamic' && p.pos.distanceTo(at) > 1.5).filter((_, i) => i % 6 === 0).slice(0, 4);
      links.forEach((p, i) => this.stage.after(0.05 * (i + 1), () => { this.fx.segs.bolt(from2, p.pos, c, 0.2, 0.03); this.fx.sparks(p.pos, c, 12, 4); from2 = p.pos.clone(); }));
    }
    this.haptic(1, 120);
  }

  private updateStorm(dt: number, aim: Aim | null) {
    const s = this.storm;
    if (!s) return;
    if (!aim || s.count >= 16) { this.storm = null; this.stage.world.setMood('#000', 0); this.cooldown.storm = 1.2; return; }
    s.tick -= dt;
    if (s.tick > 0) return;
    s.tick = 0.2;
    s.count++;
    const centre = this.aimPoint(aim).point;
    const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 6.5;
    const p = new THREE.Vector3(centre.x + Math.cos(a) * r, 0, centre.z + Math.sin(a) * r);
    p.y = this.stage.ground(p.x, p.z);
    this.strike(s.count % 3 === 0 ? centre : p, false);
    // the storm brings its rain: the ground is soaked and fires under it go out
    this.stage.nature.wet(p, 5.5);
    this.stage.nature.gust(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), 8);
  }

  // ------------------------------------------------------------------ Starbeam

  /** Whatever was being gathered comes to nothing. */
  drop() { this.charge = null; this.chargeOrb.visible = false; this.draw = null; }

  /** Where a starbeam let go of by both hands is pointing, for as long as it lasts: it follows them, not the wand. */
  steer: Aim | null = null;
  /** A starbeam from between the hands. `k`, 0 to 1, is how much light had gathered there. */
  beamFrom(aim: Aim, k: number) {
    this.stopBeam();
    this.steer = aim;
    this.fireBeam(aim, 0.3 + 1.3 * k);
    this.beam!.dur += 0.5;
  }

  private fireBeam(aim: Aim, held: number) {
    if (held < 0.3) { this.fx.sparks(aim.origin, COLOR.starbeam, 12, 2); return; }
    const k = THREE.MathUtils.clamp((held - 0.3) / 1.3, 0, 1);
    this.beam = { t: 0, dur: 1.3 + 1.3 * k, radius: 0.45 + 1.15 * k, k, tick: 0, endTick: 0 };
    this.beamOuter.visible = this.beamInner.visible = true;
    this.fx.sfx.beam(true);
    this.fx.sfx.boom(1.5 + k * 2);
    this.fx.bursts.ring(aim.origin.clone().addScaledVector(aim.dir, 1.5), aim.dir, COLOR.starbeam, 3 + k * 4, 0.4, 0.1, 0.6);
    this.fx.bursts.ring(aim.origin.clone().addScaledVector(aim.dir, 5), aim.dir, COLOR.starbeam, 5 + k * 6, 0.55, 0.1, 0.45);
    this.stage.hitStop(0.05);
    this.stage.terrain.ripple(this.stage.feet, 1 + k);
    this.haptic(1, 200);
  }

  private stopBeam() {
    if (!this.beam) return;
    this.beam = null;
    this.steer = null;
    this.beamOuter.visible = this.beamInner.visible = false;
    this.fx.sfx.beam(false);
    this.cooldown.starbeam = 0.8;
  }

  private updateBeam(dt: number, aim: Aim | null) {
    const b = this.beam;
    if (!b) return;
    b.t += dt;
    if (!aim || b.t > b.dur) { this.stopBeam(); return; }
    const c = COLOR.starbeam;
    const stage = this.stage;
    // the beam pierces everything and stops only at the ground
    let len = 170;
    const p = new THREE.Vector3();
    for (let d = 1.5; d < 170; d += 1.5) {
      p.copy(aim.origin).addScaledVector(aim.dir, d);
      if (p.y < stage.ground(p.x, p.z)) { len = d; break; }
    }
    const end = aim.origin.clone().addScaledVector(aim.dir, len);
    const fade = Math.min(1, (b.dur - b.t) / 0.25) * Math.min(1, b.t / 0.08);
    const r = b.radius * fade * (1 + Math.sin(this.time * 50) * 0.07);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, aim.dir);
    for (const [mesh, k] of [[this.beamOuter, 1], [this.beamInner, 0.5]] as [THREE.Mesh, number][]) {
      mesh.position.copy(aim.origin);
      mesh.quaternion.copy(q);
      mesh.scale.set(r * k, 1, r * k);
      setBeamLength(mesh.geometry, len);
    }
    this.fx.segs.line(aim.origin, end, r * 1.5, c.clone().multiplyScalar(0.22));
    this.fx.glow.emit(aim.origin.clone().addScaledVector(aim.dir, 0.25), new THREE.Vector3(), WHITE, 0.07, { size: 0.3 + 0.2 * b.k });
    // energy spiralling along the beam
    for (let i = 0; i < 7; i++) {
      const d = Math.random() * Math.min(len, 60);
      const off = new THREE.Vector3().randomDirection().multiplyScalar(r * 1.3);
      this.fx.glow.emit(p.copy(aim.origin).addScaledVector(aim.dir, d).add(off), off.multiplyScalar(1.5).addScaledVector(aim.dir, 25), i % 2 ? c : WHITE, 0.35, { size: 0.05, drag: 0.4, shape: STREAK });
    }
    if (len < 170) {
      this.fx.glow.emit(end, new THREE.Vector3(), WHITE, 0.08, { size: 0.5 * b.radius + 0.4, alpha: 0.5 });
      this.fx.glow.burst(end, 8, 12, c, 0.6, { gravity: -6, size: 0.08, drag: 0.5 });
    }
    b.tick -= dt;
    if (b.tick <= 0) {
      b.tick = 0.07;
      this.haptic(0.6, 60);
      this.stage.brand = 'fire';
      this.physics.beam(aim.origin, aim.dir, len, b.radius, 14, 9 + 9 * b.k, 5);
      for (const t of stage.world.trees) {
        if (!t.alive) continue;
        p.set(t.x - aim.origin.x, 0, t.z - aim.origin.z);
        const along = p.x * aim.dir.x + p.z * aim.dir.z;
        if (along < 0 || along > len) continue;
        const y = aim.origin.y + aim.dir.y * along;
        if (y > t.height || Math.hypot(p.x - aim.dir.x * along, p.z - aim.dir.z * along) > b.radius + 0.6) continue;
        for (const tree of stage.world.blast(new THREE.Vector3(t.x, 0, t.z), 0.5)) this.physics.removeTree(tree);
      }
    }
    b.endTick -= dt;
    if (b.endTick <= 0 && len < 170) {
      b.endTick = 0.22;
      stage.blast(end, { radius: 3.5 + 2.5 * b.k, strength: 8, breakRadius: 1.4, maxBreak: 4, damage: 20, fx: 0.8 + 0.5 * b.k, color: c, burn: 1.5 + b.k, smoke: false });
    }
  }

  // ------------------------------------------------------------------ Singularity

  private singularity(aim: Aim) {
    if (!this.ready('singularity', 5)) return;
    const c = COLOR.singularity;
    const group = new THREE.Group();
    const core = new THREE.Mesh(this.orbGeo, new THREE.MeshBasicMaterial({ color: '#05000a', fog: false }));
    const rim = new THREE.Mesh(this.orbGeo, new THREE.MeshBasicMaterial({ color: dyed(c), transparent: true, opacity: 0.5, side: THREE.BackSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    rim.scale.setScalar(1.25);
    const disc = new THREE.Mesh(new THREE.RingGeometry(1.0, 3.2, 40, 2), energyMaterial('disc', c));
    disc.rotation.x = -Math.PI / 2 + 0.25;
    group.add(core, rim, disc);
    group.scale.setScalar(0.16);
    group.position.copy(aim.origin);
    this.stage.scene.add(group);
    this.wells.push({ group, pos: aim.origin.clone(), vel: aim.dir.clone().multiplyScalar(22), t: 0, pulling: false, tick: 0, dome: null });
    this.fx.sfx.cast();
    this.haptic(0.6, 80);
  }

  private updateWells(dt: number) {
    const c = COLOR.singularity;
    const stage = this.stage;
    for (let i = this.wells.length - 1; i >= 0; i--) {
      const w = this.wells[i];
      w.t += dt;
      if (!w.pulling) {
        const step = w.vel.clone().multiplyScalar(dt);
        const len = step.length();
        const hit = len > 0 ? this.physics.raycast(w.pos, step.clone().divideScalar(len), len + 0.5) : null;
        if (hit || w.t > 1.3) {
          w.pulling = true;
          w.t = 0;
          w.pos.y = Math.max(w.pos.y, stage.ground(w.pos.x, w.pos.z) + 2.6); // hover so things can swirl underneath
          this.fx.sfx.wellStart();
          this.fx.bursts.ring(w.pos, UP, c, 0.3, 0.6, 11);
          w.dome = this.fx.domes.add(w.pos, c.clone().multiplyScalar(0.7), 9, 2.5, WELL_TIME, 0.55, 0.02);
          stage.world.setMood('#12041f', 0.6, 0.7);
        } else w.pos.add(step);
        this.fx.glow.emit(w.pos, new THREE.Vector3().randomDirection().multiplyScalar(0.3), c, 0.5, { size: 0.14 });
      } else {
        const k = w.t / WELL_TIME;
        this.physics.attract(w.pos, 15, 20 + k * 16, dt, 3 + 7 * k, 5);
        w.group.scale.setScalar(0.3 + k * 1.0 + Math.sin(this.time * 30) * 0.02);
        w.group.rotation.y += dt * 5;
        // matter spiralling inward
        for (let n = 0; n < 8; n++) {
          const a = Math.random() * Math.PI * 2;
          const r = 3 + Math.random() * 8;
          const p = w.pos.clone().add(new THREE.Vector3(Math.cos(a) * r, (Math.random() - 0.5) * 4, Math.sin(a) * r));
          const v = w.pos.clone().sub(p).multiplyScalar(1.5).add(new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(5));
          this.fx.glow.emit(p, v, n % 3 ? c : WHITE, 0.6, { size: 0.045, drag: 0, shape: STREAK });
        }
        if (Math.random() < dt * 5) this.fx.bursts.ring(w.pos, UP, c, 0.3, 0.5, 7 + Math.random() * 5);
        w.tick -= dt;
        if (w.tick <= 0) {
          w.tick = 0.25;
          stage.strike(w.pos, 9, 9, 'pull');
          stage.terrain.ripple(w.pos, 0.6);
          // the meadow is torn out by the roots and the ground sags toward it
          stage.terrain.clearGrass(w.pos.x, w.pos.z, 2.5 + 7 * k);
          stage.terrain.dig(new THREE.Vector3(w.pos.x, 0, w.pos.z), 3 + 5 * k, 0.12);
          stage.nature.douse(w.pos, 3 + 6 * k, false);
          for (const t of stage.world.blast(w.pos, 2 + 5 * k)) this.physics.removeTree(t);
        }
        this.haptic(0.15 + k * 0.5, 20);
        if (w.t >= WELL_TIME) {
          stage.hitStop(0.12);
          stage.slowMo(0.5, 0.7);
          this.fx.bursts.sphere(w.pos, WHITE, 5, 0.05, 0.14);
          stage.blast(w.pos, { radius: 17, strength: 17, breakRadius: 6, maxBreak: 46, damage: 170, fx: 3.2, color: c, trees: 9, crater: 4.6, depth: 1.6, smoke: false });
          this.fx.shock(w.pos, c, 20, 0.8, 0.9);
          this.fx.shock(w.pos, WHITE, 10, 0.4, 0.9);
          stage.world.setMood('#000', 0);
          this.haptic(1, 300);
          stage.scene.remove(w.group);
          this.wells.splice(i, 1);
          continue;
        }
      }
      w.group.position.copy(w.pos);
    }
  }

  // ------------------------------------------------------------------ Meteor

  private meteor(aim: Aim, most = 2) {
    if (this.meteors.length >= most || !this.ready('meteor', 2.5)) return;
    const stage = this.stage;
    const to = this.aimPoint(aim).point.clone();
    to.y = stage.ground(to.x, to.z);
    // it comes in over the player's shoulder so its whole fall is in view
    const look = aim.dir.clone().setY(0).normalize();
    const side = new THREE.Vector3(-look.z, 0, look.x);
    const from = to.clone().addScaledVector(look, -140).addScaledVector(side, 90 * (Math.random() < 0.5 ? -1 : 1)).setY(300);
    const group = new THREE.Group();
    const rock = new THREE.Mesh(this.rockGeo, energyMaterial('magma', '#ff6a14'));
    const shell = new THREE.Mesh(this.orbGeo, energyMaterial('wrap', '#ff6a18', 1.1));
    shell.scale.setScalar(1.35);
    group.add(rock, shell);
    group.scale.setScalar(5.5);
    group.position.copy(from);
    const marker = new THREE.Mesh(this.markerGeo, energyMaterial('zone', COLOR.meteor));
    marker.position.copy(to).setY(to.y + 0.3);
    marker.scale.setScalar(11);
    stage.scene.add(group, marker);
    const dur = 2.9;
    const trail = this.fx.flows.stream({ style: 'fire', life: 0.7, radius: 4.5, grow: 0.35, strands: 3, spread: 5, twist: 0.12, spin: 2, fade: 1, points: 22, sides: 6 });
    this.meteors.push({ mesh: group, marker, from, to, t: 0, dur, trail });
    stage.world.setMood('#a8260e', 0.78, 0.8);
    this.fx.sfx.meteorFall(dur);
    this.fx.sfx.rumble(dur, 0.4);
    this.haptic(0.5, 200);
  }

  private updateMeteors(dt: number) {
    const hot = COLOR.meteor;
    const stage = this.stage;
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.t += dt;
      const k = Math.min(1, m.t / m.dur);
      const prev = m.mesh.position.clone();
      m.mesh.position.lerpVectors(m.from, m.to, k * k * (0.5 + 0.5 * k)); // accelerates as it falls
      m.mesh.rotation.x += dt * 2.2;
      m.mesh.rotation.z += dt * 1.4;
      m.marker.rotation.y += dt * 2;
      const mark = (m.marker.material as THREE.ShaderMaterial).uniforms;
      mark.uK.value = 0.75 + 0.25 * Math.sin(this.time * (8 + 14 * k));
      mark.uFrom.value.x = k * k;
      // a long burning tail
      const trail = prev.clone().sub(m.mesh.position);
      const gap = trail.length();
      for (let n = 0; n < 10; n++) {
        const p = m.mesh.position.clone().addScaledVector(trail, Math.random() * Math.max(1, 14 / Math.max(gap, 0.5))).add(new THREE.Vector3().randomDirection().multiplyScalar(3.5));
        const fire = new THREE.Color().setHSL(0.02 + Math.random() * 0.08, 1, 0.55);
        if (n < 5) this.fx.flame.emit(p, new THREE.Vector3().randomDirection().multiplyScalar(3), fire, 0.6 + Math.random() * 0.7, { size: 5.5, grow: 0.6, alpha: 0.85, drag: 0.5, shape: CLOUD });
      }
      m.trail.feed(m.mesh.position);
      this.fx.glowAt(m.mesh.position, hot, 5);
      if (Math.random() < 0.8) this.fx.smoke.emit(prev, new THREE.Vector3().randomDirection().multiplyScalar(2), new THREE.Color('#2a2420'), 3, { size: 7, grow: 1.4, alpha: 0.4, drag: 0.4 });
      // the air ahead of it flattens the grass
      if (k > 0.75 && Math.random() < dt * 8) stage.terrain.ripple(m.to, 0.8);
      this.haptic(0.1 + k * 0.5, 20);
      if (k >= 1) {
        stage.scene.remove(m.mesh, m.marker);
        (m.marker.material as THREE.Material).dispose();
        m.trail.stop();
        this.meteors.splice(i, 1);
        this.impact(m.to);
      }
    }
    void hot;
  }

  private impact(at: THREE.Vector3) {
    const stage = this.stage;
    const hot = COLOR.meteor;
    stage.brand = 'fire';
    stage.hitStop(0.22);
    stage.slowMo(0.4, 1.5);
    stage.blast(at, { radius: 27, strength: 18, breakRadius: 10.5, maxBreak: 60, damage: 450, fx: 0, crater: 10, depth: 2.4, burn: 17, trees: 28, lift: 0.75, vaporize: 6.5 });
    this.fx.cataclysm(at, 7, hot);
    // a second, wider wave rolls out across the village
    stage.after(0.12, () => {
      this.physics.explode(at, 42, 7, { release: 20, lift: 0.5, damage: 40 });
      for (const t of stage.world.blast(at, 36)) this.physics.removeTree(t);
      stage.terrain.ripple(at, 2.2);
      this.fx.shock(at, new THREE.Color('#ffd0a0'), 45, 1.4, 0.5);
    });
    for (let i = 0; i < 13; i++) {
      const a = Math.random() * 6.28, r = 3 + Math.random() * 13;
      const p = new THREE.Vector3(at.x + Math.cos(a) * r, 0, at.z + Math.sin(a) * r);
      p.y = stage.ground(p.x, p.z);
      this.fx.fire(p, 1 + Math.random() * 1.4, 7 + Math.random() * 8);
    }
    this.fx.fire(at.clone().setY(stage.ground(at.x, at.z)), 3, 12);
    stage.world.setMood('#ffc890', 0.85, 1.7);
    stage.after(0.25, () => stage.world.setMood('#70200c', 0.45, 0.85));
    stage.after(2.2, () => { if (this.meteors.length === 0) stage.world.setMood('#000', 0); });
    this.fx.sfx.rumble(5, 0.9);
    this.haptic(1, 500);
  }

  // ------------------------------------------------------------------ Glacier

  private glacier(aim: Aim) {
    if (!this.ready('glacier', 0.9)) return;
    const stage = this.stage;
    const c = COLOR.glacier;
    const target = this.aimPoint(aim, 60).point;
    const start = stage.feet.clone();
    const dir = target.clone().sub(start).setY(0);
    const length = THREE.MathUtils.clamp(dir.length(), 9, 36);
    dir.normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const n = Math.round(length / 2.1);
    const tint = new THREE.Color('#dff6ff');
    const spike = (base: THREE.Vector3, lean: THREE.Vector3, w: number, h: number) => {
      const axis = UP.clone().add(lean).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(UP, axis).multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.random() * 3));
      const piece = this.physics.add({
        p: base.clone().addScaledVector(axis, h / 2 - 0.6), q, size: new THREE.Vector3(w, h, w), tile: TILE.ice, glow: 0.45, tint, density: 0.9, kind: 'fixed', temp: true, frag: false,
        uvOff: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
      });
      // the ice shatters by itself after a while
      stage.after(6.5 + Math.random() * 2.5, () => {
        if (piece.gone) return;
        this.fx.debris(piece.pos, 8, 4, '#bfeaff', 0.16);
        for (const f of this.physics.fracture(piece)) f.body.setLinvel({ x: (Math.random() - 0.5) * 3, y: Math.random() * 2, z: (Math.random() - 0.5) * 3 }, true);
      });
    };
    for (let i = 1; i <= n; i++) {
      stage.after(i * 0.04, () => {
        const last = i === n;
        const p = start.clone().addScaledVector(dir, i * 2.1).addScaledVector(side, (Math.random() - 0.5) * 1.2);
        p.y = stage.ground(p.x, p.z);
        // throw whatever is here up and out of the way, then the ice comes through
        stage.brand = 'ice';
        this.physics.explode(p.clone().setY(p.y + 0.4), last ? 6 : 3, last ? 9 : 6.5, { breakRadius: last ? 2 : 0.9, maxBreak: last ? 8 : 2, damage: last ? 60 : 28, lift: 1.4, spare: TILE.ice });
        for (const t of stage.targets) if (t.alive && t.pos.distanceTo(p) < (last ? 6 : 3.2) + t.radius) t.freeze?.(4.5);
        for (const t of stage.world.blast(p, last ? 3 : 1.4)) this.physics.removeTree(t);
        const grow = 0.6 + (i / n) * 0.7;
        const lean = dir.clone().multiplyScalar(0.35);
        if (last) {
          spike(p, new THREE.Vector3(), 1.5, 7.5);
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * 6.28 + Math.random() * 0.4;
            const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
            spike(p.clone().addScaledVector(out, 1.2), out.multiplyScalar(0.55), 0.9 + Math.random() * 0.4, 4 + Math.random() * 2);
          }
          this.fx.shock(p, c, 8, 0.5, 0.9);
          stage.terrain.ripple(p, 1.6);
          stage.hitStop(0.06);
        } else {
          spike(p, lean.clone().addScaledVector(side, (Math.random() - 0.5) * 0.3), 0.75 * grow, 3.6 * grow + Math.random());
          spike(p.clone().addScaledVector(side, 0.7), lean.clone().addScaledVector(side, 0.45), 0.5 * grow, 2.2 * grow);
          spike(p.clone().addScaledVector(side, -0.7), lean.clone().addScaledVector(side, -0.45), 0.5 * grow, 2.2 * grow);
        }
        // frost runs out over the ground and the water, and nothing burns where it has been
        stage.terrain.frost(p, last ? 11 : 3.6, 1);
        stage.nature.douse(p, last ? 11 : 3.6);
        this.fx.debris(p.clone().setY(p.y + 0.5), last ? 30 : 7, last ? 9 : 5, '#cfefff', 0.14, 1.2);
        this.fx.glow.burst(p.clone().setY(p.y + 1), last ? 80 : 14, last ? 10 : 5, c, 0.7, { size: 0.08, gravity: -3 });
        for (let k = 0; k < (last ? 12 : 3); k++) {
          this.fx.smoke.emit(p.clone().setY(p.y + 0.5 + Math.random() * 2), new THREE.Vector3().randomDirection().multiplyScalar(1.5), new THREE.Color('#e8f8ff'), 1.4 + Math.random(), { size: 1.2, grow: 1.6, alpha: 0.22, drag: 1.2 });
        }
        this.fx.flash(p, c, last ? 3 : 0.8);
        if (i % 2 === 1 || last) this.fx.sfx.ice();
        if (last) this.fx.sfx.boom(1.6);
        stage.shake(p, last ? 2 : 0.7);
      });
    }
    this.fx.sfx.ice();
    this.fx.bursts.ring(start.clone().setY(start.y + 0.2), UP, c, 3, 0.4);
    this.haptic(0.8, 120);
  }

  // ------------------------------------------------------------------ Stasis

  private stasis() {
    if (this.stasisLeft > 0 || !this.ready('stasis', STASIS_TIME + 7)) return;
    const stage = this.stage;
    const c = COLOR.stasis;
    stage.frozen = true;
    this.stasisLeft = STASIS_TIME;
    const at = stage.head.clone();
    this.fx.shock(at, c, 70, 0.9, 1);
    this.stasisDome = this.fx.domes.add(at, c.clone().multiplyScalar(0.6), 2, 55, 0.9, 0.3, 0.015);
    this.stasisDome.hold = true;
    stage.world.setMood('#2a2440', 0.82, 0.6);
    this.fx.sfx.timeStop();
    this.fx.glow.burst(at, 160, 30, c, 1.2, { size: 0.1, drag: 2 });
    this.haptic(1, 300);
  }

  private endStasis(silent = false) {
    if (this.stasisLeft <= 0 && !this.stage.frozen) return;
    this.stasisLeft = 0;
    this.stage.frozen = false;
    if (this.stasisDome) { this.stasisDome.hold = false; this.stasisDome.age = this.stasisDome.dur; this.stasisDome = null; }
    this.stage.world.setMood('#000', 0);
    if (silent) return;
    this.fx.sfx.timeResume();
    this.fx.shock(this.stage.head, COLOR.stasis, 40, 0.6, 0.7);
    this.stage.terrain.ripple(this.stage.feet, 1.5);
    this.haptic(0.8, 150);
  }

  // ------------------------------------------------------------------ per-frame

  /** Called every frame with the current aim of the casting hand (if any). */
  update(dt: number, aim: Aim | null) {
    this.time += dt;
    if (aim) this.lastAim = aim;
    if (this.mending && aim) this.mend(dt, aim);
    for (const k in this.cooldown) this.cooldown[k as SpellId]! -= dt * (1 + 0.25 * this.stage.boons.n('quick'));

    if (this.stasisLeft > 0) {
      const before = Math.ceil(this.stasisLeft);
      this.stasisLeft -= dt;
      if (Math.ceil(this.stasisLeft) !== before) this.fx.sfx.tick();
      // motes hang in the still air
      if (Math.random() < 0.5) {
        const p = this.stage.head.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(3 + Math.random() * 14));
        this.fx.glow.emit(p, new THREE.Vector3(), COLOR.stasis, 1.5, { size: 0.05, drag: 0 });
      }
      if (this.stasisLeft <= 0) this.endStasis();
    }

    this.updateCharge(dt, aim);
    this.updateGrasp(dt, aim);
    this.updateDraw(aim);
    this.updateStorm(dt, aim);
    this.updateBeam(dt, this.steer ?? aim);
    this.updateOrbs(dt);
    this.updateWells(dt);
    this.updateMeteors(dt);
    for (let i = this.fans.length - 1; i >= 0; i--) {
      const f = this.fans[i];
      f.age += dt;
      const k = f.age / 0.4;
      if (k >= 1) {
        this.stage.scene.remove(f.mesh);
        f.mesh.geometry.dispose();
        (f.mesh.material as THREE.Material).dispose();
        this.fans.splice(i, 1);
      } else (f.mesh.material as THREE.ShaderMaterial).uniforms.uK.value = 0.75 * (1 - k) * (1 - k);
    }
  }

  /** Energy gathering at the hand while a power is held. */
  private updateCharge(dt: number, aim: Aim | null) {
    const ch = this.charge;
    if (!ch) return;
    if (!aim) { this.charge = null; this.chargeOrb.visible = false; return; }
    ch.t += dt;
    const start = ch.id === 'repulse' ? 0.4 : ch.id === 'starbeam' ? 0.3 : 0.35;
    if (ch.t < start) return;
    const span = ch.id === 'repulse' ? 0.5 : ch.id === 'starbeam' ? 1.3 : 1.25;
    const k = Math.min(1, (ch.t - start) / span);
    if (!ch.sounded) { ch.sounded = true; this.fx.sfx.charge(span); }
    const c = COLOR[ch.id];
    const size = ch.id === 'repulse' ? 0.2 : 0.1 + k * (ch.id === 'starbeam' ? 0.2 : 0.24);
    const at = aim.origin.clone().addScaledVector(aim.dir, size * 1.25 + 0.14);
    this.chargeOrb.visible = true;
    this.chargeOrb.position.copy(at);
    this.chargeOrb.scale.setScalar(size * (1 + Math.sin(this.time * 40) * 0.06));
    (this.chargeOrb.material as THREE.ShaderMaterial).uniforms.uColor.value.copy(dyed(c)).lerp(WHITE, 0.08 * k).multiplyScalar(ch.id === 'repulse' ? 0.42 : 1);
    for (let i = 0; i < 4; i++) {
      const off = new THREE.Vector3().randomDirection().multiplyScalar(size + 0.5 + k);
      this.fx.glow.emit(at.clone().add(off), off.multiplyScalar(-6), c, 0.16, { size: 0.07, drag: 0 });
    }
    // fire held in the hand burns upward, off the whole of the ball
    if (ch.id === 'blaze') for (let i = 0; i < 2; i++) {
      const off = new THREE.Vector3().randomDirection().multiplyScalar(size * 0.6);
      this.fx.flame.emit(at.clone().add(off), new THREE.Vector3(off.x, 0.7 + size * 2, off.z), new THREE.Color().setHSL(0.03 + Math.random() * 0.06, 1, 0.5), 0.3 + size * 0.4, { size: size * 1.5, gravity: 0.6, alpha: 0.7 });
    }
    if (ch.id === 'repulse' && Math.random() < 0.12) this.fx.bursts.ring(this.stage.feet.clone().setY(this.stage.feet.y + 0.2), UP, c.clone().multiplyScalar(0.3), 0.5, 0.4, 4 + k * 3);
    this.haptic(0.1 + k * 0.4, 20);
    if (k >= 1 && Math.random() < 0.15) this.fx.sparks(at, WHITE, 3, 2);
  }

  private updateOrbs(dt: number) {
    const step = new THREE.Vector3();
    for (let i = this.orbs.length - 1; i >= 0; i--) {
      const o = this.orbs[i];
      o.age += dt;
      step.copy(o.vel).multiplyScalar(dt);
      const len = step.length();
      if (len < 1e-6) continue;
      const dir = step.clone().divideScalar(len);
      const r = o.power ? 0.3 + o.power * 0.7 : 0.05;
      const hit = this.physics.raycast(o.mesh.position, dir, len + r);
      const met = !hit && !!this.stage.counters?.near(o.mesh.position, r + 0.5 + len * 0.5);
      if (hit || met || o.age > 5) {
        if (met) this.blazeHit(o.mesh.position.clone(), o.power);
        else if (hit) this.blazeHit(hit.point.clone().addScaledVector(dir, -0.1), o.power);
        this.stage.scene.remove(o.mesh);
        (o.mesh.material as THREE.Material).dispose();
        o.trail.stop();
        this.orbs.splice(i, 1);
        continue;
      }
      const n = o.power ? 4 : 1;
      for (let k = 0; k < n; k++) {
        const fire = new THREE.Color().setHSL(0.03 + Math.random() * 0.08, 1, 0.55);
        const p = o.mesh.position.clone().addScaledVector(step, k / n).add(new THREE.Vector3().randomDirection().multiplyScalar(r * 0.7));
        this.fx.flame.emit(p, new THREE.Vector3().randomDirection().multiplyScalar(0.6 + r), fire, 0.35 + r * 0.5, { size: 0.16 + r * 1.5, gravity: 0.8, alpha: 0.85 });
      }
      if (o.power && Math.random() < 0.5) this.fx.smoke.emit(o.mesh.position, new THREE.Vector3().randomDirection(), new THREE.Color('#2a2420'), 1.2, { size: r * 1.5, grow: 1.5, alpha: 0.3 });
      o.mesh.position.add(step);
      o.trail.feed(o.mesh.position);
      this.fx.glowAt(o.mesh.position, COLOR.blaze, 1 + r * 3);
    }
  }
}

const BEAM_SEGS = 18;
const BEAM_FLARE = 3.2; // metres from the hand to full width

/** An open tube that starts thin at the hand and flares to full width, so the caster is never inside it. */
function beamGeometry(): THREE.BufferGeometry {
  const rings: [number, number][] = [[0, 0.06], [BEAM_FLARE * 0.4, 0.5], [BEAM_FLARE, 1], [BEAM_FLARE + 1, 1]];
  const pos: number[] = [];
  const idx: number[] = [];
  for (const [y, r] of rings) {
    for (let i = 0; i <= BEAM_SEGS; i++) {
      const a = (i / BEAM_SEGS) * Math.PI * 2;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
  }
  const w = BEAM_SEGS + 1;
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < BEAM_SEGS; i++) {
      const a = k * w + i, b = a + w;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  return g;
}

/** Moves the far end of a beam tube out to `len` metres. */
function setBeamLength(g: THREE.BufferGeometry, len: number) {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const y = Math.max(BEAM_FLARE + 0.5, len);
  for (let i = pos.count - (BEAM_SEGS + 1); i < pos.count; i++) pos.setY(i, y);
  pos.needsUpdate = true;
}

/** A lumpy rock with glowing cracks. */
function meteorGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 9);
  const pos = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // big knuckles, with chips out of them
    const n = Math.sin(v.x * 3.1 + 0.4) * Math.sin(v.y * 2.7 + 1) * Math.sin(v.z * 3.3 + 2), m = Math.abs(Math.sin(v.x * 7.3 + v.y * 3) * Math.sin(v.z * 6.7 - v.y * 4.1));
    v.multiplyScalar(0.95 + n * 0.32 - m * 0.13);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
