import * as THREE from 'three';

/** Things small people say, over their heads: a slip of paper with a name and a line on it, always turned to the reader and always the same size to the eye. */
interface Slip { mesh: THREE.Mesh; pen: CanvasRenderingContext2D; map: THREE.CanvasTexture; at: THREE.Vector3 | null; lift: number; t: number; dur: number; who: unknown }
const W = 640, H = 200, OLD = 0.35;

export class Bubbles {
  private slips: Slip[] = [];
  private v = new THREE.Vector3();
  constructor(private scene: THREE.Scene, private camera: THREE.Camera, count = 3) {
    for (let i = 0; i < count; i++) {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W / H, 1).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
      mesh.visible = false; mesh.renderOrder = 42; mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.slips.push({ mesh, pen: c.getContext('2d')!, map, at: null, lift: 0, t: 0, dur: 0, who: null });
    }
  }

  /** `at` is followed for as long as the slip is up. Somebody who speaks again takes back what they said before. */
  say(who: { name: string }, line: string, at: THREE.Vector3, lift: number, dur = 1.6 + line.length * 0.045) {
    const s = this.slips.find((o) => o.at && o.who === who) ?? this.slips.find((o) => !o.at) ?? this.slips.reduce((a, b) => (a.t / a.dur > b.t / b.dur ? a : b));
    s.at = at; s.lift = lift; s.t = 0; s.dur = dur; s.who = who;
    this.write(s, who.name, line);
  }
  lift(who: unknown, lift: number) { for (const s of this.slips) if (s.who === who) s.lift = lift; }
  hush(who?: unknown) { for (const s of this.slips) if (!who || s.who === who) { s.at = null; s.mesh.visible = false; } }

  private write(s: Slip, name: string, line: string) {
    const g = s.pen;
    g.clearRect(0, 0, W, H);
    let size = 44;
    g.font = `600 ${size}px "Barlow", system-ui, sans-serif`;
    // on two lines if it is long, broken where the halves are most alike
    let rows = [line];
    if (g.measureText(line).width > W - 90) {
      const w = line.split(' ');
      let best = Infinity;
      for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' '), b = w.slice(i).join(' '), k = Math.max(g.measureText(a).width, g.measureText(b).width); if (k < best) { best = k; rows = [a, b]; } }
      size = Math.min(40, Math.floor((size * (W - 80)) / best));
      g.font = `600 ${size}px "Barlow", system-ui, sans-serif`;
    }
    const wide = Math.max(...rows.map((r) => g.measureText(r).width), 150) + 60, tall = 46 + rows.length * (size + 4), x = (W - wide) / 2, y = H - 30 - tall;
    g.fillStyle = 'rgba(255,248,230,0.96)'; g.strokeStyle = '#7a5a34'; g.lineWidth = 4;
    g.beginPath(); g.roundRect(x, y, wide, tall, 22);
    g.moveTo(W / 2 - 18, y + tall - 1); g.lineTo(W / 2, H - 6); g.lineTo(W / 2 + 18, y + tall - 1);
    g.stroke(); g.fill();
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillStyle = '#a8682a'; const f = g.font; g.font = '700 25px "Barlow", system-ui, sans-serif'; g.fillText(name, W / 2, y + 32);
    g.font = f; g.fillStyle = '#33241a';
    rows.forEach((r, i) => g.fillText(r, W / 2, y + 36 + (i + 1) * (size + 2) - 4));
    s.map.needsUpdate = true;
  }

  update(dt: number) {
    const eye = this.camera.getWorldPosition(this.v);
    for (const s of this.slips) {
      if (!s.at) continue;
      s.t += dt;
      if (s.t > s.dur) { s.at = null; s.mesh.visible = false; continue; }
      const m = s.mesh, d = Math.max(0.1, eye.distanceTo(s.at)), pop = Math.min(1, s.t / 0.14), out = Math.min(1, (s.dur - s.t) / OLD);
      m.visible = true;
      m.position.copy(s.at); m.position.y += s.lift + d * 0.008;
      m.scale.setScalar(d * 0.105 * (pop < 1 ? pop * (2 - pop) : 1));
      m.quaternion.copy(this.camera.getWorldQuaternion(new THREE.Quaternion()));
      (m.material as THREE.MeshBasicMaterial).opacity = out;
    }
  }
}
