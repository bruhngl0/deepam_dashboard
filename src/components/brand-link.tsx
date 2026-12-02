'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { HEMPARSHWA_OS_URL } from '@/lib/base-path';

/** The header's brand: Hemparshwa OS, except on the calling desk, where it only leads back to the desk. */
export function BrandLink({ className, children }: { className: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const onDesk = pathname === '/sales' || pathname.startsWith('/sales/');
  // OS shares this host but is another app: a plain link, which next/link would prefix with this app's basePath.
  return onDesk
    ? <Link href="/sales/workspace" className={className}>{children}</Link>
    : <a href={HEMPARSHWA_OS_URL} className={className}>{children}</a>;
}
