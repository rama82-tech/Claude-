# Strata scene format

A scene is one JSON file. Strata renders its `main` composition to video.
Read this once, write a scene, then **validate → preview → fix → render**.

```jsonc
{
  "version": 1,
  "main": "main",
  "assets": {                                   // paths are relative to the scene file
    "logo":  { "type": "image", "src": "logo.png" },
    "clip":  { "type": "video", "src": "clip.mp4" },
    "inter": { "type": "font",  "src": "Inter-Bold.ttf", "family": "Inter", "weight": 700 },
    "robot": { "type": "model", "src": "robot.glb" },              // for 3D layers
    "night": { "type": "hdr", "src": "night_1k.hdr" },             // 3D environment lighting
    "split": { "type": "effect", "src": "plugins/rgb-split.json" } // an effect plugin (see Plugins)
  },
  "compositions": {
    "main": {
      "width": 1920, "height": 1080, "fps": 30,
      "duration": 90,                           // frames
      "background": "#0b0d17",                  // optional; omitted = transparent
      "motionBlur": { "samples": 8, "shutter": 180 }, // optional: blur moving layers
      "layers": [ /* index 0 is the TOP layer */ ]
    }
  },
  "bitDepth": 16                                // optional: 8 (default) or 16 bits per channel, see 16-bit colour
}
```

## Time
- Everything is in **frames**. `duration: 90` at 30 fps is 3 s.
- `in` / `out`: comp frames where the layer is visible; `out` is exclusive. Default: whole comp.
- `startOffset`: comp frame where the layer's own time 0 is. **Keyframe `t` values are layer time**,
  so shifting `startOffset` slides a layer's whole animation. A precomp or video starts playing at `startOffset`.

## Motion blur
Without motion blur every frame is perfectly sharp, so fast moves look like they jump. Add
`"motionBlur": { "samples": 8, "shutter": 180 }` to a composition and every moving layer is rendered at `samples`
moments inside the shutter and blended. `shutter` is in degrees: 180 blurs over half a frame of motion (film look),
360 over a whole frame. Use more samples (12–16) for very fast moves. Layers that don't change over time are drawn once,
so blur costs time only where things move. A layer opts out with `"motionBlur": false`, for flickering textures like
film grain or anything that should stay crisp. A precomp layer that moves blurs its contents too.
Rendering takes up to `samples` times longer, so preview without it and turn it on for the final render.

## Animatable values
Any property marked *(anim)* takes either a constant or keyframes:

```json
{ "keyframes": [ { "t": 0, "v": [960, 1200], "ease": "easeOut" }, { "t": 20, "v": [960, 540] } ] }
```
- `t` must strictly increase. All `v` must have the same shape.
- `ease` is the curve **leaving** that keyframe: `linear` (default), `hold`, `easeIn`, `easeOut`,
  `easeInOut`, or a cubic-bezier array `[x1, y1, x2, y2]` (`[0.34, 1.56, 0.64, 1]` overshoots).
- Numbers, number arrays and hex colors (`#rgb`, `#rrggbb`, `#rrggbbaa`) interpolate; strings hold.
- Before the first key the first value applies; after the last key the last value applies.
- Or a formula: `{ "expr": "...", "value": ... }` or `{ "expr": "...", "keyframes": [...] }`. See Expressions.

## Expressions
Any *(anim)* property can be computed by a short formula instead of (or on top of) keyframes:

```json
"position": { "expr": "wiggle(2, 25)", "value": [960, 540] }
"rotation": { "expr": "loopOut('pingpong')", "keyframes": [ { "t": 0, "v": -10 }, { "t": 15, "v": 10 } ] }
"text":     { "expr": "fixed(easeOut(time, 0, 2, 0, 12840), 0) + ' renders'" }
"opacity":  { "expr": "layer('title').opacity * 0.5" }
```
The formula's last line is the result. `let x = ...` (or `x = ...`) lines define names; `//` comments are allowed.
Operators: `+ - * / %`, comparisons, `&& || !`, `a ? b : c`, `[x, y]` arrays and `v[0]` indexing. Arithmetic works on
vectors (`[1, 2] * 3`, `value + [0, 10]`), and `+` with a string joins text. It is not JavaScript: only the names
below exist, and the same frame always gives the same result.

| name | meaning |
|---|---|
| `value` | the property's keyframed (or `value`) result at this time |
| `time`, `frame` | composition time in seconds / frames (fractional while motion blur samples) |
| `layerTime`, `inPoint`, `outPoint`, `index`, `fps` | this layer's time (s), in/out points (s), position in the stack (0 = top), frame rate |
| `comp.width`, `.height`, `.fps`, `.duration` (s), `.frames` | the composition |
| `layer("id")` or `layer(2)` | another layer in this composition: `.position .scale .rotation .opacity .anchor .parent .index .inPoint .outPoint` and `.prop("path")` for anything, e.g. `.prop("effects.0.radius")`, `.prop("fontSize")`; `thisLayer` is this one |
| `layer("id").toComp([x, y])` | where a point of that layer's own space lands in comp pixels now, through all its parents (e.g. `layer('track1').toComp([0, 0])` follows a tracked point) |
| `wiggle(freq, amp, octaves=1, ampMult=0.5)` | `value` plus smooth random motion, `freq` times a second, up to ±`amp`, per component |
| `loopOut(type='cycle', numKeys=0)`, `loopIn(...)` | repeat the keyframes after the last (before the first) key; types `cycle`, `pingpong`, `offset`, `continue` |
| `valueAtTime(seconds)` | the keyframed value at another time (e.g. `valueAtTime(time - 0.2)` for a delay) |
| `linear(t, tMin, tMax, a, b)`, `ease(...)`, `easeIn(...)`, `easeOut(...)` | map `t` from `tMin..tMax` to `a..b` (numbers, vectors, hex colors), clamped; also `(t, a, b)` with t in 0..1 |
| `random()`, `random(max)`, `random(min, max)` | seeded; a new value every frame; vectors allowed (`random([1920, 1080])`) |
| `noise(x)` | smooth noise in −1..1 |
| `sin cos tan asin acos atan atan2 sqrt abs floor ceil round(x, digits) min max pow exp log sign hypot PI E`, `clamp(x, lo, hi)`, `mix(a, b, t)` | math (also as `Math.sin` etc.); `floor`, `round`, `abs`, `clamp` work per component |
| `length(v)`, `length(a, b)`, `normalize(v)`, `dot(a, b)` | vectors |
| `hsl(h, s, l, a=1)`, `rgb(r, g, b, a=1)` | colors as hex (`h` in degrees, `s`, `l` in %) |
| `fixed(x, digits)`, `pad(x, width, char='0')`, `String(x)`, `Number(s)`, `.toFixed() .padStart() .toUpperCase() .slice() .length` | text |

Errors name the property, e.g. `compositions.main.layers[1].transform.position.expr: unknown name "positon" at 6`.
Syntax and names are checked by `strata validate`; a wrong type (adding a number to a color) fails at render time.
Text from an expression changes on whole frames (motion blur never mixes two strings).

## Text animators
A `text` layer's `animators` animate each character, word or line on its own. An animator has **properties** (how
far the selected units move, turn, fade...) and a **selector** (how strongly each unit is selected, 0–1):

```json
"animators": [
  { "stagger": { "from": 0, "duration": 16, "delay": 2 }, "position": [0, 60], "opacity": 0 }
]
```
That is a classic "letters rise in one by one": each letter starts 60 px lower and invisible, then eases to normal
over 16 frames, each 2 frames after the previous one.

| field | default | notes |
|---|---|---|
| `based` | `chars` | `chars` (spaces skipped), `words` or `lines` |
| `stagger` | — | time-based selector: `from` (layer frame, 0), `duration` (frames, required), `delay` (frames between units, 2), `order` (`forward` `reverse` `center` `edges` `random`), `seed`, `ease` (per unit, `easeOut`), `direction` (`in`: start applied, end normal; `out`: the reverse, for exits) |
| `range` | — | range selector: `start`, `end`, `offset` *(anim, % of the units)*, `shape` (`square` `rampUp` `rampDown` `triangle` `round` `smooth`), `order` (`forward` `reverse` `random`), `seed`. Animate `offset` to sweep across the text |
| (neither) | | every unit fully selected; use `amount` to fade the whole animator in or out |
| `amount` *(anim)* | `100` | percent strength of this animator |
| `position` *(anim)* | — | px offset at full selection |
| `scale` *(anim)* | — | percent at full selection (`[0, 0]` = shrunk away), around each letter's center |
| `rotation` *(anim)* | — | degrees at full selection |
| `opacity` *(anim)* | — | 0–100 at full selection |
| `color` *(anim)* | — | fill color at full selection (blended) |
| `tracking` *(anim)* | — | extra px after each selected unit (later letters move along) |
| `blur` *(anim)* | — | px of blur at full selection |

Several animators combine: offsets and rotations add, scales and opacities multiply, colors blend in order.
Recipes: pop in (`scale: [0,0]`, `opacity: 0`, ease `[0.34, 1.56, 0.64, 1]`); blur in by word (`based: "words"`,
`blur: 14`, `opacity: 0`); exit (`direction: "out"`, `position: [0, -40]`, `opacity: 0`, `from` near the end);
highlight sweep (`range` with `start: 0, end: 25, shape: "smooth"` and `offset` animated −25 → 100, plus `color`).

## Layers (common fields)
| field | default | notes |
|---|---|---|
| `id` | required | unique in its composition |
| `type` | required | `solid` `shape` `text` `image` `video` `precomp` `null` |
| `in`, `out`, `startOffset` | `0`, duration, `0` | see Time |
| `parent` | — | id of a layer in the same comp; inherits its transform (not its opacity) |
| `visible` | `true` | |
| `transform.anchor` *(anim)* | center of content for solid/image/video/precomp; `[0,0]` otherwise | layer-space point that sits at `position` and that rotation/scale pivot around |
| `transform.position` *(anim)* | comp center | comp pixels (or parent space) |
| `transform.scale` *(anim)* | `[100, 100]` | percent |
| `transform.rotation` *(anim)* | `0` | degrees, clockwise |
| `transform.opacity` *(anim)* | `100` | 0–100 |
| `transform.motionPath` | — | `{ d, progress (anim, 0–100), orient }`: the layer rides SVG path `d` (comp pixels, or parent space) instead of `position`; see [Motion paths and tilt](#motion-paths-and-tilt) |
| `transform.rotationX` / `rotationY` *(anim)* | `0` | degrees: tilt the flat layer in 3D about its anchor (X: top edge goes away; Y: right edge goes away) |
| `transform.perspective` *(anim)* | 1.39 × comp width | eye distance in pixels for the tilt; smaller is stronger |
| `blendMode` | `normal` | `multiply screen overlay darken lighten colorDodge colorBurn hardLight softLight difference exclusion hue saturation color luminosity add` |
| `effects` | `[]` | applied in order, see Effects |
| `masks` | `[]` | see Masks |
| `matte` | — | `{ "layer": "<id>", "mode": "alpha" \| "alphaInverted" \| "luma" \| "lumaInverted" }` |

## Layer types
- **`solid`** — `color` *(anim, or a [gradient](#gradients))*, `size` (default comp size). Content box `[0,0]–size`.
- **`shape`** — drawn centered on the layer origin.
  - `shape`: `{ "kind": "rect" | "ellipse" | "path" | "star" | "polygon", "size": [w,h] (anim), "radius": n (anim, rect corners), "d": "<SVG path>" (for path) }`;
    stars and polygons, round corners, wiggle and cutting are in [Shape tools](#shape-tools).
  - `fill` *(anim)* color or [gradient](#gradients); `stroke`: `{ color (anim, or a gradient), width (anim, default 2), trimStart, trimEnd (anim, 0–100 % of length), cap, join, dash, dashOffset }`.
    Animate `trimEnd` 0→100 to "draw on" a line.
  - `repeat`: copies of the shape, see [Shape tools](#shape-tools).
- **`text`** — `text` (`\n` for new lines), `fontFamily` (default `sans-serif`; use a `font` asset's family for custom fonts),
  `fontSize` *(anim, 64)*, `fontWeight` (400), `fontStyle`, `color` *(anim, white; or a gradient)*, `align` (`center` | `left` | `right`),
  `tracking` *(anim, px between letters)*, `lineHeight` (1.2 × size), `reveal` *(anim, 0–100 % of characters: typewriter)*,
  `stroke` `{ color, width }`, `animators` (per-letter/word/line animation, see [Text animators](#text-animators)).
  The text block is vertically centered on the origin; `align` sets which edge sits at x = 0.
- **`image`** — `asset`. Content box is the image's pixel size.
- **`video`** — `asset`, `loop` (default false; otherwise holds the last frame), `timeRemap` (see [Time remapping](#time-remapping)). No audio.
- **`precomp`** — `composition`: id of another composition, rendered as one layer (nesting, reuse, grouping); `timeRemap` retimes it.
  Its time runs from the layer's `startOffset`; it is converted when fps differs.
- **`null`** — invisible; use as a `parent` to move a group of layers together.
- **`scene3d`** — a real 3D scene (see [3D layers](#3d-layers)), rendered to a `size` box (default comp size, anchor
  auto-centered) and then treated like any other layer: transform, opacity, effects, masks, mattes and blend modes all apply.

## Gradients
Wherever a fill or stroke takes a colour (shape `fill` and `stroke.color`, solid `color`, text `color` and
`stroke.color`), it also takes a gradient:

```json
"fill": {
  "gradient": "linear",
  "start": [-200, 0], "end": [200, 0],
  "stops": [{ "at": 0, "color": "#f0b36a" }, { "at": 55, "color": "#d97757" }, { "at": 100, "color": "#5b3cc4" }]
}
```

- `gradient`: `linear` or `radial`.
- `stops`: two or more `{ at, color }`; `at` is 0–100 % along the gradient. Both animate, and colours with alpha
  (`#rrggbbaa`) fade to transparent.
- Linear: `start` and `end` *(anim)*, where the first and last stops sit. Radial: `center` and `radius` *(anim)*.
  Points are in layer space, the same space as the layer's content (a shape is centred on its origin, a solid's box
  starts at `[0,0]`). Left out, they span the layer's own box: left edge to right edge through the middle, or from
  the centre out to half the longer side.
- A gradient moves with its layer. To slide light across a fixed shape, animate `start` and `end`, or a stop's `at`.
- Text animators that recolour letters (`color`) blend every stop toward their colour.
- Lottie export carries gradient fills and strokes (baked to a key per frame when stops animate); text in Lottie
  has one colour, so it takes the first stop, with a warning.

## Morphing paths
Keyframe a path shape's `d` and it morphs from key to key, with each key's easing. Draw the keys as the same path
with its points dragged (the same commands, in the same order) and each point moves straight to its partner: that is
how a smear works (the letter squashed off screen, then a long thin whip, then the letter, keys 3 and 6 frames apart).
Keys with different points also morph: a key with fewer points gets its longest segments split, a key with fewer
subpaths (an O into an I) grows the missing one from a point, and the start point and direction are chosen to line
the shapes up. Lottie export carries morphs. A path from an expression does not morph (it changes per frame).

## Motion paths and tilt
A layer with `transform.motionPath` follows a drawn path: `d` is SVG path data in the same space as `position`
(comp pixels, or the parent's space), and `progress` is how far along it the layer is, 0 to 100 percent of its
length, so the layer moves at an even speed along the curve and easing comes from `progress`'s keys. `orient: true`
turns the layer with the path (its `rotation` is added on top). Set either `position` or `motionPath`, not both.
Expressions see the point on the path: `layer('car').position`. Lottie export bakes the path into one position (and
rotation) key per frame.

```json
"transform": { "motionPath": { "d": "M100,900 C500,200 1400,200 1820,900", "orient": true,
  "progress": { "keyframes": [ { "t": 0, "v": 0, "ease": "easeInOut" }, { "t": 45, "v": 100 } ] } } }
```

`rotationX` and `rotationY` tilt a flat layer in 3D, about its anchor, seen in perspective: a card flip
(`rotationY` 0 to 180 shows it mirrored from behind), letters falling forward onto a floor (`rotationX` with the anchor
at the letter's foot), or a slab hinged open. The tilt is drawn before masks and effects, works with puppet pins, and
needs no camera; for real depth between layers use a [3D layer](#3d-layers). Lottie export warns that tilt is not
exported.

## Text to shapes and sequencing
- `strata text-to-shapes scene.json --layer <text id>` (MCP `text_to_shapes`, Studio "Create shapes from text")
  turns a text layer into one shape layer per letter, outlined from the font asset of its family (so the family
  needs a `font` asset), exactly where the text was drawn. The text layer becomes a null in its place that the
  letters are parented to, so a hop or tilt on the null moves the whole word. Letters are named `<id>-<letter>`,
  in reading order from the top of the stack; each one's anchor is its own centre (`transform.position` is where it
  sits in the word, `shape.d` is drawn around 0,0). Text animators and the typewriter reveal are not carried over.
- `strata sequence scene.json --children <id> --step 3` (or `--layers a,b,c`; MCP `sequence_layers`; Studio
  "Sequence children" on the parent) starts layers one after another, `step` frames apart, from where the first
  starts (`--from N`), or last first (`--reverse`). Each layer moves whole: its `in` and `startOffset` shift, so its
  keyframes come along; `out` stays.

## Shape tools
All on `shape` layers. The order is fixed: the outline is built, cut, its corners rounded, then wiggled; the stroke
is trimmed, then dashed; then the whole shape is repeated.

| Field | What it does |
|---|---|
| `shape.kind: "star"` | `points` *(anim, 5)*, `outerRadius` *(anim, 50)*, `innerRadius` *(anim, 40 % of outer)*, `roundness`, `innerRoundness` *(anim, 0–100)*. First point straight up |
| `shape.kind: "polygon"` | `points` *(anim, 6; corners, at least 3)*, `outerRadius` *(anim, 50)*, `roundness` *(anim, 0–100)* |
| `shape.roundCorners` | *(anim)* px: every sharp corner becomes a curve starting up to that far along each side. Curves already in the outline are kept |
| `shape.wiggle` | `{ amount (anim, px, 10), speed (anim, per second, 2; 0 holds still), detail (points per 100 px of outline, 6), seed }`: a hand-drawn outline that moves |
| `shape.combine` | `[{ mode, kind, …geometry, position, rotation, scale }]`: each shape in turn is `subtract`ed (default), `add`ed, `intersect`ed or `exclude`d (either but not both). Geometry fields as above; `position` is its centre in the layer. All animatable |
| `stroke.dash` | `[on, off, …]` px, repeating along the stroke; `stroke.dashOffset` *(anim)* slides them (animate it for marching ants) |
| `repeat` | `{ copies (anim), offset (anim), transform: { position, rotation, scale, anchor }, startOpacity, endOpacity }`. Copy *k* is turned by `rotation`×*k* and scaled by `scale`^*k* about `anchor`, then moved by `position`×*k*. The first copy is in front; opacity runs from `startOpacity` to `endOpacity` across the copies |

```json
{ "id": "badge", "type": "shape", "transform": { "position": [960, 540] },
  "shape": { "kind": "star", "points": 12, "outerRadius": 120, "innerRadius": 104, "roundCorners": 6,
             "combine": [{ "mode": "subtract", "kind": "ellipse", "size": [120, 120] }] },
  "fill": "#e8b04a" }
```
A dial's tick marks: a thin rect at `[0, -200]` with `repeat: { copies: 60, transform: { rotation: 6 } }` (copies
turn about the layer origin).

## 3D layers
World units are arbitrary, with y up. Rotations are degrees (XYZ order). Every number, vector and colour below is
*(anim)*, keyed in the layer's time like everything else.

```json
{ "id": "stage", "type": "scene3d",
  "camera": { "position": [0, 1.5, 7], "target": [0, 0.5, 0], "fov": 35, "dof": { "focus": 7, "blur": 10 } },
  "environment": { "preset": "studio", "intensity": 0.8 },
  "background": "#1a0f2e",
  "lights": [ { "type": "directional", "position": [4, 8, 5], "intensity": 2.5, "castShadow": true },
              { "type": "point", "position": [-3, 2, 2], "color": "#ff4f8b", "intensity": 25 } ],
  "objects": [
    { "id": "floor", "geometry": { "type": "plane", "size": [40, 40] }, "material": { "type": "shadow", "opacity": 0.4 }, "rotation": [-90, 0, 0] },
    { "id": "rig", "rotation": { "keyframes": [ { "t": 0, "v": [0, -20, 0], "ease": "easeInOut" }, { "t": 90, "v": [0, 20, 0] } ] } },
    { "id": "cube", "parent": "rig", "position": [0, 0.75, 0],
      "geometry": { "type": "box", "size": [1.5, 1.5, 1.5], "radius": 0.2 },
      "material": { "color": "#ff4f8b", "roughness": 0.35, "clearcoat": 0.6 } },
    { "id": "word", "position": [0, 2.2, 0], "geometry": { "type": "text", "text": "hello", "size": 0.6, "depth": 0.2 },
      "material": { "color": "#ffffff" } } ] }
```

- **`camera`** — `position` ([0,0,10]), `target` (look-at point, [0,0,0]), `fov` (vertical degrees, 35), `roll` (degrees),
  `near`/`far` (not animatable). `dof: { focus, blur }` adds depth of field: `focus` is the sharp distance from the camera,
  `blur` the blur radius in px far behind it (default 8). Animate `focus` for a focus pull.
- **`environment`** — `preset`: `studio` (default: soft studio lighting and reflections, no HDR file needed) or `none`; `intensity`.
  `map`: an `hdr` asset (an equirectangular `.hdr` panorama) that lights the scene and shows in every reflection, in place of
  the preset; `rotation` *(anim, degrees)* turns it. The single biggest step toward a photoreal product: use a panorama of
  the place the shot is set in (e.g. the one a backplate was shot with), so metal and glass reflect the same lights.
- **`background`** — colour behind the 3D scene. Omit it for a transparent background over the layers below.
  Glass only refracts what is inside the 3D scene, so give glass a background (or objects behind it).
- **`exposure`** (1), **`toneMapping`** (`aces` default, `neutral`, `none`), **`fog`** `{ color, near, far }`.
- **`lights`** — `type`: `ambient`, `hemisphere` (`color` sky, `groundColor`), `directional`, `point`, `spot`
  (`angle` degrees, `penumbra` 0–1). Also `color`, `intensity`, `position`, `target`, `distance`, and `castShadow` (soft shadows).
  Point and spot light falls off with distance, so they need intensities like 10–50.
- **`objects`** — each has `id`, `position`, `rotation`, `scale` ([1,1,1]), `parent` (another object's id; omit
  `geometry` for an empty group to parent to), `visible`, `castShadow`/`receiveShadow` (both default true).
  - `geometry.type`: `box` (`size` [x,y,z], `radius` rounded edges), `sphere` (`radius`), `plane` (`size` [w,h]),
    `torus` (`radius`, `tube`, `arc` degrees), `cylinder` (`radiusTop`, `radiusBottom`, `height`; a cone when radiusTop is 0),
    `capsule` (`radius`, `length`), `text` (`text`, `size`, `depth`, `bevel`, `align`, `font`: a font asset id, else a built-in bold sans),
    `svg` (`asset`: an image asset with an .svg file, extruded; `width` in world units, `depth`, `bevel`),
    `model` (`asset`: a `model` asset, a .glb file; keeps its own materials unless you give `material`).
  - `material`: `type` `standard` (default), `physical`, `basic` (unlit flat colour, exact), `shadow` (invisible floor that only
    shows shadows). Fields: `color`, `roughness` (0.5), `metalness` (0), `emissive`, `emissiveIntensity`, `opacity` (0–1),
    glass: `transmission` (0–1), `ior`, `thickness`; `clearcoat`; `map` (an image asset as texture); `wireframe`, `flatShading`.
    Setting a glass or clearcoat field switches to `physical` automatically.
- Recipes: a shadow-catcher floor plus a transparent background drops 3D objects onto 2D layers. A `rig` group that
  rotates slowly gives a turntable. Animate `scale` from [0,0,0] with an overshoot bezier for a pop-in.

## Effects
Sizes are comp pixels.
- `{ "type": "blur", "radius" }`
- `{ "type": "dropShadow", "offset": [8,8], "blur": 8, "color": "#00000099" }`
- `{ "type": "glow", "radius": 12, "color": <optional tint>, "intensity": 1 }`
- `{ "type": "adjust", "brightness": 100, "contrast": 100, "saturation": 100, "hueRotate": 0 }` (percent; 100 = unchanged)
- `{ "type": "fill", "color" }` recolors the layer but keeps its alpha.
- `{ "type": "chromaKey", "color": "#00ff00", "tolerance": 30, "softness": 20, "spill": 50 }` removes a green (or any)
  screen. `tolerance` (0–100) widens what counts as the key color, `softness` feathers the edge, `spill` (0–100) takes the
  key color's cast off what remains (hair, edges); above 50 it also clears colored fringes where a rim light met the screen. Raise `tolerance` until the screen is gone, then `softness` until the
  edge stops looking cut out.
- `{ "type": "lumaKey", "remove": "dark", "threshold": 50, "softness": 10 }` removes dark (or `"light"`) areas, e.g.
  fire or sparks shot on black.
- `{ "type": "noise", "amount": 10, "colored": false }` film grain: each pixel pushed lighter or darker by up to
  `amount` percent, new every frame; `colored` gives each channel its own grain.
- `{ "type": "turbulentDisplace", "amount": 50, "size": 100, "complexity": 1, "evolution": 0 }` pushes the picture
  around by fractal turbulence: `amount` px at most, `size` px per swirl (small = fine ripples), `complexity` 1–10 layers
  of detail. Turning `evolution` (degrees) changes the swirls smoothly; `{ "expr": "time * 360" }` makes them boil.
- `{ "type": "roughenEdges", "border": 8, "sharpness": 1, "size": 30, "complexity": 3, "evolution": 0 }` eats into and
  out of the layer's edges, like torn paper or worn print: `border` px deep, `size` px per bump (small = grit),
  `sharpness` 0–10 from soft to crisp. Animate `evolution` to make the edges crawl.
- `{ "type": "venetianBlinds", "completion": 50, "direction": 0, "width": 20, "feather": 0 }` cuts the layer into
  stripes `width` px apart and cuts away `completion` percent of each (0 none, 100 all); `direction` 0 is horizontal
  stripes, 90 vertical, 45 diagonal. Key `completion` 100 to 0 to wipe a layer on in slats.
- `{ "type": "halftone", "size": 10, "angle": 45, "source": "luma", "color": <optional ink> }` comic dot shading:
  the picture becomes a screen of dots `size` px apart on a grid turned `angle` degrees; each dot covers as much of its
  cell as the picture is dark there (`source: "alpha"`: as solid), merging into solid ink at full black. Dots take the
  picture's own colour, or `color`. On a gradient-filled shape it makes the classic shaded dot ramp.
- `{ "type": "rgbSplit", "offset": [6, 0] }` out-of-register print: red pushed by `offset` px and blue pulled the other
  way, so dark shapes get a red fringe on one side and a blue one on the other. Put it on an adjustment layer over the
  whole picture; key or jitter `offset` on hits.
- `{ "type": "warp", "style": "arc", "bend": 50, "horizontal": true }` bends the layer's content: `arc`, `arcLower`,
  `arcUpper`, `arch`, `bulge` (taller in the middle), `flag`, `wave`, `rise`, `fisheye`, `inflate`, `squeeze`,
  `twist`. `bend` −100..100 sets how far and which way; `horizontal: false` bends along the height. Warp moves the
  picture itself on a mesh (sharp at any bend) before masks and the other effects, whatever its place in the list. Keyed
  `bend` that swings −15, +30, −10, 0 as a layer pops in gives it a rubbery landing.

- `{ "type": "plugin", "plugin": "<asset id>", "params": { ... } }` runs an effect plugin (see Plugins).

Keys run on the GPU. Put them first in the list, before blur or glow.

Every parameter is *(anim)*, except `colored`, `style` and `horizontal`.

### Adjustment layers
`"adjustment": true` on a layer runs its effects over everything below it in the stack, instead of over its own
picture. The layer's content (a solid the size of the comp covers everything; a smaller shape or a mask limits the
area), its opacity and its matte say where, and how strongly, the result replaces what is below. Layers above it are not
touched. Typical: a full-frame solid with `noise` and `turbulentDisplace` over a finished poster, or `adjust` to grade
one area. Its own colour never shows. (Warp is ignored on an adjustment layer.)

### Posterize time (on twos)
`"posterizeTime": 12` on a composition makes every layer animate at 12 new pictures a second and hold each one in
between, the hand-drawn "on twos" look (at 24 fps; use 15 at 30 fps). A layer's own `posterizeTime` overrides it, and
`0` puts that layer back on every frame: mix them, as animators do, with big moves and impacts on ones and the rest on
twos. Held layers get no motion blur. Each layer counts its steps from its own start, so sequenced letters each hit
their first pose exactly.

### Time remapping
`"timeRemap"` on a `precomp` or `video` layer says which second of the source shows at each layer frame, replacing the
natural timing: keys from `{t: 0, v: 0}` to `{t: 30, v: 2}` play two seconds in one (at 30 fps), a constant freezes
a frame, falling values play it backwards. With `"expr": "loopOut()"` the keyed stretch repeats for as long as the
layer lasts, e.g. three texture stills keyed over 9 frames, looping:
`"timeRemap": { "keyframes": [ { "t": 0, "v": 0 }, { "t": 9, "v": 0.3 } ], "expr": "loopOut()" }`.
Lottie export carries it on precomps.

## Puppet pins
Bends any layer (shape, text, image, video, precomp; not `null`) like a sheet of rubber. Pins stick into the layer at
`at` (layer pixels, the same space as `anchor`); move a pin with its `position` and the layer around it follows, stiff
near the pins and smooth between them.
```json
"puppet": {
  "pins": [
    { "id": "tail", "at": [-300, 0] },
    { "id": "mid",  "at": [0, 0], "position": { "expr": "[0, 30 * sin(time * 4)]" } },
    { "id": "head", "at": [300, 0], "position": { "keyframes": [{ "t": 0, "v": [300, 0] }, { "t": 30, "v": [300, -80] }] } }
  ],
  "mesh": 16, "rigidity": 1
}
```
- `position` *(anim)* defaults to `at` (the pin stays put). One pin only moves the layer; two or more bend it.
- `mesh` is the grid cell size in pixels (smaller = smoother bends, slower). `rigidity` 0.5–4: higher keeps shapes
  stiffer between pins.
- Pins that hold still keep their part of the layer in place: pin the feet, move the hand.
- The puppet bends the layer's content before effects and masks; the layer's transform then applies as usual.

## Motion tracking
`strata track scene.json --layer plate --at 412,230` follows a point of a video layer through the clip and writes a
`null` layer (`track1`, or `--name`) whose position follows that point. The null is parented to the video, so its
path stays right however the video is placed, scaled or rotated. Attach anything to it with an expression:
```json
"position": { "expr": "layer('track1').toComp([0, 0])" }
```
- `--at x,y` is in the video's own pixels on the first tracked frame. Pick a corner, a mark or a crossing of edges: a
  flat area or a plain straight edge has nothing to follow, and tracking refuses it.
- `--from` / `--to` (layer frames; default the whole clip), `--patch` (size of the patch it matches, 31 px) and
  `--search` (how far the point may move per frame, 40 px). Raise `--search` for fast motion and `--patch` for blurry
  footage.
- The tracker follows a target that turns, and corrects itself against the first frame, so long clips do not drift.
  It prefers staying close to where the point was heading, so a look-alike nearby (another lens, another bolt) does
  not take over when the target is briefly hidden by glare.
  It warns when a match was weak (something passed in front, the target left the frame).
- Run it again with the same `--name` to replace the path (e.g. after changing `--at`).
- To stabilize instead, pin the tracked point to one spot: give the video layer
  `"anchor": { "expr": "layer('track1').position" }` and a fixed `position`. (The null's position is in the video's own
  pixels, which is what `anchor` uses.)

Agents use the `track_point` MCP tool; the studio has "Track a point…" on video layers.

## AI mattes
`strata matte scene.json --layer plate --at 410,260` selects the object under the point (AI object selection: you
point at it, the model works out its outline) and follows it through the clip. It writes a greyscale matte video next
to the scene (`plate-matte1.mp4`, white = the object) and adds it as a hidden video layer `matte1` (or `--name`), with
the same timing and transform as the video. Use it like any track matte:
```json
{ "id": "glow", "type": "solid", "color": "#2de0c8", "matte": { "layer": "matte1", "mode": "luma" } }
```
`"luma"` keeps only the object, `"lumaInverted"` cuts it out. `--cutout keep|remove` sets that on the video layer itself.
- `--at x,y` is a point on the object in the video's own pixels on the first frame (`--from`, default the layer start).
- Refine the selection with more points: `--add x,y` takes in a part it missed (a shadow, a handle), `--remove x,y`
  takes out something it took in wrongly. They are repeatable, and they move with the object. Each refinement stays
  close to what it took in on the first frame, so a point on a dark shadow cannot spread over a dark floor.
- `--choke px` shrinks the matte (negative grows it, e.g. `--choke=-4` to cover motion blur); `--feather px` softens
  its edge (default 2); `--threshold` (0–1, default 0.5) sets how sure the model must be.
- The object is followed by point-tracking the click; where the click has no detail to track, by the middle of the last
  frame's matte. If the selection suddenly halves or grows by half (the model latched onto something else), that frame
  keeps the previous shape, moved with the object, and the command lists those frames. Check them.
- Run it again with the same `--name` to redo a matte.
- The model is MediaPipe's interactive segmenter (Apache-2.0, about 6 MB). It runs in the render browser and downloads
  once to `~/.cache/strata/models` (or `$STRATA_MODELS`).

## Content-aware fill
`strata fill scene.json --layer plate` removes what the layer's AI matte covers from every frame (`--matte <layer>`
names another greyscale video layer, white = remove). It writes `plate-clean.mp4`, adds it as the layer `plate-clean`
just above the original (same timing and transform) and hides the original.
- Every hidden pixel is taken from the nearest frame that shows the background there. The camera's movement between
  frames is measured from the background to 1/16 px and refined around the hole, so pans and handheld drift line up.
- What no frame ever shows (an object that never moves on a locked-off shot) is made up from its surroundings: a
  smooth blend that works for small holes and plain backgrounds. The command says how much was made up.
- `--grow px` (default 4) widens the hole to take in soft edges and motion blur; `--feather px` (default 3) blends
  the fill into the original.
- At most 900 frames per run, and videos larger than 1280 px are filled at that size and scaled back up. Split long
  clips. Strong parallax (near and far objects moving differently) or changing light can leave seams, so check the
  clean plate.

Agents use the `matte_object` and `fill_object` MCP tools; the studio has "Select an object…" and "Remove object" on
video layers.

## Masks
Masks cut the layer in layer space:
```json
"masks": [{ "path": { "kind": "rect", "size": [760, 150], "position": [380, 75] }, "mode": "add", "feather": 0 }]
```
- `path`: an SVG path string *(anim, holds)*, or `{ kind: rect|ellipse, size (anim), position (anim, center; default content center), radius }`.
- `mode`: `add` (default), `subtract`, `intersect`. Also `feather` *(anim px)*, `opacity` *(anim)*, `inverted`.
- To wipe a layer on, animate the mask's `position` or `size`.

## Track mattes
`"matte": { "layer": "box", "mode": "alpha" }` shows the layer only where layer `box` is opaque.
Luma modes use the matte's brightness. The matte source layer is **hidden automatically**, and it may have its
own animation, effects and parent. Typical use: text sliding up from behind an invisible edge.

## Plugins
A plugin is a new effect written as a small GPU shader in a JSON file. Add it as an asset of type `effect`, then use
it like any effect. Strata ships three in `plugins/`:
- `rgb-split.json`: `amount` (px), `angle` (degrees). A colour-fringe glitch.
- `scanlines.json`: `spacing` (px), `strength` (0–1), `speed` (px/s). Moving CRT lines.
- `halftone.json`: `size` (px), `angle`, `ink`, `paper`, `mode` (`"ink on paper"` or `"keep colors"`). Print dots.
- `print.json`: `paper`, `grain`, `speckle`, `folds`, `wear` (0–1), `boil` (changes per second; 0 = fixed). Makes the
  whole design look printed: paper fibres, ink that did not take, fold lines, worn edges. Put the design in a precomp and
  give the precomp layer this effect.

```jsonc
"assets": { "split": { "type": "effect", "src": "plugins/rgb-split.json" } },
// on a layer:
"effects": [ { "type": "plugin", "plugin": "split", "params": { "amount": 12, "angle": { "expr": "wiggle(2, 30)", "value": 0 } } } ]
```

Every param is *(anim)*: keyframes and expressions work. Params you leave out take the plugin's default. `validate`
checks names, types, ranges and choices against the plugin file.

Writing one:
```json
{
  "name": "Tint",
  "description": "Mixes the layer toward a colour.",
  "params": {
    "color":  { "type": "color",  "default": "#ff00ff" },
    "amount": { "type": "number", "default": 0.5, "min": 0, "max": 1 }
  },
  "shader": "vec4 effect(vec2 uv) { vec4 c = pixel(uv); return vec4(mix(c.rgb, color.rgb, amount), c.a); }"
}
```
- The shader is GLSL ES 3.0 and must define `vec4 effect(vec2 uv)`. `uv` runs 0–1 with (0,0) at the **top left**.
  Return straight (not premultiplied) colour.
- Available: `pixel(vec2 uv)` reads the layer (straight colour), `resolution` (vec2, px), `time` (seconds), `scale`
  (render scale; multiply pixel sizes by it so previews match), and each param as a uniform of the same name.
- Param types: `number` → `float` (`min`, `max`), `color` → `vec4` (0–1), `vec2` → `vec2`, `choice` → `float` index
  into `options`. Names must be valid GLSL identifiers and not clash with the built-ins.
- No JavaScript runs: a plugin can only change pixels. A compile error is reported as `plugin "<id>": <log>`.

Photo looks (each also works on video and 3D layers):
- `film.json`: `stock` (`"warm 400"`, `"cool 800"`, `"faded"`), `grain`, `halation` (red glow around highlights), `fade`
  (lifted blacks), `vignette`, `leak` (a drifting light leak). Grain changes every frame.
- `flash.json`: direct on-camera flash. `center` (vec2, 0–1 from top left: where the flash hits), `power`, `falloff`
  (how dark the background gets), `pop` (contrast, saturation, sharpness), `warmth` (−1..1).
- `cinematic.json`: `grade` (teal shadows, warm highlights; skin is protected), `contrast`, `aspect` (letterbox bars,
  e.g. 2.39; 0 = none), `streaks` (blue anamorphic flares from bright lights), `vignette`.
- `mono-grid.json`: hard black and white with `invert` (1 = negative; keyframe it to flip), `contrast`, `glow`, and a
  technical grid of lines, crosses and dots (`grid` spacing px, `lines` opacity).

## Restyle a photo
`strata restyle photo.jpg --look film -o photo-film.jpg` applies looks to one photo at its own size, like a filter.
Chain looks with commas (`--look flash,film`, applied in order). Settings: `--set grain=0.3`, or with several looks
`--set film.grain=0.3`. Any plugin works as a look: a shipped name or a path to a plugin file. `--frame N` picks the
grain pattern. Output: `.png`, `.jpg` or `.webp`.

## Photoshop import
`strata import-psd poster.psd -o poster.json [--fps 30] [--duration 90]` turns a layered PSD into a scene you can animate:
- Each pixel layer becomes an `image` layer (trimmed to its pixels, saved as PNG in `poster-layers/`), placed where it
  was. Layer ids come from the layer names.
- Groups become `null` layers that parent their children, so moving the group moves its contents. Group opacity is
  folded into the children.
- Text layers stay **editable** `text` layers: content, font family and weight, size, colour, leading, alignment.
  Install or add the font as an asset if it is not on the system.
- Opacity, hidden layers, blend modes and the drop-shadow layer style carry over.
- Adjustment layers, layer masks and other layer styles are skipped with a warning. Flatten them in Photoshop first
  if they matter.

## Lottie export
`strata export-lottie scene.json [-o scene.lottie.json]` writes a Lottie (bodymovin) file for the web and apps.
Exported: solids, shapes (rect, ellipse, path, star, polygon, trim, stroke, dashes, fill, gradients, round corners,
repeat; cut and wiggled outlines as their worked-out paths), images (embedded), precomps, text, nulls,
parenting, masks, track mattes, blend modes, all keyframes with their easing and holds. Expressions are baked into one
keyframe per frame. Not exported, each with a warning: effects and plugins, adjustment layers, puppet pins, 3D tilt, 3D and video layers, motion
blur, text animators (text shows in its final state), mask feather and the comp background. Check the warnings and
keep the parts that must survive in Lottie to the supported list.

## Templates
A scene can declare **controls**, named values that a user or agent fills in at render time. This turns one scene
into a reusable motion graphics template:
```json
"controls": {
  "title":  { "type": "text",   "default": "LAUNCH DAY", "label": "Title" },
  "accent": { "type": "color",  "default": "#2de0c8" },
  "size":   { "type": "number", "default": 72, "min": 24, "max": 140 },
  "logo":   { "type": "image",  "default": "logo.png" },
  "style":  { "type": "choice", "default": "bold", "options": ["bold", "quiet"] },
  "badge":  { "type": "switch", "default": true }
}
```
Use a control as a whole value with `{ "control": "accent" }` (colours, numbers, switches as `visible`, image paths as
an asset's `src`, anything else). Text, number and choice controls also go inside strings: `"text": "{{title}} · 2026"`.
- `strata template scene.json` lists the controls.
- `validate`, `preview` and `render` take `--set name=value` (repeatable), e.g.
  `strata render promo.json -o promo.mp4 --set title="Big Sale" --set accent="#ff3366"`. Unset controls use their
  defaults. Values are checked (type, range, choices) with a clear error.
- MCP tools take `controls: { "title": "Big Sale" }` next to `scene`/`scenePath`.

## Batch versions
`strata batch template.json --data rows.csv -o "out/{{name}}.mp4"` renders one version of a template per row.
- Columns are control names (`name,role,accent`). Columns starting with `_` are ignored by the scene but can name
  files. JSON data is an array of objects. Image paths in the data are relative to the data file.
- The output pattern uses `{{column}}` and `{{#}}` (the row number, zero-padded). Characters that cannot go in a
  file name become `-`. A `.png` pattern renders one still per row (`--frame N`, default 0).
- Every row is checked first (unknown columns, values, two rows writing the same file). If any row is wrong nothing
  renders, and every problem is listed as `row N: ...`.
- MCP: `render_batch` with `rows` inline or a `data` file.

## Scripts
`strata run script.mjs [args...]` runs a JavaScript module with Strata loaded:
```js
export default async ({ strata, args }) => {
  const scene = await strata.readScene(args[0]);
  scene.compositions.main.background = '#101318';
  await strata.saveScene('dark.json', scene);
  await strata.renderScene(scene, { baseDir: '.', output: 'dark.mp4' });
};
```
`strata` has `readScene`, `saveScene`, `loadScene`, `validateScene`, `renderScene`, `previewScene`, `renderBatch`,
`resolveControls`, `trackInScene`, `matteInScene`, `fillInScene`, `exportLottie`, `importPsd`, `restylePhoto` and
`openEngine` (frame by frame). Other Node programs get the same with `import * as strata from 'strata'`. Scripts run
with your full permissions, like any program: only run scripts you trust.

## Editor handoff
`strata export-timeline scene.json -o edit.otio` (or `.fcpxml`, `.xml`) writes the scene as an edit for an editing
app rather than one flattened movie.
- Each visible video layer of the main composition becomes a clip of its source footage on its own track, bottom
  layer on V1. In/out points come from `in`, `out` and `startOffset`, and a clip ends where its footage does.
- Everything else (text, shapes, effects, 3D, precomps) renders to `edit-graphics.mov`, ProRes 4444 with alpha, on
  the top track. `--no-graphics` leaves it out.
- `.otio`: OpenTimelineIO, for any tool that reads it. `.fcpxml`: Final Cut Pro and DaVinci Resolve. `.xml`: Premiere
  Pro XML, also read by Resolve.
- Not carried over, each with a warning: transforms, effects, masks and mattes on video layers (the clip is placed
  full frame), looping, and video inside precomps (it stays in the graphics render). Keep footage at full frame on
  the main composition when it should stay editable.

## 16-bit colour
`"bitDepth": 16` composites in half float: soft gradients, glows, dark falloffs and strong grades keep fine steps
instead of breaking into bands. It is slower (about 3x) and only worth it when banding shows.
- Directory output (`-o frames/`) writes 16-bit PNGs, or OpenEXR (half float) with `--exr`.
- `.mov` is ProRes 4444 at 10 bits. `.mp4` is dithered to 8 bits so the smoothness survives; `.webm` and `.gif` are
  dithered too.
- This is precision, not HDR: values still stop at white.

## Workflow
0. Optional: `strata studio scene.json` opens a browser editor on the same file. You and the user can both edit,
   and each sees the other's changes.
1. `strata validate scene.json`: errors look like `compositions.main.layers[2].transform.position.keyframes[1].t: expected number`.
2. `strata preview scene.json --frames 0,15,30,60`: writes PNGs and a labelled `sheet.png`. Look at it.
2b. `strata track scene.json --layer clip --at x,y` when something must follow a point in footage (see Motion tracking).
2c. `strata matte` to select an object in footage, then `strata fill` to remove it (see AI mattes, Content-aware fill).
3. `strata render scene.json -o out.mp4` (`.webm` and `.mov` keep alpha; `.gif`; `dir/` for PNG frames).
4. Optional: `strata export-lottie scene.json` for a web/app version. Start from a design with `strata import-psd`.
5. Optional: `strata batch` for many versions of a template, `strata export-timeline` to hand footage and graphics
   to an editing app.

## Tips
- Ease almost everything (`easeOut` for entrances, `easeIn` for exits). Linear motion looks mechanical.
- For smooth motion: turn on `motionBlur` for the final render, and avoid stopping and restarting mid-move (a middle
  keyframe with easing on both sides makes the object halt there). Very sharp curves such as `[0.16, 1, 0.3, 1]` cover
  most of the distance in 2–3 frames, which reads as a jump unless motion blur is on.
- Stagger entrances by 3–6 frames, and hold the finished state for at least 1 s.
- Keep text inside a 5 % safe margin. Check the last frame of the preview.
- Use `null` parents to animate groups, and `precomp` to reuse a piece several times.
- Reach for a text animator with `stagger` before splitting a word into one layer per letter, and for an expression
  (`wiggle`, `loopOut`, `layer("id")...`) before writing dozens of keyframes by hand.
