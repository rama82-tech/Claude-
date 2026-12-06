import * as pc from 'playcanvas';
import { WALL_H, WALL_T, wallInfo, openingsFor } from './plan.js';

const EYE = 1.6, RADIUS = 0.25, SPEED = 2.6;

export function createViewer(canvas) {
  const app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: true } });
  app.setCanvasFillMode(pc.FILLMODE_NONE);
  app.setCanvasResolution(pc.RESOLUTION_AUTO);
  app.scene.ambientLight = new pc.Color(0.5, 0.5, 0.52);
  app.start();

  const mat = (r, g, b, opacity = 1) => {
    const m = new pc.StandardMaterial();
    m.diffuse = new pc.Color(r, g, b); m.gloss = 0.2; m.useMetalness = true; m.metalness = 0;
    if (opacity < 1) { m.opacity = opacity; m.blendType = pc.BLEND_NORMAL; }
    m.update(); return m;
  };
  const M = {
    wall: mat(0.93, 0.92, 0.88), floor: mat(0.55, 0.38, 0.24), ceil: mat(0.97, 0.97, 0.97),
    glass: mat(0.55, 0.78, 0.95, 0.3), frame: mat(0.3, 0.3, 0.32),
  };

  const cam = new pc.Entity('cam');
  cam.addComponent('camera', { fov: 70, nearClip: 0.05, farClip: 200, clearColor: new pc.Color(0.6, 0.78, 0.95) });
  app.root.addChild(cam);
  const sun = new pc.Entity('sun');
  sun.addComponent('light', { type: 'directional', intensity: 1.0, color: new pc.Color(1, 0.96, 0.9) });
  sun.setEulerAngles(55, 30, 0);
  app.root.addChild(sun);

  let house = null, segs = [];
  const P = { x: 0, z: 0, yaw: 0, pitch: 0 };
  const keys = new Set();
  let active = false;

  function box(parent, m, cx, cy, cz, sx, sy, sz) {
    if (sx <= 0.001 || sy <= 0.001 || sz <= 0.001) return;
    const e = new pc.Entity();
    e.addComponent('render', { type: 'box', material: m, castShadows: false });
    e.setLocalPosition(cx, cy, cz); e.setLocalScale(sx, sy, sz);
    parent.addChild(e);
  }

  function build(plan) {
    if (house) house.destroy();
    house = new pc.Entity('house'); app.root.addChild(house);
    segs = [];
    let minX = 1e9, minZ = 1e9, maxX = -1e9, maxZ = -1e9;
    plan.walls.forEach((w, wi) => {
      const { dx, dy, L } = wallInfo(w);
      if (L < 0.05) return;
      for (const p of [w.a, w.b]) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
      const ang = Math.atan2(dy, dx);
      const root = new pc.Entity();
      root.setPosition((w.a[0] + w.b[0]) / 2, 0, (w.a[1] + w.b[1]) / 2);
      root.setEulerAngles(0, -ang * 180 / Math.PI, 0);
      house.addChild(root);
      const ops = openingsFor(plan, wi);
      // piece in distance coords [d0,d1], y range [y0,y1]
      const piece = (d0, d1, y0, y1, m = M.wall, t = WALL_T) =>
        box(root, m, (d0 + d1) / 2 - L / 2, (y0 + y1) / 2, 0, d1 - d0, y1 - y0, t);
      let cur = -WALL_T / 2;
      const solid = []; // collision intervals
      for (const o of ops) {
        const lo = o.d - o.w / 2, hi = o.d + o.w / 2;
        piece(cur, lo, 0, WALL_H); solid.push([cur, lo]); cur = hi;
        if (o.sill > 0) { piece(lo, hi, 0, o.sill); if (o.type === 'window') solid.push([lo, hi]); }
        piece(lo, hi, o.sill + o.h, WALL_H);
        if (o.type === 'window') {
          piece(lo, hi, o.sill, o.sill + o.h, M.glass, 0.03);
          const f = 0.05; // frame
          piece(lo, hi, o.sill - f, o.sill, M.frame, WALL_T + 0.02);
          piece(lo, hi, o.sill + o.h, o.sill + o.h + f, M.frame, WALL_T + 0.02);
          piece(o.d - 0.02, o.d + 0.02, o.sill, o.sill + o.h, M.frame, 0.05);
        } else {
          piece(lo - 0.04, lo, 0, o.h + 0.04, M.frame, WALL_T + 0.02);
          piece(hi, hi + 0.04, 0, o.h + 0.04, M.frame, WALL_T + 0.02);
          piece(lo - 0.04, hi + 0.04, o.h, o.h + 0.04, M.frame, WALL_T + 0.02);
        }
      }
      piece(cur, L + WALL_T / 2, 0, WALL_H); solid.push([cur, L + WALL_T / 2]);
      const ux = dx / L, uy = dy / L;
      for (const [a, b] of solid) if (b - a > 0.01)
        segs.push([w.a[0] + ux * a, w.a[1] + uy * a, w.a[0] + ux * b, w.a[1] + uy * b]);
    });
    if (minX > maxX) { minX = minZ = 0; maxX = maxZ = 4; }
    const pad = 1.5, fw = maxX - minX + pad * 2, fd = maxZ - minZ + pad * 2, cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    box(house, M.floor, cx, -0.05, cz, maxX - minX + 0.2, 0.1, maxZ - minZ + 0.2);
    box(house, M.ceil, cx, WALL_H + 0.05, cz, maxX - minX + 0.2, 0.1, maxZ - minZ + 0.2);
    box(house, mat(0.35, 0.55, 0.3), cx, -0.12, cz, fw * 3, 0.1, fd * 3); // lawn
    const s = plan.start || [cx, cz];
    P.x = s[0]; P.z = s[1]; P.yaw = 0; P.pitch = 0;
  }

  function collide() {
    const r = RADIUS + WALL_T / 2;
    for (let it = 0; it < 3; it++) for (const [x1, y1, x2, y2] of segs) {
      const sx = x2 - x1, sy = y2 - y1, l2 = sx * sx + sy * sy || 1;
      const t = Math.max(0, Math.min(1, ((P.x - x1) * sx + (P.z - y1) * sy) / l2));
      const qx = x1 + sx * t, qy = y1 + sy * t, dx = P.x - qx, dy = P.z - qy, d = Math.hypot(dx, dy);
      if (d < r && d > 1e-6) { P.x = qx + (dx / d) * r; P.z = qy + (dy / d) * r; }
    }
  }

  app.on('update', (dt) => {
    if (!active) return;
    const look = ((keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0)) * 1.8 * dt;
    P.yaw -= look;
    const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const str = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const sp = SPEED * (keys.has('ShiftLeft') ? 2 : 1) * dt;
    // yaw 0 faces -z (PlayCanvas camera forward); yaw rotates about Y
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
    P.x += (fx * fwd + rx * str) * sp; P.z += (fz * fwd + rz * str) * sp;
    collide();
    cam.setPosition(P.x, EYE, P.z);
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
    _P: P,
  };
}
