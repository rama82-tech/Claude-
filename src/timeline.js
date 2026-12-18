// Timeline export: hands a scene to an editing app as an edit, not a flattened movie. Each video layer of the main
// composition becomes a clip of its source footage on its own track (with the right in/out points), and everything
// else (titles, shapes, effects) can be rendered as one ProRes 4444 overlay with alpha on the top track.
// Formats: OpenTimelineIO (.otio), Final Cut Pro XML (.fcpxml, also read by DaVinci Resolve) and
// Premiere Pro XML (.xml, "xmeml", also read by Resolve and others).
import { writeFile, mkdir } from 'node:fs/promises';
import { basename, dirname, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadScene } from './load.js';
import { validateScene } from './validate.js';
import { probeVideo } from './video.js';
import { renderScene } from './render.js';

export const TIMELINE_FORMATS = { '.otio': 'otio', '.fcpxml': 'fcpxml', '.xml': 'xmeml' };

/** Which format an output path asks for. */
export function timelineFormat(out) {
  const f = TIMELINE_FORMATS[extname(out).toLowerCase()];
  if (!f) throw new Error(`timeline: unsupported "${out}": use .otio (OpenTimelineIO), .fcpxml (Final Cut, Resolve) or .xml (Premiere, Resolve)`);
  return f;
}

/**
 * Works out the edit: tracks of clips in comp frames.
 * @returns {{ name, fps, width, height, duration, tracks: {name, clips: {name, file, recordIn, recordOut, sourceIn, sourceFrames}[]}[], warnings: string[] }}
 */
export async function planTimeline(raw, { baseDir, name = 'Strata edit' } = {}) {
  const v = validateScene(raw, { baseDir });
  if (!v.ok) throw new Error(`scene is invalid:\n${v.errors.join('\n')}`);
  const scene = v.scene;
  const comp = scene.compositions[scene.main];
  const warnings = [...v.warnings];
  const tracks = [];
  const probed = new Map();
  // Layer 0 is the top, so walk bottom-up: V1 is the lowest video layer.
  for (const L of [...comp.layers].reverse()) {
    if (L.type === 'precomp') {
      const inner = scene.compositions[L.composition]?.layers.some((x) => x.type === 'video');
      if (inner) warnings.push(`${L.id}: video inside precomp "${L.composition}" is not exported as footage (it is in the graphics render)`);
      continue;
    }
    if (L.type !== 'video') continue;
    if (L.visible === false) continue; // mattes and hidden originals
    const asset = scene.assets[L.asset];
    const file = resolve(baseDir, asset.src);
    if (!probed.has(file)) probed.set(file, await probeVideo(file));
    const sourceFrames = Math.max(1, Math.floor(probed.get(file).duration * comp.fps + 1e-6));
    const offset = L.startOffset ?? 0;
    let a = Math.max(0, L.in ?? 0, offset), b = Math.min(comp.duration, L.out ?? comp.duration);
    if (L.loop) warnings.push(`${L.id}: looping is not exported; the clip plays once`);
    b = Math.min(b, offset + sourceFrames);
    if (b <= a) { warnings.push(`${L.id}: never on screen, skipped`); continue; }
    const given = raw.compositions?.[scene.main]?.layers?.find((x) => x.id === L.id) ?? {}; // as written, before defaults
    const extras = ['transform', 'effects', 'masks', 'matte', 'puppet', 'blendMode'].filter((k) => given[k] !== undefined && !(Array.isArray(given[k]) && !given[k].length) && given[k] !== 'normal');
    if (extras.length) warnings.push(`${L.id}: ${extras.join(', ')} not carried into the edit (the clip is placed full frame)`);
    tracks.push({ name: L.name ?? L.id, clips: [{ name: L.name ?? L.id, file, recordIn: a, recordOut: b, sourceIn: a - offset, sourceFrames }] });
  }
  return { name, fps: comp.fps, width: comp.width, height: comp.height, duration: comp.duration, tracks, warnings };
}

/** The scene with its footage hidden and a transparent background: what goes on the graphics track. */
export function graphicsScene(raw) {
  const s = structuredClone(raw);
  const comp = s.compositions[s.main ?? 'main'];
  delete comp.background;
  let left = 0;
  for (const L of comp.layers) {
    if (L.type === 'video') L.visible = false;
    else if (L.visible !== false) left++;
  }
  return { scene: s, empty: left === 0 };
}

// ---- writers

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const url = (file) => pathToFileURL(file).href;

function rt(value, rate) { return { OTIO_SCHEMA: 'RationalTime.1', rate, value }; }
function range(start, dur, rate) { return { OTIO_SCHEMA: 'TimeRange.1', start_time: rt(start, rate), duration: rt(dur, rate) }; }

export function toOtio(plan) {
  const r = plan.fps;
  const tracks = plan.tracks.map((t) => {
    const children = [];
    let at = 0;
    for (const c of t.clips) {
      if (c.recordIn > at) children.push({ OTIO_SCHEMA: 'Gap.1', name: '', metadata: {}, source_range: range(0, c.recordIn - at, r), effects: [], markers: [], enabled: true });
      children.push({
        OTIO_SCHEMA: 'Clip.2', name: c.name, metadata: {}, enabled: true, effects: [], markers: [],
        source_range: range(c.sourceIn, c.recordOut - c.recordIn, r),
        media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', name: basename(c.file), metadata: {}, target_url: url(c.file), available_range: range(0, c.sourceFrames, r), available_image_bounds: null } },
        active_media_reference_key: 'DEFAULT_MEDIA',
      });
      at = c.recordOut;
    }
    return { OTIO_SCHEMA: 'Track.1', name: t.name, kind: 'Video', metadata: {}, source_range: null, effects: [], markers: [], enabled: true, children };
  });
  return JSON.stringify({
    OTIO_SCHEMA: 'Timeline.1', name: plan.name, metadata: { strata: { width: plan.width, height: plan.height } },
    global_start_time: rt(0, r),
    tracks: { OTIO_SCHEMA: 'Stack.1', name: 'tracks', metadata: {}, source_range: null, effects: [], markers: [], enabled: true, children: tracks },
  }, null, 2);
}

/** Frames as an FCPXML rational time, e.g. 45 frames at 30 fps -> "3/2s". */
export function fcpTime(frames, fps) {
  let n = Math.round(frames * 1000), d = Math.round(fps * 1000);
  const g = (a, b) => (b ? g(b, a % b) : a);
  const k = g(Math.abs(n), d) || 1;
  n /= k; d /= k;
  return d === 1 ? `${n}s` : `${n}/${d}s`;
}

export function toFcpxml(plan) {
  const T = (f) => fcpTime(f, plan.fps);
  const files = [...new Set(plan.tracks.flatMap((t) => t.clips.map((c) => c.file)))];
  const id = (f) => `r${files.indexOf(f) + 2}`;
  const frames = new Map(plan.tracks.flatMap((t) => t.clips.map((c) => [c.file, c.sourceFrames])));
  const assets = files.map((f) => `    <asset id="${id(f)}" name="${esc(basename(f))}" start="0s" duration="${T(frames.get(f))}" hasVideo="1" format="r1">
      <media-rep kind="original-media" src="${esc(url(f))}"/>
    </asset>`).join('\n');
  const clips = plan.tracks.flatMap((t, lane) => t.clips.map((c) =>
    `            <asset-clip ref="${id(c.file)}" lane="${lane + 1}" name="${esc(c.name)}" offset="${T(c.recordIn)}" start="${T(c.sourceIn)}" duration="${T(c.recordOut - c.recordIn)}"/>`)).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="r1" frameDuration="${T(1)}" width="${plan.width}" height="${plan.height}"/>
${assets}
  </resources>
  <library>
    <event name="${esc(plan.name)}">
      <project name="${esc(plan.name)}">
        <sequence format="r1" duration="${T(plan.duration)}" tcStart="0s" tcFormat="NDF">
          <spine>
            <gap name="Gap" offset="0s" start="0s" duration="${T(plan.duration)}">
${clips}
            </gap>
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
}

export function toXmeml(plan) {
  const base = Math.round(plan.fps), ntsc = Math.abs(plan.fps - base) > 1e-3 ? 'TRUE' : 'FALSE';
  const rate = `<rate><timebase>${base}</timebase><ntsc>${ntsc}</ntsc></rate>`;
  const size = `<samplecharacteristics><width>${plan.width}</width><height>${plan.height}</height></samplecharacteristics>`;
  const files = [];
  let n = 0;
  const tracks = plan.tracks.map((t) => `        <track>
${t.clips.map((c) => {
    const known = files.includes(c.file);
    if (!known) files.push(c.file);
    const fid = `file-${files.indexOf(c.file) + 1}`;
    const file = known ? `<file id="${fid}"/>` : `<file id="${fid}"><name>${esc(basename(c.file))}</name><pathurl>${esc(url(c.file).replace('file:///', 'file://localhost/'))}</pathurl>${rate}<duration>${c.sourceFrames}</duration><media><video>${size}</video></media></file>`;
    return `          <clipitem id="clipitem-${++n}"><name>${esc(c.name)}</name><enabled>TRUE</enabled><duration>${c.sourceFrames}</duration>${rate}<start>${c.recordIn}</start><end>${c.recordOut}</end><in>${c.sourceIn}</in><out>${c.sourceIn + c.recordOut - c.recordIn}</out>${file}</clipitem>`;
  }).join('\n')}
        </track>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="sequence-1">
    <name>${esc(plan.name)}</name>
    <duration>${plan.duration}</duration>
    ${rate}
    <media>
      <video>
        <format>${size}</format>
${tracks}
      </video>
    </media>
  </sequence>
</xmeml>
`;
}

/**
 * Writes an edit for an editing app.
 * @param {string} sceneFile
 * @param {{out: string, graphics?: boolean, name?: string, onProgress?: (d:number,t:number)=>void}} opts
 *   graphics (default true): render everything but the footage to "<out name>-graphics.mov" (ProRes 4444, alpha) on the top track.
 * @returns {Promise<{file, format, tracks: number, clips: number, graphics: string|null, warnings: string[]}>}
 */
export async function exportTimeline(sceneFile, { out, graphics = true, name, onProgress } = {}) {
  const { raw, baseDir } = await loadScene(sceneFile);
  const file = resolve(out ?? sceneFile.replace(/\.json$/i, '') + '.otio');
  const format = timelineFormat(file);
  const plan = await planTimeline(raw, { baseDir, name: name ?? basename(sceneFile).replace(/\.json$/i, '') });
  let gfx = null;
  if (graphics) {
    const g = graphicsScene(raw);
    if (g.empty) plan.warnings.push('no graphics besides footage: no graphics track');
    else {
      gfx = file.replace(/\.[^.]+$/, '') + '-graphics.mov';
      await renderScene(g.scene, { baseDir, output: gfx, onProgress });
      plan.tracks.push({ name: 'Graphics', clips: [{ name: 'Graphics', file: gfx, recordIn: 0, recordOut: plan.duration, sourceIn: 0, sourceFrames: plan.duration }] });
    }
  }
  if (!plan.tracks.length) throw new Error('timeline: nothing to export (no footage, and graphics turned off)');
  const body = format === 'otio' ? toOtio(plan) : format === 'fcpxml' ? toFcpxml(plan) : toXmeml(plan);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, body);
  return { file, format, tracks: plan.tracks.length, clips: plan.tracks.reduce((s, t) => s + t.clips.length, 0), graphics: gfx, warnings: plan.warnings };
}
