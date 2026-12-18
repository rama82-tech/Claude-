// Path geometry, shared by the renderer (in the browser) and the Lottie exporter (in Node): no DOM or Node APIs.
// A path is a list of Lottie-style shapes [{ c: closed, v: [[x, y]], i: [[dx, dy]], o: [[dx, dy]] }]: vertices
// with their in and out tangents relative to the vertex. The operators here are the shape tools: stars and
// polygons, rounded corners, trimming, a wiggled outline and cutting one shape with another.
import { noise1 } from './expr.js';
import { valueAt, isAnimated, isExpr, easeFn } from './interpolate.js';

const r4 = (n) => Math.round(n * 10000) / 10000;

/** Parses SVG path data into Lottie shapes: [{ c, v, i, o }] with in/out tangents relative to each vertex. */
export function svgToShapes(d) {
  const tokens = String(d).match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/g) ?? [];
  const shapes = [];
  let cur = null, x = 0, y = 0, sx = 0, sy = 0, cmd = '', lastCtrl = null, i = 0;
  const num = () => Number(tokens[i++]);
  const start = (nx, ny) => { if (cur) shapes.push(cur); cur = { c: false, v: [[nx, ny]], i: [[0, 0]], o: [[0, 0]] }; sx = nx; sy = ny; };
  const curve = (c1x, c1y, c2x, c2y, nx, ny) => {
    if (!cur) start(x, y);
    cur.o[cur.o.length - 1] = [c1x - x, c1y - y];
    cur.v.push([nx, ny]); cur.i.push([c2x - nx, c2y - ny]); cur.o.push([0, 0]);
    x = nx; y = ny;
  };
  const line = (nx, ny) => curve(x, y, nx, ny, nx, ny);
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    let ctrl = null;
    if (C === 'M') { start(ox + num(), oy + num()); x = sx; y = sy; cmd = rel ? 'l' : 'L'; }
    else if (C === 'L') line(ox + num(), oy + num());
    else if (C === 'H') line((rel ? x : 0) + num(), y);
    else if (C === 'V') line(x, (rel ? y : 0) + num());
    else if (C === 'C') { const a = [ox + num(), oy + num(), ox + num(), oy + num(), ox + num(), oy + num()]; ctrl = [a[2], a[3]]; curve(...a); }
    else if (C === 'S') {
      const [c1x, c1y] = lastCtrl ? [2 * x - lastCtrl[0], 2 * y - lastCtrl[1]] : [x, y];
      const a = [ox + num(), oy + num(), ox + num(), oy + num()]; ctrl = [a[0], a[1]]; curve(c1x, c1y, ...a);
    } else if (C === 'Q' || C === 'T') {
      const [qx, qy] = C === 'Q' ? [ox + num(), oy + num()] : lastCtrl ? [2 * x - lastCtrl[0], 2 * y - lastCtrl[1]] : [x, y];
      const nx = ox + num(), ny = oy + num();
      ctrl = [qx, qy];
      curve(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny);
      ctrl.quad = true;
    } else if (C === 'A') {
      const [rx, ry, rot, large, sweep] = [num(), num(), num(), num(), num()];
      const nx = ox + num(), ny = oy + num();
      for (const seg of arcToCubics(x, y, rx, ry, rot, large, sweep, nx, ny)) curve(...seg);
    } else if (C === 'Z') {
      if (cur) {
        // A closing point on the start vertex merges into it.
        const last = cur.v.length - 1;
        if (last > 0 && Math.hypot(cur.v[last][0] - sx, cur.v[last][1] - sy) < 1e-6) { cur.i[0] = cur.i[last]; cur.v.pop(); cur.i.pop(); cur.o.pop(); }
        cur.c = true; shapes.push(cur); cur = null;
      }
      x = sx; y = sy;
    } else { i++; continue; }
    lastCtrl = ctrl && (C === 'C' || C === 'S' || ((C === 'Q' || C === 'T') && ctrl)) ? ctrl : null;
  }
  if (cur) shapes.push(cur);
  const r = (p) => p.map(([a, b]) => [r4(a), r4(b)]);
  return shapes.map((s) => ({ c: s.c, v: r(s.v), i: r(s.i), o: r(s.o) }));
}
/** SVG elliptical arc as cubic bezier segments [c1x, c1y, c2x, c2y, x, y]. */
function arcToCubics(x1, y1, rx, ry, rotDeg, large, sweep, x2, y2) {
  if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
  const phi = (rotDeg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy;
  rx = Math.abs(rx); ry = Math.abs(ry);
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const sign = large === sweep ? -1 : 1;
  const sq = Math.max(0, (rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp) / (rx * rx * yp * yp + ry * ry * xp * xp));
  const co = sign * Math.sqrt(sq);
  const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.ceil(Math.abs(dt) / (Math.PI / 2)), h = dt / n, k = (4 / 3) * Math.tan(h / 4);
  const pt = (t) => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const dpt = (t) => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  const out = [];
  for (let j = 0; j < n; j++) {
    const a = t1 + j * h, b = a + h, [ax, ay] = pt(a), [bx, by] = pt(b), [dax, day] = dpt(a), [dbx, dby] = dpt(b);
    out.push([ax + k * dax, ay + k * day, bx - k * dbx, by - k * dby, bx, by]);
  }
  return out;
}

// ---- writing paths ------------------------------------------------------------------------------------------
const n4 = (v) => +v.toFixed(3);
/** Shapes back to SVG path data. */
export function shapesToD(shapes) {
  let d = '';
  for (const s of shapes) {
    const n = s.v.length;
    if (!n) continue;
    d += `M${n4(s.v[0][0])},${n4(s.v[0][1])}`;
    const seg = (a, b) => {
      const [ax, ay] = s.v[a], [bx, by] = s.v[b];
      if (!s.o[a][0] && !s.o[a][1] && !s.i[b][0] && !s.i[b][1]) d += `L${n4(bx)},${n4(by)}`;
      else d += `C${n4(ax + s.o[a][0])},${n4(ay + s.o[a][1])} ${n4(bx + s.i[b][0])},${n4(by + s.i[b][1])} ${n4(bx)},${n4(by)}`;
    };
    for (let j = 0; j < n - 1; j++) seg(j, j + 1);
    if (s.c) { if (n > 1) seg(n - 1, 0); d += 'Z'; }
  }
  return d;
}

// ---- stars and polygons, as lottie-web builds them (so an export draws the same) ------------------------------
/**
 * A star (`points` tips between `outerRadius` and `innerRadius`) or a polygon (`points` corners on `outerRadius`),
 * centred on the origin with the first point straight up. `roundness` and `innerRoundness` (0-100) bow the edges
 * through the points into curves.
 */
export function starShapes({ star, points, outerRadius, innerRadius = 0, roundness = 0, innerRoundness = 0 }) {
  const n = Math.max(star ? 2 : 3, Math.floor(points)) * (star ? 2 : 1);
  const angle = (Math.PI * 2) / n;
  const v = [], i = [], o = [];
  let ang = -Math.PI / 2;
  for (let k = 0; k < n; k++) {
    const long = !star || k % 2 === 0;
    const rad = long ? outerRadius : innerRadius, round = (long ? roundness : innerRoundness) / 100;
    const perim = star ? (2 * Math.PI * rad) / (n * 2) : (2 * Math.PI * rad) / (n * 4);
    const x = rad * Math.cos(ang), y = rad * Math.sin(ang), len = Math.hypot(x, y);
    const ox = len ? y / len : 0, oy = len ? -x / len : 0;
    v.push([x, y]);
    o.push([-ox * perim * round, -oy * perim * round]);
    i.push([ox * perim * round, oy * perim * round]);
    ang += angle;
  }
  return [{ c: true, v, i, o }];
}

// ---- rounded corners, as lottie-web does them -------------------------------------------------------------------
const ROUND = 0.5519;
/** Replaces every sharp corner (no tangents) with a curve that starts up to `r` px along each edge. */
export function roundCorners(shapes, r) {
  if (!(r > 0)) return shapes;
  return shapes.map((s) => {
    const n = s.v.length, out = { c: s.c, v: [], i: [], o: [] };
    const push = (v, i, o) => { out.v.push(v); out.i.push(i); out.o.push(o); };
    for (let k = 0; k < n; k++) {
      const V = s.v[k], sharp = !s.i[k][0] && !s.i[k][1] && !s.o[k][0] && !s.o[k][1];
      if (!sharp || (!s.c && (k === 0 || k === n - 1))) { push(V, s.i[k], s.o[k]); continue; }
      const cut = (P) => { const dist = Math.hypot(P[0] - V[0], P[1] - V[1]); const t = dist ? Math.min(dist / 2, r) / dist : 0; return [V[0] + (P[0] - V[0]) * t, V[1] + (P[1] - V[1]) * t]; };
      const A = cut(s.v[(k - 1 + n) % n]), B = cut(s.v[(k + 1) % n]);
      push(A, [0, 0], [(V[0] - A[0]) * ROUND, (V[1] - A[1]) * ROUND]);
      push(B, [(V[0] - B[0]) * ROUND, (V[1] - B[1]) * ROUND], [0, 0]);
    }
    return out;
  });
}

// ---- measuring and flattening -----------------------------------------------------------------------------------
const segCount = (s) => (s.c ? s.v.length : s.v.length - 1);
function segPoints(s, j) {
  const a = s.v[j], b = s.v[(j + 1) % s.v.length];
  return [a, [a[0] + s.o[j][0], a[1] + s.o[j][1]], [b[0] + s.i[(j + 1) % s.v.length][0], b[1] + s.i[(j + 1) % s.v.length][1]], b];
}
const bez = ([p0, p1, p2, p3], t) => {
  const u = 1 - t;
  return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
};
const isLine = (s, j) => { const k = (j + 1) % s.v.length; return !s.o[j][0] && !s.o[j][1] && !s.i[k][0] && !s.i[k][1]; };
/** Each subpath as a polyline [[x, y]...] (closed ones without the repeated first point), `step` px apart on curves. */
export function flatten(shapes, step = 2) {
  return shapes.map((s) => {
    const pts = [s.v[0]];
    for (let j = 0; j < segCount(s); j++) {
      const P = segPoints(s, j);
      if (isLine(s, j)) { pts.push(P[3]); continue; }
      const est = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) + Math.hypot(P[2][0] - P[1][0], P[2][1] - P[1][1]) + Math.hypot(P[3][0] - P[2][0], P[3][1] - P[2][1]);
      const m = Math.max(2, Math.min(200, Math.ceil(est / step)));
      for (let q = 1; q <= m; q++) pts.push(bez(P, q / m));
    }
    if (s.c && pts.length > 1) pts.pop();
    return { c: s.c, pts };
  });
}
const polyShape = (pts, c) => ({ c, v: pts.map((p) => [p[0], p[1]]), i: pts.map(() => [0, 0]), o: pts.map(() => [0, 0]) });

// ---- trimming ---------------------------------------------------------------------------------------------------
/** Keeps `start`..`end` percent of each subpath's length (curves become fine polylines). */
export function trimShapes(shapes, start, end) {
  const out = [];
  for (const { c, pts } of flatten(shapes, 1)) {
    const ring = c ? [...pts, pts[0]] : pts, acc = [0];
    for (let k = 1; k < ring.length; k++) acc.push(acc[k - 1] + Math.hypot(ring[k][0] - ring[k - 1][0], ring[k][1] - ring[k - 1][1]));
    const L = acc[acc.length - 1], a = (Math.max(0, Math.min(100, start)) / 100) * L, b = (Math.max(0, Math.min(100, end)) / 100) * L;
    if (!(b > a)) continue;
    const at = (d) => {
      let k = 1;
      while (k < acc.length - 1 && acc[k] < d) k++;
      const t = (d - acc[k - 1]) / (acc[k] - acc[k - 1] || 1);
      return [ring[k - 1][0] + (ring[k][0] - ring[k - 1][0]) * t, ring[k - 1][1] + (ring[k][1] - ring[k - 1][1]) * t];
    };
    const piece = [at(a)];
    for (let k = 0; k < ring.length; k++) if (acc[k] > a && acc[k] < b) piece.push(ring[k]);
    piece.push(at(b));
    out.push(polyShape(piece, false));
  }
  return out;
}

// ---- a wiggled outline --------------------------------------------------------------------------------------------
/**
 * Moves points along the outline in and out by up to `amount` px with smooth noise. `detail` points per 100 px of
 * outline, `speed` wiggles per second at time `t` (s), `seed` for another pattern. The result is a smooth curve.
 */
export function wiggleShapes(shapes, { amount = 10, detail = 6, speed = 2, seed = 0 }, t) {
  return flatten(shapes, 1).map(({ c, pts }, si) => {
    const ring = c ? [...pts, pts[0]] : pts, acc = [0];
    for (let k = 1; k < ring.length; k++) acc.push(acc[k - 1] + Math.hypot(ring[k][0] - ring[k - 1][0], ring[k][1] - ring[k - 1][1]));
    const L = acc[acc.length - 1];
    const n = Math.max(c ? 3 : 2, Math.round((L * detail) / 100));
    const samples = [];
    for (let q = 0; q < (c ? n : n + 1); q++) {
      const d = (q / n) * L;
      let k = 1;
      while (k < acc.length - 1 && acc[k] < d) k++;
      const u = (d - acc[k - 1]) / (acc[k] - acc[k - 1] || 1);
      const A = ring[k - 1], B = ring[k], len = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
      const nx = (B[1] - A[1]) / len, ny = -(B[0] - A[0]) / len;
      const off = amount * noise1(t * speed + q * 7.31 + si * 101.7, `wiggle#${seed}`);
      samples.push([A[0] + (B[0] - A[0]) * u + nx * off, A[1] + (B[1] - A[1]) * u + ny * off]);
    }
    return smooth(samples, c);
  });
}
/** A smooth curve through the points (Catmull-Rom as cubic beziers). */
function smooth(p, c) {
  const n = p.length, at = (k) => p[c ? (k + n) % n : Math.max(0, Math.min(n - 1, k))];
  const s = { c, v: [], i: [], o: [] };
  for (let k = 0; k < n; k++) {
    const a = at(k - 1), b = at(k + 1), tx = (b[0] - a[0]) / 6, ty = (b[1] - a[1]) / 6;
    s.v.push(p[k]); s.i.push([-tx, -ty]); s.o.push([tx, ty]);
  }
  return s;
}

// ---- cutting one shape with another --------------------------------------------------------------------------------
let clipper = null;
/** The polygon-clipping library (the browser page loads it as a global; Node passes it in). */
export function setClipper(lib) { clipper = lib; }
/** Shapes as one region (subpaths combine even-odd: a subpath inside another is a hole), for the clipper. */
function region(shapes) {
  let geom = null;
  for (const { pts } of flatten(shapes, 1.5)) {
    if (pts.length < 3) continue;
    const poly = [[[...pts.map((q) => [q[0], q[1]]), [pts[0][0], pts[0][1]]]]];
    geom = geom ? clipper.xor(geom, poly) : poly;
  }
  return geom ?? [];
}
const OPS = { add: 'union', subtract: 'difference', intersect: 'intersection', exclude: 'xor' };
/** `base` combined with each cutter in turn: `{ shapes, mode: add | subtract | intersect | exclude }`. */
export function combineShapes(base, cutters) {
  clipper ??= globalThis.polygonClipping;
  if (!clipper) throw new Error('cutting shapes needs the polygon-clipping library');
  let geom = region(base);
  for (const { shapes, mode } of cutters) geom = clipper[OPS[mode ?? 'subtract']](geom, region(shapes));
  return geom.flatMap((poly) => poly.map((ring) => polyShape(ring.slice(0, -1), true)));
}

/** Moves, turns (degrees) and scales (percent) shapes about the origin. */
export function transformShapes(shapes, { position = [0, 0], rotation = 0, scale = [100, 100] } = {}) {
  const a = (rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), sx = scale[0] / 100, sy = scale[1] / 100;
  const vec = ([x, y]) => [cos * x * sx - sin * y * sy, sin * x * sx + cos * y * sy];
  const pt = (p) => { const [x, y] = vec(p); return [x + position[0], y + position[1]]; };
  return shapes.map((s) => ({ c: s.c, v: s.v.map(pt), i: s.i.map(vec), o: s.o.map(vec) }));
}

/** [x, y, w, h] around the shapes' points and handles. */
export function shapesBox(shapes) {
  const xs = [], ys = [];
  for (const { pts } of flatten(shapes, 4)) for (const [x, y] of pts) { xs.push(x); ys.push(y); }
  if (!xs.length) return [0, 0, 0, 0];
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return [x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0];
}

// ---- a shape layer's outline ------------------------------------------------------------------------------------
const K = 0.5522847498;
/** Rect (with corner radius) or ellipse centered at (cx, cy), as one closed Lottie shape. */
export function boxShape(kind, [w, h], [cx, cy] = [0, 0], radius = 0) {
  const x0 = cx - w / 2, y0 = cy - h / 2, x1 = cx + w / 2, y1 = cy + h / 2;
  if (kind === 'ellipse') {
    const rx = w / 2, ry = h / 2;
    return { c: true, v: [[cx, y0], [x1, cy], [cx, y1], [x0, cy]], i: [[-rx * K, 0], [0, -ry * K], [rx * K, 0], [0, ry * K]], o: [[rx * K, 0], [0, ry * K], [-rx * K, 0], [0, -ry * K]] };
  }
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  if (!r) return { c: true, v: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], i: [[0, 0], [0, 0], [0, 0], [0, 0]], o: [[0, 0], [0, 0], [0, 0], [0, 0]] };
  const q = r * K;
  return {
    c: true,
    v: [[x0 + r, y0], [x1 - r, y0], [x1, y0 + r], [x1, y1 - r], [x1 - r, y1], [x0 + r, y1], [x0, y1 - r], [x0, y0 + r]],
    i: [[-q, 0], [0, 0], [0, -q], [0, 0], [q, 0], [0, 0], [0, q], [0, 0]],
    o: [[0, 0], [q, 0], [0, 0], [0, q], [0, 0], [-q, 0], [0, 0], [0, -q]],
  };
}


/** The base outline of one geometry (a shape layer's `shape`, or one of its cutters) at layer frame `lt`. */
export function geomShapes(g, lt) {
  const v = (p, d) => (p === undefined ? d : valueAt(p, lt));
  if (g.kind === 'rect' || g.kind === 'ellipse') return [boxShape(g.kind, v(g.size, [100, 100]), [0, 0], v(g.radius, 0))];
  if (g.kind === 'path') return morphing(g.d) ? morphAt(g.d, lt) : svgToShapes(v(g.d, ''));
  const outerRadius = v(g.outerRadius, 50);
  return starShapes({
    star: g.kind === 'star', points: v(g.points, g.kind === 'star' ? 5 : 6), outerRadius,
    innerRadius: v(g.innerRadius, outerRadius * 0.4), roundness: v(g.roundness, 0), innerRoundness: v(g.innerRoundness, 0),
  });
}
/** Whether the outline needs more than the plain rect/ellipse/path drawing. */
/** A keyframed path (not an expression), which morphs. */
export const morphing = (d) => isAnimated(d) && !isExpr(d);
export const isFancy = (g) => (g.kind === 'path' && morphing(g.d)) || g.kind === 'star' || g.kind === 'polygon' || !!g.combine || g.roundCorners !== undefined || !!g.wiggle;
/** A shape layer's whole outline at layer frame `lt` (`fps` for wiggle time): base, cut, corners rounded, wiggled. */
export function outlineAt(g, lt, fps = 30) {
  let shapes = geomShapes(g, lt);
  if (g.combine) {
    shapes = combineShapes(shapes, g.combine.map((c) => ({
      mode: c.mode,
      shapes: transformShapes(geomShapes(c, lt), { position: valueAt(c.position ?? [0, 0], lt), rotation: valueAt(c.rotation ?? 0, lt), scale: valueAt(c.scale ?? [100, 100], lt) }),
    })));
  }
  if (g.roundCorners !== undefined) shapes = roundCorners(shapes, valueAt(g.roundCorners, lt));
  if (g.wiggle) {
    const w = g.wiggle, amount = valueAt(w.amount ?? 10, lt);
    if (amount) shapes = wiggleShapes(shapes, { amount, detail: w.detail ?? 6, speed: valueAt(w.speed ?? 2, lt), seed: w.seed ?? 0 }, lt / fps);
  }
  return shapes;
}

// ---- morphing between path keyframes --------------------------------------------------------------------------------
/** Splits segment j of shape s in half (exact: the outline does not change). */
function splitSegment(s, j) {
  const n = s.v.length, k = (j + 1) % n;
  const [p0, p1, p2, p3] = segPoints(s, j);
  const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const q0 = m(p0, p1), q1 = m(p1, p2), q2 = m(p2, p3), r0 = m(q0, q1), r1 = m(q1, q2), mid = m(r0, r1);
  const rel = (a, b) => [a[0] - b[0], a[1] - b[1]];
  s.o[j] = rel(q0, p0);
  s.i[k] = rel(q2, p3);
  s.v.splice(j + 1, 0, mid);
  s.i.splice(j + 1, 0, rel(r0, mid));
  s.o.splice(j + 1, 0, rel(r1, mid));
}
const segLen = (s, j) => { const P = segPoints(s, j); return Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) + Math.hypot(P[2][0] - P[1][0], P[2][1] - P[1][1]) + Math.hypot(P[3][0] - P[2][0], P[3][1] - P[2][1]); };
/** Adds points to `s` (splitting its longest segments) until it has `n`. */
function growTo(s, n) {
  if (!s.v.length) return;
  if (s.v.length === 1) { while (s.v.length < n) { s.v.push([...s.v[0]]); s.i.push([0, 0]); s.o.push([0, 0]); } return; }
  while (s.v.length < n) {
    let best = 0, bl = -1;
    for (let j = 0; j < segCount(s); j++) { const l = segLen(s, j); if (l > bl) { bl = l; best = j; } }
    splitSegment(s, best);
  }
}
const area = (s) => { let a = 0; for (let j = 0; j < s.v.length; j++) { const p = s.v[j], q = s.v[(j + 1) % s.v.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
function reverse(s) { return { c: s.c, v: [...s.v].reverse(), i: [...s.o].reverse(), o: [...s.i].reverse() }; }
function rotate(s, r) { const f = (a) => [...a.slice(r), ...a.slice(0, r)]; return { c: s.c, v: f(s.v), i: f(s.i), o: f(s.o) }; }
/** `s` turned (and reversed if it winds the other way) so its points line up best with `ref`'s. */
function align(s, ref) {
  if (!s.c || s.v.length !== ref.v.length) return s;
  let t = s;
  if (Math.sign(area(s)) && Math.sign(area(ref)) && Math.sign(area(s)) !== Math.sign(area(ref))) t = reverse(s);
  let best = t, bd = Infinity;
  for (let r = 0; r < t.v.length; r++) {
    const c = rotate(t, r);
    let d = 0;
    for (let j = 0; j < c.v.length; j++) d += (c.v[j][0] - ref.v[j][0]) ** 2 + (c.v[j][1] - ref.v[j][1]) ** 2;
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
const centroid = (shapes) => { const p = shapes.flatMap((s) => s.v); return p.length ? [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length] : [0, 0]; };
const clone = (s) => ({ c: s.c, v: s.v.map((p) => [...p]), i: s.i.map((p) => [...p]), o: s.o.map((p) => [...p]) });
/**
 * Makes the keys of a path animation morphable: the same number of subpaths, each with the same number of points.
 * A key with fewer subpaths gets points (at the centre of the subpath it lacks) that grow out; a subpath with fewer
 * points gets its longest segments split. Where two neighbouring keys already had the same points, each point moves
 * to its partner, as drawn; otherwise the start point and direction are chosen to line the shapes up.
 */
export function normalizeKeys(keys) {
  const out = keys.map((k) => k.map(clone));
  const S = Math.max(0, ...out.map((k) => k.length));
  const sameAsPrev = out.map((k, n) => n > 0 && k.length === out[n - 1].length && k.every((s, j) => s.v.length === out[n - 1][j].v.length));
  for (let j = 0; j < S; j++) {
    for (const k of out) if (!k[j]) {
      const donor = out.find((o) => o[j]);
      const at = centroid([donor[j]]);
      k[j] = { c: donor[j].c, v: [at], i: [[0, 0]], o: [[0, 0]] };
    }
    const N = Math.max(...out.map((k) => k[j].v.length));
    for (let n = 0; n < out.length; n++) {
      growTo(out[n][j], N);
      if (n > 0 && !sameAsPrev[n]) out[n][j] = align(out[n][j], out[n - 1][j]);
    }
  }
  return out;
}
/** Shapes in between `a` and `b` (as normalizeKeys made them) at `u` (0..1). */
export function lerpShapes(a, b, u) {
  const l = (p, q) => [p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u];
  return a.map((s, j) => ({ c: s.c, v: s.v.map((p, n) => l(p, b[j].v[n])), i: s.i.map((p, n) => l(p, b[j].i[n])), o: s.o.map((p, n) => l(p, b[j].o[n])) }));
}
const morphCache = new WeakMap();
/** A keyframed path's shapes at layer frame `frame`, morphing between keys. */
export function morphAt(prop, frame) {
  let norm = morphCache.get(prop);
  if (!norm) { norm = normalizeKeys(prop.keyframes.map((k) => svgToShapes(k.v))); morphCache.set(prop, norm); }
  const k = prop.keyframes;
  if (frame <= k[0].t) return norm[0];
  if (frame >= k[k.length - 1].t) return norm[k.length - 1];
  let n = 0;
  while (frame >= k[n + 1].t) n++;
  if (k[n].ease === 'hold') return norm[n];
  return lerpShapes(norm[n], norm[n + 1], easeFn(k[n].ease)((frame - k[n].t) / (k[n + 1].t - k[n].t)));
}

// ---- moving along a path -------------------------------------------------------------------------------------------
const along = new Map();
/** The point `percent` (0-100, clamped) of the way along SVG path `d` by length, and the direction there (degrees). */
export function pointAlong(d, percent) {
  let m = along.get(d);
  if (!m) {
    const pts = flatten(svgToShapes(d), 0.5).flatMap(({ c, pts: p }) => (c && p.length ? [...p, p[0]] : p));
    const acc = [0];
    for (let n = 1; n < pts.length; n++) acc.push(acc[n - 1] + Math.hypot(pts[n][0] - pts[n - 1][0], pts[n][1] - pts[n - 1][1]));
    m = { pts, acc };
    if (along.size > 200) along.clear();
    along.set(d, m);
  }
  const { pts, acc } = m;
  if (!pts.length) return { point: [0, 0], angle: 0 };
  const L = acc[acc.length - 1], dist = (Math.max(0, Math.min(100, percent)) / 100) * L;
  let n = 1;
  while (n < pts.length - 1 && acc[n] <= dist) n++;
  if (pts.length === 1) return { point: [...pts[0]], angle: 0 };
  // Skip zero-length steps (a closed path's join, repeated points) when reading the direction.
  let a = n - 1, b = n;
  while (b < pts.length - 1 && acc[b] - acc[a] < 1e-9) b++;
  const t = (dist - acc[n - 1]) / (acc[n] - acc[n - 1] || 1);
  const point = [pts[n - 1][0] + (pts[n][0] - pts[n - 1][0]) * t, pts[n - 1][1] + (pts[n][1] - pts[n - 1][1]) * t];
  return { point, angle: (Math.atan2(pts[b][1] - pts[a][1], pts[b][0] - pts[a][0]) * 180) / Math.PI };
}
