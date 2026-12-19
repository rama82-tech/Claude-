// Builds the demo reel through the After Effects MCP server, one tool call at a time,
// exactly as an agent would.
//
//   node demo/build-reel.mjs --live   drive real After Effects (panel open), then render
//   node demo/build-reel.mjs          run against the AE mock and export demo/out/scene.json for the preview renderer
//
// The spot: a 10.5 s vertical launch ad for "OSTRA", a (fictional) stoneware pour-over dripper in three colourways.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const LIVE = process.argv.includes("--live");
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });

// ------------------------------------------------------------------ connect
const client = new Client({ name: "ostra-reel", version: "1.0.0" });
let mock = null, pump = null;
if (LIVE) {
  const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
  await client.connect(new StdioClientTransport({ command: "node", args: [path.join(here, "../src/index.js")] }));
} else {
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const { loadBridge } = await import("../test/mock-ae.js");
  const { createServer } = await import("../src/index.js");
  const { Bridge } = await import("../src/bridge.js");
  const docs = fs.mkdtempSync(path.join(os.tmpdir(), "ostra-"));
  mock = loadBridge(docs);
  pump = setInterval(() => mock.AEMCP.poll(), 5);
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer(new Bridge(path.join(docs, "ae-mcp-bridge"), { pollMs: 5 })).connect(a);
  await client.connect(b);
}

const log = [];
async function call(name, args = {}) {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content.find((c) => c.type === "text")?.text ?? "";
  log.push({ tool: name, args });
  if (res.isError) throw new Error(text);
  process.stdout.write(`  ${name.padEnd(26)} ${JSON.stringify(args).slice(0, 90)}\n`);
  try { return JSON.parse(text); } catch { return text; }
}
const f = (frame) => ({ frame });

// ------------------------------------------------------------------ palette
const PAPER = "#efe8dc", INK = "#1c1a17", RED = "#d9472b";
const WAYS = [
  { name: "Clay", hex: "#c2653f", x: 330 },
  { name: "Sage", hex: "#8f9d7e", x: 540 },
  { name: "Ink", hex: "#34322e", x: 750 },
];
const C = "spot";
const DROP = 1700; // starts above the frame

console.log(`Building OSTRA spot (${LIVE ? "After Effects" : "AE mock"})`);
await call("bridge_status");
await call("create_comp", { name: C, width: 1080, height: 1920, fps: 30, duration: 10.5, bgColor: PAPER });
await call("add_layer", { comp: C, type: "solid", name: "paper", color: PAPER });

// 1. Wordmark: shapes from text, a layer per letter, smear + overshoot up from below, rig jumps and tilts.
await call("add_layer", { comp: C, type: "text", name: "OSTRA", text: "OSTRA", font: "InterDisplay-Black", fontSize: 268, fillColor: INK, tracking: -10, justification: "center", position: [540, 610] });
const outl = await call("create_shapes_from_text", { comp: C, layer: "OSTRA", deleteText: true });
const sep = await call("separate_shape_groups", { comp: C, layer: outl.shapes[0].layer });
const letters = sep.layers.map((l) => l.name);
await call("recipe_smear", { comp: C, layers: letters, start: f(4), staggerFrames: 4, frames: [3, 6], direction: [0, -1], distance: 420, stretch: 380 });
await call("recipe_overshoot", { comp: C, layers: letters, offset: [0, 900], start: f(4), staggerFrames: 4, frames: [5, 5, 6], overshoot: 0.06 });
for (const [i, l] of letters.entries()) await call("set_layer", { comp: C, layer: l, inPoint: (4 + 4 * i) / 30 });
await call("add_layer", { comp: C, type: "null", name: "wordmark rig", position: [540, 540] });
await call("parent_layers", { comp: C, layers: letters, parent: "wordmark rig", atTime: 0 });
await call("recipe_jump_tilt", { comp: C, layer: "wordmark rig", start: f(40), height: 26, tilt: 2.5, frames: [9, 11] });

// 2. Hairline rule that draws on, small type riding up onto it.
await call("add_shapes", { comp: C, name: "rule", position: [0, 0], anchorPoint: [0, 0], shapes: [{ type: "path", name: "line", path: { vertices: [[70, 680], [1010, 680]], closed: false }, stroke: INK, strokeWidth: 2, modifiers: ["trimPaths"] }] });
await call("set_keyframes", { comp: C, layer: "rule", path: "Contents/line/Contents/Trim Paths 1/End", keys: [{ frame: 16, value: 0, ease: { out: { speed: 0, influence: 15 } } }, { frame: 44, value: 100, ease: { in: { speed: 0, influence: 85 } } }] });
await call("add_layer", { comp: C, type: "text", name: "descriptor", text: "Pour-over dripper, stoneware", font: "Inter-Medium", fontSize: 30, fillColor: INK, justification: "left", position: [70, 730] });
await call("add_layer", { comp: C, type: "text", name: "edition", text: "No. 02", font: "Inter-Medium", fontSize: 30, fillColor: INK, justification: "right", position: [1010, 730] });
await call("recipe_overshoot", { comp: C, layers: ["descriptor", "edition"], offset: [0, 34], start: f(30), staggerFrames: 4, frames: [6, 4, 5], overshoot: 0.08 });
await call("set_keyframes", { comp: C, layers: ["descriptor", "edition"], path: "opacity", keys: [{ frame: 30, value: 0 }, { frame: 34, value: 100 }], ease: "linear" });

// 3. The product drops in, bounces with squash & stretch; its shadow follows the bounce.
await call("add_shapes", {
  comp: C, name: "dripper", position: [540, 1250],
  shapes: [
    { type: "path", name: "cone", path: { vertices: [[-205, -300], [205, -300], [92, -44], [-92, -44]], inTangents: [[0, 0], [0, 0], [16, -20], [0, 0]], outTangents: [[0, 0], [0, 0], [0, 0], [-16, -20]], closed: true }, fill: WAYS[0].hex },
    { type: "rect", name: "rim", size: [452, 26], roundness: 13, position: [0, -306], fill: WAYS[0].hex },
    { type: "rect", name: "foot", size: [232, 42], roundness: 6, position: [0, -21], fill: WAYS[0].hex },
    ...[[-62, -38], [0, 0], [62, 38]].map(([top, bottom], i) => ({ type: "path", name: `rib ${i + 1}`, path: { vertices: [[top, -270], [bottom, -78]], closed: false }, stroke: INK, strokeWidth: 5, lineCap: "round" })),
  ],
});
for (const i of [1, 2, 3]) await call("set_property", { comp: C, layer: "dripper", path: `Contents/rib ${i}/Transform/Opacity`, value: 20 });
await call("add_shapes", { comp: C, name: "shadow", position: [540, 1254], shapes: [{ type: "ellipse", name: "shadow", size: [330, 26], fill: INK }] });
await call("set_layer", { comp: C, layer: "shadow", opacity: 16, inPoint: 52 / 30 });
await call("reorder_layer", { comp: C, layer: "shadow", after: "dripper" });
const bounce = await call("recipe_bounce", { comp: C, layer: "dripper", start: f(46), dropHeight: DROP, dropFrames: 18, bounces: 2, decay: 0.1, gapFrames: 16, squashAmount: 16 });
const pos = await call("get_keyframes", { comp: C, layer: "dripper", path: "position" });
const floorY = pos.keys[pos.keys.length - 1].value[1];
await call("set_keyframes", {
  comp: C, layer: "shadow", path: "scale", clear: true,
  keys: pos.keys.map((k) => { const s = Math.max(30, 100 - Math.min(1, (floorY - k.value[1]) / 600) * 70); return { time: k.time, value: [s, s, 100], ease: k.outType === "LINEAR" ? "linear" : "easyEase" }; }),
});

// 4. Colourways: swatches pop & spin in with a settling wiggle, a ring picks each one, the dripper changes colour on the beat.
for (const w of WAYS) {
  await call("add_shapes", { comp: C, name: w.name, position: [w.x, 1478], shapes: [{ type: "rect", name: "chip", size: [96, 96], roundness: 22, fill: w.hex }] });
  await call("add_layer", { comp: C, type: "text", name: `${w.name} label`, text: w.name, font: "Inter-Medium", fontSize: 28, fillColor: INK, justification: "center", position: [w.x, 1584] });
}
await call("recipe_pop_spin", { comp: C, layers: WAYS.map((w) => w.name), start: f(100), durationFrames: 22, turns: 0.5, staggerFrames: 4 });
await call("recipe_wiggle_controller", { comp: C, layers: WAYS.map((w) => w.name), start: f(100), end: f(140), startFrequency: 7, startIntensity: 9, endFrequency: 3, endIntensity: 0 });
await call("recipe_overshoot", { comp: C, layers: WAYS.map((w) => `${w.name} label`), offset: [0, 26], start: f(108), staggerFrames: 4, frames: [6, 4, 5], overshoot: 0.08 });
await call("set_keyframes", { comp: C, layers: WAYS.map((w) => `${w.name} label`), path: "opacity", keys: [{ frame: 108, value: 0 }, { frame: 112, value: 100 }], ease: "linear" });

await call("add_shapes", { comp: C, name: "picker", position: [WAYS[0].x, 1478], shapes: [{ type: "ellipse", name: "ring", size: [146, 146], stroke: INK, strokeWidth: 3 }] });
await call("recipe_pop_spin", { comp: C, layer: "picker", start: f(124), durationFrames: 12, turns: 0 });
await call("recipe_overshoot", { comp: C, layer: "picker", from: [WAYS[0].x, 1478, 0], to: [WAYS[1].x, 1478, 0], start: f(146), frames: [6, 4, 5], overshoot: 0.1 });
await call("recipe_overshoot", { comp: C, layer: "picker", from: [WAYS[1].x, 1478, 0], to: [WAYS[2].x, 1478, 0], start: f(178), frames: [6, 4, 5], overshoot: 0.1, clear: false });
for (const part of ["cone", "rim", "foot"]) {
  await call("set_keyframes", { comp: C, layer: "dripper", path: `Contents/${part}/Contents/Fill 1/Color`, ease: "hold", keys: [{ frame: 0, value: WAYS[0].hex }, { frame: 152, value: WAYS[1].hex }, { frame: 184, value: WAYS[2].hex }, { frame: 214, value: WAYS[0].hex }] });
}
for (const fr of [152, 184, 214]) await call("recipe_squash_stretch", { comp: C, layer: "dripper", at: f(fr), amount: 7, frames: [2, 3, 3, 4], anchorBottom: false });

// 5. End card: an ink panel wipes in with Venetian Blinds, the price flips up in 3D, the date sits on a torn vermilion strip.
await call("add_layer", { comp: C, type: "solid", name: "panel", color: INK, width: 1080, height: 600, position: [540, 1620], inPoint: 7 });
await call("apply_effect", { comp: C, layer: "panel", effect: "Venetian Blinds", properties: { Direction: 45, Width: 70, "Transition Completion": { keys: [{ frame: 210, value: 100 }, { frame: 232, value: 0 }], ease: "easyEase" } } });
await call("add_layer", { comp: C, type: "text", name: "price", text: "€38", font: "InterDisplay-Black", fontSize: 300, fillColor: PAPER, tracking: -20, justification: "center", position: [540, 1690] });
const priceOutl = await call("create_shapes_from_text", { comp: C, layer: "price", deleteText: true });
const priceSep = await call("separate_shape_groups", { comp: C, layer: priceOutl.shapes[0].layer, prefix: "price " });
const digits = priceSep.layers.map((l) => l.name);
await call("set_layer", { comp: C, layers: digits, inPoint: 7.4 });
await call("recipe_flip_3d", { comp: C, layers: digits, axis: "x", start: f(222), fromAngle: 90, overshoot: 18, settle: 5, frames: [8, 6, 7], staggerFrames: 3 });

await call("add_shapes", { comp: C, name: "strip", position: [540, 1806], shapes: [{ type: "rect", name: "strip", size: [520, 66], fill: RED }] });
await call("center_anchor", { comp: C, layer: "strip", where: "left" });
await call("set_keyframes", { comp: C, layer: "strip", path: "scale", keys: [{ frame: 246, value: [0, 100, 100], ease: { out: { speed: 0, influence: 20 } } }, { frame: 262, value: [100, 100, 100], ease: { in: { speed: 0, influence: 80 } } }] });
await call("recipe_roughen_reveal", { comp: C, layer: "strip", border: 7, edgeSharpness: 2, scale: 30, complexity: 4, evolutionSpeed: 500 });
await call("add_layer", { comp: C, type: "text", name: "date", text: "In shops 12 March", font: "Inter-SemiBold", fontSize: 34, fillColor: PAPER, justification: "center", position: [540, 1818] });
await call("recipe_overshoot", { comp: C, layer: "date", offset: [0, 24], start: f(256), frames: [6, 4, 5], overshoot: 0.08 });
await call("set_keyframes", { comp: C, layer: "date", path: "opacity", keys: [{ frame: 256, value: 0 }, { frame: 260, value: 100 }], ease: "linear" });

// 6. Print grain over everything.
await call("recipe_noise_texture", { comp: C, name: "grain", noise: 8, amount: 30, size: 2 });

const info = await call("comp_info", { comp: C });
console.log(`Done: ${log.length} tool calls, ${info.layers.length} layers.`);
fs.writeFileSync(path.join(out, "tool-calls.json"), JSON.stringify(log, null, 1));

if (LIVE) {
  await call("save_project", { path: path.join(out, "ostra-spot.aep") });
  await call("render", { comp: C, outputPath: path.join(out, "ostra-spot.mov") });
} else {
  const { exportComp } = await import("../test/mock-ae.js");
  const comp = mock.project._items.find((i) => i.name === C);
  fs.writeFileSync(path.join(out, "scene.json"), JSON.stringify(exportComp(comp)));
  console.log(`Scene written to ${path.join(out, "scene.json")}`);
}
clearInterval(pump);
await client.close();
