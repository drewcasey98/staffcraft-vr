/**
 * The hand the gauntlets were sculpted on: a right hand laid flat, palm down,
 * fingers forward (-z), the thumb to the left. In metres, from the middle of
 * the wrist. Joints are the ones a headset reports, in the order it reports them.
 * Used by the game and by `tools/gear.ts`, so nothing here may need three.js.
 */
export type P3 = [number, number, number];
export const JOINTS = [
  'wrist',
  'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  'index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip',
  'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip',
  'ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip',
  'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip',
] as const;
export const REST: P3[] = [
  [0, 0, 0],
  [-0.021, -0.01, -0.026], [-0.044, -0.019, -0.056], [-0.063, -0.024, -0.085], [-0.075, -0.026, -0.11],
  [-0.015, 0, -0.036], [-0.025, 0.002, -0.096], [-0.029, 0.001, -0.135], [-0.031, -0.001, -0.16], [-0.032, -0.003, -0.182],
  [-0.003, 0.001, -0.035], [-0.002, 0.004, -0.097], [-0.002, 0.003, -0.141], [-0.002, 0.001, -0.168], [-0.002, -0.001, -0.191],
  [0.009, 0, -0.034], [0.019, 0.001, -0.091], [0.0215, 0, -0.131], [0.023, -0.002, -0.157], [0.0235, -0.004, -0.18],
  [0.02, -0.003, -0.033], [0.037, -0.004, -0.082], [0.043, -0.005, -0.114], [0.046, -0.007, -0.133], [0.048, -0.008, -0.154],
];
/** How thick the gloved finger is at each joint. */
export const THICK = [0.03, 0.019, 0.0145, 0.0125, 0.0105, 0.017, 0.0125, 0.0108, 0.0096, 0.0084, 0.017, 0.0128, 0.0112, 0.01, 0.0087, 0.0165, 0.0122, 0.0106, 0.0095, 0.0082, 0.0155, 0.0112, 0.0094, 0.0084, 0.0074];
/** The joint a bone runs to from this one (a fingertip has none). */
export const NEXT = JOINTS.map((n, i) => (i === 0 ? 11 : n.endsWith('tip') ? -1 : i + 1));
/** Which way the back of each joint faces, before it is squared up with the bone. */
export const BACK: P3[] = JOINTS.map((n) => (n.startsWith('thumb') ? [-0.72, 0.62, -0.3] : n.startsWith('index') ? [-0.12, 1, 0] : n.startsWith('pinky') ? [0.22, 1, 0] : n.startsWith('ring') ? [0.08, 1, 0] : [0, 1, 0]) as P3);
