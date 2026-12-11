import React, { useState } from 'react';
import { useAuth, useFetch, useToast, navigate, useLists, withCurrent } from '../core.jsx';
import { post, put, del } from '../api.js';
import { PROJECT_STATUSES, inr, todayISO } from '../lib.js';
import { Pill, Due, Modal, Field, Select, Empty, Loading, ErrorNote, PageHead, ConfirmButton } from '../ui.jsx';

export default function Projects() {
  const L = useLists();
  const { can } = useAuth();
  const manage = can('projects.manage');
  const [f, setF] = useState({ q: '', status: 'active', service: '' });
  const [editing, setEditing] = useState(null);
  const { data, error, loading, reload } = useFetch('/projects');
  const teams = useFetch(manage ? '/teams' : null).data || [];
  const people = useFetch(manage ? '/users' : null).data || [];
  const all = data || [];
  const rows = all.filter((p) =>
    (!f.q || `${p.name} ${p.client_name}`.toLowerCase().includes(f.q.toLowerCase())) &&
    (f.status === 'active' ? p.status !== 'Completed' : !f.status || p.status === f.status) &&
    (!f.service || p.service === f.service));

  return (
    <>
      <PageHead title="Projects" sub={`${all.filter((p) => p.status !== 'Completed').length} in delivery. Start a project from a won deal, or add one here.`}>
        {manage && <button className="btn red" onClick={() => setEditing({})}>+ New project</button>}
      </PageHead>
      <div className="tools">
        <input type="search" placeholder="Search projects…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search projects" />
        <Select value={f.status} onChange={(v) => setF({ ...f, status: v })} options={[['active', 'Active projects'], ...PROJECT_STATUSES]} placeholder="All projects" aria-label="Status" />
        <Select value={f.service} onChange={(v) => setF({ ...f, service: v })} options={L.service} placeholder="All services" aria-label="Service" />
      </div>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !rows.length ? <Empty title="No projects match">Won deals turn into projects for the delivery team.</Empty> : (
        <div className="pg">
          {rows.map((p) => (
            <article className="pcard" data-s={p.status} key={p.id}>
              <div className="dh"><b className="pn">{p.name}</b><Pill v={p.status} /></div>
              <span className="mut">{p.customer_name || p.client_name || 'Internal'} · {p.service}{p.package_name ? ` · ${p.package_name}` : ''}</span>
              <div className="prog" role="progressbar" aria-valuenow={p.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progress"><i style={{ width: `${p.progress}%` }} /></div>
              <dl className="meta">
                <dt>Progress</dt><dd>{p.progress}%</dd>
                <dt>Manager</dt><dd>{p.manager_name || '—'}</dd>
                {p.team_name && <><dt>Team</dt><dd>{p.team_name}</dd></>}
                <dt>Due</dt><dd><Due date={p.due_date} done={p.status === 'Completed'} /></dd>
                <dt>Tasks</dt><dd>{p.task_done}/{p.task_count} done{p.task_overdue > 0 && <b className="red"> · {p.task_overdue} late</b>}</dd>
                {p.budget > 0 && <><dt>Budget</dt><dd>{inr(p.budget)}</dd></>}
              </dl>
              <div className="acts">
                <button className="btn ghost sm" onClick={() => navigate(`/tasks?project_id=${p.id}`)}>Tasks</button>
                {manage && <button className="btn ghost sm" onClick={() => setEditing(p)}>Edit</button>}
              </div>
            </article>
          ))}
        </div>
      )}
      {editing && <ProjectForm project={editing} teams={teams} people={people} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} onDeleted={() => { setEditing(null); reload(); }} />}
    </>
  );
}

export function ProjectForm({ project, teams, people, onClose, onSaved, onDeleted }) {
  const L = useLists();
  const toast = useToast();
  const isNew = !project.id;
  const [v, setV] = useState({
    name: '', client_name: '', customer_id: '', customer_package_id: '', service: L.service[0] || '', manager_id: '', team_id: '', status: 'Planning', progress: 0,
    start_date: todayISO(), due_date: '', budget: '', notes: '', ...project,
  });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  const customers = useFetch('/customers').data || [];
  const cust = useFetch(v.customer_id ? `/customers/${v.customer_id}` : null).data;
  const subs = (cust?.subscriptions || []).filter((x) => x.status !== 'Cancelled' || String(x.id) === String(v.customer_package_id));
  const pickPackage = (id) => {
    const s = subs.find((x) => String(x.id) === String(id));
    setV({ ...v, customer_package_id: id, ...(s ? { service: s.service, name: v.name || `${cust.name} – ${s.name}`, budget: v.budget || s.one_time_price || '' } : {}) });
  };
  const managers = people.filter((p) => p.is_active && ['operations', 'manager', 'admin'].includes(p.role));

  const submit = async (e) => {
    e.preventDefault();
    const body = {
      name: v.name, client_name: v.client_name, customer_id: v.customer_id ? Number(v.customer_id) : null, customer_package_id: v.customer_package_id ? Number(v.customer_package_id) : null,
      service: v.service, manager_id: v.manager_id || null, team_id: v.team_id || null,
      status: v.status, progress: Number(v.progress), start_date: v.start_date || null, due_date: v.due_date || null, budget: v.budget, notes: v.notes,
      ...(isNew && v.deal_id ? { deal_id: v.deal_id } : {}),
    };
    try {
      if (isNew) await post('/projects', body); else await put(`/projects/${project.id}`, body);
      toast(isNew ? 'Project created' : 'Project saved');
      onSaved();
    } catch (e2) { setErr(e2.message); }
  };

  return (
    <Modal title={isNew ? 'New project' : 'Edit project'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Project name" required wide><input required value={v.name} onChange={set('name')} /></Field>
          <Field label="Customer" hint="Customers see linked projects in their portal">
            <Select value={v.customer_id} onChange={(x) => setV({ ...v, customer_id: x, customer_package_id: '', client_name: customers.find((c) => String(c.id) === String(x))?.name || v.client_name })}
              options={customers.map((c) => [c.id, c.name])} placeholder="Internal / no customer" />
          </Field>
          {v.customer_id && subs.length > 0 && (
            <Field label="For package"><Select value={v.customer_package_id} onChange={pickPackage} options={subs.map((x) => [x.id, x.name])} placeholder="Not linked" /></Field>
          )}
          <Field label="Service" required><Select required value={v.service} onChange={set('service')} options={withCurrent(L.service, v.service)} placeholder="Choose service" /></Field>
          <Field label="Project manager"><Select value={v.manager_id} onChange={set('manager_id')} options={managers.map((p) => [p.id, p.name])} /></Field>
          <Field label="Delivery team"><Select value={v.team_id} onChange={set('team_id')} options={teams.map((t) => [t.id, t.name])} placeholder="No team" /></Field>
          <Field label="Status"><Select value={v.status} onChange={set('status')} options={PROJECT_STATUSES} placeholder={null} /></Field>
          <Field label={`Progress: ${v.progress}%`}><input type="range" min="0" max="100" step="5" value={v.progress} onChange={set('progress')} /></Field>
          <Field label="Start date"><input type="date" value={v.start_date || ''} onChange={set('start_date')} /></Field>
          <Field label="Due / go-live date"><input type="date" value={v.due_date || ''} onChange={set('due_date')} /></Field>
          <Field label="Budget (₹)"><input type="number" min="0" value={v.budget} onChange={set('budget')} /></Field>
          <Field label="Scope / notes" wide><textarea rows={3} value={v.notes} onChange={set('notes')} /></Field>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts">
          {!isNew && onDeleted && <ConfirmButton onConfirm={async () => { await del(`/projects/${project.id}`); toast('Project deleted'); onDeleted(); }} />}
          <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn red">{isNew ? 'Create project' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>
  );
}
