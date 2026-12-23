import { backupFilename, Refusal } from '../domain/backup';
import { now } from '../domain/dates';
import { fileOf, makeBackup, Restore } from '../models/record';
import { makeBackupAside, readBackup } from './account';
import { alert, cancelButton, inform, toast } from './overlay';
import { goHome } from './route';
import { theStore, theSync } from './session';

/** Lets a file be picked, asks when there is something to lose, and replaces the record with it. */
export function pickBackup() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch {
      return inform("Can't restore", "Chalk couldn't open this file. Nothing was changed.");
    }
    restore(text);
  };
  input.click();
}
/** Fetches a nightly backup and restores it as if it were a file. */
export async function restoreKept(madeAt: number) {
  try {
    restore(fileOf(await readBackup(madeAt), madeAt));
  } catch (error) {
    inform("Can't restore", (error as Error).message);
  }
}
function restore(text: string) {
  try {
    const restore = new Restore(theStore(), text);
    const replace = () => { restore.replace(); goHome(); };
    if (!restore.confirmation) return replace();
    alert({
      title: 'Restore this backup?', message: restore.confirmation,
      buttons: [cancelButton, {
        label: 'Restore', role: 'destructive', onPress: () => void keepAside().then(replace).then(() => toast('Restored')),
      }],
    });
  } catch (error) {
    inform("Can't restore", error instanceof Refusal ? error.message : "Chalk couldn't restore this backup. Nothing was changed.");
  }
}
/** Puts what is about to be replaced among the nightly backups. Without a connection it goes on without. */
async function keepAside() {
  const store = theStore(), sync = theSync();
  const keep = async () => {
    await sync.now();
    if (sync.state === 'synced' && !store.pendingCount) await makeBackupAside();
  };
  await Promise.race([keep().catch(() => {}), new Promise(done => setTimeout(done, 5000))]);
}

/** Through the share sheet on a phone, so it can go to Files; a download everywhere else. */
export async function saveBackup() {
  const file = new File([makeBackup(theStore())], backupFilename(now()), { type: 'application/json' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] });
    } catch (error) {
      if ((error as Error).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
