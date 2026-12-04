"""Tests for db.py, the SQLite layer. Standard library only, so these also run in CI."""

import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import db


class ConnectionTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for patch in (
            mock.patch.object(db, "DB_PATH", Path(folder.name) / "study.db"),
            mock.patch.object(db, "ensure_dirs", lambda: None),
        ):
            patch.start()
            self.addCleanup(patch.stop)
        db.init_db()

    def test_connection_is_closed_after_its_block(self):
        with db.connect() as conn:
            conn.execute("SELECT 1")
        with self.assertRaises(sqlite3.ProgrammingError):
            conn.execute("SELECT 1")

    def test_writes_are_committed(self):
        created = db.create_material("Cell notes", "text", None, 40, 1)
        self.assertEqual(db.get_material(created["id"])["title"], "Cell notes")

    def test_a_failed_block_is_rolled_back(self):
        with self.assertRaises(RuntimeError):
            with db.connect() as conn:
                conn.execute(
                    "INSERT INTO materials (title, source_type, char_count, chunk_count, created_at)"
                    " VALUES ('Half done', 'text', 1, 1, 'now')"
                )
                raise RuntimeError("stop before the commit")
        self.assertEqual(db.list_materials(), [])


if __name__ == "__main__":
    unittest.main()
