# Floor plan → 3D walkthrough (PlayCanvas)

Browser app: trace a 2D floor plan, extrude it to 3D with the [PlayCanvas engine](https://github.com/playcanvas/engine) (installed as the `playcanvas` npm package), and walk through it.

```
npm install
npm run dev      # http://localhost:5173
npm run build
```

1. **Load plan image** (optional) and set *px/m* so the image scale is right (default 40 px = 1 m).
2. Trace with **Wall** (click points; double-click/Esc ends), **Door**, **Window**, **Start point**, **Erase**. Right-drag pans, wheel zooms. Edits autosave in localStorage. **Sample house** loads a demo.
3. **Walk through in 3D**: click view to capture mouse, WASD move, Shift run, arrows also turn. Walls have collision; doors are passable, windows are not.

Code: `src/plan.js` (data model), `src/editor.js` (2D tracer), `src/viewer.js` (PlayCanvas scene + walking).

## Kavini Villa (single-file build)

`kavini-villa-walkthrough.html` is a self-contained build (double-click to open; no server needed). It loads the villa traced from the *Working Set* ground-floor and first-floor drawings (scale calibrated from the 104'-6" plot dimension), with the original sheets as faint tracing underlays and the renders in **Reference renders**. Two storeys, plinth + entry steps, hip tile roofs, compound wall with gates, pool, and a walkable stair (walk up the east-side stair to reach the first floor).

Rebuild with `npm run build` (output: `dist/index.html`).
