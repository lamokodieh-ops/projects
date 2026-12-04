// Masked inputs: phone and date boxes driven by the three common mask libraries — IMask, Cleave.js and Inputmask
// (RobinHerbots; it even replaces the box's own value property). Each library's own unmasked value is reported to
// window.__model, so a test sees what the site would store. The markup is in test/libs/masks.html. Rebuild: see build.mjs
import IMask from 'imask';
import Cleave from 'cleave.js';
import Inputmask from 'inputmask';

window.__model = {};
const im = IMask(document.getElementById('mobile'), { mask: '(000) 000-0000' });
im.on('accept', () => { window.__model.mobile = im.unmaskedValue; });
const imd = IMask(document.getElementById('gradmy'), { mask: 'MM/YYYY', blocks: { MM: { mask: IMask.MaskedRange, from: 1, to: 12, maxLength: 2 }, YYYY: { mask: IMask.MaskedRange, from: 2020, to: 2035 } } });
imd.on('accept', () => { window.__model.grad = imd.value; });
const cl = new Cleave('#phone2', { numericOnly: true, blocks: [0, 3, 3, 4], delimiters: ['(', ') ', '-'], onValueChanged: e => { window.__model.phone2 = e.target.rawValue; } });
const cd = new Cleave('#start', { date: true, datePattern: ['m', 'd', 'Y'], onValueChanged: e => { window.__model.start = e.target.value; } });
Inputmask('+1 (999) 999-9999').mask(document.getElementById('home'));
Inputmask('datetime', { inputFormat: 'mm/dd/yyyy', placeholder: 'mm/dd/yyyy' }).mask(document.getElementById('avail'));
for (const id of ['home', 'avail']) {
  const el = document.getElementById(id);
  const read = () => { window.__model[id] = el.inputmask ? el.inputmask.unmaskedvalue() : el.value; window.__model[id + 'Complete'] = el.inputmask ? el.inputmask.isComplete() : false; };
  for (const ev of ['input', 'change', 'blur', 'keyup']) el.addEventListener(ev, read);
}
window.__read = () => { for (const id of ['home', 'avail']) { const el = document.getElementById(id); window.__model[id] = el.inputmask.unmaskedvalue(); window.__model[id + 'Complete'] = el.inputmask.isComplete(); } window.__model.mobile = im.unmaskedValue; window.__model.grad = imd.value; window.__model.phone2 = cl.getRawValue(); window.__model.start = cd.getFormattedValue(); return window.__model; };
document.getElementById('submitBtn').addEventListener('click', () => { window.__submitted = true; });
