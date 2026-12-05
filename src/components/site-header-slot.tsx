'use client';

import { usePathname } from 'next/navigation';
import { IS_PARTNER_APP } from '@/lib/base-path';

/** Drops the internal header on the customer-facing pages: the exhibition form and the Ananta Partners public pages. */
export function SiteHeaderSlot({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublic = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  if (isPublic('/exhb') || isPublic('/deepampartner')) return null;
  // Ananta Partners' public pages: the application, referral links and partner dashboards.
  if (IS_PARTNER_APP && (isPublic('/join') || isPublic('/refer') || isPublic('/dashboard'))) return null;
  return children;
}
