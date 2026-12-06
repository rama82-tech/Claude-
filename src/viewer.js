import * as pc from 'playcanvas';
import { WALL_T, wallInfo, openingsFor } from './plan.js';

const EYE = 1.6, RADIUS = 0.25, SPEED = 2.6, UP_H = 3.3;

// ---------- procedural textures (palette taken from the villa renders) ----------
function canvasTex(device, w, h, paint) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new pc.Texture(device, { width: w, height: h, format: pc.PIXELFORMAT_SRGBA8, mipmaps: true,
    addressU: pc.ADDRESS_REPEAT, addressV: pc.ADDRESS_REPEAT, minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR, magFilter: pc.FILTER_LINEAR });
  t.setSource(c); return t;
}
const rnd = (a, b) => a + Math.random() * (b - a);
const TEX = {
  roof(ctx, w, h) { // terracotta Mangalore tiles
    ctx.fillStyle = '#7a321c'; ctx.fillRect(0, 0, w, h);
    const rows = 8, cols = 8, rh = h / rows, cw = w / cols;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = c * cw + (r % 2 ? cw / 2 : 0), l = rnd(-14, 14);
      ctx.fillStyle = `rgb(${168 + l},${74 + l * 0.6},${42 + l * 0.4})`;
      ctx.fillRect(x + 1, r * rh + 1, cw - 2, rh - 2);
      ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x + 1, r * rh + rh - 4, cw - 2, 3);
    }
  },
  stone(ctx, w, h) { // dark grey floor
    ctx.fillStyle = '#4b4a48'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) { const g = rnd(55, 105); ctx.fillStyle = `rgba(${g},${g},${g - 4},0.35)`; ctx.fillRect(rnd(0, w), rnd(0, h), rnd(1, 4), rnd(1, 4)); }
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, w, h);
  },
  grass(ctx, w, h) {
    ctx.fillStyle = '#3d6a32'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) { ctx.fillStyle = `rgba(${rnd(40, 90)},${rnd(100, 150)},${rnd(40, 70)},0.5)`; ctx.fillRect(rnd(0, w), rnd(0, h), 2, rnd(2, 5)); }
  },
  wood(ctx, w, h) {
    ctx.fillStyle = '#6b4526'; ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += h / 6) { ctx.fillStyle = `rgba(0,0,0,${rnd(0.1, 0.3)})`; ctx.fillRect(0, y, w, 2); }
    for (let i = 0; i < 500; i++) { ctx.fillStyle = `rgba(${rnd(110, 160)},${rnd(70, 100)},40,0.25)`; ctx.fillRect(rnd(0, w), rnd(0, h), rnd(10, 60), 1); }
  },
  paving(ctx, w, h) {
    ctx.fillStyle = '#8a8780'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 1200; i++) { const g = rnd(110, 160); ctx.fillStyle = `rgba(${g},${g},${g - 6},0.4)`; ctx.fillRect(rnd(0, w), rnd(0, h), rnd(2, 6), rnd(2, 6)); }
    ctx.strokeStyle = 'rgba(40,40,40,0.5)'; ctx.lineWidth = 2; ctx.strokeRect(1, 1, w - 2, h - 2);
  },
  water(ctx, w, h) {
    ctx.fillStyle = '#2aa6a0'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) { ctx.strokeStyle = `rgba(255,255,255,${rnd(0.05, 0.2)})`; ctx.beginPath(); const y = rnd(0, h), x = rnd(0, w); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 15, y - 4, x + 30, y); ctx.stroke(); }
  },
};

export function createViewer(canvas, onLevel) {
  const app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: true } });
  app.setCanvasFillMode(pc.FILLMODE_NONE);
  app.setCanvasResolution(pc.RESOLUTION_AUTO);
  app.scene.ambientLight = new pc.Color(0.3, 0.3, 0.33);
  app.start();
  const dev = app.graphicsDevice;

  const mat = (r, g, b, opts = {}) => {
    const m = new pc.StandardMaterial();
    m.diffuse = new pc.Color(r, g, b); m.gloss = opts.gloss ?? 0.15; m.useMetalness = true; m.metalness = 0;
    if (opts.opacity < 1) { m.opacity = opts.opacity; m.blendType = pc.BLEND_NORMAL; }
    if (opts.map) { m.diffuseMap = opts.map; m.diffuse = new pc.Color(1, 1, 1); }
    if (opts.tile) m.diffuseMapTiling = new pc.Vec2(opts.tile[0], opts.tile[1]);
    if (opts.double) { m.cull = pc.CULLFACE_NONE; m.twoSidedLighting = true; }
    m.update(); return m;
  };
  const tex = {};
  for (const k of Object.keys(TEX)) tex[k] = canvasTex(dev, 256, 256, TEX[k]);
  const M = {
    wall: mat(0.93, 0.91, 0.85), frame: mat(0.32, 0.2, 0.12), glass: mat(0.55, 0.78, 0.95, { opacity: 0.28, gloss: 0.9 }),
    ceil: mat(0.95, 0.94, 0.9), wood: mat(1, 1, 1, { map: tex.wood }), post: mat(0.35, 0.2, 0.1), rail: mat(0.85, 0.83, 0.78),
    roof: mat(1, 1, 1, { map: tex.roof, double: true, gloss: 0.1 }),
  };
  const texMat = (k, tx, ty) => mat(1, 1, 1, { map: tex[k], tile: [tx, ty] });

  const cam = new pc.Entity('cam');
  cam.addComponent('camera', { fov: 70, nearClip: 0.05, farClip: 400, clearColor: new pc.Color(0.62, 0.78, 0.94) });
  app.root.addChild(cam);
  const sun = new pc.Entity('sun');
  sun.addComponent('light', { type: 'directional', intensity: 1.15, color: new pc.Color(1, 0.94, 0.84), castShadows: true,
    shadowType: pc.SHADOW_PCF3_32F, shadowDistance: 90, shadowResolution: 4096, normalOffsetBias: 0.06, shadowBias: 0.25 });
  sun.setEulerAngles(48, 205, 0);
  app.root.addChild(sun);

  let house = null, segsByLevel = [[], []], world = null;
  const P = { x: 0, z: 0, yaw: 0, pitch: 0, h: 0, level: 0 };
  const keys = new Set();
  let active = false;

  function box(parent, m, cx, cy, cz, sx, sy, sz, shadow = true) {
    if (sx <= 0.001 || sy <= 0.001 || sz <= 0.001) return;
    const e = new pc.Entity();
    e.addComponent('render', { type: 'box', material: m, castShadows: shadow, receiveShadows: true });
    e.setLocalPosition(cx, cy, cz); e.setLocalScale(sx, sy, sz);
    parent.addChild(e);
  }
  const rectBox = (m, r, y0, y1, shadow = true) =>
    box(house, m, (r[0] + r[2]) / 2, (y0 + y1) / 2, (r[1] + r[3]) / 2, r[2] - r[0], y1 - y0, r[3] - r[1], shadow);

  // Hip roof: eave rect (expanded by `over`) rising to a ridge.
  function hipRoof(r, base, rise, over) {
    const [x0, z0, x1, z1] = r, w = x1 - x0, d = z1 - z0, inset = Math.min(w, d) / 2, slope = rise / inset; void slope;
    const ex0 = x0 - over, ex1 = x1 + over, ez0 = z0 - over, ez1 = z1 + over, ey = base, top = base + rise;
    const E = [[ex0, ey, ez0], [ex1, ey, ez0], [ex1, ey, ez1], [ex0, ey, ez1]];
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const Rg = w >= d ? [[x0 + inset, top, cz], [x1 - inset, top, cz]] : [[cx, top, z0 + inset], [cx, top, z1 - inset]];
    const faces = w >= d
      ? [[E[0], E[1], Rg[1], Rg[0]], [E[3], E[2], Rg[1], Rg[0]], [E[0], E[3], Rg[0]], [E[1], E[2], Rg[1]]]
      : [[E[0], E[3], Rg[1], Rg[0]], [E[1], E[2], Rg[1], Rg[0]], [E[0], E[1], Rg[0]], [E[3], E[2], Rg[1]]];
    const pos = [], nor = [], uv = [], idx = [];
    for (const f of faces) {
      const a = f[0], b = f[1], c = f[2];
      let n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
      if (n[1] < 0) n = n.map((v) => -v);
      const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
      const o = pos.length / 3;
      for (const p of f) { pos.push(...p); nor.push(...n); uv.push(Math.hypot(p[0] - a[0], p[2] - a[2]) / 1.1, (p[1] - a[1]) * 1.0 + (p[0] + p[2]) * 0.0); }
      for (let i = 1; i < f.length - 1; i++) idx.push(o, o + i, o + i + 1);
    }
    const mesh = new pc.Mesh(dev);
    mesh.setPositions(pos); mesh.setNormals(nor); mesh.setUvs(0, uv); mesh.setIndices(idx); mesh.update();
    const e = new pc.Entity();
    e.addComponent('render', { meshInstances: [new pc.MeshInstance(mesh, M.roof)], castShadows: true, receiveShadows: true });
    house.addChild(e);
  }

  function build(plan) {
    if (house) house.destroy();
    house = new pc.Entity('house'); app.root.addChild(house);
    segsByLevel = plan.levels.map(() => []);
    world = plan;
    let minX = 1e9, minZ = 1e9, maxX = -1e9, maxZ = -1e9;

    plan.levels.forEach((lv, li) => {
      const segs = segsByLevel[li];
      lv.walls.forEach((w, wi) => {
        const { dx, dy, L } = wallInfo(w);
        if (L < 0.05) return;
        for (const p of [w.a, w.b]) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
        const T = w.t ?? WALL_T, H = w.h ?? lv.wallH, base = w.base ?? lv.elev;
        const mw = w.h && w.h < 1.5 && w.base === undefined ? M.rail : M.wall;
        const ang = Math.atan2(dy, dx);
        const root = new pc.Entity();
        root.setPosition((w.a[0] + w.b[0]) / 2, 0, (w.a[1] + w.b[1]) / 2);
        root.setEulerAngles(0, -ang * 180 / Math.PI, 0);
        house.addChild(root);
        const ops = openingsFor(lv, wi);
        const piece = (d0, d1, y0, y1, m = mw, t = T) =>
          box(root, m, (d0 + d1) / 2 - L / 2, base + (y0 + y1) / 2, 0, d1 - d0, y1 - y0, t);
        let cur = -T / 2;
        const solid = [];
        for (const o of ops) {
          const lo = o.d - o.w / 2, hi = o.d + o.w / 2, top = Math.min(o.sill + o.h, H);
          piece(cur, lo, 0, H); solid.push([cur, lo]); cur = hi;
          if (o.sill > 0) { piece(lo, hi, 0, o.sill); if (o.type === 'window') solid.push([lo, hi]); }
          piece(lo, hi, top, H);
          if (o.type === 'window') {
            piece(lo, hi, o.sill, top, M.glass, 0.03);
            const f = 0.05;
            piece(lo, hi, o.sill - f, o.sill, M.frame, T + 0.02); piece(lo, hi, top, top + f, M.frame, T + 0.02);
            piece(o.d - 0.02, o.d + 0.02, o.sill, top, M.frame, 0.05);
          } else if (o.type !== 'gate') {
            const f = 0.04;
            piece(lo - f, lo, 0, top + f, M.frame, T + 0.02); piece(hi, hi + f, 0, top + f, M.frame, T + 0.02);
            piece(lo - f, hi + f, top, top + f, M.frame, T + 0.02);
          }
        }
        piece(cur, L + T / 2, 0, H); solid.push([cur, L + T / 2]);
        const ux = dx / L, uy = dy / L;
        for (const [a, b] of solid) if (b - a > 0.01)
          segs.push([w.a[0] + ux * a, w.a[1] + uy * a, w.a[0] + ux * b, w.a[1] + uy * b]);
      });
      for (const s of lv.slabs || []) {
        const top = lv.elev + lv.wallH + 0.15;
        rectBox(li === 0 ? M.ceil : M.wood, s, top - 0.15, top);
      }
      for (const [x, z] of lv.posts || []) box(house, M.post, x, lv.elev + lv.wallH / 2, z, 0.25, lv.wallH, 0.25);
      for (const rf of lv.roofs || []) hipRoof(rf.r, rf.base, rf.rise, rf.over);
    });

    if (minX > maxX) { minX = minZ = 0; maxX = maxZ = 4; }
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2, fw = maxX - minX, fd = maxZ - minZ;
    // ground + lawn
    box(house, texMat('grass', (fw + 60) / 2, (fd + 60) / 2), cx, -0.06, cz, fw + 60, 0.1, fd + 60, false);
    if (plan.plinth) {
      const r = plan.plinth.r;
      rectBox(texMat('stone', (r[2] - r[0]) / 1.2, (r[3] - r[1]) / 1.2), r, 0, plan.plinth.h);
    } else {
      const lv = plan.levels[0];
      box(house, texMat('stone', fw / 1.2, fd / 1.2), cx, lv.elev - 0.05, cz, fw + 0.2, 0.1, fd + 0.2);
    }
    for (const a of plan.areas || []) {
      const w = a.r[2] - a.r[0], d = a.r[3] - a.r[1];
      rectBox(texMat(a.kind === 'water' ? 'water' : 'paving', w / 1.5, d / 1.5), a.r, 0, a.top, false);
    }
    // collision extras (ground level only)
    for (const r of plan.blockers || []) {
      segsByLevel[0].push([r[0], r[1], r[2], r[1]], [r[2], r[1], r[2], r[3]], [r[2], r[3], r[0], r[3]], [r[0], r[3], r[0], r[1]]);
    }
    for (const s of plan.plinthFront || []) segsByLevel[0].push(s);
    // visible steps for ramps
    for (const rp of (plan.ramps || [])) {
      const n = Math.max(2, Math.round(Math.abs(rp.h1 - rp.h0) / 0.17)), y0 = rp.y0, y1 = rp.y1;
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n, yy0 = y0 + (y1 - y0) * t0, yy1 = y0 + (y1 - y0) * t1, h = rp.h0 + (rp.h1 - rp.h0) * t1;
        if (rp.h0 === 0) { // outside entry steps: solid
          box(house, M.ceil, (rp.x0 + rp.x1) / 2, h / 2, (yy0 + yy1) / 2, rp.x1 - rp.x0, h, Math.abs(yy1 - yy0));
        } else { // stair: thin treads with a dark core
          box(house, M.wood, (rp.x0 + rp.x1) / 2, h - 0.04, (yy0 + yy1) / 2, rp.x1 - rp.x0, 0.08, Math.abs(yy1 - yy0));
        }
      }
    }
    // interior lights
    for (const [x, z, li] of plan.lights || []) {
      const lv = plan.levels[li] || plan.levels[0], e = new pc.Entity();
      e.addComponent('light', { type: 'omni', color: new pc.Color(1, 0.84, 0.62), intensity: 1.1, range: 7, castShadows: false });
      e.setPosition(x, lv.elev + lv.wallH - 0.4, z);
      house.addChild(e);
    }
    const s = plan.start || [cx, cz];
    P.x = s[0]; P.z = s[1]; P.yaw = 0; P.pitch = 0; P.h = hAt(P.x, P.z, 0); P.level = 0;
  }

  function hAt(x, z, lvl) {
    for (const r of world?.ramps || []) {
      const zlo = Math.min(r.y0, r.y1), zhi = Math.max(r.y0, r.y1);
      if (x >= r.x0 && x <= r.x1 && z >= zlo && z <= zhi) {
        const t = Math.min(1, Math.max(0, (z - r.y0) / (r.y1 - r.y0)));
        return r.h0 + (r.h1 - r.h0) * t;
      }
    }
    const pl = world?.plinth;
    if (pl && x >= pl.r[0] && x <= pl.r[2] && z >= pl.r[1] && z <= pl.r[3]) return lvl ? world.levels[1].elev : pl.h;
    if (!pl && world) return lvl ? world.levels[1]?.elev ?? 0 : world.levels[0].elev;
    return 0;
  }

  function collide() {
    const r = RADIUS + WALL_T / 2, segs = segsByLevel[P.level] || [];
    for (let it = 0; it < 3; it++) for (const [x1, y1, x2, y2] of segs) {
      const sx = x2 - x1, sy = y2 - y1, l2 = sx * sx + sy * sy || 1;
      const t = Math.max(0, Math.min(1, ((P.x - x1) * sx + (P.z - y1) * sy) / l2));
      const qx = x1 + sx * t, qy = y1 + sy * t, dx = P.x - qx, dy = P.z - qy, d = Math.hypot(dx, dy);
      if (d < r && d > 1e-6) { P.x = qx + (dx / d) * r; P.z = qy + (dy / d) * r; }
    }
  }

  app.on('update', (dt) => {
    if (!active) return;
    P.yaw -= ((keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0)) * 1.8 * dt;
    const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const str = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const sp = SPEED * (keys.has('ShiftLeft') ? 2 : 1) * dt;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
    P.x += (fx * fwd + rx * str) * sp; P.z += (fz * fwd + rz * str) * sp;
    collide();
    const target = hAt(P.x, P.z, P.level);
    P.h += (target - P.h) * Math.min(1, dt * 14);
    const lvl = P.h > UP_H ? 1 : 0;
    if (lvl !== P.level) { P.level = lvl; onLevel?.(lvl); }
    if (P.free) return;
    cam.setPosition(P.x, P.h + EYE, P.z);
    cam.setEulerAngles(P.pitch * 180 / Math.PI, P.yaw * 180 / Math.PI, 0);
  });

  window.addEventListener('keydown', (e) => keys.add(e.code));
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  canvas.addEventListener('click', () => canvas.requestPointerLock?.());
  let drag = null;
  canvas.addEventListener('mousedown', (e) => (drag = { x: e.clientX, y: e.clientY }));
  window.addEventListener('mouseup', () => (drag = null));
  window.addEventListener('mousemove', (e) => {
    if (!active) return;
    let mx = 0, my = 0;
    if (document.pointerLockElement === canvas) { mx = e.movementX; my = e.movementY; }
    else if (drag) { mx = e.clientX - drag.x; my = e.clientY - drag.y; drag = { x: e.clientX, y: e.clientY }; }
    P.yaw -= mx * 0.0025; P.pitch = Math.max(-1.3, Math.min(1.3, P.pitch - my * 0.0025));
  });

  return {
    build,
    show(on) {
      active = on; canvas.style.display = on ? 'block' : 'none';
      if (!on) { document.exitPointerLock?.(); keys.clear(); }
      else app.resizeCanvas(canvas.clientWidth, canvas.clientHeight);
    },
    resize() { if (active) app.resizeCanvas(canvas.clientWidth, canvas.clientHeight); },
    _P: P, _cam: cam,
  };
}
