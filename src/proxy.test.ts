import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import proxy from './proxy';
import { SALES_SESSION_COOKIE, salesSessionToken } from '@/lib/sales-session';
import { BASE_PATH } from '@/lib/base-path';
import { clearOsSessionCache } from '@/lib/site-gate';

// As Next hands requests to the proxy: under the basePath, which nextUrl.pathname leaves out.
const request = (path: string, headers: HeadersInit = {}) =>
  new NextRequest(new URL(path === '/' ? BASE_PATH : `${BASE_PATH}${path}`, 'http://localhost:3000'), { headers, nextConfig: { basePath: BASE_PATH } });

async function hit(path: string, sales: boolean, employee = 'DBYA0012') {
  const headers = new Headers();
  // Desks come from Auth Control (the OS pass): Ravi has the Drivers desk, everyone else here the Sales desk.
  if (sales) headers.set('cookie', `${SALES_SESSION_COOKIE}=${await salesSessionToken(employee, employee === 'DBYA0099' ? 'drivers' : 'sales', 'Test')}`);
  return proxy(request(path, headers));
}
const lockedTo = (res: Response) => (res.status === 303 ? new URL(res.headers.get('location')!).pathname : null);

describe('Ananta Partners moved to /anantapartner', () => {
  const movedTo = async (path: string) => {
    const res = await proxy(request(path));
    return res.status === 308 ? res.headers.get('location') : null;
  };
  it('sends the old partner addresses to the new ones, before any sign-in', async () => {
    expect(await movedTo('/partners')).toBe('http://localhost:3000/anantapartner');
    expect(await movedTo('/partners/list?status=approved')).toBe('http://localhost:3000/anantapartner/list?status=approved');
    expect(await movedTo('/partners/APR-00001')).toBe('http://localhost:3000/anantapartner/APR-00001');
    expect(await movedTo('/deepampartner')).toBe('http://localhost:3000/anantapartner/join');
    expect(await movedTo('/deepampartner/APR-00001')).toBe('http://localhost:3000/anantapartner/refer/APR-00001');
    expect(await movedTo('/deepampartner/dashboard/tok')).toBe('http://localhost:3000/anantapartner/dashboard/tok');
  });
  it('keeps the public API where other sites post to it', async () => {
    expect(await movedTo('/deepampartner/api/apply')).toBeNull();
    expect(await movedTo('/crm')).toBeNull();
  });
});

describe('salesperson lock', () => {
  it('sends a calling-desk login from the hub and every module back to the desk', async () => {
    for (const path of ['/', '/flow', '/daily', '/hr', '/hr/employees', '/crm', '/crm/buyers', '/marketing', '/marketing-team', '/vendor', '/store-manager', '/__gate']) {
      expect(lockedTo(await hit(path, true)), path).toBe(`${BASE_PATH}/sales/workspace`);
    }
  });
  it('refuses every other API', async () => {
    for (const path of ['/api/integration/vendor-snapshot', '/api/marketing/leads', '/api/hr/employees']) {
      expect((await hit(path, true)).status, path).toBe(403);
    }
  });
  it('lets the desk, its own APIs and the health check through', async () => {
    for (const path of ['/sales', '/sales/workspace', '/sales/api/claims', '/api/marketing/dataset', '/api/marketing/calls', '/api/health']) {
      const res = await hit(path, true);
      expect(res.status, path).not.toBe(303);
      expect(res.status, path).not.toBe(403);
    }
  });
  it('leaves everyone without a calling-desk login alone', async () => {
    for (const path of ['/', '/hr', '/crm']) expect(lockedTo(await hit(path, false)), path).toBeNull();
  });
  it('ignores a forged desk cookie', async () => {
    const res = await proxy(request('/hr', { cookie: `${SALES_SESSION_COOKIE}=DBYA0012.forged` }));
    expect(lockedTo(res)).toBeNull();
  });
});

describe('driver caller lock', () => {
  it('keeps a driver caller (Ravi) on the desk and away from the lead APIs', async () => {
    for (const path of ['/', '/marketing', '/crm']) expect(lockedTo(await hit(path, true, 'DBYA0099')), path).toBe(`${BASE_PATH}/sales/workspace`);
    for (const path of ['/api/marketing/dataset', '/api/marketing/calls', '/api/marketing/drivers']) {
      expect((await hit(path, true, 'DBYA0099')).status, path).toBe(403);
    }
    for (const path of ['/sales/workspace', '/sales/api/drivers']) {
      const res = await hit(path, true, 'DBYA0099');
      expect(res.status, path).not.toBe(303);
      expect(res.status, path).not.toBe(403);
    }
  });
});

describe('one sign-in from the OS session', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    clearOsSessionCache();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('GATE_PASSWORD_MARKETING', 'm-pw');
    vi.stubEnv('GATE_PASSWORD_HR', 'h-pw');
    vi.stubEnv('ADMIN_SSO_SECRET', 'x'.repeat(40));
    vi.stubEnv('HEMPARSHWA_INTEGRATION_TOKEN', 'bearer');
    vi.stubEnv('SALES_SESSION_SECRET', 's'.repeat(40));
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(Response.json({ signedIn: true, sub: 'DBYA0001', name: 'A', admin: true, mods: [], logins: [] }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('lets an OS admin into a module without a password', async () => {
    const res = await proxy(request('/hr', { cookie: 'hos-session=tok' }));
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get('location')!).pathname).toBe(`${BASE_PATH}/hr`);
    expect(res.headers.getSetCookie().every((c) => c.includes('Max-Age=600;'))).toBe(true);
  });

  it('keeps a desk-only login on the desk (the OS ended their OS sign-in), its APIs limited to that person', async () => {
    fetchMock.mockResolvedValue(Response.json({ signedIn: false }));
    const cookie = `${SALES_SESSION_COOKIE}=${await salesSessionToken('DBYA0012', 'sales', 'Test')}; hos-session=tok`;
    expect(lockedTo(await proxy(request('/hr', { cookie })))).toBe(`${BASE_PATH}/sales/workspace`);
    const api = await proxy(request('/api/marketing/dataset', { cookie }));
    expect(api.headers.get('x-middleware-request-x-deepam-sales-only')).toBe('DBYA0012');
    expect(api.headers.getSetCookie()).toEqual([]);
  });

  it('lets someone who opened the desk from a module card into their other modules (Module Access decides)', async () => {
    const cookie = `${SALES_SESSION_COOKIE}=${await salesSessionToken('DBYA0012', 'sales', 'Test')}; hos-session=tok`;
    const res = await proxy(request('/hr', { cookie }));
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get('location')!).pathname).toBe(`${BASE_PATH}/hr`);
    // The desk itself still works on the desk login, limited to that person.
    const api = await proxy(request('/api/marketing/dataset', { cookie }));
    expect(api.headers.get('x-middleware-request-x-deepam-sales-only')).toBe('DBYA0012');
  });

  it('opens no desk for a session from before Auth Control (no desk on it)', async () => {
    fetchMock.mockResolvedValue(Response.json({ signedIn: false }));
    const cookie = `${SALES_SESSION_COOKIE}=${await salesSessionToken('DBYA0012')}`;
    const res = await proxy(request('/sales/workspace', { cookie }));
    expect(res.headers.getSetCookie().some((c) => c.startsWith(`${SALES_SESSION_COOKIE}=;`))).toBe(true);
  });
});

describe('what someone signed in from their OS session may do (phase 3c)', () => {
  const fetchMock = vi.fn();
  const access = {
    'deepambyananta/flow': { view: null },
    'deepambyananta/daily': { view: ['STR-001'] },
    'deepambyananta/crm': { view: ['STR-001'], export: ['STR-001'] },
    'deepambyananta/marketing': { view: null },
    'deepambyananta/hr': { view: null },
  };
  beforeEach(() => {
    clearOsSessionCache();
    vi.stubEnv('NODE_ENV', 'production');
    for (const m of ['OVERVIEW', 'CUSTOMER', 'MARKETING', 'HR', 'VENDOR', 'PARTNERS']) vi.stubEnv(`GATE_PASSWORD_${m}`, `${m}-pw`);
    vi.stubEnv('ADMIN_SSO_SECRET', 'x'.repeat(40));
    vi.stubEnv('HEMPARSHWA_INTEGRATION_TOKEN', 'bearer');
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(Response.json({ signedIn: true, sub: 'DBYA0077', name: 'V O', admin: false, mods: ['customer', 'hr', 'marketing', 'overview'], logins: [], access }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const jar = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const signIn = async () => jar(await proxy(request('/hr', { cookie: 'hos-session=tok' })));
  const sent = (res: Response) => res.headers.get('x-middleware-request-x-hem-access');

  it('refuses a view-only person\'s writes, server actions and downloads with 403', async () => {
    const cookie = await signIn();
    const write = await proxy(new NextRequest(new URL(`${BASE_PATH}/api/marketing/campaign-report`, 'http://localhost:3000'), { method: 'PUT', headers: { cookie }, nextConfig: { basePath: BASE_PATH } }));
    expect(write.status).toBe(403);
    expect((await write.json()).error).toMatch(/not change/);
    const action = await proxy(new NextRequest(new URL(`${BASE_PATH}/hr/employees/new`, 'http://localhost:3000'), { method: 'POST', headers: { cookie, 'next-action': 'abc' }, nextConfig: { basePath: BASE_PATH } }));
    expect(action.status).toBe(403);
    expect((await proxy(request('/hr/salespeople/export', { cookie }))).status).toBe(403);
    // Reading is fine, with the access handed on.
    const page = await proxy(request('/hr', { cookie }));
    expect(page.status).toBe(200);
    expect(JSON.parse(sent(page)!)).toMatchObject({ 'deepambyananta/hr': { view: null } });
  });

  it('follows a change in Auth Control within a minute, not when the 10-minute cookie runs out', async () => {
    const cookie = `${await signIn()}; hos-session=tok`;
    expect((await proxy(request('/hr', { cookie }))).status).toBe(200);
    // HR taken away in the OS; a minute later (the remembered answer has gone) the same cookies no longer open it.
    const rest = Object.fromEntries(Object.entries(access).filter(([k]) => k !== 'deepambyananta/hr'));
    fetchMock.mockResolvedValue(Response.json({ signedIn: true, sub: 'DBYA0077', name: 'V O', admin: false, mods: ['customer', 'marketing', 'overview'], logins: [], access: { ...rest, 'deepambyananta/hr': {} } }));
    clearOsSessionCache();
    const res = await proxy(request('/hr', { cookie }));
    expect(res.status).not.toBe(200);
  });

  it('refuses the very first API write too (signed in from OS on that request)', async () => {
    const res = await proxy(new NextRequest(new URL(`${BASE_PATH}/api/marketing/campaign-report`, 'http://localhost:3000'), { method: 'PUT', headers: { cookie: 'hos-session=tok' }, nextConfig: { basePath: BASE_PATH } }));
    expect(res.status).toBe(403);
    expect(res.headers.getSetCookie().some((c) => c.startsWith('gate_os='))).toBe(true);
  });

  it('shows a store-limited person only their store on /crm, /daily and the customer export', async () => {
    const cookie = await signIn();
    const crm = await proxy(request('/crm/buyers?store=JAYANAGAR', { cookie }));
    expect(new URL(crm.headers.get('x-middleware-rewrite')!).searchParams.get('store')).toBe('MG_ROAD');
    const all = await proxy(request('/crm', { cookie }));
    expect(new URL(all.headers.get('x-middleware-rewrite')!).searchParams.get('store')).toBe('MG_ROAD');
    const daily = await proxy(request('/daily?date=2026-12-01', { cookie }));
    const url = new URL(daily.headers.get('x-middleware-rewrite')!);
    expect(url.searchParams.get('store')).toBe('STR-001');
    expect(url.searchParams.get('date')).toBe('2026-12-01');
    const exp = await proxy(request('/api/customers/export?store=ONLINE', { cookie }));
    expect(new URL(exp.headers.get('x-middleware-rewrite')!).searchParams.get('store')).toBe('MG_ROAD');
    // Their own store needs no rewrite.
    expect((await proxy(request('/crm?store=MG_ROAD', { cookie }))).headers.get('x-middleware-rewrite')).toBeNull();
  });

  it('leaves someone signed in with a password, without the OS session, with full access', async () => {
    const form = await proxy(new NextRequest(new URL(`${BASE_PATH}/__gate`, 'http://localhost:3000'), {
      method: 'POST', body: new URLSearchParams({ m: 'marketing', next: '/marketing', password: 'MARKETING-pw' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' }, nextConfig: { basePath: BASE_PATH },
    }));
    const cookie = jar(form);
    const write = await proxy(new NextRequest(new URL(`${BASE_PATH}/api/marketing/campaign-report`, 'http://localhost:3000'), { method: 'PUT', headers: { cookie }, nextConfig: { basePath: BASE_PATH } }));
    expect(write.status).toBe(200);
    expect(sent(write)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('drops an access header the browser sent', async () => {
    const form = await proxy(new NextRequest(new URL(`${BASE_PATH}/__gate`, 'http://localhost:3000'), {
      method: 'POST', body: new URLSearchParams({ m: 'hr', next: '/hr', password: 'HR-pw' }),
      headers: { 'content-type': 'application/x-www-form-urlencoded' }, nextConfig: { basePath: BASE_PATH },
    }));
    const res = await proxy(request('/hr', { cookie: jar(form), 'x-hem-access': '{}' }));
    expect(res.status).toBe(200);
    // Overridden request headers are listed here; the forged one is deleted, not passed on.
    expect(res.headers.get('x-middleware-override-headers')?.split(',')).not.toContain('x-hem-access');
    expect(sent(res)).toBeNull();
  });
});

