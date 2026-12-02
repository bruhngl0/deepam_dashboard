/** Entry point for the separately deployed vendor application. */

import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { goTo, PEER_URLS } from '@/lib/base-path';

export const dynamic = 'force-dynamic';

export default async function VendorPage() {
  await requireUser();
  redirect(goTo(PEER_URLS.vendor));
}
