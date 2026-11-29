import assert from 'node:assert/strict';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import WebSocket from '../match-service/node_modules/ws/wrapper.mjs';
import { MatchArena } from '../shared/cellwars/arena.js';
import { CHANNEL, decodeInput } from '../shared/cellwars/protocol.js';
import { createLocalMatchServer } from '../match-service/local.mjs';

const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const pilots = Array.from({ length: 8 }, (_, index) => ({ id: uuid(index + 1), name: 'Pilot_' + (index + 1) }));
const match = uuid(42);
const token = player => ['fixture', Buffer.from(player).toString('base64url'), 'simulated'].join('.');
const input = (seq, x, y, flags) => JSON.stringify(['input', match, seq, x, y, flags]);

test('shared arena reuses split, merge, ejection, protection, food, AI and timed event', t => {
  const arena = new MatchArena({ roster: pilots, bots: 20, difficulty: 'normal' });
  assert.equal(arena.pilots.size, 8);
  assert.equal(arena.game.teams.length, 28);
  const a = arena.pilots.get(pilots[0].id);
  const b = arena.pilots.get(pilots[1].id);
  arena.move(a.pilotId, { x: 1, y: 0 }, 1);
  arena.move(b.pilotId, { x: 0, y: 1 }, 2);
  assert.equal(a.cells.length, 2);
  assert.equal(arena.game.ejected.length, 1);
  assert.ok(a.splitLock > 0 && b.ejectLock > 0);
  const [first, second] = a.cells;
  second.x = first.x;
  second.y = first.y;
  first.mergeTimer = second.mergeTimer = 0;
  arena.game.updateTeamCellInteractions(1 / 60);
  assert.equal(a.cells.length, 1);
  assert.equal(arena.game.teamMass(a), 100);

  a.cells[0].mass = 300;
  const prey = b.cells[0];
  prey.x = a.cells[0].x;
  prey.y = a.cells[0].y;
  arena.game.handleCellCollisions();
  assert.equal(prey.dead, false);
  b.spawnShield = 0;
  arena.game.handleCellCollisions();
  arena.game.cleanupDeadCells();
  assert.equal(b.alive, false);
  assert.equal(a.kills, 1);
  assert.equal(arena.results().find(row => row.player === b.pilotId).alive, false);

  const before = arena.snapshot(match, 10, 'running');
  assert.equal(before.food.length, 480);
  assert.equal(arena.snapshot(match, 20, 'running').food.length, 0);
  arena.game.time = 45;
  arena.game.updateNutrients();
  const pulse = arena.snapshot(match, 30, 'running');
  assert.equal(pulse.food.length, 8);
  assert.ok(pulse.food.every(item => item[5] === 'large'));
  assert.equal(pulse.event.length, 2);

  const started = performance.now();
  for (let tick = 0; tick < 600; tick++) arena.tick();
  t.diagnostic('600 real simulation ticks, 8 seats + 20 bots configured: ' + (performance.now() - started).toFixed(1) + ' ms');
  assert.equal(arena.game.foods.length, 480);
  assert.equal(arena.game.arenaEvent, null);
  assert.equal(arena.snapshot(match, 10000, 'running', true).food.length, 480);
});

test('wire input accepts only this match, bounded directions, unique sequences and action bits', () => {
  assert.deepEqual(decodeInput(input(1, 1000, 0, 3), match, 0),
    { seq: 1, direction: { x: 1, y: 0 }, flags: 3 });
  for (const raw of [
    input(0, 1000, 0, 3), input(1, 1001, 0, 1), input(1, 0, 0, 4),
    input(1, .5, 0, 1), JSON.stringify(['input', uuid(99), 1, 0, 0, 0]),
    JSON.stringify({ match, mass: 100000, x: 12, player: pilots[1].id }),
    '{"x":Infinity}', 'x'.repeat(241)
  ]) assert.equal(decodeInput(raw, match, 0), null);
});

test('four real local sockets share a world, reconnect and lose access after a block', { timeout: 20000 }, async t => {
  const origin = 'http://127.0.0.1:8787';
  const startsAt = Date.now() + 600;
  const endsAt = startsAt + 9500;
  let roster = pilots.slice(0, 4);
  const authorize = async (id, secret) => {
    const person = roster.find(player => token(player.id) === secret);
    return id === match && person ? { id, player: person.id, roster, lobby: uuid(41), host: pilots[0].id,
      starts_at_ms: startsAt, ends_at_ms: endsAt, bots: 8, difficulty: 'normal' } : null;
  };
  const service = createLocalMatchServer({ authorize, origins: origin });
  service.listen(0, '127.0.0.1');
  await once(service, 'listening');
  const sockets = [];
  t.after(() => {
    for (const socket of sockets) socket.terminate();
    service.close();
  });
  function connect(player, requestOrigin = origin) {
    const socket = new WebSocket('ws://127.0.0.1:' + service.address().port + '/match/' + match,
      [CHANNEL, 'jwt.' + token(player)], { origin: requestOrigin });
    sockets.push(socket);
    const history = [];
    socket.on('message', msg => history.push(JSON.parse(msg)));
    socket.on('error', () => {});
    return { socket, history };
  }
  async function waitFor(peer, predicate, timeout = 4000) {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      const frame = peer.history.find(predicate);
      if (frame) return frame;
      await delay(20);
    }
    assert.fail('Expected a matching WebSocket frame');
  }
  async function denied(peer) {
    const [status] = await new Promise(resolve => peer.socket.on('unexpected-response', (_request, response) => {
      response.resume();
      resolve([response.statusCode]);
    }));
    assert.equal(status, 403);
  }

  await denied(connect(pilots[4].id));
  await denied(connect(pilots[0].id, 'https://example.invalid'));
  const [a, b, c, d] = roster.map(player => connect(player.id));
  const full = await Promise.all([a,b,c,d].map(peer => waitFor(peer, packet => packet.full)));
  for (const frame of full) {
    assert.deepEqual(frame.food, full[0].food);
    assert.equal(frame.teams.length, 12);
  }
  const running = await waitFor(a, packet => packet.phase === 'running');
  const aTeam = running.teams.find(row => row[3] === pilots[0].id)[0];
  const bTeam = running.teams.find(row => row[3] === pilots[1].id)[0];
  const aStart = running.cells.find(row => row[1] === aTeam);
  a.socket.send(JSON.stringify({ match, player: pilots[1].id, x: 999999, mass: 1_000_000 }));
  a.socket.send(input(1, 1000, 0, 1));
  b.socket.send(input(1, 0, 1000, 2));
  const shared = await waitFor(a, packet => packet.phase === 'running' &&
    packet.cells.filter(row => row[1] === aTeam).length >= 2 && packet.pellets.length > 0);
  assert.ok(shared.cells.every(row => row[2] >= 0 && row[2] <= 5600 && row[4] <= 240_000));
  assert.ok(shared.cells.some(row => row[1] === aTeam && row[2] > aStart[2]));
  for (const peer of [b,c,d]) {
    assert.deepEqual(await waitFor(peer, packet => packet.seq === shared.seq), shared);
  }

  const hostClosed = once(a.socket, 'close');
  a.socket.close();
  await hostClosed;
  await waitFor(b, packet => packet.phase === 'running' && packet.seq > shared.seq);
  const hostAgain = connect(pilots[0].id);
  assert.equal((await waitFor(hostAgain, packet => packet.full)).phase, 'running');

  const oldSocketClosed = once(b.socket, 'close');
  b.socket.close();
  await oldSocketClosed;
  const again = connect(pilots[1].id);
  const reconnect = await waitFor(again, packet => packet.full);
  assert.equal(reconnect.phase, 'running');
  assert.equal(reconnect.food.length, 480);
  assert.ok(reconnect.teams.some(row => row[0] === bTeam));
  const replaced = once(d.socket, 'close');
  const secondTab = connect(pilots[3].id);
  await waitFor(secondTab, packet => packet.full);
  assert.equal((await replaced)[0], 4001);

  const revoked = once(c.socket, 'close');
  roster = roster.filter(person => person.id !== pilots[2].id);
  assert.equal((await revoked)[0], 4003);
  await waitFor(hostAgain, packet => packet.phase === 'running' &&
    !packet.teams.some(row => row[3] === pilots[2].id));
  const result = await waitFor(hostAgain, packet => packet.type === 'result', 5000);
  assert.equal(result.reason, 'complete');
  assert.equal(result.results.length, 3);
  assert.deepEqual(await waitFor(again, packet => packet.type === 'result'), result);
});
