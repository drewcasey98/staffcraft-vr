import { part, type PartDef, type Swing } from './enemies';
import { TILE } from './atlas';

/** People: rivals, the four masters, archers. Everything they wear is cut to the same body. */
type V3 = [number, number, number];
export const HIPS: V3 = [0, 0.82, 0], HEAD: V3 = [0, 1.56, 0];
export const shoulder = (s: number): V3 => [s * 0.3, 1.43, 0];
export const ELBOW: V3 = [0, -0.35, 0];
const KNEE: V3 = [0, -0.4, 0];
/** Where the palm is, from the elbow. */
export const PALM: V3 = [0, -0.42, 0.05];

export interface Clothes { cloth: string; dark: string; trim: string; skin?: string; leather?: string; legs?: boolean }

/** Coat, sash, trousers, boots, sleeves and hands. What goes on the head is up to whoever wears it. */
export function folk(c: Clothes): PartDef[] {
  const C = TILE.cloth, H = TILE.hide, leather = c.leather ?? c.dark, out: PartDef[] = [
    part('man.coat', 'none', HIPS, C, { tint: c.cloth }),
    part('man.sash', 'none', HIPS, C, { tint: c.trim, by: [1.08, 1, 1.08] }),
  ];
  for (const s of [-1, 1]) {
    const m = s < 0 ? '~' : '', L = s < 0 ? 'L' : 'R', hip: V3 = [s * 0.115, 0.82, 0];
    out.push(part(`${m}man.sleeve`, `arm${L}` as Swing, shoulder(s), C, { tint: c.cloth }), part(`${m}man.hand`, `elbow${L}` as Swing, shoulder(s), H, { tint: c.skin ?? leather, bright: 1.5, joint: ELBOW }));
    if (c.legs !== false) out.push(part(`${m}man.thigh`, `leg${L}` as Swing, hip, C, { tint: c.dark }), part(`${m}man.boot`, `knee${L}` as Swing, hip, H, { tint: leather, bright: 1.5, joint: KNEE }));
  }
  return out;
}

/** Nothing under the hood but the dark, and two eyes. */
export const shade = (eye: string): PartDef[] => [
  part('man.head', 'head', HEAD, TILE.glow, { tint: '#0c070c', by: [0.92, 0.98, 0.95] }),
  ...[-1, 1].map((s): PartDef => ({ shape: 'eye', size: [0.075, 0.03, 0.05], pivot: HEAD, offset: [s * 0.055, 0.21, 0.13], tile: TILE.glow, tint: eye, glow: 1.9, swing: 'head', rot: [0, s * 0.3, s * 0.3] })),
];

/** The rival: a mage in a pleated robe and a deep hood, with gold at the edges and a forked staff. */
export function mageParts(): PartDef[] {
  const C = TILE.cloth, GOLD = '#ffcf70', orb = '#d070ff';
  return [
    ...folk({ cloth: '#9a68e0', dark: '#5a3298', trim: GOLD, leather: '#5a3298', legs: false }),
    part('man.robe', 'hips', HIPS, C, { tint: '#8a5ad0' }),
    part('man.cape', 'cape', [0, 1.42, -0.12], C, { tint: '#5a3298', by: [1.15, 1.45, 1.1] }),
    part('man.mantle', 'none', [0, 1.4, -0.01], C, { tint: '#6a3cb0', by: [1.02, 1.15, 1] }),
    part('man.hood', 'head', HEAD, C, { tint: '#7a48c4' }),
    ...shade('#ff70e0'),
    { shape: 'gem', size: [0.1, 0.12, 0.07], pivot: HIPS, offset: [0, 0.5, 0.2], tile: TILE.glow, tint: orb, glow: 1.6, swing: 'none', core: true },
    part('staff', 'elbowR', shoulder(1), TILE.beam, { bright: 1.7, joint: ELBOW, rot: [1.3, 0, 0], move: [PALM[0], PALM[1], PALM[2] - 0.0] }),
    { shape: 'gem', size: [0.17, 0.2, 0.17], pivot: shoulder(1), joint: ELBOW, offset: [0, PALM[1] + 0.92 * Math.cos(1.3), PALM[2] + 0.92 * Math.sin(1.3)], tile: TILE.glow, tint: orb, glow: 1.8, swing: 'elbowR', rot: [1.3, 0, 0] },
  ];
}

/** A raider on the rooftops: hooded, quick, a longbow in the left hand. */
export function archerParts(cloth: string, arrow: string): PartDef[] {
  const C = TILE.cloth, B = TILE.beam, at: V3 = [PALM[0], PALM[1] - 0.02, PALM[2]];
  return [
    ...folk({ cloth, dark: '#4a2a22', trim: '#caa05a', leather: '#6a4630', skin: '#7a5236' }),
    part('man.hood', 'head', HEAD, C, { tint: cloth }), ...shade(arrow),
    part('man.cape', 'cape', [0, 1.42, -0.13], C, { tint: '#8e2a24', by: [0.95, 0.95, 1] }),
    ...[-1, 1].map((s) => part(s < 0 ? '~man.tail' : 'man.tail', 'cape', [s * 0.11, 0.84, 0.1], C, { tint: cloth, by: [0.8, 0.7, 1] })),
    { shape: 'gem', size: [0.09, 0.1, 0.06], pivot: HIPS, offset: [0, 0.5, 0.19], tile: TILE.glow, tint: arrow, glow: 1.4, swing: 'none', core: true },
    // it lies along the arm, so it stands upright when the arm is raised
    part('bow', 'elbowL', shoulder(-1), B, { bright: 1.8, joint: ELBOW, rot: [1.57, 0, 0], move: at }),
    part('quiver', 'none', HIPS, TILE.hide, { tint: '#8a5a38', bright: 1.4, move: [0.08, 0.45, -0.24], rot: [0.1, 0, -0.45] }),
  ];
}
