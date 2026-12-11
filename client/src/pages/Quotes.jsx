// Quotations: draft a priced proposal for a lead or customer, send it, record the answer
// (or let the customer accept in the portal), then turn it into an invoice in one click.
import React, { useEffect, useMemo, useState } from 'react';
import { useAuth, useFetch, useToast, useLocation, Link, navigate } from '../core.jsx';
import { post, put, del, qs, isNativeApp } from '../api.js';
import { inr, inrShort, fmtDate, todayISO, addDays } from '../lib.js';
import { Pill, Modal, Field, Select, Empty, Loading, ErrorNote, PageHead, ConfirmButton } from '../ui.jsx';

const TABS = [['', 'All'], ['Draft', 'Drafts'], ['open', 'Awaiting reply'], ['to_invoice', 'To invoice'], ['Accepted', 'Accepted'], ['Rejected', 'Rejected'], ['expired', 'Expired']];
export const quoteStatus = (q) => (q.is_expired ? 'Expired' : q.status);
const KIND = { one_time: 'One-time', monthly: 'Monthly' };

/** "₹45,000 one-time + ₹15,000/month" */
export function priceLine(q) {
  const parts = [];
  if (q.one_time_total > 0) parts.push(`${inr(q.one_time_total)} one-time`);
  if (q.monthly_total > 0) parts.push(`${inr(q.monthly_total)}/month`);
  return parts.join(' + ') || inr(0);
}

export default function Quotes({ params }) {
  if (params.id) return <QuotePage id={params.id} />;
  return <QuoteList />;
}

const canManageAny = (can) => can('quotes.manage.all') || can('quotes.manage.own');

function QuoteList() {
  const { can } = useAuth();
  const { query } = useLocation();
  const [f, setF] = useState({ status: query.status || '', q: '', customer_id: query.customer_id || '', lead_id: query.lead_id || '', deal_id: query.deal_id || '' });
  const [form, setForm] = useState(query.new ? { customer_id: query.customer_id || '', lead_id: query.lead_id || '', deal_id: query.deal_id || '' } : null);
  const { data, error, loading, reload } = useFetch(`/quotes${qs(f)}`);
  const rows = data || [];
  const all = can('quotes.view.all') || can('quotes.manage.all');
  const open = rows.filter((q) => q.status === 'Sent' && !q.is_expired);
  const toInvoice = rows.filter((q) => q.status === 'Accepted' && !q.invoice_id).length;

  return (
    <>
      <PageHead title={all ? 'Quotations' : 'My quotations'}
        sub={`${open.length} awaiting reply${open.length ? ` (${inrShort(open.reduce((s, q) => s + q.total, 0))} incl. GST)` : ''}${toInvoice ? ` · ${toInvoice} accepted, ready to invoice` : ''}.`}>
        {canManageAny(can) && <button className="btn red" onClick={() => setForm({ customer_id: f.customer_id, lead_id: f.lead_id })}>+ New quotation</button>}
      </PageHead>
      <div className="tools">
        <div className="seg" role="group" aria-label="Quotation status">
          {TABS.map(([v, l]) => <button key={l} className={f.status === v ? 'on' : ''} onClick={() => setF({ ...f, status: v })}>{l}</button>)}
        </div>
        <input type="search" placeholder="Search number, client or title…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search quotations" />
        {(f.customer_id || f.lead_id || f.deal_id) && <button className="btn ghost sm" onClick={() => setF({ ...f, customer_id: '', lead_id: '', deal_id: '' })}>Showing one client ✕</button>}
      </div>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !rows.length ? (
        <Empty title="No quotations here" action={canManageAny(can) && <button className="btn red" onClick={() => setForm({})}>+ New quotation</button>}>
          Send a priced proposal to a lead or customer. When they accept, it becomes an invoice in one click.
        </Empty>
      ) : (
        <table className="stack">
          <thead><tr><th>Quotation</th><th>Client</th><th>Date</th><th>Valid until</th><th className="num">Price</th><th className="num">Total</th><th>Status</th>{all && <th>Owner</th>}</tr></thead>
          <tbody>
            {rows.map((q) => (
              <tr key={q.id}>
                <td data-l="Quotation"><Link className="lnk" to={`/quotes/${q.id}`}>{q.number}</Link>{q.title && <small className="mut blk">{q.title}</small>}</td>
                <td data-l="Client">{q.client_name}{!q.customer_id && <small className="mut blk">Lead</small>}</td>
                <td data-l="Date">{fmtDate(q.issue_date)}</td>
                <td data-l="Valid until"><span className={q.is_expired ? 'red' : ''}>{fmtDate(q.valid_until)}</span></td>
                <td data-l="Price" className="num">{priceLine(q)}</td>
                <td data-l="Total" className="num"><b>{inr(q.total)}</b></td>
                <td data-l="Status"><Pill v={quoteStatus(q)} />{q.invoice_number && <small className="mut blk">→ {q.invoice_number}</small>}</td>
                {all && <td data-l="Owner">{q.owner_name}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {form && <QuoteForm quote={form} onClose={() => { setForm(null); if (query.new) navigate('/quotes', { replace: true }); }} onSaved={(q) => navigate(`/quotes/${q.id}`)} />}
    </>
  );
}

const blankItem = () => ({ description: '', details: '', kind: 'one_time', quantity: 1, rate: '', package_id: null });

export function QuoteForm({ quote, onClose, onSaved }) {
  const { can, user } = useAuth();
  const toast = useToast();
  const isNew = !quote.id;
  const company = useFetch('/settings/company').data;
  const canCust = can('customers.view.all') || can('customers.view.own');
  const canLead = can('leads.view.all') || can('leads.view.own');
  const customers = useFetch(canCust ? '/customers?status=Active' : null).data || [];
  const leads = useFetch(canLead ? '/leads?status=open' : null).data || [];
  const packages = useFetch(can('packages.view') || can('packages.manage') ? '/packages' : null).data || [];
  const people = useFetch(can('quotes.manage.all') && can('users.view') ? '/users' : null).data || [];
  const [to, setTo] = useState(quote.customer_id ? 'customer' : quote.lead_id ? 'lead' : (canCust ? 'customer' : 'lead'));
  const [v, setV] = useState({
    customer_id: quote.customer_id || '', lead_id: quote.lead_id || '', deal_id: quote.deal_id || '', title: quote.title || '',
    issue_date: quote.issue_date || todayISO(), valid_until: quote.valid_until || '', tax_rate: quote.tax_rate ?? '', discount_pct: quote.discount_pct || 0,
    intro: quote.intro || '', terms: quote.terms ?? '', notes: quote.notes || '', owner_id: quote.owner_id || user.id,
    items: quote.items?.length ? quote.items.map((i) => ({ description: i.description, details: i.details || '', kind: i.kind, quantity: i.quantity, rate: i.rate, package_id: i.package_id })) : [blankItem()],
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (company && isNew) setV((x) => ({
      ...x, tax_rate: x.tax_rate === '' ? company.default_tax_rate : x.tax_rate, terms: x.terms === '' ? company.quote_terms || '' : x.terms,
      valid_until: x.valid_until || addDays(x.issue_date, Number(company.quote_valid_days) || 15),
    }));
  }, [company, isNew]);

  const setItem = (i, k, val) => setV({ ...v, items: v.items.map((it, n) => (n === i ? { ...it, [k]: val } : it)) });
  const addPackage = (id) => {
    const p = packages.find((x) => String(x.id) === String(id));
    if (!p) return;
    const details = (p.features || p.description || '').split('\n').filter(Boolean).join(' · ');
    const add = [];
    if (p.billing_type !== 'monthly') add.push({ description: p.billing_type === 'one_time' ? p.name : `${p.name} — setup`, details, kind: 'one_time', quantity: 1, rate: p.one_time_price, package_id: p.id });
    if (p.billing_type !== 'one_time') add.push({ description: p.name, details: p.billing_type === 'monthly' ? details : '', kind: 'monthly', quantity: 1, rate: p.monthly_price, package_id: p.id });
    setV({ ...v, items: [...v.items.filter((it) => it.description.trim() || Number(it.rate)), ...add] });
  };
  const t = useMemo(() => {
    const amt = (it) => (Number(it.quantity) || 0) * (Number(it.rate) || 0);
    const one = v.items.filter((i) => i.kind !== 'monthly').reduce((s, i) => s + amt(i), 0);
    const mon = v.items.filter((i) => i.kind === 'monthly').reduce((s, i) => s + amt(i), 0);
    const sub = one + mon, disc = Math.round(sub * (Number(v.discount_pct) || 0)) / 100;
    const tax = Math.round((sub - disc) * (Number(v.tax_rate) || 0)) / 100;
    return { one, mon, sub, disc, tax, total: sub - disc + tax };
  }, [v.items, v.discount_pct, v.tax_rate]);

  const submit = async (e) => {
    e.preventDefault();
    const items = v.items.filter((it) => it.description.trim() || Number(it.rate));
    if (!items.length) { setErr('Add at least one item.'); return; }
    if (items.some((it) => !it.description.trim())) { setErr('Every item needs a description.'); return; }
    const body = {
      title: v.title, issue_date: v.issue_date, valid_until: v.valid_until || null, tax_rate: Number(v.tax_rate) || 0, discount_pct: Number(v.discount_pct) || 0,
      intro: v.intro, terms: v.terms, notes: v.notes,
      ...(to === 'customer' ? { customer_id: Number(v.customer_id) || null } : { lead_id: Number(v.lead_id) || null }),
      ...(v.deal_id ? { deal_id: Number(v.deal_id) } : {}),
      ...(can('quotes.manage.all') ? { owner_id: Number(v.owner_id) || null } : {}),
      items: items.map((it) => ({ description: it.description.trim(), details: it.details, kind: it.kind, quantity: Number(it.quantity) || 1, rate: Number(it.rate) || 0, ...(it.package_id ? { package_id: it.package_id } : {}) })),
    };
    setBusy(true);
    try {
      const saved = isNew ? await post('/quotes', body) : await put(`/quotes/${quote.id}`, body);
      toast(isNew ? `Draft ${saved.number} created` : 'Quotation saved');
      onSaved(saved);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  };

  const activePkgs = packages.filter((p) => p.is_active !== false);
  return (
    <Modal title={isNew ? 'New quotation' : `Edit ${quote.number}`} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Quotation for" required>
            <div className="seg" role="group" aria-label="Quotation for">
              {canCust && <button type="button" className={to === 'customer' ? 'on' : ''} onClick={() => setTo('customer')}>Customer</button>}
              {canLead && <button type="button" className={to === 'lead' ? 'on' : ''} onClick={() => setTo('lead')}>Lead</button>}
            </div>
          </Field>
          {to === 'customer'
            ? <Field label="Customer" required><Select required value={v.customer_id} onChange={(x) => setV({ ...v, customer_id: x })} options={customers.map((c) => [c.id, c.name])} placeholder="Choose customer" /></Field>
            : <Field label="Lead" required hint="Open leads only"><Select required value={v.lead_id} onChange={(x) => setV({ ...v, lead_id: x })} options={leads.map((l) => [l.id, l.company ? `${l.company} — ${l.name}` : l.name])} placeholder="Choose lead" /></Field>}
          <Field label="Title" wide hint="Shown at the top, e.g. “Website + SEO proposal”"><input value={v.title} maxLength={200} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
          <Field label="Quote date"><input type="date" value={v.issue_date} onChange={(e) => setV({ ...v, issue_date: e.target.value })} /></Field>
          <Field label="Valid until"><input type="date" min={v.issue_date} value={v.valid_until} onChange={(e) => setV({ ...v, valid_until: e.target.value })} /></Field>
          <Field label="GST %"><input type="number" min="0" max="100" step="0.01" value={v.tax_rate} onChange={(e) => setV({ ...v, tax_rate: e.target.value })} /></Field>
          <Field label="Discount %" hint="Applies to every line, one-time and monthly"><input type="number" min="0" max="100" step="0.01" value={v.discount_pct} onChange={(e) => setV({ ...v, discount_pct: e.target.value })} /></Field>
          {people.length > 0 && <Field label="Owner"><Select value={v.owner_id} onChange={(x) => setV({ ...v, owner_id: x })} options={people.filter((p) => p.is_active).map((p) => [p.id, p.name])} placeholder={null} /></Field>}
        </div>

        {activePkgs.length > 0 && (
          <div className="acts small">
            <label className="fld inline"><span>Add a package</span>
              <Select value="" onChange={addPackage} options={activePkgs.map((p) => [p.id, `${p.name} · ${p.billing_type === 'monthly' ? `${inr(p.monthly_price)}/mo` : p.billing_type === 'one_time' ? inr(p.one_time_price) : `${inr(p.one_time_price)} + ${inr(p.monthly_price)}/mo`}`])} placeholder="Choose…" aria-label="Add a package" />
            </label>
            <span className="mut">Prices can be changed per line below.</span>
          </div>
        )}

        <div className="qitems">
          {v.items.map((it, i) => (
            <div className="qitem" key={i}>
              <div className="qrow1">
                <input aria-label={`Item ${i + 1} description`} placeholder="Item, e.g. Business website" value={it.description} onChange={(e) => setItem(i, 'description', e.target.value)} />
                <button type="button" className="btn ghost sm" aria-label={`Remove item ${i + 1}`} onClick={() => setV({ ...v, items: v.items.length > 1 ? v.items.filter((_, n) => n !== i) : [blankItem()] })}>✕</button>
              </div>
              <textarea rows={1} aria-label={`Item ${i + 1} details`} placeholder="Details shown under the item (optional)" value={it.details} onChange={(e) => setItem(i, 'details', e.target.value)} />
              <div className="qrow2">
                <label><span>Billing</span><select value={it.kind} onChange={(e) => setItem(i, 'kind', e.target.value)}><option value="one_time">One-time</option><option value="monthly">Monthly</option></select></label>
                <label><span>Qty</span><input type="number" min="0.01" step="any" value={it.quantity} onChange={(e) => setItem(i, 'quantity', e.target.value)} /></label>
                <label><span>Rate (₹)</span><input type="number" min="0" step="any" value={it.rate} onChange={(e) => setItem(i, 'rate', e.target.value)} /></label>
                <span className="amt">{inr((Number(it.quantity) || 0) * (Number(it.rate) || 0))}{it.kind === 'monthly' ? '/mo' : ''}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="acts"><button type="button" className="btn ghost sm" onClick={() => setV({ ...v, items: [...v.items, blankItem()] })}>+ Item</button></div>
        <dl className="qtot">
          <dt>One-time</dt><dd>{inr(t.one)}</dd>
          <dt>Monthly</dt><dd>{inr(t.mon)}/month</dd>
          {t.disc > 0 && <><dt>Discount ({Number(v.discount_pct)}%)</dt><dd>− {inr(t.disc)}</dd></>}
          <dt>GST</dt><dd>{inr(t.tax)}</dd>
          <dt className="grand">First bill total</dt><dd className="grand">{inr(t.total)}</dd>
        </dl>

        <Field label="Introduction (shown on the quotation)" wide><textarea rows={2} value={v.intro} onChange={(e) => setV({ ...v, intro: e.target.value })} placeholder="Thank you for the opportunity. Here is our proposal…" /></Field>
        <Field label="Terms" wide><textarea rows={3} value={v.terms} onChange={(e) => setV({ ...v, terms: e.target.value })} /></Field>
        <Field label="Internal notes" wide hint="Only your team sees these"><textarea rows={2} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Create draft' : 'Save'}</button></div>
      </form>
    </Modal>
  );
}

function QuotePage({ id }) {
  const { can } = useAuth();
  const toast = useToast();
  const { data: q, error, reload } = useFetch(`/quotes/${id}`);
  const [modal, setModal] = useState(null);
  if (error) return <><Link className="back" to="/quotes">← Quotations</Link><ErrorNote error={error} retry={reload} /></>;
  if (!q) return <Loading />;
  const manage = q.can_manage;
  const act = async (fn, msg) => { try { await fn(); toast(msg); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const st = quoteStatus(q);

  return (
    <>
      <Link className="back" to="/quotes">← Quotations</Link>
      <PageHead title={q.number} sub={`${q.client_name}${q.title ? ` · ${q.title}` : ''} · valid until ${fmtDate(q.valid_until)}`}>
        <Pill v={st} />
        <Link className="btn ghost" to={`/quotes/${q.id}/print`}>{isNativeApp() ? 'View quotation' : 'Print / PDF'}</Link>
        {manage && q.status === 'Draft' && <button className="btn ghost" onClick={() => setModal('edit')}>Edit</button>}
        {manage && q.status === 'Draft' && <button className="btn red" onClick={() => act(() => post(`/quotes/${id}/send`), q.customer_id ? 'Marked as sent. The customer can now see it in their portal.' : 'Marked as sent')}>Mark as sent</button>}
        {manage && q.status === 'Sent' && <button className="btn ghost" onClick={() => setModal('Rejected')}>Mark rejected</button>}
        {manage && q.status === 'Sent' && <button className="btn red" onClick={() => setModal('Accepted')}>Mark accepted</button>}
        {q.status === 'Accepted' && !q.invoice_id && q.customer_id && can('invoices.manage') && <button className="btn red" onClick={() => setModal('convert')}>Create invoice</button>}
        {q.invoice_id && can('invoices.view', 'invoices.manage') && <Link className="btn ghost" to={`/invoices/${q.invoice_id}`}>Open {q.invoice_number}</Link>}
      </PageHead>

      <div className="qinfo">
        <p><b>{priceLine(q)}</b> · first bill {inr(q.total)} incl. GST</p>
        <p className="small mut">
          Owner {q.owner_name}
          {q.customer_id && <> · <Link className="lnk" to={`/customers/${q.customer_id}`}>customer page</Link></>}
          {!q.customer_id && q.lead_id && <> · <Link className="lnk" to={`/leads?open=${q.lead_id}`}>lead</Link></>}
          {q.deal_id && <> · <Link className="lnk" to={`/deals?open=${q.deal_id}`}>deal</Link></>}
          {q.sent_at && <> · sent {fmtDate(q.sent_at.slice(0, 10))}</>}
        </p>
        {q.is_expired && <p className="small red">This quotation passed its validity date. Extend it, or duplicate it with fresh prices.</p>}
        {q.responded_at && <p className="small">{q.status} by <b>{q.responded_by}</b> on {fmtDate(q.responded_at.slice(0, 10))}{q.response_note ? ` — “${q.response_note}”` : ''}</p>}
        {q.status === 'Accepted' && !q.customer_id && <p className="small">To invoice this, first turn the lead into a customer (Leads → open the lead → Convert to customer). The quotation moves with it.</p>}
        {q.notes && <p className="small prewrap"><b>Internal notes:</b> {q.notes}</p>}
      </div>

      <QuoteDocument q={q} />

      <div className="acts sec">
        {manage && q.status === 'Sent' && <button className="btn ghost sm" onClick={() => setModal('valid')}>Extend validity</button>}
        {manage && ['Sent', 'Rejected'].includes(q.status) && <button className="btn ghost sm" onClick={() => act(() => post(`/quotes/${id}/draft`), 'Moved back to draft')}>Back to draft to edit</button>}
        {canManageAny(can) && <button className="btn ghost sm" onClick={async () => { try { const n = await post(`/quotes/${id}/duplicate`); toast(`Copied to ${n.number}`); navigate(`/quotes/${n.id}`); } catch (e) { toast(e.message, 'bad'); } }}>Duplicate</button>}
        {manage && q.status === 'Draft' && <ConfirmButton onConfirm={async () => { await del(`/quotes/${id}`); toast('Draft deleted'); navigate('/quotes'); }}>Delete draft</ConfirmButton>}
      </div>

      {modal === 'edit' && <QuoteForm quote={q} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
      {(modal === 'Accepted' || modal === 'Rejected') && <RespondForm q={q} status={modal} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal === 'convert' && <ConvertForm q={q} onClose={() => setModal(null)} />}
      {modal === 'valid' && <ValidForm q={q} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
    </>
  );
}

function RespondForm({ q, status, onClose, onDone }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try { await post(`/quotes/${q.id}/respond`, { status, note }); toast(`Marked ${status.toLowerCase()}`); onDone(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title={`Mark ${q.number} as ${status.toLowerCase()}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="mut">Use this when the client answered by phone, email or WhatsApp. {q.customer_id ? 'Customers can also accept in their portal.' : ''}</p>
        <Field label={status === 'Rejected' ? 'Reason (optional)' : 'Note (optional)'}><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={status === 'Rejected' ? 'Budget, timing, went with another agency…' : 'Confirmed on call, start date…'} /></Field>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Mark {status.toLowerCase()}</button></div>
      </form>
    </Modal>
  );
}

function ConvertForm({ q, onClose }) {
  const toast = useToast();
  const hasPkg = q.items.some((i) => i.package_id);
  const [v, setV] = useState({ add_packages: hasPkg, start_date: todayISO() });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await post(`/quotes/${q.id}/convert`, v);
      toast(`Draft ${r.invoice_number} created${r.packages_added ? `, ${r.packages_added} package${r.packages_added > 1 ? 's' : ''} added to the customer` : ''}`);
      navigate(`/invoices/${r.invoice_id}`);
    } catch (e2) { setErr(e2.message); setBusy(false); }
  };
  return (
    <Modal title={`Create invoice from ${q.number}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="mut">Creates a <b>draft</b> invoice for the first bill: one-time items plus the first month of monthly items, at the quoted prices{q.discount_pct > 0 ? ` with the ${Number(q.discount_pct)}% discount` : ''}. Total {inr(q.total)} incl. GST.</p>
        <Field label="Start date" hint="First month billed on this invoice"><input type="date" required value={v.start_date} onChange={(e) => setV({ ...v, start_date: e.target.value })} /></Field>
        {hasPkg && (
          <label className="check"><input type="checkbox" checked={v.add_packages} onChange={(e) => setV({ ...v, add_packages: e.target.checked })} />
            <span>Add the quoted packages to the customer<small>Monthly billing then continues automatically from next month. Nothing is billed twice.</small></span></label>
        )}
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red" disabled={busy}>{busy ? 'Creating…' : 'Create draft invoice'}</button></div>
      </form>
    </Modal>
  );
}

function ValidForm({ q, onClose, onDone }) {
  const [d, setD] = useState(q.valid_until < todayISO() ? addDays(todayISO(), 7) : q.valid_until);
  const [err, setErr] = useState('');
  const submit = async (e) => { e.preventDefault(); try { await put(`/quotes/${q.id}`, { valid_until: d }); onDone(); } catch (e2) { setErr(e2.message); } };
  return (
    <Modal title="Extend validity" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <Field label="Valid until"><input type="date" required min={q.issue_date} value={d} onChange={(e) => setD(e.target.value)} /></Field>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Save</button></div>
      </form>
    </Modal>
  );
}

/** The quotation itself: on screen, in print and in the customer portal. */
export function QuoteDocument({ q }) {
  const co = q.company || {};
  const one = q.items.filter((i) => i.kind !== 'monthly');
  const mon = q.items.filter((i) => i.kind === 'monthly');
  const row = (it, n) => (
    <tr key={n}>
      <td>{n}</td>
      <td>{it.description}{it.details && <small className="qd">{it.details}</small>}</td>
      <td className="num">{Number(it.quantity)}</td>
      <td className="num">{inr(it.rate)}</td>
      <td className="num">{inr(it.amount)}</td>
    </tr>
  );
  const pct = Number(q.discount_pct);
  return (
    <article className="invdoc quotedoc">
      <header>
        <div><h2>{co.name}</h2><p className="prewrap small">{[co.address, co.phone, co.email, co.website].filter(Boolean).join('\n')}</p>{co.gstin && <p className="small">GSTIN: {co.gstin}</p>}</div>
        <div className="ra"><p className="tag">Quotation</p><p><b>{q.number}</b></p><p className="small">Date: {fmtDate(q.issue_date)}<br />Valid until: {fmtDate(q.valid_until)}</p></div>
      </header>
      <section className="billto">
        <p className="small mut">Prepared for</p>
        <p><b>{q.client_name}</b></p>
        <p className="small prewrap">{[q.contact_name, q.address, q.phone, q.email].filter(Boolean).join('\n')}</p>
        {q.gstin && <p className="small">GSTIN: {q.gstin}</p>}
      </section>
      {q.title && <h3 className="qtitle">{q.title}</h3>}
      {q.intro && <p className="prewrap">{q.intro}</p>}
      <table>
        <thead><tr><th>#</th><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Amount</th></tr></thead>
        {one.length > 0 && <tbody><tr className="grp"><td colSpan={5}>One-time</td></tr>{one.map((it, i) => row(it, i + 1))}</tbody>}
        {mon.length > 0 && <tbody><tr className="grp"><td colSpan={5}>Monthly (per month)</td></tr>{mon.map((it, i) => row(it, one.length + i + 1))}</tbody>}
        <tfoot>
          <tr><td colSpan={4} className="num">Subtotal</td><td className="num">{inr(q.subtotal)}</td></tr>
          {pct > 0 && <tr><td colSpan={4} className="num">Discount ({pct}%)</td><td className="num">− {inr(q.discount_amount)}</td></tr>}
          {q.tax_rate > 0 && <tr><td colSpan={4} className="num">GST @ {Number(q.tax_rate)}%</td><td className="num">{inr(q.tax_amount)}</td></tr>}
          <tr className="grand"><td colSpan={4} className="num">{mon.length && one.length ? 'First bill total' : 'Total'}</td><td className="num">{inr(q.total)}</td></tr>
        </tfoot>
      </table>
      {mon.length > 0 && (
        <p className="qsum">
          {one.length > 0 && <><span>One-time</span><b>{inr(q.one_time_total)}</b></>}
          <span>Then every month</span><b>{inr(q.monthly_total)}{q.tax_rate > 0 ? ' + GST' : ''}</b>
        </p>
      )}
      {q.terms && <div className="small"><b>Terms</b><p className="prewrap">{q.terms}</p></div>}
      {q.status === 'Accepted' && q.responded_at && <p className="stamp">Accepted by {q.responded_by.replace(' (for the client)', '')} on {fmtDate(q.responded_at.slice(0, 10))}</p>}
      {co.invoice_footer && <p className="small mut">{co.invoice_footer}</p>}
    </article>
  );
}

/** Full-page print view (no app chrome). */
export function QuotePrint({ id, portal }) {
  const { data: q, error } = useFetch(portal ? `/portal/quotes/${id}` : `/quotes/${id}`);
  useEffect(() => { if (q) document.title = `${q.number} — ${q.client_name}`; return () => { document.title = 'Sprintofy CRM'; }; }, [q]);
  if (error) return <div className="main"><ErrorNote error={error} /></div>;
  if (!q) return <div className="main"><Loading /></div>;
  return (
    <div className="printwrap">
      <div className="acts noprint"><Link className="btn ghost" to={portal ? `/quotes/${id}` : `/quotes/${id}`}>← Back</Link>
        {isNativeApp() ? <span className="mut small">To print or save as PDF, open this quotation on the CRM website in a browser.</span>
          : <button className="btn red" onClick={() => window.print()}>Print / Save as PDF</button>}</div>
      <QuoteDocument q={q} />
    </div>
  );
}

/** Small list of quotations + "New quotation" button, for lead, deal and customer pages. */
export function QuoteStrip({ filter, create, title = 'Quotations', className = 'sec' }) {
  const { can } = useAuth();
  const canView = can('quotes.view.all') || can('quotes.view.own') || canManageAny(can);
  const { data } = useFetch(canView ? `/quotes${qs(filter)}` : null);
  if (!canView) return null;
  const rows = data || [];
  return (
    <div className={className}>
      <h3>{title} {rows.length > 0 && <Link to={`/quotes${qs(filter)}`}>All</Link>}</h3>
      {rows.length ? (
        <ul className="list">
          {rows.slice(0, 6).map((q) => (
            <li key={q.id}>
              <span><Link className="lnk" to={`/quotes/${q.id}`}>{q.number}</Link>{q.title ? ` · ${q.title}` : ''}<small>{fmtDate(q.issue_date)} · {priceLine(q)}</small></span>
              <Pill v={quoteStatus(q)} />
            </li>
          ))}
        </ul>
      ) : <p className="none">No quotations yet.</p>}
      {canManageAny(can) && create && <Link className="btn ghost sm" to={`/quotes${qs({ new: 1, ...create })}`}>+ New quotation</Link>}
    </div>
  );
}
