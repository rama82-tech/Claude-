# Strata — a motion-graphics compositor for AI agents

## Intent
A layer/keyframe/effects compositor (After Effects–style concept, original
implementation and branding) that an AI agent drives by writing a JSON scene
and gets back video. Humans don't need a timeline UI in v1; the agent is the
user.

## Goals
- One JSON scene file describes compositions, layers, keyframes, effects.
- `strata render scene.json -o out.mp4` (also `.gif`, `.webm`, PNG sequence).
- `strata preview scene.json --frames 0,30,60` → still PNGs so the agent can
  look at its work.
- `strata validate scene.json` → precise, path-addressed errors
  (`compositions.main.layers[2].transform.position.keyframes[1].t: expected number`).
- MCP server exposing `validate_scene`, `preview_frames`, `render`, `schema`.
- Layer types: solid, shape (rect/ellipse/path, fill/stroke), text, image,
  video, precomp (nested composition), null (parent only).
- Animatable properties: anchor, position, scale, rotation, opacity, plus
  type-specific ones (size, color, text tracking, path trim, etc.).
- Keyframes with easing (linear, hold, easeIn/Out/InOut, cubic-bezier).
- Parenting, in/out points, time offset.
- Effects: gaussian blur, drop shadow, glow, brightness/contrast/saturate/
  hue-rotate, fill color. Blend modes. Masks (shape-based, add/subtract,
  feather). Track mattes (alpha, alpha-inverted, luma).

## Non-goals (v1)
Human timeline GUI, 3D layers/cameras, audio mixing, expressions scripting,
motion tracking, Adobe file compatibility.

## Anti-goals
- Anything that copies Adobe's name, UI, or icons.
- Error messages an agent can't act on.
- Non-deterministic output: same scene → same frames.

## Constraints
Node 22, Playwright + Chromium (pre-installed), system ffmpeg. No native npm
modules.

## Approaches considered
1. **Canvas 2D in headless Chromium (chosen).** Renderer runs in a page;
   Node drives frames and pipes PNGs to ffmpeg. Free text layout, fonts,
   `ctx.filter` effects, blend modes, compositing ops. Trade-off: per-frame
   transfer cost from browser to Node.
2. node-canvas / skia native: faster, but native builds are fragile here and
   filters/blend coverage is weaker.
3. WebGL shader pipeline: most powerful effects, much more code; overkill
   for v1.

## Design
- `src/schema.js` — zod schema + defaults; `validate()` returns path-addressed
  errors.
- `src/renderer/` — browser-side code: `renderFrame(scene, compId, frame)`
  draws into a canvas. Pure function of (scene, time) for determinism.
- `src/interpolate.js` — keyframe evaluation + easing (shared, unit tested in
  Node).
- `src/engine.js` — launches Chromium, serves assets via route interception,
  loads fonts/images, pre-extracts video layer frames with ffmpeg.
- `src/cli.js` — `validate | preview | render | schema`.
- `src/mcp.js` — stdio MCP server wrapping the same functions.
- `examples/` — a few scenes (title card, lower third, logo reveal) used as
  end-to-end tests.

## Left to the builder
Exact property names beyond those above, file layout details, test framework
(node:test).
