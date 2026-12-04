/**
 * Site header — brand, route tabs, theme toggle, account menu.
 *
 * Lives in the root layout so it renders once and survives navigation between
 * Home and Insights rather than being rebuilt per page.
 *
 * A Server Component. The tabs are a client child (`nav-tabs.tsx`) only because
 * the active state needs `usePathname`.
 */

import { BrandLink } from '@/components/brand-link';
import { Suspense } from 'react';
import { NavTabs } from '@/components/nav-tabs';
import { HEADER_TABS_SLOT } from '@/components/header-slot';
import { OsAccount } from '@/components/os-account';
import { can, currentAccess, PAGE_INFO, type PagePath } from '@/lib/access';

export async function SiteHeader() {
  // Someone limited by their OS access doesn't see the tabs of pages they can't open (lib/access.ts PAGES).
  const grant = await currentAccess();
  const hide = grant ? (Object.keys(PAGE_INFO) as PagePath[]).filter((p) => !can(grant, p, 'view')).map((p) => PAGE_INFO[p].href) : [];
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-page/90 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[92rem] items-center gap-6 px-4 py-3 sm:px-6 lg:px-8">
        <BrandLink
          className="group flex shrink-0 items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-accent-strong text-[13px] font-semibold text-white shadow-sm transition-transform group-hover:scale-105">
            H
          </span>
          <span className="text-base font-semibold tracking-tight text-ink">Hemparshwa OS</span>
        </BrandLink>

        {/* NavTabs reads useSearchParams, which must sit inside Suspense or static pages (/_not-found) fail to prerender. */}
        <Suspense fallback={null}>
          <NavTabs hide={hide} />
        </Suspense>
        {/* A page's own section tabs land here (header-tabs.tsx), e.g. the salesperson desk's. */}
        <div id={HEADER_TABS_SLOT} className="flex min-w-0 flex-1 items-center" />

        <div className="ml-auto flex shrink-0 items-center gap-3">
          {/* Hemparshwa OS (same host, site root): its Chat and profile menu, theme inside the menu, as in the OS header. */}
          <OsAccount os="" />
        </div>
      </div>
    </header>
  );
}
