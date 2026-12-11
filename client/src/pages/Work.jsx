// My day (one ordered list across the CRM), team workload, and handing work to someone else.
import React, { useState } from 'react';
import { useAuth, useFetch, useToast, Link } from '../core.jsx';
import { post } from '../api.js';
import { fmtDate, fmtDateTime, addDays } from '../lib.js';
import { Pill, Modal, Field, Select, Empty, Loading, ErrorNote, PageHead } from '../ui.jsx';

const KIND = { tasks: 'Task', delivery: 'Delivery', meetings: 'Meeting', leads: 'Follow-up', calls: 'Call' };
const link = (i) => ({ tasks: `/tasks?open=${i.id}`, delivery: '/delivery', meetings: '/meetings', leads: `/leads?open=${i.id}`, calls: '/calls' }[i.kind]);
const STATUS = { pending: 'Pending', created: 'Created', approved: 'Approved', rejected: 'Not approved' };

function groups(items, today) {
  return [
    ['Overdue', items.filter((i) => i.due && i.due < today)],
    ['Today', items.filter((i) => i.due === today)],
    ['Next 7 days', items.filter((i) => i.due > today && i.due <= addDays(today, 7))],
    ['No date or later', items.filter((i) => !i.due || i.due > addDays(today, 7))],
  ].filter(([, list]) => list.length);
}

function Agenda({ items, today, picked, onPick }) {
  return groups(items, today).map(([head, list]) => (
    <div key={head} className="panel sec">
      <h3>{head}<span className="mut small">{list.length}</span></h3>
      <ul className="list">
        {list.map((i) => {
          const key = `${i.kind}:${i.id}`;
          return (
            <li key={key}>
              <span className={onPick ? 'pick' : ''}>
                {onPick && i.kind in KIND && <input type="checkbox" checked={picked.has(key)} onChange={() => onPick(key)} aria-label={`Select ${i.title}`} />}
                <span><Link className="lnk" to={link(i)}>{i.title}</Link><small>{[KIND[i.kind], i.sub, i.due && `due ${fmtDate(i.due)}`].filter(Boolean).join(' · ')}</small></span>
              </span>
              <span className="acts">
                {(i.priority === 'Urgent' || i.priority === 'High') && <Pill v={i.priority} />}
                <Pill v="Draft" label={STATUS[i.status] || i.status} />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  ));
}

export function MyDay() {
  const { user } = useAuth();
  const { data, error, reload } = useFetch('/work/agenda');
  const today = data?.today;
  const items = data?.items || [];
  return (
    <>
      <PageHead title="My day" sub={`${user.name.split(' ')[0]}, work from the top down: late first, then today, highest priority first.`} />
      <ErrorNote error={error} retry={reload} />
      {!data ? <Loading /> : !items.length ? <Empty title="All clear">Nothing is due for you this week.</Empty> : (
        <>
          <div className="kpis">
            <div className="kpi"><span className="l">Overdue</span><b className={items.some((i) => i.due < today) ? 'red' : ''}>{items.filter((i) => i.due && i.due < today).length}</b><span>do these first</span></div>
            <div className="kpi"><span className="l">Due today</span><b>{items.filter((i) => i.due === today).length}</b><span>across all your work</span></div>
            <div className="kpi"><span className="l">Next 7 days</span><b>{items.filter((i) => i.due > today && i.due <= addDays(today, 7)).length}</b><span>coming up</span></div>
          </div>
          <Agenda items={items} today={today} />
        </>
      )}
    </>
  );
}

export function Workload() {
  const { data, error, reload } = useFetch('/work/team');
  const [open, setOpen] = useState(null);
  const [handover, setHandover] = useState(null);
  const people = [...(data?.people || [])].sort((a, b) => a.is_active - b.is_active || b.due_week - a.due_week);
  const active = people.filter((p) => p.is_active && p.due_week > 0);
  const average = active.length ? active.reduce((s, p) => s + p.due_week, 0) / active.length : 0;
  const level = (p) => (!p.is_active ? ['r', 'Left — hand over'] : p.due_week > average * 1.5 && p.due_week > 5 ? ['w', 'Heavy'] : p.due_week === 0 ? ['', 'Free'] : ['g', 'OK']);
  const tone = { r: 'Rejected', w: 'Review', g: 'Done', '': 'Draft' };
  return (
    <>
      <PageHead title="Workload & handover" sub="Who has what due this week. Share out a heavy week, or hand everything over when someone leaves." />
      <ErrorNote error={error} retry={reload} />
      {!data ? <Loading /> : (
        <>
          <table className="stack">
            <thead><tr><th>Person</th><th>Load</th><th className="num">Due this week</th><th className="num">Overdue</th><th className="num">Tasks</th><th className="num">Delivery</th><th className="num">Leads & deals</th><th className="num">Customers</th><th /></tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td data-l="Person"><b>{p.name}</b><small>{p.title || p.role_label}</small></td>
                  <td data-l="Load"><Pill v={tone[level(p)[0]]} label={level(p)[1]} /></td>
                  <td data-l="Due this week" className="num">{p.due_week}</td>
                  <td data-l="Overdue" className={`num ${p.overdue ? 'red' : ''}`}>{p.overdue}</td>
                  <td data-l="Tasks" className="num">{p.open.tasks}</td>
                  <td data-l="Delivery" className="num">{p.open.delivery}</td>
                  <td data-l="Leads & deals" className="num">{p.open.leads + p.open.calls + p.open.deals}</td>
                  <td data-l="Customers" className="num">{p.open.customers}</td>
                  <td className="ra">
                    <button className="btn ghost sm" onClick={() => setOpen(p)}>Work list</button>{' '}
                    <button className="btn ghost sm" onClick={() => setHandover(p)}>Hand over</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.history.length > 0 && (
            <div className="panel sec"><h3>Recent handovers</h3>
              <ul className="list">{data.history.map((h) => (
                <li key={h.id}><span>{h.from_name} → {h.to_name}<small>{h.count} · {h.label}{h.note ? ` · ${h.note}` : ''}</small></span><span className="ra small mut">{h.by_name}<br />{fmtDateTime(h.done_at)}</span></li>
              ))}</ul>
            </div>
          )}
        </>
      )}
      {open && <WorkList person={open} people={people.filter((p) => p.is_active && p.id !== open.id)} onClose={() => setOpen(null)} onMoved={reload} />}
      {handover && <HandoverForm person={handover} onClose={() => setHandover(null)} onDone={() => { setHandover(null); reload(); }} />}
    </>
  );
}

const loadLabel = (p) => `${p.name} (${p.due_week} due this week)`;

function WorkList({ person, people, onClose, onMoved }) {
  const toast = useToast();
  const { data, error, reload } = useFetch(`/work/agenda?user_id=${person.id}`);
  const [picked, setPicked] = useState(new Set());
  const [to, setTo] = useState('');
  const pick = (key) => setPicked((s) => { const n = new Set(s); if (!n.delete(key)) n.add(key); return n; });
  const move = async () => {
    try {
      const items = [...picked].map((k) => { const [kind, id] = k.split(':'); return { kind, id: Number(id) }; });
      const r = await post('/work/move', { from_id: person.id, to_id: Number(to), items });
      toast(`Moved ${r.moved}`); setPicked(new Set()); reload(); onMoved();
    } catch (e) { toast(e.message, 'bad'); }
  };
  return (
    <Modal title={`${person.name}: work due`} onClose={onClose} wide>
      <ErrorNote error={error} retry={reload} />
      <div className="tools">
        <Select value={to} onChange={setTo} options={people.map((p) => [p.id, loadLabel(p)])} placeholder="Move ticked work to…" aria-label="New person" />
        <button type="button" className="btn red" disabled={!to || !picked.size} onClick={move}>Move {picked.size || ''}</button>
      </div>
      {!data ? <Loading /> : !data.items.length ? <p className="none">Nothing due soon.</p> : <Agenda items={data.items} today={data.today} picked={picked} onPick={pick} />}
    </Modal>
  );
}

/** Give a person's open work to others, all to one person or kind by kind. */
export function HandoverForm({ person, onClose, onDone }) {
  const toast = useToast();
  const { data, error } = useFetch(`/work/handover/${person.id}`);
  const [everyone, setEveryone] = useState('');
  const [each, setEach] = useState({});
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const chosen = (c) => each[c.key] ?? (c.eligible.includes(Number(everyone)) ? everyone : '');
  const submit = async (e) => {
    e.preventDefault();
    try {
      await post('/work/handover', { from_id: person.id, note, moves: Object.fromEntries(data.categories.map((c) => [c.key, chosen(c)])) });
      toast(`Work handed over from ${person.name}`); onDone();
    } catch (e2) { setErr(e2.message); }
  };
  const options = (ids) => data.people.filter((p) => ids.includes(p.id)).map((p) => [p.id, loadLabel(p)]);
  return (
    <Modal title={`Hand over ${person.name}'s work`} onClose={onClose} wide>
      <ErrorNote error={error} />
      {!data ? <Loading /> : !data.categories.length ? <p className="none">{person.name} has no open work.</p> : (
        <form className="form" onSubmit={submit}>
          <Field label="Give everything to" hint="Or choose a different person for any line below. Finished work stays under the old name.">
            <Select value={everyone} onChange={(v) => { setEveryone(v); setEach({}); }} options={options(data.people.map((p) => p.id))} placeholder="Choose a person" />
          </Field>
          <div className="g2">
            {data.categories.map((c) => (
              <Field key={c.key} label={`${c.label} (${c.count})`} hint={everyone && !c.eligible.includes(Number(everyone)) && !each[c.key] ? 'That person’s role cannot see this — pick someone else' : undefined}>
                <Select value={chosen(c)} onChange={(v) => setEach({ ...each, [c.key]: v })} options={options(c.eligible)} placeholder="Leave as it is" />
              </Field>
            ))}
          </div>
          <Field label="Note" hint="Optional, e.g. left the company on 15 Dec"><input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
          {err && <div className="err" role="alert">{err}</div>}
          <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Hand over</button></div>
        </form>
      )}
    </Modal>
  );
}

/** { userId: "3 due this week" } for assignment pickers. */
export function useLoad(enabled) {
  const { data } = useFetch(enabled ? '/work/load' : null);
  return Object.fromEntries((data || []).map((x) => [x.user_id, `${x.due_week} due this week`]));
}
