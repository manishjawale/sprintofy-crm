import React, { useEffect, useState } from 'react';
import { useAuth, useFetch, useToast, navigate, useLists, withCurrent, useLocation } from '../core.jsx';
import { post, put, del, qs } from '../api.js';
import { LEAD_STATUSES, OPEN_LEAD_STATUSES, ACTIVITY_KINDS, inr, fmtDateTime, todayISO, addDays } from '../lib.js';
import { Pill, Due, Modal, Field, Select, Empty, Loading, ErrorNote, PageHead, ConfirmButton } from '../ui.jsx';
import { DealForm } from './Deals.jsx';
import { CustomerForm } from './Customers.jsx';
import { QuoteStrip } from './Quotes.jsx';
import { MeetingStrip } from './Meetings.jsx';

const VIEWS = [['open', 'Open'], ['due', 'Follow-up due'], ['New', 'New'], ['Converted', 'Converted'], ['Lost', 'Lost'], ['all', 'All']];

export default function Leads() {
  const L = useLists();
  const { can } = useAuth();
  const all = can('leads.view.all');
  const [view, setView] = useState('open');
  const [f, setF] = useState({ q: '', source: '', owner_id: '' });
  const [editing, setEditing] = useState(null);
  const { query: loc } = useLocation();
  const [openId, setOpenId] = useState(loc.open ? Number(loc.open) || null : null);
  // Links from search and the dashboard: /leads?open=12 or /leads?new=1
  useEffect(() => {
    if (loc.open) setOpenId(Number(loc.open) || null);
    if (loc.new && can('leads.create')) setEditing({});
    if (loc.open || loc.new) navigate('/leads', { replace: true });
  }, [loc.open, loc.new]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = { ...f, status: ['open', 'New', 'Converted', 'Lost'].includes(view) ? view : '', follow: view === 'due' ? 'due' : '' };
  const { data, error, loading, reload } = useFetch(`/leads${qs(query)}`);
  const due = useFetch('/leads?follow=due').data || [];
  const people = useFetch(can('users.view', 'users.manage') ? '/users' : null).data || [];
  const leads = data || [];
  const today = todayISO();
  const dueToday = due.filter((l) => l.next_follow_up === today).length;

  return (
    <>
      <PageHead title={all ? 'Leads' : 'My leads'}
        sub={`${dueToday} follow-up${dueToday === 1 ? '' : 's'} due today, ${due.length - dueToday} overdue. ${all ? '' : 'Only leads assigned to you are shown.'}`}>
        {can('leads.create') && <button className="btn red" onClick={() => setEditing({})}>+ Add lead</button>}
      </PageHead>
      <div className="tools">
        <div className="seg" role="group" aria-label="Lead view">
          {VIEWS.map(([v, l]) => <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{l}{v === 'due' && due.length ? ` (${due.length})` : ''}</button>)}
        </div>
        <input type="search" placeholder="Search name, company, phone…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search leads" />
        <Select value={f.source} onChange={(v) => setF({ ...f, source: v })} options={L.lead_source} placeholder="All sources" aria-label="Source" />
        {all && <Select value={f.owner_id} onChange={(v) => setF({ ...f, owner_id: v })} options={[['none', 'Unassigned'], ...people.filter((p) => p.is_active).map((p) => [p.id, p.name])]} placeholder="All owners" aria-label="Owner" />}
      </div>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !leads.length ? (
        <Empty title={view === 'due' ? 'No follow-ups due' : 'No leads here'} action={can('leads.create') && <button className="btn red" onClick={() => setEditing({})}>+ Add lead</button>}>
          {view === 'due' ? 'You are all caught up.' : 'Add every enquiry — calls, WhatsApp, website, ads, referrals — so nothing slips.'}
        </Empty>
      ) : (
        <table className="stack">
          <thead><tr><th>Lead</th><th>Service</th><th>Source</th><th className="num">Budget</th><th>Status</th>{all && <th>Owner</th>}<th>Next follow-up</th></tr></thead>
          <tbody>
            {leads.map((l) => {
              const closed = ['Converted', 'Lost'].includes(l.status);
              return (
                <tr key={l.id}>
                  <td data-l="Lead"><button className="lnk" onClick={() => setOpenId(l.id)}>{l.name}</button><small>{[l.company, l.phone].filter(Boolean).join(' · ')}</small></td>
                  <td data-l="Service">{l.service || '—'}</td>
                  <td data-l="Source">{l.source || '—'}</td>
                  <td data-l="Budget" className="num">{l.budget ? inr(l.budget) : '—'}</td>
                  <td data-l="Status"><Pill v={l.status} /></td>
                  {all && <td data-l="Owner">{l.owner_name || <span className="red">Unassigned</span>}</td>}
                  <td data-l="Next follow-up">{closed ? <span className="mut">—</span> : <Due date={l.next_follow_up} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {editing && <LeadForm lead={editing} people={people} onClose={() => setEditing(null)} onSaved={(l) => { setEditing(null); reload(); if (!editing.id) setOpenId(l.id); }} />}
      {openId && !editing && <LeadDetail id={openId} people={people} onClose={() => setOpenId(null)} onEdit={setEditing} onChanged={reload} />}
    </>
  );
}

function LeadForm({ lead, people, onClose, onSaved }) {
  const L = useLists();
  const { can, user } = useAuth();
  const toast = useToast();
  const isNew = !lead.id;
  const [v, setV] = useState({ name: '', company: '', phone: '', email: '', city: '', source: '', service: '', requirement: '', budget: '', status: 'New', owner_id: isNew ? user.id : '', next_follow_up: todayISO(), ...lead });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  const owners = people.filter((p) => p.is_active && ['sales', 'manager', 'admin'].includes(p.role));
  const telecallers = useFetch(can('leads.assign') ? '/meetings/people' : null).data?.telecallers || [];

  const submit = async (e) => {
    e.preventDefault();
    if (!v.phone && !v.email) { setErr('Add a phone number or an email so the team can follow up.'); return; }
    setBusy(true); setErr('');
    const body = { name: v.name, company: v.company, phone: v.phone, email: v.email, city: v.city, source: v.source, service: v.service, requirement: v.requirement, budget: v.budget, next_follow_up: v.next_follow_up || null };
    if (!isNew) body.status = v.status;
    if (can('leads.assign')) body.owner_id = v.owner_id ? Number(v.owner_id) : null;
    if (can('leads.assign') && telecallers.length) body.telecaller_id = v.telecaller_id ? Number(v.telecaller_id) : null;
    try {
      const saved = isNew ? await post('/leads', body) : await put(`/leads/${lead.id}`, body);
      toast(isNew ? 'Lead added' : 'Lead saved');
      onSaved(saved);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  };

  return (
    <Modal title={isNew ? 'Add lead' : 'Edit lead'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Name" required><input required value={v.name} onChange={set('name')} /></Field>
          <Field label="Company / business"><input value={v.company} onChange={set('company')} /></Field>
          <Field label="Phone / WhatsApp"><input type="tel" value={v.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input type="email" value={v.email} onChange={set('email')} /></Field>
          <Field label="City"><input value={v.city} onChange={set('city')} /></Field>
          <Field label="Lead source"><Select value={v.source} onChange={set('source')} options={withCurrent(L.lead_source, v.source)} /></Field>
          <Field label="Service interested in"><Select value={v.service} onChange={set('service')} options={withCurrent([...L.service, 'Multiple / not sure'], v.service)} /></Field>
          <Field label="Budget (₹)"><input type="number" min="0" inputMode="numeric" value={v.budget} onChange={set('budget')} /></Field>
          <Field label="Next follow-up"><input type="date" value={v.next_follow_up || ''} onChange={set('next_follow_up')} /></Field>
          {!isNew && <Field label="Status"><Select value={v.status} onChange={set('status')} options={LEAD_STATUSES} placeholder={null} /></Field>}
          {can('leads.assign') && <Field label="Owner (salesperson)"><Select value={v.owner_id} onChange={set('owner_id')} options={owners.map((p) => [p.id, p.name])} placeholder="Unassigned" /></Field>}
          {can('leads.assign') && telecallers.length > 0 && <Field label="Telecaller" hint="Who calls this lead"><Select value={v.telecaller_id} onChange={set('telecaller_id')} options={telecallers.map((p) => [p.id, p.name])} placeholder="None" /></Field>}
          <Field label="Requirement" wide><textarea rows={3} value={v.requirement} onChange={set('requirement')} placeholder="What do they need? Pages, features, timeline…" /></Field>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn red" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Add lead' : 'Save changes'}</button></div>
      </form>
    </Modal>
  );
}

function LeadDetail({ id, people, onClose, onEdit, onChanged }) {
  const L = useLists();
  const { can, user } = useAuth();
  const toast = useToast();
  const { data: l, error, reload } = useFetch(`/leads/${id}`);
  const [act, setAct] = useState({ kind: 'Call', body: '', next_follow_up: addDays(todayISO(), 2), status: '' });
  const [mode, setMode] = useState(null); // 'deal' | 'customer' | 'lost'
  const [lost, setLost] = useState('');
  const editable = l && (can('leads.edit.all') || l.owner_id === user.id);
  const refresh = () => { reload(); onChanged(); };

  const log = async (e) => {
    e.preventDefault();
    if (!act.body.trim()) return;
    try {
      await post(`/leads/${id}/activities`, { kind: act.kind, body: act.body, next_follow_up: act.next_follow_up || null, ...(act.status ? { status: act.status } : {}) });
      toast('Logged'); setAct({ ...act, body: '', status: '' }); refresh();
    } catch (err) { toast(err.message, 'bad'); }
  };
  const markLost = async () => {
    try { await put(`/leads/${id}`, { status: 'Lost', lost_reason: lost || 'Other' }); toast('Marked as lost'); setMode(null); refresh(); } catch (err) { toast(err.message, 'bad'); }
  };

  if (l && mode === 'deal') {
    return <DealForm deal={{ title: `${l.company || l.name} – ${l.service && !l.service.startsWith('Multiple') ? l.service : 'Project'}`, client_name: l.company || l.name, contact_name: l.name, contact_phone: l.phone, contact_email: l.email, service: l.service && !l.service.startsWith('Multiple') ? l.service : undefined, source: l.source, value: l.budget || '', notes: l.requirement, lead_id: l.id }}
      people={people} onClose={() => setMode(null)} onSaved={() => { setMode(null); refresh(); toast('Deal created from lead'); }} />;
  }
  if (l && mode === 'customer') {
    return <CustomerForm customer={{ name: l.company || l.name, contact_name: l.name, phone: l.phone, email: l.email, city: l.city, lead_id: l.id, deal_id: l.deal_id || undefined }}
      onClose={() => setMode(null)} onSaved={(c) => { onChanged(); navigate(`/customers/${c.id}`); }} />;
  }

  return (
    <Modal title={l ? l.name : 'Lead'} onClose={onClose} wide>
      <ErrorNote error={error} />
      {!l ? <Loading /> : (
        <>
          <div className="acts" style={{ marginTop: 4 }}>
            <Pill v={l.status} />{l.company && <span className="mut">{l.company}</span>}<span className="sp" />
            {editable && !['Converted', 'Lost'].includes(l.status) && <>
              {can('deals.create') && <button className="btn sm red" onClick={() => setMode('deal')}>Convert to deal</button>}
              {can('customers.create') && <button className="btn sm ghost" onClick={() => setMode('customer')}>Make customer</button>}
              <button className="btn sm ghost" onClick={() => setMode(mode === 'lost' ? null : 'lost')}>Mark lost</button>
            </>}
            {editable && l.status === 'Converted' && !l.customer_id && can('customers.create') && <button className="btn sm red" onClick={() => setMode('customer')}>Make customer</button>}
            {editable && <button className="btn sm ghost" onClick={() => onEdit(l)}>Edit</button>}
            {can('leads.delete') && <ConfirmButton className="btn sm ghost danger" onConfirm={async () => { await del(`/leads/${id}`); toast('Lead deleted'); onChanged(); onClose(); }} />}
          </div>
          {mode === 'lost' && (
            <div className="acts sec">
              <Select value={lost} onChange={setLost} options={L.lost_reason} placeholder="Choose a reason" aria-label="Lost reason" className="inline-sel" />
              <button className="btn sm danger ghost" onClick={markLost}>Confirm lost</button>
            </div>
          )}
          <dl className="meta sec">
            {l.phone && <><dt>Phone</dt><dd><a href={`tel:${l.phone.replace(/\s/g, '')}`}>{l.phone}</a> · <a href={`https://wa.me/${l.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WhatsApp</a></dd></>}
            {l.email && <><dt>Email</dt><dd>{l.email}</dd></>}
            {l.city && <><dt>City</dt><dd>{l.city}</dd></>}
            <dt>Source</dt><dd>{l.source || '—'}</dd>
            <dt>Service</dt><dd>{l.service || '—'}</dd>
            {l.budget > 0 && <><dt>Budget</dt><dd>{inr(l.budget)}</dd></>}
            <dt>Owner</dt><dd>{l.owner_name || 'Unassigned'}</dd>
            {l.telecaller_name && <><dt>Telecaller</dt><dd>{l.telecaller_name}{l.call_attempts > 0 ? ` · ${l.call_attempts} call${l.call_attempts > 1 ? 's' : ''}, last: ${l.last_call_outcome}` : ''}</dd></>}
            {!['Converted', 'Lost'].includes(l.status) && <><dt>Next follow-up</dt><dd><Due date={l.next_follow_up} /></dd></>}
            {l.last_contacted_at && <><dt>Last contacted</dt><dd>{fmtDateTime(l.last_contacted_at)}</dd></>}
            {l.lost_reason && l.status === 'Lost' && <><dt>Lost reason</dt><dd>{l.lost_reason}</dd></>}
            {l.deal_title && <><dt>Deal</dt><dd>{l.deal_title}</dd></>}
            {l.customer_name && <><dt>Customer</dt><dd>{l.customer_name}</dd></>}
          </dl>
          {l.requirement && <p className="sec prewrap">{l.requirement}</p>}
          <MeetingStrip lead={l} />
          <QuoteStrip filter={{ lead_id: l.id }} create={l.status !== 'Lost' ? (l.customer_id ? { customer_id: l.customer_id } : { lead_id: l.id }) : null} />
          <div className="sec">
            <h3>Follow-ups &amp; activity</h3>
            {editable && !['Converted', 'Lost'].includes(l.status) && (
              <form className="logf three" onSubmit={log}>
                <Select value={act.kind} onChange={(k) => setAct({ ...act, kind: k })} options={ACTIVITY_KINDS} placeholder={null} aria-label="Type" />
                <textarea rows={2} placeholder="What happened? What's the next step?" value={act.body} onChange={(e) => setAct({ ...act, body: e.target.value })} aria-label="Note" />
                <label className="fld"><span>Next follow-up</span><input type="date" value={act.next_follow_up} onChange={(e) => setAct({ ...act, next_follow_up: e.target.value })} /></label>
                <label className="fld"><span>Status</span><Select value={act.status} onChange={(s) => setAct({ ...act, status: s })} options={OPEN_LEAD_STATUSES} placeholder="No change" /></label>
                <button className="btn sm">Save</button>
              </form>
            )}
            <ul className="tl">
              {l.activity.map((a) => <li key={a.id}><time>{fmtDateTime(a.created_at)}</time><div><Pill v={a.kind} /> <span className="mut">{a.user_name || 'Website'}</span><p className="prewrap">{a.body}</p></div></li>)}
            </ul>
          </div>
        </>
      )}
    </Modal>
  );
}
