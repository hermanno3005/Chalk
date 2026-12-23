import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { DistanceUnit, Half, WeightUnit } from '../domain/rows';
import { distanceName, distanceUnits, spokenDistanceName, weightName, weightUnits } from '../domain/units';
import { createPasskey, signIn, SignInError } from './account';
import { Segmented } from './form';
import { pickBackup } from './restore';
import { theStore, useSync } from './session';

function Welcome({ title, detail, children, foot }: {
  title: string; detail?: string; children?: ComponentChildren; foot?: ComponentChildren;
}) {
  return (
    <div class="welcome">
      <div class="welcome-middle">
        <h1>{title}</h1>
        {detail && <p>{detail}</p>}
        {children}
      </div>
      {foot}
    </div>
  );
}

/** Uses a passkey, and says what went wrong when it does. */
export function usePasskey(onSignedIn: (accountID: string) => Promise<void>) {
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const use = async (ceremony: () => Promise<string>) => {
    setBusy(true);
    setProblem(null);
    try {
      await onSignedIn(await ceremony());
    } catch (error) {
      setProblem(error instanceof SignInError ? error.message : "Chalk couldn't sign in. Try again.");
    }
    setBusy(false);
  };
  return { isBusy, problem, use };
}
/** Takes the account this passkey belongs to, emptying the device first when it held another. */
export async function enter(accountID: string, sync: { now(): Promise<void> }) {
  const store = theStore();
  if (store.accountID !== accountID) await store.reset(accountID);
  void sync.now();
}

export function SignInScreen() {
  const sync = useSync();
  const { isBusy, problem, use } = usePasskey(account => enter(account, sync));
  const [isFirst, setFirst] = useState(false);
  const [code, setCode] = useState('');
  return (
    <main class="screen">
      <Welcome
        title="Chalk"
        foot={(
          <button type="button" class="text-button foot" onClick={() => setFirst(!isFirst)}>
            {isFirst ? 'I already have a passkey' : 'Set up with a setup code…'}
          </button>
        )}
      >
        {isFirst ? (
          <form class="setup" onSubmit={event => { event.preventDefault(); void use(() => createPasskey(code)); }}>
            <input
              type="password" class="setup-code" aria-label="Setup code" placeholder="Setup code" value={code}
              autocomplete="off" onInput={event => setCode(event.currentTarget.value)}
            />
            <button type="submit" class="prominent large" disabled={isBusy || !code.trim()}>Create a passkey</button>
          </form>
        ) : (
          <button type="button" class="prominent large" disabled={isBusy} onClick={() => use(signIn)}>Sign in with a passkey</button>
        )}
        <p class="problem" role="alert">{problem}</p>
      </Welcome>
    </main>
  );
}

/** Before the account has been read for the first time there is nothing to show yet. */
export function FirstSyncScreen() {
  const sync = useSync(), isStuck = sync.state === 'offline' || sync.state === 'failed';
  return (
    <main class="screen">
      <Welcome
        title={isStuck ? 'Not here yet' : 'One moment'}
        detail={isStuck ? "Chalk couldn't fetch your record." : undefined}
      >
        {isStuck && <button type="button" class="prominent large" onClick={() => void sync.now()}>Try again</button>}
      </Welcome>
    </main>
  );
}

export const weightOptions = weightUnits.map(value => ({ value, label: value as string, spoken: weightName(value) }));
export const distanceOptions = distanceUnits.map(value => ({ value, label: distanceName(value), spoken: spokenDistanceName(value) }));

export function OnboardingScreen() {
  const [weightUnit, setWeightUnit] = useState<WeightUnit>('kg');
  const [distanceUnit, setDistanceUnit] = useState<DistanceUnit>('km');
  const pick = () => theStore().write(w => { w.set('weightUnit', weightUnit); w.set('distanceUnit', distanceUnit); });
  return (
    <main class="screen">
      <Welcome
        title="Pick your units"
        foot={<button type="button" class="text-button foot" onClick={() => pickBackup()}>Restore from a backup…</button>}
      >
        <div class="units">
          <span aria-hidden="true">Weights</span>
          <Segmented label="Weights" options={weightOptions} value={weightUnit} onPick={setWeightUnit} />
          <span aria-hidden="true">Distances</span>
          <Segmented label="Distances" options={distanceOptions} value={distanceUnit} onPick={setDistanceUnit} />
        </div>
        <button type="button" class="prominent large" onClick={pick}>Continue</button>
      </Welcome>
    </main>
  );
}

export function EmptyLibrary({ half, onCreate }: { half: Half; onCreate: () => void }) {
  return half === 'strength' ? (
    <Welcome
      title="Keep the exercises you actually do"
    ><button type="button" class="prominent large" onClick={onCreate}>Add your first exercise</button></Welcome>
  ) : (
    <Welcome
      title="Calibrate the machines you train on"
    ><button type="button" class="prominent large" onClick={onCreate}>Add your first erg</button></Welcome>
  );
}
