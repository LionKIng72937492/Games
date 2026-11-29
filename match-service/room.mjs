import { MatchArena } from '../shared/cellwars/arena.js';
import { decodeInput, RECONNECT_MS, SNAPSHOT_INTERVAL_MS } from '../shared/cellwars/protocol.js';

const TICK_MS = 1000 / 60;
const VERIFY_MS = 8000;
const INPUT_TIMEOUT_MS = 900;
const CLOSE_REPLACED = 4001;

export class MatchRoom {
  constructor(config, authorize, { now = Date.now, onEnd = () => {} } = {}) {
    this.config = config;
    this.authorize = authorize;
    this.now = now;
    this.onEnd = onEnd;
    this.arena = new MatchArena(config);
    this.allowed = new Set(config.roster.map(person => person.id));
    this.players = new Map();
    this.accumulator = 0;
    this.lastTick = now();
    this.lastBroadcast = -Infinity;
    this.lastVerify = now();
    this.started = false;
    this.emptyAt = now();
    this.finished = null;
  }

  send(socket, text) {
    if (socket.readyState !== 1) return;
    if (socket.bufferedAmount > 256_000) {
      socket.close(4004, 'slow_connection');
      return;
    }
    try { socket.send(text); } catch { socket.close(4004, 'write_failed'); }
  }

  updateRoster(roster) {
    const allowed = new Set(roster.map(person => person.id));
    // Live match membership can only shrink. Out-of-order authorization
    // responses can never reintroduce a revoked player.
    for (const id of this.allowed) {
      if (allowed.has(id)) continue;
      this.allowed.delete(id);
      this.arena.remove(id);
      this.players.get(id)?.socket.close(4003, 'access_revoked');
    }
  }

  attach(socket, access, token) {
    if (access.id !== this.config.id) { socket.close(4003, 'access_revoked'); return; }
    this.updateRoster(access.roster);
    if (!this.allowed.has(access.player)) { socket.close(4003, 'access_revoked'); return; }
    if (this.finished) {
      const result = { ...this.finished, results: this.finished.results.filter(row => this.allowed.has(row.player)) };
      this.send(socket, JSON.stringify(result));
      socket.close(1000, 'finished');
      return;
    }
    const previous = this.players.get(access.player);
    const now = this.now();
    const peer = { socket, token, id: access.player, verifiedUntil: now + VERIFY_MS + 3500,
      seq: -1, bucket: now, count: 0, inputAt: -Infinity, pending: null, stopped: true };
    this.players.set(peer.id, peer);
    previous?.socket.close(CLOSE_REPLACED, 'replaced');
    this.arena.move(peer.id, null);
    socket.addEventListener('close', () => {
      if (this.players.get(peer.id) !== peer) return;
      this.players.delete(peer.id);
      this.arena.move(peer.id, null);
      if (!this.players.size) this.emptyAt = this.now();
    });
    socket.addEventListener('message', event => this.receive(peer, event.data));
    socket.addEventListener('error', () => socket.close(4004, 'transport_error'));
    this.send(socket, JSON.stringify({ type: 'welcome', match: this.config.id, player: peer.id, lobby: access.lobby,
      starts: this.config.starts_at_ms, ends: this.config.ends_at_ms }));
    this.send(socket, JSON.stringify(this.arena.snapshot(this.config.id, now, this.started ? 'running' : 'waiting', true)));
    if (!this.timer) {
      this.lastTick = now;
      this.timer = setInterval(() => this.pump(), 16);
    }
  }

  receive(peer, raw) {
    const now = this.now();
    if (this.players.get(peer.id) !== peer || !this.allowed.has(peer.id) || now > peer.verifiedUntil) return;
    if (now - peer.bucket >= 1000) { peer.bucket = now; peer.count = 0; }
    if (++peer.count > 24) { peer.socket.close(4008, 'input_limit'); return; }
    if (!this.started || now - peer.inputAt < 85) return;
    const input = decodeInput(raw, this.config.id, peer.seq);
    if (!input) return;
    peer.seq = input.seq;
    peer.inputAt = now;
    peer.stopped = false;
    peer.pending = { direction: input.direction, flags: input.flags | (peer.pending?.flags ?? 0) };
  }

  verify(now) {
    if (now - this.lastVerify < VERIFY_MS) return;
    this.lastVerify = now;
    for (const peer of this.players.values()) {
      this.authorize(this.config.id, peer.token).then(access => {
        if (this.finished || this.players.get(peer.id) !== peer) return;
        if (!access || access.player !== peer.id) {
          peer.socket.close(4003, 'access_expired');
          return;
        }
        peer.verifiedUntil = this.now() + VERIFY_MS + 3500;
        this.updateRoster(access.roster);
      }, () => peer.socket.close(4003, 'access_expired'));
    }
  }

  pump() {
    if (this.finished) return;
    const now = this.now();
    this.verify(now);
    if (now >= this.config.ends_at_ms) { this.finish(this.started ? 'complete' : 'not_enough_players'); return; }
    if (!this.players.size && now - this.emptyAt >= RECONNECT_MS) { this.finish('no_connection'); return; }
    if (now >= this.config.starts_at_ms && !this.started) {
      if (this.players.size >= 2) this.started = true;
      else if (now - this.config.starts_at_ms > RECONNECT_MS) { this.finish('not_enough_players'); return; }
    }
    if (this.started) {
      this.accumulator += Math.min(100, now - this.lastTick);
      while (this.accumulator >= TICK_MS) {
        for (const peer of this.players.values()) {
          if (peer.pending) {
            if (now <= peer.verifiedUntil) this.arena.move(peer.id, peer.pending.direction, peer.pending.flags);
            peer.pending = null;
          }
          if (!peer.stopped && now - peer.inputAt > INPUT_TIMEOUT_MS) {
            this.arena.move(peer.id, null);
            peer.stopped = true;
          }
        }
        this.arena.tick();
        this.accumulator -= TICK_MS;
      }
    }
    this.lastTick = now;
    if (this.players.size && now - this.lastBroadcast >= (this.started ? SNAPSHOT_INTERVAL_MS : 250)) {
      this.lastBroadcast = now;
      const frame = JSON.stringify(this.arena.snapshot(this.config.id, now, this.started ? 'running' : 'waiting'));
      for (const peer of this.players.values()) {
        if (this.allowed.has(peer.id) && now <= peer.verifiedUntil) this.send(peer.socket, frame);
      }
    }
  }

  finish(reason) {
    if (this.finished) return;
    clearInterval(this.timer);
    this.timer = null;
    this.finished = { type: 'result', match: this.config.id, reason,
      results: reason === 'complete' ? this.arena.results() : [] };
    const text = JSON.stringify(this.finished);
    for (const peer of this.players.values()) {
      if (this.allowed.has(peer.id) && this.now() <= peer.verifiedUntil) this.send(peer.socket, text);
      peer.socket.close(1000, 'finished');
    }
    this.players.clear();
    this.onEnd();
  }
}
