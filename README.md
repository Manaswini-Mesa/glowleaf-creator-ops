# Glowleaf Creator Operations

Live: https://glowleaf-creator-ops.vercel.app · Pushes to `main` deploy automatically via Vercel.

Upload one roster workbook → every creator gets one personalised email → replies are read by Gemini, fees are negotiated by deterministic rules that can never exceed the approved maximum → anything outside the rules is escalated to the manager → one `Creator outreach summary` email when every invitation is accounted for (or at the two-hour deadline).

## Stack
Next.js 16 (App Router, server actions) · TypeScript · Tailwind v4 · ExcelJS · Zod · Google Gemini (structured JSON) · Gmail API (OAuth 2.0, polling) · Supabase Postgres · Vercel.

## How it fits together
| Module | File |
|---|---|
| Excel parsing / validation | `src/lib/excel/parse.ts`, `validate.ts` |
| AI interpretation (Gemini + Zod + fee cross-check) | `src/lib/ai/*` |
| Negotiation rules A–J (pure, no I/O) | `src/lib/negotiation/engine.ts` |
| Email templates / Gmail / transport | `src/lib/email/*` |
| Outreach, inbound processing, escalations | `src/lib/workflow/outreach.ts`, `inbound.ts`, `escalations.ts` |
| Persistent job queue, reminders, deadline, summary | `src/lib/workflow/jobs.ts`, `tick.ts` |
| Simulation (scenarios, time travel) | `src/lib/workflow/simulation.ts` |
| Schema (RLS on, own `glowleaf` schema) | `migrations/001_init.sql` |

All timers are rows in `glowleaf.email_jobs`; nothing relies on a browser tab or in-memory timer. `/api/cron/tick` (Bearer `CRON_SECRET`) runs one scheduler pass: recover stale jobs → poll Gmail → run due jobs.

## Safety guarantees (enforced in code **and** DB constraints)
- No offer or agreed fee above `max_fee_snapshot`; fees are frozen per invitation at upload.
- A deal is confirmed only on an explicit yes to the currently offered fee.
- ≤ 1 reminder, ≤ 1 clarification; suppression list checked before every creator email.
- Malformed/contradictory AI output is never accepted; fees the model reports must appear in the message text.
- Idempotent sends (`job_key`), duplicate Gmail messages ignored, unmatched email never guessed.
- Simulation by default. Live needs `EMAIL_MODE=live`, `SIMULATION_MODE=false`, Gmail connected, Gemini key, an in-app switch and recipient confirmation.

## Run locally
```
cp .env.example .env.local   # fill in values
npm install
npm run migrate              # optional; the app also self-migrates
npm run dev
npm test                     # 47 tests: validation, rules, workflow, safety
```
Without `DATABASE_URL`, local dev uses an embedded Postgres (PGlite) in `.data/`.

## Scheduling
Vercel Hobby only allows daily crons, so `vercel.json` has a daily safety-net run. For minute-level reminders use Supabase Cron:
```sql
create extension if not exists pg_cron; create extension if not exists pg_net;
select cron.schedule('glowleaf-tick', '* * * * *', $$
  select net.http_get(url := 'https://<your-app>.vercel.app/api/cron/tick',
                      headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>'))
$$);
```

## Production setup (done)
- Supabase Cron job `glowleaf-tick` calls `/api/cron/tick` every minute (URL + secret in Supabase Vault; `node scripts/setup-cron.mjs`).
- Manager sign-in: Supabase Auth, restricted to `MANAGER_EMAILS`.
- Google Cloud project `glowleaf-creator-ops`: Gmail API enabled, Internal OAuth consent screen, Web client with the production + localhost callbacks.

## Gmail setup
Google Cloud Console → enable **Gmail API** → OAuth client (Web) → add `<APP_BASE_URL>/api/gmail/callback` as an authorised redirect URI → add the sending address as a test user → set `GMAIL_SENDER_EMAIL` → Settings → **Connect Gmail**.
