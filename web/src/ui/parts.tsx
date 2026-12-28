import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { dayField, firstDay, now, type LogDay } from '../domain/dates';
import type { GoalLine } from '../domain/goals';
import { machineCaption, machineName, spokenMachineCaption, type Gym, type Machine } from '../domain/graph';
import type { MenuSection as MachineSection } from '../domain/machine-menu';
import { matchWarning, type ModelMatch } from '../domain/name-match';
import { decimalSeparator, keptTogether } from '../domain/text';
import type { Key, TwoStageNumber } from '../domain/two-stage-number';
import { NewGymSheet } from './create';
import { Icon } from './icons';
import { alert, openMenu, present, type MenuSection } from './overlay';

// MARK: goals

export function GoalDonut({ progress, isReached }: { progress: number; isReached: boolean }) {
  return (
    <svg class={`donut ${isReached ? 'reached' : ''}`} viewBox="0 0 22 22" aria-hidden="true">
      <circle cx="11" cy="11" r="9" />
      {progress > 0 && <circle class="donut-done" cx="11" cy="11" r="9" pathLength="1" stroke-dasharray={`${progress} 2`} />}
    </svg>
  );
}
export function GoalLineButton({ line, onPress }: { line: GoalLine; onPress: () => void }) {
  return (
    <button type="button" class={`goal-line ${line.isReached ? 'reached' : ''}`} aria-label={`${line.spoken}. Change the goal`} onClick={onPress}>
      <GoalDonut progress={line.progress} isReached={line.isReached} />
      <span>{keptTogether(line.text)}</span>
    </button>
  );
}

// MARK: typing numbers

export function Keypad({ decimalIsDead, onKey }: { decimalIsDead: boolean; onKey: (key: Key) => void }) {
  return (
    <div class="keypad">
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(digit => <button type="button" key={digit} onClick={() => onKey(digit)}>{digit}</button>)}
      <button type="button" aria-label="Decimal point" disabled={decimalIsDead} onClick={() => onKey('decimal')}>{decimalSeparator()}</button>
      <button type="button" onClick={() => onKey(0)}>0</button>
      <button type="button" aria-label="Delete" onClick={() => onKey('delete')}><Icon name="backspace" /></button>
    </div>
  );
}
/** The same keys on a keyboard. */
export function keyOf(event: KeyboardEvent): Key | null {
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  if (/^[0-9]$/.test(event.key)) return Number(event.key);
  if (event.key === '.' || event.key === ',') return 'decimal';
  return event.key === 'Backspace' ? 'delete' : null;
}
export function GiantNumber({ number, onChange }: { number: TwoStageNumber; onChange: () => void }) {
  const text = useRef<HTMLSpanElement>(null);
  const written = [number.numberText, number.unitText].filter(Boolean).join(' ');
  useLayoutEffect(() => {
    const span = text.current!, room = span.parentElement!;
    const fit = () => {
      span.style.fontSize = '';
      const scale = room.clientWidth / span.offsetWidth;
      if (scale < 1) span.style.fontSize = `calc(92 * var(--pt) * ${Math.max(0.4, scale * 0.99)})`;
    };
    fit();
    // Its sheet isn't on the screen yet when it is first drawn, and a phone can be turned.
    const watch = new ResizeObserver(fit);
    watch.observe(room);
    return () => watch.disconnect();
  }, [written]);
  return (
    <button
      type="button" class="giant-number"
      aria-label={`${number.spokenNumber}. ${number.mode === 'keypad' ? 'Shows the steppers' : 'Types a number'}`}
      onClick={() => { number.tapNumber(); onChange(); }}
    ><span ref={text}>{written}</span></button>
  );
}
export function NumberInput({ number, onChange }: { number: TwoStageNumber; onChange: () => void }) {
  if (number.mode === 'keypad') {
    return <Keypad decimalIsDead={number.stage === 'reps'} onKey={key => { number.type(key); onChange(); }} />;
  }
  const stepper = (direction: 1 | -1) => (
    <button type="button" aria-label={number.stepperLabel(direction)} onClick={() => { number.step(direction); onChange(); }}>
      <Icon name={direction > 0 ? 'plus' : 'minus'} />
    </button>
  );
  return <div class="steppers">{stepper(-1)}{stepper(1)}</div>;
}
/** Digits, arrows and Enter do what the sheet's own keys do. */
export function numberKeys(number: TwoStageNumber, onChange: () => void, onNext: () => void) {
  return (event: KeyboardEvent) => {
    const key = keyOf(event);
    if (key !== null) number.type(key);
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') number.step(event.key === 'ArrowUp' ? 1 : -1);
    else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) onNext();
    else return;
    event.preventDefault();
    onChange();
  };
}
export function RepsBack({ number, onChange }: { number: TwoStageNumber; onChange: () => void }) {
  return (
    <button type="button" class="chip" onClick={() => { number.backToReps(); onChange(); }}><Icon name="left" />{number.repsLabel}</button>
  );
}

/** The day it is logged for: said quietly, and the system's own picker when it is touched. */
export function DayPicker({ day, onChange }: { day: LogDay; onChange: () => void }) {
  return (
    <label class="day-picker">
      <span aria-hidden="true">{day.label}</span><Icon name="upDown" class="small" />
      <input
        type="date" aria-label="Day" value={day.field} min={firstDay} max={dayField(now())}
        onClick={event => { try { event.currentTarget.showPicker(); } catch { /* It opens by itself, or can be typed. */ } }}
        onChange={event => {
          const { value } = event.currentTarget;
          // Half a typed year is a day too, long ago; it is left alone until the rest is there.
          if (value && value < firstDay) return;
          day.pick(value);
          onChange();
        }}
        onBlur={event => { event.currentTarget.value = day.field; }}
      />
    </label>
  );
}

// MARK: machines

/** Asks for a machine's name, and once more when it looks like one the exercise already has. */
export function nameMachine(match: (name: string | null) => ModelMatch | null, onName: (name: string | null) => void) {
  const named = (typed: string) => {
    const found = match(typed);
    if (!found) return onName(typed);
    const spelling = machineName(found.existing);
    alert({
      title: matchWarning(found),
      buttons: [
        { label: `Use ${spelling}`, onPress: () => onName(spelling) },
        { label: `Keep “${found.typed}”`, role: 'cancel', onPress: () => onName(found.typed) },
      ],
    });
  };
  alert({
    title: 'Name this machine', field: { placeholder: 'Optional' },
    buttons: [{ label: 'Add', onPress: named }, { label: 'Skip', onPress: () => onName(null) }],
  });
}
export function machinePicker({ menu, selected, onSelect, onNewMachine, onNewGym }: {
  menu: MachineSection[]; selected: Machine | null; onSelect: (machine: Machine) => void;
  onNewMachine?: (gym: Gym) => void; onNewGym?: (gymID: string) => void;
}): MenuSection[] {
  const sections: MenuSection[] = menu.map(({ title, gym, machines, isArchived }) => ({
    title,
    items: [
      ...machines.map(machine => ({
        label: machineCaption(machine), spoken: spokenMachineCaption(machine), isChecked: machine.id === selected?.id,
        onPick: () => onSelect(machine),
      })),
      ...(onNewMachine && gym && !isArchived
        ? [{ label: 'New machine here', icon: 'plus' as const, onPick: () => onNewMachine(gym) }] : []),
    ],
  }));
  if (onNewGym) {
    sections.push({ items: [{ label: 'New gym…', icon: 'building', onPick: () => present(<NewGymSheet onCreate={onNewGym} />) }] });
  }
  return sections;
}
export function MachineCaptionButton({ text, spoken, sections }: { text: string; spoken: string; sections: () => MenuSection[] }) {
  return (
    <button
      type="button" class="machine-caption" aria-haspopup="menu" aria-label={`${spoken}. Changes the machine this is logged on`}
      onClick={event => openMenu(event, 'Machine', sections())}
    ><Icon name="stack" /><span>{text}</span></button>
  );
}

// MARK: words

export function Words({ title, spokenTitle, children }: { title: string; spokenTitle?: string; children: ComponentChildren }) {
  return <div class="words"><p class="words-title" aria-label={spokenTitle}>{title}</p>{children}</div>;
}
