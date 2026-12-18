import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { openEngine, closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { decode, pixel, near, tmp } from './helpers/png.js';

after(closeBrowser);

const TINT = {
  name: 'tint', description: 'Mixes the layer toward a color.',
  params: {
    color: { type: 'color', default: '#0000ff' },
    amount: { type: 'number', default: 1, min: 0, max: 1 },
  },
  shader: 'vec4 effect(vec2 uv) {\n  vec4 c = pixel(uv);\n  return vec4(mix(c.rgb, color.rgb, amount), c.a);\n}',
};
const UV = { name: 'uv', params: {}, shader: 'vec4 effect(vec2 uv) { return vec4(uv.x, uv.y, 0.0, 1.0); }' };

function setup(plugins) {
  const dir = tmp();
  mkdirSync(join(dir, 'plugins'));
  for (const [id, def] of Object.entries(plugins)) writeFileSync(join(dir, 'plugins', `${id}.json`), typeof def === 'string' ? def : JSON.stringify(def));
  return dir;
}
const sceneWith = (effects, assets) => ({
  version: 1, main: 'm', assets,
  compositions: { m: { width: 40, height: 40, fps: 30, duration: 30, background: '#000000', layers: [{ id: 'red', type: 'solid', color: '#ff0000', effects }] } },
});

test('plugin effect: a shader with color and number params, animatable, defaults filled', async () => {
  const dir = setup({ tint: TINT });
  const assets = { tint: { type: 'effect', src: 'plugins/tint.json' } };
  const s = sceneWith([{ type: 'plugin', plugin: 'tint', params: { amount: { keyframes: [{ t: 0, v: 0 }, { t: 20, v: 1 }] } } }], assets);
  assert.deepEqual(validateScene(structuredClone(s), { baseDir: dir }).errors, []);
  const e = await openEngine(s, { baseDir: dir });
  try {
    assert.ok(near(pixel(decode(await e.renderPng(0)), 20, 20), [255, 0, 0, 255], 2), 'amount 0: untouched');
    const mid = pixel(decode(await e.renderPng(10)), 20, 20);
    assert.ok(near(mid, [128, 0, 128, 255], 3), `halfway: ${mid}`);
    assert.ok(near(pixel(decode(await e.renderPng(25)), 20, 20), [0, 0, 255, 255], 2), 'default color, full amount');
  } finally { await e.close(); }
});

test('plugin effect: uv runs 0..1 from the top-left corner', async () => {
  const dir = setup({ uv: UV });
  const s = sceneWith([{ type: 'plugin', plugin: 'uv' }], { uv: { type: 'effect', src: 'plugins/uv.json' } });
  const e = await openEngine(s, { baseDir: dir });
  try {
    const png = decode(await e.renderPng(0));
    const tl = pixel(png, 0, 0), br = pixel(png, 39, 39);
    assert.ok(tl[0] < 10 && tl[1] < 10, `top-left ${tl}`);
    assert.ok(br[0] > 245 && br[1] > 245, `bottom-right ${br}`);
  } finally { await e.close(); }
});

test('plugin validation: unknown params, ranges, bad definitions, missing files', () => {
  const dir = setup({
    tint: TINT,
    badname: { ...TINT, params: { 'my param': { type: 'number', default: 1 } } },
    reserved: { ...TINT, params: { uv: { type: 'number', default: 1 } } },
    noeffect: { ...TINT, shader: 'void main() {}' },
    broken: '{ not json',
  });
  const assets = Object.fromEntries(['tint', 'badname', 'reserved', 'noeffect', 'broken', 'missing'].map((id) => [id, { type: 'effect', src: `plugins/${id}.json` }]));
  const check = (effect) => validateScene(sceneWith([effect], assets), { baseDir: dir }).errors.join('\n');
  assert.match(check({ type: 'plugin', plugin: 'tint', params: { amout: 1 } }), /effects\[0\]\.params\.amout: "tint" has no parameter "amout" \(it has: color, amount\)/);
  assert.match(check({ type: 'plugin', plugin: 'tint', params: { amount: 3 } }), /params\.amount: 3 is above the maximum 1/);
  assert.match(check({ type: 'plugin', plugin: 'tint', params: { color: 5 } }), /params\.color: expected a color/);
  assert.match(check({ type: 'plugin', plugin: 'nope' }), /effects\[0\]\.plugin: unknown asset "nope"/);
  assert.match(check({ type: 'plugin', plugin: 'badname' }), /plugins\/badname\.json: params\."my param": not a valid name/);
  assert.match(check({ type: 'plugin', plugin: 'reserved' }), /params\.uv: "uv" is reserved/);
  assert.match(check({ type: 'plugin', plugin: 'noeffect' }), /shader must define vec4 effect\(vec2 uv\)/);
  assert.match(check({ type: 'plugin', plugin: 'broken' }), /broken\.json: invalid JSON/);
  assert.match(check({ type: 'plugin', plugin: 'missing' }), /missing\.json: cannot read file/);
  // Without a base directory the scene still validates structurally (plugin files are checked when rendering).
  assert.deepEqual(validateScene(sceneWith([{ type: 'plugin', plugin: 'tint', params: { amount: 3 } }], assets)).errors, []);
});

test('a shader that does not compile fails the render with the plugin named', async () => {
  const dir = setup({ oops: { name: 'oops', params: {}, shader: 'vec4 effect(vec2 uv) { return nonsense; }' } });
  const s = sceneWith([{ type: 'plugin', plugin: 'oops' }], { oops: { type: 'effect', src: 'plugins/oops.json' } });
  const e = await openEngine(s, { baseDir: dir });
  try {
    await assert.rejects(e.renderPng(0), /plugin "oops".*nonsense/s);
  } finally { await e.close(); }
});

test('strata validate checks plugin params', () => {
  const dir = setup({ tint: TINT });
  const file = join(dir, 'scene.json');
  writeFileSync(file, JSON.stringify(sceneWith([{ type: 'plugin', plugin: 'tint', params: { amount: -1 } }], { tint: { type: 'effect', src: 'plugins/tint.json' } })));
  let out = '';
  try { execFileSync('node', [join(import.meta.dirname, '..', 'src', 'cli.js'), 'validate', file], { encoding: 'utf8', stdio: 'pipe' }); } catch (err) { out = err.stdout + err.stderr; }
  assert.match(out, /params\.amount: -1 is below the minimum 0/);
});

test('shipped plugins compile; print is neutral at zero and fixed in time unless it boils', async () => {
  const root = join(import.meta.dirname, '..');
  const assets = Object.fromEntries(['rgb-split', 'scanlines', 'halftone', 'print'].map((id) => [id, { type: 'effect', src: `plugins/${id}.json` }]));
  for (const id of ['rgb-split', 'scanlines', 'halftone']) {
    const e = await openEngine(sceneWith([{ type: 'plugin', plugin: id }], assets), { baseDir: root });
    try { await e.renderPng(0); } finally { await e.close(); }
  }
  const flat = { paper: '#000000', grain: 0, speckle: 0, wear: 0, folds: 0 };
  let e = await openEngine(sceneWith([{ type: 'plugin', plugin: 'print', params: flat }], assets), { baseDir: root });
  try {
    assert.ok(near(pixel(decode(await e.renderPng(0)), 20, 20), [255, 0, 0, 255], 2), 'all settings at zero: untouched');
  } finally { await e.close(); }
  e = await openEngine(sceneWith([{ type: 'plugin', plugin: 'print', params: { grain: 1, speckle: 1 } }], assets), { baseDir: root });
  try {
    const a = decode(await e.renderPng(0)), b = decode(await e.renderPng(20));
    assert.deepEqual(a.data, b.data, 'boil 0: the paper does not change between frames');
    const vals = new Set(); for (let x = 0; x < 40; x++) vals.add(pixel(a, x, 20)[0]);
    assert.ok(vals.size > 4, 'grain varies across the sheet');
  } finally { await e.close(); }
});
