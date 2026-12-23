import { backupFilename, Refusal } from '../domain/backup';
import { now } from '../domain/dates';
import { makeBackup, Restore } from '../models/record';
import { alert, cancelButton, inform } from './overlay';
import { goHome } from './route';
import { theStore } from './session';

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
    try {
      const restore = new Restore(theStore(), text);
      const replace = () => { restore.replace(); goHome(); };
      if (!restore.confirmation) return replace();
      alert({
        title: 'Restore this backup?', message: restore.confirmation,
        buttons: [cancelButton, { label: 'Restore', role: 'destructive', onPress: replace }],
      });
    } catch (error) {
      inform("Can't restore", error instanceof Refusal ? error.message : "Chalk couldn't restore this backup. Nothing was changed.");
    }
  };
  input.click();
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
