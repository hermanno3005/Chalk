import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import { backUpEveryone } from '../worker/backups';
import worker, { type Env } from '../worker/index';
import { join } from '../worker/passkeys';
import { hashed } from '../worker/sessions';

const origin = 'https://chalk.test', day = 86_400_000;
let env: Env, dispose: () => Promise<void>, upgraded: unknown[];
const migrations = new URL('../migrations/', import.meta.url);
const files = readdirSync(migrations).sort();

async function migrate(names: string[]) {
  for (const file of names) {
    const sql = readFileSync(new URL(file, migrations), 'utf8').replace(/--.*$/gm, '');
    for (const statement of sql.split(';').filter(s => s.trim())) await env.DB.prepare(statement).run();
  }
}
beforeAll(async () => {
  const proxy = await getPlatformProxy<Env>({ persist: false });
  env = { ...proxy.env, SETUP_CODE: 'a-long-enough-setup-code' };
  dispose = proxy.dispose;
  // As it is online today: one account, which was there before anyone could be invited.
  await migrate(files.slice(0, 2));
  await env.DB.prepare("INSERT INTO account (id, created_at) VALUES ('first', 5), ('later', 9)").run();
  await env.DB.prepare("INSERT INTO record (account_id, collection, id, data, changed_at, rev) VALUES ('first', 'gym', 'g', '{}', 1, 1)").run();
  await migrate(files.slice(2));
  const counted = 'SELECT id, is_owner, (SELECT count(*) FROM record WHERE account_id = account.id) AS rows FROM account ORDER BY created_at';
  upgraded = (await env.DB.prepare(counted).all()).results;
}, 60_000);
afterAll(() => dispose());

it('makes the account that was there the owner, and keeps its record', () => {
  expect(upgraded).toEqual([{ id: 'first', is_owner: 1, rows: 1 }, { id: 'later', is_owner: 0, rows: 0 }]);
});

const ask = (path: string, body: unknown, cookie = '') => worker.fetch(new Request(origin + path, {
  method: 'POST', body: JSON.stringify(body), headers: { origin, 'content-type': 'application/json', cookie },
}) as never, env);
const answer = async (path: string, body: unknown, cookie = ''): Promise<any> => (await ask(path, body, cookie)).json();

async function signIn(id: string) {
  await env.DB.prepare('INSERT OR REPLACE INTO session (token_hash, account_id, expires_at, name, seen_at) VALUES (?, ?, ?, ?, ?)')
    .bind(await hashed(`token-${id}`), id, Date.now() + 399 * day, 'iPhone', Date.now()).run();
  return `__Host-chalk=token-${id}`;
}
/** What `register` does once the passkey itself has been checked, which takes a browser (`npm run e2e`). */
const use = async (link: string, passkey = crypto.randomUUID()) => join(await hashed(link.split('#')[1]), [passkey, 'key', 0, '[]', Date.now()], env);
const change = (id: string, name: string) => ({ collection: 'gym', id, data: { id, name }, changedAt: Date.now() });

let owner: string;
beforeEach(async () => {
  for (const table of ['account', 'invite']) await env.DB.prepare(`DELETE FROM ${table}`).run();
  await env.DB.prepare("INSERT INTO account (id, created_at, is_owner) VALUES ('owner', 1, 1)").run();
  owner = await signIn('owner');
});
async function person(name: string) {
  const { link } = await answer('/api/people/invite', { name }, owner);
  const id = await use(link);
  return { id, name, cookie: await signIn(id) };
}

describe('an invite', () => {
  it('makes one account, once', async () => {
    const { link, people } = await answer('/api/people/invite', { name: '  Dana\n ' }, owner);
    expect(link).toMatch(/^https:\/\/chalk\.test\/join#[0-9a-f]{64}$/);
    expect(people).toMatchObject([{ name: 'Dana', hasJoined: false, seenAt: null }]);
    expect(people[0].invitedUntil).toBeGreaterThan(Date.now() + 6.9 * day);
    const token = link.split('#')[1];
    // Only its hash is kept.
    expect(JSON.stringify((await env.DB.prepare('SELECT * FROM invite').all()).results)).not.toContain(token);
    expect(await answer('/api/invite', { invite: token })).toEqual({ account: people[0].id, name: 'Dana' });
    const options = await answer('/api/register/options', { invite: token });
    expect([options.user.name, atob(options.user.id.replace(/-/g, '+').replace(/_/g, '/'))]).toEqual(['Dana', people[0].id]);

    // Two at the same moment: one gets in.
    const tries = await Promise.allSettled([use(link), use(link)]);
    expect(tries.map(t => t.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM passkey').first()).toEqual({ n: 1 });
    for (const path of ['/api/invite', '/api/register/options', '/api/register']) expect((await ask(path, { invite: token })).status).toBe(410);
    expect((await answer('/api/people', {}, owner)).people).toMatchObject([{ id: people[0].id, hasJoined: true, invitedUntil: null }]);
  });

  it('runs out, is withdrawn, and is replaced', async () => {
    const first = await answer('/api/people/invite', { name: 'Dana' }, owner), [{ id }] = first.people;
    const second = await answer('/api/people/invite-again', { id }, owner);
    expect(second.people).toHaveLength(1);
    await expect(use(first.link)).rejects.toThrow('used or has run out');
    await env.DB.prepare('UPDATE invite SET expires_at = ?').bind(Date.now() - 1).run();
    await expect(use(second.link)).rejects.toThrow('used or has run out');
    expect((await answer('/api/people', {}, owner)).people).toEqual([]);

    const third = await answer('/api/people/invite', { name: 'Kim' }, owner);
    expect((await answer('/api/people/remove', { id: third.people[0].id }, owner)).people).toEqual([]);
    await expect(use(third.link)).rejects.toThrow('used or has run out');
    expect(await env.DB.prepare('SELECT count(*) AS n FROM account').first()).toEqual({ n: 1 });
  });

  it('is a way back into the same record for whoever lost their passkey', async () => {
    const dana = await person('Dana');
    await ask('/api/sync', { account: dana.id, cursor: 0, changes: [change('g', 'Hers')] }, dana.cookie);
    const { link } = await answer('/api/people/invite-again', { id: dana.id }, owner);
    expect(await use(link)).toBe(dana.id);
    expect((await answer('/api/sync', { account: dana.id, cursor: 0, changes: [] }, dana.cookie)).changes).toHaveLength(1);
    expect(await env.DB.prepare('SELECT count(*) AS n FROM passkey WHERE account_id = ?').bind(dana.id).first()).toEqual({ n: 2 });
    // Never into the owner's, whoever asks.
    expect((await ask('/api/people/invite-again', { id: 'owner' }, owner)).status).toBe(404);
  });

  it('wants a name, and nothing but a real token', async () => {
    for (const name of ['', '   ', undefined, 7, 'x'.repeat(41)]) expect((await ask('/api/people/invite', { name }, owner)).status).toBe(400);
    for (const invite of ['', 'nope', null, 5, {}, ['a']]) expect((await ask('/api/invite', { invite })).status).toBe(410);
    // An invite that is over is no way round the setup code, nor the code round it.
    expect((await ask('/api/register/options', { invite: 'nope', code: 'a-long-enough-setup-code' })).status).toBe(410);
    expect((await ask('/api/register/options', {})).status).toBe(403);
  });
});

it('gives the setup code to the owner’s account alone, however old the others are', async () => {
  await env.DB.prepare("INSERT INTO account (id, name, created_at) VALUES ('older', 'Kim', 0)").run();
  await env.DB.prepare("INSERT INTO passkey (id, account_id, public_key, counter, transports, created_at) VALUES ('pk', 'owner', '', 0, '[]', 0)").run();
  const options = await answer('/api/register/options', { code: 'a-long-enough-setup-code' });
  expect(atob(options.user.id)).toBe('owner');
  expect(options.excludeCredentials).toMatchObject([{ id: 'pk' }]);
});

describe('people', () => {
  /** Everything a session can ask for. A new address belongs here as well. */
  const everything = (account: string, id: string): [string, object][] => [
    ['/api/sync', { account, cursor: 0, changes: [] }],
    ['/api/backups', {}], ['/api/backups/read', { madeAt: 1000 }], ['/api/devices', {}], ['/api/reader', {}],
    ['/api/people', {}], ['/api/people/invite', { name: 'Eve' }], ['/api/people/invite-again', { id }], ['/api/people/remove', { id }],
  ];

  it('never see or change anything of each other’s', async () => {
    const source = readFileSync(new URL('../worker/index.ts', import.meta.url), 'utf8');
    const tried = [...everything('', '').map(([path]) => path), '/api/backups/make', '/api/devices/end', '/api/reader/new', '/api/reader/end', '/api/account/delete'];
    const open = ['/api/register/options', '/api/register', '/api/signin/options', '/api/signin', '/api/signout', '/api/invite'];
    expect([...new Set(source.match(/'\/api\/[a-z/-]+[a-z]'/g))].map(p => p.slice(1, -1)).sort()).toEqual([...new Set([...tried, ...open])].sort());

    const dana = await person('Dana'), kim = await person('Kim');
    const secret = 'Danas secret gym';
    await ask('/api/sync', { account: dana.id, cursor: 0, changes: [change('shared-id', secret)] }, dana.cookie);
    await env.DB.prepare('INSERT INTO backup (account_id, made_at, rev, entries) VALUES (?, 1000, 1, 7)').bind(dana.id).run();
    await env.DB.prepare('INSERT INTO backup_part (account_id, made_at, part, data) VALUES (?, 1000, 0, ?)').bind(dana.id, JSON.stringify([['gym', { name: secret }]])).run();
    await answer('/api/reader/new', {}, dana.cookie);
    const kept = async () => {
      const all: Record<string, unknown> = {};
      for (const table of ['account', 'passkey', 'record', 'backup', 'backup_part', 'reader', 'session']) {
        all[table] = (await env.DB.prepare(`SELECT * FROM ${table} WHERE ${table === 'account' ? 'id' : 'account_id'} = ?`).bind(dana.id).all()).results;
      }
      return all;
    };
    const before = await kept();

    // Kim, the owner, and nobody at all, each asking as themselves and as if they were Dana.
    for (const [who, id] of [[kim.cookie, kim.id], [owner, 'owner'], ['', ''], ['__Host-chalk=made-up', '']]) {
      for (const account of [id, dana.id]) {
        for (const [path, body] of everything(account, 'nobody')) {
          const response = await ask(path, body, who), text = await response.text();
          expect(text, `${path} as ${id}`).not.toContain('secret');
          if (path === '/api/people' && who === owner) expect(Object.keys(JSON.parse(text).people[0]).sort()).toEqual(['hasJoined', 'id', 'invitedUntil', 'name', 'seenAt']);
          else if (path === '/api/devices' && response.ok) expect(JSON.parse(text).devices).toHaveLength(1);
          else if (path === '/api/reader' && response.ok) expect(text).toBe('{"reader":null}');
        }
      }
      // Writing under her account, or under the ids of her rows in one's own.
      await ask('/api/sync', { account: dana.id, cursor: 0, changes: [change('shared-id', 'overwritten'), change('new', 'added')] }, who);
      await ask('/api/sync', { account: id, cursor: 0, changes: [change('shared-id', 'my own')] }, who);
      const sessionID = (await hashed(`token-${dana.id}`)).slice(0, 16);
      for (const [path, body] of [['/api/devices/end', {}], ['/api/devices/end', { id: sessionID }], ['/api/reader/end', {}], ['/api/reader/new', {}], ['/api/backups/make', { account: dana.id }]] as const) await ask(path, body, who);
      expect(await kept(), `after ${id}`).toEqual(before);
    }
    // Hers alone still sees it.
    expect((await answer('/api/sync', { account: dana.id, cursor: 0, changes: [] }, dana.cookie)).changes).toMatchObject([{ data: { name: secret } }]);
  });

  it('are the owner’s business alone', async () => {
    const dana = await person('Dana'), kim = await person('Kim');
    for (const [path, body] of everything(kim.id, dana.id).filter(([path]) => path.startsWith('/api/people'))) {
      expect((await ask(path, body, kim.cookie)).status, path).toBe(403);
      expect((await ask(path, body)).status, path).toBe(401);
    }
    expect((await answer('/api/people', {}, owner)).people.map((p: { name: string }) => p.name)).toEqual(['Dana', 'Kim']);
    expect((await answer('/api/sync', { account: kim.id, cursor: 0, changes: [] }, kim.cookie)).isOwner).toBe(false);
    expect((await answer('/api/sync', { account: 'owner', cursor: 0, changes: [] }, owner)).isOwner).toBe(true);
  });

  /** How many rows each table has for an account, whichever tables there are. */
  async function left(id: string) {
    const { results: tables } = await env.DB.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all<{ name: string }>();
    const counts: Record<string, number> = {};
    for (const { name } of tables) {
      const { results: columns } = await env.DB.prepare(`SELECT name FROM pragma_table_info('${name}')`).all<{ name: string }>();
      const column = name === 'account' ? 'id' : columns.find(c => c.name === 'account_id')?.name;
      if (column) counts[name] = (await env.DB.prepare(`SELECT count(*) AS n FROM ${name} WHERE ${column} = ?`).bind(id).first<{ n: number }>())!.n;
    }
    return counts;
  }
  async function settled(name: string) {
    const one = await person(name);
    await ask('/api/sync', { account: one.id, cursor: 0, changes: [change('g', name)] }, one.cookie);
    await backUpEveryone(env);
    await ask('/api/reader/new', {}, one.cookie);
    await ask('/api/people/invite-again', { id: one.id }, owner);
    expect(Object.values(await left(one.id)).every(n => n === 1), JSON.stringify(await left(one.id))).toBe(true);
    return one;
  }
  it('can delete their own account, and nothing of it stays', async () => {
    const dana = await settled('Dana'), kim = await settled('Kim');
    const response = await ask('/api/account/delete', { id: kim.id }, dana.cookie);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(new Set(Object.values(await left(dana.id)))).toEqual(new Set([0]));
    expect(new Set(Object.values(await left(kim.id)))).toEqual(new Set([1]));
    expect((await ask('/api/sync', { account: dana.id, cursor: 0, changes: [] }, dana.cookie)).status).toBe(401);
  });
  it('are removed by the owner, whom nothing removes', async () => {
    const dana = await settled('Dana');
    expect((await answer('/api/people/remove', { id: dana.id }, owner)).people).toEqual([]);
    expect(new Set(Object.values(await left(dana.id)))).toEqual(new Set([0]));
    expect((await ask('/api/account/delete', {}, owner)).status).toBe(403);
    await ask('/api/people/remove', { id: 'owner' }, owner);
    expect((await ask('/api/sync', { account: 'owner', cursor: 0, changes: [] }, owner)).status).toBe(200);
    for (const id of [undefined, '', 4, {}]) expect((await ask('/api/people/remove', { id }, owner)).status).toBe(400);
  });
});
