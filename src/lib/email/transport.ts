import crypto from 'node:crypto';
import type { Mode } from '../types';
import { gmailSend, GmailError, type OutgoingEmail } from './gmail';

export interface SendResult {
  gmailMessageId: string;
  threadId: string;
  rfcMessageId: string | null;
  simulated: boolean;
}
export type Transport = (mode: Mode, m: OutgoingEmail) => Promise<SendResult>;

let override: Transport | null = null;
/** Tests inject failures or capture sends. */
export function setTransportForTests(t: Transport | null) {
  override = t;
}

/**
 * The only way the app sends mail. Simulation never touches Gmail; it returns
 * clearly-prefixed fake IDs and the message lands in the local outbox.
 */
export async function sendEmail(mode: Mode, m: OutgoingEmail): Promise<SendResult> {
  if (override) return override(mode, m);
  if (mode === 'simulation') {
    const id = crypto.randomUUID();
    return {
      gmailMessageId: `sim-out-${id}`,
      threadId: m.threadId ?? `sim-thread-${crypto.randomUUID()}`,
      rfcMessageId: `<sim-${id}@glowleaf.simulation>`,
      simulated: true,
    };
  }
  const r = await gmailSend(m);
  return { gmailMessageId: r.id, threadId: r.threadId, rfcMessageId: r.rfcMessageId, simulated: false };
}

/** Gmail 4xx errors are permanent; network errors, 429 and 5xx are worth retrying. */
export const isRetryable = (e: unknown) => (e instanceof GmailError ? e.retryable : true);
