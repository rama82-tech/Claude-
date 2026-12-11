import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Sector 09 in three.js (r187). A playable slice of the Godot game: the HQ with four gates,
// the survivor (Soldier.glb), infected (Xbot.glb, tinted), waves, the pistol, cash, the Scrap
// Press and gate pads. Models and textures come from the three.js examples (MIT).
// Numbers mirror scripts/wave_director.gd, zombie.gd and tycoon.gd in sector09-godot.

const $ = (s) => document.querySelector(s);
const ASSETS = 'assets/';

// ---------------------------------------------------------------- tuning
const WALL = 18, GATE_HALF = 4, WALL_H = 3, HALF = 18.5;     // HQ walls and gate openings
const BARRICADE_HP = 300, BARRICADE_DMG = 15, BARRICADE_CD = 0.6;
const PISTOL = { dmg: 25, mag: 12, reserve0: 60, cap: 120, cd: 0.25, reload: 1.0, range: 70 };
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
const GATE_POS = [[0, -1], [1, 0], [0, 1], [-1, 0]];        // outward direction per gate (N, E, S, W)
const GATE_NAMES = ['North', 'East', 'South', 'West'];
const START_CASH = 60;

// ---------------------------------------------------------------- renderer and scene
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
const models = {};
function loadModel(name) {
  return new Promise((resolve, reject) => gltf.load(ASSETS + 'models/' + name, (g) => resolve(g), undefined, reject));
}
function findClip(clips, re) {
  return clips.find((c) => re.test(c.name)) || clips[0];
}

// ---------------------------------------------------------------- the survivor
let player = null;
function makePlayer(gltfData) {
  const root = SkeletonUtils.clone(gltfData.scene);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  scene.add(root);
  const mixer = new THREE.AnimationMixer(root);
  const acts = {
    idle: mixer.clipAction(findClip(gltfData.animations, /idle/i)),
    walk: mixer.clipAction(findClip(gltfData.animations, /walk/i)),
    run: mixer.clipAction(findClip(gltfData.animations, /run/i)),
  };
  acts.idle.play();
  player = {
    root, mixer, acts, current: 'idle',
    pos: new THREE.Vector3(0, 0, 8), vel: new THREE.Vector3(),
    hp: PLAYER.hp, ammo: PISTOL.mag, reserve: PISTOL.reserve0, shootCd: 0, reloadT: 0,
    hurtT: 0,
  };
}
function playerAnim(name) {
  if (!player || player.current === name) return;
  const from = player.acts[player.current], to = player.acts[name];
  to.reset().fadeIn(0.2).play();
  from.fadeOut(0.2);
  player.current = name;
}

// ---------------------------------------------------------------- infected
const zombies = [];
let zombieTemplate = null;
function makeZombie(kind, pos, outside) {
  const k = KINDS[kind];
  const root = SkeletonUtils.clone(zombieTemplate.scene);
  root.scale.setScalar(k.scale);
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.material = o.material.clone();
      o.material.color.setRGB(kind === 'breacher' ? 0.55 : 0.5, kind === 'runner' ? 0.85 : 0.78, kind === 'runner' ? 0.45 : 0.5);
    }
  });
  scene.add(root);
  root.position.copy(pos);
  const mixer = new THREE.AnimationMixer(root);
  const acts = {
    idle: mixer.clipAction(findClip(zombieTemplate.animations, /idle/i)),
    walk: mixer.clipAction(findClip(zombieTemplate.animations, /walk/i)),
    run: mixer.clipAction(findClip(zombieTemplate.animations, /run/i)),
  };
  acts.walk.play();
  const z = {
    kind, root, mixer, acts, current: 'walk', hp: k.hp, maxHp: k.hp, alive: true, atkCd: 0,
    speed: k.speed * (0.9 + Math.random() * 0.2), outside,
  };
  z.hpBar = makeHpBar();
  root.add(z.hpBar);
  zombies.push(z);
  return z;
}
function makeHpBar() {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.12), new THREE.MeshBasicMaterial({ color: 0xff4d4d, depthTest: false }));
  g.position.y = 2.2;
  return g;
}
function killZombie(z) {
  z.alive = false;
  z.root.visible = false;
  // a short delay before removing keeps the scene tidy
  setTimeout(() => { scene.remove(z.root); }, 50);
  state.kills++;
  const outside = !inSafe(z.root.position);
  const mult = (outside ? 2 : 1) * (state.bloodMoon ? 2 : 1);
  const value = KINDS[z.kind].cash * mult;
  addCash(value, true);
  if (outside) toast(`DANGER BONUS  +$${value}`);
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
function fire() {
  if (state.phase === 'menu' || state.phase === 'over' || !player) return;
  if (player.shootCd > 0 || player.reloadT > 0) return;
  if (player.ammo <= 0) { reload(); return; }
  player.ammo--;
  player.shootCd = PISTOL.cd;
  camera.getWorldDirection(ray);
  const origin = camera.position.clone();
  let best = null, bestT = PISTOL.range;
  for (const z of zombies) {
    if (!z.alive) continue;
    const scale = KINDS[z.kind].scale;
    const c = z.root.position.clone().add(new THREE.Vector3(0, 0.9 * scale, 0));
    const t = c.clone().sub(origin).dot(ray);
    if (t < 0 || t > bestT) continue;
    const closest = origin.clone().add(ray.clone().multiplyScalar(t));
    if (closest.distanceTo(c) < 0.6 * scale) { best = z; bestT = t; }
  }
  if (best) {
    best.hp -= PISTOL.dmg;
    best.hpBar.scale.x = Math.max(best.hp / best.maxHp, 0.01);
    if (best.hp <= 0) killZombie(best);
  }
  if (player.ammo === 0) reload();
}
function reload() {
  if (player.reloadT > 0 || player.ammo === PISTOL.mag || player.reserve <= 0) return;
  player.reloadT = PISTOL.reload;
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
  state.cash -= p.cost;
  if (id === 'press') { state.press = true; toast('Scrap Press built: +$5 every 3 s'); }
  else if (id.startsWith('gate')) { const g = +id[4]; state.gateBuilt[g] = true; buildBarricade(g); toast(`${GATE_NAMES[g]} gate barricade up`); }
  else if (id.startsWith('fix')) { const g = +id[3]; buildBarricade(g); toast(`${GATE_NAMES[g]} gate rebuilt`); }
  removePad(id);
  syncPads();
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
  if (!z.alive) return;
  z.mixer.update(dt);
  z.atkCd -= dt;
  const p = z.root.position;
  const pp = player.pos;
  const toPlayer = Math.hypot(pp.x - p.x, pp.z - p.z);

  // attack the survivor when close
  if (toPlayer < 1.5 && player.hp > 0) {
    if (z.atkCd <= 0) {
      z.atkCd = 1.0;
      damagePlayer(KINDS[z.kind].dmg);
    }
    faceTo(z, pp.x, pp.z, dt);
    playAnim('walk', z);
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
        z.atkCd = BARRICADE_CD;
        b.hp -= BARRICADE_DMG * KINDS[z.kind].wall;
        if (b.hp <= 0) destroyBarricade(g);
      }
      playAnim('idle', z);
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
function faceTo(z, x, zz, dt) {
  const r = z.root;
  const want = Math.atan2(x - r.position.x, zz - r.position.z);
  let diff = want - r.rotation.y;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  r.rotation.y += diff * Math.min(1, dt * 8);
}
function playAnim(name, z) {
  if (!z) return;
  if (z.current === name) return;
  z.acts[z.current].fadeOut(0.2);
  z.acts[name].reset().fadeIn(0.2).play();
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
      const need = PISTOL.mag - player.ammo;
      const take = Math.min(need, player.reserve);
      player.ammo += take; player.reserve -= take;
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
function cameraTick() {
  if (!player) return;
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
  $('#ammo').textContent = `${player.ammo} / ${player.reserve}${player.reloadT > 0 ? '  (reloading)' : ''}`;
  $('#cash').textContent = '$' + state.cash;
  $('#wave').textContent = state.phase === 'break'
    ? `Next wave in ${Math.ceil(state.breakT)} s`
    : state.phase === 'wave' ? `Wave ${state.wave}  ·  ${zombies.filter((z) => z.alive).length} left` : '';
  $('#stats').textContent = `kills ${state.kills}  ·  manual ${state.stats.manual}  ·  auto ${state.stats.auto}`;
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('#toast').style.opacity = '0'; }
  if (cashFlash > 0) { cashFlash -= dt; if (cashFlash <= 0) $('#cash').style.color = '#ffe27a'; }
  $('#hurt').style.opacity = String(Math.max(0, Math.min(1, (player.hurtT || 0) * 2.5)));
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
      toast(`WAVE ${state.wave} CLEARED. Build with the floor pads.`);
    }
  }
  pressPay(dt);
  padsTick(dt);
  syncPads();
  // zombies
  for (const z of zombies) zombieTick(z, dt);
  for (let i = zombies.length - 1; i >= 0; i--) {
    if (!zombies[i].alive && !zombies[i].root.parent) zombies.splice(i, 1);
  }
}

const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  playerTick(dt);
  step(dt);
  cameraTick();
  if (player && state.phase !== 'menu') hudTick(dt);
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------- start
async function boot() {
  try {
    const [soldier, xbot] = await Promise.all([loadModel('Soldier.glb'), loadModel('Xbot.glb')]);
    zombieTemplate = xbot;
    makePlayer(soldier);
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
Object.assign(window, { game: { state, player: () => player, zombies, pads, barricades, tryBuy, spawnOne, startWave, fire, damagePlayer, get yaw() { return yaw; }, setYaw(v) { yaw = v; } } });
