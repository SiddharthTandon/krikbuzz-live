// Puts realistic questions to the no-AI answer path and prints every reply, for review.
//   npx tsx scripts/probe-ask.ts
import { apply, generate, newMatch, type BallCore, type MatchState } from "../shared/cricket";
import { directAnswer } from "../server/ai/facts";

function play(until: (s: MatchState) => boolean, seed = 11): [MatchState, BallCore[]] {
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const s = newMatch(1);
  const balls: BallCore[] = [];
  while (!until(s) && !s.result) balls.push(apply(s, generate(s, r)));
  return [s, balls];
}

const QUESTIONS = (process.argv[2] ?? "").length ? process.argv.slice(2) : [
  "score?", "score", "what's the score", "current score", "scorecard", "total", "what is chennai's total", "how much has mumbai scored",
  "how many wickets down", "wickets?", "how many wickets has chennai lost",
  "who is batting", "who's on strike", "who are the batsmen", "batters at the crease", "who is batting right now", "who is at the crease",
  "who is bowling", "current bowler", "who's bowling now", "who bowled the last over",
  "top scorer", "highest scorer", "who scored the most runs", "best batsman", "who is the best batter", "leading run scorer for mumbai",
  "most sixes", "how many sixes", "total sixes in the match", "how many boundaries", "most boundaries", "how many fours has chennai hit",
  "most wickets", "best bowler", "who took the most wickets", "best bowling figures", "who has taken wickets",
  "best economy", "worst economy", "most expensive bowler", "economy rate of shetty",
  "extras", "how many wides", "no balls?", "how many no balls have been bowled",
  "partnership", "current partnership", "highest partnership",
  "run rate", "crr", "required run rate", "rrr", "what's the required rate", "projected score",
  "target", "how much to win", "how many runs needed", "runs required", "how many more runs does mumbai need",
  "who won", "result", "is the match over", "match status",
  "fall of wickets", "last wicket", "who got out last", "how did raman get out", "who dismissed raman", "who got out", "how many batsmen are out",
  "which teams are playing", "who is playing", "chennai vs who", "playing teams",
  "chennai squad", "mumbai playing 11", "who is the keeper", "toss",
  "venue", "where is the match being played", "when did the match start",
  "powerplay score", "runs in the last 5 overs", "how many dot balls", "how many maidens", "has anyone scored a fifty", "any half century",
  "strike rate of menon", "raman strike rate", "how many balls has rao faced", "is raman out?", "who is next to bat", "yet to bat",
  "how many overs bowled", "overs completed", "what happened on the last ball", "last ball", "best over", "most expensive over",
  "this over", "who hit the last six", "last boundary", "death overs", "middle overs", "who has the best strike rate", "lowest strike rate",
  "who will win", "win probability", "hello", "thanks", "how is the pitch", "who is the umpire", "How is Chennai's innings going overall?",
];

const states: [string, [MatchState, BallCore[]]][] = [
  ["FIRST INNINGS (over ~8)", play((s) => s.innings[0].balls >= 46)],
  ["CHASE (over ~12)", play((s) => s.innings.length === 2 && s.innings[1].balls >= 70)],
  ["MATCH OVER", play(() => false)],
];

for (const [label, [s, balls]] of states) {
  console.log(`\n===== ${label}: ${s.innings.map((i) => `${i.batting} ${i.runs}/${i.wkts} (${Math.floor(i.balls / 6)}.${i.balls % 6})`).join(" | ")} ${s.result ?? ""}`);
  for (const q of QUESTIONS) console.log(`${q.padEnd(42)} -> ${directAnswer(q, s, balls) ?? "·· (to AI / refused)"}`);
}
