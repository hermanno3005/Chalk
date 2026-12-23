import type { AliasRow, EntryRow, ExerciseRow, GroupRow, GymRow, MachineRow } from './rows';

/** The rows joined up for reading. Rebuilt from the rows after every write, and never written to. */
export interface Entry extends EntryRow { exercise: Exercise; machine: Machine | null }
export interface Exercise extends ExerciseRow {
  type: 'exercise'; entries: Entry[]; machines: Machine[]; group: Group | null;
}
export interface Machine extends MachineRow { type: 'machine'; entries: Entry[]; exercise: Exercise; gym: Gym | null }
export interface Gym extends GymRow { machines: Machine[] }
export interface Group extends GroupRow { exercises: Exercise[] }

export interface Graph {
  exercises: Map<string, Exercise>;
  machines: Map<string, Machine>;
  gyms: Map<string, Gym>;
  groups: Map<string, Group>;
  entries: Map<string, Entry>;
}

export interface GraphRows {
  group: Iterable<GroupRow>; gym: Iterable<GymRow>; exercise: Iterable<ExerciseRow>;
  machine: Iterable<MachineRow>; entry: Iterable<EntryRow>; alias: Iterable<AliasRow>;
}

/** A row that names an exercise which no longer exists is treated as non-existent (SPEC §3, invariant 2). */
export function buildGraph(rows: GraphRows): Graph {
  const groups = new Map<string, Group>();
  for (const row of rows.group) groups.set(row.id, { ...row, exercises: [] });
  const gyms = new Map<string, Gym>();
  for (const row of rows.gym) gyms.set(row.id, { ...row, machines: [] });

  const exercises = new Map<string, Exercise>();
  for (const row of rows.exercise) {
    const group = (row.groupId && groups.get(row.groupId)) || null;
    const exercise: Exercise = { ...row, type: 'exercise', entries: [], machines: [], group };
    group?.exercises.push(exercise);
    exercises.set(row.id, exercise);
  }

  const machines = new Map<string, Machine>();
  for (const row of rows.machine) {
    const exercise = exercises.get(row.exerciseId);
    if (!exercise) continue;
    const gym = (row.gymId && gyms.get(row.gymId)) || null;
    const machine: Machine = { ...row, type: 'machine', entries: [], exercise, gym };
    exercise.machines.push(machine);
    gym?.machines.push(machine);
    machines.set(row.id, machine);
  }

  const aliases = new Map<string, string>();
  for (const row of rows.alias) aliases.set(row.id, row.machineId);
  const resolve = (id: string | undefined, exercise: Exercise): Machine | null => {
    for (let hops = 0; id && hops < 32; hops++) {
      const machine = machines.get(id);
      if (machine) return machine.exercise === exercise ? machine : null;
      id = aliases.get(id);
    }
    return null;
  };

  const entries = new Map<string, Entry>();
  for (const row of rows.entry) {
    const exercise = exercises.get(row.exerciseId);
    if (!exercise) continue;
    const named = row.machineId ?? (exercise.kind === 'gymBound' ? exercise.id : undefined);
    const machine = resolve(named, exercise);
    const entry: Entry = { ...row, machineId: machine?.id ?? null, exercise, machine };
    exercise.entries.push(entry);
    machine?.entries.push(entry);
    entries.set(row.id, entry);
  }
  return { exercises, machines, gyms, groups, entries };
}

export const isALift = (e: EntryRow) => e.reps >= 1 && e.weight > 0;
export const isAnInterval = (e: EntryRow) => e.duration > 0 && e.intensity > 0 && e.averageHeartRate > 0;

export const isErg = (e: Pick<ExerciseRow, 'unit'>) => e.unit !== null;
export const isGymBound = (e: Pick<ExerciseRow, 'kind'>) => e.kind === 'gymBound';
export const halfOf = (e: Pick<ExerciseRow, 'unit'>) => (isErg(e) ? 'endurance' as const : 'strength' as const);

/** The last entry that counts, newest by date, or `null`. */
export function latest(entries: Entry[], counts: (e: EntryRow) => boolean): Entry | null {
  let best: Entry | null = null;
  for (const entry of entries) if (counts(entry) && (!best || entry.date > best.date)) best = entry;
  return best;
}

export const lastLogged = (scope: { entries: Entry[] }): number | null =>
  latest(scope.entries, e => isALift(e) || isAnInterval(e))?.date ?? null;

export function gymLastLogged(gym: Gym): number | null {
  const dates = gym.machines.map(lastLogged).filter(d => d !== null);
  return dates.length ? Math.max(...dates) : null;
}

const unlabelled = 'Unlabelled';

export function machineName(machine: Pick<MachineRow, 'label' | 'manufacturer'>): string {
  return cleaned(machine.label) ?? cleaned(machine.manufacturer) ?? unlabelled;
}
export function machineCaption(machine: Machine): string {
  const gym = cleaned(machine.gym?.name);
  return gym ? `${machineName(machine)} · ${gym}` : machineName(machine);
}
export function spokenMachineCaption(machine: Machine): string {
  const gym = cleaned(machine.gym?.name);
  return gym ? `${machineName(machine)} at ${gym}` : machineName(machine);
}
/** A typed name, trimmed, or `null` when nothing was typed. */
export function cleaned(name: string | null | undefined): string | null {
  return name?.trim() || null;
}
