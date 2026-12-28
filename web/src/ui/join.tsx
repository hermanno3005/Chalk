import { useEffect, useState } from 'preact/hooks';
import { createPasskey, invitedBy, type Invited, type SignInError } from './account';
import { present } from './overlay';
import { PrivacySheet } from './privacy';
import { goHome } from './route';
import { theStore, useSync } from './session';
import { enter, usePasskey, Welcome } from './welcome';

/** What an invite opens: a passkey, and with it an account or the way back into one. */
export function JoinScreen({ invite }: { invite: string }) {
  const sync = useSync(), held = theStore().accountID;
  const [invited, setInvited] = useState<Invited | null>(null);
  const [refusal, setRefusal] = useState<{ message: string; isOver: boolean } | null>(null);
  const { isBusy, problem, use } = usePasskey(async account => { await enter(account, sync); goHome(); });
  const look = () => {
    setRefusal(null);
    // Someone who is in already has only opened their old link again.
    invitedBy(invite).then(setInvited, ({ message, status }: SignInError) => {
      const isOver = status === 410;
      if (isOver && held) goHome();
      else setRefusal({ message, isOver });
    });
  };
  useEffect(look, [invite]);

  const openChalk = <button type="button" class="prominent large" onClick={goHome}>Open Chalk</button>;
  return (
    <main class="screen">
      {refusal ? (
        <Welcome title="Chalk">
          <p role="alert">{refusal.message}</p>
          {refusal.isOver ? openChalk : <button type="button" class="prominent large" onClick={look}>Try again</button>}
        </Welcome>
      ) : !invited ? <Welcome><p class="loading" role="status">Loading…</p></Welcome>
        : held && held !== invited.account ? (
          <Welcome title="This device holds another record"><p>Sign out in Settings first, then open the link again.</p>{openChalk}</Welcome>
        ) : (
          <Welcome
            title={`Welcome, ${invited.name}`}
            foot={<button type="button" class="text-button foot" onClick={() => present(<PrivacySheet />)}>Privacy</button>}
          >
            <button type="button" class="prominent large" disabled={isBusy} onClick={() => use(() => createPasskey({ invite }))}>Create a passkey</button>
            <p class="problem" role="alert">{problem}</p>
          </Welcome>
        )}
    </main>
  );
}
