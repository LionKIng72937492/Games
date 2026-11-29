import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { testMultiplayer } from './multiplayer-db.mjs';
import { testCellWarsSql } from './cellwars-db.mjs';

const modules = process.env.ARCADE_QA_MODULES;
assert.ok(modules, 'Set ARCADE_QA_MODULES to the temporary QA node_modules directory (see SETUP.md).');
const { default: EmbeddedPostgres } = await import(pathToFileURL(resolve(modules, 'embedded-postgres/dist/index.js')));
const migration = file => readFile(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8');
const ID = index => '00000000-0000-4000-8000-' + String(index).padStart(12, '0');

test('Social and multiplayer RPCs in an isolated PostgreSQL cluster', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'arcade-social-db-'));
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    port: Number(process.env.ARCADE_QA_PORT || '55482'),
    user: 'postgres',
    password: randomBytes(16).toString('hex'),
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
    onLog: () => {}
  });
  const clients = [];
  let started = false;

  async function connect(actor, session = ID(10)) {
    const connection = pg.getPgClient('postgres', '127.0.0.1');
    clients.push(connection);
    await connection.connect();
    if (actor) {
      await connection.query('set role authenticated');
      await connection.query("select set_config('request.jwt.claims', $1, false)",
        [JSON.stringify({ sub: actor, session_id: session })]);
    }
    return connection;
  }
  const rpc = async (connection, method, ...args) => {
    const placeholders = args.map((_, i) => '$' + (i + 1)).join(',');
    const result = await connection.query('select public.arcade_social_' + method + '(' + placeholders + ') as data', args);
    return result.rows[0].data;
  };
  const code = async (connection, method, ...args) => (await rpc(connection, method, ...args)).code;
  const denied = promise => assert.rejects(promise, { code: '42501' });

  try {
    await pg.initialise();
    await pg.start();
    started = true;
    const owner = await connect();
    await owner.query(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id));
      create function auth.jwt() returns jsonb language sql stable set search_path = '' as
        $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
      create function auth.uid() returns uuid language sql stable set search_path = '' as
        $$ select (auth.jwt() ->> 'sub')::uuid $$;
      grant usage on schema auth to authenticated;
      create table public.profiles (id uuid primary key references auth.users(id), username text unique,
        avatar_url text, created_at timestamptz);
      create policy legacy_read on public.profiles for select to authenticated using (true);
    `);
    const [alice, bob, clara] = [ID(1), ID(2), ID(3)];
    await owner.query('insert into auth.users values ($1),($2),($3)', [alice, bob, clara]);
    await owner.query("insert into public.profiles values ($1,'NeonAlice',null,'2025-01-01'), ($2,'BOB_Arcade',null,null)", [alice, bob]);
    await owner.query(await migration('001_arcade_profiles.sql'));
    await owner.query(await migration('002_arcade_social.sql'));
    await owner.query(await migration('002_arcade_social.sql'));

    const a = await connect(alice);
    const b = await connect(bob);
    const c = await connect(clara);
    const guest = await connect();
    await guest.query('set role anon');
    await denied(rpc(guest, 'snapshot'));
    await denied(rpc(guest, 'search', 'NeonAlice'));
    await denied(b.query('select arcade_social.is_blocked($1,$2)', [alice, bob]));
    await denied(c.query('select * from arcade_social.presence'));
    await denied(c.query('select * from arcade_social.relationships'));
    await denied(c.query('insert into arcade_social.blocks values ($1,$2)', [alice, bob]));
    await denied(c.query('update arcade_social.settings set discoverable = true'));
    assert.equal((await owner.query("select count(*)::int as count from pg_publication_tables where schemaname = 'arcade_social'")).rows[0].count, 0);
    assert.equal((await a.query('select id from public.profiles')).rows[0].id, alice);
    assert.equal((await a.query('select id from public.profiles where id = $1', [bob])).rowCount, 0);
    assert.equal((await b.query("update public.profiles set username = 'Spoof' where id = $1", [alice])).rowCount, 0);
    assert.equal((await c.query("insert into public.profiles (id,username) values ($1,'Clara_1') returning username", [clara])).rows[0].username, 'Clara_1');
    assert.deepEqual((await rpc(b, 'snapshot')).privacy, { discoverable: false, visibility: 'private', share_game: false });
    assert.equal((await rpc(a, 'search', 'bob_arcade')).profile, null);
    assert.equal(await code(a, 'change', 'send', bob, 'BOB_Arcade'), 'unavailable');
    assert.equal(await code(a, 'change', 'send', alice, 'NeonAlice'), 'invalid_action');
    await rpc(a, 'privacy', true, 'online', true);
    await rpc(b, 'privacy', true, 'private', false);
    await rpc(c, 'privacy', true, 'online', true);

    const search = (await rpc(a, 'search', 'bob_ARCADE')).profile;
    assert.deepEqual(search, { id: bob, username: 'BOB_Arcade', avatar_url: null, relation: null });
    assert.equal((await rpc(a, 'search', 'bob')).profile, null);
    assert.equal(await code(a, 'search', '%Bob%'), 'invalid_name');
    assert.equal(await code(a, 'change', 'send', clara, 'BOB_Arcade'), 'unavailable');
    assert.equal(await code(a, 'change', 'send', bob, 'BOB_Arcade'), 'ok');
    assert.equal(await code(a, 'change', 'send', bob, 'Bob_Arcade'), 'already_sent');
    assert.equal(await code(a, 'change', 'accept', bob, null), 'not_pending');
    assert.equal(await code(b, 'change', 'cancel', alice, null), 'not_pending');
    assert.equal(await code(c, 'change', 'accept', bob, null), 'not_pending');
    assert.deepEqual((await rpc(c, 'snapshot')).people, []);
    assert.equal((await rpc(a, 'snapshot')).people[0].relation, 'sent');
    assert.equal((await rpc(b, 'snapshot')).people[0].relation, 'received');
    assert.equal(await code(b, 'change', 'decline', alice, null), 'ok');
    assert.equal(await code(b, 'change', 'send', alice, 'NeonAlice'), 'ok');
    assert.equal(await code(b, 'change', 'cancel', alice, null), 'ok');

    await a.query('begin');
    assert.equal(await code(a, 'change', 'send', bob, 'BOB_Arcade'), 'ok');
    const bobPid = (await b.query('select pg_backend_pid() as pid')).rows[0].pid;
    const cross = code(b, 'change', 'send', alice, 'NeonAlice');
    let waitedForLock = false;
    try {
      for (let i = 0; i < 30 && !waitedForLock; i++) {
        const activity = (await owner.query('select wait_event_type from pg_stat_activity where pid = $1', [bobPid])).rows[0];
        waitedForLock = activity?.wait_event_type === 'Lock';
        if (!waitedForLock) await new Promise(resolve => setTimeout(resolve, 10));
      }
    } finally {
      await a.query('commit');
    }
    assert.equal(await cross, 'already_received');
    assert.ok(waitedForLock, 'The second client must wait while the first transaction holds the pair lock');
    assert.equal(await code(b, 'change', 'accept', alice, null), 'ok');
    assert.equal(await code(a, 'change', 'send', bob, 'BOB_Arcade'), 'already_friend');

    const tab1 = ID(21);
    const tab2 = ID(22);
    const tab3 = ID(23);
    const aOtherDevice = await connect(alice, ID(11));
    assert.equal(await rpc(b, 'heartbeat', tab1, 'cell-wars'), false);
    assert.equal(await rpc(a, 'heartbeat', tab1, 'snake'), true);
    assert.equal((await rpc(b, 'snapshot')).people[0].game, 'snake');
    assert.equal((await rpc(c, 'search', 'NeonAlice')).profile.online, undefined);
    assert.equal((await rpc(c, 'snapshot')).people.length, 0);
    await rpc(a, 'heartbeat', tab2, 'cell-wars');
    assert.equal((await rpc(b, 'snapshot')).people[0].game, 'cell-wars');
    await rpc(a, 'leave', tab2, false);
    assert.equal((await rpc(b, 'snapshot')).people[0].game, 'snake');
    await rpc(aOtherDevice, 'heartbeat', tab3, 'terra-ascend');
    await rpc(a, 'leave', tab1, true);
    assert.equal((await rpc(b, 'snapshot')).people[0].game, 'terra-ascend');
    await owner.query("update arcade_social.presence set expires_at = now() - interval '1 second' where player_id = $1", [alice]);
    assert.equal((await rpc(b, 'snapshot')).people[0].online, null);
    await rpc(a, 'heartbeat', tab1, 'neon-frontier');
    assert.equal((await rpc(b, 'snapshot')).people[0].online, true);
    await rpc(a, 'privacy', true, 'online', false);
    assert.equal((await rpc(b, 'snapshot')).people[0].game, null);
    await rpc(a, 'privacy', true, 'invisible', true);
    assert.equal((await rpc(b, 'snapshot')).people[0].online, null);
    assert.equal(await rpc(a, 'heartbeat', tab1, 'snake'), false);
    assert.ok(!Object.hasOwn((await rpc(b, 'snapshot')).people[0], 'expires_at'));

    assert.equal(await code(a, 'change', 'remove', bob, null), 'ok');
    assert.equal(await code(b, 'change', 'send', alice, 'NeonAlice'), 'ok');
    const results = await Promise.all([
      code(a, 'change', 'block', bob, null), code(aOtherDevice, 'change', 'accept', bob, null)
    ]);
    assert.equal(results[0], 'ok');
    assert.ok(['ok', 'not_pending'].includes(results[1]));
    assert.equal((await rpc(a, 'snapshot')).people[0].relation, 'blocked');
    assert.deepEqual((await rpc(b, 'snapshot')).people, []);
    assert.equal((await rpc(a, 'search', 'bob_arcade')).profile, null);
    assert.equal((await rpc(b, 'search', 'neonalice')).profile, null);
    assert.equal(await code(b, 'change', 'send', alice, 'NeonAlice'), 'unavailable');
    assert.equal(await code(b, 'change', 'unblock', alice, null), 'ok');
    assert.equal((await rpc(b, 'search', 'neonalice')).profile, null);
    assert.equal(await code(a, 'change', 'unblock', bob, null), 'ok');
    assert.equal((await rpc(b, 'search', 'neonalice')).profile.id, alice);
    assert.deepEqual((await rpc(a, 'snapshot')).people, []);

    for (let i = 0; i < 10; i++) assert.equal(await code(c, 'change', 'send', bob, 'WrongName'), 'unavailable');
    assert.equal(await code(c, 'change', 'send', bob, 'BOB_Arcade'), 'request_limit');
    for (let i = 0; i < 29; i++) assert.equal(await code(c, 'search', 'Fox_123'), 'ok');
    assert.equal(await code(c, 'search', 'BOB_Arcade'), 'search_limit');
    assert.equal((await owner.query("select username, created_at::date::text from public.profiles where id = $1", [alice])).rows[0].created_at, '2025-01-01');
    await t.test('Lobby lifecycle, invitations, authorization and simultaneous joins with four identities', () =>
      testMultiplayer({ owner, connect, migration, ID, denied }));
    await t.test('Cell Wars invite-only match authorization, clock and rematch', () =>
      testCellWarsSql({ owner, connect, migration, ID, denied }));
  } finally {
    await Promise.allSettled(clients.map(client => client.end()));
    if (started) await pg.stop();
    await rm(dir, { recursive: true, force: true });
  }
});
