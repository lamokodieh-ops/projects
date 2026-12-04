// An application form built with Ant Design 5 (the antd Form, Select, DatePicker, Radio, AutoComplete, InputNumber),
// as on many company career sites and Asian ATS front ends. Every control reports antd's own form state to window.__model.
// Rebuild: see test/widgets-src/libs/build.sh
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Form, Input, Select, Radio, Checkbox, DatePicker, InputNumber, AutoComplete, Button } from 'antd';
import dayjs from 'dayjs';

window.__model = {};
const opts = a => a.map(s => ({ value: s, label: s }));
const SCHOOLS = opts(['Boston University', 'Brown University', 'Columbia University', 'Harvard University', 'Massachusetts Institute of Technology', 'Northeastern University', 'Stanford University', 'Tufts University', 'Yale University']);
const DEGREES = opts(['High School Diploma', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'PhD']);
const LANGS = opts(['C++', 'Go', 'Java', 'JavaScript', 'Python', 'Rust']);
const CITIES = opts(['Boston, MA', 'Cambridge, MA', 'New York, NY', 'San Francisco, CA']);
const YN = ['Yes', 'No'];

function App() {
  return <Form name="apply" layout="vertical" style={{ maxWidth: 640, margin: '24px auto', fontFamily: 'system-ui' }}
    onValuesChange={changed => { for (const [k, v] of Object.entries(changed)) window.__model[k] = dayjs.isDayjs(v) ? v.format('YYYY-MM-DD') : v; }}
    onFinish={() => { window.__submitted = true; }}>
    <h1>Software Engineering Intern</h1>
    <p>Northwind Capital · New York, NY</p>
    <Form.Item label="First name" name="first_name" rules={[{ required: true }]}><Input /></Form.Item>
    <Form.Item label="Last name" name="last_name" rules={[{ required: true }]}><Input /></Form.Item>
    <Form.Item label="Email" name="email" rules={[{ required: true }]}><Input type="email" /></Form.Item>
    <Form.Item label="Phone number" name="phone"><Input /></Form.Item>
    <Form.Item label="University" name="school"><Select showSearch placeholder="Search your school" options={SCHOOLS} /></Form.Item>
    <Form.Item label="Degree" name="degree"><Select placeholder="Select" options={DEGREES} /></Form.Item>
    <Form.Item label="Which programming languages are you comfortable with?" name="langs"><Select mode="multiple" placeholder="Select all that apply" options={LANGS} /></Form.Item>
    <Form.Item label="Are you legally authorized to work in the United States?" name="auth"><Radio.Group optionType="button" buttonStyle="solid" options={YN} /></Form.Item>
    <Form.Item label="Will you now or in the future require sponsorship for employment visa status (e.g., H-1B)?" name="sponsor"><Radio.Group options={YN} /></Form.Item>
    <Form.Item label="Expected graduation date" name="grad"><DatePicker picker="month" /></Form.Item>
    <Form.Item label="Earliest start date" name="start"><DatePicker /></Form.Item>
    <Form.Item label="Cumulative GPA" name="gpa"><InputNumber min={0} max={4} step={0.01} style={{ width: 160 }} /></Form.Item>
    <Form.Item label="Current city" name="city"><AutoComplete options={CITIES} placeholder="City, State" filterOption={(i, o) => o.value.toLowerCase().includes(i.toLowerCase())} /></Form.Item>
    <Form.Item label="Relocation" name="relocate" valuePropName="checked"><Checkbox>I am willing to relocate for this role</Checkbox></Form.Item>
    <Form.Item label="Anything else you would like us to know?" name="notes"><Input.TextArea rows={3} /></Form.Item>
    <Form.Item name="agree" valuePropName="checked"><Checkbox>I certify that the information I have provided is true and complete.</Checkbox></Form.Item>
    <Button type="primary" htmlType="submit" id="submitBtn">Submit application</Button>
  </Form>;
}
createRoot(document.getElementById('root')).render(<App />);
