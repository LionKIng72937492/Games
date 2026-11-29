import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { createLocalMatchServer } from '../match-service/local.mjs';

const modules = process.env.ARCADE_QA_MODULES;
assert.ok(modules, 'Set ARCADE_QA_MODULES to the temporary QA node_modules directory (see SETUP.md).');
const { chromium } = await import(pathToFileURL(resolve(modules, 'playwright-core/index.mjs')));
const port = Number(process.env.ARCADE_QA_WEB_PORT || 8788);
const hub = 'http://127.0.0.1:' + port + '/Games/';
const wait = (thing, state = 'visible', timeout = 8000) => thing.waitFor({ state, timeout });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const tab = (scope, name) => scope.getByRole('tab', { name, exact: true });

const players = [
  { id: '00000000-0000-4000-8000-000000000001', username: 'ArcadeAlice', avatar_url: 'shared/accounts/avatars/bot.png' },
  { id: '00000000-0000-4000-8000-000000000002', username: 'ArcadeBob', avatar_url: 'shared/accounts/avatars/pilot.png' }
];
const email = new Map(players.map(player => [player.id, player.username.toLowerCase() + '@example.invalid']));
const privateDefaults = { discoverable: false, visibility: 'private', share_game: false };

function fixture() {
  const calls = [];
  const settings = new Map();
  const leases = new Map();
  let sender = null;
  let friends = false;
  let blocked = null;
  let lobby = null;
  let lobbyMembers = [];
  let gameInvite = null;
  let inviteSerial = 0;
  const invitationPrefs = new Set();
  const other = actor => players.find(person => person.id !== actor);
  const ok = data => ({ code: 'ok', ...data });

  function session(profile) {
    const user = {
      id: profile.id, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {},
      email: email.get(profile.id), created_at: '2026-01-01T00:00:00Z'
    };
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const payload = { sub: user.id, session_id: user.id, exp };
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    return { access_token: encode({ alg: 'HS256' }) + '.' + encode(payload) + '.mock',
      token_type: 'bearer', refresh_token: 'mock-refresh', expires_at: exp, expires_in: 3600, user };
  }

  function snapshot(actor) {
    const peer = other(actor);
    const relation = blocked === actor ? 'blocked' : friends ? 'friend' :
      sender ? sender === actor ? 'sent' : 'received' : null;
    const peerSettings = settings.get(peer.id);
    const peersOnline = [...leases.values()].filter(lease => lease.actor === peer.id);
    const online = relation === 'friend' && peerSettings?.visibility === 'online' && peersOnline.length > 0;
    const game = online && peerSettings.share_game ? peersOnline.at(-1).game : null;
    return ok({ people: relation ? [{ ...peer, relation, online: online || null, game }] : [],
      privacy: settings.get(actor) ?? privateDefaults });
  }

  function lobbyDashboard(actor, includeSocial) {
    const member = lobbyMembers.some(person => person.id === actor);
    const invite = gameInvite && (gameInvite.sender === actor || gameInvite.recipient === actor) ?
      { id: gameInvite.id, direction: gameInvite.recipient === actor ? 'incoming' : 'outgoing',
        player: other(actor).id, username: other(actor).username, avatar_url: other(actor).avatar_url, game: 'cell-wars' } : null;
    let status = lobby?.status;
    if (status === 'starting' && Date.now() >= lobby.match.starts_at_ms) {
      status = Date.now() >= lobby.match.ends_at_ms ? 'ended' : 'running';
    }
    return ok({ lobby: member ? { ...lobby, status, members: lobbyMembers } : null,
      invites: invite && lobby?.status === 'waiting' ? [invite] : [],
      allow_invites: invitationPrefs.has(actor), social: includeSocial ? snapshot(actor) : null });
  }

  function lobbyCommand(actor, values) {
    switch (values.p_action) {
      case 'privacy':
        if (values.p_enabled) invitationPrefs.add(actor);
        else invitationPrefs.delete(actor);
        break;
      case 'create':
        lobby = { id: '00000000-0000-4000-8000-000000000011', host: actor, game: 'cell-wars', status: 'waiting',
          capacity: values.p_capacity, bots: 8, difficulty: 'normal', seconds: 60 };
        lobbyMembers = [{ ...players.find(person => person.id === actor), ready: false }];
        break;
      case 'invite':
        if (!invitationPrefs.has(values.p_player)) return { code: 'invite_unavailable' };
        gameInvite = { id: 'invite-' + ++inviteSerial, sender: actor, recipient: values.p_player };
        break;
      case 'revoke':
      case 'decline':
        gameInvite = null;
        break;
      case 'accept':
        if (!gameInvite || actor !== gameInvite.recipient) return { code: 'invite_unavailable' };
        assert.equal(values.p_invite, gameInvite.id);
        lobbyMembers.push({ ...players.find(person => person.id === actor), ready: false });
        gameInvite = null;
        break;
      case 'ready':
        lobbyMembers.find(person => person.id === actor).ready = values.p_enabled;
        break;
      case 'start':
        lobby.status = 'starting';
        lobby.starts_in_ms = 7900;
        lobby.match = { id: '00000000-0000-4000-8000-000000000071',
          starts_at_ms: Date.now() + 4300, ends_at_ms: Date.now() + 11_500,
          bots: lobby.bots, difficulty: lobby.difficulty };
        break;
      case 'return':
        lobby.status = 'waiting';
        lobby.match = null;
        for (const member of lobbyMembers) member.ready = false;
        break;
      case 'close':
        lobby.status = 'ended';
        break;
      case 'leave':
        lobbyMembers = lobbyMembers.filter(person => person.id !== actor);
        break;
      case 'settings':
        lobby.capacity = values.p_capacity;
        lobby.bots = values.p_bots;
        lobby.difficulty = values.p_difficulty;
        lobby.seconds = values.p_seconds;
        break;
      case 'kick':
        lobbyMembers = lobbyMembers.filter(person => person.id !== values.p_player);
        break;
      default: assert.fail('Unexpected mock lobby command');
    }
    return ok();
  }

  async function route(requestRoute) {
    const request = requestRoute.request();
    const url = new URL(request.url());
    const path = url.pathname.split('/').pop();
    const method = request.method();
    const payload = request.postDataJSON();
    const authorization = request.headers().authorization;
    const actor = authorization?.startsWith('Bearer ey') ?
      JSON.parse(Buffer.from(authorization.split('.')[1], 'base64url').toString()).sub : null;
    calls.push({ path, actor, payload });
    const send = (data, status = 200) => requestRoute.fulfill({
      status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: status === 204 ? undefined : JSON.stringify(data)
    });
    if (method === 'OPTIONS') return requestRoute.fulfill({ status: 204, headers: {
      'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
      'access-control-allow-headers': '*'
    } });
    switch (path) {
      case 'token': {
        const profile = players.find(person => email.get(person.id) === payload?.email);
        assert.ok(profile, 'Unexpected mock login');
        return send(session(profile));
      }
      case 'logout': return send(null, 204);
      case 'profiles': {
        const profile = players.find(person => person.id === actor);
        assert.equal(url.searchParams.get('id'), 'eq.' + actor);
        if (method === 'PATCH') {
          Object.assign(profile, payload);
          return send(profile);
        }
        return send([profile]);
      }
      case 'arcade_social_snapshot': return send(snapshot(actor));
      case 'arcade_multiplayer_dashboard': return send(lobbyDashboard(actor, payload.p_include_social));
      case 'arcade_multiplayer_command': return send(lobbyCommand(actor, payload));
      case 'arcade_social_privacy':
        settings.set(actor, { discoverable: payload.p_discoverable,
          visibility: payload.p_visibility, share_game: payload.p_share_game });
        if (payload.p_visibility !== 'online') {
          for (const [key, lease] of leases) if (lease.actor === actor) leases.delete(key);
        }
        return send(ok());
      case 'arcade_social_search': {
        const peer = other(actor);
        const matched = !blocked && settings.get(peer.id)?.discoverable &&
          peer.username.toLowerCase() === payload.p_username.toLowerCase();
        return send(ok({ profile: matched ? { ...peer, relation: null } : null }));
      }
      case 'arcade_social_change':
        assert.equal(payload.p_target, other(actor).id);
        switch (payload.p_action) {
          case 'send': sender = actor; break;
          case 'accept': friends = true; sender = null; break;
          case 'cancel':
          case 'decline': sender = null; break;
          case 'remove': friends = false; break;
          case 'block': blocked = actor; sender = null; friends = false; break;
          case 'unblock': blocked = null; break;
          default: assert.fail('Unexpected social action');
        }
        return send(ok());
      case 'arcade_social_heartbeat':
        if (settings.get(actor)?.visibility !== 'online') return send(false);
        leases.set(payload.p_tab, { actor, game: payload.p_game });
        return send(true);
      case 'arcade_social_leave':
        for (const [key, lease] of leases) {
          if (lease.actor === actor && (key === payload.p_tab || payload.p_all_tabs)) leases.delete(key);
        }
        return send(null);
      default: assert.fail('Unexpected mocked endpoint: ' + path);
    }
  }
  const authorize = async (id, token) => {
    const actor = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub;
    if (lobby?.match?.id !== id || !lobbyMembers.some(person => person.id === actor)) return null;
    return { ...lobby.match, lobby: lobby.id, host: lobby.host, player: actor,
      roster: lobbyMembers.map(person => ({ id: person.id, name: person.username })) };
  };
  return { calls, leases, route, settings, authorize };
}

test('Hub, friends, browser tabs and game regressions on the Pages-style path', { timeout: 150_000 }, async t => {
  const server = spawn(process.execPath, ['terra-ascend/tools/serve.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, TERRA_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true
  });
  t.after(() => server.kill());
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(([code]) => {
    throw Error('Preview server exited: ' + code);
  })]);
  const browser = await chromium.launch({ executablePath: process.env.ARCADE_QA_BROWSER, headless: true });
  t.after(() => browser.close());
  const db = fixture();
  const matches = createLocalMatchServer({ authorize: db.authorize, origins: new URL(hub).origin });
  matches.listen(8790, '127.0.0.1');
  await once(matches, 'listening');
  t.after(() => matches.close());
  const errors = [];
  async function context(options) {
    const value = await browser.newContext(options);
    value.on('page', page => {
      page.on('pageerror', error => errors.push(page.url() + ': ' + error.message));
      page.on('console', message => {
        if (message.type() === 'error') errors.push(page.url() + ': ' + message.text());
      });
    });
    await value.route('**/*', route => new URL(route.request().url()).origin === new URL(hub).origin ?
      route.continue() : route.abort());
    await value.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, route => route.fulfill({ status: 200, body: '' }));
    // No real Supabase project is touched.
    await value.route(/^https:\/\/tmfjoqoghivomicmbjlx\.supabase\.co\//, db.route);
    return value;
  }
  const aliceContext = await context({ viewport: { width: 1440, height: 900 } });
  const bobContext = await context({ viewport: { width: 768, height: 1024 }, hasTouch: true });
  const alice = await aliceContext.newPage();
  const bob = await bobContext.newPage();
  const panel = page => page.locator('#social-dialog');
  const friendsButton = page => page.locator('#social-trigger');
  const accountPanel = page => page.locator('#account-dialog');

  async function login(page, player) {
    await button(page, 'Anmelden').click();
    await page.locator('[name=email]').fill(email.get(player.id));
    await page.locator('[name=password]').fill(crypto.randomUUID());
    await button(accountPanel(page), 'Anmelden').click();
    await wait(friendsButton(page));
  }

  async function open(page) {
    await friendsButton(page).click();
    await wait(panel(page));
  }
  const close = page => button(panel(page), 'Freunde-Panel schliessen').click();
  async function find(page, username) {
    await tab(panel(page), 'Hinzufügen').click();
    await panel(page).locator('[name=username]').fill(username);
    await button(panel(page), 'Suchen').click();
  }
  async function privacy(page, visible = 'online') {
    await tab(panel(page), 'Privatsphäre').click();
    const view = panel(page);
    await view.locator('[name=discoverable]').check();
    await view.locator('[name=visibility]').selectOption(visible);
    if (visible === 'online') await view.locator('[name=share_game]').check();
    await button(view, 'Privatsphäre speichern').click();
    await wait(view.getByText('Privatsphäre gespeichert.'));
  }

  await alice.goto(hub);
  assert.equal(await alice.locator('a.game-card').count(), 5);
  assert.equal(await friendsButton(alice).isVisible(), false);
  await login(alice, players[0]);
  await alice.reload();
  await open(alice);
  await wait(panel(alice).getByText('0 bestätigt'));
  await find(alice, 'ArcadeBob');
  await wait(panel(alice).getByText('Kein auffindbares Profil', { exact: false }));
  await privacy(alice);

  await bob.goto(hub);
  await login(bob, players[1]);
  await open(bob);
  await privacy(bob);
  await tab(panel(bob), 'Anfragen').click();
  await find(alice, 'arcadebob');
  await button(panel(alice), 'Anfragen').click();
  await wait(panel(alice).getByText('Freundschaftsanfrage gesendet.'));
  await wait(bob.locator('#social-badge'), 'visible', 22_000);
  assert.equal(await bob.locator('#social-badge').textContent(), '1');
  await button(panel(bob), 'Annehmen').click();
  await wait(panel(bob).getByText('1 bestätigt'));
  await wait(bob.locator('#social-badge'), 'hidden');

  const gameTab = await aliceContext.newPage();
  await gameTab.goto(hub + 'cell-wars/index.html');
  await gameTab.bringToFront();
  await gameTab.waitForFunction(() => document.querySelector('#cw-btn-play'));
  await bob.bringToFront();
  await tab(panel(bob), 'Freunde').click();
  await wait(panel(bob).getByText('Spielt Cell Wars'), 'visible', 24_000);
  assert.ok(db.calls.some(call => call.path === 'arcade_social_heartbeat' && call.payload.p_game === 'cell-wars'));
  if (process.env.ARCADE_QA_SCREENSHOT) {
    await bob.screenshot({ path: process.env.ARCADE_QA_SCREENSHOT, animations: 'disabled' });
  }
  await gameTab.close();

  await close(alice);
  await close(bob);
  const lobbyPanel = page => page.locator('#lobby-dialog');
  const openLobby = page => page.locator('#lobby-trigger').click();
  const closeLobby = page => button(lobbyPanel(page), 'Lobby-Panel schliessen').click();
  await openLobby(bob);
  await button(lobbyPanel(bob), 'Privatsphäre').click();
  await button(lobbyPanel(bob), 'Einladungen erlauben').click();
  await wait(lobbyPanel(bob).getByText('Einladungsfreigabe gespeichert.'));
  await closeLobby(bob);
  await openLobby(alice);
  await lobbyPanel(alice).getByLabel('Spielerlimit').selectOption('3');
  await button(lobbyPanel(alice), 'Lobby erstellen').click();
  await wait(lobbyPanel(alice).getByText('Wartet · 1/3 Spieler'));
  assert.equal(await lobbyPanel(alice).locator('code, input[name=code]').count(), 0);
  await lobbyPanel(alice).getByLabel('KI-Bots').selectOption('4');
  await button(lobbyPanel(alice), 'Speichern').click();
  await wait(lobbyPanel(alice).getByText('Spielerzahl gespeichert.'));
  await closeLobby(alice);
  await open(alice);
  await tab(panel(alice), 'Freunde').click();
  await panel(alice).getByRole('tabpanel', { name: 'Freunde' }).getByText('Optionen', { exact: true }).click();
  await button(panel(alice), 'Zur Lobby einladen').click();
  await wait(panel(alice).getByText('Spieleinladung gesendet.'));
  await close(alice);

  const gameInviteTab = await bobContext.newPage();
  await gameInviteTab.goto(hub + 'cell-wars/index.html');
  const inviteBadge = gameInviteTab.getByRole('link', { name: '1 Spieleinladung' });
  await wait(inviteBadge);
  assert.equal(await gameInviteTab.locator('dialog[open]').count(), 0);
  await gameInviteTab.locator('#cw-btn-settings').click();
  await gameInviteTab.locator('#cw-btn-fullscreen').click();
  await gameInviteTab.waitForFunction(() => document.fullscreenElement?.contains(document.querySelector('.arcade-game-invites')));
  await gameInviteTab.evaluate(() => document.exitFullscreen());
  await gameInviteTab.waitForFunction(() => document.querySelector('.arcade-game-invites')?.parentElement === document.body);
  await gameInviteTab.locator('#cw-settings-back').click();
  await inviteBadge.click();
  await wait(lobbyPanel(gameInviteTab).getByRole('heading', { name: 'Eingehend' }));
  await button(lobbyPanel(gameInviteTab), 'Ablehnen').click();
  await wait(lobbyPanel(gameInviteTab).getByText('Einladung abgelehnt.'));
  await gameInviteTab.close();

  await openLobby(alice);
  await button(lobbyPanel(alice), 'Einladen').click();
  await wait(lobbyPanel(alice).getByText('Spieleinladung gesendet.'));
  await openLobby(bob);
  const bobPanel = lobbyPanel(bob);
  await button(bobPanel, 'Einladungen').click();
  await button(bobPanel, 'Annehmen').click();
  await wait(bobPanel.getByText('Wartet · 2/3 Spieler'));
  if (process.env.ARCADE_QA_LOBBY_SCREENSHOT) {
    await bob.screenshot({ path: process.env.ARCADE_QA_LOBBY_SCREENSHOT, animations: 'disabled' });
  }
  await bobContext.setOffline(true);
  await wait(bobPanel.getByText('Du bist offline.', { exact: false }));
  await bobContext.setOffline(false);
  await wait(bobPanel.getByText('Du bist offline.', { exact: false }), 'hidden');
  await wait(bobPanel.getByText('Wartet · 2/3 Spieler'));
  await button(bobPanel, 'Bereit').click();
  await wait(button(bobPanel, 'Nicht bereit'));
  await button(lobbyPanel(alice), 'Bereit').click();
  await button(lobbyPanel(alice), 'Spiel starten').click();
  await Promise.all([alice.waitForURL('**/cell-wars/?match=*'), bob.waitForURL('**/cell-wars/?match=*')]);
  await Promise.all([wait(alice.getByText('Multiplayer · verbunden')), wait(bob.getByText('Multiplayer · verbunden'))]);
  await wait(alice.locator('#cw-hud-player-name').getByText('ArcadeAlice'));
  await wait(bob.locator('#cw-hud-player-name').getByText('ArcadeBob'));
  await bob.keyboard.press('ArrowDown');
  await bob.locator('#cw-btn-touch-split').click();
  await wait(alice.locator('#cw-net-results').getByText('ArcadeBob', { exact: false }), 'visible', 13_000);
  await wait(bob.locator('#cw-net-results').getByText('ArcadeAlice', { exact: false }));
  await Promise.all([
    alice.getByRole('link', { name: 'Zur Lobby' }).click(),
    bob.getByRole('link', { name: 'Zur Lobby' }).click()
  ]);
  await button(lobbyPanel(alice), 'Neue Runde vorbereiten').click();
  await wait(lobbyPanel(alice).getByText('Wartet · 2/3 Spieler'));
  await button(lobbyPanel(alice), 'Lobby schliessen').click();
  await wait(lobbyPanel(alice).getByText('Beendet · 2/3 Spieler'));
  await wait(bobPanel.getByText('Beendet · 2/3 Spieler'), 'visible', 15_000);
  await button(bobPanel, 'Lobby verlassen').click();
  await wait(bobPanel.getByRole('heading', { name: 'Private Cell Wars-Lobby' }));
  for (const width of [320, 390, 768, 1440]) {
    await bob.setViewportSize({ width, height: 850 });
    const box = await bobPanel.boundingBox();
    assert.ok(box.x >= -1 && box.x + box.width <= width + 1, 'Lobby panel overflow at ' + width);
  }
  await closeLobby(alice);
  await closeLobby(bob);
  await open(bob);

  await bobContext.setOffline(true);
  await wait(panel(bob).getByText('Du bist offline.', { exact: false }));
  await bobContext.setOffline(false);
  await wait(panel(bob).getByText('Du bist offline.', { exact: false }), 'hidden');
  await close(bob);
  for (const width of [320, 390, 768, 1440]) {
    await bob.setViewportSize({ width, height: 850 });
    await open(bob);
    await panel(bob).evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
    const box = await panel(bob).boundingBox();
    assert.ok(box.x >= -1 && box.x + box.width <= width + 1, 'Panel overflow at ' + width);
    assert.equal(await bob.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await tab(panel(bob), 'Freunde').focus();
    await bob.keyboard.press('ArrowRight');
    assert.equal(await tab(panel(bob), 'Anfragen').getAttribute('aria-selected'), 'true');
    await bob.keyboard.press('Escape');
    await wait(panel(bob), 'hidden');
  }
  await open(bob);
  await tab(panel(bob), 'Freunde').click();
  await panel(bob).getByText('Optionen', { exact: true }).click();
  await button(panel(bob), 'Blockieren').click();
  await wait(panel(bob).getByText('Spieler blockiert.'));
  await tab(panel(bob), 'Privatsphäre').click();
  await button(panel(bob), 'Entblockieren').click();
  await wait(panel(bob).getByText('Spieler entblockiert.'));
  await close(bob);
  await bob.locator('#account-trigger').click();
  await button(bob, 'Profil bearbeiten').click();
  await accountPanel(bob).locator('[name=username]').fill('ArcadeBobRenamed');
  await button(accountPanel(bob), 'Änderungen speichern').click();
  await wait(bob.locator('#account-name').getByText('ArcadeBobRenamed'));
  await bob.locator('#account-trigger').click();
  await button(bob, 'Abmelden').click();
  await wait(button(bob, 'Anmelden'));
  await wait(friendsButton(bob), 'hidden');
  await login(bob, players[1]);
  await wait(bob.locator('#account-name').getByText('ArcadeBobRenamed'));

  const guest = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const gamePage = await guest.newPage();
  await gamePage.goto(hub);
  const links = await gamePage.locator('a.game-card').evaluateAll(cards => cards.map(card => card.href));
  for (const [i, href] of links.entries()) {
    await Promise.all([gamePage.waitForURL(href), gamePage.locator('a.game-card').nth(i).click()]);
    assert.equal(gamePage.url(), href);
    await gamePage.goBack();
  }

  await gamePage.addInitScript(() => {
    localStorage.setItem('cellwars_save_v1', JSON.stringify({ coins: 80, name: 'TestPilot', settings: {} }));
  });
  await gamePage.goto(hub + 'cell-wars/index.html?debug=1');
  await gamePage.locator('#cw-btn-play').click();
  await gamePage.locator('#cw-btn-start').click();
  const cellWars = await gamePage.evaluate(() => {
    const { game, store, input, audio, ui, setMass } = window.CellWarsDebug;
    const canvas = input.canvas;
    function pointer(element, eventName, pointerId, x) {
      element.dispatchEvent(new PointerEvent(eventName, { pointerId, pointerType: 'touch',
        clientX: x, clientY: 248, bubbles: true }));
    }
    pointer(canvas, 'pointerdown', 21, 100);
    pointer(window, 'pointerup', 22, 100);
    pointer(canvas, 'pointermove', 21, 180);
    const twoFingers = input.steeringPointer === 21 && input.pointer.x > 100;
    pointer(window, 'pointercancel', 21, 180);
    const released = input.steeringPointer === null;
    const count = game.teams.length;
    for (let i = 0; i < 80; i++) {
      const bot = game.spawnBot(game.configDifficulty, false);
      bot.cells[0].dead = true;
      game.cleanupDeadCells();
    }
    const fixedCount = game.teams.length === count;
    const equivalentRank = game.playerRank() === game.rankings().find(row => row.isPlayer).rank;
    const compare = measure => {
      const start = performance.now();
      for (let i = 0; i < 15000; i++) measure();
      return performance.now() - start;
    };
    const rankMs = compare(() => game.playerRank());
    const sortMs = compare(() => game.rankings().find(row => row.isPlayer).rank);
    const contextStarted = !!audio.ctx;
    dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    const stopped = audio.musicTimer === null;
    dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    const restarted = audio.ctx?.state !== 'running' || audio.musicTimer !== null;
    const preyTeam = game.spawnBot(game.configDifficulty, false);
    const eaterTeam = game.spawnBot(game.configDifficulty, false);
    const protectedTeam = game.spawnBot(game.configDifficulty, false);
    const [prey, eater, protectedCell] = [preyTeam.cells[0], eaterTeam.cells[0], protectedTeam.cells[0]];
    [prey.x, prey.y, prey.mass, prey.radius] = [2000, 2000, 20, 20];
    [eater.x, eater.y, eater.mass, eater.radius] = [2034, 2000, 180, 35];
    [protectedCell.x, protectedCell.y, protectedCell.mass, protectedCell.radius] = [1980, 2000, 30, 20];
    const activeTeams = game.teams;
    const protection = game.isProtectedFromEater;
    game.teams = [preyTeam, eaterTeam, protectedTeam];
    game.isProtectedFromEater = (victim, predator) =>
      victim === prey && predator === protectedCell || victim === protectedCell;
    game.handleCellCollisions();
    const noGhostPush = prey.dead && protectedCell.x === 1980;
    game.teams = activeTeams.filter(team => ![preyTeam, eaterTeam, protectedTeam].includes(team));
    game.isProtectedFromEater = protection;
    setMass(300);
    const originalCellCount = game.player.cells.length;
    ui.touchSplit.click();
    const splitWorks = game.player.cells.length > originalCellCount;
    const pellets = game.ejected.length;
    dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));
    const ejectWorks = game.ejected.length > pellets;
    return { settings: store.profile.settings, coins: store.profile.coins, name: store.profile.name,
      twoFingers, released, fixedCount, equivalentRank, rankMs, sortMs, contextStarted, stopped, restarted,
      noGhostPush, splitWorks, ejectWorks };
  });
  assert.equal(cellWars.coins, 80);
  assert.equal(cellWars.name, 'TestPilot');
  assert.equal(cellWars.settings.sfx, 0.7);
  assert.equal(cellWars.settings.music, 0.3);
  for (const assertion of ['twoFingers', 'released', 'fixedCount', 'equivalentRank', 'contextStarted',
    'stopped', 'restarted', 'noGhostPush', 'splitWorks', 'ejectWorks']) {
    assert.ok(cellWars[assertion], 'Cell Wars assertion failed: ' + assertion);
  }
  const frameMs = await gamePage.evaluate(() => new Promise(resolve => {
    const samples = [];
    function measure(now) {
      samples.push(now);
      if (samples.length < 90) requestAnimationFrame(measure);
      else resolve((samples.at(-1) - samples[0]) / (samples.length - 1));
    }
    requestAnimationFrame(measure);
  }));
  t.diagnostic('Cell Wars Chromium: mean frame interval ' + frameMs.toFixed(1) + ' ms; rank function '
    + cellWars.rankMs.toFixed(1) + ' ms vs sort ' + cellWars.sortMs.toFixed(1) + ' ms per 15000 calls.');

  const snakePage = await guest.newPage();
  await snakePage.addInitScript(() => {
    const random = Math.random;
    const initial = [0.55, 0.5, 0.25, 0.25];
    Math.random = () => initial.length ? initial.shift() : random();
    Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Disabled for test', 'SecurityError'); } });
  });
  await snakePage.goto(hub + 'snake/index.html');
  assert.match(await snakePage.locator('#speed').textContent(), /[0-9]×/);
  assert.equal(await snakePage.locator('#score').textContent(), '10');
  await snakePage.locator('#btn-start').click();
  await wait(snakePage.getByText('GAME OVER', { exact: true }), 'visible', 5000);
  assert.equal(await snakePage.locator('#best').textContent(), '10');

  const fullBoardUrl = hub + 'snake/index.html?full-board-fixture';
  const original = await readFile(new URL('../snake/index.html', import.meta.url), 'utf8');
  const instrumented = original.replace('    btnStart.click(); // initial reset', `
    window.fillLastSquareForTest = () => {
      snake = [{ x: 18, y: 19 }];
      for (let y = 0; y < 20; y++) {
        for (let x = 0; x < 20; x++) {
          if (y !== 19 || x < 18) snake.push({ x, y });
        }
      }
      nextDir = { x: 1, y: 0 };
      food = { x: 19, y: 19 };
      update();
    };
    btnStart.click(); // initial reset`);
  assert.notEqual(instrumented, original);
  await guest.route(url => url.href === fullBoardUrl, route => route.fulfill({
    status: 200, contentType: 'text/html', body: instrumented
  }), { times: 1 });
  await snakePage.goto(fullBoardUrl);
  await snakePage.evaluate(() => window.fillLastSquareForTest());
  await wait(snakePage.getByText('ARENA GEFÜLLT', { exact: true }));
  assert.deepEqual(errors, []);
});
