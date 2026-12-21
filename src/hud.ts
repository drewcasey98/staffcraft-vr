import * as THREE from 'three';
import type { Glyph } from './abilities';

const AW = 768, AH = 352;

/**
 * Things pinned to your view: the card that flashes up in the middle when you
 * pick a power, drawn in that power's own style, and your health bar during a
 * fight. Both ride on the camera, so they work the same in the headset and on
 * a flat screen.
 */
export class Hud {
  private card: THREE.Mesh;
  private cardCanvas = document.createElement('canvas');
  private cardTex: THREE.CanvasTexture;
  private cardAge = 99;
  private cardLife = 1.15;
  private bar: THREE.Mesh;
  private barCanvas = document.createElement('canvas');
  private barTex: THREE.CanvasTexture;
  private barKey = '';

  constructor(camera: THREE.Camera) {
    this.cardCanvas.width = AW; this.cardCanvas.height = AH;
    this.cardTex = new THREE.CanvasTexture(this.cardCanvas);
    this.cardTex.colorSpace = THREE.SRGBColorSpace;
    this.card = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5 * (AH / AW)), new THREE.MeshBasicMaterial({ map: this.cardTex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.card.position.set(0, 0.03, -0.95);
    this.card.renderOrder = 55;
    this.card.visible = false;
    camera.add(this.card);

    this.barCanvas.width = 640; this.barCanvas.height = 112;
    this.barTex = new THREE.CanvasTexture(this.barCanvas);
    this.barTex.colorSpace = THREE.SRGBColorSpace;
    this.bar = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34 * (112 / 640)), new THREE.MeshBasicMaterial({ map: this.barTex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.bar.position.set(0, -0.235, -0.8);
    this.bar.rotation.x = -0.25;
    this.bar.renderOrder = 54;
    this.bar.visible = false;
    camera.add(this.bar);
  }

  /** Flash a power's name in the middle of the view. `over` is a small line above it (the element). */
  announce(title: string, sub: string, color: string, glyph: Glyph, over = '') {
    const g = this.cardCanvas.getContext('2d')!;
    g.clearRect(0, 0, AW, AH);
    paintCard(g, title, sub, over, color, glyph);
    this.cardTex.needsUpdate = true;
    this.cardAge = 0;
    this.cardLife = 1.15;
    this.card.visible = true;
  }

  /** Take the card away at once (the power wheel is opening where it would be). */
  dismiss() { this.card.visible = false; }

  /** Your health (0..1) and a line of status under it. Pass null to hide the bar. */
  setHealth(frac: number | null, hpText = '', status = '', shield = false) {
    this.bar.visible = frac !== null;
    if (frac === null) { this.barKey = ''; return; }
    const key = `${Math.round(frac * 200)}|${hpText}|${status}|${shield}`;
    if (key === this.barKey) return;
    this.barKey = key;
    const g = this.barCanvas.getContext('2d')!;
    const W = 640, H = 112;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(10,12,20,0.72)';
    g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, 26); g.fill();
    // the bar
    const x = 84, y = 22, w = W - 84 - 110, h = 34;
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.beginPath(); g.roundRect(x, y, w, h, 12); g.fill();
    const low = frac < 0.3;
    const grad = g.createLinearGradient(x, 0, x + w, 0);
    if (low) { grad.addColorStop(0, '#ff3a2a'); grad.addColorStop(1, '#ff7a4a'); }
    else { grad.addColorStop(0, '#39d86a'); grad.addColorStop(1, '#b6f070'); }
    g.fillStyle = grad;
    if (frac > 0) { g.beginPath(); g.roundRect(x, y, Math.max(14, w * Math.min(1, frac)), h, 12); g.fill(); }
    g.strokeStyle = shield ? '#7fd0ff' : 'rgba(255,255,255,0.55)';
    g.lineWidth = shield ? 5 : 2.5;
    g.beginPath(); g.roundRect(x, y, w, h, 12); g.stroke();
    // heart and number
    g.fillStyle = low ? '#ff5a4a' : '#ff6f7f';
    heart(g, 46, 40, 17);
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillStyle = '#ffffff';
    g.font = 'bold 38px system-ui, sans-serif';
    g.fillText(hpText, x + w + 14, y + h / 2 + 2);
    g.textAlign = 'center';
    g.fillStyle = '#d6dae6';
    g.font = '27px system-ui, sans-serif';
    g.fillText(status, W / 2, 84, W - 40);
    this.barTex.needsUpdate = true;
  }

  update(dt: number) {
    if (!this.card.visible) return;
    this.cardAge += dt;
    const a = this.cardAge, life = this.cardLife;
    if (a >= life) { this.card.visible = false; return; }
    const inK = Math.min(1, a / 0.14);
    (this.card.material as THREE.MeshBasicMaterial).opacity = Math.min(inK, (life - a) / 0.3);
    // punches in a little large, settles, then drifts up as it fades
    this.card.scale.setScalar(1 + 0.35 * (1 - inK) * (1 - inK) + 0.04 * (a / life));
    this.card.position.y = 0.03 + 0.03 * Math.max(0, (a - (life - 0.3)) / 0.3);
  }
}

function heart(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  g.beginPath();
  g.moveTo(cx, cy + r);
  g.bezierCurveTo(cx - r * 1.9, cy - r * 0.2, cx - r * 0.8, cy - r * 1.5, cx, cy - r * 0.45);
  g.bezierCurveTo(cx + r * 0.8, cy - r * 1.5, cx + r * 1.9, cy - r * 0.2, cx, cy + r);
  g.fill();
}

/** Lighter and darker versions of a colour, for gradients. */
function shade(hex: string, k: number) {
  const c = new THREE.Color(hex);
  if (k > 0) c.lerp(new THREE.Color('#ffffff'), k); else c.multiplyScalar(1 + k);
  return `#${c.getHexString()}`;
}

/** A small repeatable random stream, so a power's card always looks the same. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

interface Style { font: string; top: string; bottom: string; stroke: string; glow: string; spacing: number; skew: number }

function styleFor(glyph: Glyph, color: string): Style {
  const base: Style = { font: 'bold 104px Georgia, serif', top: shade(color, 0.75), bottom: color, stroke: 'rgba(6,8,14,0.9)', glow: color, spacing: 2, skew: 0 };
  switch (glyph) {
    case 'fire': return { ...base, font: 'bold 108px Georgia, serif', top: '#fff2a8', bottom: '#ff5a10', glow: '#ff7a1a', skew: -0.08 };
    case 'meteor': return { ...base, font: '900 112px Impact, "Arial Black", sans-serif', top: '#ffd9a0', bottom: '#ff2a08', glow: '#ff3a12', skew: -0.2, spacing: 3 };
    case 'water': return { ...base, font: 'italic bold 104px Georgia, serif', top: '#e8fbff', bottom: '#2a8cff', glow: '#3fa8ff' };
    case 'ice': return { ...base, font: 'bold 100px "Trebuchet MS", system-ui, sans-serif', top: '#ffffff', bottom: '#5fd8ff', glow: '#9ff0ff', spacing: 8 };
    case 'earth': return { ...base, font: '900 106px Impact, "Arial Black", sans-serif', top: '#f0d8a8', bottom: '#8a5a2a', stroke: 'rgba(28,16,6,0.95)', glow: '#c79352', spacing: 4 };
    case 'air': return { ...base, font: 'italic 300 104px "Trebuchet MS", system-ui, sans-serif', top: '#ffffff', bottom: '#bfe9ff', stroke: 'rgba(20,40,60,0.7)', glow: '#dff4ff', spacing: 10, skew: -0.12 };
    case 'storm': return { ...base, font: '900 104px Impact, "Arial Black", sans-serif', top: '#ffffff', bottom: '#ffd91a', glow: '#ffe84a', skew: -0.14, spacing: 4 };
    case 'cut': return { ...base, font: '900 112px Impact, "Arial Black", sans-serif', top: '#ffffff', bottom: '#ff2d5a', glow: '#ff2d5a', spacing: 6 };
    case 'void': return { ...base, top: '#f0d8ff', bottom: '#8a2aff', glow: '#a640ff', spacing: 6 };
    case 'time': return { ...base, font: '100px Georgia, serif', top: '#ffffff', bottom: '#ff9ae0', glow: '#ff9ae0', spacing: 12 };
    case 'beam': return { ...base, font: 'bold 104px "Trebuchet MS", system-ui, sans-serif', top: '#ffffff', bottom: '#3f9bff', glow: '#3f9bff', spacing: 6 };
    case 'grasp': return { ...base, top: '#eafff0', bottom: '#3ddc7a', glow: '#6dffa0' };
    default: return { ...base, font: 'bold 104px "Trebuchet MS", system-ui, sans-serif', top: '#ffffff', bottom: '#c8d8f0', glow: '#e9f2ff', spacing: 8 };
  }
}

/** The artwork behind the name: each kind of power gets its own motif. */
function motif(g: CanvasRenderingContext2D, glyph: Glyph, color: string, seed: number) {
  const r = rng(seed);
  const cx = AW / 2, cy = AH / 2 - 10;
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  switch (glyph) {
    case 'fire': {
      // tongues of flame along the bottom, and embers
      for (let i = 0; i < 15; i++) {
        const x = 50 + (i / 14) * (AW - 100) + (r() - 0.5) * 20, h = 110 + r() * 150, w = 34 + r() * 30;
        const grad = g.createLinearGradient(0, AH - 10, 0, AH - 10 - h);
        grad.addColorStop(0, 'rgba(255,220,90,0.85)'); grad.addColorStop(0.5, 'rgba(255,110,20,0.6)'); grad.addColorStop(1, 'rgba(255,40,0,0)');
        g.fillStyle = grad;
        g.beginPath();
        g.moveTo(x - w, AH - 10);
        g.quadraticCurveTo(x - w * 0.9, AH - 10 - h * 0.5, x + (r() - 0.5) * 30, AH - 10 - h);
        g.quadraticCurveTo(x + w * 0.9, AH - 10 - h * 0.5, x + w, AH - 10);
        g.fill();
      }
      g.fillStyle = '#ffd27a';
      for (let i = 0; i < 26; i++) { g.globalAlpha = 0.4 + r() * 0.6; g.beginPath(); g.arc(40 + r() * (AW - 80), 20 + r() * (AH - 120), 1.5 + r() * 3, 0, 7); g.fill(); }
      break;
    }
    case 'meteor': {
      // a burning rock coming in on a slant
      const hx = AW - 120, hy = AH - 96;
      const grad = g.createLinearGradient(60, 20, hx, hy);
      grad.addColorStop(0, 'rgba(255,60,10,0)'); grad.addColorStop(1, 'rgba(255,170,60,0.85)');
      g.fillStyle = grad;
      g.beginPath(); g.moveTo(40, 6); g.lineTo(hx + 26, hy - 34); g.lineTo(hx - 30, hy + 30); g.closePath(); g.fill();
      const rock = g.createRadialGradient(hx, hy, 4, hx, hy, 62);
      rock.addColorStop(0, '#fff6d0'); rock.addColorStop(0.45, '#ff8a2a'); rock.addColorStop(1, 'rgba(255,40,0,0)');
      g.fillStyle = rock; g.beginPath(); g.arc(hx, hy, 62, 0, 7); g.fill();
      g.strokeStyle = 'rgba(255,200,120,0.7)'; g.lineWidth = 3;
      for (let i = 0; i < 8; i++) { const t = r(); g.beginPath(); g.moveTo(80 + t * 300, 20 + t * 110 + r() * 60); g.lineTo(140 + t * 330, 46 + t * 124 + r() * 60); g.stroke(); }
      break;
    }
    case 'water': {
      // rolling waves and a few drops
      for (let k = 0; k < 4; k++) {
        g.strokeStyle = `rgba(${90 + k * 30},${190 + k * 15},255,${0.75 - k * 0.14})`;
        g.lineWidth = 9 - k * 1.5;
        g.beginPath();
        for (let x = 20; x <= AW - 20; x += 8) {
          const y = AH - 50 - k * 26 + Math.sin(x * 0.022 + k * 1.3) * (16 - k * 2);
          if (x === 20) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
      }
      g.fillStyle = 'rgba(190,235,255,0.85)';
      for (let i = 0; i < 9; i++) {
        const x = 60 + r() * (AW - 120), y = 26 + r() * 80, s = 6 + r() * 8;
        g.beginPath(); g.moveTo(x, y - s * 1.7); g.quadraticCurveTo(x + s, y, x, y + s); g.quadraticCurveTo(x - s, y, x, y - s * 1.7); g.fill();
      }
      break;
    }
    case 'ice': {
      // crystals growing up from the bottom and down from the top
      for (let i = 0; i < 20; i++) {
        const up = i % 2 === 0;
        const x = 30 + r() * (AW - 60), h = 50 + r() * 120, w = 12 + r() * 22, y0 = up ? AH - 8 : 8, y1 = up ? y0 - h : y0 + h * 0.6;
        const grad = g.createLinearGradient(0, y0, 0, y1);
        grad.addColorStop(0, 'rgba(120,225,255,0.75)'); grad.addColorStop(1, 'rgba(240,253,255,0.9)');
        g.fillStyle = grad;
        g.beginPath(); g.moveTo(x - w, y0); g.lineTo(x + (r() - 0.5) * 24, y1); g.lineTo(x + w, y0); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1.5; g.stroke();
      }
      break;
    }
    case 'earth': {
      // slabs of rock with a crack running through
      for (let i = 0; i < 9; i++) {
        const x = 20 + (i / 9) * (AW - 40), w = (AW - 40) / 9 + 8, h = 46 + r() * 70;
        g.fillStyle = `rgb(${120 + r() * 50},${86 + r() * 34},${48 + r() * 24})`;
        g.beginPath();
        g.moveTo(x, AH - 8); g.lineTo(x + r() * 10, AH - 8 - h); g.lineTo(x + w - r() * 14, AH - 8 - h + r() * 20); g.lineTo(x + w, AH - 8); g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(30,18,8,0.85)'; g.lineWidth = 4; g.stroke();
      }
      g.strokeStyle = 'rgba(255,214,150,0.8)'; g.lineWidth = 4;
      g.beginPath();
      let x = 24, y = 40 + r() * 30;
      g.moveTo(x, y);
      while (x < AW - 30) { x += 26 + r() * 44; y += (r() - 0.5) * 46; g.lineTo(x, THREE.MathUtils.clamp(y, 16, 96)); }
      g.stroke();
      break;
    }
    case 'air': {
      // long curling streams of wind
      g.strokeStyle = 'rgba(235,250,255,0.8)';
      for (let k = 0; k < 6; k++) {
        const y = 36 + k * 52 + (r() - 0.5) * 16, x0 = 20 + r() * 120, len = 380 + r() * 300;
        g.lineWidth = 3 + r() * 5;
        g.globalAlpha = 0.45 + r() * 0.5;
        g.beginPath();
        g.moveTo(x0, y);
        g.bezierCurveTo(x0 + len * 0.4, y - 22, x0 + len * 0.8, y + 22, x0 + len, y - 4);
        // the curl at the end
        g.arc(x0 + len - 2, y - 20, 16, Math.PI / 2, Math.PI * 2.1, true);
        g.stroke();
      }
      break;
    }
    case 'storm': {
      // forked lightning either side
      g.strokeStyle = '#fff6a8'; g.shadowColor = '#ffe84a'; g.shadowBlur = 22;
      for (let k = 0; k < 5; k++) {
        let x = 60 + r() * (AW - 120), y = 6;
        g.lineWidth = 3 + r() * 4;
        g.beginPath(); g.moveTo(x, y);
        while (y < AH - 20) { x += (r() - 0.5) * 70; y += 26 + r() * 40; g.lineTo(x, y); }
        g.stroke();
      }
      break;
    }
    case 'cut': {
      // one clean stroke across the whole card
      g.shadowColor = color; g.shadowBlur = 26;
      const grad = g.createLinearGradient(0, AH, AW, 0);
      grad.addColorStop(0, 'rgba(255,45,90,0)'); grad.addColorStop(0.5, '#ffffff'); grad.addColorStop(1, 'rgba(255,45,90,0)');
      g.strokeStyle = grad; g.lineWidth = 9;
      g.beginPath(); g.moveTo(10, AH - 40); g.lineTo(AW - 10, 34); g.stroke();
      g.lineWidth = 2; g.globalAlpha = 0.6;
      g.beginPath(); g.moveTo(40, AH - 20); g.lineTo(AW - 60, 70); g.stroke();
      break;
    }
    case 'void': {
      // a dark disc with a bright ring bending round it
      const grad = g.createRadialGradient(cx, cy, 30, cx, cy, 170);
      grad.addColorStop(0, 'rgba(0,0,0,0.95)'); grad.addColorStop(0.42, 'rgba(10,0,24,0.9)'); grad.addColorStop(0.5, 'rgba(190,110,255,0.9)'); grad.addColorStop(0.62, 'rgba(120,40,220,0.35)'); grad.addColorStop(1, 'rgba(60,0,120,0)');
      g.fillStyle = grad; g.beginPath(); g.arc(cx, cy, 170, 0, 7); g.fill();
      g.strokeStyle = 'rgba(220,170,255,0.85)'; g.lineWidth = 5;
      g.beginPath(); g.ellipse(cx, cy + 6, 250, 34, -0.12, 0, 7); g.stroke();
      break;
    }
    case 'time': {
      // a clock face stopped mid-tick
      g.strokeStyle = 'rgba(255,170,230,0.85)'; g.lineWidth = 5;
      g.beginPath(); g.arc(cx, cy, 150, 0, 7); g.stroke();
      g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, 134, 0, 7); g.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        g.lineWidth = i % 3 === 0 ? 6 : 3;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * 118, cy + Math.sin(a) * 118); g.lineTo(cx + Math.cos(a) * 132, cy + Math.sin(a) * 132); g.stroke();
      }
      g.lineWidth = 6; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + 62, cy - 70); g.moveTo(cx, cy); g.lineTo(cx - 44, cy - 36); g.stroke();
      break;
    }
    case 'beam': {
      // a bar of light straight through the middle
      const grad = g.createLinearGradient(0, cy - 60, 0, cy + 60);
      grad.addColorStop(0, 'rgba(63,155,255,0)'); grad.addColorStop(0.5, 'rgba(210,235,255,0.95)'); grad.addColorStop(1, 'rgba(63,155,255,0)');
      g.fillStyle = grad; g.fillRect(0, cy - 60, AW, 120);
      g.strokeStyle = 'rgba(160,210,255,0.8)'; g.lineWidth = 3;
      for (const x of [90, 150, 230]) { g.beginPath(); g.ellipse(x, cy, 14, 84 - x * 0.2, 0, 0, 7); g.stroke(); }
      break;
    }
    case 'grasp': {
      // stones hanging in the air, tied to one point
      for (let i = 0; i < 11; i++) {
        const x = 50 + r() * (AW - 100), y = 20 + r() * (AH - 80), s = 10 + r() * 20;
        g.strokeStyle = 'rgba(109,255,160,0.45)'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(cx, AH - 30); g.lineTo(x, y); g.stroke();
        g.save(); g.translate(x, y); g.rotate(r() * 3);
        g.fillStyle = `rgba(${150 + r() * 60},${150 + r() * 50},${140 + r() * 40},0.95)`;
        g.fillRect(-s / 2, -s / 2, s, s * (0.6 + r() * 0.5));
        g.strokeStyle = '#6dffa0'; g.lineWidth = 2; g.strokeRect(-s / 2, -s / 2, s, s * 0.8);
        g.restore();
      }
      break;
    }
    default: {
      // rings of force spreading outward
      for (let k = 0; k < 5; k++) {
        g.strokeStyle = `rgba(233,242,255,${0.8 - k * 0.14})`;
        g.lineWidth = 7 - k;
        g.beginPath(); g.ellipse(cx, cy, 90 + k * 62, 44 + k * 30, 0, 0, 7); g.stroke();
      }
    }
  }
  g.restore();
}

function paintCard(g: CanvasRenderingContext2D, title: string, sub: string, over: string, color: string, glyph: Glyph) {
  const st = styleFor(glyph, color);
  let seed = 7;
  for (let i = 0; i < title.length; i++) seed = (seed * 31 + title.charCodeAt(i)) >>> 0;

  // a soft dark pool so the card reads against a bright sky, then the artwork
  const pool = g.createRadialGradient(AW / 2, AH / 2, 30, AW / 2, AH / 2, AW / 2);
  pool.addColorStop(0, 'rgba(6,8,16,0.72)'); pool.addColorStop(0.7, 'rgba(6,8,16,0.4)'); pool.addColorStop(1, 'rgba(6,8,16,0)');
  g.fillStyle = pool;
  g.fillRect(0, 0, AW, AH);
  g.save();
  g.globalAlpha = 0.9;
  motif(g, glyph, color, seed);
  g.restore();

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const ty = over ? AH / 2 + 4 : AH / 2 - 16;
  if (over) {
    g.font = 'bold 34px system-ui, sans-serif';
    (g as unknown as { letterSpacing: string }).letterSpacing = '10px';
    g.strokeStyle = 'rgba(6,8,14,0.85)'; g.lineWidth = 8;
    g.strokeText(over.toUpperCase(), AW / 2, ty - 84);
    g.fillStyle = shade(color, 0.35);
    g.fillText(over.toUpperCase(), AW / 2, ty - 84);
  }
  // the name, in the power's own lettering
  g.save();
  g.translate(AW / 2, ty);
  g.transform(1, 0, st.skew, 1, 0, 0);
  g.font = st.font;
  (g as unknown as { letterSpacing: string }).letterSpacing = `${st.spacing}px`;
  const text = glyph === 'earth' || glyph === 'cut' || glyph === 'meteor' || glyph === 'storm' ? title.toUpperCase() : title;
  const maxW = AW - 70;
  g.shadowColor = st.glow; g.shadowBlur = 34;
  g.strokeStyle = st.stroke; g.lineWidth = 16;
  g.strokeText(text, 0, 0, maxW);
  g.shadowBlur = 0;
  const grad = g.createLinearGradient(0, -52, 0, 52);
  grad.addColorStop(0, st.top); grad.addColorStop(1, st.bottom);
  g.fillStyle = grad;
  g.fillText(text, 0, 0, maxW);
  if (glyph === 'cut') {
    // the name itself is sliced: a thin dark line with a bright edge
    g.strokeStyle = 'rgba(6,8,14,0.95)'; g.lineWidth = 7;
    g.beginPath(); g.moveTo(-maxW / 2, 26); g.lineTo(maxW / 2, -22); g.stroke();
    g.strokeStyle = '#ffffff'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(-maxW / 2, 23); g.lineTo(maxW / 2, -25); g.stroke();
  }
  g.restore();
  (g as unknown as { letterSpacing: string }).letterSpacing = '0px';

  if (sub) {
    g.font = '30px system-ui, sans-serif';
    g.strokeStyle = 'rgba(6,8,14,0.9)'; g.lineWidth = 8;
    g.strokeText(sub, AW / 2, ty + 92, AW - 60);
    g.fillStyle = '#f2f2f8';
    g.fillText(sub, AW / 2, ty + 92, AW - 60);
  }
}
