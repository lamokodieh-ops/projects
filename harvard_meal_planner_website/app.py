# FeedMe (Harvard Meal Planner)
# A web-based meal planning app with Harvard HUDS dining integration
# See README.md for usage and DESIGN.md for technical details


# IMPORTS

# Flask web framework and utilities
from flask import Flask, render_template, request, redirect, url_for, flash, session, jsonify, make_response

# Password hashing for secure authentication
from werkzeug.security import generate_password_hash, check_password_hash

# SQLite database interface
import sqlite3

# Operating system utilities (for random key generation)
import os

# Date and time handling
from datetime import datetime, timedelta, timezone

# Decorator utilities (for preserving function metadata)
from functools import wraps

# HTTP requests library (for HUDS menu scraping)
import requests

# HTML parsing library (for extracting menu items from HUDS website)
from bs4 import BeautifulSoup

import secrets

from csrf import token_from_request, tokens_match, wants_json_response
from huds import default_meal_for_hour, parse_menu_lines
from security import DEV_SECRET_DEFAULT, is_production_env, resolve_secret
from validation import (
    MEAL_TYPES,
    clean_menu_items,
    is_valid_email,
    is_valid_username,
    parse_meal_date,
    parse_rating,
    validate_meal_fields,
    validate_password,
)


# APPLICATION CONFIGURATION

# Initialize Flask application
app = Flask(__name__)

# Secret key for session encryption (set SECRET_KEY in production)
app.secret_key = resolve_secret(os.environ, name="SECRET_KEY", default=DEV_SECRET_DEFAULT)

# Session cookie: not readable by scripts, not sent on cross-site posts, HTTPS only in production.
# Requests over 1 MB get a 413. FeedMe's forms and JSON are a few KB, and Flask has no limit by default.
app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=is_production_env(os.environ),
    MAX_CONTENT_LENGTH=1024 * 1024,
)

# SQLite database file path (override with DATABASE for tests)
DATABASE = os.environ.get("DATABASE", "meal_planner.db")

# Meals shown as rows on the week plan. Brunch and snacks appear when a week has them.
MAIN_MEAL_TYPES = ("breakfast", "lunch", "dinner")


def ensure_csrf_token():
    token = session.get("csrf_token")
    if not token:
        token = secrets.token_hex(32)
        session["csrf_token"] = token
    return token


@app.context_processor
def inject_csrf_token():
    return {"csrf_token": ensure_csrf_token()}


@app.before_request
def enforce_csrf():
    if request.method not in ("POST", "PUT", "PATCH", "DELETE"):
        return None
    provided = token_from_request(request.form, request.headers)
    if tokens_match(session.get("csrf_token"), provided):
        return None
    if wants_json_response(request.headers):
        return jsonify({"error": "Invalid or missing CSRF token", "success": False}), 403
    flash("Your session expired. Please try again.", "error")
    return redirect(url_for("index"))


# Scripts, styles, fonts and images come from FeedMe itself, and no other site may put its pages in a frame.
# Styles allow inline style="" because the week grid and charts size themselves with it.
CONTENT_SECURITY_POLICY = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; "
    "font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'self'; object-src 'none'; "
    "frame-ancestors 'none'"
)


@app.after_request
def add_security_headers(response):
    response.headers.setdefault('Content-Security-Policy', CONTENT_SECURITY_POLICY)
    response.headers.setdefault('X-Frame-Options', 'DENY')
    response.headers.setdefault('X-Content-Type-Options', 'nosniff')
    response.headers.setdefault('Referrer-Policy', 'same-origin')
    return response



# DATABASE HELPER FUNCTIONS

def get_db():
    # Create database connection with Row factory for dict-like access
    conn = sqlite3.connect(DATABASE)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    # Create all tables and run schema migrations
    conn = get_db()
    cursor = conn.cursor()
    
    # Users table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            notifications_enabled INTEGER DEFAULT 1
        )
    ''')
    
    # Meals table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS meals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            meal_type TEXT NOT NULL,
            meal_name TEXT NOT NULL,
            meal_date DATE NOT NULL,
            description TEXT,
            is_favorite INTEGER DEFAULT 0,
            rating INTEGER DEFAULT 0,
            feedback TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (id)
        )
    ''')
    
    # HUDS Menu table (cache for scraped menus)
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS huds_menu (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            location TEXT NOT NULL,
            meal_type TEXT NOT NULL,
            item_name TEXT NOT NULL,
            menu_date DATE NOT NULL,
            category TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    # Favorite HUDS Items table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS favorite_huds_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            item_name TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (id),
            UNIQUE(user_id, item_name)
        )
    ''')
    
    # Notifications table
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            message TEXT NOT NULL,
            notification_type TEXT DEFAULT 'info',
            is_read INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (id)
        )
    ''')
    
    # Schema migrations (add columns if they don't exist)
    try:
        cursor.execute('ALTER TABLE meals ADD COLUMN is_favorite INTEGER DEFAULT 0')
    except sqlite3.OperationalError:
        pass  # Column already exists, ignore the error
    
    try:
        cursor.execute('ALTER TABLE meals ADD COLUMN rating INTEGER DEFAULT 0')
    except sqlite3.OperationalError:
        pass
    
    try:
        cursor.execute('ALTER TABLE meals ADD COLUMN feedback TEXT')
    except sqlite3.OperationalError:
        pass
    
    try:
        cursor.execute('ALTER TABLE users ADD COLUMN notifications_enabled INTEGER DEFAULT 1')
    except sqlite3.OperationalError:
        pass
    
    try:
        cursor.execute('ALTER TABLE meals ADD COLUMN is_eaten INTEGER DEFAULT 0')
    except sqlite3.OperationalError:
        pass

    # The last day we sent a notification for this hearted dish (YYYY-MM-DD)
    try:
        cursor.execute('ALTER TABLE favorite_huds_items ADD COLUMN notified_on DATE')
    except sqlite3.OperationalError:
        pass

    conn.commit()
    conn.close()

# AUTHENTICATION DECORATOR

@app.before_request
def forget_stale_session():
    # A session cookie outlives the database. On a fresh database (Render's free plan wipes it on
    # every restart) the old user id is missing, or belongs to whoever registered next.
    # Drop the session unless that id is still the same account.
    if request.endpoint == 'static' or 'user_id' not in session:
        return None
    conn = get_db()
    user = conn.execute('SELECT username FROM users WHERE id = ?', (session['user_id'],)).fetchone()
    conn.close()
    if user is None or user['username'] != session.get('username'):
        session.clear()
    return None


def login_required(f):
    # Decorator that redirects to login if user is not authenticated
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            flash('Please log in to access this page.', 'warning')
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return decorated_function

# SHARED HELPERS

def week_start(day):
    # Weeks run Sunday to Saturday, like the HUDS menus
    return day - timedelta(days=(day.weekday() + 1) % 7)


def local_time(stamp, tz=None):
    # SQLite's CURRENT_TIMESTAMP is UTC ("2026-12-04 06:00:00"). Turn it into the server's own time zone,
    # the same clock datetime.now() uses for "today". tz is only for tests. Unreadable values give None.
    try:
        utc = datetime.fromisoformat(str(stamp)).replace(tzinfo=timezone.utc)
    except ValueError:
        return None
    return utc.astimezone(tz)


def safe_next(default_endpoint, **values):
    # Only follow "next" when it names one of our own list pages
    allowed = {'dashboard', 'history', 'favorites'}
    endpoint = request.form.get('next', '')
    if endpoint in allowed:
        return url_for(endpoint)
    return url_for(default_endpoint, **values)


@app.context_processor
def inject_shell():
    # Unread count for the bell in the header, on every signed-in page
    unread = 0
    if 'user_id' in session:
        conn = get_db()
        row = conn.execute(
            'SELECT COUNT(*) AS count FROM notifications WHERE user_id = ? AND is_read = 0',
            (session['user_id'],)
        ).fetchone()
        conn.close()
        unread = row['count'] if row else 0
    return {'unread_count': unread, 'today': datetime.now().date()}


# ROUTES - PUBLIC (No authentication required)

@app.route('/')
def index():
    # Signed-in people go to their week. Everyone else sees what FeedMe does.
    if 'user_id' in session:
        return redirect(url_for('dashboard'))
    return render_template('landing.html')

@app.route('/register', methods=['GET', 'POST'])
def register():
    # User registration with validation
    if request.method == 'POST':
        username = request.form.get('username', '').strip()
        email = request.form.get('email', '').strip().lower()
        password = request.form.get('password', '')
        confirm_password = request.form.get('confirm_password', '')
        
        # Check for empty fields with specific messages
        if not username:
            flash('Please enter a username.', 'error')
            return render_template('register.html')
        
        if not email:
            flash('Please enter your email address.', 'error')
            return render_template('register.html')
        
        if not password:
            flash('Please enter a password.', 'error')
            return render_template('register.html')
        
        if not confirm_password:
            flash('Please confirm your password.', 'error')
            return render_template('register.html')
        
        # Validate username format
        is_valid, error_msg = is_valid_username(username)
        if not is_valid:
            flash(error_msg, 'error')
            return render_template('register.html')
        
        # Validate email format
        if not is_valid_email(email):
            flash('Please enter a valid email address (e.g., user@example.com).', 'error')
            return render_template('register.html')
        
        # Validate password
        is_valid, error_msg = validate_password(password)
        if not is_valid:
            flash(error_msg, 'error')
            return render_template('register.html')
        
        # Check passwords match
        if password != confirm_password:
            flash('Passwords do not match. Please try again.', 'error')
            return render_template('register.html')
        
        conn = get_db()
        cursor = conn.cursor()
        
        # Check if username already exists
        cursor.execute('SELECT id FROM users WHERE username = ?', (username,))
        if cursor.fetchone():
            flash(f'The username "{username}" is already taken. Please choose another.', 'error')
            conn.close()
            return render_template('register.html')
        
        # Check if email already exists
        cursor.execute('SELECT id FROM users WHERE email = ?', (email,))
        if cursor.fetchone():
            flash('An account with this email already exists. Try logging in instead.', 'error')
            conn.close()
            return render_template('register.html')
        
        # Create new user
        password_hash = generate_password_hash(password)
        cursor.execute(
            'INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)',
            (username, email, password_hash)
        )
        conn.commit()
        user_id = cursor.lastrowid
        conn.close()
        
        session.clear()
        session['user_id'] = user_id
        session['username'] = username
        flash(f'Welcome to FeedMe, {username}. Start by adding a meal or fetching the HUDS menu.', 'success')
        return redirect(url_for('dashboard'))
    
    return render_template('register.html')

@app.route('/login', methods=['GET', 'POST'])
def login():
    # User login (generic error message for security)
    if request.method == 'POST':
        username = request.form.get('username', '').strip()
        password = request.form.get('password', '')
        
        # Check for empty fields with specific messages
        if not username:
            flash('Please enter your username.', 'error')
            return render_template('login.html')
        
        if not password:
            flash('Please enter your password.', 'error')
            return render_template('login.html')
        
        conn = get_db()
        cursor = conn.cursor()
        cursor.execute('SELECT id, username, password_hash FROM users WHERE username = ?', (username,))
        user = cursor.fetchone()
        conn.close()
        
        if user and check_password_hash(user['password_hash'], password):
            # Start a fresh session on sign in
            session.clear()
            session['user_id'] = user['id']
            session['username'] = user['username']
            return redirect(url_for('dashboard'))
        else:
            # Generic message for security (don't reveal if username exists)
            flash('Incorrect username or password. Please check your credentials and try again.', 'error')
    
    return render_template('login.html')

@app.route('/logout', methods=['POST'])
def logout():
    # POST only, so another site can't sign people out with a link
    session.clear()
    flash('You are logged out.', 'info')
    return redirect(url_for('login'))

# ROUTES - PROTECTED (Authentication required)

@app.route('/dashboard')
@login_required
def dashboard():
    # The week plan (Sunday to Saturday). ?week=YYYY-MM-DD shows the week holding that day.
    user_id = session['user_id']
    today = datetime.now().date()
    start = week_start(parse_meal_date(request.args.get('week')) or today)
    week_dates = [start + timedelta(days=i) for i in range(7)]

    conn = get_db()
    rows = conn.execute('''
        SELECT id, meal_type, meal_name, meal_date, description, is_favorite, rating, is_eaten
        FROM meals
        WHERE user_id = ? AND meal_date BETWEEN ? AND ?
        ORDER BY meal_date, created_at, id
    ''', (user_id, week_dates[0].isoformat(), week_dates[-1].isoformat())).fetchall()
    conn.close()

    # One query for the week, grouped here by day and meal
    meals_by_date_type = {d: {t: [] for t in MEAL_TYPES} for d in week_dates}
    for meal in rows:
        day = parse_meal_date(meal['meal_date'])
        if day in meals_by_date_type and meal['meal_type'] in MEAL_TYPES:
            meals_by_date_type[day][meal['meal_type']].append(meal)

    # Breakfast, lunch and dinner are always rows. Brunch and snacks only when used this week.
    used = {meal['meal_type'] for meal in rows}
    row_order = ('breakfast', 'brunch', 'lunch', 'dinner', 'snacks')
    row_types = [t for t in row_order if t in MAIN_MEAL_TYPES or t in used]

    summary = {
        'planned': len(rows),
        'eaten': sum(1 for meal in rows if meal['is_eaten']),
        'favorites': sum(1 for meal in rows if meal['is_favorite']),
    }

    return render_template('dashboard.html',
                         week_dates=week_dates,
                         meals_by_date_type=meals_by_date_type,
                         row_types=row_types,
                         summary=summary,
                         is_this_week=(start == week_start(today)),
                         prev_week=(start - timedelta(days=7)).isoformat(),
                         next_week=(start + timedelta(days=7)).isoformat())

def recent_favorites(user_id, limit=8):
    # Favorite meal names, newest first, without repeats. Used as one-click picks.
    conn = get_db()
    rows = conn.execute('''
        SELECT meal_name, meal_type
        FROM meals
        WHERE user_id = ? AND is_favorite = 1
        ORDER BY meal_date DESC, id DESC
    ''', (user_id,)).fetchall()
    conn.close()
    picks, seen = [], set()
    for row in rows:
        key = row['meal_name'].lower()
        if key not in seen:
            seen.add(key)
            picks.append(row)
        if len(picks) == limit:
            break
    return picks


@app.route('/add_meal', methods=['GET', 'POST'])
@login_required
def add_meal():
    # Add a meal. Errors re-show the form with what was typed.
    user_id = session['user_id']
    if request.method == 'POST':
        errors, meal = validate_meal_fields(
            request.form.get('meal_type'),
            request.form.get('meal_name'),
            request.form.get('meal_date'),
            request.form.get('description'),
        )
        meal['is_favorite'] = 1 if request.form.get('is_favorite') else 0
        meal['rating'] = parse_rating(request.form.get('rating', 0))

        if errors:
            return render_template('add_meal.html', form=meal, errors=errors,
                                   meal_types=MEAL_TYPES, picks=recent_favorites(user_id)), 400

        conn = get_db()
        conn.execute('''
            INSERT INTO meals (user_id, meal_type, meal_name, meal_date, description, is_favorite, rating)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ''', (user_id, meal['meal_type'], meal['meal_name'], meal['meal_date'],
              meal['description'], meal['is_favorite'], meal['rating']))
        conn.commit()
        conn.close()

        flash(f'Added "{meal["meal_name"]}" to {meal["meal_type"]}.', 'success')
        return redirect(url_for('dashboard', week=meal['meal_date']))

    # Pre-fill from the week plan or the HUDS menu (?date=, ?meal_type=, ?meal_name=)
    day = parse_meal_date(request.args.get('date')) or datetime.now().date()
    meal_type = request.args.get('meal_type', '')
    form = {
        'meal_type': meal_type if meal_type in MEAL_TYPES else '',
        'meal_name': request.args.get('meal_name', '')[:100],
        'meal_date': day.isoformat(),
        'description': '',
        'is_favorite': 0,
        'rating': 0,
    }
    return render_template('add_meal.html', form=form, errors={},
                           meal_types=MEAL_TYPES, picks=recent_favorites(user_id))

@app.route('/add_multiple_meals', methods=['POST'])
@login_required
def add_multiple_meals():
    # Add several HUDS items to one meal at once (JSON from the menu page)
    user_id = session['user_id']
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        data = {}   # not JSON, or a list or string: the checks below answer with a 400

    items = clean_menu_items(data.get('items'))
    meal_type = str(data.get('meal_type', '')).lower()
    day = parse_meal_date(data.get('meal_date')) or datetime.now().date()

    if not items:
        return jsonify({'success': False, 'error': 'Select at least one item.'}), 400
    if meal_type not in MEAL_TYPES:
        return jsonify({'success': False, 'error': 'Choose a meal for these items.'}), 400

    conn = get_db()
    conn.executemany('''
        INSERT INTO meals (user_id, meal_type, meal_name, meal_date, description, is_favorite, rating)
        VALUES (?, ?, ?, ?, '', 0, 0)
    ''', [(user_id, meal_type, name, day.isoformat()) for name in items])
    conn.commit()
    conn.close()

    return jsonify({
        'success': True,
        'count': len(items),
        'meal_type': meal_type,
        'week_url': url_for('dashboard', week=day.isoformat()),
    })

@app.route('/edit_meal/<int:meal_id>', methods=['GET', 'POST'])
@login_required
def edit_meal(meal_id):
    # Edit a meal you own. Errors re-show the form with what was typed.
    user_id = session['user_id']
    conn = get_db()
    meal = conn.execute('SELECT * FROM meals WHERE id = ? AND user_id = ?', (meal_id, user_id)).fetchone()

    if not meal:
        conn.close()
        flash("That meal doesn't exist or isn't yours.", 'error')
        return redirect(url_for('dashboard'))

    if request.method == 'POST':
        errors, form = validate_meal_fields(
            request.form.get('meal_type'),
            request.form.get('meal_name'),
            request.form.get('meal_date'),
            request.form.get('description'),
            request.form.get('feedback'),
        )
        form['is_favorite'] = 1 if request.form.get('is_favorite') else 0
        form['is_eaten'] = 1 if request.form.get('is_eaten') else 0
        form['rating'] = parse_rating(request.form.get('rating', 0))
        form['id'] = meal_id

        if errors:
            conn.close()
            return render_template('edit_meal.html', form=form, errors=errors, meal_types=MEAL_TYPES), 400

        conn.execute('''
            UPDATE meals
            SET meal_type = ?, meal_name = ?, meal_date = ?, description = ?,
                is_favorite = ?, is_eaten = ?, rating = ?, feedback = ?
            WHERE id = ? AND user_id = ?
        ''', (form['meal_type'], form['meal_name'], form['meal_date'], form['description'],
              form['is_favorite'], form['is_eaten'], form['rating'], form['feedback'], meal_id, user_id))
        conn.commit()
        conn.close()

        flash(f'Saved "{form["meal_name"]}".', 'success')
        return redirect(url_for('dashboard', week=form['meal_date']))

    conn.close()
    form = dict(meal)
    form['feedback'] = form.get('feedback') or ''
    form['description'] = form.get('description') or ''
    return render_template('edit_meal.html', form=form, errors={}, meal_types=MEAL_TYPES)

@app.route('/delete_meal/<int:meal_id>', methods=['POST'])
@login_required
def delete_meal(meal_id):
    # Delete a meal you own
    user_id = session['user_id']
    conn = get_db()
    meal = conn.execute('SELECT meal_name, meal_date FROM meals WHERE id = ? AND user_id = ?',
                        (meal_id, user_id)).fetchone()

    if meal:
        conn.execute('DELETE FROM meals WHERE id = ? AND user_id = ?', (meal_id, user_id))
        conn.commit()
        flash(f'Deleted "{meal["meal_name"]}".', 'success')
        target = safe_next('dashboard', week=meal['meal_date'])
    else:
        flash("That meal doesn't exist or isn't yours.", 'error')
        target = url_for('dashboard')

    conn.close()
    return redirect(target)

@app.route('/toggle_favorite/<int:meal_id>', methods=['POST'])
@login_required
def toggle_favorite(meal_id):
    # Toggle favorite status of a meal
    user_id = session['user_id']
    conn = get_db()
    cursor = conn.cursor()
    
    cursor.execute('SELECT is_favorite FROM meals WHERE id = ? AND user_id = ?', (meal_id, user_id))
    meal = cursor.fetchone()
    
    if meal:
        new_status = 0 if meal['is_favorite'] else 1
        cursor.execute('UPDATE meals SET is_favorite = ? WHERE id = ? AND user_id = ?', 
                      (new_status, meal_id, user_id))
        conn.commit()
        
        if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
            conn.close()
            return jsonify({'success': True, 'is_favorite': new_status})
    elif request.headers.get('X-Requested-With') == 'XMLHttpRequest':
        conn.close()
        return jsonify({'success': False, 'error': 'Meal not found'}), 404
    
    conn.close()
    return redirect(request.referrer or url_for('dashboard'))

@app.route('/rate_meal/<int:meal_id>', methods=['POST'])
@login_required
def rate_meal(meal_id):
    # Rate a meal (0-5 stars)
    user_id = session['user_id']
    rating = parse_rating(request.form.get('rating', 0))
    
    conn = get_db()
    cursor = conn.cursor()
    
    cursor.execute('UPDATE meals SET rating = ? WHERE id = ? AND user_id = ?', 
                  (rating, meal_id, user_id))
    conn.commit()
    found = cursor.rowcount > 0
    
    if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
        conn.close()
        if not found:
            return jsonify({'success': False, 'error': 'Meal not found'}), 404
        return jsonify({'success': True, 'rating': rating})
    
    conn.close()
    flash('Rating saved.' if found else "That meal doesn't exist or isn't yours.", 'success' if found else 'error')
    return redirect(request.referrer or url_for('dashboard'))

@app.route('/toggle_eaten/<int:meal_id>', methods=['POST'])
@login_required
def toggle_eaten(meal_id):
    # Toggle eaten status of a meal
    user_id = session['user_id']
    conn = get_db()
    cursor = conn.cursor()
    
    cursor.execute('SELECT is_eaten FROM meals WHERE id = ? AND user_id = ?', (meal_id, user_id))
    meal = cursor.fetchone()
    
    if meal:
        new_status = 0 if meal['is_eaten'] else 1
        cursor.execute('UPDATE meals SET is_eaten = ? WHERE id = ? AND user_id = ?', 
                      (new_status, meal_id, user_id))
        conn.commit()
        
        if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
            conn.close()
            return jsonify({'success': True, 'is_eaten': new_status})
    elif request.headers.get('X-Requested-With') == 'XMLHttpRequest':
        conn.close()
        return jsonify({'success': False, 'error': 'Meal not found'}), 404
    
    conn.close()
    return redirect(request.referrer or url_for('dashboard'))

HISTORY_PAGE_SIZE = 200


@app.route('/history')
@login_required
def history():
    # Every meal, newest day first, 200 to a page (?page=2 for older ones). The template groups them by day.
    user_id = session['user_id']
    conn = get_db()
    total = conn.execute('SELECT COUNT(*) AS count FROM meals WHERE user_id = ?', (user_id,)).fetchone()['count']
    pages = max(1, -(-total // HISTORY_PAGE_SIZE))   # ceiling division
    page = min(max(request.args.get('page', 1, type=int), 1), pages)
    meals = conn.execute('''
        SELECT id, meal_type, meal_name, meal_date, description, is_favorite, is_eaten, rating, feedback
        FROM meals
        WHERE user_id = ?
        ORDER BY meal_date DESC, created_at DESC, id DESC
        LIMIT ? OFFSET ?
    ''', (user_id, HISTORY_PAGE_SIZE, (page - 1) * HISTORY_PAGE_SIZE)).fetchall()
    has_feedback = conn.execute(
        "SELECT 1 FROM meals WHERE user_id = ? AND feedback IS NOT NULL AND feedback != '' LIMIT 1",
        (user_id,)
    ).fetchone() is not None
    conn.close()

    # Group into days here so the template stays simple
    days = []
    for meal in meals:
        if not days or days[-1]['date'] != meal['meal_date']:
            days.append({'date': meal['meal_date'], 'day': parse_meal_date(meal['meal_date']), 'meals': []})
        days[-1]['meals'].append(meal)

    return render_template('history.html', days=days, total=total, page=page, pages=pages, has_feedback=has_feedback)

@app.route('/favorites')
@login_required
def favorites():
    # Favorite meals, one card per name, with how often you've had it
    user_id = session['user_id']
    conn = get_db()
    rows = conn.execute('''
        SELECT id, meal_type, meal_name, meal_date, description, rating, is_eaten
        FROM meals
        WHERE user_id = ? AND is_favorite = 1
        ORDER BY meal_date DESC, id DESC
    ''', (user_id,)).fetchall()
    # Every meal counts toward "Planned N times", hearted or not ("Plan it again" adds an unhearted copy)
    planned = conn.execute('''
        SELECT meal_name, COUNT(*) AS times, MAX(rating) AS best
        FROM meals
        WHERE user_id = ?
        GROUP BY meal_name
    ''', (user_id,)).fetchall()
    conn.close()

    meals, by_name = [], {}
    for row in rows:
        key = row['meal_name'].lower()
        if key not in by_name:
            by_name[key] = {'latest': row, 'times': 0, 'best': 0}
            meals.append(by_name[key])
    # Names are matched without case here, as above ("Pasta bar" and "pasta bar" are one card)
    for row in planned:
        card = by_name.get(row['meal_name'].lower())
        if card:
            card['times'] += row['times']
            card['best'] = max(card['best'], row['best'] or 0)

    return render_template('favorites.html', meals=meals)

# STATISTICS AND ANALYTICS

@app.route('/statistics')
@login_required
def statistics():
    # Display eating habits and statistics (only counts eaten meals)
    user_id = session['user_id']
    conn = get_db()
    cursor = conn.cursor()
    
    # Total meals (only eaten meals count for statistics)
    cursor.execute('SELECT COUNT(*) as count FROM meals WHERE user_id = ? AND is_eaten = 1', (user_id,))
    total_meals = cursor.fetchone()['count']
    
    # Meals by type (only eaten)
    cursor.execute('''
        SELECT meal_type, COUNT(*) as count
        FROM meals
        WHERE user_id = ? AND is_eaten = 1
        GROUP BY meal_type
        ORDER BY count DESC
    ''', (user_id,))
    meals_by_type = cursor.fetchall()
    
    # Top rated meals (only eaten): the average of every rating, not whichever row SQLite picks
    cursor.execute('''
        SELECT meal_name, ROUND(AVG(rating), 1) as avg_rating, COUNT(*) as times_rated
        FROM meals
        WHERE user_id = ? AND is_eaten = 1 AND rating > 0
        GROUP BY meal_name
        ORDER BY avg_rating DESC, times_rated DESC, meal_name
        LIMIT 10
    ''', (user_id,))
    top_rated = cursor.fetchall()

    # Most frequent meals (only eaten). A rating of 0 means "not rated", so NULLIF leaves it out of the average.
    cursor.execute('''
        SELECT meal_name, COUNT(*) as count, AVG(NULLIF(rating, 0)) as avg_rating
        FROM meals
        WHERE user_id = ? AND is_eaten = 1
        GROUP BY meal_name
        ORDER BY count DESC, meal_name
        LIMIT 10
    ''', (user_id,))
    most_frequent = cursor.fetchall()
    
    # Meals per day of week (only eaten), Sunday to Saturday, including days with none
    cursor.execute('''
        SELECT CAST(strftime('%w', meal_date) AS INTEGER) as day_num, COUNT(*) as count
        FROM meals
        WHERE user_id = ? AND is_eaten = 1
        GROUP BY day_num
    ''', (user_id,))
    counts_by_day = {row['day_num']: row['count'] for row in cursor.fetchall()}
    day_names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    meals_by_day = [{'day_name': name, 'short': name[:3], 'count': counts_by_day.get(i, 0)}
                    for i, name in enumerate(day_names)]
    
    # Average rating (only eaten)
    cursor.execute('''
        SELECT AVG(rating) as avg_rating
        FROM meals
        WHERE user_id = ? AND is_eaten = 1 AND rating > 0
    ''', (user_id,))
    avg_rating_row = cursor.fetchone()
    avg_rating = round(avg_rating_row['avg_rating'], 1) if avg_rating_row['avg_rating'] else 0
    
    # Favorite count (only eaten)
    cursor.execute('SELECT COUNT(*) as count FROM meals WHERE user_id = ? AND is_eaten = 1 AND is_favorite = 1', (user_id,))
    favorite_count = cursor.fetchone()['count']
    
    # Recent activity: meals eaten on each of the last 30 days, zeros included
    today = datetime.now().date()
    first_day = today - timedelta(days=29)
    cursor.execute('''
        SELECT meal_date as date, COUNT(*) as count
        FROM meals
        WHERE user_id = ? AND is_eaten = 1 AND meal_date BETWEEN ? AND ?
        GROUP BY meal_date
    ''', (user_id, first_day.isoformat(), today.isoformat()))
    counts_by_date = {row['date']: row['count'] for row in cursor.fetchall()}
    recent_activity = [{'date': first_day + timedelta(days=i),
                        'count': counts_by_date.get((first_day + timedelta(days=i)).isoformat(), 0)}
                       for i in range(30)]

    # Planned meals still waiting to be eaten, for context next to the eaten totals
    cursor.execute('SELECT COUNT(*) as count FROM meals WHERE user_id = ? AND is_eaten = 0', (user_id,))
    planned_only = cursor.fetchone()['count']
    
    conn.close()
    
    return render_template('statistics.html',
                         total_meals=total_meals,
                         meals_by_type=meals_by_type,
                         top_rated=top_rated,
                         most_frequent=most_frequent,
                         meals_by_day=meals_by_day,
                         avg_rating=avg_rating,
                         favorite_count=favorite_count,
                         recent_activity=recent_activity,
                         planned_only=planned_only)

@app.route('/huds_menu')
@login_required
def huds_menu():
    # The saved HUDS menu for one day and one meal, grouped by station
    user_id = session['user_id']
    now = datetime.now()
    day = parse_meal_date(request.args.get('date')) or now.date()
    meal = request.args.get('meal_type', '')
    if meal not in ('breakfast', 'lunch', 'dinner'):
        meal = default_meal_for_hour(now.hour) if day == now.date() else 'lunch'

    conn = get_db()
    locations = [row['location'] for row in conn.execute(
        'SELECT DISTINCT location FROM huds_menu ORDER BY location').fetchall()]
    location = request.args.get('location', '')
    if location not in locations:
        location = locations[0] if locations else ''

    items = conn.execute('''
        SELECT item_name, category
        FROM huds_menu
        WHERE menu_date = ? AND meal_type = ? AND location = ?
        ORDER BY category, item_name
    ''', (day.isoformat(), meal, location)).fetchall()

    # How many items each meal has that day, for the tab labels
    counts = {row['meal_type']: row['count'] for row in conn.execute('''
        SELECT meal_type, COUNT(*) AS count FROM huds_menu
        WHERE menu_date = ? AND location = ? GROUP BY meal_type
    ''', (day.isoformat(), location)).fetchall()}

    saved = conn.execute('SELECT MAX(created_at) AS saved, MIN(menu_date) AS first, MAX(menu_date) AS last '
                         'FROM huds_menu').fetchone()
    favorite_items = {row['item_name'] for row in conn.execute(
        'SELECT item_name FROM favorite_huds_items WHERE user_id = ?', (user_id,)).fetchall()}
    conn.close()

    # Group by station, keeping the page order
    stations = []
    for item in items:
        if not stations or stations[-1]['name'] != item['category']:
            stations.append({'name': item['category'] or 'Entrees', 'items': []})
        stations[-1]['items'].append(item['item_name'])

    saved_at = local_time(saved['saved']) if saved and saved['saved'] else None

    return render_template('huds_menu.html',
                         stations=stations,
                         item_count=len(items),
                         favorite_items=favorite_items,
                         day=day,
                         prev_day=(day - timedelta(days=1)).isoformat(),
                         next_day=(day + timedelta(days=1)).isoformat(),
                         meal=meal,
                         counts=counts,
                         location=location,
                         locations=locations,
                         saved_at=saved_at,
                         saved_range=(parse_meal_date(saved['first']), parse_meal_date(saved['last']))
                                     if saved and saved['first'] else None)


# HUDS MENU SCRAPING

HUDS_BASE_URL = "https://www.foodpro.huds.harvard.edu/foodpro/"

# Dining halls to read. Location 30 is Annenberg, the first-year dining hall.
HUDS_LOCATIONS = [
    {'name': 'Annenberg', 'locationNum': '30'},
]


def fetch_huds_day(http, location_num, menu_date):
    # Download one day's menu page and return its text lines (raises on network errors)
    date_encoded = menu_date.strftime('%m/%d/%Y').replace('/', '%2f')
    url = (f"{HUDS_BASE_URL}shtmenu.aspx?sName=HARVARD+UNIVERSITY+DINING+SERVICES"
           f"&locationNum={location_num}&locationName=Dining+Hall&naFlag=1"
           f"&WeeksMenus=This+Week%27s+Menus&myaction=read&dtdate={date_encoded}")
    response = http.get(url, timeout=(5, 15))
    response.raise_for_status()
    soup = BeautifulSoup(response.text, 'html.parser')
    return soup.get_text('\n', strip=True).split('\n')


@app.route('/scrape_huds', methods=['POST'])
@login_required
def scrape_huds():
    # Fetch the next 7 days of HUDS menus. A failed fetch keeps the menu you already have.
    today = datetime.now().date()
    http = requests.Session()
    # Same browser-like headers the scraper has always sent; FoodPro serves these reliably
    http.headers.update({
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
    })

    fetched = {}          # (location, date) -> list of (meal_type, category, item_name)
    unreachable = False
    failed_days = 0       # days where HUDS answered with an error page (403, 500, ...)
    for day_offset in range(7):
        menu_date = today + timedelta(days=day_offset)
        for loc in HUDS_LOCATIONS:
            try:
                lines = fetch_huds_day(http, loc['locationNum'], menu_date)
            except (requests.ConnectionError, requests.Timeout) as error:
                # The site is down or blocked. Stop instead of waiting on every day.
                app.logger.warning('HUDS menu unreachable (%s, %s): %s', loc['name'], menu_date, error)
                unreachable = True
                break
            except requests.RequestException as error:
                app.logger.warning('HUDS menu fetch failed (%s, %s): %s', loc['name'], menu_date, error)
                failed_days += 1
                continue
            items = parse_menu_lines(lines)
            if items:
                fetched[(loc['name'], menu_date)] = items
        if unreachable:
            break

    added = 0
    if fetched:
        conn = get_db()
        for (location, menu_date), items in fetched.items():
            # Replace only the days we actually got
            conn.execute('DELETE FROM huds_menu WHERE location = ? AND menu_date = ?',
                         (location, menu_date.isoformat()))
            conn.executemany('''
                INSERT INTO huds_menu (location, meal_type, item_name, menu_date, category)
                VALUES (?, ?, ?, ?, ?)
            ''', [(location, meal_type, name, menu_date.isoformat(), category)
                  for meal_type, category, name in items])
            added += len(items)
        # Drop menus more than a week old
        conn.execute('DELETE FROM huds_menu WHERE menu_date < ?', ((today - timedelta(days=7)).isoformat(),))
        conn.commit()
        conn.close()

    if added:
        days = len({menu_date for _loc, menu_date in fetched})
        flash(f'Saved {added} items from HUDS for the next {days} day{"s" if days != 1 else ""}.', 'success')
    elif unreachable:
        flash("Couldn't reach the HUDS menu site. Your saved menu is still here.", 'warning')
    elif failed_days:
        flash("The HUDS menu site sent back an error. Your saved menu is still here.", 'warning')
    else:
        flash("HUDS didn't list any items for this week yet. Your saved menu is still here.", 'warning')

    return redirect(url_for('huds_menu'))

@app.route('/toggle_huds_favorite/<path:item_name>', methods=['POST'])
@login_required
def toggle_huds_favorite(item_name):
    # Toggle a HUDS item as favorite
    user_id = session['user_id']
    conn = get_db()
    cursor = conn.cursor()
    
    # Check if already favorite
    cursor.execute('SELECT id FROM favorite_huds_items WHERE user_id = ? AND item_name = ?', 
                  (user_id, item_name))
    existing = cursor.fetchone()
    
    if existing:
        cursor.execute('DELETE FROM favorite_huds_items WHERE user_id = ? AND item_name = ?', 
                      (user_id, item_name))
        is_favorite = False
    else:
        cursor.execute('INSERT INTO favorite_huds_items (user_id, item_name) VALUES (?, ?)', 
                      (user_id, item_name))
        is_favorite = True
    
    conn.commit()
    
    if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
        conn.close()
        return jsonify({'success': True, 'is_favorite': is_favorite})
    
    conn.close()
    if not is_favorite:
        flash(f'Removed "{item_name}" from your HUDS favorites.', 'info')
    return redirect(request.referrer or url_for('huds_menu'))

@app.route('/notifications')
@login_required
def notifications():
    # View user notifications (marks all as read)
    user_id = session['user_id']
    conn = get_db()
    cursor = conn.cursor()
    
    cursor.execute('''
        SELECT id, message, notification_type, is_read, created_at
        FROM notifications
        WHERE user_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT 50
    ''', (user_id,))

    # created_at is UTC, so each note also gets "when" in local time for the page
    notifications_list = [dict(row, when=local_time(row['created_at'])) for row in cursor.fetchall()]
    
    # Mark all as read
    cursor.execute('UPDATE notifications SET is_read = 1 WHERE user_id = ?', (user_id,))
    conn.commit()
    conn.close()
    
    return render_template('notifications.html', notifications=notifications_list)


# NOTIFICATION SYSTEM

# Check if favorite HUDS items are available today
@app.route('/check_huds_favorites')
@login_required
def check_huds_favorites():

    # One notification per hearted dish per day. favorite_huds_items.notified_on remembers the day,
    # so deleting or clearing notifications doesn't bring them back on the next page load.
    user_id = session['user_id']
    today = datetime.now().date()

    conn = get_db()
    cursor = conn.cursor()

    # Check if user has notifications enabled
    cursor.execute('SELECT notifications_enabled FROM users WHERE id = ?', (user_id,))
    user = cursor.fetchone()

    if not user or not user['notifications_enabled']:
        conn.close()
        return jsonify({'notifications': 0})

    # Hearted dishes on today's menu that haven't had a notification today, in meal order
    cursor.execute('''
        SELECT DISTINCT h.item_name, h.location, h.meal_type
        FROM huds_menu h
        INNER JOIN favorite_huds_items f ON h.item_name = f.item_name
        WHERE f.user_id = ? AND h.menu_date = ? AND (f.notified_on IS NULL OR f.notified_on != ?)
        ORDER BY h.item_name, CASE h.meal_type WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1 ELSE 2 END
    ''', (user_id, today.isoformat(), today.isoformat()))

    # dish -> (dining hall, [meals]), so a dish served at lunch and dinner is one notification
    served = {}
    for row in cursor.fetchall():
        served.setdefault(row['item_name'], (row['location'], []))[1].append(row['meal_type'])

    new_notifications = 0
    for item_name, (location, meals) in served.items():
        # Mark the dish as notified first. If another tab got there first, nothing changes and we skip it.
        cursor.execute('''
            UPDATE favorite_huds_items SET notified_on = ?
            WHERE user_id = ? AND item_name = ? AND (notified_on IS NULL OR notified_on != ?)
        ''', (today.isoformat(), user_id, item_name, today.isoformat()))
        if cursor.rowcount == 0:
            continue
        # Name the day, not "today", since people read notifications later
        meal_list = ', '.join(meals[:-1]) + ' and ' + meals[-1] if len(meals) > 1 else meals[0]
        message = f"{location} is serving {item_name} at {meal_list} on {today.strftime('%A, %B')} {today.day}."
        cursor.execute('''
            INSERT INTO notifications (user_id, message, notification_type)
            VALUES (?, ?, 'huds_favorite')
        ''', (user_id, message))
        new_notifications += 1

    conn.commit()
    conn.close()

    return jsonify({'notifications': new_notifications})

# Settings (enable/disable notifications)
@app.route('/settings', methods=['GET', 'POST'])
@login_required
def settings():
    # User settings page
    user_id = session['user_id']
    conn = get_db()
    cursor = conn.cursor()
    
    if request.method == 'POST':
        notifications_enabled = 1 if request.form.get('notifications_enabled') else 0
        
        cursor.execute('UPDATE users SET notifications_enabled = ? WHERE id = ?', 
                      (notifications_enabled, user_id))
        conn.commit()
        
        if notifications_enabled:
            flash("Saved. You'll get a notification when a favorite HUDS item is on the menu.", 'success')
        else:
            flash('Saved. HUDS notifications are off.', 'success')
    
    cursor.execute('SELECT username, email, notifications_enabled FROM users WHERE id = ?', (user_id,))
    user = cursor.fetchone()
    
    # Get favorite HUDS items
    cursor.execute('SELECT item_name FROM favorite_huds_items WHERE user_id = ? ORDER BY item_name', (user_id,))
    favorite_huds = cursor.fetchall()
    
    conn.close()
    
    return render_template('settings.html', 
                         notifications_enabled=user['notifications_enabled'],
                         username=user['username'],
                         email=user['email'],
                         favorite_huds=favorite_huds)

        
 # Clear Notifications
@app.route('/clear_notifications', methods=['POST'])
@login_required
def clear_notifications():
    # Clear all notifications
    user_id = session['user_id']
    conn = get_db()
    cursor = conn.cursor()
    
    # Get count before deleting for better feedback
    cursor.execute('SELECT COUNT(*) as count FROM notifications WHERE user_id = ?', (user_id,))
    count = cursor.fetchone()['count']
    
    cursor.execute('DELETE FROM notifications WHERE user_id = ?', (user_id,))
    conn.commit()
    conn.close()
    
    if count > 0:
        flash(f'Cleared {count} notification{"s" if count != 1 else ""}.', 'info')
    else:
        flash('No notifications to clear.', 'info')
    return redirect(url_for('notifications'))


# Delete a single notification
@app.route('/delete_notification/<int:notification_id>', methods=['POST'])
@login_required
def delete_notification(notification_id):
    
    user_id = session['user_id']
    conn = get_db()
    cursor = conn.cursor()
    
    # Delete only if the notification belongs to the current user
    cursor.execute('DELETE FROM notifications WHERE id = ? AND user_id = ?', 
                  (notification_id, user_id))
    conn.commit()
    
    success = cursor.rowcount > 0
    conn.close()

    if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
        if not success:
            return jsonify({'success': False, 'error': 'Notification not found'}), 404
        return jsonify({'success': True})
    
    if success:
        flash('Notification deleted.', 'info')
    return redirect(url_for('notifications'))


# Delete multiple notifications at once
@app.route('/delete_multiple_notifications', methods=['POST'])
@login_required
def delete_multiple_notifications():

    user_id = session['user_id']

    # Expect {"notification_ids": [...]} with whole-number ids (the page sends them as strings)
    data = request.get_json(silent=True)
    raw_ids = data.get('notification_ids') if isinstance(data, dict) else None
    if not isinstance(raw_ids, list):
        return jsonify({'success': False, 'error': 'No notifications specified'}), 400

    notification_ids = [int(i) for i in raw_ids
                        if (isinstance(i, int) and not isinstance(i, bool)) or (isinstance(i, str) and i.isdecimal())]

    if not notification_ids:
        return jsonify({'success': False, 'error': 'No notifications selected'}), 400

    conn = get_db()
    cursor = conn.cursor()
    
    # Delete each notification 
    deleted_count = 0
    for notification_id in notification_ids:
        cursor.execute('DELETE FROM notifications WHERE id = ? AND user_id = ?', 
                      (notification_id, user_id))
        deleted_count += cursor.rowcount
    
    conn.commit()
    conn.close()
    
    return jsonify({'success': True, 'deleted_count': deleted_count})


# Export all meal feedback to a text file
@app.route('/export_feedback')
@login_required
def export_feedback():
    
    user_id = session['user_id']
    conn = get_db()
    cursor = conn.cursor()
    
    # Get all meals with feedback
    cursor.execute('''
        SELECT meal_name, meal_date, meal_type, feedback, rating
        FROM meals
        WHERE user_id = ? AND feedback IS NOT NULL AND feedback != ''
        ORDER BY meal_date DESC
    ''', (user_id,))
    meals_with_feedback = cursor.fetchall()
    conn.close()
    
    # Build the text content
    lines = []
    lines.append("=" * 50)
    lines.append("MEAL FEEDBACK EXPORT")
    lines.append(f"Generated: {datetime.now().strftime('%Y-%m-%d %H:%M')}")
    lines.append("=" * 50)
    lines.append("")
    
    if meals_with_feedback:
        for meal in meals_with_feedback:
            lines.append(f"Meal: {meal['meal_name']}")
            lines.append(f"Date: {meal['meal_date']}")
            lines.append(f"Type: {meal['meal_type'].title()}")
            if meal['rating']:
                lines.append(f"Rating: {'★' * meal['rating']}{'☆' * (5 - meal['rating'])}")
            lines.append(f"Feedback: {meal['feedback']}")
            lines.append("-" * 40)
            lines.append("")
    else:
        lines.append("No feedback yet. Add feedback when you edit a meal.")
    
    # Create response with text file
    content = "\n".join(lines)
    response = make_response(content)
    response.headers['Content-Type'] = 'text/plain; charset=utf-8'
    response.headers['Content-Disposition'] = 'attachment; filename=meal_feedback.txt'
    
    return response

# ERRORS

@app.errorhandler(404)
def not_found(_error):
    # A page that helps people back to their week instead of a bare error
    return render_template('404.html'), 404


@app.errorhandler(500)
def server_error(_error):
    # Flask has already logged the error with its traceback. Visitors get a plain page,
    # the page's own scripts get JSON, and neither sees any detail of what broke.
    if wants_json_response(request.headers):
        return jsonify({'success': False, 'error': 'Something went wrong. Try again.'}), 500
    return render_template('500.html'), 500


# APPLICATION ENTRY POINT

# Ensure DB exists when started via gunicorn / production servers
init_db()

if __name__ == '__main__':
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port, debug=os.environ.get("FLASK_DEBUG") == "1")
