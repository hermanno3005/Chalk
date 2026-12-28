import { HTTPError, type Env } from './index';

const cookie = '__Host-chalk';
const hour = 3_600_000, day = 24 * hour;
/** As long as a browser keeps a cookie at all, and renewed long before that. */
const lifetime = 400 * day;
const renewAfter = 30 * day;
/** How stale "last used" may be. */
const seenAgainAfter = 6 * hour;

export interface Session { accountID: string; hash: string; renewed: string | null }

export async function startSession(accountID: string, device: string, env: Env): Promise<Response> {
  const token = newToken(), now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM session WHERE expires_at < ?').bind(now),
    env.DB.prepare('INSERT INTO session (token_hash, account_id, expires_at, name, seen_at) VALUES (?, ?, ?, ?, ?)')
      .bind(await hashed(token), accountID, now + lifetime, device, now),
  ]);
  return Response.json({ account: accountID }, { headers: { 'set-cookie': setCookie(token, lifetime) } });
}
/** Each trip to the database is one across an ocean, so what a request asks of it can travel with the look at its session. */
export interface Door {
  hash: string;
  now: number;
  /** Reads the session, to be the first of a batch; `enter` takes what it found. */
  look: D1PreparedStatement;
  enter(found: unknown): Promise<Session>;
}
export async function doorFor(request: Request, env: Env): Promise<Door> {
  const token = tokenIn(request), now = Date.now();
  if (!token) throw new HTTPError(401, 'Sign in first.');
  const hash = await hashed(token);
  return {
    hash, now,
    look: env.DB.prepare('SELECT account_id, expires_at, seen_at FROM session WHERE token_hash = ? AND expires_at > ?').bind(hash, now),
    enter: found => entered(found as SessionRow | null | undefined, { request, token, hash, now }, env),
  };
}
export async function sessionOf(request: Request, env: Env): Promise<Session> {
  const door = await doorFor(request, env);
  return door.enter(await door.look.first());
}
interface SessionRow { account_id: string; expires_at: number; seen_at: number | null }
async function entered(
  row: SessionRow | null | undefined, { request, token, hash, now }: { request: Request; token: string; hash: string; now: number }, env: Env,
): Promise<Session> {
  if (!row) throw new HTTPError(401, 'Sign in first.');
  const isRenewed = row.expires_at - now <= lifetime - renewAfter;
  if (isRenewed || (row.seen_at ?? 0) < now - seenAgainAfter) {
    await env.DB.prepare('UPDATE session SET expires_at = ?, name = ?, seen_at = ? WHERE token_hash = ?')
      .bind(isRenewed ? now + lifetime : row.expires_at, deviceName(request), now, hash).run();
  }
  return { accountID: row.account_id, hash, renewed: isRenewed ? setCookie(token, lifetime) : null };
}
export async function endSession(request: Request, env: Env): Promise<Response> {
  const token = tokenIn(request);
  if (token) await env.DB.prepare('DELETE FROM session WHERE token_hash = ?').bind(await hashed(token)).run();
  return Response.json({}, { headers: { 'set-cookie': endedCookie } });
}

// MARK: the account's devices

export interface Device { id: string; name: string | null; seenAt: number | null; isThis: boolean }
/** Enough of a hash to tell sessions apart, and nothing anyone could sign in with. */
const idLength = 16;

export async function devicesOf({ accountID, hash }: Session, env: Env): Promise<Device[]> {
  const { results } = await env.DB
    .prepare('SELECT token_hash, name, seen_at FROM session WHERE account_id = ? AND expires_at > ? ORDER BY seen_at DESC')
    .bind(accountID, Date.now()).all<{ token_hash: string; name: string | null; seen_at: number | null }>();
  return results.map(row => ({
    id: row.token_hash.slice(0, idLength), name: row.name, seenAt: row.seen_at, isThis: row.token_hash === hash,
  }));
}
/** Signs one device out, or every one but the one that asks. */
export async function endDevices(id: unknown, { accountID, hash }: Session, env: Env) {
  if (id === undefined) {
    await env.DB.prepare('DELETE FROM session WHERE account_id = ? AND token_hash <> ?').bind(accountID, hash).run();
  } else if (typeof id === 'string' && id.length === idLength) {
    await env.DB.prepare('DELETE FROM session WHERE account_id = ? AND substr(token_hash, 1, ?) = ?').bind(accountID, idLength, id).run();
  } else throw new HTTPError(400, 'Not a device Chalk knows.');
}
/** `iPhone · Safari`, as far as a browser says. */
export function deviceName(request: Request): string {
  const agent = request.headers.get('user-agent') ?? '';
  const first = (names: [RegExp, string][]) => names.find(([pattern]) => pattern.test(agent))?.[1];
  const device = first([
    [/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Android/, 'Android'], [/Macintosh/, 'Mac'], [/Windows/, 'Windows'], [/Linux|CrOS/, 'Linux'],
  ]);
  const browser = first([[/Edg/, 'Edge'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
  // An app on the home screen names no browser.
  return [device ?? 'Unknown device', browser].filter(Boolean).join(' · ');
}

const setCookie = (token: string, age: number) =>
  `${cookie}=${token}; Path=/; Max-Age=${age / 1000}; HttpOnly; Secure; SameSite=Strict`;
export const endedCookie = setCookie('', 0);
const tokenIn = (request: Request) =>
  request.headers.get('cookie')?.split('; ').find(c => c.startsWith(`${cookie}=`))?.slice(cookie.length + 1) || null;
const hex = (bytes: Uint8Array) => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
export const newToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const hashed = async (text: string) =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
