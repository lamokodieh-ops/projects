/**
 * Copies the Vite production build into docs/quirkly for GitHub Pages.
 * Run via: npm run build:gallery
 */
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const out = join(root, '..', 'docs', 'quirkly')

if (!existsSync(dist)) {
  console.error('No dist/ folder. Run vite build first.')
  process.exit(1)
}

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
cpSync(dist, out, { recursive: true })

// No 404.html here: GitHub Pages only uses the one at the root of docs/. That page sends
// a refresh on /projects/quirkly/insights back to the app, and index.html reopens the page.

console.log(`Published gallery demo → ${out}`)
console.log('Live URL: https://lamokodieh-ops.github.io/projects/quirkly/')
