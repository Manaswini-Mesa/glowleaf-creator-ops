import fs from 'node:fs';
import path from 'node:path';
import { env } from './env';

/**
 * Minimal database abstraction with one SQL code path and two drivers:
 *  - postgres.js against Supabase Postgres (DATABASE_URL) in every real deployment;
 *  - PGlite (real Postgres compiled to WASM) for local development without
 *    credentials and for hermetic tests. Same migrations, same SQL.
 */
export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  readonly driver: 'postgres' | 'pglite';
}

type G = { __glowleafDb?: Promise<Db>; __glowleafDbOverride?: Db };
const g = globalThis as unknown as G;

/** Tests inject their own database. */
export function setDbForTests(db: Db | undefined) {
  g.__glowleafDbOverride = db;
}

export async function db(): Promise<Db> {
  if (g.__glowleafDbOverride) return g.__glowleafDbOverride;
  if (!g.__glowleafDb) {
    g.__glowleafDb = (async () => {
      const d = env.databaseUrl() ? await postgresDb(env.databaseUrl()) : await pgliteDb(localDataDir());
      await migrate(d);
      return d;
    })().catch((e) => {
      g.__glowleafDb = undefined;
      throw e;
    });
  }
  return g.__glowleafDb;
}

function localDataDir() {
  if (env.isVercel()) {
    throw new Error('DATABASE_URL is not configured. Add the Supabase Postgres connection string in Vercel → Settings → Environment Variables.');
  }
  return path.join(process.cwd(), '.data', 'pglite');
}

async function postgresDb(url: string): Promise<Db> {
  const { default: postgres } = await import('postgres');
  const sql = postgres(url, {
    prepare: false, // Supabase transaction pooler
    ssl: url.includes('localhost') ? false : 'require',
    // Use the Supabase *transaction* pooler (port 6543): paused serverless instances can't
    // exhaust it the way they exhaust the session pooler's 15 slots.
    max: 3,
    idle_timeout: 10,
    max_lifetime: 60 * 5,
    connect_timeout: 15,
    onnotice: () => {},
    types: {
      numeric: { to: 1700, from: [1700], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
      date: { to: 1082, from: [1082], serialize: (x: unknown) => String(x), parse: (x: string) => x },
    },
  });
  type Runner = { unsafe: (t: string, p?: unknown[]) => Promise<unknown> };
  // The transaction pooler stalls when several statements are pipelined on one
  // connection, so each runner (the pool, or one transaction) sends one at a time.
  const serial = () => {
    let chain: Promise<unknown> = Promise.resolve();
    return <T>(fn: () => Promise<T>): Promise<T> => {
      const run = chain.then(fn, fn);
      chain = run.catch(() => undefined);
      return run;
    };
  };
  const wrap = (runner: Runner, inTx: boolean, queue = serial()): Db => ({
    driver: 'postgres',
    async query<T>(text: string, params: unknown[] = []) {
      // Outside a transaction, a dropped pooler connection is retried on a fresh one.
      for (let attempt = 0; ; attempt++) {
        try {
          return (await queue(() => runner.unsafe(text, params as never[]))) as unknown as T[];
        } catch (e) {
          const code = (e as { code?: string }).code ?? '';
          if (inTx || attempt >= 3 || !/CONNECTION_CLOSED|CONNECTION_ENDED|ECONNRESET|CONNECT_TIMEOUT|ETIMEDOUT|EMAXCONN|max clients/.test(code + String(e))) throw e;
          await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        }
      }
    },
    async tx<T>(fn: (d: Db) => Promise<T>) {
      if (inTx) return fn(wrap(runner, true, queue));
      return (await sql.begin((t) => fn(wrap(t as unknown as Runner, true)))) as T;
    },
  });
  return wrap(sql as unknown as Runner, false);
}

export async function pgliteDb(dataDir?: string): Promise<Db> {
  const { PGlite, types } = await import('@electric-sql/pglite');
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
  const pg = await PGlite.create(dataDir, {
    parsers: { [types.NUMERIC]: (v: string) => Number(v), [types.DATE]: (v: string) => v },
  });
  type Q = { query: (t: string, p?: unknown[]) => Promise<{ rows: unknown[] }> };
  let chain: Promise<unknown> = Promise.resolve();
  const wrap = (runner: Q, inTx: boolean): Db => ({
    driver: 'pglite',
    async query<T>(text: string, params: unknown[] = []) {
      return (await runner.query(text, params)).rows as T[];
    },
    async tx<T>(fn: (d: Db) => Promise<T>) {
      if (inTx) return fn(wrap(runner, true));
      // PGlite is single-connection; serialise transactions.
      const run = chain.then(() => pg.transaction((t) => fn(wrap(t as unknown as Q, true))));
      chain = run.catch(() => undefined);
      return run as Promise<T>;
    },
  });
  return wrap(pg as unknown as Q, false);
}

export function migrationFiles(): { name: string; sql: string }[] {
  const dir = path.join(process.cwd(), 'migrations');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: fs.readFileSync(path.join(dir, name), 'utf8') }));
}

export async function migrate(d: Db) {
  await d.query(`create schema if not exists glowleaf`);
  await d.query(`create table if not exists glowleaf._migrations (name text primary key, applied_at timestamptz not null default now())`);
  await d.query(`alter table glowleaf._migrations enable row level security`);
  const done = new Set((await d.query<{ name: string }>(`select name from glowleaf._migrations`)).map((r) => r.name));
  for (const m of migrationFiles()) {
    if (done.has(m.name)) continue;
    await d.tx(async (t) => {
      await execScript(t, m.sql);
      await t.query(`insert into glowleaf._migrations (name) values ($1) on conflict do nothing`, [m.name]);
    });
  }
}

/** Runs a multi-statement SQL script statement by statement (works for both drivers). */
async function execScript(d: Db, script: string) {
  const statements = script
    .replace(/^\s*--.*$/gm, '')
    .split(/;\s*(?:\r?\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const s of statements) await d.query(s);
}

/** True when an error is a Postgres unique violation. */
export function isUniqueViolation(e: unknown) {
  const err = e as { code?: string; message?: string };
  return err?.code === '23505' || /duplicate key value/i.test(err?.message ?? '');
}
