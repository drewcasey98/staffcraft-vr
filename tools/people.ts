/** The people of the town, in clay: built like people, with faces that can still be read on a tabletop. */
import { ball, bone, both, cord, cut, egg, folds, hollow, melt, mir, noise, plane, push, ring, slab, smooth, type F, type V } from './clay.ts';
import type { Shape } from './sculpt.ts';

const soft = (f: F, tris: number, cells = 60, crease = 60): Shape => ({ f, tris, cells, crease });
/** Hair and hats were cut for a big round skull. This takes them in to fit the one people have. */
const fit = (s: Shape): Shape => ({ ...s, f: (x, y, z) => s.f(x * 1.92, (y - 0.208) * 1.6 + 0.2, (z + 0.002) * 1.66) * 0.55, cells: Math.round((s.cells ?? 60) * 1.15) });
const EYE: V = [0.031, 0.194, 0.0745];
/** Brow, sockets with lids round the eyes, a nose with wings to it, cheekbones, jaw and ears. */
const FACE: F = cut(0.003, melt(0.004, cut(0.02, melt(0.034, egg([0, 0.224, -0.014], [0.082, 0.09, 0.1]), egg([0, 0.155, 0.016], [0.069, 0.088, 0.078]), egg([0, 0.081, 0.054], [0.028, 0.022, 0.024]), mir(egg([0.043, 0.115, 0.018], [0.029, 0.038, 0.046])),
      mir(egg([0.043, 0.158, 0.056], [0.028, 0.024, 0.026])), egg([0, 0.116, 0.064], [0.034, 0.028, 0.026]), bone([0, -0.06, -0.014], [0, 0.09, -0.01], 0.05, 0.045)), mir(egg([0.032, 0.194, 0.106], [0.024, 0.015, 0.02]))),
    melt(0.012, cord([[0, 0.204, 0.0895, 0.005], [0, 0.176, 0.0985, 0.0066], [0, 0.157, 0.107, 0.0108]], 0.012), mir(egg([0.0115, 0.152, 0.0965], [0.0088, 0.0076, 0.0105]))),
    mir(ball(EYE, 0.0162)), mir(cut(0.004, egg([0.083, 0.18, -0.008], [0.0095, 0.031, 0.02], [0, -0.42, 0.12]), egg([0.094, 0.183, 0.002], [0.007, 0.018, 0.011], [0, -0.42, 0.12])))),
    mir(egg([0.0315, 0.1932, 0.094], [0.0146, 0.007, 0.016], [0, 0, -0.06])), mir(ball([0.0066, 0.1452, 0.104], 0.003)), cord([[-0.023, 0.1195, 0.0855, 0.0018], [0, 0.113, 0.0945, 0.0022], [0.023, 0.1195, 0.0855, 0.0018]], 0.002));
/** How far forward the skin is at this place on the face. */
const skin = (x: number, y: number) => { let z = 0.14; while (z > 0 && FACE(x, y, z) > 0) z -= 0.0004; return z; };
/** A line drawn on the face: x, y, how thick, and how much of it stands out. */
const drawn = (pts: [number, number, number, number][], k: number) => cord(pts.map(([x, y, r, out]) => [x, y, skin(x, y) - r + out, r] as [number, number, number, number]), k);
/** Something small on the face: looked at closely. */
const tiny = (f: F, tris: number): Shape => ({ f, tris, cells: 120, crease: 60, lo: [-0.065, 0.085, 0.04], hi: [0.065, 0.235, 0.115] });
/** Cloth hangs in creases that run down and a little across. */
const creases = (deep: number, seed: number): F => { const n = noise(9, seed); return (x, y, z) => deep * n(x * 1.6 + y * 0.4, y * 0.55, z * 1.6); };

export const TOWNSFOLK: Record<string, () => Shape> = {
  // --- from the hips: a tunic with a skirt to it, and what may go over it
  'folk.tunic': () => soft(push(melt(0.05,
    egg([0, 0.35, 0.002], [0.158, 0.165, 0.108]), egg([0, 0.13, 0.004], [0.132, 0.16, 0.1]), bone([-0.14, 0.462, -0.008], [0.14, 0.462, -0.008], 0.05, 0.05), bone([0, 0.46, -0.008], [0, 0.525, -0.012], 0.066, 0.05),
    both(0.012, cut(0.012, push(bone([0, 0.06, 0], [0, -0.26, 0], 0.122, 0.185), folds(6, 0.016, 0.06, -0.2, 1)), bone([0, -0.17, 0], [0, -0.45, 0], 0.12, 0.17)), (x, y, z) => -y - 0.2 - 0.008 * Math.sin(Math.atan2(x, z) * 3), plane([0, 1, 0], 0.1))), creases(0.01, 3)), 800, 88),
  'folk.belt': () => soft(melt(0.004, ring([0, 0.088, 0.003], 0.134, 0.014, [1, 0.8]), slab([0, 0.088, 0.112], [0.02, 0.02, 0.008], 0.004), slab([0.118, 0.035, 0.06], [0.026, 0.045, 0.036], 0.016), slab([0.122, 0.058, 0.064], [0.028, 0.02, 0.038], 0.01)), 260, 74),
  'folk.skirt': () => soft(both(0.012, cut(0.012, push((x, y, z) => (Math.hypot(x, z * 1.12) - (0.132 + 0.062 * smooth(0.1, -0.12, y) + 0.125 * Math.max(0, -0.05 - y))) * 0.85, folds(7, 0.026, -0.1, -0.75, 2)), bone([0, -0.72, 0], [0, -1.05, 0], 0.18, 0.2)), plane([0, -1, 0], 0.79), plane([0, 1, 0], 0.11)), 820, 84),
  'folk.apron': () => soft(both(0.006, hollow(push(melt(0.03, egg([0, 0.34, 0], [0.18, 0.194, 0.131]), (x, y, z) => (Math.hypot(x, z * 1.12) - (0.15 + 0.07 * smooth(0.12, -0.1, y) + 0.135 * Math.max(0, -0.05 - y))) * 0.85), (x, y) => 0.006 * Math.sin(x * 34 + Math.sin(y * 5) * 1.2) * smooth(0.0, -0.4, y)), 0.012), plane([0, 0, -1], -0.05), (x, y) => Math.abs(x) - 0.085 - Math.max(0, 0.12 - y) * 0.14, plane([0, 1, 0], 0.4), plane([0, -1, 0], 0.6)), 420, 100),
  'folk.scarf': () => soft(push(melt(0.01, ring([0, 0.505, -0.002], 0.066, 0.026, [1.1, 1], [0.16, 0, 0]), ring([0, 0.53, -0.004], 0.058, 0.02, [1.1, 1], [-0.1, 0, 0.1]), cord([[0.035, 0.49, 0.062, 0.022], [0.052, 0.4, 0.107, 0.022], [0.058, 0.29, 0.118, 0.019], [0.056, 0.24, 0.116, 0.02]])), creases(0.008, 8)), 330, 70),
  // --- limbs: shoulder to elbow in cloth with the sleeve rolled up, then bare
  'folk.arm': () => soft(push(melt(0.02, egg([0, -0.012, 0], [0.056, 0.058, 0.06]), bone([0, -0.02, 0], [0, -0.235, 0], 0.05, 0.043), ring([0, -0.245, 0], 0.037, 0.013), ring([0, -0.262, 0], 0.036, 0.011)), creases(0.01, 5)), 230, 60),
  'folk.fore': () => soft(melt(0.008, melt(0.02, egg([0, -0.06, 0], [0.033, 0.085, 0.036]), bone([0, 0, 0], [0, -0.225, 0], 0.031, 0.0205)), egg([0, -0.268, 0.002], [0.0165, 0.042, 0.032]),
    ...[-0.021, -0.007, 0.007, 0.02].map((z, i) => cord([[0, -0.295, z, 0.0092], [0.003, -0.33 - (i === 1 || i === 2 ? 0.006 : 0), z * 1.08, 0.0085], [-0.002, -0.356 - (i === 1 || i === 2 ? 0.011 : i === 0 ? -0.008 : 0), z * 1.02, 0.007]], 0.004)),
    cord([[0, -0.248, 0.022, 0.012], [0, -0.278, 0.044, 0.0105], [0, -0.306, 0.05, 0.008]], 0.006)), 420, 96),
  'folk.thigh': () => soft(push(melt(0.02, egg([0, -0.012, 0], [0.08, 0.08, 0.085]), bone([0, -0.02, 0], [0, -0.4, 0], 0.076, 0.053)), creases(0.012, 6)), 200, 56),
  'folk.boot': () => soft(both(0.004, melt(0.006, push(melt(0.022, bone([0, 0, 0], [0, -0.09, 0], 0.055, 0.056), bone([0, -0.09, 0], [0, -0.33, -0.008], 0.056, 0.038), egg([0, -0.375, 0.045], [0.041, 0.045, 0.092]), egg([0, -0.38, -0.022], [0.037, 0.05, 0.036])), creases(0.008, 9)), ring([0, -0.075, 0], 0.055, 0.011),
    both(0.004, egg([0, -0.418, 0.028], [0.05, 0.03, 0.118]), plane([0, 1, 0], -0.408))), plane([0, -1, 0], 0.43)), 360, 78),
  // --- the head, from the neck up
  'folk.head': () => soft(FACE, 1500, 150),
  'folk.lips': () => tiny(melt(0.002, mir(drawn([[0.0245, 0.1202, 0.0024, 0.0004], [0.017, 0.1192, 0.0034, 0.0012], [0.0075, 0.1196, 0.0044, 0.002], [0, 0.118, 0.004, 0.0018]], 0.003)), mir(drawn([[0.0215, 0.1165, 0.0024, 0.0004], [0.013, 0.1115, 0.0042, 0.0016], [0, 0.1096, 0.005, 0.0022]], 0.004))), 240),
  'folk.brows': () => tiny(push(mir(drawn([[0.013, 0.2185, 0.0036, 0.0022], [0.024, 0.2235, 0.0044, 0.0027], [0.038, 0.2245, 0.004, 0.0025], [0.054, 0.217, 0.0024, 0.0018]], 0.003)), (x, y) => 0.0007 * Math.sin(x * 900 + y * 700)), 150),
  'folk.white': () => tiny(mir(ball(EYE, 0.0138)), 120),
  'folk.iris': () => tiny(both(0.0008, mir(ball(EYE, 0.0143)), (x, y) => Math.hypot(Math.abs(x) - EYE[0] + 0.0008, y - EYE[1]) - 0.0068, plane([0, 0, -1], -0.075)), 120),
  'folk.pupil': () => tiny(both(0.0005, mir(ball(EYE, 0.0147)), (x, y) => Math.hypot(Math.abs(x) - EYE[0] + 0.0008, y - EYE[1]) - 0.0034, plane([0, 0, -1], -0.075)), 80),
  // open, for shouting
  'folk.mouth': () => tiny(egg([0, 0.111, 0.0865], [0.0165, 0.0165, 0.0115]), 90),
  // the light in them
  'folk.glint': () => tiny(mir(ball([0.0335, 0.1975, 0.0882], 0.0017)), 40),
  // --- on top of it
  'folk.crop': () => fit(soft(push(both(0.012, melt(0.02, egg([0, 0.225, -0.022], [0.186, 0.186, 0.184]), mir(cord([[0.0, 0.36, 0.13, 0.03], [0.07, 0.345, 0.135, 0.028], [0.13, 0.3, 0.1, 0.022]]))), (x, y, z) => -(y - 0.262 - Math.min(0, z - 0.06) * 0.95)), (x, y, z) => 0.012 * (noise(26, 4)(x, y, z) - 0.5)), 380, 64)),
  // what shows of it under a hat
  'folk.nape': () => fit(soft(push(both(0.012, both(0.01, melt(0.02, egg([0, 0.225, -0.022], [0.186, 0.186, 0.184]), mir(cord([[0.0, 0.36, 0.13, 0.03], [0.07, 0.345, 0.135, 0.028], [0.13, 0.3, 0.1, 0.022]]))), plane([0, 1, 0], 0.285)), (x, y, z) => -(y - 0.262 - Math.min(0, z - 0.06) * 0.95)), (x, y, z) => 0.012 * (noise(26, 4)(x, y, z) - 0.5)), 260, 60)),
  'folk.bun': () => fit(soft(push(melt(0.014, both(0.012, egg([0, 0.222, -0.024], [0.186, 0.186, 0.184]), (x, y, z) => -(y - 0.262 - 0.05 * Math.max(0, 1 - Math.abs(x) * 7) - Math.min(0, z - 0.06) * 1.0)), egg([0, 0.4, -0.1], [0.085, 0.078, 0.085]), mir(cord([[0.155, 0.28, 0.07, 0.02], [0.175, 0.2, 0.05, 0.016], [0.165, 0.13, 0.04, 0.008]]))), (x, y, z) => 0.0035 * Math.sin(Math.atan2(x, y - 0.4) * 14 + z * 20)), 460, 70)),
  'folk.long': () => fit(soft(push(both(0.012, melt(0.03, egg([0, 0.222, -0.024], [0.188, 0.188, 0.186]), bone([0, 0.18, -0.08], [0, -0.08, -0.09], 0.155, 0.105)), (x, y, z) => -(y - 0.25 - 0.05 * Math.max(0, 1 - Math.abs(x) * 7) - Math.min(0, z - 0.06) * 3)), (x, y, z) => 0.006 * Math.sin(Math.atan2(x, z) * 16 + y * 9)), 480, 70)),
  'folk.beard': () => fit(soft(push(cut(0.01, both(0.01, melt(0.02, egg([0, 0.09, 0.055], [0.158, 0.115, 0.135]), egg([0, -0.01, 0.1], [0.09, 0.12, 0.07]), mir(bone([0.01, 0.113, 0.17], [0.075, 0.095, 0.15], 0.024, 0.013))), (x, y, z) => y - 0.125 + 0.09 * smooth(0.12, 0.03, Math.abs(x)) * 0.1, plane([0, 0, -1], -0.015)), egg([0, 0.077, 0.18], [0.04, 0.012, 0.03])), (x, y, z) => 0.005 * Math.sin(x * 90 + y * 30)), 420, 70)),
  'folk.straw': () => fit(soft(push(melt(0.012, both(0.006, hollow((x, y, z) => (y - 0.3 + Math.hypot(x, z) * 0.16) * 0.96, 0.011), (x, y, z) => Math.hypot(x, z) - 0.36), both(0.008, egg([0, 0.29, -0.01], [0.185, 0.165, 0.185]), plane([0, -1, 0], -0.26))), (x, y, z) => 0.003 * Math.sin(Math.hypot(x, z) * 110 + y * 90)), 460, 80)),
  'folk.band': () => fit(soft(ring([0, 0.295, -0.01], 0.183, 0.014), 110, 50)),
  'folk.cap': () => fit(soft(melt(0.02, both(0.012, egg([0, 0.29, -0.03], [0.212, 0.115, 0.215]), plane([0, -1, 0], -0.262)), both(0.008, egg([0, 0.265, 0.13], [0.13, 0.025, 0.115]), plane([0, 0, -1], -0.06)), ball([0, 0.405, -0.03], 0.02)), 300, 64)),
  'folk.kerchief': () => fit(soft(push(melt(0.012, both(0.01, egg([0, 0.222, -0.024], [0.196, 0.196, 0.194]), (x, y, z) => -(y - 0.272 - Math.min(0, z - 0.06) * 0.95)), cord([[0, 0.1, -0.19, 0.03], [0.05, 0.05, -0.23, 0.03], [0.07, -0.01, -0.24, 0.012]]), cord([[0, 0.1, -0.19, 0.03], [-0.04, 0.04, -0.23, 0.03], [-0.06, -0.03, -0.23, 0.012]])), folds(4, 0.006, 0.4, 0.1, 3)), 380, 64)),
};
