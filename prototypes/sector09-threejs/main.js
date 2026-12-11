import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Base scaffold for Sector 09 in three.js (r187). Game state lives in plain objects; meshes only mirror it.
const canvas = document.querySelector('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x101018);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(6, 5, 9);
camera.lookAt(0, 0.5, 0);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 0.5, 0);

// Step 4 of the skill: prove the pipeline with unlit normals first.
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshNormalMaterial());
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshNormalMaterial());
cube.position.y = 0.5;
scene.add(cube);

const state = { spin: 0 };

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const timer = new THREE.Timer();
timer.connect(document);

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(Math.max(timer.getDelta(), 0), 0.1);
  state.spin += dt;
  cube.rotation.y = state.spin;
  controls.update();
  renderer.render(scene, camera);
});

Object.assign(window, { renderer, scene, camera, state });
