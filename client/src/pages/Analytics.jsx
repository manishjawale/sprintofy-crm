// CEO / super admin dashboard: filters, charts and projections.
import React, { useMemo, useState } from 'react';
import { useAuth, useFetch, useLists, Link } from '../core.jsx';
import { qs } from '../api.js';
import { inr, inrShort, todayISO } from '../lib.js';
import { Bars, Loading, ErrorNote } from '../ui.jsx';
import { ComboChart, Funnel } from '../charts.jsx';

const C = { rev: 'var(--sl)', exp: 'var(--exp)', profit: 'var(--ink)', cash: 'var(--ok)', mrr: 'var(--sl)', pipe: 'var(--warn)', newmrr: 'var(--ok)', lead: 'var(--sl)', won: 'var(--ok)' };
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function presetRange(p) {
  const t = new Date(), y = t.getFullYear(), m = t.getMonth();
  switch (p) {
    case 'last_month': return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    case 'quarter': { const q = Math.floor(m / 3) * 3; return { from: iso(new Date(y, q, 1)), to: iso(t) }; }
    case 'fy': { const fy = m >= 3 ? y : y - 1; return { from: `${fy}-04-01`, to: iso(t) }; }
    case 'last_fy': { const fy = (m >= 3 ? y : y - 1) - 1; return { from: `${fy}-04-01`, to: `${fy + 1}-03-31` }; }
    case '12m': return { from: iso(new Date(y, m - 11, 1)), to: iso(t) };
    default: return { from: iso(new Date(y, m, 1)), to: iso(t) };
  }
}
const PRESETS = [['month', 'This month'], ['last_month', 'Last month'], ['quarter', 'This quarter'], ['fy', 'This FY'], ['last_fy', 'Last FY'], ['12m', 'Last 12 months'], ['custom', 'Custom']];
const mLabel = (ym, long) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', long ? { month: 'long', year: 'numeric' } : { month: 'short' });
const pct = (v) => (v == null ? '—' : `${v}%`);
const delta = (now, then) => {
  if (!then) return now ? 'new' : '';
  const d = Math.round(((now - then) / then) * 1000) / 10;
  return `${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}%`;
};

export default function Analytics() {
  const { can } = useAuth();
  const L = useLists();
  const [preset, setPreset] = useState('fy');
  const [custom, setCustom] = useState(presetRange('month'));
  const [service, setService] = useState('');
  const [owner, setOwner] = useState('');
  const range = preset === 'custom' ? custom : presetRange(preset);
  const { data, error, loading, reload } = useFetch(`/analytics${qs({ ...range, service, owner_id: owner })}`);
  const people = useFetch(can('users.view', 'users.manage') ? '/users' : null).data || [];

  // What-if inputs for the projection
  const [newMrr, setNewMrr] = useState(25000);
  const [pipePct, setPipePct] = useState(100);
  const [extraCost, setExtraCost] = useState(0);

  const proj = useMemo(() => {
    if (!data?.projection?.length) return null;
    let cum = 0;
    return data.projection.map((p, i) => {
      const added = newMrr * (i + 1);
      const pipeline = (p.pipeline * pipePct) / 100;
      const income = p.recurring + added + pipeline;
      const costs = p.fixed_costs == null ? null : p.fixed_costs + p.variable_costs + Number(extraCost || 0);
      const profit = costs == null ? null : income - costs;
      if (profit != null) cum += profit;
      return { ...p, added, pipeline, income, costs, profit, cum };
    });
  }, [data, newMrr, pipePct, extraCost]);

  const sellers = people.filter((p) => p.is_active && (p.permissions || []).some((x) => x === 'deals.create' || x === 'leads.create' || x === '*'));

  return (
    <>
      <div className="filters">
        <div className="seg wrap" role="group" aria-label="Period">
          {PRESETS.map(([k, l]) => <button key={k} className={preset === k ? 'on' : ''} onClick={() => setPreset(k)}>{l}</button>)}
        </div>
        {preset === 'custom' && (
          <span className="acts">
            <input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value })} aria-label="From" />
            <span className="mut">to</span>
            <input type="date" value={custom.to} min={custom.from} max={todayISO()} onChange={(e) => setCustom({ ...custom, to: e.target.value })} aria-label="To" />
          </span>
        )}
        <select value={service} onChange={(e) => setService(e.target.value)} aria-label="Service"><option value="">All services</option>{L.service.map((s) => <option key={s}>{s}</option>)}</select>
        {sellers.length > 0 && <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Salesperson"><option value="">Whole team</option>{sellers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        {(service || owner) && <button className="btn ghost sm" onClick={() => { setService(''); setOwner(''); }}>Clear filters</button>}
      </div>

      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : data && <Body data={data} proj={proj} what={{ newMrr, setNewMrr, pipePct, setPipePct, extraCost, setExtraCost }} loading={loading} />}
    </>
  );
}

function Body({ data, proj, what, loading }) {
  const k = data.kpi, t = data.trend, fin = data.finance;
  const company = data.filters.company_wide;
  const labels = data.months;
  const rangeTxt = `${new Date(`${data.filters.from}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} – ${new Date(`${data.filters.to}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const profitTrend = t.revenue && t.expenses ? t.revenue.map((r, i) => r - t.expenses[i]) : null;

  let headline;
  if (fin && company) headline = <>{inrShort(k.profit)} {k.profit >= 0 ? 'profit' : 'loss'} on {inrShort(k.revenue)} revenue{k.margin != null ? `, ${k.margin}% margin` : ''}</>;
  else if (fin) headline = <>{inrShort(k.revenue)} revenue{data.filters.service ? ` from ${data.filters.service}` : ''}</>;
  else headline = <>{k.leads} leads, {pct(k.conversion)} converted</>;

  return (
    <div className={loading ? 'dim' : ''}>
      <h1 className="dashh">{headline}</h1>
      <p className="lede">{rangeTxt}{fin ? <> · MRR {inrShort(k.mrr_now)} ({delta(k.mrr_now, k.mrr_start)} since the start) · {inrShort(k.overdue)} overdue</> : ''}{!company && fin ? ' · expenses and profit are shown for the whole company only (clear filters)' : ''}</p>

      <div className="kgrid">
        {fin && <K l="Revenue" v={inrShort(k.revenue)} s="invoiced, before GST" />}
        {fin && company && <K l="Expenses" v={inrShort(k.expenses)} s={`+ ${inrShort(k.expense_gst)} GST`} />}
        {fin && company && <K l="Net profit" v={inrShort(k.profit)} s={`${pct(k.margin)} margin`} tone={k.profit < 0 ? 'r' : 'g'} />}
        {fin && <K l="Cash collected" v={inrShort(k.collected)} s="incl. GST" />}
        {fin && <K l="Monthly recurring" v={inrShort(k.mrr_now)} s={`${delta(k.mrr_now, k.mrr_start)} in period`} />}
        {fin && <K l="One-time sold" v={inrShort(k.one_time_sold)} s="new packages" />}
        <K l="New customers" v={k.new_customers} s={`${k.active_customers} active`} />
        <K l="Leads" v={k.leads} s={`${pct(k.conversion)} converted`} />
        <K l="Deals won" v={inrShort(k.won_value)} s={`${k.won_count} won · win rate ${pct(k.win_rate)}`} />
        <K l="Open pipeline" v={inrShort(k.pipeline)} s={`${inrShort(k.pipeline_weighted)} weighted`} />
        {fin && <K l="Outstanding" v={inrShort(k.outstanding)} s={`${inrShort(k.overdue)} overdue`} tone={k.overdue > 0 ? 'r' : ''} />}
      </div>

      {fin && (
        <section className="panel big">
          <h3>{company ? 'Revenue, expenses and profit' : 'Revenue and collections'} by month</h3>
          <ComboChart labels={labels} xfmt={mLabel}
            bars={[{ label: 'Revenue', color: C.rev, values: t.revenue }, ...(company ? [{ label: 'Expenses', color: C.exp, values: t.expenses }] : [])]}
            lines={[...(company ? [{ label: 'Profit', color: C.profit, values: profitTrend }] : []), { label: 'Collected', color: C.cash, values: t.collected, dashed: true }]} />
        </section>
      )}

      {fin && proj && (
        <section className="panel big">
          <div className="dh"><h3>Projection — next 6 months</h3><span className="mut small">Contracted retainers + your assumptions</span></div>
          <div className="whatif">
            <label>New MRR added each month <b>{inr(what.newMrr)}</b>
              <input type="range" min="0" max="300000" step="5000" value={what.newMrr} onChange={(e) => what.setNewMrr(Number(e.target.value))} /></label>
            <label>Pipeline success <b>{what.pipePct}%</b> of the weighted value
              <input type="range" min="0" max="200" step="10" value={what.pipePct} onChange={(e) => what.setPipePct(Number(e.target.value))} /></label>
            {company && <label>Extra monthly cost (new hire, office…) <input type="number" min="0" step="1000" value={what.extraCost} onChange={(e) => what.setExtraCost(e.target.value)} /></label>}
          </div>
          <ComboChart labels={proj.map((p) => p.month)} xfmt={mLabel} stacked
            bars={[{ label: 'Contracted retainers', color: C.mrr, values: proj.map((p) => p.recurring) }, { label: 'New MRR (assumed)', color: C.newmrr, values: proj.map((p) => p.added) }, { label: 'Pipeline (weighted)', color: C.pipe, values: proj.map((p) => p.pipeline) }]}
            lines={company ? [{ label: 'Costs', color: C.exp, values: proj.map((p) => p.costs) }, { label: 'Profit', color: C.profit, values: proj.map((p) => p.profit), dashed: true }] : []} />
          <div className="scroll">
            <table className="ptable">
              <thead><tr><th>Month</th><th className="num">Income</th>{company && <th className="num">Costs</th>}{company && <th className="num">Profit</th>}{company && <th className="num">Cumulative</th>}</tr></thead>
              <tbody>{proj.map((p) => (
                <tr key={p.month}><td>{mLabel(p.month, true)}</td><td className="num">{inr(p.income)}</td>
                  {company && <td className="num">{inr(p.costs)}</td>}
                  {company && <td className={`num ${p.profit < 0 ? 'red' : ''}`}>{inr(p.profit)}</td>}
                  {company && <td className={`num ${p.cum < 0 ? 'red' : ''}`}>{inr(p.cum)}</td>}</tr>
              ))}</tbody>
            </table>
          </div>
          <p className="mut small">Retainers that have an end date drop out after it. Costs = recurring expenses + the average of other expenses over the last 3 months{company ? ' + your extra cost' : ''}. Amounts before GST.</p>
        </section>
      )}

      <div className="grid">
        {fin && (
          <section className="panel">
            <h3>Monthly recurring revenue</h3>
            <ComboChart labels={labels} xfmt={mLabel} height={220} bars={[{ label: 'MRR at month end', color: C.mrr, values: t.mrr }]} />
          </section>
        )}
        <section className="panel">
          <h3>Leads and new customers</h3>
          <ComboChart labels={labels} xfmt={mLabel} height={220} fmt={(v) => String(Math.round(v))}
            bars={[{ label: 'Leads', color: C.lead, values: t.leads }, { label: 'New customers', color: C.won, values: t.new_customers }]}
            lines={[{ label: 'Leads converted', color: C.profit, values: t.leads_won }]} />
        </section>
      </div>

      <div className="grid">
        <section className="panel"><h3>Sales funnel</h3>
          <Funnel steps={[{ label: 'Leads', value: data.funnel.leads }, { label: 'Contacted', value: data.funnel.contacted }, { label: 'Qualified', value: data.funnel.qualified }, { label: 'Converted', value: data.funnel.converted }, { label: 'Became customers', value: data.funnel.customers }]} />
        </section>
        <section className="panel"><h3>Leads by source</h3>
          <Bars rows={data.leads_by_source.map((r) => ({ label: r.label, value: r.value, text: `${r.value}${r.won ? ` · ${r.won} won` : ''}` }))} empty="No leads in this period." />
        </section>
        <section className="panel"><h3>Open pipeline <Link to="/deals">Deals</Link></h3>
          <Bars rows={['Qualified', 'Proposal sent', 'Negotiation'].map((st) => { const r = data.pipeline_stages.find((x) => x.label === st); return { label: st, value: r?.value || 0, text: `${inrShort(r?.value || 0)} · ${r?.count || 0}` }; })} />
        </section>
      </div>

      {fin && (
        <div className="grid">
          <section className="panel"><h3>Revenue by service</h3>
            <Bars rows={data.revenue_by_service.map((r) => ({ label: r.label, value: r.value, text: inrShort(r.value), tone: 'g' }))} empty="No invoices in this period." />
          </section>
          {company && (
            <section className="panel"><h3>Expenses by category <Link to="/expenses">Expenses</Link></h3>
              <Bars rows={data.expenses_by_category.map((r) => ({ label: r.label, value: r.value, text: inrShort(r.value), tone: 'r' }))} empty="No expenses in this period." />
            </section>
          )}
          <section className="panel"><h3>Top customers</h3>
            <Bars rows={data.top_customers.map((r) => ({ label: r.label, value: r.value, text: inrShort(r.value) }))} empty="No invoices in this period." />
          </section>
        </div>
      )}

      {data.sales_people.length > 0 && (
        <section className="sec">
          <h3>Sales team in this period</h3>
          <table className="stack">
            <thead><tr><th>Person</th><th className="num">Won</th><th className="num">Leads</th><th className="num">Converted</th><th className="num">New MRR</th></tr></thead>
            <tbody>{data.sales_people.map((p) => (
              <tr key={p.id}><td data-l="Person"><Link className="lnk" to={`/performance/${p.id}`}>{p.label}</Link></td>
                <td data-l="Won" className="num"><b>{inrShort(p.value)}</b></td><td data-l="Leads" className="num">{p.leads}</td>
                <td data-l="Converted" className="num">{p.converted}{p.leads ? <small> {Math.round((p.converted / p.leads) * 100)}%</small> : ''}</td>
                <td data-l="New MRR" className="num">{inrShort(p.new_mrr)}</td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </div>
  );
}

const K = ({ l, v, s, tone }) => (
  <div className={`kc ${tone || ''}`}><span className="l">{l}</span><b>{v}</b><span>{s}</span></div>
);
