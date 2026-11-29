import { socialApi } from './api.js';
import { createPresence } from './presence.js';
import { mountSocialUI } from './ui.js';
import { multiplayerError } from '../multiplayer/api.js';

const OFFLINE = 'Du bist offline. Die Liste wird nach dem Wiederverbinden aktualisiert.';
const LOADING = 'Freundschaften werden geladen …';
const errors = {
  invalid_name: 'Verwende 3–20 Buchstaben, Zahlen oder Unterstriche.',
  search_limit: 'Zu viele Suchanfragen. Versuche es in einigen Minuten erneut.',
  request_limit: 'Du hast das Limit für Freundschaftsanfragen erreicht. Versuche es später erneut.',
  unavailable: 'Dieses Profil ist gerade nicht für eine Anfrage oder Blockierung verfügbar.',
  already_friend: 'Ihr seid bereits befreundet.',
  already_sent: 'Du hast bereits eine Anfrage gesendet.',
  already_received: 'Du hast bereits eine Anfrage von diesem Spieler. Du findest sie unter Anfragen.',
  not_pending: 'Diese Anfrage oder Freundschaft wurde inzwischen geändert.',
  profile_required: 'Erstelle zuerst dein Spielerprofil.'
};
const success = {
  send: 'Freundschaftsanfrage gesendet.',
  accept: 'Freundschaft bestätigt.',
  decline: 'Anfrage abgelehnt.',
  cancel: 'Anfrage zurückgezogen.',
  remove: 'Freundschaft entfernt.',
  block: 'Spieler blockiert.',
  unblock: 'Spieler entblockiert.'
};

function failure(error) {
  if (!navigator.onLine) return OFFLINE;
  if (error?.code === 'PGRST202') return 'Die Freunde-Funktion muss in Supabase eingerichtet werden.';
  if (error?.code === 'PGRST301' || error?.code === 'PGRST303' || error?.code === '42501') {
    return 'Die Sitzung konnte nicht bestätigt werden. Melde dich erneut an.';
  }
  return Object.hasOwn(errors, error?.code) ? errors[error.code] : 'Verbindung zum Freundesdienst fehlgeschlagen.';
}

export function mountSocial(client, multiplayer) {
  const api = socialApi(client);
  const presence = createPresence(api);
  let current = null;

  function showState() {
    const state = current;
    const loading = !!(state && multiplayer.current()?.reading && !state.snapshot);
    ui.state({
      working: !!state?.working,
      loading,
      message: state ? (!navigator.onLine ? OFFLINE :
        state.message || state.error || (loading ? LOADING : '')) : '',
      canRetry: !!state?.error && navigator.onLine
    });
  }

  function canInvite(dashboard) {
    const lobby = dashboard?.data?.lobby;
    return lobby?.status === 'waiting' && lobby.host === dashboard.id;
  }

  async function perform(operation, { refresh = false } = {}) {
    const state = current;
    if (!state || state.working || !navigator.onLine) return;
    state.working = true;
    state.message = '';
    showState();
    try {
      await multiplayer.current()?.reading;
      if (state !== current) return;
      const message = await operation(state);
      if (state === current) state.message = message ?? '';
    } catch (error) {
      if (state === current) state.message = failure(error);
    } finally {
      if (state === current) {
        if (refresh) {
          await multiplayer.current()?.reading;
          if (state === current) await multiplayer.refresh();
        }
        state.working = false;
        showState();
      }
    }
  }

  const ui = mountSocialUI({
    open: () => multiplayer.setView('social', true),
    close: () => multiplayer.setView('social', false),
    retry: () => multiplayer.refresh(),
    invalidName: () => {
      if (current) current.message = errors.invalid_name;
      ui.result(undefined);
      showState();
    },
    search: username => perform(async state => {
      ui.result(undefined);
      const result = await api.search(username);
      if (state === current) ui.result(result.profile);
    }),
    change: (action, person) => perform(async state => {
      if (action === 'game_invite') {
        const dashboard = multiplayer.current();
        if (!canInvite(dashboard)) return 'Erstelle zuerst eine Lobby oder warte auf den Host.';
        try {
          await multiplayer.command('invite', { p_lobby: dashboard.data.lobby.id, p_player: person.id });
          return 'Spieleinladung gesendet.';
        } catch (error) {
          return multiplayerError(error);
        }
      }
      await api.change(action, person);
      if (state === current && action === 'block') ui.result(undefined);
      return success[action];
    }, { refresh: action !== 'game_invite' }),
    privacy: prefs => perform(async state => {
      await api.savePrivacy(prefs);
      if (state === current) presence.refresh();
      return 'Privatsphäre gespeichert.';
    }, { refresh: true })
  });

  multiplayer.subscribe(dashboard => {
    if (!current || current.id !== dashboard?.id) return;
    const data = dashboard.data?.social;
    const error = dashboard.socialError ?? (dashboard.error?.code !== 'PGRST202' ? dashboard.error : null);
    current.error = error ? failure(error) : '';
    if (data?.people) {
      if (data !== current.snapshot) {
        const incoming = new Set(data.people.filter(person => person.relation === 'received').map(person => person.id));
        const newCount = [...incoming].filter(id => !current.incoming.has(id)).length;
        current.incoming = incoming;
        current.snapshot = data;
        if (newCount) ui.notify(newCount);
      }
      ui.snapshot(data, canInvite(dashboard));
    }
    showState();
  });

  return {
    setAccount: id => {
      if (id === (current?.id ?? null)) return;
      current = id ? { id, incoming: new Set(), snapshot: null } : null;
      ui.enabled(!!current);
      presence.setPlayer(id);
      showState();
    },
    beforeLogout: presence.beforeLogout
  };
}
