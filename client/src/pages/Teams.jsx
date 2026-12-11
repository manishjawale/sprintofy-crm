import React, { useState } from 'react';
import { useAuth, useFetch, useToast, navigate } from '../core.jsx';
import { post, put, del } from '../api.js';
import { Modal, Field, Select, PeoplePicker, Avatar, Empty, Loading, ErrorNote, PageHead, ConfirmButton, Pill } from '../ui.jsx';

export default function Teams() {
  const { can } = useAuth();
  const manage = can('teams.manage');
  const { data, error, loading, reload } = useFetch('/teams');
  const people = useFetch(manage ? '/users' : null).data || [];
  const [editing, setEditing] = useState(null);
  const teams = data || [];

  return (
    <>
      <PageHead title="Teams" sub={manage
        ? 'Teams are optional. Group people who work together, then assign a task to the whole team in one click.'
        : 'Teams you belong to. Tasks assigned to these teams appear in My tasks.'}>
        {manage && <button className="btn red" onClick={() => setEditing({})}>+ Create team</button>}
      </PageHead>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !teams.length ? (
        <Empty title="No teams yet" action={manage && <button className="btn red" onClick={() => setEditing({})}>+ Create team</button>}>
          {manage ? 'You can assign tasks to individual people without any teams. Create one when a group works together regularly.' : "You aren't in a team yet."}
        </Empty>
      ) : (
        <div className="pg">
          {teams.map((t) => (
            <article className="pcard" key={t.id}>
              <div className="dh"><b className="pn">{t.name}</b><span className="mut">{t.members.length} member{t.members.length === 1 ? '' : 's'}</span></div>
              {t.description && <p className="mut small" style={{ margin: 0 }}>{t.description}</p>}
              <ul className="mlist">
                {t.members.map((m) => (
                  <li key={m.id}><Avatar name={m.name} /><span>{m.name}<small>{m.title || m.role}</small></span>{m.id === t.lead_id && <Pill v="Lead" label="Lead" />}</li>
                ))}
              </ul>
              <div className="acts">
                <button className="btn ghost sm" onClick={() => navigate(`/tasks?team_id=${t.id}`)}>{t.open_tasks} open task{t.open_tasks === 1 ? '' : 's'}</button>
                {manage && <button className="btn ghost sm" onClick={() => setEditing(t)}>Edit</button>}
              </div>
            </article>
          ))}
        </div>
      )}
      {editing && <TeamForm team={editing} people={people} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />}
    </>
  );
}

function TeamForm({ team, people, onClose, onDone }) {
  const toast = useToast();
  const isNew = !team.id;
  const [v, setV] = useState({ name: team.name || '', description: team.description || '', lead_id: team.lead_id || '', member_ids: (team.members || []).map((m) => m.id) });
  const [err, setErr] = useState('');
  const active = people.filter((p) => p.is_active);

  const submit = async (e) => {
    e.preventDefault();
    const body = { ...v, lead_id: v.lead_id || null };
    try {
      if (isNew) await post('/teams', body); else await put(`/teams/${team.id}`, body);
      toast(isNew ? 'Team created' : 'Team saved');
      onDone();
    } catch (e2) { setErr(e2.message); }
  };

  return (
    <Modal title={isNew ? 'Create team' : `Edit ${team.name}`} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Team name" required><input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Web & App delivery" /></Field>
          <Field label="Team lead" hint="Optional"><Select value={v.lead_id} onChange={(x) => setV({ ...v, lead_id: x })} options={active.map((p) => [p.id, p.name])} placeholder="No lead" /></Field>
          <Field label="Description" wide><input value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
          <div className="fld wide"><span>Members</span>
            <PeoplePicker people={active} value={v.member_ids} onChange={(ids) => setV({ ...v, member_ids: ids })} />
          </div>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts">
          {!isNew && <ConfirmButton onConfirm={async () => { await del(`/teams/${team.id}`); toast('Team deleted — its tasks keep their assignees'); onDone(); }}>Delete team</ConfirmButton>}
          <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn red">{isNew ? 'Create team' : 'Save changes'}</button>
        </div>
      </form>
    </Modal>
  );
}
