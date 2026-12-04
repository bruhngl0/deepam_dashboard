import { can, currentAccess, currentPage } from '@/lib/access';

/**
 * Wraps a module's pages for someone limited by their OS access (lib/access.ts): without edit, the submit buttons of
 * its server-side forms and anything marked `data-edit` are hidden (globals.css); without approve, anything marked
 * `data-approve` and the approve/reject/activate buttons; without export, anything marked `data-export`. The server
 * refuses those requests anyway (proxy.ts and the actions); this only keeps the buttons out of the way.
 * Someone not limited gets the children as they are.
 */
export async function AccessScope({ path: module, children }: { path: string; children: React.ReactNode }) {
  const grant = await currentAccess();
  if (!grant) return <>{children}</>;
  // The page's own row (the proxy says which page this is); the module's for its pages without one.
  const path = await currentPage(module);
  const noEdit = !can(grant, path, 'edit');
  return (
    <div
      style={{ display: 'contents' }}
      data-hem-noedit={noEdit || undefined}
      data-hem-noapprove={!can(grant, path, 'approve') || undefined}
      data-hem-noexport={!can(grant, path, 'export') || undefined}
    >
      {noEdit && (
        <p role="note" className="mx-auto mt-3 w-full max-w-[92rem] px-4 text-xs text-ink-muted sm:px-6 lg:px-8">
          View only: your access does not include changes here.
        </p>
      )}
      {children}
    </div>
  );
}
