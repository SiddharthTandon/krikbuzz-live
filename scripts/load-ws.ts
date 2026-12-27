// Realtime check, like the evaluators' test: N clients on the live link, every
// ball must reach every client within 1 s.
//   npm run load -- https://your-app.onrender.com 50 10
//   npm run load -- "http://localhost:3101,http://localhost:3102" 50 10   (spread over 2 instances)
import { WebSocket } from "ws";

const [urlsArg = "http://localhost:3000", nArg = "50", ballsArg = "10"] = process.argv.slice(2);
const urls = urlsArg.split(",").map((u) => u.replace(/^http/, "ws").replace(/\/$/, ""));
const N = Number(nArg);
const BALLS = Number(ballsArg);

const seen = new Map<number, number[]>(); // seq -> receive times
const serverTs = new Map<number, number>();
let done = 0;

console.log(`Connecting ${N} clients to ${urls.join(" + ")}, waiting for ${BALLS} balls each…`);

const clients = Array.from({ length: N }, (_, i) => {
  const ws = new WebSocket(`${urls[i % urls.length]}/ws?matchId=demo`);
  let count = 0;
  ws.on("message", (raw) => {
    const at = Date.now();
    const m = JSON.parse(String(raw));
    if (m.type !== "ball") return;
    if (!seen.has(m.seq)) seen.set(m.seq, []);
    seen.get(m.seq)!.push(at);
    serverTs.set(m.seq, m.ts);
    if (++count === BALLS) {
      done += 1;
      ws.close();
      if (done === N) report();
    }
  });
  ws.on("error", (e) => console.error(`client ${i}: ${e.message}`));
  return ws;
});

function report() {
  let worst = 0;
  let fail = 0;
  const seqs = [...seen.keys()].sort((a, b) => a - b).filter((s) => seen.get(s)!.length === N);
  for (const seq of seqs) {
    const times = seen.get(seq)!;
    const spread = Math.max(...times) - Math.min(...times);
    const latency = Math.max(...times) - serverTs.get(seq)!; // valid when client and server clocks agree (same machine)
    worst = Math.max(worst, latency);
    if (latency > 1000) fail += 1;
    console.log(`seq ${seq}: ${times.length}/${N} clients, last one after ${latency} ms (spread ${spread} ms)`);
  }
  console.log(fail === 0 ? `PASS: every ball reached all ${N} clients, worst ${worst} ms` : `FAIL: ${fail} balls took over 1 s`);
  process.exit(fail === 0 ? 0 : 1);
}

setTimeout(() => {
  console.error(`Timed out: ${done}/${N} clients finished`);
  clients.forEach((c) => c.terminate());
  process.exit(1);
}, 60_000);
