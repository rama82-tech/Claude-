// Point tracking: follow a small patch of a video from frame to frame and
// write its path into the scene as an animated null layer.
//
// Frames are decoded by ffmpeg as greyscale and streamed, one at a time.
// Each frame, a window around the predicted spot is searched for the patch
// by normalised cross-correlation against two templates: the patch as it
// looked on the first frame (stops slow drift) and on the previous frame
// (follows gradual changes of look). The peak is refined to sub-pixel.
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { FFMPEG, probeVideo } from './video.js';
import { validateScene } from './validate.js';

/**
 * Streams frames 0, 1, 2... of `file` sampled at `fps`; calls onFrame(index, pixels) until it returns false
 * (or a promise of false). Pixels are greyscale (1 byte each) or, with format 'rgba', 4 bytes each.
 */
export function streamFrames(file, fps, width, height, maxFrames, onFrame, format = 'gray') {
  return new Promise((res, rej) => {
    const ff = spawn(FFMPEG, ['-v', 'error', '-i', file, '-vf', `fps=${fps},format=${format}`, '-frames:v', String(maxFrames), '-f', 'rawvideo', 'pipe:1']);
    const size = width * height * (format === 'rgba' ? 4 : 1);
    let buf = Buffer.alloc(0), index = 0, stopped = false, busy = false, ended = false, code = 0, err = '';
    const fail = (e) => { if (stopped) return; stopped = true; ff.kill(); rej(e); };
    const finish = () => { if (!busy && ended && !stopped) { stopped = true; code === 0 ? res(index) : rej(new Error(`ffmpeg failed: ${err.trim() || code}`)); } };
    // Hands whole frames to onFrame one at a time; while an async onFrame runs, the pipe is paused.
    const pump = async () => {
      if (busy) return;
      busy = true;
      while (buf.length >= size && !stopped) {
        const frame = new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + size));
        buf = buf.subarray(size);
        let more;
        try {
          more = onFrame(index++, frame);
          if (more && typeof more.then === 'function') { ff.stdout.pause(); more = await more; ff.stdout.resume(); }
        } catch (e) { busy = false; fail(e); return; }
        if (more === false) { stopped = true; ff.kill(); res(index); }
      }
      busy = false;
      finish();
    };
    ff.stderr.on('data', (d) => { err += d; });
    ff.stdout.on('data', (chunk) => {
      if (stopped) return;
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      pump();
    });
    ff.on('error', fail);
    ff.on('close', (c) => { code = c; ended = true; finish(); });
  });
}

function sample(img, w, h, x, y) {
  const x0 = Math.max(0, Math.min(w - 2, Math.floor(x))), y0 = Math.max(0, Math.min(h - 2, Math.floor(y)));
  const fx = x - x0, fy = y - y0, i = y0 * w + x0;
  return (img[i] * (1 - fx) + img[i + 1] * fx) * (1 - fy) + (img[i + w] * (1 - fx) + img[i + w + 1] * fx) * fy;
}

/** Zero-mean, unit-norm template of the (2r+1)² patch centred on sub-pixel (x, y). */
function template(img, w, h, x, y, r) {
  const n = 2 * r + 1, t = new Float32Array(n * n);
  let sum = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) sum += t[j * n + i] = sample(img, w, h, x + i - r, y + j - r);
  const mean = sum / t.length;
  let ss = 0;
  for (let k = 0; k < t.length; k++) { t[k] -= mean; ss += t[k] * t[k]; }
  const norm = Math.sqrt(ss) || 1;
  for (let k = 0; k < t.length; k++) t[k] /= norm;
  return { t, flat: ss / t.length < 4 };
}

/** Template of the first-frame patch around `at`, turned by `deg` degrees (for re-anchoring a turning target). */
function turnedTemplate(img, w, h, at, r, deg) {
  const n = 2 * r + 1, t = new Float32Array(n * n), c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
  let sum = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    // Pixel (i, j) of a patch turned by deg shows the first frame at the offset turned back by -deg.
    const ox = i - r, oy = j - r;
    sum += t[j * n + i] = sample(img, w, h, at[0] + c * ox + s * oy, at[1] - s * ox + c * oy);
  }
  const mean = sum / t.length;
  let ss = 0;
  for (let k = 0; k < t.length; k++) { t[k] -= mean; ss += t[k] * t[k]; }
  const norm = Math.sqrt(ss) || 1;
  for (let k = 0; k < t.length; k++) t[k] /= norm;
  return t;
}

/** NCC of templates A and B against the patch at integer centre (cx, cy). */
function score(img, w, cx, cy, r, A, B) {
  const n = 2 * r + 1;
  let s = 0, ss = 0, sa = 0, sb = 0;
  for (let j = 0; j < n; j++) {
    let row = (cy - r + j) * w + cx - r;
    for (let i = 0; i < n; i++, row++) {
      const v = img[row], k = j * n + i;
      s += v; ss += v * v; sa += v * A[k]; sb += v * B[k];
    }
  }
  const N = n * n, varI = ss - (s * s) / N;
  if (varI < 1e-6) return [0, 0];
  const d = Math.sqrt(varI);
  return [sa / d, sb / d];
}

/**
 * Tracks the point `at` (video pixels on frame `from`) through frame `to`.
 * Frames are numbered at `fps` from the start of the file.
 * @returns {Promise<{width, height, points: Array<{frame, at:[x,y], confidence}>}>}
 */
export async function trackPoint(file, { fps, from = 0, to, at, patch = 31, search = 40, onProgress, stopAtEnd = false } = {}) {
  const { width: w, height: h } = await probeVideo(file);
  const r = Math.max(3, Math.floor(patch / 2)), s = Math.max(2, Math.round(search));
  const inside = ([x, y]) => x >= r + 1 && y >= r + 1 && x <= w - r - 2 && y <= h - r - 2;
  if (!inside(at)) throw new Error(`point ${at} is too close to the edge of the ${w}x${h} video for a ${2 * r + 1} px patch`);
  if (!(to > from)) throw new Error('track: "to" must be after "from"');
  const points = [];
  let ref = null, prev = null, pos = [...at], vel = [0, 0], first = null, angle = 0;
  const turned = new Map();
  const turnedAt = (deg) => {
    const key = Math.round(deg * 4);
    if (!turned.has(key)) turned.set(key, turnedTemplate(first, w, h, at, r, key / 4));
    return turned.get(key);
  };
  // Best match of the turned first-frame patch within ±2 px of (cx, cy) and ±2° of `deg`, with sub-pixel refinement.
  const anchor = (img, cx, cy, deg) => {
    let best = null;
    for (let d = -2; d <= 2; d += 0.5) {
      const T = turnedAt(deg + d), g = [];
      let top = -2, tx = 0, ty = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const x = cx + dx, y = cy + dy;
        const v = inside([x, y]) ? score(img, w, x, y, r, T, T)[0] : -2;
        g[(dy + 2) * 5 + dx + 2] = v;
        if (v > top) { top = v; tx = dx; ty = dy; }
      }
      if (!best || top > best.score) {
        const at = (dx, dy) => (Math.abs(tx + dx) > 2 || Math.abs(ty + dy) > 2 ? -2 : g[(ty + dy + 2) * 5 + tx + dx + 2]);
        const pk = (m, c, p) => (m > -2 && p > -2 && m - 2 * c + p < 0 ? Math.max(-0.5, Math.min(0.5, (m - p) / (2 * (m - 2 * c + p)))) : 0);
        best = { score: top, angle: deg + d, x: cx + tx + pk(at(-1, 0), top, at(1, 0)), y: cy + ty + pk(at(0, -1), top, at(0, 1)) };
      }
    }
    return best;
  };
  await streamFrames(file, fps, w, h, to + 1, (i, img) => {
    if (i < from) return true;
    if (i === from) {
      ref = template(img, w, h, pos[0], pos[1], r);
      if (ref.flat) throw new Error(`the patch at ${at} has almost no detail to follow; pick a corner, a mark or an edge crossing`);
      prev = ref;
      first = Float32Array.from(img);
      points.push({ frame: i, at: [...pos], confidence: 1 });
      return true;
    }
    const guess = [pos[0] + vel[0], pos[1] + vel[1]];
    const gx = Math.round(guess[0]), gy = Math.round(guess[1]);
    const n = 2 * s + 1, grid = new Float32Array(n * n).fill(-2);
    let best = -2, bx = gx, by = gy, lock = 0;
    // The first-frame look, turned the way the target has turned so far.
    const look = angle === 0 ? ref.t : turnedAt(angle);
    // A far jump must match clearly better than staying near the predicted spot: a look-alike nearby
    // (another lens, another bolt) cannot take over when the real target dims for a frame.
    const reach = (r + 1) * (r + 1);
    for (let dy = -s; dy <= s; dy++) {
      for (let dx = -s; dx <= s; dx++) {
        const cx = gx + dx, cy = gy + dy;
        if (!inside([cx, cy])) continue;
        const [a, b] = score(img, w, cx, cy, r, look, prev.t);
        const v = 0.5 * (a + b) - 0.5 * (dx * dx + dy * dy) / (reach + dx * dx + dy * dy) * Math.min(1, (dx * dx + dy * dy) / reach);
        grid[(dy + s) * n + dx + s] = v;
        if (v > best) { best = v; bx = cx; by = cy; lock = b; }
      }
    }
    // Sub-pixel: a parabola through the peak and its neighbours, per axis.
    const at2 = (dx, dy) => {
      const gxI = bx - gx + dx + s, gyI = by - gy + dy + s;
      return gxI < 0 || gyI < 0 || gxI >= n || gyI >= n ? -2 : grid[gyI * n + gxI];
    };
    const peak = (m, c, p) => (m > -2 && p > -2 && m - 2 * c + p < 0 ? Math.max(-0.5, Math.min(0.5, (m - p) / (2 * (m - 2 * c + p)))) : 0);
    let nx = bx + peak(at2(-1, 0), best, at2(1, 0)), ny = by + peak(at2(0, -1), best, at2(0, 1));
    // Re-anchor to the first-frame look, turned to follow rotation: frame-to-frame matching alone drifts.
    const A = anchor(img, bx, by, angle);
    if (A && A.score > 0.9) { nx = A.x; ny = A.y; angle = A.angle; }
    vel = [nx - pos[0], ny - pos[1]];
    pos = [nx, ny];
    prev = template(img, w, h, nx, ny, r);
    // Confidence = match with the previous frame: the first-frame look may fade legitimately (turns, light).
    points.push({ frame: i, at: [nx, ny], confidence: Math.max(0, lock) });
    onProgress?.(i - from, to - from);
    return i < to;
  });
  if (!points.length) throw new Error(`the video has no frame ${from}`);
  if (points.length < to - from + 1 && !stopAtEnd) throw new Error(`the video ends at frame ${from + points.length - 1}, before frame ${to}`);
  return { width: w, height: h, points };
}

const round = (v) => Math.round(v * 100) / 100;

/**
 * Tracks a point on a video layer of a scene file and writes the result as a
 * null layer (parented to the video, so it follows the video's own transform)
 * just above it. Re-tracking with the same name replaces that null's path.
 * @returns {Promise<{name, frames, lowConfidence: number[], scene}>}
 */
export async function trackInScene(sceneFile, { comp: compId, layer: layerId, at, from, to, name, patch, search, write = true, onProgress } = {}) {
  const path = resolve(sceneFile);
  const raw = JSON.parse(await readFile(path, 'utf8'));
  const v = validateScene(raw);
  if (!v.ok) throw new Error(`the scene has errors:\n  ${v.errors.join('\n  ')}`);
  compId ??= raw.main;
  const comp = v.scene.compositions[compId];
  if (!comp) throw new Error(`no composition "${compId}"`);
  const L = comp.layers.find((l) => l.id === layerId);
  if (!L) throw new Error(`no layer "${layerId}" in composition "${compId}"`);
  if (L.type !== 'video') throw new Error(`layer "${layerId}" is a ${L.type}; tracking needs a video layer`);
  const asset = v.scene.assets[L.asset];
  const file = resolve(path, '..', asset.src);
  // Layer time = video frame at the comp's frame rate (as the renderer samples it).
  const stopAtEnd = to === undefined;
  from ??= Math.max(0, L.in - L.startOffset);
  to ??= L.out - L.startOffset - 1;
  const { points } = await trackPoint(file, { fps: comp.fps, from, to, at, patch, search, onProgress, stopAtEnd });
  const rawComp = raw.compositions[compId];
  name ??= (() => { for (let i = 1; ; i++) if (!rawComp.layers.some((l) => l.id === `track${i}`)) return `track${i}`; })();
  const nul = {
    id: name, type: 'null', parent: layerId,
    ...(L.startOffset ? { startOffset: L.startOffset } : {}),
    transform: { position: { keyframes: points.map((p) => ({ t: p.frame, v: [round(p.at[0]), round(p.at[1])] })) } },
  };
  const existing = rawComp.layers.findIndex((l) => l.id === name);
  if (existing >= 0) {
    if (rawComp.layers[existing].type !== 'null') throw new Error(`layer "${name}" exists and is not a null`);
    rawComp.layers[existing] = { ...rawComp.layers[existing], ...nul, transform: { ...rawComp.layers[existing].transform, position: nul.transform.position } };
  } else {
    rawComp.layers.splice(rawComp.layers.findIndex((l) => l.id === layerId), 0, nul);
  }
  if (write) await writeFile(path, JSON.stringify(raw, null, 2) + '\n');
  return { name, frames: points.length, lowConfidence: points.filter((p) => p.confidence < 0.6).map((p) => p.frame), scene: raw };
}
