import assert from 'node:assert/strict';

export async function testMultiplayer({ owner, connect, migration, ID, denied }) {
  await owner.query(await migration('003_arcade_multiplayer.sql'));
  await owner.query(await migration('003_arcade_multiplayer.sql'));
  const players = [ID(101), ID(102), ID(103), ID(104)];
  const [host, one, two, stranger] = players;
  for (const [i, player] of players.entries()) {
    await owner.query('insert into auth.users values ($1)', [player]);
    await owner.query('insert into public.profiles (id,username) values ($1,$2)', [player, 'LobbyPilot' + i]);
  }
  const [a, b, c, d] = await Promise.all(players.map(player => connect(player)));
  const guest = await connect();
  await guest.query('set role anon');
  const dashboard = async connection => (await connection.query(
    'select public.arcade_multiplayer_dashboard(true) as item')).rows[0].item;
  async function command(connection, action, { room, player, invite, code, game, capacity, enabled } = {}) {
    return (await connection.query('select public.arcade_multiplayer_command($1,$2,$3,$4,$5,$6,$7,$8) as item',
      [action, room, player, invite, code, game, capacity, enabled])).rows[0].item.code;
  }
  const friendship = (left, right) => owner.query(
    'insert into arcade_social.relationships values (least($1::uuid,$2::uuid),greatest($1::uuid,$2::uuid),$1,true)',
    [left, right]);
  const latestInvite = async conn => (await dashboard(conn)).invites.find(item => item.direction === 'incoming')?.id;
  const send = (target, room) => command(a, 'invite', { player: target, room });
  function social(conn, action, target) {
    return conn.query('select public.arcade_social_change($1,$2,null) as item', [action, target])
      .then(result => result.rows[0].item.code);
  }

  await denied(dashboard(guest));
  await denied(command(guest, 'create', { game: 'cell-wars', capacity: 2 }));
  await denied(d.query('select * from arcade_multiplayer.lobbies'));
  await denied(d.query('select * from arcade_multiplayer.members'));
  await denied(d.query('select * from arcade_multiplayer.invites'));
  const rls = await owner.query("select count(*)::int as count from pg_tables where schemaname = 'arcade_multiplayer' and rowsecurity");
  assert.equal(rls.rows[0].count, 4);
  const realtime = await owner.query("select count(*)::int as count from pg_publication_tables where schemaname = 'arcade_multiplayer'");
  assert.equal(realtime.rows[0].count, 0);
  assert.equal(await command(a, 'create', { game: 'snake', capacity: 2 }), 'invalid_settings');
  assert.equal(await command(a, 'create', { game: 'cell-wars', capacity: 9 }), 'invalid_settings');
  assert.equal(await command(a, 'create', { game: 'cell-wars', capacity: 2 }), 'ok');
  const initial = (await dashboard(a)).lobby;
  const room = initial.id;
  assert.match(initial.lobby_code, /^[0-9A-F]{6}$/);
  assert.equal(initial.status, 'waiting');
  assert.equal(initial.members.length, 1);
  assert.equal(await command(a, 'create', { game: 'cell-wars', capacity: 2 }), 'already_member');
  assert.equal((await dashboard(d)).lobby, null);
  assert.equal(await command(d, 'settings', { room, capacity: 8 }), 'lobby_unavailable');
  assert.equal(await command(d, 'join', { code: initial.lobby_code }), 'join_unavailable');
  await friendship(host, one);
  await friendship(host, two);
  await friendship(one, two);
  assert.ok((await dashboard(a)).social.people.some(person => person.id === one));
  assert.equal((await dashboard(b)).allow_invites, false);
  assert.equal(await send(one, room), 'invite_unavailable');
  assert.equal(await command(b, 'privacy', { enabled: true }), 'ok');
  assert.equal(await command(c, 'privacy', { enabled: true }), 'ok');
  assert.equal(await command(d, 'privacy', { enabled: true }), 'ok');
  assert.equal(await send(stranger, room), 'invite_unavailable');
  assert.equal(await send(host, room), 'invite_unavailable');
  assert.equal(await send(one, room), 'ok');
  let inviteOne = await latestInvite(b);
  assert.equal((await dashboard(b)).lobby, null);
  assert.ok(!Object.hasOwn((await dashboard(b)).invites[0], 'lobby_code'));
  assert.equal(await send(one, room), 'already_invited');
  assert.equal(await command(d, 'accept', { invite: inviteOne }), 'invite_unavailable');
  assert.equal(await command(b, 'revoke', { invite: inviteOne }), 'invite_unavailable');
  assert.equal(await command(a, 'decline', { invite: inviteOne }), 'invite_unavailable');
  assert.equal(await command(b, 'decline', { invite: inviteOne }), 'ok');
  assert.equal(await send(one, room), 'ok');
  assert.notEqual(await latestInvite(b), inviteOne);
  assert.equal(await command(a, 'revoke', { invite: await latestInvite(b) }), 'ok');

  assert.equal(await send(one, room), 'ok');
  assert.equal(await social(a, 'remove', one), 'ok');
  assert.equal(await latestInvite(b), undefined);
  await friendship(host, one);
  assert.equal(await latestInvite(b), undefined);
  assert.equal(await send(one, room), 'ok');
  assert.equal(await command(b, 'privacy', { enabled: false }), 'ok');
  assert.equal(await command(b, 'privacy', { enabled: true }), 'ok');
  assert.equal(await latestInvite(b), undefined);
  assert.equal(await send(one, room), 'ok');
  inviteOne = await latestInvite(b);
  await owner.query("update arcade_multiplayer.invites set expires_at = now() - interval '1 second' where id = $1", [inviteOne]);
  assert.equal(await latestInvite(b), undefined);
  assert.equal(await command(b, 'accept', { invite: inviteOne }), 'invite_expired');

  assert.equal(await send(one, room), 'ok');
  assert.equal(await send(two, room), 'ok');
  inviteOne = await latestInvite(b);
  const inviteTwo = await latestInvite(c);
  const cPid = (await c.query('select pg_backend_pid() as pid')).rows[0].pid;
  await b.query('begin');
  assert.equal(await command(b, 'accept', { invite: inviteOne }), 'ok');
  const waiting = command(c, 'accept', { invite: inviteTwo });
  let sawLock = false;
  try {
    for (let i = 0; i < 35 && !sawLock; i++) {
      const event = (await owner.query('select wait_event_type from pg_stat_activity where pid = $1', [cPid])).rows[0];
      sawLock = event?.wait_event_type === 'Lock';
      if (!sawLock) await new Promise(resolve => setTimeout(resolve, 10));
    }
  } finally {
    await b.query('commit');
  }
  assert.equal(await waiting, 'lobby_full');
  assert.ok(sawLock);
  assert.equal(await command(b, 'accept', { invite: inviteOne }), 'invite_unavailable');
  assert.equal(await command(b, 'close', { room }), 'host_required');
  assert.equal(await command(b, 'kick', { room, player: host }), 'host_required');
  assert.equal(await command(b, 'ready', { room, player: host, enabled: true }), 'ok');
  assert.deepEqual((await dashboard(b)).lobby.members.map(person => person.ready), [false, true]);
  assert.equal(await command(a, 'settings', { room, capacity: 3 }), 'ok');
  assert.equal(await command(c, 'join', { code: initial.lobby_code.toLowerCase() }), 'ok');
  assert.equal(await command(a, 'settings', { room, capacity: 2 }), 'invalid_settings');
  assert.equal(await social(b, 'block', two), 'ok');
  assert.equal((await dashboard(b)).lobby, null);
  assert.equal((await dashboard(c)).lobby.members.some(person => person.id === one), false);
  assert.equal(await send(one, room), 'invite_unavailable');
  assert.equal(await social(b, 'unblock', two), 'ok');
  assert.equal(await command(a, 'kick', { room, player: two }), 'ok');
  assert.equal((await dashboard(c)).lobby, null);
  assert.equal(await command(c, 'join', { code: initial.lobby_code }), 'join_unavailable');

  assert.equal(await send(two, room), 'ok');
  assert.equal(await command(c, 'accept', { invite: await latestInvite(c) }), 'ok');
  assert.equal(await command(a, 'start_test', { room }), 'not_ready');
  assert.equal(await command(a, 'ready', { room, enabled: true }), 'ok');
  assert.equal(await command(c, 'ready', { room, enabled: true }), 'ok');
  assert.equal(await command(a, 'start_test', { room }), 'ok');
  assert.equal((await dashboard(c)).lobby.status, 'starting');
  await owner.query("update arcade_multiplayer.lobbies set starts_at = now() - interval '2 seconds' where id = $1", [room]);
  assert.equal((await dashboard(c)).lobby.status, 'running');
  await owner.query("update arcade_multiplayer.lobbies set starts_at = now() - interval '35 seconds' where id = $1", [room]);
  assert.equal((await dashboard(c)).lobby.status, 'ended');
  assert.equal(await command(c, 'leave', { room }), 'ok');

  assert.equal(await command(a, 'create', { game: 'cell-wars', capacity: 3 }), 'ok');
  const second = (await dashboard(a)).lobby;
  assert.notEqual(second.lobby_code, initial.lobby_code);
  assert.equal(await send(two, second.id), 'ok');
  await owner.query("update arcade_multiplayer.lobbies set host_until = now() + interval '5 seconds' where id = $1", [second.id]);
  await dashboard(a);
  assert.equal((await owner.query("select host_until > now() + interval '2 minutes' as renewed from arcade_multiplayer.lobbies where id = $1", [second.id])).rows[0].renewed, true);
  await owner.query("update arcade_multiplayer.lobbies set host_until = now() - interval '1 second' where id = $1", [second.id]);
  assert.equal((await dashboard(a)).lobby.status, 'expired');
  assert.equal(await command(a, 'close', { room: second.id }), 'lobby_closed');
  assert.equal(await command(c, 'join', { code: second.lobby_code }), 'lobby_closed');

  assert.equal(await command(a, 'create', { game: 'cell-wars', capacity: 4 }), 'ok');
  const third = (await dashboard(a)).lobby;
  assert.equal(await send(two, third.id), 'ok');
  assert.equal(await command(a, 'close', { room: third.id }), 'ok');
  assert.equal(await command(c, 'join', { code: third.lobby_code }), 'lobby_closed');
  assert.equal((await dashboard(c)).invites.length, 0);
  assert.equal(await command(a, 'create', { game: 'cell-wars', capacity: 2 }), 'ok');
  const fourth = (await dashboard(a)).lobby.id;
  assert.equal(await send(two, fourth), 'ok');
  assert.equal(await command(c, 'accept', { invite: await latestInvite(c) }), 'ok');
  assert.equal(await command(a, 'ready', { room: fourth, enabled: true }), 'ok');
  assert.equal(await command(c, 'ready', { room: fourth, enabled: true }), 'ok');
  assert.equal(await command(a, 'start_test', { room: fourth }), 'ok');
  assert.equal(await command(c, 'leave', { room: fourth }), 'ok');
  assert.equal((await dashboard(a)).lobby.status, 'ended');
  for (let i = 1; i < 8; i++) assert.equal(await command(d, 'join', { code: initial.lobby_code }), 'join_unavailable');
  assert.equal(await command(d, 'join', { code: initial.lobby_code }), 'join_limit');
}
