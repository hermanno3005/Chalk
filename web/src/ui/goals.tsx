import { columnTitle, fieldName, type Field } from '../domain/endurance-text';
import { allZones } from '../domain/zones';
import { clearGoal, type EnduranceGoalSheetModel, type GoalSheetModel, type SheetLine } from '../models/goal-sheets';
import { Segmented } from './form';
import { BarButton, CancelButton, Sheet, useDismiss } from './overlay';
import { GiantNumber, keyOf, Keypad, NumberInput, numberKeys, RepsBack } from './parts';
import { theStore, useRerender } from './session';

const titleOf = (model: { hasGoal: boolean }) => (model.hasGoal ? 'Change goal' : 'Set a goal');

export function GoalSheet({ model }: { model: GoalSheetModel }) {
  const rerender = useRerender(), { number } = model;
  const advance = () => { number.advance(); rerender(); };
  return (
    <Sheet
      title={titleOf(model)} leading={<CancelButton />} class="number-sheet"
      onKey={numberKeys(number, rerender, () => { if (number.stage === 'reps') number.advance(); })}
      trailing={number.stage === 'reps'
        ? <BarButton label="Next" isProminent isDisabled={!number.canAdvance} onPress={advance} />
        : <SetButton model={model} />}
    >
      <div class="number-header">{number.stage === 'weight' && <RepsBack number={number} onChange={rerender} />}</div>
      <div class="number-middle">
        <GiantNumber number={number} onChange={rerender} />
        <Line line={model.line} />
      </div>
      <NumberInput number={number} onChange={rerender} />
      <Clear model={model} />
    </Sheet>
  );
}
export function EnduranceGoalSheet({ model }: { model: EnduranceGoalSheetModel }) {
  const rerender = useRerender(), { unit, distanceUnit } = model;
  const suffix = (field: Field) => (field === 'incline' ? ' %'
    : field === 'intensity' && unit !== 'level' ? ` ${columnTitle(field, unit, distanceUnit)}` : '');
  return (
    <Sheet
      title={titleOf(model)} leading={<CancelButton />} trailing={<SetButton model={model} />} class="number-sheet"
      onKey={event => {
        const key = keyOf(event);
        if (key === null || (event.target instanceof HTMLInputElement)) return;
        event.preventDefault();
        model.type(key);
        rerender();
      }}
    >
      <Segmented
        label="Zone" value={model.zone} onPick={zone => { model.zone = zone; rerender(); }}
        options={allZones.map(zone => ({ value: zone, label: `Z${zone}`, spoken: `Zone ${zone}` }))}
      />
      <div class="goal-fields">
        {model.fields.map(field => {
          const text = model.text(field);
          return (
            <button
              type="button" key={field} aria-pressed={field === model.focus} aria-label={`${fieldName(field, unit)}: ${model.spokenText(field)}`}
              onClick={() => { model.select(field); rerender(); }}
            ><span>{fieldName(field, unit)}</span><b class={text ? '' : 'blank'}>{text ? text + suffix(field) : '—'}</b></button>
          );
        })}
      </div>
      <Line line={model.line} />
      <div class="grow" />
      <Keypad decimalIsDead={model.decimalIsDead} onKey={key => { model.type(key); rerender(); }} />
      <Clear model={model} />
    </Sheet>
  );
}
function Line({ line }: { line: SheetLine | null }) {
  return <p class={`verdict goal ${line?.isReached ? 'reached' : ''}`} aria-live="polite" aria-label={line?.spoken}>{line?.text}</p>;
}
function SetButton({ model }: { model: GoalSheetModel | EnduranceGoalSheetModel }) {
  const dismiss = useDismiss();
  return <BarButton label="Set goal" isProminent isDisabled={!model.canSet} onPress={() => { model.set(); dismiss(); }} />;
}
function Clear({ model }: { model: GoalSheetModel | EnduranceGoalSheetModel }) {
  const dismiss = useDismiss();
  if (!model.hasGoal) return null;
  return (
    <button type="button" class="text-button destructive clear-goal" onClick={() => { clearGoal(theStore(), model.scope); dismiss(); }}>Clear goal</button>
  );
}
