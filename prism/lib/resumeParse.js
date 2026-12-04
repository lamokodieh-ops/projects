/* Prism resume / CV parser — no AI needed. Classic script: globalThis.APResume = { parse, tidy, sectionsOf }.
   Input: the plain text of a resume in any common layout — US one-page, UK / European CV, academic CV, a two-column
   design, a Word table template, Markdown — one visual line per line, side-by-side columns separated by 3+ spaces.
   Output: the profile fields it is confident about (everything stays editable). It never reads date of birth, age,
   gender, marital status, religion, nationality or ID numbers, even when a CV lists them, and never takes a referee's
   phone or email. */
(function () {
  // ------------------------------------------------------------------------------------------------ vocabulary
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  // month names: English, Spanish, French, German, Portuguese, Italian (CVs written for other countries)
  const MONTH_WORDS = [
    ['january', 'jan', 'enero', 'ene', 'janvier', 'janv', 'januar', 'jänner', 'janeiro', 'gennaio'],
    ['february', 'feb', 'febrero', 'février', 'fevrier', 'févr', 'fevr', 'februar', 'fevereiro', 'fev', 'febbraio'],
    ['march', 'mar', 'marzo', 'mars', 'märz', 'maerz', 'mär', 'mrz', 'março', 'marco'],
    ['april', 'apr', 'abril', 'abr', 'avril', 'avr', 'aprile'],
    ['may', 'mayo', 'mai', 'maio', 'maggio'],
    ['june', 'jun', 'junio', 'juin', 'juni', 'junho', 'giugno'],
    ['july', 'jul', 'julio', 'juillet', 'juil', 'juli', 'julho', 'luglio'],
    ['august', 'aug', 'agosto', 'ago', 'août', 'aout'],
    ['september', 'sept', 'sep', 'septiembre', 'setiembre', 'septembre', 'setembro', 'settembre'],
    ['october', 'oct', 'octubre', 'octobre', 'oktober', 'okt', 'outubro', 'ottobre'],
    ['november', 'nov', 'noviembre', 'novembre', 'novembro'],
    ['december', 'dec', 'diciembre', 'dic', 'décembre', 'decembre', 'déc', 'dezember', 'dez', 'dezembro', 'dicembre']];
  const MONTH_OF = {}; MONTH_WORDS.forEach((ws, i) => ws.forEach(w => { MONTH_OF[w] = i; }));
  const MON = `(?:${Object.keys(MONTH_OF).sort((a, b) => b.length - a.length).join('|')})\\.?(?:\\s+(?:de|del)(?=\\s+(?:19|20)\\d{2}))?`;
  const SEASON = '(?:spring|summer|fall|autumn|winter)';
  const YEAR = '(?:19[5-9]\\d|20\\d{2})';
  const DTOK = `(?<![\\w$.,'/+])(?:(?:0?[1-9]|[12]\\d|3[01])[/.](?:0?[1-9]|1[0-2])[/.]${YEAR}|(?:0?[1-9]|1[0-2])[/.](?:0?[1-9]|[12]\\d|3[01])[/.]${YEAR}|${MON}\\s*,?\\s*(?:${YEAR}|'\\d{2})|${SEASON}\\s+${YEAR}|(?:0?[1-9]|1[0-2])\\s*[/.]\\s*${YEAR}|${YEAR}\\s*[/-]\\s*(?:0[1-9]|1[0-2])(?![\\d/])|${YEAR})(?![\\w%+])`;
  const PRESENT = "(?:present|current(?:ly)?|now|ongoing|today|to date|till date|date|actualidad|la actualidad|actual|presente|hoy|aujourd'hui|aujourd’hui|présent|en cours|heute|aktuell|derzeit|jetzt|atual|atualmente|o momento|in corso|oggi)(?![\\w])";
  const TO = "[-–—~]+|\\bto\\b|\\buntil\\b|\\btill\\b|\\bthrough\\b|\\bthru\\b|\\bhasta\\b|\\ba\\b|\\bal\\b|à|\\bau\\b|\\bbis\\b|\\baté\\b";
  const RANGE_RE = new RegExp(`(${DTOK})\\s*(?:${TO})\\s*(${DTOK}|${PRESENT})`, 'i');
  const MONTH_RANGE_RE = new RegExp(`(?<![\\w])(${MON})\\s*(?:[-–—]|to)\\s*(${MON})\\s*,?\\s*(${YEAR})(?![\\w])`, 'i');      // "June–August 2022"
  let dayFirst = false;                                                   // 01/09/2023 is 1 September outside the US
  const SINCE_RE = new RegExp(`\\b(?:since|from|desde|depuis|seit|dès)\\s+(?:(?:el|le|la)\\s+)?(${DTOK})`, 'i');
  const SINGLE_RE = new RegExp(`(?:\\b(expected|anticipated|exp\\.|est\\.|graduat(?:ion|ing|ed)?|class of|completion|completed|conferred)\\s*:?\\s*(?:in\\s+|date\\s*:?\\s*)?)?(${DTOK})`, 'i');
  const ANY_DATE_RE = new RegExp(DTOK, 'i');

  const US_STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico' };
  const STATE_BY_NAME = Object.fromEntries(Object.values(US_STATES).map(n => [n.toLowerCase(), n]));
  // big cities written on their own ("Analyst | Monzo | London") — a place, not a team or an employer
  const CITY_WORDS = new Set(['london', 'paris', 'berlin', 'munich', 'frankfurt', 'hamburg', 'zurich', 'zürich', 'geneva', 'amsterdam', 'rotterdam', 'dublin', 'madrid', 'barcelona', 'milan', 'rome', 'lisbon', 'brussels', 'vienna', 'prague', 'warsaw', 'stockholm', 'copenhagen', 'oslo', 'helsinki', 'edinburgh', 'glasgow', 'manchester', 'birmingham', 'leeds', 'bristol', 'oxford', 'cambridge', 'luxembourg', 'toronto', 'montreal', 'vancouver', 'calgary', 'ottawa', 'sydney', 'melbourne', 'brisbane', 'perth', 'auckland', 'singapore', 'tokyo', 'osaka', 'seoul', 'beijing', 'shanghai', 'shenzhen', 'hong kong', 'taipei', 'bangkok', 'jakarta', 'manila', 'kuala lumpur', 'mumbai', 'bangalore', 'bengaluru', 'delhi', 'new delhi', 'gurgaon', 'gurugram', 'noida', 'hyderabad', 'chennai', 'pune', 'kolkata', 'karachi', 'lahore', 'dhaka', 'dubai', 'abu dhabi', 'doha', 'riyadh', 'tel aviv', 'istanbul', 'cairo', 'lagos', 'abuja', 'accra', 'kumasi', 'nairobi', 'kigali', 'kampala', 'johannesburg', 'cape town', 'casablanca', 'são paulo', 'sao paulo', 'rio de janeiro', 'buenos aires', 'santiago', 'bogotá', 'bogota', 'lima', 'mexico city', 'new york', 'new york city', 'nyc', 'boston', 'chicago', 'seattle', 'austin', 'atlanta', 'denver', 'houston', 'dallas', 'miami', 'philadelphia', 'pittsburgh', 'san francisco', 'los angeles', 'san diego', 'san jose', 'palo alto', 'menlo park', 'mountain view', 'redmond', 'washington', 'washington dc', 'washington, d.c.', 'detroit', 'minneapolis', 'charlotte', 'nashville', 'phoenix', 'salt lake city', 'portland', 'baltimore', 'new haven', 'princeton', 'ann arbor', 'berkeley', 'stanford', 'remote']);
  const PROVINCES = { AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador', NS: 'Nova Scotia', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan' };
  const COUNTRY_ALIAS = { usa: 'United States', 'u.s.a.': 'United States', 'u.s.': 'United States', us: 'United States', 'united states of america': 'United States', 'united states': 'United States', america: 'United States', uk: 'United Kingdom', 'u.k.': 'United Kingdom', 'great britain': 'United Kingdom', britain: 'United Kingdom', england: 'United Kingdom', scotland: 'United Kingdom', wales: 'United Kingdom', 'northern ireland': 'United Kingdom', uae: 'United Arab Emirates', 'south korea': 'South Korea', korea: 'South Korea', 'republic of korea': 'South Korea', 'czech republic': 'Czechia', 'ivory coast': "Côte d'Ivoire", "cote d'ivoire": "Côte d'Ivoire", holland: 'Netherlands', 'the netherlands': 'Netherlands', prc: 'China', 'hong kong sar': 'Hong Kong' };
  const COUNTRIES = ['Afghanistan', 'Albania', 'Algeria', 'Argentina', 'Armenia', 'Australia', 'Austria', 'Azerbaijan', 'Bahrain', 'Bangladesh', 'Belarus', 'Belgium', 'Benin', 'Bolivia', 'Bosnia and Herzegovina', 'Botswana', 'Brazil', 'Bulgaria', 'Burkina Faso', 'Burundi', 'Cambodia', 'Cameroon', 'Canada', 'Chile', 'China', 'Colombia', 'Costa Rica', 'Croatia', 'Cuba', 'Cyprus', 'Czechia', 'Denmark', 'Dominican Republic', 'Ecuador', 'Egypt', 'El Salvador', 'Estonia', 'Ethiopia', 'Finland', 'France', 'Gambia', 'Georgia', 'Germany', 'Ghana', 'Greece', 'Guatemala', 'Guinea', 'Haiti', 'Honduras', 'Hong Kong', 'Hungary', 'Iceland', 'India', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Israel', 'Italy', 'Jamaica', 'Japan', 'Jordan', 'Kazakhstan', 'Kenya', 'Kuwait', 'Latvia', 'Lebanon', 'Liberia', 'Lithuania', 'Luxembourg', 'Madagascar', 'Malawi', 'Malaysia', 'Mali', 'Malta', 'Mauritius', 'Mexico', 'Moldova', 'Mongolia', 'Morocco', 'Mozambique', 'Myanmar', 'Namibia', 'Nepal', 'Netherlands', 'New Zealand', 'Nicaragua', 'Niger', 'Nigeria', 'North Macedonia', 'Norway', 'Oman', 'Pakistan', 'Panama', 'Paraguay', 'Peru', 'Philippines', 'Poland', 'Portugal', 'Qatar', 'Romania', 'Russia', 'Rwanda', 'Saudi Arabia', 'Senegal', 'Serbia', 'Sierra Leone', 'Singapore', 'Slovakia', 'Slovenia', 'Somalia', 'South Africa', 'South Korea', 'Spain', 'Sri Lanka', 'Sudan', 'Sweden', 'Switzerland', 'Syria', 'Taiwan', 'Tanzania', 'Thailand', 'Togo', 'Trinidad and Tobago', 'Tunisia', 'Turkey', 'Türkiye', 'Uganda', 'Ukraine', 'United Arab Emirates', 'United Kingdom', 'United States', 'Uruguay', 'Uzbekistan', 'Venezuela', 'Vietnam', 'Yemen', 'Zambia', 'Zimbabwe', "Côte d'Ivoire"];
  const COUNTRY_BY_NAME = Object.fromEntries(COUNTRIES.map(c => [c.toLowerCase(), c]));
  const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const FOREIGN_COUNTRY = { espana: 'Spain', francia: 'France', alemania: 'Germany', allemagne: 'Germany', deutschland: 'Germany', italia: 'Italy', italie: 'Italy', mexique: 'Mexico', brasil: 'Brazil', bresil: 'Brazil', 'estados unidos': 'United States', 'etats-unis': 'United States', 'ee. uu.': 'United States', eeuu: 'United States', 'reino unido': 'United Kingdom', 'royaume-uni': 'United Kingdom', suiza: 'Switzerland', suisse: 'Switzerland', schweiz: 'Switzerland', svizzera: 'Switzerland', osterreich: 'Austria', 'paises bajos': 'Netherlands', 'pays-bas': 'Netherlands', niederlande: 'Netherlands', polska: 'Poland', polonia: 'Poland', belgica: 'Belgium', belgique: 'Belgium', belgien: 'Belgium', marruecos: 'Morocco', maroc: 'Morocco', japon: 'Japan', irlanda: 'Ireland', irlande: 'Ireland', suecia: 'Sweden', suede: 'Sweden', schweden: 'Sweden', noruega: 'Norway', norvege: 'Norway', norwegen: 'Norway', dinamarca: 'Denmark', danemark: 'Denmark', grecia: 'Greece', grece: 'Greece', griechenland: 'Greece', turquia: 'Turkey', turquie: 'Turkey', turkei: 'Turkey', peru: 'Peru', canada: 'Canada', 'cote d\'ivoire': "Côte d'Ivoire", senegal: 'Senegal', china: 'China', chine: 'China', india: 'India', inde: 'India' };
  const countryOf = s => { const k = String(s || '').trim().toLowerCase().replace(/\.$/, ''); return COUNTRY_ALIAS[k] || COUNTRY_BY_NAME[k] || FOREIGN_COUNTRY[fold(k)] || null; };

  const CALLING = { 1: 'United States', 44: 'United Kingdom', 91: 'India', 233: 'Ghana', 234: 'Nigeria', 254: 'Kenya', 27: 'South Africa', 61: 'Australia', 64: 'New Zealand', 65: 'Singapore', 86: 'China', 852: 'Hong Kong', 81: 'Japan', 82: 'South Korea', 49: 'Germany', 33: 'France', 39: 'Italy', 34: 'Spain', 351: 'Portugal', 31: 'Netherlands', 32: 'Belgium', 41: 'Switzerland', 43: 'Austria', 46: 'Sweden', 47: 'Norway', 45: 'Denmark', 358: 'Finland', 353: 'Ireland', 48: 'Poland', 420: 'Czechia', 36: 'Hungary', 40: 'Romania', 30: 'Greece', 90: 'Turkey', 7: 'Russia', 380: 'Ukraine', 972: 'Israel', 971: 'United Arab Emirates', 966: 'Saudi Arabia', 974: 'Qatar', 20: 'Egypt', 212: 'Morocco', 256: 'Uganda', 255: 'Tanzania', 250: 'Rwanda', 237: 'Cameroon', 225: "Côte d'Ivoire", 221: 'Senegal', 251: 'Ethiopia', 263: 'Zimbabwe', 260: 'Zambia', 92: 'Pakistan', 880: 'Bangladesh', 94: 'Sri Lanka', 977: 'Nepal', 63: 'Philippines', 62: 'Indonesia', 60: 'Malaysia', 66: 'Thailand', 84: 'Vietnam', 886: 'Taiwan', 55: 'Brazil', 52: 'Mexico', 57: 'Colombia', 54: 'Argentina', 56: 'Chile', 51: 'Peru', 58: 'Venezuela', 593: 'Ecuador', 506: 'Costa Rica' };
  const phoneCountry = p => { const m = String(p || '').match(/^\s*(?:\+|00)(\d{1,3})/); if (!m) return null; for (const len of [3, 2, 1]) { const c = CALLING[m[1].slice(0, len)]; if (c && m[1].length >= len) return c; } return null; };
  const SPOKEN = ['english', 'french', 'spanish', 'portuguese', 'german', 'italian', 'dutch', 'russian', 'ukrainian', 'polish', 'czech', 'slovak', 'hungarian', 'romanian', 'bulgarian', 'serbian', 'croatian', 'bosnian', 'slovenian', 'greek', 'turkish', 'arabic', 'hebrew', 'persian', 'farsi', 'urdu', 'hindi', 'bengali', 'bangla', 'punjabi', 'gujarati', 'marathi', 'tamil', 'telugu', 'kannada', 'malayalam', 'sinhala', 'nepali', 'mandarin', 'cantonese', 'chinese', 'japanese', 'korean', 'vietnamese', 'thai', 'indonesian', 'malay', 'tagalog', 'filipino', 'swahili', 'kiswahili', 'amharic', 'somali', 'yoruba', 'igbo', 'hausa', 'twi', 'akan', 'fante', 'ga', 'ewe', 'dagbani', 'wolof', 'zulu', 'xhosa', 'afrikaans', 'shona', 'kinyarwanda', 'luganda', 'lingala', 'swedish', 'norwegian', 'danish', 'finnish', 'icelandic', 'estonian', 'latvian', 'lithuanian', 'irish', 'welsh', 'catalan', 'basque', 'galician', 'albanian', 'armenian', 'georgian', 'kazakh', 'uzbek', 'mongolian', 'burmese', 'khmer', 'lao', 'pashto', 'kurdish', 'haitian creole', 'creole', 'latin', 'asl', 'american sign language', 'sign language', 'malagasy', 'tigrinya', 'oromo', 'fula', 'fulani', 'bambara', 'krio', 'patois'];
  const LANG_EN = { espanol: 'spanish', castellano: 'spanish', ingles: 'english', frances: 'french', aleman: 'german', portugues: 'portuguese', italiano: 'italian', chino: 'chinese', mandarin: 'mandarin', japones: 'japanese', arabe: 'arabic', ruso: 'russian', coreano: 'korean', catalan: 'catalan', euskera: 'basque', gallego: 'galician', francais: 'french', anglais: 'english', espagnol: 'spanish', allemand: 'german', italien: 'italian', portugais: 'portuguese', chinois: 'chinese', japonais: 'japanese', russe: 'russian', neerlandais: 'dutch', deutsch: 'german', englisch: 'english', franzosisch: 'french', spanisch: 'spanish', italienisch: 'italian', portugiesisch: 'portuguese', chinesisch: 'chinese', japanisch: 'japanese', russisch: 'russian', arabisch: 'arabic', turkisch: 'turkish', polnisch: 'polish', niederlandisch: 'dutch', espanhol: 'spanish', alemao: 'german', inglese: 'english', francese: 'french', spagnolo: 'spanish', tedesco: 'german', portoghese: 'portuguese', cinese: 'chinese' };
  const PROFICIENCY = /\b(native|mother tongue|first language|bilingual|fluent|fluency|conversational|proficient|proficiency|professional|working|business|basic|beginner|elementary|intermediate|advanced|limited|reading|written|spoken|full|good|excellent|[abc][12])\b/i;

  const SECTION_WORDS = {
    education: ['education', 'educationalbackground', 'academicbackground', 'academicqualifications', 'academicqualification', 'educationalqualifications', 'educationqualifications', 'educationtraining', 'academichistory', 'academics', 'academic', 'academicprofile', 'academicrecord', 'educationalhistory', 'qualifications', 'educationcertifications', 'schooling', 'studies', 'academicdetails', 'educationdetails', 'educationhistory', 'academiceducation', 'educationalattainment', 'degrees'],
    experience: ['experience', 'workexperience', 'professionalexperience', 'employment', 'employmenthistory', 'workhistory', 'careerhistory', 'relevantexperience', 'internships', 'internship', 'internshipexperience', 'workingexperience', 'professionalbackground', 'experiences', 'industryexperience', 'researchexperience', 'research', 'researchprofessionalexperience', 'teachingexperience', 'teaching', 'professionalhistory', 'positionsheld', 'appointments', 'academicappointments', 'professionalappointments', 'employmentexperience', 'workleadershipexperience', 'experienceleadership', 'relevantwork', 'relevantworkexperience', 'additionalexperience', 'otherexperience', 'militaryexperience', 'militaryservice', 'nationalservice', 'clinicalexperience', 'researchpositions', 'workexperiences', 'professionalexperiences', 'careerexperience', 'teachingassistantships', 'researchteachingexperience', 'work', 'jobs', 'positions', 'professionalpositions', 'internshipswork', 'workinternships', 'experienceinternships', 'internshipsexperience', 'internshipexperiences', 'workexperienceinternships', 'internshipsworkexperience', 'relevantemployment', 'professionalwork'],
    projects: ['projects', 'project', 'personalprojects', 'academicprojects', 'selectedprojects', 'technicalprojects', 'keyprojects', 'projectexperience', 'sideprojects', 'portfolio', 'relevantprojects', 'courseprojects', 'researchprojects', 'notableprojects', 'projectsresearch', 'projectshighlights'],
    skills: ['skills', 'skill', 'technicalskills', 'keyskills', 'coreskills', 'corecompetencies', 'competencies', 'skillsinterests', 'skillsabilities', 'skillstools', 'technologies', 'tools', 'technicalproficiencies', 'areasofexpertise', 'expertise', 'skillset', 'skillssummary', 'computerskills', 'itskills', 'softwareskills', 'toolstechnologies', 'technicalskillstools', 'skillscompetencies', 'additionalskills', 'relevantskills', 'professionalskills', 'technicalexpertise', 'programmingskills', 'skillslanguages', 'skillscertifications', 'technicalskillscertifications', 'skillsinterestslanguages', 'skillsactivitiesinterests', 'technicallanguageskills', 'technicalskillsinterests', 'skillsqualifications', 'keycompetencies', 'technicalcompetencies', 'toolsskills', 'languagesskills', 'languagestechnologies', 'languagestools'],
    activities: ['activities', 'leadership', 'leadershipactivities', 'activitiesleadership', 'extracurricularactivities', 'extracurriculars', 'extracurricular', 'involvement', 'campusinvolvement', 'communityinvolvement', 'leadershipinvolvement', 'leadershipexperience', 'volunteerexperience', 'volunteering', 'volunteerwork', 'volunteer', 'communityservice', 'affiliations', 'memberships', 'professionalaffiliations', 'organizations', 'professionalmemberships', 'leadershipactivitiesaffiliations', 'leadershipservice', 'service', 'activitiesinterests', 'leadershipcommunityinvolvement', 'leadershipvolunteering', 'leadershipcommunityservice', 'campusleadership', 'studentactivities', 'leadershiproles', 'extracurricularsleadership'],
    summary: ['summary', 'professionalsummary', 'profile', 'personalprofile', 'personalstatement', 'careerobjective', 'objective', 'aboutme', 'about', 'careersummary', 'executivesummary', 'overview', 'professionalprofile', 'summaryofqualifications', 'qualificationssummary', 'careerprofile', 'introduction', 'bio', 'professionaloverview', 'careergoal', 'careergoals', 'objectives', 'profilesummary'],
    certifications: ['certifications', 'certification', 'certificates', 'licensescertifications', 'licenses', 'professionalcertifications', 'coursescertifications', 'certificationstraining', 'training', 'professionaldevelopment', 'trainingcertifications', 'certificationslicenses', 'onlinecourses', 'accreditations', 'certificationsawards', 'licensescredentials', 'credentials'],
    awards: ['awards', 'honors', 'honours', 'awardshonors', 'honorsawards', 'awardshonours', 'honoursawards', 'achievements', 'accomplishments', 'scholarships', 'distinctions', 'grantsawards', 'awardsgrants', 'fellowships', 'awardsfellowships', 'grantsawardsfellowships', 'grants', 'prizes', 'recognition', 'awardsachievements', 'keyachievements', 'honorsachievements', 'scholarshipsawards', 'awardsscholarships', 'grantsfellowships', 'fellowshipsawards'],
    publications: ['publications', 'selectedpublications', 'papers', 'researchpublications', 'presentations', 'conferencepresentations', 'publicationspresentations', 'patents', 'talks', 'invitedtalks', 'posters', 'peerreviewedpublications', 'bookchapters', 'manuscripts', 'publicationspatents', 'conferencetalks', 'selectedtalks'],
    languages: ['languages', 'language', 'languageskills', 'languageproficiency', 'spokenlanguages', 'languagesspoken', 'foreignlanguages', 'languagecompetencies'],
    interests: ['interests', 'hobbies', 'hobbiesinterests', 'personalinterests', 'interestshobbies', 'outsideinterests', 'otherinterests', 'leisure', 'pastimes'],
    references: ['references', 'referees', 'reference', 'referee', 'referencesavailableuponrequest', 'referencesavailableonrequest'],
    personal: ['personalinformation', 'personaldetails', 'personaldata', 'biodata', 'personalparticulars', 'personalinfo', 'personal', 'curriculumvitaepersonaldetails'],
    contact: ['contact', 'contactinformation', 'contactdetails', 'contactinfo', 'details', 'getintouch', 'links', 'contactme', 'socials', 'onlineprofiles'],
    coursework: ['relevantcoursework', 'coursework', 'relevantcourses', 'selectedcoursework', 'courses', 'courseworkhighlights', 'graduatecoursework', 'keycoursework'],
    target: ['jobappliedfor', 'positionappliedfor', 'desiredposition', 'desiredjob', 'targetrole', 'targetposition', 'occupationaldesired', 'declaration', 'signature'],
    other: ['additionalinformation', 'additional', 'other', 'miscellaneous', 'additionalinfo', 'otherinformation', 'additionaldetails']
  };
  const FOREIGN_SECTIONS = {};
  for (const [type, keys] of Object.entries({
    education: ['educacion', 'formacion', 'formacionacademica', 'estudios', 'educacionformacion', 'formacionacademicacomplementaria', 'formation', 'formationacademique', 'formations', 'etudes', 'ausbildung', 'bildung', 'studium', 'bildungsweg', 'akademischerwerdegang', 'schulbildung', 'educacao', 'formacao', 'formacaoacademica', 'istruzione', 'formazione', 'istruzioneformazione'],
    experience: ['experiencia', 'experiencialaboral', 'experienciaprofesional', 'experienciaprofissional', 'experiencias', 'trayectoriaprofesional', 'experienceprofessionnelle', 'experiencesprofessionnelles', 'parcoursprofessionnel', 'berufserfahrung', 'berufspraxis', 'praktika', 'praktikum', 'beruflicherwerdegang', 'werdegang', 'esperienzalavorativa', 'esperienzeprofessionali', 'esperienzelavorative', 'esperienza', 'practicas', 'stages'],
    skills: ['habilidades', 'competencias', 'competenciastecnicas', 'conocimientos', 'aptitudes', 'conocimientostecnicos', 'competences', 'competencestechniques', 'kenntnisse', 'fahigkeiten', 'kompetenzen', 'itkenntnisse', 'edvkenntnisse', 'habilidadestecnicas', 'competenze', 'competenzetecniche', 'capacita'],
    languages: ['idiomas', 'lenguas', 'langues', 'sprachen', 'sprachkenntnisse', 'lingue', 'conoscenzelinguistiche'],
    projects: ['proyectos', 'projets', 'projekte', 'projetos', 'progetti'],
    summary: ['perfil', 'perfilprofesional', 'resumen', 'sobremi', 'objetivo', 'objetivoprofesional', 'profil', 'profilprofessionnel', 'apropos', 'kurzprofil', 'zusammenfassung', 'sobremim', 'perfilprofissional', 'profilo', 'profiloprofessionale', 'chisono'],
    certifications: ['certificaciones', 'certificados', 'cursos', 'zertifikate', 'zertifizierungen', 'weiterbildung', 'certificacoes', 'certificazioni'],
    awards: ['premios', 'reconocimientos', 'distinciones', 'prix', 'distinctions', 'auszeichnungen', 'premi'],
    interests: ['intereses', 'aficiones', 'pasatiempos', 'centresdinteret', 'loisirs', 'interessen', 'hobbys', 'interesses', 'interessi'],
    references: ['referencias', 'referenzen'],
    personal: ['datospersonales', 'informacionpersonal', 'informationspersonnelles', 'etatcivil', 'personlichedaten', 'personlicheangaben', 'dadospessoais', 'datipersonali'],
    activities: ['voluntariado', 'actividades', 'benevolat', 'activites', 'ehrenamt', 'engagement', 'atividades', 'volontariato', 'actividadesextracurriculares'],
    publications: ['publicaciones', 'publikationen', 'veroffentlichungen', 'publicacoes', 'pubblicazioni']
  })) for (const k of keys) FOREIGN_SECTIONS[k] = type;
  const SECTION_BY_KEY = {};
  for (const [type, keys] of Object.entries(SECTION_WORDS)) for (const k of keys) SECTION_BY_KEY[k] = type;
  const SECTION_KEYWORD = [[/experience|employment|internship|work history|^work\b|^jobs$/, 'experience'], [/education|academic|qualification/, 'education'], [/project/, 'projects'],
    [/leadership|activit|involvement|volunteer|extracurricular|affiliation|membership/, 'activities'], [/skill|competenc|technolog|expertise|proficienc/, 'skills'],
    [/award|honou?r|achievement|scholarship/, 'awards'], [/publication|presentation|patent/, 'publications'], [/certific|licen/, 'certifications'],
    [/language/, 'languages'], [/interest|hobb/, 'interests'], [/summary|profile|objective/, 'summary'], [/reference|referee/, 'references'], [/coursework/, 'coursework']];

  const SCHOOL_RE = /\b(university|universit[éeàäy]|universidad|universidade|universiteit|universitat|college|institute|institut|instituto|polytechnic|politecnico|polytechnique|conservatory|conservatoire|seminary|school|academy|académie|lyc[ée]e|gymnasium|hochschule|ecole|école|escuela|faculty of|iit\b|nit\b|kolej|sixth form)\b/i;
  const SECONDARY_RE = /\b(class\s+(?:x|xii|10|12)(?:th)?|hsc|ssc|higher secondary|senior secondary|public school|matriculation|high school|secondary school|senior high|junior high|sixth form|grammar school|lyc[ée]e|gymnasium|preparatory|prep school|international school|secondary|academy|day school|boarding school|collège)\b/i;
  const QUALIFICATION_LINE = /\b(certificate|examination|exams?\b|a-?levels?|as-?levels?|gcses?|igcse|o-?levels?|wassce|waec|ssce|bece|kcse|matric|baccalaureate|baccalaur[ée]at|abitur|coursework|courses?\b|thesis|dissertation|advisor|adviser|supervisor|honou?rs|awards?|activities|societies|relevant|scholarship|dean'?s list|gpa|cgpa|cwa|grade|classification|concentration|focus|track|specialization|specialisation|minor|exchange|study abroad)\b/i;

  const TITLE_WORDS = /\b(intern|internship|co-?op|extern|analyst|engineer|engineering intern|developer|programmer|scientist|researcher|assistant|associate|consultant|manager|director|coordinator|specialist|officer|lead|leader|head|founder|co-?founder|president|vice[- ]president|vp|chair|chairperson|chairman|chairwoman|treasurer|secretary|representative|rep|ambassador|fellow|postdoc|post-?doctoral|tutor|instructor|teacher|lecturer|professor|designer|architect|administrator|technician|accountant|auditor|advisor|adviser|counselor|counsellor|editor|writer|reporter|journalist|volunteer|member|captain|mentor|organizer|organiser|trainee|apprentice|cashier|server|barista|clerk|salesperson|sales associate|agent|supervisor|owner|partner|principal|executive|strategist|participant|student|ta|ra|swe|sde|nurse|physician|resident|attorney|paralegal|operator|planner|buyer|recruiter|marketer|producer|photographer|artist|coach|lifeguard|host|hostess|waiter|waitress|bartender|driver|receptionist|scholar|candidate|summer analyst|summer associate|graduate|staff|crew|employee|worker|aide|delegate|panelist|judge|facilitator|moderator|curator|investigator|cook|chef|guide|counsellor|liaison|steward|contributor|blogger|youtuber|freelancer|freelance|contractor|cofounder|ceo|cto|cfo|coo|cmo|evp|svp|desarrollador|desarrolladora|ingeniero|ingeniera|analista|becario|becaria|practicante|consultor|consultora|gerente|directora|jefe|jefa|coordinador|coordinadora|asistente|auxiliar|t[eé]cnico|t[eé]cnica|programador|programadora|dise[nñ]ador|dise[nñ]adora|investigador|investigadora|profesor|profesora|docente|responsable|especialista|administrador|administradora|contador|contadora|vendedor|vendedora|camarero|camarera|voluntario|voluntaria|fundador|fundadora|stagiaire|d[eé]veloppeur|d[eé]veloppeuse|ing[eé]nieur|charg[eé]e?|chef de projet|assistante|conseill[eè]re?|werkstudent|werkstudentin|praktikant|praktikantin|entwickler|entwicklerin|ingenieurin|berater|beraterin|leiter|leiterin|mitarbeiter|mitarbeiterin|estagi[aá]rio|estagi[aá]ria|desenvolvedor|desenvolvedora|engenheiro|engenheira|coordenador|coordenadora|tirocinante|sviluppatore|sviluppatrice|ingegnere|stagista)\b/i;
  const ORG_WORDS = /\b(inc|llc|llp|ltd|limited|plc|gmbh|ag|sa|corp|corporation|company|co|group|bank|capital|partners|holdings|technologies|labs?|laboratory|laboratories|university|college|institute|school|academy|hospital|clinic|foundation|association|society|club|council|agency|department|dept|division|ministry|office|center|centre|ventures|consulting|solutions|systems|analytics|fund|securities|advisors|advisory|management|media|studio|studios|services|industries|international|global|enterprises|firm|bureau|commission|authority|board|government|organization|organisation|network|trust|church|museum|library|restaurant|cafe|café|coffee|hotel|airlines|airways|insurance|pharmaceuticals|motors|energy|robotics|games|publishing|travel|importers|team|committee|union|federation|initiative|campaign|startup|store|shop|market|farm|works|house|winery|vineyard|equipment|program|programme|project|lab|press|times|journal|news|magazine|radio|records|bakery|garden|gardens|health|healthcare|medical|pharma|biotech|bio|therapeutics|motors|automotive|aerospace|logistics|retail|foods?|beverages|brewing|apparel|fashion|design|creative|digital|labs|hub|collective|cooperative|co-op society|church|mosque|temple|parish|camp|ymca|scouts|army|navy|air force|corps|police)\b/i;

  // ------------------------------------------------------------------------------------------------ helpers
  const monthIndex = s => { const k = String(s || '').toLowerCase().replace(/\.$/, '').replace(/\s+(de|del)$/, '').trim(); if (MONTH_OF[k] != null) return MONTH_OF[k]; return ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(k.slice(0, 3)); };
  const SMALL = new Set(['of', 'and', 'the', 'for', 'at', 'in', 'on', 'to', 'by', 'a', 'an', 'de', 'la', 'le', 'du', 'des', 'del', 'della', 'di', 'da', 'y', 'e', 'et', 'und', 'van', 'von', 'der', 'den', 'das', 'dos', 'with', 'or', '&']);
  const KEEP_UPPER = new Set(['llc', 'llp', 'plc', 'gmbh', 'ag', 'sa', 'usa', 'uk', 'us', 'it', 'ai', 'ml', 'hr', 'pr', 'ibm', 'mit', 'ucla', 'nyu', 'lse', 'ucl', 'usc', 'iit', 'nit', 'cuny', 'suny', 'knust', 'unc', 'ucsd', 'ucsb', 'uiuc', 'byu', 'tcu', 'smu', 'ucf', 'fiu', 'nasa', 'nih', 'nsf', 'un', 'unicef', 'who', 'ngo', 'cpa', 'mba', 'phd', 'jp', 'ny', 'sf', 'la', 'dc', 'ii', 'iii', 'iv', 'sat', 'act', 'ap', 'ib', 'fsae', 'sae', 'ieee', 'acm']);
  const SHORT_WORDS = new Set(['the', 'and', 'for', 'new', 'old', 'big', 'top', 'art', 'law', 'lab', 'bay', 'sea', 'sun', 'oak', 'bio', 'inc', 'ltd', 'co', 'one', 'two', 'six', 'ten', 'red', 'air', 'sky', 'car', 'day', 'way', 'key', 'box', 'map', 'net', 'web', 'pay', 'job', 'go', 'up', 'my', 'our', 'hub', 'arm', 'dog', 'cat', 'tea', 'pet', 'fox', 'ice', 'oil', 'gas', 'tax', 'aid', 'act', 'age', 'all', 'art', 'end', 'fun', 'joy', 'win', 'yes', 'men', 'mom', 'son', 'kid', 'kin', 'hall', 'inn', 'bar', 'pub', 'run', 'see', 'own', 'mid', 'far', 'low', 'max', 'pro']);
  function smartCase(s) {                                   // "NORTHFIELD UNIVERSITY DEPARTMENT OF ECONOMICS" → "Northfield University Department of Economics"
    const letters = s.replace(/[^A-Za-z]/g, '');
    if (letters.length < 3 || letters !== letters.toUpperCase()) return s;
    let first = true;
    return s.replace(/[A-Za-z][A-Za-z'’]*/g, w => {
      const lw = w.toLowerCase(); const isFirst = first; first = false;
      if (KEEP_UPPER.has(lw)) return w.toUpperCase();
      if (!isFirst && SMALL.has(lw)) return lw;
      if (w.length <= 3 && !SHORT_WORDS.has(lw) && !SMALL.has(lw) && !/[aeiou]/i.test(w.slice(1))) return w.toUpperCase();
      return capWord(lw);
    });
  }
  function capWord(w) {
    const out = w.toLowerCase().replace(/(^|[-'’.])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
    return out.replace(/^(Mc)([a-z])/, (m, a, b) => a + b.toUpperCase()).replace(/^(O')([a-z])/, (m, a, b) => a + b.toUpperCase());
  }
  // how much a header part looks like a job title / an organisation (parentheses ignored; a title word ending any comma
  // piece is strong: "Intern, Risk Management Department", "Actuarial Analyst (National Service)")
  const lastWord = s => { const w = s.trim().replace(/[.,;:]+$/, '').split(/\s+/); return w[w.length - 1] || ''; };
  const noParens = s => String(s || '').replace(/\([^()]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const titleScore = s => { const t = noParens(s); return (TITLE_WORDS.test(t) ? 1 : 0) + (t.split(/\s*,\s*/).some(p => TITLE_WORDS.test(lastWord(p))) ? 3 : 0); };
  const orgScore = s => { const t = noParens(s); return (ORG_WORDS.test(t) ? 1 : 0) + (ORG_WORDS.test(lastWord(t.split(/\s*,\s*/)[0])) ? 2 : 0) + (/^[A-Z][A-Z&.' -]{3,}$/.test(t) ? 1 : 0); };
  const words = s => String(s || '').trim().split(/\s+/).filter(Boolean);
  const isBullet = l => /^•\s/.test(l);
  const stripBullet = l => l.replace(/^•\s*/, '');
  const clean = s => String(s || '').replace(/[’‘]/g, "'").replace(/^[\s,;:|·•–—-]+|[\s,;:|·•–—]+$/g, '').replace(/\s{2,}/g, ' ').trim();
  const splitCols = s => s.split(/\s{3,}/).map(x => x.trim()).filter(Boolean);
  function splitParenAware(s, sepRe) {
    const out = []; let depth = 0, cur = '';
    const parts = s.split(/([()[\]])/);
    for (const p of parts) {
      if (p === '(' || p === '[') { depth++; cur += p; continue; }
      if (p === ')' || p === ']') { depth = Math.max(0, depth - 1); cur += p; continue; }
      if (depth) { cur += p; continue; }
      const bits = p.split(sepRe);
      cur += bits[0];
      for (let i = 1; i < bits.length; i++) { out.push(cur); cur = bits[i]; }
    }
    out.push(cur);
    return out.map(x => x.trim()).filter(Boolean);
  }

  // ------------------------------------------------------------------------------------------------ text clean-up
  function tidy(text) {
    let s = String(text || '').replace(/\r\n?/g, '\n');
    try { s = s.normalize('NFKC'); } catch (e) { /* old engines */ }
    s = s.replace(/[]/g, '•')
      .replace(/[-]|[\uDB80-\uDBFF][\uDC00-\uDFFF]/g, ' ')
      .replace(/[​-‍⁠﻿­]/g, '');
    return s.split('\n').map(l => l
      .replace(/\t/g, '   ').replace(/[   - 　]+$/g, '').replace(/^[   - 　]+/, '')
      .replace(/(\S) {4,}(?=\S)/g, '$1   ')                                  // pasted text: a long run of spaces is one column gap
      .replace(/^(?:[●▪■◦‣⁃∙◆◇►▸➢➤✓✔○□❖➔→⦿]|[•·*–—-](?=\s))\s*/, '• ')
    ).join('\n');
  }
  // "E X P E R I E N C E" / "C O N TAC T" (letter-spaced headings)
  function despace(l) { return /^(?:[A-Za-z&]{1,3}\s{1,3}){3,}[A-Za-z&]{1,3}$/.test(l.trim()) ? l.trim().split(/ {2,}/).map(w => w.replace(/ /g, '')).join(' ') : l; }

  function headingOf(line) {
    const t = despace(line.trim());
    if (!t || t.length > 64 || isBullet(t) || /@|https?:|www\.|\d{3}/.test(t)) return null;
    const core = t.replace(/^(?:\d{1,2}[.)]|[IVX]{1,4}[.)]|[#|/\\>■◆▶►★✦❖=_~*-])+\s*/, '').replace(/[\s:|/\\_*=~—–-]+$/, '').trim();
    if (!core || /[.!?,;]$/.test(core) || core.split(/\s+/).length > 7) return null;
    const key = fold(core).toLowerCase().replace(/&|\b(and|y|et|und|e|i)\b/g, ' ').replace(/[^a-z]/g, '');
    if (SECTION_BY_KEY[key]) return SECTION_BY_KEY[key];
    if (FOREIGN_SECTIONS[key]) return FOREIGN_SECTIONS[key];
    // an unlisted heading: all caps (or Title Case ending in a section word), short, no digits
    const letters = core.replace(/[^A-Za-z]/g, '');
    const caps = letters.length >= 4 && letters === letters.toUpperCase();
    const lw = core.toLowerCase();
    if (caps && words(core).length <= 6 && !/\d/.test(core)) { for (const [re, type] of SECTION_KEYWORD) if (re.test(lw)) return type; }
    if (!caps && words(core).length <= 4 && /^[A-Z]/.test(core) && /^([A-Z][a-z]+|&|and|of|the)( ([A-Z][a-z]+|&|and|of|the))*$/.test(core)) {
      const last = lw.split(/\s+/).pop();
      for (const [re, type] of SECTION_KEYWORD) if (re.test(last) && /^(experience|education|projects?|skills|leadership|activities|involvement|awards|honou?rs|publications|certifications|languages|interests|summary|profile|objective|references|coursework|volunteering)$/.test(last)) return type;
    }
    return null;
  }

  // Split the text into sections by its headings. A heading glued to content by a table column ("Skills   Python, Java")
  // is split off first.
  function sectionsOf(text) {
    const raw = tidy(text).split('\n');
    const lines = [];
    for (const l of raw) {
      const cols = splitCols(l);
      if (cols.length >= 2 && headingOf(cols[0]) && !headingOf(cols[1])) { lines.push(cols[0]); lines.push(cols.slice(1).join('   ')); continue; }
      const lab = l.match(/^([A-Za-z][A-Za-z &/]{2,40}):\s*$/);
      lines.push(lab && headingOf(lab[1]) ? lab[1] : l);
    }
    const secs = [{ type: 'top', title: '', lines: [] }];
    const footer = { type: 'contact', title: 'Footer', lines: [] };
    for (const l of lines) {
      const cur = secs[secs.length - 1];
      if (secs.length > 1 && !/^(references|personal|contact|publications)$/.test(cur.type) && /[@]\S+\.[a-z]{2,}/i.test(l) && splitCols(l).concat(l.split(/\s[|•·]\s/)).length >= 3 && !isBullet(l)) { footer.lines.push(l); continue; }
      if (/^\s*[-=_~*.]{3,}\s*$/.test(l)) continue;                               // underlines under headings
      if (/^(?:page\s*)?\d{1,2}\s*(?:of|\/)\s*\d{1,2}$|^-\s*\d{1,2}\s*-$/i.test(l.trim())) continue;   // page numbers
      if (/^.{0,60}?(?:[-–—|•·,:]\s*)?\bpage\s+\d{1,2}(?:\s*(?:of|\/)\s*\d{1,2})?\s*$/i.test(l.trim()) && l.trim().split(/\s+/).length <= 8) continue;   // "Name — Page 2" running headers
      if (/^Links:\s/.test(l)) { secs.push({ type: 'contact', title: 'Links', lines: [l] }); continue; }   // link targets the file reader added
      const inl = l.match(/^(?:•\s*)?((?:technical\s+|key\s+|core\s+|computer\s+)?skills|languages(?:\s+spoken|\s+known)?|spoken languages|interests|hobbies|certifications)\s*:\s*(\S.*)$/i);
      if (inl && !/^(skills|languages|interests|certifications|other)$/.test(cur.type) && cur.type !== 'personal') { const h2 = headingOf(inl[1]); if (h2) { secs.push({ type: h2, title: inl[1], lines: [inl[2]] }); continue; } }
      const h = headingOf(l);
      if (h) { secs.push({ type: h, title: l.trim(), lines: [] }); continue; }
      secs[secs.length - 1].lines.push(l);
    }
    if (footer.lines.length) secs.push(footer);
    return secs;
  }

  // ------------------------------------------------------------------------------------------------ dates
  function normDate(tok) {
    if (!tok) return '';
    const t = tok.trim();
    if (new RegExp(`^${PRESENT}$`, 'i').test(t)) return 'Present';
    let m = t.match(new RegExp(`^(${MON})\\s*,?\\s*(?:de\\s+|del\\s+)?(${YEAR}|'\\d{2})$`, 'i'));
    if (m) { const i = monthIndex(m[1]); const y = m[2][0] === "'" ? '20' + m[2].slice(1) : m[2]; return `${MONTHS[i].slice(0, 3)} ${y}`; }
    m = t.match(/^(\d{1,2})[/.](\d{1,2})[/.]((?:19|20)\d{2})$/);
    if (m) { const a = Number(m[1]), b = Number(m[2]); const mon = a > 12 ? b : b > 12 ? a : (dayFirst ? b : a); if (mon >= 1 && mon <= 12) return `${MONTHS[mon - 1].slice(0, 3)} ${m[3]}`; }
    m = t.match(/^(0?[1-9]|1[0-2])\s*[/.\-]\s*((?:19|20)\d{2})$/); if (m) return `${MONTHS[Number(m[1]) - 1].slice(0, 3)} ${m[2]}`;
    m = t.match(/^((?:19|20)\d{2})\s*[/-]\s*(0[1-9]|1[0-2])$/); if (m) return `${MONTHS[Number(m[2]) - 1].slice(0, 3)} ${m[1]}`;
    m = t.match(new RegExp(`^(${SEASON})\\s+(${YEAR})$`, 'i')); if (m) return `${capWord(m[1])} ${m[2]}`;
    m = t.match(new RegExp(`^${YEAR}$`)); if (m) return t;
    return t;
  }
  // "Summer 2025" → "Jun 2025" as a start, "Aug 2025" as an end: application forms want a month (a winter graduation is December)
  const SEASON_MONTH = { start: { spring: 'Jan', summer: 'Jun', fall: 'Sep', autumn: 'Sep', winter: 'Jan' }, end: { spring: 'May', summer: 'Aug', fall: 'Dec', autumn: 'Dec', winter: 'Mar' } };
  function seasonal(tok, which, edu) {
    const m = String(tok || '').match(/^(spring|summer|fall|autumn|winter) ((?:19|20)\d{2})$/i);
    if (!m) return tok;
    const s = m[1].toLowerCase();
    return `${edu && which === 'end' && s === 'winter' ? 'Dec' : SEASON_MONTH[which][s]} ${m[2]}`;
  }
  // a later, more exact date for the same thing: "2026" then "May 2026" → "May 2026"
  const finer = (a, b) => (!a ? b : (b && /^\d{4}$/.test(a) && b.endsWith(' ' + a) ? b : a));
  // Pull the dates out of a line: { rest, start, end, single, expected }
  function takeDates(line) {
    let rest = line, start = '', end = '', single = '', expected = false;
    const mr = rest.match(MONTH_RANGE_RE);
    const r = !mr && rest.match(RANGE_RE);
    if (mr) { start = normDate(`${mr[1]} ${mr[3]}`); end = normDate(`${mr[2]} ${mr[3]}`); rest = rest.replace(mr[0], ' '); }
    else if (r) { start = normDate(r[1]); end = normDate(r[2]); rest = rest.replace(r[0], ' '); }
    else {
      const s2 = rest.match(SINCE_RE);
      if (s2) { start = normDate(s2[1]); end = 'Present'; rest = rest.replace(s2[0], ' '); }
      else {
        const s = rest.match(SINGLE_RE);
        if (s) { single = normDate(s[2]); expected = !!s[1] && /expect|anticip|exp\.|est\./i.test(s[1]); rest = rest.replace(s[0], ' '); }
      }
    }
    rest = rest.replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/\(\s*(?:expected|anticipated)\s*\)/i, ' ');
    return { rest: rest.replace(/[ \t]{3,}/g, '   ').replace(/^\s+|\s+$/g, ''), start, end, single, expected };
  }
  const hasDate = l => MONTH_RANGE_RE.test(l) || RANGE_RE.test(l) || ANY_DATE_RE.test(l);

  // ------------------------------------------------------------------------------------------------ places
  // "Cambridge, MA 02138" · "London, United Kingdom" · "P.O. Box AN 1234, Accra, Ghana" · "ADVENTURE WORKS, Chicago, IL"
  // → { city, state, zip, country, text: the place as written, lead: whatever came before the city (a street, an employer) }
  let hintCountry = null;
  function asLocation(s, opts) {
    const t = String(s || '').replace(/^(?:location|based in|address|city|lives? in|residence)\s*:?\s*/i, '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.)]+$/gu, '').replace(/\.$/, '').trim();
    if (!t || t.length > 80 || /@|https?:|\d{7,}/.test(t)) return null;
    if (/^(remote|hybrid|on-?site|virtual|online|worldwide|anywhere)$/i.test(t)) return { text: capWord(t), remote: true, lead: '' };
    if (/^remote\s*[-–(]/i.test(t)) return { text: t, remote: true, lead: '' };
    const one = t.match(/^(?:(\d{4,6})\s+)?([\p{Lu}][\p{L}'’.\- ]*?)\s*\(([^()]+)\)$/u);                      // "Bologna (Italy)", "40121 Bologna (Italy)"
    if (one && countryOf(one[3]) && words(one[2]).length <= 4) return { city: one[2], state: '', zip: one[1] || '', country: countryOf(one[3]), text: `${one[2]} (${one[3]})`, lead: '' };
    const parts = t.split(/\s*,\s*/);
    if (parts.length >= 2) {                                              // "Via Roma 12, 40121 Bologna (Italy)"
      const sub = asLocation(parts[parts.length - 1]);
      if (sub && !sub.remote && sub.zip && parts.length <= 3) return { ...sub, lead: parts.slice(0, -1).join(', '), text: sub.text };
    }
    if (parts.length < 2 || parts.length > 5) return null;
    const placeWord = p => /^[\p{Lu}][\p{L}'’.\- ]*$/u.test(p) && words(p).length <= 4 && !TITLE_WORDS.test(p) && !/\b(university|college|institute|school|inc|llc|ltd|corp|department|bank|group|street|road|avenue|box)\b/i.test(p);
    const result = (cityIdx, extra) => ({ ...extra, city: parts[cityIdx], text: parts.slice(cityIdx).join(', '), lead: parts.slice(0, cityIdx).join(', ') });
    // US / Canada: "City, ST 02138", "City, Massachusetts", "City, MA, USA"
    let tailIdx = parts.length - 1, country = null;
    if (parts.length >= 3 && countryOf(parts[tailIdx]) && !US_STATES[parts[tailIdx]]) { country = countryOf(parts[tailIdx]); tailIdx--; }
    const m = parts[tailIdx].match(/^([A-Za-z][A-Za-z .]*?)\.?(?:\s+(\d{5}(?:-\d{4})?|[A-Z]\d[A-Z]\s?\d[A-Z]\d))?$/);
    if (m && tailIdx >= 1) {
      const code = m[1].trim(); const up = code.toUpperCase();
      const st = code.length === 2 ? (code === up ? US_STATES[up] : null) : STATE_BY_NAME[code.toLowerCase()];
      const pv = code.length === 2 ? (code === up ? PROVINCES[up] : null) : Object.values(PROVINCES).find(p => p.toLowerCase() === code.toLowerCase());
      if ((st || pv) && placeWord(parts[tailIdx - 1]) && (!country || country === (st ? 'United States' : 'Canada'))) return result(tailIdx - 1, { state: st || pv, zip: m[2] || '', country: st ? 'United States' : 'Canada' });
    }
    // "City, Country" / "City, Region, Country"
    const c0 = countryOf(parts[parts.length - 1]);
    // no country written, but the phone number says which ("Pune, Maharashtra 411005" with +91)
    if (!c0 && opts && opts.hint && hintCountry && hintCountry !== 'United States' && parts.length >= 2) {
      const lastP = parts[parts.length - 1]; const reg = lastP.match(/^([\p{Lu}][\p{L} .'-]*?)\s+(\d{4,6}|[A-Z0-9]{2,4}\s?[A-Z0-9]{3})$/u);   // the region has a postal code after it
      if (reg && placeWord(parts[parts.length - 2]) && words(reg[1]).length <= 3) return result(parts.length - 2, { state: reg[1], zip: reg[2] || '', country: hintCountry });
    }
    const c = c0;
    if (c && placeWord(parts[parts.length - 2] || '')) {
      const regionOk = parts.length >= 3 && placeWord(parts[parts.length - 3]) && !/\d/.test(parts[parts.length - 3]);
      const region = regionOk && (STATE_BY_NAME[parts[parts.length - 3].toLowerCase()] || parts.length === 3) ? parts[parts.length - 3] : '';
      const cityIdx = parts.length - 2;
      if (region) return { ...result(cityIdx - 1, { state: STATE_BY_NAME[region.toLowerCase()] || '', country: c }), city: parts[cityIdx], region };
      return result(cityIdx, { state: '', country: c });
    }
    return null;
  }
  const EU_STREET_RE = /^(?:(?:via|viale|piazza|corso|vicolo|rue|boulevard|bd|chemin|calle|avenida|avda|carrer|rua|travessa|largo|ulica|ul\.)\s+[\p{L} .'’-]+?\s+\d+[a-z]?|[\p{L} .'’-]+?(?:straße|strasse|str\.|weg|gasse|platz|allee|ring|damm|laan|straat|gracht|plein|gade|vej|gatan|vägen|veien|katu|tie)\s+\d+[a-z]?)$/iu;
  const STREET_RE = /^(?:\d+[A-Za-z]?(?:-\d+)?\s+[\p{L}0-9 .'’-]+?\b(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|court|ct|place|pl|square|sq|terrace|ter|parkway|pkwy|highway|hwy|circle|cir|trail|trl|row|close|crescent|cres|walk|hall|house|mews|gardens|grove|park|plaza|alley|loop|run|path|pike|turnpike|expressway)\b\.?|p\.?\s?o\.?\s+box\s+[\w -]+?)$/iu;

  // ------------------------------------------------------------------------------------------------ identity
  const CREDENTIALS = /(?:,\s*|\s+)(?:ph\.?\s?d\.?|m\.?d\.?|d\.?phil|mba|m\.?b\.?a\.?|cpa|cfa|pmp|p\.?e\.?|esq\.?|m\.?sc\.?|b\.?sc\.?|m\.?s\.?|m\.?a\.?|b\.?a\.?|jr\.?|sr\.?|ii|iii|iv|rn|lcsw|csm|cissp|frm|acca|aca|cima|cfp|cpcu|shrm-cp|shrm-scp|pe|rd|dds|dvm|pharmd|jd|llm|meng|beng)\.?(?=,|\s|$)/gi;
  const NOT_NAME = /\b(resume|résumé|curriculum|vitae|cv|biodata|university|college|institute|school|engineer|engineering|analyst|developer|manager|student|intern|scientist|designer|consultant|summary|profile|objective|experience|education|skills|contact|address|street|avenue|road|email|phone|mobile|linkedin|github|portfolio|website|page|confidential|references|projects|director|specialist|coordinator|assistant|associate|officer|teacher|professor|candidate|graduate|software|marketing|finance|data|research|product)\b/i;
  const PARTICLES = new Set(['de', 'da', 'das', 'do', 'dos', 'du', 'del', 'della', 'der', 'den', 'van', 'von', 'la', 'le', 'bin', 'binti', 'bint', 'al', 'el', 'ibn', 'ter', 'ten', 'st.', 'y', 'mac', 'di']);
  function nameFrom(line) {
    let l = despace(String(line || '').trim());
    const lab = l.match(/^(?:full\s+)?name\s*[:\-]\s*(.+)$/i); if (lab) l = lab[1];
    l = splitCols(l)[0] || '';
    l = l.split(/\s[|•·]\s|\s[–—]\s/)[0];
    l = l.replace(/^(?:mr|mrs|ms|miss|mx|dr|prof|professor|rev|sir|dame)\.?\s+/i, '');
    let preferred = '', pronouns = '';
    l = l.replace(/\s*[(\[]\s*((?:she|he|they|ze|xe|ey|it)\s*\/\s*(?:her|him|them|hir|zir|xem|em|its|hers|his|theirs)(?:\s*\/\s*\w+)?)\s*[)\]]/i, (m, p) => { pronouns = p.replace(/\s+/g, ''); return ' '; });
    l = l.replace(/\s*["“”'‘’(]([A-Z][a-z]+)["“”'‘’)]\s*/, (m, n) => { preferred = n; return ' '; });
    for (let k = 0; k < 4; k++) l = l.replace(CREDENTIALS, '');
    l = l.replace(/[,;]+$/, '').replace(/’/g, "'").trim();
    if (!l || /[@\d/\\:]|,/.test(l) || NOT_NAME.test(l)) return null;
    const ws = words(l);
    if (ws.length < 2 || ws.length > 5) return null;
    const ok = ws.every(w => PARTICLES.has(w.toLowerCase()) || /^[\p{Lu}][\p{L}'’-]*\.?$/u.test(w) || /^[\p{Lu}]\.$/u.test(w));
    if (!ok) return null;
    if (ws.filter(w => !PARTICLES.has(w.toLowerCase()) && w.replace(/\./g, '').length > 1).length < 2) return null;
    const fix = w => (/^[\p{Lu}'’.-]+$/u.test(w) && w.replace(/[^\p{L}]/gu, '').length > 1 ? capWord(w) : w);
    const cap = ws.map(fix);
    let lastStart = cap.length - 1;
    while (lastStart - 1 >= 1 && PARTICLES.has(cap[lastStart - 1].toLowerCase())) lastStart--;
    const r = { firstName: cap[0], middleName: cap.slice(1, lastStart).join(' '), lastName: cap.slice(lastStart).map(w => (PARTICLES.has(w.toLowerCase()) ? w.toLowerCase() : w)).join(' '), preferredName: preferred };
    if (pronouns) r.pronouns = pronouns;
    return r;
  }

  const EMAIL_RE = /(?<![\w.+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![\w-])/g;
  const PHONE_RE = /(?:(?:\+|00)\d{1,3}[\s.\-]*)?(?:\(\d{1,5}\)[\s.\-]*)?\d[\d\s.\-]{5,16}\d(?:\s*(?:x|ext\.?)\s*\d{1,5})?/g;
  function phoneIn(text) {
    for (const m of String(text || '').matchAll(PHONE_RE)) {
      const p = m[0].replace(/\s+/g, ' ').trim(); const digits = p.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15) continue;
      if (new RegExp(`^${YEAR}\\s*[-–]\\s*${YEAR}$`).test(p) || /^\d{4}\s*-\s*\d{4}\s*-\s*\d{4}/.test(p)) continue;   // year ranges, ORCID
      if (!/[\s.\-()+]/.test(p) && digits.length < 10) continue;
      const before = text.slice(Math.max(0, m.index - 12), m.index);
      if (/(orcid|id|box|zip|postal|ssn|passport|nin|isbn|doi)\W*$/i.test(before)) continue;
      return p;
    }
    return '';
  }

  // ------------------------------------------------------------------------------------------------ degrees
  const DEGREES = [
    [/\b(?:doctor of philosophy|ph\.\s?d\.?|phd|d\.\s?phil\.?|dphil)(?=[\s,.;:()–—-]|$)/i, 'Doctor of Philosophy', 'doctorate'],
    [/\b(?:doctor of medicine|m\.d\.)(?=[\s,;:()]|$)|\bMD(?=\s*(?:,|\(|\s+(?:candidate|program)|$))/, 'Doctor of Medicine', 'doctorate'],
    [/\b(?:juris doctor|j\.d\.)(?=[\s,;:()]|$)|\bJD(?=\s*(?:,|\(|\s+candidate|$))/, 'Juris Doctor', 'doctorate'],
    [/\bdoctor of (education|pharmacy|nursing practice|business administration|dental (?:surgery|medicine)|veterinary medicine|psychology|public health)\b/i, m => 'Doctor of ' + titleCase(m[1]), 'doctorate'],
    [/\b(?:master(?:'s|s)? of business administration|(?:executive\s+)?m\.\s?b\.\s?a\.?|e?MBA)(?=[\s,;:()–—-]|$)/i, 'Master of Business Administration', 'master'],
    [/\bmaster(?:'s|s)? of science\b|\b(?:M\.\s?S\.|M\.\s?Sc\.?|MSc\.?|MS)(?=[\s,;:()–—-]|$)(?!\s+(?:office|word|excel|teams|access|project|powerpoint|outlook|dynamics))/, 'Master of Science', 'master'],
    [/\bmaster(?:'s|s)? of arts\b|\b(?:M\.\s?A\.|MA)(?=\s*(?:\(|,|in\b|–|—|-\s|[A-Z][a-z]))(?<!,\s?MA)/, 'Master of Arts', 'master'],
    [/\bmaster(?:'s|s)? of (engineering|fine arts|public health|public policy|public administration|education|laws|philosophy|research|finance|social work|architecture|music|computer science|data science|business analytics|information systems|economics|management|accounting|applied science|international affairs|liberal arts)\b/i, m => 'Master of ' + titleCase(m[1]), 'master'],
    [/\b(?:M\.?\s?Eng\.?|MEng)(?=[\s,;:()–—-]|$)/, 'Master of Engineering', 'master'],
    [/\b(?:M\.?\s?Phil\.?|MPhil)(?=[\s,;:()–—-]|$)/, 'Master of Philosophy', 'master'],
    [/\b(?:MPH|M\.P\.H\.)(?=[\s,;:()]|$)/, 'Master of Public Health', 'master'],
    [/\b(?:MPP|M\.P\.P\.)(?=[\s,;:()]|$)/, 'Master of Public Policy', 'master'],
    [/\b(?:MPA|M\.P\.A\.)(?=[\s,;:()]|$)/, 'Master of Public Administration', 'master'],
    [/\b(?:MFA|M\.F\.A\.)(?=[\s,;:()]|$)/, 'Master of Fine Arts', 'master'],
    [/\b(?:M\.?\s?Ed\.?|MEd)(?=[\s,;:()]|$)/, 'Master of Education', 'master'],
    [/\b(?:LL\.?\s?M\.?)(?=[\s,;:()]|$)/, 'Master of Laws', 'master'],
    [/\b(?:MRes|M\.Res\.)(?=[\s,;:()]|$)/, 'Master of Research', 'master'],
    [/\b(?:M\.?\s?Fin\.?|MFin|MSF)(?=[\s,;:()]|$)/, 'Master of Finance', 'master'],
    [/\b(?:MSW|M\.S\.W\.)(?=[\s,;:()]|$)/, 'Master of Social Work', 'master'],
    [/\bmaster(?:'s|s)?(?:\s+degree)?\b/i, "Master's degree", 'master'],
    [/\bbachelor(?:'s|s)?(?:\s+degree)? of arts\b/i, 'Bachelor of Arts', 'bachelor'],
    [/\bbachelor(?:'s|s)?(?:\s+degree)? of science\b/i, 'Bachelor of Science', 'bachelor'],
    [/\bbachelor(?:'s|s)?(?:\s+degree)? of (business administration|engineering|technology|commerce|fine arts|laws|music|education|architecture|nursing|social work|applied science|computer science|economics|accountancy|accounting|pharmacy|design|medicine and surgery|dental surgery|management|public health|journalism)\b/i, m => 'Bachelor of ' + titleCase(m[1]), 'bachelor'],
    [/\b(?:B\.?\s?B\.?\s?A\.?)(?=[\s,;:()–—-]|$)/, 'Bachelor of Business Administration', 'bachelor'],
    [/\b(?:B\.?\s?F\.?\s?A\.?)(?=[\s,;:()–—-]|$)/, 'Bachelor of Fine Arts', 'bachelor'],
    [/\b(?:B\.?\s?Eng\.?|BEng|B\.E\.)(?=[\s,;:()–—-]|$)/, 'Bachelor of Engineering', 'bachelor'],
    [/\b(?:B\.?\s?Tech\.?|BTech)(?=[\s,;:()–—-]|$)/, 'Bachelor of Technology', 'bachelor'],
    [/\b(?:B\.?\s?Com\.?|BCom)(?=[\s,;:()–—-]|$)/, 'Bachelor of Commerce', 'bachelor'],
    [/\b(?:LL\.?\s?B\.?)(?=[\s,;:()–—-]|$)/, 'Bachelor of Laws', 'bachelor'],
    [/\b(?:B\.?\s?Arch\.?)(?=[\s,;:()–—-]|$)/, 'Bachelor of Architecture', 'bachelor'],
    [/\b(?:B\.?\s?Mus\.?|BMus)(?=[\s,;:()–—-]|$)/, 'Bachelor of Music', 'bachelor'],
    [/\b(?:B\.?\s?Ed\.?|BEd)(?=[\s,;:()–—-]|$)/, 'Bachelor of Education', 'bachelor'],
    [/\bBSN(?=[\s,;:()–—-]|$)/, 'Bachelor of Science in Nursing', 'bachelor'],
    [/\b(?:B\.\s?S\.(?:\s?[A-Z]\.){0,3}|B\.\s?Sc\.?|BSc\.?|S\.B\.|BS[A-Z]{0,3}|BS)(?=[\s,;:()–—-]|$)/, 'Bachelor of Science', 'bachelor'],
    [/\b(?:B\.\s?A\.|A\.\s?B\.|BA)(?=[\s,;:()–—-]|$)(?<!,\s?BA)|\bAB(?=\s+(?:in|candidate)\b)/, 'Bachelor of Arts', 'bachelor'],
    [/\bbachelor(?:'s|s)?(?:\s+degree)?\b|\bundergraduate degree\b/i, "Bachelor's degree", 'bachelor'],
    [/\b(?:grado|licenciatura|licenciado|licenciada|licence|bacharelado|laurea triennale|diplomado)\b/i, "Bachelor's degree", 'bachelor'],
    [/\b(?:m[aá]ster|maestr[ií]a|mestrado|laurea magistrale)\b/i, "Master's degree", 'master'],
    [/\b(?:doctorado|doctorat|doutorado|dottorato)\b/i, 'Doctor of Philosophy', 'doctorate'],
    [/\bassociate(?:'s|s)? (?:degree )?of (arts|science|applied science)\b/i, m => 'Associate of ' + titleCase(m[1]), 'associate'],
    [/\b(?:A\.A\.S\.|AAS)(?=[\s,;:()]|$)/, 'Associate of Applied Science', 'associate'],
    [/\b(?:A\.A\.)(?=[\s,;:()]|$)/, 'Associate of Arts', 'associate'],
    [/\b(?:A\.S\.)(?=[\s,;:()]|$)/, 'Associate of Science', 'associate'],
    [/\bassociate(?:'s|s)? degree\b/i, "Associate's degree", 'associate'],
    [/\b(?:high school diploma|international baccalaureate|ib diploma|a-?levels?|gcses?|igcse|wassce|ssce|abitur|baccalaur[ée]at|matriculation|class\s+(?:x|xii|10|12)(?:th)?|hsc|ssc|higher secondary|senior secondary)\b/i, null, 'secondary']
  ];
  function titleCase(s) { return String(s).split(/\s+/).map((w, i) => (i && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : capWord(w))).join(' '); }
  function degreeOf(text) {
    let best = null;
    for (const [re, canon, level] of DEGREES) {
      const m = re.exec(text);
      if (!m) continue;
      if (!best || m.index < best.index || (m.index === best.index && m[0].length > best.raw.length)) best = { index: m.index, raw: m[0], degree: typeof canon === 'function' ? canon(m) : canon, level };
    }
    return best;
  }
  const MAJOR_STOP = new RegExp(`\\s*(?:[,;|(·•]|\\s[–—-]\\s|\\s{2,}|\\bwith\\b|\\bminors?\\b|\\bc?gpa\\b|\\bexpected\\b|\\bclass of\\b|\\bhonou?rs\\b|\\bcum laude\\b|\\bmagna\\b|\\bsumma\\b|\\bfirst[- ]class\\b|\\bdistinction\\b|\\bconcentration\\b|${DTOK})`, 'i');
  function majorAfter(text, deg) {
    let rest = text.slice(deg.index + deg.raw.length);
    rest = rest.replace(/^\s*\((?:hons?\.?|honou?rs|[A-Z]{2,6})\)/i, '').replace(/^\s*(?:candidate|student|program(?:me)?|degree)\b/i, '').replace(/^\s*[-–—]\s*[A-Z][A-Za-z]{1,4}\.?(?=\s*[,·]|\s*$)/, '');
    const pm = rest.match(/^\s*\(([A-Z][^()]{2,60})\)/);                       // "B.Tech (Computer Science and Engineering)"
    if (pm && !/hons|honou?rs/i.test(pm[1]) && !SCHOOL_RE.test(pm[1])) return pm[1].trim();
    let m = rest.match(/^\s*(?:degree\s+)?(?:in|of|en|em)\s+(.+)$/i) || rest.match(/^\s*[,:–—-]\s*(.+)$/) || rest.match(/^\s+([A-Z&].+)$/);
    if (!m) return '';
    let major = m[1].split(MAJOR_STOP)[0].replace(/\s+(?:candidate|student)$/i, '').trim();
    if (!major || SCHOOL_RE.test(major) || major.length > 70 || !/^[A-Z&]/.test(major) || ANY_DATE_RE.test(major)) return '';
    return major.replace(/\.$/, '');
  }

  // ------------------------------------------------------------------------------------------------ education
  function parseEducation(lines) {
    const L = [];
    for (const raw of lines) {                                            // re-join a school name the column wrapped ("Lakeshore State" / "University")
      const l = raw.trim(); if (!l) continue;
      const prev = L[L.length - 1];
      if (prev && /^(university|college|institute|school|polytechnic|of technology|of [A-Z][a-z]+)\b/i.test(l) && l.length < 40 && !SCHOOL_RE.test(prev) && prev.length < 40 && !hasDate(prev) && !/[.:;]$/.test(prev)) { L[L.length - 1] = prev + ' ' + l; continue; }
      L.push(l);
    }
    // A school whose name has no "University" / "College" in it ("HEC Paris", "Sciences Po", "Wharton"): a short proper name
    // on the line above its degree, or before it on the same line ("HEC Paris — Master in Management")
    const SMALLW = "of|the|and|for|de|du|des|la|le|di|da|del|der|für|&";
    const NAME_SHAPE = new RegExp(`^(?:[\\p{Lu}][\\p{L}&.'’-]*|${SMALLW})(?:\\s+(?:[\\p{Lu}][\\p{L}&.'’-]*|${SMALLW}))*$`, 'u');
    const nameLike = x => {
      const t = clean(x);
      return t.length >= 3 && t.length <= 60 && !/[\d:@/]/.test(t) && words(t).length <= 6 && /^[\p{Lu}]/u.test(t) && NAME_SHAPE.test(t) && !US_STATES[t]
        && !degreeOf(t) && !QUALIFICATION_LINE.test(t) && !titleScore(t) && !asLocation(t) && !CITY_WORDS.has(t.toLowerCase()) && !countryOf(t)
        && !/\b(cum laude|magna|summa|honou?rs|distinction|dean'?s|list|scholar|award|prize|exchange|abroad)\b/i.test(t);
    };
    const schoolAbove = new Set();
    for (let i = 0; i + 1 < L.length; i++) {
      const line = stripBullet(L[i]), next = takeDates(stripBullet(L[i + 1])).rest;
      const nd = degreeOf(next);
      if (!nd || nd.level === 'secondary' || SCHOOL_RE.test(line) || degreeOf(line) || hasDate(line)) continue;
      if (next.split(/\s{3,}|\s[|•·]\s|\s[–—]\s|,\s*/).some(x => SCHOOL_RE.test(x) && !degreeOf(x))) continue;   // the next line names its own school
      if (nameLike(line.split(/\s{3,}|\s[|•·]\s/)[0])) schoolAbove.add(i);
    }
    const entries = []; let cur = null;
    for (const [idx, raw] of L.entries()) {
      const line = stripBullet(raw);
      const cols = splitCols(line);
      if (cols.length >= 2 && cols.every(c => /^(qualification|degree|course|program(me)?|institute|institution|university|board(\s*\/\s*university)?|college|school|year(s)?|year of passing|passing year|duration|percentage|marks|grade|result|score|cgpa|gpa|cgpa\s*\/\s*%|%|class|stream|specialization|major|location|dates?)$/i.test(c.replace(/[^A-Za-z/% ]/g, '').trim()))) continue;
      const d = takeDates(line);
      const body = d.rest;
      const deg = degreeOf(body);
      // a line about a qualification ("Relevant coursework …", "GPA …") — unless it starts with the school's name
      const qualSeg = x => QUALIFICATION_LINE.test(x) && !/^(the\s+)?[\p{Lu}][\p{L}.'&-]*(\s+[\p{Lu}][\p{L}.'&-]*)*\s+(university|college|institute)\b/iu.test(x)
        && !(/^(?:The\s+)?[\p{Lu}][\p{L}.'&-]*(?:\s+(?:[\p{Lu}][\p{L}.'&-]*|of|the|and|for|de))*\s+(?:School|Academy|Polytechnic|Seminary)\b/u.test(x) && !/\b(certificate|examination|exams?|board|diploma)\b/i.test(x))   // "London School of Economics — General Course", not "… Senior School Certificate Examination"
        && !/^(the\s+)?(university|college|institute|school|academy|polytechnic) of\s+\S/iu.test(x);
      const qual = qualSeg(body);
      const forced = schoolAbove.has(idx);
      const school = forced || (!/^(relevant\s+)?course/i.test(body) && body.split(/\s{3,}|\s[|•·]\s/).some(x => SCHOOL_RE.test(x) && !qualSeg(x)));
      const startNew = !cur || (school && cur.school) || (deg && deg.level !== 'secondary' && cur.degree && !school && !cur.pendingSchool)
        || (deg && deg.level === 'secondary' && cur.level && cur.level !== 'secondary');
      if (startNew) { cur = { lines: [], school: '', degree: '', level: '', major: '', minor: '', gpa: '', gpaScale: '', start: '', end: '', expected: false, location: '' }; entries.push(cur); }
      cur.lines.push(line);
      if (d.start || d.end) { if (!cur.start && !cur.end) { cur.start = d.start; cur.end = d.end; } else if (!cur.end) cur.end = d.end; }   // a second range (an exchange term) doesn't move the degree's dates
      else if (d.single && (!qual || deg)) { cur.end = finer(cur.end, d.single); cur.expected = cur.expected || d.expected || /expect|anticipat/i.test(line); }   // "IB Diploma … Jun 2023"
      else if (d.single && /graduat|expected|anticipated|class of|conferred/i.test(line)) { cur.end = finer(cur.end, d.single); cur.expected = cur.expected || d.expected || /expect|anticipat/i.test(line); }
      if (school && !cur.school) {
        const segs = body.split(/\s{3,}|\s[|•·]\s|\s[–—]\s/).map(clean).filter(Boolean);
        let si = segs.findIndex(s => SCHOOL_RE.test(s) && !qualSeg(s)); if (si < 0) si = segs.findIndex(s => SCHOOL_RE.test(s));
        if (si < 0 && forced) si = 0;
        const seg = segs[si] || body;
        const pieces = splitParenAware(seg, /\s*,\s*/);
        let pi = pieces.findIndex(p => SCHOOL_RE.test(p) && !degreeOf(p));
        if (pi < 0) pi = pieces.findIndex(p => SCHOOL_RE.test(p));
        if (pi < 0) pi = 0;
        let name = pieces[pi] || seg;
        if (/^university of california$/i.test(name) && pieces[pi + 1] && /^(berkeley|los angeles|san diego|davis|irvine|santa barbara|santa cruz|riverside|merced|san francisco)$/i.test(pieces[pi + 1])) name += ', ' + pieces[++pi];
        cur.school = smartCase(clean(name));
        const after = pieces.slice(pi + 1).filter(p => !degreeOf(p) && !ANY_DATE_RE.test(p));
        const locText = [...after, ...segs.slice(si + 1).filter(s => !degreeOf(s))].map(clean).filter(Boolean);
        for (let k = 0; k < locText.length && !cur.location; k++) {
          const two = locText.slice(k, k + 3).join(', ');
          const loc = asLocation(two) || asLocation(locText.slice(k, k + 2).join(', '));
          if (loc) cur.location = loc.text.replace(/,\s*(United States|USA|US)$/i, '');
          else if (/^[\p{Lu}][\p{L}.' -]+$/u.test(locText[k]) && words(locText[k]).length <= 3 && !SCHOOL_RE.test(locText[k]) && !TITLE_WORDS.test(locText[k])) cur.location = locText[k];
        }
        cur.pendingSchool = false;
      }
      if (deg && !cur.degree) {
        cur.degree = deg.degree || ''; cur.level = deg.level;
        if (deg.level === 'secondary') cur.qualification = clean(deg.raw);
        const mj = deg.degree ? majorAfter(body, deg) : '';
        if (mj) cur.major = mj;
        if (!cur.school && deg.level !== 'secondary') {                   // "HEC Paris — Master in Management", "Wharton, B.S. Economics"
          const segs2 = body.split(/\s{3,}|\s[|•·]\s|\s[–—]\s|\s-\s|,\s*/).map(clean).filter(Boolean);
          const di = segs2.findIndex(s => degreeOf(s));
          const ok = s => nameLike(s) && !(cur.major && (cur.major.includes(s) || s.includes(cur.major)));
          const cand = di > 0 ? segs2.slice(0, di).reverse().find(ok) : (di === 0 ? segs2.slice(1).find(ok) : null);
          if (cand) cur.school = smartCase(cand);
        }
        if (!cur.school) cur.pendingSchool = true;
      }
      const conc = body.match(/\b(?:concentration|major|field of study|specialization|specialisation)s?\s*(?:in|:)\s*([^,;|(\n]+)/i);
      if (conc && !cur.major) cur.major = clean(conc[1].split(MAJOR_STOP)[0]);
      const mi = body.match(/\b(?:[Mm]inors?|MINORS?|[Ss]econdary(?: [Ff]ield)?)\s*(?:in|IN|:)?\s*([A-Z][^,;|(\n]*)/);
      if (mi && !cur.minor) cur.minor = clean(mi[1].split(/\s*(?:[;|(]|\bc?gpa\b|\s{2,}|\s[–—-]\s)/i)[0]).replace(/\.$/, '');
      const g = body.match(/\b(?:cumulative\s+|overall\s+|major\s+)?c?gpa\b\s*[:\-=]?\s*(\d{1,2}\.\d{1,3})(?:\s*(?:\/|out of)\s*(\d{1,2}(?:\.\d{1,2})?))?/i)
        || body.match(/(\d\.\d{1,3})\s*\/\s*(4(?:\.0+)?|5(?:\.0+)?|10(?:\.0+)?)\s*(?:c?gpa)?\b/i)
        || body.match(/(?<![\d.])(\d{1,2}\.\d{1,2})\s*(?:\/\s*(10|4|5)(?:\.0+)?\s*)?c?gpa\b/i);
      if (g && !cur.gpa) {
        cur.gpa = g[1];
        const v = parseFloat(g[1]); const scale = g[2] ? parseFloat(g[2]) : (v > 5 ? 10 : v > 4 ? 5 : 4);
        if (Math.abs(scale - 4) > 0.001 && v <= scale) cur.gpaScale = String(scale);
      }
    }
    for (const e of entries) {
      const text = e.lines.join('\n');
      const cw = text.match(/(?:relevant\s+)?(?:course\s?work|courses)\s*(?:include)?\s*[:\-–]\s*([\s\S]+?)(?=\n[A-Z][A-Za-z ]{2,30}:|\n•|$)/i);
      if (cw) e.coursework = cw[1].replace(/\s*\n\s*/g, ' ').replace(/\.$/, '').trim();
      if (!e.degree && e.level !== 'secondary' && /\b(diploma)\b/i.test(text)) e.level = 'secondary';
      if (/^(Master of Business Administration|Bachelor of Business Administration)$/.test(e.degree) && !e.major) e.major = e.degree === 'Master of Business Administration' ? 'Business Administration' : '';
      e.secondary = e.level === 'secondary' || (SECONDARY_RE.test(e.school) && !/^(doctorate|master|bachelor|associate)$/.test(e.level)) || (!e.degree && /\bsixth form\b/i.test(e.school));
      e.start = seasonal(e.start, 'start', true); e.end = seasonal(e.end, 'end', true);
      delete e.pendingSchool;
    }
    return entries.filter(e => e.school || e.degree);
  }

  // ------------------------------------------------------------------------------------------------ jobs, activities, projects
  function isProse(l) {
    const w = words(l); if (w.length < 6) return false;
    if (/\s{3,}/.test(l)) return false;
    const lower = w.filter(x => /^[a-z(]/.test(x)).length;
    if (w.length >= 8 && lower / w.length >= 0.45) return true;
    return /[.!?]$/.test(l) && w.length >= 6 && lower / w.length >= 0.3 && !RANGE_RE.test(l);
  }
  const DANGLING = /(?:\b(?:a|an|the|and|or|of|to|with|for|in|on|by|from|using|through|into|via|as|at|that|which|while|across|over|under|per|than|including|such as|both|between|within|without|plus)|[,&/+-])$/i;
  function isContinuation(l, prev) {
    if (!prev || RANGE_RE.test(l) || /\s{3,}/.test(l)) return false;
    if (/^[a-z0-9(&$%+\-–]/.test(l)) return true;
    if (DANGLING.test(prev.trim())) return true;
    const w = words(l);
    if (prev.length >= 70 && !/[.!?;:]$/.test(prev) && w.length <= 12 && /[.!?)]$/.test(l) && !ANY_DATE_RE.test(l)) return true;
    return !/[.!?;:]$/.test(prev) && w.length >= 3 && w.filter(x => /^[a-z(]/.test(x)).length / w.length >= 0.5 && !ANY_DATE_RE.test(l);
  }
  const segmentsOf = (s, project) => splitParenAware(s, project ? /\s{3,}|\s\|\s/ : /\s{3,}|\s[|•·]\s|\s[–—]\s|\s-\s/).map(clean).filter(Boolean);

  function makeEntry(hdr, kind) {
    const e = { company: '', title: '', location: '', start: '', end: '', description: '' };
    const parts = [];
    for (const [i, raw] of hdr.entries()) {
      const d = takeDates(raw);
      if ((d.start || d.end) && !e.start && !e.end) { e.start = d.start; e.end = d.end; }
      else if (d.single && !e.start && !e.end) { e.start = d.single; if (kind !== 'project') e.end = d.single; }
      const segs = segmentsOf(d.rest, kind === 'project');
      segs.forEach((s, j) => {
        const loc = kind !== 'project' && asLocation(s);
        if (loc && !e.location) { e.location = loc.text; if (loc.lead) parts.push({ text: loc.lead, line: i }); return; }
        if (kind !== 'project' && j > 0 && !e.location && /^[\p{Lu}][\p{L}.' -]+$/u.test(s) && words(s).length <= 3 && !titleScore(s) && !orgScore(s) && /\s{3,}/.test(d.rest)) { e.location = s; return; }
        if (kind !== 'project' && j > 0 && !e.location && CITY_WORDS.has(s.toLowerCase())) { e.location = s; return; }   // "Data Intern | Monzo | London"
        parts.push({ text: s, line: i });
      });
    }
    if (kind !== 'project') { e.start = seasonal(e.start, 'start'); e.end = seasonal(e.end, 'end'); }
    if (kind === 'project') {
      const first = parts[0] ? parts[0].text : '';
      const pm = first.match(/^(.*?)\s*\(([^()]{2,80})\)$/);
      e.name = (pm && /,|^[A-Z][\w.#+ -]{0,20}$/.test(pm[2]) ? pm[1] : first).trim();
      e.tech = (pm && /,|^[A-Z][\w.#+ -]{0,20}$/.test(pm[2]) ? pm[2] : (parts[1] ? parts[1].text : '')).trim();
      delete e.company; delete e.title; delete e.location;
      return e;
    }
    let title = '', company = '';
    if (parts.length === 1) {
      const p = parts[0].text;
      const at = p.match(/^(.+?)\s+(?:at|@)\s+(.+)$/);
      if (at && titleScore(at[1])) { title = at[1]; company = at[2]; }
      else {
        let pieces = splitParenAware(p, /\s*,\s*/);
        if (pieces.length >= 3 && !e.location) {
          const two = asLocation(pieces.slice(-2).join(', '));
          if (two) { e.location = two.text; pieces = pieces.slice(0, -2); }
          else if (/^[\p{Lu}][\p{L}.' -]+$/u.test(pieces[pieces.length - 1]) && words(pieces[pieces.length - 1]).length <= 3 && !titleScore(pieces[pieces.length - 1]) && !orgScore(pieces[pieces.length - 1])) { e.location = pieces.pop(); }
        }
        if (pieces.length >= 2) {
          let ti = 0, best = -1;
          pieces.forEach((x, k) => { const sc = titleScore(x) - orgScore(x); if (sc > best) { best = sc; ti = k; } });
          if (best <= 0 && orgScore(pieces[0]) > titleScore(pieces[0])) ti = pieces.length - 1;
          if (ti === 0) { title = pieces[0]; company = pieces.slice(1).join(', '); }
          else { company = pieces.slice(0, ti).join(', '); title = pieces.slice(ti).join(', '); }
        } else if (titleScore(p) > orgScore(p)) title = p; else company = p;
      }
    } else if (parts.length >= 2) {
      const sc = parts.map(x => ({ ...x, t: titleScore(x.text), o: orgScore(x.text) }));
      let ti = 0, best = -Infinity;
      sc.forEach((x, k) => { const v = x.t - x.o + (k === 1 ? 0.1 : 0); if (v > best) { best = v; ti = k; } });
      title = sc[ti].text;
      const rest = sc.filter((x, k) => k !== ti);
      let ci = 0; let bo = -Infinity; rest.forEach((x, k) => { const v = x.o - x.t; if (v > bo) { bo = v; ci = k; } });
      company = rest[ci].text;
      const extra = rest.filter((x, k) => k !== ci).map(x => x.text);
      if (extra.length) title = [title, ...extra].join(', ');
    }
    // "Humongous Insurance Ghana Ltd., Accra" / "Lucerne Publishing, Seattle": a place after the employer's name
    if (company && !e.location) {
      const pieces = splitParenAware(company, /\s*,\s*/);
      if (pieces.length >= 2) {
        const two = pieces.length >= 3 && asLocation(pieces.slice(-2).join(', '));
        const lastP = pieces[pieces.length - 1];
        const oneLoc = !two && asLocation(lastP);
        if (two) { e.location = two.text; company = pieces.slice(0, -2).join(', '); }
        else if (oneLoc && !oneLoc.lead) { e.location = oneLoc.text; company = pieces.slice(0, -1).join(', '); }
        else if (/^[\p{Lu}][\p{L}.' -]+$/u.test(lastP) && words(lastP).length <= 2 && !orgScore(lastP) && !titleScore(lastP)) { e.location = lastP; company = pieces.slice(0, -1).join(', '); }
      }
    }
    const keepDot = c => /(^|\s)(?:[\p{L}]\.){1,}[\p{L}]?\.?$|\b(inc|ltd|co|corp|jr|sr|st|bros|assn|intl)\.$/iu.test(c);
    const pc = company && !e.location && company.match(/^(.*\S)\s*\(([\p{Lu}][\p{L} .,'-]+)\)$/u);       // "Contoso Capital (Dubai)"
    if (pc && (asLocation(pc[2]) || (words(pc[2]).length <= 3 && !titleScore(pc[2]) && !orgScore(pc[2]) && !/^[A-Z]{2,6}$/.test(pc[2])))) { e.location = pc[2]; company = pc[1]; }
    e.title = smartCase(clean(title)); e.company = smartCase(clean(company).replace(/\.$/, m => (keepDot(clean(company)) ? m : '')));
    return e;
  }

  function parseEntries(lines, kind) {
    const DURATION = /^\(?\s*(?:\d+\s+(?:years?|yrs?|months?|mos?)\b\s*)+\)?$|^less than a year$/i;
    const L = lines.map(l => l.replace(/\s+$/, '').replace(/\s*\(\s*(?:\d+\s+(?:years?|yrs?|months?|mos?)\s*)+\)\s*$/i, ''))
      .filter(l => l.trim() && !/^[-=_~*.]{3,}$/.test(l.trim()) && !DURATION.test(l.trim()) && !/^(business or sector|type of business|sector|industry|reference|supervisor|may contact)\b/i.test(l.trim()));
    const entries = []; let header = []; let cur = null;
    const flush = () => { if (header.length) { cur = makeEntry(header, kind); cur._desc = []; entries.push(cur); header = []; } };
    const lastDesc = () => (cur && cur._desc.length ? cur._desc[cur._desc.length - 1] : null);
    for (const line of L) {
      if (isBullet(line)) {
        flush();
        if (!cur) { cur = makeEntry([], kind); cur._desc = []; entries.push(cur); }
        cur._desc.push(stripBullet(line));
        continue;
      }
      if (!header.length && cur && cur._desc.length && isContinuation(line, lastDesc())) { cur._desc[cur._desc.length - 1] += ' ' + line.trim(); continue; }
      if (isProse(line) && (header.length || cur)) {
        flush();
        const prev = lastDesc();
        if (prev && !/[.!?;:]$/.test(prev) && /^[a-z0-9(]/.test(line)) cur._desc[cur._desc.length - 1] += ' ' + line.trim();
        else cur._desc.push(line.trim());
        continue;
      }
      const dated = h => takeDates(h).rest !== h.trim() || RANGE_RE.test(h) || SINCE_RE.test(h);
      const lineHasDate = dated(line);
      const headerHasDate = header.some(dated);
      const lastDated = header.length && dated(header[header.length - 1]);
      const placeOnly = !lineHasDate && !!asLocation(line.trim()) && !/\s{3,}/.test(line);
      if (header.length && lineHasDate && headerHasDate) flush();
      else if (placeOnly && headerHasDate && header.length < 5) { /* "Austin, Texas, United States" under the dates */ }
      else if (header.length >= 2 && lastDated && !lineHasDate && kind !== 'project') flush();
      else if (header.length >= 3 && headerHasDate && !lineHasDate && kind !== 'project') flush();
      else if (header.length >= 4) flush();
      else if (header.length && kind === 'project' && !lineHasDate && headerHasDate) flush();
      header.push(line.trim());
    }
    flush();
    // an employer heading with several roles under it: "A. Datum Corporation, Milwaukee" then "Program Manager", "Project Coordinator"
    for (let i = 0; i < entries.length; i++) {
      const g = entries[i];
      if (kind !== 'project' && g.company && !g.title && !g._desc.length && entries[i + 1] && entries[i + 1].title && !entries[i + 1].company) {
        for (let j = i + 1; j < entries.length && !entries[j].company && entries[j].title; j++) { entries[j].company = g.company; if (!entries[j].location) entries[j].location = g.location; }
        entries.splice(i, 1); i--;
      }
    }
    if (kind === 'work') for (let i = 1; i < entries.length; i++) { const e = entries[i], prev = entries[i - 1]; if (!e.company && e.title && prev.company && (e.start || e.end)) e.company = prev.company; }
    for (const e of entries) { e.description = e._desc.map(x => x.replace(/\s{2,}/g, ' ').trim()).filter(Boolean).join('\n'); delete e._desc; }
    return entries.filter(e => (kind === 'project' ? e.name : (e.company || e.title)) && (e.start || e.end || e.description || kind === 'project'));
  }

  // ------------------------------------------------------------------------------------------------ skills & languages
  const SKILL_PREFIX = /^(?:(?:highly\s+)?(?:proficient|experienced|skilled|familiar|competent|expert|fluent|comfortable)\s+(?:in|with|at|using)|(?:working|strong|basic|good|solid|advanced)?\s*knowledge\s+of|experience\s+(?:in|with)|ability\s+to\s+use|use\s+of)\s+/i;
  function skillItems(body) {
    const out = [];
    for (let item of splitParenAware(body, /\s*[,;]\s*|\s+[•·|▪◦]\s+|\s{3,}|^[•▪]\s*/)) {
      item = item.replace(/^[•▪◦·*-]\s*/, '').replace(/\.$/, '').trim();
      if (!item) continue;
      const pm = item.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
      let inner = [];
      if (pm) { item = pm[1].trim(); if (!PROFICIENCY.test(pm[2]) && !/^\d/.test(pm[2])) inner = pm[2].split(/\s*[,;/]\s*/); }
      item = item.replace(SKILL_PREFIX, '');
      for (const x of [item, ...inner]) {
        const ands = /\s(?:and)\s/.test(x) && !/&/.test(x) ? x.split(/\s+and\s+/) : [x];
        for (let y of (ands.every(a => words(a).length <= 2) ? ands : [x])) {
          y = y.replace(SKILL_PREFIX, '').replace(/^(?:and|&)\s+/i, '').replace(/[.:]$/, '').trim();
          if (!y || y.length > 40 || words(y).length > 4) continue;
          if (/^(strong|good|excellent|great|effective|proven|ability|able|highly|detail|team|self|hard|quick|fast|willing|eager)\b/i.test(y) && words(y).length >= 2) continue;
          if (/\bskills?$/i.test(y) && words(y).length >= 2) continue;
          if (PROFICIENCY.test(y) && words(y).length === 1) continue;
          out.push(y);
        }
      }
    }
    return out;
  }
  function spokenItems(body) {
    const out = [];
    for (const item of splitParenAware(body, /\s*[,;]\s*|\s+[•·|▪]\s+|\s{3,}|\s+and\s+/)) {
      let name = item.replace(/^[•▪◦*-]\s*/, '').replace(/[●○◉◯★☆✦✧■□▪▫◆◇⬤]+/g, ' ').replace(/\s*[(:\-–—|/].*$/, '').replace(/\s+(native|fluent|bilingual|conversational|proficient|professional|basic|beginner|elementary|intermediate|advanced|limited|working|full|mother tongue|nativo|nativa|materna|fluido|avanzado|intermedio|b[aá]sico|natif|courant|langue maternelle|muttersprache|flie[sß]end|\d(?:\/\d)?|[abc][12])\b.*$/i, '').trim();
      if (LANG_EN[fold(name).toLowerCase()]) name = LANG_EN[fold(name).toLowerCase()];
      const k = name.toLowerCase();
      const hit = SPOKEN.includes(k) ? k : (SPOKEN.includes(k.split(/\s+/)[0]) ? k.split(/\s+/)[0] : null);
      if (hit) out.push(hit === 'asl' ? 'American Sign Language' : titleCase(hit));
    }
    return out;
  }
  const looksSpoken = body => { const items = splitParenAware(body, /\s*[,;]\s*|\s+[•·|]\s+|\s{3,}/).filter(Boolean); if (!items.length) return false; const hits = spokenItems(body).length; return hits >= Math.max(1, Math.ceil(items.length * 0.6)); };

  function parseSkillLines(lines, sectionType) {
    const res = { skills: [], spoken: [], interests: [], certs: [], coursework: '' };
    const logical = [];
    let prevLabel = false;
    for (const raw of lines) {
      const l = raw.trim(); if (!l) { prevLabel = false; continue; }
      const labelled = /^(?:•\s*)?[A-Z][A-Za-z0-9 &/+().'-]{1,40}:\s*\S/.test(l);
      const prev = logical[logical.length - 1];
      if (prev && !labelled && !isBullet(l) && (/[,;&/]$/.test(prev) || (prevLabel && /^[a-z]/.test(l)) || (prev.length >= 35 && /[,·•|]/.test(prev) && /[,·•|]/.test(l) && !/[.!?]$/.test(prev)))) { logical[logical.length - 1] = prev + (/[,;&/]$/.test(prev) ? ' ' : ' ') + l; continue; }
      logical.push(l); prevLabel = labelled;
    }
    // "Languages: Python, Java; Frameworks: React" — two labelled lists on one line
    const pieces = logical.flatMap(l => stripBullet(l).split(/\s*(?:;|\s[|•·]\s)\s*(?=[A-Z][A-Za-z0-9 &/+().'-]{1,30}:\s*\S)/));
    for (const l0 of pieces) {
      let body = stripBullet(l0), label = '';
      const m = body.match(/^([A-Za-z][A-Za-z0-9 &/+().'-]{1,40}?)\s*:\s*(.+)$/);
      if (m) { label = m[1]; body = m[2]; }
      else {
        const cols = splitCols(body);
        if (/^(understanding|speaking|writing|listening|reading|spoken interaction|spoken production|\s)+$/i.test(cols.join(' '))) continue;
        if (cols.length >= 2 && spokenItems(cols[0]).length === 1 && cols.slice(1).every(c => /^([ABC][12]\s*)+$/.test(c))) { res.spoken.push(...spokenItems(cols[0])); continue; }   // "English   C1   C1   B2"
        if (cols.length >= 2 && /^(mother tongues?|native languages?|other languages?|languages?(?: known| spoken)?|digital skills|computer skills|technical skills|it skills|job-related skills|organi[sz]ational(?: \/ managerial)? skills|communication(?: and interpersonal)? skills|driving licen[cs]e|software|tools|programming|frameworks?)(?:\(s\))?$/i.test(cols[0])) { label = cols[0]; body = cols.slice(1).join(', '); }
      }
      const lab = label.toLowerCase();
      if (/interest|hobb|passion/.test(lab) || (!label && sectionType === 'interests')) { res.interests.push(body); continue; }
      if (/certif|licen|accredit/.test(lab)) { res.certs.push(body); continue; }
      if (/award|honou?r|achievement|publication/.test(lab)) continue;
      if (/course/.test(lab)) { res.coursework = body; continue; }
      if (/^(soft|personal|interpersonal|transferable|organi[sz]ational|communication|driving)\b/.test(lab)) continue;
      if (/mother tongue|native language/.test(lab)) { res.spoken.push(...spokenItems(body)); continue; }
      if (/language|spoken|fluen|linguistic/.test(lab) || (!label && sectionType === 'languages')) {
        if (looksSpoken(body) || (sectionType === 'languages' && !label)) { res.spoken.push(...spokenItems(body)); continue; }
        res.skills.push(...skillItems(body)); continue;
      }
      if (!label && looksSpoken(body)) { res.spoken.push(...spokenItems(body)); continue; }
      if (sectionType === 'languages') continue;
      res.skills.push(...skillItems(body));
    }
    return res;
  }
  const uniq = arr => { const seen = new Set(); return arr.filter(x => { const k = String(x).toLowerCase(); if (!x || seen.has(k)) return false; seen.add(k); return true; }); };

  // ------------------------------------------------------------------------------------------------ main
  function parse(text) {
    hintCountry = null; dayFirst = false;
    const secs = sectionsOf(text);
    const out = { experiences: [], projects: [], skills: [], education: [] };
    const all = secs.flatMap(s => s.lines);
    const get = (...types) => secs.filter(s => types.includes(s.type));
    const linesOf = (...types) => get(...types).flatMap(s => s.lines);

    // ---- name: the top lines, a "Name:" label, or (two-column layouts) the first name-like line before a contact line
    let who = null;
    const top = secs[0].lines.filter(l => l.trim());
    for (const l of top.slice(0, 10)) { who = nameFrom(l); if (who) break; }
    if (!who) {
      const one = l => /^[\p{Lu}][\p{L}'’-]+$/u.test(despace(l).trim()) && !NOT_NAME.test(despace(l)) && !headingOf(l);
      for (let i = 0; i + 1 < Math.min(top.length, 6) && !who; i++) if (one(top[i]) && one(top[i + 1])) who = nameFrom(despace(top[i]).trim() + ' ' + despace(top[i + 1]).trim());
    }
    if (!who) for (const l of all) { if (/^\s*(?:full\s+)?name\s*[:\-]/i.test(l)) { who = nameFrom(l); if (who) break; } }
    if (!who) for (const s of secs) { for (const l of s.lines.slice(0, 3)) { const n = nameFrom(l); if (n && !/[a-z]{2,}\s[a-z]/.test(l)) { who = n; break; } } if (who) break; }
    // a Spanish CV: two surnames ("Lucía Ramírez Ortega" → last name "Ramírez Ortega")
    const spanish = secs.some(x => /^(experiencia|formacion|educacion|habilidades|idiomas|competencias|datospersonales|estudios|conocimientos|proyectos)/.test(fold(x.title).toLowerCase().replace(/[^a-z]/g, '')));
    if (who && spanish && who.middleName && !/\./.test(who.middleName)) { const mids = who.middleName.split(' '); who.lastName = mids.pop() + ' ' + who.lastName; who.middleName = mids.join(' '); }
    if (who) {
      out.firstName = who.firstName; out.lastName = who.lastName; if (who.middleName) out.middleName = who.middleName; if (who.preferredName) out.preferredName = who.preferredName; if (who.pronouns) out.pronouns = who.pronouns;
      out.fullName = [who.firstName, who.middleName, who.lastName].filter(Boolean).join(' ');
    }

    // ---- contact: the top, contact and personal-details blocks, the "Links:" line; never the references
    const refLines = new Set(linesOf('references'));
    const contactLines = [...top, ...linesOf('contact', 'personal'), ...all.filter(l => /^Links:\s/.test(l))];
    const notRefs = all.filter(l => !refLines.has(l));
    const contactText = contactLines.join('\n').replace(/(\+?\d{1,3}\s*)?\(\d{2,4}\)\s*\n\s*(?=\d)/g, m => m.replace(/\s*\n\s*/, ' '));
    const emails = contactText.match(EMAIL_RE) || notRefs.join('\n').match(EMAIL_RE) || [];
    if (emails[0]) out.email = emails[0].replace(/^mailto:/i, '');
    const labelled = contactLines.map(l => l.match(/^(?:•\s*)?(?:phone|tel(?:ephone)?|mobile|cell(?:phone)?|mob|contact(?: number)?|ph)\s*(?:no\.?|number)?\s*[:.]?\s*(.+)$/i)).find(Boolean);
    const phone = (labelled && phoneIn(labelled[1])) || phoneIn(contactText.replace(EMAIL_RE, ' ').replace(/https?:\/\/\S+|www\.\S+/g, ' ')) || phoneIn(notRefs.slice(0, 40).join('\n').replace(EMAIL_RE, ' '));
    if (phone) out.phone = phone;
    hintCountry = phoneCountry(phone);
    const urlText = notRefs.join('\n');
    const li = urlText.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/(?:in|pub)\/([A-Za-z0-9_%\-.]+)/i);
    if (li) out.linkedin = 'https://www.linkedin.com/in/' + li[1].replace(/[.)]+$/, '');
    const gh = urlText.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))(?![\w-])/i);
    if (gh && !/^(features|about|orgs|topics|marketplace|sponsors|settings|login|join|explore|pricing)$/i.test(gh[1])) out.github = 'https://github.com/' + gh[1];
    else { const io = urlText.match(/(?:https?:\/\/)?([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\.github\.io\b/i); if (io) out.github = 'https://github.com/' + io[1]; }   // GitHub Pages: <user>.github.io
    const siteCands = [];
    for (const l of [...contactLines, ...notRefs.filter(l => /\b(website|portfolio|homepage|personal site|blog)\b\s*:?/i.test(l))]) {
      for (const m of l.matchAll(/\b(?:https?:\/\/[^\s|,;()<>]+|www\.[^\s|,;()<>]+|(?<![@\w.-])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|dev|me|co|ai|app|xyz|site|tech|page|design|art|info|blog|online|studio|website|portfolio|codes|is|so|cv|uk|ca|de|fr|in)(?:\/[^\s|,;()<>]*)?(?![\w@]))/gi)) {
        const u = m[0].replace(/[.,)]+$/, '');
        if (/linkedin\.com|github\.com|mailto:|@|facebook\.com|twitter\.com|x\.com\/|instagram\.com|orcid\.org|scholar\.google/i.test(u) && !/github\.io/i.test(u)) continue;
        if (out.email && out.email.toLowerCase().endsWith(u.toLowerCase().replace(/^https?:\/\/(www\.)?/, ''))) continue;
        siteCands.push(/^https?:\/\//i.test(u) ? u : 'https://' + u);
      }
    }
    if (siteCands[0]) out.website = siteCands[0].replace(/\/$/, '');

    // ---- where they live (contact block only — not the school or a job)
    const segs = [];
    const joinedContact = [];
    for (const l of contactLines) { const prev = joinedContact[joinedContact.length - 1]; if (prev && /,\s*$/.test(prev) && /^[A-Z0-9]/.test(l.trim()) && l.trim().length < 40) joinedContact[joinedContact.length - 1] = prev.trim() + ' ' + l.trim(); else joinedContact.push(l); }
    for (const l of joinedContact) {
      const t = l.replace(/^([A-Za-z .]{2,30}:)\s{2,}/, '$1 ');
      if (/^(?:•\s*)?(date of birth|dob|birth|born|age|nationality|citizenship|gender|sex|marital|religion|state of origin|hometown|place of birth|id|passport|national id|ghana card|ssn|next of kin|languages?|hobbies)\b/i.test(t)) continue;
      const am = t.match(/^(?:•\s*)?(?:home\s+|permanent\s+|current\s+|postal\s+|residential\s+)?(?:address|location|based in|residence|lives in)\s*[:\-]?\s*(.+)$/i);
      if (am) { segs.push({ text: am[1], strong: true }); continue; }
      for (const s of t.split(/\s{3,}|\s[|•·]\s|\s[–—]\s|^•\s/)) segs.push({ text: s });
    }
    let place = null, street = '', unit = '';
    for (const { text: s0 } of segs) {
      const s = s0.replace(/^[^\p{L}\p{N}(+]+/u, '').trim();
      if (!s || EMAIL_RE.test(s) || /https?:|www\.|linkedin|github/i.test(s)) { EMAIL_RE.lastIndex = 0; continue; }
      EMAIL_RE.lastIndex = 0;
      const loc = asLocation(s, { hint: true });
      if (loc && !place) { place = loc; if (loc.lead && (/\d|\bbox\b/i.test(loc.lead))) { const sp = loc.lead.split(/\s*,\s*/); street = street || sp[0]; unit = unit || sp.slice(1).join(', '); } continue; }
      const pieces = s.split(/\s*,\s*/);
      if (!street && (STREET_RE.test(pieces[0]) || EU_STREET_RE.test(pieces[0]))) { street = pieces[0]; if (pieces[1] && /^(apt|apartment|suite|ste|unit|#|room|rm|floor|fl|flat|building|bldg)\b/i.test(pieces[1])) unit = pieces[1]; }
    }
    dayFirst = !!((place && place.country && place.country !== 'United States') || (hintCountry && hintCountry !== 'United States'));
    if (place && !place.remote) {
      if (place.city) out.city = place.city;
      if (place.state) out.state = place.state;
      if (place.zip) out.zip = place.zip;
      if (place.country) out.country = place.country;
      out.location = [place.city, place.state, place.country].filter(Boolean).join(', ');
    }
    if (street) { out.address1 = street.replace(/\.$/, '').replace(/^p\.?\s?o\.?\s+box/i, 'P.O. Box'); if (unit) out.address2 = unit; }
    // the phone's country code, as forms' "Country phone code" lists show it: "United Kingdom (+44)"
    if (hintCountry) {
      const cc = String(phone).replace(/^\s*(?:\+|00)/, '').match(/^\d{1,3}/)[0];
      for (const len of [3, 2, 1]) if (cc.length >= len && CALLING[cc.slice(0, len)] === hintCountry) { out.phoneCountryCode = `${cc.slice(0, len) === '1' && out.country === 'Canada' ? 'Canada' : hintCountry} (+${cc.slice(0, len)})`; break; }
    } else if (phone && /^(United States|Canada)$/.test(out.country || '')) {
      const dg = phone.replace(/\D/g, ''); if (dg.length === 10 || (dg.length === 11 && dg[0] === '1')) out.phoneCountryCode = `${out.country} (+1)`;
    }

    // ---- education
    const edu = parseEducation(linesOf('education'));
    const main = edu.find(e => !e.secondary && (e.degree || /university|college|institute|polytechnic|school of/i.test(e.school))) || edu.find(e => !e.secondary);
    out.education = [main, ...edu.filter(e => e !== main)].filter(Boolean).map(e => {
      const x = { school: e.school, location: e.location, degree: e.degree || (e.secondary ? 'High School Diploma' : ''), qualification: e.secondary ? e.qualification : '', major: e.major, minor: e.minor, gpa: e.gpa, start: e.start, end: e.end };
      if (e.secondary) x.level = 'secondary';
      for (const k of Object.keys(x)) if (x[k] == null || x[k] === '') delete x[k];
      return x;
    });
    if (main) {
      if (main.school) out.school = main.school;
      if (main.location) out.schoolLocation = main.location;
      if (main.degree) out.degree = main.degree;
      if (main.level && main.level !== 'secondary') out.educationLevel = { doctorate: 'Doctorate', master: "Master's", bachelor: "Bachelor's", associate: "Associate's" }[main.level];
      if (main.major) out.major = main.major;
      if (main.minor) out.minor = main.minor;
      if (main.gpa) { out.gpa = main.gpa; if (main.gpaScale) out.gpaScale = main.gpaScale; }
      const endTok = main.end && main.end !== 'Present' ? main.end : '';
      const em = endTok.match(/^([A-Z][a-z]{2}) (\d{4})$/), ey = endTok.match(/\d{4}/);
      const sm = (main.start || '').match(/^([A-Z][a-z]{2}) (\d{4})$/), sy = (main.start || '').match(/\d{4}/);
      if (em) { out.gradMonth = MONTHS[monthIndex(em[1])]; out.gradYear = em[2]; } else if (ey) out.gradYear = ey[0];
      const season = endTok.match(/^(Spring|Summer|Fall|Autumn|Winter) (\d{4})$/); if (season) out.gradMonth = { Spring: 'May', Summer: 'August', Fall: 'December', Autumn: 'December', Winter: 'December' }[season[1]];
      if (sm) { out.startMonth = MONTHS[monthIndex(sm[1])]; out.startYear = sm[2]; } else if (sy) out.startYear = sy[0];
      if (main.coursework) out.coursework = main.coursework;
    }
    const hs = edu.find(e => e.secondary && e.school);
    if (hs) out.highSchool = hs.school;

    // ---- experience, projects, activities
    out.experiences = parseEntries(linesOf('experience'), 'work');
    out.projects = parseEntries(linesOf('projects'), 'project');
    const actLines = linesOf('activities');
    const acts = actLines.some(l => RANGE_RE.test(l) || SINCE_RE.test(l)) ? parseEntries(actLines.filter(l => !/^(also|other|additional|memberships?)\s*:/i.test(l)), 'activity') : [];
    const extraActs = actLines.map(l => l.match(/^(?:also|other|additional|memberships?)\s*:\s*(.+)$/i)).filter(Boolean).map(m => m[1].trim());
    if (acts.length) out.activitiesText = [...acts.map(a => (a.company && a.title ? `${a.company} (${a.title})` : a.company || a.title)), ...extraActs].join('; ');
    else if (actLines.length) {
      const joined = []; for (const l of actLines.filter(x => x.trim())) { const t = stripBullet(l).trim(); if (joined.length && !isBullet(l) && /[,;]$/.test(joined[joined.length - 1])) joined[joined.length - 1] += ' ' + t; else if (joined.length && !isBullet(l) && /^[a-z(]/.test(t)) joined[joined.length - 1] += ' ' + t; else joined.push(t); }
      out.activitiesText = joined.join('; ').replace(/\s+/g, ' ').replace(/;\s*;/g, ';').slice(0, 600);
    }
    const current = out.experiences.find(e => /present/i.test(e.end)) || out.experiences[0];
    if (current) { if (current.company) out.currentCompany = current.company; if (current.title) out.currentTitle = current.title; }

    // ---- skills, spoken languages, interests, certifications
    const sk = parseSkillLines(linesOf('skills', 'other'), 'skills');
    const lg = parseSkillLines(linesOf('languages'), 'languages');
    const it = parseSkillLines(linesOf('interests'), 'interests');
    const skills = uniq(sk.skills);
    if (skills.length) out.skills = skills.slice(0, 80);
    const labelledLangs = notRefs.map(l => stripBullet(l).match(/^(?:languages?(?:\s+(?:known|spoken))?|spoken languages?|mother tongues?(?:\(s\))?|native languages?|linguistic skills?)\s*(?::|\s{3,})\s*(.+)$/i)).filter(Boolean).flatMap(m => spokenItems(m[1]));
    const spoken = uniq([...lg.spoken, ...sk.spoken, ...labelledLangs]);
    if (spoken.length) { out.languages = spoken; out.otherLanguages = spoken.filter(x => !/^english$/i.test(x)).join(', '); }
    else out.otherLanguages = '';
    const interests = [...sk.interests, ...it.interests].join('; ').trim();
    if (interests) out.interests = interests.replace(/\.$/, '');
    const certLines = linesOf('certifications').map(stripBullet).map(l => l.trim()).filter(Boolean);
    const certs = [...certLines, ...sk.certs];
    if (certs.length) out.certifications = certs.join('; ');
    // "SAT: 1520 (Math 800, EBRW 720)" · "ACT 34" on a resume (finance resumes list them): the total, when it can be one
    { const edu = notRefs.join('\n');
      // (the total right after the test's name: "SAT Math 800" is a section, "Student ACT 2 committee" is no score)
      const sat = edu.match(/\bSAT\b(?:\s*(?:score|total|superscore|composite|I))?\s*[:\-–(]?\s*(1[0-6]\d0|[4-9]\d0)\b(?!\s*\/\s*800)/i);
      const act = edu.match(/\bACT\b(?:\s*(?:[Ss]core|[Cc]omposite|[Tt]otal|[Ss]uperscore))?\s*[:\-–(]?\s*([1-3]\d)\b(?=\s*(?:$|[;,.)|\/]|\(|SAT\b|GPA\b))/m);
      if (sat && +sat[1] >= 400 && +sat[1] <= 1600) out.satScore = sat[1];
      if (act && +act[1] >= 11 && +act[1] <= 36) out.actScore = act[1]; }
    // an "Honors & Awards" section: one per line, as written (Settings → Honors and awards)
    const honors = linesOf('awards').map(stripBullet).map(l => l.replace(/\s+/g, ' ').trim()).filter(l => l.length >= 3 && l.length <= 200);
    if (honors.length) out.honors = uniq(honors).slice(0, 12).join('\n');
    if (!out.coursework) { const cw = linesOf('coursework').map(stripBullet).join(', ').replace(/\s+/g, ' ').trim() || sk.coursework; if (cw) out.coursework = cw.replace(/\.$/, ''); }

    // ---- summary and headline
    const sum = linesOf('summary').map(l => stripBullet(l).trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    if (sum) out.summary = sum.slice(0, 1200);
    if (who) {
      const i = top.findIndex(l => nameFrom(l));
      const next = top[i + 1];
      if (i >= 0 && next) {
        const h = next.split(/\s[|•·]\s|\s{3,}/)[0].trim();
        if (h && words(h).length <= 8 && !/@|\d{3}|https?:|www\./.test(h) && !asLocation(h) && !STREET_RE.test(h.split(',')[0]) && /[a-z]/.test(h) && (titleScore(h) || /student|candidate|graduate|engineering|design|marketing|finance|science/i.test(h))) out.headline = h;
      }
    }
    return out;
  }

  globalThis.APResume = { parse, tidy, sectionsOf, asLocation, degreeOf, nameFrom };
})();
