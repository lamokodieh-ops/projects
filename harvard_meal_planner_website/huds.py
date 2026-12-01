"""Helpers for reading the HUDS FoodPro menu page.

The menu page is plain HTML. We turn it into text lines and read them in order:
a meal header ("Breakfast Menu"), then category headers ("-- Entrees --"),
then the food items under each category.
"""

import re

MEAL_HEADERS = (
    ("breakfast menu", "breakfast"),
    ("lunch menu", "lunch"),
    ("dinner menu", "dinner"),
)

# Page chrome that is never food. Matched anywhere in the line.
SKIP_SUBSTRINGS = (
    "select a", "click here", "subject to change", "copyright",
    "consumer responsibility", "legend -", "carbon footprint",
    "harvard university", "dining services", "no data available",
    "return to", "back to", "week's menus", ".gif", ".png",
    "breakfast menu", "lunch menu", "dinner menu", "menus subject",
    "accessibility", "info practices",
)

# Legend labels on the page. Skipped only when they are the whole line,
# so dishes like "Vegan Chili" or "Halal Chicken" are kept.
LEGEND_LINES = {
    "vegan", "vegetarian", "halal", "gluten free", "contains nuts",
    "local", "organic", "sustainable", "kosher",
}

SERVING_UNITS = (" oz", " cup", " each", " tbsp", " tsp")


def tidy_name(text):
    # Collapse non-breaking spaces and runs of whitespace
    return " ".join(str(text or "").replace("\xa0", " ").split())


def tidy_category(text):
    # "-- BREAKFAST ENTREES --" -> "Breakfast Entrees", "TODAY'S SOUP" -> "Today's Soup",
    # "VEG,VEGAN" -> "Veg, Vegan", "SAND/ DELI" -> "Sand / Deli"
    cleaned = tidy_name(text).strip("-–— ").strip()
    cleaned = re.sub(r"\s*,\s*", ", ", cleaned)
    cleaned = re.sub(r"\s*/\s*", " / ", cleaned)
    return " ".join(word[:1].upper() + word[1:] for word in cleaned.lower().split())


def is_category_line(text):
    stripped = text.strip()
    return (
        stripped.startswith(("-", "–", "—"))
        and stripped.endswith(("-", "–", "—"))
        and "menu" not in stripped.lower()
        and len(stripped) < 60
    )


def is_valid_food_item(text):
    # Keep food names, drop navigation, legends, serving sizes and numbers
    if not text or len(text) < 3 or len(text) > 100:
        return False
    lower = text.lower()
    if lower in LEGEND_LINES:
        return False
    if any(skip in lower for skip in SKIP_SUBSTRINGS):
        return False
    if is_category_line(text):
        return False
    if text.isupper() and " " in text:
        # An all-caps line like "BREAKFAST ENTREES" is a heading, not a dish
        return False
    if any(lower.endswith(unit) for unit in SERVING_UNITS) and len(text.split()) <= 2:
        return False
    if text.replace(" ", "").replace("/", "").replace(".", "").isdigit():
        return False
    return True


def parse_menu_lines(lines):
    """Return (meal_type, category, item_name) for every food line, in page order."""
    items = []
    seen = set()
    meal = None
    category = "Entrees"
    for raw in lines:
        line = tidy_name(raw)
        if not line:
            continue
        lower = line.lower()

        header = next((meal_type for label, meal_type in MEAL_HEADERS if label in lower), None)
        if header:
            meal, category = header, "Entrees"
            continue
        if not meal:
            continue
        if is_category_line(line):
            category = tidy_category(line)
            continue
        if not is_valid_food_item(line):
            continue

        # Brain Break is the late snack, so it counts as lunch.
        # Breakfast items listed under lunch stay breakfast.
        meal_for_item = meal
        cat_lower = category.lower()
        if cat_lower == "brain break":
            meal_for_item = "lunch"
        if meal_for_item == "lunch" and "breakfast" in cat_lower:
            meal_for_item = "breakfast"

        key = (meal_for_item, line.lower())
        if key in seen:
            continue
        seen.add(key)
        items.append((meal_for_item, category, line))
    return items


def default_meal_for_hour(hour):
    # Which HUDS meal is "now": breakfast until 10:30ish, lunch until 3pm, then dinner
    if hour < 11:
        return "breakfast"
    if hour < 15:
        return "lunch"
    return "dinner"
