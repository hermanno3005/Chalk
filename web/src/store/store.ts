import { buildGraph, takeEntries, type Graph, type Gym } from '../domain/graph';
import {
  collections, entryRow, exerciseRow, machineRow,
  type Collection, type DistanceUnit, type EntryRow, type Half, type Rows,
  type SettingID, type WeightUnit,
} from '../domain/rows';
import { zonesFrom, type Zones } from '../domain/zones';
import { freshMeta, LocalDB, type Meta, type StoredRow } from './db';

/** What belongs to this device and is never synced. */
export type Prefs = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface Write {
  put<C extends Collection>(collection: C, row: Rows[C]): void;
  patch<C extends Collection>(collection: C, id: string, fields: Partial<Rows[C]>): void;
  remove(collection: Collection, id: string): void;
  set(id: SettingID, value: unknown): void;
}

const keyOf = (row: { collection: Collection; id: string }) => `${row.collection}/${row.id}`;
/** What a row written before a field existed holds there. */
const blanks: Partial<Record<Collection, object>> = {
  exercise: exerciseRow({ id: '' }), machine: machineRow({ id: '', exerciseId: '' }), entry: entryRow({ id: '', exerciseId: '', date: 0 }),
};
function filled(collection: Collection, data: object): object {
  const blank = blanks[collection];
  for (const field in blank) if (!(field in data)) return { ...blank, ...data };
  return data;
}
const saysTheSame = (a: StoredRow, b: StoredRow) => a.data === b.data || JSON.stringify(a.data) === JSON.stringify(b.data);

/**
 * The record, held in memory, kept on the device, and synced by `Sync`. A write shows at once and
 * lands on the device as one transaction; the account hears of it later.
 */
export class Store {
  private rows = new Map<string, StoredRow>();
  /** Those of them the account hasn't taken yet. */
  private waiting = new Map<string, StoredRow>();
  private tables = emptyTables();
  private meta: Meta = freshMeta;
  private joined: Graph | null = null;
  private listeners = new Set<() => void>();
  private saving: Promise<unknown> = Promise.resolve();
  /** Tells the other tabs. */
  private readonly channel: BroadcastChannel;
  /** Counts the changes to what the record says, `today` among it. */
  revision = 0;
  /** Set when this device refused to keep a change. */
  failure: string | null = null;
  /** Called after a change made here, so it can be synced. */
  onLocalChange: () => void = () => {};

  /** Called when another tab has emptied this device. */
  onReset: () => void = () => {};

  private constructor(private readonly db: LocalDB, private readonly prefs: Prefs) {
    this.channel = new BroadcastChannel(db.name);
  }

  static async open(db: LocalDB, prefs: Prefs): Promise<Store> {
    const store = new Store(db, prefs);
    const { rows, meta } = await db.load();
    store.take(rows, meta);
    store.channel.onmessage = ({ data }) => {
      if (data === 'reset') store.onReset();
      else store.take(data.rows, data.meta ?? store.meta);
    };
    return store;
  }

  // MARK: reading

  get graph(): Graph {
    return (this.joined ??= buildGraph({
      group: this.tables.group.values(), gym: this.tables.gym.values(), exercise: this.tables.exercise.values(),
      machine: this.tables.machine.values(), entry: this.tables.entry.values(), alias: this.tables.alias.values(),
    }));
  }
  row<C extends Collection>(collection: C, id: string): Rows[C] | undefined {
    return this.tables[collection].get(id);
  }
  ids(collection: Collection): string[] { return [...this.tables[collection].keys()]; }
  setting(id: SettingID): unknown { return this.row('setting', id)?.value; }
  get zones(): Zones | null { return zonesFrom(this.setting('heartRateZones')); }
  get weightUnit(): WeightUnit { return this.setting('weightUnit') === 'lb' ? 'lb' : 'kg'; }
  get distanceUnit(): DistanceUnit { return this.setting('distanceUnit') === 'mi' ? 'mi' : 'km'; }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  // MARK: this device's own

  get half(): Half { return this.prefs.getItem('chalk.half') === 'endurance' ? 'endurance' : 'strength'; }
  set half(half: Half) {
    this.prefs.setItem('chalk.half', half);
    this.changed();
  }
  /** The gym you are at, unless it has been archived or is gone. */
  get currentGym(): Gym | null {
    const gym = this.graph.gyms.get(this.prefs.getItem('chalk.currentGym') ?? '');
    return gym && !gym.isArchived ? gym : null;
  }
  selectGym(id: string | null) {
    if (id === null) this.prefs.removeItem('chalk.currentGym');
    else this.prefs.setItem('chalk.currentGym', id);
    this.changed();
  }

  // MARK: writing

  write(change: (w: Write) => void) {
    const changes = new Map<string, StoredRow>();
    const stage = (collection: Collection, id: string, data: StoredRow['data']) => {
      const key = keyOf({ collection, id });
      // Never behind what this device has already seen, whatever its clock says.
      const changedAt = Math.max(Date.now(), (this.rows.get(key)?.changedAt ?? 0) + 1);
      changes.set(key, { collection, id, data, changedAt, pending: true });
    };
    const current = (collection: Collection, id: string) => {
      const staged = changes.get(keyOf({ collection, id }));
      return staged ? staged.data : (this.tables[collection].get(id) as object | undefined) ?? null;
    };
    change({
      put: (collection, row) => stage(collection, row.id, { ...row }),
      patch: (collection, id, fields) => {
        const row = current(collection, id);
        if (row) stage(collection, id, { ...row, ...fields });
      },
      remove: (collection, id) => { if (current(collection, id)) stage(collection, id, null); },
      set: (id, value) => {
        if (value !== null) stage('setting', id, { id, value });
        else if (current('setting', id)) stage('setting', id, null);
      },
    });
    if (!changes.size) return;
    const rows = [...changes.values()];
    this.take(rows);
    this.keep(rows);
    this.onLocalChange();
  }

  private take(rows: StoredRow[], meta = this.meta) {
    const isRead = ({ accountID, cursor }: Meta) => `${accountID} ${cursor !== null}`;
    let isNews = isRead(meta) !== isRead(this.meta), onlyEntries = true;
    this.meta = meta;
    const entries: { id: string; row: EntryRow | null }[] = [];
    for (const row of rows) {
      const key = keyOf(row), held = this.rows.get(key);
      this.rows.set(key, row);
      if (row.pending) this.waiting.set(key, row); else this.waiting.delete(key);
      const table = this.tables[row.collection] as Map<string, unknown> | undefined;
      // That the account has taken a row changes nothing about what the record says.
      if (!table || (held && saysTheSame(held, row))) continue;
      isNews = true;
      const data = row.data && filled(row.collection, row.data);
      if (data) table.set(row.id, data); else table.delete(row.id);
      if (row.collection === 'entry') entries.push({ id: row.id, row: data as EntryRow | null });
      else if (row.collection !== 'setting') onlyEntries = false;
    }
    if (!isNews) return;
    if (this.joined && !(onlyEntries && takeEntries(this.joined, entries))) this.joined = null;
    this.revision++;
    this.changed();
  }
  private keep(rows: StoredRow[], meta?: Meta) {
    this.channel.postMessage({ rows, meta });
    const saved = this.db.save(rows, meta);
    this.saving = Promise.allSettled([this.saving, saved]);
    saved.catch(() => {
      this.failure = "Chalk couldn't keep that on this device. Free some space, then try again.";
      this.changed();
    });
    return saved;
  }
  private changed() { for (const listener of [...this.listeners]) listener(); }
  /** Another day has begun, so what was done today was done yesterday. */
  newDay() { this.revision++; this.changed(); }
  /** Resolves once everything written so far is on the device. */
  async settled() { await this.saving; }
  clearFailure() { this.failure = null; this.changed(); }

  // MARK: syncing

  get accountID() { return this.meta.accountID; }
  /** Whether it is the owner's, or `null` before the account has said so. */
  get isOwner(): boolean | null {
    const said = this.prefs.getItem('chalk.isOwner');
    return said === null ? null : said === 'yes';
  }
  set isOwner(is: boolean) {
    if (is === this.isOwner) return;
    this.prefs.setItem('chalk.isOwner', is ? 'yes' : 'no');
    this.changed();
  }
  /** How far into the account's changes this device has read; `null` before the first time. */
  get cursor() { return this.meta.cursor; }
  get pendingCount() { return this.waiting.size; }
  pending(limit: number): StoredRow[] {
    const rows: StoredRow[] = [];
    for (const row of this.waiting.values()) if (rows.push(row) === limit) break;
    return rows;
  }
  /** Takes the account's answer: `sent` has arrived there, `received` is what it holds that is new here. */
  async receive(sent: StoredRow[], received: Omit<StoredRow, 'pending'>[], cursor: number) {
    const rows = new Map<string, StoredRow>();
    for (const row of sent) {
      const key = keyOf(row);
      // Changed again while it was on its way: that change still has to go.
      if (this.rows.get(key)?.changedAt === row.changedAt) rows.set(key, { ...row, pending: false });
    }
    for (const row of received) {
      const key = keyOf(row);
      const mine = rows.get(key) ?? this.rows.get(key);
      // What was just sent comes back as well.
      if (mine && !mine.pending && mine.changedAt === row.changedAt && saysTheSame(mine, { ...row, pending: false })) continue;
      if (!mine?.pending || mine.changedAt <= row.changedAt) rows.set(key, { ...row, pending: false });
    }
    if (!rows.size && cursor === this.meta.cursor) return;
    const meta = { ...this.meta, cursor };
    this.take([...rows.values()], meta);
    await this.keep([...rows.values()], meta);
  }
  /** The account has gone back to an older copy of itself: offer it everything held here. */
  async offerEverything() {
    const rows = [...this.rows.values()].map(row => ({ ...row, pending: true }));
    this.take(rows, { ...this.meta, cursor: 0 });
    await this.keep(rows, this.meta);
  }
  /** Empties this device, for signing out or for another account. */
  async reset(accountID: string | null) {
    this.rows.clear();
    this.waiting.clear();
    this.tables = emptyTables();
    this.joined = null;
    this.revision++;
    this.meta = { accountID, cursor: null };
    this.prefs.removeItem('chalk.currentGym');
    this.prefs.removeItem('chalk.isOwner');
    this.changed();
    await this.settled();
    await this.db.reset(this.meta);
    this.channel.postMessage('reset');
  }
}

function emptyTables(): { [C in Collection]: Map<string, Rows[C]> } {
  return Object.fromEntries(collections.map(c => [c, new Map()])) as never;
}
