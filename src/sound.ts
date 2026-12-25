import * as THREE from 'three';

/** One part of a sound: a sweep of filtered noise or a gliding tone. */
type Part = { tone: boolean; at: number; dur: number; f0: number; f1: number; gain: number; type: string; swell: boolean };
/** A sound that is playing now. */
type Voice = { src: AudioBufferSourceNode; gain: GainNode; end: AudioNode; until: number; loud: number };

const RATE = 32000;
/** More than this at once is mush, and work for a headset. */
const VOICES = 18;

/**
 * The sound kit. There are no audio files: every sound is written below as a
 * few sweeps and tones. Each one is mixed down once, away from the game, and
 * kept, so playing it costs next to nothing however busy the fight is.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private hum: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode } | null = null;
  private lastThud = 0;
  /** While a sound is being written down, its parts go here. */
  private parts: Part[] = [];
  private level = 1;
  private kept = new Map<string, AudioBuffer>();
  private making = new Set<string>();
  private queue: Promise<unknown> = Promise.resolve();
  private last = new Map<string, number>();
  private voices: Voice[] = [];
  private ear = new THREE.Vector3();
  private right = new THREE.Vector3(1, 0, 0);
  private ahead = new THREE.Vector3(0, 0, -1);
  private stuck = { at: 0, seen: 0 };
  private root: Sfx = this;
  /** For a sound with a place in the world: how it reaches the player from there. */
  private spot = { gain: 1, pan: 0, lag: 0, cut: 0 };

  /** Must be called from a user gesture (click / Enter VR). */
  /** Effects have a tap of their own, so that they can be turned down and the music left alone. */
  private bus: GainNode | null = null;
  /** 0 off, 1 soft, 2 full. */
  volume = 2;
  setVolume(level: number) {
    this.volume = level;
    if (this.ctx && this.bus) this.bus.gain.setTargetAtTime(LOUD[level], this.ctx.currentTime, 0.05);
    try { localStorage.setItem('staffcraft.sound', String(level)); } catch { /* private browsing */ }
  }

  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    // a slightly bigger buffer than the default rides out a busy moment
    this.ctx = new AudioContext({ latencyHint: 0.04 });
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.8;
    this.bus = this.ctx.createGain();
    this.bus.gain.value = LOUD[this.volume];
    this.bus.connect(this.out);
    // a compressor keeps the biggest blasts loud without crackling
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.25;
    this.out.connect(comp).connect(this.ctx.destination);
    // headsets pause the sound when the menu opens or they are taken off, and do not always start it again
    this.ctx.onstatechange = () => { if (this.ctx!.state !== 'running' && document.visibilityState === 'visible') void this.ctx!.resume().catch(() => { /* the next tap will do it */ }); };
    this.noise = this.ctx.createBuffer(1, RATE * 2, RATE);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // make the ones a fight needs first, one after another in the background
    for (const [name, ...args] of FIRST) this.prepare(name, args);
  }

  private weather: { rain: GainNode; wind: GainNode } | null = null;
  /** The sound of rain and wind, which goes on all the time: two gentle loops, turned up and down. */
  bed(rain: number, wind: number) {
    const c = this.ctx;
    if (!c || !this.out || !this.noise) return;
    if (!this.weather) {
      if (rain + wind < 0.01) return;
      const loop = (type: BiquadFilterType, f: number, q: number) => {
        const s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
        s.buffer = this.noise; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0;
        s.connect(b).connect(g).connect(this.bus!); s.start(0, Math.random());
        return g;
      };
      this.weather = { rain: loop('bandpass', 2600, 0.4), wind: loop('bandpass', 320, 0.8) };
    }
    this.weather.rain.gain.setTargetAtTime(rain * 0.22, c.currentTime, 0.4);
    this.weather.wind.gain.setTargetAtTime(wind, c.currentTime, 0.4);
  }

  /** The audio engine, for the music (null until the first click). */
  get audio() { return this.ctx && this.out ? { ctx: this.ctx, out: this.out } : null; }
  /** How many sounds are playing, for tests. */
  get busy() { return this.voices.length; }

  /** Every frame: where the player's ears are. */
  listen(pos: THREE.Vector3, fwd: THREE.Vector3, up: THREE.Vector3) {
    this.ear.copy(pos); this.ahead.copy(fwd); this.right.crossVectors(fwd, up).normalize();
    const c = this.ctx;
    if (!c) return;
    // running but not moving means the device let go of it: ask again, about once a second
    const now = performance.now();
    if (c.currentTime !== this.stuck.at) { this.stuck.at = c.currentTime; this.stuck.seen = now; } else if (now - this.stuck.seen > 1200) {
      this.stuck.seen = now;
      void (c.state === 'running' ? c.suspend().then(() => c.resume()) : c.resume()).catch(() => { /* the next tap will do it */ });
    }
  }

  /**
   * The same sounds, coming from a place in the world: `sfx.at(p).boom()`.
   * Distance makes them quieter, duller and later, as it does outdoors, and
   * ones behind you are a little muffled. This only does sums: rubble calls it
   * hundreds of times a second, and most of those are too quiet to play.
   */
  at(p: THREE.Vector3): Sfx {
    const r = this.root, dx = p.x - r.ear.x, dy = p.y - r.ear.y, dz = p.z - r.ear.z, d = Math.hypot(dx, dy, dz);
    const here = Object.create(r) as Sfx, near = Math.min(1, d / 1.5), k = 1 / Math.max(d, 0.01);
    const side = (dx * r.right.x + dy * r.right.y + dz * r.right.z) * k, front = (dx * r.ahead.x + dy * r.ahead.y + dz * r.ahead.z) * k;
    here.spot = {
      gain: 7 / (7 + 0.75 * Math.max(0, d - 7)),
      pan: side * 0.85 * near,
      lag: Math.min(0.5, d / 340),
      cut: 18000 / (1 + Math.max(0, d - 8) / 22) * (1 - 0.55 * near * Math.max(0, -front)),
    };
    return here;
  }

  /** Write down one sound's parts by running its recipe. */
  private write(name: Sound, args: number[]) {
    const r = this.root;
    r.parts = []; r.level = 1;
    (RECIPES[name] as (...a: number[]) => void).apply(r, args);
    return { parts: r.parts, level: r.level };
  }

  /** Mix a sound down and keep it. */
  private prepare(name: Sound, args: number[], then?: (b: AudioBuffer) => void) {
    const key = name + args.join();
    if (this.kept.has(key) || this.making.has(key)) return;
    this.making.add(key);
    const { parts } = this.write(name, args), noise = this.noise!;
    const run = async () => {
      const c = new OfflineAudioContext(1, Math.ceil(RATE * (Math.max(...parts.map((p) => p.at + p.dur)) + 0.03)), RATE);
      for (const p of parts) mix(c, p, noise);
      const b = await c.startRendering();
      this.kept.set(key, b); this.making.delete(key);
      then?.(b);
    };
    // something wanted now goes ahead of the ones being made in advance
    if (then) void run(); else this.queue = this.queue.then(run);
  }

  /** Play a sound by name. All the methods below come through here. */
  private play(name: Sound, given: number[]) {
    const r = this.root, c = r.ctx;
    if (!c || !r.noise) return;
    // lengths and sizes go in steps, so that a few recordings cover them all
    const args = given.map((v) => Math.round(v * 4) / 4), now = c.currentTime;
    let level = 1;
    if (name === 'rumble') { level = given[1] ?? 0.6; args[1] = 1; if (args[0] === undefined) args[0] = 2.5; }
    const key = name + args.join(), spot = this.spot;
    // the same thing twice in the same instant is only louder
    if (now - (r.last.get(key) ?? -1) < 0.045) return;
    r.last.set(key, now);
    const b = r.kept.get(key);
    if (b) r.start(b, level, spot);
    else r.prepare(name, args, (made) => { if (c.currentTime - now < 0.2) r.start(made, level, spot); });
  }

  private start(b: AudioBuffer, level: number, spot: { gain: number; pan: number; lag: number; cut: number }) {
    const c = this.ctx!, now = c.currentTime, loud = level * spot.gain;
    if (loud < 0.02) return;
    if (this.voices.length >= VOICES) {
      // make room by ending whatever matters least
      let least = this.voices[0];
      const worth = (v: Voice) => v.loud * Math.min(1, Math.max(0, v.until - now));
      for (const v of this.voices) if (worth(v) < worth(least)) least = v;
      if (worth(least) > loud * b.duration) return;
      this.voices.splice(this.voices.indexOf(least), 1);
      least.gain.gain.setTargetAtTime(0, now, 0.012); least.src.stop(now + 0.06);
    }
    const src = c.createBufferSource(), gain = c.createGain();
    src.buffer = b; src.playbackRate.value = 0.95 + Math.random() * 0.1; // never quite the same twice
    gain.gain.value = loud;
    let end: AudioNode = gain;
    if (spot.cut && spot.cut < 13000) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = spot.cut; end = end.connect(f); }
    if (Math.abs(spot.pan) > 0.03) { const p = c.createStereoPanner(); p.pan.value = spot.pan; end = end.connect(p); }
    src.connect(gain); end.connect(this.bus!);
    const v: Voice = { src, gain, end, until: now + spot.lag + b.duration, loud };
    // let go of it the moment it ends, rather than whenever the browser next tidies up
    src.onended = () => { src.disconnect(); gain.disconnect(); end.disconnect(); const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); };
    src.start(now + spot.lag);
    this.voices.push(v);
  }

  private noiseHit(dur: number, f0: number, f1: number, gain: number, type: BiquadFilterType = 'lowpass', delay = 0) {
    this.parts.push({ tone: false, at: delay, dur, f0, f1, gain, type, swell: false });
  }
  private tone(dur: number, f0: number, f1: number, gain: number, type: OscillatorType = 'sine', delay = 0, swell = false) {
    this.parts.push({ tone: true, at: delay, dur, f0, f1, gain, type, swell });
  }

  cast() { this.noiseHit(0.35, 2500, 600, 0.25, 'bandpass'); this.tone(0.25, 500, 180, 0.12, 'triangle'); }
  boom(size = 1) {
    const k = Math.min(size, 6);
    this.noiseHit(0.9 + k * 0.5, 1100, 40, Math.min(1.4, 0.7 + k * 0.2));
    this.tone(0.5 + k * 0.35, 110, 30, 0.7, 'sine');
    if (k > 1.5) { this.tone(1.2 + k * 0.4, 62, 24, 0.9, 'sine'); this.noiseHit(1.6 + k * 0.5, 300, 30, 0.6, 'lowpass', 0.08); }
    if (k > 3) { this.noiseHit(3.5, 180, 25, 0.8, 'lowpass', 0.25); this.noiseHit(0.25, 6000, 800, 0.7, 'highpass'); }
  }
  /** A long low rumble (a mountain sliding, a colossus walking). */
  rumble(dur = 2.5, gain = 0.6) { this.level = gain; this.noiseHit(dur, 120, 30, 1, 'lowpass'); this.tone(dur, 48, 30, 0.7, 'sine'); }
  /** The ring of a blade: a bright metallic sweep. */
  blade() { this.noiseHit(0.18, 9000, 2500, 0.6, 'highpass'); this.tone(0.9, 2400, 1900, 0.12, 'sine'); this.tone(0.9, 3620, 3000, 0.07, 'sine'); this.noiseHit(0.6, 3000, 200, 0.35, 'bandpass', 0.06); }
  ice() { this.noiseHit(0.3, 6000, 2000, 0.4, 'highpass'); this.tone(0.5, 1800, 900, 0.1, 'triangle'); this.tone(0.6, 2700, 1300, 0.07, 'triangle', 0.04); this.noiseHit(0.5, 900, 150, 0.35, 'lowpass'); }
  timeStop() { this.tone(1.4, 700, 40, 0.5, 'sine'); this.tone(1.4, 1050, 60, 0.25, 'sine'); this.noiseHit(1.2, 5000, 100, 0.3, 'lowpass'); }
  timeResume() { this.tone(0.7, 60, 800, 0.4, 'sine', 0, true); this.noiseHit(0.7, 200, 5000, 0.3, 'bandpass'); }
  /** A counter at the last instant: a struck bell. */
  perfect() { for (const [f, g, d] of [[1318.5, 0.2, 1.6], [1975.5, 0.13, 1.3], [2637, 0.09, 1.0], [659.3, 0.16, 1.9]]) this.tone(d, f, f * 0.998, g, 'sine'); this.noiseHit(0.12, 9000, 4000, 0.25, 'highpass'); this.tone(0.9, 90, 38, 0.6, 'sine'); }
  /** Armour giving way. */
  /** A small brass bell on a table. */
  bell() { for (const [f, g, d] of [[1046.5, 0.2, 2.2], [2093, 0.12, 1.5], [2510, 0.08, 1.2], [3720, 0.05, 0.8], [523.3, 0.07, 2.4]]) this.tone(d, f, f * 0.998, g, 'sine'); this.noiseHit(0.04, 5200, 3000, 0.16, 'bandpass'); }
  clang() { for (const [f, g] of [[312, 0.2], [747, 0.16], [1240, 0.12], [1893, 0.08]]) this.tone(0.9, f, f * 0.97, g, 'triangle'); this.noiseHit(0.4, 3800, 300, 0.7, 'bandpass'); this.tone(0.4, 120, 40, 0.6, 'sine'); }
  /** One breath of a roaring beam; call it every tenth of a second or so while it lasts. */
  sear() { this.noiseHit(0.28, 1800, 700, 0.3, 'bandpass'); this.tone(0.26, 74, 66, 0.3, 'sawtooth'); }
  /** A huge thing about to do something terrible. */
  growl(dur = 1.2) { this.tone(dur, 52, 74, 0.5, 'sawtooth', 0, true); this.tone(dur, 78, 110, 0.25, 'square', 0, true); this.noiseHit(dur, 200, 700, 0.3, 'lowpass'); }
  /** Someone frightened, a short way off. Higher for the small. */
  cry(size = 1) { const f = 520 / size; this.tone(0.16, f, f * 1.5, 0.12, 'triangle'); this.tone(0.3, f * 1.5, f * 0.9, 0.12, 'triangle', 0.15); this.noiseHit(0.35, 1800, 900, 0.05, 'bandpass'); }
  tick() { this.tone(0.05, 1500, 1400, 0.12, 'square'); }
  /** A run of small plates folding into place. */
  plates() { for (let i = 0; i < 7; i++) this.tone(0.05, 900 + i * 210 + (i % 2) * 340, 700 + i * 180, 0.07, 'triangle', 0.05 + i * 0.045); }
  charge(dur: number) { this.tone(dur, 90, 520, 0.3, 'sawtooth', 0, true); this.noiseHit(dur, 300, 4000, 0.15, 'bandpass'); }
  zap() { this.noiseHit(0.15, 5000, 1500, 0.35, 'highpass'); this.tone(0.2, 900, 200, 0.15, 'sawtooth'); }
  /** Small people talking, too far down to make out a word. `who`: 0 a deep voice, 1 most people, 2 a child. `mood` 1: at the top of it. */
  babble(who = 1, mood = 0) {
    const f = [150, 235, 390][who] * (mood ? 1.35 : 1);
    const n = 4 + who;
    for (let i = 0; i < n; i++) {
      const at = i * (mood ? 0.085 : 0.105), k = [1, 1.18, 0.94, 1.26, 1.05, 0.9][(i * 5 + who) % 6] * (mood ? 1.06 ** i : 0.985 ** i);
      this.tone(0.085, f * k, f * k * (i % 2 ? 1.12 : 0.92), 0.075, 'sawtooth', at);
      this.tone(0.075, f * k * 3.1, f * k * 2.6, 0.05, 'sine', at);
    }
  }
  /** A wolf, some way off, telling the others where it is. Higher for the small. */
  howl(size = 1) { const f = 300 / size; this.tone(0.6, f, f * 1.62, 0.16, 'triangle', 0, true); this.tone(1.5, f * 1.62, f * 1.55, 0.17, 'triangle', 0.55); this.tone(0.9, f * 1.55, f * 0.95, 0.1, 'triangle', 1.7); this.tone(1.6, f * 3.24, f * 3.1, 0.025, 'sine', 0.5); this.noiseHit(2.2, 900, 600, 0.02, 'bandpass', 0.2); }
  /** A deer that has seen something. */
  snort() { this.noiseHit(0.2, 1500, 500, 0.4, 'bandpass'); this.tone(0.14, 260, 150, 0.12, 'sawtooth'); }
  /** A bird. `who`: 0 a crow, 1 a dove. */
  chirp(who = 0) { if (who) { this.tone(0.22, 470, 560, 0.09, 'sine'); this.tone(0.42, 520, 430, 0.09, 'sine', 0.26); } else for (const d of [0, 0.3]) { this.tone(0.19, 760, 560, 0.07, 'sawtooth', d); this.noiseHit(0.19, 1900, 1200, 0.12, 'bandpass', d); } }
  /** A dozen pairs of wings at once. */
  flutter() { for (let i = 0; i < 12; i++) this.noiseHit(0.07, 1500 + (i % 3) * 500, 500, 0.2 * (1 - i / 15), 'bandpass', i * 0.065); }
  hurt() { this.tone(0.3, 180, 70, 0.6, 'sawtooth'); this.noiseHit(0.2, 800, 200, 0.4); }
  enemyDie() { this.noiseHit(0.7, 700, 60, 0.6); this.tone(0.6, 200, 50, 0.4, 'triangle'); }
  roar() { this.tone(1.3, 110, 55, 0.6, 'sawtooth'); this.tone(1.3, 83, 40, 0.5, 'square'); this.noiseHit(1.2, 500, 100, 0.4); }
  warn() { this.tone(0.18, 660, 660, 0.18, 'square'); this.tone(0.18, 660, 660, 0.18, 'square', 0.24); }
  fanfare(up: boolean) {
    const notes = up ? [392, 523, 659, 784] : [392, 330, 262, 196];
    notes.forEach((f, i) => { this.tone(0.5, f, f, 0.22, 'triangle', i * 0.16); this.tone(0.5, f * 2, f * 2, 0.07, 'sine', i * 0.16); });
  }
  /** A bowstring let go, and what was on it. */
  twang(k = 1) { this.tone(0.5, 196, 185, 0.2, 'triangle'); this.tone(0.35, 392, 372, 0.1, 'sawtooth'); this.noiseHit(0.09, 5200, 1400, 0.4, 'bandpass'); this.noiseHit(0.35 + k * 0.25, 4200, 500, 0.25 + k * 0.25, 'bandpass', 0.02); if (k > 0.7) this.tone(0.7, 90, 42, 0.5, 'sine'); }
  /** A motorist who would like you to move. */
  honk(k = 1) { for (const at of [0, 0.24]) { this.tone(at ? 0.4 : 0.14, 392 * k, 388 * k, 0.12, 'square', at); this.tone(at ? 0.4 : 0.14, 494 * k, 490 * k, 0.1, 'sawtooth', at); } }
  /** Two hands that mean it. */
  clap() { this.noiseHit(0.06, 3200, 1200, 1, 'bandpass'); this.noiseHit(0.5, 1500, 90, 0.9); this.tone(0.55, 95, 32, 0.8, 'sine'); this.noiseHit(1.7, 420, 45, 0.6, 'lowpass', 0.06); }
  whoosh() { this.noiseHit(0.6, 300, 3000, 0.4, 'bandpass'); this.tone(0.4, 90, 45, 0.4); }
  // the menu: glass and small bells
  menuOver() { this.tone(0.07, 1568, 1568, 0.035, 'sine'); this.noiseHit(0.03, 6000, 4000, 0.03, 'highpass'); }
  menuPress() { this.noiseHit(0.03, 2600, 900, 0.2, 'bandpass'); this.tone(0.3, 784, 784, 0.09, 'sine'); this.tone(0.42, 1174.7, 1174.7, 0.055, 'sine', 0.035); this.tone(0.1, 196, 150, 0.14, 'triangle'); }
  menuPage() { this.noiseHit(0.26, 700, 3400, 0.11, 'bandpass'); this.tone(0.4, 587.3, 587.3, 0.055, 'sine', 0.03); this.tone(0.5, 880, 880, 0.045, 'sine', 0.09); }
  menuOpen() { this.noiseHit(0.7, 260, 2600, 0.14, 'bandpass'); for (const [f, at] of [[293.7, 0], [440, 0.07], [587.3, 0.14], [880, 0.21]]) this.tone(1.1 - at, f, f, 0.06, 'sine', at); this.tone(0.6, 73, 73, 0.16, 'triangle'); }
  menuClose() { this.noiseHit(0.3, 2200, 300, 0.1, 'bandpass'); for (const [f, at] of [[587.3, 0], [293.7, 0.07]]) this.tone(0.45, f, f, 0.05, 'sine', at); }
  menuNo() { this.tone(0.14, 233, 220, 0.12, 'triangle'); this.tone(0.2, 185, 175, 0.12, 'triangle', 0.1); }
  /** A drum in a big hall, and a chord over it. */
  menuStart() { this.tone(1.3, 78, 40, 0.6, 'sine'); this.noiseHit(0.5, 420, 60, 0.4); for (const f of [146.8, 220, 293.7, 440]) this.tone(1.6, f, f, 0.045, 'sawtooth', 0.02); for (const f of [587.3, 880]) this.tone(1.5, f, f, 0.05, 'sine', 0.06); this.noiseHit(1.2, 500, 5000, 0.07, 'bandpass'); }
  /** A grade comes down like a seal. */
  gradeStamp() { this.boom(1.1); this.noiseHit(0.12, 900, 140, 0.7); for (const [f, g, d] of [[587.3, 0.12, 1.6], [880, 0.1, 1.8], [1174.7, 0.08, 2.2], [1760, 0.05, 1.6]]) this.tone(d, f, f, g, 'sine', 0.05); }
  grab() { this.noiseHit(0.25, 1500, 3000, 0.12, 'bandpass'); this.tone(0.3, 300, 600, 0.08, 'sine'); }
  /** Water, a little of it or a lot. */
  splash(k = 1) { this.noiseHit(0.22 + 0.2 * k, 2600, 500, 0.16 + 0.12 * k, 'bandpass'); this.tone(0.12, 520, 900, 0.03, 'sine'); this.tone(0.1, 700, 1250, 0.025, 'sine', 0.07); }
  click() { this.noiseHit(0.05, 4000, 2000, 0.15, 'highpass'); this.tone(0.12, 880, 1320, 0.07, 'sine'); }
  restore() { this.noiseHit(1.2, 200, 4000, 0.3, 'bandpass'); this.tone(1.0, 220, 880, 0.1, 'sine'); }
  slash() { this.noiseHit(0.22, 7000, 1200, 0.5, 'bandpass'); this.noiseHit(0.5, 2500, 300, 0.2, 'bandpass', 0.05); }
  thunder() {
    this.noiseHit(0.12, 8000, 3000, 0.9, 'highpass');
    this.noiseHit(1.6, 700, 50, 0.9, 'lowpass', 0.03);
    this.tone(0.2, 1800, 200, 0.15, 'sawtooth');
  }
  wellStart() { this.tone(3.0, 45, 160, 0.5, 'sine', 0, true); this.noiseHit(3.0, 150, 1500, 0.15, 'bandpass'); }
  meteorFall(dur: number) { this.tone(dur, 1500, 180, 0.2, 'sawtooth', 0, true); this.noiseHit(dur, 400, 2500, 0.25, 'bandpass'); }
  crack() { this.noiseHit(0.09, 3500, 900, 0.3, 'bandpass'); }
  jump() { this.noiseHit(0.15, 300, 900, 0.08, 'bandpass'); }
  /** Coins into a purse. */
  coins(n = 5) { for (let i = 0; i < Math.min(8, n); i++) { const f = 2300 + ((i * 7) % 5) * 260; this.tone(0.16, f, f * 0.99, 0.07, 'sine', i * 0.045); this.tone(0.07, f * 1.51, f * 1.5, 0.035, 'triangle', i * 0.045); } }
  bump() { this.noiseHit(0.14, 500, 80, 1); }
  /** A stroke of somebody's work: on wood (0), stone (1), iron (2), with a saw (3), in earth (4). */
  toil(on = 0) {
    if (on === 0) { this.noiseHit(0.07, 1900, 500, 0.3, 'bandpass'); this.tone(0.09, 230, 140, 0.16, 'triangle'); }
    else if (on === 1) { this.noiseHit(0.05, 5200, 2200, 0.22, 'bandpass'); this.tone(0.1, 1450, 1300, 0.05, 'triangle'); this.noiseHit(0.12, 700, 200, 0.18); }
    else if (on === 2) { for (const [f, g] of [[980, 0.09], [2370, 0.05]]) this.tone(0.45, f, f * 0.99, g, 'triangle'); this.noiseHit(0.03, 6000, 3000, 0.15, 'highpass'); }
    else if (on === 3) this.noiseHit(0.38, 1500, 2900, 0.13, 'bandpass');
    else this.noiseHit(0.16, 520, 140, 0.3);
  }

  /** Rubble landing. There is a lot of it, so it is turned down hard before anything else happens. */
  thud(volume: number) {
    const r = this.root, now = r.ctx?.currentTime ?? 0, v = Math.min(0.4, volume);
    if (!r.ctx || now - r.lastThud < 0.07 || v * this.spot.gain < 0.02) return;
    r.lastThud = now;
    const b = r.kept.get('bump');
    if (b) r.start(b, v, this.spot);
  }

  /** A sustained beam hum; call with false to stop it. */
  beam(on: boolean) {
    if (!this.ctx || !this.out) return;
    if (on && !this.hum) {
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc.type = 'sawtooth'; osc.frequency.value = 82;
      osc2.type = 'square'; osc2.frequency.value = 247.5;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.001, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.22, this.ctx.currentTime + 0.15);
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass'; filt.frequency.value = 1400;
      osc.connect(filt); osc2.connect(filt); filt.connect(gain).connect(this.bus!);
      osc.start(); osc2.start();
      this.hum = { osc, osc2, gain };
    } else if (!on && this.hum) {
      const { osc, osc2, gain } = this.hum;
      const t = this.ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.001), t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.stop(t + 0.25); osc2.stop(t + 0.25);
      this.hum = null;
    }
  }
}

/** Put one part of a sound into the mix. */
function mix(c: OfflineAudioContext, p: Part, noise: AudioBuffer) {
  const g = c.createGain(), end = p.at + p.dur;
  if (p.swell) { g.gain.setValueAtTime(0.001, p.at); g.gain.exponentialRampToValueAtTime(p.gain, p.at + p.dur * 0.85); } else g.gain.setValueAtTime(p.gain, p.at);
  g.gain.exponentialRampToValueAtTime(0.001, end);
  g.connect(c.destination);
  const glide = (f: AudioParam) => { f.setValueAtTime(p.f0, p.at); f.exponentialRampToValueAtTime(Math.max(p.f1, 20), end); };
  if (p.tone) {
    const o = c.createOscillator();
    o.type = p.type as OscillatorType; glide(o.frequency);
    o.connect(g); o.start(p.at); o.stop(end);
  } else {
    const s = c.createBufferSource(), f = c.createBiquadFilter();
    s.buffer = noise; s.loop = true;
    f.type = p.type as BiquadFilterType; glide(f.frequency);
    s.connect(f).connect(g); s.start(p.at, Math.random()); s.stop(end);
  }
}

/** The methods of the kit that are recipes: calling one plays its recording. */
const SOUNDS = ['cast', 'boom', 'rumble', 'blade', 'ice', 'timeStop', 'timeResume', 'perfect', 'clang', 'sear', 'growl', 'cry', 'howl', 'snort', 'chirp', 'flutter', 'babble', 'toil', 'tick', 'charge', 'zap', 'hurt', 'enemyDie', 'roar', 'warn', 'fanfare', 'whoosh', 'twang', 'clap', 'grab', 'click', 'bell', 'menuOver', 'menuPress', 'menuPage', 'menuOpen', 'menuClose', 'menuNo', 'menuStart', 'restore', 'slash', 'thunder', 'wellStart', 'meteorFall', 'crack', 'jump', 'bump'] as const;
type Sound = (typeof SOUNDS)[number];
const RECIPES = {} as Record<Sound, unknown>;
for (const n of SOUNDS) {
  const proto = Sfx.prototype as unknown as Record<string, (...a: number[]) => void>;
  RECIPES[n] = proto[n];
  proto[n] = function (this: Sfx, ...a: number[]) { this['play'](n, a.map(Number)); };
}
/** Made as soon as sound is allowed. Anything else is made the first time it is needed. */
const LOUD = [0, 0.4, 1];
const FIRST: [Sound, ...number[]][] = [['bump'], ['cast'], ['boom'], ['boom', 1.5], ['boom', 2], ['boom', 3], ['crack'], ['slash'], ['whoosh'], ['twang', 1], ['clap'], ['grab'], ['click'], ['menuOver'], ['menuPress'], ['menuPage'], ['menuOpen'], ['menuClose'], ['menuStart'], ['menuNo'], ['hurt'], ['enemyDie'], ['zap'], ['ice'], ['warn'], ['thunder'], ['sear'], ['perfect'], ['rumble', 2.5, 1], ['rumble', 1, 1], ['jump'], ['tick'], ['roar'], ['growl', 1.25], ['cry', 1], ['babble', 0, 0], ['babble', 1, 0], ['babble', 2, 0], ['babble', 0, 1], ['babble', 1, 1], ['babble', 2, 1]];
