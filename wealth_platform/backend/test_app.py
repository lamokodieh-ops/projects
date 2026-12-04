"""Route tests for the Fortis API, through Flask's test client.

They need the packages in requirements.txt. Each test gets a fresh app with its own
in-memory database, so nothing touches wealth.db.
"""

import importlib
import importlib.util
import os
import unittest
from datetime import datetime, timedelta
from unittest import mock

NEEDED = ("flask", "flask_cors", "flask_jwt_extended", "flask_sqlalchemy", "dotenv", "requests")
HAS_PACKAGES = all(importlib.util.find_spec(name) is not None for name in NEEDED)

LOCAL_FRONTEND = "http://localhost:5173"
TEST_ENV = {"DATABASE_URL": "sqlite://", "FLASK_ENV": "development"}


def local_env():
    """Local settings for the length of a with block, whatever the shell has set."""
    patch = mock.patch.dict(os.environ, TEST_ENV)
    patch.start()
    for name in ("RENDER", "RAILWAY_ENVIRONMENT", "CORS_ORIGINS"):
        os.environ.pop(name, None)
    return patch


@unittest.skipUnless(HAS_PACKAGES, "the packages in requirements.txt are not installed")
class RouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        patch = local_env()
        try:
            cls.fortis = importlib.import_module("app")
        finally:
            patch.stop()

    def setUp(self):
        patch = local_env()
        self.addCleanup(patch.stop)
        self.app = self.fortis.create_app()
        self.client = self.app.test_client()

    # Helpers

    def register(self, email="ada@example.com", password="secret123"):
        response = self.client.post(
            "/api/auth/register", json={"email": email, "name": "Ada", "password": password}
        )
        self.assertEqual(response.status_code, 201, response.get_json())
        return response.get_json()["access_token"]

    def auth(self, token):
        return {"Authorization": f"Bearer {token}"}

    def login(self, email, password):
        return self.client.post("/api/auth/login", json={"email": email, "password": password})

    # Accounts

    def test_register_then_sign_in(self):
        self.register()
        response = self.login("ada@example.com", "secret123")
        self.assertEqual(response.status_code, 200)
        self.assertIn("access_token", response.get_json())

    def test_register_refuses_a_taken_email_and_bad_input(self):
        self.register()
        again = self.client.post(
            "/api/auth/register", json={"email": "ADA@example.com", "name": "Ada", "password": "secret123"}
        )
        self.assertEqual(again.status_code, 409)
        not_text = self.client.post(
            "/api/auth/register", json={"email": ["a@b.co"], "name": "Ada", "password": "secret123"}
        )
        self.assertEqual(not_text.status_code, 400)
        not_email = self.client.post(
            "/api/auth/register", json={"email": "ada", "name": "Ada", "password": "secret123"}
        )
        self.assertEqual(not_email.status_code, 400)

    def test_sign_in_stops_after_five_wrong_passwords(self):
        self.register()
        for _ in range(5):
            self.assertEqual(self.login("ada@example.com", "wrong-one").status_code, 401)
        blocked = self.login("ada@example.com", "secret123")
        self.assertEqual(blocked.status_code, 429)
        self.assertGreater(int(blocked.headers["Retry-After"]), 0)
        self.assertIn("error", blocked.get_json())

        # Another email is not affected.
        self.register(email="grace@example.com")
        self.assertEqual(self.login("grace@example.com", "secret123").status_code, 200)

    # Sessions

    def test_missing_bad_and_expired_tokens_answer_401_in_json(self):
        missing = self.client.get("/api/dashboard")
        self.assertEqual(missing.status_code, 401)
        self.assertEqual(missing.get_json(), {"error": "Sign in to continue."})

        unreadable = self.client.get("/api/dashboard", headers=self.auth("abc.def.ghi"))
        self.assertEqual(unreadable.status_code, 401)
        self.assertIn("Sign in again", unreadable.get_json()["error"])

        token = self.register()
        with self.app.app_context():
            from flask_jwt_extended import create_access_token, decode_token

            user_id = decode_token(token)["sub"]
            old = create_access_token(identity=user_id, expires_delta=timedelta(seconds=-60))
        expired = self.client.get("/api/dashboard", headers=self.auth(old))
        self.assertEqual(expired.status_code, 401)
        self.assertEqual(expired.get_json(), {"error": "Your session has expired. Sign in again."})

    def test_routes_answer_404_for_a_deleted_user(self):
        token = self.register()
        with self.app.app_context():
            user = self.fortis.User.query.filter_by(email="ada@example.com").first()
            self.fortis.db.session.delete(user)
            self.fortis.db.session.commit()
        headers = self.auth(token)
        for method, path, body in (
            ("get", "/api/dashboard", None),
            ("post", "/api/transactions", {"kind": "income", "amount": 5}),
            ("post", "/api/investments", {"symbol": "AAPL", "shares": 1, "avg_cost": 1}),
        ):
            response = getattr(self.client, method)(path, json=body, headers=headers)
            self.assertEqual(response.status_code, 404, path)
            self.assertEqual(response.get_json(), {"error": "User not found."}, path)

    # Errors and limits

    def test_errors_are_json(self):
        unknown = self.client.get("/api/nothing-here")
        self.assertEqual(unknown.status_code, 404)
        self.assertEqual(unknown.get_json(), {"error": "Not Found"})

        wrong_method = self.client.put("/api/health")
        self.assertEqual(wrong_method.status_code, 405)
        self.assertIn("GET", wrong_method.headers["Allow"])
        self.assertEqual(wrong_method.get_json(), {"error": "Method Not Allowed"})

    def test_bodies_over_64_kb_are_refused(self):
        big = '{"email": "' + "a" * (70 * 1024) + '"}'
        response = self.client.post(
            "/api/auth/register", data=big, content_type="application/json"
        )
        self.assertEqual(response.status_code, 413)
        self.assertEqual(response.get_json(), {"error": "Request Entity Too Large"})

    def test_cors_allows_the_local_frontend_only(self):
        preflight = {"Access-Control-Request-Method": "POST"}
        allowed = self.client.options(
            "/api/auth/login", headers={"Origin": LOCAL_FRONTEND, **preflight}
        )
        self.assertEqual(allowed.headers.get("Access-Control-Allow-Origin"), LOCAL_FRONTEND)
        other = self.client.options(
            "/api/auth/login", headers={"Origin": "https://example.com", **preflight}
        )
        self.assertIsNone(other.headers.get("Access-Control-Allow-Origin"))

    # Money

    def test_amounts_must_be_real_numbers(self):
        headers = self.auth(self.register())
        for amount in ("nan", "inf", "-Infinity", {"a": 1}, [5]):
            response = self.client.post(
                "/api/transactions", json={"kind": "income", "amount": amount}, headers=headers
            )
            self.assertEqual(response.status_code, 400, amount)
        cash = self.client.get("/api/auth/me", headers=headers).get_json()["user"]
        self.assertIn("cash_balance", cash)
        dashboard = self.client.get("/api/dashboard", headers=headers).get_json()
        self.assertEqual(dashboard["summary"]["cash_balance"], 10000.0)

    def test_times_come_back_in_utc_with_the_zone(self):
        headers = self.auth(self.register())
        response = self.client.post(
            "/api/transactions",
            json={"kind": "expense", "amount": 12, "occurred_at": "2026-03-01T20:30:00-05:00"},
            headers=headers,
        )
        self.assertEqual(response.status_code, 201)
        sent_back = datetime.fromisoformat(response.get_json()["transaction"]["occurred_at"])
        self.assertIsNotNone(sent_back.tzinfo)
        self.assertEqual(sent_back, datetime.fromisoformat("2026-03-02T01:30:00+00:00"))

    def test_deleting_an_expense_gives_the_cash_back(self):
        headers = self.auth(self.register())
        made = self.client.post(
            "/api/transactions", json={"kind": "expense", "amount": 250}, headers=headers
        ).get_json()
        self.assertEqual(made["cash_balance"], 9750.0)
        tx_id = made["transaction"]["id"]
        deleted = self.client.delete(f"/api/transactions/{tx_id}", headers=headers)
        self.assertEqual(deleted.get_json()["cash_balance"], 10000.0)

    def test_buying_more_of_a_holding_adds_to_the_same_row(self):
        headers = self.auth(self.register())
        quote = {"price": 200.0, "name": "Apple Inc.", "source": "test"}
        with mock.patch.object(self.fortis, "lookup", return_value=quote):
            first = self.client.post(
                "/api/investments", json={"symbol": "AAPL", "shares": 2, "avg_cost": 100}, headers=headers
            )
            second = self.client.post(
                "/api/investments", json={"symbol": "aapl", "shares": 2, "avg_cost": 150}, headers=headers
            )
            none = self.client.post(
                "/api/investments", json={"symbol": "AAPL", "shares": 0, "avg_cost": 150}, headers=headers
            )
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 201)
        self.assertEqual(none.status_code, 400)
        holdings = self.client.get("/api/investments", headers=headers).get_json()["investments"]
        self.assertEqual(len(holdings), 1)
        self.assertEqual(holdings[0]["shares"], 4)
        self.assertEqual(holdings[0]["avg_cost"], 125)
        # A blank price uses the market price from the quote.
        self.assertEqual(holdings[0]["current_price"], 200.0)


if __name__ == "__main__":
    unittest.main()
