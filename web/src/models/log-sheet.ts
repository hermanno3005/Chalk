import { LogDay, relativeDay } from '../domain/dates';
import { goalOn, isCrossed, scopeOf, spokenGoal, type Goal } from '../domain/goals';
import { isGymBound, latestLift, machineCaption, spokenMachineCaption, type Entry, type Exercise, type Gym, type Machine } from '../domain/graph';
import { machineHint, type Hint } from '../domain/hints';
import { machineMenu, type MenuSection } from '../domain/machine-menu';
import { matchOnCreate } from '../domain/name-match';
import { entriesInScope } from '../domain/recency';
import { bestAtLeast, repMaxCurve } from '../domain/rep-max-curve';
import { entryRow } from '../domain/rows';
import { repsText } from '../domain/text';
import { TwoStageNumber } from '../domain/two-stage-number';
import { loadText, writeWeight } from '../domain/units';
import type { Store, Write } from '../store/store';
import { createMachine } from './kind-change';

export const noMachine = 'No machine';

/** The machine a log is for, and the gyms it can be moved to. Shared by both log sheets. */
export class MachineCaption {
  private addedHere: string[] = [];
  constructor(
    private readonly store: Store, readonly exerciseID: string, private machineID: string | null, readonly isEditing: boolean,
  ) {}
  get exercise(): Exercise { return this.store.graph.exercises.get(this.exerciseID)!; }
  get machine(): Machine | null { return this.store.graph.machines.get(this.machineID ?? '') ?? null; }
  get text(): string | null {
    if (!isGymBound(this.exercise)) return null;
    return this.machine ? machineCaption(this.machine) : noMachine;
  }
  get spoken(): string | null {
    if (!isGymBound(this.exercise)) return null;
    return this.machine ? spokenMachineCaption(this.machine) : noMachine;
  }
  get resolves() { return !isGymBound(this.exercise) || this.machine !== null; }
  get menu(): MenuSection[] {
    if (!isGymBound(this.exercise)) return [];
    const added = this.addedHere.map(id => this.store.graph.gyms.get(id)).filter(g => g !== undefined);
    const { currentGym } = this.store;
    return machineMenu(this.exercise.machines, currentGym?.id, currentGym ? [currentGym, ...added] : added);
  }
  /** Picking a machine says where you are, too. Answers whether it was another one. */
  select(machine: Machine): boolean {
    if (!isGymBound(this.exercise) || machine.exercise.id !== this.exerciseID) return false;
    if (!this.isEditing && machine.gym && !machine.gym.isArchived && machine.gym.id !== this.store.currentGym?.id) {
      this.store.selectGym(machine.gym.id);
    }
    if (machine.id === this.machineID) return false;
    this.machineID = machine.id;
    return true;
  }
  create(gym: Gym, name: string | null): boolean {
    const id = createMachine(this.store, this.exercise, gym, name);
    return this.select(this.store.graph.machines.get(id)!);
  }
  match(gym: Gym, name: string | null) { return matchOnCreate(name, this.exercise, gym); }
  gymCreated(id: string) { this.addedHere.push(id); }

  /** Logging at an archived gym brings it back. */
  logged(w: Write) {
    const gym = this.machine?.gym;
    if (!this.isEditing && gym?.isArchived) w.patch('gym', gym.id, { isArchived: false });
  }
  afterLogging(wasArchived: boolean) {
    if (wasArchived && !this.isEditing && this.machine?.gym) this.store.selectGym(this.machine.gym.id);
  }
}

export type Verdict = { kind: 'measured' | 'hint' | 'goal'; text: string; spoken: string };
const defaultReps = 5;

export class LogSheetModel {
  readonly caption: MachineCaption;
  readonly number: TwoStageNumber;
  /** When it is logged for; `null` over an entry that is there already, whose date stays (SPEC §3, invariant 6). */
  readonly day: LogDay | null;
  /** The scope's entries without the one being edited, which is what the verdict measures against. */
  private entries: Entry[] = [];
  private hint: Hint | null = null;
  private goal: Goal | null = null;

  constructor(private readonly store: Store, exercise: Exercise, machine: Machine | null, private readonly editing: Entry | null = null) {
    this.caption = new MachineCaption(store, exercise.id, machine?.id ?? null, editing !== null);
    this.day = editing ? null : new LogDay();
    this.rescope();
    this.number = editing
      ? new TwoStageNumber(editing.reps, editing.weight, store.weightUnit)
      : new TwoStageNumber(
        latestLift(exercise.entries)?.reps ?? defaultReps, latestLift(this.entries)?.weight ?? null, store.weightUnit,
      );
  }
  get title() { return this.caption.exercise.name; }
  get dateLabel() { return this.editing && relativeDay(this.editing.date); }

  private rescope() {
    const { exercise, machine } = this.caption;
    this.entries = entriesInScope(exercise, machine).filter(e => e.id !== this.editing?.id);
    this.hint = machineHint(exercise, machine, this.store.weightUnit, this.entries);
    const scope = scopeOf(exercise, machine);
    this.goal = scope && goalOn(scope, null, this.store.distanceUnit, this.entries) as Goal | null;
  }
  get verdict(): Verdict | null {
    const { stage, reps, weight, weightUnit } = this.number;
    if (stage !== 'weight' || reps === null) return null;
    if (this.goal && weight !== null && isCrossed(this.goal, reps, weight)) {
      return {
        kind: 'goal', text: `Reaches your goal of ${this.goal.text}`, spoken: `Reaches your goal of ${spokenGoal(this.goal, weightUnit)}`,
      };
    }
    const { mostReps } = repMaxCurve(this.entries);
    if (mostReps !== null && !weight) {
      if (weight === null || reps < mostReps) return measured(`Your best is ${repsText(mostReps)}`);
      return measured(reps === mostReps ? 'Matches your best' : `Beats your best by ${repsText(reps - mostReps)}`);
    }
    const best = bestAtLeast(reps, this.entries);
    if (best === null) {
      if (this.hint) return { kind: 'hint', text: `No history here — ${this.hint.text}`, spoken: `No history here. ${this.hint.spoken}` };
      return measured(`First entry at ${repsText(reps)}`);
    }
    if (weight !== null && weight > best) return measured(`Beats your ${reps}-rep best by ${writeWeight(weight - best, weightUnit)}`);
    if (weight === best) return measured(`Matches your ${reps}-rep best`);
    return measured(`Your ${reps}-rep best is ${loadText(best, weightUnit)}`);
  }
  /** Bodyweight is a zero that was typed; a blank is nothing yet. */
  get canSave() { return this.number.canAdvance && this.number.weight !== null && this.caption.resolves; }

  select(machine: Machine) { if (this.caption.select(machine)) this.reseed(); }
  createMachine(gym: Gym, name: string | null) { if (this.caption.create(gym, name)) this.reseed(); }
  private reseed() {
    this.rescope();
    if (!this.editing) this.number.seedWeight(latestLift(this.entries)?.weight ?? null);
  }
  save(): boolean {
    const { reps, weight } = this.number;
    if (!this.canSave || reps === null || weight === null) return false;
    const { machine } = this.caption;
    const machineId = machine?.id ?? null, wasArchived = machine?.gym?.isArchived ?? false;
    this.store.write(w => {
      if (this.editing) return w.patch('entry', this.editing.id, { reps, weight, machineId });
      w.put('entry', entryRow({ reps, weight, date: this.day!.at, exerciseId: this.caption.exerciseID, machineId }));
      this.caption.logged(w);
    });
    this.caption.afterLogging(wasArchived);
    return true;
  }
}
const measured = (text: string): Verdict => ({ kind: 'measured', text, spoken: text });
