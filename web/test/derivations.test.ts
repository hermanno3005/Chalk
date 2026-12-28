import { describe, expect, it, test } from 'vitest';
import { backupDate, dayStart, fromMillis, parseBackupDate, relativeDay, shortDate } from '../src/domain/dates';
import { spokenCell } from '../src/domain/endurance-text';
import { enduranceGoal, goalLine, strengthGoal } from '../src/domain/goals';
import { looksAlike } from '../src/domain/name-match';
import { repMaxCurve } from '../src/domain/rep-max-curve';
import { entryRow, noGoal, type EntryRow, type ErgUnit } from '../src/domain/rows';
import { count, listed, useLocale, weightText } from '../src/domain/text';
import { TwoStageNumber } from '../src/domain/two-stage-number';
import { convertSpeed, convertWeight } from '../src/domain/units';
import { zoneLine, zoneLines } from '../src/domain/zone-line';
import { spokenZoneRange, zoneRange, zonesFrom } from '../src/domain/zones';
import { days, keysOf } from './fixture';

const noon = fromMillis(Date.UTC(2023, 10, 15, 11));
const at = (day: number, minute = 0) => noon + day * 86_400 + minute * 60;
const lift = (reps: number, weight: number, date = noon) => entryRow({ exerciseId: 'E', reps, weight, date });
const run = (duration: number, intensity: number, averageHeartRate: number, more: Partial<EntryRow> = {}) =>
  entryRow({ exerciseId: 'E', duration, intensity, averageHeartRate, peakHeartRate: averageHeartRate + 5, date: noon, ...more });
const zones = zonesFrom([120, 140, 158, 170])!;
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('rep-max curve', () => {
  const best = (...entries: EntryRow[]) => repMaxCurve(entries).best;
  it('floors every rep count at or below an entry, and none above', () =>
    expect([...best(lift(5, 55))].sort(([a], [b]) => a - b)).toEqual([1, 2, 3, 4, 5].map(n => [n, 55])));
  it('floors all twelve from an entry above twelve reps', () => {
    const curve = repMaxCurve([lift(25, 30)]);
    expect([...curve.best.keys()].sort((a, b) => a - b)).toEqual(range(1, 12));
    expect(curve.entriesBehind.get(12)).toBe(1);
  });
  it('is never displaced by a lighter, higher-rep entry', () => {
    const curve = best(lift(3, 100), lift(10, 70));
    expect([1, 3, 4, 10, 11].map(n => curve.get(n))).toEqual([100, 100, 70, 70, undefined]);
  });
  it('counts the entries behind a cell from its rep count up, and none without reps', () => {
    const { entriesBehind } = repMaxCurve([lift(3, 100), lift(5, 90), lift(5, 85), lift(0, 100), lift(0, 0)]);
    expect([1, 3, 4, 5].map(n => entriesBehind.get(n))).toEqual([3, 3, 2, 2]);
  });
  it('has no ghost without entries, and one that meets a lone entry', () => {
    expect(repMaxCurve([]).ghost.size).toBe(0);
    expect(repMaxCurve([lift(5, 55)]).ghost.get(5)).toBeCloseTo(55);
  });
  it('has the most reps in place of a curve while everything is at bodyweight', () => {
    expect(repMaxCurve([lift(24, 0), lift(8, 0)])).toMatchObject({ mostReps: 24, entryCount: 2 });
    expect([repMaxCurve([]).mostReps, repMaxCurve([lift(24, 0), lift(8, 10)]).mostReps]).toEqual([null, null]);
  });
  it('steps down to bodyweight, and guesses nothing beside it', () => {
    const { best, ghost } = repMaxCurve([lift(12, 0), lift(5, 20)]);
    expect([1, 5, 6, 12].map(n => best.get(n))).toEqual([20, 20, 0, 0]);
    expect(ghost.size).toBe(0);
  });
});

describe('zone line', () => {
  const line = (entries: EntryRow[], zone = 4, unit: ErgUnit = 'speed', incline = 0) => zoneLine(entries, zones, unit, zone, incline);
  it('puts a heart rate on a boundary in the upper zone', () => {
    expect(line([run(360, 15, 158)]).points).toHaveLength(1);
    expect(line([run(360, 15, 157)]).points).toHaveLength(0);
  });
  it('groups durations exactly as typed', () =>
    expect(line([run(360, 15, 160), run(362, 16, 160)]).points.map(p => p.duration)).toEqual([360, 362]));
  it('lets an eleventh visit push the oldest out', () => {
    const entries = [run(360, 10, 160, { date: at(0) }), ...range(1, 10).map(d => run(360, 15, 160, { date: at(d) }))];
    expect(line(entries).points[0]).toMatchObject({ intensity: 15, entryCount: 10 });
  });
  it('counts five reps in a day as one visit', () => {
    const entries = [
      ...range(0, 9).map(d => run(360, 14, 160, { date: at(d) })),
      ...range(0, 4).map(i => run(360, 15, 160, { date: at(10, i * 8) })),
    ];
    expect(line(entries).points[0].entryCount).toBe(14);
  });
  it('cuts off at the start of the oldest visit it holds', () => {
    const held = line(range(0, 11).map(d => run(360, 15, 160, { date: at(d) })));
    expect(held.cutOffAt(360)).toBe(dayStart(at(2)));
    expect(held.cutOffAt(362)).toBeNull();
  });
  test.each([
    ['speed', [15, 15.1, 15.1], 15.1], ['watts', [200, 201, 201], 201], ['split', [100, 110], 104.5], ['level', [5, 5, 6], 5],
  ] as [ErgUnit, number[], number][])('averages %s in its own step', (unit, values, mean) =>
    expect(line(values.map(v => run(360, v, 160)), 4, unit).points[0].intensity).toBe(mean));
  it('never mixes inclines on a speed erg, and ignores them elsewhere', () => {
    const entries = [run(360, 15, 160, { incline: 1 }), run(360, 16, 160)];
    expect(line(entries, 4, 'speed', 1).points.map(p => p.intensity)).toEqual([15]);
    expect(line(entries, 4, 'watts').points.map(p => p.entryCount)).toEqual([2]);
  });
  it('keeps what is over 20:00 off the line but within reach', () => {
    const held = line([run(1200, 13, 160, { date: at(0) }), run(1500, 12, 160, { date: at(1) }), run(1500, 13, 160, { date: at(2) })]);
    expect(held.points.map(p => p.duration)).toEqual([1200]);
    expect(held.overTheAxis.map(e => e.intensity)).toEqual([13, 12]);
    expect(held.pointAt(1500)).toMatchObject({ intensity: 12.5, entryCount: 2 });
  });
  it('has nothing to draw without zones', () =>
    expect([...zoneLines([run(360, 15, 160)], null, 'speed', 0).values()].every(l => !l.points.length)).toBe(true));
});

describe('strength goal', () => {
  const setAt = at(10);
  const goal = (entries: EntryRow[], reps = 5, weight = 140) => strengthGoal({ ...noGoal, goalReps: reps, goalWeight: weight, goalSetAt: setAt }, entries)!;
  it('is none while a field is missing', () => expect(strengthGoal({ ...noGoal, goalReps: 5, goalWeight: 140 }, [])).toBeNull());
  it('is reached at its weight, by any higher rep count', () => {
    expect(goal([lift(5, 140, at(11))])).toMatchObject({ isReached: true, gap: 0, progress: 1 });
    expect(goal([lift(5, 95, at(11))], 1, 95).isReached).toBe(true);
    expect(goal([lift(5, 137.5, at(11))])).toMatchObject({ isReached: false, gap: 2.5 });
  });
  it('measures from the best before it was set', () => {
    expect(goal([lift(5, 100, at(9)), lift(5, 130, at(11))]).progress).toBe(0.75);
    expect(goal([lift(5, 70, at(11))]).progress).toBe(0.5);
    expect(goal([lift(5, 100, at(9))]).progress).toBe(0);
  });
  it('counts reps at bodyweight, added weight or not', () => {
    const pullUps = (...entries: EntryRow[]) => goal(entries, 20, 0);
    expect(pullUps()).toMatchObject({ isReached: false, current: null, gap: 20, progress: 0, text: '20 reps' });
    expect(pullUps(lift(12, 0, at(9)), lift(16, 0, at(11)))).toMatchObject({ isReached: false, current: 16, gap: 4, progress: 0.5 });
    expect(pullUps(lift(20, 0))).toMatchObject({ isReached: true, gap: 0, progress: 1 });
    expect(pullUps(lift(21, 5)).isReached).toBe(true);
    expect(goalLine(pullUps(lift(16, 0)), 'kg')).toMatchObject({
      text: 'Goal 20 reps · 4 reps to go', spoken: 'Goal 20 reps at bodyweight, 4 reps to go',
    });
  });
  it('is said and written', () => {
    expect(goalLine(goal([lift(5, 145)]), 'lb').spoken).toBe('Goal 140 pounds for 5 reps, reached');
    expect(goalLine(goal([lift(5, 145)], 3, 160), 'lb').spoken).toBe('Goal 160 pounds for 3 reps, 15 pounds to go');
    expect(goalLine(goal([lift(5, 100)]), 'kg').text).toBe('Goal 140 × 5 · 40 kg to go');
  });
});

describe('endurance goal', () => {
  const setAt = at(10);
  const goal = (unit: ErgUnit, goalIntensity: number, entries: EntryRow[], more = {}, held: typeof zones | null = zones) => enduranceGoal(
    { ...noGoal, goalZone: 4, goalDuration: 360, goalIncline: 0, goalSetAt: setAt, goalIntensity, ...more }, entries, held, unit, 'km',
  );
  const point = (intensity: number, day: number, more = {}) => run(360, intensity, 164, { date: at(day), ...more });
  it('needs an incline on a speed erg only', () => {
    expect(goal('speed', 15.5, [], { goalIncline: null })).toBeNull();
    expect(goal('watts', 260, [], { goalIncline: 2 })!.incline).toBeNull();
  });
  it('is named the same everywhere', () => {
    expect(goal('speed', 15.5, [], { goalIncline: 1 })!.text).toBe('15.5 km/h · 6:00 in Z4 · 1 %');
    expect(goal('level', 12, [], { goalZone: 3, goalDuration: 600 })!.text).toBe('L12 · 10:00 in Z3');
  });
  it('is judged by the mean, in whole steps', () => {
    expect(goal('speed', 15.5, [point(15.6, 11), point(15, 12)])).toMatchObject({ current: 15.3, isReached: false });
    expect(goal('speed', 15.1, range(11, 19).map(d => point(15.1, d)))!.isReached).toBe(true);
  });
  it('reads a lower split as harder', () => {
    expect(goal('split', 105, [point(104.5, 11)])!.isReached).toBe(true);
    expect(goal('split', 105, [point(105.2, 11)])!.isReached).toBe(false);
    expect(goal('split', 105, [point(110, 9), point(106, 11)])!.progress).toBeCloseTo(0.42);
  });
  test.each([
    ['speed', 15.5, 15.1, '0.4 km/h to go'], ['watts', 260, 248, '12 W to go'], ['split', 105, 107, '2 s to go'],
    ['split', 105, 106.5, '1.5 s to go'], ['level', 12, 10, '2 levels to go'], ['level', 12, 11, '1 level to go'],
  ] as [ErgUnit, number, number, string][])('writes the %s gap from %d to %d', (unit, target, held, status) =>
    expect(goalLine(goal(unit, target, [point(held, 11)])!, 'kg').text.endsWith(` · ${status}`)).toBe(true));
  it('counts from the first visit after when there was none before', () => {
    const entries = [run(360, 15, 150, { date: at(9) }), point(14, 11), point(14.4, 11, { date: at(11, 30) }), point(15.4, 12)];
    expect(goal('speed', 15.5, entries)!.progress).toBeCloseTo(4 / 13);
  });
  it('never counts another zone, duration or incline', () => {
    for (const entry of [run(360, 15.5, 150, { date: at(11) }), run(420, 16, 164, { date: at(11) }), point(16, 11, { incline: 1 })]) {
      expect(goal('speed', 15.5, [entry])).toMatchObject({ current: null, isReached: false, gap: null });
    }
    expect(goal('speed', 15.5, [point(16, 11)], {}, null)!.current).toBeNull();
  });
  it('is said in words', () => {
    const held = goal('level', 12, [run(600, 10, 150)], { goalZone: 3, goalDuration: 600 })!;
    expect(goalLine(held, 'kg').spoken).toBe('Goal level 12 for 10 minutes in zone 3, 2 levels to go');
  });
});

describe('two-stage number', () => {
  const at60 = (weight: number | null, unit: 'kg' | 'lb' = 'kg') => {
    const number = new TwoStageNumber(5, weight, unit);
    number.advance();
    return number;
  };
  const type = (number: TwoStageNumber, text: string) => keysOf(text).forEach(k => number.type(k));
  it('goes to the weight and back', () => {
    const number = new TwoStageNumber(8, 62.5, 'kg');
    expect([number.numberText, number.unitText]).toEqual(['8', 'reps']);
    number.advance();
    expect([number.numberText, number.unitText, number.repsLabel, number.mode]).toEqual(['62.5', 'kg', '8 reps', 'steppers']);
    number.backToReps();
    expect(number.stage).toBe('reps');
  });
  it('opens a blank weight on the keypad', () => expect(at60(null).mode).toBe('keypad'));
  it('clamps reps at one', () => {
    const number = new TwoStageNumber(3, null, 'kg');
    for (let i = 0; i < 10; i++) number.step(-1);
    expect(number.reps).toBe(1);
  });
  test.each([
    [60, 'kg', 1, 62.5], [60, 'kg', -1, 57.5], [57, 'kg', 1, 57.5], [57, 'kg', -1, 55], [1, 'kg', -1, 0],
    [220, 'lb', 1, 225], [137, 'lb', 1, 140], [137, 'lb', -1, 135],
  ] as const)('steps %d %s by %d to %d', (from, unit, direction, to) => {
    const number = at60(from, unit);
    number.step(direction);
    expect(number.weight).toBe(to);
  });
  it('gives the number back when the keypad closes untouched', () => {
    const number = at60(62.5);
    number.tapNumber();
    expect(number.weight).toBeNull();
    number.tapNumber();
    expect([number.weight, number.mode]).toEqual([62.5, 'steppers']);
  });
  it('takes what is typed as it is typed', () => {
    const number = at60(null);
    type(number, '62.');
    expect([number.weight, number.numberText]).toEqual([62, '62.']);
    type(number, '5');
    expect(number.weight).toBe(62.5);
    type(number, '⌫⌫⌫⌫⌫');
    expect(number.weight).toBeNull();
    type(number, '.5.');
    expect(number.weight).toBe(0.5);
  });
  it('replaces a lone zero, and stops at six characters', () => {
    const number = at60(null);
    type(number, '07');
    expect(number.numberText).toBe('7');
    type(number, '999999999.');
    expect(number.numberText).toBe('799999');
  });
  it('has no decimal for reps', () => {
    const number = new TwoStageNumber(5, null, 'kg');
    number.tapNumber();
    type(number, '8.5');
    expect(number.reps).toBe(85);
  });
  it('writes the number as the device does', () => {
    useLocale('de-DE');
    expect(at60(62.5).numberText).toBe('62,5');
    const number = at60(null);
    type(number, '62.5');
    expect([number.numberText, number.weight]).toEqual(['62,5', 62.5]);
    useLocale('en-GB');
  });
});

describe('units', () => {
  test.each([[100, 'kg', 'lb', 220], [225, 'lb', 'kg', 102], [61, 'kg', 'lb', 134], [45, 'lb', 'kg', 20.5], [52.5, 'kg', 'lb', 116]] as const)(
    '%d %s is %s', (weight, from, to, out) => expect(convertWeight(weight, from, to)).toBe(out));
  test.each([[12, 'km', 'mi', 7.5], [7.5, 'mi', 'km', 12.1], [9.3, 'km', 'mi', 5.8], [6, 'mi', 'km', 9.7]] as const)(
    '%d %s is %s', (speed, from, to, out) => expect(convertSpeed(speed, from, to)).toBe(out));
  it('brings every half kilogram and every mph tenth home', () => {
    for (const w of range(1, 2000).map(n => n / 2)) expect(convertWeight(convertWeight(w, 'kg', 'lb'), 'lb', 'kg')).toBe(w);
    for (const s of range(1, 400).map(n => n / 10)) expect(convertSpeed(convertSpeed(s, 'mi', 'km'), 'km', 'mi')).toBe(s);
  });
});

describe('words', () => {
  it('writes numbers and lists', () => {
    expect([weightText(60), weightText(57.5), count(1240)]).toEqual(['60', '57.5', '1,240']);
    expect([listed([]), listed(['a']), listed(['a', 'b', 'c'])]).toEqual([null, 'a', 'a, b and c']);
  });
  it('names recent days', () => {
    expect([0, 1, 2, 6].map(n => relativeDay(days(n)))).toEqual(['today', 'yesterday', '2 days ago', '6 days ago']);
    expect(relativeDay(days(-3))).toBe('today');
    const march = fromMillis(Date.UTC(2026, 2, 12, 12));
    expect(relativeDay(march, fromMillis(Date.UTC(2026, 9, 29, 12)))).toBe('12 Mar');
    expect(relativeDay(march, fromMillis(Date.UTC(2027, 1, 1, 12)))).toBe('12 Mar 2026');
    expect(shortDate(march)).toBe('12 Mar 2026');
  });
  it('counts days by the calendar across a clock change', () => {
    // Berlin's clocks went back on 25 October 2026.
    const before = fromMillis(new Date(2026, 9, 24, 23, 30).getTime()), after = fromMillis(new Date(2026, 9, 26, 0, 30).getTime());
    expect(relativeDay(before, after)).toBe('2 days ago');
  });
  it('says zones and cells', () => {
    expect([1, 4, 5].map(z => zoneRange(zones, z))).toEqual(['below 120 bpm', '158–169 bpm', '170+ bpm']);
    expect(spokenZoneRange(zones, 4)).toBe('158 to 169 beats per minute');
    expect(spokenCell(390, 'duration', 'speed', 'mi')).toBe('6 minutes 30 seconds');
    expect(spokenCell(105, 'intensity', 'split', 'mi')).toBe('1 minute 45 seconds per 500 metres');
  });
  it('refuses zones that do not rise', () =>
    expect([[140, 117, 158, 170], [117, 140, 158], [30, 140, 158, 170], null].map(zonesFrom)).toEqual([null, null, null, null]));
  it('keeps a date to the bit', () => {
    for (const date of [814_000_000.123456, 795_009_600, 1.5]) expect(parseBackupDate(backupDate(date))).toBe(date);
  });
});

test.each([
  ['Fitness X', 'fitness-x', true], ['Urban Gym', 'Urban', true], ['McFit', 'McFlt', true], ['FitX', 'FitY', false], ['Café', 'cafe', true], ['', 'x', false],
])('%s and %s look alike: %s', (a, b, alike) => expect(looksAlike(a, b)).toBe(alike));
