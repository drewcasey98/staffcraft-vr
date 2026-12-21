# Staffcraft VR

A small wizard sandbox for the Meta Quest (built for the Quest 3S) that runs in the Quest browser with WebXR. You stand in a meadow with a staff and knock stone cottages apart, stone by stone, with spells. Inspired by the idea of browser wizard games like Small Magic, with its own code, art and name.

**Play:** open the GitHub Pages link for this repo in the Quest browser and press **Enter VR**. On a computer it also runs in desktop mode for quick testing.

## Spells (v0.1)

| Spell | Controllers | Hands |
|---|---|---|
| Firebolt | Right trigger throws a fire bolt that explodes on impact | Pinch with your right hand |
| Force push | Right trigger sends a shockwave in a cone | Pinch, or shove forward with an open palm (either hand, any spell) |
| Levitate | Hold right trigger on a stone to lift it, swing and release to throw | Hold a right-hand pinch |

## Controls

| | Controllers | Hands | Desktop |
|---|---|---|---|
| Aim | Right controller (staff) | Right hand ray | Mouse |
| Switch spell | Tap the wrist menu with the controller, or **A / X** | Tap the wrist menu with your right index finger | 1, 2, 3 |
| Restore cottages | Wrist menu, or **B / Y** | Wrist menu | R |
| Teleport | Hold left trigger, aim, release | Hold a left-hand pinch, aim, release | |
| Move | Left thumbstick | | WASD |
| Turn | Right thumbstick (30° snaps) | Turn your body | Mouse |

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
- **Rapier** (WASM) for physics. Every stone is a rigid body that starts asleep, so the scene costs almost nothing until you hit it.
- All stones share one `InstancedMesh`, which keeps it to one draw call.
- No models or textures: sky, grass, trees, clouds and cottages are generated in code. Sounds are synthesized with Web Audio.

| File | What it does |
|---|---|
| `src/main.ts` | Renderer, game loop, desktop controls |
| `src/world.ts` | Sky, lighting, terrain, grass, trees, clouds |
| `src/physics.ts` | Rapier world, cottage builder, explosions and pushes, Restore |
| `src/spells.ts` | Firebolt, Force push, Levitate |
| `src/xrInput.ts` | Controllers, hand tracking, staff, teleport, palm-push gesture |
| `src/wristMenu.ts` | The touch menu on the left wrist |
| `src/effects.ts` | Particles, shockwave rings, sound effects |

## Tuning notes

Values that are first guesses until tried on a headset: wrist menu offsets (`main.ts`), grass blade count (`world.ts`), palm-push speed threshold (`xrInput.ts`), and explosion and push strength (`spells.ts`).

## Ideas for next versions

- A boss to fight
- Online 1v1 duels over WebRTC
- More spells and a spell book
- Casting by drawing shapes with a fingertip
