import * as THREE from 'three';
import { startLoop } from './engine/loop.js';
import { EventBus } from './engine/events.js';
import { showFatal } from './engine/fatal.js';
import { parseSeed } from './world/seed.js';
import { generateCity } from './world/cityGen.js';
import { ChunkManager } from './world/chunks.js';
import { buildWater } from './world/terrainMesh.js';
import { Sky } from './engine/sky.js';
import { initPhysics } from './physics/world.js';
import { addChunkColliders } from './physics/colliders.js';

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

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight, false);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 2500);
  const sky = new Sky(scene, renderer);
  scene.add(buildWater(layout));
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });

  const ctx = { renderer, scene, camera, layout, physics, events: new EventBus(), entities: new Set(), player: null };
  const chunks = new ChunkManager(ctx, { chunkSize: 128, radius: 3 });
  ctx.chunks = chunks;
  const colliders = new Map();
  chunks.onLoad((key, cx, cz) => colliders.set(key, addChunkColliders(physics, layout, cx, cz, chunks.chunkSize)));
  chunks.onUnload((key) => { (colliders.get(key) || []).forEach((id) => physics.removeBody(id)); colliders.delete(key); });
  const focus = { x: 0, y: 2, z: 0 };
  chunks.update(focus, Infinity);

  const game = window.__game = {
    ready: false, ctx, seed,
    teleport(x, z) { focus.x = x; focus.z = z; },
    loadedChunks: () => chunks.loaded.size,
    maxChunks: () => (2 * chunks.radius + 3) ** 2,
    hasChunkAt: (x, z) => chunks.has(x, z),
    groundY: (x, z) => physics.raycast({ x, y: 400, z }, { x: 0, y: -1, z: 0 }, 500)?.point.y ?? null,
  };

  startLoop((dt) => {
    physics.step(dt);
    chunks.update(focus, 2);
    sky.update(dt, focus);
    camera.position.set(focus.x + 60, focus.y + 45, focus.z + 80);
    camera.lookAt(focus.x, focus.y, focus.z);
    renderer.render(scene, camera);
  });
  game.ready = true;
}

boot().catch((err) => {
  console.warn(err);
  showFatal(`GSA could not start. ${err.message}`);
});
