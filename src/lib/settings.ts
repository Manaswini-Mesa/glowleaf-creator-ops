import { z } from 'zod';
import { db } from './db';
import { env } from './env';
import type { Mode } from './types';

// The assignment allows at most one reminder and one clarification, so the
// configurable maximums are hard-capped at 1 here (and again by DB constraints).
export const SettingsSchema = z.object({
  mode: z.enum(['simulation', 'live']).default('simulation'),
  reminder_minutes: z.coerce.number().int().min(1).max(24 * 60).default(60),
  deadline_minutes: z.coerce.number().int().min(5).max(7 * 24 * 60).default(120),
  max_clarifications: z.coerce.number().int().min(0).max(1).default(1),
  max_reminders: z.coerce.number().int().min(0).max(1).default(1),
  max_negotiation_rounds: z.coerce.number().int().min(1).max(5).default(3),
  email_signature: z.string().trim().min(1).max(500).default('Team Glowleaf'),
  manager_email: z.string().trim().email().or(z.literal('')).default(''),
  notify_escalations: z.coerce.boolean().default(true),
  notify_summary: z.coerce.boolean().default(true),
  live_confirmed_at: z.string().nullable().default(null),
});
export type Settings = z.infer<typeof SettingsSchema>;

export async function getSettings(): Promise<Settings> {
  const d = await db();
  const rows = await d.query<{ key: string; value: unknown }>(`select key, value from glowleaf.app_settings`);
  const raw = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return SettingsSchema.parse(raw);
}

export async function saveSettings(patch: Partial<Settings>) {
  const current = await getSettings();
  const next = SettingsSchema.parse({ ...current, ...patch });
  const d = await db();
  await d.tx(async (t) => {
    for (const [k, v] of Object.entries(next)) {
      await t.query(
        `insert into glowleaf.app_settings (key, value, updated_at) values ($1, $2::text::jsonb, now())
         on conflict (key) do update set value = excluded.value, updated_at = now()`,
        [k, JSON.stringify(v)],
      );
    }
  });
  return next;
}

/** The mode a NEW batch will run in. Live requires every gate to be open. */
export async function effectiveMode(): Promise<Mode> {
  if (env.simulationForced() || !env.emailModeAllowsLive()) return 'simulation';
  const s = await getSettings();
  return s.mode;
}
