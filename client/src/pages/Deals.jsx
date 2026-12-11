import React, { useMemo, useState } from 'react';
import { useAuth, useFetch, useToast, navigate, Link, useLists, withCurrent, useLocation } from '../core.jsx';
import { QuoteStrip } from './Quotes.jsx';
import { post, put, del, get, qs } from '../api.js';
import { STAGES, NOTE_KINDS, OPEN_STAGES, inr, inrShort, fmtDateTime, todayISO, addDays } from '../lib.js';
import { Pill, Due, Modal, Field, Select, Empty, Loading, ErrorNote, PageHead, ConfirmButton } from '../ui.jsx';
import { ProjectForm } from './Projects.jsx';
import { CustomerForm } from './Customers.jsx';

export default function Deals() {
  const L = useLists();
  const { can } = useAuth();
  const toast = useToast();
  const all = can('deals.view.all');
  const [f, setF] = useState({ q: '', stage: '', service: '', owner_id: '' });
  const [view, setView] = useState('board');
  const [editing, setEditing] = useState(null); // deal object or {} for new
  const { query: loc } = useLocation();
  const [openId, setOpenId] = useState(loc.open ? Number(loc.open) || null : null);
  const { data, error, loading, reload } = useFetch(`/deals${qs(f)}`);
  const people = useFetch(can('users.view', 'users.manage') ? '/users' : null).data || [];
  const deals = data || [];
  const open = deals.filter((d) => OPEN_STAGES.includes(d.stage));

  const move = async (deal, stage) => {
    if (deal.stage === stage) return;
    let body = { stage };
    if (stage === 'Lost') {
      const reason = window.prompt?.('Why was this deal lost? (optional)') ?? '';
      body = { stage, lost_reason: reason };
    }
    try { await put(`/deals/${deal.id}`, body); toast(stage === 'Won' ? `${deal.title} won! 🎉` : `Moved to ${stage}`); reload(); }
    catch (e) { toast(e.message, 'bad'); }
  };

  return (
    <>
      <PageHead
        title={all ? 'Deals' : 'My deals'}
        sub={`${inrShort(open.reduce((s, d) => s + d.value, 0))} open across ${open.length} deal${open.length === 1 ? '' : 's'}${all ? '' : ' — only deals you own are shown'}.`}>
        {can('deals.create') && <button className="btn red" onClick={() => setEditing({})}>+ Add deal</button>}
      </PageHead>

      <div className="tools">
        <input type="search" placeholder="Search deal, client or contact…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search deals" />
        <Select value={f.stage} onChange={(v) => setF({ ...f, stage: v })} options={[['open', 'Open deals'], ...STAGES]} placeholder="All stages" aria-label="Stage" />
        <Select value={f.service} onChange={(v) => setF({ ...f, service: v })} options={L.service} placeholder="All services" aria-label="Service" />
        {all && <Select value={f.owner_id} onChange={(v) => setF({ ...f, owner_id: v })} options={people.filter((p) => p.is_active).map((p) => [p.id, p.name])} placeholder="All owners" aria-label="Owner" />}
        <div className="seg" role="group" aria-label="View">
          <button className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>Board</button>
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>List</button>
        </div>
      </div>

      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !deals.length ? (
        <Empty title={f.q || f.stage || f.service || f.owner_id ? 'No deals match' : 'No deals yet'}
          action={can('deals.create') && <button className="btn red" onClick={() => setEditing({})}>+ Add deal</button>}>
          Qualified leads become deals. Convert one from Leads, or add a deal directly.
        </Empty>
      ) : view === 'board' ? (
        <DealBoard deals={deals} stages={f.stage && f.stage !== 'open' ? [f.stage] : f.stage === 'open' ? OPEN_STAGES : STAGES} onOpen={setOpenId} onMove={move} showOwner={all} />
      ) : (
        <table className="stack">
          <thead><tr><th>Deal</th><th>Service</th><th className="num">Value</th><th>Stage</th>{all && <th>Owner</th>}<th>Close</th></tr></thead>
          <tbody>
            {deals.map((d) => (
              <tr key={d.id}>
                <td data-l="Deal"><button className="lnk" onClick={() => setOpenId(d.id)}>{d.title}</button><small>{d.client_name}</small></td>
                <td data-l="Service">{d.service}</td>
                <td data-l="Value" className="num">{inr(d.value)}</td>
                <td data-l="Stage"><Pill v={d.stage} /></td>
                {all && <td data-l="Owner">{d.owner_name}</td>}
                <td data-l="Close">{['Won', 'Lost'].includes(d.stage) ? <Due date={d.closed_on} done /> : <Due date={d.expected_close} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {editing && <DealForm deal={editing} people={people} onClose={() => setEditing(null)} onSaved={(d) => { setEditing(null); reload(); if (!editing.id) setOpenId(d.id); }} />}
      {openId && !editing && <DealDetail id={openId} onClose={() => setOpenId(null)} onEdit={(d) => setEditing(d)} onChanged={reload} />}
    </>
  );
}

function DealBoard({ deals, stages, onOpen, onMove, showOwner }) {
  const { can, user } = useAuth();
  const [over, setOver] = useState(null);
  const editable = (d) => can('deals.edit.all') || (can('deals.edit.own') && d.owner_id === user.id);
  return (
    <div className="board">
      {stages.map((s) => {
        const items = deals.filter((d) => d.stage === s);
        return (
          <section key={s} className={`colm ${over === s ? 'over' : ''}`} data-k={s}
            onDragOver={(e) => { e.preventDefault(); setOver(s); }} onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.preventDefault(); setOver(null); const d = deals.find((x) => String(x.id) === e.dataTransfer.getData('text/plain')); if (d && editable(d)) onMove(d, s); }}>
            <header><b>{s}</b><span>{items.length} · {inrShort(items.reduce((a, d) => a + d.value, 0))}</span></header>
            <div className="cards">
              {items.map((d) => (
                <article key={d.id} className="card" draggable={editable(d)} onDragStart={(e) => e.dataTransfer.setData('text/plain', String(d.id))}>
                  <button className="lnk" onClick={() => onOpen(d.id)}>{d.title}</button>
                  <span className="mut">{d.client_name} · {d.service}</span>
                  <div className="row"><b className="v">{inr(d.value)}</b>{['Won', 'Lost'].includes(d.stage) ? <Due date={d.closed_on} done /> : <Due date={d.expected_close} />}</div>
                  <div className="row">
                    {showOwner ? <span className="mut">{d.owner_name}</span> : <span />}
                    {editable(d) && (
                      <select className="mv" value={d.stage} onChange={(e) => onMove(d, e.target.value)} aria-label="Move to stage">
                        {STAGES.map((x) => <option key={x}>{x}</option>)}
                      </select>
                    )}
                  </div>
                </article>
              ))}
              {!items.length && <p className="none">Nothing here</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function DealForm({ deal, people, onClose, onSaved }) {
  const L = useLists();
  const { can, user } = useAuth();
  const toast = useToast();
  const isNew = !deal.id;
  const [v, setV] = useState({
    title: '', client_name: '', contact_name: '', contact_phone: '', contact_email: '', service: L.service[0] || '', source: '',
    value: '', stage: 'Qualified', expected_close: addDays(todayISO(), 30), lost_reason: '', notes: '', owner_id: user.id, ...deal,
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  const owners = useMemo(() => people.filter((p) => p.is_active && ['sales', 'manager', 'admin'].includes(p.role)), [people]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const body = {
      title: v.title, client_name: v.client_name, contact_name: v.contact_name, contact_phone: v.contact_phone, contact_email: v.contact_email,
      service: v.service, source: v.source, value: v.value, stage: v.stage, expected_close: v.expected_close || null, lost_reason: v.lost_reason, notes: v.notes,
    };
    if (can('deals.reassign')) body.owner_id = Number(v.owner_id) || user.id;
    if (isNew && deal.lead_id) body.lead_id = deal.lead_id;
    if (isNew && deal.customer_id) body.customer_id = deal.customer_id;
    try {
      const saved = isNew ? await post('/deals', body) : await put(`/deals/${deal.id}`, body);
      toast(isNew ? 'Deal added' : 'Deal saved');
      onSaved(saved);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  };

  return (
    <Modal title={isNew ? 'Add deal' : 'Edit deal'} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <div className="g2">
          <Field label="Deal name" required wide><input required value={v.title} onChange={set('title')} placeholder="e.g. GreenLeaf – E-commerce website" /></Field>
          <Field label="Client / company" required><input required value={v.client_name} onChange={set('client_name')} /></Field>
          <Field label="Service" required><Select required value={v.service} onChange={set('service')} options={withCurrent(L.service, v.service)} placeholder="Choose service" /></Field>
          <Field label="Contact person"><input value={v.contact_name} onChange={set('contact_name')} /></Field>
          <Field label="Phone"><input type="tel" value={v.contact_phone} onChange={set('contact_phone')} /></Field>
          <Field label="Email"><input type="email" value={v.contact_email} onChange={set('contact_email')} /></Field>
          <Field label="Lead source"><Select value={v.source} onChange={set('source')} options={withCurrent(L.lead_source, v.source)} /></Field>
          <Field label="Deal value (₹)"><input type="number" min="0" step="any" inputMode="numeric" value={v.value} onChange={set('value')} /></Field>
          <Field label="Stage"><Select value={v.stage} onChange={set('stage')} options={STAGES} placeholder={null} /></Field>
          <Field label="Expected close"><input type="date" value={v.expected_close || ''} onChange={set('expected_close')} /></Field>
          {can('deals.reassign') && (
            <Field label="Owner"><Select value={v.owner_id} onChange={set('owner_id')} options={owners.map((p) => [p.id, p.name])} placeholder={null} /></Field>
          )}
          {v.stage === 'Lost' && <Field label="Lost reason" wide><input value={v.lost_reason} onChange={set('lost_reason')} /></Field>}
          <Field label="Requirement / notes" wide><textarea rows={3} value={v.notes} onChange={set('notes')} /></Field>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn red" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Add deal' : 'Save changes'}</button></div>
      </form>
    </Modal>
  );
}

function DealDetail({ id, onClose, onEdit, onChanged }) {
  const { can, user } = useAuth();
  const toast = useToast();
  const { data: d, error, reload } = useFetch(`/deals/${id}`);
  const [note, setNote] = useState({ kind: 'Call', body: '' });
  const [project, setProject] = useState(null);
  const [makeCustomer, setMakeCustomer] = useState(false);
  const [teams, setTeams] = useState([]);
  const [people, setPeople] = useState([]);

  const addNote = async (e) => {
    e.preventDefault();
    if (!note.body.trim()) return;
    try { await post(`/deals/${id}/notes`, note); setNote({ ...note, body: '' }); reload(); onChanged(); }
    catch (err) { toast(err.message, 'bad'); }
  };
  const startProject = async () => {
    const [t, p] = await Promise.all([get('/teams').catch(() => []), get('/users').catch(() => [])]);
    setTeams(t); setPeople(p);
    setProject({ name: d.title, client_name: d.client_name, customer_id: d.customer_id || '', service: d.service, deal_id: d.id, budget: d.value, start_date: todayISO(), status: 'Planning' });
  };

  if (project) return <ProjectForm project={project} teams={teams} people={people} onClose={() => setProject(null)} onSaved={() => { setProject(null); navigate('/projects'); }} />;
  if (makeCustomer && d) {
    return <CustomerForm customer={{ name: d.client_name, contact_name: d.contact_name, phone: d.contact_phone, email: d.contact_email, deal_id: d.id, lead_id: d.lead_id || undefined }}
      onClose={() => setMakeCustomer(false)} onSaved={(c) => { setMakeCustomer(false); onChanged(); navigate(`/customers/${c.id}`); }} />;
  }

  return (
    <Modal title={d ? d.title : 'Deal'} onClose={onClose} wide>
      <ErrorNote error={error} />
      {!d ? <Loading /> : (
        <>
          <div className="acts" style={{ marginTop: 4 }}>
            <Pill v={d.stage} /><b className="v">{inr(d.value)}</b><span className="mut">{d.service}</span><span className="sp" />
            {d.stage === 'Won' && !d.customer_id && can('customers.create') && <button className="btn sm red" onClick={() => setMakeCustomer(true)}>Make customer &amp; choose packages</button>}
            {d.customer_id && <Link className="btn sm ghost" to={`/customers/${d.customer_id}`}>Customer: {d.customer_name}</Link>}
            {d.stage === 'Won' && d.customer_id && !d.project && can('projects.manage') && <button className="btn sm red" onClick={startProject}>Start project</button>}
            {d.project && <span className="mut">Project: {d.project.name} <Pill v={d.project.status} /></span>}
            {(can('deals.edit.all') || (can('deals.edit.own') && d.owner_id === user.id)) && <button className="btn sm ghost" onClick={() => onEdit(d)}>Edit</button>}
            {can('deals.delete') && <ConfirmButton className="btn sm ghost danger" onConfirm={async () => { await del(`/deals/${id}`); toast('Deal deleted'); onChanged(); onClose(); }} />}
          </div>
          <dl className="meta sec">
            <dt>Client</dt><dd>{d.client_name}</dd>
            {d.contact_name && <><dt>Contact</dt><dd>{d.contact_name}</dd></>}
            {d.contact_phone && <><dt>Phone</dt><dd>{d.contact_phone}</dd></>}
            {d.contact_email && <><dt>Email</dt><dd>{d.contact_email}</dd></>}
            {d.source && <><dt>Source</dt><dd>{d.source}</dd></>}
            <dt>Owner</dt><dd>{d.owner_name}</dd>
            <dt>{['Won', 'Lost'].includes(d.stage) ? 'Closed' : 'Expected close'}</dt><dd>{['Won', 'Lost'].includes(d.stage) ? <Due date={d.closed_on} done /> : <Due date={d.expected_close} />}</dd>
            {d.lost_reason && <><dt>Lost reason</dt><dd>{d.lost_reason}</dd></>}
          </dl>
          {d.notes && <p className="sec prewrap">{d.notes}</p>}
          <QuoteStrip filter={{ deal_id: d.id }} create={d.stage !== 'Lost' ? { deal_id: d.id, ...(d.customer_id ? { customer_id: d.customer_id } : d.lead_id ? { lead_id: d.lead_id } : {}) } : null} />
          <div className="sec">
            <h3>Activity</h3>
            <form className="logf" onSubmit={addNote}>
              <Select value={note.kind} onChange={(k) => setNote({ ...note, kind: k })} options={NOTE_KINDS} placeholder={null} aria-label="Activity type" />
              <textarea rows={2} placeholder="Call notes, email summary, next step…" value={note.body} onChange={(e) => setNote({ ...note, body: e.target.value })} aria-label="Note" />
              <button className="btn sm">Log activity</button>
            </form>
            <ul className="tl">
              {d.activity.map((a) => (
                <li key={a.id}><time>{fmtDateTime(a.created_at)}</time><div><Pill v={a.kind} /> <span className="mut">{a.user_name}</span><p className="prewrap">{a.body}</p></div></li>
              ))}
            </ul>
          </div>
        </>
      )}
    </Modal>
  );
}
