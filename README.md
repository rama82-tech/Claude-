# Poly Haven + Blender MCP server for Claude Code

Lets Claude Code search/download [Poly Haven](https://polyhaven.com) assets (CC0 textures, HDRIs, models)
and drive a running Blender. Also includes `scenes/kavini_villa.py`, a tropical-villa scene that builds
its materials, sky and plants from Poly Haven.

```
Claude Code ──stdio──▶ MCP server (src/polyhaven_blender_mcp) ──TCP 127.0.0.1:9877──▶ Blender add-on
                              └── https://api.polyhaven.com  (downloads cached in ~/.cache/polyhaven)
```

The MCP server and Blender must run on the **same machine** (downloaded files are handed to Blender by local path).

## Setup

1. `pip install -e .` (Python 3.10+, works with `mcp` 1.x and 2.x).
2. Blender 3.6+: *Edit > Preferences > Add-ons > Install…* → `blender_addon/mcp_bridge.py`, enable it.
   In the 3D View press **N** → **MCP Bridge** tab → **Start server**. (Off by default and bound to
   127.0.0.1 only, because the bridge can run arbitrary Python in your Blender.)
3. Register with Claude Code: `claude mcp add polyhaven-blender -- python -m polyhaven_blender_mcp`
   (or use the `.mcp.json` in this repo when running Claude Code from its root).

## Tools

| Tool | What it does |
|---|---|
| `polyhaven_search`, `polyhaven_categories`, `polyhaven_asset_info` | Find assets by name/tag |
| `polyhaven_download` | Download any asset to the local cache, returns paths (no Blender needed) |
| `blender_apply_polyhaven_texture` | Texture → PBR material on named objects (object-space box mapping, no UVs needed) |
| `blender_set_polyhaven_hdri` | HDRI as world lighting/background |
| `blender_import_polyhaven_model` | glTF model, grouped under one empty |
| `blender_scene_info`, `blender_execute`, `blender_render`, `blender_ping` | General Blender control |

Env vars: `POLYHAVEN_CACHE`, `BLENDER_MCP_HOST`, `BLENDER_MCP_PORT` (add-on port is set in its panel).

## The villa scene

In Blender: *Scripting > Open* `scenes/kavini_villa.py` > Run. It needs `src/polyhaven_blender_mcp` next to it
(or set `POLYHAVEN_MCP_DIR`). Flags at the top: texture resolution, `ROOF_INDIVIDUAL_TILES`, `USE_PH_MODELS`.
Each asset is chosen by searching Poly Haven for keywords (e.g. "roof tiles", "sunset"); anything not found
falls back to the original flat colours / procedural geometry. Output goes to `output/`, and the console
lists every Poly Haven asset used.

## Tests

`python -m unittest discover -s tests` (offline; Poly Haven and the bridge are mocked).

## Status

Tested: search/download logic (mocked API), bridge protocol (stubbed `bpy`), tool registration on mcp 1.x and 2.x.
**Not yet run against live Poly Haven or inside Blender** — the development sandbox blocked both.
