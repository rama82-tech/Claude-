import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import pngjs from 'pngjs';
import { exportLottie, svgToShapes } from '../src/lottie.js';
import { openEngine, closeBrowser } from '../src/engine.js';
import { decode, tmp } from './helpers/png.js';

const require = createRequire(import.meta.url);
const PLAYER = readFileSync(require.resolve('lottie-web/build/player/lottie.min.js'), 'utf8');
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); await closeBrowser(); });

/** Frames of a Lottie animation drawn by the real lottie-web player (SVG renderer), as decoded PNGs. */
async function lottieFrames(anim, frames) {
  const page = await browser.newPage({ viewport: { width: anim.w, height: anim.h } });
  try {
    await page.setContent(`<html><body style="margin:0;background:#000"><div id="a" style="width:${anim.w}px;height:${anim.h}px"></div></body></html>`);
    await page.addScriptTag({ content: PLAYER });
    await page.evaluate((data) => {
      window.anim = window.lottie.loadAnimation({ container: document.getElementById('a'), renderer: 'svg', loop: false, autoplay: false, animationData: data });
      return new Promise((r) => (window.anim.isLoaded ? r() : window.anim.addEventListener('DOMLoaded', r)));
    }, anim);
    const out = [];
    for (const f of frames) {
      await page.evaluate((n) => window.anim.goToAndStop(n, true), f);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      out.push(decode(await page.screenshot({ clip: { x: 0, y: 0, width: anim.w, height: anim.h } })));
    }
    return out;
  } finally { await page.close(); }
}
/** Mean absolute difference per channel (0-255) between two same-size images. */
function meanDiff(a, b) {
  let s = 0;
  for (let i = 0; i < a.data.length; i += 4) for (let c = 0; c < 3; c++) s += Math.abs(a.data[i + c] - b.data[i + c]);
  return s / (a.width * a.height * 3);
}

// One scene that touches most of what the exporter maps. The comp background is black, as is the player page.
function testScene(dir) {
  const png = new pngjs.PNG({ width: 40, height: 20 });
  for (let i = 0; i < 40 * 20; i++) png.data.set(i % 40 < 20 ? [255, 200, 0, 255] : [0, 160, 255, 255], i * 4);
  writeFileSync(join(dir, 'chip.png'), pngjs.PNG.sync.write(png));
  return {
    version: 1, main: 'main',
    assets: { chip: { type: 'image', src: 'chip.png' } },
    compositions: {
      main: { width: 320, height: 180, fps: 30, duration: 30, background: '#000000', layers: [
        { id: 'rig', type: 'null', transform: { position: { keyframes: [{ t: 0, v: [80, 60], ease: 'easeInOut' }, { t: 29, v: [240, 60] }] }, rotation: { keyframes: [{ t: 0, v: 0, ease: [0.3, 0, 0.2, 1] }, { t: 29, v: 90 }] } } },
        { id: 'box', type: 'shape', parent: 'rig', shape: { kind: 'rect', size: [50, 30], radius: 8 }, fill: '#ff4f8b', stroke: { color: '#ffffff', width: 4 } },
        { id: 'ring', type: 'shape', shape: { kind: 'ellipse', size: [60, 60] }, stroke: { color: '#22ccff', width: 6, cap: 'round', trimEnd: { keyframes: [{ t: 0, v: 0, ease: 'easeOut' }, { t: 20, v: 100 }] } }, transform: { position: [70, 130] } },
        { id: 'tri', type: 'shape', shape: { kind: 'path', d: 'M0,-25 L25,20 Q0,30 -25,20 Z' }, fill: '#ffd166', transform: { position: [160, 130], scale: { keyframes: [{ t: 0, v: [60, 60], ease: 'easeOut' }, { t: 15, v: [100, 100], ease: 'hold' }, { t: 22, v: [80, 80] }] }, opacity: { keyframes: [{ t: 0, v: 20 }, { t: 10, v: 100 }] } } },
        { id: 'chip', type: 'image', asset: 'chip', transform: { position: { expr: '[255, 130 + 10 * sin(time * 6)]' } } },
        { id: 'inner', type: 'precomp', composition: 'badge', transform: { position: [285, 30] } },
        { id: 'cut', type: 'shape', shape: { kind: 'rect', size: [70, 30] }, fill: '#ffffff', transform: { position: [160, 30] } },
        { id: 'stripe', type: 'solid', color: '#7bd88f', size: [120, 50], matte: { layer: 'cut', mode: 'alpha' }, transform: { position: { keyframes: [{ t: 0, v: [120, 30] }, { t: 29, v: [200, 30] }] } } },
        { id: 'masked', type: 'solid', color: '#9b5de5', size: [60, 40], masks: [{ path: { kind: 'ellipse', size: [50, 30] } }], transform: { position: [40, 30] } },
      ] },
      badge: { width: 40, height: 40, fps: 30, duration: 30, layers: [
        { id: 'dot', type: 'shape', shape: { kind: 'ellipse', size: [30, 30] }, fill: '#ffffff', transform: { position: [20, 20], scale: { keyframes: [{ t: 0, v: [40, 40] }, { t: 29, v: [100, 100] }] } } },
      ] },
    },
  };
}

test('Lottie export plays like the Strata render (lottie-web, frame by frame)', async () => {
  const dir = tmp();
  const scene = testScene(dir);
  const { lottie, warnings } = exportLottie(structuredClone(scene), { baseDir: dir });
  assert.deepEqual(warnings.filter((w) => !/background color/.test(w)), []);
  const frames = [0, 8, 15, 22, 29];
  const theirs = await lottieFrames(lottie, frames);
  const e = await openEngine(scene, { baseDir: dir });
  try {
    for (const [i, f] of frames.entries()) {
      const ours = decode(await e.renderPng(f));
      const d = meanDiff(ours, theirs[i]);
      if (d >= 2.5 || process.env.KEEP) { writeFileSync(join(dir, `ours-${f}.png`), pngjs.PNG.sync.write(ours)); writeFileSync(join(dir, `lottie-${f}.png`), pngjs.PNG.sync.write(theirs[i])); }
      assert.ok(d < 2.5, `frame ${f}: mean difference ${d.toFixed(2)} (images in ${dir})`);
    }
  } finally { await e.close(); }
});

test('gradients in a Lottie export play like the Strata render', async () => {
  const stops = (a, b) => [{ at: 0, color: a }, { at: 100, color: b }];
  const scene = {
    version: 1, main: 'main', assets: {},
    compositions: { main: { width: 320, height: 180, fps: 30, duration: 30, background: '#000000', layers: [
      { id: 'bar', type: 'shape', shape: { kind: 'rect', size: [120, 60], radius: 10 }, transform: { position: [80, 50] },
        fill: { gradient: 'linear', start: [-60, 0], end: { keyframes: [{ t: 0, v: [0, 30] }, { t: 29, v: [60, 0] }] }, stops: [{ at: 0, color: '#ff4f8b' }, { at: 40, color: { keyframes: [{ t: 0, v: '#ffd166' }, { t: 29, v: '#22ccff' }] } }, { at: 100, color: '#5b3cc4' }] } },
      { id: 'ring', type: 'shape', shape: { kind: 'ellipse', size: [80, 80] }, transform: { position: [230, 60] },
        stroke: { color: { gradient: 'linear', stops: stops('#ffffff', '#22ccff') }, width: 10 } },
      { id: 'disc', type: 'shape', shape: { kind: 'path', d: 'M-40,0 A40,40 0 1 0 40,0 A40,40 0 1 0 -40,0 Z' }, transform: { position: [230, 130] },
        fill: { gradient: 'radial', radius: { keyframes: [{ t: 0, v: 20 }, { t: 29, v: 40 }] }, stops: stops('#ffffff', '#7bd88f00') } },
      { id: 'floor', type: 'solid', size: [140, 50], transform: { position: [10, 120] }, color: { gradient: 'linear', start: [0, 0], end: [0, 50], stops: stops('#9b5de5', '#000000') } },
    ] } },
  };
  const { lottie, warnings } = exportLottie(structuredClone(scene));
  assert.deepEqual(warnings.filter((w) => !/background color/.test(w)), []);
  const frames = [0, 15, 29];
  const theirs = await lottieFrames(lottie, frames);
  const dir = tmp();
  const e = await openEngine(scene);
  try {
    for (const [i, f] of frames.entries()) {
      const ours = decode(await e.renderPng(f));
      const d = meanDiff(ours, theirs[i]);
      if (d >= 2.5 || process.env.KEEP) { writeFileSync(join(dir, `ours-${f}.png`), pngjs.PNG.sync.write(ours)); writeFileSync(join(dir, `lottie-${f}.png`), pngjs.PNG.sync.write(theirs[i])); }
      assert.ok(d < 2.5, `frame ${f}: mean difference ${d.toFixed(2)} (images in ${dir})`);
    }
  } finally { await e.close(); }
});

test('shape tools in a Lottie export play like the Strata render', async () => {
  const scene = {
    version: 1, main: 'main', assets: {},
    compositions: { main: { width: 320, height: 180, fps: 30, duration: 30, background: '#000000', layers: [
      { id: 'star', type: 'shape', shape: { kind: 'star', points: 5, outerRadius: 40, innerRadius: { keyframes: [{ t: 0, v: 14 }, { t: 29, v: 24 }] }, roundness: 20, innerRoundness: 10 },
        transform: { position: [60, 60] }, fill: '#ffd166' },
      { id: 'hex', type: 'shape', shape: { kind: 'polygon', points: 6, outerRadius: 34, roundCorners: 8 }, transform: { position: [160, 60] },
        stroke: { color: '#22ccff', width: 6, dash: [12, 6], dashOffset: { keyframes: [{ t: 0, v: 0 }, { t: 29, v: 36 }] } } },
      { id: 'tiles', type: 'shape', shape: { kind: 'rect', size: [16, 16], roundCorners: 4 }, transform: { position: [30, 140] }, fill: '#ff4f8b',
        repeat: { copies: 5, transform: { position: [22, 0], rotation: { keyframes: [{ t: 0, v: 0 }, { t: 29, v: 20 }] }, scale: [92, 92] }, startOpacity: 100, endOpacity: 30 } },
      { id: 'ring', type: 'shape', shape: { kind: 'ellipse', size: [70, 70], combine: [{ mode: 'subtract', kind: 'ellipse', size: [36, 36] }] }, transform: { position: [250, 60] }, fill: '#7bd88f' },
      { id: 'blob', type: 'shape', shape: { kind: 'ellipse', size: [60, 50], wiggle: { amount: 6, speed: 2 } }, transform: { position: [240, 140] }, fill: '#9b5de5' },
    ] } },
  };
  const { lottie, warnings } = exportLottie(structuredClone(scene));
  assert.deepEqual(warnings.filter((w) => !/background color/.test(w)), []);
  const items = (nm) => lottie.layers.find((l) => l.nm === nm).shapes[0].it.map((it) => it.ty);
  assert.deepEqual(items('star'), ['sr', 'fl', 'tr']);
  assert.deepEqual(items('hex'), ['sr', 'rd', 'st', 'tr']);
  assert.deepEqual(items('tiles'), ['rc', 'rd', 'fl', 'rp', 'tr']);
  const frames = [0, 15, 29];
  const theirs = await lottieFrames(lottie, frames);
  const dir = tmp();
  const e = await openEngine(scene);
  try {
    for (const [i, f] of frames.entries()) {
      const ours = decode(await e.renderPng(f));
      const d = meanDiff(ours, theirs[i]);
      if (d >= 2.5 || process.env.KEEP) { writeFileSync(join(dir, `ours-${f}.png`), pngjs.PNG.sync.write(ours)); writeFileSync(join(dir, `lottie-${f}.png`), pngjs.PNG.sync.write(theirs[i])); }
      assert.ok(d < 2.5, `frame ${f}: mean difference ${d.toFixed(2)} (images in ${dir})`);
    }
  } finally { await e.close(); }
});

test('morphing paths in a Lottie export play like the Strata render', async () => {
  const scene = {
    version: 1, main: 'main', assets: {},
    compositions: { main: { width: 240, height: 120, fps: 30, duration: 30, background: '#000000', layers: [
      { id: 'sq2tri', type: 'shape', fill: '#ffd166', transform: { position: [60, 60] },
        shape: { kind: 'path', d: { keyframes: [{ t: 0, v: 'M-30,-30 H30 V30 H-30 Z', ease: 'easeInOut' }, { t: 20, v: 'M0,-40 L40,30 L-40,30 Z' }] } } },
      { id: 'ring2disc', type: 'shape', fill: '#22ccff', transform: { position: [175, 60] },
        shape: { kind: 'path', d: { keyframes: [{ t: 0, v: 'M-40,0 A40,40 0 1 0 40,0 A40,40 0 1 0 -40,0 Z M-20,0 A20,20 0 1 1 20,0 A20,20 0 1 1 -20,0 Z' }, { t: 29, v: 'M-30,-30 H30 V30 H-30 Z' }] } } },
    ] } },
  };
  const { lottie, warnings } = exportLottie(structuredClone(scene));
  assert.deepEqual(warnings.filter((w) => !/background color/.test(w)), []);
  const frames = [0, 10, 20, 29];
  const theirs = await lottieFrames(lottie, frames);
  const e = await openEngine(scene);
  try {
    for (const [i, f] of frames.entries()) {
      const d = meanDiff(decode(await e.renderPng(f)), theirs[i]);
      assert.ok(d < 2, `frame ${f}: mean difference ${d.toFixed(2)}`);
    }
  } finally { await e.close(); }
});

test('a motion path in a Lottie export plays like the Strata render; tilt is warned about', async () => {
  const scene = {
    version: 1, main: 'main', assets: {},
    compositions: { main: { width: 240, height: 120, fps: 30, duration: 30, background: '#000000', layers: [
      { id: 'car', type: 'shape', fill: '#ffd166', shape: { kind: 'rect', size: [30, 14] },
        transform: { motionPath: { d: 'M20,90 C80,0 160,0 220,90', orient: true, progress: { keyframes: [{ t: 0, v: 0, ease: 'easeInOut' }, { t: 29, v: 100 }] } } } },
    ] } },
  };
  const { lottie, warnings } = exportLottie(structuredClone(scene));
  assert.deepEqual(warnings.filter((w) => !/background color/.test(w)), []);
  const frames = [0, 8, 15, 22, 29];
  const theirs = await lottieFrames(lottie, frames);
  const e = await openEngine(scene);
  try {
    for (const [i, f] of frames.entries()) {
      const d = meanDiff(decode(await e.renderPng(f)), theirs[i]);
      assert.ok(d < 2, `frame ${f}: mean difference ${d.toFixed(2)}`);
    }
  } finally { await e.close(); }
  scene.compositions.main.layers[0].transform.rotationY = 40;
  assert.ok(exportLottie(scene).warnings.some((w) => /3D tilt/.test(w)));
});

test('Lottie export: structure, easing handles, baked expressions, warnings for what Lottie lacks', () => {
  const dir = tmp();
  const s = testScene(dir);
  s.compositions.main.layers.push(
    { id: 'clip', type: 'scene3d', objects: [{ id: 'b', geometry: { type: 'box' } }] },
    { id: 'glowy', type: 'shape', shape: { kind: 'rect', size: [10, 10] }, fill: '#ffffff', effects: [{ type: 'glow' }] },
  );
  s.compositions.main.motionBlur = { samples: 8 };
  const { lottie, warnings } = exportLottie(s, { baseDir: dir });
  assert.equal(lottie.fr, 30);
  assert.equal(lottie.op, 30);
  assert.equal(lottie.layers[0].nm, 'rig');
  const rig = lottie.layers[0];
  assert.deepEqual(rig.ks.p.k[0].o, { x: [0.42, 0.42], y: [0, 0] });
  assert.deepEqual(rig.ks.p.k[0].i, { x: [0.58, 0.58], y: [1, 1] });
  assert.equal(lottie.layers.find((l) => l.nm === 'box').parent, rig.ind);
  const tri = lottie.layers.find((l) => l.nm === 'tri');
  assert.equal(tri.ks.s.k[1].h, 1, 'hold key');
  const chip = lottie.layers.find((l) => l.nm === 'chip');
  assert.equal(chip.ks.p.a, 1);
  assert.ok(chip.ks.p.k.length >= 25, 'expression baked per frame');
  // The matte source sits right above its target, marked td; the target has tt.
  const i = lottie.layers.findIndex((l) => l.nm === 'stripe');
  assert.equal(lottie.layers[i - 1].td, 1);
  assert.equal(lottie.layers[i].tt, 1);
  assert.ok(lottie.assets.some((a) => a.p?.startsWith('data:image/png;base64,')));
  assert.ok(lottie.assets.some((a) => a.id === 'comp_badge' && a.layers.length === 1));
  assert.ok(warnings.some((w) => /clip: scene3d layers are not part of Lottie/.test(w)));
  assert.ok(warnings.some((w) => /glowy: effects \(glow\)/.test(w)));
  assert.ok(warnings.some((w) => /motion blur/.test(w)));
});

test('Lottie export: precomp time remap becomes tm; adjustment layers are left out with a warning', () => {
  const sc = {
    version: 1, main: 'main', assets: {},
    compositions: {
      main: { width: 100, height: 100, fps: 30, duration: 30, layers: [
        { id: 'adj', type: 'solid', color: '#ffffff', size: [100, 100], adjustment: true, effects: [{ type: 'noise' }] },
        { id: 'pc', type: 'precomp', composition: 'inner', timeRemap: { keyframes: [{ t: 0, v: 0 }, { t: 29, v: 0.5 }] } },
      ] },
      inner: { width: 100, height: 100, fps: 30, duration: 30, layers: [{ id: 's', type: 'solid', color: '#ff0000', size: [10, 10] }] },
    },
  };
  const { lottie, warnings } = exportLottie(sc);
  assert.equal(lottie.layers.length, 1);
  assert.deepEqual(lottie.layers[0].tm.k.map((key) => key.s?.[0] ?? key.s), [0, 0.5]);
  assert.ok(warnings.some((w) => /adjustment layers/.test(w)));
});

test('SVG path data becomes Lottie bezier shapes', () => {
  const [s] = svgToShapes('M0,0 L10,0 C10,5 5,10 0,10 Z');
  assert.equal(s.c, true);
  assert.deepEqual(s.v, [[0, 0], [10, 0], [0, 10]]);
  assert.deepEqual(s.o[1], [0, 5]);
  assert.deepEqual(s.i[2], [5, 0]);
  const two = svgToShapes('M0,0h10v10h-10z m20,0 h5 v5 z');
  assert.equal(two.length, 2);
  assert.deepEqual(two[1].v, [[20, 0], [25, 0], [25, 5]]);
  const arc = svgToShapes('M0,10 A10,10 0 0 1 20,10');
  assert.equal(arc[0].v.length, 3, 'half circle as two quarter arcs');
  assert.ok(Math.abs(arc[0].v[1][1] - 0) < 1e-3 && Math.abs(arc[0].v[1][0] - 10) < 1e-3, `arc top ${arc[0].v[1]}`);
});

test('strata export-lottie CLI', () => {
  const dir = tmp();
  writeFileSync(join(dir, 'scene.json'), JSON.stringify(testScene(dir)));
  const out = execFileSync('node', [join(import.meta.dirname, '..', 'src', 'cli.js'), 'export-lottie', join(dir, 'scene.json'), '-o', join(dir, 'anim.json')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.match(out, /wrote .*anim\.json \(Lottie, 320x180, 30 frames/);
  const a = JSON.parse(readFileSync(join(dir, 'anim.json'), 'utf8'));
  assert.equal(a.w, 320);
});
