// Graph editor: the selected property's value (one line per component) or
// speed over time, drawn under the timeline ruler on the same frame scale.
// In value view each segment shows its two bezier handles; drag them to shape
// how the motion speeds up and slows down.
import { valueAt, isAnimated } from '../interpolate.js';
import * as M from './model.js';
import { h } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const COMP_COLORS = ['#ff4f8b', '#8b5cf6', '#ffb020', '#2dd4a7'];
const HEIGHT = 230, PAD = 16;
let frozen = null; // y range held still while a handle is dragged

const svg = (tag, attrs = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};
const asArray = (v) => (Array.isArray(v) ? v : [v]);
const numeric = (v) => asArray(v).every((x) => typeof x === 'number');

/**
 * @returns {HTMLElement} a timeline row: name column (label, view switch, ease
 * buttons) and the graph track.
 */
export function graphRow(ctx, { L, path, label, comp, ppf }) {
  const { store } = ctx;
  const prop = M.getPath(L, path);
  const mode = store.graphMode ?? 'value';
  const selKey = store.sel.key && store.sel.key.path.join('.') === path.join('.') ? store.sel.key.index : null;

  const applyEase = (how) => ctx.commit((r) => {
    const l = ctx.rawLayer(r, L.id);
    const n = M.getPath(l, path).keyframes.length;
    const keys = selKey !== null ? [selKey] : [...Array(n).keys()];
    for (const i of keys) M.easeKey(l, path, i, how);
  });
  const btn = (text, title, on) => h('button.mini', { title, on: { click: on } }, text);
  const name = h('div.name.graph-name', {},
    h('div.glabel', {}, h('b', {}, L.id), ` › ${label}`),
    h('div.btnrow', {},
      h('button.mini', { class: mode === 'value' ? 'on' : '', on: { click: () => { store.graphMode = 'value'; ctx.renderTimeline(); } } }, 'Value'),
      h('button.mini', { class: mode === 'speed' ? 'on' : '', on: { click: () => { store.graphMode = 'speed'; ctx.renderTimeline(); } } }, 'Speed')),
    h('div.btnrow', {},
      btn('Ease', 'Ease in and out of the key (E)', () => applyEase('both')),
      btn('In', 'Slow down arriving at the key', () => applyEase('in')),
      btn('Out', 'Slow down leaving the key', () => applyEase('out')),
      btn('Linear', 'Constant speed', () => applyEase('linear'))),
    h('div.dim.small', {}, selKey !== null ? `key ${selKey + 1} selected` : 'no key selected: buttons apply to all keys'));

  const W = Math.max(1, comp.duration * ppf);
  const track = h('div.track.graph', { style: { width: `${W}px`, height: `${HEIGHT}px` } });
  const row = h('div.row.graph-row', { style: { height: `${HEIGHT}px` } }, name, track);
  if (!isAnimated(prop) || !numeric(prop.keyframes[0].v)) {
    track.append(h('div.graph-empty', {}, isAnimated(prop) ? 'Only number properties can be graphed.' : 'Not animated yet: add keyframes to see its graph.'));
    return row;
  }

  const keys = prop.keyframes;
  const nComp = asArray(keys[0].v).length;
  const at = (lt) => asArray(valueAt(prop, lt));
  const xOf = (lt) => (L.startOffset + lt) * ppf;

  // Samples across the whole composition, in layer time.
  const step = Math.max(0.25, 2 / ppf);
  const samples = [];
  for (let f = 0; f <= comp.duration; f += step) {
    const lt = f - L.startOffset;
    if (mode === 'value') samples.push([lt, at(lt)]);
    else {
      const a = at(lt - 0.25), b = at(lt + 0.25);
      samples.push([lt, [Math.hypot(...a.map((v, i) => b[i] - v)) * 2 * comp.fps]]);
    }
  }
  let lo = Infinity, hi = -Infinity;
  for (const [, vs] of samples) for (const v of vs) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (mode === 'value') {
    // keep every bezier handle on screen too
    keys.forEach((k, i) => {
      if (i === keys.length - 1 || !Array.isArray(k.ease)) return;
      const va = asArray(k.v), vb = asArray(keys[i + 1].v);
      va.forEach((v, j) => {
        for (const y of [k.ease[1], k.ease[3]]) { const hv = v + y * (vb[j] - v); lo = Math.min(lo, hv); hi = Math.max(hi, hv); }
      });
    });
  }
  if (mode === 'speed') lo = 0;
  if (hi - lo < 1e-6) { lo -= 1; hi += 1; }
  if (frozen && mode === 'value') ({ lo, hi } = frozen);
  const yOf = (v) => HEIGHT - PAD - ((v - lo) / (hi - lo)) * (HEIGHT - 2 * PAD);
  const vOfY = (y) => lo + ((HEIGHT - PAD - y) / (HEIGHT - 2 * PAD)) * (hi - lo);

  const s = svg('svg', { width: W, height: HEIGHT, class: 'graph-svg' });
  // value grid: zero line and range labels
  for (const v of [lo, hi, ...(lo < 0 && hi > 0 ? [0] : [])]) {
    s.append(svg('line', { x1: 0, x2: W, y1: yOf(v), y2: yOf(v), class: 'gridline' }));
    const t = svg('text', { x: 4, y: yOf(v) - 3, class: 'gridlabel' });
    t.textContent = (+v.toFixed(2)).toString() + (mode === 'speed' && v === hi ? ' /s' : '');
    s.append(t);
  }
  const lines = mode === 'value' ? nComp : 1;
  for (let c = 0; c < lines; c++) {
    const d = samples.map(([lt, vs], i) => `${i ? 'L' : 'M'}${xOf(lt).toFixed(1)},${yOf(vs[c]).toFixed(1)}`).join('');
    s.append(svg('path', { d, class: 'curve', stroke: COMP_COLORS[c % COMP_COLORS.length] }));
  }

  // Keys and (value view) bezier handles on the component that changes most.
  keys.forEach((k, i) => {
    const vs = asArray(k.v);
    const ys = mode === 'value' ? vs.map(yOf) : [yOf(samples.reduce((best, sm) => (Math.abs(sm[0] - k.t) < Math.abs(best[0] - k.t) ? sm : best))[1][0])];
    for (const y of ys) {
      const dot = svg('rect', { x: xOf(k.t) - 5, y: y - 5, width: 10, height: 10, transform: `rotate(45 ${xOf(k.t)} ${y})`, class: `gkey${selKey === i ? ' sel' : ''}` });
      dot.addEventListener('pointerdown', (e) => { e.stopPropagation(); ctx.select(L.id, { path, index: i }); ctx.setFrame(L.startOffset + k.t); });
      s.append(dot);
    }
    if (mode !== 'value' || i === keys.length - 1 || k.ease === 'hold') return;
    const b = keys[i + 1];
    const va = asArray(k.v), vb = asArray(b.v);
    const c = va.reduce((best, v, j) => (Math.abs(vb[j] - v) > Math.abs(vb[best] - va[best]) ? j : best), 0);
    const dv = vb[c] - va[c];
    if (Math.abs(dv) < 1e-9) return;
    const bz = Array.isArray(k.ease) ? k.ease : { easeIn: [0.42, 0, 1, 1], easeOut: [0, 0, 0.58, 1], easeInOut: [0.42, 0, 0.58, 1] }[k.ease] ?? [0, 0, 1, 1];
    const dt = b.t - k.t;
    const handles = [[1, k.t + bz[0] * dt, va[c] + bz[1] * dv, k.t, va[c]], [2, k.t + bz[2] * dt, va[c] + bz[3] * dv, b.t, vb[c]]];
    for (const [which, ht, hv, kt, kv] of handles) {
      s.append(svg('line', { x1: xOf(kt), y1: yOf(kv), x2: xOf(ht), y2: yOf(hv), class: 'hline' }));
      const knob = svg('circle', { cx: xOf(ht), cy: yOf(hv), r: 5, class: 'handle', 'data-seg': i, 'data-which': which });
      knob.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        // Live edits redraw the graph (and this knob), so follow the pointer on the window.
        frozen = { lo, hi };
        const box = s.getBoundingClientRect();
        const key = `handle:${L.id}:${path.join('.')}:${i}:${which}:${Date.now()}`;
        const move = (ev) => {
          const lt = (ev.clientX - box.left) / ppf - L.startOffset;
          const v = vOfY(ev.clientY - box.top);
          ctx.commit((r) => M.setHandle(ctx.rawLayer(r, L.id), path, i, which, [(lt - k.t) / dt, (v - va[c]) / dv]), { coalesce: key, live: true });
        };
        const up = () => {
          frozen = null;
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          ctx.commit(() => {}, { coalesce: key });
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
      s.append(knob);
    }
  });
  track.append(s);
  track.addEventListener('pointerdown', (e) => { if (e.target === s || e.target === track) ctx.setFrame(Math.round((e.clientX - track.getBoundingClientRect().left) / ppf)); });
  return row;
}
