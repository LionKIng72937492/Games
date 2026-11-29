import { ACCOUNT_STORAGE_KEY, loadAccountClient, HUB_URL } from '../accounts/client.js';
import { isRecoverySession, RECOVERY_KEY } from '../accounts/session.js';
import { GAMES, socialApi } from './api.js';
import { createPresence } from './presence.js';
import { mountGameMultiplayer } from '../multiplayer/main.js';

const game = window.location.pathname.slice(new URL(HUB_URL).pathname.length).split('/')[0];
let started = false;
let session = null;
let presence;
let multiplayer;

function syncPresence() {
  const player = session && !isRecoverySession(session) ? session.user.id : null;
  presence?.setPlayer(player);
  multiplayer?.setAccount(player);
}

async function start() {
  if (started || !Object.hasOwn(GAMES, game)) return;
  try {
    if (!localStorage.getItem(ACCOUNT_STORAGE_KEY)) return;
    started = true;
    const client = await loadAccountClient();
    presence = createPresence(socialApi(client), game);
    multiplayer = mountGameMultiplayer(client);
    client.auth.onAuthStateChange((_event, value) => {
      setTimeout(() => {
        session = value;
        syncPresence();
      }, 0);
    });
  } catch {
    started = false;
  }
}

window.addEventListener('storage', event => {
  if (event.key === ACCOUNT_STORAGE_KEY) start();
  if (event.key === RECOVERY_KEY) syncPresence();
});
start();
