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

/** mp4 | webm | mov | gif | png (a directory, when output ends in "/" or has no extension). */
export function formatFor(output) {
  if (output.endsWith('/')) return 'png';
  const ext = extname(output).slice(1).toLowerCase();
  if (!ext) return 'png';
  if (!FORMATS[ext]) throw new Error(`unsupported output "${output}": use .mp4, .webm, .mov, .gif, or a directory ending in /`);
  return ext;
}

function frameRange(comp, from = 0, to = comp.duration) {
  if (!(from >= 0 && to <= comp.duration && from < to)) throw new Error(`frame range ${from}..${to} must be within 0..${comp.duration} with from < to`);
  return [from, to];
}

/**
 * @param {object} raw scene JSON
 * @param {{baseDir?: string, output: string, from?: number, to?: number, scale?: number, onProgress?: (done:number,total:number)=>void}} opts
 * @returns {Promise<{output: string, format: string, frames: number}>}
 */
export async function renderScene(raw, { baseDir, output, from, to, scale = 1, onProgress } = {}) {
  const format = formatFor(output);
  const engine = await openEngine(raw, { baseDir });
  try {
    const [a, b] = frameRange(engine.comp, from, to);
    const total = b - a;
    if (format === 'png') {
      await mkdir(output, { recursive: true });
      for (let f = a; f < b; f++) {
        await writeFile(join(output, `${String(f).padStart(5, '0')}.png`), await engine.renderPng(f, { scale }));
        onProgress?.(f - a + 1, total);
      }
      return { output, format, frames: total };
    }
    await mkdir(dirname(output), { recursive: true });
    const ff = spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(engine.comp.fps), '-c:v', 'png', '-i', '-',
      ...FORMATS[format], output], { stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    ff.stderr.on('data', (d) => { stderr += d; });
    const done = new Promise((res, rej) => {
      ff.on('error', (e) => rej(new Error(`could not run ffmpeg: ${e.message}`)));
      ff.on('close', (code) => (code === 0 ? res() : rej(new Error(`ffmpeg exited with ${code}: ${stderr.trim()}`))));
    });
    done.catch(() => {});
    for (let f = a; f < b; f++) {
      const png = await engine.renderPng(f, { scale });
      if (!ff.stdin.write(png)) await new Promise((r) => ff.stdin.once('drain', r));
      onProgress?.(f - a + 1, total);
    }
    ff.stdin.end();
    await done;
    return { output, format, frames: total };
  } finally {
    await engine.close();
  }
}
