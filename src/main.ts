import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { buildWorld } from './world';
import { Physics, cottageKeepouts } from './physics';
import { Particles, Shockwaves, Sfx } from './effects';
import { Spellbook, SPELLS, type Aim } from './spells';
import { XRInput } from './xrInput';
import { WristMenu } from './wristMenu';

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
  const player = new THREE.Group(); // moves the user around (teleport, smooth move, snap turn)
  player.add(camera);
  scene.add(player);
  camera.position.set(0, 1.6, 0);

  const world = buildWorld(scene, cottageKeepouts());
  const physics = new Physics();
  await physics.init(scene, world.trees);

  const particles = new Particles(scene);
  const waves = new Shockwaves(scene);
  const sfx = new Sfx();
  const spells = new Spellbook(scene, physics, particles, waves, sfx);

  const restore = () => {
    physics.restore();
    spells.end();
    sfx.restore();
    for (const s of physics.stones) {
      if (Math.random() < 0.15) {
        const p = s.home.p;
        particles.emit(new THREE.Vector3(p.x, p.y, p.z), new THREE.Vector3(0, 0.6 + Math.random(), 0), new THREE.Color('#9fe39a'), 1.2, 0.5);
      }
    }
  };

  const selectSpell = (i: number) => {
    spells.select(i);
    xr.setSpellColor(spells.color);
    menu.setSelected(spells.current);
    spellHud.textContent = `${spells.spell.name}  ·  ${spells.spell.hint}`;
  };

  // --- VR input
  const xr = new XRInput(renderer, player, camera, {
    castBegin: (aim) => spells.begin(aim),
    castEnd: () => spells.end(),
    palmPush: (aim) => spells.push(aim),
    nextSpell: () => selectSpell(spells.current + 1),
    restore,
  });
  xr.attachToScene(scene);
  spells.onHaptic = (s, ms) => xr.haptic(s, ms);

  const menu = new WristMenu((i) => {
    if (i < SPELLS.length) selectSpell(i);
    else restore();
    xr.haptic(0.3, 30);
  });
  scene.add(menu.group);
  menu.group.visible = false;

  // Wrist menu placement relative to the left wrist joint (hands) or left grip (controllers).
  // These offsets are first guesses; tweak them after trying it on the headset.
  const menuOffsetHand = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0.035, 0.07),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  const menuOffsetGrip = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0.07, 0.06),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.9, 0, 0)),
    new THREE.Vector3(1, 1, 1),
  );
  const placeMenu = () => {
    const anchor = xr.menuAnchor();
    if (!anchor || !anchor.visible) { menu.group.visible = false; return; }
    menu.group.visible = true;
    anchor.updateWorldMatrix(true, false);
    const isHand = xr.left?.isHand ?? false;
    menu.group.matrixAutoUpdate = false;
    menu.group.matrix.multiplyMatrices(anchor.matrixWorld, isHand ? menuOffsetHand : menuOffsetGrip);
    menu.group.matrixWorldNeedsUpdate = true;
  };

  // --- Enter VR
  const sessionInit = { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] };
  const vrButton = VRButton.createButton(renderer, sessionInit);
  document.body.appendChild(vrButton);
  vrButton.addEventListener('click', () => sfx.unlock());
  renderer.xr.addEventListener('sessionstart', () => {
    overlay.classList.add('hidden');
    crosshair.style.display = 'none';
    spellHud.style.display = 'none';
    camera.rotation.set(0, 0, 0);
    camera.position.set(0, 0, 0);
    document.exitPointerLock?.();
  });
  renderer.xr.addEventListener('sessionend', () => {
    overlay.classList.remove('hidden');
    camera.position.set(0, 1.6, 0);
  });

  // --- Desktop / flat-browser controls, handy for testing without a headset
  const keys = new Set<string>();
  let yaw = 0;
  let pitch = 0;
  let desktopActive = false;
  renderer.domElement.addEventListener('click', () => {
    if (renderer.xr.isPresenting) return;
    sfx.unlock();
    renderer.domElement.requestPointerLock?.();
  });
  document.addEventListener('pointerlockchange', () => {
    desktopActive = document.pointerLockElement === renderer.domElement;
    overlay.classList.toggle('hidden', desktopActive);
    crosshair.style.display = desktopActive ? 'block' : 'none';
    spellHud.style.display = desktopActive ? 'block' : 'none';
  });
  document.addEventListener('mousemove', (e) => {
    if (!desktopActive) return;
    yaw -= e.movementX * 0.0025;
    pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0025, -1.4, 1.4);
  });
  const desktopAim = (): Aim => {
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    const origin = camera.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 0.5).add(new THREE.Vector3(0, -0.15, 0));
    return { origin, dir };
  };
  document.addEventListener('mousedown', (e) => { if (desktopActive && e.button === 0) spells.begin(desktopAim()); });
  document.addEventListener('mouseup', (e) => { if (desktopActive && e.button === 0) spells.end(); });
  document.addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code === 'Digit1') selectSpell(0);
    if (e.code === 'Digit2') selectSpell(1);
    if (e.code === 'Digit3') selectSpell(2);
    if (e.code === 'KeyR') restore();
  });
  document.addEventListener('keyup', (e) => keys.delete(e.code));
  const desktopMove = (dt: number) => {
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    const f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const r = new THREE.Vector3(-f.z, 0, f.x);
    const v = new THREE.Vector3();
    if (keys.has('KeyW')) v.add(f);
    if (keys.has('KeyS')) v.sub(f);
    if (keys.has('KeyD')) v.add(r);
    if (keys.has('KeyA')) v.sub(r);
    if (v.lengthSq() > 0) player.position.addScaledVector(v.normalize(), 4 * dt);
  };

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  selectSpell(0);
  // start facing the cottages, a few steps back from the main one
  player.position.set(0, 0, 1.5);

  // --- Main loop
  let last = performance.now();
  let elapsed = 0;
  renderer.setAnimationLoop((now: number) => {
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
    last = now;
    elapsed += dt;
    const inVR = renderer.xr.isPresenting;

    if (inVR) {
      xr.update(dt);
      placeMenu();
      menu.touch(xr.pokeTip());
    } else if (desktopActive) {
      desktopMove(dt);
    }
    const aim = inVR ? xr.aim() : desktopActive ? desktopAim() : null;
    spells.update(dt, aim);
    physics.step(dt);
    particles.update(dt);
    waves.update(dt);
    world.update(elapsed);
    // gentle pulse on the casting crystal
    xr.crystal.scale.setScalar(1 + Math.sin(elapsed * 6) * 0.12);
    renderer.render(scene, camera);
  });

  statusEl.textContent = navigator.xr ? 'Ready.' : 'Ready. (This browser has no WebXR, so you can play in desktop mode.)';
  if (import.meta.env.DEV) Object.assign(window, { __game: { scene, physics, spells, camera, player, renderer } });
}

start().catch((err) => {
  console.error(err);
  statusEl.textContent = `Something went wrong while loading: ${err?.message ?? err}`;
});
