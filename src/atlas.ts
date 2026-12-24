import * as THREE from 'three';
import { airy } from './light';

/**
 * Every surface in the village is drawn from this set of hand-painted-looking
 * tiles, generated in code (no image files). They are stacked into one array
 * texture so all the pieces of the world can share a single draw call.
 */
export const TILE = {
  stone: 0, cobble: 1, timber: 2, plaster: 3, planks: 4, beam: 5, roof: 6, thatch: 7, door: 8, window: 9,
  hay: 10, golem: 11, ice: 12, crate: 13, brick: 14, cloth: 15, glow: 16, marble: 17, metal: 18, lava: 19, earth: 20, flowers: 21,
  plate: 22, scales: 23, hide: 24, bone: 25,
  // what trees, rocks and the ground wear
  leaves: 26, bark: 27, crag: 28, soil: 29, snow: 30, needles: 31,
  // what sculpted armour is made of
  steel: 32,
  // what the years leave on a wall: soft clouds in red, streaks of rain in green
  age: 33,
  // what the townspeople are made of
  linen: 34, skin: 35,
  // what a city is made of. The first six are stretched over one storey of a wall
  glass: 36, lit: 37, stonework: 38, flats: 39, shop: 40, poster: 41, concrete: 42, asphalt: 43, paving: 44, shop2: 45, shop3: 46, enamel: 47,
} as const;
const LAYERS = 48;
/** The tiles are laid out on a 256-square, painted at twice that, and carved (relief) at that size. */
const S = 256;
const PX = 512;
/** Relief is kept as a share of this many metres. */
const DEEP = 0.05;
/** How many metres of wall one tile covers before it repeats. */
export const TILE_M = 1.8;

type G = CanvasRenderingContext2D;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hsl(h: number, s: number, l: number, a = 1) { return `hsla(${h},${s}%,${l}%,${a})`; }

function speckle(g: G, r: () => number, n: number, light: number, dark: number, size = 3) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = r() < 0.5 ? `rgba(255,255,255,${r() * light})` : `rgba(0,0,0,${r() * dark})`;
    const s = 1 + r() * size;
    g.fillRect(r() * S, r() * S, s, s);
  }
}

/** Draws something at (x, y) and again wrapped around the edges, so the tile repeats without seams. */
function wrap(x: number, y: number, w: number, h: number, draw: (x: number, y: number) => void) {
  for (const ox of [0, -S, S]) for (const oy of [0, -S, S]) {
    if (x + ox + w < 0 || x + ox > S || y + oy + h < 0 || y + oy > S) continue;
    draw(x + ox, y + oy);
  }
}

function blocks(g: G, r: () => number, rows: number, perRow: number, hue: number, sat: number, l0: number, l1: number, mortar: string) {
  g.fillStyle = mortar;
  g.fillRect(0, 0, S, S);
  const bh = S / rows;
  const bw = S / perRow;
  for (let row = 0; row < rows; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let i = 0; i < perRow; i++) {
      const l = l0 + r() * (l1 - l0);
      const h = hue + (r() - 0.5) * 10;
      wrap(i * bw + off + 2, row * bh + 2, bw - 4, bh - 4, (x, y) => {
        g.fillStyle = hsl(h, sat, l);
        g.fillRect(x, y, bw - 4, bh - 4);
        g.fillStyle = hsl(h, sat, l + 9, 0.8); // lit top edge
        g.fillRect(x, y, bw - 4, 3);
        g.fillStyle = hsl(h, sat, l - 12, 0.8); // shaded bottom edge
        g.fillRect(x, y + bh - 8, bw - 4, 4);
      });
    }
  }
}

function grain(g: G, r: () => number, vertical: boolean, n: number, alpha: number) {
  for (let i = 0; i < n; i++) {
    g.strokeStyle = r() < 0.5 ? `rgba(0,0,0,${alpha * r()})` : `rgba(255,255,255,${alpha * 0.6 * r()})`;
    g.lineWidth = 0.5 + r() * 1.5;
    const p = r() * S;
    const wob = (r() - 0.5) * 6;
    g.beginPath();
    if (vertical) { g.moveTo(p, 0); g.bezierCurveTo(p + wob, S / 3, p - wob, (2 * S) / 3, p, S); }
    else { g.moveTo(0, p); g.bezierCurveTo(S / 3, p + wob, (2 * S) / 3, p - wob, S, p); }
    g.stroke();
  }
}

/** One stone (or brick, or plank): a slightly crooked slab with worn edges, painted and carved at once. */
function slab(g: G, h: G, r: () => number, x: number, y: number, w: number, t: number, fill: string, high: number, crook = 2, bevel = 3) {
  const j = () => (r() - 0.5) * 2 * crook, c = bevel * (1 + r());
  // eight corners: each of the four is knocked off by a different amount
  const cut = [c * (0.5 + r()), c * (0.5 + r()), c * (0.5 + r()), c * (0.5 + r() * 1.6)];
  const pts: [number, number][] = [[cut[0], j()], [w - cut[1], j()], [w + j(), cut[1]], [w + j(), t - cut[2]], [w - cut[2], t + j()], [cut[3], t + j()], [j(), t - cut[3]], [j(), cut[0]]];
  const mid = (r() - 0.5) * 0.1, seed = r();
  wrap(x, y, w, t, (ox, oy) => {
    const path = (c2: G, inset: number) => {
      const kx = (w - inset * 2) / w, ky = (t - inset * 2) / t;
      c2.beginPath(); pts.forEach(([px, py], i) => { const X = ox + inset + px * kx, Y = oy + inset + py * ky; if (i) c2.lineTo(X, Y); else c2.moveTo(X, Y); }); c2.closePath();
    };
    path(g, 0); g.fillStyle = fill; g.fill();
    for (let k = 0; k <= 4; k++) { path(h, (k / 4) * bevel * 1.3); h.fillStyle = grey(high * (0.45 + 0.55 * Math.sqrt(k / 4)) + mid * (k / 4)); h.fill(); }
    // no two lie quite level
    const gr = h.createLinearGradient(ox, oy, ox + w * (seed - 0.3), oy + t);
    gr.addColorStop(0, `rgba(255,255,255,${0.12 * seed})`); gr.addColorStop(1, `rgba(0,0,0,${0.14 * (1 - seed)})`);
    path(h, bevel); h.fillStyle = gr; h.fill();
  });
}
const grey = (v: number) => { const k = Math.round(Math.max(0, Math.min(1, v)) * 255); return `rgb(${k},${k},${k})`; };

/** Courses of stone or brick, each row cut into lengths of its own. */
function courses(g: G, h: G, r: () => number, rows: number, per: number, paint: () => string, mortar: string, gap: number, uneven: number, crook: number, bevel: number) {
  g.fillStyle = mortar; g.fillRect(0, 0, S, S);
  h.fillStyle = grey(0.18); h.fillRect(0, 0, S, S);
  const rh = S / rows;
  for (let row = 0; row < rows; row++) {
    const cuts = Array.from({ length: per }, (_, i) => ((i + (row % 2) * 0.5 + (r() - 0.5) * uneven) / per) * S);
    for (let i = 0; i < per; i++) {
      const a = cuts[i], b = i + 1 < per ? cuts[i + 1] : cuts[0] + S;
      slab(g, h, r, a + gap / 2, row * rh + gap / 2, b - a - gap, rh - gap, paint(), 0.72 + r() * 0.24, crook, bevel);
    }
  }
}

/** Scars, chips and pits: dark in the paint, cut into the relief. No two have the same outline, and the wider they are the shallower they lie. */
function wear(g: G, h: G, r: () => number, n: number, size: number, tone = 0.12) {
  const deep = Math.min(1, 8 / size);
  for (let i = 0; i < n; i++) {
    const w = size * (0.3 + r()), q = w * (0.35 + r() * 0.6), a = r() * 6.28;
    const up = r() < 0.35, k = 0.5 + r() * 0.5, rim = Array.from({ length: 9 }, () => 0.55 + r() * 0.75);
    const blot = (c: G, x: number, y: number, s: number) => {
      const at = (j: number) => { const t = (j / 9) * 6.283, d = rim[((j % 9) + 9) % 9] * s, X = Math.cos(t) * d * w / 2, Y = Math.sin(t) * d * q / 2; return [x + w / 2 + X * Math.cos(a) - Y * Math.sin(a), y + q / 2 + X * Math.sin(a) + Y * Math.cos(a)] as const; };
      c.beginPath();
      for (let j = 0; j < 9; j++) { const [x0, y0] = at(j), [x1, y1] = at(j + 1); if (j === 0) { const [xz, yz] = at(-1); c.moveTo((xz + x0) / 2, (yz + y0) / 2); } c.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2); }
      c.closePath(); c.fill();
    };
    wrap(r() * S - size * 0.5, r() * S - size * 0.5, w * 1.4, w * 1.4, (x, y) => {
      for (const [c, col] of [[g, up ? `rgba(255,250,240,${tone * k * 0.5})` : `rgba(30,22,14,${tone * k * 0.5})`], [h, up ? `rgba(255,255,255,${0.08 * k * deep})` : `rgba(0,0,0,${0.13 * k * deep})`]] as const) { c.fillStyle = col; blot(c, x, y, 1); blot(c, x, y, 0.66); }
    });
  }
}

/** Cracks, thin and forking. */
function cracks(g: G, h: G, r: () => number, n: number, deep = 0.6) {
  for (let i = 0; i < n; i++) {
    let x = r() * S, y = r() * S, d = r() * 6.28; const path: [number, number][] = [[x, y]];
    // it wanders, but keeps going the way it set out
    for (let k = 0; k < 16; k++) { const l = 3 + r() * 9, t = d + (r() - 0.5) * 1.7; x += Math.cos(t) * l; y += Math.sin(t) * l; d += (r() - 0.5) * 0.5; path.push([x, y]); }
    for (const [c, w, a] of [[g, 0.8, 0.36], [h, 1.6, deep * 0.5], [h, 0.8, deep]] as const) {
      c.strokeStyle = `rgba(8,6,4,${a})`; c.lineWidth = w; c.beginPath(); path.forEach(([px, py], j) => (j ? c.lineTo(px, py) : c.moveTo(px, py))); c.stroke();
    }
  }
}

/** Wood: long grooves with a knot here and there, inside a rectangle. */
function wood(g: G, h: G, r: () => number, x: number, y: number, w: number, t: number, upright: boolean, hue: number, sat: number, light: number, high = 0.8) {
  for (const c of [g, h]) { c.save(); c.beginPath(); c.rect(x, y, w, t); c.clip(); }
  g.fillStyle = hsl(hue, sat, light); g.fillRect(x, y, w, t);
  h.fillStyle = grey(high); h.fillRect(x, y, w, t);
  const long = upright ? t : w, wide = upright ? w : t, n = Math.ceil(wide / 1.7);
  const at = (a: number, b: number): [number, number] => (upright ? [x + b, y + a] : [x + a, y + b]);
  const knots = Array.from({ length: Math.floor((long * wide) / 5200 + r() * 0.8) }, () => [r() * long, wide * (0.25 + r() * 0.5), 2.5 + r() * 3.5]);
  for (let i = 0; i < n; i++) {
    const b = (i + r()) * (wide / n), dark = r(), wob = (r() - 0.5) * 3;
    for (const [c, col] of [[g, dark < 0.6 ? `rgba(20,10,4,${0.1 + dark * 0.35})` : `rgba(255,225,180,${(dark - 0.6) * 0.3})`], [h, dark < 0.6 ? `rgba(0,0,0,${0.12 + dark * 0.4})` : `rgba(255,255,255,${(dark - 0.6) * 0.35})`]] as const) {
      c.strokeStyle = col; c.lineWidth = 0.6 + dark * 1.1; c.beginPath();
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * long;
        let bb = b + Math.sin(k * 0.52) * wob;
        for (const [ka, kb, kr] of knots) { const d = (a - ka) / (kr * 4); bb += Math.sign(b - kb || 1) * kr * 1.3 * Math.exp(-d * d) * Math.exp(-Math.abs(b - kb) / (kr * 2.4)); }
        const [px, py] = at(a, bb);
        if (k) c.lineTo(px, py); else c.moveTo(px, py);
      }
      c.stroke();
    }
  }
  for (const [ka, kb, kr] of knots) {
    const [px, py] = at(ka, kb);
    for (let k = 3; k > 0; k--) for (const [c, col] of [[g, `rgba(24,12,5,0.3)`], [h, `rgba(0,0,0,0.22)`]] as const) { c.fillStyle = col; c.beginPath(); c.ellipse(px, py, (upright ? kr * 0.7 : kr * 1.2) * k / 3, (upright ? kr * 1.2 : kr * 0.7) * k / 3, 0, 0, 7); c.fill(); }
  }
  for (const c of [g, h]) c.restore();
}

/** An iron band or plate with a rolled edge, and its nails. */
function iron(g: G, h: G, x: number, y: number, w: number, t: number, col = '#2a2b30', nails = 0) {
  g.fillStyle = col; g.fillRect(x, y, w, t);
  for (let k = 0; k < 4; k++) { h.fillStyle = grey(0.86 + k * 0.035); h.fillRect(x + k, y + k, w - k * 2, t - k * 2); }
  for (let i = 0; i < nails; i++) stud(g, h, x + ((i + 0.5) / nails) * w, y + t / 2, Math.min(5, t * 0.24), '#4a4c54');
}
function stud(g: G, h: G, x: number, y: number, q: number, col: string) {
  g.fillStyle = 'rgba(0,0,0,0.4)'; g.beginPath(); g.arc(x, y + 0.6, q * 1.25, 0, 7); g.fill();
  g.fillStyle = col; g.beginPath(); g.arc(x, y, q, 0, 7); g.fill();
  const gr = h.createRadialGradient(x, y, 0, x, y, q); gr.addColorStop(0, '#fff'); gr.addColorStop(0.6, '#f0f0f0'); gr.addColorStop(1, '#a0a0a0');
  h.fillStyle = gr; h.beginPath(); h.arc(x, y, q, 0, 7); h.fill();
}

/** How deep each tile is carved (metres), how much it shines, and how rough its grain is. Tiles left out take their relief from their paint. */
const CUT: Record<number, [deep: number, gloss: number, grain: number]> = {
  [TILE.stone]: [0.034, 0.14, 0.95], [TILE.cobble]: [0.05, 0.3, 0.35], [TILE.timber]: [0.04, 0.08, 0.3], [TILE.plaster]: [0.014, 0.05, 0.8], [TILE.planks]: [0.022, 0.16, 0.2], [TILE.beam]: [0.02, 0.14, 0.25],
  [TILE.roof]: [0.045, 0.22, 0.3], [TILE.thatch]: [0.04, 0.05, 0.2], [TILE.door]: [0.045, 0.24, 0.2], [TILE.window]: [0.05, 0.5, 0.05], [TILE.hay]: [0.035, 0.05, 0.2], [TILE.golem]: [0.045, 0.14, 0.6],
  [TILE.ice]: [0.02, 0.72, 0.1], [TILE.crate]: [0.04, 0.12, 0.2], [TILE.brick]: [0.026, 0.12, 0.6], [TILE.cloth]: [0.012, 0.06, 0.2], [TILE.glow]: [0, 0, 0], [TILE.age]: [0, 0, 0], [TILE.linen]: [0.01, 0.05, 0.2], [TILE.skin]: [0.004, 0.2, 0.1], [TILE.marble]: [0.012, 0.4, 0.5],
  [TILE.metal]: [0.02, 0.8, 0.25], [TILE.lava]: [0.05, 0.1, 0.2], [TILE.earth]: [0.05, 0.1, 0.6], [TILE.flowers]: [0.04, 0.1, 0.2], [TILE.plate]: [0.03, 0.88, 0.12], [TILE.scales]: [0.05, 0.6, 0.15],
  [TILE.hide]: [0.03, 0.3, 0.5], [TILE.bone]: [0.02, 0.35, 0.3], [TILE.leaves]: [0.05, 0.3, 0.1], [TILE.bark]: [0.05, 0.08, 0.4], [TILE.crag]: [0.05, 0.12, 0.7], [TILE.soil]: [0.03, 0.08, 0.7], [TILE.snow]: [0.02, 0.4, 0.4], [TILE.needles]: [0.035, 0.18, 0.1], [TILE.steel]: [0.02, 0.86, 0.2],
  [TILE.glass]: [0.04, 0.68, 0], [TILE.lit]: [0.04, 0.68, 0], [TILE.stonework]: [0.05, 0.16, 0.5], [TILE.flats]: [0.05, 0.14, 0.4], [TILE.shop]: [0.05, 0.5, 0.05], [TILE.shop2]: [0.05, 0.5, 0.05], [TILE.shop3]: [0.05, 0.5, 0.05], [TILE.poster]: [0.01, 0.3, 0.05],
  [TILE.concrete]: [0.02, 0.16, 0.7], [TILE.enamel]: [0.0, 0.62, 0], [TILE.asphalt]: [0.03, 0.2, 0.8], [TILE.paving]: [0.03, 0.18, 0.6],
};
/** Tiles carved by hand below. */
const CARVED = new Set<number>([TILE.glass, TILE.lit, TILE.stonework, TILE.flats, TILE.shop, TILE.shop2, TILE.shop3, TILE.poster, TILE.concrete, TILE.asphalt, TILE.paving, TILE.thatch, TILE.age, TILE.linen, TILE.skin, TILE.stone, TILE.cobble, TILE.timber, TILE.plaster, TILE.planks, TILE.beam, TILE.roof, TILE.door, TILE.window, TILE.crate, TILE.brick, TILE.metal, TILE.plate, TILE.scales, TILE.marble, TILE.leaves, TILE.bark, TILE.crag, TILE.soil, TILE.snow, TILE.needles, TILE.cloth, TILE.golem, TILE.earth, TILE.steel]);

/** Broken rock: facets leaning every way, split by cracks. */
function facets(g: G, h: G, r: () => number, n: number, hue: number, sat: number, lo: number, hi: number) {
  for (let i = 0; i < n; i++) {
    const w = 34 + r() * 74, q = 26 + r() * 60, l = lo + r() * (hi - lo), a = 0.45 + r() * 0.4, k = 5 + Math.floor(r() * 3), at = Array.from({ length: k }, (_, j) => [(j + r() * 0.7) / k * 6.283, 0.7 + r() * 0.3]), dir = r() * 6.28, up = 0.35 + r() * 0.55;
    wrap(r() * S - w / 2, r() * S - q / 2, w, q, (x, y) => {
      const path = (c: G) => { c.beginPath(); at.forEach(([t, d], j) => { const X = x + w / 2 + Math.cos(t) * d * w / 2, Y = y + q / 2 + Math.sin(t) * d * q / 2; if (j) c.lineTo(X, Y); else c.moveTo(X, Y); }); c.closePath(); };
      path(g); g.fillStyle = hsl(hue + (r() - 0.5) * 8, sat, l, a * 0.7); g.fill();
      const gr = h.createLinearGradient(x + w / 2 - Math.cos(dir) * w / 2, y + q / 2 - Math.sin(dir) * q / 2, x + w / 2 + Math.cos(dir) * w / 2, y + q / 2 + Math.sin(dir) * q / 2);
      gr.addColorStop(0, `rgba(${up * 255},${up * 255},${up * 255},${a})`); gr.addColorStop(1, `rgba(${(up - 0.3) * 255},${(up - 0.3) * 255},${(up - 0.3) * 255},${a})`);
      path(h); h.fillStyle = gr; h.fill();
    });
  }
}

/** A pane of glass with a dim room behind it: a ceiling, sometimes a blind, sometimes somebody's lamp. Whatever is red enough here glows at night. */
function room(g: G, h: G, r: () => number, x: number, y: number, w: number, t: number, lit: boolean) {
  const gr = g.createLinearGradient(0, y, 0, y + t), warm = r() < 0.7;
  if (lit) { gr.addColorStop(0, warm ? '#fff0c8' : '#f2f6ff'); gr.addColorStop(0.35, warm ? '#ffd890' : '#dfe9f8'); gr.addColorStop(1, warm ? '#c08a4c' : '#a8b4c6'); } else { gr.addColorStop(0, '#2b3740'); gr.addColorStop(0.3, '#38474f'); gr.addColorStop(1, '#465860'); }
  g.fillStyle = gr; g.fillRect(x, y, w, t);
  h.fillStyle = grey(0.24); h.fillRect(x, y, w, t);
  if (lit) { // furniture and people, against the light
    g.fillStyle = 'rgba(50,34,22,0.75)';
    for (let i = 0; i < 3; i++) { const a = x + r() * w * 0.8, q = t * (0.12 + r() * 0.3); g.fillRect(a, y + t - q, w * (0.1 + r() * 0.25), q); }
    g.fillStyle = 'rgba(255,255,255,0.8)'; for (let i = 0; i < 2; i++) g.fillRect(x + w * (0.12 + i * 0.45), y + t * 0.07, w * 0.28, 2.4);
  }
  if (r() < 0.42) {
    const q = t * (0.15 + r() * 0.5);
    g.fillStyle = lit ? 'rgba(240,214,164,0.9)' : 'rgba(122,132,136,0.75)'; g.fillRect(x, y, w, q);
    g.fillStyle = 'rgba(0,0,0,0.16)'; for (let a = y + 2; a < y + q; a += 4) g.fillRect(x, a, w, 1.4);
  }
  // the frame throws a shadow on the glass
  const s = g.createLinearGradient(0, y, 0, y + 8); s.addColorStop(0, 'rgba(0,0,0,0.5)'); s.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = s; g.fillRect(x, y, w, 8);
}
/** One storey of a wall of glass: three panes between fins, and the dark band that hides the floor. */
function curtain(g: G, h: G, r: () => number, on: (i: number) => boolean) {
  g.fillStyle = '#7d868c'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.8); h.fillRect(0, 0, S, S);
  for (let i = 0; i < 3; i++) {
    const x = 5 + i * 83.7, w = 79;
    room(g, h, r, x, 8, w, 178, on(i));
    const gr = g.createLinearGradient(0, 194, 0, 250); gr.addColorStop(0, '#34444d'); gr.addColorStop(1, '#25323a');
    g.fillStyle = gr; g.fillRect(x, 194, w, 56); h.fillStyle = grey(0.34); h.fillRect(x, 194, w, 56);
  }
  // fins stand out from the glass, and catch the light down one side
  for (const x of [0, 83.7, 167.4, 251]) { g.fillStyle = '#a9b2b8'; g.fillRect(x, 0, 5, S); g.fillStyle = '#5a6268'; g.fillRect(x + 3.6, 0, 1.4, S); h.fillStyle = grey(1); h.fillRect(x, 0, 5, S); }
  g.fillStyle = '#8d969c'; g.fillRect(0, 186, S, 7); g.fillStyle = '#4c5459'; g.fillRect(0, 192, S, 2);
}
/** A sash window set back in a wall: sill, frame, and the wall's own shadow over the top of it. */
function sash(g: G, h: G, r: () => number, x: number, y: number, w: number, t: number, frame: string, lit = false) {
  h.fillStyle = grey(0.2); h.fillRect(x, y, w, t); g.fillStyle = '#23211f'; g.fillRect(x, y, w, t);
  g.fillStyle = frame; g.fillRect(x + 2, y + 2, w - 4, t - 4); h.fillStyle = grey(0.42); h.fillRect(x + 2, y + 2, w - 4, t - 4);
  const half = (t - 12) / 2;
  room(g, h, r, x + 6, y + 6, w - 12, half - 1, lit); room(g, h, r, x + 6, y + 7 + half, w - 12, half - 1, lit);
  const s = g.createLinearGradient(0, y, 0, y + 14); s.addColorStop(0, 'rgba(0,0,0,0.6)'); s.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = s; g.fillRect(x, y, w, 14);
  const l = g.createLinearGradient(x, 0, x + 8, 0); l.addColorStop(0, 'rgba(0,0,0,0.45)'); l.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = l; g.fillRect(x, y, 8, t);
}
/** A shop at street level: a sign over it, a striped awning, one wide window and a glass door. */
function shopfront(g: G, h: G, r: () => number, name: string, sign: string, letters: string) {
  g.fillStyle = '#2e2c2b'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.6); h.fillRect(0, 0, S, S);
  g.fillStyle = sign; g.fillRect(6, 6, S - 12, 34); h.fillStyle = grey(0.95); h.fillRect(6, 6, S - 12, 34);
  g.fillStyle = letters; g.font = 'bold 25px Georgia, serif'; g.textAlign = 'center'; g.fillText(name, S / 2, 32); g.textAlign = 'left';
  for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#f4efe4' : '#b9b2a8'; g.beginPath(); g.moveTo(i * 16, 44); g.lineTo(i * 16 + 16, 44); g.lineTo(i * 16 + 16, 66); g.arc(i * 16 + 8, 66, 8, 0, Math.PI); g.closePath(); g.fill(); }
  h.fillStyle = grey(1); h.fillRect(0, 44, S, 26); g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 74, S, 6);
  room(g, h, r, 10, 80, 150, 140, true); room(g, h, r, 172, 80, 74, 168, true);
  // what is in the window
  for (let i = 0; i < 9; i++) { g.fillStyle = hsl(r() * 360, 45, 42 + r() * 20); const w = 8 + r() * 12, t = 14 + r() * 34; g.fillRect(16 + i * 15.6, 218 - t, w, t); }
  g.fillStyle = '#4a4744'; g.fillRect(0, 220, 166, 36); h.fillStyle = grey(0.8); h.fillRect(0, 220, 166, 36); g.fillStyle = '#5f5b57'; g.fillRect(12, 227, 140, 22);
  for (const q of [82, 160, 246]) { g.fillStyle = '#1f1e1d'; g.fillRect(q, 78, q === 160 ? 12 : 5, S - 78); h.fillStyle = grey(0.9); h.fillRect(q, 78, q === 160 ? 12 : 5, S - 78); }
  g.fillStyle = '#d8c48a'; g.fillRect(178, 160, 3.4, 34);
}

const PAINT: Record<number, (g: G, r: () => number, h: G) => void> = {
  [TILE.glass]: (g, r, h) => curtain(g, h, r, () => false),
  [TILE.lit]: (g, r, h) => curtain(g, h, r, (i) => i !== 1),
  [TILE.stonework]: (g, r, h) => {
    // pale stone between two tall windows, with piers that run on up the building
    g.fillStyle = '#cfc8ba'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.62); h.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 32) { g.fillStyle = 'rgba(60,50,40,0.32)'; g.fillRect(0, y, S, 1.4); h.fillStyle = grey(0.42); h.fillRect(0, y, S, 1.6); }
    for (const x of [0, 116, 232]) { g.fillStyle = '#dcd6c9'; g.fillRect(x, 0, 24, S); h.fillStyle = grey(0.96); h.fillRect(x, 0, 24, S); g.fillStyle = 'rgba(40,34,28,0.45)'; g.fillRect(x + 23, 0, 3, S); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x, 0, 2, S); for (let y = 0; y < S; y += 64) { g.fillStyle = 'rgba(60,50,40,0.3)'; g.fillRect(x, y, 24, 1.3); } }
    for (const x of [34, 150]) {
      sash(g, h, r, x, 40, 72, 150, '#4b4a45', false);
      g.fillStyle = '#e4dfd3'; g.fillRect(x - 6, 190, 84, 9); h.fillStyle = grey(0.98); h.fillRect(x - 6, 190, 84, 9); g.fillStyle = 'rgba(30,24,18,0.5)'; g.fillRect(x - 6, 199, 84, 4);
      // a carved panel under each sill
      g.fillStyle = 'rgba(60,50,40,0.3)'; g.fillRect(x + 6, 212, 60, 32); g.fillStyle = '#d6cfc1'; g.fillRect(x + 9, 215, 54, 26); h.fillStyle = grey(0.45); h.fillRect(x + 6, 212, 60, 32); h.fillStyle = grey(0.7); h.fillRect(x + 9, 215, 54, 26);
      for (const c of [g, h]) { c.strokeStyle = c === g ? 'rgba(70,60,46,0.6)' : grey(0.4); c.lineWidth = 2; for (let k = 1; k < 5; k++) { c.beginPath(); c.moveTo(x + 36, 241); c.lineTo(x + 9 + k * 10.8, 217); c.stroke(); } }
    }
    wear(g, h, r, 60, 14, 0.08); speckle(g, r, 1300, 0.06, 0.08, 1.6);
  },
  [TILE.flats]: (g, r, h) => {
    // old brick, laid small, with stone round the windows. The building's own colour tints the brick
    courses(g, h, r, 26, 11, () => hsl(16 + r() * 8, 26 + r() * 10, 47 + r() * 13), '#a39a8c', 1.3, 0.1, 0.3, 0.5);
    for (const x of [22, 146]) {
      g.fillStyle = '#d9d2c4'; g.fillRect(x - 8, 34, 104, 15); h.fillStyle = grey(0.95); h.fillRect(x - 8, 34, 104, 15);
      g.fillStyle = 'rgba(30,20,14,0.4)'; g.fillRect(x - 8, 49, 104, 3);
      sash(g, h, r, x, 50, 88, 142, '#cfc9bd', false);
      g.fillStyle = '#ddd6c9'; g.fillRect(x - 8, 192, 104, 10); h.fillStyle = grey(1); h.fillRect(x - 8, 192, 104, 10); g.fillStyle = 'rgba(30,20,14,0.5)'; g.fillRect(x - 8, 202, 104, 4);
    }
    wear(g, h, r, 50, 18, 0.1); speckle(g, r, 900, 0.06, 0.1, 1.6);
  },
  [TILE.shop]: (g, r, h) => shopfront(g, h, r, 'BREAD & CAKES', '#3b2a22', '#ffe4b0'),
  [TILE.shop2]: (g, r, h) => shopfront(g, h, r, 'OLD BOOKS', '#1f3a36', '#f3e6c4'),
  [TILE.shop3]: (g, r, h) => shopfront(g, h, r, 'STAFFS & HATS', '#2a2446', '#ffd98a'),
  [TILE.poster]: (g, r, h) => {
    // a hoarding for the circus of the elements, which has never once come to town
    h.fillStyle = grey(0.7); h.fillRect(0, 0, S, S);
    const sky = g.createLinearGradient(0, 0, 0, S); sky.addColorStop(0, '#2a1a5e'); sky.addColorStop(0.55, '#d8508a'); sky.addColorStop(1, '#ffb45a'); g.fillStyle = sky; g.fillRect(0, 0, S, S);
    g.fillStyle = '#ffe9a8'; g.beginPath(); g.arc(178, 118, 46, 0, 7); g.fill();
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`; g.fillRect(r() * S, r() * 110, 1.6, 1.6); }
    g.fillStyle = '#1b1238'; for (let i = 0; i < 15; i++) { const w = 12 + r() * 14, t = 20 + r() * 74; g.fillRect(i * 18 - 4, S - 26 - t, w, t + 30); }
    // a wizard in the air, over the roofs, with a trail of sparks
    g.fillStyle = '#120a2a'; g.beginPath(); g.moveTo(120, 92); g.lineTo(158, 70); g.lineTo(150, 88); g.lineTo(196, 112); g.lineTo(152, 112); g.lineTo(108, 142); g.lineTo(128, 112); g.closePath(); g.fill(); g.beginPath(); g.arc(163, 70, 8, 0, 7); g.fill();
    for (let i = 0; i < 50; i++) { const k = r(); g.fillStyle = `rgba(255,${200 + r() * 55 | 0},120,${1 - k})`; g.beginPath(); g.arc(112 - k * 100, 140 + k * 36 + (r() - 0.5) * 20 * k, 3 * (1 - k) + 0.7, 0, 7); g.fill(); }
    g.fillStyle = '#fff6dc'; g.font = 'bold 34px Georgia, serif'; g.textAlign = 'center'; g.fillText('LEARN TO FLY', S / 2, 226); g.font = '15px Georgia, serif'; g.fillText('no experience needed', S / 2, 246);
    g.strokeStyle = '#e9e4da'; g.lineWidth = 5; g.strokeRect(2.5, 2.5, S - 5, S - 5);
  },
  [TILE.enamel]: (g, r, h) => {
    // car paint: even, with the least road dust on it
    g.fillStyle = '#efefee'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.7); h.fillRect(0, 0, S, S);
    wear(g, h, r, 8, 90, 0.02); speckle(g, r, 500, 0.02, 0.05, 1.2);
  },
  [TILE.concrete]: (g, r, h) => {
    g.fillStyle = '#a9a7a2'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.7); h.fillRect(0, 0, S, S);
    wear(g, h, r, 60, 40, 0.07);
    for (const y of [0, 128]) { g.fillStyle = 'rgba(40,40,40,0.3)'; g.fillRect(0, y, S, 1.4); h.fillStyle = grey(0.35); h.fillRect(0, y, S, 2); }
    for (const x of [32, 96, 160, 224]) for (const y of [64, 192]) { g.fillStyle = 'rgba(30,30,30,0.4)'; g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); h.fillStyle = grey(0.2); h.beginPath(); h.arc(x, y, 3, 0, 7); h.fill(); }
    cracks(g, h, r, 3, 0.4); speckle(g, r, 1800, 0.06, 0.09, 1.6);
  },
  [TILE.asphalt]: (g, r, h) => {
    g.fillStyle = '#46474a'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.45); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 5200; i++) { const x = r() * S, y = r() * S, q = 0.7 + r() * 1.7, l = 22 + r() * 30; g.fillStyle = hsl(30 + r() * 20, 4, l); g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); h.fillStyle = grey(0.4 + r() * 0.5); h.beginPath(); h.arc(x, y, q, 0, 7); h.fill(); }
    cracks(g, h, r, 3, 0.5);
  },
  [TILE.paving]: (g, r, h) => {
    // two slabs by two, and a few of them newer than the rest
    g.fillStyle = '#5b5955'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.1); h.fillRect(0, 0, S, S);
    for (const x of [0, 128]) for (const y of [0, 128]) { const l = 58 + r() * 10; slab(g, h, r, x + 1.5, y + 1.5, 125, 125, hsl(36, 5, l), 0.7 + r() * 0.12, 0.4, 1.6); }
    wear(g, h, r, 60, 22, 0.08); cracks(g, h, r, 2, 0.4); speckle(g, r, 2200, 0.07, 0.1, 1.5);
    for (let i = 0; i < 12; i++) { g.fillStyle = 'rgba(30,30,30,0.28)'; g.beginPath(); g.arc(r() * S, r() * S, 1.5 + r() * 2, 0, 7); g.fill(); }
  },
  [TILE.age]: (g, r) => {
    const n = grainCanvas();
    g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
    g.globalCompositeOperation = 'lighter';
    // red: clouds. Green: the same, drawn out down the wall
    const tint = (c: string, from: CanvasImageSource) => { const t = document.createElement('canvas'); t.width = t.height = S; const x = t.getContext('2d')!; x.drawImage(from, 0, 0, S, S); x.globalCompositeOperation = 'multiply'; x.fillStyle = c; x.fillRect(0, 0, S, S); g.drawImage(t, 0, 0, S, S); };
    tint('#ff0000', n);
    const long = document.createElement('canvas'); long.width = long.height = S; const l = long.getContext('2d')!;
    for (let i = 0; i < 260; i++) { const x = r() * S, y = r() * S, t = 40 + r() * 150, w = 1 + r() * r() * 12, k = r() * 0.35; for (const oy of [0, -S]) { const f = l.createLinearGradient(0, y + oy, 0, y + oy + t); f.addColorStop(0, `rgba(255,255,255,${k})`); f.addColorStop(1, 'rgba(255,255,255,0)'); l.fillStyle = f; for (const ox of [0, -S]) l.fillRect(x + ox, y + oy, w, t); } }
    tint('#00ff00', long);
    g.globalCompositeOperation = 'source-over';
  },
  [TILE.stone]: (g, r, h) => {
    courses(g, h, r, 5, 3, () => hsl(30 + r() * 14, 7 + r() * 9, 56 + r() * 22), '#7d7364', 4.5, 0.62, 2.6, 3.4);
    wear(g, h, r, 150, 26, 0.14); wear(g, h, r, 420, 4, 0.22);
    speckle(g, r, 1600, 0.08, 0.1, 2);
  },
  [TILE.flowers]: (g, r) => {
    g.fillStyle = '#2f7a2c'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 260; i++) { g.fillStyle = hsl(95 + r() * 40, 55, 22 + r() * 26); const w = 8 + r() * 16; wrap(r() * S, r() * S, w, w, (x, y) => { g.beginPath(); g.ellipse(x, y, w / 2, w / 4, r() * 3, 0, 7); g.fill(); }); }
    const cols = ['#ff5a4a', '#ffd23a', '#ffffff', '#ff8ac8', '#b08aff', '#ff9a3a'];
    for (let i = 0; i < 120; i++) {
      const c = cols[Math.floor(r() * cols.length)], w = 9 + r() * 9;
      wrap(r() * S, r() * S, w, w, (x, y) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, w / 2, 0, 7); g.fill(); g.fillStyle = 'rgba(255,230,120,0.9)'; g.beginPath(); g.arc(x, y, w / 6, 0, 7); g.fill(); });
    }
  },
  [TILE.cobble]: (g, r, h) => {
    g.fillStyle = '#39352e'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.1); h.fillRect(0, 0, S, S);
    // stones set in staggered rows, no two alike, each one domed
    for (let row = 0; row < 8; row++) for (let i = 0; i < 7; i++) {
      const w = 33 + r() * 7, q = 28 + r() * 7, l = 42 + r() * 22, hue = 28 + r() * 22, a = (r() - 0.5) * 0.5, up = 0.75 + r() * 0.25;
      wrap((i + (row % 2) * 0.5) * (S / 7) + (r() - 0.5) * 6, row * 32 + (r() - 0.5) * 6, w, q, (x, y) => {
        // more a worn block than a ball
        const path = (c: G, t: number) => { c.beginPath(); for (let j = 0; j < 14; j++) { const f = (j / 14) * 6.283 + a, cx = Math.cos(f), sy = Math.sin(f), m = 1 / Math.pow(Math.pow(Math.abs(cx), 3.2) + Math.pow(Math.abs(sy), 3.2), 1 / 3.2), k = m * (0.95 + 0.07 * Math.sin(j * 2.3 + hue)) * t, X = x + w / 2 + cx * k * w / 2, Y = y + q / 2 + sy * k * q / 2; if (j) c.lineTo(X, Y); else c.moveTo(X, Y); } c.closePath(); };
        path(g, 1); g.fillStyle = hsl(hue, 9, l); g.fill();
        for (let k = 0; k < 7; k++) { const t = 1 - k / 9; h.fillStyle = grey(up * Math.sqrt(1 - Math.pow(t, 3) * 0.86)); path(h, t); h.fill(); }
      });
    }
    wear(g, h, r, 120, 10, 0.14); speckle(g, r, 1500, 0.08, 0.12, 2);
  },
  [TILE.timber]: (g, r, h) => {
    g.fillStyle = '#eadfc6'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.45); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(150,120,70,${r() * 0.07})`; g.beginPath(); g.ellipse(r() * S, r() * S, 10 + r() * 40, 6 + r() * 20, r() * 3, 0, 7); g.fill(); }
    wear(g, h, r, 60, 26, 0.05); cracks(g, h, r, 2, 0.3);
    const beam = (x: number, y: number, w: number, t: number) => {
      // plaster dips where it meets the wood
      for (const ox of [0, S]) for (const oy of [0, S]) { if (x + ox - 3 > S || y + oy - 3 > S) continue; h.fillStyle = grey(0.3); h.fillRect(x + ox - 3, y + oy - 3, w + 6, t + 6); g.fillStyle = 'rgba(70,48,28,0.35)'; g.fillRect(x + ox - 2, y + oy - 2, w + 4, t + 4); wood(g, h, r, x + ox, y + oy, w, t, t > w, 24, 34, 22, 0.95); }
    };
    g.save(); h.save();
    for (const c of [g, h]) { c.translate(S * 0.75, S * 0.5); c.rotate(-0.95); }
    wood(g, h, r, -S * 0.42, -8, S * 0.84, 16, false, 24, 34, 21, 0.9);
    g.restore(); h.restore();
    beam(0, -11, S, 22); beam(-11, 0, 22, S); beam(S / 2 - 9, 0, 18, S);
    for (const [x, y] of [[S / 2, 0], [S / 2, S], [0, 0], [S, 0], [0, S], [S, S]]) stud(g, h, x, y, 2.6, '#2b2019');
  },
  [TILE.plaster]: (g, r, h) => {
    g.fillStyle = '#e6dcc6'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.6); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 50; i++) { g.fillStyle = `rgba(140,110,70,${r() * 0.07})`; g.beginPath(); g.ellipse(r() * S, r() * S, 10 + r() * 50, 6 + r() * 24, r() * 3, 0, 7); g.fill(); }
    // the sweep of the trowel
    for (let i = 0; i < 70; i++) { const x = r() * S, y = r() * S, q = 20 + r() * 34, a = r() * 6.3; h.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.12)'; h.lineWidth = 3 + r() * 8; h.beginPath(); h.arc(x, y, q, a, a + 1 + r()); h.stroke(); }
    wear(g, h, r, 60, 16, 0.07); cracks(g, h, r, 4, 0.5); speckle(g, r, 1500, 0.05, 0.06, 2);
  },
  [TILE.planks]: (g, r, h) => {
    g.fillStyle = '#120c08'; g.fillRect(0, 0, S, S); h.fillStyle = '#000'; h.fillRect(0, 0, S, S);
    const n = 8, w = S / n;
    for (let i = 0; i < n; i++) wood(g, h, r, i * w + 1.2, 0, w - 2.4, S, true, 25 + r() * 8, 36, 29 + r() * 13, 0.66 + r() * 0.3);
    for (let i = 0; i < n; i++) for (const y of [20, S - 20]) stud(g, h, i * w + w / 2, y, 2.4, '#26211f');
  },
  [TILE.beam]: (g, r, h) => { wood(g, h, r, 0, 0, S, S, false, 25, 36, 21, 0.8); wear(g, h, r, 30, 20, 0.12); cracks(g, h, r, 3, 0.5); },
  [TILE.roof]: (g, r, h) => {
    // neutral shingles: the building's own colour tints them. Each course lies over the one below, its lower edge standing proud
    g.fillStyle = '#4a4744'; g.fillRect(0, 0, S, S); h.fillStyle = '#000'; h.fillRect(0, 0, S, S);
    const rows = 8, rh = S / rows, n = 8, sw = S / n;
    for (let row = rows - 1; row >= 0; row--) for (let i = 0; i < n; i++) {
      const l = 60 + r() * 24, drop = (r() - 0.5) * 5, up = 0.78 + r() * 0.2, lean = (r() - 0.5) * 0.12;
      wrap(i * sw + (row % 2 ? sw / 2 : 0), row * rh - 2, sw, rh + 10, (x, y) => {
        for (const c of [g, h]) {
          c.beginPath(); c.moveTo(x + 0.9, y); c.lineTo(x + sw - 0.9, y); c.lineTo(x + sw - 0.9, y + rh - 5 + drop); c.quadraticCurveTo(x + sw / 2, y + rh + 7 + drop, x + 0.9, y + rh - 5 + drop); c.closePath();
        }
        const gr = g.createLinearGradient(0, y, 0, y + rh); gr.addColorStop(0, hsl(30, 4, l - 20)); gr.addColorStop(0.4, hsl(30, 4, l)); gr.addColorStop(1, hsl(30, 5, l + 4));
        g.fillStyle = gr; g.fill();
        const hr = h.createLinearGradient(x, y, x + sw * lean * 6, y + rh); hr.addColorStop(0, grey(0.25)); hr.addColorStop(1, grey(up));
        h.fillStyle = hr; h.fill();
      });
    }
    wear(g, h, r, 90, 9, 0.16); speckle(g, r, 1300, 0.08, 0.1, 2);
  },
  [TILE.thatch]: (g, r, h) => {
    // bundles of reed laid from the eaves up, every straw drawn, the ends of each layer ragged and thrown into shade by the next
    g.fillStyle = '#4a3f2c'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.2); h.fillRect(0, 0, S, S);
    const rows = 4, rh = S / rows;
    for (let row = rows - 1; row >= 0; row--) for (let i = 0; i < 620; i++) {
      const x = r() * S, bunch = Math.sin(x * 0.147 + row * 2.1) * 4 + Math.sin(x * 0.39 + row) * 2.5, end = row * rh + rh + 8 + bunch + (r() - 0.3) * 9, len = rh * (0.8 + r() * 0.5), l = 34 + r() * 30, up = 0.45 + r() * 0.5, sway = (r() - 0.5) * 7, w = 0.9 + r() * 1.1;
      wrap(x - 6, end - len, 12, len, (X, Y) => {
        const gr = g.createLinearGradient(0, Y, 0, Y + len); gr.addColorStop(0, hsl(38, 18, l * 0.45)); gr.addColorStop(0.45, hsl(39 + r() * 6, 24, l)); gr.addColorStop(1, hsl(40, 26, l * 1.12));
        const hr = h.createLinearGradient(0, Y, 0, Y + len); hr.addColorStop(0, grey(0.12)); hr.addColorStop(1, grey(up));
        for (const [c, f] of [[g, gr], [h, hr]] as const) { c.strokeStyle = f; c.lineWidth = w; c.beginPath(); c.moveTo(X + 6, Y); c.lineTo(X + 6 + sway, Y + len); c.stroke(); }
      });
    }
    wear(g, h, r, 40, 34, 0.12);
  },
  [TILE.door]: (g, r, h) => {
    g.fillStyle = '#1d140e'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.1); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 5; i++) wood(g, h, r, 18 + i * 44, 14, 42.4, S - 14, true, 23, 42, 25 + r() * 9, 0.42 + r() * 0.08);
    for (const [x, y, w, t] of [[0, 0, 16, S], [S - 16, 0, 16, S], [0, 0, S, 14]]) wood(g, h, r, x, y, w, t, t > w, 22, 38, 15, 0.8);
    for (const y of [56, 170]) iron(g, h, 16, y, S - 46, 16, '#232328', 6);
    h.strokeStyle = grey(1); g.strokeStyle = '#c9a23a'; for (const c of [g, h]) { c.lineWidth = 4.5; c.beginPath(); c.arc(S - 50, 128, 10, 0, 7); c.stroke(); }
    stud(g, h, S - 50, 117, 5, '#e2bc50');
  },
  [TILE.window]: (g, r, h) => {
    g.fillStyle = '#3a281b'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.12); h.fillRect(0, 0, S, S);
    const gr = g.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S * 0.7);
    gr.addColorStop(0, '#fff0b0'); gr.addColorStop(0.6, '#ffc050'); gr.addColorStop(1, '#e07a20');
    g.fillStyle = gr; g.fillRect(26, 26, S - 52, S - 52);
    // small leaded panes, each with its own waver
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const x = 26 + i * 51, y = 26 + j * 51; g.fillStyle = `rgba(${r() < 0.5 ? '255,250,220' : '160,70,10'},${r() * 0.2})`; g.fillRect(x, y, 51, 51); h.fillStyle = grey(0.1 + r() * 0.05); h.fillRect(x, y, 51, 51); }
    g.strokeStyle = '#2a2320'; h.strokeStyle = grey(0.3);
    for (const c of [g, h]) { c.lineWidth = 3; c.beginPath(); for (const k of [77, 179]) { c.moveTo(k, 26); c.lineTo(k, S - 26); c.moveTo(26, k); c.lineTo(S - 26, k); } c.stroke(); }
    wood(g, h, r, S / 2 - 7, 20, 14, S - 40, true, 24, 38, 17, 0.6); wood(g, h, r, 20, S / 2 - 7, S - 40, 14, false, 24, 38, 17, 0.62);
    for (const [x, y, w, t] of [[0, 0, S, 26], [0, S - 26, S, 26], [0, 0, 26, S], [S - 26, 0, 26, S]]) wood(g, h, r, x, y, w, t, t > w, 24, 38, 18, 0.95);
  },
  [TILE.hay]: (g, r) => {
    g.fillStyle = '#c9a64a'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 1100; i++) { g.strokeStyle = hsl(42 + r() * 10, 55, 38 + r() * 34, 0.7); g.lineWidth = 1 + r(); const x = r() * S, y = r() * S, a = r() * 6.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 22, y + Math.sin(a) * 22); g.stroke(); }
  },
  [TILE.golem]: (g, r, h) => {
    g.fillStyle = '#5b574f'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.5); h.fillRect(0, 0, S, S);
    facets(g, h, r, 46, 40, 5, 26, 52); cracks(g, h, r, 12, 0.8);
    for (let i = 0; i < 12; i++) { const x = r() * S, y = r() * S, w = 8 + r() * 26, q = 6 + r() * 14, a = r() * 3; g.fillStyle = hsl(95, 35, 24 + r() * 12, 0.55); g.beginPath(); g.ellipse(x, y, w, q, a, 0, 7); g.fill(); h.fillStyle = 'rgba(255,255,255,0.12)'; h.beginPath(); h.ellipse(x, y, w, q, a, 0, 7); h.fill(); }
    wear(g, h, r, 160, 7, 0.2); speckle(g, r, 1500, 0.08, 0.12, 2);
  },
  [TILE.ice]: (g, r) => {
    const gr = g.createLinearGradient(0, 0, S, S); gr.addColorStop(0, '#d6f2ff'); gr.addColorStop(0.5, '#8fd0f5'); gr.addColorStop(1, '#c8ecff');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 40; i++) { g.strokeStyle = r() < 0.6 ? `rgba(255,255,255,${0.3 + r() * 0.5})` : 'rgba(40,110,170,0.5)'; g.lineWidth = 1 + r() * 2; const x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 160, y + (r() - 0.5) * 160); g.stroke(); }
  },
  [TILE.crate]: (g, r, h) => {
    g.fillStyle = '#1a110a'; g.fillRect(0, 0, S, S); h.fillStyle = '#000'; h.fillRect(0, 0, S, S);
    for (let i = 0; i < 6; i++) wood(g, h, r, 0, (i * S) / 6 + 1.5, S, S / 6 - 3, false, 30, 40, 37 + r() * 10, 0.4 + r() * 0.1);
    g.save(); h.save(); for (const c of [g, h]) { c.translate(S / 2, S / 2); c.rotate(Math.PI / 4); } wood(g, h, r, -S * 0.62, -12, S * 1.24, 24, false, 28, 44, 29, 0.72); g.restore(); h.restore();
    for (const [x, y, w, t] of [[0, 0, 28, S], [S - 28, 0, 28, S], [0, 0, S, 28], [0, S - 28, S, 28]]) wood(g, h, r, x, y, w, t, t > w, 28, 46, 27, 0.92);
    for (const x of [14, S - 14]) for (const y of [14, S - 14]) stud(g, h, x, y, 4, '#2a2724');
  },
  [TILE.brick]: (g, r, h) => {
    courses(g, h, r, 9, 4, () => hsl(9 + r() * 9, 38 + r() * 12, 32 + r() * 15), '#b0a28d', 3.4, 0.16, 1.2, 2.2);
    wear(g, h, r, 200, 7, 0.18); wear(g, h, r, 40, 26, 0.09); speckle(g, r, 1500, 0.08, 0.12, 2);
  },
  [TILE.linen]: (g, r, h) => {
    // homespun: thread over thread, some thicker than others, and faded in places
    g.fillStyle = '#d2cdc4'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.4); h.fillRect(0, 0, S, S);
    for (const up of [0, 1]) for (let i = 0; i < S; i += 2) {
      const a = r();
      h.fillStyle = `rgba(255,255,255,${0.12 + a * 0.3})`; g.fillStyle = a < 0.5 ? `rgba(0,0,0,${0.02 + a * 0.05})` : `rgba(255,255,255,${(a - 0.5) * 0.08})`;
      for (const c of [g, h]) if (up) c.fillRect(i, 0, 1.1, S); else c.fillRect(0, i, S, 1.1);
    }
    wear(g, h, r, 30, 60, 0.12);
  },
  [TILE.skin]: (g, r, h) => {
    g.fillStyle = '#f2ece8'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.7); h.fillRect(0, 0, S, S);
    // blood close under it here and there, freckles, and pores
    for (let i = 0; i < 60; i++) { const w = 20 + r() * 50; wrap(r() * S - w / 2, r() * S - w / 2, w, w, (x, y) => { const f = g.createRadialGradient(x + w / 2, y + w / 2, 0, x + w / 2, y + w / 2, w / 2); f.addColorStop(0, r() < 0.6 ? 'rgba(226,130,110,0.14)' : 'rgba(255,244,220,0.16)'); f.addColorStop(1, 'rgba(255,220,200,0)'); g.fillStyle = f; g.fillRect(x, y, w, w); }); }
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(120,60,30,${r() * 0.12})`; g.beginPath(); g.arc(r() * S, r() * S, 0.6 + r() * 1.3, 0, 7); g.fill(); }
    for (let i = 0; i < 2600; i++) { h.fillStyle = `rgba(0,0,0,${0.08 + r() * 0.16})`; h.fillRect(r() * S, r() * S, 1.1, 1.1); }
  },
  [TILE.cloth]: (g, r, h) => {
    g.fillStyle = '#d8d2c8'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.5); h.fillRect(0, 0, S, S);
    for (let x = 0; x < S; x += 64) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, 0, 30, S); }
    // the weave
    for (let y = 0; y < S; y += 2) { const a = r() * 0.3; h.fillStyle = `rgba(0,0,0,${0.2 + a})`; h.fillRect(0, y, S, 0.9); g.fillStyle = `rgba(0,0,0,${0.03 + a * 0.12})`; g.fillRect(0, y, S, 1); }
    for (let x = 0; x < S; x += 2) { h.fillStyle = `rgba(0,0,0,${0.12 + r() * 0.2})`; h.fillRect(x, 0, 0.8, S); }
  },
  [TILE.glow]: (g) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S); },
  [TILE.marble]: (g, r, h) => {
    g.fillStyle = '#c6c0b2'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.8); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(150,155,170,${r() * 0.08})`; g.beginPath(); g.ellipse(r() * S, r() * S, 20 + r() * 50, 8 + r() * 20, 0.7, 0, 7); g.fill(); }
    for (let i = 0; i < 16; i++) { g.strokeStyle = `rgba(110,115,125,${0.15 + r() * 0.3})`; g.lineWidth = 0.6 + r() * 2; let x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 7; k++) { x += (r() - 0.3) * 50; y += (r() - 0.3) * 40; g.lineTo(x, y); } g.stroke(); }
    wear(g, h, r, 60, 20, 0.12); wear(g, h, r, 120, 4, 0.16); speckle(g, r, 1200, 0.07, 0.1, 2);
  },
  [TILE.metal]: (g, r, h) => {
    g.fillStyle = '#3c3f46'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.7); h.fillRect(0, 0, S, S);
    grain(g, r, false, 80, 0.15);
    // beaten by hand: shallow dents all over
    for (let i = 0; i < 240; i++) { const x = r() * S, y = r() * S, q = 6 + r() * 10; const gr = h.createRadialGradient(x, y, 0, x, y, q); gr.addColorStop(0, 'rgba(0,0,0,0.2)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); h.fillStyle = gr; h.fillRect(x - q, y - q, q * 2, q * 2); g.fillStyle = `rgba(255,255,255,${r() * 0.05})`; g.beginPath(); g.arc(x, y, q * 0.7, 0, 7); g.fill(); }
    for (let x = 16; x < S; x += 56) for (let y = 16; y < S; y += 56) stud(g, h, x, y, 5, '#565a64');
    wear(g, h, r, 40, 12, 0.14);
  },
  [TILE.earth]: (g, r, h) => {
    // raised bedrock: grey-brown stone in broken facets, split by a few dark cracks
    g.fillStyle = '#8d8272'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.5); h.fillRect(0, 0, S, S);
    facets(g, h, r, 60, 33, 14, 34, 62); cracks(g, h, r, 11, 0.8); wear(g, h, r, 200, 7, 0.2);
    speckle(g, r, 1600, 0.08, 0.14, 2);
  },
  [TILE.lava]: (g, r) => {
    g.fillStyle = '#ffb340'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 46; i++) {
      const w = 30 + r() * 46, h = 26 + r() * 40, l = 10 + r() * 12;
      wrap(r() * S, r() * S, w, h, (x, y) => { g.fillStyle = hsl(15, 20, l); g.beginPath(); g.moveTo(x + r() * 8, y + r() * 8); g.lineTo(x + w - r() * 8, y + r() * 8); g.lineTo(x + w - r() * 8, y + h - r() * 8); g.lineTo(x + r() * 8, y + h - r() * 8); g.fill(); });
    }
  },
  // --- what bosses are made of. These are painted pale so a tint decides their colour.
  [TILE.plate]: (g, r, h) => {
    // a forged plate, meant to be stretched over one face: bevelled rim, engraved line, rivets
    const grad = g.createLinearGradient(0, 0, S * 0.35, S);
    grad.addColorStop(0, '#f2f4fa'); grad.addColorStop(0.45, '#bfc4d2'); grad.addColorStop(1, '#8f95a8');
    g.fillStyle = grad; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 90; i++) { const x = r() * S, y = r() * S, q = 6 + r() * 16; g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(30,34,60,0.07)'; g.beginPath(); g.ellipse(x, y, q, q * 0.7, r() * 3, 0, 7); g.fill(); }
    g.lineWidth = 20; g.strokeStyle = '#7b8196'; g.strokeRect(10, 10, S - 20, S - 20);
    g.lineWidth = 5; g.strokeStyle = '#f7f9ff'; g.strokeRect(5, 5, S - 10, S - 10);
    g.lineWidth = 4; g.strokeStyle = '#4b5066'; g.strokeRect(22, 22, S - 44, S - 44);
    g.lineWidth = 3; g.strokeStyle = 'rgba(60,64,90,0.55)';
    g.beginPath(); g.moveTo(44, S / 2); g.quadraticCurveTo(S / 2, 44, S - 44, S / 2); g.quadraticCurveTo(S / 2, S - 44, 44, S / 2); g.stroke();
    g.beginPath(); g.moveTo(74, S / 2); g.lineTo(S / 2, 84); g.lineTo(S - 74, S / 2); g.lineTo(S / 2, S - 84); g.closePath(); g.stroke();
    for (const x of [34, S - 34]) for (const y of [34, S - 34]) { g.fillStyle = '#5a5f76'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); g.fillStyle = '#f4f6ff'; g.beginPath(); g.arc(x - 2, y - 3, 4, 0, 7); g.fill(); }
    for (let i = 0; i < 26; i++) { g.strokeStyle = `rgba(255,255,255,${0.1 + r() * 0.3})`; g.lineWidth = 0.8 + r(); const x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 60, y + (r() - 0.5) * 60); g.stroke(); }
    // the relief under it: a raised rim, a sunken field, the engraving cut in
    h.fillStyle = grey(0.55); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 120; i++) { const x = r() * S, y = r() * S, q = 8 + r() * 14, gr2 = h.createRadialGradient(x, y, 0, x, y, q); gr2.addColorStop(0, 'rgba(0,0,0,0.1)'); gr2.addColorStop(1, 'rgba(0,0,0,0)'); h.fillStyle = gr2; h.fillRect(x - q, y - q, q * 2, q * 2); }
    for (let k = 0; k < 5; k++) { h.lineWidth = 22 - k * 3; h.strokeStyle = grey(0.66 + k * 0.08); h.strokeRect(11, 11, S - 22, S - 22); }
    h.lineWidth = 4; h.strokeStyle = grey(0.15);
    h.beginPath(); h.moveTo(44, S / 2); h.quadraticCurveTo(S / 2, 44, S - 44, S / 2); h.quadraticCurveTo(S / 2, S - 44, 44, S / 2); h.stroke();
    h.beginPath(); h.moveTo(74, S / 2); h.lineTo(S / 2, 84); h.lineTo(S - 74, S / 2); h.lineTo(S / 2, S - 84); h.closePath(); h.stroke();
    for (const x of [34, S - 34]) for (const y of [34, S - 34]) stud(g, h, x, y, 9, '#8a90a8');
  },
  [TILE.steel]: (g, r, h) => {
    // beaten by hand: shallow dents all over, long scratches, grime in the low places
    g.fillStyle = '#c3c8d4'; g.fillRect(0, 0, S, S);
    h.fillStyle = grey(0.62); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 260; i++) {
      const q = 9 + r() * 17, k = 0.1 + r() * 0.16, up = r() < 0.4;
      wrap(r() * S - q, r() * S - q, q * 2, q * 2, (x, y) => {
        const p = h.createRadialGradient(x + q, y + q, 0, x + q, y + q, q), c = up ? 255 : 0;
        p.addColorStop(0, `rgba(${c},${c},${c},${k})`); p.addColorStop(1, `rgba(${c},${c},${c},0)`);
        h.fillStyle = p; h.fillRect(x, y, q * 2, q * 2);
        const d = g.createRadialGradient(x + q, y + q, 0, x + q, y + q, q), e = up ? '255,255,255' : '40,44,66';
        d.addColorStop(0, `rgba(${e},${k * 0.55})`); d.addColorStop(1, `rgba(${e},0)`);
        g.fillStyle = d; g.fillRect(x, y, q * 2, q * 2);
      });
    }
    for (let i = 0; i < 90; i++) {
      const l = 12 + r() * 60, a = r() * 3.14, dx = Math.cos(a) * l, dy = Math.sin(a) * l, w = 0.6 + r() * 1.2, lit = r() < 0.6;
      wrap(r() * S - l, r() * S - l, l * 2, l * 2, (x, y) => {
        g.strokeStyle = lit ? `rgba(255,255,255,${0.16 + r() * 0.3})` : `rgba(40,40,60,${0.15 + r() * 0.25})`; g.lineWidth = w; g.beginPath(); g.moveTo(x + l, y + l); g.lineTo(x + l + dx, y + l + dy); g.stroke();
        h.strokeStyle = 'rgba(90,90,90,0.5)'; h.lineWidth = w; h.beginPath(); h.moveTo(x + l, y + l); h.lineTo(x + l + dx, y + l + dy); h.stroke();
      });
    }
    speckle(g, r, 1500, 0.08, 0.14, 2);
  },
  [TILE.scales]: (g, r, h) => {
    g.fillStyle = '#5d6570'; g.fillRect(0, 0, S, S); h.fillStyle = '#000'; h.fillRect(0, 0, S, S);
    const n = 6, w = S / n, h2 = S / 8;
    for (let row = 0; row < 9; row++) for (let i = -1; i <= n; i++) {
      const x = i * w + (row % 2 ? w / 2 : 0), y = row * h2 - h2 * 0.4, k = 0.86 + 0.14 * Math.sin(((i + n) % n) * 12.9 + (row % 8) * 78.2);
      const grad = g.createLinearGradient(0, y, 0, y + h2 * 1.6);
      grad.addColorStop(0, `rgb(${110 * k},${116 * k},${128 * k})`); grad.addColorStop(0.75, `rgb(${222 * k},${230 * k},${238 * k})`); grad.addColorStop(1, `rgb(${255 * k},${255 * k},${255 * k})`);
      g.fillStyle = grad; g.strokeStyle = 'rgba(24,28,40,0.75)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + h2 * 0.8); g.quadraticCurveTo(x + w / 2, y + h2 * 2.1, x + w, y + h2 * 0.8); g.lineTo(x + w, y); g.closePath(); g.fill(); g.stroke();
      const lift = h.createLinearGradient(0, y, 0, y + h2 * 1.6); lift.addColorStop(0, grey(0.1)); lift.addColorStop(1, grey(0.98));
      h.fillStyle = lift; h.beginPath(); h.moveTo(x + 1, y); h.lineTo(x + 1, y + h2 * 0.8); h.quadraticCurveTo(x + w / 2, y + h2 * 2.1, x + w - 1, y + h2 * 0.8); h.lineTo(x + w - 1, y); h.closePath(); h.fill();
      h.strokeStyle = 'rgba(255,255,255,0.3)'; h.lineWidth = 3; h.beginPath(); h.moveTo(x + w / 2, y + h2 * 0.5); h.lineTo(x + w / 2, y + h2 * 1.3); h.stroke();
    }
    speckle(g, r, 600, 0.06, 0.06);
  },
  [TILE.hide]: (g, r) => {
    const grad = g.createLinearGradient(0, 0, 0, S);
    grad.addColorStop(0, '#e6e0ea'); grad.addColorStop(1, '#a79fb4');
    g.fillStyle = grad; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 16; i++) {
      g.strokeStyle = `rgba(60,40,80,${0.2 + r() * 0.3})`; g.lineWidth = 1 + r() * 3;
      let x = r() * S, y = 0; g.beginPath(); g.moveTo(x, y);
      while (y < S) { x += (r() - 0.5) * 34; y += 18 + r() * 20; g.lineTo(x, y); if (r() < 0.3) { g.lineTo(x + (r() - 0.5) * 60, y + 20); g.moveTo(x, y); } }
      g.stroke();
    }
    speckle(g, r, 900, 0.07, 0.09);
  },
  [TILE.bone]: (g, r) => {
    g.fillStyle = '#efe5cd'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 26; i++) { const y = r() * S; g.fillStyle = `rgba(120,90,50,${0.06 + r() * 0.16})`; g.fillRect(0, y, S, 2 + r() * 7); }
    grain(g, r, false, 60, 0.2);
    speckle(g, r, 900, 0.1, 0.12, 4);
  },
  // --- the wild. These are neutral: whatever wears them brings its own colour.
  [TILE.leaves]: (g, r, h) => {
    g.fillStyle = '#3c3c3c'; g.fillRect(0, 0, S, S); h.fillStyle = '#000'; h.fillRect(0, 0, S, S);
    for (let i = 0; i < 620; i++) {
      const k = i / 620, w = 13 + r() * 10, q = w * (0.42 + r() * 0.16), a = r() * 6.28, l = 34 + k * 40 + r() * 16, up = 0.2 + k * 0.7;
      wrap(r() * S - w, r() * S - w, w * 2, w * 2, (x, y) => {
        for (const c of [g, h]) { c.save(); c.translate(x + w, y + w); c.rotate(a); c.beginPath(); c.moveTo(-w, 0); c.quadraticCurveTo(-w * 0.1, -q * 1.5, w, 0); c.quadraticCurveTo(-w * 0.1, q * 1.5, -w, 0); c.closePath(); }
        g.fillStyle = hsl(70, 4, l); g.fill(); g.strokeStyle = `rgba(0,0,0,0.25)`; g.lineWidth = 0.8; g.stroke(); g.strokeStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(-w, 0); g.lineTo(w, 0); g.stroke();
        const gr = h.createLinearGradient(0, -q, 0, q); gr.addColorStop(0, grey(up - 0.12)); gr.addColorStop(0.5, grey(up + 0.1)); gr.addColorStop(1, grey(up - 0.2)); h.fillStyle = gr; h.fill();
        g.restore(); h.restore();
      });
    }
  },
  [TILE.needles]: (g, r, h) => {
    g.fillStyle = '#6a6a6a'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.1); h.fillRect(0, 0, S, S);
    // twigs hanging down, each with a comb of needles either side
    for (let i = 0; i < 150; i++) {
      const k = i / 150, a = 1.57 + (r() - 0.5) * 1.3, len = 34 + r() * 26, l = 40 + k * 32 + r() * 12, up = 0.25 + k * 0.6;
      wrap(r() * S - len, r() * S - len, len * 2, len * 2, (x, y) => {
        for (const [c, col] of [[g, hsl(80, 4, l)], [h, grey(up)]] as const) {
          c.save(); c.translate(x + len, y + len); c.rotate(a); c.strokeStyle = col; c.lineWidth = 1.7; c.beginPath();
          for (let q = 0; q < len; q += 2.6) { const n = 9 * Math.sin(Math.min(1, (q + 6) / len) * 2.6) + 2; c.moveTo(q, 0); c.lineTo(q + n * 0.8, n); c.moveTo(q, 0); c.lineTo(q + n * 0.8, -n); }
          c.stroke(); c.strokeStyle = c === g ? hsl(40, 6, l * 0.6) : grey(up + 0.1); c.lineWidth = 1.4; c.beginPath(); c.moveTo(0, 0); c.lineTo(len, 0); c.stroke(); c.restore();
        }
      });
    }
  },
  [TILE.bark]: (g, r, h) => {
    g.fillStyle = '#8c8c8c'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.15); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 90; i++) {
      const w = 9 + r() * 13, t = 40 + r() * 80, l = 48 + r() * 34, up = 0.5 + r() * 0.45;
      wrap(r() * S, r() * S, w, t, (x, y) => {
        for (const c of [g, h]) { c.beginPath(); c.moveTo(x + w / 2, y); c.quadraticCurveTo(x + w * 1.1, y + t * 0.3, x + w * 0.8, y + t * 0.7); c.lineTo(x + w / 2, y + t); c.quadraticCurveTo(x - w * 0.1, y + t * 0.6, x + w * 0.2, y + t * 0.3); c.closePath(); }
        g.fillStyle = hsl(30, 5, l, 0.8); g.fill(); g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 1.4; g.stroke();
        const gr = h.createLinearGradient(x, 0, x + w, 0); gr.addColorStop(0, grey(up - 0.3)); gr.addColorStop(0.5, grey(up)); gr.addColorStop(1, grey(up - 0.35)); h.fillStyle = gr; h.fill();
      });
    }
    wear(g, h, r, 60, 8, 0.15);
  },
  [TILE.crag]: (g, r, h) => {
    g.fillStyle = '#b0aeaa'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.5); h.fillRect(0, 0, S, S);
    facets(g, h, r, 70, 34, 3, 50, 84); cracks(g, h, r, 9, 0.8); wear(g, h, r, 220, 8, 0.2); speckle(g, r, 1400, 0.1, 0.14, 2);
  },
  [TILE.soil]: (g, r, h) => {
    g.fillStyle = '#b4b2ae'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.4); h.fillRect(0, 0, S, S);
    // trodden earth: wide shallow hollows, then crumbs of it
    wear(g, h, r, 120, 34, 0.1); wear(g, h, r, 700, 5, 0.12);
    // grit and small broken stones, most of them half sunk; nothing larger than a walnut but for a few
    const stone = (w: number) => {
      const q = w * (0.6 + r() * 0.4), l = 50 + r() * 34, a = r() * 6.28, n = 5 + ((r() * 3) | 0), up = 0.46 + r() * 0.22, at = Array.from({ length: n }, (_, k) => [a + ((k + r() * 0.6) / n) * 6.28, 0.8 + r() * 0.25]);
      wrap(r() * S, r() * S, w, q, (x, y) => {
        const cx = x + w / 2, cy = y + q / 2, path = (c: CanvasRenderingContext2D, k: number, dy: number) => { c.beginPath(); for (const [t, d] of at) c.lineTo(cx + Math.cos(t) * w * 0.5 * d * k, cy + dy + Math.sin(t) * q * 0.5 * d * k); c.closePath(); c.fill(); };
        g.fillStyle = 'rgba(0,0,0,0.26)'; path(g, 1.15, 0.6); g.fillStyle = hsl(34, 6, l); path(g, 1, 0); g.fillStyle = hsl(36, 5, l + 7, 0.6); path(g, 0.62, -w * 0.06);
        h.fillStyle = grey(up); path(h, 1, 0); h.fillStyle = grey(up + 0.07); path(h, 0.6, 0);
      });
    };
    for (let i = 0; i < 1500; i++) stone(1.2 + r() * 1.8);
    for (let i = 0; i < 170; i++) stone(3 + r() * 2.6);
    for (let i = 0; i < 16; i++) stone(6 + r() * 3.5);
    cracks(g, h, r, 4, 0.25); speckle(g, r, 2600, 0.1, 0.16, 1.4);
  },
  [TILE.snow]: (g, r, h) => {
    g.fillStyle = '#f0f0f0'; g.fillRect(0, 0, S, S); h.fillStyle = grey(0.5); h.fillRect(0, 0, S, S);
    // ripples left by the wind, and the crust between them
    for (let i = 0; i < 60; i++) { const y = r() * S, x = r() * S, w = 40 + r() * 90, a = 0.05 + r() * 0.14; for (const [c, k] of [[g, 0.4], [h, 1.4]] as const) { c.strokeStyle = r() < 0.5 ? `rgba(255,255,255,${a * k})` : `rgba(90,110,150,${a * k})`; c.lineWidth = 3 + r() * 9; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + w / 2, y + (r() - 0.5) * 30, x + w, y + (r() - 0.5) * 12); c.stroke(); } }
    wear(g, h, r, 120, 6, 0.06);
  },
};

/** A square of soft noise that repeats, to roughen what was drawn with straight lines. */
function grainCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d')!, img = g.createImageData(S, S), r = rng(77), sum = new Float32Array(S * S);
  for (const [n, k] of [[8, 0.3], [16, 0.25], [32, 0.2], [64, 0.16], [128, 0.14]] as const) {
    const grid = Float32Array.from({ length: n * n }, r), step = S / n;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const gx = x / step, gy = y / step, ix = Math.floor(gx), iy = Math.floor(gy);
      let fx = gx - ix, fy = gy - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const x1 = (ix + 1) % n, y1 = (iy + 1) % n, p = grid[iy * n + ix], q = grid[iy * n + x1], u = grid[y1 * n + ix], v = grid[y1 * n + x1];
      sum[y * S + x] += k * (p + (q - p) * fx + (u - p) * fy + (p - q - u + v) * fx * fy);
    }
  }
  for (let i = 0; i < S * S; i++) { const v = Math.max(0, Math.min(255, 128 + (sum[i] / 1.05 - 0.5) * 560)); img.data.set([v, v, v, 255], i * 4); }
  g.putImageData(img, 0, 0);
  return c;
}

/** The tiles, and the relief carved into each: slope in red and green, height in blue, shine in alpha. */
export const skins = {
  /** How wet everything is, 0 to 1. */
  uWet: { value: 0 },
  /** 1: everything. 0: no depth up close and no shine, for a device that is falling behind. */
  uFine: { value: 1 },
  /** How dark it is, 0 to 1: the lights are on in the city. */
  uDark: { value: 0 },
  /** Seconds, for whatever glows and flickers by itself. */
  uBeat: { value: 0 }, uAtlas: { value: null as THREE.DataArrayTexture | null }, uRelief: { value: null as THREE.DataArrayTexture | null } };

export function buildAtlas(): THREE.DataArrayTexture {
  const data = new Uint8Array(PX * PX * 4 * LAYERS), carve = new Uint8Array(S * S * 4 * LAYERS);
  const canvas = (n: number) => { const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d', { willReadFrequently: true })!; return { c, g }; };
  const paint = canvas(PX), high = canvas(PX), small = canvas(S), soft = canvas(S / 8), wide = canvas(PX), noise = grainCanvas();
  const g = paint.g, h = high.g, H = new Float32Array(S * S);
  const texel = TILE_M / S;
  for (let layer = 0; layer < LAYERS; layer++) {
    const [deep, gloss, rough] = CUT[layer] ?? [0.02, 0.1, 0.3];
    for (const c of [g, h]) { c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.fillStyle = '#888'; c.fillRect(0, 0, PX, PX); c.save(); c.scale(PX / S, PX / S); }
    PAINT[layer]?.(g, rng(layer * 7919 + 13), h);
    g.restore(); h.restore();
    if (!CARVED.has(layer)) { h.filter = 'grayscale(1)'; h.drawImage(paint.c, 0, 0); h.filter = 'none'; }
    if (rough > 0) {
      // the grain is laid twice, large and small
      h.globalCompositeOperation = 'overlay'; h.globalAlpha = rough * 0.8; h.drawImage(noise, 0, 0, PX, PX); h.globalAlpha = rough * 0.6;
      for (const x of [0, 1]) for (const y of [0, 1]) h.drawImage(noise, (x * PX) / 2, (y * PX) / 2, PX / 2, PX / 2);
      h.globalCompositeOperation = 'source-over'; h.globalAlpha = 1;
      g.globalCompositeOperation = 'overlay'; g.globalAlpha = rough * 0.3; g.drawImage(noise, 0, 0, PX, PX); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    }
    small.g.drawImage(high.c, 0, 0, S, S);
    soft.g.drawImage(small.c, 0, 0, S / 8, S / 8);
    wide.g.imageSmoothingEnabled = true; wide.g.drawImage(soft.c, 0, 0, PX, PX);
    // hollows hold dirt and shade, whatever stands proud is worn pale
    const img = g.getImageData(0, 0, PX, PX).data, hi = h.getImageData(0, 0, PX, PX).data, lo = wide.g.getImageData(0, 0, PX, PX).data, cav = Math.min(1, deep / 0.03) * 0.75;
    // canvas rows run top-down; texture rows run bottom-up
    for (let y = 0; y < PX; y++) {
      let o = layer * PX * PX * 4 + (PX - 1 - y) * PX * 4, i = y * PX * 4;
      for (let x = 0; x < PX; x++, o += 4, i += 4) {
        const k = 1 + Math.max(-0.5, Math.min(0.22, ((hi[i] - lo[i]) / 255) * cav));
        data[o] = Math.min(255, img[i] * k); data[o + 1] = Math.min(255, img[i + 1] * k); data[o + 2] = Math.min(255, img[i + 2] * k); data[o + 3] = 255;
      }
    }
    const hs = small.g.getImageData(0, 0, S, S).data;
    for (let i = 0; i < S * S; i++) H[i] = hs[i * 4] / 255;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const o = (layer * S * S + (S - 1 - y) * S + x) * 4, v = H[y * S + x];
      const dx = (H[y * S + ((x + 1) % S)] - H[y * S + ((x + S - 1) % S)]) * deep / (2 * texel), dy = (H[((y + S - 1) % S) * S + x] - H[((y + 1) % S) * S + x]) * deep / (2 * texel);
      carve[o] = 128 + Math.max(-127, Math.min(127, dx * 63)); carve[o + 1] = 128 + Math.max(-127, Math.min(127, dy * 63));
      carve[o + 2] = 255 * (1 - (1 - v) * (deep / DEEP)); carve[o + 3] = Math.min(255, 255 * gloss * (0.55 + 0.6 * v));
    }
  }
  const make = (bytes: Uint8Array, n: number, color: boolean) => {
    const tex = new THREE.DataArrayTexture(bytes, n, n, LAYERS);
    tex.format = THREE.RGBAFormat;
    tex.type = THREE.UnsignedByteType;
    if (color) tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };
  skins.uRelief.value = make(carve, S, false);
  return (skins.uAtlas.value = make(data, PX, true));
}

/**
 * What a pane of glass sees: `at` is where it is, `R` the way it looks. The
 * buildings over the road are guessed at, thirteen metres to a block, with rows
 * of windows, and the sky pales toward the roofs.
 */
export const MIRROR = /* glsl */ `
vec3 across(vec3 at, vec3 R, vec3 sky, vec3 low) {
  float t = 21.0 / max(max(abs(R.x), abs(R.z)), 0.12);
  vec3 p = at + R * t;
  float side = abs(R.x) > abs(R.z) ? p.z : p.x, lot = floor(side / 13.0), h = fract(sin(lot * 91.7 + floor(at.x / 40.0) * 7.0 + floor(at.z / 40.0) * 3.0) * 437.6);
  vec3 air = mix(sky * 0.8 + 0.22, sky * vec3(0.42, 0.56, 0.8), smoothstep(0.0, 0.75, R.y));
  vec2 g = fract(vec2(side / 2.1, p.y / 3.6)), w = max(fwidth(vec2(side / 2.1, p.y / 3.6)), vec2(0.001));
  float win = mix(smoothstep(0.2, 0.2 + w.x + 0.02, g.x) * smoothstep(0.92, 0.9 - w.x, g.x) * smoothstep(0.25, 0.25 + w.y + 0.02, g.y), 0.5, clamp(max(w.x, w.y) * 1.4, 0.0, 1.0));
  vec3 wall = mix(vec3(0.34, 0.3, 0.26), vec3(0.2, 0.25, 0.3), h) * (sky * 0.45 + low * 0.35) * mix(1.25, 0.45, win);
  float top = 24.0 + 66.0 * h;
  return mix(wall, air, smoothstep(top - 0.6, top + 0.6, p.y));
}`;

/** What anything that shines adds to its light: the sun, the sky and the spells, mirrored as sharply as `gloss` says. */
export const SHINE = /* glsl */ `#include <lights_fragment_end>
  if (uFine > 0.5) {
    vec3 shR = reflect(-geometryViewDir, normal);
    float shG = gloss * gloss, shF = 0.25 + 0.75 * pow(1.0 - max(dot(normal, geometryViewDir), 0.0), 4.0);
    vec3 shTint = mix(vec3(1.0), diffuseColor.rgb * 2.2, smoothstep(0.7, 0.8, gloss));
    #if NUM_DIR_LIGHTS > 0
      float shH = max(dot(normal, normalize(directionalLights[0].direction + geometryViewDir)), 0.0);
      totalEmissiveRadiance += directLight.color * shTint * pow(shH, exp2(3.0 + 5.5 * gloss)) * (0.02 + shG * 0.85);
    #endif
    #if NUM_HEMI_LIGHTS > 0
      float shUp = (shR * mat3(viewMatrix)).y;
      // the rougher it is, the less there is of a line between the ground and the sky it mirrors
      totalEmissiveRadiance += mix(hemisphereLights[0].groundColor * 0.25, hemisphereLights[0].skyColor * 0.55, smoothstep(mix(-1.2, -0.25, min(1.0, gloss * 1.6)), mix(1.2, 0.35, min(1.0, gloss * 1.6)), shUp)) * shTint * shF * shG;
    #endif
    totalEmissiveRadiance += spellShine * shTint * (0.05 + shG);
  }`;

/**
 * What sculpted pieces (shapes.ts) are drawn with. They have no flat faces to lay
 * a tile on, so it is projected from the two sides that fit best. The hollows are
 * darker, the edges are worn bright, and there can be fire in the seams.
 *
 * `worn` is the version for gauntlets: bent by the bones of a hand, with one colour
 * of fire for the whole pair, and plates that fold away into the glove.
 */
export function sculptMaterial(atlas: THREE.DataArrayTexture, worn?: { uAccent: { value: THREE.Color }; uTint: { value: THREE.Color }; uTrim: { value: THREE.Color }; uPower: { value: number }; uOpen: { value: number } }): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  mat.customProgramCacheKey = () => (worn ? 'sculpt-worn' : 'sculpt');
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uAtlas: { value: atlas }, uRelief: skins.uRelief, uWet: skins.uWet, uFine: skins.uFine, uBeat: skins.uBeat }, worn);
    shader.vertexShader = `
      ${worn ? 'uniform vec3 uAccent; uniform float uPower; uniform float uOpen; attribute vec4 aFold; // where a plate folds to, and when (never, if less than 0)' : ''}
      attribute vec3 aTile;   // x: layer, y: where on the tile it starts, z: glow amount
      attribute vec3 aUvOff;  // x: the same for the other way, y: colour of the fire in the seams, z: how hot
      attribute vec3 aWear;
      varying vec3 vBody; varying vec3 vOut; varying vec3 vWear; varying float vWy;
      flat varying vec2 vSkin; flat varying vec4 vEmber; flat varying vec3 vAx; flat varying vec3 vAy; flat varying vec3 vAz;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 isz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vWy = (instanceMatrix * vec4(position, 1.0)).y;
      vBody = position * isz * (floor(aTile.x / 64.0) / ${(8 * TILE_M).toFixed(2)}) + vec3(aTile.y, aUvOff.x, aTile.y + aUvOff.x);
      vOut = normal / isz;
      vWear = aWear;
      vSkin = vec2(mod(aTile.x, 64.0), aTile.z);
      float em = aUvOff.y;
      vEmber = vec4(floor(em / 65536.0), floor(mod(em, 65536.0) / 256.0), mod(em, 256.0), aUvOff.z * 255.0) / 255.0;
      vAx = normalMatrix * (instanceMatrix[0].xyz / isz.x); vAy = normalMatrix * (instanceMatrix[1].xyz / isz.y); vAz = normalMatrix * (instanceMatrix[2].xyz / isz.z);`);
    if (worn) {
      shader.vertexShader = shader.vertexShader
        .replace('vec3 isz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));', 'vec3 isz = vec3(1.0); mat4 limb = boneMatX * skinWeight.x + boneMatY * skinWeight.y + boneMatZ * skinWeight.z + boneMatW * skinWeight.w;')
        .replace('vWy = (instanceMatrix * vec4(position, 1.0)).y;', 'vWy = 1.0; if (aFold.w >= 0.0) { float o = clamp(uOpen * 2.2 - aFold.w * 1.2, 0.0, 1.0); o = o * o * (3.0 - 2.0 * o); transformed = aFold.xyz + (position - aFold.xyz) * o; }')
        .replace(/vEmber = [^;]*;/, 'vEmber = vec4(uAccent, aUvOff.z * uPower);')
        .replace(/vAx = normalMatrix.*$/m, 'vAx = normalize(normalMatrix * limb[0].xyz); vAy = normalize(normalMatrix * limb[1].xyz); vAz = normalize(normalMatrix * limb[2].xyz);');
    }
    shader.fragmentShader = `
      #define GLOSSY
      precision highp sampler2DArray;
      uniform sampler2DArray uAtlas; uniform sampler2DArray uRelief; uniform float uWet; uniform float uFine; uniform float uBeat;
      varying vec3 vBody; varying vec3 vOut; varying vec3 vWear; varying float vWy;
      flat varying vec2 vSkin; flat varying vec4 vEmber; flat varying vec3 vAx; flat varying vec3 vAy; flat varying vec3 vAz;
      float gloss = 0.0;
    ` + shader.fragmentShader
      .replace('#include <map_fragment>', `
      vec3 side = abs(normalize(vOut)); side *= side; side *= side;
      float least = min(side.x, min(side.y, side.z));
      vec3 best = max(side - least - 0.02, 0.0);
      if (best.x + best.y + best.z > 0.01) side = best; // (where all three fit equally well, all three are used)
      side /= side.x + side.y + side.z;
      vec3 pdx = dFdx(vBody), pdy = dFdy(vBody), bump = vec3(0.0);
      vec4 texel = vec4(0.0), cut = vec4(0.0);
      if (side.x > 0.0) { vec4 c = textureGrad(uRelief, vec3(vBody.zy, vSkin.x), pdx.zy, pdy.zy); cut += c * side.x; bump.zy -= (c.rg - 0.502) * side.x; texel += textureGrad(uAtlas, vec3(vBody.zy, vSkin.x), pdx.zy, pdy.zy) * side.x; }
      if (side.y > 0.0) { vec4 c = textureGrad(uRelief, vec3(vBody.xz, vSkin.x), pdx.xz, pdy.xz); cut += c * side.y; bump.xz -= (c.rg - 0.502) * side.y; texel += textureGrad(uAtlas, vec3(vBody.xz, vSkin.x), pdx.xz, pdy.xz) * side.y; }
      if (side.z > 0.0) { vec4 c = textureGrad(uRelief, vec3(vBody.xy, vSkin.x), pdx.xy, pdy.xy); cut += c * side.z; bump.xy -= (c.rg - 0.502) * side.z; texel += textureGrad(uAtlas, vec3(vBody.xy, vSkin.x), pdx.xy, pdy.xy) * side.z; }
      diffuseColor *= texel;
      float hollow = vWear.x * vWear.x * (3.0 - 2.0 * vWear.x), worn = vWear.y * smoothstep(0.25, 0.7, cut.b + vWear.y * 0.3);
      gloss = mix(cut.a, 0.62, uWet * (0.35 + 0.65 * cut.b)) * (0.35 + 0.65 * hollow);
      diffuseColor.rgb *= (1.0 - 0.3 * uWet * (1.0 - cut.a)) * mix(0.3, 1.0, hollow) * (1.0 + 0.55 * worn);
      diffuseColor.rgb *= mix(0.8, 1.0, smoothstep(-0.2, 0.9, vWy));`)
      .replace('#include <normal_fragment_maps>', `
      normal = normalize(normal + (vAx * bump.x + vAy * bump.y + vAz * bump.z) * 3.4);`)
      .replace('#include <emissivemap_fragment>', `float facing = max(dot(normal, normalize(vViewPosition)), 0.0);
      totalEmissiveRadiance += max(vSkin.y, 0.0) * diffuseColor.rgb * smoothstep(0.35, 0.8, texel.r) * (0.25 + 0.95 * facing * facing);
      if (vSkin.y > 0.0) diffuseColor.rgb *= 0.35;
      float heat = vWear.z * vWear.z * vEmber.a * (0.8 + 0.2 * sin(uBeat * 2.3 + vBody.y * 9.0 + vBody.x * 5.0));
      totalEmissiveRadiance += vEmber.rgb * heat * 1.5 + vec3(1.0, 0.85, 0.6) * vEmber.rgb * smoothstep(0.75, 1.3, heat) * 0.9;`)
      .replace('#include <lights_fragment_end>', SHINE + `
      #if NUM_HEMI_LIGHTS > 0
        // the sky picks out the outline, so they stand clear of whatever is behind them
        float outline = 1.0 - max(dot(normal, geometryViewDir), 0.0);
        reflectedLight.indirectDiffuse += hemisphereLights[0].skyColor * (diffuseColor.rgb * 0.7 + 0.03) * outline * outline * outline * hollow * 0.55;
      #endif`);
    if (worn) {
      // which part is trim was sculpted in, where other pieces keep the fire in their seams. What burns is the gem
      shader.fragmentShader = 'uniform vec3 uTint; uniform vec3 uTrim; uniform vec3 uAccent;\n' + shader.fragmentShader
        .replace('diffuseColor *= texel;', `float gem = step(0.001, vEmber.a), hide = gem > 0.5 || vSkin.y < -0.5 ? 0.0 : 1.0;
      // the leather is worked smooth
      texel.rgb = mix(texel.rgb, vec3(0.6), 0.6 * hide); bump *= 1.0 - 0.72 * hide; cut.a = mix(cut.a, 0.5, 0.7 * hide);
      diffuseColor *= texel;
      if (vSkin.y < -0.5) diffuseColor.rgb *= mix(uTint, uTrim, smoothstep(0.35, 0.65, vWear.z));
      if (gem > 0.5) diffuseColor.rgb = uAccent * uAccent * (0.2 + 0.6 * texel.r);`)
        .replace('gloss = mix(', 'gloss = gem > 0.5 ? 0.95 : mix(')
        .replace('float heat = ', 'float heat = gem * (0.35 + 0.65 * facing * facing) * ');
    }
  };
  return airy(mat);
}

/**
 * The shared material for every box in the world. Each instance picks its tile,
 * and the texture is laid out in real-world metres so neighbouring wall panels
 * (and the fragments they break into) line up seamlessly. The surface is
 * carved: seen from close by, the joints between stones really do lie deeper.
 */
export function pieceMaterial(atlas: THREE.DataArrayTexture, solid = false): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  // `solid` is the version that draws "window" pieces as ordinary textured boxes (mixed reality paints with it)
  mat.customProgramCacheKey = () => (solid ? 'piece-solid' : 'piece');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAtlas = { value: atlas };
    shader.uniforms.uRelief = skins.uRelief; shader.uniforms.uWet = skins.uWet; shader.uniforms.uFine = skins.uFine; shader.uniforms.uDark = skins.uDark;
    shader.vertexShader = `
      attribute vec3 aTile;   // x: layer, y: 1 = stretch to fit the face, z: glow amount
      attribute vec3 aUvOff;
      varying vec3 vTileUv;
      varying vec3 vGlow;     // glow, whether the tile is stretched, and a number of its own
      varying vec4 vFace;     // where on the face this is, and how far the face reaches (metres)
      varying vec3 vAlong;    // the two directions the tile runs in, seen from the eye
      varying vec3 vUp;
      varying vec3 vAt;       // where in the world
    ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 isz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vAt = (instanceMatrix * vec4(position, 1.0)).xyz;
      bool fit = aTile.y > 0.5;
      vec3 lp = fit ? position + 0.5 : position * isz / ${TILE_M.toFixed(2)} + aUvOff;
      vec3 an = abs(normal), box = position * isz;
      vec2 tuv; vec3 along, upward;
      if (an.x > 0.5) { tuv = lp.zy; vFace = vec4(box.zy, isz.zy * 0.5); along = instanceMatrix[2].xyz / isz.z; upward = instanceMatrix[1].xyz / isz.y; }
      else if (an.y > 0.5) { tuv = lp.xz; vFace = vec4(box.xz, isz.xz * 0.5); along = instanceMatrix[0].xyz / isz.x; upward = instanceMatrix[2].xyz / isz.z; }
      else { tuv = lp.xy; vFace = vec4(box.xy, isz.xy * 0.5); along = instanceMatrix[0].xyz / isz.x; upward = instanceMatrix[1].xyz / isz.y; }
      // lettering reads from left to right on whichever side it is painted
      if (fit && normal.x - normal.z > 0.5) { tuv.x = 1.0 - tuv.x; vFace.x = -vFace.x; along = -along; }
      // the grain of a post or a beam runs the long way
      if (aTile.x == 5.0 && vFace.w > vFace.z) { tuv = tuv.yx; vFace = vFace.yxwz; vec3 t = along; along = upward; upward = t; }
      vAlong = normalMatrix * along; vUp = normalMatrix * upward;
      vTileUv = vec3(tuv, aTile.x);
      vGlow = vec3(aTile.z, aTile.y, fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9898, 78.233, 37.719))) * 437.5));`);
    shader.fragmentShader = `
      #define GLOSSY
      precision highp sampler2DArray;
      uniform sampler2DArray uAtlas;
      uniform sampler2DArray uRelief; uniform float uWet; uniform float uFine;
      varying vec3 vTileUv;
      varying vec3 vGlow;
      varying vec4 vFace;
      varying vec3 vAlong;
      varying vec3 vUp;
      varying vec3 vAt;
      uniform float uDark;
      float gloss = 0.0;
      ${MIRROR}
    ` + shader.fragmentShader
      .replace('#include <map_fragment>', `
      #define vWy vAt.y
      vec3 faceN = normalize(vNormal), eyeD = normalize(vViewPosition);
      // look past the surface to where the line of sight meets the carving
      vec2 perM = vGlow.y > 0.5 ? 0.5 / vFace.zw : vec2(${(1 / TILE_M).toFixed(4)});
      vec2 slant = vec2(dot(eyeD, vAlong), dot(eyeD, vUp)) / max(dot(eyeD, faceN), 0.35);
      float close = (1.0 - smoothstep(4.0, 9.0, length(vViewPosition))) * ${DEEP.toFixed(3)};
      vec3 tuv = vTileUv;
      if (uFine > 0.5) tuv.xy -= slant * perM * close * (1.0 - textureLod(uRelief, tuv, 0.0).b);
      if (vGlow.y > 0.5) tuv.xy = clamp(tuv.xy, 0.003, 0.997);
      vec4 texel = texture(uAtlas, tuv), cut = texture(uRelief, tuv);
      diffuseColor *= texel;
      gloss = mix(cut.a, 0.62, uWet * (0.35 + 0.65 * cut.b));
      diffuseColor.rgb *= 1.0 - 0.3 * uWet * (1.0 - cut.a);
      // the years: every wall is lighter here and darker there, rain has run down it, and its foot is damp and green
      if (vGlow.y < 0.5 && vGlow.x == 0.0) {
        vec3 wallN = faceN * mat3(viewMatrix);
        float flatTop = smoothstep(0.35, 0.7, wallN.y), foot = 1.0 - smoothstep(0.05, 1.3, vWy);
        vec2 old = sqrt(texture(uAtlas, vec3(vTileUv.xy * 0.23 + 0.17, ${TILE.age}.0)).rg);
        vec2 run = sqrt(texture(uAtlas, vec3(vTileUv.xy * vec2(0.61, 0.31), ${TILE.age}.0)).rg);
        float cloud = old.r * 0.65 + run.r * 0.35;
        diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))), diffuseColor.rgb, 0.66);
        diffuseColor.rgb *= 0.66 + 0.68 * cloud;
        diffuseColor.rgb *= 1.0 - (0.42 * run.g * (1.0 - flatTop)) * (0.4 + cloud);
        float moss = smoothstep(0.52, 0.72, cloud * 0.75 + foot * 0.3 + flatTop * 0.12) * max(foot * 0.8, flatTop * 0.5) * step(-0.5, wallN.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.095, 0.03) * (0.6 + texel.g), moss * 0.75);
        gloss *= 1.0 - 0.6 * moss;
      }
      // edges are worn round, with a dark joint where one block meets the next
      vec2 toEdge = vFace.zw - abs(vFace.xy);
      float round = min(0.035, 0.3 * min(vFace.z, vFace.w));
      vec2 bend = smoothstep(vec2(round), vec2(0.0), toEdge);
      float seam = smoothstep(0.0, round * 0.7, min(toEdge.x, toEdge.y));
      // a wall is built of large panels: where two of those meet hardly shows
      float panel = smoothstep(0.35, 0.6, min(vFace.z, vFace.w)); bend *= 1.0 - 0.8 * panel;
      diffuseColor.rgb *= mix(mix(0.62, 0.95, panel), 1.0, seam) * (1.0 + 0.16 * max(bend.x, bend.y) * seam);
      diffuseColor.rgb *= mix(0.8, 1.0, smoothstep(-0.2, 0.9, vWy));`)
      .replace('#include <normal_fragment_maps>', `
      normal = normalize(normal + vAlong * (bend.x * sign(vFace.x) * 0.9 - (cut.r - 0.502) * 4.0) + vUp * (bend.y * sign(vFace.y) * 0.9 - (cut.g - 0.502) * 4.0));`)
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += max(vGlow.x, 0.0) * diffuseColor.rgb * smoothstep(0.35, 0.8, texel.r) * 1.6 * (vTileUv.z > 35.5 ? 0.35 + 1.5 * uDark : 1.0);
      // after dark people are still at work, one window here and one there
      if (uDark > 0.01 && abs(vTileUv.z - 37.5) < 1.6 && abs(vTileUv.z - 37.0) > 0.5) {
        float die = fract((floor(vGlow.z * 997.0 + 0.5) / 997.0 + floor(vTileUv.x * (vTileUv.z < 37.0 ? 3.0 : 2.0)) * 0.37) * 7.31), pane = 1.0 - (vTileUv.z < 37.0 ? smoothstep(0.5, 0.7, cut.b) : smoothstep(0.38, 0.5, cut.b));
        // brick has joints as deep as a window: only what lies inside the frames is glass
        vec2 frame = abs(vec2(abs(fract(vTileUv.x) - 0.5) - (vTileUv.z < 38.5 ? 0.227 : 0.243), fract(vTileUv.y) - (vTileUv.z < 38.5 ? 0.55 : 0.527)));
        pane *= vTileUv.z < 37.0 ? step(0.25, vTileUv.y) : step(frame.x, vTileUv.z < 38.5 ? 0.14 : 0.17) * step(frame.y, vTileUv.z < 38.5 ? 0.29 : 0.275);
        totalEmissiveRadiance += mix(vec3(1.0, 0.7, 0.34), vec3(0.75, 0.86, 1.0), step(0.75, fract(die * 13.0))) * step(0.66, die) * pane * uDark * (0.3 + 0.35 * fract(die * 29.0)) * (0.55 + 1.6 * texel.g);
      }`)
      .replace('#include <lights_fragment_end>', SHINE + `
  // a wall of glass shows what stands across the street, and the sky over it
  if (vTileUv.z > 35.5 && vTileUv.z < 37.5 && uFine > 0.5) {
    float pane = 1.0 - smoothstep(0.5, 0.7, cut.b);
    vec3 N = normalize(faceN + (fract(sin(vec3(dot(floor(vAt / 3.7), vec3(12.9, 78.2, 37.7))) + vec3(0.0, 1.7, 3.1)) * 437.5) - 0.5) * 0.035);
    vec3 R = reflect(-eyeD, N) * mat3(viewMatrix);
    float F = 0.16 + 0.84 * pow(1.0 - max(dot(N, eyeD), 0.0), 3.0);
    #if NUM_HEMI_LIGHTS > 0
      totalEmissiveRadiance += across(vAt, R, hemisphereLights[0].skyColor, hemisphereLights[0].groundColor) * F * pane * mix(vec3(1.0), diffuseColor.rgb * 3.0, 0.35);
      reflectedLight.directDiffuse *= 1.0 - 0.6 * F * pane; reflectedLight.indirectDiffuse *= 1.0 - 0.6 * F * pane;
    #endif
  }`)
      // a negative glow marks a "window": nothing is drawn, so the camera feed of the real room shows there
      .replace('#include <dithering_fragment>', solid ? '#include <dithering_fragment>' : '#include <dithering_fragment>\n      if (vGlow.x < -0.5) gl_FragColor = vec4(0.0);');
  };
  return airy(mat);
}
