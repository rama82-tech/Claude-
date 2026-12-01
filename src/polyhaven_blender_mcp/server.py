"""MCP server: Poly Haven asset tools + Blender control. Run: python -m polyhaven_blender_mcp

Poly Haven tools work standalone. Blender tools need the bridge add-on running in Blender
on the SAME machine as this server (downloaded files are passed to Blender by local path).
"""
from __future__ import annotations

import json
from pathlib import Path

try:  # mcp 1.x
    from mcp.server.fastmcp import FastMCP
except ImportError:  # mcp 2.x renamed it
    from mcp.server.mcpserver import MCPServer as FastMCP

from . import blender_client as bc
from . import polyhaven as ph

HELPERS_DIR = str(Path(__file__).resolve().parent)
mcp = FastMCP("polyhaven-blender")


def _in_blender(snippet: str, **args) -> dict:
    """Run helper code inside Blender. `args` is passed as JSON; assign `result` to return data."""
    code = (
        "import sys, json, importlib\n"
        f"sys.path.insert(0, {HELPERS_DIR!r})\n"
        "import blender_helpers as bh\n"
        "importlib.reload(bh)\n"
        f"A = json.loads({json.dumps(args)!r})\n" + snippet
    )
    return bc.send("execute_code", {"code": code})


# ----------------------------------------------------------------------------- Poly Haven
@mcp.tool()
def polyhaven_search(asset_type: str, query: str = "", category: str = "", limit: int = 10) -> list[dict]:
    """Search Poly Haven (CC0). asset_type: 'textures' | 'hdris' | 'models'. query matches names/tags
    (e.g. 'terracotta roof tiles'). category optional (see polyhaven_categories)."""
    return ph.search(asset_type, query, category or None, limit)


@mcp.tool()
def polyhaven_categories(asset_type: str) -> dict:
    """List categories (with counts) for 'textures', 'hdris' or 'models'."""
    return ph.categories(asset_type)


@mcp.tool()
def polyhaven_asset_info(asset_id: str) -> dict:
    """Metadata for one asset: name, type, tags, authors, available resolutions, etc."""
    return ph.asset_info(asset_id)


@mcp.tool()
def polyhaven_download(asset_id: str, resolution: str = "1k") -> dict:
    """Download an asset (auto-detects texture/hdri/model) into the local cache and return local paths.
    resolution: '1k' | '2k' | '4k' | '8k' (nearest available is used)."""
    t, paths = ph.download_any(asset_id, resolution)
    return {"asset_type": t, "paths": paths}


# ----------------------------------------------------------------------------- Blender
@mcp.tool()
def blender_ping() -> str:
    """Check the Blender bridge is reachable."""
    return bc.send("ping")


@mcp.tool()
def blender_scene_info() -> dict:
    """Summary of the open Blender scene: objects, materials, camera, render settings."""
    return bc.send("scene_info")


@mcp.tool()
def blender_execute(code: str) -> dict:
    """Run Python (bpy available) in Blender's main thread. Print for output; set `result` to return data."""
    return bc.send("execute_code", {"code": code})


@mcp.tool()
def blender_render(filepath: str = "", samples: int = 0) -> dict:
    """Render the current scene to a still image (blocks until done). Empty filepath keeps the scene's."""
    return bc.send("render", {"filepath": filepath, "samples": samples})


@mcp.tool()
def blender_apply_polyhaven_texture(asset_id: str, object_names: list[str], resolution: str = "1k",
                                    tile_size_m: float = 2.0, tint: list[float] | None = None) -> dict:
    """Download a Poly Haven texture and apply it as a PBR material to the named mesh objects.
    tile_size_m = real-world size of one texture tile (uses object-space box mapping, no UVs needed).
    tint = optional [r,g,b] multiply colour (0-1)."""
    maps = ph.download_texture(asset_id, resolution)
    return _in_blender(
        "mat = bh.make_pbr_material(A['name'], A['maps'], tile_m=A['tile'], tint=A['tint'])\n"
        "bh.apply_material(mat, A['objs'])\n"
        "result = {'material': mat.name, 'objects': A['objs']}\n",
        name=f"PH_{asset_id}", maps=maps, tile=tile_size_m, tint=tint, objs=object_names,
    )


@mcp.tool()
def blender_set_polyhaven_hdri(asset_id: str, resolution: str = "2k", strength: float = 1.0,
                               rotation_z_deg: float = 0.0) -> dict:
    """Download a Poly Haven HDRI and use it as the world lighting/background."""
    path = ph.download_hdri(asset_id, resolution)
    return _in_blender("bh.set_hdri(A['p'], A['s'], A['r'])\nresult = A['p']\n",
                       p=path, s=strength, r=rotation_z_deg)


@mcp.tool()
def blender_import_polyhaven_model(asset_id: str, resolution: str = "1k", location: list[float] | None = None,
                                   rotation_z_deg: float = 0.0, scale: float = 1.0) -> dict:
    """Download a Poly Haven model (glTF) and import it, grouped under one empty named after the asset."""
    path = ph.download_model(asset_id, resolution)
    return _in_blender(
        "root = bh.import_gltf(A['p'], tuple(A['loc']), A['rot'], A['scale'], A['name'])\n"
        "result = {'root': root.name, 'children': [c.name for c in root.children_recursive][:50]}\n",
        p=path, loc=location or [0, 0, 0], rot=rotation_z_deg, scale=scale, name=asset_id,
    )


def main() -> None:
    mcp.run()  # stdio transport


if __name__ == "__main__":
    main()
