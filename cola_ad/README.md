# Cola bottle ad (Blender)

An 8-second cola bottle commercial, built from one Python script. The sky, lighting and table surface come from [Poly Haven](https://polyhaven.com) (free CC0 assets) and download automatically. Everything else is modelled in code.

> **Branding.** The bottle uses a made-up placeholder brand, **NOVA COLA**. This project doesn't recreate any real brand's logo, label or packaging (Pepsi or anyone else). To show a real product, use label artwork you have the rights to:
> ```bash
> blender -b -P build_cola_ad.py -- --label my_label.png --brand "MY BRAND" --tagline "My line." --cap 1f4fd1
> ```
> `--label` takes a flat wrap-around label image (about 4:1, with the front of the label in the middle). It replaces the placeholder label and its text.

## Weather and surface (Poly Haven)

| `--weather` | Poly Haven HDRI | Look |
|---|---|---|
| `sunset` (default) | Kloppenheim 06 (Pure Sky) | warm pink-gold sky, with amber light glowing through the cola |
| `sunny` | Kloofendal 48d Partly Cloudy (Pure Sky) | blue sky, hard sun shadows |
| `cloudy` | Overcast Soil (Pure Sky) | soft, even overcast light |
| `night` | Moonless Golf | dark trees and night sky, carried by the studio rim lights |
| `studio` | (no download) | the original dark teal backdrop with a floating bottle |

| `--surface` | Poly Haven texture | Maps used |
|---|---|---|
| `wood` (default) | Wood Table 001 | colour, roughness, normal |
| `marble` | Marble 01 | colour, roughness, normal |
| `concrete` | Concrete Floor Worn 001 | colour, roughness, normal |
| `none` | (no table) | |

- Use **any** other Poly Haven asset by its slug (the last part of its polyhaven.com URL): `--hdri venice_sunset --texture wood_table_worn`.
- The script finds the brightest point in the HDRI (the sun, moon or a lamp) and rotates the sky so that light sits just behind and to the right of the bottle, out of frame, as a backlight.
- The sky is visible behind the bottle, softly blurred by a wide-open lens (f/0.6). The table texture is scaled to its real-world size, taken from Poly Haven's asset info.
- With a surface, the bottle stands on the table, and the wave lands and splashes on it (the table is a fluid collision object). The two rim lights only light the bottle (Blender light linking, 4.0+), so they don't streak across the table.
- The end-card text is dark over bright skies and white over night skies, based on the HDRI's measured brightness.
- Downloads are cached in `<out>/polyhaven/`, at 1k for `--preview` and 2k otherwise (`--ph-res 4k` for close-ups).

## Storyboard (16:9, 30 fps, 240 frames)

| Time | Frames | What happens |
|---|---|---|
| 0.0 - 2.0 s | 1-60 | The bottle turns into view on the table, against a soft sky, while the rim lights fade up. (In `studio` mode it rises into frame against a dark teal glow.) Cold condensation drops cover the plastic and the label. |
| 1.3 - 3.3 s | 40-100 | **Hero shot:** a sheet of cola is thrown in from the left, curls over and crashes behind the bottle, catching amber light, then splashes onto the table. |
| 3.3 - 6.0 s | 100-180 | The camera slowly pushes in, and the bottle settles facing the camera. |
| 6.5 - 8.0 s | 196-240 | The camera slides so the bottle sits on the left third, the brand name and tagline pop in, and the shot holds on the product. |

## What's in the scene

- **Bottle:** a lathed 500 ml PET profile (real proportions at 20x scale) with a grip waist, shoulder, neck ring and ridged cap. The plastic is clear with a Solidify modifier for thickness.
- **Cola inside:** a separate mesh filled up to the shoulder, coloured by strong volume absorption so it reads almost black. The flying splash uses a lighter copy of the material, so thin sheets glow amber.
- **Label:** a band with cylindrical UVs. The placeholder is black with silver bands and a cyan swoosh, with the wrapped text "NOVA COLA". With `--label`, your image is used instead.
- **Condensation:** Geometry Nodes put two sizes of flattened glass drops on the outer plastic (below the fill line) and on the label.
- **Wave (Mantaflow):** a tall, thin, invisible "paddle" emitter behind the bottle on the left swings about its base while pouring for 16 frames. Its top moves faster than its bottom, so the thrown sheet curls. An invisible cylinder stands in for the bottle as the collision object. It switches off once the wave has passed, so no liquid sticks to it. With a table, the spilled cola stays on it to the end. In `studio` mode the liquid hides after frame 100.
- **Lighting:** the Poly Haven HDRI, plus a soft key light, a cool fill, two cool rim strips and a top light. The key, fill and top lights are dimmed when a sky is used. In `studio` mode, the backdrop is an emissive radial teal glow that stays centred behind the bottle.
- **Camera:** 70 mm with depth of field on the label, an eased orbit and push-in, then a slide for the end card. Motion blur is on, with AgX Medium High Contrast colour.

## How to run

You need Blender 4.2 LTS or newer from blender.org. Ubuntu's `blender` package and the `pip install bpy` module crash in Mantaflow.

```bash
# Preview: 653x367, fluid resolution 64 (bake about 1.5 min on 4 CPU cores). Needs internet the first time.
blender -b -P build_cola_ad.py -- --out out --preview --bake
blender -b out/cola_ad.blend -o //frames/frame_#### -F PNG -a
ffmpeg -framerate 30 -i out/frames/frame_%04d.png -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -c:v libx264 -pix_fmt yuv420p -crf 18 preview.mp4

# Final: 1920x1080, 256 samples, fluid resolution 160, finer liquid mesh
blender -b -P build_cola_ad.py -- --out final --bake --render

# Other looks
blender -b -P build_cola_ad.py -- --out sunny --weather sunny --surface marble --preview --bake
blender -b -P build_cola_ad.py -- --out night --weather night --preview --bake
```

After baking, render **from the saved .blend**, or pass `--render` / `--stills` in the same command as `--bake`. Running the script again rebuilds the scene and loses track of the bake.

## Tweaks

| Want | Change |
|---|---|
| Bigger or taller wave | `fs.velocity_coord`, `fs.velocity_factor` and the paddle size in `build_wave` |
| Wave closer to the bottle (wraps around it) | the paddle's `location` Y (`1.4`). Lower values cover more of the label |
| Darker or lighter cola | the `Density` of the Volume Absorption (`9.0` inside the bottle, `2.8` for the splash) |
| More or fewer drops | the densities in `add_condensation` (`7.0`, `110.0`) |
| Different sky or table | `--weather` / `--surface`, or any Poly Haven slug with `--hdri` / `--texture` |
| Sun in a different place | `target` in `build_world` (the angle the sun is turned to) |
| Brighter or darker sky | `back.inputs["Strength"]` in `build_world` (default 1.0) |
| Stronger or weaker background blur | `aperture_fstop` in `build_camera` (0.6 is very soft) |
| Studio backdrop colour | the colour ramp in the `Backdrop` material (`--weather studio`) |
| 9:16 vertical | `resolution_x/y = 1080, 1920`, then move the end-card text under the bottle |
| Puddle looks chunky in previews | expected at fluid resolution 64. The final resolution (160) gives a thin, smooth spill |
