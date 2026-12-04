# Fortis: Personal Wealth Management Platform

Full-stack personal finance app for tracking investments and transactions, with real-time trend visualization.

**Stack:** React (Vite) · Flask · SQL (SQLite / SQLAlchemy) · Recharts  
**Design:** UI system inspired by Figma wireframes (overview, holdings, cash flow)

**Live gallery demo (no setup):** https://lamokodieh-ops.github.io/projects/fortis/  
Browser mock of the UI. Sign in with any email and password, or `demo@fortis.app` / `Demo123!`. Republish with `cd frontend && npm run build:gallery`.

## Features

- Auth (register / login) with JWT
- Investment portfolio with cost basis and unrealized P/L
- Income & expense transactions
- Dashboard charts: net-worth trend, allocation, spending by category
- **Live mark-to-market** every 3 seconds (Yahoo last price, with Polygon.io as a backup). One request at a time, paused in hidden tabs, and a Pause button to stop it
- Indexed SQL queries on `user_id` / `recorded_at` for fast dashboard loads

## Quick start

### 1. Backend (port 5001)

```bash
cd backend
python -m venv .venv

# Windows
.\.venv\Scripts\Activate.ps1

# macOS / Linux
# source .venv/bin/activate

pip install -r requirements.txt
copy .env.example .env   # Windows
# cp .env.example .env   # macOS / Linux
# Optional: set POLYGON_API_KEY in .env for a backup price source
python app.py
```

### Stock quotes

Set in `backend/.env` (never commit this file):

```env
POLYGON_API_KEY=your-polygon-key-here
POLYGON_QUOTE_TTL=120
EQUITY_QUOTE_TTL=8
```

Lookup order: **cache** → live market last price → [Polygon](https://polygon.io) previous bar → stale cache.  
Quotes update while markets are open. After hours you see the last price, which stays flat until the next session.

### 2. Frontend (port 5173)

```bash
cd frontend
npm install
npm run dev
```

Open **http://127.0.0.1:5173**

### Demo account

| Email | Password |
|-------|----------|
| `demo@fortis.app` | `Demo123!` |

Or register a new account (starts with $10,000 cash).

### Windows one-click

Double-click `run.bat` from this folder (starts API + Vite).

## Tests

```bash
cd backend
python -m unittest discover -s . -p "test_*.py"

cd frontend
npm test        # format and demo store tests, Node's built-in runner
npm run lint
```

## Project layout

```
wealth_platform/
  backend/          Flask API + SQLAlchemy models
  frontend/         React SPA
  README.md
  run.bat
```

## API (selected)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/auth/login` | Sign in |
| GET | `/api/dashboard` | Summary, holdings, recent tx |
| GET | `/api/trends` | Net-worth series + allocation |
| POST | `/api/prices/refresh` | Live tick: refresh holdings from Yahoo, Polygon or the cache |
| GET/POST | `/api/investments` | List / buy |
| GET/POST | `/api/transactions` | List / add |

## Deploy notes

- Frontend: Vercel / Netlify (`frontend` as root, build `npm run build`)
- Backend: Render / Railway (`backend` as root, `gunicorn app:app`)
- The frontend calls `/api` on its own address. Add a rewrite (Vercel or Netlify) that sends `/api/*` to the Flask host
- For production, switch `DATABASE_URL` to PostgreSQL
- Set `SECRET_KEY` and `JWT_SECRET_KEY` to long random values. In production the app refuses to start with the defaults or the samples from `.env.example`
- Sign-in allows 5 failed tries per email in 15 minutes. The count lives in memory, one per gunicorn worker. With more than one worker, move it to a shared store such as Redis

## Resume alignment

Built as a personal wealth management platform: React interfaces, Flask + SQL services, investment/transaction tracking, and real-time trend charts. Designed for portfolio presentation (Figma → Cursor workflow).