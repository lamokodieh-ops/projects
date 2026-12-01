# Demo data for screenshots, videos and trying FeedMe without HUDS access.
#
# Creates (or resets) the account gallerydemo / harvard1 with a few weeks of meals,
# saves a week of real Annenberg menus from demo_menu.json re-dated to start today,
# and hearts a few HUDS dishes so notifications have something to show.
#
# Run it from this folder:  python seed_gallery.py
# It never touches other accounts. It does replace the saved HUDS menu.

import json
import random
import sqlite3
from datetime import date, timedelta
from pathlib import Path

from werkzeug.security import generate_password_hash

import app as feedme  # importing the app creates the tables if they are missing

HERE = Path(__file__).resolve().parent
USERNAME, PASSWORD, EMAIL = "gallerydemo", "harvard1", "gallery@example.com"


def week_start(day):
    return day - timedelta(days=(day.weekday() + 1) % 7)


# This week's plan: (day offset from Sunday, meal, name, note, favorite, rating)
THIS_WEEK = [
    (0, "brunch", "Belgian Waffles", "Sunday brunch with the blocking group", 1, 4),
    (0, "dinner", "Butter Chicken", "With naan and basmati rice", 1, 5),
    (1, "breakfast", "Steel Cut Oatmeal", "Blueberries on top", 0, 4),
    (1, "lunch", "Falafel Sandwich", None, 0, 4),
    (1, "dinner", "Nashville Hot Chicken Sandwich", None, 1, 5),
    (2, "breakfast", "Tofu Scramble", None, 0, 3),
    (2, "lunch", "Broccoli And Cheddar Soup", None, 0, 4),
    (2, "dinner", "Shrimp In Curry & Coconut Milk", None, 0, 4),
    (3, "breakfast", "Greek yogurt and granola", None, 0, 0),
    (3, "lunch", "Saffron Chicken with Lemon & Olives", None, 0, 0),
    (3, "dinner", "Whole grain penne with marinara", "Pasta bar", 0, 0),
    (4, "lunch", "Three Bean Chili", None, 0, 0),
    (4, "dinner", "Grilled Burger", "Friday at the grill", 1, 0),
    (5, "brunch", "Malted Belgian Waffles", None, 0, 0),
    (6, "dinner", "Makhni Dal", None, 0, 0),
]

# Meals from earlier weeks, so history and stats have something to show
EARLIER = [
    ("breakfast", "Scrambled Cage Free Eggs"), ("breakfast", "Steel Cut Oatmeal"), ("breakfast", "Belgian Waffles"),
    ("breakfast", "Greek yogurt and granola"), ("lunch", "Falafel Sandwich"), ("lunch", "Grilled Chicken Breast"),
    ("lunch", "Caesar Salad"), ("lunch", "Broccoli And Cheddar Soup"), ("dinner", "Butter Chicken"),
    ("dinner", "Grilled Burger"), ("dinner", "Nashville Hot Chicken Sandwich"), ("dinner", "Alu Chole"),
    ("dinner", "Whole grain penne with marinara"), ("dinner", "Cheese Quesadilla"),
]
FAVORITE_NAMES = {"Butter Chicken", "Nashville Hot Chicken Sandwich", "Belgian Waffles", "Grilled Burger"}
HUDS_HEARTS = ["Butter Chicken", "Belgian Waffles", "Falafel Sandwich", "Grilled Burger"]


def main():
    today = date.today()
    conn = sqlite3.connect(feedme.DATABASE)
    conn.row_factory = sqlite3.Row
    cur = conn.cursor()

    row = cur.execute("SELECT id FROM users WHERE username = ?", (USERNAME,)).fetchone()
    if row:
        user_id = row["id"]
    else:
        cur.execute("INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)",
                    (USERNAME, EMAIL, generate_password_hash(PASSWORD)))
        user_id = cur.lastrowid

    for table in ("meals", "favorite_huds_items", "notifications"):
        cur.execute(f"DELETE FROM {table} WHERE user_id = ?", (user_id,))

    rows = []
    sunday = week_start(today)
    for offset, meal_type, name, note, fav, rating in THIS_WEEK:
        day = sunday + timedelta(days=offset)
        # Past days are eaten. Today only breakfast (or brunch) is.
        eaten = day < today or (day == today and meal_type in ("breakfast", "brunch"))
        rows.append((user_id, meal_type, name, day.isoformat(), note, fav, rating if eaten else 0, int(eaten)))

    rng = random.Random(110)
    for back in range(1, 29):
        day = sunday - timedelta(days=back)
        for meal_type in ("breakfast", "lunch", "dinner"):
            if rng.random() < (0.45 if meal_type == "breakfast" else 0.7):
                options = [n for t, n in EARLIER if t == meal_type]
                name = rng.choice(options)
                rating = rng.choice([3, 4, 4, 5, 5]) if rng.random() < 0.8 else 0
                rows.append((user_id, meal_type, name, day.isoformat(), None, int(name in FAVORITE_NAMES), rating, 1))

    cur.executemany("""
        INSERT INTO meals (user_id, meal_type, meal_name, meal_date, description, is_favorite, rating, is_eaten)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, rows)

    # A real HUDS week, starting today
    menu = json.loads((HERE / "demo_menu.json").read_text())
    cur.execute("DELETE FROM huds_menu")
    items = []
    for offset, day_menu in enumerate(menu["days"]):
        day = (today + timedelta(days=offset)).isoformat()
        for meal_type, stations in day_menu.items():
            for station in stations:
                for name in station["items"]:
                    items.append(("Annenberg", meal_type, name, day, station["station"]))
    cur.executemany("INSERT INTO huds_menu (location, meal_type, item_name, menu_date, category) VALUES (?, ?, ?, ?, ?)", items)

    cur.executemany("INSERT OR IGNORE INTO favorite_huds_items (user_id, item_name) VALUES (?, ?)",
                    [(user_id, name) for name in HUDS_HEARTS])

    conn.commit()
    conn.close()
    print(f"Demo account: {USERNAME} / {PASSWORD}")
    print(f"Meals: {len(rows)}. HUDS menu items: {len(items)}, {today} to {today + timedelta(days=6)}.")


if __name__ == "__main__":
    main()
