import { register, registrationOptions, signIn, signInOptions } from './passkeys';
import { endSession, sessionOf } from './sessions';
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

const maxBody = 5_000_000;

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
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
} satisfies ExportedHandler<Env>;

async function route(request: Request, url: URL, env: Env): Promise<Response> {
  if (request.method !== 'POST') throw new HTTPError(405, 'Only POST.');
  // Nothing but Chalk's own page may ask, whatever cookie comes along.
  if (request.headers.get('origin') !== url.origin) throw new HTTPError(403, 'Not from here.');
  if (Number(request.headers.get('content-length') ?? 0) > maxBody) throw new HTTPError(413, 'Too much at once.');
  const body = await request.json<unknown>().catch(() => null);
  if (typeof body !== 'object' || body === null) throw new HTTPError(400, 'Not a request Chalk knows.');
  const fields = body as Record<string, unknown>;

  switch (url.pathname) {
    case '/api/register/options': return registrationOptions(fields, url, env);
    case '/api/register': return register(fields, url, env);
    case '/api/signin/options': return signInOptions(url, env);
    case '/api/signin': return signIn(fields, url, env);
    case '/api/signout': return endSession(request, env);
    case '/api/sync': return sync(fields, await sessionOf(request, env), env);
    default: throw new HTTPError(404, 'Nothing here.');
  }
}
