/**
 * CRM module shell — the master date+store filter, above every `/crm/*` page.
 *
 * A thin Server Component: it fetches only what the filter bar's controls
 * need (the store list, the loaded date bounds) and renders `MasterFilterBar`
 * above `{children}`. Each page still reads `from`/`to`/`store` from its own
 * `searchParams` and threads them into its own queries — this layout doesn't
 * own the data, just the control that sets the shared URL state.
 *
 * `requireUser()` here too, same reasoning as every page: the proxy redirect
 * is not the boundary, and this layout runs its own queries before any page
 * beneath it does.
 */

import { getSalesDateBounds } from '@/lib/queries/dashboard';
import { getFilterOptions } from '@/lib/queries/customers';
import { MasterFilterBar } from '@/components/master-filter-bar';
import { requireUser } from '@/lib/auth';
import { currentAccess, currentPage, locationsFor, PATHS, storesFor } from '@/lib/access';

export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  await requireUser();

  const [dateBounds, options, grant] = await Promise.all([getSalesDateBounds(), getFilterOptions(), currentAccess()]);
  // Someone limited to some stores by their OS access picks among those only (the proxy narrows `store` to them too).
  const allowed = storesFor(locationsFor(grant, await currentPage(PATHS.crm), 'view'), 'code');
  const stores = allowed ? options.stores.filter((s) => allowed.includes(s.code)) : options.stores;

  return (
    <>
      <MasterFilterBar stores={stores} dateBounds={dateBounds} />
      {children}
    </>
  );
}
