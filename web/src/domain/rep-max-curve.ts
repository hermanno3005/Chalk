import type { EntryRow, Instant } from './rows';
import { isALift, perList } from './graph';

export const lastRep = 12;
export const repRange = Array.from({ length: lastRep }, (_, i) => i + 1);

/** Epley: guidance only, never a rep-max (SPEC §4). */
const epley = (reps: number) => 1 + reps / 30;

export interface RepMaxCurve {
  /** `best[n] = max(weight) where reps >= n`, absent where nothing reaches n. */
  best: Map<number, number>;
  /** How many entries stand behind each proven rep count. */
  entriesBehind: Map<number, number>;
  entryCount: number;
  /** The strongest entry's estimate, projected back across the axis. */
  ghost: Map<number, number>;
}

export const repMaxCurve = perList((entries: readonly EntryRow[]): RepMaxCurve => {
  const heaviest = new Map<number, number>(), reached = new Map<number, number>();
  let estimate = 0, entryCount = 0;
  for (const entry of entries) {
    if (!isALift(entry)) continue;
    const cell = Math.min(entry.reps, lastRep);
    heaviest.set(cell, Math.max(heaviest.get(cell) ?? 0, entry.weight));
    reached.set(cell, (reached.get(cell) ?? 0) + 1);
    entryCount++;
    estimate = Math.max(estimate, entry.weight * epley(entry.reps));
  }
  const best = new Map<number, number>(), entriesBehind = new Map<number, number>();
  let floor = 0, counted = 0;
  for (let n = lastRep; n >= 1; n--) {
    floor = Math.max(floor, heaviest.get(n) ?? 0);
    counted += reached.get(n) ?? 0;
    if (counted > 0) {
      best.set(n, floor);
      entriesBehind.set(n, counted);
    }
  }
  const ghost = new Map(estimate > 0 ? repRange.map(n => [n, estimate / epley(n)]) : []);
  return { best, entriesBehind, entryCount, ghost };
});

export const entriesAtLeast = <E extends EntryRow>(reps: number, entries: E[]) =>
  entries.filter(e => isALift(e) && e.reps >= reps);

/** Of the entries from before a moment, when one is given. */
export function bestAtLeast(reps: number, entries: EntryRow[], before: Instant = Infinity): number | null {
  let best: number | null = null;
  for (const e of entries) if (e.reps >= reps && e.date < before && isALift(e)) best = Math.max(best ?? 0, e.weight);
  return best;
}
