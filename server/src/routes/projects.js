import express from 'express';
import { many, one, updateSql, query } from '../db.js';
import { requirePerm } from '../auth.js';
import { ah, clean, idParam, notFound, bad, PROJECT_STATUSES } from '../util.js';
import { assertLookup, canonical } from '../lookups.js';

const router = express.Router();

const spec = {
  name: { type: 'string', required: true, max: 200, label: 'Project name' },
  client_name: { type: 'string', max: 200, label: 'Client' },
  service: { type: 'string', required: true, max: 80 },
  deal_id: { type: 'id', label: 'Deal' },
  customer_id: { type: 'id', label: 'Customer' },
  customer_package_id: { type: 'id', label: 'Package' },
  manager_id: { type: 'id', label: 'Project manager' },
  team_id: { type: 'id', label: 'Team' },
  status: { type: 'enum', values: PROJECT_STATUSES },
  progress: { type: 'int', min: 0, maxN: 100 },
  start_date: { type: 'date', label: 'Start date' },
  due_date: { type: 'date', label: 'Due date' },
  budget: { type: 'number', min: 0 },
  notes: { type: 'text' },
};

const SELECT = `
  SELECT p.*, m.name AS manager_name, t.name AS team_name, c.name AS customer_name, cp.name AS package_name,
    (SELECT count(*)::int FROM tasks k WHERE k.project_id = p.id) AS task_count,
    (SELECT count(*)::int FROM tasks k WHERE k.project_id = p.id AND k.status = 'Done') AS task_done,
    (SELECT count(*)::int FROM tasks k WHERE k.project_id = p.id AND k.status <> 'Done' AND k.due_date < current_date) AS task_overdue
  FROM projects p LEFT JOIN users m ON m.id = p.manager_id LEFT JOIN teams t ON t.id = p.team_id
  LEFT JOIN customers c ON c.id = p.customer_id LEFT JOIN customer_packages cp ON cp.id = p.customer_package_id`;

/** Fill client_name from the customer and check the package belongs to that customer. */
async function linkCustomer(d, current = {}) {
  const customerId = 'customer_id' in d ? d.customer_id : current.customer_id;
  if ('customer_id' in d && d.customer_id) {
    const c = await one('SELECT name FROM customers WHERE id = $1', [d.customer_id]);
    if (!c) throw bad('Customer not found.');
    if (!d.client_name) d.client_name = c.name;
  }
  const pkgId = 'customer_package_id' in d ? d.customer_package_id : current.customer_package_id;
  if (pkgId) {
    const ok = await one('SELECT 1 FROM customer_packages WHERE id = $1 AND customer_id = $2', [pkgId, customerId || 0]);
    if (!ok) throw bad('That package does not belong to the selected customer.');
  }
}

router.get('/', requirePerm('projects.view'), ah(async (req, res) => {
  const params = [];
  const where = req.query.customer_id ? (params.push(Number(req.query.customer_id) || 0), 'WHERE p.customer_id = $1') : '';
  res.json(await many(`${SELECT} ${where} ORDER BY (p.status = 'Completed'), p.due_date NULLS LAST, p.id`, params));
}));

router.get('/:id', requirePerm('projects.view'), ah(async (req, res) => {
  const p = await one(`${SELECT} WHERE p.id = $1`, [idParam(req)]);
  if (!p) throw notFound('Project');
  res.json(p);
}));

router.post('/', requirePerm('projects.manage'), ah(async (req, res) => {
  const d = clean(req.body, spec);
  await assertLookup('service', d.service);
  d.service = await canonical('service', d.service);
  await linkCustomer(d);
  const r = await one(
    `INSERT INTO projects (name, client_name, service, deal_id, manager_id, team_id, status, progress, start_date, due_date, budget, notes, created_by, customer_id, customer_package_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
    [d.name, d.client_name || '', d.service, d.deal_id ?? null, d.manager_id ?? null, d.team_id ?? null, d.status || 'Planning',
      d.progress || 0, d.start_date ?? null, d.due_date ?? null, d.budget || 0, d.notes || '', req.user.id, d.customer_id ?? null, d.customer_package_id ?? null],
  );
  res.status(201).json(await one(`${SELECT} WHERE p.id = $1`, [r.id]));
}));

router.put('/:id', requirePerm('projects.manage'), ah(async (req, res) => {
  const id = idParam(req);
  const d = clean(req.body, spec, { partial: true });
  const cur = await one('SELECT * FROM projects WHERE id = $1', [id]);
  if (!cur) throw notFound('Project');
  if (d.service) { await assertLookup('service', d.service, cur.service); d.service = await canonical('service', d.service); }
  await linkCustomer(d, cur);
  if (Object.keys(d).length) {
    const { text, values } = updateSql('projects', d, id);
    if (!(await one(text, values))) throw notFound('Project');
  }
  res.json(await one(`${SELECT} WHERE p.id = $1`, [id]));
}));

router.delete('/:id', requirePerm('projects.manage'), ah(async (req, res) => {
  const r = await query('DELETE FROM projects WHERE id = $1', [idParam(req)]);
  if (!r.rowCount) throw notFound('Project');
  res.json({ ok: true });
}));

export default router;
