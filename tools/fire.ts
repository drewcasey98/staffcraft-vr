/**
 * Makes the moving pictures that fire is drawn with (src/fire.png).
 *
 *   node tools/fire.ts          all eight clips
 *   node tools/fire.ts 0,4      only these, each to /tmp/fire-<n>.bin (then run it with `join`)
 *   node tools/fire.ts join     puts the clips together
 *
 * Each clip is burning gas worked out in three dimensions: hot gas rises, rolls
 * up at its edges, tears and cools. It is then looked at from the side and
 * written down as sixteen pictures. Clips 0 to 3 are half a second of a fire
 * that has been going for a while, 4 to 7 a ball of fire from first to last.
 *
 *   red    how hot what you see there is
 *   green  how thick it is
 *   blue   how thick it would be if only the hot part counted
 */
import { deflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';

const CELL = 128, FRAMES = 16, CLIPS = 8;
const NX = 72, NY = 96, NZ = 72, N = NX * NY * NZ, SX = 1, SY = NX, SZ = NX * NY;

function clip(which: number): Uint8Array {
  const puff = which >= 4;
  let seed = which === 4 ? 911 : 7 + which * 101;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const f = () => new Float32Array(N);
  let u = f(), v = f(), w = f(), t = f(), d = f(), a = f(), b = f(), c = f();
  const p = f(), div = f(), ox = f(), oy = f(), oz = f(), om = f();
  const at = (x: number, y: number, z: number) => x + y * SY + z * SZ;
  // a slow random field, to stir with
  const waves = Array.from({ length: 26 }, () => { const k = 0.12 + rnd() * 0.42, th = rnd() * 6.283, ph = Math.acos(2 * rnd() - 1); return { x: k * Math.sin(ph) * Math.cos(th), y: k * Math.cos(ph), z: k * Math.sin(ph) * Math.sin(th), o: rnd() * 6.283, s: (rnd() - 0.5) * 9, m: 0.3 / k ** 0.6 }; });
  const stir = (x: number, y: number, z: number, time: number, o: number) => { let s = 0; for (const q of waves) s += Math.sin(q.x * x + q.y * y + q.z * z + q.o * (1 + o) + q.s * time) * q.m; return s / 5; };

  const take = (g: Float32Array, x: number, y: number, z: number) => {
    x = x < 0.5 ? 0.5 : x > NX - 1.5 ? NX - 1.5 : x; y = y < 0.5 ? 0.5 : y > NY - 1.5 ? NY - 1.5 : y; z = z < 0.5 ? 0.5 : z > NZ - 1.5 ? NZ - 1.5 : z;
    const i = x | 0, j = y | 0, k = z | 0, fx = x - i, fy = y - j, fz = z - k, n = i + j * SY + k * SZ;
    const e = (g[n] * (1 - fx) + g[n + 1] * fx) * (1 - fy) + (g[n + SY] * (1 - fx) + g[n + SY + 1] * fx) * fy, m = n + SZ;
    return e * (1 - fz) + ((g[m] * (1 - fx) + g[m + 1] * fx) * (1 - fy) + (g[m + SY] * (1 - fx) + g[m + SY + 1] * fx) * fy) * fz;
  };
  const DT = 0.0125, FROM = puff ? 0.03 : 0.5, LAST = puff ? 1.0 : 1.12, steps = Math.round(LAST / DT), out = new Uint8Array(CELL * CELL * FRAMES * 3);
  const cx = NX / 2, cz = NZ / 2;
  const blobs = Array.from({ length: puff ? 9 : 7 }, (_, i) => { const q = rnd() * 6.283, r = i ? (puff ? 7 : 11) * (0.5 + rnd() * 0.6) : 0; return { x: cx + Math.cos(q) * r, y: (puff ? 34 : 11) + (i && puff ? (rnd() - 0.5) * 14 : rnd() * 2), z: cz + Math.sin(q) * r, r: puff ? 7 + rnd() * 4 : 6 + rnd() * 3.5, until: puff ? 0.09 : 9, beat: 17 + rnd() * 16, ph: rnd() * 6.283, k: i ? 0.55 + rnd() * 0.45 : 1 }; });
  let shot = 0;
  for (let s = 0; s <= steps; s++) {
    const time = s * DT;
    // fuel
    for (const o of blobs) {
      if (time > o.until) continue;
      const R = o.r * (puff ? 1 : 0.62 + 0.46 * Math.sin(time * o.beat + o.ph)), wob = puff ? 0 : Math.sin(time * 13 + o.x) * 2.2;
      for (let z = Math.max(1, (o.z - R - 2) | 0); z < Math.min(NZ - 1, o.z + R + 2); z++) for (let y = Math.max(1, (o.y - R) | 0); y < Math.min(NY - 1, o.y + R); y++) for (let x = Math.max(1, (o.x - R - 3) | 0); x < Math.min(NX - 1, o.x + R + 3); x++) {
        const h = Math.hypot(x - o.x - wob, (y - o.y) * (puff ? 1 : 1.5), z - o.z) / R + stir(x * 1.6, y * 1.6, z * 1.6, time, 3) * 0.7;
        if (h > 1) continue;
        const n = at(x, y, z), g = Math.min(1, (1 - h) * 3) * o.k;
        t[n] = Math.max(t[n], g); d[n] = Math.max(d[n], g);
        if (!puff) v[n] = Math.max(v[n], 70 * g);
        if (puff) { const l = Math.hypot(x - cx, y - 34, z - cz) + 1, k = 74 * g; u[n] += ((x - cx) / l) * k * 0.3; v[n] += ((y - 34) / l) * k * 0.3; w[n] += ((z - cz) / l) * k * 0.3; }
      }
    }
    // it rises, and is stirred
    const lift = (puff ? 330 : 2300) * DT, mix = (puff ? 170 : 1500) * DT;
    for (let z = 1; z < NZ - 1; z++) for (let y = 1; y < NY - 1; y++) for (let x = 1; x < NX - 1; x++) {
      const n = at(x, y, z), h = t[n];
      if (h < 0.004) continue;
      v[n] += h * lift; u[n] += stir(x, y, z, time, 0) * mix * h; w[n] += stir(x, y, z, time, 1) * mix * h; v[n] += stir(x, y, z, time, 2) * mix * 0.6 * h;
    }
    // the small whirls that the grid would lose are given back
    for (let n = SZ + SY + 1; n < N - SZ - SY - 1; n++) {
      ox[n] = (w[n + SY] - w[n - SY] - v[n + SZ] + v[n - SZ]) * 0.5; oy[n] = (u[n + SZ] - u[n - SZ] - w[n + 1] + w[n - 1]) * 0.5; oz[n] = (v[n + 1] - v[n - 1] - u[n + SY] + u[n - SY]) * 0.5;
      om[n] = Math.hypot(ox[n], oy[n], oz[n]);
    }
    const eps = (puff ? 11 : 20) * DT;
    for (let z = 2; z < NZ - 2; z++) for (let y = 2; y < NY - 2; y++) for (let x = 2; x < NX - 2; x++) {
      const n = at(x, y, z); if (d[n] < 0.003) continue;
      let gx = om[n + 1] - om[n - 1], gy = om[n + SY] - om[n - SY], gz = om[n + SZ] - om[n - SZ]; const l = 1 / (Math.hypot(gx, gy, gz) + 1e-4); gx *= l; gy *= l; gz *= l;
      u[n] += eps * (gy * oz[n] - gz * oy[n]); v[n] += eps * (gz * ox[n] - gx * oz[n]); w[n] += eps * (gx * oy[n] - gy * ox[n]);
    }
    // gas doesn't pile up; what has just caught fire takes more room
    for (let z = 1; z < NZ - 1; z++) for (let y = 1; y < NY - 1; y++) for (let x = 1; x < NX - 1; x++) { const n = at(x, y, z); div[n] = (u[n + 1] - u[n - 1] + v[n + SY] - v[n - SY] + w[n + SZ] - w[n - SZ]) * 0.5 - (puff && time < 0.16 ? t[n] * 9 : 0); }
    for (let i = 0; i < 36; i++) for (let z = 1; z < NZ - 1; z++) for (let y = 1; y < NY - 1; y++) {
      // red and black squares in turn, leaning ahead a little
      for (let n = at(1 + ((y + z + i) & 1), y, z), e = at(NX - 1, y, z); n < e; n += 2) p[n] += 1.6 * ((p[n - 1] + p[n + 1] + p[n - SY] + p[n + SY] + p[n - SZ] + p[n + SZ] - div[n]) / 6 - p[n]);
    }
    for (let z = 1; z < NZ - 1; z++) for (let y = 1; y < NY - 1; y++) for (let x = 1; x < NX - 1; x++) { const n = at(x, y, z); u[n] -= (p[n + 1] - p[n - 1]) * 0.5; v[n] -= (p[n + SY] - p[n - SY]) * 0.5; w[n] -= (p[n + SZ] - p[n - SZ]) * 0.5; }
    // everything is carried along
    const nt = f(), nd = f(); a = f(); b = f(); c = f();
    const cool = puff ? 1.25 : 2.5, drag = Math.exp(-(puff ? 1.9 : 0.6) * DT), thin = Math.exp(-(puff ? 0.7 : 1.6) * DT);
    for (let z = 1; z < NZ - 1; z++) for (let y = 1; y < NY - 1; y++) for (let x = 1; x < NX - 1; x++) {
      const n = at(x, y, z);
      // from half way back, which bends round a whirl better than from where it is now
      const mx = x - u[n] * DT * 0.5, my = y - v[n] * DT * 0.5, mz = z - w[n] * DT * 0.5;
      const X = x - take(u, mx, my, mz) * DT, Y = y - take(v, mx, my, mz) * DT, Z = z - take(w, mx, my, mz) * DT;
      a[n] = take(u, X, Y, Z) * drag; b[n] = take(v, X, Y, Z) * drag; c[n] = take(w, X, Y, Z) * drag;
      const h = take(t, X, Y, Z);
      nt[n] = Math.max(0, h - (cool * h * h * h + 0.34 * cool * Math.sqrt(h)) * DT); nd[n] = take(d, X, Y, Z) * thin;
    }
    u = a; v = b; w = c; t = nt; d = nd;
    // looked at from the side
    while (shot < FRAMES && time >= FROM + (shot / (FRAMES - 1)) * (LAST - FROM - 0.01) - 1e-6) {
      for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) {
        const x = ((i + 0.5) / CELL - 0.5) * NY + NX / 2, y = NY - ((j + 0.5) / CELL) * NY;
        const o = (shot * CELL * CELL + j * CELL + i) * 3;
        if (x < 1 || x > NX - 2) continue;
        let left = 1, heat = 0, hot = 0;
        for (let z = NZ - 2; z > 1; z -= 1) {
          const m = take(d, x, y, z); if (m < 0.004) continue;
          const h = take(t, x, y, z), k = 1 - Math.exp(-m * (puff ? 0.34 : 0.2));
          heat += h * k * left; left *= 1 - k; hot += m * Math.max(0, h - 0.06) * 0.3;
        }
        const rim = Math.min(1, Math.min(i, j, CELL - 1 - i, CELL - 1 - j, (x - 1) * 1.33, (NX - 2 - x) * 1.33) / 9);
        out[o] = Math.min(255, (heat / Math.max(1e-3, 1 - left)) * 255); out[o + 1] = (1 - left) * rim * 255; out[o + 2] = (1 - Math.exp(-hot)) * rim * 255;
      }
      shot++;
    }
  }
  return out;
}

function png(W: number, H: number, rgb: Uint8Array) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 1; // each byte as its difference from the one three before it, which packs well
    for (let i = 0; i < W * 3; i++) raw[y * (W * 3 + 1) + 1 + i] = rgb[y * W * 3 + i] - (i > 2 ? rgb[y * W * 3 + i - 3] : 0);
  }
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = (q: Buffer) => { let r = 0xffffffff; for (const e of q) r = table[(r ^ e) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, body: Buffer) => { const l = Buffer.alloc(4), e = Buffer.alloc(4), q = Buffer.concat([Buffer.from(type), body]); l.writeUInt32BE(body.length); e.writeUInt32BE(crc(q)); return Buffer.concat([l, q, e]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const arg = process.argv[2];
if (arg !== 'join') for (const n of arg ? arg.split(',').map(Number) : Array.from({ length: CLIPS }, (_, i) => i)) { const s = Date.now(); writeFileSync(`/tmp/fire-${n}.bin`, clip(n)); console.log('clip', n, ((Date.now() - s) / 1000).toFixed(0) + 's'); }
if (!arg || arg === 'join') {
  const W = CELL * FRAMES, H = CELL * CLIPS, all = new Uint8Array(W * H * 3);
  for (let n = 0; n < CLIPS; n++) { const q = readFileSync(`/tmp/fire-${n}.bin`); for (let k = 0; k < FRAMES; k++) for (let y = 0; y < CELL; y++) all.set(q.subarray((k * CELL * CELL + y * CELL) * 3, (k * CELL * CELL + y * CELL + CELL) * 3), ((n * CELL + y) * W + k * CELL) * 3); }
  // steps of four can't be told apart once it is stretched and moving, and pack into half the room
  for (let i = 0; i < all.length; i++) all[i] = Math.min(255, (all[i] + 2) & 0xfc);
  const file = png(W, H, all); writeFileSync(new URL('../src/fire.png', import.meta.url), file); console.log('src/fire.png', (file.length / 1024).toFixed(0) + ' KB');
}
