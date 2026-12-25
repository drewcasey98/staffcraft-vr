import * as THREE from 'three';
import type { Ability, Group } from './abilities';

/**
 * The power wheel: the fast way to change powers, built for bare hands.
 *
 * Close your left hand into a fist (or squeeze the left grip) and the wheel
 * opens around it. It stays where it opened; move the fist toward a power and
 * open the hand to take it. Nothing has to be touched or pinched precisely:
 * only the direction you moved in matters, so it works with shaky tracking and
 * soon becomes muscle memory ("Ember is up, Tidal Wave is down and right").
 *
 * With the elements there is a small inner ring too: a short move picks the
 * element (up fire, right water, down earth, left air), a longer one picks a
 * move. The slot at the bottom opens the game menu.
 *
 * For bare hands the flame in the middle is a way through: punch the fist
 * straight forward and the wheel gives way to the flamethrower (see XRInput).
 */
export interface WheelCallbacks {
  select(group: number, item: number): void;
  group(g: number): void;
  menu(): void;
  /** A soft click as the highlight moves. */
  tick(): void;
}

type Hover = { kind: 'item'; i: number } | { kind: 'group'; g: number } | { kind: 'menu' } | null;

const CELL = 128, COLS = 8;
const R_DEAD = 0.024, R_INNER = 0.064, R_ITEMS = 0.112, R_GROUPS = 0.043;
/** How far apart the powers sit: a twelfth of the circle each, or closer when there are more of them than that leaves room for (the bottom is the menu's). */
const stepOf = (n: number) => Math.min(Math.PI / 6, (Math.PI * 11) / 6 / n);
const PER_GROUP = 12, GROUP_CELLS = 48, MENU_CELL = 56, FIRE_CELL = 57;

function shade(hex: string, k: number) {
  const c = new THREE.Color(hex).multiplyScalar(k);
  return `rgb(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)})`;
}

/** A white pictogram for a kind of power, drawn around (0,0) to fit a circle of radius `r`. */
export function icon(g: CanvasRenderingContext2D, key: string, r: number) {
  const line = (...p: number[]) => { g.beginPath(); g.moveTo(p[0] * r, p[1] * r); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] * r, p[i + 1] * r); g.stroke(); };
  const poly = (...p: number[]) => { g.beginPath(); g.moveTo(p[0] * r, p[1] * r); for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] * r, p[i + 1] * r); g.closePath(); g.fill(); };
  const circle = (x: number, y: number, rad: number, fill = true) => { g.beginPath(); g.arc(x * r, y * r, rad * r, 0, Math.PI * 2); if (fill) g.fill(); else g.stroke(); };
  const arc = (x: number, y: number, rad: number, a0: number, a1: number) => { g.beginPath(); g.arc(x * r, y * r, rad * r, a0, a1); g.stroke(); };
  const flame = (s: number, ox = 0, oy = 0) => {
    g.beginPath();
    g.moveTo((ox + 0) * r, (oy - 0.95 * s) * r);
    g.bezierCurveTo((ox + 0.75 * s) * r, (oy - 0.15 * s) * r, (ox + 0.7 * s) * r, (oy + 0.85 * s) * r, ox * r, (oy + 0.85 * s) * r);
    g.bezierCurveTo((ox - 0.7 * s) * r, (oy + 0.85 * s) * r, (ox - 0.6 * s) * r, (oy + 0.1 * s) * r, (ox - 0.25 * s) * r, (oy - 0.2 * s) * r);
    g.bezierCurveTo((ox - 0.1 * s) * r, (oy + 0.1 * s) * r, (ox + 0.05 * s) * r, (oy - 0.3 * s) * r, ox * r, (oy - 0.95 * s) * r);
    g.fill();
  };
  g.lineWidth = r * 0.15;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  switch (key) {
    case 'bolt': circle(0.38, 0, 0.36); line(-0.9, 0, -0.2, 0); line(-0.75, -0.4, -0.1, -0.3); line(-0.75, 0.4, -0.1, 0.3); break;
    case 'stream': for (const k of [-1, 0, 1]) { g.beginPath(); g.moveTo(-0.85 * r, 0); g.bezierCurveTo(-0.3 * r, k * 0.1 * r, 0.2 * r, k * 0.75 * r, 0.9 * r, k * 0.62 * r); g.stroke(); } break;
    case 'slash': g.beginPath(); g.arc(-0.35 * r, 0.35 * r, 1.05 * r, -1.35, 0.3); g.arc(-0.75 * r, 0.75 * r, 1.35 * r, 0.1, -1.1, true); g.closePath(); g.fill(); break;
    case 'wave': line(-0.95, 0.6, 0.95, 0.6); poly(-0.85, 0.6, -0.6, 0.05, -0.4, 0.6); poly(-0.35, 0.6, -0.02, -0.4, 0.22, 0.6); poly(0.25, 0.6, 0.62, -0.85, 0.9, 0.6); break;
    case 'wall': g.lineWidth = r * 0.11; g.strokeRect(-0.8 * r, -0.6 * r, 1.6 * r, 1.25 * r); line(-0.8, -0.18, 0.8, -0.18); line(-0.8, 0.24, 0.8, 0.24); line(-0.2, -0.6, -0.2, -0.18); line(0.3, -0.18, 0.3, 0.24); line(-0.3, 0.24, -0.3, 0.65); line(0.4, -0.6, 0.4, -0.18); break;
    case 'zone': g.save(); g.scale(1, 0.35); circle(0, 2.1, 0.8, false); g.restore(); line(0, 0.6, 0, -0.75); line(-0.38, -0.38, 0, -0.85, 0.38, -0.38); line(-0.45, 0.45, -0.45, -0.05); line(0.45, 0.45, 0.45, -0.05); break;
    case 'nova': circle(0, 0, 0.3); for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; line(Math.cos(a) * 0.55, Math.sin(a) * 0.55, Math.cos(a) * 0.92, Math.sin(a) * 0.92); } break;
    case 'hurl': poly(-0.1, -0.2, 0.45, -0.5, 0.9, -0.1, 0.8, 0.5, 0.25, 0.7, -0.2, 0.35); arc(-0.1, 0.2, 0.8, 3.4, 4.6); line(-0.5, -0.72, -0.12, -0.6, -0.38, -0.3); break;
    case 'vortex': g.lineWidth = r * 0.13; for (let i = 0; i < 4; i++) { g.save(); g.translate((i % 2 ? 0.08 : -0.08) * r, (-0.7 + i * 0.45) * r); g.scale(1, 0.32); g.beginPath(); g.arc(0, 0, (0.9 - i * 0.22) * r, 0.4, Math.PI * 2 - 0.2); g.stroke(); g.restore(); } break;
    case 'rain': for (const [x, y] of [[-0.55, 0.1], [0.05, 0.5], [0.6, 0]]) { line(x + 0.3, y - 0.85, x + 0.05, y - 0.15); circle(x, y, 0.2); } break;
    case 'shield': g.beginPath(); g.moveTo(0, -0.9 * r); g.lineTo(0.75 * r, -0.6 * r); g.bezierCurveTo(0.75 * r, 0.3 * r, 0.4 * r, 0.7 * r, 0, 0.95 * r); g.bezierCurveTo(-0.4 * r, 0.7 * r, -0.75 * r, 0.3 * r, -0.75 * r, -0.6 * r); g.closePath(); g.stroke(); line(0, -0.45, 0, 0.45); line(-0.35, -0.1, 0.35, -0.1); break;
    case 'ride': g.beginPath(); g.moveTo(-0.95 * r, 0.75 * r); g.quadraticCurveTo(0.1 * r, 0.75 * r, 0.35 * r, 0.1 * r); g.quadraticCurveTo(0.55 * r, -0.45 * r, 0.95 * r, -0.2 * r); g.stroke(); line(-0.35, 0.25, 0.3, -0.3); circle(-0.1, -0.55, 0.22); break;
    case 'fly': line(0, 0.8, 0, -0.7); line(-0.4, -0.3, 0, -0.8, 0.4, -0.3); g.beginPath(); g.moveTo(-0.2 * r, 0.3 * r); g.quadraticCurveTo(-0.7 * r, 0.1 * r, -0.95 * r, -0.4 * r); g.stroke(); g.beginPath(); g.moveTo(0.2 * r, 0.3 * r); g.quadraticCurveTo(0.7 * r, 0.1 * r, 0.95 * r, -0.4 * r); g.stroke(); break;
    case 'lightning': case 'storm': poly(0.25, -0.95, -0.55, 0.12, -0.05, 0.12, -0.3, 0.95, 0.6, -0.2, 0.08, -0.2); break;
    case 'pull': circle(0, 0, 0.2); for (let i = 0; i < 4; i++) { const a = (i / 4) * 6.283 + 0.785, c = Math.cos(a), s = Math.sin(a); line(c * 0.95, s * 0.95, c * 0.42, s * 0.42); line(c * 0.42 + s * 0.22 + c * 0.2, s * 0.42 - c * 0.22 + s * 0.2, c * 0.42, s * 0.42, c * 0.42 - s * 0.22 + c * 0.2, s * 0.42 + c * 0.22 + s * 0.2); } break;
    case 'fire': flame(1); break;
    case 'water': g.beginPath(); g.moveTo(0, -0.95 * r); g.bezierCurveTo(0.2 * r, -0.4 * r, 0.7 * r, 0, 0.7 * r, 0.35 * r); g.arc(0, 0.3 * r, 0.7 * r, 0.05, Math.PI - 0.05); g.bezierCurveTo(-0.7 * r, 0, -0.2 * r, -0.4 * r, 0, -0.95 * r); g.fill(); break;
    case 'earth': poly(-0.95, 0.7, -0.3, -0.5, 0.0, 0.0, 0.35, -0.8, 0.95, 0.7); break;
    case 'air': for (const [y, w] of [[-0.45, 0.6], [0, 0.85], [0.45, 0.5]]) { g.beginPath(); g.moveTo(-0.85 * r, y * r); g.lineTo((w - 0.3) * r, y * r); g.arc((w - 0.3) * r, (y - 0.2) * r, 0.2 * r, Math.PI / 2, -Math.PI * 0.9, true); g.stroke(); } break;
    case 'force': circle(-0.6, 0, 0.16); for (let i = 0; i < 3; i++) arc(-0.6, 0, 0.5 + i * 0.4, -0.9, 0.9); break;
    case 'grasp': circle(0, 0.35, 0.38); for (const [x, y] of [[-0.48, -0.25], [-0.17, -0.55], [0.17, -0.55], [0.48, -0.25]]) line(x * 0.75, 0.15, x, y - 0.25); break;
    case 'cut': g.lineWidth = r * 0.11; g.strokeRect(-0.6 * r, -0.6 * r, 1.2 * r, 1.2 * r); g.lineWidth = r * 0.2; line(-0.95, 0.75, 0.95, -0.75); break;
    case 'beam': circle(-0.7, 0, 0.22); poly(-0.6, -0.1, 0.95, -0.4, 0.95, 0.4, -0.6, 0.1); break;
    case 'void': circle(0, 0, 0.36, false); arc(0, 0, 0.72, 0.3, 2.6); arc(0, 0, 0.72, 3.5, 5.7); circle(0, 0, 0.12); break;
    case 'meteor': circle(-0.3, 0.35, 0.42); line(0.1, 0.0, 0.85, -0.75); line(0.2, 0.4, 0.95, -0.2); line(-0.25, -0.2, 0.4, -0.9); break;
    case 'ice': for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI, c = Math.cos(a), s = Math.sin(a); line(-c * 0.9, -s * 0.9, c * 0.9, s * 0.9); for (const k of [-1, 1]) { line(k * c * 0.55 - s * 0.22 + k * c * 0.2, k * s * 0.55 + c * 0.22 + k * s * 0.2, k * c * 0.55, k * s * 0.55, k * c * 0.55 + s * 0.22 + k * c * 0.2, k * s * 0.55 - c * 0.22 + k * s * 0.2); } } break;
    case 'time': circle(0, 0, 0.82, false); line(0, -0.5, 0, 0, 0.35, 0.2); break;
    case 'mend': circle(0, 0, 0.85, false); line(0, -0.5, 0, 0.5); line(-0.5, 0, 0.5, 0); break;
    case 'menu': for (const y of [-0.45, 0, 0.45]) line(-0.6, y, 0.6, y); break;
    default: circle(0, 0, 0.5);
  }
}

/** One round token: dark glass with a coloured rim and its pictogram. */
function medallion(g: CanvasRenderingContext2D, cell: number, color: string, key: string) {
  const x = (cell % COLS) * CELL + CELL / 2, y = Math.floor(cell / COLS) * CELL + CELL / 2, r = CELL * 0.43;
  g.save();
  g.translate(x, y);
  const grad = g.createRadialGradient(0, -r * 0.3, r * 0.1, 0, 0, r);
  grad.addColorStop(0, shade(color, 0.5));
  grad.addColorStop(0.7, shade(color, 0.2));
  grad.addColorStop(1, 'rgb(8,10,16)');
  g.fillStyle = grad;
  g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
  g.lineWidth = 5; g.strokeStyle = color;
  g.beginPath(); g.arc(0, 0, r - 2.5, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,0.45)';
  g.beginPath(); g.arc(0, 0, r - 7, -2.6, -0.5); g.stroke();
  g.shadowColor = color; g.shadowBlur = 12;
  g.fillStyle = g.strokeStyle = '#ffffff';
  icon(g, key, r * 0.52);
  g.restore();
}

function setCell(mesh: THREE.Mesh, cell: number) {
  const cx = cell % COLS, cy = Math.floor(cell / COLS);
  const u0 = cx / COLS, u1 = (cx + 1) / COLS, v1 = 1 - cy / COLS, v0 = 1 - (cy + 1) / COLS;
  const uv = mesh.geometry.attributes.uv as THREE.BufferAttribute;
  uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
  uv.needsUpdate = true;
}

export class Wheel {
  /** Add this to the player rig: the wheel is placed in the rig's coordinates so it stays put while you fly. */
  readonly group = new THREE.Group();
  isOpen = false;
  /** How far the fist has been punched toward fire, 0 to 1; null when that is not how fire is made. */
  fire: number | null = null;
  private groups: Group[] = [];
  private atlas: THREE.CanvasTexture;
  private atlasCanvas = document.createElement('canvas');
  private mat: THREE.MeshBasicMaterial;
  private slots: THREE.Mesh[] = [];
  private petals: THREE.Mesh[] = [];
  private menuSlot: THREE.Mesh;
  private fireSlot: THREE.Mesh;
  private halo: THREE.Mesh;
  private mark: THREE.Mesh;
  private cursor: THREE.Mesh;
  private back: THREE.Mesh;
  private label: THREE.Mesh;
  private labelCanvas = document.createElement('canvas');
  private labelTex: THREE.CanvasTexture;
  private labelKey = '';
  private shown = 0;
  private equipped = { g: 0, i: 0 };
  private hover: Hover = null;
  private dwell = 0;
  private openT = 0;
  private closing = 0;
  private pulse = 0;
  private local = new THREE.Vector3();

  constructor(private cb: WheelCallbacks) {
    this.atlasCanvas.width = this.atlasCanvas.height = CELL * COLS;
    this.atlas = new THREE.CanvasTexture(this.atlasCanvas);
    this.atlas.colorSpace = THREE.SRGBColorSpace;
    this.atlas.anisotropy = 4;
    const overlay = { transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false } as const;
    this.mat = new THREE.MeshBasicMaterial({ map: this.atlas, ...overlay });
    const plane = () => new THREE.PlaneGeometry(1, 1);

    // the plate behind everything: a dark ring so the tokens read against a bright sky
    const bc = document.createElement('canvas');
    bc.width = bc.height = 512;
    const g = bc.getContext('2d')!;
    const R = 256, px = (m: number) => (m / 0.165) * R;
    const grad = g.createRadialGradient(R, R, px(R_DEAD), R, R, px(0.165));
    grad.addColorStop(0, 'rgba(10,14,24,0.0)');
    grad.addColorStop(0.08, 'rgba(10,14,24,0.5)');
    grad.addColorStop(0.82, 'rgba(8,11,20,0.62)');
    grad.addColorStop(0.9, 'rgba(8,11,20,0.5)');
    grad.addColorStop(1, 'rgba(8,11,20,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(255,255,255,0.16)';
    g.lineWidth = 2;
    for (const m of [R_INNER, 0.152]) { g.beginPath(); g.arc(R, R, px(m), 0, Math.PI * 2); g.stroke(); }
    const bt = new THREE.CanvasTexture(bc);
    bt.colorSpace = THREE.SRGBColorSpace;
    this.back = new THREE.Mesh(plane(), new THREE.MeshBasicMaterial({ map: bt, ...overlay }));
    this.back.scale.setScalar(0.33);
    this.back.renderOrder = 20;

    // a glow behind the token you are pointing at, and a thin ring around the one you already hold
    const dot = (ring: boolean) => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const d = c.getContext('2d')!;
      if (ring) { d.strokeStyle = '#fff'; d.lineWidth = 5; d.beginPath(); d.arc(64, 64, 58, 0, Math.PI * 2); d.stroke(); }
      else {
        const gr = d.createRadialGradient(64, 64, 20, 64, 64, 64);
        gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.4)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        d.fillStyle = gr; d.fillRect(0, 0, 128, 128);
      }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    this.halo = new THREE.Mesh(plane(), new THREE.MeshBasicMaterial({ map: dot(false), blending: THREE.AdditiveBlending, ...overlay }));
    this.halo.renderOrder = 21;
    this.mark = new THREE.Mesh(plane(), new THREE.MeshBasicMaterial({ map: dot(true), opacity: 0.9, ...overlay }));
    this.mark.renderOrder = 23;
    this.cursor = new THREE.Mesh(new THREE.CircleGeometry(0.006, 16), new THREE.MeshBasicMaterial({ color: '#ffffff', opacity: 0.95, ...overlay }));
    this.cursor.renderOrder = 24;

    for (let i = 0; i < PER_GROUP; i++) {
      const m = new THREE.Mesh(plane(), this.mat);
      m.renderOrder = 22;
      this.slots.push(m);
    }
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(plane(), this.mat);
      m.renderOrder = 22;
      const a = (i * Math.PI) / 2;
      m.position.set(Math.sin(a) * R_GROUPS, Math.cos(a) * R_GROUPS, 0.001);
      setCell(m, GROUP_CELLS + i);
      this.petals.push(m);
    }
    this.menuSlot = new THREE.Mesh(plane(), this.mat);
    this.menuSlot.renderOrder = 22;
    this.menuSlot.position.set(0, -R_ITEMS, 0.001);
    setCell(this.menuSlot, MENU_CELL);
    this.fireSlot = new THREE.Mesh(plane(), new THREE.MeshBasicMaterial({ map: this.atlas, ...overlay }));
    this.fireSlot.renderOrder = 22;
    this.fireSlot.scale.setScalar(0.034);
    this.fireSlot.visible = false;
    setCell(this.fireSlot, FIRE_CELL);

    this.labelCanvas.width = 512; this.labelCanvas.height = 144;
    this.labelTex = new THREE.CanvasTexture(this.labelCanvas);
    this.labelTex.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Mesh(plane(), new THREE.MeshBasicMaterial({ map: this.labelTex, ...overlay }));
    this.label.scale.set(0.3, 0.3 * (144 / 512), 1);
    this.label.position.set(0, 0.215, 0);
    this.label.renderOrder = 22;

    this.group.add(this.back, this.halo, this.mark, ...this.slots, ...this.petals, this.menuSlot, this.fireSlot, this.label, this.cursor);
    this.group.visible = false;
  }

  /** Draws every token for a set of powers. Call when the loadout changes. */
  setLoadout(groups: Group[]) {
    this.groups = groups;
    const g = this.atlasCanvas.getContext('2d')!;
    g.clearRect(0, 0, this.atlasCanvas.width, this.atlasCanvas.height);
    groups.forEach((grp, gi) => {
      grp.items.slice(0, PER_GROUP).forEach((it, i) => medallion(g, gi * PER_GROUP + i, it.color, Wheel.iconOf(it)));
      medallion(g, GROUP_CELLS + gi, grp.color, grp.glyph);
    });
    medallion(g, MENU_CELL, '#cfd6e6', 'menu');
    medallion(g, FIRE_CELL, '#ff8a3a', 'fire');
    this.atlas.needsUpdate = true;
    this.shown = -1;
  }

  static iconOf(a: Ability) { return a.move ? a.move.kind : a.glyph; }

  private angleOf(i: number, n: number) { const step = stepOf(n); return -(n * step) / 2 + step * (i + 0.5); }

  private show(g: number) {
    if (g === this.shown) return;
    this.shown = g;
    const items = this.groups[g].items;
    this.slots.forEach((m, i) => {
      m.visible = i < items.length;
      if (!m.visible) return;
      const a = this.angleOf(i, items.length);
      m.position.set(Math.sin(a) * R_ITEMS, Math.cos(a) * R_ITEMS, 0.001);
      setCell(m, g * PER_GROUP + i);
    });
    this.pulse = 1;
  }

  /** Opens the wheel at `at` (in the rig's coordinates), turned to face `head` (a point in the world). */
  open(at: THREE.Vector3, head: THREE.Vector3, g: number, i: number) {
    this.equipped = { g, i };
    this.group.position.copy(at);
    this.group.updateWorldMatrix(true, false);
    this.group.lookAt(head.x, head.y, head.z);
    this.group.visible = true;
    this.isOpen = true;
    this.openT = 0;
    this.closing = 0;
    this.fire = null;
    this.fireSlot.visible = false;
    this.hover = null;
    this.dwell = 0;
    this.shown = -1;
    this.show(g);
    for (const p of this.petals) p.visible = this.groups.length > 1;
    this.paintLabel();
    this.cb.tick();
  }

  private same(a: Hover, b: Hover) {
    if (!a || !b) return a === b;
    if (a.kind !== b.kind) return false;
    return a.kind === 'item' ? a.i === (b as { i: number }).i : a.kind === 'group' ? a.g === (b as { g: number }).g : true;
  }

  private pick(x: number, y: number): Hover {
    const r = Math.hypot(x, y);
    if (r < R_DEAD) return null;
    const ang = Math.atan2(x, y); // 0 is up, growing clockwise
    const many = this.groups.length > 1;
    // a little stickiness, so the highlight does not flicker on a boundary
    const sticky = (centre: number, half: number) => { let d = Math.abs(ang - centre); if (d > Math.PI) d = Math.PI * 2 - d; return d < half + 0.07; };
    const h = this.hover;
    if (many && r < R_INNER + (h?.kind === 'group' ? 0.008 : 0)) {
      if (h?.kind === 'group' && sticky((h.g * Math.PI) / 2 > Math.PI ? (h.g * Math.PI) / 2 - Math.PI * 2 : (h.g * Math.PI) / 2, Math.PI / 4)) return h;
      return { kind: 'group', g: ((Math.round(ang / (Math.PI / 2)) % 4) + 4) % 4 };
    }
    if (!many && r < R_INNER * 0.6) return null;
    const n = this.groups[this.shown].items.length, STEP = stepOf(n), span = n * STEP;
    if (h?.kind === 'item' && sticky(this.angleOf(h.i, n), STEP / 2)) return h;
    if (Math.abs(ang) >= span / 2) return { kind: 'menu' };
    return { kind: 'item', i: Math.min(n - 1, Math.max(0, Math.floor((ang + span / 2) / STEP))) };
  }

  /** Follow the hand (rig coordinates) while the wheel is held open. */
  track(hand: THREE.Vector3, dt: number) {
    if (!this.isOpen) return;
    if (this.fire !== null && !this.fireSlot.visible) { this.fireSlot.visible = true; this.paintLabel(); }
    this.group.updateMatrix();
    const l = this.local.copy(hand).applyMatrix4(new THREE.Matrix4().copy(this.group.matrix).invert());
    this.point(l.x, l.y, dt);
  }

  /** Point at a place on the wheel directly (metres from its middle): right and up are positive. */
  point(x: number, y: number, dt: number) {
    if (!this.isOpen) return;
    const reach = Math.hypot(x, y), lim = 0.16;
    this.cursor.position.set(reach > lim ? (x / reach) * lim : x, reach > lim ? (y / reach) * lim : y, 0.003);
    const h = this.pick(x, y);
    this.cursor.visible = this.fire === null || reach > R_DEAD * 0.7; // do not cover the flame in the middle
    if (!this.same(h, this.hover)) {
      this.hover = h;
      this.dwell = 0;
      this.paintLabel();
      if (h) this.cb.tick();
    } else this.dwell += dt;
    // resting on an element for a moment turns the outer ring to its moves, without letting go
    if (h?.kind === 'group' && h.g !== this.shown && this.dwell > 0.3) { this.show(h.g); this.cb.tick(); }
  }

  /** Let go. With `commit`, whatever is highlighted is chosen. */
  close(commit: boolean) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.closing = 0.14;
    const h = this.hover;
    if (!commit || !h) return;
    if (h.kind === 'item') this.cb.select(this.shown, h.i);
    else if (h.kind === 'group') this.cb.group(h.g);
    else this.cb.menu();
  }

  private paintLabel() {
    const h = this.hover, grp = this.groups[this.shown] ?? this.groups[0];
    let title: string, sub: string, color: string;
    if (!h) {
      const cur = this.groups[this.equipped.g]?.items[this.equipped.i];
      title = cur?.name ?? ''; color = cur?.color ?? '#fff';
      if (this.fire !== null) sub = this.groups.length > 1 ? 'Near: element.  Far: power.  Punch: fire' : 'Move: choose a power.  Punch forward: fire';
      else sub = this.groups.length > 1 ? 'Short move: element.  Long move: power' : 'Move toward a power, then let go';
    } else if (h.kind === 'item') { const it = grp.items[h.i]; title = it.name; sub = it.hint; color = it.color; }
    else if (h.kind === 'group') { const gg = this.groups[h.g]; title = gg.name; sub = gg.hint; color = gg.color; }
    else { title = 'Menu'; sub = 'Game modes, difficulty, rebuild'; color = '#cfd6e6'; }
    const key = title + '|' + sub;
    if (key === this.labelKey) return;
    this.labelKey = key;
    const c = this.labelCanvas, g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = 'rgba(8,11,20,0.72)';
    g.beginPath(); g.roundRect(6, 6, c.width - 12, c.height - 12, 28); g.fill();
    g.strokeStyle = color; g.lineWidth = 3;
    g.beginPath(); g.roundRect(6, 6, c.width - 12, c.height - 12, 28); g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.font = '700 50px Georgia, "Times New Roman", serif';
    g.shadowColor = color; g.shadowBlur = 14;
    g.fillText(title, c.width / 2, 54, c.width - 40);
    g.shadowBlur = 0;
    g.fillStyle = 'rgba(232,238,250,0.92)';
    g.font = '400 23px system-ui, sans-serif';
    g.fillText(sub, c.width / 2, 106, c.width - 36);
    this.labelTex.needsUpdate = true;
  }

  update(dt: number) {
    if (!this.group.visible) return;
    if (!this.isOpen) {
      this.closing -= dt;
      if (this.closing <= 0) { this.group.visible = false; return; }
      this.group.scale.setScalar(0.85 + 0.15 * (this.closing / 0.14));
      this.setOpacity(this.closing / 0.14);
      return;
    }
    this.openT = Math.min(1, this.openT + dt / 0.12);
    const e = 1 - (1 - this.openT) * (1 - this.openT);
    this.group.scale.setScalar(0.6 + 0.4 * e);
    this.setOpacity(e);
    this.pulse = Math.max(0, this.pulse - dt * 5);
    const h = this.hover, items = this.groups[this.shown].items;
    const grow = (m: THREE.Mesh, on: boolean, base: number) => { const want = base * (on ? 1.42 : 1) * (1 + this.pulse * 0.12); m.scale.setScalar(m.scale.x + (want - m.scale.x) * Math.min(1, dt * 22)); };
    this.slots.forEach((m, i) => { if (m.visible) grow(m, h?.kind === 'item' && h.i === i, 0.048); });
    this.petals.forEach((m, i) => grow(m, (h?.kind === 'group' && h.g === i) || (h?.kind !== 'group' && this.shown === i), 0.036));
    grow(this.menuSlot, h?.kind === 'menu', 0.044);
    const f = this.fire ?? 0;
    this.fireSlot.scale.setScalar(0.034 * (1 + f * 1.6));
    (this.fireSlot.material as THREE.MeshBasicMaterial).opacity = e * (0.75 + 0.25 * f);
    // the glow sits behind whatever is highlighted, in its colour
    const target = !h ? null : h.kind === 'item' ? this.slots[h.i] : h.kind === 'group' ? this.petals[h.g] : this.menuSlot;
    this.halo.visible = !!target;
    if (target) {
      this.halo.position.copy(target.position).setZ(0.0005);
      this.halo.scale.setScalar(target.scale.x * 1.75);
      (this.halo.material as THREE.MeshBasicMaterial).color.set(h!.kind === 'item' ? items[(h as { i: number }).i].color : h!.kind === 'group' ? this.groups[(h as { g: number }).g].color : '#cfd6e6');
    }
    const eq = this.equipped.g === this.shown ? this.slots[this.equipped.i] : null;
    this.mark.visible = !!eq && eq.visible;
    if (eq) { this.mark.position.copy(eq.position).setZ(0.002); this.mark.scale.setScalar(eq.scale.x * 1.12); }
  }

  private setOpacity(k: number) {
    this.mat.opacity = k;
    (this.back.material as THREE.MeshBasicMaterial).opacity = k;
    (this.fireSlot.material as THREE.MeshBasicMaterial).opacity = k;
    (this.label.material as THREE.MeshBasicMaterial).opacity = k;
    (this.mark.material as THREE.MeshBasicMaterial).opacity = 0.9 * k;
    (this.halo.material as THREE.MeshBasicMaterial).opacity = k;
  }
}
