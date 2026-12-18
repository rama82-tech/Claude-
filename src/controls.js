// Templates: a scene declares named controls (text, colour, number, image, choice, switch) and uses them anywhere a
// value goes, as { "control": "title" } or inside text as "{{title}}". Rendering fills them from --set values or the
// defaults, so one scene file becomes a reusable motion-graphics template.
import { isHexColor } from './interpolate.js';

export const CONTROL_TYPES = ['text', 'color', 'number', 'image', 'choice', 'switch'];

/** Why `v` is not a valid value for control `c`, or null. */
function problem(c, v) {
  switch (c.type) {
    case 'text': return typeof v === 'string' ? null : 'expected text';
    case 'color': return isHexColor(v) ? null : 'expected a color like "#ff8800"';
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'expected a number';
      if (c.min !== undefined && v < c.min) return `${v} is below the minimum ${c.min}`;
      if (c.max !== undefined && v > c.max) return `${v} is above the maximum ${c.max}`;
      return null;
    case 'image': return typeof v === 'string' && v ? null : 'expected an image file path';
    case 'choice': return c.options?.includes(v) ? null : `expected one of ${(c.options ?? []).map((o) => JSON.stringify(o)).join(', ')}`;
    case 'switch': return typeof v === 'boolean' ? null : 'expected true or false';
    default: return `unknown control type (one of ${CONTROL_TYPES.join(', ')})`;
  }
}

/** Reads a command-line string as a value for control `c`. */
export function coerce(c, raw) {
  if (typeof raw !== 'string') return raw;
  if (c?.type === 'number') return raw.trim() === '' ? NaN : Number(raw);
  if (c?.type === 'switch') return raw === 'true' ? true : raw === 'false' ? false : raw;
  return raw;
}

/** "name=value" strings to an object (values stay strings until checked against the control). */
export function parseSets(pairs = []) {
  const out = {};
  for (const p of pairs) {
    const i = p.indexOf('=');
    if (i < 1) throw new Error(`--set expects name=value, got "${p}"`);
    out[p.slice(0, i)] = p.slice(i + 1);
  }
  return out;
}

const isRef = (v) => v && typeof v === 'object' && !Array.isArray(v) && typeof v.control === 'string' && Object.keys(v).length === 1;

/**
 * Fills a scene's controls. Returns a copy where every { control } is its value and "{{name}}" in strings is replaced.
 * @returns {{ scene: object, errors: string[], values: object }}
 */
export function resolveControls(raw, given = {}) {
  const errors = [];
  if (!raw || typeof raw !== 'object') return { scene: raw, errors, values: {} };
  const defs = raw.controls ?? {};
  if (typeof defs !== 'object' || Array.isArray(defs)) return { scene: raw, errors: ['controls: an object of { name: { type, default } }'], values: {} };
  const values = {};
  for (const [name, c] of Object.entries(defs)) {
    if (!/^[A-Za-z_][\w-]*$/.test(name)) { errors.push(`controls.${name}: names use letters, digits, _ and -`); continue; }
    if (!c || typeof c !== 'object') { errors.push(`controls.${name}: expected { "type": ..., "default": ... }`); continue; }
    if (!CONTROL_TYPES.includes(c.type)) { errors.push(`controls.${name}.type: one of ${CONTROL_TYPES.join(', ')}`); continue; }
    if (c.type === 'choice' && (!Array.isArray(c.options) || !c.options.length)) { errors.push(`controls.${name}.options: a list of choices`); continue; }
    const bad = problem(c, c.default);
    if (bad) { errors.push(`controls.${name}.default: ${bad}`); continue; }
    values[name] = c.default;
  }
  for (const [name, v] of Object.entries(given)) {
    const c = defs[name];
    if (!c) { errors.push(`--set ${name}: this scene has no control "${name}" (it has: ${Object.keys(defs).join(', ') || 'none'})`); continue; }
    const val = coerce(c, v);
    const bad = problem(c, val);
    if (bad) errors.push(`--set ${name}: ${bad}`); else values[name] = val;
  }
  const hasControls = raw.controls !== undefined;
  const used = new Set();
  const walk = (v, path) => {
    if (isRef(v)) {
      const name = v.control;
      if (!(name in defs)) { errors.push(`${path}: unknown control "${name}"`); return v; }
      used.add(name);
      return values[name];
    }
    if (typeof v === 'string' && hasControls && v.includes('{{')) { // only templates fill {{...}}; other text keeps it
      return v.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (m, name) => {
        if (!(name in defs)) { errors.push(`${path}: unknown control "{{${name}}}"`); return m; }
        if (!['text', 'number', 'choice'].includes(defs[name].type)) { errors.push(`${path}: {{${name}}} is a ${defs[name].type}; use { "control": "${name}" } as the whole value`); return m; }
        used.add(name);
        return String(values[name]);
      });
    }
    if (Array.isArray(v)) return v.map((x, i) => walk(x, `${path}[${i}]`));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, path ? `${path}.${k}` : k)]));
    return v;
  };
  const { controls, ...rest } = raw;
  const scene = walk(rest, '');
  if (controls !== undefined) scene.controls = controls;
  return { scene, errors, values };
}

/** A readable list of a scene's controls, for `strata template`. */
export function describeControls(raw) {
  return Object.entries(raw.controls ?? {}).map(([name, c]) => {
    const range = c.type === 'number' && (c.min !== undefined || c.max !== undefined) ? ` (${c.min ?? ''}–${c.max ?? ''})` : '';
    const opts = c.type === 'choice' ? ` (${(c.options ?? []).join(' | ')})` : '';
    return `${name}  ${c.type}${range}${opts}  default ${JSON.stringify(c.default)}${c.label ? `  — ${c.label}` : ''}`;
  });
}
