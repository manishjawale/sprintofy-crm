// Call desk for telecallers: work the calling queue, tap to call, log the outcome in seconds,
// schedule call-backs and book meetings for the sales team. Managers also get import, distribution,
// the telecalling report and the call log.
import React, { useEffect, useMemo, useState } from 'react';
import { useAuth, useFetch, useToast, useLocation, navigate, useLists, withCurrent } from '../core.jsx';
import { post, put, qs } from '../api.js';
import { inr, fmtDate, todayISO, addDays, whenText, ago, duration, telHref, waHref, toLocalInput, fromLocalInput } from '../lib.js';
import { Pill, Modal, Field, Select, Empty, Loading, ErrorNote, PageHead } from '../ui.jsx';
import { ComboChart } from '../charts.jsx';
import { MeetingFields, blankMeeting, meetingBody, mapsHref } from './Meetings.jsx';

const OUTCOMES = [
  ['Meeting booked', 'g'], ['Interested', 's'], ['Call back', 's'], ['No answer', 'w'],
  ['Busy', 'w'], ['Switched off', 'w'], ['Not interested', 'r'], ['Wrong number', 'r'],
];
const NEEDS_CALLBACK = ['Interested', 'Call back', 'No answer', 'Busy', 'Switched off'];
const UNANSWERED = ['No answer', 'Busy', 'Switched off'];
const TABS = [['due', 'Due now'], ['new', 'New'], ['later', 'Later'], ['booked', 'Meetings booked'], ['pool', 'Pool'], ['all', 'All']];

export default function CallDesk() {
  const { can } = useAuth();
  const { query } = useLocation();
  const manager = can('calls.view.all');
  const view = manager ? query.view || 'queue' : 'queue';
  const go = (v) => navigate(v === 'queue' ? '/calls' : `/calls?view=${v}`);
  return (
    <>
      {manager && (
        <div className="seg top" role="tablist" aria-label="Call desk sections">
          {[['queue', 'Queue'], ['report', 'Report'], ['log', 'Call log']].map(([k, l]) => <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => go(k)}>{l}</button>)}
        </div>
      )}
      {view === 'report' ? <Report /> : view === 'log' ? <CallLogList /> : <Queue />}
    </>
  );
}

/* ------------------------------ Queue ------------------------------ */

function Queue() {
  const { can } = useAuth();
  const toast = useToast();
  const manager = can('calls.view.all');
  const caller = can('calls.make');
  const [f, setF] = useState({ tab: 'due', q: '', telecaller_id: '' });
  const { data, error, loading, reload } = useFetch(`/calls/queue${qs(f)}`);
  const people = useFetch(manager || can('leads.assign') ? '/meetings/people' : null).data;
  const [modal, setModal] = useState(null);
  const rows = data?.rows || [];
  const c = data?.counts || {};
  const t = data?.today || {};
  const take = async (n) => {
    try { const r = await post('/calls/claim', { count: n }); toast(r.claimed ? `${r.claimed} lead${r.claimed > 1 ? 's' : ''} added to your queue` : 'The pool is empty'); setF({ ...f, tab: 'new' }); } catch (e) { toast(e.message, 'bad'); }
  };
  const done = () => { setModal(null); reload(); };

  return (
    <>
      <PageHead title="Call desk" sub={manager && !f.telecaller_id ? 'All telecallers. Pick one to see their queue.' : 'Call, log the outcome, book meetings for sales. Due call-backs first.'}>
        {caller && <button className="btn ghost" onClick={() => setModal({ kind: 'add' })}>+ Lead</button>}
        {can('leads.create') && <button className="btn ghost" onClick={() => setModal({ kind: 'import' })}>Import list</button>}
        {can('leads.assign') && <button className="btn ghost" onClick={() => setModal({ kind: 'distribute' })}>Distribute pool</button>}
      </PageHead>

      <div className="kpis kpis4">
        <div className="kpi"><span className="l">Calls today</span><b>{t.calls ?? '–'}</b><span>{t.talk_sec ? `${duration(t.talk_sec)} talk time` : ' '}</span></div>
        <div className="kpi"><span className="l">Connected</span><b>{t.connected ?? '–'}</b><span>{t.calls ? `${Math.round((t.connected / t.calls) * 100)}% of calls` : ' '}</span></div>
        <div className="kpi"><span className="l">Meetings booked</span><b>{t.meetings ?? '–'}</b><span>today</span></div>
        <div className="kpi"><span className="l">Due now</span><b className={c.due ? 'red' : ''}>{c.due ?? '–'}</b><span>{c.new ? `${c.new} never called` : ' '}</span></div>
      </div>

      <div className="tools">
        <div className="seg" role="group" aria-label="Queue">
          {TABS.filter(([k]) => k !== 'pool' || caller || manager).map(([k, l]) => (
            <button key={k} className={f.tab === k ? 'on' : ''} onClick={() => setF({ ...f, tab: k })}>{l}{c[k] > 0 && <span className={`badge ${k === 'due' ? '' : 'soft'}`}>{c[k]}</span>}</button>
          ))}
        </div>
        <input type="search" placeholder="Search name, company, phone…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search leads" />
        {manager && people && <Select value={f.telecaller_id} onChange={(x) => setF({ ...f, telecaller_id: x })} options={people.telecallers.map((p) => [p.id, p.name])} placeholder="All telecallers" aria-label="Telecaller" />}
      </div>
      {f.tab === 'pool' && caller && rows.length > 0 && (
        <div className="notice static">
          <span>{c.pool} unassigned lead{c.pool === 1 ? '' : 's'} waiting. Take some into your queue, or just call one — it becomes yours.</span>
          <span className="acts"><button className="btn red sm" onClick={() => take(10)}>Take 10</button><button className="btn ghost sm" onClick={() => take(25)}>Take 25</button></span>
        </div>
      )}
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !rows.length ? (
        <Empty title={f.tab === 'due' ? 'Nothing due right now' : f.tab === 'pool' ? 'The pool is empty' : 'No leads here'}>
          {f.tab === 'due' ? (c.new ? `You have ${c.new} new lead${c.new > 1 ? 's' : ''} never called — open the New tab.` : c.pool && caller ? 'Take leads from the pool to keep calling.' : 'All call-backs are done. 🎉') : 'Leads show up here as they are assigned or imported.'}
        </Empty>
      ) : (
        <div className="callist">
          {rows.map((l) => <CallCard key={l.id} l={l} showCaller={manager && !f.telecaller_id} canCall={caller}
            onOpen={() => setModal({ kind: 'lead', id: l.id })} onCall={() => setModal({ kind: 'log', lead: l, started: Date.now() })} onLog={() => setModal({ kind: 'log', lead: l })} />)}
        </div>
      )}

      {modal?.kind === 'log' && <LogCall lead={modal.lead} started={modal.started} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'lead' && <LeadSheet id={modal.id} telecallers={people?.telecallers} onClose={() => setModal(null)} onChanged={reload}
        onCall={(lead) => setModal({ kind: 'log', lead, started: Date.now() })} onLog={(lead) => setModal({ kind: 'log', lead })} />}
      {modal?.kind === 'add' && <AddLead onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'import' && <ImportList telecallers={people?.telecallers || []} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'distribute' && people && <Distribute telecallers={people.telecallers} pool={c.pool} onClose={() => setModal(null)} onDone={done} />}
    </>
  );
}

function CallCard({ l, showCaller, canCall, onOpen, onCall, onLog }) {
  const overdue = l.callback_at && new Date(l.callback_at) < new Date();
  return (
    <article className="callcard">
      <div className="cwho">
        <button type="button" className="lnk name" onClick={onOpen}>{l.name}</button>
        {l.company && <span className="co">{l.company}</span>}
        <p className="small mut">{[l.city, l.service, l.source].filter(Boolean).join(' · ') || 'No details yet'}</p>
        <p className="small">
          {l.status === 'Meeting booked' && l.next_meeting_at ? <span className="ok">Meeting {whenText(l.next_meeting_at)}{l.owner_name ? ` with ${l.owner_name}` : ''}</span>
            : l.callback_at ? <span className={overdue ? 'red' : ''}>Call back {whenText(l.callback_at)}</span>
              : l.call_attempts === 0 ? <span className="newtag">New</span> : null}
          {l.call_attempts > 0 && <span className="mut"> · {l.call_attempts} call{l.call_attempts > 1 ? 's' : ''}, last: {l.last_call_outcome} {ago(l.last_call_at)}</span>}
          {showCaller && l.telecaller_name && <span className="mut"> · {l.telecaller_name}</span>}
          {['Converted', 'Lost'].includes(l.status) && <> <Pill v={l.status} /></>}
        </p>
      </div>
      <div className="callacts">
        {l.phone ? (
          canCall && !['Converted', 'Lost'].includes(l.status)
            ? <a className="btn red callbtn" href={telHref(l.phone)} onClick={onCall} aria-label={`Call ${l.name} on ${l.phone}`}><span aria-hidden="true">📞</span> {l.phone}</a>
            : <a className="btn ghost" href={telHref(l.phone)}>{l.phone}</a>
        ) : <span className="mut small">No number</span>}
        <span className="row2">
          {l.phone && <a className="btn ghost sm" href={waHref(l.phone)} target="_blank" rel="noreferrer">WhatsApp</a>}
          {canCall && !['Converted', 'Lost'].includes(l.status) && <button type="button" className="btn ghost sm" onClick={onLog}>Log call</button>}
        </span>
      </div>
    </article>
  );
}

/* ------------------------------ Log a call ------------------------------ */

const at = (dayOffset, h, m = 0) => { const t = new Date(); t.setDate(t.getDate() + dayOffset); t.setHours(h, m, 0, 0); return t; };
function presets() {
  const now = new Date();
  const list = [['1h', 'In 1 hour', new Date(now.getTime() + 3600e3)], ['3h', 'In 3 hours', new Date(now.getTime() + 3 * 3600e3)]];
  if (now.getHours() < 17) list.push(['eve', 'This evening 6 pm', at(0, 18)]);
  list.push(['tom', 'Tomorrow 11 am', at(1, 11)], ['tom4', 'Tomorrow 4 pm', at(1, 16)]);
  return list;
}

function Timer({ started }) {
  const [, tick] = useState(0);
  useEffect(() => { if (!started) return undefined; const i = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(i); }, [started]);
  if (!started) return null;
  return <span className="timer" aria-label="Call time">{duration(Math.round((Date.now() - started) / 1000))}</span>;
}

export function LogCall({ lead, started, onClose, onDone }) {
  const toast = useToast();
  const L = useLists();
  const people = useFetch('/meetings/people').data;
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  const [cb, setCb] = useState({ key: '', custom: '' });
  const [close, setClose] = useState(true);
  const [reason, setReason] = useState('');
  const [mins, setMins] = useState('');
  const [m, setM] = useState(() => blankMeeting(lead));
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const pre = useMemo(presets, []);
  const pick = (o) => {
    setOutcome(o); setErr(null);
    if (UNANSWERED.includes(o) && !cb.key) setCb({ key: '3h', custom: '' });
    if (o === 'Call back' && cb.key === '3h') setCb({ key: '', custom: '' });
    if (o === 'Interested' && !cb.key) setCb({ key: 'tom', custom: '' });
  };
  const callbackIso = () => {
    if (cb.key === 'custom') return fromLocalInput(cb.custom);
    const p = pre.find((x) => x[0] === cb.key);
    return p ? p[2].toISOString() : null;
  };
  const submit = async (e, anyway = false) => {
    e?.preventDefault();
    if (!outcome) { setErr({ msg: 'Choose what happened on the call.' }); return; }
    const sec = started ? Math.round((Date.now() - started) / 1000) : Math.round((Number(mins) || 0) * 60);
    const body = { lead_id: lead.id, outcome, notes, duration_sec: UNANSWERED.includes(outcome) ? 0 : Math.min(sec, 6 * 3600) };
    if (NEEDS_CALLBACK.includes(outcome)) { const iso = callbackIso(); if (iso) body.callback_at = iso; }
    if (outcome === 'Call back' && !body.callback_at) { setErr({ msg: 'Choose when to call back.' }); return; }
    if (['Not interested', 'Wrong number'].includes(outcome)) { body.close = close; if (reason) body.lost_reason = reason; }
    if (outcome === 'Meeting booked') body.meeting = meetingBody({ ...m, allow_clash: anyway });
    setBusy(true);
    try {
      await post('/calls', body);
      toast(outcome === 'Meeting booked' ? `Meeting booked with ${people?.sales.find((p) => String(p.id) === String(m.assigned_to))?.name || 'sales'}` : `Logged: ${outcome}`);
      onDone();
    } catch (e2) { setErr({ msg: e2.message, clash: e2.status === 409 }); setBusy(false); }
  };

  return (
    <Modal title={`Call — ${lead.name}${lead.company ? `, ${lead.company}` : ''}`} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <p className="callhead">
          <a href={telHref(lead.phone)}>{lead.phone}</a>
          {started ? <Timer started={started} /> : <label className="mins">Call length <input type="number" min="0" step="0.5" value={mins} onChange={(e) => setMins(e.target.value)} aria-label="Call length in minutes" /> min</label>}
          {lead.call_attempts > 0 && <span className="mut small">Call #{lead.call_attempts + 1} · last: {lead.last_call_outcome}</span>}
        </p>
        {lead.requirement && <p className="small brief">{lead.requirement}</p>}
        <fieldset className="outcomes">
          <legend>What happened?</legend>
          {OUTCOMES.map(([o, tone]) => (
            <button type="button" key={o} className={`oc ${tone} ${outcome === o ? 'on' : ''}`} aria-pressed={outcome === o} onClick={() => pick(o)}>{o}</button>
          ))}
        </fieldset>

        {NEEDS_CALLBACK.includes(outcome) && (
          <Field label={UNANSWERED.includes(outcome) ? 'Try again' : 'Call back'} required={outcome === 'Call back'}>
            <div className="chips">
              {pre.map(([k, l]) => <button type="button" key={k} className={`chip ${cb.key === k ? 'on' : ''}`} onClick={() => setCb({ key: k, custom: '' })}>{l}</button>)}
              <button type="button" className={`chip ${cb.key === 'custom' ? 'on' : ''}`} onClick={() => setCb({ key: 'custom', custom: cb.custom || toLocalInput(at(1, 11)) })}>Pick time</button>
            </div>
            {cb.key === 'custom' && <input type="datetime-local" value={cb.custom} min={toLocalInput(new Date())} onChange={(e) => setCb({ key: 'custom', custom: e.target.value })} aria-label="Call back at" />}
          </Field>
        )}

        {outcome === 'Meeting booked' && (people ? (
          <>
            <MeetingFields v={m} setV={setM} people={people.sales} lead={lead} />
            <label className="check"><input type="checkbox" checked={m.handover !== false} onChange={(e) => setM({ ...m, handover: e.target.checked })} />
              <span>Hand the lead over to the salesperson<small>They become the owner and see it in their leads and meetings.</small></span></label>
          </>
        ) : <Loading />)}

        {['Not interested', 'Wrong number'].includes(outcome) && (
          <div className="g2">
            <label className="check"><input type="checkbox" checked={close} onChange={(e) => setClose(e.target.checked)} /><span>Close this lead<small>Marks it lost and removes it from the queue.</small></span></label>
            {close && outcome === 'Not interested' && <Field label="Reason" required><Select required value={reason} onChange={setReason} options={withCurrent(L.lost_reason, reason)} placeholder="Choose a reason" /></Field>}
          </div>
        )}

        <Field label="Notes" wide><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={outcome === 'Meeting booked' ? 'Anything else from the call…' : 'What they said, best time to call…'} /></Field>
        {err && <div className="err" role="alert">{err.msg}{err.clash && <> <button type="button" className="btn ghost sm" onClick={() => submit(null, true)}>Book anyway</button></>}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn red" disabled={busy}>{busy ? 'Saving…' : outcome === 'Meeting booked' ? 'Book meeting' : 'Save'}</button></div>
      </form>
    </Modal>
  );
}

/* ------------------------------ Lead sheet ------------------------------ */

function LeadSheet({ id, telecallers, onClose, onChanged, onCall, onLog }) {
  const { can } = useAuth();
  const toast = useToast();
  const L = useLists();
  const { data: l, error, reload } = useFetch(`/calls/leads/${id}`);
  const [edit, setEdit] = useState(null);
  if (error) return <Modal title="Lead" onClose={onClose}><ErrorNote error={error} /></Modal>;
  if (!l) return <Modal title="Lead" onClose={onClose}><Loading /></Modal>;
  const open = !['Converted', 'Lost'].includes(l.status);
  const save = async (e) => {
    e.preventDefault();
    try { await put(`/calls/leads/${l.id}`, { ...edit, budget: Number(edit.budget) || 0 }); toast('Saved'); setEdit(null); reload(); onChanged(); } catch (e2) { toast(e2.message, 'bad'); }
  };
  const assign = async (tid) => {
    try { await put(`/calls/leads/${l.id}/telecaller`, { telecaller_id: tid ? Number(tid) : null }); toast('Updated'); reload(); onChanged(); } catch (e2) { toast(e2.message, 'bad'); }
  };
  const take = async () => { try { await post('/calls/claim', { lead_ids: [l.id] }); toast('Added to your queue'); reload(); onChanged(); } catch (e2) { toast(e2.message, 'bad'); } };
  return (
    <Modal title={l.company ? `${l.name} · ${l.company}` : l.name} onClose={onClose} wide>
      <div className="lsheet">
        <p className="acts">
          <Pill v={l.status} />
          {l.phone && can('calls.make') && open && <a className="btn red" href={telHref(l.phone)} onClick={() => onCall(l)}>📞 Call {l.phone}</a>}
          {l.phone && <a className="btn ghost" href={waHref(l.phone)} target="_blank" rel="noreferrer">WhatsApp</a>}
          {can('calls.make') && open && <button className="btn ghost" onClick={() => onLog(l)}>Log call</button>}
          {l.is_pool && can('calls.make') && <button className="btn ghost" onClick={take}>Take this lead</button>}
        </p>
        {edit ? (
          <form className="form" onSubmit={save}>
            <div className="g2">
              <Field label="Name" required><input required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="Company"><input value={edit.company} onChange={(e) => setEdit({ ...edit, company: e.target.value })} /></Field>
              <Field label="Phone"><input type="tel" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
              <Field label="Email"><input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
              <Field label="City"><input value={edit.city} onChange={(e) => setEdit({ ...edit, city: e.target.value })} /></Field>
              <Field label="Service"><Select value={edit.service} onChange={(x) => setEdit({ ...edit, service: x })} options={withCurrent(L.service, edit.service)} placeholder="Not sure yet" /></Field>
              <Field label="Budget (₹)"><input type="number" min="0" value={edit.budget} onChange={(e) => setEdit({ ...edit, budget: e.target.value })} /></Field>
              <Field label="Requirement" wide><textarea rows={3} value={edit.requirement} onChange={(e) => setEdit({ ...edit, requirement: e.target.value })} /></Field>
            </div>
            <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={() => setEdit(null)}>Cancel</button><button className="btn red">Save</button></div>
          </form>
        ) : (
          <dl className="meta">
            {l.email && <><dt>Email</dt><dd><a href={`mailto:${l.email}`}>{l.email}</a></dd></>}
            {l.city && <><dt>City</dt><dd><a href={mapsHref(`${l.company} ${l.city}`)} target="_blank" rel="noreferrer">{l.city}</a></dd></>}
            <dt>Service</dt><dd>{l.service || '—'}</dd>
            {l.budget > 0 && <><dt>Budget</dt><dd>{inr(l.budget)}</dd></>}
            <dt>Source</dt><dd>{l.source || '—'}</dd>
            <dt>Telecaller</dt><dd>{can('leads.assign') && telecallers
              ? <Select value={l.telecaller_id || ''} onChange={assign} options={telecallers.map((p) => [p.id, p.name])} placeholder="Pool (unassigned)" aria-label="Telecaller" className="inline-sel" />
              : l.telecaller_name || 'Pool (unassigned)'}</dd>
            {l.owner_name && <><dt>Salesperson</dt><dd>{l.owner_name}</dd></>}
            {l.callback_at && open && <><dt>Call back</dt><dd>{whenText(l.callback_at)}</dd></>}
            {l.lost_reason && <><dt>Lost reason</dt><dd>{l.lost_reason}</dd></>}
            {l.requirement && <><dt>Requirement</dt><dd className="prewrap">{l.requirement}</dd></>}
          </dl>
        )}
        {!edit && (can('calls.view.all') || l.telecaller_id) && <button type="button" className="btn ghost sm" onClick={() => setEdit({ name: l.name, company: l.company, phone: l.phone, email: l.email, city: l.city, service: l.service, budget: l.budget || '', requirement: l.requirement })}>Edit details</button>}

        {l.meetings.length > 0 && (
          <div className="sec"><h3>Meetings</h3>
            <ul className="list">{l.meetings.map((m) => <li key={m.id}><span>{whenText(m.starts_at)} · {m.mode} with {m.assigned_name}<small>{m.outcome || m.location}</small></span><Pill v={m.status} /></li>)}</ul>
          </div>
        )}
        <div className="sec"><h3>Calls ({l.calls.length})</h3>
          {l.calls.length ? (
            <ul className="list">{l.calls.slice(0, 20).map((c) => (
              <li key={c.id}><span>{c.outcome}{c.duration_sec > 0 && <span className="mut"> · {duration(c.duration_sec)}</span>}<small>{whenText(c.created_at)} · {c.user_name}{c.notes ? ` — ${c.notes}` : ''}</small></span></li>
            ))}</ul>
          ) : <p className="none">Not called yet.</p>}
        </div>
        <div className="sec"><h3>History</h3>
          <ul className="list">{l.activity.slice(0, 15).map((a) => <li key={a.id}><span>{a.body}<small>{whenText(a.created_at)} · {a.user_name || 'System'}</small></span></li>)}</ul>
        </div>
      </div>
    </Modal>
  );
}

/* ------------------------------ Add / import / distribute ------------------------------ */

function AddLead({ onClose, onDone }) {
  const toast = useToast();
  const L = useLists();
  const [v, setV] = useState({ name: '', phone: '', company: '', city: '', email: '', service: '', source: 'Inbound call', requirement: '', budget: '' });
  const [err, setErr] = useState('');
  const [dup, setDup] = useState(false);
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  const submit = async (e) => {
    e.preventDefault();
    try { await post('/calls/leads', { ...v, budget: Number(v.budget) || 0, ...(dup ? { allow_duplicate: true } : {}) }); toast('Lead added to your queue'); onDone(); }
    catch (e2) { setErr(e2.message); setDup(/already in the CRM/.test(e2.message)); }
  };
  return (
    <Modal title="Add a lead" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Name" required><input required value={v.name} onChange={set('name')} /></Field>
          <Field label="Phone" required><input required type="tel" value={v.phone} onChange={set('phone')} /></Field>
          <Field label="Company"><input value={v.company} onChange={set('company')} /></Field>
          <Field label="City"><input value={v.city} onChange={set('city')} /></Field>
          <Field label="Service"><Select value={v.service} onChange={set('service')} options={L.service} placeholder="Not sure yet" /></Field>
          <Field label="Source"><Select value={v.source} onChange={set('source')} options={withCurrent(L.lead_source, v.source)} placeholder={null} /></Field>
          <Field label="Requirement" wide><textarea rows={2} value={v.requirement} onChange={set('requirement')} /></Field>
        </div>
        {err && <div className="err" role="alert">{err}{dup && ' Save again to add it anyway.'}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">{dup ? 'Add anyway' : 'Add lead'}</button></div>
      </form>
    </Modal>
  );
}

/** Minimal CSV parser (quotes, commas, new lines inside quotes). */
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
const ALIASES = {
  name: ['name', 'contact', 'contact name', 'person', 'full name', 'customer name', 'owner'],
  phone: ['phone', 'mobile', 'number', 'contact number', 'phone number', 'mobile number', 'whatsapp', 'mobile no', 'phone no'],
  company: ['company', 'business', 'firm', 'company name', 'business name', 'organisation', 'organization'],
  city: ['city', 'location', 'area', 'town'],
  email: ['email', 'email id', 'e-mail', 'mail'],
  service: ['service', 'interested in', 'product'],
  requirement: ['requirement', 'notes', 'remarks', 'comment', 'comments', 'details'],
  budget: ['budget'],
};
export function mapRows(table) {
  if (!table.length) return { rows: [], cols: {} };
  const head = table[0].map((h) => h.trim().toLowerCase());
  const cols = {};
  for (const [k, names] of Object.entries(ALIASES)) { const i = head.findIndex((h) => names.includes(h)); if (i >= 0) cols[k] = i; }
  const hasHeader = 'name' in cols || 'phone' in cols;
  const body = hasHeader ? table.slice(1) : table;
  if (!hasHeader) { cols.name = 0; cols.phone = 1; if (table[0].length > 2) cols.company = 2; if (table[0].length > 3) cols.city = 3; }
  const rows = body.map((r) => {
    const o = {};
    for (const [k, i] of Object.entries(cols)) if (r[i] != null && String(r[i]).trim()) o[k] = String(r[i]).trim();
    if (!o.name && o.company) o.name = o.company;
    return o;
  }).filter((o) => o.name || o.phone);
  return { rows, cols, hasHeader };
}

function ImportList({ telecallers, onClose, onDone }) {
  const { can } = useAuth();
  const toast = useToast();
  const [text, setText] = useState('');
  const [source, setSource] = useState('Imported list');
  const [tids, setTids] = useState([]);
  const [result, setResult] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => mapRows(parseCsv(text)), [text]);
  const file = async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { const r = await post('/calls/import', { rows: parsed.rows, source, telecaller_ids: tids }); setResult(r); toast(`${r.created} leads imported`); }
    catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  if (result) {
    return (
      <Modal title="Import finished" onClose={onDone}>
        <div className="form">
          <p><b>{result.created}</b> new leads added{tids.length ? `, shared between ${tids.length} telecaller${tids.length > 1 ? 's' : ''}` : can('leads.assign') ? ' to the pool' : ' to your queue'}.</p>
          {result.duplicates > 0 && <p className="mut">{result.duplicates} skipped — the number is already in the CRM.</p>}
          {result.invalid > 0 && <p className="mut">{result.invalid} skipped — no valid 10-digit phone number or name.</p>}
          <div className="acts"><span className="sp" /><button className="btn red" onClick={onDone}>Done</button></div>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title="Import a calling list" onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <p className="mut small">Choose a CSV file (save Excel / Google Sheet as CSV) or paste rows. Columns are matched by heading: Name, Phone/Mobile, Company, City, Email, Service, Requirement. Numbers already in the CRM are skipped.</p>
        <input type="file" accept=".csv,text/csv,text/plain" onChange={file} aria-label="CSV file" />
        <textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Name,Phone,Company,City\nRahul Jain,98200 12345,Jain Traders,Pune'} aria-label="Paste rows" />
        {parsed.rows.length > 0 && (
          <>
            <p><b>{parsed.rows.length}</b> rows found{!parsed.hasHeader && ' (no heading row — reading columns as Name, Phone, Company, City)'}.</p>
            <div className="scroll"><table className="mini">
              <thead><tr><th>Name</th><th>Phone</th><th>Company</th><th>City</th></tr></thead>
              <tbody>{parsed.rows.slice(0, 5).map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.phone}</td><td>{r.company}</td><td>{r.city}</td></tr>)}</tbody>
            </table></div>
          </>
        )}
        <div className="g2">
          <Field label="Source" hint="Shown on each lead, e.g. Justdial list, Expo 2026"><input value={source} maxLength={80} onChange={(e) => setSource(e.target.value)} /></Field>
          {can('leads.assign') && telecallers.length > 0 && (
            <Field label="Give to telecallers" hint="Shared round-robin. None selected = calling pool">
              <div className="chips">{telecallers.map((t) => (
                <label key={t.id} className={`chip ${tids.includes(t.id) ? 'on' : ''}`}><input type="checkbox" className="sr" checked={tids.includes(t.id)} onChange={(e) => setTids(e.target.checked ? [...tids, t.id] : tids.filter((x) => x !== t.id))} />{t.name}</label>
              ))}</div>
            </Field>
          )}
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red" disabled={busy || !parsed.rows.length}>{busy ? 'Importing…' : `Import ${parsed.rows.length || ''} leads`}</button></div>
      </form>
    </Modal>
  );
}

function Distribute({ telecallers, pool, onClose, onDone }) {
  const toast = useToast();
  const [tids, setTids] = useState(telecallers.map((t) => t.id));
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { const r = await post('/calls/distribute', { telecaller_ids: tids }); toast(`${r.assigned} leads shared`); onDone(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title="Distribute the calling pool" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p>{pool ? <><b>{pool}</b> unassigned lead{pool === 1 ? '' : 's'} will be shared one by one between:</> : 'The pool is empty right now.'}</p>
        {telecallers.length ? (
          <div className="chips">{telecallers.map((t) => (
            <label key={t.id} className={`chip ${tids.includes(t.id) ? 'on' : ''}`}><input type="checkbox" className="sr" checked={tids.includes(t.id)} onChange={(e) => setTids(e.target.checked ? [...tids, t.id] : tids.filter((x) => x !== t.id))} />{t.name}</label>
          ))}</div>
        ) : <p className="mut">No telecallers yet. Add people with the Telecaller role in People.</p>}
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red" disabled={!pool || !tids.length}>Distribute</button></div>
      </form>
    </Modal>
  );
}

/* ------------------------------ Report & call log ------------------------------ */

function ranges() {
  const t = todayISO(), d = new Date();
  const mon = addDays(t, -((d.getDay() + 6) % 7));
  const m0 = `${t.slice(0, 8)}01`;
  const pm = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  const pm0 = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}-01`;
  return [['today', 'Today', t, t], ['yday', 'Yesterday', addDays(t, -1), addDays(t, -1)], ['week', 'This week', mon, t], ['month', 'This month', m0, t], ['last', 'Last month', pm0, addDays(m0, -1)]];
}
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '–');

function Report() {
  const R = useMemo(ranges, []);
  const [r, setR] = useState({ key: 'month', from: R[3][2], to: R[3][3] });
  const { data, error, reload } = useFetch(`/calls/report${qs({ from: r.from, to: r.to })}`);
  const tot = useMemo(() => (data?.rows || []).reduce((a, x) => { for (const k of ['calls', 'connected', 'booked', 'done', 'no_show', 'converted', 'talk_sec']) a[k] = (a[k] || 0) + x[k]; return a; }, {}), [data]);
  const maxOut = Math.max(1, ...(data?.outcomes || []).map((o) => o.n));
  return (
    <>
      <PageHead title="Telecalling report" sub={data ? `${fmtDate(data.from)} – ${fmtDate(data.to)}` : ''} />
      <div className="tools">
        <div className="seg" role="group" aria-label="Period">
          {R.map(([k, l, a, b]) => <button key={k} className={r.key === k ? 'on' : ''} onClick={() => setR({ key: k, from: a, to: b })}>{l}</button>)}
        </div>
        <span className="row2"><input type="date" value={r.from} onChange={(e) => setR({ key: '', from: e.target.value, to: r.to })} aria-label="From" /><input type="date" value={r.to} onChange={(e) => setR({ key: '', from: r.from, to: e.target.value })} aria-label="To" /></span>
      </div>
      <ErrorNote error={error} retry={reload} />
      {!data ? <Loading /> : (
        <>
          <div className="kpis kpis4">
            <div className="kpi"><span className="l">Calls</span><b>{tot.calls || 0}</b><span>{duration(tot.talk_sec || 0)} talk time</span></div>
            <div className="kpi"><span className="l">Connect rate</span><b>{pct(tot.connected, tot.calls)}</b><span>{tot.connected || 0} connected</span></div>
            <div className="kpi"><span className="l">Meetings booked</span><b>{tot.booked || 0}</b><span>{tot.done || 0} done · {tot.no_show || 0} no-show</span></div>
            <div className="kpi"><span className="l">Became deals / customers</span><b>{tot.converted || 0}</b><span>{pct(tot.converted, tot.booked)} of meetings</span></div>
          </div>
          <table className="stack">
            <thead><tr><th>Telecaller</th><th className="num">Calls</th><th className="num">Connected</th><th className="num">Meetings</th><th className="num">Done</th><th className="num">No-show</th><th className="num">Converted</th><th className="num">Queue</th></tr></thead>
            <tbody>{data.rows.map((x) => (
              <tr key={x.user_id}>
                <td data-l="Telecaller"><b>{x.name}</b><small className="mut blk">{duration(x.talk_sec)} talk · {x.leads_called} leads</small></td>
                <td data-l="Calls" className="num">{x.calls}</td>
                <td data-l="Connected" className="num">{x.connected} <span className="mut">({pct(x.connected, x.calls)})</span></td>
                <td data-l="Meetings" className="num"><b>{x.booked}</b></td>
                <td data-l="Done" className="num">{x.done}</td>
                <td data-l="No-show" className="num">{x.no_show}</td>
                <td data-l="Converted" className="num">{x.converted}</td>
                <td data-l="Queue" className="num">{x.open_leads} open{x.overdue > 0 && <small className="red blk">{x.overdue} overdue</small>}{x.never_called > 0 && <small className="mut blk">{x.never_called} never called</small>}</td>
              </tr>
            ))}</tbody>
          </table>
          {data.pool > 0 && <p className="small mut">{data.pool} leads are waiting in the unassigned pool.</p>}
          <div className="grid2 sec">
            <section className="panel">
              <h3>Calls per day</h3>
              <ComboChart labels={data.daily.map((d) => d.day)} xfmt={(d) => fmtDate(d)} fmt={(v) => String(Math.round(v))}
                bars={[{ label: 'Calls', color: 'var(--sl)', values: data.daily.map((d) => d.calls) }]}
                lines={[{ label: 'Connected', color: 'var(--ok)', values: data.daily.map((d) => d.connected) }, { label: 'Meetings', color: 'var(--red)', values: data.daily.map((d) => d.meetings) }]} height={220} />
            </section>
            <section className="panel">
              <h3>Call outcomes</h3>
              {data.outcomes.length ? data.outcomes.map((o) => (
                <div key={o.outcome} className="hbar"><span>{o.outcome}</span><i style={{ width: `${(o.n / maxOut) * 100}%` }} /><b>{o.n}</b></div>
              )) : <p className="none">No calls in this period.</p>}
            </section>
          </div>
        </>
      )}
    </>
  );
}

function CallLogList() {
  const people = useFetch('/meetings/people').data;
  const [f, setF] = useState({ user_id: '', outcome: '', from: addDays(todayISO(), -6), to: todayISO() });
  const { data, error, reload } = useFetch(`/calls${qs(f)}`);
  const rows = data || [];
  return (
    <>
      <PageHead title="Call log" sub={`${rows.length} calls`} />
      <div className="tools">
        {people && <Select value={f.user_id} onChange={(x) => setF({ ...f, user_id: x })} options={people.telecallers.map((p) => [p.id, p.name])} placeholder="All telecallers" aria-label="Telecaller" />}
        <Select value={f.outcome} onChange={(x) => setF({ ...f, outcome: x })} options={OUTCOMES.map(([o]) => o)} placeholder="All outcomes" aria-label="Outcome" />
        <span className="row2"><input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="From" /><input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="To" /></span>
      </div>
      <ErrorNote error={error} retry={reload} />
      {!data ? <Loading /> : !rows.length ? <Empty title="No calls">Try another date range.</Empty> : (
        <table className="stack">
          <thead><tr><th>When</th><th>Lead</th><th>Telecaller</th><th>Outcome</th><th className="num">Length</th><th>Notes</th></tr></thead>
          <tbody>{rows.map((c) => (
            <tr key={c.id}>
              <td data-l="When">{whenText(c.created_at)}</td>
              <td data-l="Lead">{c.lead_name}{c.company && <small className="mut blk">{c.company}</small>}</td>
              <td data-l="Telecaller">{c.user_name}</td>
              <td data-l="Outcome"><Pill v={c.outcome} /></td>
              <td data-l="Length" className="num">{c.duration_sec ? duration(c.duration_sec) : '–'}</td>
              <td data-l="Notes">{c.notes}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </>
  );
}
