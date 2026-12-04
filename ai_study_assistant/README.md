# Cortex: AI Study Assistant

Next.js + Flask study tool that generates **explanations**, **quizzes**, and **summaries** from your course materials using **retrieval-augmented generation (RAG)** and **streaming** responses.

Built to mirror a fellowship evaluation lens: grounded generation, inspectable sources, low-latency interaction.

**Live gallery demo (no setup):** https://lamokodieh-ops.github.io/projects/cortex/  
Static Next export with in-browser mock RAG/streaming (no Flask, no API key). Republish with `cd frontend && npm run build:gallery`.

## Stack

- **Frontend:** Next.js (App Router)
- **Backend:** Flask
- **LLM:** OpenAI API (optional) via `backend/llm_client.py`
- **RAG:** chunk → embed → local NumPy/FAISS index → retrieve → prompt
- **DB:** SQLite material + generation history

## Quick start (mock mode, no API key)

### 1. Backend (port 5002)

```bash
cd backend
python -m venv .venv

# Windows
.\.venv\Scripts\Activate.ps1

pip install -r requirements.txt
copy .env.example .env
python app.py
```

### 2. Frontend (port 3002)

```bash
cd frontend
npm install
copy .env.local.example .env.local
npm run dev
```

Open **http://127.0.0.1:3002**

You’ll see a **Mock** badge. Uploads, retrieval, and streamed outputs work without OpenAI.

## Live mode (with OpenAI key)

In `backend/.env`:

```env
OPENAI_API_KEY=sk-...
LLM_MODE=auto
EMBEDDING_PROVIDER=auto
```

Restart Flask. The badge should show **Live**. Readings you added in mock mode are indexed again with the new embedding model the first time you use them.

Optional local embeddings (no OpenAI embeds):

```bash
pip install sentence-transformers
# EMBEDDING_PROVIDER=local
```

Optional FAISS acceleration:

```bash
pip install faiss-cpu
```

(The app falls back to NumPy cosine search if FAISS is unavailable.)

## Features

- Upload a PDF, .txt or .md file (up to 10 MB), or paste notes
- Generate an explanation or a summary, or take a short-answer quiz that grades each answer
- Streamed tokens (SSE)
- Retrieved source chunks shown beside the answer
- Material + generation history (SQLite)

## API

| Method | Path | Notes |
|--------|------|--------|
| GET | `/api/health` | `{ mode, embedding_provider }` |
| GET/POST | `/api/materials` | list / ingest |
| GET | `/api/materials/:id` | material + history |
| GET | `/api/materials/:id/generations` | history only |
| POST | `/api/generate` | SSE: `meta`, `sources`, `token`, then `done` or `error` |
| POST | `/api/quiz/start` | short-answer questions and their sources |
| POST | `/api/quiz/grade` | grade one answer |

Every route except `/api/health` needs the `X-API-Key` header. Errors come back as JSON, `{ "error": "..." }`, with a matching status code.

## Tests

```bash
cd backend
python -m unittest discover -s . -p "test_*.py" -v
```

The config, database, chunking and prompt tests need only Python. The API and model tests need the packages in `requirements.txt` and are skipped without them. They run the real app against a temporary folder with the mock models, so they never touch `backend/data` or call OpenAI.

## Project layout

```
ai_study_assistant/
  backend/
    llm_client.py      # OpenAI + mock abstraction
    rag/               # ingest, store, retrieve, prompts
    routes/            # materials + generate
    app.py
  frontend/            # Next.js UI
  README.md
```

## Stretch (not in v1)

- Quiz difficulty levels
- Spaced-repetition review
- Multi-document retrieval
- Confidence indicator from retrieval scores

## Deploy / host

### Gallery (GitHub Pages)

Listed on the monorepo gallery after push: `docs/index.html` →  
https://lamokodieh-ops.github.io/projects/

### Backend (Render)

1. Create a **Web Service** from `lamokodieh-ops/projects`
2. Root directory: `ai_study_assistant/backend`
3. Build: `pip install -r requirements.txt`
4. Start: `gunicorn app:app --bind 0.0.0.0:$PORT --timeout 120`
5. Env: `FLASK_SECRET_KEY` and `CORTEX_API_KEY` (two long random strings), `CORS_ORIGINS` (your Vercel address, such as `https://cortex.vercel.app`), optional `OPENAI_API_KEY`, `LLM_MODE=auto`

The server will not start on Render without its own `FLASK_SECRET_KEY` and `CORTEX_API_KEY`. The included [`backend/render.yaml`](./backend/render.yaml) Blueprint generates both and asks for `CORS_ORIGINS`.

### Frontend (Vercel)

1. Import the same repo on [Vercel](https://vercel.com)
2. Root directory: `ai_study_assistant/frontend`
3. Env: `NEXT_PUBLIC_API_BASE=https://<your-render-service>.onrender.com` and `NEXT_PUBLIC_API_KEY` set to the `CORTEX_API_KEY` value from Render
4. Deploy

The browser sends `NEXT_PUBLIC_API_KEY` with every request, so anyone can read it in the page. It keeps stray scripts off the API, but it is not a password. `CORS_ORIGINS` decides which sites may call the API from a browser.

Without `OPENAI_API_KEY`, production still runs in **mock mode** (fully demoable).

## Notes

- Mock embeddings are deterministic hash vectors (good for demos, not semantic quality).
- Live quality depends on chunking and on your materials. Always check the **margin notes** next to an answer.
- Do not commit `.env` or `backend/data/`.