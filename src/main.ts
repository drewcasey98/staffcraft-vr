import '@fontsource/marcellus/latin-400.css';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import * as THREE from 'three';
import { buildAtlas, skins } from './atlas';
import { Physics } from './pieces';
import { SPAWN } from './village';
import { land, type RealmId } from './realm';
import { realm, REALMS, settle } from './realms';
import { Township } from './township';
import { Crowd } from './crowd';
import { Skyline } from './skyline';
import { Traffic } from './traffic';
import { Scenery } from './scenery';
import { Wilds } from './wilds';
import { KEEP, Terrain } from './terrain';
import { World } from './world';
import { Mount } from './mount';
import { TABLE, Tabletop } from './tabletop';
import { own } from './kit';
import { Outposts } from './outposts';
import { TOWER_Y, Tower } from './tower';
import { Beacon } from './beacon';
import { Lesson } from './lesson';
import { Crypt } from './crypt';
import { SKIES, Weather } from './weather';
import { Meadow, Water } from './field';
import { Nature } from './nature';
import { Fx } from './effects';
import { Beams, Shade, puffFloor, softLights } from './light';
import { Stage } from './stage';
import { Spellbook, SPELLS, type Aim } from './spells';
import { Bending, MOVES } from './elements';
import { WIZARD, ELEMENTS, type Loadout, type Group } from './abilities';
import { Horde } from './enemies';
import './colossus';
import './cinder';
import './serpent';
import './dragon';
import './rival';
import './squad';
import './masters';
import './imps';
import { Warden } from './warden';
import { Rift } from './rift';
import { Runes, type Rune } from './runes';
import { Boons } from './boons';
import { Villagers } from './villagers';
import { Heavens } from './heavens';
import { over } from './raising';
import { Wildlife } from './wildlife';
import { BOSSES, Game, RIVALS, TOWN_HP, type Mode } from './game';
import { Music } from './music';
import { Voices } from './voice';
import { UI } from './ui';
import type { MenuChoice } from './menu';
import { Cinema } from './cinema';
import { Hud } from './hud';
import { XRInput } from './xrInput';
import { Ring } from './ring';
import { mine, recolor, setDye } from './dye';
import { Gestures, type Palm } from './gestures';
import { Arts, type Quiver } from './arts';
import { Wardrobe, type Slot } from './unlocks';
import { Robes } from './wardrobe';
import { FINISH, Gear, curled, type Worn } from './gear';
import { JOINTS } from './hand';
import { Wheel } from './wheel';
import { Boundary } from './boundary';
import { Room } from './room';
import { BodyMoves, type BodyMove } from './moves';
import { Titan } from './titan';
import { clearLight, plainEyes, shutter } from './eyes';
import { Locomotion, type MoveInput } from './locomotion';
import { AimGuide } from './aim';

const statusEl = document.getElementById('status')!;
const overlay = document.getElementById('overlay')!;
const crosshair = document.getElementById('crosshair')!;
const spellHud = document.getElementById('spellhud')!;

/** The page can be asked to offer the real room first. Both ways to play are always on it, and the menu goes from one to the other. */
const ROOM_FIRST = new URLSearchParams(location.search).has('room');

/** What is played in the real room; everything else is played in the valley. */
const HOME_GAMES: MenuChoice[] = ['haunt', 'table', 'build', 'stead'];

/** Detail levels. The game starts at one that suits the device and steps down by itself if frames run slow. */
const QUALITY = [
  { name: 'lowest', shadow: 0, grass: 0.35, rubble: 380, solver: 2, awake: 380, fine: 0, scale: 0.72 },
  { name: 'low', shadow: 1024, grass: 0.45, rubble: 440, solver: 2, awake: 440, fine: 0, scale: 0.8 },
  { name: 'plain', shadow: 1024, grass: 0.6, rubble: 480, solver: 3, awake: 480, fine: 0, scale: 0.9 },
  { name: 'medium', shadow: 1024, grass: 0.7, rubble: 520, solver: 3, awake: 520, fine: 1, scale: 1 },
  { name: 'high', shadow: 2048, grass: 1, rubble: 760, solver: 4, awake: 700, fine: 1, scale: 1 },
];

async function start() {
  const standalone = /OculusBrowser|Quest|Android/i.test(navigator.userAgent);

  // --- Renderer tuned for a standalone headset
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', alpha: true, stencil: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // The colour grade. A desktop game would do this as a full-screen pass; in a headset that pass is too dear,
  // so it rides inside the tone mapping every material already runs: filmic curve, then golden lights,
  // blue-violet shade and a little more colour.
  THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    `vec3 CustomToneMapping( vec3 color ) {
      color = ACESFilmicToneMapping( color );
      float l = dot( color, vec3( 0.299, 0.587, 0.114 ) );
      color = mix( vec3( l ), color, 1.04 );
      color *= mix( vec3( 0.93, 0.97, 1.09 ), vec3( 1.08, 1.02, 0.89 ), smoothstep( 0.12, 0.8, l ) );
      return clamp( color, 0.0, 1.0 );
    }`,
  );
  softLights();
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.localClippingEnabled = true; // Cleave cuts scenery with clipping planes
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  renderer.xr.setFoveation(1);
  plainEyes(renderer);
  clearLight(renderer);
  // while the valley is all round you nothing of the real room may shine through it, whatever kind of session this is
  const blend = renderer.xr.getEnvironmentBlendMode.bind(renderer.xr);
  let throughIt = () => false;
  let roomMode = false;
  renderer.xr.getEnvironmentBlendMode = () => (throughIt() ? blend() : 'opaque');
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 1600);
  const player = new THREE.Group(); // the rig that walking, turning and teleporting move
  player.add(camera);
  scene.add(player);
  camera.position.set(0, 1.6, 0);

  // --- The world
  const atlas = buildAtlas();
  const physics = new Physics();
  await physics.init(scene, atlas);
  /** The map picked on the menu. Some kinds of game are only played in Emberfall; free roam is wherever this says. */
  let map: RealmId = 'emberfall';
  try { map = realm(localStorage.getItem('staffcraft.map')).id; } catch { /* private browsing */ }
  settle(map);
  physics.sink(land.now.isles);
  // nothing grows on or against the tower
  const TOWER_YARD = { x: -88, z: 98, radius: 9 };
  // nor in front of the way down beside the chapel
  const PORCH = { x: 6.6, z: -24.5, radius: 3.4 };
  const village = land.now.build(physics);
  village.keepouts.push(TOWER_YARD);
  if (map === 'emberfall') village.keepouts.push(PORCH);
  const terrain = new Terrain(scene, village.keepouts);
  let shade: Shade | null = null;
  terrain.onChange = (tile, heights, cells, size, x, z) => { physics.setGround(tile, heights, cells, size, x, z); shade?.ground(x, z, size / 2 + 1); };
  terrain.pushToPhysics();
  const world = new World(scene, village.keepouts, terrain);
  world.fillSky(new Heavens(renderer));
  const meadow = new Meadow(scene, terrain, standalone ? 11000 : 34000);
  const water = new Water(scene, terrain, world.sunDir);
  for (const t of world.trees) physics.addTree(t);
  const scenery = new Scenery(scene, terrain, world);
  shade = new Shade(physics, terrain, world);
  const beams = new Beams(scene, shade, terrain, standalone ? 26 : 44);
  const skyline = new Skyline(scene);
  const dress = () => { skyline.lay(!!land.now.city); scenery.lay(); meadow.lay(); water.lay(); shade!.lay(); };
  dress();

  const fx = new Fx(scene, standalone ? 4 : 6);
  const stage = new Stage(scene, camera, physics, fx, terrain, world);
  fx.groundY = (x, z) => stage.ground(x, z);
  const spells = new Spellbook(stage);
  const boons = new Boons(stage);
  stage.boons = boons;
  const horde = new Horde(stage);
  const guide = new AimGuide(scene, physics, fx.segs);
  const locomotion = new Locomotion(player, camera, physics, (x, z) => (tower.on || crypt.on ? stage.ground(x, z) : terrain.height(x, z)), () => fx.sfx.jump(),
    (x, y, z) => Math.max(terrain.frozen(x, z) * (y - terrain.height(x, z) < 0.4 ? 1 : 0), bending.ride.icy(x, y, z) ? 1 : 0));
  try {
    locomotion.snapTurn = localStorage.getItem('staffcraft.turn') === '1';
    const v = Number(localStorage.getItem('staffcraft.sound') ?? 2);
    if (v === 0 || v === 1) fx.sfx.volume = v;
  } catch { /* private browsing */ }
  const bending = new Bending(stage, locomotion);
  const titan = new Titan(stage, player, locomotion);
  const mount = new Mount(stage, locomotion);
  const hud = new Hud(camera);
  const boundary = new Boundary();
  player.add(boundary.group);
  const room = new Room(stage, player, atlas);
  const posts = new Outposts(stage, horde, atlas, player);
  const table = new Tabletop(stage, player, horde, posts, atlas);
  if (land.now.made) table.shop.sow();
  table.shelter = (at, real, least) => boundary.shelter(at, real, least);
  table.onAlone = (on) => { scenery.hidden = on; };
  const rift = new Rift(stage, room);
  rift.onAlone = (on) => {
    if (on) KEEP.value.set(0, 0, 0.01, 1); else KEEP.value.w = 0;
    world.bare = on; scenery.hidden = on; nature.hidden = on; world.keep = on ? () => false : null; terrain.crop(on);
  };
  Warden.gap = rift;
  posts.onNote = (title, sub) => ui.say(title, sub, '#ffd98a', 2.6);
  const tower = new Tower(stage, horde, atlas);
  const crypt: Crypt = new Crypt(stage, horde, mount, locomotion, atlas);
  crypt.onAlone = (on) => {
    if (on) KEEP.value.set(9999, 0, 0.01, 1); else KEEP.value.w = 0;
    world.bare = world.under = on; scenery.hidden = on; nature.hidden = on; world.keep = on ? () => false : null; terrain.crop(on);
    // everything that stands up there is out of sight, and stays where it is
    physics.shown = !on;
    locomotion.haven = on;
  };
  crypt.onNote = (title, sub, color, s = 3) => ui.say(title, sub, color, s);
  const wilds = new Wilds(stage, horde, locomotion);
  wilds.onNote = (title, sub, color) => ui.say(title, sub, color, 2.6);
  wilds.reset();
  horde.edge = (p) => (table.on && !table.small ? table.edge(p) : wilds.edge(p));
  table.onNote = (title, sub) => ui.say(title, sub, '#ffd98a', 3.5);
  /** The middle of what there is to see: the player, or the village on the table. */
  const here = () => (table.on && !table.small ? table.centre : stage.head);
  /** The real room is all round the player, who moves by walking about in it. (Not so for someone who has gone down into the village on the table.) */
  const inRoom = () => roomMode && !table.small;

  // --- Detail level
  let quality = standalone ? 3 : 4;
  const applyQuality = () => {
    const q = QUALITY[quality];
    world.sun.castShadow = q.shadow > 0;
    if (q.shadow > 0 && world.sun.shadow.mapSize.x !== q.shadow) {
      world.sun.shadow.mapSize.set(q.shadow, q.shadow);
      world.sun.shadow.map?.dispose();
      world.sun.shadow.map = null;
    }
    meadow.setDensity(q.grass);
    physics.maxTemp = q.rubble;
    physics.maxAwake = q.awake;
    physics.world.numSolverIterations = q.solver;
    skins.uFine.value = q.fine;
    renderer.shadowMap.needsUpdate = true;
  };
  applyQuality();

  /** The spot where the real room stands: no trees, and no meadow growing through the real floor. Returns its highest point. */
  const clearSite = () => {
    let top = -Infinity;
    for (let dx = -6; dx <= 6; dx += 1.5) for (let dz = -6; dz <= 6; dz += 1.5) top = Math.max(top, terrain.height(SPAWN.x + dx, SPAWN.z + dz));
    for (const t of world.blast(new THREE.Vector3(SPAWN.x, top, SPAWN.z), 11)) physics.removeTree(t);
    terrain.clearGrass(SPAWN.x, SPAWN.z, 9);
    return top;
  };

  const rebuild = () => {
    spells.reset(); arts.clear();
    bending.reset();
    const touched = table.fingers.clear();
    physics.restore();
    room.restore();
    village.restore();
    terrain.restore();
    nature.restore();
    world.restore();
    for (const t of world.trees) physics.addTree(t);
    wilds.reset();
    if (touched) folk.resettle();
    if (land.now.made) table.shop.mow();
    if (table.on) { if (!table.small) table.trim(); } else if (roomMode) { clearSite(); rift.trim(); }
    fx.clearMarks();
    porch();
    fx.sfx.restore();
    renderer.shadowMap.needsUpdate = true;
  };

  /** After a rebuild: if a house now stands where the player is, step them out onto open ground. */
  const clearOfHouses = (f: { x: number; z: number } = stage.feet) => {
    if (inRoom() || locomotion.flying || crypt.on) return;
    const down = new THREE.Vector3(0, -1, 0);
    const blocked = (x: number, z: number) => {
      const g = terrain.height(x, z);
      const hit = physics.raycast(new THREE.Vector3(x, g + 30, z), down, 29.6);
      return !!hit && !hit.piece?.owner;
    };
    if (!blocked(f.x, f.z)) return;
    for (let r = 1.5; r < 16; r += 1.5) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + r, x = f.x + Math.cos(a) * r, z = f.z + Math.sin(a) * r;
        if (blocked(x, z) || blocked(x + 0.4, z) || blocked(x - 0.4, z) || blocked(x, z + 0.4) || blocked(x, z - 0.4)) continue;
        locomotion.place(x, z, player.rotation.y);
        return;
      }
    }
    locomotion.place(land.now.stand[0], land.now.stand[1], player.rotation.y);
  };

  /** Leaves the map being played for another: everything on this one goes, and the other is laid out in its place. */
  const travel = (id: RealmId) => {
    if (land.now.id === id) return;
    if (table.on) table.end(true); // the next one goes in its place
    casting.end();
    spells.reset(); arts.clear(); bending.reset();
    game.works.stand(false);
    folk.stop(); traffic.stop(); crowd.stop();
    titan.stop(true); mount.reset();
    physics.raze();
    physics.fell();
    village.restore();
    terrain.restore();
    settle(id);
    const next = land.now.build(physics);
    next.keepouts.push(TOWER_YARD);
    if (id === 'emberfall') next.keepouts.push(PORCH);
    Object.assign(village, { update: next.update, restore: next.restore, keepouts: next.keepouts, lamps: next.lamps, hearths: next.hearths, beacons: next.beacons, signals: next.signals });
    village.buildings.splice(0, Infinity, ...next.buildings);
    terrain.lay(next.keepouts);
    terrain.pushToPhysics();
    physics.sink(land.now.isles);
    world.grow(next.keepouts);
    if (land.now.made) table.shop.sow();
    for (const t of world.trees) physics.addTree(t);
    dress();
    nature.restore();
    folk.settle(village.buildings);
    weather.lay(village.lamps); traffic.lay(village.signals, village.beacons); bustled = '';
    wilds.reset();
    fx.clearMarks();
    fx.sfx.restore();
    renderer.shadowMap.needsUpdate = true;
  };
  /** Where a kind of game is played: on the map that was picked, unless it needs Emberfall. */
  /** A village is being built on the table: that is the land, and nobody comes. */
  /** Building on the table: a village that is only for building, or a town that grows. */
  let crafting: '' | 'build' | 'stead' = '';
  const mapFor = (mode: Mode): RealmId => (crafting && mode === 'free' ? (crafting === 'stead' ? 'stead' : 'own') : mode === 'table' ? game.tableMap : roomMode || game.homeOnly(mode, realm(map)) ? 'emberfall' : map);
  /** Building a map takes a moment, and in a headset a picture that stops is unpleasant: the view goes dark first. */
  const veil = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), new THREE.MeshBasicMaterial({ color: '#05060a', side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
  veil.renderOrder = 1000; veil.visible = false; veil.frustumCulled = false;
  camera.add(veil);
  let journey: { go: () => void; t: number; gone: boolean } | null = null;
  /** `wait`: seconds before setting off, in which another choice can still be made. */
  const journeyTo = (go: () => void, wait = 0) => { if (!journey || journey.gone || journey.t < 0) journey = { go, t: -wait, gone: false }; };
  /** Home, to the tower, whatever was going on. */
  const goHome = () => {
    if (roomMode) return;
    journeyTo(() => {
      casting.end();
      setLoadout(battlePowers === 'elements' ? ELEMENTS : WIZARD, false);
      game.start('free');
      tower.enter(land.now.id, game.deeds);
      locomotion.haven = true;
      voices.tell('narrator', 'home', { after: 1.5, polite: 60 });
      const d = tower.door;
      locomotion.place(d.x, d.z, d.yaw);
    });
  };
  /** The way down is beside the chapel, where there is one. */
  const porch = () => crypt.stand(land.now.id === 'emberfall' && !roomMode ? { x: PORCH.x, z: PORCH.z, yaw: 1.3 } : null);
  porch();
  /** Back up into the daylight, next to the chapel. */
  const surface = () => { crypt.leave(); const o = crypt.outside; locomotion.place(o.x, o.z, o.yaw); };
  /** The two places that want to be found: the way back up from the village on the table, and the door under the chapel. */
  const wayUp = new Beacon(stage, 22), wayDown = new Beacon(stage, 34, 4.3);
  wayUp.onEnter = () => table.grow();
  wayDown.onEnter = () => crypt.onDown();
  /** Someone who has been down there knows the way: from then on only the sign is left, and only from close by. */
  let beenDown = false;
  try { beenDown = localStorage.getItem('staffcraft.crypt') === '1'; } catch { /* private browsing */ }
  const beacons = (dt: number) => {
    if (crypt.on && !beenDown) { beenDown = true; try { localStorage.setItem('staffcraft.crypt', '1'); } catch { /* private browsing */ } }
    const up = table.small && !table.shrink.moving;
    if (up !== wayUp.on) { if (up) wayUp.show(table.wayOut(new THREE.Euler().setFromQuaternion(stage.look, 'YXZ').y), 'Grow big again', 'Step into the light', '#8fe0ff'); else wayUp.hide(!table.on); }
    wayUp.update(dt, stage.head, stage.feet);
    const s = (renderer.xr.isPresenting || desktopActive || import.meta.env.DEV) && land.now.id === 'emberfall' && game.mode === 'free' && !roomMode && !table.on && !crypt.on && !tower.on && !cinema.titles && !titan.active ? crypt.outside : null;
    const far = s ? Math.hypot(s.x - stage.head.x, s.z - stage.head.z) : 0, down = !!s && !(beenDown && far > 26);
    if (down !== wayDown.on) { if (down) wayDown.show(crypt.mat, 'Under the Chapel', beenDown ? 'The dungeon' : 'The dungeon. Step into the light', '#ffb04a', 1.15); else wayDown.hide(!s); }
    wayDown.update(dt, stage.head, s && !ui.open && !journey && !mount.riding ? stage.feet : null, beenDown ? 0 : THREE.MathUtils.smoothstep(far, 5, 12));
  };
  crypt.onDown = () => journeyTo(() => { setLoadout(battlePowers === 'elements' ? ELEMENTS : WIZARD, false); game.start('crypt'); });
  crypt.onUp = () => journeyTo(() => { const o = crypt.outside; game.start('free'); locomotion.place(o.x, o.z, o.yaw!); ui.say('The chapel', 'It is brighter than you remember', '#ffd98a', 2.4); });
  crypt.onThrough = () => { game.through(); if (mount.tamed) voices.tell('narrator', 'won', { after: 2 }); };
  mount.onStir = (what) => { if (what === 'wake') ui.say('It knows you', renderer.xr.isPresenting ? 'Stroke its head. Hold your right arm straight up to climb on' : 'Press N to climb on its back', '#c8b8ff', 4.5); };
  mount.onOut = () => journeyTo(() => {
    if (!crypt.on) return;
    game.start('free');
    locomotion.place(0, -14, 0.5); locomotion.raise(terrain.height(0, -14) + 46);
    mount.seat(new THREE.Vector3(-0.45, -0.05, -0.9));
    ui.say(land.now.name, 'Look where you want to fly', '#c8b8ff', 2.6);
  });
  tower.onDress = () => { casting.end(); pushMenu(); ui.show('wardrobe'); };
  tower.onLeap = () => { locomotion.haven = false; ui.say(land.now.name, 'Point flame at the ground to fly', land.now.color, 2.6); };
  tower.onTravel = (to, x, z) => {
    map = to;
    try { localStorage.setItem('staffcraft.map', map); } catch { /* private browsing */ }
    journeyTo(() => {
      tower.leave(); locomotion.haven = false;
      game.start('free');
      // where they pointed, or the nearest dry and level ground to it
      const r = land.now, safe = (x: number, z: number) => terrain.open(x, z) && r.shore(x, z) > 1.2 && Math.hypot(x, z) < 98;
      let at: [number, number] | null = null;
      for (let d = 0; d < 60 && !at; d += 2) for (let k = 0, n = d ? 14 : 1; k < n && !at; k++) { const a = (k / n) * Math.PI * 2 + d, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; if (safe(px, pz)) at = [px, pz]; }
      at ??= [0, 9];
      locomotion.place(at[0], at[1], Math.atan2(at[0], at[1])); clearOfHouses({ x: at[0], z: at[1] });
      ui.say(r.name, r.arrive, r.color, 3.2);
      voices.tell('narrator', r.id, { after: 1.2 });
    });
  };
  const onJourney = (dt: number) => {
    const dark = table.shrink.dark;
    if (!journey) { veil.visible = dark > 0; veil.material.opacity = Math.min(1, dark); return; }
    journey.t += dt;
    const k = journey.gone ? 1 - (journey.t - 0.15) / 0.7 : journey.t / 0.25;
    veil.visible = k > 0 || dark > 0;
    veil.material.opacity = THREE.MathUtils.clamp(Math.max(k, dark), 0, 1);
    if (!journey.gone && k > 1.2) {
      const j = journey;
      j.gone = true; j.t = 0; j.go();
      // one journey can lead straight on to another: stay in the dark until that one is done too
      if (journey !== j) journey.t = 0.25;
    }
    else if (journey.gone && k <= 0) { journey = null; veil.visible = dark > 0; }
  };

  // --- Which powers are equipped. A loadout is either the wizard's spells or the four elements.
  let loadout: Loadout = WIZARD;
  let gi = 0; // which group (element)
  let ii = 0; // which power in it
  let battlePowers: 'spells' | 'elements' = 'spells';
  try { if (localStorage.getItem('staffcraft.powers') === 'elements') battlePowers = 'elements'; } catch { /* private browsing */ }
  const remembered = new Map<Group, number>();
  const power = () => loadout.groups[gi].items[ii];
  const powerColor = new THREE.Color();

  /** Equip a power. `how` says what to show: nothing, the power's card, or the element's card. */
  const equip = (g: number, i: number, how: 'quiet' | 'power' | 'group' = 'power', dir = 0) => {
    const groups = loadout.groups;
    g = ((g % groups.length) + groups.length) % groups.length;
    const changedGroup = g !== gi;
    gi = g;
    const group = groups[gi];
    ii = ((i % group.items.length) + group.items.length) % group.items.length;
    remembered.set(group, ii);
    spells.end();
    bending.end();
    const p = power();
    if (p.spell !== undefined) spells.select(p.spell); else bending.select(p.move!);
    powerColor.copy(recolor(new THREE.Color(p.color), p.spell !== undefined));
    xr.setSpellColor(powerColor);
    gear.choose(p.glyph, powerColor);
    if (changedGroup || how === 'group') ring.setItems(group.items, groups, gi, ii);
    ring.setGroup(gi);
    ring.setSelected(ii, how !== 'quiet', dir);
    if (how === 'power') hud.announce(p.name, p.hint, p.color, p.glyph, groups.length > 1 ? group.name : '');
    if (how === 'group') hud.announce(group.name, p.name, group.color, group.glyph);
  };
  const equipGroup = (g: number) => {
    const n = loadout.groups.length;
    const group = loadout.groups[((g % n) + n) % n];
    equip(g, remembered.get(group) ?? 0, 'group');
  };
  const setLoadout = (l: Loadout, show = true) => {
    if (l === loadout) return;
    loadout = l;
    wheel.setLoadout(l.groups);
    gi = -1;
    equip(0, remembered.get(l.groups[0]) ?? 0, show ? (l.groups.length > 1 ? 'group' : 'power') : 'quiet');
    if (!show) ring.setItems(l.groups[0].items, l.groups, 0, ii);
  };
  /** The face buttons: with spells, next and previous power; with elements, next element and next move. */
  const cycle = (step: number) => {
    if (loadout.groups.length > 1) { if (step > 0) equipGroup(gi + 1); else equip(gi, ii + 1, 'power', 1); }
    else equip(gi, ii + step, 'power', step);
  };

  /** A move of the elements called up by a rune: it is held for as long as it takes to fill, and then the old power comes back. */
  let conjured: { t: number; g: number; i: number } | null = null;
  const conjure = (id: string, hold: number, aim: Aim) => {
    const g = ELEMENTS.groups.findIndex((q) => q.items.some((a) => a.move?.id === id)), i = ELEMENTS.groups[g].items.findIndex((a) => a.move?.id === id);
    const was = conjured ?? { g: gi, i: ii };
    equip(g, i, 'quiet');
    conjured = { t: hold, g: was.g, i: was.i };
    mine(() => bending.begin(aim), false);
  };
  const endConjured = () => { if (!conjured) return; const c = conjured; conjured = null; mine(() => bending.end(), false); equip(c.g, c.i, 'quiet'); };
  let mended = -99;
  const invoke = (r: Rune, aim: Aim) => {
    if (r.id === 'heart') {
      if (elapsed - mended < 15) { ui.say('Not so soon', 'It mends you once in fifteen seconds', r.color, 1.6); return; }
      mended = elapsed; game.heal(40); fx.sfx.restore();
      for (let k = 0; k < 40; k++) { const a = k * 0.6, p = stage.feet.clone().add(facing.set(Math.cos(a) * 0.7, 0.1 + (k % 8) * 0.14, Math.sin(a) * 0.7)); fx.glow.emit(p, facing.set(0, 0.9 + Math.random(), 0), dustColor.set(r.color), 1.3, { size: 0.05, drag: 0.4 }); }
      return;
    }
    if (loadout === ELEMENTS && r.id !== 'eight') {
      const el = ELEMENTS.groups[conjured?.g ?? gi].glyph;
      const [id, hold] = ({ triangle: ['comet', 1.5], bolt: ['lance', 0.05], star: [el === 'earth' ? 'rockfall' : el === 'water' ? 'hail' : 'firestorm', 0.05], spiral: ['hurricane', 0.05], fang: ['fault', 0.05], peaks: [el === 'earth' ? 'espikes' : 'spikes', 0.05],
        circle: [{ fire: 'ring', water: 'bubble', earth: 'guard', air: 'windwall' }[el as 'fire'], 0.05] } as Record<string, [string, number]>)[r.id];
      conjure(id, hold, aim);
      return;
    }
    mine(() => spells.rune(r.id, aim), true);
  };

  const casting = {
    held: false,
    begin(aim: Aim) { if (table.on && (table.steering || table.grab(xr.pinchPoints()[1]))) return; const drawn = runes.release(aim); if (drawn) { if (!(table.on && !table.small)) invoke(drawn, aim); return; } if (conjured) return; this.held = true; if (power().move) mine(() => bending.begin(aim), false); else mine(() => spells.begin(aim), true); },
    /** Whatever was being gathered is let go of without going off: the hands have become a gesture. */
    drop() { this.held = false; spells.drop(); if (!conjured) mine(() => bending.end(), false); },
    end() { table.letGo(); this.held = false; mine(() => spells.end(), true); if (!conjured) mine(() => bending.end(), false); },
  };

  const ear = new THREE.Vector3(), earFwd = new THREE.Vector3(), earUp = new THREE.Vector3(), earTurn = new THREE.Quaternion();
  /** Is a touch on the controllers wanted? */
  let buzz = true;
  try { buzz = localStorage.getItem('staffcraft.buzz') !== '0'; } catch { /* private browsing */ }
  const pushMenu = () => {
    const here = realm(map).fights;
    ui.setState({
      room: roomMode, mixed: mixed || seeThrough, small: table.small, fighting: game.playing, best: game.best, difficulty: game.difficulty, powers: battlePowers,
      foes: BOSSES.map((b) => ({ ...b, ...here[b.id] })), foe: game.pick, rivals: RIVALS.map((r) => ({ ...r, ...here[r.id] })), rival: game.rivalPick,
      mission: game.story.index, open: game.saga.open, stars: game.saga.stars, trial: game.trials.index, medals: game.trials.medals, trialNotes: game.trials.notes,
      table: game.tableMap, guest: game.guest, hole: game.hole, works: { coins: game.works.coins, rows: game.works.rows }, wear: wardrobe.list, map, sky: weather.pick, tamed: mount.tamed,
      where: (mode, index) => (mode === 'table' ? game.tableMap : roomMode || game.homeOnly(mode, realm(map), index, index) ? 'emberfall' : map),
      music: music.volume, voice: Voices.recorded ? voices.volume : null, sound: fx.sfx.volume, snap: locomotion.snapTurn, buzz,
    });
  };
  throughIt = () => roomMode && !table.small;
  /** What to start once the room has been read again. */
  let roomNext: MenuChoice | null = null;

  // --- wildfire, water and wind
  const nature = new Nature(stage);
  stage.nature = nature;
  const weather = new Weather(stage, village.lamps, standalone);
  stage.favour = (what, at) => weather.favour(what, at);
  try { weather.pick = Math.max(0, SKIES.findIndex((s) => s.id === localStorage.getItem('staffcraft.sky'))); } catch { /* private browsing */ }
  weather.choose(true);
  terrain.onBurn = (c, r, strength) => crypt.on ? crypt.burn(c, r) : nature.ignite(c, r * 0.85, Math.min(1, strength + 0.15));
  nature.onWind = (w) => { const l = Math.hypot(w.x, w.z), k = l > 0.01 ? Math.min(0.3, l * 0.035) / l : 0; meadow.wind.set(w.x * k, w.z * k, Math.min(3, l * 0.5)); };

  /** Starts whatever was picked on the menu. */
  let unblank = () => {};
  const begin = (choice: MenuChoice) => {
    if (HOME_GAMES.includes(choice) !== roomMode) { cross(!roomMode, choice); return; }
    unblank();
    locomotion.haven = false;
    crafting = choice === 'build' || choice === 'stead' ? choice : '';
    if (!crafting) table.shop.close();
    if (choice !== 'stead') town.end();
    if (choice === 'build' || choice === 'stead') {
      const stead = choice === 'stead', go = () => {
        setLoadout(WIZARD, false);
        horde.den = null;
        game.start('free');
        if (stead) town.begin();
        if (!table.on) { room.clear(); table.begin(camera.position, camera.rotation.reorder('YXZ').y); }
        table.shop.open(stead ? town.rules : null);
        if (stead) ui.say('Hearthvale', town.books.lesson < 0 ? 'Your town has been busy' : 'The mayor is waiting for you', '#ffd98a', 4);
        else ui.say('Build your village', 'Pinch a house from the row and set it down where you like', '#ffc8e0', 5);
      };
      if (land.now.id !== mapFor('free')) journeyTo(go); else go();
      return;
    }
    if (choice === 'elements') {
      setLoadout(ELEMENTS, false);
      const go = () => { game.start('free'); ui.say('The Elements', 'Fire, water, earth and air', '#5fd0ff', 2.6); equipGroup(gi); };
      if (mapFor('free') !== land.now.id) journeyTo(go); else go();
    } else {
      // from the table back to the room itself
      if (roomMode && choice !== 'table' && table.on) { table.end(); enterRoom(choice); return; }
      setLoadout(choice === 'free' ? WIZARD : battlePowers === 'elements' ? ELEMENTS : WIZARD, false);
      if (mapFor(choice) !== land.now.id || choice === 'crypt' || crypt.on) journeyTo(() => game.start(choice)); else game.start(choice);
    }
  };
  table.shop.onNote = (title, sub) => ui.say(title, sub, '#ffc8e0', 3);
  table.shop.onRing = () => { if (crafting === 'stead') { town.toggle(); return; } if (!own.houses.length) { table.shop.onNote('Nobody lives here yet', 'Build a house first'); return; } game.tableMap = 'own'; game.guest = 0; begin('table'); };
  table.shop.onChange = () => {
    village.buildings.splice(0, Infinity, ...own.houses);
    folk.settle(village.buildings);
    town.survey();
    weather.lay(village.lamps);
    renderer.shadowMap.needsUpdate = true;
  };
  const wardrobe = new Wardrobe();
  const music = new Music(fx.sfx), voices = new Voices(scene, camera, fx.sfx);
  const ui = new UI(scene, camera, {
    start: (choice) => {
      ui.hide();
      // out of the tower and into it, with a moment of dark between
      if (tower.on) { journeyTo(() => { tower.leave(); begin(choice); }); return; }
      begin(choice);
    },
    tower: () => { ui.hide(); goHome(); },
    cross: (real) => cross(real),
    lesson: () => {
      ui.hide();
      const go = () => { if (tower.on) tower.leave(); if (crypt.on) surface(); if (game.playing && !table.on) game.start('free'); lesson.start(); };
      if (tower.on || crypt.on) journeyTo(go); else go();
    },
    grow: () => { ui.hide(); table.grow(); },
    map: (id) => {
      map = realm(id).id;
      try { localStorage.setItem('staffcraft.map', map); } catch { /* private browsing */ }
      // straight there, unless a fight is on: then it is for the next one
      if (game.playing) { pushMenu(); return; }
      ui.hide();
      journeyTo(() => { const { name, arrive, color } = realm(map); tower.leave(); locomotion.haven = false; game.start('free'); ui.say(name, arrive, color, 3.2); });
    },
    rebuild: () => { rebuild(); ui.hide(); },
    turn: (snap) => { locomotion.snapTurn = snap; try { localStorage.setItem('staffcraft.turn', snap ? '1' : '0'); } catch { /* private browsing */ } pushMenu(); },
    buzz: (on) => { buzz = on; try { localStorage.setItem('staffcraft.buzz', on ? '1' : '0'); } catch { /* private browsing */ } pushMenu(); },
    pick: (row, index) => { game.choose(row as Mode, index); pushMenu(); },
    dragon: () => callDragon(),
    hole: (n) => { game.hole = n; pushMenu(); },
    guest: (n) => { game.guest = n; pushMenu(); },
    table: (id) => { game.tableMap = realm(id).id; try { localStorage.setItem('staffcraft.table', game.tableMap); } catch { /* private browsing */ } pushMenu(); },
    build: (id) => { const ok = game.works.buy(id); if (ok) { wardrobe.check(game.done); pushMenu(); } return ok; },
    wear: (slot, id) => { const ok = wardrobe.wear(slot, id); if (ok) { fx.sfx.plates(); pushMenu(); } return ok; },
    seen: () => { if (wardrobe.news.size) { wardrobe.news.clear(); pushMenu(); } },
    sky: (index) => { weather.take(index); try { localStorage.setItem('staffcraft.sky', SKIES[index].id); } catch { /* private browsing */ } pushMenu(); },
    music: (level) => { music.setVolume(level); pushMenu(); },
    voice: (level) => { voices.setVolume(level); pushMenu(); },
    sound: (level) => { fx.sfx.setVolume(level); pushMenu(); },
    difficulty: (mode, level) => { game.setDifficulty(mode, level); pushMenu(); },
    powers: (which) => {
      battlePowers = which;
      try { localStorage.setItem('staffcraft.powers', battlePowers); } catch { /* private browsing */ }
      setLoadout(battlePowers === 'elements' ? ELEMENTS : WIZARD, false);
      pushMenu();
    },
    hold: (set, group, item) => { setLoadout(set === 'elements' ? ELEMENTS : WIZARD, false); ui.hide(); equip(group, item); },
    close: () => ui.hide(),
    feel: (what) => {
      const s = fx.sfx;
      ({ grade: () => s.gradeStamp(), over: () => s.menuOver(), press: () => s.menuPress(), page: () => s.menuPage(), open: () => s.menuOpen(), close: () => s.menuClose(), start: () => s.menuStart(), no: () => s.menuNo() })[what]();
      if (what === 'over') xr.haptic(0.15, 8); else if (what !== 'open' && what !== 'close') xr.haptic(what === 'start' ? 0.8 : 0.45, what === 'start' ? 90 : 25);
    },
  });
  horde.onFirestorm = (at) => bending.firestorm(at);
  const folk = new Villagers(stage, village.buildings, atlas);
  folk.thicket = world.thicket;
  table.folk = folk; table.sky.bending = bending;
  const town = new Township(stage, table, folk, player, horde, atlas);
  spells.onTend = (at) => town.tend(at);
  nature.onMagic = (kind, at, r) => town.magic(kind, at, r);
  stage.onBlast = (c, r) => town.magic('earth', c, r);
  spells.mendable = (x, z) => !table.on || table.small || table.inside(x, z, 0);
  spells.onMend = () => { village.restore(); folk.mended(); renderer.shadowMap.needsUpdate = true; };
  town.onNote = (title, sub, color = '#ffc8e0') => { if (!ui.open) ui.say(title, sub, color, 4.5); };
  town.onGrown = town.onShade = () => { renderer.shadowMap.needsUpdate = true; };
  let lived = '';
  /** On a quiet day the people of the town go about their business. */
  const day = () => {
    const now = game.mode !== 'free' || (roomMode && !table.on) ? '' : `${land.now.id} ${table.on}`;
    if (now === lived && (!now || folk.active)) return;
    if (lived && folk.quiet) folk.stop();
    lived = now;
    if (now) { if (table.on && land.now.id !== 'stead') folk.live(TABLE, TABLE.r - 4); else folk.live(); if (town.on) town.survey(); }
  };
  const wildlife = new Wildlife(stage, atlas);
  wildlife.shut = (x, z) => own.town !== null && (land.now.id === 'own' || land.now.id === 'stead') && own.plan.some((i) => over(i, x, z, 0.5));
  wildlife.onNote = (title, sub) => { if (!ui.open && !game.fighting) ui.say(title, sub, '#e8d8a8', 3); };
  const traffic = new Traffic(stage, standalone ? 18 : 26), crowd = new Crowd(stage, standalone ? 72 : 120);
  traffic.lay(village.signals, village.beacons);
  stage.onNear = (at, r, loud) => { wildlife.bang(at, r, loud); traffic.bang(at, r, loud); crowd.bang(at, r, loud); };
  let bustled = '';
  /** The city's traffic and everybody on its pavements, whatever else is going on there. */
  const bustle = () => {
    const now = !land.now.city || (inRoom() && !table.on) || crypt.on || tower.on ? '' : table.on && !table.small ? 'table' : 'street';
    if (now !== bustled) { bustled = now; if (now) traffic.start(now === 'table'); else traffic.stop(); if (now === 'street') crowd.start(); else crowd.stop(); }
  };
  let roamed = '';
  /** The animals of the land, wherever there is land to be seen. */
  const roam = () => {
    const now = inRoom() && !table.on || crypt.on || tower.on || (table.on && game.mode !== 'free') ? '' : `${land.now.id} ${table.on}`;
    if (now === roamed) return;
    roamed = now;
    if (!now) wildlife.stop(); else wildlife.start(village.keepouts, table.on ? { x: TABLE.x, z: TABLE.z, r: TABLE.r, inside: (x, z, pad) => table.inside(x, z, pad) } : null, table.on && !table.small ? null : stage.feet);
  };
  table.fingers.onRoof = (id) => folk.unroofed(id);
  table.fingers.onMoved = (id) => folk.resettle(id);
  const game = new Game(stage, horde, {
    banner: (title, sub, color, seconds) => ui.say(title, sub, color, seconds),
    ready: () => !table.on || table.placed || table.patience > 30 || !renderer.xr.isPresenting,
    land: (mode) => { if (mode !== 'crypt') crypt.leave(); const to = mapFor(mode); if (to === land.now.id) return false; travel(to); return true; },
    rebuild: (keep) => { rebuild(); if (keep) clearOfHouses(); },
    place: (x, z, yaw) => { titan.stop(true); mount.reset(); if (!roomMode) locomotion.place(x, z, yaw); },
    finished: (report) => { casting.end(); for (const u of wardrobe.check(game.done)) report?.earned.push({ text: `${u.what}: ${u.name}`, color: u.color }); pushMenu();
      // come through the dark, you stay where you are; beaten, you wake up outside
      if (crypt.on && report?.won) { ui.say(`${report.score.toLocaleString('en-US')} points`, report.record ? 'Your best yet' : `In ${report.stats[0][1]}`, '#ffd98a', 3); return; }
      if (crypt.on) { journeyTo(() => { surface(); ui.results(report!); }); return; }
      if (report) ui.results(report); else ui.show(); },
    tell: (who, key, o) => voices.tell(who, key, o),
    read: (i, what, after) => voices.mission(i, what, after),
    sting: (what) => { if (music.volume) music.sting(what); else fx.sfx.fanfare(what === 'won'); },
    sky: (kind) => { if (kind) weather.set(kind, true); else weather.choose(true); },
    crypt: () => { titan.stop(true); mount.reset(); crypt.enter(); const p = crypt.start; locomotion.place(p.x, p.z, p.yaw); },
    dragon: () => { mount.reset(); mount.call(); },
    table: () => { if (!table.on) { room.clear(); horde.den = null; table.begin(camera.position, camera.rotation.reorder('YXZ').y); } },
    entrance: (e, brief) => cinema.entrance(e, brief),
    fell: (kind) => { if (kind === 'dragon' && mount.tame()) stage.after(3.5, () => ui.say('The dragon is yours', 'Hold your right arm straight up to call it', '#c8b8ff', 5)); if (kind === 'dragon') voices.tell('narrator', 'tamed', { after: 5 }); },
    build: () => { casting.end(); pushMenu(); ui.show('town'); },
    sent: () => { table.grow(true); ui.say('Out of the village', 'They knocked you back to your own size', '#ff9a7a', 3.5); },
    guard: () => Math.max(bending.guard, arts.guard, titan.active ? 0.65 : 0),
  }, folk, village.buildings, posts);
  try { game.tableMap = realm(localStorage.getItem('staffcraft.table')).id; } catch { /* the village, then */ }
  ui.album = stage.tally.album;
  scene.add(stage.tally.words);
  const cinema = new Cinema(scene, stage, music, mount, renderer);
  cinema.onNamed = (e) => { voices.prepare(e.kind); voices.tell(e.kind, 'meet', { after: 1.2, from: () => e.pos }); };
  cinema.onTitle = () => { if (Voices.recorded) voices.tell('narrator', 'title'); };
  locomotion.onHopOff = () => { bending.ride.drop(); mount.dismiss(); };
  mount.onMounted = () => { bending.ride.drop(); ui.say('Look where you want to fly', renderer.xr.isPresenting ? 'Close your right fist: it breathes lightning. Pinch left to hang still. Right arm up to get off' : 'F breathes lightning. S to hang still. Space to get off', '#c8b8ff', 5); };
  const callDragon = () => {
    if (inRoom()) return;
    if (game.mode === 'trial' && !game.trials.trial.dragon) { ui.say('Not in this one', 'This trial is yours alone', '#c8b8ff', 2); return; }
    if (!mount.tamed) ui.say('It does not know you yet', 'Beat the Storm Dragon, in Boss Fight or at the end of the Story', '#c8b8ff', 3.5);
    else { ui.hide(); bending.ride.drop(); mount.call(); }
  };
  locomotion.onSpent = () => { ui.say('Out of lift', 'Touch down to catch your breath', '#8fdcff', 2.2); fx.sfx.whoosh(); stage.onHaptic(0.5, 150); };
  nature.onNote = (title, sub, color) => ui.say(title, sub, color, 3.5);
  const toggleMenu = () => {
    if (ui.open) ui.hide();
    else { casting.end(); pushMenu(); ui.show(); }
  };

  // --- VR input
  boons.onPick = (b) => { game.picked(b); };
  const xr = new XRInput(renderer, player, scene, camera, atlas, {
    castBegin: (aim) => { if (cinema.skip()) return; if (ui.open) { ui.click(); } else if (!boons.click() && !tower.click() && !town.click() && !settling()) casting.begin(aim); },
    castEnd: () => casting.end(),
    palmPush: (aim) => { if (!ui.open && loadout === WIZARD && !bending.canShove(aim.dir)) spells.palmPush(aim); },
    cycleSpell: (step) => { cycle(step); xr.haptic(0.3, 30); },
    menu: () => { if (!cinema.skip()) toggleMenu(); },
    teleport: (target) => { tips.done[0] = true; if (mount.riding) return; bending.ride.drop(); locomotion.dashTo(target); },
    groundY: (x, z) => (tower.on || crypt.on ? stage.ground(x, z) : terrain.height(x, z)),
  });
  stage.onHaptic = (s, ms) => xr.haptic(s, ms);
  xr.feels = () => buzz;

  const ring = new Ring({
    select: (i) => { if (i !== ii) { equip(gi, i); xr.haptic(0.5, 40); xr.haptic(0.5, 40, 'left'); } },
    group: (g) => { if (g !== gi) { equipGroup(g); xr.haptic(0.6, 50); } },
    menu: () => { toggleMenu(); xr.haptic(0.8, 80); },
    tick: () => fx.sfx.tick(),
  });
  scene.add(ring.group);
  // spells drawn in the air
  const runes = new Runes(player, fx);
  let drawnBefore = 0;
  const lesson = new Lesson(player, runes, fx);
  lesson.hands = () => !renderer.xr.isPresenting || xr.rightIsHand;
  lesson.onSay = (title, sub, color) => ui.say(title, sub, color, 4);
  /** At a table everything drawn is only for practice: the village on it is far too small for it. */
  const giant = () => table.on && !table.small;
  runes.onBuzz = (k, ms) => xr.haptic(k, ms);
  runes.onLoad = (r) => { xr.drew(); if (!lesson.on) ui.say(r.name, drawnBefore++ < 3 ? (xr.rightIsHand ? 'Pinch to let it go where you point' : 'Pull the trigger to let it go where you point') : '', r.color, 1.8); };
  runes.onNow = (r) => { xr.drew(); if (giant()) return; if (r.id !== 'heart') ui.say(r.name, '', r.color, 1.4); stage.after(0.25, () => { const a = (renderer.xr.isPresenting ? xr.aim() : desktopAim()) ?? { origin: stage.head.clone(), dir: camera.getWorldDirection(new THREE.Vector3()) }; invoke(r, a); }); };
  runes.onRead = (r) => { tips.done[3] = true; lesson.drew(r); };
  runes.onMiss = () => { xr.drew(); lesson.missed(); };
  // gloves and gauntlets, on both hands
  const gear = new Gear(scene, atlas);
  const robes = new Robes(scene, atlas, gear.hands, gear.double);
  gear.finish = (kind) => ({ kind, finish: wardrobe.metal.finish ?? FINISH[kind] });
  /** Whatever has been put on, everywhere it shows. */
  const wearing = (slot?: Slot) => {
    if (!slot || slot === 'outfit') robes.dress(wardrobe.garb);
    if (!slot || slot === 'finish') gear.refit();
    if (!slot || slot === 'fire' || slot === 'magic') {
      setDye('fire', wardrobe.hue('fire')); setDye('magic', wardrobe.hue('magic'));
      spells.tone(); bending.tone();
      const p = power();
      powerColor.copy(recolor(new THREE.Color(p.color), p.spell !== undefined));
      xr.setSpellColor(powerColor); gear.choose(p.glyph, powerColor);
    }
  };
  wardrobe.onChange = wearing;
  wearing();
  gear.onChange = (at, color) => { for (const p of at) fx.sparks(p, color, 10); fx.sfx.plates(); xr.haptic(0.35, 60); xr.haptic(0.35, 60, 'left'); };
  ring.setItems(loadout.groups[0].items, loadout.groups, 0, 0);

  // --- The power wheel: make a fist with the left hand (or hold the left grip), move to a power, let go
  const wheel = new Wheel({
    select: (g, i) => { if (g !== gi || i !== ii) equip(g, i); xr.haptic(0.6, 50, 'left'); },
    group: (g) => { if (g !== gi) equipGroup(g); xr.haptic(0.6, 50, 'left'); },
    menu: () => { toggleMenu(); xr.haptic(0.8, 80, 'left'); },
    tick: () => { fx.sfx.tick(); xr.haptic(0.25, 12, 'left'); },
  });
  player.add(wheel.group);
  wheel.setLoadout(loadout.groups);
  /** On a flat screen: hold C and move the mouse. */
  const deskWheel = { x: 0, y: 0 };
  const openWheel = (worldAt: THREE.Vector3) => {
    casting.end();
    hud.dismiss();
    wheel.open(player.worldToLocal(worldAt.clone()), camera.getWorldPosition(new THREE.Vector3()), gi, ii);
  };
  const ringCentre = new THREE.Vector3();

  // --- Into the headset. There are two kinds of session: one that covers the real room, and one that draws into it.
  // The second can show the valley just as well as the room, so whoever is in it goes from one to the other in a blink.
  // From the first, the headset has to be asked for the second.
  const xrSystem = navigator.xr;
  const vrButton = document.getElementById('VRButton') as HTMLButtonElement, arButton = document.getElementById('ARButton') as HTMLButtonElement;
  const edge = document.getElementById('no-edge') as HTMLInputElement;
  try { edge.checked = localStorage.getItem('staffcraft.noedge') === '1'; } catch { /* private browsing */ }
  edge.addEventListener('change', () => { try { localStorage.setItem('staffcraft.noedge', edge.checked ? '1' : '0'); } catch { /* private browsing */ } });
  /** Which button of the page is the gold one. */
  const offer = (room: boolean) => document.body.classList.toggle('room', room);
  offer(ROOM_FIRST);
  /** This session can show the real room. */
  let seeThrough = false;
  /** Can this headset do mixed reality at all? */
  let mixed = false;
  /** Waiting for one session to end, so that the other can begin; and what is to be played there. */
  let leap: { next: MenuChoice | null } | null = null;
  const enter = async (real: boolean) => {
    fx.sfx.unlock();
    if (!xrSystem || renderer.xr.isPresenting) return false;
    try {
      const session = await (real
        ? xrSystem.requestSession('immersive-ar', { requiredFeatures: ['local-floor'], optionalFeatures: ['plane-detection', 'mesh-detection', 'hand-tracking', 'bounded-floor', ...(edge.checked ? ['unbounded'] : [])] })
        : xrSystem.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] }));
      // asking for a space without edges is what tells a Quest not to draw one
      if (real && edge.checked) session.requestReferenceSpace('unbounded').catch(() => {});
      roomMode = seeThrough = real;
      await renderer.xr.setSession(session);
      return true;
    } catch (err) {
      roomMode = seeThrough = false;
      statusEl.textContent = `${real ? 'Mixed reality' : 'VR'} could not start: ${(err as Error)?.message ?? err}`;
      return false;
    }
  };
  vrButton.addEventListener('click', () => void enter(false));
  arButton.addEventListener('click', () => void enter(true));
  const can = (mode: 'immersive-vr' | 'immersive-ar') => xrSystem?.isSessionSupported(mode).catch(() => false) ?? Promise.resolve(false);
  void can('immersive-vr').then((ok) => { document.body.classList.toggle('flat', !ok); vrButton.disabled = !ok; vrButton.textContent = ok ? 'Enter VR' : 'VR not available'; });
  void can('immersive-ar').then((ok) => { mixed = ok; document.body.classList.toggle('mixed', ok); pushMenu(); });

  /** From the valley into the real room (or back), and straight on to a game there. */
  const cross = (real: boolean, next: MenuChoice | null = null) => {
    if (real === roomMode) return;
    casting.end(); ui.hide();
    if (!real) {
      journeyTo(() => { leaveRoom(); if (next) begin(next); else ui.say('Emberfall', 'The whole valley, all round you. The menu takes you back to your room', '#ffd98a', 4.5); });
      return;
    }
    if (seeThrough || import.meta.env.DEV && !renderer.xr.isPresenting) { journeyTo(() => { tower.leave(); crypt.leave(); locomotion.haven = false; roomMode = true; enterRoom(next); }); return; }
    const session = renderer.xr.getSession();
    if (!mixed || !session) { ui.say('Not on this screen', 'Your real room needs a headset that can show it', '#ffb0a0', 3.5); return; }
    leap = { next };
    ui.say('Your real room', 'One moment', '#bfe8ff', 2);
    session.end().catch(() => { leap = null; });
  };
  /** The old session is gone. The press that chose this still counts for a few seconds, so the headset lets us straight in again; if it doesn't, one button is left to press. */
  const arrive = async () => {
    for (const wait of [0, 250, 700]) {
      await new Promise((done) => setTimeout(done, wait));
      if (await enter(true)) return;
    }
    offer(true);
    statusEl.textContent = 'Almost there. Press the gold button to step into your real room.';
  };

  /** Mixed reality: stand the player's real floor on a level spot outside the village gate, clear of trees. */
  /** The rift in the wall is there for as long as the battle that comes out of it. */
  const riftUpdate = (dt: number) => {
    const wanted = roomMode && !table.on && room.built && game.torn && game.playing;
    if (wanted && !rift.on) { if (rift.begin(facing.set(0, 0, -1).applyQuaternion(stage.look))) room.door = () => rift.way(); }
    else if (!wanted && rift.on && (rift.want = 0, rift.open < 0.04 || !roomMode || table.on || !room.built)) { room.door = null; rift.end(); }
    if (wanted) rift.want = game.gape;
    puffFloor.value = roomMode && !table.on && room.built ? room.floor : -1e4;
    rift.update(dt, stage.head);
  };
  /** Until the headset has said what the room is like there is nothing but the room itself: the valley only belongs behind a broken wall. */
  let blank = false;
  const put: THREE.Object3D[] = [];
  const setBlank = (on: boolean) => {
    if (on === blank) return;
    blank = on;
    if (on) KEEP.value.set(9999, 0, 0.01, 1); else KEEP.value.w = 0;
    world.bare = on; scenery.hidden = on; nature.hidden = on; world.keep = on ? () => false : null; terrain.crop(on);
    physics.shown = !on;
    if (on) for (const o of scene.children) if ((o as THREE.InstancedMesh).isInstancedMesh && o.visible) { o.visible = false; put.push(o); }
    if (!on) for (const o of put.splice(0)) o.visible = true;
  };
  const enterRoom = (next: MenuChoice | null = null) => {
    crafting = '';
    game.start('free');
    porch();
    const top = clearSite();
    locomotion.place(SPAWN.x, SPAWN.z, 0);
    player.position.y = top + 0.4; // high enough that no grass pokes through the floor
    player.updateMatrixWorld(true);
    locomotion.enabled = false;
    xr.canTeleport = false;
    mount.reset();
    room.begin();
    horde.den = room;
    pushMenu();
    boundary.group.visible = false;
    setBlank(seeThrough);
    roomNext = next;
    if (next !== 'table' && next !== 'build' && next !== 'stead') { ui.say('Looking at your room', 'One moment', '#bfe8ff', 2.5); return; }
    // what is played on a table needs no walls, only to know which way you are looking
    stage.after(0.7, () => { if (roomMode && roomNext === next) { roomNext = null; begin(next); } });
  };
  unblank = () => setBlank(false);
  const leaveRoom = () => {
    setBlank(false);
    table.end();
    town.end();
    game.start('free');
    horde.den = null;
    rebuild();
    room.clear();
    roomMode = false;
    roomNext = null;
    porch();
    locomotion.enabled = true;
    xr.canTeleport = true;
    boundary.group.visible = true;
    locomotion.place(SPAWN.x, SPAWN.z, 0);
    pushMenu();
  };

  let showMenuIn = -1;
  /** The headset is on: the title, once, and then the menu. */
  let titled = false;
  // --- down into the village on the table, and back out of it
  table.onSmall = (on) => {
    casting.end();
    game.walking = on;
    locomotion.enabled = xr.canTeleport = on;
    boundary.group.visible = on;
    renderer.shadowMap.needsUpdate = true;
    if (!on) { titan.stop(true); mount.reset(); bending.ride.drop(); return; }
    ui.say('Down among them', renderer.xr.isPresenting ? 'Step into the pillar of light to grow big again. Or hold both arms up to the sky' : 'Step into the pillar of light to grow big again, or press B', '#8fe0ff', 7);
  };
  table.settleAt = (x, z, yaw) => locomotion.place(x, z, yaw);
  const opening = () => {
    const menu = () => { pushMenu(); ui.show(); };
    if (titled) { menu(); return; }
    titled = true;
    cinema.title(land.now.id === 'emberfall' ? 'The valley of Emberfall' : land.now.name, menu);
  };
  const TIPS: [string, string, string][] = [
    ['To move', 'Pinch and hold your LEFT finger and thumb, aim the arc, let go', 'Left stick walks. Or hold the left trigger, aim the arc, let go'],
    ['To fly', 'Close BOTH fists and point your knuckles at the ground', 'Squeeze BOTH grips and point them at the ground'],
    ['To change power', 'Close your LEFT fist, move it to a power, open your hand. Punch forward for fire', 'Hold X, move to a power, let go'],
    ['To draw a spell', 'Point your RIGHT finger, fold the others, and draw a circle in the air. The menu\'s Guide teaches all nine', 'Hold B and draw a circle in the air. The menu\'s Guide teaches all nine'],
    ['To gather a starbeam', 'Hold your open hands around a ball of air in front of you, then push', 'Bring the controllers together in front of you, hold both triggers, then push'],
    ['To draw a bow', 'Left arm straight out. Pinch beside that hand with your right, draw back, let go', 'Left arm straight out. Right trigger beside that hand, draw back, let go'],
    ['To raise a ward', 'Cross your forearms in front of you. Throw them open to burst it', 'Cross your forearms in front of you. Throw them open to burst it'],
  ];
  const tips = { t: 3, next: 0, done: TIPS.map(() => false), shown: TIPS.map(() => 0) };
  let roomNote = 0;
  /**
   * Seconds until the headset is taken at its word. When a session starts (or comes
   * back from the system menu, or is recentred) head and hands leap to where they
   * really are, which looks just like a stomp or a shove and knocked the walls over.
   */
  let arriving = 0;
  /** Fists or grips that were already closed on arrival mean nothing until they have been opened. */
  let gripping = false;
  /** Seconds since the menu was open: hands that drop after pressing a button are not a stomp. */
  let sinceMenu = 9;
  const settling = () => arriving > 0 || cinema.titles;
  const arrival = (s: number) => { arriving = Math.max(arriving, s); casting.end(); };
  renderer.xr.addEventListener('sessionstart', () => {
    arrival(1.5);
    renderer.xr.getSession()?.addEventListener('visibilitychange', () => { if (renderer.xr.getSession()?.visibilityState === 'visible') arrival(0.8); });
    renderer.xr.getReferenceSpace()?.addEventListener('reset', () => arrival(0.8));
    overlay.classList.add('hidden');
    crosshair.style.display = 'none';
    spellHud.style.display = 'none';
    camera.rotation.set(0, 0, 0);
    camera.position.set(0, 0, 0);
    document.exitPointerLock?.();
    const session = renderer.xr.getSession();
    if (roomMode) { enterRoom(leap?.next ?? null); leap = null; if (session) boundary.start(session, false); }
    else {
      showMenuIn = 0.6; // once the headset pose has arrived, greet the player with the title menu
      if (session) boundary.start(session);
    }
  });
  renderer.xr.addEventListener('sessionend', () => {
    casting.end();
    ui.hide();
    boundary.stop();
    if (roomMode) leaveRoom();
    overlay.classList.remove('hidden');
    camera.position.set(0, 1.6, 0);
    seeThrough = false;
    if (leap) void arrive();
  });

  // --- Desktop / flat-browser controls, handy for trying it without a headset
  const keys = new Set<string>();
  let yaw = 0;
  let pitch = 0;
  let desktopActive = false;
  let jumpQueued = false;
  renderer.domElement.addEventListener('click', () => {
    if (renderer.xr.isPresenting) return;
    fx.sfx.unlock();
    renderer.domElement.requestPointerLock?.();
  });
  document.addEventListener('pointerlockchange', () => {
    desktopActive = document.pointerLockElement === renderer.domElement;
    overlay.classList.toggle('hidden', desktopActive);
    crosshair.style.display = desktopActive ? 'block' : 'none';
    spellHud.style.display = desktopActive ? 'block' : 'none';
    if (!desktopActive) casting.end();
  });
  document.addEventListener('mousemove', (e) => {
    if (!desktopActive) return;
    if (wheel.isOpen) { deskWheel.x += e.movementX * 0.0006; deskWheel.y -= e.movementY * 0.0006; return; }
    yaw -= e.movementX * 0.0025;
    pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0025, -1.4, 1.4);
  });
  /** Desktop aim: from a point at the lower right (like a hand) toward whatever the crosshair is on. */
  const desktopAim = (): Aim => {
    const eye = camera.getWorldPosition(new THREE.Vector3());
    const look = camera.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
    const up = new THREE.Vector3().crossVectors(right, look);
    const origin = eye.clone().addScaledVector(look, 0.45).addScaledVector(right, 0.22).addScaledVector(up, -0.16);
    if (ui.open) return { origin: eye, dir: look, right };
    const hit = physics.raycast(eye, look, 200);
    const target = hit && hit.distance > 1.5 ? hit.point : eye.clone().addScaledVector(look, 300);
    return { origin, dir: target.sub(origin).normalize(), right };
  };
  document.addEventListener('mousedown', (e) => {
    if (!desktopActive || e.button !== 0) return;
    if (cinema.skip()) return;
    if (ui.open) { ui.click(); } else if (!boons.click() && !tower.click() && !town.click()) casting.begin(desktopAim());
  });
  document.addEventListener('mouseup', (e) => { if (desktopActive && e.button === 0) casting.end(); });
  document.addEventListener('wheel', (e) => { if (desktopActive) equip(gi, ii + Math.sign(e.deltaY), 'power', Math.sign(e.deltaY)); });
  document.addEventListener('keydown', (e) => {
    keys.add(e.code);
    const digit = /^Digit([0-9])$/.exec(e.code);
    if (digit) equip(gi, (Number(digit[1]) + 9) % 10);
    if (e.code === 'KeyG') { if (signs.pose === 'orb') { deskSplit = true; keys.delete('KeyT'); } else equipGroup(gi + 1); } // next element
    if (e.code === 'KeyT' && !e.repeat) deskSplit = false;
    if (e.code === 'KeyR') rebuild();
    if (e.code === 'KeyN' && !e.repeat && desktopActive && !ui.open) callDragon();
    if (e.code === 'KeyC' && !e.repeat && desktopActive && !ui.open && !wheel.isOpen) {
      deskWheel.x = deskWheel.y = 0;
      openWheel(camera.getWorldPosition(new THREE.Vector3()).add(camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(0.55)));
    }
    if (!e.repeat && desktopActive && (e.code === 'KeyZ' || e.code === 'KeyX' || e.code === 'KeyV' || (e.code === 'KeyB' && (titan.ready || table.small)))) {
      const f = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      bodyMove(e.code === 'KeyZ' ? 'raise' : e.code === 'KeyX' ? 'shove' : e.code === 'KeyB' ? 'giant' : 'stomp', f);
    }
    if (e.code === 'KeyM' || e.code === 'Tab') { toggleMenu(); e.preventDefault(); }
    if (e.code === 'Space') { jumpQueued = true; e.preventDefault(); }
  });
  document.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'KeyC' && wheel.isOpen && !renderer.xr.isPresenting) wheel.close(true);
  });
  const desktopInput = (): MoveInput => {
    const input: MoveInput = {
      x: (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0),
      y: (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0),
      turn: 0,
      sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
      jump: jumpQueued,
    };
    jumpQueued = false;
    return input;
  };

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  equip(0, 0, 'quiet');
  pushMenu();
  // start outside the gate, looking up the road at the village and the mountains behind it
  locomotion.place(...land.now.spawn);
  if (land.now.made) clearOfHouses({ x: land.now.spawn[0], z: land.now.spawn[1] }); // there may be a house on that spot

  // --- moves made with the whole body
  const body = new BodyMoves();
  const bodyMove = (m: BodyMove, forward: THREE.Vector3) => {
    if (ui.open || boons.open || wheel.isOpen) return;
    casting.end();
    if (m === 'raise') bending.raiseWall(forward);
    else if (m === 'call') callDragon();
    else if (m === 'giant' && table.small) table.grow();
    else if (m === 'giant') { bending.ride.drop(); mount.dismiss(); titan.start(power().move && loadout === ELEMENTS ? power().move!.element : 'earth'); }
    else if (m === 'shove') bending.shove(forward);
    else if (m === 'stomp' && !locomotion.slam()) bending.stomp();
  };
  body.onMove = bodyMove;

  // --- shapes made with both hands
  const signs = new Gestures(), arts = new Arts(stage, signs, spells, () => camera.getWorldDirection(gaze));
  const gaze = new THREE.Vector3(), taught: Record<string, number> = {};
  arts.onBuzz = (k, ms, side) => xr.haptic(k, ms, side);
  /** Said the first few times only: what to do next with what is in your hands. */
  arts.onDone = (what, name) => {
    const n = taught[what] = (taught[what] ?? 0) + 1, vr = renderer.xr.isPresenting;
    if (what === 'orb') { tips.done[4] = true; if (n <= 3) ui.say(name, !vr ? 'Let go of T to push it, or press G to pull it apart' : signs.bare ? 'Push it away from you, or pull your hands apart' : 'Push it away, or let go of the triggers. Or pull your hands apart', '#9fd0ff', 2.6); }
    else if (what === 'bow') { tips.done[5] = true; if (n <= 3) ui.say(name, !vr ? 'Let go of Y to shoot' : signs.bare ? 'Draw back, then open your fingers' : 'Draw back, then let go of the trigger', '#ffe0a0', 2.2); }
    else if (what === 'ward') { tips.done[6] = true; if (n <= 3) ui.say(name, 'Throw your arms open to burst it', '#9fd0ff', 2.4); }
    else if (what === 'clap') { if (n <= 2) ui.say(name, '', '#cfe4ff', 1.4); }
    else if (what === 'spent' && n <= 4) ui.say('Worn through', 'The ward comes back in a few seconds', '#c9d2ea', 1.6);
  };
  /** When both hands are free to make a sign: not with a menu up, not as a giant, not over the table. */
  const mayGesture = () => !ui.open && !boons.open && !cinema.titles && !tower.on && !titan.active && !(table.on && !table.small) && !lesson.on && !journey && !settling() && !runes.drawing && !runes.loaded;
  const struck = stage.onHurt;
  stage.onHurt = (amount, from) => { arts.touched(from); struck(amount, from); };
  xr.claims = (right) => signs.claims(right, mayGesture() && (!casting.held || !xr.rightIsHand) && !xr.dualCast);
  let wasGliding = false, glides = 0;
  locomotion.onSlam = (drop) => bending.stomp(drop);
  const facing = new THREE.Vector3();
  titan.onStart = (name, color) => ui.say(name, 'Swing your fists. Walk through walls', color, 2.6);
  let giantTold = 0, giantWas = false;

  // --- One frame of the game. `realDt` is seconds since the last frame.
  let elapsed = 0;
  let frameNo = 0;
  let physAcc = 0;
  let skipPhysics = false;
  /** Buildings on their way down: where, how many pieces so far, and how long since the last. */
  const falls: { at: THREE.Vector3; n: number; left: number; tick: number }[] = [];
  let rumbleCd = 0;
  let slowTime = 0;
  let qualityHold = 4;
  let hudShown = '';
  const idle: MoveInput = { x: 0, y: 0, turn: 0, sprint: false, jump: false };
  const dustColor = new THREE.Color('#d8c8a8');
  const rubbleColor = new THREE.Color();

  let testPen: (() => THREE.Vector3 | null) | null = null; // where a finger draws
  let testTips: (() => (THREE.Vector3 | null)[]) | null = null; // fingertips at the tower's table
  let testWorn: (() => (Worn | null)[]) | null = null; // hands with gloves on, for looking at
  let testHands: (() => (THREE.Vector3 | null)[]) | null = null; // and move them
  let testFlat: (() => (THREE.Vector3 | null)[]) | null = null;
  let testTable: (() => [(THREE.Vector3 | null)[], (THREE.Vector3 | null)[], boolean, boolean]) | null = null; // and reach into the tabletop
  let testGrips: (() => Aim | null) | null = null; // lets a test hold the grips
  let testPalms: ((dt: number) => (Palm | null)[]) | null = null; // hands that make signs
  /** The two hands of someone at a keyboard: T holds the orb, Y the bow, U the ward, J claps, K spreads the arms. */
  let deskT = 0, deskWas = '', deskOut = false, deskSplit = false, deskPull = 0;
  const deskPalms = (dt: number): (Palm | null)[] => {
    const key = ['KeyT', 'KeyY', 'KeyU', 'KeyJ', 'KeyK'].find((k) => keys.has(k)) ?? '';
    if (key) { deskT = key !== deskWas || deskOut ? 0 : deskT + dt; deskWas = key; deskOut = false; }
    else if (deskWas) { deskT = deskOut ? deskT + dt : 0; deskOut = true; if (deskT > 0.3) deskWas = ''; }
    if (!deskWas) return [null, null];
    const going = deskOut, was = deskWas, t = deskT;
    const eye = camera.getWorldPosition(new THREE.Vector3()), f = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize(), look = camera.getWorldDirection(new THREE.Vector3()), s = new THREE.Vector3(-f.z, 0, f.x), up = new THREE.Vector3(0, 1, 0);
    const put = (x: number, y: number, z: number) => eye.clone().addScaledVector(s, x).addScaledVector(up, y).addScaledVector(f, z);
    const palm = (at: THREE.Vector3, n: THREE.Vector3, fingers: THREE.Vector3, hold = false): Palm => ({ at, tip: at.clone(), normal: n, fingers, bare: true, hold, fist: false, open: 1.6 });
    const out = going ? Math.min(1, deskT / 0.16) : 0;
    if (was === 'KeyT') { const z = 0.38 + (deskSplit ? 0 : out * 0.32), w = 0.12 + (deskSplit ? out * 0.4 : 0); return [palm(put(-w, -0.2, z), s, f), palm(put(w, -0.2, z), s.clone().negate(), f)]; }
    if (was === 'KeyY') { if (!going) deskPull = Math.min(0.5, t * 0.9); const at = eye.clone().addScaledVector(look, 0.6).addScaledVector(s, -0.12).addScaledVector(up, -0.1), r = palm(at.clone().addScaledVector(look, -0.06 - deskPull).addScaledVector(s, 0.02), s, f, !going); signs.lastHold = !going; return [palm(at, f, up), r]; }
    if (was === 'KeyU') { const w = 0.09 - out * 0.45; return [palm(put(w, -0.2, 0.36), f, up), palm(put(-w, -0.2, 0.36), f, up)]; }
    if (was === 'KeyJ') { const w = Math.max(0.05, 0.34 - Math.max(0, t - 0.06) * 2.6); return [palm(put(-w, -0.2, 0.4), s, f), palm(put(w, -0.2, 0.4), s.clone().negate(), f)]; }
    return [palm(put(-0.75, -0.2, 0.05), f, s.clone().negate()), palm(put(0.75, -0.2, 0.05), f, s)];
  };

  /** With controllers the first of the two triggers has already begun a cast when the second closes. */
  const inPads = () => renderer.xr.isPresenting && !xr.rightIsHand;
  /** What both hands are saying, and what comes of it. */
  const readSigns = (dt: number, palms: (Palm | null)[]) => {
    const was = signs.pose;
    arts.scale = player.scale.x;
    const quiver: Quiver = loadout === ELEMENTS ? (ELEMENTS.groups[gi].glyph as Quiver) : 'light';
    if (!signs.pose) arts.quiver = quiver;
    mine(() => signs.update(dt, palms[0], palms[1], stage.head, camera.getWorldDirection(facing), player.scale.x, mayGesture() && (!casting.held || (inPads() && !xr.dualCast))), true);
    if (signs.pose && !was) casting.drop();
    locomotion.wings = signs.wings && !inRoom() && !mount.riding;
    if (locomotion.gliding) { arts.glide(dt, palms.map((h) => h && h.at), locomotion.velocity); if (!wasGliding) { fx.sfx.whoosh(); if (glides++ < 2) ui.say('Gliding', 'You go where you look. Look down to dive', '#cfeee0', 2.4); } }
    wasGliding = locomotion.gliding;
  };
  const frame = (realDt: number, aimOverride?: Aim | null) => {
    elapsed += realDt;
    frameNo++;
    onJourney(realDt);
    const inVR = renderer.xr.isPresenting;

    // --- the player moves in real time, whatever the world is doing
    const both = !!power().move && bending.both && !ui.open;
    let hands: (THREE.Vector3 | null)[] = [null, null];
    locomotion.limit = game.flight;
    if (inVR) {
      xr.dualCast = both;
      xr.update(realDt);
      titan.update(ui.open ? 0 : realDt, realDt, xr.handPositions());
      xr.canTeleport = !inRoom() && !mount.riding && !table.shrink.moving;
      if (!ui.open) mount.fly(realDt, camera.getWorldDirection(facing), -xr.move.y, mount.riding && xr.leftPinch && !both);
      locomotion.update(realDt, ui.open ? idle : xr.move, true);
      if (Math.hypot(xr.move.x, xr.move.y) > 0.4) tips.done[0] = true;
      player.updateMatrixWorld(true);
      spells.reach = xr.reach;
      const anchor = xr.gauntletAnchor();
      ring.place(anchor);
      gear.update(realDt, xr.worn(), casting.held ? 1 : 0);
      xr.ringCentre = anchor ? ring.center(ringCentre) : null;
      ring.twist(xr.twist);
      ring.touch(xr.ringHeld || wheel.isOpen || signs.pose || signs.beside ? null : xr.pokeTip(), xr.rightIsHand ? 0.02 : 0.03);
      // the power wheel follows the left fist (or the squeezed left grip)
      const cloud = table.on && !ui.open ? table.sky.claims : [false, false];
      table.sky.fists[0] = xr.grasp('left'); table.sky.fists[1] = xr.grasp('right');
      xr.canWheel = !ui.open && !cloud[0];
      const grip = xr.wheelGrip ? xr.wheelPoint() : null;
      if (grip && !wheel.isOpen) openWheel(grip);
      if (wheel.isOpen) {
        wheel.fire = xr.leftIsHand ? xr.punch : null;
        if (grip) wheel.track(player.worldToLocal(grip), realDt);
        if (!xr.wheelGrip) wheel.close(!xr.wheelLost);
      }
      // grips (or aimed fists) pour fire from the hands whatever power is chosen, and that is also how you fly
      arriving -= realDt; sinceMenu = ui.open ? 0 : sinceMenu + realDt;
      const flames = [xr.flameAim('right'), xr.flameAim('left')];
      gripping = settling() || (gripping && !!(flames[0] || flames[1]));
      bending.grips.R = ui.open || wheel.isOpen || cloud[1] || gripping ? null : flames[0];
      bending.grips.L = ui.open || wheel.isOpen || cloud[0] || gripping ? null : flames[1];
      if (xr.fistOf('right') && casting.held) casting.end();
      hands = xr.handPositions();
      signs.lastHold = xr.rightPinch;
      readSigns(realDt, xr.palms());
      if (signs.pose) xr.take();
      body.update(realDt, hands, stage.head, camera.getWorldDirection(facing), camera.position.y, player.scale.x, ui.open || wheel.isOpen || boons.open || casting.held || signs.busy || xr.handsBusy || settling() || !!journey || sinceMenu < 0.8);
      if (showMenuIn > 0) { showMenuIn -= realDt; if (showMenuIn <= 0) opening(); }
      // until each has been done once, say how to move, fly and change power, in words for hands or for controllers
      ui.usingHands = xr.rightIsHand;
      if (locomotion.flying) tips.done[1] = true;
      if (wheel.isOpen) tips.done[2] = true;
      if (!ui.open && showMenuIn <= 0 && !game.playing && !cinema.titles && locomotion.enabled) {
        tips.t -= realDt;
        if (tips.t <= 0) {
          let k = -1;
          for (let j = 0; j < TIPS.length; j++) { const c = (tips.next + j) % TIPS.length; if (!tips.done[c] && tips.shown[c] < 3) { k = c; break; } }
          if (k >= 0) {
            const [title, hand, pad] = TIPS[k];
            ui.say(title, xr.rightIsHand ? hand : pad, '#ffe07a', 7);
            tips.shown[k]++;
            tips.next = k + 1;
            tips.t = 13;
          } else tips.t = 1e9;
        }
      }

      // the real room: its edge on the floor in VR, the whole of it in mixed reality
      const xrFrame = renderer.xr.getFrame() as XRFrame | null;
      const base = renderer.xr.getReferenceSpace();
      if (roomMode && !boundary.ready) { boundary.update(realDt, xrFrame, base, camera.position, [], elapsed); if (boundary.ready) table.sheltered(); }
      if (table.on && !table.small) table.scan(realDt, xrFrame, base, renderer.xr.getSession(), camera.position, facing.set(0, 0, -1).applyQuaternion(camera.quaternion));
      else if (roomMode && !table.on) {
        const wasBuilt = room.built;
        room.scan(realDt, xrFrame, base, renderer.xr.getSession(), camera.position);
        if (room.built && !wasBuilt) { setBlank(false); roomNote = 9; ui.say('Your room', 'Everything in it can be broken', '#bfe8ff', 3.5); fx.sfx.fanfare(true); if (roomNext) { const next = roomNext; roomNext = null; setLoadout(battlePowers === 'elements' ? ELEMENTS : WIZARD, false); game.start(next as 'haunt'); } }
      } else {
        const local = hands.map((h) => (h ? player.worldToLocal(h.clone()) : null));
        boundary.update(realDt, xrFrame, base, camera.position, local, elapsed);
      }
    } else {
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      titan.update(ui.open ? 0 : realDt, realDt, testHands ? testHands() : [null, null]);
      if (!ui.open) mount.fly(realDt, camera.getWorldDirection(facing), keys.has('KeyS') ? -1 : keys.has('ShiftLeft') ? 1 : 0, false);
      locomotion.update(realDt, desktopActive && !ui.open ? desktopInput() : idle, false);
      player.updateMatrixWorld(true);
      spells.reach = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
      ring.place(null);
      gear.update(realDt, testWorn ? testWorn() : [null, null], casting.held ? 1 : 0);
      readSigns(realDt, testPalms ? testPalms(realDt) : desktopActive ? deskPalms(realDt) : [null, null]);
      if (wheel.isOpen) wheel.point(deskWheel.x, deskWheel.y, realDt);
      // F stands in for the grips: fire from the hand, and flight
      bending.grips.R = bending.grips.L = testGrips ? testGrips() : desktopActive && !ui.open && keys.has('KeyF') ? desktopAim() : null;
    }
    // while the wheel is open the world runs slow, so there is time to choose in a fight
    if (wheel.isOpen) stage.slowMo(0.25, 0.3);
    wheel.update(realDt);
    ring.update(realDt);
    hud.update(realDt);
    stage.rigY = player.position.y;

    // --- game time: hit-stops and slow motion stretch it, the menu pauses it, Stasis stops the world but not you
    const dt = ui.open ? 0 : stage.tick(realDt);
    if (ui.open) stage.tick(0);
    const worldDt = stage.frozen ? 0 : dt;

    // on the dragon's back the fists are not flames: it breathes where they point
    const breathe = mount.riding ? bending.grips.R ?? bending.grips.L : null;
    if (mount.riding) bending.grips.R = bending.grips.L = null;
    mount.update(ui.open ? 0 : realDt, worldDt, breathe);
    body.dragonReady = mount.tamed && !inRoom() && !titan.active;

    const aim = aimOverride !== undefined ? aimOverride : inVR ? xr.aim() : desktopActive ? desktopAim() : null;
    const bend = !!power().move;
    boons.point(ui.open ? null : aim);
    town.point(ui.open ? null : aim, realDt, inVR && !ui.open ? xr.pokeTip() : null);
    if (tower.on && !ui.open) tower.point(casting.held ? null : aim, casting.held ? [] : testTips ? testTips() : inVR ? [xr.pokeTip()] : []);
    boons.update(realDt, worldDt);
    if (ui.open) {
      ui.point(aim, inVR);
      guide.hide();
      mine(() => spells.update(0, null), true);
      mine(() => bending.update(0, null), false);
      arts.hush();
    } else {
      // a power that fires from both hands uses the left hand too (on a flat screen the one "hand" counts as both)
      const left = !both ? null : inVR && aimOverride === undefined ? xr.leftAim() : casting.held ? aim : null;
      mine(() => spells.update(dt, bend ? null : aim), true);
      mine(() => arts.update(dt), true);
      bending.active = bend;
      mine(() => bending.update(dt, bend ? aim : null, left), false);
      // the laser hides while a beam or tether is already showing the line
      const holding = bend ? bending.holding : spells.holding;
      const bowed = arts.aim, two = signs.busy || !!spells.steer;
      if (bowed) guide.update(realDt, bowed, arts.tint, camera, 0, true);
      else guide.update(realDt, holding || two || tower.busy ? null : aim, powerColor, camera, bend ? bending.area : spells.area, bend || !spells.beaming);
    }
    if (conjured && !ui.open && (conjured.t -= dt) <= 0) endConjured();
    {
      const free = !ui.open && !boons.open && !tower.on && !wheel.isOpen && !casting.held && !cinema.titles && (lesson.on || !giant());
      const tip = !free ? null : testPen ? testPen() : inVR ? xr.pen() : keys.has('KeyH') ? camera.getWorldPosition(new THREE.Vector3()).add(camera.getWorldDirection(new THREE.Vector3())) : null;
      runes.update(ui.open ? 0 : realDt, tip, stage.head, aim);
      if (runes.drawing) xr.drew();
      if (ui.open && runes.drawing) runes.clear();
      if (ui.open) lesson.stop();
      lesson.update(realDt, stage.head, stage.look, !!tip, free || (lesson.on && casting.held));
    }
    room.update(stage.head, hands);
    if (table.on && !ui.open) { const [palms, points, l, r] = testTable ? testTable() : [hands, inVR ? xr.pinchPoints() : [null, null], xr.leftPinch, xr.rightPinch] as const; table.update(realDt, dt, [...palms], [...points], l, r, gear.poses(), testFlat ? testFlat() : inVR ? xr.flatHands() : undefined, camera.position); xr.cupping[0] = table.cup.open(0); xr.cupping[1] = table.cup.open(1); }
    else { xr.cupping[0] = xr.cupping[1] = false; if (table.on) table.fingers.hush(); }

    // a table full of village is heard from close by, however far off your giant ears are
    if (table.on && !table.small) ear.copy(stage.head).sub(table.centre).multiplyScalar(0.2).add(table.centre); else ear.copy(stage.head);
    fx.sfx.listen(ear, camera.getWorldDirection(earFwd), earUp.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(earTurn)));
    stage.brand = '';
    game.update(worldDt, realDt);
    riftUpdate(realDt);
    music.play(tower.on ? 'hearth' : crypt.on && !game.fighting ? 'deep' : game.tune, tower.on ? 0 : game.heat, game.closing);
    cinema.update(ui.open ? 0 : realDt);
    voices.update(realDt, ui.open || cinema.titles);
    music.talk = !!voices.now && Voices.recorded && voices.volume > 0;
    music.update(realDt, stage.frozen || worldDt < realDt * 0.6);
    horde.update(worldDt);
    titan.allowed = !roomMode;
    titan.watch(worldDt, horde.list, !game.playing);
    body.giantReady = titan.ready || table.small;
    if (titan.ready && !giantWas && !ui.open && giantTold < (game.playing ? 4 : 1)) { giantTold++; ui.say('Giant form is ready', inVR ? 'Hold both arms up to the sky' : 'Press B', '#ffd98a', 3); fx.sfx.charge(0.6); }
    giantWas = titan.ready;
    day();
    bustle();
    { const you = bustled === 'street' ? stage.feet : null; traffic.update(worldDt, horde.list, you); crowd.update(worldDt, horde.list, you); }
    town.update(ui.open ? 0 : realDt, camera.position, camera.rotation.reorder('YXZ').y);
    folk.update(worldDt, horde.list, inRoom() || crypt.on ? null : stage.feet, ui.open ? 0 : realDt);
    roam();
    { const big = table.on && !table.small, free = !big && !inRoom(); wildlife.update(worldDt, ui.open ? 0 : realDt, { feet: free && !cinema.titles ? stage.feet : null, head: stage.head, tips: big ? xr.pinchPoints() : [], hands: free ? hands : [], poses: free ? gear.poses() : [], foes: horde.list, huge: titan.active || mount.riding }); }
    game.depth = crypt.on ? crypt.status : '';
    beacons(realDt);
    crypt.update(ui.open ? 0 : realDt, worldDt, hands, game.mode === 'free' && !roomMode && !table.on && !tower.on && !titan.active && !mount.riding && !journey && !ui.open);
    tower.show(!roomMode && !table.on && !crypt.on);
    tower.update(ui.open ? 0 : realDt, worldDt);
    robes.update(realDt, camera, player.scale.x, true);
    robes.mirror(realDt, tower.stand, camera, TOWER_Y);
    weather.indoors = inRoom() || crypt.on;
    weather.update(worldDt, realDt);
    nature.update(worldDt);
    if (!inRoom() && !crypt.on) wilds.update(worldDt, ui.open ? 0 : realDt, game.fighting);
    village.update(worldDt);

    // --- physics; when a huge collapse makes a step expensive, step every other frame so the view stays smooth
    physics.focus.copy(here());
    physAcc += worldDt;
    if (skipPhysics && physAcc < 0.03) { skipPhysics = false; physics.step(0); }
    else {
      const t0 = performance.now();
      physics.step(physAcc);
      physAcc = 0;
      skipPhysics = performance.now() - t0 > 6;
    }
    for (const c of physics.crumbled) {
      fx.debris(c.pos, 3, 2.5, rubbleColor.set('#a89880').multiply(c.tint), Math.min(0.3, c.size * 0.35));
      if (Math.random() < 0.4) fx.dust(c.pos, 0.8 + c.size);
    }
    physics.crumbled.length = 0;
    for (const hit of physics.impacts) {
      if (hit.strength > 0.25 && Math.random() < 0.5) fx.dust(hit.point, hit.strength);
      fx.sfx.at(hit.point).thud(hit.strength * 0.25);
    }
    for (const p of physics.shatters) {
      fx.dust(p, 1.4);
      fx.debris(p, 4, 3, '#b8a890', 0.08);
      fx.sparks(p, dustColor, 4, 2.5);
      fx.sfx.at(p).crack();
    }
    rumbleCd -= realDt;
    for (const p of physics.collapses) {
      fx.dust(p, 1.6);
      if (rumbleCd <= 0) { rumbleCd = 0.8; fx.sfx.at(p).rumble(1.4, 0.35); stage.shake(p, 1); }
      let fall = falls.find((f) => Math.hypot(f.at.x - p.x, f.at.z - p.z) < 11);
      if (!fall) falls.push((fall = { at: p.clone(), n: 0, left: 0, tick: 0 }));
      fall.left = 1.6;
      if (++fall.n === 14) { traffic.bang(fall.at, 14, true); crowd.bang(fall.at.setY(stage.ground(fall.at.x, fall.at.z) + 20), 14, true); }
    }
    // when a whole building goes, its dust rolls out down the street
    for (let i = falls.length - 1; i >= 0; i--) {
      const f = falls[i];
      if ((f.left -= dt) <= 0) { falls.splice(i, 1); continue; }
      if (f.n < 14 || dt <= 0 || table.on || (f.tick -= dt) > 0) continue;
      f.tick = 0.13; fx.billow(f.at, 6);
      if (rumbleCd <= 0) { rumbleCd = 0.6; fx.sfx.at(f.at).rumble(2, 0.8); stage.shake(f.at.clone().setY(stage.head.y), 1.6); }
    }

    // a cut mountain grinds as it slides
    if (world.rumbling && rumbleCd <= 0) { rumbleCd = 0.7; fx.sfx.rumble(1.6, 0.5); stage.onHaptic(0.35, 250); }

    if (!inRoom() && !ui.open) fx.motes(stage.head, realDt);
    fx.eye.copy(stage.head);
    if (!crypt.on && !tower.on && !blank && (!table.on || table.small)) fx.hearths(dt, village.hearths, stage.head);
    fx.update(dt > 0 ? dt : realDt * 0.2);
    shade!.update(realDt);
    beams.update(realDt, elapsed, stage.head, world.sunDir, world.sunColor, inRoom() ? 0 : world.beamK);
    terrain.update(elapsed, here());
    meadow.update(here(), realDt);
    water.setLight(world.daylight, world.skyColor);
    skyline.show(!!land.now.city && terrain.vast);
    scenery.update(realDt, world.daylight, world.skyColor);
    world.eye.copy(stage.head);
    world.update(realDt);
    ui.update(realDt, game.pain, game.playing && game.hp < 30, elapsed);
    hud.stand(table.on && !table.small ? player : null, (bar) => table.sign(bar, camera.position));
    hud.setVitals(!game.playing || boons.open || game.staged ? null : game.mode === 'table' && !table.small ? { hp: game.townHp / TOWN_HP, hpText: String(game.townHp), status: `${game.status}   ·   ${game.level.name}`, shield: false, lift: null, giant: null, perks: [], town: null } : game.mode === 'trial' ? { clock: true, hp: game.trials.part, hpText: game.trials.clock, status: game.trials.status, shield: false, lift: null, giant: null, perks: [], town: null } : {
      hp: game.hp / game.maxHp, hpText: String(Math.max(0, Math.ceil(game.hp))), status: `${game.status}   ·   ${game.level.name}`, shield: bending.guard > 0 || arts.guard > 0,
      lift: inRoom() ? null : locomotion.lift, giant: roomMode ? null : { k: titan.meter, on: titan.active }, perks: boons.held, town: game.mode === 'defend' || game.mode === 'table' ? { hp: game.townHp, max: TOWN_HP } : null,
    });

    // --- shadows are only redrawn when something that casts one has moved
    const moved = world.follow(here().x, here().z, tower.on ? TOWER_Y : 0);
    if (crypt.on) renderer.shadowMap.needsUpdate = false; else if (moved || physics.awake > 0 || world.animating || frameNo % 30 === 0) renderer.shadowMap.needsUpdate = true;

    // --- status readouts
    roomNote = Math.max(0, roomNote - realDt);
    const line = game.playing ? game.hud : table.on ? '' : roomMode ? (room.built ? (roomNote > 0 ? room.summary : '') : 'Looking at your room…') : locomotion.flying ? `Flying  ·  ${Math.round(locomotion.altitude)} m` : '';
    ring.setHud(line, game.hp < 30 ? '#ff7a6a' : '#ffffff');
    if (!inVR) {
      const p = power();
      const text = `${loadout.groups.length > 1 ? `${loadout.groups[gi].name}  ·  ` : ''}${ii < 9 ? ii + 1 : ii === 9 ? 0 : 'F'}. ${p.name}  ·  ${p.hint}${line ? `     ${line}` : ''}`;
      if (text !== hudShown) { hudShown = text; spellHud.textContent = text; spellHud.style.color = p.color; }
    }

    // --- if frames are running slow in the headset, give up some detail
    if (inVR && QUALITY[quality].scale < 1) {
      // fewer dots in each eye: the browser grants it from the next frame on, where it can
      const ref = renderer.xr.getReferenceSpace(), views = ref && renderer.xr.getFrame()?.getViewerPose(ref)?.views;
      if (views) for (const v of views) (v as XRView & { requestViewportScale?: (k: number) => void }).requestViewportScale?.(QUALITY[quality].scale);
    }
    if (inVR && quality > 0) {
      qualityHold -= realDt;
      slowTime = realDt > 0.0165 ? slowTime + realDt : Math.max(0, slowTime - realDt * 0.5);
      if (qualityHold <= 0 && slowTime > 1.6) { quality--; applyQuality(); slowTime = 0; qualityHold = 6; }
    }

    xr.crystal.scale.setScalar(1 + Math.sin(elapsed * 6) * 0.12);
    xr.handOrb.visible = !(table.on && !table.small && table.handful);
    xr.handOrb.scale.setScalar(1 + Math.sin(elapsed * 6) * 0.2);
  };

  /** The pictures for the results are of the battle, and not of what the player reads. */
  const snap = (dt: number) => stage.tally.expose(dt, renderer, scene, [player, ui.board, ring.group, cinema.board, hud.board, voices.board]);
  const shut = shutter();
  scene.add(shut);
  let last = performance.now();
  renderer.setAnimationLoop((now: number) => {
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
    last = now;
    frame(dt);
    snap(dt);
    shut.visible = renderer.xr.isPresenting && !throughIt() && blend() !== 'opaque';
    renderer.render(scene, camera);
  });

  statusEl.textContent = navigator.xr ? 'Ready.' : 'Ready. (This browser has no WebXR, so you can play in desktop mode.)';
  wardrobe.check(game.done);
  pushMenu();
  ui.menu.warm();
  // powers that haven't been cast yet would otherwise make the picture stutter the first time
  void renderer.compileAsync(scene, camera);
  if (import.meta.env.DEV) {
    Object.assign(window, {
      __game: {
        music, boons, folk, wildlife, begin, cross, own, town,
        THREE, scene, physics, spells, bending, camera, player, renderer, fx, locomotion, ring, wheel, openWheel, deskWheel, xr, frame, rebuild, SPELLS, MOVES, stage, horde, game, ui, hud, terrain, world, village, boundary, room, Room,
        selectSpell: (i: number) => { setLoadout(WIZARD, false); equip(0, i); },
        equip, equipGroup, cycle, casting,
        setLoadout: (id: string) => setLoadout(id === 'elements' ? ELEMENTS : WIZARD),
        state: () => ({ loadout: loadout.id, group: gi, item: ii, power: power().name }),
        setRoomMode: (on: boolean) => { if (on) { roomMode = true; enterRoom(); } else leaveRoom(); },
        setLook: (y: number, p: number) => { yaw = y; pitch = p; },
        setQuality: (q: number) => { quality = q; applyQuality(); },
        gear, wardrobe, robes, wearing, dye: { setDye, recolor }, curled, JOINTS, setWorn: (f: typeof testWorn) => { testWorn = f; }, cinema, snap, tower, crypt, wayUp, wayDown, goHome, setTips: (f: typeof testTips) => { testTips = f; }, pushMenu, titan, weather, mount, table, rift, runes, lesson, setPen: (f: typeof testPen) => { testPen = f; }, setTable: (f: typeof testTable) => { testTable = f; }, setFlat: (f: typeof testFlat) => { testFlat = f; }, setHands: (f: typeof testHands) => { testHands = f; },
        setGrips: (f: (() => Aim | null) | null) => { testGrips = f; },
        meadow, water, nature, voices, body, bodyMove, signs, arts, traffic, crowd, skyline, setPalms: (f: typeof testPalms) => { testPalms = f; }, wilds, scenery, land, travel, setMap: (id: RealmId) => { map = id; },
      },
    });
  }
}

start().catch((err) => {
  console.error(err);
  statusEl.textContent = `Something went wrong while loading: ${err?.message ?? err}`;
});
