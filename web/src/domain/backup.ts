import { backupDate, now, parseBackupDate, toMillis } from './dates';
import type { Entry, Exercise, Graph, Machine } from './graph';
import {
  entryRow, exerciseRow, machineRow, noGoal,
  type DistanceUnit, type EntryRow, type ExerciseRow, type GoalFields, type GroupRow, type GymRow,
  type Instant, type MachineRow, type WeightUnit,
} from './rows';
import { zonesFrom, type Zones } from './zones';

/** The file the iPhone app writes and reads, byte for byte (ADR-0010). */
const format = 'Chalk backup';
const currentVersion = 3;

export interface BackupSettings { heartRateZones: Zones | null; weightUnit: WeightUnit; distanceUnit: DistanceUnit }
export interface Backup {
  madeAt: Instant;
  settings: BackupSettings;
  groups: GroupRow[]; gyms: GymRow[]; exercises: ExerciseRow[]; machines: MachineRow[]; entries: EntryRow[];
}

/** Why a file is turned away. Nothing has been changed when one is thrown. */
export class Refusal extends Error {}
const refuse = {
  notABackup: () => new Refusal("This file isn't a Chalk backup."),
  newerVersion: () => new Refusal('This backup was made by a newer version of Chalk. Update Chalk, then restore it.'),
  unknown: (word: string) => new Refusal(`This backup holds “${word}”, which this version of Chalk doesn't know, so it can't be restored exactly.`),
  invalidZones: () => new Refusal("This backup's heart-rate zones aren't four rising values between 40 and 230 bpm, so it can't be restored."),
  missingReference: () => new Refusal("This backup puts an exercise or a machine in a group or gym it doesn't hold, so it can't be restored."),
  duplicateID: () => new Refusal("This backup holds the same row twice, so it can't be restored."),
  goalWithoutZones: () => new Refusal("This backup holds an endurance goal but no heart-rate zones, so it can't be restored."),
  damaged: () => new Refusal("This backup is damaged and can't be restored."),
};

// MARK: writing

const goalKeys = Object.keys(noGoal) as (keyof GoalFields)[];
const compare = <T extends string | number>(a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0);
const byID = (a: { id: string }, b: { id: string }) => compare(a.id, b.id);

export function encodeBackup(graph: Graph, settings: BackupSettings, madeAt = now()): string {
  const { heartRateZones, weightUnit, distanceUnit } = settings;
  const groups = [...graph.groups.values()]
    .sort((a, b) => compare(a.half, b.half) || a.sortIndex - b.sortIndex || byID(a, b))
    .map(g => ({ id: g.id, name: g.name || undefined, sortIndex: g.sortIndex || undefined, half: unless(g.half, 'strength') }));
  const gyms = [...graph.gyms.values()]
    .sort((a, b) => compare(a.name, b.name) || byID(a, b))
    .map(g => ({ id: g.id, name: g.name || undefined, isArchived: g.isArchived || undefined }));
  const exercises = [...graph.exercises.values()]
    .sort((a, b) => compare(a.name, b.name) || byID(a, b))
    .map(encodeExercise);
  return pretty({
    format, version: currentVersion, madeAt: backupDate(madeAt),
    settings: orNothing({
      heartRateZones: heartRateZones ?? undefined,
      weightUnit: unless(weightUnit, 'kg'), distanceUnit: unless(distanceUnit, 'km'),
    }),
    groups: some(groups), gyms: some(gyms), exercises: some(exercises),
  }, '');
}
const encodeExercise = (e: Exercise) => ({
  id: e.id, name: e.name || undefined, kind: unless(e.kind, 'freeWeight'), unit: e.unit ?? undefined,
  group: e.group?.id, ...encodeGoal(e),
  machines: some([...e.machines].sort(byID).map(encodeMachine)),
  entries: encodeEntries(e.entries.filter(entry => !entry.machine)),
});
const encodeMachine = (m: Machine) => ({
  id: m.id, manufacturer: m.manufacturer ?? undefined, label: m.label ?? undefined, gym: m.gym?.id, ...encodeGoal(m),
  entries: encodeEntries(m.entries),
});
const encodeGoal = (fields: GoalFields) => Object.fromEntries(goalKeys
  .filter(key => fields[key] !== null)
  .map(key => [key, key === 'goalSetAt' ? backupDate(fields[key]!) : fields[key]]));
const encodeEntries = (entries: Entry[]) => some([...entries]
  .sort((a, b) => a.date - b.date || byID(a, b))
  .map(e => ({
    id: e.id, reps: e.reps || undefined, weight: e.weight || undefined, duration: e.duration || undefined,
    intensity: e.intensity || undefined, incline: e.incline || undefined,
    averageHeartRate: e.averageHeartRate || undefined, peakHeartRate: e.peakHeartRate || undefined,
    date: backupDate(e.date),
  })));

const unless = <T>(value: T, usual: T) => (value === usual ? undefined : value);
const some = <T>(items: T[]) => (items.length ? items : undefined);
const orNothing = (object: object) => (Object.values(object).some(v => v !== undefined) ? object : undefined);

/** Foundation's pretty JSON: sorted keys, and a space on both sides of the colon. */
function pretty(value: unknown, indent: string): string {
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const inner = `${indent}  `;
  const lines = Array.isArray(value)
    ? value.map(item => pretty(item, inner))
    : Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => compare(a, b))
        .map(([key, v]) => `${JSON.stringify(key)} : ${pretty(v, inner)}`);
  const [open, close] = Array.isArray(value) ? '[]' : '{}';
  return `${open}\n${lines.map(line => inner + line).join(',\n')}\n${indent}${close}`;
}

export function backupFilename(madeAt: Instant): string {
  const day = new Date(toMillis(madeAt));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Chalk backup ${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}.json`;
}

// MARK: reading

type Fields = Record<string, unknown>;

/** Reads one object's fields, each absent one at the default the writer left it out at. */
class Reader {
  constructor(private readonly fields: Fields) {}
  static of(value: unknown, known: string[]): Reader {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw refuse.damaged();
    const unknown = Object.keys(value).sort().find(key => !known.includes(key));
    if (unknown !== undefined) throw refuse.unknown(unknown);
    return new Reader(value as Fields);
  }
  private read<T>(key: string, check: (value: unknown) => value is T): T | null {
    const value = this.fields[key] ?? null;
    if (value === null) return null;
    if (!check(value)) throw refuse.damaged();
    return value;
  }
  string(key: string) { return this.read(key, (v): v is string => typeof v === 'string'); }
  number(key: string) { return this.read(key, (v): v is number => typeof v === 'number' && Number.isFinite(v)); }
  integer(key: string) { return this.read(key, (v): v is number => Number.isSafeInteger(v)); }
  boolean(key: string) { return this.read(key, (v): v is boolean => typeof v === 'boolean'); }
  list(key: string) { return this.read(key, (v): v is unknown[] => Array.isArray(v)) ?? []; }
  value(key: string) { return this.fields[key]; }
  id(key: string): string | null {
    const id = this.string(key);
    if (id !== null && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw refuse.damaged();
    return id?.toUpperCase() ?? null;
  }
  date(key: string): Instant | null {
    const text = this.string(key);
    if (text === null) return null;
    const at = parseBackupDate(text);
    if (at === null) throw refuse.damaged();
    return at;
  }
  oneOf<T extends string>(key: string, known: readonly T[]): T | null {
    const word = this.string(key);
    if (word !== null && !known.includes(word as T)) throw refuse.unknown(word);
    return word as T | null;
  }
}
function required<T>(value: T | null): T {
  if (value === null) throw refuse.damaged();
  return value;
}

export function decodeBackup(text: string): Backup {
  let json: unknown;
  try { json = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw refuse.notABackup(); }
  if (typeof json !== 'object' || json === null || (json as Fields).format !== format) throw refuse.notABackup();
  const version = (json as Fields).version;
  if (!Number.isInteger(version)) throw refuse.damaged();
  if ((version as number) > currentVersion) throw refuse.newerVersion();

  const top = Reader.of(json, ['format', 'version', 'madeAt', 'settings', 'groups', 'gyms', 'exercises']);
  const backup: Backup = {
    madeAt: required(top.date('madeAt')),
    settings: decodeSettings(top.value('settings') ?? {}),
    groups: top.list('groups').map(value => {
      const r = Reader.of(value, ['id', 'name', 'sortIndex', 'half']);
      return {
        id: required(r.id('id')), name: r.string('name') ?? '', sortIndex: r.integer('sortIndex') ?? 0,
        half: r.oneOf('half', ['strength', 'endurance']) ?? 'strength',
      };
    }),
    gyms: top.list('gyms').map(value => {
      const r = Reader.of(value, ['id', 'name', 'isArchived']);
      return { id: required(r.id('id')), name: r.string('name') ?? '', isArchived: r.boolean('isArchived') ?? false };
    }),
    exercises: [], machines: [], entries: [],
  };
  for (const value of top.list('exercises')) decodeExercise(value, backup);
  refuseRowsThatDontHangTogether(backup);
  return backup;
}

function decodeSettings(value: unknown): BackupSettings {
  const r = Reader.of(value, ['heartRateZones', 'weightUnit', 'distanceUnit']);
  const bounds = r.value('heartRateZones') ?? null;
  if (bounds !== null && (!Array.isArray(bounds) || !bounds.every(Number.isInteger))) throw refuse.damaged();
  const heartRateZones = zonesFrom(bounds);
  if (bounds !== null && !heartRateZones) throw refuse.invalidZones();
  return {
    heartRateZones,
    weightUnit: r.oneOf('weightUnit', ['kg', 'lb']) ?? 'kg',
    distanceUnit: r.oneOf('distanceUnit', ['km', 'mi']) ?? 'km',
  };
}
function decodeGoal(r: Reader): GoalFields {
  return {
    goalReps: r.integer('goalReps'), goalWeight: r.number('goalWeight'), goalSetAt: r.date('goalSetAt'),
    goalZone: r.integer('goalZone'), goalDuration: r.integer('goalDuration'),
    goalIntensity: r.number('goalIntensity'), goalIncline: r.number('goalIncline'),
  };
}
function decodeExercise(value: unknown, into: Backup) {
  const r = Reader.of(value, ['id', 'name', 'kind', 'unit', 'group', 'machines', 'entries', ...goalKeys]);
  const exerciseId = required(r.id('id'));
  into.exercises.push(exerciseRow({
    id: exerciseId, name: r.string('name') ?? '', kind: r.oneOf('kind', ['freeWeight', 'gymBound']) ?? 'freeWeight',
    unit: r.oneOf('unit', ['speed', 'watts', 'split', 'level']), groupId: r.id('group'), ...decodeGoal(r),
  }));
  for (const item of r.list('machines')) {
    const m = Reader.of(item, ['id', 'manufacturer', 'label', 'gym', 'entries', ...goalKeys]);
    const id = required(m.id('id'));
    into.machines.push(machineRow({
      id, manufacturer: m.string('manufacturer'), label: m.string('label'), gymId: m.id('gym'), exerciseId, ...decodeGoal(m),
    }));
    for (const entry of m.list('entries')) into.entries.push(decodeEntry(entry, exerciseId, id));
  }
  for (const entry of r.list('entries')) into.entries.push(decodeEntry(entry, exerciseId, null));
}
function decodeEntry(value: unknown, exerciseId: string, machineId: string | null): EntryRow {
  const r = Reader.of(value, [
    'id', 'reps', 'weight', 'duration', 'intensity', 'incline', 'averageHeartRate', 'peakHeartRate', 'date',
  ]);
  return entryRow({
    id: required(r.id('id')), reps: r.integer('reps') ?? 0, weight: r.number('weight') ?? 0,
    duration: r.integer('duration') ?? 0, intensity: r.number('intensity') ?? 0, incline: r.number('incline') ?? 0,
    averageHeartRate: r.integer('averageHeartRate') ?? 0, peakHeartRate: r.integer('peakHeartRate') ?? 0,
    date: required(r.date('date')), exerciseId, machineId,
  });
}
function refuseRowsThatDontHangTogether({ groups, gyms, exercises, machines, entries, settings }: Backup) {
  for (const rows of [groups, gyms, exercises, machines, entries]) {
    if (new Set(rows.map(r => r.id)).size !== rows.length) throw refuse.duplicateID();
  }
  const groupIDs = new Set(groups.map(g => g.id)), gymIDs = new Set(gyms.map(g => g.id));
  if (exercises.some(e => e.groupId !== null && !groupIDs.has(e.groupId))
    || machines.some(m => m.gymId !== null && !gymIDs.has(m.gymId))) throw refuse.missingReference();
  if (!settings.heartRateZones && [...exercises, ...machines].some(s => s.goalZone !== null)) throw refuse.goalWithoutZones();
}
