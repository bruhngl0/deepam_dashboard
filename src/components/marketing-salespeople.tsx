'use client';
import { Fragment, useEffect, useState } from 'react';
import { calledCustomers, callLog, callSourceLabel, CUSTOMER_GROUP_LABELS, CUSTOMER_GROUPS, nowLocal, openFollowupDue, OUTCOMES, salespersonPerformance, STORES, storeName, type CallEntry, type CustomerGroup, type Dataset, type ExistingClaim } from '@/lib/marketing/local';
import { SALESPEOPLE } from '@/lib/salespeople';
import { datasetVis, dayMonthYearTimeLabel, moneyShown } from './marketing-shared';
import { control, FilterField, textButton } from './ui';
import { StoreMultiSelect } from '@/components/store-multi-select';
import { storeCodes, storeMatches } from '@/lib/store-filter';
import { BASE_PATH } from '@/lib/base-path';

const KNOWN_SALESPEOPLE = SALESPEOPLE.map(({ name }) => name);

export function MarketingSalespeople({ data }: { data: Dataset }) {
  const [stored, setStored] = useState<CallEntry[]>([]);
  const [existing, setExisting] = useState<ExistingClaim[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [person, setPerson] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [outcome, setOutcome] = useState('');
  const [store, setStore] = useState('');
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<CustomerGroup>('all');
  const [open, setOpen] = useState('');

  useEffect(() => {
    fetch(`${BASE_PATH}/api/marketing/calls`, { cache: 'no-store' })
      .then(response => response.ok ? response.json() : Promise.reject())
      .then(result => { setStored(result.calls); setLoadError(false); })
      .catch(() => setLoadError(true));
    fetch(`${BASE_PATH}/api/marketing/existing-customers/claims`, { cache: 'no-store' })
      .then(response => response.ok ? response.json() : Promise.reject())
      .then(result => setExisting(result.claims))
      .catch(() => setLoadError(true));
  }, []);

  const everyCall = callLog([data], stored);
  const people = [...new Set([...KNOWN_SALESPEOPLE, ...everyCall.map(call => call.salesperson)])].sort();
  // A store keeps the leads whose preferred store it is, their calls and their sales. Existing customers have no store, so they drop out.
  const storeLeads = store ? data.leads.filter(lead => storeMatches(store, lead.preferredStore)) : data.leads;
  const storeLeadIds = new Set(storeLeads.map(lead => lead.id));
  const scoped: Dataset = store ? { ...data, leads: storeLeads } : data;
  const scopedExisting = store ? [] : existing;
  const all = store ? everyCall.filter(call => storeLeadIds.has(call.leadId)) : everyCall;
  const query = search.trim().toLowerCase();
  const filteredCalls = all.filter(call => (!from || call.at.slice(0, 10) >= from) && (!to || call.at.slice(0, 10) <= to) && (!outcome || call.outcome === outcome)
    && (!query || call.name.toLowerCase().includes(query) || (!call.phone.startsWith('ref:') && call.phone.includes(query)) || call.note.toLowerCase().includes(query)));
  const performance = salespersonPerformance(scoped, filteredCalls, person ? [person] : people, scopedExisting, { from, to, allCalls: all, group });
  // Data visibility: no sales amounts without Purchase History.
  const history = datasetVis(data)?.history;
  const reset = () => { setPerson(''); setFrom(''); setTo(''); setOutcome(''); setStore(''); setSearch(''); setGroup('all'); };

  return <div className="space-y-5">
    <section aria-label="Salesperson filters" className="flex flex-wrap items-center gap-2"><span className="text-xs font-medium text-ink-muted">Filter</span>
      <FilterField label="Salesperson"><select className={control} value={person} onChange={event => setPerson(event.target.value)}><option value="">All salespeople</option>{people.map(name => <option key={name}>{name}</option>)}</select></FilterField>
      <FilterField label="Customers"><select className={control} value={group} onChange={event => setGroup(event.target.value as CustomerGroup)}>{CUSTOMER_GROUPS.map(value => <option key={value} value={value}>{CUSTOMER_GROUP_LABELS[value]}</option>)}</select></FilterField>
      <FilterField label="Store"><StoreMultiSelect className={control} stores={STORES.map(value => ({ code: value, name: storeName(value) }))} value={storeCodes(store)} onChange={codes => setStore(codes.join(','))} /></FilterField>
      <FilterField label="Calls from"><input type="date" className={control} max={to || undefined} value={from} onChange={event => setFrom(event.target.value)} /></FilterField>
      <FilterField label="Calls to"><input type="date" className={control} min={from || undefined} value={to} onChange={event => setTo(event.target.value)} /></FilterField>
      <FilterField label="Outcome"><select className={control} value={outcome} onChange={event => setOutcome(event.target.value)}><option value="">All outcomes</option>{OUTCOMES.map(value => <option key={value}>{value}</option>)}</select></FilterField>
      <FilterField label="Search"><input className={control} placeholder="Customer, number, note…" value={search} onChange={event => setSearch(event.target.value)} /></FilterField>
      <button className={textButton} onClick={reset}>Clear filters</button>
      {from && to && from > to && <p role="alert" className="w-full text-sm text-red-600">From must be on or before To.</p>}
    </section>
    <section className="overflow-hidden rounded-2xl border border-line bg-surface">
      <div className="p-4"><h2 className="text-lg font-semibold text-ink">Performance</h2><p className="text-xs text-ink-muted">Claimed is assigned leads plus claimed existing and online customers (or one group, with Customers), Called is those with a logged call, and Pending is those not yet called. Converted and Sales count only bills earned by a call that reached the customer: a bill counts for whoever logged the latest Connected / interested or Connected / follow-up required call to that customer on or before the bill&apos;s day. No answer, callback, not interested and wrong number calls earn nothing, and customers nobody reached never convert, whoever claimed them. Claimed and Pending are today&apos;s totals; with Calls from or Calls to set, Called, Interested, Converted and Sales count only that period. A store counts only leads whose preferred store it is (existing customers have no store, so they are left out). Select a salesperson to list the customers they called.</p>{loadError && <p role="alert" className="mt-1 text-xs text-red-600">Could not load the shared call records; showing activity stored on current leads.</p>}</div>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-inset text-xs uppercase text-ink-muted"><tr>{['Salesperson name', 'Claimed', 'Called', 'Pending', 'Interested', 'Converted', 'Sales'].map(heading => <th key={heading} className="px-4 py-3">{heading}</th>)}</tr></thead><tbody>{performance.map(row => <Fragment key={row.salesperson}>
        <tr className="border-t border-line text-ink"><td className="px-4 py-3 font-semibold"><button type="button" aria-expanded={open === row.salesperson} className="text-left font-semibold hover:text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent" onClick={() => setOpen(open === row.salesperson ? '' : row.salesperson)}>{row.salesperson}</button></td><td className="px-4 py-3">{row.claimed}</td><td className="px-4 py-3">{row.called}</td><td className="px-4 py-3">{row.pending}</td><td className="px-4 py-3">{row.interested}</td><td className="px-4 py-3">{row.converted}</td><td className="px-4 py-3">{moneyShown(row.revenue, history)}</td></tr>
        {open === row.salesperson && <tr className="border-t border-line bg-inset"><td colSpan={7} className="p-4"><CalledCustomers salesperson={row.salesperson} calls={filteredCalls} data={scoped} existing={scopedExisting} /></td></tr>}
      </Fragment>)}</tbody></table></div>
      {!performance.length && <p className="p-10 text-center text-sm text-ink-muted">No salesperson performance matches these filters.</p>}
    </section>
  </div>;
}

function CalledCustomers({ salesperson, calls, data, existing }: { salesperson: string; calls: CallEntry[]; data: Dataset; existing: ExistingClaim[] }) {
  const leads = new Map(data.leads.map(lead => [lead.id, lead]));
  const customers = calledCustomers(calls, salesperson).map(customer => ({
    ...customer,
    source: callSourceLabel(customer.leadId, leads.get(customer.leadId)),
    followupDue: openFollowupDue(customer.leadId, leads.get(customer.leadId), existing),
  }));
  if (!customers.length) return <p className="text-sm text-ink-muted">No calls by {salesperson} match these filters.</p>;
  const bySource = [...customers.reduce((counts, customer) => counts.set(customer.source, (counts.get(customer.source) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const now = nowLocal().slice(0, 16);
  const followups = customers.filter(customer => customer.followupDue);
  const overdue = followups.filter(customer => customer.followupDue!.slice(0, 16) < now).length;
  return <div className="rounded-xl border border-line bg-surface">
    <div className="space-y-2 p-3">
      <h3 className="text-sm font-semibold text-ink">{customers.length} {customers.length === 1 ? 'customer' : 'customers'} called by {salesperson} · {followups.length} open {followups.length === 1 ? 'follow-up' : 'follow-ups'}{overdue ? ` (${overdue} overdue)` : ''}</h3>
      <div className="flex flex-wrap gap-1.5">{bySource.map(([source, count]) => <span key={source} className="rounded-full bg-inset px-2.5 py-1 text-xs font-medium text-ink-2">{source} · {count}</span>)}</div>
    </div>
    <div className="max-h-[28rem] overflow-auto"><table className="w-full text-left text-sm"><thead className="sticky top-0 bg-inset text-xs uppercase text-ink-muted"><tr>{['Customer', 'Number', 'Campaign', 'Last called', 'Outcome', 'Note', 'Follow-up', 'Calls'].map(heading => <th key={heading} className="whitespace-nowrap px-3 py-2">{heading}</th>)}</tr></thead><tbody>{customers.map(customer => <tr key={customer.leadId} className="border-t border-line align-top text-ink"><td className="px-3 py-2 font-medium">{customer.name || 'Name not recorded'}</td><td className="whitespace-nowrap px-3 py-2">{customer.phone.startsWith('ref:') ? leads.get(customer.leadId)?.phoneShown || '—' : customer.phone}</td><td className="min-w-40 px-3 py-2 text-ink-2">{customer.source}</td><td className="whitespace-nowrap px-3 py-2">{dayMonthYearTimeLabel(customer.lastAt)}</td><td className="px-3 py-2">{customer.outcome || '—'}</td><td className="min-w-48 px-3 py-2 text-ink-2">{customer.note || '—'}</td><td className={`whitespace-nowrap px-3 py-2 ${customer.followupDue && customer.followupDue.slice(0, 16) < now ? 'text-red-600' : ''}`}>{customer.followupDue ? dayMonthYearTimeLabel(customer.followupDue) : '—'}</td><td className="px-3 py-2">{customer.calls}</td></tr>)}</tbody></table></div>
  </div>;
}
