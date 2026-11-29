import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { CHANNEL } from '../shared/cellwars/protocol.js';
import { matchAuthorizer, readUpgrade } from './authorization.mjs';
import { MatchRoom } from './room.mjs';

export function createLocalMatchServer({ authorize, origins }) {
  const rooms = new Map();
  const http = createServer((_request, response) => response.writeHead(404).end());
  const sockets = new WebSocketServer({
    noServer: true, maxPayload: 1024,
    handleProtocols: () => CHANNEL
  });
  http.on('upgrade', async (request, socket, head) => {
    socket.on('error', () => socket.destroy());
    const url = new URL(request.url, 'http://127.0.0.1');
    const upgrade = readUpgrade(new Headers(request.headers), url, origins);
    const access = upgrade && await authorize(upgrade.id, upgrade.token);
    if (socket.destroyed) return;
    if (!access) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    let room = rooms.get(access.id);
    if (!room && Date.now() < access.ends_at_ms) {
      room = new MatchRoom(access, authorize, { onEnd: () => {
        const remove = setTimeout(() => rooms.delete(access.id), Math.max(25_000, access.ends_at_ms - Date.now() + 25_000));
        remove.unref();
      } });
      rooms.set(access.id, room);
    }
    if (!room) {
      socket.end('HTTP/1.1 409 Conflict\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, socket, head, webSocket => room.attach(webSocket, access, upgrade.token));
  });
  http.on('close', () => {
    for (const room of rooms.values()) room.finish('shutdown');
    sockets.close();
  });
  return http;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createLocalMatchServer({
    authorize: matchAuthorizer(process.env),
    origins: 'http://127.0.0.1:8787,http://localhost:8787'
  }).listen(8790, '127.0.0.1', () => console.log('Cell Wars match service at ws://127.0.0.1:8790'));
}
