// Properties panel: everything about the selected layer (or the composition
// when nothing is selected). Animatable fields have a stopwatch and
// previous / add-remove / next keyframe buttons.
import { isAnimated, isExpr, valueAt } from '../interpolate.js';
import { transformAt } from '../transform.js';
import { BLEND_MODES as BLEND_MODES_LIST, EFFECT_DEFAULTS, EASE_CHOICES, WARP_STYLES } from '../catalog.js';
import * as M from './model.js';
import { h, scrubNumber, colorInput, select } from './ui.js';
import { sequenceLayers } from '../sequence.js';

export function createProperties(ctx, root) {
  const { store } = ctx;
  let busy = false, pending = false;
  root.addEventListener('pointerdown', () => { busy = true; });
  window.addEventListener('pointerup', () => { busy = false; if (pending) { pending = false; render(); } });

  const section = (title, ...body) => h('section', {}, h('h3', {}, title), ...body);
  const row = (label, ...ed) => h('div.prow', {}, h('label', {}, label), h('div.ed', {}, ...ed));

  function editorFor(kind, value, onChange, opts = {}) {
    if (kind === 'num') return scrubNumber('', value ?? 0, onChange, opts);
    if (kind === 'vec2') {
      const v = Array.isArray(value) ? value : [0, 0];
      return h('span.vec', {},
        scrubNumber('x', v[0], (x, o) => onChange([x, v[1]], o), opts),
        scrubNumber('y', v[1], (y, o) => onChange([v[0], y], o), opts));
    }
    if (kind === 'vec3') {
      const v = Array.isArray(value) ? value : [0, 0, 0];
      return h('span.vec.v3', {}, ...['x', 'y', 'z'].map((n, i) =>
        scrubNumber(n, v[i], (x, o) => onChange(v.map((c, j) => (j === i ? x : c)), o), { step: 0.05, ...opts })));
    }
    if (kind === 'color') return colorInput(value, onChange);
    if (kind === 'text') {
      const t = h('textarea', { rows: 2, value: value ?? '' });
      t.addEventListener('input', () => onChange(t.value, { live: true }));
      t.addEventListener('change', () => onChange(t.value, { live: false }));
      t.addEventListener('keydown', (e) => e.stopPropagation());
      return t;
    }
    if (kind === 'string') {
      const t = h('input', { type: 'text', value: value ?? '' });
      t.addEventListener('change', () => onChange(t.value, { live: false }));
      t.addEventListener('keydown', (e) => e.stopPropagation());
      return t;
    }
    throw new Error(kind);
  }

  /** An animatable property row. */
  function anim(L, path, label, kind, opts = {}) {
    const raw = ctx.rawLayer(store.raw, L.id);
    const prop = M.getPath(raw, path);
    const animated = isAnimated(prop);
    const value = ctx.currentValue(L, path) ?? structuredClone(opts.fallback);
    const key = `p:${L.id}:${path.join('.')}`;
    const set = (v, o) => ctx.commit((r) => M.setValue(ctx.rawLayer(r, L.id), path, store.frame, v), { coalesce: key, live: o?.live });
    const lt = store.frame - L.startOffset;
    const ks = animated ? prop.keyframes : [];
    const prev = [...ks].reverse().find((k) => k.t < lt - 1e-6);
    const next = ks.find((k) => k.t > lt + 1e-6);
    const atKey = M.keyIndexAt(raw, path, store.frame) >= 0;
    const controls = h('span.kctl', {},
      h('button.stopwatch', { class: animated ? 'on' : '', title: animated ? 'Stop animating (keeps current value)' : 'Animate this property',
        on: { click: () => ctx.commit((r) => M.toggleAnimated(ctx.rawLayer(r, L.id), path, store.frame, value)) } }, '⏱'),
      animated && h('button.knav', { disabled: !prev, title: 'Previous keyframe', on: { click: () => ctx.setFrame(L.startOffset + prev.t) } }, '◀'),
      animated && h('button.knav', { class: atKey ? 'on' : '', title: atKey ? 'Remove keyframe here' : 'Add keyframe here',
        on: { click: () => ctx.commit((r) => {
          const l = ctx.rawLayer(r, L.id);
          const i = M.keyIndexAt(l, path, store.frame);
          if (i >= 0) M.removeKey(l, path, i); else M.setValue(l, path, store.frame, value);
        }) } }, '◆'),
      animated && h('button.knav', { disabled: !next, title: 'Next keyframe', on: { click: () => ctx.setFrame(L.startOffset + next.t) } }, '▶'),
      h('button.fx-toggle', { class: isExpr(prop) ? 'on' : '', title: isExpr(prop) ? 'Remove expression' : 'Add an expression (a formula for this value)',
        on: { click: () => ctx.commit((r) => M.setExpression(ctx.rawLayer(r, L.id), path, isExpr(prop) ? null : defaultExpr(kind), value)) } }, 'ƒ'));
    const r = row(label, controls, editorFor(kind, value, set, opts));
    if (atKey) r.classList.add('atkey');
    if (!isExpr(prop)) return r;
    const t = h('textarea.expr', { rows: Math.min(6, prop.expr.split('\n').length + 1), value: prop.expr, spellcheck: false });
    t.addEventListener('keydown', (e) => e.stopPropagation());
    t.addEventListener('change', () => ctx.commit((rw) => M.setExpression(ctx.rawLayer(rw, L.id), path, t.value.trim() || null, value)));
    return [r, h('div.prow.exprrow', {}, h('label', { title: 'value, time, frame, wiggle(freq, amp), loopOut(), linear(), random(), layer("id").position … see the scene format guide' }, 'ƒ ='), h('div.ed', {}, t))];
  }
  const defaultExpr = (kind) => (kind === 'vec2' || kind === 'vec3' || kind === 'num' ? 'wiggle(2, 20)' : 'value');

  /** A plain (not animatable) field. */
  function plain(L, path, label, kind, value, opts = {}) {
    const set = (v, o) => ctx.commit((r) => M.setPath(ctx.rawLayer(r, L.id), path, v), { coalesce: `s:${L.id}:${path.join('.')}`, live: o?.live });
    return row(label, editorFor(kind, value, set, opts));
  }

  /** A fill or stroke: a colour with a button to make it a gradient, or the gradient's own rows. */
  function paint(L, path, label) {
    const value = M.getPath(ctx.rawLayer(store.raw, L.id), path);
    const set = (fn) => ctx.commit((r) => { const l = ctx.rawLayer(r, L.id); M.setPath(l, path, fn(M.getPath(l, path))); });
    if (!value || typeof value !== 'object' || typeof value.gradient !== 'string') {
      return [anim(L, path, label, 'color'),
        row('', h('button.mini', { title: 'Blend from this colour to another along a line or out from a centre', on: { click: () => set((c) => ({
          gradient: 'linear', stops: [{ at: 0, color: typeof c === 'string' ? c : ctx.currentValue(L, path) ?? '#ffffff' }, { at: 100, color: '#000000' }] })) } }, 'Make gradient'))];
    }
    // Default points span the layer's own box, as the renderer does when they are left out.
    const ro = L.type === 'shape' && (L.shape.kind === 'star' || L.shape.kind === 'polygon') ? 2 * (ctx.currentValue(L, ['shape', 'outerRadius']) ?? 50) : null;
    const [w, hgt] = L.type === 'solid' ? L.size : ro ? [ro, ro] : L.type === 'shape' && L.shape.kind !== 'path' ? ctx.currentValue(L, ['shape', 'size']) : [200, 100];
    const [ox, oy] = L.type === 'solid' ? [0, 0] : [-w / 2, -hgt / 2];
    const linear = value.gradient === 'linear';
    const n = value.stops.length;
    return [
      row(label, select([['linear', 'Linear gradient'], ['radial', 'Radial gradient']], value.gradient, (v) => set((g) => ({ gradient: v, stops: g.stops }))), h('button.mini', { title: 'Back to one colour (the first stop)', on: { click: () => set((g) => {
        const c = g.stops[0].color;
        return typeof c === 'string' ? c : ctx.currentValue(L, [...path, 'stops', 0, 'color']);
      }) } }, 'Solid')),
      ...value.stops.flatMap((_, i) => [
        anim(L, [...path, 'stops', i, 'color'], `  Stop ${i + 1}`, 'color'),
        anim(L, [...path, 'stops', i, 'at'], '  at %', 'num', { min: 0, max: 100 }),
      ]),
      row('', h('div.btnrow', {},
        h('button.mini', { on: { click: () => set((g) => {
          const last = g.stops[n - 1];
          return { ...g, stops: [...g.stops.slice(0, n - 1), { at: 50, color: typeof last.color === 'string' ? last.color : '#ffffff' }, last] };
        }) } }, '+ Stop'),
        n > 2 && h('button.mini', { on: { click: () => set((g) => ({ ...g, stops: [...g.stops.slice(0, n - 2), g.stops[n - 1]] })) } }, '− Stop'))),
      ...(linear
        ? [anim(L, [...path, 'start'], '  Start', 'vec2', { fallback: [ox, oy + hgt / 2] }), anim(L, [...path, 'end'], '  End', 'vec2', { fallback: [ox + w, oy + hgt / 2] })]
        : [anim(L, [...path, 'center'], '  Centre', 'vec2', { fallback: [ox + w / 2, oy + hgt / 2] }), anim(L, [...path, 'radius'], '  Radius', 'num', { min: 0, fallback: Math.max(w, hgt) / 2 })]),
    ];
  }

  function choice(L, path, label, options, value, { allowNone } = {}) {
    const opts = allowNone ? [['', '— none —'], ...options] : options;
    return row(label, select(opts, value ?? '', (v) => ctx.commit((r) => M.setPath(ctx.rawLayer(r, L.id), path, v === '' ? undefined : coerce(v)))));
  }
  const coerce = (v) => (/^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v);

  function keyEditor(L) {
    const sk = store.sel.key;
    if (!sk || store.sel.layer !== L.id) return null;
    const p = M.getPath(ctx.rawLayer(store.raw, L.id), sk.path);
    const k = isAnimated(p) && p.keyframes[sk.index];
    if (!k) return null;
    const current = EASE_CHOICES.find(([, v]) => JSON.stringify(v) === JSON.stringify(k.ease ?? 'linear'));
    return section(`Keyframe · ${sk.path.filter((x) => x !== 'transform').join(' › ')} @ t=${k.t}`,
      row('Ease out', select(EASE_CHOICES.map(([name], i) => [i, name]), current ? EASE_CHOICES.indexOf(current) : '',
        (i) => ctx.commit((r) => M.setEase(ctx.rawLayer(r, L.id), sk.path, sk.index, EASE_CHOICES[Number(i)][1])))),
      row('Quick ease', h('div.btnrow', {}, ...[['Ease', 'both'], ['In', 'in'], ['Out', 'out'], ['Linear', 'linear']].map(([t, how]) =>
        h('button.mini', { on: { click: () => ctx.commit((r) => M.easeKey(ctx.rawLayer(r, L.id), sk.path, sk.index, how)) } }, t)))),
      row('Value', h('code', {}, JSON.stringify(k.v))),
      row('', h('button', { on: { click: () => { ctx.commit((r) => M.removeKey(ctx.rawLayer(r, L.id), sk.path, sk.index)); store.sel.key = null; } } }, 'Delete keyframe')));
  }

  function typeSection(L) {
    const comps = Object.keys(store.raw.compositions).filter((c) => c !== store.compId);
    const assets = (type) => Object.entries(store.raw.assets ?? {}).filter(([, a]) => a.type === type).map(([id]) => id);
    switch (L.type) {
      case 'solid': return section('Solid', paint(L, ['color'], 'Color'), plain(L, ['size'], 'Size', 'vec2', L.size));
      case 'shape': return shapeSections(L);
      case 'text': return [textSection(L), animatorsSection(L)];

      case 'image': return section('Image', choice(L, ['asset'], 'Asset', assets('image'), L.asset));
      case 'video': return section('Video', choice(L, ['asset'], 'Asset', assets('video'), L.asset),
        row('Motion tracking', h('button', { title: 'Click a point in the picture; it is followed from this frame to the end of the layer', on: { click: () => ctx.pick('track') } }, '⌖ Track a point…')),
        row('AI matte', h('button', { title: 'Click an object in the picture; it is selected on every frame from this one to the end of the layer', on: { click: () => ctx.pick('matte') } }, '◐ Select an object…')),
        row('Content-aware fill', h('button', { title: 'Removes the object selected with "Select an object" from every frame', on: { click: () => ctx.fill(L) } }, '✕ Remove object')),
        ...timeRemapRow(L));
      case 'precomp': return section('Precomp', choice(L, ['composition'], 'Composition', comps, L.composition),
        row('', h('button', { on: { click: () => ctx.openComp(L.composition) } }, 'Open composition')),
        ...timeRemapRow(L));
      case 'scene3d': return scene3dSections(L);
      default: return null;
    }
  }

  function shapeSections(L) {
    const g = L.shape, edit = (fn) => ctx.commit((r) => fn(ctx.rawLayer(r, L.id)));
    const btn = (label, title, fn) => h('button.mini', { title, on: { click: () => edit(fn) } }, label);
    const geomRows = (base, G) => [
      (G.kind === 'rect' || G.kind === 'ellipse') && anim(L, [...base, 'size'], 'Size', 'vec2', { fallback: [100, 100] }),
      G.kind === 'rect' && anim(L, [...base, 'radius'], 'Corner radius', 'num', { min: 0, fallback: 0 }),
      G.kind === 'path' && anim(L, [...base, 'd'], 'SVG path', 'text', { fallback: '' }),
      ...(G.kind === 'star' || G.kind === 'polygon' ? [
        anim(L, [...base, 'points'], G.kind === 'star' ? 'Points' : 'Corners', 'num', { min: G.kind === 'star' ? 2 : 3, step: 1, fallback: G.kind === 'star' ? 5 : 6 }),
        anim(L, [...base, 'outerRadius'], G.kind === 'star' ? 'Outer radius' : 'Radius', 'num', { min: 0, fallback: 50 }),
        G.kind === 'star' && anim(L, [...base, 'innerRadius'], 'Inner radius', 'num', { min: 0, fallback: 20 }),
        anim(L, [...base, 'roundness'], 'Roundness %', 'num', { fallback: 0 }),
        G.kind === 'star' && anim(L, [...base, 'innerRoundness'], 'Inner roundness %', 'num', { fallback: 0 })] : []),
    ];
    const KINDS = ['rect', 'ellipse', 'star', 'polygon', 'path'];
    const shape = section('Shape',
      choice(L, ['shape', 'kind'], 'Kind', KINDS, g.kind),
      ...geomRows(['shape'], g),
      anim(L, ['shape', 'roundCorners'], 'Round corners', 'num', { min: 0, fallback: 0 }),
      L.fill !== undefined ? paint(L, ['fill'], 'Fill')
        : row('Fill', btn('+ Add fill', 'Fill the shape with a colour', (l) => { l.fill = '#ffffff'; })),
      ...(L.stroke ? [paint(L, ['stroke', 'color'], 'Stroke'), anim(L, ['stroke', 'width'], 'Stroke width', 'num', { min: 0 }),
        anim(L, ['stroke', 'trimStart'], 'Trim start %', 'num', { min: 0, max: 100 }), anim(L, ['stroke', 'trimEnd'], 'Trim end %', 'num', { min: 0, max: 100 }),
        choice(L, ['stroke', 'cap'], 'Cap', ['butt', 'round', 'square'], L.stroke.cap ?? 'butt'),
        row('Dashes', (() => {
          const i = h('input.dash', { type: 'text', value: (L.stroke.dash ?? []).join(', '), placeholder: 'e.g. 12, 6 (px on, px off)' });
          i.addEventListener('keydown', (e) => e.stopPropagation());
          i.addEventListener('change', () => {
            const v = i.value.split(/[\s,]+/).filter(Boolean).map(Number).filter((n) => Number.isFinite(n) && n >= 0);
            edit((l) => { if (v.length) l.stroke.dash = v; else { delete l.stroke.dash; delete l.stroke.dashOffset; } });
          });
          return i;
        })()),
        L.stroke.dash && anim(L, ['stroke', 'dashOffset'], 'Dash offset', 'num', { fallback: 0 })]
        : [row('Stroke', btn('+ Add stroke', 'Draw the outline', (l) => { l.stroke = { color: '#ffffff', width: 4 }; }))]));

    const w = g.wiggle;
    const wiggle = w ? section('Wiggle outline',
      anim(L, ['shape', 'wiggle', 'amount'], 'Amount (px)', 'num', { fallback: 10 }),
      anim(L, ['shape', 'wiggle', 'speed'], 'Speed (per s)', 'num', { min: 0, fallback: 2 }),
      plain(L, ['shape', 'wiggle', 'detail'], 'Detail', 'num', w.detail ?? 6, { min: 0.5, step: 0.5 }),
      plain(L, ['shape', 'wiggle', 'seed'], 'Seed', 'num', w.seed ?? 0, { step: 1 }),
      row('', btn('Remove wiggle', 'Back to a still outline', (l) => { delete l.shape.wiggle; })))
      : null;

    const cuts = (g.combine ?? []).map((c, j) => {
      const base = ['shape', 'combine', j];
      return section(`Cut ${j + 1}`,
        choice(L, [...base, 'mode'], 'Mode', ['subtract', 'add', 'intersect', 'exclude'], c.mode ?? 'subtract'),
        choice(L, [...base, 'kind'], 'Kind', KINDS, c.kind),
        ...geomRows(base, c),
        anim(L, [...base, 'position'], 'Position', 'vec2', { fallback: [0, 0] }),
        anim(L, [...base, 'rotation'], 'Rotation', 'num', { fallback: 0 }),
        anim(L, [...base, 'scale'], 'Scale %', 'vec2', { fallback: [100, 100] }),
        row('', btn('Remove', 'Take this cut away', (l) => { l.shape.combine.splice(j, 1); if (!l.shape.combine.length) delete l.shape.combine; })));
    });

    const r = L.repeat;
    const repeat = r ? section('Repeat',
      anim(L, ['repeat', 'copies'], 'Copies', 'num', { min: 1, step: 1, fallback: 3 }),
      anim(L, ['repeat', 'offset'], 'Offset', 'num', { fallback: 0 }),
      anim(L, ['repeat', 'transform', 'position'], 'Step position', 'vec2', { fallback: [0, 0] }),
      anim(L, ['repeat', 'transform', 'rotation'], 'Step rotation', 'num', { fallback: 0 }),
      anim(L, ['repeat', 'transform', 'scale'], 'Step scale %', 'vec2', { fallback: [100, 100] }),
      anim(L, ['repeat', 'transform', 'anchor'], 'Turn about', 'vec2', { fallback: [0, 0] }),
      anim(L, ['repeat', 'startOpacity'], 'First opacity %', 'num', { min: 0, max: 100, fallback: 100 }),
      anim(L, ['repeat', 'endOpacity'], 'Last opacity %', 'num', { min: 0, max: 100, fallback: 100 }),
      row('', btn('Remove repeat', 'Back to one shape', (l) => { delete l.repeat; })))
      : null;

    const extras = row('Add', h('div.btnrow', {},
      !w && btn('Wiggle', 'A hand-drawn outline that moves', (l) => { l.shape.wiggle = { amount: 8 }; }),
      btn('Cut', 'Cut a shape out of this one (or add, intersect, exclude)', (l) => { (l.shape.combine ??= []).push({ mode: 'subtract', kind: 'ellipse', size: [60, 60] }); }),
      !r && btn('Repeat', 'Copies of the shape, each one stepped along', (l) => { l.repeat = { copies: 5, transform: { position: [60, 0] } }; })));
    return [shape, section('Shape tools', extras), wiggle, ...cuts, repeat];
  }

  function textSection(L) {
    const fonts = [...new Set(['sans-serif', 'serif', 'monospace', ...Object.values(store.raw.assets ?? {}).filter((a) => a.type === 'font').map((a) => a.family)])];
    return section('Text',
      anim(L, ['text'], 'Text', 'text'),
      row('Font', (() => {
        const i = h('input', { type: 'text', value: L.fontFamily, list: 'fontlist' });
        i.addEventListener('change', () => ctx.commit((r) => { ctx.rawLayer(r, L.id).fontFamily = i.value; }));
        i.addEventListener('keydown', (e) => e.stopPropagation());
        return h('span', {}, i, h('datalist#fontlist', {}, ...fonts.map((f) => h('option', { value: f }))));
      })()),
      choice(L, ['fontWeight'], 'Weight', [100, 200, 300, 400, 500, 600, 700, 800, 900], L.fontWeight),
      anim(L, ['fontSize'], 'Size', 'num', { min: 1 }),
      paint(L, ['color'], 'Color'),
      choice(L, ['align'], 'Align', ['left', 'center', 'right'], L.align),
      anim(L, ['tracking'], 'Tracking', 'num'),
      plain(L, ['lineHeight'], 'Line height', 'num', L.lineHeight, { step: 0.05 }),
      anim(L, ['reveal'], 'Reveal %', 'num', { min: 0, max: 100 }),
      row('', h('button', { title: 'One shape layer per letter, outlined from the font file, parented to a null in place of the text', on: { click: () => ctx.textToShapes(L) } }, 'Create shapes from text')));
  }

  const ANIM_PROPS = { position: ['vec2', [0, 40]], scale: ['vec2', [0, 0]], rotation: ['num', 90], opacity: ['num', 0], color: ['color', '#ff4f8b'], tracking: ['num', 10], blur: ['num', 10] };
  function animatorsSection(L) {
    const edit = (fn) => ctx.commit((r) => fn(ctx.rawLayer(r, L.id)));
    const list = L.animators.map((A, i) => {
      const base = ['animators', i];
      const sel = A.stagger ? 'stagger' : A.range ? 'range' : 'all';
      const setSel = (v) => edit((l) => {
        const a = l.animators[i];
        delete a.stagger; delete a.range;
        if (v === 'stagger') a.stagger = { from: 0, duration: 12, delay: 2 };
        if (v === 'range') a.range = { start: 0, end: 50 };
      });
      const present = Object.keys(ANIM_PROPS).filter((k) => A[k] !== undefined);
      const missing = Object.keys(ANIM_PROPS).filter((k) => A[k] === undefined);
      const st = A.stagger, rg = A.range;
      return fxBlock(A.name ?? `Animator ${i + 1}`, () => edit((l) => M.removeAnimator(l, i)),
        choice(L, [...base, 'based'], 'By', ['chars', 'words', 'lines'], A.based),
        row('Selector', select([['stagger', 'stagger (one after another)'], ['range', 'range (start / end %)'], ['all', 'all at once']], sel, setSel)),
        ...(st ? [
          plain(L, [...base, 'stagger', 'from'], 'Starts at frame', 'num', st.from),
          plain(L, [...base, 'stagger', 'duration'], 'Frames each', 'num', st.duration, { min: 0.1 }),
          plain(L, [...base, 'stagger', 'delay'], 'Delay between', 'num', st.delay),
          choice(L, [...base, 'stagger', 'order'], 'Order', ['forward', 'reverse', 'center', 'edges', 'random'], st.order),
          row('Ease', select(EASE_CHOICES.map(([name], j) => [j, name]),
            Math.max(0, EASE_CHOICES.findIndex(([, v]) => JSON.stringify(v) === JSON.stringify(st.ease))),
            (j) => edit((l) => { l.animators[i].stagger.ease = EASE_CHOICES[Number(j)][1]; }))),
          choice(L, [...base, 'stagger', 'direction'], 'Direction', [['in', 'in (animate to normal)'], ['out', 'out (animate away)']], st.direction),
        ] : []),
        ...(rg ? [
          anim(L, [...base, 'range', 'start'], 'Start %', 'num'),
          anim(L, [...base, 'range', 'end'], 'End %', 'num'),
          anim(L, [...base, 'range', 'offset'], 'Offset %', 'num'),
          choice(L, [...base, 'range', 'shape'], 'Shape', ['square', 'rampUp', 'rampDown', 'triangle', 'round', 'smooth'], rg.shape),
          choice(L, [...base, 'range', 'order'], 'Order', ['forward', 'reverse', 'random'], rg.order),
        ] : []),
        anim(L, [...base, 'amount'], 'Amount %', 'num'),
        ...present.map((k) => h('div.animprop', {}, anim(L, [...base, k], k[0].toUpperCase() + k.slice(1), ANIM_PROPS[k][0]),
          h('button.mini', { title: `Remove ${k}`, on: { click: () => edit((l) => { delete l.animators[i][k]; }) } }, '×'))),
        missing.length ? select([['', '+ Add property…'], ...missing], '', (k) => {
          if (k) edit((l) => { l.animators[i][k] = structuredClone(ANIM_PROPS[k][1]); });
        }) : '');
    });
    return section('Text animators', ...list,
      select([['', '+ Add animator…'], ...Object.keys(M.ANIMATOR_PRESETS)], '', (p) => { if (p) edit((l) => M.addAnimator(l, p)); }),
      h('p.hint', {}, 'Each animator offsets letters (or words, lines) by its properties, as strongly as its selector picks them. Stagger is the quick way to animate text in.'));
  }

  // ---- 3D -------------------------------------------------------------------
  const fxBlock = (title, onRemove, ...body) => h('div.fx', {}, h('div.fxhead', {}, h('b', {}, title), h('span.grow'),
    onRemove && h('button.mini', { title: 'Remove', on: { click: onRemove } }, '×')), ...body);
  const toggle = (L, path, label, value, onValue) => row(label, (() => {
    const c = h('input', { type: 'checkbox', checked: !!value });
    c.addEventListener('change', () => ctx.commit((r) => M.setPath(ctx.rawLayer(r, L.id), path, c.checked ? onValue : undefined)));
    return c;
  })());

  /** Position, or the motion path that takes its place: path data, progress along it, and whether to turn with it. */
  function motionPathRows(L) {
    const mp = L.transform.motionPath;
    const edit = (fn) => ctx.commit((r) => fn(ctx.rawLayer(r, L.id).transform ??= {}));
    if (!mp) {
      return [
        anim(L, ['transform', 'position'], 'Position', 'vec2'),
        row('Motion path', h('button.mini', {
          title: 'Move the layer along a path instead of by position',
          on: { click: () => edit((t) => {
            const [x, y] = valueAt(L.transform.position, store.frame - L.startOffset).map(Math.round);
            delete t.position;
            t.motionPath = { d: `M${x},${y} C${x + 200},${y - 200} ${x + 400},${y + 200} ${x + 600},${y}`, progress: { keyframes: [{ t: 0, v: 0, ease: 'easeInOut' }, { t: 30, v: 100 }] } };
          }) },
        }, 'Follow a path')),
      ];
    }
    const d = h('input.wide', { value: mp.d, title: 'SVG path data the layer follows' });
    d.addEventListener('keydown', (e) => e.stopPropagation());
    d.addEventListener('change', () => edit((t) => { t.motionPath.d = d.value.trim(); }));
    return [
      row('Path', d, h('button.mini', {
        title: 'Back to a plain position, where the layer is now',
        on: { click: () => edit((t) => { t.position = transformAt(L.transform, store.frame - L.startOffset, [0, 0]).position.map(Math.round); delete t.motionPath; }) },
      }, '×')),
      anim(L, ['transform', 'motionPath', 'progress'], 'Along path %', 'num'),
      toggle(L, ['transform', 'motionPath', 'orient'], 'Turn with path', mp.orient, true),
    ];
  }

  function scene3dSections(L) {
    const raw = ctx.rawLayer(store.raw, L.id);
    const edit = (fn) => ctx.commit((r) => fn(ctx.rawLayer(r, L.id)));
    const cam = L.camera;
    const camera = section('Camera',
      anim(L, ['camera', 'position'], 'Position', 'vec3'),
      anim(L, ['camera', 'target'], 'Look at', 'vec3'),
      anim(L, ['camera', 'fov'], 'Field of view°', 'num', { min: 1, max: 170 }),
      anim(L, ['camera', 'roll'], 'Roll°', 'num'),
      cam.dof
        ? [anim(L, ['camera', 'dof', 'focus'], 'Focus distance', 'num', { min: 0, step: 0.05 }), anim(L, ['camera', 'dof', 'blur'], 'Blur px', 'num', { min: 0 }),
          row('', h('button', { on: { click: () => edit((l) => { delete l.camera.dof; }) } }, 'Remove depth of field'))]
        : row('Depth of field', h('button', { on: { click: () => edit((l) => {
          const d = Math.hypot(...cam.position.map((p, i) => p - cam.target[i]));
          (l.camera ??= {}).dof = { focus: +d.toFixed(2), blur: 8 };
        }) } }, '+ Add')));
    const look = section('Scene',
      choice(L, ['environment', 'preset'], 'Environment', ['studio', 'none'], L.environment.preset),
      anim(L, ['environment', 'intensity'], 'Env. intensity', 'num', { min: 0, step: 0.05 }),
      anim(L, ['exposure'], 'Exposure', 'num', { min: 0, step: 0.05 }),
      choice(L, ['toneMapping'], 'Tone mapping', ['aces', 'neutral', 'none'], L.toneMapping),
      L.background !== undefined
        ? [anim(L, ['background'], 'Background', 'color'), row('', h('button', { on: { click: () => edit((l) => { delete l.background; }) } }, 'Make transparent'))]
        : row('Background', h('button', { on: { click: () => edit((l) => { l.background = '#101018'; }) } }, '+ Add background')),
      plain(L, ['size'], 'Render size', 'vec2', L.size));
    const lights = section('Lights', ...L.lights.map((lt, i) => fxBlock(`${lt.type} light`, () => edit((l) => { l.lights.splice(i, 1); }),
      anim(L, ['lights', i, 'color'], 'Color', 'color', { fallback: '#ffffff' }),
      anim(L, ['lights', i, 'intensity'], 'Intensity', 'num', { min: 0, step: 0.1, fallback: 1 }),
      lt.type !== 'ambient' && lt.type !== 'hemisphere' && anim(L, ['lights', i, 'position'], 'Position', 'vec3', { fallback: [5, 10, 7] }),
      (lt.type === 'directional' || lt.type === 'spot') && toggle(L, ['lights', i, 'castShadow'], 'Shadows', raw.lights[i].castShadow, true))),
    select([['', '+ Add light…'], 'directional', 'point', 'spot', 'ambient', 'hemisphere'], '', (t) => {
      if (t) edit((l) => (l.lights ??= []).push({ type: t, ...(t === 'directional' || t === 'spot' ? { position: [4, 8, 5] } : t === 'point' ? { position: [0, 3, 3] } : {}) }));
    }));
    const objects = section('Objects', ...L.objects.map((o, i) => {
      const g = o.geometry, m = raw.objects[i].material ?? {};
      const lit = m.type !== 'basic' && m.type !== 'shadow';
      return fxBlock(`${o.id} · ${g?.type ?? 'group'}`, () => edit((l) => M.removeObject(l, o.id)),
        anim(L, ['objects', i, 'position'], 'Position', 'vec3'),
        anim(L, ['objects', i, 'rotation'], 'Rotation°', 'vec3', { step: 1 }),
        anim(L, ['objects', i, 'scale'], 'Scale', 'vec3'),
        choice(L, ['objects', i, 'parent'], 'Parent', L.objects.filter((x) => x.id !== o.id).map((x) => x.id), o.parent, { allowNone: true }),
        g?.type === 'text' && anim(L, ['objects', i, 'geometry', 'text'], 'Text', 'text'),
        g && g.type !== 'model' && m.type !== 'shadow' && anim(L, ['objects', i, 'material', 'color'], 'Color', 'color', { fallback: '#ffffff' }),
        g && lit && anim(L, ['objects', i, 'material', 'roughness'], 'Roughness', 'num', { min: 0, max: 1, step: 0.01, fallback: 0.5 }),
        g && lit && anim(L, ['objects', i, 'material', 'metalness'], 'Metalness', 'num', { min: 0, max: 1, step: 0.01, fallback: 0 }),
        g && lit && anim(L, ['objects', i, 'material', 'emissiveIntensity'], 'Glow', 'num', { min: 0, step: 0.05, fallback: 1 }),
        g && m.type !== 'shadow' && anim(L, ['objects', i, 'material', 'opacity'], 'Opacity', 'num', { min: 0, max: 1, step: 0.01, fallback: 1 }));
    }), select([['', '+ Add object…'], ...M.OBJECT_KINDS], '', (k) => { if (k) edit((l) => M.addObject(l, k)); }),
    h('p.hint', {}, 'Geometry details, materials (glass, textures), fog and models are all in the JSON tab.'));
    return [camera, look, lights, objects];
  }

  function effectsSection(L) {
    const raw = ctx.rawLayer(store.raw, L.id);
    const pluginDef = (id) => store.manifest?.assets?.[id]?.def;
    const pluginFields = (e, i) => {
      const def = pluginDef(e.plugin);
      if (!def) return [h('div.hint', `plugin "${e.plugin}" is not loaded (check its asset file)`)];
      return Object.entries(def.params ?? {}).map(([k, p]) => {
        const path = ['effects', i, 'params', k];
        if (p.type === 'choice') return choice(L, path, k, p.options.map((o) => [o, o]), e.params?.[k] ?? p.default);
        return anim(L, path, k, p.type === 'number' ? 'num' : p.type, { fallback: p.default });
      });
    };
    const list = (raw.effects ?? []).map((e, i) => {
      const fields = e.type === 'plugin' ? pluginFields(e, i) : Object.keys(EFFECT_DEFAULTS[e.type]).map((k) => {
        if (k === 'remove') return choice(L, ['effects', i, k], 'remove', ['dark', 'light'], e.remove ?? 'dark');
        if (k === 'style') return choice(L, ['effects', i, k], 'style', WARP_STYLES, e.style ?? 'arc');
        if (k === 'source') return choice(L, ['effects', i, k], 'source', ['luma', 'alpha'], e.source ?? 'luma');
        if (typeof EFFECT_DEFAULTS[e.type][k] === 'boolean') {
          const def = EFFECT_DEFAULTS[e.type][k];
          return row(k, (() => {
            const c = h('input', { type: 'checkbox', checked: e[k] ?? def });
            c.addEventListener('change', () => ctx.commit((r) => M.setPath(ctx.rawLayer(r, L.id), ['effects', i, k], c.checked === def ? undefined : c.checked)));
            return c;
          })());
        }
        const kind = Array.isArray(EFFECT_DEFAULTS[e.type][k]) ? 'vec2' : typeof EFFECT_DEFAULTS[e.type][k] === 'string' ? 'color' : 'num';
        return anim(L, ['effects', i, k], k, kind, { fallback: EFFECT_DEFAULTS[e.type][k] });
      });
      return h('div.fx', {}, h('div.fxhead', {}, h('b', {}, e.type === 'plugin' ? (pluginDef(e.plugin)?.name ?? e.plugin) : e.type),
        h('span.grow'),
        h('button.mini', { title: 'Move up', disabled: i === 0, on: { click: () => ctx.commit((r) => { const fx = ctx.rawLayer(r, L.id).effects; [fx[i - 1], fx[i]] = [fx[i], fx[i - 1]]; }) } }, '↑'),
        h('button.mini', { title: 'Remove effect', on: { click: () => ctx.commit((r) => {
          const l = ctx.rawLayer(r, L.id);
          l.effects.splice(i, 1);
          if (!l.effects.length) delete l.effects;
        }) } }, '×')), ...fields);
    });
    const pluginIds = Object.entries(store.manifest?.assets ?? {}).filter(([, a]) => a.type === 'effect' && a.def).map(([id]) => id);
    const add = select([['', '+ Add effect…'], ...Object.keys(EFFECT_DEFAULTS), ...pluginIds.map((id) => [`plugin:${id}`, `plugin: ${pluginDef(id).name ?? id}`])], '', (t) => {
      if (t.startsWith('plugin:')) ctx.commit((r) => { const l = ctx.rawLayer(r, L.id); (l.effects ??= []).push({ type: 'plugin', plugin: t.slice(7) }); });
      else if (t) ctx.commit((r) => { const l = ctx.rawLayer(r, L.id); (l.effects ??= []).push({ type: t, ...structuredClone(EFFECT_DEFAULTS[t]) }); });
    });
    return section('Effects', ...list, add);
  }

  function masksSection(L) {
    const raw = ctx.rawLayer(store.raw, L.id);
    const list = (raw.masks ?? []).map((m, i) => h('div.fx', {},
      h('div.fxhead', {}, h('b', {}, `Mask ${i + 1}`), h('span.grow'),
        h('button.mini', { title: 'Remove mask', on: { click: () => ctx.commit((r) => {
          const l = ctx.rawLayer(r, L.id);
          l.masks.splice(i, 1);
          if (!l.masks.length) delete l.masks;
        }) } }, '×')),
      choice(L, ['masks', i, 'mode'], 'Mode', ['add', 'subtract', 'intersect'], m.mode ?? 'add'),
      typeof m.path === 'object' && !isAnimated(m.path)
        ? [anim(L, ['masks', i, 'path', 'size'], 'Size', 'vec2'), anim(L, ['masks', i, 'path', 'position'], 'Center', 'vec2')]
        : anim(L, ['masks', i, 'path'], 'SVG path', 'text'),
      anim(L, ['masks', i, 'feather'], 'Feather', 'num', { min: 0 }),
      anim(L, ['masks', i, 'opacity'], 'Opacity', 'num', { min: 0, max: 100 }),
      row('Inverted', (() => {
        const c = h('input', { type: 'checkbox', checked: !!m.inverted });
        c.addEventListener('change', () => ctx.commit((r) => M.setPath(ctx.rawLayer(r, L.id), ['masks', i, 'inverted'], c.checked || undefined)));
        return c;
      })())));
    const addMask = (kind) => ctx.commit((r) => {
      const l = ctx.rawLayer(r, L.id);
      (l.masks ??= []).push({ path: { kind, size: [400, 300] } });
    });
    return section('Masks', ...list, h('div.btnrow', {},
      h('button', { on: { click: () => addMask('rect') } }, '+ Rect mask'),
      h('button', { on: { click: () => addMask('ellipse') } }, '+ Ellipse mask')));
  }

  function puppetSection(L) {
    const edit = (fn) => ctx.commit((r) => fn(ctx.rawLayer(r, L.id)));
    if (!L.puppet) {
      return section('Puppet pins', row('', h('button', { on: { click: () => ctx.pick('pin') } }, '+ Stick in a pin…')),
        h('p.hint', {}, 'Pins bend the picture: stick in two or more, then drag one in the viewer. Pins you don\'t move hold their part still.'));
    }
    return section('Puppet pins',
      ...L.puppet.pins.map((p, i) => h('div.animprop', {}, anim(L, ['puppet', 'pins', i, 'position'], p.id ?? `Pin ${i + 1}`, 'vec2'),
        h('button.mini', { title: 'Remove pin', on: { click: () => edit((l) => M.removePin(l, i)) } }, '×'))),
      plain(L, ['puppet', 'mesh'], 'Mesh cell px', 'num', L.puppet.mesh, { min: 2 }),
      plain(L, ['puppet', 'rigidity'], 'Rigidity', 'num', L.puppet.rigidity, { min: 0.5, max: 4, step: 0.1 }),
      row('', h('div.btnrow', {}, h('button', { on: { click: () => ctx.pick('pin') } }, '+ Stick in a pin…'),
        h('button', { on: { click: () => edit((l) => { delete l.puppet; }) } }, 'Remove all pins'))),
      h('p.hint', {}, 'Drag the yellow pins in the viewer. Turn on a pin\'s stopwatch to animate it.'));
  }

  function layerSection(L) {
    const others = store.ncomp.layers.filter((l) => l.id !== L.id).map((l) => l.id);
    return section('Layer',
      choice(L, ['parent'], 'Parent', others, L.parent, { allowNone: true }),
      choice(L, ['blendMode'], 'Blend mode', BLEND_MODES_LIST, L.blendMode),
      choice(L, ['matte', 'layer'], 'Track matte', others, L.matte?.layer, { allowNone: true }),
      L.matte && choice(L, ['matte', 'mode'], 'Matte mode', ['alpha', 'alphaInverted', 'luma', 'lumaInverted'], L.matte.mode),
      plain(L, ['in'], 'In frame', 'num', L.in),
      plain(L, ['out'], 'Out frame', 'num', L.out),
      plain(L, ['startOffset'], 'Start offset', 'num', L.startOffset),
      store.ncomp.layers.some((l) => l.parent === L.id) && (() => {
        let step = 3;
        return row('Sequence children', scrubNumber('', step, (v) => { step = v; }, { min: 0, step: 1 }),
          h('button.mini', { title: 'Start this layer\'s children one after another, this many frames apart, top first', on: { click: () => ctx.commit((r) => {
            r.compositions[store.compId].layers = sequenceLayers(r, { comp: store.compId, children: L.id, step }).compositions[store.compId].layers;
          }) } }, 'Sequence'));
      })(),
      L.type !== 'null' && toggle(L, ['adjustment'], 'Adjustment layer', L.adjustment, true),
      store.rawComp.motionBlur && row('Motion blur', (() => {
        const c = h('input', { type: 'checkbox', checked: L.motionBlur !== false });
        c.addEventListener('change', () => ctx.commit((r) => M.setPath(ctx.rawLayer(r, L.id), ['motionBlur'], c.checked ? undefined : false)));
        return c;
      })()));
  }

  /** Time remap for precomp and video layers: off, or keyed seconds of the source (starts as the natural timing). */
  function timeRemapRow(L) {
    if (L.timeRemap !== undefined) {
      return [anim(L, ['timeRemap'], 'Time remap s', 'num', { step: 0.01 }),
        row('', h('button.mini', { title: 'Back to the natural timing', on: { click: () => ctx.commit((r) => M.setPath(ctx.rawLayer(r, L.id), ['timeRemap'], undefined)) } }, 'Remove time remap'))];
    }
    const fps = store.ncomp.fps;
    return [row('Time remap', h('button.mini', { title: 'Key the source time at the layer\'s start and end; then change, add keys or loop them', on: { click: () => ctx.commit((r) => {
      const t0 = L.in - L.startOffset, t1 = L.out - 1 - L.startOffset;
      M.setPath(ctx.rawLayer(r, L.id), ['timeRemap'], { keyframes: [{ t: t0, v: +(t0 / fps).toFixed(4) }, { t: t1, v: +(t1 / fps).toFixed(4) }] });
    }) } }, 'Enable'))];
  }

  function compSection() {
    const c = store.rawComp;
    const set = (k) => (v) => ctx.commit((r) => { r.compositions[store.compId][k] = v; }, { coalesce: `comp:${k}` });
    return [
      section(`Composition · ${store.compId}`,
        row('Width', scrubNumber('', c.width, set('width'), { min: 1 })),
        row('Height', scrubNumber('', c.height, set('height'), { min: 1 })),
        row('Frame rate', scrubNumber('', c.fps, set('fps'), { min: 1 })),
        row('Duration (frames)', scrubNumber('', c.duration, set('duration'), { min: 1 })),
        row('Background', c.background ? colorInput(c.background, set('background'))
          : h('button', { on: { click: () => set('background')('#000000') } }, '+ Add background')),
        c.background && row('', h('button', { on: { click: () => ctx.commit((r) => { delete r.compositions[store.compId].background; }) } }, 'Make transparent')),
        row('Motion blur', (() => {
          const cb = h('input', { type: 'checkbox', checked: !!c.motionBlur });
          cb.addEventListener('change', () => ctx.commit((r) => {
            const rc = r.compositions[store.compId];
            if (cb.checked) rc.motionBlur = { samples: 8, shutter: 180 }; else delete rc.motionBlur;
          }));
          return cb;
        })()),
        c.motionBlur && row('Blur samples', scrubNumber('', c.motionBlur.samples ?? 8, (v) => ctx.commit((r) => { r.compositions[store.compId].motionBlur.samples = Math.max(2, Math.min(64, Math.round(v))); }, { coalesce: 'comp:mbs' }), { min: 2, max: 64 })),
        c.motionBlur && row('Shutter angle°', scrubNumber('', c.motionBlur.shutter ?? 180, (v) => ctx.commit((r) => { r.compositions[store.compId].motionBlur.shutter = Math.max(0, Math.min(720, v)); }, { coalesce: 'comp:mbsh' }), { min: 0, max: 720 })),
        store.raw.main !== store.compId && row('', h('button', { on: { click: () => ctx.commit((r) => { r.main = store.compId; }) } }, 'Render this composition (set as main)'))),
      h('p.hint', {}, 'Select a layer in the timeline to edit it. Drag in the viewer to move the selected layer. Space plays, ←/→ step a frame. Click a property name in the timeline to open its graph (G); E eases the selected key. Playback previews without motion blur.'),
    ];
  }

  function render() {
    if (busy) { pending = true; return; }
    const scrollTop = root.scrollTop;
    root.replaceChildren();
    if (!store.ncomp || !store.rawComp) return;
    const L = ctx.selectedNorm();
    if (!L) {
      root.append(...compSection());
      return;
    }
    const idInput = h('input.layerid', { value: L.id, title: 'Layer id' });
    idInput.addEventListener('keydown', (e) => e.stopPropagation());
    idInput.addEventListener('change', () => {
      const id = idInput.value.trim();
      ctx.commit((r) => { if (!M.renameLayer(r.compositions[store.compId], L.id, id)) throw new Error(`"${id}" is already used`); });
      store.sel.layer = id;
    });
    root.append(
      h('div.phead', {}, h('span.type', {}, L.type), idInput, h('span.grow'),
        h('button', { title: 'Duplicate layer', on: { click: () => ctx.duplicateLayer(L.id) } }, 'Duplicate'),
        h('button.danger', { title: 'Delete layer', on: { click: () => ctx.deleteLayer(L.id) } }, 'Delete')),
      keyEditor(L) ?? '',
      section('Transform',
        L.transform.anchor === null
          ? row('Anchor', h('span.dim', {}, 'auto (center) '), h('button.mini', { on: { click: () => ctx.commit((r) => M.setPath(ctx.rawLayer(r, L.id), ['transform', 'anchor'], ctx.autoAnchor(L))) } }, 'set'))
          : anim(L, ['transform', 'anchor'], 'Anchor', 'vec2'),
        ...motionPathRows(L),
        anim(L, ['transform', 'scale'], 'Scale %', 'vec2'),
        anim(L, ['transform', 'rotation'], 'Rotation°', 'num'),
        anim(L, ['transform', 'opacity'], 'Opacity %', 'num', { min: 0, max: 100 }),
        ...(L.type === 'null' ? [] : [
          anim(L, ['transform', 'rotationX'], 'Tilt X°', 'num', { fallback: 0 }),
          anim(L, ['transform', 'rotationY'], 'Tilt Y°', 'num', { fallback: 0 }),
          (L.transform.rotationX !== undefined || L.transform.rotationY !== undefined)
            && anim(L, ['transform', 'perspective'], 'Perspective', 'num', { fallback: Math.round(store.ncomp.width * 1.39), min: 1 }),
        ].filter(Boolean))),
      ...[typeSection(L)].flat().filter(Boolean),
      L.type !== 'null' ? effectsSection(L) : '',
      L.type !== 'null' ? masksSection(L) : '',
      L.type !== 'null' ? puppetSection(L) : '',
      layerSection(L),
    );
    root.scrollTop = scrollTop;
  }

  return { render };
}
