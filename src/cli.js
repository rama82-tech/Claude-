#!/usr/bin/env node
// strata: validate, preview and render motion-graphics scenes.
import { parseArgs } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScene } from './load.js';
import { validateScene, sceneJsonSchema } from './validate.js';
import { renderScene } from './render.js';
import { previewScene } from './preview.js';
import { closeBrowser } from './engine.js';

const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'scene-format.md');

const HELP = `strata — motion graphics from JSON scenes

Usage:
  strata validate <scene.json>
  strata preview  <scene.json> [--frames 0,30,60] [--out DIR] [--scale 0.5] [--no-sheet]
  strata render   <scene.json> -o <out.mp4|.webm|.mov|.gif|dir/> [--from N] [--to N] [--scale 1]
  strata track    <scene.json> --layer <video layer id> --at x,y [--from N] [--to N] [--name track1]
                  [--comp id] [--patch 31] [--search 40]
                  follow a point in a video; writes its path into the scene as a null layer
  strata import-psd <design.psd> [-o scene.json] [--fps 30] [--duration 90]
                  turn a layered Photoshop file into a scene: image and text layers, groups as nulls
  strata export-lottie <scene.json> [-o anim.json]
                  write a Lottie animation for web and app players (lists what Lottie cannot carry)
  strata restyle <photo> --look film[,flash,...] [--set name=value ...] [-o out.png|.jpg] [--frame N]
                  apply looks to a photo, like a filter: film, flash, cinematic, mono-grid, halftone, print,
                  or any plugin file. With several looks, --set look.name=value picks which one a setting is for
  strata studio   <scene.json> [--port 4173]   open the visual editor in your browser
  strata schema   [--json]     print the scene format guide (or JSON Schema)

Frames are integers; --to is exclusive. Asset paths resolve relative to the scene file.`;

const nums = (s) => s.split(',').map((x) => Number(x.trim()));

async function main(argv) {
  const { values: o, positionals: [cmd, file] } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      out: { type: 'string', short: 'o' },
      frames: { type: 'string' },
      scale: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      'no-sheet': { type: 'boolean' },
      json: { type: 'boolean' },
      port: { type: 'string' },
      layer: { type: 'string' },
      at: { type: 'string' },
      name: { type: 'string' },
      comp: { type: 'string' },
      patch: { type: 'string' },
      search: { type: 'string' },
      fps: { type: 'string' },
      duration: { type: 'string' },
      look: { type: 'string' },
      set: { type: 'string', multiple: true },
      frame: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (!cmd || o.help || cmd === 'help') return console.log(HELP);

  if (cmd === 'schema') {
    if (o.json) return console.log(JSON.stringify(sceneJsonSchema(), null, 2));
    return console.log(await readFile(DOCS, 'utf8').catch(() => JSON.stringify(sceneJsonSchema(), null, 2)));
  }

  if (cmd === 'studio') {
    if (!file) throw new Error('studio: missing <scene.json>');
    const { startStudio } = await import('./studio/server.js');
    const s = await startStudio(file, { port: o.port ? Number(o.port) : 4173 });
    console.log(`Strata Studio: ${s.url}  (editing ${resolve(file)}; Ctrl+C to stop)`);
    await new Promise((r) => process.once('SIGINT', r));
    await s.close();
    return 0;
  }

  if (cmd === 'export-lottie') {
    if (!file) throw new Error('export-lottie: missing <scene.json>');
    const { exportLottie } = await import('./lottie.js');
    const { lottie, warnings } = exportLottie(resolve(file));
    const out = resolve(o.out ?? file.replace(/\.json$/i, '') + '.lottie.json');
    const body = JSON.stringify(lottie);
    await writeFile(out, body);
    for (const w of warnings) console.error(`warning: ${w}`);
    console.log(`wrote ${out} (Lottie, ${lottie.w}x${lottie.h}, ${lottie.op} frames at ${lottie.fr} fps, ${Math.round(body.length / 1024)} KB)`);
    return 0;
  }

  if (cmd === 'restyle') {
    if (!file) throw new Error('restyle: missing <photo>');
    if (!o.look) throw new Error('restyle: missing --look (e.g. --look film or --look flash,film)');
    const { restylePhoto, findLook, parseParams } = await import('./restyle.js');
    const names = o.look.split(',').map((x) => x.trim()).filter(Boolean);
    const looks = names.map((look) => {
      const mine = (o.set ?? []).filter((kv) => (names.length === 1 && !kv.startsWith(`${look}.`)) || kv.startsWith(`${look}.`))
        .map((kv) => (kv.startsWith(`${look}.`) ? kv.slice(look.length + 1) : kv));
      return { look, params: parseParams(findLook(look).def, mine) };
    });
    const r = await restylePhoto(file, looks, { out: o.out, frame: o.frame ? Number(o.frame) : 0 });
    console.log(`wrote ${r.out} (${r.width}x${r.height}, ${names.join(' + ')})`);
    return 0;
  }

  if (cmd === 'import-psd') {
    if (!file) throw new Error('import-psd: missing <design.psd>');
    const { importPsd } = await import('./psd.js');
    const r = importPsd(file, { out: o.out, fps: o.fps ? Number(o.fps) : 30, duration: o.duration ? Number(o.duration) : 90 });
    for (const w of r.warnings) console.error(`warning: ${w}`);
    const c = r.scene.compositions.main;
    console.log(`imported ${r.layers} layers (${c.width}x${c.height}) into ${r.file}`);
    console.log('next: animate them (keyframes, text animators), then strata preview / render');
    return 0;
  }

  if (cmd === 'track') {
    if (!file) throw new Error('track: missing <scene.json>');
    if (!o.layer || !o.at) throw new Error('track: needs --layer <video layer id> and --at x,y (video pixels on the first frame)');
    const at = nums(o.at);
    if (at.length !== 2 || at.some((v) => !Number.isFinite(v))) throw new Error('track: --at must be x,y');
    const { trackInScene } = await import('./track.js');
    const tty = process.stderr.isTTY;
    const r = await trackInScene(file, {
      layer: o.layer, at, comp: o.comp, name: o.name,
      from: o.from !== undefined ? Number(o.from) : undefined, to: o.to !== undefined ? Number(o.to) : undefined,
      patch: o.patch ? Number(o.patch) : undefined, search: o.search ? Number(o.search) : undefined,
      onProgress: tty ? (d, t) => process.stderr.write(`\rtracking ${d}/${t}`) : undefined,
    });
    if (tty) process.stderr.write('\n');
    console.log(`tracked ${r.frames} frames into null layer "${r.name}" (parented to "${o.layer}")`);
    if (r.lowConfidence.length) console.error(`warning: weak match on frames ${r.lowConfidence.join(', ')}; check them, or pick a more distinct point`);
    console.log(`attach a layer: "position": { "expr": "layer('${r.name}').toComp([0, 0])" }`);
    return 0;
  }

  if (!['validate', 'preview', 'render'].includes(cmd)) throw new Error(`unknown command "${cmd}"\n\n${HELP}`);
  if (!file) throw new Error(`${cmd}: missing <scene.json>`);
  const { raw, baseDir } = await loadScene(file);

  if (cmd === 'validate') {
    const r = validateScene(raw, { baseDir });
    if (!r.ok) {
      console.error(`${file}: ${r.errors.length} error(s)\n  ${r.errors.join('\n  ')}`);
      return 1;
    }
    for (const w of r.warnings) console.error(`warning: ${w}`);
    const m = r.scene.compositions[r.scene.main];
    console.log(`ok: ${Object.keys(r.scene.compositions).length} composition(s); main "${r.scene.main}" ${m.width}x${m.height} @ ${m.fps}fps, ${m.duration} frames (${(m.duration / m.fps).toFixed(2)}s)`);
    return 0;
  }

  if (cmd === 'preview') {
    const outDir = resolve(o.out ?? join(baseDir, 'preview'));
    const r = await previewScene(raw, {
      baseDir, outDir, frames: o.frames ? nums(o.frames) : undefined,
      scale: o.scale ? Number(o.scale) : 0.5, sheet: !o['no-sheet'],
    });
    console.log(`frames ${r.frames.join(', ')}`);
    for (const f of r.files) console.log(f);
    if (r.sheet) console.log(r.sheet);
    return 0;
  }

  if (!o.out) throw new Error('render: missing -o <output>');
  const started = Date.now();
  const tty = process.stderr.isTTY;
  const r = await renderScene(raw, {
    baseDir, output: resolve(o.out) + (o.out.endsWith('/') ? '/' : ''),
    from: o.from !== undefined ? Number(o.from) : undefined,
    to: o.to !== undefined ? Number(o.to) : undefined,
    scale: o.scale ? Number(o.scale) : 1,
    onProgress: tty ? (d, t) => process.stderr.write(`\rrendering ${d}/${t}`) : undefined,
  });
  if (tty) process.stderr.write('\n');
  console.log(`wrote ${r.output} (${r.format}, ${r.frames} frames, ${((Date.now() - started) / 1000).toFixed(1)}s)`);
  return 0;
}

main(process.argv.slice(2))
  .then((code) => { process.exitCode = code ?? 0; })
  .catch((e) => {
    console.error(`error: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(closeBrowser);
