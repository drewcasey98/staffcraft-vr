import * as THREE from 'three';
import { golemParts, Horde, type PartDef } from './enemies';
import { Giant } from './giant';
import { TILE } from './atlas';

const RED = new THREE.Color('#ff3020');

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
export class Colossus extends Giant {
  constructor(horde: Horde, x: number, z: number, hp = 1800) {
    super(horde, 'colossus', 6, hp, [...golemParts('#ff3020', true).map((p) => (p.tile === TILE.golem || p.tile === TILE.stone ? { ...p, tile: TILE.golem, bright: 2.1 } : p)), ...plates()], x, z, 2500, 260);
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
      for (const p of this.parts) if (!p.def.glow) { p.tint.set('#ff9a68'); this.stage.physics.tint(p.piece, p.tint); }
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
