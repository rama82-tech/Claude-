# CITRA FIZZ: 8-second can-soda ad (Blender)

An orange-soda commercial built entirely from one Python script. There are no model files or textures to download.

> **CITRA FIZZ is a made-up placeholder brand.** To use your own product, change the label colours, can text and end-card text in `build_soda_ad.py`. Don't copy a real brand's logo or packaging.

## Storyboard (16:9, 30 fps, 240 frames)

| Time | Frames | What happens |
|---|---|---|
| 0.0 - 2.0 s | 1-60 | Dark backdrop. The can rises and spins into view while the rim lights fade up. Cold condensation drops cover the label. |
| 1.3 - 3.0 s | 40-90 | **Hero shot:** two jets of orange soda arc up from behind the can and crash together just above it. |
| 3.0 - 5.0 s | 90-150 | The splash falls back down behind and around the can while the camera slowly pushes in. |
| 5.0 - 6.5 s | 150-200 | The can turns to face the camera. The label is clean and readable. |
| 6.5 - 8.0 s | 196-240 | The camera slides so the can sits on the left third. **"CITRA FIZZ"** and *"Taste the sunshine."* pop in. Holds on the product for the last second. |

## What's in the scene

- **Can:** lathed aluminium body (real 12 oz proportions, at 20x scale), a pull tab, and a procedural label (orange gradient, white wave band, clear coat). The title and "ORANGE SODA" text are wrapped onto the can.
- **Condensation:** a Geometry Nodes modifier scatters two sizes of flattened glass droplets, only on the label.
- **Splash:** Mantaflow liquid. Two inflow jets fire for frames 40-66, and an invisible cylinder stands in for the can as the collision object. The liquid is an orange glass material with volume absorption.
- **Lighting:** a soft key light, a cool fill, warm and cool rim strips, and a top light. The backdrop is a warm radial glow fading to navy that stays centred behind the can.
- **Camera:** 85 mm with depth of field focused on the label. It does an eased orbit and push-in, then slides over for the end card. Motion blur is on, with AgX Medium High Contrast colour.

## How to run

You need Blender 4.2 LTS or newer, from blender.org. Linux distro packages such as Ubuntu's `blender` 4.0 crash in Mantaflow, and the `pip install bpy` module has no working Mantaflow.

```bash
# 1. Quick preview: 640x360, low samples, fluid resolution 64 (bake about 2 min on 4 CPU cores)
blender -b -P build_soda_ad.py -- --out out --preview --bake
blender -b out/soda_ad.blend -o //frames/frame_#### -F PNG -a
ffmpeg -framerate 30 -i out/frames/frame_%04d.png -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -pix_fmt yuv420p -crf 18 preview.mp4

# 2. Final: 1920x1080, 256 samples, fluid resolution 160, finer liquid mesh
blender -b -P build_soda_ad.py -- --out final --bake --render
```

- Building without `--bake` gives you an editable `soda_ad.blend`. You can open it, bake from the Physics tab (Domain > Bake All), and render from the UI.
- Always render **from the saved .blend** after baking (or pass `--render` / `--stills` in the same command as `--bake`). Running the script again rebuilds the scene and doesn't know about the bake.
- Overrides: `--res 128` (fluid resolution), `--samples 128`, `--scale 50` (resolution %), `--stills 60,95,230`.
- A GPU is picked up automatically (OptiX, CUDA, HIP, Metal or oneAPI). On CPU, the final 1080p render is slow, roughly 1-3 minutes per frame.

## Tweaks

| Want | Change |
|---|---|
| Bigger or smaller splash | `fs.velocity_coord` in `build_splash` (the Z value is the height) |
| Splash closer or further behind the can | the jets' `location` Y (`2.45`). Lower values wrap the soda around the can but cover the label |
| Longer pour | the `use_inflow` keyframes (`SPLASH_START + 26`) |
| Different flavour | `ORANGE*` colours at the top, `Soda` material colour and absorption |
| More or fewer drops | the densities in `add_condensation` (`8.0`, `120.0`) |
| Your own label | swap the procedural label for an image texture on material slot 1 (`Label`), using cylindrical UVs |
| Vertical 9:16 | `resolution_x/y = 1080, 1920`, then move the end-card text under the can (`build_end_card`) |
