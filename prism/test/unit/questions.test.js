// Questions seen on real applications (TD Workday, Rothschild/tal.net, BNP, Jane Street, Ramp) → expected picks.
const { pick } = require('./harness.js');
const YN = o => ['Select One'].concat(o);
const MONTHS_LEFT = (2029 * 12 + 5) - (new Date().getFullYear() * 12 + new Date().getMonth() + 1);   // the seed profile graduates in May 2029
const cases = [
  ['A requirement of this position is to have a Secondary School/High School diploma or equivalent (DES in Quebec). Do you meet this educational requirement?', 'select', YN(['Yes, I meet this requirement', 'No, I do not meet this requirement']), 'Yes, I meet this requirement'],
  ['During the past two (2) years, have you been employed by a federal or state government banking agency, or the equivalent in another country?', 'select', YN(['Yes, I have been employed by federal or state government banking agencies', 'No, I have not']), 'No, I have not'],
  ['A requirement of this position is to be enrolled in full time bachelors degree on your TD start date. Do you meet this educational requirement?', 'select', YN(['Yes, I meet this requirement', 'No, I do not meet this requirement']), 'Yes, I meet this requirement'],
  ['When are you available to start?', 'select', ['Select', 'Immediately', '1-3 months', '3-6 months', '6-12 months'], null /* computed below */],
  ['GPA Scale Out Of', 'select', ['Select', 'GPA out of 4', 'GPA out of 4.3', 'GPA out of 5'], 'GPA out of 4'],
  ['Primary Nationality', 'select', ['Select', 'Hungarian', 'Ghanaian', 'American'], 'Ghanaian'],
  ['Additional Nationality', 'select', ['Select', 'Hungarian', 'Ghanaian'], null],
  ['Please share a link to your submission for the builder quiz', 'url', [], null],
  ['Are you considering taking a Masters?', 'select', ['Select', 'Yes', 'No'], 'No'],
  ['Do you anticipate graduating between Winter 2028 – Spring 2029?', 'select', ['Select an option', 'Yes', 'No'], 'Yes'],
  // Palantir's Lever form (Nov. 2026): a sophomore graduating May 2029, interning summer 2027
  // (Summer 2028 since Nov. 20, 2026: the last summer before a May 2029 graduation)
  ['Will this be your final internship before graduating?', 'radio', ['Yes', 'No'], 'Yes'],
  ['Is this your last internship before you graduate?', 'select', YN(['Yes', 'No']), 'Yes'],
  ['Are you graduating within the next 12 months?', 'radio', ['Yes', 'No'], MONTHS_LEFT <= 12 ? 'Yes' : 'No'],
  ['Will you graduate within the next year?', 'select', YN(['Yes', 'No']), MONTHS_LEFT <= 12 ? 'Yes' : 'No'],
  ['Will you be graduating within 36 months?', 'radio', ['Yes', 'No'], MONTHS_LEFT <= 36 ? 'Yes' : 'No'],
  ['What would you like us to call you?', 'text', [], 'Jo'],
  // six Greenhouse internship forms read Nov. 18, 2026 (Cloudflare, Akuna, Roblox, Airbnb, Figma, Stripe)
  ['Do you have permission to work in Portugal (eg. European Union citizen)', 'select', ['Yes', 'No'], 'No'],
  ['Are you currently located in the European Union', 'select', ['Yes', 'No'], 'No'],
  ['Do you live in New York or California', 'select', ['Yes', 'No'], 'No'],
  ['Do you have a preferred name, other than the name indicated above If yes, please indicate that name below.', 'text', [], 'Jo'],
  ['If you answered “Yes” above to requiring visa sponsorship now or in the future for work authorization, please respond to the following questions. What is your current immigration status', 'select', ['N/A (I do not require work authorization)', 'F-1 CPT', 'F-1 OPT', 'F-1 STEM', 'H-1B', 'TN'], 'F-1 CPT'],
  ['If you are enrolled in university, what degree are you currently pursuing', 'select', ["Bachelor's", "Master's", 'MBA', 'PhD', 'N/A'], "Bachelor's"],
  ['Please note the expectation for this role is to work in our Chicago office - please confirm this works for you.', 'select', ['Yes, I am able to work onsite in the Chicago office', 'No, I am seeking a fully remote position.'], 'Yes, I am able to work onsite in the Chicago office'],
  ['Do you have any offer deadlines that we should be aware of', 'select', ['Yes, I have upcoming offer deadlines that you should know about', 'Not right now!'], 'Not right now!'],
  ['When will you be available to work as a full-time, permanent employee Full-time means working 40 hours per week while being based in our Vancouver Office.', 'select', ['Available to Start Immediately', 'Summer 2028', 'Fall 2028', 'Spring 2029', 'Summer 2029', 'Fall 2029'], 'Summer 2029'],
  ['Confirm the degree you are pursuing and your expected graduation.', 'select', ['Bachelors - Senior (December 2026 - June 2027)', 'Bachelors - Junior (December 2027 - June 2028)', 'Bachelors - Sophomore (December 2028 - June 2029)', 'Bachelors - Freshmen (December 2029 - June 2030)', 'Doctorate Student'], 'Bachelors - Sophomore (December 2028 - June 2029)'],
  ['From which US hub do you prefer to work', 'select', ['San Francisco', 'New York', 'Either'], 'New York'],
  ['First location preference:', 'select', ['San Francisco, CA, United States', 'Seattle, WA, United States', 'I am open to working in any office'], 'I am open to working in any office'],
  ['Second location preference', 'select', ['San Francisco, CA, United States', 'Seattle, WA, United States', 'I am open to working in any office', 'I do not have flexibility to consider another office'], 'I am open to working in any office'],
  ['To be considered for this role, you must have earned a high school diploma (or an equivalent degree). Please confirm the month and year that most accurately reflects your high school graduation', 'select', ['Spring/Summer 2025', 'Spring/Summer 2024', 'Spring/Summer 2023', 'Earlier than the above options'], null],
  ['Are you a U.S. citizen?', 'select', ['Yes', 'No'], 'No'],
  // Notion's Ashby form (Nov. 18, 2026)
  ['We work from our offices on Mondays, Tuesdays, and Thursdays (Anchor Days). If you need an accommodation, we’ll partner with you and explore reasonable options consistent with applicable law. Are you able to work from our office on Anchor Days?', 'radio', ['Yes', 'No'], 'Yes'],
  ['This role requires that you are willing to relocate to one of the following locations New York, NY, USA or San Francisco, CA, USA. Please confirm that you are willing to relocate for this role?', 'radio', ['Yes', 'No'], 'Yes'],
  ['How many prior internships have you had?', 'select', ['0', '1', '2', '3', '4+'], '3'],
  ['What type of engineering role are you interested in?', 'select', ['Frontend', 'Backend', 'Full Stack', 'Mobile', 'AI/ML'], 'Backend'],   // (the engineering-area answer's order, marked to check; it used to be "AI/ML" from the position list)
  ['Do you have any relatives or a domestic partner employed by the company?', 'radio', ['Yes', 'No'], 'No'],
  ['Are you able to perform the essential functions of this job with or without reasonable accommodation?', 'radio', ['Yes', 'No'], 'Yes'],   // (it got No: "I cannot do the job")
  ['Will you need any accommodations during the interview process?', 'radio', ['Yes', 'No'], 'No'],
  ['Will you be enrolled in a degree program in the fall following the internship?', 'radio', ['Yes', 'No'], 'Yes'],
  ['Is your GPA at least 3.0?', 'radio', ['Yes', 'No'], 'Yes'],
  ['Do you have a cumulative GPA of 3.9 or higher?', 'radio', ['Yes', 'No'], 'No'],
  ['Can you start on June 1, 2028?', 'radio', ['Yes', 'No'], 'Yes'],
  ['Are you available to start by May 1, 2027?', 'radio', ['Yes', 'No'], 'No'],
  ['Are you open to working in any of our US offices?', 'radio', ['Yes', 'No'], 'Yes'],
  // Five Rings, Aquatic and Cloudflare (Greenhouse, Nov. 18, 2026)
  ['A successful internship may lead to consideration for a full-time opportunity. If you were to receive a full-time offer, when would you be available to start?', 'select', ['Immediately after the internship ends', 'Need to return to school and available upon graduation'], 'Need to return to school and available upon graduation'],   // (it got "Immediately after the internship ends")
  ['Please specify the grading scale used by your current school.', 'select', ['4.0 Scale', '5.0 Scale', 'UK Grading System', 'Other / Not Applicable'], '4.0 Scale'],
  ['Indicate the title of your most recent work experience, if applicable.', 'text', [], 'Go-to-Market Intern'],
  ['Employment eligibility status', 'select', ['Yes, will require firm sponsorship', 'No. already has permanent work authorization'], 'Yes, will require firm sponsorship'],
  ['What degree are you currently pursuing or have recently completed?', 'select', ["Bachelor's", "Master's", 'PhD'], "Bachelor's"],
  ['What year are you expected to graduate?', 'select', ['2026', '2027', '2028', '2029 or later'], '2029 or later'],
  ['Have you completed any internships? If yes, were any of them at a hedge fund or a proprietary trading firm?', 'select', ['No, I have not completed any internships.', 'Yes, I have internship experience, but not within a hedge fund or proprietary trading firm.', 'Yes, I have internship experience within a hedge fund or proprietary trading firm.'], 'Yes, I have internship experience, but not within a hedge fund or proprietary trading firm.'],
  ['What is your Github username?', 'textarea', [], 'jordan-ellis-marlowe'],
  ['GitHub URL', 'text', [], 'https://github.com/jordan-ellis-marlowe'],
  // Neighbor (Lever) and Vercel (Greenhouse), Nov. 18, 2026
  ["If you're on STEM-OPT, when does your OPT expire?", 'text', [], null],   // (it got "Yes")
  ['Are you currently based in any of these countries? Please note these are the only countries where we are accepting applications.', 'select', ['United States', 'Germany', 'United Kingdom', 'Canada', 'India', 'Other'], 'United States'],
  ['Do you live in one of the following states? Alabama, Alaska, Delaware, Kansas, Maine, Mississippi, Montana, Nebraska, New Mexico, North Dakota, Oklahoma, South Dakota, West Virginia, Wyoming', 'select', ['Yes', 'No'], 'No'],
  ['Please select your graduation date.', 'select', ['Select an option', 'Fall/Winter 2028', 'Winter/Spring 2029'], 'Winter/Spring 2029'],
  ['Are you actively enrolled in a US University/College?', 'select', ['Select an option', 'Yes', 'No'], 'Yes'],
  ['4.DO YOU SHARE A REMOTE WORKSPACE WITH A PERSON WHO IS EMPLOYED BY A COMPETITOR, CLIENT, COUNTERPARTY, OR OTHER FINANCIAL INSTITUTION?', 'select', ['Select an option', 'Yes', 'No'], 'No'],
  ['Title', 'select', ['Select', 'Miss', 'Ms.', 'Mr.'], 'Mr.'],
  ['Sponsorship for Educational Opportunity (SEO)', 'checkbox', [], null],
  ['Are you available to work full-time for 12 weeks in Summer 2027?', 'select', ['Yes', 'No'], 'Yes'],
  ['Will you be graduating before September 2027?', 'select', ['Yes', 'No'], 'No'],
  ['Do you have a bachelor\'s degree?', 'select', ['Yes', 'No'], 'No'],
  ['Do you know anyone who works here?', 'select', ['Yes', 'No'], 'No'],
  ['Are you a returning intern?', 'select', ['Yes', 'No'], 'No'],
  ['Are you fluent in English?', 'select', ['Yes', 'No'], 'Yes'],
  ['Are you a current student?', 'select', ['Yes', 'No'], 'Yes'],
  ['Are you able to commit to a 10-12 week internship?', 'select', ['Yes', 'No'], 'Yes'],
  ['Would you like to be considered for other roles?', 'select', ['Yes', 'No'], 'Yes'],
  ['Are you currently on an F-1 visa?', 'select', ['Yes', 'No'], 'Yes'],
  ['Which best describes you?', 'select', ['Undergraduate student', 'Graduate student', 'Experienced professional'], 'Undergraduate student'],
  // Workday / iCIMS phrasing
  ['What is your highest level of education achieved?', 'select', ['Select', 'High School', 'Some College', 'Associate', "Bachelor's"], 'Some College'],
  ['Will you have completed at least one year of college coursework by the start of the internship?', 'select', ['Yes', 'No'], 'Yes'],
  ['Are you able to work 40 hours per week during the internship?', 'select', ['Yes', 'No'], 'Yes'],
  ['Student type', 'select', ['Select', 'Undergraduate', 'Graduate', 'PhD'], 'Undergraduate'],
  ['Are you currently, or have you ever been, a contractor or consultant for Visa?', 'select', ['Yes', 'No'], 'No'],
  ['Which of our internship programs are you applying to?', 'select', ['Software Engineering', 'Data Science', 'Product Management'], 'Software Engineering'],
  ['Are you subject to any agreement that would restrict your ability to work for us?', 'select', ['Yes', 'No'], 'No'],
  ['Which year will you be in during the internship?', 'select', ['Select', 'Freshman', 'Sophomore', 'Junior', 'Senior'], 'Senior'],   // (a rising senior in summer 2028)
  ['Semester', 'select', ['Spring', 'Summer', 'Fall'], 'Summer'],
  ['Are you a rising junior or senior?', 'select', ['Yes', 'No'], 'Yes'],
  // Lever (Nextech SWE intern, Nov 2026): SMS opt-in off, visa type as text, acknowledgment boxes ticked, client question No
  ['I consent to receive communications from a recruiter about this job via SMS. Message and data rates may apply.', 'radio', ['Yes', 'No'], 'No'],
  // an SMS opt-in phrased as agreement is still an opt-in (left unticked); a real certification box is still ticked
  ['I agree to receive text messages from Lumen Labs about my application', 'checkbox', [], 'No'],
  ['I certify that the information provided in this application is true and complete', 'checkbox', [], 'yes'],
  ['If sponsorship is required, which type of work visa/authorization? Please list below or enter N/A.', 'text', [], 'F-1 student visa — CPT work authorization for the internship; OPT / STEM OPT after graduation, H-1B sponsorship in the future.'],
  ['What type of visa sponsorship would you need?', 'select', ['H-1B', 'F-1 OPT', 'TN', 'None'], 'F-1 OPT'],
  ['Will you now or in the future require sponsorship (H-1B, OPT or STEM OPT, L-1, O-1, TN, E-3, F-1, J-1, or any other visa) to work legally in the U.S.?', 'radio', ['Yes', 'No'], 'Yes'],
  ['Is your current employer a Nextech client or actively using Nextech software?', 'radio', ['Yes', 'No'], 'No'],
  // LinkedIn Easy Apply screening questions: skills answered only when they are on the resume (finance-mode profile here)
  ['How many years of work experience do you have with Python?', 'text', [], '1'],
  ['How many years of work experience do you have with Kubernetes?', 'text', [], null],
  ['How many years of experience do you have with SQL?', 'number', [], '1'],
  ['How many years of Python experience do you have?', 'text', [], '1'],
  ['How many years of relevant experience do you have?', 'text', [], '1'],
  ['Do you have experience with Excel?', 'radio', ['Yes', 'No'], 'Yes'],
  ['Do you have experience with Kubernetes?', 'radio', ['Yes', 'No'], null],
  ['Are you familiar with Tableau?', 'radio', ['Yes', 'No'], 'Yes'],
  ['Are you comfortable commuting to this job\'s location?', 'radio', ['Yes', 'No'], 'Yes'],
  ['How do you pronounce your name?', 'text', [], null],
  // Greenhouse (Figma SWE Intern Winter 2027, Nov 2026)
  ['If you are currently enrolled in university or a program, what is your expected graduation date?', 'custom-select', ['Spring 2026', 'Fall 2026', 'Spring 2027', 'Fall 2027', 'Spring 2028', 'Fall 2028', 'Spring 2029', 'Fall 2029', 'Not currently enrolled'], 'Spring 2029'],
  ['How did you connect with us?', 'custom-select', ['LinkedIn', 'Figma Careers Page', 'Handshake', 'University Event', 'Referral', 'Other'], 'LinkedIn'],
  ['Which type of engineering work are you most excited to do at Figma? Select your first choice.', 'custom-select', ['Product', 'Backend/Infrastructure', 'Security Engineering', 'Open'], 'Backend/Infrastructure'],
  ['Which type of engineering work are you most excited to do at Figma? Select your second choice.', 'custom-select', ['Product', 'Backend/Infrastructure', 'Security Engineering', 'Open'], 'Product'],
  ['Have you ever worked for Figma before, as an employee or a contractor/consultant?', 'custom-select', ['Yes', 'No'], 'No'],
  ['Are you currently enrolled in a degree program? If so, what is your expected graduation date (Month Year)?', 'text', [], 'May 2029'],
  ['If you are a student, when do you graduate?', 'select', ['2026', '2027', '2028', '2029', '2030'], '2029'],
  // Lever (SEP SWE intern, Nov 2026): spelled-out sponsorship options, CPT/OPT, office, pay
  ['Do you now or will you ever require sponsorship for a work visa?', 'radio', ['I require sponsorship to work in the US at this time', 'I do not and will not require sponsorship at any point in the future in order to work in the US', 'I am in the process of obtaining permanent work authorization but the process is not complete', 'I do not require sponsorship right now, but will at some point in the future'], 'I do not require sponsorship right now, but will at some point in the future'],
  ['Does your work authorization now, or will it in the future, involve CPT (Curricular Practical Training) or OPT (Optional Practical Training)?', 'radio', ['Yes', 'No'], 'Yes'],
  ['Are you currently on OPT?', 'radio', ['Yes', 'No'], 'No'],
  ['Are you able to work from our Westfield, IN headquarters?', 'radio', ['Yes', 'No'], 'Yes'],
  ['Our Software Engineering Intern position pay is $25/hr for summer 2027. Does this work for you?', 'radio', ['Yes', 'No'], 'Yes'],
  ['Are you currently pursuing a Bachelor\'s degree? And will you be continuing to pursue that degree following summer 2027?', 'radio', ['No to one or both questions.', 'Yes to both questions'], 'Yes to both questions'],
  ['Are you a rising senior?', 'select', ['Yes', 'No'], 'Yes'],   // (in summer 2028)
  ['Please indicate the degree you are currently pursuing', 'select', ['Select', 'Associate', "Bachelor's", "Master's", 'PhD'], "Bachelor's"],
  ['Are you looking for a summer internship?', 'select', ['Yes', 'No'], 'Yes'],
  ['Will you graduate after December 2027?', 'select', ['Yes', 'No'], 'Yes'],
  ["When we receive an application, we consider it for all available positions worldwide. Please tell us why you're interested in Jane Street, how you heard about us, and if you have a job now, why you're looking for a new one.", 'textarea', [], null],
];
// availability: whichever bucket contains the months until the profile's start (Prism takes the first on a tie: 6 → "3-6 months").
// It used to assume a June 2027 start, so the check flipped when the calendar month changed.
const START = String(require('./harness.js').profile.availableStart || '').match(/([A-Za-z]+)\s+(\d{4})/);
const START_M = START ? ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(START[1].slice(0, 3).toLowerCase()) : -1;
const now = new Date(); const months = ((START ? +START[2] : 2027) - now.getFullYear()) * 12 + (START_M >= 0 ? START_M : 5) - now.getMonth();
cases[3][3] = months <= 0 ? 'Immediately' : months <= 3 ? '1-3 months' : months <= 6 ? '3-6 months' : '6-12 months';
let fail = 0;
for (const [label, kind, options, want] of cases) {
  const got0 = pick({ label, kind, options }).pick;
  const got = Array.isArray(got0) && kind === 'checkbox' ? got0[0] : got0;   // a checkbox acts on the first candidate (Yes/No)
  const ok = (got == null ? null : String(got)) === want;
  if (!ok) fail++;
  console.log(`${ok ? '✓' : '✗'} ${label.slice(0, 70)} → ${JSON.stringify(got)}${ok ? '' : ' (wanted ' + JSON.stringify(want) + ')'}`);
}
// skill matching against the Tech profile: aliases and combined entries ("C/C++", "TypeScript"), no false positives
{
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech }; const M = globalThis.APMapper;
  for (const [sk, want] of [['React.js', true], ['ReactJS', true], ['C++', true], ['Next.js', true], ['typescript', true], ['Flask', true], ['Go', false], ['Kubernetes', false], ['Rust', false], ['Swift', false]]) {
    const got = M.hasSkill(tech, sk); const ok = got === want; if (!ok) fail++;
    console.log(`${ok ? '✓' : '✗'} hasSkill(tech, ${sk}) = ${got}`);
  }
}
{
  const U = globalThis.APUtil, O = l => l.map(t => ({ text: t, value: t }));
  const g = (l, v) => (U.gpaBucket(O(l), v) || {}).text || null;
  for (const [l, v, want, what] of [
    [['<2.0', '2.0', '3.4', '3.5', '3.6', '3.7', '3.8', '3.9', '4.0'], '3.86', '3.8', 'a GPA list in steps (Akuna): 3.86 → 3.8, never 3.9'],
    [['3.4', '3.5', '3.6', '3.7', '3.8', '3.9', '4.0'], '3.7', '3.7', '…an exact value is itself'],
    [['3.0 - 3.49', '3.5 - 3.74', '3.75 - 4.0'], '3.86', '3.75 - 4.0', '…ranges still pick their range'],
    [['3.5', '3.75', '4.0'], '3.86', null, '…a coarse list with no step at or just below (3.75 is 0.11 under): left for you']
  ]) { const got = g(l, v); const ok = got === want; if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got}`); }
}
{
  // a tie between options that all begin with your first word goes to the one with more of your words (2.30.5)
  const U = globalThis.APUtil, O = l => l.map(t => ({ text: t, value: t }));
  const AIR = O(['Bachelors - Senior (December 2026 - June 2027)', 'Bachelors - Junior (December 2027 - June 2028)', 'Bachelors - Sophomore (December 2028 - June 2029)', 'Bachelors - Freshmen (December 2029 - June 2030)']);
  for (const [opts, v, want, what] of [
    [AIR, 'Bachelors - Sophomore', 'Bachelors - Sophomore (December 2028 - June 2029)', '"Bachelors - Sophomore" among four "Bachelors - …" options: the sophomore one, not the first'],
    [O(['Yes, I am currently legally authorized to work in the country', 'No, I am not currently authorized']), 'Yes', 'Yes, I am currently legally authorized to work in the country', '…a plain Yes still finds its option'],
    [O(['Python 3', 'Python 2', 'Java']), 'Python', 'Python 3', '…and "Python" still picks the first Python (a real tie)']
  ]) { const got = (U.pickOption(opts, v) || {}).text || null; const ok = got === want; if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got}`); }
}
{
  // "Which department are you most interested in?" goes by the posting's own role
  const { pick } = require('./harness.js');
  const r = pick({ label: 'Which department are you most interested in at Five Rings?', kind: 'select', options: ['Quantitative Trading', 'Quantitative Research', 'Software Development'] }, undefined, { jobTitle: 'Summer Intern 2027 - Quantitative Trader', company: 'Five Rings' });
  const ok = r.pick === 'Quantitative Trading'; if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} "Which department are you most interested in?" on a Quantitative Trader posting → ${r.pick}`);
}
{
  // "(Rounded to the closest decimal.)": the form's own rule wins over rounding down
  const U = globalThis.APUtil, O = l => l.map(t => ({ text: t, value: t }));
  const L = O(['4.0', '3.9', '3.8', '3.7', '3.6', '3.5', '3.4', '3.3', '3.2', '3.1', '3.0 or less']);
  const a = (U.gpaBucket(L, '3.86', { round: true }) || {}).text, b = (U.gpaBucket(L, '3.86') || {}).text, c = (U.gpaBucket(L, '3.64', { round: true }) || {}).text;
  const ok = a === '3.9' && b === '3.8' && c === '3.6'; if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} a GPA list the form says to round: 3.86 → ${a} (rounded), ${b} without that instruction, 3.64 → ${c}`);
}
{
  // IMC's and CTC's Greenhouse questions (Summer 2027 postings, Nov. 18; 2.30.6)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, gradMonth: 'May', gradYear: '2029', hearAbout: 'LinkedIn' };
  const HSY = ['Before 2021', '2021', '2022', '2023', '2024', '2025', '2026'];
  const GRAD = ["I've already graduated", 'August 2026 - December 2026', 'January 2027 - July 2027', 'August 2027 - December 2027', 'January 2028 - July 2028', 'August 2028 - December 2028', 'January 2029 - July 2029', 'August 2029 - December 2029'];
  const HS_Q = 'When did you graduate from High School?';
  for (const [f, prof, want, by, what] of [
    [{ label: HS_Q, kind: 'select', options: HSY }, { ...tech, highSchoolGradYear: '2025' }, '2025', 'rule:hsDetail', '"When did you graduate from High School?" (IMC) → your high school year'],
    [{ label: HS_Q, kind: 'select', options: HSY }, { ...tech, highSchoolGradYear: '2019' }, 'Before 2021', 'rule:hsDetail', '…2019 → "Before 2021"'],
    [{ label: HS_Q, kind: 'select', options: HSY }, { ...tech, highSchoolGradYear: '', education: [] }, null, 'rule:hsDetail', '…no year in your profile: left for you (it was answered "Yes" as if it asked about a diploma)'],
    [{ label: 'Year of high school graduation', kind: 'select', options: ['2018 or earlier', '2019', '2020', '2021+'] }, { ...tech, highSchoolGradYear: '2018' }, '2018 or earlier', 'rule:hsDetail', '"2018 or earlier" holds 2018'],
    [{ label: 'Year of high school graduation', kind: 'select', options: ['2018 or earlier', '2019', '2020', '2021+'] }, { ...tech, highSchoolGradYear: '2022' }, '2021+', 'rule:hsDetail', '…and "2021+" holds 2022'],
    [{ label: 'When is your anticipated graduation date - please select a Graduation Date range:', kind: 'select', options: GRAD }, tech, 'January 2029 - July 2029', 'rule:gradDate', 'a graduation date range (IMC): May 2029 → "January 2029 - July 2029"'],
    [{ label: 'When is your anticipated graduation date - please select a Graduation Date range:', kind: 'select', options: GRAD }, { ...tech, gradMonth: 'December' }, 'August 2029 - December 2029', 'rule:gradDate', '…December 2029 → "August 2029 - December 2029"'],
    [{ label: 'Do you currently have any offers?', kind: 'select', options: ['Yes', 'No'] }, tech, 'No', 'std:outstanding_offers', '"Do you currently have any offers?" (IMC) → the offers answer (No, for you to confirm)'],
    [{ label: 'How did you hear about CTC?', kind: 'checkbox', options: ['CTC Website', 'Friend', 'GitHub', 'Glassdoor', 'Google', 'Handshake Job Posting', 'LinkedIn Direct Message', 'LinkedIn Job Posting', 'Other'] }, tech, 'LinkedIn Job Posting', 'rule:hearAbout', '"How did you hear about CTC?" with LinkedIn saved: the job posting, not "LinkedIn Direct Message"'],
    [{ label: 'How did you hear about us?', kind: 'select', options: ['LinkedIn', 'Indeed', 'Referral'] }, tech, 'LinkedIn', 'rule:hearAbout', '…and a plain "LinkedIn" option is still LinkedIn']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? null : String(r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && dby === by; if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby})`);
  }
}
{
  // Hudson River Trading's Greenhouse form (Software Engineering Internship, Summer 2027; Nov. 18)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, gradMonth: 'May', gradYear: '2029', gpa: '3.86', gpaScale: '4.0', preferredLocations: ['New York', 'Boston'], highSchool: 'Example Senior High School' };
  const MONTHS = []; for (let y = 2026; y <= 2031; y++) MONTHS.push(`August ${y}`, `February ${y + 1}`);
  const OFFICES = ['Austin', 'Chicago', 'New York', 'London', 'Dublin', 'Singapore'];
  for (const [f, want, by, what] of [
    [{ label: 'Please select your top preferred HRT office location. Return offers will be specific to the office that you complete the internship in, so please only apply if you have a genuine interest in that office as your future home location!', kind: 'select', options: OFFICES }, 'New York', 'rule:preferredLocation', 'a long office question whose first sentence asks for your preferred office → your first preferred city on the list'],
    [{ label: 'Based on your expected graduation date, when is the earliest you are eligible to begin full-time employment (not internship employment) at HRT?', kind: 'select', options: MONTHS }, 'August 2029', 'std:fulltime_start', '"earliest you are eligible to begin full-time employment" → the first date after you graduate (it was read as work authorization)'],
    [{ label: 'Please represent both completed and in-progress university degrees above. Please also write in your high school/secondary school below.', kind: 'text' }, 'Example Senior High School', 'rule:highSchool', '"Please also write in your high school/secondary school below" → the school'],
    [{ label: 'We recognize that the options above may not cover all global grading systems. Please feel free to write in your GPA below without conversion, along with the corresponding scale and any other relevant details.', kind: 'text' }, null, '', 'the optional write-in GPA box is not given "4.0" (the scale alone reads as your GPA)'],
    [{ label: 'Please enter your GPA along with the scale', kind: 'text' }, '3.86/4.0', 'rule:gpa', '…a short "your GPA along with the scale" gets both'],
    [{ label: 'When did you first hear about HRT?', kind: 'select', options: ['Before Middle School', 'Middle School', 'High School', 'University Program', 'Graduate Program', 'I have not heard of HRT before, this application is my first touchpoint'] }, null, '', '"When did you first hear about HRT?" is left for you (not where you heard)']
  ]) {
    const r = pick(f, tech), got = r.pick == null ? null : String(r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  // Tower Research Capital's and Scale AI's Greenhouse forms (Summer 2027 internships; Nov. 18)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, startMonth: 'August', startYear: '2025', gradMonth: 'May', gradYear: '2029', availableStart: 'June 2027', workAuthorized: 'yes', needSponsorship: 'yes' };
  const YN = ['Yes', 'No'];
  for (const [f, prof, want, by, what] of [
    [{ label: 'Start month/year of university and end month/year of university', kind: 'textarea' }, tech, 'August 2025 - May 2029', 'rule:eduSpan', '"Start month/year of university and end month/year of university" in one box → "August 2025 - May 2029" (it got only the end)'],
    [{ label: 'Do you currently have an offer? If so, what is your deadline to make a decision by?', kind: 'text' }, tech, 'No', 'std:outstanding_offers', '"Do you currently have an offer? If so, what is your deadline…?" → No, to check'],
    [{ label: 'Are you an immediate family member of someone holding such a position? An Immediate family member is a parent, sibling, spouse or domestic partner, child, or in-law.', kind: 'select', options: YN }, tech, 'No', 'std:pep_family', '"…an immediate family member of someone holding such a position?" (after the government-official question) → No, to check'],
    [{ label: 'Are you currently authorized to work for all employers in the United States on a full-time basis?', kind: 'select', options: YN }, tech, 'No', 'rule:workAuthorized', '"authorized to work for ALL employers … full-time" on a student visa → No (it got the plain Yes)'],
    [{ label: 'Are you currently authorized to work for all employers in the United States on a full-time basis?', kind: 'select', options: YN }, { ...tech, needSponsorship: 'no', visaType: '', citizenshipStatus: 'U.S. Citizen', usCitizen: 'yes' }, 'Yes', 'rule:workAuthorized', '…and Yes for a citizen'],
    [{ label: 'I confirm my availability for a Summer 2027 (May/June start) Internship', kind: 'select', options: YN }, tech, 'Yes', 'std:summer_confirm', '"I confirm my availability for a Summer 2027 (May/June start) Internship" with a June 2027 start → Yes'],
    [{ label: 'I confirm my availability for a Summer 2027 (May/June start) Internship', kind: 'select', options: YN }, { ...tech, availableStart: 'August 2027' }, 'No', 'std:summer_confirm', '…an August 2027 start → No'],
    [{ label: "I'm a current student aiming to complete my degree in either Fall 2027 or Spring 2028.", kind: 'select', options: YN }, tech, 'No', 'std:grad_terms', '"…complete my degree in either Fall 2027 or Spring 2028" (Yes / No) graduating May 2029 → No (it was read as the degree)'],
    [{ label: "I'm a current student aiming to complete my degree in either Fall 2028 or Spring 2029.", kind: 'select', options: YN }, tech, 'Yes', 'std:grad_terms', '…and Yes when Spring 2029 is named'],
    [{ label: 'Will you be graduating between December 2027 and June 2028?', kind: 'radio', options: YN }, { ...tech, gradMonth: 'February', gradYear: '2028' }, 'Yes', 'std:grad_window', '"graduating between December 2027 and June 2028" for a February 2028 graduate → Yes (the existing graduation-window answer)'],
    [{ label: 'Will you be graduating between December 2027 and June 2028?', kind: 'radio', options: YN }, tech, 'No', 'std:grad_window', '…and No for May 2029'],
    [{ label: 'Are you graduating in December 2028?', kind: 'select', options: YN }, { ...tech, gradMonth: 'December', gradYear: '2028' }, 'Yes', 'std:grad_terms', '"Are you graduating in December 2028?" for a December 2028 graduate → Yes'],
    [{ label: 'Where will you be interning during the summer of 2027? (Company & City) - Please write N/A if you do not have one set.', kind: 'text' }, { ...tech, summerOffer: '' }, null, '', '"Where will you be interning during the summer of 2027? (Company & City)" (Old Mission) is left for you, without your home city or a note that it asks about someone else'],
    [{ label: 'Where will you be interning during the summer of 2027? (Company & City) - Please write N/A if you do not have one set.', kind: 'text' }, { ...tech, targetTerm: 'Summer 2028', summerOffer: 'Duolingo — Software Engineering Thrive Intern, Pittsburgh, Summer 2027' }, 'Duolingo — Software Engineering Thrive Intern, Pittsburgh, Summer 2027', 'std:summer_offer', '…and your Duolingo internship (company and city) once it is in your profile']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? null : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';   // (a typed box takes the first of a list)
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  // Anduril's and Databricks' Greenhouse forms (2027 internships; Nov. 18)
  const { pick } = require('./harness.js'); const U = globalThis.APUtil, O = l => l.map(t => ({ text: t, value: t }));
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, gradMonth: 'May', gradYear: '2029', usCitizen: 'no', citizenshipStatus: 'Non-U.S. Citizen', visaType: 'F-1' };
  const EXPORT = 'EXPORT CONTROLS - This position requires access to information and technology that is subject to U.S. export controls. Your responses to the questions below will be used solely to determine your eligibility under U.S. law to receive information and materials subject to U.S. export controls.';
  const EXP_OPTS = ['A United States citizen or national', 'A person lawfully admitted for permanent residence of the United States (i.e., “Green Card” holder)', 'A person admitted as a refugee to the United States under 8 U.S.C. 1157', 'A person admitted as an asylee to the United States under 8 U.S.C. 1158', 'None of the above'];
  for (const [f, prof, want, by, what] of [
    [{ label: EXPORT, kind: 'select', options: EXP_OPTS }, tech, 'None of the above', 'std:export_status', 'Anduril\'s export-control status on a student visa → "None of the above", to check (its preamble was read as asking for your major: "subject to")'],
    [{ label: EXPORT, kind: 'select', options: EXP_OPTS }, { ...tech, usCitizen: 'yes', citizenshipStatus: 'U.S. Citizen' }, 'A United States citizen or national', 'std:export_status', '…and a U.S. citizen gets the citizen option'],
    [{ label: 'What is your graduation date?', kind: 'select', options: ['Earlier than Fall 2027', 'Fall 2027', 'Spring 2028', 'Later than Summer 2028'] }, tech, 'Later than Summer 2028', 'rule:gradDate', 'Databricks\' "What is your graduation date?" (Earlier than Fall 2027 · … · Later than Summer 2028) for May 2029 → "Later than Summer 2028"'],
    [{ label: 'Expected graduation term', kind: 'select', options: ['Earlier than Spring 2029', 'Spring 2029', 'Later than Spring 2029'] }, tech, 'Spring 2029', 'rule:gradDate', '…and "Spring 2029" itself, not "Earlier than Spring 2029" (which also names the term)'],
    [{ label: 'Expected graduation term', kind: 'select', options: ['Fall 2028', 'Spring 2029', 'Fall 2029'] }, { ...tech, gradMonth: 'December', gradYear: '2028' }, 'Fall 2028', 'rule:gradDate', '…a December 2028 graduate gets "Fall 2028"']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? null : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
  const L = O(['2.4 or below', '2.5 - 2.7 (out of 4.0)', '2.8 - 3.0 (out of 4.0)', '3.1 - 3.3 (out of 4.0)', '3.4 - 3.5 (out of 4.0)', '3.6 or above (out of 4.0)', '80% or above (Canadian Institutions)', '59% or below (Canadian Institutions)']);
  const a = (U.gpaBucket(L, '3.86') || {}).text, b = (U.gpaBucket(L, '3.45') || {}).text, c = (U.gpaBucket(L, '2.3') || {}).text;
  const ok = a === '3.6 or above (out of 4.0)' && b === '3.4 - 3.5 (out of 4.0)' && c === '2.4 or below'; if (!ok) fail++;
  console.log(`${ok ? '✓' : '✗'} GPA ranges that end in "(out of 4.0)" (Databricks): 3.86 → ${a}, 3.45 → ${b}, 2.3 → ${c} (the percent options are another scale)`);
}
{
  // DRW's and Pinterest's Greenhouse forms (2027 internships; Nov. 18)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, firstName: 'Jordan', lastName: 'Ellis-Marlowe', preferredName: 'Jo', gradMonth: 'May', gradYear: '2029', availableStart: 'June 2027', visaType: 'F-1', needSponsorship: 'yes', workAuthorized: 'yes', educationLevel: "Bachelor's", major: 'Computer Science and Economics' };
  const YN = ['Yes', 'No'];
  for (const [f, prof, want, by, what] of [
    [{ label: 'Legal First Name (if different from preferred name)', kind: 'textarea' }, tech, 'Jordan', 'rule:firstName', '"Legal First Name (if different from preferred name)" → your legal first name (it got your preferred name)'],
    [{ label: 'Legal Last Name (if different from preferred name)', kind: 'textarea' }, tech, 'Ellis-Marlowe', 'rule:lastName', '"Legal Last Name (if different from preferred name)" → your last name (it got "Jo")'],
    [{ label: 'Please confirm when you will complete your university studies.', kind: 'select', options: ['Prior to December 2026', 'December 2026 - August 2027', 'December 2027 - August 2028', 'December 2028 - August 2029', 'After August 2029'] }, tech, 'December 2028 - August 2029', 'rule:gradDate', '"Please confirm when you will complete your university studies." (DRW) → the range holding May 2029 (it got your university)'],
    [{ label: 'Will you now or in the future require sponsorship for employment visa status (e.g. H-1B visa status)? If yes, please explain.', kind: 'text' }, tech, 'Yes. F-1 student visa — CPT work authorization for the internship; OPT / STEM OPT after graduation, H-1B sponsorship in the future.', 'std:sponsor_now', '"…require sponsorship…? If yes, please explain." in a box → Yes, and why'],
    [{ label: 'If you do require employee sponsorship or assistance for work authorization, please list the type of support you may require.', kind: 'textarea' }, tech, 'F-1 student visa — CPT work authorization for the internship; OPT / STEM OPT after graduation, H-1B sponsorship in the future.', 'std:visa_type', '"…please list the type of support you may require" (Pinterest) → the kind of support, not "Yes"'],
    [{ label: 'If you need sponsorship, please indicate what type of sponsorship you will require.', kind: 'select', options: ['H-1B VISA', 'STEM-OPT', 'TN Visa', 'Other'] }, tech, null, '', '…the same over H-1B · STEM-OPT · TN · Other (Neighbor) stays yours to pick'],
    [{ label: 'The start date for this role falls in 2027. Are you able to start between January 2027 and September 2027?', kind: 'select', options: YN }, tech, 'Yes', 'std:start_between', '"Are you able to start between January 2027 and September 2027?" with a June 2027 start → Yes'],
    [{ label: 'The start date for this role falls in 2027. Are you able to start between January 2027 and May 2027?', kind: 'select', options: YN }, tech, 'No', 'std:start_between', '…and No when the window closes in May'],
    [{ label: 'By June 2029, will you obtain a Bachelor’s Degree in Computer Science or a related field at an accredited four year institution?', kind: 'select', options: YN }, tech, 'Yes', 'std:grad_by', '"By June 2029, will you obtain a Bachelor\'s Degree in Computer Science or a related field?" (May 2029, CS and Economics) → Yes'],
    [{ label: 'By June 2029, will you obtain a Bachelor’s Degree in Computer Science or a related field at an accredited four year institution?', kind: 'select', options: YN }, { ...tech, major: 'History', majorOptions: undefined }, null, '', '…a history major is left to answer it'],
    [{ label: 'By December 2028, will you complete your Bachelor’s degree?', kind: 'select', options: YN }, tech, 'No', 'std:grad_by', '"By December 2028, will you complete your Bachelor\'s degree?" graduating May 2029 → No'],
    [{ label: "Are you currently pursuing a Bachelor's or Master's degree?", kind: 'select', options: ["Bachelor's", "Master's"] }, tech, "Bachelor's", 'rule:currentlyEnrolled', '"Are you currently pursuing a Bachelor\'s or Master\'s degree?" over the two degrees → Bachelor\'s (it answered "yes")']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? null : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  // Lyft's and Squarepoint's Greenhouse forms (Summer 2027 internships; Nov. 19)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, city: 'Cambridge', state: 'Massachusetts', country: 'United States', gradMonth: 'May', gradYear: '2029', availableStart: 'June 2027', weeksAvailable: '12', relocate: 'yes', visaType: 'F-1', usCitizen: 'no', citizenshipStatus: 'Non-U.S. Citizen', gpa: '3.86', gpaScale: '4.0' };
  const YN = ['Yes', 'No'], RELOC = ['I am willing to relocate before starting employment.', 'I am not willing to relocate before starting employment.', 'I already reside near a Lyft office and I am able to work at a Lyft On-site Office.'];
  for (const [f, prof, want, by, what] of [
    [{ label: 'What is your anticipated graduation month and year?', kind: 'select', options: ['December 2027', 'Summer 2028', 'Other'] }, tech, 'Other', 'rule:gradDate', 'Lyft\'s "anticipated graduation month and year" (December 2027 · Summer 2028 · Other) for May 2029 → Other'],
    [{ label: 'Please enter your relevant employment and military service above using the + Add Another Employment link.', kind: 'select', options: ['Thank you'] }, tech, 'Thank you', 'std:instruction_ack', 'an instruction over one option, "Thank you" → Thank you (it was read as your website, then as the veteran question)'],
    [{ label: 'Can you perform these essential functions of the job with reasonable accommodation?', kind: 'select', options: YN }, tech, 'Yes', 'std:essential_functions', '"Can you perform these essential functions of the job with reasonable accommodation?" → Yes'],
    [{ label: 'Please describe any need for a reasonable accommodation for this hiring process (no documentation required).', kind: 'text' }, tech, 'None', 'std:accommodation', '"Please describe any need for a reasonable accommodation…" in a box → None (not "No")'],
    [{ label: 'Have you been employed by Lyft, or any subsidiary, affiliate, or business unit of Lyft, in the past (whether on a full-time or part-time basis)?', kind: 'select', options: YN }, tech, 'No', 'std:prev_employed', '"…any subsidiary, affiliate, or business unit of Lyft…?" → No (it got your address line 2)'],
    [{ label: 'This position is based in New York, New York. Do you currently reside in commutable proximity to a Lyft Office?', kind: 'select', options: RELOC }, tech, 'I am willing to relocate before starting employment.', 'std:commute_relocate', 'Lyft\'s New York office question from Cambridge, open to relocating → "I am willing to relocate before starting employment."'],
    [{ label: 'This position is based in Boston, Massachusetts. Do you currently reside in commutable proximity to a Lyft Office?', kind: 'select', options: RELOC }, { ...tech, city: 'Boston' }, RELOC[2], 'std:commute_relocate', '…and "I already reside near a Lyft office" when you live in that city'],
    [{ label: 'Are you currently attending a university in Canada?', kind: 'select', options: YN }, tech, 'No', 'rule:currentlyEnrolled', '"Are you currently attending a university in Canada?" from a U.S. school → No (it got Yes)'],
    [{ label: 'Are you currently attending a university in the United States?', kind: 'select', options: YN }, tech, 'Yes', 'rule:currentlyEnrolled', '…and Yes for the United States'],
    [{ label: 'Please select your immigration status (Singapore and Hong Kong Applicants only)', kind: 'select', options: ['Singapore Citizen', 'Singapore Permanent Resident', 'Hong Kong Citizen', 'Hong Kong Permanent Resident', 'Foreigner', 'N/A'] }, tech, 'N/A', 'std:others_only', '"(Singapore and Hong Kong Applicants only)" when you live in the U.S. → N/A'],
    [{ label: 'Do you currently hold a student visa which will allow you to work in the country you are applying for?', kind: 'select', options: ['Yes', 'No', 'N/A'] }, tech, 'Yes', 'std:student_visa_work', '"Do you currently hold a student visa which will allow you to work…?" on F-1 → Yes, to check'],
    [{ label: 'Please indicate your Grade Point Average (GPA) or equivalent obtained. Also, indicate the highest possible GPA/ equivalent (i.e. the scale)', kind: 'text' }, tech, '3.86/4.0', 'rule:gpa', '"…your GPA… Also, indicate the highest possible GPA (i.e. the scale)" → 3.86/4.0 (it got "4.0", which reads as your GPA)'],
    [{ label: 'Please indicate your preferred internship duration', kind: 'select', options: ['3 months', '4 months', '5 months', '6 months', '6+ months'] }, tech, '3 months', 'std:weeks', 'internship duration in months from your 12 weeks → 3 months'],
    [{ label: 'When will you be available to start a permanent, full-time role?', kind: 'text' }, tech, 'June 2029', 'rule:availableStart', '"When will you be available to start a permanent, full-time role?" → June 2029, after you graduate (it got your internship start)'],
    [{ label: 'Please select the region you are currently located in', kind: 'select', options: ['AMER', 'APAC', 'EMEA'] }, tech, 'AMER', 'std:world_region', '"Please select the region you are currently located in" (AMER · APAC · EMEA) from the U.S. → AMER'],
    [{ label: 'Do you have any other expected or pending offers? Please provide details of any deadlines.', kind: 'text' }, tech, 'No', 'std:outstanding_offers', '"Do you have any other expected or pending offers?" → No, to check']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? null : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  // Belvedere's, Shield AI's and SEP's Lever forms (Summer 2027 internships; Nov. 19)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, startMonth: 'August', startYear: '2025', gradMonth: 'May', gradYear: '2029', visaType: 'F-1', needSponsorship: 'yes', usCitizen: 'no', citizenshipStatus: 'Non-U.S. Citizen', educationCompleted: 'Some College', major: 'Computer Science and Economics', minor: '' };
  const SEASONS = ['Spring 2022', 'Fall 2022', 'Spring 2023', 'Fall 2023', 'Spring 2024', 'Fall 2024', 'Spring 2025', 'Fall 2025', 'Spring 2026', 'Fall 2026'];
  for (const [f, prof, want, by, what] of [
    [{ label: 'If yes, what type of sponsorship will you require? (Ex. F-1, H1-B, OPT, etc.)', kind: 'text' }, tech, 'F-1 student visa — CPT work authorization for the internship; OPT / STEM OPT after graduation, H-1B sponsorship in the future.', 'std:visa_type', '"If yes, what type of sponsorship will you require? (Ex. F-1, H1-B, OPT…)" → your visa in a sentence (it got "Yes")'],
    [{ label: 'School Major', kind: 'text' }, tech, 'Computer Science and Economics', 'rule:major', '"School Major" → your major (it got your school)'],
    [{ label: 'School Minor', kind: 'text' }, tech, null, 'rule:minor', '"School Minor" with no minor saved → left (it got your school)'],
    [{ label: 'Start Date at Current School', kind: 'select', options: SEASONS }, tech, 'Fall 2025', 'rule:eduStart', '"Start Date at Current School" over terms, started August 2025 → Fall 2025'],
    [{ label: 'Do you currently have pending offers from other employers?', kind: 'radio', options: ['Yes', 'No', 'N/A'] }, tech, 'No', 'std:outstanding_offers', '"Do you currently have pending offers from other employers?" → No, to check'],
    [{ label: 'If yes, please tell us the name of the employer and the offer deadline below.', kind: 'text' }, tech, null, 'std:outstanding_offers', '"…the name of the employer and the offer deadline" is not your current employer — and an "If yes" box is left empty (the page skips it after a No above)'],
    [{ label: 'Export control: are you any of the following?', kind: 'radio', options: ['A United States Citizen', 'A lawful permanent resident of the United States (i.e. Greencard holder)', 'A protected individual', 'Other'] }, tech, 'Other', 'std:export_status', 'Shield AI\'s export-control list on a student visa → Other, to check'],
    [{ label: 'Are there any reasons why you would not be able to fully contribute in support of the U.S. military and allied forces?', kind: 'radio', options: ['Yes', 'No', 'Other'] }, tech, null, '', '"…fully contribute in support of the U.S. military" is yours to answer (it was read as the veteran question)'],
    [{ label: 'Optional comments on GPA', kind: 'textarea' }, tech, null, '', '"Optional comments on GPA" stays empty (it got your GPA)'],
    [{ label: 'When did you begin your current degree program? (MM/YYYY)', kind: 'text' }, tech, '08/2025', 'rule:eduStart', '"When did you begin your current degree program? (MM/YYYY)" → 08/2025 (it got your degree)'],
    [{ label: 'When do you expect to complete your current degree program? (MM/YYYY)', kind: 'text' }, tech, '05/2029', 'rule:gradDate', '"When do you expect to complete your current degree program? (MM/YYYY)" → 05/2029 (it got your degree)'],
    [{ label: 'Which degrees have you already completed? (select all that apply)', kind: 'checkbox', options: ['I have not yet completed a degree', 'Associate degree', "Bachelor's degree", "Master's degree", 'PhD or other doctoral degree', 'Other'] }, tech, 'I have not yet completed a degree', 'std:degrees_completed', '"Which degrees have you already completed? (select all that apply)" while studying → "I have not yet completed a degree" (it was read as "previously applied")'],
    [{ label: 'If you are accepted for this in-person position, what city will you be working from?', kind: 'text' }, tech, null, 'std:work_city', '"…what city will you be working from?" is the posting\'s office, not your preferred cities (none on this page)']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? null : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  // QuantCo's, CFS's, WisdomTree's, Waymo's and Databricks' forms (Nov. 19)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, city: 'Cambridge', state: 'Massachusetts', country: 'United States', citizenshipCountry: 'Ghana', usCitizen: 'no', visaType: 'F-1', needSponsorship: 'yes', workAuthorized: 'yes', availableStart: 'June 2027', weeksAvailable: '12', gradMonth: 'May', gradYear: '2029', educationLevel: "Bachelor's", school: 'Harvard University' };
  const YN = ['Yes', 'No'];
  for (const [f, prof, want, by, what] of [
    [{ label: 'Are you a citizen of a country in the EU/EFTA?', kind: 'radio', options: YN }, tech, 'No', 'rule:citizenship', '"Are you a citizen of a country in the EU/EFTA?" as a citizen of Ghana → No (it got "Ghana")'],
    [{ label: 'Are you a citizen of a country in the EU/EFTA?', kind: 'radio', options: YN }, { ...tech, citizenshipCountry: 'Norway' }, 'Yes', 'rule:citizenship', '…and Yes for Norway (EFTA)'],
    [{ label: 'When would you like to intern with us?', kind: 'radio', options: ['Summer', 'Off-cycle (e.g. during spring or fall)', 'Open to either Summer or Off-cycle'] }, tech, 'Summer', 'std:intern_season', '"When would you like to intern with us?" with a June start → Summer, to check (it was read as "worked here before")'],
    [{ label: 'If offered a position at CFS, will you be able to start within 3 weeks?', kind: 'radio', options: ['yes', 'no'] }, tech, 'no', 'std:start_within', '"…able to start within 3 weeks?" with a June 2027 start → no, to check'],
    [{ label: 'Please list specific dates of internship availability- Include start date and end date.', kind: 'text' }, tech, 'June 2027 - August 2027', 'rule:availDates', '"Please list specific dates of internship availability" → June 2027 - August 2027 (it got your graduation date)'],
    [{ label: 'Are you interested in an Intern position (3 months) or a Co-op position (4 or 6 months)', kind: 'radio', options: ['Intern', 'Co-op', 'Either'] }, tech, 'Intern', 'std:intern_or_coop', '"Intern position (3 months) or a Co-op position (4 or 6 months)?" with 12 weeks → Intern, to check'],
    [{ label: 'Please list the school or university you will be enrolled in during the internship or co-op?', kind: 'text' }, tech, 'Harvard University', 'rule:school', '"Please list the school or university you will be enrolled in…" → your school (it got "Yes")'],
    [{ label: 'What is your location?', kind: 'select', options: ['Afghanistan', 'Albania', 'Ghana', 'United Kingdom', 'United States'] }, tech, 'United States', 'rule:location', '"What is your location?" over countries → United States (it got your preferred cities)'],
    [{ label: 'Do you require work authorization?', kind: 'select', options: ['Yes', 'No', 'Unknown'] }, tech, 'Yes', 'std:sponsor_now', 'Waymo\'s "Do you require work authorization?" on F-1 → Yes, as the sponsorship question'],
    [{ label: 'Do you require work authorization?', kind: 'select', options: ['Yes', 'No', 'Unknown'] }, { ...tech, usCitizen: 'yes', needSponsorship: 'no', visaType: '', citizenshipStatus: 'U.S. Citizen' }, 'No', 'std:sponsor_now', '…and No for a citizen (it got "Yes" from "are you authorized")'],
    [{ label: 'If yes, what kind? (If you do not require work authorization sponsorship please select Not Applicable.)', kind: 'select', options: ['CPT', 'OPT', 'TN (Applicable for citizens of Canada or Mexico)', 'J-1', 'Other', "I don't know", 'Not applicable'] }, tech, 'CPT', 'std:auth_kind', '"If yes, what kind?" (CPT · OPT · TN · J-1 …) while studying on F-1 → CPT, to check'],
    [{ label: 'Are you a current or former Alphabet employee, intern, vendor, contractor, or temp (including Google and other Alphabet companies)?', kind: 'select', options: ['Current Alphabet Employee or Intern', 'Former Alphabet Employee or Intern', 'Current or Former member of Alphabet extended workforce', 'Never worked at Alphabet'] }, tech, 'Never worked at Alphabet', 'std:never_employed', '"…current or former Alphabet employee…?" → Never worked at Alphabet, to check'],
    [{ label: 'Please provide the state/region in which you currently reside.', kind: 'select', options: ['New York', 'Illinois', 'Another State in the US', 'APAC', 'EMEA', 'Other'] }, tech, 'Another State in the US', 'std:world_region', '"…the state/region in which you currently reside" (New York · Illinois · Another State in the US · APAC · EMEA) from Massachusetts → Another State in the US'],
    [{ label: 'Please provide the state/region in which you currently reside.', kind: 'select', options: ['New York', 'Illinois', 'Another State in the US', 'APAC', 'EMEA', 'Other'] }, { ...tech, state: 'New York' }, 'New York', 'std:world_region', '…and New York from New York'],
    [{ label: 'Are you currently enrolled in an accredited program pursuing one of the following degrees?', kind: 'select', options: ["Master's Degree (e.g., MA, MS, MBA)", 'Doctoral Degree (e.g., PhD, EdD, Professional Doctorate)', "I am not currently enrolled in a Master's or Doctoral program", 'Other'] }, tech, "I am not currently enrolled in a Master's or Doctoral program", 'rule:currentlyEnrolled', 'Databricks\' graduate-program list for a bachelor\'s student → "I am not currently enrolled in a Master\'s or Doctoral program"']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? null : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  // Wintermute's Lever form (Nov. 19)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, gradMonth: 'May', gradYear: '2029', availableStart: 'June 2027' };
  const r = pick({ label: 'What is your notice period? (if you are still in education, please write when you are available to start a full-time role)', kind: 'text' }, tech), got = r.pick == null ? null : String(Array.isArray(r.pick) ? r.pick[0] : r.pick);
  const ok = got === 'June 2029, after I graduate in May 2029' && r.d && r.d.by === 'std:notice_student'; if (!ok) fail++;
  console.log(`${ok ? '✓' : '✗'} "What is your notice period? (if you are still in education, … when you are available to start a full-time role)" → ${got} (it got your internship start)`);
}
{
  // Flow Traders' and DV Trading's Greenhouse forms (Summer 2027; Nov. 19)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, gradMonth: 'May', gradYear: '2029', workAuthorized: 'yes', needSponsorship: 'yes', visaType: 'F-1', usCitizen: 'no', major: 'Computer Science and Economics', majorOptions: ['Computer Science and Economics', 'Computer Science', 'Economics'] };
  const AUTH = ['Yes, I am authorized to work in this country for any employer', 'No, I am not authorized to work in this country for any employer', 'I am authorized to work in this country for my present employer only'];
  for (const [f, prof, want, by, what] of [
    [{ label: 'Are you legally authorized to work in the country where this role is based?', kind: 'select', options: AUTH }, tech, AUTH[1], 'rule:workAuthorized', 'DV Trading\'s "…authorized to work … for any employer" options on a student visa → the No (it got the "any employer" Yes)'],
    [{ label: 'Are you legally authorized to work in the country where this role is based?', kind: 'select', options: AUTH }, { ...tech, needSponsorship: 'no', visaType: '', usCitizen: 'yes', citizenshipStatus: 'U.S. Citizen' }, AUTH[0], 'rule:workAuthorized', '…and the Yes for a citizen'],
    [{ label: 'May 2029', kind: 'checkbox', question: 'When is your expected graduation date?' }, tech, 'May 2029', 'rule:gradDate', 'one box ("May 2029") of Flow Traders\' graduation-date tick boxes is answered by the group\'s question'],
    [{ label: 'Computer Science', kind: 'checkbox', question: 'Undergrad Discipline(s)' }, tech, 'Computer Science and Economics', 'rule:major', '…and a box of "Undergrad Discipline(s)" by your majors'],
    [{ label: 'LinkedIn', kind: 'checkbox', question: 'How did you hear about us?' }, tech, 'LinkedIn', 'std:how_hear', '…while a "LinkedIn" box under "How did you hear about us?" is still the how-did-you-hear answer, never your LinkedIn URL'],
    [{ label: 'Do you have relevant internship experience at a proprietary trading firm?', kind: 'select', options: ['Yes', 'No'] }, { ...tech, experiences: [{ company: 'The AI Lab', title: 'Go-to-Market Intern' }] }, 'No', 'std:internships_hf', '"Do you have relevant internship experience at a proprietary trading firm?" with no trading internship → No, to check'],
    [{ label: 'Do you have relevant internship experience at a proprietary trading firm?', kind: 'select', options: ['Yes', 'No'] }, { ...tech, experiences: [{ company: 'Jane Street', title: 'Trading Intern' }] }, 'Yes', 'std:internships_hf', '…and Yes after a Jane Street internship']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? (r.d && r.d.value != null && f.kind === 'checkbox' ? String(Array.isArray(r.d.value) ? r.d.value[0] : r.d.value) : null) : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  // Holthouse's Lever form (M&A Advisory Internship, Summer 2027; Nov. 19)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, firstName: 'Jordan', lastName: 'Ellis-Marlowe', preferredName: 'Jo', email: 'jo@harvard.example.edu', personalEmail: '', address1: '12 Example Street', address2: 'Room 204', city: 'Cambridge', state: 'MA', zip: '02138' };
  for (const [f, prof, want, by, what] of [
    [{ label: 'What is your Legal First and Last Name?', kind: 'text' }, tech, 'Jordan Ellis-Marlowe', 'rule:fullName', '"What is your Legal First and Last Name?" → your full name (it got your last name)'],
    [{ label: 'What is your Preferred First Name and Last Name?', kind: 'text' }, tech, 'Jo Ellis-Marlowe', 'rule:preferredName', '"What is your Preferred First Name and Last Name?" → Jo Ellis-Marlowe'],
    [{ label: 'What is your permanent address? Please list your full address including apartment number, city, state, and zip code.', kind: 'text' }, tech, null, 'rule:fullAddress', '"What is your permanent address?…" is left for you (it got "Room 204")'],
    [{ label: 'Please list your full mailing address including city, state, and zip code.', kind: 'text' }, tech, '12 Example Street, Room 204, Cambridge, MA 02138', 'rule:fullAddress', '…while "your full mailing address including city, state and zip" gets all of it'],
    [{ label: 'What is your permanent address? Please list your full address including apartment number, city, state, and zip code.', kind: 'text' }, { ...tech, permanentAddress: '12 Example Road, Kumasi, Ghana' }, '12 Example Road, Kumasi, Ghana', 'rule:fullAddress', '…and a permanent address saved in Settings is used for it'],
    [{ label: 'What is your permanent e-mail address? Please list a non-school (.edu) e-mail address.', kind: 'text' }, tech, null, 'rule:email', '"Please list a non-school (.edu) e-mail address" with only a .edu address saved → left for you (it got the .edu)'],
    [{ label: 'What is your permanent e-mail address? Please list a non-school (.edu) e-mail address.', kind: 'text' }, { ...tech, personalEmail: 'jo.example@example.com' }, 'jo.example@example.com', 'rule:email', '…and your personal address when you have one'],
    [{ label: 'If yes, state names and relationships.', kind: 'text' }, tech, null, '', '"If yes, state names and relationships." is not your state'],
    [{ label: 'How Did You Hear About This Position?', kind: 'select', options: ['Online Platforms such as LinkedIn', 'Bessemer Info Session', 'Referral or personal network', 'Google', 'Bessemer Website'] }, { ...tech, hearAbout: 'LinkedIn' }, 'Online Platforms such as LinkedIn', 'rule:hearAbout', 'Bessemer\'s "How Did You Hear…?" with LinkedIn saved → "Online Platforms such as LinkedIn"']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? null : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  // Match Group's and Immuta's Lever forms (Nov. 19)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js')); const tech = { ...seed.profiles.common, ...seed.profiles.tech, educationLevel: "Bachelor's", educationCompleted: 'Some College', degree: 'Bachelor of Arts', visaType: 'F-1', needSponsorship: 'yes' };
  for (const [f, prof, want, by, what] of [
    [{ label: "Level of education completed once you've graduated?", kind: 'select', options: ['High School or GED', 'Bachelor', 'Masters', 'MBA', 'Doctorate'] }, tech, 'Bachelor', 'rule:degree', '"Level of education completed once you\'ve graduated?" → Bachelor, the degree you are earning (it got "High School or GED")'],
    [{ label: 'Highest level of education completed', kind: 'select', options: ['High School or GED', 'Some College', 'Bachelor', 'Masters'] }, tech, 'Some College', 'std:edu_completed', '…while "Highest level of education completed" is still what you have finished'],
    [{ label: 'Optional: If you answered Yes or Unsure, can you provide further details about the sponsorship or work authorization support you may need in order to work for Immuta?', kind: 'textarea' }, tech, 'F-1 student visa — CPT work authorization for the internship; OPT / STEM OPT after graduation, H-1B sponsorship in the future.', 'std:visa_type', 'Immuta\'s "…further details about the sponsorship or work authorization support you may need" → your visa in a sentence']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? null : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  // Hermeus's and Kepler's Lever forms (Nov. 19)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js'));
  const EX = [{ title: 'Go-to-Market Intern', company: 'The AI Lab', start: 'Oct 2026', end: 'Dec 2099' }, { title: 'Software Engineering Intern', company: 'TechHive', start: 'May 2025', end: 'Jul 2025' }, { title: 'Course Assistant', company: 'Harvard University', start: 'Sep 2026', end: 'Dec 2026' }];
  const tech = { ...seed.profiles.common, ...seed.profiles.tech, experiences: EX, gradYear: '2029', gradMonth: 'May', weeksAvailable: '12', country: 'United States', usCitizen: 'no', citizenshipStatus: 'Non-U.S. Citizen' };
  const YN = ['Yes', 'No'];
  for (const [f, prof, want, by, what] of [
    [{ label: 'Have you completed at least one previous internship? Please provide details.', kind: 'text' }, tech, 'Yes. Software Engineering Intern at TechHive (May 2025 – Jul 2025).', 'std:had_internship', '"Have you completed at least one previous internship? Please provide details." → Yes, with the internships that have ended (it got "No", as if it asked about this company)'],
    [{ label: 'Have you completed at least one previous internship?', kind: 'radio', options: YN }, tech, 'Yes', 'std:had_internship', '…and Yes over Yes / No'],
    [{ label: 'Have you completed your junior year of study (i.e., are you entering your senior year) or are you a graduate student?', kind: 'radio', options: YN }, tech, 'No', 'std:completed_year', '"Have you completed your junior year…?" as a sophomore (class of 2029) → No'],
    [{ label: 'This position will have access to export-controlled information. Please identify your status.', kind: 'select', options: ['U.S. person', 'Foreign person'] }, tech, 'Foreign person', 'std:export_status', 'export control as "U.S. person · Foreign person" on a student visa → Foreign person, to check'],
    [{ label: 'Will you be enrolled as a student at a Canadian post-secondary institution for the duration of your internship?', kind: 'radio', options: YN }, tech, 'No', 'std:enrolled_country', '"…enrolled as a student at a Canadian post-secondary institution…?" from a U.S. school → No'],
    [{ label: 'Will you be returning to your studies after the internship?', kind: 'radio', options: YN }, tech, 'Yes', 'std:currently_enrolled', '"Will you be returning to your studies after the internship?" → Yes'],
    [{ label: 'Please confirm your availability for a 4-month internship.', kind: 'radio', options: ['I am available for 4 months beginning in the indicated start date.', 'I am NOT available for 4 months.'] }, tech, 'I am NOT available for 4 months.', 'std:n_month_availability', '"Please confirm your availability for a 4-month internship." with 12 weeks → "I am NOT available for 4 months." (it said available)'],
    [{ label: 'Please confirm your availability for a 3-month internship.', kind: 'radio', options: ['I am available for 3 months.', 'I am NOT available for 3 months.'] }, tech, 'I am available for 3 months.', 'std:n_month_availability', '…and available for 3 months']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? null : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  // DoorDash's and Klaviyo's Greenhouse forms (Summer 2027; Nov. 19)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js'));
  const EX = [{ title: 'Go-to-Market Intern', company: 'The AI Lab', start: 'Oct 2026', end: 'Dec 2099' }, { title: 'Software Engineering Intern', company: 'TechHive', start: 'May 2025', end: 'Jul 2025' }, { title: 'Data Entry Intern', company: 'Shepherd\'s Rod Foundation', start: 'Oct 2023', end: 'Jan 2024' }];
  const tech = { ...seed.profiles.common, ...seed.profiles.tech, experiences: EX, gradYear: '2029', gradMonth: 'May', gpa: '3.86' };
  for (const [f, prof, want, by, what] of [
    [{ label: 'How many prior internship(s) and/or co-op(s) have you completed in software engineering, AI, machine learning or related fields?', kind: 'select', options: ['None', '1', '2', '3', '3+'] }, tech, '1', 'rule:internshipCount', 'Klaviyo\'s "How many prior internships… completed in software engineering, AI, machine learning or related fields?" → 1 (it counted all 3, the current one and data entry included)'],
    [{ label: 'How many internships have you had?', kind: 'select', options: ['0', '1', '2', '3+'] }, tech, '3+', 'rule:internshipCount', '…while "How many internships have you had?" still counts them all'],
    [{ label: 'Have you worked at DoorDash?', kind: 'select', options: ['I am a previous employee', 'I am a previous contractor', 'I am a current DoorDash employee', 'I have not worked at DoorDash'] }, tech, 'I have not worked at DoorDash', 'std:never_employed', '"Have you worked at DoorDash?" → "I have not worked at DoorDash", to check'],
    [{ label: 'Please select and confirm your anticipated graduation date (Please note you must be currently enrolled in a program).', kind: 'select', options: ['Before September 2026', 'September 2026 - November 2027', 'December 2027 - August 2028', 'September 2028 or later'] }, tech, 'September 2028 or later', 'rule:gradDate', 'DoorDash\'s graduation ranges for May 2029 → "September 2028 or later" (it was read as "are you enrolled")'],
    [{ label: 'September 2028 or later', kind: 'checkbox', question: 'Please select and confirm your anticipated graduation date (Please note you must be currently enrolled in a program).' }, tech, 'September 2028 or later', 'rule:gradDate', '…and as tick boxes, the box that holds May 2029 is the one ticked'],
    [{ label: '3.75 - 4.00', kind: 'checkbox', question: 'Please indicate your most recent GPA' }, tech, '3.75 - 4.00', 'rule:gpa', 'GPA ranges as tick boxes: the box that holds 3.86'],
    [{ label: 'Have you previously completed at least 1 internship or have relevant full-time experience?', kind: 'select', options: ['Yes', 'No'] }, tech, 'Yes', 'std:had_internship', '"Have you previously completed at least 1 internship…?" → Yes']
  ]) {
    const r = pick(f, prof), got = r.pick == null ? (r.d && r.d.value != null && f.kind === 'checkbox' ? String(Array.isArray(r.d.value) ? r.d.value[0] : r.d.value) : null) : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  // PDT, Solomon Partners, Verkada, Affirm, Robinhood and MongoDB Greenhouse forms (Nov. 20, 2026)
  const { pick } = require('./harness.js');
  const seed = require(require('./seedpath.js'));
  const EX = [{ title: 'Go-to-Market Intern', company: 'The AI Lab', start: 'Oct 2026', end: 'Dec 2099' }, { title: 'Course Assistant, MATH 1B', company: 'Harvard University, Department of Mathematics', start: 'Sep 2026', end: 'Dec 2026', bullets: 'Run weekly problem sessions and office hours on integration, series, and differential equations; grade problem sets.' }, { title: 'Software Engineering Intern', company: 'TechHive', start: 'May 2025', end: 'Jul 2025' }];
  const tech = { ...seed.profiles.common, ...seed.profiles.tech, experiences: EX, gradYear: '2029', gradMonth: 'May', preferredLocations: ['New York', 'Boston'], targetTerm: 'Summer 2028', availableStart: 'June 2028' };
  const notTa = { ...tech, experiences: EX.filter(e => !/assistant/i.test(e.title)) };
  const y27 = { ...tech, targetTerm: 'Summer 2027', availableStart: 'June 2027' };
  const offer27 = { ...tech, summerOffer: 'Duolingo — Software Engineering Thrive Intern, Summer 2027' };
  const YN = ['Yes', 'No'];
  for (const [f, prof, want, by, what] of [
    [{ label: 'Are you aware of any convictions or charges that may surface during the background check?', kind: 'select', options: ['Yes', 'No', 'Unsure'] }, tech, null, 'std:criminal', '"…convictions or charges that may surface during the background check?" is left for you (it was answered Yes as background-check consent)'],
    [{ label: 'Are you currently or have you been in the past three years, a Government Official* or employed by a financial regulator?', kind: 'select', options: YN }, tech, 'No', 'std:gov_official', 'a government-official question with "employed by a financial regulator" is not "worked here before"'],
    [{ label: 'Are you currently subject to a confidentiality agreement or any other restrictions that would prevent or limit you from performing your duties or require recusal?', kind: 'select', options: YN }, tech, 'No', 'std:noncompete', 'an agreement that would limit performing your duties → No, like a non-compete'],
    [{ label: 'Have you tutored or TA\'d for any classes?', kind: 'select', options: YN }, tech, 'Yes', 'std:tutored_ta', '"Have you tutored or TA\'d…?" → Yes with a Course Assistant job'],
    [{ label: 'Have you tutored or TA\'d for any classes?', kind: 'select', options: YN }, notTa, null, 'std:tutored_ta', '…and left for you without one'],
    [{ label: 'If yes, please list what courses or subject areas you tutored/TA\'d for', kind: 'textarea' }, tech, 'MATH 1B (Course Assistant, Harvard University, Sep 2026 – Dec 2026): integration, series, and differential equations', 'std:ta_courses', 'the courses you TA\'d — never your major'],
    [{ label: 'If you have any time constraints or competing offer deadlines you\'d like to make us aware of, please list them here.', kind: 'textarea' }, tech, 'None at this time.', 'std:outstanding_offers', '"…competing offer deadlines…, please list them here" in a box → a sentence, not "No"'],
    [{ label: 'How did you first learn about Affirm as an employer?', kind: 'select', options: ['Affirm blog', 'Glassdoor', 'LinkedIn', 'Other'] }, tech, 'LinkedIn', 'rule:hearAbout', '"How did you first learn about Affirm as an employer?" is how you heard, not your current employer'],
    [{ label: 'Have you previously been employed at Affirm for any length of time?', kind: 'select', options: ['I have not previously been employed at Affirm', 'I have been employed at Affirm as a full-time employee', 'I have been employed at Affirm as an intern'] }, tech, 'I have not previously been employed at Affirm', 'std:never_employed', '"I have not previously been employed at Affirm"'],
    [{ label: 'Have you ever worked for Robinhood as an employee, intern or contractor?', kind: 'select', options: ['I currently work at Robinhood as a full-time employee or intern', 'I have previously worked at Robinhood as a full-time employee or intern (Hoodie Alumni)', 'I have never worked at Robinhood'] }, tech, 'I have never worked at Robinhood', 'std:never_employed', '"I have never worked at Robinhood" beside "currently" / "previously" choices'],
    [{ label: 'Do you prefer a winter or summer internship?', kind: 'select', options: ['Winter 2028', 'Summer 2028'] }, tech, 'Summer 2028', 'std:intern_season', '"Do you prefer a winter or summer internship?" → summer'],
    [{ label: 'New York, NY', kind: 'checkbox', question: 'Which of the following locations are you open to living and working in Summer 2028?' }, tech, 'New York', 'std:office_pref', '"Which of the following locations are you open to living and working in…?" → your preferred locations'],
    [{ label: 'Other Links', kind: 'textarea' }, tech, 'https://jordan-ellis-marlowe.github.io/projects/', 'rule:website', '"Other Links" → your website'],
    // Five Rings LINK 2027 and Bridgewater's 2028 forms (Nov. 20)
    [{ label: 'Title of most recent work experience.', kind: 'text' }, tech, 'Go-to-Market Intern', 'rule:currentTitle', '"Title of most recent work experience." → your latest title'],
    [{ label: 'Do you currently work, or in the past two years have you worked, for Deloitte, BNY Mellon Asset Servicing, Northern Trust Hedge Fund Services, or KPMG?', kind: 'select', options: ['Deloitte', 'BNY Mellon Asset Servicing', 'Northern Trust Hedge Fund Services', 'KPMG', 'None'] }, tech, 'None', 'std:prev_employed', 'four named firms and "None" → None (none of them is on your resume)'],
    [{ label: 'Have you worked for TechHive or Acme in the past two years?', kind: 'select', options: ['TechHive', 'Acme', 'None'] }, tech, null, 'std:prev_employed', '…left for you when one of them is'],
    [{ label: 'If F-1, have you used any OPT?', kind: 'select', options: ['Yes', 'No', 'N/A'] }, tech, 'No', 'std:cpt_opt', '"have you used any OPT?" → No for a student (never "Yes" from being eligible)'],
    [{ label: 'Are you eligible for any treaty-based visa (E-3, TN, H-1B1)?', kind: 'text' }, tech, 'No', 'std:treaty_visa', 'treaty visas (E-3, TN, H-1B1) → No for a Ghanaian citizen'],
    [{ label: 'Are you subject to any conditions requiring you to depart the United States (e.g., J visa two-year home residency requirement)?', kind: 'text' }, tech, 'No', 'std:home_residency', 'a J-1 home-residency rule → No on an F-1'],
    // Point72's 2028 Academy internship and 2027 Insight forms (Nov. 20): the summer you've already got, other processes
    [{ label: 'Have you accepted an internship offer for summer 2027 or full-time offer post graduation?', kind: 'select', options: ['Yes, I have accepted a 2027 summer internship offer', 'Yes, I have accepted a full-time offer post-graduation', 'No, I have not accepted any offers for 2027 or beyond'] }, offer27, 'Yes, I have accepted a 2027 summer internship offer', 'std:summer_offer', 'an internship accepted for summer 2027 (your Duolingo offer)'],
    [{ label: 'If you answered yes, what firm and division have you accepted an offer with?', kind: 'text' }, offer27, 'Duolingo — Software Engineering Thrive Intern, Summer 2027', 'std:summer_offer', '…and which firm (never "None at this time")'],
    [{ label: 'What are your plans for summer 2027?', kind: 'textarea' }, offer27, 'Duolingo — Software Engineering Thrive Intern, Summer 2027', 'std:summer_offer', '"What are your plans for summer 2027?"'],
    [{ label: 'Have you accepted another offer?', kind: 'select', options: YN }, offer27, null, 'std:summer_offer', '"Have you accepted another offer?" (which summer?) is yours to answer'],
    [{ label: 'Have you accepted an offer for Summer 2028?', kind: 'select', options: YN }, offer27, 'No', 'std:summer_offer', '…while an offer for summer 2028 (the one you are applying for) is No'],
    [{ label: 'Have you accepted an internship offer for summer 2027 or full-time offer post graduation?', kind: 'select', options: ['Yes, I have accepted a 2027 summer internship offer', 'No, I have not accepted any offers for 2027 or beyond'] }, { ...tech, summerOffer: '' }, null, 'std:summer_offer', 'without one in your profile: left for you'],
    [{ label: 'Are you currently participating in any other recruiting or interview processes that may impact your decision timeline?', kind: 'select', options: YN }, tech, null, 'std:other_processes', 'other recruiting / interview processes: yours to answer (it was No)'],
    [{ label: 'Do you have any other offers/final stage interviews or processes/deadline that we need to be aware of?', kind: 'textarea' }, tech, 'No', 'std:outstanding_offers', '…while offers / final rounds / deadlines stay No'],
    [{ label: 'Please indicate the maximum possible score/GPA at your institution, if applicable.', kind: 'text' }, tech, '4.0', 'rule:gpaScale', 'the maximum possible GPA is the scale, not your GPA'],
    [{ label: 'Have you previously applied to work at Point72?', kind: 'select', options: YN }, tech, null, 'std:applied_before', '"previously applied to work at" is the applied-before question (your tracker), not "worked here"'],
    [{ label: 'Essay portion: Please answer 2 of the 4 essay questions below. For the essay questions you choose not to answer, please type "N/A".', kind: 'select', options: ['I undertand'] }, tech, 'I undertand', 'std:instruction_ack', 'an instruction over one "I understand" option is acknowledged'],
    [{ label: 'Please review our privacy notice before applying.', kind: 'select', options: ['I understand'] }, tech, null, '', '…but never a privacy notice'],
    // Akuna's 2027 Trading Sneak Peek Weeks form (Nov. 20)
    [{ label: "If you are an undergraduate considering a master's degree following graduation, when is your potential master's graduation date?", kind: 'select', options: ['Fall/Winter 2027', 'Spring/Summer 2028', 'Fall/Winter 2028', 'Spring/Summer 2029', 'Later Than the Above Options'] }, tech, null, '', "a potential master's graduation date is not yours (it got Spring/Summer 2029)"],
    [{ label: 'Please provide additional detail about your sponsorship needs, current work authorization status, or eligibility for a work authorization status.', kind: 'textarea' }, tech, 'F-1 student visa — CPT work authorization for the internship; OPT / STEM OPT after graduation, H-1B sponsorship in the future.', 'std:visa_type', '"…additional detail about your sponsorship needs…" → your visa sentence'],
    // Summer 2028 against Summer 2027 (the same questions, a year apart)
    [{ label: 'Will this be your final internship before graduating?', kind: 'radio', options: YN }, y27, 'No', 'std:final_internship', 'final internship before graduating: No for summer 2027…'],
    [{ label: 'Will this be your final internship before graduating?', kind: 'radio', options: YN }, tech, 'Yes', 'std:final_internship', '…Yes for summer 2028'],
    [{ label: 'Are you a rising junior?', kind: 'select', options: YN }, y27, 'Yes', 'std:rising_check', 'a rising junior in summer 2027…'],
    [{ label: 'Are you a rising junior?', kind: 'select', options: YN }, tech, 'No', 'std:rising_check', '…not in summer 2028'],
    [{ label: 'What will your class standing be during the internship?', kind: 'select', options: ['Freshman', 'Sophomore', 'Junior', 'Senior'] }, y27, 'Junior', 'std:standing_during', 'standing during the internship: Junior in summer 2027…'],
    [{ label: 'What will your class standing be during the internship?', kind: 'select', options: ['Freshman', 'Sophomore', 'Junior', 'Senior'] }, tech, 'Senior', 'std:standing_during', '…Senior in summer 2028'],
    // Discover Citadel, Five Rings LINK, GSA and G-Research program forms (Nov. 24)
    [{ label: 'If you completed an internship this summer, please indicate whether you received a return offer:', kind: 'radio', options: YN }, tech, 'No', 'std:return_offer', 'a return offer from this summer\'s internship: No without one (it got Yes, as "completed an internship")'],
    [{ label: 'If you completed an internship this summer, please indicate whether you received a return offer:', kind: 'radio', options: YN }, { ...tech, experiences: EX.concat([{ title: 'Software Engineering Intern', company: 'X', start: 'Jun ' + (new Date().getMonth() < 5 ? new Date().getFullYear() - 1 : new Date().getFullYear()), end: 'Aug ' + (new Date().getMonth() < 5 ? new Date().getFullYear() - 1 : new Date().getFullYear()) }]) }, null, 'std:return_offer', '…an internship that did end this summer: yours to say'],
    [{ label: 'Have you received a return offer from your most recent internship?', kind: 'select', options: YN }, tech, null, 'std:return_offer', '…and "your most recent internship" (maybe years ago) too'],
    [{ label: 'Have you completed any previous internships?', kind: 'select', options: YN }, tech, 'Yes', 'std:had_internship', 'completed an internship before is still Yes'],
    [{ label: 'Are you in any late stage processes with competing companies, including offer stage?', kind: 'radio', options: YN }, tech, null, 'std:other_processes', 'late-stage processes with competing companies: yours to answer (the AI said No)'],
    [{ label: 'Are you holding any outstanding offers?', kind: 'select', options: YN }, tech, 'No', 'std:outstanding_offers', 'outstanding offers stays No'],
    [{ label: 'If you answered yes to the above, please provide details on competing offers [offer deadline, organization, role].', kind: 'text' }, tech, null, 'std:outstanding_offers', '…and its "If you answered yes" details box is left empty (it got "None at this time.")'],
    [{ label: 'What role are you most interested in?', kind: 'select', options: ['Software Engineering', 'Quantitative Research', 'Investment & Trading', 'Quantitative Trading', 'Open to all roles'] }, { ...seed.profiles.common, ...seed.profiles.finance }, 'Investment & Trading', 'std:position_applied', 'the role you want on the finance resume is a markets one (it got Software Engineering)'],
    [{ label: 'What role are you most interested in?', kind: 'select', options: ['Software Engineering', 'Quantitative Research', 'Investment & Trading', 'Quantitative Trading', 'Open to all roles'] }, tech, 'Software Engineering', 'std:position_applied', '…and Software Engineering on the tech resume'],
    [{ label: 'Did you receive a return offer from your Summer 2026 internship?', kind: 'select', options: YN }, tech, new Date().getFullYear() === 2026 || (new Date().getFullYear() === 2027 && new Date().getMonth() < 5) ? 'No' : null, 'std:return_offer', 'a return offer is never the graduation-term question ("…receive… Summer 2026")'],
    [{ label: 'Do you agree for G-Research to contact you?', kind: 'checkbox' }, tech, null, 'rule:marketingOptOut', 'a "may we contact you" opt-in is not ticked'],
    [{ label: 'How would you describe your racial/ethnic background?', kind: 'custom-select', options: ['Black or of African descent', 'East Asian', 'Hispanic, Latinx or of Spanish Origin', 'South Asian', 'White or of European descent', "I don't wish to answer"] }, { ...tech, ethnicity: 'Black or African American (Not Hispanic or Latino)' }, 'Black or of African descent', 'rule:ethnicity', '"Black or African American (Not Hispanic or Latino)" → "Black or of African descent" (it found none)'],
    [{ label: 'What is your ethnicity?', kind: 'select', options: ['Asian - Chinese (United Kingdom)', 'Black - African (United Kingdom)', 'Black - Caribbean (United Kingdom)', 'Undisclosed (United Kingdom)', 'White - British (United Kingdom)'] }, { ...tech, ethnicity: 'Black or African American (Not Hispanic or Latino)' }, 'Black - African (United Kingdom)', 'rule:ethnicity', '…and "Black - African (United Kingdom)" on a UK list'],
    [{ label: 'Race', kind: 'select', options: ['American Indian or Alaska Native', 'Asian', 'Black or African American', 'White', 'Two or More Races', 'Decline To Self Identify'] }, { ...tech, ethnicity: 'Black or African American (Not Hispanic or Latino)' }, 'Black or African American', 'rule:ethnicity', '…and the US list as before'],
    // Bridgewater's 2028 Investment Associate, HRT's talent community, Point72 Academy, Jane Street and Ensis forms (Nov. 26–28)
    [{ label: 'If you are in F-1 status, have you used any portion of the authorized period for optional practical training pursuant to your F-1 visa?', kind: 'select', options: ['Yes', 'No', 'N/A'] }, tech, 'No', 'std:cpt_opt', 'OPT already used, asked as "optional practical training": No for a student (it got Yes, read as "are you on an F-1?")'],
    [{ label: 'Are you subject to any conditions, whether or not tied to your current visa status, that would require you to depart the United States for a certain period of time in the future (e.g., J visa foreign residency requirement)? If yes, please provide details. If no, write N/A.', kind: 'textarea' }, tech, 'N/A', 'std:home_residency', 'conditions that would require you to depart the U.S., "If no, write N/A": N/A (it got your visa sentence)'],
    [{ label: 'Are you eligible for any visa classification based on an agreement between your home country and the United States (i.e., E-3 (Australia), TN (Canada and Mexico) or H-1B1 (Chile and Singapore) visas)? If yes, please provide details. If no, write N/A.', kind: 'textarea' }, tech, 'N/A', 'std:treaty_visa', 'a visa under an agreement with your home country (E-3, TN, H-1B1), "If no, write N/A": N/A'],
    [{ label: 'Are you eligible for any visa classification based on an agreement between your home country and the United States (i.e., E-3 (Australia), TN (Canada/Mexico), H-1B1 (Chile/Singapore))?', kind: 'select', options: YN }, tech, 'No', 'std:treaty_visa', '…and No over Yes / No (it got Yes, read as "are you in the United States?")'],
    [{ label: 'Is your major classified as STEM eligible by your university?', kind: 'select', options: ['Yes', 'No', 'N/A'] }, tech, 'Yes', 'std:stem_major', 'a computer science major is STEM-designated: Yes, to check'],
    [{ label: 'Is your major classified as STEM eligible by your university?', kind: 'select', options: ['Yes', 'No', 'N/A'] }, { ...tech, major: 'History', secondMajor: '', minor: '' }, null, 'std:stem_major', '…a history major: left for you'],
    [{ label: 'How did you hear about Bridgewater Associates?', kind: 'custom-select', options: ['From an employee', 'Other'] }, tech, 'Other', 'rule:hearAbout', 'how you heard, with none of your sources offered: Other (it was left for you)'],
    [{ label: 'How did you first hear about Five Rings?', kind: 'custom-select', options: ['Coffee Chat', 'Handshake', 'LinkedIn', 'Word of Mouth', 'Other'] }, tech, 'LinkedIn', 'rule:hearAbout', '…and your own source when it is offered'],
    [{ label: 'Are you graduating from your undergraduate program in Winter of 2028 or Spring of 2029?', kind: 'radio', options: YN }, tech, 'Yes', 'std:grad_terms', '"Winter of 2028 or Spring of 2029": Yes for May 2029'],
    [{ label: "What year did you begin your undergraduate (e.g. Bachelor's) degree?", kind: 'select', options: ['2023', '2024', '2025', '2026'] }, tech, '2025', 'rule:eduStart', 'the year you began your degree is a year (it was read as asking for the degree)'],
    [{ label: 'Have you interviewed with Jane Street before?', kind: 'radio', options: YN }, tech, null, 'std:interviewed_before', '"Have you interviewed with Jane Street before?" is not your street address'],
    [{ label: 'Street address', kind: 'text' }, tech, String(tech.address1), 'rule:address1', '…and a street address still is'],
    [{ label: 'Yes, I am available.', question: 'Please confirm that you are available April 1st - April 3rd, 2027', kind: 'checkbox' }, tech, null, '', 'a box confirming you are free on given dates is not ticked for you'],
    [{ label: 'We have several offices that are open for US Interns. Please select the office(s) you are interested in being considered for. Please note: training components will take place in New York.', hint: 'Please select your first choice office location using the drop down list above.', kind: 'custom-select', options: ['Chicago', 'Florida', 'New York', 'San Francisco'] }, tech, 'New York', 'rule:preferredLocation', 'a long prompt whose second sentence is the question ("Please select the office(s)…"): your office'],
    [{ label: 'Job Applying For', kind: 'select', options: ['2028 Summer Analyst - Restructuring', '2028 Summer Associate - Restructuring', '2027 Full Time Associate'] }, { ...seed.profiles.common, ...seed.profiles.finance, targetTerm: 'Summer 2028' }, '2028 Summer Analyst - Restructuring', 'std:position_applied', 'a short list of postings: the analyst internship of your summer, never the associate or full-time one'],
    [{ label: 'What are your areas of interest?', kind: 'custom-select', options: ['Business Development', 'Data Analysis & Quantitative Research', 'Finance & Accounting', 'Hardware', 'Software Engineering - C++', 'Software Engineering - Python', 'Systems & Site Reliability Engineering', 'Other'] }, { ...tech, skills: ['Python', 'TypeScript', 'C/C++', 'SQL'] }, 'Software Engineering - Python', 'std:eng_area', '"Software Engineering - C++ · Software Engineering - Python": the language your resume lists first'],
  ]) {
    const r = pick(f, prof), got = r.pick == null ? (r.d && r.d.value != null && f.kind !== 'select' && f.kind !== 'radio' ? String(Array.isArray(r.d.value) ? r.d.value[0] : r.d.value) : null) : String(Array.isArray(r.pick) ? r.pick[0] : r.pick), dby = r.d ? r.d.by : '';
    const ok = got === want && (!by || dby === by); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got} (${dby || 'no answer'})`);
  }
}
{
  const U = globalThis.APUtil, O = l => l.map(t => ({ text: t, value: t }));
  const BW = O(['3.7-4.0', '3.3-3.6', '2.9-3.2', '2.5-2.8', '0 – 2.4']), P72 = O(['Less than 2.8', '2.8', '2.9', '3.0', '3.1', '3.2', '3.3', '3.4', '3.5', '3.6', '3.7', '3.8', '3.9', '4.0', 'Greater than 4.0', 'Other']);
  for (const [opts, g, o, want, what] of [
    [BW, '3.26', {}, '3.3-3.6', 'a GPA in the gap between "2.9-3.2" and "3.3-3.6" is read to one decimal, like the ranges: 3.26 → 3.3-3.6'],
    [BW, '3.64', {}, '3.3-3.6', '…3.64 → 3.3-3.6'],
    [BW, '3.5', {}, '3.3-3.6', '…and a GPA inside a range is unchanged'],
    [P72, '3.857', { round: true }, '3.9', '"the option closest to your rounded GPA" over 3.8 · 3.9: 3.857 → 3.9'],
    [P72, '3.857', {}, '3.8', '…without a rounding instruction: the highest one not above yours (3.8)'],
  ]) { const b = U.gpaBucket(opts, g, o), got = b ? b.text : null, ok = got === want; if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${what}: ${got}`); }
}
if (fail) { console.log(fail + ' FAILED'); process.exit(1); } else console.log('ALL UNIT CHECKS PASSED');
