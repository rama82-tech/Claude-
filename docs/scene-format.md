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
    "inter": { "type": "font",  "src": "Inter-Bold.ttf", "family": "Inter", "weight": 700 }
  },
  "compositions": {
    "main": {
      "width": 1920, "height": 1080, "fps": 30,
      "duration": 90,                           // frames
      "background": "#0b0d17",                  // optional; omitted = transparent
      "layers": [ /* index 0 is the TOP layer */ ]
    }
  }
}
```

## Time
- Everything is in **frames**. `duration: 90` at 30 fps is 3 s.
- `in` / `out`: comp frames where the layer is visible; `out` is exclusive. Default: whole comp.
- `startOffset`: comp frame where the layer's own time 0 is. **Keyframe `t` values are layer time**,
  so shifting `startOffset` slides a layer's whole animation. A precomp or video starts playing at `startOffset`.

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
| `blendMode` | `normal` | `multiply screen overlay darken lighten colorDodge colorBurn hardLight softLight difference exclusion hue saturation color luminosity add` |
| `effects` | `[]` | applied in order, see Effects |
| `masks` | `[]` | see Masks |
| `matte` | — | `{ "layer": "<id>", "mode": "alpha" \| "alphaInverted" \| "luma" \| "lumaInverted" }` |

## Layer types
- **`solid`** — `color` *(anim)*, `size` (default comp size). Content box `[0,0]–size`.
- **`shape`** — drawn centered on the layer origin.
  - `shape`: `{ "kind": "rect" | "ellipse" | "path", "size": [w,h] (anim), "radius": n (anim, rect corners), "d": "<SVG path>" (for path) }`
  - `fill` *(anim)* color; `stroke`: `{ color (anim), width (anim, default 2), trimStart, trimEnd (anim, 0–100 % of length), cap, join }`.
    Animate `trimEnd` 0→100 to "draw on" a line.
- **`text`** — `text` (`\n` for new lines), `fontFamily` (default `sans-serif`; use a `font` asset's family for custom fonts),
  `fontSize` *(anim, 64)*, `fontWeight` (400), `fontStyle`, `color` *(anim, white)*, `align` (`center` | `left` | `right`),
  `tracking` *(anim, px between letters)*, `lineHeight` (1.2 × size), `reveal` *(anim, 0–100 % of characters: typewriter)*,
  `stroke` `{ color, width }`. The text block is vertically centered on the origin; `align` sets which edge sits at x = 0.
- **`image`** — `asset`. Content box is the image's pixel size.
- **`video`** — `asset`, `loop` (default false; otherwise holds the last frame). No audio.
- **`precomp`** — `composition`: id of another composition, rendered as one layer (nesting, reuse, grouping).
  Its time runs from the layer's `startOffset`; it is converted when fps differs.
- **`null`** — invisible; use as a `parent` to move a group of layers together.

## Effects
Sizes are comp pixels.
- `{ "type": "blur", "radius" }`
- `{ "type": "dropShadow", "offset": [8,8], "blur": 8, "color": "#00000099" }`
- `{ "type": "glow", "radius": 12, "color": <optional tint>, "intensity": 1 }`
- `{ "type": "adjust", "brightness": 100, "contrast": 100, "saturation": 100, "hueRotate": 0 }` (percent; 100 = unchanged)
- `{ "type": "fill", "color" }` recolors the layer but keeps its alpha.

Every parameter is *(anim)*.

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

## Workflow
1. `strata validate scene.json`: errors look like `compositions.main.layers[2].transform.position.keyframes[1].t: expected number`.
2. `strata preview scene.json --frames 0,15,30,60`: writes PNGs and a labelled `sheet.png`. Look at it.
3. `strata render scene.json -o out.mp4` (`.webm` and `.mov` keep alpha; `.gif`; `dir/` for PNG frames).

## Tips
- Ease almost everything (`easeOut` for entrances, `easeIn` for exits). Linear motion looks mechanical.
- Stagger entrances by 3–6 frames, and hold the finished state for at least 1 s.
- Keep text inside a 5 % safe margin. Check the last frame of the preview.
- Use `null` parents to animate groups, and `precomp` to reuse a piece several times.
