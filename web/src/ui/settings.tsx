import { useEffect, useState } from 'preact/hooks';
import { spokenHeartRate } from '../domain/endurance-text';
import type { SettingRow } from '../domain/rows';
import { plural } from '../domain/text';
import { zonesFrom } from '../domain/zones';
import { convert, convertConfirmation, isWritten, relabel, unitChangeText, type UnitChange } from '../models/record';
import type { SyncState } from '../store/sync';
import { deleteAccount, signIn, signOut } from './account';
import { PickerRow, Section } from './form';
import { Icon } from './icons';
import { alert, cancelButton, DoneButton, inform, present, Sheet, toast } from './overlay';
import { DevicesSheet, KeptBackupsSheet, ReaderSheet } from './kept';
import { PeopleSheet } from './people';
import { PrivacySheet } from './privacy';
import { pickBackup, saveBackup } from './restore';
import { goHome } from './route';
import { useStore, useSync } from './session';
import { distanceOptions, enter, usePasskey, weightOptions } from './welcome';

export function SettingsSheet() {
  const store = useStore();
  const [bounds, setBounds] = useState<string[]>(() => (store.zones ?? ['', '', '', '']).map(String));
  const read = (bounds: string[]) => zonesFrom(bounds.map(b => (b ? Number(b) : null)));
  // Kept as soon as all four make sense together.
  const type = (at: number, typed: string) => {
    const next = bounds.map((b, i) => (i === at ? typed : b)), zones = read(next);
    setBounds(next);
    if (zones && String(zones) !== String(store.zones)) store.write(w => w.set('heartRateZones', zones satisfies SettingRow['value']));
  };
  const isWrong = bounds.every(b => b.length > 1) && !read(bounds);
  const change = (to: UnitChange) => {
    if (!isWritten(store, to)) return relabel(store, to);
    const text = unitChangeText(to);
    alert({
      title: text.title, message: text.message,
      buttons: [
        { label: text.relabel, onPress: () => relabel(store, to) },
        { label: text.convert, onPress: () => alert({
          title: text.convertTitle, message: convertConfirmation(store, to),
          buttons: [cancelButton, { label: 'Convert', role: 'destructive', onPress: () => { convert(store, to); goHome(); } }],
        }) },
        cancelButton,
      ],
    });
  };
  return (
    <Sheet title="Settings" trailing={<DoneButton />}>
      <div class="form">
        <Section title="Heart-rate zones" footer={isWrong && <span role="alert" class="problem">Each zone starts above the last, within 40–230 bpm.</span>}>
          <p class="row labeled" aria-label={`Zone 1, below ${bounds[0] ? spokenHeartRate(Number(bounds[0])) : 'zone 2'}`}>
            <span>Z1</span><span class="quiet">below {bounds[0] ? `${bounds[0]} bpm` : 'Z2'}</span>
          </p>
          {bounds.map((bound, i) => (
            <label key={i} class="row labeled">
              <span aria-hidden="true">Z{i + 2}</span>
              <span class="bound">
                <input
                  type="text" inputmode="numeric" pattern="[0-9]*" placeholder="–" value={bound} autocomplete="off"
                  aria-label={`Zone ${i + 2} from, in beats per minute`}
                  onInput={event => {
                    const typed = event.currentTarget.value.replace(/\D/g, '').slice(0, 3);
                    event.currentTarget.value = typed;
                    type(i, typed);
                  }}
                /><span class="quiet" aria-hidden="true">bpm</span>
              </span>
            </label>
          ))}
        </Section>
        <Section title="Units">
          <PickerRow label="Weights" options={weightOptions} value={store.weightUnit} onPick={to => change({ of: 'weights', to })} />
          <PickerRow label="Distances" options={distanceOptions} value={store.distanceUnit} onPick={to => change({ of: 'distances', to })} />
        </Section>
        <Section title="Backup">
          <button type="button" class="row action" onClick={() => void saveBackup()}><Icon name="share" />Make a backup</button>
          <button type="button" class="row action" onClick={pickBackup}><Icon name="restore" />Restore from a backup…</button>
          <OpensRow label="Nightly backups" onOpen={() => present(<KeptBackupsSheet />)} />
        </Section>
        <AccountSection />
      </div>
    </Sheet>
  );
}
function OpensRow({ label, onOpen }: { label: string; onOpen: () => void }) {
  return <button type="button" class="row labeled" onClick={onOpen}><span>{label}</span><Icon name="right" class="small" /></button>;
}
const saidOf: Record<SyncState, string> = {
  synced: 'Up to date', syncing: 'Syncing…', offline: 'Offline', signedOut: 'Signed out', failed: "Couldn't sync",
};
function AccountSection() {
  const store = useStore(), sync = useSync(), waiting = store.pendingCount;
  const { isBusy, problem, use } = usePasskey(account => enter(account, sync));
  // What it says is as of now, not of the last try.
  useEffect(() => void sync.now(), []);
  const leave = async () => {
    try {
      await signOut();
    } catch (error) {
      return inform("Can't sign out", (error as Error).message);
    }
    await store.reset(null);
    goHome();
  };
  const askToDelete = () => alert({
    title: 'Delete your account?', message: "Your record, its backups and your way in are deleted at once. This can't be undone.",
    buttons: [cancelButton, { label: 'Delete', role: 'destructive', onPress: async () => {
      try {
        await deleteAccount();
      } catch (error) {
        return inform("Can't delete it", (error as Error).message);
      }
      await store.reset(null);
      goHome();
      toast('Account deleted');
    } }],
  });
  const askToLeave = () => alert({
    title: 'Sign out?',
    message: waiting
      ? `${plural(waiting, 'change')} on this device ${waiting === 1 ? "hasn't" : "haven't"} been synced yet and would be lost. Everything else stays in your account.`
      : 'Your record stays in your account and is removed from this device.',
    buttons: [cancelButton, { label: 'Sign out', role: 'destructive', onPress: () => void leave() }],
  });
  return (
    <Section title="Account" footer={problem && <span role="alert">{problem}</span>}>
      <button type="button" class="row labeled" onClick={() => void sync.now()}>
        <span>Sync</span>
        <span class="quiet" role="status">{saidOf[sync.state]}{waiting > 0 && ` · ${plural(waiting, 'change')} waiting`}</span>
      </button>
      {sync.state === 'signedOut' && (
        <button type="button" class="row action" disabled={isBusy} onClick={() => use(signIn)}><Icon name="person" />Sign in again</button>
      )}
      <OpensRow label="Devices" onOpen={() => present(<DevicesSheet />)} />
      {store.isOwner && <OpensRow label="People" onOpen={() => present(<PeopleSheet />)} />}
      <OpensRow label="Access for Claude" onOpen={() => present(<ReaderSheet />)} />
      <OpensRow label="Privacy" onOpen={() => present(<PrivacySheet />)} />
      <button type="button" class="row action" onClick={askToLeave}><Icon name="signOut" />Sign out</button>
      {store.isOwner === false && <button type="button" class="row action destructive" onClick={askToDelete}><Icon name="trash" />Delete account…</button>}
    </Section>
  );
}
