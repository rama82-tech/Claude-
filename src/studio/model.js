// Pure edit operations on a raw scene (the JSON as written, no defaults).
// They mutate in place; the app snapshots for undo before calling them.
// Shared with Node tests, so no DOM here.
import { valueAt, isAnimated, isExpr, baseValue } from '../interpolate.js';

export function getPath(obj, path) {
  return path.reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function setPath(obj, path, value) {
  let o = obj;
  for (let i = 0; i < path.length - 1; i++) {
    o[path[i]] ??= typeof path[i + 1] === 'number' ? [] : {};
    o = o[path[i]];
  }
  if (value === undefined) delete o[path[path.length - 1]];
  else o[path[path.length - 1]] = value;
}

const lt = (layer, frame) => frame - (layer.startOffset ?? 0);
const same = (a, b) => Math.abs(a - b) < 1e-6;

/** Index of the keyframe at the layer time of `frame`, or -1. */
export function keyIndexAt(layer, path, frame) {
  const p = getPath(layer, path);
  if (!isAnimated(p)) return -1;
  return p.keyframes.findIndex((k) => same(k.t, lt(layer, frame)));
}

/** Stopwatch: constant -> one key at the current frame; keyframes -> constant (value now). */
export function toggleAnimated(layer, path, frame, currentValue) {
  const p = getPath(layer, path);
  const expr = isExpr(p) ? { expr: p.expr } : {};
  if (isAnimated(p)) {
    const v = structuredClone(baseValue(p, lt(layer, frame)));
    setPath(layer, path, isExpr(p) ? { ...expr, value: v } : v);
  } else {
    const v = isExpr(p) ? p.value ?? currentValue : currentValue ?? p;
    setPath(layer, path, { ...expr, keyframes: [{ t: lt(layer, frame), v: structuredClone(v) }] });
  }
}

/** Adds, changes or (with '' / null) removes the expression on a property; keyframes and value are kept. */
export function setExpression(layer, path, expr, fallback) {
  const p = getPath(layer, path);
  if (!expr) {
    if (!isExpr(p)) return;
    if (isAnimated(p)) delete p.expr;
    else setPath(layer, path, p.value ?? fallback);
    return;
  }
  if (isExpr(p)) p.expr = expr;
  else if (isAnimated(p)) p.expr = expr;
  else {
    const value = p ?? fallback;
    setPath(layer, path, value === undefined ? { expr } : { expr, value });
  }
}

/** Edits a value the way a compositor does: constants change, animated props get a key at `frame`. */
export function setValue(layer, path, frame, value) {
  const p = getPath(layer, path);
  if (isExpr(p) && !isAnimated(p)) { p.value = value; return; }
  if (!isAnimated(p)) return setPath(layer, path, value);
  const t = lt(layer, frame);
  const i = p.keyframes.findIndex((k) => same(k.t, t));
  if (i >= 0) p.keyframes[i].v = value;
  else {
    p.keyframes.push({ t, v: value });
    p.keyframes.sort((a, b) => a.t - b.t);
  }
}

/** Moves key `index` to layer time `t`. Returns its new index (unchanged on collision). */
export function moveKey(layer, path, index, t) {
  const ks = getPath(layer, path).keyframes;
  t = Math.round(t);
  if (ks.some((k, j) => j !== index && same(k.t, t))) return index;
  const k = ks[index];
  k.t = t;
  ks.sort((a, b) => a.t - b.t);
  return ks.indexOf(k);
}

/** Deletes a key; when none are left the property becomes the deleted key's value. */
export function removeKey(layer, path, index) {
  const p = getPath(layer, path);
  const [k] = p.keyframes.splice(index, 1);
  if (p.keyframes.length === 0) setPath(layer, path, isExpr(p) ? { expr: p.expr, value: k.v } : k.v);
}

// ---- text animators -----------------------------------------------------------
/** Starting points for a new text animator (all editable afterwards). */
export const ANIMATOR_PRESETS = {
  'Fade up by letter': () => ({ name: 'Fade up', stagger: { from: 0, duration: 14, delay: 2 }, position: [0, 40], opacity: 0 }),
  'Pop in by letter': () => ({ name: 'Pop in', stagger: { from: 0, duration: 12, delay: 2, ease: [0.34, 1.56, 0.64, 1] }, scale: [0, 0], opacity: 0 }),
  'Blur in by word': () => ({ name: 'Blur in', based: 'words', stagger: { from: 0, duration: 16, delay: 5 }, blur: 12, opacity: 0, tracking: 6 }),
  'Drop and spin by letter': () => ({ name: 'Drop', stagger: { from: 0, duration: 18, delay: 2, order: 'random', seed: 1 }, position: [0, -60], rotation: -45, opacity: 0 }),
  'Color sweep (range)': () => ({
    name: 'Sweep', range: { start: 0, end: 30, shape: 'smooth', offset: { keyframes: [{ t: 0, v: -30 }, { t: 45, v: 100 }] } }, color: '#ff4f8b', position: [0, -12],
  }),
  'Empty animator': () => ({ name: 'Animator' }),
};

export function addAnimator(layer, preset) {
  (layer.animators ??= []).push(ANIMATOR_PRESETS[preset]());
}

export function removeAnimator(layer, index) {
  layer.animators.splice(index, 1);
  if (!layer.animators.length) delete layer.animators;
}

// ---- easing as bezier handles ----------------------------------------------
// A key's `ease` shapes the segment that leaves it: [x1, y1, x2, y2], where
// (x1, y1) is the handle leaving this key and (x2, y2) the handle arriving at
// the next one, both in the segment's 0..1 time and value.
const LINEAR = [0, 0, 1, 1];
const PRESET_BEZIER = { linear: LINEAR, easeIn: [0.42, 0, 1, 1], easeOut: [0, 0, 0.58, 1], easeInOut: [0.42, 0, 0.58, 1], hold: LINEAR };
const bezierOf = (ease) => [...(Array.isArray(ease) ? ease : PRESET_BEZIER[ease ?? 'linear'])];
const round2 = (v) => Math.round(v * 1000) / 1000;
function storeBezier(k, b) {
  const v = b.map(round2);
  if (v.every((x, i) => x === LINEAR[i])) delete k.ease;
  else k.ease = v;
}

/**
 * One-click easing on key `index`. mode: 'both' (slow into and out of the key),
 * 'in' (slow arriving), 'out' (slow leaving) or 'linear' (constant speed both sides).
 */
export function easeKey(layer, path, index, mode) {
  const k = getPath(layer, path).keyframes;
  const out = mode === 'both' || mode === 'out' || mode === 'linear';
  const inn = mode === 'both' || mode === 'in' || mode === 'linear';
  if (out && index < k.length - 1) {
    const b = bezierOf(k[index].ease);
    [b[0], b[1]] = mode === 'linear' ? [0, 0] : [0.33, 0];
    storeBezier(k[index], b);
  }
  if (inn && index > 0) {
    const b = bezierOf(k[index - 1].ease);
    [b[2], b[3]] = mode === 'linear' ? [1, 1] : [0.67, 1];
    storeBezier(k[index - 1], b);
  }
}

/** Sets handle 1 (leaving key `seg`) or 2 (arriving at key seg+1) to [x, y]. */
export function setHandle(layer, path, seg, which, [x, y]) {
  const k = getPath(layer, path).keyframes[seg];
  const b = bezierOf(k.ease);
  const i = which === 1 ? 0 : 2;
  b[i] = Math.max(0, Math.min(1, x));
  b[i + 1] = y;
  storeBezier(k, b);
}

export function setEase(layer, path, index, ease) {
  const k = getPath(layer, path).keyframes[index];
  if (!ease || ease === 'linear') delete k.ease;
  else k.ease = ease;
}

/** Slides the whole layer (in, out and its local time) by d frames. */
export function shiftLayer(layer, d, compDuration) {
  layer.in = (layer.in ?? 0) + d;
  layer.out = (layer.out ?? compDuration) + d;
  layer.startOffset = (layer.startOffset ?? 0) + d;
}

export function trimLayer(layer, edge, frame, compDuration) {
  const inn = layer.in ?? 0, out = layer.out ?? compDuration;
  frame = Math.round(frame);
  if (edge === 'in') layer.in = Math.min(frame, out - 1);
  else layer.out = Math.max(frame, inn + 1);
}

const LABELS = { anchor: 'Anchor', position: 'Position', scale: 'Scale', rotation: 'Rotation', opacity: 'Opacity' };
const nice = (k) => LABELS[k] ?? String(k).replace(/^./, (c) => c.toUpperCase()).replace(/([A-Z])/g, ' $1').replace(/^ /, '');

/** Every keyframed property of a layer: [{path, label}] in a stable order. */
export function animatedPaths(layer) {
  const out = [];
  const walk = (node, path, label) => {
    if (isAnimated(node)) return out.push({ path, label });
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      if (k === 'type' || k === 'id') continue;
      if (Array.isArray(node) && path.at(-1) === 'stops') { walk(v, [...path, Number(k)], `${label.replace(/Stops$/, 'Stop')} ${Number(k) + 1}`); continue; }
      if (Array.isArray(node) && !['effects', 'masks', 'objects', 'lights', 'animators'].includes(path[0])) { walk(v, [...path, Number(k)], label); continue; }
      let l;
      if (path[0] === 'animators' && path.length === 1) l = v?.name ?? `Animator ${Number(k) + 1}`;
      else
      if ((path[0] === 'objects' || path[0] === 'lights') && path.length === 1) l = v?.id ?? `${nice(v?.type ?? 'light')} light ${Number(k) + 1}`;
      else if (path[0] === 'effects' && path.length === 1) l = nice(v?.type ?? k);
      else if (path[0] === 'masks' && path.length === 1) l = `Mask ${Number(k) + 1}`;
      else if (path.length === 0 && ['transform', 'effects', 'masks', 'objects', 'lights', 'animators'].includes(k)) l = '';
      else l = label ? `${label} › ${nice(k)}` : nice(k);
      walk(v, [...path, Array.isArray(node) ? Number(k) : k], l);
    }
  };
  walk(layer, [], '');
  return out;
}

export function uniqueId(comp, base) {
  const ids = new Set(comp.layers.map((l) => l.id));
  for (let i = 1; ; i++) if (!ids.has(`${base}${i}`)) return `${base}${i}`;
}

const TEMPLATES = {
  solid: () => ({ type: 'solid', color: '#7c5cff' }),
  rect: () => ({ type: 'shape', shape: { kind: 'rect', size: [300, 200], radius: 16 }, fill: '#ff4f8b' }),
  ellipse: () => ({ type: 'shape', shape: { kind: 'ellipse', size: [240, 240] }, fill: '#ffb020' }),
  text: () => ({ type: 'text', text: 'Text', fontSize: 96, color: '#ffffff' }),
  null: () => ({ type: 'null' }),
  scene3d: () => ({
    type: 'scene3d',
    camera: { position: [0, 1.5, 7], target: [0, 0, 0], fov: 35 },
    lights: [{ type: 'directional', position: [4, 8, 5], intensity: 2.5, castShadow: true }],
    objects: [
      { id: 'floor', geometry: { type: 'plane', size: [40, 40] }, material: { type: 'shadow', opacity: 0.4 }, rotation: [-90, 0, 0], position: [0, -1, 0] },
      OBJECT_TEMPLATES.box('box1'),
    ],
  }),
};

const OBJECT_TEMPLATES = {
  box: (id) => ({ id, geometry: { type: 'box', size: [1.5, 1.5, 1.5], radius: 0.15 }, material: { color: '#ff4f8b', roughness: 0.35 }, rotation: [0, 30, 0] }),
  sphere: (id) => ({ id, geometry: { type: 'sphere', radius: 0.8 }, material: { color: '#dcdcff', metalness: 1, roughness: 0.15 } }),
  torus: (id) => ({ id, geometry: { type: 'torus', radius: 0.8, tube: 0.25 }, material: { color: '#ffffff', transmission: 1, roughness: 0.05, thickness: 0.6 } }),
  cylinder: (id) => ({ id, geometry: { type: 'cylinder', radiusTop: 0.6, radiusBottom: 0.6, height: 1.2 }, material: { color: '#8b5cf6' } }),
  capsule: (id) => ({ id, geometry: { type: 'capsule', radius: 0.3, length: 0.8 }, material: { color: '#ffb38a' } }),
  plane: (id) => ({ id, geometry: { type: 'plane', size: [3, 2] }, material: { color: '#ffffff' } }),
  text: (id) => ({ id, geometry: { type: 'text', text: 'Text', size: 0.8, depth: 0.2 }, material: { color: '#ffffff', roughness: 0.3 } }),
  group: (id) => ({ id }),
};
export const OBJECT_KINDS = Object.keys(OBJECT_TEMPLATES);

/** Adds a 3D object to a scene3d layer. kind: box|sphere|torus|cylinder|capsule|plane|text|group. */
export function addObject(layer, kind) {
  const ids = new Set(layer.objects.map((o) => o.id));
  let i = 1;
  while (ids.has(`${kind}${i}`)) i++;
  const o = OBJECT_TEMPLATES[kind](`${kind}${i}`);
  layer.objects.push(o);
  return o;
}

/** Removes a 3D object; its children move up to the scene root. */
export function removeObject(layer, id) {
  layer.objects = layer.objects.filter((o) => o.id !== id);
  for (const o of layer.objects) if (o.parent === id) delete o.parent;
}

/** Adds a layer at the top of the stack. kind: solid|rect|ellipse|text|null|image|precomp. */
export function addLayer(comp, kind, extra = {}) {
  const base = TEMPLATES[kind] ? TEMPLATES[kind]() : { type: kind };
  const layer = { id: uniqueId(comp, kind === 'rect' || kind === 'ellipse' ? 'shape' : kind), ...base, ...extra };
  comp.layers.unshift(layer);
  return layer;
}

/** Removes a layer and any parent/matte references to it. */
export function deleteLayer(comp, id) {
  comp.layers = comp.layers.filter((l) => l.id !== id);
  for (const l of comp.layers) {
    if (l.parent === id) delete l.parent;
    if (l.matte?.layer === id) delete l.matte;
  }
}

export function reorderLayer(comp, id, index) {
  const i = comp.layers.findIndex((l) => l.id === id);
  const [l] = comp.layers.splice(i, 1);
  comp.layers.splice(Math.max(0, Math.min(index, comp.layers.length)), 0, l);
}

/** Renames a layer and its references; false when the new id is taken or empty. */
export function renameLayer(comp, id, newId) {
  if (!newId || comp.layers.some((l) => l.id === newId)) return false;
  for (const l of comp.layers) {
    if (l.id === id) l.id = newId;
    if (l.parent === id) l.parent = newId;
    if (l.matte?.layer === id) l.matte.layer = newId;
  }
  return true;
}

// ---- puppet pins ---------------------------------------------------------------
/** Sticks a new pin into the layer at layer-space point `at` (rounded to 0.1 px). */
export function addPin(layer, at) {
  const p = (layer.puppet ??= { pins: [] });
  const ids = new Set(p.pins.map((x) => x.id));
  let i = 1;
  while (ids.has(`pin${i}`)) i++;
  p.pins.push({ id: `pin${i}`, at: at.map((v) => Math.round(v * 10) / 10) });
  return p.pins.length - 1;
}

export function removePin(layer, index) {
  layer.puppet.pins.splice(index, 1);
  if (!layer.puppet.pins.length) delete layer.puppet;
}
