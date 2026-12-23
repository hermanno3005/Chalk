/** The stored record: flat rows, one collection each, every row under its own UUID. */

export type Half = 'strength' | 'endurance';
export type Kind = 'freeWeight' | 'gymBound';
export type ErgUnit = 'speed' | 'watts' | 'split' | 'level';
export type WeightUnit = 'kg' | 'lb';
export type DistanceUnit = 'km' | 'mi';

/** Seconds since 2001-01-01 UTC, the Swift app's clock, so a backup's dates survive to the bit. */
export type Instant = number;

/** A goal is three fields (strength) or five (endurance) on its scope, never a row (ADR-0004). */
export interface GoalFields {
  goalReps: number | null;
  goalWeight: number | null;
  goalSetAt: Instant | null;
  goalZone: number | null;
  goalDuration: number | null;
  goalIntensity: number | null;
  goalIncline: number | null;
}

export interface GroupRow { id: string; name: string; sortIndex: number; half: Half }
export interface GymRow { id: string; name: string; isArchived: boolean }
export interface ExerciseRow extends GoalFields {
  id: string; name: string; kind: Kind; unit: ErgUnit | null; groupId: string | null;
}
export interface MachineRow extends GoalFields {
  id: string; manufacturer: string | null; label: string | null; exerciseId: string; gymId: string | null;
}
export interface EntryRow {
  id: string;
  reps: number; weight: number;
  duration: number; intensity: number; incline: number; averageHeartRate: number; peakHeartRate: number;
  date: Instant;
  exerciseId: string; machineId: string | null;
}
/**
 * Where entries that name an old machine belong now. Its id is the machine that was merged
 * away, or the exercise that became gym-bound, whose entries named no machine. It is what
 * keeps an entry logged offline on another device from falling out of sight (ADR-0011).
 */
export interface AliasRow { id: string; machineId: string }
/** One setting each, so two devices changing different ones both keep their change. */
export interface SettingRow { id: SettingID; value: unknown }
export type SettingID = 'heartRateZones' | 'weightUnit' | 'distanceUnit' | 'seeded.strength' | 'seeded.endurance';

export interface Rows {
  group: GroupRow; gym: GymRow; exercise: ExerciseRow; machine: MachineRow; entry: EntryRow;
  alias: AliasRow; setting: SettingRow;
}
export type Collection = keyof Rows;
export const collections: Collection[] = ['group', 'gym', 'exercise', 'machine', 'entry', 'alias', 'setting'];

export const noGoal: GoalFields = {
  goalReps: null, goalWeight: null, goalSetAt: null,
  goalZone: null, goalDuration: null, goalIntensity: null, goalIncline: null,
};

export const newID = () => crypto.randomUUID().toUpperCase();

export const exerciseRow = (row: Partial<ExerciseRow>): ExerciseRow =>
  ({ id: newID(), name: '', kind: 'freeWeight', unit: null, groupId: null, ...noGoal, ...row });
export const machineRow = (row: Partial<MachineRow> & { exerciseId: string }): MachineRow =>
  ({ id: newID(), manufacturer: null, label: null, gymId: null, ...noGoal, ...row });
export const entryRow = (row: Partial<EntryRow> & { exerciseId: string; date: Instant }): EntryRow => ({
  id: newID(), reps: 0, weight: 0, duration: 0, intensity: 0, incline: 0, averageHeartRate: 0, peakHeartRate: 0,
  machineId: null, ...row,
});
