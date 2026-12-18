// Strata Studio: state, undo/redo, saving, live reload, panels wiring.
import * as R from '../renderer/render.js';
import { fillDefaults } from '../defaults.js';
import { valueAt } from '../interpolate.js';
import * as M from './model.js';
import { h, select, toast } from './ui.js';
import { createViewer } from './viewer.js';
import { createTimeline } from './timeline.js';
import { createProperties } from './properties.js';

const $ = (s) => document.querySelector(s);

const store = {
  raw: null, norm: null, compId: null, frame: 0, res: 0.5, viewScale: 1,
  sel: { layer: null, key: null }, expanded: new Set(), playing: false,
  dirty: false, autosave: true, errors: [], warnings: [], manifest: { assets: {} }, file: '',
  get rawComp() { return this.raw?.compositions?.[this.compId] ?? null; },
  get ncomp() { return this.norm?.compositions?.[this.compId] ?? null; },
};
window.studio = { store }; // handy for debugging and tests

const undoStack = [], redoStack = [];
let lastCoalesce = null, lastCommitAt = 0, assetsKey = '';

const ctx = {
  store,
  renderTimeline: () => timeline.render(),
  rawLayer: (raw, id) => raw.compositions[store.compId].layers.find((l) => l.id === id),
  selectedNorm: () => store.ncomp?.layers.find((l) => l.id === store.sel.layer) ?? null,
  currentValue(L, path) {
    const v = M.getPath(L, path);
    return structuredClone(valueAt(v, store.frame - L.startOffset));
  },
  autoAnchor(L) {
    if (L.type === 'solid') return L.size.map((v) => v / 2);
    if (L.type === 'precomp') { const c = store.norm.compositions[L.composition]; return [c.width / 2, c.height / 2]; }
    return [0, 0];
  },
  formatTime(f, fps, short) {
    const s = Math.floor(f / fps), ff = String(f % fps).padStart(2, '0');
    const mm = String(Math.floor(s / 60)).padStart(short ? 1 : 2, '0'), ss = String(s % 60).padStart(2, '0');
    return short ? `${mm}:${ss}` : `${mm}:${ss}:${ff}`;
  },

  /**
   * Applies an edit. Edits with the same `coalesce` key in quick succession
   * (a drag, a scrub) share one undo step. `live` skips rebuilding the
   * properties panel so an in-progress drag keeps its pointer.
   */
  commit(fn, { coalesce = null, live = false } = {}) {
    const now = performance.now();
    const before = JSON.stringify(store.raw);
    const merge = coalesce && coalesce === lastCoalesce && now - lastCommitAt < 1500;
    try {
      fn(store.raw);
    } catch (e) {
      store.raw = JSON.parse(before);
      toast(e.message);
      return;
    }
    if (JSON.stringify(store.raw) === before) { lastCoalesce = coalesce; return; }
    if (!merge) { undoStack.push(before); if (undoStack.length > 300) undoStack.shift(); redoStack.length = 0; }
    lastCoalesce = coalesce;
    lastCommitAt = now;
    changed({ live });
  },
  /** Next click on the picture (selected layer) places a puppet pin, picks a point to track or an object to select. */
  pick(kind) {
    store.pick = { kind, layer: store.sel.layer };
    document.querySelector('.stage')?.classList.add('picking');
    toast({ pin: 'Click on the picture to stick a pin in.', matte: 'Click the object to select.' }[kind] ?? 'Click the point to follow: a corner, a mark or an edge crossing.');
  },
  async track(L, at) {
    if (store.dirty) await save();
    toast('Tracking…', 1500);
    const res = await fetch('api/track', { method: 'POST', body: JSON.stringify({ comp: store.compId, layer: L.id, at, from: store.frame - L.startOffset }) });
    const j = await res.json();
    if (!res.ok) return toast(`Tracking failed: ${j.error}`, 5000);
    toast(`Tracked ${j.frames} frames into "${j.name}". Stick a layer to it with the ƒ on its Position: layer('${j.name}').toComp([0, 0])`
      + (j.lowConfidence.length ? `. Weak match on frames ${j.lowConfidence.slice(0, 8).join(', ')}${j.lowConfidence.length > 8 ? '…' : ''}.` : ''), 7000);
  },
  async matte(L, at) {
    if (store.dirty) await save();
    toast('Selecting the object… (the first time, the AI model downloads)', 2500);
    const res = await fetch('api/matte', { method: 'POST', body: JSON.stringify({ comp: store.compId, layer: L.id, at, from: store.frame - L.startOffset }) });
    const j = await res.json();
    if (!res.ok) return toast(`Selection failed: ${j.error}`, 5000);
    toast(`Selected the object on ${j.frames} frames: hidden layer "${j.name}". Use it as a Luma matte, or remove the object with "Remove object".`
      + (j.held.length ? ` The selection jumped on frames ${j.held.slice(0, 8).join(', ')}${j.held.length > 8 ? '…' : ''}; check them.` : ''), 7000);
  },
  async textToShapes(L) {
    if (store.dirty) await save();
    const res = await fetch('api/text-to-shapes', { method: 'POST', body: JSON.stringify({ comp: store.compId, layer: L.id }) });
    const j = await res.json();
    if (!res.ok) return toast(`Could not make shapes: ${j.error}`, 6000);
    toast(`"${L.id}" is now a null with ${j.layers.length} letter layers.${j.warnings.length ? ` ${j.warnings.join(' ')}` : ''}`, 6000);
  },
  async fill(L) {
    if (store.dirty) await save();
    toast('Removing the object…', 2000);
    const res = await fetch('api/fill', { method: 'POST', body: JSON.stringify({ comp: store.compId, layer: L.id }) });
    const j = await res.json();
    if (!res.ok) return toast(`Removing failed: ${j.error}`, 6000);
    const total = j.filled + j.invented;
    toast(`Removed: clean plate "${j.name}" added; the original is hidden.${total && j.invented ? ` ${Math.round((100 * j.invented) / total)}% of the background was made up from its surroundings.` : ''}`, 7000);
  },
  setFrame(f, { quiet } = {}) {
    const comp = store.ncomp;
    if (!comp) return;
    store.frame = Math.max(0, Math.min(comp.duration - 1, Math.round(f)));
    timeline.updatePlayhead();
    if (quiet) return;
    viewer.draw();
    properties.render();
  },
  select(layerId, key = null, { quiet } = {}) {
    store.sel = { layer: layerId, key };
    if (quiet) { viewer.drawOverlay(); return; }
    timeline.render();
    properties.render();
    viewer.drawOverlay();
  },
  openComp(id) {
    if (!store.raw.compositions[id]) return;
    store.compId = id;
    store.sel = { layer: null, key: null };
    store.frame = Math.min(store.frame, store.ncomp.duration - 1);
    renderAll();
  },
  onPlayState() { $('#play').textContent = store.playing ? '❚❚' : '▶'; },
  deleteLayer(id) {
    ctx.commit((r) => M.deleteLayer(r.compositions[store.compId], id));
    store.sel = { layer: null, key: null };
    renderAll();
  },
  duplicateLayer(id) {
    ctx.commit((r) => {
      const comp = r.compositions[store.compId];
      const i = comp.layers.findIndex((l) => l.id === id);
      const copy = structuredClone(comp.layers[i]);
      copy.id = M.uniqueId(comp, `${id}_copy`);
      comp.layers.splice(i, 0, copy);
      store.sel = { layer: copy.id, key: null };
    });
    renderAll();
  },
};

const viewer = createViewer(ctx, $('#viewer'));
const timeline = createTimeline(ctx, $('#timeline'));
const properties = createProperties(ctx, $('#props'));

function normalize() {
  try {
    store.norm = fillDefaults(store.raw);
    R.setScene(store.norm);
  } catch {
    store.norm = null;
  }
}

let validateTimer = null, saveTimer = null;
function changed({ live = false } = {}) {
  store.dirty = true;
  store.sel.key = store.sel.key && M.getPath(ctx.rawLayer(store.raw, store.sel.layer) ?? {}, store.sel.key.path)?.keyframes?.[store.sel.key.index] ? store.sel.key : null;
  normalize();
  viewer.draw();
  timeline.render();
  if (!live) properties.render();
  refreshJson();
  updateStatus();
  clearTimeout(validateTimer);
  validateTimer = setTimeout(validate, 120);
}

async function validate() {
  const res = await fetch('api/validate', { method: 'POST', body: JSON.stringify({ scene: store.raw }) });
  const j = await res.json();
  store.errors = j.errors;
  store.warnings = j.warnings;
  updateStatus();
  if (store.autosave && store.dirty && j.ok) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 600);
  }
}

async function save() {
  if (!store.dirty) return;
  const text = JSON.stringify(store.raw);
  const res = await fetch('api/scene', { method: 'PUT', body: JSON.stringify({ scene: store.raw }) });
  const j = await res.json();
  if (res.status !== 200) {
    store.errors = j.errors ?? [j.error];
    updateStatus();
    toast('Not saved: the scene has errors (see the status bar).');
    return;
  }
  if (JSON.stringify(store.raw) === text) store.dirty = false;
  store.warnings = j.warnings ?? [];
  if (j.assetError) toast(j.assetError, 5000);
  await maybeReinitAssets(j.manifest);
  updateStatus();
}

async function maybeReinitAssets(manifest) {
  const key = JSON.stringify(manifest);
  if (key === assetsKey) return;
  assetsKey = key;
  store.manifest = manifest;
  if (store.norm) await R.init(store.norm, manifest);
  viewer.draw();
}

function updateStatus() {
  const st = $('#status');
  const saved = store.dirty ? '● unsaved' : '✓ saved';
  st.replaceChildren(
    h('span', { class: store.dirty ? 'warn' : 'ok' }, saved),
    store.errors.length
      ? h('span.err', { title: store.errors.join('\n') }, `✕ ${store.errors.length} error${store.errors.length > 1 ? 's' : ''}: ${store.errors[0]}`)
      : h('span.ok', {}, '✓ valid'),
    store.warnings.length ? h('span.warn', { title: store.warnings.join('\n') }, `⚠ ${store.warnings[0]}`) : '',
  );
  $('#title').textContent = `${store.file}${store.dirty ? ' •' : ''}`;
  $('#undo').disabled = !undoStack.length;
  $('#redo').disabled = !redoStack.length;
}

// ---------------------------------------------------------------- project panel

function renderProject() {
  const p = $('#project');
  if (!store.raw) return p.replaceChildren();
  const comps = Object.keys(store.raw.compositions).map((id) => {
    const c = store.raw.compositions[id];
    return h('li', { class: id === store.compId ? 'sel' : '', title: 'Open', on: { click: () => ctx.openComp(id) } },
      h('span.icon', {}, '▦'), h('span.grow', {}, id), id === store.raw.main ? h('span.badge', { title: 'rendered by default' }, 'main') : '',
      h('span.dim', {}, `${c.width}×${c.height} · ${(c.duration / c.fps).toFixed(1)}s`));
  });
  const assets = Object.entries(store.raw.assets ?? {}).map(([id, a]) =>
    h('li', { title: a.src }, h('span.icon', {}, { image: '▣', video: '▶', font: 'Aa' }[a.type]), h('span.grow', {}, id), h('span.dim', {}, a.src)));
  const newComp = () => {
    const id = prompt('New composition id', `comp${Object.keys(store.raw.compositions).length + 1}`);
    if (!id) return;
    const cur = store.rawComp;
    ctx.commit((r) => {
      if (r.compositions[id]) throw new Error(`"${id}" already exists`);
      r.compositions[id] = { width: cur.width, height: cur.height, fps: cur.fps, duration: cur.duration, layers: [] };
    });
    ctx.openComp(id);
  };
  const addAsset = () => {
    const src = prompt('Asset file path, relative to the scene file (png/jpg/webp/svg, mp4/mov/webm, ttf/otf/woff2, glb)');
    if (!src) return;
    const ext = src.split('.').pop().toLowerCase();
    const type = ['mp4', 'mov', 'webm', 'mkv'].includes(ext) ? 'video' : ['ttf', 'otf', 'woff', 'woff2'].includes(ext) ? 'font' : ext === 'glb' ? 'model' : ext === 'hdr' ? 'hdr' : 'image';
    const id = prompt('Asset id', src.split('/').pop().replace(/\.[^.]+$/, '').replace(/[^\w-]/g, '_'));
    if (!id) return;
    const asset = { type, src };
    if (type === 'font') asset.family = prompt('Font family name', id) || id;
    ctx.commit((r) => { (r.assets ??= {})[id] = asset; });
    save();
  };
  const useAsset = (id) => {
    const a = store.raw.assets[id];
    if (a.type === 'font') return;
    ctx.commit((r) => {
      const comp = r.compositions[store.compId];
      const l = a.type === 'model' ? M.addLayer(comp, 'scene3d') : M.addLayer(comp, a.type, { asset: id });
      if (a.type === 'model') l.objects[1] = { id: id.replace(/[^\w-]/g, '_'), geometry: { type: 'model', asset: id } };
      store.sel = { layer: l.id, key: null };
    });
    renderAll();
  };
  assets.forEach((li, i) => li.addEventListener('dblclick', () => useAsset(Object.keys(store.raw.assets)[i])));
  p.replaceChildren(
    h('h3', {}, 'Compositions', h('button.mini', { title: 'New composition', on: { click: newComp } }, '+')), h('ul', {}, ...comps),
    h('h3', {}, 'Assets', h('button.mini', { title: 'Add asset', on: { click: addAsset } }, '+')),
    h('ul', {}, ...assets), assets.length ? h('p.hint', {}, 'Double-click an image or video to add it as a layer.') : '');
}

// ---------------------------------------------------------------- JSON tab

const jsonArea = $('#json textarea');
let jsonTimer = null;
function refreshJson() {
  if (document.activeElement === jsonArea || !store.raw) return;
  jsonArea.value = JSON.stringify(store.raw, null, 2);
}
jsonArea.addEventListener('keydown', (e) => e.stopPropagation());
jsonArea.addEventListener('input', () => {
  clearTimeout(jsonTimer);
  jsonTimer = setTimeout(() => {
    let parsed;
    try { parsed = JSON.parse(jsonArea.value); } catch (e) {
      store.errors = [`JSON: ${e.message}`];
      updateStatus();
      return;
    }
    ctx.commit((r) => { for (const k of Object.keys(r)) delete r[k]; Object.assign(r, parsed); }, { coalesce: 'json' });
    if (!store.raw.compositions?.[store.compId]) store.compId = store.raw.main;
    renderProject();
  }, 350);
});

for (const tab of document.querySelectorAll('.tabs button')) {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b === tab));
    $('#props').hidden = tab.dataset.tab !== 'props';
    $('#json').hidden = tab.dataset.tab !== 'json';
    refreshJson();
  });
}

// ---------------------------------------------------------------- toolbar

function renderAll() {
  normalize();
  renderProject();
  viewer.fit();
  viewer.draw();
  timeline.render();
  properties.render();
  refreshJson();
  updateStatus();
}

function undo() {
  if (!undoStack.length) return;
  redoStack.push(JSON.stringify(store.raw));
  store.raw = JSON.parse(undoStack.pop());
  lastCoalesce = null;
  if (!store.raw.compositions[store.compId]) store.compId = store.raw.main;
  changed();
  renderProject();
}
function redo() {
  if (!redoStack.length) return;
  undoStack.push(JSON.stringify(store.raw));
  store.raw = JSON.parse(redoStack.pop());
  lastCoalesce = null;
  changed();
  renderProject();
}

$('#undo').addEventListener('click', undo);
$('#redo').addEventListener('click', redo);
$('#play').addEventListener('click', () => viewer.toggle());
$('#save').addEventListener('click', () => { store.dirty = true; save(); });
$('#autosave').addEventListener('change', (e) => { store.autosave = e.target.checked; });
$('#res').replaceWith(select([[1, 'Full'], [0.5, 'Half'], [0.25, 'Quarter']], store.res, (v) => { store.res = Number(v); viewer.draw(); }));
$('#addlayer').addEventListener('change', (e) => {
  const kind = e.target.value;
  e.target.value = '';
  if (!kind) return;
  ctx.commit((r) => {
    const comp = r.compositions[store.compId];
    const extra = kind === 'precomp' ? { composition: Object.keys(r.compositions).find((c) => c !== store.compId) } : {};
    if (kind === 'precomp' && !extra.composition) throw new Error('Make a second composition first (Project panel, +).');
    if (kind !== 'solid' && kind !== 'null' && kind !== 'precomp') extra.transform = { position: [comp.width / 2, comp.height / 2] };
    if (store.frame > 0) extra.in = store.frame;
    const l = M.addLayer(comp, kind, extra);
    store.sel = { layer: l.id, key: null };
  });
  renderAll();
});

// Render dialog
$('#render').addEventListener('click', () => $('#renderdlg').showModal());
$('#renderdlg form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.submitter?.value === 'cancel') return $('#renderdlg').close();
  const name = $('#outname').value.trim() || 'render';
  const fmt = $('#outfmt').value;
  const output = fmt === 'png' ? `${name}/` : `${name}.${fmt}`;
  await save();
  $('#rprog').hidden = false;
  $('#rmsg').textContent = 'Rendering…';
  const res = await fetch('api/render', { method: 'POST', body: JSON.stringify({ output }) });
  const j = await res.json();
  $('#rmsg').textContent = res.ok ? `Wrote ${j.output} (${j.frames} frames)` : `Failed: ${j.error}`;
});

// Keyboard
window.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select')) return;
  const mod = e.ctrlKey || e.metaKey;
  const comp = store.ncomp;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); store.dirty = true; save(); }
  else if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
  else if (e.key === ' ') { e.preventDefault(); viewer.toggle(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); ctx.setFrame(store.frame + (e.shiftKey ? 10 : 1)); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); ctx.setFrame(store.frame - (e.shiftKey ? 10 : 1)); }
  else if (e.key === 'Home') ctx.setFrame(0);
  else if (e.key === 'End' && comp) ctx.setFrame(comp.duration - 1);
  else if (e.key === 'Escape') ctx.select(null);
  else if (e.key.toLowerCase() === 'e' && !mod && store.sel.key) {
    const { layer, key } = store.sel;
    ctx.commit((r) => M.easeKey(ctx.rawLayer(r, layer), key.path, key.index, 'both'));
  }
  else if (e.key.toLowerCase() === 'g' && !mod) { store.graph = !store.graph; timeline.render(); }
  else if (e.key === 'Delete' || e.key === 'Backspace') {
    const { layer, key } = store.sel;
    if (key) { ctx.commit((r) => M.removeKey(ctx.rawLayer(r, layer), key.path, key.index)); store.sel.key = null; properties.render(); }
    else if (layer) ctx.deleteLayer(layer);
  }
});

// ---------------------------------------------------------------- load + live reload

async function load(snap, { keepView } = {}) {
  store.file = snap.file;
  store.raw = snap.scene;
  store.errors = snap.errors;
  store.warnings = snap.warnings;
  store.dirty = false;
  if (!store.raw) {
    renderAll();
    document.querySelector('.tabs button[data-tab=json]').click();
    jsonArea.value = snap.text;
    return;
  }
  if (!keepView || !store.raw.compositions[store.compId]) store.compId = store.raw.main in store.raw.compositions ? store.raw.main : Object.keys(store.raw.compositions)[0];
  if (store.sel.layer && !store.rawComp?.layers.some((l) => l.id === store.sel.layer)) store.sel = { layer: null, key: null };
  normalize();
  assetsKey = JSON.stringify(snap.manifest);
  store.manifest = snap.manifest;
  if (store.norm) await R.init(store.norm, snap.manifest);
  renderAll();
}

const events = new EventSource('api/events');
events.addEventListener('changed', async (e) => {
  const snap = JSON.parse(e.data);
  if (!store.dirty) {
    undoStack.push(JSON.stringify(store.raw));
    await load(snap, { keepView: true });
    toast('Scene changed on disk: reloaded. (Undo restores the previous version.)');
    return;
  }
  const bar = $('#banner');
  bar.hidden = false;
  bar.replaceChildren(h('span', {}, 'The scene file was changed on disk (by an agent or another editor).'),
    h('button', { on: { click: async () => { bar.hidden = true; await load(snap, { keepView: true }); } } }, 'Load theirs'),
    h('button', { on: { click: () => { bar.hidden = true; store.dirty = true; save(); } } }, 'Keep mine'));
});
events.addEventListener('track', (e) => {
  const d = JSON.parse(e.data);
  $('#rmsg').textContent = d.done < d.total ? `${d.what ?? 'Tracking'} frame ${d.done} / ${d.total}` : '';
});
events.addEventListener('render', (e) => {
  const d = JSON.parse(e.data);
  if (d.error) { $('#rmsg').textContent = `Failed: ${d.error}`; return; }
  $('#rprog').value = d.total ? d.done / d.total : 0;
  if (!d.output) $('#rmsg').textContent = `Rendering frame ${d.done} / ${d.total}`;
});

load(await (await fetch('api/scene')).json()).then(() => document.body.classList.add('ready'));
