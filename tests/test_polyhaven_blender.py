"""Offline tests: the Poly Haven API is mocked, the Blender bridge is a fake socket server."""
import json
import os
import socket
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))
from polyhaven_blender_mcp import blender_client as bc  # noqa: E402
from polyhaven_blender_mcp import polyhaven as ph  # noqa: E402

ASSETS = {
    "roof_tiles_x": {"name": "Roof Tiles X", "tags": ["roof", "terracotta"], "categories": ["roofing"], "download_count": 5},
    "brick_wall_y": {"name": "Brick Wall Y", "tags": ["brick", "red"], "categories": ["brick"], "download_count": 50},
    "brick_old": {"name": "Old Stones", "tags": ["brick"], "categories": ["brick"], "download_count": 500},
}
TEX_FILES = {
    "Diffuse": {"1k": {"jpg": {"url": "https://x/d_1k.jpg"}}, "2k": {"jpg": {"url": "https://x/d_2k.jpg"}}},
    "Rough": {"1k": {"jpg": {"url": "https://x/r_1k.jpg"}}},
    "nor_gl": {"1k": {"png": {"url": "https://x/n_1k.png"}}},
}


class SearchTests(unittest.TestCase):
    def test_ranking_prefers_name_match_then_popularity(self):
        with mock.patch.object(ph, "_get_json", return_value=ASSETS):
            hits = ph.search("textures", "brick wall")
        self.assertEqual(hits[0]["id"], "brick_wall_y")  # matches both tokens
        self.assertEqual(hits[1]["id"], "brick_old")  # tag-only match; roof_tiles_x matches nothing
        self.assertNotIn("roof_tiles_x", [h["id"] for h in hits])

    def test_find_best_falls_through_queries(self):
        with mock.patch.object(ph, "_get_json", return_value=ASSETS):
            self.assertEqual(ph.find_best("textures", ["nonexistent", "terracotta"]), "roof_tiles_x")
            self.assertIsNone(ph.find_best("textures", ["zzz"]))

    def test_bad_type(self):
        with self.assertRaises(ph.PolyHavenError):
            ph.search("materials", "x")


class DownloadTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(os.environ, {"POLYHAVEN_CACHE": self.tmp.name})
        self.env.start()
        self.fetched = []

        def fake_dl(url, dest):
            self.fetched.append(url)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(b"x")
            return dest

        self.dl = mock.patch.object(ph, "_download", side_effect=fake_dl)
        self.dl.start()

    def tearDown(self):
        self.dl.stop()
        self.env.stop()
        self.tmp.cleanup()

    def test_texture_maps_and_nearest_resolution(self):
        with mock.patch.object(ph, "get_files", return_value=TEX_FILES):
            maps = ph.download_texture("t", "2k")
        self.assertEqual(set(maps), {"color", "rough", "normal"})  # no disp in this asset
        self.assertIn("https://x/d_2k.jpg", self.fetched)  # exact res where present
        self.assertIn("https://x/r_1k.jpg", self.fetched)  # nearest where not
        self.assertIn("https://x/n_1k.png", self.fetched)  # png fallback

    def test_texture_without_colour_is_rejected(self):
        with mock.patch.object(ph, "get_files", return_value={"Rough": TEX_FILES["Rough"]}):
            with self.assertRaises(ph.PolyHavenError):
                ph.download_texture("t")

    def test_model_includes_and_traversal_guard(self):
        files = {"gltf": {"1k": {"gltf": {"url": "https://x/m.gltf", "include": {"textures/a.jpg": {"url": "https://x/a.jpg"}}}}}}
        with mock.patch.object(ph, "get_files", return_value=files):
            path = ph.download_model("m")
        self.assertTrue(path.endswith("m.gltf"))
        self.assertIn("https://x/a.jpg", self.fetched)
        evil = {"gltf": {"1k": {"gltf": {"url": "https://x/m.gltf", "include": {"../../escape": {"url": "https://x/e"}}}}}}
        with mock.patch.object(ph, "get_files", return_value=evil):
            with self.assertRaises(ph.PolyHavenError):
                ph.download_model("m2")

    def test_hdri(self):
        files = {"hdri": {"2k": {"hdr": {"url": "https://x/sky_2k.hdr"}}}}
        with mock.patch.object(ph, "get_files", return_value=files):
            self.assertTrue(ph.download_hdri("sky", "4k").endswith("sky_2k.hdr"))


class ClientTests(unittest.TestCase):
    def _fake_bridge(self, reply):
        srv = socket.socket()
        srv.bind(("127.0.0.1", 0))
        srv.listen(1)
        got = {}

        def run():
            c, _ = srv.accept()
            buf = b""
            while not buf.endswith(b"\n"):
                buf += c.recv(4096)
            got["req"] = json.loads(buf)
            c.sendall(json.dumps(reply).encode() + b"\n")
            c.close()
            srv.close()

        threading.Thread(target=run, daemon=True).start()
        return srv.getsockname()[1], got

    def test_roundtrip(self):
        port, got = self._fake_bridge({"status": "ok", "result": "pong"})
        self.assertEqual(bc.send("ping", port=port), "pong")
        self.assertEqual(got["req"], {"type": "ping", "params": {}})

    def test_error_reply_raises(self):
        port, _ = self._fake_bridge({"status": "error", "message": "boom"})
        with self.assertRaisesRegex(bc.BlenderError, "boom"):
            bc.send("execute_code", {"code": "1/0"}, port=port)

    def test_unreachable_gives_actionable_message(self):
        s = socket.socket()
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
        s.close()
        with self.assertRaisesRegex(bc.BlenderError, "Start server"):
            bc.send("ping", port=port)


if __name__ == "__main__":
    unittest.main()
