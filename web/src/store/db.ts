import type { Collection } from '../domain/rows';

/** One row as this device holds it. No data is a row that was deleted, kept until the account knows. */
export interface StoredRow {
  collection: Collection;
  id: string;
  data: Record<string, unknown> | null;
  /** When it was last changed, in milliseconds: the later change wins (ADR-0011). */
  changedAt: number;
  /** Changed here and not yet taken by the account. */
  pending: boolean;
}
export interface Meta { accountID: string | null; cursor: number | null }
export const freshMeta: Meta = { accountID: null, cursor: null };

/** Committed at once rather than when the page gets round to it, so closing Chalk right after a set can't lose it. */
const done = (transaction: IDBTransaction) => new Promise<void>((resolve, reject) => {
  transaction.commit();
  transaction.oncomplete = () => resolve();
  transaction.onabort = transaction.onerror = () => reject(transaction.error);
});
const result = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

/** The copy on this device. */
export class LocalDB {
  private constructor(private readonly db: IDBDatabase, readonly name: string) {}

  static async open(name = 'chalk'): Promise<LocalDB> {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('rows', { keyPath: ['collection', 'id'] });
      request.result.createObjectStore('meta');
    };
    return new LocalDB(await result(request), name);
  }
  async load(): Promise<{ rows: StoredRow[]; meta: Meta }> {
    const transaction = this.db.transaction(['rows', 'meta']);
    const [rows, meta] = await Promise.all([
      result(transaction.objectStore('rows').getAll() as IDBRequest<StoredRow[]>),
      result(transaction.objectStore('meta').get('meta') as IDBRequest<Meta | undefined>),
    ]);
    return { rows, meta: meta ?? freshMeta };
  }
  /** All of it or none of it. What comes from the account, with its cursor, would only be asked for again. */
  save(rows: StoredRow[], meta?: Meta): Promise<void> {
    const transaction = this.db.transaction(['rows', 'meta'], 'readwrite', { durability: meta ? 'relaxed' : 'strict' });
    for (const row of rows) transaction.objectStore('rows').put(row);
    if (meta) transaction.objectStore('meta').put(meta, 'meta');
    return done(transaction);
  }
  reset(meta: Meta): Promise<void> {
    const transaction = this.db.transaction(['rows', 'meta'], 'readwrite');
    transaction.objectStore('rows').clear();
    transaction.objectStore('meta').put(meta, 'meta');
    return done(transaction);
  }
}
