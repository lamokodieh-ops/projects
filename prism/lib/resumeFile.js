/* Prism: read the text out of a resume or CV file, in the browser, with no server and no AI.
   PDF (pdf.js, columns kept apart, link targets kept), Word .docx and the old binary .doc, OpenDocument .odt, RTF,
   plain text (UTF-8, UTF-16 or Windows-1252), Markdown and HTML. ES module — the Settings page imports it, and the
   unit tests run it in Node (everything but PDF, which needs the browser build of pdf.js).

   readResumeFile(file) → { kind, text, links, warnings, scanned?, error? }
     text: one visual line per line; side-by-side columns (tab stops, table cells) separated by three spaces; list
     items start with "• "; a final "Links: …" line lists link targets that are not visible in the text (a "LinkedIn"
     link whose address only lives in the hyperlink). */

export const ACCEPT = ['.pdf', '.docx', '.doc', '.odt', '.rtf', '.txt', '.text', '.md', '.markdown', '.htm', '.html',
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text', 'application/rtf', 'text/rtf', 'text/plain', 'text/markdown', 'text/html'].join(',');

export const MIME = {
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword',
  odt: 'application/vnd.oasis.opendocument.text', rtf: 'application/rtf', txt: 'text/plain', md: 'text/markdown', html: 'text/html'
};

const COL = '   ';                       // what separates side-by-side columns on one line

// ------------------------------------------------------------------------------------------------ what is it?
export function sniff(bytes, name = '', type = '') {
  const b = bytes, ext = (String(name).toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
  const starts = (...sig) => sig.every((v, i) => b[i] === v);
  if (b.length >= 4 && starts(0x25, 0x50, 0x44, 0x46)) return 'pdf';                        // %PDF
  if (b.length > 1024 && indexOf(b, [0x25, 0x50, 0x44, 0x46, 0x2D], 1024) >= 0 && ext === 'pdf') return 'pdf';   // junk before %PDF-
  if (b.length >= 8 && starts(0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1)) return ext === 'docx' ? 'docx-encrypted' : 'doc';  // OLE2: Word 97–2003 (or an encrypted .docx)
  if (b.length >= 4 && starts(0x50, 0x4B, 0x03, 0x04)) {
    const head = latin1(b.subarray(0, Math.min(b.length, 4096)));
    if (/mimetypeapplication\/vnd\.oasis\.opendocument\.text/.test(head)) return 'odt';
    if (/mimetypeapplication\/vnd\.oasis\.opendocument/.test(head)) return 'odf-other';
    if (/word\/|\[Content_Types\]\.xml/.test(head) || ext === 'docx' || ext === 'docm' || ext === 'dotx') return 'docx';
    if (/Index\/Document\.iwa|\.iwa/.test(head) || ext === 'pages') return 'pages';
    if (ext === 'odt') return 'odt';
    return 'zip';
  }
  if (b.length >= 5 && starts(0x7B, 0x5C, 0x72, 0x74, 0x66)) return 'rtf';                   // {\rtf
  if ((b[0] === 0xFF && b[1] === 0xD8) || starts(0x89, 0x50, 0x4E, 0x47) || starts(0x47, 0x49, 0x46) || (starts(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57)) return 'image';
  if (/^(heic|heif|jpe?g|png|gif|webp|tiff?|bmp)$/.test(ext)) return 'image';
  if (ext === 'pages') return 'pages';
  if (ext === 'wpd' || (b[0] === 0xFF && b[1] === 0x57 && b[2] === 0x50 && b[3] === 0x43)) return 'wordperfect';
  const head = decodeText(b.subarray(0, Math.min(b.length, 2048))).trim().toLowerCase();
  if (/^(<!doctype html|<html|<\?xml[^>]*>\s*<html)/.test(head) || ext === 'html' || ext === 'htm' || /html/.test(type)) return 'html';
  if (ext === 'md' || ext === 'markdown' || /markdown/.test(type)) return 'md';
  if (ext === 'doc' && /^\{\\rtf/.test(head)) return 'rtf';
  if (looksLikeText(b)) return 'txt';
  return 'unknown';
}

const NOT_SUPPORTED = {
  image: 'That is a picture, not a document — upload the PDF or Word version of your resume.',
  pages: 'Apple Pages files can\'t be read here — in Pages choose File → Export To → PDF (or Word), then upload that.',
  wordperfect: 'WordPerfect files can\'t be read here — save it as PDF or Word (.docx) and upload that.',
  'docx-encrypted': 'This Word file is password-protected — open it, remove the password (File → Info → Protect Document), save, and upload it again.',
  'odf-other': 'That is a spreadsheet or presentation, not a text document — upload your resume as PDF or Word.',
  zip: 'That is a .zip archive — unzip it and upload the resume inside (PDF or Word).',
  unknown: 'This file type can\'t be read — upload a PDF, Word (.docx or .doc), OpenDocument (.odt), RTF or plain-text resume.'
};

// ------------------------------------------------------------------------------------------------ entry point
export async function readResumeFile(file) {
  const name = file.name || '', type = file.type || '';
  const bytes = file.bytes ? new Uint8Array(file.bytes) : new Uint8Array(await (file.arrayBuffer ? file.arrayBuffer() : new Response(file).arrayBuffer()));
  if (!bytes.length) return { kind: 'empty', name, type, text: '', links: [], warnings: [], error: 'This file is empty (0 bytes) — the download or copy probably failed. Save the resume again and upload that file.' };
  const kind = sniff(bytes, name, type);
  const res = { kind, name, type: MIME[kind] || type || 'application/octet-stream', text: '', links: [], warnings: [] };
  if (NOT_SUPPORTED[kind]) { res.error = NOT_SUPPORTED[kind]; return res; }
  try {
    let out;
    if (kind === 'pdf') { const { extractPdf } = await import('./pdfText.js'); out = await extractPdf(bytes); if (out.scanned) res.scanned = true; }
    else if (kind === 'docx') out = await docxText(bytes);
    else if (kind === 'odt') out = await odtText(bytes);
    else if (kind === 'rtf') out = rtfText(latin1(bytes));
    else if (kind === 'doc') out = docText(bytes);
    else if (kind === 'html') out = htmlText(decodeText(bytes));
    else if (kind === 'md') out = markdownText(decodeText(bytes));
    else out = { text: decodeText(bytes), links: [] };
    res.links = Array.from(new Set(out.links || []));
    res.text = withLinks(tidy(out.text), res.links);
    if (out.warnings) res.warnings.push(...out.warnings);
  } catch (e) {
    res.error = e && e.userMessage ? e.userMessage : /password|encrypt/i.test(String(e && (e.name + e.message)))
      ? 'This file is password-protected — remove the password and upload it again.'
      : `Could not read this ${kind.toUpperCase()} file (${(e && e.message) || e}). Saving it again as PDF or .docx usually fixes it.`;
  }
  return res;
}

// Append link targets the reader can't see in the text ("LinkedIn" linking to linkedin.com/in/…).
function withLinks(text, links) {
  const flat = text.toLowerCase();
  const hidden = [];
  for (let u of links) {
    u = String(u).trim();
    if (/^mailto:/i.test(u)) u = decodeURIComponent(u.slice(7).split('?')[0]);
    else if (/^tel:/i.test(u)) u = decodeURIComponent(u.slice(4));
    else if (!/^https?:\/\//i.test(u)) continue;
    const bare = u.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');
    if (bare && !flat.includes(bare) && !hidden.includes(u)) hidden.push(u);
  }
  return hidden.length ? text.replace(/\s+$/, '') + '\n\nLinks: ' + hidden.join(' · ') : text;
}

// Same clean-up for every format: one space style, bullets as "• ", columns as three spaces.
export function tidy(s) {
  s = String(s || '').replace(/\r\n?/g, '\n');
  try { s = s.normalize('NFKC'); } catch (e) { /* old engines */ }
  s = s.replace(/[]/g, '•')   // Symbol / Wingdings bullets
    .replace(/[-]|[\uDB80-\uDBFF][\uDC00-\uDFFF]/g, ' ')                                        // icon fonts (Font Awesome …)
    .replace(/[​-‍⁠﻿­]/g, '');
  return s.split('\n').map(l => l
    .replace(/\t/g, COL).replace(/[   - 　]+$/g, '').replace(/^[   - 　]+/, '')
    .replace(/^(?:[●▪■◦‣⁃∙◆◇►▸➢➤✓✔○□❖➔→⦿]|[•·*–—-](?=\s))\s*/, '• ')
  ).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ------------------------------------------------------------------------------------------------ bytes → text
function latin1(b) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return s; }
function indexOf(b, sig, limit) { outer: for (let i = 0; i <= Math.min(limit, b.length - sig.length); i++) { for (let j = 0; j < sig.length; j++) if (b[i + j] !== sig[j]) continue outer; return i; } return -1; }

export function decodeText(b) {
  if (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return new TextDecoder('utf-8').decode(b.subarray(3));
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b.subarray(2));
  if (b.length > 4 && b[1] === 0 && b[3] === 0 && b[0] !== 0) return new TextDecoder('utf-16le').decode(b);  // UTF-16 without a BOM
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('windows-1252').decode(b); }
}

function looksLikeText(b) {
  const n = Math.min(b.length, 4096); if (!n) return false;
  if ((b[0] === 0xFF && b[1] === 0xFE) || (b[0] === 0xFE && b[1] === 0xFF) || (b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF)) return true;   // byte-order mark
  if (b.length > 4 && b[1] === 0 && b[3] === 0) return true;
  let bad = 0; for (let i = 0; i < n; i++) { const c = b[i]; if (c === 0 || (c < 9) || (c > 13 && c < 32 && c !== 27)) bad++; }
  return bad / n < 0.02;
}

// ------------------------------------------------------------------------------------------------ ZIP
async function inflateRaw(u8) {
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function unzip(bytes, want = () => true) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('damaged file (no zip directory)');
  const count = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
  const files = new Map(); let p = cdOff;
  for (let i = 0; i < count && p + 46 <= bytes.length; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + elen + clen;
    if (!want(name)) continue;
    if (flags & 1) throw new Error('encrypted');
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const raw = bytes.subarray(start, start + csize);
    if (method === 0) files.set(name, raw);
    else if (method === 8) files.set(name, await inflateRaw(raw));
  }
  return files;
}
const utf8 = b => (b ? new TextDecoder('utf-8').decode(b) : '');

// ------------------------------------------------------------------------------------------------ tiny XML tree
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function unescapeXml(s) {
  return s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENT[e] != null ? ENT[e] : m)));
}
export function parseXml(xml) {
  const root = { name: '#root', attrs: {}, children: [] }; const stack = [root];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] != null) { top.children.push(m[1]); continue; }
    if (m[6] != null) { if (stack.length > 1) top.children.push(unescapeXml(m[6])); continue; }
    if (!m[3]) continue;                                                     // comment, PI, doctype
    if (m[2] === '/') { for (let i = stack.length - 1; i > 0; i--) if (stack[i].name === m[3]) { stack.length = i; break; } continue; }
    const attrs = {}; const ar = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g; let a;
    while ((a = ar.exec(m[4] || ''))) attrs[a[1]] = unescapeXml(a[2] != null ? a[2] : a[3]);
    const el = { name: m[3], attrs, children: [] };
    top.children.push(el);
    if (!m[5]) stack.push(el);
  }
  return root;
}
const kids = n => (n && n.children ? n.children.filter(c => typeof c === 'object') : []);
const find = (n, name) => { if (!n || typeof n !== 'object') return null; for (const c of kids(n)) { if (c.name === name) return c; const f = find(c, name); if (f) return f; } return null; };
const textOf = n => (typeof n === 'string' ? n : (n.children || []).map(textOf).join(''));

// Lines of one table row: one line when every cell is a single line, otherwise each cell's lines in turn — the cell with
// much bigger text first (a sidebar layout puts the name in the right-hand cell; it belongs at the top).
function rowLines(cells) {
  const nonEmpty = cells.filter(c => c.lines.some(l => l.trim()));
  if (!nonEmpty.length) return [];
  if (nonEmpty.every(c => c.lines.filter(l => l.trim()).length <= 1)) return [nonEmpty.map(c => c.lines.filter(l => l.trim()).join(' ').trim()).join(COL)];
  const order = nonEmpty.slice();
  const big = order.reduce((a, c) => (c.size > a.size ? c : a), order[0]);
  const others = Math.max(0, ...order.filter(c => c !== big).map(c => c.size || 0));
  if (big.size && others && big.size >= others * 1.6) { order.splice(order.indexOf(big), 1); order.unshift(big); }
  const out = [];
  for (const c of order) { out.push(...c.lines); out.push(''); }
  return out;
}

// ------------------------------------------------------------------------------------------------ DOCX
// Other generators bind WordprocessingML to another prefix (ns0:) or make it the default namespace: rewrite to w:.
const WML = /^http:\/\/(?:schemas\.openxmlformats\.org\/wordprocessingml\/2006\/main|purl\.oclc\.org\/ooxml\/wordprocessingml\/main)$/;
function wordXml(xml) {
  if (!xml) return xml;
  const decl = {}; const re = /\sxmlns(?::([A-Za-z_][\w.-]*))?="([^"]+)"/g; let m;
  while ((m = re.exec(xml.slice(0, 4000)))) if (WML.test(m[2])) decl[m[1] || ''] = true;
  if (decl.w || (!Object.keys(decl).length)) return xml;
  const other = Object.keys(decl).find(k => k);
  return xml.replace(/<[^>]+>/g, tag => {
    if (/^<[?!]/.test(tag)) return tag;
    if (other) return tag.replace(new RegExp(`^<(/?)${other}:`), '<$1w:').replace(new RegExp(`(\\s)${other}:(?=[\\w.-]+=)`, 'g'), '$1w:');
    // default namespace: unprefixed element and attribute names are WordprocessingML
    return tag.replace(/^<(\/?)(?![\w.-]+:)([A-Za-z_][\w.-]*)/, '<$1w:$2').replace(/(\s)(?!xmlns)(?![\w.-]+:)([A-Za-z_][\w.-]*)=(?=["'])/g, '$1w:$2=');
  });
}

export async function docxText(bytes) {
  const names = [];
  const files = await unzip(bytes, n => { names.push(n); return n === '_rels/.rels' || /^word\/[^/]+\.xml$|^word\/_rels\/[^/]+\.rels$/.test(n); });
  // the main part is named in _rels/.rels — almost always word/document.xml, but some tools write word/document2.xml
  let main = 'word/document.xml';
  for (const r of kids(find(parseXml(utf8(files.get('_rels/.rels'))), 'Relationships'))) if (/\/officeDocument$/.test(r.attrs.Type || '') && files.has(String(r.attrs.Target || '').replace(/^\/+/, ''))) { main = String(r.attrs.Target).replace(/^\/+/, ''); break; }
  if (!files.has(main)) {
    if (names.some(n => /^(xl|ppt)\//.test(n))) { const e = new Error('not a Word document'); e.userMessage = 'That is an Excel or PowerPoint file, not a resume document — upload your resume as PDF or Word.'; throw e; }
    throw new Error('no word/document.xml');
  }
  for (const [k, v] of files) if (/^word\/[^/]+\.xml$/.test(k)) files.set(k, new TextEncoder().encode(wordXml(utf8(v))));
  const docXml = utf8(files.get(main));
  const rels = {}; const links = [];
  for (const r of kids(find(parseXml(utf8(files.get(main.replace(/^(.*\/)?([^/]+)$/, (m, dir, f) => `${dir || ''}_rels/${f}.rels`)))), 'Relationships'))) rels[r.attrs.Id] = { target: r.attrs.Target, type: r.attrs.Type || '', external: r.attrs.TargetMode === 'External' };
  // paragraph styles that carry list numbering (python-docx "List Bullet", Word's "List Paragraph" + numbering in the style)
  const listStyles = new Set(), basedOn = {};
  for (const st of kids(find(parseXml(utf8(files.get('word/styles.xml'))), 'w:styles'))) {
    if (st.name !== 'w:style') continue;
    const id = st.attrs['w:styleId']; const pPr = find(st, 'w:pPr'); const num = pPr && find(pPr, 'w:numPr'); const numId = num && find(num, 'w:numId');
    if (numId && numId.attrs['w:val'] !== '0') listStyles.add(id);
    const b = kids(st).find(c => c.name === 'w:basedOn'); if (b) basedOn[id] = b.attrs['w:val'];
  }
  for (let changed = true; changed;) { changed = false; for (const [id, parent] of Object.entries(basedOn)) if (!listStyles.has(id) && listStyles.has(parent)) { listStyles.add(id); changed = true; } }

  const ctx = { rels, links, listStyles };
  const body = find(parseXml(docXml), 'w:body');
  const lines = blockLines(kids(body), ctx);
  // page headers and footers (contact details often live there); the same header can be defined three times
  const hf = [], foot = [];
  for (const [id, r] of Object.entries(rels)) {
    if (!/\/(header|footer)$/.test(r.type)) continue;
    const xml = utf8(files.get('word/' + r.target.replace(/^\/?word\//, '')));
    if (!xml) continue;
    const root = find(parseXml(xml), /footer$/.test(r.type) ? 'w:ftr' : 'w:hdr');
    const ls = blockLines(kids(root), { ...ctx, rels: {} }).filter(l => l.trim());
    const into = /footer$/.test(r.type) ? foot : hf;
    const key = ls.join('\n'); if (key && !into.some(x => x.join('\n') === key)) into.push(ls);
  }
  const text = [...hf.flat(), ...(hf.length ? [''] : []), ...lines, ...(foot.length ? [''] : []), ...foot.flat().filter(l => !/^(page\s*)?\d+(\s*of\s*\d+)?$/i.test(l.trim()))].join('\n');
  return { text, links };
}

function blockLines(nodes, ctx) {
  const out = [];
  for (const n of nodes) {
    switch (n.name) {
      case 'w:p': out.push(...paragraphLines(n, ctx)); break;
      case 'w:tbl': {
        for (const tr of kids(n).filter(c => c.name === 'w:tr')) {
          const cells = [];
          for (const tc of kids(tr)) {
            if (tc.name === 'w:tc') { const sz = { v: 0 }; const ls = blockLines(kids(tc), { ...ctx, size: sz }); cells.push({ lines: ls, size: sz.v }); }
            else if (tc.name === 'w:sdt') { const c = find(tc, 'w:sdtContent'); for (const t2 of kids(c)) if (t2.name === 'w:tc') { const sz = { v: 0 }; cells.push({ lines: blockLines(kids(t2), { ...ctx, size: sz }), size: sz.v }); } }
          }
          out.push(...rowLines(cells));
        }
        out.push('');
        break;
      }
      case 'w:sdt': out.push(...blockLines(kids(find(n, 'w:sdtContent') || n), ctx)); break;
      case 'w:customXml': case 'w:smartTag': case 'w:ins': case 'w:moveTo': case 'w:txbxContent': out.push(...blockLines(kids(n), ctx)); break;
      case 'mc:AlternateContent': { const ch = kids(n).find(c => c.name === 'mc:Choice') || kids(n).find(c => c.name === 'mc:Fallback'); if (ch) out.push(...blockLines(kids(ch), ctx)); break; }
      default: break;                                                         // sectPr, bookmarks, w:del …
    }
  }
  return out;
}

const SYMBOL_BULLET = { F0B7: '•', F0A7: '▪', F076: '❖', F0D8: '➢', F0FC: '✓', F0A8: '□', F06E: '■', '2022': '•' };
function paragraphLines(p, ctx) {
  let s = ''; const boxes = []; const fields = [];       // fields: stack of {instr, mode}
  const pPr = kids(p).find(c => c.name === 'w:pPr');
  let bullet = false;
  if (pPr) {
    const num = kids(pPr).find(c => c.name === 'w:numPr'); const numId = num && kids(num).find(c => c.name === 'w:numId');
    if (numId) bullet = numId.attrs['w:val'] !== '0';
    else { const st = kids(pPr).find(c => c.name === 'w:pStyle'); if (st && ctx.listStyles.has(st.attrs['w:val'])) bullet = true; }
  }
  const inInstr = () => fields.length && fields[fields.length - 1].mode === 'instr';
  const visit = n => {
    for (const c of kids(n)) {
      switch (c.name) {
        case 'w:r': run(c); break;
        case 'w:hyperlink': {
          const r = c.attrs['r:id'] && ctx.rels[c.attrs['r:id']];
          visit(c);
          if (r && r.external && r.target) ctx.links.push(r.target);
          break;
        }
        case 'w:fldSimple': { const u = (c.attrs['w:instr'] || '').match(/HYPERLINK\s+"([^"]+)"/i); if (u) ctx.links.push(u[1]); visit(c); break; }
        case 'w:ins': case 'w:smartTag': case 'w:customXml': case 'w:moveTo': case 'w:bdo': case 'w:dir': visit(c); break;
        case 'w:sdt': visit(find(c, 'w:sdtContent') || c); break;
        case 'mc:AlternateContent': { const ch = kids(c).find(x => x.name === 'mc:Choice') || kids(c).find(x => x.name === 'mc:Fallback'); if (ch) visit(ch); break; }
        default: break;                                                       // w:del, w:moveFrom, w:pPr, bookmarks, proofing marks
      }
    }
  };
  const run = r => {
    for (const c of kids(r)) {
      switch (c.name) {
        case 'w:rPr': { const sz = kids(c).find(x => x.name === 'w:sz'); if (sz && ctx.size) ctx.size.v = Math.max(ctx.size.v, Number(sz.attrs['w:val']) || 0); break; }
        case 'w:t': if (!inInstr()) s += textOf(c); break;
        case 'w:tab': case 'w:ptab': if (!inInstr()) s += '\t'; break;
        case 'w:br': case 'w:cr': if (!inInstr()) s += '\n'; break;
        case 'w:noBreakHyphen': if (!inInstr()) s += '-'; break;
        case 'w:sym': { const ch = (c.attrs['w:char'] || '').toUpperCase(); s += SYMBOL_BULLET[ch] || (/^F0[0-9A-F]{2}$/.test(ch) ? '' : (ch ? String.fromCharCode(parseInt(ch, 16)) : '')); break; }
        case 'w:fldChar': {
          const t = c.attrs['w:fldCharType'];
          if (t === 'begin') fields.push({ instr: '', mode: 'instr' });
          else if (t === 'separate' && fields.length) { const f = fields[fields.length - 1]; f.mode = 'result'; const u = f.instr.match(/HYPERLINK\s+"([^"]+)"/i); if (u) ctx.links.push(u[1]); }
          else if (t === 'end') fields.pop();
          break;
        }
        case 'w:instrText': if (fields.length) fields[fields.length - 1].instr += textOf(c); break;
        case 'w:drawing': case 'w:pict': case 'mc:AlternateContent': case 'w:object': {
          // text boxes: Word writes the box twice (DrawingML in mc:Choice, VML in mc:Fallback) — read it once
          const src = c.name === 'mc:AlternateContent' ? (kids(c).find(x => x.name === 'mc:Choice') || kids(c).find(x => x.name === 'mc:Fallback')) : c;
          const tb = []; collectTextboxes(src, tb);
          for (const box of tb) boxes.push(...blockLines(kids(box), ctx));
          break;
        }
        default: break;                                                       // w:delText, footnote references, …
      }
    }
  };
  visit(p);
  const lines = s.split('\n');
  if (bullet && lines[0].trim()) lines[0] = '• ' + lines[0].replace(/^\s+/, '');
  return [...boxes, ...lines];
}
function collectTextboxes(n, out) { for (const c of kids(n)) { if (c.name === 'w:txbxContent') out.push(c); else if (c.name !== 'mc:Fallback' || !out.length) collectTextboxes(c, out); } }

// ------------------------------------------------------------------------------------------------ ODT
export async function odtText(bytes) {
  const files = await unzip(bytes, n => n === 'content.xml' || n === 'styles.xml');
  const links = [];
  const ctx = { links };
  const doc = parseXml(utf8(files.get('content.xml')));
  const body = find(doc, 'office:text');
  if (!body) throw new Error('no office:text');
  const lines = odtBlocks(kids(body), ctx);
  const head = [], foot = [];
  const styles = parseXml(utf8(files.get('styles.xml')));
  const walkMaster = n => { for (const c of kids(n)) { if (c.name === 'style:header' || c.name === 'style:header-first') head.push(...odtBlocks(kids(c), ctx)); else if (c.name === 'style:footer') foot.push(...odtBlocks(kids(c), ctx)); else walkMaster(c); } };
  walkMaster(find(styles, 'office:master-styles'));
  const uniq = a => a.filter((l, i) => l.trim() && a.indexOf(l) === i);
  return { text: [...uniq(head), ...(head.length ? [''] : []), ...lines, ...(foot.length ? [''] : []), ...uniq(foot).filter(l => !/^(page\s*)?\d+(\s*of\s*\d+)?$/i.test(l.trim()))].join('\n'), links };
}

function odtBlocks(nodes, ctx, bulleted) {
  const out = [];
  for (const n of nodes) {
    switch (n.name) {
      case 'text:p': case 'text:h': { const r = odtInline(n, ctx); const ls = r.text.split('\n'); if (bulleted && ls[0].trim()) { ls[0] = '• ' + ls[0]; bulleted = false; } out.push(...r.boxes, ...ls); break; }
      case 'text:list': for (const li of kids(n)) if (li.name === 'text:list-item' || li.name === 'text:list-header') out.push(...odtBlocks(kids(li), ctx, li.name === 'text:list-item' && !kids(li).some(x => x.name === 'text:list'))); break;
      case 'table:table': {
        const rows = []; const walkRows = t => { for (const c of kids(t)) { if (c.name === 'table:table-row') rows.push(c); else if (/^table:table-(header-)?rows$|^table:table-row-group$/.test(c.name)) walkRows(c); } };
        walkRows(n);
        for (const tr of rows) {
          const cells = kids(tr).filter(c => c.name === 'table:table-cell').map(tc => ({ lines: odtBlocks(kids(tc), ctx), size: 0 }));
          out.push(...rowLines(cells));
        }
        out.push('');
        break;
      }
      case 'text:section': case 'text:index-body': case 'text:table-of-content': out.push(...odtBlocks(kids(n), ctx)); break;
      case 'draw:frame': case 'draw:custom-shape': case 'draw:text-box': case 'draw:g': out.push(...odtBlocks(kids(n), ctx)); break;
      default: break;
    }
  }
  return out;
}
function odtInline(n, ctx) {
  let s = ''; const boxes = [];
  const walk = e => {
    for (const c of e.children || []) {
      if (typeof c === 'string') { s += c; continue; }
      switch (c.name) {
        case 'text:s': s += ' '.repeat(Number(c.attrs['text:c']) || 1); break;
        case 'text:tab': s += '\t'; break;
        case 'text:line-break': s += '\n'; break;
        case 'text:a': if (c.attrs['xlink:href']) ctx.links.push(c.attrs['xlink:href']); walk(c); break;
        case 'text:note': case 'office:annotation': case 'office:annotation-end': case 'text:bookmark-ref': break;
        case 'draw:frame': case 'draw:custom-shape': { const tb = find(c, 'draw:text-box'); if (tb) boxes.push(...odtBlocks(kids(tb), ctx)); break; }
        default: walk(c);
      }
    }
  };
  walk(n);
  return { text: s, boxes };
}

// ------------------------------------------------------------------------------------------------ RTF
const RTF_SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'xmlnstbl',
  'mmathPr', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'pgdsctbl', 'objdata', 'nonshppict', 'footnote', 'annotation',
  'atnid', 'atnauthor', 'filetbl', 'revtbl', 'shpinst', 'sp', 'sn', 'sv', 'bkmkstart', 'bkmkend', 'xe', 'tc', 'falt', 'panose', 'blipuid', 'docvar', 'userprops', 'template']);
const RTF_CHAR = { emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', qmspace: ' ', zwj: '', zwnj: '', zwbo: '', zwnbo: '' };
export function rtfText(src) {
  const links = []; let out = ''; let i = 0; const n = src.length;
  let st = { skip: 0, uc: 1, fld: null, list: false }; const stack = [];
  let pendingBytes = []; let cp = 1252; let ucSkip = 0;
  const decoder = () => { try { return new TextDecoder('windows-' + cp); } catch (e) { return new TextDecoder('windows-1252'); } };
  const flush = () => { if (pendingBytes.length) { const t = decoder().decode(new Uint8Array(pendingBytes)); pendingBytes = []; emit(t); } };
  const emit = t => { if (st.fld) { st.fld.s += t; return; } if (!st.skip) out += t; };   // a field's code (HYPERLINK "…") is kept apart
  while (i < n) {
    const c = src[i];
    if (c === '{') { flush(); stack.push(st); st = { ...st, fldOwner: false }; i++; continue; }
    if (c === '}') {
      flush();
      if (st.fld && st.fldOwner) { const u = st.fld.s.match(/HYPERLINK\s+"([^"]+)"/i); if (u) links.push(u[1]); }
      st = stack.pop() || st; i++; continue;
    }
    if (c === '\\') {
      const d = src[i + 1];
      if (d === "'") {                                                         // \'hh — a byte in the document's code page
        const byte = parseInt(src.substr(i + 2, 2), 16); i += 4;
        if (ucSkip > 0) { ucSkip--; continue; }
        if (!Number.isNaN(byte)) pendingBytes.push(byte); continue;
      }
      if (/[a-zA-Z]/.test(d || '')) {
        let j = i + 1; while (j < n && /[a-zA-Z]/.test(src[j])) j++;
        const word = src.slice(i + 1, j); let param = null;
        const pm = /^-?\d+/.exec(src.slice(j, j + 12)); if (pm) { param = Number(pm[0]); j += pm[0].length; }
        if (src[j] === ' ') j++;
        i = j;
        if (word !== 'u' && word !== 'bin') flush();
        if (RTF_SKIP.has(word)) { st.skip = 1; continue; }
        switch (word) {
          case 'ansicpg': cp = param || 1252; break;
          case 'par': case 'line': case 'sect': case 'page': case 'row': case 'nestrow': emit('\n'); break;
          case 'tab': emit('\t'); break;
          case 'cell': case 'nestcell': emit(COL); break;
          case 'u': { let v = param || 0; if (v < 0) v += 65536; flush(); emit(String.fromCharCode(v)); ucSkip = st.uc; break; }
          case 'uc': st.uc = param == null ? 1 : param; break;
          case 'bin': i += Math.max(0, param || 0); break;
          case 'fldinst': st.fld = { s: '' }; st.fldOwner = true; st.skip = 0; break;
          case 'fldrslt': st.fld = null; break;
          case 'listtext': case 'pntext': emit('• '); st.skip = 1; break;
          case 'header': case 'footer': case 'headerl': case 'headerr': case 'headerf': case 'footerl': case 'footerr': case 'footerf': break;
          default: if (RTF_CHAR[word] != null) emit(RTF_CHAR[word]);
        }
        continue;
      }
      if (d === '*') { st.skip = 1; i += 2; continue; }                      // ignorable destination
      flush();
      if (d === '~') emit(' '); else if (d === '_') emit('-'); else if (d === '-') { /* optional hyphen */ }
      else if (d === '\n' || d === '\r') emit('\n'); else if (d === '{' || d === '}' || d === '\\') { if (ucSkip > 0) ucSkip--; else emit(d); }
      i += 2; continue;
    }
    if (c === '\r' || c === '\n') { i++; continue; }
    if (ucSkip > 0) { ucSkip--; i++; continue; }
    flush(); emit(c); i++;
  }
  flush();
  // the "* " / "• " that list items carry, and the tab after it
  return { text: out.replace(/•\s*\t/g, '• ').replace(/^[ \t]*• [ \t]*([•··*–-])[ \t]*/gm, '• '), links };
}

// ------------------------------------------------------------------------------------------------ DOC (Word 97–2003)
function cfb(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = o => dv.getUint32(o, true);
  const secShift = dv.getUint16(0x1E, true), secSize = 1 << secShift, miniSize = 1 << dv.getUint16(0x20, true);
  const nFat = u32(0x2C), dirStart = u32(0x30), cutoff = u32(0x38), miniFatStart = u32(0x3C);
  const END = 0xFFFFFFFA;
  const fatSecs = [];
  for (let k = 0; k < 109 && fatSecs.length < nFat; k++) { const s = u32(0x4C + k * 4); if (s >= END) break; fatSecs.push(s); }
  for (let d = u32(0x44), guard = 0; d < END && fatSecs.length < nFat && guard < 4096; guard++) {
    const off = (d + 1) * secSize; if (off + secSize > bytes.length) break;
    for (let k = 0; k < secSize / 4 - 1 && fatSecs.length < nFat; k++) { const s = u32(off + k * 4); if (s < END) fatSecs.push(s); }
    d = u32(off + secSize - 4);
  }
  const per = secSize / 4; const fat = new Uint32Array(fatSecs.length * per);
  fatSecs.forEach((s, k) => { const off = (s + 1) * secSize; for (let q = 0; q < per && off + q * 4 + 4 <= bytes.length; q++) fat[k * per + q] = u32(off + q * 4); });
  const chain = (start, table) => { const out = []; for (let s = start, g = 0; s < END && s < table.length && g < 1e6; g++) { out.push(s); s = table[s]; } return out; };
  const readChain = (start, size) => {
    const secs = chain(start, fat); const out = new Uint8Array(secs.length * secSize);
    secs.forEach((s, k) => out.set(bytes.subarray((s + 1) * secSize, Math.min(bytes.length, (s + 2) * secSize)), k * secSize));
    return size != null ? out.subarray(0, size) : out;
  };
  const dir = readChain(dirStart); const ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const entries = [];
  for (let off = 0; off + 128 <= dir.length; off += 128) {
    const nlen = ddv.getUint16(off + 64, true);
    let name = ''; for (let k = 0; k + 1 < Math.min(64, nlen - 2 + 1); k += 2) name += String.fromCharCode(ddv.getUint16(off + k, true));
    entries.push({ name: name.replace(/\0+$/, ''), type: dir[off + 66], start: ddv.getUint32(off + 116, true), size: ddv.getUint32(off + 120, true) });
  }
  const root = entries[0] || { start: END, size: 0 };
  const miniStream = root.start < END ? readChain(root.start, root.size) : new Uint8Array(0);
  let miniFat = new Uint32Array(0);
  if (miniFatStart < END) { const mf = readChain(miniFatStart); miniFat = new Uint32Array(mf.buffer.slice(mf.byteOffset, mf.byteOffset + (mf.byteLength & ~3))); }
  const readMini = (start, size) => { const secs = chain(start, miniFat); const out = new Uint8Array(secs.length * miniSize); secs.forEach((s, k) => out.set(miniStream.subarray(s * miniSize, (s + 1) * miniSize), k * miniSize)); return out.subarray(0, size); };
  return { get: name => { const e = entries.find(x => x.type === 2 && x.name === name); if (!e) return null; return e.size < cutoff ? readMini(e.start, e.size) : readChain(e.start, e.size); } };
}

export function docText(bytes) {
  const store = cfb(bytes);
  const wd = store.get('WordDocument');
  if (!wd) throw new Error(store.get('EncryptedPackage') ? 'encrypted' : 'not a Word document');
  const dv = new DataView(wd.buffer, wd.byteOffset, wd.byteLength);
  if (dv.getUint16(0, true) !== 0xA5EC) throw new Error('not a Word 97–2003 document');
  if (dv.getUint16(2, true) < 101) throw new Error('Word 6/95 format — save it as .docx');
  const flags = dv.getUint16(0x0A, true);
  if (flags & 0x0100) throw new Error('encrypted');
  const table = store.get(flags & 0x0200 ? '1Table' : '0Table');
  if (!table) throw new Error('no table stream');
  let p = 32; const csw = dv.getUint16(p, true); p += 2 + csw * 2;
  const cslw = dv.getUint16(p, true); const rgLw = p + 2; p = rgLw + cslw * 4;
  const rgFcLcb = p + 2;
  const lw = k => dv.getInt32(rgLw + k * 4, true);
  const ccpText = lw(3), ccpFtn = lw(4), ccpHdd = lw(5), ccpMcr = lw(6), ccpAtn = lw(7), ccpEdn = lw(8), ccpTxbx = lw(9);
  const fcClx = dv.getUint32(rgFcLcb + 33 * 8, true), lcbClx = dv.getUint32(rgFcLcb + 33 * 8 + 4, true);
  const tdv = new DataView(table.buffer, table.byteOffset, table.byteLength);
  let q = fcClx; const end = fcClx + lcbClx;
  while (q < end && table[q] === 0x01) q += 3 + tdv.getInt16(q + 1, true);   // Prc: formatting we don't need
  if (table[q] !== 0x02) throw new Error('no piece table');
  const lcb = tdv.getUint32(q + 1, true), plc = q + 5, nPieces = (lcb - 4) / 12;
  const cp1252 = new TextDecoder('windows-1252'), utf16 = new TextDecoder('utf-16le');
  let all = '';
  for (let k = 0; k < nPieces; k++) {
    const cpStart = tdv.getUint32(plc + k * 4, true), cpEnd = tdv.getUint32(plc + (k + 1) * 4, true);
    const pcd = plc + (nPieces + 1) * 4 + k * 8; const fcRaw = tdv.getUint32(pcd + 2, true);
    const len = cpEnd - cpStart; const compressed = (fcRaw & 0x40000000) !== 0; const fc = fcRaw & 0x3FFFFFFF;
    all += compressed ? cp1252.decode(wd.subarray(fc / 2, fc / 2 + len)) : utf16.decode(wd.subarray(fc, fc + 2 * len));
  }
  const links = [];
  const main = all.slice(0, ccpText);
  const hddStart = ccpText + ccpFtn, txStart = hddStart + ccpHdd + Math.max(0, ccpMcr) + ccpAtn + ccpEdn;
  const headers = docStory(all.slice(hddStart, hddStart + ccpHdd), links).filter(l => l.trim());
  const boxes = docStory(all.slice(txStart, txStart + ccpTxbx), links).filter(l => l.trim());
  const uniqH = headers.filter((l, k) => headers.indexOf(l) === k && !/^(page\s*)?\d+(\s*of\s*\d+)?$/i.test(l.trim()));
  return { text: [...uniqH, ...(uniqH.length ? [''] : []), ...boxes, ...docStory(main, links)].join('\n'), links };
}

// One story of a .doc: paragraph marks, table cells (\x07), fields (\x13 code \x14 result \x15) and special characters.
function docStory(s, links) {
  const out = []; let line = ''; let row = null, cell = [], prevCellMark = false; const fields = [];
  const endRow = () => { if (row) { out.push(...rowLines(row.map(lines => ({ lines, size: 0 })))); out.push(''); } row = null; cell = []; };
  for (const ch of s) {
    const f = fields[fields.length - 1];
    if (ch === '\x13') { fields.push({ instr: '', mode: 'instr' }); prevCellMark = false; continue; }
    if (ch === '\x14') { if (f) { f.mode = 'result'; const u = f.instr.match(/HYPERLINK\s+"([^"]+)"/i); if (u) links.push(u[1]); } continue; }
    if (ch === '\x15') { fields.pop(); continue; }
    if (f && f.mode === 'instr') { f.instr += ch; continue; }
    if (ch === '\x07') {
      if (prevCellMark && line === '') { endRow(); prevCellMark = false; continue; }   // end-of-row mark
      cell.push(line); (row = row || []).push(cell); cell = []; line = ''; prevCellMark = true; continue;
    }
    prevCellMark = false;
    if (ch === '\r' || ch === '\x0B' || ch === '\x0C') { if (row) cell.push(line); else out.push(line); line = ''; continue; }
    if (ch === '\x1E') { line += '-'; continue; }
    if (ch === '\x1F' || ch === '\x01' || ch === '\x02' || ch === '\x05' || ch === '\x08' || ch === '\x03' || ch === '\x04') continue;
    line += ch;
  }
  if (row) endRow();
  if (line) out.push(line);
  return out;
}

// ------------------------------------------------------------------------------------------------ HTML & Markdown
export function htmlText(html) {
  const links = [];
  let s = String(html).replace(/<(script|style|head|noscript|template)[\s\S]*?<\/\1>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<a\b[^>]*\bhref\s*=\s*("([^"]*)"|'([^']*)')[^>]*>/gi, (m, q, a, b) => { const u = unescapeXml(a != null ? a : b); if (/^(https?:|mailto:)/i.test(u)) links.push(u); return ''; });
  s = s.replace(/<li\b[^>]*>/gi, '\n• ').replace(/<\/(td|th)>/gi, COL).replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(p|div|section|article|header|footer|aside|main|h[1-6]|li|ul|ol|tr|table|dl|dt|dd|blockquote|pre|hr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  s = unescapeXml(s).replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n');
  return { text: s, links };
}

export function markdownText(md) {
  const links = [];
  const s = String(md).split(/\r?\n/).map(l => {
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) return '';                        // horizontal rule
    l = l.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/\s+#+\s*$/, '');
    l = l.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
    l = l.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (m, t, u) => { links.push(u); return /^(https?:|mailto:)/i.test(u) && t.replace(/^https?:\/\/(www\.)?/, '') !== u.replace(/^https?:\/\/(www\.)?/, '') ? `${t} (${u.replace(/^mailto:/i, '')})` : t; });
    l = l.replace(/<(https?:\/\/[^>]+)>/g, '$1');
    l = l.replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, '$2').replace(/(^|[\s(])([*_])(?=\S)([^*_\n]*?\S)\2(?=[\s).,;:!?]|$)/g, '$1$3').replace(/`([^`]+)`/g, '$1');
    l = l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '• ').replace(/^>\s?/, '');
    return l.replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1');
  }).join('\n');
  return { text: s, links };
}
