// Phone fields built with the real intl-tel-input (Workable, Recruitee and many career sites): a country-flag dropdown in
// front of the number. The site reads the number through iti.getNumber() (E.164) and rejects it if !isValidNumber().
// Rebuild: npm i intl-tel-input@29.5.10 esbuild && npx esbuild phone.js --bundle --minify --format=iife --target=chrome120 --legal-comments=eof --outfile=../phone.bundle.js
import intlTelInput from 'intl-tel-input/intlTelInputWithUtils';
window.__iti = {};
const mk = (id, opts) => { window.__iti[id] = intlTelInput(document.getElementById(id), opts); };
mk('phone_us', { initialCountry: 'us' });                                   // the usual: US preselected
mk('phone_gb', { initialCountry: 'gb' });                                   // a UK-first company: GB preselected
mk('phone_sep', { initialCountry: 'gb', separateDialCode: true });          // dial code shown separately (+44 [number])
mk('phone_strict', { initialCountry: 'us', strictMode: true });             // strict mode: only digits that fit the format
window.__phones = () => Object.fromEntries(Object.entries(window.__iti).map(([k, iti]) => [k, { number: iti.getNumber(), valid: iti.isValidNumber(), country: (iti.getSelectedCountry() || {}).iso2 || '', shown: document.getElementById(k).value }]));
