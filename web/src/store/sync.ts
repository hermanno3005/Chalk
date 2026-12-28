import type { StoredRow } from './db';
import type { Store } from './store';

const batchSize = 500;

export type SyncState = 'synced' | 'syncing' | 'offline' | 'signedOut' | 'failed';
export interface SyncAnswer { cursor: number; more: boolean; reset: boolean; isOwner: boolean; changes: Omit<StoredRow, 'pending'>[] }

/** Keeps the device and the account the same, whenever there is a connection. */
export class Sync {
  state: SyncState = 'synced';
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly store: Store, private readonly request: typeof fetch = (...args) => fetch(...args)) {
    store.onLocalChange = () => this.soon();
  }

  /** Watches for a connection and for Chalk coming back into view. */
  start() {
    addEventListener('online', () => void this.now());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void this.now(); });
    // A phone doesn't always say that it is back online, so with something waiting it is tried more often.
    let ticks = 0;
    setInterval(() => {
      const isDue = ++ticks % 6 === 0 || this.state === 'offline' || this.state === 'failed';
      if (isDue && !document.hidden) void this.now();
    }, 10_000);
    void this.now();
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  /** Shortly, so a merge or a block goes up in one go. */
  soon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.now(), 400);
  }
  now(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.onlyHere(() => this.run()).finally(() => {
      this.running = null;
      if (this.again) {
        this.again = false;
        void this.now();
      }
    });
    return this.running;
  }
  /** One tab at a time. */
  private async onlyHere(run: () => Promise<void>) {
    if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request('chalk-sync', run);
    else await run();
  }

  private async run() {
    const { store } = this;
    if (!store.accountID) return;
    this.show('syncing');
    // The first time, the pages are held back until the record is whole: half of one has no units, or the wrong exercise on top.
    let cursor = store.cursor;
    const isFirst = cursor === null, held: SyncAnswer['changes'] = [];
    try {
      for (let more = true; more;) {
        const account: string | null = store.accountID;
        const isReading = isFirst && store.cursor === null;
        if (!isReading) cursor = store.cursor;
        const sent = isReading ? [] : store.pending(batchSize);
        const response = await this.request('/api/sync', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            account, cursor: cursor ?? 0,
            changes: sent.map(({ collection, id, data, changedAt }) => ({ collection, id, data, changedAt })),
          }),
        });
        if (response.status === 401 || response.status === 409) return this.show('signedOut');
        if (!response.ok) return this.show('failed');
        const answer = await response.json() as SyncAnswer;
        if (store.accountID !== account) return;
        store.isOwner = answer.isOwner;
        if (isReading) {
          held.push(...answer.changes);
          cursor = answer.cursor;
          if (answer.more) continue;
          await store.receive([], held, answer.cursor);
        } else if (answer.reset) await store.offerEverything();
        else await store.receive(sent, answer.changes, answer.cursor);
        // Fewer are waiting now.
        if (sent.length) this.tell();
        more = answer.reset || answer.more || store.pendingCount > 0;
      }
      this.show('synced');
    } catch {
      this.show('offline');
    }
  }
  private show(state: SyncState) {
    if (state === this.state) return;
    this.state = state;
    this.tell();
  }
  private tell() { for (const listener of [...this.listeners]) listener(); }
}
