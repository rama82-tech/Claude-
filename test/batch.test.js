import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { parseCsv, planBatch, outputFor, renderBatch } from '../src/batch.js';
import { closeBrowser } from '../src/engine.js';
import { decode, pixel, near, tmp, writePng } from './helpers/png.js';

after(closeBrowser);
const CLI = join(import.meta.dirname, '..', 'src', 'cli.js');

const template = () => ({
  version: 1, main: 'm',
  controls: {
    name: { type: 'text', default: 'Ada' },
    accent: { type: 'color', default: '#ff0000' },
    size: { type: 'number', default: 20, min: 4, max: 40 },
  },
  compositions: { m: { width: 40, height: 40, fps: 30, duration: 4, background: '#000000', layers: [
    { id: 'box', type: 'solid', color: { control: 'accent' }, size: [{ control: 'size' }, { control: 'size' }] },
    { id: 'title', type: 'text', text: '{{name}}', fontSize: 6, visible: false },
  ] } },
});

test('CSV: quotes, escaped quotes, commas and newlines in fields, CRLF, BOM, blank lines', () => {
  const rows = parseCsv('\uFEFFname,note\r\n"Smith, Jo","said ""hi""\nthen left"\r\n\r\nAda,plain\n');
  assert.deepEqual(rows, [{ name: 'Smith, Jo', note: 'said "hi"\nthen left' }, { name: 'Ada', note: 'plain' }]);
  assert.throws(() => parseCsv('a,b\n1\n'), /row 1: 1 fields, the header has 2/);
  assert.throws(() => parseCsv('a,a\n1,2\n'), /column "a" appears twice/);
  assert.throws(() => parseCsv('a\n"open\n'), /never closed/);
});

test('output pattern: columns, row numbers padded, unsafe characters made safe', () => {
  assert.equal(outputFor('out/{{name}}-{{#}}.mp4', { name: 'A/B: "x"' }, 2, 12), 'out/A-B- -x--03.mp4');
  assert.throws(() => outputFor('{{nope}}.mp4', { name: 'a' }, 0, 1), /no column "nope"/);
});

test('plan: every row is checked first, and all problems are reported together', () => {
  const rows = [
    { name: 'Ada', accent: '#00ff00', size: '10' },
    { name: 'Bob', accent: 'green', size: '50' },
    { name: 'Cy', colour: '#0000ff' },
    { name: 'Ada', size: '12' },
  ];
  const { jobs, errors } = planBatch(template(), rows, { baseDir: tmp(), output: 'out/{{name}}.mp4' });
  assert.deepEqual(jobs.map((j) => j.row), [1], 'only row 1 is good');
  assert.ok(errors.some((e) => /^row 2: accent: expected a color/.test(e)), errors.join('\n'));
  assert.ok(errors.some((e) => /^row 2: size: 50 is above the maximum 40/.test(e)));
  assert.ok(errors.some((e) => /^row 3: colour: this scene has no control "colour"/.test(e)));
  assert.ok(errors.some((e) => /^row 4: writes .*Ada\.mp4, the same file as row 1/.test(e)));
  assert.ok(planBatch(template(), rows, { baseDir: tmp(), output: 'out/same.mp4' }).errors.some((e) => /would overwrite the same file/.test(e)));
  assert.match(planBatch({ ...template(), controls: undefined }, rows, { baseDir: tmp(), output: '{{#}}.mp4' }).errors[0], /no controls/);
});

test('renderBatch: one still per row from a CSV, image controls relative to the data file', async () => {
  const dir = tmp();
  const t = template();
  t.controls.logo = { type: 'image', default: 'blank.png' };
  t.assets = { logo: { type: 'image', src: { control: 'logo' } } };
  t.compositions.m.layers.unshift({ id: 'logo', type: 'image', asset: 'logo', transform: { position: [35, 35], scale: [500, 500] } });
  writePng(dir, 'blank.png', 2, 2, [0, 0, 0, 0]);
  writePng(dir, 'white.png', 2, 2, [255, 255, 255, 255]);
  writeFileSync(join(dir, 't.json'), JSON.stringify(t));
  writeFileSync(join(dir, 'rows.csv'), 'name,accent,size,logo,_slug\nAda,#00ff00,10,white.png,first\nBob,#0000ff,30,blank.png,second\n');
  const seen = [];
  const r = await renderBatch(join(dir, 't.json'), { data: join(dir, 'rows.csv'), output: join(dir, 'out', '{{_slug}}.png'), onProgress: (i, n) => seen.push(`${i}/${n}`) });
  assert.deepEqual(r.outputs.map((x) => x.row), [1, 2]);
  assert.deepEqual(seen, ['1/2', '2/2']);
  const a = decode(readFileSync(join(dir, 'out', 'first.png'))), b = decode(readFileSync(join(dir, 'out', 'second.png')));
  assert.ok(near(pixel(a, 20, 20), [0, 255, 0, 255]) && near(pixel(a, 8, 8), [0, 0, 0, 255]), 'row 1: small green box');
  assert.ok(near(pixel(b, 20, 20), [0, 0, 255, 255]) && near(pixel(b, 8, 8), [0, 0, 255, 255]), 'row 2: big blue box');
  assert.ok(near(pixel(a, 35, 35), [255, 255, 255, 255]), 'row 1: logo from white.png next to rows.csv');
  assert.ok(near(pixel(b, 35, 35), [0, 0, 0, 255]), 'row 2: no logo');
});

test('CLI batch renders videos from JSON rows; a bad row stops everything before rendering', () => {
  const dir = tmp();
  writeFileSync(join(dir, 't.json'), JSON.stringify(template()));
  writeFileSync(join(dir, 'rows.json'), JSON.stringify([{ name: 'Ada', size: 8 }, { name: 'Bob', accent: '#ffffff' }]));
  const out = execFileSync('node', [CLI, 'batch', join(dir, 't.json'), '--data', join(dir, 'rows.json'), '-o', join(dir, 'v', '{{#}}-{{name}}.mp4')], { encoding: 'utf8' });
  assert.match(out, /rendered 2 version\(s\)/);
  assert.deepEqual(readdirSync(join(dir, 'v')).sort(), ['1-Ada.mp4', '2-Bob.mp4']);
  writeFileSync(join(dir, 'bad.json'), JSON.stringify([{ name: 'Ok' }, { name: 'Bad', size: 1 }]));
  const r = spawnSync('node', [CLI, 'batch', join(dir, 't.json'), '--data', join(dir, 'bad.json'), '-o', join(dir, 'w', '{{name}}.mp4')], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /row 2: size: 1 is below the minimum 4/);
  assert.ok(!existsSync(join(dir, 'w')), 'nothing rendered');
});

test('CLI run: a script drives the API with arguments', () => {
  const dir = tmp();
  writeFileSync(join(dir, 't.json'), JSON.stringify(template()));
  writeFileSync(join(dir, 'go.mjs'), `
    export default async ({ strata, args }) => {
      const scene = await strata.readScene(args[0]);
      scene.compositions.m.background = '#123456';
      await strata.saveScene(args[1], scene);
      const v = strata.validateScene(scene);
      console.log('valid', v.ok, Object.keys(strata).includes('renderBatch'));
    };`);
  const out = execFileSync('node', [CLI, 'run', join(dir, 'go.mjs'), join(dir, 't.json'), join(dir, 'u.json'), '--loose'], { encoding: 'utf8' });
  assert.match(out, /valid true true/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'u.json'), 'utf8')).compositions.m.background, '#123456');
  writeFileSync(join(dir, 'nodefault.mjs'), 'export const x = 1;');
  const r = spawnSync('node', [CLI, 'run', join(dir, 'nodefault.mjs')], { encoding: 'utf8' });
  assert.match(r.stderr, /must export a default function/);
});
