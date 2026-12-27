# Krikbuzz Live

A real-time cricket match centre. Every ball reaches every fan over WebSockets in under a second, a fan who drops off catches up on every missed ball in order, and the match comes alive with AI commentary, over-by-over predictions with a live leaderboard, moderated fan chat and "Ask the match".

- **Live link:** https://krikbuzz-live-7okl.onrender.com (Render free tier, Singapore, with Supabase Postgres)
- **Demo match:** id `demo`, a T20 between two fictional teams (Chennai Cyclones and Mumbai Monsoons). A ball every 2.5 s, looping forever.
- **Architecture:** see [ARCHITECTURE.md](ARCHITECTURE.md).

## Test logins

| Role  | Email                 | Password     | Can do                                       |
| ----- | --------------------- | ------------ | -------------------------------------------- |
| Fan   | `fan@krikbuzz.test`   | `fan12345`   | Predict, chat, ask                           |
| Admin | `admin@krikbuzz.test` | `admin12345` | Everything a fan can, plus `POST /simulate`  |

Anyone can also sign up; new accounts are always fans. These accounts are seeded on every boot from `ADMIN_*` / `DEMO_FAN_*` env vars, so if you change them on the server, change this table too. A `stop` from the admin auto-resumes after 5 minutes so the demo stays live.

## Run it locally

Needs Node 20+. No database or Redis needed: without `DATABASE_URL` the server runs an embedded Postgres (PGlite) in memory.

```bash
npm install
npm run dev          # API + WebSocket on :3000, web app on :5173
```

Open http://localhost:5173. For the production build on one port:

```bash
npm run build && npm start     # http://localhost:3000
```

All settings are optional locally; see [.env.example](.env.example).

| Script              | What it does                                                    |
| ------------------- | --------------------------------------------------------------- |
| `npm run dev`       | API (tsx watch) and Vite dev server with a proxy for `/api`, `/ws` |
| `npm run build`     | Builds the React app to `dist/client` and bundles the server to `dist/server.js` |
| `npm start`         | Runs the built server (serves the app, `/api` and `/ws`)        |
| `npm test`          | Engine, API contract, WebSocket, AI guardrail and match-hub tests (Vitest) |
| `npm run typecheck` | TypeScript across server, client and tests                      |
| `npm run load -- <url> 50 10` | 50 WebSocket clients, checks every ball reaches every client within 1 s |
| `npx tsx scripts/probe-ask.ts` | Puts about 110 real-world questions to "Ask the match" in three match states (first innings, chase, finished) and prints every answer for review. Pass your own questions as arguments. |

## API

Reads are public. Writes need `Authorization: Bearer <token>`. Errors look like `{ "error": "code", "message": "..." }`.

| Endpoint | Auth | Returns |
| --- | --- | --- |
| `GET /api/health` | - | `{ "status": "ok" }` |
| `POST /api/auth/signup` `{email,password,name}` | - | `201 { token, user }`, `409` email taken, `400` bad input |
| `POST /api/auth/login` `{email,password}` | - | `{ token, user }`, `401` wrong credentials |
| `GET /api/me` | fan | `{ user }` |
| `GET /api/matches` | - | `{ matches: [{ id, title, status, cycle, cycleStartSeq, lastSeq, viewers, ... }] }` |
| `GET /api/matches/:id` | - | `{ match }` |
| `GET /api/matches/:id/balls?since=<seq>` | - | `{ balls: [...] }`, every ball with `seq > since`, in order |
| `GET /api/matches/:id/scorecard` | - | Full scorecard of the current loop, rebuilt from stored balls |
| `POST /api/matches/:id/predictions` `{innings,over,bucket}` | fan | `201 { prediction }`; `409 prediction_locked`, `409 already_predicted`, `409 prediction_not_open` |
| `GET /api/matches/:id/predictions/me` | fan | Your picks and points |
| `GET /api/matches/:id/leaderboard` | - | `{ leaderboard: [{ rank, name, points, exact, played }], me }` |
| `GET /api/matches/:id/chat?before=<id>` | - | `{ messages }` (latest 40) |
| `POST /api/matches/:id/chat` `{text}` | fan | `201 { message }`; `429` over 5 per 10 s; `422 message_blocked` |
| `POST /api/matches/:id/ask` `{question}` | - | `{ answer, answerable, source }` (`source`: `data`, `ai` or `refused`) |
| `GET /api/matches/:id/summaries` | - | AI innings summaries (G2) |
| `GET /api/matches/:id/results` | - | `{results}`: the last 5 finished loops, rebuilt from their stored balls (scores, result, top scorer, best bowler) |
| `POST /api/matches/:id/simulate` `{action?, intervalMs?}` | admin | `action`: `start` (default), `stop`, `reset`, `step`, `speed` (500 to 3000 ms). `401` / `403` otherwise |

`over` is 1-based ("over 17" is balls 16.1 to 16.6). `bucket` is `0-5`, `6-10` or `11+`. The only open over is the one after the latest delivery; it locks when its first ball is bowled.

## WebSocket

`wss://<host>/ws?matchId=demo&since=<seq>`. The socket is read-only and needs no token.

- Every ball: `{ "type": "ball", "seq": 1042, "label": "15.3", "runs": 4, "score": { "runs": 145, "wkts": 3, "balls": 93 }, ... }`
- With `since`, the server sends every ball after `since` in order, then switches to live. Without `since`, it starts with the next ball.
- Other messages point at a ball with `ballSeq` and never carry `seq`: `hello`, `commentary`, `prediction_window`, `leaderboard`, `chat`, `innings_summary`.
- The server pings every 25 s and drops sockets that miss two pings.

## Feature status

| Requirement | Status | How |
| --- | --- | --- |
| M1 Auth and roles | Done | bcrypt hashes, 7-day JWT. Signup is always `fan`; `/simulate` re-reads the role from the database. |
| M2 Live feed | Done | `seq` comes from `matches.last_seq + 1` in the same transaction as the ball insert. Each ball stores its score snapshot. Overs count legal balls only. |
| M3 Realtime | Done | One publish per ball, one serialised string per instance, sent to every socket. Replay from a 500-ball memory ring or Postgres, then live, deduped by `seq`. Load test: 50 clients, worst 10 ms locally. |
| M4 Predictions | Done | `SELECT ... FOR SHARE` on the match row serialises with the ball write, so a pick can't beat the first ball. Unique `(match, loop, innings, over, user)`. One `UPDATE` scores 10 / 3 / 0. Leaderboard pushed after every over. |
| M5 Fan chat | Done | Sliding-window limit 5 per 10 s (Redis or memory), `429` + `Retry-After`. Blocklist (instant) then LLM verdict within 1.5 s; blocked = `422`, never stored. |
| M6a AI commentary | Done | Generated after the ball is published, from that ball's facts only. AI only while someone is watching; any number not in the facts falls back to a template line. |
| M6b Ask the match | Done | About 40 kinds of common question (scores, players, partnerships, powerplay and death overs, any over, the last ball, the chase) are answered by code straight from the stored balls. Others go to the LLM with a fact sheet; every number in the answer must exist in the facts (one retry), else it refuses. "Who won the last match?" and "recent results" are answered from the stored loops. Careers, other teams and anything older than 5 loops are refused. |
| M7 Product quality | Done | Mobile-first, desktop two-column. Skeletons, empty and error states, reconnect banner. Keyboard focus, skip link, `aria-live` ball announcements, labelled controls. |
| Extra: match hub | Done | Ideas taken from how big score sites work, built in our own design. Home: a live-scores strip (live loop with its chase line, the next loop, the last results), quick-access links, "Top stories" generated from the balls (wickets, fifties, 50 stands, 15+ overs, maidens) and a points table with net run rate. Match centre: a Graphs tab (runs per over with wickets, a worm for both innings, a table view), a highlights filter on the feed (wickets, 4s & 6s, overs), partnerships and squads in the scorecard. A Results page lists each finished loop. |
| G1 Two instances | Done, verified locally | Redis pub/sub between hubs, Redis leader lock for the simulator, shared rate limits. Two instances on real Postgres passed the 50-client test; killing the leader moved the simulator to the other instance with no gap in `seq`. `docker compose up` runs the same setup behind nginx. |
| G2 Innings summary | Done | Three highlights computed from the data; the LLM only writes the two-sentence summary (number-checked, template fallback). |
| Bonus: wicket push | Done | Web Push from the service worker. Bell icon in the top bar. |
| Bonus: offline scorecard | Done | Service worker caches the app shell; the last loop's balls are saved locally and the scorecard rebuilds from them offline. |
| Bonus: voice Ask | Done in browsers with the Web Speech API | Mic button on the Ask tab. |

The LLM paths are covered by tests with a fake model. Check them against real Groq and Gemini keys after deploying.

## Deploy (free tiers)

1. **Postgres:** create a Supabase project in the **Singapore** region. Copy the **Session pooler** connection string (Connect, Session pooler) and put your database password into it. Render can't reach Supabase's direct connection, which is IPv6 only.
2. **LLM:** create a Groq API key (`GROQ_API_KEY`). Optionally a Gemini key as fallback.
3. **App:** on Render, create a **Blueprint** from this repo. `render.yaml` sets up a free Docker web service in Singapore and asks for three values: `DATABASE_URL`, `GROQ_API_KEY` and `GEMINI_API_KEY` (leave any you don't have blank). `JWT_SECRET` is generated, and the Web Push keys are generated by the app and stored in the database.
4. **Keep it awake:** free Render services sleep after 15 minutes without visitors. The app pings its own public URL (`RENDER_EXTERNAL_URL`, which Render sets) every 10 minutes, so the match keeps running. An UptimeRobot monitor on `/api/health` is an optional second safety net.
5. **Check it:** open the link in an incognito window, then run `npm run load -- https://<app> 50 10`.
6. **Optional, for two instances:** add `REDIS_URL` (Redis Cloud or Upstash).

Free-tier limits change. Check Render's monthly hours, Supabase's pause policy and Groq's daily request limit before relying on them. The app caps LLM calls with `LLM_DAILY_BUDGET` (default 1000 a day) and `LLM_RPM` (default 10 a minute). AI commentary runs only for wickets and boundaries while someone is watching, gets half the per-minute cap and 70% of the daily budget, and pauses for a minute after a rate-limit error, so Ask and chat moderation always have room.

## Tests

```bash
npm test
```

By default the tests use an in-memory Postgres (PGlite). To run the same suite against a real Postgres, which is wiped on every boot:

```bash
TEST_DATABASE_URL=postgres://postgres:pass@127.0.0.1:5432/krikbuzz npm run test:pg
```

48 tests in five files:

- `tests/engine.test.ts`: 200 simulated matches respect overs, bowler limits and totals. Replaying stored balls rebuilds identical state. Prediction scoring and windows.
- `tests/api.test.ts`: the required contract against a real server and database. Auth and roles, `balls?since`, scorecard correctness, prediction locking, duplicates and scoring, chat limits and moderation, Ask grounding and refusal.
- `tests/ws.test.ts`: 20 clients get every ball within 1 s, in order. Reconnect replay from memory and from Postgres, with live balls arriving mid-replay, has no gaps or duplicates.
- `tests/hub.test.ts`: key moments (every wicket, fifty and big over, one result), partnerships (add up to the innings runs, balls and wickets), the feed filters, the points table and NRR, Ask about earlier loops, and `GET /results` after a full loop through the real server.
- `tests/ai.test.ts`: everyday questions answered from data and checked against the raw balls (partnerships, powerplay, most expensive over, ties, last ball, dot balls, finished-match answers), questions that must be refused, number checks, retry then refuse, commentary fallbacks, moderation with disguised spellings and LLM timeouts.

## AI usage log

| Date | Tool | Used for | What I checked |
| --- | --- | --- | --- |
| 23 Dec | Claude (Claude Code) | Read the brief, proposed the architecture and the UI design (Cricbuzz-style density, streaming-app dark shell) | Design matches the contract and scoring |
| 23 Dec | Claude (Claude Code) | Generated the first version of the engine, server, React app, tests, load test and docs | Ran the test suite, a 50-client load test, a two-instance Redis failover test, and clicked through every screen on mobile and desktop |
| 26 Dec | Claude (Claude Code) | Stress-tested "Ask the match" with about 110 questions; fixed wrong answers (highest partnership, powerplay, most expensive over, bowler shown after the match ended) and added about 25 question types | Reviewed every answer in three match states with `scripts/probe-ask.ts`, added tests that recompute each answer from the raw balls, checked answers through the live API |
| 26 Dec | Claude (Claude Code) | Added the match hub from a screenshot of a big score site's home page: live-scores strip, results archive and `GET /results`, points table, generated top stories, Graphs tab (runs per over, worm), feed filter, partnerships, squads, Ask about earlier loops | Tests that recompute each feature from the raw balls; chart colours run through a colour-blind palette check; clicked through every new screen on phone, tablet and desktop widths with three finished loops |
| 27 Dec | Claude (Claude Code) | Deployed to Render + Supabase. Found from the live logs that `gemini-2.5-flash` had been shut down (404) and that per-ball commentary hit the free tier's rate limit (429), starving Ask. Switched to `gemini-3.5-flash-lite`, added a per-minute cap with priorities and a 429 back-off, limited AI commentary to wickets and boundaries, and made Ask refuse questions about real-world matches (a 2011 World Cup question had returned this match's score) | 50-client WebSocket test on the live link; watched live commentary sources; asked the live API; tests for the rate limiter and the new refusals; full suite also run against a real Postgres 17 |

Keep adding rows as you change things: which tool, what it produced, and how you verified it.
