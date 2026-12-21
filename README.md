# Staffcraft VR

A small wizard sandbox for the Meta Quest (built for the Quest 3S) that runs in the Quest browser with WebXR. You stand in a meadow with a staff and tear a stone village apart with spells: cottages, a watchtower, a wall and standing stones that shatter into rubble. Inspired by the idea of browser wizard games like Small Magic, with its own code, art and name.

**Play:** open the GitHub Pages link for this repo in the Quest browser and press **Enter VR**. On a computer it also runs in desktop mode for quick testing.

## Spells

Each spell is a gem on the gauntlet on your left forearm. Touch a gem with your right index finger (or the tip of the right controller) to select it. The silver stud at the elbow end rebuilds everything.

| Spell | What it does |
|---|---|
| Firebolt | A fast bolt that explodes and shatters stone |
| Force Push | A shockwave in a cone. With bare hands you can also shove an open palm forward, with any spell selected |
| Levitate | Hold to lift a stone, swing and let go to throw it. Thrown stones shatter on impact |
| Cleave | A flying slash that cuts every stone in its plane in two. Tilt your hand to angle the cut |
| Chain Lightning | Strikes where you point, then arcs from stone to stone |
| Starbeam | Hold to charge, then sweep a continuous beam |
| Singularity | An orb that drags everything nearby into a swirl, then bursts |
| Meteor | Calls a meteor down on the spot you point at |

A laser and a target reticle show exactly where the casting hand is pointing.

## Controls

| | Controllers | Hands | Desktop |
|---|---|---|---|
| Cast | Right trigger (hold for Levitate and Starbeam) | Right-hand pinch | Left click |
| Pick a spell | Touch a gauntlet gem, or **X / Y** to cycle | Touch a gauntlet gem | 1 to 8, or mouse wheel |
| Walk | Left stick (click it to sprint) | | WASD, Shift to sprint |
| Turn | Right stick, smooth | Turn your body | Mouse |
| Jump | **A** | | Space |
| Glide to a spot | Hold left trigger, aim, release | Hold a left-hand pinch, aim, release | |
| Push or pull a levitated stone | Right stick forward / back | | E / Q |
| Rebuild everything | **B**, or the gauntlet stud | The gauntlet stud | R |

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
| `src/physics.ts` | Rapier world, building the village, shattering, forces, the player capsule |
| `src/spells.ts` | The eight spells |
| `src/effects.ts` | Particles, beams and lightning, explosions, scorch marks, sound |
| `src/aim.ts` | Aiming laser and reticle |
| `src/gauntlet.ts` | The spell gauntlet on the left forearm |
| `src/locomotion.ts` | Smooth walking, turning, jumping, gliding |
| `src/xrInput.ts` | Controllers, hand tracking, staff, teleport arc, palm-push gesture |

## Tuning notes

Values that are first guesses until tried on a headset: where the gauntlet sits behind the left controller (`GRIP_TO_GAUNTLET` in `xrInput.ts`), walk and turn speeds (`locomotion.ts`), the fragment limit and the impact force that shatters a stone (`MAX_FRAGS`, `BREAK_ACCEL` in `physics.ts`), the palm-push speed threshold (`xrInput.ts`), and grass blade count (`world.ts`).

## Ideas for next versions

- A boss to fight
- Online 1v1 duels over WebRTC
- Casting by drawing shapes with a fingertip
