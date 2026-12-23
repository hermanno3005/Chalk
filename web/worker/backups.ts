import { HTTPError, type Env } from './index';

/** How many are kept. A night on which nothing had changed makes none. */
const mostKept = 30;
/** Well inside what D1 lets one value hold, whatever the rows. */
const rowsPerPart = 1000;

export interface KeptBackup { madeAt: number; entries: number }

/** Copies the account's record aside, unless the last copy already holds just this. The database does all of it. */
export async function makeBackup(accountID: string, env: Env, now = Date.now()) {
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO backup (account_id, made_at, rev, entries)
      SELECT id, ?2, rev, (SELECT count(*) FROM record WHERE account_id = ?1 AND collection = 'entry' AND data IS NOT NULL)
      FROM account
      WHERE id = ?1 AND rev IS NOT (SELECT rev FROM backup WHERE account_id = ?1 ORDER BY made_at DESC LIMIT 1)
        AND EXISTS (SELECT 1 FROM record WHERE account_id = ?1 AND collection IN ('exercise', 'gym') AND data IS NOT NULL)
    `).bind(accountID, now),
    env.DB.prepare(`
      INSERT INTO backup_part (account_id, made_at, part, data)
      SELECT ?1, ?2, part, json_group_array(json_array(collection, json(data)))
      FROM (
        SELECT collection, data, (row_number() OVER (ORDER BY collection, id) - 1) / ?3 AS part
        FROM record WHERE account_id = ?1 AND data IS NOT NULL
      )
      WHERE EXISTS (SELECT 1 FROM backup WHERE account_id = ?1 AND made_at = ?2)
      GROUP BY part
    `).bind(accountID, now, rowsPerPart),
    ...['backup_part', 'backup'].map(table => env.DB.prepare(`
      DELETE FROM ${table} WHERE account_id = ?1 AND made_at NOT IN
        (SELECT made_at FROM backup WHERE account_id = ?1 ORDER BY made_at DESC LIMIT ?2)
    `).bind(accountID, mostKept)),
  ]);
}
/** Every night (`triggers` in wrangler.jsonc). One account that fails doesn't cost the others theirs. */
export async function backUpEveryone(env: Env) {
  const { results } = await env.DB.prepare('SELECT id FROM account').all<{ id: string }>();
  const failed = (await Promise.allSettled(results.map(({ id }) => makeBackup(id, env)))).filter(r => r.status === 'rejected');
  if (failed.length) throw new AggregateError(failed.map(f => f.reason), 'Not every account was backed up.');
}

export async function keptBackups(accountID: string, env: Env): Promise<KeptBackup[]> {
  const { results } = await env.DB.prepare('SELECT made_at, entries FROM backup WHERE account_id = ? ORDER BY made_at DESC')
    .bind(accountID).all<{ made_at: number; entries: number }>();
  return results.map(row => ({ madeAt: row.made_at, entries: row.entries }));
}
/** Its rows as `[collection, row]`, put together without being read, which costs nothing however many they are. */
export async function readBackup(accountID: string, madeAt: unknown, env: Env): Promise<Response> {
  if (!Number.isSafeInteger(madeAt)) throw new HTTPError(400, 'Not a backup Chalk knows.');
  const { results } = await env.DB.prepare('SELECT data FROM backup_part WHERE account_id = ? AND made_at = ? ORDER BY part')
    .bind(accountID, madeAt).all<{ data: string }>();
  if (!results.length) throw new HTTPError(404, "That backup isn't kept any more.");
  return new Response(`{"rows":[${results.map(({ data }) => data.slice(1, -1)).join(',')}]}`, {
    headers: { 'content-type': 'application/json' },
  });
}
