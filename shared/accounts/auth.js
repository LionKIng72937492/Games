import { HUB_URL } from './client.js';

async function checked(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

export function accountAuth(auth) {
  return {
    subscribe: listener => auth.onAuthStateChange(listener),
    session: async () => (await checked(auth.getSession())).session,
    register: (email, password) => checked(auth.signUp({
      email, password, options: { emailRedirectTo: HUB_URL }
    })),
    login: (email, password) => checked(auth.signInWithPassword({ email, password })),
    resend: email => checked(auth.resend({
      email, type: 'signup', options: { emailRedirectTo: HUB_URL }
    })),
    requestReset: email => checked(auth.resetPasswordForEmail(email, { redirectTo: HUB_URL })),
    resetPassword: password => checked(auth.updateUser({ password })),
    logout: () => checked(auth.signOut({ scope: 'local' })),
    finishRedirect: async () => {
      const url = new URL(window.location.href);
      const fragment = new URLSearchParams(url.hash.slice(1));
      const code = url.searchParams.get('code');
      const flowId = url.searchParams.get('sb_flow_id');
      const errorCode = url.searchParams.get('error_code') ?? fragment.get('error_code');
      const isCallback = ['code', 'error', 'error_code', 'error_description', 'access_token', 'refresh_token']
        .some(key => url.searchParams.has(key) || fragment.has(key));
      if (!isCallback) return null;

      // Consume the callback once and keep its parameters out of history.
      for (const key of ['code', 'sb_flow_id', 'error', 'error_code', 'error_description',
        'access_token', 'refresh_token', 'expires_at', 'expires_in', 'token_type', 'type']) {
        url.searchParams.delete(key);
      }
      url.hash = '';
      window.history.replaceState(window.history.state, '', url);

      if (!code) throw { code: errorCode === 'otp_expired' ? errorCode : 'account_email_link' };
      return await checked(auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined));
    }
  };
}

const messages = {
  invalid_credentials: 'E-Mail-Adresse oder Passwort stimmt nicht.',
  email_not_confirmed: 'Bestätige zuerst deine E-Mail-Adresse.',
  email_address_invalid: 'Gib eine gültige E-Mail-Adresse ein.',
  validation_failed: 'Überprüfe deine Eingaben und versuche es erneut.',
  email_address_not_authorized: 'Der E-Mail-Dienst dieses Hubs kann derzeit nur Testadressen im Supabase-Team erreichen.',
  over_email_send_rate_limit: 'Das Versandlimit ist erreicht. Versuche es später erneut.',
  over_request_rate_limit: 'Zu viele Anfragen. Warte kurz und versuche es erneut.',
  signup_disabled: 'Registrierungen sind derzeit deaktiviert.',
  weak_password: 'Dieses Passwort erfüllt die Sicherheitsanforderungen nicht. Wähle ein anderes.',
  same_password: 'Wähle ein Passwort, das sich von deinem bisherigen unterscheidet.',
  otp_expired: 'Dieser E-Mail-Link ist abgelaufen. Fordere einen neuen an.',
  reauthentication_needed: 'Die Sicherheitsprüfung ist abgelaufen. Fordere einen neuen Link zum Zurücksetzen an.',
  refresh_token_not_found: 'Deine Sitzung ist abgelaufen. Melde dich erneut an.',
  refresh_token_already_used: 'Deine Sitzung ist abgelaufen. Melde dich erneut an.',
  session_not_found: 'Deine Sitzung ist abgelaufen. Melde dich erneut an.',
  session_expired: 'Deine Sitzung ist abgelaufen. Melde dich erneut an.'
};

export function accountError(error, fallback, online = navigator.onLine) {
  if (!online) return 'Du bist offline. Prüfe deine Internetverbindung und versuche es erneut.';
  if (error?.status === 0 || ['AuthRetryableFetchError', 'AbortError', 'TypeError'].includes(error?.name)) {
    return 'Der Kontodienst ist gerade nicht erreichbar. Versuche es in Kürze erneut.';
  }
  return Object.hasOwn(messages, error?.code) ? messages[error.code] : fallback;
}
