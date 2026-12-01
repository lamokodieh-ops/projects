import unittest

from huds import default_meal_for_hour, is_valid_food_item, parse_menu_lines, tidy_category


class FoodItemTests(unittest.TestCase):
    def test_keeps_dishes_named_after_diets(self):
        # These used to be dropped because "vegan" and "halal" were matched anywhere
        self.assertTrue(is_valid_food_item("Vegan Black Bean Burger"))
        self.assertTrue(is_valid_food_item("Halal Chicken Shawarma"))
        self.assertTrue(is_valid_food_item("Vegetarian Lasagna"))

    def test_drops_legend_words_on_their_own(self):
        self.assertFalse(is_valid_food_item("Vegan"))
        self.assertFalse(is_valid_food_item("Halal"))

    def test_drops_page_chrome_and_sizes(self):
        self.assertFalse(is_valid_food_item("Menus subject to change"))
        self.assertFalse(is_valid_food_item("3 OZ"))
        self.assertFalse(is_valid_food_item("12"))
        self.assertFalse(is_valid_food_item("BREAKFAST ENTREES"))


class CategoryTests(unittest.TestCase):
    def test_title_cases_without_breaking_apostrophes(self):
        self.assertEqual(tidy_category("-- TODAY'S SOUP --"), "Today's Soup")

    def test_spaces_commas_and_slashes(self):
        self.assertEqual(tidy_category("-- VEG,VEGAN --"), "Veg, Vegan")
        self.assertEqual(tidy_category("SAND/ DELI"), "Sand / Deli")


class ParseMenuTests(unittest.TestCase):
    LINES = [
        "Harvard University Dining Services",
        "Breakfast Menu",
        "-- BREAKFAST ENTREES --",
        "Scrambled Cage Free Eggs",
        "Vegan",
        "Tofu Scramble",
        "Lunch Menu",
        "-- BRAIN BREAK --",
        "Carrots",
        "-- BREAKFAST MEATS --",
        "Pork Sausage Patty",
        "-- ENTREES --",
        "Vegan Chili",
        "Vegan Chili",
        "Dinner Menu",
        "-- HALAL --",
        "Butter Chicken(H)",
    ]

    def test_reads_meals_stations_and_items_in_order(self):
        items = parse_menu_lines(self.LINES)
        self.assertIn(("breakfast", "Breakfast Entrees", "Scrambled Cage Free Eggs"), items)
        self.assertIn(("lunch", "Entrees", "Vegan Chili"), items)
        self.assertIn(("dinner", "Halal", "Butter Chicken(H)"), items)

    def test_skips_legends_and_duplicates(self):
        names = [name for _meal, _cat, name in parse_menu_lines(self.LINES)]
        self.assertNotIn("Vegan", names)
        self.assertEqual(names.count("Vegan Chili"), 1)

    def test_brain_break_counts_as_lunch_and_breakfast_items_stay_breakfast(self):
        items = parse_menu_lines(self.LINES)
        self.assertIn(("lunch", "Brain Break", "Carrots"), items)
        self.assertIn(("breakfast", "Breakfast Meats", "Pork Sausage Patty"), items)

    def test_ignores_text_before_the_first_meal(self):
        names = [name for _meal, _cat, name in parse_menu_lines(self.LINES)]
        self.assertNotIn("Harvard University Dining Services", names)


class DefaultMealTests(unittest.TestCase):
    def test_follows_the_time_of_day(self):
        self.assertEqual(default_meal_for_hour(8), "breakfast")
        self.assertEqual(default_meal_for_hour(12), "lunch")
        self.assertEqual(default_meal_for_hour(18), "dinner")


if __name__ == "__main__":
    unittest.main()
