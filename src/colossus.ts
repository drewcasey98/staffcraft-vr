import * as THREE from 'three';
import { golemParts, Horde, type PartDef, type Swing } from './enemies';
import { Boss, onGround, type Move } from './boss';
import { TILE } from './atlas';

const ORANGE = new THREE.Color('#ff7030'), RED = new THREE.Color('#ff3020'), WHITE = new THREE.Color('#fff0d8');

/** Iron over everything that matters: shoulders, shins, brow, and two halves across the chest. */
function plates(): PartDef[] {
  const IRON = '#b4bdd6', DARK = '#7c86a6', GOLD = '#ffc050', M = TILE.plate, out: PartDef[] = [];
  for (const s of [-1, 1]) {
    const sh = s < 0 ? 'shoulderL' : 'shoulderR', arm = s < 0 ? 'armL' : 'armR', leg = s < 0 ? 'legL' : 'legR', shin = s < 0 ? 'shinL' : 'shinR', ch = s < 0 ? 'chestL' : 'chestR';
    out.push(
      // shoulders: three plates overlapping like a beetle's back, with a horn
      { size: [0.6, 0.12, 0.7], pivot: [s * 0.68, 1.56, 0], offset: [s * 0.02, 0.38, 0], tile: M, tint: IRON, swing: arm, plate: sh, rot: [0, 0, -s * 0.2] },
      { size: [0.5, 0.12, 0.66], pivot: [s * 0.68, 1.56, 0], offset: [s * 0.24, 0.22, 0], tile: M, tint: IRON, swing: arm, plate: sh, rot: [0, 0, -s * 0.75] },
      { size: [0.12, 0.42, 0.6], pivot: [s * 0.68, 1.56, 0], offset: [s * 0.36, -0.08, 0], tile: M, tint: DARK, swing: arm, plate: sh, rot: [0, 0, s * 0.1] },
      { size: [0.62, 0.05, 0.05], pivot: [s * 0.68, 1.56, 0], offset: [s * 0.02, 0.37, 0.37], tile: M, tint: GOLD, swing: arm, plate: sh, rot: [0, 0, -s * 0.2] },
      { size: [0.15, 0.34, 0.15], pivot: [s * 0.68, 1.56, 0], offset: [s * 0.12, 0.56, -0.04], tile: TILE.bone, tint: '#e6d8bc', swing: arm, plate: sh, rot: [-0.15, 0.6, -s * 0.35] },
      { size: [0.09, 0.26, 0.09], pivot: [s * 0.68, 1.56, 0], offset: [s * 0.24, 0.8, -0.07], tile: TILE.bone, tint: '#fff6e0', swing: arm, plate: sh, rot: [-0.15, 0.6, -s * 0.6] },
      // breastplate: two halves meeting over the core
      { size: [0.46, 0.44, 0.12], pivot: [0, 0.8, 0], offset: [s * 0.23, 0.58, 0.38], tile: M, tint: IRON, swing: 'none', plate: ch, rot: [-0.1, s * 0.3, 0] },
      { size: [0.38, 0.26, 0.11], pivot: [0, 0.8, 0], offset: [s * 0.2, 0.27, 0.37], tile: M, tint: DARK, swing: 'none', plate: ch, rot: [0.18, s * 0.26, s * 0.08] },
      { size: [0.05, 0.62, 0.06], pivot: [0, 0.8, 0], offset: [s * 0.04, 0.46, 0.46], tile: M, tint: GOLD, swing: 'none', plate: ch },
      { size: [0.46, 0.05, 0.06], pivot: [0, 0.8, 0], offset: [s * 0.24, 0.8, 0.38], tile: M, tint: GOLD, swing: 'none', plate: ch, rot: [0, s * 0.3, s * 0.12] },
      // greaves
      { size: [0.46, 0.48, 0.12], pivot: [s * 0.25, 0.8, 0], offset: [0, -0.52, 0.22], tile: M, tint: IRON, swing: leg, plate: shin, rot: [0.08, 0, 0] },
      { size: [0.32, 0.2, 0.18], pivot: [s * 0.25, 0.8, 0], offset: [0, -0.24, 0.22], tile: M, tint: DARK, swing: leg, plate: shin, rot: [-0.35, 0, 0] },
      { size: [0.48, 0.05, 0.05], pivot: [s * 0.25, 0.8, 0], offset: [0, -0.3, 0.3], tile: M, tint: GOLD, swing: leg, plate: shin },
      // helm: cheek guards and two horns that sweep up
      { size: [0.1, 0.36, 0.42], pivot: [0, 1.66, 0], offset: [s * 0.25, 0.18, 0.04], tile: M, tint: DARK, swing: 'head', plate: 'helm', rot: [0, 0, -s * 0.08] },
      { size: [0.32, 0.12, 0.12], pivot: [0, 1.66, 0], offset: [s * 0.36, 0.42, 0.02], tile: TILE.bone, tint: '#e6d8bc', swing: 'head', plate: 'helm', rot: [0, 0, s * 0.35] },
      { size: [0.09, 0.34, 0.09], pivot: [0, 1.66, 0], offset: [s * 0.52, 0.6, 0.02], tile: TILE.bone, tint: '#fff6e0', swing: 'head', plate: 'helm', rot: [0.15, 0, s * 0.12] },
      // fire showing through the stone of the arms and legs
      { size: [0.05, 0.62, 0.03], pivot: [s * 0.68, 1.56, 0], offset: [s * 0.03, -0.42, 0.175], tile: TILE.lava, tint: '#ff7a3a', glow: 1.3, swing: arm, rot: [0, 0, s * 0.16] },
      { size: [0.03, 0.4, 0.2], pivot: [s * 0.25, 0.8, 0], offset: [s * 0.18, -0.35, 0], tile: TILE.lava, tint: '#ff7a3a', glow: 1.3, swing: leg, rot: [0.3, 0, 0] },
    );
  }
  out.push(
    { size: [0.56, 0.12, 0.52], pivot: [0, 1.66, 0], offset: [0, 0.42, 0.02], tile: M, tint: IRON, swing: 'head', plate: 'helm', rot: [0.12, 0, 0] },
    { size: [0.09, 0.3, 0.5], pivot: [0, 1.66, 0], offset: [0, 0.5, -0.02], tile: M, tint: GOLD, swing: 'head', plate: 'helm', rot: [0.12, 0, 0] },
    { size: [0.46, 0.14, 0.14], pivot: [0, 1.66, 0], offset: [0, 0.05, 0.24], tile: TILE.golem, swing: 'head' },
    { size: [1.0, 0.16, 0.66], pivot: [0, 0.8, 0], offset: [0, 0.04, 0], tile: M, tint: DARK, swing: 'none' },
    { size: [0.3, 0.42, 0.08], pivot: [0, 0.8, 0], offset: [0, -0.18, 0.35], tile: TILE.cloth, tint: '#e03a2c', swing: 'none' },
    { size: [0.05, 0.6, 0.03], pivot: [0, 0.8, 0], offset: [0, 0.46, 0.3], tile: TILE.lava, tint: '#ff7a3a', glow: 1.4, swing: 'none' },
  );
  return out;
}

/** The first boss: a golem taller than the chapel, plated from brow to shin. */
export class Colossus extends Boss {
  private stride = 0;
  private lastStep = 0;
  private smashT = 0;
  private risen = 0;
  private readonly aim = new THREE.Vector3();
  private readonly from = new THREE.Vector3();
  private side = 1;
  private burning = false;

  constructor(horde: Horde, x: number, z: number, hp = 1800) {
    super(horde, 'colossus', 6, hp, [...golemParts('#ff3020', true).map((p) => (p.tile === TILE.golem || p.tile === TILE.stone ? { ...p, tile: TILE.golem, bright: 2.1 } : p)), ...plates()], x, z, 2500, 260);
    const k = hp / 4200;
    this.armor('chestL', 330 * k); this.armor('chestR', 330 * k);
    this.armor('shoulderL', 210 * k); this.armor('shoulderR', 210 * k);
    this.armor('shinL', 190 * k); this.armor('shinR', 190 * k);
    this.armor('helm', 240 * k);
    this.limbs.armL = this.limbs.armR = 300 * k * horde.toughness;
    this.lift = -this.height;
    this.addBar(9);
    this.stage.fx.sfx.at(this.root).roar();
    this.stage.fx.sfx.at(this.root).rumble(3, 0.9);
  }

  protected plateBroken(id: string) {
    // both shins gone: it can't hold itself up for a moment
    if (id.startsWith('shin') && !this.plates.has('shinL') && !this.plates.has('shinR')) { this.stagger(4.5); this.stage.terrain.ripple(this.root, 2); this.stage.fx.sfx.at(this.root).boom(3); }
  }

  protected severed(swing: Swing) {
    this.hp -= this.maxHp * 0.05;
    this.stagger(2.2);
    this.say(this.has(swing === 'armL' ? 'armR' : 'armL') ? 'It has one arm left' : 'It can no longer throw', '#ffb070');
  }

  protected onPhase(n: number) {
    const { fx } = this.stage;
    fx.sfx.at(this.pos).roar();
    fx.shock(this.pos, RED, 14, 0.6, 0.7);
    if (n === 2) this.say('The Colossus is enraged', '#ff5a3a');
    else {
      // the last of its armour bursts off, and what is inside is on fire
      this.say('The Colossus burns', '#ff8a3a');
      this.burning = true;
      for (const id of [...this.plates.keys()]) this.breakPlate(id, false);
      for (const p of this.parts) if (!p.def.glow) { p.tint.set('#ff9a68'); this.stage.physics.tint(p.piece, p.tint); }
      this.begin('leap', 'rain', 'stomp');
    }
  }

  protected onDeath() {
    const stage = this.stage;
    stage.hitStop(0.2);
    stage.slowMo(0.35, 2);
    stage.fx.cataclysm(this.pos, 4, new THREE.Color('#ff5a2a'));
    stage.fx.sfx.at(this.pos).rumble(5, 0.9);
    stage.terrain.ripple(this.root, 2.2);
    stage.shake(this.pos, 8);
  }

  protected rest() { return this.nightmare ? [1.9, 1.5, 1.1][this.phase - 1] : this.phase > 1 ? 2.4 : 3.6; }

  protected plan(dist: number): string[] {
    const throwing = this.has('armL') || this.has('armR');
    const near = dist < 19, pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
    if (!this.nightmare) {
      if (this.phase === 1) return [near && throwing ? 'slam' : throwing ? 'boulder' : 'stomp'];
      return pick(near ? (throwing ? [['slam'], ['stomp'], ['slam', 'stomp']] : [['stomp'], ['beam']]) : throwing ? [['boulder'], ['boulder', 'stomp'], ['beam']] : [['beam'], ['stomp']]);
    }
    if (this.phase === 1) return pick(near ? [throwing ? ['slam', 'stomp'] : ['stomp'], ['beam', 'stomp'], ['stomp', 'stomp', 'leap']] : throwing ? [['volley', 'stomp'], ['volley', 'boulder', 'leap'], ['beam']] : [['beam', 'leap'], ['leap']]);
    if (this.phase === 2) return pick(near ? [throwing ? ['slam', 'slam', 'stomp'] : ['stomp', 'beam', 'stomp'], ['beam', 'leap', 'stomp']] : [throwing ? ['volley', 'beam', 'leap'] : ['beam', 'leap', 'stomp'], ['leap', 'stomp', 'beam'], ['rain', 'stomp']]);
    return pick([['rain', 'beam', 'leap'], throwing ? ['volley', 'slam', 'stomp', 'leap'] : ['stomp', 'leap', 'stomp', 'beam'], ['leap', 'leap', 'leap'], ['rain', 'stomp', 'stomp', 'beam']]);
  }

  protected think(dt: number) {
    if (this.burning && Math.random() < dt * 30) {
      const p = this.pos.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(this.scale * 0.55));
      this.stage.fx.flame.emit(p, new THREE.Vector3(0, 3, 0), ORANGE, 0.8, { size: 0.7, grow: 1.2 });
    }
    if (this.risen < 2.6) { this.rise(dt); return; }
    super.think(dt);
  }

  private rise(dt: number) {
    const stage = this.stage, A = this.angles;
    this.risen += dt;
    const k = Math.max(0, 1 - this.risen / 2.6);
    this.lift = -this.height * k;
    A.armL = A.armR = -2.2 * k;
    this.face(stage.feet, dt);
    if (Math.random() < dt * 20) stage.fx.dust(this.root.clone().add(new THREE.Vector3((Math.random() - 0.5) * 8, 0.2, (Math.random() - 0.5) * 8)), 3);
    if (Math.random() < dt * 3) stage.terrain.ripple(this.root, 1);
  }

  protected roam(dt: number, dist: number) {
    const stage = this.stage, A = this.angles;
    const speed = (this.phase === 1 ? 1.9 : this.phase === 2 ? 2.9 : 3.8);
    this.lift = 0;
    this.walkTo(stage.feet, dist < 9 ? 0 : speed, dt);
    this.stride += dt * speed * 0.62;
    const sw = Math.sin(this.stride);
    A.legL = sw * 0.5; A.legR = -sw * 0.5; A.armL = -sw * 0.35; A.armR = sw * 0.35; A.head *= 0.9;
    // every footfall shakes the ground
    const stepNo = Math.floor(this.stride / Math.PI);
    if (stepNo !== this.lastStep) {
      this.lastStep = stepNo;
      const foot = this.root.clone().addScaledVector(this.forward(), 1.5);
      stage.terrain.ripple(foot, 1.3);
      for (let i = 0; i < 6; i++) stage.fx.dust(foot.clone().add(new THREE.Vector3((Math.random() - 0.5) * 5, 0.2, (Math.random() - 0.5) * 5)), 2.5);
      stage.fx.sfx.at(foot).boom(1.4);
      stage.shake(foot, 2.5);
      if (this.burning) stage.nature.ignite(foot, 2.2, 0.8);
      for (const t of stage.world.blast(foot, 4)) stage.physics.removeTree(t);
    }
    this.plough(dt);
  }

  /** Walls in its way come down. */
  private plough(dt: number) {
    this.smashT -= dt;
    if (this.smashT > 0) return;
    this.smashT = 0.15;
    const c = this.root.clone().setY(this.root.y + this.lift + 3);
    if (this.stage.physics.smash(c, 4.6, this.forward(), 5) + this.stage.physics.smash(c.clone().setY(c.y + 5), 4.2, this.forward(), 5) > 2) this.stage.fx.sfx.at(c).crack();
  }

  private stand(dt: number) { const A = this.angles, k = Math.min(1, dt * 6); A.legL -= A.legL * k; A.legR -= A.legR * k; }
  private get eyes() { return this.root.clone().addScaledVector(this.forward(), this.scale * 0.32).setY(this.root.y + this.lift + this.scale * 1.92); }

  protected readonly moves: Record<string, Move> = {
    winded: (t, dt) => this.winded(t, dt),

    /** Both fists on the spot where the player stood. */
    slam: (t, dt) => {
      const stage = this.stage, A = this.angles, up = this.nightmare ? 1.0 : 1.3;
      if (this.at(0)) {
        this.aim.copy(stage.feet);
        this.horde.telegraph(this.aim, 10, up, '#ff3020');
        stage.fx.sfx.at(this.pos).warn();
      }
      this.face(this.aim, dt, 2);
      this.stand(dt);
      if (t < up) { A.armL = A.armR = -2.8 * Math.min(1, t / up); this.lean = -0.12 * (t / up); }
      this.strikeIn = up - t;
      this.strikeReach = 20;
      if (this.at(up)) {
        A.armL = A.armR = -0.8; this.lean = 0.45;
        stage.hitStop(0.08);
        stage.blast(this.aim, { radius: 10, strength: 12, breakRadius: 3.5, maxBreak: 16, hurtPlayer: 36, fx: 2.3, color: ORANGE, crater: 3.2, depth: 0.7, trees: 9, burn: 3 });
        stage.fx.shock(this.aim, ORANGE, 11, 0.5, 0.6);
      }
      if (t > up) { this.strikeIn = Infinity; A.armL = A.armR = -0.8 * Math.max(0, 1 - (t - up) / 0.9); }
      return t > up + (this.nightmare ? 0.7 : 1);
    },

    /** One great rock, thrown high. */
    boulder: (t, dt) => {
      const A = this.angles;
      if (this.at(0)) this.stage.fx.sfx.at(this.pos).warn();
      this.face(this.stage.feet, dt, 2);
      this.stand(dt);
      const k = Math.min(1, t);
      if (t < 1) { if (this.has('armR')) A.armR = -3 * k; if (this.has('armL')) A.armL = -3 * k; }
      if (this.at(1)) { this.toss(this.stage.feet.clone(), 2.0, true); A.armL = A.armR = -1; }
      if (t > 1) A.armL = A.armR = -Math.max(0, 1 - (t - 1) / 0.8);
      return t > 1.8;
    },

    /** Three rocks one after another, each asking for its own counter. The rhythm changes every time. */
    volley: (t, dt) => {
      const A = this.angles;
      if (this.at(0)) { this.stage.fx.sfx.at(this.pos).warn(); this.beat = [0.8, 0.8 + 0.55 + Math.random() * 0.4, 2.0 + Math.random() * 0.5]; }
      this.face(this.stage.feet, dt, 3);
      this.stand(dt);
      this.beat.forEach((b, i) => {
        const arm = (i % 2 === 0 && this.has('armR')) || !this.has('armL') ? 'armR' : 'armL';
        const k = 1 - Math.min(1, Math.max(0, b - t) / 0.5);
        if (t < b && b - t < 0.5) A[arm] = -3 * k;
        if (this.at(b)) { A[arm] = -0.9; this.toss(this.stage.head.clone().setY(this.stage.feet.y + 1), 1.15, i === 2); }
        else if (t > b) A[arm] += (0 - A[arm]) * Math.min(1, dt * 4);
      });
      return t > this.beat[2] + 0.5;
    },

    /** A foot comes down and the ground rolls away from it. Fly over it or break it. */
    stomp: (t, dt) => {
      const stage = this.stage, A = this.angles, up = this.nightmare ? 0.75 : 1.05;
      if (this.at(0)) { stage.fx.sfx.at(this.root).growl(up); this.side = Math.random() < 0.5 ? -1 : 1; }
      this.face(stage.feet, dt, 2);
      const leg = this.side < 0 ? 'legL' : 'legR';
      A[leg] = t < up ? -1.1 * Math.sin(Math.min(1, t / up) * Math.PI * 0.5) : 0;
      A.armL += (-0.6 - A.armL) * Math.min(1, dt * 5); A.armR += (-0.6 - A.armR) * Math.min(1, dt * 5);
      this.lean = t < up ? -0.15 * (t / up) : 0.1;
      if (this.at(up)) {
        const at = onGround(stage, this.root.x + Math.sin(this.yaw) * 2, this.root.z + Math.cos(this.yaw) * 2);
        stage.terrain.ripple(at, 2.2);
        stage.fx.sfx.at(at).boom(3);
        stage.shake(at, 6);
        for (let i = 0; i < 10; i++) stage.fx.dust(at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 7, 0.2, (Math.random() - 0.5) * 7)), 3);
        this.horde.shots.roll(at, this.nightmare ? 17 : 13, 48, 24, '#ff6a2a', this);
      }
      return t > up + 0.55;
    },

    /** Its gaze sets a line on fire across the ground, through where the player stands. */
    beam: (t, dt) => {
      const stage = this.stage, A = this.angles, charge = 1.15, sweep = this.nightmare ? 1.9 : 2.5;
      if (this.at(0)) {
        this.aim.copy(stage.feet);
        this.side = Math.random() < 0.5 ? -1 : 1;
        stage.fx.sfx.at(this.pos).growl(charge);
      }
      if (t < charge) this.aim.lerp(stage.feet, Math.min(1, dt * (this.nightmare ? 3 : 1)));
      this.stand(dt);
      this.face(this.aim, dt, 3);
      A.armL += (0.3 - A.armL) * Math.min(1, dt * 5); A.armR += (0.3 - A.armR) * Math.min(1, dt * 5);
      const eye = this.eyes;
      const dx = this.aim.x - this.root.x, dz = this.aim.z - this.root.z, d = Math.hypot(dx, dz) || 1;
      const target = (k: number) => { const o = (k * 2 - 1) * 15 * this.side; return onGround(stage, this.aim.x - (dz / d) * o, this.aim.z + (dx / d) * o); };
      if (t < charge) {
        // light gathers in the eyes, and a thin line shows where it will pass
        for (let i = 0; i < 3; i++) { const p = eye.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(2.4)); stage.fx.glow.emit(p, eye.clone().sub(p).multiplyScalar(2.6), ORANGE, 0.36, { size: 0.16 }); }
        for (let i = 0; i < 12; i++) if ((i + Math.floor(t * 12)) % 3 === 0) stage.fx.segs.line(target(i / 12).setY(target(i / 12).y + 0.1), target((i + 1) / 12).setY(target((i + 1) / 12).y + 0.1), 0.05, RED);
        return false;
      }
      const k = (t - charge) / sweep;
      this.strikeIn = charge + sweep / 2 - t;
      this.strikeReach = 40;
      if (k >= 1) { this.strikeIn = Infinity; return t > charge + sweep + 0.4; }
      const end = target(k);
      const wob = 1 + 0.15 * Math.sin(t * 60);
      stage.fx.segs.line(eye, end, 0.18 * wob, WHITE);
      stage.fx.segs.line(eye, end, 0.42 * wob, ORANGE);
      stage.fx.segs.line(eye, end, 0.75 * wob, new THREE.Color('#7a1c08'));
      stage.fx.sparks(end, ORANGE, 6, 7);
      stage.fx.flame.emit(end, new THREE.Vector3((Math.random() - 0.5) * 3, 5, (Math.random() - 0.5) * 3), ORANGE, 0.7, { size: 1, grow: 1.6 });
      this.burnAlong(eye, end, 0.7, 26);
      if (Math.floor(t * 9) !== Math.floor((t - dt) * 9)) {
        stage.fx.sfx.at(end).sear();
        stage.nature.ignite(end, 1.8, 0.9);
        stage.terrain.burn(end, 1.6, 0.9);
        stage.physics.throwing = false;
        stage.physics.explode(end, 2.6, 6, { breakRadius: 1, maxBreak: 3 });
        const hit = stage.physics.raycast(eye, end.clone().sub(eye).normalize(), eye.distanceTo(end));
        if (hit?.piece && !hit.piece.owner) stage.physics.explode(hit.point, 2.2, 6, { breakRadius: 1, maxBreak: 3 });
        stage.physics.throwing = true;
      }
      return false;
    },

    /** It jumps. The whole of it. */
    leap: (t, dt) => {
      const stage = this.stage, A = this.angles, crouch = this.phase > 2 ? 0.5 : 0.8, air = 1.25;
      if (t < crouch) {
        const k = t / crouch;
        this.face(stage.feet, dt, 5);
        A.legL = -0.7 * k; A.legR = -0.7 * k; this.lift = -0.22 * this.scale * k; this.lean = 0.35 * k; A.armL = A.armR = 0.7 * k;
        return false;
      }
      if (this.at(crouch)) {
        this.from.copy(this.root);
        // it comes down just in front of the player, not on top of them
        this.aim.subVectors(this.root, stage.feet).setY(0);
        const d = this.aim.length() || 1;
        this.aim.multiplyScalar(Math.min(6.5, d) / d).add(stage.feet);
        this.aim.y = stage.ground(this.aim.x, this.aim.z);
        this.horde.telegraph(this.aim, 11, air, '#ff3020');
        stage.fx.sfx.at(this.root).boom(2); stage.fx.sfx.at(this.root).roar();
        for (let i = 0; i < 12; i++) stage.fx.dust(this.root.clone().add(new THREE.Vector3((Math.random() - 0.5) * 8, 0.2, (Math.random() - 0.5) * 8)), 3);
      }
      const k = Math.min(1, (t - crouch) / air);
      this.strikeIn = crouch + air - t;
      this.strikeReach = 26;
      this.lean *= 0.9;
      this.root.lerpVectors(this.from, this.aim, k);
      this.root.y = this.from.y + (this.aim.y - this.from.y) * k;
      this.lift = Math.sin(k * Math.PI) * 17;
      A.armL = A.armR = -2.6 * Math.min(1, k * 2); A.legL = 0.4 * (1 - k); A.legR = -0.4 * (1 - k);
      this.plough(dt);
      if (this.at(crouch + air)) {
        this.lift = 0; this.lean = 0.4; A.armL = A.armR = -0.7;
        stage.hitStop(0.09);
        stage.blast(this.aim, { radius: 11, strength: 14, breakRadius: 4, maxBreak: 18, hurtPlayer: 42, fx: 2.4, color: ORANGE, crater: 4, depth: 0.9, trees: 10, burn: 3 });
        this.horde.shots.roll(this.aim, 16, 34, 20, '#ff6a2a', this);
      }
      if (k >= 1) this.strikeIn = Infinity;
      return t > crouch + air + 0.6;
    },

    /** The sky answers. Burning rock, each landing marked before it comes. */
    rain: (t, dt) => {
      const stage = this.stage, A = this.angles;
      if (this.at(0)) { stage.fx.sfx.at(this.pos).roar(); this.say('Look up', '#ff8a3a'); }
      this.stand(dt);
      this.face(stage.feet, dt, 2);
      A.armL += (-2.9 - A.armL) * Math.min(1, dt * 5); A.armR += (-2.9 - A.armR) * Math.min(1, dt * 5); A.head = -0.5; this.lean = -0.15;
      for (let i = 0; i < 9; i++) {
        if (!this.at(0.6 + i * 0.3)) continue;
        const f = stage.feet, a = Math.random() * 6.28, r = i % 3 === 0 ? 0 : 4 + Math.random() * 9;
        const at = onGround(stage, f.x + Math.cos(a) * r, f.z + Math.sin(a) * r);
        const from = at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 30, 48, (Math.random() - 0.5) * 30));
        this.horde.telegraph(at, 4.6, 1.7, '#ff7030');
        this.horde.shots.lob(from, at.clone().setY(at.y + (r ? 0 : 1)), 1.7, { damage: 20, blast: 4.6, size: 0.85, color: '#ff7030', rock: true, by: this });
      }
      if (t > 3.4) { A.armL *= 0.9; A.armR *= 0.9; A.head *= 0.9; }
      return t > 3.9;
    },
  };
  private beat = [0, 0, 0];

  private toss(target: THREE.Vector3, time: number, big: boolean) {
    const stage = this.stage;
    const from = this.root.clone().addScaledVector(this.forward(), 3).setY(this.root.y + this.height + 1.5);
    if (big) this.horde.telegraph(onGround(stage, target.x, target.z), 6.5, time, '#ff3020');
    this.horde.shots.lob(from, target, time, { damage: big ? 30 : 18, blast: big ? 6.5 : 4, size: big ? 1.5 : 0.9, color: '#ff7030', rock: true, big, by: this });
    stage.fx.sfx.at(from).whoosh();
    stage.fx.sfx.at(from).boom(1);
  }
}
Horde.makers.colossus = (h, x, z, hp) => new Colossus(h, x, z, hp);
