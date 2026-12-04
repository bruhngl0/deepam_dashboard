/**
 * Password gate in front of the whole app, run from the proxy. Every page and API
 * route needs the password of the module it belongs to. The sign-in form lives at
 * GATE_PATH and is served by the gate itself, so no page code is involved.
 *
 * Passwords come from environment variables, read through each module's `password`
 * function (static `process.env.X` references, which edge middleware needs). In
 * production a module with no password stays locked; in development it is open.
 *
 * The Hemparshwa OS admin skips every password: Hemparshwa's /go link sends them to
 * ADMIN_PASS_PATH with a pass signed with ADMIN_SSO_SECRET (shared with Hemparshwa),
 * valid for one minute and for this app's origin only. A good pass sets the cookie of
 * every module, plus the app's own admin or staff logins (`adminCookies`), and keeps a signed admin
 * session (30 days, renewed on use) so those logins are renewed before they lapse and the admin
 * never sees a password here. GO_PATH sends a signed-in admin on to another Deepam app with a
 * fresh pass, so moving between the apps needs no password either.
 *
 * Since the apps share one host (https://hemparshwa.com, each under its own Next basePath, `cfg.basePath`), an app is
 * identified by its base URL = public origin + basePath (CRM https://hemparshwa.com/deepambyananta). A pass's `aud` is
 * that base URL (the bare origin is still accepted, for passes from apps not yet updated); every path this file takes
 * or builds (`next`, GATE_PATH, ...) is inside the app, without the basePath, which is added only to what the browser
 * sees (Location headers, the form's action) and to cookie paths, so apps on the same host keep their cookies apart.
 *
 * One sign-in (phase 3a): someone signed in to Hemparshwa OS carries its `hos-session` cookie (path "/", so every app on
 * the host gets it). A request that passes no password here, but has that cookie, is checked with OS
 * (POST {HEMPARSHWA_URL}/api/integration/session, bearer HEMPARSHWA_INTEGRATION_TOKEN, `cfg.osApp`); OS answers with
 * what the one-minute passes would carry (admin, mods, logins). When that covers the path, the same cookies a pass
 * sets are minted, but for OS_GRANT_SECONDS only, so a change in Auth Control or an OS sign-out lands within minutes.
 * Answers are kept in memory for a minute per token. Without the token env, or with OS unreachable, nothing changes.
 * The module passwords stay as a backup.
 *
 * What they may do (phase 3c): when OS's answer carries `access` (per tree path, the allowed actions and locations) and
 * the person is not an admin, the module cookies minted for them are not the password's token but `os.<signed claims>`
 * (module, grant id, expiry; HMAC under a key derived from HEMPARSHWA_INTEGRATION_TOKEN), and OS_GRANT_COOKIE holds the
 * signed `access` with the same grant id. Such a cookie lets the person in only while OS_GRANT_COOKIE is there and
 * matches, so deleting the access cookie, or stretching a cookie's lifetime in the browser, signs them out instead of
 * lifting their limits. `osGrant` tells the app whether a request is limited, and how (null: not limited). Someone signed
 * in with a password or as an admin is never limited; an older OS without `access` mints exactly what it did before.
 *
 * Data visibility (Auth Control phase D): OS's answer also carries `fields` (field key → visible | masked | hidden).
 * For a limited person the keys that are not Visible ride in OS_GRANT_COOKIE beside `access` (`f`, only when there are
 * any); `osFields` reads them back ({} for everyone else: a key not there is Visible).
 *
 * The same file is copied into CRM, Vendor Intelligence, RC Dashboard and WalkTrack;
 * keep the copies identical.
 */

import { NextResponse, type NextRequest } from 'next/server';

export type GateModule = { key: string; label: string; password: () => string | undefined };

/** A cookie for one of the app's own logins. `path` is a browser path (with the basePath); it defaults to the basePath, or '/'. */
export type GateCookie = { name: string; value: string; path?: string; maxAge: number };

export type GateConfig = {
  /** Name on the sign-in form when any module's password will do. */
  appName: string;
  modules: GateModule[];
  /** A module, 'any' (any module's password works) or null (open, e.g. health and server-to-server routes). */
  moduleFor: (pathname: string) => GateModule | 'any' | null;
  /** The app's own logins (admin, staff, store counters) to sign the Hemparshwa admin in to as well. */
  adminCookies?: () => GateCookie[] | Promise<GateCookie[]>;
  /** The app's own logins for someone OS lets in to some modules only: OS's `logins` say which. */
  moduleCookies?: (logins: string[]) => GateCookie[] | Promise<GateCookie[]>;
  /** This app's name in OS's session check ('crm', 'vendor', ...); without it the OS session is not consulted. */
  osApp?: string;
  /**
   * Base URLs (origin + basePath, no trailing slash) of the other Deepam apps this one links to through GO_PATH. A bare
   * origin is a peer with no basePath (Hemparshwa OS, or an app still on its own subdomain).
   */
  peers?: string[];
  /** This app's Next basePath ('' or e.g. '/deepambyananta'): Next strips it from req.nextUrl.pathname, so it is added back here. */
  basePath?: string;
};

export const GATE_PATH = '/__gate';
export const ADMIN_PASS_PATH = '/__gate/admin';
/** Opens another Deepam app, signed in for an admin (see goToPeer). */
export const GO_PATH = '/__gate/go';
const MAX_AGE = 60 * 60 * 12;
// The admin session: renewed on use, so it ends only after 30 days without opening the app.
const ADMIN_COOKIE = 'gate_admin';
const ADMIN_MAX_AGE = 60 * 60 * 24 * 30;
// Marks the app's logins as recently renewed for the admin; when it lapses they are renewed again.
const FRESH_COOKIE = 'gate_admin_fresh';
const FRESH_MAX_AGE = 60 * 60;
const PASS_SECONDS = 60;
/** Everything minted from an OS session lives this long at most. */
export const OS_GRANT_SECONDS = 10 * 60;
/** Hemparshwa OS's session cookie (set by OS on path "/"). */
export const OS_SESSION_COOKIE = 'hos-session';
/** The signed `access` of a person signed in from their OS session (see the header). */
export const OS_GRANT_COOKIE = 'gate_os';
/** Starts a module cookie minted from an OS session with `access`. */
const OS_MARK = 'os.';
const encoder = new TextEncoder();

async function sha256(text: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

// Compares digests, so the time taken says nothing about the secret.
async function same(a: string, b: string) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

const cookieName = (m: GateModule) => `gate_${m.key}`;
const tokenFor = async (m: GateModule, password: string) => hex(await sha256(`site-gate:${m.key}:${password}`));

/** undefined: open (development without a password); null: locked. */
function passwordOf(m: GateModule): string | null | undefined {
  const value = m.password();
  if (value) return value;
  return process.env.NODE_ENV === 'production' ? null : undefined;
}

async function signedIn(req: NextRequest, m: GateModule) {
  const password = passwordOf(m);
  if (password === undefined) return true;
  if (password === null) return false;
  const cookie = req.cookies.get(cookieName(m))?.value;
  if (cookie?.startsWith(OS_MARK)) return osModuleValid(req, m, cookie);
  return !!cookie && (await same(cookie, await tokenFor(m, password)));
}

/** Signed in to `m` with its password (or open in development), not from an OS session. */
async function passwordSignedIn(req: NextRequest, m: GateModule) {
  const password = passwordOf(m);
  if (password === undefined) return true;
  const cookie = req.cookies.get(cookieName(m))?.value;
  return !!password && !!cookie && !cookie.startsWith(OS_MARK) && (await same(cookie, await tokenFor(m, password)));
}

// Only same-site paths, so the form cannot be used to bounce people elsewhere.
const safeNext = (next: unknown) =>
  typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/';

// Proxy redirects must be absolute. Behind App Runner the request reaches Next over
// plain HTTP on an internal address, so the public origin comes from the forwarded headers.
function publicOrigin(req: NextRequest) {
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0].trim() || req.nextUrl.protocol.replace(':', '');
  const host = req.headers.get('x-forwarded-host')?.split(',')[0].trim() || req.headers.get('host') || req.nextUrl.host;
  return `${proto}://${host}`;
}

const basePathOf = (cfg: GateConfig) => (cfg.basePath ?? '').replace(/\/+$/, '');

/** This app's identity on the shared host: the public origin plus its basePath. */
const baseUrl = (req: NextRequest, cfg: GateConfig) => `${publicOrigin(req)}${basePathOf(cfg)}`;

/** `path` is inside the app (no basePath); the Location gets the basePath, which an absolute redirect would lose. */
function redirect(req: NextRequest, cfg: GateConfig, path: string, headers: Record<string, string> = {}) {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: new URL(`${basePathOf(cfg)}${path}`, publicOrigin(req)).toString(), 'Cache-Control': 'no-store', ...headers },
  });
}

function setCookie(cfg: GateConfig, c: GateCookie) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${c.name}=${c.value}; Path=${c.path ?? (basePathOf(cfg) || '/')}; Max-Age=${c.maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function form(cfg: GateConfig, key: string, next: string, failed: boolean) {
  const chosen = cfg.modules.find((m) => m.key === key);
  const title = chosen ? chosen.label : cfg.appName;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · Sign in</title><meta name="robots" content="noindex">
<style>
:root{--bg:#f6f6f4;--card:#fff;--ink:#1b1b1a;--ink2:#5d5d58;--line:#dedcd6;--accent:#4b5bd6;--bad:#b3261e}
@media (prefers-color-scheme:dark){:root{--bg:#141413;--card:#1e1e1c;--ink:#efeee9;--ink2:#a4a39c;--line:#34332f;--accent:#8794ff;--bad:#ff8a80}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,sans-serif;padding:16px}
form{width:100%;max-width:22rem;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:28px}
h1{margin:0 0 4px;font-size:20px;font-weight:600}p{margin:0 0 20px;color:var(--ink2);font-size:14px}
label{display:block;font-size:13px;font-weight:500;margin-bottom:6px}
input{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:transparent;color:inherit;font:inherit}
input:focus{outline:2px solid var(--accent);outline-offset:1px}
button{margin-top:16px;width:100%;padding:10px;border:0;border-radius:10px;background:var(--accent);color:#fff;font:inherit;font-weight:600;cursor:pointer}
.err{color:var(--bad);font-size:13px;margin:10px 0 0}
</style></head><body>
<form method="post" action="${escape(basePathOf(cfg) + GATE_PATH)}">
<h1>${escape(title)}</h1><p>Enter the password to continue.</p>
<input type="hidden" name="m" value="${escape(chosen ? chosen.key : 'any')}">
<input type="hidden" name="next" value="${escape(next)}">
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
${failed ? '<p class="err" role="alert">That password is not right.</p>' : ''}
<button type="submit">Continue</button>
</form></body></html>`;
  return new NextResponse(html, {
    status: failed ? 401 : 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}

async function signIn(req: NextRequest, cfg: GateConfig) {
  let data: FormData;
  try {
    data = await req.formData();
  } catch {
    return redirect(req, cfg, GATE_PATH);
  }
  const key = String(data.get('m') ?? '');
  const next = safeNext(data.get('next'));
  const given = String(data.get('password') ?? '');
  const candidates = key === 'any' ? cfg.modules : cfg.modules.filter((m) => m.key === key);

  for (const m of candidates) {
    const password = passwordOf(m);
    if (!password || !given || !(await same(given, password))) continue;
    return redirect(req, cfg, next, { 'Set-Cookie': setCookie(cfg, { name: cookieName(m), value: await tokenFor(m, password), maxAge: MAX_AGE }) });
  }
  // Slows down guessing.
  await new Promise((resolve) => setTimeout(resolve, 600));
  return form(cfg, key, next, true);
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return base64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(data))));
}

const fromBase64url = (text: string) => {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  return new TextDecoder().decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)));
};
const ssoSecret = () => {
  const secret = process.env.ADMIN_SSO_SECRET;
  return secret && secret.length >= 32 ? secret : null;
};

/** `os`: an admin session minted from an OS session (short, never renewed here, no onward passes). */
type AdminClaims = { sub: string; name: string; role: 'admin'; aud?: string; exp: number; os?: boolean };

/** `<base64url JSON>.<base64url HMAC-SHA256 of the first part>` under ADMIN_SSO_SECRET; null when forged, expired or not an admin. */
async function readSigned(token: string | null | undefined): Promise<AdminClaims | null> {
  const secret = ssoSecret();
  if (!secret || !token) return null;
  const [body, signature] = token.split('.');
  if (!body || !signature || !(await same(signature, await hmac(secret, body)))) return null;
  try {
    const claims = JSON.parse(fromBase64url(body));
    return claims.role === 'admin' && Number(claims.exp) * 1000 > Date.now() ? { ...claims, sub: String(claims.sub ?? ''), name: String(claims.name ?? '') } : null;
  } catch {
    return null;
  }
}

async function signed(claims: AdminClaims) {
  const body = base64url(encoder.encode(JSON.stringify(claims)));
  return `${body}.${await hmac(ssoSecret()!, body)}`;
}

// ── Cookies minted from an OS session with `access` (phase 3c) ──
type OsModuleClaims = { m: string; g: string; exp: number };
type OsGrantClaims = { g: string; sub: string; exp: number; a: unknown; f?: unknown };

/** The key for OS-minted cookies: derived from the integration token (always set when OS sign-in works). */
const osKey = () => {
  const token = process.env.HEMPARSHWA_INTEGRATION_TOKEN;
  return token ? `site-gate-os:${token}` : null;
};

async function osSigned(claims: object) {
  const body = base64url(encoder.encode(JSON.stringify(claims)));
  return `${body}.${await hmac(osKey()!, body)}`;
}

/** The claims of a value osSigned made, or null when forged, expired or the key is gone. */
async function readOsSigned<T extends { exp: number }>(value: string | null | undefined): Promise<T | null> {
  const key = osKey();
  if (!key || !value) return null;
  const [body, signature] = value.split('.');
  if (!body || !signature || !(await same(signature, await hmac(key, body)))) return null;
  try {
    const claims = JSON.parse(fromBase64url(body));
    return claims && Number(claims.exp) * 1000 > Date.now() ? (claims as T) : null;
  } catch {
    return null;
  }
}

const osGrantCookie = (req: NextRequest) => readOsSigned<OsGrantClaims>(req.cookies.get(OS_GRANT_COOKIE)?.value);

/**
 * The access cookie, with what Hemparshwa OS says the same person may do now (asked at most once a minute, osAnswer):
 * a change in Auth Control reaches this app within a minute, not when the 10-minute cookie runs out (owner, 4 Dec
 * 2026). When OS can't be asked, or answers for someone else, the cookie stands as it was.
 */
async function freshGrant(req: NextRequest, app: string | undefined): Promise<OsGrantClaims | null> {
  const grant = await osGrantCookie(req);
  const token = req.cookies.get(OS_SESSION_COOKIE)?.value;
  if (!grant || !app || !token) return grant;
  const answer = await osAnswer(token, app);
  if (!answer || answer.admin || answer.access === undefined || (grant.sub && answer.sub !== grant.sub)) return grant;
  return { ...grant, a: answer.access, f: Object.keys(answer.fields).length ? answer.fields : undefined };
}

/** An OS-minted module cookie counts only for its module and while the access cookie of the same grant is there. */
async function osModuleValid(req: NextRequest, m: GateModule, cookie: string) {
  const claims = await readOsSigned<OsModuleClaims>(cookie.slice(OS_MARK.length));
  if (!claims || claims.m !== m.key || typeof claims.g !== 'string') return false;
  const grant = await osGrantCookie(req);
  return !!grant && grant.g === claims.g;
}

/**
 * How this request is limited by its OS access: the `access` OS answered (per tree path), or null when it is not limited
 * (an admin session, a module password, an open path, or no OS sign-in with access).
 */
export async function osGrant(req: NextRequest, cfg: GateConfig): Promise<unknown | null> {
  if (await adminSession(req)) return null;
  const need = cfg.moduleFor(req.nextUrl.pathname);
  if (!need) return null;
  for (const m of need === 'any' ? cfg.modules : [need]) if (await passwordSignedIn(req, m)) return null;
  const grant = await freshGrant(req, cfg.osApp);
  return grant ? grant.a ?? {} : null;
}

/** Who this request is, from its OS grant (same conditions as osGrant): the OS user id, or null when not limited. */
export async function osSubject(req: NextRequest, cfg: GateConfig): Promise<string | null> {
  if ((await osGrant(req, cfg)) === null) return null;
  const sub = (await freshGrant(req, cfg.osApp))?.sub;
  return typeof sub === 'string' && sub ? sub : null;
}

/** This request's data visibility from its OS grant (same conditions as osGrant): {} when not limited or no rules. */
export async function osFields(req: NextRequest, cfg: GateConfig): Promise<OsFields> {
  if ((await osGrant(req, cfg)) === null) return {};
  return osFieldsOf((await freshGrant(req, cfg.osApp))?.f);
}

/** A pass, minted by Hemparshwa's /go or by another Deepam app's GO_PATH: one minute, for this app only. */
async function adminPassValid(req: NextRequest, cfg: GateConfig, pass: string | null) {
  const claims = await readSigned(pass);
  // For this app's base URL; the bare origin too, for passes minted before the apps moved under one host.
  const audiences = [baseUrl(req, cfg), publicOrigin(req)];
  // Short-lived and for this app only, so a pass seen in a log or history is soon worthless.
  return claims && audiences.includes(claims.aud ?? '') && claims.exp * 1000 < Date.now() + 5 * 60_000 ? claims : null;
}

/** The admin session this app keeps once a pass has been accepted (see ADMIN_COOKIE). */
const adminSession = (req: NextRequest) => readSigned(req.cookies.get(ADMIN_COOKIE)?.value);

const capped = (cookies: GateCookie[], ttl?: number) => (ttl ? cookies.map((c) => ({ ...c, maxAge: Math.min(c.maxAge, ttl) })) : cookies);

/** The cookie of each module in `mods` (those with a password), plus the app's own logins named in `logins`. */
async function moduleCookies(cfg: GateConfig, mods: string[], logins: string[], ttl?: number): Promise<GateCookie[]> {
  const cookies: GateCookie[] = [];
  for (const m of cfg.modules) {
    const password = passwordOf(m);
    if (password && mods.includes(m.key)) cookies.push({ name: cookieName(m), value: await tokenFor(m, password), maxAge: MAX_AGE });
  }
  cookies.push(...((await cfg.moduleCookies?.(logins)) ?? []));
  return capped(cookies, ttl);
}

/**
 * Every cookie that signs the admin in here: each module, the app's own logins, the admin session and the freshness
 * marker. With `ttl` (an OS session), everything, the signed session included, lasts that long at most.
 */
async function adminCookies(cfg: GateConfig, claims: AdminClaims, ttl?: number): Promise<GateCookie[]> {
  const cookies: GateCookie[] = [];
  for (const m of cfg.modules) {
    const password = passwordOf(m);
    if (password) cookies.push({ name: cookieName(m), value: await tokenFor(m, password), maxAge: MAX_AGE });
  }
  cookies.push(...((await cfg.adminCookies?.()) ?? []));
  const session: AdminClaims = { sub: claims.sub, name: claims.name, role: 'admin', exp: Math.floor(Date.now() / 1000) + (ttl ?? ADMIN_MAX_AGE) };
  if (ttl) session.os = true;
  cookies.push({ name: ADMIN_COOKIE, value: await signed(session), maxAge: ADMIN_MAX_AGE });
  cookies.push({ name: FRESH_COOKIE, value: '1', maxAge: FRESH_MAX_AGE });
  return capped(cookies, ttl);
}

function withCookies(cfg: GateConfig, response: NextResponse, cookies: GateCookie[]) {
  for (const c of cookies) response.headers.append('Set-Cookie', setCookie(cfg, c));
  return response;
}

async function adminSignIn(req: NextRequest, cfg: GateConfig) {
  const params = req.nextUrl.searchParams;
  const next = safeNext(params.get('next'));
  const claims = await adminPassValid(req, cfg, params.get('t'));
  // A bad or expired pass falls back to the ordinary password form.
  if (!claims) return redirect(req, cfg, `${GATE_PATH}?${new URLSearchParams({ m: 'any', next })}`);
  return withCookies(cfg, redirect(req, cfg, next), await adminCookies(cfg, claims));
}

/** The peer base URL `target` falls under: the longest match, since one app's base can prefix another's. */
function peerFor(target: URL, peers: string[]) {
  const href = target.href;
  return peers
    .map((p) => p.replace(/\/+$/, ''))
    .filter((p) => href === p || href.startsWith(`${p}/`))
    .sort((a, b) => b.length - a.length)[0] ?? null;
}

/**
 * Opens another Deepam app (cfg.peers). A signed-in admin goes through that app's
 * ADMIN_PASS_PATH with a one-minute pass for it (aud = its base URL), so they arrive
 * signed in there too; anyone else is sent to the app as is and meets its own password.
 */
async function goToPeer(req: NextRequest, cfg: GateConfig) {
  let target: URL;
  try {
    target = new URL(req.nextUrl.searchParams.get('to') ?? '');
  } catch {
    return new NextResponse('Unknown app', { status: 400 });
  }
  const peer = peerFor(target, cfg.peers ?? []);
  if (!peer) return new NextResponse('Unknown app', { status: 400 });
  const session = await adminSession(req);
  let location = target.toString();
  // An admin signed in through their OS session gets no pass: the peer checks the same OS session itself, so a change
  // in Auth Control still lands there within minutes (a pass would give the peer a 30-day admin session).
  if (session && !session.os) {
    const pass = await signed({ sub: session.sub, name: session.name, role: 'admin', aud: peer, exp: Math.floor(Date.now() / 1000) + PASS_SECONDS });
    // `next` is inside the peer: its basePath (the peer base's path) comes off.
    const next = target.pathname.slice(new URL(peer).pathname.replace(/\/+$/, '').length) || '/';
    location = `${peer}${ADMIN_PASS_PATH}?${new URLSearchParams({ t: pass, next: next + target.search })}`;
  }
  return new NextResponse(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}

/** `access`: what OS says they may do, per tree path (phase 3c); undefined from an older OS (full access, as before). */
type OsAnswer = { admin: boolean; mods: string[]; logins: string[]; sub: string; name: string; access?: unknown; fields: OsFields } | null;

/** Data visibility (OS Auth Control phase D): field key → "masked" | "hidden"; a key not here is Visible. */
export type OsFields = Record<string, 'masked' | 'hidden'>;

/** OS's `fields`, keeping only the Masked and Hidden keys (anything unreadable counts as Visible). */
export function osFieldsOf(value: unknown): OsFields {
  const out: OsFields = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (/^[a-zA-Z]{1,40}$/.test(key) && (v === 'masked' || v === 'hidden')) out[key] = v;
  }
  return out;
}
const OS_CACHE_MS = 60_000;
// OS down or erroring: no answer, remembered briefly so each request does not wait for the timeout again.
const OS_ERROR_CACHE_MS = 15_000;
const osCache = new Map<string, { answer: OsAnswer; until: number }>();

/** Forgets every remembered OS answer (tests). */
export function clearOsSessionCache() {
  osCache.clear();
}

/**
 * What Hemparshwa OS says the holder of `token` may open in this app: null when signed out, without access, or when OS
 * cannot be asked. The token goes to OS's session API and nowhere else; it is never logged, and kept only as a hash.
 */
async function osAnswer(token: string, app: string): Promise<OsAnswer> {
  const bearer = process.env.HEMPARSHWA_INTEGRATION_TOKEN;
  if (!bearer) return null;
  const key = `${hex(await sha256(token))}:${app}`;
  const now = Date.now();
  const hit = osCache.get(key);
  if (hit && hit.until > now) return hit.answer;
  if (osCache.size > 5000) for (const [k, v] of osCache) if (v.until <= now) osCache.delete(k);

  const base = (process.env.HEMPARSHWA_URL || 'https://hemparshwa.com').replace(/\/+$/, '');
  let answer: OsAnswer = null;
  let ttl = OS_CACHE_MS;
  try {
    const res = await fetch(`${base}/api/integration/session`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, app }),
      signal: AbortSignal.timeout(3000),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`OS session check: HTTP ${res.status}`);
    const body = await res.json();
    if (body?.signedIn === true) {
      answer = {
        admin: body.admin === true,
        mods: Array.isArray(body.mods) ? body.mods.map(String) : [],
        logins: Array.isArray(body.logins) ? body.logins.map(String) : [],
        sub: String(body.sub ?? ''),
        name: String(body.name ?? ''),
        access: body.access && typeof body.access === 'object' && !Array.isArray(body.access) ? body.access : undefined,
        fields: osFieldsOf(body.fields),
      };
    }
  } catch {
    answer = null;
    ttl = OS_ERROR_CACHE_MS;
  }
  osCache.set(key, { answer, until: now + ttl });
  return answer;
}

/**
 * Signs in someone whose OS session covers `need`, with the cookies the equivalent pass sets (OS_GRANT_SECONDS long):
 * a page is sent back to itself so they apply, an API request goes on with them (`next`, given the person's `access`
 * when they are limited by it, as osGrant would). Null: no grant for this path.
 */
async function osSignIn(req: NextRequest, cfg: GateConfig, need: GateModule | 'any', next: (grant: unknown | null, fields: OsFields, sub: string | null) => NextResponse): Promise<NextResponse | null> {
  const token = req.cookies.get(OS_SESSION_COOKIE)?.value;
  if (!cfg.osApp || !token) return null;
  const answer = await osAnswer(token, cfg.osApp);
  if (!answer) return null;

  let cookies: GateCookie[];
  let grant: unknown | null = null;
  let fields: OsFields = {};
  let sub: string | null = null;
  if (answer.admin && ssoSecret()) {
    cookies = await adminCookies(cfg, { sub: answer.sub, name: answer.name, role: 'admin', exp: 0 }, OS_GRANT_SECONDS);
  } else {
    // Without ADMIN_SSO_SECRET no admin session can be signed: an admin gets every module and the admin logins instead.
    const mods = answer.admin ? cfg.modules.map((m) => m.key) : answer.mods;
    // Only modules whose cookie can be minted count, or the redirect below would come straight back here.
    const opened = cfg.modules.filter((m) => mods.includes(m.key) && passwordOf(m));
    if (!opened.some((m) => need === 'any' || m === need)) return null;
    if (answer.access !== undefined && !answer.admin && osKey()) {
      // Limited by their access: signed module cookies tied to the access cookie. A module they are already signed in
      // to with its password keeps that cookie (and full access there).
      const g = hex(crypto.getRandomValues(new Uint8Array(16)));
      const exp = Math.floor(Date.now() / 1000) + OS_GRANT_SECONDS;
      cookies = [];
      for (const m of opened) {
        if (await passwordSignedIn(req, m)) continue;
        cookies.push({ name: cookieName(m), value: OS_MARK + (await osSigned({ m: m.key, g, exp })), maxAge: OS_GRANT_SECONDS });
      }
      cookies.push(...capped((await cfg.moduleCookies?.(answer.logins)) ?? [], OS_GRANT_SECONDS));
      const f = Object.keys(answer.fields).length ? { f: answer.fields } : {};
      cookies.push({ name: OS_GRANT_COOKIE, value: await osSigned({ g, sub: answer.sub, exp, a: answer.access, ...f }), maxAge: OS_GRANT_SECONDS });
      grant = answer.access;
      fields = answer.fields;
      sub = answer.sub || null;
    } else {
      cookies = await moduleCookies(cfg, mods, answer.logins, OS_GRANT_SECONDS);
      if (answer.admin) cookies.push(...capped((await cfg.adminCookies?.()) ?? [], OS_GRANT_SECONDS));
    }
  }
  const { pathname, search } = req.nextUrl;
  if (pathname.startsWith('/api/')) return withCookies(cfg, next(grant, fields, sub), cookies);
  return withCookies(cfg, redirect(req, cfg, pathname + search), cookies);
}

/** Whether this request carries a live Hemparshwa OS sign-in (hos-session) that the OS still answers for. */
export async function osSignedIn(req: NextRequest, cfg: GateConfig): Promise<boolean> {
  const token = req.cookies.get(OS_SESSION_COOKIE)?.value;
  return !!cfg.osApp && !!token && !!(await osAnswer(token, cfg.osApp));
}

/** The module keys this visitor is signed in to, plus `admin` for the Hemparshwa admin. */
export async function gateAccess(req: NextRequest, cfg: GateConfig): Promise<string[]> {
  if ((await adminSession(req)) || process.env.NODE_ENV !== 'production') return ['admin'];
  const keys: string[] = [];
  for (const m of cfg.modules) if (await signedIn(req, m)) keys.push(m.key);
  return keys;
}

/**
 * Returns the response to send instead of the page, or null to let the request through. A request let in by its OS
 * session on an API path gets `next(grant)` (default NextResponse.next()) with the new cookies, `grant` being what
 * osGrant would say for it; `os: false` skips the OS check.
 */
export async function siteGate(
  req: NextRequest,
  cfg: GateConfig,
  opts: { next?: (grant: unknown | null, fields: OsFields, sub: string | null) => NextResponse; os?: boolean } = {},
): Promise<NextResponse | null> {
  const { pathname, search } = req.nextUrl;
  if (pathname === ADMIN_PASS_PATH && req.method === 'GET') return adminSignIn(req, cfg);
  if (pathname === GO_PATH && req.method === 'GET') return goToPeer(req, cfg);
  if (pathname === GATE_PATH) {
    if (req.method === 'POST') return signIn(req, cfg);
    const params = req.nextUrl.searchParams;
    return form(cfg, params.get('m') ?? 'any', safeNext(params.get('next')), false);
  }

  // An admin signed in once (from Hemparshwa) never meets a password here: about once an hour,
  // on a page view, every login of this app is renewed and the admin session slides forward.
  const session = await adminSession(req);
  const page = (req.method === 'GET' || req.method === 'HEAD') && !pathname.startsWith('/api/');
  // A session from OS is not renewed: when it lapses, OS is asked again.
  if (session && !session.os && page && !req.cookies.get(FRESH_COOKIE)) {
    return withCookies(cfg, redirect(req, cfg, pathname + search), await adminCookies(cfg, session));
  }

  const need = cfg.moduleFor(pathname);
  if (!need) return null;
  if (session) return null;
  for (const m of need === 'any' ? cfg.modules : [need]) if (await signedIn(req, m)) return null;

  if (opts.os !== false) {
    const viaOs = await osSignIn(req, cfg, need, opts.next ?? (() => NextResponse.next()));
    if (viaOs) return viaOs;
  }

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Sign in required' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  }
  const params = new URLSearchParams({ m: need === 'any' ? 'any' : need.key, next: pathname + search });
  return redirect(req, cfg, `${GATE_PATH}?${params}`);
}
