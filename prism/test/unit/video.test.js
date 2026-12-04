// Postings and forms that ask you to record a video of yourself (Dec. 1, 2026: an advisory firm's 2028 internship asked
// for "a one-minute video providing a brief introduction to yourself"). Autopilot leaves these out unless Settings say
// otherwise; a recorded interview later in the process, a video game company or video editing skills are not such a
// request. Fictional postings.
// Run: node test/unit/video.test.js
globalThis.window = globalThis;
require('../../lib/prompts.js'); require('../../lib/voice.js'); require('../../lib/answers.js');
const A = globalThis.APAnswers;
let fails = 0;
const ok = (cond, msg) => { if (!cond) fails++; console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`); };

ok(A.asksForVideo('Please submit a one-minute video providing a brief introduction to yourself and telling us about a problem you noticed.'), 'a one-minute video introduction is a video request');
ok(A.asksForVideo('Applicants should upload a short video (no more than 90 seconds) about why they want to join.'), '"upload a short video" is one');
ok(A.asksForVideo('Your application must include a 2-minute video pitch.'), '"a 2-minute video pitch" is one');
ok(A.asksForVideo('Video introduction (required)'), 'a "Video introduction" upload is one');
ok(!A.asksForVideo('Selected candidates will be invited to a HireVue video interview.'), 'a HireVue interview later on is not part of the application');
ok(!A.asksForVideo('The first round is a recorded video interview.'), 'nor is a recorded video interview');
ok(!A.asksForVideo('We build tools for video editing and streaming. Experience with video production is a plus.'), 'video editing and production skills are not a request');
ok(!A.asksForVideo('Join our video games studio as a summer analyst.'), 'a video games company is not one');
ok(!A.asksForVideo('Submit your resume and a cover letter by January 4.'), 'an ordinary posting is not one');

console.log(fails ? `\n${fails} FAILED` : '\nALL VIDEO CHECKS PASSED');
process.exit(fails ? 1 : 0);
