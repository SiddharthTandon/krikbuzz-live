// Cross-instance plumbing. With REDIS_URL: Redis pub/sub, a Redis leader lock
// and Redis rate limits, so 2+ instances behave as one. Without it: in-memory
// versions for a single instance.
import { EventEmitter } from "node:events";
import { Redis } from "ioredis";

export interface Bus {
  kind: "memory" | "redis";
  publish(channel: string, data: string): Promise<void>;
  subscribe(channel: string, fn: (data: string) => void): Promise<void>;
  close(): Promise<void>;
}

export interface LeaderLock {
  /** Calls `onChange(true)` when this instance becomes the leader, `false` when it loses it. */
  start(onChange: (leader: boolean) => void): void;
  isLeader(): boolean;
  close(): Promise<void>;
}

export interface RateLimiter {
  /** Sliding window: allow at most `limit` hits per `windowMs` for `key`. */
  hit(key: string, limit: number, windowMs: number): Promise<{ allowed: boolean; retryAfterMs: number }>;
}

export interface Infra {
  bus: Bus;
  lock: LeaderLock;
  limiter: RateLimiter;
  redis: Redis | null;
  close(): Promise<void>;
}

// ---------- in-memory ----------

function memoryBus(): Bus {
  const em = new EventEmitter();
  em.setMaxListeners(0);
  return {
    kind: "memory",
    async publish(ch, data) {
      em.emit(ch, data);
    },
    async subscribe(ch, fn) {
      em.on(ch, fn);
    },
    async close() {
      em.removeAllListeners();
    },
  };
}

export function memoryLimiter(): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    async hit(key, limit, windowMs) {
      const now = Date.now();
      const list = (hits.get(key) ?? []).filter((t) => t > now - windowMs);
      if (list.length >= limit) {
        hits.set(key, list);
        return { allowed: false, retryAfterMs: list[0] + windowMs - now };
      }
      list.push(now);
      hits.set(key, list);
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (v[v.length - 1] < now - 60_000) hits.delete(k); // forget idle keys
      }
      return { allowed: true, retryAfterMs: 0 };
    },
  };
}

// ---------- Redis ----------

const SLIDING_WINDOW = `
local key, now, win, limit = KEYS[1], tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', key, 0, now - win)
if redis.call('ZCARD', key) >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  return {0, tonumber(oldest[2]) + win - now}
end
redis.call('ZADD', key, now, ARGV[4])
redis.call('PEXPIRE', key, win)
return {1, 0}`;

const RENEW = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
return 0`;

function redisLimiter(redis: Redis): RateLimiter {
  return {
    async hit(key, limit, windowMs) {
      const now = Date.now();
      const member = `${now}-${Math.random().toString(36).slice(2)}`;
      const [ok, wait] = (await redis.eval(SLIDING_WINDOW, 1, `rl:${key}`, now, windowMs, limit, member)) as [number, number];
      return { allowed: ok === 1, retryAfterMs: Math.max(0, Number(wait)) };
    },
  };
}

function redisLock(redis: Redis, key: string, id: string, ttlMs = 10_000): LeaderLock {
  let leader = false;
  let timer: NodeJS.Timeout | undefined;
  return {
    start(onChange) {
      const beat = async () => {
        try {
          const ok = leader
            ? (await redis.eval(RENEW, 1, key, id, ttlMs)) === 1
            : (await redis.set(key, id, "PX", ttlMs, "NX")) === "OK";
          if (ok !== leader) {
            leader = ok;
            onChange(leader);
          }
        } catch (e) {
          if (leader) {
            leader = false;
            onChange(false);
          }
          console.error("[lock]", (e as Error).message);
        }
      };
      void beat();
      timer = setInterval(beat, ttlMs / 3);
    },
    isLeader: () => leader,
    async close() {
      clearInterval(timer);
      if (leader) await redis.eval(`if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0`, 1, key, id).catch(() => {});
    },
  };
}

export async function createInfra(redisUrl: string | undefined, instanceId: string): Promise<Infra> {
  if (!redisUrl) {
    let leader = false;
    return {
      bus: memoryBus(),
      limiter: memoryLimiter(),
      lock: {
        start(onChange) {
          leader = true;
          onChange(true);
        },
        isLeader: () => leader,
        async close() {},
      },
      redis: null,
      async close() {},
    };
  }

  const redis = new Redis(redisUrl, { maxRetriesPerRequest: 2 });
  const sub = new Redis(redisUrl);
  const handlers = new Map<string, ((d: string) => void)[]>();
  sub.on("message", (ch: string, data: string) => handlers.get(ch)?.forEach((fn) => fn(data)));
  const bus: Bus = {
    kind: "redis",
    async publish(ch, data) {
      await redis.publish(ch, data);
    },
    async subscribe(ch, fn) {
      if (!handlers.has(ch)) {
        handlers.set(ch, []);
        await sub.subscribe(ch);
      }
      handlers.get(ch)!.push(fn);
    },
    async close() {
      await sub.quit().catch(() => {});
    },
  };
  const lock = redisLock(redis, "sim:leader", instanceId);
  return {
    bus,
    lock,
    limiter: redisLimiter(redis),
    redis,
    async close() {
      await lock.close();
      await bus.close();
      await redis.quit().catch(() => {});
    },
  };
}
