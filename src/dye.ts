import * as THREE from 'three';

/**
 * The colour of the player's own fire and magic, which is theirs to choose.
 * Everything that glows is asked for by colour (see effects.ts), so the colour
 * is changed there, and only while one of the player's powers is being worked:
 * what a golem throws keeps the colour it had. A fire remembers who lit it.
 */
let working = 0, wizard = false;
const pick: { fire: THREE.Color | null; magic: THREE.Color | null } = { fire: null, magic: null };
const seen = new Map<number, THREE.Color>();
const done = new WeakSet<THREE.Color>();

/** Null for the colour it was born with. */
export function setDye(what: 'fire' | 'magic', color: string | null) {
  pick[what] = color ? new THREE.Color(color) : null;
  const c = pick[what];
  if (c) c.multiplyScalar(1 / Math.max(c.r, c.g, c.b));
  seen.clear();
  ownFire.value.copy(pick.fire ?? PLAIN);
}
/** Do this as the player: whatever it lights up is in their colours. `spells`: with the wizard's powers (among the elements, blue is water, and stays so). */
export function mine<T>(fn: () => T, spells = wizard): T {
  const was = wizard;
  working++; wizard = spells;
  try { return fn(); } finally { working--; wizard = was; }
}
/** For something that will be done later: as whoever asks for it now. */
export function later(fn: () => void): () => void {
  if (!working) return fn;
  const w = wizard;
  return () => mine(fn, w);
}

/** What this colour comes out as. */
export function dyed(c: THREE.Color): THREE.Color {
  if (!working || (!pick.fire && !pick.magic) || done.has(c)) return c;
  return recolor(c, wizard);
}
/** Which of the two a colour belongs to. Dust, leaves, water and ice are neither: they are what they are. */
function kindOf(c: THREE.Color, top: number, low: number, spells: boolean): 'fire' | 'magic' | null {
  const { r, g, b } = c;
  if (r === top && b === low) {
    if (g > 0.72 * r && b < 0.2 * r) return spells ? 'magic' : null; // lightning
    return top > 0.95 || low < top * 0.06 ? 'fire' : null;
  }
  if (!spells || top < 0.45 || (b === top && r < g && g > 0.65 * b)) return null;
  return 'magic';
}
/** The same, whoever is asking (for what shows the colour without being magic: a gem, a line of light). */
export function recolor(c: THREE.Color, spells: boolean): THREE.Color {
  const top = Math.max(c.r, c.g, c.b), low = Math.min(c.r, c.g, c.b);
  if (top < 0.02 || top - low < top * 0.12) return c;
  const kind = kindOf(c, top, low, spells), dye = kind && pick[kind];
  if (!dye) return c;
  const q = (x: number) => Math.min(511, Math.round(x * 60)), key = ((q(c.r) * 512 + q(c.g)) * 512 + q(c.b)) * 2 + (kind === 'fire' ? 1 : 0);
  let out = seen.get(key);
  if (!out) {
    // the hotter it was the paler it is: yellow in a fire comes out as the white of the new one
    const pale = Math.min(0.85, kind === 'fire' ? low / top + 0.1 * Math.max(0, c.g / top - 0.35) : low / top);
    out = new THREE.Color(dye.r + (1 - dye.r) * pale, dye.g + (1 - dye.g) * pale, dye.b + (1 - dye.b) * pale).multiplyScalar(top);
    if (seen.size > 600) seen.clear();
    seen.set(key, out); done.add(out);
  }
  return out;
}

const PLAIN = new THREE.Color(1, 0.31, 0.035);
/** For the shaders that draw fire: the player's own. */
export const ownFire = { value: PLAIN.clone() };
export const plainFire = { value: PLAIN };
/** Is it the player's own fire that is being asked for? */
export const ownFireNow = () => working > 0 && !!pick.fire;
