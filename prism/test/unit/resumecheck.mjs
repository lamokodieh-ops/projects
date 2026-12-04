// Compare what the resume parser read with test/resumes/expected.json. Shared by the Node unit test (resumes.test.mjs)
// and the browser test (test/resumes.mjs, which also covers PDFs).
//   "key": "value"          equal (case, spacing, a trailing period and the dots in initials ignored)
//   "key~": "part"          contains
//   "skills>=": [...]       every one is among the skills;  "skills!": [...] none is;  "skills!~": [...] no skill contains one
//   "list.length": n        "list.length>=": n
//   "experiences[0]": {...} that entry's fields, same rules;   "experiences!~": [...] no entry's title/company contains one
//   "otherLanguages": "a, b" same languages in any order
//   "text.count:STR": n     the extracted text contains STR exactly n times
//   "scanned": true         the reader reported a scanned (image-only) PDF
const norm = v => String(v == null ? '' : v).toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/\.$/, '').trim();
const normName = v => norm(v).replace(/\./g, '');

function cmpField(got, want, key) {
  if (key.endsWith('~')) return norm(got).includes(norm(want));
  if (key === 'middleName' || key === 'firstName' || key === 'lastName') return normName(got) === normName(want);
  return norm(got) === norm(want);
}

export function checkResume(parsed, expect, forbid = [], text = '', read = {}) {
  const fails = [];
  const fail = (k, got, want) => fails.push(`${k}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  for (const [k, want] of Object.entries(expect)) {
    if (k === 'scanned') { if (!!read.scanned !== want) fail(k, !!read.scanned, want); continue; }
    if (k.startsWith('text.count:')) { const s = k.slice(11); const n = text.split(s).length - 1; if (n !== want) fail(k, n, want); continue; }
    let m = k.match(/^(\w+)\.length(>=)?$/);
    if (m) { const n = (parsed[m[1]] || []).length; if (m[2] ? n < want : n !== want) fail(k, n, want); continue; }
    m = k.match(/^(\w+)\[(\d+)\]$/);
    if (m) {
      const e = (parsed[m[1]] || [])[Number(m[2])];
      if (!e) { fail(k, null, want); continue; }
      for (const [fk, fv] of Object.entries(want)) { const base = fk.replace(/~$/, ''); if (!cmpField(e[base], fv, fk)) fail(`${k}.${fk}`, e[base], fv); }
      continue;
    }
    m = k.match(/^(\w+)!~$/);
    if (m && m[1] !== 'skills') { const bad = (parsed[m[1]] || []).filter(e => want.some(w => norm(`${e.title || ''} ${e.company || ''} ${e.name || ''}`).includes(norm(w)))); if (bad.length) fail(k, bad.map(e => e.title || e.company || e.name), 'none'); continue; }
    if (k === 'skills>=') { const have = (parsed.skills || []).map(norm); const miss = want.filter(w => !have.includes(norm(w))); if (miss.length) fail(k, `missing ${miss.join(', ')} (have ${(parsed.skills || []).join(', ')})`, want); continue; }
    if (k === 'skills!') { const have = (parsed.skills || []).map(norm); const bad = want.filter(w => have.includes(norm(w))); if (bad.length) fail(k, bad, 'none'); continue; }
    if (k === 'skills!~') { const bad = (parsed.skills || []).filter(s => want.some(w => norm(s).includes(norm(w)))); if (bad.length) fail(k, bad, 'none'); continue; }
    if (k === 'otherLanguages') { const a = String(parsed.otherLanguages || '').split(/\s*,\s*/).filter(Boolean).map(norm).sort().join(','); const b = String(want).split(/\s*,\s*/).filter(Boolean).map(norm).sort().join(','); if (a !== b) fail(k, parsed.otherLanguages, want); continue; }
    const base = k.replace(/~$/, '');
    if (!cmpField(parsed[base], want, k)) fail(k, parsed[base], want);
  }
  for (const k of forbid) if (parsed[k] != null && parsed[k] !== '') fail(`forbidden ${k}`, parsed[k], 'absent');
  return fails;
}
