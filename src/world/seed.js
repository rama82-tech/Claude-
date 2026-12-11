export const DEFAULT_SEED = 1337;

/** Reads ?seed=<integer> from a query string; anything else gives DEFAULT_SEED. */
export function parseSeed(search) {
  const raw = new URLSearchParams(search).get('seed');
  if (raw === null || !/^-?\d{1,9}$/.test(raw)) return DEFAULT_SEED;
  return Number.parseInt(raw, 10);
}
