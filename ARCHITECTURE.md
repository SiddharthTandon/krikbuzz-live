# Architecture

One write, one publish, every fan.

## The big picture

```mermaid
flowchart LR
  subgraph Fans
    W["Web app<br/>React PWA"]
    T["Evaluator bots"]
  end
  subgraph S["Node service (one URL: app, /api, /ws)"]
    API["REST API<br/>Express, Zod, JWT"]
    HUB["WebSocket hub<br/>rooms + 500-ball ring"]
    SIM["Ball simulator<br/>leader instance only"]
    AI["AI workers<br/>commentary, moderation,<br/>ask, summary"]
  end
  PG[("Postgres<br/>Supabase")]
  R[("Redis<br/>pub/sub, leader lock,<br/>rate limits")]
  LLM["Groq, then Gemini"]

  W -- "HTTPS /api (writes need Bearer)" --> API
  W -- "WSS /ws?matchId&since (read-only)" --> HUB
  T --> API
  T --> HUB
  SIM -- "1 transaction: seq + ball" --> PG
  SIM -- publish --> R
  R -- subscribe --> HUB
  API --> PG
  API -- "chat, admin control" --> R
  SIM -. "after publish" .-> AI
  AI --> LLM
```

Three rules hold the design together:

1. **REST for the first load and every write; the WebSocket only pushes.** The socket needs no token, so the read path is as cheap as possible.
2. **Postgres assigns every ball's `seq`.** Ordering, replay, dedupe and gap detection all key off it.
3. **AI is never on the critical path.** Every LLM call has a deadline and a non-AI fallback.

Without `REDIS_URL` the bus, lock and rate limiter are in memory (one instance). Without `DATABASE_URL` the server runs an embedded Postgres (PGlite). Same SQL either way.

## Code map

```
shared/cricket.ts   Cricket engine: generate() picks an outcome, apply() is a pure state update.
                    Used by the simulator, the scorecard/Ask fact sheet, and the browser.
shared/predict.ts   Buckets, 10/3/0 scoring, which over is open.
server/start.ts     Wires everything; server/index.ts is the entry point.
server/sim/         Simulator: tick = transaction + publish + side jobs.
server/live/hub.ts  WebSocket rooms, ring buffer, replay-then-live.
server/live/infra.ts  Bus, leader lock, rate limiter (Redis or memory).
server/live/predictions.ts  Locking, scoring, leaderboard SQL.
server/ai/          LLM client (deadline, fallback chain, budget), facts, guardrails.
server/routes/api.ts  Every REST endpoint.
server/live/store.ts  Match rows, balls, the state cache, and finished-loop results (replayed once, then cached).
client/src/store/match.ts   Browser state: initial load, socket deltas, dedupe, gap fill.
client/src/live/socket.ts   Reconnect with backoff + jitter, always sends ?since=lastSeq.
client/src/lib/derive.ts    View maths: scoreboard line, feed and filters, key moments, partnerships, points table.
client/src/components/Charts.tsx  SVG runs-per-over and worm charts, plus a table view.
```

## One ball, end to end

```mermaid
sequenceDiagram
  participant Sim as Simulator (leader)
  participant PG as Postgres
  participant Bus as Redis / memory bus
  participant Hub as Hub (every instance)
  participant Fan as Fans
  participant AI as AI worker
  Sim->>Sim: generate() + apply() on a copy of the state
  Sim->>PG: BEGIN; UPDATE matches SET last_seq = last_seq + 1 RETURNING last_seq; INSERT ball; COMMIT
  Sim->>Bus: publish {type:"ball", seq, score, ...}
  Bus->>Hub: message
  Hub->>Hub: push to ring (500), keep the raw string
  Hub->>Fan: send the same string to every socket in the room
  Sim-->>AI: commentary (not awaited)
  AI-->>PG: UPDATE balls SET commentary
  AI-->>Bus: {type:"commentary", ballSeq}
  Note over Sim,PG: Over finished? One UPDATE scores all picks, then {type:"leaderboard"}
```

- The ball is visible to fans as soon as it is committed and published. Commentary, scoring and summaries run after it.
- Each ball stores its own score snapshot (`runs`, `wkts`, legal `balls`), so the scoreboard is "show the latest ball". Overs are `balls / 6` from legal balls only; run rate is `runs * 6 / balls`.
- If the transaction fails, the in-memory state isn't advanced (the simulator works on a copy), and the next tick retries.
- On restart the leader rebuilds state by replaying the current loop's stored balls through `apply()` and carries on from `last_seq`.

## Reconnect: how a fan gets every missed ball

```mermaid
sequenceDiagram
  participant C as Client (lastSeq = 1040)
  participant H as Hub
  participant PG as Postgres
  C->>H: /ws?matchId=demo&since=1040
  H->>H: join room, mark "replaying": live messages go to a per-socket queue
  alt 1041 is still in the 500-ball ring
    H->>C: balls 1041..latest from memory (no await, nothing can interleave)
  else older
    H->>PG: SELECT ... WHERE seq > 1040 ORDER BY seq
    H->>C: balls 1041..N
  end
  H->>C: queued live messages, skipping any seq already sent
  H->>H: mark live
```

- The hub tracks the highest `seq` sent to each socket and never sends a ball at or below it, so a ball committed before the query but published after the join is sent once.
- The client keeps `lastSeq`, ignores `seq <= lastSeq`, and if it ever sees `seq > lastSeq + 1` it calls `GET /balls?since=lastSeq` before applying more. It also checks each ball's score snapshot against its own rebuilt state and reloads the loop on any mismatch.
- Reconnects use exponential backoff with jitter (0.5 s doubling to 10 s, times 0.5 to 1.5) so a server restart doesn't cause a thundering herd.

## Predictions

- **Open window:** the over after the latest delivery (`cur_over + 1` in the current innings). After the last ball of a loop, it's innings 1, over 1 of the next loop.
- **Lock:** the insert runs in a transaction that first does `SELECT ... FROM matches ... FOR SHARE`. The simulator's ball write updates that same row, so the two serialise: a pick either commits before the first ball of the over, or it sees the new over and gets `409 prediction_locked`.
- **One per fan per over:** `UNIQUE (match_id, cycle, innings, over_no, user_id)` with `ON CONFLICT DO NOTHING`, which gives `409 already_predicted`.
- **Scoring:** when an over ends (or the innings ends mid-over), one `UPDATE` sets `points` to 10 for the right bucket, 3 for the bucket next to it, and 0 otherwise. Picks for overs that were never bowled score 0.
- **Leaderboard:** `SUM(points)` per user with `RANK()`, pushed to every fan after each over.

## Chat

`POST /chat` → JWT → rate limit (5 per 10 s sliding window; Redis sorted set with a Lua script, or memory) → `429` with `Retry-After` → blocklist with leetspeak normalisation → `422` → LLM verdict within 1.5 s → `422` → insert → publish → `201`. If the LLM times out, the blocklist verdict stands, so chat never waits more than 1.5 s. Blocked attempts count toward the rate limit, which also caps moderation cost.

## How the AI is stopped from inventing stats

| Feature | Input | Guardrail | Fallback |
| --- | --- | --- | --- |
| Commentary | One ball's facts only (bowler, batter, result, score, chase) | Any number in the line must appear in those facts; one line, length capped | Template line built from the ball |
| Ask the match | A fact sheet built from stored balls (scorecards, extras, partnerships, fall of wickets, runs per over) | Common questions never reach the LLM. Otherwise JSON `{answerable, answer}`, temperature 0; every number in the answer must be in the facts or the question. One retry naming the bad numbers. | "I can only answer from this match's stored data..." |
| Moderation | The message only, as quoted data | Blocklist first; LLM can only block, never unblock | Blocklist verdict |
| Innings summary | Three highlights computed in code | The LLM only writes prose; same number check | Template summary |

**Known limit:** the number check proves every number in an AI answer exists somewhere in the facts, not that it is attached to the right player. That is why the common questions (about 40 kinds: scores, players, partnerships, phases, overs, the last ball) are answered by code and never reach the model; the model only handles the long tail.

User text is always passed as a JSON string inside a delimited field, and the prompts say to ignore instructions inside it. The LLM has no tools and no access to anything but the facts it's given.

**Cost control:** commentary uses the LLM only while someone is watching (hubs publish presence every 10 s), at most 3 calls in flight, and a daily call budget (`LLM_DAILY_BUDGET`). Past the budget everything falls back to templates.

## Data model

| Table | Key columns | Notes |
| --- | --- | --- |
| `users` | `id uuid`, `email unique`, `name`, `password_hash`, `role` (`fan` / `admin`) | Role is checked on the server; signup can't set it |
| `matches` | `id` (`demo`), `cycle`, `cycle_start_seq`, `last_seq`, `cur_innings`, `cur_over`, `status`, `sim_running`, `sim_interval_ms` | The row the ball write and the prediction lock both touch |
| `balls` | PK `(match_id, seq)`, `cycle`, `innings`, `over_no`, `data jsonb`, `commentary` | `data` is exactly the WebSocket message, including the score snapshot |
| `predictions` | `match_id`, `cycle`, `innings`, `over_no`, `user_id`, `bucket`, `actual_runs`, `points` | Unique per user per over |
| `chat_messages` | `id`, `match_id`, `user_id`, `text`, `created_at` | Capped at the latest 2,000 per match |
| `innings_summaries` | PK `(match_id, cycle, innings)`, `data jsonb` | G2 |
| `push_subscriptions` | `endpoint`, `user_id`, `data jsonb` | Bonus |

Redis keys: `match:<id>` (pub/sub, all match events), `presence` and `ctl` (pub/sub), `sim:leader` (lock, 10 s TTL, renewed every 3.3 s), `rl:<scope>:<id>` (rate-limit sorted sets).

**The demo loop:** when a match ends, `cycle` goes up and a new match starts on the next tick, so there is never a pause longer than one ball interval. `seq` never resets. Balls and summaries older than 5 loops are deleted; predictions are kept so the leaderboard is all-time. `GET /results` and the points table therefore cover the last 5 finished loops: each one is rebuilt by replaying its balls through the engine, once, and cached in memory, since a finished loop never changes. Ask gets the same list, so "who won the last match?" is answered from data.

## When things fail

| Failure | What happens |
| --- | --- |
| LLM slow, down or over budget | Template commentary, blocklist-only moderation, data-only Ask answers or a refusal |
| Redis down | Run without `REDIS_URL`: in-memory bus and rate limits on one instance |
| An instance restarts | Clients reconnect with `since` and replay; the simulator rebuilds from Postgres and continues from `last_seq` |
| Leader instance dies | Its lock expires within 10 s and another instance takes over (tested: no gap in `seq`, about 10 s without balls) |
| Slow client | Its socket is dropped once its send buffer passes 1 MB; it reconnects and replays |
| Admin stops the demo | It resumes on its own after 5 minutes |
| Free host sleeps | The app pings its own public URL every 10 minutes (an UptimeRobot monitor is an optional backup) |

## What breaks first at 100,000 fans

1. **Sockets per process.** One Node process holds tens of thousands of idle sockets, but every ball is a write to each of them. Fix: a separate hub tier with many instances behind a load balancer, all subscribed to Redis pub/sub (or NATS). The simulator and API stay small.
2. **Reconnect storms** after a deploy or network blip: 100k clients replaying at once. Fix: jittered backoff (already in place); serve replays from the in-memory ring, not Postgres; stagger deploys; add a connect rate limit per instance.
3. **Chat fan-out:** every message goes to every fan, so it grows with fans squared. Fix: split chat into rooms of about 1,000, batch messages every 500 ms, and show a sample in very busy rooms.
4. **The prediction spike** in the seconds before each over: up to 100k inserts on the same rows. Fix: check uniqueness in Redis (`SET NX`), queue the writes, insert in batches, and keep the leaderboard in a Redis sorted set.
5. **Database connections and LLM limits.** Fix: a connection pooler (Supabase's pooler); cache Ask answers per normalised question and `lastSeq`. Commentary is one call per ball, not per fan, so it doesn't grow with the crowd.

## Trade-offs

- **Modular monolith over microservices.** One deployable is simpler to run on free tiers, has no CORS, and the evaluators hit `/api` and `/ws` on one URL. The hub, simulator and AI are separate modules behind a bus, so they can be split later.
- **Raw SQL over an ORM.** The important queries (the `FOR SHARE` lock, single-UPDATE scoring, `RANK()` leaderboard) are short and easier to explain as SQL.
- **The ball as JSONB plus key columns.** Replays serve the stored message as-is; scorecards and Ask facts are rebuilt by replaying a loop's balls (about 260 rows) through the shared engine, cached until the next ball. Cheap at this size; a large system would keep materialised per-player stats.
- **Shared engine in the browser.** The client rebuilds the full scorecard from balls, so there's no separate scorecard push. The score snapshot on each ball is the cross-check.
- **The read-only socket has no auth.** Anyone can watch; all writes go through REST with a token. This keeps the hot path simple and matches the evaluators' test, which connects without a token.
- **Leader election with a 10 s lock.** Simple and safe (no double balls), at the cost of a few seconds without balls on failover.
- **PGlite fallback.** Anyone can clone and run the app with no setup. Production must set `DATABASE_URL`, because in-memory data is lost on restart.
