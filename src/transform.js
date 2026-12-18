import { valueAt } from './interpolate.js';
import { pointAlong } from './pathops.js';

// 2D affine matrices as [a, b, c, d, e, f] (same layout as canvas setTransform):
// x' = a*x + c*y + e ; y' = b*x + d*y + f. Shared by Node and the browser.

export const IDENTITY = [1, 0, 0, 1, 0, 0];

export function multiply(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function apply(m, [x, y]) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** Local matrix: translate(position) · rotate(rotation°) · scale(scale%) · translate(-anchor). */
export function layerMatrix({ anchor, position, scale, rotation }) {
  const r = (rotation * Math.PI) / 180;
  const cos = Math.cos(r), sin = Math.sin(r);
  const sx = scale[0] / 100, sy = scale[1] / 100;
  const a = cos * sx, b = sin * sx, c = -sin * sy, d = cos * sy;
  return [a, b, c, d, position[0] - (a * anchor[0] + c * anchor[1]), position[1] - (b * anchor[0] + d * anchor[1])];
}

/**
 * A layer's transform values at layer frame `lt`: { anchor, position, scale, rotation, rotationX, rotationY,
 * perspective }. With a motion path, position is the point on the path and, with `orient`, rotation adds its
 * direction. `anchor` is passed in (it can depend on the content).
 */
export function transformAt(t, lt, anchor) {
  let position, rotation = valueAt(t.rotation ?? 0, lt);
  if (t.motionPath) {
    const { point, angle } = pointAlong(t.motionPath.d, valueAt(t.motionPath.progress, lt));
    position = point;
    if (t.motionPath.orient) rotation += angle;
  } else position = valueAt(t.position, lt);
  return {
    anchor, position, rotation, scale: valueAt(t.scale ?? [100, 100], lt),
    rotationX: valueAt(t.rotationX ?? 0, lt), rotationY: valueAt(t.rotationY ?? 0, lt),
    perspective: t.perspective === undefined ? undefined : valueAt(t.perspective, lt),
  };
}

/**
 * Where a point of the layer's content lands when the layer is tilted by `rotationX` (top edge away from the
 * viewer) and `rotationY` (right edge away), about its anchor, seen in perspective from `perspective` px away.
 * The result is still in layer space (the layer's own 2D matrix is applied after), so a flat layer gives back
 * the same point.
 */
export function tiltPoint([x, y], { anchor, scale, rotationX, rotationY, perspective }) {
  const sx = scale[0] / 100, sy = scale[1] / 100;
  let px = (x - anchor[0]) * sx, py = (y - anchor[1]) * sy, pz = 0;
  const ax = (rotationX * Math.PI) / 180, ay = (rotationY * Math.PI) / 180;
  [py, pz] = [py * Math.cos(ax), -py * Math.sin(ax)];
  [px, pz] = [px * Math.cos(ay) - pz * Math.sin(ay), px * Math.sin(ay) + pz * Math.cos(ay)];
  const k = perspective / Math.max(perspective * 0.02, perspective + pz);
  return [(px * k) / (sx || 1e-9) + anchor[0], (py * k) / (sy || 1e-9) + anchor[1]];
}
