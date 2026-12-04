# Fortis frontend

React and Vite. The data comes from the Flask API in `../backend`. In development, Vite sends `/api` requests to it on port 5001.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server on port 5173 |
| `npm run build` | Production build in `dist/` |
| `npm test` | Unit tests for number formatting and the demo store, with Node's built-in runner |
| `npm run lint` | oxlint |
| `npm run build:gallery` | Demo build with simulated data in the browser, copied to `docs/fortis` |

The gallery build sets `VITE_DEMO=true` (see `.env.gallery`), so `src/demoStore.js` stands in for the API.
