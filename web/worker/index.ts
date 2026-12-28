import { backUpEveryone, keptBackups, makeBackup, readBackup } from './backups';
import { deleteAccount, invite, inviteAgain, invitedBy, ownerOnly, peopleIn, removePerson } from './people';
import { answerReader, endReader, newReader, readerState } from './reader';
import { deviceName, devicesOf, doorFor, endDevices, endSession, sessionOf, type Session } from './sessions';
import { sync } from './sync';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** What lets a passkey be made (`CONTEXT.md`, **Setup code**). A secret, never in the config. */
  SETUP_CODE?: string;
}

export class HTTPError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** Most of the worker by far, and needed once in a year: read when someone signs in, not at every start. */
const passkeys = () => import('./passkeys');

const maxBody = 5_000_000;
/** What the worker answers itself; everything else is the page. Kept the same as `run_worker_first`. */
const isOurs = (path: string) => ['/api/', '/mcp/', '/.well-known/'].some(start => path.startsWith(start));

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (!isOurs(url.pathname)) return env.ASSETS.fetch(request);
    try {
      const response = await route(request, url, env);
      response.headers.set('cache-control', 'no-store');
      return response;
    } catch (error) {
      if (error instanceof HTTPError) return Response.json({ error: error.message }, { status: error.status });
      console.error(error);
      return Response.json({ error: 'Something went wrong.' }, { status: 500 });
    }
  },
  async scheduled(_, env) { await backUpEveryone(env); },
} satisfies ExportedHandler<Env>;

async function route(request: Request, url: URL, env: Env): Promise<Response> {
  if (Number(request.headers.get('content-length') ?? 0) > maxBody) throw new HTTPError(413, 'Too much at once.');
  if (url.pathname.startsWith('/mcp/')) return answerReader(request, url, env);
  // An assistant looks here for a way to sign in, and must not be shown the page instead.
  if (url.pathname.startsWith('/.well-known/')) throw new HTTPError(404, 'Nothing here.');
  if (request.method !== 'POST') throw new HTTPError(405, 'Only POST.');
  // Nothing but Chalk's own page may ask, whatever cookie comes along.
  if (request.headers.get('origin') !== url.origin) throw new HTTPError(403, 'Not from here.');
  const body = await request.json<unknown>().catch(() => null);
  if (typeof body !== 'object' || body === null) throw new HTTPError(400, 'Not a request Chalk knows.');
  const fields = body as Record<string, unknown>;

  switch (url.pathname) {
    case '/api/register/options': return (await passkeys()).registrationOptions(fields, url, env);
    case '/api/register': return (await passkeys()).register(fields, url, deviceName(request), env);
    case '/api/signin/options': return (await passkeys()).signInOptions(url, env);
    case '/api/signin': return (await passkeys()).signIn(fields, url, deviceName(request), env);
    case '/api/signout': return endSession(request, env);
    case '/api/invite': {
      const { accountID, name } = await invitedBy(fields.invite, env);
      return Response.json({ account: accountID, name });
    }
  }
  if (url.pathname === '/api/sync') {
    const { response, session } = await sync(fields, await doorFor(request, env), env);
    return renewed(response, session);
  }
  const session = await sessionOf(request, env), { accountID } = session;
  // It ends the session as well, so there is nothing to renew.
  if (url.pathname === '/api/account/delete') return deleteAccount(session, env);
  if (url.pathname.startsWith('/api/people')) await ownerOnly(session, env);
  const response = await (async () => {
    switch (url.pathname) {
      case '/api/backups': return Response.json({ backups: await keptBackups(accountID, env) });
      case '/api/backups/read': return readBackup(accountID, fields.madeAt, env);
      case '/api/backups/make': await makeBackup(accountID, env); return Response.json({});
      case '/api/devices': return Response.json({ devices: await devicesOf(session, env) });
      case '/api/devices/end': await endDevices(fields.id, session, env); return Response.json({ devices: await devicesOf(session, env) });
      case '/api/reader': return Response.json({ reader: await readerState(session, env) });
      case '/api/reader/new': return Response.json(await newReader(session, url, env));
      case '/api/reader/end': await endReader(session, env); return Response.json({ reader: null });
      case '/api/people': return Response.json({ people: await peopleIn(env) });
      case '/api/people/invite': return Response.json({ ...await invite(fields.name, url, env), people: await peopleIn(env) });
      case '/api/people/invite-again': return Response.json({ ...await inviteAgain(fields.id, url, env), people: await peopleIn(env) });
      case '/api/people/remove': await removePerson(fields.id, env); return Response.json({ people: await peopleIn(env) });
      default: throw new HTTPError(404, 'Nothing here.');
    }
  })();
  return renewed(response, session);
}
function renewed(response: Response, session: Session): Response {
  if (session.renewed) response.headers.set('set-cookie', session.renewed);
  return response;
}
