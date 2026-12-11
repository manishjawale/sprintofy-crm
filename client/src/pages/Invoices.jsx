import React, { useEffect, useState } from 'react';
import { useAuth, useFetch, useToast, useLocation, Link, navigate, useLists } from '../core.jsx';
import { post, put, del, qs, isNativeApp } from '../api.js';
import { inr, inrShort, fmtDate, todayISO, addDays, thisMonth, monthLong } from '../lib.js';
import { Pill, Due, Modal, Field, Select, Empty, Loading, ErrorNote, PageHead, ConfirmButton } from '../ui.jsx';

const TABS = [['', 'All'], ['unpaid', 'Unpaid'], ['overdue', 'Overdue'], ['Draft', 'Drafts'], ['Paid', 'Paid'], ['Cancelled', 'Cancelled']];
const statusOf = (i) => (i.is_overdue ? 'Overdue' : i.status);

export default function Invoices({ params }) {
  if (params.id) return <InvoicePage id={params.id} />;
  return <InvoiceList />;
}

function InvoiceList() {
  const { can } = useAuth();
  const { query } = useLocation();
  const [f, setF] = useState({ status: '', q: '', customer_id: query.customer_id || '' });
  const [modal, setModal] = useState(null);
  const { data, error, loading, reload } = useFetch(`/invoices${qs(f)}`);
  const rows = data || [];
  const unpaid = rows.filter((i) => ['Sent', 'Partially paid'].includes(i.status)).reduce((s, i) => s + i.balance, 0);

  return (
    <>
      <PageHead title="Invoices & payments" sub={`${inrShort(unpaid)} outstanding in this list. Run monthly billing once a month to raise retainer and one-time invoices in one go.`}>
        {can('invoices.manage') && <button className="btn ghost" onClick={() => setModal('new')}>+ New invoice</button>}
        {can('invoices.manage') && <button className="btn red" onClick={() => setModal('run')}>Run monthly billing</button>}
      </PageHead>
      <div className="tools">
        <div className="seg" role="group" aria-label="Invoice status">
          {TABS.map(([v, l]) => <button key={l} className={f.status === v ? 'on' : ''} onClick={() => setF({ ...f, status: v })}>{l}</button>)}
        </div>
        <input type="search" placeholder="Search number or customer…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search invoices" />
        {f.customer_id && <button className="btn ghost sm" onClick={() => setF({ ...f, customer_id: '' })}>Showing one customer ✕</button>}
      </div>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !rows.length ? <Empty title="No invoices here">Invoices you raise or generate appear here.</Empty> : (
        <table className="stack">
          <thead><tr><th>Invoice</th><th>Customer</th><th>Issued</th><th>Due</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id} className={i.status === 'Cancelled' ? 'off' : ''}>
                <td data-l="Invoice"><Link className="lnk" to={`/invoices/${i.id}`}>{i.number}</Link></td>
                <td data-l="Customer">{i.customer_name}</td>
                <td data-l="Issued">{fmtDate(i.issue_date)}</td>
                <td data-l="Due"><Due date={i.due_date} done={!['Sent', 'Partially paid'].includes(i.status)} /></td>
                <td data-l="Total" className="num">{inr(i.total)}</td>
                <td data-l="Balance" className="num">{['Sent', 'Partially paid'].includes(i.status) ? <b className={i.is_overdue ? 'red' : ''}>{inr(i.balance)}</b> : '—'}</td>
                <td data-l="Status"><Pill v={statusOf(i)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {modal === 'run' && <BillingRun onClose={() => setModal(null)} onDone={() => { setModal(null); setF({ ...f, status: 'Draft' }); reload(); }} />}
      {modal === 'new' && <InvoiceForm invoice={{ customer_id: f.customer_id }} onClose={() => setModal(null)} onSaved={(inv) => navigate(`/invoices/${inv.id}`)} />}
    </>
  );
}

function BillingRun({ onClose, onDone }) {
  const toast = useToast();
  const [period, setPeriod] = useState(thisMonth());
  const { data, loading, error } = useFetch(`/invoices/billing/preview?period=${period}`);
  const [skip, setSkip] = useState([]);
  const [busy, setBusy] = useState(false);
  const months = [-2, -1, 0, 1].map((o) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + o); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const chosen = (data?.customers || []).filter((c) => !skip.includes(c.customer_id));

  const run = async () => {
    setBusy(true);
    try {
      const r = await post('/invoices/billing/generate', { period, customer_ids: chosen.map((c) => c.customer_id) });
      toast(`${r.created.length} draft invoice${r.created.length === 1 ? '' : 's'} created — review and mark them sent`);
      onDone();
    } catch (e) { toast(e.message, 'bad'); setBusy(false); }
  };

  return (
    <Modal title="Run monthly billing" onClose={onClose} wide>
      <p className="mut">Creates <b>draft</b> invoices for every active monthly package not yet billed for the month, plus any one-time fees not yet invoiced. Nothing is billed twice.</p>
      <div className="tools">
        <label className="fld inline"><span>Month</span><Select value={period} onChange={(p) => { setPeriod(p); setSkip([]); }} options={months.map((m) => [m, monthLong(m)])} placeholder={null} /></label>
      </div>
      <ErrorNote error={error} />
      {loading && !data ? <Loading /> : !data?.customers.length ? <p className="none">Everything for {monthLong(period)} is already billed.</p> : (
        <>
          <ul className="list">
            {data.customers.map((c) => (
              <li key={c.customer_id}>
                <label className="check"><input type="checkbox" checked={!skip.includes(c.customer_id)} onChange={(e) => setSkip(e.target.checked ? skip.filter((x) => x !== c.customer_id) : [...skip, c.customer_id])} />
                  <span><b>{c.customer_name}</b><small>{c.items.map((i) => `${i.name} (${i.kind === 'monthly' ? 'monthly' : 'one-time'})`).join(', ')}</small></span></label>
                <b>{inr(c.subtotal)}</b>
              </li>
            ))}
          </ul>
          <p className="mut small">Amounts before GST. {chosen.length} of {data.customers.length} customers selected · {inr(chosen.reduce((s, c) => s + c.subtotal, 0))}</p>
        </>
      )}
      <div className="acts"><span className="sp" /><button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn red" disabled={busy || !chosen.length} onClick={run}>{busy ? 'Creating…' : `Create ${chosen.length} draft invoice${chosen.length === 1 ? '' : 's'}`}</button></div>
    </Modal>
  );
}

export function InvoiceForm({ invoice, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !invoice.id;
  const company = useFetch('/settings/company').data;
  const customers = useFetch('/customers?status=Active').data || [];
  const [v, setV] = useState({
    customer_id: invoice.customer_id || '', issue_date: invoice.issue_date || todayISO(), due_date: invoice.due_date || '',
    tax_rate: invoice.tax_rate ?? '', notes: invoice.notes || '',
    items: invoice.items?.length
      ? invoice.items.map((i) => ({ description: i.description, quantity: i.quantity, rate: i.rate, customer_package_id: i.customer_package_id, kind: i.kind, period: i.period }))
      : [{ description: '', quantity: 1, rate: '' }],
  });
  const [err, setErr] = useState('');
  const cust = useFetch(v.customer_id ? `/customers/${v.customer_id}` : null).data;
  useEffect(() => {
    if (company && isNew) setV((x) => ({ ...x, tax_rate: x.tax_rate === '' ? company.default_tax_rate : x.tax_rate, due_date: x.due_date || addDays(x.issue_date, Number(company.invoice_due_days) || 7) }));
  }, [company, isNew]);

  const setItem = (i, k, val) => setV({ ...v, items: v.items.map((it, n) => (n === i ? { ...it, [k]: val } : it)) });
  const sub = v.items.reduce((s, it) => s + (Number(it.quantity) || 0) * (Number(it.rate) || 0), 0);
  const tax = Math.round(sub * (Number(v.tax_rate) || 0)) / 100;
  const addFromPackage = (s, kind) => {
    const period = v.issue_date.slice(0, 7);
    const item = kind === 'monthly'
      ? { description: `${s.name} — ${monthLong(period)}`, quantity: 1, rate: s.monthly_price, customer_package_id: s.id, kind: 'monthly', period }
      : { description: `${s.name} — one-time fee`, quantity: 1, rate: s.one_time_price, customer_package_id: s.id, kind: 'one_time' };
    setV({ ...v, items: [...v.items.filter((it) => it.description || it.rate), item] });
  };

  const submit = async (e) => {
    e.preventDefault();
    const items = v.items.filter((it) => it.description.trim() || Number(it.rate));
    if (!items.length) { setErr('Add at least one line item.'); return; }
    const body = {
      customer_id: Number(v.customer_id), issue_date: v.issue_date, due_date: v.due_date || null, tax_rate: Number(v.tax_rate) || 0, notes: v.notes,
      items: items.map((it) => ({ description: it.description, quantity: Number(it.quantity) || 1, rate: Number(it.rate) || 0, ...(it.customer_package_id ? { customer_package_id: it.customer_package_id, kind: it.kind, period: it.period || undefined } : {}) })),
    };
    try {
      const saved = isNew ? await post('/invoices', body) : await put(`/invoices/${invoice.id}`, body);
      toast(isNew ? `Draft ${saved.number} created` : 'Invoice saved');
      onSaved(saved);
    } catch (e2) { setErr(e2.message); }
  };

  return (
    <Modal title={isNew ? 'New invoice' : `Edit ${invoice.number}`} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Customer" required><Select required value={v.customer_id} onChange={(x) => setV({ ...v, customer_id: x })} options={customers.map((c) => [c.id, c.name])} placeholder="Choose customer" /></Field>
          <Field label="Issue date"><input type="date" value={v.issue_date} onChange={(e) => setV({ ...v, issue_date: e.target.value })} /></Field>
          <Field label="Due date"><input type="date" value={v.due_date} onChange={(e) => setV({ ...v, due_date: e.target.value })} /></Field>
          <Field label="GST %"><input type="number" min="0" max="100" step="0.01" value={v.tax_rate} onChange={(e) => setV({ ...v, tax_rate: e.target.value })} /></Field>
        </div>
        {cust?.subscriptions?.some((s) => s.status === 'Active' && 'monthly_price' in s) && (
          <div className="acts small">
            <span className="mut">Add from packages:</span>
            {cust.subscriptions.filter((s) => s.status === 'Active').flatMap((s) => [
              s.billing_type !== 'one_time' && <button type="button" key={`${s.id}m`} className="btn ghost sm" onClick={() => addFromPackage(s, 'monthly')}>{s.name} · monthly</button>,
              s.billing_type !== 'monthly' && <button type="button" key={`${s.id}o`} className="btn ghost sm" onClick={() => addFromPackage(s, 'one_time')}>{s.name} · one-time</button>,
            ]).filter(Boolean)}
          </div>
        )}
        <table className="items">
          <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Rate (₹)</th><th className="num">Amount</th><th /></tr></thead>
          <tbody>
            {v.items.map((it, i) => (
              <tr key={i}>
                <td><input aria-label="Description" value={it.description} onChange={(e) => setItem(i, 'description', e.target.value)} /></td>
                <td><input aria-label="Quantity" type="number" min="0.01" step="any" value={it.quantity} onChange={(e) => setItem(i, 'quantity', e.target.value)} /></td>
                <td><input aria-label="Rate" type="number" min="0" step="any" value={it.rate} onChange={(e) => setItem(i, 'rate', e.target.value)} /></td>
                <td className="num">{inr((Number(it.quantity) || 0) * (Number(it.rate) || 0))}</td>
                <td><button type="button" className="btn ghost sm" aria-label="Remove line" onClick={() => setV({ ...v, items: v.items.filter((_, n) => n !== i) })}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="acts"><button type="button" className="btn ghost sm" onClick={() => setV({ ...v, items: [...v.items, { description: '', quantity: 1, rate: '' }] })}>+ Line</button><span className="sp" />
          <span className="tot">Subtotal {inr(sub)} · GST {inr(tax)} · <b>Total {inr(sub + tax)}</b></span></div>
        <Field label="Notes (shown on invoice)" wide><textarea rows={2} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">{isNew ? 'Create draft' : 'Save'}</button></div>
      </form>
    </Modal>
  );
}

function InvoicePage({ id }) {
  const { can } = useAuth();
  const toast = useToast();
  const { data: inv, error, reload } = useFetch(`/invoices/${id}`);
  const [modal, setModal] = useState(null);
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!inv) return <Loading />;
  const manage = can('invoices.manage');
  const act = async (fn, msg) => { try { await fn(); toast(msg); reload(); } catch (e) { toast(e.message, 'bad'); } };

  return (
    <>
      <Link className="back" to="/invoices">← Invoices</Link>
      <PageHead title={inv.number} sub={`${inv.customer_name} · issued ${fmtDate(inv.issue_date)} · due ${fmtDate(inv.due_date)}`}>
        <Pill v={statusOf(inv)} />
        <Link className="btn ghost" to={`/invoices/${inv.id}/print`}>{isNativeApp() ? 'View invoice' : 'Print / PDF'}</Link>
        {manage && inv.status === 'Draft' && <button className="btn ghost" onClick={() => setModal('edit')}>Edit</button>}
        {manage && inv.status === 'Draft' && <button className="btn red" onClick={() => act(() => post(`/invoices/${id}/send`), 'Marked as sent — the customer can now see it')}>Mark as sent</button>}
        {manage && ['Sent', 'Partially paid'].includes(inv.status) && <button className="btn red" onClick={() => setModal('pay')}>Record payment</button>}
      </PageHead>
      <InvoiceDocument inv={inv} />
      {inv.payments.length > 0 && (
        <div className="sec">
          <h3>Payments received</h3>
          <ul className="list">
            {inv.payments.map((p) => (
              <li key={p.id}><span>{inr(p.amount)} · {p.mode}{p.reference ? ` · ${p.reference}` : ''}<small>{fmtDate(p.paid_on)} · recorded by {p.recorded_by_name || '—'}</small></span>
                {manage && <ConfirmButton className="btn ghost sm danger" onConfirm={() => act(() => del(`/invoices/${id}/payments/${p.id}`), 'Payment removed')}>Remove</ConfirmButton>}</li>
            ))}
          </ul>
        </div>
      )}
      {manage && (
        <div className="acts sec">
          {inv.status === 'Draft' && <ConfirmButton onConfirm={async () => { await del(`/invoices/${id}`); toast('Draft deleted'); navigate('/invoices'); }}>Delete draft</ConfirmButton>}
          {['Sent', 'Partially paid'].includes(inv.status) && inv.paid_amount === 0 && <ConfirmButton onConfirm={() => act(() => post(`/invoices/${id}/cancel`), 'Invoice cancelled')}>Cancel invoice</ConfirmButton>}
          {['Sent', 'Partially paid', 'Paid'].includes(inv.status) && <button className="btn ghost sm" onClick={() => setModal('due')}>Change due date / notes</button>}
        </div>
      )}
      {modal === 'edit' && <InvoiceForm invoice={inv} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
      {modal === 'pay' && <PaymentForm inv={inv} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal === 'due' && <DueForm inv={inv} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
    </>
  );
}

function PaymentForm({ inv, onClose, onDone }) {
  const L = useLists();
  const toast = useToast();
  const [v, setV] = useState({ amount: inv.balance, paid_on: todayISO(), mode: L.payment_mode.includes('UPI') ? 'UPI' : (L.payment_mode[0] || ''), reference: '' });
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await post(`/invoices/${inv.id}/payments`, { ...v, amount: Number(v.amount) }); toast('Payment recorded'); onDone(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title={`Record payment — ${inv.number}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="mut">Balance due: <b>{inr(inv.balance)}</b></p>
        <div className="g2">
          <Field label="Amount (₹)" required><input type="number" min="0.01" step="0.01" max={inv.balance} required value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
          <Field label="Received on"><input type="date" value={v.paid_on} onChange={(e) => setV({ ...v, paid_on: e.target.value })} /></Field>
          <Field label="Mode"><Select value={v.mode} onChange={(m) => setV({ ...v, mode: m })} options={L.payment_mode} placeholder={null} /></Field>
          <Field label="Reference" hint="UTR, cheque no., etc."><input value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} /></Field>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Save payment</button></div>
      </form>
    </Modal>
  );
}

function DueForm({ inv, onClose, onDone }) {
  const [v, setV] = useState({ due_date: inv.due_date, notes: inv.notes });
  const [err, setErr] = useState('');
  const submit = async (e) => { e.preventDefault(); try { await put(`/invoices/${inv.id}`, v); onDone(); } catch (e2) { setErr(e2.message); } };
  return (
    <Modal title="Due date and notes" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="Due date"><input type="date" required value={v.due_date} onChange={(e) => setV({ ...v, due_date: e.target.value })} /></Field>
        <Field label="Notes"><textarea rows={3} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Save</button></div>
      </form>
    </Modal>
  );
}

/** The invoice itself — used on screen, in print and in the customer portal. */
export function InvoiceDocument({ inv }) {
  const co = inv.company || {};
  const cu = inv.customer || {};
  return (
    <article className="invdoc">
      <header>
        <div><h2>{co.name}</h2><p className="prewrap small">{[co.address, co.phone, co.email, co.website].filter(Boolean).join('\n')}</p>{co.gstin && <p className="small">GSTIN: {co.gstin}</p>}</div>
        <div className="ra"><p className="tag">{inv.tax_rate > 0 ? 'Tax invoice' : 'Invoice'}</p><p><b>{inv.number}</b></p><p className="small">Date: {fmtDate(inv.issue_date)}<br />Due: {fmtDate(inv.due_date)}</p></div>
      </header>
      <section className="billto">
        <p className="small mut">Bill to</p>
        <p><b>{cu.name}</b></p>
        <p className="small prewrap">{[cu.contact_name, cu.address, [cu.city, cu.state].filter(Boolean).join(', '), cu.phone, cu.email].filter(Boolean).join('\n')}</p>
        {cu.gstin && <p className="small">GSTIN: {cu.gstin}</p>}
      </section>
      <table>
        <thead><tr><th>#</th><th>Description</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
        <tbody>{inv.items.map((it, i) => <tr key={i}><td>{i + 1}</td><td>{it.description}</td><td className="num">{Number(it.quantity)}</td><td className="num">{inr(it.rate)}</td><td className="num">{inr(it.amount)}</td></tr>)}</tbody>
        <tfoot>
          <tr><td colSpan={4} className="num">Subtotal</td><td className="num">{inr(inv.subtotal)}</td></tr>
          {inv.tax_rate > 0 && <tr><td colSpan={4} className="num">GST @ {Number(inv.tax_rate)}%</td><td className="num">{inr(inv.tax_amount)}</td></tr>}
          <tr className="grand"><td colSpan={4} className="num">Total</td><td className="num">{inr(inv.total)}</td></tr>
          {inv.paid_amount > 0 && <tr><td colSpan={4} className="num">Paid</td><td className="num">− {inr(inv.paid_amount)}</td></tr>}
          {inv.paid_amount > 0 && <tr className="grand"><td colSpan={4} className="num">Balance due</td><td className="num">{inr(inv.balance)}</td></tr>}
        </tfoot>
      </table>
      {inv.notes && <p className="prewrap small">{inv.notes}</p>}
      {co.bank_details && <div className="small"><b>Payment details</b><p className="prewrap">{co.bank_details}</p></div>}
      {co.invoice_footer && <p className="small mut">{co.invoice_footer}</p>}
    </article>
  );
}

/** Full-page print view (no app chrome). */
export function InvoicePrint({ id, portal }) {
  const { data: inv, error } = useFetch(portal ? `/portal/invoices/${id}` : `/invoices/${id}`);
  useEffect(() => { if (inv) document.title = `${inv.number} — ${inv.customer?.name || ''}`; return () => { document.title = 'Sprintofy CRM'; }; }, [inv]);
  if (error) return <div className="main"><ErrorNote error={error} /></div>;
  if (!inv) return <div className="main"><Loading /></div>;
  return (
    <div className="printwrap">
      <div className="acts noprint"><Link className="btn ghost" to={portal ? '/invoices' : `/invoices/${id}`}>← Back</Link>
        {isNativeApp() ? <span className="mut small">To print or save as PDF, open this invoice on the CRM website in a browser.</span>
          : <button className="btn red" onClick={() => window.print()}>Print / Save as PDF</button>}</div>
      <InvoiceDocument inv={inv} />
    </div>
  );
}

