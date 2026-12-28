import { cleaned, isErg, isGymBound, type Exercise, type Gym } from '../domain/graph';
import { goalFieldsOf, goalOn, machineGoals, type Scope } from '../domain/goals';
import { modelMatch } from '../domain/name-match';
import { machineRow, noGoal, type DistanceUnit, type GoalFields } from '../domain/rows';
import { capitalised, entriesText, listed, plural } from '../domain/text';
import type { Store, Write } from '../store/store';

// MARK: goals on a scope

export const patchScope = (w: Write, scope: Scope, fields: Partial<GoalFields>) => w.patch(scope.type, scope.id, fields);

/** The goal moves with its scope, when there is one to move. */
export function takeGoal(w: Write, from: Scope, to: { type: Scope['type']; id: string }) {
  if (goalOn(from, null, 'km')) w.patch(to.type, to.id, goalFieldsOf(from));
  patchScope(w, from, noGoal);
}

// MARK: machines

/** The machine a name stands for at a gym: the one already there that looks like it, else a new one. */
export function machineFor(w: Write, exercise: Exercise, gym: Gym, name: string | null): string {
  const match = modelMatch(name, exercise, gym);
  if (match?.isSameGym) return match.existing.id;
  const row = machineRow({ label: cleaned(name), exerciseId: exercise.id, gymId: gym.id });
  w.put('machine', row);
  return row.id;
}
export function createMachine(store: Store, exercise: Exercise, gym: Gym, name: string | null): string {
  let id = '';
  store.write(w => { id = machineFor(w, exercise, gym, name); });
  return id;
}

// MARK: gym-bound and back

/** Changing an exercise between transferable and gym-bound, and what it says before it does. */
export class KindChange {
  readonly toGymBound: boolean;
  private readonly entryCount: number;
  private readonly loggedMachines: number;
  private readonly goalText: string | null;
  private readonly goals: ReturnType<typeof machineGoals>;

  constructor(readonly exercise: Exercise, distance: DistanceUnit) {
    this.toGymBound = !isGymBound(exercise);
    this.entryCount = exercise.entries.length;
    this.loggedMachines = exercise.machines.filter(m => m.entries.length).length;
    this.goalText = this.toGymBound ? goalOn(exercise, null, distance)?.text ?? null : null;
    this.goals = machineGoals(exercise.machines, distance);
  }

  /** Entries and a goal have to go to some machine, so one is asked for. */
  get needsAMachine() { return this.toGymBound && (this.entryCount > 0 || this.goalText !== null); }

  get question() { return `Make ${this.exercise.name} ${this.toGymBound ? 'gym-bound' : this.transferable}?`; }
  /** What it costs, or nothing where it costs nothing. */
  get detail(): string | undefined {
    if (this.toGymBound) return 'Its numbers will be kept per machine.';
    const count = this.exercise.machines.length, { loggedMachines } = this;
    if (!count) return undefined;
    return [
      loggedMachines === 1 && 'Every entry is kept.',
      loggedMachines > 1 && `The entries on ${plural(loggedMachines, 'machine')} are merged.`,
      `${plural(count, 'machine')} ${count === 1 ? 'is' : 'are'} deleted, and this can't be undone.`,
      this.goals.lostGoalClause,
    ].filter(Boolean).join(' ');
  }
  get confirmButton() { return `Make ${this.toGymBound ? 'gym-bound' : this.transferable}`; }
  private get transferable() { return isErg(this.exercise) ? 'transferable' : 'free-weight'; }

  get prompt() {
    return this.entryCount === 0 || isErg(this.exercise) ? 'Which machine is this on?' : 'Which machine are these entries on?';
  }
  get promptDetail(): string {
    const moving = [
      this.entryCount ? (this.entryCount === 1 ? '1 entry' : `all ${entriesText(this.entryCount)}`) : null,
      this.goalText === null ? null : `your goal of ${this.goalText}`,
    ].filter(part => part !== null);
    const verb = moving.length === 1 && this.entryCount <= 1 ? 'moves' : 'move';
    return capitalised(`${listed(moving) ?? ''} ${verb} to the machine you pick.`);
  }

  /** Puts everything on one machine. Answers with it. */
  placeAt(store: Store, gym: Gym, name: string | null): string {
    let id = '';
    store.write(w => {
      id = machineFor(w, this.exercise, gym, name);
      for (const entry of this.exercise.entries) w.patch('entry', entry.id, { machineId: id });
      w.patch('exercise', this.exercise.id, { kind: 'gymBound' });
      w.put('alias', { id: this.exercise.id, machineId: id });
      takeGoal(w, this.exercise, { type: 'machine', id });
    });
    return id;
  }
  /** With nothing to place, or back to one pool with every machine gone. */
  confirm(store: Store) {
    if (this.needsAMachine) return;
    store.write(w => {
      w.remove('alias', this.exercise.id);
      if (this.toGymBound) return w.patch('exercise', this.exercise.id, { kind: 'gymBound' });
      if (this.goals.keeping) takeGoal(w, this.goals.keeping, this.exercise);
      for (const entry of this.exercise.entries) w.patch('entry', entry.id, { machineId: null });
      w.patch('exercise', this.exercise.id, { kind: 'freeWeight' });
      for (const machine of this.exercise.machines) w.remove('machine', machine.id);
    });
  }
}

