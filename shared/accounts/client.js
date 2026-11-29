import { PROJECT_URL, PUBLISHABLE_KEY } from './settings.js';
export const ACCOUNT_STORAGE_KEY = 'sb-tmfjoqoghivomicmbjlx-auth-token';
let client;
let sdkLoading;

// The module is two directories below the hub, including on /Games/ on Pages.
export const HUB_URL = new URL('../../', import.meta.url).href;

async function timelyFetch(input, options) {
  const controller = new AbortController();
  const signal = options?.signal;
  const abort = () => controller.abort(signal.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });

  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const keepalive = String(input).endsWith('/rpc/arcade_social_leave');
    return await fetch(input, { ...options, signal: controller.signal, keepalive });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export function getAccountClient() {
  client ??= globalThis.supabase.createClient(PROJECT_URL, PUBLISHABLE_KEY, {
    auth: {
      storageKey: ACCOUNT_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      flowType: 'pkce'
    },
    global: { fetch: timelyFetch }
  });
  return client;
}

export async function loadAccountClient() {
  if (!globalThis.supabase) {
    sdkLoading ??= new Promise((resolve, reject) => {
      const source = document.createElement('script');
      source.src = new URL('./vendor/supabase-2.119.2.js', import.meta.url).href;
      source.addEventListener('load', resolve, { once: true });
      source.addEventListener('error', reject, { once: true });
      document.head.append(source);
    }).catch(error => { sdkLoading = null; throw error; });
    await sdkLoading;
  }
  return getAccountClient();
}
