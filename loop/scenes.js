/* LOOP — launch film. Everything on screen is a pure function of time t (seconds). */
(function () {
  const { clamp, lerp, prog, E, mul, planeModel, viewProj, applyM, crPath } = ENG;
  const C = CUES.C, L = CUES.meta.land;
  const world = document.getElementById("world"), dark = document.getElementById("dark");
  const F = 1700;
  const RED = "229,67,45";

  /* ------------------------------------------------------------------ cameras */
  const chan = (i) => crPath(CAMKEYS.map((k) => [k[0], k[i]]));
  // t, x, y, yaw, pitch, roll, D
  const CAMKEYS = [
    [0.0, -70, 0, -3.0, 1.0, 0.0, 1700],
    [1.5, -10, 12, -1.4, 0.4, -0.2, 1700],
    [2.7, 40, 60, 0.6, 0.0, -0.3, 1690],
    [3.6, 10, 372, 2.8, -1.2, 0.0, 1650],
    [5.2, 30, 392, 4.6, -0.8, 0.15, 1600],
    [7.5, 56, 404, 6.6, -0.4, 0.3, 1565],
    [8.4, 40, 30, 6.0, 0.0, 0.0, 1740],
    [10.4, -10, 14, 0.0, 0.6, -0.2, 1700],
    [12.3, -50, 10, -5.0, 0.8, -0.3, 1700],
    [13.2, -20, 40, -4.0, 0.3, -0.2, 1760],
    [15.0, 0, 34, -2.0, 0.0, 0.0, 1730],
    [16.8, 24, 30, 1.0, 0.0, 0.2, 1700],
    [20.0, 40, 30, 2.0, 0.0, 0.2, 1700],
  ];
  const cc = { x: chan(1), y: chan(2), yaw: chan(3), pitch: chan(4), roll: chan(5), D: chan(6) };
  function camMain(t) {
    const D = cc.D(t);
    return { x: cc.x(t), y: cc.y(t), z: 0, yaw: cc.yaw(t), pitch: cc.pitch(t), roll: cc.roll(t), D, F, focus: D };
  }
  function camHud(t) {
    return { x: 16 * Math.sin(t * 0.33), y: 4 * Math.sin(t * 0.21 + 1), z: 0, yaw: 0.9 * Math.sin(t * 0.27 + 1), pitch: 0.25 * Math.sin(t * 0.19), roll: 0, D: 1700, F, focus: 1700 };
  }
  function camDark(t) {
    const u = (t - L.logo) / (20 - L.logo);
    return { x: lerp(-34, 30, u), y: lerp(8, -6, u), z: 0, yaw: lerp(-2.2, 2.0, u), pitch: lerp(0.5, -0.3, u), roll: 0, D: lerp(1760, 1640, u), F, focus: lerp(1760, 1640, u) };
  }

  /* ------------------------------------------------------------------ planes */
  const planes = [];
  function mk(o) {
    const e = document.createElement("div");
    e.className = "plane " + (o.cls || "");
    e.style.width = o.w + "px"; e.style.height = o.h + "px";
    if (o.html) e.innerHTML = o.html;
    (o.layer === "dark" ? dark : world).appendChild(e);
    const p = Object.assign({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1, op: 1, vis: true, blur: 0, sh: 0, cam: "main", px: null, py: null, full: null, depth: 0, _c: {} }, o, { e });
    planes.push(p);
    return p;
  }
  function setStyle(p, key, val) { if (p._c[key] !== val) { p._c[key] = val; p.e.style[key] = val; } }
  const f6 = (n) => (Math.abs(n) < 1e-9 ? "0" : n.toFixed(5));

  function shadowStr(sh) {
    if (sh <= 0.001) return "none";
    const a = Math.min(1, sh * 5);
    return `inset 0 0 0 1.5px rgba(21,20,15,${(0.075 * a).toFixed(3)}), 0 ${(2).toFixed(1)}px ${(6 * sh + 2).toFixed(1)}px rgba(21,20,15,${(0.05 * sh).toFixed(3)}), 0 ${(26 * sh).toFixed(1)}px ${(60 * sh).toFixed(1)}px -8px rgba(21,20,15,${(0.14 * sh).toFixed(3)}), 0 ${(70 * sh).toFixed(1)}px ${(130 * sh).toFixed(1)}px -30px rgba(21,20,15,${(0.12 * sh).toFixed(3)})`;
  }

  const BLUR_K = 15, BLUR_MAX = 16;
  function place(p, cams, vps) {
    if (!p.vis || p.op <= 0.003) { setStyle(p, "display", "none"); p.full = null; return; }
    const cam = cams[p.cam], vp = vps[p.cam];
    const px = p.px == null ? p.w / 2 : p.px, py = p.py == null ? p.h / 2 : p.py;
    const M = planeModel({ x: p.x, y: p.y, z: p.z, rx: p.rx, ry: p.ry, rz: p.rz, sx: p.s, ox: px, oy: py });
    const full = mul(vp.VP, M);
    const c = applyM(full, p.w / 2, p.h / 2, 0);
    if (!(c[2] > 50)) { setStyle(p, "display", "none"); p.full = null; return; }
    p.full = full; p.depth = c[2];
    setStyle(p, "display", "block");
    setStyle(p, "transform", `matrix3d(${full.map(f6).join(",")})`);
    // depth of field: blur grows with distance from the focus plane
    const d = c[2], sc = cam.F / d;
    const coc = BLUR_K * Math.abs(1 / d - 1 / cam.focus) * cam.F;
    const bs = Math.min(BLUR_MAX, coc) + p.blur;
    const bl = bs / sc;
    setStyle(p, "filter", bl > 0.35 ? `blur(${bl.toFixed(2)}px)` : "none");
    setStyle(p, "opacity", p.op >= 0.999 ? "1" : p.op.toFixed(3));
    setStyle(p, "boxShadow", shadowStr(p.sh));
  }
  // local plane point -> screen
  function pl(p, x, y) { const r = applyM(p.full, x, y, 0); return [r[0], r[1]]; }

  /* ------------------------------------------------------------------ text helpers */
  function wordSpans(parent, toks) {
    return toks.map((tk, i) => {
      const s = document.createElement("span");
      s.className = "w" + (tk.cls ? " " + tk.cls : "");
      s.textContent = tk.t + (i < toks.length - 1 ? " " : "");
      if (tk.style) s.setAttribute("style", tk.style);
      parent.appendChild(s);
      return s;
    });
  }
  function setSpan(s, op, blur, dy) {
    const k = op.toFixed(3) + "|" + blur.toFixed(2) + "|" + dy.toFixed(1);
    if (s._k === k) return; s._k = k;
    s.style.opacity = op.toFixed(3);
    s.style.filter = blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : "none";
    s.style.transform = dy ? `translateY(${dy.toFixed(1)}px)` : "none";
  }
  function reveal(spans, starts, t, o) {
    o = o || {};
    spans.forEach((s, i) => {
      const a = starts[Math.min(i, starts.length - 1)];
      const p = E.out4(prog(t, a, a + (o.dur || 0.62)));
      let op = p, bl = (1 - p) * (o.blur == null ? 16 : o.blur), dy = (1 - p) * (o.rise == null ? 20 : o.rise);
      if (o.exit != null) {
        const q = E.in2(prog(t, o.exit + i * 0.045, o.exit + i * 0.045 + (o.exitDur || 0.4)));
        op *= 1 - q; bl += q * 16; dy -= q * (o.exitRise == null ? 18 : o.exitRise);
      }
      if (o.dim != null) { // dim the whole line to `dimTo` between dim..dim+0.5
        const q = E.inOut2(prog(t, o.dim, o.dim + 0.55));
        op *= 1 - q * (1 - (o.dimTo == null ? 0.34 : o.dimTo));
      }
      setSpan(s, op, bl, dy);
    });
  }

  /* ================================================================== HOOK */
  const hookA = mk({ w: 1700, h: 200, cam: "main", y: -215, cls: "serif h1" });
  const hookAs = wordSpans(hookA.e, [{ t: "You" }, { t: "write" }, { t: "it" }, { t: "all" }, { t: "down." }]);
  const hookB = mk({ w: 1700, h: 200, cam: "main", y: -22, cls: "serif h1" });
  const hookBs = wordSpans(hookB.e, [{ t: "Then" }, { t: "never", cls: "ital", style: "font-style:italic" }, { t: "look" }, { t: "again." }]);
  const stats = mk({ w: 1500, h: 120, cam: "main", y: 268, html: `<div class="stats"><span class="lab mono">Written</span><span class="num" id="nW">0</span><span class="sep"></span><span class="lab mono">Reopened</span><span class="num" id="nR">6</span></div>` });
  const nW = stats.e.querySelector("#nW");
  const FRAGS = [
    ["buy oat milk", -780, -330, -420, -0.15], ["idea: onboarding", 520, -380, -640, -0.05], ["call dentist", -520, 360, -380, 0.08],
    ["pricing?", 780, 190, -520, 0.2], ["book flights", -880, 30, -700, 0.98], ["gift for Sam", 650, 380, -380, 1.1],
    ["read later", 140, -450, -900, 1.22], ["fix login bug", -320, 450, -760, 1.34], ["tax docs", 920, -150, -800, 1.46],
    ["Q3 goals", -700, -140, -1000, 1.58], ["ask Maya", 330, 450, -980, 1.7], ["birthday list", -130, -480, -480, 1.82],
    ["ramen place", 840, -300, -1100, 1.94], ["meeting notes", -950, 260, -900, 2.06], ["podcast idea", 430, -200, -1200, 2.18], ["packing list", -430, -250, -1100, 2.3],
  ].map((a) => ({ p: mk({ w: 460, h: 60, cam: "main", cls: "frag", html: `<div style="padding:10px 0">${a[0]}</div>`, x: a[1], y: a[2], z: a[3] }), t: a[4], x: a[1], y: a[2], z: a[3] }));

  function updHook(t) {
    const vis = t < 3.9;
    [hookA, hookB, stats].forEach((p) => (p.vis = vis));
    reveal(hookAs, C.hookA, t, { dim: 1.4 });
    reveal(hookBs, C.hookB, t, {});
    // melt away as the line opens into the app (T1)
    const m = E.in2(prog(t, 2.7, 3.45));
    [hookA, hookB].forEach((p, i) => { p.z = -m * 700; p.y = (i ? -22 : -215) - m * 160; p.op = 1 - E.in3(prog(t, 2.8, 3.45)); p.blur = m * 18; });
    const sm = E.in2(prog(t, 2.35, 3.0));
    stats.z = -sm * 500; stats.y = 268 - sm * 140; stats.op = (1 - E.in3(prog(t, 2.4, 2.9)));
    stats.blur = sm * 14;
    // counter (page and sound share the same ease and ticks)
    const ft = Math.floor(t * 60 + 1e-6) / 60;
    const k = E.out3(prog(ft, C.count.t0, C.count.t1));
    const v = Math.round(C.count.target * k);
    const txt = v.toLocaleString("en-US");
    if (nW._v !== txt) { nW._v = txt; nW.textContent = txt; }
    // fragments: notes pile up in the dark, then sink
    FRAGS.forEach((f) => {
      const a = E.out3(prog(t, f.t, f.t + 0.7));
      const sink = E.inOut2(prog(t, 1.9, 3.4));
      f.p.vis = t < 3.9;
      f.p.op = a * 0.62 * (1 - E.in2(prog(t, 3.0, 3.8)));
      f.p.z = f.z - sink * 500;
      f.p.y = f.y - (t - f.t) * 9 + sink * 60;
      f.p.x = f.x + Math.sin(f.t * 3) * 0 + (t - f.t) * (f.x > 0 ? 6 : -6);
    });
  }

  /* ================================================================== CAPTURE: window */
  const win = mk({ w: 1320, h: 780, cls: "win", px: 660, py: 0, sh: 0.9,
    html: `<div class="bar"><span class="logo serif">loop</span><span class="where mono">Inbox</span></div><div class="side"><div class="hd mono">Notes · 128</div></div>` });
  win.e.style.overflow = "hidden";

  const ROWDEF = [
    { id: "A", t: "Pricing page", b: 'Annual vs monthly: which one <span class="hl">converts</span> better?', hl: "Annual" },
    { id: "B", t: "Maya call recap", b: 'She asked about <span class="hl">annual pricing</span>.', hl: "" },
    { id: "C", t: "Churn interviews", b: '<span class="hl">Annual</span> plans keep people longer.', hl: "" },
    { id: "D", t: "Deck checklist", b: 'Pricing slide: add the <span class="hl">annual</span> option.', hl: "" },
  ];
  // fix highlight on A: the word "Annual" (not "converts")
  ROWDEF[0].b = '<span class="hl">Annual</span> vs monthly: which one converts better?';
  const rows = {};
  ROWDEF.forEach((r) => {
    rows[r.id] = mk({ w: 300, h: 100, cls: "card", html: `<div class="row"><div class="t">${r.t}</div><div class="b">${r.b}</div></div>`, sh: 0.0, bias: 500 });
    rows[r.id].hls = Array.from(rows[r.id].e.querySelectorAll(".hl"));
    rows[r.id].bEl = rows[r.id].e.querySelector(".b");
  });
  const newRow = mk({ w: 300, h: 130, cls: "card", html: `<div class="row"><div class="t" style="top:20px">Ask Maya about annual pricing</div></div>`, sh: 0, bias: 500 });

  const paper = mk({ w: 900, h: 640, cls: "card paper", bias: 500,
    html: `<div class="lbl mono">New note</div><div class="chip mono" id="chip">0.0 s</div><div class="ti serif"><span id="tiA"></span><span class="hl" id="tiH"></span></div><div class="bo" id="bo"></div>` });
  const chipEl = paper.e.querySelector("#chip"), tiA = paper.e.querySelector("#tiA"), tiH = paper.e.querySelector("#tiH"), boEl = paper.e.querySelector("#bo");
  paper.hls = [tiH];

  // measure caret x for every typed length (once, before anything moves)
  const meas = document.createElement("div"); meas.className = "meas"; world.appendChild(meas);
  const TI = C.noteTitle, BO = C.noteBody;
  const tiX = [], boX = [];
  function measureCaret() {
    meas.className = "meas serif"; meas.style.fontSize = "70px"; meas.style.letterSpacing = "-.012em";
    for (let n = 0; n <= TI.length; n++) { meas.textContent = TI.slice(0, n); tiX[n] = meas.getBoundingClientRect().width; }
    meas.className = "meas"; meas.style.fontFamily = "Geist"; meas.style.fontSize = "42px"; meas.style.letterSpacing = "0";
    for (let n = 0; n <= BO.length; n++) { meas.textContent = BO.slice(0, n); boX[n] = meas.getBoundingClientRect().width; }
  }
  // typing events: state after each keystroke
  const EV = [{ t: -1, l: 0, n: 0 }];
  { let a = 0, b = 0, line = 0;
    C.keys.forEach((k, i) => {
      if (k.line === 1 && line === 0) { line = 1; EV.push({ t: C.returnKey, l: 1, n: 0 }); }
      if (k.line === 0) a++; else b++;
      EV.push({ t: k.t, l: k.line, n: k.line === 0 ? a : b });
    });
  }
  const caretLocal = (e) => e.l === 0 ? [52 + tiX[e.n] + 3, 126, 64] : [52 + boX[e.n] + 3, 244, 50];
  function caretAt(t) {
    let i = 0; while (i + 1 < EV.length && EV[i + 1].t <= t) i++;
    const cur = caretLocal(EV[i]);
    if (i === 0) return cur;
    const prev = caretLocal(EV[i - 1]);
    const u = E.out3(prog(t, EV[i].t, EV[i].t + 0.06));
    return [lerp(prev[0], cur[0], u), lerp(prev[1], cur[1], u), lerp(prev[2], cur[2], u)];
  }
  function typedCounts(t) {
    let a = 0, b = 0; for (const k of C.keys) { if (k.t <= t + 1e-6) { if (k.line === 0) a++; else b++; } }
    return [a, b];
  }

  const SLOT = (i) => 178 + i * 116;
  const ROWORDER = ["A", "B", "C", "D"];
  function winPose(t) {
    const u = E.inOut3(prog(t, C.unfold[0], C.unfold[1]));
    const ry = lerp(0, -12, E.inOut3(prog(t, 2.9, 3.9))) - 0.35 * clamp(t - 3.9, 0, 4);
    const rec = E.inOut3(prog(t, C.t2[0] + 0.1, C.t2[1] + 0.3));
    return { x: 0, y: 160, z: -rec * 1100, rx: lerp(-86, 5, u) + rec * 4, ry: ry - rec * 8, rz: 0.4, s: 1, px: 660, py: 0 };
  }
  // world point of a window-local point
  function winPt(pose, lx, ly, lz) { return applyM(planeModel({ x: pose.x, y: pose.y, z: pose.z, rx: pose.rx, ry: pose.ry, rz: pose.rz, sx: pose.s, ox: pose.px, oy: pose.py }), lx, ly, lz); }
  function attach(p, pose, lx, ly, w, h, lz) {
    const c = winPt(pose, lx + w / 2, ly + h / 2, lz);
    p.x = c[0]; p.y = c[1]; p.z = c[2]; p.rx = pose.rx; p.ry = pose.ry; p.rz = pose.rz; p.s = pose.s;
  }
  const FREE = {
    A: { x: -590, y: -185, z: -150, rx: 3, ry: 10, rz: -1.2, t0: 7.5, t1: C.cardLand.A },
    B: { x: 600, y: -165, z: -260, rx: 3, ry: -10, rz: 1.0, t0: 7.55, t1: C.cardLand.B },
    D: { x: 590, y: 270, z: -120, rx: -3, ry: -10, rz: -0.8, t0: 7.6, t1: C.cardLand.D },
    C: { x: -570, y: 282, z: -300, rx: -3, ry: 10, rz: 1.0, t0: 7.65, t1: C.cardLand.C },
  };
  const HERO = { x: 0, y: 22, z: 0, s: 0.6 };
  const RING = { cx: 0, cy: 110, r: 370 };
  const RES_PH = 350;
  const HERO_RES = { x: 0, y: RING.cy, z: 0, s: 0.72 };

  function hlStyle(el, k) {
    const key = k.toFixed(2); if (el._k === key) return; el._k = key;
    el.style.backgroundColor = `rgba(${RED},${(0.15 * k).toFixed(3)})`;
    el.style.boxShadow = `inset 0 -3px 0 rgba(${RED},${k.toFixed(3)})`;
  }

  // headline planes (hud camera = steady title layer)
  function headline(label, toks, y) {
    const lab = mk({ w: 900, h: 50, cam: "hud", y: y - 82, cls: "mono", html: `<div class="tag">${label}</div>` });
    const h = mk({ w: 1760, h: 130, cam: "hud", y: y, cls: "serif h2" });
    const spans = wordSpans(h.e, toks);
    return { lab, h, spans };
  }
  const capH = headline("01 — Capture", [{ t: "Get" }, { t: "it" }, { t: "down" }, { t: "in" }, { t: "seconds.", style: "font-style:italic" }], -355);
  const conH = headline("02 — Connect", [{ t: "Related" }, { t: "notes" }, { t: "link" }, { t: "themselves.", style: "font-style:italic" }], -355);
  const resH = headline("03 — Resurface", [{ t: "Old" }, { t: "notes" }, { t: "return" }, { t: "at" }, { t: "the" }, { t: "right" }, { t: "moment.", style: "font-style:italic" }], -355);
  function updHeadline(H, t, tl, ws, exit) {
    const show = t >= tl - 0.02 && t < exit + 1.2;
    H.lab.vis = H.h.vis = show;
    if (!show) return;
    const q = E.out3(prog(t, tl, tl + 0.5)) * (1 - E.in2(prog(t, exit, exit + 0.4)));
    H.lab.op = q; H.lab.blur = (1 - q) * 6;
    reveal(H.spans, ws, t, { exit });
  }

  function updCapture(t) {
    const pose = winPose(t);
    const winVis = t >= C.unfold[0] && t < 8.8;
    win.vis = winVis;
    Object.assign(win, pose);
    const uo = E.out2(prog(t, C.unfold[0] + 0.02, C.unfold[0] + 0.4));
    win.op = uo * (1 - E.in2(prog(t, 7.95, 8.7)));
    win.sh = 0.9 * (0.45 + 0.55 * E.out3(prog(t, C.unfold[0], C.unfold[1])));
    // sidebar rows ride the window until T2 lets go
    const shift = E.out4(prog(t, C.rowInsert[0], C.rowInsert[1]));
    ROWORDER.forEach((id, i) => {
      const r = rows[id], f = FREE[id];
      const slot = i + shift; // pushed down by the new note
      const lw = 300, lh = 100, lx = 22, ly = SLOT(slot) - 26;
      const u = E.inOut3(prog(t, f.t0, f.t1));
      r.vis = t >= C.unfold[0] && t < 12.6 + 1.2;
      // attached pose
      const a = { x: 0, y: 0, z: 0 };
      const ca = winPt(pose, lx + lw / 2, ly + lh / 2, 4);
      const px = (k) => lerp(ca[k], k === 0 ? f.x : k === 1 ? f.y : f.z, u);
      r.x = px(0); r.y = px(1); r.z = lerp(ca[2], f.z, u) + 120 * Math.sin(Math.PI * u) * (1 - u * 0.4);
      r.rx = lerp(pose.rx, f.rx, u); r.ry = lerp(pose.ry, f.ry, u); r.rz = lerp(pose.rz, f.rz, u); r.s = 1;
      const gu = E.inOut3(prog(u, 0.4, 1)); r.w = lerp(lw, 500, gu); r.h = lerp(lh, 214, gu);
      setStyle(r, "width", r.w.toFixed(1) + "px"); setStyle(r, "height", r.h.toFixed(1) + "px");
      r.px = r.w / 2; r.py = r.h / 2;
      r.sh = lerp(0.0, 0.7, E.out3(u));
      r.bEl.style.opacity = E.out3(prog(u, 0.62, 1)).toFixed(3);
      r.op = uo;
    });
    // the new note appears at the top of the list
    {
      const lw = 300, lh = 130, lx = 22, ly = SLOT(0) - 26;
      const q = E.out4(prog(t, C.rowInsert[0], C.rowInsert[1]));
      newRow.vis = t >= C.rowInsert[0] && t < 8.8;
      const ca = winPt(pose, lx + lw / 2, ly + lh / 2, 4);
      newRow.x = ca[0]; newRow.y = ca[1]; newRow.z = ca[2] + (1 - q) * 30; newRow.rx = pose.rx; newRow.ry = pose.ry; newRow.rz = pose.rz; newRow.s = lerp(0.94, 1, q);
      newRow.op = q * (1 - E.out2(prog(t, 7.5, 7.95))); newRow.blur = (1 - q) * 8; newRow.sh = 0.0;
    }
    // hero (the note itself)
    {
      const lx = 372, ly = 100, lw = 900, lh = 640;
      const u = E.inOut3(prog(t, C.t2[0], C.t2[1]));
      const ca = winPt(pose, lx + lw / 2, ly + lh / 2, 5);
      paper.vis = t >= C.unfold[0] && t < L.logo + 0.1;
      const p = ca;
      paper.x = lerp(p[0], HERO.x, u); paper.y = lerp(p[1], HERO.y, u);
      paper.z = lerp(p[2], HERO.z, u) + 360 * Math.sin(Math.PI * u) * (1 - 0.3 * u);
      paper.rx = lerp(pose.rx, 0, u); paper.ry = lerp(pose.ry, 0, u); paper.rz = lerp(pose.rz, 0, u); paper.s = lerp(1, HERO.s, u);
      paper.sh = lerp(0.0, 0.85, E.out3(u));
      paper.op = uo;
      const ph = lerp(640, 440, E.out3(u));
      setStyle(paper, "height", ph.toFixed(1) + "px"); paper.h = ph; paper.py = ph / 2; paper.px = 450;
      // typing
      const [na, nb] = typedCounts(t);
      const ta = TI.slice(0, Math.min(na, 15)), th = TI.slice(15, na);
      if (tiA._v !== ta) { tiA._v = ta; tiA.textContent = ta; }
      if (tiH._v !== th) { tiH._v = th; tiH.textContent = th; }
      const tb = BO.slice(0, nb); if (boEl._v !== tb) { boEl._v = tb; boEl.textContent = tb; }
      const ftq = Math.floor(t * 60 + 1e-6) / 60;
      const el = clamp(ftq - C.typeStart, 0, C.typeEnd - C.typeStart);
      const label = t >= C.saved ? "Saved · " + (C.typeEnd - C.typeStart + 0.05).toFixed(1) + " s" : t >= C.typeStart ? el.toFixed(1) + " s" : "0.0 s";
      if (chipEl._v !== label) { chipEl._v = label; chipEl.textContent = label; }
    }
    // keyword tints (the "link" is visible before the line moves)
    const heroTint = E.out3(prog(t, C.hopStart - 0.15, C.hopStart + 0.3));
    paper.hls.forEach((h) => hlStyle(h, heroTint));
    const hit = { A: C.hops.A, B: C.hops.B, C: C.hops.C, D: C.hops.D };
    ROWORDER.forEach((id) => { const k = E.out3(prog(t, hit[id] - 0.12, hit[id] + 0.35)); rows[id].hls.forEach((h) => hlStyle(h, k)); });

    updHeadline(capH, t, 3.62, C.capWords, 7.2);
  }

  /* ================================================================== CONNECT / RESURFACE: cluster recedes, note returns */
  const chipTop = mk({ w: 420, h: 56, cam: "main", cls: "mono", html: `<div class="tag" style="font-size:27px;color:rgba(21,20,15,.62)">From 3 weeks ago</div>` });
  const pillBot = mk({ w: 480, h: 80, cam: "main", html: `<div class="pill"><b>9:28</b>Pricing review in 2 min</div>` });
  function updResurface(t) {
    const post = t >= C.t3[0];
    // cluster recedes (T3)
    const r = E.inOut3(prog(t, C.t3[0], C.t3[1] + 0.2));
    if (post) ROWORDER.forEach((id) => {
      const f = FREE[id], p = rows[id];
      p.z = f.z - r * 3200; p.x = lerp(f.x, f.x * 0.25, r); p.y = lerp(f.y, f.y * 0.25 + 10, r);
      p.op = 1 - E.in2(prog(t, C.t3[0] + 0.15, C.t3[1] + 0.2));
      p.sh = 0.7 * (1 - r);
      p.blur = r * 4;
      p.vis = t < 13.6;
    });
    if (post) {
    // hero recedes, then comes back to land inside the loop
    const fly = E.expoOut(prog(t, C.cardFly[0], C.cardFly[1]));
    const flyIn = prog(t, C.cardFly[0], C.cardFly[1]);
    const far = { x: 0, y: -40, z: -3300 };
    paper.x = lerp(lerp(HERO.x, far.x, r), HERO_RES.x, fly) + 260 * Math.sin(Math.PI * Math.pow(flyIn, 0.9)) * (1 - flyIn);
    paper.y = lerp(lerp(HERO.y, far.y, r), HERO_RES.y, fly) - 40 * Math.sin(Math.PI * flyIn);
    paper.z = lerp(lerp(HERO.z, far.z, r), HERO_RES.z, fly);
    paper.s = lerp(HERO.s, HERO_RES.s, fly);
    paper.ry = -14 * Math.sin(Math.PI * Math.pow(flyIn, 0.8)); paper.rz = 6 * Math.sin(Math.PI * flyIn);
    paper.rx = 0;
    paper.sh = 0.85 * (1 - 0.4 * r) ;
    { const ph = lerp(440, RES_PH, E.inOut3(prog(t, C.cardFly[0], C.cardFly[1]))); setStyle(paper, "height", ph.toFixed(1) + "px"); paper.h = ph; paper.py = ph / 2; }
    paper.op = lerp(lerp(1, 0.7, E.in2(prog(t, C.t3[0], C.t3[1]))), 1, E.out2(flyIn));
    }
    // resurfaced chips
    const a1 = E.out4(prog(t, C.resChip, C.resChip + 0.5)), a2 = E.out4(prog(t, C.resPill, C.resPill + 0.5));
    chipTop.vis = t >= C.resChip - 0.01 && t < 16.9; chipTop.x = 0; chipTop.y = RING.cy - HERO_RES.s * RES_PH / 2 - 62; chipTop.z = 60; chipTop.op = a1 * (1 - E.in3(prog(t, 16.35, 16.75))); chipTop.blur = (1 - a1) * 8; chipTop.s = lerp(0.94, 1, a1);
    pillBot.vis = t >= C.resPill - 0.01 && t < 16.9; pillBot.x = 0; pillBot.y = RING.cy + HERO_RES.s * RES_PH / 2 + 58; pillBot.z = 60; pillBot.op = a2 * (1 - E.in3(prog(t, 16.35, 16.75))); pillBot.blur = (1 - a2) * 8; pillBot.s = lerp(0.94, 1, a2);
    updHeadline(conH, t, C.connWords[0], C.connWords, 12.15);
    updHeadline(resH, t, C.resWords[0], C.resWords, 16.0);
  }

  /* ================================================================== LOGO (night) */
  const wm = mk({ w: 1200, h: 460, layer: "dark", cam: "dark", cls: "serif wm", html: `<span class="w" id="wl">l</span><span class="w" id="wo">o</span><span class="w" id="wr" style="opacity:0;padding:0 .02em">o</span><span class="w" id="wp">p</span><span id="bl" style="display:inline-block;width:0;height:0"></span>` });
  wm.e.style.paddingTop = "30px"; wm.e.style.textAlign = "left";
  const tag = mk({ w: 1200, h: 110, layer: "dark", cam: "dark", cls: "serif tagline" });
  const tagS = wordSpans(tag.e, [{ t: "Notes" }, { t: "that" }, { t: "come" }, { t: "back." }]);
  const avail = mk({ w: 330, h: 66, layer: "dark", cam: "dark", cls: "mono", html: `<div class="avail mono">Available now</div>` });
  const glowA = document.getElementById("glowA"), glowB = document.getElementById("glowB");
  let LOGO = null;
  function measureLogo() {
    const cv = document.createElement("canvas").getContext("2d");
    cv.font = '400 360px "Instrument Serif"';
    const m = cv.measureText("o");
    const asc = m.actualBoundingBoxAscent, desc = m.actualBoundingBoxDescent;
    const gw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
    const el = (id) => wm.e.querySelector("#" + id);
    const bl = el("bl").offsetTop;
    const r2 = el("wr");
    const all = ["wl", "wo", "wr", "wp"].map((i) => el(i));
    const left = all[0].offsetLeft, right = all[3].offsetLeft + all[3].offsetWidth;
    LOGO = { asc, desc, baseline: bl, cx: r2.offsetLeft + r2.offsetWidth / 2, cy: bl - (asc - desc) / 2, rOuter: Math.min(gw, asc + desc) / 2 - 4, left, right, spans: all };
    // centre the word in its plane
    const shift = (wm.w - (right - left)) / 2 - left;
    wm.e.style.paddingLeft = shift + "px";
    LOGO.cx += shift; LOGO.left += shift; LOGO.right += shift;
  }
  function updLogo(t) {
    const on = t >= L.logo - 0.02;
    [wm, tag, avail].forEach((p) => (p.vis = on));
    wm.x = 0; wm.y = -52; wm.z = 0; wm.op = 1;
    tag.y = 205; tag.x = 0; avail.y = 328;
    const lt = [C.logoLetters.l, C.logoLetters.o, 0, C.logoLetters.p];
    LOGO.spans.forEach((s, i) => {
      if (i === 2) return;
      const p = E.out4(prog(t, lt[i], lt[i] + 0.7));
      setSpan(s, p, (1 - p) * 20, (1 - p) * 26);
    });
    reveal(tagS, C.tagWords, t, { dur: 0.7, blur: 14, rise: 14 });
    const a = E.out4(prog(t, C.avail, C.avail + 0.7));
    avail.op = a; avail.blur = (1 - a) * 8; avail.s = lerp(0.96, 1, a);
    tag.op = 1; tag.blur = 0;
    // flood
    const R = E.inOut3(prog(t, C.flood[0], C.flood[1]));
    const fr = ringScreen(t);
    const rad = R * 1500;
    const k = rad.toFixed(1) + "|" + fr[0].toFixed(1) + "|" + fr[1].toFixed(1);
    if (dark._k !== k) { dark._k = k; dark.style.clipPath = `circle(${rad.toFixed(1)}px at ${fr[0].toFixed(1)}px ${fr[1].toFixed(1)}px)`; }
  }

  /* ================================================================== THE RED LINE */
  const MP = 300; // points on the line
  const svgLine = document.getElementById("linePath"), svgGlow = document.getElementById("lineGlow"), nodesG = document.getElementById("nodes");
  const nodeEls = []; for (let i = 0; i < 5; i++) { const c = document.createElementNS("http://www.w3.org/2000/svg", "circle"); c.setAttribute("r", "0"); nodesG.appendChild(c); nodeEls.push(c); }

  function resample(dense, s0, s1) {
    const n = dense.length / 2;
    const cum = new Float32Array(n); let tot = 0;
    for (let i = 1; i < n; i++) { tot += Math.hypot(dense[2 * i] - dense[2 * i - 2], dense[2 * i + 1] - dense[2 * i - 1]); cum[i] = tot; }
    const out = new Float32Array(MP * 2);
    let j = 1;
    for (let i = 0; i < MP; i++) {
      const s = lerp(s0, s1, i / (MP - 1)) * tot;
      while (j < n - 1 && cum[j] < s) j++;
      const a = cum[j - 1], b = cum[j], u = b > a ? (s - a) / (b - a) : 0;
      out[2 * i] = lerp(dense[2 * j - 2], dense[2 * j], u); out[2 * i + 1] = lerp(dense[2 * j - 1], dense[2 * j + 1], u);
    }
    out.total = tot;
    return out;
  }
  function straight(ax, ay, bx, by) { const o = new Float32Array(MP * 2); for (let i = 0; i < MP; i++) { const u = i / (MP - 1); o[2 * i] = lerp(ax, bx, u); o[2 * i + 1] = lerp(ay, by, u); } return o; }
  function morph(A, B, u, st, fromEnd) {
    const out = new Float32Array(MP * 2);
    for (let i = 0; i < MP; i++) {
      const r = i / (MP - 1), d = (fromEnd ? 1 - r : r) * st;
      const e = E.inOut3(clamp((u - d) / (1 - st)));
      out[2 * i] = lerp(A[2 * i], B[2 * i], e); out[2 * i + 1] = lerp(A[2 * i + 1], B[2 * i + 1], e);
    }
    return out;
  }

  let ctx = null; // per-frame context: cams, vps
  function proj(x, y, z) { const r = applyM(ctx.vp.main.VP, x, y, z); return [r[0], r[1]]; }

  // 1. flat line across the screen (the hook)
  const HOOK_Y = 160;
  function sHook(t) {
    const p = E.out4(prog(t, C.hookDraw[0], C.hookDraw[1]));
    const hx = lerp(1000, 2900, p);
    const a = proj(-2900, HOOK_Y, 0), b = proj(hx, HOOK_Y, 0);
    return straight(a[0], a[1], b[0], b[1]);
  }
  // 2. the caret
  function sCaret(t) {
    const c = caretAt(t);
    const a = pl(paper, c[0], c[1]), b = pl(paper, c[0], c[1] + c[2]);
    return straight(a[0], a[1], b[0], b[1]);
  }
  // the hook line retracts to the caret column, turns the corner and runs down into the page as the caret
  function sDrop(t, u) {
    const H = sHook(t), pa = [H[0], H[1]], pb = [H[2 * (MP - 1)], H[2 * MP - 1]];
    const cc = caretAt(t), a = pl(paper, cc[0], cc[1]), b = pl(paper, cc[0], cc[1] + cc[2]);
    const yAt = (x) => pa[1] + ((pb[1] - pa[1]) * (x - pa[0])) / (pb[0] - pa[0]);
    const cx = a[0], yh = yAt(cx), S = [-200, yAt(-200)];
    const e1 = E.inOut3(prog(u, 0, 0.36)), e2 = E.inOut3(prog(u, 0.36, 0.62)), e3 = E.inOut3(prog(u, 0.5, 1));
    const hx0 = Math.min(pb[0], 2100);
    const R = 30 * e2;
    const pts = [S[0], S[1]];
    if (e2 <= 0) { const hx = lerp(hx0, cx, e1); pts.push(hx, yAt(hx)); }
    else {
      pts.push(cx - R, yAt(cx - R));
      for (let k = 1; k <= 10; k++) { const f = (Math.PI / 2) * (k / 10); pts.push(cx - R + R * Math.sin(f), yh + R - R * Math.cos(f)); }
      const vy = lerp(yh + R, b[1], e2); pts.push(cx, vy);
    }
    const dense = new Float32Array(pts);
    const n = dense.length / 2; let tot = 0, dTail = 0;
    for (let i = 1; i < n; i++) { tot += Math.hypot(dense[2 * i] - dense[2 * i - 2], dense[2 * i + 1] - dense[2 * i - 1]); }
    // distance (along the path) to the caret top once the head has fully dropped
    const capLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dEnd = Math.max(0, tot - capLen);
    return resample(dense, Math.min(0.999, (e3 * dEnd) / tot), 1);
  }
  // 3. the network: one line through every related note
  // dot nodes touch a card; via points only shape the curve so it never cuts through text
  const wpt = (x, y, z) => () => proj(x, y, z);
  const ANCH = [
    { dot: 0, f: () => [paper, 560, 0] },
    { dot: 1, f: () => [rows.A, 500, 107] },
    { dot: 2, f: () => [rows.B, -16, 107] },
    { via: wpt(296, 40, -170) },
    { dot: 3, f: () => [rows.D, -16, 107] },
    { via: wpt(10, 300, -200) },
    { dot: 4, f: () => [rows.C, 500, 107] },
  ];
  function catmull(pts, per) {
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      for (let k = 0; k < per; k++) {
        const u = k / per, u2 = u * u, u3 = u2 * u;
        out.push(0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * u + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * u2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * u3),
                 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3));
      }
    }
    out.push(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    return out;
  }
  let NETSCR = null;
  function netGeometry() {
    const pts = [], dotAt = [];
    ANCH.forEach((n, i) => {
      let q;
      if (n.f) { const [p, x, y] = n.f(); q = p.full ? pl(p, x, y) : [960, 540]; dotAt[n.dot] = i; }
      else q = n.via();
      pts.push(q);
    });
    NETSCR = dotAt.map((i) => pts[i]);
    const per = 28;
    const dense = catmull(pts, per);
    const flat = new Float32Array(dense.length); for (let i = 0; i < dense.length; i++) flat[i] = dense[i];
    const n = flat.length / 2; const cum = new Float32Array(n); let tot = 0;
    for (let i = 1; i < n; i++) { tot += Math.hypot(flat[2 * i] - flat[2 * i - 2], flat[2 * i + 1] - flat[2 * i - 1]); cum[i] = tot; }
    const nodeS = dotAt.map((i) => cum[Math.min(n - 1, i * per)] / tot);
    return { flat, nodeS };
  }
  function sNet(t) {
    const g = netGeometry();
    const H = C.hops;
    const times = [C.hopStart, H.A, H.B, H.D, H.C];
    let s = 0;
    for (let k = 0; k < times.length - 1; k++) {
      if (t >= times[k + 1]) s = g.nodeS[k + 1];
      else if (t > times[k]) { const u = E.inOut2(prog(t, times[k], times[k + 1])); s = lerp(g.nodeS[k], g.nodeS[k + 1], u); break; }
    }
    s = Math.max(s, 0.0035);
    return resample(g.flat, 0, s);
  }
  // 4. a loop sitting on a flat line: the hook line, with a loop in it
  function loopDense(pr, cx, cy, r, a, b) {
    const pts = []; const yb = cy + r;
    const nl = Math.max(2, Math.round(a / 20));
    for (let i = 0; i < nl; i++) { const p = pr(cx - a + a * (i / nl), yb); pts.push(p[0], p[1]); }
    const N = 140;
    for (let k = 0; k <= N; k++) { const f = (2 * Math.PI * k) / N; const p = pr(cx + r * Math.sin(f), cy + r * Math.cos(f)); pts.push(p[0], p[1]); }
    const nr = Math.max(2, Math.round(b / 20));
    for (let i = 1; i <= nr; i++) { const p = pr(cx + b * (i / nr), yb); pts.push(p[0], p[1]); }
    return new Float32Array(pts);
  }
  function ringShape(t) {
    return resample(loopDense((x, y) => proj(x, y, 0), RING.cx, RING.cy, RING.r, 1500, 1500), 0, 1);
  }
  function ringScreen(t) { const p = proj(RING.cx, RING.cy, 0); return p; }
  // 5. the logo loop, drawn in the wordmark's own space
  function logoGeo(t) {
    const w = wm; const pr = (x, y) => pl(w, x, y);
    const rr = LOGO.rOuter - 5;
    return { pr, cx: LOGO.cx, cy: LOGO.cy, r: rr };
  }
  function sLogo(t) {
    const g = logoGeo(t);
    const u = E.inOut3(prog(t, C.logoLoop[0], C.logoLoop[1]));
    const tails = lerp(1, 0, E.out3(prog(t, C.logoLoop[0] + 0.1, C.logoLoop[1])));
    return resample(loopDense(g.pr, g.cx, g.cy, g.r, 260 * tails, 260 * tails), 0, 1);
  }

  function lineAt(t) {
    const cm = C.caretMorph;
    if (t < cm[0]) return sHook(t);
    if (t < cm[1]) return sDrop(t, prog(t, cm[0], cm[1]));
    if (t < C.hopStart - 0.25) return sCaret(t);
    if (t < C.hopStart + 0.2) return morph(sCaret(t), sNet(t), prog(t, C.hopStart - 0.25, C.hopStart + 0.2), 0.25, false);
    if (t < C.t3[0]) return sNet(t);
    if (t < C.ringForm[1]) return morph(sNet(t), ringShape(t), prog(t, C.t3[0], C.ringForm[1]), 0.5, false);
    if (t < L.logo) return ringShape(t);
    if (t < C.logoLoop[1]) return morph(ringShape(t), sLogo(t), prog(t, L.logo, C.logoLoop[1]), 0.35, false);
    return sLogo(t);
  }
  function lineWidth(t) {
    return lerp(5.5, 19, E.inOut3(prog(t, L.logo, C.logoLoop[1])));
  }
  function drawLine(t) {
    const pts = lineAt(t);
    let d = "M" + pts[0].toFixed(1) + " " + pts[1].toFixed(1);
    for (let i = 1; i < MP; i++) d += "L" + pts[2 * i].toFixed(1) + " " + pts[2 * i + 1].toFixed(1);
    const w = lineWidth(t);
    svgLine.setAttribute("d", d); svgLine.setAttribute("stroke-width", w.toFixed(2));
    const g = E.out3(prog(t, L.logo + 0.1, L.logo + 1.0));
    svgGlow.setAttribute("d", d); svgGlow.setAttribute("stroke-width", (w * 1.6).toFixed(2)); svgGlow.setAttribute("opacity", (0.55 * g).toFixed(3));
    // junction nodes while the line links notes
    NODEON && NODEON(t);
  }
  function NODEON(t) {
    const H = C.hops, times = [C.hopStart, H.A, H.B, H.D, H.C];
    const off = 1 - E.in2(prog(t, C.t3[0], C.t3[0] + 0.4));
    nodeEls.forEach((c, i) => {
      const a = E.backOut(prog(t, times[i], times[i] + 0.35), 2.2) * off;
      if (!NETSCR || a <= 0.01 || t < C.hopStart - 0.1 || t >= C.t3[0] + 0.45) { c.setAttribute("r", "0"); return; }
      const p = NETSCR[i]; if (!p) { c.setAttribute("r", "0"); return; } c.setAttribute("cx", p[0].toFixed(1)); c.setAttribute("cy", p[1].toFixed(1)); c.setAttribute("r", (9 * a).toFixed(2));
    });
  }

  /* ================================================================== glow behind the logo loop */
  function updGlow(t) {
    if (!LOGO || t < L.logo - 0.01 || !wm.full) { glowA.style.opacity = 0; glowB.style.opacity = 0; return; }
    const c = pl(wm, LOGO.cx, LOGO.cy);
    const a = E.out3(prog(t, L.logo + 0.05, L.logo + 1.3));
    const sA = 640, sB = 1500;
    glowA.style.width = glowA.style.height = sA + "px"; glowA.style.transform = `translate(${(c[0] - sA / 2).toFixed(1)}px,${(c[1] - sA / 2).toFixed(1)}px)`; glowA.style.opacity = (0.42 * a).toFixed(3);
    glowB.style.width = sB + "px"; glowB.style.height = sB + "px"; glowB.style.transform = `translate(${(c[0] - sB / 2).toFixed(1)}px,${(c[1] - sB / 2).toFixed(1)}px)`; glowB.style.opacity = (0.16 * a).toFixed(3);
  }

  /* ================================================================== frame */
  const grainEl = document.getElementById("grain");
  { const gc = grainEl.getContext("2d"), id = gc.createImageData(2048, 1208), d = id.data; let a = 12345;
    for (let i = 0; i < d.length; i += 4) { a = (a * 1664525 + 1013904223) >>> 0; const v = 128 + ((a >>> 16) % 91) - 45; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
    gc.putImageData(id, 0, 0); }
  let cur = -1;
  function renderAt(t) {
    cur = t;
    const cams = { main: camMain(t), hud: camHud(t), dark: camDark(t) };
    const vps = {}; for (const k in cams) vps[k] = viewProj(cams[k]);
    ctx = { cams, vp: vps };
    updHook(t); updCapture(t); updResurface(t);
    if (LOGO) updLogo(t);
    // place everything (matrices) first, then anything that reads them
    planes.forEach((p) => place(p, cams, vps));
    // painter's order: far to near inside each layer; titles always on top
    const vis = planes.filter((p) => p.full).sort((a, b) => (b.depth - (b.bias || 0)) - (a.depth - (a.bias || 0)));
    vis.forEach((p, i) => setStyle(p, "zIndex", String(i + (p.cam === "hud" ? 1000 : 0))));
    drawLine(t);
    updGlow(t);
    const gf = Math.floor(t * 60 + 1e-6); grainEl.style.transform = `translate(${-((gf * 97) % 128)}px,${-((gf * 61) % 128)}px)`;
  }

  window.__renderAt = renderAt;
  window.addEventListener("hf-seek", (e) => renderAt(e.detail.time + (window.__TOFF || 0)));

  // timeline stub so the runtime knows the film length
  window.__timelines = window.__timelines || {};
  if (window.gsap) { const tl = gsap.timeline({ paused: true }); tl.to({}, { duration: 20 }, 0); window.__timelines["main"] = tl; }

  const boot = () => {
    measureCaret(); measureLogo();
    renderAt(0);
    window.__ready = true;
  };
  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => {
    // force-load every face (fonts load lazily by use)
    Promise.all(["400 100px 'Instrument Serif'", "italic 400 100px 'Instrument Serif'", "400 30px Geist", "500 30px Geist", "600 30px Geist", "400 30px 'Geist Mono'", "500 30px 'Geist Mono'"].map((f) => document.fonts.load(f))).then(boot);
  });
})();
