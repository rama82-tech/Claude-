// ffmpeg/ffprobe helpers for video layers and output encoding.
import { execFile } from 'node:child_process';
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const FFMPEG = process.env.STRATA_FFMPEG || 'ffmpeg';
export const FFPROBE = process.env.STRATA_FFPROBE || 'ffprobe';

/** @returns {Promise<{width:number,height:number,duration:number}>} */
export async function probeVideo(file) {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file]);
  const j = JSON.parse(stdout);
  const s = j.streams?.[0];
  if (!s) throw new Error(`no video stream in ${file}`);
  return { width: s.width, height: s.height, duration: Number(j.format?.duration ?? 0) };
}

/** Writes frames 0.png, 1.png, ... sampled at `fps` covering at most `maxSeconds`. */
export async function extractVideoFrames(file, fps, maxSeconds, outDir) {
  await mkdir(outDir, { recursive: true });
  await run(FFMPEG, ['-v', 'error', '-y', '-i', file, '-t', String(maxSeconds), '-vf', `fps=${fps}`,
    '-start_number', '0', join(outDir, '%d.png')], { maxBuffer: 1 << 24 });
  const count = (await readdir(outDir)).filter((f) => f.endsWith('.png')).length;
  return { count };
}
