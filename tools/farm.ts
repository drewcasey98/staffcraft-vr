/**
 * What a growing town keeps and grows, in clay: cows, sheep, hens and wheat.
 * Life size, looking along +z, every piece where it hangs from its joint.
 */
import { ball, bone, both, cord, cut, egg, melt, mir, noise, plane, push, type F, type V } from './clay.ts';
import type { Shape } from './sculpt.ts';

const soft = (f: F, tris: number, cells = 64, crease = 62): Shape => ({ f, tris, cells, crease });
/** Short hair, and the shape of the bones under it. */
const hide = (f: F, deep: number, n = 9, seed = 4): F => { const a = noise(n, seed); return push(f, (x, y, z) => deep * (a(x, y, z * 0.5) - 0.5)); };
/** A fleece: tight round curls. */
const fleece = (f: F, deep: number, n = 15, seed = 7): F => { const a = noise(n, seed), b = noise(n * 2.1, seed + 3); return push(f, (x, y, z) => deep * ((0.5 - Math.abs(a(x, y, z) - 0.5) * 2) * 1.3 + (b(x, y, z) - 0.5) * 0.5)); };
const leaf = (at: V, tip: V, w: number, t: number): F => { const m: V = [(at[0] + tip[0]) / 2, (at[1] + tip[1]) / 2, (at[2] + tip[2]) / 2]; return cut(0.008, melt(0.02, bone(at, m, w * 0.5, w), bone(m, tip, w, w * 0.25)), egg([m[0], m[1], m[2] + w * 0.75], [Math.abs(tip[0] - at[0]) * 0.42, w * 0.55, t])); };

/** Stalks of ripe wheat, each a thin prism with a fat ear on it, leaning a little every way. */
function wheat(count: number, wide: number, deep: number): Shape {
  const pos: number[] = [], index: number[] = [], bones: F[] = [], rnd = (k: number) => { const x = Math.sin(k * 91.7 + 3.1) * 43758.5; return x - Math.floor(x); };
  const tube = (rings: [V, number][], sides: number, turn: number) => {
    const base = pos.length / 3;
    rings.forEach(([c, r]) => { for (let s = 0; s < sides; s++) { const a = turn + (s / sides) * 6.2832; pos.push(c[0] + Math.cos(a) * r, c[1], c[2] + Math.sin(a) * r); } });
    for (let k = 0; k + 1 < rings.length; k++) for (let s = 0; s < sides; s++) { const a = base + k * sides + s, b = base + k * sides + ((s + 1) % sides); index.push(a, a + sides, b, b, a + sides, b + sides); }
  };
  for (let i = 0; i < count; i++) {
    const x = ((i + 0.5) / count - 0.5) * wide + (rnd(i) - 0.5) * 0.05, z = (rnd(i + 40) - 0.5) * deep, tall = 0.74 + rnd(i + 80) * 0.24, lx = (rnd(i + 120) - 0.5) * 0.2, lz = (rnd(i + 160) - 0.5) * 0.2, a = rnd(i + 200) * 6;
    const foot: V = [x, 0, z], neck: V = [x + lx * 0.6, tall, z + lz * 0.6], tip: V = [x + lx * 1.15, tall + 0.2, z + lz * 1.15], fat: V = [x + lx * 0.8, tall + 0.06, z + lz * 0.8];
    tube([[foot, 0.013], [neck, 0.01]], 3, a); tube([[neck, 0.009], [fat, 0.042], [tip, 0.005]], 3, a);
    if (i % 2) { bones.push(bone(foot, neck, 0.012, 0.01)); continue; }
    // one long leaf, hanging from half way up
    const h = tall * (0.35 + rnd(i + 240) * 0.3), m: V = [x + Math.cos(a) * 0.1, h + 0.1, z + Math.sin(a) * 0.1], e: V = [x + Math.cos(a) * 0.23, h - 0.03, z + Math.sin(a) * 0.23];
    tube([[[x, h - 0.05, z], 0.004], [m, 0.014], [e, 0.002]], 3, a + 1);
    bones.push(bone(foot, neck, 0.011, 0.008), bone(neck, tip, 0.03, 0.01));
  }
  return { f: melt(0, ...bones), tris: 0, crease: 70, raw: { pos: new Float32Array(pos), index: new Uint32Array(index) } };
}

export const FARM: Record<string, () => Shape> = {
  // ---- a cow. The middle of the barrel is 0.98 above the ground
  'cow.body': () => soft(hide(cut(0.02, melt(0.12,
    egg([0, 0, 0.12], [0.335, 0.39, 0.6]), egg([0, 0.0, -0.45], [0.32, 0.36, 0.45]), egg([0, 0.03, 0.56], [0.25, 0.36, 0.3]), cord([[0, 0.33, 0.62, 0.08], [0, 0.29, 0.1, 0.07], [0, 0.32, -0.6, 0.08]], 0.05),
    mir(egg([0.19, 0.2, -0.68], [0.1, 0.15, 0.16])), mir(egg([0.18, -0.02, 0.5], [0.12, 0.3, 0.17])), mir(egg([0.19, -0.06, -0.62], [0.13, 0.3, 0.2])), egg([0, -0.4, -0.4], [0.15, 0.12, 0.17])), mir(egg([0.36, 0.17, -0.42], [0.06, 0.12, 0.15]))), 0.012, 7), 1000, 84),
  // neck and head in one, from between the shoulders, so that it can go down to the grass
  'cow.head': () => soft(cut(0.008, melt(0.05,
    bone([0, -0.06, -0.12], [0, 0.17, 0.28], 0.24, 0.135), egg([0, -0.1, 0.12], [0.07, 0.16, 0.16]), egg([0, 0.24, 0.4], [0.125, 0.13, 0.15]), bone([0, 0.2, 0.45], [0, 0.02, 0.7], 0.108, 0.082), egg([0, -0.01, 0.73], [0.105, 0.075, 0.07]), mir(egg([0.09, 0.25, 0.45], [0.04, 0.045, 0.06])), egg([0, -0.055, 0.69], [0.07, 0.05, 0.07])),
    mir(egg([0.126, 0.24, 0.49], [0.02, 0.022, 0.03], [0, 0.35, 0])), mir(egg([0.055, 0.015, 0.795], [0.02, 0.016, 0.02])), cord([[-0.09, -0.045, 0.75, 0.007], [0, -0.05, 0.795, 0.007], [0.09, -0.045, 0.75, 0.007]])), 900, 92),
  'cow.eyes': () => soft(mir(egg([0.118, 0.24, 0.49], [0.024, 0.023, 0.029], [0, 0.35, 0])), 120, 70),
  'cow.ears': () => soft(mir(leaf([0.1, 0.29, 0.34], [0.33, 0.25, 0.3], 0.055, 0.035)), 200, 70),
  'cow.horns': () => soft(mir(cord([[0.075, 0.33, 0.37, 0.034], [0.17, 0.39, 0.37, 0.028], [0.24, 0.46, 0.41, 0.018], [0.25, 0.54, 0.45, 0.005]], 0.012)), 200, 80),
  'cow.fore': () => soft(both(0.004, melt(0.04, egg([0, -0.05, 0], [0.1, 0.18, 0.13]), bone([0, -0.12, 0.0], [0, -0.36, 0.01], 0.075, 0.05), egg([0, -0.37, 0.015], [0.055, 0.06, 0.055]), bone([0, -0.38, 0.01], [0, -0.62, 0.0], 0.043, 0.04), bone([0, -0.64, 0.01], [0, -0.72, 0.035], 0.05, 0.066)), plane([0, -1, 0], 0.735)), 300, 72),
  'cow.hind': () => soft(both(0.004, melt(0.05, egg([0, -0.08, 0.02], [0.12, 0.26, 0.19]), bone([0, -0.22, 0.05], [0, -0.4, -0.05], 0.09, 0.052), egg([0, -0.42, -0.06], [0.05, 0.07, 0.055]), bone([0, -0.44, -0.055], [0, -0.66, -0.01], 0.042, 0.041), bone([0, -0.68, 0.0], [0, -0.76, 0.025], 0.05, 0.066)), plane([0, -1, 0], 0.775)), 320, 72),
  'cow.tail': () => soft(melt(0.02, cord([[0, 0.04, 0.05, 0.035], [0, -0.05, -0.05, 0.026], [0, -0.4, -0.07, 0.017], [0, -0.6, -0.06, 0.02]], 0.02), fleece(egg([0, -0.7, -0.06], [0.042, 0.13, 0.042]), 0.014, 30)), 150, 70),
  // ---- a sheep. The middle is 0.56 above the ground
  'sheep.body': () => soft(fleece(melt(0.1, egg([0, 0, 0.12], [0.25, 0.26, 0.32]), egg([0, 0.01, -0.2], [0.26, 0.26, 0.3]), egg([0, 0.09, 0.34], [0.16, 0.18, 0.16]), egg([0, 0.02, -0.46], [0.07, 0.11, 0.06])), 0.05, 13), 1300, 92, 80),
  'sheep.head': () => soft(cut(0.005, melt(0.03, bone([0, -0.02, -0.05], [0, 0.08, 0.12], 0.1, 0.075), egg([0, 0.11, 0.17], [0.07, 0.078, 0.09]), bone([0, 0.08, 0.2], [0, 0.0, 0.33], 0.058, 0.04)), mir(egg([0.069, 0.115, 0.21], [0.012, 0.014, 0.018])), mir(egg([0.02, 0.0, 0.37], [0.008, 0.006, 0.01]))), 420, 72),
  'sheep.cap': () => soft(fleece(melt(0.04, egg([0, 0.16, 0.12], [0.08, 0.06, 0.09]), egg([0, 0.04, -0.02], [0.13, 0.13, 0.1])), 0.028, 20), 320, 60, 80),
  'sheep.eyes': () => soft(mir(egg([0.063, 0.115, 0.21], [0.016, 0.015, 0.018])), 90, 60),
  'sheep.ears': () => soft(mir(leaf([0.055, 0.14, 0.13], [0.185, 0.1, 0.11], 0.032, 0.02)), 140, 60),
  'sheep.leg': () => soft(both(0.003, melt(0.02, fleece(egg([0, -0.04, 0], [0.075, 0.13, 0.09]), 0.03, 16), bone([0, -0.1, 0], [0, -0.32, 0.0], 0.034, 0.024), bone([0, -0.34, 0.005], [0, -0.38, 0.018], 0.027, 0.034)), plane([0, -1, 0], 0.4)), 220, 60),
  // ---- a hen. The middle is 0.23 above the ground
  'hen.body': () => soft(hide(melt(0.035, egg([0, 0, 0.02], [0.092, 0.1, 0.13], [-0.2, 0, 0]), egg([0, 0.035, 0.09], [0.065, 0.08, 0.07]), bone([0, 0.05, -0.08], [0, 0.17, -0.17], 0.06, 0.03), mir(bone([0.03, 0.05, -0.1], [0.028, 0.2, -0.13], 0.035, 0.014)), mir(egg([0.082, 0.015, -0.01], [0.022, 0.062, 0.1], [0.15, 0, 0]))), 0.012, 26), 460, 66),
  'hen.head': () => soft(melt(0.012, bone([0, -0.03, 0], [0, 0.09, 0.035], 0.05, 0.032), egg([0, 0.12, 0.045], [0.034, 0.036, 0.042])), 200, 56),
  'hen.comb': () => soft(melt(0.006, egg([0, 0.163, 0.062], [0.007, 0.02, 0.016]), egg([0, 0.17, 0.04], [0.007, 0.023, 0.016]), egg([0, 0.162, 0.018], [0.007, 0.018, 0.015]), mir(egg([0.012, 0.083, 0.083], [0.009, 0.02, 0.009]))), 160, 56),
  'hen.beak': () => soft(bone([0, 0.118, 0.08], [0, 0.108, 0.118], 0.014, 0.003), 50, 30),
  'hen.eyes': () => soft(mir(ball([0.031, 0.13, 0.058], 0.007)), 70, 60),
  'hen.leg': () => soft(melt(0.005, bone([0, 0.0, 0], [0, -0.06, 0], 0.024, 0.009), bone([0, -0.06, 0], [0, -0.135, 0], 0.008, 0.007), mir(bone([0, -0.137, 0], [0.026, -0.14, 0.038], 0.006, 0.004)), bone([0, -0.137, 0], [0, -0.14, 0.046], 0.006, 0.004), bone([0, -0.137, 0], [0, -0.14, -0.024], 0.006, 0.004)), 130, 60),
  // ---- a yard and a half of standing wheat
  'crop.wheat': () => wheat(12, 1.8, 0.36),
};
