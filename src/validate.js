// Scene validation: zod structure check, then reference / keyframe checks,
// then default filling. Every error is "<json.path>: <message>".
import { z } from 'zod';
import { sceneSchema } from './schema.js';
import { isAnimated, isHexColor } from './interpolate.js';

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

const CONTENT_BOX = new Set(['solid', 'image', 'video', 'precomp']);

function fillDefaults(scene) {
  const s = structuredClone(scene);
  s.assets ??= {};
  for (const comp of Object.values(s.compositions)) {
    for (const l of comp.layers) {
      l.in ??= 0;
      l.out ??= comp.duration;
      l.startOffset ??= 0;
      l.visible ??= true;
      l.blendMode ??= 'normal';
      l.effects ??= [];
      l.masks ??= [];
      const t = (l.transform ??= {});
      // null anchor = "center of the content box" (resolved at render time, when image sizes are known).
      t.anchor ??= CONTENT_BOX.has(l.type) ? null : [0, 0];
      // A parented layer starts on its parent's origin; a free layer at the comp center.
      t.position ??= l.parent !== undefined ? [0, 0] : [comp.width / 2, comp.height / 2];
      t.scale ??= [100, 100];
      t.rotation ??= 0;
      t.opacity ??= 100;
      if (l.type === 'text') {
        l.fontFamily ??= 'sans-serif';
        l.fontSize ??= 64;
        l.fontWeight ??= 400;
        l.fontStyle ??= 'normal';
        l.color ??= '#ffffff';
        l.align ??= 'center';
        l.tracking ??= 0;
        l.lineHeight ??= 1.2;
        l.reveal ??= 100;
      }
      if (l.type === 'solid') l.size ??= [comp.width, comp.height];
    }
  }
  return s;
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
export function validateScene(raw) {
  const parsed = sceneSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = [...new Set(parsed.error.issues.flatMap((i) => flattenIssue(i)))];
    return { ok: false, errors, warnings: [], scene: null };
  }
  const errors = [];
  checkKeyframes(parsed.data, [], errors);
  checkReferences(parsed.data, errors);
  if (errors.length) return { ok: false, errors, warnings: [], scene: null };
  return { ok: true, errors: [], warnings: keyframeWarnings(parsed.data), scene: fillDefaults(parsed.data) };
}

export function sceneJsonSchema() {
  return z.toJSONSchema(sceneSchema, { unrepresentable: 'any' });
}
