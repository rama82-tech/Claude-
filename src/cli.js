#!/usr/bin/env node
// strata: validate, preview and render motion-graphics scenes.
import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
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

  if (!['validate', 'preview', 'render'].includes(cmd)) throw new Error(`unknown command "${cmd}"\n\n${HELP}`);
  if (!file) throw new Error(`${cmd}: missing <scene.json>`);
  const { raw, baseDir } = await loadScene(file);

  if (cmd === 'validate') {
    const r = validateScene(raw);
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
