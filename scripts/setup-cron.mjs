// Schedules /api/cron/tick every minute with Supabase Cron (pg_cron + pg_net).
// Secrets live in Supabase Vault. Usage: APP_URL=https://... node scripts/setup-cron.mjs
import fs from 'node:fs'; import postgres from 'postgres';
if (fs.existsSync('.env.local')) for (const l of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const i = l.indexOf('='); if (i > 0 && !l.startsWith('#') && !process.env[l.slice(0, i)]) process.env[l.slice(0, i)] = l.slice(i + 1).replace(/^"(.*)"$/, '$1');
}
const appUrl = process.env.APP_URL || 'https://glowleaf-creator-ops.vercel.app';
const secret = process.env.CRON_SECRET;
if (!secret || !process.env.DATABASE_URL) { console.error('Need CRON_SECRET and DATABASE_URL'); process.exit(1); }
const sql = postgres(process.env.DATABASE_URL.replace(':6543/', ':5432/'), { prepare: false, ssl: 'require', connect_timeout: 20 });
for (const [name, value] of [['glowleaf_app_url', appUrl], ['glowleaf_cron_secret', secret]]) {
  const [ex] = await sql`select id from vault.secrets where name = ${name}`;
  if (ex) await sql`select vault.update_secret(${ex.id}::uuid, ${value})`;
  else await sql`select vault.create_secret(${value}, ${name})`;
}
await sql.unsafe(`select cron.unschedule('glowleaf-tick') where exists (select 1 from cron.job where jobname = 'glowleaf-tick')`);
await sql.unsafe(`select cron.schedule('glowleaf-tick', '* * * * *', $cmd$
  select net.http_get(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'glowleaf_app_url') || '/api/cron/tick',
    headers := jsonb_build_object('authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'glowleaf_cron_secret')),
    timeout_milliseconds := 55000);
$cmd$)`);
console.log(await sql`select jobid, jobname, schedule, active from cron.job where jobname = 'glowleaf-tick'`);
await sql.end();
