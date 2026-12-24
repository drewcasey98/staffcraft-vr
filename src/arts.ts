import * as THREE from 'three';
import { CLOUD, STREAK } from './effects';
import { energyMaterial } from './energy';
import { noiseTexture } from './flow';
import type { Gestures, HandSign } from './gestures';
import type { Aim, Spellbook } from './spells';
import type { Brand, Stage, Target } from './stage';

/**
 * What the shapes in gestures.ts do: light gathered between the hands and let go
 * as a beam or as a swarm, a bow with an arrow of whatever the player wields, a
 * ward in front of crossed arms, a clap of thunder.
 */
export type Quiver = 'light' | 'fire' | 'water' | 'earth' | 'air';
const LIGHT = '#9fd0ff';
const TINT: Record<Quiver, string> = { light: LIGHT, fire: '#ff8a30', water: '#8fe4ff', earth: '#e8b46a', air: '#d8f4e8' };
const BRAND: Record<Quiver, Brand> = { light: '', fire: 'fire', water: 'ice', earth: 'stone', air: 'air' };
const NAME: Record<Quiver, string> = { light: 'Arrow of light', fire: 'Fire arrow', water: 'Ice arrow', earth: 'Stone arrow', air: 'Wind arrow' };
const UP = new THREE.Vector3(0, 1, 0), WHITE = new THREE.Color('#ffffff');
const ORB_FULL = 1.5, DRAW_COLOR = new THREE.Color('#ffe9b0');
const WARD_LAST = 5, WARD_BACK = 7, WARD_R = 1.15;

interface Arrow { mesh: THREE.Mesh; vel: THREE.Vector3; k: number; kind: Quiver; age: number; pierce: number; struck: Set<Target>; size: number }
interface Shard { mesh: THREE.Mesh; vel: THREE.Vector3; age: number; wait: number; foe: Target | null; goal: THREE.Vector3; from: THREE.Vector3 }

export class Arts {
  /** 0 to 1: how much light is in the orb. */
  charge = 0;
  /** What the player has chosen, which is what the arrows are made of. */
  quiver: Quiver = 'light';
  /** How much of a blow the ward takes, for the game to ask. */
  get guard() { return this.shield > 0.3 && this.up ? 0.85 : 0; }
  onBuzz: (strength: number, ms: number, side?: 'left' | 'right') => void = () => {};
  /** Told as a gesture is made, so that the game can say what comes next. */
  onDone: (what: 'orb' | 'push' | 'burst' | 'bow' | 'loose' | 'ward' | 'open' | 'clap' | 'spent', name: string) => void = () => {};

  private orb: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private core: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private head: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private wall: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private orbK = 0; private full = false; private tick = 0; private bolts = 0;
  private arrows: Arrow[] = [];
  private shards: Shard[] = [];
  private geo = new THREE.IcosahedronGeometry(1, 3);
  private tipGeo = new THREE.OctahedronGeometry(1, 1);
  /** Where the arrow has been pointing: fingers letting go always spoil the aim a little. */
  private aims: { t: number; dir: THREE.Vector3 }[] = [];
  private dir = new THREE.Vector3(0, 0, -1);
  private notch = 0; private creaked = false; private bowK = 0;
  private up = false; private shield = 0; private power = WARD_LAST; private soaked = 0; private hits: THREE.Vector4[] = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 9)); private hitAt = 0;
  private clapT = -9; private beamT = -9; private time = 0;
  /** The beam's own way of pointing: it starts where the player looks, then goes with the hands. */
  private turn = new THREE.Quaternion();
  private c = new THREE.Color(LIGHT);
  private deep = new THREE.Color('#3f7cff');

  constructor(private stage: Stage, private signs: Gestures, private spells: Spellbook, private look: () => THREE.Vector3) {
    const scene = stage.scene;
    this.orb = new THREE.Mesh(this.geo, energyMaterial('orb', '#3f8cff'));
    this.core = new THREE.Mesh(this.geo, energyMaterial('orb', '#ffffff', 0.9));
    this.head = new THREE.Mesh(this.tipGeo, energyMaterial('orb', '#ffffff'));
    this.wall = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24, 0, Math.PI, Math.PI * 0.18, Math.PI * 0.64), wardMaterial(this.hits));
    for (const m of [this.orb, this.core, this.head, this.wall]) { m.visible = false; m.frustumCulled = false; m.renderOrder = 7; scene.add(m); }
    signs.onSign = (s) => this.sign(s);
  }

  private get fx() { return this.stage.fx; }
  private both(s: number, ms: number) { this.onBuzz(s, ms, 'left'); this.onBuzz(s, ms, 'right'); }

  private sign(s: HandSign) {
    const g = this.signs, fx = this.fx, big = this.scale;
    if (s === 'orb') {
      this.charge = 0; this.full = false; this.tick = 0;
      fx.sfx.charge(ORB_FULL); this.both(0.25, 60); this.onDone('orb', 'Starbeam');
    } else if (s === 'push') {
      if (this.charge < 0.18) { this.fizzle(); return; }
      const dir = this.ahead(), hands = this.reach();
      this.turn.setFromUnitVectors(hands, dir);
      this.spells.beamFrom({ origin: g.mid.clone().addScaledVector(dir, 0.12 * big), dir }, this.charge);
      this.beamT = this.time; this.both(1, 260); this.onDone('push', 'Starbeam');
      this.charge = 0;
    } else if (s === 'burst') {
      if (this.charge < 0.18) { this.fizzle(); return; }
      this.swarm(this.charge); this.charge = 0; this.onDone('burst', 'Shooting stars');
    } else if (s === 'fade') this.fizzle();
    else if (s === 'nock') { this.notch = 0; this.creaked = false; this.aims.length = 0; this.onBuzz(0.35, 40, 'right'); fx.sfx.at(g.grip).grab(); this.onDone('bow', NAME[this.quiver]); }
    else if (s === 'loose') { this.loose(); this.onDone('loose', NAME[this.quiver]); }
    else if (s === 'ward') {
      if (this.power < 0.8) { this.onDone('spent', 'Ward'); return; }
      this.up = true; this.soaked = 0; fx.sfx.plates(); fx.sfx.grab(); this.both(0.5, 90); this.onDone('ward', 'Ward');
    } else if (s === 'open') { if (this.up) { this.burstWard(); this.onDone('open', 'Ward'); } this.up = false; }
    else if (s === 'drop') this.up = false;
    else if (s === 'clap') this.clap();
  }

  scale = 1;
  /** Where the player is looking, with a little help toward an enemy they are nearly looking at. */
  private ahead() {
    const dir = this.look().clone().normalize(), eye = this.stage.head;
    let best = Math.cos(0.16), to: THREE.Vector3 | null = null;
    for (const t of this.stage.targets) { if (!t.alive) continue; const d = t.pos.clone().sub(eye), l = d.length(), c = d.dot(dir) / l; if (l < 120 && c > best) { best = c; to = t.pos; } }
    // the hands are below the eyes: aim them at what the eyes are on
    const far = to ?? this.stage.physics.raycast(eye.clone().addScaledVector(dir, 1), dir, 150)?.point ?? eye.clone().addScaledVector(dir, 90);
    const out = far.clone().sub(this.signs.mid);
    return out.length() > 3 ? out.normalize() : dir;
  }
  /** From the chest to the hands. */
  private reach() {
    const v = this.signs.mid.clone().sub(this.stage.head); v.y += 0.3 * this.scale;
    return v.lengthSq() < 0.01 ? this.look().clone() : v.normalize();
  }

  private fizzle() { if (this.orbK > 0.1) this.fx.sparks(this.signs.mid, this.c.set(LIGHT), 14, 1.2); this.charge = 0; }

  // ------------------------------------------------------------------ the orb

  private updateOrb(dt: number) {
    const g = this.signs, on = g.pose === 'orb', fx = this.fx, big = this.scale, c = this.c.set(LIGHT);
    if (on) this.charge = Math.min(1, this.charge + dt / ORB_FULL);
    this.orbK = THREE.MathUtils.clamp(this.orbK + (on ? dt / 0.25 : -dt / 0.12), 0, 1);
    const k = this.charge, room = THREE.MathUtils.clamp(g.gap * 0.34, 0.035, 0.15), r = room * (0.4 + 0.6 * k) * this.orbK * big * (1 + Math.sin(this.time * 21) * 0.03 * k);
    this.orb.visible = this.core.visible = this.orbK > 0;
    if (!this.orbK) return;
    this.orb.position.copy(g.mid); this.orb.scale.setScalar(Math.max(r, 1e-4)); this.orb.rotation.set(this.time * 1.7, this.time * 2.3, 0);
    this.core.position.copy(g.mid); this.core.scale.setScalar(Math.max(r * 0.42, 1e-4)); this.core.rotation.set(-this.time * 2.1, this.time, 0);
    this.orb.material.uniforms.uK.value = 0.7 + 0.2 * k; this.core.material.uniforms.uK.value = 0.12 + 0.3 * k;
    if (!on) return;
    fx.glowAt(g.mid, c, 0.35 + 1.1 * k);
    if (Math.random() < dt * 30) fx.glow.emit(g.mid, new THREE.Vector3().randomDirection().multiplyScalar(0.05), this.deep, 0.3, { size: r * 1.9, alpha: 0.1 + 0.08 * k, shape: CLOUD });
    // it is drawn in from the air all round: slow and few at first, then a rush
    for (let n = Math.random() < dt * (30 + 110 * k) ? 2 : 0; n > 0; n--) {
      const far = (0.5 + Math.random() * 1.6) * big, p = new THREE.Vector3().randomDirection().multiplyScalar(far).add(g.mid), life = 0.55 - 0.2 * k;
      fx.glow.emit(p, g.mid.clone().sub(p).divideScalar(life), Math.random() < 0.3 ? WHITE : c, life, { size: 0.016 * big, shape: STREAK });
    }
    if ((this.bolts -= dt) < 0 && k > 0.35) { // threads of it reach for the palms
      this.bolts = 0.16 - 0.1 * k;
      const v = new THREE.Vector3().randomDirection().multiplyScalar(g.gap * 0.45 * big);
      fx.segs.lightning(g.mid, g.mid.clone().add(v), c, 0.0016 * big, 0.09, 0.3, 3);
    }
    if ((this.tick -= dt) < 0) { this.tick = 0.11 - 0.05 * k; this.both(0.12 + 0.5 * k, 26); }
    if (k >= 1 && !this.full) { this.full = true; fx.sfx.click(); fx.bursts.ring(g.mid, this.look(), c, 0.42 * big, 0.35, 0.1 * big, 0.6); this.both(0.9, 90); }
  }

  /** The beam follows the hands, starting from wherever the player was looking. */
  private steer() {
    if (!this.spells.steer) return;
    const s = this.spells.steer, want = this.reach().applyQuaternion(this.turn).normalize();
    if (this.time - this.beamT > 0.12) s.dir.lerp(want, 0.22).normalize();
    s.origin.lerp(this.signs.mid.clone().addScaledVector(s.dir, 0.12 * this.scale), 0.5);
    this.both(0.55, 24);
  }

  /** The orb torn open: every star in it goes looking for somebody. */
  private swarm(k: number) {
    const at = this.signs.mid.clone(), fx = this.fx, c = new THREE.Color(LIGHT), look = this.look().clone(), eye = this.stage.head, n = Math.round(6 + 8 * k);
    const foes = this.stage.targets.filter((t) => t.alive && t.pos.distanceTo(eye) < 110).sort((a, b) => a.pos.distanceTo(eye) - b.pos.distanceTo(eye)).slice(0, 8);
    const hit = this.stage.physics.raycast(eye.clone().addScaledVector(look, 1), look, 120), goal = hit?.point ?? eye.clone().addScaledVector(look, 70);
    const right = new THREE.Vector3().crossVectors(look, UP).normalize();
    for (let i = 0; i < n; i++) {
      const mesh = new THREE.Mesh(this.geo, energyMaterial('orb', i % 3 ? LIGHT : '#ffffff'));
      const a = (i / n) * Math.PI * 2, v = right.clone().multiplyScalar(Math.cos(a) * 9).addScaledVector(UP, Math.sin(a) * 6 + 4).addScaledVector(look, 7);
      mesh.position.copy(at).addScaledVector(v, 0.02); mesh.scale.setScalar(0.075); mesh.renderOrder = 7;
      this.stage.scene.add(mesh);
      const w = right.clone().multiplyScalar((Math.random() - 0.5) * 9).add(new THREE.Vector3(0, 0, 0)).addScaledVector(look, (Math.random() - 0.5) * 7);
      this.shards.push({ mesh, vel: v, age: 0, wait: 0.3 + i * 0.035, foe: foes.length ? foes[i % foes.length] : null, goal: goal.clone().add(foes.length ? w.multiplyScalar(0) : w), from: at.clone() });
    }
    fx.bursts.ring(at, look, c, 1.6, 0.4, 0.1, 0.6);
    fx.sparks(at, c, 40, 4); fx.sfx.whoosh(); fx.sfx.restore(); this.both(1, 180);
  }
  private updateShards(dt: number) {
    const stage = this.stage, c = new THREE.Color(LIGHT);
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i], p = s.mesh.position, was = p.clone();
      s.age += dt;
      if (s.foe && !s.foe.alive) { s.goal.copy(s.foe.pos); s.foe = stage.targets.find((t) => t.alive && t.pos.distanceTo(p) < 60) ?? null; }
      const to = s.foe ? s.foe.pos : s.goal;
      if (s.age < s.wait) s.vel.multiplyScalar(Math.exp(-3.2 * dt));
      else { const d = to.clone().sub(p), l = d.length(); s.vel.lerp(d.multiplyScalar(44 / Math.max(l, 0.1)), 1 - Math.exp(-(3 + (s.age - s.wait) * 9) * dt)); }
      p.addScaledVector(s.vel, dt);
      s.mesh.rotation.y += dt * 9;
      stage.fx.segs.timedLine(was, p, 0.022, c, 0.28);
      if (Math.random() < dt * 26) stage.fx.glow.emit(p, new THREE.Vector3().randomDirection().multiplyScalar(0.6), WHITE, 0.4, { size: 0.02 });
      const step = p.clone().sub(was), len = step.length(), wall = s.age > s.wait && len > 1e-3 ? stage.physics.raycast(was, step.divideScalar(len), len + 0.15) : null;
      const met = s.foe && s.foe.pos.distanceTo(p) < s.foe.radius + 0.6, ground = p.y < stage.ground(p.x, p.z);
      if (!met && !wall && !ground && !(s.age > s.wait && !s.foe && p.distanceTo(s.goal) < 0.8) && s.age < 5) continue;
      if (s.age < 5) {
        stage.blast(wall?.point ?? p, { radius: 2.6, strength: 6, breakRadius: 0.9, maxBreak: 4, damage: 26, fx: 0.55, color: c, smoke: false });
        if (met && s.foe) s.foe.damage(12, 'blast', p);
      }
      stage.scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); this.shards.splice(i, 1);
    }
  }

  // ------------------------------------------------------------------ the bow

  /** Where the arrow points now, for the aiming light. Null when there is no bow. */
  get aim(): Aim | null {
    const g = this.signs;
    return g.pose === 'bow' && g.pull > 0.18 ? { origin: g.grip.clone().addScaledVector(this.dir, 0.2 * this.scale), dir: this.dir.clone() } : null;
  }
  get tint() { return this.c.set(TINT[this.quiver]); }

  private updateBow(dt: number) {
    const g = this.signs, on = g.pose === 'bow', fx = this.fx, big = this.scale;
    this.bowK = THREE.MathUtils.clamp(this.bowK + (on ? dt / 0.22 : -dt / 0.1), 0, 1);
    this.head.visible = on;
    if (!this.bowK) return;
    const pull = on ? g.pull : 0, line = g.grip.clone().sub(g.string), len = line.length(), c = new THREE.Color(TINT[this.quiver]);
    if (on) {
      // close together the hands say little about direction, so the eyes do; drawn back, it is all in the hands
      const own = THREE.MathUtils.smoothstep(len / big, 0.12, 0.3), want = this.look().clone().multiplyScalar(1 - own).addScaledVector(line.divideScalar(Math.max(len, 1e-3)), own).normalize();
      this.dir.lerp(want, 1 - Math.exp(-dt * (16 - 4 * pull))).normalize();
      this.aims.push({ t: this.time, dir: this.dir.clone() });
      while (this.aims[0].t < this.time - 0.09) this.aims.shift();
      if (pull > 0.12 && !this.creaked) { this.creaked = true; fx.sfx.charge(0.75); }
      const n = Math.floor(pull * 9);
      if (n !== this.notch) { if (n > this.notch) { this.onBuzz(0.15 + pull * 0.45, 22, 'right'); this.onBuzz(0.1 + pull * 0.3, 18, 'left'); fx.sfx.at(g.grip).tick(); } this.notch = n; }
      if (pull > 0.97 && (this.tick -= dt) < 0) { this.tick = 0.1; this.both(0.35, 20); }
    }
    // the limbs: a curve through the left hand, bending as the string comes back
    const side = new THREE.Vector3().crossVectors(this.dir, UP), k = this.bowK, a = new THREE.Vector3(), b = new THREE.Vector3();
    if (side.lengthSq() < 0.01) side.set(1, 0, 0); side.normalize();
    // held a little over to the side, as archers do, which also leaves the view clear
    const tall = new THREE.Vector3().crossVectors(side, this.dir).normalize().applyAxisAngle(this.dir, 0.42), tips: THREE.Vector3[] = [];
    const pale = c.clone().lerp(WHITE, 0.2).multiplyScalar(0.75), faint = c.clone().multiplyScalar(0.22);
    for (const s of [1, -1]) {
      let last = g.grip.clone().addScaledVector(this.dir, 0.05 * big);
      for (let i = 1; i <= 7; i++) {
        const u = (i / 7) * k, back = u * u * (0.2 + 0.2 * pull) - 0.055 * (1 - u) - (i === 7 ? 0.035 : 0);
        b.copy(g.grip).addScaledVector(tall, s * big * u * (0.62 - 0.1 * pull)).addScaledVector(this.dir, -big * back);
        const w = 0.0042 * (1.25 - u * 0.8) * big;
        fx.segs.line(last, b, w, pale); fx.segs.line(last, b, w * 2.6, faint);
        last = b.clone();
      }
      tips.push(last);
    }
    const nock = on ? g.string : a.copy(tips[0]).lerp(tips[1], 0.5);
    for (const t of tips) fx.segs.line(t, nock, 0.0009 * big, pale);
    if (!on) return;
    // the arrow is made of what is around, and is whole when the bow is drawn
    const tip = g.grip.clone().addScaledVector(this.dir, 0.17 * big), made = Math.min(1, 0.25 + pull);
    fx.segs.line(g.string, a.copy(g.string).lerp(tip, made), 0.0026 * big, WHITE); fx.segs.line(g.string, a, 0.0075 * big, c.clone().multiplyScalar(0.5));
    this.head.position.copy(a); this.head.quaternion.setFromUnitVectors(UP, this.dir); this.head.scale.set(0.022, 0.06, 0.022).multiplyScalar(big * (0.5 + 0.7 * pull));
    (this.head.material.uniforms.uColor.value as THREE.Color).copy(c);
    fx.glowAt(a, c, 0.2 + 0.7 * pull);
    if (Math.random() < dt * (14 + 60 * pull)) {
      const p = a.clone().add(new THREE.Vector3().randomDirection().multiplyScalar((0.25 + Math.random() * 0.8) * big));
      if (this.quiver === 'earth') p.y = Math.min(p.y, a.y - 0.2);
      fx.glow.emit(p, a.clone().sub(p).multiplyScalar(2.6), c, 0.38, { size: 0.014 * big, shape: STREAK });
    }
  }

  private loose() {
    const g = this.signs, k = Math.max(0.12, g.pull), kind = this.quiver, dir = (this.aims[0]?.dir ?? this.dir).clone(), at = g.grip.clone().addScaledVector(dir, 0.25 * this.scale), fx = this.fx, c = new THREE.Color(TINT[kind]);
    const send = (d: THREE.Vector3, size: number) => {
      const mesh = new THREE.Mesh(this.tipGeo, energyMaterial('orb', TINT[kind], 1.2));
      mesh.position.copy(at); mesh.quaternion.setFromUnitVectors(UP, d); mesh.scale.set(0.05, 0.6, 0.05).multiplyScalar(size * (0.7 + 0.6 * k)); mesh.renderOrder = 7;
      this.stage.scene.add(mesh);
      this.arrows.push({ mesh, vel: d.clone().multiplyScalar(38 + 62 * k), k, kind, age: 0, pierce: k > 0.9 ? 3 : 0, struck: new Set(), size });
    };
    send(dir, 1);
    if (kind === 'air' && k > 0.45) for (const s of [-1, 1]) send(dir.clone().applyAxisAngle(UP, s * 0.075).normalize(), 0.75); // the wind goes three ways
    fx.sfx.twang(k); this.onBuzz(0.5 + 0.5 * k, 60 + 90 * k, 'left'); this.onBuzz(0.4, 40, 'right');
    fx.bursts.ring(at, dir, c, 0.35 + 0.9 * k, 0.28, 0.05, 0.6);
    fx.sparks(at, c, 10 + 16 * k, 2 + 2 * k);
  }

  private updateArrows(dt: number) {
    const stage = this.stage, fx = this.fx, v = new THREE.Vector3();
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const s = this.arrows[i], p = s.mesh.position, was = p.clone(), c = new THREE.Color(TINT[s.kind]);
      s.age += dt;
      s.vel.y -= (7 - 5.5 * s.k) * dt;
      // nearly right is right: it leans toward whoever it was going to brush past
      let near: Target | null = null, best = 0.985; const speed = s.vel.length();
      for (const t of stage.targets) { if (!t.alive || s.struck.has(t)) continue; v.subVectors(t.pos, p); const l = v.length(), q = v.dot(s.vel) / (l * speed); if (l < 90 && q > best) { best = q; near = t; } }
      if (near) s.vel.lerp(v.subVectors(near.pos, p).setLength(speed), 1 - Math.exp(-5 * dt)).setLength(speed);
      const step = s.vel.clone().multiplyScalar(dt), len = step.length(), d = step.clone().normalize();
      p.add(step);
      s.mesh.quaternion.setFromUnitVectors(UP, d);
      fx.segs.timedLine(was, p, 0.02 + 0.02 * s.k, c, 0.32); fx.segs.timedLine(was, p, 0.008, WHITE, 0.2);
      fx.glowAt(p, c, 0.8 * s.k);
      for (let n = 0; n < 2; n++) fx.glow.emit(v.copy(was).lerp(p, Math.random()), new THREE.Vector3().randomDirection().multiplyScalar(1.2), c, 0.5, { size: 0.035, drag: 1 });
      let at: THREE.Vector3 | null = null, met: Target | null = null;
      for (const t of stage.targets) { // the closest it came to them during this step
        if (!t.alive || s.struck.has(t)) continue;
        const q = THREE.MathUtils.clamp(v.subVectors(t.pos, was).dot(d), 0, len); v.copy(was).addScaledVector(d, q);
        if (v.distanceTo(t.pos) < t.radius + 0.35) { met = t; at = v.clone(); break; }
      }
      const wall = met ? null : stage.physics.raycast(was, d, len);
      if (wall) at = wall.point;
      if (!at && p.y < stage.ground(p.x, p.z)) at = p.clone().setY(stage.ground(p.x, p.z));
      if (!at && s.age < 4) continue;
      if (at) this.strike(s, at, met, d);
      if (at && s.pierce > 0 && (met || wall?.piece)) { s.pierce--; if (met) s.struck.add(met); p.copy(at).addScaledVector(d, 0.9); s.vel.multiplyScalar(0.85); continue; }
      stage.scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); this.arrows.splice(i, 1);
    }
  }
  private strike(s: Arrow, at: THREE.Vector3, met: Target | null, d: THREE.Vector3) {
    const stage = this.stage, fx = this.fx, k = s.k * s.size, c = new THREE.Color(TINT[s.kind]);
    stage.branded(BRAND[s.kind], () => {
      if (met) met.damage(24 + 62 * k, s.kind === 'light' ? 'cut' : 'blast', at.clone().addScaledVector(d, -1));
      if (met && s.kind === 'water') met.freeze?.(1.2 + 2.2 * k);
      const base = { damage: 16 + 26 * k, color: c, fx: 0.5 + 0.75 * k };
      if (s.kind === 'earth') stage.blast(at, { ...base, radius: 3.4 + 2.6 * k, strength: 9 + 9 * k, breakRadius: 1.4 + 1.6 * k, maxBreak: 14, crater: 1 + 1.4 * k, trees: 1.5 });
      else if (s.kind === 'fire') { stage.blast(at, { ...base, radius: 3 + 2.4 * k, strength: 7 + 5 * k, breakRadius: 0.9 + 0.9 * k, maxBreak: 8, burn: 1.4 + 1.2 * k, trees: 1.2 }); fx.fire(at, 0.7 + 0.6 * k, 4); }
      else if (s.kind === 'air') { stage.blast(at, { ...base, radius: 4 + 3 * k, strength: 11 + 9 * k, breakRadius: 0, fx: 0, smoke: false, trees: 1.5 }); fx.shock(at, c, 3 + 3 * k, 0.4, 0.5); fx.sfx.at(at).whoosh(); }
      else if (s.kind === 'water') { stage.blast(at, { ...base, radius: 2.8 + 2 * k, strength: 6 + 5 * k, breakRadius: 0.9 + 0.8 * k, maxBreak: 7, fx: 0, smoke: false }); fx.sparks(at, c, 40, 7); fx.debris(at, 14, 5, '#d4f2ff', 0.14, 0.7); fx.shock(at, c, 2 + 2 * k, 0.35, 0.5); fx.sfx.at(at).ice(); }
      else stage.blast(at, { ...base, radius: 2.8 + 2.4 * k, strength: 8 + 7 * k, breakRadius: 0.9 + 1.1 * k, maxBreak: 9, smoke: false });
    });
    fx.bursts.ring(at, d, c, 1.4 + 2.4 * k, 0.35, 0.1, 0.55);
  }

  // ------------------------------------------------------------------ the ward

  private updateWard(dt: number) {
    const g = this.signs, stage = this.stage, u = this.wall.material.uniforms;
    if (g.pose !== 'ward') this.up = false;
    this.power = this.up ? this.power - dt : Math.min(WARD_LAST, this.power + dt * (WARD_LAST / WARD_BACK));
    if (this.up && this.power <= 0) { this.up = false; this.fx.sfx.crack(); this.fx.sparks(g.mid.clone().addScaledVector(this.look(), 0.8), this.c.set(LIGHT), 40, 4); this.both(0.8, 120); this.onDone('spent', 'Ward'); }
    this.shield = THREE.MathUtils.clamp(this.shield + (this.up ? dt / 0.16 : -dt / 0.2), 0, 1);
    this.wall.visible = this.shield > 0;
    for (const h of this.hits) h.w += dt;
    if (!this.wall.visible) return;
    const f = this.look().clone().setY(0); if (f.lengthSq() < 0.01) f.set(0, 0, -1); f.normalize();
    this.wall.position.copy(stage.head).addScaledVector(f, -0.1 * this.scale); this.wall.position.y -= 0.25 * this.scale;
    this.wall.scale.setScalar(WARD_R * this.scale * (0.7 + 0.3 * this.shield));
    this.wall.rotation.y = Math.atan2(f.x, f.z);
    u.uA.value = this.shield; u.uWeak.value = THREE.MathUtils.clamp(this.power / 1.5, 0, 1); u.uNow.value = this.time;
    (u.uColor.value as THREE.Color).set(TINT[this.quiver]);
    if (!this.up) return;
    if ((this.tick -= dt) < 0) { this.tick = 0.14; this.both(0.12, 18); }
    const n = stage.counters?.sweep(stage.head, f, 2.7 * this.scale, 0.1, 'break') ?? 0;
    if (n) { this.soaked += n; for (let i = 0; i < Math.min(n, 3); i++) this.touched(stage.head.clone().addScaledVector(f, 2)); }
  }
  /** Something got as far as the ward: it rings where it was hit. */
  touched(from: THREE.Vector3) {
    if (!this.guard) return;
    const v = this.wall.worldToLocal(from.clone()).normalize();
    this.hits[this.hitAt++ % 4].set(v.x, v.y, v.z, 0);
    this.soaked++; this.power -= 0.35; this.both(0.9, 90);
    this.fx.sfx.clang();
  }
  /** Arms thrown open: it goes off outward, the harder for what it has taken. */
  private burstWard() {
    const stage = this.stage, k = Math.min(1, this.soaked / 5), f = this.look().clone().setY(0).normalize(), at = stage.head.clone().addScaledVector(f, 0.6), c = new THREE.Color(TINT[this.quiver]);
    stage.branded('air', () => stage.physics.push(at, f, 13 + 9 * k, 62, 15 + 9 * k, 26 + 50 * k));
    stage.onRepulse(at, 16, f);
    this.fx.shock(this.wall.position, c, 8 + 6 * k, 0.5, 0.6);
    for (let i = 0; i < 3; i++) stage.after(i * 0.05, () => this.fx.bursts.ring(at.clone().addScaledVector(f, 1 + i * 2.4), f, c, 3 + i * 2.4, 0.45, 0.4, 0.45 - i * 0.08));
    this.fx.sfx.whoosh(); this.fx.sfx.boom(1.2 + k); this.both(1, 160); this.power = Math.min(this.power, WARD_LAST * 0.4);
  }

  // ------------------------------------------------------------------ the clap

  private clap() {
    if (this.time - this.clapT < 1.1) return;
    this.clapT = this.time;
    const stage = this.stage, fx = this.fx, at = this.signs.mid.clone(), f = this.look().clone().normalize(), c = new THREE.Color('#cfe4ff'), gold = new THREE.Color('#9fc4ff');
    stage.branded('spark', () => {
      stage.physics.push(at, f, 17, 55, 13, 22);
      const foes = stage.targets.filter((t) => t.alive && t.pos.distanceTo(at) < 34 && t.pos.clone().sub(at).normalize().dot(f) > 0.45).sort((a, b) => a.pos.distanceTo(at) - b.pos.distanceTo(at)).slice(0, 4);
      let from = at.clone().addScaledVector(f, 0.5);
      for (const t of foes) { fx.segs.lightning(from, t.pos, gold, 0.03, 0.3, 0.14, 5); t.damage(34, 'spark', at); fx.sparks(t.pos, gold, 20, 6); from = t.pos.clone(); }
      if (!foes.length) for (let i = 0; i < 3; i++) { const d = f.clone().applyAxisAngle(UP, (i - 1) * 0.35), to = at.clone().addScaledVector(d, 11 + Math.random() * 5); to.y = Math.max(to.y, stage.ground(to.x, to.z)); fx.segs.lightning(from, to, gold, 0.02, 0.26, 0.16, 5); }
    });
    stage.counters?.sweep(at, f, 15, 0.5, 'break');
    for (let i = 0; i < 4; i++) stage.after(i * 0.04, () => fx.bursts.ring(at.clone().addScaledVector(f, 0.6 + i * 3), f, c, 1.4 + i * 2.6, 0.42, 0.1, 0.5 - i * 0.08));
    for (let d = 3; d < 15; d += 3) { const p = at.clone().addScaledVector(f, d), y = stage.ground(p.x, p.z); if (p.y - y < 3) fx.dust(p.setY(y + 0.2), 1.5); }
    stage.terrain.ripple(stage.feet, 1.4);
    fx.sfx.clap(); this.both(1, 200); stage.hitStop(0.04);
    this.onDone('clap', 'Thunderclap');
  }

  // ------------------------------------------------------------------ gliding

  private wind = 0;
  /** Air running off the hands of someone gliding. */
  glide(dt: number, hands: (THREE.Vector3 | null)[], vel: THREE.Vector3) {
    if ((this.wind -= dt) > 0) return;
    this.wind = 0.025;
    for (const h of hands) if (h) this.fx.glow.emit(h, vel.clone().multiplyScalar(0.35), DRAW_COLOR, 0.5, { size: 0.012, alpha: 0.5, shape: STREAK });
  }

  /** A menu has come up: nothing is held in the hands. */
  hush() { for (const m of [this.orb, this.core, this.head, this.wall]) m.visible = false; this.orbK = this.bowK = this.shield = 0; }

  /** Everything in the air is put away. */
  clear() {
    for (const s of [...this.arrows, ...this.shards]) { this.stage.scene.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); }
    this.arrows.length = this.shards.length = 0; this.up = false; this.charge = 0; this.power = WARD_LAST;
  }

  update(dt: number) {
    this.time += dt;
    this.updateOrb(dt); this.steer(); this.updateBow(dt); this.updateWard(dt); this.updateArrows(dt); this.updateShards(dt);
  }
}

/** A pane of light in small six-sided cells, brightest at its rim and wherever something has just struck it. */
function wardMaterial(hits: THREE.Vector4[]) {
  return new THREE.ShaderMaterial({
    uniforms: { uNoise: { value: noiseTexture() }, uColor: { value: new THREE.Color(LIGHT) }, uA: { value: 0 }, uWeak: { value: 1 }, uNow: { value: 0 }, uHit: { value: hits } },
    vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec2 vU; void main() { vP = position; vU = uv; vec4 m = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-m.xyz); gl_Position = projectionMatrix * m; }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uNoise; uniform vec3 uColor; uniform float uA, uWeak, uNow; uniform vec4 uHit[4];
      varying vec3 vP; varying vec3 vN; varying vec3 vV; varying vec2 vU;
      float cells(vec2 p) {
        vec2 r = vec2(1.0, 1.732), h = r * 0.5, a = mod(p, r) - h, b = mod(p - h, r) - h, g = dot(a, a) < dot(b, b) ? a : b;
        g = abs(g); return max(dot(g, normalize(r)), g.x);
      }
      void main() {
        vec2 u = vU * vec2(26.0, 19.0);
        float e = smoothstep(0.42, 0.495, cells(u)), n = texture2D(uNoise, vU * vec2(1.4, 1.0) + vec2(uNow * 0.05, -uNow * 0.09)).r;
        vec2 q = abs(vU - 0.5) * 2.0; float rim = max(q.x, q.y), edge = smoothstep(0.72, 0.97, rim), open = 1.0 - smoothstep(0.97, 1.0, rim);
        float hit = 0.0;
        for (int i = 0; i < 4; i++) { float d = distance(vP, uHit[i].xyz), t = uHit[i].w; hit += exp(-pow((d - t * 2.4) * 7.0, 2.0)) * max(0.0, 1.0 - t * 1.4) + exp(-d * d * 14.0) * max(0.0, 1.0 - t * 3.0); }
        // it goes ragged as it wears out
        float torn = smoothstep(0.0, 0.25, uWeak + n - 0.45);
        float away = smoothstep(0.0, 0.7, rim); // clear in the middle, to see through
        float a = (e * (0.03 + 0.2 * n * n) * (0.25 + away) + edge * 0.2 + 0.008 + hit * (0.35 + e)) * open * torn * uA;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), clamp(hit * 0.5 + edge * 0.2, 0.0, 0.7)) * a, a * 0.35);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}
