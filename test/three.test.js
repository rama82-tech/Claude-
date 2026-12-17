import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { openEngine, closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { decode, pixel, near, scene, tmp } from './helpers/png.js';

after(closeBrowser);
async function frame(s, f = 0, baseDir) {
  const e = await openEngine(s, { baseDir });
  try { return decode(await e.renderPng(f)); } finally { await e.close(); }
}
const lum = (p) => (p[0] + p[1] + p[2]) / 3;
const red = { type: 'basic', color: '#ff0000' };
const s3d = (objects, extra = {}) => ({
  id: 'three', type: 'scene3d', camera: { position: [0, 0, 5], target: [0, 0, 0], fov: 40 },
  environment: { preset: 'none' }, objects, ...extra,
});

test('scene3d: valid minimal layer fills defaults', () => {
  const r = validateScene(scene([s3d([{ id: 'c', geometry: { type: 'box' } }])]));
  assert.deepEqual(r.errors, []);
  const L = r.scene.compositions.main.layers[0];
  assert.deepEqual(L.size, [64, 64]);
  assert.equal(L.transform.anchor, null);
});

test('scene3d: bad geometry type and wrong asset kinds are reported with paths', () => {
  const r = validateScene(scene([s3d([{ id: 'c', geometry: { type: 'teapot' } }])]));
  assert.equal(r.ok, false);
  assert.match(r.errors.join('\n'), /objects\[0\]\.geometry/);
  const r2 = validateScene(scene([s3d([{ id: 'm', geometry: { type: 'model', asset: 'pic' } }])],
    { assets: { pic: { type: 'image', src: 'x.png' } } }));
  assert.match(r2.errors.join('\n'), /objects\[0\]\.geometry\.asset: asset "pic" is a image, needs a model/);
  const r3 = validateScene(scene([s3d([{ id: 'a' }, { id: 'a', parent: 'zz' }])]));
  assert.match(r3.errors.join('\n'), /objects\[1\]\.id: duplicate object id "a"/);
  assert.match(r3.errors.join('\n'), /objects\[1\]\.parent: unknown object "zz"/);
});

test('scene3d: unlit box renders centered over a transparent background', async () => {
  const png = await frame(scene([s3d([{ id: 'c', geometry: { type: 'box', size: [1, 1, 1] }, material: red }]), { id: 'bg', type: 'solid', color: '#ffffff' }]));
  assert.ok(near(pixel(png, 32, 32), [255, 0, 0, 255]), `center ${pixel(png, 32, 32)}`);
  assert.ok(near(pixel(png, 2, 2), [255, 255, 255, 255]), `corner ${pixel(png, 2, 2)}`);
});

test('scene3d: directional light from the left lights the left side of a sphere', async () => {
  const png = await frame(scene([s3d([{ id: 's', geometry: { type: 'sphere', radius: 1.4 }, material: { color: '#ffffff', roughness: 1 } }],
    { lights: [{ type: 'directional', position: [-5, 0, 2], intensity: 3 }] })]));
  assert.ok(lum(pixel(png, 20, 32)) > lum(pixel(png, 44, 32)) + 40, `left ${pixel(png, 20, 32)} right ${pixel(png, 44, 32)}`);
});

test('scene3d: keyframed object position moves across frames', async () => {
  const L = s3d([{ id: 'c', geometry: { type: 'box', size: [0.6, 0.6, 0.6] }, material: red,
    position: { keyframes: [{ t: 0, v: [-1.2, 0, 0] }, { t: 29, v: [1.2, 0, 0] }] } }]);
  const a = await frame(scene([L]), 0), b = await frame(scene([L]), 29);
  assert.ok(pixel(a, 16, 32)[0] > 200 && pixel(a, 48, 32)[0] < 50);
  assert.ok(pixel(b, 48, 32)[0] > 200 && pixel(b, 16, 32)[0] < 50);
});

test('scene3d: layer transform, opacity and 2D effects still apply', async () => {
  const L = s3d([{ id: 'c', geometry: { type: 'box', size: [1, 1, 1] }, material: red }],
    { transform: { position: [16, 32], opacity: 50 } });
  const png = await frame(scene([L]));
  assert.ok(near(pixel(png, 16, 32), [128, 0, 0, 255], 8), `got ${pixel(png, 16, 32)}`);
  assert.ok(near(pixel(png, 48, 32), [0, 0, 0, 255]));
});

test('scene3d: depth of field blurs an object behind the focus plane', async () => {
  const far = (dof) => s3d([{ id: 'c', geometry: { type: 'box', size: [3, 3, 0.1] }, material: { type: 'basic', color: '#ffffff' }, position: [0, 0, -10] }],
    { camera: { position: [0, 0, 5], fov: 40, ...(dof ? { dof: { focus: 5, blur: 6 } } : {}) } });
  const sharp = await frame(scene([far(false)])), soft = await frame(scene([far(true)]));
  // edge of the box sits near x = 32 ± 6; a pixel just outside it gains light only when blurred.
  const xs = [...Array(64).keys()];
  const edge = xs.find((x) => pixel(sharp, x, 32)[0] > 128);
  assert.ok(edge > 10 && edge < 30, `edge ${edge}`);
  assert.ok(pixel(sharp, edge - 3, 32)[0] < 10);
  assert.ok(pixel(soft, edge - 2, 32)[0] > 30, `soft ${pixel(soft, edge - 2, 32)}`);
});

test('scene3d: a shadow-catcher floor darkens under a lit box', async () => {
  const png = await frame(scene([
    s3d([
      { id: 'c', geometry: { type: 'box', size: [1, 1, 1] }, material: { color: '#ffffff' }, position: [0, 0.5, 0] },
      { id: 'floor', geometry: { type: 'plane', size: [20, 20] }, material: { type: 'shadow', opacity: 0.8 }, rotation: [-90, 0, 0] },
    ], { camera: { position: [0, 6, 0.01], target: [0, 0, 0], fov: 50 }, lights: [{ type: 'directional', position: [3, 6, 0], intensity: 2, castShadow: true }] }),
    { id: 'bg', type: 'solid', color: '#ffffff' },
  ]));
  // light comes from +x, so the shadow falls toward -x (left of the box in this top view).
  const shadow = lum(pixel(png, 23, 32)), open = lum(pixel(png, 6, 6));
  assert.ok(open > 240, `open ${open}`);
  assert.ok(shadow < open - 60, `shadow ${shadow}`);
});

test('scene3d: extruded text with the built-in font draws glyphs', async () => {
  const png = await frame(scene([s3d([{ id: 't', geometry: { type: 'text', text: 'H', size: 2, depth: 0.2 }, material: red }])]));
  let reds = 0;
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (pixel(png, x, y)[0] > 200) reds++;
  assert.ok(reds > 150, `red pixels ${reds}`);
  assert.ok(pixel(png, 32, 20)[0] < 50, 'the gap between the H stems at the top is empty');
});

test('scene3d: svg asset extrudes into a solid shape', async () => {
  const dir = tmp();
  writeFileSync(join(dir, 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><path d="M0 0H100V100H0Z" fill="#00ff00"/></svg>');
  const s = scene([s3d([{ id: 'l', geometry: { type: 'svg', asset: 'logo', width: 2, depth: 0.3 }, material: { type: 'basic', color: '#00ff00' } }])],
    { assets: { logo: { type: 'image', src: 'logo.svg' } } });
  const png = await frame(s, 0, dir);
  assert.ok(near(pixel(png, 32, 32), [0, 255, 0, 255]), `center ${pixel(png, 32, 32)}`);
  assert.ok(near(pixel(png, 3, 3), [0, 0, 0, 255]));
});

// A minimal glTF binary: one triangle, unlit-ish via an emissive red material.
function triangleGlb() {
  const pos = new Float32Array([-1.5, -1.5, 0, 1.5, -1.5, 0, 0, 1.5, 0]);
  const bin = Buffer.from(pos.buffer);
  const json = Buffer.from(JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0, 0, 0, 1] }, emissiveFactor: [1, 0, 0] }],
    buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteLength: bin.length }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1.5, -1.5, 0], max: [1.5, 1.5, 0] }],
  }));
  const pad = (b, c) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, c)]);
  const j = pad(json, 0x20), b = pad(bin, 0);
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + j.length + 8 + b.length, 8);
  const ch = (len, type) => { const x = Buffer.alloc(8); x.writeUInt32LE(len, 0); x.writeUInt32LE(type, 4); return x; };
  return Buffer.concat([head, ch(j.length, 0x4e4f534a), j, ch(b.length, 0x004e4942), b]);
}

test('scene3d: .glb model asset loads and renders with its own material', async () => {
  const dir = tmp();
  writeFileSync(join(dir, 'tri.glb'), triangleGlb());
  const s = scene([s3d([{ id: 'm', geometry: { type: 'model', asset: 'tri' } }])], { assets: { tri: { type: 'model', src: 'tri.glb' } } });
  const png = await frame(s, 0, dir);
  assert.ok(pixel(png, 32, 36)[0] > 200, `center ${pixel(png, 32, 36)}`);
  assert.ok(near(pixel(png, 3, 3), [0, 0, 0, 255]));
});

test('scene3d: the depth-of-field path matches the direct render when nothing is blurred', async () => {
  const mk = (dof) => scene([s3d([{ id: 'c', geometry: { type: 'box', size: [1.5, 1.5, 1.5] }, material: { color: '#ff4f8b' }, rotation: [20, 30, 0] }],
    { background: '#1a0f2e', environment: { preset: 'studio' }, camera: { position: [0, 0, 5], fov: 40, ...(dof ? { dof: { focus: 5, blur: 0 } } : {}) } })]);
  const a = await frame(mk(false)), b = await frame(mk(true));
  for (const [x, y] of [[3, 3], [32, 32], [26, 38]]) assert.ok(near(pixel(b, x, y), pixel(a, x, y), 4), `(${x},${y}) direct ${pixel(a, x, y)} dof ${pixel(b, x, y)}`);
});

test('scene3d motion blur: a fast object streaks, and the layer is composited once (blur done in 3D)', async () => {
  const L = s3d([{ id: 'c', geometry: { type: 'box', size: [0.3, 2, 0.3] }, material: { type: 'basic', color: '#ffffff' },
    position: { keyframes: [{ t: 0, v: [-3, 0, 0] }, { t: 4, v: [3, 0, 0] }] } }], { camera: { position: [0, 0, 5], fov: 40, dof: { focus: 5, blur: 0 } } });
  const s = scene([L]);
  s.compositions.main.motionBlur = { samples: 8, shutter: 180 };
  const e = await openEngine(s);
  try {
    await e.page.evaluate(() => window.strata.stats(true));
    const png = decode(await e.renderPng(2));
    assert.deepEqual(await e.page.evaluate(() => window.strata.stats()), { three: 1 });
    const row = [...Array(64).keys()].map((x) => pixel(png, x, 32)[0]);
    const lit = row.filter((v) => v > 10).length;
    assert.ok(lit > 12, `streak width ${lit} (${row.join(',')})`);
    assert.ok(Math.max(...row) < 200, `peak ${Math.max(...row)}`);
  } finally { await e.close(); }
});

test('scene3d: an .hdr panorama lights and reflects (environment.map)', async () => {
  const { execFileSync } = await import('node:child_process');
  const dir = tmp();
  // Equirectangular panorama: red sky, blue ground.
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=64x16', '-f', 'lavfi', '-i', 'color=c=blue:s=64x16',
    '-filter_complex', '[0][1]vstack,format=gbrpf32le', '-frames:v', '1', '-c:v', 'hdr', join(dir, 'sky.hdr')]);
  const chrome = [{ id: 'ball', geometry: { type: 'sphere', radius: 1.6 }, material: { color: '#ffffff', metalness: 1, roughness: 0.05 } }];
  const s = scene([s3d(chrome, { environment: { map: 'sky' }, toneMapping: 'none' })]);
  s.assets = { sky: { type: 'hdr', src: 'sky.hdr' } };
  assert.deepEqual(validateScene(s).errors, []);
  const png = await frame(s, 0, dir);
  const top = pixel(png, 32, 10), bottom = pixel(png, 32, 54);
  assert.ok(top[0] > top[2] + 60, `top of the ball reflects the red sky: ${top}`);
  assert.ok(bottom[2] > bottom[0] + 60, `bottom reflects the blue ground: ${bottom}`);
  const bad = scene([s3d(chrome, { environment: { map: 'nope' } })]);
  assert.match(validateScene(bad).errors.join(), /environment\.map: unknown asset "nope"/);
});
