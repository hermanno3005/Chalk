import { HTTPError, type Env } from './index';
import { endedCookie, hashed, newToken, type Session } from './sessions';

const inviteLifetime = 7 * 86_400_000;
const longestName = 40;

/** Someone the owner invited. Nothing here says anything about their training. */
export interface Person {
  id: string;
  name: string;
  hasJoined: boolean;
  /** When one of their devices was last seen, if any is signed in. */
  seenAt: number | null;
  /** Until when their link is good, if one is out. */
  invitedUntil: number | null;
}

export async function ownerOnly({ accountID }: Session, env: Env) {
  const owner = await env.DB.prepare('SELECT 1 FROM account WHERE id = ? AND is_owner = 1').bind(accountID).first();
  if (!owner) throw new HTTPError(403, "Only Chalk's owner can do this.");
}

export async function peopleIn(env: Env): Promise<Person[]> {
  const { results } = await env.DB.prepare(`
    SELECT account.id, account.name, 1 AS joined, invite.expires_at AS invited,
      (SELECT max(seen_at) FROM session WHERE account_id = account.id AND session.expires_at > ?1) AS seen
    FROM account LEFT JOIN invite ON invite.account_id = account.id AND invite.expires_at > ?1
    WHERE is_owner = 0
    UNION ALL
    SELECT account_id, name, 0, expires_at, NULL FROM invite WHERE account_id NOT IN (SELECT id FROM account) AND expires_at > ?1
    ORDER BY name COLLATE NOCASE
  `).bind(Date.now()).all<{ id: string; name: string | null; joined: number; invited: number | null; seen: number | null }>();
  return results.map(row => ({
    id: row.id, name: row.name ?? 'No name', hasJoined: row.joined === 1, seenAt: row.seen, invitedUntil: row.invited,
  }));
}

/** A link for someone new. It is said this once and never again. */
export async function invite(given: unknown, url: URL, env: Env): Promise<{ link: string }> {
  const name = typeof given === 'string' ? given.replace(/[\p{Cc}\p{Cf}]/gu, '').trim() : '';
  if (!name || name.length > longestName) throw new HTTPError(400, `A name has 1 to ${longestName} characters.`);
  const token = newToken(), now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM invite WHERE expires_at <= ?').bind(now),
    env.DB.prepare('INSERT INTO invite (account_id, token_hash, name, expires_at) VALUES (?, ?, ?, ?)')
      .bind(crypto.randomUUID(), await hashed(token), name, now + inviteLifetime),
  ]);
  return { link: linkTo(url, token) };
}
/** Another link for someone who is there or was invited, which ends the one before. */
export async function inviteAgain(id: unknown, url: URL, env: Env): Promise<{ link: string }> {
  const token = newToken(), now = Date.now();
  const { meta } = await env.DB.prepare(`
    INSERT OR REPLACE INTO invite (account_id, token_hash, name, expires_at)
    SELECT ?1, ?2, name, ?3 FROM (
      SELECT coalesce(name, 'No name') AS name FROM account WHERE id = ?1 AND is_owner = 0
      UNION ALL SELECT name FROM invite WHERE account_id = ?1 AND NOT EXISTS (SELECT 1 FROM account WHERE id = ?1)
    )
  `).bind(known(id), await hashed(token), now + inviteLifetime).run();
  if (!meta.changes) throw new HTTPError(404, 'This person is no longer there.');
  return { link: linkTo(url, token) };
}
/** Everything they have here, and any link that would let them back in. Never the owner. */
export async function removePerson(id: unknown, env: Env) {
  await env.DB.batch(removal(known(id), env));
}
/** The account of whoever asks. */
export async function deleteAccount({ accountID }: Session, env: Env): Promise<Response> {
  const [, { meta }] = await env.DB.batch(removal(accountID, env));
  if (!meta.changes) throw new HTTPError(403, "The owner's account can't be deleted.");
  return Response.json({}, { headers: { 'set-cookie': endedCookie } });
}
/** Its passkeys, sessions, record, backups and reader go with the account (`ON DELETE CASCADE`). */
const removal = (id: string, env: Env) => [
  env.DB.prepare('DELETE FROM invite WHERE account_id = ?').bind(id),
  env.DB.prepare('DELETE FROM account WHERE id = ? AND is_owner = 0').bind(id),
];
function known(id: unknown): string {
  if (typeof id !== 'string' || !id) throw new HTTPError(400, 'Not a person Chalk knows.');
  return id;
}
/** After the `#`, which a browser keeps to itself: the link is in no log. */
const linkTo = (url: URL, token: string) => `${url.origin}/join#${token}`;

// MARK: using one

export interface Invited { accountID: string; name: string; hash: string }
export async function invitedBy(token: unknown, env: Env): Promise<Invited> {
  const hash = await hashed(typeof token === 'string' ? token : '');
  const row = await env.DB.prepare('SELECT account_id, name FROM invite WHERE token_hash = ? AND expires_at > ?')
    .bind(hash, Date.now()).first<{ account_id: string; name: string }>();
  if (!row) throw inviteIsOver();
  return { accountID: row.account_id, name: row.name, hash };
}
export const inviteIsOver = () => new HTTPError(410, 'This link has been used or has run out. Ask for a new one.');
