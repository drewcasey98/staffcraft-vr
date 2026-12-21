import * as THREE from 'three';
import { SPELLS } from './spells';
import { softDot } from './effects';

/**
 * A bracer worn on the left forearm with one gem per spell. Touch a gem with
 * your right index finger (or the tip of the right controller) to switch spell.
 * The silver stud at the elbow end opens the menu.
 *
 * Local frame: origin at the centre of the wrist, +Z runs up the forearm toward
 * the elbow, +Y points out of the back of the hand.
 */
export class Gauntlet {
  readonly group = new THREE.Group();
  private gems: { mesh: THREE.Mesh; halo: THREE.Sprite; color: THREE.Color; pos: THREE.Vector3 }[] = [];
  private stud: THREE.Mesh;
  private label: THREE.Sprite;
  private labelCanvas = document.createElement('canvas');
  private labelTex: THREE.CanvasTexture;
  private labelText = '';
  private labelUntil = 0;
  private hud: THREE.Sprite;
  private hudCanvas = document.createElement('canvas');
  private hudTex: THREE.CanvasTexture;
  private hudText = '';
  private selected = 0;
  private latch = -2; // which target the finger is currently pressing (-1 = stud)
  private time = 0;
  private tmp = new THREE.Vector3();

  constructor(private onSelect: (index: number) => void, private onMenu: () => void) {
    const metal = new THREE.MeshLambertMaterial({ color: '#3a2c22', flatShading: true, side: THREE.DoubleSide });
    const gold = new THREE.MeshLambertMaterial({ color: '#d8a640', emissive: '#4a3208', flatShading: true });
    const R = 0.043;
    const z0 = 0.015;
    const len = 0.15;

    // the cuff: a slightly flared tube around the forearm
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.006, R, len, 14, 1, true), metal);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.z = z0 + len / 2;
    this.group.add(cuff);
    for (const [z, r] of [[z0, R], [z0 + len, R + 0.006]] as [number, number][]) {
      const trim = new THREE.Mesh(new THREE.TorusGeometry(r + 0.001, 0.0035, 6, 20), gold);
      trim.position.z = z;
      this.group.add(trim);
    }
    // a raised plate on the back of the forearm that carries the gems
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.006, 0.128), gold);
    plate.position.set(0, R + 0.004, z0 + 0.07);
    this.group.add(plate);

    // gems: two rows of five running up the forearm
    const haloTex = softDot();
    const gemGeo = new THREE.OctahedronGeometry(0.0085, 0);
    SPELLS.forEach((spell, i) => {
      const row = i < 5 ? -1 : 1;
      const k = i % 5;
      const pos = new THREE.Vector3(row * 0.015, R + 0.013, z0 + 0.02 + k * 0.026);
      const color = new THREE.Color(spell.color);
      const mesh = new THREE.Mesh(gemGeo, new THREE.MeshBasicMaterial({ color }));
      mesh.position.copy(pos);
      mesh.scale.set(1, 0.7, 1.15);
      const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.0095, 0.002, 5, 10), metal);
      bezel.rotation.x = Math.PI / 2;
      bezel.position.copy(pos).setY(R + 0.008);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.0 }));
      halo.position.copy(pos);
      halo.scale.setScalar(0.06);
      this.group.add(mesh, bezel, halo);
      this.gems.push({ mesh, halo, color, pos });
    });

    // menu stud at the elbow end
    this.stud = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), new THREE.MeshBasicMaterial({ color: '#dfe9f2' }));
    this.stud.position.set(0, R + 0.016, z0 + len + 0.002);
    this.group.add(this.stud);

    // floating name tag
    this.labelCanvas.width = 512;
    this.labelCanvas.height = 160;
    this.labelTex = new THREE.CanvasTexture(this.labelCanvas);
    this.labelTex.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.labelTex, transparent: true, depthTest: false, depthWrite: false }));
    this.label.scale.set(0.2, 0.0625, 1);
    this.label.position.set(0, R + 0.105, z0 + 0.07);
    this.label.renderOrder = 40;
    this.label.visible = false;
    this.group.add(this.label);

    this.hudCanvas.width = 512;
    this.hudCanvas.height = 72;
    this.hudTex = new THREE.CanvasTexture(this.hudCanvas);
    this.hudTex.colorSpace = THREE.SRGBColorSpace;
    this.hud = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.hudTex, transparent: true, depthTest: false, depthWrite: false }));
    this.hud.scale.set(0.17, 0.024, 1);
    this.hud.position.set(0, R + 0.04, z0 + 0.07);
    this.hud.renderOrder = 39;
    this.hud.visible = false;
    this.group.add(this.hud);

    this.group.matrixAutoUpdate = false;
    this.group.visible = false;
    this.setSelected(0, false);
  }

  setSelected(i: number, announce = true) {
    this.selected = i;
    this.gems.forEach((g, k) => {
      const on = k === i;
      (g.mesh.material as THREE.MeshBasicMaterial).color.copy(g.color).multiplyScalar(on ? 1 : 0.38);
      (g.halo.material as THREE.SpriteMaterial).opacity = on ? 0.9 : 0.12;
    });
    if (announce) this.say(SPELLS[i].name, SPELLS[i].hint, SPELLS[i].color, 2.5);
  }

  private say(title: string, sub: string, color: string, seconds: number) {
    const key = title + sub;
    this.labelUntil = this.time + seconds;
    this.label.visible = true;
    if (key === this.labelText) return;
    this.labelText = key;
    const g = this.labelCanvas.getContext('2d')!;
    const W = this.labelCanvas.width;
    const H = this.labelCanvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(14,16,26,0.85)';
    g.beginPath();
    g.roundRect(4, 4, W - 8, H - 8, 30);
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 6;
    g.stroke();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.font = 'bold 56px system-ui, sans-serif';
    g.fillText(title, W / 2, 58);
    g.fillStyle = '#e8e8f0';
    g.font = '27px system-ui, sans-serif';
    g.fillText(sub, W / 2, 116, W - 40);
    this.labelTex.needsUpdate = true;
  }

  /** A line of status text that floats over the gauntlet (health, wave, score). Empty hides it. */
  setHud(text: string, color = '#ffffff') {
    if (text === this.hudText) return;
    this.hudText = text;
    this.hud.visible = text !== '';
    if (!text) return;
    const g = this.hudCanvas.getContext('2d')!;
    const W = this.hudCanvas.width, H = this.hudCanvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(14,16,26,0.8)';
    g.beginPath();
    g.roundRect(3, 3, W - 6, H - 6, 22);
    g.fill();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.font = 'bold 40px system-ui, sans-serif';
    g.fillText(text, W / 2, H / 2 + 2, W - 30);
    this.hudTex.needsUpdate = true;
  }

  /** Place the gauntlet. Pass null to hide it (hand not tracked). */
  place(anchor: THREE.Matrix4 | null) {
    this.group.visible = !!anchor;
    if (!anchor) return;
    this.group.matrix.copy(anchor);
    this.group.matrixWorldNeedsUpdate = true;
  }

  /**
   * Checks the poking fingertip (world space). `reach` is how close counts as a
   * touch: a bare fingertip is precise, a controller is bulkier.
   */
  touch(tip: THREE.Vector3 | null, reach: number) {
    if (!tip || !this.group.visible) { this.latch = -2; return; }
    const local = this.tmp.copy(tip).applyMatrix4(new THREE.Matrix4().copy(this.group.matrix).invert());
    let best = -2;
    let bestD = Infinity;
    this.gems.forEach((g, i) => {
      const d = local.distanceTo(g.pos);
      if (d < bestD) { bestD = d; best = i; }
    });
    const dStud = local.distanceTo(this.stud.position);
    if (dStud < bestD) { bestD = dStud; best = -1; }

    // hovering nearby shows what you are about to pick
    if (bestD < reach * 3 && this.latch === -2) {
      if (best >= 0) this.say(SPELLS[best].name, SPELLS[best].hint, SPELLS[best].color, 0.4);
      else this.say('Menu', 'Game modes and options', '#dfe9f2', 0.4);
    }
    if (bestD < reach && this.latch === -2) {
      this.latch = best;
      if (best >= 0) this.onSelect(best);
      else this.onMenu();
    } else if (bestD > reach * 1.8) {
      this.latch = -2; // the finger has to lift before the next press
    }
  }

  update(dt: number) {
    this.time += dt;
    if (this.label.visible && this.time > this.labelUntil) this.label.visible = false;
    this.gems.forEach((g, i) => {
      const on = i === this.selected;
      const s = on ? 1.45 + Math.sin(this.time * 5) * 0.12 : 1;
      g.mesh.scale.set(s, 0.7 * s, 1.15 * s);
      if (on) { g.mesh.rotation.y += dt * 2; g.halo.scale.setScalar(0.065 + Math.sin(this.time * 5) * 0.012); }
      else g.mesh.rotation.y = 0;
    });
  }
}
