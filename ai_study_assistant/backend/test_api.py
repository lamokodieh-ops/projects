"""API tests through the real Flask app, with a throwaway data folder and the mock models.

They need Flask, NumPy and pypdf, so they are skipped where those are not installed.
"""

import importlib.util
import io
import json
import shutil
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

HAVE_DEPS = all(importlib.util.find_spec(name) for name in ("flask", "numpy", "pypdf"))

if HAVE_DEPS:
    if importlib.util.find_spec("flask_cors") is None:
        # CORS is not under test. A stand-in lets these tests run without flask-cors installed.
        sys.modules["flask_cors"] = types.SimpleNamespace(CORS=lambda *args, **kwargs: None)
    import config
    import db
    import llm_client
    from llm_client import llm
    from rag import store
    from routes import materials as materials_routes

TMP: Path
PATCHES: list = []
APP = None
HEADERS: dict = {}


def setUpModule():
    """Point every data path at a temp folder before app.py runs create_app()."""
    global TMP, APP, HEADERS
    if not HAVE_DEPS:
        return
    TMP = Path(tempfile.mkdtemp(prefix="cortex-tests-"))
    PATCHES.extend(
        [
            mock.patch.object(config, "DATA_DIR", TMP),
            mock.patch.object(config, "UPLOAD_DIR", TMP / "uploads"),
            mock.patch.object(config, "INDEX_DIR", TMP / "indexes"),
            mock.patch.object(config, "DB_PATH", TMP / "study.db"),
            mock.patch.object(db, "DB_PATH", TMP / "study.db"),
            mock.patch.object(store, "INDEX_DIR", TMP / "indexes"),
            mock.patch.object(materials_routes, "UPLOAD_DIR", TMP / "uploads"),
            # Never call a paid model from a test, whatever the local .env says
            mock.patch.object(llm, "mode", "mock"),
            mock.patch.object(llm, "embed_provider", "mock"),
            mock.patch.object(llm_client.time, "sleep", lambda _seconds: None),
        ]
    )
    for patch in PATCHES:
        patch.start()
    import app as app_module

    APP = app_module.create_app()
    HEADERS = {"X-API-Key": config.api_key_provided()}


def tearDownModule():
    if not HAVE_DEPS:
        return
    for patch in reversed(PATCHES):
        patch.stop()
    shutil.rmtree(TMP, ignore_errors=True)


def sse_events(body: str) -> list[tuple[str, dict]]:
    """Parse a text/event-stream body into (event, data) pairs."""
    events = []
    for block in body.strip().split("\n\n"):
        name, data = "message", ""
        for line in block.split("\n"):
            if line.startswith("event:"):
                name = line[6:].strip()
            elif line.startswith("data:"):
                data += line[5:].strip()
        if data:
            events.append((name, json.loads(data)))
    return events


@unittest.skipUnless(HAVE_DEPS, "needs flask, numpy and pypdf")
class ApiTestCase(unittest.TestCase):
    def setUp(self):
        self.client = APP.test_client()

    def add_material(self, text="Mitochondria make most of the ATP in a cell.", title="Cell notes"):
        resp = self.client.post("/api/materials", headers=HEADERS, json={"title": title, "text": text})
        self.assertEqual(resp.status_code, 201, resp.get_data(as_text=True))
        return resp.get_json()["material"]


class UploadIndexingTests(ApiTestCase):
    def test_failed_embedding_leaves_no_material_behind(self):
        before = len(db.list_materials())
        with mock.patch.object(llm, "embed", side_effect=RuntimeError("provider down")), self.assertLogs(
            APP.logger, level="ERROR"
        ):
            resp = self.client.post("/api/materials", headers=HEADERS, json={"title": "Orphan", "text": "Some notes."})
        self.assertEqual(resp.status_code, 502)
        self.assertIn("error", resp.get_json())
        self.assertNotIn("provider down", resp.get_data(as_text=True))
        self.assertEqual(len(db.list_materials()), before)

    def test_failed_or_rejected_upload_keeps_no_file(self):
        uploads = materials_routes.UPLOAD_DIR
        uploads.mkdir(parents=True, exist_ok=True)
        before = set(uploads.iterdir())
        with mock.patch.object(llm, "embed", side_effect=RuntimeError("provider down")), self.assertLogs(
            APP.logger, level="ERROR"
        ):
            failed = self.client.post(
                "/api/materials",
                headers=HEADERS,
                content_type="multipart/form-data",
                data={"file": (io.BytesIO(b"Enzymes speed up reactions."), "enzymes.txt")},
            )
        empty = self.client.post(
            "/api/materials",
            headers=HEADERS,
            content_type="multipart/form-data",
            data={"file": (io.BytesIO(b"   "), "blank.txt")},
        )
        self.assertEqual(failed.status_code, 502)
        self.assertEqual(empty.status_code, 400)
        self.assertEqual(set(uploads.iterdir()), before)

    def test_new_material_can_be_used_right_away(self):
        material = self.add_material()
        resp = self.client.post("/api/generate", headers=HEADERS, json={"material_id": material["id"]})
        self.assertEqual(resp.status_code, 200)
        names = [name for name, _ in sse_events(resp.get_data(as_text=True))]
        self.assertEqual(names[:2], ["meta", "sources"])
        self.assertEqual(names[-1], "done")


if __name__ == "__main__":
    unittest.main()
