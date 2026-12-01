"""Poly Haven API client (standard library only).

Deliberately dependency-free and free of package-relative imports so the very same
file can be used by the MCP server *and* imported from inside Blender's bundled Python
(see scenes/kavini_villa.py).

Poly Haven assets are CC0. API docs: https://github.com/Poly-Haven/Public-API
"""
from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://api.polyhaven.com"
HEADERS = {"User-Agent": "polyhaven-blender-mcp/0.1"}
ASSET_TYPES = ("hdris", "textures", "models")
_TYPE_BY_CODE = {0: "hdris", 1: "textures", 2: "models"}

# logical map name -> Poly Haven keys, in order of preference
TEXTURE_MAP_KEYS = {
    "color": ("Diffuse", "diff", "Color"),
    "rough": ("Rough", "rough"),
    "normal": ("nor_gl",),
    "disp": ("Displacement", "Disp"),
    "ao": ("AO",),
    "metal": ("Metal",),
}
DEFAULT_MAPS = ("color", "rough", "normal", "disp")


class PolyHavenError(RuntimeError):
    pass


def cache_dir() -> Path:
    d = Path(os.environ.get("POLYHAVEN_CACHE") or Path.home() / ".cache" / "polyhaven")
    d.mkdir(parents=True, exist_ok=True)
    return d


def _get_json(path: str, params: dict | None = None, timeout: int = 30):
    url = API + path + ("?" + urllib.parse.urlencode(params) if params else "")
    req = urllib.request.Request(url, headers=HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.load(r)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as e:
        raise PolyHavenError(f"Poly Haven request failed for {url}: {e}") from e


def _check_type(asset_type: str) -> str:
    if asset_type not in ASSET_TYPES:
        raise PolyHavenError(f"asset_type must be one of {ASSET_TYPES}, got {asset_type!r}")
    return asset_type


# --------------------------------------------------------------------------- search
def categories(asset_type: str) -> dict:
    return _get_json(f"/categories/{_check_type(asset_type)}")


def asset_info(asset_id: str) -> dict:
    info = _get_json(f"/info/{asset_id}")
    info["id"] = asset_id
    info["asset_type"] = _TYPE_BY_CODE.get(info.get("type"))
    return info


def search(asset_type: str, query: str = "", category: str | None = None, limit: int = 10) -> list[dict]:
    """Fuzzy search by name/id/tags. Ranked by match score, then popularity."""
    params = {"t": _check_type(asset_type)}
    if category:
        params["c"] = category
    assets = _get_json("/assets", params)
    tokens = [t for t in re.split(r"[\s,]+", query.lower()) if t]
    results = []
    for aid, info in assets.items():
        name = str(info.get("name", "")).lower()
        tags = [str(t).lower() for t in info.get("tags", [])]
        score = 0
        for t in tokens:
            if t in aid.lower() or t in name:
                score += 3
            if t in tags:
                score += 2
            elif any(t in x for x in tags):
                score += 1
        if tokens and score == 0:
            continue
        results.append(
            {
                "id": aid,
                "name": info.get("name", aid),
                "score": score,
                "categories": info.get("categories", []),
                "tags": info.get("tags", []),
                "downloads": info.get("download_count", 0),
            }
        )
    results.sort(key=lambda r: (-r["score"], -r["downloads"]))
    return results[: max(1, limit)]


def find_best(asset_type: str, queries, category: str | None = None) -> str | None:
    """First query that yields a hit wins; returns an asset id or None."""
    if isinstance(queries, str):
        queries = [queries]
    for q in queries:
        hits = search(asset_type, q, category, limit=1)
        if hits:
            return hits[0]["id"]
    return None


# --------------------------------------------------------------------------- files
def get_files(asset_id: str) -> dict:
    return _get_json(f"/files/{asset_id}")


def _res_num(r: str) -> int:
    return int(r.rstrip("k"))


def _nearest_res(available, want: str) -> str:
    if want in available:
        return want
    return min(available, key=lambda r: abs(_res_num(r) - _res_num(want)))


def _pick_format(formats: dict, prefs):
    for p in prefs:
        if p in formats:
            return p, formats[p]
    k = next(iter(formats))
    return k, formats[k]


def _download(url: str, dest: Path) -> Path:
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(url, headers=HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
            while chunk := r.read(1 << 16):
                f.write(chunk)
    except (urllib.error.URLError, TimeoutError) as e:
        tmp.unlink(missing_ok=True)
        raise PolyHavenError(f"download failed for {url}: {e}") from e
    tmp.replace(dest)
    return dest


def download_texture(asset_id: str, res: str = "1k", maps=DEFAULT_MAPS, fmt: str = "jpg") -> dict[str, str]:
    """Download PBR maps. Returns {logical_map: local_path}; maps the asset lacks are omitted."""
    files = get_files(asset_id)
    out: dict[str, str] = {}
    for logical in maps:
        key = next((k for k in TEXTURE_MAP_KEYS[logical] if k in files), None)
        if key is None:
            continue
        by_res = files[key]
        r = _nearest_res(by_res, res)
        # normals/displacement are often exr/png-only at some resolutions
        prefs = (fmt, "png", "jpg", "exr")
        _, info = _pick_format(by_res[r], prefs)
        dest = cache_dir() / "textures" / asset_id / r / f"{logical}_{Path(urllib.parse.urlparse(info['url']).path).name}"
        out[logical] = str(_download(info["url"], dest))
    if "color" not in out:
        raise PolyHavenError(f"{asset_id!r} has no colour/diffuse map (is it a texture?)")
    return out


def download_hdri(asset_id: str, res: str = "2k") -> str:
    files = get_files(asset_id)
    if "hdri" not in files:
        raise PolyHavenError(f"{asset_id!r} is not an HDRI")
    r = _nearest_res(files["hdri"], res)
    _, info = _pick_format(files["hdri"][r], ("hdr", "exr"))
    dest = cache_dir() / "hdris" / asset_id / r / Path(urllib.parse.urlparse(info["url"]).path).name
    return str(_download(info["url"], dest))


def download_model(asset_id: str, res: str = "1k") -> str:
    """Download a glTF model with its bin/texture includes. Returns the .gltf path."""
    files = get_files(asset_id)
    if "gltf" not in files:
        raise PolyHavenError(f"{asset_id!r} has no glTF download (is it a model?)")
    r = _nearest_res(files["gltf"], res)
    entry = files["gltf"][r]["gltf"]
    root = (cache_dir() / "models" / asset_id / r).resolve()
    main = _download(entry["url"], root / Path(urllib.parse.urlparse(entry["url"]).path).name)
    for rel, inc in (entry.get("include") or {}).items():
        target = (root / rel).resolve()
        if root not in target.parents:  # refuse path traversal from remote data
            raise PolyHavenError(f"unsafe include path in {asset_id!r}: {rel!r}")
        _download(inc["url"], target)
    return str(main)


def download_any(asset_id: str, res: str = "1k"):
    """Detect type and download. Returns (asset_type, path_or_maps)."""
    t = asset_info(asset_id)["asset_type"]
    if t == "textures":
        return t, download_texture(asset_id, res)
    if t == "hdris":
        return t, download_hdri(asset_id, res)
    if t == "models":
        return t, download_model(asset_id, res)
    raise PolyHavenError(f"could not determine asset type for {asset_id!r}")
