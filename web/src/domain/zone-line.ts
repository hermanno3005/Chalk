import { dayStart } from './dates';
import { isAnInterval } from './graph';
import type { EntryRow, ErgUnit, Instant } from './rows';
import { hasIncline, inclineSteps, roundedTo } from './units';
import { allZones, zoneOf, type Zones } from './zones';

/** How many visits the line reads (ADR-0006). */
const visitWindow = 10;
/** The chart ends at 20 minutes; longer entries are reached from a list of their own. */
export const axisEnd = 1200;

export interface ZonePoint { duration: number; intensity: number; averageHeartRate: number; entryCount: number }

export interface ZoneLine<E extends EntryRow = EntryRow> {
  points: ZonePoint[];
  /** The point at any duration, past the axis too: a goal may stand there. */
  pointAt(duration: number): ZonePoint | null;
  /** The first visit the window still holds. */
  cutOffAt(duration: number): Instant | null;
  /** Every entry at that duration, from all time, newest first. */
  entriesAt(duration: number): E[];
  overTheAxis: E[];
}

export function zoneLine<E extends EntryRow>(
  entries: E[], zones: Zones | null, unit: ErgUnit, zone: number, incline: number,
): ZoneLine<E> {
  const members = zones === null ? [] : entries.filter(e =>
    isAnInterval(e) && zoneOf(zones, e.averageHeartRate) === zone
    && (!hasIncline(unit) || inclineSteps(e.incline) === inclineSteps(incline)));

  const byDuration = new Map<number, E[]>();
  for (const entry of members) {
    const same = byDuration.get(entry.duration);
    if (same) same.push(entry); else byDuration.set(entry.duration, [entry]);
  }
  const points = new Map<number, ZonePoint>(), cutOffs = new Map<number, Instant>();
  for (const [duration, all] of byDuration) {
    const visits = [...new Set(all.map(e => dayStart(e.date)))].sort((a, b) => b - a);
    const cutOff = visits[Math.min(visits.length, visitWindow) - 1];
    const window = all.filter(e => e.date >= cutOff);
    cutOffs.set(duration, cutOff);
    points.set(duration, {
      duration,
      intensity: mean(window.map(e => e.intensity), unit),
      averageHeartRate: Math.round(window.reduce((sum, e) => sum + e.averageHeartRate, 0) / window.length),
      entryCount: window.length,
    });
  }
  const newestFirst = (a: E, b: E) => b.date - a.date;
  return {
    points: [...points.values()].filter(p => p.duration <= axisEnd).sort((a, b) => a.duration - b.duration),
    pointAt: duration => points.get(duration) ?? null,
    cutOffAt: duration => (duration <= axisEnd ? cutOffs.get(duration) ?? null : null),
    entriesAt: duration => members.filter(e => e.duration === duration).sort(newestFirst),
    overTheAxis: members.filter(e => e.duration > axisEnd).sort(newestFirst),
  };
}

export const zoneLines = <E extends EntryRow>(entries: E[], zones: Zones | null, unit: ErgUnit, incline: number) =>
  new Map(allZones.map(zone => [zone, zoneLine(entries, zones, unit, zone, incline)]));

/** A split averages by the power behind it, which goes with the cube of the speed. */
function mean(values: number[], unit: ErgUnit): number {
  const average = (of: number[]) => of.reduce((a, b) => a + b, 0) / of.length;
  return roundedTo(unit, unit === 'split' ? 1 / Math.cbrt(average(values.map(v => 1 / (v * v * v)))) : average(values));
}
