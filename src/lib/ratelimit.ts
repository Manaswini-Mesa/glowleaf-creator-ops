import { db } from './db';

/** Fixed-window rate limit stored in Postgres, so it holds across serverless instances. */
export async function rateLimit(key: string, limit: number, windowSeconds: number) {
  const d = await db();
  const windowStart = new Date(Math.floor(Date.now() / (windowSeconds * 1000)) * windowSeconds * 1000);
  const [r] = await d.query<{ count: number }>(
    `insert into glowleaf.rate_limits (key, window_start, count) values ($1, $2, 1)
     on conflict (key, window_start) do update set count = glowleaf.rate_limits.count + 1 returning count`,
    [key, windowStart],
  );
  if (Math.random() < 0.02) await d.query(`delete from glowleaf.rate_limits where window_start < now() - interval '1 day'`);
  return { ok: r.count <= limit, remaining: Math.max(0, limit - r.count) };
}
