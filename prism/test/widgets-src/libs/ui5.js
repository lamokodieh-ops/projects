// SAP UI5 Web Components (ui5-input, ui5-select, ui5-combobox, ui5-date-picker, ui5-radio-button, ui5-checkbox,
// ui5-textarea) with ui5-label: SAP's design system (SuccessFactors-style forms), every control behind a shadow root and
// labelled by a <ui5-label for>. The markup is in test/libs/ui5.html. Rebuild: see build.mjs
// English calendar data bundled in (UI5 otherwise fetches it from a CDN at runtime)
import { registerLocaleDataLoader } from '@ui5/webcomponents-base/dist/asset-registries/LocaleData.js';
import cldrEn from '@ui5/webcomponents-localization/dist/generated/assets/cldr/en.json';
import '@ui5/webcomponents/dist/Label.js';
import '@ui5/webcomponents/dist/Input.js';
import '@ui5/webcomponents/dist/Select.js';
import '@ui5/webcomponents/dist/Option.js';
import '@ui5/webcomponents/dist/ComboBox.js';
import '@ui5/webcomponents/dist/ComboBoxItem.js';
import '@ui5/webcomponents/dist/DatePicker.js';
import '@ui5/webcomponents/dist/RadioButton.js';
import '@ui5/webcomponents/dist/CheckBox.js';
import '@ui5/webcomponents/dist/TextArea.js';
import '@ui5/webcomponents/dist/Button.js';

registerLocaleDataLoader('en', async () => cldrEn);
window.__model = {};
const report = e => {
  const t = e.target; const k = t.getAttribute && t.getAttribute('name'); if (!k) return;
  if (t.tagName === 'UI5-CHECKBOX') window.__model[k] = t.checked;
  else if (t.tagName === 'UI5-RADIO-BUTTON') { if (t.checked) window.__model[k] = t.text; }
  else if (t.tagName === 'UI5-SELECT') window.__model[k] = t.selectedOption ? t.selectedOption.textContent.trim() : t.value;
  else window.__model[k] = t.value;
};
for (const ev of ['change', 'input']) document.addEventListener(ev, report, true);
document.getElementById('submitBtn').addEventListener('click', () => { window.__submitted = true; });
