// Education zoo, React half (test/edu_zoo.html): School and Degree built with the REAL libraries job sites use —
// react-select's async list (Greenhouse's School searches a server as you type), plain react-select, react-select's
// creatable list, MUI Autocomplete and Headless UI Combobox. Every control reports its state into window.__model.
// Rebuild (only after editing this file), from the folder where test/widgets-src/app.jsx's packages are installed:
//   NODE_PATH=$PWD/node_modules npx esbuild <repo>/test/widgets-src/edu.jsx --bundle --minify --format=iife --target=chrome120 \
//     --define:process.env.NODE_ENV='"production"' --jsx=automatic --legal-comments=eof --loader:.css=empty \
//     --outfile=<repo>/test/edu.bundle.js
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Select from 'react-select';
import AsyncSelect from 'react-select/async';
import CreatableSelect from 'react-select/creatable';
import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import { Combobox, ComboboxInput, ComboboxOptions, ComboboxOption } from '@headlessui/react';

window.__model = window.__model || {};
const report = (k, v) => { window.__model[k] = v; };
const opt = s => ({ value: s, label: s });
const ALL = window.EDU_SCHOOLS || [];
const NO_HU = window.EDU_SCHOOLS_NO_HU || [];

// Greenhouse's School: on open, the first page of the list (alphabetical — Harvard isn't on it), then a server search per
// keystroke (450 ms round trip). Real react-select: a blur empties the search and closes the menu.
function GHAsync({ id, label, list }) {
  const [v, setV] = useState(null);
  const load = term => new Promise(res => setTimeout(() => res(list.filter(s => s.toLowerCase().includes(String(term).toLowerCase())).slice(0, 50).map(opt)), 450));
  return <div className="row"><label id={id + '--label'} htmlFor={id}>{label}</label>
    <AsyncSelect inputId={id} aria-labelledby={id + '--label'} classNamePrefix="select" defaultOptions={list.slice(0, 40).map(opt)} loadOptions={load} value={v} placeholder="Select..." onChange={o => { setV(o); report(id, o && o.value); }} /></div>;
}
function RS({ id, label, options }) {
  const [v, setV] = useState(null);
  return <div className="row"><label id={id + '--label'} htmlFor={id}>{label}</label>
    <Select inputId={id} aria-labelledby={id + '--label'} classNamePrefix="select" options={options.map(opt)} value={v} placeholder="Select..." onChange={o => { setV(o); report(id, o && o.value); }} /></div>;
}
function RSCreate({ id, label, options }) {
  const [v, setV] = useState(null);
  return <div className="row"><label id={id + '--label'} htmlFor={id}>{label}</label>
    <CreatableSelect inputId={id} aria-labelledby={id + '--label'} classNamePrefix="select" options={options.map(opt)} value={v} placeholder="Select or type..." onChange={o => { setV(o); report(id, o && o.value); }} /></div>;
}
function MuiAuto({ id, label, options }) {
  return <div className="row"><Autocomplete id={id} options={options} onChange={(e, x) => report(id, x)} renderInput={p => <TextField {...p} label={label} />} /></div>;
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

const GH_DEGREES = ['High School', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'Master of Business Administration (M.B.A.)', 'Juris Doctor (J.D.)', 'Doctor of Medicine (M.D.)', 'Doctor of Philosophy (Ph.D.)', "Engineer's Degree", 'Other'];

function App() {
  return <div>
    <h3>Education (React)</h3>
    <GHAsync id="ghSchool" label="School" list={ALL} />
    <RS id="ghDegree" label="Degree" options={GH_DEGREES} />
    <GHAsync id="ghSchool2" label="University" list={NO_HU} />
    <RS id="rsDegreeAbbr" label="Degree type" options={['BS', 'BA', 'BBA', 'MS', 'MA', 'MBA', 'PhD']} />
    <MuiAuto id="muiSchool" label="College / University" options={NO_HU} />
    <HCombobox id="hlDegree" label="Degree program" items={['Bachelor of Science', 'Bachelor of Arts', 'Bachelor of Fine Arts', 'Bachelor of Business Administration', 'Master of Science']} />
    <RSCreate id="createSchool" label="Institution name" options={['Boston College', 'Boston University', 'Tufts University', 'Northeastern University']} />
  </div>;
}
createRoot(document.getElementById('react-root')).render(<App />);
