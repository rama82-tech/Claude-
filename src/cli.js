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
import { resolveControls, parseSets } from './controls.js';

const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'scene-format.md');

const HELP = `strata — motion graphics from JSON scenes

Usage:
  strata validate <scene.json>
  strata preview  <scene.json> [--frames 0,30,60] [--out DIR] [--scale 0.5] [--no-sheet]
  strata render   <scene.json> -o <out.mp4|.webm|.mov|.gif|dir/> [--from N] [--to N] [--scale 1] [--exr]
                  (with "bitDepth": 16: dir/ gets 16-bit PNGs, or OpenEXR with --exr; .mov is 10-bit)
  strata track    <scene.json> --layer <video layer id> --at x,y [--from N] [--to N] [--name track1]
                  [--comp id] [--patch 31] [--search 40]
                  follow a point in a video; writes its path into the scene as a null layer
  strata matte    <scene.json> --layer <video layer id> --at x,y [--add x,y ...] [--remove x,y ...]
                  [--from N] [--to N] [--name matte1] [--choke px] [--feather px] [--cutout keep|remove]
                  AI object selection: click an object (video pixels on the first frame) and get its matte on
                  every frame, as a hidden layer to use as a luma matte. --add/--remove refine the selection
  strata fill     <scene.json> --layer <video layer id> [--matte <matte layer>] [--grow 4] [--feather 3] [--name clean]
                  content-aware fill: remove what the matte covers from every frame, using what other frames
                  show behind it; adds the clean plate as a layer and hides the original
  strata import-psd <design.psd> [-o scene.json] [--fps 30] [--duration 90]
                  turn a layered Photoshop file into a scene: image and text layers, groups as nulls
  strata export-timeline <scene.json> -o edit.otio|edit.fcpxml|edit.xml [--no-graphics] [--name "My edit"]
                  hand the scene to an editing app as an edit: each video layer becomes a clip of its source
                  footage on its own track, and the rest renders to <edit>-graphics.mov (ProRes 4444 with alpha)
                  on the top track. .otio OpenTimelineIO, .fcpxml Final Cut / Resolve, .xml Premiere / Resolve
  strata text-to-shapes <scene.json> --layer <text layer id> [--comp id] [-o out.json]
                  turn a text layer into one shape layer per letter (outlines from its font asset), parented
                  to a null that takes the text's place; ready to morph, spin and sequence letter by letter
  strata sequence <scene.json> (--layers a,b,c | --children <parent id>) [--step 3] [--from N] [--reverse]
                  [--comp id] [-o out.json]   start the layers one after another, --step frames apart
  strata export-lottie <scene.json> [-o anim.json]
                  write a Lottie animation for web and app players (lists what Lottie cannot carry)
  strata restyle <photo> --look film[,flash,...] [--set name=value ...] [-o out.png|.jpg] [--frame N]
                  apply looks to a photo, like a filter: film, flash, cinematic, mono-grid, halftone, print,
                  or any plugin file. With several looks, --set look.name=value picks which one a setting is for
  strata batch   <template.json> --data rows.csv|rows.json -o "out/{{name}}.mp4" [--frame N] [--scale 1]
                  one version per row: columns are control names; {{column}} and {{#}} (row number) name the
                  files; a .png pattern renders one still per row. Every row is checked before anything renders
  strata run     <script.mjs> [args...]   run a JavaScript file that drives Strata: it exports
                  default async ({ strata, args }) => { ... }  (scripts run with your full permissions)
  strata template <scene.json>   list a template's controls; fill them with --set name=value on preview/render
  strata studio   <scene.json> [--port 4173]   open the visual editor in your browser
  strata schema   [--json]     print the scene format guide (or JSON Schema)

validate, preview and render take --set name=value (repeatable) to fill a template's controls.
Frames are integers; --to is exclusive. Asset paths resolve relative to the scene file.`;

/** Fills a template's controls from --set name=value; image paths are taken relative to the current directory. */
function fillTemplate(raw, sets) {
  const given = parseSets(sets);
  for (const [k, v] of Object.entries(given)) if (raw.controls?.[k]?.type === 'image') given[k] = resolve(v);
  const r = resolveControls(raw, given);
  if (r.errors.length) throw new Error(r.errors.join('\n'));
  return r.scene;
}

const nums = (s) => s.split(',').map((x) => Number(x.trim()));

async function main(argv) {
  if (argv[0] === 'run') {
    const script = argv[1];
    if (!script) throw new Error('run: missing <script.mjs>');
    const { pathToFileURL } = await import('node:url');
    const mod = await import(pathToFileURL(resolve(script)).href);
    if (typeof mod.default !== 'function') throw new Error(`run: ${script} must export a default function, like: export default async ({ strata, args }) => { ... }`);
    const strata = await import('./api.js');
    const r = await mod.default({ strata, args: argv.slice(2) });
    return typeof r === 'number' ? r : 0;
  }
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
      add: { type: 'string', multiple: true },
      remove: { type: 'string', multiple: true },
      choke: { type: 'string' },
      feather: { type: 'string' },
      threshold: { type: 'string' },
      cutout: { type: 'string' },
      exr: { type: 'boolean' },
      matte: { type: 'string' },
      grow: { type: 'string' },
      data: { type: 'string' },
      'no-graphics': { type: 'boolean' },
      layers: { type: 'string' },
      children: { type: 'string' },
      step: { type: 'string' },
      reverse: { type: 'boolean' },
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

  if (cmd === 'export-timeline') {
    if (!file) throw new Error('export-timeline: missing <scene.json>');
    const { exportTimeline } = await import('./timeline.js');
    const tty = process.stderr.isTTY;
    const r = await exportTimeline(file, {
      out: o.out, graphics: !o['no-graphics'], name: o.name,
      onProgress: tty ? (d, t) => process.stderr.write(`\rrendering graphics ${d}/${t}`) : undefined,
    });
    if (tty && r.graphics) process.stderr.write('\n');
    for (const w of r.warnings) console.error(`warning: ${w}`);
    console.log(`wrote ${r.file} (${r.format}, ${r.tracks} track(s), ${r.clips} clip(s))${r.graphics ? `\ngraphics: ${r.graphics}` : ''}`);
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

  if (cmd === 'text-to-shapes' || cmd === 'sequence') {
    if (!file) throw new Error(`${cmd}: missing <scene.json>`);
    const raw = JSON.parse(await readFile(file, 'utf8'));
    let out, msg;
    if (cmd === 'text-to-shapes') {
      if (!o.layer) throw new Error('text-to-shapes: missing --layer <text layer id>');
      const { textToShapes } = await import('./textshapes.js');
      const r = textToShapes(raw, { comp: o.comp, layer: o.layer, baseDir: dirname(resolve(file)) });
      for (const w of r.warnings) console.error(`warning: ${w}`);
      out = r.scene;
      msg = `"${o.layer}" is now a null with ${r.layers.length} letter layers: ${r.layers.join(', ')}`;
    } else {
      if (!o.layers && !o.children) throw new Error('sequence: give --layers a,b,c or --children <parent id>');
      const { sequenceLayers } = await import('./sequence.js');
      const layers = o.layers?.split(',').map((x) => x.trim()).filter(Boolean);
      out = sequenceLayers(raw, { comp: o.comp, layers, children: o.children, step: o.step ? Number(o.step) : 3, from: o.from ? Number(o.from) : undefined, order: o.reverse ? 'reverse' : 'forward' });
      const n = layers?.length ?? out.compositions[o.comp ?? out.main].layers.filter((l) => l.parent === o.children).length;
      msg = `sequenced ${n} layers, ${o.step ?? 3} frames apart`;
    }
    const v = validateScene(out, { baseDir: dirname(resolve(file)) });
    if (!v.ok) throw new Error(`the result does not validate:\n${v.errors.join('\n')}`);
    const dest = resolve(o.out ?? file);
    await writeFile(dest, JSON.stringify(out, null, 2) + '\n');
    console.log(`${msg}\nwrote ${dest}`);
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

  if (cmd === 'matte') {
    if (!file) throw new Error('matte: missing <scene.json>');
    if (!o.layer || !o.at) throw new Error('matte: needs --layer <video layer id> and --at x,y (a point on the object, video pixels on the first frame)');
    const pt = (s, flag) => {
      const p = nums(s);
      if (p.length !== 2 || p.some((v) => !Number.isFinite(v))) throw new Error(`matte: ${flag} must be x,y`);
      return p;
    };
    if (o.cutout && !['keep', 'remove'].includes(o.cutout)) throw new Error('matte: --cutout is keep (show only the object) or remove (cut it out of the shot)');
    const num = (k) => (o[k] !== undefined ? Number(o[k]) : undefined);
    const { matteInScene } = await import('./matte.js');
    const tty = process.stderr.isTTY;
    const r = await matteInScene(file, {
      layer: o.layer, at: pt(o.at, '--at'), add: (o.add ?? []).map((s) => pt(s, '--add')), remove: (o.remove ?? []).map((s) => pt(s, '--remove')),
      comp: o.comp, name: o.name, from: num('from'), to: num('to'), choke: num('choke'), feather: num('feather'), threshold: num('threshold'), cutout: o.cutout,
      onProgress: tty ? (d, t) => process.stderr.write(`\rmatting ${d}/${t}`) : undefined,
    });
    if (tty) process.stderr.write('\n');
    console.log(`matted ${r.frames} frames into ${r.file}, added as hidden layer "${r.name}"${r.follow === 'matte' ? ' (followed the object by its matte: the click point had too little detail to track)' : ''}`);
    if (r.held.length) console.error(`warning: frames ${r.held.join(', ')} the selection jumped and kept its previous shape, moved with the object; check them`);
    if (!o.cutout) console.log(`use it: "matte": { "layer": "${r.name}", "mode": "luma" } (or "lumaInverted" to cut the object out)`);
    return 0;
  }

  if (cmd === 'fill') {
    if (!file) throw new Error('fill: missing <scene.json>');
    if (!o.layer) throw new Error('fill: needs --layer <video layer id> (and a matte of what to remove: strata matte first, or --matte <layer>)');
    const num = (k) => (o[k] !== undefined ? Number(o[k]) : undefined);
    const { fillInScene } = await import('./fill.js');
    const tty = process.stderr.isTTY;
    const r = await fillInScene(file, {
      layer: o.layer, matte: o.matte, comp: o.comp, name: o.name, grow: num('grow'), feather: num('feather'),
      onProgress: tty ? (stage, d, t) => process.stderr.write(`\r${stage === 'align' ? 'lining up frames' : 'filling'} ${d}/${t}   `) : undefined,
    });
    if (tty) process.stderr.write('\n');
    const total = r.filled + r.invented;
    console.log(`removed the object from ${r.frames} frames into ${r.file}, added as layer "${r.name}" (the original "${o.layer}" is hidden)`);
    const pct = (v) => { const p = (100 * v) / total; return p > 0 && p < 1 ? 'under 1' : p > 99 && p < 100 ? 'over 99' : String(Math.round(p)); };
    if (total) console.log(`${pct(r.filled)}% of the hidden background came from other frames${r.invented ? `, ${pct(r.invented)}% was made up from its surroundings` : ''}`);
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

  if (cmd === 'batch') {
    if (!file) throw new Error('batch: missing <template.json>');
    if (!o.data) throw new Error('batch: missing --data rows.csv (or rows.json): one row per version, columns named after controls');
    if (!o.out) throw new Error('batch: missing -o "out/{{name}}.mp4" (an output pattern with {{column}} or {{#}})');
    const { renderBatch } = await import('./batch.js');
    const started = Date.now();
    const tty = process.stderr.isTTY;
    const r = await renderBatch(file, {
      data: o.data, output: o.out, frame: o.frame ? Number(o.frame) : 0, scale: o.scale ? Number(o.scale) : 1,
      from: o.from !== undefined ? Number(o.from) : undefined, to: o.to !== undefined ? Number(o.to) : undefined,
      onProgress: tty ? (i, n, d, t) => process.stderr.write(`\rversion ${i}/${n}: frame ${d}/${t}   `) : undefined,
    });
    if (tty) process.stderr.write('\n');
    for (const x of r.outputs) console.log(`row ${x.row}: ${x.output}`);
    console.log(`rendered ${r.outputs.length} version(s) in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    return 0;
  }

  if (cmd === 'template') {
    if (!file) throw new Error('template: missing <scene.json>');
    const { raw } = await loadScene(file);
    const { describeControls } = await import('./controls.js');
    const lines = describeControls(raw);
    if (!lines.length) console.log(`${file} has no controls. Add "controls" to make it a template (see strata schema).`);
    else console.log(`${file}: ${lines.length} control(s); set them with --set name=value on render or preview\n  ${lines.join('\n  ')}`);
    return 0;
  }

  if (!['validate', 'preview', 'render'].includes(cmd)) throw new Error(`unknown command "${cmd}"\n\n${HELP}`);
  if (!file) throw new Error(`${cmd}: missing <scene.json>`);
  let { raw, baseDir } = await loadScene(file);
  if (o.set?.length) raw = fillTemplate(raw, o.set);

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
    scale: o.scale ? Number(o.scale) : 1, frames: o.exr ? 'exr' : 'png',
    onProgress: tty ? (d, t) => process.stderr.write(`\rrendering ${d}/${t}`) : undefined,
  });
  if (tty) process.stderr.write('\n');
  console.log(`wrote ${r.output} (${r.format}${r.bitDepth === 16 ? ', 16-bit' : ''}, ${r.frames} frames, ${((Date.now() - started) / 1000).toFixed(1)}s)`);
  return 0;
}

main(process.argv.slice(2))
  .then((code) => { process.exitCode = code ?? 0; })
  .catch((e) => {
    console.error(`error: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(closeBrowser);
