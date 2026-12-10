# Weapon and food models from Scenario

The game looks here for these files and uses them in place of its code-built stand-ins:

| file          | item           | in game                                              |
|---------------|----------------|------------------------------------------------------|
| `shotgun.glb` | pump shotgun   | pickup in the yard; 8 pellets, 6 shells a load        |
| `machete.glb` | machete        | pickup in the store; melee swing, 60 damage           |
| `beans.glb`   | can of beans   | food, heals 25                                       |
| `ration.glb`  | ration pack    | food, heals 50                                       |
| `shells.glb`  | box of shells  | +12 shotgun shells (optional; the stand-in is fine)   |

Each model is centred and scaled to its real size. A weapon's longest side is turned to point
forward in the survivor's hand (`scripts/items.gd`). If a weapon comes out back to front, turn
it 180° in Blender and export again.

## How they were (to be) generated

Scenario, model **Claude Opus 5.5 3D** (`model_scenario-claude-opus-5-5-3d`), text to 3D with no
images, `outputFormat: glb`, `topology: triangles`.

| item    | buildEffort | faceBudget | quoted cost |
|---------|-------------|------------|-------------|
| shotgun | high        | 15000      | 300 CU      |
| machete | high        | 10000      | 300 CU      |
| beans   | standard    | 5000       | 100 CU      |
| ration  | standard    | 5000       | 100 CU      |

Prompts:

- **shotgun:** A worn pump-action shotgun for a realistic zombie survival game: dark gunmetal
  barrel, magazine tube and receiver with scratches and light rust at the edges, scuffed walnut
  wooden stock and pump grip, trigger and trigger guard. Real-world scale, about 1 m long, barrel
  pointing along +X, lying horizontally. Named parts: barrel, magazine_tube, receiver, stock, pump,
  trigger_guard.
- **machete:** A machete for a realistic zombie survival game: long slightly curved steel blade
  with a worn, scratched edge and dark dried stains near the tip, black riveted polymer handle
  wrapped with frayed olive paracord, small lanyard hole. Real-world scale, about 60 cm long, blade
  pointing along +X, lying flat. Named parts: blade, handle, rivets, cord_wrap.
- **beans:** A dented tin can of baked beans for a realistic zombie survival game: steel can with
  ribbed sides, a faded and slightly torn orange paper label reading BEANS, a ring-pull lid, small
  dents and rust spots on the rims. Real-world scale, about 11 cm tall, standing upright. Named
  parts: can, label, lid, pull_ring.
- **ration:** A military field ration pack (MRE) for a realistic zombie survival game: a sealed
  olive-drab plastic pouch, slightly crumpled, with a printed black stencil label reading RATION
  and a heat-sealed top edge with tear notches, and a small brown spoon packet tucked under a
  strip of tape. Real-world scale, about 25 cm by 13 cm by 4 cm, lying flat. Named parts: pouch,
  label, seal, spoon_packet, tape.

After downloading, put the GLBs here and run `godot --headless --path . --import` (or open the
project in the editor) so Godot imports them.
