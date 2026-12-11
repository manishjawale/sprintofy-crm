import React, { useState } from 'react';
import { useAuth, useToast } from '../core.jsx';
import { post } from '../api.js';
import { Field, PageHead, Pill } from '../ui.jsx';

const PERM_TEXT = {
  'dashboard.view': 'See the company dashboard',
  'deals.create': 'Add deals',
  'deals.view.all': 'See every deal', 'deals.view.own': 'See your own deals',
  'deals.edit.all': 'Edit any deal', 'deals.edit.own': 'Edit your own deals',
  'deals.delete': 'Delete deals', 'deals.reassign': 'Assign deals to other people',
  'performance.view.own': 'See your own performance', 'performance.view.all': 'See everyone’s performance', 'targets.set': 'Set sales targets',
  'projects.view': 'See projects', 'projects.manage': 'Create and edit projects',
  'tasks.view.all': 'See all tasks', 'tasks.view.assigned': 'See tasks assigned to you or your teams',
  'tasks.manage': 'Create and assign tasks', 'tasks.update.status': 'Update the status of your tasks',
  'teams.view.all': 'See all teams', 'teams.view.own': 'See your teams', 'teams.manage': 'Create and edit teams',
  'users.view': 'See the people list', '*': 'Full access, including people, roles, packages and company settings',
  'leads.create': 'Add leads', 'leads.view.all': 'See every lead', 'leads.view.own': 'See leads assigned to you',
  'leads.edit.all': 'Edit any lead', 'leads.edit.own': 'Edit your leads', 'leads.delete': 'Delete leads', 'leads.assign': 'Assign leads to people',
  'customers.create': 'Create customers', 'customers.view.all': 'See every customer', 'customers.view.own': 'See customers you manage',
  'customers.edit.all': 'Edit any customer', 'customers.edit.own': 'Edit customers you manage', 'customers.portal': 'Give customers portal logins',
  'customers.assign': 'Change account managers', 'packages.view': 'See packages and prices', 'subscriptions.manage': 'Choose packages for customers',
  'invoices.view': 'See invoices', 'invoices.manage': 'Create invoices and record payments',
  'portal.view': 'See your projects, shared tasks, services and invoices',
};

export default function Account() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const [v, setV] = useState({ current_password: '', new_password: '', confirm: '' });
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (v.new_password !== v.confirm) { setErr('The new passwords do not match.'); return; }
    try { await post('/auth/password', { current_password: v.current_password, new_password: v.new_password }); setV({ current_password: '', new_password: '', confirm: '' }); setErr(''); toast('Password changed'); }
    catch (e2) { setErr(e2.message); }
  };
  return (
    <>
      <PageHead title="Account" sub={`${user.name} · ${user.email} · sign-ins last 7 days`}>
        <button className="btn ghost danger" onClick={async () => { try { await post('/auth/logout-all'); } catch (e) { toast(e.message, 'bad'); return; } logout(); }}>Sign out of all devices</button>
      </PageHead>
      <div className="grid">
        <div className="panel">
          <h3>{user.role === 'customer' ? 'Your portal' : 'Your access'} <Pill v={user.role} label={user.role_label} /></h3>
          <ul className="list">{user.permissions.map((p) => <li key={p}>{PERM_TEXT[p] || p}</li>)}</ul>
        </div>
        <form className="panel form" onSubmit={submit}>
          <h3>Change password</h3>
          <Field label="Current password"><input type="password" required autoComplete="current-password" value={v.current_password} onChange={(e) => setV({ ...v, current_password: e.target.value })} /></Field>
          <Field label="New password" hint="At least 8 characters, with letters and numbers"><input type="password" required minLength={8} autoComplete="new-password" value={v.new_password} onChange={(e) => setV({ ...v, new_password: e.target.value })} /></Field>
          <Field label="Confirm new password"><input type="password" required autoComplete="new-password" value={v.confirm} onChange={(e) => setV({ ...v, confirm: e.target.value })} /></Field>
          {err && <div className="err" role="alert">{err}</div>}
          <div className="acts"><button className="btn red">Change password</button></div>
        </form>
      </div>
    </>
  );
}

/** Shown instead of the app when someone signs in with a temporary password. */
export function ForcePasswordChange() {
  const { user, refresh, logout } = useAuth();
  const [v, setV] = useState({ current_password: '', new_password: '', confirm: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (v.new_password !== v.confirm) { setErr('The new passwords do not match.'); return; }
    setBusy(true); setErr('');
    try { await post('/auth/password', { current_password: v.current_password, new_password: v.new_password }); await refresh(); }
    catch (e2) { setErr(e2.message); setBusy(false); }
  };
  return (
    <div className="login">
      <form className="lbox" onSubmit={submit}>
        <div className="brand"><span className="tab">CRM</span><span>Sprintofy</span></div>
        <h1>Choose your password</h1>
        <p className="mut">Hi {user.name.split(' ')[0]}, you signed in with a temporary password. Set your own to continue.</p>
        <Field label="Temporary password"><input type="password" required autoComplete="current-password" value={v.current_password} onChange={(e) => setV({ ...v, current_password: e.target.value })} /></Field>
        <Field label="New password" hint="At least 8 characters, with letters and numbers"><input type="password" required minLength={8} autoComplete="new-password" value={v.new_password} onChange={(e) => setV({ ...v, new_password: e.target.value })} /></Field>
        <Field label="Confirm new password"><input type="password" required autoComplete="new-password" value={v.confirm} onChange={(e) => setV({ ...v, confirm: e.target.value })} /></Field>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn red" disabled={busy}>{busy ? 'Saving…' : 'Save and continue'}</button>
        <button type="button" className="btn ghost" onClick={logout}>Sign out</button>
      </form>
    </div>
  );
}
