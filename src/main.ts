import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { buildAtlas } from './atlas';
import { Physics } from './pieces';
import { buildVillage, ROADS, PLAZAS, SPAWN } from './village';
import { Terrain } from './terrain';
import { World } from './world';
import { Fx } from './effects';
import { Stage } from './stage';
import { Spellbook, SPELLS, type Aim } from './spells';
import { Horde } from './enemies';
import { Game } from './game';
import { UI } from './ui';
import { XRInput } from './xrInput';
import { Gauntlet } from './gauntlet';
import { Locomotion, type MoveInput } from './locomotion';
import { AimGuide } from './aim';

const statusEl = document.getElementById('status')!;
const overlay = document.getElementById('overlay')!;
const crosshair = document.getElementById('crosshair')!;
const spellHud = document.getElementById('spellhud')!;

/** Detail levels. The game starts at one that suits the device and steps down by itself if frames run slow. */
const QUALITY = [
  { name: 'low', shadow: 0, grass: 0.4, rubble: 380, solver: 2, awake: 380 },
  { name: 'medium', shadow: 1024, grass: 0.7, rubble: 520, solver: 3, awake: 520 },
  { name: 'high', shadow: 2048, grass: 1, rubble: 760, solver: 4, awake: 700 },
];

async function start() {
  const standalone = /OculusBrowser|Quest|Android/i.test(navigator.userAgent);

  // --- Renderer tuned for a standalone headset
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.localClippingEnabled = true; // Cleave cuts scenery with clipping planes
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  renderer.xr.setFoveation(1);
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
  const village = buildVillage(physics);
  const terrain = new Terrain(scene, ROADS, PLAZAS, village.keepouts, standalone ? 15000 : 20000);
  terrain.onChange = (heights, cells, size) => physics.setGround(heights, cells, size);
  terrain.pushToPhysics();
  const world = new World(scene, village.keepouts, (x, z) => terrain.isPaved(x, z));
  for (const t of world.trees) physics.addTree(t);

  const fx = new Fx(scene);
  fx.groundY = (x, z) => terrain.height(x, z);
  const stage = new Stage(scene, camera, physics, fx, terrain, world);
  const spells = new Spellbook(stage);
  const horde = new Horde(stage);
  const guide = new AimGuide(scene, physics, fx.segs);
  const locomotion = new Locomotion(player, camera, physics, (x, z) => terrain.height(x, z), () => fx.sfx.jump());

  // --- Detail level
  let quality = standalone ? 1 : 2;
  const applyQuality = () => {
    const q = QUALITY[quality];
    world.sun.castShadow = q.shadow > 0;
    if (q.shadow > 0 && world.sun.shadow.mapSize.x !== q.shadow) {
      world.sun.shadow.mapSize.set(q.shadow, q.shadow);
      world.sun.shadow.map?.dispose();
      world.sun.shadow.map = null;
    }
    terrain.setGrassDensity(q.grass);
    physics.maxTemp = q.rubble;
    physics.maxAwake = q.awake;
    physics.world.numSolverIterations = q.solver;
    renderer.shadowMap.needsUpdate = true;
  };
  applyQuality();

  const rebuild = () => {
    spells.reset();
    physics.restore();
    village.restore();
    terrain.restore();
    world.restore();
    for (const t of world.trees) physics.addTree(t);
    fx.clearMarks();
    fx.sfx.restore();
    renderer.shadowMap.needsUpdate = true;
  };

  const ui = new UI(scene, camera, {
    start: (mode) => { ui.hide(); game.start(mode); },
    rebuild: () => { rebuild(); ui.hide(); },
    toggleTurn: () => (locomotion.snapTurn = !locomotion.snapTurn),
    close: () => ui.hide(),
  });
  const game = new Game(stage, horde, {
    banner: (title, sub, color, seconds) => ui.say(title, sub, color, seconds),
    rebuild,
    place: (x, z, yaw) => locomotion.place(x, z, yaw),
    finished: () => { spells.end(); ui.setBest(game.best); ui.show(); },
  });
  const toggleMenu = () => {
    if (ui.open) ui.hide();
    else { spells.end(); ui.setBest(game.best); ui.show(); }
    fx.sfx.click();
  };

  const selectSpell = (i: number) => {
    spells.select(i);
    xr.setSpellColor(spells.color);
    gauntlet.setSelected(spells.current);
  };

  // --- VR input
  const xr = new XRInput(renderer, player, scene, camera, {
    castBegin: (aim) => { if (ui.open) { if (ui.click()) fx.sfx.click(); } else spells.begin(aim); },
    castEnd: () => spells.end(),
    palmPush: (aim) => { if (!ui.open) spells.palmPush(aim); },
    cycleSpell: (step) => { selectSpell(spells.current + step); xr.haptic(0.3, 30); },
    menu: toggleMenu,
    teleport: (target) => locomotion.dashTo(target),
    groundY: (x, z) => terrain.height(x, z),
  });
  stage.onHaptic = (s, ms) => xr.haptic(s, ms);

  const gauntlet = new Gauntlet(
    (i) => { selectSpell(i); xr.haptic(0.5, 40); },
    () => { toggleMenu(); xr.haptic(0.8, 80); },
  );
  scene.add(gauntlet.group);

  // --- Enter VR
  const sessionInit = { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] };
  const vrButton = VRButton.createButton(renderer, sessionInit);
  document.body.appendChild(vrButton);
  vrButton.addEventListener('click', () => fx.sfx.unlock());
  let showMenuIn = -1;
  renderer.xr.addEventListener('sessionstart', () => {
    overlay.classList.add('hidden');
    crosshair.style.display = 'none';
    spellHud.style.display = 'none';
    camera.rotation.set(0, 0, 0);
    camera.position.set(0, 0, 0);
    document.exitPointerLock?.();
    showMenuIn = 0.6; // once the headset pose has arrived, greet the player with the title menu
  });
  renderer.xr.addEventListener('sessionend', () => {
    spells.end();
    ui.hide();
    overlay.classList.remove('hidden');
    camera.position.set(0, 1.6, 0);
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
    if (!desktopActive) spells.end();
  });
  document.addEventListener('mousemove', (e) => {
    if (!desktopActive) return;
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
    if (ui.open) { if (ui.click()) fx.sfx.click(); } else spells.begin(desktopAim());
  });
  document.addEventListener('mouseup', (e) => { if (desktopActive && e.button === 0) spells.end(); });
  document.addEventListener('wheel', (e) => { if (desktopActive) selectSpell(spells.current + Math.sign(e.deltaY)); });
  document.addEventListener('keydown', (e) => {
    keys.add(e.code);
    const digit = /^Digit([0-9])$/.exec(e.code);
    if (digit) selectSpell((Number(digit[1]) + 9) % 10);
    if (e.code === 'KeyR') rebuild();
    if (e.code === 'KeyM' || e.code === 'Tab') { toggleMenu(); e.preventDefault(); }
    if (e.code === 'Space') { jumpQueued = true; e.preventDefault(); }
  });
  document.addEventListener('keyup', (e) => keys.delete(e.code));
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

  selectSpell(0);
  // start outside the gate, looking up the road at the village and the mountains behind it
  locomotion.place(SPAWN.x, SPAWN.z, 0);

  // --- One frame of the game. `realDt` is seconds since the last frame.
  let elapsed = 0;
  let frameNo = 0;
  let physAcc = 0;
  let skipPhysics = false;
  let rumbleCd = 0;
  let slowTime = 0;
  let qualityHold = 4;
  let hudShown = '';
  const idle: MoveInput = { x: 0, y: 0, turn: 0, sprint: false, jump: false };
  const dustColor = new THREE.Color('#d8c8a8');
  const rubbleColor = new THREE.Color();

  const frame = (realDt: number, aimOverride?: Aim | null) => {
    elapsed += realDt;
    frameNo++;
    const inVR = renderer.xr.isPresenting;

    // --- the player moves in real time, whatever the world is doing
    if (inVR) {
      xr.update(realDt);
      locomotion.update(realDt, ui.open ? idle : xr.move, true);
      player.updateMatrixWorld(true);
      spells.reach = xr.reach;
      gauntlet.place(xr.gauntletAnchor());
      gauntlet.touch(xr.pokeTip(), xr.rightIsHand ? 0.022 : 0.032);
      if (showMenuIn > 0) { showMenuIn -= realDt; if (showMenuIn <= 0) { ui.setBest(game.best); ui.show(); } }
    } else {
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      locomotion.update(realDt, desktopActive && !ui.open ? desktopInput() : idle, false);
      player.updateMatrixWorld(true);
      spells.reach = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
      gauntlet.place(null);
    }
    gauntlet.update(realDt);

    // --- game time: hit-stops and slow motion stretch it, the menu pauses it, Stasis stops the world but not you
    const dt = ui.open ? 0 : stage.tick(realDt);
    if (ui.open) stage.tick(0);
    const worldDt = stage.frozen ? 0 : dt;

    const aim = aimOverride !== undefined ? aimOverride : inVR ? xr.aim() : desktopActive ? desktopAim() : null;
    if (ui.open) {
      ui.point(aim);
      guide.hide();
      if (aim && inVR) fx.segs.line(aim.origin, aim.origin.clone().addScaledVector(aim.dir, 2.2), 0.003, spells.color);
    } else {
      spells.update(dt, aim);
      // the laser hides while a beam or tether is already showing the line
      guide.update(realDt, spells.holding ? null : aim, spells.color, camera, spells.area, !spells.beaming);
    }

    game.update(worldDt, realDt);
    horde.update(worldDt);
    village.update(worldDt);

    // --- physics; when a huge collapse makes a step expensive, step every other frame so the view stays smooth
    physics.focus.copy(stage.head);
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
      fx.sfx.thud(hit.strength * 0.25);
    }
    for (const p of physics.shatters) {
      fx.dust(p, 1.4);
      fx.debris(p, 4, 3, '#b8a890', 0.08);
      fx.sparks(p, dustColor, 4, 2.5);
      fx.sfx.crack();
    }
    rumbleCd -= realDt;
    for (const p of physics.collapses) {
      fx.dust(p, 1.6);
      if (rumbleCd <= 0) { rumbleCd = 0.8; fx.sfx.rumble(1.4, 0.35); stage.shake(p, 1); }
    }

    // a cut mountain grinds as it slides
    if (world.rumbling && rumbleCd <= 0) { rumbleCd = 0.7; fx.sfx.rumble(1.6, 0.5); stage.onHaptic(0.35, 250); }

    fx.update(dt > 0 ? dt : realDt * 0.2);
    terrain.update(elapsed);
    world.update(realDt);
    ui.update(realDt, game.pain, game.playing && game.hp < 30, elapsed);

    // --- shadows are only redrawn when something that casts one has moved
    const moved = world.follow(stage.head.x, stage.head.z);
    if (moved || physics.awake > 0 || world.animating || frameNo % 30 === 0) renderer.shadowMap.needsUpdate = true;

    // --- status readouts
    const hud = game.hud;
    gauntlet.setHud(hud, game.hp < 30 ? '#ff7a6a' : '#ffffff');
    if (!inVR) {
      const text = `${(spells.current + 1) % 10}. ${spells.spell.name}  ·  ${spells.spell.hint}${hud ? `     ${hud}` : ''}`;
      if (text !== hudShown) { hudShown = text; spellHud.textContent = text; spellHud.style.color = spells.spell.color; }
    }

    // --- if frames are running slow in the headset, give up some detail
    if (inVR && quality > 0) {
      qualityHold -= realDt;
      slowTime = realDt > 0.0165 ? slowTime + realDt : Math.max(0, slowTime - realDt * 0.5);
      if (qualityHold <= 0 && slowTime > 2.5) { quality--; applyQuality(); slowTime = 0; qualityHold = 6; }
    }

    xr.crystal.scale.setScalar(1 + Math.sin(elapsed * 6) * 0.12);
    xr.handOrb.scale.setScalar(1 + Math.sin(elapsed * 6) * 0.2);
  };

  let last = performance.now();
  renderer.setAnimationLoop((now: number) => {
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
    last = now;
    frame(dt);
    renderer.render(scene, camera);
  });

  statusEl.textContent = navigator.xr ? 'Ready.' : 'Ready. (This browser has no WebXR, so you can play in desktop mode.)';
  if (import.meta.env.DEV) {
    Object.assign(window, {
      __game: {
        THREE, scene, physics, spells, camera, player, renderer, fx, locomotion, gauntlet, frame, selectSpell, rebuild, SPELLS, stage, horde, game, ui, terrain, world, village,
        setLook: (y: number, p: number) => { yaw = y; pitch = p; },
        setQuality: (q: number) => { quality = q; applyQuality(); },
      },
    });
  }
}

start().catch((err) => {
  console.error(err);
  statusEl.textContent = `Something went wrong while loading: ${err?.message ?? err}`;
});
