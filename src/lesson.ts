import * as THREE from 'three';
import type { Fx } from './effects';
import { even, PERFECT, type RuneId } from './glyphs';
import { drawRune, RUNES, type Rune, type Runes } from './runes';
import { TITLE, word } from './glass';

/**
 * How anyone finds out about drawing spells, in two parts. The lesson hangs a
 * board in the air: a light runs along the shape, you follow it with your
 * finger, and it goes on to the next one once you have it. The crib is a small
 * strip of all nine shapes that comes up whenever a finger is held out to draw,
 * with the one you seem to be drawing lit up.
 */
const ORDER: RuneId[] = ['circle', 'fang', 'triangle', 'bolt', 'peaks', 'heart', 'eight', 'spiral', 'star'];
const HOW: Record<RuneId, string> = {
  circle: 'Once round, and back to where you began', fang: 'Down, then up, like a V', triangle: 'Three straight sides, and close it', bolt: 'A slash, a step across, a slash',
  peaks: 'Up, down, up, down, like an M', heart: 'Out of the dip, round, and back up', eight: 'An eight lying on its side', spiral: 'From the middle outward, twice round', star: 'Five long strokes without letting go',
};
const PX = 1400; // canvas pixels to a metre of board
const W = 0.6, H = 0.72, MID = 0.015, SHAPE = 0.15;
const BY = new Map(RUNES.map((r) => [r.id, r]));
const ease = (k: number) => k * k * (3 - 2 * k);

interface Sheet { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; pen: CanvasRenderingContext2D; tex: THREE.CanvasTexture; w: number; h: number; said: string }

export class Lesson {
  on = false;
  /** Which of the nine is being taught. */
  private at = 0;
  private t = 0;
  private wait = 0;
  private done = 0;
  private shown = 0;
  private misses = 0;
  private group = new THREE.Group();
  private board: Sheet; private line: Sheet;
  private path: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private crib: Sheet; private cribK = 0; private out = 0;
  private penWas = false; private seen = 0;
  /** How it is done differs between bare hands and controllers. */
  hands: () => boolean = () => true;
  onSay: (title: string, sub: string, color: string) => void = () => {};
  onEnd: () => void = () => {};

  constructor(private rig: THREE.Object3D, private runes: Runes, private fx: Fx) {
    this.board = this.sheet(W, H, 7);
    this.line = this.sheet(W, 0.11, 9);
    this.line.mesh.position.set(0, -H / 2 + 0.075, 0.004);
    this.crib = this.sheet(0.84, 0.12, 7);
    const g = new THREE.BufferGeometry(), n = 128;
    for (const [k, s] of [['position', 3], ['aAt', 2]] as const) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * 2 * s), s));
    const index: number[] = [];
    for (let i = 0; i < n - 1; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    g.setIndex(index);
    this.path = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uHead: { value: 0 }, uA: { value: 0 }, uColor: { value: new THREE.Color() } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: 'attribute vec2 aAt; varying vec2 vAt; void main() { vAt = aAt; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */`uniform float uHead, uA; uniform vec3 uColor; varying vec2 vAt;
        void main() {
          float d = abs(vAt.x), core = 1.0 - smoothstep(0.12, 0.34, d), glow = pow(max(0.0, 1.0 - d), 2.0), back = uHead - vAt.y;
          float tail = back < 0.0 ? 0.0 : exp(-back * 7.0), head = exp(-pow(back * 42.0, 2.0));
          vec3 c = uColor * (core * 0.30 + glow * 0.10) + mix(uColor, vec3(1.0), core * 0.7) * tail * (core + glow * 0.5) + vec3(1.0) * head * glow * 1.4;
          gl_FragColor = vec4(c * uA, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    this.path.frustumCulled = false; this.path.renderOrder = 8; this.path.position.set(0, MID, 0.003);
    this.group.add(this.board.mesh, this.line.mesh, this.path);
    this.group.visible = this.crib.mesh.visible = false;
    rig.add(this.group, this.crib.mesh);
  }

  private sheet(w: number, h: number, order: number): Sheet {
    const c = document.createElement('canvas'); c.width = Math.round(w * PX); c.height = Math.round(h * PX);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    mesh.renderOrder = order;
    return { mesh, pen: c.getContext('2d')!, tex, w: c.width, h: c.height, said: '' };
  }
  private glass(s: Sheet, r: number, color: string) {
    const g = s.pen;
    g.clearRect(0, 0, s.w, s.h);
    g.beginPath(); g.roundRect(4, 4, s.w - 8, s.h - 8, r);
    const f = g.createLinearGradient(0, 0, 0, s.h); f.addColorStop(0, 'rgba(18,25,52,0.88)'); f.addColorStop(1, 'rgba(9,13,30,0.88)');
    g.fillStyle = f; g.fill(); g.strokeStyle = color; g.lineWidth = 3; g.stroke();
  }

  start() {
    this.on = true; this.at = 0; this.done = 0; this.shown = 0; this.placed = false;
    this.next(0);
  }
  stop() { if (!this.on) return; this.on = false; this.onEnd(); }

  private get rune(): Rune { return BY.get(ORDER[this.at])!; }
  private next(i: number) {
    this.at = i; this.t = 0; this.wait = 0; this.misses = 0;
    const r = this.rune, s = this.board, g = s.pen, m = s.w / 2;
    this.glass(s, 34, `${r.color}88`);
    word(g, r.name, m, 84, { size: 62, font: TITLE, weight: 400, color: r.color, align: 'center', max: s.w - 60 });
    word(g, r.hint.split(': ')[1].replace(/^./, (c) => c.toUpperCase()), m, 130, { size: 30, color: '#e6ebf7', align: 'center', max: s.w - 60 });
    word(g, HOW[r.id], m, s.h - 190, { size: 32, color: '#ffd98a', align: 'center', max: s.w - 60 });
    ORDER.forEach((id, k) => { g.beginPath(); g.arc(m + (k - 4) * 34, s.h - 32, k === i ? 9 : 6, 0, 7); g.fillStyle = k < i ? BY.get(id)!.color : k === i ? '#ffffff' : 'rgba(255,255,255,0.22)'; g.fill(); });
    s.tex.needsUpdate = true;
    // the shape, as a ribbon with a light that runs along it
    const p = PERFECT[r.id]; let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (const [a, b] of p) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
    const k = (SHAPE * 2) / Math.max(x1 - x0, y1 - y0), n = 128, e = even(p, n), pos = this.path.geometry.attributes.position as THREE.BufferAttribute, at = this.path.geometry.attributes.aAt as THREE.BufferAttribute;
    for (let j = 0; j < n; j++) {
      const a = e[Math.max(0, j - 1)], b = e[Math.min(n - 1, j + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
      for (const o of [0, 1]) { const w = (o ? 1 : -1) * 0.016; pos.setXYZ(j * 2 + o, (e[j][0] - (x0 + x1) / 2) * k + nx * w, (e[j][1] - (y0 + y1) / 2) * k + ny * w, 0); at.setXY(j * 2 + o, o ? 1 : -1, j / (n - 1)); }
    }
    pos.needsUpdate = at.needsUpdate = true;
    (this.path.material.uniforms.uColor.value as THREE.Color).set(r.color);
    this.line.said = '';
  }

  private say(text: string, color: string) {
    const s = this.line, key = text + color;
    if (s.said === key) return;
    s.said = key;
    s.pen.clearRect(0, 0, s.w, s.h);
    s.pen.fillStyle = `${color}22`; s.pen.beginPath(); s.pen.roundRect(34, 22, s.w - 68, 74, 37); s.pen.fill(); s.pen.strokeStyle = `${color}99`; s.pen.lineWidth = 2; s.pen.stroke();
    word(s.pen, text, s.w / 2, 70, { size: 30, weight: 600, color, align: 'center', max: s.w - 110 });
    s.tex.needsUpdate = true;
  }

  /** A shape was read. */
  drew(r: Rune) {
    if (!this.on || this.done > 0) return;
    if (r.id === this.rune.id) { this.done = 0.001; this.fx.sfx.restore(); }
    else { this.misses++; this.note = [`That was ${r.name}. Now this one`, 3]; }
  }
  /** One that means nothing was. */
  missed() { if (this.on && !this.done) { this.misses++; this.note = [this.misses < 2 ? 'Nearly. One line, a little bigger' : 'Go slower, and stop still at the end', 3.5]; } }
  private note: [string, number] = ['', 0];
  private placed = false;
  private from = new THREE.Vector3();
  private v = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();

  /** Puts something before the eyes, upright, this far off and this much higher than they look. */
  private before(o: THREE.Object3D, head: THREE.Vector3, look: THREE.Quaternion, far: number, up: number, tilt: number) {
    this.rig.getWorldQuaternion(this.q).invert().multiply(look);
    const yaw = this.e.setFromQuaternion(this.q, 'YXZ').y, eye = this.rig.worldToLocal(this.v.copy(head));
    o.position.set(eye.x - Math.sin(yaw) * far, eye.y + up, eye.z - Math.cos(yaw) * far);
    o.rotation.set(tilt, yaw, 0, 'YXZ');
    return eye;
  }

  /** `pen`: a finger (or the staff) is out to draw. `free`: drawing is possible just now. */
  update(dt: number, head: THREE.Vector3, look: THREE.Quaternion, pen: boolean, free: boolean) {
    if (pen && !this.penWas) this.seen = 0;
    this.penWas = pen; this.seen += dt;
    this.shown = THREE.MathUtils.clamp(this.shown + (this.on && free ? dt : -dt) / 0.35, 0, 1);
    this.group.visible = this.shown > 0;
    if (this.on && free) this.teach(dt, head, look, pen);
    for (const m of [this.board.mesh, this.line.mesh]) m.material.opacity = ease(this.shown);
    this.path.material.uniforms.uA.value = ease(this.shown) * (this.runes.drawing ? 0.55 : 1);
    this.group.scale.setScalar(0.9 + 0.1 * ease(this.shown));

    // the crib
    this.out = pen && free && !this.on ? this.out + dt : 0;
    const want = this.out > 0.7 || (this.cribK > 0 && this.out > 0), was = this.cribK;
    this.cribK = THREE.MathUtils.clamp(this.cribK + (want ? dt / 0.2 : -dt / 0.45), 0, 1);
    this.crib.mesh.visible = this.cribK > 0;
    if (!this.cribK) return;
    if (!was) this.before(this.crib.mesh, head, look, 0.8, 0.25, 0.28);
    this.crib.mesh.material.opacity = ease(this.cribK) * 0.95;
    const now = this.runes.guess, key = now ?? 'none';
    if (this.crib.said === key) return;
    this.crib.said = key;
    this.glass(this.crib, 26, 'rgba(255,217,138,0.4)');
    const g = this.crib.pen, step = (this.crib.w - 30) / 9;
    g.lineJoin = g.lineCap = 'round';
    ORDER.forEach((id, i) => {
      const r = BY.get(id)!, x = 15 + (i + 0.5) * step, hot = id === now;
      if (hot) { g.fillStyle = `${r.color}38`; g.beginPath(); g.roundRect(x - step / 2 + 3, 12, step - 6, this.crib.h - 24, 16); g.fill(); g.strokeStyle = r.color; g.lineWidth = 3; g.stroke(); }
      g.strokeStyle = r.color; g.lineWidth = hot ? 8 : 5; drawRune(g, id, x, 66, 32);
      word(g, r.name, x, 144, { size: 20, weight: 600, color: hot ? '#ffffff' : '#c9d2ea', align: 'center', max: step - 8 });
    });
    this.crib.tex.needsUpdate = true;
  }

  private teach(dt: number, head: THREE.Vector3, look: THREE.Quaternion, pen: boolean) {
    if (!this.placed || this.rig.worldToLocal(this.v.copy(head)).distanceTo(this.from) > 0.9) { this.from.copy(this.before(this.group, head, look, 0.62, -0.06, -0.05)); this.placed = true; }
    this.t += dt; this.note[1] -= dt;
    const u = this.path.material.uniforms, r = this.rune;
    if (this.done > 0) {
      // it is held in the hand until it is cast; the lesson goes on when it has been, or after a while
      this.done += dt;
      u.uHead.value = 1.2;
      const held = !!this.runes.loaded;
      if (held && this.done < 9) this.say(this.hands() ? 'Got it! Pinch to cast it where you point' : 'Got it! Pull the trigger to cast it', '#9fffb4');
      else { this.say('Got it!', '#9fffb4'); this.wait += dt; }
      if (this.done < 1.2 || this.wait < 0.9) return;
      this.done = 0; this.note = ['', 0];
      if (this.at + 1 < ORDER.length) { this.next(this.at + 1); this.fx.sfx.tick(); return; }
      this.stop();
      this.onSay('You know all nine', 'Draw them anywhere, even in a fight', '#ffd98a');
      return;
    }
    const slow = 1.5 + even(PERFECT[r.id]).length / 64 + (r.id === 'star' || r.id === 'spiral' ? 1.6 : 0.4);
    u.uHead.value = ((this.t % (slow + 0.7)) / slow);
    if (this.note[1] > 0) this.say(this.note[0], '#ffb08a');
    else if (pen) this.say(this.runes.drawing ? 'Follow the light, then stop still' : 'I can see it. Draw!', '#9fffb4');
    else this.say(this.hands() ? 'Point your right finger, fold the others' : 'Hold B, and draw with the end of the staff', '#ffffff');
  }
}
