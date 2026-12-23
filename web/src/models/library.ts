import { relativeDay } from '../domain/dates';
import { goalOn, scopeOf } from '../domain/goals';
import {
  cleaned, halfOf, isALift, isAnInterval, isErg, latest, type Entry, type Exercise, type Group, type Gym,
} from '../domain/graph';
import {
  heartRates, intervalText, liftText, spokenFullInterval, spokenInterval, spokenLift,
} from '../domain/last-entry';
import { folded } from '../domain/name-match';
import { byRecency, inGroupOrder } from '../domain/recency';
import {
  exerciseRow, machineRow, newID, type ErgUnit, type Half, type Instant, type Kind, type SettingID,
} from '../domain/rows';
import { entriesText, plural } from '../domain/text';
import type { Store } from '../store/store';

export const ungrouped = 'Ungrouped';

/** The entry the library speaks of: the last lift, or the last interval of an erg. */
export const lastOf = (exercise: Exercise): Entry | null => latest(exercise.entries, isErg(exercise) ? isAnInterval : isALift);

export interface Tile {
  exercise: Exercise;
  last: Entry | null;
  /** What was done and when, apart, for a tile too narrow for one line. */
  subtitle: { done: string; day: string; spoken: string } | null;
}
export interface Section { id: string | null; title: string; tiles: Tile[]; spokenHeader: string }
export interface Resume { exercise: Exercise; text: string; spoken: string; ring: { progress: number; isReached: boolean } | null }
export interface Library { tiles: Tile[]; sections: Section[]; resume: Resume | null }

function tileOf(exercise: Exercise, store: Store, asOf?: Instant): Tile {
  const last = lastOf(exercise);
  if (!last) return { exercise, last, subtitle: null };
  const day = relativeDay(last.date, asOf);
  const done = exercise.unit
    ? intervalText(last, exercise.unit, store.distanceUnit, false)
    : liftText(last, store.weightUnit);
  const spoken = exercise.unit
    ? spokenInterval(last, exercise.unit, store.distanceUnit)
    : spokenLift(last, store.weightUnit);
  return { exercise, last, subtitle: { done, day, spoken: `${spoken}, ${day}` } };
}
function resumeOf({ exercise, last }: Tile, store: Store, asOf?: Instant): Resume | null {
  if (!last) return null;
  const scope = scopeOf(exercise, last.machine);
  const goal = scope && goalOn(scope, store.zones, store.distanceUnit);
  const day = relativeDay(last.date, asOf);
  const { unit } = exercise;
  return {
    exercise,
    text: unit
      ? `${intervalText(last, unit, store.distanceUnit, true)} · ${heartRates(last)} · ${day}`
      : `${liftText(last, store.weightUnit)} · ${day}`,
    spoken: unit ? spokenFullInterval(last, unit, store.distanceUnit, asOf) : `${spokenLift(last, store.weightUnit)}, ${day}`,
    ring: goal && { progress: goal.progress, isReached: goal.isReached },
  };
}
export const groupsOf = (store: Store, half: Half) => inGroupOrder([...store.graph.groups.values()].filter(g => g.half === half));

export function library(store: Store, half: Half, asOf?: Instant): Library {
  const tiles = byRecency(
    [...store.graph.exercises.values()].filter(e => halfOf(e) === half).map(e => tileOf(e, store, asOf)),
    t => t.last?.date ?? null, t => t.exercise.name,
  );
  const section = (id: string | null, title: string, filed: Tile[]): Section => ({
    id, title, tiles: filed, spokenHeader: `${title}, ${plural(filed.length, half === 'endurance' ? 'erg' : 'exercise')}`,
  });
  const groups = groupsOf(store, half);
  const sections = [
    ...groups.map(g => section(g.id, g.name, tiles.filter(t => t.exercise.group === g))),
    section(null, ungrouped, tiles.filter(t => !t.exercise.group || !groups.includes(t.exercise.group))),
  ].filter(s => s.tiles.length);
  return { tiles, sections, resume: tiles[0] ? resumeOf(tiles[0], store, asOf) : null };
}
export function search(tiles: Tile[], query: string): Tile[] {
  const typed = folded(query.trim());
  return typed ? tiles.filter(t => folded(t.exercise.name).includes(typed)) : tiles;
}

// MARK: exercises and ergs

export interface NewExercise { name: string; kind: Kind; groupId: string | null; gym: Gym | null; manufacturer: string }
export function createExercise(store: Store, draft: NewExercise): string | null {
  const name = cleaned(draft.name);
  if (name === null) return null;
  const row = exerciseRow({ name, kind: draft.kind, groupId: draft.groupId });
  store.write(w => {
    w.put('exercise', row);
    if (draft.kind === 'gymBound' && draft.gym) {
      w.put('machine', machineRow({ manufacturer: cleaned(draft.manufacturer), exerciseId: row.id, gymId: draft.gym.id }));
    }
  });
  return row.id;
}
export interface NewErg { name: string; unit: ErgUnit | null; kind: Kind; groupId: string | null }
export const canCreateErg = (draft: NewErg) => draft.unit !== null && cleaned(draft.name) !== null;
export function createErg(store: Store, draft: NewErg): string | null {
  const name = cleaned(draft.name);
  if (name === null || draft.unit === null) return null;
  const row = exerciseRow({ name, kind: draft.kind, unit: draft.unit, groupId: draft.groupId });
  store.write(w => w.put('exercise', row));
  return row.id;
}
export function renameExercise(store: Store, exercise: Exercise, typed: string) {
  const name = cleaned(typed);
  if (name !== null && name !== exercise.name) store.write(w => w.patch('exercise', exercise.id, { name }));
}
export const deleteConfirmation = (exercise: Exercise) => (exercise.entries.length
  ? `Delete ${exercise.name} and its ${entriesText(exercise.entries.length)}?`
  : `Delete ${exercise.name}?`);
export function deleteExercise(store: Store, exercise: Exercise) {
  store.write(w => {
    for (const entry of exercise.entries) w.remove('entry', entry.id);
    for (const machine of exercise.machines) w.remove('machine', machine.id);
    w.remove('alias', exercise.id);
    w.remove('exercise', exercise.id);
  });
}
export function assign(store: Store, exerciseID: string, group: Group | null) {
  const exercise = store.graph.exercises.get(exerciseID);
  if (!exercise || (group && group.half !== halfOf(exercise))) return;
  store.write(w => w.patch('exercise', exerciseID, { groupId: group?.id ?? null }));
}

// MARK: groups

export function createGroup(store: Store, half: Half, typed: string): string | null {
  const name = cleaned(typed);
  if (name === null) return null;
  const id = newID();
  const sortIndex = Math.max(-1, ...groupsOf(store, half).map(g => g.sortIndex)) + 1;
  store.write(w => w.put('group', { id, name, sortIndex, half }));
  return id;
}
export function renameGroup(store: Store, group: Group, typed: string) {
  const name = cleaned(typed);
  if (name !== null) store.write(w => w.patch('group', group.id, { name }));
}
export const deleteGroup = (store: Store, group: Group) => store.write(w => {
  for (const exercise of group.exercises) w.patch('exercise', exercise.id, { groupId: null });
  w.remove('group', group.id);
});
export function moveGroup(store: Store, half: Half, from: number, to: number) {
  const groups = groupsOf(store, half);
  groups.splice(to, 0, ...groups.splice(from, 1));
  store.write(w => groups.forEach((group, sortIndex) => {
    if (group.sortIndex !== sortIndex) w.patch('group', group.id, { sortIndex });
  }));
}

// MARK: a record's first opening

const suggested: Record<Half, string[]> = {
  strength: ['Compound', 'Legs', 'Push', 'Pull', 'Core'],
  endurance: ['Treadmills', 'Rowing & Ski', 'Bikes'],
};
const seededKey = (half: Half): SettingID => `seeded.${half}`;

export function hasLibrary(store: Store) { return store.graph.exercises.size + store.graph.gyms.size > 0; }

/** Suggests groups once per half, and never again after they are deleted. */
export function prepareRecord(store: Store) {
  store.write(w => {
    for (const half of ['strength', 'endurance'] as const) {
      if (store.setting(seededKey(half))) continue;
      if (!groupsOf(store, half).length) {
        suggested[half].forEach((name, sortIndex) => w.put('group', { id: newID(), name, sortIndex, half }));
      }
      w.set(seededKey(half), true);
    }
    // Numbers that are already there were typed as kilograms and kilometres.
    if (hasLibrary(store)) {
      if (!store.setting('weightUnit')) w.set('weightUnit', 'kg');
      if (!store.setting('distanceUnit')) w.set('distanceUnit', 'km');
    }
  });
}
export const needsUnits = (store: Store) =>
  !store.setting('weightUnit') && !store.setting('distanceUnit') && !hasLibrary(store);
