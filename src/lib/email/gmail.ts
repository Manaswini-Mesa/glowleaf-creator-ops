import { db } from '../db';
import { env } from '../env';
import { decrypt, encrypt } from '../crypto';

// Least privilege: send mail + read the inbox. No modify/delete scopes.
export const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
];
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailError extends Error {
  constructor(public retryable: boolean, m: string) {
    super(m);
  }
}

export function authUrl(state: string) {
  const p = new URLSearchParams({
    client_id: env.googleClientId(),
    redirect_uri: env.googleRedirectUri(),
    response_type: 'code',
    scope: GMAIL_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  if (env.gmailSender()) p.set('login_hint', env.gmailSender());
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env.googleClientId(), client_secret: env.googleClientSecret(), ...body }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new GmailError(res.status >= 500, `Google token request failed: ${j.error_description ?? j.error ?? res.status}`);
  return j as { access_token: string; refresh_token?: string; expires_in: number; scope?: string };
}

export async function completeOAuth(code: string) {
  const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: env.googleRedirectUri() });
  const profile = await (await fetch(`${API}/profile`, { headers: { authorization: `Bearer ${t.access_token}` } })).json();
  const email = String(profile.emailAddress ?? '');
  if (!email) throw new GmailError(false, 'Could not read the Gmail address for this account.');
  if (env.gmailSender() && email.toLowerCase() !== env.gmailSender().toLowerCase()) {
    throw new GmailError(false, `You signed in as ${email}, but GMAIL_SENDER_EMAIL is ${env.gmailSender()}. Sign in with the sending mailbox.`);
  }
  const d = await db();
  await d.query(
    `insert into glowleaf.oauth_tokens (provider, account_email, refresh_token_enc, access_token, expires_at, scopes, connected_at, updated_at)
     values ('gmail', $1, $2, $3, now() + make_interval(secs => $4), $5, now(), now())
     on conflict (provider) do update set account_email = excluded.account_email,
       refresh_token_enc = coalesce(excluded.refresh_token_enc, glowleaf.oauth_tokens.refresh_token_enc),
       access_token = excluded.access_token, expires_at = excluded.expires_at, scopes = excluded.scopes, updated_at = now()`,
    [email, t.refresh_token ? encrypt(t.refresh_token) : null, t.access_token, Math.max(60, t.expires_in - 60), t.scope ?? null],
  );
  return email;
}

export async function gmailConnection(): Promise<{ connected: boolean; email: string | null; source: 'env' | 'oauth' | null; scopes: string | null }> {
  if (env.googleRefreshToken()) return { connected: !!env.googleClientId(), email: env.gmailSender() || null, source: 'env', scopes: null };
  const d = await db();
  const [r] = await d.query<{ account_email: string; refresh_token_enc: string | null; scopes: string | null }>(
    `select account_email, refresh_token_enc, scopes from glowleaf.oauth_tokens where provider = 'gmail'`,
  );
  return { connected: !!r?.refresh_token_enc, email: r?.account_email ?? null, source: r ? 'oauth' : null, scopes: r?.scopes ?? null };
}

export async function disconnectGmail() {
  const d = await db();
  await d.query(`delete from glowleaf.oauth_tokens where provider = 'gmail'`);
}

let cached: { token: string; exp: number } | null = null;
async function accessToken(): Promise<string> {
  if (cached && cached.exp > Date.now()) return cached.token;
  let refresh = env.googleRefreshToken();
  if (!refresh) {
    const d = await db();
    const [r] = await d.query<{ refresh_token_enc: string | null }>(`select refresh_token_enc from glowleaf.oauth_tokens where provider = 'gmail'`);
    if (!r?.refresh_token_enc) throw new GmailError(false, 'Gmail is not connected. Connect it in Settings.');
    refresh = decrypt(r.refresh_token_enc);
  }
  const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh });
  cached = { token: t.access_token, exp: Date.now() + (t.expires_in - 120) * 1000 };
  return t.access_token;
}

async function gmailFetch(path: string, init: RequestInit = {}) {
  const token = await accessToken();
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
  if (res.status === 401) cached = null;
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new GmailError(res.status === 429 || res.status >= 500, `Gmail API ${res.status}: ${j.error?.message ?? res.statusText}`);
  }
  return res.json();
}

const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`);
const cleanHeader = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

export interface OutgoingEmail {
  to: string[];
  subject: string;
  body: string;
  threadId?: string | null;
  inReplyTo?: string | null;
}

export async function gmailSend(m: OutgoingEmail): Promise<{ id: string; threadId: string; rfcMessageId: string | null }> {
  const from = env.gmailSender();
  const headers = [
    from ? `From: Glowleaf <${cleanHeader(from)}>` : null,
    `To: ${m.to.map(cleanHeader).join(', ')}`,
    `Subject: ${encodeHeader(cleanHeader(m.subject))}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    m.inReplyTo ? `In-Reply-To: ${cleanHeader(m.inReplyTo)}` : null,
    m.inReplyTo ? `References: ${cleanHeader(m.inReplyTo)}` : null,
  ].filter(Boolean);
  const raw = `${headers.join('\r\n')}\r\n\r\n${Buffer.from(m.body, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n')}`;
  const sent = await gmailFetch('/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw: Buffer.from(raw, 'utf8').toString('base64url'), ...(m.threadId ? { threadId: m.threadId } : {}) }),
  });
  let rfc: string | null = null;
  try {
    const meta = await gmailFetch(`/messages/${sent.id}?format=metadata&metadataHeaders=Message-ID`);
    rfc = header(meta.payload?.headers, 'Message-ID');
  } catch {
    /* threading still works through threadId */
  }
  return { id: sent.id, threadId: sent.threadId, rfcMessageId: rfc };
}

type H = { name: string; value: string }[] | undefined;
const header = (h: H, name: string) => h?.find((x) => x.name.toLowerCase() === name.toLowerCase())?.value ?? null;

export interface IncomingEmail {
  gmailMessageId: string;
  threadId: string | null;
  rfcMessageId: string | null;
  from: string;
  to: string;
  subject: string;
  body: string;
  receivedAt: Date;
  simulated: boolean;
}

export const addressOf = (s: string) => (s.match(/<([^>]+)>/)?.[1] ?? s).trim().toLowerCase();

function decodePart(data?: string) {
  return data ? Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8') : '';
}
type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };
function extractBody(p: Part): { plain: string; html: string } {
  let plain = '', html = '';
  if (p.mimeType === 'text/plain') plain += decodePart(p.body?.data);
  else if (p.mimeType === 'text/html') html += decodePart(p.body?.data);
  for (const c of p.parts ?? []) {
    const r = extractBody(c);
    plain += r.plain;
    html += r.html;
  }
  return { plain, html };
}
const htmlToText = (h: string) =>
  h.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"');

/** Lists recent inbox messages not sent by us. Polling (no Pub/Sub needed). */
/** Lists recent inbox messages (id + thread) not sent by us, optionally narrowed by a Gmail search. */
export async function gmailListRecent(maxResults = 50, extraQuery = ''): Promise<{ id: string; threadId: string }[]> {
  const q = encodeURIComponent(`in:inbox -from:me newer_than:3d ${extraQuery}`.trim());
  const j = await gmailFetch(`/messages?q=${q}&maxResults=${maxResults}`);
  return (j.messages ?? []) as { id: string; threadId: string }[];
}

export async function gmailGet(id: string): Promise<IncomingEmail> {
  const m = await gmailFetch(`/messages/${id}?format=full`);
  const h = m.payload?.headers as H;
  const { plain, html } = extractBody(m.payload ?? {});
  return {
    gmailMessageId: m.id,
    threadId: m.threadId ?? null,
    rfcMessageId: header(h, 'Message-ID'),
    from: header(h, 'From') ?? '',
    to: header(h, 'To') ?? '',
    subject: header(h, 'Subject') ?? '',
    body: (plain || htmlToText(html)).trim(),
    receivedAt: new Date(Number(m.internalDate) || Date.now()),
    simulated: false,
  };
}
