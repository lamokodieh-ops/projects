// Fill-engine answers added in 2.30 (agent fill), with a fictional profile: the "None of these" box of a tools
// checklist is ticked only when none of the list's other tools is yours.
// Run: node test/unit/fill.test.js
const { decide } = require('./harness.js');
let fails = 0;
const eq = (got, want, msg) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fails++; console.log(`${ok ? '  ✓' : '  ✗'} ${msg}${ok ? '' : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`); };
const jordan = { firstName: 'Jordan', lastName: 'Rivera', email: 'jordan.rivera@example.edu', skills: ['Python', 'SQL', 'React'], resumeText: 'Built a React dashboard in Python and SQL.' };
const engines = ['Unity', 'Unreal Engine', 'Godot'];
const box = (label, groupOptions, q = 'Which game engines have you used?') => ({ kind: 'checkbox', label, question: q, groupLabel: q, groupOptions });
const val = (f, p = jordan) => { const d = decide(f, p); return d ? { by: d.by, value: d.value } : null; };

console.log('— "None of these" in a tools checklist');
eq(val(box('None of these', engines)), { by: 'std:tech_checklist', value: 'Yes' }, 'none of Unity / Unreal / Godot is a skill: "None of these" is ticked');
eq(val(box('None of these', ['Python', 'Unity', 'Go'], 'Which of these languages have you used?')).value, 'No', 'one of the listed tools is a skill: "None of these" stays unticked');
eq(val(box('None of the above', engines)).value, 'Yes', '"None of the above" is the same box');
eq(val(box('None of these', engines), { ...jordan, skills: [], resumeText: '' }).value, 'No', 'a profile with no skills at all says nothing about the list: left unticked');
eq(val(box('None of these', undefined)).value, 'No', 'the page did not say what the other choices are: left unticked');
eq(val(box('Unity', null)).value, 'No', 'a tool that is not yours stays unticked');
eq(val(box('Python', null, 'Which of these languages have you used?')).value, 'Yes', 'a tool that is yours is ticked');

if (fails) { console.log(`${fails} FILL CHECK(S) FAILED`); process.exit(1); }
console.log('ALL FILL CHECKS PASSED');
