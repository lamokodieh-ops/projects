/* ES module: the text of a PDF (ArrayBuffer / Uint8Array) with the vendored pdf.js, one visual line per line.
   - side-by-side columns on a line are separated by three spaces (a right-aligned date, a location);
   - a two-column page (a sidebar résumé) is read one column at a time, the column holding the biggest text (the name)
     first, so the sidebar's sections don't get interleaved line by line with the main column;
   - link targets ("LinkedIn" → linkedin.com/in/…) are returned in `links`;
   - `scanned` is true when the pages carry no text layer (a scan or a photo). */
import * as pdfjsLib from '../vendor/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL)
  ? chrome.runtime.getURL('vendor/pdf.worker.min.mjs')
  : new URL('../vendor/pdf.worker.min.mjs', import.meta.url).href;

export async function extractPdfText(data) { return (await extractPdf(data)).text; }

export async function extractPdf(data) {
  const pdf = await pdfjsLib.getDocument({ data: data instanceof Uint8Array ? data.slice() : new Uint8Array(data), isEvalSupported: false }).promise;
  const pages = [], links = [];
  let chars = 0, lost = 0;
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const width = page.getViewport({ scale: 1 }).width;
    const content = await page.getTextContent();
    const items = [];
    for (const it of content.items) {
      if (!('str' in it)) continue;
      if (it.str === '') { if (it.width > 0.5) lost++; continue; }          // a glyph the PDF gives no character for

      const t = it.transform;
      if (Math.abs(t[1]) > 0.01 || Math.abs(t[2]) > 0.01) continue;          // rotated text (a vertical sidebar label)
      items.push({ x: t[4], y: t[5], w: it.width || 0, h: it.height || Math.abs(t[3]) || 0, str: it.str, font: it.fontName });
      chars += it.str.trim().length;
    }
    const cols = splitColumns(items, width);
    pages.push(cols ? cols.map(lines).join('\n\n') : lines(items));
    try {
      for (const a of await page.getAnnotations()) if (a.subtype === 'Link' && (a.url || a.unsafeUrl)) links.push(a.url || a.unsafeUrl);
    } catch (e) { /* no annotations */ }
  }
  const text = pages.join('\n\n');
  const warnings = lost > 8 && chars >= 40 ? ['Some characters in this PDF have no text behind them (common with web-page resume builders) — check phone numbers and dates after importing.'] : [];
  return { text, links: Array.from(new Set(links)), pages: pdf.numPages, scanned: chars < 40, warnings };
}

// Rows by baseline, then left to right; a gap wider than ~2 characters becomes a column break (three spaces). A table
// row whose cells wrap onto more lines ("Western Ghats" / "Institute of" / "Technology, Pune") is put back together.
function lines(items) {
  const rows = [];
  for (const it of items) {
    let row = rows.find(r => Math.abs(r.y - it.y) <= Math.max(2.5, Math.min(r.h, it.h) * 0.3));
    if (!row) { row = { y: it.y, h: it.h, items: [] }; rows.push(row); }
    row.items.push(it); row.h = Math.max(row.h, it.h);
  }
  rows.sort((a, b) => b.y - a.y);
  for (const r of rows) {                                                 // cells: runs of text separated by column gaps
    r.items.sort((a, b) => a.x - b.x);
    r.segs = []; let cur = null, lastEnd = null, last = null;
    for (const it of r.items) {
      if (it.str.trim() === '') { if (it.w > Math.max(12, it.h * 1.1)) cur = null; else if (cur && !cur.text.endsWith(' ')) cur.text += ' '; lastEnd = it.x + it.w; continue; }
      const gap = lastEnd == null ? 0 : it.x - lastEnd;
      // a wide gap is a column break; so is a smaller one where the font changes (a label column beside its content)
      const styleChange = last && (last.font !== it.font || Math.abs(last.h - it.h) > 0.5);
      const textGap = last ? it.x - (last.x + last.w) : 0;                 // whitespace runs in between don't count
      if (!cur || gap > Math.max(12, it.h * 1.1) || (styleChange && textGap > Math.max(6, it.h * 0.6))) { cur = { x: it.x, text: '' }; r.segs.push(cur); }
      else if (gap > Math.max(1.5, it.h * 0.12) && !cur.text.endsWith(' ') && !it.str.startsWith(' ')) cur.text += ' ';
      cur.text += it.str; lastEnd = it.x + it.w; last = it;
    }
    for (const sg of r.segs) sg.text = sg.text.replace(/\s+$/, '');
    r.segs = r.segs.filter(sg => sg.text);
  }
  const DATA = /\b(?:19|20)\d{2}\b|\d+(?:\.\d+)?\s*%|\bc?gpa\b|\b\d\.\d{1,2}\b/i;
  const DANGLING = /(?:\b(?:and|of|the|for|in|&)|[(,\-/])$/i;
  const out = [];
  for (const r of rows) {
    const prev = out[out.length - 1];
    if (prev && prev.segs.length >= 3 && r.segs.length && r.segs.length < prev.segs.length && prev.y - r.y <= Math.max(prev.h, r.h) * 1.7
        && prev.segs.some(sg => DATA.test(sg.text) || DANGLING.test(sg.text))) {
      const idx = r.segs.map(sg => prev.segs.findIndex(p => Math.abs(p.x - sg.x) <= 3));
      if (idx.every(i => i >= 0) && new Set(idx).size === idx.length && (r.segs.length >= 2 || idx[0] > 0)) {
        r.segs.forEach((sg, k) => { prev.segs[idx[k]].text += ' ' + sg.text; });
        prev.y = r.y;
        continue;
      }
    }
    out.push(r);
  }
  return out.map(r => r.segs.map(sg => sg.text).join('   ')).join('\n');
}

// A page laid out in two columns (a sidebar): a vertical gutter that (almost) no text crosses, with real text on both
// sides. Right-aligned dates in a one-column résumé don't count: bullet lines run across any such gutter.
function splitColumns(items, width) {
  if (items.length < 20 || !width) return null;
  const total = items.reduce((a, it) => a + it.str.length, 0);
  let best = null;
  for (let g = width * 0.2; g <= width * 0.8; g += 2) {
    let cross = 0, lc = 0, rc = 0;
    const lRows = new Set(), rRows = new Set();
    for (const it of items) {
      const a = it.x, b = it.x + it.w;
      if (a < g - 1 && b > g + 1) { cross++; continue; }
      if (b <= g + 1) { lc += it.str.length; lRows.add(Math.round(it.y)); } else { rc += it.str.length; rRows.add(Math.round(it.y)); }
    }
    if (lc < total * 0.15 || rc < total * 0.15 || lRows.size < 8 || rRows.size < 8) continue;
    if (cross > Math.max(2, items.length * 0.02)) continue;
    // a column of labels or dates, each beside its own line of content (Europass, a date column), is not a sidebar
    const aligned = [...lRows].filter(y => [...rRows].some(ry => Math.abs(ry - y) <= 2)).length;
    if (aligned >= lRows.size * 0.6 && lRows.size <= rRows.size * 0.65) continue;   // sidebars align ~25–35% by chance
    // the gutter should be empty for a stretch: prefer the middle of the widest empty band
    const score = cross * 1000 - Math.min(lc, rc) / total;
    if (!best || score < best.score) best = { g, score, cross };
  }
  if (!best) return null;
  // widen to the whole empty band and split at its centre
  let lo = best.g, hi = best.g;
  const clear = g => !items.some(it => it.x < g - 1 && it.x + it.w > g + 1);
  while (lo - 2 > width * 0.1 && clear(lo - 2)) lo -= 2;
  while (hi + 2 < width * 0.9 && clear(hi + 2)) hi += 2;
  const g = (lo + hi) / 2;
  const L = [], R = [], band = [];
  for (const it of items) {
    const a = it.x, b = it.x + it.w;
    if (a < g - 1 && b > g + 1) band.push(it);
    else (b <= g + 1 ? L : R).push(it);
  }
  // text that spans the gutter (a full-width header) goes with the column it mostly sits in
  for (const it of band) ((g - it.x) > (it.x + it.w - g) ? L : R).push(it);
  const maxH = arr => arr.reduce((m, it) => Math.max(m, it.h), 0);
  return maxH(R) > maxH(L) * 1.25 ? [R, L] : [L, R];
}
