import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { ah, clean, idParam, bad, forbidden, notFound, TASK_STATUSES, PRIORITIES } from '../util.js';

const router = express.Router();

const spec = {
  title: { type: 'string', required: true, max: 200, label: 'Task' },
  description: { type: 'text' },
  project_id: { type: 'id', label: 'Project' },
  team_id: { type: 'id', label: 'Team' },
  priority: { type: 'enum', values: PRIORITIES },
  status: { type: 'enum', values: TASK_STATUSES },
  due_date: { type: 'date', label: 'Due date' },
  assignee_ids: { type: 'intArray', label: 'Assignees' },
  include_team_members: { type: 'bool' },
  client_visible: { type: 'bool', label: 'Show to customer' },
};

const SELECT = `
  SELECT t.*, p.name AS project_name, p.customer_id, cu.name AS customer_name, tm.name AS team_name, c.name AS created_by_name,
    COALESCE((SELECT json_agg(json_build_object('id', u.id, 'name', u.name) ORDER BY u.name)
              FROM task_assignees ta JOIN users u ON u.id = ta.user_id WHERE ta.task_id = t.id), '[]') AS assignees,
    (SELECT count(*)::int FROM task_comments k WHERE k.task_id = t.id) AS comment_count
  FROM tasks t
  LEFT JOIN projects p ON p.id = t.project_id
  LEFT JOIN customers cu ON cu.id = p.customer_id
  LEFT JOIN teams tm ON tm.id = t.team_id
  LEFT JOIN users c ON c.id = t.created_by`;

// People without tasks.view.all see tasks assigned to them or to a team they belong to.
const VISIBLE = (n) => `(EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = $${n})
  OR t.team_id IN (SELECT team_id FROM team_members WHERE user_id = $${n}))`;

async function load(req, id) {
  const all = can(req.user, 'tasks.view.all');
  const task = await one(`${SELECT} WHERE t.id = $1 ${all ? '' : `AND ${VISIBLE(2)}`}`, all ? [id] : [id, req.user.id]);
  if (!task) throw notFound('Task');
  return task;
}

router.get('/', requirePerm('tasks.view.all', 'tasks.view.assigned'), ah(async (req, res) => {
  const where = [], params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (!can(req.user, 'tasks.view.all')) { p(req.user.id); where.push(VISIBLE(1)); }
  if (req.query.scope === 'mine') where.push(`EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = ${p(req.user.id)})`);
  if (req.query.assignee_id) where.push(`EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = ${p(Number(req.query.assignee_id) || 0)})`);
  if (req.query.team_id) where.push(`t.team_id = ${p(Number(req.query.team_id) || 0)}`);
  if (req.query.project_id) where.push(`t.project_id = ${p(Number(req.query.project_id) || 0)}`);
  if (TASK_STATUSES.includes(req.query.status)) where.push(`t.status = ${p(req.query.status)}`);
  if (req.query.open === '1') where.push(`t.status <> 'Done'`);
  if (req.query.q) where.push(`t.title ILIKE ${p(`%${String(req.query.q).slice(0, 100)}%`)}`);
  if (req.query.customer_id) where.push(`p.customer_id = ${p(Number(req.query.customer_id) || 0)}`);
  const rows = await many(
    `${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY (t.status = 'Done'), array_position(ARRAY['Urgent','High','Medium','Low'], t.priority), t.due_date NULLS LAST, t.id
     LIMIT 2000`,
    params,
  );
  res.json(rows);
}));

router.get('/:id', requirePerm('tasks.view.all', 'tasks.view.assigned'), ah(async (req, res) => {
  const task = await load(req, idParam(req));
  task.comments = await many(
    `SELECT k.id, k.body, k.created_at, k.is_internal, u.name AS user_name, k.user_id, (u.role = 'customer') AS from_customer FROM task_comments k
     LEFT JOIN users u ON u.id = k.user_id WHERE k.task_id = $1 ORDER BY k.created_at, k.id`,
    [task.id],
  );
  res.json(task);
}));

/** Work out the final assignee list: chosen people, plus everyone in the team if asked. */
async function assigneesFor(c, d) {
  let ids = d.assignee_ids || [];
  if (d.include_team_members && d.team_id) {
    const r = await c.query('SELECT user_id FROM team_members WHERE team_id = $1', [d.team_id]);
    ids = [...new Set([...ids, ...r.rows.map((x) => x.user_id)])];
  }
  if (ids.length) {
    const r = await c.query('SELECT id FROM users WHERE id = ANY($1) AND is_active', [ids]);
    if (r.rows.length !== ids.length) throw bad('One or more assignees do not exist or are inactive.');
  }
  return ids;
}

async function checkRefs(c, d) {
  if (d.team_id && !(await c.query('SELECT 1 FROM teams WHERE id = $1', [d.team_id])).rows.length) throw bad('Team not found.');
  if (d.project_id && !(await c.query('SELECT 1 FROM projects WHERE id = $1', [d.project_id])).rows.length) throw bad('Project not found.');
}

router.post('/', requirePerm('tasks.manage'), ah(async (req, res) => {
  const d = clean(req.body, spec);
  const id = await tx(async (c) => {
    await checkRefs(c, d);
    const ids = await assigneesFor(c, d);
    const status = d.status || 'To do';
    const r = await c.query(
      `INSERT INTO tasks (title, description, project_id, team_id, priority, status, due_date, created_by, completed_at, client_visible)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $6 = 'Done' THEN now() END, $9) RETURNING id`,
      [d.title, d.description || '', d.project_id ?? null, d.team_id ?? null, d.priority || 'Medium', status, d.due_date ?? null, req.user.id, !!d.client_visible],
    );
    for (const uid of ids) await c.query('INSERT INTO task_assignees (task_id, user_id) VALUES ($1,$2)', [r.rows[0].id, uid]);
    return r.rows[0].id;
  });
  res.status(201).json(await one(`${SELECT} WHERE t.id = $1`, [id]));
}));

router.put('/:id', requirePerm('tasks.manage', 'tasks.update.status'), ah(async (req, res) => {
  const cur = await load(req, idParam(req));
  const manager = can(req.user, 'tasks.manage');
  const d = clean(req.body, spec, { partial: true });
  if (!manager) {
    // Assignees can move their task along the board, nothing else.
    const other = Object.keys(d).filter((k) => k !== 'status');
    if (other.length) throw forbidden('You can only change the status of tasks assigned to you.');
  }
  await tx(async (c) => {
    await checkRefs(c, d);
    const fields = { ...d };
    delete fields.assignee_ids; delete fields.include_team_members;
    const keys = Object.keys(fields);
    if (keys.length) {
      const sets = keys.map((k, i) => `${k} = $${i + 1}`);
      if ('status' in fields) sets.push(`completed_at = CASE WHEN $${keys.indexOf('status') + 1} <> 'Done' THEN NULL WHEN status = 'Done' THEN completed_at ELSE now() END`);
      await c.query(`UPDATE tasks SET ${sets.join(', ')}, updated_at = now() WHERE id = $${keys.length + 1}`, [...keys.map((k) => fields[k]), cur.id]);
    }
    if (manager && (d.assignee_ids || d.include_team_members)) {
      const ids = await assigneesFor(c, { ...d, assignee_ids: d.assignee_ids || cur.assignees.map((a) => a.id), team_id: d.team_id ?? cur.team_id });
      await c.query('DELETE FROM task_assignees WHERE task_id = $1', [cur.id]);
      for (const uid of ids) await c.query('INSERT INTO task_assignees (task_id, user_id) VALUES ($1,$2)', [cur.id, uid]);
    }
  });
  res.json(await one(`${SELECT} WHERE t.id = $1`, [cur.id]));
}));

router.delete('/:id', requirePerm('tasks.manage'), ah(async (req, res) => {
  const r = await one('DELETE FROM tasks WHERE id = $1 RETURNING id', [idParam(req)]);
  if (!r) throw notFound('Task');
  res.json({ ok: true });
}));

router.post('/:id/comments', requirePerm('tasks.view.all', 'tasks.view.assigned'), ah(async (req, res) => {
  const task = await load(req, idParam(req));
  const d = clean(req.body, { body: { type: 'text', required: true, max: 3000, label: 'Comment' }, is_internal: { type: 'bool' } });
  const k = await one('INSERT INTO task_comments (task_id, user_id, body, is_internal) VALUES ($1,$2,$3,$4) RETURNING id, body, created_at, user_id, is_internal',
    [task.id, req.user.id, d.body, !!d.is_internal]);
  res.status(201).json({ ...k, user_name: req.user.name });
}));

export default router;
