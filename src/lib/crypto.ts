import crypto from 'node:crypto';
import { env } from './env';

// AES-256-GCM for OAuth refresh tokens at rest.
const key = () => {
  const k = env.encryptionKey();
  if (!k) throw new Error('Set APP_ENCRYPTION_KEY (or SESSION_SECRET) to store OAuth tokens.');
  return crypto.createHash('sha256').update(k).digest();
};

export function encrypt(plain: string) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
}

export function decrypt(blob: string) {
  const [iv, tag, enc] = blob.split('.').map((s) => Buffer.from(s, 'base64url'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

export const randomId = (bytes = 12) => crypto.randomBytes(bytes).toString('hex');
