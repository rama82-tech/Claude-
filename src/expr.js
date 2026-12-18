// Expressions: a small formula language for animated values.
//
// Any animatable property may be {expr: "...", value?, keyframes?}. The
// formula sees `value` (the keyframed or plain value), `time`, `frame`, other
// layers, and a fixed library (wiggle, loopOut, linear, random, ...).
//
// It is parsed and evaluated here, never handed to JavaScript's eval: a scene
// file can only call the functions listed in this file, and the result is the
// same on every render (random numbers and noise are seeded).
//
// Shared by Node (validation) and the browser renderer: no Node or DOM APIs.
import { isExpr, isAnimated, attachExpr, valueAt, keyValueAt, baseValue, easeFn, lerp, toHex, isHexColor } from './interpolate.js';
import { layerMatrix, multiply, apply, transformAt } from './transform.js';

// ---- lexer -----------------------------------------------------------------

const PUNCT = ['===', '!==', '==', '!=', '<=', '>=', '&&', '||', '(', ')', '[', ']', ',', '.', '?', ':', ';', '+', '-', '*', '/', '%', '!', '<', '>', '='];
const KEYWORDS = new Set(['let', 'const', 'var', 'true', 'false']);

class ExprError extends Error {}

function lex(src) {
  const out = [];
  let i = 0, nl = false;
  const push = (t) => { t.nl = nl; nl = false; out.push(t); };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { nl = true; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) throw new ExprError(`unclosed comment at ${i}`);
      i = end + 2;
      continue;
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) { push({ k: 'num', v: Number(num[0]), at: i }); i += num[0].length; continue; }
    if (c === '"' || c === "'") {
      let s = '', j = i + 1;
      for (; j < src.length && src[j] !== c; j++) {
        if (src[j] === '\\') {
          const n = src[++j];
          s += n === 'n' ? '\n' : n === 't' ? '\t' : n;
        } else s += src[j];
      }
      if (j >= src.length) throw new ExprError(`unclosed string at ${i}`);
      push({ k: 'str', v: s, at: i });
      i = j + 1;
      continue;
    }
    const id = /^[A-Za-z_$][\w$]*/.exec(src.slice(i));
    if (id) { push({ k: KEYWORDS.has(id[0]) ? id[0] : 'id', v: id[0], at: i }); i += id[0].length; continue; }
    const p = PUNCT.find((q) => src.startsWith(q, i));
    if (!p) throw new ExprError(`unexpected "${c}" at ${i}`);
    push({ k: p, at: i });
    i += p.length;
  }
  push({ k: 'end', at: src.length });
  return out;
}

// ---- parser (precedence climbing) -------------------------------------------

const BINARY = {
  '||': 1, '&&': 2, '==': 3, '!=': 3, '===': 3, '!==': 3,
  '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6,
};

/** Parses an expression program; throws ExprError with a position on bad syntax. */
export function parseExpr(src) {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const expect = (k) => {
    const t = next();
    if (t.k !== k) throw new ExprError(`expected "${k}" at ${t.at}, found ${t.k === 'end' ? 'end of expression' : `"${t.v ?? t.k}"`}`);
    return t;
  };

  function primary() {
    const t = next();
    switch (t.k) {
      case 'num': case 'str': return { k: 'lit', v: t.v };
      case 'true': case 'false': return { k: 'lit', v: t.k === 'true' };
      case 'id': return { k: 'id', name: t.v, at: t.at };
      case '(': { const e = expr(); expect(')'); return e; }
      case '[': {
        const items = [];
        if (peek().k !== ']') do items.push(expr()); while (peek().k === ',' && next());
        expect(']');
        return { k: 'arr', items };
      }
      case '-': case '+': case '!': return { k: 'un', op: t.k, a: postfix(primary()) };
      default: throw new ExprError(`unexpected ${t.k === 'end' ? 'end of expression' : `"${t.v ?? t.k}"`} at ${t.at}`);
    }
  }
  function postfix(e) {
    for (;;) {
      const t = peek();
      if (t.k === '.') { next(); const n = expect('id'); e = { k: 'mem', obj: e, name: n.v, at: n.at }; }
      // A "[" or "(" that starts a new line starts a new statement, not an index or call.
      else if ((t.k === '[' || t.k === '(') && t.nl) return e;
      else if (t.k === '[') { next(); const i = expr(); expect(']'); e = { k: 'idx', obj: e, index: i }; }
      else if (t.k === '(') {
        next();
        const args = [];
        if (peek().k !== ')') do args.push(expr()); while (peek().k === ',' && next());
        expect(')');
        e = { k: 'call', fn: e, args, at: t.at };
      } else return e;
    }
  }
  function binary(min) {
    let a = postfix(primary());
    for (;;) {
      const op = peek().k;
      const prec = BINARY[op];
      if (!prec || prec < min) return a;
      next();
      a = { k: 'bin', op, a, b: binary(prec + 1) };
    }
  }
  function expr() {
    const c = binary(1);
    if (peek().k !== '?') return c;
    next();
    const a = expr();
    expect(':');
    return { k: 'cond', c, a, b: expr() };
  }

  const stmts = [];
  while (peek().k !== 'end') {
    if (peek().k === ';') { next(); continue; }
    const t = peek();
    if (t.k === 'let' || t.k === 'const' || t.k === 'var' || (t.k === 'id' && toks[p + 1].k === '=')) {
      if (t.k !== 'id') next();
      const name = expect('id').v;
      expect('=');
      stmts.push({ k: 'let', name, e: expr() });
    } else stmts.push({ k: 'expr', e: expr() });
  }
  if (!stmts.length || stmts[stmts.length - 1].k !== 'expr') {
    throw new ExprError('the expression must end with a value (e.g. "value + [0, 10]")');
  }
  return stmts;
}

// ---- values and operators ------------------------------------------------------

const isNum = (x) => typeof x === 'number';
const isVec = Array.isArray;
const show = (x) => (isVec(x) ? `[${x.join(', ')}]` : typeof x === 'string' ? JSON.stringify(x) : typeof x === 'object' && x ? 'object' : String(x));

function arith(op, a, b) {
  if (op === '+' && (typeof a === 'string' || typeof b === 'string')) return text(a) + text(b);
  if (isNum(a) && isNum(b)) {
    switch (op) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a * b;
      case '/': return a / b;
      case '%': return a % b;
    }
  }
  if (isVec(a) && isVec(b)) {
    if (op === '+' || op === '-') return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => arith(op, a[i] ?? 0, b[i] ?? 0));
    if (a.length === b.length) return a.map((x, i) => arith(op, x, b[i]));
  }
  if (isVec(a) && isNum(b)) return a.map((x) => arith(op, x, b));
  if (isNum(a) && isVec(b) && (op === '*' || op === '+')) return b.map((x) => arith(op, a, x));
  throw new ExprError(`cannot use "${op}" on ${show(a)} and ${show(b)}`);
}
const text = (x) => (isVec(x) ? x.map(text).join(',') : isNum(x) ? String(+x.toFixed(6)) : String(x));
const same = (a, b) => (typeof a === 'object' || typeof b === 'object' ? JSON.stringify(a) === JSON.stringify(b) : a === b);

function compare(op, a, b) {
  if (!((isNum(a) && isNum(b)) || (typeof a === 'string' && typeof b === 'string'))) throw new ExprError(`cannot compare ${show(a)} ${op} ${show(b)}`);
  return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b;
}

/** Applies a number function to a number or to each component of a vector. */
const each = (f) => (x, ...rest) => (isVec(x) ? x.map((v) => f(v, ...rest)) : f(x, ...rest));

// ---- seeded randomness ----------------------------------------------------------

function hash(...parts) {
  const s = parts.join('\u0001');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  // murmur3 finalizer: every input bit affects every output bit
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth 1D noise in [-1, 1]: random values on whole numbers, joined by Catmull-Rom curves. */
export function noise1(x, seed = 0) {
  const i = Math.floor(x), f = x - i;
  const v = (k) => hash(seed, i + k) * 2 - 1;
  const p0 = v(-1), p1 = v(0), p2 = v(1), p3 = v(2);
  const r = p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
  return Math.max(-1, Math.min(1, r));
}

// ---- library ------------------------------------------------------------------

const MATH = {
  PI: Math.PI, E: Math.E,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
  sqrt: each(Math.sqrt), abs: each(Math.abs), floor: each(Math.floor), ceil: each(Math.ceil), sign: each(Math.sign),
  round: each((x, d = 0) => { const k = 10 ** d; return Math.round(x * k) / k; }),
  exp: Math.exp, log: Math.log, pow: Math.pow, hypot: Math.hypot,
  min: (...a) => Math.min(...a.flat()), max: (...a) => Math.max(...a.flat()),
};

function lerpAny(a, b, u) {
  if (isNum(a) && isNum(b)) return a + (b - a) * u;
  if (isVec(a) && isVec(b) && a.length === b.length) return a.map((x, i) => lerpAny(x, b[i], u));
  if (isHexColor(a) && isHexColor(b)) return lerp(a, b, u);
  throw new ExprError(`cannot blend ${show(a)} and ${show(b)}`);
}

/** linear(t, tMin, tMax, v1, v2) or linear(t, v1, v2) with t in 0..1, through an easing curve. */
const mapper = (curve) => (t, ...r) => {
  let [t0, t1, v1, v2] = r.length >= 4 ? r : [0, 1, ...r];
  if (r.length !== 2 && r.length !== 4) throw new ExprError('expects (t, tMin, tMax, from, to) or (t, from, to)');
  if (t1 < t0) { [t0, t1, v1, v2] = [t1, t0, v2, v1]; }
  const u = t1 === t0 ? (t >= t1 ? 1 : 0) : Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
  return lerpAny(v1, v2, curve(u));
};

function hsl(h, s, l, a = 1) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const f = (n) => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return toHex([f(0) * 255, f(8) * 255, f(4) * 255, a]);
}

const METHODS = {
  number: { toFixed: (x) => (d = 0) => x.toFixed(d) },
  string: {
    length: (s) => s.length,
    toUpperCase: (s) => () => s.toUpperCase(),
    toLowerCase: (s) => () => s.toLowerCase(),
    slice: (s) => (a, b) => s.slice(a, b),
    padStart: (s) => (n, c = ' ') => s.padStart(n, c),
    padEnd: (s) => (n, c = ' ') => s.padEnd(n, c),
  },
  array: { length: (a) => a.length },
};

/** Names every expression can use (also checked at validation time). */
export const GLOBALS = [
  'value', 'time', 'frame', 'fps', 'index', 'inPoint', 'outPoint', 'layerTime', 'comp', 'thisLayer', 'layer', 'Math',
  ...Object.keys(MATH),
  'clamp', 'mix', 'linear', 'ease', 'easeIn', 'easeOut', 'random', 'noise', 'wiggle', 'loopOut', 'loopIn', 'valueAtTime',
  'length', 'normalize', 'dot', 'hsl', 'rgb', 'fixed', 'pad', 'String', 'Number',
];
const GLOBAL_SET = new Set(GLOBALS);

/** Throws ExprError for bad syntax or unknown names. */
export function checkExpr(src) {
  const prog = parseExpr(src);
  const known = new Set(GLOBAL_SET);
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.k === 'id' && !known.has(n.name)) throw new ExprError(`unknown name "${n.name}" at ${n.at}`);
    if (n.k === 'mem') return walk(n.obj);
    for (const v of Object.values(n)) if (typeof v === 'object') Array.isArray(v) ? v.forEach(walk) : walk(v);
  };
  for (const s of prog) {
    walk(s.e);
    if (s.k === 'let') known.add(s.name);
  }
  return prog;
}

// ---- evaluation -----------------------------------------------------------------

function evaluate(n, scope) {
  switch (n.k) {
    case 'lit': return n.v;
    case 'id': {
      if (n.name in scope.locals) return scope.locals[n.name];
      const g = scope.globals;
      if (Object.hasOwn(g, n.name)) return typeof g[n.name] === 'function' && LAZY.has(n.name) ? g[n.name]() : g[n.name];
      throw new ExprError(`unknown name "${n.name}"`);
    }
    case 'arr': return n.items.map((e) => evaluate(e, scope));
    case 'un': {
      const a = evaluate(n.a, scope);
      if (n.op === '!') return !a;
      return n.op === '-' ? arith('*', a, -1) : a;
    }
    case 'bin': {
      if (n.op === '&&') return evaluate(n.a, scope) && evaluate(n.b, scope);
      if (n.op === '||') return evaluate(n.a, scope) || evaluate(n.b, scope);
      const a = evaluate(n.a, scope), b = evaluate(n.b, scope);
      if (n.op === '==' || n.op === '===') return same(a, b);
      if (n.op === '!=' || n.op === '!==') return !same(a, b);
      if (BINARY[n.op] === 4) return compare(n.op, a, b);
      return arith(n.op, a, b);
    }
    case 'cond': return evaluate(n.c, scope) ? evaluate(n.a, scope) : evaluate(n.b, scope);
    case 'idx': {
      const o = evaluate(n.obj, scope), i = evaluate(n.index, scope);
      if ((isVec(o) || typeof o === 'string') && isNum(i)) return o[Math.trunc(i)];
      throw new ExprError(`cannot index ${show(o)} with ${show(i)}`);
    }
    case 'mem': {
      const o = evaluate(n.obj, scope);
      const kind = isNum(o) ? 'number' : typeof o === 'string' ? 'string' : isVec(o) ? 'array' : null;
      if (kind) {
        const m = Object.hasOwn(METHODS[kind], n.name) ? METHODS[kind][n.name] : null;
        if (!m) throw new ExprError(`${kind}s have no "${n.name}"`);
        return m(o);
      }
      if (o && typeof o === 'object' && Object.hasOwn(o, n.name)) return o[n.name];
      throw new ExprError(`${show(o)} has no "${n.name}"`);
    }
    case 'call': {
      const f = evaluate(n.fn, scope);
      if (typeof f !== 'function') throw new ExprError(`${n.fn.name ?? 'that'} is not a function`);
      return f(...n.args.map((a) => evaluate(a, scope)));
    }
  }
  throw new ExprError(`bad expression node ${n.k}`);
}
// Globals computed only when used.
const LAZY = new Set(['value']);

let depth = 0;

/**
 * Compiles every expression in a defaults-filled scene and attaches it to its
 * property node, so valueAt() evaluates it. A bad expression throws (with its
 * JSON path) when it is evaluated.
 */
export function compileScene(scene, { contentSize = () => [0, 0] } = {}) {
  for (const [cid, comp] of Object.entries(scene.compositions)) {
    const byId = new Map(comp.layers.map((l) => [l.id, l]));
    const compRec = Object.freeze({ width: comp.width, height: comp.height, fps: comp.fps, duration: comp.duration / comp.fps, frames: comp.duration, id: cid });
    // A read-only view of a layer at comp frame f, for layer("id").position etc.
    const recordOf = (L, f) => {
      const lt = f - L.startOffset;
      const get = (node) => (node === undefined ? undefined : valueAt(node, lt));
      const tr = L.transform;
      const rec = {
        id: L.id, name: L.name ?? L.id, index: comp.layers.indexOf(L),
        inPoint: L.in / comp.fps, outPoint: L.out / comp.fps,
        prop(path) {
          let node = L;
          for (const key of String(path).split('.')) {
            node = node?.[/^\d+$/.test(key) ? Number(key) : key];
          }
          if (node === undefined) throw new ExprError(`layer "${L.id}" has no "${path}"`);
          return get(node);
        },
      };
      for (const k of ['scale', 'opacity']) Object.defineProperty(rec, k, { get: () => get(tr[k]), enumerable: true });
      // Position and rotation as drawn: a motion path gives the point on the path (and its heading when oriented).
      for (const k of ['position', 'rotation']) Object.defineProperty(rec, k, { get: () => transformAt(tr, lt, [0, 0])[k], enumerable: true });
      Object.defineProperty(rec, 'anchor', { get: () => (tr.anchor === null ? [0, 0] : get(tr.anchor)), enumerable: true });
      Object.defineProperty(rec, 'parent', { get: () => (L.parent ? recordOf(byId.get(L.parent), f) : null), enumerable: true });
      // A point in this layer's space, in composition pixels (through all parents).
      rec.toComp = (pt = [0, 0]) => apply(worldOf(L, f), pt);
      return Object.freeze(rec);
    };

    const worldOf = (L, f) => {
      const lt = f - L.startOffset, t = L.transform;
      const anchor = t.anchor === null ? contentSize(L).map((v) => v / 2) : valueAt(t.anchor, lt);
      const m = layerMatrix(transformAt(t, lt, anchor));
      return L.parent ? multiply(worldOf(byId.get(L.parent), f), m) : m;
    };

    comp.layers.forEach((L, index) => {
      const walk = (node, path) => {
        if (Array.isArray(node)) return node.forEach((v, i) => walk(v, [...path, i]));
        if (!node || typeof node !== 'object') return;
        if (isExpr(node)) return attachExpr(node, compile(node, path));
        for (const [k, v] of Object.entries(node)) walk(v, [...path, k]);
      };
      const compile = (node, path) => {
        const where = `compositions.${cid}.layers[${index}].${path.map((p) => (typeof p === 'number' ? `[${p}]` : p)).join('.').replace(/\.\[/g, '[')}.expr`;
        let prog;
        try { prog = checkExpr(node.expr); } catch (e) {
          // Reported when the value is used, so an editor can keep showing everything else.
          const msg = `${where}: ${e.message}`;
          return () => { throw new Error(msg); };
        }
        const seed = `${cid}/${L.id}/${path.join('.')}`;
        const keys = isAnimated(node) ? node.keyframes : null;
        return (lt) => {
          if (depth > 32) throw new Error(`${where}: expressions refer to each other in a loop`);
          depth++;
          try {
            return run(lt);
          } catch (e) {
            throw e instanceof ExprError ? new Error(`${where}: ${e.message}`) : e;
          } finally {
            depth--;
          }
        };
        function run(lt) {
          const f = lt + L.startOffset;
          const time = f / comp.fps;
          let calls = 0;
          const base = () => baseValue(node, lt);
          const atFrame = (t) => keyValueAt(keys ? node : node.value, t);
          const loop = (out) => (type = 'cycle', numKeys = 0) => {
            if (!keys || keys.length < 2) return base();
            const n = keys.length;
            const a = out ? keys[Math.max(0, n - 1 - Math.max(0, numKeys || n - 1))].t : keys[0].t;
            const b = out ? keys[n - 1].t : keys[Math.min(n - 1, numKeys > 0 ? numKeys : n - 1)].t;
            if (out ? lt <= b : lt >= a) return base();
            const d = b - a;
            const past = out ? lt - a : b - lt; // distance into the loop from its anchor key
            const c = Math.floor(past / d), r = past - c * d;
            const va = atFrame(a), vb = atFrame(b);
            switch (type) {
              case 'pingpong': return atFrame(out ? (c % 2 ? b - r : a + r) : (c % 2 ? a + r : b - r));
              case 'offset': {
                const step = arith('-', vb, va);
                return out ? arith('+', atFrame(a + r), arith('*', step, c)) : arith('-', atFrame(b - r), arith('*', step, c));
              }
              case 'continue': {
                const e = 0.01;
                if (out) return arith('+', vb, arith('*', arith('-', vb, atFrame(b - e)), (lt - b) / e));
                return arith('-', va, arith('*', arith('-', atFrame(a + e), va), (a - lt) / e));
              }
              case 'cycle': return atFrame(out ? a + r : b - r);
              default: throw new ExprError(`unknown loop type "${type}" (cycle, pingpong, offset, continue)`);
            }
          };
          const globals = {
            value: base, time, frame: f, fps: comp.fps, index, layerTime: lt / comp.fps,
            inPoint: L.in / comp.fps, outPoint: L.out / comp.fps, comp: compRec,
            get thisLayer() { return recordOf(L, f); },
            layer: (id) => {
              const T = isNum(id) ? comp.layers[id] : byId.get(id);
              if (!T) throw new ExprError(`no layer ${show(id)} in composition "${cid}"`);
              return recordOf(T, f);
            },
            Math: Object.freeze({ ...MATH, random: (...a) => globals.random(...a) }),
            ...MATH,
            clamp: each((x, lo, hi) => Math.min(hi, Math.max(lo, x))),
            mix: (a, b, u) => lerpAny(a, b, u),
            linear: mapper((u) => u),
            ease: mapper(easeFn('easeInOut')),
            easeIn: mapper(easeFn('easeIn')),
            easeOut: mapper(easeFn('easeOut')),
            random: (a, b) => {
              const r = () => hash(seed, Math.floor(f + 1e-6), calls++);
              if (a === undefined) return r();
              const [lo, hi] = b === undefined ? [isVec(a) ? a.map(() => 0) : 0, a] : [a, b];
              return isVec(hi) ? hi.map((h, i) => lo[i] + (h - lo[i]) * r()) : lo + (hi - lo) * r();
            },
            noise: (x) => noise1(x, seed),
            wiggle: (freq, amp, octaves = 1, ampMult = 0.5, t = time) => {
              const w = (comp_) => {
                let sum = 0, a = 1, fr = freq;
                for (let o = 0; o < Math.max(1, Math.floor(octaves)); o++) {
                  sum += a * noise1(t * fr, `${seed}#${comp_}#${o}`);
                  a *= ampMult;
                  fr *= 2;
                }
                return sum * amp;
              };
              const v = base();
              if (isNum(v)) return v + w(0);
              if (isVec(v)) return v.map((x, i) => x + w(i));
              throw new ExprError(`wiggle needs a number or vector value, got ${show(v)}`);
            },
            loopOut: loop(true),
            loopIn: loop(false),
            valueAtTime: (t) => atFrame(t * comp.fps - L.startOffset),
            length: (a, b) => { const v = b === undefined ? a : arith('-', a, b); return isVec(v) ? Math.hypot(...v) : Math.abs(v); },
            normalize: (v) => { const l = Math.hypot(...v); return l ? v.map((x) => x / l) : v; },
            dot: (a, b) => a.reduce((s, x, i) => s + x * b[i], 0),
            hsl,
            rgb: (r, g, b, a = 1) => toHex([r, g, b, a]),
            fixed: (x, d = 0) => Number(x).toFixed(d),
            pad: (x, n, c = '0') => String(x).padStart(n, c),
            String: (x) => text(x),
            Number: (x) => Number(x),
          };
          const scope = { locals: Object.create(null), globals };
          let result;
          for (const s of prog) {
            const v = evaluate(s.e, scope);
            if (s.k === 'let') scope.locals[s.name] = v;
            else result = v;
          }
          if (result === undefined || (isNum(result) && !Number.isFinite(result))) throw new ExprError(`gave ${show(result)}, not a usable value`);
          return result;
        }
      };
      walk(L, []);
    });
  }
  return scene;
}
