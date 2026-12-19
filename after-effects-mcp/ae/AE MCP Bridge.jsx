/*
 * AE MCP Bridge
 * -------------
 * Install: copy this file into
 *   Windows: C:\Program Files\Adobe\Adobe After Effects <version>\Support Files\Scripts\ScriptUI Panels\
 *   macOS:   /Applications/Adobe After Effects <version>/Scripts/ScriptUI Panels/
 * Then in After Effects: Settings > Scripting & Expressions > "Allow Scripts to Write Files and Access Network" ON,
 * restart, and open Window > AE MCP Bridge.jsx.
 *
 * The MCP server writes cmd_<id>.json files into the bridge folder; this panel runs each command
 * inside After Effects (one undo group per command) and writes res_<id>.json back.
 *
 * ExtendScript is ES3: no JSON object, no Array.forEach/indexOf, no let/const.
 */
(function (thisObj) {
    var G = $.global;
    if (G.AEMCP && G.AEMCP.taskId) {
        try { app.cancelTask(G.AEMCP.taskId); } catch (e0) {}
    }

    var AEMCP = { version: "1.0.0", taskId: null, busy: false, log: [] };
    G.AEMCP = AEMCP;

    var BRIDGE_DIR = Folder.myDocuments.fsName + "/ae-mcp-bridge";

    function isArr(v) { return Object.prototype.toString.call(v) === "[object Array]"; }

    /* ------------------------------------------------------------------ JSON */
    function quote(s) {
        return '"' + String(s).replace(/[\\"\u0000-\u001f\u2028\u2029]/g, function (c) {
            if (c === "\\") return "\\\\";
            if (c === '"') return '\\"';
            if (c === "\n") return "\\n";
            if (c === "\r") return "\\r";
            if (c === "\t") return "\\t";
            return "\\u" + ("0000" + c.charCodeAt(0).toString(16)).slice(-4);
        }) + '"';
    }
    function toJSON(v) {
        if (v === null || v === undefined) return "null";
        var t = typeof v;
        if (t === "number") return isFinite(v) ? String(v) : "null";
        if (t === "boolean") return v ? "true" : "false";
        if (t === "string") return quote(v);
        if (t === "function") return "null";
        if (isArr(v)) {
            var a = [];
            for (var i = 0; i < v.length; i++) a.push(toJSON(v[i]));
            return "[" + a.join(",") + "]";
        }
        if (t === "object") {
            var p = [];
            for (var k in v) {
                if (!v.hasOwnProperty(k)) continue;
                if (typeof v[k] === "function") continue;
                p.push(quote(k) + ":" + toJSON(v[k]));
            }
            return "{" + p.join(",") + "}";
        }
        return quote(String(v));
    }
    function fromJSON(s) { return eval("(" + s + ")"); }
    AEMCP.toJSON = toJSON;

    /* ------------------------------------------------------------- file io */
    function readText(f) {
        f.encoding = "UTF-8";
        if (!f.open("r")) throw new Error("Cannot read " + f.fsName);
        var s = f.read();
        f.close();
        return s;
    }
    function writeText(path, s) {
        var tmp = new File(path + ".tmp");
        tmp.encoding = "UTF-8";
        if (!tmp.open("w")) throw new Error("Cannot write " + tmp.fsName + " (enable 'Allow Scripts to Write Files')");
        tmp.write(s);
        tmp.close();
        var finalFile = new File(path);
        if (finalFile.exists) finalFile.remove();
        tmp.rename(finalFile.name);
    }

    /* ------------------------------------------------------------- helpers */
    function has(o, k) { return o && o[k] !== undefined && o[k] !== null; }
    function inArr(a, v) { for (var i = 0; i < a.length; i++) if (a[i] === v) return true; return false; }

    function toColor(c) {
        if (c === undefined || c === null) return null;
        if (isArr(c)) {
            var big = c[0] > 1 || c[1] > 1 || c[2] > 1;
            return big ? [c[0] / 255, c[1] / 255, c[2] / 255] : [c[0], c[1], c[2]];
        }
        var h = String(c).replace("#", "");
        if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
        return [parseInt(h.substr(0, 2), 16) / 255, parseInt(h.substr(2, 2), 16) / 255, parseInt(h.substr(4, 2), 16) / 255];
    }

    function findItemByName(name, type) {
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            if (it.name === name && (!type || it instanceof type)) return it;
        }
        return null;
    }
    function getComp(args) {
        var c = null;
        if (has(args, "comp")) {
            c = findItemByName(args.comp, CompItem);
            if (!c) throw new Error("Comp not found: " + args.comp);
        } else {
            c = app.project.activeItem;
            if (!(c instanceof CompItem)) throw new Error("No active comp. Pass 'comp' (comp name) or open a comp.");
        }
        return c;
    }
    function getLayer(comp, ref) {
        var l = null;
        if (typeof ref === "number") { if (ref >= 1 && ref <= comp.numLayers) l = comp.layer(ref); }
        else if (ref !== undefined && ref !== null) l = comp.layer(String(ref));
        if (!l) throw new Error("Layer not found in '" + comp.name + "': " + ref);
        return l;
    }
    function timeOf(comp, o, fallback) {
        if (o === undefined || o === null) return fallback;
        if (typeof o === "number") return o;
        if (has(o, "frame")) return o.frame * comp.frameDuration;
        if (has(o, "time")) return o.time;
        return fallback;
    }
    function fr(comp, n) { return n * comp.frameDuration; }

    var ALIAS = {
        "position": "ADBE Transform Group/ADBE Position",
        "xposition": "ADBE Transform Group/ADBE Position_0",
        "yposition": "ADBE Transform Group/ADBE Position_1",
        "scale": "ADBE Transform Group/ADBE Scale",
        "rotation": "ADBE Transform Group/ADBE Rotate Z",
        "xrotation": "ADBE Transform Group/ADBE Rotate X",
        "yrotation": "ADBE Transform Group/ADBE Rotate Y",
        "zrotation": "ADBE Transform Group/ADBE Rotate Z",
        "orientation": "ADBE Transform Group/ADBE Orientation",
        "opacity": "ADBE Transform Group/ADBE Opacity",
        "anchorpoint": "ADBE Transform Group/ADBE Anchor Point",
        "anchor": "ADBE Transform Group/ADBE Anchor Point",
        "timeremap": "ADBE Time Remapping",
        "sourcetext": "ADBE Text Properties/ADBE Text Document"
    };
    function resolveProp(layer, path) {
        var key = String(path).toLowerCase().replace(/[\s_]/g, "");
        var p = ALIAS[key] || String(path);
        var parts = p.split("/");
        var cur = layer;
        for (var i = 0; i < parts.length; i++) {
            var part = parts[i];
            if (part === "") continue;
            var nxt = /^\d+$/.test(part) ? cur.property(parseInt(part, 10)) : cur.property(part);
            if (!nxt) throw new Error("Property '" + part + "' not found (path '" + path + "') on layer '" + layer.name + "'. Use layer_properties to list names.");
            cur = nxt;
        }
        return cur;
    }
    function propPath(prop) {
        var names = [];
        var p = prop;
        while (p && p.parentProperty) { names.unshift(p.name); p = p.parentProperty; }
        return names.join("/");
    }

    function toShape(v) {
        var s = new Shape();
        s.vertices = v.vertices;
        var n = v.vertices.length, zeros = [];
        for (var i = 0; i < n; i++) zeros.push([0, 0]);
        s.inTangents = v.inTangents || zeros;
        s.outTangents = v.outTangents || zeros;
        s.closed = v.closed === undefined ? true : v.closed;
        return s;
    }
    function shapeToObj(s) {
        return { vertices: s.vertices, inTangents: s.inTangents, outTangents: s.outTangents, closed: s.closed };
    }
    function convertValue(prop, v) {
        var t = prop.propertyValueType;
        if (t === PropertyValueType.SHAPE) return (v instanceof Shape) ? v : toShape(v);
        if (t === PropertyValueType.COLOR) { var c = toColor(v); return [c[0], c[1], c[2], 1]; }
        if (t === PropertyValueType.TEXT_DOCUMENT && typeof v === "string") {
            var td = prop.value; td.text = v; return td;
        }
        return v;
    }
    function plainValue(prop, v) {
        var t = prop.propertyValueType;
        if (t === PropertyValueType.SHAPE) return shapeToObj(v);
        if (t === PropertyValueType.TEXT_DOCUMENT) return v.text;
        if (t === PropertyValueType.NO_VALUE || t === PropertyValueType.CUSTOM_VALUE) return null;
        if (t === PropertyValueType.LAYER_INDEX || t === PropertyValueType.MASK_INDEX) return v;
        return v;
    }
    function setStatic(prop, value) {
        if (prop.numKeys > 0) throw new Error("'" + propPath(prop) + "' has keyframes; use set_keyframes or remove_keyframes first.");
        prop.setValue(convertValue(prop, value));
    }

    /* ---------------------------------------------------------------- ease */
    function easeArray(n, speed, infl) {
        var a = [];
        for (var i = 0; i < n; i++) a.push(new KeyframeEase(speed, infl));
        return a;
    }
    function setEaseSafe(prop, idx, inS, inI, outS, outI) {
        var dims = [];
        if (prop.isSpatial) dims.push(1);
        var v = prop.value;
        if (isArr(v)) dims.push(v.length);
        dims.push(1, 2, 3);
        var last = null;
        for (var i = 0; i < dims.length; i++) {
            try { prop.setTemporalEaseAtKey(idx, easeArray(dims[i], inS, inI), easeArray(dims[i], outS, outI)); return; }
            catch (e) { last = e; }
        }
        throw last;
    }
    function clampInf(x) { return Math.max(0.1, Math.min(100, x)); }
    /*
     * ease: "easyEase" (F9) | "easeIn" (Shift+F9, eases arriving) | "easeOut" (Ctrl+Shift+F9, eases leaving)
     *       | "linear" | "hold" | { in: {speed, influence} | "linear", out: {...} | "linear" }
     */
    function applyEase(prop, idx, ease) {
        if (ease === undefined || ease === null) return;
        var L = KeyframeInterpolationType.LINEAR, B = KeyframeInterpolationType.BEZIER, H = KeyframeInterpolationType.HOLD;
        if (ease === "linear") { prop.setInterpolationTypeAtKey(idx, L, L); return; }
        if (ease === "hold") { prop.setInterpolationTypeAtKey(idx, H, H); return; }
        var spec;
        if (ease === "easyEase") spec = { "in": { speed: 0, influence: 33.33 }, "out": { speed: 0, influence: 33.33 } };
        else if (ease === "easeIn") spec = { "in": { speed: 0, influence: 33.33 }, "out": "linear" };
        else if (ease === "easeOut") spec = { "in": "linear", "out": { speed: 0, influence: 33.33 } };
        else spec = ease;
        var i = spec["in"], o = spec.out;
        var iLin = (i === "linear"), oLin = (o === "linear");
        if (!i) i = { speed: 0, influence: 33.33 };
        if (!o) o = { speed: 0, influence: 33.33 };
        if (!(iLin && oLin)) {
            setEaseSafe(prop, idx,
                iLin ? 0 : (i.speed || 0), iLin ? 33.33 : clampInf(has(i, "influence") ? i.influence : 33.33),
                oLin ? 0 : (o.speed || 0), oLin ? 33.33 : clampInf(has(o, "influence") ? o.influence : 33.33));
        }
        prop.setInterpolationTypeAtKey(idx, iLin ? L : B, oLin ? L : B);
    }
    function makePathLinear(prop, idx) {
        if (!prop.isSpatial) return;
        try {
            prop.setSpatialAutoBezierAtKey(idx, false);
            prop.setSpatialContinuousAtKey(idx, false);
            var v = prop.keyValue(idx), z = [];
            for (var i = 0; i < v.length; i++) z.push(0);
            prop.setSpatialTangentsAtKey(idx, z, z);
        } catch (e) {}
    }

    function setKeys(comp, prop, keys, opts) {
        opts = opts || {};
        if (opts.clear) { for (var r = prop.numKeys; r >= 1; r--) prop.removeKey(r); }
        var idxs = [];
        var times = [];
        for (var k = 0; k < keys.length; k++) {
            var key = keys[k];
            var t = timeOf(comp, key, 0);
            prop.setValueAtTime(t, convertValue(prop, key.value));
            times.push(t);
        }
        for (var j = 0; j < keys.length; j++) {
            var idx = prop.nearestKeyIndex(times[j]);
            idxs.push(idx);
            if (opts.spatial !== "auto") makePathLinear(prop, idx);
            var e = has(keys[j], "ease") ? keys[j].ease : (has(opts, "ease") ? opts.ease : null);
            applyEase(prop, idx, e);
        }
        return idxs;
    }

    /* -------------------------------------------------------------- enums */
    function enumKey(name) {
        return String(name).replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[\s\-]+/g, "_").toUpperCase();
    }
    function enumName(enumObj, val) {
        for (var k in enumObj) { try { if (enumObj[k] === val) return k; } catch (e) {} }
        return String(val);
    }
    function blendMode(name) {
        var k = enumKey(name);
        if (BlendingMode[k] === undefined) throw new Error("Unknown blend mode: " + name);
        return BlendingMode[k];
    }

    /* ----------------------------------------------------------- describe */
    function layerType(l) {
        if (l instanceof TextLayer) return "text";
        if (l instanceof ShapeLayer) return "shape";
        if (l instanceof CameraLayer) return "camera";
        if (l instanceof LightLayer) return "light";
        if (l.nullLayer) return "null";
        if (l.adjustmentLayer) return "adjustment";
        if (l.source instanceof CompItem) return "precomp";
        if (l.source && l.source.mainSource instanceof SolidSource) return "solid";
        return "footage";
    }
    function safeVal(l, path, t) {
        try { var p = resolveProp(l, path); return { value: p.valueAtTime(t, false), keys: p.numKeys, expr: p.expressionEnabled ? p.expression : "" }; }
        catch (e) { return null; }
    }
    function describeLayer(l, t) {
        var d = {
            index: l.index, name: l.name, type: layerType(l), enabled: l.enabled,
            inPoint: l.inPoint, outPoint: l.outPoint, startTime: l.startTime,
            parent: l.parent ? l.parent.name : null
        };
        if (l instanceof AVLayer) {
            d.threeD = l.threeDLayer;
            d.blendMode = enumName(BlendingMode, l.blendingMode);
            d.trackMatte = enumName(TrackMatteType, l.trackMatteType);
            if (l.source) d.source = l.source.name;
        }
        var tr = ["position", "scale", "rotation", "opacity", "anchorPoint"];
        d.transform = {};
        for (var i = 0; i < tr.length; i++) { var v = safeVal(l, tr[i], t); if (v) d.transform[tr[i]] = v; }
        var fx = l.property("ADBE Effect Parade");
        if (fx && fx.numProperties) {
            d.effects = [];
            for (var j = 1; j <= fx.numProperties; j++) d.effects.push(fx.property(j).name + " (" + fx.property(j).matchName + ")");
        }
        if (l instanceof TextLayer) d.text = l.property("ADBE Text Properties").property("ADBE Text Document").value.text;
        return d;
    }
    function dumpProps(group, depth, t) {
        var out = [];
        for (var i = 1; i <= group.numProperties; i++) {
            var p = group.property(i);
            var o = { name: p.name, matchName: p.matchName };
            if (p.propertyType === PropertyType.PROPERTY) {
                try {
                    if (p.propertyValueType !== PropertyValueType.NO_VALUE && p.propertyValueType !== PropertyValueType.CUSTOM_VALUE) {
                        var v = p.valueAtTime(t, false);
                        o.value = (p.propertyValueType === PropertyValueType.SHAPE) ? ("shape, " + v.vertices.length + " vertices") : plainValue(p, v);
                    }
                } catch (e) {}
                if (p.numKeys) o.keys = p.numKeys;
                if (p.canSetExpression && p.expression) o.expression = p.expression;
            } else if (depth > 0) {
                o.children = dumpProps(p, depth - 1, t);
            } else if (p.numProperties) {
                o.children = p.numProperties + " (raise depth)";
            }
            out.push(o);
        }
        return out;
    }

    /* ------------------------------------------------------------- shapes */
    var SHAPE_MOD = {
        "trimpaths": "ADBE Vector Filter - Trim", "repeater": "ADBE Vector Filter - Repeater",
        "roundcorners": "ADBE Vector Filter - RC", "wigglepaths": "ADBE Vector Filter - Roughen",
        "zigzag": "ADBE Vector Filter - Zigzag", "puckerbloat": "ADBE Vector Filter - PB",
        "twist": "ADBE Vector Filter - Twist", "offsetpaths": "ADBE Vector Filter - Offset",
        "mergepaths": "ADBE Vector Filter - Merge", "wigglytransform": "ADBE Vector Filter - Wiggler"
    };
    function addFillStroke(contents, s) {
        if (has(s, "gradient")) {
            var gf = contents.addProperty("ADBE Vector Graphic - G-Fill");
            gf.property("ADBE Vector Grad Type").setValue(s.gradient.type === "radial" ? 2 : 1);
            if (s.gradient.start) gf.property("ADBE Vector Grad Start Pt").setValue(s.gradient.start);
            if (s.gradient.end) gf.property("ADBE Vector Grad End Pt").setValue(s.gradient.end);
            // Gradient stop colours are not exposed to ExtendScript: set them in the Gradient Editor
            // (or copy a styled gradient fill from another layer with run_jsx + copyToComp).
        }
        if (has(s, "fill") && s.fill !== false) {
            var f = contents.addProperty("ADBE Vector Graphic - Fill");
            f.property("ADBE Vector Fill Color").setValue(convertColor4(s.fill));
            if (has(s, "fillOpacity")) f.property("ADBE Vector Fill Opacity").setValue(s.fillOpacity);
        }
        if (has(s, "stroke") && s.stroke !== false) {
            var st = contents.addProperty("ADBE Vector Graphic - Stroke");
            st.property("ADBE Vector Stroke Color").setValue(convertColor4(s.stroke));
            st.property("ADBE Vector Stroke Width").setValue(has(s, "strokeWidth") ? s.strokeWidth : 2);
            if (has(s, "lineCap")) st.property("ADBE Vector Stroke Line Cap").setValue({ butt: 1, round: 2, projecting: 3 }[s.lineCap] || 1);
        }
    }
    function convertColor4(c) { var x = toColor(c); return [x[0], x[1], x[2], 1]; }

    function addShapeGroup(layer, s, i) {
        var root = layer.property("ADBE Root Vectors Group");
        var g = root.addProperty("ADBE Vector Group");
        g.name = s.name || (s.type + " " + (i + 1));
        var gc = g.property("ADBE Vectors Group");
        var type = s.type || "rect";
        if (type === "rect") {
            var r = gc.addProperty("ADBE Vector Shape - Rect");
            r.property("ADBE Vector Rect Size").setValue(s.size || [200, 200]);
            if (has(s, "roundness")) r.property("ADBE Vector Rect Roundness").setValue(s.roundness);
        } else if (type === "ellipse") {
            var el = gc.addProperty("ADBE Vector Shape - Ellipse");
            el.property("ADBE Vector Ellipse Size").setValue(s.size || [200, 200]);
        } else if (type === "star" || type === "polygon") {
            var st = gc.addProperty("ADBE Vector Shape - Star");
            st.property("ADBE Vector Star Type").setValue(type === "star" ? 1 : 2);
            st.property("ADBE Vector Star Points").setValue(s.points || 5);
            st.property("ADBE Vector Star Outer Radius").setValue(s.outerRadius || 100);
            if (type === "star") st.property("ADBE Vector Star Inner Radius").setValue(s.innerRadius || 50);
        } else if (type === "path") {
            var pg = gc.addProperty("ADBE Vector Shape - Group");
            pg.property("ADBE Vector Shape").setValue(toShape(s.path));
        } else throw new Error("Unknown shape type: " + type);
        addFillStroke(gc, s);
        var mods = s.modifiers || [];
        for (var m = 0; m < mods.length; m++) {
            var mn = SHAPE_MOD[String(mods[m]).toLowerCase().replace(/[\s_&]/g, "")];
            if (!mn) throw new Error("Unknown modifier: " + mods[m]);
            gc.addProperty(mn);
        }
        var tg = g.property("ADBE Vector Transform Group");
        if (has(s, "position")) tg.property("ADBE Vector Position").setValue(s.position);
        if (has(s, "anchor")) tg.property("ADBE Vector Anchor").setValue(s.anchor);
        if (has(s, "rotation")) tg.property("ADBE Vector Rotation").setValue(s.rotation);
        if (has(s, "scale")) tg.property("ADBE Vector Scale").setValue(s.scale);
        return g;
    }
    function collectByMatch(group, matchName, out, chain) {
        for (var i = 1; i <= group.numProperties; i++) {
            var p = group.property(i);
            if (p.matchName === matchName) out.push({ prop: p, chain: chain.concat([p]) });
            if (p.propertyType !== PropertyType.PROPERTY) collectByMatch(p, matchName, out, chain.concat([p]));
        }
        return out;
    }

    /* ------------------------------------------------------------- anchor */
    function layerRect(l, t) {
        if (l instanceof TextLayer || l instanceof ShapeLayer) return l.sourceRectAtTime(t, false);
        if (l.source && l.source.width) return { left: 0, top: 0, width: l.source.width, height: l.source.height };
        return { left: 0, top: 0, width: 0, height: 0 };
    }
    function setAnchor(l, where, t, keepPosition) {
        var r = layerRect(l, t);
        var w = String(where || "center").toLowerCase();
        var ax = r.left + r.width / 2, ay = r.top + r.height / 2;
        if (w.indexOf("left") >= 0) ax = r.left;
        if (w.indexOf("right") >= 0) ax = r.left + r.width;
        if (w.indexOf("top") >= 0) ay = r.top;
        if (w.indexOf("bottom") >= 0) ay = r.top + r.height;
        var ap = l.property("ADBE Transform Group").property("ADBE Anchor Point");
        var pos = l.property("ADBE Transform Group").property("ADBE Position");
        var old = ap.valueAtTime(t, false);
        var na = [ax, ay].concat(old.length > 2 ? [old[2]] : []);
        if (ap.numKeys > 0) throw new Error("Anchor point is keyframed on '" + l.name + "'.");
        ap.setValue(na);
        if (keepPosition === false) return na;
        var sc = l.property("ADBE Transform Group").property("ADBE Scale").valueAtTime(t, false);
        var rot = l.property("ADBE Transform Group").property("ADBE Rotate Z").valueAtTime(t, false) * Math.PI / 180;
        var dx = (na[0] - old[0]) * sc[0] / 100, dy = (na[1] - old[1]) * sc[1] / 100;
        var ox = dx * Math.cos(rot) - dy * Math.sin(rot), oy = dx * Math.sin(rot) + dy * Math.cos(rot);
        if (pos.dimensionsSeparated) {
            var px = l.property("ADBE Transform Group").property("ADBE Position_0");
            var py = l.property("ADBE Transform Group").property("ADBE Position_1");
            shiftProp(px, ox); shiftProp(py, oy);
        } else shiftProp(pos, [ox, oy]);
        return na;
    }
    function shiftProp(p, d) {
        if (p.numKeys === 0) { p.setValue(addVec(p.value, d)); return; }
        for (var k = 1; k <= p.numKeys; k++) p.setValueAtKey(k, addVec(p.keyValue(k), d));
    }
    function addVec(v, d) {
        if (!isArr(v)) return v + d;
        var o = [];
        for (var i = 0; i < v.length; i++) o.push(v[i] + (i < d.length ? d[i] : 0));
        return o;
    }

    function resolveEffect(name) {
        var want = String(name).toLowerCase();
        for (var i = 0; i < app.effects.length; i++) {
            var e = app.effects[i];
            if (e.matchName.toLowerCase() === want || e.displayName.toLowerCase() === want) return e.matchName;
        }
        throw new Error("Effect not found: " + name + ". Use list_effects to search.");
    }
    function setEffectProps(fx, props, comp) {
        if (!props) return;
        for (var k in props) {
            if (!props.hasOwnProperty(k)) continue;
            var p = fx.property(k);
            if (!p) throw new Error("Effect '" + fx.name + "' has no property '" + k + "'");
            var v = props[k];
            if (v && typeof v === "object" && v.keys) setKeys(comp, p, v.keys, { clear: true, ease: v.ease || "easyEase" });
            else if (v && typeof v === "object" && v.expression) p.expression = v.expression;
            else p.setValue(convertValue(p, v));
        }
    }

    function copyKeys(prop) {
        var keys = [];
        for (var k = 1; k <= prop.numKeys; k++) {
            var o = {
                t: prop.keyTime(k), v: prop.keyValue(k),
                iT: prop.keyInInterpolationType(k), oT: prop.keyOutInterpolationType(k)
            };
            try { o.iE = prop.keyInTemporalEase(k); o.oE = prop.keyOutTemporalEase(k); } catch (e) {}
            if (prop.isSpatial) { try { o.iS = prop.keyInSpatialTangent(k); o.oS = prop.keyOutSpatialTangent(k); } catch (e2) {} }
            keys.push(o);
        }
        return keys;
    }
    function animatedProps(group, out) {
        for (var i = 1; i <= group.numProperties; i++) {
            var p = group.property(i);
            if (p.propertyType === PropertyType.PROPERTY) { if (p.numKeys > 0) out.push(p); }
            else animatedProps(p, out);
        }
        return out;
    }

    function vsub(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
    function vadd(a, b) { return [a[0] + b[0], a[1] + b[1]]; }
    function vmul(a, s) { return [a[0] * s, a[1] * s]; }
    function vdot(a, b) { return a[0] * b[0] + a[1] * b[1]; }

    function ok(o) { return o || { ok: true }; }

    /* ============================================================ COMMANDS */
    var C = {};

    C.ping = function () {
        return { ok: true, bridge: AEMCP.version, ae: app.version, project: app.project.file ? app.project.file.fsName : "(unsaved)" };
    };

    C.project_info = function () {
        var items = [];
        for (var i = 1; i <= app.project.numItems; i++) {
            var it = app.project.item(i);
            var o = { id: it.id, name: it.name, kind: it.typeName };
            if (it instanceof CompItem) { o.width = it.width; o.height = it.height; o.fps = it.frameRate; o.duration = it.duration; o.layers = it.numLayers; }
            else if (it instanceof FootageItem) { o.file = it.file ? it.file.fsName : null; o.width = it.width; o.height = it.height; }
            items.push(o);
        }
        var a = app.project.activeItem;
        return { file: app.project.file ? app.project.file.fsName : null, activeComp: (a instanceof CompItem) ? a.name : null, items: items };
    };

    C.new_project = function (a) {
        if (a.saveCurrent) app.project.save();
        app.newProject();
        return ok();
    };
    C.open_project = function (a) { app.open(new File(a.path)); return C.project_info(); };
    C.save_project = function (a) {
        if (a.path) app.project.save(new File(a.path)); else if (app.project.file) app.project.save(); else throw new Error("Project never saved: pass 'path'.");
        return { ok: true, file: app.project.file.fsName };
    };

    C.create_comp = function (a) {
        var c = app.project.items.addComp(a.name, a.width || 1920, a.height || 1080, a.pixelAspect || 1, a.duration || 10, a.fps || 30);
        if (has(a, "bgColor")) c.bgColor = toColor(a.bgColor);
        if (a.open !== false) c.openInViewer();
        return { ok: true, comp: c.name, id: c.id };
    };
    C.set_comp = function (a) {
        var c = getComp(a);
        if (has(a, "newName")) c.name = a.newName;
        if (has(a, "duration")) c.duration = a.duration;
        if (has(a, "fps")) c.frameRate = a.fps;
        if (has(a, "width")) c.width = a.width;
        if (has(a, "height")) c.height = a.height;
        if (has(a, "bgColor")) c.bgColor = toColor(a.bgColor);
        if (has(a, "workAreaStart")) c.workAreaStart = a.workAreaStart;
        if (has(a, "workAreaDuration")) c.workAreaDuration = a.workAreaDuration;
        if (has(a, "time")) c.time = a.time;
        if (has(a, "motionBlur")) c.motionBlur = a.motionBlur;
        if (a.open) c.openInViewer();
        return ok({ ok: true, comp: c.name });
    };
    C.comp_info = function (a) {
        var c = getComp(a);
        var t = has(a, "time") ? a.time : c.time;
        var layers = [];
        for (var i = 1; i <= c.numLayers; i++) layers.push(describeLayer(c.layer(i), t));
        return { name: c.name, width: c.width, height: c.height, fps: c.frameRate, duration: c.duration, frames: Math.round(c.duration * c.frameRate), time: c.time, bgColor: c.bgColor, layers: layers };
    };

    C.add_layer = function (a) {
        var c = getComp(a);
        var L = c.layers, l, type = a.type;
        var dur = has(a, "duration") ? a.duration : c.duration;
        if (type === "solid" || type === "adjustment") {
            l = L.addSolid(toColor(a.color || (type === "adjustment" ? "#ffffff" : "#808080")), a.name || type, a.width || c.width, a.height || c.height, 1, dur);
            if (type === "adjustment") l.adjustmentLayer = true;
        } else if (type === "null") {
            l = L.addNull(dur);
        } else if (type === "text") {
            l = L.addText(a.text || "Text");
        } else if (type === "shape") {
            l = L.addShape();
        } else if (type === "camera") {
            l = L.addCamera(a.name || "Camera", [c.width / 2, c.height / 2]);
        } else if (type === "light") {
            l = L.addLight(a.name || "Light", [c.width / 2, c.height / 2]);
        } else if (type === "comp" || type === "footage") {
            var src = findItemByName(a.source);
            if (!src) throw new Error("Project item not found: " + a.source);
            l = L.add(src);
        } else throw new Error("Unknown layer type: " + type);
        if (a.name) l.name = a.name;
        if (type === "text") C.set_text({ comp: c.name, layer: l.index, text: a.text, font: a.font, fontSize: a.fontSize, fillColor: a.fillColor, strokeColor: a.strokeColor, strokeWidth: a.strokeWidth, tracking: a.tracking, justification: a.justification, applyFill: a.applyFill, applyStroke: a.applyStroke });
        if (type === "shape" && a.shapes) for (var s = 0; s < a.shapes.length; s++) addShapeGroup(l, a.shapes[s], s);
        applyLayerSettings(c, l, a);
        return { ok: true, layer: l.name, index: l.index };
    };

    function applyLayerSettings(c, l, a) {
        var tr = l.property("ADBE Transform Group");
        if (has(a, "newName")) l.name = a.newName;
        if (has(a, "threeD")) l.threeDLayer = a.threeD;
        if (has(a, "anchorPoint")) setStatic(tr.property("ADBE Anchor Point"), a.anchorPoint);
        if (has(a, "position")) setStatic(tr.property("ADBE Position"), a.position);
        if (has(a, "scale")) { var sv = a.scale; if (typeof sv === "number") sv = [sv, sv, sv]; setStatic(tr.property("ADBE Scale"), sv); }
        if (has(a, "rotation")) setStatic(tr.property("ADBE Rotate Z"), a.rotation);
        if (has(a, "orientation")) setStatic(tr.property("ADBE Orientation"), a.orientation);
        if (has(a, "opacity")) setStatic(tr.property("ADBE Opacity"), a.opacity);
        if (has(a, "blendMode")) l.blendingMode = blendMode(a.blendMode);
        if (has(a, "startTime")) l.startTime = a.startTime;
        if (has(a, "inPoint")) l.inPoint = a.inPoint;
        if (has(a, "outPoint")) l.outPoint = a.outPoint;
        if (has(a, "enabled")) l.enabled = a.enabled;
        if (has(a, "locked")) l.locked = a.locked;
        if (has(a, "shy")) l.shy = a.shy;
        if (has(a, "solo")) l.solo = a.solo;
        if (has(a, "label")) l.label = a.label;
        if (has(a, "motionBlur")) l.motionBlur = a.motionBlur;
        if (has(a, "collapseTransformation")) l.collapseTransformation = a.collapseTransformation;
        if (has(a, "adjustmentLayer")) l.adjustmentLayer = a.adjustmentLayer;
        if (has(a, "guideLayer")) l.guideLayer = a.guideLayer;
        if (has(a, "moveTo")) l.moveTo(a.moveTo);
        if (a.parent !== undefined) {
            if (a.parent === null || a.parent === "") l.parent = null;
            else {
                var p = getLayer(c, a.parent);
                if (has(a, "parentAtTime")) c.time = a.parentAtTime;
                if (a.parentWithJump) l.setParentWithJump(p); else l.parent = p;
            }
        }
    }
    C.set_layer = function (a) {
        var c = getComp(a);
        var names = a.layers || [a.layer];
        for (var i = 0; i < names.length; i++) applyLayerSettings(c, getLayer(c, names[i]), a);
        return ok();
    };

    C.set_text = function (a) {
        var c = getComp(a);
        var l = getLayer(c, a.layer);
        var p = l.property("ADBE Text Properties").property("ADBE Text Document");
        var td = p.value;
        if (has(a, "text")) td.text = a.text;
        if (has(a, "font")) td.font = a.font;
        if (has(a, "fontSize")) td.fontSize = a.fontSize;
        if (has(a, "fillColor")) { td.applyFill = true; td.fillColor = toColor(a.fillColor); }
        if (has(a, "applyFill")) td.applyFill = a.applyFill;
        if (has(a, "strokeColor")) { td.applyStroke = true; td.strokeColor = toColor(a.strokeColor); }
        if (has(a, "strokeWidth")) td.strokeWidth = a.strokeWidth;
        if (has(a, "applyStroke")) td.applyStroke = a.applyStroke;
        if (has(a, "tracking")) td.tracking = a.tracking;
        if (has(a, "leading")) { td.autoLeading = false; td.leading = a.leading; }
        if (has(a, "allCaps")) td.allCaps = a.allCaps;
        if (has(a, "fauxBold")) td.fauxBold = a.fauxBold;
        if (has(a, "justification")) td.justification = { left: ParagraphJustification.LEFT_JUSTIFY, center: ParagraphJustification.CENTER_JUSTIFY, right: ParagraphJustification.RIGHT_JUSTIFY }[a.justification];
        if (p.numKeys > 0) p.setValueAtTime(c.time, td); else p.setValue(td);
        return ok();
    };

    C.add_shapes = function (a) {
        var c = getComp(a);
        var l;
        if (has(a, "layer")) l = getLayer(c, a.layer);
        else { l = c.layers.addShape(); if (a.name) l.name = a.name; }
        var groups = [];
        for (var i = 0; i < a.shapes.length; i++) groups.push(propPath(addShapeGroup(l, a.shapes[i], i)));
        if (!has(a, "layer")) applyLayerSettings(c, l, a);
        return { ok: true, layer: l.name, index: l.index, groups: groups };
    };

    C.add_shape_modifier = function (a) {
        var c = getComp(a), l = getLayer(c, a.layer);
        var mn = SHAPE_MOD[String(a.modifier).toLowerCase().replace(/[\s_&]/g, "")];
        if (!mn) throw new Error("Unknown modifier " + a.modifier);
        var contents = l.property("ADBE Root Vectors Group");
        if (has(a, "group")) contents = contents.property(a.group).property("ADBE Vectors Group");
        var m = contents.addProperty(mn);
        if (a.properties) setEffectProps(m, a.properties, c);
        return { ok: true, path: propPath(m) };
    };

    C.style_shapes = function (a) {
        var c = getComp(a);
        var names = a.layers || [a.layer], count = 0;
        for (var n = 0; n < names.length; n++) {
            var l = getLayer(c, names[n]);
            var root = l.property("ADBE Root Vectors Group");
            var targets = [];
            for (var i = 1; i <= root.numProperties; i++) {
                var g = root.property(i);
                if (g.matchName === "ADBE Vector Group" && (!has(a, "group") || g.name === a.group)) targets.push(g.property("ADBE Vectors Group"));
            }
            if (!targets.length) targets.push(root);
            for (var t = 0; t < targets.length; t++) {
                var gc = targets[t];
                var fills = collectByMatch(gc, "ADBE Vector Graphic - Fill", [], []);
                var strokes = collectByMatch(gc, "ADBE Vector Graphic - Stroke", [], []);
                var k;
                if (a.removeFill) for (k = fills.length - 1; k >= 0; k--) fills[k].prop.remove();
                else if (has(a, "fill")) {
                    if (!fills.length) gc.addProperty("ADBE Vector Graphic - Fill").property("ADBE Vector Fill Color").setValue(convertColor4(a.fill));
                    for (k = 0; k < fills.length; k++) fills[k].prop.property("ADBE Vector Fill Color").setValue(convertColor4(a.fill));
                }
                if (a.removeStroke) for (k = strokes.length - 1; k >= 0; k--) strokes[k].prop.remove();
                else if (has(a, "stroke") || has(a, "strokeWidth")) {
                    if (!strokes.length) { var ns = gc.addProperty("ADBE Vector Graphic - Stroke"); strokes = [{ prop: ns }]; }
                    for (k = 0; k < strokes.length; k++) {
                        if (has(a, "stroke")) strokes[k].prop.property("ADBE Vector Stroke Color").setValue(convertColor4(a.stroke));
                        if (has(a, "strokeWidth")) strokes[k].prop.property("ADBE Vector Stroke Width").setValue(a.strokeWidth);
                    }
                }
                count++;
            }
        }
        return { ok: true, groupsStyled: count };
    };

    C.add_mask = function (a) {
        var c = getComp(a), l = getLayer(c, a.layer);
        var m = l.property("ADBE Mask Parade").addProperty("ADBE Mask Atom");
        var shp;
        if (has(a, "path")) shp = toShape(a.path);
        else {
            var r = a.rect || [0, 0, c.width, c.height]; // left, top, width, height in layer space
            var x0 = r[0], y0 = r[1], x1 = r[0] + r[2], y1 = r[1] + r[3];
            if (a.shape === "ellipse") {
                var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = r[2] / 2, ry = r[3] / 2, k = 0.5523;
                shp = toShape({ vertices: [[cx, y0], [x1, cy], [cx, y1], [x0, cy]],
                    inTangents: [[-rx * k, 0], [0, -ry * k], [rx * k, 0], [0, ry * k]],
                    outTangents: [[rx * k, 0], [0, ry * k], [-rx * k, 0], [0, -ry * k]], closed: true });
            } else shp = toShape({ vertices: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], closed: true });
        }
        m.property("ADBE Mask Shape").setValue(shp);
        if (has(a, "mode")) m.maskMode = MaskMode[enumKey(a.mode)];
        if (has(a, "inverted")) m.inverted = a.inverted;
        if (has(a, "feather")) m.property("ADBE Mask Feather").setValue([a.feather, a.feather]);
        if (has(a, "expansion")) m.property("ADBE Mask Offset").setValue(a.expansion);
        if (a.name) m.name = a.name;
        return { ok: true, path: propPath(m) };
    };

    C.import_file = function (a) {
        var io = new ImportOptions(new File(a.path));
        if (a.sequence) io.sequence = true;
        var item = app.project.importFile(io);
        if (a.name) item.name = a.name;
        var res = { ok: true, item: item.name, id: item.id };
        if (a.addToComp) {
            var c = findItemByName(a.addToComp, CompItem);
            if (!c) throw new Error("Comp not found: " + a.addToComp);
            var l = c.layers.add(item);
            res.layer = l.name; res.index = l.index;
        }
        return res;
    };

    C.set_property = function (a) {
        var c = getComp(a);
        var names = a.layers || [a.layer];
        for (var i = 0; i < names.length; i++) setStatic(resolveProp(getLayer(c, names[i]), a.path), a.value);
        return ok();
    };

    C.set_keyframes = function (a) {
        var c = getComp(a);
        var names = a.layers || [a.layer], res = [];
        for (var i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]);
            var p = resolveProp(l, a.path);
            res.push({ layer: l.name, property: propPath(p), keys: setKeys(c, p, a.keys, { clear: a.clear, ease: a.ease, spatial: a.spatial }) });
        }
        return { ok: true, set: res };
    };

    C.get_keyframes = function (a) {
        var c = getComp(a), l = getLayer(c, a.layer), p = resolveProp(l, a.path), out = [];
        for (var k = 1; k <= p.numKeys; k++) {
            var o = { index: k, time: p.keyTime(k), frame: Math.round(p.keyTime(k) / c.frameDuration), value: plainValue(p, p.keyValue(k)),
                inType: enumName(KeyframeInterpolationType, p.keyInInterpolationType(k)), outType: enumName(KeyframeInterpolationType, p.keyOutInterpolationType(k)) };
            try {
                var ie = p.keyInTemporalEase(k)[0], oe = p.keyOutTemporalEase(k)[0];
                o.inEase = { speed: ie.speed, influence: ie.influence }; o.outEase = { speed: oe.speed, influence: oe.influence };
            } catch (e) {}
            out.push(o);
        }
        return { property: propPath(p), expression: p.expression, keys: out };
    };

    C.ease_keyframes = function (a) {
        var c = getComp(a), names = a.layers || [a.layer], n = 0;
        for (var i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]);
            var props = a.path ? [resolveProp(l, a.path)] : animatedProps(l, []);
            for (var j = 0; j < props.length; j++) {
                var p = props[j];
                for (var k = 1; k <= p.numKeys; k++) {
                    if (a.indices && !inArr(a.indices, k)) continue;
                    if (has(a, "fromTime") && p.keyTime(k) < a.fromTime - 1e-6) continue;
                    if (has(a, "toTime") && p.keyTime(k) > a.toTime + 1e-6) continue;
                    applyEase(p, k, a.ease); n++;
                }
            }
        }
        return { ok: true, keysEased: n };
    };

    C.remove_keyframes = function (a) {
        var c = getComp(a), l = getLayer(c, a.layer), p = resolveProp(l, a.path), n = 0;
        for (var k = p.numKeys; k >= 1; k--) {
            if (a.indices && !inArr(a.indices, k)) continue;
            p.removeKey(k); n++;
        }
        if (p.numKeys === 0 && has(a, "value")) p.setValue(convertValue(p, a.value));
        return { ok: true, removed: n };
    };

    C.shift_keyframes = function (a) {
        var c = getComp(a), names = a.layers || [a.layer];
        var d = has(a, "frames") ? fr(c, a.frames) : (a.seconds || 0);
        for (var i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]);
            var props = a.path ? [resolveProp(l, a.path)] : animatedProps(l, []);
            for (var j = 0; j < props.length; j++) retime(props[j], function (t) { return t + d; });
        }
        return ok();
    };
    C.scale_keyframe_timing = function (a) {
        // Alt+drag the last keyframe: compress or stretch timing around the first key, keeping easing
        var c = getComp(a), names = a.layers || [a.layer];
        for (var i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]);
            var props = a.path ? [resolveProp(l, a.path)] : animatedProps(l, []);
            var t0 = 1e9, t1 = -1e9, j;
            for (j = 0; j < props.length; j++) { t0 = Math.min(t0, props[j].keyTime(1)); t1 = Math.max(t1, props[j].keyTime(props[j].numKeys)); }
            var nt1 = has(a, "newEndTime") ? a.newEndTime : t0 + (t1 - t0) * a.factor;
            var f = (t1 - t0) > 0 ? (nt1 - t0) / (t1 - t0) : 1;
            for (j = 0; j < props.length; j++) retime(props[j], function (t) { return Math.round((t0 + (t - t0) * f) / c.frameDuration) * c.frameDuration; });
        }
        return ok();
    };
    function retime(p, fn) {
        var keys = copyKeys(p), k;
        for (k = p.numKeys; k >= 1; k--) p.removeKey(k);
        for (k = 0; k < keys.length; k++) restoreKey(p, keys[k], fn(keys[k].t), false);
    }
    function restoreKey(p, o, t, swap) {
        p.setValueAtTime(t, o.v);
        var idx = p.nearestKeyIndex(t);
        try {
            if (o.iE) p.setTemporalEaseAtKey(idx, swap ? o.oE : o.iE, swap ? o.iE : o.oE);
            p.setInterpolationTypeAtKey(idx, swap ? o.oT : o.iT, swap ? o.iT : o.oT);
            if (o.iS) { p.setSpatialAutoBezierAtKey(idx, false); p.setSpatialTangentsAtKey(idx, swap ? o.oS : o.iS, swap ? o.iS : o.oS); }
        } catch (e) {}
    }

    C.time_reverse_keyframes = function (a) {
        var c = getComp(a), names = a.layers || [a.layer];
        for (var i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]);
            var props = a.path ? [resolveProp(l, a.path)] : animatedProps(l, []);
            for (var j = 0; j < props.length; j++) {
                var p = props[j], keys = copyKeys(p);
                if (keys.length < 2) continue;
                var s = keys[0].t + keys[keys.length - 1].t, k;
                for (k = p.numKeys; k >= 1; k--) p.removeKey(k);
                for (k = 0; k < keys.length; k++) restoreKey(p, keys[k], s - keys[k].t, true);
            }
        }
        return ok();
    };

    C.set_expression = function (a) {
        var c = getComp(a), names = a.layers || [a.layer], errs = [];
        for (var i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]), p = resolveProp(l, a.path);
            p.expression = a.expression || "";
            if (a.expression && p.expressionError) errs.push(l.name + ": " + p.expressionError);
        }
        return { ok: errs.length === 0, expressionErrors: errs };
    };

    C.list_effects = function (a) {
        var q = String(a.query || "").toLowerCase(), out = [];
        for (var i = 0; i < app.effects.length; i++) {
            var e = app.effects[i];
            if (!q || e.displayName.toLowerCase().indexOf(q) >= 0 || e.matchName.toLowerCase().indexOf(q) >= 0 || e.category.toLowerCase().indexOf(q) >= 0)
                out.push({ name: e.displayName, matchName: e.matchName, category: e.category });
            if (out.length >= (a.limit || 60)) break;
        }
        return { effects: out };
    };

    C.apply_effect = function (a) {
        var c = getComp(a), names = a.layers || [a.layer], res = [];
        var mn = resolveEffect(a.effect);
        for (var i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]);
            var fx = l.property("ADBE Effect Parade").addProperty(mn);
            if (a.name) fx.name = a.name;
            setEffectProps(fx, a.properties, c);
            var props = [];
            for (var j = 1; j <= fx.numProperties; j++) { var p = fx.property(j); if (p.propertyValueType !== PropertyValueType.NO_VALUE) props.push(p.name); }
            res.push({ layer: l.name, effect: fx.name, path: "Effects/" + fx.name, properties: props });
        }
        return { ok: true, applied: res };
    };

    C.layer_properties = function (a) {
        var c = getComp(a), l = getLayer(c, a.layer);
        var g = a.path ? resolveProp(l, a.path) : l;
        return { layer: l.name, path: a.path || "", properties: dumpProps(g, has(a, "depth") ? a.depth : 2, has(a, "time") ? a.time : c.time) };
    };

    C.precompose = function (a) {
        var c = getComp(a), idx = [];
        for (var i = 0; i < a.layers.length; i++) idx.push(getLayer(c, a.layers[i]).index);
        idx.sort(function (x, y) { return x - y; });
        var nc = c.layers.precompose(idx, a.name, a.moveAllAttributes !== false);
        var l = null;
        for (var j = 1; j <= c.numLayers; j++) if (c.layer(j).source === nc) l = c.layer(j);
        if (has(a, "duration")) nc.duration = a.duration;
        return { ok: true, comp: nc.name, layer: l ? l.name : null, index: l ? l.index : null };
    };

    C.duplicate_layer = function (a) {
        var c = getComp(a), l = getLayer(c, a.layer), out = [];
        for (var i = 0; i < (a.count || 1); i++) {
            var d = l.duplicate();
            if (a.names && a.names[i]) d.name = a.names[i];
            out.push({ name: d.name, index: d.index });
        }
        return { ok: true, duplicates: out };
    };

    C.delete_layers = function (a) {
        var c = getComp(a), ls = [];
        for (var i = 0; i < a.layers.length; i++) ls.push(getLayer(c, a.layers[i]));
        for (var j = 0; j < ls.length; j++) { ls[j].locked = false; ls[j].remove(); }
        return { ok: true, removed: ls.length };
    };

    C.reorder_layer = function (a) {
        var c = getComp(a), l = getLayer(c, a.layer);
        if (has(a, "index")) l.moveTo(a.index);
        else if (has(a, "before")) l.moveBefore(getLayer(c, a.before));
        else if (has(a, "after")) l.moveAfter(getLayer(c, a.after));
        else if (a.toTop) l.moveToBeginning();
        else if (a.toBottom) l.moveToEnd();
        return { ok: true, index: l.index };
    };

    C.split_layer = function (a) {
        var c = getComp(a), l = getLayer(c, a.layer);
        var t = timeOf(c, a.at, c.time);
        if (t <= l.inPoint || t >= l.outPoint) throw new Error("Split time must be inside the layer (" + l.inPoint + "-" + l.outPoint + ")");
        var d = l.duplicate();
        d.inPoint = t; l.outPoint = t;
        if (a.newName) d.name = a.newName;
        if (a.clearKeysOnNew) { var props = animatedProps(d, []); for (var i = 0; i < props.length; i++) { var v = props[i].valueAtTime(t, true); for (var k = props[i].numKeys; k >= 1; k--) props[i].removeKey(k); try { props[i].setValue(v); } catch (e) {} } }
        return { ok: true, first: { name: l.name, index: l.index }, second: { name: d.name, index: d.index } };
    };

    C.sequence_layers = function (a) {
        // Keyframe Assistant > Sequence Layers. Layers in play order. step = offset between starts.
        var c = getComp(a), step = has(a, "stepFrames") ? fr(c, a.stepFrames) : null;
        var t = has(a, "startTime") ? a.startTime : getLayer(c, a.layers[0]).inPoint;
        for (var i = 0; i < a.layers.length; i++) {
            var l = getLayer(c, a.layers[i]);
            var shift = t - l.inPoint;
            l.startTime = l.startTime + shift;
            if (a.extendToCompEnd) l.outPoint = c.duration;
            var len = l.outPoint - l.inPoint;
            t = step !== null ? t + step : t + len - (has(a, "overlapFrames") ? fr(c, a.overlapFrames) : 0);
        }
        return ok();
    };

    C.center_anchor = function (a) {
        var c = getComp(a), names = a.layers || [a.layer], out = [];
        for (var i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]);
            out.push({ layer: l.name, anchor: setAnchor(l, a.where || "center", has(a, "time") ? a.time : c.time, a.keepPosition) });
        }
        return { ok: true, anchors: out };
    };

    C.set_track_matte = function (a) {
        var c = getComp(a), l = getLayer(c, a.layer);
        var tt = TrackMatteType[enumKey(a.type || "alpha")];
        if (tt === undefined) throw new Error("Matte type: alpha | alpha_inverted | luma | luma_inverted | no_track_matte");
        if (a.matte && typeof l.setTrackMatte === "function") {
            l.setTrackMatte(getLayer(c, a.matte), tt);
        } else {
            if (a.matte) { var m = getLayer(c, a.matte); m.moveBefore(l); }
            l.trackMatteType = tt;
        }
        return ok();
    };

    C.create_shapes_from_text = function (a) {
        var c = getComp(a), names = a.layers || [a.layer], out = [];
        c.openInViewer();
        for (var i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]);
            for (var j = 1; j <= c.numLayers; j++) c.layer(j).selected = false;
            l.selected = true;
            var id = app.findMenuCommandId("Create Shapes from Text");
            app.executeCommand(id > 0 ? id : 3781);
            var s = c.selectedLayers[0];
            if (!s || s === l) throw new Error("Create Shapes from Text did not run (keep the comp viewer open and focused).");
            if (a.name) s.name = a.name;
            if (a.deleteText) l.remove(); else l.enabled = false;
            out.push({ layer: s.name, index: s.index });
        }
        return { ok: true, shapes: out };
    };

    C.separate_shape_groups = function (a) {
        // One layer per top-level shape group (one per letter after Create Shapes from Text), anchors centred.
        var c = getComp(a), l = getLayer(c, a.layer);
        var root = l.property("ADBE Root Vectors Group"), n = root.numProperties, out = [], names = [];
        var i, j;
        for (i = 1; i <= n; i++) names.push(root.property(i).name);
        var made = [];
        for (i = 1; i <= n; i++) {
            if (root.property(i).matchName !== "ADBE Vector Group") continue;
            var d = l.duplicate();
            var dr = d.property("ADBE Root Vectors Group");
            for (j = n; j >= 1; j--) if (j !== i) dr.property(j).remove();
            d.name = (a.prefix || "") + names[i - 1];
            if (a.centerAnchors !== false) setAnchor(d, "center", c.time, true);
            made.push(d);
        }
        // order: first letter on top
        for (i = made.length - 1; i >= 0; i--) made[i].moveBefore(l);
        for (i = 0; i < made.length; i++) out.push({ name: made[i].name, index: made[i].index });
        if (a.deleteOriginal !== false) l.remove();
        return { ok: true, layers: out };
    };

    C.parent_layers = function (a) {
        var c = getComp(a);
        if (has(a, "atTime")) c.time = a.atTime;
        var p = a.parent ? getLayer(c, a.parent) : null;
        for (var i = 0; i < a.layers.length; i++) {
            var l = getLayer(c, a.layers[i]);
            if (a.withJump) l.setParentWithJump(p); else l.parent = p;
        }
        return ok();
    };

    C.trace_path = function (a) {
        // Window > Create Nulls from Paths > Trace Path
        var c = getComp(a), pl = getLayer(c, a.pathLayer);
        var found;
        if (pl instanceof ShapeLayer) {
            found = collectByMatch(pl.property("ADBE Root Vectors Group"), "ADBE Vector Shape - Group", [], []);
            if (!found.length) throw new Error("No path in shape layer " + pl.name);
            var chain = found[a.pathIndex || 0].chain, ref = "";
            for (var i = 0; i < chain.length; i++) {
                var m = chain[i].matchName;
                if (m === "ADBE Vector Group" || m === "ADBE Vector Shape - Group") ref += '.content("' + chain[i].name + '")';
            }
            ref += ".path";
        } else {
            var masks = pl.property("ADBE Mask Parade");
            if (!masks || !masks.numProperties) throw new Error("Path layer needs a shape path or a mask.");
            ref = '.mask("' + masks.property((a.pathIndex || 0) + 1).name + '").maskPath';
        }
        var nl = c.layers.addNull(c.duration);
        nl.name = a.name || "Trace Path Null";
        var sl = nl.property("ADBE Effect Parade").addProperty("ADBE Slider Control");
        sl.name = "Progress";
        var t0 = timeOf(c, a.start, 0), t1 = t0 + (has(a, "durationFrames") ? fr(c, a.durationFrames) : (a.duration || 1));
        var slider = sl.property(1);
        setKeys(c, slider, [{ time: t0, value: has(a, "from") ? a.from : 0 }, { time: t1, value: has(a, "to") ? a.to : 100 }], { ease: a.ease || "easyEase" });
        var pre = 'var pl = thisComp.layer("' + pl.name + '");\nvar pth = pl' + ref + ';\nvar pr = clamp(effect("Progress")("Slider") / 100, 0, 1);\n';
        nl.property("ADBE Transform Group").property("ADBE Position").expression = pre + "pl.toComp(pth.pointOnPath(pr));";
        if (a.orient) nl.property("ADBE Transform Group").property("ADBE Rotate Z").expression = pre + "var tg = pth.tangentOnPath(pr);\nradiansToDegrees(Math.atan2(tg[1], tg[0]))" + (a.orientOffset ? " + " + a.orientOffset : "") + ";";
        if (a.loop) slider.expression = "loopOut();";
        if (a.child) {
            c.time = has(a, "parentAtTime") ? a.parentAtTime : t1;
            getLayer(c, a.child).parent = nl;
        }
        return { ok: true, null: nl.name, progress: propPath(slider) };
    };

    C.time_remap = function (a) {
        var c = getComp(a), l = getLayer(c, a.layer);
        if (!l.canSetTimeRemapEnabled) throw new Error("Layer cannot be time remapped");
        l.timeRemapEnabled = true;
        var tr = l.property("ADBE Time Remapping");
        if (a.keys) setKeys(c, tr, a.keys, { clear: true, ease: a.ease || "linear" });
        if (has(a, "expression")) tr.expression = a.expression;
        else if (a.loop !== false && !a.keys) tr.expression = "loopOut();";
        if (a.extendToCompEnd) l.outPoint = c.duration;
        return { ok: true, expressionError: tr.expressionError || "" };
    };

    C.add_marker = function (a) {
        var c = getComp(a);
        var mv = new MarkerValue(a.comment || "");
        if (has(a, "durationFrames")) mv.duration = fr(c, a.durationFrames);
        var t = timeOf(c, a.at, c.time);
        if (has(a, "layer")) getLayer(c, a.layer).property("ADBE Marker").setValueAtTime(t, mv);
        else c.markerProperty.setValueAtTime(t, mv);
        return ok();
    };

    /* ------------------------------------------------------------ recipes */
    function propOrPath(l, a, def) { return resolveProp(l, a.property || def); }
    function lerpV(a, b, f) {
        if (!isArr(a)) return a + (b - a) * f;
        var o = []; for (var i = 0; i < a.length; i++) o.push(a[i] + (b[i] - a[i]) * f); return o;
    }

    C.recipe_overshoot = function (a) {
        // Chapter 1 step 5: arrive at full speed, dip past, settle.
        var c = getComp(a), names = a.layers || [a.layer], i;
        for (i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]), p = propOrPath(l, a, "position");
            var t0 = timeOf(c, a.start, c.time) + (has(a, "staggerFrames") ? fr(c, a.staggerFrames * i) : 0);
            var to = has(a, "to") ? a.to : p.valueAtTime(t0, true);
            var from = a.from;
            if (!has(a, "from") && has(a, "offset")) from = addVec(to, a.offset);
            if (from === undefined) throw new Error("Give 'from' or 'offset'");
            var amt = has(a, "overshoot") ? a.overshoot : 0.12;
            var f = a.frames || [6, 5, 5];
            var t1 = t0 + fr(c, f[0]), t2 = t1 + fr(c, f[1]), t3 = t2 + fr(c, f[2]);
            var keys = [
                { time: t0, value: from, ease: { "in": { speed: 0, influence: 33 }, out: { speed: 0, influence: has(a, "startInfluence") ? a.startInfluence : 70 } } },
                { time: t1, value: lerpV(from, to, 1 + amt), ease: { "in": { speed: 0, influence: 10 }, out: { speed: 0, influence: 40 } } },
                { time: t2, value: lerpV(from, to, 1 - amt * 0.35), ease: "easyEase" },
                { time: t3, value: to, ease: { "in": { speed: 0, influence: 60 }, out: { speed: 0, influence: 33 } } }
            ];
            if (a.simple) { keys.splice(2, 1); }
            setKeys(c, p, keys, { clear: a.clear !== false });
        }
        return ok();
    };

    C.recipe_bounce = function (a) {
        // Chapter 2 step 9-10: drop in, bounces with each apex lower, optional squash & stretch.
        var c = getComp(a), l = getLayer(c, a.layer);
        if (a.anchorBottom !== false) setAnchor(l, "bottom", c.time, true);
        var p = l.property("ADBE Transform Group").property("ADBE Position");
        var t = timeOf(c, a.start, c.time);
        var floor = p.valueAtTime(t, true);
        var drop = a.dropHeight || 900, n = has(a, "bounces") ? a.bounces : 4, decay = a.decay || 0.45;
        var half = (a.gapFrames || 10) / 2;
        var keys = [{ time: t, value: [floor[0], floor[1] - drop].concat(floor.length > 2 ? [floor[2]] : []), ease: { "in": "linear", out: { speed: 0, influence: 50 } } }];
        var floors = [];
        t += fr(c, a.dropFrames || 15);
        keys.push({ time: t, value: floor, ease: "linear" }); floors.push(t);
        var h = drop;
        for (var i = 1; i <= n; i++) {
            h *= decay;
            var hf = Math.max(2, Math.round(half * Math.pow(decay, (i - 1) * 0.5)));
            t += fr(c, hf);
            keys.push({ time: t, value: [floor[0], floor[1] - h].concat(floor.length > 2 ? [floor[2]] : []), ease: { "in": { speed: 0, influence: 50 }, out: { speed: 0, influence: 50 } } });
            t += fr(c, hf);
            keys.push({ time: t, value: floor, ease: i === n ? { "in": "linear", out: { speed: 0, influence: 33 } } : "linear" });
            floors.push(t);
        }
        setKeys(c, p, keys, { clear: true });
        if (a.squash !== false) {
            var s = l.property("ADBE Transform Group").property("ADBE Scale");
            var base = s.valueAtTime(floors[0], true), amt = a.squashAmount || 20, sk = [];
            var z = base.length > 2 ? [base[2]] : [];
            for (var j = 0; j < floors.length; j++) {
                var k = amt * Math.pow(decay, j * 0.6);
                if (k < 3) break;
                var ft = floors[j];
                sk.push({ time: ft - c.frameDuration * 2, value: base, ease: "easyEase" });
                sk.push({ time: ft - c.frameDuration, value: [base[0] - k * 0.5, base[1] + k].concat(z), ease: "linear" });
                sk.push({ time: ft, value: [base[0] + k, base[1] - k * 0.7].concat(z), ease: "easyEase" });
                sk.push({ time: ft + c.frameDuration * 3, value: base, ease: "easyEase" });
            }
            setKeys(c, s, sk, { clear: true });
        }
        return { ok: true, impacts: floors };
    };

    C.recipe_squash_stretch = function (a) {
        // Chapter 2 step 7: anchor at bottom, taller-thinner, squashed, back to 100.
        var c = getComp(a), l = getLayer(c, a.layer);
        if (a.anchorBottom !== false) setAnchor(l, a.anchor || "bottom", c.time, true);
        var s = l.property("ADBE Transform Group").property("ADBE Scale");
        var t = timeOf(c, a.at, c.time), amt = a.amount || 20, f = a.frames || [3, 3, 4, 4];
        var b = s.valueAtTime(t, true), z = b.length > 2 ? [b[2]] : [];
        var keys = [
            { time: t, value: b },
            { time: t + fr(c, f[0]), value: [b[0] - amt * 0.6, b[1] + amt].concat(z) },
            { time: t + fr(c, f[0] + f[1]), value: [b[0] + amt, b[1] - amt * 0.7].concat(z) },
            { time: t + fr(c, f[0] + f[1] + f[2]), value: [b[0] - amt * 0.2, b[1] + amt * 0.25].concat(z) },
            { time: t + fr(c, f[0] + f[1] + f[2] + f[3]), value: b }
        ];
        setKeys(c, s, keys, { clear: !!a.clear, ease: "easyEase" });
        return ok();
    };

    C.recipe_smear = function (a) {
        // Chapter 1 step 3: path smear. Start squashed off to one side, whip (leading vertices far ahead), land.
        var c = getComp(a), names = a.layers || [a.layer], made = 0;
        for (var n = 0; n < names.length; n++) {
            var l = getLayer(c, names[n]);
            var t0 = timeOf(c, a.start, c.time) + (has(a, "staggerFrames") ? fr(c, a.staggerFrames * n) : 0);
            var f = a.frames || [3, 6];
            var t1 = t0 + fr(c, f[0]), t2 = t1 + fr(c, f[1]);
            var d = a.direction || [0, -1];
            var len = Math.sqrt(d[0] * d[0] + d[1] * d[1]); d = [d[0] / len, d[1] / len];
            var perp = [-d[1], d[0]];
            var dist = has(a, "distance") ? a.distance : 600, stretch = has(a, "stretch") ? a.stretch : 350;
            var thin = has(a, "thin") ? a.thin : 0.6, squash = has(a, "squash") ? a.squash : 0.25;
            var paths = collectByMatch(l.property("ADBE Root Vectors Group"), "ADBE Vector Shape", [], []);
            for (var q = 0; q < paths.length; q++) {
                var p = paths[q].prop, F = p.valueAtTime(t2, false);
                var V = F.vertices, IT = F.inTangents, OT = F.outTangents, m = V.length, i;
                var cen = [0, 0]; for (i = 0; i < m; i++) cen = vadd(cen, V[i]); cen = vmul(cen, 1 / m);
                var mid = vdot(cen, d);
                var Sv = [], Si = [], So = [], Bv = [], Bi = [], Bo = [];
                for (i = 0; i < m; i++) {
                    var rel = vsub(V[i], cen);
                    var along = vdot(rel, d), across = vdot(rel, perp);
                    // squashed start: flattened along travel, pushed back by dist
                    var sp = vadd(vadd(cen, vmul(d, along * squash - dist)), vmul(perp, across));
                    Sv.push(sp);
                    Si.push(vadd(vmul(d, vdot(IT[i], d) * squash), vmul(perp, vdot(IT[i], perp))));
                    So.push(vadd(vmul(d, vdot(OT[i], d) * squash), vmul(perp, vdot(OT[i], perp))));
                    var leading = vdot(V[i], d) >= mid;
                    var thinAcross = across * thin;
                    if (leading) Bv.push(vadd(vadd(cen, vmul(d, along + stretch)), vmul(perp, thinAcross)));
                    else Bv.push(vadd(vadd(cen, vmul(d, along * squash - dist * 0.35)), vmul(perp, thinAcross)));
                    Bi.push(vadd(vmul(d, vdot(IT[i], d)), vmul(perp, vdot(IT[i], perp) * thin)));
                    Bo.push(vadd(vmul(d, vdot(OT[i], d)), vmul(perp, vdot(OT[i], perp) * thin)));
                }
                setKeys(c, p, [
                    { time: t0, value: { vertices: Sv, inTangents: Si, outTangents: So, closed: F.closed }, ease: { "in": { speed: 0, influence: 33 }, out: { speed: 0, influence: 15 } } },
                    { time: t1, value: { vertices: Bv, inTangents: Bi, outTangents: Bo, closed: F.closed }, ease: { "in": { speed: 0, influence: 15 }, out: { speed: 0, influence: 20 } } },
                    { time: t2, value: shapeToObj(F), ease: { "in": { speed: 0, influence: 75 }, out: { speed: 0, influence: 33 } } }
                ], { clear: true });
                made++;
            }
        }
        return { ok: true, pathsSmeared: made };
    };

    C.recipe_pop_spin = function (a) {
        // Chapter 4 step 3: scale from 0 and one full turn, fast to slow, staggered.
        var c = getComp(a), names = a.layers || [a.layer];
        for (var i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]);
            var t0 = timeOf(c, a.start, c.time) + (has(a, "staggerFrames") ? fr(c, a.staggerFrames * i) : 0);
            var t1 = t0 + fr(c, a.durationFrames || 30);
            var s = l.property("ADBE Transform Group").property("ADBE Scale");
            var r = l.property("ADBE Transform Group").property("ADBE Rotate Z");
            var sb = s.valueAtTime(t1, true), rb = r.valueAtTime(t1, true);
            var z = sb.length > 2 ? [sb[2]] : [];
            var fs = has(a, "fromScale") ? a.fromScale : 0;
            var e0 = { "in": { speed: 0, influence: 33 }, out: { speed: 0, influence: 10 } }, e1 = { "in": { speed: 0, influence: 85 }, out: { speed: 0, influence: 33 } };
            setKeys(c, s, [{ time: t0, value: [fs, fs].concat(z), ease: e0 }, { time: t1, value: sb, ease: e1 }], { clear: true });
            if ((has(a, "turns") ? a.turns : 1) !== 0) setKeys(c, r, [{ time: t0, value: rb - 360 * (has(a, "turns") ? a.turns : 1), ease: e0 }, { time: t1, value: rb, ease: e1 }], { clear: true });
        }
        return ok();
    };

    C.recipe_flip_3d = function (a) {
        // Chapter 5 step 3: 3D letters rock in on Orientation with a ~5 degree settle.
        var c = getComp(a), names = a.layers || [a.layer];
        var ax = { x: 0, y: 1, z: 2 }[a.axis || "x"];
        for (var i = 0; i < names.length; i++) {
            var l = getLayer(c, names[i]);
            l.threeDLayer = true;
            if (a.anchorBottom !== false) setAnchor(l, "bottom", c.time, true);
            var o = l.property("ADBE Transform Group").property("ADBE Orientation");
            var t0 = timeOf(c, a.start, c.time) + (has(a, "staggerFrames") ? fr(c, a.staggerFrames * i) : 0);
            var base = [0, 0, 0];
            var vals = [has(a, "fromAngle") ? a.fromAngle : 90, -(a.overshoot || 20), a.settle || 5, 0];
            var fs = a.frames || [8, 6, 6], t = t0, keys = [];
            for (var k = 0; k < vals.length; k++) {
                var v = [base[0], base[1], base[2]]; v[ax] = (vals[k] + 360) % 360;
                keys.push({ time: t, value: v, ease: "easyEase" });
                if (k < fs.length) t += fr(c, fs[k]);
            }
            setKeys(c, o, keys, { clear: true });
        }
        return ok();
    };

    C.recipe_jump_tilt = function (a) {
        // Chapter 1 step 7: null rig jumps up a little and tilts, long hang, slams back.
        var c = getComp(a), l = getLayer(c, a.layer);
        var t0 = timeOf(c, a.start, c.time), f = a.frames || [10, 10];
        var p = l.property("ADBE Transform Group").property("ADBE Position");
        var r = l.property("ADBE Transform Group").property("ADBE Rotate Z");
        var pb = p.valueAtTime(t0, true), rb = r.valueAtTime(t0, true);
        var up = has(a, "height") ? a.height : 40, tilt = has(a, "tilt") ? a.tilt : 3.5;
        var t1 = t0 + fr(c, f[0]), t2 = t1 + fr(c, f[1]);
        var hang = { "in": { speed: 0, influence: 80 }, out: { speed: 0, influence: 80 } };
        setKeys(c, p, [{ time: t0, value: pb, ease: { "in": { speed: 0, influence: 33 }, out: { speed: 0, influence: 15 } } },
            { time: t1, value: [pb[0], pb[1] - up].concat(pb.length > 2 ? [pb[2]] : []), ease: hang },
            { time: t2, value: pb, ease: { "in": { speed: 0, influence: 5 }, out: { speed: 0, influence: 33 } } }], { clear: true });
        setKeys(c, r, [{ time: t0, value: rb, ease: { "in": { speed: 0, influence: 33 }, out: { speed: 0, influence: 15 } } },
            { time: t1 - fr(c, a.tiltLeadFrames || 3), value: rb + tilt, ease: hang },
            { time: t2, value: rb, ease: { "in": { speed: 0, influence: 5 }, out: { speed: 0, influence: 33 } } }], { clear: true });
        return ok();
    };

    C.recipe_wiggle_controller = function (a) {
        // Chapter 4 step 8: one controller with frequency and intensity sliders drives wiggle on many layers.
        var c = getComp(a);
        var ctrlName = a.name || "wiggle";
        var ctrl = c.layer(ctrlName);
        if (!ctrl) { ctrl = c.layers.addNull(c.duration); ctrl.name = ctrlName; }
        var fx = ctrl.property("ADBE Effect Parade");
        var fq = fx.property("frequency") || fx.addProperty("ADBE Slider Control"); fq.name = "frequency";
        var am = fx.property("intensity") || fx.addProperty("ADBE Slider Control"); am.name = "intensity";
        var t0 = timeOf(c, a.start, 0), t1 = timeOf(c, a.end, t0 + 2);
        setKeys(c, fq.property(1), [{ time: t0, value: has(a, "startFrequency") ? a.startFrequency : 12 }, { time: t1, value: has(a, "endFrequency") ? a.endFrequency : 5 }], { clear: true, ease: "easyEase" });
        setKeys(c, am.property(1), [{ time: t0, value: has(a, "startIntensity") ? a.startIntensity : 30 }, { time: t1, value: has(a, "endIntensity") ? a.endIntensity : 2 }], { clear: true, ease: "easyEase" });
        var expr = 'var ctrl = thisComp.layer("' + ctrlName + '");\nvar frequency = ctrl.effect("frequency")("Slider");\nvar amplitude = ctrl.effect("intensity")("Slider");\nwiggle(frequency, amplitude)';
        var errs = [];
        for (var i = 0; i < a.layers.length; i++) {
            var l = getLayer(c, a.layers[i]), p = resolveProp(l, a.property || "position");
            p.expression = expr;
            if (p.expressionError) errs.push(l.name + ": " + p.expressionError);
        }
        return { ok: errs.length === 0, controller: ctrl.name, expressionErrors: errs };
    };

    C.recipe_roughen_reveal = function (a) {
        // Chapter 3 step 5-6: Roughen Edges on a layer, Evolution animated forever with time*N.
        var c = getComp(a), l = getLayer(c, a.layer);
        var fx = l.property("ADBE Effect Parade").addProperty("ADBE Roughen Edges");
        var set = function (name, v) { var p = fx.property(name); if (p) p.setValue(v); };
        set("Edge Type", 1); // Roughen
        set("Border", has(a, "border") ? a.border : 50);
        set("Edge Sharpness", has(a, "edgeSharpness") ? a.edgeSharpness : 3);
        set("Fractal Influence", 1);
        set("Scale", has(a, "scale") ? a.scale : 20);
        set("Complexity", has(a, "complexity") ? a.complexity : 6);
        var ev = fx.property("Evolution");
        if (ev) ev.expression = "time*" + (a.evolutionSpeed || 500) + ";";
        return { ok: true, effect: "Effects/" + fx.name };
    };

    C.recipe_venetian_blinds = function (a) {
        // Chapter 4 step 4: adjustment layer with Venetian Blinds, completion 100 -> 50 over 1 s.
        var c = getComp(a);
        var l = c.layers.addSolid([1, 1, 1], a.name || "venetian blinds", c.width, c.height, 1, c.duration);
        l.adjustmentLayer = true;
        if (has(a, "above")) l.moveBefore(getLayer(c, a.above)); else l.moveToBeginning();
        var fx = l.property("ADBE Effect Parade").addProperty("ADBE Venetian Blinds");
        var t0 = timeOf(c, a.start, c.time);
        fx.property("Direction").setValue(has(a, "direction") ? a.direction : 45);
        if (has(a, "width")) fx.property("Width").setValue(a.width);
        setKeys(c, fx.property("Transition Completion"), [{ time: t0, value: has(a, "from") ? a.from : 100 }, { time: t0 + (a.duration || 1), value: has(a, "to") ? a.to : 50 }], { ease: "easyEase" });
        l.inPoint = t0;
        return { ok: true, layer: l.name };
    };

    C.recipe_warp_pop = function (a) {
        // Chapter 5 step 1: logo scale 0 -> overshoot -> 100 with Warp bend -15, +30, -10, 0.
        var c = getComp(a), l = getLayer(c, a.layer);
        var t0 = timeOf(c, a.start, c.time);
        var s = l.property("ADBE Transform Group").property("ADBE Scale"), b = s.valueAtTime(t0 + 2, true), z = b.length > 2 ? [b[2]] : [];
        var os = a.overshootScale || 112;
        setKeys(c, s, [{ time: t0, value: [0, 0].concat(z) }, { time: t0 + fr(c, 15), value: [b[0] * os / 100, b[1] * os / 100].concat(z) }, { time: t0 + fr(c, 24), value: [b[0] * 0.97, b[1] * 0.97].concat(z) }, { time: t0 + fr(c, 32), value: b }], { clear: true, ease: "easyEase" });
        var fx = l.property("ADBE Effect Parade").addProperty(resolveEffect("Warp"));
        try { fx.property("Warp Style").setValue(a.style || 13); } catch (e) {}
        setKeys(c, fx.property("Bend"), [{ time: t0, value: -15 }, { time: t0 + fr(c, 15), value: 30 }, { time: t0 + fr(c, 24), value: -10 }, { time: t0 + fr(c, 32), value: 0 }], { ease: "easyEase" });
        return { ok: true, effect: "Effects/" + fx.name, note: "Warp Style menu index: 1 Arc, 5 Bulge, 13 Inflate, 14 Squeeze, 15 Twist" };
    };

    C.recipe_noise_texture = function (a) {
        // Chapter 5 step 4: Noise + Turbulent Displace adjustment layer on top.
        var c = getComp(a);
        var l = c.layers.addSolid([1, 1, 1], a.name || "noise", c.width, c.height, 1, c.duration);
        l.adjustmentLayer = true; l.moveToBeginning();
        var fx = l.property("ADBE Effect Parade");
        var n = fx.addProperty("ADBE Noise");
        try { n.property(1).setValue(has(a, "noise") ? a.noise : 10); } catch (e) {}
        var td = fx.addProperty("ADBE Turbulent Displace");
        try { td.property("Amount").setValue(has(a, "amount") ? a.amount : 35); td.property("Size").setValue(has(a, "size") ? a.size : 2); td.property("Complexity").setValue(10); } catch (e2) {}
        if (a.disabledWhileWorking) l.enabled = false;
        return { ok: true, layer: l.name };
    };

    /* ------------------------------------------------------ output / misc */
    C.snapshot_frame = function (a) {
        var c = getComp(a);
        var t = timeOf(c, a.at, c.time);
        var f = new File(a.outputPath);
        if (f.exists) f.remove();
        if (typeof c.saveFrameToPng !== "function") throw new Error("This AE version has no comp.saveFrameToPng; use render instead.");
        // saveFrameToPng renders in the background; the MCP server waits for the file.
        c.saveFrameToPng(t, f);
        return { ok: true, file: f.fsName, time: t, frame: Math.round(t / c.frameDuration) };
    };

    C.render = function (a) {
        var c = getComp(a);
        var rq = app.project.renderQueue.items.add(c);
        if (a.renderSettingsTemplate) rq.applyTemplate(a.renderSettingsTemplate);
        var om = rq.outputModule(1);
        if (a.outputModuleTemplate) om.applyTemplate(a.outputModuleTemplate);
        om.file = new File(a.outputPath);
        if (has(a, "workAreaOnly")) rq.timeSpanStart = a.workAreaOnly ? c.workAreaStart : 0;
        if (a.workAreaOnly) rq.timeSpanDuration = c.workAreaDuration;
        if (a.queueOnly) return { ok: true, queued: true, templates: om.templates };
        app.project.renderQueue.render();
        return { ok: true, file: om.file.fsName, status: enumName(RQItemStatus, rq.status) };
    };

    C.undo = function (a) {
        for (var i = 0; i < (a.steps || 1); i++) app.executeCommand(16);
        return ok();
    };

    C.run_jsx = function (a) {
        var result = eval(a.code);
        if (result instanceof Shape) result = shapeToObj(result);
        try { return { ok: true, result: fromJSON(toJSON(result)) }; } catch (e) { return { ok: true, result: String(result) }; }
    };

    /* ------------------------------------------------------------- runner */
    function runCommand(cmd) {
        var fn = C[cmd.command];
        if (!fn) throw new Error("Unknown command: " + cmd.command);
        var args = cmd.args || {};
        var undo = cmd.command !== "ping" && cmd.command !== "project_info" && cmd.command !== "comp_info" && cmd.command !== "undo" && cmd.command !== "render";
        if (undo) app.beginUndoGroup("MCP: " + cmd.command);
        try { return fn(args); }
        finally { if (undo) app.endUndoGroup(); }
    }

    function poll() {
        if (AEMCP.busy) return;
        AEMCP.busy = true;
        try {
            var dir = new Folder(BRIDGE_DIR);
            if (!dir.exists) dir.create();
            var files = dir.getFiles("cmd_*.json");
            files.sort(function (x, y) { return x.name < y.name ? -1 : 1; });
            for (var i = 0; i < files.length; i++) {
                var f = files[i], id = f.name.replace(/^cmd_/, "").replace(/\.json$/, ""), out;
                var text = readText(f);
                f.remove();
                var started = new Date().getTime();
                try {
                    var cmd = fromJSON(text);
                    out = { id: id, ok: true, result: runCommand(cmd) };
                } catch (err) {
                    out = { id: id, ok: false, error: String(err.message || err) + (err.line ? " (line " + err.line + ")" : "") };
                }
                out.ms = new Date().getTime() - started;
                writeText(BRIDGE_DIR + "/res_" + id + ".json", toJSON(out));
                setStatus((out.ok ? "OK  " : "ERR ") + id.split("_")[1] + " " + (out.ms) + "ms");
            }
        } catch (e) {
            setStatus("Bridge error: " + e.message);
        }
        AEMCP.busy = false;
    }
    AEMCP.poll = poll;
    AEMCP.commands = C;

    /* ----------------------------------------------------------------- UI */
    var win = (thisObj instanceof Panel) ? thisObj : new Window("palette", "AE MCP Bridge", undefined, { resizeable: true });
    win.orientation = "column"; win.alignChildren = ["fill", "top"];
    var title = win.add("statictext", undefined, "AE MCP Bridge " + AEMCP.version);
    var dirTxt = win.add("edittext", undefined, BRIDGE_DIR);
    var row = win.add("group");
    var btn = row.add("button", undefined, "Stop");
    var openBtn = row.add("button", undefined, "Folder");
    var status = win.add("statictext", undefined, "Listening...", { multiline: true });
    status.preferredSize = [260, 40];
    function setStatus(s) { try { status.text = s; } catch (e) {} }

    function start() {
        BRIDGE_DIR = dirTxt.text;
        var d = new Folder(BRIDGE_DIR);
        if (!d.exists) d.create();
        writeText(BRIDGE_DIR + "/bridge_alive.json", toJSON({ version: AEMCP.version, ae: app.version, started: new Date().getTime() }));
        AEMCP.taskId = app.scheduleTask("$.global.AEMCP.poll()", 200, true);
        btn.text = "Stop"; setStatus("Listening on " + BRIDGE_DIR);
    }
    function stop() {
        if (AEMCP.taskId) app.cancelTask(AEMCP.taskId);
        AEMCP.taskId = null; btn.text = "Start"; setStatus("Stopped");
    }
    btn.onClick = function () { if (AEMCP.taskId) stop(); else start(); };
    openBtn.onClick = function () { new Folder(BRIDGE_DIR).execute(); };
    dirTxt.onChange = function () { if (AEMCP.taskId) { stop(); start(); } };

    try { start(); } catch (e) { setStatus("Could not start: " + e.message + "\nEnable 'Allow Scripts to Write Files and Access Network'."); }

    if (win instanceof Window) { win.center(); win.show(); } else { win.layout.layout(true); }
})(this);
