// Applies migrations/*.sql to DATABASE_URL (reads .env.local). Usage: npm run migrate
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';

if (fs.existsSync('.env.local')) for (const l of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const i = l.indexOf('='); if (i > 0 && !process.env[l.slice(0, i)]) process.env[l.slice(0, i)] = l.slice(i + 1).replace(/^"(.*)"$/, '$1');
}
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL missing'); process.exit(1); }
const sql = postgres(url, { prepare: false, ssl: 'require', onnotice: () => {}, connect_timeout: 20 });
await sql.unsafe('create schema if not exists glowleaf');
await sql.unsafe('create table if not exists glowleaf._migrations (name text primary key, applied_at timestamptz not null default now())');
await sql.unsafe('alter table glowleaf._migrations enable row level security');
const done = new Set((await sql`select name from glowleaf._migrations`).map((r) => r.name));
for (const f of fs.readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) {
  if (done.has(f)) { console.log('skip', f); continue; }
  const stmts = fs.readFileSync(path.join('migrations', f), 'utf8').replace(/^\s*--.*$/gm, '').split(/;\s*(?:\r?\n|$)/).map((s) => s.trim()).filter(Boolean);
  await sql.begin(async (t) => {
    for (const s of stmts) await t.unsafe(s);
    await t.unsafe('insert into glowleaf._migrations (name) values ($1)', [f]);
  });
  console.log('applied', f, `(${stmts.length} statements)`);
}
await sql.end();
