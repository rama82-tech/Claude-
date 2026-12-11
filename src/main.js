import * as THREE from 'three';
import { startLoop } from './engine/loop.js';
import { EventBus } from './engine/events.js';
import { showFatal } from './engine/fatal.js';
import { parseSeed } from './world/seed.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game');

function boot() {
  if (params.get('fail') === 'wasm') {
    throw new Error('Simulated failure: the physics engine (WebAssembly) could not be loaded.');
  }
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) throw new Error('This game needs WebGL2, which your browser or device does not support.');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight, false);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87a6c9);
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 2000);
  camera.position.set(0, 5, 10);
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });

  const ctx = { renderer, scene, camera, events: new EventBus(), entities: new Set(), player: null };
  const seed = parseSeed(location.search);
  window.__game = { ready: false, ctx, seed };
  startLoop(() => renderer.render(scene, camera));
  window.__game.ready = true;
}

try {
  boot();
} catch (err) {
  console.warn(err);
  showFatal(`GSA could not start. ${err.message}`);
}
