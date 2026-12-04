// An application form built with Mantine 7 (TextInput, Select, MultiSelect, Autocomplete, Radio.Group, Checkbox,
// NumberInput, DateInput), a common choice for startup career pages. Values come from Mantine's onChange callbacks.
// Rebuild: see test/widgets-src/libs/build.sh
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MantineProvider, TextInput, Select, MultiSelect, Autocomplete, Radio, Group, Checkbox, NumberInput, Textarea, Button, Stack } from '@mantine/core';
import { DateInput } from '@mantine/dates';
import dayjs from 'dayjs';
import '@mantine/core/styles.css';
import '@mantine/dates/styles.css';

window.__model = {};
const report = (k, v) => { window.__model[k] = v; };

function App() {
  return <MantineProvider>
    <form style={{ maxWidth: 640, margin: '24px auto' }} onSubmit={e => { e.preventDefault(); window.__submitted = true; }}>
      <h1>Founding Engineer Intern</h1>
      <p>Lumenstack · San Francisco, CA</p>
      <Stack gap="md">
        <TextInput label="Preferred first name" onChange={e => report('preferred', e.currentTarget.value)} />
        <TextInput label="Email" onChange={e => report('email', e.currentTarget.value)} />
        <Select label="Graduation year" placeholder="Pick one" searchable data={['2026', '2027', '2028', '2029', '2030']} onChange={v => report('gradyear', v)} />
        <Select label="Highest level of education completed" placeholder="Pick one" data={['High school', 'Some college', "Associate's degree", "Bachelor's degree", "Master's degree", 'Doctorate']} onChange={v => report('edu', v)} />
        <MultiSelect label="Which of these tools have you used?" placeholder="Pick all that apply" data={['Python', 'SQL', 'Excel', 'Tableau', 'Kubernetes', 'Haskell']} onChange={v => report('tools', v)} />
        <Autocomplete label="Current location" placeholder="Start typing" data={['Boston, MA', 'Cambridge, MA', 'New York, NY', 'San Francisco, CA']} onChange={v => report('location', v)} />
        <Radio.Group label="Do you require visa sponsorship now or in the future?" onChange={v => report('sponsor', v)}>
          <Group mt="xs"><Radio value="Yes" label="Yes" /><Radio value="No" label="No" /></Group>
        </Radio.Group>
        <NumberInput label="GPA" decimalScale={2} min={0} max={4} onChange={v => report('gpa', v)} />
        <DateInput label="Available start date" placeholder="Pick a date" valueFormat="MM/DD/YYYY" onChange={v => report('start', v ? dayjs(v).format('YYYY-MM-DD') : null)} />
        <Checkbox label="Email me about future job openings and company news" onChange={e => report('marketing', e.currentTarget.checked)} />
        <Textarea label="What is the most interesting thing you have built?" onChange={e => report('built', e.currentTarget.value)} />
        <Button type="submit" id="submitBtn">Submit application</Button>
      </Stack>
    </form>
  </MantineProvider>;
}
createRoot(document.getElementById('root')).render(<App />);
