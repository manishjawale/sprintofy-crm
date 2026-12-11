import React, { useState } from 'react';
import { useAuth, useFetch, useToast, useLists, withCurrent } from '../core.jsx';
import { post, put, del } from '../api.js';
import { BILLING, priceText } from '../lib.js';
import { Pill, Modal, Field, Select, Empty, Loading, ErrorNote, PageHead, ConfirmButton } from '../ui.jsx';
import { DAYS, perText } from './Delivery.jsx';

export default function Packages() {
  const L = useLists();
  const { can } = useAuth();
  const manage = can('packages.manage');
  const { data, error, loading, reload } = useFetch(manage ? '/packages?all=1' : '/packages');
  const [editing, setEditing] = useState(null);
  const rows = data || [];

  return (
    <>
      <PageHead title="Packages" sub={manage
        ? 'Your service catalogue. Each package is one-time, monthly, or monthly + one-time. Sales pick from these when creating a customer and can adjust the price per customer.'
        : 'The service catalogue you can offer customers.'}>
        {manage && <button className="btn red" onClick={() => setEditing({})}>+ New package</button>}
      </PageHead>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !rows.length ? (
        <Empty title="No packages yet" action={manage && <button className="btn red" onClick={() => setEditing({})}>+ New package</button>}>Add packages like "Business Website", "SEO Starter" or "Website + AMC".</Empty>
      ) : [...new Set([...L.service, ...rows.map((p) => p.service)])].map((s) => {
        const list = rows.filter((p) => p.service === s);
        if (!list.length) return null;
        return (
          <section key={s} className="sec">
            <p className="eyebrow">{s}</p>
            <div className="pg">
              {list.map((p) => (
                <article key={p.id} className={`pcard ${p.is_active ? '' : 'offc'}`} data-s={p.is_active ? '' : 'Completed'}>
                  <div className="dh"><b className="pn">{p.name}</b><Pill v={p.billing_type} label={BILLING[p.billing_type]} /></div>
                  <p className="price">{priceText(p)}</p>
                  {p.description && <p className="mut small" style={{ margin: 0 }}>{p.description}</p>}
                  {p.features && <ul className="feat">{p.features.split('\n').filter(Boolean).map((f, i) => <li key={i}>{f}</li>)}</ul>}
                  {p.deliverables.length > 0 && <p className="small" style={{ margin: 0 }}><b>Delivers:</b> {p.deliverables.map(perText).join(', ')}</p>}
                  <div className="acts">
                    <span className="mut small">{p.active_customers} active customer{p.active_customers === 1 ? '' : 's'}{p.is_active ? '' : ' · not offered'}</span>
                    <span className="sp" />
                    {manage && <button className="btn ghost sm" onClick={() => setEditing(p)}>Edit</button>}
                  </div>
                </article>
              ))}
            </div>
          </section>
        );
      })}
      {editing && <PackageForm pkg={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />}
    </>
  );
}

function PackageForm({ pkg, onClose, onDone }) {
  const L = useLists();
  const toast = useToast();
  const isNew = !pkg.id;
  const [v, setV] = useState({ name: '', service: L.service[0] || '', billing_type: 'one_time', one_time_price: '', monthly_price: '', description: '', features: '', is_active: true, deliverables: [], ...pkg });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  const submit = async (e) => {
    e.preventDefault();
    const body = { name: v.name, service: v.service, billing_type: v.billing_type, one_time_price: Number(v.one_time_price) || 0, monthly_price: Number(v.monthly_price) || 0, description: v.description, features: v.features, is_active: v.is_active, deliverables: v.deliverables };
    try { if (isNew) await post('/packages', body); else await put(`/packages/${pkg.id}`, body); toast(isNew ? 'Package created' : 'Package saved'); onDone(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title={isNew ? 'New package' : `Edit ${pkg.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Package name" required wide><input required value={v.name} onChange={set('name')} placeholder="e.g. SEO Starter" /></Field>
          <Field label="Service" required><Select required value={v.service} onChange={set('service')} options={withCurrent(L.service, v.service)} placeholder="Choose service" /></Field>
          <Field label="Billing" required><Select value={v.billing_type} onChange={set('billing_type')} options={Object.entries(BILLING)} placeholder={null} /></Field>
          {v.billing_type !== 'monthly' && <Field label="One-time price (₹)" required><input type="number" min="0" required value={v.one_time_price} onChange={set('one_time_price')} /></Field>}
          {v.billing_type !== 'one_time' && <Field label="Monthly price (₹)" required><input type="number" min="0" required value={v.monthly_price} onChange={set('monthly_price')} /></Field>}
          <Field label="Short description" wide><input value={v.description} onChange={set('description')} /></Field>
          <Field label="What's included" wide hint="One item per line"><textarea rows={5} value={v.features} onChange={set('features')} /></Field>
          <label className="check wide"><input type="checkbox" checked={v.is_active} onChange={set('is_active')} /> Offered to new customers</label>
        </div>
        <DeliveryLines value={v.deliverables} onChange={(deliverables) => setV({ ...v, deliverables })} />
        {!isNew && <p className="mut small">Changing prices here does not change what existing customers pay.</p>}
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts">
          {!isNew && pkg.active_customers === 0 && <ConfirmButton onConfirm={async () => { try { await del(`/packages/${pkg.id}`); toast('Package deleted'); onDone(); } catch (e2) { setErr(e2.message); } }} />}
          <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">{isNew ? 'Create package' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}

/** What the package promises per day, week or month. These become the delivery calendar. */
function DeliveryLines({ value, onChange }) {
  const set = (i, patch) => onChange(value.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  return (
    <div className="sec">
      <h3>Delivery schedule</h3>
      <p className="mut small">For example: 1 Reel per day, 3 Posts per week, 1 Report per month. Changes apply from the current day, week or month.</p>
      {value.map((d, i) => (
        <div key={d.id || `new${i}`} className="dline">
          <div className="row2">
            <input required maxLength={80} placeholder="e.g. Reel" value={d.title} onChange={(e) => set(i, { title: e.target.value })} aria-label="What is delivered" />
            <input type="number" min="1" max="50" required value={d.quantity} onChange={(e) => set(i, { quantity: e.target.value })} aria-label="How many" />
            <Select value={d.frequency} onChange={(frequency) => set(i, { frequency })} options={[['daily', 'per day'], ['weekly', 'per week'], ['monthly', 'per month']]} placeholder={null} aria-label="How often" />
            <button type="button" className="btn ghost sm" onClick={() => onChange(value.filter((_, n) => n !== i))}>Remove</button>
          </div>
          {d.frequency === 'daily' && (
            <div className="chips" role="group" aria-label="Working days">
              {DAYS.map((name, k) => (
                <button key={name} type="button" className={`chip ${d.weekdays.includes(k + 1) ? 'on' : ''}`} aria-pressed={d.weekdays.includes(k + 1)}
                  onClick={() => set(i, { weekdays: d.weekdays.includes(k + 1) ? d.weekdays.filter((x) => x !== k + 1) : [...d.weekdays, k + 1] })}>{name}</button>
              ))}
            </div>
          )}
        </div>
      ))}
      <button type="button" className="btn ghost sm" onClick={() => onChange([...value, { title: '', quantity: 1, frequency: 'daily', weekdays: [1, 2, 3, 4, 5, 6] }])}>+ Delivery line</button>
    </div>
  );
}
