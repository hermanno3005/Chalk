import { dayStart, nextDay } from './dates';
import {
  clock, goalIntensityText, inclineText, spokenDuration, spokenIncline, spokenIntensity, spokenSteps, stepsText,
} from './endurance-text';
import { isGymBound, type Entry, type Exercise, type Machine } from './graph';
import { bestAtLeast, mostReps } from './rep-max-curve';
import type { DistanceUnit, EntryRow, ErgUnit, GoalFields, Instant, WeightUnit } from './rows';
import { plural, repsText, weightText } from './text';
import { hardness, hasIncline, spokenWeight, writeWeight } from './units';
import { pointOf, zoneLine } from './zone-line';
import type { Zones } from './zones';

const clamp = (value: number) => Math.min(1, Math.max(0, value));

// MARK: strength

export interface Goal {
  half: 'strength';
  reps: number; weight: number; setAt: Instant;
  /** At a weight, `current` and `gap` are weights; at bodyweight, where the weight is zero, they are reps. */
  current: number | null; gap: number;
  isReached: boolean; progress: number; text: string;
}

/** A partly filled set of fields is no goal (SPEC §3, invariant 8). */
export function strengthGoal(fields: GoalFields, entries: EntryRow[]): Goal | null {
  const { goalReps: reps, goalWeight: weight, goalSetAt: setAt } = fields;
  if (reps === null || weight === null || setAt === null) return null;
  const isAtBodyweight = weight === 0, target = isAtBodyweight ? reps : weight;
  const best = (before?: Instant) => (isAtBodyweight ? mostReps(entries, before) : bestAtLeast(reps, entries, before));
  const current = best(), origin = best(setAt) ?? 0;
  const isReached = (current ?? 0) >= target;
  const span = target - origin;
  return {
    half: 'strength', reps, weight, setAt, current, isReached,
    gap: Math.max(0, target - (current ?? 0)),
    progress: isReached || span <= 0 ? 1 : clamp(((current ?? 0) - origin) / span),
    text: isAtBodyweight ? repsText(reps) : `${weightText(weight)} × ${reps}`,
  };
}
export const isCrossed = (goal: Goal, reps: number, weight: number) =>
  !goal.isReached && reps >= goal.reps && weight >= goal.weight;
export const spokenGoal = (goal: Goal, unit: WeightUnit) =>
  (goal.weight === 0 ? `${repsText(goal.reps)} at bodyweight` : `${spokenWeight(goal.weight, unit)} for ${repsText(goal.reps)}`);

// MARK: endurance

export interface EnduranceGoal {
  half: 'endurance';
  unit: ErgUnit; distanceUnit: DistanceUnit;
  zone: number; duration: number; intensity: number; incline: number | null; setAt: Instant;
  current: number | null;
  isReached: boolean;
  /** In steps of the unit; `null` while the point is not held at all. */
  gap: number | null;
  progress: number; text: string;
  /** `6:00 in Z4 · 1 %` */
  pointText: string; spokenPoint: string;
}

export function enduranceGoal(
  fields: GoalFields, entries: EntryRow[], zones: Zones | null, unit: ErgUnit, distanceUnit: DistanceUnit,
): EnduranceGoal | null {
  const { goalZone: zone, goalDuration: duration, goalIntensity: intensity, goalSetAt: setAt } = fields;
  if (zone === null || duration === null || intensity === null || setAt === null) return null;
  if (hasIncline(unit) && fields.goalIncline === null) return null;
  const incline = hasIncline(unit) ? fields.goalIncline : null;
  const line = zoneLine(entries, zones, unit, zone, incline ?? 0);
  const current = line.pointAt(duration)?.intensity ?? null;
  let origin: number | null = null;
  if (current !== null) {
    const held = line.entriesAt(duration), first = held[held.length - 1].date;
    // Named before it was ever held, it counts from the first visit on it.
    const end = first < setAt ? setAt : nextDay(dayStart(first));
    origin = pointOf(held.filter(e => e.date < end), unit).intensity;
  }
  const gap = current === null ? null : Math.max(0, hardness(unit, intensity) - hardness(unit, current));
  let progress = 0;
  if (gap === 0) progress = 1;
  else if (current !== null && origin !== null) {
    const span = hardness(unit, intensity) - hardness(unit, origin);
    if (span > 0) progress = clamp((hardness(unit, current) - hardness(unit, origin)) / span);
  }
  const pointText = `${clock(duration)} in Z${zone}${incline === null ? '' : ` · ${inclineText(incline)} %`}`;
  return {
    half: 'endurance', unit, distanceUnit, zone, duration, intensity, incline, setAt, current,
    isReached: gap === 0, gap, progress, pointText,
    spokenPoint: `${spokenDuration(duration)} in zone ${zone}${incline === null ? '' : ` at ${spokenIncline(incline)}`}`,
    text: `${goalIntensityText(intensity, unit, distanceUnit)} · ${pointText}`,
  };
}

/** `Your goal of … is cleared.`, when an erg's unit changes under its goals. */
export function clearedNotice(goals: EnduranceGoal[]): string | null {
  if (!goals.length) return null;
  const named = goals.reduce((a, b) => (b.setAt > a.setAt ? b : a));
  const others = goals.length - 1;
  return others === 0
    ? `Your goal of ${named.text} is cleared.`
    : `Your goal of ${named.text} and ${plural(others, 'other goal')} are cleared.`;
}

// MARK: the goal line

export interface GoalLine { text: string; spoken: string; isReached: boolean; progress: number }

export function goalLine(goal: Goal | EnduranceGoal, weightUnit: WeightUnit): GoalLine {
  const { isReached, progress } = goal;
  if (goal.half === 'strength') {
    const spoken = `Goal ${spokenGoal(goal, weightUnit)}`, inReps = goal.weight === 0 && repsText(goal.gap);
    return {
      isReached, progress,
      text: `Goal ${goal.text} · ${isReached ? 'reached' : `${inReps || writeWeight(goal.gap, weightUnit)} to go`}`,
      spoken: `${spoken}, ${isReached ? 'reached' : `${inReps || spokenWeight(goal.gap, weightUnit)} to go`}`,
    };
  }
  const { unit, distanceUnit, gap } = goal;
  const status = (steps: typeof stepsText) =>
    gap === null ? 'not held yet' : gap === 0 ? 'reached' : `${steps(gap, unit, distanceUnit)} to go`;
  return {
    isReached, progress,
    text: `Goal ${goal.text} · ${status(stepsText)}`,
    spoken: `Goal ${spokenIntensity(goal.intensity, unit, distanceUnit)} for ${goal.spokenPoint}, ${status(spokenSteps)}`,
  };
}

// MARK: where a goal is held

/** The exercise itself, or one machine when it is gym-bound (`CONTEXT.md`, **Scope**). */
export type Scope = Exercise | Machine;

export function scopeOf(exercise: Exercise, machine: Machine | null): Scope | null {
  return isGymBound(exercise) ? machine : exercise;
}
export const unitOf = (scope: Scope) => (scope.type === 'exercise' ? scope.unit : scope.exercise.unit);

export function goalOn(
  scope: Scope, zones: Zones | null, distanceUnit: DistanceUnit, judgedAgainst: Entry[] = scope.entries,
): Goal | EnduranceGoal | null {
  const unit = unitOf(scope);
  return unit === null
    ? strengthGoal(scope, judgedAgainst)
    : enduranceGoal(scope, judgedAgainst, zones, unit, distanceUnit);
}

export function goalFieldsOf(scope: Scope): GoalFields {
  const { goalReps, goalWeight, goalSetAt, goalZone, goalDuration, goalIntensity, goalIncline } = scope;
  return { goalReps, goalWeight, goalSetAt, goalZone, goalDuration, goalIntensity, goalIncline };
}

/** What machines that become one scope do with their goals: the last named is kept, the rest go. */
export function machineGoals(machines: Machine[], distanceUnit: DistanceUnit) {
  const latestFirst = machines
    .map(machine => ({ machine, goal: goalOn(machine, null, distanceUnit) }))
    .filter((held): held is { machine: Machine; goal: Goal | EnduranceGoal } => held.goal !== null)
    .sort((a, b) => b.goal.setAt - a.goal.setAt || (a.machine.id < b.machine.id ? -1 : 1));
  const kept = latestFirst[0] ?? null;
  const cleared = latestFirst.length - 1;
  return {
    keeping: kept?.machine ?? null,
    kept: kept?.goal ?? null,
    lostGoalClause: cleared > 0
      ? `Your goal of ${kept!.goal.text} is kept; ${plural(cleared, 'other goal')} ${cleared === 1 ? 'is' : 'are'} cleared.`
      : null,
  };
}
