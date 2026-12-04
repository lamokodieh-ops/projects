// Widget zoo: an application form built from the REAL component libraries job sites use, so the extension is tested
// against their actual event handling instead of imitations. Every control reports its React state into window.__model.
// Rebuild (only needed after editing this file):
//   npm i react@18.3.1 react-dom@18.3.1 react-select@5.10.2 @radix-ui/react-select@2.4.1 @radix-ui/react-radio-group@1.5.1 \
//         @radix-ui/react-checkbox@1.4.1 @headlessui/react@2.2.10 @mui/material@6.5.0 @emotion/react @emotion/styled esbuild \
//         react-phone-number-input@3.4.18 react-phone-input-2@2.15.1 react-datepicker@7.6.0 @mui/x-date-pickers@7.29.4 dayjs
//   npx esbuild app.jsx --bundle --minify --format=iife --target=chrome120 --define:process.env.NODE_ENV='"production"' \
//         --jsx=automatic --legal-comments=eof --loader:.css=empty --outfile=../widgets.bundle.js
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Select from 'react-select';
import * as RSelect from '@radix-ui/react-select';
import * as RadioGroup from '@radix-ui/react-radio-group';
import * as Checkbox from '@radix-ui/react-checkbox';
import { Listbox, ListboxButton, ListboxOptions, ListboxOption, Combobox, ComboboxInput, ComboboxOptions, ComboboxOption } from '@headlessui/react';
import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import MSelect from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import PhoneNumberInput from 'react-phone-number-input';
import PhoneInput2 from 'react-phone-input-2';
import DatePicker from 'react-datepicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { DatePicker as MuiDatePicker } from '@mui/x-date-pickers/DatePicker';

window.__model = {};
const report = (k, v) => { window.__model[k] = v; };

const SCHOOLS = ['Aalto University', 'Boston College', 'Boston University', 'Brown University', 'Columbia University', 'Cornell University', 'Harvard University', 'Massachusetts Institute of Technology', 'Northeastern University', 'Princeton University', 'Stanford University', 'Tufts University', 'University of Ghana', 'Yale University'].map(s => ({ value: s, label: s }));
const DEGREES = ['High School Diploma', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'Doctorate (PhD)'].map(s => ({ value: s, label: s }));
const YESNO = ['Yes', 'No'].map(s => ({ value: s, label: s }));
const COUNTRIES = ['Canada', 'Ghana', 'United Kingdom', 'United States'];
const MAJORS = ['Computer Science', 'Computer Science and Economics', 'Economics', 'Mathematics', 'Statistics'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function Text({ id, label, type = 'text' }) {
  const [v, setV] = useState('');
  return <div className="row"><label htmlFor={id}>{label}</label><input id={id} type={type} value={v} onChange={e => { setV(e.target.value); report(id, e.target.value); }} /></div>;
}
function RS({ id, label, options }) {   // react-select, Greenhouse-style (classNamePrefix "select", label for the input)
  const [v, setV] = useState(null);
  return <div className="row"><label id={id + '--label'} htmlFor={id + '--input'}>{label}</label>
    <Select inputId={id + '--input'} aria-labelledby={id + '--label'} classNamePrefix="select" options={options} value={v} placeholder="Select..." onChange={o => { setV(o); report(id, o && o.value); }} /></div>;
}
function RadixSelect({ id, label, items }) {
  const [v, setV] = useState('');
  return <div className="row"><label htmlFor={id}>{label}</label>
    <RSelect.Root value={v} onValueChange={x => { setV(x); report(id, x); }}>
      <RSelect.Trigger id={id} className="rx-trigger" aria-label={label}><RSelect.Value placeholder="Select a year" /><RSelect.Icon>▾</RSelect.Icon></RSelect.Trigger>
      <RSelect.Portal><RSelect.Content className="rx-content" position="popper"><RSelect.Viewport>
        {items.map(x => <RSelect.Item key={x} value={x} className="rx-item"><RSelect.ItemText>{x}</RSelect.ItemText></RSelect.Item>)}
      </RSelect.Viewport></RSelect.Content></RSelect.Portal>
    </RSelect.Root></div>;
}
function RadixRadio({ id, label, items }) {
  return <div className="row"><h4 id={id + '-q'}>{label}</h4>
    <RadioGroup.Root aria-labelledby={id + '-q'} onValueChange={x => report(id, x)} className="rx-radios">
      {items.map(x => <div className="item" key={x}><RadioGroup.Item value={x} id={id + '-' + x} className="rx-radio"><RadioGroup.Indicator className="rx-dot" /></RadioGroup.Item><label htmlFor={id + '-' + x}>{x}</label></div>)}
    </RadioGroup.Root></div>;
}
function RadixChecks({ id, label, items }) {
  const [on, setOn] = useState({});
  return <div className="row"><h4 id={id + '-q'}>{label}</h4>
    <div role="group" aria-labelledby={id + '-q'}>
      {items.map(x => <div className="item" key={x}><Checkbox.Root id={id + '-' + x} className="rx-check" checked={!!on[x]} onCheckedChange={c => { const n = { ...on, [x]: !!c }; setOn(n); report(id, items.filter(i => n[i])); }}><Checkbox.Indicator>✓</Checkbox.Indicator></Checkbox.Root><label htmlFor={id + '-' + x}>{x}</label></div>)}
    </div></div>;
}
function RadixOneCheck({ id, label }) {
  return <div className="row"><div className="item"><Checkbox.Root id={id} className="rx-check" onCheckedChange={c => report(id, !!c)}><Checkbox.Indicator>✓</Checkbox.Indicator></Checkbox.Root><label htmlFor={id}>{label}</label></div></div>;
}
function HListbox({ id, label, items }) {
  const [v, setV] = useState(null);
  return <div className="row"><label id={id + '-l'}>{label}</label>
    <Listbox value={v} onChange={x => { setV(x); report(id, x); }}>
      <ListboxButton className="hl-btn" aria-labelledby={id + '-l'}>{v || 'Choose a month'}</ListboxButton>
      <ListboxOptions anchor="bottom start" className="hl-opts">{items.map(x => <ListboxOption key={x} value={x} className="hl-opt">{x}</ListboxOption>)}</ListboxOptions>
    </Listbox></div>;
}
function HCombobox({ id, label, items }) {
  const [v, setV] = useState(null); const [q, setQ] = useState('');
  const shown = q ? items.filter(x => x.toLowerCase().includes(q.toLowerCase())) : items;
  return <div className="row"><label htmlFor={id}>{label}</label>
    <Combobox value={v} onChange={x => { setV(x); report(id, x); }} onClose={() => setQ('')}>
      <ComboboxInput id={id} className="hl-input" displayValue={x => x || ''} onChange={e => setQ(e.target.value)} />
      <ComboboxOptions anchor="bottom start" className="hl-opts">{shown.map(x => <ComboboxOption key={x} value={x} className="hl-opt">{x}</ComboboxOption>)}</ComboboxOptions>
    </Combobox></div>;
}
function MuiAuto({ id, label, options }) {
  return <div className="row"><Autocomplete id={id} options={options} onChange={(e, x) => report(id, x)} renderInput={p => <TextField {...p} label={label} />} /></div>;
}
function MuiText({ id, label }) {
  const [v, setV] = useState('');
  return <div className="row"><TextField id={id} label={label} value={v} onChange={e => { setV(e.target.value); report(id, e.target.value); }} fullWidth /></div>;
}
function MuiSelect({ id, label, items }) {
  const [v, setV] = useState('');
  return <div className="row"><FormControl fullWidth><InputLabel id={id + '-label'}>{label}</InputLabel>
    <MSelect labelId={id + '-label'} id={id} value={v} label={label} onChange={e => { setV(e.target.value); report(id, e.target.value); }}>
      {items.map(x => <MenuItem key={x} value={x}>{x}</MenuItem>)}
    </MSelect></FormControl></div>;
}

function RPhone({ id, label }) {   // react-phone-number-input, a UK-first site (GB preselected)
  const [v, setV] = useState();
  return <div className="row"><label htmlFor={id}>{label}</label><PhoneNumberInput id={id} defaultCountry="GB" value={v} onChange={x => { setV(x); report(id, x || ''); }} /></div>;
}
function RPhone2({ id, label }) {  // react-phone-input-2, GB preselected
  const [v, setV] = useState('');
  return <div className="row"><label htmlFor={id}>{label}</label><PhoneInput2 country="gb" value={v} inputProps={{ id, name: id }} onChange={x => { setV(x); report(id, x); }} /></div>;
}
function RDate({ id, label }) {   // react-datepicker: a text input with a calendar popup, MM/dd/yyyy
  const [d, setD] = useState(null);
  return <div className="row"><label htmlFor={id}>{label}</label><DatePicker id={id} selected={d} dateFormat="MM/dd/yyyy" placeholderText="MM/DD/YYYY" onChange={x => { setD(x); report(id, x ? x.toISOString().slice(0, 10) : ''); }} /></div>;
}
function MDate({ id, label }) {   // MUI X DatePicker: a sectioned MM/DD/YYYY field
  return <div className="row"><LocalizationProvider dateAdapter={AdapterDayjs}><MuiDatePicker label={label} slotProps={{ textField: { id } }} onChange={x => report(id, x && x.isValid() ? x.format('YYYY-MM-DD') : '')} /></LocalizationProvider></div>;
}
function App() {
  return <form onSubmit={e => { e.preventDefault(); window.__submitted = true; }}>
    <h1>Software Engineer Intern</h1>
    <p>Widgetry Labs · Boston, MA</p>
    <h2>Personal information</h2>
    <Text id="first_name" label="First Name" /><Text id="last_name" label="Last Name" /><Text id="email" label="Email" type="email" /><Text id="phone" label="Phone" type="tel" />
    <h2>Education (react-select)</h2>
    <RS id="school" label="School" options={SCHOOLS} />
    <RS id="degree" label="Degree" options={DEGREES} />
    <RS id="sponsor" label="Will you now or in the future require sponsorship for employment visa status?" options={YESNO} />
    <h2>Radix / shadcn</h2>
    <RadixSelect id="gradyear" label="Expected graduation year" items={['2027', '2028', '2029', '2030']} />
    <RadixRadio id="auth" label="Are you legally authorized to work in the United States?" items={['Yes', 'No']} />
    <RadixChecks id="langs" label="Which programming languages have you used? (select all that apply)" items={['Python', 'Java', 'Rust', 'Go']} />
    <RadixOneCheck id="sms" label="I agree to receive text messages from Widgetry Labs about my application" />
    <h2>MUI</h2>
    <MuiAuto id="country" label="Country" options={COUNTRIES} />
    <MuiText id="linkedin" label="LinkedIn Profile" />
    <MuiSelect id="hear" label="How did you hear about us?" items={['LinkedIn', 'Handshake', 'Career fair', 'Referral', 'Other']} />
    <h2>Phone pickers (React)</h2>
    <RPhone id="mobile" label="Mobile number" />
    <RPhone2 id="phone2" label="Phone number" />
    <h2>Dates</h2>
    <RDate id="graddate" label="Expected graduation date" />
    <MDate id="startdate" label="Earliest start date" />
    <h2>Headless UI</h2>
    <HListbox id="gradmonth" label="Expected graduation month" items={MONTHS} />
    <HCombobox id="major" label="Major" items={MAJORS} />
    <button type="submit" id="submitBtn">Submit application</button>
  </form>;
}
createRoot(document.getElementById('root')).render(<App />);
