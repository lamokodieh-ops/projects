"""Resolve Flask/JWT secrets without shipping default keys to production, and slow down password guessing."""

import math
import threading
import time

DEV_SECRET_DEFAULT = "dev-secret-change-me-fortis-32b"
DEV_JWT_DEFAULT = "dev-jwt-change-me-fortis-32bytes"
DEFAULT_CORS_ORIGINS = "http://127.0.0.1:5173,http://localhost:5173"

# The sample values in .env.example are public, so they count as defaults too.
# Anyone who copies that file and forgets to edit it must not get a working
# production server with a signing key that the whole internet knows.
PLACEHOLDER_SECRETS = frozenset(
    {
        "change-me-to-a-long-random-string-32chars+",
        "change-me-jwt-secret-key-32chars-min",
    }
)


def is_production_env(environ):
    if str(environ.get("FLASK_ENV", "")).lower() == "production":
        return True
    return bool(environ.get("RENDER") or environ.get("RAILWAY_ENVIRONMENT"))


def is_placeholder_secret(value, default):
    return value == default or value in PLACEHOLDER_SECRETS or value.lower().startswith("change-me")


def resolve_secret(environ, *, name, default):
    value = str(environ.get(name) or "").strip()
    if is_production_env(environ) and (not value or is_placeholder_secret(value, default)):
        raise RuntimeError(f"{name} must be set to a non-default value in production")
    return value or default


def cors_origins(environ, default):
    raw = str(environ.get("CORS_ORIGINS") or default)
    origins = [part.strip() for part in raw.split(",") if part.strip()]
    if origins:
        return origins
    return [part.strip() for part in default.split(",") if part.strip()]


class LoginThrottle:
    """Count failed sign-ins per email and refuse more tries after too many.

    A sliding window: once an email has max_failures failures inside window_seconds,
    it must wait until the oldest one is older than the window. A good sign-in
    clears the count.

    The counts live in memory, so each server process keeps its own. That is right
    for one gunicorn worker. With several workers or servers, move this to a shared
    store such as Redis.
    """

    def __init__(self, max_failures=5, window_seconds=15 * 60, max_keys=10_000, clock=time.monotonic):
        self.max_failures = max_failures
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._clock = clock
        self._failures = {}  # key -> failure times, oldest first
        self._lock = threading.Lock()

    def retry_after(self, key):
        """Seconds this key must wait before trying again, or 0 if it may try now."""
        with self._lock:
            recent = self._recent(key)
            if len(recent) < self.max_failures:
                return 0
            wait = recent[-self.max_failures] + self.window_seconds - self._clock()
            return max(1, math.ceil(wait))

    def record_failure(self, key):
        with self._lock:
            recent = self._recent(key)
            recent.append(self._clock())
            # Re-insert so the dict stays ordered from least to most recently failed.
            self._failures.pop(key, None)
            self._failures[key] = recent[-self.max_failures:]
            self._trim()

    def reset(self, key):
        with self._lock:
            self._failures.pop(key, None)

    def _recent(self, key):
        cutoff = self._clock() - self.window_seconds
        return [t for t in self._failures.get(key, ()) if t > cutoff]

    def _trim(self):
        # Many different emails (for example random ones from a script) must not grow
        # memory without bound. Drop the ones whose failures have expired, then the
        # least recently failed if there are still too many.
        if len(self._failures) <= self.max_keys:
            return
        cutoff = self._clock() - self.window_seconds
        for key in [k for k, times in self._failures.items() if times[-1] <= cutoff]:
            del self._failures[key]
        while len(self._failures) > self.max_keys:
            del self._failures[next(iter(self._failures))]
