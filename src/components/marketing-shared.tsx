'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { storeName, callsForSync, campaignName, type Dataset, type Lead, type Sale } from '@/lib/marketing/local';
import { routeLabel, TAG_LABELS } from '@/lib/marketing/sheet-routing';
import { button as uiButton, card as uiCard, control, primaryButton } from './ui';
import { BASE_PATH, withBase } from '@/lib/base-path';
// The shared compact look (components/ui.tsx), under the names the marketing screens already use.
export const button = uiButton;
export const primary = primaryButton;
export const input = `w-full ${control}`;
export const card = `${uiCard} p-5`;
export const money = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);

// ── Data visibility (phase D2b; server side in lib/marketing/visible-dataset.ts) ──
// For someone who may not see every customer field, each lead carries `vis`, and when the number is not Visible its
// `phone` is a stand-in ("ref:…") with the masked number in phoneShown and a sealed reference in phoneRef. Nothing
// here changes for everyone else: without those keys every helper gives exactly what the screens showed before.
type Vis = 'visible' | 'masked' | 'hidden';
export type DataVis = { name: Vis; phone: Vis; email: Vis; history: Vis };
/** This person's customer-field visibility, from the leads they were sent (undefined: everything Visible). */
export const datasetVis = (data: Dataset | null | undefined): DataVis | undefined => data?.leads.find(lead => lead.vis)?.vis;
/** The number to show for a lead: itself, or its masked number (nothing when Hidden). */
export const leadPhone = (lead: Pick<Lead, 'phone' | 'phoneShown'>) => lead.phoneShown !== undefined ? lead.phoneShown ?? '' : lead.phone;
/** An amount of purchase history as shown: the amount, ₹ •••• (Masked) or a dash (Hidden). Same masks as lib/fields MASK. */
export const moneyShown = (n: number, history: Vis | undefined) => !history || history === 'visible' ? money(n) : history === 'masked' ? '₹ ••••' : '—';
/** The national number a search is for, when it is a full Indian mobile number (lib/fields fullPhoneQuery). */
export function fullNumber(query: string): string | null {
  const digits = query.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}
/**
 * Phone search when numbers are not shown: the lists hold stand-ins, so a full number is looked up on the server
 * (/api/marketing/find-phone) and the matching lead ids come back. null: not such a search, filter as usual.
 */
export function usePhoneMatches(search: string, masked: boolean): Set<string> | null {
  const full = masked ? fullNumber(search) : null;
  const [found, setFound] = useState<{ q: string; ids: Set<string> } | null>(null);
  useEffect(() => {
    if (!full) return;
    let live = true;
    fetch(`${BASE_PATH}/api/marketing/find-phone?q=${full}`, { cache: 'no-store' })
      .then(r => r.ok ? r.json() as Promise<{ leads: string[] }> : { leads: [] })
      .then(body => { if (live) setFound({ q: full, ids: new Set(body.leads) }); })
      .catch(() => {});
    return () => { live = false; };
  }, [full]);
  return full ? (found?.q === full ? found.ids : new Set()) : null;
}
export const dateLabel = (s: string) => s ? s.replace('T', ' ').slice(0, 16) : 'Not recorded';
export const dayMonthYearLabel = (s: string) => {
  const [year, month, day] = s.slice(0, 10).split('-');
  return year && month && day ? `${day}-${month}-${year}` : 'Not recorded';
};
export const dayMonthYearTimeLabel = (s: string) => s.length >= 16 ? `${dayMonthYearLabel(s)} ${s.slice(11, 16)}` : dayMonthYearLabel(s);

/** Shubh Convention / BLVD Club style tag for a routed campaign lead, then the lead's own tags (EXHB); nothing otherwise. */
export function CampaignTag({ lead }: { lead: Lead }) {
  const labels = [routeLabel(lead.claimGroup), ...(lead.tags ?? []).map(tag => TAG_LABELS[tag] ?? tag.toUpperCase())].filter(Boolean);
  return <>{labels.map(label => <span key={label} className="rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent">{label}</span>)}</>;
}

/** Source · campaign · date-time · store line shown under a lead everywhere it is listed. */
export function LeadMeta({ lead, className = 'mt-3' }: { lead: Lead; className?: string }) {
  return <div className={`${className} flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted`}>
    <span>{[...new Set(lead.acquisitions.map(acquisition => acquisition.source))].join(', ')}</span>
    <span>{[...new Set(lead.acquisitions.map(acquisition => campaignName(acquisition.campaignId)).filter(Boolean))].join(', ') || 'No campaign'}</span>
    <span>{dayMonthYearTimeLabel(lead.acquiredAt)}</span>
    <span>{storeName(lead.preferredStore) || 'Store not recorded'}</span>
  </div>;
}
export function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-ink-muted">{label}{children}</label>; }
const synced = new Set<string>();
/** Pushes logged calls to the shared database. Idempotent server-side; failures are retried on the next load or call. */
export function syncCalls(d: Dataset) {
  const pending = callsForSync(d).filter(c => !synced.has(c.id)).slice(0, 500);
  if (!pending.length) return;
  fetch(`${BASE_PATH}/api/marketing/calls`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(pending) })
    .then(r => { if (r.ok) pending.forEach(c => synced.add(c.id)); }).catch(() => {});
}
const DATASET = withBase('/api/marketing/dataset');
const REFRESH_MS = 60_000;
const WRITE_CHUNK = 500;
async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return await r.json() as T;
}
async function pages<T>(part: 'leads' | 'sales', allLeads = false): Promise<T[]> {
  const all: T[] = [];
  for (let after: number | null = 0; after !== null;) {
    const page: { rows: T[]; next: number | null } = await getJson(`${DATASET}?part=${part}&after=${after}${allLeads ? '&scope=all' : ''}`);
    all.push(...page.rows); after = page.next;
  }
  return all;
}
/**
 * The shared marketing dataset. Records live in the database, so every desk
 * sees the same leads and the Google Sheet sync can add to them. `save` shows
 * the change at once and writes it in the background; if the server refuses
 * it (someone else changed the same lead, or the request failed) the change is
 * rolled back by reloading, with a message. `allLeads` loads every lead of any
 * date (the team dashboard), not only those shown on desks.
 */
export function useMarketing({ allLeads = false }: { allLeads?: boolean } = {}) {
  const [data, setData] = useState<Dataset | null>(null);
  const [message, setMessage] = useState('');
  const current = useRef<Dataset | null>(null);
  const versions = useRef<Record<string, number>>({});
  const stamp = useRef('');
  const writes = useRef(0);
  const stale = useRef(false);
  const saves = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const refresh = useCallback(async () => {
    if (writes.current) return;
    const started = saves.current;
    try {
      const { stamp: latest } = await getJson<{ stamp: string }>(`${DATASET}?part=stamp`);
      if (latest === stamp.current && current.current) return;
      const [leads, sales] = await Promise.all([pages<{ lead: Lead; version: number }>('leads', allLeads), pages<Sale>('sales')]);
      if (saves.current !== started) return; // Loaded around a save, so this copy may predate it; the next poll reloads.
      const first = !current.current;
      const next: Dataset = { version: 2, demo: false, leads: leads.map(r => r.lead), sales };
      versions.current = Object.fromEntries(leads.map(r => [r.lead.id, r.version]));
      stamp.current = latest; current.current = next; setData(next);
      if (first) syncCalls(next);
    } catch { if (!current.current) setMessage('Unable to load marketing records. Check your connection and reload this page.'); }
  }, [allLeads]);
  useEffect(() => {
    const tick = () => { if (!document.hidden) void refresh(); };
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearTimeout(first); clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [refresh]);
  function save(next: Dataset): boolean {
    const before = current.current;
    if (!before) return false;
    const old = new Map(before.leads.map(l => [l.id, l]));
    const leads = next.leads.filter(l => old.get(l.id) !== l);
    const known = new Set(before.sales.map(s => s.invoice));
    const sales = next.sales.filter(s => !known.has(s.invoice));
    if (!leads.length && !sales.length) return true;
    current.current = next; setData(next); writes.current++; saves.current++;
    queue.current = queue.current.then(async () => {
      try {
        for (let i = 0; i < Math.max(leads.length, sales.length); i += WRITE_CHUNK) {
          const body = { leads: leads.slice(i, i + WRITE_CHUNK).map(lead => ({ lead, version: versions.current[lead.id] ?? 0 })), sales: sales.slice(i, i + WRITE_CHUNK) };
          const r = await fetch(DATASET, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const saved = await r.json() as { versions: Record<string, number>; conflicts: string[] };
          Object.assign(versions.current, saved.versions);
          if (saved.conflicts.length) { stale.current = true; setMessage(`${saved.conflicts.length === 1 ? 'A record was' : `${saved.conflicts.length} records were`} changed by someone else at the same time, so your change to ${saved.conflicts.length === 1 ? 'it' : 'them'} was not saved. The latest records are shown; please redo it.`); }
        }
        syncCalls(next);
      } catch { stale.current = true; setMessage('Could not save to the server, so your last change was not kept. The latest saved records are shown; check your connection and try again.'); }
      finally {
        writes.current--;
        if (!writes.current && stale.current) { stale.current = false; stamp.current = ''; void refresh(); }
      }
    });
    return true;
  }
  return { data, save, message, setMessage, refresh };
}
