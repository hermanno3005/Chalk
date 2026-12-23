import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { fromMillis, relativeDay, shortDate, timeOfDay } from '../domain/dates';
import { entriesText } from '../domain/text';
import {
  devices, endReader, keptBackups, newReaderLink, reader, signOutDevices, type Device, type KeptBackup, type Reader,
} from './account';
import { Section } from './form';
import { Icon } from './icons';
import { alert, cancelButton, DoneButton, inform, Sheet, toast } from './overlay';
import { restoreKept } from './restore';

// What the account keeps besides the record. Unlike the record it is on the server alone, so these need a connection.

/** What the server answers, once it has. Whatever changes it goes through `change`. */
function useAnswer<T>(ask: () => Promise<T>) {
  const [answer, setAnswer] = useState<{ value: T } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isBusy, setBusy] = useState(false);
  useEffect(() => { ask().then(value => setAnswer({ value }), error => setProblem((error as Error).message)); }, []);
  const change = async (run: () => Promise<T>) => {
    setBusy(true);
    try {
      setAnswer({ value: await run() });
    } catch (error) {
      inform("That didn't work", (error as Error).message);
    }
    setBusy(false);
  };
  return { answer, problem, isBusy, change };
}
function Answered<T>({ title, answer, problem, children }: {
  title: string; answer: { value: T } | null; problem: string | null; children: (value: T) => ComponentChildren;
}) {
  return (
    <Sheet title={title} trailing={<DoneButton />}>
      <div class="form">
        {answer ? children(answer.value) : <p class="row quiet" role="status">{problem ?? 'One moment…'}</p>}
      </div>
    </Sheet>
  );
}
const lastUsed = (at: number | null) => (at === null ? 'not used yet' : `last used ${relativeDay(fromMillis(at))}`);
const capitalised = (text: string) => text[0].toUpperCase() + text.slice(1);

export function KeptBackupsSheet() {
  const { answer, problem } = useAnswer<KeptBackup[]>(keptBackups);
  return (
    <Answered title="Nightly backups" answer={answer} problem={problem}>
      {backups => (
        <Section footer="Your account keeps the last 30, one for each night after a change, and one from before each restore. They are kept with your record, so keep a file of your own now and then too.">
          {!backups.length && <p class="row quiet">None yet. The first is made tonight.</p>}
          {backups.map(({ madeAt, entries }) => {
            const at = fromMillis(madeAt), when = `${capitalised(relativeDay(at))} · ${timeOfDay(at)}`;
            return (
              <button
                type="button" key={madeAt} class="row labeled" aria-label={`${when}, ${entriesText(entries)}. Restores this backup`}
                onClick={() => void restoreKept(madeAt)}
              ><span>{when}</span><span class="quiet">{entriesText(entries)}</span></button>
            );
          })}
        </Section>
      )}
    </Answered>
  );
}

export function DevicesSheet() {
  const { answer, problem, isBusy, change } = useAnswer<Device[]>(devices);
  const ask = (title: string, id?: string) => alert({
    title, message: 'It can no longer read or change your account. What it already holds stays on it until Chalk is removed there.',
    buttons: [cancelButton, { label: 'Sign Out', role: 'destructive', onPress: () => void change(() => signOutDevices(id)) }],
  });
  return (
    <Answered title="Devices" answer={answer} problem={problem}>
      {all => (
        <>
          <Section footer="Everywhere you are signed in. Touch one to sign it out.">
            {all.map(({ id, name, seenAt, isThis }) => {
              const said = name ?? 'Signed in before devices had names';
              return isThis
                ? <p key={id} class="row labeled"><span>{said}</span><span class="quiet">this device</span></p>
                : (
                  <button
                    type="button" key={id} class="row labeled" disabled={isBusy} aria-label={`${said}, ${lastUsed(seenAt)}. Signs it out`}
                    onClick={() => ask(`Sign out ${name ?? 'this device'}?`, id)}
                  ><span>{said}</span><span class="quiet">{seenAt === null ? '' : relativeDay(fromMillis(seenAt))}</span></button>
                );
            })}
          </Section>
          {all.length > 1 && (
            <Section>
              <button type="button" class="row action destructive" disabled={isBusy} onClick={() => ask('Sign out everywhere else?')}>
                <Icon name="signOut" />Sign out everywhere else
              </button>
            </Section>
          )}
        </>
      )}
    </Answered>
  );
}

export function ReaderSheet() {
  const { answer, problem, isBusy, change } = useAnswer<Reader | null>(reader);
  const [link, setLink] = useState<string | null>(null);
  const make = () => change(async () => { setLink(await newReaderLink()); return reader(); });
  const askForNew = () => alert({
    title: 'Make a new link?', message: 'The link there is now stops working.',
    buttons: [cancelButton, { label: 'Make', onPress: () => void make() }],
  });
  const askToEnd = () => alert({
    title: 'Turn off access?', message: 'The link stops working at once.',
    buttons: [cancelButton, {
      label: 'Turn Off', role: 'destructive', onPress: () => void change(async () => { await endReader(); setLink(null); return null; }),
    }],
  });
  const copy = () => navigator.clipboard.writeText(link!).then(() => toast('Copied'), () => inform("Can't copy", 'Select the link and copy it by hand.'));
  return (
    <Answered title="Access for Claude" answer={answer} problem={problem}>
      {current => (
        <>
          <Section footer="A private link that lets Claude read your training, so you can ask about it. It can't change anything. Whoever has the link can read everything you logged, so treat it like a password.">
            {current ? (
              <p class="row labeled"><span>On</span><span class="quiet">{`since ${shortDate(fromMillis(current.createdAt))} · ${lastUsed(current.seenAt)}`}</span></p>
            ) : (
              <button type="button" class="row action" disabled={isBusy} onClick={() => void make()}><Icon name="plus" />Make a link</button>
            )}
          </Section>
          {link && (
            <Section title="Your link" footer="It is shown only now. On claude.ai, open Settings, then Connectors, add a custom connector and paste it as the address.">
              <p class="row link">{link}</p>
              <button type="button" class="row action" onClick={() => void copy()}><Icon name="share" />Copy link</button>
            </Section>
          )}
          {current && (
            <Section>
              {!link && <button type="button" class="row action" disabled={isBusy} onClick={askForNew}><Icon name="plus" />Make a new link…</button>}
              <button type="button" class="row action destructive" disabled={isBusy} onClick={askToEnd}><Icon name="trash" />Turn off</button>
            </Section>
          )}
        </>
      )}
    </Answered>
  );
}
