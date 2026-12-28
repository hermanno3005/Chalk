import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { decodeBackup } from '../src/domain/backup';
import { LogDay, dayField, relativeDay, toMillis } from '../src/domain/dates';
import { LapListModel } from '../src/models/lap-list';
import { LogSheetModel } from '../src/models/log-sheet';
import { newID } from '../src/domain/rows';
import { fileOf, makeBackup, Restore, type KeptRow } from '../src/models/record';
import { Sync } from '../src/store/sync';
import { backUpEveryone, makeBackup as makeKept } from '../worker/backups';
import { isOurs, newChallenge, spend } from '../worker/challenges';
import worker, { type Env } from '../worker/index';
import { deviceName, hashed } from '../worker/sessions';
import { Fixture, keysOf } from './fixture';

const origin = 'https://chalk.test';
let env: Env, dispose: () => Promise<void>;

beforeAll(async () => {
  const proxy = await getPlatformProxy<Env>({ persist: false });
  env = proxy.env;
  dispose = proxy.dispose;
  const migrations = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(migrations).sort()) {
    const sql = readFileSync(new URL(file, migrations), 'utf8').replace(/--.*$/gm, '');
    for (const statement of sql.split(';').filter(s => s.trim())) await env.DB.prepare(statement).run();
  }
}, 60_000);
afterAll(() => dispose());
beforeEach(async () => {
  for (const table of ['backup_part', 'backup', 'reader', 'record', 'session', 'challenge', 'account']) await env.DB.prepare(`DELETE FROM ${table}`).run();
});

const ask = (path: string, body: unknown, cookie = '', headers = {}) =>
  worker.fetch(new Request(origin + path, {
    method: 'POST', body: JSON.stringify(body), headers: { origin, 'content-type': 'application/json', cookie, ...headers },
  }) as never, env);
const answer = async (path: string, body: unknown, cookie: string) => (await ask(path, body, cookie)).json() as Promise<any>;

async function signedIn(account = 'one', token = `token-${account}`) {
  await env.DB.prepare('INSERT OR IGNORE INTO account (id, created_at) VALUES (?, 0)').bind(account).run();
  await env.DB.prepare('INSERT INTO session (token_hash, account_id, expires_at) VALUES (?, ?, ?)')
    .bind(await hashed(token), account, Date.now() + 399 * 86_400_000).run();
  return `__Host-chalk=${token}`;
}
async function device(account = 'one') {
  const cookie = await signedIn(account), f = await Fixture.make();
  await f.store.reset(account);
  const sync = new Sync(f.store, (path, init) => ask(path as string, JSON.parse(init!.body as string), cookie));
  sync.soon = () => {};
  return { f, cookie, sync: () => sync.now() };
}

describe('nightly backups', () => {
  it('keep the record exactly, and restore it', async () => {
    const { f, cookie, sync } = await device();
    const press = f.exercise('Leg Press', 'gymBound'), machine = f.machine(press, f.gym('Riverside'), 'Hammer "Strength"');
    f.log(machine, 5, 100);
    f.zones(117, 140, 158, 170);
    await sync();
    await makeKept('one', env);
    const before = makeBackup(f.store, 0);
    f.store.write(w => { w.remove('entry', f.entries[0].id); w.patch('exercise', press, { name: 'Oops' }); });
    await sync();

    const [kept] = (await answer('/api/backups', {}, cookie)).backups;
    expect(kept.entries).toBe(1);
    const { rows } = await answer('/api/backups/read', { madeAt: kept.madeAt }, cookie) as { rows: KeptRow[] };
    const file = fileOf(rows, kept.madeAt);
    expect(Math.round(toMillis(decodeBackup(file).madeAt))).toBe(kept.madeAt);
    new Restore(f.store, file).replace();
    // To the bit, dates included.
    expect(makeBackup(f.store, 0)).toBe(before);
  });
  it('make none while nothing changes, and let the oldest go', async () => {
    const { f, cookie, sync } = await device();
    await sync();
    await makeKept('one', env, 1);
    expect((await answer('/api/backups', {}, cookie)).backups).toEqual([]);
    for (let night = 1; night <= 33; night++) {
      f.exercise(`Exercise ${night}`);
      await sync();
      await makeKept('one', env, night * 1000);
      await makeKept('one', env, night * 1000 + 1);
    }
    const { backups } = await answer('/api/backups', {}, cookie);
    expect([backups.length, backups[0].madeAt, backups.at(-1).madeAt]).toEqual([30, 33_000, 4000]);
    const { n } = (await env.DB.prepare('SELECT count(DISTINCT made_at) AS n FROM backup_part').first<{ n: number }>())!;
    expect(n).toBe(30);
  }, 30_000);
  it('carry thousands of rows, for every account, and show each only its own', async () => {
    const a = await device('one'), b = await device('two');
    const bench = a.f.exercise('Bench');
    a.f.store.write(w => {
      const base = { reps: 5, weight: 100, duration: 0, intensity: 0, incline: 0, averageHeartRate: 0, peakHeartRate: 0, machineId: null };
      for (let i = 0; i < 2600; i++) w.put('entry', { ...base, id: newID(), date: 100_000_000 + i / 7, exerciseId: bench });
    });
    b.f.exercise('Mine');
    await a.sync();
    await b.sync();
    await backUpEveryone(env);
    const [kept] = (await answer('/api/backups', {}, a.cookie)).backups;
    const { rows } = await answer('/api/backups/read', { madeAt: kept.madeAt }, a.cookie) as { rows: KeptRow[] };
    expect(decodeBackup(fileOf(rows, kept.madeAt)).entries).toHaveLength(2600);
    expect((await answer('/api/backups', {}, b.cookie)).backups.map((k: { entries: number }) => k.entries)).toEqual([0]);
    await env.DB.prepare('UPDATE backup SET made_at = 7 WHERE account_id = ?').bind('nobody').run();
    expect((await ask('/api/backups/read', { madeAt: 7 }, b.cookie)).status).toBe(404);
    expect((await ask('/api/backups', {})).status).toBe(401);
  }, 30_000);
});

describe('devices', () => {
  const phone = { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' };
  it('are named by what they are', () => {
    const named = (agent: string) => deviceName(new Request(origin, { headers: { 'user-agent': agent } }));
    expect(named(phone['user-agent'])).toBe('iPhone');
    expect(named('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15')).toBe('Mac · Safari');
    expect(named('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0')).toBe('Windows · Edge');
    expect(named('')).toBe('Unknown device');
  });
  it('are listed, and signed out one by one or all but this', async () => {
    const mine = await signedIn('one', 'mine'), lost = await signedIn('one', 'lost'), third = await signedIn('one', 'third');
    const other = await signedIn('two');
    await ask('/api/devices', {}, lost, phone);
    const { devices } = await answer('/api/devices', {}, mine);
    expect(devices).toHaveLength(3);
    expect(devices.filter((d: { isThis: boolean }) => d.isThis)).toHaveLength(1);
    const phoneID = devices.find((d: { name: string }) => d.name === 'iPhone').id;
    // Nobody signs out what isn't theirs.
    await ask('/api/devices/end', { id: phoneID }, other);
    expect((await ask('/api/devices', {}, lost)).status).toBe(200);
    expect((await answer('/api/devices/end', { id: phoneID }, mine)).devices).toHaveLength(2);
    expect((await ask('/api/devices', {}, lost)).status).toBe(401);
    expect((await answer('/api/devices/end', {}, mine)).devices).toMatchObject([{ isThis: true }]);
    expect([(await ask('/api/devices', {}, third)).status, (await ask('/api/devices', {}, other)).status]).toEqual([401, 200]);
    expect((await ask('/api/devices/end', { id: '%' }, mine)).status).toBe(400);
  });
});

describe('a challenge', () => {
  const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
  it('is handed out without writing anything, and is good once', async () => {
    for (let i = 0; i < 5; i++) expect((await ask('/api/signin/options', {})).status).toBe(200);
    expect((await env.DB.prepare('SELECT count(*) AS n FROM challenge').first<{ n: number }>())!.n).toBe(0);
    const challenge = text(await newChallenge('signin', env));
    expect(await isOurs(challenge, 'signin', env)).toBe(true);
    expect([await spend(challenge, 'signin', env), await spend(challenge, 'signin', env)]).toEqual([true, false]);
  });
  it('is no good forged, for something else, or late', async () => {
    const bytes = await newChallenge('signin', env), challenge = text(bytes);
    expect(await isOurs(challenge, 'register', env)).toBe(false);
    bytes[20] ^= 1;
    expect(await isOurs(text(bytes), 'signin', env)).toBe(false);
    expect(await isOurs('', 'signin', env)).toBe(false);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60_000);
    expect(await isOurs(challenge, 'signin', env)).toBe(false);
    clock.mockRestore();
  });
});

describe('the read-only link', () => {
  let id = 0;
  const say = (link: string, method: string, params = {}) => worker.fetch(new Request(link, {
    method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }), headers: { 'content-type': 'application/json' },
  }) as never, env);
  const call = async (link: string, name: string, args = {}) => {
    const { result } = await (await say(link, 'tools/call', { name, arguments: args })).json() as any;
    return result.isError ? result.content[0].text : JSON.parse(result.content[0].text);
  };
  it('shows the record to whoever holds it, until it is replaced or turned off', async () => {
    const { f, cookie, sync } = await device();
    const bench = f.exercise('Bench'), press = f.exercise('Leg Press', 'gymBound');
    f.log(bench, 5, 100);
    f.log(bench, 3, 110);
    f.log(f.machine(press, f.gym('Riverside'), 'Hammer'), 8, 200);
    const pullUp = f.exercise('Pull-up');
    f.log(pullUp, 16, 0);
    f.goal(pullUp, { goalReps: 20, goalWeight: 0 });
    await sync();
    const { link } = await answer('/api/reader/new', {}, cookie);
    expect(link).toMatch(/^https:\/\/chalk\.test\/mcp\/[0-9a-f]{64}$/);
    // The link itself is written down nowhere.
    expect(JSON.stringify((await env.DB.prepare('SELECT * FROM reader').all()).results)).not.toContain(link.slice(-64));

    const { exercises, units } = await call(link, 'training_overview');
    expect(units.weight).toBe('kg');
    expect(exercises[0]).toMatchObject({ name: 'Bench', half: 'strength', entries: 2, repMaxes: { 1: 110, 3: 110, 4: 100, 5: 100 } });
    expect(exercises[1].machines).toMatchObject([{ machine: 'Hammer', gym: 'Riverside', entries: 1 }]);
    expect(exercises[2]).toMatchObject({ name: 'Pull-up', entries: 1, mostReps: 16, goal: { reps: 20, weight: 0, current: 16, isReached: false } });
    expect(await call(link, 'training_entries', { exercise: 'bench', limit: 1 })).toMatchObject({ count: 2, shown: 1, entries: [{ exercise: 'Bench', unit: 'kg' }] });
    expect((await call(link, 'training_entries', { to: '2020-01-01' })).count).toBe(0);
    expect(await call(link, 'training_entries', { exercise: 'Squat' })).toMatch(/no exercise of that name/);
    expect(await call(link, 'training_entries', { from: 'yesterday' })).toMatch(/"from" has to be a day/);
    expect((await answer('/api/reader', {}, cookie)).reader.seenAt).toBeGreaterThan(0);

    const { link: next } = await answer('/api/reader/new', {}, cookie);
    expect([(await say(link, 'ping')).status, (await say(next, 'ping')).status]).toEqual([404, 200]);
    await ask('/api/reader/end', {}, cookie);
    expect((await say(next, 'ping')).status).toBe(404);
  });
  it('opens nothing else', async () => {
    const cookie = await signedIn(), { link } = await answer('/api/reader/new', {}, cookie), key = link.slice(-64);
    expect((await ask('/api/sync', { account: 'one', cursor: 0, changes: [] }, `__Host-chalk=${key}`)).status).toBe(401);
    expect((await ask('/api/reader/new', {})).status).toBe(401);
    expect((await worker.fetch(new Request(link) as never, env)).status).toBe(405);
    expect((await worker.fetch(new Request(`${origin}/.well-known/oauth-protected-resource`) as never, env)).status).toBe(404);
    const { result } = await (await say(link, 'tools/list')).json() as any;
    expect(result.tools.every((t: any) => t.annotations.readOnlyHint)).toBe(true);
  });
});

describe('the day something is logged for', () => {
  it('is today unless an earlier one is picked', () => {
    const day = new LogDay(), yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const field = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
    expect(day.label).toBe('today');
    day.pick(field);
    expect([day.label, day.field, dayField(day.at)]).toEqual(['yesterday', field, field]);
    for (const none of ['2999-01-01', '', '0002-01-01', 'x']) {
      day.pick(field);
      day.pick(none);
      expect(day.label).toBe('today');
    }
  });
  it('dates a lift and a block, and leaves an edited entry its own', async () => {
    const f = await Fixture.make(), bench = f.exercise('Bench'), rower = f.erg('Rower', 'watts', 'freeWeight');
    const old = '2026-01-05';
    const log = new LogSheetModel(f.store, f.ex(bench), null);
    log.number.advance();
    keysOf('100').forEach(key => log.number.type(key));
    log.day!.pick(old);
    expect(log.save()).toBe(true);
    const [lift] = f.ex(bench).entries;
    expect(dayField(lift.date)).toBe(old);
    const edit = new LogSheetModel(f.store, f.ex(bench), null, lift);
    expect([edit.day, edit.dateLabel]).toEqual([null, relativeDay(lift.date)]);
    const block = new LapListModel(f.store, f.ex(rower), null);
    // Three digits of a heart rate move on by themselves.
    for (const text of ['600', '180']) { keysOf(text).forEach(key => block.type(key)); block.next(); }
    keysOf('150160').forEach(key => block.type(key));
    block.day!.pick(old);
    expect(block.save()).toBe(true);
    expect(f.ex(rower).entries.map(e => dayField(e.date))).toEqual([old]);
  });
});
