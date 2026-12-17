// Effect plugins: a JSON file with named parameters and a GLSL function `vec4 effect(vec2 uv)` that runs on the GPU
// for every pixel of a layer. Plugins carry no JavaScript, so any scene may load them. Shared by validation (Node)
// and the renderer (which gets the parsed definition through the asset manifest).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isAnimated, isExpr, isHexColor } from './interpolate.js';

/** Names the shader wrapper defines itself (plus GLSL words a parameter cannot be called). */
export const RESERVED = new Set(['src', 'uv', 'resolution', 'time', 'scale', 'o', 'pixel', 'effect', 'main',
  'float', 'int', 'bool', 'vec2', 'vec3', 'vec4', 'mat2', 'mat3', 'mat4', 'sampler2D', 'in', 'out', 'inout', 'uniform',
  'const', 'if', 'else', 'for', 'while', 'do', 'return', 'break', 'continue', 'discard', 'true', 'false', 'void', 'struct', 'precision']);
const TYPES = ['number', 'color', 'vec2', 'choice'];
const MAX_SHADER = 64 * 1024;

/** Reads and checks a plugin file. @returns {{ def?: object, errors: string[] }} (errors start with the file name) */
export function readPlugin(file, label = file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { return { errors: [`${label}: cannot read file (${e.code ?? e.message})`] }; }
  let def;
  try { def = JSON.parse(text); } catch (e) { return { errors: [`${label}: invalid JSON: ${e.message}`] }; }
  const errors = checkPluginDef(def).map((m) => `${label}: ${m}`);
  return errors.length ? { errors } : { def, errors };
}

/** Problems with a plugin definition (an empty list when it is fine). */
export function checkPluginDef(def) {
  const errors = [];
  if (!def || typeof def !== 'object' || Array.isArray(def)) return ['a plugin is a JSON object with "params" and "shader"'];
  if (typeof def.shader !== 'string' || !def.shader.trim()) errors.push('shader: missing GLSL source');
  else {
    if (def.shader.length > MAX_SHADER) errors.push(`shader: longer than ${MAX_SHADER} characters`);
    if (!/vec4\s+effect\s*\(\s*vec2\s+\w+\s*\)/.test(def.shader)) errors.push('shader must define vec4 effect(vec2 uv), returning the straight (not premultiplied) color');
    if (/^\s*#\s*(version|extension)/m.test(def.shader)) errors.push('shader: leave out #version and #extension lines (the wrapper adds them)');
  }
  const params = def.params ?? {};
  if (typeof params !== 'object' || Array.isArray(params)) { errors.push('params: an object of { name: { type, default, ... } }'); return errors; }
  for (const [name, p] of Object.entries(params)) {
    const at = `params.${/^\w+$/.test(name) ? name : JSON.stringify(name)}`;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || name.startsWith('gl_')) { errors.push(`${at}: not a valid name (letters, digits and _; not starting with a digit or gl_)`); continue; }
    if (RESERVED.has(name)) { errors.push(`${at}: "${name}" is reserved; pick another name`); continue; }
    if (!p || typeof p !== 'object') { errors.push(`${at}: expected { "type": ..., "default": ... }`); continue; }
    if (!TYPES.includes(p.type)) { errors.push(`${at}.type: one of ${TYPES.join(', ')}`); continue; }
    if (p.type === 'choice' && (!Array.isArray(p.options) || !p.options.length || !p.options.every((o) => typeof o === 'string'))) errors.push(`${at}.options: a list of strings (the shader sees the index as a float)`);
    const bad = valueProblem(p, p.default);
    if (bad) errors.push(`${at}.default: ${bad}`);
  }
  return errors;
}

/** Why `v` is not a valid static value for parameter `p`, or null. */
function valueProblem(p, v) {
  switch (p.type) {
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'expected a number';
      if (p.min !== undefined && v < p.min) return `${v} is below the minimum ${p.min}`;
      if (p.max !== undefined && v > p.max) return `${v} is above the maximum ${p.max}`;
      return null;
    case 'color': return isHexColor(v) ? null : 'expected a color like "#ff8800"';
    case 'vec2': return Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? null : 'expected [x, y]';
    case 'choice': return p.options?.includes(v) ? null : `expected one of ${(p.options ?? []).map((o) => JSON.stringify(o)).join(', ')}`;
    default: return 'unknown type';
  }
}

/** Problems with an effect's `params` for plugin `def`; `path` names the params object. */
export function checkParams(def, params = {}, path, pluginId) {
  const errors = [];
  const declared = def.params ?? {};
  for (const [name, v] of Object.entries(params)) {
    const p = declared[name];
    if (!p) { errors.push(`${path}.${name}: "${pluginId}" has no parameter "${name}" (it has: ${Object.keys(declared).join(', ') || 'none'})`); continue; }
    if (p.type === 'choice' && (isAnimated(v) || isExpr(v))) { errors.push(`${path}.${name}: a choice cannot be animated`); continue; }
    if (isExpr(v)) continue; // checked by the expression checker, evaluated at render
    const values = isAnimated(v) ? v.keyframes.map((k, i) => [k.v, `.keyframes[${i}].v`]) : [[v, '']];
    for (const [x, suffix] of values) {
      const bad = valueProblem(p, x);
      if (bad) errors.push(`${path}.${name}${suffix}: ${bad}`);
    }
  }
  return errors;
}

/** Reads every plugin asset of a scene and checks each plugin effect's params. Pushes onto `errors`. */
export function checkScenePlugins(scene, baseDir, errors, formatPath) {
  const defs = new Map();
  for (const [id, a] of Object.entries(scene.assets ?? {})) {
    if (a.type !== 'effect') continue;
    const r = readPlugin(resolve(baseDir, a.src), a.src);
    errors.push(...r.errors);
    if (r.def) defs.set(id, r.def);
  }
  for (const [cid, comp] of Object.entries(scene.compositions)) {
    comp.layers.forEach((l, i) => (l.effects ?? []).forEach((e, j) => {
      if (e.type !== 'plugin' || !defs.has(e.plugin)) return;
      errors.push(...checkParams(defs.get(e.plugin), e.params, formatPath(['compositions', cid, 'layers', i, 'effects', j, 'params']), e.plugin));
    }));
  }
}
