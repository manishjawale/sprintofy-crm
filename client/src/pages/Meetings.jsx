// Meetings: the sales team's calendar of client meetings (booked by telecallers, managers or themselves),
// with outcomes, reschedules and cancellations.
import React, { useEffect, useMemo, useState } from 'react';
import { useAuth, useFetch, useToast, useLocation, Link, useLists } from '../core.jsx';
import { post, put, qs } from '../api.js';
import { fmtDate, fmtTime, whenText, toLocalInput, fromLocalInput, todayISO, addDays, telHref, waHref } from '../lib.js';
import { Pill, Modal, Field, Select, Empty, Loading, ErrorNote, PageHead } from '../ui.jsx';

export const MODES = ['Client visit', 'Office visit', 'Video call', 'Phone call'];
const LOC_LABEL = { 'Client visit': 'Client address', 'Office visit': 'Our office / address', 'Video call': 'Meeting link', 'Phone call': 'Number to call' };
const DURATIONS = [[30, '30 min'], [45, '45 min'], [60, '1 hour'], [90, '1½ hours'], [120, '2 hours']];
const TIMES = (() => { const t = []; for (let h = 9; h <= 20; h++) for (const m of ['00', '30']) t.push(`${String(h).padStart(2, '0')}:${m}`); return t; })();
const timeLabel = (hm) => { const [h, m] = hm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };

export const mapsHref = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
const isLink = (s) => /^https?:\/\//i.test(s || '');

/** Location shown as a map link, a meeting link, or a phone link. */
export function Where({ m }) {
  if (!m.location) return <span className="mut">{m.mode}</span>;
  if (m.mode === 'Video call' && isLink(m.location)) return <span>{m.mode} · <a href={m.location} target="_blank" rel="noreferrer">Join link</a></span>;
  if (m.mode === 'Phone call') return <span>{m.mode} · <a href={telHref(m.location)}>{m.location}</a></span>;
  return <span>{m.mode} · <a href={mapsHref(m.location)} target="_blank" rel="noreferrer">{m.location}</a></span>;
}

/** Date/time/salesperson/mode/location fields, with the salesperson's day shown to avoid clashes. */
export function MeetingFields({ v, setV, people, canPickRep = true, lead }) {
  const day = useFetch(v.assigned_to && v.date ? `/meetings/availability${qs({ user_id: v.assigned_to, date: v.date })}` : null).data || [];
  const start = v.date && v.time ? new Date(`${v.date}T${v.time}`) : null;
  const end = start ? new Date(start.getTime() + (Number(v.duration_min) || 60) * 60000) : null;
  const clash = (m) => start && new Date(m.starts_at) < end && new Date(new Date(m.starts_at).getTime() + m.duration_min * 60000) > start && m.id !== v.id;
  const rep = people.find((p) => String(p.id) === String(v.assigned_to));
  return (
    <div className="g2">
      {canPickRep
        ? <Field label="Salesperson" required><Select required value={v.assigned_to} onChange={(x) => setV({ ...v, assigned_to: x })} options={people.map((p) => [p.id, p.name])} placeholder="Choose who goes" /></Field>
        : <Field label="Salesperson"><input value={rep?.name || 'You'} disabled /></Field>}
      <Field label="Meeting type"><Select value={v.mode} onChange={(x) => setV({ ...v, mode: x })} options={MODES} placeholder={null} /></Field>
      <Field label="Date" required><input type="date" required min={todayISO()} value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
      <Field label="Time" required>
        <div className="row2">
          <select required value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} aria-label="Time">
            <option value="">Time</option>
            {(TIMES.includes(v.time) || !v.time ? TIMES : [v.time, ...TIMES]).map((t) => <option key={t} value={t}>{timeLabel(t)}</option>)}
          </select>
          <select value={v.duration_min} onChange={(e) => setV({ ...v, duration_min: Number(e.target.value) })} aria-label="Duration">
            {DURATIONS.map(([n, l]) => <option key={n} value={n}>{l}</option>)}
          </select>
        </div>
      </Field>
      {v.assigned_to && v.date && (
        <div className="wide dayplan" aria-live="polite">
          <b>{rep?.name?.split(' ')[0] || 'Their'}&apos;s day, {fmtDate(v.date)}:</b>{' '}
          {day.length ? day.map((m) => <span key={m.id} className={clash(m) ? 'busy clash' : 'busy'}>{fmtTime(m.starts_at)}–{fmtTime(new Date(new Date(m.starts_at).getTime() + m.duration_min * 60000))} {m.client_name}</span>)
            : <span className="mut">free all day</span>}
          {day.some(clash) && <p className="red small">This time overlaps another meeting.</p>}
        </div>
      )}
      <Field label={LOC_LABEL[v.mode] || 'Address or link'} wide>
        <input value={v.location} maxLength={500} onChange={(e) => setV({ ...v, location: e.target.value })}
          placeholder={v.mode === 'Video call' ? 'https://meet.google.com/…' : v.mode === 'Phone call' ? lead?.phone || '' : lead?.city ? `Address in ${lead.city}` : 'Address'} />
      </Field>
      <Field label="Brief for the salesperson" wide hint="What the client needs, budget, who decides — so sales walks in prepared">
        <textarea rows={3} value={v.brief} maxLength={3000} onChange={(e) => setV({ ...v, brief: e.target.value })} />
      </Field>
    </div>
  );
}

export const blankMeeting = (lead, assigned = '') => ({
  assigned_to: assigned, date: addDays(todayISO(), 1), time: '11:00', duration_min: 60, mode: 'Client visit',
  location: '', brief: lead ? [lead.requirement, lead.service && `Service: ${lead.service}`, lead.budget > 0 && `Budget: ₹${Number(lead.budget).toLocaleString('en-IN')}`].filter(Boolean).join('\n') : '', handover: true,
});
export const meetingBody = (v) => ({
  assigned_to: Number(v.assigned_to), starts_at: fromLocalInput(`${v.date}T${v.time}`), duration_min: Number(v.duration_min) || 60,
  mode: v.mode, location: v.location, brief: v.brief, handover: v.handover !== false, ...(v.allow_clash ? { allow_clash: true } : {}),
});

const VIEWS = [['today', 'Today'], ['upcoming', 'Upcoming'], ['pending', 'Needs update'], ['done', 'Past']];

export default function Meetings() {
  const { can, user } = useAuth();
  const { query } = useLocation();
  const all = can('meetings.view.all') || can('meetings.manage');
  const [f, setF] = useState({ view: query.view || 'upcoming', assigned_to: '' });
  const { data, error, loading, reload } = useFetch(`/meetings${qs(f)}`);
  const pending = useFetch(`/meetings${qs({ view: 'pending', assigned_to: f.assigned_to })}`).data || [];
  const people = useFetch('/meetings/people').data;
  const [modal, setModal] = useState(null);
  const rows = data || [];
  const groups = useMemo(() => {
    const g = new Map();
    for (const m of rows) { const k = toLocalInput(m.starts_at).slice(0, 10); if (!g.has(k)) g.set(k, []); g.get(k).push(m); }
    return [...g.entries()];
  }, [rows]);
  const canBook = can('meetings.manage') || can('calls.make') || can('meetings.view.own');
  const mineOnlyRep = !can('meetings.manage') && !can('calls.make');

  return (
    <>
      <PageHead title={all ? 'Meetings' : 'My meetings'} sub={all ? 'Every client meeting, who booked it and how it went.' : 'Client meetings booked for you. After each one, record how it went.'}>
        {canBook && <button className="btn red" onClick={() => setModal({ kind: 'book' })}>+ Book meeting</button>}
      </PageHead>
      <div className="tools">
        <div className="seg" role="group" aria-label="Which meetings">
          {VIEWS.map(([k, l]) => <button key={k} className={f.view === k ? 'on' : ''} onClick={() => setF({ ...f, view: k })}>{l}{k === 'pending' && pending.length > 0 && <span className="badge">{pending.length}</span>}</button>)}
        </div>
        {all && people && <Select value={f.assigned_to} onChange={(x) => setF({ ...f, assigned_to: x })} options={people.sales.map((p) => [p.id, p.name])} placeholder="Everyone" aria-label="Salesperson" />}
      </div>
      {f.view !== 'pending' && pending.length > 0 && (
        <button type="button" className="notice" onClick={() => setF({ ...f, view: 'pending' })}>
          {pending.length} past meeting{pending.length > 1 ? 's' : ''} {pending.length > 1 ? 'need' : 'needs'} an update — tap to record how {pending.length > 1 ? 'they' : 'it'} went.
        </button>
      )}
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !rows.length ? (
        <Empty title={f.view === 'today' ? 'No meetings today' : f.view === 'pending' ? 'All meetings are updated' : 'No meetings here'}>
          {f.view === 'pending' ? 'Nice — every past meeting has an outcome.' : 'Meetings booked by telecallers, managers or you show up here.'}
        </Empty>
      ) : groups.map(([day, list]) => (
        <section key={day} className="mday">
          <h3>{day === todayISO() ? 'Today' : day === addDays(todayISO(), 1) ? 'Tomorrow' : day === addDays(todayISO(), -1) ? 'Yesterday' : ''} <span className="mut">{new Date(`${day}T00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' })}</span></h3>
          {list.map((m) => <MeetingCard key={m.id} m={m} me={user.id} all={all} can={can} onAct={(kind) => setModal({ kind, m })} />)}
        </section>
      ))}
      {modal?.kind === 'book' && people && <BookMeeting people={people.sales} selfOnly={mineOnlyRep} me={user.id} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal?.kind === 'outcome' && <OutcomeForm m={modal.m} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal?.kind === 'reschedule' && people && <Reschedule m={modal.m} people={people.sales} canPickRep={can('meetings.manage') || can('calls.make')} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal?.kind === 'cancel' && <CancelForm m={modal.m} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
    </>
  );
}

function MeetingCard({ m, me, all, can, onAct }) {
  const ends = new Date(m.ends_at || new Date(m.starts_at).getTime() + m.duration_min * 60000);
  const started = new Date(m.starts_at).getTime() <= Date.now() + 15 * 60000;
  const isRep = m.assigned_to === me;
  const canUpdate = isRep || can('meetings.manage');
  const canChange = canUpdate || m.booked_by === me;
  const overdue = m.status === 'Scheduled' && ends < new Date();
  return (
    <article className={`mcard ${overdue ? 'late' : ''}`}>
      <div className="mtime"><b>{fmtTime(m.starts_at)}</b><span>{fmtTime(ends)}</span></div>
      <div className="mbody">
        <p className="mhead"><b>{m.client_name}</b>{m.contact_name && m.contact_name !== m.client_name && <span className="mut"> · {m.contact_name}</span>} <Pill v={m.status} /></p>
        <p className="small"><Where m={m} /></p>
        <p className="small mut">
          {all || !isRep ? <>With <b>{m.assigned_name}</b> · </> : null}
          {m.booked_by_name && m.booked_by !== m.assigned_to ? <>booked by {m.booked_by_name}</> : 'self-booked'}
          {m.reschedules > 0 && <> · moved {m.reschedules}×</>}
          {m.lead_id && (can('leads.view.all') || m.lead_owner_id === me) && <> · <Link className="lnk" to={`/leads?open=${m.lead_id}`}>lead</Link></>}
          {m.customer_id && <> · <Link className="lnk" to={`/customers/${m.customer_id}`}>customer</Link></>}
        </p>
        {m.brief && <p className="brief prewrap small">{m.brief}</p>}
        {m.outcome && <p className="small prewrap"><b>{m.status === 'Done' ? 'Outcome' : 'Note'}:</b> {m.outcome}</p>}
        {m.status === 'Scheduled' && (
          <div className="acts">
            {m.phone && <a className="btn ghost sm" href={telHref(m.phone)}>Call</a>}
            {m.phone && <a className="btn ghost sm" href={waHref(m.phone)} target="_blank" rel="noreferrer">WhatsApp</a>}
            {canChange && <button className="btn ghost sm" onClick={() => onAct('reschedule')}>Reschedule</button>}
            {canChange && <button className="btn ghost sm" onClick={() => onAct('cancel')}>Cancel</button>}
            {canUpdate && started && <button className="btn red sm" onClick={() => onAct('outcome')}>How did it go?</button>}
          </div>
        )}
      </div>
    </article>
  );
}

function OutcomeForm({ m, onClose, onDone }) {
  const toast = useToast();
  const L = useLists();
  const [v, setV] = useState({ status: 'Done', outcome: '', lead_status: 'Qualified', lost_reason: '', next_follow_up: addDays(todayISO(), 2) });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const body = { status: v.status, outcome: v.outcome, ...(m.lead_id && v.status === 'Done' ? { lead_status: v.lead_status, lost_reason: v.lost_reason, next_follow_up: v.lead_status === 'Lost' ? null : v.next_follow_up } : {}) };
      await post(`/meetings/${m.id}/outcome`, body);
      toast(v.status === 'Done' ? 'Meeting updated' : 'Marked as no-show. The lead goes back to the telecaller to rebook.');
      if (v.status === 'Done' && m.lead_id && v.lead_status !== 'Lost') setDone(true); else onDone();
    } catch (e2) { setErr(e2.message); setBusy(false); }
  };
  if (done) {
    return (
      <Modal title="Saved" onClose={onDone}>
        <div className="form">
          <p>Next step for <b>{m.client_name}</b>:</p>
          <div className="acts">
            <Link className="btn red" to={`/quotes?${new URLSearchParams({ new: 1, lead_id: m.lead_id })}`} onClick={onDone}>Send a quotation</Link>
            <Link className="btn ghost" to={`/leads?open=${m.lead_id}`} onClick={onDone}>Open the lead</Link>
            <button type="button" className="btn ghost" onClick={onDone}>Done</button>
          </div>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={`How did it go with ${m.client_name}?`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="seg" role="group" aria-label="Meeting result">
          <button type="button" className={v.status === 'Done' ? 'on' : ''} onClick={() => setV({ ...v, status: 'Done' })}>Meeting happened</button>
          <button type="button" className={v.status === 'No-show' ? 'on' : ''} onClick={() => setV({ ...v, status: 'No-show' })}>Client didn&apos;t show</button>
        </div>
        <Field label={v.status === 'Done' ? 'What was discussed? Next step?' : 'Note (optional)'} required={v.status === 'Done'}>
          <textarea rows={4} required={v.status === 'Done'} value={v.outcome} onChange={(e) => setV({ ...v, outcome: e.target.value })}
            placeholder={v.status === 'Done' ? 'Needs, budget, decision timeline, what you promised to send…' : 'Office closed, phone off…'} />
        </Field>
        {v.status === 'Done' && m.lead_id && (
          <div className="g2">
            <Field label="Lead is now"><Select value={v.lead_status} onChange={(x) => setV({ ...v, lead_status: x })} options={[['Qualified', 'Qualified — real opportunity'], ['Follow-up', 'Needs follow-up'], ['Lost', 'Not going ahead']]} placeholder={null} /></Field>
            {v.lead_status === 'Lost'
              ? <Field label="Reason" required><Select required value={v.lost_reason} onChange={(x) => setV({ ...v, lost_reason: x })} options={L.lost_reason} placeholder="Choose a reason" /></Field>
              : <Field label="Next follow-up"><input type="date" value={v.next_follow_up} onChange={(e) => setV({ ...v, next_follow_up: e.target.value })} /></Field>}
          </div>
        )}
        {v.status === 'No-show' && m.telecaller_id && <p className="small mut">The lead goes back to the telecaller&apos;s queue so they can call and rebook.</p>}
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>
    </Modal>
  );
}

function Reschedule({ m, people, canPickRep, onClose, onDone }) {
  const toast = useToast();
  const local = toLocalInput(m.starts_at);
  const [v, setV] = useState({ id: m.id, assigned_to: m.assigned_to, date: local.slice(0, 10), time: local.slice(11, 16), duration_min: m.duration_min, mode: m.mode, location: m.location, brief: m.brief });
  const [err, setErr] = useState(null);
  const submit = async (e, anyway = false) => {
    e?.preventDefault();
    try {
      const b = meetingBody({ ...v, allow_clash: anyway });
      delete b.handover;
      await put(`/meetings/${m.id}`, b);
      toast('Meeting updated'); onDone();
    } catch (e2) { setErr({ msg: e2.message, clash: e2.status === 409 }); }
  };
  return (
    <Modal title={`Reschedule — ${m.client_name}`} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <MeetingFields v={v} setV={setV} people={people} canPickRep={canPickRep} />
        {err && <div className="err" role="alert">{err.msg}{err.clash && <> <button type="button" className="btn ghost sm" onClick={() => submit(null, true)}>Book anyway</button></>}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Save</button></div>
      </form>
    </Modal>
  );
}

function CancelForm({ m, onClose, onDone }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await post(`/meetings/${m.id}/outcome`, { status: 'Cancelled', outcome: note }); toast('Meeting cancelled'); onDone(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title={`Cancel meeting with ${m.client_name}?`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="mut">{m.lead_id ? 'The lead goes back to the call queue so it can be rebooked.' : 'The meeting is removed from the calendar.'}</p>
        <Field label="Reason"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Client travelling, asked to postpone…" /></Field>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Keep it</button><button className="btn red">Cancel meeting</button></div>
      </form>
    </Modal>
  );
}

/** Book a meeting from the Meetings page or a lead/customer page. */
export function BookMeeting({ people, selfOnly, me, lead, customer, onClose, onDone }) {
  const { can } = useAuth();
  const toast = useToast();
  const [target, setTarget] = useState(lead ? `l${lead.id}` : customer ? `c${customer.id}` : '');
  const leads = useFetch(!lead && !customer && (can('leads.view.all') || can('leads.view.own')) ? '/leads?status=open' : null).data || [];
  const custs = useFetch(!lead && !customer && (can('customers.view.all') || can('customers.view.own')) ? '/customers?status=Active' : null).data || [];
  const [v, setV] = useState(() => blankMeeting(lead, selfOnly ? me : ''));
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const picked = lead || leads.find((l) => `l${l.id}` === target);
  useEffect(() => { if (picked && !v.brief && !lead) setV((x) => ({ ...x, brief: blankMeeting(picked).brief })); }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async (e, anyway = false) => {
    e?.preventDefault();
    if (!target) { setErr({ msg: 'Choose who the meeting is with.' }); return; }
    setBusy(true);
    try {
      const body = { ...meetingBody({ ...v, allow_clash: anyway }), ...(target[0] === 'l' ? { lead_id: Number(target.slice(1)) } : { customer_id: Number(target.slice(1)) }) };
      if (selfOnly) body.assigned_to = me;
      await post('/meetings', body);
      toast('Meeting booked'); onDone();
    } catch (e2) { setErr({ msg: e2.message, clash: e2.status === 409 }); setBusy(false); }
  };
  return (
    <Modal title={lead ? `Book a meeting — ${lead.company || lead.name}` : customer ? `Book a meeting — ${customer.name}` : 'Book a meeting'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        {!lead && !customer && (
          <Field label="Meeting with" required>
            <select required value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">Choose a lead or customer</option>
              {leads.length > 0 && <optgroup label="Leads">{leads.map((l) => <option key={l.id} value={`l${l.id}`}>{l.company ? `${l.company} — ${l.name}` : l.name}</option>)}</optgroup>}
              {custs.length > 0 && <optgroup label="Customers">{custs.map((c) => <option key={c.id} value={`c${c.id}`}>{c.name}</option>)}</optgroup>}
            </select>
          </Field>
        )}
        <MeetingFields v={v} setV={setV} people={people} canPickRep={!selfOnly} lead={picked} />
        {target[0] === 'l' && !selfOnly && (
          <label className="check"><input type="checkbox" checked={v.handover !== false} onChange={(e) => setV({ ...v, handover: e.target.checked })} />
            <span>Hand the lead over to the salesperson<small>They become the lead owner and can follow up, quote and close.</small></span></label>
        )}
        {err && <div className="err" role="alert">{err.msg}{err.clash && <> <button type="button" className="btn ghost sm" onClick={() => submit(null, true)}>Book anyway</button></>}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red" disabled={busy}>{busy ? 'Booking…' : 'Book meeting'}</button></div>
      </form>
    </Modal>
  );
}

/** Meetings of one lead or customer, with "Book meeting", for detail pages. */
export function MeetingStrip({ lead, customer, className = 'sec' }) {
  const { can, user } = useAuth();
  const canSee = can('meetings.view.own') || can('meetings.view.all') || can('meetings.manage');
  const { data, reload } = useFetch(canSee ? `/meetings${qs(lead ? { lead_id: lead.id } : { customer_id: customer.id })}` : null);
  const people = useFetch(canSee ? '/meetings/people' : null).data;
  const [book, setBook] = useState(false);
  if (!canSee) return null;
  const rows = data || [];
  const selfOnly = !can('meetings.manage') && !can('calls.make');
  const closed = lead && ['Converted', 'Lost'].includes(lead.status);
  return (
    <div className={className}>
      <h3>Meetings {rows.length > 0 && <Link to="/meetings">Calendar</Link>}</h3>
      {rows.length ? (
        <ul className="list">
          {rows.slice(0, 5).map((m) => (
            <li key={m.id}><span>{whenText(m.starts_at)} · {m.mode}<small>with {m.assigned_name}{m.booked_by_name && m.booked_by !== m.assigned_to ? `, booked by ${m.booked_by_name}` : ''}{m.outcome ? ` — ${m.outcome}` : ''}</small></span><Pill v={m.status} /></li>
          ))}
        </ul>
      ) : <p className="none">No meetings yet.</p>}
      {!closed && <button type="button" className="btn ghost sm" onClick={() => setBook(true)}>+ Book meeting</button>}
      {book && people && <BookMeeting people={people.sales} selfOnly={selfOnly} me={user.id} lead={lead} customer={customer} onClose={() => setBook(false)} onDone={() => { setBook(false); reload(); }} />}
    </div>
  );
}

