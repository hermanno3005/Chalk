import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { Sync } from '../src/store/sync';
import worker, { type Env } from '../worker/index';
import { hashed } from '../worker/sessions';
import { MachineMerge } from '../src/models/gyms';
import { Fixture } from './fixture';

const origin = 'https://chalk.test';
let env: Env, dispose: () => Promise<void>;

beforeAll(async () => {
  const proxy = await getPlatformProxy<Env>({ persist: false });
  env = { ...proxy.env, SETUP_CODE: 'a-long-enough-setup-code' };
  dispose = proxy.dispose;
  const migrations = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(migrations).sort()) {
    const sql = readFileSync(new URL(file, migrations), 'utf8').replace(/--.*$/gm, '');
    for (const statement of sql.split(';').filter(s => s.trim())) await env.DB.prepare(statement).run();
  }
}, 60_000);
afterAll(() => dispose());
beforeEach(async () => {
  for (const table of ['record', 'session', 'passkey', 'challenge', 'account']) await env.DB.prepare(`DELETE FROM ${table}`).run();
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  worker.fetch(new Request(origin + path, {
    method: 'POST', body: JSON.stringify(body), headers: { origin, 'content-type': 'application/json', ...headers },
  }) as never, env);

/** An account someone is signed in to, as a passkey would leave it. */
async function account(id: string, expiresIn = 399 * 86_400_000) {
  await env.DB.prepare('INSERT OR IGNORE INTO account (id, created_at) VALUES (?, 0)').bind(id).run();
  const token = `token-${id}`;
  await env.DB.prepare('INSERT OR REPLACE INTO session (token_hash, account_id, expires_at) VALUES (?, ?, ?)').bind(await hashed(token), id, Date.now() + expiresIn).run();
  return { cookie: `__Host-chalk=${token}` };
}
/** A device of its own, signed in and syncing with the worker. */
async function device(id: string) {
  const headers = await account(id), f = await Fixture.make();
  await f.store.reset(id);
  let online = true, requests = 0;
  const sync = new Sync(f.store, async (path, init) => {
    requests++;
    if (!online) throw new TypeError('offline');
    return post(path as string, JSON.parse(init!.body as string), headers);
  });
  sync.soon = () => {};
  return { f, sync, now: () => sync.now(), offline: (yes: boolean) => { online = !yes; }, get requests() { return requests; } };
}

describe('syncing', () => {
  it('brings what one device writes to the other', async () => {
    const a = await device('one'), b = await device('one');
    const bench = a.f.exercise('Bench');
    a.f.log(bench, 5, 100);
    a.f.zones(117, 140, 158, 170);
    await a.now();
    expect([a.f.store.pendingCount, a.sync.state]).toEqual([0, 'synced']);
    await b.now();
    expect(b.f.ex(bench).entries.map(e => e.weight)).toEqual([100]);
    expect(b.f.store.zones).toEqual([117, 140, 158, 170]);
    b.f.store.write(w => w.remove('entry', b.f.entries[0].id));
    await b.now();
    await a.now();
    expect(a.f.entries).toHaveLength(0);
  });
  it('keeps what is written offline, over a reopening, and sends it later', async () => {
    const a = await device('one'), b = await device('one');
    a.offline(true);
    const bench = a.f.exercise('Bench');
    await a.now();
    expect(a.sync.state).toBe('offline');
    const again = await a.f.reopened();
    expect([again.pendingCount, again.accountID]).toEqual([1, 'one']);
    a.offline(false);
    await a.now();
    await b.now();
    expect(b.f.ex(bench).name).toBe('Bench');
  });
  it('lets the later change win, whichever arrives first', async () => {
    const a = await device('one'), b = await device('one');
    const bench = a.f.exercise('Bench');
    await a.now();
    await b.now();
    const clock = vi.spyOn(Date, 'now'), start = Date.now();
    clock.mockReturnValue(start + 1000);
    a.f.store.write(w => w.patch('exercise', bench, { name: 'Earlier' }));
    clock.mockReturnValue(start + 2000);
    b.f.store.write(w => w.patch('exercise', bench, { name: 'Later' }));
    clock.mockReturnValue(start + 3000);
    await b.now();
    await a.now();
    await b.now();
    clock.mockRestore();
    expect([a.f.ex(bench).name, b.f.ex(bench).name]).toEqual(['Later', 'Later']);
  });
  it('does not let a clock that runs ahead win forever', async () => {
    const a = await device('one'), b = await device('one');
    const clock = vi.spyOn(Date, 'now'), start = Date.now();
    clock.mockReturnValueOnce(start + 86_400_000);
    const bench = a.f.exercise('Ahead');
    clock.mockRestore();
    await a.now();
    await b.now();
    await new Promise(r => setTimeout(r, 5));
    b.f.store.write(w => w.patch('exercise', bench, { name: 'After' }));
    await b.now();
    await a.now();
    expect(a.f.ex(bench).name).toBe('After');
  });
  it('carries thousands of rows in batches', async () => {
    const a = await device('one'), b = await device('one');
    const bench = a.f.exercise('Bench');
    a.f.store.write(w => {
      const base = { reps: 5, weight: 100, duration: 0, intensity: 0, incline: 0, averageHeartRate: 0, peakHeartRate: 0, machineId: null };
      for (let i = 0; i < 2600; i++) w.put('entry', { ...base, id: `E${i}`, date: i, exerciseId: bench });
    });
    await a.now();
    await b.now();
    expect(b.f.ex(bench).entries).toHaveLength(2600);
    expect(a.requests).toBeLessThan(12);
  }, 30_000);
  it('shows a record on a new device only once it is whole', async () => {
    const a = await device('one'), b = await device('one');
    const bench = a.f.exercise('Bench');
    a.f.store.write(w => {
      const base = { reps: 5, weight: 100, duration: 0, intensity: 0, incline: 0, averageHeartRate: 0, peakHeartRate: 0, machineId: null };
      for (let i = 0; i < 2300; i++) w.put('entry', { ...base, id: `E${i}`, date: i, exerciseId: bench });
    });
    await a.now();
    const seen = new Set<string>();
    b.f.store.subscribe(() => seen.add(`${b.f.store.cursor === null} ${b.f.store.graph.entries.size}`));
    b.f.exercise('Row');
    await b.now();
    expect([...seen].filter(s => s.startsWith('false'))).toEqual(['false 2300']);
    // What was there already goes up after it.
    await a.now();
    expect([...a.f.store.graph.exercises.values()].map(e => e.name).sort()).toEqual(['Bench', 'Row']);
  }, 30_000);

  it('finds a merged machine’s entries logged offline elsewhere', async () => {
    const a = await device('one'), b = await device('one');
    const press = a.f.exercise('Leg Press', 'gymBound'), gym = a.f.gym('X');
    const loser = a.f.machine(press, gym), sibling = a.f.machine(press, gym, 'Hammer');
    await a.now();
    await b.now();
    b.f.log(loser, 5, 100);
    new MachineMerge(a.f.m(loser), a.f.m(sibling), 'km').merge(a.f.store);
    await a.now();
    await b.now();
    await a.now();
    expect(a.f.m(sibling).entries).toHaveLength(1);
    expect(b.f.m(sibling).entries).toHaveLength(1);
  });
  it('gives a database put back to an earlier day everything it lost', async () => {
    const a = await device('one');
    const bench = a.f.exercise('Bench');
    await a.now();
    await env.DB.batch([env.DB.prepare('DELETE FROM record'), env.DB.prepare('UPDATE account SET rev = 0')]);
    await a.now();
    const b = await device('one');
    await b.now();
    expect(b.f.ex(bench).name).toBe('Bench');
  });
  it('keeps accounts apart', async () => {
    const a = await device('one'), b = await device('two');
    a.f.exercise('Mine');
    await a.now();
    await b.now();
    expect(b.f.store.graph.exercises.size).toBe(0);
    // The same row id under another account is another row.
    const response = await post('/api/sync', { account: 'one', cursor: 0, changes: [] }, await account('two'));
    expect(response.status).toBe(409);
  });
  it('asks the database once, and lets nothing through that the session doesn’t open', async () => {
    const row = { collection: 'group', id: 'x', data: { name: 'Mine' }, changedAt: 1 };
    const push = (account: string, headers: Record<string, string>) => post('/api/sync', { account, cursor: 0, changes: [row] }, headers);
    const one = await account('one'), two = await account('two'), gone = await account('three', -1);
    await push('one', one);
    const whole = env, { DB } = env;
    let trips = 0;
    type Counted = { real: D1PreparedStatement; bind: (...values: unknown[]) => Counted };
    const counted = (real: D1PreparedStatement): Counted => ({
      real, bind: (...values: unknown[]) => counted(real.bind(...values)),
      ...Object.fromEntries((['first', 'run', 'all'] as const).map(name => [name, () => { trips++; return real[name](); }])),
    });
    env = { ...env, DB: {
      prepare: (sql: string) => counted(DB.prepare(sql)),
      batch: (of: Counted[]) => { trips++; return DB.batch(of.map(s => s.real)); },
    } as never };
    expect((await push('one', one)).status).toBe(200);
    env = whole;
    expect(trips).toBe(1);
    const held = async () => (await env.DB.batch([
      env.DB.prepare('SELECT * FROM record ORDER BY account_id'), env.DB.prepare('SELECT * FROM account ORDER BY id'),
    ])).map(r => r.results);
    const before = await held();
    expect([(await push('one', two)).status, (await push('three', gone)).status, (await push('one', {})).status]).toEqual([409, 401, 401]);
    expect(await held()).toEqual(before);
  });
});

describe('the door', () => {
  const nothing = { account: 'one', cursor: 0, changes: [] };
  it('is shut without a session, and to any other site', async () => {
    const headers = await account('one');
    expect((await post('/api/sync', nothing)).status).toBe(401);
    expect((await post('/api/sync', nothing, { cookie: '__Host-chalk=guess' })).status).toBe(401);
    expect((await post('/api/sync', nothing, { ...headers, origin: 'https://evil.test' })).status).toBe(403);
    expect((await post('/api/sync', nothing, headers)).status).toBe(200);
  });
  it('forgets a session that ran out or signed out, and renews one in use', async () => {
    expect((await post('/api/sync', nothing, await account('one', -1))).status).toBe(401);
    const old = await account('one', 100 * 86_400_000);
    const renewed = await post('/api/sync', nothing, old);
    expect(renewed.headers.get('set-cookie')).toMatch(/^__Host-chalk=token-one; .*HttpOnly; Secure; SameSite=Strict$/);
    expect((await post('/api/sync', nothing, old)).headers.get('set-cookie')).toBeNull();
    await post('/api/signout', {}, old);
    expect((await post('/api/sync', nothing, old)).status).toBe(401);
  });
  it('makes no passkey without the right setup code', async () => {
    const status = async (code: unknown) => (await post('/api/register/options', { code })).status;
    expect([await status(undefined), await status('wrong'), await status('a-long-enough-setup-code')]).toEqual([403, 403, 200]);
    const kept = env.SETUP_CODE;
    for (const secret of [undefined, 'short']) {
      env.SETUP_CODE = secret;
      expect(await status(secret)).toBe(403);
    }
    env.SETUP_CODE = kept;
    const response = await post('/api/register', { code: kept, response: { id: 'x', rawId: 'x', type: 'public-key', response: {} } });
    expect(response.status).toBe(403);
    expect((await post('/api/signin', { response: { id: 'unknown' } })).status).toBe(403);
  });
  it('refuses what it does not know', async () => {
    const headers = await account('one');
    const row = { collection: 'entry', id: 'x', data: null, changedAt: 1 };
    for (const changes of [null, [{ ...row, collection: 'secret' }], [{ ...row, id: '' }], [{ ...row, data: 'x' }], [{ ...row, data: { a: 'x'.repeat(20_000) } }], Array(501).fill(row)]) {
      expect((await post('/api/sync', { ...nothing, changes }, headers)).status).toBe(400);
    }
    expect((await post('/api/nothing', {}, headers)).status).toBe(404);
  });
});
