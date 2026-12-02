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
  if (sales) headers.set('cookie', `${SALES_SESSION_COOKIE}=${await salesSessionToken(employee)}`);
  return proxy(request(path, headers));
}
const lockedTo = (res: Response) => (res.status === 303 ? new URL(res.headers.get('location')!).pathname : null);

describe('salesperson lock', () => {
  it('sends a calling-desk login from the hub and every module back to the desk', async () => {
    for (const path of ['/', '/flow', '/daily', '/hr', '/hr/employees', '/crm', '/crm/buyers', '/marketing', '/marketing-team', '/vendor', '/partners', '/store-manager', '/__gate']) {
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

  it('keeps a calling-desk login on the desk, its APIs limited to that person, without asking OS', async () => {
    const cookie = `${SALES_SESSION_COOKIE}=${await salesSessionToken('DBYA0012')}; hos-session=tok`;
    expect(lockedTo(await proxy(request('/hr', { cookie })))).toBe(`${BASE_PATH}/sales/workspace`);
    const api = await proxy(request('/api/marketing/dataset', { cookie }));
    expect(api.headers.get('x-middleware-request-x-deepam-sales-only')).toBe('DBYA0012');
    expect(api.headers.getSetCookie()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
