// Server-side configuration. Never import this from client components.
// Values are read lazily so tests and scripts can set process.env first.
const get = (k: string) => (process.env[k] ?? '').trim();

export const env = {
  appUrl: () =>
    (get('APP_BASE_URL') ||
      (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000')
    ).replace(/\/$/, ''),
  databaseUrl: () => get('DATABASE_URL') || get('POSTGRES_URL'),
  geminiKey: () => get('GEMINI_API_KEY'),
  geminiModel: () => get('GEMINI_MODEL') || 'gemini-3.6-flash',
  geminiFallbackModels: () =>
    (get('GEMINI_FALLBACK_MODELS') || 'gemini-3.5-flash-lite,gemini-flash-lite-latest,gemini-3.7-flash,gemini-3.8-flash,gemini-flash-latest')
      .split(',').map((m) => m.trim()).filter(Boolean),
  supabaseUrl: () => get('NEXT_PUBLIC_SUPABASE_URL'),
  supabaseAnonKey: () => get('NEXT_PUBLIC_SUPABASE_ANON_KEY') || get('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),
  supabaseServiceKey: () => get('SUPABASE_SERVICE_ROLE_KEY') || get('SUPABASE_SECRET_KEY'),
  googleClientId: () => get('GOOGLE_CLIENT_ID'),
  googleClientSecret: () => get('GOOGLE_CLIENT_SECRET'),
  googleRedirectUri: () => get('GOOGLE_REDIRECT_URI') || `${env.appUrl()}/api/gmail/callback`,
  googleRefreshToken: () => get('GOOGLE_REFRESH_TOKEN'),
  gmailSender: () => get('GMAIL_SENDER_EMAIL'),
  cronSecret: () => get('CRON_SECRET'),
  managerPassword: () => get('MANAGER_PASSWORD'),
  sessionSecret: () => get('SESSION_SECRET') || get('CRON_SECRET'),
  encryptionKey: () => get('APP_ENCRYPTION_KEY') || get('SESSION_SECRET') || get('CRON_SECRET'),
  /** EMAIL_MODE=live is a hard gate: without it live sending can never be switched on. */
  emailModeAllowsLive: () => get('EMAIL_MODE').toLowerCase() === 'live',
  /** SIMULATION_MODE=true forces simulation regardless of the in-app toggle. */
  simulationForced: () => ['1', 'true', 'yes'].includes(get('SIMULATION_MODE').toLowerCase()),
  isVercel: () => !!process.env.VERCEL,
};

export type IntegrationStatus = { key: string; label: string; ok: boolean; missing: string[]; note: string };

/** Names (never values) of configuration, grouped per integration. */
export function integrationReport(): IntegrationStatus[] {
  const miss = (...ks: string[]) => ks.filter((k) => !get(k.split('|')[0]) && !k.split('|').some((x) => get(x)));
  const db = miss('DATABASE_URL|POSTGRES_URL');
  const gem = miss('GEMINI_API_KEY');
  const g = miss('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GMAIL_SENDER_EMAIL');
  const sb = miss('NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  const auth = miss('MANAGER_EMAILS|MANAGER_PASSWORD', 'SESSION_SECRET|CRON_SECRET');
  const supaAuth = !!get('MANAGER_EMAILS') && sb.length === 0;
  const cron = miss('CRON_SECRET');
  return [
    { key: 'database', label: 'Supabase Postgres', ok: db.length === 0, missing: db,
      note: db.length ? 'Using a local embedded Postgres (PGlite) in .data/. Data will not persist on Vercel.' : 'Connected through DATABASE_URL (server-side only).' },
    { key: 'supabase', label: 'Supabase project', ok: sb.length === 0, missing: sb, note: 'Project URL and public key (not used for data access; the app queries Postgres server-side).' },
    { key: 'gemini', label: 'Google Gemini', ok: gem.length === 0, missing: gem,
      note: gem.length ? 'Replies are read by a simple keyword interpreter in simulation. Live mode needs Gemini.' : `Model: ${env.geminiModel()}, falling back to ${env.geminiFallbackModels().join(', ')}` },
    { key: 'gmail', label: 'Gmail OAuth client', ok: g.length === 0, missing: g, note: 'OAuth client for sending and reading the outreach mailbox.' },
    { key: 'auth', label: 'Manager sign-in', ok: auth.length === 0, missing: auth,
      note: auth.length ? 'No MANAGER_EMAILS or MANAGER_PASSWORD set: the app is open to anyone who can reach it.'
        : supaAuth ? `Supabase Auth: ${get('MANAGER_EMAILS').split(',').length} approved manager email(s).` : 'Single shared MANAGER_PASSWORD (set MANAGER_EMAILS to use Supabase Auth).' },
    { key: 'cron', label: 'Scheduler secret', ok: cron.length === 0, missing: cron, note: 'Protects /api/cron/tick.' },
  ];
}
