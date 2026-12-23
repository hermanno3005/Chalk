import { Component, type ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { needsUnits, prepareRecord } from '../models/library';
import { DetailScreen } from './detail';
import { LibraryScreen } from './library';
import { inform, OverlayHost, Toast } from './overlay';
import { useRoute } from './route';
import { useSignedOut, useStore } from './session';
import { FirstSyncScreen, OnboardingScreen, SignInScreen } from './welcome';

export function App() {
  return (
    <Rescue>
      <Screens />
      <OverlayHost />
      <Toast />
    </Rescue>
  );
}
function Screens() {
  const store = useStore(), isSignedOut = useSignedOut(), route = useRoute();
  // The groups are suggested only once the account has said whether it has any.
  const isRead = store.accountID !== null && store.cursor !== null;
  useEffect(() => { if (isRead) prepareRecord(store); }, [isRead, store.accountID]);
  useEffect(() => {
    if (!store.failure) return;
    inform("Couldn't save", store.failure);
    store.clearFailure();
  }, [store.failure]);

  if (!store.accountID) return <SignInScreen />;
  if (!isRead) return isSignedOut ? <SignInScreen /> : <FirstSyncScreen />;
  if (needsUnits(store)) return <OnboardingScreen />;
  return (
    <>
      <LibraryScreen isBehind={route !== null} />
      {route && <DetailScreen key={route} exerciseID={route} />}
    </>
  );
}

/** Nothing typed is lost to a screen that can't be drawn: it is on the device already. */
class Rescue extends Component<{ children: ComponentChildren }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error(error); }
  render() {
    return this.state.failed ? <Broken detail="Everything you logged is still here. Open Chalk again to go on." /> : this.props.children;
  }
}
export function Broken({ detail }: { detail: string }) {
  return (
    <main class="screen">
      <div class="welcome">
        <div class="welcome-middle">
          <h1>Something went wrong</h1><p>{detail}</p>
          <button type="button" class="prominent large" onClick={() => location.assign('/')}>Open again</button>
        </div>
      </div>
    </main>
  );
}
