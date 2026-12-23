import * as THREE from 'three';
import type { Stage } from './stage';

/**
 * What happened in a battle: the numbers, and the moments worth remembering,
 * each with a picture taken as it happened. The results screen is made of it.
 */

export interface Moment { text: string; at: number; worth: number; pic: string }
/** Everything the results screen says. */
export interface Report {
  won: boolean; title: string; sub: string; mode: string; name: string; color: string;
  /** S to D, or null when it was lost or is not graded. */
  grade: string | null;
  /** Instead of a grade: a medal won in a trial. */
  medal: { name: string; color: string } | null;
  stars: number | null;
  score: number; best: number; record: boolean;
  /** Lost: how close it was. */
  close: string;
  level: string; levelColor: string;
  stats: [string, string][];
  moments: Moment[];
  earned: { text: string; color: string }[];
  /** What the main button says. */
  again: string;
}

const WIDE = 480, HIGH = 320, KEEP = 3;
/** What the words that flash up over an enemy are worth, and how the album puts them. */
const SHOUTS: Record<string, [number, string]> = {
  SEVERED: [8, 'You took its arm'], 'BROUGHT DOWN': [10, 'Out of the sky'], 'CORE EXPOSED': [6, 'The core, laid bare'], 'OVER THE EDGE': [7, 'Over the edge'],
  ELECTRIFIED: [5, 'Water, then lightning'], FIRESTORM: [6, 'Fire, then wind'], SHATTERED: [6, 'Frozen, then broken'], STAGGERED: [4, 'Off its feet'], 'MISSED IT': [5, 'It swung at nothing'],
  'FROZEN SOLID': [4, 'Frozen solid'],
};
const MANY = ['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];

export class Tally {
  on = false;
  time = 0; dealt = 0; taken = 0; hits = 0; kills = 0; counters = 0; streak = 0; run = 0; combos = 0; plates = 0; limbs = 0; most = 0; lowest = 100;
  moments: Moment[] = [];
  /** Where each picture is kept, by the name the menu asks for. */
  readonly album = new Map<string, THREE.WebGLRenderTarget>();
  private due: { m: Moment; at: THREE.Vector3; t: number; tall: number } | null = null;
  private rest = 0;
  private burst = { n: 0, t: -9, at: new THREE.Vector3() };
  private eye = new THREE.PerspectiveCamera(46, WIDE / HIGH, 0.05, 1600);
  private v = new THREE.Vector3();
  private shot = 0;

  /** The words over the fight, which are not part of the picture. */
  readonly words = new THREE.Group();

  constructor(private stage: Stage) {}

  begin() {
    this.on = true;
    this.time = this.dealt = this.taken = this.hits = this.kills = this.counters = this.streak = this.run = this.combos = this.plates = this.limbs = this.most = 0;
    this.lowest = 100;
    this.moments = [];
    this.due = null; this.rest = 0; this.burst.n = 0;
  }
  end() { this.on = false; }

  shout(word: string, at: THREE.Vector3) {
    if (!this.on) return;
    if (word === 'SEVERED') this.limbs++;
    else if (word === 'ARMOR BROKEN' || word === 'CORE EXPOSED') this.plates++;
    else if (word === 'ELECTRIFIED' || word === 'FIRESTORM' || word === 'SHATTERED' || word === 'SCALDED') this.combos++;
    const s = SHOUTS[word];
    if (s) this.moment(s[1], s[0], at, 0.4, 5);
  }
  countered(at: THREE.Vector3) {
    if (!this.on) return;
    this.counters++;
    this.streak = Math.max(this.streak, ++this.run);
    if (this.run >= 3) this.moment(`${MANY[Math.min(8, this.run)]} blows turned aside in a row`, 5 + Math.min(5, this.run), at); else this.moment('Turned aside at the last instant', 4.5, at);
  }
  struck(amount: number, left: number, from: THREE.Vector3) {
    if (!this.on) return;
    this.hits++; this.taken += amount; this.run = 0;
    const was = this.lowest;
    this.lowest = Math.min(this.lowest, Math.max(0, left));
    if (left > 0 && left <= 15 && was > 15) this.moment(`Down to ${Math.ceil(left)} health, and still standing`, 7.5, from);
  }
  felled(at: THREE.Vector3, name: string | null, tall = 4) {
    if (!this.on) return;
    this.kills++;
    const b = this.burst;
    if (this.time - b.t < 1.1) b.n++; else b.n = 1;
    b.t = this.time; b.at.copy(at);
    this.most = Math.max(this.most, b.n);
    if (name) this.moment(name, 14, at, 0.25, tall);
    else if (b.n > 1) this.moment(`${MANY[Math.min(8, b.n)]} at once`, 4 + b.n * 1.5, at);
  }

  /** Something to remember, `worth` this much. A picture of it is taken a moment later, when there is more to see. */
  moment(text: string, worth: number, at: THREE.Vector3, wait = 0.1, tall = 4) {
    if (this.due) { if (worth <= this.due.m.worth) return; }
    else if (worth < 12 && this.rest > 0) return;
    const same = this.moments.find((m) => m.text === text), least = this.moments.length < KEEP ? null : this.moments.reduce((a, b) => (b.worth < a.worth ? b : a));
    if (same ? same.worth > worth || (same.worth === worth && worth < 12) : least && least.worth >= worth) return;
    this.due = { m: { text, worth, at: this.time, pic: '' }, at: at.clone(), t: wait, tall };
  }

  update(dt: number) {
    if (!this.on) return;
    this.time += dt;
  }

  /** Takes the picture that is due, if one is. Call between a frame of the game and drawing it. `hide`: what is not part of the scene. */
  expose(realDt: number, renderer: THREE.WebGLRenderer, scene: THREE.Scene, hide: THREE.Object3D[]) {
    const d = this.due;
    this.rest -= realDt;
    if (!d || (d.t -= realDt) > 0) return;
    this.due = null;
    this.rest = 7; // it costs a drawing of the whole scene, so not often
    const same = this.moments.find((m) => m.text === d.m.text);
    const out = same ?? (this.moments.length < KEEP ? null : this.moments.reduce((a, b) => (b.worth < a.worth ? b : a)));
    if (out) this.moments.splice(this.moments.indexOf(out), 1);
    const used = new Set(this.moments.map((m) => m.pic));
    let name = 'moment-0';
    for (let i = 0; i < KEEP; i++) if (!used.has(`moment-${i}`)) name = `moment-${i}`;
    d.m.pic = name;
    this.moments.push(d.m);
    let to = this.album.get(name);
    if (!to) {
      to = new THREE.WebGLRenderTarget(WIDE, HIGH, { samples: 0 });
      // drawn just as the screen is (its tones and colours), and read back as they are
      (to as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
      to.texture.colorSpace = THREE.SRGBColorSpace;
      this.album.set(name, to);
    }
    to.texture.userData.here = true; to.texture.userData.shot = ++this.shot;
    const { eye, stage } = this, target = renderer.getRenderTarget(), xr = renderer.xr.enabled, was = hide.map((o) => o.visible);
    // from your side of it, a little to the right and low, far enough off to see all of it and near enough to make it big
    const back = this.v.subVectors(stage.head, d.at), far = back.length(), want = Math.max(d.tall * 1.5, Math.min(far, d.tall * 2.1));
    if (far < 0.8) back.set(0, 0, -1).applyQuaternion(stage.look).negate();
    back.y = 0; back.normalize();
    // the first of these with nothing in the way
    let best = -1;
    for (const turn of [0.35, -0.35, 0.8, -0.8, 1.4, -1.4, 0]) {
      const x = back.x * Math.cos(turn) + back.z * Math.sin(turn), z = back.z * Math.cos(turn) - back.x * Math.sin(turn);
      const to = new THREE.Vector3(d.at.x + x * want, 0, d.at.z + z * want);
      to.y = Math.max(stage.ground(to.x, to.z) + 1.3, d.at.y - want * 0.12);
      const way = to.clone().sub(d.at), long = way.length();
      way.divideScalar(long);
      // from the picture's edge of it outward: whatever it is made of doesn't count
      const start = d.at.clone().addScaledVector(way, Math.min(d.tall * 0.8, long * 0.5)), hit = stage.physics.raycast(start, way, long), free = hit ? hit.distance : long;
      if (free > best) { best = free; eye.position.copy(hit ? start.addScaledVector(way, Math.max(0.5, free - 0.6)) : to); }
      if (!hit) break;
    }
    eye.up.set(0, 1, 0); eye.lookAt(d.at.x, d.at.y + d.tall * 0.06, d.at.z);
    eye.updateMatrixWorld(true);
    hide.forEach((o) => { o.visible = false; });
    this.words.visible = false;
    renderer.xr.enabled = false;
    renderer.setRenderTarget(to);
    renderer.clear();
    renderer.render(scene, eye);
    renderer.setRenderTarget(target);
    renderer.xr.enabled = xr;
    hide.forEach((o, i) => { o.visible = was[i]; });
    this.words.visible = true;
  }

}

export const clockOf = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
export const GRADES: Record<string, string> = { S: '#ffd24a', A: '#9fe39a', B: '#7fd0ff', C: '#d8c0ff', D: '#c8ccd8' };
/** A grade for so many points out of 100. */
export const gradeOf = (points: number) => (points >= 88 ? 'S' : points >= 72 ? 'A' : points >= 55 ? 'B' : points >= 38 ? 'C' : 'D');
