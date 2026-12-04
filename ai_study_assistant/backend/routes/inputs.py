"""Small checks shared by the JSON endpoints, so bad input gets a 400 instead of a crash."""

from __future__ import annotations

from flask import request


def json_object() -> dict:
    """The request's JSON body when it is an object, otherwise an empty dict."""
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def text_field(data: dict, name: str, max_chars: int | None = None) -> str | None:
    """The field as stripped text, or "" when it is missing.

    Returns None when the value is not a string or is longer than max_chars,
    so the route can answer with a 400 instead of crashing on .strip().
    """
    value = data.get(name)
    if value is None:
        return ""
    if not isinstance(value, str):
        return None
    value = value.strip()
    if max_chars is not None and len(value) > max_chars:
        return None
    return value
