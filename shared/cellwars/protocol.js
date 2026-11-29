export const CHANNEL = 'arcade-cellwars.v1';
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const INPUT_INTERVAL_MS = 125;
export const SNAPSHOT_INTERVAL_MS = 100;
export const RECONNECT_MS = 25_000;

export function decodeInput(value, match, lastSeq) {
  if (typeof value !== 'string' || value.length > 240) return null;
  let packet;
  try { packet = JSON.parse(value); } catch { return null; }
  if (!Array.isArray(packet) || packet.length !== 6) return null;
  const [type, id, seq, x, y, flags] = packet;
  if (type !== 'input' || id !== match || !Number.isSafeInteger(seq) || seq <= lastSeq ||
      !Number.isInteger(x) || !Number.isInteger(y) || Math.abs(x) > 1000 || Math.abs(y) > 1000 ||
      !Number.isInteger(flags) || flags < 0 || flags > 3) return null;
  const length = Math.max(1, Math.hypot(x, y));
  return { seq, direction: x || y ? { x: x / length, y: y / length } : null, flags };
}
