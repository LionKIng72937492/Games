import { isActiveLobby, multiplayerApi } from './api.js';

// Hub and games each use one dashboard refresh loop per active document.
// Server-side liveness for a host is renewed by this same read when due.
export function createMultiplayerSession(client, { includeSocial = false, socialFallback } = {}) {
  const api = multiplayerApi(client);
  const listeners = new Set();
  let state = null;
  let lobbyOpen = false;
  let socialOpen = false;
  let pageActive = true;

  const eligible = () => pageActive && !document.hidden && navigator.onLine;

  function emit() {
    for (const listener of listeners) listener(state);
  }

  function schedule(current) {
    clearTimeout(current.timer);
    if (current !== state || !eligible() || current.busy) return;
    const lobby = current.data?.lobby;
    const delay = current.error ? 45_000 : lobby?.status === 'starting' ? 2_500 :
      isActiveLobby(lobby) || lobbyOpen ? 10_000 : socialOpen ? 15_000 : 32_000;
    current.timer = setTimeout(refresh, delay);
  }

  async function request(current) {
    try {
      const data = await api.dashboard(includeSocial);
      if (current === state) {
        current.data = data;
        current.error = null;
      }
    } catch (error) {
      if (current !== state) return;
      current.error = error;
      // Phase 2 stays available until the owner applies migration 003.
      if (error.code === 'PGRST202' && socialFallback) {
        try {
          const social = await socialFallback();
          if (current === state) current.data = { social };
        } catch (fallbackError) {
          if (current === state) current.socialError = fallbackError;
        }
      }
    }
  }

  function refresh() {
    const current = state;
    if (!current || !eligible() || current.busy) return current?.reading;
    if (current.reading) return current.reading;
    clearTimeout(current.timer);
    current.socialError = null;
    current.reading = request(current).finally(() => {
      current.reading = null;
      if (current !== state) return;
      emit();
      schedule(current);
    });
    emit();
    return current.reading;
  }

  async function command(action, values) {
    const current = state;
    if (!current || !eligible()) throw { code: 'offline' };
    if (current.busy) throw { code: 'busy' };
    current.busy = true;
    clearTimeout(current.timer);
    emit();
    try {
      await current.reading;
      if (current !== state) throw { code: 'profile_required' };
      return await api.command(action, values);
    } finally {
      if (current === state) {
        current.busy = false;
        emit();
        await refresh();
      }
    }
  }

  function sync() {
    if (!state) return;
    clearTimeout(state.timer);
    emit();
    refresh();
  }

  window.addEventListener('online', sync);
  window.addEventListener('offline', sync);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', () => {
    pageActive = false;
    if (state) clearTimeout(state.timer);
  });
  window.addEventListener('pageshow', () => {
    if (!pageActive) {
      pageActive = true;
      sync();
    }
  });

  return {
    refresh, command,
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    setAccount: id => {
      if (id === (state?.id ?? null)) return;
      if (state) clearTimeout(state.timer);
      state = id ? { id, data: null, error: null, busy: false } : null;
      emit();
      refresh();
    },
    setView: (view, open) => {
      if (view === 'lobby') lobbyOpen = open;
      else socialOpen = open;
      if (!state) return;
      if (open) refresh();
      else schedule(state);
    },
    current: () => state
  };
}
