/**
 * A small in-memory limit for public forms (Ananta Partners apply and refer, 5 Dec 2026): at most `max` tries per
 * `windowMs` for one key (e.g. IP + Partner ID). One container serves the CRM, so memory is enough.
 */
const hits = new Map<string, number[]>();

export function tooMany(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 10_000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return recent.length > max;
}

/** The caller's address as the front door (Caddy) passes it on. */
export const clientIp = (request: Request) => request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
