import { useEffect, useRef } from 'preact/hooks';
import { columnTitle, fieldName } from '../domain/endurance-text';
import type { Gym } from '../domain/graph';
import type { Cell, LapListModel } from '../models/lap-list';
import type { LogSheetModel, MachineCaption } from '../models/log-sheet';
import { Icon } from './icons';
import { alert, BarButton, CancelButton, Sheet, toast, useDismiss } from './overlay';
import { DayPicker, GiantNumber, GoalDonut, keyOf, Keypad, MachineCaptionButton, machinePicker, nameMachine, NumberInput, numberKeys, RepsBack } from './parts';
import { holdBack } from './route';
import { useRerender, useStore } from './session';

type CanLog = { caption: MachineCaption; createMachine(gym: Gym, name: string | null): void };
function CaptionMenu({ model, onSelect, onChange }: {
  model: CanLog; onSelect: (machine: NonNullable<MachineCaption['machine']>) => void; onChange: () => void;
}) {
  const { caption } = model;
  if (caption.text === null) return null;
  return (
    <MachineCaptionButton
      text={caption.text} spoken={caption.spoken!}
      sections={() => machinePicker({
        menu: caption.menu, selected: caption.machine,
        onSelect: machine => { onSelect(machine); onChange(); },
        onNewMachine: gym => nameMachine(name => caption.match(gym, name), name => { model.createMachine(gym, name); onChange(); }),
        onNewGym: id => { caption.gymCreated(id); onChange(); },
      })}
    />
  );
}

export function LogSheet({ model }: { model: LogSheetModel }) {
  const store = useStore(), rerender = useRerender();
  // Gone on another device meanwhile.
  if (!store.graph.exercises.has(model.caption.exerciseID)) return null;
  const { number, verdict, dateLabel } = model;
  const advance = () => { number.advance(); rerender(); };
  return (
    <Sheet
      title={model.title} leading={<CancelButton />} class="number-sheet"
      onKey={numberKeys(number, rerender, () => { if (number.stage === 'reps') number.advance(); })}
      trailing={number.stage === 'reps'
        ? <BarButton label="Next" isProminent isDisabled={!number.canAdvance} onPress={advance} />
        : <SaveButton label="Save" isDisabled={!model.canSave} save={() => { if (model.save() && model.day) toast('Logged'); }} />}
    >
      <div class="number-header">
        {number.stage === 'weight' && <RepsBack number={number} onChange={rerender} />}
        {dateLabel && <span class="date">{dateLabel}</span>}
        {model.day && <DayPicker day={model.day} onChange={rerender} />}
      </div>
      <div class="number-middle">
        <CaptionMenu model={model} onSelect={machine => model.select(machine)} onChange={rerender} />
        <GiantNumber number={number} onChange={rerender} />
        <p class={`verdict ${verdict?.kind ?? ''}`} aria-live="polite" aria-label={verdict?.spoken}>
          {verdict?.kind === 'goal' && <GoalDonut progress={1} isReached={false} />}{verdict?.text}
        </p>
      </div>
      <NumberInput number={number} onChange={rerender} />
    </Sheet>
  );
}
function SaveButton({ label, isDisabled, save }: { label: string; isDisabled: boolean; save: () => void }) {
  const dismiss = useDismiss();
  return <BarButton label={label} isProminent isDisabled={isDisabled} onPress={() => { save(); dismiss(); }} />;
}

export function LapListSheet({ model }: { model: LapListModel }) {
  const store = useStore(), rerender = useRerender();
  const act = (change: () => void) => () => { change(); rerender(); };
  const close = useRef<() => void>(() => {});
  const ask = () => alert({
    title: model.discardQuestion,
    buttons: [{ label: 'Keep typing', role: 'cancel' }, { label: 'Discard', role: 'destructive', onPress: () => close.current() }],
  });
  const { isTouched } = model;
  useEffect(() => {
    if (!isTouched) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    holdBack(ask);
    return () => { removeEventListener('beforeunload', warn); holdBack(null); };
  }, [isTouched]);
  const rows = useRef<HTMLDivElement>(null);
  useEffect(() => { rows.current?.scrollTo({ top: rows.current.scrollHeight }); }, [model.rows.length]);
  useEffect(() => {
    document.querySelector('.lap-cell[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
  }, [model.focus.row]);
  if (!store.graph.exercises.has(model.caption.exerciseID)) return null;

  const { columns, unit, distanceUnit, line } = model;
  const cell = (cell: Cell) => {
    const isFocused = model.focus.row === cell.row && model.focus.field === cell.field, text = model.text(cell);
    return (
      <button
        type="button" key={cell.field} aria-pressed={isFocused}
        class={`lap-cell ${model.isFlagged(cell) ? 'flagged' : ''} ${text ? '' : 'blank'} ${text.length > 5 ? 'long' : ''}`}
        aria-label={`Row ${cell.row + 1}, ${fieldName(cell.field, unit)}: ${model.spokenText(cell)}`}
        onClick={act(() => model.select(cell))}
      >{text || '–'}</button>
    );
  };
  return (
    <Sheet
      title={model.title} class="lap-sheet" onHeld={isTouched ? ask : null}
      leading={<Closer close={close}>{dismiss => <BarButton label="Cancel" onPress={() => (isTouched ? ask() : dismiss())} />}</Closer>}
      trailing={<SaveButton label={model.saveTitle} isDisabled={!model.canSave} save={() => { if (model.save() && model.day) toast('Logged'); }} />}
      onKey={event => {
        const key = keyOf(event);
        if (key !== null) model.type(key);
        else if (event.key === 'Enter' && !(event.target as Element).closest('.sheet-bar button, .lap-add, .remove, .chip')) model.next();
        else return;
        event.preventDefault();
        rerender();
      }}
    >
      <CaptionMenu model={model} onSelect={machine => model.selectMachine(machine)} onChange={rerender} />
      <div class="laps" ref={rows}>
        <div class="lap-grid" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))${model.canDeleteRows ? ' 34px' : ''}` }}>
          {columns.map(field => <span key={field} class="lap-title" aria-hidden="true">{columnTitle(field, unit, distanceUnit)}</span>)}
          {model.canDeleteRows && <span />}
          {model.rows.map((row, i) => [
            ...columns.map(field => cell({ row: i, field })),
            model.canDeleteRows && (
              <button type="button" key={row.id} class="remove" aria-label={`Delete row ${i + 1}`} onClick={act(() => model.deleteRow(i))}><Icon name="remove" /></button>
            ),
          ])}
        </div>
        {model.canAddRows && <button type="button" class="lap-add" onClick={act(() => model.addRow())}><Icon name="plus" />Add an entry</button>}
        {model.day && <DayPicker day={model.day} onChange={rerender} />}
      </div>
      <p class={`lap-line ${line?.isProblem ? 'problem' : ''}`} aria-live="polite" aria-label={line?.spoken}>
        {line?.isProblem && <Icon name="warning" />}{line?.text}
      </p>
      <div class="lap-focus">
        <span aria-label={model.focusTitle.replace(' · ', ', ')}>{model.focusTitle}</span>
        <button type="button" class="chip" onClick={act(() => model.next())}>
          <Icon name={model.nextIsNewRow ? 'newRow' : 'arrowRight'} />{model.nextIsNewRow ? 'New row' : 'Next'}
        </button>
      </div>
      <Keypad decimalIsDead={model.decimalIsDead} onKey={key => act(() => model.type(key))()} />
    </Sheet>
  );
}
/** Hands the sheet's own way out to what stands outside it. */
function Closer({ close, children }: { close: { current: () => void }; children: (dismiss: () => void) => preact.JSX.Element }) {
  const dismiss = useDismiss();
  close.current = dismiss;
  return children(dismiss);
}
