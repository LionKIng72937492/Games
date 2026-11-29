import assert from 'node:assert/strict';

export async function testCellWarsSql({ owner, connect, migration, ID, denied }) {
  await owner.query(await migration('004_arcade_cellwars_multiplayer.sql'));
  await owner.query(await migration('004_arcade_cellwars_multiplayer.sql'));
  const [host, friend, stranger] = [ID(201), ID(202), ID(203)];
  for (const [index, person] of [host, friend, stranger].entries()) {
    await owner.query('insert into auth.users values ($1)', [person]);
    await owner.query('insert into profiles (id,username) values ($1,$2)', [person, 'MatchPlayer' + index]);
  }
  const sessions = [ID(221), ID(222), ID(223)];
  const actors = [host, friend, stranger];
  for (const [index, person] of actors.entries()) {
    await owner.query('insert into auth.sessions values ($1,$2)', [sessions[index], person]);
  }
  const [a, b, c] = await Promise.all(actors.map((id, i) => connect(id, sessions[i])));
  const guest = await connect();
  await guest.query('set role anon');
  const cmd = async (db, action, { lobby, player, invite, game, capacity, enabled, bots, difficulty, seconds } = {}) =>
    (await db.query('select public.arcade_multiplayer_command($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) as response',
      [action,lobby,player,invite,game,capacity,enabled,bots,difficulty,seconds])).rows[0].response.code;
  const snapshot = async db => (await db.query('select public.arcade_multiplayer_dashboard(false) as response')).rows[0].response;
  const access = async (db, id) => (await db.query('select public.arcade_cellwars_match_access($1) as response', [id])).rows[0].response;
  assert.equal(await cmd(b, 'join'), 'invalid_action');
  assert.equal(await cmd(a, 'start_test'), 'invalid_action');
  assert.equal((await owner.query("select to_regprocedure('public.arcade_multiplayer_command(text,uuid,uuid,uuid,text,text,integer,boolean)') as old")).rows[0].old, null);
  await denied(access(guest, ID(300)));
  await owner.query('insert into arcade_social.relationships values ($1,$2,$1,true)', [host,friend]);
  await cmd(b,'privacy',{enabled:true});
  assert.equal(await cmd(a,'create',{game:'cell-wars',capacity:4}), 'ok');
  const room = (await snapshot(a)).lobby;
  const lobby = room.id;
  assert.equal(Object.hasOwn(room, 'lobby_code'), false);
  assert.equal(await cmd(a,'settings',{lobby,capacity:4,bots:21,difficulty:'hard',seconds:60}), 'invalid_settings');
  assert.equal(await cmd(a,'settings',{lobby,capacity:4,bots:12,difficulty:'hard',seconds:60}), 'ok');
  assert.equal(await cmd(a,'invite',{lobby,player:friend}), 'ok');
  const invite = (await snapshot(b)).invites[0].id;
  assert.equal(await cmd(c,'accept',{invite}), 'invite_unavailable');
  assert.equal(await cmd(b,'accept',{invite}), 'ok');
  assert.equal(await cmd(b,'start',{lobby}), 'host_required');
  assert.equal(await cmd(a,'start',{lobby}), 'not_ready');
  await cmd(a,'ready',{lobby,enabled:true});
  await cmd(b,'ready',{lobby,enabled:true});
  assert.equal(await cmd(a,'start',{lobby}), 'ok');
  const match = (await snapshot(a)).lobby.match;
  assert.equal(match.ends_at_ms - match.starts_at_ms, 60_000);
  assert.equal(match.bots, 12);
  assert.equal(match.difficulty, 'hard');
  assert.equal((await snapshot(b)).lobby.match.id, match.id);
  assert.equal((await access(c,match.id)).code, 'match_unavailable');
  assert.equal((await access(b,match.id)).player, friend);
  assert.equal((await access(a,match.id)).roster.length, 2);
  assert.equal(await cmd(a,'settings',{lobby,capacity:4,bots:0,difficulty:'easy',seconds:60}), 'lobby_closed');
  await owner.query("update arcade_multiplayer.lobbies set starts_at = now() - interval '35 seconds', host_until = now() - interval '1 second' where id=$1",[lobby]);
  assert.equal((await snapshot(b)).lobby.status, 'running');
  await owner.query("update arcade_multiplayer.lobbies set starts_at = now() - interval '62 seconds' where id=$1",[lobby]);
  assert.equal((await snapshot(b)).lobby.status, 'ended');
  assert.equal((await access(b,match.id)).code, 'ok');
  assert.equal(await cmd(b,'return',{lobby}), 'host_required');
  assert.equal(await cmd(a,'return',{lobby}), 'ok');
  assert.equal((await access(b,match.id)).code, 'match_unavailable');
  assert.ok((await snapshot(b)).lobby.members.every(person => !person.ready));
  await cmd(a,'ready',{lobby,enabled:true});
  await cmd(b,'ready',{lobby,enabled:true});
  assert.equal(await cmd(a,'start',{lobby}), 'ok');
  const next = (await snapshot(a)).lobby.match.id;
  assert.notEqual(next,match.id);
  await owner.query('delete from auth.sessions where id=$1', [sessions[1]]);
  assert.equal((await access(b,next)).code, 'match_unavailable');
  const newSession = ID(224);
  await owner.query('insert into auth.sessions values ($1,$2)', [newSession,friend]);
  const bAgain = await connect(friend,newSession);
  assert.equal((await access(bAgain,next)).code, 'ok');
  assert.equal((await bAgain.query('select public.arcade_social_change($1,$2,null) as response', ['block',host])).rows[0].response.code, 'ok');
  assert.equal((await access(bAgain,next)).code, 'match_unavailable');
  assert.equal((await access(a,next)).roster.length, 1);
}
