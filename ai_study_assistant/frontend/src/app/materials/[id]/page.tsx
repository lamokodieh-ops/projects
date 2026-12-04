"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import DeskLamp from "@/components/DeskLamp";
import { StreamText } from "@/components/StreamText";
import DeskScene from "@/components/DeskScene";
import ModeBadge from "@/components/ModeBadge";
import { StaggerItem, StaggerList } from "@/components/Motion";
import QuizPanel from "@/components/QuizPanel";
import { getMaterial, streamGenerate } from "@/lib/api";
import type { Generation, LlmStatus, Material, SourceChunk, Task } from "@/lib/types";

// Read here, not imported from demoStore: importing that module into the page as well stops the
// gallery build from dropping the Flask client (and its dev key and URL) from the static demo.
const isDemo = process.env.NEXT_PUBLIC_DEMO === "true";

export default function MaterialWorkspacePage() {
  const params = useParams<{ id: string }>();
  const materialId = Number(params.id);
  const badId = !Number.isInteger(materialId) || materialId < 1;
  const [material, setMaterial] = useState<Material | null>(null);
  const [status, setStatus] = useState<LlmStatus | null>(null);
  const [history, setHistory] = useState<Generation[]>([]);
  const [task, setTask] = useState<Task>("explain");
  const [question, setQuestion] = useState("");
  const [output, setOutput] = useState("");
  const [sources, setSources] = useState<SourceChunk[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [announce, setAnnounce] = useState(""); // read out by screen readers, see role="status" below
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (badId) return;
    getMaterial(materialId)
      .then((data) => {
        setMaterial(data.material);
        setHistory(data.generations);
        setStatus(data);
      })
      .catch((err: Error) => setError(err.message));
  }, [materialId, badId]);

  // Leaving the page stops a running answer, so it doesn't keep streaming (and costing tokens) unseen
  useEffect(() => () => abortRef.current?.abort(), []);

  // Switching task or opening a past answer stops the one being written. Otherwise its
  // remaining words land in the new view.
  function stopAnswer() {
    abortRef.current?.abort();
    setAnnounce("");
  }

  async function run() {
    // Generate stays focusable while busy (aria-disabled), so ignore clicks here instead
    if (!material || task === "quiz" || busy) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError("");
    setOutput("");
    setSources([]);
    setAnnounce("Writing the answer.");
    try {
      await streamGenerate(
        {
          material_id: material.id,
          task,
          question: question.trim() || undefined,
        },
        {
          onMeta: (meta) => setStatus(meta),
          onSources: (chunks) => setSources(chunks),
          onToken: (text) => setOutput((prev) => prev + text),
          onDone: () => {
            setAnnounce("Answer ready.");
            getMaterial(material.id).then((data) => setHistory(data.generations));
          },
          onError: (message) => {
            setAnnounce("");
            setError(message);
          },
        },
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setAnnounce("");
        setError(err instanceof Error ? err.message : "Generation failed");
      }
    } finally {
      // A newer run may have started since. It owns the busy state now.
      if (abortRef.current === controller) setBusy(false);
    }
  }

  if (!material) {
    const loadError = badId ? "Material not found" : error;
    return (
      <DeskScene>
        <DeskLamp />
        <header className="mast">
          <Link href="/" className="mark">
            <span className="mark-name">Cortex</span>
            <span className="mark-kicker">Study desk</span>
          </Link>
        </header>
        {loadError ? (
          <section className="paper missing">
            <h1>Could not open this reading</h1>
            <p className="error" role="alert">
              {loadError}
            </p>
            {isDemo && <p className="muted">The demo keeps readings you add only until the page reloads.</p>}
            <Link href="/" className="btn btn-primary">
              Back to the library
            </Link>
          </section>
        ) : (
          <p className="opening muted">Opening the desk…</p>
        )}
      </DeskScene>
    );
  }

  return (
    <DeskScene>
      <DeskLamp streaming={busy} />
      <header className="mast">
        <Link href="/" className="mark">
          <span className="mark-name">Cortex</span>
          <span className="mark-kicker">Study desk</span>
        </Link>
        <ModeBadge status={status} />
      </header>

      <div className="workspace-head">
        <div>
          <h1>{material.title}</h1>
          <p className="muted" style={{ margin: "0.35rem 0 0", fontFamily: "var(--font-mono)", fontSize: "0.78rem" }}>
            {material.chunk_count} chunks · {material.source_type}
          </p>
        </div>
        <Link href="/" className="btn btn-ghost">
          Library
        </Link>
      </div>

      <div className="grid">
        <section className="paper">
          <h2>Generate</h2>
          <div className="modes">
            {(["explain", "quiz", "summary"] as Task[]).map((t) => (
              <button
                key={t}
                type="button"
                className={`btn btn-ghost ${task === t ? "active" : ""}`}
                aria-pressed={task === t}
                onClick={() => {
                  stopAnswer();
                  setTask(t);
                  setError("");
                  setOutput("");
                }}
              >
                {t}
              </button>
            ))}
          </div>

          {task === "explain" && (
            <div className="field">
              <label htmlFor="q">Focus question (optional)</label>
              <input
                id="q"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Optional focus"
                maxLength={1000}
              />
            </div>
          )}

          {task !== "quiz" && (
            <button className="btn btn-primary" type="button" aria-disabled={busy} onClick={run}>
              {busy ? "Streaming…" : "Generate"}
            </button>
          )}

          {error && (
            <p className="error" role="alert" style={{ marginTop: "0.75rem" }}>
              {error}
            </p>
          )}

          {task === "quiz" ? (
            <QuizPanel
              materialId={material.id}
              disabled={busy}
              onSources={(chunks) => setSources(chunks)}
            />
          ) : (
            <div className="output-box">
              <h2>Output</h2>
              <p className="sr-only" role="status">
                {announce}
              </p>
              <div className={`stream${busy ? " busy" : ""}`}>
                {output ? <StreamText text={output} /> : <span className="muted">Response appears here as it streams.</span>}
              </div>
            </div>
          )}

          {history.length > 0 && task !== "quiz" && (
            <>
              <h2 style={{ marginTop: "1.75rem" }}>History</h2>
              <StaggerList className="list">
                {history
                  .filter((g) => g.task !== "quiz")
                  .slice(0, 5)
                  .map((g) => (
                    <StaggerItem key={g.id}>
                      <button
                        type="button"
                        className="card-link"
                        onClick={() => {
                          stopAnswer();
                          setOutput(g.output);
                          setSources(g.sources);
                          setTask(g.task as Task);
                        }}
                      >
                        <strong style={{ textTransform: "capitalize" }}>{g.task}</strong>
                        <div className="meta">{g.created_at.slice(0, 16).replace("T", " ")}</div>
                      </button>
                    </StaggerItem>
                  ))}
              </StaggerList>
            </>
          )}
        </section>

        <aside className="margin">
          <h2>Margin notes</h2>
          <p className="muted" style={{ margin: "0 0 0.85rem", fontSize: "0.88rem" }}>
            Passages retrieved for this answer.
          </p>
          {sources.length === 0 ? (
            <p className="muted">Generate or start a quiz to see grounding chunks.</p>
          ) : (
            <StaggerList className="sources">
              {sources.map((s, i) => (
                <StaggerItem key={`${s.id}-${i}`}>
                  <article className="source">
                    <div className="score">
                      S{i + 1} · {Number(s.score).toFixed(2)}
                    </div>
                    {s.text}
                  </article>
                </StaggerItem>
              ))}
            </StaggerList>
          )}
        </aside>
      </div>
    </DeskScene>
  );
}
