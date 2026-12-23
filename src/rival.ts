import * as THREE from 'three';
import { ease, Enemy, Horde } from './enemies';
import { mageParts } from './folk';
import type { ShotOpts } from './shots';
import { PLAY_RADIUS } from './terrain';

const VIOLET = new THREE.Color('#c060ff'), PALE = new THREE.Color('#e0a0ff');

/**
 * Another mage. Floats, blinks, and throws spells of its own. Its great orb can
 * be sent back, and it will send it back again, faster each time, until one of
 * you misses. On Nightmare it also comes at you with a blade and hides among
 * copies of itself.
 */
export class Rival extends Enemy {
  private t = 0;
  private attackCd = 2;
  private blinkCd = 4;
  private orbit = Math.random() < 0.5 ? 1 : -1;
  private casting = 0;
  private summoned = false;
  private phase = 1;
  private orbCd = 7;
  private bladeCd = 6;
  /** Closing in with the blade: seconds since it appeared, or -1. */
  private blade = -1;

  constructor(horde: Horde, x: number, z: number, hp: number, private pace: number, private readonly copy = false) {
    super(horde, 'rival', 1.3, hp, mageParts(), x, z, copy ? 50 : 1500, 150);
    this.radius = 1.0;
    if (!copy) this.addBar(2.2);
    this.stiff.elbowR = -0.75; // that hand holds the staff upright
    this.blinkFx();
  }

  readonly entrance = { long: 5.4, name: 2.5, again: 1.8 };
  private readonly berth = new THREE.Vector3();
  /** There, and there, and then here: three steps through nothing, each one closer. */
  protected enter(t: number, dt: number) {
    const s = this.stage, A = this.angles, b = this.berth;
    if (!b.lengthSq()) b.copy(this.root);
    const dx = b.x - s.feet.x, dz = b.z - s.feet.z, n = t < 0.75 ? 0 : t < 1.5 ? 1 : 2;
    const a = [0.5, -0.38, 0][n], far = [1.6, 1.25, 1][n];
    this.root.set(s.feet.x + (dx * Math.cos(a) - dz * Math.sin(a)) * far, 0, s.feet.z + (dx * Math.sin(a) + dz * Math.cos(a)) * far);
    this.root.y = s.ground(this.root.x, this.root.z);
    if (this.cue(0.05) || this.cue(0.75) || this.cue(1.5)) { this.yaw = Math.atan2(s.feet.x - this.root.x, s.feet.z - this.root.z); this.blinkFx(); s.shake(this.root, 1.5); }
    this.face(s.feet, dt, 9);
    // the staff goes up, and comes down
    const up = ease(t, 2.1, 2.7) * (1 - ease(t, 3.5, 3.62));
    A.armR = -0.35 - 1.7 * up; A.armL = -0.2 - 0.5 * up; A.head = -0.2 * up; A.legL = -0.2; A.legR = 0.25; this.lean = -0.06 * up;
    if (up > 0.6 && Math.random() < dt * 14) { const top = this.pos.clone().setY(this.pos.y + 3); s.fx.segs.bolt(top, top.clone().add(new THREE.Vector3((Math.random() - 0.5) * 5, 2 + Math.random() * 3, (Math.random() - 0.5) * 5)), VIOLET, 0.2, 0.03); s.fx.glowAt(top, VIOLET, 3); }
    if (this.cue(2.7)) s.fx.sfx.at(this.pos).charge(0.8);
    if (this.cue(3.6)) { s.fx.shock(this.root, VIOLET, 11, 0.7, 0.5); s.fx.sfx.at(this.root).boom(1.8); s.fx.sfx.at(this.root).thunder(); s.terrain.ripple(this.root, 1.4); s.shake(this.root, 5); s.fx.glow.burst(this.pos.clone(), 70, 9, VIOLET, 0.9, { size: 0.1 }); }
  }

  private bolt(spread: number) {
    const stage = this.stage, from = this.pos.clone().setY(this.pos.y + 1.2);
    const aim = stage.head.clone().setY(stage.head.y - 0.3).add(new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread * 0.5, (Math.random() - 0.5) * spread));
    this.horde.shots.fire(from, aim, 17 * this.pace, { damage: 10, blast: 2.2, size: 0.22, color: '#c060ff', by: this });
    stage.fx.sfx.at(from).cast();
  }

  private blinkFx() {
    const fx = this.stage.fx;
    const c = VIOLET;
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
    if (this.copy) return;
    if (this.horde.nightmare && this.phase < 3 && this.hp < this.maxHp * (this.phase === 1 ? 0.68 : 0.36)) {
      this.phase++;
      this.pace *= 1.12;
      this.horde.onTurn(this, this.phase);
      this.horde.announce(this.phase === 2 ? 'Which one is real?' : 'The Rival stops holding back', '#c060ff');
      for (let i = 0; i < this.phase; i++) {
        const a = (i / this.phase) * 6.28 + Math.random();
        const e = new Rival(this.horde, this.stage.feet.x + Math.cos(a) * 16, this.stage.feet.z + Math.sin(a) * 16, 1, this.pace, true);
        this.horde.list.push(e);
      }
      this.blink();
      return;
    }
    if (!this.horde.nightmare && !this.summoned && this.hp < this.maxHp * 0.5) {
      this.summoned = true;
      this.horde.announce('The Rival calls for help', '#c060ff');
      for (let i = 0; i < 2; i++) {
        const a = Math.random() * 6.28;
        this.horde.spawn('golem', this.stage.feet.x + Math.cos(a) * 12, this.stage.feet.z + Math.sin(a) * 12);
      }
    }
  }

  protected reeling() { this.blade = -1; this.casting = 0; this.attackCd = 1; this.blinkCd = Math.max(this.blinkCd, 1); }

  /** Off balance it drops out of the air, where it can be reached. */
  protected reel(dt: number) {
    super.reel(dt);
    this.lift += (0.1 - this.lift) * Math.min(1, dt * 6);
    this.root.y = this.stage.ground(this.root.x, this.root.z);
  }

  /** Its own orb is coming back at it. True if it bats it away again. */
  rallied(o: ShotOpts, speed: number) {
    const n = o.rally ?? 99, max = this.horde.nightmare ? 4 : 2;
    if (n >= max || this.stun > 0 || !this.alive) {
      if (n < 99) { this.horde.shots.say('MISSED IT', this.pos, '#ffe9a0', 1, 1.3); this.stagger(4.5); }
      return false;
    }
    this.casting = 0.35;
    const from = this.pos.clone().setY(this.pos.y + 0.6);
    this.horde.shots.fire(from, this.stage.head.clone().setY(this.stage.head.y - 0.25), Math.min(46, speed * 1.18), { ...o, rally: n + 1, homing: undefined, damage: o.damage + 3 });
    this.stage.fx.shock(from, PALE, 2.2, 0.25, 0.7);
    this.stage.fx.sfx.at(from).zap();
    this.stage.fx.sfx.at(from).perfect();
    return true;
  }

  private orb() {
    const from = this.pos.clone().setY(this.pos.y + 1.6);
    this.casting = 1.3;
    this.stage.fx.sfx.at(this.pos).growl(0.9);
    this.stage.after(0.9, () => {
      if (!this.alive || this.stun > 0) return;
      from.copy(this.pos).y += 1.6;
      this.horde.shots.fire(from, this.stage.head, 13 * this.pace, { damage: 24, blast: 3.4, size: 0.55, color: '#e070ff', homing: 1.4, rally: 0, back: 200, big: true, by: this });
      this.stage.fx.sfx.at(from).cast();
    });
  }

  /** Appears an arm's length away, blade up, and cuts. The moment to counter is as it swings. */
  private slash(dt: number) {
    const stage = this.stage, A = this.angles, up = 0.85;
    this.blade += dt;
    const t = this.blade;
    this.face(stage.feet, dt, 9);
    this.lift += (0.35 - this.lift) * Math.min(1, dt * 8);
    A.armR = t < up ? -2.9 : -0.2; A.armL = -0.6;
    this.strikeIn = up - t;
    this.strikeReach = 5;
    if (t < up) {
      const a = this.root.clone().setY(this.root.y + this.lift + 3.1), b = a.clone().addScaledVector(this.forward(), -0.8).setY(a.y + 1.3);
      stage.fx.segs.line(a, b, 0.05, PALE);
      stage.fx.segs.line(a, b, 0.12, VIOLET);
      return;
    }
    if (t - dt < up) {
      this.strikeIn = Infinity;
      const side = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const mid = this.pos.clone().addScaledVector(this.forward(), 2.2);
      for (let i = 0; i < 7; i++) stage.fx.segs.timedLine(mid.clone().addScaledVector(side, 2.4 - i * 0.7).setY(mid.y + 1.3 - i * 0.35), mid.clone().addScaledVector(side, 1.7 - i * 0.7).setY(mid.y + 0.95 - i * 0.35), 0.06, i % 2 ? VIOLET : PALE, 0.3);
      stage.fx.sfx.at(mid).blade();
      if (Math.hypot(this.root.x - stage.feet.x, this.root.z - stage.feet.z) < 5.4 && stage.feet.y < this.root.y + 3) stage.onHurt(28, this.pos);
    }
    if (t > up + 0.5) { this.blade = -1; this.blink(); }
  }

  protected onDeath() {
    if (this.copy) { this.blinkFx(); return; }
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
    if (this.blade >= 0) { this.slash(dt); return; }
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

    if (this.copy) {
      // a copy throws the odd bolt, and bursts at a touch
      this.attackCd -= dt;
      if (this.attackCd > 0) return;
      this.attackCd = 3 + Math.random() * 2;
      this.casting = 0.6;
      this.bolt(0.8);
      return;
    }
    this.blinkCd -= dt;
    if (this.blinkCd <= 0) { this.blink(); return; }
    this.orbCd -= dt;
    this.bladeCd -= dt;

    this.attackCd -= dt;
    if (this.attackCd > 0) return;
    this.attackCd = (2.6 + Math.random() * 0.8) / this.pace;
    this.casting = 0.7;
    const nightmare = this.horde.nightmare;
    if (nightmare && this.phase > 1 && this.bladeCd <= 0) {
      this.bladeCd = this.phase === 3 ? 5 : 8;
      this.blinkFx();
      const a = Math.atan2(dz, dx) + (Math.random() - 0.5) * 1.6;
      this.root.set(player.x + Math.cos(a) * 3.6, 0, player.z + Math.sin(a) * 3.6);
      this.root.y = stage.ground(this.root.x, this.root.z);
      this.blinkFx();
      this.blade = 0;
      this.blinkCd = Math.max(this.blinkCd, 2);
      return;
    }
    if (this.orbCd <= 0) {
      this.orbCd = nightmare ? 9 : 12;
      this.attackCd = 3.4;
      this.blinkCd = Math.max(this.blinkCd, 6); // it stays to finish the exchange
      this.orb();
      return;
    }
    if (Math.random() < 0.6) {
      // a volley of hex bolts; on Nightmare the beat between them is never the same twice
      let at = 0;
      for (let i = 0; i < (nightmare ? 5 : 3); i++) {
        stage.after(at, () => { if (this.alive && this.stun <= 0) this.bolt(nightmare ? 0.4 : 1.2); });
        at += nightmare ? 0.18 + Math.random() * 0.42 : 0.16;
      }
      stage.fx.sparks(this.pos.clone().setY(this.pos.y + 1.2), VIOLET, 20, 3);
    } else {
      // skyfall: marked circles, then lightning
      stage.fx.sfx.warn();
      for (let i = 0; i < (nightmare ? 5 : 3); i++) {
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

Horde.makers.rival = (h, x, z, hp, pace) => new Rival(h, x, z, hp ?? 260, pace);
