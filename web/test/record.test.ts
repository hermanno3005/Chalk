import { readFileSync } from 'node:fs';
import { describe, expect, it, test } from 'vitest';
import { decodeBackup, Refusal } from '../src/domain/backup';
import { fromMillis } from '../src/domain/dates';
import { newID } from '../src/domain/rows';
import { library, prepareRecord } from '../src/models/library';
import {
  convert, convertConfirmation, isWritten, makeBackup, relabel, Restore, unitChangeText, type UnitChange,
} from '../src/models/record';
import { days, Fixture } from './fixture';

const frozen = (version: number) =>
  readFileSync(new URL(`./fixtures/Chalk-backup-${version}.json`, import.meta.url), 'utf8');
const twelfthOfMarch = fromMillis(Date.UTC(2026, 2, 12, 12));

/** Another library, to restore over: 3 entries, zones, kilograms and kilometres. */
async function phone() {
  const f = await Fixture.make();
  f.units('kg');
  const squat = f.exercise('Squat', 'freeWeight', f.group('Legs', 0));
  f.goal(squat, { goalReps: 3, goalWeight: 140, goalSetAt: days(3) });
  f.log(squat, 5, 120, days(2));
  f.log(f.machine(f.exercise('Leg Press', 'gymBound'), f.gym('Home'), 'Sled'), 10, 200, days(1));
  f.interval(f.erg('Bike', 'watts', 'freeWeight'), { duration: 600, intensity: 210 });
  f.zones(110, 130, 150, 165);
  return f;
}
const empty = async (settings = (_: Fixture) => {}) => {
  const f = await Fixture.make();
  settings(f);
  return makeBackup(f.store, twelfthOfMarch);
};

describe('backup', () => {
  it.each([1, 2, 3])("restores the iPhone app's version %d file exactly", async version => {
    const f = await phone(), file = frozen(version);
    new Restore(f.store, file).replace();
    const { graph } = f.store;
    expect([...graph.exercises.values()].map(e => e.name).sort()).toEqual(['Bench Press', 'Chest Press', 'Curved Treadmill', 'Rower', 'Treadmill']);
    expect([graph.entries.size, graph.machines.size]).toEqual([8, 4]);
    expect([...graph.gyms.values()].filter(g => g.isArchived).map(g => g.name)).toEqual(['Old Gym']);
    expect(f.store.zones).toEqual([117, 140, 158, 170]);
    expect([f.store.weightUnit, f.store.distanceUnit]).toEqual([version > 1 ? 'lb' : 'kg', version > 2 ? 'mi' : 'km']);
  });
  it('writes the version 3 file out again byte for byte', async () => {
    const f = await phone(), file = frozen(3);
    new Restore(f.store, file).replace();
    expect(makeBackup(await f.reopened(), decodeBackup(file).madeAt)).toBe(file.trimEnd());
  });
  it('round-trips a library through a file', async () => {
    const f = await phone(), other = await Fixture.make();
    const file = makeBackup(f.store, twelfthOfMarch);
    new Restore(other.store, file).replace();
    expect(makeBackup(other.store, twelfthOfMarch)).toBe(file);
  });
  it('never puts suggested groups on top of a restore', async () => {
    const f = await Fixture.make();
    new Restore(f.store, await empty()).replace();
    prepareRecord(f.store);
    expect(f.store.graph.groups.size).toBe(0);
  });

  const confirmation = async (f: Fixture, file: string) => new Restore(f.store, file).confirmation;
  it('says what a restore replaces', async () => {
    const f = await phone();
    expect(await confirmation(f, frozen(1))).toBe('This replaces 3 entries with 8 from 29 Oct 2026');
    expect(await confirmation(f, frozen(3))).toBe('This replaces 3 entries with 8 from 29 Oct 2026, and switches weights to lb and distances to miles');
    expect(await confirmation(f, await empty())).toBe('This replaces 3 entries with nothing from 12 Mar 2026, and clears your heart-rate zones');
    expect(await confirmation(f, await empty(x => x.units('lb', 'mi')))).toBe(
      'This replaces 3 entries with nothing from 12 Mar 2026, switches weights to lb and distances to miles and clears your heart-rate zones');
    expect(await confirmation(f, await empty(x => { x.exercise('Squat'); x.gym('Home'); x.zones(117, 140, 158, 170); }))).toBe(
      'This replaces 3 entries with 1 exercise and 1 gym from 12 Mar 2026');
  });
  it('asks nothing of an empty library', async () => {
    const f = await Fixture.make();
    f.group('Push', 0);
    f.zones(110, 130, 150, 165);
    expect(await confirmation(f, frozen(2))).toBeNull();
  });

  type Json = any;
  test.each<[string, (json: Json) => unknown, RegExp]>([
    ['not JSON', () => 'Bench Press 5 × 57.5', /isn't a Chalk backup/],
    ['a list', () => [1, 2], /isn't a Chalk backup/],
    ['another format', j => { j.format = 'Strong export'; }, /isn't a Chalk backup/],
    ['a newer version', j => { j.version = 4; }, /newer version/],
    ['an unknown key at the top', j => { j.units = 'kg'; }, /“units”/],
    ['an unknown key on an entry', j => { j.exercises[0].entries[0].wieght = 60; }, /“wieght”/],
    ['an unknown setting', j => { j.settings.barWeight = 20; }, /“barWeight”/],
    ['an unknown unit', j => { j.settings.distanceUnit = 'furlong'; }, /“furlong”/],
    ['an unknown kind', j => { j.exercises[0].kind = 'bench'; }, /“bench”/],
    ['a group it does not hold', j => { j.exercises[0].group = newID(); }, /doesn't hold/],
    ['a row twice', j => { j.exercises[1].id = j.exercises[0].id; }, /twice/],
    ['zones out of order', j => { j.settings.heartRateZones = [140, 117, 158, 170]; }, /rising values/],
    ['an endurance goal without zones', j => { delete j.settings; }, /no heart-rate zones/],
    ['an entry with no id', j => { delete j.exercises[0].entries[0].id; }, /damaged/],
    ['a weight as text', j => { j.exercises[0].entries[0].weight = '57.5'; }, /damaged/],
  ])('refuses %s and changes nothing', async (_, edit, message) => {
    const f = await phone(), before = makeBackup(f.store, twelfthOfMarch);
    const json = JSON.parse(frozen(3));
    const replaced = edit(json);
    const file = typeof replaced === 'string' ? replaced : JSON.stringify(replaced ?? json);
    expect(() => new Restore(f.store, file)).toThrow(Refusal);
    expect(() => new Restore(f.store, file)).toThrow(message);
    expect(makeBackup(f.store, twelfthOfMarch)).toBe(before);
  });
});

describe('another unit', () => {
  const toPounds: UnitChange = { of: 'weights', to: 'lb' }, toMiles: UnitChange = { of: 'distances', to: 'mi' };
  const library_ = async () => {
    const f = await Fixture.make();
    f.units('kg');
    const squat = f.exercise('Squat'), treadmill = f.erg('Treadmill', 'speed', 'freeWeight'), rower = f.erg('Rower', 'split', 'freeWeight');
    f.log(squat, 5, 100, days(1));
    f.log(squat, 8, 52.5, days(2));
    f.goal(squat, { goalReps: 5, goalWeight: 120 });
    f.interval(treadmill, { intensity: 12, incline: 1.5 });
    f.goal(treadmill, { goalZone: 4, goalDuration: 360, goalIntensity: 12, goalIncline: 1 });
    f.interval(rower, { intensity: 120 });
    return { f, squat, treadmill, rower };
  };
  it('relabels without moving a number', async () => {
    const { f, squat } = await library_();
    relabel(f.store, toPounds);
    expect(f.ex(squat).goalWeight).toBe(120);
    expect(library(f.store, 'strength').resume?.done).toBe('5 × 100 lb');
  });
  it('converts every weight and strength goal, and nothing else', async () => {
    const { f, squat } = await library_();
    expect(convertConfirmation(f.store, toPounds)).toBe(
      "Converts 2 entries and 1 goal to lb, rounded to the nearest pound. This can't be undone, except by restoring a backup.");
    convert(f.store, toPounds);
    expect(f.ex(squat).entries.map(e => e.weight).sort()).toEqual([116, 220]);
    expect([f.ex(squat).goalWeight, f.store.weightUnit, f.store.distanceUnit]).toEqual([265, 'lb', 'km']);
  });
  it('leaves bodyweight as it is, and does not ask for it', async () => {
    const f = await Fixture.make(), pullUp = f.exercise('Pull-up');
    f.log(pullUp, 24, 0);
    f.goal(pullUp, { goalReps: 30, goalWeight: 0 });
    expect(isWritten(f.store, toPounds)).toBe(false);
    f.log(pullUp, 5, 10);
    expect(convertConfirmation(f.store, toPounds)).toMatch(/^Converts 1 entry to lb,/);
    convert(f.store, toPounds);
    expect(f.ex(pullUp)).toMatchObject({ goalReps: 30, goalWeight: 0 });
    expect(f.ex(pullUp).entries.map(e => e.weight)).toEqual([0, 22]);
  });
  it('restores a bodyweight entry and its goal from a backup', async () => {
    const f = await Fixture.make(), pullUp = f.exercise('Pull-up');
    f.log(pullUp, 24, 0);
    f.goal(pullUp, { goalReps: 30, goalWeight: 0 });
    const file = makeBackup(f.store, twelfthOfMarch), other = await Fixture.make();
    new Restore(other.store, file).replace();
    expect(makeBackup(other.store, twelfthOfMarch)).toBe(file);
    expect(library(other.store, 'strength').resume).toMatchObject({ done: '24 reps', spoken: '24 reps at bodyweight, today' });
    expect(other.ex(pullUp)).toMatchObject({ goalReps: 30, goalWeight: 0 });
  });
  it('converts every speed and speed goal, and nothing else', async () => {
    const { f, treadmill, rower } = await library_();
    expect(convertConfirmation(f.store, toMiles)).toMatch(/^Converts 1 entry and 1 goal to mph, rounded to the nearest 0.1 mph\./);
    convert(f.store, toMiles);
    expect(f.ex(treadmill)).toMatchObject({ goalIntensity: 7.5, goalIncline: 1, entries: [{ intensity: 7.5, incline: 1.5 }] });
    expect(f.ex(rower).entries[0].intensity).toBe(120);
  });
  it('asks only when there is something written in it', async () => {
    const f = await Fixture.make();
    f.interval(f.erg('Rower', 'split', 'freeWeight'));
    expect([isWritten(f.store, toPounds), isWritten(f.store, toMiles)]).toEqual([false, false]);
    f.goal(f.machine(f.erg('Treadmill'), f.gym('X')), { goalZone: 2, goalDuration: 1800, goalIntensity: 10, goalIncline: 0 });
    expect(isWritten(f.store, toMiles)).toBe(true);
    expect(unitChangeText(toMiles)).toMatchObject({
      title: 'Write distances in miles?', relabel: 'Relabel as miles', convert: 'Convert to miles…', message: 'Relabel: 10 km/h becomes 10 mph\nConvert: 10 km/h becomes 6.2 mph',
    });
    expect(unitChangeText(toPounds).message).toBe('Relabel: 100 kg becomes 100 lb\nConvert: 100 kg becomes 220 lb');
  });
});
