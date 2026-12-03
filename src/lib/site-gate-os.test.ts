import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearOsSessionCache, osFields, osGrant, siteGate, type GateConfig } from './site-gate';

const SECRET = 'x'.repeat(40);
const ORIGIN = 'https://hemparshwa.com';
const BASE = '/deepambyananta';

const customer = { key: 'customer', label: 'Customer', password: () => 'customer-pw' };
const marketing = { key: 'marketing', label: 'Marketing', password: () => 'marketing-pw' };
const cfg: GateConfig = {
  appName: 'Test',
  modules: [customer, marketing],
  moduleFor: (pathname) => (pathname === '/api/health' ? null : pathname.startsWith('/crm') ? customer : pathname.startsWith('/marketing') ? marketing : 'any'),
  adminCookies: () => [{ name: 'store_manager_session', value: 'ok', path: `${BASE}/store-manager`, maxAge: 60 * 60 * 24 * 30 }],
  moduleCookies: (logins) => logins.map((l) => ({ name: `login_${l}`, value: '1', maxAge: 3600 })),
  basePath: BASE,
  osApp: 'crm',
};

const request = (path: string, cookie?: string) =>
  new NextRequest(`http://10.0.0.1:3000${BASE}${path}`, {
    headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'hemparshwa.com', ...(cookie ? { cookie } : {}) },
    nextConfig: { basePath: BASE },
  });
const names = (res: Response) => res.headers.getSetCookie().map((c) => c.split('=')[0]);
const jar = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

let fetchMock: ReturnType<typeof vi.fn>;
const osSays = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

describe('one sign-in from the OS session', () => {
  beforeEach(() => {
    clearOsSessionCache();
    vi.stubEnv('ADMIN_SSO_SECRET', SECRET);
    vi.stubEnv('HEMPARSHWA_URL', 'http://os.test/');
    vi.stubEnv('HEMPARSHWA_INTEGRATION_TOKEN', 'bearer-1');
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('signs an OS admin in with 10-minute cookies and sends the page back to itself', async () => {
    osSays({ signedIn: true, sub: 'DBYA0012', name: 'A B', admin: true, mods: ['customer', 'marketing'], logins: [] });
    const res = (await siteGate(request('/crm?x=1', 'hos-session=tok-1'), cfg))!;
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`${ORIGIN}${BASE}/crm?x=1`);
    expect(names(res)).toEqual(['gate_customer', 'gate_marketing', 'store_manager_session', 'gate_admin', 'gate_admin_fresh']);
    for (const c of res.headers.getSetCookie()) expect(c).toContain('Max-Age=600;');

    // The OS API got the token and app, with the bearer.
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://os.test/api/integration/session');
    expect(init.headers.Authorization).toBe('Bearer bearer-1');
    expect(JSON.parse(init.body)).toEqual({ token: 'tok-1', app: 'crm' });

    // With the cookies the request goes through, and the short admin session is not renewed to 30 days.
    const after = await siteGate(request('/marketing', jar(res)), cfg);
    expect(after).toBeNull();
  });

  it('gives a module grant only its modules and logins', async () => {
    osSays({ signedIn: true, sub: 'DBYA0050', name: 'C D', admin: false, mods: ['marketing'], logins: ['store:x'] });
    const res = (await siteGate(request('/marketing', 'hos-session=tok-2'), cfg))!;
    expect(res.status).toBe(303);
    expect(names(res)).toEqual(['gate_marketing', 'login_store:x']);
    for (const c of res.headers.getSetCookie()) expect(c).toContain('Max-Age=600;');
  });

  it('opens the landing page with any grant, but not a module it does not grant', async () => {
    osSays({ signedIn: true, sub: 'DBYA0050', name: 'C D', admin: false, mods: ['marketing'], logins: [] });
    expect((await siteGate(request('/', 'hos-session=tok-3'), cfg))!.headers.get('location')).toBe(`${ORIGIN}${BASE}/`);
    const res = (await siteGate(request('/crm', 'hos-session=tok-3'), cfg))!;
    expect(res.headers.get('location')).toBe(`${ORIGIN}${BASE}/__gate?m=customer&next=%2Fcrm`);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('sends someone OS does not sign in to the password form', async () => {
    osSays({ signedIn: false });
    const res = (await siteGate(request('/crm', 'hos-session=tok-4'), cfg))!;
    expect(res.headers.get('location')).toBe(`${ORIGIN}${BASE}/__gate?m=customer&next=%2Fcrm`);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('falls back to the password form when OS is down or errors', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'));
    const res = (await siteGate(request('/crm', 'hos-session=tok-5'), cfg))!;
    expect(res.headers.get('location')).toBe(`${ORIGIN}${BASE}/__gate?m=customer&next=%2Fcrm`);
    clearOsSessionCache();
    osSays({ error: 'boom' }, 500);
    const again = (await siteGate(request('/crm', 'hos-session=tok-5'), cfg))!;
    expect(again.headers.get('location')).toBe(`${ORIGIN}${BASE}/__gate?m=customer&next=%2Fcrm`);
  });

  it('remembers answers, negative ones too, instead of asking OS on every request', async () => {
    osSays({ signedIn: false });
    await siteGate(request('/crm', 'hos-session=tok-6'), cfg);
    await siteGate(request('/marketing', 'hos-session=tok-6'), cfg);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    osSays({ signedIn: true, sub: 'S', name: 'N', admin: true, mods: [], logins: [] });
    await siteGate(request('/crm', 'hos-session=tok-7'), cfg);
    await siteGate(request('/crm', 'hos-session=tok-7'), cfg);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('lets an API request with a grant go on with the cookies, and refuses one without', async () => {
    osSays({ signedIn: true, sub: 'S', name: 'N', admin: false, mods: ['customer'], logins: [] });
    const res = (await siteGate(request('/api/crm/things', 'hos-session=tok-8'), cfg, { next: () => NextResponse.next() }))!;
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(names(res)).toEqual(['gate_customer']);
    expect(res.headers.getSetCookie()[0]).toContain('Max-Age=600;');

    osSays({ signedIn: false });
    const refused = (await siteGate(request('/api/crm/things', 'hos-session=tok-9'), cfg))!;
    expect(refused.status).toBe(401);
  });

  it('does nothing without the token env, without the cookie, or when told not to', async () => {
    osSays({ signedIn: true, sub: 'S', name: 'N', admin: true, mods: [], logins: [] });
    expect((await siteGate(request('/crm'), cfg))!.headers.get('location')).toContain('/__gate?');
    expect((await siteGate(request('/crm', 'hos-session=tok-10'), cfg, { os: false }))!.headers.get('location')).toContain('/__gate?');
    vi.stubEnv('HEMPARSHWA_INTEGRATION_TOKEN', '');
    expect((await siteGate(request('/crm', 'hos-session=tok-10'), cfg))!.headers.get('location')).toContain('/__gate?');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('leaves a request that already passes alone', async () => {
    osSays({ signedIn: true, sub: 'S', name: 'N', admin: true, mods: [], logins: [] });
    const first = (await siteGate(request('/crm', 'hos-session=tok-11'), cfg))!;
    fetchMock.mockClear();
    expect(await siteGate(request('/crm', `${jar(first)}; hos-session=tok-11`), cfg)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends an OS-signed-in admin on to a peer without a pass', async () => {
    osSays({ signedIn: true, sub: 'S', name: 'N', admin: true, mods: [], logins: [] });
    const first = (await siteGate(request('/crm', 'hos-session=tok-12'), cfg))!;
    const peerCfg = { ...cfg, peers: ['https://hemparshwa.com/deepambyananta/vendorintelligence'] };
    const res = (await siteGate(request(`/__gate/go?to=${encodeURIComponent('https://hemparshwa.com/deepambyananta/vendorintelligence/x')}`, jar(first)), peerCfg))!;
    expect(res.headers.get('location')).toBe('https://hemparshwa.com/deepambyananta/vendorintelligence/x');
  });

  describe('limited by OS access (phase 3c)', () => {
    const access = { 'deepambyananta/marketing': { view: null }, 'deepambyananta/crm': { view: ['STR-001'] } };
    const limitedAnswer = { signedIn: true, sub: 'DBYA0050', name: 'C D', admin: false, mods: ['customer', 'marketing'], logins: [], access };

    it('mints signed module cookies and the access cookie, 10 minutes each', async () => {
      osSays(limitedAnswer);
      const res = (await siteGate(request('/marketing', 'hos-session=tok-l1'), cfg))!;
      expect(res.status).toBe(303);
      expect(names(res)).toEqual(['gate_customer', 'gate_marketing', 'gate_os']);
      for (const c of res.headers.getSetCookie()) expect(c).toContain('Max-Age=600;');
      expect(res.headers.getSetCookie()[0]).toMatch(/^gate_customer=os\./);
      // With them the request goes through, limited by the access OS gave.
      const next = request('/marketing', jar(res));
      expect(await siteGate(next, cfg)).toBeNull();
      expect(await osGrant(next, cfg)).toEqual(access);
    });

    it('signs out (back to OS / the gate) instead of lifting limits when the access cookie is gone or forged', async () => {
      osSays(limitedAnswer);
      const cookies = jar((await siteGate(request('/marketing', 'hos-session=tok-l2'), cfg))!);
      const withoutAccess = cookies.split('; ').filter((c) => !c.startsWith('gate_os=')).join('; ');
      const gone = (await siteGate(request('/marketing', withoutAccess), cfg))!;
      expect(gone.headers.get('location')).toContain('/__gate?m=marketing');
      // A tampered access cookie (someone widening their own access) fails its signature the same way.
      const forged = cookies.replace(/gate_os=([^.]+)\./, (_, body) => `gate_os=${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), a: {} })).toString('base64url')}.`);
      expect((await siteGate(request('/marketing', forged), cfg))!.status).toBe(303);
      // Another module's signed cookie does not open this one.
      const swapped = cookies.replace(/gate_marketing=[^;]+/, `gate_marketing=${/gate_customer=([^;]+)/.exec(cookies)![1]}`);
      expect((await siteGate(request('/marketing', swapped), cfg))!.status).toBe(303);
    });

    it('lets an API request with a limited grant go on, handing the access to next()', async () => {
      osSays(limitedAnswer);
      const next = vi.fn(() => NextResponse.next());
      const res = (await siteGate(request('/api/x', 'hos-session=tok-l3'), cfg, { next }))!;
      expect(next).toHaveBeenCalledWith(access, {}, 'DBYA0050');
      expect(names(res)).toContain('gate_os');
    });

    it('does not limit someone signed in with a password, nor an admin', async () => {
      const pw = jar((await siteGate(new NextRequest(`http://10.0.0.1:3000${BASE}/__gate`, {
        method: 'POST', body: new URLSearchParams({ m: 'marketing', next: '/marketing', password: 'marketing-pw' }),
        headers: { 'content-type': 'application/x-www-form-urlencoded' }, nextConfig: { basePath: BASE },
      }), cfg))!);
      expect(await osGrant(request('/marketing', pw), cfg)).toBeNull();
      // OS signs them in to the rest; the module they opened with the password keeps its cookie and full access.
      osSays(limitedAnswer);
      const res = (await siteGate(request('/crm', `${pw}; hos-session=tok-l4`), cfg))!;
      expect(names(res)).toEqual(['gate_customer', 'gate_os']);
      const both = `${pw}; ${jar(res)}`;
      expect(await osGrant(request('/marketing', both), cfg)).toBeNull();
      expect(await osGrant(request('/crm', both), cfg)).toEqual(access);

      osSays({ ...limitedAnswer, admin: true });
      const admin = (await siteGate(request('/crm', 'hos-session=tok-l5'), cfg))!;
      expect(names(admin)).not.toContain('gate_os');
      expect(await osGrant(request('/crm', jar(admin)), cfg)).toBeNull();
    });

    it('carries the masked and hidden fields (phase D) in the access cookie, and nothing more when there are none', async () => {
      osSays({ ...limitedAnswer, fields: { salary: 'masked', attendance: 'hidden', purchaseCost: 'visible', 'bad key': 'hidden', margin: 'nope' } });
      const res = (await siteGate(request('/marketing', 'hos-session=tok-f1'), cfg))!;
      const next = request('/marketing', jar(res));
      expect(await osGrant(next, cfg)).toEqual(access);
      expect(await osFields(next, cfg)).toEqual({ salary: 'masked', attendance: 'hidden' });
      const apiNext = vi.fn(() => NextResponse.next());
      osSays({ ...limitedAnswer, fields: { salary: 'hidden' } });
      await siteGate(request('/api/x', 'hos-session=tok-f2'), cfg, { next: apiNext });
      expect(apiNext).toHaveBeenCalledWith(access, { salary: 'hidden' }, 'DBYA0050');

      // No rules: the access cookie is exactly what it was before (no `f`).
      osSays({ ...limitedAnswer, fields: { salary: 'visible' } });
      const plain = (await siteGate(request('/marketing', 'hos-session=tok-f3'), cfg))!;
      const body = /gate_os=([^.;]+)\./.exec(jar(plain))![1];
      expect(JSON.parse(Buffer.from(body, 'base64url').toString())).not.toHaveProperty('f');
      expect(await osFields(request('/marketing', jar(plain)), cfg)).toEqual({});

      // An admin or a password sign-in gets none.
      osSays({ ...limitedAnswer, admin: true, fields: { salary: 'hidden' } });
      const admin = (await siteGate(request('/crm', 'hos-session=tok-f4'), cfg))!;
      expect(await osFields(request('/crm', jar(admin)), cfg)).toEqual({});
    });

    it('mints what it did before for an OS that sends no access', async () => {
      osSays({ ...limitedAnswer, access: undefined });
      const res = (await siteGate(request('/marketing', 'hos-session=tok-l6'), cfg))!;
      expect(names(res)).toEqual(['gate_customer', 'gate_marketing']);
      expect(res.headers.getSetCookie()[0]).not.toMatch(/^gate_customer=os\./);
      expect(await osGrant(request('/marketing', jar(res)), cfg)).toBeNull();
    });
  });
});
