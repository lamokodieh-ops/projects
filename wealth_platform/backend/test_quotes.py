import importlib
import importlib.util
import os
import sys
import types
import unittest
from unittest import mock

HAS_REQUESTS = importlib.util.find_spec("requests") is not None


def load_quotes():
    """Import quotes.py. Without Flask-SQLAlchemy installed, stand in for models.py,
    which these tests never touch."""
    try:
        import flask_sqlalchemy  # noqa: F401
    except ImportError:
        stub = types.ModuleType("models")
        stub.QuoteCache = stub.db = None
        with mock.patch.dict(sys.modules, {"models": stub}):
            sys.modules.pop("quotes", None)
            return importlib.import_module("quotes")
    return importlib.import_module("quotes")


@unittest.skipUnless(HAS_REQUESTS, "requests is not installed")
class PolygonKeyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.quotes = load_quotes()

    def test_key_stays_out_of_the_url_and_the_logs(self):
        requests = self.quotes.requests
        sent = []

        def failing_get(url, **kwargs):
            # requests puts the full URL, query string included, in its error messages.
            full_url = requests.Request("GET", url, params=kwargs.get("params")).prepare().url
            sent.append((full_url, kwargs.get("headers") or {}))
            raise requests.ConnectionError(f"Max retries exceeded with url: {full_url}")

        with mock.patch.object(self.quotes._SESSION, "get", side_effect=failing_get):
            with mock.patch("builtins.print") as printed:
                self.assertIsNone(self.quotes._lookup_polygon("AAPL", "secret-polygon-key"))

        full_url, headers = sent[0]
        self.assertNotIn("secret-polygon-key", full_url)
        self.assertEqual(headers.get("Authorization"), "Bearer secret-polygon-key")
        logged = " ".join(str(call) for call in printed.call_args_list)
        self.assertNotIn("secret-polygon-key", logged)

    def test_alpha_vantage_key_is_never_sent_to_polygon(self):
        env = {"ALPHA_VANTAGE_API_KEY": "alpha-vantage-key", "POLYGON_API_KEY": ""}
        with mock.patch.dict(os.environ, env):
            self.assertEqual(self.quotes._api_key(), "")


if __name__ == "__main__":
    unittest.main()
