import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';
import { PLAY_RADIUS } from './world';
import type { Aim } from './spells';

type Side = 'left' | 'right';

interface HandState {
  ray: THREE.XRTargetRaySpace;
  grip: THREE.XRGripSpace;
  hand: THREE.XRHandSpace;
  source: XRInputSource | null;
  isHand: boolean;
  selecting: boolean;
  // palm-push gesture tracking
  prevWrist: THREE.Vector3 | null;
  vel: THREE.Vector3;
}

export interface XRInputCallbacks {
  castBegin(aim: Aim): void;
  castEnd(): void;
  palmPush(aim: Aim): void;
  nextSpell(): void;
  restore(): void;
}

const SNAP_DEG = 30;
const MOVE_SPEED = 2.6;

/**
 * Controllers and tracked hands. The right hand casts; the left hand wears the
 * wrist menu and teleports. Works the same with Touch controllers or bare hands
 * because the Quest maps a pinch to the same "select" event as the trigger.
 */
export class XRInput {
  readonly staff = new THREE.Group();
  readonly crystal: THREE.Mesh;
  readonly handOrb: THREE.Mesh;
  private slots: HandState[] = [];
  private bySide: Partial<Record<Side, HandState>> = {};
  private arc: THREE.Line;
  private arcPts = new Float32Array(64 * 3);
  private marker: THREE.Mesh;
  private teleportTarget: THREE.Vector3 | null = null;
  private snapLatch = false;
  private buttonLatch = new Map<string, boolean>();
  private tmp = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private player: THREE.Group,
    private camera: THREE.Camera,
    private cb: XRInputCallbacks,
  ) {
    const controllerModels = new XRControllerModelFactory();
    const handModels = new XRHandModelFactory();

    for (let i = 0; i < 2; i++) {
      const ray = renderer.xr.getController(i);
      const grip = renderer.xr.getControllerGrip(i);
      const hand = renderer.xr.getHand(i);
      grip.add(controllerModels.createControllerModel(grip));
      hand.add(handModels.createHandModel(hand, 'mesh'));
      player.add(ray, grip, hand);
      const state: HandState = { ray, grip, hand, source: null, isHand: false, selecting: false, prevWrist: null, vel: new THREE.Vector3() };
      this.slots.push(state);

      ray.addEventListener('connected', (e) => {
        const src = (e as unknown as { data: XRInputSource }).data;
        state.source = src;
        state.isHand = !!src.hand;
        if (src.handedness === 'left' || src.handedness === 'right') this.bySide[src.handedness] = state;
        this.refreshAttachments();
      });
      ray.addEventListener('disconnected', () => {
        if (this.bySide.left === state) delete this.bySide.left;
        if (this.bySide.right === state) delete this.bySide.right;
        state.source = null;
        state.selecting = false;
        this.refreshAttachments();
      });
      ray.addEventListener('selectstart', () => this.onSelect(state, true));
      ray.addEventListener('selectend', () => this.onSelect(state, false));
    }

    // --- The staff, held in the right controller
    const wood = new THREE.MeshLambertMaterial({ color: '#7a4e2c', flatShading: true });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 1.0, 7), wood);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = -0.15; // spans from +0.35 (behind the hand) to -0.65 (tip)
    const head = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 6, 10), wood);
    head.position.z = -0.66;
    this.crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.028, 0), new THREE.MeshBasicMaterial({ color: '#ff8a2a' }));
    this.crystal.position.z = -0.7;
    this.staff.add(shaft, head, this.crystal);
    this.staff.rotation.x = -0.25; // tilt the tip up a little, like holding a wand

    // --- A glowing orb floating in front of the right palm when using bare hands
    this.handOrb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.022, 1), new THREE.MeshBasicMaterial({ color: '#ff8a2a' }));
    this.handOrb.position.set(0, 0, -0.06);

    // --- Teleport arc and landing marker
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(this.arcPts, 3));
    this.arc = new THREE.Line(arcGeo, new THREE.LineBasicMaterial({ color: '#bfe8ff', transparent: true, opacity: 0.9 }));
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.3, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#bfe8ff', transparent: true, opacity: 0.85 }),
    );
    this.marker.visible = false;
  }

  /** Adds scene-level helpers once the player is in the scene. */
  attachToScene(scene: THREE.Scene) { scene.add(this.arc, this.marker); }

  get right() { return this.bySide.right ?? null; }
  get left() { return this.bySide.left ?? null; }

  setSpellColor(c: THREE.Color) {
    (this.crystal.material as THREE.MeshBasicMaterial).color.copy(c);
    (this.handOrb.material as THREE.MeshBasicMaterial).color.copy(c);
  }

  private refreshAttachments() {
    const r = this.right;
    this.staff.removeFromParent();
    this.handOrb.removeFromParent();
    if (r && !r.isHand) r.grip.add(this.staff);
    if (r && r.isHand) r.ray.add(this.handOrb);
  }

  /** Where the right hand is pointing, and from where spells leave. */
  aim(): Aim | null {
    const r = this.right;
    if (!r || !r.source) return null;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(r.ray.getWorldQuaternion(this.tmpQ)).normalize();
    const origin = new THREE.Vector3();
    if (!r.isHand) this.crystal.getWorldPosition(origin);
    else this.handOrb.getWorldPosition(origin);
    return { origin, dir };
  }

  /** Where the wrist menu should be read from: left wrist (hand) or left controller grip. */
  menuAnchor(): THREE.Object3D | null {
    const l = this.left;
    if (!l) return null;
    if (l.isHand) return l.hand.joints['wrist'] ?? null;
    return l.grip;
  }

  /** World position of the finger (or controller nose) used to press wrist buttons. */
  pokeTip(): THREE.Vector3 | null {
    const r = this.right;
    if (!r) return null;
    if (r.isHand) {
      const tip = r.hand.joints['index-finger-tip'];
      return tip ? tip.getWorldPosition(new THREE.Vector3()) : null;
    }
    return r.grip.localToWorld(new THREE.Vector3(0, -0.02, -0.07));
  }

  haptic(strength: number, ms: number) {
    const r = this.right;
    const act = r?.source?.gamepad?.hapticActuators?.[0] as unknown as { pulse?: (s: number, d: number) => void } | undefined;
    act?.pulse?.(strength, ms);
  }

  private onSelect(state: HandState, down: boolean) {
    state.selecting = down;
    if (state === this.right) {
      if (down) { const a = this.aim(); if (a) this.cb.castBegin(a); }
      else this.cb.castEnd();
    } else if (state === this.left) {
      if (!down) this.finishTeleport();
    }
  }

  update(dt: number) {
    this.gamepads(dt);
    this.updateTeleportArc();
    for (const side of ['left', 'right'] as Side[]) this.palmGesture(this.bySide[side], dt);
  }

  // --- Thumbsticks and face buttons
  private gamepads(dt: number) {
    const l = this.left?.source?.gamepad;
    const r = this.right?.source?.gamepad;
    if (l && !this.left!.isHand) {
      const x = dz(l.axes[2] ?? 0);
      const y = dz(l.axes[3] ?? 0);
      if (x || y) {
        const fwd = this.camera.getWorldDirection(this.tmp).setY(0).normalize();
        const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
        this.player.position.addScaledVector(fwd, -y * MOVE_SPEED * dt).addScaledVector(right, x * MOVE_SPEED * dt);
        this.clampToPlayArea();
      }
      if (this.edge('X', !!l.buttons[4]?.pressed)) this.cb.nextSpell();
      if (this.edge('Y', !!l.buttons[5]?.pressed)) this.cb.restore();
    }
    if (r && !this.right!.isHand) {
      const x = r.axes[2] ?? 0;
      if (Math.abs(x) > 0.7 && !this.snapLatch) { this.snapLatch = true; this.snapTurn(x > 0 ? -SNAP_DEG : SNAP_DEG); }
      else if (Math.abs(x) < 0.3) this.snapLatch = false;
      if (this.edge('A', !!r.buttons[4]?.pressed)) this.cb.nextSpell();
      if (this.edge('B', !!r.buttons[5]?.pressed)) this.cb.restore();
    }
  }

  private edge(key: string, pressed: boolean) {
    const was = this.buttonLatch.get(key) ?? false;
    this.buttonLatch.set(key, pressed);
    return pressed && !was;
  }

  private snapTurn(deg: number) {
    const head = this.camera.getWorldPosition(new THREE.Vector3());
    const a = THREE.MathUtils.degToRad(deg);
    const off = this.player.position.clone().sub(head).applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
    this.player.position.copy(head).add(off);
    this.player.position.y = 0;
    this.player.rotation.y += a;
  }

  private clampToPlayArea() {
    const p = this.player.position;
    const r = Math.hypot(p.x, p.z);
    const max = PLAY_RADIUS - 1;
    if (r > max) { p.x *= max / r; p.z *= max / r; }
  }

  // --- Teleport: hold left trigger (or pinch with the left hand), release to jump
  private updateTeleportArc() {
    const l = this.left;
    if (!l || !l.selecting) { this.arc.visible = false; this.marker.visible = false; this.teleportTarget = null; return; }
    const origin = l.ray.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(l.ray.getWorldQuaternion(this.tmpQ));
    const v = dir.multiplyScalar(8);
    const p = origin.clone();
    let n = 0;
    let hit: THREE.Vector3 | null = null;
    for (; n < 64; n++) {
      this.arcPts.set([p.x, p.y, p.z], n * 3);
      if (p.y <= 0) { hit = p.clone().setY(0); n++; break; }
      p.addScaledVector(v, 0.03);
      v.y -= 9.8 * 0.03;
    }
    const geo = this.arc.geometry;
    geo.setDrawRange(0, n);
    geo.attributes.position.needsUpdate = true;
    this.arc.visible = true;
    const ok = !!hit && Math.hypot(hit.x, hit.z) < PLAY_RADIUS - 1;
    (this.arc.material as THREE.LineBasicMaterial).color.set(ok ? '#bfe8ff' : '#ff7070');
    this.teleportTarget = ok ? hit : null;
    this.marker.visible = ok;
    if (ok) this.marker.position.copy(hit!).setY(0.02);
  }

  private finishTeleport() {
    if (this.teleportTarget) {
      const head = this.camera.getWorldPosition(new THREE.Vector3());
      this.player.position.x += this.teleportTarget.x - head.x;
      this.player.position.z += this.teleportTarget.z - head.z;
    }
    this.teleportTarget = null;
    this.arc.visible = false;
    this.marker.visible = false;
  }

  // --- Open-palm shove: a quick forward push with fingers spread casts Force push
  private palmGesture(state: HandState | undefined, dt: number) {
    if (!state || !state.isHand) return;
    const wrist = state.hand.joints['wrist'];
    const tip = state.hand.joints['middle-finger-tip'];
    if (!wrist || !tip || !wrist.visible) { state.prevWrist = null; return; }
    const w = wrist.getWorldPosition(new THREE.Vector3());
    if (state.prevWrist && dt > 0) {
      const inst = w.clone().sub(state.prevWrist).divideScalar(dt);
      state.vel.lerp(inst, 0.5);
    }
    state.prevWrist = w;
    const speed = state.vel.length();
    if (speed < 1.8) return;
    const t = tip.getWorldPosition(new THREE.Vector3());
    const extended = t.distanceTo(w) > 0.14;
    // palm normal is the wrist joint's -Y axis in WebXR
    const palm = new THREE.Vector3(0, -1, 0).applyQuaternion(wrist.getWorldQuaternion(this.tmpQ));
    const moveDir = state.vel.clone().normalize();
    const facing = palm.dot(moveDir) > 0.5;
    const headFwd = this.camera.getWorldDirection(new THREE.Vector3());
    const awayFromHead = moveDir.dot(headFwd) > 0.3;
    if (extended && facing && awayFromHead) {
      this.cb.palmPush({ origin: w.addScaledVector(moveDir, 0.15), dir: moveDir });
      state.vel.set(0, 0, 0);
    }
  }
}

function dz(v: number) { return Math.abs(v) < 0.15 ? 0 : v; }
