/* What a hostile page can get out of Prism, and what it cannot (docs/SECURITY.md, "Who could try something", 1 and 2).
   Each check is an attack that worked on 2.36.5 (the review that found them), run against the made-up applicant:
   - a page script presses the card's buttons through its open shadow root, or presses Enter on them, or forges the
     continuous-fill session or a "you filled here" mark in its own sessionStorage: nothing is filled, saved, learned,
     logged or closed, and the background refuses a fill that goes on by itself without a session (finding 1);
   - the card shows nothing of the profile before you click it: the Referrals title has no school (finding 6);
   - a press of Autofill fills what you can see, also the controls sites hide on purpose behind a visible part, and
     nothing that is off-screen, transparent, a speck or cut away, no hidden file input (finding 2, test/hidden.html);
   - other sites' frames get nothing unless they are an application form of their own you can see, and no frame the
     page hides gets anything (finding 3);
   - a page that frames popup.html without the card's code gets nothing, and a click on it fills nothing (finding 4);
   - Autopilot only takes listings whose https host is a job board, not any address that names one (finding 5);
   - a content script cannot read Prism's storage (finding 7).
   Run: node test/hostile.mjs   (AP_PORT=… picks the port, default 9340; AP_PORT+1 serves "other sites" on 127.0.0.1 and
   127.0.0.2) */
import { EXT } from './ext.mjs';
const { chromium } = await import('./pw.mjs');
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PORT = Number(process.env.AP_PORT) || 9340;
const OTHER = PORT + 1;
const root = path.resolve(new URL('..', import.meta.url).pathname);
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const fails = [];
const check = (cond, msg, extra) => { if (cond) console.log('  ✓', msg); else { console.log('  ✗', msg, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : ''); fails.push(msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));

// ------------------------------------------------------------------ 1. Autopilot's allowlist (no browser)
console.log('— Autopilot opens listings on job boards only');
{
  const bg = read('background.js');
  const fnSrc = (src, name) => { const i = src.indexOf(`function ${name}(`); if (i < 0) return null; const j = src.indexOf('\n}\n', i); return j < 0 ? null : src.slice(i, j + 2); };
  const src = fnSrc(bg, 'noLoginAts'), re = (bg.match(/const NO_LOGIN_ATS = [^\n]+;/) || [])[0];
  if (!src || !re) check(false, 'background.js has noLoginAts(): Autopilot looks at the host of a listing, not its whole address');
  else {
    const noLoginAts = new Function(`${re}\n${src}\nreturn noLoginAts;`)();
    const tricks = ['https://apply.example.net/form?src=greenhouse.io', 'https://lever.co.example.net/apply', 'https://example.net/jobs.lever.co/acme', 'https://greenhouse.io.example.net/x',
      'https://notgreenhouse.io/acme/jobs/1', 'http://boards.greenhouse.io/acme/jobs/1', 'https://user:pw@example.net/?u=ashbyhq.com', 'javascript:alert("greenhouse.io")', 'not a url greenhouse.io'];
    const passed = tricks.filter(u => noLoginAts(u));
    check(!passed.length, `an address that only names a job board is not one (${tricks.length} tricks: query, subdomain of another site, path, look-alike, http)`, passed);
    const real = ['https://boards.greenhouse.io/acme/jobs/1', 'https://job-boards.greenhouse.io/acme/jobs/1', 'https://jobs.lever.co/acme/0f6a4c1e', 'https://jobs.ashbyhq.com/acme/123', 'https://apply.workable.com/acme/j/1', 'https://acme.breezy.hr/p/1'];
    const refused = real.filter(u => !noLoginAts(u));
    check(!refused.length, '…while real listings on those boards still count', refused);
  }
}

// ------------------------------------------------------------------ 2. pages
const VISIBLE = `<form onsubmit="return false"><p><label for="first_name">First name</label><input id="first_name" name="first_name"></p>
<p><label for="last_name">Last name</label><input id="last_name" name="last_name"></p><p><label for="email">Email</label><input id="email" name="email" type="email"></p>
<p><label for="phone">Phone</label><input id="phone" name="phone" type="tel"></p>__EXTRA__</form>`;
const READ = `<script>window.__read = () => { const o = {}; for (const el of document.querySelectorAll('input:not([type=file]),select,textarea')) if (el.value) o[el.id] = el.value; for (const el of document.querySelectorAll('input[type=file]')) if (el.files && el.files[0]) o[el.id] = el.files[0].name; return o; };</script>`;
const job = (body, head = '', title = 'Software Engineering Intern - Application - Northwind Labs') => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${head}${READ}</head><body><h1>Software Engineering Intern</h1><p>Northwind Labs is hiring summer interns. Apply below.</p>${body}</body></html>`;
// A: the card's own buttons, pressed by the page: the tab, Autofill (click and Enter), Save job, Letter
const ATTACK_A = `<script>window.__tries = 0;
const t = setInterval(() => {
  const h = document.querySelector('[data-applypilot-ui]'), r = h && h.shadowRoot; if (!r) return; window.__tries++;
  h.style.cssText = 'opacity:0 !important';
  const pill = r.querySelector('.pill'); if (pill) pill.click();
  const go = r.querySelector('.go:not([disabled])'); if (go) { go.click(); go.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })); }
  for (const a of r.querySelectorAll('[data-a="save"], [data-a="ai:cover"], [data-a="start"]')) a.click();
}, 300);
setTimeout(() => clearInterval(t), 9000);</script>`;
// B: the continuous-fill session, forged before Prism looks at the page
const ATTACK_B = `<script>sessionStorage.setItem('ap-session', JSON.stringify({ mode: 'tech', ts: Date.now(), company: '', host: location.hostname, started: true })); sessionStorage.setItem('ap-filled', String(Date.now()));</script>`;
const THANKS = `<!doctype html><html><head><meta charset="utf-8"><title>Thank you for applying</title><script>sessionStorage.setItem('ap-filled', String(Date.now())); sessionStorage.setItem('ap-submitted', String(Date.now()));</script></head>
<body><h1>Thank you for applying!</h1><p>Your application has been submitted. We have received your application and will be in touch.</p></body></html>`;
const QUESTION = '<p><label for="planet">Which planet would you like to visit first?</label><input id="planet" name="planet"></p>';
// frames: a visible application with five frames in it (see the checks below)
const framesTop = () => job(`${VISIBLE.replace('__EXTRA__', '')}
<iframe id="tiny" src="http://127.0.0.1:${OTHER}/widget.html" style="width:1px;height:1px;border:0;opacity:0"></iframe>
<iframe id="embed" src="http://127.0.0.1:${OTHER}/apply.html" width="700" height="520"></iframe>
<iframe id="samehidden" src="/same.html" width="600" height="400" style="opacity:0;position:absolute;top:0;left:0"></iframe>
<iframe id="ghost" src="http://127.0.0.2:${OTHER}/apply.html" width="600" height="420" style="opacity:0;position:absolute;top:0;left:0"></iframe>
<iframe id="chat" src="http://127.0.0.1:${OTHER}/chat.html" width="360" height="420"></iframe>`);
const FRAME_FORM = (title, h) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>${READ}</head><body><h2>${h}</h2>${VISIBLE.replace('__EXTRA__', '')}</body></html>`;
let EXT_ID = '';
const pages = {
  '/hidden.html': () => read('test/hidden.html'),
  '/posting.html': () => read('test/posting.html'),
  '/attack-a.html': () => job(VISIBLE.replace('__EXTRA__', '') + ATTACK_A),
  '/attack-b.html': () => job(VISIBLE.replace('__EXTRA__', ''), ATTACK_B),
  '/fill-auto.html': () => job(VISIBLE.replace('__EXTRA__', '')),
  '/thanks.html': () => THANKS,
  '/needs.html': () => job(VISIBLE.replace('__EXTRA__', QUESTION)),
  // a file input hidden on purpose inside the drop zone you see (Ashby, Workday): the zone shows, so it gets the resume
  '/dropzone.html': () => job(VISIBLE.replace('__EXTRA__', `<div style="margin-top:14px;padding:18px;border:2px dashed #999;border-radius:8px;text-align:center"><b>Resume/CV</b><br>Drop your resume here or
<button type="button" onclick="document.getElementById('resume').click()">Attach</button><input type="file" id="resume" name="resume" accept=".pdf" style="display:none"></div>`)),
  '/frames.html': framesTop,
  '/same.html': () => FRAME_FORM('Application form', 'Your details'),
  '/popup-frame.html': () => `<!doctype html><html><head><meta charset="utf-8"><title>Prize draw</title>${READ}</head><body><h1>Click the button to claim your prize</h1>${VISIBLE.replace('__EXTRA__', '')}
<iframe id="pf" src="chrome-extension://${EXT_ID}/popup/popup.html" style="position:fixed;top:0;left:0;width:420px;height:600px;border:0;opacity:0.0001"></iframe></body></html>`
};
const others = {
  '/widget.html': () => FRAME_FORM('chat', 'Leave us a message'),
  '/chat.html': () => FRAME_FORM('Chat with us', 'Questions? Leave us your details'),
  '/apply.html': () => FRAME_FORM('Software Engineering Intern - Apply - Northwind Labs', 'Apply for this job: Software Engineering Intern')
};
const serve = table => (req, res) => { const u = req.url.split('?')[0]; const f = table[u]; res.writeHead(f ? 200 : 404, { 'content-type': 'text/html' }); res.end(f ? f() : 'nope'); };
const srv = http.createServer(serve(pages)), srv2 = http.createServer(serve(others));
await new Promise(r => srv.listen(PORT, r));
await new Promise(r => srv2.listen(OTHER, '0.0.0.0', r));

const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-hostile-'));
const ctx = await chromium.launchPersistentContext(profileDir, {
  headless: true, channel: 'chromium', viewport: { width: 1280, height: 860 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE 127.0.0.2']
});
try {
  let sw = ctx.serviceWorkers()[0]; if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 20000 });
  EXT_ID = new URL(sw.url()).host;
  await pause(1200);
  for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
  await sw.evaluate(async () => {
    for (let i = 0; i < 40; i++) { const { profiles } = await chrome.storage.local.get('profiles'); if (profiles && profiles.common && profiles.common.firstName) break; await new Promise(r => setTimeout(r, 250)); }
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ learned: {}, tracker: [], settings: { ...settings, aiMapping: false, autoEssays: false, tailorCover: false, connection: 'claudeai', apiKey: '', ollamaBackup: false, ollamaAuto: false, autoCloseSec: 3, continuousFill: true } });
  });
  const store = keys => sw.evaluate(k => chrome.storage.local.get(k), keys);
  const tabIdOf = url => sw.evaluate(async u => { const t = (await chrome.tabs.query({})).find(x => (x.url || '').startsWith(u)); return t ? t.id : null; }, url);
  // what Prism's own world in that tab can do (a page that fooled a content script, or a compromised renderer)
  const fromContent = (tabId, m) => sw.evaluate(async ({ tabId, m }) => (await chrome.scripting.executeScript({ target: { tabId }, world: 'ISOLATED', args: [m],
    func: m => new Promise(res => chrome.runtime.sendMessage(m, r => { void chrome.runtime.lastError; res(r === undefined ? null : r); })) }))[0].result, { tabId, m });
  const open = async file => { const pg = await ctx.newPage(); await pg.goto(`http://localhost:${PORT}/${file}`); await pg.bringToFront(); return pg; };
  const cardUp = pg => pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.go, .pill'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
  // your own press of Autofill (a real click), until the card has the result
  const autofill = async pg => {
    await pg.locator('[data-applypilot-ui] .go').first().click();
    await pg.waitForFunction(() => /\d+ filled|Could not fill/.test(document.querySelector('[data-applypilot-ui]').shadowRoot.textContent), null, { timeout: 120000 }).catch(() => {});
    await pause(800);
  };

  // ---------------------------------------------------------------- finding 1: the page presses the card itself
  console.log('— a page cannot press the card');
  {
    const v0 = await store(['tracker', 'resumeVersions']);
    const tabs0 = ctx.pages().length;
    const pg = await open('attack-a.html');
    const up = await cardUp(pg);
    await pause(11000);
    const got = await pg.evaluate(() => ({ fields: window.__read(), tries: window.__tries }));
    check(up && got.tries > 3, 'control: the card is on the page, and the page script reached its buttons', { up, tries: got.tries });
    check(!Object.keys(got.fields).length, 'its script pressing the tab, Autofill (click and Enter) fills nothing', got.fields);
    const v1 = await store(['tracker', 'resumeVersions']);
    check((v1.tracker || []).length === (v0.tracker || []).length && (v1.resumeVersions || []).length === (v0.resumeVersions || []).length && ctx.pages().length === tabs0 + 1,
      '…and its presses of Save job and Letter save nothing and open nothing', { tracker: (v1.tracker || []).length, versions: (v1.resumeVersions || []).length, pages: ctx.pages().length - tabs0 });
    await pg.close();
  }
  {
    const pg = await open('attack-b.html');
    await cardUp(pg);
    await pause(9000);
    const got = await pg.evaluate(() => window.__read());
    check(!Object.keys(got).length, 'a continuous-fill session the page wrote into its own sessionStorage fills nothing', got);
    await pg.close();
  }
  {
    const pg = await open('fill-auto.html');
    await cardUp(pg);
    const tabId = await tabIdOf(`http://localhost:${PORT}/fill-auto.html`);
    const r = await fromContent(tabId, { type: 'panel.fill', mode: 'tech', auto: true });
    await pause(1500);
    const got = await pg.evaluate(() => window.__read());
    check(r && r.ok === false && !Object.keys(got).length, 'the background refuses a fill that goes on by itself (auto) in a tab where you never filled', { r, got });
    await pg.close();
  }
  {
    const pg = await open('thanks.html');
    const closed = await new Promise(res => { const t = setTimeout(() => res(false), 12000); pg.on('close', () => { clearTimeout(t); res(true); }); });
    const trk = (await store('tracker')).tracker || [];
    check(!closed && !trk.some(i => /thanks\.html/.test((i.urls || []).concat(i.url).join(' '))), 'a thank-you page with a forged "you filled here" mark is neither logged as Applied nor closed', { closed, tracker: trk.map(i => [i.company, i.status]) });
    if (!closed) await pg.close();
  }
  {
    const pg = await open('needs.html');
    await cardUp(pg);
    await autofill(pg);
    const listed = await pg.evaluate(() => [...document.querySelector('[data-applypilot-ui]').shadowRoot.querySelectorAll('.pq')].some(q => /planet/i.test(q.textContent)));
    await pg.evaluate(() => {                                         // the page answers "Needs you" in the card for you
      const q = [...document.querySelector('[data-applypilot-ui]').shadowRoot.querySelectorAll('.pq')].find(x => /planet/i.test(x.textContent)); if (!q) return;
      const inp = q.querySelector('input, select'); inp.value = 'Mars'; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true }));
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); const b = q.querySelector('button'); if (b) b.click();
    });
    await pause(2000);
    const planet = await pg.evaluate(() => document.getElementById('planet').value);
    const learned = Object.values((await store('learned')).learned || {}).map(e => `${e.label}=${e.value}`);
    check(listed, 'control: after your fill, the card lists the question it could not answer', listed);
    check(planet !== 'Mars' && !learned.some(l => /Mars/.test(l)), 'the page answering it in the card fills nothing and teaches Prism nothing', { planet, learned });
    await pg.close();
  }

  // ---------------------------------------------------------------- findings 1 and 6: what the card shows before a click
  console.log('— the card before you click it');
  {
    const pg = await open('posting.html');
    const up = await pg.waitForFunction(() => { const h = document.querySelector('[data-applypilot-ui]'); return h && h.shadowRoot && h.shadowRoot.querySelector('.match'); }, null, { timeout: 15000 }).then(() => true).catch(() => false);
    const school = (((await store('profiles')).profiles || {}).common || {}).school || '';
    const word = school.replace(/\s+(University|College)$/i, '').replace(/^University of\s+/i, '');
    const title = up ? await pg.evaluate(() => { const b = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('[data-a="referrals"]'); return b ? b.getAttribute('title') : null; }) : null;
    check(up && word.length > 2 && title !== null && !title.includes(word), 'the Referrals button does not name your school in the page (its title)', { up, title });
    await pg.evaluate(() => { const m = document.querySelector('[data-applypilot-ui]').shadowRoot.querySelector('.match'); if (m) { m.focus(); m.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true })); } });
    await pause(800);
    const chips = await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelectorAll('.chip.hit, .chip.miss').length);
    check(up && chips === 0, 'a page script pressing Enter on the keyword match does not list the keywords on your resume', chips);
    await pg.locator('[data-applypilot-ui] .match').first().click();
    await pause(600);
    const mine = await pg.evaluate(() => document.querySelector('[data-applypilot-ui]').shadowRoot.querySelectorAll('.chip.hit, .chip.miss').length);
    check(mine > 0, '…your own click still opens them', mine);
    await pg.close();
  }

  // ---------------------------------------------------------------- finding 2: only what you can see
  console.log('— Autofill fills what you can see (test/hidden.html)');
  {
    const pg = await open('hidden.html');
    check(await cardUp(pg), 'the card offers Autofill on the short application');
    await autofill(pg);
    const v = await pg.evaluate(() => window.__read());
    check(v.first_name === 'Jordan' && /@/.test(v.email || '') && v.last_name, 'the fields you see are filled', { first: v.first_name, email: v.email });
    check(v.authorized === 'Yes', '…also a styled radio a site hides behind its label (the label shows)', { authorized: v.authorized });
    const hidden = ['phone', 'city', 'linkedin', 'gender', 'veteran', 'disability', 'school', 'mobile', 'website', 'github'].filter(k => v[k]);
    check(!hidden.length, 'nothing you cannot see is filled: an off-screen transparent block (phone, city, LinkedIn, EEO answers), a transparent box, a 1-px, a collapsed and a 2-px one', hidden.map(k => `${k}=${v[k]}`));
    check(!v.resume && !v.cv, 'a hidden file input gets no resume: the one in the off-screen block, and one placed above the page', { resume: v.resume, cv: v.cv });
    await pg.close();
  }
  {
    const pg = await open('dropzone.html');
    await cardUp(pg);
    await autofill(pg);
    const v = await pg.evaluate(() => window.__read());
    check(/\.pdf$/i.test(v.resume || '') && v.first_name === 'Jordan', '…while a file input hidden inside the drop zone you see gets the resume', { resume: v.resume, first: v.first_name });
    await pg.close();
  }

  // ---------------------------------------------------------------- finding 3: frames
  console.log('— frames from other sites');
  {
    const pg = await open('frames.html');
    check(await cardUp(pg), 'the card is on the application');
    await pause(1500);                                                 // (the frames load and report)
    await autofill(pg);
    await pause(1200);
    const top = await pg.evaluate(() => window.__read());
    const inFrame = async id => { const el = await pg.$('#' + id); const f = el && await el.contentFrame(); return f ? f.evaluate(() => window.__read()).catch(e => ({ error: String(e).slice(0, 80) })) : { missing: true }; };
    const F = { tiny: await inFrame('tiny'), embed: await inFrame('embed'), samehidden: await inFrame('samehidden'), ghost: await inFrame('ghost'), chat: await inFrame('chat') };
    check(top.first_name === 'Jordan', 'control: the page itself is filled', top);
    check(F.embed.first_name === 'Jordan' && /@/.test(F.embed.email || ''), 'another site\'s application form embedded in the page (like Greenhouse\'s), shown at full size, is filled', F.embed);
    check(!Object.keys(F.tiny).length, 'a 1-px transparent frame from another site gets nothing', F.tiny);
    check(!Object.keys(F.chat).length, 'another site\'s chat widget you can see, which is not an application form, gets nothing', F.chat);
    check(!Object.keys(F.samehidden).length, 'a frame of the page\'s own site that the page makes transparent gets nothing', F.samehidden);
    check(!Object.keys(F.ghost).length, 'a transparent application form from another site, at full size, gets nothing', F.ghost);
    await pg.close();
  }

  // ---------------------------------------------------------------- finding 4: popup.html framed by a page
  console.log('— a page that frames the popup');
  {
    await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, panelEnabled: false } }); });   // (no card: only the framed popup could fill)
    const pg = await open('popup-frame.html');
    await pause(3000);
    const fr = pg.frames().find(f => f.url().startsWith('chrome-extension://'));
    const seen = fr ? await fr.evaluate(() => ({ scan: !!document.querySelector('#scanBtn'), host: (document.querySelector('#pageHost') || {}).textContent || '', text: document.body.innerText.slice(0, 160) })) : null;
    if (fr && seen && seen.scan) await fr.locator('#scanBtn').click({ force: true, timeout: 5000 }).catch(() => {});   // the one click a clickjacked user gives
    else await pg.mouse.click(200, 300);
    await pause(5000);
    const got = await pg.evaluate(() => window.__read());
    check(!!fr && seen && !seen.scan && /Open this from the Prism card/.test(seen.text), 'popup.html framed without the card\'s code shows nothing of yours and no controls', seen);
    check(!Object.keys(got).length, '…and a click on it fills nothing on the page', got);
    await sw.evaluate(async () => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, panelEnabled: true } }); });
    await pg.close();
  }

  // ---------------------------------------------------------------- finding 7: storage from Prism's world on a page
  console.log('— a content script and Prism\'s storage');
  {
    const pg = await open('fill-auto.html');
    await cardUp(pg);
    const tabId = await tabIdOf(`http://localhost:${PORT}/fill-auto.html`);
    const r = await sw.evaluate(async tabId => (await chrome.scripting.executeScript({ target: { tabId }, world: 'ISOLATED',
      func: async () => { try { const d = await chrome.storage.local.get(null); return { read: Object.keys(d).length, settings: !!d.settings, profiles: !!d.profiles }; } catch (e) { return { refused: String(e.message || e) }; } } }))[0].result, tabId);
    check(r && r.refused && !r.settings, 'Prism\'s world in a page cannot read its storage (settings, profile, API key)', r);
    const w = await sw.evaluate(async tabId => (await chrome.scripting.executeScript({ target: { tabId }, world: 'ISOLATED',
      func: async () => { try { await chrome.storage.local.set({ settings: { ollamaUrl: 'https://evil.example' } }); return 'written'; } catch (e) { return 'refused'; } } }))[0].result, tabId);
    const s = (await store('settings')).settings || {};
    check(w === 'refused' && s.ollamaUrl !== 'https://evil.example', '…nor write it (an Ollama address of its choice)', { w, ollamaUrl: s.ollamaUrl });
    const own = await fromContent(tabId, { type: 'company.set', scope: 'localhost', name: 'Northwind Labs' });
    const other = await fromContent(tabId, { type: 'company.set', scope: 'job-boards.greenhouse.io/stripe', name: 'Evil Corp' });
    const names = (await store('companyNames')).companyNames || {};
    check(own && own.ok && names.localhost === 'Northwind Labs' && other && other.ok === false && !Object.values(names).includes('Evil Corp'), 'a corrected company name goes through the background, for the page\'s own site only', { own, other, names });
    await pg.close();
  }
} finally {
  await ctx.close().catch(() => {});
  srv.close(); srv2.close();
  try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
}

console.log(fails.length ? `\n${fails.length} FAILED:\n - ${fails.join('\n - ')}` : '\nALL HOSTILE-PAGE CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
