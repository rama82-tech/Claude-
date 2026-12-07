# Blender promo ad (26 s, 3D + flat UI)

A motion-graphics promo for Blender, structured like the SaaSWAVE course promo:
DM pile-up → room → laptop reveal → click **Render** → burst → sketch world → speed-line donut →
storyboard → question sticky notes → sky answers → starter-project folder → website UI → kinetic type → end card.

## Files
| File | What it is |
|---|---|
| `models.py` | Every model, built in Blender from code: laptop (keys, trackpad, hinge, bezel, webcam, animatable lid), desk, lamp, plant, mug, DM card, cursor, Render button, donut with sprinkles, folder, sticky note, storyboard, cloud, generic 3D mark |
| `models.blend` | All models laid out in one scene, ready to open in Blender |
| `models_lineup.png`, `laptop_closeup.png` | Preview renders of the models |
| `build2.py` | Builds the 11 3D shots (cameras bound to markers) and renders frames |
| `blender_ad_scene.blend` | The full animated ad scene (frames 1–475, 24 fps) |
| `build3.py` | **Luminous restyle** (from OpenMotion's "Luminous product announcement" motion.md): near-black base, drifting glass panes with bright edges, green light sweeps, aurora, white light type. Runs build2's scene, remaps materials, renders |
| `assemble2.py` | Luminous finish: dark glass UI, sweep-revealed type, end card, bloom, grain, score, MP4 exports |
| `assemble3.py` | **Fast cut**: every frame rendered with motion blur, expo-snap camera moves (in build3), whip-pan smears on each cut, zoom punches on hits, 1.5x faster 2D, 128 bpm score |
| `assemble.py` | Adds the 2D UI, kinetic type and end card, letterbox, grain and vignette, synthesizes the music, and exports 16:9 / 9:16 / 1:1 MP4s mastered to -14 LUFS |

## Rebuild
```
pip install bpy            # Blender 5.3 as a Python module
python3 showcase.py 32     # models.blend + previews
python3 build2.py -- r 960 10 all blender_ad_scene.blend   # 3D frames on twos into r/
python3 assemble.py        # final MP4s (pastel version)
python3 build3.py -- r 960 8 all blender_ad_scene.blend && python3 assemble2.py   # luminous version
FULL=1 python3 build3.py -- r 960 6 all blender_ad_scene.blend && python3 assemble3.py   # luminous, fast cut
```
