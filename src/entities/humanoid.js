import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { surface } from '../engine/materials3.js';

const PARTS = ['hips', 'head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'];
const browser = typeof document !== 'undefined';

function pivot(name, x, y, z) {
  const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); return g;
}
function part(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; return m;
}
const box = (w, h, d, mat, x, y, z) => part(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
const rbox = (w, h, d, r, mat, x, y, z) => part(new RoundedBoxGeometry(w, h, d, 2, r), mat, x, y, z);
const ball = (r, mat, x, y, z, sx = 1, sy = 1, sz = 1) => {
  const m = part(new THREE.SphereGeometry(r, 12, 8), mat, x, y, z); m.scale.set(sx, sy, sz); return m;
};
/** A rounded limb segment of total length `len` hanging down from y0, optionally flattened front-to-back. */
function limb(r, len, mat, y0, { sz = 1, x = 0, z = 0 } = {}) {
  const m = part(new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r), 3, 10), mat, x, y0 - len / 2, z);
  m.scale.z = sz; return m;
}
/** A body shell turned on a lathe from [radius, y] pairs, squashed front-to-back; a gap of `open` radians at the front. */
function shell(profile, mat, { depth = 0.62, open = 0, y = 0 } = {}) {
  const pts = profile.map(([r, py]) => new THREE.Vector2(r, py));
  const g = new THREE.LatheGeometry(pts, 18, open, Math.PI * 2 - 2 * open);
  const m = part(g, mat, 0, y, 0); m.scale.z = depth; return m;
}

function canvasTexture(n, paint, { nearest = false } = {}) {
  if (!browser) return null;
  const c = document.createElement('canvas'); c.width = c.height = n;
  paint(c.getContext('2d'), n);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (nearest) t.magFilter = THREE.NearestFilter;
  return t;
}
function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }

/** Fabric grain so clothes are not flat colour: cotton, denim twill with faded knees, jacket nylon with creases. */
const fabricCache = new Map();
function fabric(kind) {
  if (!fabricCache.has(kind)) fabricCache.set(kind, canvasTexture(64, (g, n) => {
    const img = g.createImageData(n, n), rnd = rng(kind.length * 977 + 13);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let v = 222 + rnd() * 30;
      if (kind === 'denim') { if ((x + y) % 3 === 0) v -= 22; if (Math.abs(y - 40) < 8) v += 18 - Math.abs(y - 40) * 2; }
      if (kind === 'jacket' && (Math.sin(y * 0.55 + Math.sin(x * 0.3) * 2) > 0.93)) v -= 40;
      const i = (y * n + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.min(255, v); img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }));
  return fabricCache.get(kind);
}
const cloth = (color, kind, extra = {}) => surface(color, { map: fabric(kind), ...extra });

const hex = (v) => `#${v.toString(16).padStart(6, '0')}`;
/** A 128 px painted face: shaped brows, lidded eyes with irises and highlights, nose and cheek shading, two-tone lips. */
function faceTexture(skin, hair) {
  return canvasTexture(128, (g, n) => {
    g.fillStyle = hex(skin); g.fillRect(0, 0, n, n);
    const soft = (x, y, rx, ry, color) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
      gr.addColorStop(0, color); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.save(); g.translate(x, y); g.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry)); g.translate(-x, -y);
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, Math.max(rx, ry), 0, Math.PI * 2); g.fill(); g.restore();
    };
    const ell = (x, y, rx, ry, color, rot = 0) => { g.fillStyle = color; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fill(); };
    // form shading: temples, cheek hollows, under the jaw, eye sockets
    soft(6, 64, 22, 60, 'rgba(90,45,25,0.35)'); soft(122, 64, 22, 60, 'rgba(90,45,25,0.35)');
    soft(64, 122, 60, 16, 'rgba(90,45,25,0.35)');
    for (const x of [36, 92]) { soft(x, 60, 20, 12, 'rgba(110,55,35,0.28)'); soft(x, 88, 14, 10, 'rgba(200,110,90,0.18)'); }
    soft(64, 30, 40, 14, 'rgba(255,230,210,0.25)');                           // lit forehead
    for (const [x, s] of [[36, 1], [92, -1]]) {
      // brow: thick, slightly angled down toward the nose
      g.fillStyle = hex(hair); g.beginPath();
      g.moveTo(x - 15 * s, 46); g.quadraticCurveTo(x, 40, x + 13 * s, 47); g.lineTo(x + 13 * s, 51); g.quadraticCurveTo(x, 45, x - 15 * s, 50); g.fill();
      ell(x, 60, 11, 5.5, '#f4f1ea');                                          // eye white
      ell(x + 1 * s, 60, 4.6, 4.6, '#5a3a22'); ell(x + 1 * s, 60, 2.2, 2.2, '#140c08');
      ell(x + 2.5 * s, 58.5, 1.2, 1.2, '#ffffff');                             // catch light
      g.strokeStyle = '#2a1a12'; g.lineWidth = 2.2; g.beginPath(); g.ellipse(x, 61, 11, 6.5, 0, Math.PI * 1.08, Math.PI * 1.92); g.stroke(); // upper lid
      g.strokeStyle = 'rgba(120,60,40,0.5)'; g.lineWidth = 1; g.beginPath(); g.ellipse(x, 59, 11, 6.5, 0, Math.PI * 0.15, Math.PI * 0.85); g.stroke(); // lower lid
    }
    // nose: shaded side, tip highlight, nostrils
    soft(70, 76, 6, 16, 'rgba(110,55,35,0.35)'); soft(64, 86, 7, 5, 'rgba(255,225,205,0.35)');
    ell(58, 92, 3.2, 2, 'rgba(70,30,20,0.7)'); ell(70, 92, 3.2, 2, 'rgba(70,30,20,0.7)');
    // mouth: upper lip darker, lower lip lighter, corners
    g.fillStyle = '#9a5a4c'; g.beginPath(); g.moveTo(48, 106); g.quadraticCurveTo(58, 101, 64, 104); g.quadraticCurveTo(70, 101, 80, 106); g.quadraticCurveTo(64, 107, 48, 106); g.fill();
    g.fillStyle = '#b8786a'; g.beginPath(); g.moveTo(50, 106.5); g.quadraticCurveTo(64, 115, 78, 106.5); g.quadraticCurveTo(64, 108.5, 50, 106.5); g.fill();
    g.strokeStyle = 'rgba(60,25,20,0.8)'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(48, 106); g.quadraticCurveTo(64, 108, 80, 106); g.stroke();
    soft(64, 120, 12, 5, 'rgba(110,55,35,0.3)');                              // chin crease
  });
}

/** Narrows the lower half of a head sphere into a jaw and chin, and flattens the face a little. */
function shapeHead(geo, r) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / r, z = p.getZ(i) / r;
    if (y < 0.1) p.setX(i, p.getX(i) * (1 - 0.28 * Math.min(1, (0.1 - y) / 1.1)));
    if (y < -0.3 && z > 0) p.setZ(i, p.getZ(i) * 1.04);
    if (z > 0.6) p.setZ(i, p.getZ(i) * 0.97);
  }
  geo.computeVertexNormals();
  return geo;
}

/** The player's look, after the "Jack" concept art: open navy hooded jacket, white tee, baggy cargo jeans, backpack. */
export const JACK = {
  skin: 0xd9a682, hair: 0x2b1c12, shirt: 0xeceae4, jacket: 0x25304a, jacketTrim: 0x181e2c,
  pants: 0x4f6588, shoes: 0x55595f, soles: 0xeeeeea, gloves: 0x1d1d20, backpack: 0x44452f,
};

const swing = (name, amp, period, phase = 1) =>
  new THREE.NumberKeyframeTrack(`${name}.rotation[x]`, [0, period / 2, period], [amp * phase, -amp * phase, amp * phase]);
const hold = (name, prop, v, period) => new THREE.NumberKeyframeTrack(`${name}.${prop}`, [0, period], [v, v]);

function clips() {
  const walk = (amp, period) => new THREE.AnimationClip(null, period, [
    swing('leftLeg', amp, period, 1), swing('rightLeg', amp, period, -1),
    swing('leftArm', amp * 0.8, period, -1), swing('rightArm', amp * 0.8, period, 1),
  ]);
  const list = {
    idle: new THREE.AnimationClip('idle', 2, [
      new THREE.NumberKeyframeTrack('hips.position[y]', [0, 1, 2], [0.92, 0.935, 0.92]),
      swing('leftArm', 0.04, 2, 1), swing('rightArm', 0.04, 2, -1),
    ]),
    walk: walk(0.55, 1.0),
    run: walk(1.0, 0.6),
    aim: new THREE.AnimationClip('aim', 1, [
      hold('rightArm', 'rotation[x]', -1.5, 1), hold('leftArm', 'rotation[x]', -1.35, 1),
      hold('leftLeg', 'rotation[x]', 0.1, 1), hold('rightLeg', 'rotation[x]', -0.1, 1),
    ]),
    drive: new THREE.AnimationClip('drive', 1, [
      hold('leftLeg', 'rotation[x]', -1.4, 1), hold('rightLeg', 'rotation[x]', -1.4, 1),
      hold('leftArm', 'rotation[x]', -0.9, 1), hold('rightArm', 'rotation[x]', -0.9, 1),
      hold('hips', 'position[y]', 0.55, 1),
    ]),
    death: new THREE.AnimationClip('death', 0.7, [
      new THREE.NumberKeyframeTrack('root.rotation[x]', [0, 0.7], [0, -Math.PI / 2]),
    ]),
  };
  for (const n of ['walk', 'run']) list[n].name = n;
  return list;
}

/**
 * A jointed low-poly person built in code. Origin is at the feet; ~1.85 m tall; faces +z.
 * Takes any of the JACK keys; without `jacket` the torso is a plain shirt.
 */
export function buildHumanoid(look) {
  const o = { hair: 0x3a2a1c, shoes: 0x1b1b1f, soles: 0xdedede, ...look };
  const root = new THREE.Group(); root.name = 'root';
  const skinM = surface(o.skin), hairM = surface(o.hair), shirtM = cloth(o.shirt, 'cotton');
  const pantsM = cloth(o.pants, 'denim'), shoeM = surface(o.shoes), soleM = surface(o.soles);
  const coatM = o.jacket !== undefined ? cloth(o.jacket, 'jacket', { side: THREE.DoubleSide }) : shirtM;
  const trimM = o.jacketTrim !== undefined ? surface(o.jacketTrim, { side: THREE.DoubleSide }) : coatM;
  const handM = o.gloves !== undefined ? surface(o.gloves) : skinM;
  const metalM = surface(0xa8abb0), beltM = surface(0x2b2118);

  const hips = pivot('hips', 0, 0.92, 0);
  // jeans seat and belt
  hips.add(shell([[0.001, -0.1], [0.15, -0.09], [0.18, -0.02], [0.18, 0.1], [0.001, 0.11]], pantsM, { depth: 0.6 }));
  hips.add(shell([[0.183, 0.07], [0.185, 0.11]], beltM, { depth: 0.66 }));
  hips.add(rbox(0.06, 0.04, 0.02, 0.006, metalM, 0, 0.09, 0.122));                       // buckle
  // tee: waist, chest, shoulder slope, collar
  const torso = [[0.001, 0.08], [0.165, 0.09], [0.17, 0.22], [0.2, 0.42], [0.21, 0.53], [0.175, 0.62], [0.085, 0.67], [0.001, 0.67]];
  hips.add(shell(torso, shirtM));
  if (o.jacket !== undefined) {
    // open jacket over the tee, its two front edges framing a strip of white, ribbed hem, zips, hood rolled at the neck
    const coat = [[0.185, 0.14], [0.19, 0.24], [0.222, 0.43], [0.232, 0.53], [0.196, 0.62], [0.11, 0.675]];
    hips.add(shell(coat, coatM, { open: 0.3, depth: 0.64 }));
    hips.add(shell([[0.19, 0.105], [0.192, 0.155]], trimM, { open: 0.3, depth: 0.65 }));
    for (const s of [-1, 1]) {
      const zip = part(new THREE.CylinderGeometry(0.006, 0.006, 0.45, 4), metalM, s * 0.064, 0.38, 0.123);
      zip.rotation.z = s * -0.03; hips.add(zip);
      const cord = part(new THREE.CylinderGeometry(0.005, 0.005, 0.14, 4), shirtM, s * 0.05, 0.57, 0.11);
      cord.rotation.x = 0.12; hips.add(cord);
      hips.add(ball(0.009, metalM, s * 0.05, 0.495, 0.118));
    }
    const hood = part(new THREE.TorusGeometry(0.105, 0.045, 7, 14, Math.PI * 1.3), coatM, 0, 0.665, -0.025);
    hood.rotation.set(Math.PI / 2 - 0.25, 0, Math.PI * 1.15); hood.scale.set(1.05, 1, 0.9); hips.add(hood);
    hips.add(ball(0.11, coatM, 0, 0.6, -0.12, 1.15, 0.7, 0.55));                       // hood bulk at the back
  }
  if (o.backpack !== undefined) {
    const packM = cloth(o.backpack, 'jacket');
    for (const s of [-1, 1]) {
      const front = rbox(0.05, 0.4, 0.018, 0.006, packM, s * 0.12, 0.42, 0.135); front.rotation.z = s * 0.06; hips.add(front);
      const top = rbox(0.05, 0.02, 0.3, 0.006, packM, s * 0.13, 0.64, -0.01); top.rotation.x = 0.08; hips.add(top);
      hips.add(rbox(0.04, 0.025, 0.02, 0.005, metalM, s * 0.12, 0.3, 0.14));          // strap buckle
    }
    hips.add(rbox(0.32, 0.4, 0.14, 0.04, packM, 0, 0.42, -0.2));
    hips.add(rbox(0.24, 0.15, 0.06, 0.025, packM, 0, 0.31, -0.28));                  // front pocket
    hips.add(rbox(0.26, 0.015, 0.012, 0.004, metalM, 0, 0.55, -0.272));              // zip line
  }
  hips.add(part(new THREE.CylinderGeometry(0.05, 0.056, 0.11, 10), skinM, 0, 0.69, 0)); // neck

  const head = pivot('head', 0, 0.7, 0);
  const R = 0.122;
  const skull = part(shapeHead(new THREE.SphereGeometry(R, 18, 14), R), skinM, 0, 0.12, 0);
  skull.scale.set(0.86, 1.1, 0.98); head.add(skull);
  const face = faceTexture(o.skin, o.hair);
  if (face) {
    // the front of the skull again, a hair larger, wearing the painted face
    const cap = shapeHead(new THREE.SphereGeometry(R * 1.008, 18, 14, Math.PI / 2 - 0.95, 1.9, 0.62, 1.5), R * 1.008);
    const m = part(cap, surface(0xffffff, { map: face }), 0, 0.12, 0); m.scale.copy(skull.scale); head.add(m);
  }
  const nose = part(new THREE.ConeGeometry(0.018, 0.045, 6), skinM, 0, 0.115, 0.118); nose.rotation.x = Math.PI / 2 + 0.35; head.add(nose);
  for (const s of [-1, 1]) head.add(ball(0.026, skinM, s * 0.1, 0.115, -0.005, 0.45, 1, 0.75));    // ears
  // hair: a cap tilted back over the crown, sideburns, and spiky tufts swept up and forward
  const capGeo = new THREE.SphereGeometry(R * 1.07, 16, 10, 0, Math.PI * 2, 0, 1.45);
  const cap = part(capGeo, hairM, 0, 0.13, -0.008); cap.scale.set(0.9, 1.06, 1.02); cap.rotation.x = -0.42; head.add(cap);
  for (const s of [-1, 1]) head.add(rbox(0.02, 0.05, 0.03, 0.008, hairM, s * 0.098, 0.13, 0.025));
  const tuftM = [hairM, surface(0x3d2a1b)];
  const rnd = rng(7);
  for (let i = 0; i < 14; i++) {
    const ang = (i / 14) * Math.PI * 2, ring = i % 2 ? 0.045 : 0.075;
    const x = Math.sin(ang) * ring, z = Math.cos(ang) * ring + 0.01;
    const t = part(new THREE.ConeGeometry(0.038 + rnd() * 0.01, 0.095 + rnd() * 0.04, 5), tuftM[i % 2], x, 0.222 - ring * 0.35, z);
    t.rotation.set(z * 5, rnd() * 2, -x * 3.2);   // short spikes: fringe up and forward, crown up, back swept back
    head.add(t);
  }
  const crest = part(new THREE.ConeGeometry(0.042, 0.1, 5), hairM, 0, 0.238, 0.02); crest.rotation.x = 0.35; head.add(crest);
  hips.add(head);

  for (const [name, s] of [['leftArm', -1], ['rightArm', 1]]) {
    const a = pivot(name, s * 0.265, 0.575, 0);
    a.add(ball(0.064, coatM, 0, -0.03, 0, 1, 1, 0.95));                     // shoulder
    a.add(limb(0.06, 0.32, coatM, 0.0));                                    // upper sleeve, loose
    a.add(limb(0.053, 0.28, coatM, -0.28));                                   // forearm sleeve
    a.add(part(new THREE.CylinderGeometry(0.052, 0.056, 0.05, 10), trimM, 0, -0.565, 0)); // ribbed cuff
    a.add(rbox(0.07, 0.08, 0.04, 0.015, handM, 0, -0.62, 0.003));           // glove over the palm
    a.add(rbox(0.066, 0.055, 0.036, 0.014, skinM, 0, -0.68, 0.006));        // bare fingers
    const thumb = limb(0.014, 0.05, skinM, -0.6, { x: -s * 0.038, z: 0.018 }); thumb.rotation.z = -s * 0.4; a.add(thumb);
    hips.add(a);
  }
  for (const [name, s] of [['leftLeg', -1], ['rightLeg', 1]]) {
    const l = pivot(name, s * 0.1, 0, 0);
    l.add(part(new THREE.CylinderGeometry(0.098, 0.088, 0.8, 12), pantsM, 0, -0.4, 0)); // one baggy leg, hip to ankle
    l.add(ball(0.098, pantsM, 0, 0.0, 0, 1, 0.6, 1));                       // rounded top of the thigh
    l.add(part(new THREE.CylinderGeometry(0.09, 0.098, 0.1, 10), pantsM, 0, -0.79, 0)); // stacked hem over the shoe
    l.add(rbox(0.025, 0.15, 0.115, 0.01, pantsM, s * 0.094, -0.34, 0));     // cargo pocket
    l.add(rbox(0.028, 0.035, 0.12, 0.01, surface(o.pants), s * 0.095, -0.27, 0)); // flap
    l.add(rbox(0.13, 0.045, 0.29, 0.02, soleM, 0, -0.898, 0.045));          // sneaker sole
    l.add(rbox(0.12, 0.08, 0.25, 0.035, shoeM, 0, -0.85, 0.035));           // upper
    l.add(rbox(0.115, 0.05, 0.08, 0.022, soleM, 0, -0.86, 0.14));           // toe cap
    l.add(rbox(0.05, 0.012, 0.1, 0.005, soleM, 0, -0.808, 0.07));           // laces
    l.add(rbox(0.008, 0.04, 0.1, 0.003, soleM, s * 0.061, -0.85, 0.02));    // side panel stripe
    hips.add(l);
  }
  root.add(hips);

  const mixer = new THREE.AnimationMixer(root);
  const actions = {};
  for (const [name, clip] of Object.entries(clips())) {
    const a = mixer.clipAction(clip);
    if (name === 'death') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
    actions[name] = a;
  }
  let current = null;
  const play = (name) => {
    const next = actions[name];
    if (!next) throw new Error(`Unknown animation: ${name}`);
    if (current === next) return;
    next.reset().fadeIn(0.15).play();
    if (current) current.fadeOut(0.15);
    current = next;
  };
  play('idle');
  const jointAngle = (name) => (name === 'root' ? root : root.getObjectByName(name)).rotation.x;
  return { root, mixer, play, update: (dt) => mixer.update(dt), jointAngle, parts: PARTS };
}
