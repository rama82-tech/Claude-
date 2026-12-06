// Plan data model (metres). Plan y maps to world z.
export const WALL_H = 2.8, WALL_T = 0.15;
export const OPEN = {
  door: { w: 0.95, sill: 0, h: 2.1 },
  window: { w: 1.3, sill: 0.95, h: 1.2 },
};

export function emptyPlan() { return { walls: [], openings: [], start: null }; }

export function samplePlan() {
  const W = (x1, y1, x2, y2) => ({ a: [x1, y1], b: [x2, y2] });
  return {
    walls: [
      W(0, 0, 11, 0), W(11, 0, 11, 8), W(11, 8, 0, 8), W(0, 8, 0, 0), // outer
      W(6, 0, 6, 8),        // living | bedrooms
      W(6, 4.5, 11, 4.5),   // bedroom 1 | bedroom 2
      W(0, 5, 3.5, 5), W(3.5, 5, 3.5, 8), // kitchen nook
    ],
    openings: [
      { type: 'door', x: 5, y: 8 }, { type: 'door', x: 6, y: 2.2 }, { type: 'door', x: 6, y: 6.3 },
      { type: 'door', x: 3.5, y: 6.5 }, { type: 'door', x: 1.5, y: 5 },
      { type: 'window', x: 2.5, y: 0 }, { type: 'window', x: 4.5, y: 0 },
      { type: 'window', x: 0, y: 3 }, { type: 'window', x: 0, y: 6.5 },
      { type: 'window', x: 8.5, y: 0 }, { type: 'window', x: 11, y: 2.2 },
      { type: 'window', x: 11, y: 6.3 }, { type: 'window', x: 8.5, y: 8 }, { type: 'window', x: 1.8, y: 8 },
    ],
    start: [8.5, 6.2], // living room
  };
}

export function wallInfo(w) {
  const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1];
  const L = Math.hypot(dx, dy);
  return { dx, dy, L, ux: dx / (L || 1), uy: dy / (L || 1) };
}

// distance of point p along wall and its perpendicular distance
export function project(w, px, py) {
  const { L, ux, uy } = wallInfo(w);
  const t = (px - w.a[0]) * ux + (py - w.a[1]) * uy;
  const perp = Math.abs(-(px - w.a[0]) * uy + (py - w.a[1]) * ux);
  return { t, perp, L };
}

// Openings attached to each wall: [{type, d(centre dist), w, sill, h}]
export function openingsFor(plan, wi) {
  const wall = plan.walls[wi], res = [];
  for (const o of plan.openings) {
    // attach to the nearest wall containing the point
    let best = -1, bd = 0.2;
    plan.walls.forEach((ww, i) => {
      const p = project(ww, o.x, o.y);
      if (p.t >= -0.01 && p.t <= p.L + 0.01 && p.perp < bd) { bd = p.perp; best = i; }
    });
    if (best !== wi) continue;
    const spec = OPEN[o.type], { t, L } = project(wall, o.x, o.y);
    const hw = spec.w / 2;
    const d = Math.min(Math.max(t, hw + 0.05), L - hw - 0.05);
    if (L < spec.w + 0.1) continue;
    res.push({ type: o.type, d, ...spec });
  }
  return res.sort((p, q) => p.d - q.d);
}
