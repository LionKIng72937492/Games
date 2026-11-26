export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrap = (value, span) => ((value % span) + span) % span;

export function hash(text) {
  let result = 2166136261;
  for (const char of String(text)) result = Math.imul(result ^ char.codePointAt(0), 16777619);
  return result >>> 0;
}
export function random(seed, x, y = 0) {
  let value = seed ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
}
export function noise(seed, x, y = 0) {
  const ax = Math.floor(x), ay = Math.floor(y);
  const u = x - ax, v = y - ay;
  const sx = u * u * (3 - 2 * u), sy = v * v * (3 - 2 * v);
  return lerp(lerp(random(seed, ax, ay), random(seed, ax + 1, ay), sx),
    lerp(random(seed, ax, ay + 1), random(seed, ax + 1, ay + 1), sx), sy);
}
