import { useLayoutEffect, useReducer, useState } from 'preact/hooks';
import type { Store } from '../store/store';
import type { Sync } from '../store/sync';

/** The one record this page shows, opened before anything is drawn. */
let session: { store: Store; sync: Sync };
export const open = (opened: typeof session) => { session = opened; };
export const theStore = () => session.store;
export const theSync = () => session.sync;

export function useRerender(): () => void {
  const [, bump] = useReducer((n: number, _: void) => n + 1, 0);
  return bump as () => void;
}
// Both listen before the page can do anything else, so no change falls between drawing and listening.
/** The record, drawing the caller again whenever what it says changes. */
export function useStore(): Store {
  const rerender = useRerender();
  useLayoutEffect(() => session.store.subscribe(rerender), []);
  return session.store;
}
export function useSync(): Sync {
  const rerender = useRerender();
  useLayoutEffect(() => session.sync.subscribe(rerender), []);
  return session.sync;
}
/** Whether the account has signed this device out, without a drawing for every sync that comes and goes. */
export function useSignedOut(): boolean {
  const isOut = () => session.sync.state === 'signedOut';
  const [is, set] = useState(isOut);
  useLayoutEffect(() => session.sync.subscribe(() => set(isOut)), []);
  return is;
}
