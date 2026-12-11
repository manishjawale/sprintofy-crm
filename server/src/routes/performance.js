import express from 'express';
import { many, one } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { ah, forbidden, notFound } from '../util.js';

const router = express.Router();

const PERIODS = { month: 1, quarter: 3, year: 12 };

// Probability used for the weighted pipeline.
const WEIGHT = `CASE d.stage WHEN 'Qualified' THEN 0.25 WHEN 'Proposal sent' THEN 0.4 WHEN 'Negotiation' THEN 0.7 ELSE 0 END`;

/** Per-person sales stats for the period. $1 = period name, optional $2 = user id. */
function statsSql(oneUser) {
  return `
  WITH p AS (
    SELECT date_trunc($1, current_date)::date AS start,
           (date_trunc($1, current_date) + make_interval(months => CASE $1 WHEN 'month' THEN 1 WHEN 'quarter' THEN 3 ELSE 12 END))::date AS finish
  )
  SELECT u.id AS user_id, u.name, u.title, u.role, u.monthly_target,
    COALESCE(SUM(d.value) FILTER (WHERE d.stage = 'Won' AND d.closed_on >= p.start AND d.closed_on < p.finish), 0) AS won_value,
    COUNT(d.id) FILTER (WHERE d.stage = 'Won' AND d.closed_on >= p.start AND d.closed_on < p.finish) AS won_count,
    COUNT(d.id) FILTER (WHERE d.stage = 'Lost' AND d.closed_on >= p.start AND d.closed_on < p.finish) AS lost_count,
    COALESCE(SUM(d.value) FILTER (WHERE d.stage NOT IN ('Won','Lost')), 0) AS pipeline_value,
    COUNT(d.id) FILTER (WHERE d.stage NOT IN ('Won','Lost')) AS open_count,
    COALESCE(SUM(d.value * ${WEIGHT}) FILTER (WHERE d.stage NOT IN ('Won','Lost')), 0) AS weighted_value,
    COUNT(d.id) FILTER (WHERE d.created_at >= p.start AND d.created_at < p.finish) AS new_count,
    COUNT(d.id) FILTER (WHERE d.stage NOT IN ('Won','Lost') AND d.expected_close < current_date) AS overdue_count,
    (SELECT count(*)::int FROM leads l WHERE l.owner_id = u.id AND l.created_at >= p.start AND l.created_at < p.finish) AS leads_new,
    (SELECT count(*)::int FROM leads l WHERE l.owner_id = u.id AND l.status = 'Converted' AND l.converted_at >= p.start AND l.converted_at < p.finish) AS leads_converted,
    (SELECT count(*)::int FROM leads l WHERE l.owner_id = u.id AND l.status NOT IN ('Converted','Lost')) AS leads_open,
    (SELECT count(*)::int FROM leads l WHERE l.owner_id = u.id AND l.status NOT IN ('Converted','Lost') AND l.next_follow_up < current_date) AS followups_overdue,
    (SELECT count(*)::int FROM customers c WHERE c.account_manager_id = u.id AND c.created_at >= p.start AND c.created_at < p.finish) AS new_customers,
    (SELECT COALESCE(SUM(cp.monthly_price), 0) FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id
      WHERE c.account_manager_id = u.id AND cp.status <> 'Cancelled' AND cp.start_date >= p.start AND cp.start_date < p.finish) AS new_mrr,
    (SELECT COALESCE(SUM(cp.one_time_price), 0) FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id
      WHERE c.account_manager_id = u.id AND cp.status <> 'Cancelled' AND cp.start_date >= p.start AND cp.start_date < p.finish) AS new_one_time
  FROM users u CROSS JOIN p
  LEFT JOIN deals d ON d.owner_id = u.id
  WHERE ${oneUser ? `u.id = $2 AND u.role <> 'customer'` : `u.is_active AND u.role NOT IN ('customer') AND (
        EXISTS (SELECT 1 FROM roles r WHERE r.key = u.role AND r.key <> 'admin' AND ('deals.create' = ANY(r.permissions) OR 'leads.create' = ANY(r.permissions)) AND NOT ('deals.view.all' = ANY(r.permissions)))
        OR 'deals.create' = ANY(u.extra_permissions)
        OR EXISTS (SELECT 1 FROM deals x WHERE x.owner_id = u.id))`}
  GROUP BY u.id, p.start, p.finish
  ORDER BY won_value DESC, pipeline_value DESC, u.name`;
}

function decorate(row, months) {
  const target = Number(row.monthly_target) * months;
  const closed = row.won_count + row.lost_count;
  return {
    ...row,
    target,
    achievement: target > 0 ? Math.round((row.won_value / target) * 1000) / 10 : null,
    win_rate: closed ? Math.round((row.won_count / closed) * 1000) / 10 : null,
    avg_deal: row.won_count ? Math.round(row.won_value / row.won_count) : 0,
  };
}

async function periodInfo(period) {
  return one(
    `SELECT date_trunc($1, current_date)::date AS start,
            ((date_trunc($1, current_date) + make_interval(months => CASE $1 WHEN 'month' THEN 1 WHEN 'quarter' THEN 3 ELSE 12 END))::date - 1) AS "end"`,
    [period],
  );
}

const periodOf = (req) => (PERIODS[req.query.period] ? req.query.period : 'month');

router.get('/leaderboard', requirePerm('performance.view.all'), ah(async (req, res) => {
  const period = periodOf(req);
  const rows = await many(statsSql(false), [period]);
  res.json({ period: { name: period, ...(await periodInfo(period)) }, rows: rows.map((r) => decorate(r, PERIODS[period])) });
}));

// /api/performance/me or /api/performance/:userId
router.get('/:userId', requirePerm('performance.view.own', 'performance.view.all'), ah(async (req, res) => {
  const userId = req.params.userId === 'me' ? req.user.id : Number(req.params.userId);
  if (!Number.isInteger(userId)) throw notFound('User');
  if (userId !== req.user.id && !can(req.user, 'performance.view.all')) throw forbidden('You can only see your own performance.');
  const period = periodOf(req);
  const row = await one(statsSql(true), [period, userId]);
  if (!row) throw notFound('User');

  const [trend, stages, services, recent, info] = await Promise.all([
    many(
      `SELECT to_char(m, 'YYYY-MM') AS month, COALESCE(SUM(d.value), 0) AS won_value, COUNT(d.id) AS won_count
       FROM generate_series(date_trunc('month', current_date) - interval '5 months', date_trunc('month', current_date), interval '1 month') AS m
       LEFT JOIN deals d ON d.owner_id = $1 AND d.stage = 'Won' AND d.closed_on >= m::date AND d.closed_on < (m + interval '1 month')::date
       GROUP BY m ORDER BY m`,
      [userId],
    ),
    many(
      `SELECT stage, COUNT(*) AS count, COALESCE(SUM(value), 0) AS value FROM deals
       WHERE owner_id = $1 AND stage NOT IN ('Won','Lost') GROUP BY stage`,
      [userId],
    ),
    many(
      `SELECT service, COUNT(*) AS count, COALESCE(SUM(value), 0) AS value FROM deals
       WHERE owner_id = $1 AND stage = 'Won' AND closed_on >= date_trunc($2, current_date)::date GROUP BY service ORDER BY value DESC`,
      [userId, period],
    ),
    many(
      `SELECT id, title, client_name, stage, value, expected_close, closed_on, updated_at FROM deals
       WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 6`,
      [userId],
    ),
    periodInfo(period),
  ]);
  res.json({ period: { name: period, ...info }, stats: decorate(row, PERIODS[period]), trend, stages, services, recent });
}));

export default router;
