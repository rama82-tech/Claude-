// AI mattes ("roto"): click an object on one frame of a video and get a matte of it on every frame.
//
// Each frame is segmented by the interactive segmenter (src/segment.js) at a point on the object. The point
// follows the object: it is point-tracked (src/track.js) when it sits on detail, otherwise it moves to the
// middle of the previous frame's matte. More points add parts the first click missed ("add"), others take
// parts away ("remove"); they move with the first point. A frame whose matte suddenly grows or shrinks by
// more than half keeps the previous matte instead (the segmenter latched onto something else). Mattes are
// averaged with their neighbours in time to stop edge chatter, then choked and feathered, and written as a
// greyscale video: white = the object. In a scene it becomes a hidden layer that other layers use as a luma
// matte.
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, relative, resolve } from 'node:path';
import { FFMPEG, probeVideo } from './video.js';
import { streamFrames, trackPoint } from './track.js';
import { openSegmenter } from './segment.js';
import { validateScene } from './validate.js';

const MAX_SIDE = 960; // frames are segmented at most this size (the model itself works at 512)

/** Separable running min (erode) or max (dilate) with a (2r+1) window, in place. */
function minMax(m, w, h, r, takeMax) {
  if (r < 1) return m;
  const tmp = new Float32Array(m.length);
  const pick = takeMax ? Math.max : Math.min;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = m[y * w + x];
    for (let k = Math.max(0, x - r), e = Math.min(w - 1, x + r); k <= e; k++) v = pick(v, m[y * w + k]);
    tmp[y * w + x] = v;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = tmp[y * w + x];
    for (let k = Math.max(0, y - r), e = Math.min(h - 1, y + r); k <= e; k++) v = pick(v, tmp[k * w + x]);
    m[y * w + x] = v;
  }
  return m;
}

/** Box blur of radius r, run twice (close to a Gaussian), in place. */
function blur(m, w, h, r) {
  if (r < 1) return m;
  const tmp = new Float32Array(m.length), n = 2 * r + 1;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += m[y * w + Math.max(0, Math.min(w - 1, k))];
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = s / n;
        s += m[y * w + Math.min(w - 1, x + r + 1)] - m[y * w + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[Math.max(0, Math.min(h - 1, k)) * w + x];
      for (let y = 0; y < h; y++) {
        m[y * w + x] = s / n;
        s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
      }
    }
  }
  return m;
}

/** The pixel of a matte deepest inside it near its middle: the centroid, or the matte pixel nearest it. */
function middleOf(m, w, h) {
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (m[y * w + x] > 0.5) { sx += x; sy += y; n++; }
  if (!n) return null;
  const cx = sx / n, cy = sy / n;
  if (m[Math.round(cy) * w + Math.round(cx)] > 0.5) return [cx, cy];
  let best = null, bd = Infinity;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (m[y * w + x] <= 0.5) continue;
    const d = (x - cx) ** 2 + (y - cy) ** 2;
    if (d < bd) { bd = d; best = [x, y]; }
  }
  return best;
}

/**
 * Keeps only the part of a matte joined to the point it was asked about (with its soft edge): the segmenter
 * sometimes also lights up a look-alike patch elsewhere.
 */
function connected(m, w, h, [px, py]) {
  let seed = -1, bd = Infinity;
  const cx = Math.round(px), cy = Math.round(py), R = 12;
  for (let y = Math.max(0, cy - R); y <= Math.min(h - 1, cy + R); y++) for (let x = Math.max(0, cx - R); x <= Math.min(w - 1, cx + R); x++) {
    const d = (x - cx) ** 2 + (y - cy) ** 2;
    if (m[y * w + x] > 0.5 && d < bd) { bd = d; seed = y * w + x; }
  }
  if (seed < 0) return m;
  const keep = new Uint8Array(m.length), stack = [seed];
  keep[seed] = 1;
  while (stack.length) {
    const i = stack.pop(), x = i % w, y = (i / w) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
      if (j >= 0 && !keep[j] && m[j] > 0.5) { keep[j] = 1; stack.push(j); }
    }
  }
  const near = minMax(Float32Array.from(keep), w, h, 3, true);
  for (let i = 0; i < m.length; i++) m[i] *= near[i];
  return m;
}

/** A matte moved by whole pixels [dx, dy]. */
function translate(m, w, h, [dx, dy]) {
  const o = new Float32Array(m.length);
  for (let y = Math.max(0, dy); y < Math.min(h, h + dy); y++) for (let x = Math.max(0, dx); x < Math.min(w, w + dx); x++) o[y * w + x] = m[(y - dy) * w + x - dx];
  return o;
}

const area = (m) => { let a = 0; for (let i = 0; i < m.length; i++) a += m[i] > 0.5 ? 1 : 0; return a; };

/** Starts ffmpeg encoding greyscale w x h frames (scaled to outW x outH) into `out`. */
function encoder(out, w, h, outW, outH, fps) {
  const ff = spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${w}x${h}`, '-r', String(fps), '-i', 'pipe:0',
    '-vf', `scale=${outW}:${outH}:flags=bicubic,format=yuv420p`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '12', '-r', String(fps), out]);
  let err = '';
  ff.stderr.on('data', (d) => { err += d; });
  const done = new Promise((res, rej) => {
    ff.on('error', rej);
    ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg could not write the matte: ${err.trim() || c}`))));
  });
  return {
    write: (bytes) => new Promise((res) => (ff.stdin.write(Buffer.from(bytes)) ? res() : ff.stdin.once('drain', res))),
    end: () => { ff.stdin.end(); return done; },
  };
}

/**
 * Makes a matte video of the object under `at` (video pixels on frame `from`).
 * @param {string} file the source video
 * @param {{ fps: number, from?: number, to?: number, at: [number, number], add?: [number, number][], remove?: [number, number][],
 *   threshold?: number, choke?: number, feather?: number, out: string, onProgress?: (done: number, total: number) => void }} o
 *   choke: pixels to shrink the matte by (negative grows it); feather: pixels of soft edge.
 * @returns {Promise<{ frames: number, held: number[], follow: 'track' | 'matte', coverage: number[] }>}
 */
export async function matteVideo(file, { fps, from = 0, to, at, add = [], remove = [], threshold = 0.5, choke = 0, feather = 2, out, onProgress, stopAtEnd = false }) {
  const { width: W, height: H, duration } = await probeVideo(file);
  if (to === undefined) { to = Math.max(from, Math.floor(duration * fps) - 1); stopAtEnd = true; }
  const inFrame = ([x, y]) => x >= 0 && y >= 0 && x < W && y < H;
  for (const p of [at, ...add, ...remove]) if (!inFrame(p)) throw new Error(`point ${p} is outside the ${W}x${H} video`);
  const k = Math.min(1, MAX_SIDE / Math.max(W, H));
  const w = Math.max(2, Math.round(W * k / 2) * 2), h = Math.max(2, Math.round(H * k / 2) * 2);
  const sx = w / W, sy = h / H;

  // Where the first point goes on each frame: tracked when it can be, otherwise led by the matte.
  let path = null;
  if (to > from) {
    try {
      const t = await trackPoint(file, { fps, from, to, at, stopAtEnd: true });
      path = new Map(t.points.filter((p) => p.confidence >= 0.5).map((p) => [p.frame, p.at]));
      if (path.size < (t.points.length * 0.8)) path = null; // the track was lost too often to lead
    } catch { path = null; }
  }

  const seg = await openSegmenter();
  const enc = encoder(out, w, h, W, H, fps);
  const held = [], coverage = [];
  const lo = Math.max(0, threshold - 0.15), hi = Math.min(1, threshold + 0.15);
  const finish = async (m) => {
    // soft threshold, choke, feather, to bytes
    for (let i = 0; i < m.length; i++) { const t = Math.max(0, Math.min(1, (m[i] - lo) / (hi - lo))); m[i] = t * t * (3 - 2 * t); }
    const c = Math.round(Math.abs(choke) * sx);
    if (c) minMax(m, w, h, c, choke < 0);
    blur(m, w, h, Math.round(feather * sx / 2));
    const b = new Uint8Array(m.length);
    let cov = 0;
    for (let i = 0; i < m.length; i++) { b[i] = Math.round(Math.max(0, Math.min(1, m[i])) * 255); cov += m[i]; }
    coverage.push(cov / m.length);
    await enc.write(b);
  };
  // A matte averaged with its neighbours in time (weights 1/4, 1/2, 1/4; missing neighbours left out).
  const smooth = (a, m, c) => {
    const o = new Float32Array(m.length), wa = a ? 0.25 : 0, wc = c ? 0.25 : 0, n = wa + 0.5 + wc;
    for (let j = 0; j < o.length; j++) o[j] = ((a ? wa * a[j] : 0) + 0.5 * m[j] + (c ? wc * c[j] : 0)) / n;
    return o;
  };
  let prev = null, before = null, mid0 = null, mid = null, frames = 0, ok = false, parts = [], lastShift = null, firstParts = [];
  try {
    await streamFrames(file, fps, w, h, to + 1, async (i, rgba) => {
      if (i < from) return true;
      // The first point, and how far the others move with it.
      let main, shift;
      if (i === from || !path?.has(i) && !mid) { main = at; shift = [0, 0]; }
      else if (path?.has(i)) { main = path.get(i); shift = [main[0] - at[0], main[1] - at[1]]; }
      else { main = mid; shift = [mid[0] - mid0[0], mid[1] - mid0[1]]; }
      const px = (p) => [Math.max(0, Math.min(w - 1, p[0] * sx)), Math.max(0, Math.min(h - 1, p[1] * sy))];
      const moved = (p) => px([p[0] + shift[0], p[1] + shift[1]]);
      // Each point gives a part. A part whose area suddenly halves or grows by half (the segmenter latched onto
      // something else) is replaced by its last good self, moved along with the object.
      const step = lastShift ? [Math.round((shift[0] - lastShift[0]) * sx), Math.round((shift[1] - lastShift[1]) * sy)] : [0, 0];
      const pts = [px(main), ...add.map(moved), ...remove.map(moved)];
      const got = [];
      let jumped = false;
      for (let k = 0; k < pts.length; k++) {
        let c = connected(Float32Array.from(await seg.segment(rgba, w, h, pts[k]), (v) => v / 255), w, h, pts[k]);
        // A refinement point (add/remove) refines what it took in on the first frame: its part stays within
        // that shape, moved with the object, plus a margin for change of shape.
        if (k > 0 && firstParts[k]) {
          const total = [Math.round(shift[0] * sx), Math.round(shift[1] * sy)];
          const fp = firstParts[k];
          const zone = minMax(translate(fp.m, w, h, total), w, h, fp.margin, true);
          for (let j = 0; j < c.length; j++) c[j] *= zone[j];
        }
        if (k > 0 && !firstParts[k]) firstParts[k] = { m: Float32Array.from(c, (v) => (v > 0.5 ? 1 : 0)), margin: Math.round(4 + 0.25 * Math.sqrt(area(c))) };
        const was = parts[k];
        if (was) {
          const a0 = area(was), a1 = area(c);
          if (a0 > 0 && (a1 < a0 * 0.5 || a1 > a0 * 1.5)) { c = translate(was, w, h, step); if (k === 0) jumped = true; }
        }
        got.push(c);
      }
      parts = got;
      lastShift = shift;
      if (jumped) held.push(i);
      const use = new Float32Array(w * h);
      for (let k = 0; k <= add.length; k++) { const c = got[k]; for (let j = 0; j < use.length; j++) use[j] = Math.max(use[j], c[j]); }
      for (let k = add.length + 1; k < got.length; k++) { const c = got[k]; for (let j = 0; j < use.length; j++) if (c[j] > use[j]) use[j] = Math.min(use[j], 1 - c[j]); }
      const c = middleOf(use, w, h);
      if (c) { mid = [c[0] / sx, c[1] / sy]; mid0 ??= mid; }
      // Emit the previous frame now that its next neighbour is known.
      if (prev) await finish(smooth(before, prev, use));
      before = prev; prev = use;
      frames++;
      onProgress?.(i - from + 1, to - from + 1);
      return i < to;
    }, 'rgba');
    if (!frames) throw new Error(`the video has no frame ${from}`);
    await finish(smooth(before, prev, null));
    if (frames < to - from + 1 && !stopAtEnd) throw new Error(`the video ends at frame ${from + frames - 1}, before frame ${to}`);
    ok = true;
  } finally {
    await seg.close();
    const done = enc.end();
    if (ok) await done; else done.catch(() => {});
  }
  return { frames, held, follow: path ? 'track' : 'matte', coverage };
}

/**
 * Mattes an object of a video layer in a scene file: writes `<layer>-<name>.mp4` next to the scene and adds it
 * as a hidden video layer `name` (same timing and transform as the video). cutout: 'keep' gives the video layer
 * a luma matte from it (only the object shows), 'remove' an inverted one (the object is cut out of the shot).
 * @returns {Promise<{ name, file, frames, held: number[], follow, scene }>}
 */
export async function matteInScene(sceneFile, { comp: compId, layer: layerId, at, add, remove, from, to, name, threshold, choke, feather, cutout, write = true, onProgress } = {}) {
  const path = resolve(sceneFile);
  const raw = JSON.parse(await readFile(path, 'utf8'));
  const v = validateScene(raw);
  if (!v.ok) throw new Error(`the scene has errors:\n  ${v.errors.join('\n  ')}`);
  compId ??= raw.main;
  const comp = v.scene.compositions[compId];
  if (!comp) throw new Error(`no composition "${compId}"`);
  const L = comp.layers.find((l) => l.id === layerId);
  if (!L) throw new Error(`no layer "${layerId}" in composition "${compId}"`);
  if (L.type !== 'video') throw new Error(`layer "${layerId}" is a ${L.type}; an AI matte needs a video layer`);
  const src = resolve(path, '..', v.scene.assets[L.asset].src);
  const stopAtEnd = to === undefined;
  from ??= Math.max(0, L.in - L.startOffset);
  to ??= L.out - L.startOffset - 1;
  const rawComp = raw.compositions[compId];
  name ??= (() => { for (let i = 1; ; i++) if (!rawComp.layers.some((l) => l.id === `matte${i}`) && !raw.assets?.[`matte${i}`]) return `matte${i}`; })();
  if (!/^[\w.-]+$/.test(name)) throw new Error(`matte name "${name}" may only use letters, digits, "_", "-" and "."`);
  const existing = rawComp.layers.findIndex((l) => l.id === name);
  const isMatte = (l) => l.type === 'video' && l.asset === name && raw.assets?.[name]?.src?.endsWith(`-${name}.mp4`);
  if (existing >= 0 && !isMatte(rawComp.layers[existing])) throw new Error(`layer "${name}" exists and is not an AI matte; pick another --name`);
  const outFile = resolve(dirname(path), `${layerId}-${name}.mp4`);
  const r = await matteVideo(src, { fps: comp.fps, from, to, at, add, remove, threshold, choke, feather, out: outFile, onProgress, stopAtEnd });

  raw.assets ??= {};
  raw.assets[name] = { type: 'video', src: relative(dirname(path), outFile) || basename(outFile) };
  const rawL = rawComp.layers.find((l) => l.id === layerId);
  const layer = {
    id: name, type: 'video', asset: name, visible: false,
    ...(rawL.parent ? { parent: rawL.parent } : {}),
    startOffset: (L.startOffset || 0) + from,
    in: Math.max(L.in, (L.startOffset || 0) + from),
    out: Math.min(L.out, (L.startOffset || 0) + from + r.frames),
    ...(rawL.transform ? { transform: structuredClone(rawL.transform) } : {}),
    ...(rawL['3d'] ? { '3d': true } : {}),
  };
  if (existing >= 0) rawComp.layers[existing] = layer;
  else rawComp.layers.splice(rawComp.layers.findIndex((l) => l.id === layerId), 0, layer);
  if (cutout) rawL.matte = { layer: name, mode: cutout === 'remove' ? 'lumaInverted' : 'luma' };
  const check = validateScene(raw, { baseDir: dirname(path) });
  if (!check.ok) throw new Error(`the matte made the scene invalid:\n  ${check.errors.join('\n  ')}`);
  if (write) await writeFile(path, JSON.stringify(raw, null, 2) + '\n');
  return { name, file: outFile, frames: r.frames, held: r.held, follow: r.follow, scene: raw };
}
