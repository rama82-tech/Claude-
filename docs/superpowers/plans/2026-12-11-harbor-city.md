# Harbor City Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build *Harbor City*, an original GTA-style open-world crime sandbox that runs in the browser as a static build, in four playable slices.

**Architecture:** A Vite + three.js app. A seeded pure-JS generator makes the city layout; chunked meshes render it; Jolt (WASM) simulates cars, characters and bullets; Recast (WASM) bakes a navmesh for pedestrians and police on foot; cars follow a road graph. Game logic (wanted level, missions, pedestrian state, spawn tables) is pure JS so it can be unit-tested in Node without a GPU.

**Tech Stack:** three ^0.187, vite ^8, vitest, jolt-physics ^1.1, @recast-navigation/core + three + generators ^0.44, fastnoise-lite ^1.1, meshoptimizer ^1.3, Effekseer WebGL runtime 1.80.8 (vendored from the official release zip `https://github.com/effekseer/Effekseer/releases/download/1808/EffekseerForWebGL1.80.8.zip`), playwright-core with `/opt/pw-browsers/chromium` for smoke tests.

**Spec:** `docs/superpowers/specs/2026-12-11-open-city-game-design.md`

## Global Constraints

- Browser only, WebGL2 via three.js. No multiplayer, no native code, no server.
- Output is a static `dist/` from `npm run build`. No runtime CDN dependencies; everything ships in the build.
- All art made in code (procedural geometry, canvas/shader textures). No purchased or AI-generated assets.
- Original game: no Rockstar names, logos, maps, likenesses, music or assets. Violence is stylised, no gore.
- City about 2 km by 2 km (`size = 2000` m), generated from a numeric seed.
- Wanted level 1 to 5 stars. 3 car types (sedan, sports, truck). Weapons: pistol, SMG, shotgun, grenade. 3 to 5 missions.
- Targets: 60 fps on a decent laptop GPU, 30+ fps on integrated graphics. Real-GPU fps cannot be verified here; headless frame time only catches relative regressions, and the final report must say so.
- Work on branch `claude/festive-maxwell-r24up8`; commit after every task; push after every slice.
- Effekseer effect files are binary (editor-made). The sprite-particle system must implement every effect on its own; Effekseer only adds sample-pack effects where one fits.

## Shared Interfaces (every task may rely on these; Task 1 and Task 3 create them)

```js
// src/types.js (JSDoc typedefs only, no runtime code)
/** @typedef {{x:number,y:number,z:number}} Vec3 */
/** @typedef {{id:number,x:number,z:number}} RoadNode */
/** @typedef {{a:number,b:number,width:number,arterial:boolean}} RoadEdge */
/** @typedef {{id:number,x:number,z:number,w:number,d:number,district:'downtown'|'residential'|'industrial'|'harbour'|'park'}} Block */
/** @typedef {{id:number,block:number,x:number,z:number,w:number,d:number,h:number,style:'house'|'apartment'|'tower'|'warehouse'}} Building */
/** @typedef {{seed:number,size:number,waterLevel:number,roadNodes:RoadNode[],roadEdges:RoadEdge[],blocks:Block[],buildings:Building[],heightAt:(x:number,z:number)=>number}} CityLayout */
// src/engine/events.js
//   class EventBus { on(type:string, fn:(payload:any)=>void):()=>void; emit(type:string, payload?:any):void }
//   Event types: 'crime' {type:'assault'|'killPed'|'carTheft'|'explosion'|'killCop', witnessed:boolean, pos:Vec3}, 'kill' {victimKind, by}, 'wantedChanged' {stars:number}, 'playerDied', 'missionChanged' {id:string,stage:number}
// src/game/context.js
//   GameContext = { renderer, scene, camera, layout:CityLayout, physics:PhysicsWorld, input:Input, fx:FxSystem, nav:NavService|null, events:EventBus, entities:Set<Entity>, player:Player|null }
//   Entity = { id:number, kind:'player'|'ped'|'car'|'cop', pos():Vec3, health:Health, update(dt:number, ctx:GameContext):void, dispose():void }
//   Health = { hp:number, max:number, dead:boolean, damage(n:number):void }
```

Debug hook (Task 1, extended by later tasks): `window.__game = { ready:boolean, ctx:GameContext, teleport(x:number,z:number):void, setWanted(n:number):void, ... }`. Smoke tests drive the game only through this hook and simulated keys.

## Review Focus

1. No WebGL2 or WASM fails to load: show a readable message in `#fatal`, not a blank page (Task 1).
2. Tab hidden then shown: first frame has a huge `dt`; clamp to 0.1 s so physics doesn't explode (Task 1).
3. `?seed=` missing, empty or non-numeric: fall back to default seed 1337 (Task 2).
4. Player falls through the world, spawns inside a building, or walks into deep water: respawn at the last safe point (Task 8).
5. Car flipped on its roof, or in water: player can still exit; the car does not trap them (Task 9). Pointer lock lost (Esc / alt-tab): game pauses (Task 7).

---

## Slice 1: Walk and drive

### Task 1: Project scaffold, game loop, fatal-error screen

**Files:**
- Create: `package.json`, `vite.config.js`, `index.html`, `.gitignore`, `src/main.js`, `src/engine/loop.js`, `src/engine/events.js`, `src/engine/fatal.js`, `src/types.js`, `tests/loop.test.js`, `tests/smoke/harness.mjs`, `tests/smoke/boot.test.mjs`
- Scripts: `dev`, `build`, `preview`, `test` (vitest), `test:smoke` (`node --test tests/smoke`)

**Interfaces:**
- Produces: `clampDt(dt:number):number` (returns `min(max(dt,0),0.1)`); `startLoop(update:(dt:number)=>void):{stop():void}`; `showFatal(message:string):void` (fills and unhides `#fatal`); `EventBus` as in Shared Interfaces; `openGame(query?:string):Promise<{page, errors:string[], close():Promise<void>}>` in the harness (serves `dist/` via `vite preview`, launches playwright-core with `executablePath:'/opt/pw-browsers/chromium'`, args `--no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader`, collects `console.error` and `pageerror`).

- [ ] **Step 1: Write failing tests.** `tests/loop.test.js`: `clampDt(5)===0.1`, `clampDt(-1)===0`, `clampDt(0.016)===0.016`; `EventBus.emit` calls handlers in order and the returned unsubscribe stops further calls. `tests/smoke/boot.test.mjs`: `openGame()` then `await page.waitForFunction(()=>window.__game?.ready===true)` and `errors` is empty; `openGame('?fail=wasm')` then `#fatal` is visible and its text is non-empty.
- [ ] **Step 2: Run** `npx vitest run tests/loop.test.js` → FAIL (modules missing).
- [ ] **Step 3: Implement** the files above. `main.js` checks for WebGL2 (`canvas.getContext('webgl2')`) and `?fail=wasm` and calls `showFatal`; otherwise creates the renderer, a blank scene, starts the loop, sets `window.__game.ready=true`. The loop pauses updates when `document.hidden` and always passes `clampDt` output.
- [ ] **Step 4: Run** `npx vitest run && npm run build && npm run test:smoke` → all PASS.
- [ ] **Step 5: Commit** `feat: project scaffold, game loop, fatal error screen`.

### Task 2: Seeded RNG and noise

**Files:**
- Create: `src/world/noise.js`, `src/world/seed.js`, `tests/noise.test.js`

**Interfaces:**
- Produces: `mulberry32(seed:number):()=>number` (floats in [0,1)); `createNoise(seed:number):{ height(x:number,z:number):number, density(x:number,z:number):number }` using `fastnoise-lite`, both returning values in [0,1]; `parseSeed(search:string):number` (reads `seed` from a query string, default `1337`, accepts only finite integers).

- [ ] **Step 1: Write failing tests.** Same seed gives identical first 5 `mulberry32` values; different seeds differ. `createNoise(1).height(10,20)` equals itself across two instances and differs from `createNoise(2)`; 1,000 sampled values all within [0,1]. `parseSeed('?seed=42')===42`, `parseSeed('')===1337`, `parseSeed('?seed=abc')===1337`, `parseSeed('?seed=')===1337`, `parseSeed('?seed=1e9')===1337`.
- [ ] **Step 2: Run** `npx vitest run tests/noise.test.js` → FAIL.
- [ ] **Step 3: Implement** with FastNoiseLite OpenSimplex2 for `height` (frequency about 0.0015, 4 octaves of FBm) and Cellular or Perlin for `density`; rescale from [-1,1] to [0,1] and clamp.
- [ ] **Step 4: Run** the same command → PASS. Wire `parseSeed(location.search)` into `main.js`.
- [ ] **Step 5: Commit** `feat: seeded rng and noise`.

### Task 3: City layout generator (pure)

**Files:**
- Create: `src/world/cityGen.js`, `src/world/roadGraph.js`, `tests/cityGen.test.js`

**Interfaces:**
- Consumes: `createNoise`, `mulberry32` (Task 2).
- Produces: `generateCity(seed:number, opts?:{size?:number}):CityLayout` (default `size=2000`); `roadGraph.js`: `buildAdjacency(layout):Map<number,{to:number,len:number}[]>`, `nearestNode(layout, x:number, z:number):RoadNode`, `findRoute(layout, from:Vec3, to:Vec3):Vec3[]` (A* over the road graph; returns `[]` if unreachable).

- [ ] **Step 1: Write failing tests** (use `size=600` for speed except one 2000 test): same seed → `JSON.stringify` of everything except `heightAt` is identical, and `heightAt` agrees on 50 sampled points; seeds 1 and 2 differ; every building lies fully inside `[-size/2,size/2]` and above `waterLevel` at its centre; no building AABB overlaps a road edge's rectangle (edge width included); no two buildings overlap; every `Building.block` references an existing block; all road nodes reachable from node 0 (BFS); building `h` within style ranges (house 4–9, apartment 12–35, warehouse 6–12, tower 60–200 m) and towers only in `downtown`; `findRoute` between two far nodes returns a polyline whose consecutive points lie on edges; `findRoute` to a point in water returns `[]` or snaps to the nearest node (choose snapping and test it).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** A regular street grid (block pitch about 80 m, arterial every 4th street, width 14 m vs 8 m) bent slightly by noise; terrain flattened to a plateau across the city and raised into hills outside; water along one edge with a harbour district there; districts assigned by distance from centre plus `density`; buildings placed per block with setbacks from the road; parks have no buildings.
- [ ] **Step 4: Run** → PASS; also log the building count for the 2000 city (must be 2,000–12,000).
- [ ] **Step 5: Commit** `feat: procedural city layout and road graph`.

### Task 4: Chunk streaming, terrain and roads

**Files:**
- Create: `src/world/chunks.js`, `src/world/terrainMesh.js`, `src/world/roadMesh.js`, `src/world/materials.js`, `tests/chunks.test.js`, `tests/smoke/world.test.mjs`

**Interfaces:**
- Consumes: `CityLayout`.
- Produces: `chunkKey(x:number,z:number,chunkSize:number):string` (`"cx,cz"`); `chunksAround(x:number,z:number,radius:number,chunkSize:number):string[]`; `class ChunkManager { constructor(ctx:GameContext, opts:{chunkSize:number, radius:number}); update(pos:Vec3):void; readonly loaded:Map<string,THREE.Group> }` where each chunk group is built by `buildTerrainChunk(layout,cx,cz,chunkSize):THREE.Mesh`, `buildRoadChunk(layout,cx,cz,chunkSize):THREE.Mesh`; `getMaterial(name:'asphalt'|'sidewalk'|'grass'|'sand'|'concrete'|'glass'|'brick'|'water'):THREE.Material` (canvas-generated textures, cached). Default `chunkSize=128`.

- [ ] **Step 1: Write failing tests.** `chunkKey(0,0,128)==="0,0"`, `chunkKey(-1,-1,128)==="-1,-1"`, `chunkKey(127.9,128,128)==="0,1"`; `chunksAround(0,0,1,128)` has 9 unique keys. Smoke: after `ready`, `Object.keys(__game.ctx...)` is not exposed, so the hook adds `__game.loadedChunks():number`; assert it is ≥ 9 and, after `teleport(800,0)` plus 2 s, still ≤ `(2*radius+1)^2` and includes the chunk at the new position.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `ChunkManager.update` loads missing chunks (at most 2 per frame) and disposes ones outside `radius+1`. Terrain chunk is a 33×33 vertex grid from `heightAt`; roads are flat quads from edges inside the chunk drawn slightly above terrain; sidewalks are a strip either side.
- [ ] **Step 4: Run** `npx vitest run && npm run build && npm run test:smoke` → PASS. Take a screenshot with the harness to `tests/smoke/out/world.png` and look at it.
- [ ] **Step 5: Commit** `feat: chunked terrain and roads`.

### Task 5: Buildings, sky and lighting

**Files:**
- Create: `src/world/buildingMesh.js`, `src/engine/sky.js`, `tests/buildingMesh.test.js`
- Modify: `src/world/chunks.js`

**Interfaces:**
- Consumes: `Building`, `getMaterial`.
- Produces: `buildBuildingChunk(layout,cx,cz,chunkSize):THREE.Group` (one `InstancedMesh` per style; per-instance scale from `w,h,d`, window texture from `getMaterial('glass'|'brick'|'concrete')`); `bucketBuildings(buildings:Building[],chunkSize:number):Map<string,Building[]>` (by centre); `class Sky { constructor(scene, renderer); setTimeOfDay(hours:number):void; update(dt:number):void }` (sun light and `three/examples` Sky shader; default 14:00; one in-game day = 20 real minutes).

- [ ] **Step 1: Write failing tests.** `bucketBuildings` puts a building at (130,5) in `"1,0"` and every input building in exactly one bucket (count preserved over a generated 600 m city).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** and add buildings to `ChunkManager` chunk groups; shadows cast by the sun only for chunks within 1 chunk of the camera.
- [ ] **Step 4: Run** `npx vitest run && npm run build && npm run test:smoke`; screenshot at `tests/smoke/out/city.png`, check downtown towers and sky are visible.
- [ ] **Step 5: Commit** `feat: instanced buildings, sky and lighting`.

### Task 6: Physics world and static colliders

**Files:**
- Create: `src/physics/world.js`, `src/physics/colliders.js`, `tests/physics.test.js`

**Interfaces:**
- Produces: `initPhysics():Promise<PhysicsWorld>` (imports the WASM-embedded build, `jolt-physics/wasm-compat`; confirm the export path in `node_modules/jolt-physics/package.json`); `PhysicsWorld { jolt, step(dt:number):void` (fixed 1/60 s sub-steps, at most 5 per call), `addStaticBox(center:Vec3, half:Vec3):number`, `addStaticHeightfield(x0:number,z0:number,size:number,samples:Float32Array,n:number):number`, `addDynamicBox(center:Vec3, half:Vec3, mass:number):number`, `positionOf(bodyId:number):Vec3`, `raycast(origin:Vec3, dir:Vec3, maxDist:number):{bodyId:number, point:Vec3, distance:number}|null`, `removeBody(id:number):void }`; `addChunkColliders(physics, layout, cx, cz, chunkSize):number[]` (ids; one box per building, one heightfield per chunk) and `ChunkManager` removes them on unload.

- [ ] **Step 1: Write failing tests** (vitest, Node): a dynamic box dropped from y=5 onto a static box top at y=0 rests within 0.05 m of y=0.5 (its half-height) after 3 s of `step`; `raycast` straight down from y=10 hits the ground at distance ≈10; `raycast` into empty sky returns `null`; `addChunkColliders` for chunk (0,0) of a 600 m city returns one id per building in the chunk plus 1.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the wrapper; keep all Jolt-specific calls (including `Jolt.destroy`) inside `src/physics/`.
- [ ] **Step 4: Run** `npx vitest run` → PASS; `main.js` shows `showFatal` if `initPhysics` rejects.
- [ ] **Step 5: Commit** `feat: jolt physics world and chunk colliders`.

### Task 7: Input and camera rig

**Files:**
- Create: `src/engine/input.js`, `src/engine/cameraRig.js`, `tests/cameraRig.test.js`

**Interfaces:**
- Produces: `class Input { constructor(canvas); held(code:string):boolean; pressed(code:string):boolean` (true for one frame); `mouseDelta():{x:number,y:number}` (consumed per frame); `lookDown():boolean` (right mouse); `readonly locked:boolean`; `onLockChange(fn:(locked:boolean)=>void):void }`; `class CameraRig { constructor(camera); yaw:number; pitch:number; applyLook(dx:number,dy:number,sens?:number):void; follow(target:Vec3, dt:number, opts:{distance:number, height:number, physics?:PhysicsWorld}):void }`. Pitch is clamped to [-0.6, 1.2] rad. `follow` pulls the camera in along the boom when `physics.raycast` hits geometry between target and camera.

- [ ] **Step 1: Write failing tests.** `applyLook(0,100000)` leaves pitch within bounds; `applyLook(100,0)` changes yaw and leaves pitch; `follow` with a fake `physics.raycast` returning distance 1.5 puts the camera ≤ 1.5 m from the target; with `null` it sits at the full `distance`.
- [ ] **Step 2: Run** `npx vitest run tests/cameraRig.test.js` → FAIL.
- [ ] **Step 3: Implement.** Click the canvas to request pointer lock; when lock is lost (Esc, alt-tab) `main.js` pauses the game and shows a "Click to resume" overlay.
- [ ] **Step 4: Run** → PASS; smoke test: after `ready`, dispatching `pointerlockchange` with no lock element sets `__game.paused===true`.
- [ ] **Step 5: Commit** `feat: input and third-person camera rig`.

### Task 8: Player character on foot

**Files:**
- Create: `src/entities/player.js`, `src/entities/humanoid.js`, `src/entities/spawn.js`, `tests/spawn.test.js`, `tests/smoke/walk.test.mjs`

**Interfaces:**
- Consumes: `Input`, `CameraRig`, `PhysicsWorld`, `ChunkManager`.
- Produces: `buildHumanoid(opts:{shirt:number,pants:number,skin:number}):{root:THREE.Object3D, mixer:THREE.AnimationMixer, play(name:'idle'|'walk'|'run'|'aim'|'drive'|'death'):void}` (skinned or jointed mesh built in code; clips made with `AnimationClip` keyframes); `class Player implements Entity { constructor(ctx, spawn:Vec3); pos():Vec3; velocity:Vec3; onFoot:boolean; vehicle:Vehicle|null }` with a capsule (radius 0.35 m, height 1.8 m), walk 1.8 m/s, run 4.5 m/s, sprint 7 m/s (Shift), jump height 1.0 m (Space); `findSafeSpawn(layout:CityLayout, rand:()=>number):Vec3` (on a sidewalk strip, not inside any building footprint, above `waterLevel+0.5`); `class SafePointTracker { record(pos:Vec3, grounded:boolean):void; last():Vec3 }` records a point every 2 s while grounded and not in water.

- [ ] **Step 1: Write failing tests.** `findSafeSpawn` over 200 random seeds' layouts (size 600): result is outside every building AABB (with 1 m margin) and above water. `SafePointTracker`: records only when `grounded`, `last()` returns the latest recorded point, ignores points below `waterLevel`. Smoke (`walk.test.mjs`): `teleport` to a safe spot, hold `KeyW` for 2 s via `page.keyboard.down`, assert horizontal displacement ≥ 5 m and `|y - groundY| < 0.5`; then `__game.ctx.player` is teleported to y = -50 (below the world) and within 1 s it is back above ground at the last safe point.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Use Jolt `CharacterVirtual`. Respawn rule: if `pos.y < heightAt-5`, or in water deeper than 1.5 m for 3 s, or overlapped by a building box, move to `SafePointTracker.last()` and emit nothing else. The camera follows with `distance 4.5, height 1.6`.
- [ ] **Step 4: Run** `npx vitest run && npm run build && npm run test:smoke` → PASS; screenshot `tests/smoke/out/walk.png`.
- [ ] **Step 5: Commit** `feat: third-person player with safe respawn`.

### Task 9: Vehicles and enter/exit

**Files:**
- Create: `src/entities/vehicle.js`, `src/entities/vehicleTypes.js`, `src/entities/vehicleMesh.js`, `tests/vehicle.test.js`, `tests/smoke/drive.test.mjs`

**Interfaces:**
- Consumes: `PhysicsWorld`, `Player`.
- Produces: `VEHICLE_TYPES: Record<'sedan'|'sports'|'truck',{mass:number,topSpeed:number,maxSteer:number,engineTorque:number,hp:number,color:number}>` (sedan 1300 kg / 38 m/s / hp 100; sports 1100 kg / 55 m/s / hp 80; truck 3500 kg / 30 m/s / hp 160); `class Vehicle implements Entity { constructor(ctx, type:keyof VEHICLE_TYPES, pos:Vec3, yaw:number); throttle:number; brake:number; steer:number; handbrake:boolean; speed():number; isFlipped():boolean; isInWater():boolean; wrecked:boolean; driver:Entity|null }` (Jolt wheeled vehicle controller; fallback is an arcade raycast vehicle behind the same class if the controller can't be tuned to pass the tests); `nearestEnterable(playerPos:Vec3, vehicles:Vehicle[], maxDist?:number):Vehicle|null` (default 3 m, ignores wrecked); `applyCrashDamage(v:Vehicle, impactSpeed:number):void` (damage = `max(0, impactSpeed-6) * 4`; at hp 0 sets `wrecked=true`); `exitPosition(v:Vehicle, layout:CityLayout):Vec3` (door side first, then the other side, then above the roof; never inside a building or water).

- [ ] **Step 1: Write failing tests** (vitest with real Jolt): sedan on flat ground, throttle 1 for 4 s → `speed() > 15`; then brake 1 for 5 s → `speed() < 1`; steer 1 at speed 10 for 2 s changes heading by > 0.3 rad; `applyCrashDamage(sedan, 5)` leaves hp unchanged, `(sedan, 31)` leaves hp 0 and `wrecked===true`; `nearestEnterable` returns the closer of two cars within 3 m, `null` when both are 3.5 m away, and ignores a wrecked car; a car rolled upside down (`isFlipped()`) still yields `exitPosition` not inside a building box and above `waterLevel`; a car at a water position gives an exit point on land within 15 m. Smoke (`drive.test.mjs`): teleport next to a spawned sedan, press F (enters), hold W 3 s, assert the car moved > 20 m; press F twice with a stop between (exit) and the player is on foot again within 3 m of the car.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** F toggles enter/exit; entering plays the `drive` pose and hides the player capsule; car mesh is built in code (body, cabin, 4 wheels, lights) per type; chase camera `distance 8, height 3`. Flipped (|up·worldUp| < 0.2 for 2 s) lets the player exit and press `R` to right the car; water (y < waterLevel) sets `isInWater()` and disables the engine.
- [ ] **Step 4: Run** `npx vitest run && npm run build && npm run test:smoke` → PASS; screenshot `tests/smoke/out/drive.png`.
- [ ] **Step 5: Commit** `feat: drivable vehicles`, then `git push -u origin claude/festive-maxwell-r24up8` (end of Slice 1).

## Slice 2: A living city

### Task 10: Navmesh bake and path queries

**Files:**
- Create: `src/nav/navService.js`, `src/nav/walkableGeometry.js`, `tests/nav.test.js`
- Modify: `src/main.js` (bake after the world is ready)

**Interfaces:**
- Produces: `buildWalkableGeometry(layout:CityLayout, cx:number, cz:number, chunkSize:number):{positions:Float32Array,indices:Uint32Array}` (sidewalks, crosswalk strips across roads at intersections, parks; excludes road lanes and building footprints); `class NavService { static create(layout:CityLayout, opts?:{tileSize?:number}):Promise<NavService>; findPath(from:Vec3, to:Vec3):Vec3[]` (`[]` if no path); `snap(p:Vec3):Vec3|null`; `randomPointNear(p:Vec3, radius:number, rand:()=>number):Vec3|null }` built with `@recast-navigation/generators` (`generateTiledNavMesh`) in tiles of 128 m, baked lazily per chunk.

- [ ] **Step 1: Write failing tests** (600 m city, vitest): `findPath` between two sidewalk points on different blocks returns ≥ 2 points with first within 1 m of `from` and last within 1 m of `to`; no returned point lies inside a building AABB; `snap` of a point inside a building returns a point outside it or `null`; `findPath` from a sidewalk to a point in deep water returns `[]`; baking the 600 m city takes < 4 s.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Recast init is async (`init()` from `@recast-navigation/core`); bake the tiles around the spawn first and the rest in the background without blocking frames (≤ 1 tile per frame).
- [ ] **Step 4: Run** `npx vitest run tests/nav.test.js` → PASS.
- [ ] **Step 5: Commit** `feat: recast navmesh over sidewalks`.

### Task 11: Pedestrians

**Files:**
- Create: `src/entities/pedestrian.js`, `src/entities/pedBehavior.js`, `src/entities/pedManager.js`, `tests/pedBehavior.test.js`, `tests/smoke/peds.test.mjs`

**Interfaces:**
- Consumes: `NavService`, `buildHumanoid`.
- Produces: `PED_CAPS = {low:20, medium:40, high:60}`; `pedNextState(state:'wander'|'idle'|'flee'|'dead', ev:{danger:boolean, dead:boolean, idleDone:boolean, arrived:boolean}):'wander'|'idle'|'flee'|'dead'`; `class Pedestrian implements Entity`; `class PedManager { constructor(ctx, cap:number); update(playerPos:Vec3, dt:number):void; count():number }` (spawns on the navmesh 40–120 m from the player and out of the camera frustum, despawns beyond 160 m; reacts to `crime` and gunshot events by fleeing within 25 m).

- [ ] **Step 1: Write failing tests.** `pedNextState('wander',{danger:true,...})==='flee'`; `('flee',{danger:false,arrived:true})==='wander'`; `('dead', any)==='dead'`; `('idle',{idleDone:true})==='wander'`; `dead:true` from any state → `'dead'`. Smoke: after 5 s on `ready`, `__game.pedCount()` is between 10 and `PED_CAPS.medium`; after `teleport(600,600)` and 5 s the count is still in range (peds respawned around the player).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with Recast `Crowd` agents (max 60) for steering; each ped gets random colours from a 12-colour palette.
- [ ] **Step 4: Run** `npx vitest run && npm run build && npm run test:smoke` → PASS.
- [ ] **Step 5: Commit** `feat: pedestrians on the navmesh`.

### Task 12: Traffic and carjacking

**Files:**
- Create: `src/entities/traffic.js`, `src/entities/trafficDriver.js`, `tests/trafficDriver.test.js`, `tests/smoke/traffic.test.mjs`
- Modify: `src/entities/vehicle.js` (accept `driver`), `src/entities/player.js`

**Interfaces:**
- Consumes: `buildAdjacency`, `findRoute`, `Vehicle`.
- Produces: `TRAFFIC_CAPS = {low:10, medium:20, high:30}`; `targetSpeed(limit:number, obstacleDistance:number|null, ownSpeed:number):number` (limit 14 m/s on streets, 20 on arterials; returns 0 if `obstacleDistance < 6`; ramps linearly down between 6 m and `braking distance = ownSpeed²/(2*6)+6` m); `nextWaypoint(route:Vec3[], pos:Vec3, lookahead:number):Vec3`; `class TrafficManager { constructor(ctx, cap:number); update(playerPos:Vec3, dt:number):void; count():number }` (cars drive random routes on the road graph, keep right with a 2 m lane offset, spawn out of sight 80–200 m away, despawn beyond 260 m); carjack: pressing F next to a traffic car ejects the driver (the ped flees, emits `crime {type:'carTheft', witnessed:<any ped within 20 m>}`).

- [ ] **Step 1: Write failing tests.** `targetSpeed(14,null,14)===14`; `targetSpeed(14,5,14)===0`; `targetSpeed(14,30,14)` strictly between 0 and 14 when `30 < braking distance`, else 14; `nextWaypoint` for a straight 3-point route returns a point ≥ `lookahead` ahead or the final point. Smoke: after 8 s `__game.trafficCount()` is in [5, TRAFFIC_CAPS.medium]; sampled over 10 s, no traffic car stays under 0.5 m/s while its path is clear (no deadlocks: at most 20% of cars stationary).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Obstacle check by `physics.raycast` forward 25 m; at intersections cars simply yield to any car already inside the node radius (no traffic lights).
- [ ] **Step 4: Run** `npx vitest run && npm run build && npm run test:smoke` → PASS.
- [ ] **Step 5: Commit** `feat: traffic and carjacking`, then push (end of Slice 2).

## Slice 3: Crime and consequences

### Task 13: Weapons and damage

**Files:**
- Create: `src/gameplay/weapons.js`, `src/gameplay/health.js`, `src/gameplay/shooting.js`, `tests/weapons.test.js`

**Interfaces:**
- Produces: `WEAPONS = { pistol:{damage:25,magazine:12,fireRate:4,reload:1.2,pellets:1,spread:0.01,range:80}, smg:{damage:12,magazine:30,fireRate:12,reload:1.8,pellets:1,spread:0.04,range:70}, shotgun:{damage:12,magazine:6,fireRate:1.2,reload:2.4,pellets:8,spread:0.09,range:30}, grenade:{damage:120,magazine:1,fireRate:0.8,reload:0,pellets:0,spread:0,range:25} }`; `class Weapon { constructor(kind:keyof WEAPONS); ammo:number; reserve:number; fire(now:number):boolean` (false if reloading, empty, or fired within `1/fireRate` s); `startReload(now:number):void; update(now:number):void` (finishes reload after `reload` s, moving ammo from `reserve`) }`; `createHealth(max:number):Health`; `fireHitscan(ctx:GameContext, origin:Vec3, dir:Vec3, weapon:Weapon):{hits:{entity:Entity|null,point:Vec3}[]}` (raycasts `pellets` rays with spread; applies `damage` to the hit entity's `health`; emits `kill` when it dies and `crime {type:'assault'|'killPed'|'killCop'}`).

- [ ] **Step 1: Write failing tests.** Pistol: 12 successful `fire` calls spaced 0.3 s apart, the 13th returns false (empty); `fire` twice within 0.1 s → second false; `startReload` then `update` at +1.0 s still `ammo===0`, at +1.3 s `ammo===12` and `reserve` reduced by 12; `fireHitscan` with shotgun makes 8 rays; `createHealth(50).damage(20)` → `hp===30, dead===false`; `damage(40)` more → `hp===0, dead===true`, extra damage keeps `hp===0`. Killing a `ped` entity via `fireHitscan` emits exactly one `crime {type:'killPed'}`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Keys: 1–4 pick weapon, LMB fire, RMB aim (camera shifts to over-the-shoulder, `distance 2.5`), R reload; grenade throws a Jolt dynamic sphere that explodes 2 s after landing (explosion in Task 16).
- [ ] **Step 4: Run** `npx vitest run tests/weapons.test.js` → PASS.
- [ ] **Step 5: Commit** `feat: weapons, health and hitscan`.

### Task 14: Wanted-level system (pure)

**Files:**
- Create: `src/gameplay/wanted.js`, `tests/wanted.test.js`

**Interfaces:**
- Produces: `CRIME_STARS = {assault:1, carTheft:1, killPed:2, explosion:3, killCop:4}`; `class WantedSystem { constructor(events:EventBus); readonly stars:number; readonly searchTimer:number; reportCrime(type:keyof typeof CRIME_STARS, witnessed:boolean):void; update(dt:number, copsSeePlayer:boolean):void; clear():void }`. Rules: unwitnessed crimes do nothing; a witnessed crime sets `stars = min(5, max(stars, CRIME_STARS[type]))`; a second witnessed crime within 30 s of the previous one while `stars > 0` adds +1 (cap 5); whenever `stars > 0` and `copsSeePlayer` the `searchTimer` resets to `10 + 5*stars` s; when no cop sees the player it counts down; at 0 `stars` becomes 0 and emits `wantedChanged {stars:0}`. Subscribes to `crime` events itself. Emits `wantedChanged` on every change.

- [ ] **Step 1: Write failing tests.** unwitnessed `killPed` → 0 stars; witnessed `assault` → 1; then witnessed `killPed` at +5 s → 3 (max(1,2)=2, +1 for repeat); witnessed `explosion` from 0 → 3; witnessed `killCop` then four more witnessed crimes within 30 s → capped at 5; at 3 stars with no cop seeing for 24.9 s → still 3, at 25.1 s → 0 and a `wantedChanged {stars:0}` event; a cop seeing the player at 20 s resets the timer to 25; `clear()` → 0.
- [ ] **Step 2: Run** `npx vitest run tests/wanted.test.js` → FAIL.
- [ ] **Step 3: Implement** the state machine; no three.js or DOM imports.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: wanted level state machine`.

### Task 15: Police

**Files:**
- Create: `src/entities/police.js`, `src/entities/policeManager.js`, `tests/policeManager.test.js`, `tests/smoke/police.test.mjs`
- Modify: `src/main.js` (add `__game.setWanted(n)` using `WantedSystem` and `__game.copCount()`)

**Interfaces:**
- Consumes: `NavService`, `Vehicle`, `WantedSystem`, `Weapon`.
- Produces: `policeTargets(stars:number):{foot:number,cars:number,roadblocks:number}` = `0:{0,0,0} 1:{2,0,0} 2:{3,1,0} 3:{4,2,0} 4:{5,3,1} 5:{6,4,2}`; `class Cop implements Entity` (on foot: path to the player via `NavService`, stop at 12 m and shoot with a pistol; hp 60); `class PoliceManager { constructor(ctx, wanted:WantedSystem); update(dt:number):void; copsSeePlayer():boolean }` (spawns out of sight 120–200 m away, cop cars drive the road graph toward the player and ram, then cops exit within 20 m; roadblocks are two parked cars across a road node 150 m ahead of the player's heading; despawns all when `stars===0` after 10 s; killing a cop reports `killCop`). `copsSeePlayer` is a Jolt raycast from each cop within 60 m to the player.

- [ ] **Step 1: Write failing tests.** `policeTargets` returns exactly the table for 0–5 and clamps `6→stars 5`, `-1→0`. Manager with a fake wanted at 3 stars and stubbed spawns requests 4 foot + 2 cars; dropping to 1 star does not spawn more and despawns surplus only when out of sight. Smoke: `setWanted(3)`; within 20 s `copCount() >= 4` and at least one cop is within 80 m; `setWanted(0)` → after 15 s `copCount()===0`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx vitest run && npm run build && npm run test:smoke` → PASS.
- [ ] **Step 5: Commit** `feat: police response`.

### Task 16: Effects and explosions

**Files:**
- Create: `src/fx/fxSystem.js`, `src/fx/spriteFx.js`, `src/fx/effekseerFx.js`, `src/gameplay/explosion.js`, `scripts/fetch-effekseer.sh`, `tests/explosion.test.js`
- Modify: `src/entities/vehicle.js` (explode when wrecked by damage), `.gitignore` (not ignoring `public/vendor/effekseer/` so the build is self-contained)

**Interfaces:**
- Produces: `type FxName = 'explosion'|'muzzleFlash'|'smoke'|'sparks'|'tireMark'`; `interface FxSystem { play(name:FxName, pos:Vec3, opts?:{scale?:number,dir?:Vec3}):void; update(dt:number):void }`; `createFx(scene, renderer, camera):Promise<FxSystem>` returns `SpriteFx` plus `EffekseerFx` layered on top when `public/vendor/effekseer/effekseer.min.js` loads and a matching sample effect exists, otherwise `SpriteFx` alone and logs one `console.warn` (not an error); `explode(ctx:GameContext, pos:Vec3, radius:number, damage:number):void` (for every dynamic body and entity within `radius`: damage `damage * (1 - d/radius)`, impulse away from `pos` scaled the same way; plays `explosion`; emits `crime {type:'explosion', witnessed:true, pos}` when a ped or cop is within 30 m). `scripts/fetch-effekseer.sh` downloads the 1.80.8 zip, extracts only the runtime (`effekseer.min.js`, `effekseer.wasm`) and a few sample effects into `public/vendor/effekseer/`, and prints the licence file's name.

- [ ] **Step 1: Write failing tests.** `explode` at 0 with radius 10 and damage 100: an entity at 0 m takes 100, at 5 m takes 50, at 10.1 m takes 0; a dynamic box at 3 m gains velocity pointing away from the origin, one at 15 m stays at rest; a ped within 30 m produces exactly one `crime` event with `type:'explosion'`. `createFx` with a missing vendor folder resolves to a working `SpriteFx` (play does not throw; `update` removes particles after their lifetime).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `SpriteFx` uses one pooled `THREE.Points` or instanced billboard system (cap 2,000 particles) with additive blending and per-effect parameter tables; muzzle flash also adds a 0.05 s point light.
- [ ] **Step 4: Run** `npx vitest run && bash scripts/fetch-effekseer.sh && npm run build && npm run test:smoke` → PASS; screenshot an explosion to `tests/smoke/out/explosion.png` and look at it. If the download is blocked, the build still passes with sprites only and the final report says so.
- [ ] **Step 5: Commit** `feat: sprite fx, effekseer layer, explosions`, then push (end of Slice 3).

## Slice 4: Missions and polish

### Task 17: Missions

**Files:**
- Create: `src/gameplay/missions.js`, `src/gameplay/missionDefs.js`, `tests/missions.test.js`

**Interfaces:**
- Produces: `type Objective = {kind:'goto'|'getInVehicle'|'kill'|'escapeWanted'|'deliver', target?:Vec3, radius?:number, vehicleType?:string}`; `MISSIONS: {id:string,title:string,reward:number,stages:Objective[]}[]` with 4 missions: `"wheels"` (steal a sports car, deliver it to the harbour garage; $500), `"tail"` (follow a marked car at ≤ 40 m for 60 s, then kill the driver; $800), `"clean-getaway"` (escape a 3-star wanted level; $1000), `"dock-job"` (get a truck, deliver to downtown, survive a 4-star response; $2000); `class MissionRunner { constructor(events:EventBus, missions:typeof MISSIONS); start(id:string):void; update(state:{playerPos:Vec3, inVehicle:string|null, stars:number, killed:string[]}, dt:number):void; readonly active:{id:string,stage:number}|null; readonly cash:number; fail(reason:string):void }` (emits `missionChanged`; `playerDied` fails the active mission; cash persists across missions in memory only).

- [ ] **Step 1: Write failing tests.** `start('wheels')` → `active.stage===0`; `update` with the player in a sports car → stage 1; at the garage within `radius` → mission completes, `cash===500`, `active===null`; `playerDied` mid-mission → `active===null`, cash unchanged; `start` while another mission is active is ignored; `clean-getaway` stage completes only when `stars===0` after having been 3.
- [ ] **Step 2: Run** `npx vitest run tests/missions.test.js` → FAIL.
- [ ] **Step 3: Implement.** Mission start markers are glowing cylinders on the map; walking into one calls `start`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: missions`.

### Task 18: HUD, minimap and GPS

**Files:**
- Create: `src/ui/hud.js`, `src/ui/minimap.js`, `src/ui/styles.css`, `tests/minimap.test.js`
- Modify: `index.html` (HUD container)

**Interfaces:**
- Consumes: `findRoute`, `WantedSystem`, `MissionRunner`, `Weapon`.
- Produces: `worldToMinimap(p:Vec3, centre:Vec3, yaw:number, scale:number, sizePx:number):{x:number,y:number}` (rotating minimap, north-up flag off; scale 0.5 px/m); `class Minimap { constructor(canvas, layout:CityLayout); draw(centre:Vec3, yaw:number, markers:{pos:Vec3,kind:'player'|'cop'|'mission'|'ped'}[], route:Vec3[]):void }` (roads pre-rendered once to an offscreen canvas); `class Hud { constructor(root:HTMLElement); update(s:{hp:number,armor:number,stars:number,cash:number,weapon:string,ammo:number,reserve:number,mission:string|null,speedKmh:number|null}):void }`; wanted stars flash while `searchTimer` counts down.

- [ ] **Step 1: Write failing tests.** `worldToMinimap` of the centre is `{sizePx/2, sizePx/2}`; a point 100 m ahead (yaw 0) is 50 px above centre; a point 100 m to the right with yaw π/2 is 50 px above centre too (rotated); a point beyond the radius is still returned (clamping is done by the caller).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** with plain DOM and a 2D canvas; no UI framework; route drawn as a line from `findRoute` to the active mission marker, recomputed every 2 s.
- [ ] **Step 4: Run** `npx vitest run && npm run build && npm run test:smoke` → PASS; screenshot `tests/smoke/out/hud.png`.
- [ ] **Step 5: Commit** `feat: hud, minimap and gps`.

### Task 19: Audio, settings and pause

**Files:**
- Create: `src/engine/audio.js`, `src/ui/settings.js`, `src/ui/pauseMenu.js`, `tests/settings.test.js`

**Interfaces:**
- Produces: `engineFrequency(speed:number, topSpeed:number):number` (`40 + 160 * clamp(speed/topSpeed,0,1)` Hz); `class AudioBus { constructor(); resume():void` (call on first click); `setVolume(v:number):void; engine(speed:number, topSpeed:number, on:boolean):void; gunshot(kind:keyof typeof WEAPONS):void; explosion():void; siren(on:boolean):void }` all synthesised with WebAudio (no files); `QUALITY_PRESETS = { low:{chunkRadius:2, ped:20, traffic:10, shadows:false, pixelRatio:1}, medium:{chunkRadius:3, ped:40, traffic:20, shadows:true, pixelRatio:1}, high:{chunkRadius:4, ped:60, traffic:30, shadows:true, pixelRatio:2} }`; `loadSettings():{quality:'low'|'medium'|'high',volume:number}` / `saveSettings(s)` using `localStorage` (falls back to defaults `medium`, `0.6` when missing, malformed or storage is blocked).

- [ ] **Step 1: Write failing tests.** `engineFrequency(0,40)===40`, `(40,40)===200`, `(80,40)===200`; `loadSettings()` with empty storage, with `"{bad json"`, and with a throwing `localStorage` each return the defaults; `saveSettings` then `loadSettings` round-trips; an unknown quality string falls back to `medium`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Esc opens the pause menu (resume, quality, volume, controls list); changing quality applies live to `ChunkManager`, `PedManager`, `TrafficManager`, shadows and pixel ratio. Default quality is auto-picked once from the first 3 s of frame times (< 40 ms average → `low`).
- [ ] **Step 4: Run** `npx vitest run && npm run build && npm run test:smoke` → PASS.
- [ ] **Step 5: Commit** `feat: audio, settings and pause menu`.

### Task 20: LOD, performance budget and release

**Files:**
- Create: `src/world/lod.js`, `tests/lod.test.js`, `tests/smoke/perf.test.mjs`, `README.md`
- Modify: `src/world/chunks.js`

**Interfaces:**
- Produces: `simplifyGeometry(positions:Float32Array, indices:Uint32Array, ratio:number):{positions:Float32Array,indices:Uint32Array}` using `meshoptimizer`'s `MeshoptSimplifier` (ratio 0.25 for chunks at distance ≥ 2 chunks; `ratio=1` returns the input unchanged); smoke `perf.test.mjs` measures mean and 95th percentile frame time over 10 s in headless swiftshader and compares them with `tests/smoke/perf-baseline.json` (written on first run; later runs fail on > 50% regression). `README.md` explains how to run, controls, library credits (three.js, Jolt, Recast, FastNoiseLite, meshoptimizer, Effekseer) and licences, and says plainly which listed libraries were substituted and why.

- [ ] **Step 1: Write failing tests.** `simplifyGeometry` on a 33×33 terrain grid with ratio 0.25 returns ≤ 30% of the input triangle count and every index is < `positions.length/3`; ratio 1 returns identical arrays.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** LOD swap in `ChunkManager` (chunks ≥ 2 away use simplified terrain and building meshes; physics colliders are only built within 1 chunk).
- [ ] **Step 4: Run** the whole suite: `npx vitest run && npm run build && npm run test:smoke` → PASS; check `dist/` size and report it.
- [ ] **Step 5: Commit** `feat: lod, perf budget, readme`, then push. Run a final code review of the branch before reporting.
