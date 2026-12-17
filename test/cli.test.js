import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmp, scene, decode } from './helpers/png.js';
import { readFileSync } from 'node:fs';

const CLI = new URL('../src/cli.js', import.meta.url).pathname;
const cli = (...args) => spawnSync('node', [CLI, ...args], { encoding: 'utf8' });

function sceneFile() {
  const dir = tmp();
  const s = scene([
    { id: 'box', type: 'shape', shape: { kind: 'rect', size: [16, 16] }, fill: '#ff8800',
      transform: { rotation: { keyframes: [{ t: 0, v: 0 }, { t: 29, v: 180 }] } } },
  ]);
  const file = join(dir, 'scene.json');
  writeFileSync(file, JSON.stringify(s));
  return { dir, file };
}

test('validate: ok and failing scenes', () => {
  const { dir, file } = sceneFile();
  const ok = cli('validate', file);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /ok/);
  const bad = join(dir, 'bad.json');
  writeFileSync(bad, JSON.stringify({ version: 1, main: 'x', compositions: {} }));
  const r = cli('validate', bad);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /main: unknown composition "x"/);
  writeFileSync(bad, '{nope');
  const j = cli('validate', bad);
  assert.equal(j.status, 1);
  assert.match(j.stderr, /invalid JSON/);
});

test('render mp4 has the right duration', () => {
  const { dir, file } = sceneFile();
  const out = join(dir, 'out.mp4');
  const r = cli('render', file, '-o', out);
  assert.equal(r.status, 0, r.stderr);
  const dur = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], { encoding: 'utf8' }));
  assert.ok(Math.abs(dur - 1) < 0.1, `duration ${dur}`);
});

test('render gif, webm and png directory', () => {
  const { dir, file } = sceneFile();
  assert.equal(cli('render', file, '-o', join(dir, 'a.gif'), '--to', '5').status, 0);
  assert.ok(existsSync(join(dir, 'a.gif')));
  assert.equal(cli('render', file, '-o', join(dir, 'a.webm'), '--to', '5').status, 0);
  assert.ok(existsSync(join(dir, 'a.webm')));
  const r = cli('render', file, '-o', join(dir, 'frames') + '/', '--from', '2', '--to', '6');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(join(dir, 'frames')).sort(), ['00002.png', '00003.png', '00004.png', '00005.png']);
});

test('preview writes frames and a contact sheet', () => {
  const { dir, file } = sceneFile();
  const out = join(dir, 'pv');
  const r = cli('preview', file, '--frames', '0,15', '--out', out, '--scale', '1');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(out).sort(), ['frame_00000.png', 'frame_00015.png', 'sheet.png']);
  assert.equal(decode(readFileSync(join(out, 'frame_00000.png'))).width, 64);
  assert.match(r.stdout, /sheet\.png/);
});

test('preview rejects out-of-range frames', () => {
  const { file } = sceneFile();
  const r = cli('preview', file, '--frames', '99');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /frame 99 is outside 0\.\.29/);
});

test('schema prints JSON schema', () => {
  const r = cli('schema', '--json');
  assert.equal(r.status, 0);
  assert.ok(JSON.parse(r.stdout).properties.compositions);
});
