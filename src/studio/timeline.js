// Timeline: one row per layer (bar = in..out), expandable property rows with
// keyframe diamonds, a ruler you scrub, drag to move/trim layers and keys.
import { isAnimated } from '../interpolate.js';
import * as M from './model.js';
import { h } from './ui.js';
import { graphRow } from './graph.js';

const TRANSFORM = ['anchor', 'position', 'scale', 'rotation', 'opacity'];
const NAME_W = 280;
const TYPE_COLORS = { solid: '#8b5cf6', shape: '#ff4f8b', text: '#ffb020', image: '#3fb7ff', video: '#2dd4a7', precomp: '#c084fc', scene3d: '#f472b6', null: '#9aa0b4' };

export function createTimeline(ctx, root) {
  const { store } = ctx;
  const head = h('div.tl-head');
  const scroll = h('div.tl-scroll');
  root.append(head, scroll);
  let ppf = 8; // pixels per frame
  let zoom = 1;

  const zoomInput = h('input', { type: 'range', min: 1, max: 12, step: 0.5, value: 1, title: 'Zoom' });
  zoomInput.addEventListener('input', () => { zoom = Number(zoomInput.value); render(); });
  const timecode = h('span.timecode');
  const graphBtn = h('button.mini', { title: 'Graph editor: shape the speed of the selected property (G)', on: { click: () => { store.graph = !store.graph; render(); } } }, 'Graph');
  head.append(timecode, h('span.grow'), graphBtn, h('span.dim', {}, 'zoom'), zoomInput);

  function computePpf() {
    const comp = store.ncomp;
    const avail = Math.max(200, scroll.clientWidth - NAME_W - 24);
    ppf = (avail / comp.duration) * zoom;
  }

  function frameFromX(clientX, el) {
    const r = el.getBoundingClientRect();
    return Math.round((clientX - r.left) / ppf);
  }

  // Generic horizontal drag in frames.
  function dragFrames(e, onDelta, key) {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX;
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    let last = 0;
    const move = (ev) => {
      const df = Math.round((ev.clientX - x0) / ppf);
      if (df !== last) { onDelta(df, last); last = df; }
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      ctx.commit(() => {}, { coalesce: key });
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
  }

  function ruler(comp) {
    const track = h('div.track.ruler', { style: { width: `${comp.duration * ppf}px` } });
    const every = [1, 2, 5, 10, 15, 30, 60, 120, 300].find((n) => n * ppf >= 60) ?? 600;
    for (let f = 0; f <= comp.duration; f += every) {
      const secs = f % comp.fps === 0 ? ` · ${f / comp.fps}s` : '';
      track.append(h('span.tick', { class: secs ? 'sec' : '', style: { left: `${f * ppf}px` } }, `${f}${secs}`));
    }
    const scrub = (e) => ctx.setFrame(Math.max(0, Math.min(comp.duration - 1, frameFromX(e.clientX, track))));
    track.addEventListener('pointerdown', (e) => {
      track.setPointerCapture(e.pointerId);
      scrub(e);
      const move = (ev) => scrub(ev);
      track.addEventListener('pointermove', move);
      track.addEventListener('pointerup', () => track.removeEventListener('pointermove', move), { once: true });
    });
    return h('div.row.ruler-row', {}, h('div.name', {}, h('span.dim', {}, `${store.compId} · ${comp.width}×${comp.height} · ${comp.fps} fps`)), track);
  }

  function layerRow(L, raw, index, comp) {
    const sel = store.sel.layer === L.id;
    const open = store.expanded.has(L.id);
    const twisty = h('button.twisty', { title: open ? 'Collapse' : 'Show properties', on: { click: (e) => {
      e.stopPropagation();
      open ? store.expanded.delete(L.id) : store.expanded.add(L.id);
      render();
    } } }, open ? '▾' : '▸');
    const eye = h('button.eye', { title: 'Visible', class: raw.visible === false ? 'off' : '', on: { click: (e) => {
      e.stopPropagation();
      ctx.commit((r) => { const l = ctx.rawLayer(r, L.id); if (l.visible === false) delete l.visible; else l.visible = false; });
    } } }, raw.visible === false ? '○' : '●');
    const label = h('span.lname', { title: 'Double-click to rename' }, L.id);
    label.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      const input = h('input.rename', { value: L.id });
      label.replaceWith(input);
      input.focus();
      input.select();
      const done = (ok) => {
        if (ok && input.value.trim() && input.value.trim() !== L.id) {
          const id = input.value.trim();
          ctx.commit((r) => {
            if (!M.renameLayer(r.compositions[store.compId], L.id, id)) throw new Error(`"${id}" is already used`);
          });
          if (store.sel.layer === L.id) store.sel.layer = id;
        }
        render();
      };
      input.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
      input.addEventListener('blur', () => done(true));
    });
    const extras = [];
    if (L.parent) extras.push(h('span.badge', { title: 'parent' }, `↳ ${L.parent}`));
    if (L.matte) extras.push(h('span.badge', { title: 'track matte' }, `◐ ${L.matte.layer}`));
    if (L.type === 'precomp') extras.push(h('span.badge.link', { title: 'Open composition', on: { click: (e) => { e.stopPropagation(); ctx.openComp(L.composition); } } }, `⧉ ${L.composition}`));
    const name = h('div.name', { draggable: true },
      twisty, h('span.tdot', { style: { background: TYPE_COLORS[L.type] }, title: L.type }), label, ...extras, h('span.grow'), eye);
    name.addEventListener('click', () => ctx.select(L.id));
    name.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/strata-layer', L.id); });
    name.addEventListener('dragover', (e) => e.preventDefault());
    name.addEventListener('drop', (e) => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/strata-layer');
      if (id && id !== L.id) ctx.commit((r) => M.reorderLayer(r.compositions[store.compId], id, index));
    });

    const bar = h('div.bar', {
      style: { left: `${L.in * ppf}px`, width: `${Math.max(2, (L.out - L.in) * ppf)}px`, background: TYPE_COLORS[L.type] },
      title: `${L.id}: frames ${L.in}–${L.out}`,
    }, h('span.handle.hin'), h('span.handle.hout'));
    const key = `bar:${L.id}:${Date.now()}`;
    bar.addEventListener('pointerdown', (e) => {
      ctx.select(L.id, null, { quiet: true });
      const edge = e.target.classList.contains('hin') ? 'in' : e.target.classList.contains('hout') ? 'out' : null;
      const start = { in: L.in, out: L.out };
      dragFrames(e, (df, prev) => ctx.commit((r) => {
        const l = ctx.rawLayer(r, L.id);
        if (edge) M.trimLayer(l, edge, start[edge] + df, comp.duration);
        else M.shiftLayer(l, df - prev, comp.duration);
      }, { coalesce: key, live: true }), key);
    });
    const track = h('div.track', { style: { width: `${comp.duration * ppf}px` } }, bar);
    track.addEventListener('pointerdown', (e) => {
      if (e.target === track) { ctx.select(L.id); ctx.setFrame(frameFromX(e.clientX, track)); }
    });
    return h('div.row.layer', { class: sel ? 'sel' : '' }, name, track);
  }

  function propRow(L, raw, path, label, comp) {
    const prop = M.getPath(raw, path);
    const animated = isAnimated(prop);
    const track = h('div.track.props', { style: { width: `${comp.duration * ppf}px` } });
    if (animated) {
      prop.keyframes.forEach((k, i) => {
        const selKey = store.sel.layer === L.id && store.sel.key && store.sel.key.path.join('.') === path.join('.') && store.sel.key.index === i;
        const ease = k.ease === 'hold' ? 'hold' : k.ease ? 'eased' : 'linear';
        const dia = h('span.key', { class: `${selKey ? 'sel ' : ''}${ease}`, title: `t=${k.t} · ${JSON.stringify(k.v)}${k.ease ? ` · ${JSON.stringify(k.ease)}` : ''}`,
          style: { left: `${(L.startOffset + k.t) * ppf}px` } });
        const dkey = `key:${L.id}:${path.join('.')}:${Date.now()}`;
        dia.addEventListener('pointerdown', (e) => {
          let index = i;
          const t0 = k.t;
          ctx.select(L.id, { path, index }, { quiet: true });
          dragFrames(e, (df) => ctx.commit((r) => {
            index = M.moveKey(ctx.rawLayer(r, L.id), path, index, t0 + df);
            store.sel.key = { path, index };
          }, { coalesce: dkey, live: true }), dkey);
        });
        dia.addEventListener('dblclick', () => ctx.setFrame(L.startOffset + k.t));
        track.append(dia);
      });
    }
    track.addEventListener('pointerdown', (e) => { if (e.target === track) ctx.setFrame(frameFromX(e.clientX, track)); });
    const sw = h('button.stopwatch', { class: animated ? 'on' : '', title: animated ? 'Remove animation (keeps the current value)' : 'Animate: add a keyframe here',
      on: { click: () => ctx.commit((r) => {
        const l = ctx.rawLayer(r, L.id);
        M.toggleAnimated(l, path, store.frame, ctx.currentValue(L, path));
      }) } }, '⏱');
    const isG = store.sel.prop && store.sel.layer === L.id && store.sel.prop.join('.') === path.join('.');
    const plabel = h('span.plabel', { title: 'Click to show in the graph editor' }, label);
    plabel.addEventListener('click', () => { ctx.select(L.id, null, { quiet: true }); store.sel.prop = path; if (animated) store.graph = true; render(); });
    return h('div.row.prop', { class: isG ? 'gsel' : '' }, h('div.name', {}, h('span.indent'), sw, plabel), track);
  }

  // The property shown in the graph: the clicked property, else the selected
  // key's, else the selected layer's first animated property.
  function graphFor(comp) {
    const L = ctx.selectedNorm();
    const empty = (msg) => h('div.row.graph-row.empty-graph', {}, h('div.name', {}, h('span.dim', {}, 'Graph editor')), h('div.track', {}, h('div.graph-empty', {}, msg)));
    if (!L) return empty('Select a layer, then click a property name to see its curve.');
    const raw = ctx.rawLayer(store.raw, L.id);
    const path = store.sel.prop ?? store.sel.key?.path ?? M.animatedPaths(raw)[0]?.path;
    if (!path) return empty(`${L.id} has no keyframes yet.`);
    const label = M.animatedPaths(raw).find((p) => p.path.join('.') === path.join('.'))?.label ?? path.filter((x) => x !== 'transform').join(' › ');
    return graphRow(ctx, { L, path, label, comp, ppf });
  }

  function render() {
    const comp = store.ncomp, rcomp = store.rawComp;
    scroll.replaceChildren();
    if (!comp || !rcomp) return;
    computePpf();
    const content = h('div.tl-content', { style: { width: `${NAME_W + comp.duration * ppf + 24}px` } });
    content.append(ruler(comp));
    graphBtn.classList.toggle('on', !!store.graph);
    if (store.graph) content.append(graphFor(comp));
    comp.layers.forEach((L, i) => {
      const raw = rcomp.layers[i];
      content.append(layerRow(L, raw, i, comp));
      if (!store.expanded.has(L.id)) return;
      const seen = new Set();
      for (const p of TRANSFORM) {
        seen.add(`transform.${p}`);
        content.append(propRow(L, raw, ['transform', p], p[0].toUpperCase() + p.slice(1), comp));
      }
      for (const { path, label } of M.animatedPaths(raw)) {
        if (!seen.has(path.join('.'))) content.append(propRow(L, raw, path, label, comp));
      }
    });
    if (comp.layers.length === 0) content.append(h('div.empty', {}, 'No layers yet. Use “+ Layer” above.'));
    content.append(h('div.work-end', { style: { left: `${NAME_W + comp.duration * ppf}px` } }));
    content.append(h('div.playhead'));
    scroll.append(content);
    updatePlayhead();
  }

  function updatePlayhead() {
    const comp = store.ncomp;
    if (!comp) return;
    timecode.textContent = `${ctx.formatTime(store.frame, comp.fps)}   frame ${store.frame} / ${comp.duration - 1}`;
    const ph = scroll.querySelector('.playhead');
    if (ph) ph.style.left = `${NAME_W + store.frame * ppf}px`;
  }

  new ResizeObserver(() => render()).observe(scroll);
  return { render, updatePlayhead };
}
