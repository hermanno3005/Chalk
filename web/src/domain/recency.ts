import { gymLastLogged, lastLogged, machineName, type Entry, type Exercise, type Group, type Gym, type Machine } from './graph';
import type { Instant } from './rows';

const collator = new Intl.Collator(undefined, { numeric: true });
export const byName = (a: string, b: string) => collator.compare(a, b);

/** Last used first, never used last, then by name. */
export function byRecency<T>(items: T[], lastUsed: (item: T) => Instant | null, name: (item: T) => string): T[] {
  return items
    .map(item => ({ item, at: lastUsed(item) ?? -Infinity }))
    .sort((a, b) => (a.at === b.at ? byName(name(a.item), name(b.item)) : b.at - a.at))
    .map(({ item }) => item);
}
export const machinesByRecency = (machines: Machine[]) => byRecency(machines, lastLogged, machineName);

/** The current gym first when one is given, the rest by recency. */
export function gymsByRecency(gyms: Gym[], currentID: string | null = null): Gym[] {
  const ordered = byRecency(gyms, gymLastLogged, g => g.name);
  return [...ordered.filter(g => g.id === currentID), ...ordered.filter(g => g.id !== currentID)];
}
export const inGroupOrder = (groups: Group[]) =>
  [...groups].sort((a, b) => a.sortIndex - b.sortIndex || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

// MARK: machine scope

export const entriesInScope = (exercise: Exercise, machine: Machine | null): Entry[] =>
  exercise.kind === 'gymBound' ? machine?.entries ?? [] : exercise.entries;

/** The machine a gym-bound exercise opens on: here if there is one here, else the last used anywhere. */
export function openingMachine(machines: Machine[], currentGymID: string | null): Machine | null {
  const here = machines.filter(m => currentGymID !== null && m.gym?.id === currentGymID);
  return machinesByRecency(here.length ? here : machines)[0] ?? null;
}
