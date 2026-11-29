// Set this to the deployed WSS origin before publishing online play.
export const PUBLIC_MATCH_ORIGIN = '';

export function matchOrigin(page = window.location) {
  if (page.hostname === '127.0.0.1' || page.hostname === 'localhost') return 'ws://127.0.0.1:8790';
  if (!PUBLIC_MATCH_ORIGIN) return null;
  try {
    const url = new URL(PUBLIC_MATCH_ORIGIN);
    return url.protocol === 'wss:' && !url.username && !url.password ? url.origin : null;
  } catch { return null; }
}
