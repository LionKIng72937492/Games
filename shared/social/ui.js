import { avatarFor, isUsername } from '../accounts/profiles.js';
import { GAMES } from './api.js';

const byId = id => document.getElementById(id);
const make = (tag, className, value) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value) element.textContent = value;
  return element;
};
const defaults = { discoverable: false, visibility: 'private', share_game: false };

function actionButton(label, action, person, primary = false) {
  const button = make('button', primary ? 'account-btn account-btn--primary' : 'social-inline', label);
  button.type = 'button';
  button.dataset.socialAction = action;
  button.dataset.person = person.id;
  return button;
}

function personRow(person, canInvite = false) {
  const row = make('li', 'social-person');
  const avatar = make('img', 'account-avatar');
  avatar.src = avatarFor(person.avatar_url).src;
  avatar.alt = '';
  avatar.width = avatar.height = 36;
  const name = make('strong', 'social-name', person.username);
  name.title = person.username;
  const labels = make('div', 'social-person-labels');
  labels.append(name);
  if (person.online && Object.hasOwn(GAMES, person.game)) {
    labels.append(make('span', 'social-muted', 'Spielt ' + GAMES[person.game]));
  }
  const actions = make('div', 'social-person-actions');
  const button = (label, action, primary) => actionButton(label, action, person, primary);
  const menu = (...items) => {
    const details = make('details', 'social-context');
    const summary = make('summary', 'social-inline', 'Optionen');
    summary.dataset.person = person.id;
    summary.setAttribute('aria-label', 'Optionen für ' + person.username);
    details.append(summary, ...items);
    return details;
  };
  switch (person.relation) {
    case 'friend':
      actions.append(menu(...(canInvite ? [button('Zur Lobby einladen', 'game_invite')] : []),
        button('Entfernen', 'remove'), button('Blockieren', 'block')));
      break;
    case 'received':
      actions.append(button('Annehmen', 'accept', true), menu(button('Ablehnen', 'decline'), button('Blockieren', 'block')));
      break;
    case 'sent':
      actions.append(button('Zurückziehen', 'cancel'), menu(button('Blockieren', 'block')));
      break;
    case 'blocked':
      actions.append(button('Entblockieren', 'unblock'));
      break;
    default:
      actions.append(button('Anfragen', 'send', true), menu(button('Blockieren', 'block')));
  }
  row.append(avatar, labels, actions);
  return row;
}

function group(title, people, empty, online = false, canInvite = false) {
  const section = make('section', online ? 'social-group social-group--online' : 'social-group');
  section.append(make('h3', null, title));
  if (people.length) {
    const list = make('ul', 'social-list');
    list.append(...people.map(person => personRow(person, canInvite)));
    section.append(list);
  } else {
    section.append(make('p', 'social-empty', empty));
  }
  return section;
}

export function mountSocialUI(handlers) {
  const trigger = byId('social-trigger');
  const badge = byId('social-badge');
  const inboxCount = byId('social-inbox-count');
  const dialog = byId('social-dialog');
  const tabs = [...dialog.querySelectorAll('[role="tab"]')];
  const searchForm = byId('social-search-form');
  const privacyForm = byId('social-privacy-form');
  const notice = byId('social-notice');
  const feedback = byId('social-feedback');
  const spinner = byId('social-spinner');
  const retry = byId('social-retry');
  let noticeTimer;
  let personMap = new Map();
  let searchResult;
  let peopleSignature;
  let lobbyInvitesEnabled = false;
  let privacySignature;
  let busy = false;
  let actionFocus;

  function select(tab, focus = false) {
    for (const item of tabs) {
      const selected = item === tab;
      item.tabIndex = selected ? 0 : -1;
      item.setAttribute('aria-selected', String(selected));
      byId(item.getAttribute('aria-controls')).hidden = !selected;
    }
    if (focus) tab.focus();
  }

  function replaceList(container, ...children) {
    const active = document.activeElement;
    const id = container.contains(active) ? active.dataset.person : null;
    container.replaceChildren(...children);
    if (!id) return;
    const target = [...container.querySelectorAll('[data-person]')].find(element =>
      element.dataset.person === id && element.dataset.socialAction === active.dataset.socialAction);
    if (target) {
      const context = target.closest('details');
      if (context && target !== context.querySelector('summary')) context.open = true;
      target.focus();
    } else {
      dialog.querySelector('[aria-selected=true]').focus();
    }
  }

  function updatePrivacyControls() {
    privacyForm.elements.share_game.disabled = busy || privacyForm.elements.visibility.value !== 'online';
  }

  function updateControls() {
    for (const control of dialog.querySelectorAll('form input, form select, form button, [data-social-action]')) {
      control.disabled = busy;
    }
    updatePrivacyControls();
  }

  function renderResult(result) {
    searchResult = result;
    const container = byId('social-result');
    if (result === undefined) {
      container.replaceChildren();
      return;
    }
    if (result === null) {
      replaceList(container, make('p', 'social-empty', 'Kein auffindbares Profil mit diesem Namen gefunden.'));
      return;
    }
    const actual = personMap.get(result.id) ?? { ...result, relation: null };
    if (actual.relation === 'blocked') {
      replaceList(container, make('p', 'social-empty', 'Kein auffindbares Profil mit diesem Namen gefunden.'));
      return;
    }
    const list = make('ul', 'social-list');
    list.append(personRow(actual, lobbyInvitesEnabled));
    replaceList(container, list);
    updateControls();
  }

  function renderSnapshot(snapshot, canInvite = false) {
    lobbyInvitesEnabled = canInvite;
    const people = snapshot?.people ?? [];
    personMap = new Map(people.map(person => [person.id, person]));
    const signature = snapshot ? JSON.stringify([people, canInvite]) : '';
    if (signature !== peopleSignature) {
      peopleSignature = signature;
      const friends = people.filter(person => person.relation === 'friend');
      const incoming = people.filter(person => person.relation === 'received');
      const outgoing = people.filter(person => person.relation === 'sent');
      const blocked = people.filter(person => person.relation === 'blocked');
      byId('social-friend-count').textContent = snapshot ? friends.length + ' bestätigt' : '';
      badge.textContent = incoming.length > 99 ? '99+' : String(incoming.length);
      badge.hidden = !incoming.length;
      inboxCount.textContent = ' (' + badge.textContent + ')';
      inboxCount.hidden = badge.hidden;
      trigger.setAttribute('aria-label', incoming.length ? 'Freunde, offene Anfragen: ' + incoming.length : 'Freunde');
      replaceList(byId('social-friend-list'), ...(snapshot ? [
        group('Online', friends.filter(person => person.online), 'Gerade ist niemand sichtbar online.', true, canInvite),
        group('Offline oder privat', friends.filter(person => !person.online),
          friends.length ? 'Hier sind keine weiteren Freunde.' : 'Suche nach einem Benutzernamen, um Freunde hinzuzufügen.',
          false, canInvite)
      ] : []));
      replaceList(byId('social-request-list'), ...(snapshot ? [
        group('Eingehend', incoming, 'Du hast keine offenen Anfragen erhalten.'),
        group('Gesendet', outgoing, 'Du hast keine offenen Anfragen gesendet.')
      ] : []));
      replaceList(byId('social-block-list'), ...(snapshot ?
        [group('Blockierte Spieler', blocked, 'Du hast keine Spieler blockiert.')] : []));
      if (searchResult) renderResult(searchResult);
    }

    const privacy = snapshot?.privacy ?? defaults;
    const next = JSON.stringify(privacy);
    if (next !== privacySignature) {
      privacySignature = next;
      privacyForm.elements.discoverable.checked = privacy.discoverable;
      privacyForm.elements.visibility.value = privacy.visibility;
      privacyForm.elements.share_game.checked = privacy.share_game;
    }
    updateControls();
  }

  trigger.addEventListener('click', () => {
    if (!dialog.open) dialog.showModal();
    select(tabs.find(tab => tab.getAttribute('aria-selected') === 'true'), true);
    handlers.open();
  });
  byId('social-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', handlers.close);
  dialog.addEventListener('click', event => {
    if (event.target === dialog) {
      dialog.close();
      return;
    }
    const tab = event.target.closest('[data-social-tab]');
    if (tab) select(tab);
    const action = event.target.closest('[data-social-action]');
    if (!action || busy) return;
    const person = personMap.get(action.dataset.person) ?? searchResult;
    if (person?.id === action.dataset.person) handlers.change(action.dataset.socialAction, person);
  });
  dialog.querySelector('[role="tablist"]').addEventListener('keydown', event => {
    const index = tabs.indexOf(event.target);
    if (index < 0) return;
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    select(tabs[(next + tabs.length) % tabs.length], true);
  });
  searchForm.addEventListener('submit', event => {
    event.preventDefault();
    const username = searchForm.elements.username.value.trim();
    if (isUsername(username)) handlers.search(username);
    else handlers.invalidName();
  });
  privacyForm.elements.visibility.addEventListener('change', updatePrivacyControls);
  privacyForm.addEventListener('submit', event => {
    event.preventDefault();
    handlers.privacy({
      discoverable: privacyForm.elements.discoverable.checked,
      visibility: privacyForm.elements.visibility.value,
      share_game: !privacyForm.elements.share_game.disabled && privacyForm.elements.share_game.checked
    });
  });
  retry.addEventListener('click', handlers.retry);

  return {
    isOpen: () => dialog.open,
    result: renderResult,
    snapshot: renderSnapshot,
    enabled: enabled => {
      trigger.hidden = !enabled;
      if (dialog.open) dialog.close();
      searchForm.reset();
      privacyForm.reset();
      privacySignature = peopleSignature = undefined;
      renderResult(undefined);
      renderSnapshot(null);
      clearTimeout(noticeTimer);
      notice.textContent = '';
      select(tabs[0]);
    },
    state: ({ working, loading, message, canRetry }) => {
      if (working && !busy) actionFocus = dialog.contains(document.activeElement) ? document.activeElement : null;
      const restoreFocus = !working && busy && dialog.open && !dialog.contains(document.activeElement);
      busy = working;
      spinner.hidden = !loading && !working;
      feedback.textContent = message;
      retry.hidden = !canRetry;
      retry.disabled = working;
      updateControls();
      if (restoreFocus) {
        const target = actionFocus?.isConnected ? actionFocus : dialog.querySelector('[aria-selected=true]');
        target.focus();
      }
    },
    notify: count => {
      clearTimeout(noticeTimer);
      notice.textContent = count === 1 ? 'Neue Freundschaftsanfrage.' : count + ' neue Freundschaftsanfragen.';
      noticeTimer = setTimeout(() => { notice.textContent = ''; }, 6600);
    }
  };
}
