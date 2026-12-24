import * as THREE from 'three';
import type { Physics } from './pieces';
import { PLAY_RADIUS } from './terrain';

/** What the player is asking for this frame, from thumbsticks or keyboard. */
export interface MoveInput { x: number; y: number; turn: number; sprint: boolean; jump: boolean }

const WALK = 3.4; // m/s
const SPRINT = 6.5;
const ACCEL = 9; // how quickly you reach speed (higher = snappier)
const TURN_RATE = 2.4; // rad/s at full stick, about 140°/s
const TURN_SMOOTH = 10;
const JUMP = 5.2;
const GRAVITY = 14;
const DASH_TIME = 0.24;
const LIFT_OFF = 12; // upward push (m/s²) it takes to leave the ground: more than one hand of flame gives
const FLY_GRAVITY = 5; // while thrusting you still feel some weight
const FLY_MAX = 20; // m/s
const FLY_DRIFT = 5; // stick speed while hovering
const CEILING = 150;
const BATTLE_CEILING = 40; // metres up in a fight: high enough for the dragon, low enough to be back down soon
const HOVER_COST = 0.6; // hanging in the air tires you this much as fast as climbing
const REST = 3; // seconds on your feet to get it all back
const SLAM = 30; // m/s: coming down on purpose
const GLIDE = 7; // m/s: out of lift you sink, you don't drop

/**
 * Moves the player rig. Walking eases in and out, turning is continuous,
 * and a capsule keeps you from walking through walls while letting you step
 * over rubble. Teleport is a quick glide instead of a cut.
 */
export class Locomotion {
  grounded = true;
  /** Turn in 30° steps instead of smoothly (a comfort option). */
  snapTurn = false;
  /** In the air under your own power. You hang there until you drop (jump button) or land. */
  flying = false;
  /** Seconds of powered flight before you have to land, or null for no limit. */
  limit: number | null = null;
  /** How much of that is left, 0 to 1. It comes back while you stand on something. */
  lift = 1;
  /** Arms spread like wings: you fall slowly, and go where you look. */
  wings = false;
  gliding = false;
  /** Called when it runs out in the air. */
  onSpent: () => void = () => {};
  private spent = false;
  /** A giant: long strides, a huge jump, and nothing that could lift it. */
  heavy = false;
  /** Off in mixed reality, where you move by really walking. */
  enabled = true;
  private push = new THREE.Vector3(); // thrust asked for since the last update
  private forceLift = false;
  private carried = false;
  private ferry: { vel: THREE.Vector3; grip: number; cost: number; drift: boolean } | null = null;
  /** Somewhere outside the meadow that the player may stand (the tower). */
  haven = false;
  /** How far out they are allowed: farther than usual for someone who has just jumped from there, until they are back inside. */
  private leash = 0;
  private snapLatch = false;
  private vel = new THREE.Vector3();
  private vy = 0;
  private yawVel = 0;
  private floorY = 0; // where the physics says the feet are; the rig eases toward it
  private dash: { from: THREE.Vector3; to: THREE.Vector3; t: number } | null = null;
  private head = new THREE.Vector3();
  private fwd = new THREE.Vector3();

  constructor(private player: THREE.Group, private camera: THREE.Camera, private physics: Physics, private groundY: (x: number, z: number) => number, private onJump: () => void = () => {},
    /** How slippery it is underfoot there, 0 to 1. */
    private slip: (x: number, y: number, z: number) => number = () => 0) {}

  /**
   * Push the player (m/s²) for this frame: flame from the hands, a carrying wind.
   * Enough upward push lifts you off; `lift` takes off whatever the amount.
   * `free` is a push from the world (an updraft), which costs nothing and works even when you are spent.
   */
  thrust(accel: THREE.Vector3, lift = false, free = false) {
    if (this.heavy || (this.spent && !free)) return;
    if (free) this.carried = true;
    this.push.add(accel);
    if (lift) this.forceLift = true;
  }

  /** There is ground to leave: not in a real room. */
  get rideable() { return this.enabled; }
  /** How fast the player is moving. */
  get velocity() { return this.now.set(this.vel.x, this.vy, this.vel.z); }
  private now = new THREE.Vector3();
  /** Called when the player jumps off whatever is carrying them. */
  onHopOff: () => void = () => {};
  /** Being carried by something (a wave, a slab, a dragon) this frame. */
  riding = false;

  /**
   * Something has the player and moves them at `vel` this frame. `grip` is how
   * quickly it gets them up to speed, `cost` how fast it tires them in a battle
   * (0 for not at all). With `drift`, the stick still nudges them about.
   * False when they are too tired to hold on.
   */
  carry(vel: THREE.Vector3, grip: number, cost: number, drift = false) {
    if (!this.enabled || this.heavy || (this.spent && cost > 0)) return false;
    this.ferry = { vel: vel.clone(), grip, cost, drift };
    return true;
  }

  /** Come down like a hammer. `onSlam` hears how far it was. */
  slam() {
    if (!this.enabled || this.grounded || this.altitude < 1.2) return false;
    this.ferry = null;
    this.flying = false;
    this.slamFrom = this.floorY;
    this.vy = -SLAM;
    this.vel.multiplyScalar(0.3);
    return true;
  }
  onSlam: (drop: number) => void = () => {};
  private slamFrom: number | null = null;

  /** Thrown into the air at this speed (m/s), whatever the player was doing; or knocked sideways as well. */
  hop(up: number) { this.shove(0, up, 0); }
  shove(x: number, up: number, z: number) {
    if (!this.enabled) return;
    this.dash = null; this.ferry = null; this.flying = this.grounded = false;
    this.vy = Math.max(this.vy, up); this.vel.x += x; this.vel.z += z;
    this.floorY += 0.05;
  }
  /** Height of the feet, and which way the rig is turned. */
  get level() { return this.floorY; }
  get facing() { return this.player.rotation.y; }

  /** Lose some of the speed (having just gone through a wall). */
  brake(k: number) { this.vel.multiplyScalar(k); }

  /** How far the feet are above the ground. */
  get altitude() { return this.floorY - this.groundY(this.head.x, this.head.z); }

  /** Put the player somewhere at once (start of a mode, respawn). `yaw` turns them to face that way. */
  place(x: number, z: number, yaw: number) {
    this.dash = null;
    this.ferry = null;
    this.slamFrom = null;
    this.flying = this.spent = false;
    this.lift = 1;
    this.push.set(0, 0, 0);
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.player.rotation.y = yaw;
    this.player.position.set(0, 0, 0);
    this.player.updateMatrixWorld(true);
    this.camera.getWorldPosition(this.head);
    this.floorY = this.groundY(x, z);
    this.player.position.set(x - this.head.x, this.floorY, z - this.head.z);
    this.player.updateMatrixWorld(true);
  }

  /** Up in the air at once, at this height. */
  raise(y: number) { this.floorY = this.player.position.y = y; this.grounded = false; this.player.updateMatrixWorld(true); }

  /** Glide to a spot on the ground (used by teleport). */
  dashTo(target: THREE.Vector3) {
    if (!this.enabled) return;
    this.ferry = null;
    this.flying = false;
    this.camera.getWorldPosition(this.head);
    const to = this.player.position.clone();
    to.x += target.x - this.head.x;
    to.z += target.z - this.head.z;
    to.y = this.groundY(target.x, target.z);
    this.dash = { from: this.player.position.clone(), to, t: 0 };
    this.vel.set(0, 0, 0);
    this.vy = 0;
  }

  update(dt: number, input: MoveInput, allowTurn: boolean) {
    const ferry = this.ferry;
    this.ferry = null;
    this.riding = !!ferry;
    if (!this.enabled) { this.push.set(0, 0, 0); this.forceLift = false; this.camera.getWorldPosition(this.head); return; }
    if (this.dash) {
      this.push.set(0, 0, 0);
      this.dash.t += dt / DASH_TIME;
      const k = Math.min(1, this.dash.t);
      const e = k * k * (3 - 2 * k);
      this.player.position.lerpVectors(this.dash.from, this.dash.to, e);
      if (k >= 1) { this.floorY = this.dash.to.y; this.dash = null; }
      return;
    }

    // --- smooth turning about the player's head, so the world pivots around you
    if (allowTurn) {
      let a = 0;
      if (this.snapTurn) {
        this.yawVel = 0;
        if (Math.abs(input.turn) > 0.6 && !this.snapLatch) { this.snapLatch = true; a = -Math.sign(input.turn) * (Math.PI / 6); }
        else if (Math.abs(input.turn) < 0.3) this.snapLatch = false;
      } else {
        this.yawVel += (-input.turn * TURN_RATE - this.yawVel) * Math.min(1, TURN_SMOOTH * dt);
        if (Math.abs(this.yawVel) > 0.002) a = this.yawVel * dt;
      }
      if (a !== 0) {
        this.camera.getWorldPosition(this.head);
        const off = this.player.position.clone().sub(this.head).applyAxisAngle(THREE.Object3D.DEFAULT_UP, a);
        this.player.position.x = this.head.x + off.x;
        this.player.position.z = this.head.z + off.z;
        this.player.rotation.y += a;
        this.player.updateMatrixWorld(true);
      }
    }

    // --- walking, relative to where the head is looking
    this.camera.getWorldDirection(this.fwd).setY(0);
    if (this.fwd.lengthSq() < 1e-4) this.fwd.set(0, 0, -1);
    this.fwd.normalize();
    const thrown = this.push.lengthSq() > 0.01;
    if (this.wings && this.flying && !thrown) this.flying = false; // from hanging in the air into a glide
    this.gliding = this.wings && !this.grounded && !ferry && !this.flying && !thrown && !this.heavy && this.slamFrom === null && this.vy < 1 && this.altitude > 0.8;
    if (ferry) { this.push.set(0, 0, 0); this.flying = false; if (input.jump) this.onHopOff(); }
    const thrusting = this.push.lengthSq() > 0.01;
    if (thrusting && !this.flying && (this.forceLift ? this.push.y > 0 : this.push.y > (this.grounded ? LIFT_OFF : 3))) {
      this.flying = true;
      this.grounded = false;
      if (this.vy < 1.5) this.vy = 1.5;
    }
    const speed = this.flying ? (input.sprint ? FLY_DRIFT * 1.8 : FLY_DRIFT) : (input.sprint ? SPRINT : WALK) * (this.heavy ? 1.9 : 1);
    const mag = Math.min(1, Math.hypot(input.x, input.y));
    const wishX = (this.fwd.x * -input.y + -this.fwd.z * input.x) * speed;
    const wishZ = (this.fwd.z * -input.y + this.fwd.x * input.x) * speed;
    if (ferry) {
      const ease = 1 - Math.exp(-ferry.grip * dt), k = ferry.drift ? 1 : 0;
      this.vel.x += (ferry.vel.x + wishX * k - this.vel.x) * ease;
      this.vel.z += (ferry.vel.z + wishZ * k - this.vel.z) * ease;
      this.vy += (ferry.vel.y - this.vy) * (1 - Math.exp(-ferry.grip * 1.6 * dt));
      if (this.floorY > (this.limit === null ? CEILING : BATTLE_CEILING) && this.vy > 0) this.vy = 0;
    } else if (this.flying) {
      if (thrusting) {
        // under power: the push carries you, with a little drag so speed tops out
        const drag = Math.exp(-0.9 * dt);
        this.vel.x = this.vel.x * drag + (this.push.x + wishX * 1.5) * dt;
        this.vel.z = this.vel.z * drag + (this.push.z + wishZ * 1.5) * dt;
        // weight only works against a climb: pushing sideways or down, you don't sink on top of it
        this.vy = this.vy * drag + (this.push.y - (this.push.y > 0 ? FLY_GRAVITY : 0)) * dt;
      } else {
        // hovering: you settle to a stop and hang there, and the stick drifts you around
        const ease = 1 - Math.exp(-2.6 * dt);
        this.vel.x += (wishX - this.vel.x) * ease;
        this.vel.z += (wishZ - this.vel.z) * ease;
        this.vy *= Math.exp(-3.5 * dt);
      }
      const sp = Math.hypot(this.vel.x, this.vy, this.vel.z);
      if (sp > FLY_MAX) { const k = FLY_MAX / sp; this.vel.x *= k; this.vel.z *= k; this.vy *= k; }
      if (this.floorY > (this.limit === null ? CEILING : BATTLE_CEILING) && this.vy > 0) this.vy = 0;
      if (input.jump) this.flying = false; // let go and fall
    } else if (this.gliding) {
      // the nose of the glide is where you look: down is faster, up spends that speed on staying in the air
      const dive = THREE.MathUtils.clamp(-this.camera.getWorldDirection(this.now).y, -0.5, 0.9), speed = 9 + Math.max(0, dive) * 13 + Math.min(0, dive) * 8;
      const ease = 1 - Math.exp(-1.6 * dt);
      this.vel.x += (this.fwd.x * speed + wishX * 0.5 - this.vel.x) * ease;
      this.vel.z += (this.fwd.z * speed + wishZ * 0.5 - this.vel.z) * ease;
      this.vy += (-1.5 - Math.max(0, dive) * 11 - this.vy) * (1 - Math.exp(-3 * dt));
    } else {
      // ice underfoot keeps you sliding, and so does a fall at speed
      const hold = this.grounded ? 1 - 0.88 * this.slip(this.head.x, this.floorY, this.head.z) : Math.hypot(this.vel.x, this.vel.z) > SPRINT * 1.1 ? 0.06 : 1;
      const ease = 1 - Math.exp(-(mag > 0.01 ? ACCEL : ACCEL * 1.3) * hold * dt);
      this.vel.x += (wishX - this.vel.x) * ease;
      this.vel.z += (wishZ - this.vel.z) * ease;
      if (input.jump && this.grounded) { this.vy = JUMP * (this.heavy ? 1.7 : 1); this.grounded = false; this.onJump(); }
      this.vy -= GRAVITY * dt;
      if (this.slamFrom !== null) this.vy = -SLAM;
      else if (this.spent) this.vy = Math.max(this.vy, -GLIDE);
    }
    // in a battle flight is a leap, not a place to live: it tires, and only solid footing brings it back
    if (this.limit === null) { this.lift = 1; this.spent = false; } else if (ferry && ferry.cost > 0) {
      this.lift -= (dt * ferry.cost) / this.limit;
      if (this.lift <= 0) { this.lift = 0; this.spent = true; this.onSpent(); }
    } else if (this.flying) {
      if (!this.carried) this.lift -= (dt * (thrusting ? 1 : HOVER_COST)) / this.limit;
      if (this.lift <= 0) { this.lift = 0; this.flying = false; this.spent = true; this.onSpent(); }
    } else if (this.grounded) {
      this.lift = Math.min(1, this.lift + dt / REST);
      if (this.lift > 0.3) this.spent = false;
    }
    this.carried = false;
    this.push.set(0, 0, 0);
    this.forceLift = false;

    this.camera.getWorldPosition(this.head);
    const feet = new THREE.Vector3(this.head.x, this.floorY, this.head.z);
    const want = new THREE.Vector3(this.vel.x * dt, this.vy * dt, this.vel.z * dt);
    const { move, grounded } = this.physics.movePlayer(feet, want);
    this.grounded = grounded;
    if (this.flying && grounded && this.vy <= 0.2 && !thrusting) this.flying = false; // touched down
    this.player.position.x += move.x;
    this.player.position.z += move.z;
    this.floorY += move.y;
    if (grounded && this.vy < 0) this.vy = 0;
    if (this.slamFrom !== null && (grounded || ferry || this.flying)) { const d = this.slamFrom - this.floorY; this.slamFrom = null; if (grounded) this.onSlam(d); }
    // a safety net: never sink below the ground itself
    const g = this.groundY(this.head.x + move.x, this.head.z + move.z);
    if (this.floorY < g - 0.05) { this.floorY = g; if (this.vy < 0) { this.vy = 0; this.grounded = true; } }
    // if a wall stopped us, don't keep pushing into it
    if (dt > 0) {
      if (Math.abs(move.x) < Math.abs(want.x) * 0.5) this.vel.x *= 0.5;
      if (Math.abs(move.z) < Math.abs(want.z) * 0.5) this.vel.z *= 0.5;
    }
    // follow jumps exactly, but ease over steps and rubble so the view doesn't jolt
    const py = this.player.position.y;
    this.player.position.y = this.grounded ? py + (this.floorY - py) * Math.min(1, 14 * dt) : this.floorY;

    // stay inside the meadow
    const r = Math.hypot(this.head.x, this.head.z);
    if (this.haven) this.leash = r;
    const max = this.leash = Math.max(PLAY_RADIUS - 1, Math.min(this.leash, r));
    if (r > max) {
      this.player.position.x -= (this.head.x / r) * (r - max);
      this.player.position.z -= (this.head.z / r) * (r - max);
    }
  }
}
