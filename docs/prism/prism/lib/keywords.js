/* ApplyPilot keyword match: pulls the skills and qualifications a job description asks for and checks
   which of them your resume already shows (like Simplify's "Keywords Score").
   Local and instant; no network. Classic script: attaches to globalThis.APKeywords. */
(function () {
  // [canonical, aliases (regex source, case-insensitive), weight]   weight: 3 hard skill, 2 domain, 1 soft skill
  const H = 3, D = 2, S = 1;
  const DICT = [
    // ---- programming & engineering
    ['Python', 'python', H], ['Java', 'java(?!\\s*script)', H], ['JavaScript', 'javascript|\\bjs\\b|ecmascript', H], ['TypeScript', 'typescript|\\bts\\b', H],
    ['C++', 'c\\+\\+|cpp', H], ['C#', 'c#|c sharp', H], ['Go', 'golang|go \\(golang\\)', H], ['Rust', 'rust', H], ['Kotlin', 'kotlin', H], ['Swift', 'swift(?!\\s*code)', H],
    ['Scala', 'scala', H], ['Ruby', 'ruby', H], ['PHP', 'php', H], ['MATLAB', 'matlab', H], ['SQL', 'sql(?!ite)|structured query language', H],
    ['NoSQL', 'nosql', D], ['PostgreSQL', 'postgres(ql)?', H], ['MySQL', 'mysql', H], ['MongoDB', 'mongo(db)?', H], ['Redis', 'redis', D],
    ['HTML/CSS', 'html5?|css3?', D], ['React', 'react(\\.?js)?(?! native)', H], ['React Native', 'react native', H], ['Next.js', 'next\\.?js', H], ['Angular', 'angular(js)?', H], ['Vue', 'vue(\\.?js)?', H],
    ['Node.js', 'node(\\.?js)?', H], ['Express', 'express\\.?js', D], ['Django', 'django', H], ['Flask', 'flask', H], ['FastAPI', 'fastapi', H], ['Spring', 'spring (boot|framework)', H], ['.NET', '\\.net|asp\\.net', H],
    ['REST APIs', 'rest(ful)?( apis?| services| web services)?(?=\\W)|apis?\\b', D], ['GraphQL', 'graphql', D], ['gRPC', 'grpc', D], ['Microservices', 'micro-?services?', D],
    ['Git', 'git(?!hub|lab)', D], ['CI/CD', 'ci\\s*/\\s*cd|continuous (integration|delivery|deployment)', D], ['Docker', 'docker|containeri[sz](ed|ation)', D], ['Kubernetes', 'kubernetes|k8s', D], ['Terraform', 'terraform', D],
    ['AWS', 'aws|amazon web services', H], ['Azure', 'azure', H], ['GCP', 'gcp|google cloud', H], ['Linux', 'linux|unix', D], ['Shell scripting', 'bash|shell script(ing)?|powershell', D],
    ['Distributed systems', 'distributed systems?', D], ['Data structures', 'data structures?', D], ['Algorithms', 'algorithms?', D], ['Object-oriented programming', 'object[- ]oriented|\\boop\\b', D],
    ['System design', 'system design|software architecture', D], ['Unit testing', 'unit test(s|ing)?', D], ['Test automation', '(test|testing) automation|automated test(s|ing)?|automation framework', D],
    ['Selenium', 'selenium', H], ['Pytest', 'pytest', H], ['JUnit', 'junit', H], ['Jest', 'jest', H], ['Cypress', 'cypress', H], ['Playwright', 'playwright', H],
    ['QA / quality assurance', 'quality assurance|\\bqa\\b|software quality', D], ['Debugging', 'debug(ging)?|troubleshoot(ing)?', D], ['Agile', 'agile|scrum|kanban', D], ['Jira', 'jira', S],
    ['Machine learning', 'machine learning|\\bml\\b', H], ['Deep learning', 'deep learning|neural networks?', H], ['NLP', 'natural language processing|\\bnlp\\b', H], ['Computer vision', 'computer vision', H],
    ['LLMs', 'large language models?|\\bllms?\\b', H], ['Generative AI', 'generative ai|gen ?ai', D], ['PyTorch', 'pytorch', H], ['TensorFlow', 'tensorflow', H], ['scikit-learn', 'scikit-?learn|sklearn', H],
    ['pandas', 'pandas', H], ['NumPy', 'numpy', H], ['Spark', 'spark|pyspark', H], ['Hadoop', 'hadoop', D], ['Airflow', 'airflow', D], ['ETL', '\\betl\\b|data pipelines?', D],
    ['Data analysis', 'data analy(sis|tics|ze|zing)|analy[sz]e (large )?data', D], ['Data visualization', 'data visuali[sz]ation|dashboards?', D], ['Statistics', 'statistic(s|al)', D], ['A/B testing', 'a\\s*/\\s*b test(s|ing)?|experimentation', D],
    ['Tableau', 'tableau', H], ['Power BI', 'power ?bi', H], ['Looker', 'looker', H], ['Excel', '(microsoft |ms )?excel|spreadsheets?', H], ['VBA', '\\bvba\\b|visual basic', H], ['PowerPoint', 'powerpoint', D],
    ['Snowflake', 'snowflake', D], ['Databricks', 'databricks', D], ['iOS', '\\bios\\b', H], ['Android', 'android', H], ['Cybersecurity', 'cyber ?security|information security|infosec', D],
    ['Networking', 'networking protocols|tcp/ip|computer networks?', D], ['Cloud computing', 'cloud (computing|platforms?|services|infrastructure)', D], ['Embedded systems', 'embedded( systems| software)?|firmware', D],
    ['Operating systems', 'operating systems?', D], ['Concurrency', 'concurren(cy|t)|multi-?thread(ed|ing)', D], ['Performance optimization', 'performance (optimization|tuning)|optimi[sz]e performance', D],
    ['Prompt engineering', 'prompt engineering', D], ['RAG', 'retrieval[- ]augmented|\\brag\\b', D],
    // ---- finance, accounting, economics
    ['Financial modeling', 'financial model(s|ing|ling)?|three[- ]statement model', H], ['Valuation', 'valuations?', H], ['DCF', '\\bdcf\\b|discounted cash flows?', H], ['LBO', '\\blbo\\b|leveraged buyouts?', H],
    ['M&A', 'm\\s*&\\s*a|mergers? (and|&) acquisitions?', H], ['Comparable companies', 'comparable compan(y|ies)|trading comps|\\bcomps\\b', D], ['Precedent transactions', 'precedent transactions?', D],
    ['Financial statements', 'financial statements?|income statement|balance sheet|cash flow statement', D], ['Accounting', 'accounting', D], ['GAAP', 'gaap', D], ['IFRS', 'ifrs', D],
    ['FP&A', 'fp\\s*&\\s*a|financial planning (and|&) analysis', H], ['Budgeting', 'budget(s|ing)?', D], ['Forecasting', 'forecast(s|ing)?', D], ['Corporate finance', 'corporate finance', D],
    ['Investment banking', 'investment banking', D], ['Equity research', 'equity research', D], ['Private equity', 'private equity', D], ['Venture capital', 'venture capital', D],
    ['Asset management', 'asset management|investment management', D], ['Portfolio management', 'portfolio (management|construction|analysis)', D], ['Risk management', 'risk (management|analysis|assessment)', D],
    ['Credit analysis', 'credit (analysis|risk|underwriting)|underwriting', D], ['Fixed income', 'fixed income|bonds?', D], ['Equities', 'equit(y|ies) markets?|\\bequities\\b|stocks', D], ['Derivatives', 'derivatives?|options pricing|futures', D],
    ['Trading', 'trading|market making|trader', D], ['Quantitative analysis', 'quantitative (analysis|research|methods|skills)|\\bquant\\b', D], ['Econometrics', 'econometric(s)?', D], ['Regression', 'regressions?', D],
    ['Time series', 'time[- ]series', D], ['Monte Carlo', 'monte carlo', D], ['Bloomberg', 'bloomberg', H], ['Capital IQ', 'capital ?iq|capiq', H], ['FactSet', 'factset', H], ['PitchBook', 'pitchbook', D],
    ['Due diligence', 'due diligence', D], ['Pitch books', 'pitch (books?|decks?|materials)|client presentations?', D], ['Audit', 'audit(s|ing)?', D], ['Tax', '\\btax(es|ation)?\\b', D],
    ['Reconciliation', 'reconcil(e|iation|iations)', D], ['General ledger', 'general ledger|journal entries', D], ['SAP', '\\bsap\\b', D], ['QuickBooks', 'quickbooks', D],
    ['Economics', 'economics|economic (analysis|research)', D], ['Market research', 'market research|industry research|competitive analysis', D], ['Probability', 'probability', D],
    ['Linear algebra', 'linear algebra', D], ['Calculus', 'calculus', D], ['Optimization', 'optimization|operations research', D], ['Stata', 'stata', H], ['Financial analysis', 'financial analy(sis|ses|ze)|analy[sz]e financial', D],
    // ---- soft skills
    ['Communication', 'communication|communicate', S], ['Teamwork', 'team ?work|collaborat(e|ion|ive)|team player|cross-functional', S], ['Leadership', 'leadership|lead (a |the )?(team|project)', S],
    ['Problem solving', 'problem[- ]solv(ing|er)|solve (complex )?problems', S], ['Attention to detail', 'attention to detail|detail[- ]oriented', S], ['Time management', 'time management|prioriti[sz](e|ation)|multitask(ing)?|deadlines', S],
    ['Analytical skills', 'analytical', S], ['Critical thinking', 'critical thinking', S], ['Presentation skills', 'presentation skills|present(ing)? (findings|results|to)', S],
    ['Stakeholder management', 'stakeholders?', S], ['Project management', 'project management|manage projects', S], ['Self-starter', 'self[- ]starter|self[- ]motivated|initiative|ownership', S],
    ['Adaptability', 'adaptab(le|ility)|fast[- ]paced|learn quickly|quick learner', S], ['Interpersonal skills', 'interpersonal', S], ['Customer focus', 'customer[- ](service|focus|facing)|client[- ]facing', S]
  ].map(([name, src, w]) => ({ name, w, re: new RegExp('(^|[^a-z0-9+#.])(' + src + ')(?=$|[^a-z0-9+#])', 'gi') }));

  // Ambiguous one-letter languages are only counted when they sit in a list of other languages.
  const SPECIAL = [
    { name: 'R', w: H, test: t => /(python|sql|stata|matlab|sas)[^.\n]{0,40}\bR\b|\bR\b[^.\n]{0,40}(python|sql|stata|matlab|sas)|\bR programming\b|\bRStudio\b/.test(t) },
    { name: 'C', w: H, test: t => /\bC(?![+#])\b[^.\n]{0,4}(\/|,| and | or )[^.\n]{0,20}(c\+\+|java|python|assembly)|\b(?:c\+\+|java|python)[^.\n]{0,12}(,|\/| and | or )\s*C\b(?![+#])/i.test(t) && /\bC\b(?![+#])/.test(t) }
  ];

  // Cut boilerplate that inflates counts (EEO statements, benefits, "about us").
  function trimBoilerplate(text) {
    const t = String(text || '');
    const cut = t.search(/\n\s*(equal (employment )?opportunity|eeo statement|we are an equal|benefits( and perks)?\s*\n|pay transparency|compensation (range|and benefits)\s*\n|privacy (notice|policy)\s*\n|reasonable accommodations?)/i);
    return cut > 400 ? t.slice(0, cut) : t;
  }

  function extract(jobText) {
    const t = trimBoilerplate(jobText);
    const out = [];
    for (const k of DICT) {
      k.re.lastIndex = 0;
      const n = (t.match(k.re) || []).length;
      if (n) out.push({ name: k.name, w: k.w, count: n });
    }
    for (const s of SPECIAL) if (s.test(t)) out.push({ name: s.name, w: s.w, count: 1 });
    return out.sort((a, b) => (b.w - a.w) || (b.count - a.count));
  }

  function has(text, name) {
    const k = DICT.find(x => x.name === name);
    if (k) { k.re.lastIndex = 0; return k.re.test(text); }
    const s = SPECIAL.find(x => x.name === name);
    return s ? s.test(text) : false;
  }

  // Everything a resume "shows": resume text plus the structured profile (skills, coursework, experiences, projects).
  function resumeCorpus(profile) {
    const p = profile || {};
    const bits = [p.resumeText, p.summary, p.headline, p.coursework, p.certifications, p.honors, p.activitiesText];
    if (Array.isArray(p.skills)) bits.push(p.skills.join(', ')); else if (p.skills) bits.push(p.skills);
    for (const e of [].concat(p.experiences || [], p.projects || [])) {
      if (!e) continue;
      bits.push([e.title, e.company, e.name, e.tech, Array.isArray(e.bullets) ? e.bullets.join(' ') : e.bullets, e.description].filter(Boolean).join(' '));
    }
    return bits.filter(Boolean).join('\n');
  }

  function score(jobText, profile) {
    const kws = extract(jobText);
    const corpus = resumeCorpus(profile);
    const weight = k => k.w * (1 + Math.min(k.count - 1, 2) * 0.25);
    let tot = 0, got = 0;
    const matched = [], missing = [];
    for (const k of kws) {
      const w = weight(k); tot += w;
      if (has(corpus, k.name)) { got += w; matched.push(k); } else missing.push(k);
    }
    return { score: kws.length >= 3 ? Math.round(100 * got / tot) : null, matched, missing, total: kws.length };
  }

  globalThis.APKeywords = { extract, score, has, resumeCorpus, trimBoilerplate, DICT_SIZE: DICT.length };
})();
