// Delivery calendar: what is due each day, week and month, and how far along it is.
import React, { useState } from 'react';
import { useAuth, useFetch, useToast, Link } from '../core.jsx';
import { post, put, qs } from '../api.js';
import { todayISO, addDays, fmtDate, fmtDateTime } from '../lib.js';
import { Pill, Modal, Field, Select, Bars, Empty, Loading, ErrorNote, PageHead } from '../ui.jsx';
import { useLoad } from './Work.jsx';

const LABEL = { pending: 'Pending', created: 'Created', approved: 'Approved', rejected: 'Not approved', posted: 'Posted' };
const TONE_KEY = { pending: 'Draft', created: 'Sent', approved: 'Review', rejected: 'Rejected', posted: 'Done' };
const FREQ = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const perText = (d) => `${d.quantity} × ${d.title} per ${{ daily: 'day', weekly: 'week', monthly: 'month' }[d.frequency]}`;

const Status = ({ v }) => <Pill v={TONE_KEY[v]} label={LABEL[v]} />;
const dow = (iso) => (new Date(`${iso}T00:00:00`).getDay() + 6) % 7; // 0 = Monday
const addMonths = (iso, n) => { const [y, m] = iso.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`; };

/** First and last date of the day, week or month around `date`. */
function span(view, date) {
  if (view === 'day') return [date, date];
  if (view === 'week') { const from = addDays(date, -dow(date)); return [from, addDays(from, 6)]; }
  const from = `${date.slice(0, 7)}-01`;
  return [from, addDays(addMonths(from, 1), -1)];
}
function title(view, from, to) {
  if (view === 'day') return `${DAYS[dow(from)]}, ${fmtDate(from)}`;
  if (view === 'week') return `${fmtDate(from)} – ${fmtDate(to)}`;
  return new Date(`${from}T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function useCalendar() {
  const [view, setView] = useState('day');
  const [date, setDate] = useState(todayISO());
  const [from, to] = span(view, date);
  const move = (n) => setDate(view === 'day' ? addDays(date, n) : view === 'week' ? addDays(date, 7 * n) : addMonths(date, n));
  return { view, setView, date, setDate, from, to, move };
}

function Toolbar({ cal, children }) {
  return (
    <div className="tools">
      <div className="seg" role="group" aria-label="Calendar view">
        {['day', 'week', 'month'].map((v) => <button key={v} className={cal.view === v ? 'on' : ''} onClick={() => cal.setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}
      </div>
      <div className="acts">
        <button className="btn ghost" onClick={() => cal.move(-1)} aria-label="Previous">←</button>
        <button className="btn ghost" onClick={() => cal.setDate(todayISO())}>Today</button>
        <button className="btn ghost" onClick={() => cal.move(1)} aria-label="Next">→</button>
      </div>
      <b className="calttl">{title(cal.view, cal.from, cal.to)}</b>
      <span className="sp" />
      {children}
    </div>
  );
}

function summary(items, today) {
  const n = (f) => items.filter(f).length;
  const done = n((i) => i.status === 'posted');
  return {
    total: items.length, done, pending: items.length - done,
    review: n((i) => i.status === 'created'), rejected: n((i) => i.status === 'rejected'),
    overdue: n((i) => i.status !== 'posted' && i.period_end < today),
    pct: items.length ? Math.round((done / items.length) * 100) : 0,
  };
}

function Kpis({ s }) {
  return (
    <div className="kpis">
      <div className="kpi"><span className="l">Work done</span><b>{s.done}/{s.total}</b><span>{s.pct}% posted</span></div>
      <div className="kpi"><span className="l">Pending</span><b>{s.pending}</b><span>{s.rejected} not approved</span></div>
      <div className="kpi"><span className="l">Waiting for approval</span><b>{s.review}</b><span>created, not reviewed</span></div>
      <div className="kpi"><span className="l">Overdue</span><b className={s.overdue ? 'red' : ''}>{s.overdue}</b><span>past the due date</span></div>
    </div>
  );
}

/** Month grid (counts per day) or week columns. Weekly and monthly work sits on its due date. */
function Grid({ cal, items, today }) {
  const days = [];
  for (let d = cal.from; d <= cal.to; d = addDays(d, 1)) days.push(d);
  const blanks = cal.view === 'month' ? dow(cal.from) : 0;
  return (
    <div className="calwrap">
      <div className={`cal ${cal.view}`}>
        {cal.view === 'month' && DAYS.map((d) => <span key={d} className="calh">{d}</span>)}
        {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
        {days.map((d) => {
          // Work due after the last day shown is placed on that last day, so the days add up to the totals above.
          const list = items.filter((i) => (i.period_end > cal.to ? cal.to : i.period_end) === d);
          const done = list.filter((i) => i.status === 'posted').length;
          const tone = !list.length ? '' : done === list.length ? 'g' : d < today ? 'r' : 's';
          return (
            <button key={d} type="button" className={`calday ${tone} ${d === today ? 'now' : ''}`} onClick={() => { cal.setDate(d); cal.setView('day'); }}>
              <span>{cal.view === 'week' ? `${DAYS[dow(d)]} ` : ''}{Number(d.slice(8))}</span>
              {list.length > 0 && <b>{done}/{list.length}</b>}
              {cal.view === 'week' && list.map((i) => (
                <small key={i.id} className={i.status === 'posted' ? 'done' : ''}>{i.title}{i.frequency !== 'daily' ? ` (${i.frequency})` : ''} · {i.customer_name || i.package_name}</small>
              ))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The things this person can do next with one piece of work. */
function Actions({ item, reload }) {
  const { can } = useAuth();
  const toast = useToast();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const work = can('delivery.update'), approve = can('delivery.approve');
  const go = async (status, extra) => {
    setBusy(true);
    try { await post(`/delivery/${item.id}/status`, { status, ...extra }); toast(`Marked ${LABEL[status].toLowerCase()}`); setRejecting(false); }
    catch (e) { toast(e.message, 'bad'); }
    setBusy(false); reload();
  };
  const btn = (status, label, cls = 'ghost') => <button type="button" className={`btn sm ${cls}`} disabled={busy} onClick={() => go(status)}>{label}</button>;
  const s = item.status;
  return (
    <span className="acts">
      {work && (s === 'pending' || s === 'rejected') && btn('created', 'Mark created', 'red')}
      {work && s === 'created' && btn('pending', 'Undo')}
      {approve && s === 'created' && btn('approved', 'Approve', 'red')}
      {approve && (s === 'created' || s === 'approved') && <button type="button" className="btn sm ghost danger" disabled={busy} onClick={() => setRejecting(true)}>Not approved</button>}
      {work && s === 'approved' && btn('posted', 'Mark posted', 'red')}
      {approve && s === 'posted' && btn('approved', 'Reopen')}
      {rejecting && (
        <Modal title="What needs to change?" onClose={() => setRejecting(false)}>
          <form className="form" onSubmit={(e) => { e.preventDefault(); go('rejected', { note }); }}>
            <Field label="Reason" required><textarea rows={3} required value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={() => setRejecting(false)}>Cancel</button><button className="btn red" disabled={busy}>Send back</button></div>
          </form>
        </Modal>
      )}
    </span>
  );
}

function Rows({ items, reload }) {
  const by = (i) => {
    if (i.status === 'posted') return `Posted by ${i.posted_by_name || '—'}, ${fmtDateTime(i.posted_at)}`;
    if (i.status === 'approved') return `Approved by ${i.reviewed_by_name || '—'}`;
    if (i.status === 'rejected') return `Not approved by ${i.reviewed_by_name || '—'}: ${i.note}`;
    if (i.status === 'created') return `Created by ${i.created_by_name || '—'}`;
    return '';
  };
  return (
    <ul className="list">
      {items.map((i) => (
        <li key={i.id}>
          <span>{i.title}{i.quantity > 1 ? ` ${i.seq} of ${i.quantity}` : ''} — <b>{i.customer_name}</b>
            <small>{[i.assignee_name || i.team_name || 'Unassigned', i.assignee_name && i.team_name, i.package_name, i.frequency !== 'daily' && `due ${fmtDate(i.period_end)}`].filter(Boolean).join(' · ')}</small>
            {by(i) && <small>{by(i)}</small>}
          </span>
          <span className="acts"><Status v={i.status} /><Actions item={i} reload={reload} /></span>
        </li>
      ))}
    </ul>
  );
}

const Section = ({ head, items, reload }) => items.length > 0 && (
  <div className="panel sec">
    <h3>{head}<span className="mut small">{items.filter((i) => i.status === 'posted').length}/{items.length} done</span></h3>
    <Rows items={items} reload={reload} />
  </div>
);

/** Progress broken down by person, team and customer. */
function Progress({ items, today }) {
  const group = (key) => {
    const names = [...new Set(items.map(key))].sort();
    return names.map((name) => ({ name, ...summary(items.filter((i) => key(i) === name), today) }));
  };
  const table = (head, rows) => (
    <div className="sec">
      <h3>By {head.toLowerCase()}</h3>
      <table className="stack">
        <thead><tr><th>{head}</th><th className="num">Total</th><th className="num">Done</th><th className="num">Pending</th><th className="num">To approve</th><th className="num">Overdue</th><th className="num">Done %</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.name}><td data-l={head}><b>{r.name}</b></td><td data-l="Total" className="num">{r.total}</td><td data-l="Done" className="num">{r.done}</td>
            <td data-l="Pending" className="num">{r.pending}</td><td data-l="To approve" className="num">{r.review}</td>
            <td data-l="Overdue" className={`num ${r.overdue ? 'red' : ''}`}>{r.overdue}</td><td data-l="Done %" className="num">{r.pct}%</td></tr>
        ))}</tbody>
      </table>
    </div>
  );
  return (
    <>
      <div className="panel sec"><h3>By status</h3>
        <Bars rows={Object.entries(LABEL).map(([k, label]) => { const v = items.filter((i) => i.status === k).length; return { label, value: v, text: String(v), tone: k === 'posted' ? 'g' : k === 'rejected' ? 'r' : '' }; })} />
      </div>
      {table('Person', group((i) => i.assignee_name || 'Unassigned'))}
      {table('Team', group((i) => i.team_name || 'No team'))}
      {table('Customer', group((i) => i.customer_name))}
    </>
  );
}

export default function Delivery() {
  const { can, user } = useAuth();
  const cal = useCalendar();
  const [tab, setTab] = useState('work');
  const [f, setF] = useState({ customer_id: '', assignee_id: '', team_id: '' });
  const [mine, setMine] = useState(false);
  const { data, error, reload } = useFetch(`/delivery${qs({ from: cal.from, to: cal.to, ...f, ...(mine ? { assignee_id: user.id } : {}) })}`);
  const today = data?.today || todayISO();
  const items = data?.items || [];
  // Filter choices come from the work on screen, so they only list what this person can see.
  const choices = (id, name, current) => {
    const m = new Map(items.filter((i) => i[id]).map((i) => [String(i[id]), i[name]]));
    if (current && !m.has(current)) m.set(current, 'Selected');
    return [...m];
  };
  const overdue = cal.view === 'day' && cal.date === today ? data?.overdue || [] : [];

  return (
    <>
      <PageHead title="Delivery calendar" sub="The work promised in each customer's package. Created → Approved → Posted closes it." />
      <Toolbar cal={cal}>
        <div className="seg" role="group" aria-label="Show">
          <button className={tab === 'work' ? 'on' : ''} onClick={() => setTab('work')}>Work</button>
          <button className={tab === 'progress' ? 'on' : ''} onClick={() => setTab('progress')}>Progress</button>
        </div>
      </Toolbar>
      <div className="tools">
        <Select value={f.customer_id} onChange={(v) => setF({ ...f, customer_id: v })} options={choices('customer_id', 'customer_name', f.customer_id)} placeholder="All customers" aria-label="Customer" />
        {!mine && <Select value={f.assignee_id} onChange={(v) => setF({ ...f, assignee_id: v })} options={choices('assignee_id', 'assignee_name', f.assignee_id)} placeholder="Anyone" aria-label="Person" />}
        <Select value={f.team_id} onChange={(v) => setF({ ...f, team_id: v })} options={choices('team_id', 'team_name', f.team_id)} placeholder="All teams" aria-label="Team" />
        <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only mine</label>
      </div>

      <ErrorNote error={error} retry={reload} />
      {!data ? <Loading /> : (
        <>
          <Kpis s={summary(items, today)} />
          {!items.length && !overdue.length && (
            <Empty title="Nothing due here" action={can('packages.manage') && <Link className="btn red" to="/packages">Set up package delivery</Link>}>
              Add delivery lines to a package (for example 1 reel per day), then choose who does them on the customer&apos;s page.
            </Empty>
          )}
          {tab === 'progress' ? (items.length > 0 && <Progress items={items} today={today} />) : cal.view === 'day' ? (
            <>
              <Section head="Overdue" items={overdue} reload={reload} />
              {Object.entries(FREQ).map(([k, label]) => <Section key={k} head={k === 'daily' ? "This day's work" : `${label} work`} items={items.filter((i) => i.frequency === k)} reload={reload} />)}
            </>
          ) : items.length > 0 && <Grid cal={cal} items={items} today={today} />}
        </>
      )}
    </>
  );
}

/** Read-only calendar for the customer portal. */
export function PortalDelivery() {
  const cal = useCalendar();
  const { data, error, reload } = useFetch(`/portal/delivery${qs({ from: cal.from, to: cal.to })}`);
  const items = data?.items || [];
  const today = todayISO();
  return (
    <>
      <PageHead title="Content calendar" sub="What we are delivering for you, and where each piece has got to." />
      <Toolbar cal={cal} />
      <ErrorNote error={error} retry={reload} />
      {!data ? <Loading /> : !items.length ? <Empty title="Nothing scheduled">There is no scheduled work for these dates.</Empty> : (
        <>
          <Kpis s={summary(items, today)} />
          {cal.view !== 'day' ? <Grid cal={cal} items={items} today={today} /> : (
            <ul className="list sec">{items.map((i) => (
              <li key={i.id}><span>{i.title}{i.quantity > 1 ? ` ${i.seq} of ${i.quantity}` : ''}<small>{i.package_name} · {FREQ[i.frequency]} · due {fmtDate(i.period_end)}</small></span><Status v={i.status} /></li>
            ))}</ul>
          )}
        </>
      )}
    </>
  );
}

/** Choose who does each delivery line of one customer package. */
export function PlanForm({ sub, onClose, onSaved }) {
  const toast = useToast();
  const { data, error } = useFetch(`/delivery/plan/${sub.id}`);
  const load = useLoad(true);
  const [edits, setEdits] = useState({});
  const [err, setErr] = useState('');
  const lines = (data?.lines || []).map((l) => ({ ...l, ...edits[l.deliverable_id] }));
  const set = (l, k) => (v) => setEdits({ ...edits, [l.deliverable_id]: { ...edits[l.deliverable_id], [k]: v } });
  const submit = async (e) => {
    e.preventDefault();
    try {
      await put(`/delivery/plan/${sub.id}`, { lines: lines.map((l) => ({ deliverable_id: l.deliverable_id, assignee_id: l.assignee_id || null, team_id: l.team_id || null })) });
      toast('Delivery plan saved'); onSaved();
    } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title={`Who delivers ${sub.name}?`} onClose={onClose} wide>
      <ErrorNote error={error} />
      {!data ? <Loading /> : !lines.length ? <p className="none">This package has no delivery lines yet. Add them on the Packages page.</p> : (
        <form className="form" onSubmit={submit}>
          {lines.map((l) => (
            <div key={l.deliverable_id} className="g2 sec">
              <b className="wide">{perText(l)}</b>
              <Field label="Person"><Select value={l.assignee_id} onChange={set(l, 'assignee_id')} options={data.people.map((p) => [p.id, load[p.id] ? `${p.name} (${load[p.id]})` : p.name])} placeholder="Unassigned" /></Field>
              <Field label="Team" hint="Everyone in it can see and update the work"><Select value={l.team_id} onChange={set(l, 'team_id')} options={data.teams.map((t) => [t.id, t.name])} placeholder="No team" /></Field>
            </div>
          ))}
          {err && <div className="err" role="alert">{err}</div>}
          <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Save</button></div>
        </form>
      )}
    </Modal>
  );
}
