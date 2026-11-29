import { HUB_URL } from '../accounts/client.js';
import { avatarFor } from '../accounts/profiles.js';
import { GAMES } from '../social/api.js';
import { isActiveLobby, LOBBY_GAME, multiplayerError } from './api.js';
import { matchOrigin } from '../cellwars/config.js';
import { UUID } from '../cellwars/protocol.js';

const statusNames = { waiting: 'Wartet', starting: 'Spiel startet', running: 'Partie läuft',
  ended: 'Beendet', expired: 'Abgelaufen' };
const notices = { create: 'Private Lobby erstellt.', accept: 'Lobby beigetreten.',
  decline: 'Einladung abgelehnt.', revoke: 'Einladung zurückgezogen.', invite: 'Spieleinladung gesendet.',
  kick: 'Spieler entfernt.', leave: 'Lobby verlassen.', close: 'Lobby geschlossen.', settings: 'Spielerzahl gespeichert.',
  privacy: 'Einladungsfreigabe gespeichert.', return: 'Lobby ist für eine neue Runde bereit.' };

const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};

function button(text, action, values = {}, primary = false) {
  const control = el('button', text, primary ? 'account-btn account-btn--primary' : 'account-btn account-btn--quiet');
  control.type = 'button';
  control.dataset.lobbyAction = action;
  control.dataset.values = JSON.stringify(values);
  return control;
}

function section(title, ...children) {
  const box = el('section', null, 'lobby-section');
  box.append(el('h3', title), ...children);
  return box;
}

function personRow(person, detail, ...actions) {
  const row = el('li', null, 'social-person');
  const picture = el('img', null, 'account-avatar');
  picture.src = avatarFor(person.avatar_url).src;
  picture.alt = '';
  picture.width = picture.height = 36;
  const text = el('div', null, 'social-person-labels');
  text.append(el('strong', person.username, 'social-name'));
  if (detail) text.append(el('span', detail, 'social-muted'));
  const controls = el('div', null, 'social-person-actions');
  controls.append(...actions);
  row.append(picture, text, controls);
  return row;
}

function form(action, field, label, control, submit) {
  const node = el('form', null, 'lobby-form');
  node.method = 'dialog';
  node.dataset.lobbyForm = action;
  const wrapper = el('label', label, 'account-field');
  control.name = field;
  wrapper.append(control);
  const send = el('button', submit, 'account-btn account-btn--primary');
  send.type = 'submit';
  node.append(wrapper, send);
  return node;
}

function capacitySelect(value, min = 2) {
  const select = el('select');
  for (let size = min; size <= 8; size++) {
    const option = el('option', String(size));
    option.value = String(size);
    select.append(option);
  }
  select.value = String(value);
  return select;
}

function matchUrl(id) {
  const url = new URL('cell-wars/', HUB_URL);
  url.searchParams.set('match', id);
  return url.href;
}

function selectField(name, values, current) {
  const label = el('label', name, 'account-field');
  const select = el('select');
  for (const [value, title] of values) {
    const option = el('option', title);
    option.value = String(value);
    select.append(option);
  }
  select.value = String(current);
  label.append(select);
  return label;
}

function matchSettings(room, capacity) {
  const min = Math.max(2, room.members.length);
  const node = form('settings', 'capacity', 'Spielerlimit',
    capacitySelect(Math.max(capacity ?? room.capacity, min), min), 'Speichern');
  const choices = [
    ['bots', selectField('KI-Bots', Array.from({ length: 21 }, (_, i) => [i, String(i)]), room.bots ?? 8)],
    ['difficulty', selectField('Schwierigkeit', [['easy', 'Leicht'], ['normal', 'Normal'],
      ['hard', 'Schwer'], ['ultra', 'Ultra']], room.difficulty ?? 'normal')],
    ['seconds', selectField('Spieldauer', [[60, '1 Minute'], [120, '2 Minuten'], [180, '3 Minuten']], room.seconds ?? 120)]
  ];
  for (const [name, element] of choices) {
    element.querySelector('select').name = name;
    node.insertBefore(element, node.lastElementChild);
  }
  return node;
}

export function mountLobbyUI(session) {
  const byId = id => document.getElementById(id);
  const trigger = byId('lobby-trigger');
  const badge = byId('lobby-badge');
  const dialog = byId('lobby-dialog');
  const content = byId('lobby-content');
  const controls = [...dialog.querySelectorAll('[data-lobby-view]')];
  const feedback = byId('lobby-feedback');
  const currentUrl = new URL(window.location.href);
  let openOnLoad = currentUrl.searchParams.get('multiplayer');
  let stay = currentUrl.searchParams.get('stay') === '1';
  const visited = new Set();
  try {
    const last = sessionStorage.getItem('arcade-cellwars-last-match');
    if (last) visited.add(last);
  } catch { /* Session storage can be unavailable. */ }
  let view = 'room';
  let message = '';
  let shownAccount = null;
  let rendered;
  let draftCapacity;
  let actionPending = false;

  function select(next) {
    view = next;
    message = '';
    for (const control of controls) control.setAttribute('aria-pressed', String(control.dataset.lobbyView === view));
    render(session.current());
  }

  function open(next = view) {
    if (!session.current()) return;
    if (!dialog.open) dialog.showModal();
    select(next);
    controls.find(control => control.dataset.lobbyView === view).focus();
    session.setView('lobby', true);
  }

  function lobbyView(state) {
    const room = state.data?.lobby;
    if (!room) {
      return [section('Private Cell Wars-Lobby',
        el('p', 'Erstelle eine Lobby und lade bestätigte Freunde ein. Persönliche Einladungen findest du im Tab «Einladungen».', 'social-muted'),
        form('create', 'capacity', 'Spielerlimit', capacitySelect(draftCapacity ?? 4), 'Lobby erstellen'))];
    }

    const host = room.host === state.id;
    const myMember = room.members.find(person => person.id === state.id);
    const waiting = room.status === 'waiting';
    const active = isActiveLobby(room);
    const members = el('ul', null, 'social-list');
    for (const person of room.members) {
      const labels = [person.id === room.host ? 'Host' : '', person.id === state.id ? 'Du' : '',
        person.ready ? 'Bereit' : 'Nicht bereit'].filter(Boolean).join(' · ');
      const actions = host && waiting && person.id !== state.id ?
        [button('Entfernen', 'kick', { p_lobby: room.id, p_player: person.id })] : [];
      members.append(personRow(person, labels, ...actions));
    }
    let status = statusNames[room.status];
    if (room.status === 'starting') status += ' · ' + Math.ceil(room.starts_in_ms / 1000) + ' s';
    const footer = el('div', null, 'lobby-actions');
    if (waiting && myMember) footer.append(button(myMember.ready ? 'Nicht bereit' : 'Bereit', 'ready',
      { p_lobby: room.id, p_enabled: !myMember.ready }, true));
    if (active && room.match?.id && matchOrigin()) {
      footer.append(button('Partie öffnen', 'open_match', { id: room.match.id }, true));
    }
    if (host && room.status === 'ended' && room.match?.id) {
      footer.append(button('Neue Runde vorbereiten', 'return', { p_lobby: room.id }, true));
    }
    footer.append(button(host && active ? 'Lobby schliessen' : 'Lobby verlassen',
      host && active ? 'close' : 'leave', { p_lobby: room.id }));
    const nodes = [
      section(GAMES[room.game] ?? 'Private Lobby',
        el('p', status + ' · ' + room.members.length + '/' + room.capacity + ' Spieler', 'lobby-status'),
        members, footer)
    ];

    if (host && waiting) {
      const start = button('Spiel starten', 'start', { p_lobby: room.id }, true);
      const ready = room.members.length >= 2 && room.members.every(person => person.ready);
      if (!ready || !matchOrigin()) start.dataset.unavailable = 'true';
      nodes.push(section('Lobby-Einstellungen',
        matchSettings(room, draftCapacity),
        el('p', matchOrigin()
          ? 'Jeder gegen jeden · feste Arena · mindestens zwei Spieler, alle bereit.'
          : 'Der Matchdienst muss für diese Website eingerichtet werden.', 'social-muted'),
        start));
      const friends = (state.data?.social?.people ?? []).filter(person => person.relation === 'friend' &&
        !room.members.some(member => member.id === person.id));
      const list = el('ul', null, 'social-list');
      for (const friend of friends) {
        const sent = state.data.invites.some(invite => invite.direction === 'outgoing' && invite.player === friend.id);
        list.append(personRow(friend, sent ? 'Einladung offen' : null,
          ...(sent ? [] : [button('Einladen', 'invite', { p_lobby: room.id, p_player: friend.id })])));
      }
      nodes.push(section('Freunde einladen', friends.length ? list :
        el('p', 'Weitere bestätigte Freunde erscheinen hier.', 'social-empty')));
    }
    return nodes;
  }

  function inviteView(data) {
    return ['incoming', 'outgoing'].map(direction => {
      const incoming = direction === 'incoming';
      const invitations = data.invites.filter(invite => invite.direction === direction);
      const list = el('ul', null, 'social-list');
      for (const invite of invitations) {
        const args = { p_invite: invite.id };
        list.append(personRow(invite, GAMES[invite.game],
          ...(incoming ? [button('Annehmen', 'accept', args, true), button('Ablehnen', 'decline', args)] :
            [button('Zurückziehen', 'revoke', args)])));
      }
      return section(incoming ? 'Eingehend' : 'Gesendet', invitations.length ? list :
        el('p', incoming ? 'Du hast keine offenen Spieleinladungen.' : 'Du hast keine offenen Einladungen gesendet.', 'social-empty'));
    });
  }

  function render(state) {
    trigger.hidden = !state;
    const count = (state?.data?.invites ?? []).filter(invite => invite.direction === 'incoming').length;
    badge.hidden = !count;
    badge.textContent = count ? String(count) : '';
    trigger.setAttribute('aria-label', count ? 'Lobby, ' + count + ' offene Spieleinladungen' : 'Lobby');
    if (shownAccount !== (state?.id ?? null)) {
      shownAccount = state?.id ?? null;
      message = '';
      draftCapacity = undefined;
      rendered = undefined;
      actionPending = false;
      if (dialog.open) dialog.close();
      if (shownAccount && ['room', 'invites'].includes(openOnLoad)) {
        const requestedView = openOnLoad;
        openOnLoad = null;
        const url = new URL(window.location.href);
        url.searchParams.delete('multiplayer');
        url.searchParams.delete('stay');
        window.history.replaceState(window.history.state, '', url);
        open(requestedView);
      }
    }
    const room = state?.data?.lobby;
    if (stay && state?.data?.invites) {
      if (room?.match?.id) visited.add(room.match.id);
      stay = false;
    }
    if (!stay && matchOrigin() && UUID.test(room?.match?.id ?? '') && isActiveLobby(room) &&
        !visited.has(room.match.id)) {
      enterMatch(room.match.id);
      return;
    }
    if (!state || !dialog.open) return;
    const loading = !!(state.reading && !state.data?.invites);
    byId('lobby-spinner').hidden = !loading && !state.busy;
    feedback.textContent = !navigator.onLine ? multiplayerError({ code: 'offline' }) :
      message || (state.error ? multiplayerError(state.error) : loading ? 'Lobby-Daten werden geladen …' : '');

    const data = state.data;
    const signature = JSON.stringify([view, data?.lobby, data?.invites, data?.allow_invites, (data?.social?.people ?? [])
      .filter(person => person.relation === 'friend').map(person => [person.id, person.username, person.avatar_url])]);
    if (signature !== rendered) {
      const active = document.activeElement;
      const activeAction = content.contains(active) ? active.dataset.lobbyAction : null;
      const activeValues = activeAction ? active.dataset.values : null;
      rendered = signature;
      let nodes = [];
      if (data?.invites) {
        if (view === 'room') nodes = lobbyView(state);
        else if (view === 'invites') nodes = inviteView(data);
        else nodes = [section('Spieleinladungen',
          el('p', 'Bestätigte Freunde können dir bei aktivierter Freigabe eine persönliche Spieleinladung senden.', 'social-muted'),
          button(data.allow_invites ? 'Einladungen ausschalten' : 'Einladungen erlauben', 'privacy',
            { p_enabled: !data.allow_invites }, true))];
      }
      content.replaceChildren(...nodes);
      if (activeAction) {
        const replacement = [...content.querySelectorAll('button')].find(item =>
          item.dataset.lobbyAction === activeAction && item.dataset.values === activeValues);
        (replacement ?? controls.find(control => control.dataset.lobbyView === view)).focus();
      }
    }
    for (const control of content.querySelectorAll('button')) {
      control.disabled = state.busy || !navigator.onLine || control.dataset.unavailable === 'true';
    }
  }

  async function run(action, values) {
    const actor = session.current()?.id;
    if (!actor || actionPending) return;
    actionPending = true;
    message = '';
    try {
      await session.command(action, values);
      if (session.current()?.id !== actor) return;
      if (action === 'accept' || action === 'create' || action === 'return') {
        select('room');
      }
      if (action === 'settings' || action === 'leave' || action === 'close' || action === 'create') {
        draftCapacity = undefined;
      }
      message = notices[action] ?? '';
    } catch (error) {
      if (session.current()?.id === actor) message = multiplayerError(error);
    } finally {
      actionPending = false;
      render(session.current());
    }
  }

  function enterMatch(id) {
    if (!UUID.test(id) || !matchOrigin()) return;
    visited.add(id);
    try { sessionStorage.setItem('arcade-cellwars-last-match', id); } catch { /* Opening a match also works without storage. */ }
    location.assign(matchUrl(id));
  }

  trigger.addEventListener('click', () => open(badge.hidden ? view : 'invites'));
  byId('lobby-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => session.setView('lobby', false));
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
    const selected = event.target.closest('[data-lobby-view]');
    if (selected) select(selected.dataset.lobbyView);
    const control = event.target.closest('[data-lobby-action]');
    if (!control) return;
    const action = control.dataset.lobbyAction;
    const values = JSON.parse(control.dataset.values);
    if (action === 'open_match') enterMatch(values.id);
    else run(action, values);
  });
  content.addEventListener('input', event => {
    if (event.target.name === 'capacity') draftCapacity = Number(event.target.value);
  });
  content.addEventListener('submit', event => {
    event.preventDefault();
    const action = event.target.dataset.lobbyForm;
    const data = new FormData(event.target);
    const values = { p_capacity: Number(data.get('capacity')), p_game: LOBBY_GAME, p_lobby: session.current()?.data?.lobby?.id };
    if (action === 'settings') {
      values.p_bots = Number(data.get('bots'));
      values.p_difficulty = String(data.get('difficulty'));
      values.p_seconds = Number(data.get('seconds'));
    }
    run(action, values);
  });
  session.subscribe(render);
}

export function mountGameInviteBadge(session) {
  const url = new URL(HUB_URL);
  url.searchParams.set('multiplayer', 'invites');
  const link = el('a', null, 'arcade-game-invites');
  link.href = url.href;
  link.hidden = true;
  const style = el('link');
  style.rel = 'stylesheet';
  style.href = new URL('./multiplayer.css', import.meta.url).href;
  document.head.append(style);
  function placeBadge() {
    const screen = document.fullscreenElement;
    (screen && screen !== document.documentElement ? screen : document.body).append(link);
  }
  placeBadge();
  document.addEventListener('fullscreenchange', placeBadge);
  session.subscribe(state => {
    const count = (state?.data?.invites ?? []).filter(invite => invite.direction === 'incoming').length;
    const room = state?.data?.lobby;
    const active = isActiveLobby(room) && UUID.test(room?.match?.id ?? '') && matchOrigin() &&
      new URLSearchParams(location.search).get('match') !== room.match.id;
    link.hidden = !count && !active;
    link.href = active ? matchUrl(room.match.id) : url.href;
    link.textContent = active ? 'Cell Wars · Partie öffnen' :
      count === 1 ? '1 Spieleinladung' : count + ' Spieleinladungen';
  });
}
