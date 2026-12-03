'use client';
import Link from 'next/link';
import { useState } from 'react';
import { storeName, NOT_CONNECTED, NOT_CONNECTED_FOLLOWUP_TIME, nowLocal, OUTCOMES, recordCall, safeProductLink, STORES, uid, type Lead, type Outcome } from '@/lib/marketing/local';
import { button, card, Field, input, leadPhone, primary } from './marketing-shared';
import { callHref } from '@/lib/call-href';
export function LeadActions({ lead, update, variant = 'full', salespersonName = 'Abishek', salespersonView = false }: { lead: Lead; update: (lead: Lead) => boolean; variant?: 'full' | 'call-only'; salespersonName?: string; salespersonView?: boolean }) {
  const [mode, setMode] = useState<'call' | 'note' | 'followup' | 'visit' | null>(null);
  const [callLogged, setCallLogged] = useState(lead.interactions.some(i => i.type === 'call'));
  const [createFollowup, setCreateFollowup] = useState(false);
  const [followupChoice, setFollowupChoice] = useState('');
  const [error, setError] = useState('');
  function start(next: typeof mode) { setMode(next); setError(''); setCreateFollowup(false); setFollowupChoice(''); }
  // Data visibility: without the number (phoneRef set), Call and WhatsApp go through /api/call, which opens the sealed
  // reference for this one lead at click time and logs the call; a masked name is not put in the message.
  const sealed = lead.phoneRef !== undefined;
  const greeting = lead.vis && lead.vis.name !== 'visible' ? 'Hello' : `Hello ${lead.name}`;
  const draft = safeProductLink(lead.productLink) ? `${greeting}, here is the ${lead.product || 'product'} you asked about: ${lead.productLink}` : '';
  const whatsapp = sealed ? (lead.phoneRef ? callHref(lead.phoneRef, 'whatsapp', draft || undefined) : null) : `https://wa.me/${lead.phone.replace(/\D/g, '')}${safeProductLink(lead.productLink) ? `?text=${encodeURIComponent(`Hello ${lead.name}, here is the ${lead.product || 'product'} you asked about: ${lead.productLink}`)}` : ''}`;
  const tel = sealed ? (lead.phoneRef ? callHref(lead.phoneRef) : null) : `tel:${lead.phone}`;
  const emailShown = !lead.vis || lead.vis.email === 'visible';
  return <>
    <div className="flex flex-wrap gap-2">
      {variant === 'full' && <>
        {tel && <a href={tel} className={button}>Call</a>}
        {whatsapp && <a href={whatsapp} target="_blank" rel="noreferrer" className={button} onClick={() => update({ ...lead, interactions: [...lead.interactions, { id: uid(), at: nowLocal(), type: 'whatsapp', text: safeProductLink(lead.productLink) ? 'Opened WhatsApp with product link draft; sending is not confirmed.' : 'Opened WhatsApp; sending is not confirmed.' }] })}>WhatsApp</a>}
        {!salespersonView && emailShown && (lead.email ? <a className={button} href={`mailto:${encodeURIComponent(lead.email)}`} onClick={() => update({ ...lead, interactions: [...lead.interactions, { id: uid(), at: nowLocal(), type: 'email', text: 'Opened email draft; sending is not confirmed.' }] })}>Email</a> : <Link className={button} href={`/marketing/leads/${lead.id}`}>Add email</Link>)}
      </>}
      {variant === 'call-only' && <button className={callLogged ? 'rounded-xl border border-status-good/30 bg-status-good/10 px-3 py-2 text-xs font-medium text-status-good' : button} onClick={() => start('call')}>{callLogged ? 'Call logged' : 'Log call'}</button>}
      {variant === 'full' && !salespersonView && <button className={button} onClick={() => start('visit')}>Walk-in</button>}
    </div>
    {mode && <div role="dialog" aria-modal="true" aria-label={`${mode} for ${lead.name}`} className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-4" onKeyDown={e => { if (e.key === 'Escape') setMode(null); }}>
      <form className={`${card} max-h-[90vh] w-full max-w-xl overflow-y-auto shadow-xl`} onSubmit={e => {
        e.preventDefault(); const f = new FormData(e.currentTarget); const get = (key: string) => String(f.get(key) ?? '').trim(); const at = nowLocal();
        try {
          let next = lead;
          if (mode === 'call') {
            let due = '';
            if (createFollowup) {
              const choice = get('followupChoice');
              if (!choice) throw new Error('Choose when to follow up.');
              const date = choice === 'tomorrow' ? addDays(at.slice(0, 10), 1) : choice === 'three-days' ? addDays(at.slice(0, 10), 3) : get('followupDate');
              if (!date) throw new Error('Choose a follow-up date.');
              due = `${date}T10:00`;
            }
            next = recordCall(lead, { outcome: get('outcome') as Outcome, note: get('note'), intent: lead.intent, store: get('store'), product: get('product'), category: get('category'), productLink: '', due, salesperson: get('salesperson'), createFollowup }, at);
          }
          if (mode === 'note') { if (!get('note')) throw new Error('Enter a note.'); next = { ...lead, interactions: [...lead.interactions, { id: uid(), at, type: 'note', text: get('note') }] }; }
          if (mode === 'followup') {
            if (!get('due') || get('due') <= at.slice(0, 16)) throw new Error('Choose a future follow-up time.');
            next = { ...lead, followups: [...lead.followups, { id: uid(), due: get('due'), note: get('note'), completedAt: null }], interactions: [...lead.interactions, { id: uid(), at, type: 'followup', text: `Follow-up scheduled for ${get('due').replace('T', ' ')}. ${get('note')}` }] };
          }
          if (mode === 'visit') next = { ...lead, preferredStore: get('store'), interactions: [...lead.interactions, { id: uid(), at, type: 'visit', text: `Visited ${get('store')}. ${get('note')}` }] };
          if (update(next)) { if (mode === 'call') setCallLogged(true); setMode(null); } else setError('Unable to save. Close this form and check the workspace message.');
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save'); }
      }}>
        <div className="mb-4 flex items-start justify-between gap-4"><div><h2 className="text-xl font-semibold text-ink">{mode === 'call' ? 'Record call outcome' : mode === 'note' ? 'Add a note' : mode === 'visit' ? 'Record store visit' : 'Schedule follow-up'}</h2><p className="mt-1 text-sm text-ink-2">{lead.name} · {leadPhone(lead)}</p></div><button type="button" className={button} onClick={() => setMode(null)}>Close</button></div>
        {mode === 'call' && <CallFields lead={lead} />}
        {mode === 'followup' && <Field label="Follow-up date and time (IST)"><input autoFocus required name="due" type="datetime-local" min={nowLocal().slice(0, 16)} className={input} /></Field>}
        {mode === 'visit' && <Field label="Visited store"><select name="store" required className={input} defaultValue={lead.preferredStore === 'Online' ? '' : lead.preferredStore}><option value="">Select store</option><option value="MG">MG Road</option><option value="JAYNAGAR">Jayanagar</option></select></Field>}
        <div className="mt-4"><Field label="Notes"><textarea autoFocus={mode === 'note'} name="note" required={mode === 'note'} rows={4} className={input} placeholder="What did the customer say? What should happen next?" /></Field></div>
        {mode === 'call' && <div className="mt-4"><Field label="Logged by"><select name="salesperson" required className={input} defaultValue={salespersonName}><option>{salespersonName}</option></select></Field></div>}
        {mode === 'call' && <><button type="button" className={createFollowup ? 'mt-4 rounded-xl border border-status-good/30 bg-status-good/10 px-3 py-2 text-xs font-medium text-status-good' : `${button} mt-4`} onClick={() => { setCreateFollowup(!createFollowup); setFollowupChoice(''); }}>{createFollowup ? 'Remove follow-up' : 'Follow-up'}</button>{createFollowup && <div className="mt-4 grid gap-3 sm:grid-cols-2"><Field label="Follow up"><select name="followupChoice" required className={input} value={followupChoice} onChange={event => setFollowupChoice(event.target.value)}><option value="">Choose when</option><option value="tomorrow">Tomorrow</option><option value="three-days">After three days</option><option value="date">Select a date</option></select></Field>{followupChoice === 'date' && <Field label="Follow-up date"><input name="followupDate" required type="date" min={addDays(nowLocal().slice(0, 10), 1)} className={input} /></Field>}</div>}</>}
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <button className={`${primary} mt-4`} type="submit">Save {mode === 'call' ? 'call outcome' : mode === 'visit' ? 'visit' : mode}</button>
      </form>
    </div>}
  </>;
}
function CallFields({ lead }: { lead: Lead }) {
  const [outcome, setOutcome] = useState<Outcome>('Connected / interested');
  const [store, setStore] = useState(lead.preferredStore);
  const interested = outcome === 'Connected / interested';
  return <div className="space-y-4">
    <Field label="Call outcome"><select autoFocus name="outcome" className={input} value={outcome} onChange={e => setOutcome(e.target.value as Outcome)}>{OUTCOMES.map(o => <option key={o}>{o}</option>)}</select></Field>
    <Field label={`Preferred store${interested ? ' *' : ''}`}><select name="store" className={input} required={interested} value={store} onChange={e => setStore(e.target.value)}><option value="">Not decided</option>{STORES.map(s => <option key={s} value={s}>{storeName(s)}</option>)}</select></Field>
    <div className="grid gap-3 sm:grid-cols-2"><Field label="Product"><input name="product" defaultValue={lead.product} className={input} required={interested && store === 'Online'} /></Field><Field label="Category"><input name="category" defaultValue={lead.category} className={input} required={interested && store === 'Online'} /></Field></div>
    {NOT_CONNECTED.includes(outcome)
      ? <p className="text-xs font-medium text-ink-2">Not connected: this lead goes to the follow-up queue for tomorrow at {NOT_CONNECTED_FOLLOWUP_TIME}. Use the Follow-up button below to pick another day.</p>
      : <p className="text-xs text-ink-muted">Use the Follow-up button below to add this lead to the follow-up queue with the current IST time.</p>}
  </div>;
}

function addDays(date: string, days: number) {
  const [year, month, day] = date.split('-').map(Number);
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return result.toISOString().slice(0, 10);
}
