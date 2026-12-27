import { randomBytes } from "node:crypto";

export interface Config {
  port: number;
  isProd: boolean;
  databaseUrl: string | undefined; // unset = embedded Postgres (PGlite) in memory; "pglite:./data" = on disk
  redisUrl: string | undefined; // unset = single instance, in-memory bus and rate limits
  jwtSecret: string;
  ballIntervalMs: number;
  simAutostart: boolean;
  instanceId: string;
  groq: { key?: string; model: string };
  gemini: { key?: string; model: string };
  llmDailyBudget: number;
  llmRpm: number;
  admin: { email: string; password: string };
  fan: { email: string; password: string };
  clientDir: string;
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const env = process.env;
  const isProd = env.NODE_ENV === "production";
  const jwtSecret = env.JWT_SECRET ?? (isProd ? "" : "dev-only-secret-change-me");
  if (!jwtSecret && !overrides.jwtSecret) throw new Error("JWT_SECRET must be set in production");
  return {
    port: Number(env.PORT ?? 3000),
    isProd,
    databaseUrl: env.DATABASE_URL || undefined,
    redisUrl: env.REDIS_URL || undefined,
    jwtSecret,
    ballIntervalMs: Number(env.BALL_INTERVAL_MS ?? 2500),
    simAutostart: env.SIM_AUTOSTART !== "false",
    instanceId: env.INSTANCE_ID ?? randomBytes(4).toString("hex"),
    groq: { key: env.GROQ_API_KEY || undefined, model: env.GROQ_MODEL ?? "llama-3.1-8b-instant" },
    gemini: { key: env.GEMINI_API_KEY || undefined, model: env.GEMINI_MODEL ?? "gemini-3.5-flash-lite" },
    llmDailyBudget: Number(env.LLM_DAILY_BUDGET ?? 1000),
    llmRpm: Number(env.LLM_RPM ?? 10),
    admin: { email: env.ADMIN_EMAIL ?? "admin@krikbuzz.test", password: env.ADMIN_PASSWORD ?? "admin12345" },
    fan: { email: env.DEMO_FAN_EMAIL ?? "fan@krikbuzz.test", password: env.DEMO_FAN_PASSWORD ?? "fan12345" },
    clientDir: env.CLIENT_DIR ?? "dist/client",
    ...overrides,
  };
}
