/* Prism in the frames of a page.
   Prism used to load into every frame of every page — ad frames, video players, chat widgets — about 0.8 MB of memory
   and several milliseconds of script per frame. Now a small probe (frame_probe.js) goes into the frames, and Prism
   itself loads only into a frame that has a form: at once, when one appears later, or when a field there gets focus.
   Run: node test/frames.mjs   (AP_PORT=… picks the port; default 8855) */
import { createRequire } from 'node:module';
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const PORT = Number(process.env.AP_PORT) || 8855;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const ad = n => `<!doctype html><html><body style="margin:0;font:12px sans-serif;background:#f3f3f3"><div id="ad">Ad ${n}</div><a href="#">Learn more</a><script>let k=0;setInterval(()=>{document.getElementById('ad').textContent='Ad ${n} · '+(++k)},300)</script></body></html>`;
const late = '<!doctype html><html><body><p>Loading the application…</p><script>setTimeout(()=>{document.body.insertAdjacentHTML("beforeend",\'<form><label for="fn">First name</label><input id="fn"><label for="em">Email</label><input id="em" type="email"></form>\')},7000)</script></body></html>';
const focusOnly = '<!doctype html><html><body><div id="w"></div><script>const h=document.getElementById("w").attachShadow({mode:"open"});h.innerHTML=\'<label>Notes <span contenteditable="plaintext-only" tabindex="0" id="ce">…</span></label>\'</script></body></html>';
const top = `<!doctype html><html><head><title>Software Engineering Intern - Application - Fabrikam</title></head><body><h1>Software Engineering Intern</h1><h2>Apply for this job</h2>
<p>Fabrikam is hiring a software engineering intern. The application form is embedded below.</p>
${[1, 2, 3, 4].map(n => `<iframe src="/ad${n}.html" width="300" height="120"></iframe>`).join('')}
<iframe id="app" src="/form.html" width="700" height="600"></iframe>
<iframe id="late" src="/late.html" width="400" height="160"></iframe>
<iframe id="shadow" src="/shadow.html" width="400" height="80"></iframe>
</body></html>`;
const server = http.createServer((req, res) => {
  const u = req.url.split('?')[0];
  const send = h => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(h); };
  if (u === '/frames.html') return send(top);
  if (/^\/ad\d\.html$/.test(u)) return send(ad(u.match(/\d/)[0]));
  if (u === '/late.html') return send(late);
  if (u === '/shadow.html') return send(focusOnly);
  const f = path.join(root, 'test', decodeURIComponent(u));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  res.writeHead(200, { 'content-type': 'text/html' }); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(PORT, r));
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'ap-fr-')), { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run'], viewport: { width: 1280, height: 900 } });
let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await new Promise(r => setTimeout(r, 900));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ learned: {}, settings: { ...settings, aiMapping: false, connection: 'claudeai', apiKey: '', mode: 'tech', autoEssays: false } }); });

const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));
// which frames have Prism (seen from Prism's own world, where window.__applyPilot lives)
const loaded = async url => sw.evaluate(async u => {
  const t = (await chrome.tabs.query({})).find(x => (x.url || '').includes(u));
  const rs = await chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, func: () => ({ url: location.pathname, prism: !!window.__applyPilot, probe: !!window.__apProbe }) });
  return rs.map(r => r.result);
}, url);

const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/frames.html`); await pg.bringToFront();
await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).catch(() => {});
await pause(300);
let fr = await loaded('frames.html');
const by = p => fr.filter(x => x.url === p);
check(by('/frames.html')[0] && by('/frames.html')[0].prism, 'the page itself has Prism (the card)', by('/frames.html'));
check([1, 2, 3, 4].every(n => by(`/ad${n}.html`)[0] && !by(`/ad${n}.html`)[0].prism && by(`/ad${n}.html`)[0].probe), 'the four ad frames have only the small probe, not Prism', fr.filter(x => /ad/.test(x.url)));
check(by('/form.html')[0] && by('/form.html')[0].prism, 'the frame with the application form has Prism', by('/form.html'));
check(by('/late.html')[0] && !by('/late.html')[0].prism, 'a frame whose form has not appeared yet does not (yet)', by('/late.html'));
await pg.frames().find(f => /\/late\.html/.test(f.url())).waitForSelector('#fn', { timeout: 15000 }); await pause(1500);
fr = await loaded('frames.html');
check(by('/late.html')[0] && by('/late.html')[0].prism, '…and gets Prism once its form appears', by('/late.html'));
check(by('/shadow.html')[0] && !by('/shadow.html')[0].prism, 'a frame whose only field is inside a web component is not loaded at once', by('/shadow.html'));
await pg.frameLocator('#shadow').locator('#ce').focus().catch(() => {});
await pause(900);
fr = await loaded('frames.html');
check(by('/shadow.html')[0] && by('/shadow.html')[0].prism, '…but is as soon as a field there gets focus', by('/shadow.html'));
check([1, 2, 3, 4].every(n => !by(`/ad${n}.html`)[0].prism), 'the ad frames still have no Prism after several seconds of changing', fr.filter(x => /ad/.test(x.url)));
// the fill reaches the form frames, and nothing is loaded into the ads by it
await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
await pg.waitForFunction(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go.busy, .go[disabled]'), null, { timeout: 5000 }).catch(() => {});
await pg.waitForFunction(() => { const g = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go'); return g && !g.disabled && !g.classList.contains('busy'); }, null, { timeout: 120000 }).catch(() => {});
await pause(800);
const app = pg.frames().find(f => /\/form\.html/.test(f.url())), lt = pg.frames().find(f => /\/late\.html/.test(f.url()));
const v = { first: await app.evaluate(() => (document.getElementById('first_name') || {}).value), lateFirst: await lt.evaluate(() => document.getElementById('fn').value), lateEmail: await lt.evaluate(() => document.getElementById('em').value) };
check(v.first === 'Jordan' && v.lateFirst === 'Jordan' && /@/.test(v.lateEmail), 'Fill reaches the form in both frames', v);
fr = await loaded('frames.html');
check([1, 2, 3, 4].every(n => !by(`/ad${n}.html`)[0].prism), '…and loads nothing into the ad frames', fr.filter(x => /ad/.test(x.url)));
await pg.close();

await ctx.close(); server.close();
console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL FRAME CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
