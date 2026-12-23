import { dayStart } from './dates';
import { isAnInterval, perList } from './graph';
import type { EntryRow, ErgUnit, Instant } from './rows';
import { hasIncline, inclineSteps, roundedTo } from './units';
import { allZones, zoneOf, type Zones } from './zones';

/** How many visits the line reads (ADR-0006). */
const visitWindow = 10;
/** The chart ends at 20 minutes; longer entries are reached from a list of their own. */
export const axisEnd = 1200;

export interface ZonePoint { duration: number; intensity: number; averageHeartRate: number; entryCount: number }

export interface ZoneLine<E extends EntryRow = EntryRow> {
  readonly points: ZonePoint[];
  /** The point at any duration, past the axis too: a goal may stand there. */
  pointAt(duration: number): ZonePoint | null;
  /** The first visit the window still holds. */
  cutOffAt(duration: number): Instant | null;
  /** Every entry at that duration, from all time, newest first. */
  entriesAt(duration: number): E[];
  readonly overTheAxis: E[];
}

/** The point entries of one duration make: the mean over the last visits among them. */
export function pointOf(entries: readonly EntryRow[], unit: ErgUnit): ZonePoint & { cutOff: Instant } {
  let cutOff = Infinity, visits = 0;
  for (const { date } of [...entries].sort(newestFirst)) {
    if (date >= cutOff) continue;
    if (visits++ === visitWindow) break;
    cutOff = dayStart(date);
  }
  const window = entries.filter(e => e.date >= cutOff);
  return {
    duration: entries[0].duration,
    intensity: mean(window.map(e => e.intensity), unit),
    averageHeartRate: Math.round(window.reduce((sum, e) => sum + e.averageHeartRate, 0) / window.length),
    entryCount: window.length,
    cutOff,
  };
}
const newestFirst = (a: EntryRow, b: EntryRow) => b.date - a.date;

/** What the entries of one zone, at one incline, say; each part of it only once it is asked for. */
function lineOf<E extends EntryRow>(members: E[], unit: ErgUnit): ZoneLine<E> {
  const byDuration = new Map<number, E[]>();
  for (const entry of members) {
    const same = byDuration.get(entry.duration);
    if (same) same.push(entry); else byDuration.set(entry.duration, [entry]);
  }
  const known = new Map<number, ReturnType<typeof pointOf>>();
  const at = (duration: number) => {
    const all = byDuration.get(duration);
    if (all && !known.has(duration)) known.set(duration, pointOf(all, unit));
    return known.get(duration) ?? null;
  };
  let points: ZonePoint[] | null = null, over: E[] | null = null;
  return {
    get points() {
      return (points ??= [...byDuration.keys()].filter(d => d <= axisEnd).sort((a, b) => a - b).map(d => at(d)!));
    },
    get overTheAxis() { return (over ??= members.filter(e => e.duration > axisEnd).sort(newestFirst)); },
    pointAt: at,
    cutOffAt: duration => (duration <= axisEnd ? at(duration)?.cutOff ?? null : null),
    entriesAt: duration => [...byDuration.get(duration) ?? []].sort(newestFirst),
  };
}

const linesOf = perList((entries: readonly EntryRow[]) => {
  const known = new Map<string, Map<number, ZoneLine>>();
  return (zones: Zones, unit: ErgUnit, incline: number) => {
    const steps = hasIncline(unit) ? inclineSteps(incline) : null, key = `${zones} ${unit} ${steps}`;
    let lines = known.get(key);
    if (!lines) {
      const members = new Map(allZones.map(zone => [zone, [] as EntryRow[]]));
      for (const entry of entries) {
        if (isAnInterval(entry) && (steps === null || inclineSteps(entry.incline) === steps)) {
          members.get(zoneOf(zones, entry.averageHeartRate))!.push(entry);
        }
      }
      known.set(key, lines = new Map([...members].map(([zone, of]) => [zone, lineOf(of, unit)])));
    }
    return lines;
  };
});
export const zoneLines = <E extends EntryRow>(entries: readonly E[], zones: Zones | null, unit: ErgUnit, incline: number) =>
  (zones ? linesOf(entries)(zones, unit, incline) : new Map(allZones.map(zone => [zone, lineOf([], unit)]))) as Map<number, ZoneLine<E>>;
export const zoneLine = <E extends EntryRow>(
  entries: readonly E[], zones: Zones | null, unit: ErgUnit, zone: number, incline: number,
): ZoneLine<E> => zoneLines(entries, zones, unit, incline).get(zone) ?? lineOf([], unit);

/** A split averages by the power behind it, which goes with the cube of the speed. */
function mean(values: number[], unit: ErgUnit): number {
  const average = (of: number[]) => of.reduce((a, b) => a + b, 0) / of.length;
  return roundedTo(unit, unit === 'split' ? 1 / Math.cbrt(average(values.map(v => 1 / (v * v * v)))) : average(values));
}
