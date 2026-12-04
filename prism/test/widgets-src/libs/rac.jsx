// An application form built with Adobe's React Aria Components (TextField, Select, ComboBox, segmented DatePicker,
// RadioGroup, Checkbox): accessible headless widgets behind many modern design systems. Values come from RAC callbacks.
// Rebuild: see test/widgets-src/libs/build.sh
import React from 'react';
import { createRoot } from 'react-dom/client';
import { TextField, Label, Input, Select, SelectValue, Button, Popover, ListBox, ListBoxItem, ComboBox, DatePicker, DateInput, DateSegment, Group, Dialog, Calendar, CalendarGrid, CalendarCell, Heading, RadioGroup, Radio, Checkbox } from 'react-aria-components';

window.__model = {};
const report = (k, v) => { window.__model[k] = v; };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MAJORS = ['Computer Science', 'Computer Science and Economics', 'Economics', 'Mathematics', 'Statistics'];

function App() {
  return <form className="rac" onSubmit={e => { e.preventDefault(); window.__submitted = true; }}>
    <h1>Software Engineer Intern</h1>
    <p>Arcadia Systems · Austin, TX</p>
    <TextField onChange={v => report('phone', v)}><Label>Mobile phone</Label><Input /></TextField>
    <TextField onChange={v => report('website', v)}><Label>Personal website or portfolio</Label><Input /></TextField>
    <Select onSelectionChange={k => report('gradmonth', k)}>
      <Label>Expected graduation month</Label>
      <Button><SelectValue /><span aria-hidden="true">▾</span></Button>
      <Popover><ListBox>{MONTHS.map(m => <ListBoxItem key={m} id={m}>{m}</ListBoxItem>)}</ListBox></Popover>
    </Select>
    <ComboBox onSelectionChange={k => report('major', k)}>
      <Label>Field of study</Label>
      <div className="cb"><Input /><Button>▾</Button></div>
      <Popover><ListBox>{MAJORS.map(m => <ListBoxItem key={m} id={m}>{m}</ListBoxItem>)}</ListBox></Popover>
    </ComboBox>
    <DatePicker onChange={d => report('start', d ? d.toString() : null)}>
      <Label>Date available to start</Label>
      <Group className="dp"><DateInput>{s => <DateSegment segment={s} />}</DateInput><Button>📅</Button></Group>
      <Popover><Dialog><Calendar><header><Button slot="previous">◀</Button><Heading /><Button slot="next">▶</Button></header><CalendarGrid>{d => <CalendarCell date={d} />}</CalendarGrid></Calendar></Dialog></Popover>
    </DatePicker>
    <RadioGroup onChange={v => report('auth', v)}>
      <Label>Are you legally authorized to work in the U.S.?</Label>
      <Radio value="Yes">Yes</Radio><Radio value="No">No</Radio>
    </RadioGroup>
    <Checkbox onChange={v => report('relocate', v)}><div className="box" aria-hidden="true" />Open to relocation</Checkbox>
    <button type="submit" id="submitBtn">Submit application</button>
  </form>;
}
createRoot(document.getElementById('root')).render(<App />);
