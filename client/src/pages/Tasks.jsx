import React, { useEffect, useState } from 'react';
import { useAuth, useFetch, useToast, useLocation, navigate } from '../core.jsx';
import { post, put, del, qs } from '../api.js';
import { TASK_STATUSES, PRIORITIES, fmtDateTime, todayISO, addDays } from '../lib.js';
import { Pill, Due, Modal, Field, Select, PeoplePicker, Avatars, Empty, Loading, ErrorNote, PageHead, ConfirmButton } from '../ui.jsx';
import { useLoad } from './Work.jsx';

export default function Tasks() {
  const { can } = useAuth();
  const toast = useToast();
  const manager = can('tasks.manage');
  const { query } = useLocation();
  const [f, setF] = useState({ scope: '', q: '', assignee_id: '', team_id: query.team_id || '', project_id: query.project_id || '' });
  const [view, setView] = useState('board');
  const [editing, setEditing] = useState(null);
  const [openId, setOpenId] = useState(null);
  useEffect(() => {
    if (query.open) setOpenId(Number(query.open) || null);
    if (query.new && manager) setEditing({});
    if (query.open || query.new) navigate('/tasks', { replace: true });
  }, [query.open, query.new]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data, error, loading, reload } = useFetch(`/tasks${qs(f)}`);
  const people = useFetch(can('users.view', 'users.manage') ? '/users' : null).data || [];
  const teams = useFetch(can('teams.view.all', 'teams.view.own') ? '/teams' : null).data || [];
  const projects = useFetch(can('projects.view') ? '/projects' : null).data || [];
  const tasks = data || [];
  const overdue = tasks.filter((t) => t.status !== 'Done' && t.due_date && t.due_date < todayISO()).length;
  const lookups = { people, teams, projects };

  const setStatus = async (t, status) => {
    if (t.status === status) return;
    try { await put(`/tasks/${t.id}`, { status }); toast(`Moved to ${status}`); reload(); } catch (e) { toast(e.message, 'bad'); }
  };

  return (
    <>
      <PageHead title={can('tasks.view.all') ? 'Tasks' : 'My tasks'}
        sub={`${tasks.filter((t) => t.status !== 'Done').length} open${overdue ? `, ${overdue} overdue` : ''}. ${manager ? 'Assign work to one or more people, or to a whole team.' : 'Tasks assigned to you or your teams. Drag a card to update its status.'}`}>
        {manager && <button className="btn red" onClick={() => setEditing({})}>+ New task</button>}
      </PageHead>

      <div className="tools">
        <div className="seg" role="group" aria-label="Whose tasks">
          <button className={f.scope === '' ? 'on' : ''} onClick={() => setF({ ...f, scope: '' })}>{can('tasks.view.all') ? 'All tasks' : 'Mine & my teams'}</button>
          <button className={f.scope === 'mine' ? 'on' : ''} onClick={() => setF({ ...f, scope: 'mine' })}>Assigned to me</button>
        </div>
        <input type="search" placeholder="Search tasks…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search tasks" />
        {people.length > 0 && <Select value={f.assignee_id} onChange={(v) => setF({ ...f, assignee_id: v })} options={people.filter((p) => p.is_active).map((p) => [p.id, p.name])} placeholder="Anyone" aria-label="Assignee" />}
        {teams.length > 0 && <Select value={f.team_id} onChange={(v) => setF({ ...f, team_id: v })} options={teams.map((t) => [t.id, t.name])} placeholder="All teams" aria-label="Team" />}
        {projects.length > 0 && <Select value={f.project_id} onChange={(v) => setF({ ...f, project_id: v })} options={projects.map((p) => [p.id, p.name])} placeholder="All projects" aria-label="Project" />}
        <div className="seg" role="group" aria-label="View">
          <button className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>Board</button>
          <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>List</button>
        </div>
      </div>

      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !tasks.length ? (
        <Empty title="No tasks here" action={manager && <button className="btn red" onClick={() => setEditing({})}>+ New task</button>}>
          {manager ? 'Create a task, pick a project if it belongs to one, and assign it to people or a team.' : 'Nothing is assigned to you right now.'}
        </Empty>
      ) : view === 'board' ? (
        <div className="board">
          {TASK_STATUSES.map((s) => {
            const items = tasks.filter((t) => t.status === s);
            return (
              <section key={s} className="colm" data-k={s}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); const t = tasks.find((x) => String(x.id) === e.dataTransfer.getData('text/plain')); if (t) setStatus(t, s); }}>
                <header><b>{s}</b><span>{items.length}</span></header>
                <div className="cards">
                  {items.map((t) => (
                    <article key={t.id} className="card" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', String(t.id))}>
                      <button className="lnk" onClick={() => setOpenId(t.id)}>{t.title}</button>
                      {(t.project_name || t.team_name) && <span className="mut">{[t.project_name, t.team_name].filter(Boolean).join(' · ')}</span>}
                      <div className="row"><Avatars people={t.assignees} /><Pill v={t.priority} /></div>
                      <div className="row"><Due date={t.due_date} done={t.status === 'Done'} />
                        <select className="mv" value={t.status} onChange={(e) => setStatus(t, e.target.value)} aria-label="Status">
                          {TASK_STATUSES.map((x) => <option key={x}>{x}</option>)}
                        </select>
                      </div>
                      {(t.comment_count > 0 || t.client_visible) && <small className="mut">{[t.client_visible && `Shared with ${t.customer_name || 'customer'}`, t.comment_count > 0 && `${t.comment_count} comment${t.comment_count > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}</small>}
                    </article>
                  ))}
                  {!items.length && <p className="none">Nothing here</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <table className="stack">
          <thead><tr><th>Task</th><th>Assigned to</th><th>Priority</th><th>Status</th><th>Due</th></tr></thead>
          <tbody>
            {tasks.map((t) => (
              <tr key={t.id}>
                <td data-l="Task"><button className="lnk" onClick={() => setOpenId(t.id)}>{t.title}</button><small>{[t.project_name, t.team_name].filter(Boolean).join(' · ')}</small></td>
                <td data-l="Assigned to">{t.assignees.map((a) => a.name).join(', ') || <span className="mut">Unassigned</span>}</td>
                <td data-l="Priority"><Pill v={t.priority} /></td>
                <td data-l="Status"><Pill v={t.status} /></td>
                <td data-l="Due"><Due date={t.due_date} done={t.status === 'Done'} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {editing && <TaskForm task={editing} {...lookups} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {openId && !editing && <TaskDetail id={openId} onClose={() => setOpenId(null)} onEdit={(t) => setEditing(t)} onChanged={reload} />}
    </>
  );
}

export function TaskForm({ task, people, teams, projects, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !task.id;
  const [v, setV] = useState({
    title: '', description: '', project_id: '', team_id: '', priority: 'Medium', status: 'To do', due_date: addDays(todayISO(), 3),
    ...task,
    assignee_ids: (task.assignees || []).map((a) => a.id).concat(task.assignee_ids || []),
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  const proj = projects.find((p) => String(p.id) === String(v.project_id));
  const pickProject = (id) => {
    const p = projects.find((x) => String(x.id) === String(id));
    setV({ ...v, project_id: id, client_visible: p?.customer_id ? (isNew ? true : v.client_visible) : false });
  };
  const team = teams.find((t) => String(t.id) === String(v.team_id));
  const notYet = team ? team.members.filter((m) => !v.assignee_ids.includes(m.id)) : [];
  const load = useLoad(true);
  const active = people.filter((p) => p.is_active).map((p) => ({ ...p, title: [p.title, load[p.id]].filter(Boolean).join(' · ') }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const body = {
      title: v.title, description: v.description, priority: v.priority, status: v.status, due_date: v.due_date || null,
      project_id: v.project_id || null, team_id: v.team_id || null, assignee_ids: v.assignee_ids,
      client_visible: !!(proj?.customer_id && v.client_visible),
    };
    try {
      if (isNew) await post('/tasks', body); else await put(`/tasks/${task.id}`, body);
      toast(isNew ? 'Task created' : 'Task saved');
      onSaved();
    } catch (e2) { setErr(e2.message); setBusy(false); }
  };

  return (
    <Modal title={isNew ? 'New task' : 'Edit task'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Task" required wide><input required value={v.title} onChange={set('title')} placeholder="e.g. Homepage design – round 2" /></Field>
          <Field label="Details" wide><textarea rows={3} value={v.description} onChange={set('description')} /></Field>
          <Field label="Project" hint="Optional"><Select value={v.project_id} onChange={pickProject} options={projects.filter((p) => p.status !== 'Completed' || String(p.id) === String(v.project_id)).map((p) => [p.id, p.name])} placeholder="No project" /></Field>
          <Field label="Team" hint="Optional — team members can see this task"><Select value={v.team_id} onChange={set('team_id')} options={teams.map((t) => [t.id, `${t.name} (${t.members.length})`])} placeholder="No team" /></Field>
          <Field label="Priority"><Select value={v.priority} onChange={set('priority')} options={PRIORITIES} placeholder={null} /></Field>
          <Field label="Due date"><input type="date" value={v.due_date || ''} onChange={set('due_date')} /></Field>
          {!isNew && <Field label="Status"><Select value={v.status} onChange={set('status')} options={TASK_STATUSES} placeholder={null} /></Field>}
          {proj?.customer_id && (
            <label className="check wide"><input type="checkbox" checked={!!v.client_visible} onChange={(e) => setV({ ...v, client_visible: e.target.checked })} />
              Show this task to {proj.customer_name || 'the customer'} in their portal</label>
          )}
          <div className="fld wide">
            <span>Assign to</span>
            {team && notYet.length > 0 && (
              <div className="acts">
                <button type="button" className="btn ghost sm" onClick={() => setV({ ...v, assignee_ids: [...v.assignee_ids, ...notYet.map((m) => m.id)] })}>
                  + Add all {team.members.length} members of {team.name}
                </button>
              </div>
            )}
            <PeoplePicker people={active} value={v.assignee_ids} onChange={(ids) => setV({ ...v, assignee_ids: ids })} />
          </div>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn red" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Create task' : 'Save changes'}</button></div>
      </form>
    </Modal>
  );
}

function TaskDetail({ id, onClose, onEdit, onChanged }) {
  const { can } = useAuth();
  const toast = useToast();
  const { data: t, error, reload } = useFetch(`/tasks/${id}`);
  const [comment, setComment] = useState('');
  const [internal, setInternal] = useState(false);

  const setStatus = async (status) => {
    try { await put(`/tasks/${id}`, { status }); reload(); onChanged(); } catch (e) { toast(e.message, 'bad'); }
  };
  const addComment = async (e) => {
    e.preventDefault();
    if (!comment.trim()) return;
    try { await post(`/tasks/${id}/comments`, { body: comment, is_internal: internal }); setComment(''); reload(); onChanged(); } catch (err) { toast(err.message, 'bad'); }
  };

  return (
    <Modal title={t ? t.title : 'Task'} onClose={onClose} wide>
      <ErrorNote error={error} />
      {!t ? <Loading /> : (
        <>
          <div className="acts" style={{ marginTop: 4 }}>
            <Pill v={t.priority} />
            {t.client_visible && <Pill v="Active" label={`Visible to ${t.customer_name || 'customer'}`} />}
            <Select value={t.status} onChange={setStatus} options={TASK_STATUSES} placeholder={null} aria-label="Status" className="inline-sel" />
            <span className="sp" />
            {can('tasks.manage') && <button className="btn sm ghost" onClick={() => onEdit(t)}>Edit</button>}
            {can('tasks.manage') && <ConfirmButton className="btn sm ghost danger" onConfirm={async () => { await del(`/tasks/${id}`); toast('Task deleted'); onChanged(); onClose(); }} />}
          </div>
          <dl className="meta sec">
            <dt>Assigned to</dt><dd>{t.assignees.map((a) => a.name).join(', ') || 'Unassigned'}</dd>
            {t.team_name && <><dt>Team</dt><dd>{t.team_name}</dd></>}
            {t.project_name && <><dt>Project</dt><dd>{t.project_name}</dd></>}
            <dt>Due</dt><dd><Due date={t.due_date} done={t.status === 'Done'} /></dd>
            <dt>Created by</dt><dd>{t.created_by_name || '—'} <small className="mut">{fmtDateTime(t.created_at)}</small></dd>
            {t.completed_at && <><dt>Completed</dt><dd>{fmtDateTime(t.completed_at)}</dd></>}
          </dl>
          {t.description && <p className="sec prewrap">{t.description}</p>}
          <div className="sec">
            <h3>Comments</h3>
            <ul className="tl">
              {t.comments.map((k) => <li key={k.id}><time>{fmtDateTime(k.created_at)}</time><div><b>{k.user_name}</b>{k.from_customer && <> <Pill v="Sent" label="Customer" /></>}{k.is_internal && <> <Pill v="Draft" label="Internal" /></>}<p className="prewrap">{k.body}</p></div></li>)}
              {!t.comments.length && <p className="none">No comments yet.</p>}
            </ul>
            <form className="logf one" onSubmit={addComment}>
              <textarea rows={2} placeholder={t.client_visible && !internal ? 'The customer will see this comment…' : 'Add an update or question…'} value={comment} onChange={(e) => setComment(e.target.value)} aria-label="Comment" />
              <button className="btn sm">Post comment</button>
            </form>
            {t.client_visible && <label className="check small"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note — hide from the customer</label>}
          </div>
        </>
      )}
    </Modal>
  );
}
