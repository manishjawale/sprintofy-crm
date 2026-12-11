// Extra home-screen data: trends, target progress, upcoming meetings, top sellers and recent activity.
import express from 'express';
import { many, one } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { ah } from '../util.js';
import { config } from '../config.js';

const router = express.Router();
const MONTH = `date_trunc('month', current_date)::date`;

/** One number per day for the last 14 days, oldest first. */
const daily = (sql) => many(
  `SELECT COALESCE(x.v, 0)::float AS v FROM generate_series(current_date - 13, current_date, '1 day') d
   LEFT JOIN (${sql}) x ON x.day = d::date ORDER BY d`).then((rows) => rows.map((r) => r.v));

router.get('/', requirePerm('dashboard.view'), ah(async (req, res) => {
  const finance = can(req.user, 'finance.view');
  const [leads, calls, tasks, collected, collections, target, sellers, upcoming, activity, priorities] = await Promise.all([
    daily(`SELECT created_at::date AS day, count(*) AS v FROM leads GROUP BY 1`),
    daily(`SELECT created_at::date AS day, count(*) AS v FROM calls GROUP BY 1`),
    daily(`SELECT completed_at::date AS day, count(*) AS v FROM tasks WHERE status = 'Done' GROUP BY 1`),
    finance ? daily(`SELECT paid_on AS day, sum(amount) AS v FROM payments GROUP BY 1`) : null,
    finance ? many(`SELECT to_char(m, 'YYYY-MM') AS month,
        COALESCE((SELECT sum(amount) FROM payments WHERE paid_on >= m AND paid_on < m + interval '1 month'), 0)::float AS value
      FROM generate_series(date_trunc('month', current_date) - interval '5 months', date_trunc('month', current_date), '1 month') m ORDER BY m`) : null,
    one(`SELECT
        (SELECT COALESCE(sum(monthly_target), 0) FROM users WHERE is_active AND role <> 'customer')::float AS target,
        (SELECT COALESCE(sum(value), 0) FROM deals WHERE stage = 'Won' AND closed_on >= ${MONTH})::float AS won`),
    many(`SELECT u.id, u.name, count(d.id)::int AS deals, sum(d.value)::float AS value
          FROM deals d JOIN users u ON u.id = d.owner_id
          WHERE d.stage = 'Won' AND d.closed_on >= ${MONTH} GROUP BY u.id ORDER BY value DESC LIMIT 5`),
    many(`SELECT m.id, m.starts_at, m.mode, u.name AS assigned_name, COALESCE(c.name, NULLIF(l.company, ''), l.name) AS client_name
          FROM meetings m JOIN users u ON u.id = m.assigned_to LEFT JOIN leads l ON l.id = m.lead_id LEFT JOIN customers c ON c.id = m.customer_id
          WHERE m.status = 'Scheduled' AND m.starts_at >= now() AND (m.starts_at AT TIME ZONE $1)::date <= (now() AT TIME ZONE $1)::date + 7
          ORDER BY m.starts_at LIMIT 6`, [config.tz]),
    many(`SELECT * FROM (
            SELECT CASE WHEN a.entity_type = 'lead' THEN 'lead' ELSE 'customer' END AS kind, a.entity_id AS ref, a.created_at AS at,
                   COALESCE(u.name, 'System') AS who, a.kind || ': ' || a.body AS text,
                   COALESCE(l.name, c.name, '') AS subject
              FROM activities a LEFT JOIN users u ON u.id = a.user_id
              LEFT JOIN leads l ON a.entity_type = 'lead' AND l.id = a.entity_id
              LEFT JOIN customers c ON a.entity_type = 'customer' AND c.id = a.entity_id
            ${finance ? `UNION ALL
            SELECT 'payment', i.id, p.created_at, COALESCE(u.name, 'System'), 'Payment of ₹' || to_char(p.amount, 'FM99,99,99,990') || ' on ' || i.number, c.name
              FROM payments p JOIN invoices i ON i.id = p.invoice_id JOIN customers c ON c.id = i.customer_id
              LEFT JOIN users u ON u.id = p.recorded_by` : ''}
          ) x ORDER BY at DESC LIMIT 10`),
    many(`SELECT priority, count(*)::int AS count FROM tasks WHERE status <> 'Done' GROUP BY priority`),
  ]);
  res.json({ spark: { leads, calls, tasks, collected }, collections, target, sellers, upcoming, activity, priorities });
}));

export default router;
