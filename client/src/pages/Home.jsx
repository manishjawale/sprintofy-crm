// Home dashboard: what needs attention today, with money, sales and delivery at a glance.
import React from 'react';
import { useAuth, useFetch, Link } from '../core.jsx';
import { STAGES, inr, inrShort, fmtDate, fmtDateTime } from '../lib.js';
import { Bars, Due, Loading, ErrorNote, Pill, Avatar } from '../ui.jsx';
import { Icon } from '../icons.jsx';

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const sum = (a) => a.reduce((s, v) => s + v, 0);

function Spark({ values }) {
  const max = Math.max(1, ...values), W = 120, H = 36;
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * W},${H - 3 - (v / max) * (H - 6)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      <polygon points={`0,${H} ${pts} ${W},${H}`} /><polyline points={pts} />
    </svg>
  );
}

function Stat({ to, icon, label, value, note, values, tone }) {
  return (
    <Link to={to} className={`stat ${tone}`}>
      <span className="chipico"><Icon name={icon} /></span>
      <span className="l">{label}</span>
      <b>{value}</b>
      <span className="n">{note}</span>
      {values && <Spark values={values} />}
    </Link>
  );
}

function Ring({ done, target }) {
  const pct = target ? Math.round((done / target) * 100) : 0;
  const C = 2 * Math.PI * 52;
  return (
    <div className="ring">
      <svg viewBox="0 0 128 128" role="img" aria-label={`${pct}% of target`}>
        <circle cx="64" cy="64" r="52" className="bg" />
        {pct > 0 && <circle cx="64" cy="64" r="52" className={pct >= 100 ? 'fg done' : 'fg'} strokeDasharray={`${(Math.min(pct, 100) / 100) * C} ${C}`} transform="rotate(-90 64 64)" />}
        <text x="64" y="71" textAnchor="middle">{target ? `${pct}%` : '—'}</text>
      </svg>
      <p><b>{inrShort(done)}</b> won{target ? <> of {inrShort(target)}</> : <><br /><span className="mut small">Set monthly targets under People.</span></>}</p>
    </div>
  );
}

const STAGE_COLORS = ['var(--sl)', 'var(--warn)', 'var(--red)'];
function Donut({ rows }) {
  const total = sum(rows.map((r) => r.value));
  const C = 2 * Math.PI * 52;
  let offset = 0;
  return (
    <div className="ring">
      <svg viewBox="0 0 128 128" role="img" aria-label="Open pipeline by stage">
        <circle cx="64" cy="64" r="52" className="bg" />
        {total > 0 && rows.map((r, i) => {
          const len = (r.value / total) * C;
          const el = <circle key={r.label} cx="64" cy="64" r="52" className="fg" style={{ stroke: STAGE_COLORS[i] }} strokeLinecap="butt" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-offset} transform="rotate(-90 64 64)" />;
          offset += len;
          return el;
        })}
        <text x="64" y="70" textAnchor="middle" className="sm">{inrShort(total)}</text>
      </svg>
      <ul className="keys">{rows.map((r, i) => <li key={r.label}><i style={{ background: STAGE_COLORS[i] }} />{r.label}<b>{r.count}</b></li>)}</ul>
    </div>
  );
}

function Months({ rows }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="cols">
      {rows.map((r) => (
        <div className="col" key={r.month}>
          <span className="cv">{r.value ? inrShort(r.value) : ''}</span>
          <span className="cb"><i style={{ height: `${(r.value / max) * 100}%` }} /></span>
          <span className="cl">{new Date(`${r.month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' })}</span>
        </div>
      ))}
    </div>
  );
}

const Panel = ({ title, to, link, children }) => (
  <section className="panel"><h3>{title}{to && <Link to={to}>{link}</Link>}</h3>{children}</section>
);

function Attention({ to, n, label, tone }) {
  return <Link to={to} className={`tday ${n && tone ? tone : ''}`}><b>{n}</b><span>{label}</span></Link>;
}

export default function Home() {
  const { user, can } = useAuth();
  const dash = useFetch('/dashboard');
  const ins = useFetch('/insights');
  if ((dash.loading && !dash.data) || (ins.loading && !ins.data)) return <Loading />;
  const data = dash.data, x = ins.data;
  if (!data || !x) return <ErrorNote error={dash.error || ins.error} retry={() => { dash.reload(); ins.reload(); }} />;
  const { today: t, money: m, sales: s } = data;
  const month = new Date().toLocaleDateString('en-IN', { month: 'long' });
  const due = t.followups_today + t.followups_overdue;
  const stages = STAGES.slice(0, 3).map((st) => { const r = data.stages.find((v) => v.stage === st); return { label: st, value: r?.value || 0, count: r?.count || 0 }; });

  return (
    <>
      <header className="hero">
        <div>
          <p>{new Date(`${data.date}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          <h1>{greeting()}, {user.name.split(' ')[0]}</h1>
          <p>{due} follow-up{due === 1 ? '' : 's'} waiting and {t.tasks_due_today + t.tasks_overdue} task{t.tasks_due_today + t.tasks_overdue === 1 ? '' : 's'} due{m && m.overdue_amount > 0 ? `, with ${inrShort(m.overdue_amount)} overdue to collect` : ''}.</p>
        </div>
        <div className="quick">
          {can('leads.create') && <Link to="/leads?new=1"><Icon name="leads" />Add lead</Link>}
          {can('tasks.manage') && <Link to="/tasks?new=1"><Icon name="tasks" />New task</Link>}
          {can('quotes.manage.all', 'quotes.manage.own') && <Link to="/quotes"><Icon name="quotes" />Quotations</Link>}
          {can('invoices.manage') && <Link to="/invoices"><Icon name="invoices" />Billing</Link>}
          <button type="button" onClick={() => { dash.reload(); ins.reload(); }}>↻ Refresh</button>
        </div>
      </header>

      <div className="stats">
        {m && <Stat tone="g" to="/invoices" icon="invoices" label={`Collected in ${month}`} value={inrShort(m.collected_month)} note={`${inrShort(m.outstanding)} outstanding`} values={x.spark.collected} />}
        {m && <Stat tone="s" to="/customers" icon="customers" label="Monthly recurring" value={inrShort(m.mrr)} note={`+${inrShort(m.new_mrr_month)} new · ${m.active_customers} customers`} />}
        <Stat tone="r" to="/leads" icon="leads" label={`Leads in ${month}`} value={s.leads_month} note={`${sum(x.spark.leads)} in the last 14 days`} values={x.spark.leads} />
        <Stat tone="w" to="/calls" icon="calls" label="Calls, last 14 days" value={sum(x.spark.calls)} note={`${x.spark.calls.at(-1)} today`} values={x.spark.calls} />
        <Stat tone="s" to="/tasks" icon="tasks" label="Tasks done, 14 days" value={sum(x.spark.tasks)} note={`${t.tasks_open} still open`} values={x.spark.tasks} />
      </div>

      <div className="grid trio">
        <Panel title={`${month} sales target`} to="/performance" link="Report"><Ring done={x.target.won} target={x.target.target} /></Panel>
        <Panel title="Open pipeline" to="/deals" link="Deals"><Donut rows={stages} /></Panel>
        {x.collections && <Panel title="Money collected, 6 months" to="/dashboard?tab=overview" link="Overview"><Months rows={x.collections} /></Panel>}
      </div>

      <p className="eyebrow">Needs attention</p>
      <div className="todays">
        <Attention to="/leads" n={t.followups_today} label="follow-ups today" tone="w" />
        <Attention to="/leads" n={t.followups_overdue} label="follow-ups overdue" tone="r" />
        <Attention to="/leads" n={t.unassigned_leads} label="unassigned leads" tone="r" />
        <Attention to="/tasks" n={t.tasks_due_today} label="tasks due today" tone="w" />
        <Attention to="/tasks" n={t.tasks_overdue} label="tasks overdue" tone="r" />
        {m && <Attention to="/invoices" n={m.overdue_count} label="invoices overdue" tone="r" />}
        {data.quotes && <Attention to="/quotes?status=open" n={data.quotes.open} label="quotes awaiting reply" />}
        {data.quotes && <Attention to="/quotes?status=to_invoice" n={data.quotes.to_invoice} label="quotes to invoice" tone="w" />}
        {m && <Attention to="/invoices" n={m.unbilled_items} label={`charges to bill (${inrShort(m.unbilled_amount)})`} tone="w" />}
      </div>

      <div className="grid">
        <Panel title="Follow-ups due" to="/leads" link="Leads">
          {data.followups.length ? (
            <ul className="list">{data.followups.slice(0, 7).map((l) => <li key={l.id}><span><Link className="lnk" to={`/leads?open=${l.id}`}>{l.name}</Link><small>{[l.company, l.owner_name || 'Unassigned'].filter(Boolean).join(' · ')}</small></span><span className="ra">{l.phone && <a className="btn ghost sm" href={`tel:${l.phone.replace(/\s/g, '')}`}>Call</a>}<br /><Due date={l.next_follow_up} /></span></li>)}</ul>
          ) : <p className="none">No follow-ups due.</p>}
        </Panel>
        <Panel title="Upcoming meetings" to="/meetings" link="Calendar">
          {x.upcoming.length ? (
            <ul className="list">{x.upcoming.map((v) => <li key={v.id}><span>{v.client_name}<small>{v.assigned_name} · {v.mode}</small></span><span className="ra">{fmtDateTime(v.starts_at)}</span></li>)}</ul>
          ) : <p className="none">Nothing booked for the next 7 days.</p>}
        </Panel>
        <Panel title="Recent activity">
          {x.activity.length ? (
            <ul className="feed">{x.activity.map((a, i) => (
              <li key={i}><Avatar name={a.who} /><span><Link className="lnk" to={a.kind === 'payment' ? `/invoices/${a.ref}` : a.kind === 'lead' ? `/leads?open=${a.ref}` : `/customers/${a.ref}`}>{a.subject || 'Record'}</Link>
                <span className="txt">{a.text}</span><small>{a.who} · {fmtDateTime(a.at)}</small></span></li>
            ))}</ul>
          ) : <p className="none">No activity yet.</p>}
        </Panel>
        {m && <Panel title="Overdue payments" to="/invoices" link="Invoices">
          {data.overdue_invoices.length ? (
            <ul className="list">{data.overdue_invoices.map((i) => <li key={i.id}><span><Link className="lnk" to={`/invoices/${i.id}`}>{i.customer_name}</Link><small>{i.number}</small></span><span className="ra"><b className="red">{inr(i.balance)}</b><br /><Due date={i.due_date} /></span></li>)}</ul>
          ) : <p className="none">No overdue invoices.</p>}
        </Panel>}
        <Panel title="Due this week" to="/tasks" link="Tasks">
          {data.deadlines.length ? (
            <ul className="list">{data.deadlines.map((d) => <li key={`${d.kind}${d.id}`}><span>{d.title}<small>{d.kind === 'project' ? 'Project go-live' : 'Task'} · {d.sub}</small></span><Due date={d.due_date} /></li>)}</ul>
          ) : <p className="none">Nothing due this week.</p>}
        </Panel>
        <Panel title={`Top sellers, ${month}`} to={can('performance.view.all') ? '/performance' : null} link="Leaderboard">
          {x.sellers.length ? (
            <ol className="podium">{x.sellers.map((p, i) => <li key={p.id}><span className="rank">{i + 1}</span><Avatar name={p.name} /><span>{p.name}<small>{p.deals} deal{p.deals === 1 ? '' : 's'}</small></span><b>{inrShort(p.value)}</b></li>)}</ol>
          ) : <p className="none">No deals won yet this month.</p>}
        </Panel>
        <Panel title={`Leads by source, ${month}`}>
          <Bars rows={data.lead_sources.map((r) => ({ label: r.source, value: r.count, text: `${r.count}${r.converted ? ` · ${r.converted} won` : ''}` }))} empty="No leads this month yet." />
        </Panel>
        <Panel title="Open tasks per person">
          <Bars rows={data.workload.map((w) => ({ label: w.name, value: w.open, text: `${w.open} open${w.overdue ? ` · ${w.overdue} late` : ''}`, tone: w.overdue ? 'r' : '' }))} empty="No open tasks." />
        </Panel>
        <Panel title="Open tasks by priority" to="/tasks" link="Board">
          <Bars rows={['Urgent', 'High', 'Medium', 'Low'].map((p) => { const v = x.priorities.find((r) => r.priority === p)?.count || 0; return { label: p, value: v, text: String(v), tone: p === 'Urgent' ? 'r' : '' }; })} />
        </Panel>
        {m && <Panel title="Monthly revenue by service">
          <Bars rows={data.mrr_by_service.map((r) => ({ label: r.service, value: r.mrr, text: `${inrShort(r.mrr)} · ${r.customers}`, tone: 'g' }))} empty="No monthly packages yet." />
        </Panel>}
        {data.ending_packages.length > 0 && <Panel title="Packages ending in 30 days">
          <ul className="list">{data.ending_packages.map((p) => <li key={p.id}><span><Link className="lnk" to={`/customers/${p.customer_id}`}>{p.customer_name}</Link><small>{p.name}</small></span><span className="ra">{fmtDate(p.end_date)}<br /><Pill v="Active" label={`${inrShort(p.monthly_price)}/mo`} /></span></li>)}</ul>
        </Panel>}
      </div>
    </>
  );
}
