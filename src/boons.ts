import * as THREE from 'three';
import type { Stage } from './stage';
import type { Aim } from './spells';

/**
 * Upgrades. After each wave three are offered on cards that hang in the air:
 * point at one and pinch. They last until the battle ends and can be taken
 * again to make them stronger. The rest of the game asks `boons.n(id)` how many
 * of something the player has.
 */
export type BoonId = 'edge' | 'heart' | 'moment' | 'glow' | 'mend' | 'sky' | 'ember' | 'hide' | 'quick' | 'wide' | 'wind' | 'breaker' | 'giant' | 'thirst' | 'crush' | 'burst' | 'ward' | 'mason' | 'lift';

export interface Boon { id: BoonId; name: string; text: string; color: string; max: number; glyph: string; only?: 'defend'; soft?: true; outdoors?: true }

/** `soft` ones heal, and are never offered on Nightmare. */
export const BOONS: Boon[] = [
  { id: 'edge', name: 'Keen Edge', text: 'Everything you do hurts them 20% more.', color: '#ff7a5a', max: 5, glyph: 'blade' },
  { id: 'heart', name: 'Stout Heart', text: '25 more health, and 25 back right now.', color: '#ff5a7a', max: 4, glyph: 'heart' },
  { id: 'moment', name: 'Long Moment', text: 'The gold ring for a perfect counter lasts longer.', color: '#ffe07a', max: 3, glyph: 'hourglass' },
  { id: 'glow', name: 'Afterglow', text: 'Focus from a perfect counter lasts 4 seconds longer.', color: '#ffd24a', max: 3, glyph: 'sun' },
  { id: 'mend', name: 'Mending', text: 'Get 45 health back.', color: '#7aff9a', max: 99, glyph: 'cross', soft: true },
  { id: 'sky', name: 'The Sky Answers', text: 'Perfect counters call lightning down on whoever is nearest.', color: '#b8a0ff', max: 3, glyph: 'bolt' },
  { id: 'ember', name: 'Embers', text: 'Your hits often set them alight.', color: '#ff9a3a', max: 3, glyph: 'flame' },
  { id: 'hide', name: 'Thick Skin', text: 'Everything hurts you 15% less.', color: '#c8a070', max: 4, glyph: 'shield' },
  { id: 'quick', name: 'Quick Hands', text: 'Powers are ready again 25% sooner.', color: '#7ae0ff', max: 3, glyph: 'chevrons' },
  { id: 'wide', name: 'Wide Ruin', text: 'Your blasts reach 18% further.', color: '#ffb04a', max: 3, glyph: 'waves' },
  { id: 'wind', name: 'Second Wind', text: 'When you would fall, stand up again. Once.', color: '#9fe39a', max: 1, glyph: 'rise' },
  { id: 'breaker', name: 'Plate Breaker', text: 'Armor cracks 60% faster.', color: '#d8d0c0', max: 2, glyph: 'hammer' },
  { id: 'giant', name: 'Giant Slayer', text: 'Brutes and bosses take 30% more.', color: '#ff6a3a', max: 3, glyph: 'crown' },
  { id: 'thirst', name: 'Stone Thirst', text: 'Each enemy that falls gives you 6 health.', color: '#ff5a5a', max: 3, glyph: 'drop', soft: true },
  { id: 'crush', name: 'No Mercy', text: 'Reeling and frozen enemies take half again as much.', color: '#ffc87a', max: 2, glyph: 'ring' },
  { id: 'burst', name: 'Chain Ruin', text: 'Enemies burst when they fall, and hurt the others.', color: '#ff8a4a', max: 2, glyph: 'star' },
  { id: 'ward', name: 'Guardian Light', text: 'A light circles you and takes one hit for you. It comes back.', color: '#a8e8ff', max: 2, glyph: 'orbit' },
  { id: 'lift', name: 'Light Feet', text: 'You can fly 40% longer before you have to land.', color: '#bfe9ff', max: 3, glyph: 'feather', outdoors: true },
  { id: 'mason', name: 'Night Masons', text: 'The town is rebuilt before the next wave.', color: '#e0c080', max: 99, glyph: 'house', only: 'defend' },
];

const W = 512, H = 700, PW = 0.56, PH = PW * (H / W);

/** The little picture for an upgrade, drawn around a point. */
export function glyph(g: CanvasRenderingContext2D, kind: string, x: number, y: number, r: number, color: string) {
  g.save(); g.translate(x, y); g.strokeStyle = color; g.fillStyle = color; g.lineWidth = r * 0.12; g.lineJoin = g.lineCap = 'round';
  g.beginPath();
  if (kind === 'blade') { g.moveTo(-r * 0.7, r * 0.7); g.lineTo(r * 0.55, -r * 0.55); g.lineTo(r * 0.78, -r * 0.78); g.moveTo(-r * 0.6, r * 0.15); g.lineTo(-r * 0.15, r * 0.6); g.stroke(); g.beginPath(); g.moveTo(-r * 0.3, r * 0.1); g.lineTo(r * 0.8, -r * 0.8); g.lineTo(-r * 0.1, r * 0.3); g.closePath(); g.fill(); }
  else if (kind === 'heart') { g.moveTo(0, r * 0.75); g.bezierCurveTo(-r * 1.3, -r * 0.1, -r * 0.6, -r, 0, -r * 0.35); g.bezierCurveTo(r * 0.6, -r, r * 1.3, -r * 0.1, 0, r * 0.75); g.fill(); }
  else if (kind === 'ring') { g.arc(0, 0, r * 0.75, 0, 7); g.stroke(); g.beginPath(); g.arc(0, 0, r * 0.32, 0, 7); g.fill(); }
  else if (kind === 'sun') { g.arc(0, 0, r * 0.38, 0, 7); g.fill(); g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.moveTo(Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58); g.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9); } g.stroke(); }
  else if (kind === 'bolt') { g.moveTo(r * 0.2, -r * 0.9); g.lineTo(-r * 0.45, r * 0.1); g.lineTo(0, r * 0.1); g.lineTo(-r * 0.2, r * 0.9); g.lineTo(r * 0.5, -r * 0.15); g.lineTo(r * 0.05, -r * 0.15); g.closePath(); g.fill(); }
  else if (kind === 'flame') { g.moveTo(0, -r * 0.95); g.bezierCurveTo(r * 0.9, -r * 0.1, r * 0.75, r * 0.9, 0, r * 0.85); g.bezierCurveTo(-r * 0.8, r * 0.9, -r * 0.7, r * 0.05, -r * 0.3, -r * 0.2); g.bezierCurveTo(-r * 0.2, 0, -r * 0.05, -r * 0.3, 0, -r * 0.95); g.fill(); }
  else if (kind === 'shield') { g.moveTo(0, -r * 0.85); g.lineTo(r * 0.7, -r * 0.55); g.bezierCurveTo(r * 0.7, r * 0.3, r * 0.4, r * 0.65, 0, r * 0.9); g.bezierCurveTo(-r * 0.4, r * 0.65, -r * 0.7, r * 0.3, -r * 0.7, -r * 0.55); g.closePath(); g.fill(); }
  else if (kind === 'wind') { for (const [yy, l] of [[-0.45, 0.6], [0, 0.95], [0.45, 0.5]]) { g.moveTo(-r * 0.8, r * yy); g.lineTo(r * l * 0.6, r * yy); g.arc(r * l * 0.6, r * (yy - 0.17), r * 0.17, Math.PI / 2, -Math.PI, true); } g.stroke(); }
  else if (kind === 'house') { g.moveTo(-r * 0.85, 0); g.lineTo(0, -r * 0.8); g.lineTo(r * 0.85, 0); g.closePath(); g.fill(); g.fillRect(-r * 0.6, r * 0.05, r * 1.2, r * 0.75); }
  else if (kind === 'fist') { g.beginPath(); g.roundRect(-r * 0.8, -r * 0.6, r * 1.6, r * 1.15, r * 0.3); g.fill(); g.fillRect(-r * 0.5, r * 0.5, r, r * 0.45); g.globalCompositeOperation = 'destination-out'; g.lineWidth = r * 0.12; g.beginPath(); for (const x0 of [-0.4, 0, 0.4]) { g.moveTo(r * x0, -r * 0.55); g.lineTo(r * x0, 0); } g.stroke(); g.globalCompositeOperation = 'source-over'; }
  else if (kind === 'hourglass') { g.moveTo(-r * 0.6, -r * 0.8); g.lineTo(r * 0.6, -r * 0.8); g.lineTo(-r * 0.6, r * 0.8); g.lineTo(r * 0.6, r * 0.8); g.closePath(); g.stroke(); g.beginPath(); g.moveTo(0, r * 0.1); g.lineTo(r * 0.42, r * 0.72); g.lineTo(-r * 0.42, r * 0.72); g.closePath(); g.fill(); }
  else if (kind === 'cross') { g.fillRect(-r * 0.24, -r * 0.8, r * 0.48, r * 1.6); g.fillRect(-r * 0.8, -r * 0.24, r * 1.6, r * 0.48); }
  else if (kind === 'chevrons') { g.lineWidth = r * 0.24; for (const x0 of [-0.65, -0.1, 0.45]) { g.moveTo(r * x0, -r * 0.6); g.lineTo(r * (x0 + 0.4), 0); g.lineTo(r * x0, r * 0.6); } g.stroke(); }
  else if (kind === 'waves') { g.arc(0, 0, r * 0.2, 0, 7); g.fill(); for (const k of [0.5, 0.85]) for (const a of [-0.6, Math.PI - 0.6]) { g.beginPath(); g.arc(0, 0, r * k, a, a + 1.2); g.stroke(); } }
  else if (kind === 'rise') { g.moveTo(0, -r * 0.85); g.lineTo(r * 0.7, -r * 0.05); g.lineTo(r * 0.27, -r * 0.05); g.lineTo(r * 0.27, r * 0.8); g.lineTo(-r * 0.27, r * 0.8); g.lineTo(-r * 0.27, -r * 0.05); g.lineTo(-r * 0.7, -r * 0.05); g.closePath(); g.fill(); }
  else if (kind === 'hammer') { g.rotate(0.6); g.fillRect(-r * 0.7, -r * 0.8, r * 1.4, r * 0.6); g.fillRect(-r * 0.13, -r * 0.25, r * 0.26, r * 1.15); }
  else if (kind === 'crown') { g.moveTo(-r * 0.75, r * 0.65); g.lineTo(-r * 0.85, -r * 0.5); g.lineTo(-r * 0.4, 0); g.lineTo(0, -r * 0.75); g.lineTo(r * 0.4, 0); g.lineTo(r * 0.85, -r * 0.5); g.lineTo(r * 0.75, r * 0.65); g.closePath(); g.fill(); }
  else if (kind === 'drop') { g.moveTo(0, -r * 0.9); g.bezierCurveTo(r * 0.35, -r * 0.3, r * 0.65, 0, r * 0.65, r * 0.3); g.arc(0, r * 0.3, r * 0.65, 0, Math.PI); g.bezierCurveTo(-r * 0.65, 0, -r * 0.35, -r * 0.3, 0, -r * 0.9); g.fill(); }
  else if (kind === 'star') { for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, k = i % 2 ? 0.42 : 0.92; g.lineTo(Math.cos(a) * r * k, Math.sin(a) * r * k); } g.closePath(); g.fill(); }
  else if (kind === 'orbit') { g.ellipse(0, 0, r * 0.9, r * 0.36, -0.5, 0, 7); g.stroke(); g.beginPath(); g.arc(0, 0, r * 0.28, 0, 7); g.fill(); g.beginPath(); g.arc(r * 0.72, -r * 0.5, r * 0.17, 0, 7); g.fill(); }
  else if (kind === 'feather') { g.moveTo(-r * 0.8, r * 0.85); g.lineTo(r * 0.3, -r * 0.3); g.stroke(); g.beginPath(); g.moveTo(-r * 0.45, r * 0.45); g.bezierCurveTo(-r * 0.7, -r * 0.4, 0, -r * 0.9, r * 0.85, -r * 0.85); g.bezierCurveTo(r * 0.85, 0, r * 0.4, r * 0.7, -r * 0.45, r * 0.45); g.fill(); }
  g.restore();
}

export class Boons {
  private have = new Map<BoonId, number>();
  /** True while the cards are up. */
  open = false;
  onPick: (b: Boon) => void = () => {};
  private group = new THREE.Group();
  private cards: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; boon: Boon; k: number }[] = [];
  private hover = -1;
  private age = 0;
  private closing = -1;
  private picked = -1;
  private inv = new THREE.Matrix4();
  private o = new THREE.Vector3();
  private d = new THREE.Vector3();
  private orb: THREE.Mesh;
  /** Under the cards: what you have already. */
  private shelf: THREE.Mesh;
  private heldCanvas = document.createElement('canvas');
  private heldTex: THREE.CanvasTexture;
  private wardIn = 0;

  constructor(private stage: Stage) {
    this.group.visible = false;
    stage.scene.add(this.group);
    for (let i = 0; i < 3; i++) {
      const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
      const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }));
      mesh.renderOrder = 48;
      this.group.add(mesh);
      this.cards.push({ mesh, canvas, tex, boon: BOONS[0], k: 0 });
    }
    this.heldCanvas.width = 1280; this.heldCanvas.height = 330;
    this.heldTex = new THREE.CanvasTexture(this.heldCanvas); this.heldTex.colorSpace = THREE.SRGBColorSpace; this.heldTex.anisotropy = 4;
    this.shelf = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5 * 330 / 1280), new THREE.MeshBasicMaterial({ map: this.heldTex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.shelf.position.set(0, -0.62, 0.1); this.shelf.rotation.x = -0.35; this.shelf.renderOrder = 47;
    this.group.add(this.shelf);
    this.orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.05, 2), new THREE.MeshBasicMaterial({ color: '#d8f6ff', fog: false }));
    this.orb.visible = false;
    stage.scene.add(this.orb);
  }

  n(id: BoonId) { return this.have.get(id) ?? 0; }
  /** Everything held, in the order it was first taken. Healing and rebuilding are over once taken, so they are left out. */
  get held(): { boon: Boon; n: number }[] { return [...this.have].filter(([id]) => id !== 'mend' && id !== 'mason').map(([id, n]) => ({ boon: BOONS.find((b) => b.id === id)!, n })); }

  clear() { this.have.clear(); this.open = false; this.group.visible = false; this.orb.visible = false; this.wardIn = 0; }

  /** Take one away again (a second wind that has been used). */
  use(id: BoonId) { this.have.delete(id); }

  /** The guardian light, if it is there, takes a blow. */
  block() {
    if (!this.n('ward') || this.wardIn > 0) return false;
    this.wardIn = this.n('ward') > 1 ? 9 : 16;
    this.stage.fx.shock(this.orb.position, new THREE.Color('#a8e8ff'), 2.4, 0.4, 0.7);
    this.stage.fx.sfx.at(this.orb.position).clang();
    return true;
  }

  /** Hang three different cards in front of the player. */
  offer(mode: string, nightmare: boolean, damaged = false, state = '') {
    const pool = BOONS.filter((b) => this.n(b.id) < b.max && !b.only && !(b.soft && nightmare) && !(b.outdoors && mode === 'haunt'));
    const list: Boon[] = [];
    // the masons are always one of the choices when there is a town to mend
    if (mode === 'defend' && damaged) list.push(BOONS.find((b) => b.id === 'mason')!);
    while (list.length < 3 && pool.length) { const b = pool.splice(Math.floor(Math.random() * pool.length), 1)[0]; if (!list.includes(b)) list.push(b); }
    list.sort(() => Math.random() - 0.5);
    const s = this.stage, f = new THREE.Vector3(0, 0, -1).applyQuaternion(s.look).setY(0);
    if (f.lengthSq() < 0.01) f.set(0, 0, -1);
    f.normalize();
    const big = s.camera.getWorldScale(new THREE.Vector3()).x;
    this.group.scale.setScalar(big);
    this.group.position.copy(s.head).addScaledVector(f, 1.55 * big).setY(s.head.y - 0.06 * big);
    this.group.rotation.y = Math.atan2(-f.x, -f.z);
    this.group.visible = true;
    this.open = true; this.age = 0; this.hover = -1; this.closing = -1; this.picked = -1;
    this.cards.forEach((c, i) => { c.boon = list[i]; c.k = 0; this.paint(i); });
    this.paintHeld(state);
    s.fx.sfx.restore();
  }

  /** Where the hand points. */
  point(aim: Aim | null) {
    if (!this.open) return;
    let hit = -1;
    if (aim && this.age > 0.5) this.cards.forEach((c, i) => {
      this.inv.copy(c.mesh.matrixWorld).invert();
      const o = this.o.copy(aim.origin).applyMatrix4(this.inv), d = this.d.copy(aim.dir).transformDirection(this.inv);
      if (Math.abs(d.z) < 1e-4) return;
      const t = -o.z / d.z, x = o.x + d.x * t, y = o.y + d.y * t;
      if (t > 0 && Math.abs(x) < PW * 0.54 && Math.abs(y) < PH * 0.54) hit = i;
    });
    if (hit !== this.hover) { this.hover = hit; if (hit >= 0) { this.stage.fx.sfx.tick(); this.stage.onHaptic(0.2, 20); } this.cards.forEach((_, i) => this.paint(i)); }
  }

  /** A pinch or a trigger. True if it took a card. */
  click() {
    if (!this.open || this.hover < 0) return false;
    this.take(this.hover);
    return true;
  }

  take(i: number) {
    const b = this.cards[i].boon;
    this.have.set(b.id, this.n(b.id) + 1);
    this.open = false; this.closing = 0; this.picked = i;
    const at = this.cards[i].mesh.getWorldPosition(new THREE.Vector3()), c = new THREE.Color(b.color), s = this.stage;
    s.fx.shock(at, c, 1.6, 0.5, 0.7);
    for (let k = 0; k < 40; k++) s.fx.glow.emit(at, this.d.randomDirection().multiplyScalar(1 + Math.random() * 2).clone(), c, 0.9, { size: 0.04, drag: 2, alpha: 0.9 });
    s.fx.sfx.perfect();
    s.onHaptic(0.7, 120);
    this.onPick(b);
  }

  update(dt: number, worldDt: number) {
    this.age += dt;
    if (this.group.visible) {
      if (this.closing >= 0) { this.closing += dt; if (this.closing > 0.45) { this.group.visible = false; this.closing = -1; } }
      this.cards.forEach((c, i) => {
        const inn = THREE.MathUtils.clamp((this.age - i * 0.12) / 0.4, 0, 1), e = 1 - (1 - inn) ** 3;
        c.k += ((this.hover === i ? 1 : 0) - c.k) * Math.min(1, dt * 12);
        const out = this.closing < 0 ? 0 : this.closing / 0.45, mine = this.picked === i;
        c.mesh.position.set((i - 1) * (PW + 0.07), -0.3 * (1 - e) + c.k * 0.02 + Math.sin(this.age * 1.6 + i) * 0.006 + (mine ? out * 0.12 : -out * 0.2), Math.abs(i - 1) * 0.1 + c.k * 0.07);
        c.mesh.rotation.y = -(i - 1) * 0.3 + (1 - e) * 2.2;
        c.mesh.scale.setScalar((0.9 + c.k * 0.08) * (mine ? 1 + out * 0.2 : 1));
        (c.mesh.material as THREE.MeshBasicMaterial).opacity = e * (1 - out);
      });
    }
    if (this.group.visible) (this.shelf.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp((this.age - 0.35) / 0.4, 0, 1) * (this.closing < 0 ? 1 : 1 - this.closing / 0.45);
    this.wardIn = Math.max(0, this.wardIn - worldDt);
    const on = this.n('ward') > 0 && this.wardIn <= 0;
    this.orb.visible = on;
    if (on) {
      const a = this.age * 1.7, h = this.stage.head;
      this.orb.position.set(h.x + Math.cos(a) * 1.0, h.y - 0.25 + Math.sin(a * 1.3) * 0.12, h.z + Math.sin(a) * 1.0);
      if (Math.random() < dt * 30) this.stage.fx.glow.emit(this.orb.position, this.d.set(0, 0.1, 0).clone(), new THREE.Color('#a8e8ff'), 0.6, { size: 0.05, alpha: 0.7 });
    }
  }

  /** The upgrades held so far, each with its picture, its name and how many times it was taken. */
  private paintHeld(state: string) {
    const list = this.held, g = this.heldCanvas.getContext('2d')!, w = 1280;
    g.clearRect(0, 0, w, 330);
    const per = list.length > 9 ? Math.ceil(list.length / 2) : Math.max(1, list.length), rows = list.length > 9 ? 2 : list.length ? 1 : 0, cell = Math.min(180, (w - 60) / per), tall = rows === 2 ? 128 : 150;
    const width = Math.max(per * cell + 40, 760), left = (w - width) / 2;
    g.fillStyle = 'rgba(14,16,28,0.88)'; g.beginPath(); g.roundRect(left, 6, width, 54 + tall * rows, 30); g.fill();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#aeb6cc'; g.font = 'bold 26px system-ui, sans-serif'; g.fillText(`${list.length ? 'You have' : 'Your first upgrade'}   ·   ${state}`, w / 2, 34);
    list.forEach(({ boon: b, n }, i) => {
      const row = Math.floor(i / per), inRow = row === rows - 1 ? list.length - per * row : per;
      const x = w / 2 + (i % per - (inRow - 1) / 2) * cell, y = 98 + row * tall;
      glyph(g, b.glyph, x, y, rows === 2 ? 30 : 38, b.color);
      if (n > 1) { g.fillStyle = '#ffffff'; g.font = 'bold 30px system-ui, sans-serif'; g.fillText(`×${n}`, x + 50, y - 20); }
      g.fillStyle = '#ffffff'; g.font = '24px system-ui, sans-serif'; g.fillText(b.name, x, y + (rows === 2 ? 48 : 62), cell - 8);
    });
    this.heldTex.needsUpdate = true;
  }

  private paint(i: number) {
    const { canvas, tex, boon: b } = this.cards[i], g = canvas.getContext('2d')!, on = this.hover === i, have = this.n(b.id);
    g.clearRect(0, 0, W, H);
    g.fillStyle = on ? 'rgba(30,32,50,0.97)' : 'rgba(14,16,28,0.93)';
    g.beginPath(); g.roundRect(10, 10, W - 20, H - 20, 40); g.fill();
    g.save(); g.clip();
    const glow = g.createRadialGradient(W / 2, 220, 20, W / 2, 220, 300);
    glow.addColorStop(0, b.color + (on ? '88' : '55')); glow.addColorStop(1, b.color + '00');
    g.fillStyle = glow; g.fillRect(0, 0, W, H); g.restore();
    g.strokeStyle = b.color; g.lineWidth = on ? 12 : 5;
    g.beginPath(); g.roundRect(10, 10, W - 20, H - 20, 40); g.stroke();
    glyph(g, b.glyph, W / 2, 220, 108, on ? '#ffffff' : b.color);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff'; g.font = 'bold 54px Georgia, serif';
    g.fillText(b.name, W / 2, 412, W - 60);
    g.fillStyle = '#d8dcea'; g.font = '34px system-ui, sans-serif';
    let line = '', y = 480;
    for (const w of b.text.split(' ')) { if (g.measureText(line + w).width > W - 90) { g.fillText(line.trim(), W / 2, y); line = ''; y += 42; } line += w + ' '; }
    g.fillText(line.trim(), W / 2, y);
    if (b.max > 1 && b.max < 10) for (let k = 0; k < b.max; k++) { g.beginPath(); g.arc(W / 2 + (k - (b.max - 1) / 2) * 34, 648, 9, 0, 7); g.fillStyle = k < have ? b.color : k === have && on ? '#ffffff' : 'rgba(255,255,255,0.18)'; g.fill(); }
    tex.needsUpdate = true;
  }
}
