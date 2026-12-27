// Live match state in the browser. REST gives the current loop's balls on first
// load; the socket then pushes deltas. `seq` keeps it exact: duplicates are
// dropped and a gap triggers GET /balls?since=<lastSeq>.
import { create } from "zustand";
import { apply, newMatch, outcomeFromBall, type MatchState } from "../../../shared/cricket";
import type { Bucket } from "../../../shared/predict";
import type { Ball, ChatMessage, LeaderRow, MatchSummary, ServerMessage } from "../../../shared/types";
import { api, ApiError } from "../api/http";
import { connectLive, type ConnStatus } from "../live/socket";

export interface InningsSummary {
  cycle: number;
  innings: number;
  team: string;
  summary: string;
  highlights: string[];
  source: "ai" | "template";
}

export interface AskEntry {
  id: number;
  question: string;
  answer: string | null;
  source?: "data" | "ai" | "refused";
  error?: string;
}

interface MatchStore {
  matchId: string | null;
  status: "idle" | "loading" | "ready" | "error";
  error: string | null;
  offline: boolean; // showing the last saved copy
  conn: ConnStatus;
  match: MatchSummary | null;
  balls: Ball[]; // current loop only
  state: MatchState | null;
  lastSeq: number;
  commentary: Record<number, { text: string; source: "ai" | "template" | "stored" }>;
  leaderboard: LeaderRow[];
  settled: { cycle: number; innings: number; over: number; runs: number; bucket: Bucket } | null;
  leaderboardVersion: number;
  chat: ChatMessage[];
  summaries: InningsSummary[];
  viewers: number;
  ask: AskEntry[];
  open(matchId: string): Promise<void>;
  reload(): Promise<void>;
  addAsk(e: AskEntry): void;
  updateAsk(id: number, patch: Partial<AskEntry>): void;
}

let stopSocket: (() => void) | null = null;
let filling = false;
let pending: Ball[] = [];
let saveTimer: ReturnType<typeof setTimeout> | undefined;

const empty = {
  balls: [] as Ball[],
  state: null,
  lastSeq: 0,
  commentary: {},
  leaderboard: [],
  settled: null,
  chat: [],
  summaries: [],
};

export const useMatch = create<MatchStore>((set, get) => ({
  matchId: null,
  status: "idle",
  error: null,
  offline: false,
  conn: "connecting",
  match: null,
  viewers: 0,
  leaderboardVersion: 0,
  ask: [],
  ...empty,

  async open(matchId) {
    const s = get();
    if (s.matchId === matchId && s.status !== "error") return;
    stopSocket?.();
    stopSocket = null;
    set({ matchId, status: "loading", error: null, offline: false, ask: s.matchId === matchId ? s.ask : [], ...empty });
    try {
      await loadLoop(matchId);
      set({ status: "ready" });
    } catch (e) {
      const saved = readSaved(matchId);
      if (!saved) {
        set({ status: "error", error: e instanceof ApiError ? e.message : "Could not load the match" });
        return;
      }
      set({ status: "ready", offline: true, match: saved.match });
      ingest(saved.balls);
    }
    stopSocket = connectLive(matchId, {
      lastSeq: () => get().lastSeq,
      onStatus: (conn) => {
        set({ conn });
        if (conn === "live" && get().offline) void get().reload();
      },
      onMessage,
    });
    void loadSide(matchId);
  },

  async reload() {
    const id = get().matchId;
    if (!id) return;
    try {
      await loadLoop(id);
      set({ offline: false, status: "ready", error: null });
    } catch (e) {
      if (get().status !== "ready") set({ status: "error", error: e instanceof ApiError ? e.message : "Could not load the match" });
    }
  },

  addAsk: (e) => set({ ask: [...get().ask, e] }),
  updateAsk: (id, patch) => set({ ask: get().ask.map((a) => (a.id === id ? { ...a, ...patch } : a)) }),
}));

/** Fetch the current loop's balls and rebuild the state from scratch. */
async function loadLoop(matchId: string) {
  const { match } = await api<{ match: MatchSummary }>(`/matches/${matchId}`);
  const { balls } = await api<{ balls: Ball[] }>(`/matches/${matchId}/balls?since=${Math.max(0, match.cycleStartSeq - 1)}`);
  useMatch.setState({ match, viewers: match.viewers, balls: [], state: null, lastSeq: 0, commentary: {} });
  if (balls.length) ingest(balls);
  else useMatch.setState({ state: newMatch(match.cycle), lastSeq: match.lastSeq });
}

async function loadSide(matchId: string) {
  const [lb, chat, sums] = await Promise.allSettled([
    api<{ leaderboard: LeaderRow[] }>(`/matches/${matchId}/leaderboard`),
    api<{ messages: ChatMessage[] }>(`/matches/${matchId}/chat`),
    api<{ summaries: InningsSummary[] }>(`/matches/${matchId}/summaries`),
  ]);
  const patch: Partial<MatchStore> = {};
  if (lb.status === "fulfilled") patch.leaderboard = lb.value.leaderboard;
  if (chat.status === "fulfilled") patch.chat = mergeChat(useMatch.getState().chat, chat.value.messages);
  if (sums.status === "fulfilled") patch.summaries = sums.value.summaries;
  useMatch.setState(patch);
}

function mergeChat(a: ChatMessage[], b: ChatMessage[]) {
  const byId = new Map([...a, ...b].map((m) => [m.id, m]));
  return [...byId.values()].sort((x, y) => x.id - y.id).slice(-200);
}

/** Apply balls in seq order. Each ball carries the score, so a mismatch means we missed something: resync. */
function ingest(list: Ball[]) {
  const st = useMatch.getState();
  let { state, lastSeq, commentary } = st;
  let balls = st.balls;
  let cloned = false;
  let changed = false;
  for (const b of [...list].sort((x, y) => x.seq - y.seq)) {
    if (b.seq <= lastSeq) continue;
    if (!state || b.cycle !== state.cycle) {
      state = newMatch(b.cycle);
      balls = [];
      cloned = true;
    } else if (!cloned) {
      state = structuredClone(state);
      balls = [...balls];
      cloned = true;
    }
    try {
      apply(state, outcomeFromBall(b));
    } catch {
      void useMatch.getState().reload();
      return;
    }
    const inn = state.innings[b.innings - 1];
    if (!inn || inn.runs !== b.score.runs || inn.wkts !== b.score.wkts || inn.balls !== b.score.balls) {
      void useMatch.getState().reload();
      return;
    }
    balls.push(b);
    lastSeq = b.seq;
    if (b.commentary && !commentary[b.seq]) commentary = { ...commentary, [b.seq]: { text: b.commentary, source: "stored" } };
    changed = true;
  }
  if (!changed) return;
  useMatch.setState({ state, balls, lastSeq, commentary });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 1500);
}

async function fillGap() {
  if (filling) return;
  filling = true;
  const { matchId, lastSeq } = useMatch.getState();
  try {
    const { balls } = await api<{ balls: Ball[] }>(`/matches/${matchId}/balls?since=${lastSeq}`);
    ingest([...balls, ...pending]);
  } catch {
    /* the socket's own replay will cover it on reconnect */
  } finally {
    pending = [];
    filling = false;
  }
}

function onMessage(m: ServerMessage) {
  const s = useMatch.getState();
  switch (m.type) {
    case "ball": {
      if (m.seq <= s.lastSeq) return; // duplicate
      if (filling || (s.lastSeq > 0 && m.seq > s.lastSeq + 1)) {
        pending.push(m); // gap: fetch what we missed first
        void fillGap();
        return;
      }
      ingest([m]);
      return;
    }
    case "hello":
      useMatch.setState({ viewers: m.viewers });
      return;
    case "commentary":
      useMatch.setState({ commentary: { ...s.commentary, [m.ballSeq]: { text: m.text, source: m.source } } });
      return;
    case "leaderboard":
      useMatch.setState({ leaderboard: m.top, settled: m.settled, leaderboardVersion: s.leaderboardVersion + 1 });
      return;
    case "chat":
      useMatch.setState({ chat: mergeChat(s.chat, [m]) });
      return;
    case "innings_summary": {
      const rest = s.summaries.filter((x) => !(x.cycle === m.cycle && x.innings === m.innings));
      useMatch.setState({ summaries: [m, ...rest].slice(0, 4) });
      return;
    }
  }
}

function save() {
  const { matchId, match, balls } = useMatch.getState();
  if (!matchId || !match) return;
  try {
    localStorage.setItem(`kb.match.${matchId}`, JSON.stringify({ match, balls, savedAt: Date.now() }));
  } catch {}
}

function readSaved(matchId: string): { match: MatchSummary; balls: Ball[] } | null {
  try {
    return JSON.parse(localStorage.getItem(`kb.match.${matchId}`) ?? "null");
  } catch {
    return null;
  }
}
