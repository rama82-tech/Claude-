// A small mock of the After Effects scripting DOM, enough to execute "AE MCP Bridge.jsx"
// in Node and exercise every command. It checks logic and API usage, not rendering.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import opentype from "opentype.js";

const FONT_DIRS = ["/usr/share/fonts/opentype/inter", "/usr/share/fonts/truetype/dejavu"];
const fontCache = {};
export function fontFile(ps) {
  for (const d of FONT_DIRS) for (const ext of [".otf", ".ttf"]) { const f = path.join(d, ps + ext); if (fs.existsSync(f)) return f; }
  return null;
}
function loadFont(ps) {
  if (!(ps in fontCache)) { const f = fontFile(ps); fontCache[ps] = f ? opentype.parse(fs.readFileSync(f)) : null; }
  return fontCache[ps];
}
// opentype path commands -> AE-style closed paths (vertices with relative in/out tangents)
function glyphToShapes(cmds) {
  const out = []; let cur = null, start = null, last = null;
  const flush = () => {
    if (!cur || cur.v.length < 2) { cur = null; return; }
    const n = cur.v.length, a = cur.v[0], b = cur.v[n - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) { cur.it[0] = cur.it[n - 1]; cur.v.pop(); cur.it.pop(); cur.ot.pop(); }
    out.push(cur); cur = null;
  };
  for (const c of cmds) {
    if (c.type === "M") { flush(); cur = { v: [[c.x, c.y]], it: [[0, 0]], ot: [[0, 0]] }; start = last = [c.x, c.y]; }
    else if (c.type === "L") { cur.v.push([c.x, c.y]); cur.it.push([0, 0]); cur.ot.push([0, 0]); last = [c.x, c.y]; }
    else if (c.type === "C" || c.type === "Q") {
      let c1, c2;
      if (c.type === "Q") { c1 = [last[0] + (2 / 3) * (c.x1 - last[0]), last[1] + (2 / 3) * (c.y1 - last[1])]; c2 = [c.x + (2 / 3) * (c.x1 - c.x), c.y + (2 / 3) * (c.y1 - c.y)]; }
      else { c1 = [c.x1, c.y1]; c2 = [c.x2, c.y2]; }
      const i = cur.v.length - 1;
      cur.ot[i] = [c1[0] - last[0], c1[1] - last[1]];
      cur.v.push([c.x, c.y]); cur.it.push([c2[0] - c.x, c2[1] - c.y]); cur.ot.push([0, 0]); last = [c.x, c.y];
    } else if (c.type === "Z") flush();
  }
  flush();
  return out.map((p) => Object.assign(new Shape(), { vertices: p.v, inTangents: p.it, outTangents: p.ot, closed: true }));
}

const PVT = { NO_VALUE: 6412, ThreeD_SPATIAL: 6413, ThreeD: 6414, TwoD_SPATIAL: 6415, TwoD: 6416, OneD: 6417, COLOR: 6418, CUSTOM_VALUE: 6419, MARKER: 6420, LAYER_INDEX: 6421, MASK_INDEX: 6422, SHAPE: 6423, TEXT_DOCUMENT: 6424 };
const PT = { PROPERTY: 6212, INDEXED_GROUP: 6213, NAMED_GROUP: 6214 };
const KIT = { LINEAR: 6612, BEZIER: 6613, HOLD: 6614 };
const enums = {
  PropertyValueType: PVT, PropertyType: PT, KeyframeInterpolationType: KIT,
  BlendingMode: { NORMAL: 5212, MULTIPLY: 5216, SCREEN: 5220, OVERLAY: 5222, SOFT_LIGHT: 5223, ADD: 5230 },
  TrackMatteType: { NO_TRACK_MATTE: 5012, ALPHA: 5013, ALPHA_INVERTED: 5014, LUMA: 5015, LUMA_INVERTED: 5016 },
  MaskMode: { NONE: 6812, ADD: 6813, SUBTRACT: 6814, INTERSECT: 6815 },
  ParagraphJustification: { LEFT_JUSTIFY: 7413, CENTER_JUSTIFY: 7415, RIGHT_JUSTIFY: 7414 },
  RQItemStatus: { DONE: 3016, QUEUED: 3015 },
};

class KeyframeEase { constructor(speed, influence) { if (influence < 0.1 || influence > 100) throw new Error("influence out of range"); this.speed = speed; this.influence = influence; } }
class Shape { constructor() { this.vertices = []; this.inTangents = []; this.outTangents = []; this.closed = true; } }
class MarkerValue { constructor(c) { this.comment = c; this.duration = 0; } }
class TextDocument { constructor(t) { this.text = t; this.fontSize = 72; this.font = "Arial"; this.applyFill = true; this.applyStroke = false; this.fillColor = [1, 1, 1]; this.strokeColor = [0, 0, 0]; this.strokeWidth = 0; this.tracking = 0; } }
const clone = (v) => (v && typeof v === "object" ? (v instanceof Shape ? Object.assign(new Shape(), structuredClone({ ...v })) : v instanceof TextDocument ? Object.assign(new TextDocument(), { ...v }) : structuredClone(v)) : v);

class Prop {
  constructor(name, matchName, value, opts = {}) {
    Object.assign(this, { name, matchName, value, propertyType: PT.PROPERTY, keys: [], expression: "", expressionError: "", canSetExpression: true, dimensionsSeparated: false, isSpatial: !!opts.spatial });
    this.propertyValueType = opts.type || (value instanceof Shape ? PVT.SHAPE : value instanceof TextDocument ? PVT.TEXT_DOCUMENT : Array.isArray(value) ? (value.length === 4 ? PVT.COLOR : PVT.TwoD) : PVT.OneD);
  }
  get numKeys() { return this.keys.length; }
  get numProperties() { return 0; }
  get expressionEnabled() { return !!this.expression; }
  check(v) {
    if (this.propertyValueType === PVT.SHAPE && !(v instanceof Shape)) throw new Error(`${this.name}: expects Shape`);
    if (this.propertyValueType === PVT.TEXT_DOCUMENT && !(v instanceof TextDocument)) throw new Error(`${this.name}: expects TextDocument`);
    if (Array.isArray(this.value) && !Array.isArray(v)) throw new Error(`${this.name}: expects array, got ${JSON.stringify(v)}`);
    if (typeof this.value === "number" && typeof v !== "number") throw new Error(`${this.name}: expects number, got ${JSON.stringify(v)}`);
    if (typeof v === "number" && !isFinite(v)) throw new Error(`${this.name}: NaN`);
    if (Array.isArray(v) && v.some((x) => typeof x !== "number" || !isFinite(x))) throw new Error(`${this.name}: bad vector ${JSON.stringify(v)}`);
    if (v instanceof Shape) for (const a of [v.vertices, v.inTangents, v.outTangents]) if (a.length !== v.vertices.length || a.some((p) => p.some((x) => !isFinite(x)))) throw new Error("bad shape");
  }
  setValue(v) { if (this.keys.length) throw new Error(`Can't setValue on keyed ${this.name}`); this.check(v); this.value = clone(v); }
  valueAtTime(t) {
    if (!this.keys.length) return clone(this.value);
    const k = this.keys;
    if (t <= k[0].t) return clone(k[0].v);
    if (t >= k[k.length - 1].t) return clone(k[k.length - 1].v);
    for (let i = 0; i < k.length - 1; i++) if (t >= k[i].t && t <= k[i + 1].t) {
      const f = (t - k[i].t) / (k[i + 1].t - k[i].t), a = k[i].v, b = k[i + 1].v;
      if (typeof a === "number") return a + (b - a) * f;
      if (Array.isArray(a)) return a.map((x, j) => x + (b[j] - x) * f);
      return clone(f < 0.5 ? a : b);
    }
  }
  setValueAtTime(t, v) {
    this.check(v);
    const ex = this.keys.find((k) => Math.abs(k.t - t) < 1e-6);
    if (ex) ex.v = clone(v);
    else { this.keys.push({ t, v: clone(v), iT: KIT.LINEAR, oT: KIT.LINEAR, iE: null, oE: null }); this.keys.sort((a, b) => a.t - b.t); }
  }
  k(i) { if (i < 1 || i > this.keys.length) throw new Error(`key ${i} out of range on ${this.name}`); return this.keys[i - 1]; }
  nearestKeyIndex(t) { let best = 1, d = Infinity; this.keys.forEach((k, i) => { if (Math.abs(k.t - t) < d) { d = Math.abs(k.t - t); best = i + 1; } }); return best; }
  keyTime(i) { return this.k(i).t; }
  keyValue(i) { return clone(this.k(i).v); }
  setValueAtKey(i, v) { this.check(v); this.k(i).v = clone(v); }
  removeKey(i) { this.k(i); this.keys.splice(i - 1, 1); }
  easeDims() { if (this.isSpatial || this.propertyValueType === PVT.SHAPE || this.propertyValueType === PVT.COLOR) return 1; return Array.isArray(this.value) ? this.value.length : 1; }
  setTemporalEaseAtKey(i, a, b) {
    const n = this.easeDims();
    if (a.length !== n || b.length !== n) throw new Error(`ease dims ${a.length} != ${n} on ${this.name}`);
    if (![...a, ...b].every((e) => e instanceof KeyframeEase)) throw new Error("not KeyframeEase");
    Object.assign(this.k(i), { iE: a, oE: b, iT: KIT.BEZIER, oT: KIT.BEZIER });
  }
  keyInTemporalEase(i) { return this.k(i).iE || [new KeyframeEase(0, 16.67)]; }
  keyOutTemporalEase(i) { return this.k(i).oE || [new KeyframeEase(0, 16.67)]; }
  setInterpolationTypeAtKey(i, a, b = a) { if (!Object.values(KIT).includes(a) || !Object.values(KIT).includes(b)) throw new Error("bad interp"); Object.assign(this.k(i), { iT: a, oT: b }); }
  keyInInterpolationType(i) { return this.k(i).iT; }
  keyOutInterpolationType(i) { return this.k(i).oT; }
  setSpatialAutoBezierAtKey(i) { if (!this.isSpatial) throw new Error("not spatial"); this.k(i); }
  setSpatialContinuousAtKey(i) { this.setSpatialAutoBezierAtKey(i); }
  setSpatialTangentsAtKey(i, a, b) { this.setSpatialAutoBezierAtKey(i); Object.assign(this.k(i), { iS: a, oS: b }); }
  keyInSpatialTangent(i) { return this.k(i).iS || [0, 0]; }
  keyOutSpatialTangent(i) { return this.k(i).oS || [0, 0]; }
  get parentProperty() { return this._parent; }
  remove() { this._parent._children.splice(this._parent._children.indexOf(this), 1); }
  clone() { const p = Object.assign(Object.create(Prop.prototype), this); p.value = clone(this.value); p.keys = this.keys.map((k) => ({ ...k, v: clone(k.v) })); return p; }
}

class Group {
  constructor(name, matchName, children = [], factory = null) {
    Object.assign(this, { name, matchName, propertyType: PT.NAMED_GROUP, _children: [], factory });
    children.forEach((c) => this.adopt(c));
  }
  adopt(c) { c._parent = this; this._children.push(c); return c; }
  get numProperties() { return this._children.length; }
  get parentProperty() { return this._parent; }
  property(r) { if (typeof r === "number") return this._children[r - 1] || null; return this._children.find((c) => c.name === r || c.matchName === r) || null; }
  addProperty(mn) {
    const make = FACTORY[mn];
    if (!make) throw new Error(`mock: cannot add ${mn} to ${this.matchName}`);
    const c = this.adopt(make());
    if (this.matchName === "ADBE Effect Parade" || this.matchName.endsWith("Vectors Group")) {
      const same = this._children.filter((x) => x.matchName === mn).length;
      if (same > 1) c.name = `${c.name} ${same}`;
    }
    return c;
  }
  remove() { this._parent._children.splice(this._parent._children.indexOf(this), 1); }
  clone() { const g = new Group(this.name, this.matchName); g.propertyType = this.propertyType; this._children.forEach((c) => g.adopt(c.clone())); return g; }
}

const P = (n, m, v, o) => new Prop(n, m, v, o);
const vectorTransform = () => new Group("Transform", "ADBE Vector Transform Group", [P("Anchor Point", "ADBE Vector Anchor", [0, 0]), P("Position", "ADBE Vector Position", [0, 0]), P("Scale", "ADBE Vector Scale", [100, 100]), P("Rotation", "ADBE Vector Rotation", 0), P("Opacity", "ADBE Vector Group Opacity", 100)]);
const FACTORY = {
  "ADBE Vector Group": () => new Group("Group", "ADBE Vector Group", [new Group("Contents", "ADBE Vectors Group"), vectorTransform()]),
  "ADBE Vector Shape - Rect": () => new Group("Rectangle Path 1", "ADBE Vector Shape - Rect", [P("Size", "ADBE Vector Rect Size", [100, 100]), P("Position", "ADBE Vector Rect Position", [0, 0]), P("Roundness", "ADBE Vector Rect Roundness", 0)]),
  "ADBE Vector Shape - Ellipse": () => new Group("Ellipse Path 1", "ADBE Vector Shape - Ellipse", [P("Size", "ADBE Vector Ellipse Size", [100, 100])]),
  "ADBE Vector Shape - Star": () => new Group("Polystar Path 1", "ADBE Vector Shape - Star", [P("Type", "ADBE Vector Star Type", 1), P("Points", "ADBE Vector Star Points", 5), P("Outer Radius", "ADBE Vector Star Outer Radius", 100), P("Inner Radius", "ADBE Vector Star Inner Radius", 50)]),
  "ADBE Vector Shape - Group": () => new Group("Path 1", "ADBE Vector Shape - Group", [P("Path", "ADBE Vector Shape", new Shape())]),
  "ADBE Vector Graphic - Fill": () => new Group("Fill 1", "ADBE Vector Graphic - Fill", [P("Color", "ADBE Vector Fill Color", [1, 0, 0, 1]), P("Opacity", "ADBE Vector Fill Opacity", 100)]),
  "ADBE Vector Graphic - Stroke": () => new Group("Stroke 1", "ADBE Vector Graphic - Stroke", [P("Color", "ADBE Vector Stroke Color", [1, 1, 1, 1]), P("Stroke Width", "ADBE Vector Stroke Width", 2), P("Line Cap", "ADBE Vector Stroke Line Cap", 1)]),
  "ADBE Vector Graphic - G-Fill": () => new Group("Gradient Fill 1", "ADBE Vector Graphic - G-Fill", [P("Type", "ADBE Vector Grad Type", 1), P("Start Point", "ADBE Vector Grad Start Pt", [0, 0]), P("End Point", "ADBE Vector Grad End Pt", [100, 0])]),
  "ADBE Vector Filter - Trim": () => new Group("Trim Paths 1", "ADBE Vector Filter - Trim", [P("Start", "ADBE Vector Trim Start", 0), P("End", "ADBE Vector Trim End", 100), P("Offset", "ADBE Vector Trim Offset", 0)]),
  "ADBE Vector Filter - Repeater": () => new Group("Repeater 1", "ADBE Vector Filter - Repeater", [P("Copies", "ADBE Vector Repeater Copies", 3)]),
  "ADBE Slider Control": () => new Group("Slider Control", "ADBE Slider Control", [P("Slider", "ADBE Slider Control-0001", 0)]),
  "ADBE Roughen Edges": () => new Group("Roughen Edges", "ADBE Roughen Edges", ["Edge Type", "Border", "Edge Sharpness", "Fractal Influence", "Scale", "Complexity", "Evolution"].map((n, i) => P(n, `ADBE Roughen Edges-000${i + 1}`, 0))),
  "ADBE Venetian Blinds": () => new Group("Venetian Blinds", "ADBE Venetian Blinds", ["Transition Completion", "Direction", "Width", "Feather"].map((n, i) => P(n, `ADBE Venetian Blinds-000${i + 1}`, 0))),
  "ADBE WRPMESH": () => new Group("Warp", "ADBE WRPMESH", ["Warp Style", "Warp Axis", "Bend"].map((n, i) => P(n, `ADBE WRPMESH-000${i + 1}`, 0))),
  "ADBE Noise": () => new Group("Noise", "ADBE Noise", [P("Amount of Noise", "ADBE Noise-0001", 0)]),
  "ADBE Turbulent Displace": () => new Group("Turbulent Displace", "ADBE Turbulent Displace", ["Displacement", "Amount", "Size", "Offset", "Complexity", "Evolution"].map((n, i) => P(n, `ADBE Turbulent Displace-000${i + 1}`, 0))),
  "ADBE Ramp": () => new Group("Gradient Ramp", "ADBE Ramp", [P("Start Color", "ADBE Ramp-0002", [1, 1, 1, 1])]),
  "ADBE Mask Atom": () => new Group("Mask 1", "ADBE Mask Atom", [P("Mask Path", "ADBE Mask Shape", new Shape()), P("Mask Feather", "ADBE Mask Feather", [0, 0]), P("Mask Opacity", "ADBE Mask Opacity", 100), P("Mask Expansion", "ADBE Mask Offset", 0)]),
};
const EFFECTS = [
  ["Slider Control", "ADBE Slider Control", "Expression Controls"], ["Roughen Edges", "ADBE Roughen Edges", "Stylize"], ["Venetian Blinds", "ADBE Venetian Blinds", "Transition"],
  ["Warp", "ADBE WRPMESH", "Distort"], ["Noise", "ADBE Noise", "Noise & Grain"], ["Turbulent Displace", "ADBE Turbulent Displace", "Distort"], ["Gradient Ramp", "ADBE Ramp", "Generate"],
].map(([displayName, matchName, category]) => ({ displayName, matchName, category }));

function localMatrix(l, t) {
  const tg = l._root.property("ADBE Transform Group");
  const a = tg.property("ADBE Anchor Point").valueAtTime(t), p = tg.property("ADBE Position").valueAtTime(t);
  const s = tg.property("ADBE Scale").valueAtTime(t), r = tg.property("ADBE Rotate Z").valueAtTime(t) * Math.PI / 180;
  const cs = Math.cos(r), sn = Math.sin(r), sx = s[0] / 100, sy = s[1] / 100;
  // x' = R S (x - a) + p
  return [cs * sx, sn * sx, -sn * sy, cs * sy, p[0] - (cs * sx * a[0] - sn * sy * a[1]), p[1] - (sn * sx * a[0] + cs * sy * a[1])];
}
const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
const invert = (m) => { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const apply = (m, v) => [m[0] * v[0] + m[2] * v[1] + m[4], m[1] * v[0] + m[3] * v[1] + m[5]];
function worldMatrix(l, t) { const m = localMatrix(l, t); return l.parent ? mul(worldMatrix(l.parent, t), m) : m; }
function worldRotation(l, t) { const r = l._root.property("ADBE Transform Group").property("ADBE Rotate Z").valueAtTime(t); return l.parent ? r + worldRotation(l.parent, t) : r; }
function worldScale(l, t) { const s = l._root.property("ADBE Transform Group").property("ADBE Scale").valueAtTime(t); const ps = l.parent ? worldScale(l.parent, t) : [100, 100]; return [s[0] * ps[0] / 100, s[1] * ps[1] / 100]; }

class CompItem {}
class FootageItem {}
class SolidSource {}
class AVLayer {}
class ShapeLayer extends AVLayer {}
class TextLayer extends AVLayer {}
class CameraLayer {}
class LightLayer {}

function makeLayer(comp, Kind, name, extra = {}) {
  const l = Object.create(Kind.prototype);
  const tr = new Group("Transform", "ADBE Transform Group", [
    P("Anchor Point", "ADBE Anchor Point", [0, 0, 0], { spatial: true }), P("Position", "ADBE Position", [comp.width / 2, comp.height / 2, 0], { spatial: true }),
    P("X Position", "ADBE Position_0", comp.width / 2), P("Y Position", "ADBE Position_1", comp.height / 2),
    P("Scale", "ADBE Scale", [100, 100, 100]), P("Orientation", "ADBE Orientation", [0, 0, 0]), P("X Rotation", "ADBE Rotate X", 0), P("Y Rotation", "ADBE Rotate Y", 0), P("Rotation", "ADBE Rotate Z", 0), P("Opacity", "ADBE Opacity", 100),
  ]);
  const root = new Group(name, "ADBE AV Layer", [new Group("Marker", "ADBE Marker"), new Group("Masks", "ADBE Mask Parade"), new Group("Effects", "ADBE Effect Parade"), tr]);
  root.property("ADBE Marker").setValueAtTime = () => {};
  if (Kind === ShapeLayer) root.adopt(new Group("Contents", "ADBE Root Vectors Group"));
  if (Kind === TextLayer) root.adopt(new Group("Text", "ADBE Text Properties", [P("Source Text", "ADBE Text Document", new TextDocument(extra.text || ""))]));
  root.adopt(P("Time Remap", "ADBE Time Remapping", 0));
  Object.assign(l, {
    _root: root, containingComp: comp, name, enabled: true, threeDLayer: false, blendingMode: 5212, trackMatteType: 5012,
    inPoint: 0, outPoint: comp.duration, nullLayer: false, adjustmentLayer: false, selected: false, locked: false, source: null,
    canSetTimeRemapEnabled: true, timeRemapEnabled: false, ...extra,
  });
  return l;
}
const layerProto = {
  property(r) { if (r === "Text" || r === "ADBE Text Properties") return this._root.property("ADBE Text Properties"); return this._root.property(r); },
  get index() { return this.containingComp._layers.indexOf(this) + 1; },
  get numProperties() { return this._root.numProperties; },
  duplicate() { const d = Object.create(Object.getPrototypeOf(this)); Object.assign(d, this); d._root = this._root.clone(); d.selected = false; const L = this.containingComp._layers; L.splice(L.indexOf(this), 0, d); return d; },
  remove() { const L = this.containingComp._layers; L.splice(L.indexOf(this), 1); },
  moveTo(i) { const L = this.containingComp._layers; L.splice(L.indexOf(this), 1); L.splice(i - 1, 0, this); },
  moveBefore(o) { const L = this.containingComp._layers; L.splice(L.indexOf(this), 1); L.splice(L.indexOf(o), 0, this); },
  moveAfter(o) { const L = this.containingComp._layers; L.splice(L.indexOf(this), 1); L.splice(L.indexOf(o) + 1, 0, this); },
  moveToBeginning() { this.moveTo(1); },
  moveToEnd() { const L = this.containingComp._layers; L.splice(L.indexOf(this), 1); L.push(this); },
  get startTime() { return this._st || 0; },
  set startTime(v) { const d = v - (this._st || 0); this._st = v; this.inPoint += d; this.outPoint += d; },
  get parent() { return this._parent || null; },
  set parent(p) {
    // After Effects keeps the child where it is: express its transform in the parent's space at the current time.
    if (p && p !== this._parent) {
      const t = this.containingComp.time, m = worldMatrix(p, t), inv = invert(m);
      const rot = worldRotation(p, t), sc = worldScale(p, t);
      const tg = this._root.property("ADBE Transform Group");
      const pos = tg.property("ADBE Position"), r = tg.property("ADBE Rotate Z"), s = tg.property("ADBE Scale");
      const mapP = (v) => { const q = apply(inv, v); return [q[0], q[1], v[2] || 0]; };
      if (pos.keys.length) pos.keys.forEach((k) => (k.v = mapP(k.v))); else pos.value = mapP(pos.value);
      if (r.keys.length) r.keys.forEach((k) => (k.v -= rot)); else r.value -= rot;
      const mapS = (v) => [v[0] / sc[0] * 100, v[1] / sc[1] * 100, v[2]];
      if (s.keys.length) s.keys.forEach((k) => (k.v = mapS(k.v))); else s.value = mapS(s.value);
    }
    this._parent = p;
  },
  setParentWithJump(p) { this._parent = p; },
  setTrackMatte(m, t) { this.trackMatteType = t; this.trackMatteLayer = m; },
  sourceRectAtTime() {
    const shapes = []; const walk = (g) => g._children?.forEach((c) => (c.matchName === "ADBE Vector Shape" ? shapes.push(c.value) : walk(c)));
    walk(this._root);
    const pts = shapes.flatMap((s) => s.vertices);
    if (!pts.length) return { left: -50, top: -50, width: 100, height: 100 };
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return { left: Math.min(...xs), top: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  },
};
for (const K of [AVLayer, CameraLayer, LightLayer]) Object.defineProperties(K.prototype, Object.getOwnPropertyDescriptors(layerProto));

function centerAnchor(l, w, h) { l._root.property("ADBE Transform Group").property("ADBE Anchor Point").value = [w / 2, h / 2, 0]; return l; }

function makeComp(project, name, w, h, pa, dur, fps) {
  const c = Object.create(CompItem.prototype);
  Object.assign(c, { name, width: w, height: h, pixelAspect: pa, duration: dur, frameRate: fps, time: 0, bgColor: [0, 0, 0], _layers: [], id: project._items.length + 1, typeName: "Composition", workAreaStart: 0, workAreaDuration: dur });
  Object.defineProperty(c, "frameDuration", { get() { return 1 / this.frameRate; } });
  Object.defineProperty(c, "numLayers", { get() { return this._layers.length; } });
  Object.defineProperty(c, "selectedLayers", { get() { return this._layers.filter((l) => l.selected); } });
  c.layer = (r) => (typeof r === "number" ? c._layers[r - 1] : c._layers.find((l) => l.name === r)) || null;
  c.openInViewer = () => { project.activeItem = c; };
  c.markerProperty = { setValueAtTime() {} };
  c.saveFrameToPng = (t, f) => fs.writeFileSync(f.fsName, Buffer.from("89504e470d0a1a0a", "hex"));
  const add = (l) => { c._layers.unshift(l); return l; };
  c.layers = {
    addSolid: (col, n, w2, h2) => add(centerAnchor(makeLayer(c, AVLayer, n, { source: Object.assign(new FootageItem(), { width: w2, height: h2, mainSource: Object.assign(new SolidSource(), { color: [...col] }), name: n }) }), w2, h2)),
    addNull: () => add(makeLayer(c, AVLayer, "Null 1", { nullLayer: true, source: { width: 100, height: 100 } })),
    addText: (t) => add(makeLayer(c, TextLayer, t, { text: t })),
    addShape: () => add(makeLayer(c, ShapeLayer, "Shape Layer 1")),
    addCamera: (n) => add(makeLayer(c, CameraLayer, n)),
    addLight: (n) => add(makeLayer(c, LightLayer, n)),
    add: (item) => add(makeLayer(c, AVLayer, item.name, { source: item })),
    precompose: (idx, n) => {
      const nc = project.items.addComp(n, c.width, c.height, 1, c.duration, c.frameRate);
      const moved = idx.map((i) => c._layers[i - 1]);
      moved.forEach((l) => { c._layers.splice(c._layers.indexOf(l), 1); l.containingComp = nc; nc._layers.push(l); });
      const pl = makeLayer(c, AVLayer, n, { source: nc });
      c._layers.splice(idx[0] - 1, 0, pl);
      return nc;
    },
  };
  return c;
}

// Serialise a comp so the preview renderer can draw exactly what the tools built.
export function exportComp(c) {
  const ser = (n) => {
    if (n instanceof Prop) {
      const o = { name: n.name, matchName: n.matchName, value: n.value instanceof TextDocument ? { ...n.value } : n.value };
      if (n.keys.length) o.keys = n.keys.map((k) => ({ t: k.t, v: k.v instanceof TextDocument ? { ...k.v } : k.v, iT: k.iT, oT: k.oT, iE: k.iE && k.iE.map((e) => ({ ...e })), oE: k.oE && k.oE.map((e) => ({ ...e })) }));
      if (n.expression) o.expression = n.expression;
      return o;
    }
    return { name: n.name, matchName: n.matchName, children: n._children.map(ser) };
  };
  return {
    name: c.name, width: c.width, height: c.height, fps: c.frameRate, duration: c.duration, bgColor: c.bgColor,
    layers: c._layers.map((l) => ({
      name: l.name, kind: l instanceof TextLayer ? "text" : l instanceof ShapeLayer ? "shape" : l.nullLayer ? "null" : l.adjustmentLayer ? "adjustment" : l.source?.mainSource instanceof SolidSource ? "solid" : "other",
      enabled: l.enabled, threeD: l.threeDLayer, inPoint: l.inPoint, outPoint: l.outPoint, parent: l.parent ? l.parent.name : null,
      solid: l.source?.mainSource instanceof SolidSource ? { color: l.source.mainSource.color, width: l.source.width, height: l.source.height } : null,
      root: ser(l._root),
    })),
  };
}

export function loadBridge(docsDir) {
  const project = { _items: [], activeItem: null, file: null, renderQueue: { items: { add: () => ({ outputModule: () => ({ applyTemplate() {}, templates: [] }), applyTemplate() {}, status: 3016 }) }, render() {} } };
  Object.defineProperty(project, "numItems", { get() { return this._items.length; } });
  project.item = (i) => project._items[i - 1];
  project.items = { addComp: (...a) => { const c = makeComp(project, ...a); project._items.push(c); return c; } };
  project.save = () => {};
  project.importFile = () => { const f = Object.assign(new FootageItem(), { name: "img.png", id: 99, width: 100, height: 100 }); project._items.push(f); return f; };
  const undo = [];
  const app = {
    version: "mock-24", project, effects: EFFECTS, tasks: [],
    get activeItem() { return project.activeItem; },
    scheduleTask(code) { this.tasks.push(code); return this.tasks.length; },
    cancelTask() {},
    beginUndoGroup(n) { undo.push(n); }, endUndoGroup() {},
    findMenuCommandId: () => 3781,
    executeCommand(id) {
      if (id !== 3781) return;
      const c = project.activeItem, t = c.selectedLayers[0];
      const s = c.layers.addShape(); s.name = `${t.name} Outlines`;
      const doc = t._root.property("ADBE Text Properties").property(1).value;
      const font = loadFont(doc.font);
      const tr = (l, n) => l._root.property("ADBE Transform Group").property(n);
      for (const n of ["ADBE Position", "ADBE Anchor Point", "ADBE Scale", "ADBE Rotate Z", "ADBE Opacity"]) tr(s, n).value = clone(tr(t, n).value);
      const chars = [...doc.text];
      const track = (doc.tracking || 0) / 1000 * doc.fontSize;
      const adv = (ch) => (font ? font.getAdvanceWidth(ch, doc.fontSize) : 100) + track;
      const total = chars.reduce((a, ch) => a + adv(ch), 0) - track;
      let x = doc.justification === enums.ParagraphJustification.CENTER_JUSTIFY ? -total / 2 : doc.justification === enums.ParagraphJustification.RIGHT_JUSTIFY ? -total : 0;
      chars.forEach((ch, i) => {
        if (ch === " ") { x += adv(ch); return; }
        const g = s._root.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group"); g.name = ch;
        const shapes = font ? glyphToShapes(font.getPath(ch, x, 0, doc.fontSize).commands) : [Object.assign(new Shape(), { vertices: [[x, 0], [x + 80, 0], [x + 80, -120], [x, -120]], inTangents: [[0, 0], [0, 0], [0, 0], [0, 0]], outTangents: [[0, 0], [0, 0], [0, 0], [0, 0]], closed: true })];
        shapes.forEach((sh, k) => { const pth = g.property(1).addProperty("ADBE Vector Shape - Group"); pth.name = `Path ${k + 1}`; pth.property(1).value = sh; });
        if (doc.applyFill) g.property(1).addProperty("ADBE Vector Graphic - Fill").property(1).value = [...doc.fillColor, 1];
        if (doc.applyStroke) { const st = g.property(1).addProperty("ADBE Vector Graphic - Stroke"); st.property(1).value = [...doc.strokeColor, 1]; st.property(2).value = doc.strokeWidth; }
        x += adv(ch);
      });
      c._layers.forEach((l) => (l.selected = false)); s.selected = true; t.enabled = false;
    },
    newProject() {}, open() {},
  };
  class MFile {
    constructor(p) { this.fsName = p; this.name = path.basename(p); this.encoding = "UTF-8"; }
    get exists() { return fs.existsSync(this.fsName); }
    get length() { return fs.statSync(this.fsName).size; }
    open(m) { this.mode = m; this.buf = m === "r" ? fs.readFileSync(this.fsName, "utf8") : ""; return true; }
    read() { return this.buf; }
    write(s) { this.buf += s; }
    close() { if (this.mode === "w") fs.writeFileSync(this.fsName, this.buf); }
    remove() { fs.rmSync(this.fsName, { force: true }); return true; }
    rename(n) { const np = path.join(path.dirname(this.fsName), n); fs.renameSync(this.fsName, np); this.fsName = np; this.name = n; return true; }
  }
  class MFolder {
    constructor(p) { this.fsName = p; }
    get exists() { return fs.existsSync(this.fsName); }
    create() { fs.mkdirSync(this.fsName, { recursive: true }); return true; }
    getFiles(mask) { const re = new RegExp("^" + mask.replace(".", "\\.").replace("*", ".*") + "$"); return fs.readdirSync(this.fsName).filter((n) => re.test(n)).map((n) => new MFile(path.join(this.fsName, n))); }
    execute() {}
  }
  MFolder.myDocuments = { fsName: docsDir };
  const ui = (t = "") => ({ text: t, add: (type, b, txt) => ui(txt), layout: { layout() {} }, show() {}, center() {} });
  class Window { constructor() { Object.assign(this, ui()); } }
  class Panel {}
  const $ = { global: null, sleep() {}, line: 0 };
  const ctx = vm.createContext({
    app, $, File: MFile, Folder: MFolder, Window, Panel, KeyframeEase, Shape, MarkerValue, ImportOptions: class { constructor(f) { this.file = f; } },
    CompItem, FootageItem, SolidSource, AVLayer, ShapeLayer, TextLayer, CameraLayer, LightLayer, ...enums,
  });
  $.global = ctx;
  const src = fs.readFileSync(new URL("../ae/AE MCP Bridge.jsx", import.meta.url), "utf8");
  vm.runInContext(src, ctx, { filename: "AE MCP Bridge.jsx" });
  return { app, project, AEMCP: ctx.AEMCP, undo };
}
