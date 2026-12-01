export const inr = (n: number | null | undefined) =>
  n == null || Number.isNaN(n) ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`;

/** Plain number for reports and email lines, e.g. 12000. */
export const plainFee = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function longDate(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function dateTime(d: Date | string | null | undefined) {
  if (!d) return '—';
  const x = typeof d === 'string' ? new Date(d) : d;
  return x.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}

export function relative(d: Date | string | null | undefined, ref: Date = new Date()) {
  if (!d) return '—';
  const x = typeof d === 'string' ? new Date(d) : d;
  const mins = Math.round((x.getTime() - ref.getTime()) / 60_000);
  const abs = Math.abs(mins);
  const s = abs < 1 ? 'now' : abs < 60 ? `${abs} min` : abs < 1440 ? `${Math.round(abs / 60)} h` : `${Math.round(abs / 1440)} d`;
  if (s === 'now') return 'just now';
  return mins >= 0 ? `in ${s}` : `${s} ago`;
}
