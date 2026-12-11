import React, { useState } from 'react';
import { useAuth, useFetch, useToast, Link } from '../core.jsx';
import { post, put } from '../api.js';
import { inrShort } from '../lib.js';
import { PersonAccess } from './Roles.jsx';
import { HandoverForm } from './Work.jsx';
import { Modal, Field, Select, Pill, Avatar, Loading, ErrorNote, PageHead } from '../ui.jsx';

export default function Users() {
  const { can, user: me } = useAuth();
  const admin = can('users.manage');
  const { data, error, loading, reload } = useFetch('/users');
  const roleData = useFetch('/roles').data;
  const ROLES = (roleData?.roles || []).filter((r) => r.key !== 'customer').map((r) => ({ value: r.key, label: r.name, help: r.description }));
  const superAdmin = me.role === 'admin';
  const [access, setAccess] = useState(null);
  const [editing, setEditing] = useState(null);
  const [pw, setPw] = useState(null);
  const [handover, setHandover] = useState(null);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const rows = (data || []).filter((u) => (!q || `${u.name} ${u.email} ${u.title}`.toLowerCase().includes(q.toLowerCase())) && (!role || u.role === role));

  return (
    <>
      <PageHead title="People" sub={admin ? 'Add your team and give each person a role. The super admin can fine-tune one person under Access.' : 'Everyone in the CRM. Managers can set monthly sales targets from a person’s performance page.'}>
        {admin && <button className="btn red" onClick={() => setEditing({})}>+ Add person</button>}
      </PageHead>

      <div className="roles">
        {ROLES.map((r) => <div key={r.value}><Pill v={r.value} label={r.label} /><span>{r.help}</span></div>)}
      </div>

      <div className="tools">
        <input type="search" placeholder="Search people…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
        <Select value={role} onChange={setRole} options={ROLES.map((r) => [r.value, r.label])} placeholder="All roles" aria-label="Role" />
      </div>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : (
        <table className="stack">
          <thead><tr><th>Person</th><th>Role</th><th>Teams</th><th className="num">Monthly target</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className={u.is_active ? '' : 'off'}>
                <td data-l="Person"><span className="pp"><Avatar name={u.name} /><span>{u.name}<small>{u.email}{u.title ? ` · ${u.title}` : ''}</small></span></span></td>
                <td data-l="Role"><Pill v={u.role} label={u.role_label} /></td>
                <td data-l="Teams">{u.teams.map((t) => t.name).join(', ') || <span className="mut">—</span>}</td>
                <td data-l="Monthly target" className="num">{u.role === 'sales' || u.monthly_target ? inrShort(u.monthly_target) : '—'}</td>
                <td data-l="Status">{u.is_active ? 'Active' : <span className="mut">Deactivated</span>}</td>
                <td className="ra">
                  {(u.role === 'sales' || u.monthly_target > 0) && can('performance.view.all') && <Link className="btn ghost sm" to={`/performance/${u.id}`}>Performance</Link>}
                  {can('work.reassign') && <button className="btn ghost sm" onClick={() => setHandover(u)}>Hand over</button>}
                  {admin && (superAdmin || u.role !== 'admin') && <button className="btn ghost sm" onClick={() => setEditing(u)}>Edit</button>}
                  {admin && (superAdmin || u.role !== 'admin') && <button className="btn ghost sm" onClick={() => setPw(u)}>Reset password</button>}
                  {superAdmin && u.role !== 'admin' && <button className="btn ghost sm" onClick={() => setAccess(u)}>Access{(u.extra_permissions?.length || u.revoked_permissions?.length) ? ' •' : ''}</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && <UserForm u={editing} roles={ROLES.filter((r) => superAdmin || r.value !== 'admin')} isSelf={editing.id === me.id} onClose={() => setEditing(null)} onDone={(left) => { setEditing(null); reload(); if (left && can('work.reassign')) setHandover(left); }} />}
      {handover && <HandoverForm person={handover} onClose={() => setHandover(null)} onDone={() => { setHandover(null); reload(); }} />}
      {access && <PersonAccess person={access} onClose={() => setAccess(null)} onDone={() => { setAccess(null); reload(); }} />}
      {pw && <PasswordReset u={pw} onClose={() => setPw(null)} />}
    </>
  );
}

function UserForm({ u, roles: ROLES, isSelf, onClose, onDone }) {
  const toast = useToast();
  const isNew = !u.id;
  const [v, setV] = useState({ name: '', email: '', role: 'sales', title: '', phone: '', monthly_target: 0, is_active: true, password: '', ...u });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });

  const submit = async (e) => {
    e.preventDefault();
    const body = { name: v.name, email: v.email, role: v.role, title: v.title, phone: v.phone, monthly_target: v.monthly_target, is_active: v.is_active };
    if (isNew) body.password = v.password;
    try {
      if (isNew) await post('/users', body); else await put(`/users/${u.id}`, body);
      toast(isNew ? `${v.name} added — share their email and password with them` : 'Saved');
      onDone(!isNew && u.is_active && !v.is_active ? u : null); // just deactivated: offer the handover
    } catch (e2) { setErr(e2.message); }
  };

  return (
    <Modal title={isNew ? 'Add person' : `Edit ${u.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Full name" required><input required value={v.name} onChange={set('name')} /></Field>
          <Field label="Work email" required><input type="email" required value={v.email} onChange={set('email')} /></Field>
          <Field label="Role" required hint={ROLES.find((r) => r.value === v.role)?.help}>
            <Select value={v.role} onChange={set('role')} options={ROLES.map((r) => [r.value, r.label])} placeholder={null} disabled={isSelf} />
          </Field>
          <Field label="Job title"><input value={v.title} onChange={set('title')} placeholder="e.g. Business Development Executive" /></Field>
          <Field label="Phone"><input type="tel" value={v.phone} onChange={set('phone')} /></Field>
          <Field label="Monthly sales target (₹)" hint="Used on performance pages"><input type="number" min="0" value={v.monthly_target} onChange={set('monthly_target')} /></Field>
          {isNew && <Field label="Temporary password" required hint="At least 8 characters with letters and numbers. They'll be asked to choose their own at first sign-in."><input type="text" required minLength={8} value={v.password} onChange={set('password')} autoComplete="new-password" /></Field>}
          {!isNew && !isSelf && (
            <label className="check wide"><input type="checkbox" checked={v.is_active} onChange={set('is_active')} /> Active — untick to block sign-in (their deals and history stay)</label>
          )}
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">{isNew ? 'Add person' : 'Save'}</button></div>
      </form>
    </Modal>
  );
}

function PasswordReset({ u, onClose }) {
  const toast = useToast();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await post(`/users/${u.id}/password`, { password: pw }); toast(`Password reset for ${u.name}`); onClose(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title={`Reset password — ${u.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="New password" required hint="At least 8 characters. Share it with them privately."><input type="text" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Reset password</button></div>
      </form>
    </Modal>
  );
}
