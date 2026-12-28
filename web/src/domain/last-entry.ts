import { relativeDay } from './dates';
import {
  clock, inclineText, intensityText, spokenDuration, spokenHeartRate, spokenIncline, spokenIntensity, spokenPace,
} from './endurance-text';
import type { DistanceUnit, EntryRow, ErgUnit, Instant, WeightUnit } from './rows';
import { repsText } from './text';
import { hasIncline, spokenLoad, writeWeight } from './units';

export const liftText = (e: EntryRow, unit: WeightUnit) =>
  (e.weight === 0 ? repsText(e.reps) : `${e.reps} × ${writeWeight(e.weight, unit)}`);
export const spokenLift = (e: EntryRow, unit: WeightUnit) => `${repsText(e.reps)} at ${spokenLoad(e.weight, unit)}`;

export function intervalText(e: EntryRow, unit: ErgUnit, distance: DistanceUnit, withPace: boolean): string {
  const incline = hasIncline(unit) && e.incline > 0 ? ` · ${inclineText(e.incline)} %` : '';
  return `${clock(e.duration)} at ${intensityText(e.intensity, unit, distance, withPace)}${incline}`;
}
export const heartRates = (e: EntryRow) => `${e.averageHeartRate}/${e.peakHeartRate} bpm`;
export const spokenHeartRates = (e: EntryRow) => `average ${e.averageHeartRate}, peak ${spokenHeartRate(e.peakHeartRate)}`;
export const spokenPaceClause = (e: EntryRow, unit: ErgUnit, distance: DistanceUnit) =>
  unit === 'speed' && e.intensity > 0 ? `pace ${spokenPace(e.intensity, distance)}` : null;

export function spokenInterval(e: EntryRow, unit: ErgUnit, distance: DistanceUnit): string {
  const incline = hasIncline(unit) && e.incline > 0 ? `, ${spokenIncline(e.incline)}` : '';
  return `${spokenDuration(e.duration)} at ${spokenIntensity(e.intensity, unit, distance)}${incline}`;
}
/** The interval with everything it cost, as the resume card says it. */
export function spokenFullInterval(e: EntryRow, unit: ErgUnit, distance: DistanceUnit, asOf?: Instant): string {
  return [
    `${spokenDuration(e.duration)} at ${spokenIntensity(e.intensity, unit, distance)}`,
    spokenPaceClause(e, unit, distance),
    hasIncline(unit) && e.incline > 0 ? spokenIncline(e.incline) : null,
    spokenHeartRates(e),
    relativeDay(e.date, asOf),
  ].filter(Boolean).join(', ');
}
