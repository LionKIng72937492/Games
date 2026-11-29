import { HUB_URL, loadAccountClient } from '../shared/accounts/client.js';
import { isRecoverySession } from '../shared/accounts/session.js';
import { multiplayerApi } from '../shared/multiplayer/api.js';
import { matchOrigin } from '../shared/cellwars/config.js';
import { CHANNEL, INPUT_INTERVAL_MS, RECONNECT_MS, UUID } from '../shared/cellwars/protocol.js';
import { Cell, Game, massToRadius, skinById } from './game.js';

const INTERPOLATION_MS = 105;
const lobbyUrl = new URL('?multiplayer=room&stay=1', HUB_URL).href;
const byId = id => document.getElementById(id);
const decimals = value => value / 10;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));

function syncFood(target, rows, reset) {
  if (reset) target.length = 0;
  for (const [id, x, y, r, color, tier] of rows) {
    target[id] = { active: x !== undefined, x, y, r: decimals(r), color, tier, phase: id * 1.7 };
  }
}

export function beginMultiplayer(match, { store, renderer, ui, input }) {
  const panel = byId('cw-net');
  const status = byId('cw-net-state');
  const scores = byId('cw-net-results');
  const leave = byId('cw-net-leave');
  const port = matchOrigin();
  const world = new Game(store, {});
  const sprites = new Map();
  const teams = new Map();
  let client;
  let authSubscription;
  let socket;
  let lobby;
  let player;
  let matchStartsAt;
  let localStartAt;
  let previous;
  let current;
  let sequence = 0;
  let pending = 0;
  let lastInput = -Infinity;
  let lastSnapshot = 0;
  let lastHud = 0;
  let lastDirection = '';
  let retry;
  let watchdog;
  let disconnectSince;
  let connecting = false;
  let pagePaused = false;
  let stopped = false;
  let rendered = false;
  let priorNutrients = false;

  function tell(message) {
    if (status.textContent !== message) status.textContent = message;
  }
  function end(message, rows = []) {
    if (stopped) return;
    stopped = true;
    clearTimeout(retry);
    clearInterval(watchdog);
    authSubscription?.unsubscribe();
    socket?.close();
    panel.classList.add('cw-net-summary');
    tell(message);
    for (const [index, row] of rows.entries()) {
      const item = document.createElement('li');
      item.textContent = '#' + (index + 1) + ' ' + row.name + ' · ' +
        (row.alive ? row.mass + ' Masse' : 'eliminiert · ' + row.best + ' beste Masse') + ' · ' + row.kills + ' Kills';
      scores.append(item);
    }
  }

  function onPacket(event) {
    let packet;
    try { packet = JSON.parse(event.data); } catch { return; }
    if (packet?.match !== match || stopped) return;
    if (packet.type === 'welcome') {
      player = packet.player;
      lobby = packet.lobby;
      matchStartsAt = packet.starts;
      leave.hidden = false;
      return;
    }
    if (packet.type === 'result') {
      const messages = {
        complete: 'Partie beendet',
        not_enough_players: 'Partie beendet. Es waren zu wenige Mitspieler verbunden.',
        no_connection: 'Partie beendet. Die Verbindungsfrist ist abgelaufen.'
      };
      end(messages[packet.reason] ?? 'Die Partie wurde beendet.', packet.results);
      return;
    }
    if (packet.type !== 'state' || !Number.isSafeInteger(packet.seq) || (!packet.full &&
      (!current || packet.seq <= current.packet.seq))) return;

    lastSnapshot = performance.now();
    if (!localStartAt) localStartAt = lastSnapshot + Math.max(0, matchStartsAt - packet.at);
    if (packet.full) {
      current = previous = null;
      sprites.clear();
      teams.clear();
      disconnectSince = null;
      pending = 0;
    }
    syncFood(world.foods, packet.food, packet.full);
    previous = current;
    current = { packet, received: lastSnapshot, cells: new Map(packet.cells.map(row => [row[0], row])) };
    if (!rendered) {
      renderer.attach(world);
      ui.setGameActive(true);
      ui.hideScreens();
      byId('cw-btn-pause').hidden = true;
      rendered = true;
    }
    panel.classList.remove('cw-net-summary');
  }

  function disconnected(code) {
    if (stopped || pagePaused) return;
    if (code === 4001) { end('Diese Partie ist in einem anderen Tab geöffnet.'); return; }
    disconnectSince ??= performance.now();
    if (performance.now() - disconnectSince > RECONNECT_MS) {
      end('Verbindung abgebrochen. Prüfe die Lobby und versuche es erneut.');
      return;
    }
    tell('Verbindung unterbrochen · neuer Versuch …');
    clearTimeout(retry);
    retry = setTimeout(connect, 1400);
  }

  async function connect() {
    if (stopped || pagePaused || connecting) return;
    connecting = true;
    try {
      if (!navigator.onLine) throw Error('offline');
      client ??= await loadAccountClient();
      const { data } = await client.auth.getSession();
      if (stopped || pagePaused) return;
      if (!data?.session || isRecoverySession(data.session)) {
        end('Melde dich im Hub an und öffne deine Lobby.');
        return;
      }
      if (!authSubscription) {
        const account = data.session.user.id;
        authSubscription = client.auth.onAuthStateChange((event, session) => {
          if (event === 'SIGNED_OUT' || session && (session.user.id !== account || isRecoverySession(session))) {
            setTimeout(() => end('Die Anmeldung für diese Partie wurde beendet.'), 0);
          }
        }).data.subscription;
      }
      const link = new URL('/match/' + match, port);
      const connection = new WebSocket(link, [CHANNEL, 'jwt.' + data.session.access_token]);
      socket = connection;
      localStartAt = 0;
      lastSnapshot = performance.now();
      connection.addEventListener('message', event => { if (socket === connection) onPacket(event); });
      connection.addEventListener('close', event => { if (socket === connection) disconnected(event.code); });
      connection.addEventListener('open', () => {
        if (connection.protocol !== CHANNEL) connection.close();
        sequence = 0;
        lastInput = -Infinity;
        lastDirection = '';
      });
    } catch { disconnected(); }
    finally { connecting = false; }
  }

  function send(frame, now) {
    if (document.hidden || socket?.readyState !== WebSocket.OPEN || frame.phase !== 'running' ||
        now - lastInput < INPUT_INTERVAL_MS || !world.player?.cells.length) return;
    let direction = input.getKeyboardDir();
    if (!direction && input.pointerActive) {
      const point = world.camera.screenToWorld(input.pointer.x, input.pointer.y);
      const center = world.camera.focusPoint(world);
      const dx = point.x - center.x;
      const dy = point.y - center.y;
      const length = Math.hypot(dx, dy);
      if (length > 10 / world.camera.zoom) direction = { x: dx / length, y: dy / length };
    }
    const x = Math.round((direction?.x ?? 0) * 1000);
    const y = Math.round((direction?.y ?? 0) * 1000);
    const key = x + ',' + y;
    if (!pending && key === lastDirection && now - lastInput < 350) return;
    socket.send(JSON.stringify(['input', match, ++sequence, x, y, pending]));
    pending = 0;
    lastInput = now;
    lastDirection = key;
  }

  function frame(now, dt) {
    if (stopped || !current || !player) return;
    const { packet, cells, received } = current;
    const elapsed = now - received;
    const t = previous ? clamp(1 + (elapsed - INTERPOLATION_MS) /
      Math.max(55, packet.at - previous.packet.at), 0, 1) : 1;
    world.time = decimals(packet.time);
    world.state = 'playing';
    world.teams.length = 0;
    world.player = null;
    const activeTeams = new Set();
    for (const [id, name, skin, owner, kills, alive] of packet.teams) {
      const team = teams.get(id) ?? { id, cells: [], colors: skinById(skin) };
      team.cells.length = 0;
      Object.assign(team, { name, kills, alive, isPlayer: owner === player });
      if (team.isPlayer) world.player = team;
      teams.set(id, team);
      world.teams.push(team);
      activeTeams.add(id);
    }
    for (const id of teams.keys()) if (!activeTeams.has(id)) teams.delete(id);
    for (const [id, teamId, x, y, mass, ax, ay, merge, mergeTotal, split] of cells.values()) {
      const team = teams.get(teamId);
      if (!team) continue;
      const before = previous?.cells.get(id);
      const cell = sprites.get(id) ?? new Cell(team, x, y, decimals(mass));
      cell.x = before ? mix(before[2], x, t) : x;
      cell.y = before ? mix(before[3], y, t) : y;
      cell.mass = decimals(before ? mix(before[4], mass, t) : mass);
      cell.radius = cell.drawRadius = massToRadius(cell.mass);
      cell.aimX = ax / 100;
      cell.aimY = ay / 100;
      cell.mergeTimer = decimals(merge);
      cell.mergeTotal = Math.max(.1, decimals(mergeTotal));
      cell.splitAnim = decimals(split);
      sprites.set(id, cell);
      team.cells.push(cell);
    }
    for (const id of sprites.keys()) if (!cells.has(id)) sprites.delete(id);
    world.viruses = packet.viruses.map(([x, y, radius, rotation, pulse], index) =>
      ({ x, y, radius, rotation: decimals(rotation), pulse: decimals(pulse), phase: index, active: true }));
    world.ejected = packet.pellets.map(([x, y, vx, vy, r, age, life], index) =>
      ({ x, y, vx, vy, r: decimals(r), age: decimals(age), life: decimals(life), phase: index }));
    world.arenaEvent = packet.event ? { x: packet.event[0], y: packet.event[1] } : null;
    if (world.arenaEvent && !priorNutrients) ui.handleGameEvent('nutrient-surge');
    priorNutrients = !!world.arenaEvent;
    if (world.player) {
      world.camera.update(dt, world);
      renderer.draw(world, now);
      if (now - lastHud > 125) {
        lastHud = now;
        ui.updateHud(false, world);
        ui.updateLeaderboard(world);
      }
    }
    if (!stopped && socket?.readyState === WebSocket.OPEN) {
      if (packet.phase === 'waiting') {
        const seconds = Math.ceil((localStartAt - now) / 1000);
        tell(seconds > 0 ? 'Partie startet in ' + seconds + ' s' : 'Warte auf mindestens zwei Verbindungen …');
      } else {
        tell(world.player?.alive ? 'Multiplayer · verbunden' : 'Eliminiert · du schaust zu');
      }
      send(packet, now);
    }
  }

  panel.hidden = false;
  panel.classList.add('cw-net-summary');
  ui.hideScreens();
  byId('cw-net-back').href = lobbyUrl;
  leave.addEventListener('click', async () => {
    if (!client || !lobby) return;
    leave.disabled = true;
    try {
      await multiplayerApi(client).command('leave', { p_lobby: lobby });
      location.replace(lobbyUrl);
    } catch {
      tell('Verlassen konnte nicht bestätigt werden. Über «Zur Lobby» kannst du es erneut versuchen.');
      leave.disabled = false;
    }
  });
  if (!port || !UUID.test(match)) {
    end('Der Matchdienst ist für diese Seite noch nicht eingerichtet.');
  } else {
    watchdog = setInterval(() => {
      if (!document.hidden && !pagePaused && socket && performance.now() - lastSnapshot > 5000 &&
          (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) socket.close();
    }, 1000);
    connect();
    window.addEventListener('pagehide', () => {
      pagePaused = true;
      clearTimeout(retry);
      socket?.close();
    });
    window.addEventListener('pageshow', () => { if (pagePaused) { pagePaused = false; connect(); } });
    window.addEventListener('online', () => {
      if (!socket || socket.readyState >= WebSocket.CLOSING) { clearTimeout(retry); connect(); }
    });
  }
  return { frame, get rendered() { return rendered; }, get active() { return !stopped; },
    action: flag => { if (!stopped && world.player?.alive && current?.packet.phase === 'running') pending |= flag; } };
}
