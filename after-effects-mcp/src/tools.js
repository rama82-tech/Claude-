// Tool catalogue. Each tool maps to a command in "ae/AE MCP Bridge.jsx".
import { z } from "zod";

const comp = z.string().optional().describe("Comp name. Default: the active comp.");
const layerRef = z.union([z.string(), z.number().int()]).describe("Layer name or 1-based index.");
const layer = layerRef;
const layers = z.array(layerRef).describe("Several layers (names or indices).");
const time = z
  .union([z.number(), z.object({ frame: z.number() }), z.object({ time: z.number() })])
  .describe("Seconds as a number, or {frame: n}, or {time: s}.");
const color = z
  .union([z.string(), z.array(z.number()).min(3).max(4)])
  .describe('Hex "#1e6bff" or [r,g,b] (0-1 or 0-255).');
const vec = z.array(z.number());
const easeSide = z.union([z.literal("linear"), z.object({ speed: z.number().default(0), influence: z.number().min(0.1).max(100) })]);
const ease = z
  .union([
    z.enum(["easyEase", "easeIn", "easeOut", "linear", "hold"]),
    z.object({ in: easeSide.optional(), out: easeSide.optional() }),
  ])
  .describe(
    'easyEase = F9; easeIn = Shift+F9 (eases arriving); easeOut = Ctrl+Shift+F9; linear; hold; or graph-editor handles {in:{speed,influence}, out:{speed,influence}}. Influence 0.1-100: high = long hang, low = arrives at speed ("slam").'
  );
const key = z.object({
  time: z.number().optional(),
  frame: z.number().optional(),
  value: z.any().describe("Number, vector, colour, or path {vertices, inTangents, outTangents, closed}."),
  ease: ease.optional(),
});
const propPath = z
  .string()
  .describe(
    'Property: alias (position, scale, rotation, opacity, anchorPoint, orientation, xRotation, yRotation, xPosition, yPosition, timeRemap, sourceText) or a path of names/matchNames joined by "/", e.g. "Effects/Roughen Edges/Evolution", "Contents/I/Contents/Path 1/Path", "Masks/Mask 1/Mask Path". Use layer_properties to discover.'
  );
const shape = z.object({
  type: z.enum(["rect", "ellipse", "star", "polygon", "path"]),
  name: z.string().optional(),
  size: vec.optional().describe("[w,h] for rect/ellipse"),
  roundness: z.number().optional(),
  points: z.number().optional(),
  outerRadius: z.number().optional(),
  innerRadius: z.number().optional(),
  path: z
    .object({ vertices: z.array(vec), inTangents: z.array(vec).optional(), outTangents: z.array(vec).optional(), closed: z.boolean().optional() })
    .optional()
    .describe("For type path (pen tool). Tangents are relative to their vertex."),
  fill: color.optional(),
  fillOpacity: z.number().optional(),
  stroke: color.optional(),
  strokeWidth: z.number().optional(),
  lineCap: z.enum(["butt", "round", "projecting"]).optional(),
  gradient: z
    .object({ type: z.enum(["linear", "radial"]).optional(), start: vec.optional(), end: vec.optional() })
    .optional()
    .describe("Gradient fill (Alt+click Fill). Stop colours must be set in AE's Gradient Editor."),
  modifiers: z.array(z.string()).optional().describe("trimPaths, repeater, roundCorners, wigglePaths, zigZag, puckerBloat, twist, offsetPaths, mergePaths"),
  position: vec.optional(),
  anchor: vec.optional(),
  rotation: z.number().optional(),
  scale: vec.optional(),
});
const layerSettings = {
  newName: z.string().optional(),
  position: vec.optional(),
  scale: z.union([z.number(), vec]).optional(),
  rotation: z.number().optional(),
  orientation: vec.optional(),
  opacity: z.number().optional(),
  anchorPoint: vec.optional(),
  threeD: z.boolean().optional(),
  blendMode: z.string().optional().describe("normal, multiply, screen, overlay, softLight, add, colorDodge, difference, ..."),
  parent: z.union([layerRef, z.null()]).optional().describe("Parent layer (pick whip). null to unparent."),
  parentAtTime: z.number().optional().describe("Move the playhead here before parenting (parent 'at the last keyframe')."),
  parentWithJump: z.boolean().optional(),
  startTime: z.number().optional(),
  inPoint: z.number().optional(),
  outPoint: z.number().optional(),
  enabled: z.boolean().optional(),
  locked: z.boolean().optional(),
  shy: z.boolean().optional(),
  solo: z.boolean().optional(),
  label: z.number().int().optional(),
  motionBlur: z.boolean().optional(),
  collapseTransformation: z.boolean().optional(),
  adjustmentLayer: z.boolean().optional(),
  guideLayer: z.boolean().optional(),
  moveTo: z.number().int().optional().describe("New layer index."),
};
const stagger = z.number().optional().describe("Frames between each layer when several are given.");

export const tools = [
  // ---------------------------------------------------------------- project
  { name: "bridge_status", title: "Bridge status", description: "Check that After Effects and the AE MCP Bridge panel are answering. Call this first.", schema: {}, command: "ping", timeoutMs: 8000 },
  { name: "project_info", title: "Project info", description: "List project items (comps, footage, folders) and the active comp.", schema: {}, command: "project_info" },
  { name: "new_project", title: "New project", description: "Start a new empty project.", schema: { saveCurrent: z.boolean().optional() }, command: "new_project" },
  { name: "open_project", title: "Open project", description: "Open an .aep file.", schema: { path: z.string() }, command: "open_project", timeoutMs: 180000 },
  { name: "save_project", title: "Save project", description: "Save the project (to path if given).", schema: { path: z.string().optional() }, command: "save_project" },
  { name: "import_file", title: "Import file", description: "Import footage, an image, audio or an image sequence; optionally add it to a comp.", schema: { path: z.string(), name: z.string().optional(), sequence: z.boolean().optional(), addToComp: z.string().optional() }, command: "import_file" },

  // ------------------------------------------------------------------- comps
  {
    name: "create_comp", title: "Create comp", description: "New composition (e.g. 1920x1920 30 fps 10 s for the course poster).",
    schema: { name: z.string(), width: z.number().int().optional(), height: z.number().int().optional(), fps: z.number().optional(), duration: z.number().optional(), pixelAspect: z.number().optional(), bgColor: color.optional(), open: z.boolean().optional() },
    command: "create_comp",
  },
  {
    name: "set_comp", title: "Comp settings", description: "Change comp settings, move the playhead (time), set the work area, open it in the viewer.",
    schema: { comp, newName: z.string().optional(), width: z.number().int().optional(), height: z.number().int().optional(), fps: z.number().optional(), duration: z.number().optional(), bgColor: color.optional(), time: z.number().optional(), workAreaStart: z.number().optional(), workAreaDuration: z.number().optional(), motionBlur: z.boolean().optional(), open: z.boolean().optional() },
    command: "set_comp",
  },
  { name: "comp_info", title: "Comp info", description: "Layers of a comp with type, timing, parent, blend mode, matte, transform values, keyframe counts and effects.", schema: { comp, time: z.number().optional() }, command: "comp_info" },

  // ------------------------------------------------------------------ layers
  {
    name: "add_layer", title: "Add layer",
    description: "Add a solid (Ctrl+Y), adjustment layer (Ctrl+Alt+Y), null (Ctrl+Alt+Shift+Y), text, shape (with shapes), camera, light, or a project item (type comp/footage with source).",
    schema: {
      comp, type: z.enum(["solid", "adjustment", "null", "text", "shape", "camera", "light", "comp", "footage"]), name: z.string().optional(),
      color: color.optional(), width: z.number().optional(), height: z.number().optional(), duration: z.number().optional(), source: z.string().optional(),
      text: z.string().optional(), font: z.string().optional().describe("PostScript name, e.g. Montserrat-ExtraBold"), fontSize: z.number().optional(),
      fillColor: color.optional(), strokeColor: color.optional(), strokeWidth: z.number().optional(), applyFill: z.boolean().optional(), applyStroke: z.boolean().optional(),
      tracking: z.number().optional(), justification: z.enum(["left", "center", "right"]).optional(),
      shapes: z.array(shape).optional(), ...layerSettings,
    },
    command: "add_layer",
  },
  { name: "set_layer", title: "Set layer", description: "Static transform values, 3D switch, blend mode, parent, timing (in/out/start), switches, rename, reorder. Fails on keyframed properties (use set_keyframes).", schema: { comp, layer: layer.optional(), layers: layers.optional(), ...layerSettings }, command: "set_layer" },
  {
    name: "set_text", title: "Set text", description: "Edit a text layer: text, font, size, fill, stroke (stroke-only = applyFill false), tracking, leading, justification.",
    schema: { comp, layer, text: z.string().optional(), font: z.string().optional(), fontSize: z.number().optional(), fillColor: color.optional(), applyFill: z.boolean().optional(), strokeColor: color.optional(), strokeWidth: z.number().optional(), applyStroke: z.boolean().optional(), tracking: z.number().optional(), leading: z.number().optional(), allCaps: z.boolean().optional(), fauxBold: z.boolean().optional(), justification: z.enum(["left", "center", "right"]).optional() },
    command: "set_text",
  },
  { name: "duplicate_layer", title: "Duplicate layer", description: "Ctrl+D, optionally several times with names.", schema: { comp, layer, count: z.number().int().optional(), names: z.array(z.string()).optional() }, command: "duplicate_layer" },
  { name: "delete_layers", title: "Delete layers", description: "Remove layers.", schema: { comp, layers }, command: "delete_layers" },
  { name: "reorder_layer", title: "Reorder layer", description: "Move a layer (Ctrl+[ / Ctrl+]): to an index, before/after another layer, top or bottom.", schema: { comp, layer, index: z.number().int().optional(), before: layerRef.optional(), after: layerRef.optional(), toTop: z.boolean().optional(), toBottom: z.boolean().optional() }, command: "reorder_layer" },
  { name: "split_layer", title: "Split layer", description: "Ctrl+Shift+D at a time. clearKeysOnNew removes keys on the new half (holding its value), as before a T-spin or squash section.", schema: { comp, layer, at: time.optional(), newName: z.string().optional(), clearKeysOnNew: z.boolean().optional() }, command: "split_layer" },
  { name: "precompose", title: "Pre-compose", description: "Pre-compose layers (Move all attributes on by default). Returns the new comp and its layer.", schema: { comp, layers, name: z.string(), moveAllAttributes: z.boolean().optional(), duration: z.number().optional() }, command: "precompose" },
  { name: "sequence_layers", title: "Sequence layers", description: "Keyframe Assistant > Sequence Layers: layers in play order, each starting where the previous ends (minus overlapFrames), or every stepFrames.", schema: { comp, layers, startTime: z.number().optional(), stepFrames: z.number().optional(), overlapFrames: z.number().optional(), extendToCompEnd: z.boolean().optional().describe("Drag out-points back to comp end.") }, command: "sequence_layers" },
  { name: "center_anchor", title: "Anchor point", description: "Ctrl+Alt+Home (center) or Pan Behind to an edge (bottom for squash/bounce, topLeft for a hinge) without the layer moving.", schema: { comp, layer: layer.optional(), layers: layers.optional(), where: z.enum(["center", "top", "bottom", "left", "right", "topLeft", "topRight", "bottomLeft", "bottomRight"]).optional(), keepPosition: z.boolean().optional(), time: z.number().optional() }, command: "center_anchor" },
  { name: "parent_layers", title: "Parent layers", description: "Pick-whip layers to a parent (null to unparent), optionally at a time (e.g. the null's last keyframe).", schema: { comp, layers, parent: z.union([layerRef, z.null()]), atTime: z.number().optional(), withJump: z.boolean().optional() }, command: "parent_layers" },
  { name: "set_track_matte", title: "Track matte", description: "Use another layer as the matte: alpha, alpha_inverted, luma, luma_inverted, no_track_matte.", schema: { comp, layer, matte: layerRef.optional(), type: z.string().optional() }, command: "set_track_matte" },
  { name: "add_marker", title: "Add marker", description: "Comp marker, or layer marker if layer is given.", schema: { comp, layer: layer.optional(), at: time.optional(), comment: z.string().optional(), durationFrames: z.number().optional() }, command: "add_marker" },

  // ------------------------------------------------------------------ shapes
  { name: "add_shapes", title: "Add shapes", description: "Shape layer with groups (rect, ellipse, star, polygon, pen path) with fill/stroke/gradient and modifiers. Adds to an existing layer if layer is given.", schema: { comp, layer: layer.optional(), name: z.string().optional(), shapes: z.array(shape), ...layerSettings }, command: "add_shapes" },
  { name: "add_shape_modifier", title: "Shape modifier", description: "Add Trim Paths, Repeater, Round Corners, Wiggle Paths, Zig Zag, Pucker & Bloat, Twist, Offset Paths, Merge Paths to a layer or group. properties sets values; {keys:[...]} animates.", schema: { comp, layer, group: z.string().optional(), modifier: z.string(), properties: z.record(z.string(), z.any()).optional() }, command: "add_shape_modifier" },
  { name: "style_shapes", title: "Style shapes", description: "Recolour fills/strokes of shape layers, add a stroke, or remove fill/stroke (e.g. 'remove fill, add white stroke').", schema: { comp, layer: layer.optional(), layers: layers.optional(), group: z.string().optional(), fill: color.optional(), stroke: color.optional(), strokeWidth: z.number().optional(), removeFill: z.boolean().optional(), removeStroke: z.boolean().optional() }, command: "style_shapes" },
  { name: "create_shapes_from_text", title: "Create shapes from text", description: "Right-click > Create > Create Shapes from Text. The comp viewer must be open in AE.", schema: { comp, layer: layer.optional(), layers: layers.optional(), name: z.string().optional(), deleteText: z.boolean().optional() }, command: "create_shapes_from_text" },
  { name: "separate_shape_groups", title: "Split letters to layers", description: "One layer per shape group (one per letter after Create Shapes from Text), named after the group, anchors centred, first letter on top.", schema: { comp, layer, prefix: z.string().optional(), centerAnchors: z.boolean().optional(), deleteOriginal: z.boolean().optional() }, command: "separate_shape_groups" },
  { name: "add_mask", title: "Add mask", description: "Rectangle/ellipse mask from rect [left, top, width, height] in layer space, or a custom path. Mode add/subtract/intersect/none.", schema: { comp, layer, shape: z.enum(["rect", "ellipse"]).optional(), rect: vec.optional(), path: z.any().optional(), mode: z.string().optional(), inverted: z.boolean().optional(), feather: z.number().optional(), expansion: z.number().optional(), name: z.string().optional() }, command: "add_mask" },

  // -------------------------------------------------------------- animation
  {
    name: "set_keyframes", title: "Set keyframes",
    description: "Keyframe any property (Position, Scale, Rotation, Opacity, Path, effect values, Trim Paths End, Orientation...). Each key has time or frame, value and ease. Position paths default to straight lines (spatial 'auto' keeps AE's curves).",
    schema: { comp, layer: layer.optional(), layers: layers.optional(), path: propPath, keys: z.array(key), clear: z.boolean().optional().describe("Remove existing keys first."), ease: ease.optional().describe("Default ease for keys without one."), spatial: z.enum(["linear", "auto"]).optional() },
    command: "set_keyframes",
  },
  { name: "get_keyframes", title: "Get keyframes", description: "Read keyframes (time, frame, value, interpolation, speed/influence) and the expression of a property.", schema: { comp, layer, path: propPath }, command: "get_keyframes" },
  { name: "ease_keyframes", title: "Ease keyframes", description: "Apply easing to existing keys (F9 on all, or Graph Editor handles). No path = every animated property on the layer.", schema: { comp, layer: layer.optional(), layers: layers.optional(), path: propPath.optional(), indices: z.array(z.number().int()).optional(), fromTime: z.number().optional(), toTime: z.number().optional(), ease }, command: "ease_keyframes" },
  { name: "remove_keyframes", title: "Remove keyframes", description: "Delete all or some keys of a property; value sets a static value afterwards.", schema: { comp, layer, path: propPath, indices: z.array(z.number().int()).optional(), value: z.any().optional() }, command: "remove_keyframes" },
  { name: "shift_keyframes", title: "Nudge keyframes", description: "Move keys in time (Alt+Left/Right) by frames or seconds.", schema: { comp, layer: layer.optional(), layers: layers.optional(), path: propPath.optional(), frames: z.number().optional(), seconds: z.number().optional() }, command: "shift_keyframes" },
  { name: "scale_keyframe_timing", title: "Stretch timing", description: "Alt+drag the last keyframe: compress/stretch all keys around the first one by factor, or so the last lands on newEndTime.", schema: { comp, layer: layer.optional(), layers: layers.optional(), path: propPath.optional(), factor: z.number().optional(), newEndTime: z.number().optional() }, command: "scale_keyframe_timing" },
  { name: "time_reverse_keyframes", title: "Time-reverse keyframes", description: "Keyframe Assistant > Time-Reverse Keyframes (with easing mirrored).", schema: { comp, layer: layer.optional(), layers: layers.optional(), path: propPath.optional() }, command: "time_reverse_keyframes" },
  { name: "set_expression", title: "Set expression", description: 'Alt+click stopwatch: set an expression (e.g. "time*500;", "loopOut();", wiggle). Empty string removes it. Returns expression errors.', schema: { comp, layer: layer.optional(), layers: layers.optional(), path: propPath, expression: z.string() }, command: "set_expression" },
  { name: "set_property", title: "Set property value", description: "Set a static value on any property path (effect values, shape size, stroke width, mask feather, path vertices).", schema: { comp, layer: layer.optional(), layers: layers.optional(), path: propPath, value: z.any() }, command: "set_property" },
  { name: "layer_properties", title: "Inspect properties", description: "Property tree of a layer (or a sub-path) with names, matchNames, values, key counts, expressions. Use to find paths.", schema: { comp, layer, path: z.string().optional(), depth: z.number().int().optional(), time: z.number().optional() }, command: "layer_properties" },
  { name: "trace_path", title: "Trace path (nulls from paths)", description: "Window > Create Nulls from Paths > Trace Path: a null with a Progress slider follows a shape path or mask; optional orient, loop, and parenting a child at the end (the T-stem spiral).", schema: { comp, pathLayer: layerRef, pathIndex: z.number().int().optional(), name: z.string().optional(), start: time.optional(), duration: z.number().optional(), durationFrames: z.number().optional(), from: z.number().optional(), to: z.number().optional(), ease: ease.optional(), orient: z.boolean().optional(), orientOffset: z.number().optional(), loop: z.boolean().optional(), child: layerRef.optional(), parentAtTime: z.number().optional() }, command: "trace_path" },
  { name: "time_remap", title: "Time remapping", description: "Ctrl+Alt+T. Default adds loopOut(); or give keys / a custom expression.", schema: { comp, layer, keys: z.array(key).optional(), ease: ease.optional(), expression: z.string().optional(), loop: z.boolean().optional(), extendToCompEnd: z.boolean().optional() }, command: "time_remap" },

  // ----------------------------------------------------------------- effects
  { name: "list_effects", title: "Find effects", description: "Search installed effects by name, match name or category.", schema: { query: z.string().optional(), limit: z.number().int().optional() }, command: "list_effects" },
  { name: "apply_effect", title: "Apply effect", description: 'Apply an effect by display or match name (Roughen Edges, Venetian Blinds, Warp, Noise, Turbulent Displace, Gradient Ramp, Slider Control, Gaussian Blur, Glow, Fill, Invert...). properties: {"Border": 50, "Evolution": {expression: "time*500;"}, "Transition Completion": {keys:[{frame:0,value:100},{frame:30,value:50}]}}.', schema: { comp, layer: layer.optional(), layers: layers.optional(), effect: z.string(), name: z.string().optional(), properties: z.record(z.string(), z.any()).optional() }, command: "apply_effect" },

  // ----------------------------------------------------------------- recipes
  { name: "recipe_overshoot", title: "Recipe: overshoot", description: "Course ch.1: arrive at full speed, dip past the target, settle (frames [impact, dip, rest] default [6,5,5]). Works on any property; from or offset from the current value.", schema: { comp, layer: layer.optional(), layers: layers.optional(), property: z.string().optional(), from: z.any().optional(), offset: z.any().optional().describe("Start = target + offset, e.g. [0, 600] comes up from below."), to: z.any().optional(), start: time.optional(), frames: z.array(z.number()).optional(), overshoot: z.number().optional().describe("Fraction past the target, default 0.12"), startInfluence: z.number().optional(), simple: z.boolean().optional(), staggerFrames: stagger, clear: z.boolean().optional() }, command: "recipe_overshoot" },
  { name: "recipe_smear", title: "Recipe: path smear", description: "Course ch.1: animates every path on a shape layer: squashed off to one side, a long thin whip, then the letter. Works on letters with several paths (R, O).", schema: { comp, layer: layer.optional(), layers: layers.optional(), start: time.optional(), frames: z.array(z.number()).optional().describe("[to whip, to final], default [3,6]"), direction: vec.optional().describe("Travel direction, default [0,-1] = upwards"), distance: z.number().optional(), stretch: z.number().optional(), thin: z.number().optional(), squash: z.number().optional(), staggerFrames: stagger }, command: "recipe_smear" },
  { name: "recipe_jump_tilt", title: "Recipe: null jump & tilt", description: "Course ch.1 step 7: a parent null jumps up a little and tilts 3-4 degrees, long hang, slams back. Tilt leads the landing.", schema: { comp, layer, start: time.optional(), frames: z.array(z.number()).optional(), height: z.number().optional(), tilt: z.number().optional(), tiltLeadFrames: z.number().optional() }, command: "recipe_jump_tilt" },
  { name: "recipe_bounce", title: "Recipe: bounce", description: "Course ch.2: drop in and bounce with lower apexes, gravity easing, squash & stretch on each impact (anchor moved to bottom).", schema: { comp, layer, start: time.optional(), dropHeight: z.number().optional(), dropFrames: z.number().optional(), bounces: z.number().int().optional(), decay: z.number().optional(), gapFrames: z.number().optional(), squash: z.boolean().optional(), squashAmount: z.number().optional(), anchorBottom: z.boolean().optional() }, command: "recipe_bounce" },
  { name: "recipe_squash_stretch", title: "Recipe: squash & stretch", description: "Course ch.2 step 7: on landing, stretch taller/thinner, squash, settle to 100 (anchor at bottom).", schema: { comp, layer, at: time.optional(), amount: z.number().optional(), frames: z.array(z.number()).optional(), anchor: z.string().optional(), anchorBottom: z.boolean().optional(), clear: z.boolean().optional() }, command: "recipe_squash_stretch" },
  { name: "recipe_pop_spin", title: "Recipe: pop & spin", description: "Course ch.4: scale from 0 with a full turn, fast to slow, staggered across letters.", schema: { comp, layer: layer.optional(), layers: layers.optional(), start: time.optional(), durationFrames: z.number().optional(), turns: z.number().optional(), fromScale: z.number().optional(), staggerFrames: stagger }, command: "recipe_pop_spin" },
  { name: "recipe_flip_3d", title: "Recipe: 3D flip in", description: "Course ch.5: 3D letters rock in on Orientation from ~90 degrees, past zero, 5 degree settle, staggered.", schema: { comp, layer: layer.optional(), layers: layers.optional(), axis: z.enum(["x", "y", "z"]).optional(), start: time.optional(), fromAngle: z.number().optional(), overshoot: z.number().optional(), settle: z.number().optional(), frames: z.array(z.number()).optional(), staggerFrames: stagger, anchorBottom: z.boolean().optional() }, command: "recipe_flip_3d" },
  { name: "recipe_wiggle_controller", title: "Recipe: shared wiggle", description: "Course ch.4: one controller with frequency/intensity sliders (keyed from busy to calm) drives wiggle() on many layers.", schema: { comp, layers, property: z.string().optional(), name: z.string().optional(), start: time.optional(), end: time.optional(), startFrequency: z.number().optional(), startIntensity: z.number().optional(), endFrequency: z.number().optional(), endIntensity: z.number().optional() }, command: "recipe_wiggle_controller" },
  { name: "recipe_roughen_reveal", title: "Recipe: roughen edges", description: "Course ch.3: Roughen Edges (Roughen, Border ~50, Fractal Influence 1) with Evolution driven by time*500.", schema: { comp, layer, border: z.number().optional(), edgeSharpness: z.number().optional(), scale: z.number().optional(), complexity: z.number().optional(), evolutionSpeed: z.number().optional() }, command: "recipe_roughen_reveal" },
  { name: "recipe_venetian_blinds", title: "Recipe: venetian blinds", description: "Course ch.4: adjustment layer with Venetian Blinds at 45 degrees, completion 100 -> 50 over 1 s.", schema: { comp, start: time.optional(), duration: z.number().optional(), from: z.number().optional(), to: z.number().optional(), direction: z.number().optional(), width: z.number().optional(), name: z.string().optional(), above: layerRef.optional() }, command: "recipe_venetian_blinds" },
  { name: "recipe_warp_pop", title: "Recipe: warp logo pop", description: "Course ch.5: logo scales 0 -> overshoot -> 100 while Warp (Inflate by default) bends -15, +30, -10, 0.", schema: { comp, layer, start: time.optional(), overshootScale: z.number().optional(), style: z.number().int().optional().describe("Warp Style index: 5 Bulge, 13 Inflate") }, command: "recipe_warp_pop" },
  { name: "recipe_noise_texture", title: "Recipe: noise & displace", description: "Course ch.5: top adjustment layer with Noise (~10) and fine Turbulent Displace (Amount 30-40, Size small, Complexity max).", schema: { comp, name: z.string().optional(), noise: z.number().optional(), amount: z.number().optional(), size: z.number().optional(), disabledWhileWorking: z.boolean().optional() }, command: "recipe_noise_texture" },

  // ------------------------------------------------------------------ output
  { name: "snapshot_frame", title: "Look at a frame", description: "Render one frame of a comp to PNG and return the image so you can check your work.", schema: { comp, at: time.optional() }, command: "snapshot_frame", special: "snapshot" },
  { name: "render", title: "Render", description: "Add to Render Queue and render to outputPath (templates optional, e.g. outputModuleTemplate 'H.264 - Match Render Settings - 15 Mbps'). queueOnly just queues it.", schema: { comp, outputPath: z.string(), renderSettingsTemplate: z.string().optional(), outputModuleTemplate: z.string().optional(), workAreaOnly: z.boolean().optional(), queueOnly: z.boolean().optional() }, command: "render", timeoutMs: 3600000 },
  { name: "undo", title: "Undo", description: "Edit > Undo (each tool call is one undo step).", schema: { steps: z.number().int().optional() }, command: "undo" },
  { name: "run_jsx", title: "Run ExtendScript", description: "Escape hatch: run raw ExtendScript (ES3) in After Effects; the value of the last expression is returned. Use for anything the other tools do not cover.", schema: { code: z.string() }, command: "run_jsx", timeoutMs: 300000 },
];
