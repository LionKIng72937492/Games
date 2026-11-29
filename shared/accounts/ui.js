import { AVATARS, avatarFor, DEFAULT_AVATAR, isUsername } from './profiles.js';

const PASSWORD_MIN = 8;
const views = {
  login: {
    title: 'Anmelden',
    description: 'Melde dich mit deinem Arcade-Konto an.',
    action: 'Anmelden',
    fields: ['email', 'password'],
    links: [['forgot', 'Passwort vergessen?'], ['register', 'Konto erstellen']]
  },
  register: {
    title: 'Konto erstellen',
    description: 'Bestätige deine E-Mail-Adresse. Danach wählst du deinen Spielernamen und Avatar.',
    action: 'Registrieren',
    fields: ['email', 'password', 'confirmation'],
    links: [['login', 'Zur Anmeldung']]
  },
  confirm: {
    title: 'E-Mail bestätigen',
    description: 'Wenn für diese Adresse eine Bestätigung nötig ist, erhältst du einen Link. Öffne ihn im selben Browserprofil.',
    links: [['login', 'Zur Anmeldung'], ['resend', 'Link erneut senden']]
  },
  resend: {
    title: 'Bestätigung erneut senden',
    description: 'Fordere einen neuen Link zur E-Mail-Bestätigung an.',
    action: 'Link anfordern',
    fields: ['email'],
    links: [['login', 'Zur Anmeldung']]
  },
  forgot: {
    title: 'Passwort vergessen',
    description: 'Wir senden dir einen Link, wenn deine Adresse zu einem Konto gehört.',
    action: 'Link anfordern',
    fields: ['email'],
    links: [['login', 'Zur Anmeldung']]
  },
  'reset-sent': {
    title: 'Postfach prüfen',
    description: 'Wenn ein Konto existiert, erhältst du einen Link. Öffne ihn im selben Browserprofil.',
    links: [['login', 'Zur Anmeldung'], ['forgot', 'Neuen Link anfordern']]
  },
  reset: {
    title: 'Neues Passwort',
    description: 'Wähle ein neues Passwort für dein Arcade-Konto.',
    action: 'Passwort speichern',
    fields: ['password', 'confirmation']
  },
  setup: {
    title: 'Spielerprofil erstellen',
    description: 'Andere angemeldete Spieler können deinen Benutzernamen und Avatar sehen.',
    action: 'Profil erstellen',
    fields: ['username', 'avatar']
  },
  profile: {
    title: 'Profil bearbeiten',
    description: 'Wähle deinen Benutzernamen und deinen Gaming-Avatar.',
    action: 'Änderungen speichern',
    fields: ['username', 'avatar']
  },
  retry: {
    title: 'Spielerprofil',
    description: 'Das Profil konnte gerade nicht geladen werden.',
    action: 'Erneut laden'
  }
};

const byId = id => document.getElementById(id);
const actionButton = (action, label) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.accountAction = action;
  button.textContent = label;
  return button;
};

export function mountAccountUI(onAction, onSubmit) {
  const bar = byId('account-bar');
  const guest = byId('account-guest');
  const trigger = byId('account-trigger');
  const popover = byId('account-popover');
  const notice = byId('account-notice');
  const dialog = byId('account-dialog');
  const title = byId('account-title');
  const form = byId('account-form');
  const fields = [...form.querySelectorAll('[data-account-field]')];
  const submit = byId('account-submit');
  const feedback = byId('account-feedback');
  const links = byId('account-links');
  const close = dialog.querySelector('.account-close');
  let mode = null;
  let busy = false;
  let focusOnUnlock = false;
  let noticeTimer;

  for (const avatar of AVATARS) {
    const tile = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'avatar';
    radio.value = avatar.id;
    const picture = document.createElement('img');
    picture.src = avatar.src;
    picture.alt = '';
    picture.width = picture.height = 40;
    const label = document.createElement('span');
    label.textContent = avatar.label;
    tile.append(radio, picture, label);
    byId('account-avatar-grid').append(tile);
  }

  function setMenu(open) {
    popover.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
  }

  function updateControls() {
    close.disabled = busy;
    for (const input of form.querySelectorAll('input')) {
      input.disabled = busy || input.closest('[data-account-field]').hidden;
    }
    for (const button of links.querySelectorAll('button')) button.disabled = busy;
    submit.disabled = busy;
    submit.querySelector('.account-spinner').hidden = !busy;
    form.setAttribute('aria-busy', String(busy));
  }

  function setFeedback(message, field) {
    for (const input of form.querySelectorAll('[aria-invalid]')) input.removeAttribute('aria-invalid');
    feedback.textContent = message;
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    }
  }

  function hide() {
    mode = null;
    focusOnUnlock = false;
    form.reset();
    setFeedback('');
    if (dialog.open) dialog.close();
  }

  function focusFirst() {
    const first = form.querySelector('input:enabled') ??
      (!submit.hidden ? submit : links.querySelector('button')) ?? close;
    first.focus();
  }

  function show(next, profile) {
    const view = views[next];
    const email = form.elements.email.value;
    mode = next;
    setMenu(false);
    form.reset();
    form.elements.email.value = email;
    form.elements.email.autocomplete = next === 'login' ? 'username' : 'email';
    form.elements.password.autocomplete = next === 'login' ? 'current-password' : 'new-password';
    byId('account-password-label').textContent = next === 'login' ? 'Passwort' : 'Passwort (mindestens 8 Zeichen)';
    form.elements.username.value = profile?.username ?? '';
    form.elements.avatar.value = avatarFor(profile?.avatar_url).id;
    for (const field of fields) field.hidden = !view.fields?.includes(field.dataset.accountField);
    title.textContent = view.title;
    byId('account-description').textContent = view.description;
    submit.hidden = !view.action;
    byId('account-submit-label').textContent = view.action ?? '';
    links.replaceChildren(...(view.links ?? []).map(([action, label]) => actionButton(action, label)));
    setFeedback('');
    updateControls();
    if (!dialog.open) dialog.showModal();
    if (busy) focusOnUnlock = true;
    else focusFirst();
  }

  function showNotice(message, persistent = false) {
    clearTimeout(noticeTimer);
    notice.textContent = message;
    if (message && !persistent) noticeTimer = setTimeout(() => { notice.textContent = ''; }, 6500);
  }

  function renderHeader({ ready, userId, profile, recovering }) {
    guest.hidden = !!userId;
    trigger.hidden = !userId;
    for (const button of guest.querySelectorAll('button')) button.disabled = !ready;
    if (!userId) {
      setMenu(false);
      return;
    }
    const name = profile?.username || (recovering ? 'Passwort zurücksetzen' : 'Spielerprofil');
    byId('account-name').textContent = name;
    byId('account-popover-title').textContent = name;
    byId('account-avatar').src = avatarFor(profile?.avatar_url).src;
    byId('account-profile-action').textContent = recovering ? 'Neues Passwort' :
      profile ? 'Profil bearbeiten' : 'Profil einrichten';
  }

  function dispatch(event) {
    const button = event.target.closest('[data-account-action]');
    if (!button || busy) return;
    const action = button.dataset.accountAction;
    if (action === 'toggle') setMenu(popover.hidden);
    else if (action === 'close') hide();
    else onAction(action);
  }

  bar.addEventListener('click', dispatch);
  dialog.addEventListener('click', event => {
    if (event.target === dialog && !busy) hide();
    else dispatch(event);
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!busy) hide();
  });
  document.addEventListener('click', event => {
    if (!bar.contains(event.target)) setMenu(false);
  });
  bar.addEventListener('focusout', event => {
    if (!bar.contains(event.relatedTarget)) setMenu(false);
  });
  bar.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !popover.hidden) {
      setMenu(false);
      trigger.focus();
    }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (busy || !mode) return;
    const values = new FormData(form);
    const email = values.get('email')?.trim();
    const password = values.get('password');
    const confirmation = values.get('confirmation');
    const username = values.get('username')?.trim();
    if (email !== undefined && (!email || !form.elements.email.validity.valid)) {
      setFeedback('Gib eine gültige E-Mail-Adresse ein.', form.elements.email);
    } else if (mode === 'login' && !password) {
      setFeedback('Gib dein Passwort ein.', form.elements.password);
    } else if (confirmation !== null && [...password].length < PASSWORD_MIN) {
      setFeedback('Wähle ein Passwort mit mindestens 8 Zeichen.', form.elements.password);
    } else if (confirmation !== null && password !== confirmation) {
      setFeedback('Die Passwörter stimmen nicht überein.', form.elements.confirmation);
    } else if (username !== undefined && !isUsername(username)) {
      setFeedback('Verwende 3–20 Buchstaben, Zahlen oder Unterstriche.', form.elements.username);
    } else {
      setFeedback('');
      onSubmit(mode, { email, password, username, avatar: values.get('avatar') ?? DEFAULT_AVATAR.id });
    }
  });

  return {
    show, hide, setFeedback, showNotice, renderHeader, setMenu,
    mode: () => mode,
    setBusy: value => {
      busy = value;
      updateControls();
      if (!busy && focusOnUnlock) {
        focusOnUnlock = false;
        focusFirst();
      }
    }
  };
}
