import type { WeightUnit } from './rows';
import { decimalSeparator, plainInteger, repsText, weightText } from './text';
import { spokenWeight, weightGrid, weightName } from './units';

export type Key = number | 'decimal' | 'delete';
export type Stage = 'reps' | 'weight';

const maxTypedLength = 6;

/** The log sheet's one number: reps, then weight, each by stepper or keypad (SPEC §6). */
export class TwoStageNumber {
  stage: Stage = 'reps';
  mode: 'steppers' | 'keypad' = 'steppers';
  private typed = '';
  private beforeKeypad: { reps: number | null; weight: number | null } | null = null;

  constructor(public reps: number | null, public weight: number | null, readonly weightUnit: WeightUnit) {}

  get numberText(): string {
    if (this.mode === 'keypad') return this.typed.replace('.', decimalSeparator());
    const value = this.stage === 'reps' ? this.reps : this.weight;
    return value === null ? '' : this.stage === 'reps' ? plainInteger(value) : weightText(value);
  }
  get unitText(): string {
    return this.stage === 'weight' ? this.weightUnit : this.reps === 1 ? 'rep' : 'reps';
  }
  get spokenNumber(): string {
    if (this.stage === 'reps') return this.reps === null ? 'Blank reps' : repsText(this.reps);
    return this.weight === null
      ? `Blank ${weightName(this.weightUnit)}`
      : spokenWeight(this.weight, this.weightUnit, this.numberText);
  }
  stepperLabel(direction: 1 | -1): string {
    if (this.stage === 'reps') return direction > 0 ? 'One rep more' : 'One rep fewer';
    const grid = spokenWeight(weightGrid(this.weightUnit), this.weightUnit);
    return `${direction > 0 ? 'Up' : 'Down'} to the next ${grid}`;
  }
  get repsLabel() { return this.reps === null ? 'reps' : repsText(this.reps); }
  get canAdvance() { return (this.reps ?? 0) >= 1; }

  advance() {
    if (!this.canAdvance) return;
    this.stage = 'weight';
    this.openWeightStage();
  }
  backToReps() {
    this.stage = 'reps';
    this.typed = '';
    this.beforeKeypad = null;
    this.mode = 'steppers';
  }
  seedWeight(weight: number | null) {
    this.weight = weight;
    if (this.stage === 'weight') this.openWeightStage();
  }
  private openWeightStage() {
    this.typed = '';
    this.beforeKeypad = null;
    this.mode = this.weight === null ? 'keypad' : 'steppers';
  }

  /** Swaps steppers and keypad. A keypad nothing was typed on gives the number back. */
  tapNumber() {
    if (this.mode === 'keypad') {
      if (!this.typed && this.beforeKeypad) ({ reps: this.reps, weight: this.weight } = this.beforeKeypad);
      this.beforeKeypad = null;
      this.mode = 'steppers';
      this.typed = '';
    } else {
      this.beforeKeypad = { reps: this.reps, weight: this.weight };
      this.mode = 'keypad';
      this.typed = '';
      this.applyTyped();
    }
  }
  type(key: Key) {
    this.mode = 'keypad';
    if (key === 'delete') {
      if (!this.typed) return;
      this.typed = this.typed.slice(0, -1);
    } else {
      if (key === 'decimal' && (this.stage !== 'weight' || this.typed.includes('.'))) return;
      if (this.typed.length >= maxTypedLength) return;
      if (key === 'decimal') this.typed = this.typed ? `${this.typed}.` : '0.';
      else this.typed = this.typed === '0' ? String(key) : this.typed + key;
    }
    this.applyTyped();
  }
  step(direction: 1 | -1) {
    if (this.stage === 'reps') this.reps = Math.max(1, (this.reps ?? 0) + direction);
    else this.weight = snapped(this.weight ?? 0, direction, weightGrid(this.weightUnit));
  }
  private applyTyped() {
    const value = this.typed ? Number(this.typed) : null;
    if (this.stage === 'reps') this.reps = value; else this.weight = value;
  }
}

/** To the next multiple of the grid, so an off-grid weight first lands on it. */
function snapped(weight: number, direction: 1 | -1, grid: number): number {
  const steps = weight / grid;
  const nearest = Math.round(steps);
  const target = Math.abs(steps - nearest) < 1e-9 ? nearest + direction : direction < 0 ? Math.floor(steps) : Math.ceil(steps);
  return Math.max(0, target * grid);
}
