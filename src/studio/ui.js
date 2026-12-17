// Tiny DOM helpers for the Studio.

/** h('div.cls#id', {attrs, on: {click}}, ...children) */
export function h(tag, props = {}, ...children) {
  const [, name, rest] = tag.match(/^([a-z0-9-]+)(.*)$/i);
  const el = document.createElement(name);
  for (const m of rest.matchAll(/([.#])([\w-]+)/g)) {
    if (m[1] === '.') el.classList.add(m[2]);
    else el.id = m[2];
  }
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === 'class') el.classList.add(...String(v).split(/\s+/).filter(Boolean));
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

const fmt = (v) => (Number.isInteger(v) ? String(v) : String(+v.toFixed(2)));

/**
 * Number input with a draggable label (scrub left/right to change).
 * onChange(value, {live}) — live=true while dragging.
 */
export function scrubNumber(label, value, onChange, { step = 1, min = -Infinity, max = Infinity, width = 64 } = {}) {
  const input = h('input.num', { type: 'number', value: fmt(value), step, style: { width: `${width}px` } });
  const clamp = (v) => Math.max(min, Math.min(max, v));
  input.addEventListener('change', () => {
    const v = Number(input.value);
    if (Number.isFinite(v)) onChange(clamp(v), { live: false });
  });
  input.addEventListener('keydown', (e) => e.stopPropagation());
  const lab = h('span.scrub', { title: 'drag to change' }, label);
  lab.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const x0 = e.clientX, v0 = Number(input.value) || 0;
    lab.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const mul = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
      const v = clamp(v0 + Math.round((ev.clientX - x0) / 2) * step * mul);
      input.value = fmt(v);
      onChange(v, { live: true });
    };
    const up = () => {
      lab.removeEventListener('pointermove', move);
      lab.removeEventListener('pointerup', up);
      onChange(Number(input.value), { live: false });
    };
    lab.addEventListener('pointermove', move);
    lab.addEventListener('pointerup', up);
  });
  return label ? h('span.numwrap', {}, lab, input) : input;
}

/** Color swatch + hex text; keeps an alpha suffix the native picker can't show. */
export function colorInput(value, onChange) {
  const v = typeof value === 'string' ? value : '#000000';
  const hex6 = /^#[0-9a-f]{6}/i.test(v) ? v.slice(0, 7) : /^#[0-9a-f]{3}$/i.test(v) ? '#' + [...v.slice(1)].map((c) => c + c).join('') : '#000000';
  const alpha = /^#[0-9a-f]{8}$/i.test(v) ? v.slice(7) : '';
  const text = h('input.hex', { type: 'text', value: v, spellcheck: false });
  const pick = h('input.swatch', { type: 'color', value: hex6 });
  pick.addEventListener('input', () => { text.value = pick.value + alpha; onChange(text.value, { live: true }); });
  pick.addEventListener('change', () => onChange(text.value, { live: false }));
  text.addEventListener('change', () => onChange(text.value.trim(), { live: false }));
  text.addEventListener('keydown', (e) => e.stopPropagation());
  return h('span.color', {}, pick, text);
}

export function select(options, value, onChange) {
  const s = h('select', {}, ...options.map((o) => {
    const [val, lab] = Array.isArray(o) ? o : [o, o];
    return h('option', { value: val, selected: String(val) === String(value) }, lab);
  }));
  s.addEventListener('change', () => onChange(s.value));
  s.addEventListener('keydown', (e) => e.stopPropagation());
  return s;
}

export function toast(msg, ms = 2600) {
  const t = h('div.toast', {}, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}
