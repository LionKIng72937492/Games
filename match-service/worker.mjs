import { DurableObject } from 'cloudflare:workers';
import { CHANNEL } from '../shared/cellwars/protocol.js';
import { matchAuthorizer, readUpgrade } from './authorization.mjs';
import { MatchRoom } from './room.mjs';

export default {
  async fetch(request, env) {
    const upgrade = readUpgrade(request.headers, new URL(request.url), env.ALLOWED_ORIGINS);
    if (!upgrade) return new Response('Private Cell Wars match endpoint', { status: 404 });
    const access = await matchAuthorizer(env)(upgrade.id, upgrade.token);
    if (!access) return new Response('Match unavailable', { status: 403 });
    const stub = env.MATCH_ROOMS.get(env.MATCH_ROOMS.idFromName(upgrade.id));
    return stub.fetch('https://match.internal/socket', { headers: {
      upgrade: 'websocket', 'x-arcade-access': encodeURIComponent(JSON.stringify(access)), 'x-arcade-token': upgrade.token
    } });
  }
};

export class MatchRoomObject extends DurableObject {
  async fetch(request) {
    const access = JSON.parse(decodeURIComponent(request.headers.get('x-arcade-access')));
    this.initializing ??= this.initializeRoom(access);
    await this.initializing;
    if (!this.room) return new Response('Match no longer available', { status: 409 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    this.room.attach(server, access, request.headers.get('x-arcade-token'));
    return new Response(null, { status: 101, webSocket: client, headers: { 'sec-websocket-protocol': CHANNEL } });
  }

  async initializeRoom(access) {
    if (await this.ctx.storage.get('started') || Date.now() >= access.ends_at_ms) return;
    await this.ctx.storage.setAlarm(access.ends_at_ms + 35_000);
    await this.ctx.storage.put('started', true);
    this.room = new MatchRoom(access, matchAuthorizer(this.env));
  }

  async alarm() {
    this.room?.finish('expired');
    await this.ctx.storage.deleteAll();
  }
}
