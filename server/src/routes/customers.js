import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm, can, hashPassword, validatePassword, revokeSessions } from '../auth.js';
import { customerScope, loadCustomer, assertCustomerEdit, loadLead } from '../access.js';
import { ah, clean, idParam, bad, forbidden, notFound, SUB_STATUSES, ACTIVITY_KINDS, money } from '../util.js';
import { normalisePrices } from './packages.js';
import { today } from '../config.js';
import { freezeHistory } from '../delivery.js';

const router = express.Router();

const spec = {
  name: { type: 'string', required: true, max: 200, label: 'Customer / company name' },
  contact_name: { type: 'string', max: 120, label: 'Contact person' },
  email: { type: 'email' },
  phone: { type: 'string', max: 40 },
  alt_phone: { type: 'string', max: 40, label: 'Alternate phone' },
  website: { type: 'string', max: 200 },
  industry: { type: 'string', max: 80 },
  gstin: { type: 'string', max: 20, label: 'GSTIN' },
  address: { type: 'text', max: 500 },
  city: { type: 'string', max: 80 },
  state: { type: 'string', max: 80 },
  status: { type: 'enum', values: ['Active', 'Inactive'] },
  account_manager_id: { type: 'id', label: 'Account manager' },
  notes: { type: 'text' },
};

const subSpec = {
  package_id: { type: 'id', required: true, label: 'Package' },
  one_time_price: { type: 'number', min: 0, label: 'One-time price' },
  monthly_price: { type: 'number', min: 0, label: 'Monthly price' },
  start_date: { type: 'date', label: 'Start date' },
  notes: { type: 'string', max: 500 },
};

const LIST = `
  SELECT c.*, am.name AS account_manager_name,
    COALESCE((SELECT SUM(monthly_price) FROM customer_packages cp WHERE cp.customer_id = c.id AND cp.status = 'Active'), 0) AS mrr,
    COALESCE((SELECT json_agg(json_build_object('id', cp.id, 'name', cp.name, 'service', cp.service, 'billing_type', cp.billing_type, 'status', cp.status) ORDER BY cp.start_date)
              FROM customer_packages cp WHERE cp.customer_id = c.id AND cp.status IN ('Active','Paused')), '[]') AS packages,
    (SELECT count(*)::int FROM projects p WHERE p.customer_id = c.id AND p.status <> 'Completed') AS open_projects,
    COALESCE((SELECT SUM(i.total - i.paid_amount) FROM invoices i WHERE i.customer_id = c.id AND i.status IN ('Sent','Partially paid')), 0) AS outstanding,
    (SELECT count(*)::int FROM users u WHERE u.customer_id = c.id AND u.is_active) AS portal_users
  FROM customers c LEFT JOIN users am ON am.id = c.account_manager_id`;

/** Hide money from roles that shouldn't see it (operations). */
function redact(user, c) {
  if (can(user, 'packages.view') || can(user, 'invoices.view')) return c;
  const { mrr, outstanding, ...rest } = c; // eslint-disable-line no-unused-vars
  return rest;
}

const viewPerm = requirePerm('customers.view.all', 'customers.view.own');

router.get('/', viewPerm, ah(async (req, res) => {
  const params = [], where = [];
  const scope = customerScope(req.user, 'c', params);
  if (scope) where.push(scope);
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (['Active', 'Inactive'].includes(req.query.status)) where.push(`c.status = ${p(req.query.status)}`);
  if (req.query.account_manager_id) where.push(`c.account_manager_id = ${p(Number(req.query.account_manager_id) || 0)}`);
  if (req.query.service) where.push(`EXISTS (SELECT 1 FROM customer_packages cp WHERE cp.customer_id = c.id AND cp.status = 'Active' AND cp.service = ${p(String(req.query.service))})`);
  if (req.query.q) {
    const q = p(`%${String(req.query.q).slice(0, 100)}%`);
    where.push(`(c.name ILIKE ${q} OR c.contact_name ILIKE ${q} OR c.phone ILIKE ${q} OR c.email ILIKE ${q} OR c.city ILIKE ${q})`);
  }
  const rows = await many(`${LIST} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY c.status, c.name LIMIT 2000`, params);
  res.json(rows.map((r) => redact(req.user, r)));
}));

router.get('/:id', viewPerm, ah(async (req, res) => {
  const base = await loadCustomer(req.user, idParam(req));
  const c = await one(`${LIST} WHERE c.id = $1`, [base.id]);
  const money_ = can(req.user, 'packages.view');
  c.subscriptions = await many(
    `SELECT cp.*, (SELECT count(*)::int FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
                   WHERE ii.customer_package_id = cp.id AND i.status <> 'Cancelled') AS invoiced_items
     FROM customer_packages cp WHERE cp.customer_id = $1 ORDER BY (cp.status = 'Active') DESC, cp.start_date`, [c.id]);
  if (!money_) c.subscriptions = c.subscriptions.map(({ one_time_price, monthly_price, ...s }) => s); // eslint-disable-line no-unused-vars
  c.projects = await many(
    `SELECT p.id, p.name, p.service, p.status, p.progress, p.due_date, u.name AS manager_name FROM projects p
     LEFT JOIN users u ON u.id = p.manager_id WHERE p.customer_id = $1 ORDER BY (p.status = 'Completed'), p.due_date NULLS LAST`, [c.id]);
  c.invoices = can(req.user, 'invoices.view')
    ? await many(`SELECT id, number, issue_date, due_date, status, total, paid_amount FROM invoices WHERE customer_id = $1 ORDER BY issue_date DESC, id DESC`, [c.id])
    : null;
  c.deals = can(req.user, 'deals.view.all') || can(req.user, 'deals.view.own')
    ? await many(`SELECT d.id, d.title, d.stage, d.value, u.name AS owner_name FROM deals d JOIN users u ON u.id = d.owner_id
                  WHERE d.customer_id = $1 ${can(req.user, 'deals.view.all') ? '' : 'AND d.owner_id = $2'} ORDER BY d.updated_at DESC`,
      can(req.user, 'deals.view.all') ? [c.id] : [c.id, req.user.id])
    : null;
  c.activity = await many(
    `SELECT a.id, a.kind, a.body, a.created_at, u.name AS user_name FROM activities a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.entity_type = 'customer' AND a.entity_id = $1 ORDER BY a.created_at DESC, a.id DESC LIMIT 200`, [c.id]);
  let canEdit = true;
  try { assertCustomerEdit(req.user, base); } catch { canEdit = false; }
  c.can_edit = canEdit;
  c.portal_users = canEdit && can(req.user, 'customers.portal')
    ? await many(`SELECT id, name, email, is_active, created_at FROM users WHERE customer_id = $1 ORDER BY id`, [c.id])
    : null;
  res.json(redact(req.user, c));
}));

/** Add one catalogue package to a customer inside a transaction. */
export async function addSubscription(client, customerId, item, userId) {
  const pkg = (await client.query('SELECT * FROM packages WHERE id = $1', [item.package_id])).rows[0];
  if (!pkg) throw bad('Package not found.');
  if (!pkg.is_active) throw bad(`The package "${pkg.name}" is no longer offered.`);
  const prices = normalisePrices({
    billing_type: pkg.billing_type,
    one_time_price: item.one_time_price ?? pkg.one_time_price,
    monthly_price: item.monthly_price ?? pkg.monthly_price,
  }, { strict: false });
  const r = await client.query(
    `INSERT INTO customer_packages (customer_id, package_id, name, service, billing_type, one_time_price, monthly_price, start_date, notes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [customerId, pkg.id, pkg.name, pkg.service, pkg.billing_type, prices.one_time_price, prices.monthly_price,
      item.start_date || today(), item.notes || '', userId]);
  await client.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('customer',$1,$2,'Note',$3)`,
    [customerId, userId, `Package added: ${pkg.name}`]);
  return r.rows[0].id;
}

async function resolveManager(req, id) {
  if (id == null || id === req.user.id) return id ?? req.user.id;
  if (!can(req.user, 'customers.assign')) throw forbidden('Only managers can make someone else the account manager.');
  const u = await one(`SELECT id FROM users WHERE id = $1 AND is_active AND role <> 'customer'`, [id]);
  if (!u) throw bad('Account manager not found.');
  return id;
}

async function createPortalUser(client, customerId, p) {
  const email = String(p.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Enter a valid email for the portal login.');
  validatePassword(p.password);
  const dup = await client.query('SELECT 1 FROM users WHERE lower(email) = $1', [email]);
  if (dup.rows.length) throw bad('That email already has a login.');
  const r = await client.query(
    `INSERT INTO users (name, email, password_hash, role, customer_id, must_change_password) VALUES ($1,$2,$3,'customer',$4,TRUE) RETURNING id, name, email, is_active`,
    [String(p.name || '').trim().slice(0, 120) || email, email, await hashPassword(p.password), customerId]);
  return r.rows[0];
}

router.post('/', requirePerm('customers.create'), ah(async (req, res) => {
  const d = clean(req.body, spec);
  const subs = Array.isArray(req.body.packages) ? req.body.packages.map((x) => clean(x, subSpec)) : [];
  if (subs.length && !can(req.user, 'subscriptions.manage')) throw forbidden('You cannot assign packages.');
  const leadId = req.body.lead_id ? Number(req.body.lead_id) : null;
  const dealId = req.body.deal_id ? Number(req.body.deal_id) : null;
  if (leadId) await loadLead(req.user, leadId);
  if (dealId) {
    const deal = await one('SELECT owner_id FROM deals WHERE id = $1', [dealId]);
    if (!deal || (!can(req.user, 'deals.view.all') && deal.owner_id !== req.user.id)) throw bad('Deal not found.');
  }
  const portal = req.body.portal && req.body.portal.email ? req.body.portal : null;
  if (portal && !can(req.user, 'customers.portal')) throw forbidden('You cannot create portal logins.');
  // Validate everything up front so a mistake never leaves a half-created customer.
  if (portal) {
    const email = String(portal.email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Enter a valid email for the portal login.');
    validatePassword(portal.password);
    if (await one('SELECT 1 FROM users WHERE lower(email) = $1', [email])) throw bad('That email already has a login.');
  }
  for (const s of subs) {
    const pkg = await one('SELECT name, is_active FROM packages WHERE id = $1', [s.package_id]);
    if (!pkg) throw bad('Package not found.');
    if (!pkg.is_active) throw bad(`The package "${pkg.name}" is no longer offered.`);
  }
  const manager = await resolveManager(req, d.account_manager_id);

  const id = await tx(async (c) => {
    const r = await c.query(
      `INSERT INTO customers (name, contact_name, email, phone, alt_phone, website, industry, gstin, address, city, state, status, account_manager_id, lead_id, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
      [d.name, d.contact_name || '', d.email || '', d.phone || '', d.alt_phone || '', d.website || '', d.industry || '', (d.gstin || '').toUpperCase(),
        d.address || '', d.city || '', d.state || '', d.status || 'Active', manager, leadId, d.notes || '', req.user.id]);
    const cid = r.rows[0].id;
    await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('customer',$1,$2,'Note','Customer created')`, [cid, req.user.id]);
    for (const s of subs) await addSubscription(c, cid, s, req.user.id);
    if (leadId) {
      await c.query(`UPDATE leads SET status = 'Converted', customer_id = $1, converted_at = COALESCE(converted_at, now()), updated_at = now() WHERE id = $2`, [cid, leadId]);
      await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Note',$3)`, [leadId, req.user.id, `Converted to customer ${d.name}`]);
      // Quotations made for the lead now belong to the new customer.
      await c.query('UPDATE quotations SET customer_id = $1, updated_at = now() WHERE lead_id = $2 AND customer_id IS NULL', [cid, leadId]);
    }
    if (dealId) await c.query('UPDATE deals SET customer_id = $1, updated_at = now() WHERE id = $2', [cid, dealId]);
    if (portal) await createPortalUser(c, cid, portal);
    return cid;
  });
  res.status(201).json(await one(`${LIST} WHERE c.id = $1`, [id]));
}));

router.put('/:id', requirePerm('customers.edit.all', 'customers.edit.own'), ah(async (req, res) => {
  const cur = await loadCustomer(req.user, idParam(req));
  assertCustomerEdit(req.user, cur);
  const d = clean(req.body, spec, { partial: true });
  if ('account_manager_id' in d && d.account_manager_id !== cur.account_manager_id) d.account_manager_id = await resolveManager(req, d.account_manager_id);
  if (d.gstin) d.gstin = d.gstin.toUpperCase();
  const keys = Object.keys(d);
  if (keys.length) {
    await one(`UPDATE customers SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE id = $${keys.length + 1} RETURNING id`,
      [...keys.map((k) => d[k]), cur.id]);
  }
  res.json(await one(`${LIST} WHERE c.id = $1`, [cur.id]));
}));

router.delete('/:id', requirePerm('customers.delete'), ah(async (req, res) => {
  const id = idParam(req);
  const inv = await one('SELECT count(*)::int AS n FROM invoices WHERE customer_id = $1', [id]);
  if (inv.n) throw bad('This customer has invoices, so it cannot be deleted. Mark it Inactive instead.');
  await tx(async (c) => {
    await c.query(`DELETE FROM activities WHERE entity_type = 'customer' AND entity_id = $1`, [id]);
    const r = await c.query('DELETE FROM customers WHERE id = $1 RETURNING id', [id]);
    if (!r.rows.length) throw notFound('Customer');
  });
  res.json({ ok: true });
}));

// ---- Packages a customer has taken ----
router.post('/:id/packages', requirePerm('subscriptions.manage'), ah(async (req, res) => {
  const cust = await loadCustomer(req.user, idParam(req));
  assertCustomerEdit(req.user, cust);
  const items = (Array.isArray(req.body.packages) ? req.body.packages : [req.body]).map((x) => clean(x, subSpec));
  if (!items.length) throw bad('Choose at least one package.');
  await tx(async (c) => { for (const it of items) await addSubscription(c, cust.id, it, req.user.id); });
  res.status(201).json({ ok: true });
}));

router.put('/:id/packages/:subId', requirePerm('subscriptions.manage'), ah(async (req, res) => {
  const cust = await loadCustomer(req.user, idParam(req));
  assertCustomerEdit(req.user, cust);
  const sub = await one('SELECT * FROM customer_packages WHERE id = $1 AND customer_id = $2', [Number(req.params.subId) || 0, cust.id]);
  if (!sub) throw notFound('Package');
  const d = clean(req.body, {
    one_time_price: { type: 'number', min: 0, label: 'One-time price' },
    monthly_price: { type: 'number', min: 0, label: 'Monthly price' },
    start_date: { type: 'date', label: 'Start date' },
    end_date: { type: 'date', label: 'End date' },
    status: { type: 'enum', values: SUB_STATUSES },
    notes: { type: 'string', max: 500 },
  }, { partial: true });
  if (d.start_date === null) delete d.start_date;
  const prices = normalisePrices({ billing_type: sub.billing_type, one_time_price: d.one_time_price ?? sub.one_time_price, monthly_price: d.monthly_price ?? sub.monthly_price }, { strict: false });
  if ('one_time_price' in d) d.one_time_price = prices.one_time_price;
  if ('monthly_price' in d) d.monthly_price = prices.monthly_price;
  if (d.status && ['Cancelled', 'Completed'].includes(d.status) && !d.end_date && !sub.end_date) d.end_date = today();
  if (d.status === 'Active') d.end_date = d.end_date ?? null;
  const keys = Object.keys(d);
  if (keys.length) {
    await tx(async (c) => {
      // Keep the delivery calendar in step: settle what was already due, then drop work no longer owed.
      await freezeHistory(c);
      if (d.status === 'Active' && sub.status !== 'Active') d.delivery_from = today();
      if (d.delivery_from && !keys.includes('delivery_from')) keys.push('delivery_from');
      await c.query(`UPDATE customer_packages SET ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}, updated_at = now() WHERE id = $${keys.length + 1}`,
        [...keys.map((k) => d[k]), sub.id]);
      await c.query(
        `DELETE FROM delivery_items i USING customer_packages cp WHERE cp.id = i.customer_package_id AND cp.id = $1 AND i.status = 'pending'
           AND ((cp.status <> 'Active' AND i.period_end >= $2) OR i.period_start > cp.end_date OR i.period_end < cp.start_date)`,
        [sub.id, today()]);
      const notes = [];
      if (d.status && d.status !== sub.status) notes.push(`${sub.name}: ${sub.status} → ${d.status}`);
      if ('monthly_price' in d && money(d.monthly_price) !== money(sub.monthly_price)) notes.push(`${sub.name}: monthly price changed to ₹${d.monthly_price}`);
      if ('one_time_price' in d && money(d.one_time_price) !== money(sub.one_time_price)) notes.push(`${sub.name}: one-time price changed to ₹${d.one_time_price}`);
      if (notes.length) await c.query(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('customer',$1,$2,'Note',$3)`, [cust.id, req.user.id, notes.join('. ')]);
    });
  }
  res.json(await one('SELECT * FROM customer_packages WHERE id = $1', [sub.id]));
}));

router.delete('/:id/packages/:subId', requirePerm('subscriptions.manage'), ah(async (req, res) => {
  const cust = await loadCustomer(req.user, idParam(req));
  assertCustomerEdit(req.user, cust);
  const subId = Number(req.params.subId) || 0;
  const billed = await one(`SELECT count(*)::int AS n FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE ii.customer_package_id = $1 AND i.status <> 'Cancelled'`, [subId]);
  if (billed.n) throw bad('This package has been invoiced. Mark it Cancelled or Completed instead of removing it.');
  const r = await one('DELETE FROM customer_packages WHERE id = $1 AND customer_id = $2 RETURNING name', [subId, cust.id]);
  if (!r) throw notFound('Package');
  await one(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('customer',$1,$2,'Note',$3) RETURNING id`, [cust.id, req.user.id, `Package removed: ${r.name}`]);
  res.json({ ok: true });
}));

// ---- Notes / calls ----
router.post('/:id/activities', viewPerm, ah(async (req, res) => {
  const cust = await loadCustomer(req.user, idParam(req));
  const d = clean(req.body, { kind: { type: 'enum', values: ACTIVITY_KINDS, required: true }, body: { type: 'text', required: true, max: 3000, label: 'Note' } });
  const a = await one(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('customer',$1,$2,$3,$4) RETURNING id, kind, body, created_at`,
    [cust.id, req.user.id, d.kind, d.body]);
  res.status(201).json({ ...a, user_name: req.user.name });
}));

// ---- Customer portal logins ----
router.post('/:id/portal-users', requirePerm('customers.portal'), ah(async (req, res) => {
  const cust = await loadCustomer(req.user, idParam(req));
  assertCustomerEdit(req.user, cust);
  const u = await tx((c) => createPortalUser(c, cust.id, req.body || {}));
  await one(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('customer',$1,$2,'Note',$3) RETURNING id`, [cust.id, req.user.id, `Portal login created for ${u.email}`]);
  res.status(201).json(u);
}));

router.put('/:id/portal-users/:userId', requirePerm('customers.portal'), ah(async (req, res) => {
  const cust = await loadCustomer(req.user, idParam(req));
  assertCustomerEdit(req.user, cust);
  const uid = Number(req.params.userId) || 0;
  const u = await one(`SELECT id FROM users WHERE id = $1 AND customer_id = $2 AND role = 'customer'`, [uid, cust.id]);
  if (!u) throw notFound('Portal login');
  if (req.body.password) {
    validatePassword(req.body.password);
    await one('UPDATE users SET password_hash = $1, must_change_password = TRUE, updated_at = now() WHERE id = $2 RETURNING id', [await hashPassword(req.body.password), uid]);
    await revokeSessions(uid);
  }
  if (typeof req.body.is_active === 'boolean') await one('UPDATE users SET is_active = $1, updated_at = now() WHERE id = $2 RETURNING id', [req.body.is_active, uid]);
  res.json(await one('SELECT id, name, email, is_active FROM users WHERE id = $1', [uid]));
}));

export default router;
