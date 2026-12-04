/* Visual check: screenshots of the popup, settings and dashboard in light and dark mode → test/out/ui-*.png
   Run: node tools/shots.mjs */
import { createRequire } from 'node:module';
const { chromium } = await import('../test/pw.mjs');
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root = path.resolve(new URL('..', import.meta.url).pathname);
const out = path.join(root, 'test', 'out'); fs.mkdirSync(out, { recursive: true });
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-shots-'));
const ctx = await chromium.launchPersistentContext(userData, { headless: true, channel: 'chromium', args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`, '--no-first-run'], viewport: { width: 1280, height: 860 } });
let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const extId = new URL(sw.url()).host;
await new Promise(r => setTimeout(r, 1500));
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
// seed some data so the pages have content
const sp = await ctx.newPage(); await sp.goto(`chrome-extension://${extId}/options/options.html`); await new Promise(r => setTimeout(r, 500));
await sp.evaluate(() => new Promise(res => {
  const now = Date.now(), d = n => now - n * 864e5;
  const tracker = [
    { id: 't1', company: 'HP IQ', title: 'Software Engineering Intern, AML Platform (Summer 2027)', url: 'https://job-boards.greenhouse.io/hpiq/jobs/6114781004', urls: [], nurl: '', key: 'hpiq|x', status: 'Applied', mode: 'tech', score: 31, notes: '', source: 'auto', savedAt: d(1), appliedAt: d(1), updatedAt: d(1), history: [{ status: 'Applied', at: d(1) }] },
    { id: 't2', company: 'MongoDB', title: 'Software Engineering Intern (AMER)', url: 'https://www.mongodb.com/careers/jobs/1', urls: [], nurl: '', key: 'mongodb|x', status: 'Applied', mode: 'tech', score: 58, notes: 'Austin or SF', source: 'auto', savedAt: d(3), appliedAt: d(3), updatedAt: d(3), history: [{ status: 'Applied', at: d(3) }] },
    { id: 't3', company: 'Insight Partners', title: 'Inclusion by Insight Summit', url: 'https://jobs.ashbyhq.com/insight/1', urls: [], nurl: '', key: 'insight|x', status: 'Interviewing', mode: 'finance', score: 44, notes: 'Recruiter: Dana', source: 'saved', savedAt: d(9), appliedAt: d(8), updatedAt: d(2), history: [{ status: 'Saved', at: d(9) }, { status: 'Applied', at: d(8) }, { status: 'Interviewing', at: d(2) }] },
    { id: 't4', company: 'Visa', title: 'Software Engineer Intern — Sophomore', url: 'https://visa.wd1.myworkdayjobs.com/1', urls: [], nurl: '', key: 'visa|x', status: 'Online assessment', mode: 'tech', score: 72, notes: '', source: 'auto', savedAt: d(12), appliedAt: d(12), updatedAt: d(5), history: [{ status: 'Applied', at: d(12) }] },
    { id: 't5', company: 'Jane Street', title: 'Quantitative Trading Intern', url: 'https://www.janestreet.com/join-jane-street/1', urls: [], nurl: '', key: 'janestreet|x', status: 'Saved', mode: 'finance', score: 66, notes: '', source: 'jobs', savedAt: d(0), appliedAt: null, updatedAt: d(0), history: [{ status: 'Saved', at: d(0) }] },
    { id: 't6', company: 'Cloudflare', title: 'Software Engineer Intern', url: 'https://boards.greenhouse.io/cloudflare/1', urls: [], nurl: '', key: 'cloudflare|x', status: 'Rejected', mode: 'tech', score: 51, notes: '', source: 'auto', savedAt: d(20), appliedAt: d(20), updatedAt: d(14), history: [{ status: 'Applied', at: d(20) }, { status: 'Rejected', at: d(14) }] }
  ];
  const brain = { version: 1, stats: { reused: 3, generated: 4, captured: 2 }, companies: { hpiq: { name: 'HP IQ', roles: ['Software Engineering Intern, AML Platform (Summer 2027)', 'Software Engineering Intern, Connectivity (Summer 2027)'], facts: [], about: 'HP IQ is HP’s new AI innovation lab. Combining startup agility with HP’s global scale, we’re building intelligent technologies that redefine how the world works, creates, and collaborates.', urls: ['job-boards.greenhouse.io'], first: d(2), last: d(1), applied: 2 } },
    items: [
      { id: 'b1', type: 'essay', company: 'HP IQ', ck: 'hpiq', title: 'Software Engineering Intern, AML Platform (Summer 2027)', rk: 'software engineering aml platform', url: '', question: 'What are you most excited to work on in your next internship?', qk: 'excit work', text: 'I’m most excited to work on the infrastructure that makes AI models useful in real products: serving, evaluation, and the pipelines around them. I built Cortex, a RAG study assistant with a chunk, embed, FAISS retrieval and prompt pipeline, SSE token streaming, and a deterministic mock mode so the whole system can be demoed end to end without an API key.', h: 'a', mode: 'tech', source: 'you', model: '', ts: d(1), uses: 2, lastUsed: d(0), block: false, edited: true },
      { id: 'b2', type: 'essay', company: 'HP IQ', ck: 'hpiq', title: 'Software Engineering Intern, AML Platform (Summer 2027)', rk: 'software engineering aml platform', url: '', question: 'Why HP IQ?', qk: 'xcompanyx', text: 'HP IQ is building AI that runs on devices people use every day, and that is the kind of applied AI work I want to do. My experience so far sits where software engineering meets AI: backend APIs in C# and ASP.NET Core at TechHive, a full-stack RAG application with Flask and Next.js, and evaluating AI tools with faculty at Harvard’s Bok Center.', h: 'b', mode: 'tech', source: 'ai', model: 'claude-opus-5-5', ts: d(1), uses: 1, lastUsed: d(0), block: false },
      { id: 'b3', type: 'cover', company: 'MongoDB', ck: 'mongodb', title: 'Software Engineering Intern (AMER)', rk: 'software engineering amer', url: '', question: '', qk: '', text: 'Jordan Ellis-Marlowe\n617-555-0142 | jellismarlowe@harvard.example.edu | Cambridge, MA\n\nOctober 27, 2026\n\nSoftware Engineering Intern (AMER), Summer 2027\n\nDear MongoDB Hiring Team,\n\nMongoDB is the database behind the apps I use every day, and I build the kind of full-stack software that depends on it…', h: 'c', mode: 'tech', source: 'ai', model: 'claude-opus-5-5', ts: d(3), uses: 0, lastUsed: 0, block: false }
    ] };
  chrome.storage.local.get('settings', s => chrome.storage.local.set({ tracker, brain, settings: { ...(s.settings || {}), connection: 'local' } }, () => res()));
}));
const shots = [
  ['popup', `chrome-extension://${extId}/popup/popup.html`, { width: 400, height: 600 }],
  ['settings', `chrome-extension://${extId}/options/options.html#claude`, { width: 1280, height: 860 }],
  ['settings-profile', `chrome-extension://${extId}/options/options.html#profile`, { width: 1280, height: 860 }],
  ['dashboard', `chrome-extension://${extId}/tracker/tracker.html#applications`, { width: 1280, height: 860 }],
  ['memory', `chrome-extension://${extId}/tracker/tracker.html#brain`, { width: 1280, height: 860 }],
  ['jobs', `chrome-extension://${extId}/tracker/tracker.html#jobs`, { width: 1280, height: 860 }],
  ...(process.env.ALL_SHOTS ? [
    ['settings-resumes', `chrome-extension://${extId}/options/options.html#resumes`, { width: 1280, height: 860 }],
    ['settings-samples', `chrome-extension://${extId}/options/options.html#samples`, { width: 1280, height: 860 }],
    ['settings-standard', `chrome-extension://${extId}/options/options.html#standard`, { width: 1280, height: 860 }],
    ['settings-autopilot', `chrome-extension://${extId}/options/options.html#autopilot`, { width: 1280, height: 860 }],
    ['settings-learned', `chrome-extension://${extId}/options/options.html#learned`, { width: 1280, height: 860 }],
    ['settings-data', `chrome-extension://${extId}/options/options.html#data`, { width: 1280, height: 860 }],
    ['docs', `chrome-extension://${extId}/tracker/tracker.html#resumes`, { width: 1280, height: 860 }],
    ['alerts', `chrome-extension://${extId}/tracker/tracker.html#alerts`, { width: 1280, height: 860 }],
    ['ai', `chrome-extension://${extId}/tracker/tracker.html#ai`, { width: 1280, height: 860 }],
    ['popup-essays', `chrome-extension://${extId}/popup/popup.html#essays`, { width: 400, height: 600 }],
    ['popup-learned', `chrome-extension://${extId}/popup/popup.html#learned`, { width: 400, height: 600 }]
  ] : [])
];
for (const scheme of ['light', 'dark']) {
  for (const [name, url, vp] of shots) {
    const pg = await ctx.newPage({ viewport: vp, colorScheme: scheme });
    await pg.setViewportSize(vp);
    await pg.emulateMedia({ colorScheme: scheme });
    await pg.goto(url); await new Promise(r => setTimeout(r, 900));
    if (name === 'popup') await pg.evaluate(() => { document.querySelector('#fieldList').innerHTML = ''; });
    if (/^popup-/.test(name)) { const t = name.split('-')[1]; await pg.evaluate(t => { const b = document.querySelector(`.tab[data-tab="${t}"]`); if (b) b.click(); }, t); await new Promise(r => setTimeout(r, 400)); }
    await pg.screenshot({ path: path.join(out, `ui-${name}-${scheme}.png`), fullPage: !/^popup/.test(name) });
    await pg.close();
  }
}
// the on-page card (the part used most): on an application form before and after Autofill, light and dark
{
  const http = await import('node:http');
  const srv = http.createServer((req, res) => { const f = path.join(root, 'test', req.url.split('?')[0]); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : 'text/html'); res.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(8799, r));
  for (const scheme of ['light', 'dark']) {
    const pg = await ctx.newPage({ viewport: { width: 1280, height: 860 }, colorScheme: scheme });
    await pg.emulateMedia({ colorScheme: scheme });
    await pg.goto('http://localhost:8799/greenhouse.html');
    await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go'); }, null, { timeout: 15000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 900));
    const clip = async name => { const box = await pg.evaluate(() => { const w = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.wrap'); const r = w.getBoundingClientRect(); return { x: Math.max(0, r.x - 24), y: Math.max(0, r.y - 16), width: Math.min(1280, r.width + 48), height: Math.min(860, r.height + 40) }; }); await pg.screenshot({ path: path.join(out, `ui-${name}-${scheme}.png`), clip: box }); };
    await clip('card');
    await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.go').click());
    await pg.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 90000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 1200));
    await clip('card-filled');
    await pg.close();
  }
  srv.close();
}
await ctx.close(); fs.rmSync(userData, { recursive: true, force: true });
console.log('shots done');
