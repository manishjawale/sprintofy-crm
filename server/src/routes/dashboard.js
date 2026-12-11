// Owner's morning dashboard: today's work, money, sales and delivery on one page.
import express from 'express';
import { many, one } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { ah, money } from '../util.js';
import { today, config } from '../config.js';
import { billable } from './invoices.js';

const router = express.Router();

const OPEN_LEAD = `status NOT IN ('Converted','Lost')`;
const MONTH = `date_trunc('month', current_date)::date`;
const LAST_MONTH = `(date_trunc('month', current_date) - interval '1 month')::date`;

router.get('/', requirePerm('dashboard.view'), ah(async (req, res) => {
  const [todayBox, moneyBox, salesBox, leadSources, leadStatus, stages, mrrByService, followups, overdueInv, deadlines, workload, ending, unbilledRows] = await Promise.all([
    one(`SELECT
        (SELECT count(*)::int FROM leads WHERE ${OPEN_LEAD} AND next_follow_up = current_date) AS followups_today,
        (SELECT count(*)::int FROM leads WHERE ${OPEN_LEAD} AND next_follow_up < current_date) AS followups_overdue,
        (SELECT count(*)::int FROM leads WHERE created_at >= current_date) AS new_leads_today,
        (SELECT count(*)::int FROM leads WHERE created_at >= current_date - 1 AND created_at < current_date) AS new_leads_yesterday,
        (SELECT count(*)::int FROM leads WHERE owner_id IS NULL AND ${OPEN_LEAD}) AS unassigned_leads,
        (SELECT count(*)::int FROM tasks WHERE status <> 'Done' AND due_date = current_date) AS tasks_due_today,
        (SELECT count(*)::int FROM tasks WHERE status <> 'Done' AND due_date < current_date) AS tasks_overdue,
        (SELECT count(*)::int FROM tasks WHERE status <> 'Done') AS tasks_open,
        (SELECT count(*)::int FROM tasks WHERE status = 'Done' AND completed_at >= date_trunc('week', now())) AS tasks_done_week,
        (SELECT count(*)::int FROM projects WHERE status <> 'Completed') AS projects_active,
        (SELECT count(*)::int FROM projects WHERE status = 'On hold') AS projects_on_hold,
        (SELECT count(*)::int FROM projects WHERE status <> 'Completed' AND due_date < current_date) AS projects_late`),
    one(`SELECT
        (SELECT COALESCE(SUM(cp.monthly_price), 0) FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id
          WHERE cp.status = 'Active' AND c.status = 'Active') AS mrr,
        (SELECT count(*)::int FROM customers WHERE status = 'Active') AS active_customers,
        (SELECT count(*)::int FROM customers WHERE created_at >= ${MONTH}) AS new_customers_month,
        (SELECT COALESCE(SUM(monthly_price), 0) FROM customer_packages WHERE status <> 'Cancelled' AND start_date >= ${MONTH}) AS new_mrr_month,
        (SELECT COALESCE(SUM(one_time_price), 0) FROM customer_packages WHERE status <> 'Cancelled' AND start_date >= ${MONTH}) AS one_time_sold_month,
        (SELECT COALESCE(SUM(monthly_price), 0) FROM customer_packages WHERE status = 'Cancelled' AND end_date >= ${MONTH}) AS churned_mrr_month,
        (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE paid_on >= ${MONTH}) AS collected_month,
        (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE paid_on >= ${LAST_MONTH} AND paid_on < ${MONTH}) AS collected_last_month,
        (SELECT COALESCE(SUM(total), 0) FROM invoices WHERE status NOT IN ('Draft','Cancelled') AND issue_date >= ${MONTH}) AS invoiced_month,
        (SELECT COALESCE(SUM(total - paid_amount), 0) FROM invoices WHERE status IN ('Sent','Partially paid')) AS outstanding,
        (SELECT COALESCE(SUM(total - paid_amount), 0) FROM invoices WHERE status IN ('Sent','Partially paid') AND due_date < current_date) AS overdue_amount,
        (SELECT count(*)::int FROM invoices WHERE status IN ('Sent','Partially paid') AND due_date < current_date) AS overdue_count,
        (SELECT count(*)::int FROM invoices WHERE status = 'Draft') AS draft_invoices`),
    one(`SELECT
        COALESCE(SUM(value) FILTER (WHERE stage NOT IN ('Won','Lost')), 0) AS pipeline_value,
        COUNT(*) FILTER (WHERE stage NOT IN ('Won','Lost')) AS open_deals,
        COALESCE(SUM(value) FILTER (WHERE stage = 'Won' AND closed_on >= ${MONTH}), 0) AS won_month,
        COUNT(*) FILTER (WHERE stage = 'Won' AND closed_on >= ${MONTH}) AS won_month_count,
        COUNT(*) FILTER (WHERE stage = 'Won' AND closed_on >= date_trunc('quarter', current_date)::date) AS won_q,
        COUNT(*) FILTER (WHERE stage = 'Lost' AND closed_on >= date_trunc('quarter', current_date)::date) AS lost_q,
        (SELECT count(*)::int FROM leads WHERE created_at >= ${MONTH}) AS leads_month,
        (SELECT count(*)::int FROM leads WHERE status = 'Converted' AND converted_at >= ${MONTH}) AS leads_converted_month,
        (SELECT count(*)::int FROM leads WHERE ${OPEN_LEAD}) AS leads_open
      FROM deals`),
    many(`SELECT COALESCE(NULLIF(source, ''), 'Not set') AS source, count(*)::int AS count,
            count(*) FILTER (WHERE status = 'Converted')::int AS converted
          FROM leads WHERE created_at >= ${MONTH} GROUP BY 1 ORDER BY 2 DESC`),
    many(`SELECT status, count(*)::int AS count FROM leads WHERE ${OPEN_LEAD} GROUP BY status`),
    many(`SELECT stage, count(*)::int AS count, COALESCE(SUM(value), 0) AS value FROM deals WHERE stage NOT IN ('Won','Lost') GROUP BY stage`),
    many(`SELECT cp.service, COALESCE(SUM(cp.monthly_price), 0) AS mrr, count(DISTINCT cp.customer_id)::int AS customers
          FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id
          WHERE cp.status = 'Active' AND c.status = 'Active' GROUP BY cp.service ORDER BY 2 DESC`),
    many(`SELECT l.id, l.name, l.company, l.phone, l.status, l.next_follow_up, u.name AS owner_name
          FROM leads l LEFT JOIN users u ON u.id = l.owner_id
          WHERE l.${OPEN_LEAD} AND l.next_follow_up <= current_date ORDER BY l.next_follow_up, l.id LIMIT 12`),
    many(`SELECT i.id, i.number, c.name AS customer_name, (i.total - i.paid_amount) AS balance, i.due_date
          FROM invoices i JOIN customers c ON c.id = i.customer_id
          WHERE i.status IN ('Sent','Partially paid') AND i.due_date < current_date ORDER BY i.due_date LIMIT 10`),
    many(`SELECT * FROM (
            SELECT 'project' AS kind, id, name AS title, client_name AS sub, due_date FROM projects
              WHERE status <> 'Completed' AND due_date <= current_date + 7
            UNION ALL
            SELECT 'task', t.id, t.title,
              COALESCE((SELECT string_agg(u.name, ', ' ORDER BY u.name) FROM task_assignees a JOIN users u ON u.id = a.user_id WHERE a.task_id = t.id), 'Unassigned'),
              t.due_date FROM tasks t WHERE t.status <> 'Done' AND t.due_date <= current_date + 7
          ) x ORDER BY due_date, title LIMIT 12`),
    many(`SELECT u.id, u.name, COUNT(t.id)::int AS open, (COUNT(t.id) FILTER (WHERE t.due_date < current_date))::int AS overdue
          FROM users u JOIN task_assignees a ON a.user_id = u.id JOIN tasks t ON t.id = a.task_id AND t.status <> 'Done'
          WHERE u.is_active GROUP BY u.id ORDER BY open DESC, u.name LIMIT 10`),
    many(`SELECT cp.id, cp.name, cp.end_date, cp.monthly_price, c.id AS customer_id, c.name AS customer_name
          FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id
          WHERE cp.status = 'Active' AND cp.end_date IS NOT NULL AND cp.end_date <= current_date + 30 ORDER BY cp.end_date LIMIT 10`),
    billable(today().slice(0, 7)),
  ]);
  const quotes = await one(`SELECT
      count(*) FILTER (WHERE status = 'Sent' AND valid_until >= current_date)::int AS open,
      COALESCE(SUM(total) FILTER (WHERE status = 'Sent' AND valid_until >= current_date), 0) AS open_value,
      count(*) FILTER (WHERE status = 'Sent' AND valid_until BETWEEN current_date AND current_date + 3)::int AS expiring,
      count(*) FILTER (WHERE status = 'Accepted' AND invoice_id IS NULL)::int AS to_invoice,
      count(*) FILTER (WHERE status = 'Accepted' AND responded_at >= date_trunc('month', current_date))::int AS accepted_month
    FROM quotations`);
  if (!can(req.user, 'finance.view')) delete quotes.open_value;
  const meetingsToday = await many(`SELECT m.id, m.starts_at, m.duration_min, m.mode, m.status, u.name AS assigned_name,
      COALESCE(cu.name, NULLIF(l.company, ''), l.name) AS client_name
    FROM meetings m JOIN users u ON u.id = m.assigned_to LEFT JOIN leads l ON l.id = m.lead_id LEFT JOIN customers cu ON cu.id = m.customer_id
    WHERE (m.starts_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date AND m.status <> 'Cancelled' ORDER BY m.starts_at`, [config.tz]);
  const unbilledCustomers = new Set(unbilledRows.map((r) => r.customer_id)).size;
  const finance = can(req.user, 'finance.view');
  res.json({
    finance,
    date: today(),
    today: todayBox,
    money: !finance ? null : { ...moneyBox, unbilled_amount: money(unbilledRows.reduce((s, r) => s + Number(r.rate), 0)), unbilled_items: unbilledRows.length, unbilled_customers: unbilledCustomers },
    sales: salesBox,
    lead_sources: leadSources,
    lead_status: leadStatus,
    stages,
    mrr_by_service: finance ? mrrByService : [],
    followups,
    overdue_invoices: finance ? overdueInv : [],
    deadlines,
    workload,
    ending_packages: finance ? ending : [],
    quotes,
    meetings_today: meetingsToday,
  });
}));

export default router;
