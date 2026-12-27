// Scoreboard maths. Overs and run rates count legal balls only.

export const oversText = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

export const runRate = (runs: number, balls: number) => (balls === 0 ? 0 : (runs * 6) / balls);

export const requiredRate = (target: number, runs: number, balls: number, maxBalls = 120) => {
  const left = maxBalls - balls;
  const need = target - runs;
  if (need <= 0) return 0;
  return left <= 0 ? Infinity : (need * 6) / left;
};

export const rate = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : "-");

export const strikeRate = (runs: number, balls: number) => (balls === 0 ? "-" : ((runs * 100) / balls).toFixed(1));

export const economy = (runs: number, balls: number) => (balls === 0 ? "-" : ((runs * 6) / balls).toFixed(2));
