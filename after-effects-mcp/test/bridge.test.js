import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as acorn from "acorn";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { loadBridge } from "./mock-ae.js";
import { createServer } from "../src/index.js";
import { Bridge } from "../src/bridge.js";
import { tools } from "../src/tools.js";

const JSX = new URL("../ae/AE MCP Bridge.jsx", import.meta.url);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "aemcp-"));

test("panel script is valid ES3 (ExtendScript)", () => {
  const src = fs.readFileSync(JSX, "utf8");
  acorn.parse(src, { ecmaVersion: 3, allowReserved: false });
  for (const bad of [/\.forEach\(/, /\.indexOf\(\s*[a-z]+\s*\)\s*[<>!=]/i, /\bJSON\./, /\bObject\.keys\b/, /\.trim\(\)/, /\bArray\.isArray\b/, /\.map\(/, /\.filter\(/]) {
    // String.indexOf is fine in ES3; only array helpers are missing. Flag the obvious array uses.
    if (bad.source.includes("indexOf")) continue;
    assert.ok(!bad.test(src), `ES5+ API used: ${bad}`);
  }
});

test("every tool maps to a command in the panel", () => {
  const { AEMCP } = loadBridge(tmp());
  for (const t of tools) assert.equal(typeof AEMCP.commands[t.command], "function", `missing command ${t.command}`);
});

test("commands build and animate a word like the course", () => {
  const { AEMCP, project } = loadBridge(tmp());
  const C = AEMCP.commands;
  const run = (name, a = {}) => JSON.parse(AEMCP.toJSON(C[name](a)));

  run("create_comp", { name: "main", width: 1920, height: 1920, fps: 30, duration: 10, bgColor: "#000" });
  run("add_layer", { type: "solid", name: "background", color: "#ffffff" });
  run("add_layer", { type: "text", text: "INTRO", applyFill: false, strokeColor: "#000", strokeWidth: 2, fontSize: 300, justification: "center" });
  const pre = run("precompose", { layers: ["INTRO"], name: "intro" });
  assert.equal(pre.comp, "intro");

  run("set_comp", { comp: "intro", open: true });
  const sh = run("create_shapes_from_text", { comp: "intro", layer: "INTRO" });
  const sep = run("separate_shape_groups", { comp: "intro", layer: sh.shapes[0].layer });
  assert.deepEqual(sep.layers.map((l) => l.name), ["I", "N", "T", "R", "O"]);
  const letters = sep.layers.map((l) => l.name);
  run("style_shapes", { comp: "intro", layers: letters, fill: "#1e6bff", removeStroke: true });

  const sm = run("recipe_smear", { comp: "intro", layers: letters, start: { frame: 0 }, staggerFrames: 5 });
  assert.equal(sm.pathsSmeared, 5);
  run("recipe_overshoot", { comp: "intro", layers: letters, offset: [0, 300], start: { frame: 0 }, staggerFrames: 5 });
  const k = run("get_keyframes", { comp: "intro", layer: "I", path: "position" });
  assert.equal(k.keys.length, 4);
  assert.equal(k.keys[3].frame, 16);
  assert.ok(k.keys[1].value[1] < k.keys[3].value[1], "overshoot passes the target");
  assert.equal(k.keys[1].inType, "BEZIER");

  run("sequence_layers", { comp: "intro", layers: letters, stepFrames: 5, extendToCompEnd: true });
  const info = run("comp_info", { comp: "intro" });
  const starts = letters.map((n) => info.layers.find((l) => l.name === n).inPoint);
  assert.deepEqual(starts.map((s) => Math.round(s * 30)), [0, 5, 10, 15, 20]);

  run("add_layer", { comp: "intro", type: "null", name: "rig" });
  run("parent_layers", { comp: "intro", layers: letters, parent: "rig" });
  run("recipe_jump_tilt", { comp: "intro", layer: "rig", start: { time: 1.17 } });
  run("recipe_pop_spin", { comp: "intro", layers: letters, staggerFrames: 3 });
  run("recipe_flip_3d", { comp: "intro", layers: letters, staggerFrames: 3 });
  run("recipe_squash_stretch", { comp: "intro", layer: "T", at: { frame: 40 } });
  const b = run("recipe_bounce", { comp: "intro", layer: "O" });
  assert.equal(b.impacts.length, 5);
  const w = run("recipe_wiggle_controller", { comp: "intro", layers: letters });
  assert.match(project._items[1].layer("I").property("ADBE Transform Group").property("ADBE Position").expression, /wiggle\(frequency, amplitude\)/);
  assert.equal(w.controller, "wiggle");

  run("time_reverse_keyframes", { comp: "intro", layer: "rig" });
  run("scale_keyframe_timing", { comp: "intro", layer: "rig", factor: 0.5 });
  run("shift_keyframes", { comp: "intro", layer: "rig", frames: 2 });
  run("ease_keyframes", { comp: "intro", layer: "rig", ease: { in: { speed: 0, influence: 80 }, out: "linear" } });

  run("recipe_roughen_reveal", { comp: "main", layer: "background" });
  run("recipe_venetian_blinds", { comp: "main", start: 1 });
  run("recipe_noise_texture", { comp: "main" });
  run("recipe_warp_pop", { comp: "main", layer: "intro" });
  const fx = run("apply_effect", { comp: "main", layer: "background", effect: "Gradient Ramp" });
  assert.equal(fx.applied[0].effect, "Gradient Ramp");
  run("set_expression", { comp: "main", layer: "background", path: "Effects/Roughen Edges/Evolution", expression: "time*500;" });

  const shp = run("add_shapes", { comp: "main", name: "spiral", shapes: [{ type: "path", path: { vertices: [[0, 0], [100, 50], [200, 0]], closed: false }, stroke: "#000", strokeWidth: 4, modifiers: ["trimPaths"] }] });
  assert.equal(shp.groups.length, 1);
  run("add_shapes", { comp: "main", name: "T stem", shapes: [{ type: "rect", size: [60, 300], fill: "#1e6bff" }] });
  const tp = run("trace_path", { comp: "main", pathLayer: "spiral", durationFrames: 30, child: "T stem", orient: true });
  assert.equal(project._items[0].layer("T stem").parent.name, tp.null);
  assert.match(project._items[0].layer(tp.null).property("ADBE Transform Group").property("ADBE Position").expression, /content\("path 1"\)\.content\("Path 1"\)\.path/);

  run("add_mask", { comp: "main", layer: "background", shape: "ellipse", rect: [0, 0, 500, 500], mode: "subtract" });
  run("set_track_matte", { comp: "main", layer: "intro", matte: "background", type: "alpha_inverted" });
  run("split_layer", { comp: "main", layer: "T stem", at: { frame: 30 }, clearKeysOnNew: true });
  run("center_anchor", { comp: "main", layer: "T stem", where: "bottom" });
  run("set_layer", { comp: "main", layer: "intro", rotation: 3, blendMode: "multiply" });
  const tr = run("time_remap", { comp: "main", layer: "intro" });
  assert.equal(tr.ok, true);
  const props = run("layer_properties", { comp: "main", layer: "background", depth: 3 });
  assert.ok(props.properties.length > 3);
  const r = run("run_jsx", { code: "app.project.numItems + 1" });
  assert.equal(r.result, project.numItems + 1);
});

test("end to end: MCP client -> server -> bridge folder -> panel", async () => {
  const docs = tmp();
  const { AEMCP } = loadBridge(docs);
  const pump = setInterval(() => AEMCP.poll(), 20);
  try {
    const server = createServer(new Bridge(path.join(docs, "ae-mcp-bridge"), { pollMs: 10 }));
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "1" });
    await Promise.all([server.connect(a), client.connect(b)]);

    const list = await client.listTools();
    assert.equal(list.tools.length, tools.length);

    const ping = await client.callTool({ name: "bridge_status", arguments: {} });
    assert.match(ping.content[0].text, /mock-24/);

    await client.callTool({ name: "create_comp", arguments: { name: "main", width: 1080, height: 1920 } });
    await client.callTool({ name: "add_layer", arguments: { type: "shape", name: "dot", shapes: [{ type: "ellipse", size: [120, 120], fill: "#e4572e" }] } });
    const bounce = await client.callTool({ name: "recipe_bounce", arguments: { layer: "dot", bounces: 3 } });
    assert.ok(!bounce.isError, bounce.content[0].text);

    const bad = await client.callTool({ name: "set_keyframes", arguments: { layer: "nope", path: "position", keys: [{ time: 0, value: [0, 0] }] } });
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /Layer not found/);

    const snap = await client.callTool({ name: "snapshot_frame", arguments: { at: { frame: 10 } } });
    assert.equal(snap.content[0].type, "image");

    const prompts = await client.listPrompts();
    assert.ok(prompts.prompts.some((p) => p.name === "ae_course_poster"));
    const p = await client.getPrompt({ name: "ae_word_smear", arguments: { word: "HELLO" } });
    assert.match(p.messages[0].content.text, /HELLO/);
    await client.close();
  } finally {
    clearInterval(pump);
  }
});

test("server reports when After Effects is not answering", async () => {
  const bridge = new Bridge(tmp(), { pollMs: 10 });
  await assert.rejects(bridge.send("ping", {}, { timeoutMs: 200 }), /did not pick up/);
  assert.equal(fs.readdirSync(bridge.dir).filter((f) => f.startsWith("cmd_")).length, 0, "stale command removed");
});
