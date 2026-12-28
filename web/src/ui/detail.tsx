import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { goalLine, goalOn, scopeOf } from '../domain/goals';
import { inclineText } from '../domain/endurance-text';
import { isErg, isGymBound, machineName, type Exercise, type Gym, type Machine } from '../domain/graph';
import { emptyStateLine, ergHint, machineHint, spokenEmptyStateLine, type Hint } from '../domain/hints';
import { machineMenu } from '../domain/machine-menu';
import { matchOnCreate } from '../domain/name-match';
import { entriesInScope, openingMachine } from '../domain/recency';
import { repMaxCurve } from '../domain/rep-max-curve';
import { capitalised, count, entriesText, repsText, unbrokenAtSlashes } from '../domain/text';
import { ergUnits, loadText, pickerTitle, spokenLoad } from '../domain/units';
import { allZones } from '../domain/zones';
import { ErgReading, type Selection } from '../models/erg-reading';
import { EnduranceGoalSheetModel, GoalSheetModel } from '../models/goal-sheets';
import { pickableGyms } from '../models/gyms';
import { createMachine, KindChange } from '../models/kind-change';
import { LapListModel } from '../models/lap-list';
import { deleteConfirmation, deleteExercise, renameExercise } from '../models/library';
import { LogSheetModel, noMachine } from '../models/log-sheet';
import { changeErgUnit } from '../models/record';
import type { Store } from '../store/store';
import { StrengthChart, ZoneChart } from './charts';
import { NewGymSheet } from './create';
import { Picker, Section } from './form';
import { EnduranceGoalSheet, GoalSheet } from './goals';
import { ErgHistorySheet, HistorySheet } from './history';
import { Icon } from './icons';
import { LapListSheet, LogSheet } from './log';
import {
  alert, cancelButton, CancelButton, inform, openMenu, present, Sheet, toast, useDismiss, type MenuItem,
} from './overlay';
import { GoalLineButton, machinePicker, nameMachine, Words } from './parts';
import { goBack, goHome } from './route';
import { useStore } from './session';
import { SettingsSheet } from './settings';

export function DetailScreen({ exerciseID }: { exerciseID: string }) {
  const store = useStore(), exercise = store.graph.exercises.get(exerciseID);
  // Deleted, here or on another device, or an address that names nothing.
  useEffect(() => { if (!exercise) goHome(); }, [!exercise]);
  useEffect(() => {
    if (exercise) document.title = `${exercise.name} · Chalk`;
    return () => { document.title = 'Chalk'; };
  }, [exercise?.name]);
  if (!exercise) return null;
  return isErg(exercise)
    ? <ErgDetail key={exerciseID} store={store} erg={exercise} />
    : <ExerciseDetail key={exerciseID} store={store} exercise={exercise} />;
}

/** The machine in view: the one it opened on, until another is picked or it goes. */
function useMachine(store: Store, exercise: Exercise) {
  const [picked, pick] = useState<string | null>(null);
  const machine = !isGymBound(exercise) ? null
    : exercise.machines.find(m => m.id === picked) ?? openingMachine(exercise.machines, store.currentGym?.id ?? null);
  useEffect(() => { if (machine) pick(machine.id); }, [machine?.id]);
  return [machine, pick] as const;
}

// MARK: strength

function ExerciseDetail({ store, exercise }: { store: Store; exercise: Exercise }) {
  const [machine, pickMachine] = useMachine(store, exercise);
  const [reps, setReps] = useState(5);
  const { weightUnit } = store;
  const entries = entriesInScope(exercise, machine), curve = repMaxCurve(entries);
  const scope = scopeOf(exercise, machine), goal = scope && goalOn(scope, null, store.distanceUnit);
  const weight = curve.best.get(reps) ?? null, { mostReps } = curve;
  const spoken = weight === null ? `Not yet proven at ${repsText(reps)}` : `${spokenLoad(weight, weightUnit)} for ${repsText(reps)}`;
  const editGoal = () => scope && present(<GoalSheet model={new GoalSheetModel(store, scope, reps)} />);
  const showHistory = (reps: number) => present(<HistorySheet exerciseID={exercise.id} machineID={machine?.id ?? null} reps={reps} />);
  const openHistory = weight === null ? undefined : () => showHistory(reps);
  const goalButton = goal && <GoalLineButton line={goalLine(goal, weightUnit)} onPress={editGoal} />;
  return (
    <Screen
      store={store} exercise={exercise} machine={machine} onMachine={pickMachine}
      goalItem={scope && { label: goal ? 'Change goal…' : 'Set a goal…', icon: 'goal', onPick: editGoal }}
      onLog={() => present(<LogSheet model={new LogSheetModel(store, exercise, machine)} onSaved={() => toast('Logged')} />)}
    >
      {mostReps !== null ? (
        <>
          <Head name={exercise.name} number={repsText(mostReps)} spoken={`Most reps: ${mostReps}, at bodyweight`} onPress={() => showHistory(1)} />
          {goalButton}
          <div class="facts strength"><Fact label="Entries" value={count(curve.entryCount)} onPress={() => showHistory(1)} /></div>
        </>
      ) : curve.best.size ? (
        <>
          <Head
            name={exercise.name} number={weight === null ? '—' : capitalised(loadText(weight, weightUnit))} aside={`× ${reps}`}
            isDimmed={weight === null} spoken={spoken} onPress={openHistory}
          />
          {goalButton}
          <div class="chart-room strength">
            <StrengthChart curve={curve} selected={reps} spokenValue={spoken} onSelect={setReps} />
          </div>
          <div class="facts strength">
            <Fact label={`Entries at ${reps}+ reps`} spokenLabel={`Entries at ${reps} or more reps`} value={count(curve.entriesBehind.get(reps) ?? 0)} onPress={openHistory} />
            <Fact label="Logged" value={entriesText(curve.entryCount)} />
          </div>
        </>
      ) : (
        <>
          <Head name={exercise.name} />
          <Nothing hint={machineHint(exercise, machine, weightUnit)} />
          {goalButton}
        </>
      )}
    </Screen>
  );
}

// MARK: endurance

function ErgDetail({ store, erg }: { store: Store; erg: Exercise }) {
  const [machine, pickMachine] = useMachine(store, erg);
  const [wanted, want] = useState<Selection | null>(null);
  const { zones, distanceUnit } = store, unit = erg.unit!;
  const reading = new ErgReading(entriesInScope(erg, machine), zones, unit, distanceUnit, wanted);
  const { selection, readout, overTheAxis } = reading;
  // Where it opened is where it stays, whatever is logged meanwhile.
  useEffect(() => { if (selection && !wanted) want(selection); }, [selection, wanted]);
  const select = (fields: Partial<Selection>) => selection && want({ ...selection, ...fields });

  const scope = scopeOf(erg, machine), goal = scope && goalOn(scope, zones, distanceUnit);
  const editGoal = () => scope && zones && present(<EnduranceGoalSheet model={new EnduranceGoalSheetModel(store, scope, zones, selection)} />);
  const goalButton = goal && <GoalLineButton line={goalLine(goal, store.weightUnit)} onPress={editGoal} />;
  const history = (listing: 'point' | 'overTheAxis') =>
    present(<ErgHistorySheet ergID={erg.id} machineID={machine?.id ?? null} selection={selection!} listing={listing} />);
  const noLine = reading.noLine(isGymBound(erg) ? 'machine' : 'erg');
  const past = overTheAxis && (
    <button type="button" class="over-the-axis" aria-label={overTheAxis.spoken} onClick={() => history('overTheAxis')}>{overTheAxis.text} ›</button>
  );
  return (
    <Screen
      store={store} exercise={erg} machine={machine} onMachine={pickMachine}
      goalItem={scope && zones && { label: goal ? 'Change goal…' : 'Set a goal…', icon: 'goal', onPick: editGoal }}
      onLog={() => present(<LapListSheet model={new LapListModel(store, erg, machine)} />)}
    >
      {reading.isEmpty ? (
        <>
          <Head name={erg.name} />
          <Nothing hint={ergHint(erg, machine, zones, distanceUnit)} />
          {goalButton}
        </>
      ) : selection ? (
        <>
          <Head
            name={erg.name} number={readout?.intensity ?? '—'} aside={readout?.aside} isDimmed={!readout}
            spoken={readout?.spoken ?? `No line in zone ${selection.zone}`} onPress={readout ? () => history('point') : undefined}
          />
          {goalButton}
          <div class="zone-tabs">
            <div role="radiogroup" aria-label="Zone">
              {allZones.map(zone => (
                <button
                  type="button" key={zone} role="radio" aria-checked={zone === selection.zone}
                  aria-label={`Zone ${zone}${reading.hasLine(zone) ? '' : ', no line yet'}`}
                  class={reading.hasLine(zone) ? '' : 'without-line'} onClick={() => select({ zone })}
                >Z{zone}</button>
              ))}
            </div>
            {reading.inclines.length > 0 && (
              <Picker
                label="Incline" value={String(selection.incline)} onPick={incline => select({ incline: Number(incline) })}
                options={reading.inclines.map(i => ({ value: String(i), label: `${inclineText(i)} %` }))}
              ><span>{inclineText(selection.incline)} %</span><Icon name="upDown" class="small" /></Picker>
            )}
          </div>
          {readout ? (
            <>
              <div class="chart-room">
                <ZoneChart
                  points={reading.line!.points} unit={unit} zone={selection.zone} selected={selection.duration}
                  spokenValue={readout.spoken} onSelect={duration => select({ duration })}
                />
              </div>
              {past}
              <div class="facts">
                {readout.pace && <Fact label="Pace" value={readout.pace} spokenValue={readout.spokenPace!} />}
                <Fact label="Heart rate" value={readout.heartRate} spokenValue={readout.spokenHeartRate} />
                <Fact label="Entries" value={count(readout.entryCount)} onPress={() => history('point')} />
              </div>
            </>
          ) : noLine && (
            <>
              <Words title={noLine.title} spokenTitle={noLine.spokenTitle}>
                <p aria-label={noLine.spokenDetail}>{noLine.detail}</p>
                {noLine.quotes.map(quote => (
                  <p key={quote.zone} class="quote" aria-label={quote.spoken}><b>Z{quote.zone}</b> {unbrokenAtSlashes(quote.clause)}</p>
                ))}
              </Words>
              {past}
            </>
          )}
        </>
      ) : <Head name={erg.name} />}
      {!zones && <div class="facts"><Fact label="Set your heart-rate zones" value="" onPress={() => present(<SettingsSheet />)} /></div>}
    </Screen>
  );
}

// MARK: what both are made of

function Screen({ store, exercise, machine, onMachine, goalItem, onLog, children }: {
  store: Store; exercise: Exercise; machine: Machine | null; onMachine: (id: string) => void;
  goalItem: MenuItem | null; onLog: () => void; children: ComponentChildren;
}) {
  const erg = isErg(exercise), { currentGym } = store;
  const menu = machineMenu(exercise.machines, currentGym?.id, erg && currentGym ? [currentGym] : []);
  const newMachine = (gym: Gym) => nameMachine(name => matchOnCreate(name, exercise, gym),
    name => onMachine(createMachine(store, exercise, gym, name)));
  const changeKind: MenuItem = { label: 'Change kind', icon: 'swap', onPick: () => askToChangeKind(store, exercise, onMachine) };
  const overflow: MenuItem[] = [
    {
      label: 'Rename', icon: 'pencil',
      onPick: () => alert({
        title: 'Rename', field: { placeholder: 'Name', value: exercise.name },
        buttons: [cancelButton, { label: 'Save', onPress: name => renameExercise(store, exercise, name) }],
      }),
    },
    ...(erg ? [
      ...(goalItem ? [goalItem] : []),
      ...(exercise.entries.length ? [] : [{ label: 'Change unit…', icon: 'ruler' as const, onPick: () => askForUnit(store, exercise) }]),
      changeKind,
    ] : [changeKind, ...(goalItem ? [goalItem] : [])]),
    {
      label: erg ? 'Delete erg' : 'Delete exercise', icon: 'trash', isDestructive: true,
      onPick: () => alert({
        title: deleteConfirmation(exercise),
        buttons: [{ label: 'Delete', role: 'destructive', onPress: () => { goBack(); deleteExercise(store, exercise); } }, cancelButton],
      }),
    },
  ];
  return (
    <main class="screen detail">
      <nav class="bar">
        <button type="button" class="glass round" aria-label="Back" onClick={goBack}><Icon name="left" /></button>
        <div class="glass group">
          {isGymBound(exercise) && (
            <button
              type="button" class="qualifier" aria-haspopup="menu" disabled={!menu.length}
              onClick={event => openMenu(event, 'Machine', machinePicker({
                menu, selected: machine, onSelect: m => onMachine(m.id), onNewMachine: erg ? newMachine : undefined,
              }))}
            ><Icon name="stack" /><span>{machine ? machineName(machine) : noMachine}</span></button>
          )}
          <button type="button" aria-label="More" aria-haspopup="menu" onClick={event => openMenu(event, 'More', [{ items: overflow }])}><Icon name="more" /></button>
        </div>
      </nav>
      <div class="detail-scroll">{children}</div>
      <div class="log-bar"><button type="button" class="prominent" onClick={onLog}>Log</button></div>
    </main>
  );
}
function Head({ name, number, aside, isDimmed, spoken, onPress }: {
  name: string; number?: string; aside?: string; isDimmed?: boolean; spoken?: string; onPress?: () => void;
}) {
  const content = (
    <>
      <span class="detail-name">{name}</span>
      {number !== undefined && (
        <span class="detail-numbers">
          <span class={`detail-number ${isDimmed ? 'dimmed' : ''}`}>{number}</span>{aside && <span class="detail-aside">{aside}</span>}
        </span>
      )}
    </>
  );
  const label = spoken ? `${name}, ${spoken}` : name;
  return (
    <h1 class="detail-head">
      {onPress
        ? <button type="button" aria-label={`${label}. Shows these entries`} onClick={onPress}>{content}</button>
        : <><span aria-hidden="true">{content}</span><span class="spoken">{label}</span></>}
    </h1>
  );
}
function Fact({ label, spokenLabel = label, value, spokenValue = value, onPress }: {
  label: string; spokenLabel?: string; value: string; spokenValue?: string; onPress?: () => void;
}) {
  const content = (
    <>
      <span class="fact-label" aria-hidden="true">{label}{onPress && <Icon name="right" class="small" />}</span>
      <b aria-hidden="true">{value}</b><span class="spoken">{spokenLabel} {spokenValue}</span>
    </>
  );
  return onPress ? <button type="button" class="fact" onClick={onPress}>{content}</button> : <p class="fact">{content}</p>;
}
function Nothing({ hint }: { hint: Hint | null }) {
  return (
    <Words title="Nothing logged yet.">
      {hint && <p class="hint" aria-label={spokenEmptyStateLine(hint)}>{emptyStateLine(hint)}</p>}
    </Words>
  );
}

// MARK: unit and kind

function askForUnit(store: Store, erg: Exercise) {
  const { distanceUnit } = store;
  alert({
    title: 'Change unit', message: `Now ${pickerTitle(erg.unit!, distanceUnit)}`,
    buttons: [
      ...ergUnits.filter(unit => unit !== erg.unit).map(unit => ({
        label: pickerTitle(unit, distanceUnit),
        onPress: () => {
          const notice = changeErgUnit(store, erg, unit);
          if (notice) inform('Goal cleared', notice);
        },
      })),
      cancelButton,
    ],
  });
}
function askToChangeKind(store: Store, exercise: Exercise, onMachine: (id: string) => void) {
  const change = new KindChange(exercise, store.distanceUnit);
  if (change.needsAMachine) return present(<ChangeKindSheet change={change} onMachine={onMachine} />);
  alert({
    title: change.question, message: change.detail,
    buttons: [
      { label: change.confirmButton, role: change.toGymBound ? undefined : 'destructive', onPress: () => change.confirm(store) }, cancelButton,
    ],
  });
}
function ChangeKindSheet({ change, onMachine }: { change: KindChange; onMachine: (id: string) => void }) {
  return (
    <Sheet title="Change kind" isShort leading={<CancelButton />}>
      <div class="form">
        <Section><p class="row quiet">{change.promptDetail}</p></Section>
        <GymChoice change={change} onMachine={onMachine} />
      </div>
    </Sheet>
  );
}
function GymChoice({ change, onMachine }: { change: KindChange; onMachine: (id: string) => void }) {
  const store = useStore(), dismiss = useDismiss();
  const pick = (gym: Gym) => nameMachine(name => matchOnCreate(name, change.exercise, gym), name => {
    onMachine(change.placeAt(store, gym, name));
    dismiss();
  });
  return (
    <Section title={change.prompt}>
      {pickableGyms(store).map(gym => (
        <button type="button" key={gym.id} class="row action" onClick={() => pick(gym)}><Icon name="building" />{gym.name}</button>
      ))}
      <button type="button" class="row action" onClick={() => present(<NewGymSheet onCreate={() => {}} />)}><Icon name="plus" />New gym…</button>
    </Section>
  );
}
