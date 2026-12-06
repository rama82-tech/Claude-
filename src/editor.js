import { openingSpec, project, wallInfo } from './plan.js';

export function createEditor(canvas, plan, hooks) {
  const ctx = canvas.getContext('2d');
  const S = { tool: 'wall', scale: 28, ox: 20, oy: 10, level: 0, under: [], pending: null, mouse: null };
  let pan = null;
  const lv = () => plan.levels[S.level] || plan.levels[0];

  const toW = (sx, sy) => [(sx - S.ox) / S.scale, (sy - S.oy) / S.scale];
  const toS = (x, y) => [x * S.scale + S.ox, y * S.scale + S.oy];
  const snap = (v) => Math.round(v * 20) / 20;
  function snapPt(sx, sy) {
    let [x, y] = toW(sx, sy);
    for (const w of lv().walls) for (const p of [w.a, w.b])
      if (Math.hypot(p[0] - x, p[1] - y) < 12 / S.scale) return [p[0], p[1]];
    return [snap(x), snap(y)];
  }
  function nearestWall(x, y, tol = 0.4) {
    let best = -1, bd = tol;
    lv().walls.forEach((w, i) => {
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
    ctx.strokeStyle = '#2d333f'; ctx.lineWidth = 1; ctx.beginPath();
    const [x0, y0] = toW(0, 0), [x1, y1] = toW(W, H);
    for (let x = Math.floor(x0); x <= x1; x++) { const s = toS(x, 0)[0]; ctx.moveTo(s, 0); ctx.lineTo(s, H); }
    for (let y = Math.floor(y0); y <= y1; y++) { const s = toS(0, y)[1]; ctx.moveTo(0, s); ctx.lineTo(W, s); }
    ctx.stroke();
    const u = S.under[S.level];
    if (u && u.img) {
      ctx.globalAlpha = u.alpha ?? 0.5;
      const [ix, iy] = toS(u.ox || 0, u.oy || 0), k = S.scale / u.ppm;
      ctx.drawImage(u.img, ix, iy, u.img.width * k, u.img.height * k);
      ctx.globalAlpha = 1;
    }
    ctx.lineCap = 'round';
    for (const w of lv().walls) {
      const a = toS(...w.a), b = toS(...w.b);
      ctx.strokeStyle = w.h && w.h < 1.5 ? '#9aa4b2' : '#e8e8e8';
      ctx.lineWidth = Math.max(3, (w.t || 0.15) * S.scale);
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    }
    for (const o of lv().openings) {
      const wi = nearestWall(o.x, o.y, 0.2); if (wi < 0) continue;
      const { ux, uy } = wallInfo(lv().walls[wi]), hw = openingSpec(o).w / 2;
      const a = toS(o.x - ux * hw, o.y - uy * hw), b = toS(o.x + ux * hw, o.y + uy * hw);
      ctx.strokeStyle = o.type === 'window' ? '#38bdf8' : '#f59e0b';
      ctx.lineWidth = Math.max(3, (lv().walls[wi].t || 0.15) * S.scale) + 2; ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    }
    if (plan.start && S.level === 0) {
      const [sx, sy] = toS(...plan.start);
      ctx.fillStyle = '#22c55e'; ctx.beginPath(); ctx.arc(sx, sy, 7, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '12px sans-serif'; ctx.fillText('start', sx + 10, sy + 4);
    }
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
    const [x, y] = toW(sx, sy), L = lv();
    if (S.tool === 'wall') {
      const p = snapPt(sx, sy);
      if (S.pending && (S.pending[0] !== p[0] || S.pending[1] !== p[1])) L.walls.push({ a: S.pending, b: p });
      S.pending = p;
    } else if (S.tool === 'door' || S.tool === 'window') {
      const wi = nearestWall(x, y);
      if (wi >= 0) {
        const w = L.walls[wi], { t } = project(w, x, y), { ux, uy } = wallInfo(w);
        L.openings.push({ type: S.tool, x: w.a[0] + ux * t, y: w.a[1] + uy * t });
      }
    } else if (S.tool === 'start') {
      plan.start = [x, y];
    } else if (S.tool === 'erase') {
      const oi = L.openings.findIndex((o) => Math.hypot(o.x - x, o.y - y) < 0.6);
      if (oi >= 0) L.openings.splice(oi, 1);
      else { const wi = nearestWall(x, y); if (wi >= 0) L.walls.splice(wi, 1); }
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
    S.scale = Math.min(200, Math.max(6, S.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
    S.ox = sx - wx * S.scale; S.oy = sy - wy * S.scale; draw();
  }, { passive: false });

  return {
    state: S, draw, resize,
    setTool(t) { S.tool = t; S.pending = null; draw(); },
    setLevel(i) { S.level = i; S.pending = null; draw(); },
  };
}
