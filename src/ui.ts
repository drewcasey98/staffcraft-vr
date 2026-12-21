import * as THREE from 'three';
import type { Aim } from './spells';
import { MODES, type Mode } from './game';

/**
 * Everything the player reads: the menu that floats in the world, the big
 * banners (wave start, victory...), and the red flash at the edge of vision
 * when hurt. All drawn on canvases, so it works the same in VR and on a screen.
 */
export interface MenuActions {
  start(mode: Mode): void;
  rebuild(): void;
  toggleTurn(): boolean; // returns true when snap turning is now on
  close(): void;
}

interface Button { id: string; x: number; y: number; w: number; h: number; title: string; sub: string; color: string }

const W = 1024, H = 860;
const PANEL_W = 1.7, PANEL_H = PANEL_W * (H / W);

export class UI {
  open = false;
  private panel: THREE.Mesh;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private cursor: THREE.Mesh;
  private buttons: Button[] = [];
  private hover = '';
  private snap = false;
  private best: Record<string, number> = {};
  private banner: THREE.Mesh;
  private bannerCanvas = document.createElement('canvas');
  private bannerTex: THREE.CanvasTexture;
  private bannerLeft = 0;
  private bannerTotal = 1;
  private vignette: THREE.Mesh;
  private tmp = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private inv = new THREE.Matrix4();

  constructor(scene: THREE.Scene, private camera: THREE.Camera, private actions: MenuActions) {
    this.canvas.width = W; this.canvas.height = H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(PANEL_W, PANEL_H), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.panel.renderOrder = 50;
    this.panel.visible = false;
    scene.add(this.panel);
    this.cursor = new THREE.Mesh(new THREE.CircleGeometry(0.012, 20), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.cursor.renderOrder = 51;
    this.cursor.visible = false;
    this.panel.add(this.cursor);

    this.bannerCanvas.width = 1024; this.bannerCanvas.height = 256;
    this.bannerTex = new THREE.CanvasTexture(this.bannerCanvas);
    this.bannerTex.colorSpace = THREE.SRGBColorSpace;
    this.banner = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), new THREE.MeshBasicMaterial({ map: this.bannerTex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.banner.renderOrder = 45;
    this.banner.visible = false;
    scene.add(this.banner);

    // the hurt flash rides on the camera so it stays at the edge of vision
    this.vignette = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), new THREE.MeshBasicMaterial({ map: vignetteTexture(), transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.vignette.position.z = -0.35;
    this.vignette.renderOrder = 60;
    this.vignette.visible = false;
    camera.add(this.vignette);

    const ys = [200, 322, 444, 566];
    MODES.forEach((m, i) => this.buttons.push({ id: m.id, x: 62, y: ys[i], w: 900, h: 108, title: m.name, sub: m.blurb, color: ['#9fe39a', '#ffb040', '#c060ff', '#ff5a3a'][i] }));
    this.buttons.push({ id: 'rebuild', x: 62, y: 700, w: 290, h: 84, title: 'Rebuild village', sub: '', color: '#bfe8ff' });
    this.buttons.push({ id: 'turn', x: 367, y: 700, w: 290, h: 84, title: 'Turning: smooth', sub: '', color: '#bfe8ff' });
    this.buttons.push({ id: 'close', x: 672, y: 700, w: 290, h: 84, title: 'Close', sub: '', color: '#ffffff' });
    this.paint();
  }

  setBest(best: Record<string, number>) { this.best = best; if (this.open) this.paint(); }

  private paint() {
    const g = this.canvas.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(12,14,24,0.93)';
    g.beginPath(); g.roundRect(6, 6, W - 12, H - 12, 44); g.fill();
    g.strokeStyle = '#d8a640'; g.lineWidth = 5; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const grad = g.createLinearGradient(0, 40, 0, 130);
    grad.addColorStop(0, '#fff3c4'); grad.addColorStop(1, '#e09a2a');
    g.fillStyle = grad;
    g.font = 'bold 92px Georgia, serif';
    g.fillText('STAFFCRAFT', W / 2, 92);
    g.fillStyle = '#b8bccc';
    g.font = 'italic 28px Georgia, serif';
    g.fillText('The valley of Emberfall', W / 2, 156);
    for (const b of this.buttons) {
      const on = b.id === this.hover;
      g.fillStyle = on ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.05)';
      g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 20); g.fill();
      g.strokeStyle = b.color; g.lineWidth = on ? 6 : 2.5; g.stroke();
      const title = b.id === 'turn' ? `Turning: ${this.snap ? 'snap' : 'smooth'}` : b.title;
      if (b.sub) {
        g.textAlign = 'left';
        g.fillStyle = b.color; g.font = 'bold 44px system-ui, sans-serif';
        g.fillText(title, b.x + 30, b.y + 38);
        g.fillStyle = '#d0d4e0'; g.font = '25px system-ui, sans-serif';
        g.fillText(b.sub, b.x + 30, b.y + 80);
        const best = this.best[b.id];
        if (best) { g.textAlign = 'right'; g.fillStyle = '#ffe07a'; g.font = 'bold 28px system-ui, sans-serif'; g.fillText(`Best ${best}`, b.x + b.w - 28, b.y + 38); }
        g.textAlign = 'center';
      } else {
        g.fillStyle = b.color; g.font = 'bold 31px system-ui, sans-serif';
        g.fillText(title, b.x + b.w / 2, b.y + b.h / 2 + 1);
      }
    }
    g.fillStyle = '#8a90a4';
    g.font = '22px system-ui, sans-serif';
    g.fillText('Point and pull the trigger (or pinch) to choose.  Y or the silver stud opens this menu.', W / 2, 820);
    this.tex.needsUpdate = true;
  }

  /** Opens the menu in front of the player. */
  show() {
    this.open = true;
    this.hover = '';
    this.paint();
    this.camera.getWorldPosition(this.tmp);
    this.camera.getWorldDirection(this.fwd).setY(0);
    if (this.fwd.lengthSq() < 1e-4) this.fwd.set(0, 0, -1);
    this.fwd.normalize();
    this.panel.position.copy(this.tmp).addScaledVector(this.fwd, 2.1);
    this.panel.position.y = this.tmp.y - 0.05;
    this.panel.lookAt(this.tmp.x, this.panel.position.y, this.tmp.z);
    this.panel.visible = true;
  }

  hide() { this.open = false; this.panel.visible = false; this.cursor.visible = false; }

  /** Moves the menu cursor to where the hand is pointing. */
  point(aim: Aim | null) {
    if (!this.open) return;
    let id = '';
    this.cursor.visible = false;
    if (aim) {
      this.panel.updateMatrixWorld(true);
      this.inv.copy(this.panel.matrixWorld).invert();
      const o = this.tmp.copy(aim.origin).applyMatrix4(this.inv);
      const d = this.fwd.copy(aim.dir).transformDirection(this.inv);
      if (Math.abs(d.z) > 1e-4) {
        const t = -o.z / d.z;
        if (t > 0) {
          const x = o.x + d.x * t, y = o.y + d.y * t;
          if (Math.abs(x) < PANEL_W / 2 && Math.abs(y) < PANEL_H / 2) {
            this.cursor.visible = true;
            this.cursor.position.set(x, y, 0.002);
            const px = (x / PANEL_W + 0.5) * W, py = (0.5 - y / PANEL_H) * H;
            for (const b of this.buttons) if (px > b.x && px < b.x + b.w && py > b.y && py < b.y + b.h) id = b.id;
          }
        }
      }
    }
    if (id !== this.hover) { this.hover = id; this.paint(); }
  }

  /** Presses whatever the cursor is on. Returns true if something was pressed. */
  click(): boolean {
    if (!this.open || !this.hover) return false;
    const id = this.hover;
    if (id === 'rebuild') this.actions.rebuild();
    else if (id === 'turn') { this.snap = this.actions.toggleTurn(); this.paint(); return true; }
    else if (id === 'close') this.actions.close();
    else this.actions.start(id as Mode);
    return true;
  }

  /** Big text in front of the player for a few seconds. */
  say(title: string, sub: string, color: string, seconds: number) {
    const g = this.bannerCanvas.getContext('2d')!;
    g.clearRect(0, 0, 1024, 256);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.font = 'bold 118px Georgia, serif';
    g.strokeStyle = 'rgba(8,8,14,0.85)'; g.lineWidth = 16;
    g.strokeText(title, 512, sub ? 96 : 128, 1000);
    g.fillStyle = color;
    g.fillText(title, 512, sub ? 96 : 128, 1000);
    if (sub) {
      g.font = '42px system-ui, sans-serif';
      g.lineWidth = 9;
      g.strokeText(sub, 512, 200, 1000);
      g.fillStyle = '#f0f0f6';
      g.fillText(sub, 512, 200, 1000);
    }
    this.bannerTex.needsUpdate = true;
    this.bannerLeft = this.bannerTotal = seconds;
    this.banner.visible = true;
    this.placeBanner(1);
  }

  private placeBanner(k: number) {
    this.camera.getWorldPosition(this.tmp);
    this.camera.getWorldDirection(this.fwd).setY(0);
    if (this.fwd.lengthSq() < 1e-4) this.fwd.set(0, 0, -1);
    this.fwd.normalize();
    const want = this.tmp.clone().addScaledVector(this.fwd, 5.5);
    want.y = this.tmp.y + 0.9;
    this.banner.position.lerp(want, k);
    this.banner.lookAt(this.tmp.x, this.banner.position.y - 0.6, this.tmp.z);
  }

  /** `pain` 0..1 flashes the edge of vision red; `low` pulses it when health is nearly gone. */
  update(dt: number, pain: number, low: boolean, time: number) {
    if (this.banner.visible) {
      this.bannerLeft -= dt;
      if (this.bannerLeft <= 0) this.banner.visible = false;
      else {
        this.placeBanner(Math.min(1, dt * 2.5));
        const age = this.bannerTotal - this.bannerLeft;
        (this.banner.material as THREE.MeshBasicMaterial).opacity = Math.min(1, age / 0.25, this.bannerLeft / 0.5);
        this.banner.scale.setScalar(1 + 0.25 * Math.max(0, 1 - age / 0.2));
      }
    }
    const v = Math.max(pain, low ? 0.35 + 0.2 * Math.sin(time * 6) : 0);
    this.vignette.visible = v > 0.01;
    (this.vignette.material as THREE.MeshBasicMaterial).opacity = Math.min(1, v);
  }
}

function vignetteTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 40, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,20,10,0)');
  grad.addColorStop(0.55, 'rgba(255,20,10,0.12)');
  grad.addColorStop(1, 'rgba(200,0,0,0.85)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
