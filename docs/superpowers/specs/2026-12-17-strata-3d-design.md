# Strata 3D layers — design

**Intent.** Agents can write real 3D motion graphics in the same scene JSON
(rendered objects, lights, shadows, camera moves, depth of field) and
composite them with the existing 2D layers, effects, masks and mattes.

**Approaches considered.**
1. *three.js inside the existing headless page (chosen).* WebGL works in the
   headless Chromium the renderer already drives (software rendering). One
   page, one frame loop, no new process. 3D renders into an offscreen WebGL
   canvas that the 2D pipeline draws like any other layer content.
2. *Blender as a separate render step.* Better path tracing, but it is a heavy
   external dependency, slow per frame and hard to keep frame-exact with the 2D
   timeline.
3. *A hand-written 2.5D (cards in perspective).* Cheap, but it is not real 3D: no
   lighting, shading or solid objects.

## The `scene3d` layer

It is a normal layer (transform, masks, effects, matte, blend, parent) whose
content is a 3D render the size of `size` (default: the comp size; the anchor
defaults to its centre). Units are arbitrary world units, with y up. Every
number, vector and colour can be animated, using the usual keyframes in layer
time.

```json
{ "id": "hero", "type": "scene3d",
  "camera": { "position": [0,1,6], "target": [0,0,0], "fov": 35, "roll": 0,
              "dof": { "focus": 6, "blur": 12 } },
  "environment": { "preset": "studio", "intensity": 1 },
  "background": "#101018",                 // omit = transparent
  "exposure": 1, "toneMapping": "aces",     // aces | neutral | none
  "fog": { "color": "#101018", "near": 8, "far": 30 },
  "lights": [ { "type": "directional", "position": [3,5,4], "intensity": 2, "castShadow": true } ],
  "objects": [
    { "id": "cube", "geometry": { "type": "box", "size": [1,1,1], "radius": 0.1 },
      "material": { "color": "#ff4f8b", "roughness": 0.3 },
      "position": [0,0,0], "rotation": [0,45,0], "scale": [1,1,1] } ] }
```

- **Geometry:** box (with rounded `radius`), sphere, plane, torus (`arc`),
  cylinder (cone when `radiusTop` is 0), capsule, `text` (extruded; font asset
  or built-in), `svg` (an SVG image asset extruded by `depth`), `model` (a .glb
  `model` asset). Omit `geometry` for an empty group that others can parent to.
- **Material:** `standard` (default) or `physical`: color, roughness,
  metalness, emissive, emissiveIntensity, opacity, transmission/ior/thickness
  (glass), clearcoat, map (an image asset), wireframe, flatShading. Also `basic`
  (unlit) and `shadow` (an invisible floor that only catches shadows).
- **Lights:** ambient, hemisphere, directional, point, spot. Shadows are soft
  (PCF), and `castShadow` / `receiveShadow` are set per object (both default
  true for meshes).
- **Environment:** `studio` is a procedural room environment for reflections
  and soft fill light. It needs no HDR file. `none` turns it off.
- **Camera:** perspective, aimed at `target`. Depth of field is a gather
  blur on depth: `blur` is the blur radius in pixels (at render scale 1) far
  behind the focus plane, and `focus` is the distance from the camera that is
  sharp. Alpha is kept, so a 3D layer over 2D layers stays transparent.

**Determinism.** The render is a pure function of (scene, frame). Geometry is
rebuilt only when its parameters change.

**Constraints.** Original look only. three.js is a dependency and is
served to the page through an import map. The renderer loads it only when a
scene has a 3D layer.

**Studio.** 3D layers appear in the timeline like any other layer, and every
animated 3D property shows as a keyframe row. The properties panel edits the
camera, the lights and each object's transform and material colour. The JSON
tab covers everything else.

**Left to the builder:** the exact DOF sampling pattern, defaults for unset
light parameters, and the font used when a text object names no font asset.
