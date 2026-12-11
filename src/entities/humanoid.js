import * as THREE from 'three';

const PARTS = ['hips', 'head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'];

function box(w, h, d, color, y = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
  m.position.y = y; m.castShadow = true;
  return m;
}
function pivot(name, x, y, z) {
  const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); return g;
}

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

/** A jointed low-poly person built in code. Origin is at the feet; ~1.8 m tall. */
export function buildHumanoid({ shirt, pants, skin }) {
  const root = new THREE.Group(); root.name = 'root';
  const hips = pivot('hips', 0, 0.92, 0);
  hips.add(box(0.42, 0.6, 0.22, shirt, 0.3));
  const head = pivot('head', 0, 0.62, 0);
  head.add(box(0.22, 0.26, 0.22, skin, 0.13));
  hips.add(head);
  for (const [name, x] of [['leftArm', -0.27], ['rightArm', 0.27]]) {
    const a = pivot(name, x, 0.56, 0);
    a.add(box(0.1, 0.55, 0.1, shirt, -0.27));
    hips.add(a);
  }
  for (const [name, x] of [['leftLeg', -0.11], ['rightLeg', 0.11]]) {
    const l = pivot(name, x, 0, 0);
    l.add(box(0.16, 0.9, 0.16, pants, -0.45));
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
  return { root, mixer, play, update: (dt) => mixer.update(dt), parts: PARTS };
}
