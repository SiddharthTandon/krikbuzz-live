// The fact sheet: everything "Ask the match" is allowed to know, built from the
// stored balls. Common questions are answered straight from it, without an LLM.
import { currentInnings, MAX_BALLS, MAX_OVERS, surname, TEAMS, type BallCore, type BatterCard, type Innings, type MatchState, type TeamCode } from "../../shared/cricket";
import { economy, oversText, rate, requiredRate, runRate, strikeRate } from "../../shared/format";
import type { LoopResult } from "../../shared/types";

/** Runs added for each wicket, from the fall of wickets plus the stand still going (or not out at the end). */
function partnerships(inn: Innings) {
  const list = inn.fow.map((f, k) => ({ wicket: k + 1, runs: f.runs - (k > 0 ? inn.fow[k - 1].runs : 0), unbroken: false }));
  if (inn.wkts < 10 && (inn.balls > 0 || inn.runs > 0)) list.push({ wicket: inn.wkts + 1, runs: inn.runs - (inn.fow[inn.fow.length - 1]?.runs ?? 0), unbroken: true });
  return list;
}

export function inningsFacts(inn: Innings) {
  const team = TEAMS[inn.batting];
  const batted = new Set(inn.batters.map((b) => b.name));
  const facts: Record<string, unknown> = {
    innings: inn.number,
    battingTeam: `${team.name} (${team.code})`,
    bowlingTeam: `${TEAMS[inn.bowling].name} (${inn.bowling})`,
    status: inn.done ? "complete" : "in progress",
    score: `${inn.runs}/${inn.wkts}`,
    runs: inn.runs,
    wickets: inn.wkts,
    overs: oversText(inn.balls),
    runRate: rate(runRate(inn.runs, inn.balls)),
    extras: { total: inn.extras.wd + inn.extras.nb + inn.extras.lb + inn.extras.b, wides: inn.extras.wd, noBalls: inn.extras.nb, legByes: inn.extras.lb, byes: inn.extras.b },
    fours: inn.batters.reduce((n, b) => n + b.fours, 0),
    sixes: inn.batters.reduce((n, b) => n + b.sixes, 0),
    batting: inn.batters.map((b) => ({
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: strikeRate(b.runs, b.balls),
      dismissal: b.out ?? "not out",
    })),
    yetToBat: team.players.filter((p) => !batted.has(p)),
    bowling: inn.bowlers.map((b) => ({
      name: b.name,
      overs: oversText(b.balls),
      maidens: b.maidens,
      runs: b.runs,
      wickets: b.wkts,
      economy: economy(b.runs, b.balls),
      wides: b.wides,
      noBalls: b.noballs,
    })),
    fallOfWickets: inn.fow.map((f) => `${f.wkt}-${f.runs} (${f.player}, ${f.label} ov)`),
    partnerships: partnerships(inn),
    runsPerOver: inn.overs.map((o) => ({ over: o.over, runs: o.runs, wickets: o.wkts, bowler: o.bowler })),
  };
  if (!inn.done) {
    facts.atTheCrease = [inn.batters[inn.striker]?.name + " (on strike)", inn.batters[inn.nonStriker]?.name].filter(Boolean);
    facts.currentBowler = inn.bowler;
    facts.currentPartnership = { runs: inn.partnership.runs, balls: inn.partnership.balls };
  }
  if (inn.target !== null) {
    facts.target = inn.target;
    if (!inn.done) {
      facts.runsNeeded = Math.max(0, inn.target - inn.runs);
      facts.ballsLeft = MAX_BALLS - inn.balls;
      facts.requiredRate = rate(requiredRate(inn.target, inn.runs, inn.balls));
    }
  }
  return facts;
}

const resultLine = (p: LoopResult) =>
  `${p.result} (${p.innings.map((i) => `${TEAMS[i.team].name} ${i.runs}/${i.wkts} in ${i.overs} overs`).join(", ")})`;

export function buildFacts(s: MatchState, balls: BallCore[] = [], previous: LoopResult[] = []) {
  return {
    match: `${TEAMS.CHN.name} vs ${TEAMS.MUM.name}, a ${MAX_OVERS}-over demo match (loop ${s.cycle})`,
    result: s.result ?? "in progress",
    innings: s.innings.filter((i) => i.balls > 0 || i.number === 1 || !i.done).map(inningsFacts),
    recentBalls: balls.slice(-12).map((b) => `${b.label}: ${b.text}`),
    previousMatches: previous.map((p) => ({ loop: p.cycle, result: resultLine(p), topScorer: p.topBatter, bestBowler: p.bestBowler })),
  };
}

// ---------- direct answers for common questions ----------

function teamFilter(q: string): TeamCode | null {
  if (/\b(chennai|chn|cyclones)\b/i.test(q)) return "CHN";
  if (/\b(mumbai|mum|monsoons)\b/i.test(q)) return "MUM";
  return null;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : w.endsWith("x") ? "es" : "s"}`;
const listJoin = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
function ordinal(n: number) {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${suffix}`;
}
/** "Chennai Cyclones' innings", not "Cyclones's". */
const poss = (name: string) => (name.endsWith("s") ? `${name}'` : `${name}'s`);
const hasBatted = (i: Innings) => i.balls > 0 || i.runs > 0;
const notYet = (t: TeamCode, what = "batted") => `${TEAMS[t].name} haven't ${what} yet in this loop of the match.`;
const NUMBER_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10 };

const PLAYERS = Object.values(TEAMS).flatMap((t) => t.players.map((name) => ({ name, team: t.code, key: surname(name).toLowerCase() })));

/** A player named in the question, matched by surname ("how is Raman doing?"). */
function findPlayer(q: string) {
  return PLAYERS.find((p) => new RegExp(`\\b${p.key}\\b`).test(q)) ?? null;
}

function playerLine(s: MatchState, p: { name: string; team: TeamCode }) {
  const who = `${p.name} (${p.team}${TEAMS[p.team].keeper === p.name ? ", wicketkeeper" : ""})`;
  const batInn = s.innings.find((i) => i.batting === p.team);
  const bat = batInn?.batters.find((b) => b.name === p.name);
  const bowl = s.innings.find((i) => i.bowling === p.team)?.bowlers.find((b) => b.name === p.name && b.balls > 0);
  const parts: string[] = [];
  if (bat) {
    const finished = bat.out !== null || batInn!.done;
    parts.push(`${finished ? "made" : "has"} ${bat.runs} off ${plural(bat.balls, "ball")} (${plural(bat.fours, "four")}, ${plural(bat.sixes, "six")}, strike rate ${strikeRate(bat.runs, bat.balls)}), ${bat.out ?? "not out"}`);
  }
  if (bowl) {
    const ext = bowl.wides + bowl.noballs > 0 ? `, ${plural(bowl.wides, "wide")} and ${plural(bowl.noballs, "no-ball")}` : "";
    parts.push(`${bat ? "and with the ball took" : "took"} ${bowl.wkts} for ${bowl.runs} in ${oversText(bowl.balls)} overs (economy ${economy(bowl.runs, bowl.balls)}${ext})`);
  }
  if (parts.length === 0) return `${who} hasn't batted or bowled yet in this loop of the match.`;
  return `${who} ${parts.join(" ")}.`;
}

function allBatters(s: MatchState, team: TeamCode | null) {
  return s.innings.filter((i) => !team || i.batting === team).flatMap((i) => i.batters.map((b) => ({ ...b, team: i.batting })));
}

function allBowlers(s: MatchState, team: TeamCode | null) {
  return s.innings.filter((i) => !team || i.bowling === team).flatMap((i) => i.bowlers.map((b) => ({ ...b, team: i.bowling })));
}

function scoreLine(inn: Innings) {
  return `${TEAMS[inn.batting].name} ${inn.runs}/${inn.wkts} (${oversText(inn.balls)} ov)`;
}

/** One delivery as a short chip: "4", "W", "1wd". */
const chip = (b: BallCore) => (b.wicket ? "W" : b.extra ? `${b.total}${b.extra.kind}` : String(b.total));

/** Runs and wickets in a range of overs (powerplay, death overs, the last few overs). */
function rangeLine(i: Innings, from: number, to: number, label: string) {
  const done = i.overs.filter((o) => o.over >= from && o.over <= to);
  const live = !i.done && i.bowler !== null && i.over >= from && i.over <= to;
  const name = TEAMS[i.batting].name;
  if (done.length === 0 && !live) {
    return i.done ? `${poss(name)} innings ended before the ${label}.` : `The ${label} (overs ${from}-${to}) of ${poss(name)} innings ${label === "powerplay" ? "hasn't" : "haven't"} started yet.`;
  }
  const runs = done.reduce((n, o) => n + o.runs, 0) + (live ? i.overRuns : 0);
  const wkts = done.reduce((n, o) => n + o.wkts, 0) + (live ? i.overWkts : 0);
  const complete = i.done || done.some((o) => o.over === to);
  return `${name} scored ${plural(runs, "run")} for ${plural(wkts, "wicket")} in the ${label} (overs ${from}-${to})${complete ? "" : ", so far"}.`;
}

/**
 * Answers questions the data covers directly. Returns null when the question needs the LLM.
 * Order matters: specific questions are checked before general ones ("most expensive over"
 * before "most expensive bowler", "runs in the last over" before "how many runs").
 */
export function directAnswer(question: string, s: MatchState, balls: BallCore[] = [], previous: LoopResult[] = []): string | null {
  const q = question.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, " ").trim();
  const team = teamFilter(q);
  const inn = currentInnings(s);
  const teamInn = team ? (s.innings.find((i) => i.batting === team && hasBatted(i)) ?? null) : null;
  const teamBowled = team ? s.innings.some((i) => i.bowling === team && hasBatted(i)) : true;
  const player = findPlayer(q);
  const superlative = /\b(most|top|best|highest|leading|worst|lowest|cheapest|biggest|costliest)\b/.test(q);

  // Earlier loops of the demo match are stored (the last 5); anything beyond that goes to the refusal path.
  if (/(last|previous|earlier|recent) (match|matches|game|games|loop|loops)|recent results|past results|earlier results/.test(q)) {
    if (previous.length === 0) return s.cycle === 1 ? "This is the first loop of the demo match, so there are no earlier results yet." : "No earlier results are stored.";
    const p = previous[0];
    const many = /matches|games|loops|results/.test(q);
    if (many) return `Recent results: ${previous.map((x) => `loop ${x.cycle}, ${resultLine(x)}`).join("; ")}.`;
    const star = p.topBatter ? ` Top scorer: ${p.topBatter.name} (${p.topBatter.team}) ${p.topBatter.runs} off ${p.topBatter.balls}.` : "";
    const bowl = p.bestBowler && p.bestBowler.wkts > 0 ? ` Best bowling: ${p.bestBowler.name} (${p.bestBowler.team}) ${p.bestBowler.wkts} for ${p.bestBowler.runs}.` : "";
    return `In the previous match (loop ${p.cycle}): ${resultLine(p)}.${star}${bowl}`;
  }
  if (/(other|next) (match|game|loop|season)|yesterday|last year|history|all[- ]time|career|\brecords?\b|\b(19|20)\d{2}\b|world cup|\bipl\b|\bodi\b|test match|t20i|international/.test(q)) return null;

  const situation = () => {
    if (s.result) return `${s.result}.`;
    if (inn.target === null) {
      return `${TEAMS[inn.batting].name} are batting first: ${inn.runs}/${inn.wkts} after ${oversText(inn.balls)} overs, at ${rate(runRate(inn.runs, inn.balls))} an over.`;
    }
    return `${TEAMS[inn.batting].name} need ${Math.max(0, inn.target - inn.runs)} from ${plural(MAX_BALLS - inn.balls, "ball")} with ${plural(10 - inn.wkts, "wicket")} in hand. Required rate ${rate(requiredRate(inn.target, inn.runs, inn.balls))}, current rate ${rate(runRate(inn.runs, inn.balls))}.`;
  };
  const overBalls = (innings: number, over: number) => balls.filter((b) => b.innings === innings && b.over === over).map(chip);

  // --- people ---
  if (/wicket ?-?keepers?|\bkeepers?\b|\bwk\b/.test(q)) {
    const teams = team ? [TEAMS[team]] : [TEAMS.CHN, TEAMS.MUM];
    return teams.map((t) => `${poss(t.name)} wicketkeeper is ${t.keeper}.`).join(" ");
  }
  if (player && !superlative) return playerLine(s, player);

  // --- "most / best" questions ---
  const overSup = q.match(/\b(most expensive|costliest|biggest|highest[- ]scoring|cheapest|tightest|most economical) over\b/);
  if (overSup) {
    const pool = s.innings.filter((i) => !team || i.batting === team).flatMap((i) => i.overs.map((o) => ({ ...o, batting: i.batting })));
    if (pool.length === 0) return "No over has been completed yet in this loop of the match.";
    const cheap = /cheapest|tightest|economical/.test(overSup[1]);
    const o = pool.reduce((a, b) => ((cheap ? b.runs < a.runs : b.runs > a.runs) ? b : a));
    return `The ${cheap ? "cheapest" : "most expensive"} over was over ${o.over} of ${poss(TEAMS[o.batting].name)} innings, bowled by ${o.bowler}: ${plural(o.runs, "run")}${o.wkts ? ` and ${plural(o.wkts, "wicket")}` : ""}.`;
  }
  if (/top[- ]?scorer|highest (individual )?score|most runs|leading run|scored the most|best bat(ter|sman|smen)|top bat/.test(q)) {
    if (team && !teamInn) return notYet(team);
    const top = allBatters(s, team).filter((b) => b.balls > 0).sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
    if (!top) return "Nobody has faced a ball yet in this loop of the match.";
    return `${top.name} (${top.team}) is the top scorer with ${top.runs} off ${plural(top.balls, "ball")}.`;
  }
  const hitWord = q.match(/\b(sixes|6s|fours|4s|boundaries)\b/)?.[1];
  const hitKey = !hitWord ? null : /six|6s/.test(hitWord) ? "sixes" : /four|4s/.test(hitWord) ? "fours" : "boundaries";
  const hits = (b: BatterCard) => (hitKey === "boundaries" ? b.fours + b.sixes : hitKey === "sixes" ? b.sixes : b.fours);
  if (hitKey && /\bmost\b/.test(q)) {
    if (team && !teamInn) return notYet(team);
    const pool = allBatters(s, team);
    const max = Math.max(0, ...pool.map(hits));
    if (max === 0) return `No ${hitKey} have been hit yet${team ? ` by ${TEAMS[team].name}` : ""}.`;
    const tied = pool.filter((b) => hits(b) === max).map((b) => `${b.name} (${b.team})`);
    return tied.length === 1 ? `${tied[0]} has hit the most ${hitKey}: ${max}.` : `${listJoin(tied)} have hit the most ${hitKey}: ${max} each.`;
  }
  if (/fift(y|ies)|half[- ]?centur|centur(y|ies)|\bhundreds?\b|\b(50|100)\b/.test(q)) {
    if (team && !teamInn) return notYet(team);
    const mark = /centur|hundred|\b100\b/.test(q) && !/half/.test(q) ? 100 : 50;
    const word = mark === 100 ? "a hundred" : "50";
    const reached = allBatters(s, team).filter((b) => b.runs >= mark).sort((a, b) => b.runs - a.runs);
    if (reached.length === 0) {
      const top = allBatters(s, team).filter((b) => b.balls > 0).sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
      return `Nobody has reached ${word} yet${top ? `. The top score is ${top.runs}, by ${top.name} (${top.team})` : ""}.`;
    }
    return `${reached.length === 1 ? "One player has" : `${reached.length} players have`} reached ${word}: ${listJoin(reached.map((b) => `${b.name} (${b.team}) ${b.runs}${b.out ? "" : " not out"}`))}.`;
  }
  if (/most wickets|best bowl|leading wicket|top wicket|best figures/.test(q)) {
    if (!teamBowled) return notYet(team!, "bowled");
    const top = allBowlers(s, team).filter((b) => b.balls > 0).sort((a, b) => b.wkts - a.wkts || a.runs - b.runs)[0];
    if (!top) return "Nobody has bowled yet in this loop of the match.";
    if (top.wkts === 0) return "No bowler has taken a wicket yet.";
    return `${top.name} (${top.team}) has the most wickets: ${top.wkts} for ${top.runs} in ${oversText(top.balls)} overs.`;
  }
  if (/wicket[- ]?takers?|who (has |have )?(taken|took|got) (a |any )?wickets?|which bowlers? (have|has) (taken|got)/.test(q)) {
    const pool = allBowlers(s, team).filter((b) => b.wkts > 0).sort((a, b) => b.wkts - a.wkts || a.runs - b.runs);
    if (pool.length === 0) return team ? `No ${TEAMS[team].name} bowler has taken a wicket yet.` : "No bowler has taken a wicket yet.";
    return `Wicket takers: ${listJoin(pool.map((b) => `${b.name} (${b.team}) ${b.wkts} for ${b.runs}`))}.`;
  }
  if (/econom|most expensive|cheapest/.test(q)) {
    if (!teamBowled) return notYet(team!, "bowled");
    const pool = allBowlers(s, team).filter((b) => b.balls >= 6);
    if (pool.length === 0) return "No bowler has completed an over yet.";
    const worst = /worst|most expensive|least econom|highest/.test(q);
    pool.sort((a, b) => (worst ? -1 : 1) * (a.runs / a.balls - b.runs / b.balls));
    const b = pool[0];
    return `${b.name} (${b.team}) is the ${worst ? "most expensive" : "most economical"} bowler: ${b.runs} runs in ${oversText(b.balls)} overs, economy ${economy(b.runs, b.balls)}.`;
  }
  if (/strike ?rate/.test(q)) {
    if (team && !teamInn) return notYet(team);
    const pool = allBatters(s, team).filter((b) => b.balls >= 10);
    if (pool.length === 0) return "No batter has faced 10 balls yet, so there is no strike rate to compare.";
    const worst = /worst|lowest|slowest/.test(q);
    pool.sort((a, b) => (worst ? 1 : -1) * (a.runs / a.balls - b.runs / b.balls));
    const b = pool[0];
    return `${b.name} (${b.team}) has the ${worst ? "lowest" : "best"} strike rate of anyone who has faced 10 or more balls: ${strikeRate(b.runs, b.balls)} (${b.runs} off ${b.balls}).`;
  }
  if (/maidens?/.test(q)) {
    const pool = allBowlers(s, team).filter((b) => b.maidens > 0);
    if (pool.length === 0) return s.result ? "No maiden overs were bowled in this match." : "No maiden overs have been bowled yet.";
    return `Maiden overs: ${listJoin(pool.map((b) => `${b.name} (${b.team}) ${b.maidens}`))}.`;
  }
  if (/partnership/.test(q) && /highest|best|biggest|top|largest|most/.test(q)) {
    const pool = s.innings.filter((i) => hasBatted(i) && (!team || i.batting === team)).flatMap((i) => partnerships(i).map((p) => ({ ...p, batting: i.batting })));
    if (pool.length === 0) return team ? notYet(team) : "There has been no partnership yet in this loop of the match.";
    const best = pool.reduce((a, b) => (b.runs > a.runs ? b : a));
    return `The highest partnership is ${best.runs} for the ${ordinal(best.wicket)} wicket in ${poss(TEAMS[best.batting].name)} innings${best.unbroken ? " (unbroken)" : ""}.`;
  }
  if (player) return playerLine(s, player);

  // --- counts ---
  if (hitKey) {
    if (team && !teamInn) return notYet(team);
    const per = s.innings.filter((i) => hasBatted(i) && (!team || i.batting === team)).map((i) => ({ name: TEAMS[i.batting].name, n: i.batters.reduce((n, b) => n + hits(b), 0) }));
    if (per.length === 0) return `No ${hitKey} have been hit yet.`;
    const label = hitKey[0].toUpperCase() + hitKey.slice(1);
    if (per.length === 1) return `${label}: ${per[0].name} ${per[0].n}.`;
    return `${label}: ${per.map((p) => `${p.name} ${p.n}`).join(", ")}, ${per.reduce((n, p) => n + p.n, 0)} in all.`;
  }
  if (/extras|\bwides?\b|no[- ]?balls?|leg[- ]?byes?|\bbyes\b/.test(q)) {
    if (team && !teamInn) return notYet(team);
    const parts = s.innings
      .filter((i) => (!team || i.batting === team) && (hasBatted(i) || !i.done))
      .map((i) => {
        const e = i.extras;
        return `${TEAMS[i.batting].name} got ${e.wd + e.nb + e.lb + e.b} (wides ${e.wd}, no balls ${e.nb}, leg byes ${e.lb}, byes ${e.b})`;
      });
    return `Extras: ${parts.join("; ")}.`;
  }
  if (/dot balls?|\bdots\b/.test(q) && balls.length > 0) {
    if (team && !teamInn) return notYet(team);
    const per = s.innings
      .filter((i) => hasBatted(i) && (!team || i.batting === team))
      .map((i) => `${TEAMS[i.batting].name} ${balls.filter((b) => b.innings === i.number && b.legal && b.total === 0).length}`);
    if (per.length === 0) return "No balls have been bowled yet in this loop of the match.";
    return `Dot balls faced: ${per.join(", ")}.`;
  }
  if (/partnership/.test(q)) {
    if (inn.done || !hasBatted(inn)) return "There is no partnership in progress right now.";
    return `${inn.batters[inn.striker].name} and ${inn.batters[inn.nonStriker].name} have added ${inn.partnership.runs} off ${plural(inn.partnership.balls, "ball")}.`;
  }

  // --- match state ---
  if (/is the match (over|finished|done|complete)|has the match (ended|finished)|match (over|finished)\b/.test(q)) {
    return s.result ? `Yes. ${s.result}.` : `No, it's still in progress. ${situation()}`;
  }
  if (/who won|result|winner/.test(q) && !/\btoss\b/.test(q)) {
    return s.result ? `${s.result}.` : `The match is still in progress. ${situation()}`;
  }
  if (/fall of wickets?|\bfow\b|last wicket|latest wicket|most recent wicket|(got|gets|went) out last|last (man|batter|batsman|player) out|last (one )?to (get|go) out|who got out|wickets fell|dismissals/.test(q)) {
    if (team && !teamInn) return notYet(team);
    const i = teamInn ?? inn;
    if (i.fow.length === 0) return `${TEAMS[i.batting].name} haven't lost a wicket yet.`;
    if (/last|latest|most recent/.test(q)) {
      const f = i.fow[i.fow.length - 1];
      return `The last wicket was ${f.player}, out with the score on ${f.runs}/${f.wkt} after ${f.label} overs.`;
    }
    return `${TEAMS[i.batting].name} fall of wickets: ${i.fow.map((f) => `${f.wkt}-${f.runs} (${f.player}, ${f.label})`).join(", ")}.`;
  }
  if (/next (to bat|batter|batsman|man in|in\b)|yet to bat|still to bat|left to bat|who('?s| is) (coming )?in next|did not bat|didn't bat/.test(q)) {
    const t = team ?? inn.batting;
    const i = s.innings.find((x) => x.batting === t);
    if (!i || !hasBatted(i)) return `${TEAMS[t].name} haven't batted yet. Their order: ${TEAMS[t].players.join(", ")}.`;
    const inList = new Set(i.batters.map((b) => b.name));
    const left = TEAMS[t].players.filter((p) => !inList.has(p));
    if (i.done || s.result) return `${poss(TEAMS[t].name)} innings is over.${left.length ? ` Did not bat: ${left.join(", ")}.` : ""}`;
    if (left.length === 0) return `All of ${poss(TEAMS[t].name)} batters have come in.`;
    return `Next in for ${TEAMS[t].name}: ${left[0]}. Yet to bat: ${left.join(", ")}.`;
  }
  if (/bat(ted|ting|s)? first|bowl(ed|ing|s)? first|batting second|who('?s| is) chasing|\btoss\b/.test(q)) {
    const first = s.innings[0];
    const toss = /\btoss\b/.test(q) ? "The data doesn't record the toss. " : "";
    const firstVerb = s.innings.length > 1 ? "batted" : "are batting";
    const secondVerb = s.innings.length === 1 ? "will chase" : s.result ? "chased" : "are chasing";
    return `${toss}${TEAMS[first.batting].name} ${firstVerb} first and ${TEAMS[first.bowling].name} ${secondVerb}.`;
  }
  if (/who('?s| is| are) (batting|on strike|at the crease|in the middle)|batting now|at the crease|on strike|who are the (batsmen|batters)|(batsmen|batters) (in|at|batting)|current (batsmen|batters|batter|batsman)/.test(q)) {
    if (s.result) return `Nobody is batting: the match is over. ${s.result}.`;
    if (inn.done || !inn.batters[inn.striker]) return "Nobody is batting right now.";
    const st = inn.batters[inn.striker];
    const ns = inn.batters[inn.nonStriker];
    return `${st.name} is on strike with ${st.runs} (${st.balls}), and ${ns.name} has ${ns.runs} (${ns.balls}).`;
  }
  if (/who('?s| is) bowling|current bowler|bowling now|bowler now/.test(q)) {
    if (s.result) return `Nobody is bowling: the match is over. ${s.result}.`;
    const name = inn.bowler ?? inn.lastOverBowler;
    const b = inn.bowlers.find((x) => x.name === name);
    if (!b) return "Nobody has bowled yet in this innings.";
    const fig = `${b.wkts} for ${b.runs} in ${oversText(b.balls)} overs`;
    return inn.bowler ? `${b.name} is bowling: ${fig}.` : `It's between overs. ${b.name} bowled the last over and has ${fig}.`;
  }
  if (/\bwinning\b|who('?s| is) ahead|on top|state of (the )?(match|game)|match situation|situation|\bstatus\b|how('?s| is) the (match|game)( going)?/.test(q)) {
    const ahead = /winning|ahead|on top/.test(q);
    return !s.result && inn.target === null && ahead ? `${situation()} There is no target yet, so the data can't say who is ahead.` : situation();
  }

  // --- overs ---
  if (/(overs?|balls) (are )?(left|remaining|to go)/.test(q)) {
    if (s.result) return `${s.result}.`;
    const left = MAX_BALLS - inn.balls;
    return `${oversText(left)} overs (${plural(left, "ball")}) left in ${poss(TEAMS[inn.batting].name)} innings.`;
  }
  if (/overs? (have been |has been )?(bowled|completed|done|gone|played)|how many overs (have|has)/.test(q)) {
    if (team && !teamInn) return notYet(team);
    const i = teamInn ?? inn;
    return `${oversText(i.balls)} overs bowled in ${poss(TEAMS[i.batting].name)} innings (${plural(i.balls, "legal ball")}).`;
  }
  const last = balls[balls.length - 1];
  if (last && /last (ball|delivery)|previous (ball|delivery)|latest (ball|delivery)|what happened (just now|on the last|last)|that ball/.test(q)) {
    return `Last ball (${last.label}): ${last.text}. ${TEAMS[last.battingTeam].name} ${last.score.runs}/${last.score.wkts}.`;
  }
  const lastHit = q.match(/last (six|four|boundary)/)?.[1];
  if (lastHit && balls.length > 0) {
    const b = [...balls].reverse().find((x) => !x.extra && (lastHit === "six" ? x.runs === 6 : lastHit === "four" ? x.runs === 4 : x.runs >= 4));
    if (!b) return `No ${{ six: "sixes", four: "fours", boundary: "boundaries" }[lastHit]} have been hit yet in this loop of the match.`;
    return `The last ${lastHit} was hit by ${b.batter} off ${b.bowler} (ball ${b.label}).`;
  }
  if (/(last|previous) over|this over|current over/.test(q)) {
    if (/this over|current over/.test(q) && inn.bowler) {
      const chips = overBalls(inn.number, inn.over);
      return `Over ${inn.over} is in progress${chips.length ? ` (${chips.join(", ")})` : ""}: ${plural(inn.overRuns, "run")} off ${plural(inn.ballsInOver, "legal ball")} so far, bowled by ${inn.bowler}.`;
    }
    const src = inn.overs.length > 0 ? inn : s.innings[inn.number - 2];
    const o = src?.overs[src.overs.length - 1];
    if (!src || !o) return "No over has been completed yet in this loop of the match.";
    const chips = overBalls(src.number, o.over);
    return `The last completed over (over ${o.over} of ${poss(TEAMS[src.batting].name)} innings) went for ${plural(o.runs, "run")} and ${plural(o.wkts, "wicket")}, bowled by ${o.bowler}${chips.length ? `: ${chips.join(", ")}` : ""}.`;
  }
  const phase: [number, number, string] | null = /power ?play/.test(q) ? [1, 6, "powerplay"] : /middle overs/.test(q) ? [7, 15, "middle overs"] : /death overs/.test(q) ? [16, MAX_OVERS, "death overs"] : null;
  const lastN = q.match(/last (\d{1,2}|two|three|four|five|six|ten) overs/);
  if (phase || lastN) {
    if (team && !teamInn) return notYet(team);
    const i = teamInn ?? inn;
    if (phase) return rangeLine(i, ...phase);
    const n = NUMBER_WORDS[lastN![1]] ?? Number(lastN![1]);
    const lastDone = i.overs[i.overs.length - 1]?.over ?? 0;
    if (lastDone === 0) return `No over has been completed yet in ${poss(TEAMS[i.batting].name)} innings.`;
    const from = Math.max(1, lastDone - n + 1);
    return rangeLine(i, from, lastDone, `last ${plural(lastDone - from + 1, "completed over")}`);
  }
  const overAsked = q.match(/\bover (?:no\.? ?|number )?(\d{1,2})\b(?!\s*(runs?|balls?|wickets?|sixes|fours))|\b(\d{1,2})(?:st|nd|rd|th) over\b/);
  const overNo = overAsked ? Number(overAsked[1] ?? overAsked[3]) : 0;
  if (overNo >= 1 && overNo <= MAX_OVERS) {
    const pool = team ? s.innings.filter((i) => i.batting === team) : [inn, ...s.innings.filter((i) => i !== inn).reverse()];
    if (pool.length === 0) return notYet(team!);
    for (const i of pool) {
      const o = i.overs.find((x) => x.over === overNo);
      const chips = overBalls(i.number, overNo);
      if (o) return `Over ${overNo} of ${poss(TEAMS[i.batting].name)} innings went for ${plural(o.runs, "run")} and ${plural(o.wkts, "wicket")}, bowled by ${o.bowler}${chips.length ? `: ${chips.join(", ")}` : ""}.`;
      if (i.over === overNo && i.bowler) {
        return `Over ${overNo} of ${poss(TEAMS[i.batting].name)} innings is in progress: ${plural(i.overRuns, "run")} off ${plural(i.ballsInOver, "legal ball")} so far, bowled by ${i.bowler}.`;
      }
    }
    return `Over ${overNo} hasn't been bowled yet in ${poss(TEAMS[pool[0].batting].name)} innings.`;
  }

  // --- the chase and rates ---
  if (/target|need|required|rrr|to win|chasing/.test(q)) {
    if (inn.target === null) return `${TEAMS[inn.batting].name} are batting first, so there is no target yet.`;
    if (s.result) return `${s.result}.`;
    const need = inn.target - inn.runs;
    return `${TEAMS[inn.batting].name} need ${need} from ${MAX_BALLS - inn.balls} balls to reach the target of ${inn.target}. Required rate ${rate(requiredRate(inn.target, inn.runs, inn.balls))}.`;
  }
  if (/project|on course|heading for|par score|predicted score|expected score/.test(q)) {
    if (s.result) return `${s.result}.`;
    if (inn.target !== null) return situation();
    if (inn.balls < 6) return `It's too early to project a score: ${TEAMS[inn.batting].name} have faced ${plural(inn.balls, "legal ball")}.`;
    return `At the current rate of ${rate(runRate(inn.runs, inn.balls))} an over, ${TEAMS[inn.batting].name} would finish on about ${Math.round(runRate(inn.runs, inn.balls) * MAX_OVERS)}. They are ${inn.runs}/${inn.wkts} after ${oversText(inn.balls)} overs.`;
  }
  if (/run ?rate|\bcrr\b/.test(q)) {
    const i = teamInn ?? inn;
    if (team && !teamInn) return notYet(team);
    return `${TEAMS[i.batting].name} ${i.done ? "scored" : "are scoring"} at ${rate(runRate(i.runs, i.balls))} an over (${i.runs} in ${oversText(i.balls)} overs).`;
  }

  // --- the match itself ---
  if (/squads?|playing (xi|11|eleven)|line-?ups?|batting order|who are the players|list (of )?(the )?players/.test(q)) {
    const teams = team ? [TEAMS[team]] : [TEAMS.CHN, TEAMS.MUM];
    return teams.map((t) => `${t.name}: ${t.players.map((p) => (p === t.keeper ? `${p} (wk)` : p)).join(", ")}.`).join(" ");
  }
  if (/format|what (kind|type) of (match|game)|how many overs (is|are|in|per|each)|overs (per|each) (side|innings|team)/.test(q)) {
    return `It's a T20 demo match: ${MAX_OVERS} overs per side, ${TEAMS.CHN.name} vs ${TEAMS.MUM.name}. When it ends, a new match starts.`;
  }
  if (/\bteams?\b|who('?s| is| are) playing|which match|what match|\bvs\b|versus|fixture|between (whom|which)/.test(q)) {
    const first = s.innings[0];
    const now = s.result ? `${s.result}.` : `Right now: ${scoreLine(inn)}${inn.target !== null ? `, chasing ${inn.target}` : ""}.`;
    return `It's ${TEAMS.CHN.name} (CHN) vs ${TEAMS.MUM.name} (MUM), a ${MAX_OVERS}-over demo match. ${TEAMS[first.batting].name} ${s.innings.length > 1 ? "batted" : "are batting"} first. ${now}`;
  }
  if (/(what('?s| is) the )?score\b|scorecard|\btotal\b|\bscored\b|how many runs|how many wickets|wickets (down|lost|fallen|in hand)|^wickets\??$|how many (batsmen|batters|players) (are )?out|how are .* doing/.test(q)) {
    if (team) return teamInn ? `${scoreLine(teamInn)}.` : notYet(team);
    const lines = s.innings.filter((i) => hasBatted(i) || !i.done).map(scoreLine);
    return `${lines.join(". ")}.${s.result ? ` ${s.result}.` : ""}`;
  }
  return null;
}

/** Short ball description for the commentary prompt and template lines. */
export function ballFacts(b: { label: string; bowler: string; batter: string; text: string; battingTeam: TeamCode; score: { runs: number; wkts: number; balls: number }; target: number | null; batterScore: { runs: number; balls: number }; wicket: { desc: string } | null }) {
  const result = b.text.split(", ").slice(1).join(", ");
  return {
    over: b.label,
    bowler: surname(b.bowler),
    batter: surname(b.batter),
    result,
    batterScore: `${b.batterScore.runs} off ${b.batterScore.balls}`,
    score: `${b.battingTeam} ${b.score.runs}/${b.score.wkts} after ${oversText(b.score.balls)} overs`,
    chase: b.target ? `need ${Math.max(0, b.target - b.score.runs)} from ${120 - b.score.balls} balls` : null,
    dismissal: b.wicket?.desc ?? null,
  };
}
