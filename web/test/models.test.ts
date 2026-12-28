import { describe, expect, it, test } from 'vitest';
import { goalLine, goalOn, type Scope } from '../src/domain/goals';
import { emptyStateLine, ergHint, machineHint, spokenEmptyStateLine } from '../src/domain/hints';
import { machineMenu } from '../src/domain/machine-menu';
import { matchOnCreate, matchOnMove, matchOnRename, matchWarning } from '../src/domain/name-match';
import { gymsByRecency, openingMachine } from '../src/domain/recency';
import { ErgReading, type Selection } from '../src/models/erg-reading';
import { EnduranceGoalSheetModel, GoalSheetModel } from '../src/models/goal-sheets';
import { archiveGym, canDeleteGym, createGym, deleteGym, MachineMerge, managedGyms, mergeTargets, nearGym } from '../src/models/gyms';
import { KindChange } from '../src/models/kind-change';
import { LapListModel } from '../src/models/lap-list';
import {
  createExercise, createGroup, deleteExercise, deleteGroup, groupsOf, library, moveGroup, needsUnits, prepareRecord, search,
} from '../src/models/library';
import { LogSheetModel } from '../src/models/log-sheet';
import { changeErgUnit } from '../src/models/record';
import { days, Fixture, keysOf } from './fixture';

const lineOf = (f: Fixture, scope: Scope) => {
  const goal = goalOn(scope, f.store.zones, f.store.distanceUnit);
  return goal && goalLine(goal, f.store.weightUnit).text;
};

describe('log sheet', () => {
  const type = (model: LogSheetModel, text: string) => keysOf(text).forEach(k => model.number.type(k));
  /** At the weight, with the keypad open and blank. */
  const typed = (model: LogSheetModel, weight: string) => {
    if (model.number.stage === 'reps') model.number.advance();
    if (model.number.mode === 'steppers') model.number.tapNumber();
    type(model, weight);
    return model.verdict?.text;
  };
  it('repeats the last lift in Next, Save', async () => {
    const f = await Fixture.make(), bench = f.exercise('Bench');
    f.log(bench, 5, 80, days(9));
    f.log(bench, 8, 62.5, days(2));
    const model = new LogSheetModel(f.store, f.ex(bench), null);
    model.number.advance();
    expect(model.save()).toBe(true);
    expect(f.entries.at(-1)).toMatchObject({ reps: 8, weight: 62.5, machineId: null });
  });
  it('starts cold at 5 reps and a blank weight, and saves nothing', async () => {
    const f = await Fixture.make();
    const model = new LogSheetModel(f.store, f.ex(f.exercise('Bench')), null);
    expect(model.number.reps).toBe(5);
    model.number.advance();
    expect([model.number.mode, model.canSave, model.save()]).toEqual(['keypad', false, false]);
    expect(f.entries).toHaveLength(0);
  });
  it('says how the weight stands against the best', async () => {
    const f = await Fixture.make(), bench = f.exercise('Bench');
    f.log(bench, 5, 55);
    const verdict = (weight: string) => typed(new LogSheetModel(f.store, f.ex(bench), null), weight);
    expect(new LogSheetModel(f.store, f.ex(bench), null).verdict).toBeNull();
    expect(verdict('57.5')).toBe('Beats your 5-rep best by 2.5 kg');
    expect(verdict('55')).toBe('Matches your 5-rep best');
    expect(verdict('50')).toBe('Your 5-rep best is 55 kg');
    const model = new LogSheetModel(f.store, f.ex(bench), null);
    model.number.step(1);
    expect(typed(model, '60')).toBe('First entry at 6 reps');
  });
  it('says when it reaches the goal, and only while it is open', async () => {
    const f = await Fixture.make(), bench = f.exercise('Bench');
    f.log(bench, 5, 100, days(2));
    f.goal(bench, { goalReps: 5, goalWeight: 140 });
    const model = new LogSheetModel(f.store, f.ex(bench), null);
    expect(typed(model, '140')).toBe('Reaches your goal of 140 × 5');
    model.number.step(-1);
    expect(model.verdict?.text).toBe('Beats your 5-rep best by 37.5 kg');
    f.log(bench, 5, 140, days(1));
    expect(typed(new LogSheetModel(f.store, f.ex(bench), null), '145')).toBe('Beats your 5-rep best by 5 kg');
    const reaching = f.entries.find(e => e.weight === 140)!;
    const editing = new LogSheetModel(f.store, f.ex(bench), null, reaching);
    editing.number.advance();
    expect(editing.verdict?.kind).toBe('goal');
  });
  it('takes a typed zero as bodyweight, and starts there from then on', async () => {
    const f = await Fixture.make(), pullUp = f.exercise('Pull-up');
    const first = new LogSheetModel(f.store, f.ex(pullUp), null);
    first.number.reps = 12;
    expect([typed(first, ''), first.canSave]).toEqual(['First entry at 12 reps', false]);
    expect([typed(first, '0'), first.canSave, first.save()]).toEqual(['First entry at 12 reps', true, true]);
    expect(f.entries[0]).toMatchObject({ reps: 12, weight: 0 });
    const next = (reps: number) => {
      const model = new LogSheetModel(f.store, f.ex(pullUp), null);
      model.number.reps = reps;
      model.number.advance();
      return model;
    };
    expect([next(12).number.mode, next(12).number.weight, next(12).canSave]).toEqual(['steppers', 0, true]);
    expect([14, 13, 12, 10].map(reps => next(reps).verdict?.text)).toEqual(
      ['Beats your best by 2 reps', 'Beats your best by 1 rep', 'Matches your best', 'Your best is 12 reps']);
    const loaded = next(8);
    loaded.number.step(1);
    expect(loaded.verdict?.text).toBe('Beats your 8-rep best by 2.5 kg');
    loaded.save();
    const back = next(10);
    keysOf('0').forEach(k => back.number.type(k));
    expect(back.verdict?.text).toBe('Matches your 10-rep best');
    keysOf('⌫').forEach(k => back.number.type(k));
    expect(back.verdict?.text).toBe('Your 10-rep best is bodyweight');
  });
  it('quotes a sibling where a machine is new, and seeds nothing from it', async () => {
    const f = await Fixture.make(), press = f.exercise('Leg Press', 'gymBound'), gym = f.gym('Fitness X');
    const here = f.machine(press, gym, 'By the window'), sibling = f.machine(press, gym, null, 'Hammer Strength');
    f.log(sibling, 5, 55, days(2));
    const model = new LogSheetModel(f.store, f.ex(press), f.m(here));
    model.number.advance();
    expect(model.verdict).toMatchObject({ kind: 'hint', text: 'No history here — 55 kg × 5 on Hammer Strength' });
    expect(model.number.weight).toBeNull();
    model.select(f.m(sibling));
    expect([model.verdict?.text, model.number.weight]).toEqual(['Matches your 5-rep best', 55]);
    expect(f.store.currentGym?.name).toBe('Fitness X');
  });
  it('needs a machine on a gym-bound exercise, and reuses one of the same name', async () => {
    const f = await Fixture.make(), press = f.exercise('Leg Press', 'gymBound'), gym = f.gym('Fitness X');
    const model = new LogSheetModel(f.store, f.ex(press), null);
    typed(model, '80');
    expect([model.caption.text, model.canSave]).toEqual(['No machine', false]);
    model.createMachine(f.g(gym), ' Cybex ');
    expect(model.caption.text).toBe('Cybex · Fitness X');
    typed(model, '80');
    expect(model.save()).toBe(true);
    expect(f.entries[0].machine?.label).toBe('Cybex');
  });
  it('brings an archived gym back when something is logged there', async () => {
    const f = await Fixture.make(), press = f.exercise('Leg Press', 'gymBound'), gym = f.gym('Old Barn', true);
    const machine = f.machine(press, gym, 'Cybex');
    const model = new LogSheetModel(f.store, f.ex(press), f.m(machine));
    typed(model, '80');
    model.save();
    expect([f.g(gym).isArchived, f.store.currentGym?.id]).toEqual([false, gym]);
  });
});

describe('lap list', () => {
  const type = (model: LapListModel, text: string) => keysOf(text).forEach(k => model.type(k));
  const drawn = (model: LapListModel) => model.rows.map((_, row) => model.columns.map(field => model.text({ row, field })).join(' | '));
  const open = async (unit: 'speed' | 'watts' | 'split' | 'level' = 'speed', seed?: object) => {
    const f = await Fixture.make(), erg = f.erg('Erg', unit, 'freeWeight');
    f.zones(117, 140, 158, 170);
    if (seed) f.interval(erg, { date: days(3), ...seed });
    return { f, erg, model: new LapListModel(f.store, f.ex(erg), null) };
  };
  const watts = { duration: 600, intensity: 210, averageHeartRate: 152, peakHeartRate: 160 };
  it('seeds from the last interval, and is blank before one', async () => {
    expect(drawn((await open('speed', { incline: 1.5 })).model)).toEqual(['6:00 | 15.0 | 1.5 | 164 | 170']);
    expect(drawn((await open('split')).model)).toEqual([' |  |  | ']);
  });
  it('seeds a new row from the one above', async () => {
    const { model } = await open('speed', { incline: 1 });
    type(model, '300');
    model.next();
    type(model, '16.0');
    model.addRow();
    expect(drawn(model)).toEqual(['3:00 | 16.0 | 1 | 164 | 170', '3:00 | 16.0 | 1 | 164 | 170']);
    expect(model.focus).toEqual({ row: 1, field: 'duration' });
  });
  it('replaces a seed by typing, and gives it back when nothing is typed', async () => {
    const { model } = await open('watts', watts);
    model.select({ row: 0, field: 'intensity' });
    type(model, '250');
    model.next();
    type(model, '⌫');
    model.next();
    expect(drawn(model)).toEqual(['10:00 | 250 | 152 | 160']);
  });
  it('fills times from the right and splits with a tenth', async () => {
    const { model } = await open('split');
    const time = () => model.text({ row: 0, field: 'duration' }), split = () => model.text({ row: 0, field: 'intensity' });
    const seen = [...'600'].map(k => { type(model, k); return time(); });
    expect(seen).toEqual(['0:06', '0:60', '6:00']);
    model.select({ row: 0, field: 'duration' });
    model.select({ row: 0, field: 'intensity' });
    type(model, '147.5');
    expect(split()).toBe('1:47.5');
    model.next();
    expect(split()).toBe('1:47.5');
    expect(time()).toBe('6:00');
  });
  it('writes an hour as an hour', async () => {
    const { model } = await open('watts');
    type(model, '10000');
    model.next();
    expect(model.text({ row: 0, field: 'duration' })).toBe('1:00:00');
  });
  it('moves on when a value can take no more', async () => {
    const { model } = await open('speed');
    model.select({ row: 0, field: 'intensity' });
    type(model, '15.0');
    expect(model.focus.field).toBe('incline');
    type(model, '1.3');
    expect(model.text({ row: 0, field: 'incline' })).toBe('1.');
    model.next();
    type(model, '95');
    expect(model.focus.field).toBe('peakHeartRate');
    type(model, '170');
    expect(model.focus.field).toBe('peakHeartRate');
  });
  it('flags a peak below the average and rates out of range', async () => {
    const { model } = await open('watts', watts);
    model.select({ row: 0, field: 'peakHeartRate' });
    type(model, '1');
    expect(model.line?.isProblem).toBe(false);
    type(model, '48');
    expect(model.line).toMatchObject({ isProblem: true, text: "Peak can't be below the average" });
    expect([model.isFlagged({ row: 0, field: 'averageHeartRate' }), model.isFlagged({ row: 0, field: 'intensity' }), model.canSave]).toEqual([true, false, false]);
    model.select({ row: 0, field: 'peakHeartRate' });
    type(model, '240');
    expect(model.line?.text).toBe('Heart rates are 40–230 bpm');
  });
  it('names the zone of the row in hand', async () => {
    const { model } = await open('watts', { ...watts, averageHeartRate: 164, peakHeartRate: 180 });
    expect(model.line?.text).toBe('Z4 · 158–169 bpm');
    model.select({ row: 0, field: 'averageHeartRate' });
    type(model, '110');
    expect(model.line?.text).toBe('Z1 · below 117 bpm');
  });
  it('deletes rows down to the last, and asks before it is thrown away', async () => {
    const { model } = await open('watts', watts);
    expect([model.canDeleteRows, model.isTouched]).toEqual([false, false]);
    model.addRow();
    type(model, '300');
    model.addRow();
    type(model, '200');
    expect([model.saveTitle, model.discardQuestion]).toEqual(['Save 3', 'Discard 3 entries?']);
    model.deleteRow(1);
    expect(drawn(model)).toEqual(['10:00 | 210 | 152 | 160', '2:00 | 210 | 152 | 160']);
    expect(model.focus.row).toBe(1);
    model.deleteRow(1);
    model.deleteRow(0);
    expect([model.rows.length, model.isTouched, model.discardButton]).toEqual([1, true, 'Discard Entry']);
  });
  it('saves a block as one entry a row, in the order done', async () => {
    const { f, erg, model } = await open('speed', { intensity: 14.5, incline: 1 });
    type(model, '602');
    model.addRow();
    type(model, '300');
    model.next();
    type(model, '16.00');
    expect(model.save()).toBe(true);
    expect(f.entries.slice(1).map(e => [e.duration, e.intensity, e.incline])).toEqual([[362, 14.5, 1], [180, 16, 0]]);
    expect(drawn(new LapListModel(f.store, f.ex(erg), null))[0]).toBe('3:00 | 16.0 | 0 | 164 | 170');
  });
  it('edits one entry in place', async () => {
    const { f, erg } = await open('watts', watts);
    const model = new LapListModel(f.store, f.ex(erg), null, f.entries[0]);
    expect([model.title, model.canAddRows, model.isTouched, model.discardQuestion]).toEqual(['3 days ago', false, false, 'Discard changes?']);
    model.select({ row: 0, field: 'intensity' });
    type(model, '220');
    expect(model.isTouched).toBe(true);
    model.save();
    expect(f.entries.map(e => e.intensity)).toEqual([220]);
  });
});

describe('erg reading', () => {
  const read = (f: Fixture, erg: string, wanted: Partial<Selection> | null = null) => {
    const make = (s: Selection | null) => new ErgReading(f.ex(erg).entries, f.store.zones, f.ex(erg).unit!, f.store.distanceUnit, s);
    return wanted ? make({ ...make(null).selection!, ...wanted }) : make(null);
  };
  const treadmill = async () => {
    const f = await Fixture.make();
    f.zones(117, 140, 158, 170);
    return { f, erg: f.erg('Treadmill', 'speed', 'freeWeight') };
  };
  it('opens on the last interval', async () => {
    const { f, erg } = await treadmill();
    f.interval(erg, { duration: 600, intensity: 12, averageHeartRate: 150, date: days(3) });
    f.interval(erg, { incline: 1, date: days(1) });
    f.interval(erg, { averageHeartRate: 0 });
    const reading = read(f, erg);
    expect(reading.selection).toEqual({ zone: 4, duration: 360, incline: 1 });
    expect(reading.readout).toMatchObject({ intensity: '15.0 km/h', pace: '4:00 /km', aside: '6:00 in Z4', heartRate: '164 bpm', entryCount: 1 });
    expect(reading.inclines).toEqual([0, 1]);
    expect([1, 2, 3, 4, 5].filter(z => reading.hasLine(z))).toEqual([4]);
    expect(read(f, erg, { incline: 0 }).hasLine(3)).toBe(true);
  });
  it('snaps to a duration done, the shorter of two as near', async () => {
    const f = await Fixture.make(), erg = f.erg('Rower', 'watts', 'freeWeight');
    f.zones(117, 140, 158, 170);
    for (const [duration, intensity] of [[180, 280], [360, 260], [600, 240]]) f.interval(erg, { duration, intensity });
    expect([500, 270].map(duration => read(f, erg, { duration }).selection!.duration)).toEqual([600, 180]);
  });
  it('quotes the neighbours of a zone with nothing in it', async () => {
    const { f, erg } = await treadmill();
    f.interval(erg, { duration: 180, intensity: 16.5, averageHeartRate: 175, date: days(3) });
    f.interval(erg, { duration: 600, intensity: 11, averageHeartRate: 130, date: days(2) });
    f.interval(erg, { duration: 600, intensity: 13.5, averageHeartRate: 150, date: days(1) });
    const none = read(f, erg, { zone: 4 }).noLine('erg')!;
    expect([none.title, none.detail]).toEqual(['No Z4 on this erg yet.', '158–169 bpm']);
    expect(none.quotes.map(q => `Z${q.zone} ${q.clause}`)).toEqual(['Z5 3:00 at 16.5 km/h — too hard', 'Z3 10:00 at 13.5 km/h — too easy']);
    expect(read(f, erg).noLine('erg')).toBeNull();
  });
  it('counts what is over 20:00', async () => {
    const { f, erg } = await treadmill();
    f.interval(erg, { duration: 1500, date: days(2) });
    f.interval(erg, { duration: 3600, date: days(1) });
    const reading = read(f, erg);
    expect([reading.overTheAxis?.text, reading.readout]).toEqual(['2 entries over 20:00', null]);
    expect(reading.history('overTheAxis').rows.map(e => e.duration)).toEqual([3600, 1500]);
    expect(reading.historyTitle('overTheAxis').text).toBe('Over 20:00 in Z4 · 0 %');
  });
  it('sets apart the entries the window let go of', async () => {
    const { f, erg } = await treadmill();
    for (let ago = 0; ago < 12; ago++) f.interval(erg, { date: days(ago) });
    const { rows, older } = read(f, erg).history('point');
    expect([rows.length, older.length]).toEqual([10, 2]);
  });
  it('reads nothing without zones', async () => {
    const f = await Fixture.make(), erg = f.erg('Treadmill', 'speed', 'freeWeight');
    f.interval(erg);
    expect(read(f, erg)).toMatchObject({ isEmpty: false, selection: null, readout: null });
  });
});

describe('hints', () => {
  it('quotes the last used sibling, or nothing', async () => {
    const f = await Fixture.make(), press = f.exercise('Leg Press', 'gymBound'), gym = f.gym('Fitness X');
    const here = f.machine(press, gym, 'By the window'), old = f.machine(press, gym, 'Cybex'), recent = f.machine(press, gym, 'Hammer Strength');
    f.log(old, 5, 200, days(30));
    f.log(recent, 5, 55, days(3));
    const hint = () => machineHint(f.ex(press), f.m(here), 'kg');
    expect(emptyStateLine(hint()!)).toBe('No entries here — 55 kg × 5 on Hammer Strength');
    expect(spokenEmptyStateLine(hint()!)).toBe('No entries here. 55 kilograms for 5 reps on Hammer Strength');
    const bare = f.machine(press, gym, 'Bar');
    f.log(bare, 24, 0, days(2));
    expect(emptyStateLine(hint()!)).toBe('No entries here — 24 reps on Bar');
    const light = f.machine(press, gym, 'Green');
    f.log(light, 3, 100, days(1));
    expect(hint()).toBeNull();
    f.log(here, 3, 80);
    expect(hint()).toBeNull();
  });
  it('prefers the same model at another gym', async () => {
    const f = await Fixture.make(), erg = f.erg('Treadmill');
    f.zones(117, 140, 158, 170);
    const here = f.machine(erg, f.gym('McFit'), 'Technogym Run');
    f.interval(f.machine(erg, f.gym('Urban Gym'), 'technogym run'), { incline: 1, date: days(10) });
    f.interval(f.machine(erg, f.gym('FitX'), 'Matrix T7'), { duration: 600, intensity: 13, averageHeartRate: 150, date: days(1) });
    const hint = ergHint(f.ex(erg), f.m(here), f.store.zones, 'km')!;
    expect(emptyStateLine(hint)).toBe('No entries here — 6:00 in Z4 at 15.0 km/h · 1 % on technogym run · Urban Gym');
    expect(spokenEmptyStateLine(hint)).toBe('No entries here. 6 minutes in zone 4 at 15.0 kilometres per hour, 1 percent incline, on technogym run at Urban Gym');
  });
});

describe('goal sheets', () => {
  it('measures a weight against the best', async () => {
    const f = await Fixture.make(), bench = f.exercise('Bench');
    f.log(bench, 5, 100);
    const line = (reps: number, weight: string) => {
      const sheet = new GoalSheetModel(f.store, f.ex(bench), reps);
      sheet.number.advance();
      keysOf(weight).forEach(k => sheet.number.type(k));
      return sheet.line?.text ?? null;
    };
    expect([line(5, '140'), line(5, '100'), line(8, '90'), line(5, '')]).toEqual(
      ['40 kg above your 5-rep best', 'Already reached — your 5-rep best is 100 kg', 'First goal at 8 reps', null]);
  });
  it('sets a rep count where nothing was ever loaded', async () => {
    const f = await Fixture.make(), pullUp = f.exercise('Pull-up');
    f.log(pullUp, 16, 0);
    const sheet = new GoalSheetModel(f.store, f.ex(pullUp), 5);
    sheet.number.step(1);
    sheet.number.advance();
    expect([sheet.number.reps, sheet.line?.text, sheet.canSet]).toEqual([17, '1 rep above your best', true]);
    sheet.number.reps = 16;
    expect(sheet.line).toMatchObject({ text: 'Already reached — your best is 16 reps', isReached: true });
    sheet.number.reps = 20;
    sheet.set();
    expect(lineOf(f, f.ex(pullUp))).toBe('Goal 20 reps · 4 reps to go');
    f.log(pullUp, 20, 0);
    expect(lineOf(f, f.ex(pullUp))).toBe('Goal 20 reps · reached');
  });
  it('names a point on an erg', async () => {
    const f = await Fixture.make(), erg = f.erg('Treadmill', 'speed', 'freeWeight');
    f.zones(117, 140, 158, 170);
    f.interval(erg, { intensity: 15.1 });
    const sheet = new EnduranceGoalSheetModel(f.store, f.ex(erg), f.store.zones!, { zone: 4, duration: 360, incline: 0 });
    expect([sheet.focus, sheet.line, sheet.canSet]).toEqual(['intensity', null, false]);
    keysOf('15.5').forEach(k => sheet.type(k));
    expect(sheet.line?.text).toBe('0.4 km/h above your 6:00 in Z4');
    sheet.zone = 5;
    expect(sheet.line?.text).toBe('Not held yet — 6:00 in Z5 · 0 %');
    sheet.zone = 4;
    sheet.set();
    expect(lineOf(f, f.ex(erg))).toBe('Goal 15.5 km/h · 6:00 in Z4 · 0 % · 0.4 km/h to go');
  });
  it('clears goals when the unit changes, and says so', async () => {
    const f = await Fixture.make(), erg = f.erg('Bike', 'watts'), gym = f.gym('X');
    for (const [label, intensity, ago] of [['a', 300, 5], ['b', 260, 1]] as const) {
      f.goal(f.machine(erg, gym, label), { goalZone: 3, goalDuration: 600, goalIntensity: intensity, goalSetAt: days(ago) });
    }
    expect(changeErgUnit(f.store, f.ex(erg), 'level')).toBe('Your goal of 260 W · 10:00 in Z3 and 1 other goal are cleared.');
    expect(f.ex(erg).machines.map(m => m.goalZone)).toEqual([null, null]);
  });
});

describe('merging machines', () => {
  const two = async () => {
    const f = await Fixture.make(), press = f.exercise('Leg Press', 'gymBound'), gym = f.gym('Fitness X');
    return { f, press, gym, loser: f.machine(press, gym), sibling: f.machine(press, gym, 'Hammer Strength') };
  };
  it('offers only siblings at the same gym', async () => {
    const { f, press, loser } = await two();
    f.machine(press, f.gym('Old Barn'), 'Far');
    f.machine(f.exercise('Chest Press', 'gymBound'), f.m(loser).gym!.id, 'Other');
    expect(mergeTargets(f.m(loser)).map(m => m.label)).toEqual(['Hammer Strength']);
  });
  it('moves every entry, keeps the later goal and says so first', async () => {
    const { f, loser, sibling } = await two();
    for (let i = 0; i < 8; i++) f.log(loser, 5, 100, days(i + 1));
    f.log(sibling, 5, 110, days(1));
    f.goal(loser, { goalReps: 5, goalWeight: 140, goalSetAt: days(2) });
    f.goal(sibling, { goalReps: 3, goalWeight: 150, goalSetAt: days(9) });
    const merge = new MachineMerge(f.m(loser), f.m(sibling), 'km');
    expect(merge.question).toBe('Move 8 entries to Hammer Strength and delete Unlabelled? Your goal of 140 × 5 is kept; 1 other goal is cleared.');
    expect(merge.detail).toBe('Hammer Strength holds 9 entries afterwards. This cannot be undone.');
    merge.merge(f.store);
    expect(f.m(loser)).toBeUndefined();
    expect(f.m(sibling)).toMatchObject({ goalReps: 5, goalWeight: 140 });
    expect(f.m(sibling).entries).toHaveLength(9);
  });
  it('says what an empty loser means', async () => {
    const { f, loser, sibling } = await two();
    f.log(sibling, 5, 100);
    const said = () => new MachineMerge(f.m(loser), f.m(sibling), 'km');
    expect(said().question).toBe('Delete Unlabelled?');
    expect(said().detail).toBe('Unlabelled holds no entries. Hammer Strength keeps its 1 entry. This cannot be undone.');
    f.goal(loser, { goalReps: 5, goalWeight: 140 });
    expect(said().question).toBe('Move your goal of 140 × 5 to Hammer Strength and delete Unlabelled?');
  });
  it('catches an entry that still names the machine merged away', async () => {
    const { f, press, loser, sibling } = await two();
    new MachineMerge(f.m(loser), f.m(sibling), 'km').merge(f.store);
    const late = f.log(press, 5, 100);
    f.store.write(w => w.patch('entry', late, { machineId: loser }));
    expect(f.e(late).machine?.id).toBe(sibling);
  });
});

describe('changing kind', () => {
  it('puts everything on one machine, and back into one pool', async () => {
    const f = await Fixture.make(), bench = f.exercise('Bench Press'), gym = f.gym('Fitness X');
    f.log(bench, 5, 100);
    f.log(bench, 8, 90);
    f.goal(bench, { goalReps: 5, goalWeight: 140 });
    const change = new KindChange(f.ex(bench), 'km');
    expect([change.needsAMachine, change.prompt]).toEqual([true, 'Which machine are these entries on?']);
    expect(change.promptDetail).toBe('Bench Press becomes gym-bound, and all 2 entries and your goal of 140 × 5 move to the machine you pick.');
    change.confirm(f.store);
    expect(f.ex(bench).kind).toBe('freeWeight');
    const machine = change.placeAt(f.store, f.g(gym), 'Hammer Strength');
    expect([f.m(machine).entries.length, lineOf(f, f.m(machine)), f.ex(bench).goalReps]).toEqual([2, 'Goal 140 × 5 · 40 kg to go', null]);
    // Logged on another device that had not heard of the change.
    f.log(bench, 5, 110);
    expect(f.m(machine).entries).toHaveLength(3);

    const back = new KindChange(f.ex(bench), 'km');
    expect(back.question).toBe("Bench Press has entries on one machine. They'll become the exercise's own curve.");
    expect(back.detail).toBe('Every entry is kept. 1 machine is deleted, and this cannot be undone.');
    back.confirm(f.store);
    expect([f.ex(bench).machines.length, f.ex(bench).entries.length, f.entries.every(e => e.machine === null)]).toEqual([0, 3, true]);
    expect(lineOf(f, f.ex(bench))).toBe('Goal 140 × 5 · 30 kg to go');
  });
  it('speaks of an erg in its own words', async () => {
    const f = await Fixture.make(), erg = f.erg('Treadmill'), gym = f.gym('FitX');
    f.machine(erg, gym, 'Never used');
    expect(new KindChange(f.ex(erg), 'km')).toMatchObject({
      question: 'Make Treadmill transferable?', confirmButton: 'Make transferable',
      detail: 'Nothing is logged on 1 machine. It is deleted, and this cannot be undone.',
    });
    for (const label of ['a', 'b', 'c']) f.interval(f.machine(erg, gym, label));
    expect(new KindChange(f.ex(erg), 'km').question).toBe("Treadmill has entries on 3 machines. They'll be read as one.");
    const rower = f.erg('Rower', 'split', 'freeWeight');
    f.interval(rower);
    expect(new KindChange(f.ex(rower), 'km').promptDetail).toBe('Rower becomes gym-bound, and 1 entry moves to the machine you pick.');
  });
});

describe('gyms', () => {
  it('are ordered by use, the current one first', async () => {
    const f = await Fixture.make(), press = f.exercise('Leg Press', 'gymBound');
    const [a, b, c] = ['A', 'B', 'C'].map(n => f.gym(n));
    f.log(f.machine(press, b), 5, 100, days(5));
    f.log(f.machine(press, c), 5, 100, days(1));
    const names = (id?: string) => gymsByRecency([...f.store.graph.gyms.values()], id ?? null).map(g => g.name);
    expect(names()).toEqual(['C', 'B', 'A']);
    expect(names(a)).toEqual(['A', 'C', 'B']);
    expect(openingMachine(f.ex(press).machines, b)?.gym?.name).toBe('B');
    expect(openingMachine(f.ex(press).machines, a)?.gym?.name).toBe('C');
  });
  it('are archived with their machines, or deleted when empty', async () => {
    const f = await Fixture.make(), gym = createGym(f.store, ' Fitness X ')!;
    f.store.selectGym(gym);
    f.machine(f.exercise('Leg Press', 'gymBound'), gym);
    expect([createGym(f.store, '  '), nearGym(f.store, 'fitness-x')?.id, canDeleteGym(f.g(gym))]).toEqual([null, gym, false]);
    deleteGym(f.store, f.g(gym));
    archiveGym(f.store, f.g(gym));
    expect([managedGyms(f.store).archived.length, f.store.currentGym]).toEqual([1, null]);
  });
  it('group a machine menu, archived gyms last', async () => {
    const f = await Fixture.make(), press = f.exercise('Leg Press', 'gymBound');
    const here = f.gym('Here'), far = f.gym('Far'), old = f.gym('Old', true);
    f.machine(press, old, 'x'); f.machine(press, null, 'y'); f.log(f.machine(press, far, 'z'), 5, 100);
    expect(machineMenu(f.ex(press).machines, here, [f.g(here)]).map(s => [s.title, s.machines.length])).toEqual(
      [['Here', 0], ['Far', 1], ['No gym', 1], ['Archived', 1]]);
  });
  it('spot the same model spelled twice, on ergs only', async () => {
    const f = await Fixture.make(), erg = f.erg('Treadmill'), here = f.gym('McFit'), far = f.gym('Urban Gym');
    const run = f.machine(erg, far, 'Technogym Run');
    const match = matchOnCreate('Technogym Rum', f.ex(erg), f.g(here))!;
    expect(matchWarning(match)).toBe('You have a Technogym Run at Urban Gym — same model?');
    expect(matchOnCreate('Technogym Run', f.ex(erg), f.g(here))).toBeNull();
    const other = f.machine(erg, here, 'Matrix');
    expect(matchOnRename(f.m(other), 'technogym run')?.existing.id).toBe(run);
    expect(matchOnMove(f.m(other), f.g(far))).toBeNull();
    const twin = f.machine(erg, here, 'Technogym Run');
    expect(matchOnMove(f.m(twin), f.g(far))?.existing.id).toBe(run);
  });
});

describe('library', () => {
  it('files tiles by group and recency, and resumes the last', async () => {
    const f = await Fixture.make();
    prepareRecord(f.store);
    const [compound, legs] = groupsOf(f.store, 'strength');
    const bench = createExercise(f.store, { name: 'Bench Press', kind: 'freeWeight', groupId: compound.id, gym: null, manufacturer: '' })!;
    const row = f.exercise('Row', 'freeWeight', compound.id), squat = f.exercise('Squat', 'freeWeight', legs.id);
    f.exercise('Curl');
    f.log(row, 8, 60, days(1));
    f.log(bench, 8, 52.5);
    f.goal(bench, { goalReps: 8, goalWeight: 105 });
    const { sections, resume, tiles } = library(f.store, 'strength');
    expect(sections.map(s => [s.title, s.tiles.map(t => t.exercise.name)])).toEqual(
      [['Compound', ['Bench Press', 'Row']], ['Legs', ['Squat']], ['Ungrouped', ['Curl']]]);
    expect(sections[0].spokenHeader).toBe('Compound, 2 exercises');
    expect(sections[0].tiles[0].subtitle).toEqual({ done: '8 × 52.5 kg', day: 'today', spoken: '8 reps at 52.5 kilograms, today' });
    expect(resume).toMatchObject({ text: '8 × 52.5 kg · today', ring: { progress: 0.5 } });
    expect(search(tiles, ' béNCH ').map(t => t.exercise.name)).toEqual(['Bench Press']);
    deleteGroup(f.store, f.ex(squat).group!);
    expect(f.ex(squat).group).toBeNull();
    deleteExercise(f.store, f.ex(bench));
    expect(f.entries).toHaveLength(1);
  });
  it('says an interval whole on the resume card', async () => {
    const f = await Fixture.make();
    f.interval(f.erg('Treadmill'), { incline: 1, averageHeartRate: 168, peakHeartRate: 174 });
    const { resume, tiles } = library(f.store, 'endurance');
    expect(resume?.text).toBe('6:00 at 15.0 km/h (4:00 /km) · 1 % · 168/174 bpm · today');
    expect(resume?.spoken).toBe('6 minutes at 15.0 kilometres per hour, pace 4 minutes per kilometre, 1 percent incline, average 168, peak 174 beats per minute, today');
    expect(tiles[0].subtitle?.done).toBe('6:00 at 15.0 km/h · 1 %');
    expect(library(f.store, 'strength').resume).toBeNull();
  });
  it('suggests groups once, and asks for units only when new', async () => {
    const f = await Fixture.make();
    expect(needsUnits(f.store)).toBe(true);
    prepareRecord(f.store);
    for (const group of groupsOf(f.store, 'endurance')) deleteGroup(f.store, group);
    prepareRecord(f.store);
    expect([groupsOf(f.store, 'strength').length, groupsOf(f.store, 'endurance').length]).toEqual([5, 0]);
    f.exercise('Squat');
    expect(needsUnits(f.store)).toBe(false);
  });
  it('reorders groups', async () => {
    const f = await Fixture.make();
    for (const name of ['a', 'b', 'c']) createGroup(f.store, 'strength', name);
    moveGroup(f.store, 'strength', 0, 2);
    expect(groupsOf(f.store, 'strength').map(g => g.name)).toEqual(['b', 'c', 'a']);
  });
});

test('everything is still there after reopening', async () => {
  const f = await Fixture.make(), bench = f.exercise('Bench');
  f.log(bench, 5, 100);
  f.store.selectGym(f.gym('Fitness X'));
  const again = await f.reopened();
  expect(again.graph.exercises.get(bench)?.entries).toHaveLength(1);
  expect(again.currentGym?.name).toBe('Fitness X');
});
