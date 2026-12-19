// Prompts: step-by-step workflows from the TipTut intro course, written as tool calls.
import { z } from "zod";

const RULES = `Working rules (After Effects):
- Call bridge_status first. Work in one comp at a time; check with comp_info and snapshot_frame after each section.
- Order of work for any element: Position, then Scale, then Rotation.
- Every motion gets intent in the Speed graph: fast in, a deliberate hang, a slam, a small settle. Default to recipe tools, then tune with set_keyframes / ease_keyframes (influence high = hang, low = arrives at speed).
- Centre anchors after splitting layers (center_anchor). Use bottom anchors for squash, bounce and 3D flips.
- Pre-compose each unit of animation (precompose, move all attributes) and keep the layer span covering the whole comp (sequence_layers extendToCompEnd or set_layer outPoint).
- Numbers from the course are starting points: look at frames with snapshot_frame and adjust by eye.
- Avoid generic template looks (uniform fades on everything, glow blobs, stock dark-tech palettes). Pick a palette and type with intent.`;

const chapters = {
  setup: `Project setup
1. create_comp {name:"main", width:1920, height:1920, fps:30, duration:10, bgColor:"#000000"}.
2. add_layer {type:"solid", name:"background", color:"#ffffff"} and move it to the bottom (reorder_layer toBottom).
3. If there is a reference image: import_file {addToComp:"main"}, set_layer {opacity:10, locked:true}.
4. Choose a 4-5 colour palette (hex) and reuse it everywhere.`,

  word_smear: `Text smear with overshoot (course chapter 1) for the word {{word}}
1. add_layer {type:"text", text:"{{word}}", applyFill:false, strokeColor:"#000000", strokeWidth:2, fontSize:300, justification:"center"} then precompose it as "{{word}}".
2. Inside that comp: create_shapes_from_text, then separate_shape_groups (one layer per letter, anchors centred). Recolour each letter with style_shapes (fill from the palette, removeStroke).
3. recipe_smear on every letter {start:{frame:0}, frames:[3,6], direction:[0,-1]}.
4. recipe_overshoot on Position for every letter {offset:[0,0], from: current position, frames:[4,6,5]}: the letter lands at full speed, dips ~10 px, settles. Ease: low influence into the impact.
5. Shorten each letter so it lives 5 frames, then sequence_layers in reading order {stepFrames:5, extendToCompEnd:true} (or overlapFrames).
6. add_layer {type:"null", name:"rig"}; parent_layers all letters to it; recipe_jump_tilt on the null {start:{time:1.17}, height:40, tilt:3.5}.
7. In main, set_layer on the precomp {rotation:3}.`,

  path_and_bounce: `Path-following stem, T-spin and bouncing O (course chapter 2)
1. Rebuild the T stem as a rectangle (add_shapes rect, no stroke) named "T stem".
2. Draw the spiral with add_shapes {type:"path", stroke, no fill} ending just under the stem.
3. trace_path {pathLayer:"spiral", durationFrames:30, ease:{in:{speed:0,influence:0.1},out:{speed:0,influence:60}}, child:"T stem"} so the stem rides the spiral and slams in. Hide the spiral layer (enabled:false). Key stem Scale bigger at 0 s, final size at 1 s.
4. At each hard corner add a small Rotation overshoot with set_keyframes a few frames after the corner.
5. split_layer at the landing {clearKeysOnNew:true}. On the new part: Position up 15 frames and down 15 frames (fast start, smack at end), Scale 120 -> 100, Rotation -720 -> 0 (two turns), ease out influence low at the end.
6. split_layer again and recipe_squash_stretch {anchorBottom:true}.
7. Crossbar: add_shapes path arm, center_anchor topLeft at the stem corner, Rotation keys 61, -11, 9, 0 with easyEase; parent to the stem at the end (parent_layers atTime). Duplicate, flip (scale [-100,100]) and negate rotation keys for the other arm.
8. Bouncing O: recipe_bounce {dropFrames:15, bounces:4, gapFrames:10, squash:true}.
9. In main: set_layer {blendMode:"multiply"} on the precomp.`,

  mask_matte_roughen: `Masked word, track matte, Roughen Edges, time expression (course chapter 3)
1. Text MOTION in a precomp "motion" with a yellow rectangle shape below it.
2. Optional "build-on" letters: shape stand-ins that live 3 frames each, sequence_layers {stepFrames:3}; fade the real text Opacity 0 -> 100 over 10 frames.
3. Rectangle reveal: center_anchor bottom on the rectangle; Scale height 0 -> 100 over ~30 frames (set_keyframes, easyEase then tune).
4. set_track_matte {layer:text, matte:rectangle, type:"alpha_inverted"}.
5. Torn strip: another rectangle over the word, Scale height 0 -> partial over 1 s, then recipe_roughen_reveal {border:50, evolutionSpeed:500}.
6. In main, place below the "2" layer (reorder_layer).`,

  graphics_blinds_wiggle: `GRAPHICS word: gradients, blinds, pieces, shared wiggle (course chapter 4)
1. add_shapes: a rectangle with a gradient fill (gradient {start,end}) and a line (stroke 4 px, no fill, gradient opposite). Text GRAPHICS centred. Precompose "graphics".
2. create_shapes_from_text, separate_shape_groups. recipe_pop_spin on the letters {durationFrames:30, turns:1, staggerFrames:3}. style_shapes {removeFill:true, stroke:"#ffffff", strokeWidth:3}.
3. Inner letters: duplicate the letter layers, precompose "graphics inner" (black fill, no keys). recipe_venetian_blinds {start: last letter keyframe, from:100, to:50, direction:45}. Inner layer: Soft Light, opacity 40, offset a little down.
4. Line: add_shape_modifier trimPaths with End keys 0 -> 100 over 2 s and Offset so it grows from the middle.
5. Pieces: duplicate the precomp 4 times, add_mask to a region each, parent each to a "controller" null; keys on the controller Scale (first), Rotation -45 -> 0, Position diagonal, 3 frames apart. Then fade in an unmasked copy 0 -> 100 over 15 frames.
6. recipe_wiggle_controller on the letters {startFrequency:12, startIntensity:30, endFrequency:5, endIntensity:2}.`,

  logo_3d_texture: `Logo, warp, 3D letters, noise and texture loop (course chapter 5)
1. recipe_warp_pop on the logo layer (Inflate, overshoot at frame 15).
2. "2021" text: tracking up, extra bold; create_shapes_from_text, separate_shape_groups, center_anchor bottom on each.
3. recipe_flip_3d {axis:"x", fromAngle:90, settle:5, staggerFrames:3}. Duplicate the set as a yellow outline version (style_shapes removeFill, stroke 2 px) shifted 6 frames earlier (shift_keyframes frames:-6).
4. recipe_noise_texture {disabledWhileWorking:true} on top of main. Background: apply_effect "Gradient Ramp" white to light grey. 2021 precomp in Multiply.
5. Texture: import 3 crumpled-plastic images, precompose "texture" with each ~1 s, Soft Light ~70; in main Overlay + apply_effect "Invert", opacity 40, then time_remap {loop:true}.
6. Turn the noise layer back on (set_layer enabled:true) before render.`,

  deliver: `Delivery checks and render
1. comp_info on every comp: no layer ends before the comp end unless intended.
2. snapshot_frame at the key beats (start, each landing, final hold). Fix anything that looks off.
3. Turn on noise/texture layers that were off while working.
4. save_project, then render {outputPath:".../name.mov"} (or an H.264 output module template).`,
};

export const prompts = [
  {
    name: "ae_motion_graphic",
    title: "Build a motion graphic in After Effects",
    description: "Plan and build any title, logo or kinetic-type piece with the course techniques.",
    args: { brief: z.string().describe("What to make: words, size, length, palette, mood.") },
    build: ({ brief }) =>
      `${RULES}\n\nBrief: ${brief}\n\nPlan the beats first (what moves, when, with which recipe), then build them in order using these workflows as references:\n\n${Object.values(chapters).join("\n\n")}`,
  },
  {
    name: "ae_course_poster",
    title: "Rebuild the course poster (all 5 chapters)",
    description: "Build the full animated poster from the TipTut intro course: INTRO / TO / MOTION / GRAPHICS / logo 2021.",
    args: {},
    build: () => `${RULES}\n\nBuild the whole poster in this order, checking frames after each chapter:\n\n${Object.values(chapters).join("\n\n").replaceAll("{{word}}", "INTRO")}`,
  },
  ...Object.entries(chapters).map(([key, text]) => ({
    name: `ae_${key}`,
    title: text.split("\n")[0],
    description: `Workflow: ${text.split("\n")[0]}`,
    args: key === "word_smear" ? { word: z.string().describe("Word to animate") } : {},
    build: (a) => `${RULES}\n\n${text.replaceAll("{{word}}", a.word || "INTRO")}`,
  })),
];
