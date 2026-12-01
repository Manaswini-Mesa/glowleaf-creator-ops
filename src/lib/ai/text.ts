/** Removes quoted history and signatures so only the creator's new words are interpreted. */
export function stripQuotedReply(body: string): string {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*On .+wrote:\s*$/i.test(line)) break;
    if (/^\s*-{2,}\s*Original Message\s*-{2,}/i.test(line)) break;
    if (/^\s*From:\s.+/i.test(line) && out.length > 0) break;
    if (/^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out.join('\n').trim().slice(0, 6000);
}

/**
 * Every rupee amount written in a message, in INR. Understands 12000, 12,000,
 * ₹12,000, Rs. 12000, 12k, 12.5k and 1.2 lakh. Used to cross-check AI output:
 * a fee the model reports must actually appear in the creator's text.
 */
export function feesMentioned(text: string): number[] {
  const t = text.toLowerCase().replace(/(\d),(?=\d{2,3}\b)/g, '$1');
  const found: number[] = [];
  const re = /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(lakhs?|lacs?|l\b|k\b|thousand)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    let n = Number(m[1]);
    const unit = m[2];
    if (unit) {
      if (unit.startsWith('k') || unit === 'thousand') n *= 1000;
      else n *= 100000;
    }
    if (Number.isFinite(n) && n >= 500 && n <= 100_000_000) found.push(Math.round(n));
  }
  return found;
}

export const feeAppears = (text: string, fee: number) => feesMentioned(text).some((f) => Math.abs(f - fee) < 1);
