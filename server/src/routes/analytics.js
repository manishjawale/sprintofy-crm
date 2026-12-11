// CEO dashboard analytics: filters (date range, service, salesperson), trends, breakdowns and projections.
import express from 'express';
import { many, one } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { ah, bad, money } from '../util.js';
import { today } from '../config.js';

const router = express.Router();

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));
const ym = (d) => d.slice(0, 7);
function addMonths(ymStr, n) {
  const [y, m] = ymStr.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
function monthsBetween(a, b) {
  const out = [];
  for (let m = a; m <= b && out.length < 60; m = addMonths(m, 1)) out.push(m);
  return out;
}
const PROB = { Qualified: 0.25, 'Proposal sent': 0.4, Negotiation: 0.7 };

router.get('/', requirePerm('dashboard.view'), ah(async (req, res) => {
  const t = today();
  const from = isDate(req.query.from) ? req.query.from : `${t.slice(0, 7)}-01`;
  const to = isDate(req.query.to) ? req.query.to : t;
  if (from > to) throw bad('The start date must be before the end date.');
  const service = req.query.service ? String(req.query.service).slice(0, 80) : null;
  const owner = req.query.owner_id ? Number(req.query.owner_id) || 0 : null;
  const finance = can(req.user, 'finance.view');
  const companyWide = !service && !owner;

  // Trend window: at least 6 months, ending with the selected end month.
  const trendFrom = [ym(from), addMonths(ym(to), -5)].sort()[0];
  const months = monthsBetween(trendFrom, ym(to));
  const tStart = `${trendFrom}-01`;
  const tEnd = `${addMonths(ym(to), 1)}-01`;

  // Shared filter fragments. $1 = service (or null), $2 = owner (or null)
  const F = [service, owner];
  const custOwner = `($2::int IS NULL OR c.account_manager_id = $2)`;
  const pkgService = `($1::text IS NULL OR cp.service = $1)`;

  const q = {
    revenueByMonth: many(
      `SELECT to_char(i.issue_date, 'YYYY-MM') AS m, COALESCE(SUM(ii.amount), 0) AS v
       FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id JOIN customers c ON c.id = i.customer_id
       LEFT JOIN customer_packages cp ON cp.id = ii.customer_package_id
       WHERE i.status NOT IN ('Draft','Cancelled') AND i.issue_date >= $3 AND i.issue_date < $4
         AND ($1::text IS NULL OR cp.service = $1) AND ${custOwner}
       GROUP BY 1`, [...F, tStart, tEnd]),
    collectedByMonth: many(
      `SELECT to_char(p.paid_on, 'YYYY-MM') AS m, COALESCE(SUM(p.amount), 0) AS v
       FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN customers c ON c.id = i.customer_id
       WHERE p.paid_on >= $3 AND p.paid_on < $4 AND ${custOwner}
         AND ($1::text IS NULL OR EXISTS (SELECT 1 FROM invoice_items ii JOIN customer_packages cp ON cp.id = ii.customer_package_id WHERE ii.invoice_id = i.id AND cp.service = $1))
       GROUP BY 1`, [...F, tStart, tEnd]),
    expensesByMonth: many(
      `SELECT to_char(expense_date, 'YYYY-MM') AS m, COALESCE(SUM(amount), 0) AS v FROM expenses
       WHERE expense_date >= $1 AND expense_date < $2 GROUP BY 1`, [tStart, tEnd]),
    mrrByMonth: many(
      `SELECT to_char(me, 'YYYY-MM') AS m, COALESCE(SUM(cp.monthly_price), 0) AS v
       FROM generate_series($3::date, ($4::date - interval '1 month'), interval '1 month') AS g(ms)
       CROSS JOIN LATERAL (SELECT (g.ms + interval '1 month' - interval '1 day')::date AS me) x
       LEFT JOIN customer_packages cp ON cp.start_date <= x.me AND (cp.end_date IS NULL OR cp.end_date > x.me)
         AND cp.status IN ('Active','Cancelled','Completed') AND cp.monthly_price > 0 AND ${pkgService}
         AND ($2::int IS NULL OR EXISTS (SELECT 1 FROM customers c WHERE c.id = cp.customer_id AND c.account_manager_id = $2))
       GROUP BY 1`, [...F, tStart, tEnd]),
    leadsByMonth: many(
      `SELECT to_char(created_at, 'YYYY-MM') AS m, count(*)::int AS v, count(*) FILTER (WHERE status = 'Converted')::int AS won
       FROM leads WHERE created_at >= $3 AND created_at < $4 AND ($1::text IS NULL OR service = $1) AND ($2::int IS NULL OR owner_id = $2)
       GROUP BY 1`, [...F, tStart, tEnd]),
    newCustByMonth: many(
      `SELECT to_char(created_at, 'YYYY-MM') AS m, count(*)::int AS v FROM customers c
       WHERE created_at >= $3 AND created_at < $4 AND ${custOwner}
         AND ($1::text IS NULL OR EXISTS (SELECT 1 FROM customer_packages cp WHERE cp.customer_id = c.id AND cp.service = $1))
       GROUP BY 1`, [...F, tStart, tEnd]),

    // ---- KPIs for the selected range [from, to] ----
    kpi: one(
      `SELECT
        (SELECT COALESCE(SUM(ii.amount), 0) FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id JOIN customers c ON c.id = i.customer_id
           LEFT JOIN customer_packages cp ON cp.id = ii.customer_package_id
          WHERE i.status NOT IN ('Draft','Cancelled') AND i.issue_date BETWEEN $3 AND $4 AND ($1::text IS NULL OR cp.service = $1) AND ${custOwner}) AS revenue,
        (SELECT COALESCE(SUM(p.amount), 0) FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN customers c ON c.id = i.customer_id
          WHERE p.paid_on BETWEEN $3 AND $4 AND ${custOwner}) AS collected,
        (SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE expense_date BETWEEN $3 AND $4) AS expenses,
        (SELECT COALESCE(SUM(gst_amount), 0) FROM expenses WHERE expense_date BETWEEN $3 AND $4) AS expense_gst,
        (SELECT COALESCE(SUM(cp.monthly_price), 0) FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id
          WHERE cp.status = 'Active' AND c.status = 'Active' AND ${pkgService} AND ${custOwner}) AS mrr_now,
        (SELECT COALESCE(SUM(cp.monthly_price), 0) FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id
          WHERE cp.start_date < $3 AND (cp.end_date IS NULL OR cp.end_date >= $3) AND cp.status IN ('Active','Cancelled','Completed') AND ${pkgService} AND ${custOwner}) AS mrr_start,
        (SELECT COALESCE(SUM(cp.one_time_price), 0) FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id
          WHERE cp.start_date BETWEEN $3 AND $4 AND cp.status <> 'Cancelled' AND ${pkgService} AND ${custOwner}) AS one_time_sold,
        (SELECT count(*)::int FROM customers c WHERE c.created_at::date BETWEEN $3 AND $4 AND ${custOwner}
           AND ($1::text IS NULL OR EXISTS (SELECT 1 FROM customer_packages cp WHERE cp.customer_id = c.id AND cp.service = $1))) AS new_customers,
        (SELECT count(*)::int FROM customers c WHERE c.status = 'Active' AND ${custOwner}
           AND ($1::text IS NULL OR EXISTS (SELECT 1 FROM customer_packages cp WHERE cp.customer_id = c.id AND cp.service = $1 AND cp.status = 'Active'))) AS active_customers,
        (SELECT COALESCE(SUM(i.total - i.paid_amount), 0) FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status IN ('Sent','Partially paid') AND ${custOwner}) AS outstanding,
        (SELECT COALESCE(SUM(i.total - i.paid_amount), 0) FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status IN ('Sent','Partially paid') AND i.due_date < current_date AND ${custOwner}) AS overdue,
        (SELECT COALESCE(SUM(value), 0) FROM deals WHERE stage = 'Won' AND closed_on BETWEEN $3 AND $4 AND ($1::text IS NULL OR service = $1) AND ($2::int IS NULL OR owner_id = $2)) AS won_value,
        (SELECT count(*)::int FROM deals WHERE stage = 'Won' AND closed_on BETWEEN $3 AND $4 AND ($1::text IS NULL OR service = $1) AND ($2::int IS NULL OR owner_id = $2)) AS won_count,
        (SELECT count(*)::int FROM deals WHERE stage = 'Lost' AND closed_on BETWEEN $3 AND $4 AND ($1::text IS NULL OR service = $1) AND ($2::int IS NULL OR owner_id = $2)) AS lost_count,
        (SELECT COALESCE(SUM(value), 0) FROM deals WHERE stage NOT IN ('Won','Lost') AND ($1::text IS NULL OR service = $1) AND ($2::int IS NULL OR owner_id = $2)) AS pipeline,
        (SELECT COALESCE(SUM(value * CASE stage WHEN 'Qualified' THEN 0.25 WHEN 'Proposal sent' THEN 0.4 WHEN 'Negotiation' THEN 0.7 ELSE 0 END), 0)
           FROM deals WHERE stage NOT IN ('Won','Lost') AND ($1::text IS NULL OR service = $1) AND ($2::int IS NULL OR owner_id = $2)) AS pipeline_weighted`,
      [...F, from, to]),

    // ---- Breakdowns ----
    revenueByService: many(
      `SELECT COALESCE(cp.service, 'Other / one-off') AS label, COALESCE(SUM(ii.amount), 0) AS value
       FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id JOIN customers c ON c.id = i.customer_id
       LEFT JOIN customer_packages cp ON cp.id = ii.customer_package_id
       WHERE i.status NOT IN ('Draft','Cancelled') AND i.issue_date BETWEEN $3 AND $4 AND ($1::text IS NULL OR cp.service = $1) AND ${custOwner}
       GROUP BY 1 ORDER BY 2 DESC`, [...F, from, to]),
    expensesByCategory: many(
      `SELECT category AS label, COALESCE(SUM(amount), 0) AS value FROM expenses WHERE expense_date BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 2 DESC`, [from, to]),
    leadsBySource: many(
      `SELECT COALESCE(NULLIF(source, ''), 'Not set') AS label, count(*)::int AS value, count(*) FILTER (WHERE status = 'Converted')::int AS won
       FROM leads WHERE created_at::date BETWEEN $3 AND $4 AND ($1::text IS NULL OR service = $1) AND ($2::int IS NULL OR owner_id = $2)
       GROUP BY 1 ORDER BY 2 DESC`, [...F, from, to]),
    funnel: one(
      `SELECT count(*)::int AS leads,
         count(*) FILTER (WHERE status <> 'New' OR last_contacted_at IS NOT NULL)::int AS contacted,
         count(*) FILTER (WHERE status IN ('Qualified','Converted') OR deal_id IS NOT NULL)::int AS qualified,
         count(*) FILTER (WHERE status = 'Converted')::int AS converted,
         count(*) FILTER (WHERE customer_id IS NOT NULL OR EXISTS (SELECT 1 FROM deals d WHERE d.id = leads.deal_id AND d.stage = 'Won'))::int AS customers
       FROM leads WHERE created_at::date BETWEEN $3 AND $4 AND ($1::text IS NULL OR service = $1) AND ($2::int IS NULL OR owner_id = $2)`, [...F, from, to]),
    topCustomers: many(
      `SELECT c.id, c.name AS label, COALESCE(SUM(ii.amount), 0) AS value
       FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id JOIN customers c ON c.id = i.customer_id
       LEFT JOIN customer_packages cp ON cp.id = ii.customer_package_id
       WHERE i.status NOT IN ('Draft','Cancelled') AND i.issue_date BETWEEN $3 AND $4 AND ($1::text IS NULL OR cp.service = $1) AND ${custOwner}
       GROUP BY c.id ORDER BY 3 DESC LIMIT 8`, [...F, from, to]),
    salesPeople: many(
      `SELECT u.id, u.name AS label,
         COALESCE((SELECT SUM(value) FROM deals d WHERE d.owner_id = u.id AND d.stage = 'Won' AND d.closed_on BETWEEN $3 AND $4 AND ($1::text IS NULL OR d.service = $1)), 0) AS value,
         (SELECT count(*)::int FROM leads l WHERE l.owner_id = u.id AND l.created_at::date BETWEEN $3 AND $4 AND ($1::text IS NULL OR l.service = $1)) AS leads,
         (SELECT count(*)::int FROM leads l WHERE l.owner_id = u.id AND l.status = 'Converted' AND l.converted_at::date BETWEEN $3 AND $4 AND ($1::text IS NULL OR l.service = $1)) AS converted,
         (SELECT COALESCE(SUM(cp.monthly_price), 0) FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id
           WHERE c.account_manager_id = u.id AND cp.start_date BETWEEN $3 AND $4 AND cp.status <> 'Cancelled' AND ($1::text IS NULL OR cp.service = $1)) AS new_mrr,
         u.monthly_target
       FROM users u WHERE u.is_active AND u.role <> 'customer' AND ($2::int IS NULL OR u.id = $2)
         AND (EXISTS (SELECT 1 FROM deals d WHERE d.owner_id = u.id) OR EXISTS (SELECT 1 FROM leads l WHERE l.owner_id = u.id) OR u.monthly_target > 0)
       ORDER BY 3 DESC, 1`, [...F, from, to]),
    pipelineStages: many(
      `SELECT stage AS label, count(*)::int AS count, COALESCE(SUM(value), 0) AS value FROM deals
       WHERE stage NOT IN ('Won','Lost') AND ($1::text IS NULL OR service = $1) AND ($2::int IS NULL OR owner_id = $2) GROUP BY 1`, F),

    // ---- Inputs for projections (next 6 months) ----
    activeSubs: many(
      `SELECT cp.monthly_price, cp.end_date FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id
       WHERE cp.status = 'Active' AND c.status = 'Active' AND cp.monthly_price > 0 AND ${pkgService} AND ${custOwner}`, F),
    openDeals: many(
      `SELECT value, stage, expected_close FROM deals WHERE stage NOT IN ('Won','Lost') AND ($1::text IS NULL OR service = $1) AND ($2::int IS NULL OR owner_id = $2)`, F),
    recurringExp: many(`SELECT amount, start_date, end_date FROM recurring_expenses WHERE is_active`),
    variableExp: one(
      `SELECT COALESCE(SUM(amount), 0) / 3.0 AS avg FROM expenses
       WHERE recurring_id IS NULL AND expense_date >= (date_trunc('month', current_date) - interval '3 months')::date AND expense_date < date_trunc('month', current_date)::date`),
  };

  const r = Object.fromEntries(await Promise.all(Object.entries(q).map(async ([k, p]) => [k, await p])));
  const series = (rows, key = 'v') => months.map((m) => Number(rows.find((x) => x.m === m)?.[key] || 0));

  // Projection: recurring revenue that is already contracted, weighted pipeline by expected close month,
  // recurring costs that are scheduled, and the average of non-recurring costs over the last 3 months.
  const thisMonth = ym(t);
  const future = Array.from({ length: 6 }, (_, i) => addMonths(thisMonth, i + 1));
  const projection = future.map((m) => {
    const start = `${m}-01`;
    const recurring = r.activeSubs.filter((s) => !s.end_date || s.end_date >= start).reduce((a, s) => a + Number(s.monthly_price), 0);
    const pipeline = r.openDeals.reduce((a, d) => {
      const close = d.expected_close && d.expected_close >= `${addMonths(thisMonth, 1)}-01` ? ym(d.expected_close) : addMonths(thisMonth, 1);
      return close === m ? a + Number(d.value) * (PROB[d.stage] || 0) : a;
    }, 0);
    const fixedCost = r.recurringExp.filter((e) => e.start_date <= `${m}-28` && (!e.end_date || e.end_date >= start)).reduce((a, e) => a + Number(e.amount), 0);
    return { month: m, recurring: money(recurring), pipeline: money(pipeline), fixed_costs: money(fixedCost), variable_costs: money(Number(r.variableExp.avg)) };
  });

  const k = r.kpi;
  const revenue = Number(k.revenue), expenses = Number(k.expenses);
  const closed = k.won_count + k.lost_count;
  const out = {
    filters: { from, to, service, owner_id: owner, company_wide: companyWide },
    finance,
    months,
    trend: {
      revenue: series(r.revenueByMonth),
      collected: series(r.collectedByMonth),
      expenses: companyWide ? series(r.expensesByMonth) : null,
      mrr: series(r.mrrByMonth),
      leads: series(r.leadsByMonth),
      leads_won: series(r.leadsByMonth, 'won'),
      new_customers: series(r.newCustByMonth),
    },
    kpi: {
      revenue, collected: Number(k.collected),
      expenses: companyWide ? expenses : null, expense_gst: companyWide ? Number(k.expense_gst) : null,
      profit: companyWide ? money(revenue - expenses) : null,
      margin: companyWide && revenue > 0 ? Math.round(((revenue - expenses) / revenue) * 1000) / 10 : null,
      mrr_now: Number(k.mrr_now), mrr_start: Number(k.mrr_start), one_time_sold: Number(k.one_time_sold),
      new_customers: k.new_customers, active_customers: k.active_customers,
      outstanding: Number(k.outstanding), overdue: Number(k.overdue),
      won_value: Number(k.won_value), won_count: k.won_count, lost_count: k.lost_count,
      win_rate: closed ? Math.round((k.won_count / closed) * 1000) / 10 : null,
      pipeline: Number(k.pipeline), pipeline_weighted: Number(k.pipeline_weighted),
      leads: r.funnel.leads, converted: r.funnel.converted,
      conversion: r.funnel.leads ? Math.round((r.funnel.converted / r.funnel.leads) * 1000) / 10 : null,
    },
    revenue_by_service: r.revenueByService,
    expenses_by_category: companyWide ? r.expensesByCategory : [],
    leads_by_source: r.leadsBySource,
    funnel: r.funnel,
    top_customers: r.topCustomers,
    sales_people: r.salesPeople,
    pipeline_stages: r.pipelineStages,
    projection: companyWide ? projection : projection.map((p) => ({ ...p, fixed_costs: null, variable_costs: null })),
  };

  // People without finance access see sales and delivery numbers only.
  if (!finance) {
    for (const key of ['revenue', 'collected', 'expenses', 'expense_gst', 'profit', 'margin', 'mrr_now', 'mrr_start', 'one_time_sold', 'outstanding', 'overdue']) out.kpi[key] = null;
    out.trend.revenue = out.trend.collected = out.trend.expenses = out.trend.mrr = null;
    out.revenue_by_service = []; out.expenses_by_category = []; out.top_customers = []; out.projection = [];
  }
  res.json(out);
}));

export default router;
