import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm } from '../auth.js';
import { ah, clean, idParam, bad, notFound, money } from '../util.js';
import { assertLookup, canonical } from '../lookups.js';
import { today } from '../config.js';

const router = express.Router();
router.use(requirePerm('expenses.view', 'expenses.manage'));
const manage = requirePerm('expenses.manage');

const spec = {
  expense_date: { type: 'date', required: true, label: 'Date' },
  category: { type: 'string', required: true, max: 80 },
  description: { type: 'string', max: 300 },
  vendor: { type: 'string', max: 120 },
  amount: { type: 'number', required: true, min: 0.01, label: 'Amount' },
  gst_amount: { type: 'number', min: 0, label: 'GST' },
  payment_mode: { type: 'string', max: 80, label: 'Payment mode' },
  reference: { type: 'string', max: 120 },
  project_id: { type: 'id', label: 'Project' },
  customer_id: { type: 'id', label: 'Customer' },
};
const recSpec = {
  name: { type: 'string', required: true, max: 120, label: 'Name' },
  category: { type: 'string', required: true, max: 80 },
  vendor: { type: 'string', max: 120 },
  amount: { type: 'number', required: true, min: 0.01, label: 'Amount' },
  gst_amount: { type: 'number', min: 0, label: 'GST' },
  day_of_month: { type: 'int', min: 1, maxN: 28, label: 'Day of month' },
  payment_mode: { type: 'string', max: 80, label: 'Payment mode' },
  start_date: { type: 'date', label: 'Start date' },
  end_date: { type: 'date', label: 'End date' },
  is_active: { type: 'bool' },
  notes: { type: 'string', max: 500 },
};

async function checkLists(d, cur = {}) {
  if (d.category) { await assertLookup('expense_category', d.category, cur.category); d.category = await canonical('expense_category', d.category); }
  if (d.payment_mode) { await assertLookup('payment_mode', d.payment_mode, cur.payment_mode); d.payment_mode = await canonical('payment_mode', d.payment_mode); }
  if (d.project_id && !(await one('SELECT 1 AS x FROM projects WHERE id = $1', [d.project_id]))) throw bad('Project not found.');
  if (d.customer_id && !(await one('SELECT 1 AS x FROM customers WHERE id = $1', [d.customer_id]))) throw bad('Customer not found.');
  if (d.amount != null) d.amount = money(d.amount);
  if (d.gst_amount != null) d.gst_amount = money(d.gst_amount);
}

const LIST = `
  SELECT e.*, (e.amount + e.gst_amount) AS total, p.name AS project_name, c.name AS customer_name, u.name AS created_by_name
  FROM expenses e LEFT JOIN projects p ON p.id = e.project_id LEFT JOIN customers c ON c.id = e.customer_id LEFT JOIN users u ON u.id = e.created_by`;

function filters(q) {
  const where = [], params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '')) where.push(`e.expense_date >= ${p(q.from)}`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) where.push(`e.expense_date <= ${p(q.to)}`);
  if (q.category) where.push(`e.category = ${p(String(q.category))}`);
  if (q.q) { const s = p(`%${String(q.q).slice(0, 100)}%`); where.push(`(e.description ILIKE ${s} OR e.vendor ILIKE ${s} OR e.reference ILIKE ${s})`); }
  return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

router.get('/', ah(async (req, res) => {
  const { where, params } = filters(req.query);
  const [rows, byCat, totals] = await Promise.all([
    many(`${LIST} ${where} ORDER BY e.expense_date DESC, e.id DESC LIMIT 3000`, params),
    many(`SELECT e.category, COALESCE(SUM(e.amount), 0) AS amount, count(*)::int AS count FROM expenses e ${where} GROUP BY e.category ORDER BY 2 DESC`, params),
    one(`SELECT COALESCE(SUM(e.amount), 0) AS amount, COALESCE(SUM(e.gst_amount), 0) AS gst, count(*)::int AS count FROM expenses e ${where}`, params),
  ]);
  res.json({ rows, by_category: byCat, totals });
}));

router.post('/', manage, ah(async (req, res) => {
  const d = clean(req.body, spec);
  await checkLists(d);
  const r = await one(
    `INSERT INTO expenses (expense_date, category, description, vendor, amount, gst_amount, payment_mode, reference, project_id, customer_id, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [d.expense_date, d.category, d.description || '', d.vendor || '', d.amount, d.gst_amount || 0, d.payment_mode || '', d.reference || '', d.project_id ?? null, d.customer_id ?? null, req.user.id]);
  res.status(201).json(await one(`${LIST} WHERE e.id = $1`, [r.id]));
}));

// ---- Recurring expenses (salaries, rent, tools…) ----
router.get('/recurring', ah(async (req, res) => {
  res.json(await many(`SELECT r.*, (r.amount + r.gst_amount) AS total,
      (SELECT max(period) FROM expenses e WHERE e.recurring_id = r.id) AS last_period
    FROM recurring_expenses r ORDER BY r.is_active DESC, r.category, r.name`));
}));

router.post('/recurring', manage, ah(async (req, res) => {
  const d = clean(req.body, recSpec);
  await checkLists(d);
  const r = await one(
    `INSERT INTO recurring_expenses (name, category, vendor, amount, gst_amount, day_of_month, payment_mode, start_date, end_date, is_active, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [d.name, d.category, d.vendor || '', d.amount, d.gst_amount || 0, d.day_of_month || 1, d.payment_mode || '', d.start_date || today(), d.end_date ?? null, d.is_active ?? true, d.notes || '', req.user.id]);
  res.status(201).json(r);
}));

router.put('/recurring/:id', manage, ah(async (req, res) => {
  const id = idParam(req);
  const cur = await one('SELECT * FROM recurring_expenses WHERE id = $1', [id]);
  if (!cur) throw notFound('Recurring expense');
  const d = clean(req.body, recSpec, { partial: true });
  if (d.start_date === null) delete d.start_date;
  await checkLists(d, cur);
  const keys = Object.keys(d);
  if (keys.length) await one(`UPDATE recurring_expenses SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE id = $${keys.length + 1} RETURNING id`, [...keys.map((k) => d[k]), id]);
  res.json(await one('SELECT *, (amount + gst_amount) AS total FROM recurring_expenses WHERE id = $1', [id]));
}));

router.delete('/recurring/:id', manage, ah(async (req, res) => {
  const r = await one('DELETE FROM recurring_expenses WHERE id = $1 RETURNING id', [idParam(req)]);
  if (!r) throw notFound('Recurring expense');
  res.json({ ok: true });
}));

const periodOk = (p) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p || ''));
async function dueRecurring(period) {
  return many(
    `SELECT r.* FROM recurring_expenses r
     WHERE r.is_active AND r.start_date <= ($1::date + interval '1 month' - interval '1 day')::date
       AND (r.end_date IS NULL OR r.end_date >= $1::date)
       AND NOT EXISTS (SELECT 1 FROM expenses e WHERE e.recurring_id = r.id AND e.period = $2)
     ORDER BY r.category, r.name`, [`${period}-01`, period]);
}

router.get('/recurring/preview', ah(async (req, res) => {
  const period = periodOk(req.query.period) ? req.query.period : today().slice(0, 7);
  const rows = await dueRecurring(period);
  res.json({ period, rows, total: money(rows.reduce((s, r) => s + Number(r.amount) + Number(r.gst_amount), 0)) });
}));

router.post('/recurring/run', manage, ah(async (req, res) => {
  const period = req.body?.period;
  if (!periodOk(period)) throw bad('Choose a month (YYYY-MM).');
  const only = Array.isArray(req.body.ids) ? req.body.ids.map(Number) : null;
  const created = await tx(async (c) => {
    const rows = (await dueRecurring(period)).filter((r) => !only || only.includes(r.id));
    for (const r of rows) {
      await c.query(
        `INSERT INTO expenses (expense_date, category, description, vendor, amount, gst_amount, payment_mode, recurring_id, period, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
        [`${period}-${String(r.day_of_month).padStart(2, '0')}`, r.category, r.name, r.vendor, r.amount, r.gst_amount, r.payment_mode, r.id, period, req.user.id]);
    }
    return rows.length;
  });
  res.status(201).json({ period, created });
}));

router.put('/:id', manage, ah(async (req, res) => {
  const id = idParam(req);
  const cur = await one('SELECT * FROM expenses WHERE id = $1', [id]);
  if (!cur) throw notFound('Expense');
  const d = clean(req.body, spec, { partial: true });
  await checkLists(d, cur);
  const keys = Object.keys(d);
  if (keys.length) await one(`UPDATE expenses SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE id = $${keys.length + 1} RETURNING id`, [...keys.map((k) => d[k]), id]);
  res.json(await one(`${LIST} WHERE e.id = $1`, [id]));
}));

router.delete('/:id', manage, ah(async (req, res) => {
  const r = await one('DELETE FROM expenses WHERE id = $1 RETURNING id', [idParam(req)]);
  if (!r) throw notFound('Expense');
  res.json({ ok: true });
}));

export default router;
