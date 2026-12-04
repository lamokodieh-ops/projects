// Shoelace web components (sl-input, sl-select, sl-radio-group, sl-checkbox, sl-textarea): every control lives in its own
// shadow root and talks through custom events (sl-input / sl-change), like the SmartRecruiters and other design-system
// forms built on Lit / Stencil. The markup is in test/libs/shoelace.html. Rebuild: see build.mjs
import '@shoelace-style/shoelace/dist/themes/light.css';
import '@shoelace-style/shoelace/dist/components/input/input.js';
import '@shoelace-style/shoelace/dist/components/select/select.js';
import '@shoelace-style/shoelace/dist/components/option/option.js';
import '@shoelace-style/shoelace/dist/components/radio-group/radio-group.js';
import '@shoelace-style/shoelace/dist/components/radio/radio.js';
import '@shoelace-style/shoelace/dist/components/checkbox/checkbox.js';
import '@shoelace-style/shoelace/dist/components/textarea/textarea.js';
import '@shoelace-style/shoelace/dist/components/button/button.js';
import { registerIconLibrary } from '@shoelace-style/shoelace/dist/utilities/icon-library.js';

// the system icons (chevron, x) as inline SVG, so nothing is fetched from a CDN
const SVG = { 'chevron-down': '<path d="M3 6l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6"/>', 'x-lg': '<path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="1.6"/>', 'x-circle-fill': '<circle cx="8" cy="8" r="7" fill="currentColor"/>', check: '<path d="M3 8l3 3 7-7" fill="none" stroke="currentColor" stroke-width="1.8"/>' };
registerIconLibrary('system', { resolver: name => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${SVG[name] || ''}</svg>`), mutator: svg => svg.setAttribute('fill', 'currentColor') });

window.__model = {};
const report = e => { const t = e.target; const k = t.getAttribute && t.getAttribute('name'); if (!k) return; window.__model[k] = t.tagName === 'SL-CHECKBOX' ? t.checked : t.value; };
document.addEventListener('sl-input', report);
document.addEventListener('sl-change', report);
document.getElementById('submitBtn').addEventListener('click', () => { window.__submitted = true; });
