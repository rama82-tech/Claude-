/* Tiny 3D stage: every object is a flat DOM plane placed in world space.
   One matrix3d per plane = Projection * View * Model, so I can project any point
   (the red line!) with the exact same math the browser uses to draw the plane. */
(function () {
  const W = 1920, H = 1080, CX = 960, CY = 540;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const prog = (t, a, b) => clamp((t - a) / (b - a));

  // ---- easing (all take 0..1)
  const E = {
    lin: (t) => t,
    in2: (t) => t * t,
    out2: (t) => 1 - (1 - t) * (1 - t),
    inOut2: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
    in3: (t) => t * t * t,
    out3: (t) => 1 - Math.pow(1 - t, 3),
    inOut3: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    out4: (t) => 1 - Math.pow(1 - t, 4),
    out5: (t) => 1 - Math.pow(1 - t, 5),
    inOut4: (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2),
    expoOut: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
    expoInOut: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2),
    smooth: (t) => t * t * (3 - 2 * t),
    // damped spring-ish settle (position may overshoot a hair; never used for opacity)
    settle: (t) => {
      if (t <= 0) return 0; if (t >= 1) return 1;
      return 1 - Math.exp(-7 * t) * Math.cos(9 * t) * (1 - t * 0.0);
    },
    backOut: (t, s = 1.2) => { const c3 = s + 1; return 1 + c3 * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2); },
  };
  const ease = (fn, t, a, b) => fn(prog(t, a, b));

  // ---- 4x4 column-major matrices (CSS matrix3d order)
  const I4 = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  function mul(a, b) { // a * b
    const o = new Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    return o;
  }
  const T = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
  const Sc = (x, y, z) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
  const RX = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
  const RY = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
  const RZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; };
  const deg = Math.PI / 180;

  // ---- camera: orbit around a target. F is focal length in px.
  // cam = {x,y,z (target), yaw,pitch,roll (deg), D (distance), F}
  function viewProj(cam) {
    const F = cam.F, D = cam.D;
    let V = T(-cam.x, -cam.y, -cam.z);
    V = mul(RY(cam.yaw * deg), V);
    V = mul(RX(cam.pitch * deg), V);
    V = mul(RZ(cam.roll * deg), V);
    // projection: x' = F x + CX (D - z), y' = F y + CY (D - z), w = D - z
    const P = [F, 0, 0, 0, 0, F, 0, 0, -CX, -CY, 1, -1, CX * D, CY * D, 0, D];
    return { V, P, VP: mul(P, V), D, F };
  }
  function applyM(m, x, y, z) {
    const X = m[0] * x + m[4] * y + m[8] * z + m[12];
    const Y = m[1] * x + m[5] * y + m[9] * z + m[13];
    const Wn = m[3] * x + m[7] * y + m[11] * z + m[15];
    return [X / Wn, Y / Wn, Wn];
  }
  // world point -> screen
  function project(vp, x, y, z) { return applyM(vp.VP, x, y, z); }
  // screen point + world depth z -> world x,y (inverse on a plane of constant z, ignoring rotation: only for small-roll helpers)
  function planeModel(p) {
    // p: {x,y,z, rx,ry,rz (deg), sx,sy, ox,oy (pivot px in local)}
    let M = T(p.x, p.y, p.z);
    M = mul(M, RZ((p.rz || 0) * deg));
    M = mul(M, RY((p.ry || 0) * deg));
    M = mul(M, RX((p.rx || 0) * deg));
    M = mul(M, Sc(p.sx == null ? 1 : p.sx, p.sy == null ? (p.sx == null ? 1 : p.sx) : p.sy, 1));
    M = mul(M, T(-(p.ox || 0), -(p.oy || 0), 0));
    return M;
  }

  // ---- keyframed values with smooth (Catmull-Rom) interpolation so the camera never stops dead
  function crPath(keys) {
    // keys: [[t, v], ...] sorted by t. returns f(t)
    return function (t) {
      const n = keys.length;
      if (t <= keys[0][0]) return keys[0][1];
      if (t >= keys[n - 1][0]) return keys[n - 1][1];
      let i = 0; while (i < n - 2 && t > keys[i + 1][0]) i++;
      const [t0, v0] = keys[i], [t1, v1] = keys[i + 1];
      const vm = i > 0 ? keys[i - 1] : [t0 - (t1 - t0), v0 - (v1 - v0)];
      const vp = i < n - 2 ? keys[i + 2] : [t1 + (t1 - t0), v1 + (v1 - v0)];
      const h = t1 - t0, u = (t - t0) / h;
      // tangents (non-uniform catmull-rom, scaled to segment)
      const m0 = ((v1 - vm[1]) / (t1 - vm[0])) * h;
      const m1 = ((vp[1] - v0) / (vp[0] - t0)) * h;
      const u2 = u * u, u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * m1;
    };
  }

  window.ENG = { W, H, CX, CY, clamp, lerp, prog, E, ease, I4, mul, T, Sc, RX, RY, RZ, deg, viewProj, applyM, project, planeModel, crPath };
})();
