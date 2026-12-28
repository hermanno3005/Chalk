import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type AuthenticatorTransport, type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { isOurs, newChallenge, spend, type Purpose } from './challenges';
import { HTTPError, type Env } from './index';
import { invitedBy, inviteIsOver } from './people';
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

/** Whose passkey is being made: the owner's with the setup code, or an invited person's. */
interface Maker { accountID: string | null; name: string | null; inviteHash: string | null }
async function makerOf(body: Record<string, unknown>, env: Env): Promise<Maker> {
  if (body.invite !== undefined) {
    const { accountID, name, hash } = await invitedBy(body.invite, env);
    return { accountID, name, inviteHash: hash };
  }
  await checkSetupCode(body.code, env);
  return { accountID: await ownerID(env), name: null, inviteHash: null };
}

export async function registrationOptions(body: Record<string, unknown>, url: URL, env: Env): Promise<Response> {
  const maker = await makerOf(body, env), accountID = maker.accountID ?? crypto.randomUUID(), name = maker.name ?? 'Chalk';
  const { results } = await env.DB.prepare('SELECT * FROM passkey WHERE account_id = ?').bind(accountID).all<PasskeyRow>();
  const options = await generateRegistrationOptions({
    challenge: await newChallenge('register', env),
    rpName: 'Chalk', rpID: url.hostname, userName: name, userDisplayName: name,
    userID: new TextEncoder().encode(accountID),
    attestationType: 'none',
    excludeCredentials: results.map(row => ({ id: row.id, transports: transports(row) })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  return Response.json(options);
}

export async function register(body: Record<string, unknown>, url: URL, device: string, env: Env): Promise<Response> {
  const maker = await makerOf(body, env);
  const { registrationInfo } = await verified('register', env, expectedChallenge => verifyRegistrationResponse({
    response: body.response as RegistrationResponseJSON,
    expectedChallenge, expectedOrigin: url.origin, expectedRPID: url.hostname, requireUserVerification: true,
  }));
  const { id, publicKey, counter, transports: ways = [] } = registrationInfo!.credential;
  const passkey = [id, isoBase64URL.fromBuffer(publicKey), counter, JSON.stringify(ways), Date.now()];
  return startSession(maker.inviteHash ? await join(maker.inviteHash, passkey, env) : await own(passkey, env), device, env);
}
/** The one place the owner's account is made (ADR-0011). */
async function own(passkey: unknown[], env: Env): Promise<string> {
  await env.DB.prepare('INSERT INTO account (id, created_at, is_owner) SELECT ?, ?, 1 WHERE NOT EXISTS (SELECT 1 FROM account WHERE is_owner = 1)')
    .bind(crypto.randomUUID(), Date.now()).run();
  const accountID = (await ownerID(env))!;
  await env.DB.prepare(`INSERT INTO passkey (id, public_key, counter, transports, created_at, account_id) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(...passkey, accountID).run();
  return accountID;
}
/** Uses an invite up: the account, unless it is there, and its passkey. All at once, so it can't be used twice. */
export async function join(inviteHash: string, passkey: unknown[], env: Env): Promise<string> {
  const now = Date.now(), invited = 'FROM invite WHERE token_hash = ?1 AND expires_at > ?2';
  const [, , { results }] = await env.DB.batch<{ account_id: string }>([
    env.DB.prepare(`INSERT OR IGNORE INTO account (id, name, created_at) SELECT account_id, name, ?2 ${invited}`).bind(inviteHash, now),
    env.DB.prepare(`
      INSERT INTO passkey (account_id, id, public_key, counter, transports, created_at) SELECT account_id, ?3, ?4, ?5, ?6, ?7 ${invited}
    `).bind(inviteHash, now, ...passkey),
    env.DB.prepare('DELETE FROM invite WHERE token_hash = ?1 AND expires_at > ?2 RETURNING account_id').bind(inviteHash, now),
  ]);
  if (!results.length) throw inviteIsOver();
  return results[0].account_id;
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
const ownerID = async (env: Env) =>
  (await env.DB.prepare('SELECT id FROM account WHERE is_owner = 1').first<{ id: string }>())?.id ?? null;
