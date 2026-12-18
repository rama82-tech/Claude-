import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { exportTimeline, fcpTime, timelineFormat } from '../src/timeline.js';
import { closeBrowser } from '../src/engine.js';
import { tmp } from './helpers/png.js';

after(closeBrowser);
const CLI = join(import.meta.dirname, '..', 'src', 'cli.js');
const hasOtio = spawnSync('python3', ['-c', 'import opentimelineio as o; assert "fcp_xml" in o.adapters.available_adapter_names() and "fcpx_xml" in o.adapters.available_adapter_names()']).status === 0;

/** Two 3 s clips at 30 fps and a scene that cuts them together under a title. */
function project() {
  const dir = tmp();
  for (const [n, src] of [['a.mp4', 'testsrc2'], ['b.mp4', 'smptebars']]) {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `${src}=size=64x36:rate=30:duration=3`, '-pix_fmt', 'yuv420p', join(dir, n)]);
  }
  writeFileSync(join(dir, 's.json'), JSON.stringify({
    version: 1, main: 'm',
    assets: { a: { type: 'video', src: 'a.mp4' }, b: { type: 'video', src: 'b.mp4' } },
    compositions: { m: { width: 64, height: 36, fps: 30, duration: 120, background: '#000000', layers: [
      { id: 'title', type: 'text', text: 'HI', fontSize: 12, color: '#ffffff' },
      { id: 'second', name: 'B roll', type: 'video', asset: 'b', in: 60, startOffset: 45 },
      { id: 'first', type: 'video', asset: 'a', out: 60, startOffset: -10, transform: { scale: [120, 120] } },
      { id: 'hidden', type: 'video', asset: 'a', visible: false },
    ] } },
  }));
  return dir;
}

test('formats and FCPXML times', () => {
  assert.equal(timelineFormat('x.OTIO'), 'otio');
  assert.equal(timelineFormat('x.xml'), 'xmeml');
  assert.throws(() => timelineFormat('x.edl'), /\.otio .*\.fcpxml .*\.xml/);
  assert.equal(fcpTime(45, 30), '3/2s');
  assert.equal(fcpTime(60, 30), '2s');
  assert.equal(fcpTime(1, 29.97), '1000/29970s'.replace('1000/29970s', '100/2997s'));
});

test('OTIO: footage clips with source in/out, gaps, and a graphics track with alpha', async (t) => {
  const dir = project();
  const r = await exportTimeline(join(dir, 's.json'), { out: join(dir, 'edit.otio') });
  assert.equal(r.tracks, 3);
  assert.ok(r.warnings.some((w) => /first: transform not carried/.test(w)), r.warnings.join('\n'));
  const pix = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=pix_fmt,codec_name', '-of', 'csv=p=0', r.graphics], { encoding: 'utf8' }).trim();
  assert.match(pix, /^prores,yuva444p1[02]le$/, 'ProRes 4444 with alpha');
  const j = JSON.parse(readFileSync(r.file, 'utf8'));
  const [v1, v2, g] = j.tracks.children;
  // "first": starts at comp frame 0 but layer time 0 was 10 frames earlier, so the source starts at frame 10; 60 frames.
  const c1 = v1.children[0];
  assert.equal(c1.name, 'first');
  assert.deepEqual([c1.source_range.start_time.value, c1.source_range.duration.value], [10, 60]);
  // "B roll": on screen from 60, layer time 0 at 45: source 15..; it ends when the 90-frame source runs out (comp 135 > 120).
  assert.equal(v2.children[0].OTIO_SCHEMA, 'Gap.1');
  assert.equal(v2.children[0].source_range.duration.value, 60);
  assert.deepEqual([v2.children[1].name, v2.children[1].source_range.start_time.value, v2.children[1].source_range.duration.value], ['B roll', 15, 60]);
  assert.match(v2.children[1].media_references.DEFAULT_MEDIA.target_url, /^file:\/\/.*b\.mp4$/);
  assert.equal(g.name, 'Graphics');
  if (!hasOtio) return t.diagnostic('opentimelineio not installed: skipped reading it back');
  const py = `import opentimelineio as o, sys
tl = o.adapters.read_from_file(sys.argv[1])
if not isinstance(tl, o.schema.Timeline): tl = [x for x in tl if isinstance(x, o.schema.Timeline)][0]
for tr in tl.video_tracks():
  for c in tr.find_clips():
    r = c.trimmed_range_in_parent()
    print(tr.name, c.name, int(c.source_range.start_time.value), int(r.start_time.value), int(r.duration.value))`;
  for (const ext of ['otio', 'fcpxml', 'xml']) {
    const e = ext === 'otio' ? r : await exportTimeline(join(dir, 's.json'), { out: join(dir, `edit.${ext}`), graphics: false });
    const lines = execFileSync('python3', ['-c', py, e.file], { encoding: 'utf8' }).trim().split('\n').map((l) => l.split(' ').slice(-4).join(' '));
    assert.ok(lines.includes('first 10 0 60'), `${ext}: ${lines}`);
    assert.ok(lines.some((l) => /15 60 60$/.test(l)), `${ext}: ${lines}`);
    if (ext === 'otio') assert.ok(lines.includes('Graphics 0 0 120'), `${ext}: ${lines}`);
  }
});

test('CLI export-timeline, and footage-free scenes', () => {
  const dir = project();
  const out = execFileSync('node', [CLI, 'export-timeline', join(dir, 's.json'), '-o', join(dir, 'cut.fcpxml'), '--no-graphics'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.match(out, /cut\.fcpxml \(fcpxml, 2 track\(s\), 2 clip\(s\)\)/);
  assert.ok(!existsSync(join(dir, 'cut-graphics.mov')));
  writeFileSync(join(dir, 'g.json'), JSON.stringify({ version: 1, main: 'm', compositions: { m: { width: 32, height: 32, fps: 30, duration: 5, layers: [{ id: 't', type: 'text', text: 'x', fontSize: 8 }] } } }));
  const g = execFileSync('node', [CLI, 'export-timeline', join(dir, 'g.json'), '-o', join(dir, 'g.xml')], { encoding: 'utf8' });
  assert.match(g, /1 track\(s\), 1 clip\(s\)/);
  const r = spawnSync('node', [CLI, 'export-timeline', join(dir, 'g.json'), '-o', join(dir, 'h.xml'), '--no-graphics'], { encoding: 'utf8' });
  assert.match(r.stderr, /nothing to export/);
});
