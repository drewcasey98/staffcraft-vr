# Staffcraft VR

A wizard game for the Meta Quest (built for the Quest 3S) that runs in the Quest browser with WebXR. You arrive at the gate of Emberfall, a walled village under snow-capped mountains, with ten powers on your gauntlet. Every building, wall, tree and mountain can be destroyed, and three game modes send golems, a rival mage and a colossus against you.

Inspired by the idea of browser wizard games like Small Magic, with its own code, art and name.

**Play:** open the GitHub Pages link for this repo in the Quest browser and press **Enter VR**. On a computer it also runs in desktop mode.

## Game modes

Open the menu with **Y**, or by touching the silver stud on the gauntlet.

| Mode | What happens |
|---|---|
| Free Play | The village is yours. Nothing fights back. |
| Golem Siege | Waves of stone golems dig out of the ground and march on you. A brute joins every third wave and a colossus every fifth. Your best score is kept. |
| Rival Duel | Three rounds against another mage who blinks, fires hex bolts, calls down fire and summons golems. |
| Colossus | One stone giant, taller than the chapel. It walks through buildings, slams the ground and throws boulders. |

## Powers

Each power is a gem on the gauntlet on your left forearm. Touch a gem with your right index finger (or the tip of the right controller) to select it.

| Power | What it does |
|---|---|
| Blaze | Tap for a firebolt. Hold to charge a great fireball that levels a house and leaves a crater. |
| Repulse | Tap for a force wave. Hold for a shockwave dome that throws everything around you outward and sends enemy bolts back. With bare hands, shoving an open palm forward also casts the wave. |
| Grasp | Hold to tear a chunk of a building loose and lift it, swing, and let go to hurl it. |
| Cleave | Hold and draw a line with your hand. Everything in that plane is cut, out to the horizon: buildings slide apart, trees fall, clouds part and mountains split. A quick tap gives a wide slash in the plane of your hand. |
| Stormcall | Lightning from the sky where you point. Hold for a storm. |
| Starbeam | Hold to charge, release to fire a beam that goes through everything. Sweep it. |
| Singularity | A black orb that tears buildings off the ground into a swirl, then bursts. |
| Meteor | The sky turns red and a burning mountain comes down on the spot you point at. |
| Glacier | A line of ice spikes erupts toward your target and freezes enemies. |
| Stasis | Time stops for everything except you. Set things up, then let it go. |

## Controls

| | Controllers | Hands | Desktop |
|---|---|---|---|
| Cast | Right trigger (tap or hold) | Right-hand pinch | Left click |
| Pick a power | Touch a gauntlet gem, or **X** next and **B** previous | Touch a gauntlet gem | 1 to 0, or mouse wheel |
| Menu and game modes | **Y**, or the gauntlet stud | The gauntlet stud | M or Tab |
| Walk | Left stick (click it to sprint) | | WASD, Shift to sprint |
| Turn | Right stick (smooth, or snap from the menu) | Turn your body | Mouse |
| Jump | **A** | | Space |
| Glide to a spot | Hold left trigger, aim, release | Hold a left-hand pinch, aim, release | |
| Push or pull what Grasp holds | Right stick forward or back | | E / Q |
| Rebuild the village | From the menu | From the menu | R |

## Develop

```bash
npm install
npm run dev                 # http://localhost:5173 (desktop mode)
npm run dev -- --mode https # self-signed HTTPS on your LAN, open https://<your-pc-ip>:5173 on the Quest
npm run build               # static site in dist/
```

WebXR needs HTTPS (or localhost). Every push to `main` builds and deploys to GitHub Pages through `.github/workflows/deploy.yml`.

You can also debug on the headset: plug the Quest into your PC, enable USB debugging, and open `chrome://inspect` in desktop Chrome.

## How it's built

- **Three.js** (WebGL2) for rendering, because the Quest browser can't yet render WebGPU into a WebXR session.
- **Rapier** (WASM) for physics.
- The whole village is about 2,500 "pieces" (textured boxes) drawn as one `InstancedMesh` with one material and a texture atlas painted in code. A piece is a fixed body until something hits it or the pieces holding it up are gone, so a standing village costs nothing and a cut wall brings down what rested on it.
- Cleave splits pieces along the cut plane; mountains, trees and clouds are split with clipping planes instead of re-meshing.
- The ground is a height field, so big blasts dig real craters.
- Enemies are built from the same pieces, moved as kinematic bodies, so they shove rubble and walk through walls.
- A physics time budget keeps the frame rate up on the headset: when too much is moving at once, the oldest rubble crumbles to dust.
- No model or texture files: everything is generated in code, and sound is synthesized with Web Audio.

| File | What it does |
|---|---|
| `src/main.ts` | Renderer, game loop, quality levels, desktop controls |
| `src/atlas.ts` | The texture atlas and the shared piece material |
| `src/pieces.ts` | Rapier world, pieces, support and collapse, fracture, cutting, forces, the player capsule |
| `src/village.ts` | The village: cottages, inn, chapel, barn, smithy, windmill, watchtower, gate and walls, props |
| `src/terrain.ts` | Height-field ground, roads, grass, craters and scorch marks |
| `src/world.ts` | Sky, lighting, mountains, clouds, trees |
| `src/slice.ts` | Cutting scenery with clipping planes, and the Cleave wedge |
| `src/stage.ts` | Shared services: time (hit-stop, slow motion), blasts, cleaves, targets |
| `src/spells.ts` | The ten powers |
| `src/enemies.ts` | Golems, the Colossus, the Rival, their projectiles |
| `src/game.ts` | Game modes, health, waves, scoring |
| `src/ui.ts` | The in-world menu, banners and the damage vignette |
| `src/effects.ts` | Particles, beams and lightning, explosions, domes, debris, sound |
| `src/aim.ts` | Aiming laser and reticle |
| `src/gauntlet.ts` | The gauntlet on the left forearm |
| `src/locomotion.ts` | Smooth walking, turning, jumping, gliding |
| `src/xrInput.ts` | Controllers, hand tracking, staff, teleport arc, palm-push gesture |

## Tuning notes

Values that are guesses until tried on a headset: where the gauntlet sits behind the left controller (`GRIP_TO_GAUNTLET` in `xrInput.ts`), the palm-push speed threshold (`xrInput.ts`), the physics budget and the cap on moving pieces (`budgetMs` in `pieces.ts`, `QUALITY` in `main.ts`), and enemy health and damage (`enemies.ts`, `game.ts`).

## Ideas for next versions

- Online 1v1 duels over WebRTC
- More places to fight: a castle, a harbour
- Casting by drawing shapes with a fingertip
