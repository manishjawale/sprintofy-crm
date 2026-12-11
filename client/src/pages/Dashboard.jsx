// Owner's morning dashboard.
import React from 'react';
import { useAuth, useFetch, Link, useLocation, navigate } from '../core.jsx';
import Analytics from './Analytics.jsx';
import { STAGES, inr, inrShort, fmtDate, fmtTime } from '../lib.js';
import { Bars, Due, Loading, ErrorNote, Pill } from '../ui.jsx';

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

function Tile({ to, n, label, tone }) {
  return (
    <Link to={to} className={`tday ${n && tone ? tone : ''}`}>
      <b>{n}</b><span>{label}</span>
    </Link>
  );
}

export function TodayDashboard() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useFetch('/dashboard');
  const { can } = useAuth();
  const board = useFetch(can('performance.view.all') ? '/performance/leaderboard?period=month' : null).data;
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorNote error={error} retry={reload} />;
  const { today: t, money: m, sales: s } = data;
  const month = new Date().toLocaleDateString('en-IN', { month: 'long' });
  const closedQ = s.won_q + s.lost_q;
  const collectedDelta = m.collected_month - m.collected_last_month;

  return (
    <>
      <p className="mut" style={{ margin: 0 }}>{new Date(`${data.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <h1>{greeting()}, {user.name.split(' ')[0]}</h1>
      <p className="lede">
        {m && <>{inrShort(m.mrr)} monthly recurring from {m.active_customers} customers. {inrShort(m.collected_month)} collected in {month}
        {m.overdue_amount > 0 ? <>, and <b className="red">{inrShort(m.overdue_amount)} is overdue</b></> : ''}. </>}{t.followups_today + t.followups_overdue} lead follow-ups are waiting.
      </p>

      <div className="todays">
        <Tile to="/leads" n={t.followups_today} label="follow-ups today" tone="w" />
        <Tile to="/leads" n={t.followups_overdue} label="follow-ups overdue" tone="r" />
        <Tile to="/leads" n={t.unassigned_leads} label="unassigned leads" tone="r" />
        <Tile to="/tasks" n={t.tasks_due_today} label="tasks due today" tone="w" />
        <Tile to="/tasks" n={t.tasks_overdue} label="tasks overdue" tone="r" />
        {m && <Tile to="/invoices" n={m.overdue_count} label="invoices overdue" tone="r" />}
        {data.quotes && <Tile to="/quotes?status=open" n={data.quotes.open} label="quotes awaiting reply" tone="" />}
        {data.quotes && <Tile to="/quotes?status=to_invoice" n={data.quotes.to_invoice} label="accepted quotes to invoice" tone="w" />}
      </div>

      {m && <>
      <p className="eyebrow">Money</p>
      <div className="kpis">
        <div className="kpi"><span className="l">Monthly recurring (MRR)</span><b>{inrShort(m.mrr)}</b><span>+{inrShort(m.new_mrr_month)} new this month{m.churned_mrr_month > 0 ? ` · −${inrShort(m.churned_mrr_month)} cancelled` : ''}</span></div>
        <div className="kpi"><span className="l">Collected in {month}</span><b>{inrShort(m.collected_month)}</b><span>{collectedDelta >= 0 ? '+' : '−'}{inrShort(Math.abs(collectedDelta))} vs last month</span></div>
        <div className="kpi"><span className="l">Outstanding</span><b>{inrShort(m.outstanding)}</b><span className={m.overdue_amount ? 'red' : ''}>{inrShort(m.overdue_amount)} overdue</span></div>
        <div className="kpi"><span className="l">Not billed yet ({month})</span><b>{inrShort(m.unbilled_amount)}</b><span>{m.unbilled_customers} customer{m.unbilled_customers === 1 ? '' : 's'}{m.draft_invoices ? ` · ${m.draft_invoices} drafts to send` : ''}</span></div>
        <div className="kpi"><span className="l">One-time sold in {month}</span><b>{inrShort(m.one_time_sold_month)}</b><span>{m.new_customers_month} new customer{m.new_customers_month === 1 ? '' : 's'}</span></div>
        <div className="kpi"><span className="l">Invoiced in {month}</span><b>{inrShort(m.invoiced_month)}</b><span>incl. GST</span></div>
      </div>
      {m.unbilled_items > 0 && <p className="small"><Link className="lnk" to="/invoices">Run {month} billing →</Link> <span className="mut">{m.unbilled_items} charges are ready to invoice.</span></p>}
      </>}

      <div className="grid">
        {data.meetings_today && <div className="panel"><h3>Meetings today <Link to="/meetings?view=today">Meetings</Link></h3>
          {data.meetings_today.length ? (
            <ul className="list">{data.meetings_today.map((x) => <li key={x.id}><span>{fmtTime(x.starts_at)} · {x.client_name}<small>{x.assigned_name} · {x.mode}</small></span><Pill v={x.status} /></li>)}</ul>
          ) : <p className="none">No client meetings today.</p>}
        </div>}
        <div className="panel"><h3>Follow-ups due <Link to="/leads">Leads</Link></h3>
          {data.followups.length ? (
            <ul className="list">{data.followups.map((l) => <li key={l.id}><span>{l.name}{l.company ? `, ${l.company}` : ''}<small>{l.owner_name || 'Unassigned'}{l.phone ? ` · ${l.phone}` : ''}</small></span><Due date={l.next_follow_up} /></li>)}</ul>
          ) : <p className="none">No follow-ups due.</p>}
        </div>
        {m && <div className="panel"><h3>Overdue payments <Link to="/invoices">Invoices</Link></h3>
          {data.overdue_invoices.length ? (
            <ul className="list">{data.overdue_invoices.map((i) => <li key={i.id}><span><Link className="lnk" to={`/invoices/${i.id}`}>{i.customer_name}</Link><small>{i.number}</small></span><span className="ra"><b className="red">{inr(i.balance)}</b><br /><Due date={i.due_date} /></span></li>)}</ul>
          ) : <p className="none">No overdue invoices.</p>}
        </div>}
        <div className="panel"><h3>Due this week <Link to="/tasks">Tasks</Link></h3>
          {data.deadlines.length ? (
            <ul className="list">{data.deadlines.map((d) => <li key={`${d.kind}${d.id}`}><span>{d.title}<small>{d.kind === 'project' ? 'Project go-live' : 'Task'} · {d.sub}</small></span><Due date={d.due_date} /></li>)}</ul>
          ) : <p className="none">Nothing due this week.</p>}
        </div>
      </div>

      <p className="eyebrow">Sales</p>
      <div className="kpis">
        <div className="kpi"><span className="l">New leads in {month}</span><b>{s.leads_month}</b><span>{s.leads_converted_month} converted · {s.leads_open} open</span></div>
        <div className="kpi"><span className="l">Open pipeline</span><b>{inrShort(s.pipeline_value)}</b><span>{s.open_deals} deals</span></div>
        <div className="kpi"><span className="l">Won in {month}</span><b>{inrShort(s.won_month)}</b><span>{s.won_month_count} deals</span></div>
        <div className="kpi"><span className="l">Win rate this quarter</span><b>{closedQ ? `${Math.round((s.won_q / closedQ) * 100)}%` : '—'}</b><span>{s.won_q} won · {s.lost_q} lost</span></div>
      </div>
      <div className="grid">
        <div className="panel"><h3>Leads by source, {month}</h3>
          <Bars rows={data.lead_sources.map((r) => ({ label: r.source, value: r.count, text: `${r.count}${r.converted ? ` · ${r.converted} won` : ''}` }))} empty="No leads this month yet." />
        </div>
        <div className="panel"><h3>Pipeline by stage <Link to="/deals">Deals</Link></h3>
          <Bars rows={STAGES.slice(0, 3).map((st) => { const r = data.stages.find((x) => x.stage === st); return { label: st, value: r?.value || 0, text: `${inrShort(r?.value || 0)} · ${r?.count || 0}` }; })} />
        </div>
        <div className="panel"><h3>Leaderboard, {month} <Link to="/performance">Report</Link></h3>
          {!can('performance.view.all') ? <p className="none">Not available for your role.</p> : board ? <Bars rows={board.rows.slice(0, 6).map((r) => ({ label: r.name, value: r.won_value, text: r.target ? `${inrShort(r.won_value)} · ${r.achievement}%` : inrShort(r.won_value), tone: r.achievement >= 100 ? 'g' : '' }))} empty="No sales people yet." /> : <Loading />}
        </div>
      </div>

      <p className="eyebrow">Delivery</p>
      <div className="kpis">
        <div className="kpi"><span className="l">Active projects</span><b>{t.projects_active}</b><span>{t.projects_late} past due · {t.projects_on_hold} on hold</span></div>
        <div className="kpi"><span className="l">Open tasks</span><b>{t.tasks_open}</b><span>{t.tasks_done_week} done this week</span></div>
      </div>
      <div className="grid">
        <div className="panel"><h3>Open tasks per person</h3>
          <Bars rows={data.workload.map((w) => ({ label: w.name, value: w.open, text: `${w.open} open${w.overdue ? ` · ${w.overdue} late` : ''}`, tone: w.overdue ? 'r' : '' }))} empty="No open tasks." />
        </div>
        {m && <div className="panel"><h3>Monthly revenue by service</h3>
          <Bars rows={data.mrr_by_service.map((r) => ({ label: r.service, value: r.mrr, text: `${inrShort(r.mrr)} · ${r.customers}`, tone: 'g' }))} empty="No monthly packages yet." />
        </div>}
        {data.ending_packages.length > 0 && (
          <div className="panel"><h3>Packages ending in 30 days</h3>
            <ul className="list">{data.ending_packages.map((p) => <li key={p.id}><span><Link className="lnk" to={`/customers/${p.customer_id}`}>{p.customer_name}</Link><small>{p.name}</small></span><span className="ra">{fmtDate(p.end_date)}<br /><Pill v="Active" label={`${inrShort(p.monthly_price)}/mo`} /></span></li>)}</ul>
          </div>
        )}
      </div>
    </>
  );
}

export default function Dashboard() {
  const { query } = useLocation();
  const tab = query.tab === 'today' ? 'today' : 'overview';
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Dashboard">
        <button role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? 'on' : ''} onClick={() => navigate('/dashboard', { replace: true })}>Business overview</button>
        <button role="tab" aria-selected={tab === 'today'} className={tab === 'today' ? 'on' : ''} onClick={() => navigate('/dashboard?tab=today', { replace: true })}>Today</button>
      </div>
      {tab === 'today' ? <TodayDashboard /> : <Analytics />}
    </>
  );
}
