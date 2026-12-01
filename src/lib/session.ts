// Signed session cookie (HMAC-SHA256, Web Crypto) usable from proxy and server code.
// Payload: base64url(subject).expiry — subject is the signed-in manager's email.
export const SESSION_COOKIE = 'glowleaf_session';
const enc = new TextEncoder();

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return Buffer.from(new Uint8Array(sig)).toString('base64url');
}

export async function createSession(secret: string, subject: string, days = 7) {
  const exp = Date.now() + days * 86400_000;
  const payload = `${Buffer.from(subject, 'utf8').toString('base64url')}.${exp}`;
  return `${payload}.${await hmac(secret, payload)}`;
}

/** Returns the session subject (manager email) or null. */
export async function readSession(secret: string, token: string | undefined): Promise<string | null> {
  if (!token || !secret) return null;
  const i = token.lastIndexOf('.');
  if (i < 0) return null;
  const payload = token.slice(0, i);
  const sig = token.slice(i + 1);
  const [subj, expStr] = payload.split('.');
  const exp = Number(expStr);
  if (!subj || !Number.isFinite(exp) || exp < Date.now()) return null;
  const expected = await hmac(secret, payload);
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let k = 0; k < sig.length; k++) diff |= expected.charCodeAt(k) ^ sig.charCodeAt(k);
  return diff === 0 ? Buffer.from(subj, 'base64url').toString('utf8') : null;
}

export const verifySession = async (secret: string, token: string | undefined) => (await readSession(secret, token)) !== null;
