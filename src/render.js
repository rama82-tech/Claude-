// Full renders: frames from the engine piped into ffmpeg (or written as PNGs).
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { openEngine } from './engine.js';
import { FFMPEG } from './video.js';

export const FORMATS = {
  mp4: ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', '-movflags', '+faststart', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2'],
  webm: ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '30', '-auto-alt-ref', '0'],
  mov: ['-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le'],
  gif: ['-filter_complex', 'split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse', '-loop', '0'],
};

/** mp4 | webm | mov | gif | png or exr (a directory, when output ends in "/" or has no extension). */
export function formatFor(output, frames = 'png') {
  if (!['png', 'exr'].includes(frames)) throw new Error(`frames: png or exr, not "${frames}"`);
  if (output.endsWith('/')) return frames;
  const ext = extname(output).slice(1).toLowerCase();
  if (!ext) return frames;
  if (!FORMATS[ext]) throw new Error(`unsupported output "${output}": use .mp4, .webm, .mov, .gif, or a directory ending in /`);
  return ext;
}

// ---- deep (16-bit) output

/** Half-float bits -> float, for all 65536 patterns. */
const HALF = (() => {
  const t = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff;
    t[h] = e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
  }
  return t;
})();

/**
 * Half-float RGBA -> 8-bit RGBA with triangular dither (±1 step, the same pattern for the same frame): smooth
 * gradients stay smooth instead of breaking into bands.
 */
export function ditherTo8(raw, frame) {
  const n = raw.length >> 1, src = new Uint16Array(raw.buffer, raw.byteOffset, n), out = Buffer.allocUnsafe(n);
  let x = (Math.imul(frame + 1, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  for (let i = 0; i < n; i++) {
    // xorshift32, two draws -> triangular noise in (-1, 1)
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    const a = x / 4294967296;
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    const v = HALF[src[i]] * 255 + a - x / 4294967296;
    out[i] = v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
  }
  return out;
}

/**
 * Half-float RGBA -> 8-bit YUV 4:2:0 (BT.601, limited range, as ffmpeg makes from RGB by default), with the
 * chroma averaged in float and every plane dithered as it is rounded. Dithering RGB first is not enough: the
 * 2x2 chroma average and the rounding after it would bring the bands back. Width and height are padded to even.
 */
export function ditherToYuv420(raw, W, H, frame) {
  const src = new Uint16Array(raw.buffer, raw.byteOffset, raw.length >> 1);
  const w2 = W + (W & 1), h2 = H + (H & 1), cw = w2 >> 1, ch = h2 >> 1;
  const out = Buffer.allocUnsafe(w2 * h2 + 2 * cw * ch), U = w2 * h2, V = U + cw * ch;
  const cb = new Float32Array(cw * ch), cr = new Float32Array(cw * ch);
  let x = (Math.imul(frame + 1, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  const tpdf = () => {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    const a = x / 4294967296;
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    return a - x / 4294967296;
  };
  const q = (v) => { v = Math.round(v + tpdf()); return v < 0 ? 0 : v > 255 ? 255 : v; };
  for (let py = 0; py < h2; py++) {
    const sy = Math.min(py, H - 1);
    for (let px = 0; px < w2; px++) {
      const i = (sy * W + Math.min(px, W - 1)) * 4;
      const r = Math.min(1, Math.max(0, HALF[src[i]])), g = Math.min(1, Math.max(0, HALF[src[i + 1]])), b = Math.min(1, Math.max(0, HALF[src[i + 2]]));
      out[py * w2 + px] = q(16 + 65.481 * r + 128.553 * g + 24.966 * b);
      const c = (py >> 1) * cw + (px >> 1);
      cb[c] += 0.25 * (128 - 37.797 * r - 74.203 * g + 112.0 * b);
      cr[c] += 0.25 * (128 + 112.0 * r - 93.786 * g - 18.214 * b);
    }
  }
  for (let c = 0; c < cw * ch; c++) { out[U + c] = q(cb[c]); out[V + c] = q(cr[c]); }
  return out;
}

/** Deep frames: rgbaf16le into ffmpeg (mov, png, exr), dithered 8-bit YUV (mp4) or dithered 8-bit RGBA (webm, gif). */
const DEEP = {
  mp4: { pix: 'yuv420p', yuv: true, args: ['-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-tune', 'grain', '-movflags', '+faststart'] },
  mov: { pix: 'rgbaf16le', args: FORMATS.mov },
  png: { pix: 'rgbaf16le', args: ['-pix_fmt', 'rgba64be'] },
  exr: { pix: 'rgbaf16le', args: ['-pix_fmt', 'gbrapf32le', '-format', '1', '-compression', '3'] },
};

function frameRange(comp, from = 0, to = comp.duration) {
  if (!(from >= 0 && to <= comp.duration && from < to)) throw new Error(`frame range ${from}..${to} must be within 0..${comp.duration} with from < to`);
  return [from, to];
}

/**
 * @param {object} raw scene JSON
 * @param {{baseDir?: string, output: string, from?: number, to?: number, scale?: number, onProgress?: (done:number,total:number)=>void}} opts
 * @returns {Promise<{output: string, format: string, frames: number}>}
 */
export async function renderScene(raw, { baseDir, output, from, to, scale = 1, frames = 'png', onProgress } = {}) {
  const format = formatFor(output, frames);
  const engine = await openEngine(raw, { baseDir });
  try {
    const [a, b] = frameRange(engine.comp, from, to);
    const total = b - a;
    const deep = engine.scene.bitDepth === 16;
    if (format === 'exr' && !deep) throw new Error('EXR frames need "bitDepth": 16 in the scene (8-bit frames gain nothing from a float format)');
    if (format === 'png' && !deep) {
      await mkdir(output, { recursive: true });
      for (let f = a; f < b; f++) {
        await writeFile(join(output, `${String(f).padStart(5, '0')}.png`), await engine.renderPng(f, { scale }));
        onProgress?.(f - a + 1, total);
      }
      return { output, format, frames: total, bitDepth: 8 };
    }
    const W = Math.max(1, Math.round(engine.comp.width * scale)), H = Math.max(1, Math.round(engine.comp.height * scale));
    const sequence = format === 'png' || format === 'exr';
    if (sequence) await mkdir(output, { recursive: true });
    else await mkdir(dirname(output), { recursive: true });
    const target = sequence ? join(output, `%05d.${format}`) : output;
    let input, args, frameBytes;
    if (!deep) {
      input = ['-f', 'image2pipe', '-framerate', String(engine.comp.fps), '-c:v', 'png', '-i', '-'];
      args = FORMATS[format];
    } else {
      const d = DEEP[format];
      const size = d?.yuv ? `${W + (W & 1)}x${H + (H & 1)}` : `${W}x${H}`;
      input = ['-f', 'rawvideo', '-pix_fmt', d ? d.pix : 'rgba', '-s', size, '-framerate', String(engine.comp.fps), '-i', '-'];
      args = d ? d.args : FORMATS[format];
      frameBytes = (f) => engine.renderRaw(f, { scale }).then((r) => (d?.yuv ? ditherToYuv420(r, W, H, f) : d ? r : ditherTo8(r, f)));
    }
    const ff = spawn(FFMPEG, ['-v', 'error', '-y', ...input, ...args, ...(sequence ? ['-start_number', String(a)] : []), target], { stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    ff.stderr.on('data', (d) => { stderr += d; });
    const done = new Promise((res, rej) => {
      ff.on('error', (e) => rej(new Error(`could not run ffmpeg: ${e.message}`)));
      ff.on('close', (code) => (code === 0 ? res() : rej(new Error(`ffmpeg exited with ${code}: ${stderr.trim()}`))));
    });
    done.catch(() => {});
    for (let f = a; f < b; f++) {
      const bytes = deep ? await frameBytes(f) : await engine.renderPng(f, { scale });
      if (!ff.stdin.write(bytes)) await new Promise((r) => ff.stdin.once('drain', r));
      onProgress?.(f - a + 1, total);
    }
    ff.stdin.end();
    await done;
    return { output, format, frames: total, bitDepth: deep ? 16 : 8 };
  } finally {
    await engine.close();
  }
}
