// Content-aware fill: remove an object from a video using its matte (from `strata matte`, or any greyscale
// video where white = what to remove).
//
// The camera's movement is measured from the background (the part outside the matte) between neighbouring
// frames, to a fraction of a pixel. A pixel under the object on one frame is then usually visible on another
// frame, where the object has moved on or the camera shows what was behind it: each hole pixel is taken from
// the nearest frame in time that shows it, after lining that frame up with the one being filled (the line-up
// is re-measured on a ring around the hole, which also absorbs a little parallax). Anything no frame ever
// shows is filled in from its surroundings (a push-pull blur pyramid). The edge of the fill is feathered.
// Out comes a clean plate: the whole clip, with the object gone.
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { FFMPEG, probeVideo } from './video.js';
import { streamFrames } from './track.js';
import { validateScene } from './validate.js';

const MAX_SIDE = 1280; // bigger videos are filled at this size and scaled back up
const MAX_FRAMES = 900;

// ---- small image helpers (planar Float32 / Uint8, w x h)

function dilate(m, w, h, r) {
  if (r < 1) return m;
  const tmp = new Uint8Array(m.length), out = new Uint8Array(m.length);
  for (let y = 0; y < h; y++) {
    let last = -1e9;
    for (let x = 0; x < w; x++) { if (m[y * w + x]) last = x; tmp[y * w + x] = x - last <= r ? 1 : 0; }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) { if (m[y * w + x]) last = x; if (last - x <= r) tmp[y * w + x] = 1; }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; out[y * w + x] = y - last <= r ? 1 : 0; }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= r) out[y * w + x] = 1; }
  }
  return out;
}

function boxBlur(m, w, h, r) {
  if (r < 1) return m;
  const tmp = new Float32Array(m.length), out = new Float32Array(m.length), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += m[y * w + Math.max(0, Math.min(w - 1, k))];
    for (let x = 0; x < w; x++) { tmp[y * w + x] = s / n; s += m[y * w + Math.min(w - 1, x + r + 1)] - m[y * w + Math.max(0, x - r)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.max(0, Math.min(h - 1, k)) * w + x];
    for (let y = 0; y < h; y++) { out[y * w + x] = s / n; s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; }
  }
  return out;
}

/** Luminance of an RGB frame, shrunk by an integer factor. */
function luma(rgb, w, h, f = 1) {
  const sw = Math.floor(w / f), sh = Math.floor(h / f), out = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    let s = 0;
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
      const i = ((y * f + dy) * w + x * f + dx) * 3;
      s += 0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2];
    }
    out[y * sw + x] = s / (f * f);
  }
  return { img: out, w: sw, h: sh };
}

function shrinkMask(m, w, h, f) {
  const sw = Math.floor(w / f), sh = Math.floor(h / f), out = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    let any = 0;
    for (let dy = 0; dy < f && !any; dy++) for (let dx = 0; dx < f; dx++) if (m[(y * f + dy) * w + x * f + dx]) { any = 1; break; }
    out[y * sw + x] = any;
  }
  return out;
}

const bil = (img, w, h, x, y) => {
  const x0 = Math.max(0, Math.min(w - 2, Math.floor(x))), y0 = Math.max(0, Math.min(h - 2, Math.floor(y)));
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0)), i = y0 * w + x0;
  return (img[i] * (1 - fx) + img[i + 1] * fx) * (1 - fy) + (img[i + w] * (1 - fx) + img[i + w + 1] * fx) * fy;
};

/**
 * Mean absolute difference between image A at p and image B at p + d, over the pixels listed in `at`
 * (indices into A) that are not in either hole. Returns Infinity if too few pixels count.
 */
function cost(A, B, w, h, holeA, holeB, at, dx, dy, subpixel) {
  let s = 0, n = 0;
  for (const i of at) {
    if (holeA[i]) continue;
    const x = (i % w) + dx, y = ((i / w) | 0) + dy;
    if (x < 0 || y < 0 || x > w - 1 || y > h - 1) continue;
    const xi = Math.round(x), yi = Math.round(y);
    if (holeB[yi * w + xi]) continue;
    s += Math.abs(A[i] - (subpixel ? bil(B, w, h, x, y) : B[yi * w + xi]));
    n++;
  }
  return n < Math.max(30, at.length * 0.2) ? Infinity : s / n;
}

/** Best integer shift of B against A within ±r around (cx, cy), refined to sub-pixel by parabolas. */
function bestShift(A, B, w, h, holeA, holeB, at, cx, cy, r) {
  let best = Infinity, bx = cx, by = cy;
  const grid = new Map();
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const c = cost(A, B, w, h, holeA, holeB, at, cx + dx, cy + dy, false);
    grid.set(`${dx},${dy}`, c);
    if (c < best) { best = c; bx = cx + dx; by = cy + dy; }
  }
  if (!Number.isFinite(best)) return null;
  const g = (dx, dy) => grid.get(`${bx - cx + dx},${by - cy + dy}`) ?? cost(A, B, w, h, holeA, holeB, at, bx + dx, by + dy, false);
  const peak = (m, c, p) => (Number.isFinite(m) && Number.isFinite(p) && m - 2 * c + p > 0 ? Math.max(-0.5, Math.min(0.5, (m - p) / (2 * (m - 2 * c + p)))) : 0);
  return { x: bx + peak(g(-1, 0), best, g(1, 0)), y: by + peak(g(0, -1), best, g(0, 1)), cost: best };
}

/** Refines a shift to 1/16 px by searching with bilinear sampling in shrinking steps. */
function refine(A, B, w, h, holeA, holeB, at, start) {
  let x = start.x, y = start.y, best = cost(A, B, w, h, holeA, holeB, at, x, y, true);
  if (!Number.isFinite(best)) return start;
  for (let step = 0.5; step >= 1 / 16; step /= 2) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        const c = cost(A, B, w, h, holeA, holeB, at, x + dx, y + dy, true);
        if (c < best - 1e-6) { best = c; x += dx; y += dy; moved = true; }
      }
    }
  }
  return { x, y, cost: best };
}

/** Indices of every `step`-th pixel of an image (or of a region given as a mask). */
function samples(w, h, step, region) {
  const out = [];
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) if (!region || region[y * w + x]) out.push(y * w + x);
  return out;
}

/** Fills the pixels where `hole` is set from their surroundings: push-pull over an image pyramid (RGB float). */
function pushPull(rgb, hole, w, h) {
  const levels = [{ c: rgb, a: Float32Array.from(hole, (v) => (v ? 0 : 1)), w, h }];
  while (levels[levels.length - 1].w > 2 && levels[levels.length - 1].h > 2) {
    const L = levels[levels.length - 1], nw = Math.ceil(L.w / 2), nh = Math.ceil(L.h / 2);
    const c = new Float32Array(nw * nh * 3), a = new Float32Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let s0 = 0, s1 = 0, s2 = 0, sa = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const X = Math.min(L.w - 1, 2 * x + dx), Y = Math.min(L.h - 1, 2 * y + dy), i = Y * L.w + X, wa = L.a[i];
        s0 += L.c[i * 3] * wa; s1 += L.c[i * 3 + 1] * wa; s2 += L.c[i * 3 + 2] * wa; sa += wa;
      }
      const o = y * nw + x;
      if (sa > 0) { c[o * 3] = s0 / sa; c[o * 3 + 1] = s1 / sa; c[o * 3 + 2] = s2 / sa; }
      a[o] = Math.min(1, sa);
    }
    levels.push({ c, a, w: nw, h: nh });
  }
  for (let k = levels.length - 2; k >= 0; k--) {
    const L = levels[k], U = levels[k + 1];
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const i = y * L.w + x, a = L.a[i];
      if (a >= 1) continue;
      const ux = (x - 0.5) / 2, uy = (y - 0.5) / 2;
      for (let ch = 0; ch < 3; ch++) {
        const up = bil(channel(U, ch), U.w, U.h, Math.max(0, ux), Math.max(0, uy));
        L.c[i * 3 + ch] = a * L.c[i * 3 + ch] + (1 - a) * up;
      }
      L.a[i] = 1;
    }
  }
  return levels[0].c;
}
const chanCache = new WeakMap();
function channel(L, ch) {
  let cs = chanCache.get(L);
  if (!cs) { cs = []; chanCache.set(L, cs); }
  if (!cs[ch]) { const n = L.w * L.h, o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = L.c[i * 3 + ch]; cs[ch] = o; }
  return cs[ch];
}

function encoder(out, w, h, outW, outH, fps) {
  const ff = spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-r', String(fps), '-i', 'pipe:0',
    '-vf', `scale=${outW}:${outH}:flags=bicubic,format=yuv420p`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-r', String(fps), out]);
  let err = '';
  ff.stderr.on('data', (d) => { err += d; });
  const done = new Promise((res, rej) => {
    ff.on('error', rej);
    ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg could not write the clean plate: ${err.trim() || c}`))));
  });
  return {
    write: (bytes) => new Promise((res) => (ff.stdin.write(Buffer.from(bytes)) ? res() : ff.stdin.once('drain', res))),
    end: () => { ff.stdin.end(); return done; },
  };
}

/**
 * Removes what a matte covers from a video.
 * @param {string} file the video
 * @param {string} matteFile greyscale matte video; its frame k goes with video frame matteFrom + k
 * @param {{ fps: number, frames?: number, matteFrom?: number, grow?: number, feather?: number, out: string, onProgress?: Function }} o
 *   grow: pixels added around the matte (takes in edges, motion blur, a contact shadow); feather: soft edge of the fill.
 * @returns {Promise<{ frames: number, filled: number, invented: number, motion: [number, number][] }>}
 *   filled = hole pixels taken from other frames, invented = hole pixels made up from surroundings.
 */
export async function fillVideo(file, matteFile, { fps, frames, matteFrom = 0, grow = 4, feather = 3, out, onProgress }) {
  const { width: W, height: H, duration } = await probeVideo(file);
  frames ??= Math.round(duration * fps);
  if (frames > MAX_FRAMES) throw new Error(`fill works on at most ${MAX_FRAMES} frames at a time (this is ${frames}); split the clip`);
  const k = Math.min(1, MAX_SIDE / Math.max(W, H));
  const w = Math.max(2, Math.round(W * k / 2) * 2), h = Math.max(2, Math.round(H * k / 2) * 2), n = w * h;
  const g = (v) => Math.max(0, Math.round(v * k));

  const rgb = [];
  await streamFrames(file, fps, w, h, frames, (i, px) => {
    const o = new Uint8Array(n * 3);
    for (let j = 0; j < n; j++) { o[j * 3] = px[j * 4]; o[j * 3 + 1] = px[j * 4 + 1]; o[j * 3 + 2] = px[j * 4 + 2]; }
    rgb.push(o);
    return true;
  }, 'rgba');
  const F = rgb.length;
  if (!F) throw new Error(`no frames in ${file}`);
  const holes = Array.from({ length: F }, () => new Uint8Array(n));
  await streamFrames(matteFile, fps, w, h, Math.max(0, F - matteFrom), (i, m) => {
    const f = matteFrom + i;
    if (f < 0 || f >= F) return f < F;
    const hm = new Uint8Array(n);
    for (let j = 0; j < n; j++) hm[j] = m[j] > 40 ? 1 : 0;
    holes[f] = dilate(hm, w, h, g(grow));
    return true;
  });

  // Camera movement between neighbours, from the background, coarse (1/4 size) then fine.
  const S = 4;
  const small = rgb.map((f) => luma(f, w, h, S));
  const smallHole = holes.map((m) => dilate(shrinkMask(m, w, h, S), small[0].w, small[0].h, 1));
  const full = rgb.map((f) => luma(f, w, h, 1).img);
  const sw = small[0].w, sh = small[0].h, smallAt = samples(sw, sh, 2), fullAt = samples(w, h, 4);
  const motion = [[0, 0]]; // pixel p of frame f shows what frame 0 shows at p + motion[f]
  let vel = [0, 0];
  for (let f = 1; f < F; f++) {
    const c = bestShift(small[f].img, small[f - 1].img, sw, sh, smallHole[f], smallHole[f - 1], smallAt, Math.round(vel[0] / S), Math.round(vel[1] / S), 12);
    let d = c ? [c.x * S, c.y * S] : vel;
    let r = bestShift(full[f], full[f - 1], w, h, holes[f], holes[f - 1], fullAt, Math.round(d[0]), Math.round(d[1]), 3);
    if (r) { r = refine(full[f], full[f - 1], w, h, holes[f], holes[f - 1], fullAt, r); d = [r.x, r.y]; }
    vel = d;
    // pixel p on frame f shows what frame f-1 shows at p + d
    motion.push([motion[f - 1][0] + d[0], motion[f - 1][1] + d[1]]);
    onProgress?.('align', f, F - 1);
  }

  const enc = encoder(out, w, h, W, H, fps);
  let filled = 0, invented = 0, ok = false;
  try {
    for (let f = 0; f < F; f++) {
      const hole = holes[f];
      let count = 0;
      for (let j = 0; j < n; j++) count += hole[j];
      if (!count) { await enc.write(rgb[f]); onProgress?.('fill', f + 1, F); continue; }
      // A ring of background around the hole, to line other frames up with this one precisely.
      const near = dilate(hole, w, h, g(24) + 4);
      const ring = samples(w, h, 2, near.map((v, j) => (v && !hole[j] ? 1 : 0)));
      // The fill covers the hole and a band `feather` px wide around it, where it fades into the original.
      const region = dilate(hole, w, h, g(feather));
      let left = 0;
      for (let j = 0; j < n; j++) left += region[j];
      const got = new Float32Array(n * 3), have = new Uint8Array(n);
      const order = [];
      for (let d = 1; d < F; d++) { if (f - d >= 0) order.push(f - d); if (f + d < F) order.push(f + d); }
      for (const s of order) {
        if (!left) break;
        // pixel p of f shows what s shows at about p + motion[f] - motion[s]; refined on the ring
        const guess = [motion[f][0] - motion[s][0], motion[f][1] - motion[s][1]];
        let r = bestShift(full[f], full[s], w, h, hole, holes[s], ring, Math.round(guess[0]), Math.round(guess[1]), 2);
        if (r) r = refine(full[f], full[s], w, h, hole, holes[s], ring, r);
        const dx = r ? r.x : guess[0], dy = r ? r.y : guess[1];
        const src = rgb[s];
        for (let j = 0; j < n; j++) {
          if (!region[j] || have[j]) continue;
          const x = (j % w) + dx, y = ((j / w) | 0) + dy;
          if (x < 0 || y < 0 || x > w - 1 || y > h - 1) continue;
          if (holes[s][Math.round(y) * w + Math.round(x)]) continue;
          const x0 = Math.min(w - 2, Math.floor(x)), y0 = Math.min(h - 2, Math.floor(y)), fx = x - x0, fy = y - y0, i = y0 * w + x0;
          for (let ch = 0; ch < 3; ch++) {
            got[j * 3 + ch] = (src[i * 3 + ch] * (1 - fx) + src[(i + 1) * 3 + ch] * fx) * (1 - fy) + (src[(i + w) * 3 + ch] * (1 - fx) + src[(i + w + 1) * 3 + ch] * fx) * fy;
          }
          have[j] = 1; left--; if (hole[j]) filled++;
        }
      }
      // What no frame shows: from the surroundings.
      const base = new Float32Array(n * 3);
      for (let j = 0; j < n; j++) for (let ch = 0; ch < 3; ch++) base[j * 3 + ch] = have[j] ? got[j * 3 + ch] : rgb[f][j * 3 + ch];
      const unknown = new Uint8Array(n);
      let made = 0;
      for (let j = 0; j < n; j++) if (hole[j] && !have[j]) { unknown[j] = 1; made++; }
      if (made) {
        invented += made;
        const pp = pushPull(base, unknown, w, h);
        for (let j = 0; j < n; j++) if (unknown[j]) for (let ch = 0; ch < 3; ch++) base[j * 3 + ch] = pp[j * 3 + ch];
      }
      // Feathered edge: full fill inside the hole, fading out over the band.
      const alpha = boxBlur(Float32Array.from(hole), w, h, g(feather));
      const o = new Uint8Array(n * 3);
      for (let j = 0; j < n; j++) {
        const a = hole[j] ? 1 : have[j] ? Math.min(1, 2 * alpha[j]) : 0;
        for (let ch = 0; ch < 3; ch++) o[j * 3 + ch] = Math.round(a * base[j * 3 + ch] + (1 - a) * rgb[f][j * 3 + ch]);
      }
      await enc.write(o);
      onProgress?.('fill', f + 1, F);
    }
    ok = true;
  } finally {
    const done = enc.end();
    if (ok) await done; else done.catch(() => {});
  }
  return { frames: F, filled, invented, motion };
}

/**
 * Removes an object from a video layer of a scene file, using a matte layer (from `strata matte`): writes
 * `<layer>-<name>.mp4` (default name "clean") next to the scene and adds it as a video layer just above the
 * original, with the same timing and transform; the original is hidden. A cutout matte on the original is
 * dropped, since the object is now gone from the plate.
 */
export async function fillInScene(sceneFile, { comp: compId, layer: layerId, matte: matteId, name = 'clean', grow, feather, write = true, onProgress } = {}) {
  const path = resolve(sceneFile);
  const raw = JSON.parse(await readFile(path, 'utf8'));
  const v = validateScene(raw);
  if (!v.ok) throw new Error(`the scene has errors:\n  ${v.errors.join('\n  ')}`);
  compId ??= raw.main;
  const comp = v.scene.compositions[compId];
  if (!comp) throw new Error(`no composition "${compId}"`);
  const L = comp.layers.find((l) => l.id === layerId);
  if (!L) throw new Error(`no layer "${layerId}" in composition "${compId}"`);
  if (L.type !== 'video') throw new Error(`layer "${layerId}" is a ${L.type}; content-aware fill needs a video layer`);
  matteId ??= comp.layers.find((l) => l.type === 'video' && l.id !== layerId && raw.assets?.[l.asset]?.src?.endsWith(`${layerId}-${l.id}.mp4`))?.id;
  if (!matteId) throw new Error(`no matte for "${layerId}": make one with strata matte, or name a greyscale video layer with --matte`);
  const M = comp.layers.find((l) => l.id === matteId);
  if (!M) throw new Error(`no matte layer "${matteId}" in composition "${compId}"`);
  if (M.type !== 'video') throw new Error(`matte layer "${matteId}" is a ${M.type}; it must be a greyscale video layer`);
  const id = `${layerId}-${name}`;
  if (!/^[\w.-]+$/.test(name)) throw new Error(`name "${name}" may only use letters, digits, "_", "-" and "."`);
  const rawComp = raw.compositions[compId];
  const existing = rawComp.layers.findIndex((l) => l.id === id);
  if (existing >= 0 && rawComp.layers[existing].asset !== id) throw new Error(`layer "${id}" exists and is not a clean plate; pick another --name`);
  const src = resolve(path, '..', v.scene.assets[L.asset].src);
  const matteSrc = resolve(path, '..', v.scene.assets[M.asset].src);
  const outFile = resolve(dirname(path), `${id}.mp4`);
  const r = await fillVideo(src, matteSrc, { fps: comp.fps, matteFrom: (M.startOffset || 0) - (L.startOffset || 0), grow, feather, out: outFile, onProgress });

  raw.assets[id] = { type: 'video', src: relative(dirname(path), outFile) };
  const rawL = rawComp.layers.find((l) => l.id === layerId);
  const { id: _i, asset: _a, matte: _m, visible: _v, ...rest } = rawL;
  const layer = { id, type: 'video', asset: id, ...structuredClone(rest) };
  if (existing >= 0) rawComp.layers[existing] = layer;
  else rawComp.layers.splice(rawComp.layers.findIndex((l) => l.id === layerId), 0, layer);
  rawL.visible = false;
  const check = validateScene(raw, { baseDir: dirname(path) });
  if (!check.ok) throw new Error(`the fill made the scene invalid:\n  ${check.errors.join('\n  ')}`);
  if (write) await writeFile(path, JSON.stringify(raw, null, 2) + '\n');
  return { name: id, file: outFile, frames: r.frames, filled: r.filled, invented: r.invented, scene: raw };
}
