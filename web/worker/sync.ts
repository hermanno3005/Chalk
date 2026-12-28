import { collections, type Collection } from '../src/domain/rows';
import type { SyncAnswer } from '../src/store/sync';
import { HTTPError, type Env } from './index';
import type { Door, Session } from './sessions';

/** Both sides of one exchange. A push is never larger than a page, so a page always moves on. */
const mostPushed = 500;
const pageSize = 1000;
const mostPerRow = 10_000;

interface Change { collection: Collection; id: string; data: string | null; changedAt: number }
interface RecordRow { collection: Collection; id: string; data: string | null; changed_at: number; rev: number }

/**
 * Whose rows a statement may touch: the account the session is signed in to, and only while the device
 * holds that very account. Every statement asks for itself, so nothing rests on what the page claims.
 */
const mine = '(SELECT account_id FROM session WHERE token_hash = ?1 AND expires_at > ?2 AND account_id = ?3)';

/** Takes a device's changes, the later one winning, and answers with everything after its cursor. */
export async function sync(body: Record<string, unknown>, door: Door, env: Env): Promise<{ response: Response; session: Session }> {
  const { account, cursor } = body;
  if (typeof account !== 'string') throw new HTTPError(400, 'Not an account.');
  if (!Number.isSafeInteger(cursor) || (cursor as number) < 0) throw new HTTPError(400, 'Not a cursor.');
  const changes = readChanges(body.changes);

  const ask = (sql: string, ...values: unknown[]) => env.DB.prepare(sql).bind(door.hash, door.now, account, ...values);
  const rev = ask(`SELECT rev, is_owner FROM account WHERE id = ${mine}`);
  const statements = [door.look, rev];
  if (changes.length) {
    statements.push(
      ask(`UPDATE account SET rev = rev + 1 WHERE id = ${mine}`),
      // One statement for all of them, which keeps a large push inside D1's limit on queries.
      ask(`
        INSERT INTO record (account_id, collection, id, data, changed_at, rev)
        SELECT account.id, change.value ->> 0, change.value ->> 1, change.value ->> 2, change.value ->> 3, account.rev
        FROM account, json_each(?4) AS change WHERE account.id = ${mine}
        ON CONFLICT (account_id, collection, id) DO UPDATE
        SET data = excluded.data, changed_at = excluded.changed_at, rev = excluded.rev
        WHERE excluded.changed_at >= record.changed_at
      `, JSON.stringify(changes.map(c => [c.collection, c.id, c.data, c.changedAt]))),
    );
  }
  statements.push(
    rev,
    ask(`SELECT collection, id, data, changed_at, rev FROM record WHERE account_id = ${mine} AND rev > ?4 ORDER BY rev LIMIT ?5`, cursor, pageSize + 1),
  );
  // A batch is one transaction, so the revision and the rows belong together.
  const results = await env.DB.batch(statements);
  const session = await door.enter(results[0].results[0]);
  if (account !== session.accountID) throw new HTTPError(409, 'This device holds another account.');
  const { rev: before, is_owner: isOwner } = results[1].results[0] as { rev: number; is_owner: number };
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
    isOwner: isOwner === 1,
    changes: rows.map(row => ({
      collection: row.collection, id: row.id, data: row.data === null ? null : JSON.parse(row.data), changedAt: row.changed_at,
    })),
  };
  return { response: Response.json(answer), session };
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
