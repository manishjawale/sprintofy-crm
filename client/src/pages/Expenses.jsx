import React, { useState } from 'react';
import { useAuth, useFetch, useToast, useLists, withCurrent } from '../core.jsx';
import { post, put, del, qs } from '../api.js';
import { inr, inrShort, fmtDate, todayISO, thisMonth, monthLong } from '../lib.js';
import { Bars, Modal, Field, Select, Empty, Loading, ErrorNote, PageHead, ConfirmButton, Pill } from '../ui.jsx';

const monthRange = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
};
const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

export default function Expenses() {
  const [tab, setTab] = useState('list');
  return (
    <>
      <PageHead title="Expenses" sub="Everything the business spends. Recurring costs (salaries, rent, tools) can be recorded for the month in one click and feed the profit projections.">
        <div className="seg" role="tablist" aria-label="Expense view">
          <button role="tab" aria-selected={tab === 'list'} className={tab === 'list' ? 'on' : ''} onClick={() => setTab('list')}>Expenses</button>
          <button role="tab" aria-selected={tab === 'rec'} className={tab === 'rec' ? 'on' : ''} onClick={() => setTab('rec')}>Recurring</button>
        </div>
      </PageHead>
      {tab === 'list' ? <ExpenseList /> : <Recurring />}
    </>
  );
}

function ExpenseList() {
  const { can } = useAuth();
  const L = useLists();
  const toast = useToast();
  const [month, setMonth] = useState(thisMonth());
  const [f, setF] = useState({ category: '', q: '' });
  const [editing, setEditing] = useState(null);
  const range = monthRange(month);
  const { data, error, loading, reload } = useFetch(`/expenses${qs({ ...range, ...f })}`);
  const due = useFetch(`/expenses/recurring/preview?period=${month}`);
  const manage = can('expenses.manage');
  const runRecurring = async () => {
    try { const r = await post('/expenses/recurring/run', { period: month }); toast(`${r.created} recurring cost${r.created === 1 ? '' : 's'} recorded for ${monthLong(month)}`); reload(); due.reload(); }
    catch (e) { toast(e.message, 'bad'); }
  };
  const rows = data?.rows || [];

  return (
    <>
      <div className="tools">
        <div className="seg" role="group" aria-label="Month">
          <button onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">‹</button>
          <button className="on" style={{ minWidth: 150 }}>{monthLong(month)}</button>
          <button onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month">›</button>
        </div>
        <Select value={f.category} onChange={(v) => setF({ ...f, category: v })} options={L.expense_category} placeholder="All categories" aria-label="Category" />
        <input type="search" placeholder="Search description, vendor…" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} aria-label="Search expenses" />
        <span className="sp" />
        {manage && <button className="btn red" onClick={() => setEditing({})}>+ Add expense</button>}
      </div>
      {manage && due.data?.rows.length > 0 && (
        <div className="note acts">
          <span><b>{due.data.rows.length} recurring cost{due.data.rows.length > 1 ? 's' : ''}</b> ({inr(due.data.total)} incl. GST) not yet recorded for {monthLong(month)}: {due.data.rows.map((r) => r.name).join(', ')}.</span>
          <button className="btn sm red" onClick={runRecurring}>Record them</button>
        </div>
      )}
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : (
        <>
          <div className="kpis">
            <div className="kpi"><span className="l">Spent in {monthLong(month)}</span><b>{inrShort(data.totals.amount)}</b><span>before GST · {data.totals.count} entries</span></div>
            <div className="kpi"><span className="l">GST paid</span><b>{inrShort(data.totals.gst)}</b><span>input credit</span></div>
            <div className="kpi"><span className="l">Total paid out</span><b>{inrShort(data.totals.amount + data.totals.gst)}</b><span>incl. GST</span></div>
          </div>
          {!rows.length ? <Empty title="No expenses this month" action={manage && <button className="btn red" onClick={() => setEditing({})}>+ Add expense</button>}>Add salaries, rent, tools, ad spend and other costs to see real profit.</Empty> : (
            <div className="grid2c">
              <table className="stack">
                <thead><tr><th>Date</th><th>Expense</th><th>Category</th><th className="num">Amount</th><th className="num">GST</th><th /></tr></thead>
                <tbody>
                  {rows.map((e) => (
                    <tr key={e.id}>
                      <td data-l="Date">{fmtDate(e.expense_date)}</td>
                      <td data-l="Expense">{e.description || e.category}<small>{[e.vendor, e.payment_mode, e.project_name, e.customer_name, e.recurring_id && 'recurring'].filter(Boolean).join(' · ')}</small></td>
                      <td data-l="Category"><Pill v="" label={e.category} /></td>
                      <td data-l="Amount" className="num">{inr(e.amount)}</td>
                      <td data-l="GST" className="num">{e.gst_amount ? inr(e.gst_amount) : '—'}</td>
                      <td className="ra">{manage && <button className="btn ghost sm" onClick={() => setEditing(e)}>Edit</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="panel"><h3>By category</h3><Bars rows={data.by_category.map((c) => ({ label: c.category, value: c.amount, text: inrShort(c.amount), tone: 'r' }))} /></div>
            </div>
          )}
        </>
      )}
      {editing && <ExpenseForm exp={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />}
    </>
  );
}

function ExpenseForm({ exp, onClose, onDone }) {
  const toast = useToast();
  const L = useLists();
  const isNew = !exp.id;
  const projects = useFetch('/projects').data || [];
  const [v, setV] = useState({ expense_date: todayISO(), category: '', description: '', vendor: '', amount: '', gst_amount: '', payment_mode: L.payment_mode.includes('UPI') ? 'UPI' : '', reference: '', project_id: '', ...exp });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? e.target.value : e });
  const submit = async (e) => {
    e.preventDefault();
    const body = { expense_date: v.expense_date, category: v.category, description: v.description, vendor: v.vendor, amount: Number(v.amount), gst_amount: Number(v.gst_amount) || 0, payment_mode: v.payment_mode, reference: v.reference, project_id: v.project_id ? Number(v.project_id) : null };
    try { if (isNew) await post('/expenses', body); else await put(`/expenses/${exp.id}`, body); toast(isNew ? 'Expense added' : 'Expense saved'); onDone(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title={isNew ? 'Add expense' : 'Edit expense'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Date" required><input type="date" required value={v.expense_date} onChange={set('expense_date')} /></Field>
          <Field label="Category" required><Select required value={v.category} onChange={set('category')} options={withCurrent(L.expense_category, v.category)} placeholder="Choose category" /></Field>
          <Field label="Amount before GST (₹)" required><input type="number" min="0.01" step="0.01" inputMode="decimal" required value={v.amount} onChange={set('amount')} /></Field>
          <Field label="GST paid (₹)" hint="Leave empty if none"><input type="number" min="0" step="0.01" inputMode="decimal" value={v.gst_amount} onChange={set('gst_amount')} /></Field>
          <Field label="What for" wide><input value={v.description} onChange={set('description')} placeholder="e.g. Figma annual plan" /></Field>
          <Field label="Paid to (vendor)"><input value={v.vendor} onChange={set('vendor')} /></Field>
          <Field label="Payment mode"><Select value={v.payment_mode} onChange={set('payment_mode')} options={withCurrent(L.payment_mode, v.payment_mode)} /></Field>
          <Field label="Reference"><input value={v.reference} onChange={set('reference')} placeholder="UTR / bill no." /></Field>
          <Field label="Project" hint="Optional — for project costing"><Select value={v.project_id || ''} onChange={set('project_id')} options={projects.map((p) => [p.id, p.name])} placeholder="Not project-specific" /></Field>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts">
          {!isNew && <ConfirmButton onConfirm={async () => { try { await del(`/expenses/${exp.id}`); toast('Expense deleted'); onDone(); } catch (e2) { setErr(e2.message); } }} />}
          <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">{isNew ? 'Add expense' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}

function Recurring() {
  const { can } = useAuth();
  const { data, error, reload } = useFetch('/expenses/recurring');
  const [editing, setEditing] = useState(null);
  const rows = data || [];
  const monthly = rows.filter((r) => r.is_active && (!r.end_date || r.end_date >= todayISO())).reduce((s, r) => s + r.amount, 0);
  return (
    <>
      <div className="tools"><span className="mut">Fixed monthly costs: <b>{inr(monthly)}</b> before GST. These are used in the profit projection.</span><span className="sp" />
        {can('expenses.manage') && <button className="btn red" onClick={() => setEditing({})}>+ Recurring cost</button>}</div>
      <ErrorNote error={error} retry={reload} />
      {!data ? <Loading /> : !rows.length ? <Empty title="No recurring costs">Add salaries, rent, software subscriptions and hosting once; record them each month with one click.</Empty> : (
        <table className="stack">
          <thead><tr><th>Cost</th><th>Category</th><th className="num">Monthly</th><th>Day</th><th>Last recorded</th><th>Status</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.is_active ? '' : 'off'}>
                <td data-l="Cost"><b>{r.name}</b><small>{r.vendor}</small></td>
                <td data-l="Category">{r.category}</td>
                <td data-l="Monthly" className="num">{inr(r.amount)}{r.gst_amount > 0 && <small>+ {inr(r.gst_amount)} GST</small>}</td>
                <td data-l="Day">{r.day_of_month}</td>
                <td data-l="Last recorded">{r.last_period ? monthLong(r.last_period) : '—'}</td>
                <td data-l="Status">{r.is_active ? (r.end_date ? `Until ${fmtDate(r.end_date)}` : 'Active') : 'Off'}</td>
                <td className="ra">{can('expenses.manage') && <button className="btn ghost sm" onClick={() => setEditing(r)}>Edit</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {editing && <RecurringForm rec={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />}
    </>
  );
}

function RecurringForm({ rec, onClose, onDone }) {
  const toast = useToast();
  const L = useLists();
  const isNew = !rec.id;
  const [v, setV] = useState({ name: '', category: '', vendor: '', amount: '', gst_amount: '', day_of_month: 1, payment_mode: '', start_date: todayISO(), end_date: '', is_active: true, notes: '', ...rec });
  const [err, setErr] = useState('');
  const set = (k) => (e) => setV({ ...v, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  const submit = async (e) => {
    e.preventDefault();
    const body = { name: v.name, category: v.category, vendor: v.vendor, amount: Number(v.amount), gst_amount: Number(v.gst_amount) || 0, day_of_month: Number(v.day_of_month) || 1, payment_mode: v.payment_mode, start_date: v.start_date, end_date: v.end_date || null, is_active: v.is_active, notes: v.notes };
    try { if (isNew) await post('/expenses/recurring', body); else await put(`/expenses/recurring/${rec.id}`, body); toast('Saved'); onDone(); } catch (e2) { setErr(e2.message); }
  };
  return (
    <Modal title={isNew ? 'New recurring cost' : `Edit ${rec.name}`} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="g2">
          <Field label="Name" required wide><input required value={v.name} onChange={set('name')} placeholder="e.g. Team salaries, Office rent" /></Field>
          <Field label="Category" required><Select required value={v.category} onChange={set('category')} options={withCurrent(L.expense_category, v.category)} placeholder="Choose category" /></Field>
          <Field label="Monthly amount before GST (₹)" required><input type="number" min="0.01" step="0.01" required value={v.amount} onChange={set('amount')} /></Field>
          <Field label="GST (₹)"><input type="number" min="0" step="0.01" value={v.gst_amount} onChange={set('gst_amount')} /></Field>
          <Field label="Day of month" hint="1–28"><input type="number" min="1" max="28" value={v.day_of_month} onChange={set('day_of_month')} /></Field>
          <Field label="Vendor"><input value={v.vendor} onChange={set('vendor')} /></Field>
          <Field label="Payment mode"><Select value={v.payment_mode} onChange={set('payment_mode')} options={withCurrent(L.payment_mode, v.payment_mode)} /></Field>
          <Field label="Starts"><input type="date" value={v.start_date} onChange={set('start_date')} /></Field>
          <Field label="Ends" hint="Optional"><input type="date" value={v.end_date || ''} onChange={set('end_date')} /></Field>
          <label className="check wide"><input type="checkbox" checked={v.is_active} onChange={set('is_active')} /> Active</label>
        </div>
        {err && <div className="err" role="alert">{err}</div>}
        <div className="acts">
          {!isNew && <ConfirmButton onConfirm={async () => { try { await del(`/expenses/recurring/${rec.id}`); toast('Deleted — past entries are kept'); onDone(); } catch (e2) { setErr(e2.message); } }} />}
          <span className="sp" /><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button className="btn red">Save</button>
        </div>
      </form>
    </Modal>
  );
}
