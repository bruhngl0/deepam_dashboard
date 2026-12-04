/**
 * Route tabs, scoped by module.
 *
 * Split out of `site-header.tsx` purely because the active state needs
 * `usePathname`. Keeping this the only client boundary lets the header itself
 * stay a Server Component, so Clerk's `<Show>` can decide server-side whether
 * the tabs render at all — no signed-out flash of navigation.
 *
 * The hero page (`/`) picks between independent modules, so it shows no
 * tabs of its own; `/crm/*`, `/hr/*` and `/vendor/*` each get their own scoped set
 * rather than one flat list that doesn't make sense outside its module.
 *
 * The CRM tabs carry the master date/store filter (`from`/`to`/`store`, see
 * `master-filter-bar.tsx`) across navigation — switching from Dashboard to
 * Insights should not silently drop the window someone just picked. Only
 * those three keys travel; page-specific state like the customer table's
 * search text has no meaning on another page and is left behind.
 */

'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { MARKETING_MODULES, marketingModuleHref, marketingModuleOf } from '@/lib/marketing/modules';
import { OVERVIEW_MODULES } from '@/lib/overview/modules';
import { withBase, goTo, PEER_URLS } from '@/lib/base-path';

const CARRIED_PARAMS = ['from', 'to', 'store'];

const CRM_TABS = [
  { href: '/crm', label: 'Home' },
  { href: '/crm/buyers', label: 'Customers' },
  { href: '/crm/insights', label: 'Insights' },
  { href: '/crm/analysis', label: 'Analysis' },
  { href: '/crm/import', label: 'Import' },
] as const;

// HR Intelligence. Performance also lights for the Salespeople pages it links to.
const HR_TABS = [
  { href: '/hr', label: 'Overview' },
  { href: '/hr/employees', label: 'Employees' },
  { href: '/hr/performance', label: 'Performance', also: '/hr/salespeople' },
  { href: '/hr/attendance', label: 'Attendance' },
  { href: '/hr/counter-targets', label: 'Counter targets' },
  { href: '/hr/incentives', label: 'Incentives' },
] as const;

// Ananta Partner Network (Deepam Partners). Partners also lights for a partner's own page.
const PARTNER_TABS = [
  { href: '/partners', label: 'Overview' },
  { href: '/partners/list', label: 'Partners', pattern: /^\/partners\/(?!referrals|payouts|settlements|controls|programs|rules)[^/]+$/ },
  { href: '/partners/referrals', label: 'Referrals' },
  { href: '/partners/controls', label: 'Controls' },
  { href: '/partners/settlements', label: 'Settlements', also: '/partners/payouts' },
  { href: '/partners/programs', label: 'Programs' },
  { href: '/partners/rules', label: 'Rules' },
] as const;

// Overview lives in the separately deployed vendor application; linking to it
// directly avoids the hop through `/vendor`, which only redirects there.
const VENDOR_TABS = [
  { href: goTo(PEER_URLS.vendor), label: 'Overview' },
  { href: '/vendor/vendors', label: 'Vendors' },
  { href: '/vendor/purchases', label: 'Purchases' },
  { href: '/vendor/performance', label: 'Performance' },
  { href: '/vendor/customer-insights', label: 'Customer hub' },
  { href: '/vendor/demand', label: 'Demand' },
  { href: '/vendor/import', label: 'Import' },
] as const;

// Short names, so all the links fit in one well-spaced row; each page's heading has the full name.
const OVERVIEW_SHORT: Record<string, string> = {
  'HR Intelligence': 'HR', 'Customer Intelligence': 'Customer', 'Vendor Intelligence': 'Vendor', 'Driver Network Management': 'Driver Network',
  'Store Performance Tracker': 'Store Performance', 'Cash Management': 'Cash & Payments', 'Marketing Intelligence': 'Marketing',
};

/** `hide`: tab hrefs (as in lib/access.ts PAGE_INFO) the person can't open, left out. */
export function NavTabs({ hide = [] }: { hide?: readonly string[] } = {}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Overview: the master summary, then one link per module.
  if (pathname === '/flow') {
    const dates = ['from', 'to'].flatMap((k) => { const v = searchParams.get(k); return v ? [`${k}=${v}`] : []; });
    const current = searchParams.get('m');
    const links = [{ key: null as string | null, label: 'Summary' }, ...OVERVIEW_MODULES.map((m) => ({ key: m.key as string | null, label: m.label.replace(' & Payment Approvals', '') }))];
    return (
      <nav aria-label="Overview modules" className="flex min-w-0 items-center gap-4 overflow-x-auto">
        {links.map(({ key, label }) => {
          const active = key === current || (!key && !OVERVIEW_MODULES.some((m) => m.key === current));
          const query = [...(key ? [`m=${key}`] : []), ...dates].join('&');
          return <Link key={label} href={`/flow${query ? `?${query}` : ''}`} aria-current={active ? 'page' : undefined}
            className={`shrink-0 whitespace-nowrap rounded-lg px-2 py-1.5 text-[13px] font-medium tracking-tight transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${active ? 'bg-inset text-ink' : 'text-ink-2 hover:bg-inset hover:text-ink'}`}>{OVERVIEW_SHORT[label] ?? label}</Link>;
        })}
      </nav>
    );
  }

  // Marketing Intelligence: its four sections, kept in the URL (lib/marketing/modules).
  if (pathname === '/marketing' || pathname.startsWith('/marketing/')) {
    const current = marketingModuleOf(pathname, searchParams.get('module'));
    return (
      <nav aria-label="Sections" className="flex items-center gap-1 overflow-x-auto">
        {MARKETING_MODULES.filter(({ label }) => !hide.includes(marketingModuleHref(label))).map(({ label }) => (
          <Link key={label} href={marketingModuleHref(label)} scroll={false} aria-current={current === label ? 'page' : undefined}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              current === label ? 'bg-inset text-ink' : 'text-ink-2 hover:bg-inset hover:text-ink'
            }`}>
            {label}
          </Link>
        ))}
      </nav>
    );
  }

  const tabs = pathname.startsWith('/crm')
    ? CRM_TABS
    : pathname === '/hr' || pathname.startsWith('/hr/')
      ? HR_TABS
      : pathname.startsWith('/vendor')
      ? VENDOR_TABS
      : pathname === '/partners' || pathname.startsWith('/partners/')
      ? PARTNER_TABS
      : null;

  if (!tabs) return null;

  const carried = new URLSearchParams();
  for (const key of CARRIED_PARAMS) {
    const value = searchParams.get(key);
    if (value) carried.set(key, value);
  }
  const suffix = carried.toString() ? `?${carried.toString()}` : '';

  return (
    <nav aria-label="Sections" className="flex items-center gap-1 overflow-x-auto">
      {tabs.filter((tab) => !hide.includes(tab.href) && !(tab.href === goTo(PEER_URLS.vendor) && hide.includes('/vendor'))).map((tab) => {
        // A detail route under a tab still belongs to that tab — `/crm/buyers/91`
        // must keep Buyers lit. Exact match alone would drop the highlight the
        // moment someone opened a profile. The module roots (`/crm`, `/vendor`)
        // are matched exactly on purpose: prefix-matching them would light
        // every tab at once.
        // Another app, opened through the gate's /__gate/go: a plain link, never prefetched.
        const external = tab.href.startsWith('http') || tab.href.startsWith('/__gate/');
        const also = 'also' in tab ? tab.also : null;
        const pattern = 'pattern' in tab ? tab.pattern : null;
        const active =
          pathname === tab.href ||
          (!!pattern && pattern.test(pathname)) ||
          (tab.href !== '/crm' && tab.href !== '/hr' && tab.href !== '/partners' && !external && pathname.startsWith(`${tab.href}/`)) ||
          (!!also && (pathname === also || pathname.startsWith(`${also}/`)));
        const className = `shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
          active ? 'bg-inset text-ink' : 'text-ink-2 hover:bg-inset hover:text-ink'
        }`;
        return external ? (
          <a key={tab.href} href={tab.href.startsWith('/') ? withBase(tab.href) : tab.href} className={className}>{tab.label}</a>
        ) : (
          <Link key={tab.href} href={`${tab.href}${suffix}`} aria-current={active ? 'page' : undefined} className={className}>
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
