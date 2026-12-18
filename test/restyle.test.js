import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';
import { closeBrowser } from '../src/engine.js';
import { restylePhoto, lookScene, parseParams, findLook } from '../src/restyle.js';
import { validateScene } from '../src/validate.js';
import { decode, pixel, tmp } from './helpers/png.js';

after(closeBrowser);

/** A 64x48 test photo: a bright centre on a mid-grey background. */
function photo(dir) {
  const png = new PNG({ width: 64, height: 48 });
  for (let y = 0; y < 48; y++) for (let x = 0; x < 64; x++) {
    const i = (y * 64 + x) * 4, centre = Math.hypot(x - 32, y - 24) < 10;
    png.data.set(centre ? [230, 200, 180, 255] : [120, 120, 120, 255], i);
  }
  const file = join(dir, 'photo.png');
  writeFileSync(file, PNG.sync.write(png));
  return file;
}

test('restyle: every shipped look renders a photo at its own size, and the scene validates', async () => {
  const dir = tmp(), file = photo(dir);
  for (const look of ['film', 'flash', 'cinematic', 'mono-grid']) {
    const scene = lookScene(file, [{ look }]);
    assert.deepEqual(validateScene(structuredClone(scene), { baseDir: dir }).errors, [], look);
    const { out, width, height } = await restylePhoto(file, [{ look }], { out: join(dir, `${look}.png`) });
    const img = decode(readFileSync(out));
    assert.deepEqual([width, height, img.width, img.height], [64, 48, 64, 48], look);
  }
});

test('restyle: looks do what they say', async () => {
  const dir = tmp(), file = photo(dir);
  const render = async (looks, name) => decode(readFileSync((await restylePhoto(file, looks, { out: join(dir, name) })).out));
  const mono = await render([{ look: 'mono-grid', params: { lines: 0, glow: 0 } }], 'mono.png');
  const [r, g, b] = pixel(mono, 32, 24);
  assert.ok(r === g && g === b, `mono-grid is grey: ${[r, g, b]}`);
  const neg = await render([{ look: 'mono-grid', params: { lines: 0, glow: 0, invert: 1 } }], 'neg.png');
  assert.ok(pixel(neg, 32, 24)[0] < 80 && pixel(mono, 32, 24)[0] > 180, 'invert turns the bright centre dark');
  const flash = await render([{ look: 'flash', params: { center: [0.5, 0.5] } }], 'flash.png');
  assert.ok(pixel(flash, 2, 2)[0] < 70, `flash darkens the far background: ${pixel(flash, 2, 2)}`);
  assert.ok(pixel(flash, 32, 24)[0] > 220, 'and keeps the subject bright');
  const cine = await render([{ look: 'cinematic', params: { aspect: 2.39 } }], 'cine.png');
  assert.deepEqual(pixel(cine, 32, 1).slice(0, 3), [0, 0, 0], 'letterbox bar at the top');
  assert.ok(pixel(cine, 32, 24)[0] > 0, 'picture between the bars');
});

test('restyle: params from the command line, unknown looks and names explained; CLI writes JPG', () => {
  const { def } = findLook('film');
  assert.deepEqual(parseParams(def, ['grain=0.2', 'stock=faded']), { grain: 0.2, stock: 'faded' });
  assert.throws(() => parseParams(def, ['grane=1']), /no parameter "grane".*grain/);
  assert.throws(() => findLook('sepia-dream'), /no look "sepia-dream"/);
  const dir = tmp(), file = photo(dir);
  const out = execFileSync('node', [join(import.meta.dirname, '..', 'src', 'cli.js'), 'restyle', file, '--look', 'flash,film', '--set', 'film.grain=0.1', '-o', join(dir, 'out.jpg')], { encoding: 'utf8' });
  assert.match(out, /wrote .*out\.jpg \(64x48, flash \+ film\)/);
  assert.equal(readFileSync(join(dir, 'out.jpg')).subarray(0, 2).toString('hex'), 'ffd8');
});
