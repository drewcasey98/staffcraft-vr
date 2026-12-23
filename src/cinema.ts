import * as THREE from 'three';
import type { Enemy } from './enemies';
import type { Stage } from './stage';
import type { Music } from './music';
import type { Mount } from './mount';
import { ease } from './enemies';
import { TEXT, TITLE } from './glass';

/**
 * The moments that are staged: the title when the headset goes on, and the
 * entrance of a boss with its name burning in the air below it. The view is
 * never taken from the player (in a headset that is sickening): everything
 * happens in front of them, and they look at it.
 */

const W = 2048, H = 640;

export interface Words { over?: string; name: string; under?: string; color: string }

/** Big lettering that burns itself into the air and burns away again. */
export class Lettering {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  readonly u;
  /** How much of the width the name takes, 0 to 1. */
  wide = 1;

  constructor(scene: THREE.Scene) {
    this.canvas.width = W; this.canvas.height = H;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.u = { uText: { value: this.tex }, uIn: { value: 0 }, uOut: { value: 0 }, uSweep: { value: 0 }, uTime: { value: 0 }, uHot: { value: new THREE.Color() } };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, H / W), new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D uText; uniform float uIn, uOut, uSweep, uTime; uniform vec3 uHot; varying vec2 vUv;
        float h( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f *= f * ( 3.0 - 2.0 * f ); return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ); }
        void main() {
          vec4 t = texture2D( uText, vUv );
          if ( t.a < 0.004 ) discard;
          float grain = 0.6 * n( vUv * vec2( 60.0, 19.0 ) ) + 0.4 * n( vUv * vec2( 150.0, 47.0 ) );
          float far = mix( abs( vUv.x - 0.5 ) * 2.0, vUv.x, uSweep );
          float k = uIn * 1.45 - far - 0.35 * grain;
          float o = uOut * 1.75 - 0.5 * ( 1.0 - vUv.y ) - 0.9 * grain - 0.12;
          float a = smoothstep( 0.0, 0.05, k ) * ( 1.0 - smoothstep( 0.0, 0.05, o ) );
          float hot = exp( - max( k, 0.0 ) * 7.0 ) * step( uIn, 0.999 ) + exp( - abs( o ) * 13.0 ) * step( 0.001, uOut );
          vec3 ink = t.rgb / t.a;
          ink = mix( ink, uHot * 1.6 + 0.35, clamp( hot, 0.0, 1.0 ) );
          gl_FragColor = vec4( ink, t.a * a );
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.renderOrder = 44;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  write(w: Words, sweep: boolean) {
    const g = this.canvas.getContext('2d')! as CanvasRenderingContext2D & { letterSpacing: string };
    g.clearRect(0, 0, W, H);
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
    /** Letters spread apart, with the light of their own colour around them. Returns how wide they came out. */
    const line = (text: string, y: number, size: number, font: string, space: number, fill: string | CanvasGradient, glow: number) => {
      let s = size, wide = Infinity;
      for (; wide > W - 130; s *= 0.94) { g.font = `${font.startsWith('B') ? 500 : 400} ${s}px ${font}`; g.letterSpacing = `${(space * s).toFixed(1)}px`; wide = g.measureText(text).width; }
      const x = W / 2 + (space * s) / 2;
      g.shadowColor = 'rgba(4,6,14,0.95)'; g.shadowBlur = 26; g.fillStyle = 'rgba(4,6,14,0.75)';
      g.fillText(text, x, y); g.fillText(text, x, y);
      g.shadowColor = w.color; g.shadowBlur = glow; g.fillStyle = fill;
      g.fillText(text, x, y);
      g.shadowBlur = 0;
      g.fillText(text, x, y);
      return wide;
    };
    const metal = g.createLinearGradient(0, 180, 0, 400);
    metal.addColorStop(0, '#ffffff'); metal.addColorStop(0.45, '#fff1d6'); metal.addColorStop(0.62, w.color); metal.addColorStop(1, '#fff6e4');
    const wide = line(w.name.toUpperCase(), 390, 236, TITLE, 0.1, metal, 46);
    this.wide = wide / W;
    if (w.over) line(w.over, 128, 62, TITLE, 0.06, '#f3ead8', 14);
    // a rule under it, with a stone set in the middle
    const half = Math.min(W / 2 - 60, wide * 0.5 + 40), y = 458, rule = g.createLinearGradient(W / 2 - half, 0, W / 2 + half, 0);
    rule.addColorStop(0, 'rgba(255,255,255,0)'); rule.addColorStop(0.25, w.color); rule.addColorStop(0.75, w.color); rule.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = 'rgba(4,6,14,0.5)'; g.fillRect(W / 2 - half * 0.8, y - 5, half * 1.6, 12);
    g.fillStyle = rule; g.fillRect(W / 2 - half, y - 2, half - 34, 5); g.fillRect(W / 2 + 34, y - 2, half - 34, 5);
    g.save(); g.translate(W / 2, y); g.rotate(Math.PI / 4); g.shadowColor = w.color; g.shadowBlur = 20; g.fillStyle = w.color; g.fillRect(-13, -13, 26, 26); g.fillStyle = '#fffaf0'; g.fillRect(-6, -6, 12, 12); g.restore();
    if (w.under) line(w.under, 560, 60, TEXT, 0.05, '#e9edf7', 12);
    this.tex.needsUpdate = true;
    this.u.uHot.value.set(w.color);
    this.u.uSweep.value = sweep ? 1 : 0;
    this.u.uIn.value = this.u.uOut.value = 0;
    this.mesh.visible = true;
  }
}

/** What each of them is called when they arrive, besides their name. */
const SAID: Record<string, { name?: string; over: string }> = {
  colossus: { over: 'The hill that stood up' }, serpent: { over: 'What the lake was keeping' }, dragon: { over: 'It was never only weather' }, cinder: { over: 'He set fire to his own crown' },
  rival: { over: 'Your equal, until today' }, ashka: { name: 'Ashka', over: 'She has never stepped back' }, maren: { name: 'Maren', over: 'The lake does as she asks' },
  orrin: { name: 'Orrin', over: 'Older than the stones he keeps' }, sael: { name: 'Sael', over: 'He has not touched the ground in years' },
};
const NAMES: Record<string, string> = { colossus: 'Colossus', serpent: 'Lake Serpent', dragon: 'Storm Dragon', cinder: 'Cinder King', rival: 'The Rival' };
const COLORS: Record<string, string> = { colossus: '#ff6a40', serpent: '#5fd0ff', dragon: '#b8a0ff', cinder: '#ff9a3a', rival: '#c878ff', ashka: '#ff8a3a', maren: '#5fc8ff', orrin: '#e0b068', sael: '#cfc4ff' };

const EXPOSURE = 1.12;
const IN = 1.1, STAY = 2.7, OUT = 1;

export class Cinema {
  private readonly words: Lettering;
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private show: { e: Enemy; t: number; card: number; color: THREE.Color; id: string } | null = null;
  private opening: { t: number; done: () => void; at: THREE.Vector3; fwd: THREE.Vector3; place: string; quit: number } | null = null;
  /** Everyone who has been met since the page was opened: the second time, they get to the point. */
  private readonly met = new Set<string>();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private stage: Stage, private music: Music, private mount: Mount, private renderer: THREE.WebGLRenderer) {
    this.words = new Lettering(scene);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(30, 24, 16), new THREE.MeshBasicMaterial({ color: '#04060e', side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.dome.renderOrder = 38; this.dome.frustumCulled = false; this.dome.visible = false;
    scene.add(this.dome);
  }

  get board() { return this.words.mesh; }
  /** Someone is making an entrance: the fight has not begun. */
  get staging() { return !!this.show && this.show.e.entering >= 0; }
  /** The title is on: nothing else should be shown or said. */
  get titles() { return !!this.opening; }

  // --- entrances

  /** `brief`: only the end of it (there is a battle going on). */
  entrance(e: Enemy, brief = false) {
    if (!e.entrance) return;
    const again = brief || this.met.has(e.kind);
    if (!brief) this.met.add(e.kind);
    e.arrive(again);
    this.show = { e, t: e.entering, card: -1, color: new THREE.Color(COLORS[e.kind] ?? '#ffd98a'), id: e.kind };
    this.words.mesh.visible = false;
  }

  private stageBoss(dt: number) {
    const s = this.show!, { e } = s, world = this.stage.world;
    if (!e.alive && s.card < 0) { this.show = null; world.setMood('#000', 0); return; }
    if (e.entering >= 0) {
      s.t = e.entering;
      // the day goes out of everything else
      if (e.kind !== 'dragon') world.setMood('#0c1024', 0.7, 0.3);
      this.dimTo = 0.6;
      if (e.entering > e.entrance!.name - 0.4) this.stage.fx.glowAt(this.v.copy(e.pos).lerp(this.stage.head, Math.min(0.4, 5 / Math.max(1, e.pos.distanceTo(this.stage.head)))), s.color, e.scale > 2 ? 5 : 7);
      if (s.card < 0 && e.entering >= e.entrance!.name) { s.card = 0; this.card(s.id, e); }
    } else if (s.t > 0) { s.t = 0; if (e.kind !== 'dragon') world.setMood('#000', 0); }
    if (s.card < 0) return;
    s.card += dt;
    const u = this.words.u, c = s.card;
    u.uIn.value = Math.min(1, c / IN); u.uOut.value = Math.max(0, (c - IN - STAY) / OUT);
    // it drifts toward you as slowly as smoke
    this.words.mesh.scale.multiplyScalar(1 + dt * 0.012);
    if (c < IN) this.sparks(dt, 0.5 + 0.5 * u.uIn.value, s.color, 70);
    if (c > IN + STAY && c < IN + STAY + OUT * 0.8) this.sparks(dt, -1, s.color, 90);
    if (c > IN + STAY + OUT) { this.words.mesh.visible = false; this.show = null; }
  }

  /** The name is up: time for them to say something themselves. */
  onNamed: (e: Enemy) => void = () => {};
  /** The letters are lit. */
  onTitle: () => void = () => {};

  private card(id: string, e: Enemy) {
    const { head } = this.stage, said = SAID[id];
    this.words.write({ over: said?.over, name: said?.name ?? NAMES[id] ?? id, color: COLORS[id] ?? '#ffd98a' }, false);
    // below its feet, close enough to be in front of them
    const at = this.v.subVectors(e.pos, head), far = Math.hypot(at.x, at.z), d = THREE.MathUtils.clamp(far * 0.55, 5, 15);
    const low = Math.atan2((e.kind === 'dragon' ? e.pos.y - 5 : e.root.y) - head.y, far) - 0.13, up = Math.tan(Math.max(-0.17, low)) * d;
    this.words.mesh.position.set(head.x + (at.x / (far || 1)) * d, head.y + up, head.z + (at.z / (far || 1)) * d);
    this.words.mesh.lookAt(head);
    this.words.mesh.scale.setScalar(d * 0.98);
    this.music.sting('name');
    this.onNamed(e);
    this.stage.onHaptic(0.7, 140);
  }

  /** Embers off the lettering: where it is catching (`k` across it, both ways out from the middle), or all over (-1). */
  private sparks(dt: number, k: number, color: THREE.Color, rate: number, sweep = false) {
    const m = this.words.mesh, s = m.scale.x, wide = this.words.wide;
    for (let n = rate * dt + Math.random(); n >= 1; n--) {
      const x = k < 0 ? (Math.random() - 0.5) * wide : sweep ? k - 0.5 : (k - 0.5) * (Math.random() < 0.5 ? -1 : 1);
      if (Math.abs(x) > wide * 0.52) continue;
      this.v.set(x, (Math.random() - 0.5) * 0.12 - 0.03, 0).applyMatrix4(m.matrixWorld);
      this.w.set((Math.random() - 0.5) * 0.09, 0.03 + Math.random() * 0.12, (Math.random() - 0.5) * 0.06).multiplyScalar(s);
      this.stage.fx.glow.emit(this.v, this.w, color, 0.7 + Math.random() * 0.9, { size: 0.004 * s * (1 + Math.random()), drag: 0.8, gravity: 0.012 * s });
    }
  }

  // --- the title

  /** Plays the title in front of the player, wherever they are looking. `place`: the line under it. */
  title(place: string, done: () => void) {
    const { stage } = this, fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(stage.look).setY(0);
    if (fwd.lengthSq() < 0.01) fwd.set(0, 0, -1);
    this.opening = { t: 0, done, at: stage.head.clone(), fwd: fwd.normalize(), place, quit: 0 };
    this.stage.fx.glow.order(41);
    this.dome.visible = true;
    this.dome.material.opacity = 1;
    this.words.mesh.visible = false;
  }

  /** The player has seen enough. True if there was something to cut short. */
  skip() {
    const o = this.opening;
    if (!o || o.t < 0.8) return !!o;
    if (!o.quit) { o.quit = o.t; }
    return true;
  }

  private playTitle(dt: number) {
    const o = this.opening!, { stage, words } = this, { fx, head } = stage, was = o.t;
    o.t += dt;
    const t = o.t, at = (x: number) => was < x && t >= x, u = words.u, gold = GOLD;
    this.dome.position.copy(head);
    // it hangs in front of where they are, as a place and not as a sticker
    if (at(0.55)) {
      o.at.copy(head); o.fwd.set(0, 0, -1).applyQuaternion(stage.look).setY(0).normalize();
      words.write({ name: 'Staffcraft', under: o.place, color: '#ffb84a' }, true);
      words.mesh.position.copy(o.at).addScaledVector(o.fwd, 7).setY(o.at.y + 0.9);
      words.mesh.lookAt(o.at.x, o.at.y + 0.2, o.at.z);
      words.mesh.scale.setScalar(10.4);
      words.mesh.updateMatrixWorld();
      this.music.sting('title');
      fx.sfx.charge(2.2);
    }
    if (t > 0.55 && t < 3.3) {
      const k = Math.min(1, (t - 0.55) / 2.45);
      u.uIn.value = k;
      this.sparks(dt, Math.min(1, k * 1.45 - 0.15), gold, 170, true);
      if (Math.random() < dt * 9) fx.sfx.crack();
    } else if (t >= 3.3) u.uIn.value = 1;
    // the last letter catches, and there is a world behind it
    if (at(3.3)) { fx.sfx.boom(2); fx.sfx.whoosh(); stage.onHaptic(0.8, 220); this.sparks(1, -1, gold, 150); }
    if (at(3.9) && !o.quit) this.flyover(o.at, o.fwd);
    if (at(4.6) && !o.quit) this.onTitle();
    const end = o.quit ? o.quit + 0.1 : 8.2;
    // the world stays in the dark behind the letters, and the light comes up as they go
    const reveal = Math.max(ease(t, 3.3, 5) * 0.5, ease(t, end, end + 1.3));
    this.dome.material.opacity = 1 - reveal;
    u.uOut.value = Math.max(0, (t - end) / 1.1);
    if (t > end && t < end + 0.9) this.sparks(dt, -1, gold, 160);
    if (t < end + 1.1) return;
    words.mesh.visible = this.dome.visible = false;
    fx.glow.order(6);
    this.opening = null;
    o.done();
  }

  /** A dragon goes over, low, from behind, and away up the valley. */
  private flyover(from: THREE.Vector3, fwd: THREE.Vector3) {
    const side = new THREE.Vector3(-fwd.z, 0, fwd.x), { stage } = this;
    let near = false;
    this.mount.pass((t, out) => {
      const k = t / 5.2, s = -46 + 230 * k;
      out.copy(from).addScaledVector(fwd, s).addScaledVector(side, 4 + 40 * k * k).setY(from.y + 11 + 20 * (1 - Math.min(1, k * 4)) ** 2 + 34 * k * k);
      if (!near && s > -8) { near = true; stage.fx.sfx.at(out).roar(); stage.shake(stage.head, 2); }
      return k < 1;
    });
  }

  /** How much light there is, against the usual: it goes down for an entrance, as it does in a theatre. */
  private dim = 1;
  private dimTo = 1;

  update(realDt: number) {
    this.dimTo = 1;
    this.words.u.uTime.value += realDt;
    if (this.opening) this.playTitle(Math.min(realDt, 0.05));
    if (this.show) this.stageBoss(realDt);
    this.dim += (this.dimTo - this.dim) * Math.min(1, realDt * 2.2);
    this.renderer.toneMappingExposure = EXPOSURE * this.dim;
  }
}

const GOLD = new THREE.Color('#ffa83a');
