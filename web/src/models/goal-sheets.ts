import { now } from '../domain/dates';
import { EnduranceInput, spokenInput } from '../domain/endurance-input';
import { clock, intensityText, spokenIntensity, spokenSteps, stepsText, type Field } from '../domain/endurance-text';
import { enduranceGoal, goalOn, unitOf, type EnduranceGoal, type Scope } from '../domain/goals';
import { bestAtLeast, mostReps, repMaxCurve } from '../domain/rep-max-curve';
import { noGoal, type DistanceUnit, type ErgUnit } from '../domain/rows';
import { repsText } from '../domain/text';
import { TwoStageNumber, type Key } from '../domain/two-stage-number';
import { hasIncline, loadText, roundedTo, writeWeight } from '../domain/units';
import type { Zones } from '../domain/zones';
import type { Store } from '../store/store';
import type { Selection } from './erg-reading';
import { patchScope } from './kind-change';

export interface SheetLine { text: string; spoken: string; isReached: boolean }
export const clearGoal = (store: Store, scope: Scope) => store.write(w => patchScope(w, scope, noGoal));

export class GoalSheetModel {
  readonly number: TwoStageNumber;
  readonly hasGoal: boolean;
  constructor(private readonly store: Store, readonly scope: Scope, reps: number) {
    this.hasGoal = goalOn(scope, null, store.distanceUnit) !== null;
    // Where nothing was ever loaded, a goal is a rep count, and starts at the most there have been.
    const most = repMaxCurve(scope.entries).mostReps;
    this.number = new TwoStageNumber(most ?? reps, most === null ? null : 0, store.weightUnit);
  }
  get line(): SheetLine | null {
    const { stage, reps, weight, weightUnit } = this.number;
    if (stage !== 'weight' || reps === null) return null;
    const said = (text: string, isReached = false) => ({ text, spoken: text, isReached });
    if (weight === 0) {
      const most = mostReps(this.scope.entries);
      if (most === null) return said(`First goal at ${repsText(reps)}`);
      return reps > most ? said(`${repsText(reps - most)} above your best`) : said(`Already reached — your best is ${repsText(most)}`, true);
    }
    const best = bestAtLeast(reps, this.scope.entries);
    if (best === null) return said(`First goal at ${repsText(reps)}`);
    if (!weight) return null;
    if (weight > best) return said(`${writeWeight(weight - best, weightUnit)} above your ${reps}-rep best`);
    return said(`Already reached — your ${reps}-rep best is ${loadText(best, weightUnit)}`, true);
  }
  get canSet() { return this.number.canAdvance && this.number.weight !== null; }
  set() {
    if (!this.canSet) return;
    const { reps, weight } = this.number;
    this.store.write(w => patchScope(w, this.scope, { goalReps: reps, goalWeight: weight, goalSetAt: now() }));
  }
}

export class EnduranceGoalSheetModel {
  readonly unit: ErgUnit;
  readonly distanceUnit: DistanceUnit;
  readonly fields: Field[];
  readonly hasGoal: boolean;
  zone: number | null;
  focus: Field | null;
  private readonly inputs: Map<Field, EnduranceInput>;

  constructor(private readonly store: Store, readonly scope: Scope, private readonly zones: Zones, selection: Selection | null) {
    this.unit = unitOf(scope)!;
    this.distanceUnit = store.distanceUnit;
    this.hasGoal = goalOn(scope, zones, store.distanceUnit) !== null;
    this.fields = hasIncline(this.unit) ? ['duration', 'incline', 'intensity'] : ['duration', 'intensity'];
    this.zone = selection?.zone ?? null;
    const values: Partial<Record<Field, number>> = { duration: selection?.duration, incline: selection?.incline };
    this.inputs = new Map(this.fields.map(f => [f, new EnduranceInput(f, this.unit, values[f] ?? null)]));
    this.focus = this.fields.find(f => this.value(f) === null) ?? null;
  }
  private value(field: Field) { return this.inputs.get(field)?.value ?? null; }
  text(field: Field) { return this.inputs.get(field)!.text; }
  spokenText(field: Field) { return spokenInput(this.inputs.get(field), this.distanceUnit); }
  select(field: Field) {
    if (field === this.focus) return;
    if (this.focus) this.inputs.get(this.focus)!.settle();
    this.focus = field;
  }
  type(key: Key) { if (this.focus) this.inputs.get(this.focus)!.type(key); }
  get decimalIsDead() { return !(this.focus && this.inputs.get(this.focus)!.takesDecimal); }

  private get goal(): EnduranceGoal | null {
    const duration = this.value('duration');
    if (!duration) return null;
    return enduranceGoal({
      ...noGoal, goalZone: this.zone, goalDuration: Math.round(duration), goalIntensity: this.value('intensity') ?? 0,
      goalIncline: this.value('incline'), goalSetAt: now(),
    }, this.scope.entries, this.zones, this.unit, this.distanceUnit);
  }
  get line(): SheetLine | null {
    const { goal, unit, distanceUnit } = this;
    if (!goal) return null;
    if (goal.current === null || goal.gap === null) {
      return { text: `Not held yet — ${goal.pointText}`, spoken: `Not held yet at ${goal.spokenPoint}`, isReached: false };
    }
    if (goal.intensity <= 0) return null;
    const point = `${clock(goal.duration)} in Z${goal.zone}`;
    if (goal.gap > 0) {
      return {
        text: `${stepsText(goal.gap, unit, distanceUnit)} above your ${point}`,
        spoken: `${spokenSteps(goal.gap, unit, distanceUnit)} above your ${goal.spokenPoint}`, isReached: false,
      };
    }
    return {
      text: `Already reached — your ${point} is ${intensityText(goal.current, unit, distanceUnit, false)}`,
      spoken: `Already reached. Your ${goal.spokenPoint} is ${spokenIntensity(goal.current, unit, distanceUnit)}`, isReached: true,
    };
  }
  get canSet() { return (this.goal?.intensity ?? 0) > 0; }
  set() {
    const { goal } = this;
    if (!goal || goal.intensity <= 0) return;
    this.store.write(w => patchScope(w, this.scope, {
      goalZone: goal.zone, goalDuration: goal.duration, goalIntensity: roundedTo(this.unit, goal.intensity),
      goalIncline: goal.incline, goalSetAt: goal.setAt,
    }));
  }
}
