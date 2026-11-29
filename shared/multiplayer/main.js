import { socialApi } from '../social/api.js';
import { createMultiplayerSession } from './session.js';
import { mountGameInviteBadge, mountLobbyUI } from './ui.js';

export function mountHubMultiplayer(client) {
  const session = createMultiplayerSession(client, { includeSocial: true, socialFallback: socialApi(client).snapshot });
  mountLobbyUI(session);
  return session;
}

export function mountGameMultiplayer(client) {
  const session = createMultiplayerSession(client);
  mountGameInviteBadge(session);
  return session;
}
