import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import WebSocket from '../match-service/node_modules/ws/wrapper.mjs';
import { CHANNEL } from '../shared/cellwars/protocol.js';

const modules = process.env.ARCADE_QA_MODULES;
assert.ok(modules, 'Set ARCADE_QA_MODULES to the temporary QA node_modules directory.');
const { Miniflare, convertV4MiniflareOptions } = await import(pathToFileURL(resolve(modules, 'miniflare/dist/src/index.js')));
const { build } = await import(pathToFileURL(resolve(modules, 'esbuild/lib/main.js')));

test('local workerd upgrades an authorized SQLite Durable Object to real WebSockets', { timeout: 16000 }, async () => {
  const match = '00000000-0000-4000-8000-000000000303';
  const lobby = '00000000-0000-4000-8000-000000000302';
  const roster = ['00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000304']
    .map((id, index) => ({ id, name: 'LocalWorker_' + (index + 1) }));
  const token = id => 'fixture.' + Buffer.from(id).toString('base64url') + '.simulated';
  const origin = 'http://127.0.0.1:8787';
  const bundled = await build({ entryPoints: [fileURLToPath(new URL('../match-service/worker.mjs', import.meta.url))],
    bundle: true, write: false, format: 'esm', platform: 'neutral', external: ['cloudflare:workers'] });
  let starts;
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: [{ type: 'ESModule', path: 'worker.mjs', contents: bundled.outputFiles[0].text }],
    compatibilityDate: '2026-11-29',
    durableObjects: { MATCH_ROOMS: { className: 'MatchRoomObject', useSQLite: true } },
    bindings: { ALLOWED_ORIGINS: origin, SUPABASE_URL: 'https://local-auth.example.invalid',
      SUPABASE_PUBLISHABLE_KEY: 'simulated-publishable-value' },
    outboundService: async request => {
      const actor = roster.find(person => 'Bearer ' + token(person.id) === request.headers.get('authorization'));
      const body = await request.json();
      assert.equal(new URL(request.url).pathname, '/rest/v1/rpc/arcade_cellwars_match_access');
      if (!actor || body.p_match !== match) return Response.json({ code: 'match_unavailable' });
      return Response.json({ code: 'ok', id: match, lobby, roster, host: roster[0].id, player: actor.id,
        starts_at_ms: starts, ends_at_ms: starts + 1800, bots: 3, difficulty: 'normal' });
    }
  }));
  const sockets = [];
  try {
    const base = await runtime.ready;
    starts = Date.now() + 550;
    base.protocol = 'ws:';
    const url = new URL('/match/' + match, base);
    function connect(id) {
      const socket = new WebSocket(url, [CHANNEL, 'jwt.' + token(id)], { origin });
      const frames = [];
      socket.on('message', event => frames.push(JSON.parse(event)));
      sockets.push(socket);
      socket.on('error', () => {});
      return { socket, frames };
    }
    const alien = connect(match);
    const denied = await new Promise(resolve => alien.socket.on('unexpected-response', (_request, response) => {
      response.resume();
      resolve(response.statusCode);
    }));
    assert.equal(denied, 403);
    const peers = roster.map(person => connect(person.id));
    const limit = Date.now() + 6500;
    while (Date.now() < limit && !peers.every(peer => peer.frames.some(packet => packet.type === 'result'))) await delay(20);
    for (const { socket, frames } of peers) {
      assert.equal(socket.protocol, CHANNEL);
      assert.equal(frames.find(packet => packet.full)?.food.length, 480);
      assert.equal(frames.find(packet => packet.phase === 'running')?.teams.length, 5);
      assert.equal(frames.find(packet => packet.type === 'result')?.reason, 'complete');
    }
    assert.deepEqual(peers[0].frames.at(-1), peers[1].frames.at(-1));
  } finally {
    for (const socket of sockets) socket.terminate();
    await runtime.dispose();
  }
});
