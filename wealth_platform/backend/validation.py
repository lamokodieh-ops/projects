"""Check the JSON that clients send before it reaches the database, and format the
times we send back.

Each check returns a clean value or raises ValueError with a short message that is
safe to show the user. app.py turns that into a 400 response. Standard library only,
so the tests run without Flask installed.
"""

import math
import re
from datetime import datetime, timezone

# Far above any personal balance. Keeping every amount finite and bounded means cash
# can never become inf or nan, which would break every total and the JSON we send.
MAX_AMOUNT = 1_000_000_000_000

EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# Tickers such as AAPL, BRK.B, BRK-B, ^GSPC or EURUSD=X. Nothing that could change the
# path of the quote URL the symbol is placed in.
SYMBOL_PATTERN = re.compile(r"^[A-Z0-9^][A-Z0-9.^=-]{0,19}$")


def json_object(data):
    """The request body if it is a JSON object, otherwise an empty dict."""
    return data if isinstance(data, dict) else {}


def text(value, field, max_length):
    """A stripped string. Missing means empty. A number, list or object is an error."""
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError(f"{field} must be text.")
    value = value.strip()
    if len(value) > max_length:
        raise ValueError(f"{field} must be {max_length} characters or fewer.")
    return value


def password_text(value):
    """The password exactly as typed, spaces included. Missing means empty."""
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError("Password must be text.")
    return value


def is_email(value):
    return bool(EMAIL_PATTERN.match(value))


def ticker(value):
    """An upper-case ticker symbol, or an empty string when missing."""
    symbol = text(value, "Symbol", 20).upper()
    if symbol and not SYMBOL_PATTERN.match(symbol):
        raise ValueError("Symbol can only use letters, digits, dots, dashes, ^ and =.")
    return symbol


def number(value, field):
    """A finite number from a JSON number or numeric text. Missing means 0.

    float() alone accepts "nan" and "inf", and both pass a check such as
    amount <= 0. They are refused here.
    """
    if value is None or value == "":
        return 0.0
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise ValueError(f"{field} must be a number.")
    try:
        result = float(value)
    except (ValueError, OverflowError):
        raise ValueError(f"{field} must be a number.") from None
    if not math.isfinite(result):
        raise ValueError(f"{field} must be a number.")
    if abs(result) > MAX_AMOUNT:
        raise ValueError(f"{field} is too large.")
    return result


def timestamp(value):
    """A UTC datetime from ISO 8601 text such as 2026-03-01T09:30:00Z.

    Text without a zone is read as UTC. Text with another zone is converted to UTC,
    because the database keeps every time in UTC without a zone.
    """
    if not isinstance(value, str):
        raise ValueError("Invalid date format.")
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        raise ValueError("Invalid date format.") from None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def isoformat_utc(value):
    """ISO 8601 text with an explicit UTC offset, or None.

    The database keeps times in UTC, and SQLite hands them back without a zone.
    Browsers read a time without a zone as local time, which moved every date by the
    reader's offset, so a US evening showed up as the next day.
    """
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat()
