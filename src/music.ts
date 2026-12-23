import type { Sfx } from './sound';

/**
 * The score. Nothing is recorded: a small orchestra is synthesized once, note
 * by note, into short samples (with the hall's echo already in them, so the
 * headset has no reverb to compute), and a sequencer plays written parts on it.
 * Every part belongs to a layer, and the layers come in as a fight heats up.
 */
type Layer = 'pad' | 'pluck' | 'pulse' | 'drums' | 'big' | 'brass' | 'choir' | 'lead' | 'under';
/** How hot things must be for a layer to come in, and to be at full strength. */
const LAYERS: Record<Layer, [number, number]> = { pad: [-1, -0.5], pluck: [-1, -0.5], pulse: [0.12, 0.35], drums: [0.25, 0.5], big: [0.5, 0.8], brass: [0.4, 0.7], choir: [0.62, 0.92], lead: [0.3, 0.45], under: [0.15, 0.4] };

const MINOR = [0, 2, 3, 5, 7, 8, 10], HARM = [0, 2, 3, 5, 7, 8, 11], PHRYG = [0, 1, 3, 5, 7, 8, 10], EMBER = [0, 1, 4, 5, 7, 8, 10], DORIAN = [0, 2, 3, 5, 7, 9, 10], LYDIAN = [0, 2, 4, 6, 7, 9, 11];

/** A melody: scale step (null for a rest) and length in sixteenths. */
type Line = [number | null, number][];
interface Song {
  bpm: number;
  /** Sixteenths in a bar. */
  bar: number;
  root: number;
  scale: number[];
  /** One chord for each bar, as steps of the scale. */
  chords: number[];
  /** The running figure of the low strings: chord tones by step, '.' for a rest. */
  pulse: string;
  pluck?: string;
  low: string;
  hits: string;
  brass: string;
  lead: Line;
  voice: 'horn' | 'flute' | 'violin';
  metal?: string;
  /** Calm music leaves out everything that marches. */
  calm?: boolean;
  /** What the piece turns to when it has said its first tune: chords and a tune of its own. */
  second?: { chords: number[]; lead: Line; voice: Song['voice'] };
  /** Drums from further away than the town: they come in at the top of the bar. */
  taiko?: string;
  /** People shouting in time. */
  shout?: string;
}

/** The tune of Emberfall. It is played softly in the valley and by the horns when the town is attacked. */
const THEME: Line = [
  [4, 8], [5, 4], [4, 4], [2, 12], [1, 4], [4, 8], [6, 4], [7, 4], [8, 12], [6, 4],
  [7, 8], [5, 4], [3, 4], [4, 12], [2, 4], [5, 8], [4, 4], [2, 4], [1, 16],
];
const ROAD = [0, 5, 2, 6, 3, 0, 5, 4];

export const SONGS: Record<string, Song> = {
  valley: { bpm: 72, bar: 16, root: 50, scale: DORIAN, chords: ROAD, pulse: '', pluck: '0.2.4.7.9.7.4.2.', low: '', hits: '', brass: '', lead: THEME, voice: 'flute', calm: true, second: { chords: [3, 5, 0, 4, 3, 5, 1, 4], voice: 'violin', lead: [[7, 12], [8, 4], [9, 12], [7, 4], [4, 8], [5, 4], [7, 4], [6, 16], [7, 12], [8, 4], [9, 8], [11, 8], [10, 8], [8, 8], [8, 16]] } },
  // one for each place you can walk about in
  ashes: { bpm: 60, bar: 16, root: 45, scale: PHRYG, chords: [0, 0, 1, 0, 5, 3, 1, 0], pulse: '', pluck: '0.....4...7...4.', low: '', hits: '', brass: '', lead: [[4, 12], [3, 4], [4, 16], [5, 8], [4, 8], [2, 16], [7, 12], [5, 4], [5, 8], [3, 8], [3, 12], [1, 4], [0, 16]], voice: 'horn', calm: true, taiko: 'X.........x.....' },
  pass: { bpm: 66, bar: 12, root: 52, scale: MINOR, chords: [0, 5, 2, 6, 3, 0, 5, 4], pulse: '', pluck: '0..4..7.9.7.', low: '', hits: '', brass: '', lead: [[7, 9], [6, 3], [5, 12], [4, 6], [2, 6], [1, 12], [3, 6], [4, 3], [5, 3], [4, 12], [2, 6], [3, 6], [1, 12]], voice: 'flute', calm: true, metal: 'b...........' },
  skies: { bpm: 80, bar: 12, root: 55, scale: LYDIAN, chords: [0, 1, 0, 4, 5, 1, 3, 4], pulse: '', pluck: '0.2.4.7.9.11.', low: '', hits: '', brass: '', lead: [[4, 6], [7, 6], [8, 12], [9, 6], [7, 6], [6, 12], [9, 6], [8, 6], [5, 6], [8, 6], [7, 12], [6, 12]], voice: 'violin', calm: true, second: { chords: [3, 4, 2, 5, 3, 4, 0, 0], voice: 'flute', lead: [[10, 6], [9, 3], [7, 3], [8, 12], [6, 6], [9, 6], [7, 12], [10, 6], [11, 6], [8, 12], [7, 24]] } },
  hearth: { bpm: 63, bar: 12, root: 50, scale: DORIAN, chords: [0, 3, 0, 4, 5, 3, 1, 4], pulse: '', pluck: '0.4.7.9.7.4.', low: '', hits: '', brass: '', lead: [[4, 6], [5, 3], [4, 3], [5, 12], [7, 6], [4, 6], [6, 12], [7, 6], [9, 3], [7, 3], [5, 12], [3, 6], [2, 6], [1, 12]], voice: 'violin', calm: true },
  // under the chapel: hardly anything, and then somebody wakes
  deep: { bpm: 54, bar: 12, root: 45, scale: HARM, chords: [0, 0, 5, 0, 3, 0, 1, 4], pulse: '', pluck: '0.....7.....', low: '', hits: '', brass: '', lead: [[4, 12], [5, 6], [4, 6], [2, 18], [0, 6], [3, 12], [4, 6], [7, 6], [6, 24]], voice: 'violin', calm: true, metal: 'b...........' },
  crypt: { bpm: 96, bar: 12, root: 45, scale: HARM, chords: [0, 0, 5, 0, 3, 0, 1, 4], pulse: '0..0.40..0.2', pluck: '7..4..2..4..', low: 'X.....x..x..', hits: '...o.....o.o', brass: 'X...........', lead: [[4, 6], [5, 3], [4, 3], [2, 9], [0, 3], [3, 6], [4, 3], [6, 3], [7, 12], [8, 6], [7, 3], [6, 3], [5, 6], [3, 6], [4, 12]], voice: 'horn', taiko: 'X.....x.....' },
  siege: { bpm: 124, bar: 16, root: 50, scale: MINOR, chords: ROAD, pulse: '0.0020040.002042', low: 'X..x..x.X..x.xx.', hits: '....o..o....o.oo', brass: 'X.....x.........', lead: THEME, voice: 'horn', taiko: 'X..X..x.....x.x.', second: { chords: [5, 6, 0, 0, 5, 6, 4, 4], voice: 'violin', lead: [[7, 6], [8, 2], [9, 8], [8, 6], [7, 2], [6, 8], [7, 16], [4, 8], [7, 8], [9, 6], [10, 2], [11, 8], [10, 6], [9, 2], [8, 8], [8, 16], [6, 16]] } },
  defend: { bpm: 112, bar: 16, root: 53, scale: LYDIAN, chords: [0, 4, 5, 1, 0, 2, 1, 4], pulse: '0.4.2.4.0.4.2.44', low: 'X.....x.X.....xx', hits: '....o.......o.o.', brass: 'X.......x.......', lead: [[4, 6], [5, 2], [7, 8], [6, 12], [4, 4], [5, 6], [4, 2], [2, 8], [1, 16], [2, 6], [4, 2], [7, 8], [8, 12], [6, 4], [5, 8], [8, 8], [6, 16]], voice: 'horn', taiko: 'X.....x...x.....', second: { chords: [5, 3, 0, 4, 5, 3, 1, 4], voice: 'violin', lead: [[9, 12], [8, 4], [7, 8], [5, 8], [7, 12], [4, 4], [6, 16], [9, 12], [11, 4], [10, 8], [7, 8], [8, 16], [6, 8], [8, 8]] } },
  duel: { bpm: 142, bar: 16, root: 52, scale: HARM, chords: [0, 0, 5, 4, 0, 3, 1, 4], pulse: '0.4.2.0.4.2.4.6.', low: 'X..X..x...X.x...', hits: 'o.oo.o.oo.oo.ooo', brass: '......X...x.....', lead: [[7, 3], [6, 3], [7, 2], [4, 8], [2, 3], [3, 3], [4, 2], [0, 8], [5, 3], [4, 3], [5, 2], [9, 8], [8, 8], [6, 8], [7, 3], [6, 3], [7, 2], [11, 8], [10, 4], [9, 4], [7, 8], [8, 6], [9, 2], [8, 8], [6, 16]], voice: 'violin', shout: '........h.......', second: { chords: [3, 3, 0, 0, 5, 1, 4, 4], voice: 'horn', lead: [[3, 12], [4, 4], [5, 16], [4, 12], [2, 4], [0, 16], [5, 8], [7, 8], [8, 8], [5, 8], [6, 16], [4, 16]] } },
  haunt: { bpm: 104, bar: 16, root: 50, scale: HARM, chords: [0, 0, 3, 0, 5, 4, 1, 4], pulse: '0...4...0.4...2.', pluck: '7..4..2.7..4.9..', low: 'X.....x.....x...', hits: '...o......o..o.o', brass: 'X...............', lead: [[4, 3], [3, 3], [4, 2], [2, 8], [4, 3], [3, 3], [4, 2], [0, 8], [5, 3], [4, 3], [5, 2], [3, 8], [2, 4], [1, 4], [0, 8], [7, 3], [6, 3], [5, 2], [4, 8], [3, 4], [2, 4], [1, 8], [3, 8], [1, 8], [6, 8], [4, 8]], voice: 'flute', second: { chords: [5, 3, 4, 4, 0, 1, 4, 4], voice: 'violin', lead: [[9, 8], [7, 8], [5, 12], [4, 4], [6, 8], [8, 8], [8, 16], [7, 8], [4, 8], [5, 8], [3, 8], [4, 8], [6, 8], [4, 16]] } },
  colossus: { bpm: 108, bar: 16, root: 48, scale: PHRYG, chords: [0, 0, 1, 0, 5, 3, 1, 0], pulse: '000.000.000.0020', low: 'X...X...X..XX.X.', hits: '......o.......oo', brass: 'X.......X..X....', lead: [[0, 12], [1, 4], [0, 16], [4, 12], [3, 4], [2, 16], [5, 12], [4, 4], [3, 8], [5, 8], [4, 8], [1, 8], [0, 16]], voice: 'horn', taiko: 'X..x..X.X..x..x.', shout: 'h.......h.......', second: { chords: [5, 5, 3, 3, 1, 1, 0, 0], voice: 'violin', lead: [[9, 16], [7, 8], [8, 8], [7, 12], [5, 4], [3, 16], [8, 16], [5, 8], [3, 8], [4, 24], [null, 8]] } },
  serpent: { bpm: 118, bar: 12, root: 50, scale: DORIAN, chords: [0, 3, 0, 6, 5, 3, 4, 4], pulse: '024742024742', low: 'X.....x..x..', hits: '...o..o..o.o', brass: 'X.....x.....', lead: [[4, 6], [7, 3], [6, 3], [5, 9], [3, 3], [4, 6], [2, 6], [1, 12], [2, 6], [5, 3], [7, 3], [9, 9], [7, 3], [8, 6], [6, 6], [4, 12]], voice: 'violin', taiko: 'X.....x.....', second: { chords: [5, 6, 0, 3, 5, 6, 4, 4], voice: 'flute', lead: [[9, 9], [7, 3], [8, 12], [7, 6], [4, 6], [5, 12], [9, 9], [11, 3], [10, 12], [8, 12], [6, 12]] } },
  dragon: { bpm: 152, bar: 16, root: 47, scale: HARM, chords: [0, 5, 3, 4, 0, 2, 5, 4], pulse: '0.000.000.004.44', low: 'X.xxX.xxX.xxX.xx', hits: '....o.......o...', brass: 'X.....x.X.....x.', lead: [[7, 12], [8, 2], [9, 2], [9, 8], [7, 8], [10, 12], [9, 4], [8, 16], [11, 12], [9, 4], [11, 8], [9, 8], [12, 8], [11, 4], [9, 4], [8, 8], [6, 8]], voice: 'horn', taiko: 'X..X..X.X..X..x.', shout: '........h.......', second: { chords: [3, 0, 5, 2, 3, 0, 1, 4], voice: 'violin', lead: [[10, 12], [9, 4], [11, 16], [12, 12], [11, 4], [9, 16], [10, 8], [12, 8], [14, 12], [11, 4], [12, 8], [10, 8], [11, 16]] } },
  cinder: { bpm: 126, bar: 16, root: 52, scale: EMBER, chords: [0, 0, 1, 0, 3, 1, 6, 0], pulse: '0.02.00.0.02.010', low: 'X..x..X...x.X...', hits: '........o.....oo', brass: 'X..X..X.........', lead: [[4, 8], [5, 4], [4, 4], [3, 4], [2, 4], [1, 8], [1, 8], [2, 4], [3, 4], [2, 16], [5, 8], [7, 8], [8, 6], [7, 2], [5, 8], [6, 8], [5, 4], [3, 4], [4, 16]], voice: 'horn', metal: '....m.......m...', taiko: 'X.....X.....x...', shout: 'h.......h...h...', second: { chords: [3, 3, 1, 1, 6, 6, 0, 0], voice: 'horn', lead: [[5, 16], [7, 8], [5, 8], [3, 16], [5, 8], [1, 8], [6, 12], [5, 4], [3, 16], [4, 32]] } },
};

// each master has the duel's drive with a colour of their own
SONGS.ashka = { ...SONGS.duel, bpm: 148, root: 50, scale: EMBER, taiko: SONGS.cinder.taiko, voice: 'horn' };
SONGS.maren = { ...SONGS.duel, bpm: 126, root: 53, scale: DORIAN, pluck: '0.4.7.4.2.4.9.4.', voice: 'violin' };
SONGS.orrin = { ...SONGS.duel, bpm: 112, root: 45, scale: PHRYG, low: SONGS.colossus.low, hits: SONGS.colossus.hits, taiko: SONGS.colossus.taiko, voice: 'horn' };
// the same defence, heard from above, on smaller strings
SONGS.table = { ...SONGS.defend, bpm: 116, pluck: '0.4.7.4.2.4.7.9.', taiko: undefined };
SONGS.sael = { ...SONGS.duel, bpm: 156, root: 57, scale: LYDIAN, pulse: SONGS.dragon.pulse, voice: 'flute' };

interface Sample { midi: number; buf: AudioBuffer }
type Voice = 'cello' | 'bell' | 'taiko' | 'shout' | 'low' | 'strings' | 'short' | 'choir' | 'horn' | 'flute' | 'violin' | 'harp' | 'drum' | 'tom' | 'tick' | 'swell' | 'anvil';
export type Bank = Partial<Record<Voice, Sample[]>>;
const RATE = 32000;
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

// --- making the instruments

/** The echo of a big stone hall, as an impulse. */
function hall(ctx: BaseAudioContext) {
  const n = Math.floor(ctx.sampleRate * 2.4), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / ctx.sampleRate, k = 0.75 * Math.exp(-t * 1.1); // the highs die first
      low += ((Math.random() * 2 - 1) - low) * Math.max(0.05, k);
      d[i] = low * Math.exp(-t * 2.6) * Math.min(1, t * 90);
    }
  }
  return b;
}

type Maker = (ctx: OfflineAudioContext, out: AudioNode, f: number, len: number) => void;

function envelope(ctx: BaseAudioContext, points: [number, number][]) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, 0);
  for (const [t, v] of points) g.gain.linearRampToValueAtTime(v, t);
  return g;
}

/** Many players on one note, none of them quite in tune. */
function section(ctx: OfflineAudioContext, out: AudioNode, f: number, len: number, n: number, spread: number, type: OscillatorType, vib = 5) {
  for (let i = 0; i < n; i++) {
    const o = ctx.createOscillator(), p = ctx.createStereoPanner(), v = ctx.createOscillator(), vg = ctx.createGain();
    o.type = type; o.frequency.value = f; o.detune.value = (i / Math.max(1, n - 1) - 0.5) * 2 * spread + (Math.random() - 0.5) * 3;
    v.frequency.value = vib + Math.random(); vg.gain.value = 5 + Math.random() * 4;
    v.connect(vg).connect(o.detune);
    p.pan.value = n > 1 ? (i / (n - 1) - 0.5) * 1.4 : 0;
    o.connect(p).connect(out);
    o.start(Math.random() * 0.02); o.stop(len); v.start(); v.stop(len);
  }
}

function noise(ctx: OfflineAudioContext, len: number) {
  const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource(); s.buffer = b; s.start();
  return s;
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, f: number, q = 0.7, gain = 0) {
  const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; x.gain.value = gain; return x;
}

const MAKE: Record<Voice, { notes: number[]; len: number; wet: number; make: Maker }> = {
  strings: { notes: [38, 48, 58, 68], len: 5.5, wet: 0.5, make: (c, out, f, len) => {
    const e = envelope(c, [[0.5, 0.11], [len - 1.6, 0.11], [len - 0.3, 0]]), lp = filter(c, 'lowpass', Math.min(5000, 500 + f * 3.2));
    lp.connect(filterChain(c, e, filter(c, 'peaking', 480, 1, 3))); e.connect(out);
    section(c, lp, f, len, 7, 13, 'sawtooth');
  } },
  short: { notes: [36, 46, 56, 66], len: 1.1, wet: 0.22, make: (c, out, f) => {
    const e = envelope(c, [[0.012, 0.3], [0.09, 0.16], [0.3, 0]]), lp = filter(c, 'lowpass', 600 + f * 5, 1.2);
    lp.frequency.setValueAtTime(900 + f * 9, 0); lp.frequency.exponentialRampToValueAtTime(400 + f * 2, 0.25);
    lp.connect(e).connect(out);
    section(c, lp, f, 0.4, 5, 11, 'sawtooth');
    const bow = filter(c, 'bandpass', 2400, 0.8), be = envelope(c, [[0.004, 0.09], [0.05, 0]]);
    noise(c, 0.1).connect(bow).connect(be).connect(out);
  } },
  choir: { notes: [50, 60, 70], len: 5.5, wet: 0.65, make: (c, out, f, len) => {
    const e = envelope(c, [[0.45, 1], [len - 1.7, 1], [len - 0.3, 0]]), mix = c.createGain();
    mix.gain.value = 0.12;
    for (const [ff, g, q] of [[620, 1, 5], [1040, 0.6, 7], [2600, 0.16, 9], [3300, 0.07, 9]]) { const b = filter(c, 'bandpass', ff, q), a = c.createGain(); a.gain.value = g * 1.6; mix.connect(b).connect(a).connect(e); }
    const body = filter(c, 'lowpass', f * 1.4), bg = c.createGain(); bg.gain.value = 0.7; mix.connect(body).connect(bg).connect(e);
    e.connect(out);
    section(c, mix, f, len, 8, 16, 'sawtooth', 4.6);
  } },
  horn: { notes: [41, 50, 59, 68], len: 3.6, wet: 0.45, make: (c, out, f, len) => {
    const e = envelope(c, [[0.07, 0.3], [0.25, 0.22], [len - 1.2, 0.2], [len - 0.4, 0]]), lp = filter(c, 'lowpass', 400, 0.9);
    lp.frequency.setValueAtTime(f * 1.2, 0); lp.frequency.linearRampToValueAtTime(f * 6 + 500, 0.11); lp.frequency.exponentialRampToValueAtTime(f * 3 + 300, 0.7);
    lp.connect(e).connect(out);
    section(c, lp, f, len, 4, 7, 'sawtooth', 4.5);
  } },
  violin: { notes: [57, 66, 75, 84], len: 3.2, wet: 0.45, make: (c, out, f, len) => {
    const e = envelope(c, [[0.05, 0.2], [0.3, 0.16], [len - 1, 0.15], [len - 0.35, 0]]);
    const a = filter(c, 'peaking', 1100, 1.4, 5), b = filter(c, 'peaking', 2900, 1.6, 4), lp = filter(c, 'lowpass', 5200);
    a.connect(b).connect(lp).connect(e).connect(out);
    section(c, a, f, len, 3, 8, 'sawtooth', 5.6);
  } },
  flute: { notes: [62, 72, 82], len: 3.6, wet: 0.6, make: (c, out, f, len) => {
    const e = envelope(c, [[0.09, 0.26], [0.3, 0.22], [len - 1.2, 0.2], [len - 0.4, 0]]);
    for (const [k, g] of [[1, 1], [2, 0.28], [3, 0.1]]) { const a = c.createGain(); a.gain.value = g; a.connect(e); section(c, a, f * k, len, 1, 0, 'sine', 4.8); }
    const air = filter(c, 'bandpass', f * 2, 1.5), ag = c.createGain(); ag.gain.value = 0.05; noise(c, len).connect(air).connect(ag).connect(e);
    e.connect(out);
  } },
  harp: { notes: [48, 58, 68, 78], len: 3, wet: 0.45, make: (c, out, f, len) => {
    // a plucked string: a burst of noise going round a loop that dulls it
    const b = c.createBuffer(1, Math.ceil(c.sampleRate * len), c.sampleRate), d = b.getChannelData(0), n = Math.round(c.sampleRate / f - 0.5);
    let soft = 0;
    for (let i = 0; i < n; i++) { soft += ((Math.random() * 2 - 1) - soft) * 0.45; d[i] = soft; }
    for (let i = n; i < d.length; i++) d[i] = (d[i - n] + d[i - n - 1 < 0 ? 0 : i - n - 1]) * 0.4985;
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = 0.6; s.connect(g).connect(out); s.start();
    // the loop is a whole number of samples long, so nudge it into tune
    s.playbackRate.value = f / (c.sampleRate / (n + 0.5));
  } },
  drum: { notes: [36], len: 2.2, wet: 0.35, make: (c, out) => {
    const o = c.createOscillator(), e = envelope(c, [[0.004, 0.95], [0.12, 0.6], [0.75, 0]]);
    o.frequency.setValueAtTime(118, 0); o.frequency.exponentialRampToValueAtTime(46, 0.13); o.connect(e).connect(out); o.start(); o.stop(0.8);
    const skin = filter(c, 'lowpass', 900), se = envelope(c, [[0.003, 0.7], [0.07, 0.15], [0.2, 0]]); noise(c, 0.25).connect(skin).connect(se).connect(out);
  } },
  tom: { notes: [50], len: 1.4, wet: 0.32, make: (c, out) => {
    const o = c.createOscillator(), e = envelope(c, [[0.003, 0.55], [0.08, 0.3], [0.32, 0]]);
    o.frequency.setValueAtTime(210, 0); o.frequency.exponentialRampToValueAtTime(118, 0.09); o.connect(e).connect(out); o.start(); o.stop(0.4);
    const skin = filter(c, 'bandpass', 1500, 0.7), se = envelope(c, [[0.002, 0.45], [0.05, 0.08], [0.14, 0]]); noise(c, 0.2).connect(skin).connect(se).connect(out);
  } },
  // one player, near you: what sits under the tune and answers it
  cello: { notes: [43, 52, 61], len: 4, wet: 0.42, make: (c, out, f, len) => {
    const e = envelope(c, [[0.09, 0.22], [0.4, 0.17], [len - 1.1, 0.16], [len - 0.35, 0]]), wood = filter(c, 'peaking', 220, 1.2, 5), nose = filter(c, 'peaking', 850, 1.8, 4), lp = filter(c, 'lowpass', 2600 + f * 2);
    wood.connect(nose).connect(lp).connect(e).connect(out);
    section(c, wood, f, len, 2, 4, 'sawtooth', 5.1);
  } },
  low: { notes: [31, 40], len: 3, wet: 0.4, make: (c, out, f, len) => {
    // trombones: they open up as they are leaned on
    const e = envelope(c, [[0.05, 0.34], [0.2, 0.24], [len - 1, 0.2], [len - 0.4, 0]]), lp = filter(c, 'lowpass', 300, 1.1);
    lp.frequency.setValueAtTime(f * 2, 0); lp.frequency.linearRampToValueAtTime(f * 14 + 500, 0.09); lp.frequency.exponentialRampToValueAtTime(f * 5 + 250, 0.6);
    lp.connect(e).connect(out);
    section(c, lp, f, len, 4, 6, 'sawtooth', 4);
  } },
  bell: { notes: [55, 67], len: 4.5, wet: 0.5, make: (c, out, f, len) => {
    for (const [k, g, t] of [[0.5, 0.12, 1], [1, 0.2, 0.85], [1.19, 0.12, 0.6], [1.5, 0.08, 0.5], [2, 0.12, 0.45], [2.52, 0.06, 0.25], [4.1, 0.04, 0.12]]) { const o = c.createOscillator(), e = envelope(c, [[0.003, g], [len * t * 0.3, g * 0.32], [len * t, 0]]); o.frequency.value = f * k; o.connect(e).connect(out); o.start(); o.stop(len); }
  } },
  taiko: { notes: [36], len: 2.6, wet: 0.5, make: (c, out) => {
    // four of them, never quite together
    for (let i = 0; i < 4; i++) {
      const at = i * 0.007 + Math.random() * 0.006, o = c.createOscillator(), e = c.createGain(), p = c.createStereoPanner(), f = 74 + i * 5;
      e.gain.setValueAtTime(0.0001, at); e.gain.linearRampToValueAtTime(0.42, at + 0.004); e.gain.exponentialRampToValueAtTime(0.12, at + 0.22); e.gain.exponentialRampToValueAtTime(0.0008, at + 1.1);
      o.frequency.setValueAtTime(f * 1.9, at); o.frequency.exponentialRampToValueAtTime(f, at + 0.06); p.pan.value = (i - 1.5) * 0.4;
      o.connect(e).connect(p).connect(out); o.start(at); o.stop(at + 1.2);
    }
    const skin = filter(c, 'lowpass', 1700), se = envelope(c, [[0.004, 0.5], [0.05, 0.12], [0.22, 0]]); noise(c, 0.3).connect(skin).connect(se).connect(out);
  } },
  shout: { notes: [45, 52], len: 1, wet: 0.5, make: (c, out, f) => {
    // "HAH": breath first, then the voice falling away
    const e = envelope(c, [[0.035, 1], [0.14, 0.7], [0.34, 0]]), mix = c.createGain(); mix.gain.value = 0.2;
    for (const [ff, g, q] of [[720, 1, 4], [1150, 0.7, 6], [2500, 0.22, 7]]) { const b = filter(c, 'bandpass', ff, q), a = c.createGain(); a.gain.value = g * 1.7; mix.connect(b).connect(a).connect(e); }
    e.connect(out);
    section(c, mix, f, 0.5, 9, 45, 'sawtooth', 3);
    const h = filter(c, 'bandpass', 1500, 0.8), he = envelope(c, [[0.015, 0.16], [0.16, 0]]); noise(c, 0.25).connect(h).connect(he).connect(out);
  } },
  tick: { notes: [60], len: 0.4, wet: 0.12, make: (c, out) => { const h = filter(c, 'highpass', 6500), e = envelope(c, [[0.004, 0.2], [0.05, 0]]); noise(c, 0.1).connect(h).connect(e).connect(out); } },
  swell: { notes: [60], len: 3.4, wet: 0.3, make: (c, out) => { const h = filter(c, 'highpass', 3800), e = envelope(c, [[1.2, 0.05], [1.95, 0.32], [2.0, 0.3], [3.2, 0]]); noise(c, 3.4).connect(h).connect(e).connect(out); } },
  anvil: { notes: [60], len: 1.8, wet: 0.4, make: (c, out) => { for (const [f, g, t] of [[523, 0.16, 0.5], [1407, 0.18, 0.7], [2210, 0.13, 0.9], [3790, 0.08, 0.5]]) { const o = c.createOscillator(), e = envelope(c, [[0.002, g], [t * 0.3, g * 0.3], [t, 0]]); o.type = 'triangle'; o.frequency.value = f; o.connect(e).connect(out); o.start(); o.stop(t + 0.05); } } },
};

function filterChain(_c: BaseAudioContext, to: AudioNode, f: BiquadFilterNode) { f.connect(to); return f; }

/** Play every instrument once and keep the recordings. Runs off the main thread. */
export async function buildBank(onVoice?: (v: Voice, s: Sample[]) => void): Promise<Bank> {
  const bank: Bank = {}, echo = hall(new OfflineAudioContext(2, 1, RATE));
  // what the valley needs first, then drums, then the rest
  for (const v of ['harp', 'strings', 'flute', 'cello', 'short', 'drum', 'tom', 'taiko', 'tick', 'horn', 'violin', 'low', 'swell', 'choir', 'bell', 'shout', 'anvil'] as Voice[]) {
    const { notes, len, wet, make } = MAKE[v], tail = wet > 0.3 ? 1.2 : 0.4;
    const made = await Promise.all(notes.map(async (midi) => {
      const ctx = new OfflineAudioContext(2, Math.ceil(RATE * (len + tail)), RATE);
      const dry = ctx.createGain(), send = ctx.createGain(), room = ctx.createConvolver();
      room.normalize = true; room.buffer = echo; send.gain.value = wet * 1.5;
      dry.connect(ctx.destination); dry.connect(send).connect(room).connect(ctx.destination);
      make(ctx, dry, hz(midi), len);
      return { midi, buf: await ctx.startRendering() };
    }));
    bank[v] = made;
    onVoice?.(v, made);
    await new Promise((go) => setTimeout(go, 30)); // let the game draw between instruments
  }
  return bank;
}

// --- playing

export class Music {
  /** 0 off, 1 soft, 2 full. */
  volume = 2;
  heat = 0;
  private want = 0;
  private song = 'valley';
  private next = 'valley';
  private bank: Bank = {};
  private started = false;
  private ctx: BaseAudioContext | null = null;
  private master!: GainNode;
  private tone!: BiquadFilterNode;
  /** The way out for what is played over the band. */
  private front!: GainNode;
  /** Somebody is talking: the band plays under them. */
  talk = false;
  /** Seconds the band still holds back for it. */
  private hush = 0;
  private gains = {} as Record<Layer, GainNode>;
  private step = 0;
  private when = 0;
  /** Melodies rest every other time round, so they do not wear out. */
  private pass = 0;
  private fade = 1;
  /** A fight that is nearly won goes up a tone, at the next bar. */
  private up = 0;
  private key = 0;

  constructor(private sfx?: Sfx) {
    try { const v = Number(localStorage.getItem('staffcraft.music') ?? 2); if (v >= 0 && v <= 2) this.volume = v; } catch { /* full, then */ }
  }

  /** 0 off, 1 soft, 2 full. */
  setVolume(level: number) {
    this.volume = level;
    try { localStorage.setItem('staffcraft.music', String(level)); } catch { /* private browsing */ }
  }

  /** What to play, and how much is going on (0 quiet to 1 everything). */
  play(song: string, heat: number, last = false) {
    this.want = Math.max(0, Math.min(1, heat));
    this.up = last ? 2 : 0;
    this.next = SONGS[song] ? song : 'valley';
  }

  /** Wire up the mixing desk. Exposed so it can be rendered without speakers. */
  attach(ctx: BaseAudioContext, out: AudioNode, bank: Bank) {
    this.ctx = ctx; this.bank = bank; this.started = true;
    this.master = ctx.createGain(); this.master.gain.value = 0;
    this.tone = filter(ctx, 'lowpass', 16000, 0.5);
    // headset speakers have little bass and need the detail higher up
    const air = filter(ctx, 'highshelf', 1700, 0.7, 7), floor = filter(ctx, 'lowshelf', 90, 0.7, -4);
    this.tone.connect(air).connect(floor).connect(this.master).connect(out);
    this.front = ctx.createGain(); this.front.gain.value = 0;
    this.front.connect(filter(ctx, 'highshelf', 1700, 0.7, 6)).connect(out);
    for (const l of Object.keys(LAYERS) as Layer[]) { const g = ctx.createGain(); g.gain.value = 0; g.connect(this.tone); this.gains[l] = g; }
    this.when = ctx.currentTime + 0.1;
  }

  /** A few bars of their own over everything else: a name going up, the title, a battle won or lost. */
  sting(what: 'name' | 'title' | 'won' | 'lost') {
    const ctx = this.ctx;
    if (!ctx || this.volume === 0) return;
    const t = ctx.currentTime + 0.03, r = what === 'title' ? 50 : what === 'won' ? 53 : SONGS[this.next].root;
    const play = (v: Voice, midi: number, at: number, dur: number, gain: number) => { if (this.bank[v]) this.sing(ctx, v, midi, t + at, dur, gain, this.front); };
    const all = (v: Voice, notes: number[], at: number, dur: number, gain: number) => { for (const n of notes) play(v, r + n, at, dur, gain); };
    const strike = (at: number, k = 1) => { play('drum', 33, at, 2.4, 0.95 * k); play('drum', 38, at + 0.012, 2, 0.8 * k); play('tom', 41, at + 0.02, 1, 0.5 * k); };
    this.hush = 3.2;
    if (what === 'name') {
      strike(0); strike(0.62, 0.7); strike(0.8, 1);
      all('horn', [-12, -5, 0], 0, 1.1, 0.5); all('horn', [-12, -4, 1, 8], 0.8, 2.6, 0.5); all('choir', [0, 8, 13], 0.8, 2.8, 0.34); all('strings', [-12, 1, 8], 0.8, 2.8, 0.3);
      play('taiko', 36, 0, 2.4, 0.8); play('taiko', 36, 0.8, 2.4, 0.9); play('low', r - 12 > 40 ? r - 24 : r - 12, 0.8, 2.6, 0.6); play('bell', r + 1, 0.82, 4, 0.5);
      // and over it, the first notes of the tune they will be fought to
      const s = SONGS[this.next], pace = 60 / s.bpm / 4;
      this.hush = 5;
      let at = 1.7;
      for (const [n, l] of s.lead.slice(0, 5)) { const d = Math.min(1.5, l * pace * 1.15); if (at > 4.8) break; if (n !== null) { const m = s.scale[n % 7] + 12 * Math.floor(n / 7); play('horn', r + m, at, d, 0.55); play('violin', r + 12 + m, at, d, 0.24); play('low', r - 12 + m > 45 ? r - 24 + m : r - 12 + m, at, d, 0.35); } at += d; }
    } else if (what === 'title') {
      this.hush = 8;
      all('strings', [-12, 0, 7], 0, 3, 0.26); all('choir', [0, 7], 0.6, 2.4, 0.2);
      [0, 3, 7, 10, 12, 14, 15, 19].forEach((n, i) => play('harp', r + n, 0.3 + i * 0.28, 1.6, 0.35 + i * 0.03));
      play('swell', 60, 1.3, 1.6, 0.5);
      strike(2.75); all('horn', [-12, 0, 7], 2.75, 1.9, 0.5); all('choir', [0, 7, 15], 2.75, 3, 0.34); all('strings', [-12, 3, 7, 12], 2.75, 3, 0.3);
      // the first line of the valley's own tune, on the horns
      ([[7, 0, 0.9], [8, 0.9, 0.45], [7, 1.35, 0.45], [3, 1.8, 1.4], [2, 3.2, 0.45], [0, 3.65, 2.2]] as const).forEach(([n, at, d]) => { play('horn', r + 12 + n, 3.3 + at, d, 0.5); play('violin', r + 24 + n, 3.3 + at, d, 0.2); });
      strike(5.1, 0.6); all('strings', [-4, 3, 8], 5.1, 1.8, 0.28); all('strings', [-12, 0, 3, 7], 6.95, 2.6, 0.28); strike(6.95, 0.8);
    } else if (what === 'won') {
      strike(0); all('horn', [0, 4, 7], 0, 0.5, 0.5); all('horn', [0, 5, 9], 0.45, 0.4, 0.5); strike(0.9); all('horn', [2, 7, 11], 0.9, 0.5, 0.5);
      strike(1.35); all('horn', [0, 7, 12, 16], 1.35, 3, 0.55); all('choir', [12, 16, 19], 1.35, 3.2, 0.36); all('strings', [-12, 0, 4, 7], 1.35, 3.2, 0.32);
      [12, 16, 19, 24, 28, 31].forEach((n, i) => play('harp', r + n, 1.4 + i * 0.09, 1.6, 0.4));
    } else {
      strike(0, 0.8); all('strings', [-12, 0, 3, 7], 0, 1.6, 0.34); all('strings', [-14, -2, 2, 7], 1.5, 1.6, 0.3); strike(3, 0.6); all('strings', [-16, -4, 0, 3], 3, 3, 0.32); all('horn', [-16, -9], 3, 2.6, 0.34);
      play('violin', r + 19, 0.1, 1.4, 0.24); play('violin', r + 14, 1.5, 1.4, 0.24); play('violin', r + 12, 3, 2.8, 0.24);
      this.hush = 5;
    }
  }

  /** Every frame. `slow` muffles the band while time is slowed. */
  update(dt: number, slow = false) {
    const a = this.sfx?.audio;
    if (!this.started) {
      if (!a || this.volume === 0) return;
      this.started = true;
      const bank: Bank = {};
      this.attach(a.ctx, a.out, bank);
      void buildBank((v, s) => { bank[v] = s; });
    }
    const ctx = this.ctx!, now = ctx.currentTime;
    // heat rises quickly and falls slowly
    this.heat += (this.want - this.heat) * Math.min(1, dt * (this.want > this.heat ? 0.9 : 0.3));
    // a different piece: fade, then start from its top
    if (this.next !== this.song) {
      this.fade -= dt / 1.1;
      if (this.fade <= 0) { this.song = this.next; this.step = 0; this.pass = 0; this.key = this.up; this.when = now + 0.12; this.mixes.clear(); }
    } else this.fade = Math.min(1, this.fade + dt / 0.5);
    const calm = SONGS[this.song].calm;
    this.hush = Math.max(0, this.hush - dt);
    this.master.gain.setTargetAtTime([0, 0.2, 0.42][this.volume] * Math.max(0, this.fade) * (calm ? 0.8 : 1) * (this.hush > 0 ? 0.25 : 1) * (this.talk ? 0.5 : 1), now, this.hush > 0 ? 0.08 : this.talk ? 0.15 : 0.4);
    this.front.gain.setTargetAtTime([0, 0.2, 0.42][this.volume] * (this.talk ? 0.55 : 1), now, this.talk ? 0.15 : 0.05);
    this.tone.frequency.setTargetAtTime(slow ? 700 : 16000, now, slow ? 0.06 : 0.25);
    for (const l of Object.keys(LAYERS) as Layer[]) {
      const [lo, hi] = LAYERS[l], k = calm ? 1 : Math.max(0, Math.min(1, (this.heat - lo) / (hi - lo)));
      this.gains[l].gain.setTargetAtTime(k, now, 0.4);
    }
    if (this.volume === 0) { this.when = now + 0.1; return; }
    if (this.when < now - 0.05) this.when = now + 0.05; // back from a pause
    this.schedule(now + 0.28);
  }

  /** Write down everything up to `until`. */
  schedule(until: number) {
    while (this.when < until) {
      const s = this.part, sixteenth = 60 / s.bpm / 4;
      if (this.step % s.bar === 0) this.key = this.up;
      this.bar(s, this.step, this.when, sixteenth);
      this.when += sixteenth;
      this.step++;
      if (this.step >= s.bar * s.chords.length) { this.step = 0; this.pass++; }
    }
  }

  /** Is it the turn of the second tune? */
  private get turned() { return this.pass % 4 === 3; }
  /** The section being played: the piece itself, or what it turns to. */
  private get part(): Song {
    const s = SONGS[this.song];
    if (!s.second || !this.turned) return s;
    let p = this.parts.get(this.song);
    if (!p) this.parts.set(this.song, p = s.calm ? { ...s, ...s.second } : { ...s, ...s.second, low: s.bar === 12 ? 'X...........' : 'X.........x.....', hits: '', brass: '' });
    return p;
  }
  private parts = new Map<string, Song>();

  private bar(s: Song, step: number, t: number, six: number) {
    const i = step % s.bar, b = Math.floor(step / s.bar), chord = s.chords[b], last = b === s.chords.length - 1;
    const turned = !s.calm && s !== SONGS[this.song];
    const note = (d: number) => s.root + this.key + 12 * Math.floor(d / 7) + s.scale[((d % 7) + 7) % 7];
    /** Fold a note into a range, so chords change without leaping about. */
    const near = (m: number, lo: number) => { while (m < lo) m += 12; while (m >= lo + 12) m -= 12; return m; };
    const swing = (Math.random() - 0.5) * 0.008; // people, not a machine
    const len = s.bar * six;
    if (i === 0) {
      const tones = [0, 2, 4].map((k) => note(chord + k));
      this.chord('strings', [[near(note(chord), 36), s.calm ? 0.5 : 0.75], ...tones.map((m): [number, number] => [near(m, 53), s.calm ? 0.4 : 0.42])], t, len * 1.05, 'pad');
      if (!s.calm) this.chord('choir', [...tones.map((m): [number, number] => [near(m, 57), 0.62]), [near(note(chord), 45), 0.55]], t, len * 1.05, 'choir');
      // one cello, going the shortest way from each chord to the next
      const want = tones.map((m) => near(m, 48)).sort((x, y) => Math.abs(x - this.bow) - Math.abs(y - this.bow)), next = note(s.chords[(b + 1) % s.chords.length] + 2), to = near(next, 48);
      const now = want[0] === this.bow ? want[1] : want[0], mid = [-1, 0, 1, 2, 3, 4, 5, 6, 7].map((k) => near(note(chord + k), 48)).filter((m) => m !== now).sort((x, y) => Math.abs(x * 2 - now - to) - Math.abs(y * 2 - now - to))[0];
      const half = Math.ceil(s.bar / 2) * six;
      this.hit('cello', now, t, half, s.calm ? 0.34 : 0.5, 'under', 0.25); this.hit('cello', mid, t + half, len - half, s.calm ? 0.28 : 0.44, 'under', 0.25);
      this.bow = mid;
      if (!s.calm && (b === 0 || turned)) this.hit('low', near(note(chord), 29), t, len * 0.8, turned ? 0.36 : 0.42, 'big', -0.15);
      if (!s.calm && b === 0) this.hit('bell', near(note(chord), 55), t, 4, 0.5, 'big', 0.2);
      if (last && !s.calm) this.hit('swell', 60, t + len - 2, 3.4, 0.7, 'drums');
    }
    const p = s.pulse[i];
    if (p && p !== '.') {
      const m = near(note(chord), 38) - note(chord) + note(chord + Number(p));
      const loud = i % 4 === 0 ? 1 : 0.68;
      this.hit('short', m, t + swing, 0.6, 0.85 * loud, 'pulse');
      this.hit('short', m + 12, t + swing, 0.6, 0.5 * loud, 'pulse', 0.3);
    }
    const k = s.pluck?.[i];
    if (k && k !== '.' && Math.random() < 0.86) this.hit('harp', near(note(chord), 50) - note(chord) + note(chord + Number(k)), t + swing * 2, 3, 0.34 + Math.random() * 0.16, 'pluck', (i / s.bar - 0.5) * 0.7);
    const d = s.low[i];
    if (d === 'X') { this.hit('drum', 36, t, 2, 0.95, 'drums'); this.hit('drum', 33, t + 0.012, 2, 0.8, 'big'); } else if (d === 'x') this.hit('drum', 39, t + swing, 2, 0.5, 'drums');
    const h = s.hits[i];
    if (h === 'o') this.hit('tom', 50 + (i % 3), t + swing, 1, 0.6, 'drums', i % 8 < 4 ? -0.4 : 0.4);
    const k2 = s.taiko?.[i];
    if (k2 === 'X') this.hit('taiko', 36, t, 2.4, s.calm ? 0.3 : 0.6, s.calm ? 'pad' : 'big', 0); else if (k2 === 'x') this.hit('taiko', 38.5, t + swing, 2, s.calm ? 0.16 : 0.45, s.calm ? 'pad' : 'big', 0.2);
    if (s.shout?.[i] === 'h' && !turned) for (const o of [0, 4]) this.hit('shout', near(note(chord + o), 43), t, 1, 0.5, 'choir', o ? 0.3 : -0.3);
    // the last bar of a phrase is a fill
    if (!s.calm && last && i >= s.bar - 6) this.hit('tom', 47 + i % 4, t, 1, 0.35 + (i - s.bar + 6) * 0.1, 'big', i % 2 ? 0.5 : -0.5);
    if (!s.calm && i % 2 === 0) this.hit('tick', 60, t, 0.3, i % 4 === 2 ? 0.7 : 0.35, 'drums', 0.35);
    if (s.metal?.[i] === 'b') this.hit('bell', near(note(chord + 4), 67), t, 4, 0.16, 'pluck', 0.4);
    if (s.metal?.[i] === 'm') this.hit('anvil', 57 + (b % 2) * 3, t, 1.6, 0.7, 'drums', -0.3);
    const br = s.brass[i];
    if (br && br !== '.') {
      const long = br === 'X' ? 6 : 3;
      for (const o of [0, 4, 7]) this.hit('horn', near(note(chord + (o === 7 ? 0 : o)), o === 0 ? 36 : o === 4 ? 43 : 48), t, long * six, br === 'X' ? 0.62 : 0.45, 'brass', (o - 3.5) * 0.08);
    }
    // the tune: silent the first time through a battle piece, and every other time in the valley
    if (s.calm ? this.pass % 2 === 1 : this.pass % 4 !== 0 || this.heat > 0.7) {
      let at = 0;
      for (const [n, l] of s.lead) {
        if (at === step && n !== null) {
          const m = note(n) + (s.voice === 'horn' ? 0 : 12);
          this.hit(s.voice, m, t, l * six * 0.98, s.calm ? 0.42 : 0.8, 'lead', -0.1);
          if (s.voice === 'horn' && !s.calm) this.hit('strings', m + 12, t, l * six, 0.4, 'choir', 0.2);
          // the third time through somebody joins in, a third below
          if (this.pass % 4 === 2 || turned) this.hit(s.calm ? 'cello' : s.voice === 'violin' ? 'violin' : 'horn', note(n - 2) + (s.voice === 'horn' || s.calm ? 0 : 12), t, l * six * 0.98, s.calm ? 0.22 : 0.38, 'lead', 0.3);
          break;
        }
        at += l;
        if (at > step) break;
      }
    }
  }

  private hit(v: Voice, midi: number, t: number, dur: number, gain: number, layer: Layer, pan = 0) {
    // nobody hears a silent layer, so don't play it
    if (!this.bank[v] || this.silent(layer)) return;
    let to: AudioNode = this.gains[layer];
    if (pan) { const p = this.ctx!.createStereoPanner(); p.pan.value = pan; p.connect(to); to = p; }
    this.sing(this.ctx!, v, midi, Math.max(t, this.ctx!.currentTime), dur, gain, to, () => { if (pan) to.disconnect(); });
  }

  /** Where the cello left off. */
  private bow = 52;
  private silent(layer: Layer) { return !SONGS[this.song].calm && this.heat < LAYERS[layer][0] - 0.02; }

  /** One note on one instrument. */
  private sing(ctx: BaseAudioContext, v: Voice, midi: number, at: number, dur: number, gain: number, to: AudioNode, done?: () => void) {
    const set = this.bank[v]!;
    let best = set[0];
    for (const s of set) if (Math.abs(s.midi - midi) < Math.abs(best.midi - midi)) best = s;
    const src = ctx.createBufferSource(), g = ctx.createGain(), rate = 2 ** ((midi - best.midi) / 12);
    src.buffer = best.buf; src.playbackRate.value = rate;
    const end = at + Math.min(dur, best.buf.duration / rate), out = Math.min(0.5, 0.12 + dur * 0.15);
    g.gain.setValueAtTime(gain, at);
    g.gain.setTargetAtTime(0, end, out / 2);
    src.connect(g).connect(to);
    src.start(at); src.stop(end + out * 2.5);
    src.onended = () => { src.disconnect(); g.disconnect(); done?.(); };
  }

  /**
   * Several notes held together. A chord that comes round again is mixed down
   * the first time and played as one recording after that: held chords are
   * most of the work in a battle piece.
   */
  private chord(v: Voice, notes: [number, number][], t: number, dur: number, layer: Layer) {
    const ctx = this.ctx!;
    if (!this.bank[v] || this.silent(layer)) return;
    const key = `${this.song}${this.turned ? 2 : ''} ${v} ${notes.join(' ')}`, mix = this.mixes.get(key), at = Math.max(t, ctx.currentTime);
    if (mix) {
      const src = ctx.createBufferSource();
      src.buffer = mix; src.connect(this.gains[layer]); src.start(at);
      src.onended = () => src.disconnect();
      return;
    }
    for (const [m, g] of notes) this.sing(ctx, v, m, at, dur, g, this.gains[layer]);
    if (mix === null) return; // on its way
    this.mixes.set(key, null);
    const off = new OfflineAudioContext(2, Math.ceil(RATE * (dur + 1.3)), RATE);
    for (const [m, g] of notes) this.sing(off, v, m, 0, dur, g, off.destination);
    void off.startRendering().then((b) => { if (this.mixes.has(key)) this.mixes.set(key, b); });
  }
  private mixes = new Map<string, AudioBuffer | null>();
}
