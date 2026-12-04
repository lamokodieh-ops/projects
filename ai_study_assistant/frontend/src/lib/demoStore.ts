import type { Generation, LlmStatus, Material, SourceChunk } from "./types";

const DEMO_STATUS: LlmStatus = {
  mode: "mock",
  embedding_provider: "demo-hash",
  chat_model: "demo-stream",
  embed_model: "demo-embed",
};

// The browser demo has no model behind it. Three readings come with written answers, and anything
// you paste in gets answers built from its own sentences, so the margin always matches the output.
type QuizItem = { prompt: string; expected: string; hint?: string };
type Kit = {
  title: string;
  text: string;
  explain: string;
  summary: string;
  quiz: QuizItem[];
  daysAgo: number;
};

const SAMPLE_TEXT = `Photosynthesis converts light energy into chemical energy.
Chloroplasts contain chlorophyll that absorbs sunlight.
The light-dependent reactions occur in the thylakoid membrane and produce ATP and NADPH.
The Calvin cycle (light-independent reactions) fixes carbon dioxide into sugars in the stroma.
Overall equation: 6CO2 + 6H2O + light → C6H12O6 + 6O2.
Stomata regulate gas exchange. Water is split during photolysis, releasing oxygen.`;

const KITS: Kit[] = [
  {
    title: "Stat 110: Conditional probability",
    text: `P(A|B) is the probability of A given that B happened.
It equals P(A and B) divided by P(B), as long as P(B) > 0.
Bayes' rule flips the condition: P(A|B) = P(B|A)P(A)/P(B).
The law of total probability splits P(B) over a partition of cases.
A and B are independent exactly when P(A|B) = P(A).
Conditioning on new information can change a probability a lot, as in the Monty Hall problem.`,
    explain:
      "Based on your notes: P(A|B) is the chance of A once you know B happened. You get it by dividing P(A and B) by P(B). " +
      "Bayes' rule lets you flip it to P(B|A), and the law of total probability gives you P(B) when you only know it case by case.",
    summary:
      "Conditional probability is P(A and B)/P(B). Bayes' rule flips the condition, and the law of total probability " +
      "splits P(B) over cases. A and B are independent exactly when knowing B doesn't change P(A).",
    quiz: [
      { prompt: "P(A|B) equals P(A and B) divided by what?", expected: "P(B)", hint: "The thing you condition on." },
      { prompt: "Which rule lets you turn P(B|A) into P(A|B)?", expected: "Bayes", hint: "Named after a minister." },
      { prompt: "When are A and B independent?", expected: "P(A|B) = P(A)", hint: "Knowing B changes nothing." },
    ],
    daysAgo: 1,
  },
  {
    title: "Ec 10: Supply and demand",
    text: `Demand falls as the price rises, holding everything else fixed.
Supply rises as the price rises.
The market clears where the two curves meet, at the equilibrium price and quantity.
A price ceiling below equilibrium causes a shortage.
A price floor above equilibrium causes a surplus.
Elasticity measures how much the quantity responds to a change in price.`,
    explain:
      "Based on your notes: buyers want less as the price goes up and sellers offer more, so the two curves cross at one price. " +
      "That's the equilibrium. Hold the price below it with a ceiling and you get a shortage. Hold it above with a floor and you get a surplus.",
    summary:
      "Demand slopes down and supply slopes up. They meet at the equilibrium. A ceiling below it makes a shortage and a floor above it makes a surplus. " +
      "Elasticity says how strongly quantity reacts to price.",
    quiz: [
      { prompt: "What does a price ceiling below equilibrium cause?", expected: "shortage", hint: "Buyers want more than sellers offer." },
      { prompt: "Where does the market clear?", expected: "equilibrium", hint: "Where the curves meet." },
      { prompt: "What does elasticity measure?", expected: "quantity", hint: "How much something responds to price." },
    ],
    daysAgo: 4,
  },
  {
    title: "Week 3: Photosynthesis",
    text: SAMPLE_TEXT,
    explain:
      "Based on your notes: chloroplasts absorb light with chlorophyll. The light reactions make ATP and NADPH, " +
      "and the Calvin cycle uses them to fix carbon dioxide into sugar. Splitting water releases the oxygen.",
    summary:
      "Photosynthesis turns light into chemical energy. Light reactions in the thylakoids make ATP and NADPH, " +
      "and the Calvin cycle in the stroma fixes CO₂ into sugar. Splitting water releases O₂.",
    quiz: [
      { prompt: "Where do the light-dependent reactions occur?", expected: "thylakoid", hint: "Think membrane stacks inside the chloroplast." },
      { prompt: "What gas is released when water is split?", expected: "oxygen", hint: "Photolysis byproduct." },
      { prompt: "Which cycle fixes carbon dioxide into sugars?", expected: "calvin", hint: "Also called the light-independent reactions." },
    ],
    daysAgo: 9,
  },
];

function chunkText(text: string): SourceChunk[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t, i) => ({ id: i + 1, text: t, score: Math.max(0.5, 0.95 - i * 0.08) }));
}

const words = (s: string) => (s.toLowerCase().match(/[a-z0-9]{4,}/g) || []);

// A tiny stand-in for retrieval: rank passages by the words they share with the question
function rankChunks(text: string, question?: string): SourceChunk[] {
  const chunks = chunkText(text);
  if (!question) return chunks;
  const q = new Set(words(question));
  const scored = chunks.map((c, i) => {
    const overlap = words(c.text).filter((w) => q.has(w)).length;
    return { c, key: overlap * 10 - i };
  });
  scored.sort((a, b) => b.key - a.key);
  return scored.map(({ c }, i) => ({ ...c, score: Math.max(0.5, 0.96 - i * 0.07) }));
}

// Quiz for pasted notes: blank out the longest word in a few sentences
function clozeQuiz(text: string): QuizItem[] {
  return chunkText(text)
    .slice(0, 6)
    .map((c): QuizItem | null => {
      const target = (c.text.match(/[A-Za-z][A-Za-z-]{5,}/g) || []).sort((a, b) => b.length - a.length)[0];
      return target ? { prompt: `Fill the gap: ${c.text.replace(target, "_____")}`, expected: target, hint: "It's in the margin." } : null;
    })
    .filter((q): q is QuizItem => q !== null)
    .slice(0, 3);
}

type Store = {
  materials: Material[];
  generations: Record<number, Generation[]>;
  texts: Record<number, string>;
  kits: Record<number, Kit>;
  nextId: number;
  nextGenId: number;
  quizSessions: Record<number, { material_id: number; questions: (QuizItem & { index: number })[] }>;
  nextSession: number;
};

const daysAgo = (days: number, hours = 0) => new Date(Date.now() - days * 864e5 - hours * 36e5).toISOString();

function createStore(): Store {
  const store: Store = {
    materials: [],
    generations: {},
    texts: {},
    kits: {},
    nextId: KITS.length + 1,
    nextGenId: 1,
    quizSessions: {},
    nextSession: 1,
  };
  KITS.forEach((kit, i) => {
    const id = i + 1;
    store.materials.push({
      id,
      title: kit.title,
      source_type: "text",
      filename: null,
      char_count: kit.text.length,
      chunk_count: chunkText(kit.text).length,
      created_at: daysAgo(kit.daysAgo),
    });
    store.texts[id] = kit.text;
    store.kits[id] = kit;
    // Earlier sessions, so each reading has some history on the desk
    store.generations[id] = [
      {
        id: store.nextGenId++,
        material_id: id,
        task: "summary",
        question: null,
        output: `**Summary of ${kit.title}**\n\n${kit.summary}`,
        sources: chunkText(kit.text).slice(0, 4),
        mode: "mock",
        created_at: daysAgo(kit.daysAgo, -2),
      },
    ];
  });
  return store;
}

const store = createStore();

function delay(ms = 60) {
  return new Promise((r) => setTimeout(r, ms));
}

function writeOutput(id: number, task: string, question: string | undefined, title: string, sources: SourceChunk[]): string {
  const kit = store.kits[id];
  if (task === "summary") {
    const body = kit ? kit.summary : sources.slice(0, 3).map((s) => s.text).join(" ");
    return `**Summary of ${title}**\n\n${body}`;
  }
  const heading = question ? `**${question}**` : "**Explanation**";
  // A question gets the passages that match it. Without one, a sample reading gets its written overview.
  const body =
    kit && !question
      ? kit.explain
      : `Based on your notes: ${sources.slice(0, question ? 2 : 3).map((s) => s.text).join(" ")}`;
  return `${heading}\n\n${body}`;
}

export const isDemo = process.env.NEXT_PUBLIC_DEMO === "true";

export const demoApi = {
  async getHealth() {
    await delay();
    return { ok: true as const, ...DEMO_STATUS };
  },

  async listMaterials() {
    await delay();
    return { materials: [...store.materials], ...DEMO_STATUS };
  },

  async getMaterial(id: number) {
    await delay();
    const material = store.materials.find((m) => m.id === id);
    if (!material) throw new Error("Material not found");
    return {
      material,
      generations: [...(store.generations[id] || [])],
      ...DEMO_STATUS,
    };
  },

  async createMaterial(input: { title?: string; text?: string; file?: File | null }) {
    await delay(120);
    let text = (input.text || "").trim();
    let filename: string | null = null;
    const source_type = "text";
    if (input.file) {
      filename = input.file.name;
      // There is no PDF reader in the browser demo. Say so, instead of showing sample notes under the PDF's name.
      const noPdfs = "The browser demo reads text files and pasted notes. PDFs need the full app.";
      if (filename.toLowerCase().endsWith(".pdf")) throw new Error(noPdfs);
      text = text || (await input.file.text()).trim();
      if (text.startsWith("%PDF")) throw new Error(noPdfs);
      if (!text) throw new Error("That file has no text in it. Pick another or paste your notes.");
    }
    // Submitting nothing at all opens a sample reading, so the demo works in one click
    if (!text) text = SAMPLE_TEXT;
    const id = store.nextId++;
    if (id > 20) {
      // Keep within statically exported route ids
      store.nextId = KITS.length + 1;
    }
    const material: Material = {
      id: Math.min(id, 20),
      title: input.title || filename || "Pasted notes",
      source_type,
      filename,
      char_count: text.length,
      chunk_count: chunkText(text).length,
      created_at: new Date().toISOString(),
    };
    // Prefer updating slot if we wrapped
    const existing = store.materials.findIndex((m) => m.id === material.id);
    if (existing >= 0) store.materials[existing] = material;
    else store.materials.unshift(material);
    store.texts[material.id] = text;
    delete store.kits[material.id];
    store.generations[material.id] = [];
    return { material, ...DEMO_STATUS };
  },

  async startQuiz(materialId: number) {
    await delay();
    const session_id = store.nextSession++;
    const text = store.texts[materialId] || SAMPLE_TEXT;
    const items = store.kits[materialId]?.quiz ?? clozeQuiz(text);
    const questions = items.map((q, index) => ({ ...q, index }));
    store.quizSessions[session_id] = { material_id: materialId, questions };
    return {
      session_id,
      questions: questions.map(({ index, prompt, hint }) => ({ index, prompt, hint })),
      sources: chunkText(text).slice(0, 3),
      total: questions.length,
      ...DEMO_STATUS,
    };
  },

  async gradeQuizAnswer(body: { session_id: number; index: number; answer: string }) {
    await delay(100);
    const session = store.quizSessions[body.session_id];
    if (!session) throw new Error("Quiz session not found");
    const q = session.questions.find((x) => x.index === body.index);
    if (!q) throw new Error("Question not found");
    const squash = (s: string) => s.toLowerCase().replace(/\s+/g, "");
    const correct = squash(body.answer || "").includes(squash(q.expected));
    return {
      index: body.index,
      correct,
      score: correct ? 100 : 0, // out of 100, like the Flask grader
      feedback: correct
        ? "Correct. It matches your notes."
        : `Not quite. Look for “${q.expected}” in the source passages.`,
      expected: q.expected,
      ...DEMO_STATUS,
    };
  },

  async streamGenerate(
    body: { material_id: number; task: string; question?: string },
    handlers: {
      onMeta?: (data: LlmStatus & { task: string; material_id: number }) => void;
      onSources?: (sources: SourceChunk[]) => void;
      onToken?: (text: string) => void;
      onDone?: (data: { generation_id: number; output: string }) => void;
      onError?: (message: string) => void;
    },
    signal?: AbortSignal,
  ) {
    const material = store.materials.find((m) => m.id === body.material_id);
    if (!material) {
      handlers.onError?.("Material not found");
      return;
    }
    handlers.onMeta?.({ ...DEMO_STATUS, task: body.task, material_id: body.material_id });
    const sources = rankChunks(store.texts[body.material_id] || SAMPLE_TEXT, body.question).slice(0, 4);
    handlers.onSources?.(sources);

    const output = writeOutput(body.material_id, body.task, body.question, material.title, sources);
    const parts = output.split(/(\s+)/);
    for (const part of parts) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      handlers.onToken?.(part);
      await delay(18);
    }
    const generation_id = store.nextGenId++;
    const gen: Generation = {
      id: generation_id,
      material_id: body.material_id,
      task: body.task,
      question: body.question || null,
      output,
      sources,
      mode: "mock",
      created_at: new Date().toISOString(),
    };
    store.generations[body.material_id] = [gen, ...(store.generations[body.material_id] || [])];
    handlers.onDone?.({ generation_id, output });
  },
};
