import * as THREE from 'three';
import type { Physics } from './physics';
import type { Segments } from './effects';
import type { Aim } from './spells';

/**
 * Shows exactly where a spell will land: a thin laser from the hand and a
 * reticle on whatever it hits. The reticle draws on top of everything and
 * keeps the same apparent size at any distance.
 */
export class AimGuide {
  private reticle = new THREE.Group();
  private ring: THREE.Mesh;
  private dot: THREE.Mesh;
  private ground: THREE.Mesh;
  private mat: THREE.MeshBasicMaterial;
  private color = new THREE.Color();
  private time = 0;

  constructor(scene: THREE.Scene, private physics: Physics, private segs: Segments) {
    this.mat = new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 40), this.mat);
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(0.2, 16), this.mat);
    // four little ticks make it read as a target rather than a plain circle
    for (let i = 0; i < 4; i++) {
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.5), this.mat);
      tick.position.set(Math.sin((i * Math.PI) / 2) * 1.35, Math.cos((i * Math.PI) / 2) * 1.35, 0);
      tick.rotation.z = (-i * Math.PI) / 2;
      tick.renderOrder = 30;
      this.reticle.add(tick);
    }
    this.ring.renderOrder = this.dot.renderOrder = 30;
    this.reticle.add(this.ring, this.dot);
    this.reticle.visible = false;
    scene.add(this.reticle);

    // a wide ring on the ground, shown for spells that land in an area
    this.ground = new THREE.Mesh(
      new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.7, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
    );
    this.ground.visible = false;
    scene.add(this.ground);
  }

  hide() { this.reticle.visible = false; this.ground.visible = false; }

  /** `area` > 0 also draws a ground ring of that radius (Meteor). `laser` false hides the beam line. */
  update(dt: number, aim: Aim | null, color: THREE.Color, camera: THREE.Camera, area: number, laser: boolean) {
    this.time += dt;
    if (!aim) { this.hide(); return; }
    const hit = this.physics.raycast(aim.origin, aim.dir, 70);
    const dist = hit ? hit.distance : 45;
    const point = hit ? hit.point : aim.origin.clone().addScaledVector(aim.dir, dist);
    this.color.copy(color);
    this.mat.color.copy(color).lerp(new THREE.Color('#ffffff'), 0.35);
    this.mat.opacity = hit ? 0.95 : 0.4;

    if (laser) {
      // brighter near the hand, fainter in the distance
      const mid = aim.origin.clone().lerp(point, Math.min(1, 6 / dist));
      this.segs.line(aim.origin, mid, 0.0035, this.color.clone().multiplyScalar(0.8));
      if (dist > 6) this.segs.line(mid, point, 0.006, this.color.clone().multiplyScalar(0.35));
    }

    const eye = camera.getWorldPosition(new THREE.Vector3());
    const eyeDist = eye.distanceTo(point);
    this.reticle.visible = true;
    this.reticle.position.copy(point);
    this.reticle.lookAt(eye);
    const pulse = 1 + Math.sin(this.time * 6) * 0.06;
    this.reticle.scale.setScalar(THREE.MathUtils.clamp(eyeDist * 0.014, 0.012, 1) * pulse);
    this.reticle.rotateZ(this.time * 0.6);

    this.ground.visible = area > 0 && !!hit;
    if (this.ground.visible) {
      this.ground.position.set(point.x, Math.max(0.04, Math.min(point.y, 0.3)), point.z);
      this.ground.scale.setScalar(area);
      (this.ground.material as THREE.MeshBasicMaterial).color.copy(color);
    }
  }
}
