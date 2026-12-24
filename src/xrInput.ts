import * as THREE from 'three';
import { PLAY_RADIUS } from './terrain';
import type { Aim } from './spells';
import type { MoveInput } from './locomotion';
import type { Palm } from './gestures';
import type { Worn } from './gear';
import { sculptMaterial, TILE } from './atlas';
import { shapeBox, shapeGeometry } from './shapes';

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
  /** This hand's pinch or trigger is holding the wrist ring instead of casting. */
  ringGrab: boolean;
  squeeze: boolean;
  /** A bare hand closed into a fist (held for a moment, so a passing curl doesn't count). */
  fist: boolean;
  /** How long this hand has been closed in a fist. */
  fistT: number;
  /** How long tracking of this hand has been lost while it held the wheel. */
  lostT: number;
  /** A fist was made during this pinch, so it must not teleport when it ends. */
  noTeleport: boolean;
  /** This pinch, trigger or fist belongs to a gesture of both hands, and to nothing else until it opens. */
  taken: boolean;
  /** And for how much longer after that. */
  takenT: number;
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
const PALM = new THREE.Vector3(0, 0.92, 0.39).normalize(); // from the knuckles back to the wrist
/** The wrist of a hand held round a controller, along the forearm or along the palm. The rod of the grip lies in the crook of the fingers. */
const wristOn = (side: Side, along: THREE.Vector3) => {
  const back = new THREE.Vector3(side === 'left' ? -1 : 1, 0, 0);
  return new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(back, along), back, along).setPosition(PALM.clone().multiplyScalar(0.07).addScaledVector(back, 0.032));
};
const ARM = { left: wristOn('left', FOREARM), right: wristOn('right', FOREARM) }, FIST = { left: wristOn('left', PALM), right: wristOn('right', PALM) };

/**
 * Controllers and tracked hands. The right hand casts; the left hand wears the
 * gauntlet and teleports. Works the same with Touch controllers or bare hands
 * because the Quest maps a pinch to the same "select" event as the trigger.
 */
// Telling a left fist that wants fire from one that wants the power wheel (metres)
const PUNCH = 0.11; // a push away from you this long, through the wheel, turns it into fire
const STRAIGHT = 0.62; // shoulder to knuckles: past this the arm is straight, and the fist is aimed at something
const STEEP = -0.8; // knuckles this far down are aimed at the ground, to fly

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
  /** The equipped power also fires from the left hand, so the left trigger casts instead of teleporting. */
  dualCast = false;
  /** Asked as a pinch or trigger closes: is it part of a gesture made with both hands (see gestures.ts)? */
  claims: (right: boolean) => boolean = () => false;
  /** Off in mixed reality: no teleport. */
  canTeleport = true;
  /** How far the wrist ring was twisted this frame (radians), by either hand. */
  twist = 0;
  /** Where the wrist ring is, when it is showing (set by the game each frame). */
  ringCentre: THREE.Vector3 | null = null;
  /** The left hand is holding the power wheel open: a closed fist, or the X button of a controller. */
  wheelGrip = false;
  private wheelButton = false;
  private flameLatch = false;
  /** How far a bare left fist has been pushed through the wheel, 0 to 1. At 1 it becomes a flamethrower. */
  punch = 0;
  private wheelT = 0;
  private from = new THREE.Vector3();
  private ahead = new THREE.Vector3();
  /** The wheel closed without a choice: the hand went out of sight, or turned to fire. */
  wheelLost = false;
  /** Off while the game menu is up. */
  canWheel = true;
  private ringQ = new THREE.Quaternion();
  private prevRingQ: THREE.Quaternion | null = null;
  private prevRel: THREE.Quaternion | null = null;

  constructor(private renderer: THREE.WebGLRenderer, private player: THREE.Group, scene: THREE.Scene, private camera: THREE.Camera, atlas: THREE.DataArrayTexture, private cb: XRInputCallbacks) {
    for (let i = 0; i < 2; i++) {
      const ray = renderer.xr.getController(i);
      const grip = renderer.xr.getControllerGrip(i);
      const hand = renderer.xr.getHand(i);
      player.add(ray, grip, hand);
      const state: HandState = { ray, grip, hand, source: null, isHand: false, selecting: false, prevWrist: null, vel: new THREE.Vector3(), ringGrab: false, squeeze: false, fistT: 0, lostT: 0, noTeleport: false, taken: false, takenT: 0, fist: false };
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
        if (state.selecting && state === this.right && !state.ringGrab) this.cb.castEnd();
        state.ringGrab = false;
        state.squeeze = false;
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
    const material = sculptMaterial(atlas);
    for (const [name, tile, tint, grain] of [['gr.staff', TILE.bark, '#c08a5c', 9], ['gr.bands', TILE.steel, '#e8b04a', 14]] as const) {
      const g = shapeGeometry(name).clone(), box = shapeBox(name), n = 1, part = new THREE.InstancedMesh(g, material, n);
      g.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array([tile + 64 * grain * 8, 0.3, 0]), 3));
      g.setAttribute('aUvOff', new THREE.InstancedBufferAttribute(new Float32Array([0.2, 0, 0]), 3));
      part.setMatrixAt(0, new THREE.Matrix4().makeScale(0.1, 0.1, 0.1).multiply(new THREE.Matrix4().makeTranslation(box.at)).multiply(new THREE.Matrix4().makeScale(box.size.x, box.size.y, box.size.z)));
      part.setColorAt(0, new THREE.Color(tint));
      part.frustumCulled = false;
      this.staff.add(part);
    }
    this.crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.03, 0).scale(0.8, 0.8, 1.5), new THREE.MeshBasicMaterial({ color: '#ff8a2a' }));
    this.crystal.position.z = -0.7;
    this.staff.add(this.crystal);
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

  /** How big the player is (a giant's hands are further apart). */
  private get big() { return this.player.scale.x; }
  get right() { return this.bySide.right ?? null; }
  get left() { return this.bySide.left ?? null; }
  /** True when the casting hand is a bare hand rather than a controller. */
  get leftIsHand() { return !!this.left?.isHand; }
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
    return this.anchor.multiplyMatrices(l.grip.matrixWorld, ARM.left);
  }

  private wrists = { left: new THREE.Matrix4(), right: new THREE.Matrix4() };
  private arms = { left: new THREE.Matrix4(), right: new THREE.Matrix4() };
  /** Both hands, left then right, for the gloves to be put on. */
  worn(): (Worn | null)[] {
    this.staff.visible = !this.cupping[1]; // nobody scoops water with a staff in the way
    return (['left', 'right'] as const).map((side) => {
      const h = this.bySide[side];
      if (!h || !h.source) return null;
      if (h.isHand) return { joints: h.hand.joints as Worn['joints'] };
      h.grip.updateWorldMatrix(true, false);
      const b = h.source.gamepad?.buttons, trigger = b?.[0]?.value ?? 0, squeeze = b?.[1]?.value ?? 0, thumb = b?.slice(3).some((k) => k.touched || k.pressed);
      return {
        wrist: this.wrists[side].multiplyMatrices(h.grip.matrixWorld, FIST[side]), arm: this.arms[side].multiplyMatrices(h.grip.matrixWorld, ARM[side]),
        close: this.cupping[side === 'left' ? 0 : 1] ? [0.1, 0.22, 0.24, 0.26, 0.3] : [thumb ? 0.75 : 0.5, 0.48 + trigger * 0.3, 0.72 + squeeze * 0.1, 0.76 + squeeze * 0.1, 0.8 + squeeze * 0.1],
      };
    });
  }

  private pointing = false;
  private pointT = 0;
  private bHeld = 0;
  private bDown = false;
  private bDrew = false;
  /** Something was drawn while B was held, so letting go of it is not a press. */
  drew() { this.bDrew = true; }
  /**
   * Where the right hand is drawing: the tip of a finger held out while the
   * others are folded, or the end of the staff while B is held. Null when it isn't.
   */
  pen(): THREE.Vector3 | null {
    const r = this.right;
    if (!r || !r.source) return null;
    if (!r.isHand) return this.bHeld > 0.16 ? this.crystal.getWorldPosition(new THREE.Vector3()) : null;
    return this.pointing && !r.selecting ? r.hand.joints['index-finger-tip']!.getWorldPosition(new THREE.Vector3()) : null;
  }
  private readPoint(dt: number) {
    const r = this.right;
    let on = false;
    if (r?.source && r.isHand && !r.selecting && !r.fist) {
      const j = r.hand.joints, wrist = j['wrist'], knuckle = j['middle-finger-phalanx-proximal'];
      if (wrist?.visible && knuckle && j['index-finger-tip']?.visible) {
        const w = wrist.getWorldPosition(new THREE.Vector3()), p = new THREE.Vector3(), size = knuckle.getWorldPosition(p).distanceTo(w);
        const far = (name: XRHandJoint) => (j[name] ? j[name]!.getWorldPosition(p).distanceTo(w) / size : 9);
        const index = far('index-finger-tip'), others = [far('middle-finger-tip'), far('ring-finger-tip'), far('pinky-finger-tip')].sort((a, b) => a - b), ease = this.pointing ? 0.12 : 0;
        const open = j['thumb-tip'] ? j['thumb-tip']!.getWorldPosition(p).distanceTo(j['index-finger-tip']!.getWorldPosition(new THREE.Vector3())) / size : 9;
        on = size > 0.03 * this.big && index > 1.52 - ease && others[1] < 1.38 + ease && index - others[2] > 0.24 - ease && open > 0.34 && (this.pointing || !this.nearRing(0.2));
      }
    }
    this.pointT = on ? this.pointT + dt : 0;
    this.pointing = on && (this.pointing || this.pointT > 0.12);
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

  /** Where the left hand points, for powers that fire from both hands. Null unless its trigger (or pinch) is held. */
  leftAim(): Aim | null {
    const l = this.left;
    if (!l || !l.source || !l.selecting || l.taken || !this.dualCast) return null;
    if (l.isHand && !l.hand.joints['wrist']?.visible) return null;
    l.ray.getWorldQuaternion(this.tmpQ);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.tmpQ).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.tmpQ).normalize();
    const origin = l.ray.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 0.08);
    return { origin, dir, right };
  }

  /** Can be turned off in the menu. */
  feels: () => boolean = () => true;
  haptic(strength: number, ms: number, side: Side = 'right') {
    if (!this.feels()) return;
    const act = this.bySide[side]?.source?.gamepad?.hapticActuators?.[0] as unknown as { pulse?: (s: number, d: number) => void } | undefined;
    act?.pulse?.(strength, ms);
  }

  /** Where the right hand's fingers are, for taking hold of the ring. */
  private rightHold(): THREE.Vector3 | null {
    const r = this.right;
    if (!r || !r.source) return null;
    if (r.isHand) {
      const tip = r.hand.joints['thumb-tip'];
      return tip && tip.visible ? tip.getWorldPosition(new THREE.Vector3()) : null;
    }
    return r.grip.getWorldPosition(new THREE.Vector3());
  }

  private nearRing(reach: number) {
    const hold = this.rightHold();
    return !!hold && !!this.ringCentre && hold.distanceTo(this.ringCentre) < reach * this.big;
  }
  /** The right grip is squeezed with that hand at the left wrist: it is holding the ring. */
  private get gripOnRing() { const r = this.right; return !!r && r.squeeze && this.nearRing(0.24); }

  private onSelect(state: HandState, down: boolean) {
    state.selecting = down;
    if (down && this.claims(state === this.right)) { state.taken = true; state.takenT = 0.35; if (state === this.left) this.teleportTarget = null; return; }
    if (!down && state.taken) { this.teleportTarget = null; return; }
    if (state === this.right) {
      if (down && state.isHand && state.fist) return; // a clenched fist is not a pinch
      if (down) {
        // a pinch or trigger pull right at the wrist takes hold of the ring instead of casting
        // (not while a two-handed power is equipped: then hands held close together should both fire)
        if (!this.dualCast && this.nearRing(this.rightIsHand ? 0.11 : 0.14)) { state.ringGrab = true; return; }
        const a = this.aim() ?? this.rawAim();
        if (a) this.cb.castBegin(a);
      } else if (state.ringGrab) state.ringGrab = false;
      else this.cb.castEnd();
    } else if (state === this.left) {
      if (!down && this.teleportTarget && !state.noTeleport) this.cb.teleport(this.teleportTarget);
      this.teleportTarget = null;
    }
  }

  /** The turn about the Z axis contained in a small rotation. */
  private static twistZ(q: THREE.Quaternion) {
    const a = 2 * Math.atan2(q.z, q.w);
    return a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a;
  }

  /**
   * Works out how far the ring was twisted this frame: hold it with the right
   * hand (pinch, trigger or grip at the wrist) and turn that hand.
   */
  private readTwist() {
    this.twist = 0;
    const l = this.left, r = this.right;
    if (!this.ringCentre || !l) { this.prevRingQ = null; this.prevRel = null; return; }
    this.anchor.decompose(new THREE.Vector3(), this.ringQ, new THREE.Vector3());
    // turning the right hand while it holds the ring
    const holding = !!r && (r.ringGrab || this.gripOnRing);
    if (holding) {
      const rel = this.ringQ.clone().invert().multiply((r!.isHand ? r!.hand.joints['wrist'] ?? r!.ray : r!.grip).getWorldQuaternion(new THREE.Quaternion()));
      if (this.prevRel) this.twist += XRInput.twistZ(rel.clone().multiply(this.prevRel.clone().invert()));
      this.prevRel = rel;
    } else this.prevRel = null;
    if (Math.abs(this.twist) > 0.6) this.twist = 0; // a tracking jump, not a turn
  }

  /** World positions of the left and right hands (null when one isn't tracked). */
  /** The left hand is pinching (or its trigger is held), whatever for. */
  get leftPinch() { return !!this.bySide.left?.selecting; }

  get rightPinch() { return !!this.bySide.right?.selecting; }

  /** A hand round a controller opens up to hold water. */
  readonly cupping = [false, false];

  /** Where the thumb and finger meet, or the nose of the controller: left, right. */
  pinchPoints(): (THREE.Vector3 | null)[] {
    return [this.left, this.right].map((h) => {
      if (!h || !h.source) return null;
      if (!h.isHand) return h.ray.getWorldPosition(new THREE.Vector3());
      const a = h.hand.joints['thumb-tip'], b = h.hand.joints['index-finger-tip'];
      return a?.visible && b?.visible ? a.getWorldPosition(new THREE.Vector3()).lerp(b.getWorldPosition(new THREE.Vector3()), 0.5) : null;
    });
  }

  /** Where each hand would be touching a table, if it is laid open and level on one: under the middle of the palm. */
  flatHands(): (THREE.Vector3 | null)[] {
    const v = new THREE.Vector3();
    return [this.left, this.right].map((h) => {
      if (!h?.source || !h.isHand) return null;
      const j = h.hand.joints, wrist = j['wrist'], knuckle = j['middle-finger-phalanx-proximal'];
      if (!wrist?.visible || !knuckle?.visible) return null;
      const w = this.player.worldToLocal(wrist.getWorldPosition(new THREE.Vector3())), k = this.player.worldToLocal(knuckle.getWorldPosition(new THREE.Vector3())), size = w.distanceTo(k);
      let low = Infinity, high = -Infinity;
      for (const name of ['index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip']) {
        const t = j[name as 'index-finger-tip'];
        if (!t?.visible) return null;
        this.player.worldToLocal(t.getWorldPosition(v));
        if (v.distanceTo(w) < size * 1.55) return null; // fingers curled
        low = Math.min(low, v.y); high = Math.max(high, v.y);
      }
      if (high - low > 0.03 || Math.abs(k.y - low) > 0.05 || Math.abs(w.y - k.y) > 0.05) return null;
      return w.lerp(k, 0.8).setY(low - 0.008);
    });
  }

  handPositions(): (THREE.Vector3 | null)[] {
    return [this.left, this.right].map((h) => (h && h.source ? (h.isHand ? h.hand.joints['wrist'] ?? h.ray : h.grip).getWorldPosition(new THREE.Vector3()) : null));
  }

  /** True while the right hand is busy with the ring (so it shouldn't also press gems). */
  get ringHeld() { return !!this.right?.ringGrab || this.gripOnRing; }

  /**
   * How closed a tracked hand is: the farthest fingertip from the wrist, measured in
   * hand-lengths (wrist to middle knuckle). A tight fist is about 0.7, a pinch about
   * 1.2 (the index finger stays out), a relaxed hand 1.3 or more, an open hand near 2.
   */
  private curl(state: HandState): number | null {
    const j = state.hand.joints;
    const wrist = j['wrist'], knuckle = j['middle-finger-phalanx-proximal'];
    if (!wrist || !wrist.visible || !knuckle) return null;
    const w = wrist.getWorldPosition(new THREE.Vector3());
    const size = knuckle.getWorldPosition(new THREE.Vector3()).distanceTo(w);
    if (size < 0.03 * this.big) return null;
    let worst = 0;
    const p = new THREE.Vector3();
    for (const name of ['index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip']) {
      const tip = j[name as XRHandJoint];
      if (!tip) return null;
      worst = Math.max(worst, tip.getWorldPosition(p).distanceTo(w) / size);
    }
    return worst;
  }

  /** Reads whether a bare hand is clenched. Returns false when the hand is out of sight. */
  private readFist(h: HandState, dt: number): boolean {
    const c = this.curl(h);
    if (c === null) {
      h.lostT += dt;
      if (h.lostT > 0.4) h.fist = false;
      return false;
    }
    h.lostT = 0;
    const closed = h.fist ? c < 1.3 : c < 1.0;
    h.fistT = closed ? h.fistT + dt : 0;
    h.fist = closed && (h.fist || h.fistT > 0.12);
    return true;
  }

  /**
   * Fists and grips. With bare hands the right fist pours fire (see flameAim).
   * The left fist opens the power wheel, and pours fire instead when it is
   * plainly aimed: the arm is straight, the knuckles point at the ground, the
   * right fist is closed too, or it is punched forward through the open wheel.
   * With controllers the wheel is the X button and the grips are the flamethrowers.
   */
  private readWheel(dt: number) {
    const l = this.left, r = this.right;
    let on = false;
    this.wheelLost = false;
    if (r && r.source && r.isHand) this.readFist(r, dt); else if (r) r.fist = false;
    if (l && l.source) {
      if (l.isHand) {
        const seen = this.readFist(l, dt);
        if (!seen && this.wheelGrip && !l.fist) this.wheelLost = true;
        if (l.fist) l.noTeleport = true; else if (!l.selecting) l.noTeleport = false;
        if (!l.fist) this.flameLatch = false;
        else if (!this.flameLatch && seen && this.wantsFire(l, !!r?.fist, dt)) {
          this.flameLatch = true;
          this.wheelLost = this.wheelGrip;
        }
        on = l.fist && !this.flameLatch && !l.taken;
      } else {
        on = this.wheelButton;
        l.noTeleport = false;
        l.fist = false;
        this.flameLatch = false;
      }
    }
    this.wheelGrip = on && this.canWheel;
    if (!this.wheelGrip) this.punch = 0;
  }

  /** Whether a closed left fist is meant as a flamethrower. Once it is, it stays one until the hand opens. */
  private wantsFire(l: HandState, rightFist: boolean, dt: number): boolean {
    const wrist = l.hand.joints['wrist'], knuckle = l.hand.joints['middle-finger-phalanx-proximal'];
    if (!wrist || !knuckle) return false;
    const k = knuckle.getWorldPosition(new THREE.Vector3());
    const dir = k.clone().sub(wrist.getWorldPosition(new THREE.Vector3())).normalize();
    const head = this.camera.getWorldPosition(new THREE.Vector3());
    const rel = k.sub(head).divideScalar(this.big); // from the head, so that flying or walking does not count as a push
    if (!this.wheelGrip) {
      this.wheelT = 0;
      this.punch = 0;
      const look = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      this.from.copy(rel);
      this.ahead.copy(rel).setY(0);
      if (this.ahead.length() < 0.15) this.ahead.copy(look);
      this.ahead.normalize();
      if (rightFist || dir.y < STEEP) return true;
      // the left shoulder is about here; an arm stretched out from it is aiming
      const arm = rel.clone().sub(new THREE.Vector3(look.z * 0.18, -0.22, -look.x * 0.18));
      return arm.length() > STRAIGHT && arm.normalize().dot(dir) > 0.75;
    }
    this.wheelT += dt;
    const moved = rel.sub(this.from), forward = moved.dot(this.ahead), side = moved.addScaledVector(this.ahead, -forward).length();
    // choosing moves the fist up, down and across; a punch goes straight away from you
    this.punch = THREE.MathUtils.clamp((forward - side * 0.75) / (PUNCH * 0.6), 0, 1) * THREE.MathUtils.clamp(forward / PUNCH, 0, 1);
    if (this.punch >= 1) return true;
    // the right fist followed a moment later: both were meant as flames
    return rightFist && (this.wheelT < 0.5 || Math.hypot(forward, side) < 0.03);
  }

  /**
   * Where a hand is pouring fire, or null. A squeezed grip on a controller; with
   * bare hands the right fist, or the left one when it is aimed (readWheel). The flame
   * leaves along the forearm, the way the knuckles point.
   */
  flameAim(side: Side): Aim | null {
    const h = this.bySide[side];
    if (!h || !h.source || h.taken) return null;
    if (!h.isHand) {
      if (!h.squeeze || (side === 'right' && this.gripOnRing)) return null;
      h.ray.getWorldQuaternion(this.tmpQ);
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.tmpQ).normalize();
      return { origin: h.ray.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 0.06 * this.big), dir, right: new THREE.Vector3(1, 0, 0).applyQuaternion(this.tmpQ).normalize() };
    }
    if (!h.fist || (side === 'left' && !this.flameLatch)) return null;
    const wrist = h.hand.joints['wrist'], knuckle = h.hand.joints['middle-finger-phalanx-proximal'];
    if (!wrist || !knuckle || !wrist.visible) return null;
    const w = wrist.getWorldPosition(new THREE.Vector3()), k = knuckle.getWorldPosition(new THREE.Vector3());
    const dir = k.clone().sub(w).normalize();
    const right = new THREE.Vector3().crossVectors(dir, THREE.Object3D.DEFAULT_UP).normalize();
    return { origin: k.addScaledVector(dir, 0.05 * this.big), dir, right };
  }

  /** Both palms, left then right, for reading gestures: null while a hand is out of sight. */
  palms(): (Palm | null)[] {
    return (['left', 'right'] as const).map((side) => {
      const h = this.bySide[side], v = () => new THREE.Vector3();
      if (!h?.source) return null;
      if (!h.isHand) {
        const q = h.grip.getWorldQuaternion(new THREE.Quaternion());
        return { at: h.grip.getWorldPosition(v()), normal: v().set(side === 'left' ? 1 : -1, 0, 0).applyQuaternion(q), fingers: v().copy(PALM).negate().applyQuaternion(q), tip: h.ray.getWorldPosition(v()), bare: false, hold: h.selecting, fist: h.squeeze, open: 1.5 };
      }
      const j = h.hand.joints, wrist = j['wrist'], knuckle = j['middle-finger-phalanx-proximal'], a = j['thumb-tip'], b = j['index-finger-tip'], open = this.curl(h);
      if (!wrist?.visible || !knuckle || !a || !b || open === null) return null;
      const w = wrist.getWorldPosition(v()), k = knuckle.getWorldPosition(v()), normal = v().set(0, -1, 0).applyQuaternion(wrist.getWorldQuaternion(new THREE.Quaternion()));
      return { at: w.clone().lerp(k, 0.85).addScaledVector(normal, 0.025 * this.big), normal, fingers: k.sub(w).normalize(), tip: a.getWorldPosition(v()).lerp(b.getWorldPosition(v()), 0.5), bare: true, hold: h.selecting, fist: h.fist, open };
    });
  }
  /** A gesture has the hands: whatever they are closed on now does nothing else until they open. */
  take() {
    for (const h of [this.left, this.right]) if (h?.source) { h.taken = true; h.takenT = 0.35; h.ringGrab = false; h.vel.set(0, 0, 0); }
    this.teleportTarget = null; this.wheelLost = this.wheelGrip; this.wheelGrip = false; this.flameLatch = false;
  }
  private release(dt: number) { for (const h of [this.left, this.right]) if (h?.taken && !h.selecting && !h.fist && !h.squeeze && (h.takenT -= dt) < 0) h.taken = false; }

  /** True while a bare hand is clenched (the game holds its casting while it is). */
  fistOf(side: Side) { const h = this.bySide[side]; return !!h && h.isHand && h.fist; }

  /** Closed on something: a fist, or the grip of a controller held. */
  grasp(side: Side) { const h = this.bySide[side]; return !!h && !!h.source && (h.isHand ? h.fist : h.squeeze); }

  /** The hands are casting, gripping, clenched, teleporting or on the wheel: not free for a gesture. */
  get handsBusy() {
    if (this.wheelGrip || this.ringHeld) return true;
    for (const h of [this.left, this.right]) if (!h || !h.source || h.selecting || h.squeeze || h.fist) return true;
    return false;
  }

  /** Where the hand holding the wheel is (the knuckles of the fist, or the controller). */
  wheelPoint(): THREE.Vector3 | null {
    const l = this.left;
    if (!l || !l.source) return null;
    if (!l.isHand) return l.grip.getWorldPosition(new THREE.Vector3());
    const k = l.hand.joints['middle-finger-phalanx-proximal'];
    return k && l.hand.joints['wrist']?.visible ? k.getWorldPosition(new THREE.Vector3()) : null;
  }

  update(dt: number) {
    this.gamepads();
    this.release(dt);
    this.readWheel(dt);
    this.readPoint(dt);
    this.bHeld = this.bDown ? this.bHeld + dt : 0;
    this.readTwist();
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
      this.wheelButton = !!l.buttons[4]?.pressed; // hold X for the power wheel
      if (this.edge('Y', !!l.buttons[5]?.pressed)) this.cb.menu();
      this.left!.squeeze = !!l.buttons[1]?.pressed;
    } else {
      if (this.left) this.left.squeeze = false;
      this.wheelButton = false;
      this.sprintOn = false;
    }
    m.sprint = this.sprintOn;
    if (r) {
      m.turn = curve(r.axes[2] ?? 0);
      this.reach = -curve(r.axes[3] ?? 0);
      m.jump = this.edge('A', !!r.buttons[4]?.pressed);
      // B pressed and let go is the next power; held, the staff draws
      const b = !!r.buttons[5]?.pressed;
      if (b && !this.bDown) this.bDrew = false;
      if (!b && this.bDown && !this.bDrew) this.cb.cycleSpell(1);
      this.bDown = b;
      this.right!.squeeze = !!r.buttons[1]?.pressed;
    } else { this.bDown = false; if (this.right) this.right.squeeze = false; }
  }

  private edge(key: string, pressed: boolean) {
    const was = this.buttonLatch.get(key) ?? false;
    this.buttonLatch.set(key, pressed);
    return pressed && !was;
  }

  // --- Teleport: hold left trigger (or pinch with the left hand), aim, release to glide there
  private updateTeleportArc() {
    const l = this.left;
    if (!l || !l.selecting || l.taken || this.dualCast || !this.canTeleport || l.noTeleport || this.wheelGrip) { this.arc.visible = false; this.marker.visible = false; this.teleportTarget = null; return; }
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
    const ok = !!hit && Math.hypot(hit.x, hit.z) < PLAY_RADIUS - 1 && hit.y > -20;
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
      const inst = w.clone().sub(state.prevWrist).divideScalar(dt * this.big);
      state.vel.lerp(inst, 0.5);
    }
    state.prevWrist = w;
    const speed = state.vel.length();
    if (speed < 1.6 || state.selecting || state.taken) return;
    const t = tip.getWorldPosition(new THREE.Vector3());
    const extended = t.distanceTo(w) > 0.14 * this.big;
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
