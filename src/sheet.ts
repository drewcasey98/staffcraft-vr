import * as THREE from 'three';
import type { Stage } from './stage';
import type { Aim } from './spells';

/**
 * A sheet of dark glass with writing on it and buttons that work both ways:
 * touch one with a fingertip, or point at it and pull the trigger (or pinch).
 * What is on it is painted by whoever owns it, on a canvas, only when it
 * changes.
 */
export interface Button { x: number; y: number; w: number; h: number; off?: boolean; act: () => void }
export const GILT = '#ffd98a', INK = '#fff4dc', DIM = '#c9bda4', GREEN = '#9fffc0', RED = '#ff9a80';

export class Sheet {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  readonly pen: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private buttons: Button[] = [];
  private hover = -1;
  private rested = 0;
  /** A finger has to come away before it can press again. */
  private down = false;
  private aimed = false;
  private inv = new THREE.Matrix4();
  private o = new THREE.Vector3();
  private d = new THREE.Vector3();

  /** `wide`: metres across. `W`, `H`: dots. `paint` draws it and hands back what can be pressed; `hot` is the button under the finger. */
  constructor(private stage: Stage, parent: THREE.Object3D, readonly wide: number, readonly W: number, readonly H: number, private paint: (g: CanvasRenderingContext2D, hot: number) => Button[]) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    this.pen = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(wide, (wide * H) / W), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.mesh.visible = false; this.mesh.renderOrder = 46; this.mesh.frustumCulled = false;
    parent.add(this.mesh);
    void document.fonts?.ready.then(() => { if (this.open) this.draw(); });
  }
  get open() { return this.mesh.visible; }
  get tall() { return (this.wide * this.H) / this.W; }
  show() { if (!this.open) { this.mesh.visible = true; this.rested = 0.4; this.hover = -1; } this.draw(); }
  hide() { this.mesh.visible = false; this.hover = -1; this.aimed = false; }
  draw() {
    this.pen.clearRect(0, 0, this.W, this.H);
    this.buttons = this.paint(this.pen, this.hover);
    this.tex.needsUpdate = true;
  }

  private under(x: number, y: number) { return this.buttons.findIndex((b) => !b.off && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h); }
  /** Each frame. `tips` are fingertips in the world, `aim` where a hand points. True while either is on the sheet. */
  update(dt: number, tips: (THREE.Vector3 | null)[], aim: Aim | null) {
    this.aimed = false;
    if (!this.open) return false;
    this.rested -= dt;
    this.mesh.updateMatrixWorld(true);
    this.inv.copy(this.mesh.matrixWorld).invert();
    const { W, H, wide, tall } = this;
    let hit = -1, on = false, touch = false, near = false;
    if (aim) {
      const o = this.o.copy(aim.origin).applyMatrix4(this.inv), d = this.d.copy(aim.dir).transformDirection(this.inv), t = Math.abs(d.z) > 1e-4 ? -o.z / d.z : -1;
      const x = ((o.x + d.x * t) / wide + 0.5) * W, y = (0.5 - (o.y + d.y * t) / tall) * H;
      if (t > 0 && x > 0 && x < W && y > 0 && y < H) { on = this.aimed = true; hit = this.under(x, y); }
    }
    for (const tip of tips) {
      if (!tip) continue;
      const p = this.o.copy(tip).applyMatrix4(this.inv), x = (p.x / wide + 0.5) * W, y = (0.5 - p.y / tall) * H;
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20 || p.z > 0.09 || p.z < -0.06) continue;
      on = near = true; hit = this.under(x, y);
      if (p.z < 0.012) touch = true;
      break;
    }
    if (hit !== this.hover) { this.hover = hit; if (hit >= 0) { this.stage.fx.sfx.tick(); this.stage.onHaptic(0.2, 20); } this.draw(); }
    if (touch && !this.down && this.rested <= 0 && hit >= 0) this.press(hit);
    this.down = touch;
    this.near = near;
    return on;
  }
  /** A fingertip is close to it: a pinch here is not meant for what lies behind. */
  near = false;
  /** The trigger was pulled. True if it was meant for this sheet. */
  click() {
    if (!this.open || !this.aimed) return false;
    if (this.hover >= 0 && this.rested <= 0) this.press(this.hover);
    return true;
  }
  private press(i: number) {
    this.rested = 0.35;
    this.stage.fx.sfx.click(); this.stage.onHaptic(0.5, 40);
    this.buttons[i].act();
    if (this.open) this.draw();
  }
}

// ---------------------------------------------------------------- what is drawn over and over

export function glass(g: CanvasRenderingContext2D, W: number, H: number, rim = GILT) {
  g.fillStyle = 'rgba(20,16,28,0.9)'; g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, 32); g.fill();
  g.strokeStyle = rim; g.lineWidth = 4; g.stroke();
  g.textBaseline = 'alphabetic';
}
export function write(g: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, color = INK, align: CanvasTextAlign = 'left', weight = 600) { g.font = `${weight} ${size}px Barlow, system-ui, sans-serif`; g.textAlign = align; g.fillStyle = color; g.fillText(t, x, y); return g.measureText(t).width; }
export function title(g: CanvasRenderingContext2D, t: string, x: number, y: number, size: number, color = GILT) { g.font = `400 ${size}px Marcellus, serif`; g.textAlign = 'left'; g.fillStyle = color; g.fillText(t, x, y); }
/** Several lines of it, each no wider than `wide`. Hands back where the next one would go. */
export function wrap(g: CanvasRenderingContext2D, t: string, x: number, y: number, wide: number, size: number, color = INK, weight = 500, lead = 1.3) {
  g.font = `${weight} ${size}px Barlow, system-ui, sans-serif`; g.textAlign = 'left'; g.fillStyle = color;
  let line = '';
  for (const w of t.split(' ')) { const n = line ? `${line} ${w}` : w; if (line && g.measureText(n).width > wide) { g.fillText(line, x, y); y += size * lead; line = w; } else line = n; }
  if (line) { g.fillText(line, x, y); y += size * lead; }
  return y;
}
export function button(g: CanvasRenderingContext2D, b: Button, t: string, hot: boolean, color = GREEN, size = 34) {
  g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, Math.min(22, b.h / 2));
  g.fillStyle = b.off ? 'rgba(255,255,255,0.05)' : hot ? 'rgba(255,217,138,0.34)' : 'rgba(255,255,255,0.12)'; g.fill();
  g.strokeStyle = b.off ? 'rgba(201,189,164,0.35)' : color; g.lineWidth = hot ? 5 : 3; g.stroke();
  write(g, t, b.x + b.w / 2, b.y + b.h / 2 + size * 0.35, size, b.off ? 'rgba(201,189,164,0.6)' : INK, 'center');
}
export function bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, k: number, color = GREEN) {
  g.fillStyle = 'rgba(255,255,255,0.13)'; g.beginPath(); g.roundRect(x, y, w, h, h / 2); g.fill();
  if (k > 0.01) { g.fillStyle = color; g.beginPath(); g.roundRect(x, y, Math.max(h, w * Math.min(1, k)), h, h / 2); g.fill(); }
}
