import * as THREE from 'three';
import { skins } from './atlas';
import type { Stage } from './stage';
import type { Piece } from './pieces';
import { land } from './realm';
import { ROOFS } from './light';

/**
 * The hour and the weather. Both change what powers do: rain puts fires out
 * and soaks everyone, storms answer lightning with lightning, wind drives
 * flames across the meadow, and fire burns brighter in the dark.
 */
export type Sky = 'day' | 'dusk' | 'night' | 'rain' | 'storm' | 'wind';
export const SKIES: { id: Sky | 'turning'; name: string; note: string; color: string }[] = [
  { id: 'day', name: 'Clear day', note: 'Every power as it is', color: '#8fd0ff' },
  { id: 'dusk', name: 'Dusk', note: 'Long shadows, a red sky', color: '#ffb080' },
  { id: 'night', name: 'Night', note: 'Fire burns stronger in the dark', color: '#a8b4ff' },
  { id: 'rain', name: 'Rain', note: 'Fires go out. Everyone is soaked. Water is free', color: '#9fc4dc' },
  { id: 'storm', name: 'Thunderstorm', note: 'Lightning calls down more lightning', color: '#c8b8ff' },
  { id: 'wind', name: 'High wind', note: 'Air hits harder and flames race downwind', color: '#d8f0d0' },
  { id: 'turning', name: 'Always changing', note: 'A new sky every two minutes', color: '#ffe07a' },
];
const TURN: Sky[] = ['day', 'wind', 'dusk', 'night', 'storm', 'rain'];
const RAIN: Record<Sky, number> = { day: 0, dusk: 0, night: 0, rain: 0.75, storm: 1, wind: 0 };
const WIND: Record<Sky, number> = { day: 0, dusk: 0, night: 0.4, rain: 1.2, storm: 3, wind: 6 };
const BOX = 22, TALL = 15;
const WHITE = new THREE.Color('#ffffff'), PALE = new THREE.Color('#b8c8ff'), LAMP = new THREE.Color('#ffb060');

export class Weather {
  kind: Sky = 'day';
  /** What was chosen on the menu. */
  pick = 0;
  /** Off in the real room, where the weather is the room's own. */
  indoors = false;
  private was = false;
  private turn = 0;
  private turnT = 0;
  private wet = 0;
  private night = 0;
  private mesh: THREE.Mesh;
  private u = { uTime: { value: 0 }, uAt: { value: new THREE.Vector3() }, uSlant: { value: new THREE.Vector2() }, uAmount: { value: 0 }, uCover: { value: 0 }, uRoof: { value: new THREE.Vector4(0, 0, 0, 0) }, uLight: { value: 1 }, uFlake: { value: 0 }, uTint: { value: new THREE.Color('#b8ccdf') } };
  private strikeT = 4;
  private answerT = 0;
  private soakT = 0;
  private coverT = 0;
  private angle = 0.7;
  private pools: THREE.InstancedMesh;
  private poolT = 0;
  private v = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(private stage: Stage, private lamps: Piece[], lite: boolean) {
    // rain: thin upright strips in a box that travels with the player, all moved by the graphics chip
    const n = lite ? 1500 : 3200, pos = new Float32Array(n * 12), seed = new Float32Array(n * 16), idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = [Math.random(), Math.random(), Math.random(), Math.random()];
      for (let k = 0; k < 4; k++) { pos.set([k & 1 ? 1 : -1, k >> 1, 0], (i * 4 + k) * 3); seed.set(s, (i * 4 + k) * 4); }
      idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    geo.setIndex(idx);
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: this.u,
      vertexShader: /* glsl */ `
        attribute vec4 seed; uniform float uTime; uniform vec3 uAt; uniform vec2 uSlant; uniform float uAmount; uniform float uCover; uniform vec4 uRoof; uniform float uFlake;
        varying float vA;
        void main() {
          float speed = mix(11.0 + seed.w * 5.0, 1.1 + seed.w * 0.9, uFlake);
          vec3 p = vec3(seed.x * ${BOX.toFixed(1)}, seed.y * ${TALL.toFixed(1)} - uTime * speed, seed.z * ${BOX.toFixed(1)});
          p.xz += uSlant * uTime * speed * (1.0 + uFlake * 3.0) + uFlake * 0.5 * vec2(sin(uTime * 0.9 + seed.x * 40.0), cos(uTime * 0.7 + seed.z * 40.0));
          vec3 size = vec3(${BOX.toFixed(1)}, ${TALL.toFixed(1)}, ${BOX.toFixed(1)});
          p = mod(p - uAt + size * 0.5, size) - size * 0.5 + uAt;
          vec3 fall = normalize(vec3(uSlant.x, -1.0, uSlant.y));
          vec3 side = normalize(cross(fall, p - cameraPosition));
          float away = length(p.xz - uAt.xz);
          vA = step(seed.w, uAmount) * smoothstep(0.5, 2.0, away) * (1.0 - smoothstep(8.0, 11.0, away)) * smoothstep(uCover - 0.5, uCover + 0.5, away + 0.01) * (1.0 - position.y * 0.8 * (1.0 - uFlake));
          if (p.y < uRoof.w && length(p.xz - uRoof.xy) < uRoof.z) vA = 0.0;
          float fat = 0.009 + seed.x * 0.012 + away * 0.001;
          p += uFlake > 0.5 ? side * position.x * fat + vec3(0.0, 1.0, 0.0) * (position.y * 2.0 - 1.0) * fat : side * position.x * (0.0035 + away * 0.0009) - fall * position.y * (0.38 + seed.w * 0.25);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uLight; uniform float uFlake; uniform vec3 uTint; varying float vA;
        void main() { if (vA < 0.01) discard; gl_FragColor = vec4(uTint * uLight, vA * mix(0.42, 0.85, uFlake)); }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    // pools of lamplight on the ground, which only show in the dark
    this.pools = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { uK: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uK; varying vec2 vP; void main() { float d = max(0.0, 1.0 - length(vP)); gl_FragColor = vec4(vec3(1.0, 0.56, 0.2) * d * d * 1.3 * uK, 1.0); }',
    }), 160);
    this.pools.count = Math.min(160, lamps.length);
    this.pools.frustumCulled = false;
    this.pools.visible = false;
    stage.scene.add(this.mesh, this.pools);
  }

  get rain() { return this.wet; }

  /** A new map, with lamps of its own. */
  lay(lamps: Piece[]) {
    this.lamps = lamps;
    this.pools.count = Math.min(160, lamps.length);
    this.nearLamp = null; this.poolT = 0;
    this.set(this.kind, true);
  }

  /** The next choice on the menu. */
  /** The player's choice of sky (an index into SKIES). */
  take(index: number) { this.pick = index; this.turn = 0; this.choose(); }
  /** Back to what the menu says. */
  choose(now = false) {
    const id = SKIES[this.pick].id;
    this.turnT = 120;
    this.set(id === 'turning' ? TURN[this.turn % TURN.length] : id, now);
  }

  set(kind: Sky, now = false) {
    this.kind = kind;
    this.strikeT = 5;
    this.angle = Math.random() * 6.283;
    this.stage.world.setClimate(this.indoors ? 'day' : kind, now);
    if (now) this.wet = this.indoors ? 0 : RAIN[kind];
  }

  /** How much more, or less, a power does under this sky. */
  favour(what: string, at: THREE.Vector3): number {
    if (this.indoors) return 1;
    const k = this.kind;
    if (what === 'spark' || what === 'bolt') {
      if (k !== 'storm') return k === 'rain' ? 1.2 : 1;
      // the storm answers lightning with its own
      if (this.answerT <= 0) { this.answerT = 2.2; const p = at.clone(); this.stage.after(0.22, () => this.strike(p, 55)); }
      return 1.6;
    }
    if (what === 'fire') return k === 'rain' ? 0.75 : k === 'storm' ? 0.7 : k === 'night' ? 1.25 : 1;
    if (what === 'water' || what === 'ice') return k === 'rain' ? 1.25 : 1;
    if (what === 'air') return k === 'wind' ? 1.4 : k === 'storm' ? 1.2 : 1;
    return 1;
  }

  /** Lightning out of the cloud. */
  private strike(at: THREE.Vector3, damage: number) {
    const { stage } = this, fx = stage.fx, up = new THREE.Vector3(at.x + (Math.random() - 0.5) * 16, at.y + 62, at.z + (Math.random() - 0.5) * 16);
    const d = at.distanceTo(stage.head);
    // down out of the cloud in long crooked strides, throwing off branches that die in the air
    const w = 0.04 + d * 0.0014;
    let prev = up.clone();
    for (let i = 1; i <= 11; i++) {
      const p = up.clone().lerp(at, i / 11);
      if (i < 11) p.add(new THREE.Vector3((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 7).multiplyScalar(1 - (i / 11) * 0.55));
      fx.segs.timedLine(prev, p, w, WHITE, 0.36);
      fx.segs.timedLine(prev, p, w * 3.2, PALE, 0.26);
      if (i < 10 && Math.random() < 0.5) {
        let q = p.clone();
        for (let k = 0; k < 3; k++) { const e = q.clone().add(new THREE.Vector3((Math.random() - 0.5) * 8, -2 - Math.random() * 3, (Math.random() - 0.5) * 8)); fx.segs.timedLine(q, e, w * (0.5 - k * 0.13), PALE, 0.24 - k * 0.04); q = e; }
      }
      prev = p;
    }
    fx.shock(at, PALE, 3.5, 0.4, 0.5);
    fx.sparks(at, PALE, 26, 7);
    fx.glowAt(at.clone().setY(at.y + 2), PALE, 2.5);
    stage.world.flicker(Math.min(0.5, 14 / (d + 14)));
    stage.after(Math.min(1.2, d / 90), () => { fx.sfx.at(at).thunder(); });
    stage.after(0, () => {
      stage.blast(at, { radius: 3.4, strength: 5, breakRadius: 1.1, maxBreak: 3, damage: 1, trees: 1.4, fx: 0 });
      for (const t of stage.targets) if (t.alive && t.pos.distanceTo(at) < 4 + t.radius) t.damage(damage, 'bolt', at);
      stage.nature.shock(at);
    });
    stage.shake(at, 1.4);
  }

  /** Somewhere for lightning to land: an enemy now and then, otherwise the tallest thing about. */
  private mark(): THREE.Vector3 | null {
    const s = this.stage, f = s.feet, foes = s.targets.filter((t) => t.alive && Math.hypot(t.pos.x - f.x, t.pos.z - f.z) > 7 && t.pos.distanceTo(f) < 60);
    if (foes.length && Math.random() < 0.6) return foes[Math.floor(Math.random() * foes.length)].pos.clone();
    let best: THREE.Vector3 | null = null;
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * 6.283, r = 22 + Math.random() * 50, x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
      const y = s.ground(x, z), hit = s.physics.raycast(this.v.set(x, y + 50, z), new THREE.Vector3(0, -1, 0), 60);
      if (hit?.piece && hit.piece.structure === s.physics.guarded) continue;
      const p = new THREE.Vector3(x, Math.max(y, hit?.point.y ?? y), z);
      if (!best || p.y > best.y) best = p;
    }
    return best;
  }

  update(dt: number, realDt: number) {
    if (this.indoors !== this.was) { this.was = this.indoors; this.set(this.kind, true); }
    const { stage } = this, { nature, fx, head } = stage, kind = this.indoors ? 'day' : this.kind;
    if (SKIES[this.pick].id === 'turning' && !this.indoors && (this.turnT -= dt) <= 0 && this.kind === TURN[this.turn % TURN.length]) { this.turn++; this.choose(); }
    this.answerT -= dt;
    const ease = Math.min(1, realDt * 0.6);
    this.wet += (RAIN[kind] - this.wet) * ease;
    this.night += ((kind === 'night' ? 1 : kind === 'dusk' ? 0.45 : kind === 'storm' ? 0.5 : 0) - this.night) * ease;
    if (this.wet < 0.01) this.wet = 0;
    skins.uDark.value = this.indoors ? 0 : this.night;

    // --- wind: always from one side, wandering a little, in gusts
    this.angle += dt * 0.03;
    const blow = WIND[kind] * (1 + 0.45 * Math.sin(this.u.uTime.value * 0.7) + 0.25 * Math.sin(this.u.uTime.value * 1.9));
    nature.breeze.set(Math.cos(this.angle) * blow, 0, Math.sin(this.angle) * blow);
    nature.rain = this.wet;
    skins.uWet.value = land.now.snow ? 0 : this.wet;
    if (kind === 'wind' && Math.random() < realDt * 26) {
      // leaves and petals going past
      const a = this.angle + Math.PI + (Math.random() - 0.5) * 1.6, r = 6 + Math.random() * 10;
      this.v.set(head.x + Math.cos(a) * r, 0, head.z + Math.sin(a) * r);
      this.v.y = stage.ground(this.v.x, this.v.z) + 0.4 + Math.random() * 4;
      fx.smoke.emit(this.v, new THREE.Vector3(nature.breeze.x * 1.4, (Math.random() - 0.3) * 1.5, nature.breeze.z * 1.4), this.c.set(['#7fae3a', '#c9a23a', '#ffc8dc', '#5d8f34'][Math.floor(Math.random() * 4)]), 2.6, { size: 0.09, grow: 0, alpha: 0.95, drag: 0 });
    }

    // --- rain
    this.u.uTime.value = (this.u.uTime.value + realDt * (stage.frozen ? 0 : 1)) % 3600;
    // snow and ash come down slowly, and always a little of it; rain in the pass is more snow
    const flake = this.indoors ? null : land.now.fall, amount = flake === 'snow' ? 0.3 + this.wet * 0.7 : flake ? 0.16 + this.wet * 0.2 : this.wet;
    this.mesh.visible = amount > 0;
    this.u.uFlake.value = flake ? 1 : 0;
    this.u.uTint.value.set(flake === 'snow' ? '#ffffff' : flake ? '#7a6864' : '#d8e6f2');
    fx.sfx.bed(this.wet * 0.5, Math.min(1, WIND[kind] / 6) * (0.7 + 0.3 * Math.sin(this.u.uTime.value * 0.7)) * 0.4);
    if (amount > 0) {
      this.u.uAt.value.copy(head);
      this.u.uAmount.value = amount;
      this.u.uSlant.value.set(nature.breeze.x * 0.05, nature.breeze.z * 0.05);
      this.u.uLight.value = stage.world.daylight;
      if ((this.coverT -= realDt) <= 0) { this.coverT = 0.3; this.u.uCover.value = stage.physics.raycast(this.v.copy(head).setY(head.y + 0.3), new THREE.Vector3(0, 1, 0), 14) ? 2.6 : 0; }
      // a standing roof keeps the whole of its room dry
      const roof = ROOFS.find((r) => Math.hypot(r.x - head.x, r.z - head.z) < 20 && head.y < r.y + 4);
      this.u.uRoof.value.set(roof?.x ?? 0, roof?.z ?? 0, roof?.r ?? 0, roof?.y ?? 0);
      if (!flake && Math.random() < realDt * 40 * this.wet) {
        const a = Math.random() * 6.283, r = 1.5 + Math.random() * 8;
        this.v.set(head.x + Math.cos(a) * r, 0, head.z + Math.sin(a) * r);
        if (roof && Math.hypot(roof.x - this.v.x, roof.z - this.v.z) < roof.r) this.v.setScalar(-500);
        else this.v.y = Math.max(stage.ground(this.v.x, this.v.z), stage.terrain.waterDepth(this.v.x, this.v.z) > 0 ? stage.terrain.waterLevel : -99) + 0.05;
        fx.smoke.emit(this.v, new THREE.Vector3(0, 0.7, 0), this.c.set('#dfeaf4'), 0.22, { size: 0.09, grow: 1.6, alpha: 0.3, drag: 1 });
      }
      // everyone out in it is soaked
      if (this.wet > 0 && (this.soakT -= dt) <= 0) { this.soakT = 2; for (const t of stage.targets) if (t.alive) t.soak?.(3); }
    }

    // --- the storm's own lightning
    if (kind === 'storm' && (this.strikeT -= dt) <= 0) { this.strikeT = 5 + Math.random() * 6; const p = this.mark(); if (p) this.strike(p, 60); }

    // --- lamps
    this.pools.visible = this.night > 0.02;
    if (this.pools.visible) {
      (this.pools.material as THREE.ShaderMaterial).uniforms.uK.value = this.night;
      if ((this.poolT -= realDt) <= 0) {
        this.poolT = 0.5;
        const m = new THREE.Matrix4();
        let near: Piece | null = null, nd = 14;
        this.lamps.forEach((p, i) => {
          const lit = !p.gone && p.kind === 'fixed';
          this.pools.setMatrixAt(i, lit ? m.makeScale(4.6, 1, 4.6).setPosition(p.pos.x, stage.ground(p.pos.x, p.pos.z) + 0.05, p.pos.z) : m.makeScale(0, 0, 0));
          const d = p.pos.distanceTo(head);
          if (lit && d < nd) { nd = d; near = p; }
        });
        this.pools.instanceMatrix.needsUpdate = true;
        this.nearLamp = near;
      }
      if (this.nearLamp && !this.nearLamp.gone) fx.glowAt(this.nearLamp.pos, LAMP, 0.7 * this.night);
    }
  }
  private nearLamp: Piece | null = null;
}
