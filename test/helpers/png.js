import { PNG } from 'pngjs';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const decode = (buf) => PNG.sync.read(buf);
export function pixel(png, x, y) {
  const i = (png.width * y + x) * 4;
  return [...png.data.subarray(i, i + 4)];
}
export function near(actual, expected, tol = 6) {
  return actual.every((v, i) => Math.abs(v - expected[i]) <= tol);
}
export function tmp() {
  return mkdtempSync(join(tmpdir(), 'strata-test-'));
}
/** Writes a solid-colour PNG and returns its path. */
export function writePng(dir, name, w, h, rgba) {
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) png.data.set(rgba, i * 4);
  const p = join(dir, name);
  writeFileSync(p, PNG.sync.write(png));
  return p;
}
export const scene = (layers, extra = {}) => ({
  version: 1, main: 'main', assets: extra.assets ?? {},
  compositions: { main: { width: 64, height: 64, fps: 30, duration: 30, background: '#000000', layers }, ...(extra.compositions ?? {}) },
});
