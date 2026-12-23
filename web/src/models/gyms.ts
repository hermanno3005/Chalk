import { machineGoals } from '../domain/goals';
import { cleaned, isErg, machineCaption, machineName, type Gym, type Machine } from '../domain/graph';
import { looksAlike } from '../domain/name-match';
import { gymsByRecency, machinesByRecency } from '../domain/recency';
import { newID, type DistanceUnit } from '../domain/rows';
import { entriesText } from '../domain/text';
import type { Store } from '../store/store';
import { takeGoal } from './kind-change';

export const allGyms = (store: Store) => [...store.graph.gyms.values()];
/** The ones to pick from: the current gym first, archived ones left out. */
export const pickableGyms = (store: Store) =>
  gymsByRecency(allGyms(store).filter(g => !g.isArchived), store.currentGym?.id);
export const managedGyms = (store: Store) => ({
  inUse: gymsByRecency(allGyms(store).filter(g => !g.isArchived)),
  archived: gymsByRecency(allGyms(store).filter(g => g.isArchived)),
});
export const moveTargets = (store: Store, gym: Gym) => {
  const { inUse, archived } = managedGyms(store);
  return [...inUse, ...archived].filter(g => g.id !== gym.id);
};
export const nearGym = (store: Store, name: string) => allGyms(store).find(g => looksAlike(name, g.name)) ?? null;

export function createGym(store: Store, typed: string): string | null {
  const name = cleaned(typed);
  if (name === null) return null;
  const id = newID();
  store.write(w => w.put('gym', { id, name, isArchived: false }));
  return id;
}
export function renameGym(store: Store, gym: Gym, typed: string) {
  const name = cleaned(typed);
  if (name !== null) store.write(w => w.patch('gym', gym.id, { name }));
}
export function archiveGym(store: Store, gym: Gym) {
  const wasCurrent = store.currentGym?.id === gym.id;
  store.write(w => w.patch('gym', gym.id, { isArchived: true }));
  if (wasCurrent) store.selectGym(null);
}
export const canDeleteGym = (gym: Gym) => gym.machines.length === 0;
export function deleteGym(store: Store, gym: Gym) {
  if (!canDeleteGym(gym)) return;
  const wasCurrent = store.currentGym?.id === gym.id;
  store.write(w => w.remove('gym', gym.id));
  if (wasCurrent) store.selectGym(null);
}

// MARK: a gym's machines

export const machinesAt = (gym: Gym) => [
  { title: 'Strength', machines: machinesByRecency(gym.machines.filter(m => !isErg(m.exercise))) },
  { title: 'Endurance', machines: machinesByRecency(gym.machines.filter(m => isErg(m.exercise))) },
].filter(section => section.machines.length);

export function renameMachine(store: Store, machine: Machine, typed: string) {
  const label = cleaned(typed);
  if (label !== null) store.write(w => w.patch('machine', machine.id, { label }));
}
export const moveMachine = (store: Store, machine: Machine, gym: Gym) =>
  store.write(w => w.patch('machine', machine.id, { gymId: gym.id }));

export const mergeTargets = (machine: Machine) => (machine.gym
  ? machinesByRecency(machine.exercise.machines.filter(m => m !== machine && m.gym?.id === machine.gym!.id))
  : []);

/** Two machines that turn out to be one: the loser's entries move over and it goes. */
export class MachineMerge {
  private readonly goals: ReturnType<typeof machineGoals>;
  private readonly movingCount: number;
  private readonly loserName: string;
  private readonly siblingName: string;

  constructor(readonly loser: Machine, readonly sibling: Machine, distance: DistanceUnit) {
    this.goals = machineGoals([loser, sibling], distance);
    this.movingCount = loser.entries.length;
    const named = loser.gym?.id === sibling.gym?.id ? machineName : machineCaption;
    this.loserName = named(loser);
    this.siblingName = named(sibling);
  }
  get question(): string {
    const { keeping, kept, lostGoalClause } = this.goals;
    let outcome = `Delete ${this.loserName}?`;
    if (this.movingCount) outcome = `Move ${entriesText(this.movingCount)} to ${this.siblingName} and delete ${this.loserName}?`;
    else if (keeping === this.loser) outcome = `Move your goal of ${kept!.text} to ${this.siblingName} and delete ${this.loserName}?`;
    return lostGoalClause ? `${outcome} ${lostGoalClause}` : outcome;
  }
  get detail(): string {
    const total = entriesText(this.sibling.entries.length + this.movingCount);
    return this.movingCount
      ? `${this.siblingName} holds ${total} afterwards. This cannot be undone.`
      : `${this.loserName} holds no entries. ${this.siblingName} keeps its ${total}. This cannot be undone.`;
  }
  merge(store: Store) {
    const { loser, sibling } = this;
    if (loser === sibling || loser.exercise.id !== sibling.exercise.id) return;
    store.write(w => {
      if (this.goals.keeping === loser) takeGoal(w, loser, sibling);
      for (const entry of loser.entries) w.patch('entry', entry.id, { machineId: sibling.id });
      // A device that logged on the loser while offline still finds its way to the sibling.
      w.put('alias', { id: loser.id, machineId: sibling.id });
      w.remove('machine', loser.id);
    });
  }
}
