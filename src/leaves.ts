import * as THREE from 'three';

/**
 * Leaves, a spray at a time. A crown is a dark, solid heart with a few hundred
 * small cards standing off it, and on every card is a whole twig with its
 * leaves, cut out along their edges. The cards take their light as if they were
 * the surface of the crown, so a tree is shaded as one round thing however its
 * cards are turned.
 *
 * A card is told from bark and heart by its `uv`: its place on the picture,
 * moved along by 6 (see `painterly` in world.ts).
 */
const CELL = 512;
export const SPRIG = { broad: 0, small: 1, pine: 2, wild: 3 } as const;
type Kind = (typeof SPRIG)[keyof typeof SPRIG];

let picture: THREE.DataTexture | null = null;
export function sprigs(): THREE.Texture {
  if (picture) return picture;
  let a = 77;
  const r = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  const c = document.createElement('canvas'); c.width = c.height = CELL * 2;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.lineCap = g.lineJoin = 'round';
  const leaf = (x: number, y: number, turn: number, len: number, wide: number, light: number, lobes: number) => {
    g.save(); g.translate(x, y); g.rotate(turn);
    const f = g.createLinearGradient(0, -wide, 0, wide); f.addColorStop(0, `hsl(78,22%,${light + 9}%)`); f.addColorStop(0.49, `hsl(80,20%,${light + 2}%)`); f.addColorStop(0.51, `hsl(88,22%,${light - 8}%)`); f.addColorStop(1, `hsl(88,22%,${light - 3}%)`);
    g.fillStyle = f; g.beginPath(); g.moveTo(0, 0);
    if (lobes) {
      // an oak leaf: waves down either side
      for (const s of [-1, 1]) for (let i = 1; i <= 12; i++) { const t = s < 0 ? i / 12 : 1 - i / 12, body = Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.1)) ** 0.8, w = wide * body * (0.8 + 0.28 * Math.cos(t * lobes * 6.283)); g.lineTo(t * len, s * w); }
    } else { g.quadraticCurveTo(len * 0.3, -wide * 1.55, len, 0); g.quadraticCurveTo(len * 0.3, wide * 1.55, 0, 0); }
    g.fill();
    g.strokeStyle = `hsla(70,25%,${light + 18}%,0.55)`; g.lineWidth = 1.3; g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.92, 0); g.stroke();
    g.restore();
  };
  /** A twig that forks, with leaves along it. */
  const spray = (ox: number, oy: number, len: number, wide: number, many: number, lobes: number, spread: number) => {
    const leaves: [number, number, number, number][] = [];
    g.save(); g.beginPath(); g.rect(ox, oy, CELL, CELL); g.clip();
    const twig = (x: number, y: number, dir: number, l: number, w: number, deep: number) => {
      const n = 12; let d = dir;
      for (let i = 0; i < n; i++) {
        const x2 = x + Math.cos(d) * (l / n), y2 = y + Math.sin(d) * (l / n);
        g.strokeStyle = `hsl(32,24%,${20 + r() * 10}%)`; g.lineWidth = w * (1 - i / n * 0.6); g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
        x = x2; y = y2; d += (r() - 0.5) * 0.24;
        if (i > 0 || deep) for (let k = 0; k < many; k++) leaves.push([x, y, d + (r() < 0.5 ? -1 : 1) * (0.35 + r() * 1.1), 0.7 + r() * 0.5]);
        if (deep && i > 0 && i % 2 === 0) twig(x, y, d + (i % 4 ? 1 : -1) * (0.55 + r() * 0.5), l * (0.56 - i * 0.02), w * 0.6, deep - 1);
      }
      leaves.push([x, y, d, 1.1]);
    };
    twig(ox + CELL * 0.5, oy + CELL * 0.97, -Math.PI / 2, CELL * 0.8, 9, spread);
    for (let i = leaves.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [leaves[i], leaves[j]] = [leaves[j], leaves[i]]; }
    leaves.forEach(([x, y, d, s], i) => {
      const L = len * s, k = i / leaves.length, ex = x + Math.cos(d) * L, ey = y + Math.sin(d) * L;
      if (Math.min(ex - ox, ey - oy, ox + CELL - ex, oy + CELL - ey) < 7) return;
      leaf(x, y, d, L, wide * s, 27 + k * 32 + r() * 10, lobes);
    });
    g.restore();
  };
  spray(0, 0, 62, 17, 2, 3, 1);
  spray(CELL, 0, 38, 12, 3, 0, 1);
  spray(CELL, CELL, 50, 11, 2, 0, 1);
  // a bough of fir: a stem from left to right, twigs either side of it, each with its comb of needles
  {
    const oy = CELL, mid = oy + CELL / 2;
    g.save(); g.beginPath(); g.rect(0, oy, CELL, CELL); g.clip();
    const comb = (x: number, y: number, d: number, l: number, light: number) => {
      const cs = Math.cos(d), sn = Math.sin(d);
      for (let q = 0; q < l; q += 3.1) for (const s of [-1, 1]) {
        const n = (15 + r() * 7) * Math.min(1, (l - q) / 26 + 0.35), u = d + s * (0.75 + r() * 0.3), X = x + cs * q, Y = y + sn * q;
        if (X > CELL - 14 || Math.abs(Y - mid) > CELL / 2 - 14) continue;
        g.strokeStyle = `hsl(${100 + r() * 30},20%,${light + r() * 16}%)`; g.lineWidth = 2.5; g.beginPath(); g.moveTo(X, Y); g.lineTo(X + Math.cos(u) * n, Y + Math.sin(u) * n); g.stroke();
      }
      g.strokeStyle = `hsl(30,22%,${light * 0.7}%)`; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(x + cs * l, y + sn * l); g.stroke();
    };
    for (let i = 0; i < 11; i++) {
      const t = (i + 0.4) / 11.5, l = CELL * 0.47 * Math.sin(Math.min(1, t * 2.2 + 0.25) * 1.57) * (1 - t * 0.78);
      for (const s of [-1, 1]) comb(t * CELL * 0.93, mid, s * (1.02 - t * 0.35 + (r() - 0.5) * 0.2), l * (0.8 + r() * 0.3), 26 + (i % 3) * 8);
    }
    comb(0, mid, 0, CELL * 0.97, 46);
    g.strokeStyle = 'hsl(28,26%,20%)'; g.lineWidth = 7; g.beginPath(); g.moveTo(0, mid); g.lineTo(CELL * 0.8, mid); g.stroke();
    g.restore();
  }
  const W = CELL * 2, px = g.getImageData(0, 0, W, W).data, out = new Uint8Array(px.length);
  // between the leaves the picture is leaf-coloured too, only clear: nothing dark creeps in from there when it is seen small
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, j = ((W - 1 - y) * W + x) * 4, clear = px[i + 3] < 40; out[j] = clear ? 118 : px[i]; out[j + 1] = clear ? 126 : px[i + 1]; out[j + 2] = clear ? 96 : px[i + 2]; out[j + 3] = px[i + 3]; }
  picture = new THREE.DataTexture(out, W, W, THREE.RGBAFormat);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.generateMipmaps = true; picture.minFilter = THREE.LinearMipmapLinearFilter; picture.magFilter = THREE.LinearFilter; picture.anisotropy = 4;
  picture.needsUpdate = true;
  return picture;
}

/** What a card's pixel is made of. `vSprig` is its place on the picture. */
export const SPRIG_GLSL = /* glsl */ `
  uniform sampler2D uSprig; varying vec2 vSprig;
  vec4 sprig() {
    vec4 s = texture2D(uSprig, vSprig);
    // small and far away a twig averages out to nothing much: this keeps it as full as it is close to
    vec2 dx = dFdx(vSprig) * ${CELL * 2}.0, dy = dFdy(vSprig) * ${CELL * 2}.0;
    s.a *= 1.0 + 0.2 * max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
    return s;
  }`;

const cellOf = (k: Kind) => [6 + (k % 2) * 0.5, k < 2 ? 0.5 : 0] as const;

/** Collects cards, and makes one geometry of them. */
export class Cards {
  private pos: number[] = []; private nor: number[] = []; private uv: number[] = []; private col: number[] = [];
  private p = new THREE.Vector3();
  constructor(readonly random: () => number) {}

  /** A card from `root` along `up` (as long as it is), `side` to either side, lit as if it faced `n`. */
  add(kind: Kind, root: THREE.Vector3, up: THREE.Vector3, side: THREE.Vector3, normals: (at: THREE.Vector3) => THREE.Vector3, both = false) {
    const [u, v] = cellOf(kind), flip = this.random() < 0.5, k = 0.8 + this.random() * 0.4, lying = kind === SPRIG.pine;
    const corner = (s: number, t: number) => {
      const p = this.p.copy(root).addScaledVector(side, s * 2 - 1).addScaledVector(up, t).toArray();
      const a = flip ? 1 - s : s;
      return { p, uv: lying ? [u + (0.004 + t * 0.992) * 0.5, v + (0.004 + a * 0.992) * 0.5] : [u + (0.004 + a * 0.992) * 0.5, v + (0.004 + t * 0.992) * 0.5], n: normals(new THREE.Vector3(...p)).toArray() };
    };
    const q = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
    for (const back of both ? [false, true] : [false]) for (const i of back ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) { const c = q[i]; this.pos.push(...c.p); this.nor.push(...c.n); this.uv.push(c.uv[0], c.uv[1]); this.col.push(back ? k * 0.62 : k); }
  }

  /** The cards, and how light each corner's card is beside its neighbours. */
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
  /** Lets each card be a little lighter or darker than the next, once they have been coloured. */
  vary(colors: THREE.BufferAttribute, from: number) { for (let i = 0; i < this.col.length; i++) { const k = this.col[i], j = from + i; colors.setXYZ(j, colors.getX(j) * (0.94 + k * 0.06) * k, colors.getY(j) * k, colors.getZ(j) * k); } }
  get count() { return this.pos.length / 3; }
}

/** Twigs standing off a heap of balls (x, y, z, radius each). */
export function crown(blobs: [number, number, number, number][], each: number, size: number, kind: Kind, sy: number, random: () => number) {
  const cards = new Cards(random), r = random, n = new THREE.Vector3(), c = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3();
  const mid = blobs.reduce((s, [x, y, z, q]) => s.add(t.set(x, y, z).multiplyScalar(q)), new THREE.Vector3()).divideScalar(blobs.reduce((s, q) => s + q[3], 0));
  for (const [bx, by, bz, br] of blobs) for (let i = 0; i < each * br * br; i++) {
    // evenly spread, with a little chance in it
    const k = (i + r()) / (each * br * br), y = 1 - k * 1.75, q = Math.sqrt(Math.max(0, 1 - y * y)), g = i * 2.39996 + r() * 0.7;
    n.set(Math.cos(g) * q, y, Math.sin(g) * q).normalize();
    c.set(bx + n.x * br, by + n.y * br * sy, bz + n.z * br);
    if (blobs.some(([x, y2, z, w]) => (x !== bx || y2 !== by || z !== bz) && Math.hypot(c.x - x, (c.y - y2) / sy, c.z - z) < w * 0.86)) continue;
    // it faces out, more or less, and grows upward and outward
    const f = n.clone().add(t.set(r() - 0.5, r() * 0.5 - 0.2, r() - 0.5).multiplyScalar(1.05)).normalize();
    b.set((r() - 0.5) * 1.5, 0.75, (r() - 0.5) * 1.5).addScaledVector(n, 0.3); b.addScaledVector(f, -b.dot(f)).normalize();
    a.crossVectors(b, f).normalize();
    const s = size * (0.75 + r() * 0.5), root = c.clone().addScaledVector(b, -s * 0.5).addScaledVector(n, (r() - 0.62) * 0.18 * br);
    cards.add(kind, root, b.clone().multiplyScalar(s), a.clone().multiplyScalar(s * 0.5), (at) => at.clone().sub(t.set(bx, by, bz)).normalize().multiplyScalar(0.7).addScaledVector(at.clone().sub(mid).normalize(), 0.45).normalize());
  }
  return cards;
}

/** Shadows of trees: each twig drops the shade of its leaves, not of its card. */
export function leafShadow() {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (s) => {
    s.uniforms.uSprig = { value: sprigs() };
    s.vertexShader = 'varying vec2 vSprig;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vSprig = vec2(uv.x - 6.0, uv.y);');
    s.fragmentShader = 'uniform sampler2D uSprig; varying vec2 vSprig;\n' + s.fragmentShader.replace('#include <map_fragment>', 'if (vSprig.x > -0.001 && texture2D(uSprig, vSprig).a < 0.4) discard;');
  };
  return m;
}
