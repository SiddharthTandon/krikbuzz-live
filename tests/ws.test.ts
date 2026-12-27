// M3: every ball reaches every client fast; a reconnecting client gets every
// missed ball, in order, before live ones, with no duplicates.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boot, bowl, connect, type App } from "./helpers";

let app: App;
beforeAll(async () => {
  app = await boot({ ringSize: 5 }); // tiny ring so replay also exercises the Postgres path
});
afterAll(() => app.stop());

describe("websocket fan-out", () => {
  it("rejects unknown matches and bad since values", async () => {
    const c = await connect(app, "matchId=nope");
    await new Promise((r) => c.ws.once("close", r));
    const d = await connect(app, "matchId=demo&since=abc");
    await new Promise((r) => d.ws.once("close", r));
  });

  it("delivers every ball to 20 clients within 1 second, in seq order", async () => {
    const clients = await Promise.all(Array.from({ length: 20 }, () => connect(app, "matchId=demo")));
    await Promise.all(clients.map((c) => c.waitFor((m) => m.some((x) => x.type === "hello"))));
    const sent = await bowl(app, 5);
    for (const c of clients) {
      await c.waitFor(() => c.balls().length >= 5);
      const got = c.balls();
      expect(got.map((b) => b.seq)).toEqual(sent.map((b) => b.seq));
      got.forEach((b, i) => expect(b._at - sent[i].ts).toBeLessThan(1000));
    }
    clients.forEach((c) => c.close());
  });

  it("non-ball messages never carry seq", async () => {
    const c = await connect(app, "matchId=demo");
    await bowl(app, 3);
    await c.waitFor((m) => m.some((x) => x.type === "commentary"));
    for (const m of c.messages) {
      if (m.type === "ball") expect(Number.isInteger(m.seq)).toBe(true);
      else expect(m.seq).toBeUndefined();
    }
    c.close();
  });

  it("replays missed balls from memory, then continues live", async () => {
    const live = await bowl(app, 2);
    const since = live[0].seq;
    const c = await connect(app, `matchId=demo&since=${since}`);
    await c.waitFor(() => c.balls().length >= 1);
    const more = await bowl(app, 2);
    await c.waitFor(() => c.balls().length >= 3);
    expect(c.balls().map((b) => b.seq)).toEqual([live[1].seq, ...more.map((b) => b.seq)]);
    c.close();
  });

  it("replays from Postgres when the gap is older than the in-memory ring", async () => {
    const before = await bowl(app, 12); // ring holds only 5
    const since = before[0].seq;
    const c = await connect(app, `matchId=demo&since=${since}`);
    const during = await bowl(app, 3); // live balls arriving while replay may still be running
    const expected = [...before.slice(1), ...during].map((b) => b.seq);
    await c.waitFor(() => c.balls().length >= expected.length);
    const seqs = c.balls().map((b) => b.seq);
    expect(seqs).toEqual(expected); // in order, nothing missing, no duplicates
    c.close();
  });

  it("each replayed ball carries its commentary", async () => {
    await bowl(app, 2);
    const last = (await app.ctx.states.get("demo")).row.last_seq;
    const c = await connect(app, `matchId=demo&since=${last - 2}`);
    await c.waitFor(() => c.balls().length >= 2);
    for (const b of c.balls()) expect(typeof b.commentary).toBe("string");
    c.close();
  });
});
