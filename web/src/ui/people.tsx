import { useState } from 'preact/hooks';
import { fromMillis, shortDate } from '../domain/dates';
import { invite, inviteAgain, people, removePerson, type Person } from './account';
import { Section } from './form';
import { Icon } from './icons';
import { Answered, copy, lastUsed, useAnswer } from './kept';
import { alert, cancelButton, inform } from './overlay';

const saidOf = ({ hasJoined, seenAt, invitedUntil }: Person) =>
  (invitedUntil !== null ? `invited until ${shortDate(fromMillis(invitedUntil))}` : hasJoined && seenAt === null ? 'signed out' : lastUsed(seenAt));

/** What goes to them with the link. All that Chalk itself then needn't say. */
const messageFor = ({ hasJoined }: Person, link: string) => (hasJoined
  ? `Your new link into Chalk. It works once, within 7 days. Open it and create a passkey:\n${link}`
  : `Chalk is a log for your training. Open this link in Safari or Chrome and create a passkey. It works once, within 7 days:\n${link}\n\n`
    + 'Then put Chalk on your home screen (iPhone: Share, Add to Home Screen. Android: menu, Add to Home screen), open it there and sign in with the same passkey.');

/** The owner's list of who is in Chalk. */
export function PeopleSheet() {
  const { answer, problem, isBusy, change } = useAnswer<Person[]>(people);
  const [made, setMade] = useState<{ person: Person; link: string } | null>(null);
  const make = (run: () => Promise<{ link: string; people: Person[] }>, known: Person[], id?: string) => change(async () => {
    const { link, people } = await run();
    const person = people.find(p => (id ? p.id === id : !known.some(k => k.id === p.id)));
    setMade(person ? { person, link } : null);
    return people;
  });
  const askForName = (known: Person[]) => alert({
    title: 'Invite someone', field: { placeholder: 'Name' },
    buttons: [cancelButton, { label: 'Make a link', onPress: typed => { if (typed.trim()) void make(() => invite(typed), known); } }],
  });
  const askToRemove = (person: Person) => alert({
    title: `Remove ${person.name}?`,
    message: person.hasJoined ? "Their account and everything they logged are deleted at once. This can't be undone." : 'Their link stops working.',
    buttons: [cancelButton, {
      label: 'Remove', role: 'destructive', onPress: () => void change(async () => {
        const left = await removePerson(person.id);
        setMade(null);
        return left;
      }),
    }],
  });
  const open = (person: Person, known: Person[]) => alert({
    title: person.name, message: person.hasJoined ? 'A new link lets them make a new passkey for their own record.' : undefined,
    buttons: [
      { label: 'Make a new link', onPress: () => void make(() => inviteAgain(person.id), known, person.id) },
      { label: 'Remove…', role: 'destructive', onPress: () => askToRemove(person) },
      cancelButton,
    ],
  });
  const share = (text: string) => navigator.share({ text }).catch(error => {
    if ((error as Error).name !== 'AbortError') inform("Can't share", 'Copy the message instead.');
  });
  return (
    <Answered title="People" answer={answer} problem={problem}>
      {all => (
        <>
          <Section>
            {all.map(person => (
              <button key={person.id} type="button" class="row labeled" disabled={isBusy} onClick={() => open(person, all)}>
                <span>{person.name}</span><span class="quiet">{saidOf(person)}</span>
              </button>
            ))}
            <button type="button" class="row action" disabled={isBusy} onClick={() => askForName(all)}><Icon name="plus" />Invite someone…</button>
          </Section>
          {made && (
            <Section title={`Link for ${made.person.name}, shown once`}>
              <p class="row link">{made.link}</p>
              {'share' in navigator && (
                <button type="button" class="row action" onClick={() => void share(messageFor(made.person, made.link))}><Icon name="share" />Share…</button>
              )}
              <button type="button" class="row action" onClick={() => void copy(messageFor(made.person, made.link))}><Icon name="copy" />Copy message</button>
            </Section>
          )}
        </>
      )}
    </Answered>
  );
}
