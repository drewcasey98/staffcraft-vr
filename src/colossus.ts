import * as THREE from 'three';
import { golemParts, ease, Horde, part, type PartDef, type Swing } from './enemies';
import { Giant } from './giant';
import { TILE } from './atlas';

type V3 = [number, number, number];
const RED = new THREE.Color('#ff3020');

/** Iron over everything that matters: shoulders, shins, brow, and two halves across the chest. */
function plates(): PartDef[] {
  const IRON = '#c6cfe6', DARK = '#8e98b8', GOLD = '#ffc864', M = TILE.steel, out: PartDef[] = [];
  const hip: V3 = [0, 0.8, 0], neck: V3 = [0, 1.66, 0];
  for (const s of [-1, 1]) {
    const m = s < 0 ? '~' : '', S = s < 0 ? 'L' : 'R', arm = `arm${S}` as Swing, sh = 'shoulder' + S, at: V3 = [s * 0.68, 1.56, 0];
    out.push(
      part(`${m}iron.pauldron`, arm, at, M, { tint: IRON, plate: sh }),
      ...[-0.16, 0.12].map((z, i) => part('spike', arm, at, TILE.bone, { tint: '#f4e6c8', plate: sh, by: [0.42, 0.34 - i * 0.06, 0.42], move: [s * 0.13, 0.5, z], rot: [z * 1.5, 0, -s * 0.4] })),
      part(`${m}iron.breast`, 'none', hip, M, { tint: IRON, plate: 'chest' + S }),
      part(`${m}iron.greave`, `knee${S}` as Swing, [s * 0.25, 0.8, 0], M, { tint: IRON, plate: 'shin' + S, joint: [0, -0.4, 0] }),
      part(`${m}iron.gaunt`, `elbow${S}` as Swing, at, M, { tint: DARK, joint: [0, -0.46, 0], by: [1.08, 0.95, 1.08] }),
      part(`${m}horn`, 'head', neck, TILE.bone, { tint: '#f4e6c8', plate: 'helm', move: [s * 0.23, 0.36, 0.02], by: 1.12 }),
    );
  }
  out.push(
    part('iron.helm', 'head', neck, M, { tint: IRON, plate: 'helm' }),
    part('iron.belt', 'hips', hip, M, { tint: GOLD, by: [1.12, 1.15, 1.15] }),
    part('man.tail', 'hips', [0, 0.8, 0.27], TILE.cloth, { tint: '#e03a2c', by: [1.7, 0.95, 1.4], rot: [-0.08, 0, 0] }),
    part('man.cape', 'cape', [0, 1.5, -0.32], TILE.cloth, { tint: '#b02c22', by: [1.9, 1.5, 1.6] }),
  );
  return out;
}

/** The first boss: a golem taller than the chapel, plated from brow to shin. */
export class Colossus extends Giant {
  constructor(horde: Horde, x: number, z: number, hp = 1800) {
    super(horde, 'colossus', 6, hp, [...golemParts('#ff5a28', true, { kit: 'titan', bright: 2, heat: 1, shards: false }), ...plates()], x, z, 2500, 260);
    this.cover = ['chestL', 'chestR'];
    const k = hp / 4200;
    this.armor('chestL', 330 * k); this.armor('chestR', 330 * k);
    this.armor('shoulderL', 210 * k); this.armor('shoulderR', 210 * k);
    this.armor('shinL', 190 * k); this.armor('shinR', 190 * k);
    this.armor('helm', 240 * k);
    this.limbs.armL = this.limbs.armR = 300 * k * horde.toughness;
  }

  readonly entrance = { long: 8.2, name: 5.1, again: 4.3 };
  /** One fist out of the ground, then the other, and then it hauls itself up between them, cold, and wakes. */
  protected enter(t: number, dt: number) {
    const A = this.angles, { fx } = this.stage, ph = this.stage.physics;
    const push = ease(t, 2.5, 4.3), wake = ease(t, 4.9, 5.6);
    this.face(this.stage.feet, dt);
    this.lift = -this.height * (1.0 - 0.13 * ease(t, 1.2, 1.5)) * (1 - push);
    const up = -3.05, down = -1.15;
    A.armR = THREE.MathUtils.lerp(up * ease(t, 0.95, 1.3), down, ease(t, 1.7, 2.6)) * (1 - ease(t, 3.9, 4.7)) + 0.35 * wake * (1 - ease(t, 6.6, 7.2));
    A.armL = THREE.MathUtils.lerp(up * ease(t, 1.75, 2.1), down, ease(t, 2.3, 2.9)) * (1 - ease(t, 3.9, 4.7)) + 0.35 * wake * (1 - ease(t, 6.6, 7.2));
    // it comes up bent double, stands with its head hanging, and lifts it
    this.lean = 0.62 * (1 - ease(t, 3.4, 4.6)) * ease(t, 2, 2.6) - 0.2 * wake * (1 - ease(t, 6.4, 7));
    A.head = 0.62 * (1 - wake) - 0.25 * wake * (1 - ease(t, 6.3, 7));
    const step = ease(t, 6.7, 7.15) * (1 - ease(t, 7.25, 7.42));
    A.legR = -0.85 * step; A.legL = 0.14 * step;
    this.stiff.elbowL = this.stiff.elbowR = -0.08 - 0.5 * push;
    this.quake(dt, t < 4.4 ? 0.4 + 0.6 * ease(t, 0, 1.4) : 0);
    // the fire in the cracks: hardly there, then all at once
    const heat = t < 4.9 ? 0.05 : 1 + 1.6 * Math.max(0, 1 - Math.abs(t - 5.6) / 0.8);
    for (const p of this.parts) if (p.def.ember && !p.piece.gone) ph.setEmber(p.piece, heat);
    for (const p of this.parts) if (p.def.glow && !p.piece.gone) ph.setGlow(p.piece, (p.def.glow ?? 1) * (t < 4.9 ? 0.04 : 1));
    if (this.cue(0.15)) fx.sfx.at(this.root).rumble(4.4, 0.9);
    if (this.cue(1.25)) this.thump(this.before(-3.4, 0), 1.2);
    if (this.cue(2.05)) this.thump(this.before(3.4, 0), 1.4);
    if (this.cue(2.6)) this.thump(this.before(-3, 4), 1);
    if (this.cue(3.0)) fx.sfx.at(this.pos).growl(1.8);
    if (this.cue(4.95)) { fx.sfx.at(this.pos).charge(0.6); }
    if (this.cue(5.6)) { fx.sfx.at(this.pos).roar(); fx.shock(this.pos, RED, 16, 0.8, 0.5); this.stage.shake(this.root, 5); }
    if (this.cue(7.36)) { this.thump(this.before(-1.4, 2.6), 2); fx.shock(this.before(-1.4, 2.6), RED, 12, 0.6, 0.35); }
  }
  protected entered() { super.entered(); delete this.stiff.elbowL; delete this.stiff.elbowR; for (const p of this.parts) if (p.def.ember && !p.piece.gone) this.stage.physics.setEmber(p.piece, p.def.heat ?? 1); }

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
      for (const p of this.parts) if (!p.def.glow) { p.tint.set('#ff9a68'); this.stage.physics.tint(p.piece, p.tint); if (p.def.ember) this.stage.physics.setEmber(p.piece, 2.2); }
      this.begin('leap', 'rain', 'stomp');
    }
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
}
Horde.makers.colossus = (h, x, z, hp) => new Colossus(h, x, z, hp);
