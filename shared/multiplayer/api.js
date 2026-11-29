export const LOBBY_GAME = 'cell-wars';
export const isActiveLobby = lobby => ['waiting', 'starting', 'running'].includes(lobby?.status);

export function multiplayerApi(client) {
  async function rpc(name, args) {
    const { data, error } = await client.rpc('arcade_multiplayer_' + name, args);
    if (error) throw error;
    if (data?.code !== 'ok') throw { code: data?.code };
    return data;
  }

  return {
    dashboard: includeSocial => rpc('dashboard', { p_include_social: includeSocial }),
    command: (action, values) => rpc('command', { p_action: action, ...values })
  };
}

const messages = {
  invalid_settings: 'Prüfe Spielerzahl, Bot-Anzahl, Schwierigkeit und Spieldauer. Bereits anwesende Spieler brauchen Platz.',
  create_limit: 'Du hast in kurzer Zeit zu viele Lobbys erstellt.',
  invite_limit: 'Das Stundenlimit für Einladungen ist erreicht.',
  already_member: 'Du bist bereits in einer aktiven Lobby oder der Spieler ist schon beigetreten.',
  already_invited: 'Für diesen Spieler ist bereits eine Einladung offen.',
  invite_unavailable: 'Die Einladung ist nicht verfügbar. Prüfe Freundschaft und Einladungsfreigabe.',
  invite_expired: 'Diese Einladung ist abgelaufen.',
  lobby_unavailable: 'Diese Lobby ist für dich nicht mehr verfügbar.',
  lobby_closed: 'Die Lobby ist geschlossen, abgelaufen oder bereits gestartet.',
  lobby_full: 'Die Lobby ist voll.',
  host_required: 'Diese Aktion ist nur für den Host verfügbar.',
  not_ready: 'Für den Start müssen mindestens zwei Spieler anwesend und alle bereit sein.',
  profile_required: 'Erstelle zuerst dein Spielerprofil.',
  busy: 'Eine andere Lobby-Aktion läuft gerade.',
  offline: 'Du bist offline. Versuche es nach dem Wiederverbinden erneut.',
  PGRST202: 'Das Lobby-System muss in Supabase eingerichtet werden.'
};

export function multiplayerError(error) {
  if (!navigator.onLine) return messages.offline;
  return Object.hasOwn(messages, error?.code) ? messages[error.code] : 'Der Multiplayer-Dienst ist gerade nicht erreichbar.';
}
