import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { relativeDay } from '../domain/dates';
import { clock, intensityText, paceText, spokenDuration, spokenIntensity } from '../domain/endurance-text';
import { machineCaption, spokenMachineCaption, type Entry } from '../domain/graph';
import { heartRates, liftText, spokenHeartRates, spokenLift, spokenPaceClause } from '../domain/last-entry';
import { entriesInScope } from '../domain/recency';
import { entriesAtLeast, repMaxCurve } from '../domain/rep-max-curve';
import { plural } from '../domain/text';
import { ErgReading, type Selection } from '../models/erg-reading';
import { LapListModel } from '../models/lap-list';
import { LogSheetModel } from '../models/log-sheet';
import type { Store } from '../store/store';
import { Section, SwipeRow } from './form';
import { LapListSheet, LogSheet } from './log';
import { DoneButton, present, Sheet, useDismiss } from './overlay';
import { useStore } from './session';

const deleting = (store: Store, entry: Entry) =>
  [{ label: 'Delete', icon: 'trash' as const, isDestructive: true, onPick: () => store.write(w => w.remove('entry', entry.id)) }];

const atOnce = 40;
/** Rows drawn as they are scrolled to: a well-kept exercise has hundreds. */
function Rows<T>({ of, row }: { of: T[]; row: (item: T) => ComponentChildren }) {
  const [count, setCount] = useState(atOnce), end = useRef<HTMLDivElement>(null);
  const isMore = count < of.length;
  useLayoutEffect(() => {
    if (!isMore) return;
    const observer = new IntersectionObserver(
      ([{ isIntersecting }]) => { if (isIntersecting) setCount(count + atOnce); },
      { root: end.current!.closest('.form'), rootMargin: '1000px' },
    );
    observer.observe(end.current!);
    return () => observer.disconnect();
  }, [count, isMore]);
  return <>{of.slice(0, count).map(row)}{isMore && <div ref={end} />}</>;
}

/** Every entry behind a rep-max, or behind the most reps at bodyweight, the one that sets it marked. */
export function HistorySheet({ exerciseID, machineID, reps }: { exerciseID: string; machineID: string | null; reps: number }) {
  const store = useStore(), { exercises, machines } = store.graph, { weightUnit } = store;
  const exercise = exercises.get(exerciseID);
  const entries = exercise ? entriesAtLeast(reps, entriesInScope(exercise, machines.get(machineID ?? '') ?? null)) : [];
  entries.sort((a, b) => b.date - a.date);
  // The first to reach the best.
  const by = repMaxCurve(entries).mostReps === null ? 'weight' : 'reps';
  const setter = entries.reduceRight<Entry | null>((best, e) => (!best || e[by] > best[by] ? e : best), null);
  return (
    <Sheet title={reps === 1 ? 'All entries' : `${plural(reps, 'rep')} and above`} trailing={<DoneButton />}>
      {!entries.length && <CloseNow />}
      <div class="form">
        <Section>
          <Rows of={entries} row={entry => {
            const day = relativeDay(entry.date), { machine } = entry, isBest = entry === setter;
            const spoken = [
              spokenLift(entry, weightUnit), day, machine && spokenMachineCaption(machine), isBest && 'sets this best', 'Edits this entry',
            ].filter(Boolean).join(', ');
            return (
              <SwipeRow key={entry.id} name={liftText(entry, weightUnit)} actions={deleting(store, entry)}>
                <button
                  type="button" class="row stacked grow" aria-label={spoken}
                  onClick={() => present(<LogSheet model={new LogSheetModel(store, exercise!, machine, entry)} />)}
                >
                  <span class={`history-line ${isBest ? 'best' : ''}`}>
                    <span>{liftText(entry, weightUnit)}</span>{isBest && <span class="badge">best</span>}<span class="day">{day}</span>
                  </span>
                  {machine && <span class="caption faint">{machineCaption(machine)}</span>}
                </button>
              </SwipeRow>
            );
          }} />
        </Section>
      </div>
    </Sheet>
  );
}
function CloseNow() {
  const dismiss = useDismiss();
  useEffect(dismiss, []);
  return null;
}

/** Every entry behind a point of the zone line, and those its window has let go of. */
export function ErgHistorySheet({ ergID, machineID, selection, listing }: {
  ergID: string; machineID: string | null; selection: Selection; listing: 'point' | 'overTheAxis';
}) {
  const store = useStore(), { exercises, machines } = store.graph, { distanceUnit } = store;
  const erg = exercises.get(ergID);
  const reading = erg && new ErgReading(
    entriesInScope(erg, machines.get(machineID ?? '') ?? null), store.zones, erg.unit!, distanceUnit, selection,
  );
  // With its last entry gone the reading moves on to another point, and this list closes.
  const isThere = reading?.selection && (listing === 'overTheAxis' || reading.selection.duration === selection.duration);
  const { rows, older } = isThere ? reading.history(listing) : { rows: [], older: [] };
  const [title] = useState(() => reading!.historyTitle(listing));
  const row = (entry: Entry) => {
    const unit = erg!.unit!, day = relativeDay(entry.date), isLong = listing === 'overTheAxis';
    const text = [isLong && clock(entry.duration), intensityText(entry.intensity, unit, distanceUnit, false)].filter(Boolean).join(' · ');
    const cost = [unit === 'speed' && paceText(entry.intensity, distanceUnit), heartRates(entry)].filter(Boolean).join(' · ');
    const spoken = [
      day, isLong && spokenDuration(entry.duration), spokenIntensity(entry.intensity, unit, distanceUnit),
      spokenPaceClause(entry, unit, distanceUnit), spokenHeartRates(entry), 'Edits this entry',
    ].filter(Boolean).join(', ');
    return (
      <SwipeRow key={entry.id} name={day} actions={deleting(store, entry)}>
        <button
          type="button" class="row stacked grow" aria-label={spoken}
          onClick={() => present(<LapListSheet model={new LapListModel(store, erg!, entry.machine, entry)} />)}
        >
          <span class="history-line"><span>{text}</span><span class="day">{day}</span></span>
          <span class="caption faint">{cost}</span>
        </button>
      </SwipeRow>
    );
  };
  return (
    <Sheet title={title.text} spokenTitle={title.spoken} trailing={<DoneButton />}>
      {rows.length + older.length === 0 && <CloseNow />}
      <div class="form">
        {rows.length > 0 && <Section><Rows of={rows} row={row} /></Section>}
        {older.length > 0 && <Section title="Older, not counted"><Rows of={older} row={row} /></Section>}
      </div>
    </Sheet>
  );
}
