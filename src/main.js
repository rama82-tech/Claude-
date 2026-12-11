import * as THREE from 'three';
import { startLoop } from './engine/loop.js';
import { EventBus } from './engine/events.js';
import { showFatal } from './engine/fatal.js';
import { parseSeed } from './world/seed.js';
import { generateCity } from './world/cityGen.js';
import { ChunkManager } from './world/chunks.js';
import { buildWater } from './world/water.js';
import { Sky } from './engine/sky.js';
import { Input } from './engine/input.js';
import { CameraRig } from './engine/cameraRig.js';
import { Vehicle } from './entities/vehicle.js';
import { Player } from './entities/player.js';
import { findSafeSpawn } from './entities/spawn.js';
import { mulberry32 } from './world/noise.js';
import { initPhysics } from './physics/world.js';
import { addChunkColliders } from './physics/colliders.js';
import { loadCharacterFactory } from './entities/characterModel.js';
import { preloadTextures, textureSource } from './world/textures.js';
import { PS2, PS2_HEIGHT } from './engine/style.js';
import { loadPropTemplates } from './entities/propModels.js';
import { buildPropChunk, setPropTemplates } from './world/props.js';
import { buildTerrainChunk } from './world/terrainMesh.js';
import { buildRoadChunk } from './world/roadMesh.js';
import { buildBuildingChunk } from './world/buildingMesh.js';
import { loadVehicleModels } from './entities/vehicleModels.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game');

async function boot() {
  if (params.get('fail') === 'wasm') {
    throw new Error('Simulated failure: the physics engine (WebAssembly) could not be loaded.');
  }
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) throw new Error('This game needs WebGL2, which your browser or device does not support.');

  const physics = await initPhysics();
  const seed = parseSeed(location.search);
  const layout = generateCity(seed);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !PS2 });
  // PS2 look: render at a fixed internal height and let CSS scale the canvas up without smoothing
  const fit = () => {
    renderer.setPixelRatio(PS2 ? Math.min(1, PS2_HEIGHT / innerHeight) : Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight, false);
  };
  fit();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 2500);
  const sky = new Sky(scene, renderer);
  const water = buildWater(layout);
  scene.add(water);
  addEventListener('resize', () => {
    fit();
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });

  await preloadTextures(undefined, renderer.capabilities.getMaxAnisotropy());
  setPropTemplates(await loadPropTemplates().catch((err) => { console.warn('prop models unavailable', err); return {}; }));
  const ctx = { renderer, scene, camera, layout, physics, events: new EventBus(), entities: new Set(), vehicles: [], player: null, models: {} };
  // meshopt GLB models + ozz animation; any failure falls back to the code-built meshes
  // The character and cars are built in three.js code by default; ?models=glb switches to the Blender GLBs.
  try {
    if (new URLSearchParams(location.search).get('models') !== 'glb') throw new Error('code-built character and cars');
    const [character, vehicles] = await Promise.all([loadCharacterFactory(), loadVehicleModels()]);
    ctx.models = { character, vehicles };
  } catch (err) { if (!/code-built/.test(err.message)) console.warn('model assets unavailable, using built-in meshes', err); }
  const chunks = new ChunkManager(ctx, { chunkSize: 128, radius: 3, builders: [buildTerrainChunk, buildRoadChunk, buildBuildingChunk, buildPropChunk] });
  ctx.chunks = chunks;
  const input = new Input(canvas);
  const rig = new CameraRig(camera);
  ctx.input = input;
  const overlay = document.getElementById('overlay');
  const setPaused = (p) => { game.paused = p; overlay.classList.toggle('show', p); if (p) overlay.textContent = 'Click to resume'; };
  input.onLockChange((locked) => { if (!locked) setPaused(true); });
  overlay.addEventListener('click', () => { input.requestLock(); setPaused(false); });
  canvas.addEventListener('click', () => { if (!input.locked && !game.paused) input.requestLock(); });
  const colliders = new Map();
  chunks.onLoad((key, cx, cz) => colliders.set(key, addChunkColliders(physics, layout, cx, cz, chunks.chunkSize)));
  chunks.onUnload((key) => { (colliders.get(key) || []).forEach((id) => physics.removeBody(id)); colliders.delete(key); });
  ctx.rig = rig;
  const spawn = findSafeSpawn(layout, mulberry32(seed + 1));
  const focus = { x: spawn.x, y: spawn.y, z: spawn.z };
  chunks.update(focus, Infinity);
  const player = new Player(ctx, spawn);
  ctx.player = player;
  ctx.entities.add(player);
  const cars = ['sedan', 'sports', 'truck'];
  [...layout.roadNodes].sort((a, b) => Math.hypot(a.x - spawn.x, a.z - spawn.z) - Math.hypot(b.x - spawn.x, b.z - spawn.z))
    .slice(0, 3).forEach((n, i) => new Vehicle(ctx, cars[i], { x: n.x, y: layout.heightAt(n.x, n.z) + 1.2, z: n.z }, 0));

  const game = window.__game = {
    ready: false, paused: false, ctx, seed,
    teleport(x, z) { player.teleport(x, z); },
    setYaw(y) { rig.yaw = y; },
    playerPos: () => player.pos(),
    get player() { return player; },
    style: PS2 ? 'ps2' : 'hd',
    renderHeight: () => renderer.domElement.height,
    shadowsEnabled: () => renderer.shadowMap.enabled,
    textureSource: (n) => textureSource(n),
    propInstances: () => { let n = 0; chunks.root.traverse((o) => { if (o.isInstancedMesh) n += o.count; }); return n; },
    vehicleModelSource: () => (ctx.vehicles.length && ctx.vehicles.every((v) => v.modelSource === 'glb') ? 'glb' : 'code'),
    spawnCar(type, x, z, yaw) { return new Vehicle(ctx, type, { x, y: layout.heightAt(x, z) + 1.2, z }, yaw).id; },
    inVehicle: () => !!player.vehicle,
    vehicleSpeed: () => player.vehicle?.speed() ?? 0,
    distanceToNearestCar: () => Math.min(...ctx.vehicles.map((v) => Math.hypot(v.position().x - player.pos().x, v.position().z - player.pos().z))),
    dropPlayerBelowWorld() { const p = player.pos(); player.setPosition(p.x, -50, p.z); },
    loadedChunks: () => chunks.loaded.size,
    maxChunks: () => (2 * chunks.radius + 3) ** 2,
    hasChunkAt: (x, z) => chunks.has(x, z),
    groundY: (x, z) => physics.raycast({ x, y: 400, z }, { x: 0, y: -1, z: 0 }, 500)?.point.y ?? null,
  };

  startLoop((dt) => {
    if (!game.paused) {
      const m = input.mouseDelta();
      rig.applyLook(m.x, m.y);
      const fp = player.pending ?? player.pos();
      focus.x = fp.x; focus.y = fp.y ?? focus.y; focus.z = fp.z;
      player.update(dt, ctx);
      physics.step(dt);
      for (const v of ctx.vehicles) v.update(dt);
      chunks.update(focus, 2);
      sky.update(dt, focus);
      water.userData.update(dt, sky);
    }
    if (player.vehicle) {
      const behind = player.vehicle.yaw() + Math.PI;
      if (!game.paused) rig.yaw += Math.atan2(Math.sin(behind - rig.yaw), Math.cos(behind - rig.yaw)) * Math.min(1, dt * 2);
      rig.follow(player.vehicle.position(), dt, { distance: 8, height: 2.6, physics });
    } else rig.follow(player.pos(), dt, { distance: 4.5, height: 1.6, physics });
    renderer.render(scene, camera);
    input.endFrame();
  });
  game.ready = true;
}

boot().catch((err) => {
  console.warn(err);
  showFatal(`GSA could not start. ${err.message}`);
});
