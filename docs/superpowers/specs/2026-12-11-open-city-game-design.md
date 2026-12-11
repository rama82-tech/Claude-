# GSA: a GTA-style open-world game for the browser

Status: **awaiting approval** (nothing is built yet)
Date: 2026-12-11
Title: *GSA* (chosen by the user; an original game)

## Intent and why

The user asked for "a 3D game in HTML5 like GTA V" and listed a set of game-tech
libraries (The-Forge, FastNoise2, meshoptimizer, ozz-animation, Material Maker,
Recast Navigation, UnityVoxel tools, Effekseer, Terrain3D, JoltPhysics, plus the
awesome-gamedev-agent-skills repo). They want something that *feels* like a modern
open-world crime sandbox: walk around a living city, steal and drive cars, get chased by
police, shoot, blow things up. They chose the "full stack" approach (A): use as many of
the listed technologies as actually work in a browser, built in playable stages.

The real "why" (portfolio piece? fun for friends? learning?) was not stated. I assume
**a playable, impressive demo they can open from a link and show people**. Correct me if
that's wrong, because it changes how much I polish vs. add.

## Goals

1. Runs in a desktop browser from a static build: no server, no install, no account.
2. A single large procedural city (about 2 km by 2 km) with districts, roads, sidewalks,
   water, hills and a skyline, generated from a seed.
3. On foot: walk, sprint, jump, aim and shoot, enter and exit vehicles.
4. Driving: believable car handling with real physics, collisions and a few car types.
5. A living city: pedestrians on sidewalks, traffic on roads, reactions to danger.
6. A wanted level (1 to 5 stars): police on foot and in cars, chases, losing the cops.
7. Effects that sell it: explosions, muzzle flash, smoke, sparks, tire marks.
8. A small mission loop (3 to 5 missions), a minimap and a HUD.
9. Stays smooth: 60 fps on a decent laptop GPU, 30+ fps on integrated graphics.

## Non-goals

- Multiplayer, online features, accounts.
- A story, voice acting, cutscenes. Missions are short and text-driven.
- Building interiors. Buildings are solid shells.
- Mobile or touch controls. Gamepad support is a later nice-to-have.
- Save games.
- Anything near the scale or fidelity of the real GTA V.

## Anti-goals (a failure even if it "works")

- Using Rockstar names, logos, maps, character likenesses, music or assets. This is an
  original game *in the style of* the genre.
- A long loading screen, or a page that freezes while it generates the city.
- Gore. Violence stays stylised (cartoonish hit effects, no blood or dismemberment).
- A pile of libraries wired in that nobody can see doing anything.

## Constraints

- Browser only: WebGL2 (three.js). No native code.
- Every listed library is native C++ or a Godot/Unity tool, so each needs a browser
  equivalent. See the table below.
- The build environment can install from npm and download from GitHub release
  assets, but cannot reach arbitrary hosts. Everything the game needs ships in the build,
  with no runtime CDN dependencies.
- All art is made in code (procedural geometry and canvas textures). No paid or licensed
  assets. AI-generated 3D (Scenario, etc.) is not used by default: it costs credits and
  rigged characters are hard to keep consistent.

## How each listed library is used (my calls, not agreed with the user)

| Listed | Used as | Notes |
|---|---|---|
| The-Forge | **three.js** (WebGL2) renderer | The-Forge is a native renderer with no web target. three.js plays its role. |
| JoltPhysics | `jolt-physics` (official WASM port, v1.1.x) | Car physics (wheeled vehicle controller), crates, props, character body, bullets (raycasts). Fallback: arcade raycast vehicle if the WASM vehicle controller proves unstable. |
| Recast Navigation | `@recast-navigation/core, /three, /generators` (WASM) | Navmesh baked from generated sidewalk and ground geometry at load. Used for pedestrians and police on foot. Cars follow a road graph with steering instead, since navmeshes aren't for vehicles. |
| FastNoise2 | `fastnoise-lite` (JS) | FastNoise2 has no web build. FastNoiseLite is the same author's portable library with the same noise types. Drives terrain height, district density, building heights and decoration. |
| meshoptimizer | Model GLBs are simplified, quantised and compressed with meshoptimizer (EXT_meshopt_compression) at build time and decoded in the browser by its WASM decoder; LOD simplification of distant chunks at runtime | Used for the 3D models as requested. |
| ozz-animation | The real ozz-animation 0.17 runtime built to WebAssembly (emscripten) with a small C++ shim; skeleton and clips are converted offline by ozz's own `gltf2ozz` | Replaces the earlier plan to use three.js animation (changed at the user's request). Models are sampled and blended by ozz; three.js only skins and draws. |
| Effekseer | Effekseer WebGL runtime (official release zip, vendored) | Explosions, muzzle flash, smoke, sparks. Effekseer effect files are binary and made in its editor, so they can't be hand-written: the game ships its own three.js sprite-particle system for every effect, and additionally plays effects from the Effekseer sample pack (in the same release zip) where one fits. If the runtime or an effect file fails to load, the sprite system alone keeps the game working. |
| Material Maker | Textures for brick, concrete, sidewalk and roofs are exported headless from Material Maker 1.8 (`.ptex` files in `materials/`) and shipped as PNGs; canvas textures remain as a fallback | Changed at the user's request. Needs the Material Maker release plus a software Vulkan driver at export time only; outputs are committed. |
| Terrain3D | Heightmap terrain built from FastNoiseLite noise, chunked, with LOD | Terrain3D is a Godot plugin; we copy the idea (heightmap, splat blending), not the code. |
| UnityVoxel tools | Not used for the city; voxel ideas shelved | The city is road-and-building based, not voxel. Revisit only if the user wants a block-world mode. |
| awesome-gamedev-agent-skills | Reference only | Its three.js, physics-tuning, game-feel and procedural-gen notes inform the build. Not a runtime dependency. |

## Approaches considered

- **A. Full stack, built in stages (chosen by the user).** Vite + three.js plus the
  WASM libraries above, four playable slices. Closest to the request. Cost: more
  integration work, and some libraries need fallbacks.
- **B. One lightweight HTML file.** Fast and shareable, but drops most of the listed
  libraries and has shallower physics and AI.
- **C. Driving only.** Quickest to feel good, but isn't really GTA without on-foot play
  and crime.

## Design

### Project layout

```
index.html
package.json / vite.config.js
src/
  main.js            boot, game loop, state machine (loading, playing, paused)
  engine/            renderer, camera rigs, input, audio (WebAudio synth), loader
  world/             city generator (seeded), terrain, roads graph, buildings, props
  physics/           Jolt setup, vehicle, character controller, bullets
  nav/               Recast navmesh bake and crowd (pedestrians, police on foot)
  entities/          player, pedestrians, traffic cars, police, weapons
  gameplay/          wanted level, missions, minimap, HUD, damage
  fx/                Effekseer wrapper + sprite-particle fallback
public/              vendored Effekseer runtime and any exported textures
tests/               vitest (pure logic) and Playwright (smoke and screenshots)
docs/superpowers/    specs and plans
```

### World generation

A seeded generator produces: coastline and hills (noise heightmap), a road network
(main arterials plus a street grid that bends with terrain), city blocks, building
footprints with noise-driven height and style (houses, apartment blocks, towers,
warehouses), parks, a harbour with docks and a bridge. Buildings are instanced and merged
per chunk; distant chunks use simplified meshes. The world streams in chunks around the
player so load time stays short.

### Slice 1: Walk and drive

City, terrain, day/night sky, third-person character with walk, sprint, jump, and camera
that collides with buildings. Enter and exit cars with F. Car physics via Jolt, three car
types (sedan, sports car, truck), collisions with the world and props, crash damage.
Result: you can roam and drive around the whole city.

### Slice 2: A living city

Pedestrians spawn on sidewalks, walk the Recast navmesh, flee from gunfire and cars.
Traffic cars follow the road graph, obey simple lane rules, brake for obstacles, can be
carjacked. Spawn and despawn around the player to cap cost.

### Slice 3: Crime and consequences

Weapons (pistol, SMG, shotgun, grenade) with aim camera, recoil and ammo. Damage on
pedestrians, cars (can explode) and police. Wanted level 1 to 5 stars with police on foot
and in cars, roadblocks at 4 and 5 stars, a search state and escape. Effekseer effects for
explosions, muzzle flash and smoke; tire marks and sparks.

### Slice 4: Missions and polish

3 to 5 missions (deliver a car, chase a target, escape the police, a heist-style
objective), minimap with GPS route, HUD (health, armor, wanted stars, cash, weapon,
radio), pause menu, settings (quality, volume, keys), synthesised music and engine/
gunshot audio. Quality presets and a frame-time budget.

### Controls (proposal)

WASD move, mouse look, Shift sprint, Space jump / handbrake, F enter/exit vehicle,
LMB shoot, RMB aim, R reload, 1 to 4 weapons, M map, Esc pause. In a car: W/S gas and
brake, A/D steer, Space handbrake, H horn.

### Testing and verification

- `vitest` for deterministic pure logic: city generation from a seed, road graph,
  wanted-level state machine, mission state.
- Playwright (headless Chromium, already installed) for smoke tests: page loads with no
  console errors, world generates, player can move and enter a car, and screenshots at
  the end of each slice that I review before calling it done.
- Frame-time is measured in headless Chromium (software GL), so it only catches
  relative regressions. Real-GPU frame rate is not verifiable from here and I will say so.

### Delivery

Work happens on branch `claude/festive-maxwell-r24up8` in `rama82-tech/Claude-`,
committed per slice. `npm run build` produces a static `dist/` that can be hosted
anywhere. I can also publish a build as a shareable page when a slice is ready (needs the
user's go-ahead).

## Risks and fallbacks

| Risk | Fallback |
|---|---|
| Jolt WASM vehicle controller is hard to tune | Arcade raycast vehicle on top of Jolt rigid bodies |
| Recast bake is slow on a big city | Bake per chunk (tiled navmesh) and only near the player |
| Effekseer runtime fails to load or run headless | Sprite-particle fallback; effects still appear |
| Frame rate too low | Quality presets, instancing, LOD via meshoptimizer, smaller draw distance |
| Scope creep | Each slice ships playable; later slices can be cut without breaking earlier ones |

## Left to the builder

Exact tuning values (car grip, camera lag, spawn counts), road-network generation
algorithm, visual style details (palette, building materials, sky), HUD layout, mission
scripts, audio synthesis details, and file-level structure inside the folders above.
