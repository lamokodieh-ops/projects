# Validation helpers for FeedMe account and meal fields
import re
from datetime import date

MEAL_TYPES = ("breakfast", "lunch", "dinner", "brunch", "snacks")
MAX_MEAL_NAME = 100
MAX_NOTE = 500


def is_valid_email(email):
    # Check if email matches standard format (user@domain.tld)
    pattern = r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$'
    return re.match(pattern, email) is not None

def is_valid_username(username):
    # Validate: 3-20 chars, alphanumeric + underscore, must start with letter
    if len(username) < 3:
        return False, "Username must be at least 3 characters long."
    if len(username) > 20:
        return False, "Username cannot be longer than 20 characters."
    if not username[0].isalpha():
        return False, "Username must start with a letter."
    if not re.match(r'^[a-zA-Z][a-zA-Z0-9_]*$', username):
        return False, "Username can only contain letters, numbers, and underscores."
    return True, None

def validate_password(password):
    # Check password meets minimum length requirement
    if len(password) < 6:
        return False, "Password must be at least 6 characters long."
    return True, None

def parse_rating(raw, default=0):
    # Coerce form ratings to 0-5; invalid values become default
    try:
        rating = int(raw)
    except (TypeError, ValueError):
        return default
    if rating < 0 or rating > 5:
        return 0
    return rating

def parse_meal_date(raw):
    # Accept YYYY-MM-DD only; anything else is None
    try:
        parsed = date.fromisoformat(str(raw or "").strip())
    except ValueError:
        return None
    if parsed.year < 2000 or parsed.year > 2100:
        return None
    return parsed

def validate_meal_fields(meal_type, meal_name, meal_date, description="", feedback=""):
    # Returns (errors, cleaned). errors maps field name to a message for the form.
    errors = {}
    meal_type = str(meal_type or "").strip().lower()
    meal_name = " ".join(str(meal_name or "").split())
    description = str(description or "").strip()
    feedback = str(feedback or "").strip()

    if meal_type not in MEAL_TYPES:
        errors["meal_type"] = "Choose breakfast, lunch, dinner, brunch or snacks."
    if not meal_name:
        errors["meal_name"] = "Give the meal a name."
    elif len(meal_name) > MAX_MEAL_NAME:
        errors["meal_name"] = f"Keep the name under {MAX_MEAL_NAME} characters."
    parsed_date = parse_meal_date(meal_date)
    if parsed_date is None:
        errors["meal_date"] = "Pick a date."
    if len(description) > MAX_NOTE:
        errors["description"] = f"Keep the note under {MAX_NOTE} characters."
    if len(feedback) > MAX_NOTE:
        errors["feedback"] = f"Keep the feedback under {MAX_NOTE} characters."

    cleaned = {
        "meal_type": meal_type,
        "meal_name": meal_name,
        "meal_date": parsed_date.isoformat() if parsed_date else str(meal_date or ""),
        "description": description,
        "feedback": feedback,
    }
    return errors, cleaned

def clean_menu_items(items, limit=40):
    # HUDS items posted from the menu page: strings only, trimmed, de-duplicated
    if not isinstance(items, list):
        return []
    cleaned = []
    for item in items[:limit]:
        if not isinstance(item, str):
            continue
        name = " ".join(item.split())
        if name and len(name) <= MAX_MEAL_NAME and name not in cleaned:
            cleaned.append(name)
    return cleaned
