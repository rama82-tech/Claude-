# Strata Studio — visual editor

Approved in conversation 2026-12-17. A browser editor in the style of a desktop motion compositor
(original look and name, not a copy of any product) that edits the same scene.json an agent writes.

## Goals
- `strata studio scene.json [--port N]` starts a local server and prints the URL.
- Panels: Project (compositions, assets), Viewer (canvas, playback, drag to move the
  selected layer), Timeline (layer bars, in/out trim, keyframe diamonds, playhead),
  Properties (transform, type-specific fields, effects, blend/parent/matte, stopwatch
  keyframing), JSON tab (two-way sync, validation errors shown with paths).
- Undo/redo, save (Ctrl+S) and autosave, live reload when the file changes on disk
  (an agent edited it), Render button (mp4/webm/mov/gif) with progress.
- Uses the same in-browser renderer as the CLI, so the viewer shows exactly what renders.

## Non-goals (this round)
3D (next project), audio, multi-select of layers, graph editor, mask path drawing.

## Approach
Zero-dependency Node HTTP server (`src/studio/server.js`) + vanilla ES modules in the
browser (`src/studio/*.js`). Pure edit operations in `src/studio/model.js` (unit tested in
Node). Server validates with the same zod schema before saving; the browser fills
defaults with the zod-free `src/defaults.js` and renders with `src/renderer/render.js`.
Considered: React/Vite app (heavier build, nothing it buys here); editing via the MCP
server only (no human UI, which is what was asked for).
