"""Route tests with Flask's test client and a throwaway database."""
import os
import re
import sqlite3
import tempfile
import unittest
from datetime import date, timedelta
from unittest import mock

_db_dir = tempfile.mkdtemp()
os.environ["DATABASE"] = os.path.join(_db_dir, "test.db")

import requests  # noqa: E402

import app as feedme  # noqa: E402


def sunday_of(day):
    return day - timedelta(days=(day.weekday() + 1) % 7)


class FeedMeTestCase(unittest.TestCase):
    def setUp(self):
        feedme.app.config["TESTING"] = True
        conn = sqlite3.connect(feedme.DATABASE)
        for table in ("meals", "users", "huds_menu", "favorite_huds_items", "notifications"):
            conn.execute(f"DELETE FROM {table}")
        conn.commit()
        conn.close()
        self.client = feedme.app.test_client()
        self.register("tester", "tester@example.com", "secret1")

    def token(self):
        self.client.get("/login")
        with self.client.session_transaction() as sess:
            return sess["csrf_token"]

    def register(self, username, email, password):
        return self.client.post("/register", data={
            "username": username, "email": email, "password": password,
            "confirm_password": password, "csrf_token": self.token(),
        })

    def add(self, **fields):
        data = {"meal_type": "lunch", "meal_name": "Pasta bar", "meal_date": date.today().isoformat(),
                "csrf_token": self.token()}
        data.update(fields)
        return self.client.post("/add_meal", data=data)

    def meals(self):
        conn = sqlite3.connect(feedme.DATABASE)
        rows = conn.execute("SELECT meal_type, meal_name, meal_date FROM meals ORDER BY id").fetchall()
        conn.close()
        return rows


class LandingTests(FeedMeTestCase):
    def test_signed_out_visitors_see_the_landing_page(self):
        self.client.post("/logout", data={"csrf_token": self.token()})
        page = self.client.get("/").get_data(as_text=True)
        self.assertIn("Plan your week around the dining hall", page)

    def test_logout_needs_a_post(self):
        self.assertEqual(self.client.get("/logout").status_code, 405)
        response = self.client.post("/logout", data={"csrf_token": self.token()})
        self.assertEqual(response.status_code, 302)


class SessionTests(FeedMeTestCase):
    def wipe_users(self):
        # What a fresh database looks like to an old cookie: no accounts, ids start again at 1
        conn = sqlite3.connect(feedme.DATABASE)
        conn.execute("DELETE FROM users")
        conn.execute("DELETE FROM sqlite_sequence WHERE name = 'users'")
        conn.commit()
        conn.close()

    def test_a_session_for_a_missing_account_signs_out(self):
        self.wipe_users()
        response = self.client.get("/settings")
        self.assertEqual(response.status_code, 302)
        self.assertIn("/login", response.headers["Location"])
        with self.client.session_transaction() as sess:
            self.assertNotIn("user_id", sess)

    def test_an_old_session_cannot_see_the_next_account_with_its_id(self):
        self.wipe_users()
        other = feedme.app.test_client()
        other.get("/login")
        with other.session_transaction() as sess:
            token = sess["csrf_token"]
        other.post("/register", data={"username": "newcomer", "email": "newcomer@example.com", "password": "secret1",
                                      "confirm_password": "secret1", "csrf_token": token})
        response = self.client.get("/settings")
        self.assertEqual(response.status_code, 302)
        self.assertNotIn("newcomer@example.com", response.get_data(as_text=True))


class AddMealTests(FeedMeTestCase):
    def test_adds_a_meal_and_returns_to_its_week(self):
        day = (date.today() + timedelta(days=9)).isoformat()
        response = self.add(meal_date=day)
        self.assertEqual(response.status_code, 302)
        self.assertIn(f"week={day}", response.headers["Location"])
        self.assertEqual(self.meals(), [("lunch", "Pasta bar", day)])

    def test_rejects_an_unknown_meal_type_and_keeps_what_was_typed(self):
        response = self.add(meal_type="second dinner", meal_name="Late pizza")
        self.assertEqual(response.status_code, 400)
        page = response.get_data(as_text=True)
        self.assertIn("Choose breakfast, lunch, dinner, brunch or snacks.", page)
        self.assertIn('value="Late pizza"', page)
        self.assertEqual(self.meals(), [])

    def test_rejects_a_malformed_date(self):
        response = self.add(meal_date="next tuesday")
        self.assertEqual(response.status_code, 400)
        self.assertIn("Pick a date.", response.get_data(as_text=True))


class WeekTests(FeedMeTestCase):
    def test_week_parameter_shows_that_week(self):
        later = date.today() + timedelta(days=14)
        self.add(meal_name="Future soup", meal_date=later.isoformat())
        this_week = self.client.get("/dashboard").get_data(as_text=True)
        self.assertFalse(">Future soup</a>" in this_week, "a meal two weeks out showed on this week")
        that_week = self.client.get(f"/dashboard?week={later.isoformat()}").get_data(as_text=True)
        self.assertTrue(">Future soup</a>" in that_week, "the meal is missing from its own week")
        self.assertIn(f"Week of {sunday_of(later).strftime('%B')} {sunday_of(later).day}", that_week)

    def test_brunch_row_appears_only_when_used(self):
        self.assertFalse(">Brunch<" in self.client.get("/dashboard").get_data(as_text=True))
        self.add(meal_type="brunch", meal_name="Waffles")
        self.assertTrue(">Brunch<" in self.client.get("/dashboard").get_data(as_text=True))


class MenuTests(FeedMeTestCase):
    def save_menu_row(self, name="Butter Chicken"):
        conn = sqlite3.connect(feedme.DATABASE)
        conn.execute("INSERT INTO huds_menu (location, meal_type, item_name, menu_date, category) VALUES (?, ?, ?, ?, ?)",
                     ("Annenberg", "dinner", name, date.today().isoformat(), "Entrees"))
        conn.commit()
        conn.close()

    def test_failed_fetch_keeps_the_saved_menu(self):
        self.save_menu_row()
        with mock.patch.object(feedme, "fetch_huds_day", side_effect=requests.ConnectionError("offline")) as fetch:
            response = self.client.post("/scrape_huds", data={"csrf_token": self.token()}, follow_redirects=True)
        self.assertEqual(fetch.call_count, 1)   # gives up after the first unreachable day
        self.assertIn("Your saved menu is still here", response.get_data(as_text=True))
        page = self.client.get("/huds_menu?meal_type=dinner").get_data(as_text=True)
        self.assertIn("Butter Chicken", page)

    def test_successful_fetch_replaces_only_the_days_it_got(self):
        self.save_menu_row("Old dish")
        lines = ["Dinner Menu", "-- ENTREES --", "Vegan Chili"]
        with mock.patch.object(feedme, "fetch_huds_day", return_value=lines):
            self.client.post("/scrape_huds", data={"csrf_token": self.token()})
        page = self.client.get("/huds_menu?meal_type=dinner").get_data(as_text=True)
        self.assertIn("Vegan Chili", page)
        self.assertNotIn("Old dish", page)

    def test_hearting_a_dish_with_a_slash_in_its_name(self):
        response = self.client.post("/toggle_huds_favorite/Chicken w/ Rice",
                                    headers={"X-Requested-With": "XMLHttpRequest", "X-CSRF-Token": self.token()})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.get_json()["is_favorite"])

    def test_adding_several_items_validates_the_meal(self):
        headers = {"X-CSRF-Token": self.token()}
        bad = self.client.post("/add_multiple_meals", json={"items": ["Rice"], "meal_type": "elevenses"}, headers=headers)
        self.assertEqual(bad.status_code, 400)
        good = self.client.post("/add_multiple_meals", json={"items": ["Rice", "Rice", 7, "Beans"], "meal_type": "dinner",
                                                             "meal_date": date.today().isoformat()}, headers=headers)
        self.assertEqual(good.get_json()["count"], 2)
        self.assertEqual([m[1] for m in self.meals()], ["Rice", "Beans"])


class StatsTests(FeedMeTestCase):
    def test_every_weekday_is_listed(self):
        self.add(meal_name="Eaten soup")
        conn = sqlite3.connect(feedme.DATABASE)
        conn.execute("UPDATE meals SET is_eaten = 1")
        conn.commit()
        conn.close()
        page = self.client.get("/statistics").get_data(as_text=True)
        for day in ("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"):
            self.assertIn(f"<td>{day}</td>", page)

    def test_missing_pages_get_the_friendly_404(self):
        response = self.client.get("/no-such-page")
        self.assertEqual(response.status_code, 404)
        self.assertIn("isn't on the menu", response.get_data(as_text=True))


if __name__ == "__main__":
    unittest.main()
