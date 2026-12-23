import type { Instant } from './rows';

const reference = 978307200;

export const toMillis = (at: Instant) => (at + reference) * 1000;
export const fromMillis = (ms: number): Instant => ms / 1000 - reference;
export const now = (): Instant => fromMillis(Date.now());

/** The local midnight a date falls on: what a **visit** is counted by. */
export function dayStart(at: Instant): Instant {
  const day = new Date(toMillis(at));
  day.setHours(0, 0, 0, 0);
  return fromMillis(day.getTime());
}
export function nextDay(day: Instant): Instant {
  const next = new Date(toMillis(day));
  next.setDate(next.getDate() + 1);
  return fromMillis(next.getTime());
}

/** Chalk's words are English whatever the device speaks, so its months are too. */
const thisYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const anyYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const shortDate = (at: Instant) => anyYear.format(toMillis(at));
const clockTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
export const timeOfDay = (at: Instant) => clockTime.format(toMillis(at));

export function relativeDay(at: Instant, asOf: Instant = now()): string {
  const days = Math.round((dayStart(asOf) - dayStart(at)) / 86_400);
  if (days < 1) return 'today';
  if (days === 1) return 'yesterday';
  if (days <= 6) return `${days} days ago`;
  const sameYear = new Date(toMillis(at)).getFullYear() === new Date(toMillis(asOf)).getFullYear();
  return (sameYear ? thisYear : anyYear).format(toMillis(at));
}

// MARK: the day something is logged on

const pad = (n: number, to = 2) => String(n).padStart(to, '0');
/** `2026-12-31`, as a date field writes it. */
export function dayField(at: Instant): string {
  const day = new Date(toMillis(at));
  return `${pad(day.getFullYear(), 4)}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}
export const firstDay = '2001-01-02';

/**
 * Today unless an earlier day is picked, for what was forgotten. An earlier day keeps the time it is
 * now, so sets caught up on one after the other stay in that order.
 */
export class LogDay {
  private picked: string | null = null;

  get at(): Instant {
    const at = new Date(toMillis(now()));
    if (this.picked) {
      const [year, month, day] = this.picked.split('-').map(Number);
      at.setFullYear(year, month - 1, day);
    }
    return fromMillis(at.getTime());
  }
  get label() { return relativeDay(this.at); }
  get field() { return dayField(this.at); }
  /** Today, a day to come and no day at all are all today. */
  pick(field: string) {
    this.picked = /^\d{4}-\d\d-\d\d$/.test(field) && field >= firstDay && field < dayField(now()) ? field : null;
  }
}

/** The date's own digits, not a rounding of them, so a backup round-trips to the bit (ADR-0010). */
export function backupDate(at: Instant): string {
  const text = String(at);
  if (!(at >= 0) || !Number.isFinite(at) || text.includes('e')) throw new Error('A backup holds no date before 2001');
  const [whole, fraction] = text.split('.');
  const day = new Date(toMillis(Number(whole))).toISOString().slice(0, 19);
  return fraction ? `${day}.${fraction}Z` : `${day}Z`;
}
export function parseBackupDate(text: string): Instant | null {
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?Z$/.exec(text);
  if (!match) return null;
  const ms = Date.parse(`${match[1]}Z`);
  if (Number.isNaN(ms)) return null;
  const seconds = fromMillis(ms);
  return match[2] ? Number(`${seconds}.${match[2]}`) : seconds;
}
