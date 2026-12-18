// Lottie export: writes a scene as a Lottie (bodymovin) JSON animation for web and app players.
// Covered: solid, shape (rect, ellipse, SVG path, star, polygon; fill, stroke, trim, dashes, round corners, repeat;
// cut and wiggled outlines baked to paths), image (embedded), text, null and precomp
// layers; transforms, parenting, in/out/startOffset, keyframes with their easing, blend modes, masks and track
// mattes. Expressions are baked into one keyframe per frame. What Lottie cannot carry (3D, video, effects,
// text animators, puppet pins, motion blur) is left out and listed in `warnings`.
import { readFileSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { validateScene } from './validate.js';
import { compileScene } from './expr.js';
import { EASE_PRESETS, isAnimated, isExpr, isHexColor, parseColor, valueAt } from './interpolate.js';
import { isGradient, paintAt } from './renderer/paint.js';
import polygonClipping from 'polygon-clipping';
import { transformAt } from './transform.js';
import { svgToShapes, boxShape, setClipper, outlineAt, isFancy, shapesBox, normalizeKeys } from './pathops.js';
setClipper(polygonClipping);

export { svgToShapes };

const BLEND = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'colorDodge', 'colorBurn', 'hardLight',
  'softLight', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'add'];
const MATTE = { alpha: 1, alphaInverted: 2, luma: 3, lumaInverted: 4 };
const r4 = (n) => Math.round(n * 10000) / 10000;

// ---- values -----------------------------------------------------------------------------------------------
const color = (c) => { const [r, g, b, a] = parseColor(c); return [r4(r / 255), r4(g / 255), r4(b / 255), r4(a)]; };
const asArray = (v) => (Array.isArray(v) ? v.map(r4) : isHexColor(v) ? color(v) : [r4(v)]);

/**
 * A Lottie animatable property from a Strata value. `conv` maps a Strata value to Lottie's array form;
 * `span` = [first, last] layer frames, used to bake expressions frame by frame.
 */
function prop(p, { conv = asArray, span, scalar = false } = {}) {
  const out = (v) => (scalar ? conv(v)[0] : conv(v));
  if (isExpr(p)) {
    const [a, b] = span;
    const k = [];
    let last;
    for (let f = Math.floor(a); f <= Math.ceil(b); f++) {
      const v = JSON.stringify(conv(valueAt(p, f)));
      if (v === last && f !== Math.ceil(b)) continue; // keep runs short: a hold until the value changes
      last = v;
      k.push({ t: f, s: JSON.parse(v) });
    }
    if (k.length === 1) return { a: 0, k: scalar ? k[0].s[0] : k[0].s };
    return { a: 1, k: k.map((key, i) => (i < k.length - 1 ? { ...key, ...tangents('linear', key.s.length), ...(k[i + 1].t - key.t > 1 ? { h: 1 } : {}) } : key)) };
  }
  if (!isAnimated(p)) return { a: 0, k: out(p) };
  const keys = p.keyframes;
  if (keys.length === 1) return { a: 0, k: out(keys[0].v) };
  return {
    a: 1,
    k: keys.map((key, i) => {
      const s = conv(key.v);
      if (i === keys.length - 1) return { t: key.t, s };
      return { t: key.t, s, ...(key.ease === 'hold' ? { h: 1 } : tangents(key.ease, s.length)) };
    }),
  };
}
/** A property baked to one key per frame (holding runs that do not change) from fn(layer frame). */
function bakedProp(fn, [a, b], scalar = false) {
  const k = [];
  let last;
  for (let f = Math.floor(a); f <= Math.ceil(b); f++) {
    const v = JSON.stringify(asArray(fn(f)));
    if (v === last && f !== Math.ceil(b)) continue;
    last = v;
    k.push({ t: f, s: JSON.parse(v) });
  }
  if (k.length === 1) return { a: 0, k: scalar ? k[0].s[0] : k[0].s };
  return { a: 1, k: k.map((key, i) => (i < k.length - 1 ? { ...key, ...tangents('linear', key.s.length), ...(k[i + 1].t - key.t > 1 ? { h: 1 } : {}) } : key)) };
}
/** Bezier handles for the segment leaving a key: out-tangent (x1, y1) and the next key's in-tangent (x2, y2). */
function tangents(ease, dims) {
  const [x1, y1, x2, y2] = Array.isArray(ease) ? ease : EASE_PRESETS[ease ?? 'linear'] ?? EASE_PRESETS.linear;
  const n = (v) => Array(Math.max(1, dims)).fill(r4(v));
  return { o: { x: n(x1), y: n(y1) }, i: { x: n(x2 === 1 && y2 === 1 && x1 === 0 && y1 === 0 ? 1 : x2), y: n(y2) } };
}
/** Applies `fn` to a Strata value or to each of its keyframes (expressions are evaluated per frame). */
function mapProp(p, fn, span) {
  if (isExpr(p)) {
    const keys = [];
    for (let f = Math.floor(span[0]); f <= Math.ceil(span[1]); f++) keys.push({ t: f, v: fn(valueAt(p, f)), ease: 'linear' });
    return { keyframes: keys };
  }
  if (isAnimated(p)) return { keyframes: p.keyframes.map((k) => ({ ...k, v: fn(k.v) })) };
  return fn(p);
}

// ---- images -------------------------------------------------------------------------------------------------
/** Pixel size of a PNG, JPEG, GIF, WebP or SVG file. */
export function imageSize(buf, file = '') {
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (buf.toString('ascii', 0, 3) === 'GIF') return [buf.readUInt16LE(6), buf.readUInt16LE(8)];
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const kind = buf.toString('ascii', 12, 16);
    if (kind === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
    if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return [1 + (b & 0x3fff), 1 + ((b >> 14) & 0x3fff)]; }
    return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    for (let p = 2; p < buf.length;) {
      if (buf[p] !== 0xff) { p++; continue; }
      const m = buf[p + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [buf.readUInt16BE(p + 7), buf.readUInt16BE(p + 5)];
      p += 2 + buf.readUInt16BE(p + 2);
    }
  }
  if (/\.svg$/i.test(file)) {
    const s = buf.toString('utf8');
    const w = s.match(/<svg[^>]*\swidth="([\d.]+)/)?.[1], h = s.match(/<svg[^>]*\sheight="([\d.]+)/)?.[1];
    if (w && h) return [Number(w), Number(h)];
    const vb = s.match(/viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/);
    if (vb) return [Number(vb[1]), Number(vb[2])];
  }
  throw new Error(`cannot read the size of image ${file}`);
}
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

// ---- export -------------------------------------------------------------------------------------------------
/**
 * Converts a scene (object or path) to a Lottie animation.
 * @returns {{ lottie: object, warnings: string[] }}
 */
export function exportLottie(input, { baseDir } = {}) {
  let raw = input;
  if (typeof input === 'string') { baseDir ??= resolve(input, '..'); raw = JSON.parse(readFileSync(input, 'utf8')); }
  baseDir ??= process.cwd();
  const v = validateScene(raw);
  if (v.errors.length) throw new Error(`scene is not valid:\n${v.errors.join('\n')}`);
  const images = new Map(); // asset id -> { buf, size, file }
  const imageOf = (id) => {
    if (!images.has(id)) {
      const file = resolve(baseDir, raw.assets[id].src);
      const buf = readFileSync(file);
      images.set(id, { buf, file, size: imageSize(buf, file) });
    }
    return images.get(id);
  };
  const scene = compileScene(v.scene, {
    contentSize: (L) => (L.type === 'image' ? imageOf(L.asset).size : L.type === 'solid' ? L.size
      : L.type === 'precomp' ? [scene.compositions[L.composition].width, scene.compositions[L.composition].height] : [0, 0]),
  });
  const warnings = [];
  const warned = new Set();
  const warn = (msg) => { if (!warned.has(msg)) { warned.add(msg); warnings.push(msg); } };
  const assets = [];
  const usedImages = new Set(), usedComps = new Set();
  const main = scene.compositions[scene.main];
  const fonts = new Map();

  function layersOf(compId) {
    const comp = scene.compositions[compId];
    if (comp.motionBlur) warn(`${compId}: motion blur is not part of Lottie; the export is sharp`);
    const byId = new Map(comp.layers.map((l) => [l.id, l]));
    const ind = new Map(comp.layers.map((l, i) => [l.id, i + 1]));
    const matteSources = new Set(comp.layers.filter((l) => l.matte).map((l) => l.matte.layer));
    let extra = comp.layers.length;
    const out = [];
    for (const L of comp.layers) {
      const where = `${compId}.${L.id}`;
      if (L.matte) {
        // Lottie takes the matte from the layer right above, marked td; Strata's matte can be anywhere.
        const src = layer(byId.get(L.matte.layer), `${compId}.${L.matte.layer}`, comp, ind);
        if (src) { src.ind = ++extra; src.td = 1; delete src.hd; out.push(src); }
      }
      if (matteSources.has(L.id)) {
        // Strata hides a matte source; keep it only as an invisible parent for layers that follow it.
        if (comp.layers.some((o) => o.parent === L.id)) out.push({ ...base(L, comp, ind, where), ty: 3 });
        continue;
      }
      const l = layer(L, where, comp, ind);
      if (!l) continue;
      if (L.matte) l.tt = MATTE[L.matte.mode];
      out.push(l);
    }
    return out;
  }

  function base(L, comp, ind, where) {
    const t = L.transform;
    const span = [L.in - L.startOffset, L.out - 1 - L.startOffset];
    let anchor = t.anchor;
    if (anchor === null) {
      const [w, h] = L.type === 'image' ? imageOf(L.asset).size : L.type === 'solid' ? L.size : L.type === 'precomp' ? [scene.compositions[L.composition].width, scene.compositions[L.composition].height] : [0, 0];
      anchor = [w / 2, h / 2];
    }
    const l = {
      ddd: 0, ind: ind.get(L.id), nm: L.name ?? L.id, sr: 1, ao: 0,
      ks: {
        o: prop(t.opacity, { span, scalar: true }), r: prop(t.rotation, { span, scalar: true }),
        p: prop(t.position, { span }), a: prop(anchor, { span }), s: prop(t.scale, { span }),
      },
      ip: L.in, op: L.out, st: L.startOffset, bm: Math.max(0, BLEND.indexOf(L.blendMode)),
    };
    if (L.parent) l.parent = ind.get(L.parent);
    if (!L.visible) l.hd = true;
    if (L.effects?.length) warn(`${where}: effects (${L.effects.map((e) => e.type).join(', ')}) are not exported`);
    if (L.puppet) warn(`${where}: puppet pins are not exported`);
    if (t.motionPath) {
      // Lottie has no path-following: the point on the path (and its heading) is baked per frame.
      l.ks.p = bakedProp((f) => transformAt(t, f, [0, 0]).position, span);
      if (t.motionPath.orient) l.ks.r = bakedProp((f) => transformAt(t, f, [0, 0]).rotation, span, true);
    }
    if (t.rotationX !== undefined || t.rotationY !== undefined) warn(`${where}: 3D tilt (rotationX/rotationY) is not exported`);
    if (L.masks?.length) {
      l.hasMask = true;
      l.masksProperties = L.masks.map((m, j) => {
        if (isAnimated(m.feather) || m.feather > 0) warn(`${where}: mask feather is not supported by most Lottie players; exported sharp`);
        let pt;
        if (typeof m.path === 'string' || isAnimated(m.path) || isExpr(m.path)) pt = prop(mapProp(m.path, (d) => svgToShapes(d)[0], span), { conv: (x) => [x], scalar: true });
        else {
          const g = m.path, still = ![g.size, g.position, g.radius].some((p) => isAnimated(p) || isExpr(p));
          const at = (f) => boxShape(g.kind, valueAt(g.size, f), g.position === undefined ? defaultCenter(L) : valueAt(g.position, f), valueAt(g.radius ?? 0, f));
          if (still) pt = { a: 0, k: at(span[0]) };
          else {
            const k = [];
            for (let f = Math.floor(span[0]); f <= Math.ceil(span[1]); f++) k.push({ t: f, s: [at(f)], ...tangents('linear', 1) });
            pt = { a: 1, k };
            warn(`${where}: animated mask ${j} baked to one key per frame`);
          }
        }
        return { inv: !!m.inverted, mode: { add: 'a', subtract: 's', intersect: 'i' }[m.mode], pt, o: prop(m.opacity, { span, scalar: true }), x: { a: 0, k: 0 }, nm: `Mask ${j + 1}` };
      });
    }
    return l;
  }
  const defaultCenter = (L) => (L.type === 'image' ? imageOf(L.asset).size.map((v) => v / 2) : L.type === 'solid' ? L.size.map((v) => v / 2)
    : L.type === 'precomp' ? [scene.compositions[L.composition].width / 2, scene.compositions[L.composition].height / 2] : [0, 0]);

  function layer(L, where, comp, ind) {
    const span = [L.in - L.startOffset, L.out - 1 - L.startOffset];
    if (L.adjustment) {
      warn(`${where}: adjustment layers are not part of Lottie; left out`);
      return null;
    }
    switch (L.type) {
      case 'null': return { ...base(L, comp, ind, where), ty: 3 };
      case 'solid': {
        if (isGradient(L.color)) {
          const l = { ...base(L, comp, ind, where), ty: 4 };
          l.shapes = [group([{ ty: 'rc', d: 1, s: { a: 0, k: L.size }, p: { a: 0, k: L.size.map((v) => v / 2) }, r: { a: 0, k: 0 } }, gradient('gf', L.color, [0, 0, ...L.size], span, { r: 1 })])];
          return l;
        }
        if (isAnimated(L.color) || isExpr(L.color)) {
          // Lottie solids have one color: draw it as a rectangle shape instead, which can animate.
          const l = { ...base(L, comp, ind, where), ty: 4 };
          l.shapes = [group([{ ty: 'rc', d: 1, s: { a: 0, k: L.size }, p: { a: 0, k: L.size.map((v) => v / 2) }, r: { a: 0, k: 0 } }, fill(L.color, span)])];
          return l;
        }
        const [r, g, b] = parseColor(L.color);
        return { ...base(L, comp, ind, where), ty: 1, sc: `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`, sw: L.size[0], sh: L.size[1] };
      }
      case 'shape': {
        const l = { ...base(L, comp, ind, where), ty: 4 };
        const g = L.shape, items = [];
        const fps = comp.fps;
        if (g.combine || g.wiggle) {
          // Cut and wiggled outlines are worked out here and exported as plain paths, one key per frame if they move.
          const outs = [];
          if (hasMotion(g) || (g.wiggle && valueAt(g.wiggle.speed ?? 2, span[0]) !== 0)) for (let f = Math.floor(span[0]); f <= Math.ceil(span[1]); f++) outs.push({ t: f, v: outlineAt(g, f, fps) });
          else outs.push({ t: span[0], v: outlineAt(g, span[0], fps) });
          const sig = (o) => o.v.map((sh) => `${sh.c}:${sh.v.length}`).join();
          let keys = outs;
          if (outs.some((o) => sig(o) !== sig(outs[0]))) {
            warn(`${where}: the cut outline changes its number of points as it moves, which Lottie cannot morph; exported as its first frame`);
            keys = outs.slice(0, 1);
          }
          keys[0].v.forEach((_, si) => items.push({ ty: 'sh', ks: keys.length === 1 ? { a: 0, k: keys[0].v[si] } : prop({ keyframes: keys.map((k) => ({ t: k.t, v: k.v[si], ease: 'linear' })) }, { conv: (x) => [x], scalar: true }) }));
        } else if (g.kind === 'star' || g.kind === 'polygon') {
          const star = g.kind === 'star', outer = g.outerRadius ?? 50;
          items.push({
            ty: 'sr', sy: star ? 1 : 2, d: 1, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 0 },
            pt: prop(g.points ?? (star ? 5 : 6), { span, scalar: true }), or: prop(outer, { span, scalar: true }), os: prop(g.roundness ?? 0, { span, scalar: true }),
            ...(star ? { ir: prop(g.innerRadius ?? mapProp(outer, (v) => v * 0.4, span), { span, scalar: true }), is: prop(g.innerRoundness ?? 0, { span, scalar: true }) } : {}),
          });
        } else if (g.kind === 'rect') items.push({ ty: 'rc', d: 1, s: prop(g.size, { span }), p: { a: 0, k: [0, 0] }, r: prop(g.radius ?? 0, { span, scalar: true }) });
        else if (g.kind === 'ellipse') items.push({ ty: 'el', d: 1, s: prop(g.size, { span }), p: { a: 0, k: [0, 0] } });
        else {
          const anim = isAnimated(g.d) || isExpr(g.d);
          if (!anim) for (const sh of svgToShapes(g.d)) items.push({ ty: 'sh', ks: { a: 0, k: sh } });
          else {
            // An animated path: Lottie morphs each subpath separately, with the same vertex count at every key.
            const per = mapProp(g.d, (d) => svgToShapes(d), span);
            const norm = normalizeKeys(per.keyframes.map((k) => k.v)); // the same points at every key, as the renderer morphs
            per.keyframes = per.keyframes.map((k, n) => ({ ...k, v: norm[n] }));
            const count = norm[0].length;
            for (let s = 0; s < count; s++) items.push({ ty: 'sh', ks: prop({ keyframes: per.keyframes.map((k) => ({ ...k, v: k.v[s] })) }, { conv: (x) => [x], scalar: true }) });
          }
        }
        if (g.roundCorners !== undefined && !(g.combine || g.wiggle)) items.push({ ty: 'rd', nm: 'round corners', r: prop(g.roundCorners, { span, scalar: true }) });
        const st = L.stroke;
        if (st && (st.trimStart !== undefined || st.trimEnd !== undefined)) {
          items.push({ ty: 'tm', s: prop(st.trimStart ?? 0, { span, scalar: true }), e: prop(st.trimEnd ?? 100, { span, scalar: true }), o: { a: 0, k: 0 }, m: 1 });
        }
        const box = () => {
          if (isFancy(g)) return shapesBox(outlineAt(g, span[0], fps));
          if (g.kind !== 'path') { const [w, h] = valueAt(g.size, span[0]); return [-w / 2, -h / 2, w, h]; }
          const pts = svgToShapes(valueAt(g.d, span[0])).flatMap((sh) => sh.v);
          const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
          return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
        };
        if (st) {
          const line = { w: prop(st.width ?? 2, { span, scalar: true }), lc: { butt: 1, round: 2, square: 3 }[st.cap ?? 'butt'], lj: { miter: 1, round: 2, bevel: 3 }[st.join ?? 'miter'], ml: 4 };
          if (st.dash) {
            const dash = st.dash.length % 2 ? [...st.dash, ...st.dash] : st.dash;
            line.d = [...dash.map((v, j) => ({ n: j % 2 ? 'g' : 'd', nm: j % 2 ? 'gap' : 'dash', v: { a: 0, k: v } })), { n: 'o', nm: 'offset', v: prop(st.dashOffset ?? 0, { span, scalar: true }) }];
          }
          items.push(isGradient(st.color) ? gradient('gs', st.color, box(), span, line) : { ty: 'st', c: prop(st.color, { conv: colorOf, span }), o: alphaOf(st.color, span), ...line });
        }
        if (L.fill !== undefined) items.push(isGradient(L.fill) ? gradient('gf', L.fill, box(), span, { r: 1 }) : fill(L.fill, span));
        if (L.repeat) {
          const r = L.repeat, t = r.transform ?? {}, sc = { span, scalar: true };
          items.push({
            ty: 'rp', nm: 'repeat', m: 1, c: prop(r.copies, sc), o: prop(r.offset ?? 0, sc),
            tr: { ty: 'tr', a: prop(t.anchor ?? [0, 0], { span }), p: prop(t.position ?? [0, 0], { span }), s: prop(t.scale ?? [100, 100], { span }), r: prop(t.rotation ?? 0, sc),
              so: prop(r.startOpacity ?? 100, sc), eo: prop(r.endOpacity ?? 100, sc), sk: { a: 0, k: 0 }, sa: { a: 0, k: 0 } },
          });
        }
        l.shapes = [group(items)];
        return l;
      }
      case 'image': {
        const img = imageOf(L.asset);
        const id = `image_${L.asset}`;
        if (!usedImages.has(id)) {
          usedImages.add(id);
          assets.push({ id, w: img.size[0], h: img.size[1], u: '', e: 1, p: `data:${MIME[extname(img.file).toLowerCase()] ?? 'image/png'};base64,${img.buf.toString('base64')}` });
        }
        return { ...base(L, comp, ind, where), ty: 2, refId: id };
      }
      case 'precomp': {
        const id = `comp_${L.composition}`;
        const inner = scene.compositions[L.composition];
        if (inner.fps !== comp.fps) warn(`${where}: composition "${L.composition}" runs at ${inner.fps} fps inside ${comp.fps} fps; Lottie plays it at ${comp.fps}`);
        if (!usedComps.has(id)) { usedComps.add(id); assets.push({ id, nm: L.composition, fr: inner.fps, layers: layersOf(L.composition) }); }
        const pre = { ...base(L, comp, ind, where), ty: 0, refId: id, w: inner.width, h: inner.height };
        if (L.timeRemap !== undefined) pre.tm = prop(L.timeRemap, { span: [L.in - L.startOffset, L.out - 1 - L.startOffset], scalar: true });
        return pre;
      }
      case 'text': return textLayer(L, where, comp, ind, span);
      default:
        warn(`${where}: ${L.type} layers are not part of Lottie; left out`);
        return null;
    }
  }
  const colorOf = (c) => color(c).slice(0, 3);
  function alphaOf(c, span) {
    const a = mapProp(c, (x) => color(x)[3] * 100, span);
    return prop(a, { span, scalar: true });
  }
  const fill = (c, span) => ({ ty: 'fl', c: prop(c, { conv: colorOf, span }), o: alphaOf(c, span), r: 1 });
  /**
   * A gradient fill ('gf') or stroke ('gs'). `box` is the content's [x, y, w, h], for points the gradient leaves
   * out. A part with any animation is baked to one key per frame: Lottie keeps all the stops in one property.
   */
  function gradient(ty, G, box, span, extra) {
    const [bx, by, bw, bh] = box, linear = G.gradient === 'linear';
    const moves = (...vs) => vs.some((v) => isAnimated(v) || isExpr(v));
    const frames = [];
    for (let f = Math.floor(span[0]); f <= Math.ceil(span[1]); f++) frames.push(f);
    const part = (animated, fn) => (animated ? { keyframes: frames.map((f) => ({ t: f, v: fn(paintAt(G, f)), ease: 'linear' })) } : fn(paintAt(G, span[0])));
    const stopsMove = moves(...G.stops.flatMap((st) => [st.at, st.color]));
    const hasAlpha = (stopsMove ? frames : [span[0]]).some((f) => paintAt(G, f).stops.some((st) => color(st.color)[3] < 1));
    const stops = (p) => {
      const sorted = [...p.stops].sort((a, b) => a.at - b.at), at = (st) => r4(Math.max(0, Math.min(100, st.at)) / 100);
      return [...sorted.flatMap((st) => [at(st), ...color(st.color).slice(0, 3)]), ...(hasAlpha ? sorted.flatMap((st) => [at(st), color(st.color)[3]]) : [])];
    };
    const center = (p) => p.center ?? [bx + bw / 2, by + bh / 2];
    const s = part(moves(linear ? G.start : G.center), (p) => (linear ? p.start ?? [bx, by + bh / 2] : center(p)));
    const e = part(moves(...(linear ? [G.end] : [G.center, G.radius])), (p) => (linear ? p.end ?? [bx + bw, by + bh / 2] : [center(p)[0] + (p.radius ?? Math.max(bw, bh) / 2), center(p)[1]]));
    return {
      ty, o: { a: 0, k: 100 }, t: linear ? 1 : 2, s: prop(s, { span }), e: prop(e, { span }),
      g: { p: G.stops.length, k: prop(part(stopsMove, stops), { span }) }, ...(linear ? {} : { h: { a: 0, k: 0 }, a: { a: 0, k: 0 } }), ...extra,
    };
  }
  const group = (items) => ({
    ty: 'gr', nm: 'content', np: items.length,
    it: [...items.slice().reverse().sort((a, b) => order(a) - order(b)), { ty: 'tr', p: { a: 0, k: [0, 0] }, a: { a: 0, k: [0, 0] }, s: { a: 0, k: [100, 100] }, r: { a: 0, k: 0 }, o: { a: 0, k: 100 }, sk: { a: 0, k: 0 }, sa: { a: 0, k: 0 } }],
  });
  // Lottie draws group items top to bottom with later geometry under earlier paint: paths, then trim, then stroke over fill.
  const order = (it) => ({ rc: 0, el: 0, sh: 0, sr: 0, rd: 0.5, tm: 1, st: 2, gs: 2, fl: 3, gf: 3, rp: 5 })[it.ty] ?? 4;

  function textLayer(L, where, comp, ind, span) {
    const l = { ...base(L, comp, ind, where), ty: 5 };
    if (L.animators?.length) warn(`${where}: text animators are not exported (the text shows in its final state)`);
    if (isAnimated(L.reveal) || isExpr(L.reveal) || L.reveal !== 100) warn(`${where}: typewriter reveal is not exported`);
    if (isAnimated(L.fontSize) || isExpr(L.fontSize) || isAnimated(L.tracking) || isExpr(L.tracking)) warn(`${where}: animated font size and tracking export their first value`);
    if (L.stroke) warn(`${where}: text stroke is not exported`);
    if (isGradient(L.color)) warn(`${where}: Lottie text has one colour; the gradient's first stop is used`);
    const colAt = (f) => { const c = paintAt(L.color, f); return isGradient(c) ? [...c.stops].sort((a, b) => a.at - b.at)[0].color : c; };
    const family = String(L.fontFamily).split(',')[0].trim().replace(/^["']|["']$/g, '') || 'sans-serif';
    const weight = Number(L.fontWeight) || (L.fontWeight === 'bold' ? 700 : 400);
    const style = `${weight >= 700 ? 'Bold' : 'Regular'}${L.fontStyle === 'italic' ? ' Italic' : ''}`;
    const fName = `${family}-${style}`.replace(/\s+/g, '');
    fonts.set(fName, { fName, fFamily: family, fStyle: style, fWeight: String(weight), ascent: 75, origin: 0, fPath: '' });
    const size = valueAt(L.fontSize, span[0]), lh = L.lineHeight * size;
    const doc = (text, col) => ({
      s: size, f: fName, t: String(text).replace(/\n/g, '\r'), j: { left: 0, right: 1, center: 2 }[L.align], tr: r4((valueAt(L.tracking, span[0]) / size) * 1000),
      lh: r4(lh), ls: 0, fc: color(col).slice(0, 3),
    });
    // Text keyframes: a new document whenever the text or its color changes (held, as Lottie text is).
    const changes = isAnimated(L.text) || isExpr(L.text) || isAnimated(L.color) || isExpr(L.color) || isGradient(L.color);
    const k = [];
    if (!changes) k.push({ s: doc(L.text, L.color), t: 0 });
    else {
      let last;
      for (let f = Math.floor(span[0]); f <= Math.ceil(span[1]); f++) {
        const d = doc(valueAt(L.text, f), colAt(f)), key = JSON.stringify(d);
        if (key !== last) { k.push({ s: d, t: f }); last = key; }
      }
    }
    l.t = { d: { k }, p: {}, m: { g: 1, a: { a: 0, k: [0, 0] } }, a: [] };
    // Lottie puts the first baseline on the layer origin; Strata centers the block there. Shift the anchor to match.
    const lines = String(valueAt(L.text, span[0])).split('\n').length;
    const dy = ((lines - 1) * lh) / 2 - size * 0.27;
    l.ks.a = prop(mapProp(L.transform.anchor ?? [0, 0], ([x, y]) => [x, y + dy], span), { span });
    return l;
  }

  const layers = layersOf(scene.main);
  const lottie = {
    v: '5.7.4', fr: main.fps, ip: 0, op: main.duration, w: main.width, h: main.height, nm: scene.main, ddd: 0,
    assets, layers, markers: [],
  };
  if (fonts.size) lottie.fonts = { list: [...fonts.values()] };
  if (main.background) warn(`${scene.main}: the background color is not part of Lottie (players show their own); add a solid layer to keep it`);
  return { lottie, warnings };
}

/** Whether anything in `o` is keyframed or an expression. */
function hasMotion(o) {
  if (isAnimated(o) || isExpr(o)) return true;
  if (Array.isArray(o)) return o.some(hasMotion);
  return !!o && typeof o === 'object' && Object.values(o).some(hasMotion);
}
