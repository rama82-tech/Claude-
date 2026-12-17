// Text animators: per-character (or word, or line) offsets on a text layer.
//
// An animator has a selector that says how strongly each unit is affected
// (0..1), and properties applied in proportion: position offset, scale,
// rotation, opacity, color, tracking, blur.
//   range:   start/end/offset in percent of the units, with a falloff shape.
//   stagger: time-based; unit i starts `delay` frames after unit i-1 and
//            eases over `duration` frames. The simple way to "type on" text.
// No selector: every unit gets the full amount.
//
// Shared by Node and the browser renderer: no Node or DOM APIs.
import { valueAt, easeFn } from './interpolate.js';

/**
 * Splits text into units. Returns, per character, its unit index (-1 for
 * whitespace when counting characters or words), and the unit count.
 */
export function unitsOf(text, based = 'chars') {
  const of = new Array(text.length).fill(-1);
  let n = 0;
  if (based === 'lines') {
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\n') { n++; continue; }
      of[i] = n;
    }
    return { of, count: text.length ? n + 1 : 0 };
  }
  let inWord = false;
  for (let i = 0; i < text.length; i++) {
    if (/\s/.test(text[i])) { inWord = false; continue; }
    if (based === 'words') {
      if (!inWord) { inWord = true; n++; }
      of[i] = n - 1;
    } else of[i] = n++;
  }
  return { of, count: n };
}

// Deterministic shuffle for order "random".
function permutation(n, seed) {
  const p = Array.from({ length: n }, (_, i) => i);
  let s = (seed * 2654435761 + 1013904223) >>> 0;
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x6d2b79f5 >>> 0) / 4294967296);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p;
}

/** The unit's position in the selector's order. */
function ordered(u, n, order, seed) {
  switch (order) {
    case 'reverse': return n - 1 - u;
    case 'center': return Math.abs(u - (n - 1) / 2);
    case 'edges': return (n - 1) / 2 - Math.abs(u - (n - 1) / 2);
    case 'random': return permutation(n, seed ?? 0)[u];
    default: return u;
  }
}

function rangeAmount(r, u, n, lt) {
  const off = valueAt(r.offset, lt);
  let s = valueAt(r.start, lt) + off, e = valueAt(r.end, lt) + off;
  if (s > e) [s, e] = [e, s];
  const k = ordered(u, n, r.order, r.seed);
  const lo = (k / n) * 100, hi = ((k + 1) / n) * 100;
  if (r.shape === 'square') return Math.max(0, Math.min(hi, e) - Math.max(lo, s)) / (hi - lo);
  const c = (lo + hi) / 2;
  const t = e === s ? (c < s ? -Infinity : Infinity) : (c - s) / (e - s);
  const inside = t >= 0 && t <= 1;
  switch (r.shape) {
    case 'rampUp': return Math.max(0, Math.min(1, t));
    case 'rampDown': return 1 - Math.max(0, Math.min(1, t));
    case 'triangle': return inside ? 1 - Math.abs(2 * t - 1) : 0;
    case 'round': return inside ? Math.sqrt(1 - (2 * t - 1) ** 2) : 0;
    case 'smooth': { if (!inside) return 0; const x = 1 - Math.abs(2 * t - 1); return x * x * (3 - 2 * x); }
  }
  return 0;
}

/** When unit k (in stagger order) starts, in layer frames. */
const staggerStart = (s, k) => s.from + k * s.delay;

function staggerAmount(s, u, n, lt) {
  const k = ordered(u, n, s.order, s.seed);
  const p = Math.max(0, Math.min(1, (lt - staggerStart(s, k)) / s.duration));
  const e = easeFn(s.ease)(p);
  return s.direction === 'out' ? e : 1 - e;
}

/** How strongly animator `A` affects unit u of n at layer frame lt (amount included). */
export function selection(A, u, n, lt) {
  const amount = valueAt(A.amount, lt) / 100;
  if (A.stagger) return staggerAmount(A.stagger, u, n, lt) * amount;
  if (A.range) return rangeAmount(A.range, u, n, lt) * amount;
  return amount;
}

/** Layer frames [a, b] during which a stagger selector changes, for n units. */
export function staggerWindow(s, n) {
  let last = 0;
  for (let u = 0; u < n; u++) last = Math.max(last, ordered(u, n, s.order, s.seed));
  return [s.from, staggerStart(s, last) + s.duration];
}

/** Fills an animator's optional fields (defaults.js calls this). */
export function fillAnimator(A) {
  A.based ??= 'chars';
  A.amount ??= 100;
  if (A.range) {
    A.range.start ??= 0;
    A.range.end ??= 100;
    A.range.offset ??= 0;
    A.range.shape ??= 'square';
    A.range.order ??= 'forward';
  }
  if (A.stagger) {
    A.stagger.from ??= 0;
    A.stagger.delay ??= 2;
    A.stagger.order ??= 'forward';
    A.stagger.ease ??= 'easeOut';
    A.stagger.direction ??= 'in';
  }
  return A;
}

/**
 * The combined effect of all animators on each unit, at layer frame lt.
 * Returns one entry per character: {dx, dy, sx, sy, rot, alpha, colors, track, blur};
 * colors lists [color, amount] pairs to blend over the fill in order, and
 * track is extra space after the character.
 */
export function unitStyles(animators, text, lt) {
  const cache = new Map();
  const units = (based) => cache.get(based) ?? cache.set(based, unitsOf(text, based)).get(based);
  const perChar = Array.from({ length: text.length }, () => ({ dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 1, colors: [], track: 0, blur: 0 }));
  for (const A of animators) {
    const { of, count } = units(A.based);
    const props = {
      position: A.position !== undefined ? valueAt(A.position, lt) : null,
      scale: A.scale !== undefined ? valueAt(A.scale, lt) : null,
      rotation: A.rotation !== undefined ? valueAt(A.rotation, lt) : 0,
      opacity: A.opacity !== undefined ? valueAt(A.opacity, lt) : null,
      color: A.color !== undefined ? valueAt(A.color, lt) : null,
      tracking: A.tracking !== undefined ? valueAt(A.tracking, lt) : 0,
      blur: A.blur !== undefined ? valueAt(A.blur, lt) : 0,
    };
    const sel = Array.from({ length: count }, (_, u) => selection(A, u, count, lt));
    for (let i = 0; i < text.length; i++) {
      const u = of[i];
      if (u < 0) continue;
      const s = sel[u], c = perChar[i];
      if (s === 0) continue;
      if (props.position) { c.dx += props.position[0] * s; c.dy += props.position[1] * s; }
      if (props.scale) { c.sx *= 1 + (props.scale[0] / 100 - 1) * s; c.sy *= 1 + (props.scale[1] / 100 - 1) * s; }
      c.rot += props.rotation * s;
      if (props.opacity !== null) c.alpha *= 1 + (Math.max(0, Math.min(100, props.opacity)) / 100 - 1) * Math.min(1, Math.max(0, s));
      if (props.color !== null) c.colors.push([props.color, Math.min(1, Math.max(0, s))]);
      c.track += props.tracking * s;
      c.blur += props.blur * Math.abs(s);
    }
  }
  return perChar;
}
