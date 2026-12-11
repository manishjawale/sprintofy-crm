// Delivery calendar: the day's, week's and month's work for customer packages.
import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { loadCustomer } from '../access.js';
import { ah, clean, idParam, bad, forbidden, notFound } from '../util.js';
import { today } from '../config.js';
import { ensureItems, addDays } from '../delivery.js';

const router = express.Router();
const view = requirePerm('delivery.view.all', 'delivery.view.own');

const SELECT = `
  SELECT i.id, i.customer_package_id, i.period_start, i.period_end, i.seq, i.status, i.note, i.assignee_id, i.team_id,
    i.created_at, i.reviewed_at, i.posted_at,
    d.title, d.frequency, d.quantity, cp.name AS package_name, cu.id AS customer_id, cu.name AS customer_name,
    a.name AS assignee_name, tm.name AS team_name, cb.name AS created_by_name, rb.name AS reviewed_by_name, pb.name AS posted_by_name
  FROM delivery_items i
  JOIN package_deliverables d ON d.id = i.deliverable_id
  JOIN customer_packages cp ON cp.id = i.customer_package_id
  JOIN customers cu ON cu.id = cp.customer_id
  LEFT JOIN users a ON a.id = i.assignee_id
  LEFT JOIN teams tm ON tm.id = i.team_id
  LEFT JOIN users cb ON cb.id = i.created_by
  LEFT JOIN users rb ON rb.id = i.reviewed_by
  LEFT JOIN users pb ON pb.id = i.posted_by`;
const ORDER = `ORDER BY i.period_start, array_position(ARRAY['daily','weekly','monthly'], d.frequency), cu.name, d.sort, d.id, i.seq`;

// Without delivery.view.all: work given to you or your team, and customers whose account you manage.
const MINE = (n) => `(i.assignee_id = $${n} OR cu.account_manager_id = $${n}
  OR i.team_id IN (SELECT team_id FROM team_members WHERE user_id = $${n}))`;

/** Both ends of a requested date range, at most about two months. */
export function range(req) {
  const d = clean(req.query, { from: { type: 'date', required: true }, to: { type: 'date', required: true } });
  const last = addDays(d.from, 62);
  if (d.to < d.from || d.to > last) throw bad('Choose a range of up to two months.');
  if (d.to > addDays(today(), 400)) throw bad('That is too far ahead.');
  return d;
}

router.get('/', view, ah(async (req, res) => {
  const { from, to } = range(req);
  const now = today();
  const lookback = addDays(now, -31);
  await ensureItems(from, to);
  await ensureItems(lookback, now); // so missed work shows as overdue even if nobody opened that day
  const filters = [], base = [];
  const p = (v) => { base.push(v); return `$${base.length}`; };
  if (!can(req.user, 'delivery.view.all')) { p(req.user.id); filters.push(MINE(1)); }
  for (const [key, col] of [['customer_id', 'cu.id'], ['assignee_id', 'i.assignee_id'], ['team_id', 'i.team_id']]) {
    if (req.query[key]) filters.push(`${col} = ${p(Number(req.query[key]) || 0)}`);
  }
  const run = (conds, extra) => {
    const params = [...base, ...extra];
    const where = [...filters, ...conds.map((c) => c.replace(/\?(\d)/g, (_, n) => `$${base.length + Number(n)}`))];
    return many(`${SELECT} WHERE ${where.join(' AND ')} ${ORDER} LIMIT 5000`, params);
  };
  const items = await run(['i.period_end >= ?1', 'i.period_start <= ?2'], [from, to]);
  const overdue = await run([`i.status <> 'posted'`, 'i.period_end < ?1', 'i.period_end >= ?2'], [from < now ? from : now, lookback]);
  res.json({ today: now, items, overdue });
}));

// pending → created → approved / rejected (not approved) → posted, which closes it.
const STEPS = {
  created: { from: ['pending', 'rejected'], perm: 'delivery.update' },
  pending: { from: ['created'], perm: 'delivery.update' },
  approved: { from: ['created', 'posted'], perm: 'delivery.approve' }, // from posted = reopen
  rejected: { from: ['created', 'approved'], perm: 'delivery.approve' },
  posted: { from: ['approved'], perm: 'delivery.update' },
};

router.post('/:id/status', view, ah(async (req, res) => {
  const id = idParam(req);
  const d = clean(req.body, { status: { type: 'enum', values: Object.keys(STEPS), required: true }, note: { type: 'text', max: 500 } });
  const all = can(req.user, 'delivery.view.all');
  const item = await one(`${SELECT} WHERE i.id = $1 ${all ? '' : `AND ${MINE(2)}`}`, all ? [id] : [id, req.user.id]);
  if (!item) throw notFound('Task');
  const step = STEPS[d.status];
  if (!can(req.user, step.perm) || (item.status === 'posted' && !can(req.user, 'delivery.approve'))) {
    throw forbidden(step.perm === 'delivery.approve' ? 'Only an approver can do that.' : 'You cannot update this task.');
  }
  if (!step.from.includes(item.status)) throw bad(`This task is ${item.status === 'rejected' ? 'not approved' : item.status}; reload to see the next step.`);
  if (d.status === 'rejected' && !d.note) throw bad('Say what needs to change.');

  const sets = ['status = $1'], params = [d.status, id, item.status];
  const set = (sql, v) => { params.push(v); sets.push(sql.replace('?', `$${params.length}`)); };
  if (d.note !== undefined) set('note = ?', d.note);
  if (d.status === 'created') { set('created_by = ?', req.user.id); sets.push('created_at = now()', 'reviewed_by = NULL', 'reviewed_at = NULL'); }
  if (d.status === 'pending') sets.push('created_by = NULL', 'created_at = NULL');
  if (d.status === 'approved' || d.status === 'rejected') { set('reviewed_by = ?', req.user.id); sets.push('reviewed_at = now()', 'posted_by = NULL', 'posted_at = NULL'); }
  if (d.status === 'posted') { set('posted_by = ?', req.user.id); sets.push('posted_at = now()'); }
  const done = await one(`UPDATE delivery_items SET ${sets.join(', ')} WHERE id = $2 AND status = $3 RETURNING id`, params);
  if (!done) throw bad('Someone else just updated this task. Reload and try again.');
  res.json(await one(`${SELECT} WHERE i.id = $1`, [id]));
}));

// ---- Who does what for one customer package ----
async function loadSub(req) {
  const sub = await one('SELECT * FROM customer_packages WHERE id = $1', [idParam(req)]);
  if (!sub) throw notFound('Package');
  await loadCustomer(req.user, sub.customer_id);
  return sub;
}

router.get('/plan/:id', requirePerm('delivery.plan'), ah(async (req, res) => {
  const sub = await loadSub(req);
  const lines = await many(
    `SELECT d.id AS deliverable_id, d.title, d.frequency, d.quantity, d.weekdays, a.assignee_id, a.team_id
     FROM package_deliverables d LEFT JOIN delivery_assignments a ON a.deliverable_id = d.id AND a.customer_package_id = $1
     WHERE d.package_id = $2 AND d.is_active ORDER BY d.sort, d.id`, [sub.id, sub.package_id]);
  // Names for the pickers, so planners do not also need access to the People and Teams pages.
  const people = await many(`SELECT id, name FROM users WHERE is_active AND role <> 'customer' ORDER BY name`);
  const teams = await many('SELECT id, name FROM teams ORDER BY name');
  res.json({ lines, people, teams });
}));

router.put('/plan/:id', requirePerm('delivery.plan'), ah(async (req, res) => {
  const sub = await loadSub(req);
  const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
  await tx(async (c) => {
    for (const raw of lines) {
      const d = clean(raw, { deliverable_id: { type: 'id', required: true }, assignee_id: { type: 'id' }, team_id: { type: 'id' } });
      const ok = await c.query('SELECT 1 FROM package_deliverables WHERE id = $1 AND package_id = $2', [d.deliverable_id, sub.package_id]);
      if (!ok.rows.length) throw bad('That delivery line is not part of this package.');
      if (d.assignee_id && !(await c.query(`SELECT 1 FROM users WHERE id = $1 AND is_active AND role <> 'customer'`, [d.assignee_id])).rows.length) throw bad('Person not found.');
      await c.query(
        `INSERT INTO delivery_assignments (customer_package_id, deliverable_id, assignee_id, team_id) VALUES ($1,$2,$3,$4)
         ON CONFLICT (customer_package_id, deliverable_id) DO UPDATE SET assignee_id = $3, team_id = $4`,
        [sub.id, d.deliverable_id, d.assignee_id ?? null, d.team_id ?? null]);
      // Open work moves to the new person; finished periods keep who had them.
      await c.query(`UPDATE delivery_items SET assignee_id = $3, team_id = $4 WHERE customer_package_id = $1 AND deliverable_id = $2 AND status <> 'posted' AND period_end >= $5`,
        [sub.id, d.deliverable_id, d.assignee_id ?? null, d.team_id ?? null, today()]);
    }
  });
  res.json({ ok: true });
}));

export default router;
