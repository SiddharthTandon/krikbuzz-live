// The cricket engine, shared by the server (simulator, scorecard, Ask) and the
// browser (live scorecard). `generate` picks what happens on a delivery; `apply`
// is a pure state update, so replaying stored balls always rebuilds the same state.

export type TeamCode = "CHN" | "MUM";

export interface Team {
  code: TeamCode;
  name: string;
  players: string[]; // batting order
  bowlers: string[]; // five bowlers, four overs each
  keeper: string;
}

export const TEAMS: Record<TeamCode, Team> = {
  CHN: {
    code: "CHN",
    name: "Chennai Cyclones",
    players: ["K. Raman", "A. Menon", "J. Thomas", "V. Srinivasan", "R. Nair", "D. Varghese", "I. Khan", "P. Bose", "G. Pillai", "S. Reddy", "F. Ali"],
    bowlers: ["I. Khan", "P. Bose", "G. Pillai", "S. Reddy", "F. Ali"],
    keeper: "V. Srinivasan",
  },
  MUM: {
    code: "MUM",
    name: "Mumbai Monsoons",
    players: ["A. Mehta", "V. Kapoor", "S. Rao", "K. Joshi", "N. Iyer", "P. Desai", "R. Shetty", "M. Naik", "T. Sawant", "D. Kulkarni", "H. Patil"],
    bowlers: ["R. Shetty", "M. Naik", "T. Sawant", "D. Kulkarni", "H. Patil"],
    keeper: "K. Joshi",
  },
};

export const MAX_OVERS = 20;
export const MAX_BALLS = MAX_OVERS * 6;
export const MAX_BOWLER_OVERS = 4;

export const surname = (name: string) => name.split(" ").slice(-1)[0];
export const otherTeam = (t: TeamCode): TeamCode => (t === "CHN" ? "MUM" : "CHN");

export type ExtraKind = "wd" | "nb" | "lb" | "b";
export type WicketKind = "bowled" | "caught" | "lbw" | "run out" | "stumped";

export interface Extra {
  kind: ExtraKind;
  runs: number; // wd: total wides; nb: the 1-run penalty; lb/b: runs taken
}

export interface Outcome {
  bowler: string;
  runs: number; // off the bat
  extra: Extra | null;
  wicket: { kind: WicketKind; fielder: string | null } | null;
}

export interface BatterCard {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: string | null; // dismissal text, null = not out
}

export interface BowlerCard {
  name: string;
  balls: number; // legal balls
  runs: number;
  wkts: number;
  maidens: number;
  wides: number;
  noballs: number;
}

export interface OverSummary {
  over: number; // 1-based
  runs: number;
  wkts: number;
  bowler: string;
}

export interface FallOfWicket {
  wkt: number;
  runs: number;
  label: string;
  player: string;
}

export interface Innings {
  number: 1 | 2;
  batting: TeamCode;
  bowling: TeamCode;
  runs: number;
  wkts: number;
  balls: number; // legal balls
  extras: Record<ExtraKind, number>;
  batters: BatterCard[];
  striker: number;
  nonStriker: number;
  nextIn: number;
  bowlers: BowlerCard[];
  bowler: string | null; // bowler of the over in progress, null between overs
  lastOverBowler: string | null;
  over: number; // 1-based over of the latest delivery, 0 before the first ball
  ballsInOver: number;
  overRuns: number;
  overWkts: number;
  bowlerOverRuns: number;
  fow: FallOfWicket[];
  partnership: { runs: number; balls: number };
  overs: OverSummary[];
  done: boolean;
  target: number | null;
}

export interface MatchState {
  cycle: number;
  innings: Innings[];
  result: string | null;
  winner: TeamCode | null;
}

export interface BallWicket {
  kind: WicketKind;
  fielder: string | null;
  player: string;
  desc: string;
}

/** Everything about a delivery except the fields the server adds (seq, matchId, ts, commentary). */
export interface BallCore {
  type: "ball";
  cycle: number;
  innings: number;
  over: number; // 1-based over number
  ballInOver: number; // legal balls bowled in this over so far
  label: string; // "15.3"
  legal: boolean;
  bowler: string;
  batter: string;
  nonStriker: string;
  runs: number;
  extra: Extra | null;
  wicket: BallWicket | null;
  total: number; // runs added to the score by this delivery
  battingTeam: TeamCode;
  bowlingTeam: TeamCode;
  score: { runs: number; wkts: number; balls: number };
  target: number | null;
  batterScore: { runs: number; balls: number };
  overComplete: boolean;
  overSummary: OverSummary | null;
  inningsComplete: boolean;
  matchComplete: boolean;
  result: string | null;
  text: string;
}

const card = (name: string): BatterCard => ({ name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null });

export function newInnings(number: 1 | 2, batting: TeamCode, target: number | null): Innings {
  const lineup = TEAMS[batting].players;
  return {
    number,
    batting,
    bowling: otherTeam(batting),
    runs: 0,
    wkts: 0,
    balls: 0,
    extras: { wd: 0, nb: 0, lb: 0, b: 0 },
    batters: [card(lineup[0]), card(lineup[1])],
    striker: 0,
    nonStriker: 1,
    nextIn: 2,
    bowlers: [],
    bowler: null,
    lastOverBowler: null,
    over: 0,
    ballsInOver: 0,
    overRuns: 0,
    overWkts: 0,
    bowlerOverRuns: 0,
    fow: [],
    partnership: { runs: 0, balls: 0 },
    overs: [],
    done: false,
    target,
  };
}

/** Odd loops: Chennai bat first; even loops: Mumbai bat first. */
export function newMatch(cycle: number): MatchState {
  return { cycle, innings: [newInnings(1, cycle % 2 === 1 ? "CHN" : "MUM", null)], result: null, winner: null };
}

export const currentInnings = (s: MatchState) => s.innings[s.innings.length - 1];

function bowlerCard(inn: Innings, name: string): BowlerCard {
  let b = inn.bowlers.find((x) => x.name === name);
  if (!b) {
    b = { name, balls: 0, runs: 0, wkts: 0, maidens: 0, wides: 0, noballs: 0 };
    inn.bowlers.push(b);
  }
  return b;
}

type Rng = () => number;

function pick<T>(items: T[], rng: Rng): T {
  return items[Math.floor(rng() * items.length)];
}

function weighted<T>(table: [T, number][], rng: Rng): T {
  let r = rng();
  for (const [value, w] of table) {
    if (r < w) return value;
    r -= w;
  }
  return table[table.length - 1][0];
}

/** Choose the next over's bowler: not the last over's bowler, under 4 overs, most overs left first. */
export function pickBowler(inn: Innings, rng: Rng = Math.random): string {
  const oversBy = (name: string) => Math.floor((inn.bowlers.find((b) => b.name === name)?.balls ?? 0) / 6);
  const pool = TEAMS[inn.bowling].bowlers.filter((n) => n !== inn.lastOverBowler && oversBy(n) < MAX_BOWLER_OVERS);
  if (pool.length === 0) return pick(TEAMS[inn.bowling].bowlers.filter((n) => n !== inn.lastOverBowler), rng);
  const most = Math.max(...pool.map((n) => MAX_BOWLER_OVERS - oversBy(n)));
  return pick(pool.filter((n) => MAX_BOWLER_OVERS - oversBy(n) === most), rng);
}

type Legal = "0" | "1" | "2" | "3" | "4" | "6" | "W" | "lb" | "b";

const PHASES: Record<"powerplay" | "middle" | "death", [Legal, number][]> = {
  powerplay: [["0", 0.36], ["1", 0.28], ["2", 0.07], ["3", 0.01], ["4", 0.16], ["6", 0.05], ["W", 0.045], ["lb", 0.02], ["b", 0.005]],
  middle: [["0", 0.34], ["1", 0.33], ["2", 0.085], ["3", 0.01], ["4", 0.115], ["6", 0.05], ["W", 0.045], ["lb", 0.02], ["b", 0.005]],
  death: [["0", 0.27], ["1", 0.31], ["2", 0.09], ["3", 0.01], ["4", 0.14], ["6", 0.09], ["W", 0.065], ["lb", 0.02], ["b", 0.005]],
};

const WICKETS: [WicketKind, number][] = [["caught", 0.55], ["bowled", 0.2], ["lbw", 0.12], ["run out", 0.08], ["stumped", 0.05]];

/** Decide what happens on the next delivery of the current innings. */
export function generate(s: MatchState, rng: Rng = Math.random): Outcome {
  const inn = currentInnings(s);
  const bowler = inn.bowler ?? pickBowler(inn, rng);
  const r = rng();
  if (r < 0.035) return { bowler, runs: 0, extra: { kind: "wd", runs: rng() < 0.05 ? 5 : 1 }, wicket: null };
  if (r < 0.045) return { bowler, runs: pick([0, 0, 0, 1, 1, 2, 4, 6], rng), extra: { kind: "nb", runs: 1 }, wicket: null };

  const phase = inn.balls < 36 ? "powerplay" : inn.balls >= 96 ? "death" : "middle";
  const ev = weighted(PHASES[phase], rng);
  if (ev === "W") {
    const kind = weighted(WICKETS, rng);
    const fielders = TEAMS[inn.bowling].players.filter((p) => p !== bowler);
    const fielder =
      kind === "caught" ? (rng() < 0.1 ? bowler : pick(fielders, rng))
      : kind === "run out" ? pick(fielders, rng)
      : kind === "stumped" ? TEAMS[inn.bowling].keeper
      : null;
    return { bowler, runs: 0, extra: null, wicket: { kind, fielder } };
  }
  if (ev === "lb" || ev === "b") return { bowler, runs: 0, extra: { kind: ev, runs: pick([1, 1, 1, 2, 4], rng) }, wicket: null };
  return { bowler, runs: Number(ev), extra: null, wicket: null };
}

function dismissal(kind: WicketKind, fielder: string | null, bowler: string): string {
  switch (kind) {
    case "caught":
      return fielder === bowler ? `c & b ${surname(bowler)}` : `c ${surname(fielder ?? "")} b ${surname(bowler)}`;
    case "bowled":
      return `b ${surname(bowler)}`;
    case "lbw":
      return `lbw b ${surname(bowler)}`;
    case "run out":
      return `run out (${surname(fielder ?? "")})`;
    case "stumped":
      return `st ${surname(fielder ?? "")} b ${surname(bowler)}`;
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function resultWord(o: Outcome, score: { runs: number; balls: number }, batter: string): string {
  if (o.wicket) {
    const how =
      o.wicket.kind === "caught" ? (o.wicket.fielder === o.bowler ? "Caught and bowled" : `Caught by ${surname(o.wicket.fielder ?? "")}`)
      : o.wicket.kind === "run out" ? `Run out by ${surname(o.wicket.fielder ?? "")}`
      : o.wicket.kind === "lbw" ? "LBW"
      : o.wicket.kind === "bowled" ? "Bowled"
      : "Stumped";
    return `OUT! ${how}. ${surname(batter)} ${score.runs} (${score.balls})`;
  }
  if (o.extra?.kind === "wd") return o.extra.runs === 1 ? "wide" : `${o.extra.runs} wides`;
  if (o.extra?.kind === "nb") return o.runs === 0 ? "no ball" : `no ball, ${o.runs === 4 ? "FOUR" : o.runs === 6 ? "SIX" : plural(o.runs, "run")}`;
  if (o.extra?.kind === "lb") return plural(o.extra.runs, "leg bye");
  if (o.extra?.kind === "b") return plural(o.extra.runs, "bye");
  if (o.runs === 0) return "no run";
  if (o.runs === 4) return "FOUR";
  if (o.runs === 6) return "SIX";
  return plural(o.runs, "run");
}

/** Apply one delivery to the match state (mutates `s`) and describe it. */
export function apply(s: MatchState, o: Outcome): BallCore {
  const inn = currentInnings(s);
  if (inn.done || s.result) throw new Error("innings already complete");

  if (inn.bowler === null) {
    inn.bowler = o.bowler;
    inn.over += 1;
    inn.ballsInOver = 0;
    inn.overRuns = 0;
    inn.overWkts = 0;
    inn.bowlerOverRuns = 0;
  }
  const bw = bowlerCard(inn, o.bowler);
  const striker = inn.batters[inn.striker];
  const batter = striker.name;
  const nonStriker = inn.batters[inn.nonStriker].name;

  let legal = true;
  let total = 0;
  let toBowler = 0;
  let ran = 0; // runs physically run, decides the strike

  if (o.extra?.kind === "wd") {
    legal = false;
    total = toBowler = o.extra.runs;
    inn.extras.wd += total;
    bw.wides += 1;
    ran = o.extra.runs === 5 ? 0 : o.extra.runs - 1;
  } else if (o.extra?.kind === "nb") {
    legal = false;
    total = toBowler = 1 + o.runs;
    inn.extras.nb += 1;
    striker.runs += o.runs;
    striker.balls += 1;
    if (o.runs === 4) striker.fours += 1;
    if (o.runs === 6) striker.sixes += 1;
    bw.noballs += 1;
    ran = o.runs === 4 || o.runs === 6 ? 0 : o.runs;
  } else if (o.extra) {
    total = o.extra.runs;
    inn.extras[o.extra.kind] += total;
    striker.balls += 1;
    ran = o.extra.runs === 4 ? 0 : o.extra.runs;
  } else {
    total = toBowler = o.runs;
    striker.runs += o.runs;
    striker.balls += 1;
    if (o.runs === 4) striker.fours += 1;
    if (o.runs === 6) striker.sixes += 1;
    ran = o.runs === 4 || o.runs === 6 ? 0 : o.runs;
  }

  bw.runs += toBowler;
  inn.bowlerOverRuns += toBowler;
  if (legal) {
    bw.balls += 1;
    inn.balls += 1;
    inn.ballsInOver += 1;
  }
  inn.runs += total;
  inn.overRuns += total;
  inn.partnership.runs += total;
  if (legal) inn.partnership.balls += 1;

  const label = `${inn.over - 1}.${legal ? inn.ballsInOver : inn.ballsInOver + 1}`;
  const batterScore = { runs: striker.runs, balls: striker.balls };

  let wicket: BallWicket | null = null;
  if (o.wicket) {
    const desc = dismissal(o.wicket.kind, o.wicket.fielder, o.bowler);
    if (o.wicket.kind !== "run out") bw.wkts += 1;
    striker.out = desc;
    inn.wkts += 1;
    inn.overWkts += 1;
    inn.fow.push({ wkt: inn.wkts, runs: inn.runs, label, player: batter });
    inn.partnership = { runs: 0, balls: 0 };
    wicket = { kind: o.wicket.kind, fielder: o.wicket.fielder, player: batter, desc };
    if (inn.wkts < 10) {
      inn.batters.push(card(TEAMS[inn.batting].players[inn.nextIn]));
      inn.nextIn += 1;
      inn.striker = inn.batters.length - 1;
    }
  } else if (ran % 2 === 1) {
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  }

  let overComplete = false;
  let overSummary: OverSummary | null = null;
  if (legal && inn.ballsInOver === 6) {
    overComplete = true;
    overSummary = { over: inn.over, runs: inn.overRuns, wkts: inn.overWkts, bowler: o.bowler };
    inn.overs.push(overSummary);
    if (inn.bowlerOverRuns === 0) bw.maidens += 1;
    inn.lastOverBowler = o.bowler;
    inn.bowler = null;
    [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
  }

  const score = { runs: inn.runs, wkts: inn.wkts, balls: inn.balls };
  const chased = inn.target !== null && inn.runs >= inn.target;
  const inningsComplete = inn.wkts >= 10 || inn.balls >= MAX_BALLS || chased;
  if (inningsComplete) {
    inn.done = true;
    if (!overSummary) {
      overSummary = { over: inn.over, runs: inn.overRuns, wkts: inn.overWkts, bowler: o.bowler };
      inn.overs.push(overSummary);
    }
    if (inn.number === 1) {
      s.innings.push(newInnings(2, inn.bowling, inn.runs + 1));
    } else {
      const target = inn.target ?? 0;
      if (chased) {
        s.winner = inn.batting;
        s.result = `${TEAMS[inn.batting].name} won by ${plural(10 - inn.wkts, "wicket")}`;
      } else if (inn.runs === target - 1) {
        s.result = "Match tied";
      } else {
        s.winner = inn.bowling;
        s.result = `${TEAMS[inn.bowling].name} won by ${plural(target - 1 - inn.runs, "run")}`;
      }
    }
  }

  return {
    type: "ball",
    cycle: s.cycle,
    innings: inn.number,
    over: inn.over,
    ballInOver: inn.ballsInOver,
    label,
    legal,
    bowler: o.bowler,
    batter,
    nonStriker,
    runs: o.runs,
    extra: o.extra,
    wicket,
    total,
    battingTeam: inn.batting,
    bowlingTeam: inn.bowling,
    score,
    target: inn.target,
    batterScore,
    overComplete,
    overSummary,
    inningsComplete,
    matchComplete: s.result !== null,
    result: s.result,
    text: `${surname(o.bowler)} to ${surname(batter)}, ${resultWord(o, batterScore, batter)}`,
  };
}

export function outcomeFromBall(b: Pick<BallCore, "bowler" | "runs" | "extra" | "wicket">): Outcome {
  return {
    bowler: b.bowler,
    runs: b.runs,
    extra: b.extra,
    wicket: b.wicket ? { kind: b.wicket.kind, fielder: b.wicket.fielder } : null,
  };
}

/** Rebuild a loop's full state from its stored balls (in seq order). */
export function replay(cycle: number, balls: Pick<BallCore, "bowler" | "runs" | "extra" | "wicket">[]): MatchState {
  const s = newMatch(cycle);
  for (const b of balls) {
    if (s.result) break;
    apply(s, outcomeFromBall(b));
  }
  return s;
}
