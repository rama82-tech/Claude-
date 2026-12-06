import { OPEN, project, wallInfo } from './plan.js';

export function createEditor(canvas, plan, hooks) {
  const ctx = canvas.getContext('2d');
  const S = { tool: 'wall', scale: 40, ox: 60, oy: 60, img: null, imgPpm: 40, imgAlpha: 0.5, pending: null, mouse: null };
  let pan = null;

  const toW = (sx, sy) => [(sx - S.ox) / S.scale, (sy - S.oy) / S.scale];
  const toS = (x, y) => [x * S.scale + S.ox, y * S.scale + S.oy];
  const snap = (v) => Math.round(v * 10) / 10;
  function snapPt(sx, sy) {
    let [x, y] = toW(sx, sy);
    for (const w of plan.walls) for (const p of [w.a, w.b])
      if (Math.hypot(p[0] - x, p[1] - y) < 12 / S.scale) return [p[0], p[1]];
    return [snap(x), snap(y)];
  }
  function nearestWall(x, y, tol = 0.4) {
    let best = -1, bd = tol;
    plan.walls.forEach((w, i) => {
      const p = project(w, x, y);
      if (p.t < 0 || p.t > p.L) return;
      if (p.perp < bd) { bd = p.perp; best = i; }
    });
    return best;
  }

  function resize() { canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight; draw(); }
  window.addEventListener('resize', resize);

  function draw() {
    const { width: W, height: H } = canvas;
    ctx.fillStyle = '#20242d'; ctx.fillRect(0, 0, W, H);
    // grid (1 m)
    ctx.strokeStyle = '#2d333f'; ctx.lineWidth = 1; ctx.beginPath();
    const [x0, y0] = toW(0, 0), [x1, y1] = toW(W, H);
    for (let x = Math.floor(x0); x <= x1; x++) { const s = toS(x, 0)[0]; ctx.moveTo(s, 0); ctx.lineTo(s, H); }
    for (let y = Math.floor(y0); y <= y1; y++) { const s = toS(0, y)[1]; ctx.moveTo(0, s); ctx.lineTo(W, s); }
    ctx.stroke();
    if (S.img) {
      ctx.globalAlpha = S.imgAlpha;
      const [ix, iy] = toS(0, 0), k = S.scale / S.imgPpm;
      ctx.drawImage(S.img, ix, iy, S.img.width * k, S.img.height * k);
      ctx.globalAlpha = 1;
    }
    // walls
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = Math.max(4, 0.15 * S.scale);
    for (const w of plan.walls) { const a = toS(...w.a), b = toS(...w.b); ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); }
    // openings
    for (const o of plan.openings) {
      const wi = nearestWall(o.x, o.y, 0.2); if (wi < 0) continue;
      const { ux, uy } = wallInfo(plan.walls[wi]), hw = OPEN[o.type].w / 2;
      const a = toS(o.x - ux * hw, o.y - uy * hw), b = toS(o.x + ux * hw, o.y + uy * hw);
      ctx.strokeStyle = o.type === 'door' ? '#f59e0b' : '#38bdf8';
      ctx.lineWidth = Math.max(4, 0.15 * S.scale) + 2; ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    }
    // start
    if (plan.start) {
      const [sx, sy] = toS(...plan.start);
      ctx.fillStyle = '#22c55e'; ctx.beginPath(); ctx.arc(sx, sy, 7, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.fillText('start', sx + 10, sy + 4);
    }
    // pending wall
    if (S.tool === 'wall' && S.pending && S.mouse) {
      const a = toS(...S.pending), b = toS(...S.mouse);
      ctx.strokeStyle = '#3b82f6'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); ctx.setLineDash([]);
      const len = Math.hypot(S.mouse[0] - S.pending[0], S.mouse[1] - S.pending[1]);
      ctx.fillStyle = '#fff'; ctx.font = '13px sans-serif'; ctx.fillText(len.toFixed(2) + ' m', b[0] + 10, b[1] - 8);
    }
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) { pan = { x: e.clientX, y: e.clientY }; return; }
    const r = canvas.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const [x, y] = toW(sx, sy);
    if (S.tool === 'wall') {
      const p = snapPt(sx, sy);
      if (S.pending && (S.pending[0] !== p[0] || S.pending[1] !== p[1])) plan.walls.push({ a: S.pending, b: p });
      S.pending = p;
    } else if (S.tool === 'door' || S.tool === 'window') {
      const wi = nearestWall(x, y);
      if (wi >= 0) {
        const w = plan.walls[wi], { t } = project(w, x, y), { ux, uy } = wallInfo(w);
        plan.openings.push({ type: S.tool, x: snap(w.a[0] + ux * t), y: snap(w.a[1] + uy * t) });
        // keep exactly on the wall line
        const o = plan.openings[plan.openings.length - 1];
        o.x = w.a[0] + ux * t; o.y = w.a[1] + uy * t;
      }
    } else if (S.tool === 'start') {
      plan.start = [x, y];
    } else if (S.tool === 'erase') {
      const oi = plan.openings.findIndex((o) => Math.hypot(o.x - x, o.y - y) < 0.6);
      if (oi >= 0) plan.openings.splice(oi, 1);
      else { const wi = nearestWall(x, y); if (wi >= 0) plan.walls.splice(wi, 1); }
    }
    hooks.changed(); draw();
  });
  canvas.addEventListener('dblclick', () => { S.pending = null; draw(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { S.pending = null; draw(); } });
  window.addEventListener('mouseup', () => (pan = null));
  window.addEventListener('mousemove', (e) => {
    if (pan) { S.ox += e.clientX - pan.x; S.oy += e.clientY - pan.y; pan = { x: e.clientX, y: e.clientY }; draw(); return; }
    const r = canvas.getBoundingClientRect();
    S.mouse = snapPt(e.clientX - r.left, e.clientY - r.top);
    if (S.pending) draw();
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const [wx, wy] = toW(sx, sy);
    S.scale = Math.min(200, Math.max(8, S.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    S.ox = sx - wx * S.scale; S.oy = sy - wy * S.scale; draw();
  }, { passive: false });

  return {
    state: S, draw, resize,
    setTool(t) { S.tool = t; S.pending = null; draw(); },
    setImage(img) { S.img = img; draw(); },
  };
}
