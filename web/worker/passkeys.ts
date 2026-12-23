import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type AuthenticatorTransport, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { isOurs, newChallenge, spend, type Purpose } from './challenges';
import { HTTPError, type Env } from './index';
import { hashed, startSession } from './sessions';

/** Long enough that guessing it is hopeless, so nothing has to count the guesses. */
const shortestSetupCode = 16;

interface PasskeyRow { id: string; account_id: string; public_key: string; counter: number; transports: string }
const transports = (row: PasskeyRow) => JSON.parse(row.transports) as AuthenticatorTransport[];

async function checkSetupCode(code: unknown, env: Env) {
  const secret = env.SETUP_CODE?.trim() ?? '';
  if (secret.length < shortestSetupCode) throw new HTTPError(403, 'No setup code is in place. Set one on Cloudflare first.');
  // Hashes are compared, so the time it takes says nothing about how much of it was right.
  if (typeof code !== 'string' || await hashed(code.trim()) !== await hashed(secret)) {
    throw new HTTPError(403, "That setup code isn't right.");
  }
}

export async function registrationOptions(body: Record<string, unknown>, url: URL, env: Env): Promise<Response> {
  await checkSetupCode(body.code, env);
  const accountID = await soleAccount(env) ?? crypto.randomUUID();
  const { results } = await env.DB.prepare('SELECT * FROM passkey WHERE account_id = ?').bind(accountID).all<PasskeyRow>();
  const options = await generateRegistrationOptions({
    challenge: await newChallenge('register', env),
    rpName: 'Chalk', rpID: url.hostname, userName: 'Chalk', userDisplayName: 'Chalk',
    userID: new TextEncoder().encode(accountID),
    attestationType: 'none',
    excludeCredentials: results.map(row => ({ id: row.id, transports: transports(row) })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  return Response.json(options);
}

export async function register(body: Record<string, unknown>, url: URL, device: string, env: Env): Promise<Response> {
  await checkSetupCode(body.code, env);
  const { registrationInfo } = await verified('register', env, expectedChallenge => verifyRegistrationResponse({
    response: body.response as RegistrationResponseJSON,
    expectedChallenge, expectedOrigin: url.origin, expectedRPID: url.hostname, requireUserVerification: true,
  }));
  const { id, publicKey, counter, transports: ways = [] } = registrationInfo!.credential;
  // One account for now, and this is the only place one is made (ADR-0011).
  await env.DB.prepare('INSERT INTO account (id, created_at) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM account)')
    .bind(crypto.randomUUID(), Date.now()).run();
  const accountID = (await soleAccount(env))!;
  await env.DB.prepare('INSERT INTO passkey (id, account_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, accountID, isoBase64URL.fromBuffer(publicKey), counter, JSON.stringify(ways), Date.now()).run();
  return startSession(accountID, device, env);
}

export async function signInOptions(url: URL, env: Env): Promise<Response> {
  return Response.json(await generateAuthenticationOptions({
    challenge: await newChallenge('signin', env), rpID: url.hostname, userVerification: 'required',
  }));
}

export async function signIn(body: Record<string, unknown>, url: URL, device: string, env: Env): Promise<Response> {
  const response = body.response as AuthenticationResponseJSON | undefined;
  const row = typeof response?.id === 'string'
    ? await env.DB.prepare('SELECT * FROM passkey WHERE id = ?').bind(response.id).first<PasskeyRow>()
    : null;
  if (!response || !row) throw new HTTPError(403, "Chalk doesn't know this passkey.");
  const { authenticationInfo } = await verified('signin', env, expectedChallenge => verifyAuthenticationResponse({
    response,
    expectedChallenge, expectedOrigin: url.origin, expectedRPID: url.hostname, requireUserVerification: true,
    credential: {
      id: row.id, publicKey: isoBase64URL.toBuffer(row.public_key), counter: row.counter, transports: transports(row),
    },
  }));
  await env.DB.prepare('UPDATE passkey SET counter = ? WHERE id = ?').bind(authenticationInfo.newCounter, row.id).run();
  return startSession(row.account_id, device, env);
}

/** Checks what a passkey answered, and that the challenge was Chalk's own and is answered only once. */
async function verified<T extends { verified: boolean }>(
  purpose: Purpose, env: Env, verify: (isExpected: (challenge: string) => Promise<boolean>) => Promise<T>,
): Promise<T> {
  let answered = '';
  const result = await verify(async challenge => {
    answered = challenge;
    return isOurs(challenge, purpose, env);
  }).catch(() => null);
  if (!result?.verified || !await spend(answered, purpose, env)) {
    throw new HTTPError(403, "That passkey couldn't be checked. Try again.");
  }
  return result;
}
const soleAccount = async (env: Env) =>
  (await env.DB.prepare('SELECT id FROM account ORDER BY created_at LIMIT 1').first<{ id: string }>())?.id ?? null;
