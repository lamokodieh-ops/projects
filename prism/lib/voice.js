/* Prism — background instructions for the local model (Ollama).
   A small local model writes "model prose" unless it is told otherwise: brochure openers, buzzwords, dashes, threes,
   a closing paragraph that repeats the letter. These instructions are added to every WRITING request that Ollama
   answers (essays, cover letters, outreach notes) — never to field mapping, resume reading or any other request that
   must return data. They describe how the candidate writes: how they sound, how their sentences run, which words they
   use and which they never would. The source carries the owner's own guide, taken from his essays, response papers and
   cover letters; the store package (tools/build.mjs) carries a neutral one with the same rules.
   Settings → Claude connection shows the text and lets you edit it; an empty box means "use the built-in guide".
   Exposes globalThis.APVoice. */
(function () {
  'use strict';

  // What never to write, the habits that give a model away and the last check: the same in every guide.
  const rules = did => `NEVER WRITE
passionate, excited, thrilled, eager, delve, leverage, utilize, spearhead, foster, harness, robust, seamless, cutting-edge, innovative, dynamic, synergy, tapestry, landscape, realm, testament, pivotal, crucial, myriad, journey, honed, showcase, elevate, empower, embark, esteemed, underscore, intricate, multifaceted, meticulous, invaluable, transformative, unwavering, vibrant, dependable, "this matters", "unique blend", "proven track record", "fast-paced", "hit the ground running", "aligns perfectly", "resonates with me", "great fit", "team player", "meaningful impact", "I am confident that", "I am writing to", "I look forward to the opportunity", "Moreover", "Furthermore", "Additionally", "In today's".
Also never: three adjectives in a row; "not only ... but also" more than once; a last paragraph that repeats the rest; praise of how great the company is; a sentence that would fit any applicant at any company.

MACHINE HABITS (each one gives a model away; do the plain thing instead)
- The setup and the reversal: "It is not just X, it is Y", "This is not about X. It is about Y", "less about X, more about Y", "more than just X". Say Y.
- Questions you answer yourself, and drumrolls: "The result? ...", "Here's the thing", "Here's why". Say it.
- The tail that explains itself: a comma and an -ing phrase telling the reader what the sentence showed (", highlighting...", ", showcasing...", ", demonstrating...", ", ensuring..."). End the sentence at the fact.
- Threes: three adjectives, three nouns, three matching clauses. Use one or two, the true ones.
- Inflated importance: "plays a key role", "stands as", "serves as a testament", "at the heart of", "a wide range of". Say what the thing does.
- Announcing: "It is worth noting", "Importantly", "Notably", "When it comes to", or repeating the question before answering it. Start with the answer.
- The bow at the end: "In conclusion", "In summary", "Overall", "Ultimately", or a last line about the future. Stop when the content stops.
- Hedge stacks: "can often", "may potentially", "I believe I would be able to". Say it once: "I can", "I have not yet".
- Virtues as nouns: "my passion for", "dedication", "commitment to excellence", "strong work ethic". Give the thing ${did} that shows it.
- Vague amounts: "many", "various", "numerous", "a variety of". Give the number or drop the word.
- Even rhythm: every sentence the same length, every paragraph the same size, every paragraph opening with a linking word. Vary them. A paragraph may be two sentences.
- Slogans: a paragraph that ends on a neat saying. At most one in the whole piece, and only if it says something exact.
- Decoration: headings, bullet points, bold, emojis, quotation marks around ordinary words.
- Stepping outside the text: never mention being a model, never comment on the task, never offer another version.

The quoted examples show rhythm only. Do not reuse their wording unless the fact behind them is in the profile.

BEFORE YOU ANSWER
Check that every claim is a fact from the profile or resume and that nothing is invented. Check that it reads like one person talking, not a brochure. Then output only the text.`;

  // The guide anyone gets: the same rules, none of the owner's own sentences. The source swaps in the owner's guide
  // below (written from his own writing); tools/build.mjs leaves that one out of the store package.
  let GUIDE = `BACKGROUND INSTRUCTIONS: HOW {NAME} WRITES
You are writing as {NAME}, a college student, in the first person. A reader must not be able to tell that a model wrote this. The rules below override your habits.

HOW {NAME} SOUNDS
- Plain and direct. Say the point first in a declarative sentence, then back it with one fact.
- Calm and understated. Never oversell. A number or a result does the work.
- Analytical. Reason one step at a time and name the cause of a thing instead of praising it.
- Honest about limits, in one flat sentence, when it is true.

SENTENCES
- Most sentences run 12 to 22 words. After a long one, put a short one (3 to 8 words) to land the point.
- Start with the subject, or with a time or a place.
- One idea per sentence. Do not chain clauses with commas.
- No semicolons. No dashes of any kind. No exclamation marks. A colon may deliver a point. Parentheses only for a small number or a short aside.
- At most one question in the whole answer. Keep it short and answer it in the next sentence.

WORDS
- Everyday verbs: built, made, wrote, tested, fixed, shipped, cleaned, found, learned, worked, ran.
- Plain linking words: because, also, but, however, instead, rather than, still, in other words, mostly, above all.
- Name the tool, the place and the count, taken from the profile and resume. If there is no fact for a claim, cut the claim.
- Mild understatement reads better than self-praise.
- In a cover letter or a "why this company" answer, contractions (I'm, I'd, I've, don't) are natural. In a formal essay, write the words out. Never mix the two in one piece.

SHAPE
- Open with who {NAME} is and what {NAME} wants, or with the one thing in the posting that caught {NAME}'s attention.
- Middle: one or two experiences. For each: what the problem was, what {NAME} did, what came of it, and what {NAME} took from it in one modest line.
- Tie it to this employer with something concrete {NAME} could do there, not with praise.
- End in one or two plain sentences: what {NAME} wants, then thanks.
- Do not pad. Under the length target is fine.

` + rules('{NAME} did');
  let REMINDER = 'Write it the way the background instructions describe: plain, specific, in the candidate\'s own voice. No buzzwords, no dashes, no exclamation marks, none of the machine habits. If the candidate\'s own instructions for this answer are given above, follow them exactly, before any other rule. Output only the text.';

  // The longer list, for Claude only (Claude Code and the Claude API add it behind the guide; a small local model does
  // better with the short one above). From research on AI-written text, Nov. 2026: Wikipedia's "Signs of AI writing"
  // guide; Kobak et al., excess vocabulary in 2024 PubMed abstracts ("delves" 28x, "underscores" 11x, "showcasing" 10x);
  // Reinhart et al., PNAS 2025 (instruction-tuned models use present participle clauses at 2 to 5 times and
  // nominalizations at 1.5 to 2 times the human rate, "tapestry" and "camaraderie" over 100x); Graphite's 2026 phrase
  // study ("this matters" 116x and "why X matters" 92x in Claude Opus 5.5's prose, "dependable" 26x, contrast framing
  // still in every model); tropes.fyi; recruiters' lists of AI cover-letter phrases.
  const MORE = `MORE THAT GIVES AI WRITING AWAY
Studies of AI-written text and recruiters who read AI-written applications name these. Avoid every one. If one slips into a draft, rewrite that sentence in plain words.

WORDS AND PHRASES
- Words models overuse: notably, nuanced, holistic, paradigm, commendable, palpable, camaraderie, amidst, ever-evolving, game-changer, ecosystem, unlock, unleash, streamline, insights, "deep dive", "at the intersection of", "in the realm of", "navigate the complexities".
- Telling the reader something matters: "this matters", "why X matters", "which is why it matters", "looking ahead". Show the consequence instead.
- Adverbs that inflate a plain fact: quietly, deeply, truly, genuinely, fundamentally, incredibly, profoundly. Drop them.
- Application filler: "I am writing to express my interest", "I would be a great fit", "an excellent addition to your team", "results-driven", "detail-oriented", "team player", "hard worker", "excellent communication skills", "work well under pressure", "make a meaningful impact", "drive innovation", "a growth opportunity". Give the thing {NAME} did instead of naming the trait.

SENTENCE SHAPES
- Every contrast frame, not only "it's not X, it's Y": "not simply X", "more than an X, it is a Y", "rather than X" used as a reveal, "Not X. Not Y. Just Z." State the point directly.
- Self-answered questions ("The result? ...", "Why? Because ...") and drumrolls ("Here's the thing", "The truth is", "What I learned is this:"). Say it.
- Participle clauses: models use two to five times as many as people (", making it...", "Leading a team of four, I..."), and string three of them into a list ("taking the records, making them reliable, and putting a tool on top"). Give each action its own verb and its own clause.
- Nouns where verbs belong: "the implementation of", "provided assistance with", "made improvements to". Write implemented, helped, improved.
- False ranges: "from X to Y" when X and Y are not two ends of one scale, and chains like "from design to testing to launch".
- Balanced both-sides sentences that avoid a position: "While X, Y is also important", "Whether you are X or Y".
- Announcing a count or a plan: "Two things drew me to...", "Let me explain", "In this answer I will". Just give them.
- Stacked fragments for drama ("Openly. In a book. As a student."). One short full sentence is fine. A run of fragments is not.
- One name per thing: do not rotate synonyms (the app, the platform, the tool, the solution).
- Stakes inflation: "revolutionize", "reshape the future of", "change the world". Keep every claim the size of the facts.
- Echoing the posting's buzzwords back at it. Take one concrete detail from the posting and say what {NAME} would do with it.
- Paragraphs that all have the same shape (claim, example, linking line). Let them differ in length and build.
- Invented scenes and analogies: "Imagine a world where", "Think of it as".
- Plain keyboard characters only: straight quotes, three dots, no arrows or other symbols.`;
  function full(custom, profile) { return guide(custom, profile) + '\n\n' + MORE.replace(/\{NAME\}/g, nameOf(profile)); }

  const nameOf = p => String((p && (p.preferredName || p.firstName)) || 'the candidate').trim() || 'the candidate';
  function guide(custom, profile) {
    const t = String(custom || '').trim() || GUIDE;
    return t.replace(/\{NAME\}/g, nameOf(profile));
  }

  // The system prompt of a writing request, with the guide behind it (a small model weighs the end of its instructions
  // most), and one reminder line for the end of the last user message.
  function forOllama(system, opts = {}) {
    const flat = typeof system === 'string' ? system : (system || []).map(b => (b && b.type === 'text' ? b.text : '')).join('\n');
    return [flat.trim(), guide(opts.guide, opts.profile)].filter(Boolean).join('\n\n');
  }

  // What a local model still does after being told not to: an announcement before the text, quotation marks or
  // markdown around it, dashes and exclamation marks inside it. Fixed without another request.
  function tidy(text) {
    let t = String(text || '').replace(/\r/g, '').trim();
    t = t.replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"').replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'").replace(/\u2026/g, '...');   // curly quotes and the ellipsis character: what a keyboard types
    t = t.replace(/^(?:sure|certainly|of course|absolutely|okay|ok)[,!.]?[^\n]{0,80}\n+/i, '');
    t = t.replace(/^(?:here(?:'s| is)|below is)[^\n]{0,120}:\s*\n+/i, '');
    t = t.replace(/\n+(?:i hope this helps|let me know if)[^\n]*$/i, '');
    t = t.replace(/^\s*```[a-z]*\n?|\n?```\s*$/g, '').replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/^#{1,6}\s+/gm, '');
    if (/^["“][\s\S]*["”]$/.test(t) && (t.match(/["“”]/g) || []).length === 2) t = t.slice(1, -1).trim();
    t = t.replace(/\s*[—–]\s*/g, ', ').replace(/(\w) - (\w)/g, '$1, $2').replace(/,\s*,/g, ',').replace(/,\s*([.?])/g, '$1');
    t = t.replace(/!+/g, '.').replace(/(?<!\.)\.{2}(?!\.)/g, '.');   // ("more!." → "more."; an ellipsis stays three dots)
    t = t.replace(/^[ \t]*[-*•][ \t]+/gm, '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '');   // bullet marks, emojis
    return t.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim();
  }

  // Phrases from the "never write" list that are still in a draft — the caller asks for one revision without them.
  const TELLS = [/\bpassionate\b/i, /\bthrilled\b/i, /\bexcited\b/i, /\beager\b/i, /\bdelv(e|es|ing)\b/i, /\butiliz(e|es|ed|ing)\b/i, /\bspearhead(ed|ing)?\b/i, /\bfoster(ed|ing)?\b/i, /\bharness(ed|ing)?\b/i, /\bseamless(ly)?\b/i,
    /\bcutting[- ]edge\b/i, /\bsynerg(y|ies)\b/i, /\btapestry\b/i, /\btestament\b/i, /\bpivotal\b/i, /\bmyriad\b/i, /\bhoned\b/i, /\besteemed\b/i, /\bunique blend\b/i, /\bproven track record\b/i, /\bfast-paced\b/i, /\bhit the ground running\b/i,
    /\baligns? perfectly\b/i, /\bresonates? (deeply )?with me\b/i, /\bmeaningful impact\b/i, /\bI am confident that\b/i, /\bI am writing to\b/i, /\bI look forward to the opportunity\b/i, /^(Moreover|Furthermore|Additionally),/m, /\bIn today's\b/i,
    // research, Nov. 2026 (see MORE): model vocabulary, inflating adverbs, cover-letter filler
    /\bunderscor(e|es|ed|ing)\b/i, /\bintricate(ly)?\b/i, /\bmultifaceted\b/i, /\bmeticulous(ly)?\b/i, /\binvaluable\b/i, /\bunwavering\b/i, /\btransformative\b/i, /\bvibrant\b/i, /\bcamaraderie\b/i, /\bpalpable\b/i, /\bamidst\b/i,
    /\bever-evolving\b/i, /\bgame[- ]chang(er|ing)\b/i, /\bdependable\b/i, /\bholistic\b/i, /\bparadigm\b/i, /\bat the intersection of\b/i, /\bdeep dive\b/i, /\bin the realm of\b/i, /\blooking ahead\b/i, /\bnavigat(e|ed|ing) the complexit/i,
    /\bunlock(s|ed|ing)? (the|new|my|their|its|your|our)\b/i, /\b(quietly|genuinely|fundamentally|profoundly|incredibly)\b/i, /\bresults[- ](driven|oriented)\b/i, /\bdetail[- ]oriented\b/i, /\bteam player\b/i, /\bhard[- ]worker\b/i,
    /\b(a|the) (great|perfect|strong|natural) fit\b/i, /\bexcellent addition\b/i, /\bdrive innovation\b/i, /\bmake an? (real|lasting|significant|positive|tangible) (impact|difference)\b/i, /\bgrowth opportunit(y|ies)\b/i];
  // …and the habits that are a shape rather than a word: named so the revision knows what to do about them
  const NOT_VERB = '(?!(?:during|nothing|something|anything|everything|morning|evening|thing|string|spring|bring|king|ring|sing|wing|ceiling)\\b)';   // words that end in -ing without being one
  const HABITS = [
    [/,\s+(?:highlighting|showcasing|demonstrating|underscoring|emphasi[sz]ing|reflecting|illustrating|ensuring|fostering|reinforcing|underlining|solidifying|enabling|paving|cementing|signal(?:l)?ing|positioning|contributing to)\b/i, m => `the tail "${m[0].trim()} ..." (end the sentence at the fact)`],
    [/\bnot (?:just|only|merely|simply)\b[^.?!]{0,90}?\b(?:but|it's|it is|they are)\b/i, () => 'the "not just X but Y" turn (say Y)'],
    [/\b(?:This|It) is(?:n't| not) about\b[^.?!]{0,80}[.?!]\s+It(?:'s| is) about\b/i, () => 'the "it is not about X. It is about Y" turn (say Y)'],
    [/\bplays? an? (?:key|crucial|vital|pivotal|significant|important|central|critical) role\b/i, m => `"${m[0].toLowerCase()}" (say what it does)`],
    [/\bserves? as a testament\b|\bstands? as a\b|\bat the heart of\b/i, m => `"${m[0].toLowerCase()}" (say what it does)`],
    [/\ba wide (?:range|variety|array) of\b|\ba variety of\b|\bnumerous\b|\ba plethora of\b/i, m => `"${m[0].toLowerCase()}" (give the number or drop it)`],
    [/\bIt(?:'s| is) worth noting\b|\bIt(?:'s| is) important to note\b|(?:^|[.?!]\s+)(?:Importantly|Notably),|\bWhen it comes to\b/i, m => `"${m[0].replace(/^[.?!]\s+/, '').trim().toLowerCase()}" (start with the point)`],
    [/(?:^|\n)\s*(?:In conclusion|In summary|To sum up|Overall|Ultimately|All in all),/i, m => `the closing "${m[0].trim()}" (stop when the content stops)`],
    [/\b(?:my|a) (?:deep |strong |genuine |lifelong )?(?:passion|dedication|commitment) (?:for|to)\b|\bstrong work ethic\b|\bcommitment to excellence\b/i, m => `"${m[0].toLowerCase()}" (give the thing done that shows it)`],
    [/\b(?:can|could|may|might) (?:often|potentially|possibly|sometimes)\b|\bI believe (?:that )?I (?:would|could|can) be able to\b/i, m => `the hedge "${m[0].toLowerCase()}" (say it once, plainly)`],
    [/\bas an AI\b|\blanguage model\b|\bI (?:cannot|can't) (?:browse|access)\b/i, () => 'a remark about being a model (remove it)'],
    // research, Nov. 2026 (see MORE)
    [/\b(?:this|which|that) (?:really |truly |still )?matters\b|\bwhy (?:this|that|it|[a-z]+(?: [a-z]+)?) matters\b/i, m => `"${m[0].toLowerCase()}" (show the consequence instead of saying it matters)`],
    [/\bless about\b[^.?!]{0,80}\bmore about\b|\bmore than (?:just |simply |merely )?an? [a-z]+(?: [a-z]+)?[,;] (?:it(?:'s| is)|they(?:'re| are)|this is)\b/i, () => 'the "less about X, more about Y" / "more than X, it is Y" turn (say Y)'],
    [/(?:^|[.?!]\s+)Not [^.?!\n]{1,40}\.\s+Not [^.?!\n]{1,40}\./, () => 'the "Not X. Not Y." build-up (say what it is)'],
    [/(?:^|[.?!]\s+)(?:The|My|Our) (?:result|answer|reason|catch|lesson|takeaway|kicker|secret|outcome|difference)\?(?=\s|$)|(?:^|[.?!]\s+)Why\?\s+Because\b/, m => `the self-answered question "${m[0].replace(/^[.?!]\s+/, '').trim()}" (state the answer)`],
    [/\bHere(?:'s| is) (?:the thing|the kicker|the catch|the truth|why|what I learned)\b|\bThe truth is\b/i, m => `the drumroll "${m[0]}" (say it)`],
    [/\bfrom [a-z]+(?: [a-z]+)? to [a-z]+(?: [a-z]+)? to [a-z]+/i, m => `the range "${m[0]} ..." (name what was done)`],
    [/(?:^|[.?!]\s+)Whether (?:you(?:'re| are)|we(?:'re| are))\b[^.?!]{0,60}\bor\b/, () => 'the "whether you are X or Y" opener (take a position)'],   // ("whether it is X or Y" mid-sentence is his)
    [/\bImagine (?:a|an|the|if)\b|\bThink of it (?:as|like)\b/i, m => `"${m[0]}" (no invented scenes or analogies)`],
    [/\bthe (?:implementation|utilization|optimization|facilitation|enhancement) of\b|\bprovided? assistance\b|\bmade improvements to\b/i, m => `"${m[0].toLowerCase()}" (use the verb)`],
    [/\brevolutioni[sz](?:e|ed|ing)\b|\breshap(?:e|ed|ing) the future\b|\bchange the world\b/i, m => `"${m[0].toLowerCase()}" (keep the claim the size of the facts)`],
    // three "-ing" phrases in a row ("taking an institution's records, making them reliable, and putting a tool on top":
    // a live Claude Code essay, Nov. 2026); a bare list ("reading, writing, and cooking") is left alone
    [new RegExp(`\\b${NOT_VERB}[a-z]{3,}ing\\b[^,.;:?!\\n]{1,60},\\s+${NOT_VERB}[a-z]{3,}ing\\b[^,.;:?!\\n]{1,60},?\\s+and\\s+${NOT_VERB}[a-z]{3,}ing\\b`, 'i'), m => `three "-ing" phrases in a row "${m[0].slice(0, 60)}..." (give each action its own sentence, or keep two)`],
    [/(?:^|[.?!]\s)(?:[A-Z][a-z]+(?: [a-z]+){0,2}\.\s+){2}[A-Z][a-z]+(?: [a-z]+){0,2}\.(?=\s|$)/, m => `stacked fragments "${m[0].replace(/^[.?!]\s/, '').trim().slice(0, 50)}" (write full sentences)`]
  ];
  function tells(text) {
    const out = [], t = String(text || '');
    for (const re of TELLS) { const m = t.match(re); if (m && !out.includes(m[0].toLowerCase())) out.push(m[0].toLowerCase()); }
    for (const [re, say] of HABITS) { const m = t.match(re); if (m) out.push(say(m)); }
    return out;
  }

  globalThis.APVoice = { GUIDE, MORE, guide, full, forOllama, tidy, tells, REMINDER };
})();
