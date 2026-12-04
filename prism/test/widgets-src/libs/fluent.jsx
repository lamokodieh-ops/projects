// An application form built with Microsoft Fluent UI v9 (Field, Input, Dropdown, Combobox, RadioGroup, Checkbox,
// Textarea), the design system of Microsoft Forms and many enterprise portals. Values come from Fluent's own callbacks.
// Rebuild: see test/widgets-src/libs/build.sh
import React from 'react';
import { createRoot } from 'react-dom/client';
import { FluentProvider, webLightTheme, Field, Input, Dropdown, Option, Combobox, RadioGroup, Radio, Checkbox, Textarea, Button } from '@fluentui/react-components';

window.__model = {};
const report = (k, v) => { window.__model[k] = v; };
const HEAR = ['Career fair', 'Handshake', 'LinkedIn', 'Referral', 'University website', 'Other'];
const COUNTRIES = ['Canada', 'Ghana', 'India', 'United Kingdom', 'United States'];
const YEARS = ['2026', '2027', '2028', '2029', '2030'];
const yesNo = k => <RadioGroup onChange={(e, d) => report(k, d.value)}><Radio value="Yes" label="Yes" /><Radio value="No" label="No" /></RadioGroup>;

function App() {
  return <FluentProvider theme={webLightTheme}>
    <form style={{ maxWidth: 640, margin: '24px auto', display: 'grid', gap: 18 }} onSubmit={e => { e.preventDefault(); window.__submitted = true; }}>
      <div><h1>Explore Program Intern — Software Engineering</h1><p>Contoso · Redmond, WA</p></div>
      <Field label="Full name" required><Input onChange={(e, d) => report('name', d.value)} /></Field>
      <Field label="School email address" required><Input type="email" onChange={(e, d) => report('email', d.value)} /></Field>
      <Field label="LinkedIn profile URL"><Input onChange={(e, d) => report('linkedin', d.value)} /></Field>
      <Field label="How did you hear about this role?"><Dropdown placeholder="Select an option" onOptionSelect={(e, d) => report('hear', d.optionValue)}>{HEAR.map(h => <Option key={h} value={h}>{h}</Option>)}</Dropdown></Field>
      <Field label="Country of residence"><Combobox placeholder="Type to search" onOptionSelect={(e, d) => report('country', d.optionValue)}>{COUNTRIES.map(c => <Option key={c} value={c}>{c}</Option>)}</Combobox></Field>
      <Field label="Expected graduation year"><Dropdown placeholder="Select a year" onOptionSelect={(e, d) => report('gradyear', d.optionValue)}>{YEARS.map(y => <Option key={y} value={y}>{y}</Option>)}</Dropdown></Field>
      <Field label="Are you at least 18 years of age?">{yesNo('adult')}</Field>
      <Field label="Are you currently enrolled in a bachelor's degree program?">{yesNo('enrolled')}</Field>
      <Checkbox label="I am willing to relocate for this internship" onChange={(e, d) => report('relocate', !!d.checked)} />
      <Field label="Why are you interested in this internship?"><Textarea onChange={(e, d) => report('why', d.value)} /></Field>
      <Button appearance="primary" type="submit" id="submitBtn">Submit</Button>
    </form>
  </FluentProvider>;
}
createRoot(document.getElementById('root')).render(<App />);
