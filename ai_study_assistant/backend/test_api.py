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


class MalformedInputTests(ApiTestCase):
    def post(self, path, body):
        return self.client.post(path, headers=HEADERS, json=body)

    def assert_400(self, resp):
        self.assertEqual(resp.status_code, 400, resp.get_data(as_text=True))
        self.assertIsInstance(resp.get_json().get("error"), str)

    def test_material_fields_must_be_text(self):
        self.assert_400(self.post("/api/materials", {"title": "Notes", "text": 123}))
        self.assert_400(self.post("/api/materials", {"title": ["Notes"], "text": "Real notes."}))
        self.assert_400(self.post("/api/materials", ["not", "an", "object"]))

    def test_generate_fields_must_be_text(self):
        material_id = self.add_material()["id"]
        self.assert_400(self.post("/api/generate", {"material_id": material_id, "task": 5}))
        self.assert_400(self.post("/api/generate", {"material_id": material_id, "question": ["why"]}))
        self.assert_400(self.post("/api/generate", [material_id]))

    def test_quiz_fields_must_be_well_formed(self):
        material_id = self.add_material()["id"]
        quiz = self.post("/api/quiz/start", {"material_id": material_id}).get_json()
        self.assert_400(self.post("/api/quiz/grade", {"session_id": quiz["session_id"], "index": 0, "answer": 7}))
        self.assert_400(self.post("/api/quiz/start", ["oops"]))
        infinite_id = self.client.post(
            "/api/quiz/start",
            headers={**HEADERS, "Content-Type": "application/json"},
            data='{"material_id": Infinity}',
        )
        self.assert_400(infinite_id)

    def test_question_and_answer_have_a_length_cap(self):
        material_id = self.add_material()["id"]
        long_question = "x" * (config.MAX_QUESTION_CHARS + 1)
        self.assert_400(self.post("/api/generate", {"material_id": material_id, "question": long_question}))
        quiz = self.post("/api/quiz/start", {"material_id": material_id}).get_json()
        long_answer = "x" * (config.MAX_ANSWER_CHARS + 1)
        self.assert_400(
            self.post("/api/quiz/grade", {"session_id": quiz["session_id"], "index": 0, "answer": long_answer})
        )

    def test_well_formed_requests_still_work(self):
        material_id = self.add_material()["id"]
        resp = self.post("/api/generate", {"material_id": material_id, "task": " Summary ", "question": "What makes ATP?"})
        self.assertEqual(resp.status_code, 200)
        quiz = self.post("/api/quiz/start", {"material_id": material_id}).get_json()
        graded = self.post("/api/quiz/grade", {"session_id": quiz["session_id"], "index": 0, "answer": "ATP"})
        self.assertEqual(graded.status_code, 200)
        self.assertIn("score", graded.get_json())


class ErrorResponseTests(ApiTestCase):
    def test_unknown_route_answers_in_json(self):
        resp = self.client.get("/api/nope", headers=HEADERS)
        self.assertEqual(resp.status_code, 404)
        self.assertEqual(resp.get_json(), {"error": "Not Found"})

    def test_wrong_method_answers_in_json_and_keeps_allow_header(self):
        resp = self.client.get("/api/generate", headers=HEADERS)
        self.assertEqual(resp.status_code, 405)
        self.assertIn("error", resp.get_json())
        self.assertIn("POST", resp.headers.get("Allow", ""))

    def test_unexpected_error_is_logged_and_answered_in_json(self):
        with mock.patch("routes.materials.list_materials", side_effect=RuntimeError("disk at /srv/secret")), self.assertLogs(
            APP.logger, level="ERROR"
        ):
            resp = self.client.get("/api/materials", headers=HEADERS)
        self.assertEqual(resp.status_code, 500)
        self.assertEqual(resp.get_json(), {"error": "Something went wrong. Try again."})
        self.assertNotIn("/srv/secret", resp.get_data(as_text=True))


class RequestSizeTests(ApiTestCase):
    def test_oversized_body_is_refused_before_it_is_read(self):
        before = len(db.list_materials())
        body = json.dumps({"title": "Huge", "text": "x" * (config.MAX_UPLOAD_BYTES + 2 * 1024 * 1024)})
        resp = self.client.post("/api/materials", headers={**HEADERS, "Content-Type": "application/json"}, data=body)
        self.assertEqual(resp.status_code, 413)
        self.assertIn("error", resp.get_json())
        self.assertEqual(len(db.list_materials()), before)

    def test_file_just_over_the_limit_still_gets_the_upload_message(self):
        resp = self.client.post(
            "/api/materials",
            headers=HEADERS,
            content_type="multipart/form-data",
            data={"file": (io.BytesIO(b"x" * (config.MAX_UPLOAD_BYTES + 1)), "big.txt")},
        )
        self.assertEqual(resp.status_code, 413)
        self.assertIn("File too large", resp.get_json()["error"])


class StreamErrorTests(ApiTestCase):
    def test_stream_error_is_logged_and_kept_off_the_page(self):
        material_id = self.add_material()["id"]

        def failing_stream(messages, task="explain"):
            yield "Partial "
            raise RuntimeError("Incorrect API key provided: sk-proj-****abcd")

        with mock.patch.object(llm, "stream_chat", side_effect=failing_stream), self.assertLogs(
            APP.logger, level="ERROR"
        ) as logs:
            resp = self.client.post("/api/generate", headers=HEADERS, json={"material_id": material_id})
            body = resp.get_data(as_text=True)  # the stream runs while it is read
        name, data = sse_events(body)[-1]
        self.assertEqual(name, "error")
        self.assertTrue(data["error"])
        self.assertNotIn("sk-proj", body)
        self.assertIn("Incorrect API key", "\n".join(logs.output))


class EmbeddingModelChangeTests(ApiTestCase):
    def test_reading_still_works_after_the_embedding_model_changes(self):
        material_id = self.add_material()["id"]  # indexed with the 384-dim mock vectors

        def wide_vectors(texts):  # stands in for a 1536-dim model such as OpenAI's
            return [[1.0] + [0.0] * 1535 for _ in texts]

        with mock.patch.object(llm, "embed_provider", "openai"), mock.patch.object(
            llm, "embed", side_effect=wide_vectors
        ):
            generate = self.client.post("/api/generate", headers=HEADERS, json={"material_id": material_id})
            body = generate.get_data(as_text=True)
            quiz = self.client.post("/api/quiz/start", headers=HEADERS, json={"material_id": material_id})
            current_model = llm.embed_model
        self.assertEqual(generate.status_code, 200)
        names = [name for name, _ in sse_events(body)]
        self.assertIn("sources", names)
        self.assertEqual(names[-1], "done")
        self.assertEqual(quiz.status_code, 200)
        rebuilt = store.MaterialStore(material_id)
        self.assertEqual(rebuilt.indexed_model(), current_model)
        self.assertEqual(store.np.load(rebuilt.vectors_path).shape[1], 1536)

    def test_index_from_before_models_were_recorded_is_rebuilt_once(self):
        material_id = self.add_material()["id"]
        saved = store.MaterialStore(material_id)
        saved.model_path.unlink()  # what an index made by an older version looks like
        with mock.patch.object(llm, "embed", wraps=llm.embed) as embed:
            first = self.client.post("/api/generate", headers=HEADERS, json={"material_id": material_id})
            first.get_data()
            second = self.client.post("/api/generate", headers=HEADERS, json={"material_id": material_id})
            second.get_data()
        self.assertEqual((first.status_code, second.status_code), (200, 200))
        self.assertEqual(saved.indexed_model(), llm.embed_model)
        self.assertEqual(embed.call_count, 3)  # rebuild once, then one query embedding per request

    def test_index_is_not_rebuilt_when_the_model_is_unchanged(self):
        material_id = self.add_material()["id"]
        with mock.patch.object(llm, "embed", wraps=llm.embed) as embed:
            self.client.post("/api/generate", headers=HEADERS, json={"material_id": material_id}).get_data()
        self.assertEqual(embed.call_count, 1)  # only the query


def tiny_pdf(text: str) -> bytes:
    """A one-page PDF that shows `text`, with a correct cross-reference table."""
    stream = f"BT /F1 18 Tf 72 700 Td ({text}) Tj ET".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R"
        b" /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(stream), stream),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, xref)
    return bytes(out)


class UnreadableFileTests(ApiTestCase):
    def upload(self, data: bytes, name: str):
        return self.client.post(
            "/api/materials",
            headers=HEADERS,
            content_type="multipart/form-data",
            data={"file": (io.BytesIO(data), name)},
        )

    def test_broken_pdf_gets_a_clear_400(self):
        with self.assertLogs(APP.logger, level="WARNING"):
            resp = self.upload(b"this is not a pdf", "notes.pdf")
        self.assertEqual(resp.status_code, 400)
        self.assertIn("PDF", resp.get_json()["error"])

    def test_readable_pdf_still_works(self):
        resp = self.upload(tiny_pdf("Photosynthesis makes sugar from light."), "biology.pdf")
        self.assertEqual(resp.status_code, 201, resp.get_data(as_text=True))
        material = resp.get_json()["material"]
        self.assertEqual(material["source_type"], "pdf")
        self.assertGreater(material["char_count"], 10)

    def test_unsupported_file_type_is_refused(self):
        before = len(db.list_materials())
        resp = self.upload(b"\x89PNG\r\n\x1a\n" + bytes(range(256)) * 4, "diagram.png")
        self.assertEqual(resp.status_code, 400)
        self.assertIn("error", resp.get_json())
        self.assertEqual(len(db.list_materials()), before)

    def test_text_and_markdown_files_are_read(self):
        for name in ("notes.txt", "notes.md", "NOTES.TXT"):
            with self.subTest(name=name):
                resp = self.upload(b"Osmosis moves water across a membrane.", name)
                self.assertEqual(resp.status_code, 201, resp.get_data(as_text=True))


if __name__ == "__main__":
    unittest.main()
