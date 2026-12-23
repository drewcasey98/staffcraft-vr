import * as THREE from 'three';
import { golemParts, Horde, part, type PartDef, type Swing } from './enemies';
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
