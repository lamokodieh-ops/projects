// node harness: run labels through the mapper + standard answers with the seed profile (finance mode)
globalThis.window = globalThis;
const root = __dirname + '/../../';
require(root + 'lib/util.js'); require(root + 'lib/mapper.js'); require(root + 'data/standardAnswers.js');
const seed = require(require('./seedpath.js'));
const profile = { ...seed.profiles.common, ...seed.profiles.finance };
function decide(f, prof = profile, page) {
  f = { kind: 'text', ...f, options: (f.options || []).map((t, i) => (typeof t === 'string' ? { text: t, value: String(i) } : t)) };
  const r = globalThis.APMapper.ruleDecision(f, prof, page);
  if (r && r.value != null && !r.skip) return { by: 'rule:' + r.key, value: r.value };
  const s = globalThis.APStandard.decide(f, prof, page || {});
  if (s) return { by: 'std:' + s.id, value: s.value };
  return r ? { by: 'rule:' + r.key, value: r.value } : null;
}
function pick(f, prof = profile, page) {
  const d = decide(f, prof, page); if (!d || d.value == null) return { d, pick: null };
  const U = globalThis.APUtil; const opts = (f.options || []).map(o => o.text ? o : { text: String(o), value: String(o) });
  if (!opts.length) return { d, pick: d.value };
  const v = d.value; const p = v === '__DECLINE__' ? U.pickDecline(opts) : Array.isArray(v) ? (v.includes('__DECLINE__') ? (U.pickOptionAny(opts, v.filter(x => x !== '__DECLINE__')) || U.pickDecline(opts)) : U.pickOptionAny(opts, v)) : U.pickOption(opts, v);
  return { d, pick: p && p.text };
}
module.exports = { decide, pick, profile };
