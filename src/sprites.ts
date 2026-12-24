import * as THREE from 'three';
import fire from './fire.png?url';

/**
 * The pictures that particles are made of.
 *
 * They aren't pictures of colour. Each one says, for every point, how thick
 * the stuff is there and which way its surface leans. The shader then burns it
 * away from its thinnest parts, lights it, and colours it by how hot it is, so
 * one puff can be steam at noon or soot over a fire.
 *
 *   red    how thick
 *   green  how far the surface leans right
 *   blue   how far it leans up
 */
export const DOT = 0, CLOUD = 1, FLAME = 2, GLINT = 3, STREAK = 12, SPLASH = 13;
/** The colour of something burning, `h` from 0 (going out) to 1 (white hot), whatever colour the fire is. */
export const BURN = /* glsl */ `
  vec3 burn(vec3 tint, float h) {
    // dull red at the edges, the colour itself through the body, and only the very heart of it near white
    vec3 deep = tint * tint * vec3(0.5, 0.2, 0.3) + tint * vec3(0.05, 0.006, 0.02);
    vec3 col = mix(deep, tint, smoothstep(0.05, 0.55, h));
    col = mix(col, tint * vec3(1.1, 1.9, 1.2) + vec3(0.06, 0.05, 0.02), smoothstep(0.42, 0.8, h));
    return mix(col, mix(tint, vec3(1.0, 0.88, 0.62), 0.8) * 1.15, smoothstep(0.78, 1.0, h));
  }`;

const FIRST: Record<number, [first: number, count: number]> = { [CLOUD]: [4, 4], [FLAME]: [8, 4], [SPLASH]: [13, 3] };
const S = 128, GRID = 4;

/** Clouds, flames and splashes each have a few pictures: this picks one. */
export function pictureOf(shape: number) {
  const f = FIRST[shape];
  return f ? f[0] + ((Math.random() * f[1]) | 0) : shape;
}

/**
 * Burning gas, filmed: sixteen pictures of each of eight fires, worked out by
 * tools/fire.ts. Red is how hot, green how thick with its soot, blue how thick
 * without. The top four rows are tongues of flame, the rest balls of fire.
 */
let film: THREE.Texture | null = null;
export function fireFilm(): THREE.Texture {
  if (film) return film;
  film = new THREE.TextureLoader().load(fire);
  film.flipY = false; film.colorSpace = THREE.NoColorSpace; film.anisotropy = 1;
  film.minFilter = THREE.LinearMipmapLinearFilter;
  return film;
}
/** Reads the film at `p` (0 to 1 across one picture, from the top left), `age` of the way through clip `row`. */
export const FILM = /* glsl */ `
  uniform sampler2D uFilm;
  vec3 filmed(vec2 p, float row, float age) {
    float f = clamp(age, 0.0, 1.0) * 15.0, a = floor(f); vec2 q = clamp(p, 0.02, 0.98);
    return mix(texture2D(uFilm, (q + vec2(a, row)) * vec2(0.0625, 0.125)).rgb, texture2D(uFilm, (q + vec2(min(a + 1.0, 15.0), row)) * vec2(0.0625, 0.125)).rgb, f - a);
  }`;

let atlas: THREE.DataTexture | null = null;

export function spriteAtlas(): THREE.Texture {
  if (atlas) return atlas;
  const W = S * GRID;
  const data = new Uint8Array(W * W * 4);
  const h = new Float32Array(S * S);
  const at = (x: number, y: number) => h[Math.min(S - 1, Math.max(0, y)) * S + Math.min(S - 1, Math.max(0, x))];
  /** Writes the field in `h` to a cell, with its slopes. */
  const save = (cell: number, relief: number) => {
    const ox = (cell % GRID) * S, oy = Math.floor(cell / GRID) * S;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = (at(x - 2, y) - at(x + 2, y)) * relief, dy = (at(x, y + 2) - at(x, y - 2)) * relief;
      const l = 1 / Math.hypot(dx, dy, 1), i = ((oy + y) * W + ox + x) * 4;
      // nothing may touch the edge of its cell
      const edge = Math.min(1, Math.min(x, y, S - 1 - x, S - 1 - y) / 7);
      data[i] = THREE.MathUtils.clamp(h[y * S + x] * edge, 0, 1) * 255;
      data[i + 1] = (dx * l * 0.5 + 0.5) * 255;
      data[i + 2] = (dy * l * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  };
  const blur = (passes: number) => {
    const t = new Float32Array(S * S);
    for (let k = 0; k < passes; k++) {
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) t[y * S + x] = (at(x - 1, y) + at(x, y) * 2 + at(x + 1, y)) / 4;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) h[y * S + x] = (t[Math.max(0, y - 1) * S + x] + t[y * S + x] * 2 + t[Math.min(S - 1, y + 1) * S + x]) / 4;
    }
  };
  /** A ball of stuff that stands out of what is already there. */
  const ball = (cx: number, cy: number, r: number, lift = 0) => {
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(S - 1, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(S - 1, cx + r); x++) {
      const d = 1 - ((x - cx) ** 2 + (y - cy) ** 2) / (r * r);
      if (d > 0) h[y * S + x] = Math.max(h[y * S + x], (Math.sqrt(d) * r) / (S * 0.3) + lift * d);
    }
  };
  const dab = (cx: number, cy: number, r: number, k: number) => {
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(S - 1, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(S - 1, cx + r); x++) {
      const d = 1 - ((x - cx) ** 2 + (y - cy) ** 2) / (r * r);
      if (d > 0) h[y * S + x] = 1 - (1 - h[y * S + x]) * (1 - Math.min(1, k * d * d));
    }
  };
  const R = Math.random, M = S / 2;
  const radial = (cell: number, f: (r: number, x: number, y: number) => number) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = (x + 0.5) / M - 1, v = (y + 0.5) / M - 1; h[y * S + x] = f(Math.hypot(u, v), u, v); }
    save(cell, 1);
  };

  radial(DOT, (r) => { const d = Math.max(0, 1 - r); return d * d * 0.55 + (r < 0.35 ? (1 - r / 0.35) * 0.45 : 0); });
  radial(GLINT, (r, x, y) => {
    const ray = (a: number, b: number) => Math.max(0, 1 - Math.abs(a) / 0.85) ** 2 * Math.max(0, 1 - Math.abs(b) / 0.045);
    return Math.min(1, Math.max(0, 1 - r / 0.3) ** 1.5 + ray(x, y) + ray(y, x) + Math.max(0, 1 - r / 0.7) ** 2 * 0.25);
  });
  // a spark on the move: a hot head on the right and a tail that thins out behind it
  radial(STREAK, (_, x, y) => {
    const t = (x + 0.9) / 1.75;
    if (t < 0 || t > 1) return 0;
    const w = 0.03 + 0.06 * t * t, head = t > 0.94 ? (1 - t) / 0.06 : 1;
    return Math.min(1, Math.max(0, 1 - Math.abs(y) / w) * t * 1.5 * head);
  });

  // clouds: heaps of balls, with smaller ones budding from their edges
  for (let c = 4; c < 8; c++) {
    h.fill(0);
    ball(M, M, S * 0.25);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283 + R() * 0.5, d = S * (0.12 + R() * 0.13); ball(M + Math.cos(a) * d, M + Math.sin(a) * d, S * (0.1 + R() * 0.09), 0.1); }
    for (let i = 0; i < 46; i++) { const a = R() * 6.283, d = S * (0.1 + Math.sqrt(R()) * 0.29); ball(M + Math.cos(a) * d, M + Math.sin(a) * d, S * (0.03 + R() * 0.055), 0.32 * (1.1 - d / (S * 0.42))); }
    blur(3);
    save(c, 5.5);
  }
  // flames: a few tongues from one bed, each leaning and curling its own way to a point
  for (let c = 8; c < 12; c++) {
    h.fill(0);
    const tongues = 3 + (c % 3);
    for (let k = 0; k < tongues; k++) {
      const main = k === 0, x0 = M + (main ? (R() - 0.5) * S * 0.08 : (R() - 0.5) * S * 0.38), tall = S * (main ? 0.66 + R() * 0.1 : 0.25 + R() * 0.3);
      const w = S * (main ? 0.13 : 0.075), lean = (R() - 0.5) * S * 0.24, curl = 2.5 + R() * 3, ph = R() * 6.28;
      for (let i = 0; i <= 44; i++) {
        const t = i / 44;
        const x = x0 + lean * t * t + Math.sin(t * curl + ph) * S * 0.055 * t, y = S * 0.86 - t * tall;
        const body = Math.sin(Math.min(1, t * 1.9 + 0.35) * Math.PI * 0.5) * (1 - t) ** 0.75;
        dab(x, y, Math.max(1.6, w * body * 1.5), 0.3 * (1 - t * 0.55));
      }
    }
    // tatters that have come loose
    for (let i = 0; i < 5; i++) { const x = M + (R() - 0.5) * S * 0.45, y = S * (0.12 + R() * 0.4), r = S * (0.012 + R() * 0.02); for (let j = 0; j < 5; j++) dab(x + j * 0.4, y - j * r * 0.9, r * (1.3 - j * 0.2), 0.6); }
    blur(1);
    save(c, 3);
  }
  // splashes: fingers thrown out and up from a point, breaking into drops
  for (let c = 13; c < 16; c++) {
    h.fill(0);
    for (let k = 0; k < 17; k++) {
      const a = -Math.PI / 2 + (k / 16 - 0.5) * 2.5 + (R() - 0.5) * 0.16, len = S * (0.3 + R() * 0.42), g = S * 0.12;
      const px = (t: number) => M + Math.cos(a) * len * t * 0.85, py = (t: number) => S * 0.82 + Math.sin(a) * len * t + g * t * t;
      const stop = 0.55 + R() * 0.25;
      for (let i = 0; i <= 34; i++) { const t = (i / 34) * stop; dab(px(t), py(t), S * (0.034 * (1 - t) + 0.009), 0.62); }
      for (let i = 0; i < 3; i++) { const t = stop + 0.08 + R() * (1.05 - stop); ball(px(t), py(t), S * (0.007 + R() * 0.014), 0.7); }
    }
    dab(M, S * 0.83, S * 0.13, 0.7);
    save(c, 3);
  }
  const t = new THREE.DataTexture(data, W, W, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  atlas = t;
  return t;
}
