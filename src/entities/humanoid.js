import * as THREE from 'three';
import { surface } from '../engine/materials3.js';

const PARTS = ['hips', 'head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'];

function pivot(name, x, y, z) {
  const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); return g;
}
function part(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; return m;
}
const box = (w, h, d, mat, x, y, z) => part(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
const ball = (r, mat, x, y, z, sx = 1, sy = 1, sz = 1) => {
  const m = part(new THREE.SphereGeometry(r, 10, 7), mat, x, y, z); m.scale.set(sx, sy, sz); return m;
};

/** A small grain texture (fabric weave, denim twill) so clothes are not flat colour; null outside the browser. */
const fabricCache = new Map();
function fabric(kind) {
  if (typeof document === 'undefined') return null;
  if (fabricCache.has(kind)) return fabricCache.get(kind);
  const n = 64, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), img = g.createImageData(n, n);
  let seed = kind.length * 977;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let v = 215 + rnd() * 40;
    if (kind === 'denim' && (x + y) % 4 < 1) v -= 28;          // diagonal twill
    if (kind === 'denim' && rnd() < 0.04) v += 30;             // faded flecks
    if (kind === 'jacket' && (y % 16 === 0 || rnd() < 0.02)) v -= 35; // seams and creases
    const i = (y * n + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.min(255, v); img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  fabricCache.set(kind, t);
  return t;
}
/** A 64 px painted face (brows, eyes, nose, mouth, stubble) for the front of the head; null outside the browser. */
function faceTexture(skin) {
  if (typeof document === 'undefined') return null;
  const n = 64, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d');
  const hex = (v) => `#${v.toString(16).padStart(6, '0')}`;
  g.fillStyle = hex(skin); g.fillRect(0, 0, n, n);
  const shade = (a) => `rgba(60,30,15,${a})`;
  g.fillStyle = shade(0.18); g.fillRect(0, 0, 7, n); g.fillRect(n - 7, 0, 7, n);       // cheeks turning away
  g.fillStyle = shade(0.07); g.fillRect(10, 50, 44, 14);                                // stubble / jaw shadow
  for (const x of [17, 47]) {
    g.fillStyle = '#2a1a10'; g.fillRect(x - 6, 22, 12, 3);                              // brow
    g.fillStyle = shade(0.25); g.fillRect(x - 5, 26, 10, 3);                            // brow shadow
    g.fillStyle = '#f2efe8'; g.fillRect(x - 5, 30, 10, 4);                              // eye white
    g.fillStyle = '#4a3020'; g.fillRect(x - 2, 30, 4, 4);                               // iris
    g.fillStyle = '#111'; g.fillRect(x - 1, 31, 2, 2);                                  // pupil
  }
  g.fillStyle = shade(0.3); g.fillRect(30, 33, 2, 9); g.fillRect(27, 42, 10, 2);        // nose ridge and base
  g.fillStyle = '#8e4f44'; g.fillRect(24, 49, 16, 2);                                   // mouth
  g.fillStyle = shade(0.2); g.fillRect(26, 52, 12, 1);                                  // lower lip shadow
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  return t;
}
const cloth = (color, kind) => surface(color, { map: fabric(kind) });

/** The player's look, after the "Jack" concept art: open navy hooded jacket, white tee, baggy cargo jeans, backpack. */
export const JACK = {
  skin: 0xdcae8a, hair: 0x2e1f14, shirt: 0xe9e7e2, jacket: 0x232c3d, jacketTrim: 0x171d29,
  pants: 0x4d6283, shoes: 0x55585e, soles: 0xe6e6e2, gloves: 0x1c1c1f, backpack: 0x40412f,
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
  const darkM = surface(0x141418), whiteM = surface(0xf2f2f2), browM = surface(0x23170f), lipM = surface(0xa8665a);
  const coatM = o.jacket !== undefined ? cloth(o.jacket, 'jacket') : shirtM;
  const trimM = o.jacketTrim !== undefined ? surface(o.jacketTrim) : coatM;
  const handM = o.gloves !== undefined ? surface(o.gloves) : skinM;

  const hips = pivot('hips', 0, 0.92, 0);
  // pelvis and belt
  hips.add(box(0.4, 0.2, 0.25, pantsM, 0, 0.0, 0));
  hips.add(box(0.405, 0.05, 0.255, surface(0x2b2118), 0, 0.09, 0));
  // white tee under the jacket
  hips.add(box(0.36, 0.5, 0.22, shirtM, 0, 0.37, 0));
  if (o.jacket !== undefined) {
    // open jacket: back panel plus two front panels leaving a strip of tee showing, ribbed hem, zips, hood
    hips.add(box(0.46, 0.5, 0.13, coatM, 0, 0.38, -0.065));
    for (const s of [-1, 1]) {
      hips.add(box(0.18, 0.5, 0.13, coatM, s * 0.14, 0.38, 0.065));
      hips.add(box(0.185, 0.06, 0.14, trimM, s * 0.14, 0.15, 0.066));             // hem band
      hips.add(box(0.012, 0.48, 0.012, surface(0x9a9ca0), s * 0.051, 0.39, 0.132)); // zip
      hips.add(box(0.012, 0.15, 0.012, surface(0xb8b8b8), s * 0.065, 0.55, 0.138)); // drawstring
    }
    hips.add(box(0.465, 0.06, 0.135, trimM, 0, 0.15, -0.066));
    hips.add(box(0.3, 0.13, 0.12, coatM, 0, 0.64, -0.12));                         // hood, folded down
    for (const s of [-1, 1]) hips.add(box(0.06, 0.1, 0.16, coatM, s * 0.12, 0.65, -0.03)); // hood sides / collar
  } else {
    hips.add(box(0.44, 0.3, 0.25, shirtM, 0, 0.48, 0));
  }
  if (o.backpack !== undefined) {
    const packM = cloth(o.backpack, 'jacket');
    for (const s of [-1, 1]) {
      hips.add(box(0.055, 0.42, 0.02, packM, s * 0.12, 0.42, 0.142));   // strap down the front
      hips.add(box(0.055, 0.025, 0.3, packM, s * 0.12, 0.64, 0));       // strap over the shoulder
    }
    hips.add(box(0.32, 0.38, 0.14, packM, 0, 0.42, -0.2));              // pack
    hips.add(box(0.24, 0.16, 0.05, packM, 0, 0.32, -0.29));             // front pocket
  }
  hips.add(part(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 8), skinM, 0, 0.66, 0)); // neck

  const head = pivot('head', 0, 0.66, 0);
  head.add(ball(0.115, skinM, 0, 0.13, 0, 0.9, 1.12, 1));               // skull
  head.add(box(0.15, 0.06, 0.12, skinM, 0, 0.045, 0.02));               // jaw
  for (const s of [-1, 1]) head.add(box(0.025, 0.05, 0.03, skinM, s * 0.105, 0.12, 0)); // ears
  head.add(box(0.028, 0.04, 0.03, skinM, 0, 0.12, 0.115));             // nose
  const face = faceTexture(o.skin);
  if (face) {
    // the front of the skull again, a hair larger, wearing the painted face
    const cap = new THREE.SphereGeometry(0.115 * 1.012, 12, 8, Math.PI / 2 - 0.9, 1.8, 0.55, 1.5);
    const m = part(cap, surface(0xffffff, { map: face }), 0, 0.13, 0); m.scale.set(0.9, 1.12, 1);
    head.add(m);
  } else {
    for (const s of [-1, 1]) {
      head.add(box(0.034, 0.018, 0.01, whiteM, s * 0.042, 0.15, 0.108));
      head.add(box(0.045, 0.012, 0.012, browM, s * 0.044, 0.178, 0.108));
    }
    head.add(box(0.045, 0.01, 0.01, lipM, 0, 0.07, 0.1));
  }
  // spiky hair: a cap and a ring of tufts swept up and forward
  head.add(ball(0.122, hairM, 0, 0.19, -0.03, 0.95, 0.8, 1.0));
  const tufts = [[0, 0.07], [-0.05, 0.05], [0.05, 0.05], [-0.07, -0.01], [0.07, -0.01], [-0.03, -0.06], [0.03, -0.06], [0, 0.0], [0, -0.09]];
  tufts.forEach(([x, z], i) => {
    const t = part(new THREE.ConeGeometry(0.042, 0.125, 5), hairM, x, 0.255 - Math.abs(x) * 0.6, z);
    t.rotation.set(0.35 + z * 2, i * 1.3, -x * 4);
    head.add(t);
  });
  hips.add(head);

  for (const [name, s] of [['leftArm', -1], ['rightArm', 1]]) {
    const a = pivot(name, s * 0.285, 0.58, 0);
    a.add(ball(0.075, coatM, 0, -0.03, 0));
    a.add(box(0.125, 0.3, 0.125, coatM, 0, -0.17, 0));                  // upper sleeve
    a.add(box(0.115, 0.26, 0.115, coatM, 0, -0.44, 0));                 // lower sleeve
    a.add(box(0.12, 0.05, 0.12, trimM, 0, -0.575, 0));                  // ribbed cuff
    a.add(box(0.085, 0.075, 0.055, handM, 0, -0.635, 0));               // glove / palm
    a.add(box(0.08, 0.06, 0.045, skinM, 0, -0.7, 0.005));               // bare fingers
    a.add(box(0.025, 0.05, 0.03, skinM, -s * 0.05, -0.655, 0.02));      // thumb
    hips.add(a);
  }
  for (const [name, s] of [['leftLeg', -1], ['rightLeg', 1]]) {
    const l = pivot(name, s * 0.112, 0, 0);
    l.add(box(0.185, 0.46, 0.21, pantsM, 0, -0.22, 0));                   // thigh, baggy
    l.add(box(0.18, 0.44, 0.2, pantsM, 0, -0.65, 0));                   // shin
    l.add(box(0.035, 0.15, 0.13, pantsM, s * 0.1, -0.36, 0));          // cargo pocket
    l.add(box(0.036, 0.03, 0.135, surface(o.pants), s * 0.101, -0.29, 0)); // pocket flap
    l.add(box(0.15, 0.04, 0.3, soleM, 0, -0.9, 0.04));                  // sneaker sole
    l.add(box(0.14, 0.08, 0.25, shoeM, 0, -0.845, 0.03));               // sneaker upper
    l.add(box(0.13, 0.05, 0.07, soleM, 0, -0.86, 0.15));                // toe cap
    l.add(box(0.06, 0.012, 0.11, soleM, 0, -0.803, 0.07));              // laces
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
