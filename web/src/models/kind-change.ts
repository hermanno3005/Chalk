import { cleaned, isAnInterval, isErg, isGymBound, latest, type Exercise, type Gym, type Machine } from '../domain/graph';
import { goalFieldsOf, goalOn, machineGoals, type Scope } from '../domain/goals';
import { modelMatch } from '../domain/name-match';
import { machineRow, noGoal, type DistanceUnit, type GoalFields } from '../domain/rows';
import { entriesText, listed, plural } from '../domain/text';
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

  get question(): string {
    if (this.toGymBound) return `Make ${this.exercise.name} gym-bound?`;
    const { lostGoalClause } = this.goals;
    if (!lostGoalClause) return this.poolingSentence;
    return this.entryCount === 0 ? lostGoalClause : `${this.poolingSentence} ${lostGoalClause}`;
  }
  private get poolingSentence(): string {
    const { name } = this.exercise, erg = isErg(this.exercise);
    switch (this.loggedMachines) {
      case 0: return `Make ${name} ${this.transferable}?`;
      case 1: return `${name} has entries on one machine. `
        + (erg ? "They'll be read as the erg's own." : "They'll become the exercise's own curve.");
      default: return `${name} has entries on ${plural(this.loggedMachines, 'machine')}. `
        + (erg ? "They'll be read as one." : "They'll merge into one curve.");
    }
  }
  get detail(): string {
    const count = this.exercise.machines.length;
    if (this.toGymBound) {
      return isErg(this.exercise)
        ? 'Its numbers will be kept per machine. Log a block and name the machine you are on.'
        : 'Its numbers will be kept per machine. Log a lift and name the one you are at.';
    }
    if (!count) return 'It has no machines, and every entry stays exactly as it is.';
    if (!this.loggedMachines) {
      return `Nothing is logged on ${plural(count, 'machine')}. ${count === 1 ? 'It is' : 'They are'} deleted, and this cannot be undone.`;
    }
    return `Every entry is kept. ${plural(count, 'machine')} ${count === 1 ? 'is' : 'are'} deleted, and this cannot be undone.`;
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
    return `${this.exercise.name} becomes gym-bound, and ${listed(moving) ?? ''} ${verb} to the machine you pick.`;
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

/** The machine a resumed log opens on: where the exercise was last logged. */
export const lastMachine = (exercise: Exercise, counts = isAnInterval): Machine | null =>
  latest(exercise.entries, counts)?.machine ?? null;
