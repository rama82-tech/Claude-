export function buildAdjacency(layout) {
  const adj = new Map(layout.roadNodes.map((n) => [n.id, []]));
  for (const e of layout.roadEdges) {
    const a = layout.roadNodes[e.a], b = layout.roadNodes[e.b];
    const len = Math.hypot(a.x - b.x, a.z - b.z);
    adj.get(e.a).push({ to: e.b, len });
    adj.get(e.b).push({ to: e.a, len });
  }
  return adj;
}

export function nearestNode(layout, x, z) {
  let best = layout.roadNodes[0], bd = Infinity;
  for (const n of layout.roadNodes) {
    const d = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

const adjCache = new WeakMap();

/** A* over the road graph. Returns node positions from the node nearest `from` to the node nearest `to`; [] if unreachable. */
export function findRoute(layout, from, to) {
  let adj = adjCache.get(layout);
  if (!adj) { adj = buildAdjacency(layout); adjCache.set(layout, adj); }
  const start = nearestNode(layout, from.x, from.z), goal = nearestNode(layout, to.x, to.z);
  const h = (n) => Math.hypot(n.x - goal.x, n.z - goal.z);
  const g = new Map([[start.id, 0]]);
  const prev = new Map();
  const open = [{ id: start.id, f: h(start) }];
  const closed = new Set();
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const { id } = open.splice(bi, 1)[0];
    if (closed.has(id)) continue;
    if (id === goal.id) {
      const path = [];
      for (let c = id; c !== undefined; c = prev.get(c)) {
        const n = layout.roadNodes[c];
        path.push({ x: n.x, y: layout.heightAt(n.x, n.z), z: n.z });
      }
      return path.reverse();
    }
    closed.add(id);
    for (const { to: nb, len } of adj.get(id)) {
      const ng = g.get(id) + len;
      if (ng < (g.get(nb) ?? Infinity)) {
        g.set(nb, ng); prev.set(nb, id);
        open.push({ id: nb, f: ng + h(layout.roadNodes[nb]) });
      }
    }
  }
  return [];
}
