// Preview renderer for scenes exported from the AE mock. Runs in the browser (canvas 2D).
// It evaluates the keyframes the MCP tools wrote, with After Effects' speed/influence
// temporal easing, parenting, shape groups, trim paths, and approximations of
// Venetian Blinds, Roughen Edges, wiggle() and Noise.
(function () {
  const HOLD = 6614, LINEAR = 6612;
  let scene, W, H, canvas, ctx, byName, grainTiles = [];

  // ----------------------------------------------------------- utilities
  const find = (g, name) => g && g.children && g.children.find((c) => c.name === name || c.matchName === name);
  const path = (g, ...names) => names.reduce((n, k) => find(n, k), g);
  function hash(n) { n = Math.sin(n * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); }
  function noise1(seed, x) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return (hash(seed * 91 + i) * (1 - u) + hash(seed * 91 + i + 1) * u) * 2 - 1; }
  function noise3(x, y, z) {
    const s = (a, b, c) => hash(a * 12.9898 + b * 78.233 + c * 37.719);
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf), L = (a, b, t) => a + (b - a) * t;
    return L(L(L(s(xi, yi, zi), s(xi + 1, yi, zi), u), L(s(xi, yi + 1, zi), s(xi + 1, yi + 1, zi), u), v),
      L(L(s(xi, yi, zi + 1), s(xi + 1, yi, zi + 1), u), L(s(xi, yi + 1, zi + 1), s(xi + 1, yi + 1, zi + 1), u), v), w) * 2 - 1;
  }

  // ------------------------------------------------- AE temporal easing
  function bezierY(x1, y1, x2, y2, x) {
    // cubic from (0,0) (x1,y1) (x2,y2) (1,1); solve for u where X(u)=x
    let lo = 0, hi = 1, u = x;
    for (let i = 0; i < 40; i++) {
      const X = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u;
      if (Math.abs(X - x) < 1e-6) break;
      if (X < x) lo = u; else hi = u;
      u = (lo + hi) / 2;
    }
    return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
  }
  const isArr = Array.isArray;
  function dist(a, b) {
    if (typeof a === "number") return b - a;
    if (isArr(a)) return Math.hypot(...a.map((x, i) => b[i] - x)) || 0;
    return 1;
  }
  function progress(k0, k1, t) {
    const dt = k1.t - k0.t, x = (t - k0.t) / dt;
    if (k0.oT === LINEAR && k1.iT === LINEAR) return x;
    const d = dist(k0.v, k1.v) || 1;
    let x1 = 1 / 3, y1 = 1 / 3, x2 = 2 / 3, y2 = 2 / 3;
    if (k0.oT !== LINEAR && k0.oE) { const e = k0.oE[0]; x1 = e.influence / 100; y1 = (e.speed * dt * x1) / d; }
    if (k1.iT !== LINEAR && k1.iE) { const e = k1.iE[0]; const xi = e.influence / 100; x2 = 1 - xi; y2 = 1 - (e.speed * dt * xi) / d; }
    return bezierY(x1, y1, x2, y2, x);
  }
  function lerp(a, b, p, wrap) {
    if (typeof a === "number") { if (wrap) { const d = ((b - a + 540) % 360) - 180; return a + d * p; } return a + (b - a) * p; }
    if (isArr(a)) return a.map((x, i) => lerp(x, b[i], p, wrap));
    if (a && a.vertices) return { vertices: lerp(a.vertices, b.vertices, p), inTangents: lerp(a.inTangents, b.inTangents, p), outTangents: lerp(a.outTangents, b.outTangents, p), closed: a.closed };
    return p < 1 ? a : b;
  }
  function val(prop, t, wrap) {
    if (!prop) return undefined;
    const k = prop.keys;
    if (!k || !k.length) return prop.value;
    if (t <= k[0].t) return k[0].v;
    if (t >= k[k.length - 1].t) return k[k.length - 1].v;
    for (let i = 0; i < k.length - 1; i++) {
      if (t >= k[i].t && t < k[i + 1].t) {
        if (k[i].oT === HOLD) return k[i].v;
        return lerp(k[i].v, k[i + 1].v, progress(k[i], k[i + 1], t), wrap);
      }
    }
    return k[k.length - 1].v;
  }

  // ------------------------------------------------- expressions we know
  function evalProp(layer, prop, t, wrap) {
    let v = val(prop, t, wrap);
    const ex = prop && prop.expression;
    if (!ex) return v;
    let m;
    if ((m = /^time\s*\*\s*([\d.]+)/.exec(ex))) return t * parseFloat(m[1]);
    if (/wiggle\(/.test(ex) && (m = /thisComp\.layer\("(.+?)"\)/.exec(ex))) {
      const c = byName[m[1]], fx = path(c.root, "ADBE Effect Parade");
      const freq = val(path(fx, "frequency", "Slider"), t), amp = val(path(fx, "intensity", "Slider"), t);
      const seed = scene.layers.indexOf(layer) + 1;
      return v.map((x, i) => (i < 2 ? x + amp * noise1(seed * 3 + i, t * freq) : x));
    }
    return v;
  }

  // ---------------------------------------------------------- transforms
  function localMatrix(l, t) {
    const tr = path(l.root, "ADBE Transform Group");
    const a = val(find(tr, "ADBE Anchor Point"), t), p = evalProp(l, find(tr, "ADBE Position"), t);
    const s = val(find(tr, "ADBE Scale"), t), r = (val(find(tr, "ADBE Rotate Z"), t) * Math.PI) / 180;
    let sx = s[0] / 100, sy = s[1] / 100;
    if (l.threeD) {
      const o = val(find(tr, "ADBE Orientation"), t, true), rx = val(find(tr, "ADBE Rotate X"), t);
      const ax = (((o[0] + rx) % 360) * Math.PI) / 180, ay = (o[1] * Math.PI) / 180;
      sy *= Math.cos(ax); sx *= Math.cos(ay);
    }
    const c = Math.cos(r), n = Math.sin(r);
    return [c * sx, n * sx, -n * sy, c * sy, p[0] - (c * sx * a[0] - n * sy * a[1]), p[1] - (n * sx * a[0] + c * sy * a[1])];
  }
  const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
  function worldMatrix(l, t) { const m = localMatrix(l, t); return l.parent ? mul(worldMatrix(byName[l.parent], t), m) : m; }

  // -------------------------------------------------------------- shapes
  const hex = (c) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
  function tracePath(p, sh) {
    const v = sh.vertices, it = sh.inTangents, ot = sh.outTangents, n = v.length;
    if (!n) return;
    p.moveTo(v[0][0], v[0][1]);
    const seg = (i, j) => p.bezierCurveTo(v[i][0] + ot[i][0], v[i][1] + ot[i][1], v[j][0] + it[j][0], v[j][1] + it[j][1], v[j][0], v[j][1]);
    for (let i = 0; i < n - 1; i++) seg(i, i + 1);
    if (sh.closed) { seg(n - 1, 0); p.closePath(); }
  }
  function sampleShape(sh, step = 3) {
    const v = sh.vertices, it = sh.inTangents, ot = sh.outTangents, n = v.length, pts = [];
    const segs = sh.closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % n, P0 = v[i], P1 = [v[i][0] + ot[i][0], v[i][1] + ot[i][1]], P2 = [v[j][0] + it[j][0], v[j][1] + it[j][1]], P3 = v[j];
      const len = Math.hypot(P3[0] - P0[0], P3[1] - P0[1]) + 1, m = Math.max(2, Math.ceil(len / step));
      for (let k = 0; k < m; k++) {
        const u = k / m, a = (1 - u) ** 3, b = 3 * (1 - u) ** 2 * u, c = 3 * (1 - u) * u * u, d = u ** 3;
        pts.push([a * P0[0] + b * P1[0] + c * P2[0] + d * P3[0], a * P0[1] + b * P1[1] + c * P2[1] + d * P3[1]]);
      }
    }
    if (!sh.closed) pts.push(v[n - 1]);
    return pts;
  }
  function rectShape(size, pos, round) {
    const [w, h] = size, x = pos[0] - w / 2, y = pos[1] - h / 2, r = Math.min(round || 0, w / 2, h / 2), k = 0.5523 * r;
    if (!r) return { vertices: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], inTangents: [[0, 0], [0, 0], [0, 0], [0, 0]], outTangents: [[0, 0], [0, 0], [0, 0], [0, 0]], closed: true };
    return {
      vertices: [[x + r, y], [x + w - r, y], [x + w, y + r], [x + w, y + h - r], [x + w - r, y + h], [x + r, y + h], [x, y + h - r], [x, y + r]],
      inTangents: [[-k, 0], [0, 0], [0, -k], [0, 0], [k, 0], [0, 0], [0, k], [0, 0]],
      outTangents: [[0, 0], [k, 0], [0, 0], [0, k], [0, 0], [-k, 0], [0, 0], [0, -k]], closed: true,
    };
  }
  function ellipseShape(size) {
    const rx = size[0] / 2, ry = size[1] / 2, k = 0.5523;
    return { vertices: [[0, -ry], [rx, 0], [0, ry], [-rx, 0]], inTangents: [[-rx * k, 0], [0, -ry * k], [rx * k, 0], [0, ry * k]], outTangents: [[rx * k, 0], [0, ry * k], [-rx * k, 0], [0, -ry * k]], closed: true };
  }
  function roughen(pts, fx, t) {
    const border = val(find(fx, "Border"), t), sc = Math.max(1, val(find(fx, "Scale"), t)), evo = evalProp(null, find(fx, "Evolution"), t) / 360;
    const n = pts.length, out = [];
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n], nx = -(b[1] - a[1]), ny = b[0] - a[0], L = Math.hypot(nx, ny) || 1;
      const p = pts[i], f = 1 / sc;
      const d = border * (noise3(p[0] * f, p[1] * f, evo) * 0.7 + noise3(p[0] * f * 3.1, p[1] * f * 3.1, evo * 2) * 0.3);
      out.push([p[0] + (nx / L) * d, p[1] + (ny / L) * d]);
    }
    return out;
  }

  function drawGroup(g, t, layerFx) {
    const contents = find(g, "ADBE Vectors Group") || g;
    const paths = [];
    for (const c of contents.children) {
      if (c.matchName === "ADBE Vector Group") { drawVectorGroup(c, t, layerFx); continue; }
      if (c.matchName === "ADBE Vector Shape - Group") paths.push(val(find(c, "ADBE Vector Shape"), t));
      if (c.matchName === "ADBE Vector Shape - Rect") paths.push(rectShape(val(find(c, "ADBE Vector Rect Size"), t), val(find(c, "ADBE Vector Rect Position"), t), val(find(c, "ADBE Vector Rect Roundness"), t)));
      if (c.matchName === "ADBE Vector Shape - Ellipse") paths.push(ellipseShape(val(find(c, "ADBE Vector Ellipse Size"), t)));
    }
    const trim = contents.children.find((c) => c.matchName === "ADBE Vector Filter - Trim");
    const rough = layerFx && layerFx.children.find((c) => c.matchName === "ADBE Roughen Edges");
    const build = () => {
      const p = new Path2D();
      for (const sh of paths) {
        if (trim || rough) {
          let pts = sampleShape(sh);
          if (trim) {
            const s = val(find(trim, "ADBE Vector Trim Start"), t) / 100, e = val(find(trim, "ADBE Vector Trim End"), t) / 100;
            pts = pts.slice(Math.floor(s * (pts.length - 1)), Math.ceil(e * (pts.length - 1)) + 1);
            if (e <= s || pts.length < 2) continue;
          }
          if (rough) pts = roughen(pts, rough, t);
          p.moveTo(pts[0][0], pts[0][1]);
          for (const q of pts.slice(1)) p.lineTo(q[0], q[1]);
          if (sh.closed && !trim) p.closePath();
        } else tracePath(p, sh);
      }
      return p;
    };
    const p2 = build();
    for (const c of contents.children) {
      if (c.matchName === "ADBE Vector Graphic - Fill") {
        ctx.fillStyle = hex(val(find(c, "ADBE Vector Fill Color"), t));
        const op = val(find(c, "ADBE Vector Fill Opacity"), t);
        ctx.globalAlpha *= op / 100; ctx.fill(p2, "nonzero"); ctx.globalAlpha /= op / 100;
      }
      if (c.matchName === "ADBE Vector Graphic - Stroke") {
        ctx.strokeStyle = hex(val(find(c, "ADBE Vector Stroke Color"), t));
        ctx.lineWidth = val(find(c, "ADBE Vector Stroke Width"), t);
        ctx.lineCap = val(find(c, "ADBE Vector Stroke Line Cap"), t) === 2 ? "round" : "butt";
        ctx.stroke(p2);
      }
    }
  }
  function drawVectorGroup(g, t, layerFx) {
    const tr = find(g, "ADBE Vector Transform Group");
    ctx.save();
    if (tr) {
      const a = val(find(tr, "ADBE Vector Anchor"), t), p = val(find(tr, "ADBE Vector Position"), t), s = val(find(tr, "ADBE Vector Scale"), t), r = val(find(tr, "ADBE Vector Rotation"), t);
      ctx.translate(p[0], p[1]); ctx.rotate((r * Math.PI) / 180); ctx.scale(s[0] / 100, s[1] / 100); ctx.translate(-a[0], -a[1]);
      ctx.globalAlpha *= val(find(tr, "ADBE Vector Group Opacity"), t) / 100;
    }
    drawGroup(g, t, layerFx);
    ctx.restore();
  }

  // ----------------------------------------------------------- layers
  function drawLayerContent(l, t) {
    const fx = path(l.root, "ADBE Effect Parade");
    if (l.kind === "shape") { for (const g of path(l.root, "ADBE Root Vectors Group").children) drawVectorGroup(g, t, fx); }
    else if (l.kind === "solid") { ctx.fillStyle = hex(l.solid.color); ctx.fillRect(0, 0, l.solid.width, l.solid.height); }
    else if (l.kind === "text") {
      const d = val(path(l.root, "ADBE Text Properties", "ADBE Text Document"), t);
      ctx.font = `${d.fontSize}px "${d.font}"`;
      ctx.letterSpacing = `${((d.tracking || 0) / 1000) * d.fontSize}px`;
      ctx.textAlign = d.justification === 7415 ? "center" : d.justification === 7414 ? "right" : "left";
      ctx.fillStyle = hex(d.fillColor);
      ctx.fillText(d.text, 0, 0);
    }
  }
  function blinds(fx, t, target) {
    const c = val(find(fx, "Transition Completion"), t) / 100;
    if (c <= 0) return;
    const ang = (val(find(fx, "Direction"), t) * Math.PI) / 180, w = val(find(fx, "Width"), t) || 10;
    const g = target.getContext("2d");
    g.save(); g.globalCompositeOperation = "destination-out"; g.translate(W / 2, H / 2); g.rotate(ang);
    const R = Math.hypot(W, H);
    for (let y = -R; y < R; y += w) g.fillRect(-R, y, 2 * R, w * c + 0.5);
    g.restore();
  }
  function drawLayer(l, t) {
    if (!l.enabled || t < l.inPoint || t >= l.outPoint || l.kind === "null") return;
    const fx = path(l.root, "ADBE Effect Parade");
    if (l.kind === "adjustment") {
      if (find(fx, "ADBE Noise")) grain(val(find(find(fx, "ADBE Noise"), "Amount of Noise"), t), t);
      return;
    }
    const op = val(path(l.root, "ADBE Transform Group", "ADBE Opacity"), t) / 100;
    if (op <= 0) return;
    const vb = find(fx, "ADBE Venetian Blinds");
    let target = ctx, off = null;
    if (vb) { off = document.createElement("canvas"); off.width = W; off.height = H; target = off.getContext("2d"); }
    const keep = ctx; ctx = target;
    ctx.save();
    const m = worldMatrix(l, t);
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    ctx.globalAlpha = op;
    drawLayerContent(l, t);
    ctx.restore();
    ctx = keep;
    if (vb) { blinds(vb, t, off); ctx.drawImage(off, 0, 0); }
  }
  function grain(amount, t) {
    const tile = grainTiles[Math.floor(t * 24) % grainTiles.length];
    ctx.save(); ctx.globalAlpha = Math.min(1, amount / 16); ctx.globalCompositeOperation = "overlay";
    ctx.fillStyle = ctx.createPattern(tile, "repeat"); ctx.fillRect(0, 0, W, H); ctx.restore();
  }

  window.loadScene = function (s) {
    scene = s; W = s.width; H = s.height;
    canvas = document.getElementById("c"); canvas.width = W; canvas.height = H; ctx = canvas.getContext("2d");
    byName = Object.fromEntries(s.layers.map((l) => [l.name, l]));
    for (let i = 0; i < 6; i++) {
      const g = document.createElement("canvas"); g.width = g.height = 256;
      const x = g.getContext("2d"), im = x.createImageData(256, 256);
      for (let p = 0; p < im.data.length; p += 4) { const v = 128 + (Math.random() - 0.5) * 110; im.data[p] = im.data[p + 1] = im.data[p + 2] = v; im.data[p + 3] = 255; }
      x.putImageData(im, 0, 0); grainTiles.push(g);
    }
  };
  window.renderFrame = function (frame) {
    const t = frame / scene.fps;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = hex(scene.bgColor); ctx.fillRect(0, 0, W, H);
    for (let i = scene.layers.length - 1; i >= 0; i--) drawLayer(scene.layers[i], t);
  };
})();
