import { fromMillis, now, toMillis } from '../src/domain/dates';
import type { Entry, Exercise, Gym, Machine } from '../src/domain/graph';
import {
  entryRow, exerciseRow, machineRow, newID,
  type DistanceUnit, type EntryRow, type ErgUnit, type GoalFields, type Half, type Instant, type Kind, type WeightUnit,
} from '../src/domain/rows';
import type { Key } from '../src/domain/two-stage-number';
import type { Zones } from '../src/domain/zones';
import { LocalDB } from '../src/store/db';
import { Store, type Prefs } from '../src/store/store';

export function days(ago: number): Instant {
  const day = new Date(toMillis(now()));
  day.setDate(day.getDate() - ago);
  return fromMillis(day.getTime());
}
export function memoryPrefs(): Prefs {
  const held = new Map<string, string>();
  return { getItem: k => held.get(k) ?? null, setItem: (k, v) => void held.set(k, v), removeItem: k => void held.delete(k) };
}
export const keysOf = (text: string): Key[] =>
  [...text].map(c => (c === '.' ? 'decimal' : c === '⌫' ? 'delete' : Number(c)));

/** A store with a database of its own, and the rows a test needs in it. Everything is named by id. */
export class Fixture {
  private constructor(readonly store: Store, readonly name: string, private readonly prefs: Prefs) {}
  static async make() {
    const name = newID(), prefs = memoryPrefs();
    return new Fixture(await Store.open(await LocalDB.open(name), prefs), name, prefs);
  }
  /** The same device, opened again. */
  async reopened(): Promise<Store> {
    await this.store.settled();
    return Store.open(await LocalDB.open(this.name), this.prefs);
  }

  exercise(name: string, kind: Kind = 'freeWeight', groupId: string | null = null) {
    const row = exerciseRow({ name, kind, groupId });
    this.store.write(w => w.put('exercise', row));
    return row.id;
  }
  erg(name: string, unit: ErgUnit = 'speed', kind: Kind = 'gymBound') {
    const row = exerciseRow({ name, kind, unit });
    this.store.write(w => w.put('exercise', row));
    return row.id;
  }
  gym(name: string, isArchived = false) {
    const id = newID();
    this.store.write(w => w.put('gym', { id, name, isArchived }));
    return id;
  }
  group(name: string, sortIndex: number, half: Half = 'strength') {
    const id = newID();
    this.store.write(w => w.put('group', { id, name, sortIndex, half }));
    return id;
  }
  machine(exerciseId: string, gymId: string | null, label: string | null = null, manufacturer: string | null = null) {
    const row = machineRow({ exerciseId, gymId, label, manufacturer });
    this.store.write(w => w.put('machine', row));
    return row.id;
  }
  /** A lift on an exercise, or on one of its machines. */
  log(scope: string, reps: number, weight: number, date = now()) {
    return this.entry(scope, { reps, weight, date });
  }
  interval(scope: string, fields: Partial<EntryRow> = {}) {
    return this.entry(scope, {
      duration: 360, intensity: 15, incline: 0, averageHeartRate: 164, peakHeartRate: 170, date: now(), ...fields,
    });
  }
  private entry(scope: string, fields: Partial<EntryRow> & { date: Instant }) {
    const machine = this.store.row('machine', scope);
    const row = entryRow({ ...fields, exerciseId: machine?.exerciseId ?? scope, machineId: machine?.id ?? null });
    this.store.write(w => w.put('entry', row));
    return row.id;
  }
  goal(scope: string, fields: Partial<GoalFields>) {
    this.store.write(w => w.patch(
      this.store.row('machine', scope) ? 'machine' : 'exercise', scope, { goalSetAt: now(), ...fields },
    ));
  }
  zones(...bounds: number[]) { this.store.write(w => w.set('heartRateZones', bounds as unknown as Zones)); }
  units(weight: WeightUnit, distance: DistanceUnit = 'km') {
    this.store.write(w => { w.set('weightUnit', weight); w.set('distanceUnit', distance); });
  }

  ex(id: string): Exercise { return this.store.graph.exercises.get(id)!; }
  m(id: string): Machine { return this.store.graph.machines.get(id)!; }
  g(id: string): Gym { return this.store.graph.gyms.get(id)!; }
  e(id: string): Entry { return this.store.graph.entries.get(id)!; }
  get entries(): Entry[] { return [...this.store.graph.entries.values()].sort((a, b) => a.date - b.date); }
}
