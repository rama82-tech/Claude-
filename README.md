# Strata

A motion-graphics compositor built for AI agents. An agent writes a JSON scene with
compositions, layers, keyframes, effects, masks and track mattes. Strata validates it,
renders preview stills the agent can look at, and renders the final video.

![](docs/images/logo-reveal.png)

![Strata Studio editing a 3D scene](docs/images/studio-3d.png)

## Features
- Layers: solid, shape (rect, ellipse, SVG path, stroke trim), text (custom fonts, tracking, typewriter reveal),
  image, video, precomp (nested compositions), null (parent), and **3D scenes**.
- Real 3D (three.js): boxes with rounded edges, spheres, tori, cylinders, capsules, extruded 3D text and SVG logos,
  .glb models; PBR, glass and clearcoat materials; lights with soft shadows; studio environment lighting; a keyframed
  camera with depth of field. A 3D scene is a layer, so 2D effects, masks and mattes apply to it.
- **Strata Studio**, a browser editor on the same JSON file: viewer, timeline with keyframes, a graph editor for
  speed curves (with one-click ease), properties panel and a JSON tab. It saves as you edit and reloads when an agent changes the file.
- **Morphing and letters**: keyframed paths morph (a smear, a square into a star, an O into an I); text turns into
  one shape layer per letter from its font file; sequence layers to stagger letters or items.
- **Motion paths and tilt**: a layer rides a drawn path at an even speed (optionally turning with it), and flat
  layers tilt in 3D about their anchor, in perspective (card flips, letters falling onto a floor).
- **Texture and edge effects**: film grain, turbulent displacement, roughened edges, venetian-blind wipes and warp
  (arc, bulge, inflate, twist and more), adjustment layers that treat everything below them, and time remapping
  (freeze, speed ramps, reverse, `loopOut()` loops) for precomps and footage.
- **Comic animation**: posterize time (animate on twos, impacts on ones), halftone dot shading and out-of-register
  colour (RGB split).
- **Shape tools**: stars and polygons, rounded corners, a wiggled hand-drawn outline, cutting shapes (subtract, add,
  intersect, exclude), dashed strokes and a repeater for copies; all animatable and exported to Lottie.
- **Gradients**: linear and radial, on shape fills and strokes, solids and text, with animated stops, points and radius.
- Keyframes on any property, with `linear`, `hold`, `easeIn`, `easeOut`, `easeInOut` or cubic-bezier easing.
- Motion blur (shutter angle and samples per composition), so fast moves stay smooth.
- Expressions: a safe formula on any property, e.g. `wiggle(2, 25)`, `loopOut('pingpong')`,
  `layer("title").position + [0, 80]`, or a counting number in a text layer.
- Text animators: move, scale, turn, fade, recolor, blur or space out letters, words or lines one after another
  (`stagger`) or across a sweeping range.
- Parenting, in/out points and time offsets.
- Effects: blur, drop shadow, glow, brightness/contrast/saturation/hue, color fill, and **keying** (green/blue
  screen with spill removal, and luma key).
- **Motion tracking**: `strata track` follows a point in a video (it copes with turning targets and does not drift)
  and writes a null layer; attach titles or graphics with `layer('track1').toComp([0, 0])`.
- **AI mattes**: `strata matte` selects an object in a video from one click (refine with more points) and follows it
  through the clip, giving a matte layer to keep or cut out the object.
- **Content-aware fill**: `strata fill` removes the matted object from every frame, rebuilding the background from
  frames that show it (camera moves are lined up) and from its surroundings.
- **Templates**: scenes declare controls (text, colour, number, image, choice, switch); `--set title="..."` fills
  them, so one scene becomes a reusable motion graphics template.
- **Batch versions**: `strata batch` renders one version of a template per row of a CSV or JSON file, checking every
  row before it starts. `strata run` runs a JavaScript file against Strata's API, and `import * as strata from
  'strata'` does the same from any Node program.
- **Editor handoff**: `strata export-timeline` writes the scene as an edit for Premiere Pro, Final Cut Pro, DaVinci
  Resolve or any OpenTimelineIO tool: footage stays as clips with their in/out points, graphics go on a ProRes 4444
  track with alpha.
- **16-bit colour**: `"bitDepth": 16` composites in half float so gradients and glows do not band; 16-bit PNG or
  OpenEXR frames, 10-bit ProRes, dithered MP4.
- **Puppet pins**: stick pins into any layer and move them to bend it like rubber (keyframes or expressions).
- 17 blend modes, masks (add, subtract, intersect, feather, invert) and alpha/luma track mattes.
- Output: MP4 (H.264), WebM (VP9 with alpha), MOV (ProRes 4444 with alpha), GIF, or PNG frames.
- Error messages that point to the exact place in the JSON, for example
  `compositions.main.layers[2].transform.position.keyframes[1].t: expected number`.
- **Photoshop import**: `strata import-psd` turns a layered PSD into a scene, with groups as parents and text still
  editable, ready to animate.
- **Lottie export**: `strata export-lottie` writes a Lottie file for web and apps (checked against lottie-web in the tests).
- **Plugins**: new effects as small GPU shaders in a JSON file, with typed, animatable parameters. Three ship in
  `plugins/` (RGB split, scanlines, halftone, print: paper grain, missed ink and folds).
- **Photo looks**: film, direct flash, cinematic (teal and orange, letterbox, anamorphic streaks) and an inverted
  mono grid, for photos, video and 3D layers. `strata restyle photo.jpg --look film` applies them to a single photo.
- An MCP server, so Claude and other agents can call it as tools.

## Install
Requires Node 20+, ffmpeg/ffprobe on `PATH`, and Chromium for Playwright.
```sh
npm install
npx playwright install chromium   # skip if a matching Chromium is already installed
```
`STRATA_CHROMIUM_PATH` points at a Chromium binary. `STRATA_FFMPEG` and `STRATA_FFPROBE` override the ffmpeg tools.

## CLI
```sh
npx strata validate examples/title-card.json
npx strata preview  examples/title-card.json --frames 0,20,45,89   # PNGs + labelled sheet.png
npx strata render   examples/title-card.json -o out/title.mp4
npx strata schema            # the scene-format guide (--json for JSON Schema)
npx strata track    scene.json --layer clip --at 412,230        # follow a point in footage
npx strata matte    scene.json --layer clip --at 410,260        # select an object (AI matte)
npx strata fill     scene.json --layer clip                     # remove it (content-aware fill)
npx strata template promo.json                            # list a template's controls
npx strata render   promo.json -o promo.mp4 --set title="Big Sale"   # fill them
npx strata studio   examples/product-3d.json              # editor at http://127.0.0.1:4173 (--port N)
npx strata import-psd poster.psd -o poster.json           # layered PSD -> scene
npx strata text-to-shapes scene.json --layer title       # one shape layer per letter
npx strata sequence scene.json --children title --step 3 # stagger them
npx strata export-lottie scene.json -o scene.lottie.json  # scene -> Lottie
npx strata restyle photo.jpg --look flash,film -o out.jpg   # photo looks, like a filter
npx strata batch    card.json --data people.csv -o "cards/{{name}}.mp4"   # one version per row
npx strata run      script.mjs                            # a script that drives Strata
npx strata export-timeline edit.json -o edit.otio         # .otio | .fcpxml | .xml for editing apps
```
Studio and an agent can work on the same file at the same time. Studio autosaves valid edits. When the file changes
on disk it reloads, or, if you have unsaved edits, asks which version to keep.

## Use from an agent (MCP)
```json
{
  "mcpServers": {
    "strata": { "command": "node", "args": ["/path/to/strata/src/mcp.js"] }
  }
}
```
For Claude Code, run `claude mcp add strata -- node /path/to/strata/src/mcp.js`.

The server has eleven tools:

| tool | what it does |
|---|---|
| `scene_format` | returns [docs/scene-format.md](docs/scene-format.md), the guide to writing scenes |
| `validate_scene` | `scene` or `scenePath` → `ok` summary, or every error with its path |
| `preview_frames` | renders frames and returns a labelled contact-sheet **image** for the agent to look at |
| `render_video` | renders to `output` (`.mp4`, `.webm`, `.mov`, `.gif`, or `dir/`) |
| `render_batch` | renders one version of a template per row (`rows` or a `.csv`/`.json` file) |
| `export_timeline` | writes the scene as an edit (`.otio`, `.fcpxml`, `.xml`) with footage clips and a graphics track |
| `track_point` | tracks a point of a video layer and writes it into the scene file as a null layer |
| `matte_object` | selects an object of a video layer from a point (AI matte) and adds its matte layer to the scene file |
| `fill_object` | removes a matted object from a video layer (content-aware fill) and adds the clean plate to the scene file |
| `import_psd` | turns a layered PSD into a scene file |
| `export_lottie` | writes a Lottie file from a scene and lists what Lottie cannot carry |

`validate_scene`, `preview_frames` and `render_video` take `controls` to fill a template.

Some MCP clients start servers with a minimal environment. If you set `PLAYWRIGHT_BROWSERS_PATH` or
`STRATA_CHROMIUM_PATH`, add it to the server's `env` block.

## Examples
`examples/` has a title card, a lower third (a null parent, a mask wipe, an alpha matte, and a precomp background)
a logo reveal (overshoot easing, stroke trim, a precomp, a luma matte, and glow), and `product-3d.json`
(a 3D product shot: camera move, glass, chrome, extruded text, soft shadows, a focus pull), and `kinetic-type.json`
(text animators and expressions: letters rising in, a color sweep, words blurring in, a counter, a wiggling dot).
`weather-card.json` is a weather app screen going from sunrise to midday, all gradients: a sky whose stops shift,
a radial sun, hills shaded top to bottom, gradient-filled numbers (16-bit, so the sky does not band).
`examples/weather/` is three glass weather cards (a sunny afternoon, a clear night, rain) coming in one after another:
the sun, the moon's surface, a cloud of seventy soft puffs, looping rain and the icons are all shapes and gradients,
generated by `make.mjs`.
`examples/course-poster/` rebuilds a motion-design course's 1920x1920 poster chapter by chapter. Chapter 1 so far:
INTRO made into one shape layer per letter, each smearing in (its outline keyed squashed, whipped, landed), landing
with an overshoot, sequenced 3 frames apart, then the word hopping on its null.
`examples/run-badge/` is a running app's activity screen at phone size after a personal best: a city map (streets,
blocks and parks with round corners) with the route drawing on and kilometre markers popping in, the stats counting
up, the splits chart growing under a dashed average line, and a "fastest 10K" toast rising in with a medal (a star
with a ring cut out of it) and a small burst (repeat).
`examples/vfx/` is a product shot: a 3D phone filmed on green with a handheld camera (`plate.json`, lit by an HDR
panorama of the same location) is keyed onto a night backplate, a spec callout is tracked to its camera lens, and the headline settles in with puppet pins.
`examples/vfx/build.sh` renders the plate, tracks it and renders the result. (Backplate photo and HDR: Poly Haven, CC0.)
`examples/poster/` starts from a layered PSD (a synthwave poster made by `make-poster.mjs`), imports it, animates it
with the RGB-split and scanlines plugins, renders it and exports a Lottie file: run `examples/poster/build.sh`.
`examples/print/` has three animated print-style posters (overprinted inks, a halftone sticker collage, optical
rings) made by `make.mjs`, using the halftone and print plugins and open-licence fonts (SIL OFL, in `fonts/`).
`examples/looks/` is a vertical reel of the photo looks (direct flash, film, cinematic, inversion grid); photos from
scikit-image's sample data (public domain and CC0).
`examples/cleanup/` removes a rolling ball from a panning night shot: a click on the ball and one on its shadow give
the AI matte, content-aware fill rebuilds the plaza behind it, and the reel showing it is a template (try
`examples/cleanup/build.sh --set title="BYE BYE BALL" --set accent="#ff4f9a"`).
`examples/step6/` is one job seen through: launch ads for a water bottle (made up for the demo) in six colours. The
ad is a template with a 3D bottle; `strata batch` renders one version per row of `colours.csv`; the graded master is
compared composited at 8 and at 16 bits; the cut for the editor goes out as an edit, its tracks drawn from
`edit.otio`. The case study around them is assembled by a `strata run` script. Fonts: SIL OFL (Source Serif 4,
DM Sans) and Apache 2.0 (JetBrains Mono), in `fonts/`.
`examples/grid/` is a seamless 8-second loop of flat geometric tiles (looping squiggles, sliding hatching, a
turning letterform, a slider): every motion repeats a whole number of times in the loop, so the end joins the start.

## How it works
Each frame is drawn with Canvas 2D in headless Chromium. 3D layers are rendered with three.js (WebGL) in the
same page and drawn into the 2D pipeline. Node drives the frames and pipes
PNGs into ffmpeg. Rendering depends only on the scene and the frame number: there is no randomness and no clock.
Code layout: `src/validate.js` (schema and checks), `src/interpolate.js` (keyframes), `src/expr.js` (expressions),
`src/textanim.js` (text animator selectors), `src/track.js` (point tracker), `src/segment.js`, `src/matte.js`
and `src/fill.js` (AI mattes and content-aware fill), `src/controls.js` (templates), `src/puppet.js` (puppet mesh),
`src/renderer/gl.js` (WebGL passes for keys and puppet warps),
`src/renderer/` (in-browser compositor), `src/engine.js` (browser driver), `src/render.js` and `src/preview.js`,
`src/renderer/three3d.js` (3D), `src/psd.js` (Photoshop import), `src/lottie.js` (Lottie export),
`src/restyle.js` (photo looks), `src/plugins.js` (plugin files and checks; the shipped plugins are in `plugins/`), `src/studio/` (the editor), `src/cli.js`, and `src/mcp.js`.

## Tests
```sh
npm test
```
