import React, { useMemo, useState } from 'react';
import { useAuth, useFetch, useToast, Link, navigate, useLists, withCurrent } from '../core.jsx';
import { post, put, del, qs, get } from '../api.js';
import { BILLING, SUB_STATUSES, ACTIVITY_KINDS, inr, inrShort, priceText, fmtDateTime, todayISO } from '../lib.js';
import { Pill, Due, Modal, Field, Select, Empty, Loading, ErrorNote, PageHead, ConfirmButton } from '../ui.jsx';
import { PlanForm } from './Delivery.jsx';
import { ProjectForm } from './Projects.jsx';
import { InvoiceForm } from './Invoices.jsx';
import { QuoteStrip } from './Quotes.jsx';

export default function Customers({ params }) {
  if (params.id) return <CustomerPage id={params.id} />;
  return <CustomerList />;
}

function CustomerList() {
  const L = useLists();
  const { can } = useAuth();
  const [f, setF] = useState({ q: '', status: 'Active', service: '', account_manager_id: '' });
  const [adding, setAdding] = useState(false);
  const { data, error, loading, reload } = useFetch(`/customers${qs(f)}`);
  const people = useFetch(can('users.view', 'users.manage') ? '/users' : null).data || [];
  const rows = data || [];
  const money = rows.length && 'mrr' in rows[0];
  const mrr = rows.reduce((s, c) => s + (c.mrr || 0), 0);

  return (
    <>
      <PageHead title={can('customers.view.all') ? 'Customers' : 'My customers'}
        sub={`${rows.length} customer${rows.length === 1 ? '' : 's'}${money ? ` · ${inrShort(mrr)} monthly recurring` : ''}.`}>
        {can('customers.create') && <button className="btn red" onClick={() => setAdding(true)}>+ New customer</button>}
      </PageHead>
      <div className="tools">
        <input type="search" placeholder="Search name, contact, phone, city…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search customers" />
        <Select value={f.status} onChange={(v) => setF({ ...f, status: v })} options={['Active', 'Inactive']} placeholder="All customers" aria-label="Status" />
        <Select value={f.service} onChange={(v) => setF({ ...f, service: v })} options={L.service} placeholder="Any service" aria-label="Service" />
        {people.length > 0 && <Select value={f.account_manager_id} onChange={(v) => setF({ ...f, account_manager_id: v })} options={people.filter((p) => p.is_active).map((p) => [p.id, p.name])} placeholder="Any account manager" aria-label="Account manager" />}
      </div>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !rows.length ? (
        <Empty title="No customers yet" action={can('customers.create') && <button className="btn red" onClick={() => setAdding(true)}>+ New customer</button>}>
          Create a customer and choose their packages — one-time, monthly or both.
        </Empty>
      ) : (
        <table className="stack">
          <thead><tr><th>Customer</th><th>Packages</th>{money && <th className="num">Monthly</th>}{money && <th className="num">Outstanding</th>}<th className="num">Open projects</th><th>Account manager</th><th>Portal</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className={c.status === 'Active' ? '' : 'off'}>
                <td data-l="Customer"><Link className="lnk" to={`/customers/${c.id}`}>{c.name}</Link><small>{[c.contact_name, c.phone, c.city].filter(Boolean).join(' · ')}</small></td>
                <td data-l="Packages">{c.packages.length ? c.packages.map((p) => p.name).join(', ') : <span className="mut">None</span>}</td>
                {money && <td data-l="Monthly" className="num">{c.mrr ? inr(c.mrr) : '—'}</td>}
                {money && <td data-l="Outstanding" className="num">{c.outstanding > 0 ? <b className="red">{inr(c.outstanding)}</b> : '—'}</td>}
                <td data-l="Open projects" className="num">{c.open_projects}</td>
                <td data-l="Account manager">{c.account_manager_name || '—'}</td>
                <td data-l="Portal">{c.portal_users ? 'Yes' : <span className="mut">No</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {adding && <CustomerForm customer={{}} onClose={() => setAdding(false)} onSaved={(c) => { setAdding(false); navigate(`/customers/${c.id}`); }} />}
    </>
  );
}

/** Pick one or more catalogue packages, with editable prices and start dates. */
export function PackagePicker({ packages, value, onChange }) {
  const L = useLists();
  const byService = [...new Set([...L.service, ...packages.map((p) => p.service)])].map((s) => [s, packages.filter((p) => p.service === s)]).filter(([, l]) => l.length);
  const sel = (id) => value.find((x) => x.package_id === id);
  const toggle = (p) => onChange(sel(p.id) ? value.filter((x) => x.package_id !== p.id)
    : [...value, { package_id: p.id, one_time_price: p.one_time_price, monthly_price: p.monthly_price, start_date: todayISO() }]);
  const upd = (id, k, v) => onChange(value.map((x) => (x.package_id === id ? { ...x, [k]: v } : x)));
  const chosen = value.map((x) => ({ ...x, pkg: packages.find((p) => p.id === x.package_id) })).filter((x) => x.pkg);
  const oneTime = chosen.reduce((s, x) => s + (x.pkg.billing_type !== 'monthly' ? Number(x.one_time_price) || 0 : 0), 0);
  const monthly = chosen.reduce((s, x) => s + (x.pkg.billing_type !== 'one_time' ? Number(x.monthly_price) || 0 : 0), 0);

  if (!packages.length) return <p className="none">No packages are set up yet. The super admin adds them under Packages.</p>;
  return (
    <div className="pkpick">
      {byService.map(([service, list]) => (
        <div key={service}>
          <p className="eyebrow sm">{service}</p>
          {list.map((p) => {
            const s = sel(p.id);
            return (
              <div key={p.id} className={`pkrow ${s ? 'on' : ''}`}>
                <label className="check"><input type="checkbox" checked={!!s} onChange={() => toggle(p)} />
                  <span><b>{p.name}</b> <Pill v={p.billing_type} label={BILLING[p.billing_type]} /><small className="mut"> {priceText(p)}</small></span></label>
                {s && (
                  <div className="pkfields">
                    {p.billing_type !== 'monthly' && <label className="fld"><span>One-time (₹)</span><input type="number" min="0" value={s.one_time_price} onChange={(e) => upd(p.id, 'one_time_price', e.target.value)} /></label>}
                    {p.billing_type !== 'one_time' && <label className="fld"><span>Monthly (₹)</span><input type="number" min="0" value={s.monthly_price} onChange={(e) => upd(p.id, 'monthly_price', e.target.value)} /></label>}
                    <label className="fld"><span>Start date</span><input type="date" value={s.start_date} onChange={(e) => upd(p.id, 'start_date', e.target.value)} /></label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <div className="pktotal" aria-live="polite">
        <span>{chosen.length} package{chosen.length === 1 ? '' : 's'}</span>
        <span>One-time: <b>{inr(oneTime)}</b></span>
        <span>Monthly: <b>{inr(monthly)}</b></span>
        <span className="mut">+ GST on invoices</span>
      </div>
    </div>
  );
}

const subPayload = (list) => list.map((x) => ({ package_id: x.package_id, one_time_price: Number(x.one_time_price) || 0, monthly_price: Number(x.monthly_price) || 0, start_date: x.start_date || todayISO() }));
const suggestPassword = () => `Sp-${Math.random().toString(36).slice(2, 6)}${Math.floor(1000 + Math.random() * 9000)}`;

export function CustomerForm({ customer, onClose, onSaved }) {
  const L = useLists();
  const { can, user } = useAuth();
  const toast = useToast();
  const isNew = !customer.id;
  const [v, setV] = useState({ name: '', contact_name: '', email: '', phone: '', alt_phone: '', website: '', industry: '', gstin: '', address: '', city: '', state: '', status: 'Active', account_manager_id: user.id, notes: '', ...customer });
  const [subs, setSubs] = useState([]);
  const [portal, setPortal] = useState({ on: false, name: customer.contact_name || '', email: customer.email || '', password: suggestPassword() });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null); // shows portal login details once
  const packages = useFetch(isNew && can('subscriptions.manage') ? '/packages' : null).data || [];
  const people = useFetch(can('customers.assign') ? '/users' : null).data || [];
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const body = {
      name: v.name, contact_name: v.contact_name, email: v.email, phone: v.phone, alt_phone: v.alt_phone, website: v.website, industry: v.industry,
      gstin: v.gstin, address: v.address, city: v.city, state: v.state, notes: v.notes,
    };
    if (!isNew) body.status = v.status;
    if (can('customers.assign')) body.account_manager_id = Number(v.account_manager_id) || null;
    if (isNew) {
      body.packages = subPayload(subs);
      if (customer.lead_id) body.lead_id = customer.lead_id;
      if (customer.deal_id) body.deal_id = customer.deal_id;
      if (portal.on) body.portal = { name: portal.name || v.contact_name, email: portal.email, password: portal.password };
    }
    try {
      const saved = isNew ? await post('/customers', body) : await put(`/customers/${customer.id}`, body);
      toast(isNew ? `${saved.name} created` : 'Customer saved');
      if (isNew && portal.on) { setCreated(saved); setBusy(false); return; }
      onSaved(saved);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  };

  if (created) {
    const text = `Your Sprintofy client portal\nLink: ${window.location.origin}\nEmail: ${portal.email.trim().toLowerCase()}\nPassword: ${portal.password}`;
    return (
      <Modal title="Portal login created" onClose={() => onSaved(created)}>
        <p>Share these details with {created.contact_name || created.name}. The password is shown only now.</p>
        <pre className="cred">{text}</pre>
        <div className="acts"><button type="button" className="btn ghost" onClick={() => navigator.clipboard?.writeText(text).then(() => toast('Copied'), () => toast('Copy failed — select the text instead', 'bad'))}>Copy</button>
          <span className="sp" /><button type="button" className="btn red" onClick={() => onSaved(created)}>Done</button></div>
      </Modal>
    );
  }

  return (
    <Modal title={isNew ? 'New customer' : `Edit ${customer.name}`} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Customer / company name" required><input required value={v.name} onChange={set('name')} /></Field>
          <Field label="Contact person"><input value={v.contact_name} onChange={set('contact_name')} /></Field>
          <Field label="Phone / WhatsApp"><input type="tel" value={v.phone} onChange={set('phone')} /></Field>
          <Field label="Email"><input type="email" value={v.email} onChange={set('email')} /></Field>
          <Field label="Alternate phone"><input type="tel" value={v.alt_phone} onChange={set('alt_phone')} /></Field>
          <Field label="Website"><input value={v.website} onChange={set('website')} placeholder="example.com" /></Field>
          <Field label="Industry"><Select value={v.industry} onChange={set('industry')} options={withCurrent(L.industry, v.industry)} /></Field>
          <Field label="GSTIN" hint="For GST invoices"><input value={v.gstin} onChange={set('gstin')} maxLength={15} /></Field>
          <Field label="City"><input value={v.city} onChange={set('city')} /></Field>
          <Field label="State"><input value={v.state} onChange={set('state')} /></Field>
          <Field label="Billing address" wide><textarea rows={2} value={v.address} onChange={set('address')} /></Field>
          {can('customers.assign') && <Field label="Account manager"><Select value={v.account_manager_id} onChange={set('account_manager_id')} options={people.filter((p) => p.is_active).map((p) => [p.id, p.name])} /></Field>}
          {!isNew && <Field label="Status"><Select value={v.status} onChange={set('status')} options={['Active', 'Inactive']} placeholder={null} /></Field>}
          <Field label="Notes" wide><textarea rows={2} value={v.notes} onChange={set('notes')} /></Field>
        </div>

        {isNew && can('subscriptions.manage') && (
          <div className="sec">
            <h3>Packages</h3>
            <p className="mut small">Tick one or more. Prices can be adjusted for this customer.</p>
            <PackagePicker packages={packages} value={subs} onChange={setSubs} />
          </div>
        )}

        {isNew && can('customers.portal') && (
          <div className="sec">
            <label className="check"><input type="checkbox" checked={portal.on} onChange={(e) => setPortal({ ...portal, on: e.target.checked, email: portal.email || v.email, name: portal.name || v.contact_name })} /> Give the customer a portal login to track their work and invoices</label>
            {portal.on && (
              <div className="g2">
                <Field label="Name"><input value={portal.name} onChange={(e) => setPortal({ ...portal, name: e.target.value })} /></Field>
                <Field label="Login email" required><input type="email" required value={portal.email} onChange={(e) => setPortal({ ...portal, email: e.target.value })} /></Field>
                <Field label="Password" required hint="Share it with the customer privately. They can change it after signing in."><input required minLength={8} value={portal.password} onChange={(e) => setPortal({ ...portal, password: e.target.value })} /></Field>
              </div>
            )}
          </div>
        )}
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn red" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Create customer' : 'Save changes'}</button></div>
      </form>
    </Modal>
  );
}

function CustomerPage({ id }) {
  const { can } = useAuth();
  const toast = useToast();
  const { data: c, error, reload } = useFetch(`/customers/${id}`);
  const [modal, setModal] = useState(null);
  const [note, setNote] = useState({ kind: 'Call', body: '' });
  const showMoney = c && c.subscriptions.length > 0 && 'monthly_price' in c.subscriptions[0];
  const totals = useMemo(() => {
    if (!c || !showMoney) return null;
    const act = c.subscriptions.filter((s) => s.status === 'Active');
    return { monthly: act.reduce((s, x) => s + x.monthly_price, 0), oneTime: c.subscriptions.filter((s) => s.status !== 'Cancelled').reduce((s, x) => s + x.one_time_price, 0) };
  }, [c, showMoney]);

  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!c) return <Loading />;
  const done = () => { setModal(null); reload(); };

  const addNote = async (e) => {
    e.preventDefault();
    if (!note.body.trim()) return;
    try { await post(`/customers/${id}/activities`, note); setNote({ ...note, body: '' }); reload(); } catch (err) { toast(err.message, 'bad'); }
  };
  const openProject = async () => {
    const [teams, people] = await Promise.all([get('/teams').catch(() => []), get('/users').catch(() => [])]);
    setModal({ kind: 'project', teams, people });
  };

  return (
    <>
      <Link className="back" to="/customers">← Customers</Link>
      <PageHead title={c.name} sub={[c.contact_name, c.phone, c.email, c.city].filter(Boolean).join(' · ')}>
        <Pill v={c.status} />
        {c.can_edit && <button className="btn ghost" onClick={() => setModal({ kind: 'edit' })}>Edit</button>}
        {c.can_edit && can('subscriptions.manage') && <button className="btn red" onClick={() => setModal({ kind: 'addpkg' })}>+ Add package</button>}
        {can('projects.manage') && <button className="btn ghost" onClick={openProject}>+ Project</button>}
        {can('invoices.manage') && <button className="btn ghost" onClick={() => setModal({ kind: 'invoice' })}>+ Invoice</button>}
      </PageHead>

      {totals && (
        <div className="kpis">
          <div className="kpi"><span className="l">Monthly recurring</span><b>{inr(totals.monthly)}</b><span>+ GST, active packages</span></div>
          <div className="kpi"><span className="l">One-time value</span><b>{inr(totals.oneTime)}</b><span>all packages</span></div>
          {'outstanding' in c && <div className="kpi"><span className="l">Outstanding</span><b className={c.outstanding > 0 ? 'red' : ''}>{inr(c.outstanding)}</b><span>unpaid invoices</span></div>}
          <div className="kpi"><span className="l">Open projects</span><b>{c.open_projects}</b><span>{c.projects.length} total</span></div>
        </div>
      )}

      <div className="grid">
        <div className="panel">
          <h3>Details</h3>
          <dl className="meta">
            <dt>Account manager</dt><dd>{c.account_manager_name || '—'}</dd>
            {c.industry && <><dt>Industry</dt><dd>{c.industry}</dd></>}
            {c.website && <><dt>Website</dt><dd>{c.website}</dd></>}
            {c.alt_phone && <><dt>Alt. phone</dt><dd>{c.alt_phone}</dd></>}
            {c.gstin && <><dt>GSTIN</dt><dd>{c.gstin}</dd></>}
            {(c.address || c.state) && <><dt>Address</dt><dd className="prewrap">{[c.address, c.city, c.state].filter(Boolean).join(', ')}</dd></>}
            <dt>Customer since</dt><dd>{fmtDateTime(c.created_at)}</dd>
          </dl>
          {c.notes && <p className="prewrap small">{c.notes}</p>}
        </div>
        {c.portal_users && (
          <div className="panel">
            <h3>Customer portal <button className="btn ghost sm" onClick={() => setModal({ kind: 'portal' })}>+ Login</button></h3>
            {c.portal_users.length ? (
              <ul className="list">
                {c.portal_users.map((u) => (
                  <li key={u.id}><span>{u.name}<small>{u.email}{u.is_active ? '' : ' · disabled'}</small></span>
                    <span className="acts">
                      <button className="btn ghost sm" onClick={() => setModal({ kind: 'portalpw', u })}>Reset password</button>
                      <button className="btn ghost sm" onClick={async () => { await put(`/customers/${id}/portal-users/${u.id}`, { is_active: !u.is_active }); toast(u.is_active ? 'Login disabled' : 'Login enabled'); reload(); }}>{u.is_active ? 'Disable' : 'Enable'}</button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="none">No login yet. Give the customer access to see their projects, shared tasks and invoices.</p>}
          </div>
        )}
      </div>

      <div className="sec">
        <h3>Packages</h3>
        {!c.subscriptions.length ? <p className="none">No packages yet.</p> : (
          <table className="stack">
            <thead><tr><th>Package</th><th>Billing</th>{showMoney && <th className="num">One-time</th>}{showMoney && <th className="num">Monthly</th>}<th>Started</th><th>Status</th><th /></tr></thead>
            <tbody>
              {c.subscriptions.map((s) => (
                <tr key={s.id} className={['Cancelled', 'Completed'].includes(s.status) ? 'off' : ''}>
                  <td data-l="Package"><b>{s.name}</b><small>{s.service}{s.notes ? ` · ${s.notes}` : ''}</small></td>
                  <td data-l="Billing"><Pill v={s.billing_type} label={BILLING[s.billing_type]} /></td>
                  {showMoney && <td data-l="One-time" className="num">{s.billing_type === 'monthly' ? '—' : inr(s.one_time_price)}</td>}
                  {showMoney && <td data-l="Monthly" className="num">{s.billing_type === 'one_time' ? '—' : inr(s.monthly_price)}</td>}
                  <td data-l="Started"><Due date={s.start_date} done />{s.end_date && <small>until <Due date={s.end_date} done /></small>}</td>
                  <td data-l="Status"><Pill v={s.status} /></td>
                  <td className="ra">
                    {can('delivery.plan') && s.status === 'Active' && <button className="btn ghost sm" onClick={() => setModal({ kind: 'plan', s })}>Delivery</button>}{' '}
                    {c.can_edit && can('subscriptions.manage') && <button className="btn ghost sm" onClick={() => setModal({ kind: 'sub', s })}>Edit</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modal?.kind === 'plan' && <PlanForm sub={modal.s} onClose={() => setModal(null)} onSaved={done} />}

      <div className="grid sec">
        <div className="panel">
          <h3>Projects</h3>
          {c.projects.length ? (
            <ul className="list">{c.projects.map((p) => <li key={p.id}><span>{p.name}<small>{p.service} · {p.manager_name || 'No manager'} · {p.progress}%</small></span><Pill v={p.status} /></li>)}</ul>
          ) : <p className="none">No projects yet.</p>}
        </div>
        <QuoteStrip className="panel" filter={{ customer_id: c.id }} create={c.can_edit ? { customer_id: c.id } : null} />
        {c.invoices && (
          <div className="panel">
            <h3>Invoices <Link to={`/invoices?customer_id=${c.id}`}>All</Link></h3>
            {c.invoices.length ? (
              <ul className="list">{c.invoices.slice(0, 8).map((i) => (
                <li key={i.id}><span><Link className="lnk" to={`/invoices/${i.id}`}>{i.number}</Link><small>{fmtDateTime(i.issue_date).split(',')[0]}</small></span>
                  <span className="acts"><Pill v={i.status} /><b>{inr(i.total)}</b></span></li>))}</ul>
            ) : <p className="none">No invoices yet.</p>}
          </div>
        )}
        {c.deals && c.deals.length > 0 && (
          <div className="panel">
            <h3>Deals</h3>
            <ul className="list">{c.deals.map((d) => <li key={d.id}><span>{d.title}<small>{d.owner_name}</small></span><span className="acts"><Pill v={d.stage} /><b>{inrShort(d.value)}</b></span></li>)}</ul>
          </div>
        )}
      </div>

      <div className="sec">
        <h3>Notes &amp; activity</h3>
        <form className="logf" onSubmit={addNote}>
          <Select value={note.kind} onChange={(k) => setNote({ ...note, kind: k })} options={ACTIVITY_KINDS} placeholder={null} aria-label="Type" />
          <textarea rows={2} placeholder="Call notes, meeting summary, requests…" value={note.body} onChange={(e) => setNote({ ...note, body: e.target.value })} aria-label="Note" />
          <button className="btn sm">Save note</button>
        </form>
        <ul className="tl">{c.activity.map((a) => <li key={a.id}><time>{fmtDateTime(a.created_at)}</time><div><Pill v={a.kind} /> <span className="mut">{a.user_name}</span><p className="prewrap">{a.body}</p></div></li>)}</ul>
      </div>

      {c.can_edit && can('customers.delete') && !c.invoices?.length && (
        <div className="sec"><ConfirmButton onConfirm={async () => { await del(`/customers/${id}`); toast('Customer deleted'); navigate('/customers'); }}>Delete customer</ConfirmButton></div>
      )}

      {modal?.kind === 'edit' && <CustomerForm customer={c} onClose={() => setModal(null)} onSaved={done} />}
      {modal?.kind === 'addpkg' && <AddPackages customerId={id} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'sub' && <EditSubscription customerId={id} sub={modal.s} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'portal' && <PortalLogin customer={c} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === 'portalpw' && <PortalPassword customerId={id} u={modal.u} onClose={() => setModal(null)} />}
      {modal?.kind === 'project' && <ProjectForm project={{ name: '', customer_id: c.id, client_name: c.name }} teams={modal.teams} people={modal.people} onClose={() => setModal(null)} onSaved={done} />}
      {modal?.kind === 'invoice' && <InvoiceForm invoice={{ customer_id: c.id }} onClose={() => setModal(null)} onSaved={(inv) => navigate(`/invoices/${inv.id}`)} />}
    </>
  );
}

function AddPackages({ customerId, onClose, onDone }) {
  const toast = useToast();
  const packages = useFetch('/packages').data;
  const [subs, setSubs] = useState([]);
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!subs.length) { setErr('Tick at least one package.'); return; }
    try { await post(`/customers/${customerId}/packages`, { packages: subPayload(subs) }); toast('Package added'); onDone(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title="Add packages" onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        {!packages ? <Loading /> : <PackagePicker packages={packages} value={subs} onChange={setSubs} />}
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Add</button></div>
      </form>
    </Modal>
  );
}

function EditSubscription({ customerId, sub, onClose, onDone }) {
  const toast = useToast();
  const [v, setV] = useState({ one_time_price: sub.one_time_price, monthly_price: sub.monthly_price, start_date: sub.start_date, end_date: sub.end_date || '', status: sub.status, notes: sub.notes });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  const submit = async (e) => {
    e.preventDefault();
    const body = { start_date: v.start_date, end_date: v.end_date || null, status: v.status, notes: v.notes };
    if (sub.billing_type !== 'monthly') body.one_time_price = Number(v.one_time_price) || 0;
    if (sub.billing_type !== 'one_time') body.monthly_price = Number(v.monthly_price) || 0;
    try { await put(`/customers/${customerId}/packages/${sub.id}`, body); toast('Package updated'); onDone(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title={sub.name} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="mut small">{BILLING[sub.billing_type]} · {sub.service}</p>
        <div className="g2">
          {sub.billing_type !== 'monthly' && <Field label="One-time price (₹)"><input type="number" min="0" value={v.one_time_price} onChange={set('one_time_price')} /></Field>}
          {sub.billing_type !== 'one_time' && <Field label="Monthly price (₹)" hint="Changes apply to future invoices"><input type="number" min="0" value={v.monthly_price} onChange={set('monthly_price')} /></Field>}
          <Field label="Status" hint="Paused or cancelled packages are not billed monthly"><Select value={v.status} onChange={set('status')} options={SUB_STATUSES} placeholder={null} /></Field>
          <Field label="Start date"><input type="date" required value={v.start_date} onChange={set('start_date')} /></Field>
          <Field label="End date" hint="Optional — billing stops after this"><input type="date" value={v.end_date} onChange={set('end_date')} /></Field>
          <Field label="Notes" wide><input value={v.notes} onChange={set('notes')} /></Field>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts">
          {sub.invoiced_items === 0 && <ConfirmButton onConfirm={async () => { try { await del(`/customers/${customerId}/packages/${sub.id}`); toast('Package removed'); onDone(); } catch (e2) { setErr(e2.message); } }}>Remove</ConfirmButton>}
          <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Save</button>
        </div>
      </form>
    </Modal>
  );
}

function PortalLogin({ customer, onClose, onDone }) {
  const toast = useToast();
  const [v, setV] = useState({ name: customer.contact_name || '', email: customer.email || '', password: suggestPassword() });
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await post(`/customers/${customer.id}/portal-users`, v); toast(`Login created: ${v.email} / ${v.password}`); onDone(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title="Customer portal login" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="mut small">The customer will see their packages, projects, tasks you mark "show to customer", and sent invoices. Nothing else.</p>
        <div className="g2">
          <Field label="Name"><input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="Login email" required><input type="email" required value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
          <Field label="Password" required hint="Share it privately."><input required minLength={8} value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} /></Field>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Create login</button></div>
      </form>
    </Modal>
  );
}

function PortalPassword({ customerId, u, onClose }) {
  const toast = useToast();
  const [pw, setPw] = useState(suggestPassword());
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await put(`/customers/${customerId}/portal-users/${u.id}`, { password: pw }); toast(`New password for ${u.email}: ${pw}`); onClose(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title={`Reset password — ${u.email}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="New password" hint="At least 8 characters. Share it privately."><input required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Reset</button></div>
      </form>
    </Modal>
  );
}
