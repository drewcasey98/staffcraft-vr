import * as THREE from 'three';
import type { Physics } from './physics';
import { PLAY_RADIUS } from './world';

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

/**
 * Moves the player rig. Walking eases in and out, turning is continuous,
 * and a capsule keeps you from walking through walls while letting you step
 * over rubble. Teleport is a quick glide instead of a cut.
 */
export class Locomotion {
  grounded = true;
  private vel = new THREE.Vector3();
  private vy = 0;
  private yawVel = 0;
  private floorY = 0; // where the physics says the feet are; the rig eases toward it
  private dash: { from: THREE.Vector3; to: THREE.Vector3; t: number } | null = null;
  private head = new THREE.Vector3();
  private fwd = new THREE.Vector3();

  constructor(private player: THREE.Group, private camera: THREE.Camera, private physics: Physics, private onJump: () => void = () => {}) {}

  /** Glide to a spot on the ground (used by teleport). */
  dashTo(target: THREE.Vector3) {
    this.camera.getWorldPosition(this.head);
    const to = this.player.position.clone();
    to.x += target.x - this.head.x;
    to.z += target.z - this.head.z;
    to.y = 0;
    this.dash = { from: this.player.position.clone(), to, t: 0 };
    this.vel.set(0, 0, 0);
    this.vy = 0;
  }

  update(dt: number, input: MoveInput, allowTurn: boolean) {
    if (this.dash) {
      this.dash.t += dt / DASH_TIME;
      const k = Math.min(1, this.dash.t);
      const e = k * k * (3 - 2 * k);
      this.player.position.lerpVectors(this.dash.from, this.dash.to, e);
      if (k >= 1) { this.floorY = this.dash.to.y; this.dash = null; }
      return;
    }

    // --- smooth turning about the player's head, so the world pivots around you
    if (allowTurn) {
      this.yawVel += (-input.turn * TURN_RATE - this.yawVel) * Math.min(1, TURN_SMOOTH * dt);
      if (Math.abs(this.yawVel) > 0.002) {
        this.camera.getWorldPosition(this.head);
        const a = this.yawVel * dt;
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
    const speed = input.sprint ? SPRINT : WALK;
    const mag = Math.min(1, Math.hypot(input.x, input.y));
    const wishX = (this.fwd.x * -input.y + -this.fwd.z * input.x) * speed;
    const wishZ = (this.fwd.z * -input.y + this.fwd.x * input.x) * speed;
    const ease = 1 - Math.exp(-(mag > 0.01 ? ACCEL : ACCEL * 1.3) * dt);
    this.vel.x += (wishX - this.vel.x) * ease;
    this.vel.z += (wishZ - this.vel.z) * ease;

    if (input.jump && this.grounded) { this.vy = JUMP; this.grounded = false; this.onJump(); }
    this.vy -= GRAVITY * dt;

    this.camera.getWorldPosition(this.head);
    const feet = new THREE.Vector3(this.head.x, this.floorY, this.head.z);
    const want = new THREE.Vector3(this.vel.x * dt, this.vy * dt, this.vel.z * dt);
    const { move, grounded } = this.physics.movePlayer(feet, want);
    this.grounded = grounded;
    this.player.position.x += move.x;
    this.player.position.z += move.z;
    this.floorY = Math.max(0, this.floorY + move.y);
    if (grounded && this.vy < 0) this.vy = 0;
    if (this.floorY <= 0 && this.vy < 0) { this.vy = 0; this.grounded = true; }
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
    const max = PLAY_RADIUS - 1;
    if (r > max) {
      this.player.position.x -= (this.head.x / r) * (r - max);
      this.player.position.z -= (this.head.z / r) * (r - max);
    }
  }
}
