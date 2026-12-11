// Super admin: create roles and switch permissions on/off; adjust access for one person.
import React, { useEffect, useMemo, useState } from 'react';
import { useAuth, useFetch, useToast } from '../core.jsx';
import { post, put, del } from '../api.js';
import { Modal, Field, Loading, ErrorNote, PageHead, ConfirmButton, Pill } from '../ui.jsx';

export function Toggle({ on, onChange, disabled, label, hint }) {
  return (
    <label className={`tgl ${disabled ? 'dis' : ''}`}>
      <span className="tgl-text">{label}{hint && <small>{hint}</small>}</span>
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="tgl-ui" aria-hidden="true" />
    </label>
  );
}

export default function Roles() {
  const toast = useToast();
  const { data, error, reload } = useFetch('/roles');
  const [sel, setSel] = useState(null);
  const [draft, setDraft] = useState(null);
  const [creating, setCreating] = useState(false);
  const roles = data?.roles || [];
  const role = roles.find((r) => r.key === sel) || roles[1] || roles[0];

  useEffect(() => { if (role) setDraft({ name: role.name, description: role.description, permissions: [...role.permissions] }); }, [role?.key, data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data || !role || !draft) return <Loading />;

  const dirty = draft.name !== role.name || draft.description !== role.description || [...draft.permissions].sort().join() !== [...role.permissions].sort().join();
  const has = (k) => draft.permissions.includes(k) || draft.permissions.includes('*');
  const flip = (k, on) => setDraft({ ...draft, permissions: on ? [...draft.permissions, k] : draft.permissions.filter((p) => p !== k) });
  const flipGroup = (items, on) => {
    const keys = items.map((i) => i.key);
    setDraft({ ...draft, permissions: on ? [...new Set([...draft.permissions, ...keys])] : draft.permissions.filter((p) => !keys.includes(p)) });
  };
  const save = async () => {
    try {
      const body = { name: draft.name, description: draft.description };
      if (!role.locked) body.permissions = draft.permissions;
      await put(`/roles/${role.key}`, body); toast(`${draft.name} saved — applies to everyone with this role straight away`); reload();
    } catch (e) { toast(e.message, 'bad'); }
  };

  return (
    <>
      <PageHead title="Roles & access" sub="Switch features on or off for each role. Changes apply immediately — nobody needs to sign out. To adjust one person, use People → Access.">
        <button className="btn red" onClick={() => setCreating(true)}>+ New role</button>
      </PageHead>
      <div className="rolewrap">
        <nav className="rolelist" aria-label="Roles">
          {roles.map((r) => (
            <button key={r.key} className={r.key === role.key ? 'on' : ''} onClick={() => setSel(r.key)}>
              <b>{r.name}</b><small>{r.user_count} {r.user_count === 1 ? 'person' : 'people'}{r.locked ? ' · fixed' : ''}</small>
            </button>
          ))}
        </nav>
        <section className="roleedit">
          <div className="g2 form">
            <Field label="Role name"><input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
            <Field label="Description"><input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
          </div>
          {role.locked && <p className="note">{role.key === 'admin' ? 'The super admin always has every permission.' : 'Customers only ever see their own portal.'}</p>}
          {!role.locked && data.catalogue.map((g) => {
            const allOn = g.items.every((i) => has(i.key));
            return (
              <div key={g.group} className="pgroup">
                <div className="dh"><h3>{g.group}</h3><button type="button" className="btn ghost sm" onClick={() => flipGroup(g.items, !allOn)}>{allOn ? 'Turn all off' : 'Turn all on'}</button></div>
                {g.items.map((i) => <Toggle key={i.key} label={i.label} hint={i.key} on={has(i.key)} onChange={(on) => flip(i.key, on)} />)}
              </div>
            );
          })}
          <div className="acts sticky-save">
            {!role.is_system && <ConfirmButton onConfirm={async () => { try { await del(`/roles/${role.key}`); toast('Role deleted'); setSel(null); reload(); } catch (e) { toast(e.message, 'bad'); } }}>Delete role</ConfirmButton>}
            <span className="sp" />
            {dirty && <button className="btn ghost" onClick={() => setDraft({ name: role.name, description: role.description, permissions: [...role.permissions] })}>Undo</button>}
            <button className="btn red" disabled={!dirty} onClick={save}>Save {role.name}</button>
          </div>
        </section>
      </div>
      {creating && <NewRole roles={roles} onClose={() => setCreating(false)} onDone={(key) => { setCreating(false); reload(); setSel(key); }} />}
    </>
  );
}

function NewRole({ roles, onClose, onDone }) {
  const toast = useToast();
  const [v, setV] = useState({ name: '', description: '', copy: 'operations' });
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    const base = roles.find((r) => r.key === v.copy);
    try {
      const r = await post('/roles', { name: v.name, description: v.description, permissions: base && !base.locked ? base.permissions : [] });
      toast('Role created — now switch on what it needs'); onDone(r.key);
    } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title="New role" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Role name" required><input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. SEO Executive, Accounts, Team Lead" /></Field>
          <Field label="Start from"><select value={v.copy} onChange={(e) => setV({ ...v, copy: e.target.value })}>
            <option value="">Nothing switched on</option>
            {roles.filter((r) => !r.locked).map((r) => <option key={r.key} value={r.key}>Copy of {r.name}</option>)}
          </select></Field>
          <Field label="Description" wide><input value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Create role</button></div>
      </form>
    </Modal>
  );
}

/** Per-person access: start from the role, then switch individual permissions on or off. */
export function PersonAccess({ person, onClose, onDone }) {
  const toast = useToast();
  const { data } = useFetch('/roles');
  const role = data?.roles.find((r) => r.key === person.role);
  const base = useMemo(() => new Set(role?.permissions || []), [role]);
  const [extra, setExtra] = useState(person.extra_permissions || []);
  const [revoked, setRevoked] = useState(person.revoked_permissions || []);
  if (!data || !role) return <Modal title={`Access — ${person.name}`} onClose={onClose}><Loading /></Modal>;
  const effective = (k) => (base.has(k) && !revoked.includes(k)) || extra.includes(k);
  const flip = (k, on) => {
    if (base.has(k)) { setRevoked(on ? revoked.filter((x) => x !== k) : [...revoked, k]); setExtra(extra.filter((x) => x !== k)); }
    else { setExtra(on ? [...extra, k] : extra.filter((x) => x !== k)); setRevoked(revoked.filter((x) => x !== k)); }
  };
  const save = async () => {
    try { await put(`/users/${person.id}`, { extra_permissions: extra, revoked_permissions: revoked }); toast(`Access updated for ${person.name}`); onDone(); } catch (e) { toast(e.message, 'bad'); }
  };
  const changes = extra.length + revoked.length;
  return (
    <Modal title={`Access — ${person.name}`} onClose={onClose} wide>
      <p className="mut">Role: <Pill v={person.role} label={role.name} />. Switches marked <b>changed</b> differ from the role. {changes ? `${changes} change${changes > 1 ? 's' : ''}.` : 'Same as the role.'}</p>
      {role.locked ? <p className="note">This role's access is fixed.</p> : data.catalogue.map((g) => (
        <div key={g.group} className="pgroup">
          <h3>{g.group}</h3>
          {g.items.map((i) => {
            const changed = extra.includes(i.key) || revoked.includes(i.key);
            return <Toggle key={i.key} label={<>{i.label}{changed && <span className="chg"> changed</span>}</>} on={effective(i.key)} onChange={(on) => flip(i.key, on)} />;
          })}
        </div>
      ))}
      <div className="acts sticky-save">
        {changes > 0 && <button className="btn ghost" onClick={() => { setExtra([]); setRevoked([]); }}>Reset to role</button>}
        <span className="sp" /><button className="btn ghost" onClick={onClose}>Cancel</button>
        {!role.locked && <button className="btn red" onClick={save}>Save access</button>}
      </div>
    </Modal>
  );
}
