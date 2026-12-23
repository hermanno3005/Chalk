import { machineName, type Gym, type Machine } from '../domain/graph';
import { matchOnMove, matchOnRename, matchWarning, moveQuestion, type ModelMatch } from '../domain/name-match';
import { plural } from '../domain/text';
import {
  archiveGym, canDeleteGym, deleteGym, machinesAt, MachineMerge, managedGyms, mergeTargets, moveMachine, moveTargets,
  pickableGyms, renameGym, renameMachine,
} from '../models/gyms';
import type { Store } from '../store/store';
import { NewGymSheet } from './create';
import { Section, SwipeRow } from './form';
import { Icon } from './icons';
import { alert, cancelButton, DoneButton, openMenu, present, Sheet, type MenuSection } from './overlay';
import { SettingsSheet } from './settings';
import { useStore } from './session';

/** The overflow's part both halves share: which gym you are at, and settings. */
export function sharedOverflow(store: Store): MenuSection[] {
  const { currentGym } = store;
  return [
    {
      items: [{
        label: currentGym?.name ?? 'Gym', icon: 'building',
        submenu: [
          { items: pickableGyms(store).map(g => ({ label: g.name, isChecked: g.id === currentGym?.id, onPick: () => store.selectGym(g.id) })) },
          { items: [
            { label: 'New gym…', icon: 'plus', onPick: () => present(<NewGymSheet onCreate={id => store.selectGym(id)} />) },
            { label: 'Manage gyms…', icon: 'building', onPick: () => present(<ManageGymsSheet />) },
          ] },
        ],
      }],
    },
    { items: [{ label: 'Settings…', icon: 'gear', onPick: () => present(<SettingsSheet />) }] },
  ];
}

function ManageGymsSheet() {
  const store = useStore(), { inUse, archived } = managedGyms(store);
  const row = (gym: Gym) => (
    <SwipeRow
      key={gym.id} name={gym.name}
      actions={[
        ...(gym.isArchived ? [] : [{ label: 'Archive', icon: 'archive' as const, onPick: () => archiveGym(store, gym) }]),
        ...(canDeleteGym(gym) ? [{ label: 'Delete', icon: 'trash' as const, isDestructive: true, onPick: () => deleteGym(store, gym) }] : []),
      ]}
    >
      <button
        type="button" class="row grow" aria-label={`${gym.name}. Renames this gym`}
        onClick={() => alert({
          title: 'Rename gym', field: { placeholder: 'Name', value: gym.name },
          buttons: [cancelButton, { label: 'Rename', onPress: name => renameGym(store, gym, name) }],
        })}
      >{gym.name}</button>
      <button
        type="button" class="row machine-count" aria-label={`${plural(gym.machines.length, 'machine')}. Shows the machines at ${gym.name}`}
        onClick={() => present(<GymMachinesSheet gymID={gym.id} />)}
      ><span class="count">{gym.machines.length}</span><Icon name="right" class="small" /></button>
    </SwipeRow>
  );
  return (
    <Sheet title="Gyms" trailing={<DoneButton />}>
      <div class="form">
        {inUse.length + archived.length === 0 ? (
          <Section><p class="row quiet">No gyms yet. One is created the first time you log on a machine, or from New gym… in the same menu you opened this from.</p></Section>
        ) : (
          <Section
            title="Gyms"
            footer="Tap to rename — a gym is remembered by identity, so renaming one costs its history nothing. Swipe to archive: an archived gym keeps every entry it holds and comes back the moment you log there again."
          >{inUse.map(row)}</Section>
        )}
        {archived.length > 0 && <Section title="Archived">{archived.map(row)}</Section>}
      </div>
    </Sheet>
  );
}

function GymMachinesSheet({ gymID }: { gymID: string }) {
  const store = useStore(), gym = store.graph.gyms.get(gymID);
  if (!gym) return null;
  const sections = machinesAt(gym);
  return (
    <Sheet title={gym.name} trailing={<DoneButton />}>
      <div class="form">
        {!sections.length && <Section><p class="row quiet">No machines here yet.</p></Section>}
        {sections.map(({ title, machines }) => (
          <Section key={title} title={title}>
            {machines.map(machine => (
              <button
                type="button" key={machine.id} class="row stacked" aria-haspopup="menu"
                onClick={event => openMenu(event, machineName(machine), machineActions(store, gym, machine))}
              ><span>{machine.exercise.name}</span><span class="caption">{machineName(machine)}</span></button>
            ))}
          </Section>
        ))}
      </div>
    </Sheet>
  );
}
function machineActions(store: Store, gym: Gym, machine: Machine): MenuSection[] {
  const targets = moveTargets(store, gym), siblings = mergeTargets(machine);
  const mergeInto = (sibling: Machine) => askToMerge(store, machine, sibling);
  return [{ items: [
    {
      label: 'Rename…', icon: 'pencil',
      onPick: () => alert({
        title: 'Rename machine', field: { placeholder: 'Name', value: machine.label ?? '' },
        buttons: [cancelButton, { label: 'Rename', onPress: name => {
          const match = matchOnRename(machine, name);
          if (match) askAboutName(store, machine, match, mergeInto); else renameMachine(store, machine, name);
        } }],
      }),
    },
    ...(targets.length ? [{
      label: 'Move to another gym…', icon: 'arrowRight' as const,
      submenu: [{ items: targets.map(target => ({ label: target.name, onPick: () => {
        const match = matchOnMove(machine, target);
        if (!match) return moveMachine(store, machine, target);
        alert({
          title: moveQuestion(match),
          buttons: [
            { label: 'Merge', onPress: () => mergeInto(match.existing) },
            { label: 'Move anyway', onPress: () => moveMachine(store, machine, target) }, cancelButton,
          ],
        });
      } })) }],
    }] : []),
    ...(siblings.length ? [{
      label: 'Merge into…', icon: 'merge' as const,
      submenu: [{ items: siblings.map(sibling => ({ label: machineName(sibling), onPick: () => mergeInto(sibling) })) }],
    }] : []),
  ] }];
}
function askAboutName(store: Store, machine: Machine, match: ModelMatch, mergeInto: (sibling: Machine) => void) {
  const spelling = machineName(match.existing);
  alert({
    title: matchWarning(match),
    buttons: [
      match.isSameGym
        ? { label: `Merge into ${spelling}`, onPress: () => mergeInto(match.existing) }
        : { label: `Use ${spelling}`, onPress: () => renameMachine(store, machine, spelling) },
      { label: `Keep “${match.typed}”`, role: 'cancel', onPress: () => renameMachine(store, machine, match.typed) },
    ],
  });
}
function askToMerge(store: Store, loser: Machine, sibling: Machine) {
  const merge = new MachineMerge(loser, sibling, store.distanceUnit);
  alert({
    title: merge.question, message: merge.detail,
    buttons: [{ label: 'Merge', role: 'destructive', onPress: () => merge.merge(store) }, cancelButton],
  });
}
