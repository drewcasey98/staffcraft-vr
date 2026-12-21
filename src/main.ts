import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { buildWorld } from './world';
import { Physics, structureKeepouts } from './physics';
import { Fx } from './effects';
import { Spellbook, SPELLS, type Aim } from './spells';
import { XRInput } from './xrInput';
import { Gauntlet } from './gauntlet';
import { Locomotion, type MoveInput } from './locomotion';
import { AimGuide } from './aim';

const statusEl = document.getElementById('status')!;
const overlay = document.getElementById('overlay')!;
const crosshair = document.getElementById('crosshair')!;
const spellHud = document.getElementById('spellhud')!;

async function start() {
  // --- Renderer tuned for a standalone headset
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  renderer.xr.setFoveation(1);
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 500);
  const player = new THREE.Group(); // the rig that walking, turning and teleporting move
  player.add(camera);
  scene.add(player);
  camera.position.set(0, 1.6, 0);

  const world = buildWorld(scene, structureKeepouts());
  const physics = new Physics();
  await physics.init(scene, world.trees);

  const fx = new Fx(scene);
  const spells = new Spellbook(scene, physics, fx);
  const guide = new AimGuide(scene, physics, fx.segs);
  const locomotion = new Locomotion(player, camera, physics, () => fx.sfx.jump());

  const restore = () => {
    spells.reset();
    physics.restore();
    fx.clearScorches();
    fx.sfx.restore();
    for (const s of physics.stones) {
      if (Math.random() < 0.12) fx.glow.emit(s.home.p, new THREE.Vector3(0, 0.6 + Math.random(), 0), new THREE.Color('#9fe39a'), 1.2, { drag: 0.5, size: 0.08 });
    }
  };

  const selectSpell = (i: number) => {
    spells.select(i);
    xr.setSpellColor(spells.color);
    gauntlet.setSelected(spells.current);
    spellHud.textContent = `${spells.current + 1}. ${spells.spell.name}  ·  ${spells.spell.hint}`;
    spellHud.style.color = spells.spell.color;
  };

  // --- VR input
  const xr = new XRInput(renderer, player, scene, camera, {
    castBegin: (aim) => spells.begin(aim),
    castEnd: () => spells.end(),
    palmPush: (aim) => spells.push(aim),
    cycleSpell: (step) => { selectSpell(spells.current + step); xr.haptic(0.3, 30); },
    restore,
    teleport: (target) => locomotion.dashTo(target),
  });
  spells.onHaptic = (s, ms) => xr.haptic(s, ms);

  const gauntlet = new Gauntlet(
    (i) => { selectSpell(i); xr.haptic(0.5, 40); },
    () => { restore(); xr.haptic(0.8, 80); },
  );
  scene.add(gauntlet.group);

  // --- Enter VR
  const sessionInit = { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] };
  const vrButton = VRButton.createButton(renderer, sessionInit);
  document.body.appendChild(vrButton);
  vrButton.addEventListener('click', () => fx.sfx.unlock());
  renderer.xr.addEventListener('sessionstart', () => {
    overlay.classList.add('hidden');
    crosshair.style.display = 'none';
    spellHud.style.display = 'none';
    camera.rotation.set(0, 0, 0);
    camera.position.set(0, 0, 0);
    document.exitPointerLock?.();
  });
  renderer.xr.addEventListener('sessionend', () => {
    spells.end();
    overlay.classList.remove('hidden');
    camera.position.set(0, 1.6, 0);
  });

  // --- Desktop / flat-browser controls, handy for testing without a headset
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
    const hit = physics.raycast(eye, look, 70);
    const target = hit && hit.distance > 1.5 ? hit.point : eye.clone().addScaledVector(look, 45);
    return { origin, dir: target.sub(origin).normalize(), right };
  };
  document.addEventListener('mousedown', (e) => { if (desktopActive && e.button === 0) spells.begin(desktopAim()); });
  document.addEventListener('mouseup', (e) => { if (desktopActive && e.button === 0) spells.end(); });
  document.addEventListener('wheel', (e) => { if (desktopActive) selectSpell(spells.current + Math.sign(e.deltaY)); });
  document.addEventListener('keydown', (e) => {
    keys.add(e.code);
    const digit = /^Digit([1-8])$/.exec(e.code);
    if (digit) selectSpell(Number(digit[1]) - 1);
    if (e.code === 'KeyR') restore();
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
  // start facing the village, a few steps back from the nearest cottage
  player.position.set(0, 0, 1.5);

  // --- One frame of the game. `dt` is seconds since the last frame.
  let elapsed = 0;
  const frame = (dt: number, aimOverride?: Aim | null) => {
    elapsed += dt;
    const inVR = renderer.xr.isPresenting;

    if (inVR) {
      xr.update(dt);
      locomotion.update(dt, xr.move, true);
      player.updateMatrixWorld(true);
      spells.reach = xr.reach;
      gauntlet.place(xr.gauntletAnchor());
      gauntlet.touch(xr.pokeTip(), xr.rightIsHand ? 0.024 : 0.035);
    } else {
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      locomotion.update(dt, desktopActive ? desktopInput() : { x: 0, y: 0, turn: 0, sprint: false, jump: false }, false);
      player.updateMatrixWorld(true);
      spells.reach = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
      gauntlet.place(null);
    }
    gauntlet.update(dt);

    const aim = aimOverride !== undefined ? aimOverride : inVR ? xr.aim() : desktopActive ? desktopAim() : null;
    spells.update(dt, aim);
    // the laser hides while a beam or tether is already showing the line
    guide.update(dt, spells.holding ? null : aim, spells.color, camera, spells.spell.id === 'meteor' ? 3.2 : 0, !spells.beaming);

    physics.step(dt);
    for (const hit of physics.impacts) {
      if (hit.strength > 0.25 && Math.random() < 0.5) fx.dust(hit.point, hit.strength);
      fx.sfx.thud(hit.strength * 0.25);
    }
    for (const p of physics.shatters) {
      fx.dust(p, 1.4);
      fx.sparks(p, new THREE.Color('#d8c8a8'), 6, 2.5);
      fx.sfx.crack();
    }

    fx.update(dt);
    world.update(elapsed);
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
    Object.assign(window, { __game: { THREE, scene, physics, spells, camera, player, renderer, fx, locomotion, gauntlet, frame, selectSpell, restore, SPELLS, setLook: (y: number, p: number) => { yaw = y; pitch = p; } } });
  }
}

start().catch((err) => {
  console.error(err);
  statusEl.textContent = `Something went wrong while loading: ${err?.message ?? err}`;
});
