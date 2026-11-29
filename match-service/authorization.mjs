import { CHANNEL, UUID } from '../shared/cellwars/protocol.js';
import { PROJECT_URL, PUBLISHABLE_KEY } from '../shared/accounts/settings.js';

export function readUpgrade(headers, url, origins) {
  const id = /^\/match\/([^/]+)$/.exec(url.pathname)?.[1];
  const protocols = (headers.get('sec-websocket-protocol') ?? '').split(',').map(item => item.trim());
  const token = protocols.find(item => item.startsWith('jwt.'))?.slice(4);
  const allowed = (origins ?? '').split(',').map(item => item.trim()).filter(Boolean);
  if (headers.get('upgrade')?.toLowerCase() !== 'websocket' || !id || !UUID.test(id) ||
      !allowed.includes(headers.get('origin')) || !protocols.includes(CHANNEL) || !token ||
      token.length > 6000 || !/^[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+$/i.test(token)) return null;
  return { id, token };
}

export function matchAuthorizer({ SUPABASE_URL = PROJECT_URL, SUPABASE_PUBLISHABLE_KEY = PUBLISHABLE_KEY }) {
  return async (id, token) => {
    try {
      const response = await fetch(new URL('/rest/v1/rpc/arcade_cellwars_match_access', SUPABASE_URL), {
        method: 'POST', signal: AbortSignal.timeout(3000), cache: 'no-store',
        headers: { apikey: SUPABASE_PUBLISHABLE_KEY, authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({ p_match: id })
      });
      if (!response.ok) return null;
      const data = await response.json();
      if (data?.code !== 'ok' || data.id !== id || !Array.isArray(data.roster) || data.roster.length > 8 ||
          !data.roster.some(person => person.id === data.player) || !Number.isFinite(data.starts_at_ms) ||
          !Number.isFinite(data.ends_at_ms) || data.ends_at_ms <= data.starts_at_ms ||
          !Number.isInteger(data.bots) || data.bots < 0 || data.bots > 20 ||
          !['easy', 'normal', 'hard', 'ultra'].includes(data.difficulty)) return null;
      return data;
    } catch {
      return null;
    }
  };
}
