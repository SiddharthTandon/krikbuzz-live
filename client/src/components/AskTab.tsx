import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams } from "react-router";
import { api, ApiError } from "../api/http";
import { useMatch, type AskEntry } from "../store/match";
import { Card, SectionTitle, Spinner } from "./ui";

const SUGGESTIONS = ["Who is the top scorer?", "Which teams are playing?", "Who has hit the most sixes?", "Best economy rate?", "How did the last over go?", "What do they need to win?", "Who will win the next World Cup?"];

type Recognition = { lang: string; interimResults: boolean; start(): void; stop(): void; onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: (() => void) | null };

function Badge({ source }: { source?: AskEntry["source"] }) {
  if (source === "refused") return <span className="rounded bg-amber/15 px-1.5 py-0.5 text-[10px] font-bold text-amber">NOT IN THE DATA</span>;
  if (source === "ai") return <span className="rounded bg-mint/15 px-1.5 py-0.5 text-[10px] font-bold text-mint">AI · CHECKED AGAINST DATA</span>;
  return <span className="rounded bg-mint/15 px-1.5 py-0.5 text-[10px] font-bold text-mint">FROM THE DATA</span>;
}

export function AskTab() {
  const { id } = useParams();
  const thread = useMatch((s) => s.ask);
  const addAsk = useMatch((s) => s.addAsk);
  const updateAsk = useMatch((s) => s.updateAsk);
  const [q, setQ] = useState("");
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const SR = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [thread]);

  async function ask(question: string) {
    const text = question.trim();
    if (text.length < 2) return;
    const entry = { id: Date.now(), question: text, answer: null };
    addAsk(entry);
    setQ("");
    try {
      const r = await api<{ answer: string; source: AskEntry["source"] }>(`/matches/${id}/ask`, { body: { question: text } });
      updateAsk(entry.id, { answer: r.answer, source: r.source });
    } catch (e) {
      updateAsk(entry.id, { error: e instanceof ApiError ? e.message : "Could not get an answer" });
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void ask(q);
  }

  /** Bonus: voice questions with the browser's speech recognition. */
  function toggleMic() {
    if (listening) return recRef.current?.stop();
    const rec: Recognition = new SR();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (e) => {
      const said = e.results?.[0]?.[0]?.transcript ?? "";
      if (said) void ask(said);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <Card className="p-4" aria-labelledby="ask-title">
      <SectionTitle id="ask-title">Ask the match</SectionTitle>
      <p className="-mt-1 text-sm text-muted">Answers come only from this match's stored balls. If the data can't answer, it says so.</p>

      <div className="mt-4 space-y-4" aria-live="polite">
        {thread.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => ask(s)} className="rounded-full border border-line bg-surface-2 px-3 py-1.5 text-sm hover:border-amber/60">
                {s}
              </button>
            ))}
          </div>
        )}
        {thread.map((t) => (
          <div key={t.id} className="space-y-2">
            <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-amber/15 px-3 py-2 text-sm">{t.question}</p>
            <div className="max-w-[92%] rounded-2xl rounded-bl-sm border border-line bg-surface-2 px-3 py-2.5 text-sm">
              {t.error ? (
                <p className="text-live">{t.error}</p>
              ) : t.answer === null ? (
                <Spinner label="Checking the data…" />
              ) : (
                <>
                  <Badge source={t.source} />
                  <p className="mt-1.5 leading-relaxed">{t.answer}</p>
                </>
              )}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {thread.length > 0 && (
        <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
          {SUGGESTIONS.slice(0, 4).map((s) => (
            <button key={s} onClick={() => ask(s)} className="shrink-0 rounded-full border border-line px-3 py-1 text-xs text-muted hover:text-ink">
              {s}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={submit} className="mt-3 flex gap-2">
        <label htmlFor="ask-input" className="sr-only">
          Your question
        </label>
        <input
          id="ask-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={300}
          placeholder="Ask about runs, wickets, bowlers…"
          className="min-w-0 flex-1 rounded-full border border-line bg-surface-2 px-4 py-2.5 text-sm placeholder:text-muted focus:border-amber focus:outline-none"
        />
        {SR && (
          <button
            type="button"
            onClick={toggleMic}
            aria-pressed={listening}
            className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line ${listening ? "bg-live text-white" : "text-muted hover:text-ink"}`}
          >
            <span className="sr-only">{listening ? "Stop listening" : "Ask with your voice"}</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10a7 7 0 0 0 14 0M12 19v3" />
            </svg>
          </button>
        )}
        <button disabled={q.trim().length < 2} className="rounded-full bg-amber px-4 text-sm font-semibold text-amber-ink disabled:opacity-50">
          Ask
        </button>
      </form>
    </Card>
  );
}
