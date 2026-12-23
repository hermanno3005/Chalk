import { LogDay, relativeDay } from '../domain/dates';
import { EnduranceInput, spokenInput } from '../domain/endurance-input';
import { columnsFor, fieldName, type Field } from '../domain/endurance-text';
import { isAnInterval, latest, type Entry, type Exercise, type Gym, type Machine } from '../domain/graph';
import { entriesInScope } from '../domain/recency';
import { entryRow, type DistanceUnit, type ErgUnit } from '../domain/rows';
import type { Key } from '../domain/two-stage-number';
import { hasIncline } from '../domain/units';
import { inHeartRateRange, spokenZoneRange, zoneOf, zoneRange } from '../domain/zones';
import type { Store } from '../store/store';
import { MachineCaption } from './log-sheet';

export interface Cell { row: number; field: Field }
type Values = Partial<Record<Field, number | null>>;
class Row {
  readonly id = crypto.randomUUID();
  readonly inputs: Map<Field, EnduranceInput>;
  constructor(columns: Field[], unit: ErgUnit, values: Values | null) {
    this.inputs = new Map(columns.map(field => [field, new EnduranceInput(field, unit, values?.[field] ?? null)]));
  }
  value(field: Field) { return this.inputs.get(field)?.value ?? null; }
  settled(field: Field) { return this.inputs.get(field)?.settledValue ?? null; }
}
const valuesOf = (e: Entry): Values => ({
  duration: e.duration, intensity: e.intensity, incline: e.incline,
  averageHeartRate: e.averageHeartRate, peakHeartRate: e.peakHeartRate || null,
});

/** The erg's log: one row per interval of the block, on one keypad (SPEC §12). */
export class LapListModel {
  readonly unit: ErgUnit;
  readonly distanceUnit: DistanceUnit;
  readonly columns: Field[];
  readonly caption: MachineCaption;
  rows: Row[];
  focus: Cell = { row: 0, field: 'duration' };
  private hasTyped = false;
  private readonly original: { values: Values; machineID: string | null } | null;

  /** When it is logged for; `null` over an entry that is there already. */
  readonly day: LogDay | null;
  constructor(private readonly store: Store, erg: Exercise, machine: Machine | null, private readonly editing: Entry | null = null) {
    this.unit = erg.unit!;
    this.day = editing ? null : new LogDay();
    this.distanceUnit = store.distanceUnit;
    this.columns = columnsFor(this.unit);
    this.caption = new MachineCaption(store, erg.id, machine?.id ?? null, editing !== null);
    this.original = editing && { values: valuesOf(editing), machineID: editing.machine?.id ?? null };
    this.rows = [new Row(this.columns, this.unit, this.original?.values ?? this.seed())];
  }
  private seed(): Values | null {
    const { exercise, machine } = this.caption;
    const last = latest(entriesInScope(exercise, machine), isAnInterval);
    return last && valuesOf(last);
  }

  // MARK: what it says

  get title(): string {
    if (!this.editing) return this.caption.exercise.name;
    const day = relativeDay(this.editing.date);
    return day[0].toUpperCase() + day.slice(1);
  }
  /** Whether closing it would lose something. */
  get isTouched(): boolean {
    if (!this.original) return this.hasTyped;
    return (this.caption.machine?.id ?? null) !== this.original.machineID
      || this.columns.some(field => this.rows[0].value(field) !== (this.original!.values[field] ?? null));
  }
  text(cell: Cell) { return this.rows[cell.row].inputs.get(cell.field)?.text ?? ''; }
  spokenText(cell: Cell) { return spokenInput(this.rows[cell.row].inputs.get(cell.field), this.distanceUnit); }
  get focusTitle() { return `Row ${this.focus.row + 1} · ${fieldName(this.focus.field, this.unit)}`; }
  get canAddRows() { return this.editing === null; }
  get canDeleteRows() { return this.canAddRows && this.rows.length > 1; }
  get nextIsNewRow() {
    return this.canAddRows && this.focus.row === this.rows.length - 1 && this.focus.field === this.columns.at(-1);
  }
  get decimalIsDead() { return !this.rows[this.focus.row].inputs.get(this.focus.field)?.takesDecimal; }
  get saveTitle() { return this.rows.length === 1 ? 'Save' : `Save ${this.rows.length}`; }
  get discardQuestion() {
    if (this.editing) return 'Discard changes?';
    return this.rows.length === 1 ? 'Discard this entry?' : `Discard ${this.rows.length} entries?`;
  }
  get discardButton() {
    if (this.editing) return 'Discard Changes';
    return this.rows.length === 1 ? 'Discard Entry' : `Discard ${this.rows.length} Entries`;
  }

  /** What is wrong with the row in hand, or the zone its average falls in. */
  get line(): { isProblem: boolean; text: string; spoken: string } | null {
    const row = this.rows[this.focus.row];
    const problem = problemIn(row);
    if (problem) return { isProblem: true, text: problem, spoken: problem };
    const { zones } = this.store, average = row.settled('averageHeartRate');
    if (!zones || average === null) return null;
    const zone = zoneOf(zones, average);
    return { isProblem: false, text: `Z${zone} · ${zoneRange(zones, zone)}`, spoken: `Zone ${zone}, ${spokenZoneRange(zones, zone)}` };
  }
  isFlagged({ row, field }: Cell): boolean {
    if (field !== 'averageHeartRate' && field !== 'peakHeartRate') return false;
    const bpm = this.rows[row].settled(field);
    return (bpm !== null && !inHeartRateRange(bpm)) || peakIsBelowAverage(this.rows[row]);
  }
  get canSave() { return this.rows.every(row => this.isValid(row)) && this.caption.resolves; }
  private isValid(row: Row): boolean {
    return this.columns.every(field => {
      const value = row.value(field);
      if (value === null) return false;
      switch (field) {
        case 'duration': return Math.trunc(value) > 0;
        case 'intensity': return value > 0;
        case 'incline': return value >= 0;
        default: return inHeartRateRange(value);
      }
    }) && row.value('peakHeartRate')! >= row.value('averageHeartRate')!;
  }

  // MARK: typing

  select(cell: Cell) {
    if (!this.rows[cell.row] || !this.columns.includes(cell.field)) return;
    this.settle();
    this.focus = cell;
  }
  type(key: Key) {
    const outcome = this.rows[this.focus.row].inputs.get(this.focus.field)?.type(key) ?? 'refused';
    if (outcome !== 'refused') this.hasTyped = true;
    if (outcome !== 'complete') return;
    const next = this.after(this.focus);
    if (next) this.select(next); else this.settle();
  }
  next() {
    const next = this.after(this.focus);
    if (next) this.select(next);
    else if (this.canAddRows) this.addRow();
    else this.settle();
  }
  addRow() {
    if (!this.canAddRows) return;
    this.settle();
    const above = this.rows[this.rows.length - 1];
    this.rows.push(new Row(this.columns, this.unit, Object.fromEntries(this.columns.map(f => [f, above.value(f)]))));
    this.focus = { row: this.rows.length - 1, field: this.columns[0] };
    this.hasTyped = true;
  }
  deleteRow(index: number) {
    if (!this.canDeleteRows || !this.rows[index]) return;
    this.settle();
    this.rows.splice(index, 1);
    if (this.focus.row > index || this.focus.row === this.rows.length) this.focus = { ...this.focus, row: this.focus.row - 1 };
    this.hasTyped = true;
  }
  private settle() { this.rows[this.focus.row].inputs.get(this.focus.field)?.settle(); }
  private after({ row, field }: Cell): Cell | null {
    const column = this.columns.indexOf(field);
    if (column + 1 < this.columns.length) return { row, field: this.columns[column + 1] };
    return row + 1 < this.rows.length ? { row: row + 1, field: this.columns[0] } : null;
  }

  // MARK: the machine

  selectMachine(machine: Machine) { if (this.caption.select(machine)) this.reseed(); }
  createMachine(gym: Gym, name: string | null) { if (this.caption.create(gym, name)) this.reseed(); }
  private reseed() {
    if (this.editing || this.isTouched) return;
    this.rows = [new Row(this.columns, this.unit, this.seed())];
    this.focus = { row: 0, field: this.columns[0] };
  }

  save(): boolean {
    this.settle();
    if (!this.canSave) return false;
    const { machine, exerciseID } = this.caption;
    const machineId = machine?.id ?? null, wasArchived = machine?.gym?.isArchived ?? false;
    const fields = (row: Row) => ({
      duration: Math.trunc(row.value('duration')!), intensity: row.value('intensity')!,
      incline: hasIncline(this.unit) ? row.value('incline')! : 0,
      averageHeartRate: row.value('averageHeartRate')!, peakHeartRate: row.value('peakHeartRate')!, machineId,
    });
    const end = this.day?.at ?? 0;
    this.store.write(w => {
      if (this.editing) return w.patch('entry', this.editing.id, fields(this.rows[0]));
      // A second apart, so a block keeps the order it was done in.
      this.rows.forEach((row, i) =>
        w.put('entry', entryRow({ ...fields(row), date: end + i - (this.rows.length - 1), exerciseId: exerciseID })));
      this.caption.logged(w);
    });
    this.caption.afterLogging(wasArchived);
    return true;
  }
}
function peakIsBelowAverage(row: Row): boolean {
  const average = row.settled('averageHeartRate'), peak = row.settled('peakHeartRate');
  return average !== null && peak !== null && peak < average;
}
function problemIn(row: Row): string | null {
  const rates = [row.settled('averageHeartRate'), row.settled('peakHeartRate')];
  if (rates.some(bpm => bpm !== null && !inHeartRateRange(bpm))) return 'Heart rates are 40–230 bpm';
  return peakIsBelowAverage(row) ? "Peak can't be below the average" : null;
}
