# After Effects MCP server

Lets an AI agent (Claude Code, Claude Desktop or any MCP client) build and animate in Adobe After Effects: comps, text, shapes, keyframes with real easing, effects, expressions, pre-comps, mattes and rendering. It also does every technique from the TipTut intro motion design course as one-call recipes.

```
AI agent ──MCP (stdio)──> after-effects-mcp (Node) ──cmd_*.json──> ~/Documents/ae-mcp-bridge <──polls── "AE MCP Bridge" panel inside After Effects
                                                  <──res_*.json──
```

After Effects has no network API, so a small panel inside AE runs the commands. Each tool call is one undo step in AE (Ctrl+Z undoes it).

## Setup

1. **Node 18+**, then in this folder: `npm install`
2. **Install the panel.** Copy `ae/AE MCP Bridge.jsx` to:
   - Windows: `C:\Program Files\Adobe\Adobe After Effects <version>\Support Files\Scripts\ScriptUI Panels\`
   - macOS: `/Applications/Adobe After Effects <version>/Scripts/ScriptUI Panels/`
3. In After Effects: **Edit/Settings > Scripting & Expressions > Allow Scripts to Write Files and Access Network** on. Restart AE.
4. Open **Window > AE MCP Bridge.jsx** and dock it. It should say `Listening on .../Documents/ae-mcp-bridge`.
5. **Connect your agent:**
   - Claude Code: `claude mcp add after-effects -- node /full/path/to/after-effects-mcp/src/index.js`
   - Claude Desktop (`claude_desktop_config.json`):
     ```json
     { "mcpServers": { "after-effects": { "command": "node", "args": ["/full/path/to/after-effects-mcp/src/index.js"] } } }
     ```
6. Ask the agent to run `bridge_status`. It returns your AE version.

If your Documents folder is somewhere else (OneDrive on Windows, for example), set the same folder in the panel's text box and in the server's env: `AE_MCP_BRIDGE_DIR=...`.

## What the agent can do (58 tools)

| Area | Tools |
|---|---|
| Project | `bridge_status`, `project_info`, `new_project`, `open_project`, `save_project`, `import_file` |
| Comps | `create_comp`, `set_comp` (playhead, work area), `comp_info` |
| Layers | `add_layer` (solid, adjustment, null, text, shape, camera, light, footage/precomp), `set_layer` (transform, 3D, blend mode, parent, in/out, switches), `set_text`, `duplicate_layer`, `delete_layers`, `reorder_layer`, `split_layer`, `precompose`, `sequence_layers`, `center_anchor`, `parent_layers`, `set_track_matte`, `add_marker` |
| Shapes | `add_shapes` (rect, ellipse, star, polygon, pen path, fill/stroke/gradient), `add_shape_modifier` (Trim Paths, Repeater, ...), `style_shapes`, `create_shapes_from_text`, `separate_shape_groups` (one layer per letter), `add_mask` |
| Animation | `set_keyframes` (any property, with F9 / Graph Editor easing), `get_keyframes`, `ease_keyframes`, `remove_keyframes`, `shift_keyframes`, `scale_keyframe_timing`, `time_reverse_keyframes`, `set_expression`, `set_property`, `layer_properties`, `trace_path`, `time_remap` |
| Effects | `list_effects`, `apply_effect` (any installed effect by name; set, keyframe or expression its values) |
| Course recipes | `recipe_smear`, `recipe_overshoot`, `recipe_jump_tilt`, `recipe_bounce`, `recipe_squash_stretch`, `recipe_pop_spin`, `recipe_flip_3d`, `recipe_wiggle_controller`, `recipe_roughen_reveal`, `recipe_venetian_blinds`, `recipe_warp_pop`, `recipe_noise_texture` |
| Output | `snapshot_frame` (returns the frame as an image so the agent can see its work), `render`, `undo`, `run_jsx` (raw ExtendScript for anything else) |

### Course coverage

| Course chapter | How the agent does it |
|---|---|
| Setup: 1920x1920 comp, reference at 10%, palette | `create_comp`, `add_layer`, `import_file`, `set_layer` |
| Ch.1 INTRO: shapes from text, letter layers, path smear, overshoot, Sequence Layers, null jump & tilt | `create_shapes_from_text`, `separate_shape_groups`, `recipe_smear`, `recipe_overshoot`, `sequence_layers`, `parent_layers`, `recipe_jump_tilt` |
| Ch.2 TO: spiral path with Create Nulls from Paths, T-spin, squash & stretch, crossbar hinge, bouncing O, Multiply | `trace_path`, `split_layer`, `set_keyframes`, `recipe_squash_stretch`, `center_anchor`, `recipe_bounce`, `set_layer` |
| Ch.3 MOTION: build-on letters, mask reveal, Alpha Inverted matte, Roughen Edges, `time*500` | `sequence_layers`, `set_keyframes`, `set_track_matte`, `recipe_roughen_reveal`, `set_expression` |
| Ch.4 GRAPHICS: gradients, pop & spin letters, Venetian Blinds, Trim Paths line, masked pieces on controllers, shared wiggle sliders | `add_shapes`, `recipe_pop_spin`, `style_shapes`, `recipe_venetian_blinds`, `add_shape_modifier`, `add_mask`, `recipe_wiggle_controller` |
| Ch.5 logo 2021: Warp bulge/inflate pop, 3D letters on Orientation, Noise + Turbulent Displace, texture loop with `loopOut()` | `recipe_warp_pop`, `recipe_flip_3d`, `recipe_noise_texture`, `apply_effect`, `time_remap` |

### Prompts (guided workflows)

`ae_motion_graphic` (any brief), `ae_course_poster` (the whole poster), and one per chapter: `ae_setup`, `ae_word_smear`, `ae_path_and_bounce`, `ae_mask_matte_roughen`, `ae_graphics_blinds_wiggle`, `ae_logo_3d_texture`, `ae_deliver`.

## Example

> Make a 1080x1920 10 s reel: the word LAUNCH smears in letter by letter in #e4572e on warm white, lands with an overshoot, then a dot bounces under it. Render to ~/Desktop/launch.mov.

The agent will call `create_comp`, `add_layer` (text), `create_shapes_from_text`, `separate_shape_groups`, `recipe_smear`, `recipe_overshoot`, `sequence_layers`, `add_shapes` (ellipse), `recipe_bounce`, `snapshot_frame` to check, then `render`.

## Demo reel

`demo/out/ostra-spot.mp4`: a 10.5 s vertical (1080x1920) launch spot for OSTRA, a made-up stoneware pour-over dripper in three colourways. An agent session built it with 68 calls to this server's tools (`demo/out/tool-calls.json`):

- **Wordmark:** letters smear up from below, overshoot and settle, and the rig jumps and tilts.
- **Rule and small type:** the rule draws on with Trim Paths and the small type rides up onto it.
- **Dripper:** it drops in and bounces with squash and stretch, and its shadow scales with the bounce.
- **Colourways:** the swatches pop and spin in under a settling shared wiggle. A ring picks each colourway, and the dripper changes colour on the beat.
- **End card:** an ink panel wipes in with Venetian Blinds, the price flips up in 3D, and the date sits on a torn Roughen Edges strip.
- **Texture:** print grain sits on top.

```
node demo/build-reel.mjs --live     # with After Effects open: builds the comp, saves demo/out/ostra-spot.aep, renders ostra-spot.mov
node demo/build-reel.mjs            # without AE: runs the same calls on the AE mock and exports demo/out/scene.json
node demo/preview/render.mjs        # draws scene.json frame by frame (Chromium + ffmpeg) to demo/out/ostra-spot.mp4
```

The MP4 in the repo is the preview path. It renders the keyframes, easing and parenting the tools produced. Venetian Blinds, Roughen Edges, wiggle and grain are approximations in the preview, so an After Effects render will differ in those details.

## Values and conventions

- Times: seconds (`1.5`) or `{ "frame": 45 }`.
- Colours: `"#1e6bff"` or `[r,g,b]` (0-1 or 0-255).
- Property paths: aliases (`position`, `scale`, `rotation`, `opacity`, `anchorPoint`, `orientation`) or names joined with `/`, e.g. `Effects/Roughen Edges/Evolution`, `Contents/I/Contents/Path 1/Path`. `layer_properties` lists them.
- Easing: `easyEase` (F9), `easeIn`, `easeOut`, `linear`, `hold`, or `{ "in": {"speed":0,"influence":80}, "out": {"speed":0,"influence":10} }` for Graph Editor handles.

## Limits

- Tested against a mock of the After Effects scripting API (`npm test`), not yet in a live After Effects. Expect small fixes on first real use; `run_jsx` covers gaps.
- Gradient stop colours cannot be set from scripts; set them in the Gradient Editor.
- `create_shapes_from_text` needs the comp open in the viewer (the tool opens it).
- `snapshot_frame` uses `comp.saveFrameToPng` (AE 2020 and later).
- `render` blocks After Effects until the render finishes.
- Security: anything that can write to the bridge folder can run scripts in After Effects. Keep it in your user folder.

## Development

```
npm test   # ES3 syntax check of the panel, every command run on a mock AE, MCP end-to-end round trip
```
