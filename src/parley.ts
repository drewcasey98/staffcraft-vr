import * as THREE from 'three';
import type { Stage } from './stage';
import type { Aim } from './spells';

/**
 * Talking to somebody in the town. What they say hangs in the air beside them
 * with a few answers under it; point at one and pull the trigger (or pinch) to
 * give it. Nobody has to type or speak.
 */
export interface Reply { text: string; color?: string; off?: boolean; act: () => void }
const W = 1024, H = 720, WIDE = 1.25, TALL = WIDE * (H / W), ROW = 78, TOP = 300, MOST = 5;

export class Parley {
  open = false;
  /** Whoever is being spoken to: where their head is. */
  private at = new THREE.Vector3();
  private mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private pen: CanvasRenderingContext2D;
  private map: THREE.CanvasTexture;
  private name = '';
  private sub = '';
  private line = '';
  private replies: Reply[] = [];
  private hover = -1;
  private age = 0;
  private inv = new THREE.Matrix4();
  private o = new THREE.Vector3();
  private d = new THREE.Vector3();

  constructor(private stage: Stage) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    this.pen = c.getContext('2d')!;
    this.map = new THREE.CanvasTexture(c); this.map.colorSpace = THREE.SRGBColorSpace; this.map.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(WIDE, TALL), new THREE.MeshBasicMaterial({ map: this.map, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.mesh.visible = false; this.mesh.renderOrder = 44; this.mesh.frustumCulled = false;
    stage.scene.add(this.mesh);
  }

  /** `at`: the top of their head. It is followed for as long as the talk lasts. */
  say(name: string, sub: string, line: string, replies: Reply[], at: THREE.Vector3) {
    this.name = name; this.sub = sub; this.line = line; this.replies = replies.slice(0, MOST);
    this.at = at;
    if (!this.open) { this.age = 0; this.stage.fx.sfx.menuPage(); }
    this.open = this.mesh.visible = true;
    this.hover = -1;
    this.paint();
  }
  close() { this.open = this.mesh.visible = false; this.hover = -1; }

  /** Where a hand points. */
  point(aim: Aim | null) {
    if (!this.open) return;
    let hit = -1;
    if (aim && this.age > 0.35) {
      this.inv.copy(this.mesh.matrixWorld).invert();
      const o = this.o.copy(aim.origin).applyMatrix4(this.inv), d = this.d.copy(aim.dir).transformDirection(this.inv);
      if (Math.abs(d.z) > 1e-4) {
        const t = -o.z / d.z, x = (o.x + d.x * t) / WIDE + 0.5, y = (0.5 - (o.y + d.y * t) / TALL) * H;
        if (t > 0 && x > 0.03 && x < 0.97) { const i = Math.floor((y - TOP) / ROW); if (i >= 0 && i < this.replies.length && y - TOP - i * ROW < ROW - 8 && !this.replies[i].off) hit = i; }
      }
    }
    if (hit !== this.hover) { this.hover = hit; if (hit >= 0) { this.stage.fx.sfx.tick(); this.stage.onHaptic(0.2, 20); } this.paint(); }
  }
  /** The trigger was pulled. True if that was an answer. */
  click() {
    if (!this.open) return false;
    if (this.hover < 0) return this.age > 0.35 && this.aimed;
    const r = this.replies[this.hover];
    this.stage.fx.sfx.click(); this.stage.onHaptic(0.5, 40);
    this.age = 0;
    r.act();
    return true;
  }
  /** The hand points at the sheet, though not at an answer: a pull of the trigger is not a spell. */
  private aimed = false;

  update(dt: number, aim: Aim | null) {
    if (!this.open) return;
    this.age += dt;
    const head = this.stage.head, m = this.mesh;
    // beside them, on the side that is nearer the middle of what the player sees, and turned to the player
    this.d.set(head.x - this.at.x, 0, head.z - this.at.z);
    const far = this.d.length();
    if (far > 7) { this.close(); return; }
    this.d.normalize();
    m.position.set(this.at.x + this.d.z * 0.62 + this.d.x * 0.3, Math.max(this.at.y - 0.05, head.y - 0.1), this.at.z - this.d.x * 0.62 + this.d.z * 0.3);
    m.rotation.set(0, Math.atan2(head.x - m.position.x, head.z - m.position.z), 0);
    m.updateMatrixWorld(true);
    this.aimed = false;
    if (aim) { this.inv.copy(m.matrixWorld).invert(); const o = this.o.copy(aim.origin).applyMatrix4(this.inv), d = this.d.copy(aim.dir).transformDirection(this.inv), t = Math.abs(d.z) > 1e-4 ? -o.z / d.z : -1; this.aimed = t > 0 && Math.abs(o.x + d.x * t) < WIDE / 2 && Math.abs(o.y + d.y * t) < TALL / 2; }
    this.point(aim);
  }

  private paint() {
    const g = this.pen;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(18,15,26,0.9)'; g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, 36); g.fill();
    g.strokeStyle = '#ffd98a'; g.lineWidth = 4; g.stroke();
    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.font = '400 58px Marcellus, serif'; g.fillStyle = '#ffd98a'; g.fillText(this.name, 44, 84, W - 88);
    g.font = '500 30px Barlow, system-ui, sans-serif'; g.fillStyle = '#c9bda4'; g.fillText(this.sub, 44, 126, W - 88);
    // what they say, in as many lines as it takes (three at most)
    g.font = '500 38px Barlow, system-ui, sans-serif'; g.fillStyle = '#fff4dc';
    const words = this.line.split(' '), lines: string[] = [];
    let cur = '';
    for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (g.measureText(t).width > W - 96 && cur) { lines.push(cur); cur = w; } else cur = t; }
    if (cur) lines.push(cur);
    lines.slice(0, 3).forEach((l, i) => g.fillText(l, 44, 184 + i * 46));
    this.replies.forEach((r, i) => {
      const y = TOP + i * ROW, on = i === this.hover, c = r.color ?? '#8fe0ff';
      g.fillStyle = r.off ? 'rgba(255,255,255,0.04)' : on ? c : 'rgba(255,255,255,0.09)'; g.beginPath(); g.roundRect(36, y, W - 72, ROW - 10, 20); g.fill();
      if (!on && !r.off) { g.strokeStyle = c; g.lineWidth = 2.5; g.stroke(); }
      g.font = '600 36px Barlow, system-ui, sans-serif'; g.fillStyle = r.off ? '#7d7788' : on ? '#141018' : '#ffffff'; g.fillText(r.text, 64, y + 47, W - 128);
    });
    this.map.needsUpdate = true;
  }
}
