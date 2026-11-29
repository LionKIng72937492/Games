import { getAccountClient } from './client.js';
import { accountAuth, accountError } from './auth.js';
import { accountProfiles } from './profiles.js';
import { createAccountSession } from './session.js';
import { mountAccountUI } from './ui.js';
import { mountSocial } from '../social/main.js';
import { mountHubMultiplayer } from '../multiplayer/main.js';

const EXPIRED = 'Deine Sitzung ist abgelaufen. Melde dich erneut an.';
const OFFLINE = 'Keine Internetverbindung. Die Spiele bleiben verfügbar.';
const EMAIL_LINK_ERROR = 'Dieser E-Mail-Link konnte nicht verwendet werden. Fordere einen neuen an und öffne ihn im selben Browserprofil.';

const ui = mountAccountUI(handleAction, submitForm);
let auth;
let profiles;
let session;
let social;
let multiplayer;
let identity = { userId: null, recovering: false };
let profile = null;
let profileState = 'idle';
let profileRequest = 0;
let ready = false;
let requestLogout = false;
let offerSetup = false;

function renderHeader() {
  ui.renderHeader({ ready, ...identity, profile });
  const player = ready && !identity.recovering ? profile?.id ?? null : null;
  social?.setAccount(player);
  multiplayer?.setAccount(player);
}

function onSessionChange(next) {
  const previous = identity;
  identity = next;
  if (next.userId === previous.userId && next.recovering === previous.recovering) return;

  const openView = ui.mode();
  if (next.userId !== previous.userId || next.recovering) {
    profileRequest++;
    profile = null;
    profileState = 'idle';
  }
  renderHeader();

  if (next.recovering) {
    offerSetup = false;
    ui.show('reset');
  } else if (next.userId) {
    if (openView) ui.hide();
    loadProfile();
  } else if (previous.userId) {
    offerSetup = false;
    ui.hide();
    ui.showNotice(requestLogout ? 'Du bist abgemeldet.' : EXPIRED);
    requestLogout = false;
  }
}

async function expireIfNeeded(error) {
  const invalidSession = error?.status === 401 ||
    ['PGRST301', 'PGRST303', 'session_not_found', 'session_expired', 'bad_jwt',
      'refresh_token_not_found', 'refresh_token_already_used'].includes(error?.code);
  if (!invalidSession) return false;
  try {
    await auth.logout();
    await session.restore();
  } catch {
    ui.showNotice(EXPIRED);
  }
  return true;
}

async function loadProfile() {
  const { userId, recovering } = identity;
  if (!userId || recovering) return;
  const request = ++profileRequest;
  profileState = 'loading';
  try {
    const loaded = await profiles.load(userId);
    if (request !== profileRequest) return;
    profile = loaded;
    profileState = 'ready';
    renderHeader();
    if (ui.mode() === 'retry' || (offerSetup && !profile && !ui.mode())) {
      ui.show(profile ? 'profile' : 'setup', profile);
    }
    offerSetup = false;
  } catch (error) {
    if (request !== profileRequest) return;
    profileState = 'error';
    if (await expireIfNeeded(error) || request !== profileRequest) return;
    const message = accountError(error, 'Das Profil konnte nicht geladen werden. Versuche es erneut.');
    if (ui.mode() === 'retry') ui.setFeedback(message);
    else ui.showNotice(message);
  }
}

async function runAction(operation, fallback, { checkSession = false, inDialog = true } = {}) {
  ui.setBusy(true);
  try {
    if (!navigator.onLine) throw { code: 'account_offline' };
    await operation();
  } catch (error) {
    if (checkSession && await expireIfNeeded(error)) return;
    const message = accountError(error, fallback);
    if (inDialog && ui.mode()) ui.setFeedback(message);
    else ui.showNotice(message);
  } finally {
    ui.setBusy(false);
  }
}

function handleAction(action) {
  if (!ready) return;
  if (action === 'profile') {
    if (!identity.userId) return;
    if (identity.recovering) ui.show('reset');
    else if (profileState === 'ready') ui.show(profile ? 'profile' : 'setup', profile);
    else {
      ui.show('retry');
      runAction(loadProfile, 'Das Profil konnte nicht geladen werden.');
    }
  } else if (action === 'logout') {
    ui.setMenu(false);
    runAction(async () => {
      requestLogout = true;
      try {
        await social?.beforeLogout();
        await auth.logout();
      } catch (error) {
        requestLogout = false;
        throw error;
      }
      await session.restore();
    }, 'Abmelden fehlgeschlagen. Versuche es erneut.', { inDialog: false });
  } else {
    ui.show(action);
  }
}

async function saveProfile(values, exists) {
  const { userId, recovering } = identity;
  if (!userId || recovering || profileState !== 'ready') return;
  try {
    const saved = await profiles.save(userId, values, exists);
    if (identity.userId !== userId || identity.recovering) return;
    profileRequest++;
    profile = saved;
    renderHeader();
    ui.hide();
    ui.showNotice(exists ? 'Dein Profil wurde gespeichert.' : 'Dein Spielerprofil ist bereit.');
  } catch (error) {
    if (identity.userId !== userId || identity.recovering) return;
    if (error?.code !== '23505') throw error;
    if (!exists) {
      const existing = await profiles.load(userId);
      if (identity.userId !== userId || identity.recovering) return;
      if (existing) {
        profile = existing;
        renderHeader();
        ui.show('profile', existing);
        ui.setFeedback('Dein Profil wurde bereits erstellt. Hier kannst du es bearbeiten.');
        return;
      }
    }
    ui.setFeedback('Dieser Benutzername ist bereits vergeben. Wähle einen anderen.');
  }
}

function submitForm(mode, values) {
  const { email, password } = values;
  switch (mode) {
    case 'register':
      runAction(async () => {
        const result = await auth.register(email, password);
        if (!result.session) {
          ui.show('confirm');
          return;
        }
        offerSetup = true;
        ui.hide();
        await session.restore();
      }, 'Die Registrierung ist fehlgeschlagen. Versuche es erneut.');
      break;
    case 'login':
      runAction(async () => {
        await auth.login(email, password);
        offerSetup = true;
        ui.hide();
        await session.restore();
      }, 'Die Anmeldung ist fehlgeschlagen. Versuche es erneut.');
      break;
    case 'resend':
      runAction(async () => {
        await auth.resend(email);
        ui.show('confirm');
      }, 'Der Bestätigungslink konnte nicht angefordert werden.');
      break;
    case 'forgot':
      runAction(async () => {
        await auth.requestReset(email);
        ui.show('reset-sent');
      }, 'Der Link zum Zurücksetzen konnte nicht angefordert werden.');
      break;
    case 'reset':
      if (!identity.recovering) return;
      runAction(async () => {
        await auth.resetPassword(password);
        ui.hide();
        session.clearRecovery();
        ui.showNotice('Dein Passwort wurde geändert.');
      }, 'Das neue Passwort konnte nicht gespeichert werden.', { checkSession: true });
      break;
    case 'retry':
      runAction(loadProfile, 'Das Profil konnte nicht geladen werden.');
      break;
    case 'setup':
    case 'profile':
      runAction(() => saveProfile(values, mode === 'profile'),
        'Das Profil konnte nicht gespeichert werden. Versuche es erneut.', { checkSession: true });
      break;
  }
}

window.addEventListener('offline', () => ui.showNotice(OFFLINE, true));
window.addEventListener('online', async () => {
  if (!session || !ready) return;
  ui.showNotice('');
  try {
    await session.restore();
    if (profileState === 'error') await loadProfile();
  } catch (error) {
    if (!await expireIfNeeded(error)) {
      ui.showNotice(accountError(error, 'Deine Sitzung konnte nicht wiederhergestellt werden.'));
    }
  }
});
window.addEventListener('storage', event => session?.syncRecovery(event));

async function start() {
  try {
    const client = getAccountClient();
    auth = accountAuth(client.auth);
    profiles = accountProfiles(client);
    session = createAccountSession(auth, onSessionChange);
    multiplayer = mountHubMultiplayer(client);
    social = mountSocial(client, multiplayer);
  } catch {
    ui.showNotice('Das Kontosystem konnte nicht geladen werden. Lade die Seite neu.', true);
    return;
  }

  try {
    const redirect = await auth.finishRedirect();
    if (redirect) {
      offerSetup = redirect.redirectType !== 'recovery';
      session.acceptRedirect(redirect);
      if (offerSetup) ui.showNotice('E-Mail-Adresse bestätigt.');
    }
  } catch (error) {
    ui.showNotice(accountError(error, EMAIL_LINK_ERROR), true);
  }
  try {
    await session.restore();
  } catch (error) {
    ui.showNotice(accountError(error, 'Deine Sitzung konnte nicht wiederhergestellt werden.'));
  }
  session.start();
  ready = true;
  renderHeader();
  if (!navigator.onLine) ui.showNotice(OFFLINE, true);
}

start();
