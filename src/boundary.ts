import * as THREE from 'three';

/**
 * Draws the edge of the real play area (the boundary set up in the headset) as
 * a glowing line on the floor, so you can see where the room ends while the
 * game covers your view. Get close to it and a faint wall rises too.
 *
 * The headset reports the boundary as a simple outline on the floor (on a
 * Quest, a rectangle fitted inside whatever shape was drawn), and only when a
 * room-scale boundary is set. With a "stationary" boundary there is nothing to
 * draw.
 */
export class Boundary {
  /** Add this to the player rig: it lives in the rig's (real-room) coordinates. */
  readonly group = new THREE.Group();
  /** True once an outline has arrived from the headset. */
  ready = false;
  private space: XRBoundedReferenceSpace | null = null;
  private waited = 0;
  private points: THREE.Vector3[] = [];
  private line: THREE.Mesh | null = null;
  private wall: THREE.Mesh | null = null;
  private lineMat = new THREE.MeshBasicMaterial({ color: '#39e0ff', transparent: true, opacity: 0.75, depthTest: false, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
  private wallMat: THREE.ShaderMaterial;
  private m = new THREE.Matrix4();

  constructor() {
    // the wall is a grid that only shows near the head and hands
    this.wallMat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { near: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] }, color: { value: new THREE.Color('#39e0ff') } },
      vertexShader: `varying vec3 vPos; void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform vec3 near[3]; uniform vec3 color; varying vec3 vPos;
        void main() {
          float d = min(distance(vPos, near[0]), min(distance(vPos, near[1]), distance(vPos, near[2])));
          float show = 1.0 - smoothstep(0.25, 0.75, d);
          if (show < 0.01) discard;
          vec2 g = abs(fract(vec2(vPos.x + vPos.z, vPos.y) * 5.0) - 0.5);
          float grid = 1.0 - smoothstep(0.0, 0.07, min(g.x, g.y));
          gl_FragColor = vec4(mix(color, vec3(1.0, 0.35, 0.25), show * show), show * (0.12 + 0.7 * grid));
        }`,
    });
    this.group.renderOrder = 30;
  }

  /** Call when a session starts: asks the headset for its boundary. */
  start(session: XRSession, draw = true) {
    this.clear();
    this.group.visible = draw;
    this.waited = 0;
    session.requestReferenceSpace('bounded-floor').then((s) => { this.space = s as XRBoundedReferenceSpace; }).catch(() => { this.space = null; });
  }

  stop() { this.space = null; this.clear(); }

  private clear() {
    this.ready = false;
    this.points = [];
    for (const m of [this.line, this.wall]) if (m) { this.group.remove(m); m.geometry.dispose(); }
    this.line = this.wall = null;
  }

  /** Sets the outline directly, in rig coordinates (also used for testing without a headset). */
  setPoints(points: THREE.Vector3[]) {
    this.clear();
    if (points.length < 3) return;
    this.points = points.map((p) => p.clone().setY(0));
    const n = this.points.length;
    const w = 0.05;
    const cx = this.points.reduce((s, p) => s + p.x, 0) / n, cz = this.points.reduce((s, p) => s + p.z, 0) / n;
    const linePos: number[] = [], wallPos: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = this.points[i], b = this.points[(i + 1) % n];
      // a flat ribbon just inside the edge...
      const ax = a.x, az = a.z;
      const dir = new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize();
      const inw = new THREE.Vector3(-dir.z, 0, dir.x);
      if (inw.x * (cx - a.x) + inw.z * (cz - a.z) < 0) inw.negate();
      const a2 = new THREE.Vector3(ax, 0, az).addScaledVector(inw, w), b2 = new THREE.Vector3(b.x, 0, b.z).addScaledVector(inw, w);
      linePos.push(ax, 0.012, az, b.x, 0.012, b.z, b2.x, 0.012, b2.z, ax, 0.012, az, b2.x, 0.012, b2.z, a2.x, 0.012, a2.z);
      // ...and a wall above it that only shows when you are close
      wallPos.push(a.x, 0, a.z, b.x, 0, b.z, b.x, 2.2, b.z, a.x, 0, a.z, b.x, 2.2, b.z, a.x, 2.2, a.z);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(linePos, 3));
    this.line = new THREE.Mesh(lg, this.lineMat);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
    this.wall = new THREE.Mesh(wg, this.wallMat);
    for (const m of [this.line, this.wall]) { m.frustumCulled = false; m.renderOrder = 30; this.group.add(m); }
    this.ready = true;
  }

  /** Moves something round, `r` metres from its middle to its edge, to where all of it is inside. Returns how big it can be there. */
  shelter(at: THREE.Vector3, r: number, least: number) {
    if (!this.ready) return r;
    const n = this.points.length, mid = this.points.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(n).setY(at.y), from = at.clone();
    let best = this.distance(at) - 0.06, k0 = 0;
    for (let k = 1; k <= 24 && best < r; k++) {
      const d = this.distance(this.probe.lerpVectors(from, mid, k / 24)) - 0.06;
      if (d > best + 1e-3) { best = d; k0 = k; }
    }
    at.lerpVectors(from, mid, k0 / 24);
    return THREE.MathUtils.clamp(best, least, r);
  }
  private probe = new THREE.Vector3();

  /** Distance from a point (rig coordinates) to the nearest edge; negative when outside. */
  distance(p: THREE.Vector3) {
    let best = Infinity;
    let inside = false;
    const n = this.points.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const a = this.points[i], b = this.points[j];
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = THREE.MathUtils.clamp(((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t));
      if ((a.z > p.z) !== (b.z > p.z) && p.x < ((b.x - a.x) * (p.z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
    }
    return inside ? best : -best;
  }

  /**
   * Each frame in VR. `head` and the hands are in rig coordinates. While the
   * outline hasn't arrived yet this keeps asking (the headset can take a few
   * frames to supply it).
   */
  update(dt: number, frame: XRFrame | null, base: XRReferenceSpace | null, head: THREE.Vector3, hands: (THREE.Vector3 | null)[], time: number) {
    if (!this.ready && this.space && frame && base && this.waited < 6) {
      this.waited += dt;
      const geo = this.space.boundsGeometry;
      const pose = geo && geo.length >= 3 ? frame.getPose(this.space, base) : null;
      if (pose) {
        this.m.fromArray(pose.transform.matrix);
        this.setPoints(geo.map((p) => new THREE.Vector3(p.x, 0, p.z).applyMatrix4(this.m)));
      }
    }
    if (!this.ready) return;
    // brighter as you near the edge, and pulsing once you are right on it
    const d = this.distance(head);
    const k = THREE.MathUtils.clamp(1 - d / 0.9, 0, 1);
    this.lineMat.opacity = 0.5 + 0.5 * k * (0.75 + 0.25 * Math.sin(time * 9));
    this.lineMat.color.set('#39e0ff').lerp(new THREE.Color('#ff5a40'), k * k);
    const near = this.wallMat.uniforms.near.value as THREE.Vector3[];
    near[0].copy(head);
    near[1].copy(hands[0] ?? head);
    near[2].copy(hands[1] ?? head);
  }
}
