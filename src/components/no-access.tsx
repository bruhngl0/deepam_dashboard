/** Shown instead of a page's forms to someone whose OS access lets them view the module but not change it (lib/access.ts). */
export function NoAccess({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-[92rem] px-4 py-8 sm:px-6 lg:px-8">
      <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
      <p className="mt-2 max-w-[68ch] text-sm text-ink-2">{children}</p>
    </main>
  );
}
