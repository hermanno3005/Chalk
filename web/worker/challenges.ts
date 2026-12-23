import { isoBase64URL } from '@simplewebauthn/server/helpers';
import type { Env } from './index';

const lifetime = 5 * 60_000;
const saltSize = 16, timeSize = 8;

export type Purpose = 'register' | 'signin';

/**
 * What a passkey is asked to sign: a salt, when it runs out, and Chalk's own signature over both.
 * Anyone may ask for one, so none is written down until a passkey has really answered it.
 */
export async function newChallenge(purpose: Purpose, env: Env): Promise<Uint8Array<ArrayBuffer>> {
  const said = new Uint8Array(saltSize + timeSize);
  crypto.getRandomValues(said.subarray(0, saltSize));
  new DataView(said.buffer).setBigUint64(saltSize, BigInt(Date.now() + lifetime));
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await signingKey(env), withPurpose(said, purpose)));
  const challenge = new Uint8Array(said.length + signature.length);
  challenge.set(said);
  challenge.set(signature, said.length);
  return challenge;
}
/** Whether it is one of Chalk's own, for this purpose, and still in time. */
export async function isOurs(challenge: string, purpose: Purpose, env: Env): Promise<boolean> {
  const bytes = isoBase64URL.toBuffer(challenge), size = saltSize + timeSize;
  if (bytes.length !== size + 32) return false;
  const said = bytes.slice(0, size);
  if (!await crypto.subtle.verify('HMAC', await signingKey(env), bytes.slice(size), withPurpose(said, purpose))) return false;
  return Number(new DataView(said.buffer).getBigUint64(saltSize)) > Date.now();
}
/** Once a passkey has answered it. Answers `false` the second time. */
export async function spend(challenge: string, purpose: Purpose, env: Env): Promise<boolean> {
  const [, { meta }] = await env.DB.batch([
    env.DB.prepare('DELETE FROM challenge WHERE expires_at < ?').bind(Date.now()),
    env.DB.prepare('INSERT OR IGNORE INTO challenge (value, purpose, expires_at) VALUES (?, ?, ?)')
      .bind(challenge, purpose, Date.now() + lifetime),
  ]);
  return meta.changes === 1;
}

function withPurpose(said: Uint8Array, purpose: Purpose) {
  const name = new TextEncoder().encode(purpose), all = new Uint8Array(said.length + name.length);
  all.set(said);
  all.set(name, said.length);
  return all;
}
let key: Promise<CryptoKey> | null = null;
function signingKey(env: Env): Promise<CryptoKey> {
  key ??= (async () => {
    const row = await env.DB.prepare('SELECT value FROM signing_key LIMIT 1').first<{ value: string }>();
    if (!row) throw new Error('There is no signing key.');
    return crypto.subtle.importKey('raw', new TextEncoder().encode(row.value), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  })();
  key.catch(() => { key = null; });
  return key;
}
