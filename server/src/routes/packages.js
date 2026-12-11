import express from 'express';
import { many, one, tx, updateSql } from '../db.js';
import { requirePerm } from '../auth.js';
import { ah, clean, idParam, bad, notFound, BILLING_TYPES, money } from '../util.js';
import { assertLookup, canonical } from '../lookups.js';
import { cleanDeliverables, saveDeliverables } from '../delivery.js';

const router = express.Router();

const spec = {
  name: { type: 'string', required: true, max: 120, label: 'Package name' },
  service: { type: 'string', required: true, max: 80 },
  billing_type: { type: 'enum', values: BILLING_TYPES, required: true, label: 'Billing type' },
  one_time_price: { type: 'number', min: 0, label: 'One-time price' },
  monthly_price: { type: 'number', min: 0, label: 'Monthly price' },
  description: { type: 'text', max: 1000 },
  features: { type: 'text', max: 4000 },
  is_active: { type: 'bool' },
};

/** Keep prices consistent with the billing type. */
export function normalisePrices(o, { strict = true } = {}) {
  if (o.billing_type === 'one_time') o.monthly_price = 0;
  if (o.billing_type === 'monthly') o.one_time_price = 0;
  o.one_time_price = money(o.one_time_price);
  o.monthly_price = money(o.monthly_price);
  if (!strict) return o; // a customer's price may be discounted to zero
  if (o.billing_type === 'one_time' && !o.one_time_price) throw bad('Enter the one-time price.');
  if (o.billing_type === 'monthly' && !o.monthly_price) throw bad('Enter the monthly price.');
  if (o.billing_type === 'monthly_plus_one_time' && (!o.monthly_price || !o.one_time_price)) throw bad('Enter both the one-time and the monthly price.');
  return o;
}

const SELECT = `SELECT p.*, (SELECT count(*)::int FROM customer_packages cp WHERE cp.package_id = p.id AND cp.status = 'Active') AS active_customers,
  COALESCE((SELECT json_agg(json_build_object('id', d.id, 'title', d.title, 'frequency', d.frequency, 'quantity', d.quantity, 'weekdays', d.weekdays) ORDER BY d.sort, d.id)
            FROM package_deliverables d WHERE d.package_id = p.id AND d.is_active), '[]') AS deliverables
  FROM packages p`;

router.get('/', requirePerm('packages.view', 'packages.manage'), ah(async (req, res) => {
  const all = req.query.all === '1';
  res.json(await many(`${SELECT} ${all ? '' : 'WHERE p.is_active'} ORDER BY p.service, p.name`));
}));

router.post('/', requirePerm('packages.manage'), ah(async (req, res) => {
  const d = normalisePrices(clean(req.body, spec));
  await assertLookup('service', d.service);
  d.service = await canonical('service', d.service);
  const lines = cleanDeliverables(req.body.deliverables ?? []);
  const r = await tx(async (c) => {
    const row = (await c.query(
      `INSERT INTO packages (name, service, billing_type, one_time_price, monthly_price, description, features, is_active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [d.name, d.service, d.billing_type, d.one_time_price, d.monthly_price, d.description || '', d.features || '', d.is_active ?? true])).rows[0];
    await saveDeliverables(c, row.id, lines);
    return row;
  });
  res.status(201).json(await one(`${SELECT} WHERE p.id = $1`, [r.id]));
}));

router.put('/:id', requirePerm('packages.manage'), ah(async (req, res) => {
  const id = idParam(req);
  const cur = await one('SELECT * FROM packages WHERE id = $1', [id]);
  if (!cur) throw notFound('Package');
  const d = clean(req.body, spec, { partial: true });
  if (d.service) { await assertLookup('service', d.service, cur.service); d.service = await canonical('service', d.service); }
  const merged = normalisePrices({ ...cur, ...d });
  const fields = { ...d, one_time_price: merged.one_time_price, monthly_price: merged.monthly_price };
  const { text, values } = updateSql('packages', fields, id);
  const lines = req.body.deliverables === undefined ? null : cleanDeliverables(req.body.deliverables);
  await tx(async (c) => {
    await c.query(text, values);
    if (lines) await saveDeliverables(c, id, lines);
  });
  res.json(await one(`${SELECT} WHERE p.id = $1`, [id]));
}));

router.delete('/:id', requirePerm('packages.manage'), ah(async (req, res) => {
  const id = idParam(req);
  const used = await one('SELECT count(*)::int AS n FROM customer_packages WHERE package_id = $1', [id]);
  if (used.n) throw bad('Customers already use this package. Turn it off (inactive) instead of deleting it.');
  const r = await one('DELETE FROM packages WHERE id = $1 RETURNING id', [id]);
  if (!r) throw notFound('Package');
  res.json({ ok: true });
}));

export default router;
