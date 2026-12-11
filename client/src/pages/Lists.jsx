// Super admin: master lists used in dropdowns across the CRM.
import React, { useState } from 'react';
import { useToast, useLists } from '../core.jsx';
import { post, put, del } from '../api.js';
import { PageHead, ConfirmButton, Loading } from '../ui.jsx';
import { Toggle } from './Roles.jsx';

const TYPES = [
  ['service', 'Services', 'Used on packages, leads, deals and projects. Add a new service line any time.'],
  ['lead_source', 'Lead sources', 'Where enquiries come from.'],
  ['expense_category', 'Expense categories', 'Used on expenses and in the profit charts.'],
  ['payment_mode', 'Payment modes', 'For customer payments and expenses.'],
  ['industry', 'Industries', 'Customer industries.'],
  ['lost_reason', 'Lost reasons', 'Why a lead was lost.'],
];

export default function Lists() {
  const toast = useToast();
  const L = useLists();
  const [type, setType] = useState('service');
  const [adding, setAdding] = useState('');
  const [edit, setEdit] = useState({});
  const rows = L.rows[type] || [];
  const meta = TYPES.find((t) => t[0] === type);
  const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg); L.reload(); return true; } catch (e) { toast(e.message, 'bad'); return false; } };

  return (
    <>
      <PageHead title="Lists" sub="Everything you pick from a dropdown lives here. Renaming updates old records too; switching an item off hides it from new records but keeps history." />
      <div className="tools">
        <div className="seg wrap" role="tablist" aria-label="List">
          {TYPES.map(([k, l]) => <button key={k} role="tab" aria-selected={type === k} className={type === k ? 'on' : ''} onClick={() => { setType(k); setEdit({}); }}>{l}</button>)}
        </div>
      </div>
      <p className="mut">{meta[2]}</p>
      <form className="acts" onSubmit={(e) => { e.preventDefault(); if (!adding.trim()) return; act(() => post('/lookups', { type, value: adding.trim(), sort: (rows.length + 1) * 10 }), `${adding.trim()} added`).then((ok) => ok && setAdding('')); }}>
        <input value={adding} onChange={(e) => setAdding(e.target.value)} placeholder={`Add to ${meta[1].toLowerCase()}…`} aria-label="New item" style={{ maxWidth: 360 }} />
        <button className="btn red">Add</button>
      </form>
      {!L.rows.service.length ? <Loading /> : (
        <ul className="list sec lookups">
          {rows.map((r) => (
            <li key={r.id} className={r.is_active ? '' : 'off'}>
              {edit.id === r.id ? (
                <form className="acts" style={{ flex: 1 }} onSubmit={(e) => { e.preventDefault(); act(() => put(`/lookups/${r.id}`, { value: edit.value.trim() }), 'Renamed').then((ok) => ok && setEdit({})); }}>
                  <input autoFocus value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} aria-label="Name" style={{ maxWidth: 360 }} />
                  <button className="btn sm red">Save</button><button type="button" className="btn sm ghost" onClick={() => setEdit({})}>Cancel</button>
                </form>
              ) : (
                <>
                  <span><b>{r.value}</b>{!r.is_active && <small>Switched off</small>}</span>
                  <span className="acts">
                    <Toggle label={r.is_active ? 'On' : 'Off'} on={r.is_active} onChange={(on) => act(() => put(`/lookups/${r.id}`, { is_active: on }), on ? 'Switched on' : 'Switched off')} />
                    <button className="btn ghost sm" onClick={() => setEdit({ id: r.id, value: r.value })}>Rename</button>
                    <ConfirmButton className="btn ghost sm danger" onConfirm={() => act(() => del(`/lookups/${r.id}`), 'Deleted')} />
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
