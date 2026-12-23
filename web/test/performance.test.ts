import { describe, expect, it, vi } from 'vitest';
import { dayStart, nextDay, now } from '../src/domain/dates';
import { goalOn, type EnduranceGoal } from '../src/domain/goals';
import { buildGraph, type Graph } from '../src/domain/graph';
import { repMaxCurve } from '../src/domain/rep-max-curve';
import { zoneLine } from '../src/domain/zone-line';
import { lastOf } from '../src/models/library';
import { LocalDB, type StoredRow } from '../src/store/db';
import type { Store } from '../src/store/store';
import { days, Fixture } from './fixture';

/** Everything an entry's place in the graph can be told from. */
const told = ({ exercises, machines, entries }: Graph) => ({
  exercises: [...exercises.values()].map(e => [e.id, e.entries.map(x => x.id)]),
  machines: [...machines.values()].map(m => [m.id, m.entries.map(x => x.id)]),
  entries: [...entries.values()].map(e => [e.id, e.reps, e.weight, e.date, e.exercise.id, e.machine?.id ?? null, e.machineId]),
});
const anew = (store: Store) => buildGraph(Object.fromEntries(
  (['group', 'gym', 'exercise', 'machine', 'entry', 'alias'] as const).map(c => [c, store.ids(c).map(id => store.row(c, id)!)]),
) as never);

describe('a write', () => {
  it('leaves the graph as building it anew would, whatever is written', async () => {
    const f = await Fixture.make(), gym = f.gym('X');
    const bench = f.exercise('Bench'), press = f.exercise('Press', 'gymBound');
    const [one, two] = [f.machine(press, gym), f.machine(press, gym, 'Two')];
    let seed = 7;
    const pick = <T>(of: T[]) => of[(seed = (seed * 48271) % 2147483647) % of.length];
    for (let i = 0; i < 300; i++) {
      const ids = f.store.ids('entry');
      void f.store.graph;
      f.store.write(w => {
        for (let k = pick([1, 1, 1, 3]); k > 0; k--) {
          const id = ids.length ? pick(ids) : '';
          const act = ids.length < 5 ? 'log' : pick(['log', 'log', 'edit', 'remove', 'move', 'orphan', 'rename']);
          if (act === 'log') { w.put('entry', { ...f.store.row('entry', id)!, id: `${i}-${k}`, reps: 5, weight: i + 1, date: i, exerciseId: pick([bench, press]), machineId: pick([null, one, two]) }); }
          if (act === 'edit') w.patch('entry', id, { weight: 500 + i });
          if (act === 'remove') w.remove('entry', id);
          if (act === 'move') w.patch('entry', id, { machineId: pick([one, two]) });
          if (act === 'orphan') w.patch('entry', id, { exerciseId: 'GONE' });
          if (act === 'rename') w.patch('exercise', bench, { name: `Bench ${i}` });
        }
      });
      expect(told(f.store.graph)).toEqual(told(anew(f.store)));
    }
  });
  it('keeps what was worked out for every other exercise', async () => {
    const f = await Fixture.make(), bench = f.exercise('Bench'), squat = f.exercise('Squat');
    f.log(bench, 5, 100, days(1));
    f.log(squat, 5, 140, days(1));
    const [curve, other] = [repMaxCurve(f.ex(bench).entries), repMaxCurve(f.ex(squat).entries)];
    const id = f.log(bench, 5, 110);
    expect(repMaxCurve(f.ex(squat).entries)).toBe(other);
    expect(repMaxCurve(f.ex(bench).entries)).not.toBe(curve);
    expect([repMaxCurve(f.ex(bench).entries).best.get(5), lastOf(f.ex(bench))!.weight]).toEqual([110, 110]);
    f.store.write(w => w.remove('entry', id));
    expect([repMaxCurve(f.ex(bench).entries).best.get(5), lastOf(f.ex(bench))!.weight]).toEqual([100, 100]);
  });
});

describe('a sync', () => {
  const watched = async () => {
    const f = await Fixture.make();
    await f.store.reset('one');
    const bench = f.exercise('Bench');
    f.log(bench, 5, 100);
    await f.store.receive(f.store.pending(10), [], 1);
    const heard = vi.fn(), save = vi.spyOn(LocalDB.prototype, 'save');
    f.store.subscribe(heard);
    save.mockClear();
    return { f, bench, heard, save, graph: f.store.graph, revision: f.store.revision };
  };
  it('with nothing in it draws, writes and works out nothing', async () => {
    const { f, heard, save, graph, revision } = await watched();
    await f.store.receive([], [], 1);
    expect([heard.mock.calls.length, save.mock.calls.length, f.store.revision]).toEqual([0, 0, revision]);
    expect(f.store.graph).toBe(graph);
    save.mockRestore();
  });
  it('that only brings back what was sent keeps the receipt, and draws nothing', async () => {
    const { f, bench, heard, save } = await watched();
    f.log(bench, 6, 100);
    heard.mockClear();
    const sent = f.store.pending(10), echo = sent.map(({ pending: _, ...row }) => JSON.parse(JSON.stringify(row)) as StoredRow);
    await f.store.receive(sent, echo, 2);
    expect([f.store.pendingCount, f.store.cursor, heard.mock.calls.length]).toEqual([0, 2, 0]);
    save.mockRestore();
    const again = await f.reopened();
    expect([again.pendingCount, again.cursor, again.graph.entries.size]).toEqual([0, 2, 2]);
  });
  it('still draws what another device changed', async () => {
    const { f, heard, save } = await watched();
    const row = f.store.row('entry', f.entries[0].id)!;
    await f.store.receive([], [{ collection: 'entry', id: row.id, data: { ...row, weight: 120 }, changedAt: Date.now() + 5 }], 2);
    expect([heard.mock.calls.length, f.entries[0].weight]).toEqual([1, 120]);
    save.mockRestore();
  });
});

describe('an endurance goal', () => {
  it('named before it was ever held counts from the first visit on it', async () => {
    const f = await Fixture.make(), rower = f.erg('Rower', 'split', 'freeWeight');
    f.zones(117, 140, 158, 170);
    f.goal(rower, { goalZone: 4, goalDuration: 360, goalIntensity: 100, goalSetAt: days(400) });
    // Hundreds of visits in another zone come first.
    f.store.write(w => {
      for (let d = 399; d > 0; d--) {
        const isHeld = d < 30 && d % 5 === 0;
        w.put('entry', {
          id: `E${d}`, exerciseId: rower, machineId: null, date: days(d), duration: 360, intensity: isHeld ? 110 + d / 5 : 130,
          incline: 0, averageHeartRate: isHeld ? 164 : 130, peakHeartRate: 175, reps: 0, weight: 0,
        });
      }
    });
    const { entries } = f.ex(rower), zones = f.store.zones!;
    const goal = goalOn(f.ex(rower), zones, 'km') as EnduranceGoal;
    const first = Math.min(...entries.filter(e => e.averageHeartRate === 164).map(e => e.date));
    const at = (before: number) => zoneLine(entries.filter(e => e.date < before), zones, 'split', 4, 0).pointAt(360)!.intensity;
    expect(at(nextDay(dayStart(first)))).toBe(115);
    expect(goal.current).toBe(at(now() + 1));
    expect(goal.progress).toBeCloseTo((115 - goal.current!) / (115 - 100), 5);
  });
});
