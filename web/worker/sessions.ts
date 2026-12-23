import { HTTPError, type Env } from './index';

const cookie = '__Host-chalk';
const day = 86_400_000;
/** As long as a browser keeps a cookie at all, and renewed long before that. */
const lifetime = 400 * day;
const renewAfter = 30 * day;

export interface Session { accountID: string; renewed: string | null }

export async function startSession(accountID: string, env: Env): Promise<Response> {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM session WHERE expires_at < ?').bind(Date.now()),
    env.DB.prepare('INSERT INTO session (token_hash, account_id, expires_at) VALUES (?, ?, ?)')
      .bind(await hashed(token), accountID, Date.now() + lifetime),
  ]);
  return Response.json({ account: accountID }, { headers: { 'set-cookie': setCookie(token, lifetime) } });
}
export async function sessionOf(request: Request, env: Env): Promise<Session> {
  const token = tokenIn(request);
  const hash = token && await hashed(token);
  const row = hash && await env.DB
    .prepare('SELECT account_id, expires_at FROM session WHERE token_hash = ? AND expires_at > ?')
    .bind(hash, Date.now()).first<{ account_id: string; expires_at: number }>();
  if (!token || !row) throw new HTTPError(401, 'Sign in first.');
  if (row.expires_at - Date.now() > lifetime - renewAfter) return { accountID: row.account_id, renewed: null };
  await env.DB.prepare('UPDATE session SET expires_at = ? WHERE token_hash = ?').bind(Date.now() + lifetime, hash).run();
  return { accountID: row.account_id, renewed: setCookie(token, lifetime) };
}
export async function endSession(request: Request, env: Env): Promise<Response> {
  const token = tokenIn(request);
  if (token) await env.DB.prepare('DELETE FROM session WHERE token_hash = ?').bind(await hashed(token)).run();
  return Response.json({}, { headers: { 'set-cookie': setCookie('', 0) } });
}

const setCookie = (token: string, age: number) =>
  `${cookie}=${token}; Path=/; Max-Age=${age / 1000}; HttpOnly; Secure; SameSite=Strict`;
const tokenIn = (request: Request) =>
  request.headers.get('cookie')?.split('; ').find(c => c.startsWith(`${cookie}=`))?.slice(cookie.length + 1) || null;
const hex = (bytes: Uint8Array) => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
export const hashed = async (text: string) =>
  hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
