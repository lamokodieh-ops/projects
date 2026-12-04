import unittest
from datetime import datetime, timedelta, timezone

from validation import (
    MAX_AMOUNT,
    is_email,
    isoformat_utc,
    json_object,
    number,
    password_text,
    text,
    ticker,
    timestamp,
)


class JsonObjectTests(unittest.TestCase):
    def test_keeps_an_object(self):
        self.assertEqual(json_object({"a": 1}), {"a": 1})

    def test_turns_other_bodies_into_an_empty_object(self):
        # A list body used to reach data.get(...) and crash with a 500.
        for body in (None, [], [1, 2], "text", 5):
            with self.subTest(body=body):
                self.assertEqual(json_object(body), {})


class TextTests(unittest.TestCase):
    def test_strips_and_defaults_to_empty(self):
        self.assertEqual(text("  Rent  ", "Category", 60), "Rent")
        self.assertEqual(text(None, "Category", 60), "")

    def test_refuses_values_that_are_not_text(self):
        # These used to raise AttributeError on .strip() and return a 500.
        for value in (5, 1.5, True, [], {}):
            with self.subTest(value=value):
                with self.assertRaisesRegex(ValueError, "Category must be text"):
                    text(value, "Category", 60)

    def test_refuses_text_longer_than_the_column(self):
        with self.assertRaisesRegex(ValueError, "60 characters or fewer"):
            text("x" * 61, "Category", 60)

    def test_password_keeps_spaces_and_refuses_non_text(self):
        self.assertEqual(password_text("  pass word "), "  pass word ")
        self.assertEqual(password_text(None), "")
        with self.assertRaises(ValueError):
            password_text(12345678)


class EmailTests(unittest.TestCase):
    def test_accepts_plain_addresses(self):
        self.assertTrue(is_email("casey@example.com"))

    def test_refuses_text_that_is_not_an_address(self):
        for value in ("casey", "casey@", "@example.com", "casey@example", "ca sey@example.com"):
            with self.subTest(value=value):
                self.assertFalse(is_email(value))


class TickerTests(unittest.TestCase):
    def test_accepts_common_ticker_shapes(self):
        for value, expected in (("aapl", "AAPL"), ("BRK.B", "BRK.B"), ("brk-b", "BRK-B"), ("^GSPC", "^GSPC"), ("EURUSD=X", "EURUSD=X")):
            with self.subTest(value=value):
                self.assertEqual(ticker(value), expected)

    def test_missing_symbol_is_empty(self):
        self.assertEqual(ticker(None), "")
        self.assertEqual(ticker("   "), "")

    def test_refuses_text_that_could_change_the_quote_url(self):
        for value in ("../v7/finance/quote", "AAPL?x=1", "AAPL#", "A APL", "AAPL/"):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    ticker(value)

    def test_refuses_symbols_longer_than_the_column(self):
        with self.assertRaises(ValueError):
            ticker("A" * 21)


class NumberTests(unittest.TestCase):
    def test_reads_numbers_and_numeric_text(self):
        self.assertEqual(number(12, "Amount"), 12.0)
        self.assertEqual(number("12.5", "Amount"), 12.5)
        self.assertEqual(number(-3, "Amount"), -3.0)

    def test_missing_means_zero(self):
        self.assertEqual(number(None, "Amount"), 0.0)
        self.assertEqual(number("", "Amount"), 0.0)

    def test_refuses_nan_and_infinity(self):
        # abs(float("nan")) <= 0 is False, so nan used to pass the amount check and
        # turn the cash balance into nan. "inf" made it infinite.
        for value in ("nan", "NaN", "inf", "-Infinity", float("nan"), float("inf")):
            with self.subTest(value=value):
                with self.assertRaisesRegex(ValueError, "Amount must be a number"):
                    number(value, "Amount")

    def test_refuses_huge_values(self):
        with self.assertRaisesRegex(ValueError, "too large"):
            number(MAX_AMOUNT * 10, "Amount")
        with self.assertRaises(ValueError):
            number(10**400, "Amount")
        with self.assertRaises(ValueError):
            number("1e400", "Amount")

    def test_refuses_values_that_are_not_numbers(self):
        for value in ("ten", True, [], {}):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    number(value, "Amount")


class TimestampTests(unittest.TestCase):
    def test_reads_utc_with_z(self):
        self.assertEqual(timestamp("2026-03-01T09:30:00Z"), datetime(2026, 3, 1, 9, 30, tzinfo=timezone.utc))

    def test_converts_other_zones_to_utc(self):
        # Stored without a zone, a +05:00 time used to be kept as local wall time, five hours off.
        self.assertEqual(timestamp("2026-03-01T09:30:00+05:00"), datetime(2026, 3, 1, 4, 30, tzinfo=timezone.utc))

    def test_reads_text_without_a_zone_as_utc(self):
        self.assertEqual(timestamp("2026-03-01T09:30:00"), datetime(2026, 3, 1, 9, 30, tzinfo=timezone.utc))

    def test_refuses_bad_dates(self):
        for value in ("yesterday", "2026-13-01", 1700000000, None):
            with self.subTest(value=value):
                with self.assertRaisesRegex(ValueError, "Invalid date format"):
                    timestamp(value)


class IsoformatUtcTests(unittest.TestCase):
    def test_marks_database_times_as_utc(self):
        # SQLite returns times without a zone. Sent as "2026-12-04T01:30:00", a browser in
        # New York reads 1:30 AM on Dec 4 local time, although it was 8:30 PM on Dec 3 there.
        self.assertEqual(isoformat_utc(datetime(2026, 12, 4, 1, 30)), "2026-12-04T01:30:00+00:00")

    def test_converts_other_zones_to_utc(self):
        eastern = timezone(timedelta(hours=-5))
        self.assertEqual(isoformat_utc(datetime(2026, 12, 3, 20, 30, tzinfo=eastern)), "2026-12-04T01:30:00+00:00")

    def test_round_trips_with_timestamp(self):
        value = timestamp("2026-03-01T09:30:00Z")
        self.assertEqual(timestamp(isoformat_utc(value)), value)

    def test_missing_time_stays_missing(self):
        self.assertIsNone(isoformat_utc(None))


if __name__ == "__main__":
    unittest.main()
