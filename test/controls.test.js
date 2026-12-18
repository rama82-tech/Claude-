import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { resolveControls, describeControls } from '../src/controls.js';
import { validateScene } from '../src/validate.js';
import { openEngine, closeBrowser } from '../src/engine.js';
import { decode, pixel, near, tmp } from './helpers/png.js';

after(closeBrowser);
const CLI = join(import.meta.dirname, '..', 'src', 'cli.js');

const template = () => ({
  version: 1, main: 'm',
  controls: {
    name: { type: 'text', default: 'Ada', label: 'Who it is for' },
    accent: { type: 'color', default: '#ff0000' },
    size: { type: 'number', default: 20, min: 4, max: 40 },
    badge: { type: 'switch', default: true },
  },
  compositions: { m: { width: 40, height: 40, fps: 30, duration: 10, background: '#000000', layers: [
    { id: 'title', type: 'text', text: 'Hello {{name}}!', fontSize: 10 },
    { id: 'box', type: 'solid', color: { control: 'accent' }, size: [{ control: 'size' }, { control: 'size' }], visible: { control: 'badge' } },
  ] } },
});

test('controls: defaults, set values, {{text}} and { control } both filled', () => {
  let r = resolveControls(template());
  assert.deepEqual(r.errors, []);
  const L = r.scene.compositions.m.layers;
  assert.equal(L[0].text, 'Hello Ada!');
  assert.deepEqual([L[1].color, L[1].size, L[1].visible], ['#ff0000', [20, 20], true]);
  r = resolveControls(template(), { name: 'Grace', accent: '#00ff00', size: '30', badge: 'false' });
  assert.deepEqual(r.errors, []);
  const M = r.scene.compositions.m.layers;
  assert.deepEqual([M[0].text, M[1].color, M[1].size, M[1].visible], ['Hello Grace!', '#00ff00', [30, 30], false]);
  assert.ok(validateScene(template()).ok, 'a template validates with its defaults');
});

test('controls: wrong values and names are explained', () => {
  const errs = resolveControls(template(), { size: '99', accent: 'red', nmae: 'x' }).errors.join('\n');
  assert.match(errs, /--set size: 99 is above the maximum 40/);
  assert.match(errs, /--set accent: expected a color/);
  assert.match(errs, /no control "nmae" \(it has: name, accent, size, badge\)/);
  const s = template();
  s.compositions.m.layers[0].text = '{{nmae}}';
  assert.match(validateScene(s).errors.join('\n'), /compositions\.m\.layers\[0\]\.text: unknown control "\{\{nmae\}\}"/);
  assert.match(describeControls(template()).join('\n'), /size {2}number \(4–40\) {2}default 20/);
});

test('controls: render uses the values; CLI template lists and --set fills', async () => {
  const filled = resolveControls(template(), { accent: '#0000ff' }).scene;
  const e = await openEngine(filled);
  try { assert.ok(near(pixel(decode(await e.renderPng(0)), 20, 20), [0, 0, 255, 255], 2)); } finally { await e.close(); }
  const dir = tmp(), file = join(dir, 't.json');
  writeFileSync(file, JSON.stringify(template()));
  assert.match(execFileSync('node', [CLI, 'template', file], { encoding: 'utf8' }), /4 control\(s\)[\s\S]*accent {2}color/);
  assert.match(execFileSync('node', [CLI, 'validate', file, '--set', 'size=12'], { encoding: 'utf8' }), /^ok:/);
  assert.throws(() => execFileSync('node', [CLI, 'validate', file, '--set', 'size=2'], { stdio: 'pipe' }), /below the minimum 4/);
});

test('a scene without controls keeps {{...}} in its text', () => {
  const raw = { version: 1, main: 'm', compositions: { m: { width: 10, height: 10, fps: 30, duration: 1, layers: [{ id: 't', type: 'text', text: 'strata batch -o "{{name}}.mp4"' }] } } };
  const r = resolveControls(raw);
  assert.deepEqual(r.errors, []);
  assert.equal(r.scene.compositions.m.layers[0].text, 'strata batch -o "{{name}}.mp4"');
  assert.ok(validateScene(raw).ok);
});
