export const RECOVERY_KEY = 'neon-arcade-password-recovery';

function sessionId(session) {
  try {
    const payload = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    // This unverified claim only restores a dialog. Supabase authorizes requests.
    return JSON.parse(atob(payload)).session_id ?? null;
  } catch {
    return null;
  }
}

function storedRecovery() {
  try {
    return localStorage.getItem(RECOVERY_KEY);
  } catch {
    return null;
  }
}

export function isRecoverySession(session) {
  const id = sessionId(session);
  return !!id && id === storedRecovery();
}

export function createAccountSession(auth, onChange) {
  let current = null;
  let recovery = null;

  function removeRecovery(id) {
    if (recovery === id) recovery = null;
    try {
      if (id && storedRecovery() === id) localStorage.removeItem(RECOVERY_KEY);
    } catch { /* Storage can be disabled. */ }
  }

  function apply(event, session) {
    const id = sessionId(session);
    if (current && !session) removeRecovery(sessionId(current));
    if (event === 'PASSWORD_RECOVERY' && id) {
      recovery = id;
      try { localStorage.setItem(RECOVERY_KEY, id); } catch { /* Keep the dialog active in memory. */ }
    }
    current = session;
    onChange({ userId: session?.user?.id ?? null, recovering: !!id && (id === recovery || id === storedRecovery()) });
  }

  return {
    acceptRedirect: result => apply(result.redirectType === 'recovery' ? 'PASSWORD_RECOVERY' : 'SIGNED_IN', result.session),
    start: () => auth.subscribe((event, session) => {
      // Defer UI work and other Supabase calls until after the SDK notification.
      setTimeout(() => apply(event, session), 0);
    }),
    restore: async () => apply('RESTORE', await auth.session()),
    clearRecovery: () => {
      removeRecovery(sessionId(current));
      apply('RECOVERY_COMPLETE', current);
    },
    syncRecovery: event => {
      if (event.key === RECOVERY_KEY) {
        recovery = null;
        apply('STORAGE', current);
      }
    }
  };
}
