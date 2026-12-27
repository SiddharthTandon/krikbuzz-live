// One small interface over two drivers: node-postgres in production (Supabase),
// embedded PGlite when DATABASE_URL is unset (local dev, tests, zero setup).
import pg from "pg";
import { SCHEMA } from "./schema";

export interface Queryable {
  query<T = any>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

export interface Db extends Queryable {
  kind: "postgres" | "pglite";
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

function sslFor(url: string) {
  if (/localhost|127\.0\.0\.1|sslmode=disable/.test(url)) return undefined;
  return { rejectUnauthorized: false };
}

export async function createDb(url?: string): Promise<Db> {
  if (url && /^postgres(ql)?:/.test(url)) {
    const pool = new pg.Pool({
      connectionString: url.replace(/[?&]sslmode=[^&]*/, ""),
      ssl: sslFor(url),
      max: Number(process.env.PG_POOL_MAX ?? 10),
    });
    pool.on("error", (e) => console.error("[db] idle client error", e.message));
    return {
      kind: "postgres",
      query: (text, params) => pool.query(text, params as any[]) as any,
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const out = await fn({ query: (t, p) => client.query(t, p as any[]) as any });
          await client.query("COMMIT");
          return out;
        } catch (e) {
          await client.query("ROLLBACK").catch(() => {});
          throw e;
        } finally {
          client.release();
        }
      },
      async exec(sql) {
        await pool.query(sql);
      },
      close: () => pool.end(),
    };
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const lite = new PGlite(url?.startsWith("pglite:") ? url.slice("pglite:".length) : undefined);
  return {
    kind: "pglite",
    query: (text, params) => lite.query(text, params as any[]) as any,
    tx: (fn) => lite.transaction((t) => fn({ query: (text, params) => t.query(text, params as any[]) as any })),
    async exec(sql) {
      await lite.exec(sql);
    },
    close: () => lite.close(),
  };
}

export async function migrate(db: Db) {
  await db.exec(SCHEMA);
}
