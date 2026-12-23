import * as THREE from 'three';
import type { Aim } from './spells';

/**
 * The stuff the menu is made of: panes of dark glass on the inside of a
 * cylinder around the player, so that every one of them is the same distance
 * away and faces them. A page is a list of `Pane`s; `Glass` keeps the ones
 * that stay, lets the others go, and moves everything smoothly in between.
 *
 * Words are drawn on a canvas for each pane, once. Everything that moves (the
 * lift under the pointer, the light that follows it, the sheen, the press) is
 * in the shader, so pointing around never has to draw or send a picture.
 */
export interface Pane {
  id: string;
  /** Middle and size in metres: `u` along the curve, `v` up from the middle of the menu. */
  u: number; v: number; w: number; h: number;
  /** The words are drawn again when this changes. */
  key?: string;
  paint?(g: CanvasRenderingContext2D, w: number, h: number): void;
  /** Can be pressed. */
  tap?: boolean;
  /** How far it stands in front of the glass. */
  lift?: number;
  /** Name of a picture in src/pics. */
  art?: string;
  /** How far up the picture the dark behind the words reaches, 0 to 1. */
  shade?: number;
  accent?: string;
  /** Colour and how solid it is. Leave out for words with nothing behind them. */
  fill?: [string, number];
  /** Chosen: the rim stays lit. */
  on?: boolean;
  /** Not to be had: grey, and it does not answer. */
  off?: boolean;
  radius?: number;
}

/** Metres from the eyes to the glass, and dots to a metre of it (about 24 for each degree, more than the headset can show). */
export const RADIUS = 2, DOTS = 700;
export const TITLE = 'Marcellus, Georgia, serif', TEXT = 'Barlow, system-ui, sans-serif';

const PICS = import.meta.glob('./pics/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const PAD = 0.05;

const VERT = /* glsl */ `
  uniform vec4 uAt; uniform float uLift, uScale;
  varying vec2 vP;
  void main() {
    vP = position.xy * (uAt.zw + ${(PAD * 2).toFixed(3)});
    vec2 p = uAt.xy + vP * uScale;
    float r = ${RADIUS.toFixed(1)} - uLift, a = p.x / ${RADIUS.toFixed(1)};
    gl_Position = projectionMatrix * modelViewMatrix * vec4( sin( a ) * r, p.y, - cos( a ) * r, 1.0 );
  }`;
const FRAG = /* glsl */ `
  uniform vec4 uAt, uFill; uniform vec3 uAccent; uniform vec2 uPoint;
  uniform sampler2D uText, uArt;
  uniform float uRound, uHover, uOn, uPress, uFade, uSheen, uHasText, uArtK, uArtShape, uShade, uOff, uTime, uPlate;
  varying vec2 vP;
  void main() {
    vec2 size = uAt.zw, q = abs( vP ) - size * 0.5 + uRound;
    float d = length( max( q, 0.0 ) ) + min( max( q.x, q.y ), 0.0 ) - uRound;
    float px = fwidth( d ), body = 1.0 - smoothstep( - px, px, d );
    vec2 uv = vP / size + 0.5;
    // the glass: a little lighter where the light falls on it from above
    vec3 col = uFill.rgb * ( 0.82 + 0.4 * uv.y );
    float a = uFill.a;
    if ( uArtK > 0.0 ) {
      float shape = size.x / size.y;
      vec2 c = ( uv - 0.5 ) * ( shape > uArtShape ? vec2( 1.0, uArtShape / shape ) : vec2( shape / uArtShape, 1.0 ) );
      c *= 0.97 - 0.07 * uHover - 0.02 * sin( uTime * 0.25 + uAt.x * 3.0 ) * uOn;
      vec3 art = texture2D( uArt, c + 0.5 ).rgb;
      art = mix( vec3( dot( art, vec3( 0.3, 0.59, 0.11 ) ) ), art, 0.72 + 0.28 * max( uHover, uOn ) );
      art *= 0.8 + 0.2 * uHover + 0.12 * uOn;
      float dark = smoothstep( uShade, 0.0, uv.y );
      art = mix( art, vec3( 0.022, 0.035, 0.085 ), 0.94 * dark );
      col = mix( col, art, uArtK ); a = mix( a, 1.0, uArtK );
    }
    // a pool of light under the pointer, and a ring that runs out from where it was pressed
    float r = distance( vP, uPoint );
    col += uAccent * uHover * ( 0.16 * exp( - r * r * 60.0 ) + 0.05 );
    col += uAccent * uPress * 0.5 * exp( - pow( ( r - ( 1.0 - uPress ) * 0.5 ) * 22.0, 2.0 ) );
    // the sheen that crosses it once when the pointer arrives
    float s = ( vP.x + vP.y * 0.6 ) / ( size.x + size.y ) + 0.5;
    col += vec3( 1.0, 0.96, 0.86 ) * 0.2 * exp( - pow( ( s - uSheen ) * 11.0, 2.0 ) ) * step( uSheen, 1.3 );
    if ( uHasText > 0.0 ) {
      vec4 t = texture2D( uText, uv );
      vec3 ink = t.rgb / max( t.a, 0.004 );
      ink = mix( ink, vec3( dot( ink, vec3( 0.33 ) ) ), uOff * 0.8 );
      float k = t.a * ( 1.0 - 0.55 * uOff );
      col = mix( col, ink, k ); a = max( a, k );
    }
    float lit = max( uHover, uOn );
    // the rim: a hair of light, brighter along the top; gold (or its own colour) when lit
    float rim = ( 1.0 - smoothstep( 0.0, px + 0.0012 + 0.0016 * lit, abs( d + 0.0016 + 0.001 * lit ) ) ) * step( 0.001, uFill.a );
    vec3 edge = mix( vec3( 0.75, 0.86, 1.0 ) * ( 0.16 + 0.3 * uv.y * uv.y ), uAccent * 1.15, lit );
    col = mix( col, edge, rim * ( 0.65 + 0.35 * lit ) );
    a = max( a, rim * ( 0.6 + 0.4 * lit ) );
    float halo = step( 0.001, uFill.a ) * exp( - max( d, 0.0 ) * 85.0 ) * ( 0.3 * uHover + 0.2 * uOn );
    col = mix( uAccent, col, body );
    a = mix( halo, a, body ) * uFade;
    // painted in the colours of the screen, handed over in the light of the scene
    gl_FragColor = vec4( pow( clamp( col, 0.0, 1.0 ), vec3( 2.2 ) ), a );
    #include <colorspace_fragment>
  }`;

const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
blank.needsUpdate = true;

class Sheet {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  readonly u;
  tex: THREE.CanvasTexture | null = null;
  key: string | null = null;
  art = '';
  wait = 0;
  fade = 0;
  hover = 0;
  press = 0;
  sheen = 2;
  going = false;
  constructor(shape: THREE.PlaneGeometry, public pane: Pane) {
    this.u = {
      uAt: { value: new THREE.Vector4(pane.u, pane.v, pane.w, pane.h) }, uFill: { value: new THREE.Vector4() }, uAccent: { value: new THREE.Color() }, uPoint: { value: new THREE.Vector2() },
      uText: { value: blank as THREE.Texture }, uArt: { value: blank as THREE.Texture }, uLift: { value: 0 }, uScale: { value: 1 }, uRound: { value: 0.014 }, uHover: { value: 0 }, uOn: { value: 0 }, uPress: { value: 0 },
      uFade: { value: 0 }, uSheen: { value: 2 }, uHasText: { value: 0 }, uArtK: { value: 0 }, uArtShape: { value: 1.6 }, uShade: { value: 0.6 }, uOff: { value: 0 }, uTime: { value: 0 },
    };
    this.mesh = new THREE.Mesh(shape, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  drop() { this.mesh.removeFromParent(); this.mesh.material.dispose(); this.tex?.dispose(); }
}

/** Colours are written as they should look, so they skip the conversion to light. */
const tint = (hex: string, out: THREE.Color) => out.setStyle(hex, THREE.LinearSRGBColorSpace);

export class Glass {
  readonly group = new THREE.Group();
  open = false;
  /** The pane under the pointer. */
  hover = '';
  onHover: (() => void) | null = null;
  private sheets = new Map<string, Sheet>();
  private shape = new THREE.PlaneGeometry(1, 1, 28, 1);
  private pics = new Map<string, THREE.Texture>();
  private loader = new THREE.TextureLoader();
  private queue: Sheet[] = [];
  private all = 0;
  private time = 0;
  private spot = new THREE.Vector2();
  private pointed = false;
  private depth = 0;
  private dot: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private ray: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private dusk: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private dust: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private inv = new THREE.Matrix4();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private c = new THREE.Vector3();
  private e = new THREE.Vector3();

  constructor(scene: THREE.Scene, private camera: THREE.Camera) {
    scene.add(this.group);
    this.group.visible = false;
    const flat = { transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false } as const;
    // evening falls on everything farther off than your hands, so that the menu is what you look at
    this.dusk = new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 16), new THREE.MeshBasicMaterial({ ...flat, depthTest: true, color: '#050a1c', side: THREE.BackSide, opacity: 0 }));
    this.dusk.renderOrder = 47; this.dusk.frustumCulled = false; this.dusk.visible = false;
    scene.add(this.dusk);
    // embers drifting between you and the glass
    const n = 70, at = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) { const w = (Math.random() - 0.5) * 2.4, r = 1.5 + Math.random() * 1.8; at.set([Math.sin(w) * r, Math.random() * 2 - 1, -Math.cos(w) * r], i * 3); seed[i] = Math.random(); }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(at, 3)); dg.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    this.dust = new THREE.Points(dg, new THREE.ShaderMaterial({
      ...flat, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uFade: { value: 0 }, uTall: { value: 900 } },
      vertexShader: `attribute float seed; uniform float uTime, uTall; varying float vA; void main() { vec3 p = position; p.y = mod( p.y + 1.0 + uTime * ( 0.02 + 0.05 * seed ), 2.0 ) - 1.0; p.x += sin( uTime * 0.3 + seed * 40.0 ) * 0.08;
        vA = ( 1.0 - abs( p.y ) ) * ( 0.45 + 0.55 * sin( uTime * ( 0.6 + seed ) + seed * 90.0 ) ); vec4 m = modelViewMatrix * vec4( p, 1.0 ); gl_Position = projectionMatrix * m; gl_PointSize = uTall * ( 0.004 + 0.007 * seed * seed ) / - m.z; }`,
      fragmentShader: 'uniform float uFade; varying float vA; void main() { float d = length( gl_PointCoord - 0.5 ) * 2.0; gl_FragColor = vec4( vec3( 1.0, 0.72, 0.34 ) * max( 0.0, vA ) * uFade * 0.6 * pow( max( 0.0, 1.0 - d ), 2.0 ), 1.0 ); }',
    }));
    this.dust.renderOrder = 48; this.dust.frustumCulled = false;
    this.group.add(this.dust);
    this.dot = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.07), new THREE.ShaderMaterial({
      ...flat, uniforms: { uHot: { value: 0 }, uPress: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: `uniform float uHot, uPress; varying vec2 vP; void main() { float d = length( vP ), r = mix( 0.3, 0.46, uHot ) * ( 1.0 - 0.35 * uPress ), px = fwidth( d );
        float ring = 1.0 - smoothstep( 0.05, 0.05 + px, abs( d - r ) ), core = 1.0 - smoothstep( 0.12, 0.12 + px, d ), soft = exp( - d * d * 7.0 ) * 0.35;
        gl_FragColor = vec4( mix( vec3( 1.0 ), vec3( 1.0, 0.7, 0.28 ), uHot * 0.8 ), max( max( ring, core ), soft ) * ( 1.0 - smoothstep( 0.85, 1.0, d ) ) ); }`,
    }));
    this.dot.renderOrder = 54; this.dot.frustumCulled = false; this.dot.visible = false;
    this.group.add(this.dot);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    rg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
    rg.setIndex([0, 1, 2, 2, 1, 3]);
    this.ray = new THREE.Mesh(rg, new THREE.ShaderMaterial({
      ...flat, side: THREE.DoubleSide, uniforms: { uFade: { value: 1 } },
      vertexShader: 'varying vec2 vP; void main() { vP = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: 'uniform float uFade; varying vec2 vP; void main() { float w = 1.0 - abs( vP.x * 2.0 - 1.0 ); gl_FragColor = vec4( 1.0, 0.86, 0.62, w * w * uFade * smoothstep( 0.0, 0.25, vP.y ) * ( 0.25 + 0.55 * vP.y ) ); }',
    }));
    this.ray.renderOrder = 53; this.ray.frustumCulled = false; this.ray.visible = false;
    scene.add(this.ray);
  }

  /** Puts up a picture that was made here. */
  give(name: string, t: THREE.Texture) { this.pics.set(name, t); }
  /** Sends for pictures before they are needed. */
  fetch(names: string[]) { for (const n of names) this.pic(n); }
  private pic(name: string) {
    let t = this.pics.get(name);
    if (!t) {
      const url = PICS[`./pics/${name}.jpg`];
      if (!url) return null;
      t = this.loader.load(url, (made) => { made.userData.here = true; });
      t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
      this.pics.set(name, t);
    }
    return t;
  }

  /** Everything that should be there from now on. `fresh`: it is a new page, so what is new comes in one after another. */
  lay(panes: Pane[], fresh: boolean) {
    const want = new Set(panes.map((p) => p.id));
    for (const [id, s] of this.sheets) if (!want.has(id)) { s.going = true; s.wait = 0; }
    panes.forEach((p, i) => {
      let s = this.sheets.get(p.id);
      if (!s) {
        s = new Sheet(this.shape, p);
        s.wait = fresh ? 0.03 + i * 0.012 : 0;
        s.u.uOn.value = p.on ? 1 : 0;
        this.sheets.set(p.id, s);
        this.group.add(s.mesh);
      }
      if (s.going) { s.going = false; s.wait = fresh ? 0.03 + i * 0.012 : 0; }
      s.pane = p;
      s.mesh.renderOrder = 50 + i * 0.01;
      s.u.uAt.value.set(p.u, p.v, p.w, p.h);
      s.u.uRound.value = p.radius ?? 0.014;
      s.u.uShade.value = p.shade ?? 0.62;
      tint(p.accent ?? '#ffcf7a', s.u.uAccent.value);
      const f = tint(p.fill?.[0] ?? '#000000', new THREE.Color());
      s.u.uFill.value.set(f.r, f.g, f.b, p.fill?.[1] ?? 0);
      if (p.art !== s.art) { s.art = p.art ?? ''; s.u.uArtK.value = 0; s.u.uArt.value = blank; }
      const key = p.paint ? p.key ?? '' : null;
      if (key !== s.key) { s.key = key; if (key === null) s.u.uHasText.value = 0; else if (!this.queue.includes(s)) this.queue.push(s); }
    });
    if (!want.has(this.hover)) this.hover = '';
  }

  /** Every word is drawn again (the lettering has arrived). */
  redo() { for (const s of this.sheets.values()) if (s.key !== null && !this.queue.includes(s)) this.queue.push(s); }

  private ink(s: Sheet) {
    const p = s.pane;
    if (!p.paint || this.sheets.get(p.id) !== s) return;
    const w = Math.round(p.w * DOTS), h = Math.round(p.h * DOTS);
    if (s.tex && (s.tex.image.width !== w || s.tex.image.height !== h)) { s.tex.dispose(); s.tex = null; }
    if (!s.tex) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      s.tex = new THREE.CanvasTexture(c);
      s.tex.premultiplyAlpha = true; s.tex.anisotropy = 4; s.tex.colorSpace = THREE.NoColorSpace;
    }
    const g = (s.tex.image as HTMLCanvasElement).getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h);
    p.paint(g, w, h);
    s.tex.needsUpdate = true;
    s.u.uText.value = s.tex; s.u.uHasText.value = 1;
  }

  /** Stands the menu up in front of the player. */
  raise(big: number) {
    const cam = this.camera;
    cam.getWorldPosition(this.a); cam.getWorldDirection(this.b).setY(0);
    if (this.b.lengthSq() < 1e-4) this.b.set(0, 0, -1);
    this.group.position.copy(this.a); this.group.position.y -= 0.1 * big;
    this.group.rotation.set(0, Math.atan2(-this.b.x, -this.b.z), 0);
    this.group.scale.setScalar(big);
    this.group.updateMatrixWorld(true);
    if (!this.open) for (const s of this.sheets.values()) { s.fade = 0; s.wait = 0.02 + Math.abs(s.pane.u) * 0.12 + (s.pane.lift ? 0.05 : 0); s.press = 0; }
    this.open = true;
    this.group.visible = true;
  }
  lower() { this.open = false; this.hover = ''; this.dot.visible = this.ray.visible = false; }

  /** Where the hand is pointing: a ray from inside the cylinder meets it once. */
  point(aim: Aim | null, beam: boolean) {
    this.pointed = false;
    let id = '';
    if (aim) {
      this.inv.copy(this.group.matrixWorld).invert();
      const o = this.a.copy(aim.origin).applyMatrix4(this.inv), d = this.b.copy(aim.dir).transformDirection(this.inv);
      const R = RADIUS - this.depth, A = d.x * d.x + d.z * d.z, B = o.x * d.x + o.z * d.z, C = o.x * o.x + o.z * o.z - R * R, D = B * B - A * C;
      if (A > 1e-5 && D > 0) {
        const t = (-B + Math.sqrt(D)) / A, x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        if (t > 0 && z < 0) {
          const u = Math.atan2(x, -z) * RADIUS;
          this.spot.set(u, y);
          this.pointed = Math.abs(u) < 1.6 && Math.abs(y) < 0.85;
          // a hand is never quite still: the one you are on lets go a little later, and a near miss counts
          let best = 0.022;
          for (const s of this.sheets.values()) {
            const p = s.pane;
            if (!p.tap || p.off || s.going) continue;
            const off = Math.max(Math.abs(u - p.u) - p.w / 2, Math.abs(y - p.v) - p.h / 2, 0) - (p.id === this.hover ? 0.012 : 0);
            if (off < best) { best = off; id = p.id; }
          }
          this.dot.position.set(Math.sin(u / RADIUS) * (R - 0.012), y, -Math.cos(u / RADIUS) * (R - 0.012));
          this.dot.rotation.set(0, -u / RADIUS, 0);
          this.dot.updateMatrixWorld(true);
        }
      }
    }
    this.dot.visible = this.pointed;
    this.ray.visible = this.pointed && beam;
    if (this.ray.visible && aim) {
      const to = this.dot.getWorldPosition(this.a), from = this.b.copy(aim.origin), side = this.camera.getWorldPosition(this.c).sub(to).cross(this.e.copy(to).sub(from)).normalize();
      const at = this.ray.geometry.attributes.position as THREE.BufferAttribute, w = 0.0035 * this.group.scale.x;
      at.setXYZ(0, from.x - side.x * w, from.y - side.y * w, from.z - side.z * w); at.setXYZ(1, from.x + side.x * w, from.y + side.y * w, from.z + side.z * w);
      at.setXYZ(2, to.x - side.x * w, to.y - side.y * w, to.z - side.z * w); at.setXYZ(3, to.x + side.x * w, to.y + side.y * w, to.z + side.z * w);
      at.needsUpdate = true;
    }
    if (id !== this.hover) {
      this.hover = id;
      const s = this.sheets.get(id);
      if (s) { s.sheen = -0.3; this.onHover?.(); }
    }
  }

  /** Shows that something was pressed. */
  pressed(id: string) { const s = this.sheets.get(id); if (s) { s.press = 1; s.u.uPoint.value.set(this.spot.x - s.pane.u, this.spot.y - s.pane.v); } this.dot.material.uniforms.uPress.value = 1; }

  update(dt: number) {
    if (!this.group.visible) return;
    this.time += dt;
    this.all = THREE.MathUtils.clamp(this.all + (this.open ? dt / 0.25 : -dt / 0.14), 0, 1);
    const near = (k: number) => 1 - Math.exp(-dt * k);
    this.camera.getWorldPosition(this.dusk.position);
    this.dusk.scale.setScalar(this.group.scale.x);
    this.dusk.material.opacity = 0.52 * this.all;
    this.dusk.visible = this.all > 0.01;
    this.dust.material.uniforms.uTime.value = this.time; this.dust.material.uniforms.uFade.value = this.all;
    const dot = this.dot.material.uniforms;
    dot.uHot.value += ((this.hover ? 1 : 0) - dot.uHot.value) * near(18);
    dot.uPress.value *= Math.exp(-dt * 9);
    this.ray.material.uniforms.uFade.value = this.all;
    // a few panes a frame: drawing them all at once would be felt
    for (let n = 0; n < 4 && this.queue.length; n++) this.ink(this.queue.shift()!);
    let depth = 0;
    for (const [id, s] of this.sheets) {
      const p = s.pane, hot = id === this.hover && this.open;
      if (s.wait > 0) s.wait -= dt;
      else s.fade = THREE.MathUtils.clamp(s.fade + (s.going ? -dt / 0.1 : dt / 0.22), 0, 1);
      if (s.going && s.fade <= 0) { s.drop(); this.sheets.delete(id); const q = this.queue.indexOf(s); if (q >= 0) this.queue.splice(q, 1); continue; }
      s.hover += ((hot ? 1 : 0) - s.hover) * near(hot ? 16 : 9);
      s.press *= Math.exp(-dt * 4.5);
      s.sheen = Math.min(2, s.sheen + dt * 2.6);
      const come = 1 - Math.pow(1 - s.fade, 3), lift = p.lift ?? 0, u = s.u;
      u.uHover.value = s.hover; u.uPress.value = s.press < 0.02 ? 0 : s.press; u.uSheen.value = s.sheen; u.uTime.value = this.time;
      u.uOn.value += ((p.on ? 1 : 0) - u.uOn.value) * near(12);
      u.uOff.value += ((p.off ? 1 : 0) - u.uOff.value) * near(12);
      u.uFade.value = come * this.all * (p.off ? 0.75 : 1);
      // it comes from behind the glass, leans out to meet the pointer, and gives under a press
      u.uLift.value = lift - 0.14 * (1 - come) * (s.going ? 0.3 : 1) + (p.tap ? 0.045 * s.hover - 0.05 * s.press * s.hover : 0);
      u.uScale.value = 1 - 0.06 * (1 - come) + (p.tap ? 0.018 * s.hover : 0);
      if (hot) { u.uPoint.value.set(this.spot.x - p.u, this.spot.y - p.v); depth = u.uLift.value; }
      if (s.art && u.uArt.value === blank) { const t = this.pic(s.art); if (t?.userData.here) { u.uArt.value = t; u.uArtShape.value = (t.image as HTMLImageElement).width / (t.image as HTMLImageElement).height; } }
      if (u.uArt.value !== blank) u.uArtK.value = Math.min(1, u.uArtK.value + dt / 0.3);
      s.mesh.visible = u.uFade.value > 0.002;
    }
    this.depth += (depth - this.depth) * near(14);
    if (!this.open && this.all <= 0) { this.group.visible = false; this.dusk.visible = false; }
  }
}

// ------------------------------------------------------------------ lettering

export interface Ink { size?: number; font?: string; weight?: number; color?: string; align?: CanvasTextAlign; space?: number; max?: number; caps?: boolean }
const set = (g: CanvasRenderingContext2D, k: Ink) => {
  g.font = `${k.weight ?? 500} ${k.size ?? 24}px ${k.font ?? TEXT}`;
  g.fillStyle = k.color ?? '#e9edf8'; g.textAlign = k.align ?? 'left'; g.textBaseline = 'alphabetic';
  g.letterSpacing = `${k.space ?? 0}px`;
};
/** One line of text with its foot at `y`. Returns how wide it is. */
export function word(g: CanvasRenderingContext2D, s: string, x: number, y: number, k: Ink = {}) {
  set(g, k);
  const t = k.caps ? s.toUpperCase() : s;
  g.fillText(t, x, y, k.max);
  return Math.min(k.max ?? 1e9, g.measureText(t).width);
}
/** Text in lines no wider than `w`. Returns the foot of the line after the last. */
export function lines(g: CanvasRenderingContext2D, s: string, x: number, y: number, w: number, step: number, k: Ink = {}) {
  set(g, k);
  let line = '';
  for (const one of s.split(' ')) {
    if (line && g.measureText(`${line} ${one}`).width > w) { g.fillText(line, x, y); line = one; y += step; } else line = line ? `${line} ${one}` : one;
  }
  if (line) { g.fillText(line, x, y); y += step; }
  return y;
}
/** A five-pointed star, lit or not. */
export function star(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  g.fillStyle = color; g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? r * 0.44 : r; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
  g.closePath(); g.fill();
}
/** A thin line that fades out at both ends, with a small diamond in the middle. */
export function rule(g: CanvasRenderingContext2D, x: number, y: number, w: number, color = '#ffcf7a', gem = true) {
  const f = g.createLinearGradient(x, 0, x + w, 0);
  f.addColorStop(0, `${color}00`); f.addColorStop(0.5, `${color}b0`); f.addColorStop(1, `${color}00`);
  g.fillStyle = f; g.fillRect(x, y - 1, w, 2);
  if (gem) { g.fillStyle = color; g.beginPath(); g.moveTo(x + w / 2, y - 6); g.lineTo(x + w / 2 + 6, y); g.lineTo(x + w / 2, y + 6); g.lineTo(x + w / 2 - 6, y); g.fill(); }
}
