// Texture and edge effects (noise, turbulent displace, roughen edges, venetian blinds), warp, adjustment layers
// and time remapping.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { openEngine, closeBrowser } from '../src/engine.js';
import { validateScene } from '../src/validate.js';
import { decode, pixel } from './helpers/png.js';

after(closeBrowser);
const W = 96;
const scene = (layers, extra = {}) => ({ version: 1, main: 'main', assets: {}, ...extra,
  compositions: { main: { width: W, height: W, fps: 30, duration: 30, background: '#000000', layers }, ...(extra.comps ?? {}) } });
async function frames(s, fs) {
  delete s.comps;
  const e = await openEngine(s);
  try { const out = []; for (const f of fs) out.push(decode(await e.renderPng(f))); return out; } finally { await e.close(); }
}
const lum = (p, x, y) => pixel(p, x, y)[0];
const count = (p, fn) => { let n = 0; for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (fn(lum(p, x, y), x, y)) n++; return n; };
const box = (effects, extra = {}) => ({ id: 'box', type: 'solid', color: '#808080', size: [64, 64], effects, ...extra });

test('noise: grain on the layer, different every frame, none where the layer is empty', async () => {
  const [a, b] = await frames(scene([box([{ type: 'noise', amount: 40 }])]), [0, 1]);
  const vals = new Set(); let diff = 0;
  for (let x = 20; x < 76; x++) { vals.add(lum(a, x, 48)); if (lum(a, x, 48) !== lum(b, x, 48)) diff++; }
  assert.ok(vals.size > 15, `grain varies: ${vals.size} levels`);
  assert.ok(diff > 30, 'new grain each frame');
  assert.equal(lum(a, 4, 4), 0, 'outside the layer stays empty');
  assert.ok(Math.abs([...vals].reduce((s, v) => s + v, 0) / vals.size - 128) < 20, 'grain is centred on the colour');
});

test('turbulent displace bends straight edges; evolution changes the bends', async () => {
  const stripe = (ev) => scene([{ id: 's', type: 'solid', color: '#ffffff', size: [W, 24], effects: [{ type: 'turbulentDisplace', amount: 8, size: 20, evolution: ev }] }]);
  const [flat] = await frames(scene([{ id: 's', type: 'solid', color: '#ffffff', size: [W, 24] }]), [0]);
  const [a] = await frames(stripe(0), [0]);
  const [b] = await frames(stripe(200), [0]);
  const edge = (p) => Array.from({ length: W }, (_, x) => { let y = 0; while (y < W && lum(p, x, y) < 128) y++; return y; });
  const ef = edge(flat), ea = edge(a), eb = edge(b);
  assert.ok(new Set(ef).size === 1, 'the plain stripe has a straight edge');
  assert.ok(new Set(ea).size > 3, `displaced edge wanders: ${[...new Set(ea)]}`);
  assert.ok(Math.max(...ea.map((y) => Math.abs(y - ef[0]))) <= 9, 'by no more than the amount');
  assert.ok(ea.some((y, x) => y !== eb[x]), 'evolution moves it');
});

test('roughen edges: a ragged outline, solid inside, nothing far away', async () => {
  const [p] = await frames(scene([box([{ type: 'roughenEdges', border: 8, size: 6, sharpness: 4 }], { color: '#ffffff' })]), [0]);
  assert.ok(lum(p, 48, 48) > 250, 'solid in the middle');
  assert.equal(lum(p, 2, 2), 0, 'nothing far outside');
  const edge = Array.from({ length: 50 }, (_, i) => { const y = 23 + i; let x = 0; while (x < W && lum(p, x, y) < 128) x++; return x; });
  assert.ok(new Set(edge).size > 3, `the left edge is ragged: ${[...new Set(edge)]}`);
  assert.ok(edge.every((x) => x >= 16 - 9 && x <= 16 + 9), 'within the border of the old edge');
});

test('venetian blinds: completion cuts that share of each stripe, along the direction', async () => {
  const blinds = (c, d = 0) => scene([{ id: 'b', type: 'solid', color: '#ffffff', size: [W, W], effects: [{ type: 'venetianBlinds', completion: c, width: 16, direction: d }] }]);
  const share = (p) => count(p, (v) => v > 128) / (W * W);
  const [none] = await frames(blinds(0), [0]);
  const [half] = await frames(blinds(50), [0]);
  const [all] = await frames(blinds(100), [0]);
  assert.equal(share(none), 1);
  assert.ok(Math.abs(share(half) - 0.5) < 0.05, `half cut: ${share(half)}`);
  assert.equal(share(all), 0);
  // direction 0: horizontal stripes, so a row is all on or all off; a column alternates
  assert.ok([0, 7, 9].every((y) => new Set(Array.from({ length: W }, (_, x) => lum(half, x, y) > 128)).size === 1));
  const [vert] = await frames(blinds(50, 90), [0]);
  assert.ok([0, 7, 9].every((x) => new Set(Array.from({ length: W }, (_, y) => lum(vert, x, y) > 128)).size === 1), '90 gives vertical stripes');
});

test('the new effects validate; bad values are named', () => {
  assert.deepEqual(validateScene(scene([box([{ type: 'noise' }, { type: 'turbulentDisplace', evolution: { expr: 'time * 360' } }, { type: 'roughenEdges' }, { type: 'venetianBlinds', completion: 30 }])])).errors, []);
  assert.match(validateScene(scene([box([{ type: 'venetianBlinds', slats: 3 }])])).errors.join(), /slats/);
});

test('warp: bulge swells the middle, arc bows the whole shape, bend 0 changes nothing', async () => {
  const bar = (fx) => scene([{ id: 'b', type: 'shape', fill: '#ffffff', shape: { kind: 'rect', size: [60, 24] }, effects: fx }]);
  const col = (p, x) => { const ys = []; for (let y = 0; y < W; y++) if (lum(p, x, y) > 128) ys.push(y); return ys; };
  const [plain] = await frames(bar([]), [0]);
  const [bulge] = await frames(bar([{ type: 'warp', style: 'bulge', bend: 60 }]), [0]);
  const [arc] = await frames(bar([{ type: 'warp', style: 'arc', bend: 50 }]), [0]);
  const [zero] = await frames(bar([{ type: 'warp', style: 'twist', bend: 0 }]), [0]);
  assert.equal(col(plain, 48).length, 24);
  assert.ok(col(bulge, 48).length >= 31, `middle taller: ${col(bulge, 48).length}`);
  assert.ok(Math.abs(col(bulge, 20).length - 24) <= 3, 'ends about as they were');
  assert.ok(col(arc, 48)[0] < col(plain, 48)[0] - 7 && Math.abs(col(arc, 48).length - 24) <= 2, 'arc lifts the middle without changing its height');
  assert.ok(Math.abs(col(arc, 20)[0] - col(plain, 20)[0]) <= 3, 'arc ends stay put');
  for (let x = 0; x < W; x += 3) assert.deepEqual(col(zero, x), col(plain, x));
  const [down] = await frames(bar([{ type: 'warp', style: 'arc', bend: -50 }]), [0]);
  assert.ok(col(down, 48)[0] > col(plain, 48)[0] + 5, 'negative bend bows the other way');
});

test('adjustment layer: its effects change what is below it, only where it has content', async () => {
  const s = scene([
    { id: 'top', type: 'solid', color: '#00ff00', size: [16, 16], transform: { position: [48, 10] } },
    { id: 'adj', type: 'solid', color: '#ffffff', size: [48, W], adjustment: true, transform: { position: [24, 48] },
      effects: [{ type: 'adjust', brightness: 50 }] },
    { id: 'base', type: 'solid', color: '#ffffff', size: [W, W] },
  ]);
  const [p] = await frames(s, [0]);
  assert.ok(Math.abs(lum(p, 10, 60) - 128) < 8, `left half darkened: ${lum(p, 10, 60)}`);
  assert.equal(lum(p, 80, 60), 255, 'right half untouched');
  assert.deepEqual(pixel(p, 48, 10).slice(0, 3), [0, 255, 0], 'layers above are not adjusted');
  s.compositions.main.layers[1].transform.opacity = 50;
  const [half] = await frames(s, [0]);
  assert.ok(Math.abs(lum(half, 10, 60) - 191) < 8, `half strength at opacity 50: ${lum(half, 10, 60)}`);
});

test('time remap: a precomp frozen, slowed, or looped with loopOut()', async () => {
  const inner = { width: W, height: W, fps: 30, duration: 30, layers: [
    { id: 'ramp', type: 'solid', color: '#ffffff', size: [W, W], transform: { opacity: { keyframes: [{ t: 0, v: 0 }, { t: 30, v: 100 }] } } }] };
  const s = (timeRemap) => ({ ...scene([{ id: 'pc', type: 'precomp', composition: 'inner', ...(timeRemap === undefined ? {} : { timeRemap }) }]),
    compositions: { main: { width: W, height: W, fps: 30, duration: 30, background: '#000000', layers: [{ id: 'pc', type: 'precomp', composition: 'inner', ...(timeRemap === undefined ? {} : { timeRemap }) }] }, inner } });
  const [n0, n15] = await frames(s(undefined), [0, 15]);
  assert.ok(lum(n0, 5, 5) < 5 && Math.abs(lum(n15, 5, 5) - 128) < 6);
  const [f0, f20] = await frames(s(0.5), [0, 20]);
  assert.ok(Math.abs(lum(f0, 5, 5) - 128) < 6 && Math.abs(lum(f20, 5, 5) - 128) < 6, 'frozen at 0.5 s');
  const loop = { keyframes: [{ t: 0, v: 0 }, { t: 10, v: 10 / 30 }], expr: 'loopOut()' };
  const [l5, l15, l25] = await frames(s(loop), [5, 15, 25]);
  assert.ok(Math.abs(lum(l5, 5, 5) - lum(l15, 5, 5)) <= 2 && Math.abs(lum(l5, 5, 5) - lum(l25, 5, 5)) <= 2, 'loops every 10 frames');
  assert.ok(Math.abs(lum(l5, 5, 5) - 43) < 6, `${lum(l5, 5, 5)}`);
});

test('posterize time: the comp animates on twos, a layer can opt back to ones', async () => {
  const mover = (extra = {}) => ({ id: 'm', type: 'solid', color: '#ffffff', size: [8, 8], ...extra,
    transform: { position: { keyframes: [{ t: 0, v: [8, 48] }, { t: 20, v: [88, 48] }] } } });
  const xOf = (p) => { for (let x = 0; x < W; x++) if (lum(p, x, 48) > 128) return x; return -1; };
  const s = scene([mover()]);
  s.compositions.main.posterizeTime = 15;
  const [a0, a1, a2, a3] = await frames(s, [0, 1, 2, 3]);
  assert.equal(xOf(a0), xOf(a1), 'frame 1 holds frame 0');
  assert.equal(xOf(a2), xOf(a3), 'frame 3 holds frame 2');
  assert.ok(xOf(a2) > xOf(a0) + 5, 'and it moves every second frame');
  s.compositions.main.layers[0].posterizeTime = 0;
  const [b0, b1] = await frames(s, [0, 1]);
  assert.ok(xOf(b1) > xOf(b0), 'posterizeTime 0 on the layer: every frame');
  assert.match(validateScene(scene([mover({ posterizeTime: -1 })])).errors.join(), /posterizeTime/);
});

test('halftone: dots as big as the picture is dark; a chosen ink colour', async () => {
  const black = scene([{ id: 'g', type: 'solid', color: '#000000', size: [W, W], effects: [{ type: 'halftone', size: 12, angle: 0 }] }]);
  black.compositions.main.background = '#ffffff';
  const [solid] = await frames(black, [0]);
  assert.ok(lum(solid, 6, 6) < 30, `black: the dot centre is ink, ${lum(solid, 6, 6)}`);
  assert.ok(count(solid, (v) => v < 128) / (W * W) > 0.9, 'and the dots all but fill their cells');
  const grey = scene([{ id: 'g', type: 'solid', color: '#808080', size: [W, W], effects: [{ type: 'halftone', size: 12, angle: 0, color: '#ff0000' }] }]);
  grey.compositions.main.background = '#ffffff';
  const [p] = await frames(grey, [0]);
  assert.deepEqual(pixel(p, 6, 6).slice(0, 3), [255, 0, 0], 'red ink at a dot centre');
  assert.deepEqual(pixel(p, 0, 0).slice(0, 3), [255, 255, 255], 'paper between the dots');
  const inked = count(p, (v, x, y) => pixel(p, x, y)[1] < 128) / (W * W);
  assert.ok(inked > 0.25 && inked < 0.6, `a mid grey is about half ink: ${inked}`);
});

test('rgb split: red and blue pulled apart around a black shape', async () => {
  // Over the whole picture (an adjustment layer), as a misregistered print: black ink on white paper.
  const s = scene([
    { id: 'press', type: 'solid', color: '#000000', size: [W, W], adjustment: true, effects: [{ type: 'rgbSplit', offset: [6, 0] }] },
    { id: 'k', type: 'solid', color: '#000000', size: [32, 32] },
    { id: 'paper', type: 'solid', color: '#ffffff', size: [W, W] },
  ]);
  const [p] = await frames(s, [0]);
  assert.deepEqual(pixel(p, 48, 48).slice(0, 3), [0, 0, 0], 'middle still black');
  const left = pixel(p, 34, 48), right = pixel(p, 61, 48);
  assert.ok(left[0] < 60 && left[2] > 200, `left fringe: blue, ${left}`);
  assert.ok(right[0] > 200 && right[2] < 60, `right fringe: red, ${right}`);
});
