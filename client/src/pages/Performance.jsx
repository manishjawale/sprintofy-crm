import React, { useState } from 'react';
import { useAuth, useFetch, useToast, Link } from '../core.jsx';
import { put } from '../api.js';
import { OPEN_STAGES, inr, inrShort, monthLabel, fmtDate } from '../lib.js';
import { Bars, Pill, Loading, ErrorNote, PageHead, Empty, Avatar } from '../ui.jsx';

const PERIODS = [['month', 'This month'], ['quarter', 'This quarter'], ['year', 'This year']];

function PeriodSwitch({ value, onChange }) {
  return (
    <div className="seg" role="group" aria-label="Period">
      {PERIODS.map(([v, l]) => <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

export default function Performance({ params }) {
  const { can } = useAuth();
  const [period, setPeriod] = useState('month');
  if (params.id) return <Person id={params.id} period={period} setPeriod={setPeriod} />;
  if (can('performance.view.all')) return <Leaderboard period={period} setPeriod={setPeriod} />;
  return <Person id="me" period={period} setPeriod={setPeriod} />;
}

function Leaderboard({ period, setPeriod }) {
  const { data, error, loading, reload } = useFetch(`/performance/leaderboard?period=${period}`);
  const rows = data?.rows || [];
  const total = rows.reduce((s, r) => s + r.won_value, 0);
  const target = rows.reduce((s, r) => s + r.target, 0);
  return (
    <>
      <PageHead title="Sales performance"
        sub={data ? `${inrShort(total)} won ${period === 'month' ? 'this month' : period === 'quarter' ? 'this quarter' : 'this year'}${target ? ` against a team target of ${inrShort(target)}` : ''}. Click a name for their full report.` : ''}>
        <PeriodSwitch value={period} onChange={setPeriod} />
      </PageHead>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : !rows.length ? <Empty title="No sales people yet">Add users with the Sales role, or assign deals to someone.</Empty> : (
        <table className="stack">
          <thead><tr><th>#</th><th>Person</th><th className="num">Won</th><th>Target</th><th className="num">Deals won</th><th className="num">Win rate</th><th className="num">Open pipeline</th><th className="num">Leads (new / won)</th><th className="num">New MRR</th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.user_id}>
                <td data-l="Rank" className="num">{i + 1}</td>
                <td data-l="Person"><span className="pp"><Avatar name={r.name} /><span><Link className="lnk" to={`/performance/${r.user_id}`}>{r.name}</Link><small>{r.title}</small></span></span></td>
                <td data-l="Won" className="num"><b>{inrShort(r.won_value)}</b></td>
                <td data-l="Target">{r.target ? <Meter pct={r.achievement} label={`${r.achievement}% of ${inrShort(r.target)}`} /> : <span className="mut">No target</span>}</td>
                <td data-l="Deals won" className="num">{r.won_count}</td>
                <td data-l="Win rate" className="num">{r.win_rate == null ? '—' : `${r.win_rate}%`}</td>
                <td data-l="Open pipeline" className="num">{inrShort(r.pipeline_value)} <small className="mut">({r.open_count})</small></td>
                <td data-l="Leads" className="num">{r.leads_new} / {r.leads_converted}{r.followups_overdue > 0 && <small className="red">{r.followups_overdue} overdue</small>}</td>
                <td data-l="New MRR" className="num">{r.new_mrr ? inrShort(r.new_mrr) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

const Meter = ({ pct, label }) => (
  <span className="meter"><span className="mt"><i className={pct >= 100 ? 'g' : ''} style={{ width: `${Math.min(100, pct || 0)}%` }} /></span><small>{label}</small></span>
);

function Person({ id, period, setPeriod }) {
  const { can, user } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useFetch(`/performance/${id}?period=${period}`);
  const [target, setTarget] = useState(null);
  const s = data?.stats;
  const mine = id === 'me' || Number(id) === user.id;
  const pLabel = { month: 'this month', quarter: 'this quarter', year: 'this year' }[period];

  const saveTarget = async (e) => {
    e.preventDefault();
    try { await put(`/users/${s.user_id}`, { monthly_target: Number(target) || 0 }); toast('Target updated'); setTarget(null); reload(); }
    catch (err) { toast(err.message, 'bad'); }
  };

  return (
    <>
      {can('performance.view.all') && <Link className="back" to="/performance">← All sales people</Link>}
      <PageHead title={!s ? 'Performance' : mine ? 'My performance' : s.name}
        sub={s ? `${inrShort(s.won_value)} won ${pLabel}${s.target ? ` — ${s.achievement}% of the ${inrShort(s.target)} target` : ''}.` : ''}>
        <PeriodSwitch value={period} onChange={setPeriod} />
      </PageHead>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Loading /> : s && (
        <>
          <div className="kpis">
            <div className="kpi"><span className="l">Won {pLabel}</span><b>{inrShort(s.won_value)}</b>
              {s.target ? <Meter pct={s.achievement} label={`${s.achievement}% of ${inrShort(s.target)} target`} /> : <span>No target set</span>}</div>
            <div className="kpi"><span className="l">Deals won</span><b>{s.won_count}</b><span>avg {inrShort(s.avg_deal)}</span></div>
            <div className="kpi"><span className="l">Win rate</span><b>{s.win_rate == null ? '—' : `${s.win_rate}%`}</b><span>{s.won_count} won · {s.lost_count} lost</span></div>
            <div className="kpi"><span className="l">Open pipeline</span><b>{inrShort(s.pipeline_value)}</b><span>{inrShort(s.weighted_value)} weighted · {s.open_count} deals</span></div>
            <div className="kpi"><span className="l">New deals added</span><b>{s.new_count}</b><span>{pLabel}</span></div>
            <div className="kpi"><span className="l">Past expected close</span><b className={s.overdue_count ? 'red' : ''}>{s.overdue_count}</b><span>open deals to follow up</span></div>
          </div>

          <div className="kpis">
            <div className="kpi"><span className="l">Open leads</span><b>{s.leads_open}</b><span>{s.followups_overdue ? <span className="red">{s.followups_overdue} follow-ups overdue</span> : 'no overdue follow-ups'}</span></div>
            <div className="kpi"><span className="l">New leads {pLabel}</span><b>{s.leads_new}</b><span>{s.leads_converted} converted</span></div>
            <div className="kpi"><span className="l">New customers</span><b>{s.new_customers}</b><span>{pLabel}</span></div>
            <div className="kpi"><span className="l">New monthly revenue</span><b>{inrShort(s.new_mrr)}</b><span>+ {inrShort(s.new_one_time)} one-time</span></div>
          </div>

          {can('targets.set') && (
            <div className="tools">
              {target === null ? <button className="btn ghost sm" onClick={() => setTarget(String(s.monthly_target || ''))}>Set monthly target ({inrShort(s.monthly_target)})</button> : (
                <form className="acts" onSubmit={saveTarget}>
                  <label className="fld inline"><span>Monthly target (₹)</span><input type="number" min="0" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
                  <button className="btn sm">Save</button><button type="button" className="btn ghost sm" onClick={() => setTarget(null)}>Cancel</button>
                </form>
              )}
            </div>
          )}

          <div className="grid">
            <div className="panel">
              <h3>Won per month</h3>
              <div className="cols" role="img" aria-label="Won value for the last six months">
                {data.trend.map((m) => {
                  const max = Math.max(1, ...data.trend.map((x) => x.won_value), s.monthly_target || 0);
                  return (
                    <div key={m.month} className="col">
                      <span className="cv">{m.won_value ? inrShort(m.won_value) : ''}</span>
                      <span className="cb">
                        {s.monthly_target > 0 && <i className="tg" style={{ bottom: `${(s.monthly_target / max) * 100}%` }} />}
                        <i className={m.won_value >= s.monthly_target && s.monthly_target ? 'g' : ''} style={{ height: `${(m.won_value / max) * 100}%` }} />
                      </span>
                      <span className="cl">{monthLabel(m.month)}</span>
                    </div>
                  );
                })}
              </div>
              {s.monthly_target > 0 && <p className="mut small">Dashed line: monthly target of {inrShort(s.monthly_target)}.</p>}
            </div>
            <div className="panel">
              <h3>Open deals by stage</h3>
              <Bars rows={OPEN_STAGES.map((st) => { const r = data.stages.find((x) => x.stage === st); return { label: st, value: r?.value || 0, text: `${inrShort(r?.value || 0)} · ${r?.count || 0}` }; })} />
            </div>
            <div className="panel">
              <h3>Won by service, {pLabel}</h3>
              <Bars rows={data.services.map((r) => ({ label: r.service, value: r.value, text: inrShort(r.value), tone: 'g' }))} empty="Nothing won yet in this period." />
            </div>
          </div>

          <div className="sec">
            <h3>Recently updated deals</h3>
            {data.recent.length ? (
              <ul className="list">
                {data.recent.map((d) => (
                  <li key={d.id}><span>{d.title}<small>{d.client_name}</small></span><span className="acts"><Pill v={d.stage} /> <b>{inr(d.value)}</b></span></li>
                ))}
              </ul>
            ) : <p className="none">No deals yet.{mine && can('deals.create') && <> <Link to="/deals" className="lnk">Add your first deal</Link></>}</p>}
            {mine && <p className="mut small">Updated {fmtDate(new Date().toISOString())}. Numbers count deals you own; a deal counts as won on the date it moved to Won.</p>}
          </div>
        </>
      )}
    </>
  );
}
