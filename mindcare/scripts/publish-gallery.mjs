/**
 * Copies the Vite production build into docs/mindcare for GitHub Pages.
 * Run via: npm run build:gallery
 */
import { cpSync, copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const out = join(root, '..', 'docs', 'mindcare')

// Every route in src/App.jsx except the home page. Keep the two in step.
const routes = ['about', 'faq', 'contact', 'book-appointment']

if (!existsSync(dist)) {
  console.error('No dist/ folder. Run vite build first.')
  process.exit(1)
}

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
cpSync(dist, out, { recursive: true })

// GitHub Pages only uses the 404.html at the root of the whole site, so a
// fallback page in this folder never runs and a refresh on /mindcare/about
// would show GitHub's 404. Each route gets its own copy of the app shell
// instead. The shell loads its assets by absolute path, so the copies work
// one folder down.
for (const route of routes) {
  mkdirSync(join(out, route), { recursive: true })
  copyFileSync(join(out, 'index.html'), join(out, route, 'index.html'))
}

console.log(`Published gallery demo → ${out}`)
console.log('Live URL: https://lamokodieh-ops.github.io/projects/mindcare/')
