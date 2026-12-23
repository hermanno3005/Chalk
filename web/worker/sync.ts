import { collections, type Collection } from '../src/domain/rows';
import type { SyncAnswer } from '../src/store/sync';
import { HTTPError, type Env } from './index';
import type { Session } from './sessions';

/** Both sides of one exchange. A push is never larger than a page, so a page always moves on. */
const mostPushed = 500;
const pageSize = 1000;
const mostPerRow = 10_000;

interface Change { collection: Collection; id: string; data: string | null; changedAt: number }
interface RecordRow { collection: Collection; id: string; data: string | null; changed_at: number; rev: number }

/** Takes a device's changes, the later one winning, and answers with everything after its cursor. */
export async function sync(body: Record<string, unknown>, session: Session, env: Env): Promise<Response> {
  const { accountID } = session;
  if (body.account !== accountID) throw new HTTPError(409, 'This device holds another account.');
  const cursor = body.cursor;
  if (!Number.isSafeInteger(cursor) || (cursor as number) < 0) throw new HTTPError(400, 'Not a cursor.');
  const changes = readChanges(body.changes);

  const statements = [env.DB.prepare('SELECT rev FROM account WHERE id = ?').bind(accountID)];
  if (changes.length) {
    statements.push(
      env.DB.prepare('UPDATE account SET rev = rev + 1 WHERE id = ?').bind(accountID),
      // One statement for all of them, which keeps a large push inside D1's limit on queries.
      env.DB.prepare(`
        INSERT INTO record (account_id, collection, id, data, changed_at, rev)
        SELECT account.id, change.value ->> 0, change.value ->> 1, change.value ->> 2, change.value ->> 3, account.rev
        FROM account, json_each(?2) AS change WHERE account.id = ?1
        ON CONFLICT (account_id, collection, id) DO UPDATE
        SET data = excluded.data, changed_at = excluded.changed_at, rev = excluded.rev
        WHERE excluded.changed_at >= record.changed_at
      `).bind(accountID, JSON.stringify(changes.map(c => [c.collection, c.id, c.data, c.changedAt]))),
    );
  }
  statements.push(
    env.DB.prepare('SELECT rev FROM account WHERE id = ?').bind(accountID),
    env.DB.prepare('SELECT collection, id, data, changed_at, rev FROM record WHERE account_id = ? AND rev > ? ORDER BY rev LIMIT ?')
      .bind(accountID, cursor, pageSize + 1),
  );
  // A batch is one transaction, so the revision and the rows belong together.
  const results = await env.DB.batch(statements);
  const before = (results[0].results[0] as { rev: number }).rev;
  const after = (results[results.length - 2].results[0] as { rev: number }).rev;
  let rows = results[results.length - 1].results as unknown as RecordRow[];

  const more = rows.length > pageSize;
  // Rows of one push share a revision, so a page ends before the push it would have cut.
  if (more) {
    const cut = rows[pageSize].rev;
    rows = rows.filter(row => row.rev < cut);
  }
  const answer: SyncAnswer = {
    // Ahead of the account: the database was put back to an earlier day.
    reset: (cursor as number) > before,
    cursor: more ? rows[rows.length - 1].rev : after,
    more,
    changes: rows.map(row => ({
      collection: row.collection, id: row.id, data: row.data === null ? null : JSON.parse(row.data), changedAt: row.changed_at,
    })),
  };
  return Response.json(answer, session.renewed ? { headers: { 'set-cookie': session.renewed } } : undefined);
}

function readChanges(value: unknown): Change[] {
  const refused = new HTTPError(400, 'Not changes Chalk knows.');
  if (!Array.isArray(value) || value.length > mostPushed) throw refused;
  const now = Date.now();
  return value.map((change: Record<string, unknown> | null) => {
    if (typeof change !== 'object' || change === null) throw refused;
    const { collection, id, data, changedAt } = change;
    if (!collections.includes(collection as Collection)) throw refused;
    if (typeof id !== 'string' || !id || id.length > 64) throw refused;
    if (typeof changedAt !== 'number' || !Number.isFinite(changedAt)) throw refused;
    if (data !== null && (typeof data !== 'object' || Array.isArray(data))) throw refused;
    const text = data === null ? null : JSON.stringify(data);
    if (text && text.length > mostPerRow) throw refused;
    // A clock that runs ahead must not win over every later change.
    return { collection: collection as Collection, id, data: text, changedAt: Math.min(Math.round(changedAt), now) };
  });
}
