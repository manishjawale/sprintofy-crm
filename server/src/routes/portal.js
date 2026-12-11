// Customer portal: everything is filtered by the signed-in customer's own customer_id.
import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm } from '../auth.js';
import { ah, clean, idParam, notFound, bad } from '../util.js';
import { getCompany } from './settings.js';
import { ensureItems } from '../delivery.js';
import { range } from './delivery.js';

const router = express.Router();
router.use(requirePerm('portal.view'));

const cid = (req) => req.user.customer_id;

// Tasks a customer can see: marked "show to client" and belonging to one of their projects.
const VISIBLE_TASK = `t.client_visible AND t.project_id IN (SELECT id FROM projects WHERE customer_id = $1)`;

router.get('/overview', ah(async (req, res) => {
  const customer = await one('SELECT id, name, contact_name, email, phone, gstin, address, city, state FROM customers WHERE id = $1', [cid(req)]);
  if (!customer) throw notFound('Account');
  const [packages, projects, invoices, am, recent] = await Promise.all([
    many(`SELECT id, name, service, billing_type, one_time_price, monthly_price, start_date, end_date, status
          FROM customer_packages WHERE customer_id = $1 AND status <> 'Cancelled' ORDER BY (status = 'Active') DESC, start_date`, [cid(req)]),
    many(`SELECT p.id, p.name, p.service, p.status, p.progress, p.start_date, p.due_date, u.name AS manager_name,
            (SELECT count(*)::int FROM tasks t WHERE t.project_id = p.id AND t.client_visible) AS task_count,
            (SELECT count(*)::int FROM tasks t WHERE t.project_id = p.id AND t.client_visible AND t.status = 'Done') AS task_done
          FROM projects p LEFT JOIN users u ON u.id = p.manager_id WHERE p.customer_id = $1
          ORDER BY (p.status = 'Completed'), p.due_date NULLS LAST`, [cid(req)]),
    one(`SELECT COALESCE(SUM(total - paid_amount) FILTER (WHERE status IN ('Sent','Partially paid')), 0) AS outstanding,
                count(*) FILTER (WHERE status IN ('Sent','Partially paid') AND due_date < current_date)::int AS overdue
         FROM invoices WHERE customer_id = $1`, [cid(req)]),
    one(`SELECT u.name, u.email, u.phone FROM customers c JOIN users u ON u.id = c.account_manager_id WHERE c.id = $1`, [cid(req)]),
    many(`SELECT t.id, t.title, t.status, t.updated_at, p.name AS project_name FROM tasks t JOIN projects p ON p.id = t.project_id
          WHERE ${VISIBLE_TASK} ORDER BY t.updated_at DESC LIMIT 8`, [cid(req)]),
  ]);
  const qp = await one(`SELECT count(*)::int AS n FROM quotations WHERE customer_id = $1 AND status = 'Sent' AND valid_until >= current_date`, [cid(req)]);
  res.json({ customer, packages, projects, billing: invoices, account_manager: am, recent_tasks: recent, quotes_pending: qp.n });
}));

router.get('/tasks', ah(async (req, res) => {
  const params = [cid(req)];
  let extra = '';
  if (req.query.project_id) { params.push(Number(req.query.project_id) || 0); extra = ` AND t.project_id = $2`; }
  res.json(await many(
    `SELECT t.id, t.title, t.description, t.status, t.priority, t.due_date, t.completed_at, t.updated_at, p.name AS project_name, p.id AS project_id,
       (SELECT count(*)::int FROM task_comments k WHERE k.task_id = t.id AND NOT k.is_internal) AS comment_count
     FROM tasks t JOIN projects p ON p.id = t.project_id
     WHERE ${VISIBLE_TASK}${extra}
     ORDER BY (t.status = 'Done'), t.due_date NULLS LAST, t.id`, params));
}));

async function loadTask(req) {
  const t = await one(
    `SELECT t.id, t.title, t.description, t.status, t.priority, t.due_date, t.completed_at, t.created_at, p.name AS project_name
     FROM tasks t JOIN projects p ON p.id = t.project_id WHERE ${VISIBLE_TASK} AND t.id = $2`, [cid(req), idParam(req)]);
  if (!t) throw notFound('Task');
  return t;
}

router.get('/tasks/:id', ah(async (req, res) => {
  const t = await loadTask(req);
  t.comments = await many(
    `SELECT k.id, k.body, k.created_at, u.name AS user_name, (u.role = 'customer') AS from_customer
     FROM task_comments k LEFT JOIN users u ON u.id = k.user_id
     WHERE k.task_id = $1 AND NOT k.is_internal ORDER BY k.created_at, k.id`, [t.id]);
  res.json(t);
}));

router.post('/tasks/:id/comments', ah(async (req, res) => {
  const t = await loadTask(req);
  const d = clean(req.body, { body: { type: 'text', required: true, max: 3000, label: 'Comment' } });
  const k = await one('INSERT INTO task_comments (task_id, user_id, body, is_internal) VALUES ($1,$2,$3,false) RETURNING id, body, created_at', [t.id, req.user.id, d.body]);
  await one('UPDATE tasks SET updated_at = now() WHERE id = $1 RETURNING id', [t.id]);
  res.status(201).json({ ...k, user_name: req.user.name, from_customer: true });
}));

router.get('/invoices', ah(async (req, res) => {
  res.json(await many(
    `SELECT id, number, issue_date, due_date, status, total, paid_amount, (total - paid_amount) AS balance,
       (status IN ('Sent','Partially paid') AND due_date < current_date) AS is_overdue
     FROM invoices WHERE customer_id = $1 AND status NOT IN ('Draft','Cancelled') ORDER BY issue_date DESC, id DESC`, [cid(req)]));
}));

router.get('/invoices/:id', ah(async (req, res) => {
  const inv = await one(
    `SELECT i.*, (i.total - i.paid_amount) AS balance, (i.status IN ('Sent','Partially paid') AND i.due_date < current_date) AS is_overdue
     FROM invoices i WHERE i.id = $1 AND i.customer_id = $2 AND i.status NOT IN ('Draft','Cancelled')`, [idParam(req), cid(req)]);
  if (!inv) throw notFound('Invoice');
  inv.items = await many('SELECT description, quantity, rate, amount FROM invoice_items WHERE invoice_id = $1 ORDER BY sort, id', [inv.id]);
  inv.payments = await many('SELECT amount, paid_on, mode, reference FROM payments WHERE invoice_id = $1 ORDER BY paid_on', [inv.id]);
  inv.customer = await one('SELECT name, contact_name, email, phone, gstin, address, city, state FROM customers WHERE id = $1', [cid(req)]);
  inv.company = await getCompany();
  delete inv.created_by;
  res.json(inv);
}));

// ---- Delivery calendar: progress only, without staff names or internal notes ----
router.get('/delivery', ah(async (req, res) => {
  const { from, to } = range(req);
  await ensureItems(from, to);
  res.json({ items: await many(
    `SELECT i.id, i.period_start, i.period_end, i.seq, i.status, d.title, d.frequency, d.quantity, cp.name AS package_name
     FROM delivery_items i JOIN package_deliverables d ON d.id = i.deliverable_id JOIN customer_packages cp ON cp.id = i.customer_package_id
     WHERE cp.customer_id = $1 AND i.period_end >= $2 AND i.period_start <= $3
     ORDER BY i.period_start, array_position(ARRAY['daily','weekly','monthly'], d.frequency), d.sort, d.id, i.seq`, [cid(req), from, to]) });
}));

// ---- Quotations sent to this customer ----
const QUOTE_COLS = `id, number, title, client_name, contact_name, email, phone, address, gstin, issue_date, valid_until, status,
  tax_rate, discount_pct, subtotal, discount_amount, tax_amount, total, one_time_total, monthly_total, intro, terms,
  responded_at, responded_by, response_note, (status = 'Sent' AND valid_until < current_date) AS is_expired`;

router.get('/quotes', ah(async (req, res) => {
  res.json(await many(`SELECT ${QUOTE_COLS} FROM quotations WHERE customer_id = $1 AND status <> 'Draft' ORDER BY issue_date DESC, id DESC`, [cid(req)]));
}));

async function loadQuote(req) {
  const q = await one(`SELECT ${QUOTE_COLS} FROM quotations WHERE id = $1 AND customer_id = $2 AND status <> 'Draft'`, [idParam(req), cid(req)]);
  if (!q) throw notFound('Quotation');
  return q;
}

router.get('/quotes/:id', ah(async (req, res) => {
  const q = await loadQuote(req);
  q.items = await many('SELECT description, details, kind, quantity, rate, amount FROM quotation_items WHERE quotation_id = $1 ORDER BY sort, id', [q.id]);
  q.company = await getCompany();
  res.json(q);
}));

router.post('/quotes/:id/respond', ah(async (req, res) => {
  const q = await loadQuote(req);
  const d = clean(req.body, { status: { type: 'enum', values: ['Accepted', 'Rejected'], required: true }, note: { type: 'text', max: 1000 } });
  if (q.status !== 'Sent') throw bad(`This quotation is already ${q.status.toLowerCase()}.`);
  if (q.is_expired) throw bad('This quotation has expired. Please ask us for an updated one.');
  await tx(async (c) => {
    const r = await c.query(`UPDATE quotations SET status = $1, responded_at = now(), responded_by = $2, response_note = $3, updated_at = now()
                             WHERE id = $4 AND status = 'Sent' RETURNING id`, [d.status, req.user.name, d.note || '', q.id]);
    if (!r.rows.length) throw bad('This quotation was just updated. Please reload.');
    await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('customer',$1,$2,'Note',$3)`,
      [cid(req), req.user.id, `Quotation ${q.number} ${d.status.toLowerCase()} by ${req.user.name} in the portal${d.note ? `: ${d.note}` : ''}`]);
  });
  res.json({ ok: true, status: d.status });
}));

export default router;
