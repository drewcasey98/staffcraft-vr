import * as THREE from 'three';
import { Magpie } from './magpie';
import type { Stage } from './stage';
import type { Enemy, Horde } from './enemies';
import type { Villagers } from './villagers';
import { KEEP, WATER_Y } from './terrain';
import { Room } from './room';
import { choose, fit, over, spot, tops, type Top } from './surfaces';
import { land } from './realm';
import { ISLES, isleEdge } from './realms';
import { rockGeometry } from './scenery';
import type { Bench, Outposts } from './outposts';
import { Fingers } from './fingers';
import { Cup } from './cup';
import { Shrink, type Setting } from './shrink';
import type { Piece } from './pieces';
import { Workshop } from './workshop';
import { SkyHand } from './skyhand';
import type { HandPose } from './gear';

/**
 * Tabletop: the middle of a map, alive and as small as a model railway, on the
 * table in front of you. Nothing in the land changes size. You do: your play
 * space is scaled up about sixty times and set down so that the real table top
 * lies under the cut-out piece of it. (The isle is not cut out. It floats.)
 *
 * Your hands reach right into it. Pinch a golem to pick it up and throw it,
 * sweep a hand through a crowd, or bring a palm down on the table. Either hand
 * takes hold of roofs, houses and trees (fingers.ts), scoops up water (cup.ts)
 * and moves the towers along the edge (outposts.ts). A carved figure of you
 * waits there as well: stood in a street, it takes you down there (shrink.ts). A left pinch on nothing
 * moves the whole village; with both hands, turns and sizes it.
 */
export const TABLE = { x: 2, z: -4, r: 33 }; // the piece on show: it depends on the map
const DEEP = 3.6; // metres of earth under the lowest ground
const UNDER = 13, HOVER = 3.2; // how far down an isle goes, and how high it floats

export class Tabletop {
  on = false;
  /** Where the middle of the village is, for everything that is worked out round the player. */
  readonly centre = new THREE.Vector3(TABLE.x, 0, TABLE.z);
  private surfaces: Top[] = [];
  /** The real surface it is standing on, if the headset knows it. */
  private mine: Top | null = null;
  private way: { at0: THREE.Vector3; turn0: number; real0: number; at: THREE.Vector3; turn: number; real: number; t: number } | null = null;
  private scanT = 0;
  private tell = 4;
  private asked = false;
  private dragging = false;
  private from: THREE.Vector3 | null = null;
  private still = [0, 0];
  private flatWas: (THREE.Vector3 | null)[] = [null, null];
  /** Grows under a hand laid on the table. */
  private halo: THREE.Mesh;
  /** Where it stands in the real room (metres, on the real table top), which way round, and its real radius. */
  private at = new THREE.Vector3(0, 0.75, -0.8);
  private turn = 0;
  private real = 0.5;
  private low = 0;
  private waited = 0;
  private found = false;
  private moved = false;
  private was: (THREE.Vector3 | null)[] = [null, null];
  private palmWas: (THREE.Vector3 | null)[] = [null, null];
  private rest = [0, 0];
  private held: Enemy | null = null;
  private pull = new THREE.Vector3();
  private last = new THREE.Vector3();
  private slab: THREE.Mesh | null = null;
  private shade: THREE.Mesh | null = null;
  private skirt: THREE.Mesh | null = null;
  /** It stood here a moment ago, with another map on it: the next one goes in the same place. */
  private again = false;
  private leftWas = false;
  private hover: THREE.Mesh;
  private v = new THREE.Vector3();
  readonly fingers: Fingers;
  readonly cup: Cup;
  readonly shrink: Shrink;
  /** The clouds over it, and the wind. */
  readonly sky: SkyHand;
  /** The box of buildings, while a village is being built. */
  readonly shop: Workshop;
  /** What was taken off the table for being past its edge. */
  private away: Piece[] = [];
  /** The land closes round the player, who is as small as its people now, or lets go of them again. */
  onSmall: (on: boolean) => void = () => {};
  private poses: (HandPose | null)[] = [null, null];
  private readonly within = (x: number, z: number, pad = 0) => this.inside(x, z, pad);
  onNote: (title: string, sub: string) => void = () => {};
  /** Everything round about the land goes out of sight, or comes back. */
  onAlone: (on: boolean) => void = () => {};
  /** Keeps it inside the space that was marked out in the headset, if that is known: moves the point, returns the size. */
  shelter: (at: THREE.Vector3, real: number, least: number) => number = (_at, real) => real;
  /** The outline arrived late: until it has a place, it can still move. */
  sheltered() { if (this.on && !this.placed) { this.real = this.shelter(this.at, this.real, 0.34); this.apply(); } }

  constructor(private stage: Stage, private player: THREE.Group, private horde: Horde, private posts: Outposts, atlas: THREE.DataArrayTexture) {
    this.fingers = new Fingers(stage, horde);
    this.cup = new Cup(stage, horde);
    this.sky = new SkyHand(stage, horde);
    this.sky.onNote = (title, sub) => this.onNote(title, sub);
    this.shop = new Workshop(stage, posts, atlas, player);
    this.setting = { player, scale: 66, turn: 0, home: new THREE.Vector3(), spot: new THREE.Vector3(), face: 0, inside: (x, z, pad) => this.inside(x, z, pad) };
    this.shrink = new Shrink(stage, atlas, player);
    this.shrink.onSmall = (on, at) => { if (on) this.enter(at); else this.leave(); };
    this.fingers.onNote = (title, sub) => this.onNote(title, sub);
    this.cup.onNote = (title, sub) => this.onNote(title, sub);
    this.hover = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 36).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffe07a', transparent: true, opacity: 0.9, fog: false, toneMapped: false }));
    this.hover.visible = false;
    stage.scene.add(this.hover);
    this.halo = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 6, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#8fe8c8', transparent: true, fog: false, toneMapped: false, depthTest: false }));
    this.halo.visible = false; this.halo.renderOrder = 40;
    player.add(this.halo);
  }

  /** The right hand has something in it, or is about to. */
  handful = false;
  private met = false;
  /** The people of the town, who can be picked up. */
  folk: Villagers | null = null;
  /** The player is down in the village, and walks about in it. */
  get small() { return this.on && this.shrink.small; }
  get scale() { return TABLE.r / this.real; }
  /** How much bigger a hand is than it was made for (1 on a table of the usual size). */
  private get reach() { return this.scale / 66; }
  inside(x: number, z: number, pad = 0) {
    const dx = x - TABLE.x, dz = z - TABLE.z, d = Math.hypot(dx, dz);
    return d < TABLE.r - pad && (!land.now.isles || d < isleEdge(ISLES[0], Math.atan2(dz, dx)) - pad);
  }
  get bench(): Bench { const [x, z] = land.now.table.heart; return { player: this.player, at: this.at, real: this.real, scale: this.scale, low: this.low, inside: (a, b, pad) => this.inside(a, b, pad), middle: { x, z } }; }

  /** Sets it up in front of someone whose head is at `head` (in the play space). */
  begin(head: THREE.Vector3, yaw: number) {
    const s = this.stage;
    this.on = true;
    const t = land.now.table;
    TABLE.x = t.x; TABLE.z = t.z; TABLE.r = t.r;
    this.centre.set(t.x, 0, t.z);
    if (!this.again) {
      this.waited = 0;
      this.found = this.moved = false;
      this.surfaces = [];
      this.mine = this.way = null;
      this.scanT = 0; this.tell = 4;
      this.still = [0, 0];
      this.real = 0.5;
      this.at.set(head.x - Math.sin(yaw) * 0.85, THREE.MathUtils.clamp(head.y - 0.6, 0.45, 0.9), head.z - Math.cos(yaw) * 0.85);
      this.turn = -yaw + (land.now.table.turn ?? 0);
      this.real = this.shelter(this.at, this.real, 0.34);
    }
    this.again = false;
    this.cut(true);
    this.build();
    this.trim();
    this.apply();
  }

  /** More of the land goes on the same table, or less: everything on it is that much smaller. */
  resize(r: number) {
    land.now.table.r = r;
    if (!this.on || this.small || r === TABLE.r) return;
    for (const m of [this.slab, this.shade, this.skirt]) if (m) { this.stage.scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    this.slab = this.shade = this.skirt = null;
    this.stage.physics.recall(this.away);
    this.away = [];
    TABLE.r = r;
    this.cut(true);
    this.build();
    this.trim();
    this.apply();
  }

  /** Only the piece on the table is there, or the whole land with its sky. */
  private cut(on: boolean) {
    const s = this.stage;
    if (on) KEEP.value.set(TABLE.x, TABLE.z, TABLE.r, 1); else KEEP.value.w = 0;
    s.world.bare = on;
    this.onAlone(on);
    s.world.keep = on ? (x, z) => this.inside(x, z, 1.5) : null;
    s.terrain.crop(on);
    for (const m of [this.slab, this.shade, this.skirt]) if (m) m.visible = on;
  }

  // ---------------------------------------------------------------- down into it and back

  private readonly setting: Setting;
  private get place(): Setting {
    const S = this.setting, b = this.posts.beside(-1.15, this.bench);
    S.scale = this.scale; S.turn = this.turn; this.home(S.home);
    S.spot.copy(b.at); S.face = b.face;
    this.shrink.sign(b.label, b.turn);
    return S;
  }

  /** The dark lifts, and the street is a street. */
  private enter(at: THREE.Vector3) {
    this.fingers.hush(); this.cup.clear(); this.sky.clear(); this.folk?.release();
    this.hover.visible = this.halo.visible = false;
    this.cut(false);
    this.stage.physics.recall(this.away);
    this.away = [];
    this.player.scale.setScalar(1);
    this.player.rotation.set(0, this.turn, 0);
    this.from = null; this.dragging = false;
    this.onSmall(true);
    this.settleAt(at.x, at.z, this.turn);
  }
  /** Stands the player somewhere, on their own feet. */
  settleAt: (x: number, z: number, yaw: number) => void = () => {};

  private leave() {
    this.cut(true);
    this.trim();
    this.was = [null, null]; this.palmWas = [null, null]; this.leftWas = false;
    this.onSmall(false);
  }

  /** A spot in front of the player, down in the village, for the way back up. */
  wayOut(yaw: number) { return this.shrink.wayOut(this.place, yaw); }

  /** Back to being a giant at a table. `sent`: knocked out of the village. */
  grow(sent = false) { if (this.small) this.shrink.rise(sent); }

  /** `again`: only to put another map in its place. */
  end(again = false) {
    if (!this.on) return;
    if (this.small) this.leave();
    this.on = false;
    this.shrink.clear();
    this.shop.close();
    this.away = [];
    this.again = again;
    this.posts.clear();
    this.folk?.release();
    this.fingers.clear();
    this.sky.clear();
    this.cup.clear();
    this.held = null;
    this.hover.visible = this.halo.visible = false;
    this.cut(false);
    for (const m of [this.slab, this.shade, this.skirt]) if (m) { this.stage.scene.remove(m); m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    this.slab = this.shade = this.skirt = null;
    this.player.scale.setScalar(1);
    this.player.updateMatrixWorld(true);
  }

  /** Takes away every building that is not on the table. Whole ones only, so nothing is cut in half. Call after each rebuild, which brings them back. */
  trim() {
    if (!this.on || this.small) return;
    const physics = this.stage.physics, keep = new Map<number, boolean | null>();
    for (const p of [...physics.pieces]) {
      if (p.gone || (p.owner && p.temp)) continue; // (golems are made of pieces too)
      let k = keep.get(p.structure);
      if (k === undefined) {
        const box = p.structure >= 0 ? physics.footprint(p.structure) : null;
        // walls that run right round the town are taken a stone at a time
        k = !box || box.max.x - box.min.x > 26 || box.max.y - box.min.y > 26 ? null : this.inside((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, 3);
        keep.set(p.structure, k);
      }
      if (!(k ?? this.inside(p.pos.x, p.pos.z, 0.8)) || (p.kind === 'kinematic' && !this.inside(p.pos.x, p.pos.z, 7))) { if (!p.temp) this.away.push(p); physics.remove(p); }
    }
  }

  /** The block of earth it is cut out of, and its shadow on the table. */
  private build() {
    if (land.now.isles) { this.isle(); return; }
    const { terrain, scene } = this.stage, N = 160, pos: number[] = [], col: number[] = [], idx: number[] = [], R = TABLE.r;
    const tops = Array.from({ length: N }, (_, i) => { const a = (i / N) * Math.PI * 2; return terrain.height(TABLE.x + Math.cos(a) * R, TABLE.z + Math.sin(a) * R); });
    this.low = Math.min(WATER_Y, ...tops) - DEEP;
    const { paint, liquid } = land.now, turf = new THREE.Color(paint.base), [soil, clay, rock] = paint.under.map((c) => new THREE.Color(...c));
    const rows: [number, THREE.Color][] = [[0, turf], [0.35, turf], [0.36, soil], [1.5, soil], [1.52, clay], [2.5, clay], [2.52, rock], [99, rock]];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2, top = tops[i % N], n = 0.86 + 0.28 * Math.abs(Math.sin(i * 12.9898) * 43758.5 % 1);
      rows.forEach(([d, c], j) => {
        const wave = j > 1 && j < rows.length - 1 ? Math.sin(a * 7 + j) * 0.18 : 0, y = Math.max(this.low, top - d + wave), r = R * (j ? 0.999 : 1) - (d > 90 ? 1.2 : 0);
        pos.push(TABLE.x + Math.cos(a) * r, y + (j === 0 ? 0.06 : 0), TABLE.z + Math.sin(a) * r);
        col.push(c.r * n, c.g * n, c.b * n);
      });
    }
    const M = rows.length;
    for (let i = 0; i < N; i++) for (let j = 0; j < M - 1; j++) { const a = i * M + j, b = a + M; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.slab = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.slab.frustumCulled = false;
    this.shadow(R);
    scene.add(this.slab);
    if (liquid === 'none') return;
    // where a river is cut through, its water shows in the side of the block
    const wp: number[] = [], wi: number[] = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2, x = TABLE.x + Math.cos(a) * R * 1.001, z = TABLE.z + Math.sin(a) * R * 1.001, y = terrain.height(x, z);
      wp.push(x, Math.min(y, WATER_Y), z, x, WATER_Y, z);
      if (i < N && (y < WATER_Y || terrain.height(TABLE.x + Math.cos(((i + 1) / N) * Math.PI * 2) * R, TABLE.z + Math.sin(((i + 1) / N) * Math.PI * 2) * R) < WATER_Y)) wi.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    if (!wi.length) return;
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg.setIndex(wi); wg.computeVertexNormals();
    this.skirt = new THREE.Mesh(wg, liquid === 'lava' ? new THREE.MeshBasicMaterial({ color: '#ff7a24', side: THREE.DoubleSide, toneMapped: false }) : new THREE.MeshLambertMaterial({ color: '#2f86b8', transparent: true, opacity: 0.85, side: THREE.DoubleSide, emissive: '#0c3a58', emissiveIntensity: 0.6 }));
    scene.add(this.skirt);
  }

  /** The rock an isle is made of, not as deep as it really is, and its shadow a little way below. */
  private isle() {
    const i = ISLES[0];
    this.low = -UNDER - 1.5 - HOVER;
    this.slab = new THREE.Mesh(rockGeometry((a) => isleEdge(i, a), UNDER, 70, 96, 9).translate(i.x, i.y, i.z), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.slab.frustumCulled = false;
    this.stage.scene.add(this.slab);
    // the turf hangs over the edge
    const N = 192, pos: number[] = [], col: number[] = [], idx: number[] = [], turf = new THREE.Color(land.now.paint.base), low = turf.clone().multiplyScalar(0.55), soil = new THREE.Color('#6a4a30');
    const rows: [number, number, THREE.Color][] = [[-2.4, 0.03, turf], [-1.1, 0.12, turf], [0.1, 0.02, turf], [0.55, -0.35, low], [0.5, -0.95, low], [-0.1, -1.5, soil]];
    for (let k = 0; k <= N; k++) {
      const a = (k / N) * Math.PI * 2, e = isleEdge(i, a), ragged = 0.35 * Math.sin(k * 2.7) * Math.sin(k * 0.9);
      rows.forEach(([out, up, c], j) => { const r = e + out, x = i.x + Math.cos(a) * r, z = i.z + Math.sin(a) * r; pos.push(x, (j < 2 ? this.stage.terrain.height(x, z) : -0.2) + up + (j > 3 ? ragged : 0), z); col.push(c.r, c.g, c.b); });
    }
    const M = rows.length;
    for (let k = 0; k < N; k++) for (let j = 0; j < M - 1; j++) { const a = k * M + j, b = a + M; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    this.skirt = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.stage.scene.add(this.skirt);
    this.shadow(TABLE.r * 0.5, 0);
  }

  /** Darkness round its foot, so that it sits on the table and does not float. (Under what does float, a soft pool of it.) */
  private shadow(R: number, inner = 0.9) {
    const sg = new THREE.RingGeometry(R * inner, R * (inner ? 1.18 : 1.5), 64, 1).rotateX(-Math.PI / 2), sp = sg.attributes.position, sc = new Float32Array(sp.count * 4);
    for (let i = 0; i < sp.count; i++) sc[i * 4 + 3] = Math.hypot(sp.getX(i), sp.getZ(i)) < R ? 0.5 : 0;
    sg.setAttribute('color', new THREE.BufferAttribute(sc, 4));
    this.shade = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    this.shade.position.set(TABLE.x, this.low + 0.05, TABLE.z);
    this.stage.scene.add(this.shade);
  }

  /** Puts the player where the village is where it should be. */
  private apply() {
    const K = this.scale, p = this.player;
    p.scale.setScalar(K);
    p.rotation.set(0, this.turn, 0);
    this.home(p.position);
    p.updateMatrixWorld(true);
    this.centre.y = this.stage.terrain.height(TABLE.x, TABLE.z);
  }

  private home(out: THREE.Vector3) {
    this.v.copy(this.at).multiplyScalar(this.scale).applyAxisAngle(THREE.Object3D.DEFAULT_UP, this.turn);
    return out.set(TABLE.x - this.v.x, this.low - this.v.y, TABLE.z - this.v.z);
  }

  /** Somewhere to stand has been settled on: by finding a table, or by the player's own hand. */
  get placed() { return this.found || this.moved; }

  /** Seconds since it was set up. */
  get patience() { return this.waited; }

  /**
   * Looks for a real table and stands the village on it. What the headset knows
   * arrives bit by bit, so for the first while a better table can still take
   * over from the first one; after that it only follows its own (when the play
   * space is recentred, say).
   */
  scan(dt: number, frame: XRFrame | null, base: XRReferenceSpace | null, session: XRSession | null, head: THREE.Vector3, look: THREE.Vector3) {
    if (!this.on || this.small || this.shrink.moving || !frame || !base) return;
    this.waited += dt;
    if ((this.scanT -= dt) > 0) return;
    this.scanT = 0.4;
    const { planes, boxes } = Room.read(frame, base);
    this.surfaces = tops(planes, boxes);
    if (!planes.length && !boxes.length && this.waited > 3 && !this.asked) {
      // the headset has never been shown this room: it can be asked, once, to look at it now
      this.asked = true;
      try { (session as unknown as { initiateRoomCapture?: () => Promise<void> })?.initiateRoomCapture?.()?.catch?.(() => {}); } catch { /* not supported */ }
    }
    if (!this.placed && this.waited > this.tell) {
      this.tell = this.waited + 9;
      this.onNote('Show me your table', 'Lay your open hand flat on it and hold still. Or pinch with your left hand and drag');
    }
    if (this.moved) return;
    const mine = this.mine && this.surfaces.find((t) => t.at.distanceTo(this.mine!.at) < 0.5 && Math.abs(t.short - this.mine!.short) < 0.2);
    const best = this.waited < 15 || !this.found ? choose(this.surfaces, head, look) : mine;
    if (!best) return;
    // the one it is on already, unless that has shifted or another is called a table and this is not
    if (this.mine && mine && (best === mine || best.rank <= mine.rank)) {
      const off = mine.at.clone().sub(this.mine.at);
      if (off.length() > 0.015) { this.mine = mine; this.glide(this.at.clone().add(off), this.turn, this.real); }
      return;
    }
    const first = !this.found;
    this.found = true;
    this.mine = best;
    this.stand(best, head);
    if (first) this.onNote(best.rank > 1 ? 'On your table' : 'On the nearest flat top', 'Drag it with a left pinch if you want it elsewhere');
  }

  /** On a real surface, as big as it allows, turned so that you look up the main street. */
  private stand(t: Top, head: THREE.Vector3) {
    const real = fit(t), at = spot(t, head, real);
    this.glide(at, -Math.atan2(head.x - at.x, head.z - at.z) + (land.now.table.turn ?? 0), real);
  }

  /** Slides over to a new place, and clicks when it gets there. */
  private glide(at: THREE.Vector3, turn: number, real: number) {
    turn = this.turn + Math.atan2(Math.sin(turn - this.turn), Math.cos(turn - this.turn));
    this.way = { at0: this.at.clone(), turn0: this.turn, real0: this.real, at, turn, real, t: 0 };
  }

  /**
   * A hand laid flat and still: that is where the table is. `flat` is the height
   * and place under each open palm, or null. Listens until the village has a
   * place, and a little longer in case that place is the wrong one.
   */
  private feel(dt: number, flat: (THREE.Vector3 | null)[], head: THREE.Vector3) {
    let k = 0;
    for (let i = 0; i < 2; i++) {
      const p = flat[i], was = this.flatWas[i];
      this.flatWas[i] = p?.clone() ?? null;
      const wanted = !!p && !this.moved && this.waited < 40 && (!this.found || Math.abs(p.y - this.at.y) > 0.06);
      if (!p || !was || !wanted || p.distanceTo(was) / dt > 0.07 || p.y < 0.2 || p.y > head.y - 0.2) { this.still[i] = 0; continue; }
      this.still[i] += dt;
      if (this.still[i] > 0.25 && this.still[i] > k) { k = this.still[i]; this.halo.position.copy(p); }
      if (this.still[i] < 1.1) continue;
      this.still[i] = 0;
      // a surface the headset knows about gives a truer height than a hand does
      const t = this.surfaces.find((o) => Math.abs(o.at.y - p.y) < 0.07 && over(o, p, 0.05));
      this.found = true;
      this.mine = t ?? null;
      if (t) this.stand(t, head);
      else {
        // just beyond the hand, so that it is not standing on it
        const real = 0.42, d = p.clone().sub(head).setY(0).normalize(), at = p.clone().addScaledVector(d, real * 0.75);
        this.glide(at, -Math.atan2(head.x - at.x, head.z - at.z) + (land.now.table.turn ?? 0), real);
        this.moved = true;
      }
      this.stage.onHaptic(0.8, 120);
      this.onNote('Here it is', 'Drag it with a left pinch, turn and size it with both hands');
    }
    this.halo.visible = k > 0;
    if (k > 0) { const s = 0.05 + 0.11 * Math.min(1, k / 1.1); this.halo.scale.setScalar(s); (this.halo.material as THREE.MeshBasicMaterial).opacity = 0.4 + 0.5 * Math.min(1, k / 1.1); }
  }

  /**
   * Hands in the world. `palms` are the wrists or controllers, `pinch` the pinching
   * points and whether each is closed (left, right).
   */
  update(realDt: number, dt: number, palms: (THREE.Vector3 | null)[], points: (THREE.Vector3 | null)[], leftPinch: boolean, rightPinch: boolean, poses: (HandPose | null)[] = [null, null], flat: (THREE.Vector3 | null)[] = [null, null], head = new THREE.Vector3(0, 1.5, 0)) {
    if (!this.on || realDt <= 0) return;
    this.poses = poses;
    const away = this.shrink.update(realDt, this.place, points, this.stage.camera.position) || this.small;
    this.posts.tuck(away);
    if (away) {
      this.horde.board = { centre: this.centre, r: TABLE.r, low: this.low, big: this.reach, scale: this.scale, folk: this.folk, inside: this.within, small: true };
      this.thief?.hands(realDt, [null, null], [null, null], [false, false], [true, true]);
      this.shop.hide();
      this.posts.update(realDt, dt, this.bench, [null, null], head);
      this.leftWas = leftPinch;
      return;
    }
    // (a palm that faces up is holding something, not feeling for a table)
    this.feel(realDt, flat.map((p, i) => ((poses[i]?.up.y ?? -1) > 0 ? null : p)), head);
    if (this.way) {
      const w = this.way, k = Math.min(1, (w.t += realDt) / 0.55), e = 1 - Math.pow(1 - k, 3);
      this.at.lerpVectors(w.at0, w.at, e);
      this.turn = THREE.MathUtils.lerp(w.turn0, w.turn, e); this.real = THREE.MathUtils.lerp(w.real0, w.real, e);
      this.apply();
      if (k >= 1) { this.way = null; this.stage.fx.sfx.restore(); this.stage.fx.sfx.click(); this.stage.onHaptic(0.5, 50); }
    }
    // the left hand takes hold of a tower or a piece of the village, if there is one there, or else of all of it
    const cloudy = this.sky.hint(points[0], this.scale), thief = this.thief;
    if (leftPinch && !this.leftWas && thief?.seize(0, points[0])) this.leftWas = true;
    if (this.shop.on) { if (leftPinch && !this.leftWas && !cloudy && !this.cup.holds(0) && !this.shrink.grab(0, points[0], this.reach) && !this.folk?.grab(0, points[0])) this.shop.grab(0, points[0], poses[0]); }
    else if (leftPinch && !this.leftWas && !cloudy && !this.posts.grab(0, points[0]) && !this.shrink.grab(0, points[0], this.reach) && !this.cup.holds(0) && !this.folk?.grab(0, points[0])) this.fingers.grab(0, points[0], poses[0], this.reach);
    if (!leftPinch && this.leftWas) { thief?.unhold(0); this.posts.drop(0); this.shop.drop(0); this.shrink.drop(0, this.place); this.fingers.drop(0, this.reach, this.within); this.folk?.drop(0); }
    this.leftWas = leftPinch;
    const [busyL, busyR] = [!!thief?.holds(0) || this.posts.holds(0) || this.shop.holds(0) || this.shrink.holds(0) || this.fingers.holds(0) || this.cup.holds(0) || !!this.folk?.holds(0) || this.sky.holds(0) || (leftPinch && cloudy), !!thief?.holds(1) || !!this.held || this.posts.holds(1) || this.shop.holds(1) || this.shrink.holds(1) || this.fingers.holds(1) || !!this.folk?.holds(1) || this.sky.holds(1)];
    this.move(points, leftPinch && !busyL, rightPinch && !busyR);
    const s = this.stage, fx = s.fx, K = this.scale, big = this.reach;
    this.posts.update(realDt, dt, this.bench, points, head);
    if (this.folk) this.folk.giant = { big, scale: K, points, poses, closed: [leftPinch, rightPinch], inside: this.within, low: this.low, centre: this.centre };

    this.shop.update(realDt, this.bench, points, poses);
    const full = (i: number) => !!thief?.holds(i) || this.posts.holds(i) || this.shop.holds(i) || this.shrink.holds(i) || this.fingers.holds(i) || this.cup.holds(i) || !!this.folk?.holds(i) || (i === 1 && !!this.held) || this.dragging;
    this.sky.update(realDt, points, poses, [leftPinch, rightPinch], [full(0), full(1)], K, this.folk, this.within, this.centre, TABLE.r);

    // --- a thief on the table
    this.horde.board = { centre: this.centre, r: TABLE.r, low: this.low, big, scale: K, folk: this.folk, inside: this.within, small: false };
    thief?.hands(realDt, points, palms, [leftPinch || this.sky.fists[0], rightPinch || this.sky.fists[1]], [busyL || this.sky.spinning(0), busyR || this.sky.spinning(1)]);
    const part = busyR ? null : thief?.find(points[1]) ?? (busyL ? null : thief?.find(points[0])) ?? null;

    // --- somebody between your fingers
    const tip = points[1];
    if (this.held && !this.held.alive) this.held = null;
    if (this.held && tip) {
      this.pull.lerp(this.v.subVectors(tip, this.last).divideScalar(realDt), 0.35);
      this.last.copy(tip);
      this.held.root.copy(tip).setY(tip.y - this.held.height * 0.75);
    }
    const near = part || busyR || !tip || (leftPinch && !busyL) ? null : this.nearest(tip), one = near || part ? null : (busyR || (leftPinch && !busyL) ? null : this.folk?.find(tip)) ?? (busyL || leftPinch ? null : this.folk?.find(points[0])) ?? null, post = near || part || one || busyR || !tip ? null : this.shop.on ? this.shop.hint(tip) ?? (busyL ? null : this.shop.hint(points[0])) : this.posts.hint(tip);
    this.hover.visible = !!near || !!post || !!one || !!part;
    if (part) { this.hover.position.copy(part.at); this.hover.scale.setScalar(part.r); }
    this.handful = busyR || this.hover.visible;
    if (one) { this.hover.position.copy(one.pos).setY(one.pos.y + 0.15); this.hover.scale.setScalar(0.75 * one.grow); if (!this.met) { this.met = true; this.onNote('Pinch to pick them up', 'They will have something to say about it'); } }
    if (post) { this.hover.position.copy(post.at).setY(post.at.y + 0.3); this.hover.scale.setScalar(post.r); }
    this.cup.update(realDt, poses, [leftPinch, rightPinch], K, this.low, this.within);
    this.fingers.update(realDt, points, poses, [this.shop.on || !!part || leftPinch || !!this.folk?.find(points[0]) || this.cup.open(0) || !!this.posts.hintFor(points[0]) || this.shrink.hint(points[0], this.reach) || this.shrink.holds(0), this.shop.on || busyR || this.shrink.hint(points[1], this.reach) || !!part || !!near || !!post || !!one || this.cup.open(1) || rightPinch || (leftPinch && !busyL)], big, this.low, this.within);
    if (near) { this.hover.position.copy(near.root).setY(near.root.y + 0.3); this.hover.scale.setScalar(near.radius * 1.7); }

    // --- a hand swept through them, or brought down flat
    for (let i = 0; i < 2; i++) {
      this.rest[i] -= realDt;
      const p = palms[i], was = this.palmWas[i];
      this.palmWas[i] = p ? p.clone() : null;
      if (!p || !was || dt <= 0 || (i === 0 && leftPinch) || (i === 1 && busyR) || this.cup.open(i) || this.sky.holds(i) || this.sky.spinning(i)) continue;
      const v = p.clone().sub(was).divideScalar(realDt * K), fast = v.length(), ground = s.ground(p.x, p.z);
      if (fast > 6 || fast < 1 || this.rest[i] > 0 || !this.inside(p.x, p.z, -4)) continue;
      if (v.y < -1 && p.y < ground + 9 * big) {
        this.rest[i] = 0.5;
        const at = p.clone().setY(ground + 0.5);
        fx.shock(at, new THREE.Color('#ffe0a0'), 13 * big, 0.5, 0.5);
        fx.dust(at, 5); fx.sfx.boom(1.6); s.terrain.ripple(at, 2);
        s.onHaptic(1, 160);
        for (const e of [...this.horde.list]) { if (e.grand) continue; const d = Math.hypot(e.root.x - at.x, e.root.z - at.z); if (d < 11 * big && e.root.y < ground + 6) { e.hurl(new THREE.Vector3((e.root.x - at.x) * 1.5, 26 - d, (e.root.z - at.z) * 1.5)); e.damage(60, 'impact'); } }
      } else if (p.y < ground + 11 * big) {
        for (const e of [...this.horde.list]) {
          if (e.grand || e.airborne || e.pos.distanceTo(p) > 5 * big + e.radius) continue;
          this.rest[i] = 0.12;
          e.hurl(v.clone().multiplyScalar(K * 0.4).clampLength(0, 60).setY(16));
          e.damage(30, 'impact');
          fx.sfx.at(e.pos).boom(0.9);
          s.onHaptic(0.7, 80);
        }
      }
    }
  }

  /** Whoever has come to rob the place, if they have (magpie.ts). */
  private get thief() { return this.horde.list.find((e): e is Magpie => e instanceof Magpie) ?? null; }

  private nearest(p: THREE.Vector3) {
    let best: Enemy | null = null, bd = 4.2 * this.reach;
    for (const e of this.horde.list) { const d = e.pos.distanceTo(p) - e.radius; if (d < bd && e.liftable) { bd = d; best = e; } }
    return best;
  }

  /** The right hand pinched. True if it caught someone. */
  grab(at: THREE.Vector3 | null) {
    if (!this.on || !at || this.small) return false;
    if (this.shrink.moving) return true;
    if (this.sky.holds(1) || this.sky.hint(at, this.scale)) return true; // a hand on a cloud
    if (this.cup.holds(1)) return true; // a hand full of water casts nothing
    if (this.thief?.seize(1, at)) return true;
    const e = this.nearest(at);
    if (!e && this.shop.on) return this.shrink.grab(1, at, this.reach) || !!this.folk?.grab(1, at) || this.shop.grab(1, at, this.poses[1]);
    if (!e) return this.posts.grab(1, at) || this.shrink.grab(1, at, this.reach) || !!this.folk?.grab(1, at) || this.fingers.grab(1, at, this.poses[1], this.reach);
    this.held = e;
    e.carried = true;
    this.last.copy(at);
    this.pull.set(0, 0, 0);
    this.stage.fx.sfx.grab();
    this.stage.onHaptic(0.6, 60);
    return true;
  }

  /** Is the left hand busy with the whole village? */
  get steering() { return !this.small && this.leftWas && !this.thief?.holds(0) && !this.posts.holds(0) && !this.shop.holds(0) && !this.shrink.holds(0) && !this.fingers.holds(0) && !this.cup.holds(0) && !this.folk?.holds(0) && !this.sky.holds(0); }

  letGo() {
    if (this.small) return;
    this.thief?.unhold(1);
    this.posts.drop(1);
    this.shop.drop(1);
    this.shrink.drop(1, this.place);
    this.fingers.drop(1, this.reach, this.within);
    this.folk?.drop(1);
    const e = this.held;
    if (!e) return;
    this.held = null;
    e.carried = false;
    e.hurl(this.pull.clone().multiplyScalar(0.7).clampLength(0, 130));
    this.stage.fx.sfx.at(e.pos).whoosh();
  }

  /** Where something thrown is: over the land, or past its edge? Used by whoever is falling. */
  readonly edge = (p: THREE.Vector3) => (this.inside(p.x, p.z, -0.3) ? null : this.low);

  /** Moving, turning and sizing the whole village. */
  private move(points: (THREE.Vector3 | null)[], l: boolean, r: boolean) {
    // in the play space, which stays put while the world turns round it
    const now = points.map((p, i) => (p && (i ? r && l : l) ? this.player.worldToLocal(p.clone()) : null)), [a, b] = now, [a0, b0] = this.was;
    this.was = now;
    if (!a || !a0) {
      if (a0 && !a && this.dragging) this.settle();
      this.dragging = false;
      this.from = a ? a.clone() : null;
      return;
    }
    // a pinch only counts as taking hold of the village once it has gone somewhere: the pinch that chose this on the menu does not
    if (!this.dragging && !b && this.from && a.distanceTo(this.from) < 0.03) return;
    this.dragging = true;
    this.moved = true;
    this.way = null;
    if (b && b0) {
      const m0 = a0.clone().add(b0).multiplyScalar(0.5), m = a.clone().add(b).multiplyScalar(0.5);
      const spin = Math.atan2(b.x - a.x, b.z - a.z) - Math.atan2(b0.x - a0.x, b0.z - a0.z), was = this.real;
      this.real = THREE.MathUtils.clamp(this.real * (a.distanceTo(b) / Math.max(0.02, a0.distanceTo(b0))), 0.22, 1.1);
      this.at.sub(m0).applyAxisAngle(THREE.Object3D.DEFAULT_UP, spin).multiplyScalar(this.real / was).add(m);
      this.turn -= spin;
    } else this.at.add(a).sub(a0);
    this.at.y = Math.max(0.02, this.at.y);
    this.apply();
  }

  /** Let go over a real surface, or close above or below one, it comes to rest on it. */
  private settle() {
    let best: Top | null = null, bd = 0.3;
    for (const t of this.surfaces) { const d = Math.abs(t.at.y - this.at.y) / t.rank; if (d < bd && over(t, this.at, 0.12)) { bd = d; best = t; } }
    if (best) this.glide(this.at.clone().setY(best.at.y), this.turn, this.real);
  }

  /** Where a sign about the village stands: behind it as the player sees it, facing them (in the play space). */
  sign(out: THREE.Object3D, head: THREE.Vector3) {
    const d = this.v.subVectors(this.at, head).setY(0);
    if (d.lengthSq() < 1e-4) d.set(0, 0, -1);
    out.position.copy(this.at).addScaledVector(d.normalize(), this.real + 0.04);
    out.position.y += 0.2 + this.real * 0.25;
    const a = Math.atan2(head.x - out.position.x, head.z - out.position.z);
    out.rotation.set(-Math.atan2(head.y - out.position.y, Math.hypot(head.x - out.position.x, head.z - out.position.z)) * 0.7, a, 0, 'YXZ');
  }

  /** For looking at it on a flat screen. */
  put(at: THREE.Vector3, turn: number, real: number) { this.at.copy(at); this.turn = turn; this.real = real; this.moved = true; this.way = null; this.apply(); }
}
