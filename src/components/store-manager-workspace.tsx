'use client';
import { useState } from 'react';
import { SectionTabs } from './header-tabs';
import { storeName, campaignName, convertedLeads, filterLeads, hasLoggedCall, metrics, nowLocal, STORES, type Lead } from '@/lib/marketing/local';
import { button, CampaignTag, card, datasetVis, dateLabel, dayMonthYearLabel, input, LeadMeta, leadPhone, moneyShown, useMarketing, usePhoneMatches } from './marketing-shared';
import { MarketingSalespeople } from './marketing-salespeople';
import { control, FilterField, textButton } from './ui';
import { useUrlState } from '@/lib/use-url-state';
import { StoreMultiSelect } from '@/components/store-multi-select';
import { storeCodes } from '@/lib/store-filter';

type ManagerTab = 'Overview' | 'All leads' | 'Team queue' | 'Follow-ups' | 'Team performance';
const tabs: ManagerTab[] = ['Overview', 'All leads', 'Team queue', 'Follow-ups', 'Team performance'];

function lastSalesperson(lead: Lead) {
  if (lead.claimedBy) return lead.claimedBy;
  const call = [...lead.interactions].reverse().find(interaction => interaction.type === 'call');
  return call?.by ?? call?.text.match(/ · Logged by (.+)$/)?.[1] ?? 'Unassigned';
}

export function StoreManagerWorkspace({ logoutAction }: { logoutAction: () => Promise<void> }) {
  const { data, message } = useMarketing();
  const [tab, setTab] = useState<ManagerTab>('Overview');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [from, setFrom] = useUrlState('from', '');
  const [to, setTo] = useUrlState('to', '');
  const [store, setStore] = useUrlState('store', '');
  // Data visibility: without the numbers, a full number is matched on the server; partial numbers find nothing.
  const phoneMatches = usePhoneMatches(search, !!data?.leads.some(lead => lead.phoneShown !== undefined));
  if (!data) return <p role="status" className="p-8 text-ink-2">{message || 'Loading store manager workspace...'}</p>;

  // The date (lead date) and store (preferred store) filters narrow every tab except Team performance, which has its own.
  const leads = filterLeads(data.leads, { from, to, store, source: '', search: '' });
  const converted = convertedLeads(data);
  const convertedPhones = new Set(converted.map(lead => lead.phone));
  const queue = leads.filter(lead => !hasLoggedCall(lead) && !convertedPhones.has(lead.phone) && !['Connected / not interested', 'Wrong number'].includes(lead.status));
  const pending = leads.flatMap(lead => lead.followups.filter(followup => !followup.completedAt).map(followup => ({ lead, followup }))).sort((a, b) => a.followup.due.localeCompare(b.followup.due));
  const stats = metrics(data, leads);
  const selected = tab === 'Team queue' ? queue : leads;
  const visible = phoneMatches ? selected.filter(lead => phoneMatches.has(lead.id)) : filterLeads(selected, { from: '', to: '', store: '', source: '', search });
  const currentPage = Math.min(page, Math.max(0, Math.ceil(visible.length / 20) - 1));
  const now = nowLocal().slice(0, 16);
  const today = nowLocal().slice(0, 10);
  const changeTab = (next: ManagerTab) => { setTab(next); setSearch(''); setPage(0); };

  return <main className="mx-auto w-full max-w-[92rem] space-y-6 px-4 py-8 sm:px-6 lg:px-8">
    <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-[11px] font-bold uppercase tracking-[0.09em] text-ink-muted">Store manager</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">Team operations dashboard</h1><p className="mt-1 max-w-3xl text-sm text-ink-2">Monitor the lead pipeline, follow-ups, and salesperson performance.</p></div><form action={logoutAction}><button className={button}>Sign out</button></form></header>
    {message && <p role="status" className={`${card} text-sm text-ink`}>{message}</p>}
    {tab !== 'Team performance' && <section aria-label="Lead filters" className="flex flex-wrap items-center gap-2"><span className="text-xs font-medium text-ink-muted">Filter</span>
      <FilterField label="Leads from"><input type="date" className={control} max={to || undefined} value={from} onChange={event => { setFrom(event.target.value); setPage(0); }} /></FilterField>
      <FilterField label="Leads to"><input type="date" className={control} min={from || undefined} value={to} onChange={event => { setTo(event.target.value); setPage(0); }} /></FilterField>
      <FilterField label="Store"><StoreMultiSelect className={control} stores={STORES.map(value => ({ code: value, name: storeName(value) }))} value={storeCodes(store)} onChange={codes => { setStore(codes.join(',')); setPage(0); }} /></FilterField>
      <button className={textButton} onClick={() => { setFrom(''); setTo(''); setStore(''); setPage(0); }}>Clear filters</button>
      <p className="w-full text-xs text-ink-muted">By the date the lead arrived and the store they prefer.</p>
      {from && to && from > to && <p role="alert" className="w-full text-sm text-red-600">From must be on or before To.</p>}
    </section>}
    <SectionTabs label="Store manager sections" tabs={tabs} current={tab} onChange={changeTab} count={value => value === 'Team queue' ? queue.length : value === 'Follow-ups' ? pending.length : null} />
    {tab === 'Overview' && <><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
      ['Total leads', stats.total], ['Team queue', queue.length], ['Pending follow-ups', pending.length], ['Interested', stats.interested], ['Converted', stats.converted], ['Sales', moneyShown(stats.revenue, datasetVis(data)?.history)], ['Contacted', stats.contacted], ['Walk-ins', stats.visits],
    ].map(([label, value]) => <section className={card} key={label}><p className="text-[11px] font-bold uppercase tracking-[0.09em] text-ink-muted">{label}</p><p className="tnum mt-2 text-3xl font-semibold leading-none tracking-tight text-ink">{value}</p></section>)}</div>
      <div className="grid gap-5 lg:grid-cols-2"><section className={card}><h2 className="text-lg font-semibold text-ink">Follow-up health</h2><p className="mt-3 text-sm text-ink-2">{pending.filter(item => item.followup.due < now).length} overdue · {pending.filter(item => item.followup.due.startsWith(today)).length} due today · {pending.filter(item => item.followup.due.slice(0, 10) > today).length} upcoming</p></section><section className={card}><h2 className="text-lg font-semibold text-ink">Queue health</h2><p className="mt-3 text-sm text-ink-2">{queue.filter(lead => lastSalesperson(lead) === 'Unassigned').length} unassigned · {queue.length} active leads</p></section></div></>}
    {['All leads', 'Team queue'].includes(tab) && <section className="overflow-hidden rounded-2xl border border-line bg-surface"><div className="flex flex-wrap items-center justify-between gap-3 p-4"><div><h2 className="text-lg font-semibold text-ink">{tab}</h2><p className="text-xs text-ink-muted">Team-wide lead visibility and latest salesperson activity.</p></div><input className={`${input} sm:!w-80`} aria-label="Search leads" placeholder="Name, number, campaign..." value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} /></div>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-inset text-xs uppercase text-ink-muted"><tr>{['Lead / contact', 'Campaign', 'Date', 'Store', 'Salesperson', 'Status'].map(heading => <th key={heading} className="px-4 py-3">{heading}</th>)}</tr></thead><tbody>{visible.slice(currentPage * 20, currentPage * 20 + 20).map(lead => <tr key={lead.id} className="border-t border-line text-ink"><td className="px-4 py-3"><span className="font-semibold">{lead.name}</span><p className="text-ink-2">{leadPhone(lead)}</p></td><td className="px-4 py-3">{[...new Set(lead.acquisitions.map(acquisition => campaignName(acquisition.campaignId)).filter(Boolean))].join(', ') || 'No campaign'}{(lead.claimGroup || lead.tags?.length) ? <div className="mt-2 flex flex-wrap gap-1.5"><CampaignTag lead={lead} /></div> : null}</td><td className="whitespace-nowrap px-4 py-3 text-ink-2">{dayMonthYearLabel(lead.acquiredAt)}</td><td className="px-4 py-3">{storeName(lead.preferredStore) || 'Not recorded'}</td><td className="px-4 py-3">{lastSalesperson(lead)}</td><td className="px-4 py-3">{lead.status}</td></tr>)}</tbody></table></div>
      {!visible.length && <p className="p-10 text-center text-sm text-ink-muted">No leads match this view.</p>}<div className="flex items-center justify-between border-t border-line p-4 text-sm text-ink-2"><span>{visible.length} leads · Page {currentPage + 1} of {Math.max(1, Math.ceil(visible.length / 20))}</span><div className="flex gap-2"><button className={button} disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</button><button className={button} disabled={(currentPage + 1) * 20 >= visible.length} onClick={() => setPage(currentPage + 1)}>Next</button></div></div></section>}
    {tab === 'Follow-ups' && <div className="grid items-start gap-4 lg:grid-cols-3">{['Overdue', 'Today', 'Upcoming'].map(bucket => { const entries = pending.filter(item => bucket === 'Overdue' ? item.followup.due < now : bucket === 'Today' ? item.followup.due >= now && item.followup.due.startsWith(today) : item.followup.due.slice(0, 10) > today); return <section key={bucket} className={card}><h2 className="text-lg font-semibold text-ink">{bucket} <span className="text-ink-muted">{entries.length}</span></h2><div className="mt-4 space-y-3">{entries.map(({ lead, followup }) => <div key={followup.id} className="rounded-xl border border-line p-4"><div className="flex items-start justify-between gap-3"><p className="font-medium text-ink">{lead.name}</p><CampaignTag lead={lead} /></div><p className="text-sm text-ink-2">{leadPhone(lead)} · {lastSalesperson(lead)}</p><LeadMeta lead={lead} className="mt-2" /><p className="mt-2 text-xs font-medium text-ink-2">Due {dateLabel(followup.due)}</p><p className="mt-2 text-sm text-ink-2">{followup.note || 'Follow up with customer'}</p></div>)}{!entries.length && <p className="text-sm text-ink-muted">No follow-ups.</p>}</div></section>; })}</div>}
    {tab === 'Team performance' && <MarketingSalespeople data={data} />}
  </main>;
}
