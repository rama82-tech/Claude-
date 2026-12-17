import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateScene } from '../src/validate.js';
import { previewScene } from '../src/preview.js';
import { closeBrowser } from '../src/engine.js';
import { decode } from './helpers/png.js';

after(closeBrowser);
const dir = new URL('../examples/', import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

test('there are at least three examples', () => assert.ok(files.length >= 3, files.join()));

for (const f of files) {
  test(`example ${f} validates and previews with visible content`, async () => {
    const raw = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    const v = validateScene(raw);
    assert.deepEqual(v.errors, []);
    const r = await previewScene(raw, { baseDir: dir, scale: 0.25, sheet: false });
    // The last preview frame should not be a single flat colour.
    const png = decode(r.pngs[r.pngs.length - 1]);
    const colours = new Set();
    for (let i = 0; i < png.data.length; i += 4 * 97) colours.add(png.data.readUInt32BE(i));
    assert.ok(colours.size > 3, `${f}: last frame looks blank`);
  });
}

test('scene-format guide mentions every layer type and effect', () => {
  const doc = readFileSync(new URL('../docs/scene-format.md', import.meta.url), 'utf8');
  for (const w of ['solid', 'shape', 'text', 'image', 'video', 'precomp', 'null', 'blur', 'dropShadow', 'glow', 'adjust', 'fill', 'matte', 'masks', 'startOffset']) {
    assert.ok(doc.includes(w), `guide is missing "${w}"`);
  }
});
