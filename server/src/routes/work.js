// One person's work across the CRM: their ordered to-do list, team workload, and moving work to someone else.
import express from 'express';
import { many, one, tx } from '../db.js';
import { requirePerm, can } from '../auth.js';
import { effectivePermissions } from '../permissions.js';
import { ah, clean, idParam, bad, forbidden, notFound } from '../util.js';
import { today } from '../config.js';
import { ensureItems, addDays } from '../delivery.js';

const router = express.Router();

// What "open work" means for each kind. `where` finds a person's open rows ($1); `move` hands rows to $2.
// `needs` stops work being given to someone whose role cannot see it.
const KINDS = {
  tasks: {
    label: 'Tasks', needs: ['tasks.view.assigned', 'tasks.view.all'],
    table: 'tasks t', where: `t.status <> 'Done' AND EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = t.id AND a.user_id = $1)`,
    move: async (c, ids, from, to) => {
      await c.query('INSERT INTO task_assignees (task_id, user_id) SELECT unnest($1::int[]), $2 ON CONFLICT DO NOTHING', [ids, to]);
      await c.query('DELETE FROM task_assignees WHERE task_id = ANY($1) AND user_id = $2', [ids, from]);
      await c.query('UPDATE tasks SET updated_at = now() WHERE id = ANY($1)', [ids]);
    },
  },
  delivery: {
    label: 'Delivery calendar work', needs: ['delivery.view.own', 'delivery.view.all'],
    table: 'delivery_items t', where: `t.assignee_id = $1 AND t.status <> 'posted'`,
    move: (c, ids, from, to) => c.query('UPDATE delivery_items SET assignee_id = $2 WHERE id = ANY($1)', [ids, to]),
    // A full handover also moves the standing plan, so future days go to the new person.
    all: (c, from, to) => c.query('UPDATE delivery_assignments SET assignee_id = $2 WHERE assignee_id = $1', [from, to]),
  },
  meetings: {
    label: 'Upcoming meetings', needs: ['meetings.view.own', 'meetings.view.all', 'meetings.manage'],
    table: 'meetings t', where: `t.assigned_to = $1 AND t.status = 'Scheduled'`,
    move: (c, ids, from, to) => c.query('UPDATE meetings SET assigned_to = $2, updated_at = now() WHERE id = ANY($1)', [ids, to]),
  },
  leads: {
    label: 'Open leads', needs: ['leads.view.own', 'leads.view.all'],
    table: 'leads t', where: `t.owner_id = $1 AND t.status NOT IN ('Converted','Lost')`,
    move: (c, ids, from, to) => c.query('UPDATE leads SET owner_id = $2, updated_at = now() WHERE id = ANY($1)', [ids, to]),
  },
  calls: {
    label: 'Calling queue', needs: ['calls.make'],
    table: 'leads t', where: `t.telecaller_id = $1 AND t.status NOT IN ('Converted','Lost')`,
    move: (c, ids, from, to) => c.query('UPDATE leads SET telecaller_id = $2, updated_at = now() WHERE id = ANY($1)', [ids, to]),
  },
  deals: {
    label: 'Open deals', needs: ['deals.view.own', 'deals.view.all'],
    table: 'deals t', where: `t.owner_id = $1 AND t.stage NOT IN ('Won','Lost')`,
    move: (c, ids, from, to) => c.query('UPDATE deals SET owner_id = $2, updated_at = now() WHERE id = ANY($1)', [ids, to]),
  },
  quotes: {
    label: 'Open quotations', needs: ['quotes.view.own', 'quotes.view.all', 'quotes.manage.own', 'quotes.manage.all'],
    table: 'quotations t', where: `t.owner_id = $1 AND t.status IN ('Draft','Sent')`,
    move: (c, ids, from, to) => c.query('UPDATE quotations SET owner_id = $2, updated_at = now() WHERE id = ANY($1)', [ids, to]),
  },
  customers: {
    label: 'Customer accounts', needs: ['customers.view.own', 'customers.view.all'],
    table: 'customers t', where: 't.account_manager_id = $1',
    move: (c, ids, from, to) => c.query('UPDATE customers SET account_manager_id = $2, updated_at = now() WHERE id = ANY($1)', [ids, to]),
  },
  projects: {
    label: 'Projects managed', needs: ['projects.view'],
    table: 'projects t', where: `t.manager_id = $1 AND t.status <> 'Completed'`,
    move: (c, ids, from, to) => c.query('UPDATE projects SET manager_id = $2, updated_at = now() WHERE id = ANY($1)', [ids, to]),
  },
  teams: {
    label: 'Team places', needs: [],
    table: 'teams t', where: 't.lead_id = $1 OR EXISTS (SELECT 1 FROM team_members m WHERE m.team_id = t.id AND m.user_id = $1)',
    move: async (c, ids, from, to) => {
      await c.query('INSERT INTO team_members (team_id, user_id) SELECT unnest($1::int[]), $2 ON CONFLICT DO NOTHING', [ids, to]);
      await c.query('DELETE FROM team_members WHERE team_id = ANY($1) AND user_id = $2', [ids, from]);
      await c.query('UPDATE teams SET lead_id = $2 WHERE id = ANY($1) AND lead_id = $3', [ids, to, from]);
    },
  },
};

const PEOPLE = `SELECT u.id, u.name, u.title, u.is_active, u.role, r.name AS role_label, r.permissions, u.extra_permissions, u.revoked_permissions
  FROM users u JOIN roles r ON r.key = u.role WHERE u.role <> 'customer' ORDER BY u.is_active DESC, u.name`;
const permsOf = (u) => effectivePermissions(u.role, u.permissions || [], u.extra_permissions || [], u.revoked_permissions || []);
const mayReceive = (u, kind) => {
  const p = permsOf(u);
  return u.is_active && (!KINDS[kind].needs.length || p.includes('*') || KINDS[kind].needs.some((x) => p.includes(x)));
};

// Make sure the next week's delivery work exists before counting or listing it.
async function prepare() {
  const now = today();
  await ensureItems(addDays(now, -31), addDays(now, 7));
}

/** Everything dated that is due within a week (or already late) for the given people. */
const AGENDA = `
  SELECT 'tasks' AS kind, t.id, a.user_id, t.title, COALESCE(p.name, '') AS sub, t.due_date AS due, t.priority, t.status
    FROM tasks t JOIN task_assignees a ON a.task_id = t.id LEFT JOIN projects p ON p.id = t.project_id
    WHERE t.status <> 'Done' AND (t.due_date IS NULL OR t.due_date <= $1::date + 7)
  UNION ALL
  SELECT 'delivery', i.id, i.assignee_id, d.title || CASE WHEN d.quantity > 1 THEN ' ' || i.seq || ' of ' || d.quantity ELSE '' END,
         cu.name, i.period_end, CASE WHEN d.frequency = 'daily' THEN 'High' ELSE 'Medium' END, i.status
    FROM delivery_items i JOIN package_deliverables d ON d.id = i.deliverable_id JOIN customer_packages cp ON cp.id = i.customer_package_id
    JOIN customers cu ON cu.id = cp.customer_id
    WHERE i.status <> 'posted' AND i.period_start <= $1::date + 7 AND i.period_end <= $1::date + 31
  UNION ALL
  SELECT 'meetings', m.id, m.assigned_to, 'Meeting: ' || COALESCE(c.name, NULLIF(l.company, ''), l.name), to_char(m.starts_at, 'HH12:MI AM') || ' · ' || m.mode,
         m.starts_at::date, 'High', m.status
    FROM meetings m LEFT JOIN leads l ON l.id = m.lead_id LEFT JOIN customers c ON c.id = m.customer_id
    WHERE m.status = 'Scheduled' AND m.starts_at::date <= $1::date + 7
  UNION ALL
  SELECT 'leads', l.id, l.owner_id, 'Follow up: ' || l.name, l.company, l.next_follow_up, 'Medium', l.status
    FROM leads l WHERE l.status NOT IN ('Converted','Lost') AND l.next_follow_up <= $1::date + 7
  UNION ALL
  SELECT 'calls', l.id, l.telecaller_id, 'Call back: ' || l.name, l.company, l.callback_at::date, 'High', l.status
    FROM leads l WHERE l.status NOT IN ('Converted','Lost') AND l.callback_at::date <= $1::date + 7`;

const ORDER = `ORDER BY x.due NULLS LAST, array_position(ARRAY['Urgent','High','Medium','Low'], x.priority), x.title`;

// My own day, or anyone's for people who may move work.
router.get('/agenda', ah(async (req, res) => {
  const userId = Number(req.query.user_id) || req.user.id;
  if (userId !== req.user.id && !can(req.user, 'work.reassign')) throw forbidden();
  await prepare();
  res.json({ today: today(), items: await many(`SELECT x.* FROM (${AGENDA}) x WHERE x.user_id = $2 ${ORDER} LIMIT 1000`, [today(), userId]) });
}));

/** How much each person has due soon — shown next to names when assigning work. */
async function loadByPerson() {
  await prepare();
  return many(`SELECT x.user_id, count(*)::int AS due_week, count(*) FILTER (WHERE x.due < $1::date)::int AS overdue
    FROM (${AGENDA}) x WHERE x.user_id IS NOT NULL AND (x.due IS NULL OR x.due <= $1::date + 7) GROUP BY x.user_id`, [today()]);
}

router.get('/load', requirePerm('tasks.manage', 'delivery.plan', 'work.reassign'), ah(async (req, res) => res.json(await loadByPerson())));

async function openCounts(userId) {
  const parts = Object.entries(KINDS).map(([k, v]) => `(SELECT count(*)::int FROM ${v.table} WHERE ${v.where}) AS ${k}`);
  const row = await one(`SELECT ${parts.join(', ')},
    (SELECT count(*)::int FROM delivery_assignments WHERE assignee_id = $1) AS plan`, [userId]);
  return row;
}

router.get('/team', requirePerm('work.reassign'), ah(async (req, res) => {
  const load = new Map((await loadByPerson()).map((x) => [x.user_id, x]));
  const people = [];
  for (const u of await many(PEOPLE)) {
    const open = await openCounts(u.id);
    const total = Object.keys(KINDS).filter((k) => k !== 'teams').reduce((s, k) => s + open[k], 0);
    if (!u.is_active && !total && !open.plan) continue; // left, and nothing left behind
    people.push({ id: u.id, name: u.name, title: u.title, role_label: u.role_label, is_active: u.is_active, open, total,
      due_week: load.get(u.id)?.due_week || 0, overdue: load.get(u.id)?.overdue || 0 });
  }
  const history = await many(`SELECT h.id, h.category, h.count, h.note, h.done_at, f.name AS from_name, t.name AS to_name, b.name AS by_name
    FROM work_handovers h LEFT JOIN users f ON f.id = h.from_id LEFT JOIN users t ON t.id = h.to_id LEFT JOIN users b ON b.id = h.done_by
    ORDER BY h.done_at DESC, h.id DESC LIMIT 30`);
  res.json({ people, history: history.map((h) => ({ ...h, label: KINDS[h.category]?.label || h.category })) });
}));

router.get('/handover/:id', requirePerm('work.reassign'), ah(async (req, res) => {
  const id = idParam(req);
  const people = await many(PEOPLE);
  const person = people.find((u) => u.id === id);
  if (!person) throw notFound('Person');
  const open = await openCounts(id);
  const load = new Map((await loadByPerson()).map((x) => [x.user_id, x]));
  res.json({
    person: { id, name: person.name, is_active: person.is_active },
    categories: Object.entries(KINDS)
      .map(([key, v]) => ({ key, label: v.label, count: key === 'delivery' ? open.delivery || open.plan : open[key],
        eligible: people.filter((u) => u.id !== id && mayReceive(u, key)).map((u) => u.id) }))
      .filter((c) => c.count > 0),
    people: people.filter((u) => u.is_active && u.id !== id).map((u) => ({ id: u.id, name: u.name, due_week: load.get(u.id)?.due_week || 0 })),
  });
}));

async function checkMove(from, to, kind) {
  if (from === to) throw bad('Choose a different person.');
  const u = (await many(PEOPLE)).find((x) => x.id === to);
  if (!u || !u.is_active) throw bad('That person is not active.');
  if (!mayReceive(u, kind)) throw bad(`${u.name}'s role cannot see ${KINDS[kind].label.toLowerCase()}. Choose someone else.`);
}

const record = (c, from, to, kind, count, note, by) => c.query(
  'INSERT INTO work_handovers (from_id, to_id, category, count, note, done_by) VALUES ($1,$2,$3,$4,$5,$6)', [from, to, kind, count, note, by]);

// Move everything open of the chosen kinds, e.g. when someone leaves.
router.post('/handover', requirePerm('work.reassign'), ah(async (req, res) => {
  const d = clean(req.body, { from_id: { type: 'id', required: true, label: 'Person' }, note: { type: 'string', max: 300 } });
  const moves = Object.entries(req.body.moves || {}).filter(([, to]) => to).map(([kind, to]) => [kind, Number(to)]);
  if (!moves.length) throw bad('Choose who takes over at least one kind of work.');
  for (const [kind, to] of moves) {
    if (!Object.hasOwn(KINDS, kind)) throw bad('Unknown kind of work.');
    await checkMove(d.from_id, to, kind);
  }
  await prepare();
  const moved = await tx(async (c) => {
    const out = {};
    for (const [kind, to] of moves) {
      const k = KINDS[kind];
      const ids = (await c.query(`SELECT t.id FROM ${k.table} WHERE ${k.where} FOR UPDATE OF t`, [d.from_id])).rows.map((r) => r.id);
      if (ids.length) await k.move(c, ids, d.from_id, to);
      const standing = k.all ? (await k.all(c, d.from_id, to)).rowCount : 0;
      out[kind] = ids.length;
      if (ids.length || standing) await record(c, d.from_id, to, kind, ids.length, d.note || '', req.user.id);
    }
    return out;
  });
  res.json({ moved });
}));

// Move picked items only, to share out a heavy week. The standing delivery plan is not changed.
router.post('/move', requirePerm('work.reassign'), ah(async (req, res) => {
  const d = clean(req.body, { from_id: { type: 'id', required: true, label: 'Person' }, to_id: { type: 'id', required: true, label: 'New person' } });
  const picked = Array.isArray(req.body.items) ? req.body.items.slice(0, 500) : [];
  if (!picked.length) throw bad('Tick the work to move.');
  const byKind = new Map();
  for (const x of picked) {
    if (!Object.hasOwn(KINDS, x?.kind) || !Number.isInteger(x.id)) throw bad('Unknown item.');
    byKind.set(x.kind, [...(byKind.get(x.kind) || []), x.id]);
  }
  for (const kind of byKind.keys()) await checkMove(d.from_id, d.to_id, kind);
  let count = 0;
  await tx(async (c) => {
    for (const [kind, wanted] of byKind) {
      const k = KINDS[kind];
      // Only rows that really are this person's open work.
      const ids = (await c.query(`SELECT t.id FROM ${k.table} WHERE (${k.where}) AND t.id = ANY($2) FOR UPDATE OF t`, [d.from_id, wanted])).rows.map((r) => r.id);
      if (!ids.length) continue;
      await k.move(c, ids, d.from_id, d.to_id);
      await record(c, d.from_id, d.to_id, kind, ids.length, '', req.user.id);
      count += ids.length;
    }
  });
  res.json({ moved: count });
}));

export default router;
