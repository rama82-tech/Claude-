import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// Sector 09 in three.js (r187). A playable slice of the Godot game: the HQ with four gates,
// the survivor (Soldier.glb), the infected (zombie.glb, the Godot project's own model), waves,
// a pistol and a rifle (Poly Haven, CC0), cash, the Scrap Press and gate pads. The map around
// the HQ (roads, checkpoints, wrecks, the field hospital) is built from Polyfork models (CC BY 4.0).
// The survivor and textures come from the three.js examples (MIT).
// Numbers mirror scripts/wave_director.gd, zombie.gd and tycoon.gd in sector09-godot.

const $ = (s) => document.querySelector(s);
const ASSETS = 'assets/';

// ---------------------------------------------------------------- tuning
const WALL = 18, GATE_HALF = 4, WALL_H = 3, HALF = 18.5;     // HQ walls and gate openings
const BARRICADE_HP = 300, BARRICADE_DMG = 15;
// One bite, as in zombie.gd: a 0.85 s attack, then a 0.6-1.1 s cooldown (about 1.7 s a bite).
const attackCycle = () => 0.85 + 0.6 + Math.random() * 0.5;
// Guns. The rifle is a pickup outside the walls: slow, but it goes through up to `pierce` infected.
const WEAPONS = {
  pistol: { name: 'Service Pistol',  dmg: 25,  mag: 12, reserve0: 60, cap: 120, cd: 0.25, reload: 1.0, range: 70,  pierce: 1, refill: 36 },
  rifle:  { name: 'Bolt Rifle 7.62', dmg: 120, mag: 5,  reserve0: 20, cap: 40,  cd: 0.85, reload: 2.0, range: 120, pierce: 3, refill: 10 },
};
const RIFLE_PICKUP = [30, -10];                               // outside the east wall
const PLAYER = { hp: 100, speed: 4.2, sprint: 7.5 };
const KINDS = {
  walker:   { hp: 100, speed: 1.3, cash: 10, scale: 1.0,  dmg: 8,  wall: 1 },
  runner:   { hp: 55,  speed: 4.0, cash: 20, scale: 0.95, dmg: 10, wall: 1 },
  breacher: { hp: 520, speed: 1.0, cash: 50, scale: 1.3,  dmg: 18, wall: 3 },
};
// Waves 1-10 from the Godot plan. Spitters are not in this slice yet, so their slots are walkers.
const WAVES = [
  { title: 'Warm-up',     walker: 10, gates: [2] },
  { title: 'Warm-up',     walker: 14, gates: [2, 0] },
  { title: 'Flanking',    walker: 12, runner: 4 },
  { title: 'Flanking',    walker: 14, runner: 8 },
  { title: 'The Siege',   walker: 16, breacher: 1 },
  { title: 'The Blackout', walker: 12 + 2, runner: 6 },
  { title: 'The Blackout', walker: 14 + 3, runner: 8, breacher: 1 },
  { title: 'The Blackout', walker: 16 + 4, runner: 10, breacher: 1 },
  { title: 'Last Light',  walker: 18 + 4, runner: 10, breacher: 2 },
  { title: 'Blood Moon',  walker: 24 + 4, runner: 12, breacher: 3, blood: true },
];
const FIRST_DELAY = 15, INTERMISSION = 25;
const PRESS = { cost: 50, pos: [-6, -6], every: 3, yield: 5 };
const GATE_PAD_COST = 75, REPAIR_COST = 25, PAD_HOLD = 0.35;
// The ammo pad, priced like the Godot shop's pistol ammo. It stays after a purchase; step off
// and back on to buy again. With the rifle it also adds rifle rounds.
const AMMO = { cost: 20, pos: [6, -6], pistol: 24, rifle: 5 };
const GATE_POS = [[0, -1], [1, 0], [0, 1], [-1, 0]];        // outward direction per gate (N, E, S, W)
const GATE_NAMES = ['North', 'East', 'South', 'West'];
const START_CASH = 60;

// ---------------------------------------------------------------- renderer and scene
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;            // PCFSoftShadowMap was removed in r187
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fa3b3);
scene.fog = new THREE.Fog(0x8fa3b3, 60, 170);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 400);

scene.add(new THREE.HemisphereLight(0xdfeaff, 0x3a3328, 1.1));
const sun = new THREE.DirectionalLight(0xffe3b8, 2.2);
sun.position.set(-30, 50, 20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 160 });
scene.add(sun);

// ---------------------------------------------------------------- textures and ground
const loader = new THREE.TextureLoader();
function tex(file, repeat = 1, srgb = true) {
  const t = loader.load(ASSETS + 'textures/' + file, undefined, undefined, () => {});
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const grassTex = tex('grasslight-big.jpg', 40);
const brickTex = tex('brick_diffuse.jpg', 3);
const crateTex = tex('crate.gif', 1);
const floorTex = tex('hardwood2_diffuse.jpg', 4);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(220, 220),
  new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// The HQ floor (wood) inside the walls.
const hq = new THREE.Mesh(
  new THREE.PlaneGeometry(HALF * 2, HALF * 2),
  new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.9 }),
);
hq.rotation.x = -Math.PI / 2;
hq.position.y = 0.02;
hq.receiveShadow = true;
scene.add(hq);

// ---------------------------------------------------------------- walls (static AABBs)
const walls = [];   // {minX,maxX,minZ,maxZ}
function addBox(minX, maxX, minZ, maxZ, h, mat, y = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(maxX - minX, h, maxZ - minZ), mat);
  m.position.set((minX + maxX) / 2, y + h / 2, (minZ + maxZ) / 2);
  m.castShadow = true; m.receiveShadow = true;
  scene.add(m);
  return m;
}
const wallMat = new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.9 });
function buildWall(minX, maxX, minZ, maxZ) {
  addBox(minX, maxX, minZ, maxZ, WALL_H, wallMat);
  walls.push({ minX, maxX, minZ, maxZ });
}
for (const s of [-1, 1]) {
  // North and South walls: gaps around x = 0
  buildWall(-HALF, -GATE_HALF, s * WALL - 0.35, s * WALL + 0.35);
  buildWall(GATE_HALF, HALF, s * WALL - 0.35, s * WALL + 0.35);
  // East and West walls: gaps around z = 0
  buildWall(s * WALL - 0.35, s * WALL + 0.35, -HALF, -GATE_HALF);
  buildWall(s * WALL - 0.35, s * WALL + 0.35, GATE_HALF, HALF);
}

// ---------------------------------------------------------------- barricades (zombies stop at these)
const barricades = [null, null, null, null];   // {mesh, box, hp, gate}
function gateBox(g) {
  const [ox, oz] = GATE_POS[g];
  const cx = ox * WALL, cz = oz * WALL;
  if (ox !== 0) return { minX: cx - 0.35, maxX: cx + 0.35, minZ: -GATE_HALF, maxZ: GATE_HALF };
  return { minX: -GATE_HALF, maxX: GATE_HALF, minZ: cz - 0.35, maxZ: cz + 0.35 };
}
function buildBarricade(g) {
  if (barricades[g]) return;
  const b = gateBox(g);
  const mat = new THREE.MeshStandardMaterial({ map: crateTex, roughness: 0.9 });
  const mesh = addBox(b.minX, b.maxX, b.minZ, b.maxZ, 1.7, mat);
  barricades[g] = { mesh, box: b, hp: BARRICADE_HP, gate: g };
}
function destroyBarricade(g) {
  const b = barricades[g];
  if (!b) return;
  scene.remove(b.mesh);
  barricades[g] = null;
  toast(`${GATE_NAMES[g]} gate breached: step on the pad to rebuild`);
}

// ---------------------------------------------------------------- pads (glowing floor buttons)
const pads = {};   // id -> {group, pos, cost, title, hold, owned}
function makeLabel(text, color) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(0,0,0,.6)'; x.fillRect(0, 0, 512, 128);
  x.fillStyle = color; x.font = 'bold 44px system-ui'; x.textAlign = 'center';
  x.fillText(text, 256, 75);
  const t = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false }));
  s.scale.set(3.2, 0.8, 1);
  s.position.y = 2.4;
  return s;
}
function makePad(id, pos, cost, title, color) {
  const group = new THREE.Group();
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(1.4, 1.4, 0.12, 40),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.8, transparent: true, opacity: 0.85 }),
  );
  disc.position.y = 0.06;
  group.add(disc);
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.2, 1.4, 5, 24, 1, true),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
  );
  beam.position.y = 2.5;
  group.add(beam);
  group.add(makeLabel(`${title}  $${cost}`, '#ffffff'));
  group.position.set(pos[0], 0, pos[1]);
  scene.add(group);
  pads[id] = { group, disc, pos, cost, title, hold: 0, owned: false, color };
  return pads[id];
}
function removePad(id) {
  const p = pads[id];
  if (!p) return;
  scene.remove(p.group);
  delete pads[id];
}
function syncPads() {
  // Press first; gate pads after the press; a rebuild pad only for a breached gate.
  if (!pads.press && !state.press) makePad('press', PRESS.pos, PRESS.cost, 'SCRAP PRESS', 0xff9a33);
  if (!pads.ammo) makePad('ammo', AMMO.pos, AMMO.cost, 'AMMO', 0x8dff6a);
  if (state.press) {
    for (let g = 0; g < 4; g++) {
      const id = 'gate' + g;
      if (!barricades[g] && !pads[id] && !state.gateBuilt[g]) {
        const [ox, oz] = GATE_POS[g];
        makePad(id, [ox * 12, oz * 12], GATE_PAD_COST, 'GATE ' + GATE_NAMES[g][0], 0x59ccff);
      }
      if (barricades[g] && pads[id]) removePad(id);
      if (!barricades[g] && state.gateBuilt[g] && !pads['fix' + g]) {
        const [ox, oz] = GATE_POS[g];
        makePad('fix' + g, [ox * 12, oz * 12], REPAIR_COST, 'REBUILD ' + GATE_NAMES[g][0], 0xff5a4d);
      }
      if (barricades[g] && pads['fix' + g]) removePad('fix' + g);
    }
  }
}

// ---------------------------------------------------------------- models
const gltf = new GLTFLoader();
gltf.setMeshoptDecoder(MeshoptDecoder);                       // the map props are meshopt-compressed
const models = {};
function loadModel(name) {
  return new Promise((resolve, reject) => gltf.load(ASSETS + 'models/' + name, (g) => resolve(g), undefined, reject));
}
function findClip(clips, re) {
  return clips.find((c) => re.test(c.name)) || clips[0];
}

// ---------------------------------------------------------------- the map (Polyfork, CC BY 4.0)
// The HQ sits on a crossroad. Four roads run out from the gates: they are the infected's lanes,
// so nothing solid stands on them. Each road ends at a fallen checkpoint; the quarters between
// the roads hold a field hospital (NE), a construction yard (SE), abandoned traffic and a petrol
// station (SW) and a few houses (NW). Models rest on y = 0 with their front facing +Z.
const MAP = {
  road: 'two-lane-road-tile-7fa838', pole: 'checkpoint-barrier-pole-59c197', sandbag: 'sandbag-wall-section-7075ee',
  wire: 'barbed-wire-fence-section-a01906', ammo: 'ammunition-crate-a5c550', canopy: 'camouflage-net-canopy-ce6249',
  truck: 'military-cargo-truck-652f66', saloon: 'saloon-car-06e7d9', hatch: 'small-hatchback-car-7e8ab3',
  police: 'police-cruiser-a2d25e', ambulance: 'ambulance-van-29919a', bus: 'city-bus-49fd97',
  fence: 'mesh-site-fence-run-a798a0', tower: 'site-lighting-tower-674c45', cabin: 'site-cabin-e9ee10',
  toilet: 'portable-toilet-a3f1a2', skip: 'builder-s-skip-191d35', cone: 'site-traffic-cone-d3ce94',
  generator: 'site-generator-298792', precast: 'precast-concrete-stack-8945ac', heap: 'spoil-heap-9aaa11',
  barrier: 'crash-barrier-run-b47d1d', tent: 'sideline-medical-tent-ce1649', tree: 'dead-tree-6795fa',
  rock: 'field-rock-5e37c6', house: 'small-detached-house-36b4fa', bighouse: 'larger-detached-house-006295',
  petrol: 'petrol-station-9f44f3', skull: 'minefield-warning-sign-296d9e', ruin: 'battle-damaged-wall-module-021883',
};
const ROAD_START = HALF + 4, ROAD_TILE = 8, ROAD_TILES = 10, CHECKPOINT = 58;
const placements = [];   // { k, x, z, r (degrees), s (scale), solid (true | false | half-size in m) }
function put(k, x, z, r = 0, solid = true, s = 1) { placements.push({ k, x, z, r, s, solid }); }
function layoutMap() {
  // roads and checkpoints, per gate: d runs out along the road, side runs across it
  for (let g = 0; g < 4; g++) {
    const [ox, oz] = GATE_POS[g];
    const at = (d, side) => [ox * d - oz * side, oz * d + ox * side];
    // A road tile runs along its Z axis; barriers and sandbags are long in X. So the same turn
    // lays a road tile along this road and a barrier across it.
    const along = ox !== 0 ? 90 : 0, across = along;
    const facingHq = Math.atan2(-ox, -oz) * 180 / Math.PI;
    for (let i = 0; i < ROAD_TILES; i++) put('road', ...at(ROAD_START + i * ROAD_TILE, 0), along, false);
    put('pole', ...at(CHECKPOINT, 1.3), across, false);
    put('sandbag', ...at(CHECKPOINT - 2, 6.5), across);
    put('sandbag', ...at(CHECKPOINT - 2, -6.5), across);
    put('sandbag', ...at(CHECKPOINT + 1, 10.5), across);
    put('barrier', ...at(CHECKPOINT + 2, -2), across);
    put('tower', ...at(CHECKPOINT - 5, -6.5), along + 90);
    put('skull', ...at(CHECKPOINT - 6, 5.5), facingHq, false);
    put('wire', ...at(CHECKPOINT - 1, -11), across);
    // a line of cones down one edge of each road, near the walls
    for (let d = ROAD_START; d < 40; d += 3.5) put('cone', ...at(d, 4.6), 0, false);
  }
  // NE: field hospital behind barbed wire. The rifle pickup sits south of it, by the east road.
  for (const x of [26, 31, 36]) put('tent', x, -28, 180);
  put('canopy', 28, -35, 0, false); put('canopy', 33.5, -35, 15, false);
  put('ammo', 27, -35, 20); put('ammo', 29, -36.2, -10); put('ammo', 34.5, -34, 80);
  for (const x of [24, 28, 32, 36, 40]) put('wire', x, -21.5, 0);
  put('toilet', 41, -27, 180); put('toilet', 42.5, -27, 180); put('generator', 41, -33, 90);
  put('ambulance', 10.5, -30, 0); put('truck', 10.8, -44, 180);
  // SE: construction yard
  for (const x of [24, 28, 36, 40, 44]) put('fence', x, 22.5, 0);
  for (const z of [26.5, 30.5, 34.5, 38.5]) put('fence', 46.5, z, 90);
  put('cabin', 31, 32, 90); put('skip', 24.5, 28, 0); put('precast', 39, 28, 0); put('heap', 41, 38, 30);
  put('generator', 24.5, 35, 90); put('toilet', 36, 40.5, 0); put('tower', 23, 41, 0);
  put('barrier', 6.6, 46, 90); put('barrier', 6.6, 50, 90);
  // SW: abandoned traffic and the petrol station
  put('bus', -10.5, 34, 8); put('saloon', -9.5, 50, -14); put('police', -40, 10.2, 80);
  put('hatch', -26, 9.8, 95); put('petrol', -38, 38, 90); put('saloon', -54, 9.5, 100);
  // NW: houses and a shot-up wall
  put('house', -34, -34, 90); put('bighouse', -34, -50, 90); put('house', -52, -32, 0);
  put('ruin', -24, -24, 0); put('ruin', -28, -24, 0); put('ruin', -24, -28, 90);
  put('police', -10.5, -28, 172); put('hatch', -27, -10, 272); put('sandbag', -30, -20.5, 0);
  // the town further out, past the checkpoints
  put('house', -15, -76, 90); put('bighouse', 15, -82, -90); put('house', 76, -15, 0);
  put('bighouse', 82, 15, 180); put('house', -15, 80, 90); put('house', 15, 74, -90);
  put('bighouse', -80, 15, 180); put('house', -74, -15, 0); put('petrol', 70, 62, 0);
  // dead trees and rocks, scattered off the roads and away from everything else
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const clear = (x, z, r) => placements.every((p) => p.k === 'road' || p.k === 'cone' || Math.hypot(p.x - x, p.z - z) > r + 3);
  for (const [k, n] of [['tree', 34], ['rock', 30]]) {
    for (let made = 0, tries = 0; made < n && tries < 4000; tries++) {
      const x = (rnd() * 2 - 1) * 92, z = (rnd() * 2 - 1) * 92;
      if (Math.abs(x) < 8 || Math.abs(z) < 8) continue;                          // keep the roads open
      if (Math.abs(x) < 24 && Math.abs(z) < 24) continue;                         // and the HQ's surroundings
      if (Math.hypot(x - RIFLE_PICKUP[0], z - RIFLE_PICKUP[1]) < 6) continue;
      if (!clear(x, z, 3)) continue;
      put(k, x, z, rnd() * 360, k === 'tree' ? 0.35 : true, k === 'tree' ? 0.8 + rnd() * 0.5 : 0.8 + rnd() * 1.6);
      made++;
    }
  }
}
// Draws every placement with one InstancedMesh per model part, and turns solid ones into
// collision boxes for the same pushOut the walls use.
function buildMap(models) {
  layoutMap();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const [k, id] of Object.entries(MAP)) {
    const list = placements.filter((p) => p.k === k);
    const data = models[id];
    if (!list.length || !data) continue;
    data.scene.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(data.scene);
    const hx = (bounds.max.x - bounds.min.x) / 2, hz = (bounds.max.z - bounds.min.z) / 2;
    data.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.material.flatShading = true;                          // the files carry no normals
      o.material.needsUpdate = true;
      const inst = new THREE.InstancedMesh(o.geometry, o.material, list.length);
      list.forEach((p, i) => {
        q.setFromAxisAngle(up, p.r * Math.PI / 180);
        m.compose(new THREE.Vector3(p.x, k === 'road' ? -0.03 : 0, p.z), q, new THREE.Vector3(p.s, p.s, p.s));
        inst.setMatrixAt(i, m.multiply(o.matrixWorld));
      });
      inst.castShadow = k !== 'road';
      inst.receiveShadow = true;
      inst.computeBoundingSphere();
      scene.add(inst);
    });
    for (const p of list) {
      if (!p.solid) continue;
      const a = p.r * Math.PI / 180, c = Math.abs(Math.cos(a)), sn = Math.abs(Math.sin(a));
      let ex = (c * hx + sn * hz) * p.s * 0.9, ez = (sn * hx + c * hz) * p.s * 0.9;
      if (typeof p.solid === 'number') ex = ez = p.solid * p.s;
      walls.push({ minX: p.x - ex, maxX: p.x + ex, minZ: p.z - ez, maxZ: p.z + ez });
    }
  }
}

// ---------------------------------------------------------------- the survivor
let player = null;
const gunModels = {};                                         // weapon id -> loaded gltf
// How each gun sits in the right hand bone (mixamorigRightHand), in metres and radians of the hand's own axes.
const GUN_POSE = {                                            // measured in the idle pose: barrel forward, grip in the palm
  pistol: { pos: [-0.012, 0.078, 0.075], rot: [-0.942, 1.255, -2.509] },
  rifle:  { pos: [-0.068, 0.131, 0.292], rot: [-0.942, 1.255, -2.509] },
};
function makePlayer(gltfData) {
  // Soldier.glb faces -Z; the wrapper turns it so the root's +Z is the way the survivor looks.
  const model = SkeletonUtils.clone(gltfData.scene);
  model.rotation.y = Math.PI;
  model.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  const root = new THREE.Group();
  root.add(model);
  scene.add(root);
  const mixer = new THREE.AnimationMixer(model);
  const acts = {
    idle: mixer.clipAction(findClip(gltfData.animations, /idle/i)),
    walk: mixer.clipAction(findClip(gltfData.animations, /walk/i)),
    run: mixer.clipAction(findClip(gltfData.animations, /run/i)),
  };
  acts.idle.play();
  player = {
    root, mixer, acts, current: 'idle',
    pos: new THREE.Vector3(0, 0, 8), vel: new THREE.Vector3(),
    hp: PLAYER.hp, shootCd: 0, reloadT: 0, hurtT: 0,
    weapon: 'pistol',
    guns: { pistol: { ammo: WEAPONS.pistol.mag, reserve: WEAPONS.pistol.reserve0 }, rifle: null },
    held: {},
  };
  // The guns hang off the right hand bone. The holder cancels the rig's centimetre scale,
  // so the Poly Haven models keep their real-world size.
  const hand = root.getObjectByName('mixamorigRightHand') || root;
  root.updateMatrixWorld(true);
  const ws = new THREE.Vector3();
  hand.getWorldScale(ws);
  for (const id of Object.keys(WEAPONS)) {
    const holder = new THREE.Group();
    holder.scale.setScalar(1 / ws.x);
    const gun = gunModels[id].scene.clone();
    gun.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    holder.add(gun);
    hand.add(holder);
    holder.visible = id === 'pistol';
    player.held[id] = { holder, gun };
    poseGun(id);
  }
}
function poseGun(id) {
  const g = player.held[id].gun, pose = GUN_POSE[id];
  g.position.fromArray(pose.pos);
  g.rotation.set(pose.rot[0], pose.rot[1], pose.rot[2]);
}
function gun() { return player.guns[player.weapon]; }
function selectWeapon(id) {
  if (!player || player.weapon === id || !player.guns[id]) return;
  player.weapon = id;
  player.reloadT = 0;
  player.shootCd = 0.3;
  for (const k of Object.keys(player.held)) player.held[k].holder.visible = k === id;
  toast(WEAPONS[id].name);
}
function playerAnim(name) {
  if (!player || player.current === name) return;
  const from = player.acts[player.current], to = player.acts[name];
  to.reset().fadeIn(0.2).play();
  from.fadeOut(0.2);
  player.current = name;
}

// ---------------------------------------------------------------- the rifle pickup
let rifleDrop = null;
function makeRifleDrop() {
  const g = new THREE.Group();
  const model = gunModels.rifle.scene.clone();
  model.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  model.rotation.z = 0.25;
  g.add(model);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 40), new THREE.MeshBasicMaterial({ color: 0xffc44d, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = -0.95;
  g.add(ring);
  g.position.set(RIFLE_PICKUP[0], 1.0, RIFLE_PICKUP[1]);
  scene.add(g);
  rifleDrop = { group: g, model, t: 0 };
}
function rifleDropTick(dt) {
  if (!rifleDrop || !rifleDrop.group.visible) return;
  rifleDrop.t += dt;
  rifleDrop.model.rotation.y += dt * 1.4;
  rifleDrop.model.position.y = Math.sin(rifleDrop.t * 2.2) * 0.12;
  const p = rifleDrop.group.position;
  if (Math.hypot(player.pos.x - p.x, player.pos.z - p.z) < 1.4) {
    rifleDrop.group.visible = false;
    const R = WEAPONS.rifle;
    if (!player.guns.rifle) {
      player.guns.rifle = { ammo: R.mag, reserve: R.reserve0 };
      selectWeapon('rifle');
      toast('BOLT RIFLE. Goes through 3 infected. Keys 1 and 2 swap guns.');
    } else {
      player.guns.rifle.reserve = Math.min(R.cap, player.guns.rifle.reserve + R.refill);
      toast(`Rifle rounds +${R.refill}`);
    }
  }
}

// ---------------------------------------------------------------- infected
const zombies = [];
let zombieTemplate = null;
const kindMaterials = {};                                     // kind -> (material -> tinted copy)
const ONE_SHOT = new Set(['hit', 'death']);
function tinted(kind, m) {
  const cache = kindMaterials[kind] || (kindMaterials[kind] = new Map());
  if (!cache.has(m)) {
    const c = m.clone();
    if (kind === 'runner') c.color.multiply(new THREE.Color(0.85, 1.0, 0.8));      // paler, greener
    if (kind === 'breacher') c.color.multiply(new THREE.Color(0.75, 0.68, 0.68));  // darker, heavier
    cache.set(m, c);
  }
  return cache.get(m);
}
function makeZombie(kind, pos, outside) {
  const k = KINDS[kind];
  const root = SkeletonUtils.clone(zombieTemplate.scene);
  root.scale.setScalar(k.scale);
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.frustumCulled = false;                                // skinned bounds lag behind the pose
      if (kind !== 'walker') o.material = tinted(kind, o.material);
    }
  });
  scene.add(root);
  root.position.copy(pos);
  const mixer = new THREE.AnimationMixer(root);
  const clip = (n) => mixer.clipAction(findClip(zombieTemplate.animations, new RegExp('^Z' + n + '$', 'i')));
  const acts = { idle: clip('Idle'), walk: clip('Walk'), run: clip('Run'), attack: clip('Attack'), hit: clip('Hit'), death: clip('Death') };
  for (const n of ONE_SHOT) { acts[n].setLoop(THREE.LoopOnce, 1); acts[n].clampWhenFinished = true; }
  acts.walk.time = Math.random() * acts.walk.getClip().duration;   // out of step with each other
  acts.walk.play();
  const z = {
    kind, root, mixer, acts, current: 'walk', hp: k.hp, maxHp: k.hp, alive: true, atkCd: 0, hitT: 0,
    speed: k.speed * (0.9 + Math.random() * 0.2), outside,
  };
  z.hpBar = makeHpBar();
  root.add(z.hpBar);
  zombies.push(z);
  return z;
}
function makeHpBar() {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.12), new THREE.MeshBasicMaterial({ color: 0xff4d4d, depthTest: false }));
  g.position.y = 2.1;
  return g;
}
function hurtZombie(z, dmg) {
  z.hp -= dmg;
  z.hpBar.scale.x = Math.max(z.hp / z.maxHp, 0.01);
  if (z.hp <= 0) { killZombie(z); return; }
  if (z.kind !== 'breacher') {                                // breachers shrug it off
    z.hitT = 0.35;
    playAnim('hit', z);
  }
}
function killZombie(z) {
  z.alive = false;
  z.hpBar.visible = false;
  playAnim('death', z);
  // the body stays down for a few seconds, then sinks away
  z.corpseT = 4;
  state.kills++;
  const outside = !inSafe(z.root.position);
  const mult = (outside ? 2 : 1) * (state.bloodMoon ? 2 : 1);
  const value = KINDS[z.kind].cash * mult;
  addCash(value, true);
  if (outside) toast(`DANGER BONUS  +$${value}`);
}
function corpseTick(z, dt) {
  z.mixer.update(dt);
  z.corpseT -= dt;
  if (z.corpseT < 1) z.root.position.y -= dt * 0.8;
  if (z.corpseT <= 0) scene.remove(z.root);
}

// ---------------------------------------------------------------- state
const state = {
  phase: 'menu',      // menu | break | wave | over
  wave: 0,
  breakT: FIRST_DELAY,
  queue: [],
  spawnT: 0,
  kills: 0,
  cash: START_CASH,
  press: false,
  pressT: 0,
  gateBuilt: [false, false, false, false],
  bloodMoon: false,
  stats: { manual: 0, auto: 0 },
};

function addCash(n, manual) {
  state.cash += n;
  if (manual) state.stats.manual += n; else state.stats.auto += n;
  flashCash(n);
}

function planFor(n) {
  if (n <= WAVES.length) return WAVES[n - 1];
  const s = 1 + 0.12 * (n - WAVES.length);
  return { title: 'Endless', walker: Math.floor(24 * s), runner: Math.floor(12 * s), breacher: 3 + Math.floor((n - 10) / 2), blood: n % 10 === 0 };
}

function startWave() {
  state.wave++;
  const plan = planFor(state.wave);
  state.bloodMoon = !!plan.blood;
  state.queue = [];
  for (const k of ['walker', 'runner', 'breacher']) for (let i = 0; i < (plan[k] || 0); i++) state.queue.push({ kind: k, gates: plan.gates });
  state.queue.sort(() => Math.random() - 0.5);
  state.spawnT = 0;
  state.phase = 'wave';
  toast(`WAVE ${state.wave}  ·  ${plan.title.toUpperCase()}${state.bloodMoon ? '  ·  BLOOD MOON: double cash' : ''}`);
}

function spawnOne(item) {
  const gates = item.gates || [0, 1, 2, 3];
  const g = gates[Math.floor(Math.random() * gates.length)];
  const [ox, oz] = GATE_POS[g];
  const side = (Math.random() - 0.5) * 6;
  const dist = 40 + Math.random() * 6;
  const p = new THREE.Vector3(ox * dist + -oz * side, 0, oz * dist + ox * side);
  makeZombie(item.kind, p, true);
}

// ---------------------------------------------------------------- physics-lite
function inSafe(p) { return Math.abs(p.x) < HALF && Math.abs(p.z) < HALF; }
function pushOut(p, r, useBarricades) {
  const boxes = walls.slice();
  if (useBarricades) for (const b of barricades) if (b) boxes.push(b.box);
  for (const w of boxes) {
    const cx = Math.max(w.minX, Math.min(p.x, w.maxX));
    const cz = Math.max(w.minZ, Math.min(p.z, w.maxZ));
    const dx = p.x - cx, dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2), push = r - d;
        p.x += (dx / d) * push; p.z += (dz / d) * push;
      } else {
        // inside the box: push out the nearest side
        const left = p.x - w.minX, right = w.maxX - p.x, back = p.z - w.minZ, front = w.maxZ - p.z;
        const m = Math.min(left, right, back, front);
        if (m === left) p.x = w.minX - r; else if (m === right) p.x = w.maxX + r;
        else if (m === back) p.z = w.minZ - r; else p.z = w.maxZ + r;
      }
    }
  }
}
function nearestGateGoal(p) {
  let best = null, bd = Infinity;
  for (let g = 0; g < 4; g++) {
    const [ox, oz] = GATE_POS[g];
    const gx = ox * WALL, gz = oz * WALL;
    const d = Math.hypot(p.x - gx, p.z - gz);
    if (d < bd) { bd = d; best = { x: gx, z: gz, g }; }
  }
  return best;
}
function distBoxPoint(box, p) {
  const cx = Math.max(box.minX, Math.min(p.x, box.maxX));
  const cz = Math.max(box.minZ, Math.min(p.z, box.maxZ));
  return Math.hypot(p.x - cx, p.z - cz);
}

// ---------------------------------------------------------------- shooting
const ray = new THREE.Vector3();
// A short tracer from the muzzle and a flash light: both fade in a few frames.
const tracer = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
  new THREE.LineBasicMaterial({ color: 0xffe8a0, transparent: true, opacity: 0 }));
tracer.frustumCulled = false;
scene.add(tracer);
const flash = new THREE.PointLight(0xffc870, 0, 6);
scene.add(flash);
let fxT = 0;
function fire() {
  if (state.phase === 'menu' || state.phase === 'over' || !player) return;
  if (player.shootCd > 0 || player.reloadT > 0) return;
  const W = WEAPONS[player.weapon], g = gun();
  if (g.ammo <= 0) { reload(); return; }
  g.ammo--;
  player.shootCd = W.cd;
  // The infected walk on flat ground, so a shot is a level ray from the survivor along the
  // crosshair's heading, tested against each body as an upright cylinder. A camera-ray test
  // passed over the heads of anything closer than about 15 m.
  ray.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  const origin = player.pos;
  const hits = [];
  for (const z of zombies) {
    if (!z.alive) continue;
    const scale = KINDS[z.kind].scale;
    const dx = z.root.position.x - origin.x, dz = z.root.position.z - origin.z;
    const t = dx * ray.x + dz * ray.z;
    if (t < 0 || t > W.range) continue;
    const side = Math.abs(dx * ray.z - dz * ray.x);
    if (side < 0.5 * scale) hits.push({ z, t });
  }
  hits.sort((x, y) => x.t - y.t);
  const struck = hits.slice(0, W.pierce);
  for (const h of struck) hurtZombie(h.z, W.dmg);
  // effects: from the gun's muzzle to the chest of the last thing hit, or out to range
  const muzzle = new THREE.Vector3();
  player.held[player.weapon].gun.getWorldPosition(muzzle);
  muzzle.addScaledVector(ray, player.weapon === 'rifle' ? 0.6 : 0.2);
  const last = struck[struck.length - 1];
  const reach = last ? last.t : Math.min(W.range, 60);
  const end = new THREE.Vector3(origin.x + ray.x * reach, last ? 1.1 * KINDS[last.z.kind].scale : muzzle.y, origin.z + ray.z * reach);
  tracer.geometry.attributes.position.setXYZ(0, muzzle.x, muzzle.y, muzzle.z);
  tracer.geometry.attributes.position.setXYZ(1, end.x, end.y, end.z);
  tracer.geometry.attributes.position.needsUpdate = true;
  tracer.material.opacity = 0.9;
  flash.position.copy(muzzle);
  flash.intensity = player.weapon === 'rifle' ? 30 : 15;
  fxT = 0.06;
  if (g.ammo === 0) reload();
}
function fxTick(dt) {
  if (fxT <= 0) return;
  fxT -= dt;
  const k = Math.max(fxT / 0.06, 0);
  tracer.material.opacity = 0.9 * k;
  flash.intensity *= k;
}
function reload() {
  if (!player) return;
  const W = WEAPONS[player.weapon], g = gun();
  if (player.reloadT > 0 || g.ammo === W.mag || g.reserve <= 0) return;
  player.reloadT = W.reload;
}

// ---------------------------------------------------------------- pads and economy
function pressPay(dt) {
  if (!state.press) return;
  state.pressT += dt;
  if (state.pressT >= PRESS.every) {
    state.pressT = 0;
    addCash(PRESS.yield, false);
  }
}
function tryBuy(id) {
  const p = pads[id];
  if (!p || state.cash < p.cost) return false;
  if (id === 'ammo') return buyAmmo(p);
  state.cash -= p.cost;
  if (id === 'press') { state.press = true; toast('Scrap Press built: +$5 every 3 s'); }
  else if (id.startsWith('gate')) { const g = +id[4]; state.gateBuilt[g] = true; buildBarricade(g); toast(`${GATE_NAMES[g]} gate barricade up`); }
  else if (id.startsWith('fix')) { const g = +id[3]; buildBarricade(g); toast(`${GATE_NAMES[g]} gate rebuilt`); }
  removePad(id);
  syncPads();
  return true;
}
function buyAmmo(p) {
  const P = player.guns.pistol, R = player.guns.rifle;
  const pistolRoom = WEAPONS.pistol.cap - P.reserve, rifleRoom = R ? WEAPONS.rifle.cap - R.reserve : 0;
  p.needLeave = true;                                          // one purchase per visit
  if (pistolRoom <= 0 && rifleRoom <= 0) { toast('Ammo is full'); return false; }
  state.cash -= p.cost;
  P.reserve += Math.min(AMMO.pistol, pistolRoom);
  if (R) R.reserve += Math.min(AMMO.rifle, rifleRoom);
  toast(`Ammo +${AMMO.pistol} pistol${R ? ` +${AMMO.rifle} rifle` : ''}`);
  return true;
}
function padsTick(dt) {
  if (!player) return;
  let near = null;
  for (const id in pads) {
    const p = pads[id];
    const d = Math.hypot(player.pos.x - p.pos[0], player.pos.z - p.pos[1]);
    if (d < 1.4) { near = id; break; }
  }
  for (const id in pads) {
    const p = pads[id];
    p.disc.material.emissiveIntensity = (state.cash >= p.cost ? 1.4 : 0.35) + Math.sin(performance.now() / 300) * 0.2;
  }
  for (const id in pads) if (id !== near) pads[id].needLeave = false;
  if (near && pads[near].needLeave) return;
  if (near) {
    const p = pads[near];
    if (state.cash >= p.cost) {
      p.hold += dt;
      if (p.hold >= PAD_HOLD) { p.hold = 0; tryBuy(near); }
    } else {
      p.hold = 0;
      if (lastNeedToast !== near) { lastNeedToast = near; toast(`Need $${p.cost - state.cash} more for ${p.title}`); }
    }
  }
}
let lastNeedToast = null;

// ---------------------------------------------------------------- zombies
function zombieTick(z, dt) {
  if (!z.alive) { if (z.root.parent) corpseTick(z, dt); return; }
  z.mixer.update(dt);
  z.atkCd -= dt;
  if (z.hitT > 0) { z.hitT -= dt; return; }                  // staggered by a hit
  const p = z.root.position;
  const pp = player.pos;
  const toPlayer = Math.hypot(pp.x - p.x, pp.z - p.z);

  // attack the survivor when close
  if (toPlayer < 1.5 && player.hp > 0) {
    if (z.atkCd <= 0) {
      z.atkCd = attackCycle();
      damagePlayer(KINDS[z.kind].dmg);
    }
    faceTo(z, pp.x, pp.z, dt);
    playAnim('attack', z);
    return;
  }

  const goal = (!inSafe(p) && !z.entered) ? nearestGateGoal(p) : null;
  let tx = pp.x, tz = pp.z;
  if (goal) { tx = goal.x; tz = goal.z; }
  if (!inSafe(p)) {
    // still outside: check the barricade in the way
    const g = goal ? goal.g : -1;
    const b = g >= 0 ? barricades[g] : null;
    if (b && distBoxPoint(b.box, p) < 0.6) {
      faceTo(z, goal.x, goal.z, dt);
      if (z.atkCd <= 0) {
        z.atkCd = attackCycle();
        b.hp -= BARRICADE_DMG * KINDS[z.kind].wall;
        if (b.hp <= 0) destroyBarricade(g);
      }
      playAnim('attack', z);
      return;
    }
  } else {
    z.entered = true;
  }

  const dx = tx - p.x, dz = tz - p.z;
  const d = Math.hypot(dx, dz);
  if (d > 0.05) {
    const step = Math.min(d, z.speed * dt);
    p.x += (dx / d) * step;
    p.z += (dz / d) * step;
    pushOut(p, 0.45, true);
    faceTo(z, tx, tz, dt);
    playAnim(z.speed > 3 ? 'run' : 'walk', z);
  }
}
// The infected are bodies, not ghosts: overlapping pairs push apart, so a horde spreads along a
// barricade instead of stacking on one point (in Godot they collide with each other). Without
// this, every zombie at a gate chewed from the same spot at once.
const BODY_R = 0.4;
function separateZombies() {
  const live = zombies.filter((z) => z.alive);
  for (let i = 0; i < live.length; i++) {
    const a = live[i].root.position, ra = BODY_R * KINDS[live[i].kind].scale;
    for (let j = i + 1; j < live.length; j++) {
      const b = live[j].root.position, rb = BODY_R * KINDS[live[j].kind].scale;
      let dx = b.x - a.x, dz = b.z - a.z;
      let d = Math.hypot(dx, dz);
      const min = ra + rb;
      if (d >= min) continue;
      if (d < 1e-4) { const t = (i * 7 + j * 13) % 360 * Math.PI / 180; dx = Math.cos(t); dz = Math.sin(t); d = 1; }
      const push = (min - Math.min(d, min)) / 2;
      a.x -= (dx / d) * push; a.z -= (dz / d) * push;
      b.x += (dx / d) * push; b.z += (dz / d) * push;
    }
  }
  for (const z of live) pushOut(z.root.position, 0.45, true);
}
function faceTo(z, x, zz, dt) {
  const r = z.root;
  const want = Math.atan2(x - r.position.x, zz - r.position.z);
  let diff = want - r.rotation.y;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  r.rotation.y += diff * Math.min(1, dt * 8);
}
function playAnim(name, z) {
  if (!z) return;
  if (z.current === name && !ONE_SHOT.has(name)) return;
  if (z.current === 'death') return;
  const fade = name === 'hit' ? 0.08 : 0.2;
  if (z.current !== name) z.acts[z.current].fadeOut(fade);
  z.acts[name].reset().fadeIn(fade).play();
  z.current = name;
}

// ---------------------------------------------------------------- player damage and health
function damagePlayer(n) {
  if (player.hp <= 0) return;
  player.hp = Math.max(0, player.hp - n);
  player.hurtT = 0.3;
  if (player.hp <= 0) gameOver();
}
function gameOver() {
  state.phase = 'over';
  $('#over').style.display = 'flex';
  $('#overText').textContent = `You held ${state.wave} wave${state.wave === 1 ? '' : 's'}. Infected killed: ${state.kills}.`;
}

// ---------------------------------------------------------------- camera and input
const keys = new Set();
let yaw = Math.PI, pitch = 0.3;
let locked = false;
window.addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyR') reload();
  if (e.code === 'Digit1') selectWeapon('pistol');
  if (e.code === 'Digit2') selectWeapon('rifle');
  if (e.code === 'KeyQ' && player) selectWeapon(player.weapon === 'pistol' ? 'rifle' : 'pistol');
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('mousedown', (e) => {
  if (state.phase === 'menu' || state.phase === 'over') return;
  if (!locked) { canvas.requestPointerLock?.(); return; }
  if (e.button === 0) fire();
});
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; });
window.addEventListener('mousemove', (e) => {
  if (!locked) return;
  yaw -= e.movementX * 0.0025;
  pitch = Math.max(-0.2, Math.min(0.7, pitch + e.movementY * 0.002));
});
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function playerTick(dt) {
  if (!player || player.hp <= 0) return;
  player.shootCd -= dt;
  if (player.reloadT > 0) {
    player.reloadT -= dt;
    if (player.reloadT <= 0) {
      const g = gun();
      const take = Math.min(WEAPONS[player.weapon].mag - g.ammo, g.reserve);
      g.ammo += take; g.reserve -= take;
    }
  }
  // forward (away from camera) and right, from yaw
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  let ix = 0, iz = 0;
  if (keys.has('KeyW')) iz += 1;
  if (keys.has('KeyS')) iz -= 1;
  if (keys.has('KeyD')) ix += 1;
  if (keys.has('KeyA')) ix -= 1;
  const mx = fx * iz + rx * ix, mz = fz * iz + rz * ix;
  const len = Math.hypot(mx, mz);
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const speed = sprint && len > 0 ? PLAYER.sprint : PLAYER.speed;
  if (len > 0) {
    player.pos.x += (mx / len) * speed * dt;
    player.pos.z += (mz / len) * speed * dt;
    player.root.rotation.y = Math.atan2(fx, fz);
    playerAnim(sprint ? 'run' : 'walk');
  } else {
    playerAnim('idle');
  }
  pushOut(player.pos, 0.4, false);
  player.pos.x = Math.max(-95, Math.min(95, player.pos.x));
  player.pos.z = Math.max(-95, Math.min(95, player.pos.z));
  player.root.position.set(player.pos.x, 0, player.pos.z);
  player.mixer.update(dt);
  player.hurtT -= dt;
}
let freeCam = false;                                          // test hook: lets a script place the camera
function cameraTick() {
  if (!player || freeCam) return;
  const target = new THREE.Vector3(player.pos.x, 1.6, player.pos.z);
  const D = 4.6;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  camera.position.set(target.x + Math.sin(yaw) * cp * D, target.y + sp * D, target.z + Math.cos(yaw) * cp * D);
  // the crosshair points 30 m ahead, so shots travel level instead of into the ground
  camera.lookAt(target.x - Math.sin(yaw) * 30, target.y, target.z - Math.cos(yaw) * 30);
}

// ---------------------------------------------------------------- HUD
let toastT = 0;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.style.opacity = '1';
  toastT = 2.6;
}
let cashFlash = 0;
function flashCash(n) {
  const el = $('#cash');
  if (n > 0) { cashFlash = 0.4; el.style.color = '#8dff6a'; }
}
function hudTick(dt) {
  $('#hp').style.width = Math.max(0, player.hp) + '%';
  const g = gun();
  $('#weapon').textContent = WEAPONS[player.weapon].name + (player.guns.rifle ? '   [1] [2]' : '');
  $('#ammo').textContent = `${g.ammo} / ${g.reserve}${player.reloadT > 0 ? '  (reloading)' : ''}`;
  $('#cash').textContent = '$' + state.cash;
  $('#wave').textContent = state.phase === 'break'
    ? `Next wave in ${Math.ceil(state.breakT)} s`
    : state.phase === 'wave' ? `Wave ${state.wave}  ·  ${zombies.filter((z) => z.alive).length} left` : '';
  $('#stats').textContent = `kills ${state.kills}  ·  manual ${state.stats.manual}  ·  auto ${state.stats.auto}`;
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('#toast').style.opacity = '0'; }
  if (cashFlash > 0) { cashFlash -= dt; if (cashFlash <= 0) $('#cash').style.color = '#ffe27a'; }
  $('#hurt').style.opacity = String(Math.max(0, Math.min(1, (player.hurtT || 0) * 2.5)));
}

// Between waves: pistol rounds come back, and the rifle crate reappears as an ammo drop.
function restock() {
  const P = WEAPONS.pistol;
  player.guns.pistol.reserve = Math.min(P.cap, player.guns.pistol.reserve + P.refill);
  if (rifleDrop) rifleDrop.group.visible = true;
}

// ---------------------------------------------------------------- the loop
function step(dt) {
  if (state.phase === 'menu' || state.phase === 'over') return;
  // waves
  if (state.phase === 'break') {
    state.breakT -= dt;
    // heal barricades between waves
    for (const b of barricades) if (b && b.hp < BARRICADE_HP) b.hp = Math.min(BARRICADE_HP, b.hp + 5 * dt);
    if (state.breakT <= 0) startWave();
  } else if (state.phase === 'wave') {
    if (state.queue.length > 0) {
      state.spawnT -= dt;
      if (state.spawnT <= 0) {
        spawnOne(state.queue.shift());
        state.spawnT = 1.1;
      }
    }
    if (state.queue.length === 0 && zombies.every((z) => !z.alive)) {
      state.phase = 'break';
      state.breakT = INTERMISSION;
      toast(`WAVE ${state.wave} CLEARED. Ammo restocked. Build with the floor pads.`);
      restock();
    }
  }
  pressPay(dt);
  padsTick(dt);
  rifleDropTick(dt);
  syncPads();
  // zombies
  for (const z of zombies) zombieTick(z, dt);
  separateZombies();
  for (let i = zombies.length - 1; i >= 0; i--) {
    if (!zombies[i].alive && !zombies[i].root.parent) zombies.splice(i, 1);
  }
}

const timer = new THREE.Timer();                              // THREE.Clock is deprecated since r183
timer.connect(document);                                      // no huge step after a hidden tab
function frame() {
  timer.update();
  const dt = Math.min(Math.max(timer.getDelta(), 0), 0.05);
  playerTick(dt);
  step(dt);
  fxTick(dt);
  cameraTick();
  if (player && state.phase !== 'menu') hudTick(dt);
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------- start
async function boot() {
  try {
    const mapIds = Object.values(MAP);
    const [soldier, zombie, pistol, rifle, ...mapModels] = await Promise.all(
      ['Soldier.glb', 'zombie.glb', 'pistol.glb', 'rifle.glb', ...mapIds.map((id) => '../map/' + id + '.glb')].map(loadModel));
    buildMap(Object.fromEntries(mapIds.map((id, i) => [id, mapModels[i]])));
    zombieTemplate = zombie;
    gunModels.pistol = pistol;
    gunModels.rifle = rifle;
    makePlayer(soldier);
    makeRifleDrop();
    renderer.setAnimationLoop(frame);
    $('#loading').style.display = 'none';
    $('#start').style.display = 'flex';
  } catch (err) {
    $('#loading').textContent = 'Could not load the models: ' + err.message;
  }
}
$('#startBtn').addEventListener('click', () => {
  $('#start').style.display = 'none';
  state.phase = 'break';
  state.breakT = FIRST_DELAY;
  state.cash = START_CASH;
  canvas.requestPointerLock?.();
  toast('Sector 09. Step on the glowing pad to build. Left click fires, R reloads.');
});
$('#restartBtn').addEventListener('click', () => location.reload());

boot();

// test and debug hooks
Object.assign(window, { game: { state, player: () => player, zombies, pads, barricades, tryBuy, spawnOne, startWave, fire, damagePlayer, selectWeapon, walls, placements,
  // test hook: run the simulation for `sec` seconds in fixed steps, without drawing
  advance(sec, dt = 1 / 30) { for (let t = 0; t < sec; t += dt) { playerTick(dt); step(dt); fxTick(dt); if (player && state.phase !== 'menu') hudTick(dt); } }, poseGun, camera, setFreeCam(v) { freeCam = v; }, GUN_POSE, rifleDrop: () => rifleDrop, get yaw() { return yaw; }, setYaw(v) { yaw = v; } } });
