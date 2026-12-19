// End-to-end: drive the Studio in headless Chromium and check the file on disk.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { startStudio } from '../src/studio/server.js';
import { tmp, scene } from './helpers/png.js';

let srv, browser, page, file;
const errors = [];
const onDisk = () => JSON.parse(readFileSync(file, 'utf8'));
const waitFor = async (fn, ms = 5000) => {
  const t0 = Date.now();
  for (;;) {
    try { if (fn()) return; } catch {}
    if (Date.now() - t0 > ms) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 50));
  }
};

before(async () => {
  file = join(tmp(), 'scene.json');
  writeFileSync(file, JSON.stringify(scene([
    { id: 'title', type: 'text', text: 'Hi' },
    { id: 'bg', type: 'solid', color: '#202040' },
  ]), null, 2));
  srv = await startStudio(file, { port: 0 });
  browser = await chromium.launch({ executablePath: process.env.STRATA_CHROMIUM_PATH || undefined });
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(srv.url);
  await page.waitForSelector('body.ready');
});
after(async () => { await browser?.close(); await srv?.close(); });

test('loads with layers in the timeline and no errors', async () => {
  assert.deepEqual(await page.$$eval('.row.layer .lname', (els) => els.map((e) => e.textContent)), ['title', 'bg']);
  assert.deepEqual(errors, []);
});

test('editing opacity in the properties panel autosaves to disk', async () => {
  await page.click('.row.layer .lname:text-is("title")');
  const opacity = page.locator('.prow', { hasText: 'Opacity' }).locator('input.num');
  await opacity.fill('40');
  await opacity.press('Enter');
  await waitFor(() => onDisk().compositions.main.layers[0].transform.opacity === 40);
});

test('stopwatch + a change at another frame creates keyframes', async () => {
  const rotRow = page.locator('.prow', { hasText: 'Rotation' });
  await rotRow.locator('button.stopwatch').click();
  await page.keyboard.press('Shift+ArrowRight'); // frame 10
  const input = page.locator('.prow', { hasText: 'Rotation' }).locator('input.num');
  await input.fill('90');
  await input.press('Enter');
  await waitFor(() => {
    const r = onDisk().compositions.main.layers[0].transform.rotation;
    return r.keyframes.length === 2 && r.keyframes[1].t === 10 && r.keyframes[1].v === 90;
  });
  await page.click('.row.layer.sel .twisty');
  assert.equal(await page.locator('.row.prop .key').count(), 2);
});

test('undo reverts the last change', async () => {
  await page.keyboard.press('Control+z');
  await waitFor(() => onDisk().compositions.main.layers[0].transform.rotation.keyframes.length === 1);
});

test('adding a layer from the toolbar', async () => {
  await page.selectOption('#addlayer', 'ellipse');
  await waitFor(() => onDisk().compositions.main.layers[0].type === 'shape');
  assert.equal(onDisk().compositions.main.layers[0].shape.kind, 'ellipse');
});

test('an external edit (an agent) reloads the editor', async () => {
  const s = onDisk();
  s.compositions.main.layers.push({ id: 'fromAgent', type: 'null' });
  writeFileSync(file, JSON.stringify(s, null, 2));
  await page.waitForSelector('.row.layer .lname:text-is("fromAgent")', { timeout: 5000 });
});

test('the viewer shows the rendered frame', async () => {
  const lit = await page.evaluate(() => {
    const c = document.querySelector('canvas.view');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0, total = 0;
    for (let i = 0; i < d.length; i += 4 * 7) { total++; if (d[i + 3] > 0) n++; }
    return n / total;
  });
  assert.ok(lit > 0.95, `opaque share=${lit}`);
  assert.deepEqual(errors, []);
});

test('adding a 3D scene renders it in the viewer and shows the 3D panels', async () => {
  await page.selectOption('#addlayer', 'scene3d');
  await waitFor(() => onDisk().compositions.main.layers[0].type === 'scene3d');
  const titles = await page.$$eval('#props h3', (els) => els.map((e) => e.textContent));
  for (const t of ['Camera', 'Scene', 'Lights', 'Objects']) assert.ok(titles.includes(t), `missing ${t} in ${titles}`);
  await page.selectOption('#props select:has(option[value="torus"])', 'torus');
  await waitFor(() => onDisk().compositions.main.layers[0].objects.some((o) => o.id === 'torus1'));
  await page.waitForFunction(() => {
    const c = document.querySelector('canvas.view');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 140 && d[i + 2] > 90 && d[i + 2] < 200) return true; // the pink box
    return false;
  }, null, { timeout: 10000 });
  assert.deepEqual(errors, []);
});

test('graph editor: shows the curves, eases keys and drags a handle; motion blur switch', async () => {
  const s = onDisk();
  s.compositions.main.layers.unshift({ id: 'mover', type: 'solid', color: '#ffffff', size: [10, 10],
    transform: { position: { keyframes: [{ t: 0, v: [10, 10] }, { t: 20, v: [50, 30] }] } } });
  writeFileSync(file, JSON.stringify(s, null, 2));
  await page.waitForSelector('.row.layer .lname:text-is("mover")');
  await page.evaluate(() => { const st = window.studio.store; st.sel = { layer: 'mover', key: null, prop: ['transform', 'position'] }; st.graph = false; });
  await page.keyboard.press('g');
  await page.waitForSelector('.graph-svg');
  assert.equal(await page.locator('.graph-svg path.curve').count(), 2);
  assert.equal(await page.locator('.graph-svg .handle').count(), 2);
  await page.click('.graph-name button:text-is("Ease")');
  await waitFor(() => JSON.stringify(onDisk().compositions.main.layers[0].transform.position.keyframes[0].ease) === '[0.33,0,0.67,1]');
  const knob = page.locator('.graph-svg .handle[data-which="1"]');
  const b = await knob.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 150, b.y - 20, { steps: 6 });
  await page.mouse.up();
  await waitFor(() => onDisk().compositions.main.layers[0].transform.position.keyframes[0].ease[0] > 0.4);
  await page.keyboard.press('Escape');
  await page.locator('.prow:has(label:text-is("Motion blur")) input[type=checkbox]').check();
  await waitFor(() => JSON.stringify(onDisk().compositions.main.motionBlur) === '{"samples":8,"shutter":180}');
  assert.deepEqual(errors, []);
});

test('expressions and text animators from the properties panel', async () => {
  await page.locator('.row.layer .lname:text-is("title")').click();
  // ƒ on Rotation adds an expression; editing the formula saves it.
  await page.locator('.prow:has(label:text-is("Rotation°")) button.fx-toggle').click();
  await waitFor(() => onDisk().compositions.main.layers.find((l) => l.id === 'title').transform.rotation.expr === 'wiggle(2, 20)');
  await page.locator('textarea.expr').fill('time * 90');
  await page.locator('textarea.expr').dispatchEvent('change');
  await waitFor(() => onDisk().compositions.main.layers.find((l) => l.id === 'title').transform.rotation.expr === 'time * 90');
  // Add an animator preset, then switch its selector to a range.
  await page.locator('select:has(option:text-is("+ Add animator…"))').selectOption('Fade up by letter');
  await waitFor(() => onDisk().compositions.main.layers.find((l) => l.id === 'title').animators?.[0]?.stagger?.duration === 14);
  await page.locator('.prow:has(label:text-is("Selector")) select').selectOption('range');
  await waitFor(() => onDisk().compositions.main.layers.find((l) => l.id === 'title').animators[0].range?.end === 50);
  assert.equal(await page.locator('.prow:has(label:text-is("Shape"))').count(), 1);
  assert.deepEqual(errors, []);
});

test('a fill becomes a gradient, then radial with a third stop', async () => {
  const bg = () => onDisk().compositions.main.layers.find((l) => l.id === 'bg').color;
  await page.locator('.row.layer .lname:text-is("bg")').click();
  await page.locator('button:text-is("Make gradient")').click();
  await waitFor(() => bg().gradient === 'linear' && bg().stops[0].color === '#202040' && bg().stops.length === 2);
  await page.locator('.prow:has(label:text-is("Color")) select').selectOption('radial');
  await waitFor(() => bg().gradient === 'radial');
  await page.locator('button:text-is("+ Stop")').click();
  await waitFor(() => bg().stops.length === 3 && bg().stops[1].at === 50);
  assert.equal(await page.locator('.prow:has(label:text-is("Radius"))').count(), 1);
  await page.locator('.prow:has(label:text-is("Stop 2")) button.stopwatch').click();
  await waitFor(() => Array.isArray(bg().stops[1].color.keyframes));
  await page.locator('button:text-is("Solid")').click();
  await waitFor(() => bg() === '#202040');
  assert.deepEqual(errors, []);
});

test('shape tools: star, dashes, a cut, wiggle and repeat from the panel', async () => {
  const s = onDisk();
  s.compositions.main.layers.unshift({ id: 'badge', type: 'shape', shape: { kind: 'rect', size: [40, 40] }, fill: '#ffffff', stroke: { color: '#ff0000', width: 2 } });
  writeFileSync(file, JSON.stringify(s, null, 2));
  await page.waitForSelector('.row.layer .lname:text-is("badge")');
  await page.locator('.row.layer .lname:text-is("badge")').click();
  const L = () => onDisk().compositions.main.layers.find((l) => l.id === 'badge');
  await page.waitForSelector('#props .btnrow button:text-is("Cut")');
  assert.doesNotMatch(await page.locator('#props').innerText(), /null/, 'tools not in use leave no text behind');
  await page.locator('.prow:has(label:text-is("Kind")) select').first().selectOption('star');
  await waitFor(() => L().shape.kind === 'star');
  assert.equal(await page.locator('.prow:has(label:text-is("Inner radius"))').count(), 1);
  await page.locator('input.dash').fill('8, 4');
  await page.locator('input.dash').press('Enter');
  await waitFor(() => JSON.stringify(L().stroke.dash) === '[8,4]');
  await page.locator('.btnrow button:text-is("Cut")').click();
  await waitFor(() => L().shape.combine?.[0]?.kind === 'ellipse');
  await page.locator('.btnrow button:text-is("Wiggle")').click();
  await waitFor(() => L().shape.wiggle?.amount === 8);
  await page.locator('.btnrow button:text-is("Repeat")').click();
  await waitFor(() => L().repeat?.copies === 5);
  await page.locator('button:text-is("Remove repeat")').click();
  await waitFor(() => L().repeat === undefined);
  assert.deepEqual(errors, []);
});

test('text to shapes, then sequence the letters, from the panel', async () => {
  const s = onDisk();
  s.assets = { ...(s.assets ?? {}), dm: { type: 'font', src: new URL('../examples/step6/fonts/DMSans-Regular.ttf', import.meta.url).pathname, family: 'DM Sans' } };
  s.compositions.main.layers.unshift({ id: 'word', type: 'text', text: 'TO', fontFamily: 'DM Sans' });
  writeFileSync(file, JSON.stringify(s, null, 2));
  await page.waitForSelector('.row.layer .lname:text-is("word")');
  await page.locator('.row.layer .lname:text-is("word")').click();
  await page.locator('button:text-is("Create shapes from text")').click();
  const L = () => onDisk().compositions.main.layers;
  await waitFor(() => L().find((l) => l.id === 'word')?.type === 'null' && L().some((l) => l.id === 'word-O'));
  await page.waitForSelector('.row.layer .lname:text-is("word-O")');
  await page.locator('.row.layer .lname:text-is("word")').click();
  await page.locator('.prow:has(label:text-is("Sequence children")) button:text-is("Sequence")').click();
  await waitFor(() => L().find((l) => l.id === 'word-O').startOffset === 3);
  assert.deepEqual(errors, []);
});

test('puppet pins: click to stick pins in, drag one in the viewer', async () => {
  await page.locator('.row.layer .lname:text-is("bg")').click();
  const frameBox = await page.locator('canvas.overlay').boundingBox();
  const at = (fx, fy) => [frameBox.x + frameBox.width * fx, frameBox.y + frameBox.height * fy];
  for (const [fx, fy] of [[0.25, 0.5], [0.75, 0.5]]) {
    await page.locator('button:text-is("+ Stick in a pin…")').first().click();
    await page.mouse.click(...at(fx, fy));
  }
  const bg = () => onDisk().compositions.main.layers.find((l) => l.id === 'bg');
  await waitFor(() => bg().puppet?.pins.length === 2);
  const [p1, p2] = bg().puppet.pins;
  assert.ok(p2.at[0] > p1.at[0] + 5, `pins placed left and right: ${JSON.stringify(bg().puppet)}`);
  // drag the right pin down
  const [x, y] = at(0.75, 0.5);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 40, { steps: 5 });
  await page.mouse.up();
  await waitFor(() => bg().puppet.pins[1].position?.[1] > p2.at[1] + 3);
  assert.deepEqual(bg().transform?.position, undefined, 'the layer itself did not move');
  assert.equal(await page.locator('.prow:has(label:text-is("pin2"))').count(), 1);
  assert.deepEqual(errors, []);
});

test('plugin effects: offered in Add effect, their params edited in the panel', async () => {
  writeFileSync(join(file, '..', 'tint.json'), JSON.stringify({
    name: 'Tint', params: { amount: { type: 'number', default: 0.5, min: 0, max: 1 }, mode: { type: 'choice', options: ['soft', 'hard'], default: 'soft' } },
    shader: 'vec4 effect(vec2 uv) { vec4 c = pixel(uv); return vec4(mix(c.rgb, vec3(0.0, 0.0, 1.0), amount), c.a); }',
  }));
  const s = onDisk();
  s.assets = { ...(s.assets ?? {}), tint: { type: 'effect', src: 'tint.json' } };
  writeFileSync(file, JSON.stringify(s, null, 2));
  await page.waitForFunction(() => document.querySelector('select option[value="plugin:tint"]') || document.querySelector('.row.layer'));
  await page.click('.row.layer .lname:text-is("bg")');
  const add = page.locator('select', { has: page.locator('option[value="plugin:tint"]') });
  await add.selectOption('plugin:tint');
  await waitFor(() => onDisk().compositions.main.layers.find((l) => l.id === 'bg').effects?.[0]?.plugin === 'tint');
  const amount = page.locator('.fx .prow', { hasText: 'amount' }).locator('input.num');
  await amount.fill('0.8');
  await amount.press('Enter');
  await waitFor(() => onDisk().compositions.main.layers.find((l) => l.id === 'bg').effects[0].params?.amount === 0.8);
  assert.equal(await page.locator('.fx .fxhead b').first().textContent(), 'Tint');
  assert.deepEqual(errors, []);
});

test('motion path and tilt from the transform section', async () => {
  await page.locator('.row.layer .lname:text-is("bg")').click();
  await page.locator('.prow:has(label:text-is("Motion path")) button:text-is("Follow a path")').click();
  const bg = () => onDisk().compositions.main.layers.find((l) => l.id === 'bg');
  await waitFor(() => bg().transform?.motionPath?.progress?.keyframes?.length === 2 && bg().transform.position === undefined);
  await page.locator('.prow:has(label:text-is("Turn with path")) input').check();
  await waitFor(() => bg().transform.motionPath.orient === true);
  const tilt = page.locator('.prow:has(label:text-is("Tilt X°")) input.num');
  await tilt.fill('30');
  await tilt.press('Enter');
  await waitFor(() => bg().transform.rotationX === 30);
  await page.waitForSelector('.prow:has(label:text-is("Perspective"))');
  await page.locator('.prow:has(label:text-is("Path")) button:text-is("×")').click();
  await waitFor(() => !bg().transform.motionPath && Array.isArray(bg().transform.position));
  assert.deepEqual(errors, []);
});

test('effects round 3 in the panel: warp style, a noise checkbox, an adjustment layer', async () => {
  await page.locator('.row.layer .lname:text-is("bg")').click();
  const bg = () => onDisk().compositions.main.layers.find((l) => l.id === 'bg');
  await page.locator('select:has(option:text-is("+ Add effect…"))').selectOption('warp');
  await waitFor(() => bg().effects?.some((e) => e.type === 'warp'));
  await page.locator('.fx:has(b:text-is("warp")) .prow:has(label:text-is("style")) select').selectOption('bulge');
  await waitFor(() => bg().effects.find((e) => e.type === 'warp').style === 'bulge');
  await page.locator('select:has(option:text-is("+ Add effect…"))').selectOption('noise');
  await page.locator('.fx:has(b:text-is("noise")) .prow:has(label:text-is("colored")) input').check();
  await waitFor(() => bg().effects.find((e) => e.type === 'noise')?.colored === true);
  await page.locator('.prow:has(label:text-is("Adjustment layer")) input').check();
  await waitFor(() => bg().adjustment === true);
  assert.deepEqual(errors, []);
});
