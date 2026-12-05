import { NextResponse, type NextRequest } from 'next/server';
import { BASE_PATH, CRM_BASE, IS_PARTNER_APP, PARTNER_APP_BASE, PEER_URLS } from '@/lib/base-path';
import { isPartnerRoute, toExternal, toInternal } from '@/lib/partners/paths';
import { gateAccess, osFields, osGrant, osSignedIn, osSubject, siteGate, type GateConfig, type GateModule, type OsFields } from '@/lib/site-gate';
import { FIELDS_HEADER, USER_HEADER } from '@/lib/fields';
import { ACCESS_HEADER, cleanAccess, decide, PAGE_HEADER, scopedStoreParam, serializeAccess } from '@/lib/access';
import { OVERVIEW_ACCESS_HEADER } from '@/lib/overview/modules';
import { deskPerson, driversOnly, sessionStillValid } from '@/lib/desk-access';
import { SALES_NAME_HEADER, SALES_ONLY_HEADER, SALES_SESSION_COOKIE, verifySalesSession } from '@/lib/sales-session';
import { STORE_MANAGER_COOKIE, STORE_MANAGER_COOKIE_PATH, STORE_MANAGER_MAX_AGE, STORE_MANAGER_TOKEN } from '@/lib/store-manager-session';

// One password per module on the hub. The hub itself, the sales and store-manager
// logins and the shared APIs open with any of them.
const overview: GateModule = { key: 'overview', label: 'Overview', password: () => process.env.GATE_PASSWORD_OVERVIEW };
const customer: GateModule = { key: 'customer', label: 'Customer Intelligence', password: () => process.env.GATE_PASSWORD_CUSTOMER };
const marketing: GateModule = { key: 'marketing', label: 'Marketing Intelligence', password: () => process.env.GATE_PASSWORD_MARKETING };
// Salespeople and incentives. Its own sign-in, with the Customer Intelligence password until
// GATE_PASSWORD_HR is set (salespeople used to sit inside Customer Intelligence).
const hr: GateModule = { key: 'hr', label: 'HR Intelligence', password: () => process.env.GATE_PASSWORD_HR || process.env.GATE_PASSWORD_CUSTOMER };
// The old in-app vendor pages; same password as the Vendor Intelligence app.
const vendor: GateModule = { key: 'vendor', label: 'Vendor Intelligence', password: () => process.env.GATE_PASSWORD_VENDOR };
// Deepam Partners. Its own sign-in, with the Customer Intelligence password until GATE_PASSWORD_PARTNERS is set.
const partners: GateModule = { key: 'partners', label: 'Ananta Partner Network', password: () => process.env.GATE_PASSWORD_PARTNERS || process.env.GATE_PASSWORD_CUSTOMER };

const under = (pathname: string, ...prefixes: string[]) =>
  prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/**
 * The app route a request is for. The Ananta Partners build (hemparshwa.com/anantapartner) serves the partner routes
 * at clean addresses (lib/partners/paths.ts; next.config.ts rewrites them after this proxy), so access is decided on
 * the route, not the address.
 */
const routeOf = (pathname: string) => (IS_PARTNER_APP ? toInternal(pathname) : pathname);

/** The address the browser used (origin), as the front door passes it on. */
function originOf(req: NextRequest) {
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim() || req.nextUrl.protocol.replace(':', '');
  const host = req.headers.get('x-forwarded-host')?.split(',')[0].trim() || req.headers.get('host') || req.nextUrl.host;
  return `${proto}://${host}`;
}

/**
 * Ananta Partners moved out of the CRM to hemparshwa.com/anantapartner (5 Dec 2026). The CRM sends its old partner
 * addresses there (the public API stays, for forms posted from other sites); the Ananta Partners build sends anything
 * that is not a partner page back to the CRM.
 */
function moved(req: NextRequest): NextResponse | null {
  const { pathname, search } = req.nextUrl;
  if (IS_PARTNER_APP) {
    // The routes' own names (/partners/list, /deepampartner/…) as an address: to the clean one.
    if (under(pathname, '/partners', '/deepampartner') && !under(pathname, '/deepampartner/api')) {
      const to = toExternal(pathname);
      return NextResponse.redirect(`${originOf(req)}${PARTNER_APP_BASE}${to === '/' ? '' : to}${search}`, 308);
    }
    const route = toInternal(pathname);
    if (isPartnerRoute(route) || under(route, '/__gate', '/api')) return null;
    return NextResponse.redirect(`${originOf(req)}${CRM_BASE}${pathname}${search}`, { status: 307, headers: { 'Cache-Control': 'no-store' } });
  }
  if (!under(pathname, '/partners', '/deepampartner') || under(pathname, '/deepampartner/api')) return null;
  const to = toExternal(pathname);
  return NextResponse.redirect(`${originOf(req)}${PARTNER_APP_BASE}${to === '/' ? '' : to}${search}`, 308);
}

const gate: GateConfig = {
  appName: 'Deepam by Ananta',
  modules: [overview, customer, hr, marketing, vendor, partners],
  moduleFor(address) {
    const pathname = routeOf(address);
    // App Runner's health check, and server-to-server routes that carry their own tokens.
    if (under(pathname, '/api/health', '/api/integration', '/api/marketing/sheet-sync/cron', '/api/marketing/google-ads-sync')) return null;
    // Salespeople sign in to their own profiles there instead.
    if (under(pathname, '/sales')) return null;
    // The public exhibition visit form, shared with customers.
    if (under(pathname, '/exhb')) return null;
    // The public Deepam Partner pages: the application, customers' referral links and partners' own dashboards.
    if (under(pathname, '/deepampartner')) return null;
    if (under(pathname, '/flow', '/daily')) return overview;
    if (under(pathname, '/hr')) return hr;
    if (under(pathname, '/crm')) return customer;
    if (under(pathname, '/marketing', '/marketing-team')) return marketing;
    if (under(pathname, '/vendor')) return vendor;
    if (under(pathname, '/partners')) return partners;
    return 'any';
  },
  // The Hemparshwa admin also gets the store-manager workspace. Salesperson desks stay
  // personal: they belong to one employee each.
  adminCookies: () => [{ name: STORE_MANAGER_COOKIE, value: STORE_MANAGER_TOKEN, path: STORE_MANAGER_COOKIE_PATH, maxAge: STORE_MANAGER_MAX_AGE }],
  // Vendor Intelligence, RC Dashboard and WalkTrack: CRM's links to them go through GO_PATH, so an admin arrives signed in.
  // Each peer is its base URL on hemparshwa.com (origin + basePath). OS is not one: CRM links to it with plain links.
  // The old subdomains and their sslip.io twins stay accepted while bookmarks and open tabs still use them.
  basePath: BASE_PATH,
  // One sign-in: someone signed in to Hemparshwa OS gets in with their OS session (site-gate.ts, osSignIn).
  osApp: IS_PARTNER_APP ? 'anantapartner' : 'crm',
  peers: [
    ...Object.values(PEER_URLS),
    ...['vendor', 'rc', 'walktrack'].flatMap((app) => [`https://${app}.hemparshwa.com`, `https://${app}.13-234-229-86.sslip.io`]),
  ],
};

// The sales workspace loads and saves through these, under the salesperson's own login.
const SALES_APIS = ['/api/marketing/dataset', '/api/marketing/calls'];
// Where the calling desk lives. Someone signed in on the sales login sees only this.
const SALES_DESK = '/sales/workspace';

/** The calling desk and what it loads. */
const deskPath = (pathname: string) => under(pathname, '/sales') || SALES_APIS.includes(pathname) || under(pathname, '/api/health');

/**
 * A request from someone signed in to a calling desk. Someone whose only access is the desk (Hemparshwa OS ended
 * their OS sign-in when it sent them here) may open the desk and what it loads, and nothing else, even when the
 * browser also holds a module password. Someone who opened the desk from a module card still has their OS sign-in:
 * every other page is theirs as Module Access says (owner, 4 Dec 2026: "remove older rules").
 */
async function salesLock(req: NextRequest) {
  const session = await verifySalesSession(req.cookies.get(SALES_SESSION_COOKIE)?.value);
  if (!session) return null;
  const { pathname } = req.nextUrl;
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim() || req.nextUrl.protocol.replace(':', '');
  const host = req.headers.get('x-forwarded-host')?.split(',')[0].trim() || req.headers.get('host') || req.nextUrl.host;
  // An absolute redirect loses Next's basePath, so it is added here.
  const desk = `${proto}://${host}${BASE_PATH}${SALES_DESK}`;
  // The desk was taken away in Auth Control (Hemparshwa OS): sign them out of it and back to OS sign-in.
  if (!(await sessionStillValid(session))) {
    const res = under(pathname, '/api') || under(pathname, '/sales/api')
      ? NextResponse.json({ error: 'Your calling desk access has been removed.' }, { status: 401 })
      : NextResponse.redirect(desk, { status: 303, headers: { 'Cache-Control': 'no-store' } });
    // Same path the cookie was set with (salesperson-auth.ts), or the browser keeps it.
    res.cookies.set(SALES_SESSION_COOKIE, '', { path: BASE_PATH, maxAge: 0 });
    return res;
  }
  // A driver caller's desk loads only /sales/api/drivers; the lead APIs are for salespeople.
  if (under(pathname, '/sales') || (SALES_APIS.includes(pathname) && !driversOnly(session)) || under(pathname, '/api/health')) return null;
  if (!deskPath(pathname) && (await osSignedIn(req, gate))) return null;
  if (under(pathname, '/api')) return NextResponse.json({ error: 'The calling desk login opens the calling desk only.' }, { status: 403 });
  return NextResponse.redirect(desk, { status: 303, headers: { 'Cache-Control': 'no-store' } });
}

/**
 * Lets a request through for someone limited by their OS access (phase 3c; lib/access.ts): refused with 403 when they
 * may not do it, otherwise passed on with ACCESS_HEADER, and for the by-location lists (/crm, /daily, the customer
 * export) with `?store=` narrowed to their stores. `grant` null: not limited, passed on unchanged.
 */
function admit(req: NextRequest, headers: Headers, grant: unknown | null, fields: OsFields = {}, sub: string | null = null) {
  // Data visibility (OS phase D): the fields that are not Visible, for the pages and routes (lib/fields.ts),
  // and who the person is (their own performance, the call log).
  if (Object.keys(fields).length) headers.set(FIELDS_HEADER, JSON.stringify(fields));
  if (sub) headers.set(USER_HEADER, sub);
  if (grant === null || grant === undefined) return NextResponse.next({ request: { headers } });
  const access = cleanAccess(grant) ?? {};
  headers.set(ACCESS_HEADER, serializeAccess(access));
  const pathname = routeOf(req.nextUrl.pathname);
  const decision = decide(access, pathname, req.method, req.nextUrl.searchParams.get('module'));
  if (!decision.ok) {
    const page = (req.method === 'GET' || req.method === 'HEAD') && !under(pathname, '/api') && !req.headers.get('rsc');
    // A page of a module they have other pages of (its first page, a section): to the first page they may open.
    if (page && decision.redirect) {
      // Absolute, on the address the browser used, with the basePath (as salesLock does).
      const proto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim() || req.nextUrl.protocol.replace(':', '');
      const host = req.headers.get('x-forwarded-host')?.split(',')[0].trim() || req.headers.get('host') || req.nextUrl.host;
      return NextResponse.redirect(`${proto}://${host}${BASE_PATH}${decision.redirect}`, { status: 307, headers: { 'Cache-Control': 'no-store' } });
    }
    return page
      ? new NextResponse(`<!doctype html><meta charset="utf-8"><title>No access</title><p style="font:15px system-ui;padding:32px">${decision.message}</p>`, { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
      : NextResponse.json({ error: decision.message }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  if (decision.page) headers.set(PAGE_HEADER, decision.page);
  if (decision.scopeStore) {
    const picked = req.nextUrl.searchParams.getAll('store').join(',') || null;
    const store = scopedStoreParam(access, pathname, picked);
    if (store !== picked) {
      const url = req.nextUrl.clone();
      url.searchParams.delete('store');
      if (store) url.searchParams.set('store', store);
      return NextResponse.rewrite(url, { request: { headers } });
    }
  }
  return NextResponse.next({ request: { headers } });
}

export default async function proxy(req: NextRequest) {
  // Only this proxy may say a request came in on a salesperson login alone; a header the browser sent is dropped.
  const headers = new Headers(req.headers);
  headers.delete(SALES_ONLY_HEADER);
  headers.delete(SALES_NAME_HEADER);
  headers.delete(OVERVIEW_ACCESS_HEADER);
  // Likewise what someone signed in from their OS session may do: only admit() sets it.
  headers.delete(ACCESS_HEADER);
  headers.delete(PAGE_HEADER);
  headers.delete(FIELDS_HEADER);
  headers.delete(USER_HEADER);
  const pass = () => NextResponse.next({ request: { headers } });
  const away = moved(req);
  if (away) return away;
  const locked = await salesLock(req);
  if (locked) return locked;
  // Someone on a calling-desk login is not signed in from their OS session: the desk keeps working exactly as before
  // (the APIs it loads stay limited to that person).
  const onDesk = !!(await verifySalesSession(req.cookies.get(SALES_SESSION_COOKIE)?.value)) && deskPath(req.nextUrl.pathname);
  const gated = await siteGate(req, gate, { next: (grant, fields, sub) => admit(req, headers, grant, fields, sub), os: !onDesk });
  if (!gated) {
    // The Overview shows a module's figures only to someone signed in to that module.
    if (under(req.nextUrl.pathname, '/flow')) headers.set(OVERVIEW_ACCESS_HEADER, (await gateAccess(req, gate)).join(','));
    return admit(req, headers, await osGrant(req, gate), await osFields(req, gate), await osSubject(req, gate));
  }
  if (SALES_APIS.includes(req.nextUrl.pathname)) {
    const person = deskPerson(await verifySalesSession(req.cookies.get(SALES_SESSION_COOKIE)?.value));
    if (person && !person.driversOnly) {
      // Signed in only as a salesperson (not as an admin): the APIs limit what they return to this person.
      headers.set(SALES_ONLY_HEADER, person.employeeNumber);
      headers.set(SALES_NAME_HEADER, encodeURIComponent(person.name));
      return pass();
    }
  }
  return gated;
}

export const config = {
  matcher: [
    // The app's own root (the bare basePath): under a basePath the pattern below needs a trailing slash, so without
    // this entry /deepambyananta itself would skip the gate.
    '/',
    // Everything except Next internals and static files.
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
};
