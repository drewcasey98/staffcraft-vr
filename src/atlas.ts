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
} as const;
const LAYERS = 26;
const S = 256;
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

const PAINT: Record<number, (g: G, r: () => number) => void> = {
  [TILE.stone]: (g, r) => { blocks(g, r, 4, 2, 38, 20, 62, 78, '#8a7a64'); speckle(g, r, 2600, 0.1, 0.12); },
  [TILE.flowers]: (g, r) => {
    g.fillStyle = '#2f7a2c'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 260; i++) { g.fillStyle = hsl(95 + r() * 40, 55, 22 + r() * 26); const w = 8 + r() * 16; wrap(r() * S, r() * S, w, w, (x, y) => { g.beginPath(); g.ellipse(x, y, w / 2, w / 4, r() * 3, 0, 7); g.fill(); }); }
    const cols = ['#ff5a4a', '#ffd23a', '#ffffff', '#ff8ac8', '#b08aff', '#ff9a3a'];
    for (let i = 0; i < 120; i++) {
      const c = cols[Math.floor(r() * cols.length)], w = 9 + r() * 9;
      wrap(r() * S, r() * S, w, w, (x, y) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, w / 2, 0, 7); g.fill(); g.fillStyle = 'rgba(255,230,120,0.9)'; g.beginPath(); g.arc(x, y, w / 6, 0, 7); g.fill(); });
    }
  },
  [TILE.cobble]: (g, r) => {
    g.fillStyle = '#3d3a34'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 70; i++) {
      const w = 22 + r() * 22, h = 18 + r() * 16, l = 40 + r() * 22, hue = 30 + r() * 20;
      wrap(r() * S, r() * S, w, h, (x, y) => {
        g.fillStyle = hsl(hue, 8, l);
        g.beginPath(); g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7); g.fill();
        g.fillStyle = hsl(hue, 8, l + 10, 0.5);
        g.beginPath(); g.ellipse(x + w / 2 - 2, y + h / 2 - 3, w / 3, h / 4, 0, 0, 7); g.fill();
      });
    }
    speckle(g, r, 1500, 0.08, 0.12);
  },
  [TILE.timber]: (g, r) => {
    g.fillStyle = '#eadfc6'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(150,120,70,${r() * 0.07})`; g.beginPath(); g.ellipse(r() * S, r() * S, 10 + r() * 40, 6 + r() * 20, r() * 3, 0, 7); g.fill(); }
    speckle(g, r, 1800, 0.06, 0.07);
    const beam = (x: number, y: number, w: number, h: number) => wrap(x, y, w, h, (bx, by) => {
      g.fillStyle = '#4b3423'; g.fillRect(bx, by, w, h);
      g.fillStyle = 'rgba(255,220,170,0.12)'; g.fillRect(bx, by, w, 2);
      g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(bx + (w > h ? 0 : w - 2), by + (w > h ? h - 2 : 0), w > h ? w : 2, w > h ? 2 : h);
    });
    beam(-11, 0, 22, S); beam(S / 2 - 9, 0, 18, S); beam(0, -11, S, 22);
    // a diagonal brace in one bay
    g.save(); g.translate(S * 0.75, S * 0.5); g.rotate(-0.95); g.fillStyle = '#4b3423'; g.fillRect(-S * 0.42, -8, S * 0.84, 16); g.restore();
    beam(-11, 0, 22, S); beam(S / 2 - 9, 0, 18, S);
  },
  [TILE.plaster]: (g, r) => {
    g.fillStyle = '#e6dcc6'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 50; i++) { g.fillStyle = `rgba(140,110,70,${r() * 0.07})`; g.beginPath(); g.ellipse(r() * S, r() * S, 10 + r() * 50, 6 + r() * 24, r() * 3, 0, 7); g.fill(); }
    speckle(g, r, 2500, 0.07, 0.08);
  },
  [TILE.planks]: (g, r) => {
    const n = 8, w = S / n;
    for (let i = 0; i < n; i++) { g.fillStyle = hsl(26 + r() * 8, 38, 30 + r() * 12); g.fillRect(i * w, 0, w, S); g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(i * w, 0, 2, S); }
    grain(g, r, true, 90, 0.25);
    for (let i = 0; i < n; i++) for (const y of [20, S - 20]) { g.fillStyle = '#1c1612'; g.beginPath(); g.arc(i * w + w / 2, y, 2.2, 0, 7); g.fill(); }
  },
  [TILE.beam]: (g, r) => { g.fillStyle = '#4a3322'; g.fillRect(0, 0, S, S); grain(g, r, false, 120, 0.3); },
  [TILE.roof]: (g, r) => {
    // neutral shingles: the building's own colour tints them
    g.fillStyle = '#8a857e'; g.fillRect(0, 0, S, S);
    const rows = 8, rh = S / rows, sw = 32;
    for (let row = 0; row < rows; row++) {
      for (let i = 0; i < S / sw; i++) {
        const l = 62 + r() * 22;
        wrap(i * sw + (row % 2 ? sw / 2 : 0), row * rh, sw, rh, (x, y) => {
          const gr = g.createLinearGradient(0, y, 0, y + rh);
          gr.addColorStop(0, hsl(30, 4, l - 26)); gr.addColorStop(0.35, hsl(30, 4, l)); gr.addColorStop(1, hsl(30, 4, l + 6));
          g.fillStyle = gr;
          g.beginPath(); g.moveTo(x + 1, y); g.lineTo(x + sw - 1, y); g.lineTo(x + sw - 1, y + rh - 8); g.quadraticCurveTo(x + sw / 2, y + rh + 4, x + 1, y + rh - 8); g.closePath(); g.fill();
        });
      }
    }
    speckle(g, r, 1500, 0.08, 0.1);
  },
  [TILE.thatch]: (g, r) => {
    g.fillStyle = '#a88a48'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 900; i++) { g.strokeStyle = hsl(40 + r() * 10, 45, 32 + r() * 34, 0.7); g.lineWidth = 1 + r(); const x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 6, y + 18 + r() * 30); g.stroke(); }
    for (let y = 0; y < S; y += 64) { g.fillStyle = 'rgba(40,25,5,0.25)'; g.fillRect(0, y, S, 7); }
  },
  [TILE.door]: (g, r) => {
    g.fillStyle = '#2e2018'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 5; i++) { g.fillStyle = hsl(24, 42, 26 + r() * 9); g.fillRect(18 + i * 44, 14, 42, S - 14); }
    grain(g, r, true, 60, 0.25);
    g.fillStyle = '#1b1b1e'; for (const y of [56, 170]) g.fillRect(14, y, S - 28, 16);
    g.fillStyle = '#c9a23a'; g.beginPath(); g.arc(S - 52, 128, 9, 0, 7); g.fill();
    g.strokeStyle = '#1a120c'; g.lineWidth = 12; g.strokeRect(6, 6, S - 12, S);
  },
  [TILE.window]: (g) => {
    g.fillStyle = '#3a281b'; g.fillRect(0, 0, S, S);
    const gr = g.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S * 0.7);
    gr.addColorStop(0, '#fff0b0'); gr.addColorStop(0.6, '#ffc050'); gr.addColorStop(1, '#e07a20');
    g.fillStyle = gr; g.fillRect(26, 26, S - 52, S - 52);
    g.fillStyle = '#3a281b'; g.fillRect(S / 2 - 7, 20, 14, S - 40); g.fillRect(20, S / 2 - 7, S - 40, 14);
    g.strokeStyle = '#241710'; g.lineWidth = 8; g.strokeRect(12, 12, S - 24, S - 24);
  },
  [TILE.hay]: (g, r) => {
    g.fillStyle = '#c9a64a'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 1100; i++) { g.strokeStyle = hsl(42 + r() * 10, 55, 38 + r() * 34, 0.7); g.lineWidth = 1 + r(); const x = r() * S, y = r() * S, a = r() * 6.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 22, y + Math.sin(a) * 22); g.stroke(); }
  },
  [TILE.golem]: (g, r) => {
    g.fillStyle = '#5b574f'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 26; i++) { g.fillStyle = hsl(40, 5, 26 + r() * 26, 0.6); g.beginPath(); const x = r() * S, y = r() * S; g.moveTo(x, y); for (let k = 0; k < 5; k++) g.lineTo(x + (r() - 0.5) * 110, y + (r() - 0.5) * 110); g.fill(); }
    for (let i = 0; i < 14; i++) { g.strokeStyle = 'rgba(10,8,6,0.75)'; g.lineWidth = 1 + r() * 2.5; let x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 60; y += (r() - 0.5) * 60; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 12; i++) { g.fillStyle = hsl(95, 35, 24 + r() * 12, 0.55); g.beginPath(); g.ellipse(r() * S, r() * S, 8 + r() * 26, 6 + r() * 14, r() * 3, 0, 7); g.fill(); }
    speckle(g, r, 2500, 0.1, 0.16);
  },
  [TILE.ice]: (g, r) => {
    const gr = g.createLinearGradient(0, 0, S, S); gr.addColorStop(0, '#d6f2ff'); gr.addColorStop(0.5, '#8fd0f5'); gr.addColorStop(1, '#c8ecff');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 40; i++) { g.strokeStyle = r() < 0.6 ? `rgba(255,255,255,${0.3 + r() * 0.5})` : 'rgba(40,110,170,0.5)'; g.lineWidth = 1 + r() * 2; const x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 160, y + (r() - 0.5) * 160); g.stroke(); }
  },
  [TILE.crate]: (g, r) => {
    for (let i = 0; i < 6; i++) { g.fillStyle = hsl(30, 40, 38 + r() * 10); g.fillRect(0, (i * S) / 6, S, S / 6); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, (i * S) / 6, S, 2); }
    grain(g, r, false, 70, 0.2);
    g.strokeStyle = '#5a3a1e'; g.lineWidth = 26; g.strokeRect(13, 13, S - 26, S - 26);
    g.lineWidth = 22; g.beginPath(); g.moveTo(20, 20); g.lineTo(S - 20, S - 20); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 2; g.strokeRect(26, 26, S - 52, S - 52);
  },
  [TILE.brick]: (g, r) => { blocks(g, r, 8, 4, 12, 45, 34, 46, '#b9ab96'); speckle(g, r, 1500, 0.08, 0.12); },
  [TILE.cloth]: (g, r) => {
    g.fillStyle = '#d8d2c8'; g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 4) { g.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.05})`; g.fillRect(0, y, S, 2); }
    for (let x = 0; x < S; x += 64) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, 0, 30, S); }
  },
  [TILE.glow]: (g) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, S, S); },
  [TILE.marble]: (g, r) => {
    g.fillStyle = '#e4e2dc'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 16; i++) { g.strokeStyle = `rgba(110,115,125,${0.15 + r() * 0.3})`; g.lineWidth = 0.6 + r() * 2; let x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 7; k++) { x += (r() - 0.3) * 50; y += (r() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); }
    speckle(g, r, 1200, 0.06, 0.06);
  },
  [TILE.metal]: (g, r) => {
    g.fillStyle = '#3c3f46'; g.fillRect(0, 0, S, S); grain(g, r, false, 80, 0.15);
    for (let x = 16; x < S; x += 56) for (let y = 16; y < S; y += 56) { g.fillStyle = '#22242a'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.arc(x - 1, y - 1, 2, 0, 7); g.fill(); }
  },
  [TILE.earth]: (g, r) => {
    // raised bedrock: grey-brown stone in broken facets, split by a few dark cracks
    g.fillStyle = '#8d8272'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 44; i++) { g.fillStyle = hsl(26 + r() * 14, 8 + r() * 12, 34 + r() * 28, 0.6); g.beginPath(); const x = r() * S, y = r() * S; g.moveTo(x, y); for (let k = 0; k < 5; k++) g.lineTo(x + (r() - 0.5) * 110, y + (r() - 0.5) * 110); g.fill(); }
    for (let i = 0; i < 12; i++) { g.strokeStyle = `rgba(34,26,18,${0.4 + r() * 0.3})`; g.lineWidth = 1 + r() * 2.5; let x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 70; y += (r() - 0.5) * 70; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 10; i++) { g.strokeStyle = 'rgba(255,246,230,0.16)'; g.lineWidth = 1 + r() * 2; let x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 3; k++) { x += (r() - 0.5) * 60; y += (r() - 0.5) * 60; g.lineTo(x, y); } g.stroke(); }
    speckle(g, r, 2600, 0.1, 0.16);
  },
  [TILE.lava]: (g, r) => {
    g.fillStyle = '#ffb340'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 46; i++) {
      const w = 30 + r() * 46, h = 26 + r() * 40, l = 10 + r() * 12;
      wrap(r() * S, r() * S, w, h, (x, y) => { g.fillStyle = hsl(15, 20, l); g.beginPath(); g.moveTo(x + r() * 8, y + r() * 8); g.lineTo(x + w - r() * 8, y + r() * 8); g.lineTo(x + w - r() * 8, y + h - r() * 8); g.lineTo(x + r() * 8, y + h - r() * 8); g.fill(); });
    }
  },
  // --- what bosses are made of. These are painted pale so a tint decides their colour.
  [TILE.plate]: (g, r) => {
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
  },
  [TILE.scales]: (g, r) => {
    g.fillStyle = '#5d6570'; g.fillRect(0, 0, S, S);
    const n = 6, w = S / n, h = S / 8;
    for (let row = 0; row < 9; row++) for (let i = -1; i <= n; i++) {
      const x = i * w + (row % 2 ? w / 2 : 0), y = row * h - h * 0.4, k = 0.86 + 0.14 * Math.sin(((i + n) % n) * 12.9 + (row % 8) * 78.2);
      const grad = g.createLinearGradient(0, y, 0, y + h * 1.6);
      grad.addColorStop(0, `rgb(${110 * k},${116 * k},${128 * k})`); grad.addColorStop(0.75, `rgb(${222 * k},${230 * k},${238 * k})`); grad.addColorStop(1, `rgb(${255 * k},${255 * k},${255 * k})`);
      g.fillStyle = grad; g.strokeStyle = 'rgba(24,28,40,0.75)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + h * 0.8); g.quadraticCurveTo(x + w / 2, y + h * 2.1, x + w, y + h * 0.8); g.lineTo(x + w, y); g.closePath(); g.fill(); g.stroke();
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
};

export function buildAtlas(): THREE.DataArrayTexture {
  const data = new Uint8Array(S * S * 4 * LAYERS);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  for (let layer = 0; layer < LAYERS; layer++) {
    g.clearRect(0, 0, S, S);
    g.fillStyle = '#888'; g.fillRect(0, 0, S, S);
    g.save();
    PAINT[layer]?.(g, rng(layer * 7919 + 13));
    g.restore();
    const img = g.getImageData(0, 0, S, S).data;
    // canvas rows run top-down; texture rows run bottom-up
    for (let y = 0; y < S; y++) data.set(img.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), layer * S * S * 4 + y * S * 4);
  }
  const tex = new THREE.DataArrayTexture(data, S, S, LAYERS);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The shared material for every box in the world. Each instance picks its tile,
 * and the texture is laid out in real-world metres so neighbouring wall panels
 * (and the fragments they break into) line up seamlessly.
 */
export function pieceMaterial(atlas: THREE.DataArrayTexture, solid = false): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
  // `solid` is the version that draws "window" pieces as ordinary textured boxes (mixed reality paints with it)
  mat.customProgramCacheKey = () => (solid ? 'piece-solid' : 'piece');
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAtlas = { value: atlas };
    shader.vertexShader = `
      attribute vec3 aTile;   // x: layer, y: 1 = stretch to fit the face, z: glow amount
      attribute vec3 aUvOff;
      varying vec3 vTileUv;
      varying float vGlow;
      varying vec3 vBox;
      varying vec3 vHalfSz;
      varying vec3 vFaceN;
      varying float vWy;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vBox = position * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vHalfSz = 0.5 * vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vFaceN = abs(normal);
      vWy = (instanceMatrix * vec4(position, 1.0)).y;
      vec3 isz = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      bool fit = aTile.y > 0.5;
      vec3 lp = fit ? position + 0.5 : position * isz / ${TILE_M.toFixed(2)} + aUvOff;
      vec3 an = abs(normal);
      vec2 tuv = an.x > 0.5 ? vec2(lp.z, lp.y) : (an.y > 0.5 ? vec2(lp.x, lp.z) : vec2(lp.x, lp.y));
      vTileUv = vec3(tuv, aTile.x);
      vGlow = aTile.z;`);
    shader.fragmentShader = `
      precision highp sampler2DArray;
      uniform sampler2DArray uAtlas;
      varying vec3 vTileUv;
      varying float vGlow;
      varying vec3 vBox;
      varying vec3 vHalfSz;
      varying vec3 vFaceN;
      varying float vWy;
    ` + shader.fragmentShader
      .replace('#include <map_fragment>', `vec4 texel = texture(uAtlas, vTileUv); diffuseColor *= texel;
      // every block gets a dark seam and a worn, lighter edge, and walls darken toward the ground
      vec3 toEdge = vHalfSz - abs(vBox) + vFaceN * 9.0;
      float edge = min(toEdge.x, min(toEdge.y, toEdge.z));
      float seam = smoothstep(0.0, 0.035, edge);
      diffuseColor.rgb *= mix(0.58, 1.0, seam) * (1.0 + 0.1 * seam * (1.0 - smoothstep(0.04, 0.1, edge)));
      diffuseColor.rgb *= mix(0.8, 1.0, smoothstep(-0.2, 0.9, vWy));`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += max(vGlow, 0.0) * diffuseColor.rgb * smoothstep(0.35, 0.8, texel.r) * 1.6;')
      // a negative glow marks a "window": nothing is drawn, so the camera feed of the real room shows there
      .replace('#include <dithering_fragment>', solid ? '#include <dithering_fragment>' : '#include <dithering_fragment>\n      if (vGlow < -0.5) gl_FragColor = vec4(0.0);');
  };
  return airy(mat);
}
