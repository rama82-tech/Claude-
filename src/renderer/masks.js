// Masks (layer-space paths that cut the layer) and track mattes.
import { valueAt } from '../interpolate.js';
import { multiply } from '../transform.js';
import { geomD, contentSize } from './layers.js';
import { newCanvas } from './canvas.js';

// Keeps c's pixels only where `alpha` is opaque. Resets context state first:
// earlier steps may have left a transform, alpha or blend mode on c.
function cutWith(c, alpha) {
  const x = c.getContext('2d');
  x.save();
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalAlpha = 1;
  x.filter = 'none';
  x.globalCompositeOperation = 'destination-in';
  x.drawImage(alpha, 0, 0);
  x.restore();
}

function maskShape(mask, L, lt, m, w, h, env) {
  const c = newCanvas(w, h);
  const x = c.getContext('2d');
  let d, mm = m;
  if (typeof mask.path === 'string' || mask.path.keyframes) d = valueAt(mask.path, lt);
  else {
    const p = mask.path;
    const center = p.position !== undefined ? valueAt(p.position, lt) : contentSize(L, env).map((v) => v / 2);
    d = geomD(p.kind, valueAt(p.size, lt), valueAt(p.radius ?? 0, lt));
    mm = multiply(m, [1, 0, 0, 1, center[0], center[1]]);
  }
  const feather = valueAt(mask.feather ?? 0, lt) * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  if (feather > 0) x.filter = `blur(${feather / 2}px)`;
  x.setTransform(...mm);
  x.fillStyle = '#ffffff';
  x.fill(new Path2D(d));
  if (!mask.inverted) return c;
  const inv = newCanvas(w, h);
  const ix = inv.getContext('2d');
  ix.fillStyle = '#ffffff';
  ix.fillRect(0, 0, w, h);
  ix.globalCompositeOperation = 'destination-out';
  ix.drawImage(c, 0, 0);
  return inv;
}

/** Cuts canvas `c` (in place) by the layer's masks. m = layer-space -> canvas matrix. */
export function applyMasks(c, L, lt, m, env) {
  const acc = newCanvas(c.width, c.height);
  const ax = acc.getContext('2d');
  if ((L.masks[0].mode ?? 'add') === 'subtract') {
    ax.fillStyle = '#ffffff';
    ax.fillRect(0, 0, c.width, c.height);
  }
  const OPS = { add: 'source-over', subtract: 'destination-out', intersect: 'destination-in' };
  for (const mask of L.masks) {
    ax.globalCompositeOperation = OPS[mask.mode ?? 'add'];
    ax.globalAlpha = Math.max(0, Math.min(100, valueAt(mask.opacity ?? 100, lt))) / 100;
    ax.drawImage(maskShape(mask, L, lt, m, c.width, c.height, env), 0, 0);
  }
  cutWith(c, acc);
}

/** Applies a track matte to `c` in place. matte = {canvas, opacity} or null when the matte layer is inactive. */
export function applyMatte(c, matte, mode) {
  const w = c.width, h = c.height;
  let a = newCanvas(w, h);
  const ax = a.getContext('2d');
  if (matte) {
    if (mode.startsWith('luma')) ax.filter = 'url(#strata-luma)';
    ax.globalAlpha = matte.opacity;
    ax.drawImage(matte.canvas, 0, 0);
  }
  if (mode.endsWith('Inverted')) {
    const inv = newCanvas(w, h);
    const ix = inv.getContext('2d');
    ix.fillStyle = '#ffffff';
    ix.fillRect(0, 0, w, h);
    ix.globalCompositeOperation = 'destination-out';
    ix.drawImage(a, 0, 0);
    a = inv;
  }
  cutWith(c, a);
}
