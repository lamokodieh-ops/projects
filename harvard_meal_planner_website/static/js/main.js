/**
 * FeedMe front-end behaviour
 *
 * Plain JavaScript with event delegation. Every action also works as a normal
 * link or form where it can; this file makes the common ones instant.
 *
 * 1. Requests and the toast
 * 2. Theme
 * 3. Flash messages and confirmations
 * 4. Meal actions (eaten, favorite, rating)
 * 5. Add-meal picks
 * 6. HUDS menu selection
 * 7. Notifications
 */

// =============================================================================
// 1. REQUESTS AND THE TOAST
// =============================================================================

const MealPlanner = {
    csrfToken() {
        const meta = document.querySelector('meta[name="csrf-token"]');
        return meta ? meta.getAttribute('content') || '' : '';
    },

    // POST and return JSON. Throws when the server says no, so callers can recover.
    async post(url, data = null) {
        const options = {
            method: 'POST',
            headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-CSRF-Token': this.csrfToken() }
        };
        if (data instanceof FormData) {
            options.body = data;
        } else if (data) {
            options.headers['Content-Type'] = 'application/json';
            options.body = JSON.stringify(data);
        }
        const response = await fetch(url, options);
        let body = {};
        try { body = await response.json(); } catch (e) { body = {}; }
        if (!response.ok || body.success === false) {
            throw new Error(body.error || 'Something went wrong. Try again.');
        }
        return body;
    },

    // One toast for the whole app. Text goes in with textContent; an optional link follows.
    toast(message, link) {
        const el = document.getElementById('toast');
        if (!el) return;
        el.replaceChildren();
        const text = document.createElement('span');
        text.textContent = message;
        el.appendChild(text);
        if (link) {
            const a = document.createElement('a');
            a.href = link.href;
            a.textContent = link.label;
            el.appendChild(a);
        }
        el.classList.remove('is-hidden');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => el.classList.add('is-hidden'), link ? 7000 : 4000);
    },

    // Raise the notification badge when favorite HUDS dishes are on today's menu
    checkHudsFavorites() {
        fetch('/check_huds_favorites', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
            .then(r => r.json())
            .then(data => {
                if (!data.notifications) return;
                const bell = document.querySelector('.shell-actions a[href$="/notifications"]');
                if (!bell) return;
                let badge = bell.querySelector('.badge');
                if (!badge) {
                    badge = document.createElement('span');
                    badge.className = 'badge';
                    badge.setAttribute('aria-hidden', 'true');
                    badge.textContent = '0';
                    bell.appendChild(badge);
                }
                const total = (parseInt(badge.textContent, 10) || 0) + data.notifications;
                badge.textContent = total > 99 ? '99+' : total;
                bell.setAttribute('aria-label', `Notifications, ${total} unread`);
            })
            .catch(() => {});
    }
};

// =============================================================================
// 2. THEME
// =============================================================================

const ThemeManager = {
    key: 'feedme-theme',

    saved() {
        try { return localStorage.getItem(this.key) || 'system'; } catch (e) { return 'system'; }
    },

    effective() {
        const attr = document.documentElement.getAttribute('data-theme');
        if (attr) return attr;
        return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    },

    apply(choice) {
        if (choice === 'light' || choice === 'dark') {
            document.documentElement.setAttribute('data-theme', choice);
        } else {
            document.documentElement.removeAttribute('data-theme');
        }
        try {
            if (choice === 'system') localStorage.removeItem(this.key);
            else localStorage.setItem(this.key, choice);
        } catch (e) {}
        this.label();
    },

    label() {
        const next = this.effective() === 'dark' ? 'light' : 'dark';
        document.querySelectorAll('.theme-toggle').forEach(btn => btn.setAttribute('aria-label', `Switch to ${next} theme`));
        const radio = document.querySelector(`#themeChoice input[value="${this.saved()}"]`);
        if (radio) radio.checked = true;
    },

    init() {
        this.label();
        document.querySelectorAll('.theme-toggle').forEach(btn => {
            btn.addEventListener('click', () => this.apply(this.effective() === 'dark' ? 'light' : 'dark'));
        });
        document.querySelectorAll('#themeChoice input').forEach(radio => {
            radio.addEventListener('change', () => this.apply(radio.value));
        });
    }
};

// =============================================================================
// 3. FLASH MESSAGES AND CONFIRMATIONS
// =============================================================================

const FlashMessages = {
    init() {
        // Success and info notes step aside after a while. Errors and warnings stay until you leave.
        document.querySelectorAll('.flash[data-category="success"], .flash[data-category="info"]').forEach(flash => {
            setTimeout(() => {
                flash.classList.add('is-leaving');
                setTimeout(() => flash.remove(), 220);
            }, 6000);
        });

        // Forms that destroy something ask first
        document.addEventListener('submit', (e) => {
            const form = e.target.closest('form[data-confirm]');
            if (form && !window.confirm(form.dataset.confirm)) e.preventDefault();
        });

        // Slow forms (fetching the HUDS menu) show that they're working
        document.addEventListener('submit', (e) => {
            const form = e.target.closest('form[data-busy-label]');
            if (!form || e.defaultPrevented) return;
            const button = form.querySelector('button[type="submit"]');
            const label = button && button.querySelector('.btn-label');
            if (button) button.setAttribute('aria-disabled', 'true');
            if (label) label.textContent = `${form.dataset.busyLabel}…`;
        });
    }
};

// =============================================================================
// 4. MEAL ACTIONS (week plan, history)
// =============================================================================

const MealActions = {
    init() {
        document.addEventListener('click', (e) => {
            const fav = e.target.closest('.favorite-btn');
            if (fav && fav.dataset.mealId) return this.toggle(fav, `/toggle_favorite/${fav.dataset.mealId}`, 'is_favorite');

            const eaten = e.target.closest('.eaten-btn');
            if (eaten && eaten.dataset.mealId) return this.toggle(eaten, `/toggle_eaten/${eaten.dataset.mealId}`, 'is_eaten');

            const star = e.target.closest('.star-btn');
            if (star && star.dataset.mealId) return this.rate(star);
        });
    },

    // Flip the button right away, then confirm with the server or flip back
    async toggle(button, url, field) {
        if (button.classList.contains('is-busy')) return;
        const was = button.classList.contains('active');
        this.setPressed(button, !was);
        button.classList.add('is-busy');
        try {
            const data = await MealPlanner.post(url);
            this.setPressed(button, Boolean(data[field]));
        } catch (err) {
            this.setPressed(button, was);
            MealPlanner.toast("Couldn't save that change. Check your connection and try again.");
        } finally {
            button.classList.remove('is-busy');
            this.refreshSummary();
        }
    },

    setPressed(button, on) {
        button.classList.toggle('active', on);
        button.setAttribute('aria-pressed', String(on));
        const meal = button.closest('.meal');
        if (meal && button.classList.contains('eaten-btn')) meal.classList.toggle('eaten', on);
    },

    async rate(star) {
        const group = star.closest('.rate');
        const current = group.querySelectorAll('.star-btn.filled').length;
        let rating = parseInt(star.dataset.rating, 10);
        if (rating === current) rating = 0;          // tapping the current rating clears it
        const meal = star.closest('.meal');
        const paint = (n) => {
            group.querySelectorAll('.star-btn').forEach((s, i) => {
                s.classList.toggle('filled', i < n);
                s.setAttribute('aria-pressed', String(i + 1 === n));
            });
            if (meal) meal.classList.toggle('rated', n > 0);
        };
        paint(rating);
        const form = new FormData();
        form.append('rating', rating);
        try {
            const data = await MealPlanner.post(`/rate_meal/${star.dataset.mealId}`, form);
            paint(data.rating);
        } catch (err) {
            paint(current);
            MealPlanner.toast("Couldn't save the rating. Try again.");
        }
    },

    // Keep "6 eaten" and the progress bar in step with the plan
    refreshSummary() {
        const summary = document.getElementById('weekSummary');
        if (!summary) return;
        const meals = document.querySelectorAll('.week .meal').length;
        const eaten = document.querySelectorAll('.week .meal.eaten').length;
        const favorites = document.querySelectorAll('.week .favorite-btn.active').length;
        const set = (name, value) => { const el = summary.querySelector(`[data-count="${name}"]`); if (el) el.textContent = value; };
        set('eaten', eaten);
        set('favorites', favorites);
        const noun = summary.querySelector('[data-noun="favorites"]');
        if (noun) noun.textContent = favorites === 1 ? 'favorite' : 'favorites';
        const bar = summary.querySelector('.progress span');
        if (bar && meals) bar.style.width = `${(100 * eaten / meals).toFixed(1)}%`;
    }
};

// =============================================================================
// 5. ADD-MEAL PICKS
// =============================================================================

const Picks = {
    init() {
        document.addEventListener('click', (e) => {
            const pick = e.target.closest('[data-pick-name]');
            if (!pick) return;
            const name = document.getElementById('meal_name');
            if (name) name.value = pick.dataset.pickName;
            const type = document.getElementById(`type-${pick.dataset.pickType}`);
            if (type) type.checked = true;
            if (name) name.focus();
        });
    }
};

// =============================================================================
// 6. HUDS MENU SELECTION
// =============================================================================

const HudsMenu = {
    selected: new Set(),

    init() {
        this.root = document.getElementById('menuStations');
        this.bar = document.getElementById('selectionBar');

        document.addEventListener('click', (e) => {
            const fav = e.target.closest('.favorite-huds-btn');
            if (fav) this.toggleFavorite(fav);
        });
        if (!this.root || !this.bar) return;

        this.root.addEventListener('change', (e) => {
            if (e.target.classList.contains('meal-checkbox')) this.select(e.target, e.target.checked);
            this.render();
        });
        this.root.addEventListener('click', (e) => {
            const all = e.target.closest('.select-all-btn');
            if (!all) return;
            const boxes = [...all.closest('.station').querySelectorAll('.meal-checkbox')];
            const turnOn = !boxes.every(b => b.checked);
            boxes.forEach(b => { b.checked = turnOn; this.select(b, turnOn); });
            this.render();
        });
        document.getElementById('clearSelection').addEventListener('click', () => this.clear(true));
        document.getElementById('addSelected').addEventListener('click', () => this.addSelected());
    },

    select(box, on) {
        const name = box.dataset.itemName;
        if (on) this.selected.add(name); else this.selected.delete(name);
        box.closest('.menu-item').classList.toggle('selected', on);
    },

    render() {
        document.getElementById('selectionCount').textContent = this.selected.size;
        this.bar.hidden = this.selected.size === 0;
        this.root.querySelectorAll('.station').forEach(station => {
            const boxes = [...station.querySelectorAll('.meal-checkbox')];
            const btn = station.querySelector('.select-all-btn');
            if (!btn) return;
            // The spoken name has to change with the visible one
            const label = boxes.length && boxes.every(b => b.checked) ? 'Clear all' : 'Select all';
            btn.textContent = label;
            btn.setAttribute('aria-label', `${label} in ${btn.dataset.station}`);
        });
    },

    // refocus: the bar and the button that had focus are about to hide, so put keyboard
    // focus back on the first dish that was picked instead of losing it
    clear(refocus = false) {
        const first = this.root.querySelector('.meal-checkbox:checked');
        this.root.querySelectorAll('.meal-checkbox:checked').forEach(b => { b.checked = false; this.select(b, false); });
        this.render();
        if (refocus && first) first.focus();
    },

    async addSelected() {
        if (!this.selected.size || this.busy) return;
        const button = document.getElementById('addSelected');
        // aria-disabled rather than disabled, so the button keeps keyboard focus while it works
        this.busy = true;
        button.setAttribute('aria-disabled', 'true');
        const mealType = this.root.dataset.mealType;
        try {
            const data = await MealPlanner.post('/add_multiple_meals', {
                items: [...this.selected],
                meal_type: mealType,
                meal_date: this.root.dataset.mealDate
            });
            const count = data.count;
            MealPlanner.toast(`Added ${count} dish${count === 1 ? '' : 'es'} to ${this.root.dataset.dayLabel}'s ${mealType}.`,
                { href: data.week_url, label: 'See your week' });
            this.clear(true);
        } catch (err) {
            MealPlanner.toast(err.message);
        } finally {
            this.busy = false;
            button.removeAttribute('aria-disabled');
        }
    },

    async toggleFavorite(button) {
        const name = button.dataset.itemName;
        const was = button.classList.contains('active');
        button.classList.toggle('active', !was);
        button.setAttribute('aria-pressed', String(!was));
        try {
            const data = await MealPlanner.post(`/toggle_huds_favorite/${encodeURIComponent(name)}`);
            button.classList.toggle('active', data.is_favorite);
            button.setAttribute('aria-pressed', String(Boolean(data.is_favorite)));
            if (data.is_favorite) MealPlanner.toast(`You'll get a notification when ${name} is served.`);
        } catch (err) {
            button.classList.toggle('active', was);
            button.setAttribute('aria-pressed', String(was));
            MealPlanner.toast("Couldn't save that. Try again.");
        }
    }
};

// =============================================================================
// 7. NOTIFICATIONS
// =============================================================================

const Notifications = {
    selected: new Set(),

    init() {
        this.list = document.getElementById('notesList');
        if (!this.list) return;
        this.deleteBtn = document.getElementById('deleteSelectedNotes');
        this.list.addEventListener('change', (e) => {
            const box = e.target.closest('.notification-select-checkbox');
            if (!box) return;
            this.mark(box, box.checked);
            this.render();
        });
        this.list.addEventListener('click', (e) => {
            const del = e.target.closest('.notification-delete-btn');
            if (del) this.remove([del.dataset.notificationId]);
        });
        document.getElementById('selectAllNotes').addEventListener('click', () => {
            const boxes = [...this.list.querySelectorAll('.notification-select-checkbox')];
            const turnOn = !boxes.every(b => b.checked);
            boxes.forEach(b => { b.checked = turnOn; this.mark(b, turnOn); });
            this.render();
        });
        this.deleteBtn.addEventListener('click', () => this.remove([...this.selected]));
    },

    mark(box, on) {
        const id = box.dataset.notificationId;
        if (on) this.selected.add(id); else this.selected.delete(id);
        box.closest('.note').classList.toggle('selected', on);
    },

    render() {
        const n = this.selected.size;
        this.deleteBtn.disabled = n === 0;
        document.getElementById('notificationSelectionCount').textContent = n ? ` (${n})` : '';
        const boxes = [...this.list.querySelectorAll('.notification-select-checkbox')];
        document.getElementById('selectAllText').textContent = boxes.length && boxes.every(b => b.checked) ? 'Clear selection' : 'Select all';
    },

    async remove(ids) {
        if (!ids.length) return;
        try {
            if (ids.length === 1) await MealPlanner.post(`/delete_notification/${ids[0]}`);
            else await MealPlanner.post('/delete_multiple_notifications', { notification_ids: ids });
        } catch (err) {
            MealPlanner.toast("Couldn't delete that. Try again.");
            return;
        }
        const focusTarget = this.focusAfterRemoving(ids.map(String));
        ids.forEach(id => {
            this.selected.delete(id);
            const item = this.list.querySelector(`.note[data-notification-id="${CSS.escape(String(id))}"]`);
            if (item) { item.classList.add('is-leaving'); setTimeout(() => item.remove(), 200); }
        });
        setTimeout(() => {
            this.render();
            if (!this.list.querySelector('.note')) {
                this.list.remove();
                document.getElementById('notificationSelectionBar').remove();
                const empty = document.getElementById('notesEmpty');
                empty.hidden = false;
                if (focusTarget) empty.querySelector('a').focus();
            } else if (focusTarget) {
                focusTarget.focus();
            }
        }, 220);
        MealPlanner.toast(ids.length === 1 ? 'Notification deleted.' : `Deleted ${ids.length} notifications.`);
    },

    // The control that had focus is being deleted. Pick where focus goes next: the neighbouring
    // notification's delete button for one, Select all for several. Null when focus was elsewhere.
    focusAfterRemoving(ids) {
        const active = document.activeElement;
        const bar = document.getElementById('notificationSelectionBar');
        if (!active || !(this.list.contains(active) || (bar && bar.contains(active)))) return null;
        if (ids.length > 1) return document.getElementById('selectAllNotes');
        const notes = [...this.list.querySelectorAll('.note')];
        const index = notes.findIndex(n => n.dataset.notificationId === ids[0]);
        const neighbour = notes[index + 1] || notes[index - 1];
        return neighbour ? neighbour.querySelector('.notification-delete-btn') : document.getElementById('selectAllNotes');
    }
};

// =============================================================================
// START
// =============================================================================

document.addEventListener('DOMContentLoaded', () => {
    ThemeManager.init();
    FlashMessages.init();
    MealActions.init();
    Picks.init();
    HudsMenu.init();
    Notifications.init();
    if (document.body.hasAttribute('data-signed-in')) MealPlanner.checkHudsFavorites();
});
