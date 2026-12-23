import { useEffect, useState } from 'preact/hooks';
import { relativeDay } from '../domain/dates';
import { clock, intensityText, spokenDuration, spokenIntensity } from '../domain/endurance-text';
import { machineCaption, spokenMachineCaption, type Entry } from '../domain/graph';
import { heartRates, liftText, spokenHeartRates, spokenLift, spokenPaceClause } from '../domain/last-entry';
import { entriesInScope } from '../domain/recency';
import { entriesAtLeast } from '../domain/rep-max-curve';
import { plural } from '../domain/text';
import { ErgReading, type Selection } from '../models/erg-reading';
import { LapListModel } from '../models/lap-list';
import { LogSheetModel } from '../models/log-sheet';
import type { Store } from '../store/store';
import { Section, SwipeRow } from './form';
import { Icon } from './icons';
import { LapListSheet, LogSheet } from './log';
import { DoneButton, present, Sheet, toast, useDismiss } from './overlay';
import { useStore } from './session';

const deleting = (store: Store, entry: Entry) =>
  [{ label: 'Delete', icon: 'trash' as const, isDestructive: true, onPick: () => store.write(w => w.remove('entry', entry.id)) }];

/** Every entry behind a rep-max, the one that sets it marked. */
export function HistorySheet({ exerciseID, machineID, reps }: { exerciseID: string; machineID: string | null; reps: number }) {
  const store = useStore(), { exercises, machines } = store.graph, { weightUnit } = store;
  const exercise = exercises.get(exerciseID);
  const entries = exercise ? entriesAtLeast(reps, entriesInScope(exercise, machines.get(machineID ?? '') ?? null)) : [];
  const best = Math.max(...entries.map(e => e.weight));
  const setter = entries.filter(e => e.weight === best).sort((a, b) => a.date - b.date)[0];
  return (
    <Sheet title={`${plural(reps, 'rep')} and above`} trailing={<DoneButton />}>
      {!entries.length && <CloseNow />}
      <div class="form plain">
        <Section>
          {entries.sort((a, b) => b.date - a.date).map(entry => {
            const day = relativeDay(entry.date), { machine } = entry, isBest = entry === setter;
            const spoken = [
              spokenLift(entry, weightUnit), day, machine && spokenMachineCaption(machine), isBest && 'sets this best', 'Edits this entry',
            ].filter(Boolean).join(', ');
            return (
              <SwipeRow key={entry.id} name={liftText(entry, weightUnit)} actions={deleting(store, entry)}>
                <button
                  type="button" class="row stacked grow" aria-label={spoken}
                  onClick={() => present(<LogSheet model={new LogSheetModel(store, exercise!, machine, entry)} onSaved={() => toast('Saved')} />)}
                >
                  <span class={`history-line ${isBest ? 'best' : ''}`}>
                    <span>{liftText(entry, weightUnit)}</span>{isBest && <span class="badge">best</span>}<span class="day">{day}</span>
                  </span>
                  {machine && <span class="caption faint">{machineCaption(machine)}</span>}
                </button>
              </SwipeRow>
            );
          })}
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
  // With its last entry gone the reading moves on to another point, and this list stays with none.
  const isThere = reading?.selection && (listing === 'overTheAxis' || reading.selection.duration === selection.duration);
  const { rows, older } = isThere ? reading.history(listing) : { rows: [], older: [] };
  const [title] = useState(() => reading!.historyTitle(listing));
  const row = (entry: Entry) => {
    const unit = erg!.unit!, day = relativeDay(entry.date), isLong = listing === 'overTheAxis';
    const text = [day, isLong && clock(entry.duration), intensityText(entry.intensity, unit, distanceUnit), heartRates(entry)].filter(Boolean).join(' · ');
    const spoken = [
      day, isLong && spokenDuration(entry.duration), spokenIntensity(entry.intensity, unit, distanceUnit),
      spokenPaceClause(entry, unit, distanceUnit), spokenHeartRates(entry), 'Edits this entry',
    ].filter(Boolean).join(', ');
    return (
      <SwipeRow key={entry.id} name={day} actions={deleting(store, entry)}>
        <button
          type="button" class="row grow numbers" aria-label={spoken}
          onClick={() => present(<LapListSheet model={new LapListModel(store, erg!, entry.machine, entry)} />)}
        >{text}</button>
      </SwipeRow>
    );
  };
  return (
    <Sheet title={title.text} spokenTitle={title.spoken} trailing={<DoneButton />}>
      <div class="form plain">
        {rows.length > 0 && <Section>{rows.map(row)}</Section>}
        {older.length > 0 && <Section title="Older — not in the line">{older.map(row)}</Section>}
        {rows.length + older.length === 0 && <div class="none-left"><Icon name="tray" /><p>No entries left</p></div>}
      </div>
    </Sheet>
  );
}
