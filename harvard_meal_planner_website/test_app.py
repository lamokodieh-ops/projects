"""Route tests with Flask's test client and a throwaway database."""
import os
import re
import sqlite3
import tempfile
import unittest
from datetime import date, timedelta, timezone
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


class AccessTests(FeedMeTestCase):
    def other_client(self):
        # A second account, signed in on its own client
        other = feedme.app.test_client()
        other.get("/login")
        with other.session_transaction() as sess:
            token = sess["csrf_token"]
        other.post("/register", data={"username": "intruder", "email": "intruder@example.com", "password": "secret1",
                                      "confirm_password": "secret1", "csrf_token": token})
        other.get("/login")
        with other.session_transaction() as sess:
            other.token = sess["csrf_token"]
        return other

    def test_signed_out_visitors_are_sent_to_log_in(self):
        self.client.post("/logout", data={"csrf_token": self.token()})
        for path in ("/dashboard", "/history", "/settings", "/check_huds_favorites"):
            response = self.client.get(path)
            self.assertEqual(response.status_code, 302, path)
            self.assertIn("/login", response.headers["Location"])

    def test_login_checks_the_password(self):
        self.client.post("/logout", data={"csrf_token": self.token()})
        wrong = self.client.post("/login", data={"username": "tester", "password": "nope123", "csrf_token": self.token()})
        self.assertIn("Incorrect username or password", wrong.get_data(as_text=True))
        self.assertEqual(self.client.get("/dashboard").status_code, 302)
        right = self.client.post("/login", data={"username": "tester", "password": "secret1", "csrf_token": self.token()})
        self.assertIn("/dashboard", right.headers["Location"])

    def test_posts_without_the_csrf_token_are_refused(self):
        response = self.client.post("/add_meal", data={"meal_type": "lunch", "meal_name": "Forged",
                                                      "meal_date": date.today().isoformat()})
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.meals(), [])
        response = self.client.post("/add_multiple_meals", json={"items": ["Forged"], "meal_type": "lunch"},
                                    headers={"X-Requested-With": "XMLHttpRequest"})
        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.meals(), [])

    def test_nobody_else_can_change_your_meals(self):
        self.add(meal_name="Mine")
        conn = sqlite3.connect(feedme.DATABASE)
        meal_id = conn.execute("SELECT id FROM meals").fetchone()[0]
        conn.close()
        other = self.other_client()
        xhr = {"X-Requested-With": "XMLHttpRequest", "X-CSRF-Token": other.token}
        self.assertNotIn("Mine", other.get(f"/edit_meal/{meal_id}", follow_redirects=True).get_data(as_text=True))
        other.post(f"/edit_meal/{meal_id}", data={"meal_type": "dinner", "meal_name": "Taken",
                                                  "meal_date": date.today().isoformat(), "csrf_token": other.token})
        other.post(f"/delete_meal/{meal_id}", data={"csrf_token": other.token})
        for path in (f"/toggle_eaten/{meal_id}", f"/toggle_favorite/{meal_id}", f"/rate_meal/{meal_id}"):
            self.assertEqual(other.post(path, headers=xhr).status_code, 404, path)
        conn = sqlite3.connect(feedme.DATABASE)
        row = conn.execute("SELECT meal_name, is_eaten, is_favorite, rating FROM meals WHERE id = ?", (meal_id,)).fetchone()
        conn.close()
        self.assertEqual(row, ("Mine", 0, 0, 0))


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


class SecurityHeaderTests(FeedMeTestCase):
    def test_pages_send_security_headers(self):
        response = self.client.get("/login")
        policy = response.headers.get("Content-Security-Policy", "")
        self.assertIn("script-src 'self'", policy)
        self.assertIn("frame-ancestors 'none'", policy)
        self.assertEqual(response.headers.get("X-Frame-Options"), "DENY")
        self.assertEqual(response.headers.get("X-Content-Type-Options"), "nosniff")

    def test_oversized_requests_are_refused(self):
        # get_json() reads the whole body into memory, so a huge post could exhaust a small server
        body = {"items": ["x" * 1000] * 2000, "meal_type": "lunch"}
        response = self.client.post("/add_multiple_meals", json=body, headers={"X-CSRF-Token": self.token()})
        self.assertEqual(response.status_code, 413)

    def test_pages_have_no_inline_scripts_for_the_policy_to_block(self):
        for path in ("/", "/dashboard", "/huds_menu", "/statistics"):
            page = self.client.get(path).get_data(as_text=True)
            self.assertIsNone(re.search(r"<script(?![^>]*\bsrc=)", page), path)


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

    def test_focus_starts_on_the_first_field_with_an_error(self):
        page = self.add(meal_type="", meal_name="").get_data(as_text=True)
        first_radio = re.search(r'<input type="radio"[^>]*id="type-breakfast"[^>]*>', page).group(0)
        self.assertIn('aria-describedby="meal_type-error"', first_radio)
        self.assertIn("autofocus", first_radio)
        self.assertEqual(page.count("autofocus"), 1)
        page = self.add(meal_name="").get_data(as_text=True)
        name_input = re.search(r'<input class="input" type="text" id="meal_name"[^>]*>', page).group(0)
        self.assertIn("autofocus", name_input)

    def test_rejects_a_malformed_date(self):
        response = self.add(meal_date="next tuesday")
        self.assertEqual(response.status_code, 400)
        self.assertIn("Pick a date.", response.get_data(as_text=True))


class HistoryTests(FeedMeTestCase):
    def test_older_meals_are_one_click_away_and_the_total_is_right(self):
        conn = sqlite3.connect(feedme.DATABASE)
        user_id = conn.execute("SELECT id FROM users").fetchone()[0]
        conn.executemany("INSERT INTO meals (user_id, meal_type, meal_name, meal_date) VALUES (?, 'lunch', ?, ?)",
                         [(user_id, f"Meal {i}", (date.today() - timedelta(days=i)).isoformat()) for i in range(250)])
        conn.commit()
        conn.close()
        first = self.client.get("/history").get_data(as_text=True)
        self.assertIn("250 meals, newest day first.", first)
        self.assertNotIn(">Meal 249<", first)
        self.assertIn('href="/history?page=2"', first)
        second = self.client.get("/history?page=2").get_data(as_text=True)
        self.assertIn(">Meal 249<", second)
        self.assertNotIn(">Meal 0<", second)
        self.assertIn('href="/history?page=1"', second)

    def test_plan_again_is_named_with_its_visible_words(self):
        # Voice control users say what they see ("Plan again"), so the name starts with it
        self.add(meal_name="Only soup")
        self.assertIn('aria-label="Plan again: Only soup"', self.client.get("/history").get_data(as_text=True))

    def test_a_page_past_the_end_shows_the_last_page(self):
        self.add(meal_name="Only soup")
        self.assertIn(">Only soup<", self.client.get("/history?page=9").get_data(as_text=True))
        self.assertIn(">Only soup<", self.client.get("/history?page=nope").get_data(as_text=True))


class FavoritesTests(FeedMeTestCase):
    def test_counts_every_time_a_favorite_was_planned(self):
        # Plan it again from Favorites makes a new meal that isn't hearted. It still counts.
        self.add(meal_name="Pasta bar", is_favorite="1")
        for days in (1, 2, 3):
            self.add(meal_name="pasta bar", meal_date=(date.today() + timedelta(days=days)).isoformat(),
                     rating="5" if days == 3 else "0")
        page = self.client.get("/favorites").get_data(as_text=True)
        self.assertIn("Planned 4 times", page)
        self.assertIn('aria-label="Best rating 5 of 5"', page)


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
        with mock.patch.object(feedme, "fetch_huds_day", side_effect=requests.ConnectionError("offline")) as fetch, \
                self.assertLogs(feedme.app.logger, level="WARNING"):
            response = self.client.post("/scrape_huds", data={"csrf_token": self.token()}, follow_redirects=True)
        self.assertEqual(fetch.call_count, 1)   # gives up after the first unreachable day
        self.assertIn("Your saved menu is still here", response.get_data(as_text=True))
        page = self.client.get("/huds_menu?meal_type=dinner").get_data(as_text=True)
        self.assertIn("Butter Chicken", page)

    def test_an_error_from_huds_is_reported_and_logged(self):
        # A 403 or 503 used to read as "HUDS didn't list any items", and nothing reached the server log
        self.save_menu_row()
        with mock.patch.object(feedme, "fetch_huds_day", side_effect=requests.HTTPError("503 Server Error")), \
                self.assertLogs(feedme.app.logger, level="WARNING") as logs:
            response = self.client.post("/scrape_huds", data={"csrf_token": self.token()}, follow_redirects=True)
        page = response.get_data(as_text=True)
        self.assertIn("The HUDS menu site sent back an error", page)
        self.assertNotIn("didn&#39;t list any items", page)
        self.assertTrue(any("503 Server Error" in line for line in logs.output))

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

    def test_adding_items_rejects_a_body_that_is_not_an_object(self):
        response = self.client.post("/add_multiple_meals", json=["Rice"], headers={"X-CSRF-Token": self.token()})
        self.assertEqual(response.status_code, 400)
        self.assertIn("error", response.get_json())


class NotificationTests(FeedMeTestCase):
    def serve_and_heart(self, served, hearted):
        # served: (dish, meal) pairs on today's menu. hearted: dishes the tester hearted.
        conn = sqlite3.connect(feedme.DATABASE)
        conn.executemany("INSERT INTO huds_menu (location, meal_type, item_name, menu_date, category) VALUES (?, ?, ?, ?, ?)",
                         [("Annenberg", meal, dish, date.today().isoformat(), "Entrees") for dish, meal in served])
        user_id = conn.execute("SELECT id FROM users WHERE username = 'tester'").fetchone()[0]
        conn.executemany("INSERT INTO favorite_huds_items (user_id, item_name) VALUES (?, ?)",
                         [(user_id, dish) for dish in hearted])
        conn.commit()
        conn.close()

    def messages(self):
        conn = sqlite3.connect(feedme.DATABASE)
        rows = [row[0] for row in conn.execute("SELECT message FROM notifications ORDER BY id")]
        conn.close()
        return rows

    def test_each_hearted_dish_gets_its_own_notification(self):
        # "Rice" used to be skipped because the "Fried Rice" message contains it
        self.serve_and_heart([("Fried Rice", "lunch"), ("Rice", "dinner")], ["Fried Rice", "Rice"])
        self.assertEqual(self.client.get("/check_huds_favorites").get_json(), {"notifications": 2})
        messages = self.messages()
        self.assertTrue(any("serving Rice at dinner" in m for m in messages), messages)
        self.assertTrue(any("serving Fried Rice at lunch" in m for m in messages), messages)

    def test_cleared_notifications_stay_cleared(self):
        self.serve_and_heart([("Butter Chicken", "dinner")], ["Butter Chicken"])
        self.client.get("/check_huds_favorites")
        self.client.post("/clear_notifications", data={"csrf_token": self.token()})
        self.assertEqual(self.client.get("/check_huds_favorites").get_json(), {"notifications": 0})
        self.assertEqual(self.messages(), [])

    def test_a_dish_served_twice_is_one_notification_that_names_the_day(self):
        self.serve_and_heart([("Rice", "lunch"), ("Rice", "dinner")], ["Rice"])
        self.client.get("/check_huds_favorites")
        today = date.today()
        self.assertEqual(self.messages(), [f"Annenberg is serving Rice at lunch and dinner on "
                                           f"{today.strftime('%A, %B')} {today.day}."])

    def test_each_notification_control_names_its_notification(self):
        conn = sqlite3.connect(feedme.DATABASE)
        conn.execute("INSERT INTO notifications (user_id, message) SELECT id, 'Soup is on' FROM users")
        note_id = conn.execute("SELECT id FROM notifications").fetchone()[0]
        conn.commit()
        conn.close()
        page = self.client.get("/notifications").get_data(as_text=True)
        self.assertIn(f'<p class="note__text" id="note-{note_id}">Soup is on</p>', page)
        self.assertIn(f'aria-labelledby="note-{note_id}"', page)
        self.assertIn(f'aria-describedby="note-{note_id}"', page)

    def xhr(self):
        return {"X-Requested-With": "XMLHttpRequest", "X-CSRF-Token": self.token()}

    def test_deleting_a_missing_notification_is_a_404(self):
        response = self.client.post("/delete_notification/9999", headers=self.xhr())
        self.assertEqual(response.status_code, 404)
        self.assertIn("error", response.get_json())

    def test_bulk_delete_rejects_bad_input_with_a_400(self):
        for body in ({}, {"notification_ids": []}, {"notification_ids": 7}, ["12"]):
            response = self.client.post("/delete_multiple_notifications", json=body, headers=self.xhr())
            self.assertEqual(response.status_code, 400, body)
            self.assertIn("error", response.get_json())
        response = self.client.post("/delete_multiple_notifications", data="12", headers=self.xhr())
        self.assertEqual(response.status_code, 400)
        self.assertIn("error", response.get_json())

    def test_bulk_delete_removes_the_ids_the_page_sends(self):
        self.serve_and_heart([("Rice", "lunch"), ("Soup", "dinner")], ["Rice", "Soup"])
        self.client.get("/check_huds_favorites")
        conn = sqlite3.connect(feedme.DATABASE)
        ids = [str(row[0]) for row in conn.execute("SELECT id FROM notifications")]
        conn.close()
        response = self.client.post("/delete_multiple_notifications", json={"notification_ids": ids}, headers=self.xhr())
        self.assertEqual(response.get_json()["deleted_count"], 2)
        self.assertEqual(self.messages(), [])

    def test_the_next_day_brings_a_new_notification(self):
        self.serve_and_heart([("Rice", "lunch")], ["Rice"])
        self.client.get("/check_huds_favorites")
        conn = sqlite3.connect(feedme.DATABASE)
        conn.execute("UPDATE favorite_huds_items SET notified_on = ?", ((date.today() - timedelta(days=1)).isoformat(),))
        conn.commit()
        conn.close()
        self.assertEqual(self.client.get("/check_huds_favorites").get_json(), {"notifications": 1})


class LocalTimeTests(FeedMeTestCase):
    STAMP = "2026-12-04 06:00:00"   # how SQLite's CURRENT_TIMESTAMP stores times: UTC

    def shown(self, stamp):
        # The same wording the templates use, in this machine's time zone
        when = feedme.local_time(stamp)
        return f"{when.strftime('%b')} {when.day} at {when.strftime('%I:%M %p').lstrip('0')}"

    def test_utc_stamps_are_moved_to_the_local_time_zone(self):
        boston_winter = timezone(timedelta(hours=-5))
        when = feedme.local_time(self.STAMP, boston_winter)
        self.assertEqual((when.day, when.hour), (4, 1))
        self.assertIsNone(feedme.local_time(None))
        self.assertIsNone(feedme.local_time("not a time"))

    def test_the_menu_says_when_it_was_saved_in_local_time(self):
        conn = sqlite3.connect(feedme.DATABASE)
        conn.execute("INSERT INTO huds_menu (location, meal_type, item_name, menu_date, category, created_at) "
                     "VALUES ('Annenberg', 'lunch', 'Soup', ?, 'Entrees', ?)", (date.today().isoformat(), self.STAMP))
        conn.commit()
        conn.close()
        page = self.client.get("/huds_menu?meal_type=lunch").get_data(as_text=True)
        self.assertIn(f"Saved from HUDS on {self.shown(self.STAMP)}.", page)

    def test_notifications_show_a_local_time(self):
        conn = sqlite3.connect(feedme.DATABASE)
        conn.execute("INSERT INTO notifications (user_id, message, created_at) SELECT id, 'Soup is on', ? FROM users",
                     (self.STAMP,))
        conn.commit()
        conn.close()
        page = self.client.get("/notifications").get_data(as_text=True)
        self.assertIn(self.shown(self.STAMP), page)
        self.assertNotIn(self.STAMP, page)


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

    def test_ratings_are_averaged_and_unrated_meals_are_left_out(self):
        conn = sqlite3.connect(feedme.DATABASE)
        user_id = conn.execute("SELECT id FROM users").fetchone()[0]
        eaten = [("Butter Chicken", r) for r in (5, 1, 1, 1)] + [("Soup", r) for r in (4, 0, 0, 0)]
        conn.executemany("INSERT INTO meals (user_id, meal_type, meal_name, meal_date, rating, is_eaten) VALUES (?, 'dinner', ?, ?, ?, 1)",
                         [(user_id, name, (date.today() - timedelta(days=i)).isoformat(), rating)
                          for i, (name, rating) in enumerate(eaten)])
        conn.commit()
        conn.close()
        page = self.client.get("/statistics").get_data(as_text=True)
        rated, frequent = page.split('id="c-top"')[1].split('id="c-freq"')
        # Soup averages 4 stars, Butter Chicken 2, so Soup is rated higher
        self.assertLess(rated.index("Soup"), rated.index("Butter Chicken"))
        self.assertIn('aria-label="2.0 of 5 stars"', rated)
        # Three unrated bowls of soup don't drag its average down to 1
        self.assertIn("4 times, 4.0 stars", frequent)
        self.assertIn("4 times, 2.0 stars", frequent)

    def test_missing_pages_get_the_friendly_404(self):
        response = self.client.get("/no-such-page")
        self.assertEqual(response.status_code, 404)
        self.assertIn("isn't on the menu", response.get_data(as_text=True))


class ErrorPageTests(FeedMeTestCase):
    def crash(self, path, **kwargs):
        # Testing mode re-raises errors, so turn that off to see what a visitor would get
        feedme.app.config["PROPAGATE_EXCEPTIONS"] = False
        try:
            with mock.patch.object(feedme, "recent_favorites", side_effect=RuntimeError("secret detail")), \
                    mock.patch.object(feedme, "clean_menu_items", side_effect=RuntimeError("secret detail")), \
                    self.assertLogs(feedme.app.logger, level="ERROR"):
                return self.client.open(path, **kwargs)
        finally:
            feedme.app.config["PROPAGATE_EXCEPTIONS"] = None

    def test_a_server_error_gets_a_page_not_a_bare_500(self):
        response = self.crash("/add_meal")
        self.assertEqual(response.status_code, 500)
        page = response.get_data(as_text=True)
        self.assertIn("Something went wrong", page)
        self.assertNotIn("secret detail", page)

    def test_a_server_error_answers_page_scripts_with_json(self):
        response = self.crash("/add_multiple_meals", method="POST", json={"items": ["Rice"], "meal_type": "lunch"},
                              headers={"X-Requested-With": "XMLHttpRequest", "X-CSRF-Token": self.token()})
        self.assertEqual(response.status_code, 500)
        self.assertEqual(set(response.get_json()), {"success", "error"})
        self.assertNotIn("secret detail", response.get_data(as_text=True))


if __name__ == "__main__":
    unittest.main()
