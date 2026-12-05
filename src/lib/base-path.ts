/**
 * Where the CRM lives on https://hemparshwa.com (Hemparshwa brand URLs, phase 2): every page and API is under this
 * prefix. next.config.ts sets it as Next's basePath, so <Link>, router.push, redirect() and next/navigation add it
 * themselves. Anything Next does not prefix (fetch, plain <a> and <form action>, next/image src, cookie paths,
 * absolute URLs built from the request) goes through `withBase` or BASE_PATH.
 */
/**
 * The same code is built twice (5 Dec 2026): the CRM at /deepambyananta, and Ananta Partners on its own at
 * /anantapartner (build with NEXT_PUBLIC_APP_BASE_PATH=/anantapartner; lib/partners/paths.ts).
 */
export const PARTNER_APP_BASE = '/anantapartner';
export const CRM_BASE = '/deepambyananta';
export const BASE_PATH = process.env.NEXT_PUBLIC_APP_BASE_PATH === PARTNER_APP_BASE ? PARTNER_APP_BASE : CRM_BASE;
/** This build is Ananta Partners (hemparshwa.com/anantapartner), not the CRM. */
export const IS_PARTNER_APP = BASE_PATH === PARTNER_APP_BASE;

/** An app path ('/api/x') as the browser must request it ('/deepambyananta/api/x'). */
export const withBase = (path: string) => `${BASE_PATH}${path}`;

/** The one public host every Deepam app now shares. */
export const PUBLIC_ORIGIN = 'https://hemparshwa.com';

/** Hemparshwa OS has no basePath: it is the root of hemparshwa.com (its base URL for passes is PUBLIC_ORIGIN). */
export const HEMPARSHWA_OS_URL = `${PUBLIC_ORIGIN}/`;
/** OS sign-in. Bare "/" shows the public website to anyone without an OS session, so sign-in redirects go here. */
export const HEMPARSHWA_OS_SIGNIN_URL = `${PUBLIC_ORIGIN}/signin`;

/** Base URLs (origin + basePath, no trailing slash) of the other Deepam apps CRM opens through GO_PATH. */
export const PEER_URLS = {
  vendor: `${PUBLIC_ORIGIN}/deepambyananta/vendorintelligence`,
  walktrack: `${PUBLIC_ORIGIN}/deepambyananta/storeperformance`,
  rc: `${PUBLIC_ORIGIN}/deepambyananta/driverrc`,
} as const;

/** The gate's GO_PATH link (an app path: give it to redirect()/next/link, or withBase for a plain <a>). */
export const goTo = (absoluteUrl: string) => `/__gate/go?to=${encodeURIComponent(absoluteUrl)}`;

/** Plain-<a> href that opens a peer app (optionally at `path` inside it), signed in for an admin. */
export const peerHref = (peer: keyof typeof PEER_URLS, path = '') => withBase(goTo(`${PEER_URLS[peer]}${path}`));
