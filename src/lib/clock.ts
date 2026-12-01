// A single source of "now" so tests can control time deterministically.
let offsetMs = 0;
let fixed: Date | null = null;

export function now(): Date {
  return fixed ? new Date(fixed.getTime() + offsetMs) : new Date(Date.now() + offsetMs);
}
export function setClockForTests(d: Date | null) {
  fixed = d;
  offsetMs = 0;
}
export function advanceClockForTests(minutes: number) {
  offsetMs += minutes * 60_000;
}
export const addMinutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
