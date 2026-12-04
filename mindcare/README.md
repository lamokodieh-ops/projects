# MindCare

A website for a made-up therapy practice: services, answers to common questions and a booking form. Built with React, Vite, React Router and Tailwind CSS.

MindCare, its team, its address and its phone number are all made up. A note at the top of every page says so. The forms send nothing, and after you submit one the page tells you that.

---

## At a glance

| | |
|---|---|
| **Stack** | React 18, Vite, React Router, Tailwind CSS |
| **Pages** | Home, About, FAQ, Contact, Book an appointment |
| **Run** | `npm install && npm run dev`, then open http://localhost:5173 |
| **Live demo** | [Open on GitHub Pages](https://lamokodieh-ops.github.io/projects/mindcare/), nothing to install |
| **Deploy** | Any static host (GitHub Pages, Vercel, Netlify) |

---

## Features

- **Home:** a hero with the booking button, a three-step "How it works" strip, and cards for six services (individual, couples, family, anxiety and stress, trauma-informed, life transitions)
- **Service details:** each card opens a dialog with an overview, focus areas, approach, session length, format and price
- **About:** mission, values, approach and two made-up therapists
- **FAQ:** common questions that open one at a time
- **Contact:** contact details, office hours and a message form
- **Book an appointment:** name, contact details, service, preferred date and time, and notes
- **Navigation:** a services dropdown on desktop and a menu on phones. A link such as `/#services-couples` opens that service.

The forms are demos. To use this for a real practice, connect them to an API, an email service or a form backend first.

---

## Prerequisites

- **Node.js** 18 or newer, which Vite 5 needs
- **npm**, which comes with Node

---

## Installation and setup

### 1. Clone and enter the project

```bash
git clone https://github.com/lamokodieh-ops/projects.git
cd projects/mindcare
```

### 2. Install dependencies

```bash
npm install
```

### 3. Start the development server

```bash
npm run dev
```

Open **http://localhost:5173**

### 4. Production build

```bash
npm run build
npm run preview
```

- `build` outputs static assets to `dist/`
- `preview` serves that build locally for a smoke check

---

## Project structure

```
mindcare/
├── public/                 # Hero and service photos, favicon
├── scripts/
│   └── publish-gallery.mjs # Copies the build into ../docs/mindcare
├── src/
│   ├── components/         # DemoNote, Header, Hero, Services, Footer, ScrollToTop and the rest
│   ├── lib/                # dates.js (with its tests) and usePageTitle.js
│   ├── pages/              # Home, About, FAQ, Contact, BookAppointment
│   ├── App.jsx             # Router and layout
│   ├── main.jsx            # React entry
│   └── index.css           # Tailwind and shared styles
├── index.html
├── package.json
├── vite.config.js
├── tailwind.config.js
└── postcss.config.js
```

### Routes

| Path | Page |
|------|------|
| `/` | Home (hero + services) |
| `/about` | About the practice |
| `/faq` | Frequently asked questions |
| `/contact` | Contact form |
| `/book-appointment` | Appointment request form |

Service deep links use hashes on the home page (e.g. `/#services-individual`).

---

## Customization

| What | Where |
|------|--------|
| Colors | `tailwind.config.js` (`brand` and `sand`) and `src/index.css` |
| Menu and header buttons | `src/components/Header.jsx` |
| Demo note at the top | `src/components/DemoNote.jsx` |
| Hero copy | `src/components/Hero.jsx` |
| Services and prices | `src/components/Services.jsx` |
| Team | `src/components/About.jsx` |
| Appointment fields | `src/pages/BookAppointment.jsx` |
| Images | `public/` (`hero-image.webp` and one `.webp` per service) |
| Page titles | `usePageTitle` in each file in `src/pages/`, and `index.html` for the first load |

---

## Live demo (GitHub Pages)

A no-setup demo is published with the portfolio gallery:

**https://lamokodieh-ops.github.io/projects/mindcare/**

From the [gallery](https://lamokodieh-ops.github.io/projects/), use **Open MindCare**.

### Republish after UI changes

From this folder:

```bash
npm run build:gallery
```

That builds with the `/projects/mindcare/` base path and copies the output into `../docs/mindcare/`. Each page also gets its own folder there (`about/`, `faq/`, `contact/`, `book-appointment/`) with a copy of the app shell, so a refresh or a shared link on any page still loads the app. GitHub Pages only uses the `404.html` at the root of the site, so a fallback page inside `docs/mindcare/` would never run. If you add a route to `src/App.jsx`, add it to the list in `scripts/publish-gallery.mjs` too. Commit and push the `docs/mindcare` update so Pages picks it up.

---

## Deploy elsewhere

This is a **static SPA** after `npm run build`. Any static host works.

> Production `vite build` uses `base: '/projects/mindcare/'` for the gallery. For a root-domain host (Vercel/Netlify at `/`), temporarily set `base: '/'` in `vite.config.js` (or pass `--base /`).

### Vercel

1. Import the `lamokodieh-ops/projects` repo (or a fork).
2. Set **Root Directory** to `mindcare`.
3. Build command: `npm run build` (set `base` to `/` if deploying at domain root)
4. Output directory: `dist`
5. Deploy

### Netlify

- Base directory: `mindcare`
- Build: `npm run build` (with `base: '/'` for root deploy)
- Publish: `dist`
- Add a `_redirects` file in `public/` if needed:

```
/*    /index.html   200
```

---

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Vite dev server with HMR |
| `npm run build` | Production bundle → `dist/` (gallery base path) |
| `npm run preview` | Preview the production build |
| `npm run build:gallery` | Build and copy into `docs/mindcare` for GitHub Pages |
| `npm test` | Unit tests, with Node's built-in test runner (nothing extra to install) |

---

## Technologies

- [React 18](https://react.dev/)
- [Vite](https://vitejs.dev/)
- [React Router](https://reactrouter.com/)
- [Tailwind CSS](https://tailwindcss.com/)
- PostCSS + Autoprefixer

---

## License

Part of the [lamokodieh-ops/projects](https://github.com/lamokodieh-ops/projects) portfolio. Available for portfolio and educational use.
