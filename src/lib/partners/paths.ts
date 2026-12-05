/**
 * Ananta Partners' own addresses (owner, 5 Dec 2026: "take ananta partners out of deepam, it should be
 * hemparshwa.com/anantapartner"). The pages still live in src/app/partners (admin) and src/app/deepampartner
 * (public); the Ananta Partners build (BASE_PATH /anantapartner) serves them at clean addresses:
 *
 *   /                      → /partners                      Overview
 *   /list, /referrals, …   → /partners/list, …              the admin sections
 *   /APR-00001[/…]         → /partners/APR-00001[/…]        a partner's page (also DPR- and numeric ids)
 *   /join[/…]              → /deepampartner[/…]             the public application (and its API, thank-you page)
 *   /refer/APR-00001[/…]   → /deepampartner/APR-00001[/…]   a partner's referral link
 *   /dashboard/<token>     → /deepampartner/dashboard/<token>
 *
 * next.config.ts routes by PARTNER_REWRITES; the proxy decides access on toInternal() of the address, and the CRM
 * build sends its old /partners and /deepampartner addresses here with toExternal(). Imported by next.config.ts:
 * relative imports only.
 */

export const PARTNER_SECTIONS = ['list', 'referrals', 'controls', 'settlements', 'payouts', 'programs', 'rules'] as const;
const SECTION = PARTNER_SECTIONS.join('|');
/** A partner key in an address: APR-/DPR- Partner ID (any case) or the row id. */
const KEY_RE = /^(?:[Aa][Pp][Rr]-\d+|[Dd][Pp][Rr]-\d+|\d+)$/;
const KEY_PATTERN = '[Aa][Pp][Rr]-\\d+|[Dd][Pp][Rr]-\\d+|\\d+';

/** next.config.ts rewrites (beforeFiles) for the Ananta Partners build. */
export const PARTNER_REWRITES = [
  { source: '/', destination: '/partners' },
  { source: `/:section(${SECTION})`, destination: '/partners/:section' },
  { source: `/:section(${SECTION})/:rest*`, destination: '/partners/:section/:rest*' },
  { source: `/:key(${KEY_PATTERN})`, destination: '/partners/:key' },
  { source: `/:key(${KEY_PATTERN})/:rest*`, destination: '/partners/:key/:rest*' },
  { source: '/join', destination: '/deepampartner' },
  { source: '/join/:rest*', destination: '/deepampartner/:rest*' },
  { source: '/refer/:key', destination: '/deepampartner/:key' },
  { source: '/refer/:key/:rest*', destination: '/deepampartner/:key/:rest*' },
  { source: '/dashboard/:rest*', destination: '/deepampartner/dashboard/:rest*' },
];

const split = (path: string) => path.split('/').filter(Boolean);

/** The app route an Ananta Partners address is served by ('/list' → '/partners/list'); other paths unchanged. */
export function toInternal(path: string): string {
  const [first, ...rest] = split(path);
  const tail = rest.length ? `/${rest.join('/')}` : '';
  if (first === undefined) return '/partners';
  if ((PARTNER_SECTIONS as readonly string[]).includes(first) || KEY_RE.test(first)) return `/partners/${first}${tail}`;
  if (first === 'join') return `/deepampartner${tail}`;
  if (first === 'refer' && rest.length) return `/deepampartner${tail}`;
  if (first === 'dashboard') return `/deepampartner/dashboard${tail}`;
  return path;
}

/** The Ananta Partners address of an app route ('/partners/list' → '/list'), or null when it is not one of them. */
export function toExternal(path: string): string | null {
  const [first, second, ...rest] = split(path);
  const tail = (parts: string[]) => (parts.length ? `/${parts.join('/')}` : '');
  if (first === 'partners') return second === undefined ? '/' : `/${second}${tail(rest)}`;
  if (first !== 'deepampartner') return null;
  if (second === undefined || second === 'thank-you' || second === 'api') return `/join${tail(second ? [second, ...rest] : [])}`;
  if (second === 'dashboard') return `/dashboard${tail(rest)}`;
  return `/refer/${second}${tail(rest)}`;
}

/** Whether an app route belongs to Ananta Partners (served by its build). */
export const isPartnerRoute = (internal: string) => toExternal(internal) !== null;
