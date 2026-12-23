import * as THREE from 'three';
import { golemParts, Horde, part, type PartDef, type Swing } from './enemies';
import { onGround, type Move } from './boss';
import { Giant } from './giant';
import { TILE } from './atlas';

type V3 = [number, number, number];

/**
 * The Cinder King. A body of molten rock in black glass armor, with a hammer.
 * While it burns it shrugs off most of what hits it and sets light to whatever
 * it touches. Water puts it out: then it turns grey and brittle, and that is
 * the time to break it.
 */
function parts(): PartDef[] {
  const G = '#6d5f7c', RIM = '#ff9a48', M = TILE.steel, FIRE = '#ff6a18', out: PartDef[] = golemParts('#ffb040', true, { kit: 'titan', tint: '#8a5a4c', bright: 0.9, heat: 2, shards: false });
  const hip: V3 = [0, 0.8, 0], neck: V3 = [0, 1.66, 0], hand: V3 = [0.68, 1.56, 0], elbow: V3 = [0, -0.46, 0], flame = (size: V3, at: V3, pivot: V3, swing: Swing, more: Partial<PartDef>): PartDef => ({ shape: 'flame', size, offset: at, pivot, swing, tile: TILE.glow, tint: '#ff9a30', glow: 0.85, ...more });
  for (const s of [-1, 1]) {
    const m = s < 0 ? '~' : '', S = s < 0 ? 'L' : 'R', arm = `arm${S}` as Swing, at: V3 = [s * 0.68, 1.56, 0];
    out.push(
      part(`${m}iron.pauldron`, arm, at, M, { tint: G, plate: 'shoulder' + S, by: 1.12 }),
      ...[0, 1, 2].map((k) => flame([0.17, 0.42 - k * 0.07, 0.17], [s * (0.08 + k * 0.13), 0.6 - k * 0.12, -0.16 + k * 0.05], at, arm, { plate: 'shoulder' + S, rot: [-0.3, k, -s * (0.25 + k * 0.3)] })),
      part(`${m}iron.breast`, 'none', hip, M, { tint: G, plate: 'chest' + S }),
      part(`${m}iron.greave`, `knee${S}` as Swing, [s * 0.25, 0.8, 0], M, { tint: G, plate: 'shin' + S, joint: [0, -0.4, 0] }),
      part(`${m}iron.gaunt`, `elbow${S}` as Swing, at, M, { tint: G, joint: elbow, by: [1.1, 1, 1.1] }),
      // the crown, and a beard of fire
      part('spike', 'head', neck, M, { tint: RIM, plate: 'crown', by: [0.3, 0.42, 0.3], move: [s * 0.19, 0.6, 0.1], rot: [-0.15, 0, -s * 0.25] }),
      part('spike', 'head', neck, M, { tint: RIM, plate: 'crown', by: [0.28, 0.32, 0.28], move: [s * 0.23, 0.55, -0.14], rot: [0.2, 0, -s * 0.38] }),
      flame([0.15, 0.4, 0.13], [s * 0.09, -0.12, 0.21], neck, 'head', { rot: [Math.PI - 0.25, 0, -s * 0.2], tint: '#ff7a20', glow: 0.8 }),
    );
  }
  out.push(
    flame([0.17, 0.5, 0.15], [0, -0.16, 0.24], neck, 'head', { rot: [Math.PI - 0.2, 0.5, 0], tint: '#ff7a20', glow: 0.8 }),
    part('spike', 'head', neck, M, { tint: RIM, plate: 'crown', by: [0.36, 0.52, 0.36], move: [0, 0.66, 0.17], rot: [-0.12, 0, 0] }),
    part('iron.belt', 'head', neck, M, { tint: RIM, plate: 'crown', by: [0.68, 1, 0.92], move: [0, 0.37, 0] }),
    part('iron.belt', 'hips', hip, M, { tint: G, by: [1.12, 1.3, 1.15] }),
    // the hammer, held across the fist
    part('spike', 'elbowR', hand, TILE.steel, { tint: '#8a7a70', joint: elbow, by: [0.32, 2, 0.32], move: [0, -0.62, 0.5], rot: [1.5708, 0, 0] }),
    part('hammer', 'elbowR', hand, TILE.golem, { tint: G, bright: 2.2, joint: elbow, move: [0, -0.62, 1.42], ember: FIRE, heat: 1.4 }),
    ...[-1, 1].map((s) => flame([0.3, 0.42, 0.3], [0, -0.62 - s * 0.5, 1.42], hand, 'elbowR', { joint: elbow, rot: [s > 0 ? Math.PI : 0, 0, 0] })),
  );
  return out;
}

const COLD = new THREE.Color('#6d6a70');

export class CinderKing extends Giant {
  /** Seconds until it catches fire again after being put out. */
  private quenched = 0;
  private hits = [0, 0, 0, 0, 0, 0, 0];

  constructor(horde: Horde, x: number, z: number, hp = 4400) {
    super(horde, 'cinder', 5.6, hp, parts(), x, z, 3200, 240);
    this.cover = ['chestL', 'chestR'];
    const k = hp / 4400;
    for (const s of ['L', 'R']) { this.armor('chest' + s, 380 * k); this.armor('shoulder' + s, 220 * k); this.armor('shin' + s, 200 * k); }
    this.armor('crown', 260 * k);
    this.limbs.armL = this.limbs.armR = 340 * k * horde.toughness;
    this.burning = true;
    this.hot.set('#ff9030');
    this.warn = '#ff6a10';
  }

  /** Out of the fire, for a while. */
  soak(seconds: number) {
    super.soak(seconds);
    if (!this.alive) return;
    if (this.quenched <= 0) {
      this.say('The fire goes out', '#a8dcff');
      this.stage.fx.sfx.at(this.pos).whoosh();
      for (let i = 0; i < 30; i++) this.stage.fx.smoke.emit(this.pos.clone().add(new THREE.Vector3().randomDirection().multiplyScalar(5)), new THREE.Vector3((Math.random() - 0.5) * 3, 3 + Math.random() * 3, (Math.random() - 0.5) * 3), new THREE.Color('#e8eef4'), 2, { size: 2.6, grow: 2, alpha: 0.32, drag: 0.8 });
      this.glowing(false);
    }
    this.quenched = 11;
    this.burning = false;
  }

  private glowing(on: boolean) {
    const ph = this.stage.physics;
    for (const p of this.parts) {
      if (p.piece.gone) continue;
      if (p.def.ember) ph.setEmber(p.piece, on ? p.def.heat ?? 1 : 0.03);
      if (!p.def.glow || p.def.core) continue;
      ph.setGlow(p.piece, on ? p.def.glow ?? 1 : 0.05);
      if (on) p.tint.set(p.def.tint ?? '#ffffff'); else p.tint.copy(COLD);
      ph.tint(p.piece, p.tint);
    }
  }

  protected resist(kind: string) { return this.quenched > 0 ? 1.7 : kind === 'fire' ? 0.2 : 0.75; }

  protected onPhase(n: number) {
    this.stage.fx.sfx.at(this.pos).roar();
    this.stage.fx.shock(this.pos, this.hot, 14, 0.6, 0.6);
    this.quenched = Math.min(this.quenched, 0.01);
    if (n === 2) { this.say('The King takes up his fire', '#ff9a3a'); this.begin('furnace', 'hammer'); }
    else { this.say('Everything burns', '#ff7a2a'); this.begin('furnace', 'rain', 'leap'); }
  }

  protected rest() { return this.nightmare ? [1.8, 1.4, 1][this.phase - 1] : this.phase > 1 ? 2.2 : 3.2; }

  protected plan(dist: number): string[] {
    const near = dist < 20, right = this.has('armR'), left = this.has('armL');
    const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
    const strike = right ? 'hammer' : 'stomp';
    if (!this.nightmare) {
      if (this.phase === 1) return pick(near ? [[strike], ['stomp']] : [[right ? 'hammer' : 'beam'], [left ? 'embers' : 'beam']]);
      return pick(near ? [[strike, 'stomp'], ['furnace']] : [['embers', strike], ['beam'], ['leap']]);
    }
    if (this.phase === 1) return pick(near ? [[strike, strike], ['stomp', strike, 'embers']] : [['embers', strike], ['beam', 'leap'], [strike, 'embers', 'stomp']]);
    if (this.phase === 2) return pick([['embers', strike, 'leap'], ['furnace', strike, 'stomp'], ['beam', 'embers', strike]]);
    return pick([['rain', 'beam', 'leap'], [strike, strike, strike], ['leap', 'furnace', 'embers', 'beam'], ['embers', 'rain', 'stomp', strike]]);
  }

  protected think(dt: number) {
    if (this.quenched > 0) {
      this.quenched -= dt;
      dt *= 0.72; // cold rock moves slowly
      if (this.quenched <= 0) { this.wet = 0; this.burning = true; this.glowing(true); this.stage.fx.sfx.at(this.pos).growl(0.8); }
    }
    super.think(dt);
  }

  protected own(): Record<string, Move> { return {
    /** The hammer comes down and a line of fire bursts out of the ground toward the player. */
    hammer: (t, dt) => {
      const stage = this.stage, A = this.angles, up = this.nightmare ? 0.95 : 1.25;
      if (this.at(0)) {
        this.aim.copy(stage.feet);
        stage.fx.sfx.at(this.pos).growl(up);
        const d = Math.hypot(this.aim.x - this.root.x, this.aim.z - this.root.z);
        for (let i = 0; i < 7; i++) this.horde.telegraph(this.along(6 + i * Math.max(3.2, (d + 4 - 6) / 6)), 2.6, up + i * 0.07, '#ff8a20');
        this.hits = Array.from({ length: 7 }, (_, i) => 6 + i * Math.max(3.2, (d + 4 - 6) / 6));
      }
      this.face(this.aim, dt, 3);
      this.stand(dt);
      this.strikeIn = up - t; this.strikeReach = 24;
      if (t < up) { A.armR = -3.0 * Math.min(1, (t / up) * 1.3); A.armL = -0.5; this.lean = -0.2 * (t / up); }
      if (this.at(up)) {
        A.armR = -0.75; this.lean = 0.5;
        stage.hitStop(0.07);
        stage.shake(this.root, 7);
        this.hits.forEach((r, i) => stage.after(i * 0.07, () => {
          if (!this.alive) return;
          const at = this.along(r);
          stage.blast(at, { radius: 3.4, strength: 10, breakRadius: 1.4, maxBreak: 5, hurtPlayer: 34, fx: 1.3, color: this.hot, burn: 2.6, crater: 1.6, depth: 0.5, lift: 1 });
          stage.nature.ignite(at, 2.6, 0.9);
          for (let k = 0; k < 6; k++) stage.fx.flame.emit(at, new THREE.Vector3((Math.random() - 0.5) * 3, 7 + Math.random() * 6, (Math.random() - 0.5) * 3), this.hot, 0.8, { size: 1.4, grow: 1.4 });
        }));
      }
      if (t > up) { this.strikeIn = Infinity; A.armR = -0.75 * Math.max(0, 1 - (t - up) / 1.1); }
      return t > up + 0.95;
    },

    /** A fistful of burning coals flung in a fan: the middle ones are meant for you. */
    embers: (t, dt) => {
      const stage = this.stage, A = this.angles, arm = this.has('armL') ? 'armL' : 'armR', n = this.nightmare ? 7 : 5;
      if (this.at(0)) stage.fx.sfx.at(this.pos).warn();
      this.face(stage.feet, dt, 3);
      this.stand(dt);
      A[arm] = t < 0.7 ? -2.6 * (t / 0.7) : -2.6 + 3.2 * Math.min(1, (t - 0.7) / 0.5);
      for (let i = 0; i < n; i++) {
        if (!this.at(0.7 + i * 0.09)) continue;
        const from = this.root.clone().addScaledVector(this.forward(), 3).setY(this.root.y + this.scale * 1.7);
        const to = stage.head.clone().setY(stage.head.y - 0.4).sub(from);
        const a = (i - (n - 1) / 2) * 0.13;
        const dir = to.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), a).add(from);
        this.horde.shots.fire(from, dir, 19, { damage: 15, blast: 2.8, size: 0.5, color: '#ff8a20', by: this, back: 120 });
        stage.fx.sfx.at(from).cast();
      }
      return t > 1.5;
    },

    /** It drives its fists into the earth and fire runs out through the grass. */
    furnace: (t, dt) => {
      const stage = this.stage, A = this.angles, up = 1.2;
      if (this.at(0)) { stage.fx.sfx.at(this.pos).growl(up); this.horde.telegraph(this.root, 12, up, '#ff6a10'); }
      this.stand(dt);
      if (t < up) { A.armL = A.armR = -2.8 * (t / up); this.lean = -0.1; }
      else { A.armL = A.armR = -0.6; this.lean = 0.75; }
      if (this.at(up)) {
        stage.blast(this.root, { radius: 12, strength: 12, breakRadius: 3, maxBreak: 12, hurtPlayer: 34, fx: 2, color: this.hot, burn: 9, trees: 12 });
        this.horde.shots.roll(this.root, 14, 44, 22, '#ff8a20', this);
        for (let r = 6; r < 34; r += 5) stage.after(r / 14, () => { if (!this.alive) return; for (let k = 0; k < 5; k++) { const a = Math.random() * 6.28; stage.nature.ignite(onGround(stage, this.root.x + Math.cos(a) * r, this.root.z + Math.sin(a) * r), 2.5, 0.8); } });
      }
      return t > up + 1.3;
    },
  }; }

  private along(r: number) {
    const dx = this.aim.x - this.root.x, dz = this.aim.z - this.root.z, d = Math.hypot(dx, dz) || 1;
    return onGround(this.stage, this.root.x + (dx / d) * r, this.root.z + (dz / d) * r);
  }
}
Horde.makers.cinder = (h, x, z, hp) => new CinderKing(h, x, z, hp);
