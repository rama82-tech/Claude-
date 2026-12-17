// Writes poster.psd: a layered synthwave poster, the kind of file a designer hands over.
// (Strata only reads PSDs; this script exists so the example has one without a binary in the repo.)
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writePsdBuffer, initializeCanvas } from 'ag-psd';

const W = 1280, H = 720, HORIZON = 470;
const blank = (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
// ag-psd draws a preview for text layers; Node has no canvas and the preview is not needed.
initializeCanvas((w, h) => ({ width: w, height: h, getContext: () => ({ getImageData: (x, y, a, b) => blank(a, b), putImageData() {}, drawImage() {}, createImageData: blank }) }));

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** A pixel layer covering [left, top, w, h]; `paint(x, y)` gives [r, g, b] or null, sampled 4x4 per pixel for smooth edges. */
function pixels(name, left, top, w, h, paint, extra = {}) {
  const img = blank(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      const c = paint(left + x + (sx + 0.5) / 4, top + y + (sy + 0.5) / 4);
      if (c) { r += c[0]; g += c[1]; b += c[2]; n++; }
    }
    if (n) img.data.set([r / n, g / n, b / n, (n / 16) * 255], (y * w + x) * 4);
  }
  return { name, left, top, right: left + w, bottom: top + h, imageData: img, ...extra };
}
const inPoly = (pts, x, y) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const ridge = (seed, base, amp) => {
  const pts = [[0, H]];
  for (let x = 0; x <= W; x += 40) pts.push([x, base - amp * (0.55 + 0.45 * Math.sin(x * 0.011 + seed) * Math.cos(x * 0.004 + seed * 2))]);
  pts.push([W, H]);
  return pts;
};
const far = ridge(1.3, HORIZON, 150), near = ridge(4.1, HORIZON + 10, 95);

const sky = pixels('Sky', 0, 0, W, H, (x, y) => (y < HORIZON
  ? mix(hex('#12082e'), hex('#e0457b'), Math.pow(y / HORIZON, 1.6))
  : mix(hex('#2a0d3e'), hex('#0b0518'), (y - HORIZON) / (H - HORIZON))));
const sun = pixels('Sun', 640 - 170, 400 - 170, 340, 340, (x, y) => {
  const dy = y - 400;
  if (Math.hypot(x - 640, dy) > 170 || y > HORIZON) return null;
  if (dy > 10 && ((dy - 10) % 34) < 4 + (dy - 10) / 12) return null; // the classic sliced bottom half
  return mix(hex('#ffe066'), hex('#ff3d7f'), (dy + 170) / 340);
});
const grid = pixels('Grid', 0, HORIZON, W, H - HORIZON, (x, y) => {
  // Ground plane in perspective: d is 0 at the horizon and 1 at the bottom edge; lines keep ~2 px on screen.
  const d = (y - HORIZON) / (H - HORIZON);
  if (d < 0.015) return null;
  const z = 1 / d, dzdy = 1 / (d * d * (H - HORIZON));
  const rows = 0.9, rowGap = 1 / (rows * dzdy); // px between across-lines here
  const across = rowGap > 5 && Math.abs((((z * rows) % 1) + 1) % 1 - 0.5) > 0.5 - rows * dzdy * 1.1;
  const cols = 4, u = (x - 640) / (d * 640), colGap = (d * 640) / cols;
  const along = colGap > 4 && Math.abs((((u * cols) % 1) + 1) % 1 - 0.5) > 0.5 - (cols * 1.1) / (d * 640);
  if (!across && !along) return null;
  const fade = Math.min(1, d * 6);
  return mix(hex('#2a0d3e'), mix(hex('#ff4fd8'), hex('#7a3bff'), 1 - d), fade);
});
const farRidge = pixels('Far ridge', 0, 250, W, HORIZON - 250 + 1, (x, y) => (inPoly(far, x, y) ? hex('#3b1f6b') : null));
const nearRidge = pixels('Near ridge', 0, 320, W, HORIZON + 11 - 320, (x, y) => (inPoly(near, x, y) ? hex('#1f0f3d') : null));

const text = (name, str, size, y, color, font) => ({
  name, text: { text: str, style: { font: { name: font }, fontSize: size, fillColor: { r: color[0], g: color[1], b: color[2] }, tracking: 80 }, paragraphStyle: { justification: 'center' }, transform: [1, 0, 0, 1, 640, y] },
});
const psd = {
  width: W, height: H,
  children: [
    sky, sun,
    { name: 'Mountains', children: [farRidge, nearRidge] },
    grid,
    text('Headline', 'NIGHT DRIVE', 118, 168, [255, 244, 252], 'Arial-BoldMT'),
    text('Tagline', 'designed in a layered file · animated in Strata', 26, 214, [255, 190, 230], 'Arial'),
  ],
};
writeFileSync(join(import.meta.dirname, 'poster.psd'), writePsdBuffer(psd, { invalidateTextLayers: true }));
console.log('wrote poster.psd');
