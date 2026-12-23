import { useState } from 'preact/hooks';
import { cleaned } from '../domain/graph';
import type { ErgUnit, Half, Kind } from '../domain/rows';
import { plural } from '../domain/text';
import { ergUnits, pickerTitle, writeWeight } from '../domain/units';
import { createGym, nearGym, pickableGyms } from '../models/gyms';
import {
  canCreateErg, createErg, createExercise, createGroup, deleteGroup, groupsOf, moveGroup, renameGroup, ungrouped, type NewErg,
} from '../models/library';
import { NameField, PickerRow, Section, Segmented } from './form';
import { Icon } from './icons';
import { alert, BarButton, cancelButton, CancelButton, DoneButton, present, Sheet, useDismiss } from './overlay';
import { useStore } from './session';

export const createSheet = (half: Half, name = '') =>
  present(half === 'endurance' ? <CreateErgSheet name={name} /> : <CreateExerciseSheet name={name} />);

const groupOptions = (half: Half, store: ReturnType<typeof useStore>) => [
  ...groupsOf(store, half).map(g => ({ value: g.id as string | null, label: g.name })), { value: null, label: ungrouped },
];

function CreateExerciseSheet({ name: seed }: { name: string }) {
  const store = useStore();
  const [name, setName] = useState(seed);
  const [kind, setKind] = useState<Kind>('freeWeight');
  const [groupId, setGroup] = useState<string | null>(null);
  const [gymID, setGym] = useState<string | null>(store.currentGym?.id ?? null);
  const [manufacturer, setManufacturer] = useState('');
  const gyms = pickableGyms(store), gym = gyms.find(g => g.id === gymID) ?? null;
  const sixty = writeWeight(60, store.weightUnit);
  return (
    <Sheet
      title="New exercise" isShort leading={<CancelButton />}
      trailing={<AddButton isDisabled={!cleaned(name)} onAdd={() => createExercise(store, { name, kind, groupId, gym, manufacturer })} />}
    >
      <div class="form">
        <Section>
          <NameField placeholder="Exercise name" value={name} isFocused={!seed} onInput={setName} />
          <PickerRow label="Group" options={groupOptions('strength', store)} value={groupId} onPick={setGroup} />
        </Section>
        <Section footer={kind === 'gymBound'
          ? 'Does the load transfer between gyms? No — the weight means something different at each gym, so its numbers are kept per machine.'
          : `Does the load transfer between gyms? Yes — ${sixty} is ${sixty} wherever you lift it, so its numbers are kept together.`}>
          <KindPicker names={['Free weight', 'Gym machine']} kind={kind} onPick={setKind} />
        </Section>
        {kind === 'gymBound' && (
          <Section footer={gym
            ? 'What is written on the stack — Hammer Strength, Technogym. One gym can hold several of these and their numbers stay separate.'
            : 'Its numbers are kept per machine, so pick the gym you use it at — or leave this and the first entry you log will make the machine.'}>
            <PickerRow
              label="Gym" options={[{ value: null, label: 'None' }, ...gyms.map(g => ({ value: g.id as string | null, label: g.name }))]}
              value={gym?.id ?? null} onPick={setGym}
            />
            <button type="button" class="row action" onClick={() => present(<NewGymSheet onCreate={setGym} />)}><Icon name="plus" />New gym…</button>
            <NameField placeholder="Make — optional" value={manufacturer} onInput={setManufacturer} />
          </Section>
        )}
      </div>
    </Sheet>
  );
}
function CreateErgSheet({ name }: { name: string }) {
  const store = useStore();
  const [draft, setDraft] = useState<NewErg>({ name, unit: null, kind: 'gymBound', groupId: null });
  const change = (fields: Partial<NewErg>) => setDraft({ ...draft, ...fields });
  return (
    <Sheet
      title="New erg" isShort leading={<CancelButton />}
      trailing={<AddButton isDisabled={!canCreateErg(draft)} onAdd={() => createErg(store, draft)} />}
    >
      <div class="form">
        <Section>
          <NameField placeholder="Erg name" value={draft.name} isFocused={!name} onInput={name => change({ name })} />
          <PickerRow label="Group" options={groupOptions('endurance', store)} value={draft.groupId} onPick={groupId => change({ groupId })} />
        </Section>
        <Section footer="What the console shows, and what you set. It cannot change once you have logged on this erg.">
          <PickerRow<ErgUnit | null>
            label="Unit" value={draft.unit} onPick={unit => change({ unit })}
            options={[{ value: null, label: 'Choose' }, ...ergUnits.map(u => ({ value: u, label: pickerTitle(u, store.distanceUnit) }))]}
          />
        </Section>
        <Section footer={`Does the same number mean the same thing on every one of these machines, anywhere? ${draft.kind === 'gymBound'
          ? 'No — so its numbers are kept per machine.' : 'Yes — so its numbers are kept together, at every gym.'}`}>
          <KindPicker names={['Transferable', 'Gym-bound']} kind={draft.kind} onPick={kind => change({ kind })} />
        </Section>
      </div>
    </Sheet>
  );
}
function KindPicker({ names, kind, onPick }: { names: [string, string]; kind: Kind; onPick: (kind: Kind) => void }) {
  return (
    <div class="row">
      <Segmented
        label="Kind" value={kind} onPick={onPick}
        options={[{ value: 'freeWeight', label: names[0] }, { value: 'gymBound', label: names[1] }]}
      />
    </div>
  );
}
function AddButton({ isDisabled, onAdd }: { isDisabled: boolean; onAdd: () => void }) {
  const dismiss = useDismiss();
  return <BarButton label="Add" isProminent isDisabled={isDisabled} onPress={() => { onAdd(); dismiss(); }} />;
}

export function NewGymSheet({ onCreate }: { onCreate: (gymID: string) => void }) {
  const store = useStore();
  const [name, setName] = useState('');
  const near = nearGym(store, name);
  const add = () => { const id = createGym(store, name); if (id) onCreate(id); };
  return (
    <Sheet title="New gym" isShort leading={<CancelButton />} trailing={<AddButton isDisabled={!cleaned(name)} onAdd={add} />}>
      <div class="form">
        <Section footer={near && (
          <span class="near-gym">
            <Icon name="warning" />You already have a gym called {near.name}. Create this one only if it is a different place.
          </span>
        )}>
          <NameField placeholder="Gym name" value={name} isFocused onInput={setName} />
        </Section>
      </div>
    </Sheet>
  );
}

export function EditGroupsSheet() {
  const store = useStore(), { half } = store;
  const groups = groupsOf(store, half);
  const [typed, setTyped] = useState('');
  const [drag, setDrag] = useState<{ from: number; to: number; y: number; by: number; height: number } | null>(null);
  const add = () => { if (createGroup(store, half, typed)) setTyped(''); };
  /** Rows make room for the one in hand. */
  const shift = (i: number) => {
    if (!drag) return 0;
    if (i === drag.from) return drag.by;
    if (i > drag.from && i <= drag.to) return -drag.height;
    return i < drag.from && i >= drag.to ? drag.height : 0;
  };
  return (
    <Sheet title="Groups" trailing={<DoneButton />}>
      <div class="form">
        <Section
          title="Groups"
          footer="Drag to reorder — this is the order the sections appear in. Tap to rename. Deleting a group keeps its exercises and moves them to Ungrouped."
        >
          {groups.map((group, i) => (
            <div key={group.id} class={`row group-row ${drag?.from === i ? 'in-hand' : ''}`} style={{ transform: drag ? `translateY(${shift(i)}px)` : '' }}>
              <button
                type="button" class="remove" aria-label={`Delete ${group.name}`}
                onClick={() => alert({
                  title: `Delete ${group.name}?`, message: group.exercises.length ? 'Its exercises move to Ungrouped.' : undefined,
                  buttons: [cancelButton, { label: 'Delete', role: 'destructive', onPress: () => deleteGroup(store, group) }],
                })}
              ><Icon name="remove" /></button>
              <button
                type="button" class="grow" aria-label={`${group.name}, ${plural(group.exercises.length, 'exercise')}. Renames this group`}
                onClick={() => alert({
                  title: 'Rename group', field: { placeholder: 'Name', value: group.name },
                  buttons: [cancelButton, { label: 'Rename', onPress: name => renameGroup(store, group, name) }],
                })}
              ><span>{group.name}</span><span class="count">{group.exercises.length}</span></button>
              <button
                type="button" class="handle" aria-label={`Move ${group.name}. Use the arrow keys`}
                onKeyDown={event => {
                  const to = i + ({ ArrowUp: -1, ArrowDown: 1 }[event.key] ?? 0);
                  if (to === i || !groups[to]) return;
                  event.preventDefault();
                  moveGroup(store, half, i, to);
                }}
                onPointerDown={event => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setDrag({ from: i, to: i, y: event.clientY, by: 0, height: event.currentTarget.parentElement!.offsetHeight });
                }}
                onPointerMove={event => {
                  if (!drag) return;
                  const by = event.clientY - drag.y;
                  const to = Math.min(groups.length - 1, Math.max(0, drag.from + Math.round(by / drag.height)));
                  setDrag({ ...drag, by, to });
                }}
                onPointerUp={() => { if (drag && drag.to !== drag.from) moveGroup(store, half, drag.from, drag.to); setDrag(null); }}
                onPointerCancel={() => setDrag(null)}
              ><Icon name="handle" /></button>
            </div>
          ))}
        </Section>
        <Section title="Add a group">
          <div class="row add-row">
            <NameField placeholder="Name" value={typed} onInput={setTyped} onEnter={add} />
            <button type="button" class="text-button" disabled={!cleaned(typed)} onClick={add}>Add</button>
          </div>
        </Section>
      </div>
    </Sheet>
  );
}
