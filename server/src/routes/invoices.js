import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm } from '../auth.js';
import { ah, clean, idParam, bad, notFound, money } from '../util.js';
import { assertLookup } from '../lookups.js';
import { today } from '../config.js';
import { getCompany } from './settings.js';

const router = express.Router();
router.use(requirePerm('invoices.view', 'invoices.manage'));
const manage = requirePerm('invoices.manage');

const itemSpec = {
  description: { type: 'string', required: true, max: 300 },
  quantity: { type: 'number', min: 0.01 },
  rate: { type: 'number', min: 0, required: true },
  customer_package_id: { type: 'id' },
  kind: { type: 'enum', values: ['one_time', 'monthly', 'other'] },
  period: { type: 'string', max: 7 },
};
const invSpec = {
  customer_id: { type: 'id', required: true, label: 'Customer' },
  issue_date: { type: 'date', label: 'Issue date' },
  due_date: { type: 'date', label: 'Due date' },
  tax_rate: { type: 'number', min: 0, maxN: 100, label: 'GST %' },
  notes: { type: 'text', max: 2000 },
};

const LIST = `
  SELECT i.*, c.name AS customer_name, (i.total - i.paid_amount) AS balance,
    (i.status IN ('Sent','Partially paid') AND i.due_date < current_date) AS is_overdue
  FROM invoices i JOIN customers c ON c.id = i.customer_id`;

const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

async function nextNumber(c, prefix, issueDate) {
  await c.query('LOCK TABLE invoices IN SHARE ROW EXCLUSIVE MODE');
  const stem = `${prefix}-${issueDate.slice(0, 4)}-`;
  const r = await c.query(
    `SELECT COALESCE(MAX(substring(number from '([0-9]+)$')::int), 0) + 1 AS n FROM invoices WHERE number LIKE $1`, [`${stem}%`]);
  return `${stem}${String(r.rows[0].n).padStart(4, '0')}`;
}

/** Recompute totals and payment status from items and payments. */
export async function recalc(c, id) {
  await c.query(
    `UPDATE invoices i SET
       subtotal = s.sub,
       tax_amount = round(s.sub * i.tax_rate / 100, 2),
       total = s.sub + round(s.sub * i.tax_rate / 100, 2),
       paid_amount = p.paid,
       status = CASE
         WHEN i.status IN ('Draft','Cancelled') THEN i.status
         WHEN p.paid > 0 AND p.paid >= s.sub + round(s.sub * i.tax_rate / 100, 2) THEN 'Paid'
         WHEN p.paid > 0 THEN 'Partially paid'
         ELSE 'Sent' END,
       updated_at = now()
     FROM (SELECT COALESCE(SUM(amount), 0) AS sub FROM invoice_items WHERE invoice_id = $1) s,
          (SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE invoice_id = $1) p
     WHERE i.id = $1`, [id]);
}

async function insertItems(c, invoiceId, customerId, items) {
  let sort = 0;
  for (const it of items) {
    if (it.customer_package_id) {
      const ok = await c.query('SELECT 1 FROM customer_packages WHERE id = $1 AND customer_id = $2', [it.customer_package_id, customerId]);
      if (!ok.rows.length) throw bad('An item refers to a package this customer does not have.');
    }
    const qty = it.quantity || 1, rate = money(it.rate);
    await c.query(
      `INSERT INTO invoice_items (invoice_id, customer_package_id, kind, period, description, quantity, rate, amount, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [invoiceId, it.customer_package_id ?? null, it.kind || 'other', it.period || null, it.description, qty, rate, money(qty * rate), sort++]);
  }
}

router.get('/', ah(async (req, res) => {
  const where = [], params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const s = req.query.status;
  if (s === 'overdue') where.push(`i.status IN ('Sent','Partially paid') AND i.due_date < current_date`);
  else if (s === 'unpaid') where.push(`i.status IN ('Sent','Partially paid')`);
  else if (['Draft', 'Sent', 'Partially paid', 'Paid', 'Cancelled'].includes(s)) where.push(`i.status = ${p(s)}`);
  if (req.query.customer_id) where.push(`i.customer_id = ${p(Number(req.query.customer_id) || 0)}`);
  if (req.query.q) { const q = p(`%${String(req.query.q).slice(0, 100)}%`); where.push(`(i.number ILIKE ${q} OR c.name ILIKE ${q})`); }
  res.json(await many(`${LIST} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY i.issue_date DESC, i.id DESC LIMIT 2000`, params));
}));

// ---- Recurring + one-time billing run ----
const periodOk = (p) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(p || ''));

export async function billable(period) {
  const start = `${period}-01`;
  return many(
    `WITH b AS (SELECT $1::date AS start, ($1::date + interval '1 month' - interval '1 day')::date AS finish)
     SELECT cp.id AS customer_package_id, cp.customer_id, c.name AS customer_name, cp.name, 'monthly' AS kind, cp.monthly_price AS rate
       FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id, b
      WHERE cp.status = 'Active' AND c.status = 'Active' AND cp.monthly_price > 0
        AND cp.start_date <= b.finish AND (cp.end_date IS NULL OR cp.end_date >= b.start)
        AND NOT EXISTS (SELECT 1 FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
                        WHERE ii.customer_package_id = cp.id AND ii.kind = 'monthly' AND ii.period = $2 AND i.status <> 'Cancelled')
     UNION ALL
     SELECT cp.id, cp.customer_id, c.name, cp.name, 'one_time', cp.one_time_price
       FROM customer_packages cp JOIN customers c ON c.id = cp.customer_id, b
      WHERE cp.status IN ('Active','Completed','Paused') AND cp.one_time_price > 0 AND cp.start_date <= b.finish
        AND NOT EXISTS (SELECT 1 FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
                        WHERE ii.customer_package_id = cp.id AND ii.kind = 'one_time' AND i.status <> 'Cancelled')
     ORDER BY 3, 5 DESC, 4`, [start, period]);
}

function groupByCustomer(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.customer_id)) map.set(r.customer_id, { customer_id: r.customer_id, customer_name: r.customer_name, items: [], subtotal: 0 });
    const g = map.get(r.customer_id);
    g.items.push(r); g.subtotal = money(g.subtotal + Number(r.rate));
  }
  return [...map.values()];
}

const monthName = (period) => new Date(`${period}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

router.get('/billing/preview', ah(async (req, res) => {
  const period = periodOk(req.query.period) ? req.query.period : today().slice(0, 7);
  const groups = groupByCustomer(await billable(period));
  res.json({ period, customers: groups, total: money(groups.reduce((s, g) => s + g.subtotal, 0)) });
}));

router.post('/billing/generate', manage, ah(async (req, res) => {
  const period = req.body?.period;
  if (!periodOk(period)) throw bad('Choose a month (YYYY-MM).');
  const only = Array.isArray(req.body.customer_ids) ? req.body.customer_ids.map(Number) : null;
  const company = await getCompany();
  const created = await tx(async (c) => {
    const groups = groupByCustomer(await billable(period)).filter((g) => !only || only.includes(g.customer_id));
    const out = [];
    const issue = today() > `${period}-01` ? today() : `${period}-01`;
    for (const g of groups) {
      const number = await nextNumber(c, company.invoice_prefix || 'INV', issue);
      const r = await c.query(
        `INSERT INTO invoices (number, customer_id, issue_date, due_date, tax_rate, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [number, g.customer_id, issue, addDays(issue, Number(company.invoice_due_days) || 7), Number(company.default_tax_rate) || 0, '', req.user.id]);
      await insertItems(c, r.rows[0].id, g.customer_id, g.items.map((it) => ({
        customer_package_id: it.customer_package_id, kind: it.kind, period: it.kind === 'monthly' ? period : null, quantity: 1, rate: it.rate,
        description: it.kind === 'monthly' ? `${it.name} — ${monthName(period)}` : `${it.name} — one-time fee`,
      })));
      await recalc(c, r.rows[0].id);
      out.push({ id: r.rows[0].id, number, customer_name: g.customer_name });
    }
    return out;
  });
  res.status(201).json({ period, created });
}));

router.get('/:id', ah(async (req, res) => {
  const inv = await one(`${LIST} WHERE i.id = $1`, [idParam(req)]);
  if (!inv) throw notFound('Invoice');
  inv.items = await many('SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY sort, id', [inv.id]);
  inv.payments = await many(`SELECT p.*, u.name AS recorded_by_name FROM payments p LEFT JOIN users u ON u.id = p.recorded_by WHERE p.invoice_id = $1 ORDER BY p.paid_on, p.id`, [inv.id]);
  inv.customer = await one('SELECT id, name, contact_name, email, phone, gstin, address, city, state FROM customers WHERE id = $1', [inv.customer_id]);
  inv.company = await getCompany();
  res.json(inv);
}));

function readItems(body) {
  if (!Array.isArray(body.items) || !body.items.length) throw bad('Add at least one line item.');
  if (body.items.length > 100) throw bad('Too many line items.');
  return body.items.map((x) => clean(x, itemSpec));
}

router.post('/', manage, ah(async (req, res) => {
  const d = clean(req.body, invSpec);
  const items = readItems(req.body);
  const company = await getCompany();
  const cust = await one('SELECT id FROM customers WHERE id = $1', [d.customer_id]);
  if (!cust) throw bad('Customer not found.');
  const issue = d.issue_date || today();
  const id = await tx(async (c) => {
    const number = await nextNumber(c, company.invoice_prefix || 'INV', issue);
    const r = await c.query(
      `INSERT INTO invoices (number, customer_id, issue_date, due_date, tax_rate, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [number, d.customer_id, issue, d.due_date || addDays(issue, Number(company.invoice_due_days) || 7),
        d.tax_rate ?? (Number(company.default_tax_rate) || 0), d.notes || '', req.user.id]);
    await insertItems(c, r.rows[0].id, d.customer_id, items);
    await recalc(c, r.rows[0].id);
    return r.rows[0].id;
  });
  res.status(201).json(await one(`${LIST} WHERE i.id = $1`, [id]));
}));

router.put('/:id', manage, ah(async (req, res) => {
  const cur = await one('SELECT * FROM invoices WHERE id = $1', [idParam(req)]);
  if (!cur) throw notFound('Invoice');
  if (cur.status === 'Cancelled') throw bad('A cancelled invoice cannot be changed.');
  const d = clean(req.body, invSpec, { partial: true });
  const draft = cur.status === 'Draft';
  if (!draft && (d.customer_id || d.tax_rate != null || req.body.items)) throw bad('Only notes and the due date can change after an invoice is sent.');
  if (d.customer_id && d.customer_id !== cur.customer_id && !(await one('SELECT 1 FROM customers WHERE id = $1', [d.customer_id]))) throw bad('Customer not found.');
  const items = draft && req.body.items ? readItems(req.body) : null;
  await tx(async (c) => {
    const keys = Object.keys(d).filter((k) => d[k] !== undefined && !(k === 'issue_date' && !d[k]));
    if (keys.length) await c.query(`UPDATE invoices SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE id = $${keys.length + 1}`, [...keys.map((k) => d[k]), cur.id]);
    if (items) {
      await c.query('DELETE FROM invoice_items WHERE invoice_id = $1', [cur.id]);
      await insertItems(c, cur.id, d.customer_id || cur.customer_id, items);
    }
    await recalc(c, cur.id);
  });
  res.json(await one(`${LIST} WHERE i.id = $1`, [cur.id]));
}));

router.post('/:id/send', manage, ah(async (req, res) => {
  const cur = await one('SELECT * FROM invoices WHERE id = $1', [idParam(req)]);
  if (!cur) throw notFound('Invoice');
  if (cur.status !== 'Draft') throw bad('Only draft invoices can be marked as sent.');
  if (!(Number(cur.total) > 0)) throw bad('This invoice total is zero.');
  await tx(async (c) => { await c.query(`UPDATE invoices SET status = 'Sent' WHERE id = $1`, [cur.id]); await recalc(c, cur.id); });
  res.json(await one(`${LIST} WHERE i.id = $1`, [cur.id]));
}));

router.post('/:id/cancel', manage, ah(async (req, res) => {
  const cur = await one('SELECT * FROM invoices WHERE id = $1', [idParam(req)]);
  if (!cur) throw notFound('Invoice');
  if (Number(cur.paid_amount) > 0) throw bad('Remove the payments before cancelling this invoice.');
  await one(`UPDATE invoices SET status = 'Cancelled', updated_at = now() WHERE id = $1 RETURNING id`, [cur.id]);
  res.json(await one(`${LIST} WHERE i.id = $1`, [cur.id]));
}));

router.delete('/:id', manage, ah(async (req, res) => {
  const cur = await one('SELECT * FROM invoices WHERE id = $1', [idParam(req)]);
  if (!cur) throw notFound('Invoice');
  if (cur.status !== 'Draft') throw bad('Only drafts can be deleted. Cancel a sent invoice instead.');
  await one('DELETE FROM invoices WHERE id = $1 RETURNING id', [cur.id]);
  res.json({ ok: true });
}));

router.post('/:id/payments', manage, ah(async (req, res) => {
  const cur = await one('SELECT * FROM invoices WHERE id = $1', [idParam(req)]);
  if (!cur) throw notFound('Invoice');
  if (!['Sent', 'Partially paid'].includes(cur.status)) throw bad(cur.status === 'Draft' ? 'Mark the invoice as sent before recording a payment.' : `This invoice is ${cur.status.toLowerCase()}.`);
  const d = clean(req.body, {
    amount: { type: 'number', required: true, min: 0.01 },
    paid_on: { type: 'date', label: 'Payment date' },
    mode: { type: 'string', max: 80 },
    reference: { type: 'string', max: 120 },
  });
  await assertLookup('payment_mode', d.mode);
  const balance = money(Number(cur.total) - Number(cur.paid_amount));
  if (money(d.amount) > balance) throw bad(`Amount is more than the balance due (₹${balance}).`);
  await tx(async (c) => {
    await c.query('INSERT INTO payments (invoice_id, amount, paid_on, mode, reference, recorded_by) VALUES ($1,$2,$3,$4,$5,$6)',
      [cur.id, money(d.amount), d.paid_on || today(), d.mode || 'Bank transfer', d.reference || '', req.user.id]);
    await recalc(c, cur.id);
  });
  res.status(201).json(await one(`${LIST} WHERE i.id = $1`, [cur.id]));
}));

router.delete('/:id/payments/:pid', manage, ah(async (req, res) => {
  const id = idParam(req);
  await tx(async (c) => {
    const r = await c.query('DELETE FROM payments WHERE id = $1 AND invoice_id = $2 RETURNING id', [Number(req.params.pid) || 0, id]);
    if (!r.rows.length) throw notFound('Payment');
    await recalc(c, id);
  });
  res.json(await one(`${LIST} WHERE i.id = $1`, [id]));
}));

export default router;
