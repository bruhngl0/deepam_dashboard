import { createHmac } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { ADMIN_PASS_PATH, GO_PATH, siteGate, type GateConfig } from './site-gate';

const SECRET = 'test-admin-sso-secret-0123456789abcdef';
const ORIGIN = 'https://crm.example';
const PEER = 'https://vendor.example';

const cfg: GateConfig = {
  appName: 'Test',
  modules: [{ key: 'overview', label: 'Overview', password: () => 'open-sesame' }],
  moduleFor: (path) => (path.startsWith('/api/health') ? null : 'any'),
  adminCookies: () => [{ name: 'app_staff', value: 'staff-token', maxAge: 3600 }],
  peers: [PEER],
};

/** A pass in Hemparshwa's format: base64url JSON + HMAC-SHA256 under the shared secret. */
function pass(claims: Record<string, unknown>, secret = SECRET) {
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}
const now = () => Math.floor(Date.now() / 1000);
const request = (path: string, cookies: Record<string, string> = {}, method = 'GET') =>
  new NextRequest(`${ORIGIN}${path}`, { method, headers: { host: 'crm.example', 'x-forwarded-proto': 'https', cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') } });
const cookiesOf = (res: Response) =>
  Object.fromEntries(res.headers.getSetCookie().map((c) => { const pair = c.split(';')[0]; const at = pair.indexOf('='); return [pair.slice(0, at), pair.slice(at + 1)]; }));

describe('site gate: admin session', () => {
  beforeEach(() => {
    process.env.ADMIN_SSO_SECRET = SECRET;
  });

  it('turns a Hemparshwa pass into the module cookie, the app login and a 30-day admin session', async () => {
    const t = pass({ sub: 7, name: 'Admin', role: 'admin', aud: ORIGIN, exp: now() + 60 });
    const res = (await siteGate(request(`${ADMIN_PASS_PATH}?t=${t}&next=/crm`), cfg))!;
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/crm`);
    const set = cookiesOf(res);
    expect(Object.keys(set)).toEqual(expect.arrayContaining(['gate_overview', 'app_staff', 'gate_admin', 'gate_admin_fresh']));
    expect(res.headers.getSetCookie().find((c) => c.startsWith('gate_admin='))).toContain(`Max-Age=${60 * 60 * 24 * 30}`);
  });

  it('refuses a pass for another app, an expired one and a forged one', async () => {
    for (const t of [
      pass({ sub: 7, name: 'Admin', role: 'admin', aud: PEER, exp: now() + 60 }),
      pass({ sub: 7, name: 'Admin', role: 'admin', aud: ORIGIN, exp: now() - 1 }),
      pass({ sub: 7, name: 'Admin', role: 'admin', aud: ORIGIN, exp: now() + 60 }, 'some-other-secret-0123456789abcdefgh'),
    ]) {
      const res = (await siteGate(request(`${ADMIN_PASS_PATH}?t=${t}`), cfg))!;
      expect(res.headers.get('location')).toContain('/__gate?');
      expect(cookiesOf(res).gate_admin).toBeUndefined();
    }
  });

  it('renews every login once the hourly marker has lapsed, so the 12-hour cookies never run out on an admin', async () => {
    const session = pass({ sub: 7, name: 'Admin', role: 'admin', exp: now() + 3600 });
    const res = (await siteGate(request('/crm/buyers?x=1', { gate_admin: session }), cfg))!;
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`${ORIGIN}/crm/buyers?x=1`);
    expect(Object.keys(cookiesOf(res))).toEqual(expect.arrayContaining(['gate_overview', 'app_staff', 'gate_admin', 'gate_admin_fresh']));
  });

  it('lets a renewed admin straight through, pages and APIs alike, with no password cookie', async () => {
    const session = pass({ sub: 7, name: 'Admin', role: 'admin', exp: now() + 3600 });
    expect(await siteGate(request('/crm', { gate_admin: session, gate_admin_fresh: '1' }), cfg)).toBeNull();
    expect(await siteGate(request('/api/customers/export', { gate_admin: session }, 'POST'), cfg)).toBeNull();
  });

  it('sends everyone else to the password form as before, including with a forged or expired admin cookie', async () => {
    const jars: Record<string, string>[] = [{}, { gate_admin: 'nonsense.value' }, { gate_admin: pass({ sub: 7, name: 'A', role: 'admin', exp: now() - 5 }) }];
    for (const cookies of jars) {
      const res = (await siteGate(request('/crm', cookies), cfg))!;
      expect(res.headers.get('location')).toContain('/__gate?');
    }
  });
});

describe('site gate: opening another Deepam app', () => {
  beforeEach(() => {
    process.env.ADMIN_SSO_SECRET = SECRET;
  });

  it('gives a signed-in admin a one-minute pass for that app only', async () => {
    const session = pass({ sub: 7, name: 'Admin', role: 'admin', exp: now() + 3600 });
    const res = (await siteGate(request(`${GO_PATH}?to=${encodeURIComponent(`${PEER}/products?x=1`)}`, { gate_admin: session }), cfg))!;
    const location = new URL(res.headers.get('location')!);
    expect(location.origin + location.pathname).toBe(`${PEER}${ADMIN_PASS_PATH}`);
    expect(location.searchParams.get('next')).toBe('/products?x=1');
    const [body, signature] = location.searchParams.get('t')!.split('.');
    expect(createHmac('sha256', SECRET).update(body).digest('base64url')).toBe(signature);
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
    expect(claims).toMatchObject({ role: 'admin', aud: PEER, sub: '7' });
    expect(claims.exp - now()).toBeLessThanOrEqual(60);
  });

  it('sends anyone else to the app as is, and refuses apps that are not peers', async () => {
    const plain = (await siteGate(request(`${GO_PATH}?to=${encodeURIComponent(`${PEER}/`)}`), cfg))!;
    expect(plain.headers.get('location')).toBe(`${PEER}/`);
    const other = (await siteGate(request(`${GO_PATH}?to=${encodeURIComponent('https://evil.example/')}`), cfg))!;
    expect(other.status).toBe(400);
  });
});

describe('site gate: one host, apps under basePaths', () => {
  const HOST = 'https://hemparshwa.com';
  const BASE = '/deepambyananta';
  const VI = `${HOST}/deepambyananta/vendorintelligence`;
  const based: GateConfig = { ...cfg, basePath: BASE, peers: [`${HOST}${BASE}`, VI, 'https://vendor.example'] };
  // As Next hands it to the proxy: nextUrl.pathname without the basePath.
  const at = (path: string, cookies: Record<string, string> = {}, method = 'GET') =>
    new NextRequest(`${HOST}${BASE}${path}`, {
      method,
      headers: { host: 'hemparshwa.com', 'x-forwarded-proto': 'https', cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') },
      nextConfig: { basePath: BASE },
    });

  beforeEach(() => {
    process.env.ADMIN_SSO_SECRET = SECRET;
  });

  it('accepts a pass for its base URL (and the bare origin), sets cookies on its basePath and keeps the basePath in redirects', async () => {
    for (const aud of [`${HOST}${BASE}`, HOST]) {
      const t = pass({ sub: 7, name: 'Admin', role: 'admin', aud, exp: now() + 60 });
      const res = (await siteGate(at(`${ADMIN_PASS_PATH}?t=${t}&next=/crm`), based))!;
      expect(res.headers.get('location'), aud).toBe(`${HOST}${BASE}/crm`);
      for (const c of res.headers.getSetCookie()) expect(c, aud).toContain(`Path=${BASE};`);
    }
  });

  it('refuses a pass for another app on the same host', async () => {
    const t = pass({ sub: 7, name: 'Admin', role: 'admin', aud: VI, exp: now() + 60 });
    const res = (await siteGate(at(`${ADMIN_PASS_PATH}?t=${t}&next=/crm`), based))!;
    expect(res.headers.get('location')).toMatch(new RegExp(`^${HOST}${BASE}/__gate\\?`));
    expect(cookiesOf(res).gate_admin).toBeUndefined();
  });

  it('sends a signed-out visitor to the form under the basePath, and the form posts there', async () => {
    const res = (await siteGate(at('/crm'), based))!;
    expect(res.headers.get('location')).toBe(`${HOST}${BASE}/__gate?m=any&next=%2Fcrm`);
    const form = (await siteGate(at('/__gate?m=any&next=/crm'), based))!;
    expect(await form.text()).toContain(`action="${BASE}/__gate"`);
  });

  it('opens a peer by its longest matching base URL, with aud = that base and next inside it', async () => {
    const session = pass({ sub: 7, name: 'Admin', role: 'admin', exp: now() + 3600 });
    const res = (await siteGate(at(`${GO_PATH}?to=${encodeURIComponent(`${VI}/vendors?x=1`)}`, { gate_admin: session, gate_admin_fresh: '1' }), based))!;
    const location = new URL(res.headers.get('location')!);
    expect(`${location.origin}${location.pathname}`).toBe(`${VI}${ADMIN_PASS_PATH}`);
    expect(location.searchParams.get('next')).toBe('/vendors?x=1');
    const claims = JSON.parse(Buffer.from(location.searchParams.get('t')!.split('.')[0], 'base64url').toString());
    expect(claims.aud).toBe(VI);
    // The peer's own root.
    const root = (await siteGate(at(`${GO_PATH}?to=${encodeURIComponent(VI)}`, { gate_admin: session, gate_admin_fresh: '1' }), based))!;
    expect(new URL(root.headers.get('location')!).searchParams.get('next')).toBe('/');
    // Not a peer: a look-alike path that falls under neither base.
    const bad = (await siteGate(at(`${GO_PATH}?to=${encodeURIComponent(`${HOST}/deepambyanantax/`)}`, { gate_admin: session }), based))!;
    expect(bad.status).not.toBe(303);
  });
});
