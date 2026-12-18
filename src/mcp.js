#!/usr/bin/env node
// MCP server (stdio): lets an agent validate, preview and render Strata scenes.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScene } from './load.js';
import { resolveControls } from './controls.js';
import { validateScene, sceneJsonSchema } from './validate.js';
import { previewScene } from './preview.js';
import { renderScene } from './render.js';
import { closeBrowser } from './engine.js';

const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'scene-format.md');

const sceneInput = {
  scene: z.record(z.string(), z.any()).optional().describe('The scene JSON object. Give this or scenePath.'),
  scenePath: z.string().optional().describe('Path to a scene .json file. Asset paths resolve relative to it.'),
  baseDir: z.string().optional().describe('Directory asset paths resolve against when `scene` is given inline (default: server cwd).'),
  controls: z.record(z.string(), z.any()).optional().describe('Values for a template scene\'s controls, e.g. {"title": "Launch day", "accent": "#ff3366"}. Unset controls use their defaults.'),
};

async function getScene({ scene, scenePath, baseDir, controls }) {
  let r;
  if (scene) r = { raw: scene, baseDir: resolve(baseDir ?? process.cwd()) };
  else if (scenePath) r = await loadScene(scenePath);
  else throw new Error('give either `scene` (object) or `scenePath`');
  if (controls && Object.keys(controls).length) {
    const f = resolveControls(r.raw, controls);
    if (f.errors.length) throw new Error(`controls:\n${f.errors.join('\n')}`);
    r.raw = f.scene;
  }
  return r;
}

const text = (t) => ({ content: [{ type: 'text', text: t }] });
const failure = (t) => ({ isError: true, content: [{ type: 'text', text: t }] });
const guard = (fn) => async (args) => {
  try { return await fn(args); } catch (e) { return failure(e.errors ? `scene is invalid:\n${e.errors.join('\n')}` : e.message); }
};

const server = new McpServer({ name: 'strata', version: '0.1.0' });

server.registerTool('scene_format', {
  title: 'Strata scene format',
  description: 'Returns the guide to writing Strata scene JSON (compositions, layers, keyframes, effects, masks, mattes). Read this before writing your first scene.',
  inputSchema: { json: z.boolean().optional().describe('Return the JSON Schema instead of the guide.') },
}, guard(async ({ json }) => {
  if (json) return text(JSON.stringify(sceneJsonSchema()));
  return text(await readFile(DOCS, 'utf8').catch(() => JSON.stringify(sceneJsonSchema())));
}));

server.registerTool('validate_scene', {
  title: 'Validate a scene',
  description: 'Checks a scene and returns either a one-line summary or every error as "json.path: message".',
  inputSchema: sceneInput,
}, guard(async (args) => {
  const { raw, baseDir } = await getScene(args);
  const r = validateScene(raw, { baseDir });
  if (!r.ok) return failure(`${r.errors.length} error(s):\n${r.errors.join('\n')}`);
  const m = r.scene.compositions[r.scene.main];
  const warn = r.warnings.length ? `\n${r.warnings.length} warning(s):\n${r.warnings.join('\n')}` : '';
  return text(`ok: main "${r.scene.main}" ${m.width}x${m.height} @ ${m.fps}fps, ${m.duration} frames (${(m.duration / m.fps).toFixed(2)}s)${warn}`);
}));

server.registerTool('preview_frames', {
  title: 'Preview frames',
  description: 'Renders the given frames of the main composition and returns them as one labelled contact-sheet image so you can look at your work. Default: 6 evenly spaced frames.',
  inputSchema: {
    ...sceneInput,
    frames: z.array(z.number()).optional().describe('Comp frame numbers to render.'),
    scale: z.number().positive().max(1).optional().describe('Render scale, default 0.5.'),
    separate: z.boolean().optional().describe('Also return each frame as its own image.'),
    outDir: z.string().optional().describe('Also write the PNGs to this directory.'),
  },
}, guard(async ({ frames, scale, separate, outDir, ...args }) => {
  const { raw, baseDir } = await getScene(args);
  const r = await previewScene(raw, { baseDir, frames, scale: scale ?? 0.5, outDir: outDir ? resolve(outDir) : null });
  const content = [{ type: 'text', text: `frames ${r.frames.join(', ')}${r.files.length ? `\nwrote ${[...r.files, r.sheet].join('\n')}` : ''}` }];
  content.push({ type: 'image', mimeType: 'image/png', data: r.sheetPng.toString('base64') });
  if (separate) r.pngs.forEach((p) => content.push({ type: 'image', mimeType: 'image/png', data: p.toString('base64') }));
  return { content };
}));

server.registerTool('render_video', {
  title: 'Render video',
  description: 'Renders the main composition to a file. Format from the extension: .mp4 (H.264), .webm (VP9 with alpha), .mov (ProRes 4444 with alpha), .gif, or a directory ending in "/" for PNG frames. With "bitDepth": 16 in the scene, frames are 16-bit PNG (or EXR), .mov is 10-bit, and 8-bit formats are dithered so gradients do not band.',
  inputSchema: {
    ...sceneInput,
    output: z.string().describe('Output path.'),
    from: z.number().int().optional().describe('First frame (inclusive), default 0.'),
    to: z.number().int().optional().describe('Last frame (exclusive), default duration.'),
    scale: z.number().positive().optional().describe('Render scale, default 1.'),
    exr: z.boolean().optional().describe('With a directory output and "bitDepth": 16: write OpenEXR (half float) frames instead of 16-bit PNGs.'),
  },
}, guard(async ({ output, from, to, scale, exr, ...args }) => {
  const { raw, baseDir } = await getScene(args);
  const started = Date.now();
  const out = resolve(output) + (output.endsWith('/') ? '/' : '');
  const r = await renderScene(raw, { baseDir, output: out, from, to, scale, frames: exr ? 'exr' : 'png' });
  return text(`wrote ${r.output} (${r.format}, ${r.frames} frames, ${((Date.now() - started) / 1000).toFixed(1)}s)`);
}));

server.registerTool('render_batch', {
  title: 'Render versions of a template',
  description: 'Renders one output per row from a template scene (a scene with "controls"): e.g. the same lower third for 40 names, or an ad in 6 colours. Give rows inline (objects of control name -> value) or a .csv/.json data file whose columns are control names; columns starting with "_" are ignored by the scene but usable in the output pattern. The output pattern names each file with {{column}} or {{#}} (row number); a .png pattern renders one still per row. Every row is checked first: if any is wrong nothing renders and every problem is listed.',
  inputSchema: {
    scenePath: z.string().describe('Path to the template scene .json file.'),
    output: z.string().describe('Output path pattern, e.g. "out/{{name}}.mp4" or "thumbs/{{#}}.png".'),
    rows: z.array(z.record(z.string(), z.any())).optional().describe('One object per version, e.g. [{"name": "Ada", "accent": "#ff3366"}]. Give this or data.'),
    data: z.string().optional().describe('A .csv or .json file of rows; image paths in it resolve relative to it.'),
    frame: z.number().int().optional().describe('For .png patterns: which frame to render, default 0.'),
    scale: z.number().positive().optional().describe('Render scale, default 1.'),
  },
}, guard(async ({ scenePath, output, rows, data, frame, scale }) => {
  const { renderBatch } = await import('./batch.js');
  const started = Date.now();
  const r = await renderBatch(scenePath, { output, rows, data, frame, scale });
  return text(`rendered ${r.outputs.length} version(s) in ${((Date.now() - started) / 1000).toFixed(1)}s:\n${r.outputs.map((x) => `row ${x.row}: ${x.output}`).join('\n')}`);
}));

server.registerTool('export_timeline', {
  title: 'Export to an editing app',
  description: 'Writes the scene as an edit for Premiere Pro, Final Cut Pro, DaVinci Resolve or any OpenTimelineIO tool, instead of one flattened movie. Each visible video layer of the main composition becomes a clip of its original footage (same in/out points) on its own track; everything else renders to "<edit>-graphics.mov" (ProRes 4444 with alpha) on the top track, so the editor can still trim and grade the footage. Format from the extension: .otio, .fcpxml (Final Cut, Resolve) or .xml (Premiere XML). Video layer transforms, effects and masks are not carried over (listed as warnings).',
  inputSchema: {
    scenePath: z.string().describe('Path to the scene .json file.'),
    output: z.string().describe('Output path: edit.otio, edit.fcpxml or edit.xml.'),
    graphics: z.boolean().optional().describe('Render the graphics track (default true).'),
    name: z.string().optional().describe('Name of the sequence in the editing app.'),
  },
}, guard(async ({ scenePath, output, graphics, name }) => {
  const { exportTimeline } = await import('./timeline.js');
  const r = await exportTimeline(scenePath, { out: output, graphics, name });
  return text(`wrote ${r.file} (${r.format}, ${r.tracks} track(s), ${r.clips} clip(s))${r.graphics ? `\ngraphics: ${r.graphics}` : ''}${r.warnings.length ? `\nwarnings:\n${r.warnings.join('\n')}` : ''}`);
}));

server.registerTool('matte_object', {
  title: 'AI matte (select an object in a video)',
  description: 'Selects an object in a video layer by a point on it (AI object selection, like a magic wand that understands objects) and follows it through the clip. Writes a greyscale matte video next to the scene (white = the object) and adds it as a hidden layer, e.g. "matte1". Use it on any layer with "matte": {"layer": "matte1", "mode": "luma"} to keep only the object, or "lumaInverted" to cut it out; or pass cutout. Look at a preview frame first to pick the point, in video pixels. The model (about 6 MB) downloads on first use.',
  inputSchema: {
    scenePath: z.string().describe('Path to the scene .json file; it is updated in place.'),
    layer: z.string().describe('Id of the video layer.'),
    at: z.tuple([z.number(), z.number()]).describe('A point on the object on the first frame, in the video\'s own pixels.'),
    add: z.array(z.tuple([z.number(), z.number()])).optional().describe('More points on parts of the object the selection missed (they move with the first point).'),
    remove: z.array(z.tuple([z.number(), z.number()])).optional().describe('Points on things the selection wrongly took in.'),
    from: z.number().int().optional().describe('First layer frame (default: where the layer starts).'),
    to: z.number().int().optional().describe('Last layer frame, inclusive (default: the layer end or video end).'),
    name: z.string().optional().describe('Matte layer id; an AI matte of that name is redone.'),
    composition: z.string().optional().describe('Composition holding the layer (default: main).'),
    choke: z.number().optional().describe('Pixels to shrink the matte by; negative grows it (e.g. -6 to take in a shadow edge or motion blur).'),
    feather: z.number().min(0).optional().describe('Pixels of soft edge (default 2).'),
    cutout: z.enum(['keep', 'remove']).optional().describe('Also matte the video layer itself: keep = only the object shows, remove = the object is cut out.'),
  },
}, guard(async ({ scenePath, layer, at, add, remove, from, to, name, composition, choke, feather, cutout }) => {
  const { matteInScene } = await import('./matte.js');
  const r = await matteInScene(scenePath, { layer, at, add, remove, from, to, name, comp: composition, choke, feather, cutout });
  const warn = r.held.length ? `\nframes ${r.held.join(', ')} the selection jumped and kept its previous shape, moved with the object: check them` : '';
  return text(`matted ${r.frames} frames into ${r.file}, added as hidden layer "${r.name}"${warn}\nuse it: "matte": { "layer": "${r.name}", "mode": "luma" } (or "lumaInverted" to cut the object out)`);
}));

server.registerTool('fill_object', {
  title: 'Content-aware fill (remove an object from a video)',
  description: 'Removes an object from every frame of a video layer, using its matte (make one with matte_object first): each hidden pixel is taken from the nearest frame that shows the background there, lined up for camera movement; what no frame shows is made up from the surroundings. Writes a clean plate video next to the scene, adds it as a layer "<layer>-clean" above the original and hides the original.',
  inputSchema: {
    scenePath: z.string().describe('Path to the scene .json file; it is updated in place.'),
    layer: z.string().describe('Id of the video layer.'),
    matte: z.string().optional().describe('Id of the matte layer (white = remove). Default: the AI matte made for this layer.'),
    grow: z.number().min(0).optional().describe('Pixels added around the matte (default 4); more takes in blurry edges and contact shadows.'),
    feather: z.number().min(0).optional().describe('Pixels over which the fill fades into the original (default 3).'),
    name: z.string().optional().describe('Suffix of the clean plate layer id (default "clean").'),
    composition: z.string().optional().describe('Composition holding the layer (default: main).'),
  },
}, guard(async ({ scenePath, layer, matte, grow, feather, name, composition }) => {
  const { fillInScene } = await import('./fill.js');
  const r = await fillInScene(scenePath, { layer, matte, grow, feather, name, comp: composition });
  const total = r.filled + r.invented;
  const pct = total ? `\n${Math.round((100 * r.filled) / total)}% of the hidden background came from other frames${r.invented ? `, ${Math.round((100 * r.invented) / total)}% was made up from its surroundings (check those frames)` : ''}` : '';
  return text(`removed the object from ${r.frames} frames into ${r.file}, added as layer "${r.name}"; "${layer}" is now hidden${pct}`);
}));

server.registerTool('track_point', {
  title: 'Track a point in a video',
  description: 'Follows a point (a corner, a mark, an edge crossing) through a video layer of a scene file and writes its path into the file as a null layer named e.g. "track1", parented to the video. Then stick any layer to it with "position": {"expr": "layer(\'track1\').toComp([0, 0])"}. Look at a preview frame first to pick the point, in video pixels.',
  inputSchema: {
    scenePath: z.string().describe('Path to the scene .json file; it is updated in place.'),
    layer: z.string().describe('Id of the video layer.'),
    at: z.tuple([z.number(), z.number()]).describe('The point on the first tracked frame, in the video\'s own pixels.'),
    from: z.number().int().optional().describe('First layer frame to track (default: where the layer starts).'),
    to: z.number().int().optional().describe('Last layer frame to track, inclusive (default: the layer end or video end).'),
    name: z.string().optional().describe('Null layer id; an existing null of that name gets a new path.'),
    composition: z.string().optional().describe('Composition holding the layer (default: main).'),
    patch: z.number().int().min(7).optional().describe('Size in px of the square that is matched (default 31). Bigger is steadier, smaller follows finer detail.'),
    search: z.number().int().min(2).optional().describe('How far in px the point may move between frames (default 40).'),
  },
}, guard(async ({ scenePath, layer, at, from, to, name, composition, patch, search }) => {
  const { trackInScene } = await import('./track.js');
  const r = await trackInScene(scenePath, { layer, at, from, to, name, comp: composition, patch, search });
  const warn = r.lowConfidence.length ? `\nweak match on frames ${r.lowConfidence.join(', ')}: check them, or pick a more distinct point` : '';
  return text(`tracked ${r.frames} frames into null layer "${r.name}" (parented to "${layer}")${warn}\nstick a layer to it: "position": { "expr": "layer('${r.name}').toComp([0, 0])" }`);
}));

server.registerTool('text_to_shapes', {
  title: 'Create shapes from text',
  description: 'Turns a text layer into one shape layer per letter (outlines from the font asset of its family), laid out exactly as the text was drawn. The text layer becomes a null in its place that the letters are parented to; each letter\'s anchor is its own centre. Then animate letters one by one: morph their paths (keyframe shape.d), scale, spin, and stagger them with sequence_layers. Edits the scene file.',
  inputSchema: {
    scenePath: z.string().describe('Path to the scene .json file (changed in place).'),
    layer: z.string().describe('Id of the text layer.'),
    comp: z.string().optional().describe('Composition id (default: main).'),
  },
}, guard(async ({ scenePath, layer, comp }) => {
  const { textToShapes } = await import('./textshapes.js');
  const { readFile, writeFile } = await import('node:fs/promises');
  const { resolve, dirname } = await import('node:path');
  const f = resolve(scenePath);
  const r = textToShapes(JSON.parse(await readFile(f, 'utf8')), { comp, layer, baseDir: dirname(f) });
  await writeFile(f, JSON.stringify(r.scene, null, 2) + '\n');
  const warn = r.warnings.length ? `\nwarnings:\n- ${r.warnings.join('\n- ')}` : '';
  return text(`"${layer}" is now a null; letter layers (reading order): ${r.layers.join(', ')}${warn}`);
}));

server.registerTool('sequence_layers', {
  title: 'Sequence layers',
  description: 'Starts layers one after another, `step` frames apart, like staggering letters or list items. Each layer moves whole (in point and its keyframes); out points stay. Give the layers in order, or the children of a parent layer (top of the stack first; after text_to_shapes that is reading order). Edits the scene file.',
  inputSchema: {
    scenePath: z.string().describe('Path to the scene .json file (changed in place).'),
    layers: z.array(z.string()).optional().describe('Layer ids, in the order they should start.'),
    children: z.string().optional().describe('Or: sequence the children of this layer.'),
    step: z.number().optional().describe('Frames between one layer starting and the next (default 3).'),
    from: z.number().optional().describe('Comp frame the first one starts (default: where it starts now).'),
    reverse: z.boolean().optional().describe('Start from the last one.'),
    comp: z.string().optional().describe('Composition id (default: main).'),
  },
}, guard(async ({ scenePath, layers, children, step, from, reverse, comp }) => {
  const { sequenceLayers } = await import('./sequence.js');
  const { readFile, writeFile } = await import('node:fs/promises');
  const { resolve } = await import('node:path');
  const f = resolve(scenePath);
  const out = sequenceLayers(JSON.parse(await readFile(f, 'utf8')), { comp, layers, children, step, from, order: reverse ? 'reverse' : 'forward' });
  await writeFile(f, JSON.stringify(out, null, 2) + '\n');
  return text(`sequenced, ${step ?? 3} frames apart`);
}));

server.registerTool('import_psd', {
  title: 'Import a Photoshop file',
  description: 'Turns a layered .psd into a scene file: each pixel layer becomes a PNG image layer in place, text layers become editable text layers, groups become null parents, and opacity, visibility, blend modes and drop shadows carry over. Then animate the layers and render.',
  inputSchema: {
    psdPath: z.string().describe('Path to the .psd file.'),
    scenePath: z.string().optional().describe('Where to write the scene (default: next to the .psd, same name, .json). Layer PNGs go in <name>-layers/ beside it.'),
    fps: z.number().int().min(1).optional().describe('Frame rate of the new composition (default 30).'),
    duration: z.number().int().min(1).optional().describe('Length in frames (default 90).'),
  },
}, guard(async ({ psdPath, scenePath, fps, duration }) => {
  const { importPsd } = await import('./psd.js');
  const r = importPsd(psdPath, { out: scenePath, fps, duration });
  const c = r.scene.compositions.main;
  const ids = c.layers.map((l) => `${l.id} (${l.type})`).join(', ');
  const warn = r.warnings.length ? `\nwarnings:\n- ${r.warnings.join('\n- ')}` : '';
  return text(`imported ${r.layers} layers (${c.width}x${c.height}) into ${r.file}\nlayers, top first: ${ids}${warn}`);
}));

server.registerTool('export_lottie', {
  title: 'Export a Lottie animation',
  description: 'Writes a scene as a Lottie JSON animation (for web, iOS and Android players). Shapes, solids, images (embedded), text, nulls, precomps, keyframes with their easing, parenting, blend modes, masks and track mattes carry over; expressions are baked per frame. Returns what could not be exported (3D, video, effects, text animators, puppet pins, motion blur).',
  inputSchema: {
    scenePath: z.string().describe('Path to the scene .json file.'),
    output: z.string().optional().describe('Where to write the Lottie file (default: <scene>.lottie.json).'),
  },
}, guard(async ({ scenePath, output }) => {
  const { exportLottie } = await import('./lottie.js');
  const { writeFile } = await import('node:fs/promises');
  const { resolve } = await import('node:path');
  const { lottie, warnings } = exportLottie(resolve(scenePath));
  const out = resolve(output ?? scenePath.replace(/\.json$/i, '') + '.lottie.json');
  await writeFile(out, JSON.stringify(lottie));
  const warn = warnings.length ? `\nnot exported:\n- ${warnings.join('\n- ')}` : '';
  return text(`wrote ${out} (Lottie, ${lottie.w}x${lottie.h}, ${lottie.op} frames at ${lottie.fr} fps)${warn}`);
}));

const transport = new StdioServerTransport();
await server.connect(transport);
const shutdown = async () => { await closeBrowser(); process.exit(0); };
process.stdin.on('close', shutdown);
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
