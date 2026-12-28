import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import type { KeptRow } from '../models/record';

/** Why Chalk's server didn't do what was asked, in words for the screen. */
export class SignInError extends Error {
  /** `status` is the server's, when it was the server that refused. */
  constructor(message: string, readonly status?: number) { super(message); }
}

async function post(path: string, body: object): Promise<any> {
  const response = await fetch(path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => { throw new SignInError("Chalk couldn't reach its server. Check your connection, then try again."); });
  const answer = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok || !answer) throw new SignInError(answer?.error ?? "Chalk's server didn't answer. Try again in a moment.", response.status);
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
/** With the owner's setup code, or an invite. */
export async function createPasskey(proof: { code: string } | { invite: string }): Promise<string> {
  const optionsJSON = await post('/api/register/options', proof);
  const response = await ceremony(() => startRegistration({ optionsJSON }));
  return (await post('/api/register', { ...proof, response })).account;
}
export const signOut = () => post('/api/signout', {});

// MARK: what the account keeps

export interface KeptBackup { madeAt: number; entries: number }
export const keptBackups = async (): Promise<KeptBackup[]> => (await post('/api/backups', {})).backups;
export const readBackup = async (madeAt: number): Promise<KeptRow[]> => (await post('/api/backups/read', { madeAt })).rows;
export const makeBackupAside = () => post('/api/backups/make', {});

export interface Device { id: string; name: string | null; seenAt: number | null; isThis: boolean }
export const devices = async (): Promise<Device[]> => (await post('/api/devices', {})).devices;
/** One of them, or every one but this. */
export const signOutDevices = async (id?: string): Promise<Device[]> => (await post('/api/devices/end', { id })).devices;

export interface Reader { createdAt: number; seenAt: number | null }
export const reader = async (): Promise<Reader | null> => (await post('/api/reader', {})).reader;
export const newReaderLink = async (): Promise<string> => (await post('/api/reader/new', {})).link;
export const endReader = () => post('/api/reader/end', {});

// MARK: the people in it

export interface Invited { account: string; name: string }
export const invitedBy = (invite: string): Promise<Invited> => post('/api/invite', { invite });

export interface Person { id: string; name: string; hasJoined: boolean; seenAt: number | null; invitedUntil: number | null }
export const people = async (): Promise<Person[]> => (await post('/api/people', {})).people;
export const invite = (name: string): Promise<{ link: string; people: Person[] }> => post('/api/people/invite', { name });
export const inviteAgain = (id: string): Promise<{ link: string; people: Person[] }> => post('/api/people/invite-again', { id });
export const removePerson = async (id: string): Promise<Person[]> => (await post('/api/people/remove', { id })).people;
export const deleteAccount = () => post('/api/account/delete', {});
