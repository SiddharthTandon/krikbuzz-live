// Bonus: Web Push notifications for wickets. Uses VAPID keys from the env when set;
// otherwise generates a pair once and keeps it in app_settings, so subscriptions
// survive restarts and a deploy needs no extra secrets.
import * as webpush from "web-push";
import { surname, TEAMS } from "../../shared/cricket";
import type { Ball } from "../../shared/types";
import type { Db } from "../db";

export interface Push {
  publicKey: string | null;
  subscribe(sub: { endpoint: string; keys: Record<string, string> }, userId: string | null): Promise<void>;
  unsubscribe(endpoint: string): Promise<void>;
  wicket(ball: Ball): Promise<void>;
}

async function vapidKeys(db: Db): Promise<{ publicKey: string; privateKey: string }> {
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv } = process.env;
  if (pub && priv) return { publicKey: pub, privateKey: priv };
  const fresh = webpush.generateVAPIDKeys();
  // ON CONFLICT keeps the first pair if two instances boot at once; read back whichever won.
  await db.query(`INSERT INTO app_settings (key, value) VALUES ('vapid', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(fresh)]);
  const { rows } = await db.query<{ value: string }>(`SELECT value FROM app_settings WHERE key = 'vapid'`);
  return JSON.parse(rows[0].value);
}

export async function createPush(db: Db): Promise<Push> {
  const { publicKey: pub, privateKey: priv } = await vapidKeys(db);
  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:admin@krikbuzz.test", pub, priv);

  return {
    publicKey: pub,
    async subscribe(sub, userId) {
      await db.query(
        `INSERT INTO push_subscriptions (endpoint, user_id, data) VALUES ($1, $2, $3)
         ON CONFLICT (endpoint) DO UPDATE SET data = EXCLUDED.data, user_id = EXCLUDED.user_id`,
        [sub.endpoint, userId, JSON.stringify(sub)],
      );
    },
    async unsubscribe(endpoint) {
      await db.query(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [endpoint]);
    },
    async wicket(ball) {
      if (!ball.wicket) return;
      const { rows } = await db.query(`SELECT endpoint, data FROM push_subscriptions LIMIT 500`);
      const payload = JSON.stringify({
        title: `WICKET! ${surname(ball.wicket.player)} is out`,
        body: `${ball.wicket.desc}. ${TEAMS[ball.battingTeam].name} ${ball.score.runs}/${ball.score.wkts} (${ball.label})`,
        url: `/match/${ball.matchId}`,
      });
      await Promise.all(
        rows.map(async (r) => {
          try {
            await webpush.sendNotification(r.data, payload, { TTL: 120 });
          } catch (e) {
            const code = (e as { statusCode?: number }).statusCode;
            if (code === 404 || code === 410) await db.query(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [r.endpoint]);
          }
        }),
      );
    },
  };
}
