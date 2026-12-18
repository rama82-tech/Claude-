// Scene validation: zod structure check, then reference / keyframe checks,
// then default filling. Every error is "<json.path>: <message>".
import { svgToShapes } from './pathops.js';
import { z } from 'zod';
import { checkScenePlugins } from './plugins.js';
import { sceneSchema } from './schema.js';
import { isAnimated, isExpr, isHexColor } from './interpolate.js';
import { checkExpr } from './expr.js';
import { fillDefaults } from './defaults.js';
import { resolveControls } from './controls.js';

export function formatPath(path) {
  let out = '';
  for (const p of path) out += typeof p === 'number' ? `[${p}]` : (out ? '.' : '') + p;
  return out || '(root)';
}

// A union failed: report the branch that got furthest, so an agent sees
// "keyframes[1].t: expected number" instead of "Invalid input".
function flattenIssue(issue, base = []) {
  const path = [...base, ...issue.path];
  if (issue.code === 'invalid_union' && issue.errors?.length) {
    const depth = (errs) => Math.max(...errs.map((e) => e.path.length));
    const best = issue.errors.reduce((a, b) => (depth(b) > depth(a) ? b : a));
    if (depth(best) > 0) return best.flatMap((e) => flattenIssue(e, path));
    const msgs = [...new Set(issue.errors.flat().map((e) => e.message.replace(/^Invalid input: /, '')))];
    return [`${formatPath(path)}: ${msgs.join(', or ')}`];
  }
  return [`${formatPath(path)}: ${issue.message.replace(/^Invalid input: /, '')}`];
}

function shapeOf(v) {
  if (Array.isArray(v)) return `array(${v.length})`;
  if (isHexColor(v)) return 'color';
  return typeof v;
}

// Walk every animatable value, checking keyframe order and value shape.
function checkKeyframes(node, path, errors) {
  if (Array.isArray(node)) return node.forEach((x, i) => checkKeyframes(x, [...path, i], errors));
  if (!node || typeof node !== 'object') return;
  if (isExpr(node)) {
    try { checkExpr(node.expr); } catch (e) { errors.push(`${formatPath([...path, 'expr'])}: ${e.message}`); }
  }
  if (isAnimated(node)) {
    const k = node.keyframes;
    for (let i = 1; i < k.length; i++) {
      if (!(k[i].t > k[i - 1].t)) errors.push(`${formatPath([...path, 'keyframes', i, 't'])}: keyframes must be in increasing t order`);
      if (shapeOf(k[i].v) !== shapeOf(k[0].v)) {
        errors.push(`${formatPath([...path, 'keyframes', i, 'v'])}: value is ${shapeOf(k[i].v)} but keyframes[0].v is ${shapeOf(k[0].v)}`);
      }
    }
    return;
  }
  for (const [key, v] of Object.entries(node)) checkKeyframes(v, [...path, key], errors);
}

function checkReferences(scene, errors) {
  const comps = scene.compositions;
  const assets = scene.assets ?? {};
  if (!comps[scene.main]) errors.push(`main: unknown composition "${scene.main}" (have: ${Object.keys(comps).join(', ')})`);

  for (const [cid, comp] of Object.entries(comps)) {
    const p = (i, ...rest) => formatPath(['compositions', cid, 'layers', i, ...rest]);
    const byId = new Map();
    comp.layers.forEach((l, i) => {
      if (byId.has(l.id)) errors.push(`${p(i, 'id')}: duplicate layer id "${l.id}"`);
      else byId.set(l.id, l);
    });
    comp.layers.forEach((l, i) => {
      if (l.parent !== undefined) {
        if (!byId.has(l.parent)) errors.push(`${p(i, 'parent')}: unknown layer "${l.parent}"`);
        else {
          const seen = new Set([l.id]);
          for (let cur = byId.get(l.parent); cur; cur = byId.get(cur.parent)) {
            if (seen.has(cur.id)) { errors.push(`${p(i, 'parent')}: parent cycle through "${cur.id}"`); break; }
            seen.add(cur.id);
          }
        }
      }
      if (l.matte) {
        if (!byId.has(l.matte.layer)) errors.push(`${p(i, 'matte', 'layer')}: unknown layer "${l.matte.layer}"`);
        else if (l.matte.layer === l.id) errors.push(`${p(i, 'matte', 'layer')}: a layer cannot be its own matte`);
      }
      if (l.type === 'image' || l.type === 'video') {
        const a = assets[l.asset];
        if (!a) errors.push(`${p(i, 'asset')}: unknown asset "${l.asset}"`);
        else if (a.type !== l.type) errors.push(`${p(i, 'asset')}: asset "${l.asset}" is a ${a.type}, layer needs a ${l.type}`);
      }
      if (l.puppet) {
        if (l.type === 'null') errors.push(`${p(i, 'puppet')}: a null layer has no picture to bend`);
        const pins = new Set();
        l.puppet.pins.forEach((pin, j) => {
          if (pin.id === undefined) return;
          if (pins.has(pin.id)) errors.push(`${p(i, 'puppet', 'pins', j, 'id')}: duplicate pin id "${pin.id}"`);
          pins.add(pin.id);
        });
      }
      (l.animators ?? []).forEach((A, j) => {
        if (A.range && A.stagger) errors.push(`${p(i, 'animators', j)}: use either range or stagger, not both`);
      });
      for (const path of [['fill'], ['color'], ['stroke', 'color']]) {
        const g = path.reduce((o, k) => o?.[k], l);
        if (g?.gradient !== undefined) checkGradient(g, (...rest) => p(i, ...path, ...rest), errors);
      }
      if (l.transform?.motionPath) {
        if (l.transform.position !== undefined) errors.push(`${p(i, 'transform', 'motionPath')}: use either position or motionPath (the path sets the position)`);
        const sh = /^\s*[Mm]/.test(l.transform.motionPath.d) ? svgToShapes(l.transform.motionPath.d) : [];
        if (!sh.some((s) => s.v.length > 1) || !sh.every((s) => s.v.flat().every(Number.isFinite))) errors.push(`${p(i, 'transform', 'motionPath', 'd')}: not SVG path data with at least one segment`);
      }
      if (l.type === 'shape') {
        [[l.shape, ['shape']], ...(l.shape.combine ?? []).map((c, j) => [c, ['shape', 'combine', j]])].forEach(([g, at]) => {
          const pts = g.points;
          const vals = pts === undefined ? [] : typeof pts === 'number' ? [pts] : (pts.keyframes ?? []).map((k) => k.v);
          if (g.kind === 'polygon' && vals.some((v) => v < 3)) errors.push(`${p(i, ...at, 'points')}: a polygon needs at least 3 corners`);
          if (g.kind === 'path' && g.d === undefined) errors.push(`${p(i, ...at, 'd')}: a path shape needs d (SVG path data)`);
        });
      }
      if (l.type === 'scene3d') check3d(l, (...rest) => p(i, ...rest), assets, errors);
      if (l.type === 'precomp' && !comps[l.composition]) errors.push(`${p(i, 'composition')}: unknown composition "${l.composition}"`);
      if (l.in !== undefined && l.out !== undefined && l.out <= l.in) errors.push(`${p(i, 'out')}: out (${l.out}) must be greater than in (${l.in})`);
    });
  }

  // Precomp cycles: DFS over composition references.
  const state = {};
  const visit = (cid, stack) => {
    if (state[cid] === 'done' || !comps[cid]) return;
    state[cid] = 'active';
    comps[cid].layers.forEach((l, i) => {
      if (l.type !== 'precomp' || !comps[l.composition]) return;
      if (state[l.composition] === 'active') {
        errors.push(`${formatPath(['compositions', cid, 'layers', i, 'composition'])}: precomp cycle ${[...stack, cid, l.composition].join(' -> ')}`);
      } else visit(l.composition, [...stack, cid]);
    });
    state[cid] = 'done';
  };
  Object.keys(comps).forEach((c) => visit(c, []));
}

function checkGradient(g, p, errors) {
  const [mine, other] = g.gradient === 'linear' ? [['start', 'end'], ['center', 'radius']] : [['center', 'radius'], ['start', 'end']];
  for (const k of other) {
    if (g[k] !== undefined) errors.push(`${p(k)}: only for ${g.gradient === 'linear' ? 'radial' : 'linear'} gradients (a ${g.gradient} one uses ${mine.join(' and ')})`);
  }
  g.stops.forEach((st, j) => {
    const vals = isAnimated(st.at) ? st.at.keyframes.map((k) => k.v) : isExpr(st.at) ? [] : [st.at];
    if (vals.some((v) => v < 0 || v > 100)) errors.push(`${p('stops', j, 'at')}: must be 0 to 100 (percent along the gradient)`);
  });
}

function check3d(l, p, assets, errors) {
  const need = (path, id, type, extra) => {
    const a = assets[id];
    if (!a) errors.push(`${p(...path)}: unknown asset "${id}"`);
    else if (a.type !== type) errors.push(`${p(...path)}: asset "${id}" is a ${a.type}, needs a ${type}`);
    else if (extra && !extra.test(a.src)) errors.push(`${p(...path)}: asset "${id}" must be an .svg file`);
  };
  const ids = new Map();
  l.objects.forEach((o, j) => {
    if (ids.has(o.id)) errors.push(`${p('objects', j, 'id')}: duplicate object id "${o.id}"`);
    else ids.set(o.id, o);
  });
  l.objects.forEach((o, j) => {
    if (o.parent !== undefined) {
      if (!ids.has(o.parent)) errors.push(`${p('objects', j, 'parent')}: unknown object "${o.parent}"`);
      else {
        const seen = new Set([o.id]);
        for (let cur = ids.get(o.parent); cur; cur = ids.get(cur.parent)) {
          if (seen.has(cur.id)) { errors.push(`${p('objects', j, 'parent')}: parent cycle through "${cur.id}"`); break; }
          seen.add(cur.id);
        }
      }
    }
    const g = o.geometry;
    if (g?.type === 'model') need(['objects', j, 'geometry', 'asset'], g.asset, 'model');
    if (g?.type === 'svg') need(['objects', j, 'geometry', 'asset'], g.asset, 'image', /\.svg$/i);
    if (g?.type === 'text' && g.font !== undefined) need(['objects', j, 'geometry', 'font'], g.font, 'font');
    if (o.material?.map !== undefined) need(['objects', j, 'material', 'map'], o.material.map, 'image');
  });
  if (l.environment?.map !== undefined) need(['environment', 'map'], l.environment.map, 'hdr');
}

// Keyframes use layer time (comp frame - startOffset). Warn when a property's
// keyframes all sit outside the time the layer is visible: a common slip is
// writing comp frames on a layer that has a startOffset.
function keyframeWarnings(scene) {
  const warnings = [];
  for (const [cid, comp] of Object.entries(scene.compositions)) {
    comp.layers.forEach((l, i) => {
      const lo = (l.in ?? 0) - (l.startOffset ?? 0);
      const hi = (l.out ?? comp.duration) - (l.startOffset ?? 0);
      const walk = (node, path) => {
        if (Array.isArray(node)) return node.forEach((x, j) => walk(x, [...path, j]));
        if (!node || typeof node !== 'object') return;
        if (isAnimated(node)) {
          const first = node.keyframes[0].t, last = node.keyframes[node.keyframes.length - 1].t;
          if (node.keyframes.length > 1 && (last <= lo || first >= hi)) {
            const so = l.startOffset ?? 0;
            warnings.push(`${formatPath(path)}: keyframes at t=${first}..${last} never play; this layer's time runs ${lo}..${hi}`
              + (so ? ` (keyframe t is comp frame minus startOffset ${so})` : ''));
          }
          return;
        }
        for (const [k, v] of Object.entries(node)) walk(v, [...path, k]);
      };
      walk(l, ['compositions', cid, 'layers', i]);
    });
  }
  return warnings;
}

/** @returns {{ok: boolean, errors: string[], warnings: string[], scene: object|null}} scene has defaults filled when ok. */
/**
 * Checks a scene and fills its defaults. With `baseDir` (the scene file's folder) plugin files are read too,
 * so each plugin effect's params are checked against the plugin's declarations.
 */
export function validateScene(raw, { baseDir, controls } = {}) {
  // Templates: fill { "control": name } and {{name}} with the given values or the defaults first.
  const filled = resolveControls(raw, controls);
  if (filled.errors.length) return { ok: false, errors: filled.errors, warnings: [], scene: null };
  raw = filled.scene;
  const parsed = sceneSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = [...new Set(parsed.error.issues.flatMap((i) => flattenIssue(i)))];
    return { ok: false, errors, warnings: [], scene: null };
  }
  const errors = [];
  checkKeyframes(parsed.data, [], errors);
  checkReferences(parsed.data, errors);
  checkPluginRefs(parsed.data, errors);
  if (!errors.length && baseDir !== undefined) checkScenePlugins(parsed.data, baseDir, errors, formatPath);
  if (errors.length) return { ok: false, errors, warnings: [], scene: null };
  return { ok: true, errors: [], warnings: keyframeWarnings(parsed.data), scene: fillDefaults(parsed.data) };
}

function checkPluginRefs(scene, errors) {
  const assets = scene.assets ?? {};
  for (const [cid, comp] of Object.entries(scene.compositions)) {
    comp.layers.forEach((l, i) => (l.effects ?? []).forEach((e, j) => {
      if (e.type !== 'plugin') return;
      const at = formatPath(['compositions', cid, 'layers', i, 'effects', j, 'plugin']);
      const a = assets[e.plugin];
      if (!a) errors.push(`${at}: unknown asset "${e.plugin}"`);
      else if (a.type !== 'effect') errors.push(`${at}: asset "${e.plugin}" is a ${a.type}, needs an effect`);
    }));
  }
}

export function sceneJsonSchema() {
  return z.toJSONSchema(sceneSchema, { unrepresentable: 'any', reused: 'ref' });
}
