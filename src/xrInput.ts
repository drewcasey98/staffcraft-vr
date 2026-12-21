import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/addons/webxr/XRControllerModelFactory.js';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';
import { PLAY_RADIUS } from './terrain';
import type { Aim } from './spells';
import type { MoveInput } from './locomotion';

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
  cycleSpell(step: number): void;
  menu(): void;
  teleport(target: THREE.Vector3): void;
  groundY(x: number, z: number): number;
}

/**
 * Where the gauntlet sits relative to the left controller's grip. With a Touch
 * controller in the fist, the forearm runs back and down from the palm and the
 * back of the left hand faces -X. This is a best guess: adjust if it floats.
 */
const FOREARM = new THREE.Vector3(0, 0.756, 0.655).normalize();
const GRIP_TO_GAUNTLET = new THREE.Matrix4()
  .makeBasis(new THREE.Vector3(0, FOREARM.z, -FOREARM.y), new THREE.Vector3(-1, 0, 0), FOREARM)
  .setPosition(FOREARM.clone().multiplyScalar(0.075));

/**
 * Controllers and tracked hands. The right hand casts; the left hand wears the
 * gauntlet and teleports. Works the same with Touch controllers or bare hands
 * because the Quest maps a pinch to the same "select" event as the trigger.
 */
export class XRInput {
  readonly staff = new THREE.Group();
  readonly crystal: THREE.Mesh;
  readonly handOrb: THREE.Mesh;
  /** This frame's movement request from the thumbsticks. */
  readonly move: MoveInput = { x: 0, y: 0, turn: 0, sprint: false, jump: false };
  /** Right thumbstick forward/back, used to push or pull a levitated stone. */
  reach = 0;
  private slots: HandState[] = [];
  private bySide: Partial<Record<Side, HandState>> = {};
  private arc: THREE.Line;
  private arcPts = new Float32Array(64 * 3);
  private marker: THREE.Mesh;
  private teleportTarget: THREE.Vector3 | null = null;
  private buttonLatch = new Map<string, boolean>();
  private sprintOn = false;
  private smoothAim: Aim | null = null;
  private tmpQ = new THREE.Quaternion();
  private anchor = new THREE.Matrix4();

  constructor(private renderer: THREE.WebGLRenderer, player: THREE.Group, scene: THREE.Scene, private camera: THREE.Camera, private cb: XRInputCallbacks) {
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
        this.smoothAim = null;
        this.refreshAttachments();
      });
      ray.addEventListener('disconnected', () => {
        if (state.selecting && state === this.right) this.cb.castEnd();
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

    // --- A glowing orb floating in front of the right hand when using bare hands
    this.handOrb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.02, 1), new THREE.MeshBasicMaterial({ color: '#ff8a2a' }));
    this.handOrb.position.set(0, 0, -0.07);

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
    scene.add(this.arc, this.marker);
  }

  get right() { return this.bySide.right ?? null; }
  get left() { return this.bySide.left ?? null; }
  /** True when the casting hand is a bare hand rather than a controller. */
  get rightIsHand() { return !!this.right?.isHand; }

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

  /** Where the right hand is pointing right now, straight from tracking. */
  private rawAim(): Aim | null {
    const r = this.right;
    if (!r || !r.source) return null;
    if (r.isHand && !r.hand.joints['wrist']?.visible) return null; // hand out of view
    r.ray.getWorldQuaternion(this.tmpQ);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.tmpQ).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.tmpQ).normalize();
    const origin = new THREE.Vector3();
    if (!r.isHand) this.crystal.getWorldPosition(origin);
    else this.handOrb.getWorldPosition(origin);
    return { origin, dir, right };
  }

  /** Where spells leave from and which way they go. Hand tracking is smoothed to steady the aim. */
  aim(): Aim | null {
    const a = this.smoothAim;
    return a ? { origin: a.origin.clone(), dir: a.dir.clone(), right: a.right!.clone() } : null;
  }

  /** World matrix for the gauntlet: the left wrist (hands) or behind the left controller's grip. */
  gauntletAnchor(): THREE.Matrix4 | null {
    const l = this.left;
    if (!l || !l.source) return null;
    if (l.isHand) {
      const wrist = l.hand.joints['wrist'];
      if (!wrist || !wrist.visible) return null;
      wrist.updateWorldMatrix(true, false);
      return this.anchor.copy(wrist.matrixWorld);
    }
    l.grip.updateWorldMatrix(true, false);
    return this.anchor.multiplyMatrices(l.grip.matrixWorld, GRIP_TO_GAUNTLET);
  }

  /** World position of the fingertip (or the nose of the right controller) used to press gems. */
  pokeTip(): THREE.Vector3 | null {
    const r = this.right;
    if (!r || !r.source) return null;
    if (r.isHand) {
      const tip = r.hand.joints['index-finger-tip'];
      return tip && tip.visible ? tip.getWorldPosition(new THREE.Vector3()) : null;
    }
    return r.ray.getWorldPosition(new THREE.Vector3());
  }

  haptic(strength: number, ms: number) {
    const act = this.right?.source?.gamepad?.hapticActuators?.[0] as unknown as { pulse?: (s: number, d: number) => void } | undefined;
    act?.pulse?.(strength, ms);
  }

  private onSelect(state: HandState, down: boolean) {
    state.selecting = down;
    if (state === this.right) {
      if (down) { const a = this.aim() ?? this.rawAim(); if (a) this.cb.castBegin(a); }
      else this.cb.castEnd();
    } else if (state === this.left) {
      if (!down && this.teleportTarget) this.cb.teleport(this.teleportTarget);
      this.teleportTarget = null;
    }
  }

  update(dt: number) {
    this.gamepads();
    this.updateTeleportArc();
    for (const side of ['left', 'right'] as Side[]) this.palmGesture(this.bySide[side], dt);

    // steady the aim: light smoothing for controllers, heavier for tracked hands
    const raw = this.rawAim();
    if (!raw) { this.smoothAim = null; return; }
    if (!this.smoothAim) { this.smoothAim = raw; return; }
    const k = 1 - Math.exp(-dt * (this.rightIsHand ? 16 : 45));
    this.smoothAim.origin.lerp(raw.origin, Math.min(1, k * 1.5));
    this.smoothAim.dir.lerp(raw.dir, k).normalize();
    this.smoothAim.right!.lerp(raw.right!, k).normalize();
  }

  // --- Thumbsticks and face buttons
  private gamepads() {
    const m = this.move;
    m.x = m.y = m.turn = 0;
    m.jump = false;
    this.reach = 0;
    const l = this.left?.isHand ? null : this.left?.source?.gamepad;
    const r = this.right?.isHand ? null : this.right?.source?.gamepad;
    if (l) {
      m.x = curve(l.axes[2] ?? 0);
      m.y = curve(l.axes[3] ?? 0);
      // click the stick to sprint; it stays on until you stop moving
      if (this.edge('LS', !!l.buttons[3]?.pressed)) this.sprintOn = true;
      if (Math.hypot(m.x, m.y) < 0.2) this.sprintOn = false;
      if (this.edge('X', !!l.buttons[4]?.pressed)) this.cb.cycleSpell(1);
      if (this.edge('Y', !!l.buttons[5]?.pressed)) this.cb.menu();
    } else {
      this.sprintOn = false;
    }
    m.sprint = this.sprintOn;
    if (r) {
      m.turn = curve(r.axes[2] ?? 0);
      this.reach = -curve(r.axes[3] ?? 0);
      m.jump = this.edge('A', !!r.buttons[4]?.pressed);
      if (this.edge('B', !!r.buttons[5]?.pressed)) this.cb.cycleSpell(-1);
    }
  }

  private edge(key: string, pressed: boolean) {
    const was = this.buttonLatch.get(key) ?? false;
    this.buttonLatch.set(key, pressed);
    return pressed && !was;
  }

  // --- Teleport: hold left trigger (or pinch with the left hand), aim, release to glide there
  private updateTeleportArc() {
    const l = this.left;
    if (!l || !l.selecting) { this.arc.visible = false; this.marker.visible = false; this.teleportTarget = null; return; }
    const origin = l.ray.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(l.ray.getWorldQuaternion(this.tmpQ));
    const v = dir.multiplyScalar(8.5);
    const p = origin.clone();
    let n = 0;
    let hit: THREE.Vector3 | null = null;
    for (; n < 64; n++) {
      this.arcPts.set([p.x, p.y, p.z], n * 3);
      const g = this.cb.groundY(p.x, p.z);
      if (p.y <= g) { hit = p.clone().setY(g); n++; break; }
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
    if (ok) this.marker.position.copy(hit!).setY(hit!.y + 0.05);
  }

  // --- Open-palm shove: a quick forward push with fingers spread casts Force Push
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
    if (speed < 1.6 || state.selecting) return;
    const t = tip.getWorldPosition(new THREE.Vector3());
    const extended = t.distanceTo(w) > 0.14;
    // the palm faces along the wrist joint's -Y axis
    const palm = new THREE.Vector3(0, -1, 0).applyQuaternion(wrist.getWorldQuaternion(this.tmpQ));
    const moveDir = state.vel.clone().normalize();
    const facing = palm.dot(moveDir) > 0.45;
    const headFwd = this.camera.getWorldDirection(new THREE.Vector3());
    const awayFromHead = moveDir.dot(headFwd) > 0.3;
    if (extended && facing && awayFromHead) {
      this.cb.palmPush({ origin: w.addScaledVector(moveDir, 0.15), dir: moveDir });
      state.vel.set(0, 0, 0);
    }
  }
}

/** Dead zone plus a gentle curve, so small stick movements give fine control. */
function curve(v: number) {
  const a = Math.abs(v);
  if (a < 0.14) return 0;
  const n = (a - 0.14) / 0.86;
  return Math.sign(v) * n * (0.5 + 0.5 * n);
}
