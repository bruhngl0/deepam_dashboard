/**
 * What the person may do here, from Hemparshwa OS's permission tree (phase 3c).
 *
 * Someone signed in through their OS session (site-gate.ts, osSignIn) carries the `access` OS answered for them: per
 * tree path, the actions they may take (view, edit, approve, export), each for every location (null) or for some
 * location ids only (OS's: STR-001 MG Road, STR-002 Jayanagar, STR-003 Online, EXHIBITION). The proxy reads it from the
 * signed `gate_os` cookie and hands it on in ACCESS_HEADER (after dropping any copy the browser sent). No header means
 * full access: everyone signed in another way (module passwords, the admin pass, the calling desk, ...) keeps
 * everything, exactly as before.
 *
 * Everything here is pure and edge-safe (the proxy uses it), except `currentAccess` / `refuse`, which read the request
 * headers in pages, server actions and route handlers.
 */

export const ACCESS_HEADER = 'x-hem-access';
/** The tree path of the page a request belongs to (pages below), set by the proxy for limited people only. */
export const PAGE_HEADER = 'x-hem-page';

export type Action = 'view' | 'edit' | 'approve' | 'export';
/** Per action: null = every location, a list = those OS location ids only. A missing action is not allowed. */
export type NodeAccess = Partial<Record<Action, string[] | null>>;
/** Tree path → what is allowed there. */
export type Access = Record<string, NodeAccess>;
/** null: full access (not limited by OS). */
export type Grant = Access | null;

/** The parts of the tree CRM acts on (OS lib/sso.ts APP_PATHS.crm). */
export const PATHS = {
  flow: 'deepambyananta/flow',
  daily: 'deepambyananta/daily',
  crm: 'deepambyananta/crm',
  calldesk: 'deepambyananta/sales/calldesk',
  driverdesk: 'deepambyananta/sales/driverdesk',
  marketing: 'deepambyananta/marketing',
  hr: 'deepambyananta/hr',
  vendor: 'deepambyananta/vendorintelligence',
  partners: 'anantapartners/partners',
} as const;
export type TreePath = (typeof PATHS)[keyof typeof PATHS];

/**
 * Each module's pages (OS registry submodules, owner 4 Dec 2026): the header tabs. A permission on the module covers
 * every page; one on a page covers that page only. Before OS sent pages, a page took its module's access (nodeOf).
 */
export const PAGES = {
  crmHome: 'deepambyananta/crm/home', crmCustomers: 'deepambyananta/crm/customers', crmInsights: 'deepambyananta/crm/insights',
  crmAnalysis: 'deepambyananta/crm/analysis', crmImport: 'deepambyananta/crm/import',
  mktOverview: 'deepambyananta/marketing/overview', mktLeads: 'deepambyananta/marketing/leads', mktCampaigns: 'deepambyananta/marketing/campaigns',
  mktTeam: 'deepambyananta/marketing/team', mktDrivers: 'deepambyananta/marketing/drivers',
  hrOverview: 'deepambyananta/hr/overview', hrEmployees: 'deepambyananta/hr/employees', hrPerformance: 'deepambyananta/hr/performance',
  hrAttendance: 'deepambyananta/hr/attendance', hrCounterTargets: 'deepambyananta/hr/countertargets', hrIncentives: 'deepambyananta/hr/incentives',
  ptOverview: 'anantapartners/partners/overview', ptPartners: 'anantapartners/partners/partners', ptReferrals: 'anantapartners/partners/referrals',
  ptControls: 'anantapartners/partners/controls', ptSettlements: 'anantapartners/partners/settlements', ptPrograms: 'anantapartners/partners/programs',
  ptRules: 'anantapartners/partners/rules',
  // Vendor Intelligence's pages in the CRM; its catalog and import also live in the Vendor Intelligence app.
  vOverview: 'deepambyananta/vendorintelligence/overview', vVendors: 'deepambyananta/vendorintelligence/vendors',
  vPurchases: 'deepambyananta/vendorintelligence/purchases', vPerformance: 'deepambyananta/vendorintelligence/performance',
  vCustomerHub: 'deepambyananta/vendorintelligence/customerhub', vDemand: 'deepambyananta/vendorintelligence/demand',
  vImport: 'deepambyananta/vendorintelligence/import',
} as const;
export type PagePath = (typeof PAGES)[keyof typeof PAGES];

/** Where each page opens (inside the app), and its name. */
export const PAGE_INFO: Record<PagePath, { href: string; name: string }> = {
  [PAGES.crmHome]: { href: '/crm', name: 'Home' }, [PAGES.crmCustomers]: { href: '/crm/buyers', name: 'Customers' },
  [PAGES.crmInsights]: { href: '/crm/insights', name: 'Insights' }, [PAGES.crmAnalysis]: { href: '/crm/analysis', name: 'Analysis' },
  [PAGES.crmImport]: { href: '/crm/import', name: 'Import' },
  [PAGES.mktOverview]: { href: '/marketing', name: 'Overview' }, [PAGES.mktLeads]: { href: '/marketing?module=leads', name: 'Leads' },
  [PAGES.mktCampaigns]: { href: '/marketing?module=campaigns', name: 'Campaigns' }, [PAGES.mktTeam]: { href: '/marketing?module=team', name: 'Team performance' },
  [PAGES.mktDrivers]: { href: '/marketing?module=drivers', name: 'Drivers' },
  [PAGES.hrOverview]: { href: '/hr', name: 'Overview' }, [PAGES.hrEmployees]: { href: '/hr/employees', name: 'Employees' },
  [PAGES.hrPerformance]: { href: '/hr/performance', name: 'Performance' }, [PAGES.hrAttendance]: { href: '/hr/attendance', name: 'Attendance' },
  [PAGES.hrCounterTargets]: { href: '/hr/counter-targets', name: 'Counter targets' }, [PAGES.hrIncentives]: { href: '/hr/incentives', name: 'Incentives' },
  [PAGES.ptOverview]: { href: '/partners', name: 'Overview' }, [PAGES.ptPartners]: { href: '/partners/list', name: 'Partners' },
  [PAGES.ptReferrals]: { href: '/partners/referrals', name: 'Referrals' }, [PAGES.ptControls]: { href: '/partners/controls', name: 'Controls' },
  [PAGES.ptSettlements]: { href: '/partners/settlements', name: 'Settlements' }, [PAGES.ptPrograms]: { href: '/partners/programs', name: 'Programs' },
  [PAGES.ptRules]: { href: '/partners/rules', name: 'Rules' },
  [PAGES.vOverview]: { href: '/vendor', name: 'Overview' }, [PAGES.vVendors]: { href: '/vendor/vendors', name: 'Vendors' },
  [PAGES.vPurchases]: { href: '/vendor/purchases', name: 'Purchases' }, [PAGES.vPerformance]: { href: '/vendor/performance', name: 'Performance' },
  [PAGES.vCustomerHub]: { href: '/vendor/customer-insights', name: 'Customer hub' }, [PAGES.vDemand]: { href: '/vendor/demand', name: 'Demand' },
  [PAGES.vImport]: { href: '/vendor/import', name: 'Import' },
};

const ALL_PAGES = Object.values(PAGES) as PagePath[];
/** The module a page belongs to. */
export const moduleOf = (page: string) => page.slice(0, page.lastIndexOf('/'));
const isPage = (path: string): path is PagePath => (ALL_PAGES as string[]).includes(path);
/** A module's pages. */
export const pagesOf = (module: string): PagePath[] => ALL_PAGES.filter((p) => moduleOf(p) === module);

/** What is allowed on a path. A page OS did not send (OS before 4 Dec 2026) takes its module's access. */
function nodeOf(grant: Access, path: string): NodeAccess | undefined {
  if (path in grant) return grant[path];
  return isPage(path) ? grant[moduleOf(path)] : undefined;
}

const ACTIONS: readonly Action[] = ['view', 'edit', 'approve', 'export'];

/** Keeps only well-formed entries; anything odd counts as not allowed. */
export function cleanAccess(value: unknown): Access | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: Access = {};
  for (const [path, node] of Object.entries(value as Record<string, unknown>)) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) continue;
    const clean: NodeAccess = {};
    for (const action of ACTIONS) {
      const v = (node as Record<string, unknown>)[action];
      if (v === null) clean[action] = null;
      else if (Array.isArray(v)) clean[action] = v.filter((x): x is string => typeof x === 'string');
    }
    out[path] = clean;
  }
  return out;
}

/**
 * The header as the proxy set it. Absent: full access. Present but unreadable: nothing allowed (it can only come from
 * the proxy, so this never happens in practice; failing closed is the safe side).
 */
export function parseAccess(header: string | null | undefined): Grant {
  if (header === null || header === undefined || header === '') return null;
  try {
    return cleanAccess(JSON.parse(header)) ?? {};
  } catch {
    return {};
  }
}

export const serializeAccess = (access: Access) => JSON.stringify(access);

/**
 * Whether `action` is allowed on `path`. With `location` (an OS location id, or null for a record with no store): only
 * when the action covers every location or that one. A limited person's record with no store is view-only.
 */
export function can(grant: Grant, path: string, action: Action, location?: string | null): boolean {
  if (!grant) return true;
  const allowed = nodeOf(grant, path)?.[action];
  if (allowed === undefined) return false;
  if (allowed === null) return true;
  if (location === undefined) return allowed.length > 0;
  return !!location && allowed.includes(location);
}

/** The OS location ids `action` on `path` is limited to: null = every location (or not limited), [] = none. */
export function locationsFor(grant: Grant, path: string, action: Action): string[] | null {
  if (!grant) return null;
  const allowed = nodeOf(grant, path)?.[action];
  if (allowed === undefined) return [];
  return allowed;
}

/** Allowed on the module or on any one of its pages (what the module's shared lookups and downloads need). */
export const canAnyPage = (grant: Grant, module: string, action: Action, location?: string | null) =>
  can(grant, module, action, location) || pagesOf(module).some((p) => can(grant, p, action, location));

/** The locations an action is allowed at on the module or any of its pages: null = every location. */
export function locationsAnyPage(grant: Grant, module: string, action: Action): string[] | null {
  const lists = [module, ...pagesOf(module)].map((p) => locationsFor(grant, p, action));
  if (lists.some((l) => l === null)) return null;
  return [...new Set(lists.flat() as string[])].sort();
}

/** Allowed at every location (bulk changes such as imports need this). */
export const canEverywhere = (grant: Grant, path: string, action: Action) => can(grant, path, action) && locationsFor(grant, path, action) === null;

// ── Stores ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * OS location id → CRM's store: `code` (stores.code, what /crm's filter and SQL use) and `storeId` (stores.store_code,
 * the shared Store ID that /daily uses). OS numbers Exhibition by the word EXHIBITION; CRM's Exhibition store is
 * STR-007. Any other STR-xxx is the same Store ID in both (CRM's code for it is unknown here, so /crm cannot pick it).
 */
const OS_STORES: Record<string, { code: string; storeId: string }> = {
  'STR-001': { code: 'MG_ROAD', storeId: 'STR-001' },
  'STR-002': { code: 'JAYANAGAR', storeId: 'STR-002' },
  'STR-003': { code: 'ONLINE', storeId: 'STR-003' },
  'STR-004': { code: 'SHUBH_CONVENTION', storeId: 'STR-004' },
  'STR-005': { code: 'BLVD_COLLECTION', storeId: 'STR-005' },
  'STR-006': { code: 'THE_RESIDENCY_CHENNAI', storeId: 'STR-006' },
  EXHIBITION: { code: 'EXHIBITION', storeId: 'STR-007' },
};

/** CRM's store for an OS location id, or null when CRM has no such store. */
export function crmStore(osId: string): { code: string; storeId: string } | null {
  return OS_STORES[osId] ?? null;
}

/** The OS location id of a CRM store, given its code (MG_ROAD) or Store ID (STR-001); null when unknown or blank. */
export function osLocation(store: string | null | undefined): string | null {
  if (!store) return null;
  for (const [osId, s] of Object.entries(OS_STORES)) if (s.code === store || s.storeId === store) return osId;
  return null;
}

/** CRM store codes (`code`) or Store IDs (`storeId`) for some OS location ids; null passes through as "every store". */
export function storesFor(osIds: string[] | null, form: 'code' | 'storeId'): string[] | null {
  if (osIds === null) return null;
  return [...new Set(osIds.map((id) => crmStore(id)?.[form]).filter((x): x is string => !!x))].sort();
}

/**
 * A `?store=` value narrowed to `allowed` (CRM codes or IDs; null = every store, nothing changes): the picked stores that
 * are allowed, or every allowed store when none of the picked ones is. Returns the new comma-joined value.
 */
export function narrowStores(picked: string | null | undefined, allowed: string[] | null): string | null {
  const list = (picked ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (allowed === null) return list.length ? list.join(',') : null;
  const kept = list.filter((s) => allowed.includes(s));
  return (kept.length ? kept : allowed).join(',');
}

// ── Which part of the app a request is ──────────────────────────────────────────────────────────────────────────────

const under = (pathname: string, ...prefixes: string[]) => prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** The tree path a page or route belongs to (pathname inside the app, no basePath); null for the rest. */
export function sectionOf(pathname: string): TreePath | null {
  if (under(pathname, '/flow')) return PATHS.flow;
  if (under(pathname, '/daily')) return PATHS.daily;
  if (under(pathname, '/crm', '/api/customers', '/api/outreach', '/api/campaigns')) return PATHS.crm;
  if (under(pathname, '/api/import/master-sheet', '/api/import/existing-customers', '/api/import/channel-leads', '/api/import/instagram-leads', '/api/import/hemparshwa-sync')) return PATHS.crm;
  if (under(pathname, '/marketing', '/marketing-team', '/api/marketing')) return PATHS.marketing;
  if (under(pathname, '/hr')) return PATHS.hr;
  if (under(pathname, '/vendor', '/api/import/vendor-stock')) return PATHS.vendor;
  if (under(pathname, '/partners')) return PATHS.partners;
  return null;
}

/**
 * The page a request belongs to (pathname inside the app; `section` = Marketing's ?module=), or null for the module's
 * shared routes (lookups, the customer export) and modules without pages.
 */
export function pageOf(pathname: string, section?: string | null): PagePath | null {
  if (under(pathname, '/crm/buyers')) return PAGES.crmCustomers;
  if (under(pathname, '/crm/insights')) return PAGES.crmInsights;
  if (under(pathname, '/crm/analysis')) return PAGES.crmAnalysis;
  if (under(pathname, '/crm/import', '/api/import/master-sheet', '/api/import/existing-customers', '/api/import/channel-leads', '/api/import/instagram-leads', '/api/import/hemparshwa-sync')) return PAGES.crmImport;
  if (under(pathname, '/crm', '/api/outreach')) return PAGES.crmHome;
  if (under(pathname, '/marketing/leads')) return PAGES.mktLeads;
  if (under(pathname, '/marketing/campaign')) return PAGES.mktCampaigns;
  if (under(pathname, '/marketing-team')) return PAGES.mktTeam;
  if (pathname === '/marketing') {
    return ({ leads: PAGES.mktLeads, campaigns: PAGES.mktCampaigns, team: PAGES.mktTeam, drivers: PAGES.mktDrivers } as Record<string, PagePath>)[section ?? ''] ?? PAGES.mktOverview;
  }
  if (under(pathname, '/hr/employees')) return PAGES.hrEmployees;
  if (under(pathname, '/hr/performance', '/hr/salespeople')) return PAGES.hrPerformance;
  if (under(pathname, '/hr/attendance')) return PAGES.hrAttendance;
  if (under(pathname, '/hr/counter-targets')) return PAGES.hrCounterTargets;
  if (under(pathname, '/hr/incentives')) return PAGES.hrIncentives;
  if (pathname === '/hr') return PAGES.hrOverview;
  if (under(pathname, '/partners/referrals')) return PAGES.ptReferrals;
  if (under(pathname, '/partners/controls')) return PAGES.ptControls;
  if (under(pathname, '/partners/settlements', '/partners/payouts')) return PAGES.ptSettlements;
  if (under(pathname, '/partners/programs')) return PAGES.ptPrograms;
  if (under(pathname, '/partners/rules')) return PAGES.ptRules;
  if (pathname === '/partners') return PAGES.ptOverview;
  if (under(pathname, '/partners')) return PAGES.ptPartners; // the list and each partner's page
  if (under(pathname, '/vendor/vendors')) return PAGES.vVendors;
  if (under(pathname, '/vendor/purchases')) return PAGES.vPurchases;
  if (under(pathname, '/vendor/performance')) return PAGES.vPerformance;
  if (under(pathname, '/vendor/customer-insights')) return PAGES.vCustomerHub;
  if (under(pathname, '/vendor/demand')) return PAGES.vDemand;
  if (under(pathname, '/vendor/import', '/api/import/vendor-stock')) return PAGES.vImport;
  if (pathname === '/vendor') return PAGES.vOverview;
  return null;
}

/** Downloads: need `export`. */
const EXPORTS = ['/api/customers/export', '/hr/salespeople/export', '/partners/payouts/export'];
/** POSTs that only read (an uploaded file is parsed and shown back; nothing is written): view is enough. */
const READ_ONLY_POSTS = [
  '/api/import/master-sheet/preview', '/api/import/existing-customers/preview', '/api/import/channel-leads/preview',
  '/api/import/instagram-leads/preview', '/api/import/vendor-stock/preview',
];
/** Bulk writes across every store: need edit at every location. */
const BULK_WRITES = [
  '/api/import/master-sheet/commit', '/api/import/existing-customers/commit', '/api/import/channel-leads/commit',
  '/api/import/instagram-leads/commit', '/api/import/hemparshwa-sync', '/api/campaigns/code',
];

export type Decision =
  | { ok: true; scopeStore?: boolean; page?: string }
  | { ok: false; status: 403; message: string; redirect?: string };

const NAMES: Record<string, string> = {
  [PATHS.flow]: 'the Overview', [PATHS.daily]: 'the Daily dashboard', [PATHS.crm]: 'Customer Intelligence',
  [PATHS.marketing]: 'Marketing Intelligence', [PATHS.hr]: 'HR Intelligence', [PATHS.vendor]: 'Vendor Intelligence',
  [PATHS.partners]: 'the Partner Network',
};
const deny = (message: string): Decision => ({ ok: false, status: 403, message });

/**
 * The proxy's check for a limited person (grant not null): refuse what they may not do, and for the by-location lists
 * whether their `?store=` value must be narrowed (scopedStoreParam). Finer checks (which partner decision, which record's store) are in the
 * actions and routes themselves.
 */
export function decide(grant: Grant, pathname: string, method: string, section?: string | null): Decision {
  if (!grant) return { ok: true };
  const mod = sectionOf(pathname);
  if (!mod) return { ok: true };
  // A page checks its own row; the mod's shared routes take any page of the mod.
  const page = pageOf(pathname, section);
  const at = page ?? mod;
  const has = (action: Action) => (page ? can(grant, page, action) : canAnyPage(grant, mod, action));
  const everywhere = (action: Action) => (page ? canEverywhere(grant, page, action) : locationsAnyPage(grant, mod, action) === null && canAnyPage(grant, mod, action));
  const name = page ? `${NAMES[mod] ?? 'this mod'} › ${PAGE_INFO[page].name}` : (NAMES[mod] ?? 'this mod');
  const reading = method === 'GET' || method === 'HEAD';

  if (!has('view')) {
    // The mod's first page, or a section, they may not open: to the first page they may.
    const other = page && reading ? pagesOf(mod).find((p) => can(grant, p, 'view')) : undefined;
    return { ...deny(`You do not have access to ${name}.`), ...(other ? { redirect: PAGE_INFO[other].href } : {}) } as Decision;
  }

  if (EXPORTS.includes(pathname)) {
    if (!has('export')) return deny(`You can view ${name} but not download from it.`);
    return { ok: true, scopeStore: pathname === '/api/customers/export', page: at };
  }

  if (!reading && !READ_ONLY_POSTS.includes(pathname)) {
    if (mod === PATHS.partners) {
      // Which decision needs approve is known only inside the action (partners/actions.ts); here, either will do.
      if (!has('edit') && !has('approve')) return deny(`You can view ${name} but not change it.`);
    } else if (!has('edit')) {
      return deny(`You can view ${name} but not change it.`);
    } else if (BULK_WRITES.includes(pathname) && !everywhere('edit')) {
      return deny('Imports change every store: they need edit access at every location.');
    }
    return { ok: true, page: at };
  }

  // By-location lists: the store filter keeps only the person's stores.
  return { ok: true, scopeStore: mod === PATHS.crm || mod === PATHS.daily, page: at };
}

/**
 * The `?store=` value a by-location request should carry: `picked` narrowed to the stores of the action that request
 * needs (view for lists, export for the customer export), on its page (or any page for the mod's shared routes).
 * Unchanged (`picked`) when not limited.
 */
export function scopedStoreParam(grant: Grant, pathname: string, picked: string | null): string | null {
  const mod = sectionOf(pathname);
  if (!grant || (mod !== PATHS.crm && mod !== PATHS.daily)) return picked;
  const action: Action = EXPORTS.includes(pathname) ? 'export' : 'view';
  const page = pageOf(pathname);
  const allowed = storesFor(page ? locationsFor(grant, page, action) : locationsAnyPage(grant, mod, action), mod === PATHS.daily ? 'storeId' : 'code');
  return narrowStores(picked, allowed);
}

// ── In pages, server actions and route handlers ─────────────────────────────────────────────────────────────────────

/** This request's grant (null = full access). Reads the header the proxy set. */
export async function currentAccess(): Promise<Grant> {
  const { headers } = await import('next/headers');
  return parseAccess((await headers()).get(ACCESS_HEADER));
}

/** The page this request belongs to (set by the proxy), or `fallback` (the module) when none or not limited. */
export async function currentPage(fallback: string): Promise<string> {
  const { headers } = await import('next/headers');
  return (await headers()).get(PAGE_HEADER) || fallback;
}
/** A route handler's page, from its Request. */
export const requestPage = (req: Request, fallback: string) => req.headers.get(PAGE_HEADER) || fallback;

/** A route handler's grant, from its Request. */
export const requestAccess = (req: Request): Grant => parseAccess(req.headers.get(ACCESS_HEADER));

/** A 403 for a route handler. */
export const forbidden = (message = 'You do not have access to do this.') =>
  Response.json({ error: message }, { status: 403, headers: { 'Cache-Control': 'no-store' } });

export class AccessDenied extends Error {}

/** For server actions: throws AccessDenied unless the action is allowed. */
export async function requireCan(path: string, action: Action, location?: string | null, message?: string): Promise<void> {
  if (!can(await currentAccess(), path, action, location)) {
    throw new AccessDenied(message ?? `You do not have ${action} access here.`);
  }
}
