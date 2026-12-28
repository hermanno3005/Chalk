import {
  clock, inclineText, intensityText, spokenDuration, spokenIncline, spokenIntensity,
} from './endurance-text';
import {
  isALift, isAnInterval, isErg, isGymBound, lastLogged, latestInterval, machineCaption, machineName, spokenMachineCaption,
  type Entry, type Exercise, type Machine,
} from './graph';
import { modelOf } from './name-match';
import { entriesInScope, machinesByRecency } from './recency';
import { bestAtLeast, repMaxCurve } from './rep-max-curve';
import type { DistanceUnit, WeightUnit } from './rows';
import { repsText } from './text';
import { hasIncline, loadText, roundedIncline, spokenLoad } from './units';
import { zoneLine } from './zone-line';
import { zoneOf, type Zones } from './zones';

/** What another machine of the same exercise says, shown where this one has nothing yet. */
export interface Hint { text: string; spoken: string }
export const emptyStateLine = (hint: Hint) => `No entries here — ${hint.text}`;
export const spokenEmptyStateLine = (hint: Hint) => `No entries here. ${hint.spoken}`;

const hintReps = 5;
const siblingOf = (exercise: Exercise, machine: Machine | null) =>
  machinesByRecency(exercise.machines.filter(m => m !== machine))[0] ?? null;

export function machineHint(
  exercise: Exercise, machine: Machine | null, unit: WeightUnit, here: Entry[] = entriesInScope(exercise, machine),
): Hint | null {
  if (!isGymBound(exercise) || here.some(isALift)) return null;
  const sibling = siblingOf(exercise, machine);
  if (!sibling) return null;
  const { mostReps } = repMaxCurve(sibling.entries);
  if (mostReps !== null) {
    const text = `${repsText(mostReps)} on ${machineName(sibling)}`;
    return { text, spoken: text };
  }
  const best = bestAtLeast(hintReps, sibling.entries);
  if (best === null) return null;
  return {
    text: `${loadText(best, unit)} × ${hintReps} on ${machineName(sibling)}`,
    spoken: `${spokenLoad(best, unit)} for ${repsText(hintReps)} on ${machineName(sibling)}`,
  };
}

export function ergHint(
  erg: Exercise, machine: Machine | null, zones: Zones | null, distance: DistanceUnit,
): Hint | null {
  const unit = erg.unit;
  if (!isErg(erg) || !unit || !isGymBound(erg) || !zones) return null;
  if (entriesInScope(erg, machine).some(isAnInterval)) return null;
  const sibling = sameModelElsewhere(erg, machine) ?? siblingOf(erg, machine);
  const last = sibling && latestInterval(sibling.entries);
  if (!sibling || !last) return null;
  const zone = zoneOf(zones, last.averageHeartRate);
  const point = zoneLine(sibling.entries, zones, unit, zone, last.incline).points.find(p => p.duration === last.duration);
  if (!point) return null;
  const incline = hasIncline(unit) ? roundedIncline(last.incline) : 0;
  return {
    text: `${clock(point.duration)} in Z${zone} at ${intensityText(point.intensity, unit, distance, false)}`
      + `${incline > 0 ? ` · ${inclineText(incline)} %` : ''} on ${machineCaption(sibling)}`,
    spoken: `${spokenDuration(point.duration)} in zone ${zone} at ${spokenIntensity(point.intensity, unit, distance)}`
      + `${incline > 0 ? `, ${spokenIncline(incline)},` : ''} on ${spokenMachineCaption(sibling)}`,
  };
}
/** The same model reads the same way at another gym, so it is the better guess. */
function sameModelElsewhere(erg: Exercise, machine: Machine | null): Machine | null {
  const model = machine && modelOf(machine)?.toLowerCase();
  if (!model) return null;
  return machinesByRecency(erg.machines.filter(m =>
    m !== machine && m.gym?.id !== machine.gym?.id && lastLogged(m) !== null && modelOf(m)?.toLowerCase() === model))[0] ?? null;
}
