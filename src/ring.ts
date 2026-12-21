import * as THREE from 'three';
import { softDot } from './effects';

export interface RingItem { name: string; color: string; hint: string }
export interface RingCallbacks {
  /** A power was chosen, by twisting the ring or touching a gem. */
  select(index: number): void;
  /** A group stud was touched (an element). */
  group(index: number): void;
  menu(): void;
  /** One click of the mechanism: a tick you can hear and feel. */
  tick(): void;
}

const R = 0.044; // radius of the band around the wrist
const Z0 = 0.018; // where the band starts, measured up the forearm from the wrist
const LEN = 0.062;
const ZR = Z0 + 0.024; // centre of the turning ring that carries the gems
const RG = R + 0.0125; // radius the gems sit at
const GAIN = 1.6; // how far the ring turns for a given twist of the hand

/**
 * A mechanical ring worn on the left wrist. The powers are gems set around a
 * wheel; whichever gem sits under the claw on top is the one you cast. Twist
 * the wheel to bring another gem up (grab it with your right hand and turn, or
 * squeeze the left grip and roll your wrist), touch a gem to jump straight to
 * it, or use the face buttons. The silver stud opens the menu.
 *
 * Local frame: origin at the centre of the wrist, +Z runs up the forearm toward
 * the elbow, +Y points out of the back of the hand.
 */
export class Ring {
  readonly group = new THREE.Group();
  private rotor = new THREE.Group();
  private gear = new THREE.Group();
  private gems: { mesh: THREE.Mesh; color: THREE.Color; theta: number }[] = [];
  private gemGeo = new THREE.OctahedronGeometry(0.0078, 0);
  private bezelGeo = new THREE.TorusGeometry(0.0088, 0.0018, 5, 10);
  private metal = new THREE.MeshLambertMaterial({ color: '#2c2a33', flatShading: true, side: THREE.DoubleSide });
  private steel = new THREE.MeshLambertMaterial({ color: '#8a8f9c', emissive: '#14161c', flatShading: true });
  private gold = new THREE.MeshLambertMaterial({ color: '#d8a640', emissive: '#4a3208', flatShading: true });
  private studs: { mesh: THREE.Mesh; color: THREE.Color; pos: THREE.Vector3 }[] = [];
  private menuStud: THREE.Mesh;
  private claws: THREE.Mesh[] = [];
  private halo: THREE.Sprite;
  private flare: THREE.Mesh;
  private label: THREE.Sprite;
  private labelCanvas = document.createElement('canvas');
  private labelTex: THREE.CanvasTexture;
  private labelText = '';
  private labelUntil = 0;
  private hud: THREE.Sprite;
  private hudCanvas = document.createElement('canvas');
  private hudTex: THREE.CanvasTexture;
  private hudText = '';
  private items: RingItem[] = [];
  private groups: RingItem[] = [];
  private selected = 0;
  private groupSel = 0;
  private step = 1;
  private angle = 0; // where the wheel is
  private target = 0; // where it wants to be
  private spin = 0; // its turning speed
  private twisting = 0; // seconds since the hand last turned it
  private pulse = 0; // 1 right after a change, fading to 0
  private latch = -99;
  private time = 0;
  private tmp = new THREE.Vector3();
  private inv = new THREE.Matrix4();

  constructor(private cb: RingCallbacks) {
    // --- the band that grips the wrist
    const band = new THREE.Mesh(new THREE.CylinderGeometry(R, R, LEN, 20, 1, true), this.metal);
    band.rotation.x = Math.PI / 2;
    band.position.z = Z0 + LEN / 2;
    this.group.add(band);
    for (const z of [Z0, Z0 + LEN]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R + 0.001, 0.003, 6, 24), this.gold);
      rim.position.z = z;
      this.group.add(rim);
    }
    // rivets round the elbow-side shoulder of the band
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 6, 4), this.gold);
      rivet.position.set(Math.sin(a) * (R + 0.0015), Math.cos(a) * (R + 0.0015), Z0 + LEN - 0.008);
      this.group.add(rivet);
    }

    // --- the wheel that carries the gems, with teeth along both edges
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.006, R + 0.006, 0.024, 24, 1, true), this.steel);
    wheel.rotation.x = Math.PI / 2;
    this.rotor.add(wheel);
    const tooth = new THREE.BoxGeometry(0.0045, 0.005, 0.004);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      for (const z of [-0.013, 0.013]) {
        const t = new THREE.Mesh(tooth, this.steel);
        t.position.set(Math.sin(a) * (R + 0.0075), Math.cos(a) * (R + 0.0075), z);
        t.rotation.z = -a;
        this.rotor.add(t);
      }
    }
    this.rotor.position.z = ZR;
    this.group.add(this.rotor);

    // --- a smaller cog beside it that turns the other way
    const cog = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.0035, R + 0.0035, 0.008, 24, 1, true), this.gold);
    cog.rotation.x = Math.PI / 2;
    this.gear.add(cog);
    const cogTooth = new THREE.BoxGeometry(0.004, 0.0055, 0.008);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const t = new THREE.Mesh(cogTooth, this.gold);
      t.position.set(Math.sin(a) * (R + 0.006), Math.cos(a) * (R + 0.006), 0);
      t.rotation.z = -a;
      this.gear.add(t);
    }
    this.gear.position.z = ZR + 0.021;
    this.group.add(this.gear);

    // --- the claw on top that holds the chosen gem
    const prong = new THREE.BoxGeometry(0.003, 0.012, 0.004);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const c = new THREE.Mesh(prong, this.gold);
      c.userData.home = new THREE.Vector3(x * 0.0105, RG + 0.002, ZR + z * 0.0105);
      c.userData.out = new THREE.Vector3(x, 0, z).normalize();
      c.position.copy(c.userData.home);
      this.group.add(c);
      this.claws.push(c);
    }
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.9 }));
    this.halo.position.set(0, RG + 0.004, ZR);
    this.group.add(this.halo);
    // a ring of light that snaps outward whenever the power changes
    this.flare = new THREE.Mesh(new THREE.TorusGeometry(R + 0.012, 0.0022, 6, 40), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.flare.position.z = ZR;
    this.group.add(this.flare);

    // --- menu stud, on top at the elbow end
    this.menuStud = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 10, 8), new THREE.MeshBasicMaterial({ color: '#dfe9f2' }));
    this.menuStud.position.set(0, R + 0.008, Z0 + LEN + 0.012);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.012, 8), this.gold);
    stalk.position.set(0, R + 0.001, Z0 + LEN + 0.012);
    this.group.add(this.menuStud, stalk);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.004, 0.02), this.metal);
    bridge.position.set(0, R - 0.001, Z0 + LEN + 0.006);
    this.group.add(bridge);

    // --- floating name tag and status line
    this.labelCanvas.width = 512;
    this.labelCanvas.height = 160;
    this.labelTex = new THREE.CanvasTexture(this.labelCanvas);
    this.labelTex.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.labelTex, transparent: true, depthTest: false, depthWrite: false }));
    this.label.scale.set(0.2, 0.0625, 1);
    this.label.position.set(0, R + 0.115, ZR);
    this.label.renderOrder = 40;
    this.label.visible = false;
    this.group.add(this.label);

    this.hudCanvas.width = 512;
    this.hudCanvas.height = 72;
    this.hudTex = new THREE.CanvasTexture(this.hudCanvas);
    this.hudTex.colorSpace = THREE.SRGBColorSpace;
    this.hud = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.hudTex, transparent: true, depthTest: false, depthWrite: false }));
    this.hud.scale.set(0.17, 0.024, 1);
    this.hud.position.set(0, R + 0.05, ZR);
    this.hud.renderOrder = 39;
    this.hud.visible = false;
    this.group.add(this.hud);

    this.group.matrixAutoUpdate = false;
    this.group.visible = false;
  }

  /** World position of the middle of the ring (for "is the other hand holding it?"). */
  center(out: THREE.Vector3) { return out.set(0, 0, ZR).applyMatrix4(this.group.matrix); }

  /**
   * Loads the wheel with a set of powers. `groups` are the studs beside it
   * (the four elements); pass one or none to hide them.
   */
  setItems(items: RingItem[], groups: RingItem[], group: number, selected: number) {
    for (const g of this.gems) { this.rotor.remove(g.mesh); (g.mesh.material as THREE.Material).dispose(); }
    for (const c of [...this.rotor.children]) if (c.userData.bezel) this.rotor.remove(c);
    this.gems = [];
    this.items = items;
    this.step = (Math.PI * 2) / items.length;
    items.forEach((item, i) => {
      const theta = i * this.step;
      const color = new THREE.Color(item.color);
      const mesh = new THREE.Mesh(this.gemGeo, new THREE.MeshBasicMaterial({ color }));
      mesh.position.set(Math.sin(theta) * RG, Math.cos(theta) * RG, 0);
      mesh.rotation.z = -theta;
      mesh.scale.set(1.1, 0.7, 1.2);
      const bezel = new THREE.Mesh(this.bezelGeo, this.metal);
      bezel.userData.bezel = true;
      bezel.position.set(Math.sin(theta) * (RG - 0.005), Math.cos(theta) * (RG - 0.005), 0);
      bezel.rotation.set(Math.PI / 2, 0, -theta, 'ZYX');
      this.rotor.add(mesh, bezel);
      this.gems.push({ mesh, color, theta });
    });

    for (const s of this.studs) { this.group.remove(s.mesh); (s.mesh.material as THREE.Material).dispose(); }
    this.studs = [];
    this.groups = groups.length > 1 ? groups : [];
    this.groups.forEach((g, i) => {
      // a row of studs across the back of the wrist, at the hand end of the band
      const a = (i - (this.groups.length - 1) / 2) * 0.42;
      const pos = new THREE.Vector3(Math.sin(a) * (R + 0.006), Math.cos(a) * (R + 0.006), Z0 - 0.004);
      const color = new THREE.Color(g.color);
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.0068, 10, 8), new THREE.MeshBasicMaterial({ color }));
      mesh.position.copy(pos);
      this.group.add(mesh);
      this.studs.push({ mesh, color, pos });
    });
    this.groupSel = group;
    this.selected = selected;
    this.angle = this.target = selected * this.step;
    this.spin = 0;
    this.refresh();
  }

  private refresh() {
    this.gems.forEach((g, k) => (g.mesh.material as THREE.MeshBasicMaterial).color.copy(g.color).multiplyScalar(k === this.selected ? 1 : 0.42));
    this.studs.forEach((s, k) => {
      (s.mesh.material as THREE.MeshBasicMaterial).color.copy(s.color).multiplyScalar(k === this.groupSel ? 1 : 0.35);
      s.mesh.scale.setScalar(k === this.groupSel ? 1.25 : 0.9);
    });
    const c = this.gems[this.selected]?.color;
    if (c) {
      (this.halo.material as THREE.SpriteMaterial).color.copy(c);
      (this.flare.material as THREE.MeshBasicMaterial).color.copy(c);
    }
  }

  /** Marks a power as the chosen one; the wheel swings round to it. `dir` forces which way it turns. */
  setSelected(i: number, announce = true, dir = 0) {
    const n = this.items.length;
    if (!n) return;
    this.selected = ((i % n) + n) % n;
    // the nearest turn that brings that gem to the top (or a turn in the asked direction)
    let d = this.selected * this.step - this.target;
    d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
    if (dir > 0 && d < -1e-3) d += Math.PI * 2;
    if (dir < 0 && d > 1e-3) d -= Math.PI * 2;
    this.target += d;
    this.pulse = 1;
    this.refresh();
    const item = this.items[this.selected];
    if (announce) this.say(item.name, item.hint, item.color, 2.5);
  }

  /**
   * The hand turned the wheel by this much (radians) this frame. The wheel
   * follows the hand, and each gem that passes under the claw is selected.
   */
  twist(delta: number) {
    if (!delta || !this.items.length) return;
    this.twisting = 0;
    this.angle += delta * GAIN;
    this.spin = 0;
    const n = this.items.length;
    const at = ((Math.round(this.angle / this.step) % n) + n) % n;
    if (at !== this.selected) {
      this.target = Math.round(this.angle / this.step) * this.step;
      this.cb.select(at); // comes back through setSelected, which keeps this target
      this.cb.tick();
    }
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
    g.fillText(title, W / 2, 58, W - 40);
    g.fillStyle = '#e8e8f0';
    g.font = '27px system-ui, sans-serif';
    g.fillText(sub, W / 2, 116, W - 40);
    this.labelTex.needsUpdate = true;
  }

  /** A line of status text that floats over the ring (wave, score). Empty hides it. */
  setHud(text: string, color = '#ffffff') {
    const key = text + color;
    if (key === this.hudText) return;
    this.hudText = key;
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

  /** Place the ring. Pass null to hide it (hand not tracked). */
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
    if (!tip || !this.group.visible || this.twisting < 0.25) { this.latch = -99; return; }
    const local = this.tmp.copy(tip).applyMatrix4(this.inv.copy(this.group.matrix).invert());
    // targets: gems on the upper half of the wheel (0..n-1), group studs (-10-k), the menu stud (-1)
    let best = -99;
    let bestD = Infinity;
    const p = new THREE.Vector3();
    this.gems.forEach((g, i) => {
      const a = g.theta - this.angle;
      if (Math.cos(a) < 0.15) return; // round the back, against the arm
      const d = local.distanceTo(p.set(Math.sin(a) * RG, Math.cos(a) * RG, ZR));
      if (d < bestD) { bestD = d; best = i; }
    });
    this.studs.forEach((s, k) => {
      const d = local.distanceTo(s.pos);
      if (d < bestD) { bestD = d; best = -10 - k; }
    });
    const dMenu = local.distanceTo(this.menuStud.position);
    if (dMenu < bestD) { bestD = dMenu; best = -1; }

    // hovering nearby shows what you are about to pick
    if (bestD < reach * 3 && this.latch === -99) {
      const it = best >= 0 ? this.items[best] : best <= -10 ? this.groups[-10 - best] : null;
      if (it) this.say(it.name, it.hint, it.color, 0.4);
      else this.say('Menu', 'Game modes and options', '#dfe9f2', 0.4);
    }
    if (bestD < reach && this.latch === -99) {
      this.latch = best;
      if (best >= 0) this.cb.select(best);
      else if (best <= -10) this.cb.group(-10 - best);
      else this.cb.menu();
    } else if (bestD > reach * 1.8) {
      this.latch = -99; // the finger has to lift before the next press
    }
  }

  setGroup(i: number) { this.groupSel = i; this.refresh(); }

  update(dt: number) {
    this.time += dt;
    this.twisting += dt;
    if (this.label.visible && this.time > this.labelUntil) this.label.visible = false;

    // once the hand lets go, the wheel springs to the chosen gem with a little overshoot
    if (this.twisting > 0.12) {
      this.spin += ((this.target - this.angle) * 230 - this.spin * 17) * dt;
      this.angle += this.spin * dt;
      if (Math.abs(this.target - this.angle) < 1e-4 && Math.abs(this.spin) < 1e-3) { this.angle = this.target; this.spin = 0; }
    }
    this.rotor.rotation.z = this.angle;
    this.gear.rotation.z = -this.angle * 1.7;

    this.pulse = Math.max(0, this.pulse - dt * 2.6);
    const k = this.pulse * this.pulse;
    for (const c of this.claws) c.position.copy(c.userData.home).addScaledVector(c.userData.out, k * 0.006);
    this.halo.scale.setScalar(0.055 + Math.sin(this.time * 5) * 0.008 + k * 0.09);
    this.flare.scale.setScalar(1 + (1 - this.pulse) * 0.9);
    (this.flare.material as THREE.MeshBasicMaterial).opacity = this.pulse * 0.9;
    this.gems.forEach((g, i) => {
      const on = i === this.selected;
      const s = on ? 1.35 + Math.sin(this.time * 5) * 0.1 + k * 0.5 : 1;
      g.mesh.scale.set(1.1 * s, 0.7 * s, 1.2 * s);
    });
  }
}
