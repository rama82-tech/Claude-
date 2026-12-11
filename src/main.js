import * as THREE from 'three';
import { startLoop } from './engine/loop.js';
import { EventBus } from './engine/events.js';
import { showFatal } from './engine/fatal.js';
import { parseSeed } from './world/seed.js';
import { generateCity } from './world/cityGen.js';
import { ChunkManager } from './world/chunks.js';
import { buildWater } from './world/terrainMesh.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game');

function boot() {
  if (params.get('fail') === 'wasm') {
    throw new Error('Simulated failure: the physics engine (WebAssembly) could not be loaded.');
  }
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) throw new Error('This game needs WebGL2, which your browser or device does not support.');

  const seed = parseSeed(location.search);
  const layout = generateCity(seed);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87a6c9);
  scene.fog = new THREE.Fog(0x87a6c9, 250, 700);
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 2500);
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x6b6a58, 1.1));
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(120, 200, 80);
  scene.add(sun);
  scene.add(buildWater(layout));
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });

  const ctx = { renderer, scene, camera, layout, events: new EventBus(), entities: new Set(), player: null };
  const chunks = new ChunkManager(ctx, { chunkSize: 128, radius: 3 });
  ctx.chunks = chunks;
  const focus = { x: 0, y: 2, z: 0 };
  chunks.update(focus, Infinity);

  const game = window.__game = {
    ready: false, ctx, seed,
    teleport(x, z) { focus.x = x; focus.z = z; },
    loadedChunks: () => chunks.loaded.size,
    maxChunks: () => (2 * chunks.radius + 3) ** 2,
    hasChunkAt: (x, z) => chunks.has(x, z),
  };

  startLoop(() => {
    chunks.update(focus, 2);
    camera.position.set(focus.x + 60, focus.y + 45, focus.z + 80);
    camera.lookAt(focus.x, focus.y, focus.z);
    renderer.render(scene, camera);
  });
  game.ready = true;
}

try {
  boot();
} catch (err) {
  console.warn(err);
  showFatal(`GSA could not start. ${err.message}`);
}
