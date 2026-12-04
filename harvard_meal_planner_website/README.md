# FeedMe (Harvard Meal Planner)

#### Video Demo: https://youtu.be/gQS6CYNJGTA

**Gallery demo page (no setup):** https://lamokodieh-ops.github.io/projects/feedme/

## What is FeedMe?

FeedMe is a web application designed for Harvard students to plan, organize, and track their meals throughout the week. The app integrates with Harvard University Dining Services (HUDS) menus, allowing you to browse what's being served at Annenberg dining hall and add those items directly to your personal meal plan.

**At a glance:**
- Plan meals for the whole week (Sunday–Saturday)
- Pull real HUDS menus and add items with one click
- Track favorites, ratings, and meals you've actually eaten
- View statistics: most eaten meals, favorite days, and more

---

## Table of Contents

1. [Installation and Setup](#installation-and-setup)
2. [Getting Started](#getting-started)
3. [Features Overview](#features-overview)
4. [How to Use the Application](#how-to-use-the-application)
5. [Troubleshooting](#troubleshooting)
6. [Current Limitations](#current-limitations)
7. [Credits](#credits)

---

## Installation and Setup

### Prerequisites

Before you begin, make sure you have:
- **Python 3.10 or higher** installed on your computer
- **pip** (Python package manager, usually included with Python)
- A modern web browser (Chrome, Firefox, Safari, or Edge)

### Step 1: Download the Project

Download or clone the project files to your computer:

```bash
git clone https://github.com/lamokodieh-ops/projects.git
cd projects/harvard_meal_planner_website
```

### Step 2: Install Dependencies

Open a terminal or command prompt in the project folder and run:

```bash
pip install -r requirements.txt
```

This installs the required packages:
- **Flask**: The web framework that powers the application
- **Werkzeug**: Security utilities for password hashing
- **requests**: HTTP library for fetching HUDS menus
- **beautifulsoup4**: HTML parsing for menu scraping

### Step 3: Run the Application

Start the Flask development server:

```bash
python app.py
```

You should see output similar to:

```
 * Running on http://127.0.0.1:5000
```

### Deploy for display (Render)

This is a Flask app, so it needs a Python host, not GitHub Pages.

1. Create a free [Render](https://render.com) **Web Service** from this repo.
2. Settings:
   - **Root Directory:** `harvard_meal_planner_website`
   - **Build Command:** `pip install -r requirements.txt`
   - **Start Command:** `gunicorn app:app`
3. Set env var `SECRET_KEY` to a long random string.

Or use the included [`render.yaml`](./render.yaml) Blueprint.

Render's free plan has no persistent disk. The database is wiped whenever the service restarts or
redeploys, and a free service restarts after it sleeps, so accounts and meals don't last. To keep them, use a
paid plan with a disk and set `DATABASE` to a path on it.

**Video demo:** https://youtu.be/gQS6CYNJGTA

### Step 4: Access the Application

Open your web browser and navigate to:

```
http://localhost:5000
```

The database (`meal_planner.db`) is created on first run. It stays on your machine and is not committed.

### Running the tests

```bash
python -m unittest
```

The tests cover the HUDS menu parser, form validation, the week plan, history, favorites, stats,
notifications, the menu fetch (with HUDS mocked), logging in, CSRF, who can change a meal, security
headers and secret handling.

---

## Getting Started

### Creating Your Account

1. When you first open the app, you'll see what FeedMe does
2. Click **"Create an account"**
3. Enter your desired username, email, and password
   - Username must be 3-20 characters, start with a letter, and use only letters, numbers, or underscores
   - Password must be at least 6 characters
4. Click **"Create account"**
5. You'll be logged in and taken to your week

### Your First Login

After registration or when returning to the app:
1. Enter your username (not email) and password
2. Click **"Log in"**
3. You'll see this week's plan

### Try it with demo data

To look around without HUDS access, load the demo account and a real week of Annenberg menus
(saved in `demo_menu.json` and moved to start today):

```bash
python seed_gallery.py
```

Then log in as `gallerydemo` with the password `harvard1`. The script only resets that account.
It does replace the saved HUDS menu.

### Navigating the App

The crimson bar at the top has everything:
- **Week**: your meal plan (home page)
- **HUDS menu**: the saved dining hall menu
- **Add a meal**: a new meal for any day
- **History**: every meal, grouped by day, 200 to a page
- **Favorites**: meals you hearted, ready to plan again
- **Stats**: what you eat, when, and what you rate highest
- The bell is **Notifications**, the gear is **Settings**, the sun or moon switches the theme, and the last icon logs you out.

On a phone the same links scroll sideways under the logo.

---

## Features Overview

### The week plan

- Sunday to Saturday as a grid: days across, meals down. On phones it becomes a list of days.
- Breakfast, lunch and dinner rows are always there. Brunch and snacks appear when a week has them.
- Today's column is highlighted. Arrows move between weeks, and **This week** comes back.
- A line above the grid counts what's planned, eaten and hearted, with a bar for eaten.
- Every empty slot has an **Add** link that fills in the day and meal for you.

### Eaten, ratings and favorites

- Tick the circle next to a meal once you've eaten it. Only eaten meals count in Stats.
- Stars appear once a meal is eaten. Tap a star to rate, tap the same star again to clear it.
- The heart marks a favorite. Favorites show up on **Add a meal** as one-click picks.
- Changes save right away. If the network drops, the control flips back and says so.

### HUDS menu

- One meal at a time (Breakfast, Lunch, Dinner tabs, with item counts), grouped by station.
- It opens on the meal that's being served now. Arrows move a day at a time.
- Tick several dishes and add them all to that day's meal from the bar at the bottom.
- **Add** next to a dish opens the form with the dish, meal and day filled in.
- The heart next to a dish turns on a notification for days it's served.
- **Fetch the menu again** saves the next seven days. If HUDS can't be reached, the menu you already have stays.

### Stats

- A summary sentence, then meals eaten over the last 30 days, by meal, and by day of the week.
- Every chart has a **Show as a table** option.
- Lists of what you rated highest and ate most often.

### Notifications and settings

- The bell shows how many are unread. Each hearted dish gets one notification on a day it's served.
- Delete one, several, or clear them all. Cleared notifications don't come back that day.
- Settings turns notifications on or off, lists your hearted HUDS dishes, and sets the theme
  (match your device, light or dark).
- **Export feedback** (History or Settings) downloads all your meal feedback as a text file.

---

## How to Use the Application

### Adding meals

1. **From the week:** click **Add** in any empty slot, or **Add a meal** at the top.
2. **From the HUDS menu:** tick dishes and use the bar at the bottom, or click **Add** next to one dish.
3. **From History or Favorites:** click **Plan again**.

Pick the meal, name it, choose the date, and optionally rate it or add a note. If something is
missing, the form says what and keeps what you typed.

### Editing and deleting

Click a meal's name anywhere to edit it. The edit page also has feedback, the eaten box, and
**Delete meal** at the bottom. History has a delete button on each row too.

---

## Troubleshooting

### "Database is locked" Error

This can happen if another process is accessing the database.
- Close any other applications that might be using the database
- If running multiple instances of the app, close the extras
- Try restarting the application

### HUDS Menu Not Loading

1. Make sure you have an internet connection
2. Click **"Fetch the menu again"**
3. If HUDS can't be reached, FeedMe says so and keeps the menu you already had. Use the **Official HUDS menus** link and add the meal by hand.

### Login Issues

- Make sure you're entering your **username** (not your email)
- Passwords are case-sensitive, so check your caps lock
- If you forgot your password, you'll need to create a new account (no password reset currently available)

### Meals Not Appearing on Dashboard

- Make sure you selected the correct date when adding the meal
- The week plan shows one week at a time. Use the arrows to move between weeks
- Check **"History"** to find any meal by day

### Page Not Loading or Errors

- Try refreshing the page
- Clear your browser cache
- Make sure the Flask server is still running in your terminal
- Check the terminal for error messages

---

## Current Limitations

- **Annenberg Only**: Only Annenberg dining hall menus are currently supported (no upperclass houses yet)
- **Scraping Dependency**: HUDS menus are fetched from the public website. If Harvard changes their page layout, the scraping may break until it's updated
- **No Password Reset**: If you forget your password, you'll need to create a new account
- **No Email Verification**: Accounts are created without email confirmation
- **Single User Sessions**: Logging in from another browser will not log you out of the first

---

## Credits

- **Framework**: Flask (Python)
- **Database**: SQLite
- **Styling**: Custom CSS, Barlow and Zilla Slab fonts (SIL Open Font License, files in `static/fonts`)
- **Icons**: Drawn SVG icons in `templates/base.html`
- **Menu Data**: Harvard University Dining Services (HUDS). FeedMe is a student project and isn't run by HUDS.

---

Thank you for using FeedMe.
