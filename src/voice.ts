import * as THREE from 'three';
import type { Sfx } from './sound';
import SCRIPT from './script.json';
import { MISSIONS } from './story';
import { TEXT, TITLE } from './glass';

/**
 * Who says what, and when. Everything spoken is written in script.json (the
 * story's own lines are in story.ts). A line is heard if there is a recording
 * of it in src/voice, and it is always written under the picture, with the
 * name of whoever is talking: nobody should have to catch a boss's words over
 * the noise of the fight.
 */
type Lines = Record<string, Record<string, string[]>>;
const WHO: Record<string, { name: string; color: string }> = {
  narrator: { name: '', color: '#f3e6c8' }, colossus: { name: 'Colossus', color: '#ff8a66' }, serpent: { name: 'Lake Serpent', color: '#7fdcff' }, dragon: { name: 'Storm Dragon', color: '#c8b4ff' }, cinder: { name: 'Cinder King', color: '#ffae5a' },
  rival: { name: 'The Rival', color: '#d79aff' }, ashka: { name: 'Ashka', color: '#ffa066' }, maren: { name: 'Maren', color: '#8fd8ff' }, orrin: { name: 'Orrin', color: '#e8c080' }, sael: { name: 'Sael', color: '#dcd4ff' },
};
const FILES = import.meta.glob('./voice/*.mp3', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

const W = 1536, H = 256;

export interface Said { who: string; key: string; text: string; file: string; seconds: number }

export class Voices {
  /** 0 off, 1 soft, 2 full. */
  volume = 2;
  /** Whether there is anything to hear. */
  static readonly recorded = Object.keys(FILES).length > 0;
  /** The words under the picture. */
  readonly board: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** What is being said now, for the band to make room for. */
  now: Said | null = null;
  private left = 0;
  private total = 1;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private written = false;
  private next: { who: string; key: string; at: number; from?: () => THREE.Vector3; i?: number } | null = null;
  private clock = 0;
  /** Which way of saying it was used last, so that it is another one next time. */
  private turn = new Map<string, number>();
  private kept = new Map<string, Promise<AudioBuffer | null>>();
  private src: { node: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode; from?: () => THREE.Vector3 } | null = null;
  private last = { who: '', at: -99 };
  private readonly v = new THREE.Vector3();
  private readonly f = new THREE.Vector3();

  constructor(scene: THREE.Scene, private camera: THREE.Camera, private sfx: Sfx) {
    this.canvas.width = W; this.canvas.height = H;
    this.tex = new THREE.CanvasTexture(this.canvas); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.board = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4 * H / W), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.board.renderOrder = 46; this.board.visible = false; this.board.frustumCulled = false;
    scene.add(this.board);
    try { const n = Number(localStorage.getItem('staffcraft.voice') ?? 2); if (n >= 0 && n <= 2) this.volume = n; } catch { /* full, then */ }
  }

  setVolume(n: number) { this.volume = n; if (!n) this.hush(); try { localStorage.setItem('staffcraft.voice', String(n)); } catch { /* private browsing */ } }

  /**
   * Have somebody say something, `after` seconds from now. `from`: where they
   * are. `polite`: only if nobody is talking and nobody has been for a while.
   */
  tell(who: string, key: string, o: { after?: number; from?: () => THREE.Vector3; polite?: number } = {}) {
    if (!(SCRIPT as Lines)[who]?.[key]) return;
    if (o.polite && (this.now || this.next || this.clock - this.last.at < o.polite)) return;
    if (o.after) { this.next = { who, key, from: o.from, at: this.clock + o.after }; return; }
    this.next = null;
    const all = (SCRIPT as Lines)[who][key], id = `${who}-${key}`, n = this.turn.has(id) ? (this.turn.get(id)! + 1) % all.length : key === 'round' ? 0 : Math.floor(Math.random() * all.length);
    this.turn.set(id, n);
    this.begin({ who, key, text: all[n], file: `${id}-${n}`, seconds: 1.6 + all[n].length * 0.055 }, true, o.from);
  }

  /** The story: the words are on the banner already, so they are only read out. */
  mission(i: number, what: 'brief' | 'done', after = 0) {
    if (after) { this.next = { who: '', key: what, at: this.clock + after, i }; return; }
    const text = MISSIONS[i][what];
    this.next = null;
    this.begin({ who: 'narrator', key: what, text, file: `story-${i}-${what}`, seconds: 1.6 + text.length * 0.055 }, false);
  }

  /** Whoever was talking stops. */
  hush() {
    this.next = null; this.left = 0; this.now = null; this.written = false; this.board.visible = false;
    this.cut();
  }

  private cut() {
    const s = this.src, a = this.sfx.audio;
    if (!s || !a) return;
    this.src = null;
    s.gain.gain.setTargetAtTime(0, a.ctx.currentTime, 0.05);
    try { s.node.stop(a.ctx.currentTime + 0.3); } catch { /* it had finished */ }
  }

  private begin(s: Said, write: boolean, from?: () => THREE.Vector3) {
    this.cut();
    this.now = s; this.left = this.total = s.seconds; this.last = { who: s.who, at: this.clock };
    this.written = write;
    if (write) this.write(s);
    void this.play(s, from);
  }

  /** Have a line ready before it is wanted. */
  prepare(who: string) { if (Voices.recorded && this.volume) for (const f of Object.keys(FILES)) if (f.startsWith(`./voice/${who}-`)) void this.fetch(f.slice(8, -4)); }

  private fetch(file: string) {
    const url = FILES[`./voice/${file}.mp3`], a = this.sfx.audio;
    if (!url || !a) return Promise.resolve(null);
    let p = this.kept.get(file);
    if (!p) {
      p = fetch(url).then((r) => r.arrayBuffer()).then((b) => a.ctx.decodeAudioData(b)).catch(() => { this.kept.delete(file); return null; });
      this.kept.set(file, p);
      // a few minutes of talk is all that is worth holding on to
      if (this.kept.size > 40) this.kept.delete(this.kept.keys().next().value!);
    }
    return p;
  }

  private async play(s: Said, from?: () => THREE.Vector3) {
    if (!this.volume) return;
    const buf = await this.fetch(s.file), a = this.sfx.audio;
    if (!buf || !a || this.now !== s) return;
    const node = a.ctx.createBufferSource(), gain = a.ctx.createGain(), pan = a.ctx.createStereoPanner();
    node.buffer = buf; gain.gain.value = this.volume === 2 ? 1.35 : 0.65;
    node.connect(gain).connect(pan).connect(a.out);
    node.start();
    this.src = { node, gain, pan, from };
    node.onended = () => { node.disconnect(); gain.disconnect(); pan.disconnect(); if (this.src?.node === node) this.src = null; };
    this.left = this.total = buf.duration + 0.5;
  }

  private write(s: Said) {
    const g = this.canvas.getContext('2d')!, who = WHO[s.who] ?? WHO.narrator;
    g.clearRect(0, 0, W, H);
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
    g.font = `${who.name ? '500' : 'italic 500'} 54px ${TEXT}`;
    const rows = [''];
    for (const word of s.text.split(' ')) { if (g.measureText(rows[rows.length - 1] + word).width > W - 220) rows.push(''); rows[rows.length - 1] += `${word} `; }
    const wide = Math.max(...rows.map((r) => g.measureText(r.trim()).width)) + 110, top = who.name ? 58 : 20, h = top + rows.length * 62 + 26;
    const back = g.createLinearGradient(W / 2 - wide / 2, 0, W / 2 + wide / 2, 0);
    back.addColorStop(0, 'rgba(6,9,20,0)'); back.addColorStop(0.14, 'rgba(6,9,20,0.66)'); back.addColorStop(0.86, 'rgba(6,9,20,0.66)'); back.addColorStop(1, 'rgba(6,9,20,0)');
    g.fillStyle = back; g.fillRect(W / 2 - wide / 2, 0, wide, h);
    rows.forEach((r, i) => { g.fillStyle = who.name ? '#f6f3ec' : who.color; g.fillText(r.trim(), W / 2, top + 52 + i * 62); });
    if (who.name) { g.font = `400 34px ${TITLE}`; g.fillStyle = who.color; g.fillText(who.name.toUpperCase(), W / 2, 50); }
    this.tex.needsUpdate = true;
  }

  /** Every frame. `quiet`: a menu is up, or the title: nobody talks over those. */
  update(dt: number, quiet: boolean) {
    if (quiet) { this.board.visible = false; return; }
    this.clock += dt;
    if (this.next && this.clock >= this.next.at) { const { who, key, from, i } = this.next; if (i !== undefined) this.mission(i, key as 'brief'); else this.tell(who, key, { from }); }
    if (!this.now) { this.board.visible = false; return; }
    this.left -= dt; this.last.at = this.clock;
    if (this.left <= 0) { this.now = null; this.board.visible = false; return; }
    const cam = this.camera, m = this.board, big = cam.getWorldScale(this.v).x;
    if (this.src?.from) {
      // it comes from where they are, but never so far to one side that it is lost
      const e = cam.matrixWorld.elements, p = this.src.from(), d = this.v.setFromMatrixPosition(cam.matrixWorld).sub(p).negate().normalize();
      this.src.pan.pan.value = THREE.MathUtils.clamp((d.x * e[0] + d.y * e[1] + d.z * e[2]) / big, -1, 1) * 0.55;
    }
    if (!this.written) return;
    // under the middle of the view, and slow to follow a turn of the head
    cam.getWorldPosition(this.v); cam.getWorldDirection(this.f);
    const pitch = THREE.MathUtils.clamp(this.f.y, -0.35, 0.35); this.f.setY(0).normalize();
    const to = this.v.clone().addScaledVector(this.f, 3 * big); to.y += (pitch * 3 - 0.62) * big;
    m.position.sub(this.eye).add(this.v); this.eye.copy(this.v);
    if (!m.visible) m.position.copy(to); else m.position.lerp(to, Math.min(1, dt * 4));
    m.lookAt(this.v); m.scale.setScalar(big);
    m.visible = true;
    m.material.opacity = Math.min(1, (this.total - this.left) / 0.2, this.left / 0.35);
  }
  private readonly eye = new THREE.Vector3();
}
