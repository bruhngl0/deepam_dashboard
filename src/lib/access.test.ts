import { describe, expect, it } from 'vitest';
import {
  can, canEverywhere, cleanAccess, crmStore, decide, locationsFor, narrowStores, osLocation, PAGES, pageOf, parseAccess, PATHS,
  scopedStoreParam, sectionOf, serializeAccess, storesFor, type Access,
} from './access';

const limited: Access = {
  [PATHS.crm]: { view: ['STR-001'], edit: ['STR-001'], export: ['STR-001', 'STR-002'] },
  [PATHS.daily]: { view: ['STR-002', 'EXHIBITION'] },
  [PATHS.hr]: { view: null },
  [PATHS.marketing]: { view: null, edit: null },
  [PATHS.partners]: { view: null, edit: null },
  [PATHS.calldesk]: {},
};

describe('access header', () => {
  it('reads no header as full access, and what the proxy wrote back as it was', () => {
    expect(parseAccess(null)).toBeNull();
    expect(parseAccess(undefined)).toBeNull();
    expect(parseAccess('')).toBeNull();
    expect(parseAccess(serializeAccess(limited))).toEqual(limited);
  });
  it('fails closed on a header it cannot read', () => {
    expect(parseAccess('not json')).toEqual({});
    expect(parseAccess('[1,2]')).toEqual({});
    expect(can(parseAccess('{"x":'), PATHS.hr, 'view')).toBe(false);
  });
  it('drops malformed entries', () => {
    expect(cleanAccess({ a: { view: null, edit: 'all', export: ['S', 3], bogus: null }, b: 5 })).toEqual({ a: { view: null, export: ['S'] } });
  });
});

describe('can / locationsFor', () => {
  it('allows everything when not limited', () => {
    expect(can(null, PATHS.partners, 'approve')).toBe(true);
    expect(can(null, PATHS.crm, 'edit', null)).toBe(true);
    expect(locationsFor(null, PATHS.crm, 'view')).toBeNull();
  });
  it('treats a missing action as not allowed', () => {
    expect(can(limited, PATHS.hr, 'edit')).toBe(false);
    expect(can(limited, PATHS.partners, 'approve')).toBe(false);
    expect(can(limited, PATHS.vendor, 'view')).toBe(false);
    expect(can(limited, PATHS.calldesk, 'edit')).toBe(false);
    expect(locationsFor(limited, PATHS.hr, 'edit')).toEqual([]);
  });
  it('limits by location', () => {
    expect(can(limited, PATHS.crm, 'edit')).toBe(true);
    expect(can(limited, PATHS.crm, 'edit', 'STR-001')).toBe(true);
    expect(can(limited, PATHS.crm, 'edit', 'STR-002')).toBe(false);
    // A record with no store is view-only for someone limited to stores.
    expect(can(limited, PATHS.crm, 'edit', null)).toBe(false);
    expect(can(limited, PATHS.marketing, 'edit', null)).toBe(true);
    expect(locationsFor(limited, PATHS.crm, 'export')).toEqual(['STR-001', 'STR-002']);
    expect(locationsFor(limited, PATHS.hr, 'view')).toBeNull();
    expect(canEverywhere(limited, PATHS.crm, 'edit')).toBe(false);
    expect(canEverywhere(limited, PATHS.marketing, 'edit')).toBe(true);
  });
});

describe('OS locations and CRM stores', () => {
  it('maps OS location ids to CRM store codes and Store IDs', () => {
    expect(crmStore('STR-001')).toEqual({ code: 'MG_ROAD', storeId: 'STR-001' });
    expect(crmStore('STR-002')).toEqual({ code: 'JAYANAGAR', storeId: 'STR-002' });
    expect(crmStore('STR-003')).toEqual({ code: 'ONLINE', storeId: 'STR-003' });
    expect(crmStore('EXHIBITION')).toEqual({ code: 'EXHIBITION', storeId: 'STR-007' });
    expect(crmStore('STR-999')).toBeNull();
    expect(storesFor(['STR-002', 'STR-001', 'NOPE'], 'code')).toEqual(['JAYANAGAR', 'MG_ROAD']);
    expect(storesFor(['EXHIBITION'], 'storeId')).toEqual(['STR-007']);
    expect(storesFor(null, 'code')).toBeNull();
  });
  it('maps CRM stores back to OS ids', () => {
    expect(osLocation('MG_ROAD')).toBe('STR-001');
    expect(osLocation('STR-007')).toBe('EXHIBITION');
    expect(osLocation('EXHIBITION')).toBe('EXHIBITION');
    expect(osLocation(null)).toBeNull();
    expect(osLocation('KN_JUHU')).toBeNull();
  });
  it('narrows a store filter to the allowed stores', () => {
    expect(narrowStores(null, null)).toBeNull();
    expect(narrowStores('A,B', null)).toBe('A,B');
    expect(narrowStores(null, ['MG_ROAD'])).toBe('MG_ROAD');
    expect(narrowStores('JAYANAGAR', ['MG_ROAD'])).toBe('MG_ROAD');
    expect(narrowStores('JAYANAGAR,MG_ROAD', ['MG_ROAD', 'ONLINE'])).toBe('MG_ROAD');
    expect(narrowStores(null, ['MG_ROAD', 'ONLINE'])).toBe('MG_ROAD,ONLINE');
  });
  it('gives each by-location request the right stores', () => {
    expect(scopedStoreParam(limited, '/crm/buyers', null)).toBe('MG_ROAD');
    expect(scopedStoreParam(limited, '/daily', 'STR-001')).toBe('STR-002,STR-007');
    expect(scopedStoreParam(limited, '/api/customers/export', 'JAYANAGAR')).toBe('JAYANAGAR');
    expect(scopedStoreParam(limited, '/hr', 'MG_ROAD')).toBe('MG_ROAD');
    expect(scopedStoreParam(null, '/crm', null)).toBeNull();
  });
});

describe('decide', () => {
  it('knows which tree path a request is', () => {
    expect(sectionOf('/crm/worklist')).toBe(PATHS.crm);
    expect(sectionOf('/api/outreach/contact')).toBe(PATHS.crm);
    expect(sectionOf('/api/import/vendor-stock/commit')).toBe(PATHS.vendor);
    expect(sectionOf('/marketing-team')).toBe(PATHS.marketing);
    expect(sectionOf('/sales/workspace')).toBeNull();
    expect(sectionOf('/api/integration/ids')).toBeNull();
  });
  it('lets anyone not limited do anything', () => {
    expect(decide(null, '/hr', 'POST')).toMatchObject({ ok: true });
  });
  it('refuses writes without edit, but not read-only POSTs', () => {
    expect(decide(limited, '/hr/employees/new', 'POST').ok).toBe(false);
    expect(decide(limited, '/hr/employees/import/upload', 'POST').ok).toBe(false);
    expect(decide(limited, '/api/import/vendor-stock/commit', 'POST').ok).toBe(false);
    expect(decide({ ...limited, [PATHS.vendor]: { view: null } }, '/api/import/vendor-stock/preview', 'POST').ok).toBe(true);
    expect(decide(limited, '/api/marketing/campaign-report', 'PUT').ok).toBe(true);
  });
  it('needs edit everywhere for imports', () => {
    expect(decide(limited, '/api/import/master-sheet/commit', 'POST').ok).toBe(false);
    expect(decide({ ...limited, [PATHS.crm]: { view: null, edit: null } }, '/api/import/master-sheet/commit', 'POST').ok).toBe(true);
  });
  it('needs export for downloads', () => {
    expect(decide(limited, '/hr/salespeople/export', 'GET')).toMatchObject({ ok: false, status: 403 });
    expect(decide(limited, '/partners/payouts/export', 'GET').ok).toBe(false);
    expect(decide(limited, '/api/customers/export', 'GET')).toMatchObject({ ok: true, scopeStore: true });
  });
  it('needs view to open a section, and narrows the by-location ones', () => {
    expect(decide(limited, '/vendor', 'GET').ok).toBe(false);
    expect(decide(limited, '/crm', 'GET')).toMatchObject({ ok: true, scopeStore: true });
    expect(decide(limited, '/daily', 'GET')).toMatchObject({ ok: true, scopeStore: true });
    expect(decide(limited, '/hr', 'GET')).toMatchObject({ ok: true, scopeStore: false });
  });
  it('lets partner changes through with edit or approve (the action decides which)', () => {
    expect(decide(limited, '/partners/list', 'POST').ok).toBe(true);
    expect(decide({ [PATHS.partners]: { view: null, approve: null } }, '/partners/list', 'POST').ok).toBe(true);
    expect(decide({ [PATHS.partners]: { view: null } }, '/partners/list', 'POST').ok).toBe(false);
  });
});

describe('pages (owner, 4 Dec 2026)', () => {
  const only = (page: string, node: Record<string, string[] | null>) => ({ 'deepambyananta/hr': {}, [page]: node }) as Access;
  it('a page OS did not send takes its module (older OS)', () => {
    const g = { 'deepambyananta/hr': { view: null } } as Access;
    expect(can(g, PAGES.hrAttendance, 'view')).toBe(true);
    expect(decide(g, '/hr/attendance', 'GET')).toMatchObject({ ok: true });
  });
  it('one page only: that page opens, the others do not', () => {
    const g = only(PAGES.hrAttendance, { view: null });
    expect(decide(g, '/hr/attendance', 'GET')).toMatchObject({ ok: true, page: PAGES.hrAttendance });
    expect(decide(g, '/hr/employees', 'GET')).toMatchObject({ ok: false, redirect: '/hr/attendance' });
    expect(decide(g, '/hr', 'GET')).toMatchObject({ ok: false, redirect: '/hr/attendance' });
    expect(decide(g, '/hr/attendance', 'POST').ok).toBe(false); // view only
  });
  it('page rows sent by OS win over the module', () => {
    const g = { 'deepambyananta/hr': { view: null, edit: null }, [PAGES.hrIncentives]: { view: null } } as Access;
    expect(can(g, PAGES.hrIncentives, 'edit')).toBe(false);
    expect(decide(g, '/hr/incentives', 'POST').ok).toBe(false);
  });
  it('Marketing sections follow ?module=', () => {
    const g = { 'deepambyananta/marketing': {}, [PAGES.mktLeads]: { view: null, edit: null } } as Access;
    expect(pageOf('/marketing', 'leads')).toBe(PAGES.mktLeads);
    expect(decide(g, '/marketing', 'GET', 'leads')).toMatchObject({ ok: true });
    expect(decide(g, '/marketing', 'GET', 'campaigns')).toMatchObject({ ok: false, redirect: '/marketing?module=leads' });
    expect(decide(g, '/marketing/leads/12', 'GET')).toMatchObject({ ok: true });
    // the shared marketing APIs take any marketing page
    expect(decide(g, '/api/marketing/dataset', 'GET')).toMatchObject({ ok: true });
    expect(decide(g, '/api/marketing/calls', 'POST')).toMatchObject({ ok: true });
  });
  it('partners: a partner page belongs to Partners, payouts to Settlements', () => {
    expect(pageOf('/partners/APR-00001')).toBe(PAGES.ptPartners);
    expect(pageOf('/partners/payouts/export')).toBe(PAGES.ptSettlements);
    expect(pageOf('/partners')).toBe(PAGES.ptOverview);
  });
  it('the customer export takes export on any Customer Intelligence page, at its stores', () => {
    const g = { 'deepambyananta/crm': {}, [PAGES.crmCustomers]: { view: ['STR-001'], export: ['STR-001'] } } as Access;
    expect(decide(g, '/api/customers/export', 'GET')).toMatchObject({ ok: true, scopeStore: true });
    expect(scopedStoreParam(g, '/api/customers/export', null)).toBe('MG_ROAD');
    expect(scopedStoreParam(g, '/crm/buyers', 'MG_ROAD,JAYANAGAR')).toBe('MG_ROAD');
    expect(decide(g, '/crm', 'GET')).toMatchObject({ ok: false, redirect: '/crm/buyers' });
  });
});

describe('Vendor Intelligence pages in the CRM (owner, 4 Dec 2026)', () => {
  it('maps each /vendor route to its page', () => {
    expect(pageOf('/vendor')).toBe(PAGES.vOverview);
    expect(pageOf('/vendor/customer-insights')).toBe(PAGES.vCustomerHub);
    expect(pageOf('/api/import/vendor-stock/commit')).toBe(PAGES.vImport);
  });
  it('one page only: others go to it; with an older OS the module covers every page', () => {
    const one = { [PAGES.vDemand]: { view: null } };
    expect(decide(one, '/vendor/demand', 'GET')).toMatchObject({ ok: true });
    expect(decide(one, '/vendor/vendors', 'GET')).toMatchObject({ ok: false, redirect: '/vendor/demand' });
    expect(decide(one, '/api/import/vendor-stock/commit', 'POST')).toMatchObject({ ok: false });
    const old = { 'deepambyananta/vendorintelligence': { view: null, edit: null } };
    expect(decide(old, '/vendor/import', 'GET')).toMatchObject({ ok: true });
    expect(can(old, PAGES.vImport, 'edit')).toBe(true);
  });
});
