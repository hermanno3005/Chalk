import { startAuthentication, startRegistration } from '@simplewebauthn/browser';

/** Why signing in didn't work, in words for the screen. */
export class SignInError extends Error {}

async function post(path: string, body: object): Promise<any> {
  const response = await fetch(path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => { throw new SignInError("Chalk couldn't reach its server. Check your connection, then try again."); });
  const answer = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok || !answer) throw new SignInError(answer?.error ?? "Chalk's server didn't answer. Try again in a moment.");
  return answer;
}
async function ceremony<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const name = (error as Error).name;
    if (name === 'InvalidStateError') throw new SignInError('This device already has a passkey for Chalk. Sign in with it.');
    if (name === 'NotAllowedError' || name === 'AbortError') throw new SignInError('The passkey was cancelled or took too long. Try again.');
    throw new SignInError("This browser couldn't use a passkey for Chalk.");
  }
}

/** Both answer with the account's id. */
export async function signIn(): Promise<string> {
  const optionsJSON = await post('/api/signin/options', {});
  const response = await ceremony(() => startAuthentication({ optionsJSON }));
  return (await post('/api/signin', { response })).account;
}
export async function createPasskey(code: string): Promise<string> {
  const optionsJSON = await post('/api/register/options', { code });
  const response = await ceremony(() => startRegistration({ optionsJSON }));
  return (await post('/api/register', { code, response })).account;
}
export const signOut = () => post('/api/signout', {});
