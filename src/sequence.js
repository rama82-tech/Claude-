// Sequence layers: starts a set of layers one after another, each `step` frames after the one before. A layer moves
// whole (its in point and its own time, so its keyframes come along); its out point stays. No DOM or Node APIs: the
// Studio uses this too.

/**
 * @param {object} scene raw scene (not changed; a copy is returned)
 * @param {{ comp?: string, layers?: string[], children?: string, step?: number, from?: number, order?: 'forward'|'reverse' }} o
 *   `layers` in the order they should start, or `children` of a parent layer (in stack order, top first);
 *   `from` is where the first one starts (default: where it starts now).
 * @returns {object} the new scene
 */
export function sequenceLayers(scene, { comp, layers, children, step = 3, from, order = 'forward' } = {}) {
  const out = structuredClone(scene);
  const c = out.compositions[comp ?? out.main];
  if (!c) throw new Error(`no composition "${comp}"`);
  let ids = layers ?? c.layers.filter((l) => l.parent === children).map((l) => l.id);
  if (children !== undefined && !c.layers.some((l) => l.id === children)) throw new Error(`no layer "${children}"`);
  if (!ids.length) throw new Error(children !== undefined ? `layer "${children}" has no children to sequence` : 'no layers to sequence');
  if (order === 'reverse') ids = [...ids].reverse();
  const list = ids.map((id) => c.layers.find((l) => l.id === id) ?? (() => { throw new Error(`no layer "${id}"`); })());
  const start = from ?? list[0].in ?? 0;
  list.forEach((L, n) => {
    const shift = start + n * step - (L.in ?? 0);
    L.in = (L.in ?? 0) + shift;
    L.startOffset = (L.startOffset ?? 0) + shift;
  });
  return out;
}
