const HEARTBEAT_MS = 45_000;
const PRIVATE_MS = 90_000;

export function createPresence(api, game = null) {
  const tab = crypto.randomUUID();
  let player = null;
  let shared = false;
  let timer;
  let running = false;
  let pendingRefresh = false;
  let suspended = false;

  function eligible() {
    return player && !suspended && navigator.onLine && !document.hidden;
  }

  async function refresh() {
    clearTimeout(timer);
    if (!eligible()) return;
    if (running) {
      pendingRefresh = true;
      return;
    }

    const currentPlayer = player;
    running = true;
    let delay = PRIVATE_MS;
    try {
      const online = await api.heartbeat(tab, game);
      if (player === currentPlayer) shared = online === true;
      if (online) delay = HEARTBEAT_MS;
    } catch {
      // A server timeout cannot extend a presence lease. Retry while visible.
      delay = HEARTBEAT_MS;
    } finally {
      running = false;
      if (pendingRefresh) {
        pendingRefresh = false;
        refresh();
      } else if (eligible()) {
        timer = setTimeout(refresh, delay);
      }
    }
  }

  window.addEventListener('online', refresh);
  window.addEventListener('offline', () => clearTimeout(timer));
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pagehide', () => {
    suspended = true;
    clearTimeout(timer);
    if (player && shared && navigator.onLine) api.leave(tab, false).catch(() => {});
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    suspended = false;
    refresh();
  });

  return {
    setPlayer: id => {
      if (id === player) return;
      player = id;
      shared = false;
      refresh();
    },
    refresh,
    beforeLogout: async () => {
      if (!player || !navigator.onLine) return;
      const release = api.leave(tab, true).catch(() => {});
      let timeout;
      const wait = new Promise(resolve => { timeout = setTimeout(resolve, 500); });
      await Promise.race([release, wait]);
      clearTimeout(timeout);
    }
  };
}
