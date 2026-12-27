import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import type { ChatMessage } from "../../../shared/types";
import { api, ApiError } from "../api/http";
import { useAuth } from "../store/auth";
import { useMatch } from "../store/match";
import { Card, SectionTitle } from "./ui";

export function ChatTab({ compact = false }: { compact?: boolean }) {
  const { id } = useParams();
  const messages = useMatch((s) => s.chat);
  const user = useAuth((s) => s.user);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ message: ChatMessage }>(`/matches/${id}/chat`, { body: { text } });
      useMatch.setState((s) => ({ chat: s.chat.some((m) => m.id === r.message.id) ? s.chat : [...s.chat, r.message].slice(-200) }));
      setText("");
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) setError(`Slow down: 5 messages per 10 seconds. ${err.message.replace("Slow down. ", "")}`);
      else if (err instanceof ApiError && err.status === 422) setError(`Blocked by moderation${err.body.reason ? ` (${err.body.reason})` : ""}. Keep it friendly.`);
      else setError(err instanceof ApiError ? err.message : "Message not sent");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="flex flex-col p-4" aria-labelledby="chat-title">
      <SectionTitle id="chat-title" right={<span className="text-xs text-muted">AI-moderated · 5 msgs / 10 s</span>}>
        Fan chat
      </SectionTitle>
      <ol
        ref={listRef}
        role="log"
        aria-live="polite"
        aria-label="Chat messages"
        className={`-mx-1 space-y-2 overflow-y-auto px-1 ${compact ? "h-72" : "h-[calc(100dvh-27rem)] min-h-56"}`}
      >
        {messages.length === 0 && <li className="py-10 text-center text-sm text-muted">No messages yet. Say hello!</li>}
        {messages.map((m) => {
          const mine = m.userId === user?.id;
          return (
            <li key={m.id} className={`flex ${mine ? "justify-end" : ""}`}>
              <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${mine ? "rounded-br-sm bg-amber/15" : "rounded-bl-sm bg-surface-2"}`}>
                {!mine && <p className="text-xs font-semibold text-amber">{m.name}</p>}
                <p className="break-words">{m.text}</p>
              </div>
            </li>
          );
        })}
      </ol>
      {user ? (
        <form onSubmit={send} className="mt-3">
          <div className="flex gap-2">
            <label htmlFor={`chat-input-${compact ? "c" : "m"}`} className="sr-only">
              Message
            </label>
            <input
              id={`chat-input-${compact ? "c" : "m"}`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={280}
              placeholder="Say something about the match…"
              className="min-w-0 flex-1 rounded-full border border-line bg-surface-2 px-4 py-2.5 text-sm placeholder:text-muted focus:border-amber focus:outline-none"
            />
            <button disabled={busy || !text.trim()} className="rounded-full bg-amber px-4 text-sm font-semibold text-amber-ink disabled:opacity-50">
              Send
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-sm text-live">
              {error}
            </p>
          )}
        </form>
      ) : (
        <p className="mt-3 text-sm text-muted">
          <Link to="/login" className="font-semibold text-amber hover:underline">
            Log in
          </Link>{" "}
          to join the chat.
        </p>
      )}
    </Card>
  );
}
