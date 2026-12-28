import type { Backup } from '../domain/backup';
import { decodeBackup, encodeBackup } from '../domain/backup';
import { fromMillis, shortDate } from '../domain/dates';
import { clearedNotice, goalOn, type EnduranceGoal, type Scope } from '../domain/goals';
import { buildGraph, isALift, type Entry, type Exercise, type Machine } from '../domain/graph';
import {
  collections, entryRow, exerciseRow, machineRow, noGoal,
  type Collection, type DistanceUnit, type ErgUnit, type Rows, type WeightUnit,
} from '../domain/rows';
import { zonesFrom } from '../domain/zones';
import { count, entriesText, listed, plural, weightText } from '../domain/text';
import { convertSpeed, convertWeight, distanceName, speedSymbol, writeWeight } from '../domain/units';
import type { Store } from '../store/store';
import { patchScope } from './kind-change';

// MARK: another unit

export type UnitChange = { of: 'weights'; to: WeightUnit } | { of: 'distances'; to: DistanceUnit };

/** Every number a unit is written on: entries, and goals on exercises and machines. */
function written(store: Store, change: UnitChange): { entries: Entry[]; goals: Scope[] } {
  const { exercises, machines, entries } = store.graph;
  const scopes: Scope[] = [...exercises.values(), ...machines.values()];
  if (change.of === 'weights') {
    return { entries: [...entries.values()].filter(e => isALift(e) && e.weight > 0), goals: scopes.filter(s => (s.goalWeight ?? 0) > 0) };
  }
  const ofSpeed = (e: Exercise) => e.unit === 'speed';
  return {
    entries: [...entries.values()].filter(e => ofSpeed(e.exercise) && e.intensity > 0),
    goals: scopes.filter(s => ofSpeed(s.type === 'exercise' ? s : s.exercise) && s.goalIntensity !== null),
  };
}
export function isWritten(store: Store, change: UnitChange) {
  const { entries, goals } = written(store, change);
  return entries.length + goals.length > 0;
}
const otherWeight = (unit: WeightUnit) => (unit === 'kg' ? 'lb' : 'kg');
const otherDistance = (unit: DistanceUnit) => (unit === 'km' ? 'mi' : 'km');
/** What both choices do to one number, which says it sooner than words do. */
export function unitChangeText(change: UnitChange) {
  const name = change.of === 'weights' ? change.to : distanceName(change.to);
  const [from, relabelled, converted] = change.of === 'weights'
    ? [writeWeight(100, otherWeight(change.to)), writeWeight(100, change.to), writeWeight(convertWeight(100, otherWeight(change.to), change.to), change.to)]
    : [10, 10, convertSpeed(10, otherDistance(change.to), change.to)]
      .map((speed, i) => `${weightText(speed)} ${speedSymbol(i ? change.to : otherDistance(change.to))}`);
  return {
    title: `Write ${change.of} in ${name}?`,
    message: `Relabel: ${from} becomes ${relabelled}\nConvert: ${from} becomes ${converted}`,
    relabel: `Relabel as ${name}`, convert: `Convert to ${name}…`, convertTitle: `Convert ${change.of} to ${name}?`,
  };
}
export function convertConfirmation(store: Store, change: UnitChange): string {
  const { entries, goals } = written(store, change);
  const counts = [entries.length && entriesText(entries.length), goals.length && plural(goals.length, 'goal')]
    .filter(part => typeof part === 'string');
  const symbol = change.of === 'weights' ? change.to : speedSymbol(change.to);
  const grid = change.of === 'distances' ? `0.1 ${symbol}` : change.to === 'kg' ? 'half kilogram' : 'pound';
  return `Converts ${listed(counts) ?? ''} to ${symbol}, rounded to the nearest ${grid}. This can't be undone, except by restoring a backup.`;
}
const settingOf = (change: UnitChange) => (change.of === 'weights' ? 'weightUnit' : 'distanceUnit');
export const relabel = (store: Store, change: UnitChange) => store.write(w => w.set(settingOf(change), change.to));
export function convert(store: Store, change: UnitChange) {
  const { entries, goals } = written(store, change);
  const { weightUnit, distanceUnit } = store;
  store.write(w => {
    if (change.of === 'weights') {
      const to = (weight: number) => convertWeight(weight, weightUnit, change.to);
      for (const e of entries) w.patch('entry', e.id, { weight: to(e.weight) });
      for (const s of goals) patchScope(w, s, { goalWeight: to(s.goalWeight!) });
    } else {
      const to = (speed: number) => convertSpeed(speed, distanceUnit, change.to);
      for (const e of entries) w.patch('entry', e.id, { intensity: to(e.intensity) });
      for (const s of goals) patchScope(w, s, { goalIntensity: to(s.goalIntensity!) });
    }
    w.set(settingOf(change), change.to);
  });
}

/** An erg's unit can still change while nothing is logged on it. Its goals go. Answers with what to say of them. */
export function changeErgUnit(store: Store, erg: Exercise, unit: ErgUnit): string | null {
  if (erg.entries.length || erg.unit === unit) return null;
  const scopes: Scope[] = [erg, ...erg.machines as Machine[]];
  const goals = scopes.map(s => goalOn(s, store.zones, store.distanceUnit)).filter(g => g !== null) as EnduranceGoal[];
  store.write(w => {
    w.patch('exercise', erg.id, { unit });
    for (const scope of scopes) patchScope(w, scope, noGoal);
  });
  return clearedNotice(goals);
}

// MARK: backup and restore

export const makeBackup = (store: Store, madeAt?: number) => encodeBackup(store.graph, {
  heartRateZones: store.zones, weightUnit: store.weightUnit, distanceUnit: store.distanceUnit,
}, madeAt);

/** A row as a nightly backup keeps it. */
export type KeptRow = [Collection, Rows[Collection]];
/** A nightly backup as the file it would have been, so there is one way to restore. */
export function fileOf(rows: KeptRow[], madeAt: number): string {
  const all = <C extends Collection>(collection: C) => rows.filter(([c]) => c === collection).map(([, row]) => row as Rows[C]);
  const settings = new Map(all('setting').map(row => [row.id, row.value]));
  const graph = buildGraph({
    group: all('group'), gym: all('gym'), exercise: all('exercise').map(exerciseRow), machine: all('machine').map(machineRow),
    entry: all('entry').map(entryRow), alias: all('alias'),
  });
  return encodeBackup(graph, {
    heartRateZones: zonesFrom(settings.get('heartRateZones')), weightUnit: settings.get('weightUnit') === 'lb' ? 'lb' : 'kg',
    distanceUnit: settings.get('distanceUnit') === 'mi' ? 'mi' : 'km',
  }, fromMillis(madeAt));
}

interface Counts { entries: number; exercises: number; ergs: number; gyms: number }
function countsText({ entries, exercises, ergs, gyms }: Counts): string {
  if (entries) return entriesText(entries);
  return listed([exercises && plural(exercises, 'exercise'), ergs && plural(ergs, 'erg'), gyms && plural(gyms, 'gym')]
    .filter(part => typeof part === 'string')) ?? 'nothing';
}

export class Restore {
  readonly backup: Backup;
  /** What it replaces, asked first; `null` when there is nothing to lose. */
  readonly confirmation: string | null;

  /** Throws a `Refusal` when the file is not one to restore. */
  constructor(private readonly store: Store, file: string) {
    this.backup = decodeBackup(file);
    const { exercises, entries, gyms } = store.graph;
    const here = countsOf([...exercises.values()], entries.size, gyms.size);
    const there = countsOf(this.backup.exercises, this.backup.entries.length, this.backup.gyms.length);
    const isEmpty = here.exercises + here.ergs + here.gyms === 0;
    const side = here.entries && there.entries ? count(there.entries) : countsText(there);
    this.confirmation = isEmpty ? null
      : `This replaces ${countsText(here)} with ${side} from ${shortDate(this.backup.madeAt)}${this.changes}`;
  }
  private get changes(): string {
    const { heartRateZones, weightUnit, distanceUnit } = this.backup.settings;
    const units = listed([
      weightUnit !== this.store.weightUnit && `weights to ${weightUnit}`,
      distanceUnit !== this.store.distanceUnit && `distances to ${distanceName(distanceUnit)}`,
    ].filter(part => part !== false));
    const clauses = [
      units && `switches ${units}`, !heartRateZones && this.store.zones && 'clears your heart-rate zones',
    ].filter(part => typeof part === 'string');
    return clauses.length ? `,${clauses.length === 1 ? ' and' : ''} ${listed(clauses)}` : '';
  }
  replace() {
    const { groups, gyms, exercises, machines, entries, settings } = this.backup;
    const rows = { group: groups, gym: gyms, exercise: exercises, machine: machines, entry: entries, alias: [], setting: [] };
    this.store.write(w => {
      for (const collection of collections) {
        if (collection === 'setting') continue;
        const kept = new Set(rows[collection].map(r => r.id));
        for (const id of this.store.ids(collection)) if (!kept.has(id)) w.remove(collection, id);
        for (const row of rows[collection]) w.put(collection, row);
      }
      w.set('heartRateZones', settings.heartRateZones);
      w.set('weightUnit', settings.weightUnit);
      w.set('distanceUnit', settings.distanceUnit);
      w.set('seeded.strength', true);
      w.set('seeded.endurance', true);
    });
  }
}
const countsOf = (exercises: { unit: ErgUnit | null }[], entries: number, gyms: number): Counts => {
  const ergs = exercises.filter(e => e.unit !== null).length;
  return { entries, exercises: exercises.length - ergs, ergs, gyms };
};
