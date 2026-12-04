/* Renders icons/logo.svg to the PNG sizes Chrome needs (and a 512 preview). Run: node tools/render_icons.mjs */
import { createRequire } from 'node:module';
const { chromium } = await import('../test/pw.mjs');
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(new URL('..', import.meta.url).pathname);
const svg = fs.readFileSync(path.join(root, 'icons', 'logo.svg'), 'utf8');
const browser = await chromium.launch();
for (const size of [16, 32, 48, 128, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  const src = svg.replace(/width="128" height="128"/, `width="${size}" height="${size}"`).replace(size < 48 ? /<g id="trail">[\s\S]*?<\/g>/ : /$^/, '');
  await page.setContent(`<html><body style="margin:0;background:transparent">${src}</body></html>`);
  await page.screenshot({ path: path.join(root, 'icons', size === 512 ? 'preview512.png' : `icon${size}.png`), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
}
await browser.close();
console.log('icons rendered');
