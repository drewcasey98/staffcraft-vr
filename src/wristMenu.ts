import * as THREE from 'three';
import { SPELLS } from './spells';

/** A small touch panel worn on the left wrist: three spell buttons and Restore. */
export class WristMenu {
  readonly group = new THREE.Group();
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private panel: THREE.Mesh;
  private readonly w = 0.13;
  private readonly h = 0.1;
  private pressedLatch = -1;
  private selected = 0;
  private hover = -1;

  /** Buttons in panel UV space: [x0, y0, x1, y1] with (0,0) top-left */
  private buttons = [
    { label: SPELLS[0].name, color: SPELLS[0].color, rect: [0.04, 0.06, 0.48, 0.44] },
    { label: SPELLS[1].name, color: SPELLS[1].color, rect: [0.52, 0.06, 0.96, 0.44] },
    { label: SPELLS[2].name, color: SPELLS[2].color, rect: [0.04, 0.54, 0.48, 0.92] },
    { label: 'Restore', color: '#9fe39a', rect: [0.52, 0.54, 0.96, 0.92] },
  ];

  constructor(private onPress: (index: number) => void) {
    this.canvas.width = 512;
    this.canvas.height = 394;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.panel = new THREE.Mesh(
      new THREE.PlaneGeometry(this.w, this.h),
      new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false }),
    );
    this.panel.renderOrder = 10;
    this.group.add(this.panel);
    this.draw();
  }

  setSelected(i: number) {
    if (i === this.selected) return;
    this.selected = i;
    this.draw();
  }

  private draw() {
    const g = this.canvas.getContext('2d')!;
    const W = this.canvas.width;
    const H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(20,28,40,0.82)';
    roundRect(g, 0, 0, W, H, 36);
    g.fill();
    this.buttons.forEach((b, i) => {
      const [x0, y0, x1, y1] = b.rect;
      const active = i === this.selected;
      g.fillStyle = active ? b.color : i === this.hover ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.1)';
      roundRect(g, x0 * W, y0 * H, (x1 - x0) * W, (y1 - y0) * H, 24);
      g.fill();
      g.strokeStyle = b.color;
      g.lineWidth = 6;
      g.stroke();
      g.fillStyle = active ? '#111' : '#fff';
      g.font = 'bold 40px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(b.label, ((x0 + x1) / 2) * W, ((y0 + y1) / 2) * H);
    });
    this.tex.needsUpdate = true;
  }

  /**
   * Checks a fingertip (world space) against the panel. Presses a button when the
   * tip pushes within ~1.5 cm of its face; it must leave before the next press.
   */
  touch(tip: THREE.Vector3 | null) {
    if (!tip || !this.group.visible) { this.setHover(-1); this.pressedLatch = -1; return; }
    const local = this.panel.worldToLocal(tip.clone());
    const u = local.x / this.w + 0.5;
    const v = 0.5 - local.y / this.h;
    let idx = -1;
    if (Math.abs(local.z) < 0.04 && u >= 0 && u <= 1 && v >= 0 && v <= 1) {
      idx = this.buttons.findIndex((b) => u >= b.rect[0] && u <= b.rect[2] && v >= b.rect[1] && v <= b.rect[3]);
    }
    this.setHover(idx);
    const pressing = idx >= 0 && local.z < 0.015;
    if (pressing && this.pressedLatch !== idx) {
      this.pressedLatch = idx;
      this.onPress(idx);
    } else if (!pressing && local.z > 0.025) {
      this.pressedLatch = -1;
    }
  }

  private setHover(i: number) {
    if (i === this.hover) return;
    this.hover = i;
    this.draw();
  }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
